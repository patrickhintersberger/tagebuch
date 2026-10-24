// Vermietung → Rechner → Kalkulation: Prüfung, ob sich eine Immobilie lohnt (aufgebaut wie Patricks Kalkulationstool
// „Cockpit“: Kaufnebenkosten, Bewirtschaftung, bis zu zwei Darlehen, Rücklagen, Steuer mit AfA, Prognose Jahr für Jahr).
// Rechenweg je Jahr wie im Tool: Darlehen jährlich (Zinsen auf Restschuld am Jahresanfang, Annuität fest, Tilgung = Rest),
// Miete und Kosten steigen ab dem 2. Jahr, Wert ab Kaufpreis + wertsteigernde Investitionen.
// Beträge hier in Euro (Kommazahlen), angezeigt mit Cent. Aktuelle Eingaben: fmeta {id: 'vm-kalk', type: 'rkalk-cur', v},
// gespeicherte Rechnungen: fmeta {type: 'rkalk', name, v}.
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const S = window.TB_STORE;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = v => (Math.round((v || 0) * 100) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const numDe = (v, d = 2) => (v || 0).toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: d });
  const pct = (v, d = 1) => isFinite(v) ? (v * 100).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %' : '–';
  const parse = v => { let t = String(v == null ? '' : v).replace(/[€%\s]|m²/g, ''); if (!t) return 0; if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); const n = Number(t); return isFinite(n) ? n : 0; };
  const ms = n => `<span class="ms">${n}</span>`;

  // ---------- Eingaben ----------
  // u: '€', '%' (als Prozentzahl, z. B. 3,5), 'm²', '€/m²', 'J' (Jahr), '' (Zahl)
  const Y = new Date().getFullYear();
  const SECTIONS = [
    ['Objekt und Kauf', [
      ['name', 'Bezeichnung', 'txt', ''], ['year', 'Kaufjahr', 'J', Y], ['area', 'Wohnfläche', 'm²', 62], ['price', 'Kaufpreis', '€', 250000],
      ['makler', 'Makler', '%', 3.57], ['notar', 'Notar', '%', 1.5], ['grundbuch', 'Grundbuch', '%', 0.5], ['grest', 'Grunderwerbsteuer (Bayern 3,5 %)', '%', 3.5], ['nkSonst', 'Sonstige Nebenkosten', '%', 0]]],
    ['Anfängliche Investitionen', [
      ['invKueche', 'Küche (wird mit abgeschrieben)', '€', 0], ['invSonst', 'Sonstiges (wird mit abgeschrieben)', '€', 0], ['invWert', 'Davon wertsteigernd (erhöht den Wert)', '€', 0]]],
    ['Miete pro Monat', [
      ['rent', 'Kaltmiete Wohnung', '€', 850], ['rentPark', 'Stellplätze', '€', 0], ['rentSonst', 'Sonstiges', '€', 0]]],
    ['Bewirtschaftung pro Monat', [
      ['hgUml', 'Hausgeld, umlagefähiger Teil', '€', 0], ['grundsteuer', 'Grundsteuer', '€', 0], ['umlSonst', 'Sonstige umlagefähige Kosten', '€', 0],
      ['hgNicht', 'Hausgeld, nicht umlagefähiger Teil', '€', 0], ['wegRueck', 'davon WEG-Rücklage', '€', 0], ['nichtSonst', 'Sonstige nicht umlagefähige Kosten', '€', 0]]],
    ['Rücklagen', [
      ['mietausfall', 'Kalkulatorischer Mietausfall', '%', 3], ['ihProM2', 'Eigene Instandhaltungsrücklage pro m² im Jahr', '€/m²', 10]]],
    ['Steuer', [
      ['afa', 'AfA-Satz (Baujahr 1925–2022: 2 %, ab 2023: 3 %)', '%', 2], ['gebaeude', 'Anteil Gebäude am Kaufpreis', '%', 75], ['steuer', 'Persönlicher Grenzsteuersatz', '%', 42]]],
    ['Finanzierung', [
      ['d1Pct', 'Darlehen I in % vom Kaufpreis', '%', 100], ['d1Zins', 'Darlehen I Sollzins', '%', 3.65], ['d1Tilg', 'Darlehen I anfängliche Tilgung', '%', 1.5],
      ['d2Sum', 'Darlehen II Betrag', '€', 0], ['d2Zins', 'Darlehen II Sollzins', '%', 2], ['d2Tilg', 'Darlehen II anfängliche Tilgung', '%', 8],
      ['d3Sum', 'Darlehen III Betrag (z. B. KfW)', '€', 0], ['d3Zins', 'Darlehen III Sollzins', '%', 3], ['d3Tilg', 'Darlehen III anfängliche Tilgung', '%', 5]]],
    ['Prognose', [
      ['kostSteig', 'Kostensteigerung pro Jahr', '%', 2], ['mietSteig', 'Mietsteigerung pro Jahr', '%', 3], ['wertSteig', 'Wertsteigerung pro Jahr', '%', 2], ['viewYears', 'Hochrechnung: Jahre nach dem Kauf', '', 7]]],
  ];
  const FIELDS = SECTIONS.flatMap(([, f]) => f);
  const DEF = Object.fromEntries(FIELDS.map(([k, , , d]) => [k, d]));
  const cur = () => ({ ...DEF, ...((S.fmeta.find(m => m.id === 'vm-kalk') || {}).v || {}) });
  let live = null; // Eingaben während des Tippens (gespeichert wird bei „change“)
  const state = () => live || cur();
  const saveCur = v => S.saveFmeta({ ...(S.fmeta.find(m => m.id === 'vm-kalk') || {}), id: 'vm-kalk', type: 'rkalk-cur', v });
  const scenarios = () => S.fmeta.filter(m => m.type === 'rkalk' && m.name).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  // ---------- Rechnen ----------
  function compute(v) {
    const p = k => (+v[k] || 0) / 100;
    const price = +v.price || 0, area = +v.area || 0;
    const nkPct = p('makler') + p('notar') + p('grundbuch') + p('grest') + p('nkSonst');
    const nk = nkPct * price;
    const inv = (+v.invKueche || 0) + (+v.invSonst || 0);
    const total = price + nk + inv;
    const loan1 = p('d1Pct') * price, loan2 = +v.d2Sum || 0, loan3 = +v.d3Sum || 0, loans = loan1 + loan2 + loan3;
    const equity = total - loans;
    // Miete und Kosten (Monat, Jahr 1)
    const cold = (+v.rent || 0) + (+v.rentPark || 0) + (+v.rentSonst || 0);
    const uml = (+v.hgUml || 0) + (+v.grundsteuer || 0) + (+v.umlSonst || 0);
    const warm = cold + uml;
    const ih = area * (+v.ihProM2 || 0) / 12;
    const ausfall = p('mietausfall') * warm;
    const nicht = (+v.hgNicht || 0) + (+v.nichtSonst || 0) + ih + ausfall; // wie im Tool: inkl. eigener Rücklagen
    const bewirt = uml + nicht;
    const bewirtOhneRueck = bewirt - ih - ausfall;
    // AfA-Basis: Gebäudeanteil an Kaufpreis + Nebenkosten, dazu die aktivierten Investitionen
    const afaBase = p('gebaeude') * (price + nk) + inv;
    const afaYear = p('afa') * afaBase;
    const value0 = price + (+v.invWert || 0);
    const ks = p('kostSteig'), mst = p('mietSteig'), ws = p('wertSteig'), tax = p('steuer');
    const L = [[loan1, p('d1Zins'), p('d1Tilg')], [loan2, p('d2Zins'), p('d2Tilg')], [loan3, p('d3Zins'), p('d3Tilg')]].map(([sum, z, t]) => ({ sum, z, t, ann: (z + t) * sum, bal: sum, end: null }));
    const kapitaldienst = L.reduce((s, l) => s + l.ann, 0) / 12;
    const zinsGew = loans ? L.reduce((s, l) => s + l.sum * l.z, 0) / loans : 0;
    const tilgGew = loans ? L.reduce((s, l) => s + l.sum * l.t, 0) / loans : 0;
    const years = [];
    let cum = 0, afaCum = 0, value = value0;
    const y0 = +v.year || Y;
    for (let i = 0; i < 60; i++) {
      const f = Math.pow(1 + ks, i);
      const coldI = cold * Math.pow(1 + mst, i), umlI = uml * f, warmI = coldI + umlI;
      const bewOhne = bewirtOhneRueck * f, ihI = ih * f, ausI = p('mietausfall') * warmI;
      let zins = 0, tilg = 0;
      for (const l of L) {
        const z = l.bal * l.z, t = Math.min(l.bal, Math.max(0, l.ann - z));
        zins += z; tilg += t; l.bal -= t;
        if (l.bal <= 0.005 && l.end == null && l.sum > 0) l.end = y0 + i;
      }
      const afaI = Math.min(afaYear, Math.max(0, afaBase - afaCum)); afaCum += afaI;
      const cfOp = warmI - bewOhne - ihI - ausI - zins / 12 - tilg / 12;
      const taxable = warmI - bewOhne - zins / 12 - afaI / 12;
      const taxM = tax * taxable;
      const cfNach = cfOp - taxM;
      cum += 12 * cfNach;
      const valStart = value; value = value * (1 + ws);
      const debt = L.reduce((s, l) => s + l.bal, 0);
      years.push({ year: y0 + i, cold: coldI, warm: warmI, bewirt: bewOhne + ihI + ausI, bewOhne, zins: zins / 12, tilg: tilg / 12, afa: afaI / 12, cfOp, taxable, tax: taxM, cfNach, cum, cumEk: cum - equity, valStart, value, debt, wertzuwachs: value - valStart });
    }
    const first = (pred) => { const x = years.find(pred); return x ? x.year : '–'; };
    const y1 = years[0];
    const view = years[Math.min(59, Math.max(0, (+v.viewYears || 0)))] || y1;
    const ihEmpf = area ? ((p('gebaeude') * price) * (1 / 80 * 1.5) - 12 * (+v.wegRueck || 0)) / area : 0;
    return {
      price, area, nk, nkPct, inv, total, loans, loan1, loan2, equity, cold, uml, warm, ih, ausfall, nicht, bewirt, bewirtOhneRueck, afaBase, afaYear,
      kapitaldienst, zinsGew, tilgGew, L, years, y1, view, value0, ihEmpf, loan3,
      brutto: price ? cold * 12 / price : NaN, faktor: cold ? price / (cold * 12) : NaN, netto: total ? (cold * 12 - 12 * nicht) / total : NaN,
      vzPa: 12 * (y1.tilg + y1.cfNach) + y1.wertzuwachs, vzPaOhne: 12 * (y1.tilg + y1.cfNach),
      breakCf: first(x => x.cfNach > 0), breakCum: first(x => x.cum > 0), breakCumEk: first(x => x.cumEk > 0),
      volltilgung: L.filter(l => l.sum > 0).map(l => l.end || 'nach 60 J.'),
    };
  }

  // ---------- Ansicht ----------
  const fmtIn = (u, val) => u === 'txt' ? (val || '') : u === 'J' || u === '' ? String(val ?? '') : numDe(+val || 0, u === '%' ? 3 : 2);
  function inputsHtml(v) {
    return SECTIONS.map(([title, fields]) => `<section class="set vm-kalk-in"><h3>${title}</h3>${fields.map(([k, label, u]) => `<label class="vm-kalk-f"><span>${label}</span><span class="vm-kalk-i"><input data-k="${k}" ${u === 'txt' ? '' : 'inputmode="decimal"'} value="${esc(fmtIn(u, v[k]))}">${u && u !== 'txt' && u !== 'J' ? `<i>${u}</i>` : ''}</span></label>`).join('')}</section>`).join('');
  }
  const row = (l, val, cls = '') => `<div class="ms-row ${cls}"><span>${l}</span><b class="${typeof val === 'number' && val < 0 ? 'neg' : ''}">${typeof val === 'number' ? eur(val) : val}</b></div>`;
  function outHtml(v) {
    const r = compute(v), y1 = r.y1, vw = r.view;
    const amp = r.y1.cfNach >= 0 && r.netto >= 0.035 ? ['good', 'Trägt sich selbst und rentiert sich ordentlich.'] : r.y1.cfNach >= -50 && r.netto >= 0.025 ? ['ok', 'Knapp – kann sich lohnen, wenn Wertsteigerung und Tilgung dazukommen.'] : ['bad', 'Kostet dich monatlich deutlich Geld – genau hinschauen oder Preis verhandeln.'];
    const cfBlock = (x, title) => `<section class="set"><h3>${title}</h3>
      ${row('Warmmiete', x.warm)}${row('− Bewirtschaftungskosten (inkl. Rücklagen)', -x.bewirt)}${row('− Zinsen', -x.zins)}${row('− Tilgung', -x.tilg)}
      ${row('= Cashflow operativ', x.cfOp, 'tot')}${row('− Steuern' + (x.tax < 0 ? ' (Erstattung)' : ''), -x.tax)}${row('= Cashflow nach Steuern', x.cfNach, 'tot')}
      <details><summary>Steuer-Nebenrechnung</summary>${row('Warmmiete', x.warm)}${row('− Bewirtschaftung ohne eigene Rücklagen', -x.bewOhne)}${row('− Zinsen', -x.zins)}${row('− Abschreibung (AfA)', -x.afa)}${row('= zu versteuern', x.taxable, 'tot')}${row(`× Steuersatz ${numDe(+v.steuer, 2)} %`, x.tax)}</details></section>`;
    return `<section class="vm-calc-head ${amp[0]}"><div class="vm-calc-row"><span>Cashflow nach Steuern</span><b>${eur(y1.cfNach)} <small>/ Monat</small></b></div>
        <p>${amp[1]}</p>
        <div class="vm-kalk-kpis">
          <span><small>Vermögenszuwachs</small><b>${eur(r.vzPa)}</b><small>pro Jahr</small></span>
          <span><small>Eigenkapitalrendite</small><b>${r.equity > 0 ? pct(r.vzPa / r.equity) : '∞'}</b><small>ohne Wertst. ${r.equity > 0 ? pct(r.vzPaOhne / r.equity) : '∞'}</small></span>
          <span><small>Bruttomietrendite</small><b>${pct(r.brutto)}</b><small>Faktor ${numDe(r.faktor, 1)}</small></span>
          <span><small>Nettomietrendite</small><b>${pct(r.netto)}</b><small>auf Gesamtinvestition</small></span>
        </div></section>
      <section class="set"><h3>Investition und Finanzierung</h3>
        ${row('Kaufpreis', r.price)}${row(`+ Kaufnebenkosten (${pct(r.nkPct, 2)})`, r.nk)}${r.inv ? row('+ Anfängliche Investitionen', r.inv) : ''}${row('= Gesamtinvestition', r.total, 'tot')}
        ${row('Darlehen', r.loans)}${row('Eigenkapital', r.equity, 'tot')}
        ${row('Kapitaldienst pro Monat', r.kapitaldienst)}${row('Zinssatz / Tilgung gewichtet', `${pct(r.zinsGew, 2)} / ${pct(r.tilgGew, 2)}`)}
        ${row('Volltilgung', r.volltilgung.join(' · ') || '–')}
        ${row('Kaufpreis pro m²', r.area ? r.price / r.area : 0)}</section>
      ${cfBlock(y1, `Cashflow pro Monat heute (${y1.year})`)}
      ${cfBlock(vw, `Cashflow pro Monat ${vw.year} (Hochrechnung)`)}
      <section class="set"><h3>Vermögen bis Ende ${vw.year}</h3>
        ${row('Wert der Immobilie', vw.value)}${row('− Restschuld', -vw.debt)}${row('− Eigenkapital-Einsatz', -r.equity)}${row('+ kumulierter Cashflow', vw.cum)}
        ${row('= Vermögenszuwachs', vw.value - vw.debt - r.equity + vw.cum, 'tot')}
        ${row('Beleihungsreserve (Wert − Restschuld)', vw.value - vw.debt)}${row('Kontostand (−Eigenkapital + kum. Cashflow)', vw.cumEk)}</section>
      <section class="set"><h3>Break-even</h3>
        ${row('Cashflow nach Steuern erstmals positiv', String(r.breakCf))}${row('Kumulierter Cashflow erstmals positiv', String(r.breakCum))}${row('Kumuliert inkl. Eigenkapital erstmals positiv', String(r.breakCumEk))}
        ${r.ihEmpf > 0 ? `<p class="hint">Empfohlene eigene Instandhaltungsrücklage: etwa ${eur(r.ihEmpf)} pro m² und Jahr (eingetragen: ${eur(+v.ihProM2 || 0)}).</p>` : ''}</section>
      <section class="set"><details><summary>Verlauf Jahr für Jahr</summary><div class="ct-table fin-table vm-table"><table><thead><tr><th>Jahr</th><th>Kaltmiete/Monat</th><th>Cashflow n. St./Monat</th><th>Kumuliert</th><th>Restschuld</th><th>Wert</th><th>Nettovermögen</th></tr></thead><tbody>
        ${r.years.slice(0, 31).map(x => `<tr><th>${x.year}</th><td>${eur(x.cold)}</td><td class="${x.cfNach < 0 ? 'neg' : 'pos'}">${eur(x.cfNach)}</td><td>${eur(x.cum)}</td><td>${eur(x.debt)}</td><td>${eur(x.value)}</td><td>${eur(x.value - x.debt)}</td></tr>`).join('')}
      </tbody></table></div></details></section>
      <p class="hint">Grobe Rechnung ohne Gewähr, keine Steuer- oder Finanzberatung.</p>`;
  }
  function view() {
    const v = state();
    const sc = scenarios();
    return `<div class="vm-kalk">
      <div class="vm-kalk-bar">
        <select data-kalk-load aria-label="Gespeicherte Rechnung laden"><option value="">${sc.length ? 'Gespeicherte Rechnung laden…' : 'Noch keine gespeicherten Rechnungen'}</option>${sc.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
        <button class="chip" data-kalk="save">${ms('add')} Speichern als …</button>
        <button class="chip" data-kalk="del">Gespeicherte löschen</button>
        <button class="chip" data-kalk="reset">Zurücksetzen</button>
      </div>
      <div class="vm-kalk-grid"><div class="vm-kalk-ins">${inputsHtml(v)}</div><div class="vm-kalk-out" id="vm-kalk-out">${outHtml(v)}</div></div>
    </div>`;
  }
  function refresh() { const o = $('#vm-kalk-out'); if (o) o.innerHTML = outHtml(state()); }
  // Werte aus der Bierdeckelrechnung übernehmen (Cent → Euro)
  const unfocus = () => { const a = document.activeElement; if (a && a.blur) a.blur(); }; // sonst zeichnet die App nicht neu
  function prefill(c) { const v = { ...cur(), price: c.price / 100, rent: c.rent / 100, area: c.area }; live = null; unfocus(); saveCur(v); }

  const TYPES = Object.fromEntries(FIELDS.map(([k, , u]) => [k, u]));
  document.addEventListener('input', ev => {
    const el = ev.target.closest('.vm-kalk [data-k]');
    if (!el) return;
    const k = el.dataset.k;
    live = { ...state(), [k]: TYPES[k] === 'txt' ? el.value : parse(el.value) };
    refresh();
  });
  document.addEventListener('change', ev => {
    const el = ev.target.closest('.vm-kalk [data-k]');
    if (el) { const v = live || state(); live = null; saveCur(v); return; }
    const sel = ev.target.closest('[data-kalk-load]');
    if (sel && sel.value) { const s = S.fmeta.find(m => m.id === sel.value); if (s) { live = null; unfocus(); saveCur({ ...DEF, ...s.v }); } }
  });
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-kalk]');
    if (!b) return;
    const a = b.dataset.kalk;
    if (a === 'save') {
      const v = state();
      const name = prompt('Name für diese Rechnung (z. B. „Wohnung Augsburg, Exposé 24.10.“)', v.name || '');
      if (!name) return;
      const old = scenarios().find(s => s.name === name);
      unfocus(); live = null;
      S.saveFmeta({ ...(old || { type: 'rkalk' }), name, v: { ...v, name } }); saveCur({ ...v, name });
    } else if (a === 'reset') { if (confirm('Alle Eingaben auf die Standardwerte zurücksetzen?')) { live = null; unfocus(); saveCur({ ...DEF }); } }
    else if (a === 'del') { const sel = $('[data-kalk-load]'); const s = sel && S.fmeta.find(m => m.id === sel.value); if (s && confirm(`„${s.name}“ löschen?`)) { unfocus(); S.deleteFmeta(s.id); } }
  });

  window.TB_VM_KALK = { view, prefill, compute, DEF };
})();
