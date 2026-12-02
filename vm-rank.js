// Vermietung: Bereich „Ranking“ (welche Immobilie lohnt sich am meisten) und Reiter „Marktwert“ je Immobilie
// (Vergleichsobjekte sammeln → Preis je m² → geschätzter Verkaufswert). Geladen nach vm-plus.js und vor vermietung.js,
// hängt sich in window.TB_VM_PLUS ein (parts.ranking, subs.marktwert).
//
// Ranking-Maßstab: Eigenkapitalrendite = Vermögenszuwachs pro Jahr ÷ gebundenes Eigenkapital.
//   Vermögenszuwachs = Cashflow nach Steuern + Tilgung + Wertsteigerung (Wert × robj.growth %, Standard 2 %).
//   Eigenkapital = aktueller Wert − Restschuld der verknüpften Kredite (das Geld, das beim Verkauf frei würde).
//   Verglichen mit einer Vergleichsrendite (vm-settings.rankAlt, Standard 5 %): was das Geld anderswo bringen würde.
// Aktueller Wert: Vermögenswert aus der Finanzen-App (robj.asset), sonst robj.mw {amount, date} aus dem Marktwert-Reiter,
// sonst Kaufpreis.
// Daten in fmeta (Beträge in Cent):
//   {type: 'rcomp', obj, url, title, price, area, built, note, date}   Vergleichsobjekt (Angebot z. B. auf ImmoScout24)
//   robj zusätzlich: mw {amount, date} (übernommener Marktwert ohne verknüpften Vermögenswert), compCut (% Abschlag auf
//   Angebotspreise, Standard 10), kind ('wohnung' | 'haus')
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const A = () => window.TB_VERMIETUNG.api;
  const st = { sort: 'ekr', dir: -1, comp: null };
  const pct1 = v => v == null ? '–' : !isFinite(v) ? '∞' : (v * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
  const sg = (eur, v) => `${v > 0 ? '+' : ''}${eur(v)}`;
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
  const altRate = () => { const r = A().settings().rankAlt; return r == null || r === '' ? 5 : +r; };
  const comps = o => A().S.fmeta.filter(m => m.type === 'rcomp' && m.obj === o.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const areaOf = o => +o.area || A().tens(o.id).filter(t => !t.end).reduce((s, t) => s + (+t.area || 0), 0) || 0;
  const plz = o => ((o.addr || '').match(/\b\d{5}\b[^,]*/) || [''])[0].trim();

  // ---------- Marktwert aus Vergleichsobjekten ----------
  function compEstimate(o) {
    const list = comps(o).filter(c => c.price > 0 && c.area > 0);
    const per = list.map(c => c.price / c.area);
    const cut = o.compCut == null ? 10 : +o.compCut;
    const area = areaOf(o);
    if (!per.length) return { n: 0, cut, area };
    const med = median(per) * (1 - cut / 100);
    return { n: per.length, cut, area, perM2: med, min: Math.min(...per) * (1 - cut / 100), max: Math.max(...per) * (1 - cut / 100), value: area ? Math.round(med * area) : null };
  }
  function valueOf(o) {
    const { assetValue } = A();
    const a = o.asset ? assetValue(o.asset) : null;
    if (a != null) return { v: a, src: 'Vermögen (Finanzen-App)' };
    if (o.mw && o.mw.amount) return { v: o.mw.amount, src: `Marktwert vom ${A().fmt(o.mw.date)}` };
    if (o.buy) return { v: o.buy, src: 'Kaufpreis (noch kein aktueller Wert)' };
    return { v: null, src: 'kein Wert' };
  }

  // ---------- Ranking ----------
  function rankRow(o) {
    const { monthResult } = A();
    const r = monthResult(o), val = valueOf(o);
    const g = o.growth == null ? 2 : +o.growth;
    const value = val.v;
    const cf = r.after * 12, tilg = r.tilg * 12, grow = value ? Math.round(value * g / 100) : 0;
    const gain = cf + tilg + grow;
    const eq = value != null ? value - r.debt : null;
    const ekr = eq == null ? null : eq > 0 ? gain / eq : gain > 0 ? Infinity : null;
    const yieldGross = value ? r.cold * 12 / value : null;
    const buy = o.buyDate || (o.buyYear ? `${o.buyYear}-12-31` : '');
    const free = buy ? `${+buy.slice(0, 4) + 10}${buy.slice(4)}` : '';
    return { o, r, value, src: val.src, g, cf, tilg, grow, gain, eq, ekr, yieldGross, free, sinceBuy: value && o.buy ? value - o.buy : null };
  }
  const SORTS = { ekr: x => x.ekr == null ? -1e9 : x.ekr, gain: x => x.gain, cf: x => x.cf, yld: x => x.yieldGross == null ? -1e9 : x.yieldGross, eq: x => x.eq == null ? -1e15 : x.eq };

  function rankView() {
    const { objs, eur, esc, ms, fmt, todayISO, num } = A();
    const rows = objs().map(rankRow);
    if (!rows.length) return '<section class="set"><p class="hint">Noch keine Immobilie angelegt.</p></section>';
    const key = SORTS[st.sort] || SORTS.ekr;
    rows.sort((a, b) => { const x = key(a), y = key(b); return x === y ? 0 : (x < y ? 1 : -1) * (st.dir < 0 ? 1 : -1); });
    const alt = altRate() / 100, today = todayISO();
    const tot = rows.reduce((s, x) => ({ gain: s.gain + x.gain, eq: s.eq + (x.eq > 0 ? x.eq : 0), cf: s.cf + x.cf }), { gain: 0, eq: 0, cf: 0 });
    const th = (k, label, title) => `<th${k ? ` class="vr-sort" data-vr="sort" data-k="${k}" aria-sort="${st.sort === k ? (st.dir < 0 ? 'descending' : 'ascending') : 'none'}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${label}${st.sort === k ? (st.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`;
    const verdict = x => {
      if (x.ekr == null) return '<span class="vr-tag">Wert fehlt</span>';
      const ok = x.ekr >= alt;
      return `<span class="vr-tag ${ok ? 'ok' : x.ekr >= alt - 0.02 ? 'mid' : 'bad'}">${ok ? 'über' : 'unter'} ${pct1(alt)}</span>`;
    };
    const card = (x, i) => `<article class="vr-card">
        <header><b class="vr-rank">${i + 1}</b><div><h4>${esc(x.o.name)}</h4><small>${esc(x.src)}</small></div>${verdict(x)}</header>
        <div class="vr-big"><div><span>Eigenkapitalrendite</span><b class="${x.ekr != null && x.ekr < alt ? 'neg' : 'pos'}">${pct1(x.ekr)}</b></div>
          <div><span>Vermögenszuwachs / Jahr</span><b class="${x.gain < 0 ? 'neg' : 'pos'}">${sg(eur, x.gain)}</b></div></div>
        <div class="vr-split">
          <div><span>Cashflow nach Steuern</span><b class="${x.cf < 0 ? 'neg' : ''}">${sg(eur, x.cf)}</b></div>
          <div><span>Tilgung (zahlt der Mieter)</span><b>${sg(eur, x.tilg)}</b></div>
          <div><span>Wertsteigerung (${num(x.g)} %)</span><b>${sg(eur, x.grow)}</b></div>
        </div>
        <div class="vr-split">
          <div><span>Wert</span><b>${x.value != null ? eur(x.value) : '–'}</b></div>
          <div><span>Kredite</span><b>${eur(-x.r.debt)}</b></div>
          <div><span>Eigenkapital (frei bei Verkauf)</span><b>${x.eq != null ? eur(x.eq) : '–'}</b></div>
        </div>
        <p class="hint">Mietrendite ${pct1(x.yieldGross)} (Kaltmiete × 12 ÷ Wert)${x.sinceBuy != null ? ` · seit Kauf ${sg(eur, x.sinceBuy)} Wert` : ''}${x.free ? ` · ${x.free <= today ? `seit ${fmt(x.free)} steuerfrei verkaufbar` : `<b>Verkauf erst ab ${fmt(x.free)} steuerfrei</b>`}` : ''}</p>
        <div class="row-btns left"><button class="chip" data-vm="go-obj" data-id="${esc(x.o.id)}" data-s="marktwert">${ms('sell')} Marktwert</button><button class="chip" data-vm="go-obj" data-id="${esc(x.o.id)}" data-s="verlauf">${ms('show_chart')} Verlauf</button></div>
      </article>`;
    return `<section class="fin-kpis vm-kpis">
        <div><span>Vermögenszuwachs im Jahr</span><b class="${tot.gain < 0 ? 'bad' : 'ok'}">${sg(eur, tot.gain)}</b><small>alle Immobilien zusammen</small></div>
        <div><span>Gebundenes Eigenkapital</span><b>${eur(tot.eq)}</b><small>Wert − Kredite</small></div>
        <div><span>Eigenkapitalrendite gesamt</span><b class="${tot.eq && tot.gain / tot.eq < alt ? 'bad' : 'ok'}">${tot.eq > 0 ? pct1(tot.gain / tot.eq) : '–'}</b><small>Vergleich: ${pct1(alt)}</small></div>
        <div><span>Cashflow nach Steuern</span><b class="${tot.cf < 0 ? 'bad' : 'ok'}">${sg(eur, tot.cf)}</b><small>im Jahr, was auf dem Konto ankommt</small></div>
      </section>
      <section class="set vr-how"><h3>${ms('leaderboard')} So wird gerankt</h3>
        <p><b>Eigenkapitalrendite</b> = was dir die Immobilie im Jahr an Vermögen bringt (Cashflow nach Steuern + Tilgung + Wertsteigerung) ÷ das Geld, das in ihr steckt (Wert − Kredite). Das ist die Zahl für „behalten oder verkaufen“: Beim Verkauf bekämst du ungefähr das Eigenkapital raus und könntest es anders anlegen.</p>
        <form class="vp-inline" data-vr-form="alt"><span>Vergleichsrendite (was das Geld anderswo bringen würde)</span><input name="alt" inputmode="decimal" value="${num(altRate())}"><span>%</span><button class="btn ghost small">Übernehmen</button></form>
      </section>
      <div class="ct-table fin-table vr-table"><table><thead><tr><th>#</th><th class="l">Immobilie</th>${th('ekr', 'EK-Rendite', 'Vermögenszuwachs ÷ Eigenkapital')}${th('gain', 'Zuwachs / Jahr')}${th('cf', 'Cashflow n. St.')}${th('yld', 'Mietrendite')}${th('eq', 'Eigenkapital')}</tr></thead><tbody>
        ${rows.map((x, i) => `<tr><th>${i + 1}</th><td class="l"><b>${esc(x.o.name)}</b></td><td><b>${pct1(x.ekr)}</b></td><td>${sg(eur, x.gain)}</td><td>${sg(eur, x.cf)}</td><td>${pct1(x.yieldGross)}</td><td>${x.eq != null ? eur(x.eq) : '–'}</td></tr>`).join('')}</tbody></table></div>
      <div class="vr-list">${rows.map(card).join('')}</div>
      <p class="hint">Grober Rahmen, keine Anlage- oder Steuerberatung. Nicht eingerechnet: Verkaufskosten (Makler ca. 3–3,6 %), eine mögliche Vorfälligkeitsentschädigung bei vorzeitiger Kreditablösung und die Steuer auf den Verkaufsgewinn innerhalb von 10 Jahren. Wertsteigerung je Immobilie im Reiter „Verlauf“ einstellen, den aktuellen Wert im Reiter „Marktwert“ schätzen.</p>`;
  }

  // ---------- Reiter Marktwert ----------
  function mwView(o) {
    const { eur, esc, ms, num, fmt, de, todayISO } = A();
    const e = compEstimate(o), list = comps(o), val = valueOf(o);
    const kind = o.kind || 'wohnung', where = plz(o) || (o.addr || '').split(',').pop().trim();
    const q = s => 'https://www.google.com/search?q=' + encodeURIComponent(s);
    const links = where ? [
      ['ImmoScout24', q(`site:immobilienscout24.de ${kind} kaufen ${where}`)],
      ['Immowelt', q(`site:immowelt.de ${kind} kaufen ${where}`)],
      ['Kleinanzeigen', q(`site:kleinanzeigen.de ${kind} kaufen ${where}`)],
      ['Preisatlas ImmoScout24', 'https://atlas.immobilienscout24.de/'],
    ] : [];
    const c = st.comp && st.comp.obj === o.id ? st.comp : null;
    return `<section class="set"><h3>${ms('sell')} Geschätzter Verkaufswert · ${esc(o.name)}</h3>
        ${e.n ? `<div class="vr-split vr-est">
            <div><span>Preis je m² (Mitte, nach ${num(e.cut)} % Abschlag)</span><b>${eur(Math.round(e.perM2))}</b><small>Spanne ${eur(Math.round(e.min))} bis ${eur(Math.round(e.max))}</small></div>
            <div><span>× Wohnfläche</span><b>${e.area ? num(e.area) + ' m²' : '–'}</b><small>${e.area ? '' : 'bei der Immobilie unter „Ändern“ eintragen'}</small></div>
            <div><span>Geschätzter Verkaufswert</span><b class="pos">${e.value ? eur(e.value) : '–'}</b><small>aus ${e.n} Vergleichsobjekt${e.n === 1 ? '' : 'en'}</small></div>
          </div>
          ${e.value ? `<div class="row-btns left"><button class="btn small" data-vr="mw-take" data-id="${esc(o.id)}" data-v="${e.value}">${ms('check')} Als aktuellen Wert übernehmen</button></div>
            <p class="hint">Jetzt gerechnet wird mit: ${val.v != null ? eur(val.v) : '–'} (${esc(val.src)}). ${o.asset ? `„Übernehmen“ trägt den Wert mit heutigem Datum bei „${esc(o.asset)}“ im Vermögen der Finanzen-App ein.` : 'Kein Vermögenswert verknüpft – „Übernehmen“ speichert den Wert direkt an der Immobilie.'}</p>` : ''}`
        : '<p class="hint">Noch keine Vergleichsobjekte. Such unten ähnliche Angebote (gleiche Gegend, ähnliche Größe und Baujahr) und trag Preis und Fläche ein – die App rechnet daraus den Preis je m² und deinen Wert.</p>'}
        <form class="vp-inline" data-vr-form="cut" data-id="${esc(o.id)}"><span>Abschlag auf Angebotspreise</span><input name="cut" inputmode="decimal" value="${num(e.cut)}"><span>%</span>
          <span>Art</span><select name="kind"><option value="wohnung"${kind === 'wohnung' ? ' selected' : ''}>Wohnung</option><option value="haus"${kind === 'haus' ? ' selected' : ''}>Haus</option></select><button class="btn ghost small">Übernehmen</button></form>
        <p class="hint">Angebotspreise liegen meist über dem, was am Ende wirklich bezahlt wird – deshalb der Abschlag (üblich 5 bis 15 %).</p>
      </section>
      <section class="set"><h3>${ms('search')} Vergleichsobjekte suchen</h3>
        ${links.length ? `<div class="row-btns left">${links.map(([l, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener">${ms('open_in_new')} ${l}</a>`).join('')}</div>
          <p class="hint">Sucht nach „${esc(kind === 'haus' ? 'Haus' : 'Wohnung')} kaufen ${esc(where)}“. Passende Angebote öffnen, Link kopieren und unten eintragen.</p>` : '<p class="hint">Trag bei der Immobilie unter „Ändern“ die Anschrift mit Postleitzahl ein, dann erscheinen hier Suchlinks.</p>'}
        <form class="vm-form vr-comp-form" data-vr-form="comp" data-id="${esc(o.id)}"><div class="vm-grid">
          <label class="wide">Link zum Angebot<input name="url" type="url" inputmode="url" placeholder="https://www.immobilienscout24.de/expose/…" value="${esc(c ? c.url : '')}"></label>
          <label>Kurzbeschreibung<input name="title" placeholder="z. B. 3 Zi., Balkon, Bj. 1994" value="${esc(c ? c.title : '')}"></label>
          <label>Angebotspreis<input name="price" inputmode="decimal" required placeholder="z. B. 289.000" value="${c ? de(c.price) : ''}"></label>
          <label>Wohnfläche (m²)<input name="area" inputmode="decimal" required placeholder="z. B. 74" value="${c ? esc(String(c.area).replace('.', ',')) : ''}"></label>
          <label>Baujahr<input name="built" inputmode="numeric" placeholder="optional" value="${esc(c && c.built ? c.built : '')}"></label>
          <div class="row-btns left wide"><button class="btn small">${ms('add')} ${c && c.id ? 'Speichern' : 'Vergleichsobjekt hinzufügen'}</button>${c ? `<button type="button" class="btn ghost small" data-vr="comp-cancel">Abbrechen</button>` : ''}</div>
        </div></form>
        ${list.length ? `<div class="ct-table fin-table"><table><thead><tr><th class="l">Angebot</th><th>Preis</th><th>m²</th><th>€ je m²</th><th>Bj.</th><th>erfasst</th><th></th></tr></thead><tbody>
          ${list.map(x => `<tr><td class="l">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || 'Angebot')}</a>` : esc(x.title || 'Angebot')}</td><td>${eur(x.price)}</td><td>${num(x.area)}</td><td>${x.area ? eur(Math.round(x.price / x.area)) : '–'}</td><td>${esc(x.built || '')}</td><td>${fmt(x.date)}</td>
            <td class="vr-act"><button class="icon-btn" data-vr="comp-edit" data-id="${esc(x.id)}" aria-label="Ändern">${ms('edit')}</button><button class="icon-btn" data-vr="comp-del" data-id="${esc(x.id)}" aria-label="Löschen">${ms('delete')}</button></td></tr>`).join('')}</tbody></table></div>
          <p class="hint">Angebote, die älter als ein Jahr sind (vor ${fmt(`${+todayISO().slice(0, 4) - 1}${todayISO().slice(4)}`)}), besser durch neue ersetzen.</p>` : ''}
      </section>`;
  }

  // ---------- Aktionen ----------
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-vr]');
    if (!b) return;
    const a = b.dataset.vr, { S, save, obj, toast, rerender, todayISO, eur } = A();
    if (a === 'sort') { const k = b.dataset.k; if (st.sort === k) st.dir = -st.dir; else { st.sort = k; st.dir = -1; } rerender(); }
    else if (a === 'comp-del') { if (confirm('Vergleichsobjekt löschen?')) S.deleteFmeta(b.dataset.id); }
    else if (a === 'comp-edit') { st.comp = { ...S.fmeta.find(m => m.id === b.dataset.id) }; rerender(); const f = document.querySelector('[data-vr-form="comp"] [name="price"]'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }
    else if (a === 'comp-cancel') { st.comp = null; rerender(); }
    else if (a === 'mw-take') {
      const o = obj(b.dataset.id), v = +b.dataset.v; if (!o || !v) return;
      if (!confirm(`${eur(v)} als aktuellen Wert von „${o.name}“ übernehmen?`)) return;
      const today = todayISO();
      if (o.asset) {
        const same = S.fmeta.find(m => m.type === 'asset' && m.name === o.asset && m.date === today);
        S.saveFmeta({ ...(same || {}), type: 'asset', name: o.asset, date: today, amount: v });
      } else save({ ...o, mw: { amount: v, date: today } });
      toast(`Wert ${eur(v)} übernommen.`);
    }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-vr-form]');
    if (!f) return;
    ev.preventDefault();
    const { save, obj, toast, parseEuro, settings, todayISO } = A();
    const v = k => (f.elements[k] ? String(f.elements[k].value || '').trim() : '');
    const num = k => { const n = parseFloat(v(k).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const kind = f.dataset.vrForm;
    if (kind === 'alt') { const n = num('alt'); if (n == null) return; save({ ...settings(), id: 'vm-settings', type: 'rset', rankAlt: n }); toast(`Vergleichsrendite ${String(n).replace('.', ',')} %.`); }
    else if (kind === 'cut') { const o = obj(f.dataset.id), n = num('cut'); if (o) { save({ ...o, compCut: n == null ? undefined : Math.max(0, Math.min(50, n)), kind: v('kind') || 'wohnung' }); toast('Übernommen.'); } }
    else if (kind === 'comp') {
      const price = parseEuro(v('price')), area = num('area');
      if (!price || !area) { toast('Bitte Preis und Wohnfläche eintragen.'); return; }
      if (v('url') && !/^https:\/\//i.test(v('url'))) { toast('Der Link muss mit https:// beginnen.'); return; }
      const prev = st.comp && st.comp.id ? st.comp : {};
      save({ ...prev, type: 'rcomp', obj: f.dataset.id, url: v('url') || undefined, title: v('title') || undefined, price: Math.abs(price), area, built: v('built') || undefined, date: prev.date || todayISO() });
      st.comp = null; toast(prev.id ? 'Gespeichert.' : 'Vergleichsobjekt hinzugefügt.');
    }
  });

  const P = window.TB_VM_PLUS;
  if (!P) return;
  P.subs.marktwert = { label: ['sell', 'Marktwert'], hint: 'Vergleichsobjekte sammeln und den Verkaufswert schätzen', view: mwView };
  P.parts.ranking = { title: 'Ranking', hint: 'Welche Immobilie bringt dir am meisten – behalten oder verkaufen?', view: rankView };
  P._rank = { rankRow, compEstimate, valueOf, median };
})();
