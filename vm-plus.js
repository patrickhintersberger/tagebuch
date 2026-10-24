// Erweiterungen der Vermietungs-App (vor vermietung.js geladen, Schnittstelle window.TB_VERMIETUNG.api):
//   Bereich „Fristen“ (Abrechnungsfrist, Kaution, Zinsbindung, Spekulationsfrist, Wartungen, Garantien) und die Liste
//   für die Push-Mitteilungen des Servers (fmeta 'vm-alerts', inkl. „Miete bis zum 5. nicht da“),
//   je Immobilie die Reiter „Mieter“ (Kaution, Dokumente, Zählerstände, Mieterhöhung, Ein-/Auszug), „Reparaturen“
//   (mit 15-%-Grenze), „Anlage V“ (Steuer je Jahr, druckbar) und „Verlauf“ (Wert, Kredite, Eigenkapital).
// Daten in fmeta (Beträge in Cent):
//   rten zusätzlich: deposit, depositAt, depositDate, depositBack {date, amount, note}, docs [{name, url}], movein {k: true}, moveout {k: true}
//   robj zusätzlich: buyDate, kapp (15|20), vgl (Vergleichsmiete Cent/m²), bld (Gebäudeanteil der Anschaffungskosten), growth (% Wertsteigerung/Jahr)
//   {type: 'rmeter', obj, kind, date, value, reason, url}             Zählerstand
//   {type: 'rrep', obj, date, what, amount, kind (erhaltung|modern), url, warranty}   Reparatur
//   {type: 'rdue', obj, title, every (Monate, 0 = einmal), next}      Wartung/Termin
//   {id: 'vm-done', type: 'rdone', keys: [...]}                       erledigte Fristen
//   Kredit (fmeta 'loan' der Finanzen-App) zusätzlich: fixEnd (Ende der Zinsbindung)
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const A = () => window.TB_VERMIETUNG.api;
  const p2 = n => String(n).padStart(2, '0');
  const addMonths = (iso, n) => { const d = new Date(iso + 'T12:00'); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const st = { open: null, raise: {}, avYear: new Date().getFullYear() - 1, mieterTen: null };
  const fm = type => A().S.fmeta.filter(m => m.type === type);
  const done = () => new Set((A().S.fmeta.find(m => m.id === 'vm-done') || {}).keys || []);
  const setDone = (key, on) => { const k = done(); on ? k.add(key) : k.delete(key); A().save({ ...(A().S.fmeta.find(m => m.id === 'vm-done') || {}), id: 'vm-done', type: 'rdone', keys: [...k] }); };
  const linkBtn = (url, label, icon = 'description') => url ? `<a class="chip vm-doc" href="${A().esc(url)}" target="_blank" rel="noopener">${A().ms(icon)} ${label}</a>` : '';
  const httpsOk = u => /^https:\/\//i.test(String(u || '').trim());
  const objLoans = o => (o.loans || []).map(id => A().loansAll().find(l => l.id === id)).filter(Boolean);
  const tensOf = o => A().tens(o.id);
  const recentTens = o => tensOf(o).filter(t => !t.end || t.end >= addMonths(A().todayISO(), -12));

  // ---------- Mieterhöhung (§ 558 BGB, vereinfacht, keine Rechtsberatung) ----------
  // Frühestens 12 Monate nach der letzten Erhöhung verlangen, wirksam ab dem 3. Monat nach Zugang (also ≥ 15 Monate).
  // Kappungsgrenze: in 3 Jahren höchstens 20 % (bzw. 15 %, wo die Gemeinde in der Verordnung steht). Obergrenze zusätzlich
  // die ortsübliche Vergleichsmiete × Wohnfläche, wenn eingetragen.
  function raiseInfo(t, o) {
    const { steps, stepAt, todayISO } = A();
    const sts = steps(t);
    if (!sts.length) return null;
    // letzte Erhöhung: Änderung der Kaltmiete oder ein als Mieterhöhung markierter Schritt (auch nachgetragen)
    let last = t.start || sts[0].from;
    for (let i = 0; i < sts.length; i++) if (sts[i].raise || (i > 0 && (sts[i].cold || 0) !== (sts[i - 1].cold || 0))) last = sts[i].from > last ? sts[i].from : last;
    const today = todayISO();
    const askFrom = addMonths(last, 12);
    const askDate = askFrom > today ? askFrom : today;
    const eff = (() => { const d = new Date(askDate + 'T12:00'); d.setDate(1); d.setMonth(d.getMonth() + 3); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-01`; })();
    const cur = stepAt(t, today) || sts[sts.length - 1];
    const base = (stepAt(t, addMonths(eff, -36)) || sts[0]).cold || 0;
    const kapp = +(o.kapp || 20);
    const byKapp = Math.round(base * (1 + kapp / 100));
    const area = +t.area || +o.area || 0;
    const byVgl = o.vgl && area ? Math.round(o.vgl * area) : null;
    const max = byVgl != null ? Math.min(byKapp, byVgl) : byKapp;
    return { last, askFrom, eff, cur, base, kapp, byKapp, byVgl, area, max, plus: Math.max(0, max - (cur.cold || 0)) };
  }

  // ---------- Fristen ----------
  function deadlines() {
    const { objs, todayISO, fmt, eur, settings } = A();
    const today = todayISO(), y = +today.slice(0, 4), out = [];
    const dn = done();
    for (const o of objs()) {
      for (const t of tensOf(o)) {
        // Nebenkostenabrechnung: muss spätestens 12 Monate nach Ende des Abrechnungsjahres beim Mieter sein (§ 556 BGB)
        for (const yy of [y - 2, y - 1]) {
          const startY = (t.start || '0000').slice(0, 4), endY = (t.end || '9999').slice(0, 4);
          if (+startY > yy || +endY < yy) continue;
          const key = `abr:${t.id}:${yy}`;
          if (dn.has(key)) continue;
          out.push({ key, o, kind: 'abr', date: `${yy + 1}-12-31`, title: `Nebenkostenabrechnung ${yy} an ${t.name}`, body: `Muss bis ${fmt(`${yy + 1}-12-31`)} beim Mieter sein, sonst entfällt eine Nachzahlung.`, action: true, ten: t, y: yy });
        }
        // Kaution: nach dem Auszug in angemessener Frist abrechnen (üblich bis 6 Monate)
        if (t.end && t.deposit && !(t.depositBack && t.depositBack.date)) {
          const key = `kaution:${t.id}`;
          if (!dn.has(key)) out.push({ key, o, kind: 'kaution', date: addMonths(t.end, 6), title: `Kaution von ${t.name} abrechnen`, body: `${eur(t.deposit)} Kaution, Auszug ${fmt(t.end)} – spätestens nach etwa 6 Monaten zurückzahlen.`, action: true, ten: t });
        }
        // Mieterhöhung möglich (nur Info)
        if (!t.end || t.end > today) {
          const r = raiseInfo(t, o);
          if (r && r.plus > 0) out.push({ key: `raise:${t.id}:${r.askFrom}`, o, kind: 'raise', date: r.askFrom, title: `Mieterhöhung ${t.name} möglich`, body: `Ab ${fmt(r.askFrom)} verlangen, wirksam ab ${fmt(r.eff)}: bis zu ${eur(r.max)} kalt (+${eur(r.plus)} im Monat).`, info: true, ten: t });
        }
      }
      // Zinsbindung der verknüpften Kredite
      for (const l of objLoans(o)) {
        if (!l.fixEnd) continue;
        const plan = addMonths(l.fixEnd, -36), keyP = `zins-plan:${l.id}:${l.fixEnd}`, keyE = `zins:${l.id}:${l.fixEnd}`;
        if (!dn.has(keyP) && plan > addMonths(today, -36)) out.push({ key: keyP, o, kind: 'zins', date: plan, title: `Anschlussfinanzierung ${l.name} angehen`, body: `Zinsbindung endet ${fmt(l.fixEnd)}. Etwa 3 Jahre vorher Angebote vergleichen, ggf. Forward-Darlehen.`, action: true });
        if (!dn.has(keyE)) out.push({ key: keyE, o, kind: 'zins', date: l.fixEnd, title: `Zinsbindung ${l.name} endet`, body: `Bis dahin muss die Anschlussfinanzierung stehen.`, action: true });
      }
      // Spekulationsfrist (10 Jahre ab Kauf, nur Info, keine Steuerberatung)
      const buy = o.buyDate || (o.buyYear ? `${o.buyYear}-12-31` : '');
      if (buy) out.push({ key: `spek:${o.id}`, o, kind: 'spek', date: addMonths(buy, 120), title: `${o.name}: Verkauf ab hier steuerfrei`, body: `10 Jahre nach dem Kauf (${o.buyDate ? fmt(o.buyDate) : `Kaufjahr ${o.buyYear}, genaues Notardatum eintragen`}) ist ein Verkaufsgewinn im Privatvermögen steuerfrei.`, info: true });
      // Garantien aus dem Reparaturen-Tagebuch
      for (const r of fm('rrep').filter(x => x.obj === o.id && x.warranty && x.warranty >= today)) out.push({ key: `gar:${r.id}`, o, kind: 'garantie', date: r.warranty, title: `Garantie läuft ab: ${r.what}`, body: `Mängel bis ${fmt(r.warranty)} melden.`, info: true });
    }
    // Wartungen und eigene Termine
    for (const d of fm('rdue')) {
      const o = A().obj(d.obj);
      out.push({ key: `due:${d.id}:${d.next}`, o, kind: 'due', date: d.next, title: d.title, body: d.every ? `Alle ${d.every} Monate${o ? ` · ${o.name}` : ''}` : (o ? o.name : ''), action: true, due: d });
    }
    void settings;
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  // Liste für den Server-Lauf (Push um 8 Uhr): Erinnerung 14 Tage vorher und am Tag selbst, dazu je Mieter „Miete bis zum 5. nicht da“
  function syncAlerts() {
    const { objs, current, stepAt, steps, warm, todayISO, eur, fold, S, save } = A();
    const today = todayISO(), items = [];
    for (const d of deadlines()) {
      if (!d.action) continue;
      const url = d.kind === 'abr' || d.kind === 'kaution' ? `./vermietung.html#objekt-${d.o ? d.o.id : ''}` : './vermietung.html#fristen';
      const pre = addDays(d.date, -14);
      if (pre >= addDays(today, -7)) items.push({ key: `frist:${d.key}@pre`, date: pre, title: `In 14 Tagen: ${d.title}`, body: d.body, url });
      items.push({ key: `frist:${d.key}@due`, date: d.date < today ? today : d.date, title: d.date < today ? `Überfällig: ${d.title}` : `Heute: ${d.title}`, body: d.body, url });
    }
    for (const o of objs()) for (const t of current(o)) for (const off of [0, 1]) {
      const m = addMonths(today.slice(0, 7) + '-01', off), s = stepAt(t, m) || steps(t)[0];
      if (!s || (t.start && t.start > addDays(m, 4))) continue;
      const mon = MONTHS[+m.slice(5, 7) - 1];
      items.push({ key: `miete:${t.id}:${m.slice(0, 7)}`, date: m.slice(0, 8) + '05', title: `Miete von ${t.name} fehlt noch`, body: `${mon}: ${eur(warm(s))} bis zum 5. nicht eingegangen (${o.name}).`, url: `./vermietung.html#objekt-${o.id}`,
        rent: { month: m.slice(0, 7), from: m, amount: warm(s), match: fold(t.match || ''), tx: (t.tx || []).slice(-24) } });
    }
    const old = S.fmeta.find(m => m.id === 'vm-alerts');
    if (old && JSON.stringify(old.items) === JSON.stringify(items)) return;
    save({ ...(old || {}), id: 'vm-alerts', type: 'ralerts', at: Date.now(), items });
  }
  function fristenView() {
    const { objs, fmt, esc, ms, eur, todayISO } = A();
    const today = todayISO(), soon = addDays(today, 60);
    const list = deadlines();
    const cls = d => d.date < today && !d.info ? 'over' : d.date <= soon ? 'soon' : 'later';
    const row = d => `<div class="vp-due ${cls(d)}${d.info ? ' info' : ''}"><div class="vp-due-date"><b>${fmt(d.date)}</b><small>${d.date < today ? (d.info ? 'seit' : 'überfällig') : d.date <= soon ? 'bald' : ''}</small></div>
      <div class="vp-due-main"><b>${esc(d.title)}</b><small>${esc(d.body)}</small></div>
      <div class="row-btns">${d.kind === 'abr' ? `<button class="chip" data-vm="print" data-id="${esc(d.ten.id)}" data-y="${d.y}">${ms('description')} Abrechnung</button>` : ''}
        ${d.kind === 'due' ? `<button class="chip" data-vp="due-done" data-id="${esc(d.due.id)}">${ms('check')} Erledigt</button><button class="icon-btn" data-vp="due-del" data-id="${esc(d.due.id)}" aria-label="Termin löschen">${ms('delete')}</button>`
          : d.action ? `<button class="chip" data-vp="done" data-k="${esc(d.key)}">${ms('check')} Erledigt</button>` : ''}</div></div>`;
    const over = list.filter(d => d.date < today && !d.info), next = list.filter(d => d.date >= today && d.date <= addMonths(today, 12)), later = list.filter(d => d.date > addMonths(today, 12) || (d.info && d.date < today));
    const loans = objs().flatMap(o => objLoans(o).map(l => ({ o, l })));
    const sug = [['Gastherme warten', 12], ['Rauchmelder prüfen', 12], ['Schornsteinfeger', 12], ['Dachrinne reinigen', 12], ['Legionellenprüfung', 36]];
    syncAlerts();
    return `${over.length ? `<section class="set"><h3 class="vp-red">${ms('warning')} Überfällig (${over.length})</h3>${over.map(row).join('')}</section>` : ''}
      <section class="set"><h3>Nächste 12 Monate</h3>${next.map(row).join('') || '<p class="hint">Nichts fällig.</p>'}</section>
      ${later.length ? `<details class="set"><summary>Später und Info (${later.length})</summary>${later.map(row).join('')}</details>` : ''}
      <section class="set"><h3>Wartung oder Termin anlegen</h3>
        <div class="row-btns left">${sug.map(([n, e]) => `<button class="chip" data-vp="due-sug" data-t="${esc(n)}" data-e="${e}">${ms('add')} ${esc(n)}</button>`).join('')}</div>
        <form class="vm-grid vp-form" data-vp-form="due">
          <label>Was<input name="title" required placeholder="z. B. Gastherme warten" value="${esc((st.open && st.open.title) || '')}"></label>
          <label>Immobilie<select name="obj">${objs().map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></label>
          <label>Nächstes Mal<input name="next" type="date" required value="${esc((st.open && st.open.next) || addMonths(today, 1))}"></label>
          <label>Wiederholen alle … Monate (0 = einmal)<input name="every" inputmode="numeric" value="${esc(String((st.open && st.open.every) != null ? st.open.every : 12))}"></label>
          <button class="btn small">Anlegen</button></form></section>
      <section class="set"><h3>Daten für die Fristen</h3>
        ${loans.map(({ o, l }) => `<form class="vp-inline" data-vp-form="fix" data-id="${esc(l.id)}"><span>${esc(l.name)} <small>(${esc(o.name)})</small>: Zinsbindung bis</span><input name="fix" type="date" value="${esc(l.fixEnd || '')}"><button class="btn ghost small">Speichern</button></form>`).join('') || '<p class="hint">Keine Kredite verknüpft (bei der Immobilie unter „Ändern“).</p>'}
        ${objs().map(o => `<form class="vp-inline" data-vp-form="buydate" data-id="${esc(o.id)}"><span>${esc(o.name)}: Kaufdatum (Notarvertrag)</span><input name="d" type="date" value="${esc(o.buyDate || '')}"><button class="btn ghost small">Speichern</button></form>`).join('')}
        <p class="hint">Am Handy kommen Erinnerungen 14 Tage vorher und am Tag selbst, dazu eine Meldung, wenn bis zum 5. keine Miete da ist – sofern in der Finanzen-App „Mitteilungen einschalten“ an ist. Keine Rechts- oder Steuerberatung.</p></section>`;
  }

  // ---------- Reiter „Mieter“ ----------
  const MOVEIN = [['vertrag', 'Mietvertrag unterschrieben (als Link hinterlegt)'], ['kaution', 'Kaution eingegangen'], ['protokoll', 'Übergabeprotokoll mit Fotos'], ['zaehler', 'Zählerstände abgelesen'], ['meldung', 'Wohnungsgeberbestätigung für das Einwohnermeldeamt ausgestellt'], ['schluessel', 'Schlüssel übergeben (Anzahl notiert)'], ['vorauszahlung', 'Nebenkosten-Vorauszahlung festgelegt'], ['versorger', 'Versorger informiert (Strom, Gas, Internet – wer zahlt was)'], ['briefkasten', 'Name an Briefkasten und Klingel']];
  const MOVEOUT = [['kuendigung', 'Kündigung schriftlich bestätigt (Auszugsdatum)'], ['termin', 'Termin für die Wohnungsübergabe'], ['protokoll', 'Übergabeprotokoll mit Fotos, Schäden notiert'], ['zaehler', 'Zählerstände abgelesen'], ['schluessel', 'Alle Schlüssel zurück'], ['anschrift', 'Neue Anschrift des Mieters notiert'], ['abrechnung', 'Nebenkosten anteilig abrechnen (nächste Abrechnung)'], ['kaution', 'Kaution abrechnen (bis etwa 6 Monate)'], ['nachmieter', 'Anzeige / Nachmieter, Besichtigungen'], ['renovierung', 'Renovierung / Reparaturen vor Neuvermietung']];
  const METER_KINDS = { gas: ['Gas', 'm³'], strom: ['Strom', 'kWh'], wasser: ['Wasser', 'm³'], warmwasser: ['Warmwasser', 'm³'], heizung: ['Heizung/Wärme', 'kWh'], oel: ['Heizöl', 'l'] };
  function meterHtml(o) {
    const { fmt, esc, ms, num, todayISO } = A();
    const list = fm('rmeter').filter(m => m.obj === o.id).sort((a, b) => b.date.localeCompare(a.date));
    const kinds = [...new Set(list.map(m => m.kind))];
    const usage = k => {
      const l = list.filter(m => m.kind === k).sort((a, b) => a.date.localeCompare(b.date));
      if (l.length < 2) return '';
      const a = l[l.length - 2], b = l[l.length - 1], days = (Date.parse(b.date) - Date.parse(a.date)) / 864e5;
      if (days < 7) return '';
      const perYear = (b.value - a.value) / days * 365;
      return `≈ ${num(Math.round(perYear))} ${METER_KINDS[k] ? METER_KINDS[k][1] : ''} im Jahr (aus den letzten zwei Ständen)`;
    };
    return `<section class="set"><h3>${ms('speed')} Zählerstände</h3>
      ${kinds.map(k => `<h4 class="vm-h4">${METER_KINDS[k] ? METER_KINDS[k][0] : esc(k)} <small>${usage(k)}</small></h4>
        ${list.filter(m => m.kind === k).slice(0, 6).map(m => `<div class="ms-row"><span>${fmt(m.date)}${m.reason ? ` · ${esc(m.reason)}` : ''}</span><span>${num(m.value)} ${METER_KINDS[k] ? METER_KINDS[k][1] : ''} ${linkBtn(m.url, 'Foto', 'photo_camera')}<button class="icon-btn" data-vp="meter-del" data-id="${esc(m.id)}" aria-label="Zählerstand löschen">${ms('close')}</button></span></div>`).join('')}`).join('') || '<p class="hint">Noch keine Zählerstände. Beim Ein- und Auszug und einmal im Jahr ablesen – dann merkst du früh, wenn ein Abschlag (z. B. Gas) nicht passt.</p>'}
      <form class="vm-grid vp-form" data-vp-form="meter" data-obj="${esc(o.id)}">
        <label>Zähler<select name="kind">${Object.entries(METER_KINDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></label>
        <label>Datum<input name="date" type="date" value="${todayISO()}" required></label>
        <label>Stand<input name="value" inputmode="decimal" required placeholder="z. B. 12345,6"></label>
        <label>Anlass<select name="reason"><option>Jahresablesung</option><option>Einzug</option><option>Auszug</option><option>Zwischendurch</option></select></label>
        <label>Foto (Drive-Link, optional)<input name="url" type="url" placeholder="https://…"></label>
        <button class="btn small">Speichern</button></form></section>`;
  }
  function tenantCard(t, o) {
    const { fmt, esc, ms, eur, de, steps, stepAt, todayISO } = A();
    const today = todayISO(), r = raiseInfo(t, o), rs = st.raise[t.id] || {};
    const checklist = (kind, items, data) => `<div class="vp-check">${items.map(([k, label]) => `<label><input type="checkbox" data-vp="chk" data-id="${esc(t.id)}" data-kind="${kind}" data-k="${k}"${data && data[k] ? ' checked' : ''}> ${label}</label>`).join('')}</div>`;
    const inDone = MOVEIN.filter(([k]) => (t.movein || {})[k]).length, outDone = MOVEOUT.filter(([k]) => (t.moveout || {})[k]).length;
    const showIn = (t.start || '') >= addMonths(today, -6), showOut = !!t.end;
    return `<section class="set vp-ten"><h3>${ms('person')} ${esc(t.name)} <small>${t.start ? `seit ${fmt(t.start)}` : ''}${t.end ? ` · Auszug ${fmt(t.end)}` : ''}</small></h3>
      <h4 class="vm-h4">Kaution</h4>
      <form class="vm-grid vp-form" data-vp-form="deposit" data-id="${esc(t.id)}">
        <label>Höhe<input name="deposit" inputmode="decimal" value="${de(t.deposit)}" placeholder="z. B. 5.490,00"></label>
        <label>Wo liegt sie (Konto/Sparbuch)<input name="at" value="${esc(t.depositAt || '')}" placeholder="z. B. Kautionskonto Sparkasse"></label>
        <label>Erhalten am<input name="date" type="date" value="${esc(t.depositDate || '')}"></label>
        ${t.end ? `<label>Zurückgezahlt am<input name="backDate" type="date" value="${esc((t.depositBack || {}).date || '')}"></label><label>Zurückgezahlt (Betrag)<input name="backAmt" inputmode="decimal" value="${de((t.depositBack || {}).amount)}"></label><label>Abzüge, Grund<input name="backNote" value="${esc((t.depositBack || {}).note || '')}"></label>` : ''}
        <button class="btn ghost small">Speichern</button></form>
      ${t.deposit ? `<p class="hint">Kaution ${eur(t.deposit)}${t.depositAt ? ` auf ${esc(t.depositAt)}` : ''}. Höchstens 3 Kaltmieten sind erlaubt${(() => { const s = stepAt(t, t.start || today) || steps(t)[0]; return s && t.deposit > 3 * (s.cold || 0) ? ' – <b>hier ist sie höher, bitte prüfen</b>' : ''; })()}. Sie muss getrennt von deinem Geld liegen (eigenes Konto).</p>` : ''}
      <h4 class="vm-h4">Dokumente</h4>
      <div class="row-btns left">${t.doc ? linkBtn(t.doc, 'Mietvertrag') : ''}${(t.docs || []).map((d, i) => `${linkBtn(d.url, esc(d.name))}<button class="icon-btn" data-vp="doc-del" data-id="${esc(t.id)}" data-i="${i}" aria-label="${esc(d.name)} entfernen">${ms('close')}</button>`).join('')}${!t.doc && !(t.docs || []).length ? '<span class="hint">Noch keine Dokumente. Den Mietvertrag verlinkst du in der Übersicht beim Mieter.</span>' : ''}</div>
      <form class="vp-inline" data-vp-form="doc" data-id="${esc(t.id)}"><input name="name" placeholder="z. B. Übergabeprotokoll" required><input name="url" type="url" placeholder="Drive-Link https://…" required><button class="btn ghost small">${ms('link')} Hinzufügen</button></form>
      ${r ? `<h4 class="vm-h4">Mieterhöhung</h4>
        <div class="ms-row"><span>Letzte Änderung der Kaltmiete</span><b>${fmt(r.last)}</b></div>
        <div class="ms-row"><span>Frühestens verlangen ab</span><b>${fmt(r.askFrom)}</b></div>
        <div class="ms-row"><span>Wirksam frühestens ab</span><b>${fmt(r.eff)}</b></div>
        <div class="ms-row"><span>Kaltmiete jetzt</span><b>${eur(r.cur.cold)}</b></div>
        <div class="ms-row"><span>Kappungsgrenze ${r.kapp} % auf ${eur(r.base)} (Miete vor 3 Jahren)</span><b>${eur(r.byKapp)}</b></div>
        ${r.byVgl != null ? `<div class="ms-row"><span>Vergleichsmiete ${eur(o.vgl)}/m² × ${A().num(r.area)} m²</span><b>${eur(r.byVgl)}</b></div>` : ''}
        <div class="ms-row tot"><span>Höchstens möglich</span><b>${eur(r.max)} <small class="vp-plus">${r.plus ? `+${eur(r.plus)} im Monat, +${eur(r.plus * 12)} im Jahr` : 'keine Erhöhung möglich'}</small></b></div>
        <form class="vm-grid vp-form" data-vp-form="raise" data-id="${esc(t.id)}" data-obj="${esc(o.id)}">
          <label>Kappungsgrenze<select name="kapp"><option value="20"${r.kapp === 20 ? ' selected' : ''}>20 % (normal)</option><option value="15"${r.kapp === 15 ? ' selected' : ''}>15 % (Gemeinde mit angespanntem Wohnungsmarkt)</option></select></label>
          <label>Ortsübliche Vergleichsmiete €/m² (Mietspiegel)<input name="vgl" inputmode="decimal" value="${de(o.vgl)}" placeholder="z. B. 12,50"></label>
          <label>Neue Kaltmiete für den Brief<input name="cold" inputmode="decimal" value="${de(rs.cold || (r.plus ? r.max : ''))}"></label>
          <label>Begründung<select name="why"><option value="mietspiegel">Mietspiegel</option><option value="vergleich">Drei Vergleichswohnungen</option><option value="gutachten">Gutachten</option></select></label>
          <div class="row-btns left"><button class="btn ghost small" name="save" value="1">Übernehmen</button><button class="btn small" name="letter" value="1">${ms('description')} Brief erstellen</button></div></form>
        <h4 class="vm-h4">Bisherige Mieterhöhungen</h4>
        ${steps(t).filter((x, i, a) => x.raise || (i > 0 && (x.cold || 0) !== (a[i - 1].cold || 0))).reverse().map(x => `<div class="ms-row"><span>ab ${fmt(x.from)} · kalt ${eur(x.cold)}</span><span>${x.doc ? linkBtn(x.doc, 'Brief') : `<button class="chip" data-vp="raise-doc" data-id="${esc(t.id)}" data-from="${esc(x.from)}">${ms('link')} Brief verlinken</button>`}</span></div>`).join('') || '<p class="hint">Noch keine eingetragen.</p>'}
        <form class="vm-grid vp-form" data-vp-form="raise-add" data-id="${esc(t.id)}">
          <label>Mieterhöhung nachtragen: gilt ab<input name="from" type="date" required value="${esc((st.raiseDoc && st.raiseDoc.id === t.id && st.raiseDoc.from) || '')}"></label>
          <label>Neue Kaltmiete<input name="cold" inputmode="decimal" placeholder="leer = Kaltmiete an dem Tag" value="${esc(st.raiseDoc && st.raiseDoc.id === t.id ? de((stepAt(t, st.raiseDoc.from) || {}).cold) : '')}"></label>
          <label>Brief / Zustimmung (Drive-Link)<input name="doc" type="url" inputmode="url" placeholder="https://drive.google.com/…"></label>
          <button class="btn ghost small">Speichern</button></form>
        <p class="hint">Vereinfacht nach § 558 BGB, keine Rechtsberatung. Gilt nicht bei Staffel- oder Indexmiete. Ob deine Gemeinde unter die 15-%-Grenze fällt, steht in der bayerischen Mieterschutzverordnung.</p>` : ''}
      ${showIn ? `<details class="vp-details"${inDone < MOVEIN.length ? ' open' : ''}><summary>${ms('login')} Einzug-Checkliste (${inDone}/${MOVEIN.length})</summary>${checklist('movein', MOVEIN, t.movein)}</details>` : ''}
      ${showOut ? `<details class="vp-details" open><summary>${ms('logout')} Auszug-Checkliste (${outDone}/${MOVEOUT.length})</summary>${checklist('moveout', MOVEOUT, t.moveout)}</details>`
        : `<details class="vp-details"><summary>${ms('logout')} Mieterwechsel: Auszug-Checkliste</summary><p class="hint">Trag beim Mieter ein Auszugsdatum ein („Mieter“ ändern), dann erscheint die Liste hier offen.</p>${checklist('moveout', MOVEOUT, t.moveout)}</details>`}
    </section>`;
  }
  function mieterView(o) {
    const list = recentTens(o);
    return `${list.map(t => tenantCard(t, o)).join('') || '<p class="hint">Noch kein Mieter angelegt (Übersicht → „Mieter anlegen“).</p>'}${meterHtml(o)}`;
  }

  // ---------- Reiter „Reparaturen“ (15-%-Grenze: anschaffungsnahe Herstellungskosten, § 6 Abs. 1 Nr. 1a EStG) ----------
  function bldValue(o) { return o.bld || (o.afa ? Math.round(o.afa / 0.02) : 0); }
  function repView(o) {
    const { fmt, esc, ms, eur, de, todayISO } = A();
    const list = fm('rrep').filter(r => r.obj === o.id).sort((a, b) => b.date.localeCompare(a.date));
    const years = [...new Set(list.map(r => +r.date.slice(0, 4)))].sort((a, b) => b - a);
    const buy = o.buyDate || (o.buyYear ? `${o.buyYear}-01-01` : '');
    const limitEnd = buy ? addMonths(buy, 36) : '';
    const inWindow = buy && todayISO() <= addMonths(limitEnd, 12);
    const bv = bldValue(o), limit = Math.round(bv * 0.15);
    const sum3 = buy ? list.filter(r => r.date >= buy && r.date < limitEnd).reduce((s, r) => s + (r.amount || 0), 0) : 0;
    const net = Math.round(sum3 / 1.19);
    const pct = limit ? Math.min(100, Math.round(net / limit * 100)) : 0;
    return `${inWindow ? `<section class="set"><h3>${ms('warning')} 15-%-Grenze (erste 3 Jahre nach dem Kauf)</h3>
        <p class="hint">Bis ${fmt(limitEnd)} gilt: Renovierungen über 15 % des Gebäudewerts (ohne USt) sind nicht sofort absetzbar, sondern laufen über die AfA. Keine Steuerberatung – vor großen Aufträgen mit Peschel abstimmen.</p>
        <div class="ms-row"><span>Bisher (brutto ${eur(sum3)}, netto ≈)</span><b>${eur(net)}</b></div>
        <div class="ms-row"><span>Grenze 15 % von ${eur(bv)} Gebäudewert</span><b>${eur(limit)}</b></div>
        <div class="vp-bar"><i style="width:${pct}%" class="${pct >= 90 ? 'over' : pct >= 70 ? 'warn' : ''}"></i></div>
        <div class="ms-row tot"><span>${net <= limit ? 'Noch Luft' : 'Grenze überschritten um'}</span><b class="${net > limit ? 'neg' : ''}">${eur(Math.abs(limit - net))}</b></div>
        <form class="vp-inline" data-vp-form="bld" data-id="${esc(o.id)}"><span>Gebäudewert (Anschaffungskosten ohne Grundstück)</span><input name="bld" inputmode="decimal" value="${de(bv)}"><button class="btn ghost small">Speichern</button></form></section>` : ''}
      <section class="set"><h3>${ms('handyman')} Reparatur eintragen</h3>
        <form class="vm-grid vp-form" data-vp-form="rep" data-obj="${esc(o.id)}">
          <label>Was<input name="what" required placeholder="z. B. Therme getauscht"></label>
          <label>Datum<input name="date" type="date" required value="${todayISO()}"></label>
          <label>Kosten (brutto)<input name="amount" inputmode="decimal" required placeholder="z. B. 1.250,00"></label>
          <label>Art<select name="kind"><option value="erhaltung">Erhaltung / Reparatur</option><option value="modern">Modernisierung / Ausbau</option></select></label>
          <label>Garantie bis (optional)<input name="warranty" type="date"></label>
          <label>Rechnung (Drive-Link, optional)<input name="url" type="url" placeholder="https://…"></label>
          <button class="btn small">Speichern</button></form></section>
      ${years.map(y => { const l = list.filter(r => r.date.startsWith(String(y))); return `<section class="set"><h3>${y} <small>· ${eur(l.reduce((s, r) => s + (r.amount || 0), 0))}</small></h3>
        ${l.map(r => `<div class="ms-row"><span>${fmt(r.date)} · ${esc(r.what)}${r.kind === 'modern' ? ' <small class="fin-tag">Modernisierung</small>' : ''}${r.warranty ? ` <small>Garantie bis ${fmt(r.warranty)}</small>` : ''}</span><span><b>${eur(r.amount)}</b> ${linkBtn(r.url, 'Rechnung')}<button class="icon-btn" data-vp="rep-del" data-id="${esc(r.id)}" aria-label="Eintrag löschen">${ms('close')}</button></span></div>`).join('')}</section>`; }).join('') || '<p class="hint">Noch keine Reparaturen eingetragen.</p>'}`;
  }

  // ---------- Reiter „Anlage V“ ----------
  // Zuflussprinzip vereinfacht: Mieteingänge des Jahres (laut Bankbuchungen), aufgeteilt in Kaltmiete und Umlagen nach dem
  // Verhältnis der Soll-Miete im Monat; Werbungskosten: AfA, Schuldzinsen (aus dem Tilgungsplan), Kosten des Jahres,
  // Reparaturen (Erhaltungsaufwand). Grobe Zusammenstellung für den Steuerberater, keine Steuerberatung.
  function loanYearInterest(l, y) {
    const F = A().F, day = l.day || +l.start.slice(8, 10);
    let z = 0, partial = false;
    for (let m = 1; m <= 12; m++) {
      const d = `${y}-${p2(m)}-${p2(Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`;
      if (d <= l.start) { partial = true; continue; }
      const r = F._test.loanAt(l, addDays(d, -1)) || { bal: l.principal || 0 };
      if (!r.bal) break;
      z += Math.min(l.payment || 0, Math.round((r.bal || 0) * (l.rate || 0) / 1200));
    }
    return { z, partial };
  }
  function avCalc(o, y) {
    const { tens, payGrid, warm, costs } = A();
    let cold = 0, uml = 0;
    for (const t of tens(o.id)) for (const r of payGrid(t, y).rows) {
      if (!r.istSum) continue;
      const share = r.r && warm(r.r) ? (r.r.cold || 0) / warm(r.r) : 1;
      cold += Math.round(r.istSum * share); uml += r.istSum - Math.round(r.istSum * share);
    }
    const loans = objLoans(o).map(l => ({ l, ...loanYearInterest(l, y) }));
    const cost = costs(o.id, y).map(c => ({ name: c.name, amount: c.amount || 0 }));
    const reps = fm('rrep').filter(r => r.obj === o.id && r.date.startsWith(String(y)));
    const erh = reps.filter(r => r.kind !== 'modern').reduce((s, r) => s + (r.amount || 0), 0);
    const mod = reps.filter(r => r.kind === 'modern').reduce((s, r) => s + (r.amount || 0), 0);
    const afa = o.afa || 0;
    const zins = loans.reduce((s, x) => s + x.z, 0), costSum = cost.reduce((s, c) => s + c.amount, 0);
    const wk = afa + zins + costSum + erh;
    return { y, cold, uml, ein: cold + uml, loans, cost, costSum, erh, mod, afa, zins, wk, res: cold + uml - wk };
  }
  function avTable(o, r) {
    const { eur, esc } = A();
    const line = (label, v, cls = '') => `<div class="ms-row ${cls}"><span>${label}</span><b class="${v < 0 ? 'neg' : ''}">${eur(v)}</b></div>`;
    return `<h4 class="vm-h4">Einnahmen</h4>${line('Mieteinnahmen (Kaltmiete)', r.cold)}${line('Umlagen (Nebenkosten-Vorauszahlungen)', r.uml)}${line('Summe Einnahmen', r.ein, 'tot')}
      <h4 class="vm-h4">Werbungskosten</h4>${line('Abschreibung (AfA)', r.afa)}
      ${r.loans.map(x => line(`Schuldzinsen ${esc(x.l.name)}${x.partial ? ' (erst ab Planbeginn)' : ''}`, x.z)).join('') || line('Schuldzinsen', 0)}
      ${r.cost.map(c => line(esc(c.name), c.amount)).join('')}
      ${r.erh ? line('Erhaltungsaufwand (Reparaturen)', r.erh) : ''}
      ${line('Summe Werbungskosten', r.wk, 'tot')}
      ${line(r.res >= 0 ? 'Überschuss (zu versteuern)' : 'Verlust (mindert deine Steuer)', r.res, 'tot big')}
      ${r.mod ? `<p class="hint">Modernisierungen ${eur(r.mod)} sind nicht enthalten – die laufen meist über die AfA (mit Peschel klären).</p>` : ''}`;
  }
  function avView(o) {
    const { ms, esc } = A();
    const y = st.avYear, now = new Date().getFullYear();
    const r = avCalc(o, y);
    return `<div class="chips vm-years">${[now, now - 1, now - 2, now - 3].map(x => `<button class="chip" data-vp="av-year" data-y="${x}" aria-pressed="${x === y}">${x}</button>`).join('')}</div>
      <section class="set"><h3>${ms('receipt')} Anlage V ${y} · ${esc(o.name)}</h3>${avTable(o, r)}
        <div class="row-btns left"><button class="btn small" data-vp="av-print" data-id="${esc(o.id)}" data-y="${y}">${ms('description')} Als PDF für Peschel</button></div>
        <p class="hint">Zusammengestellt aus den Mieteingängen laut Bank, deinen Kosten des Jahres, den Reparaturen, der AfA und den Zinsen aus dem Tilgungsplan. Nachzahlungen/Guthaben aus Nebenkostenabrechnungen und Kosten, die nicht eingetragen sind, fehlen. Grobe Zusammenstellung, keine Steuerberatung.</p></section>`;
  }

  // ---------- Reiter „Verlauf“ (Wert, Kredite, Eigenkapital) ----------
  function verlaufView(o) {
    const { S, F, eur, esc, ms, num } = A();
    const now = new Date().getFullYear();
    const vals = S.fmeta.filter(m => m.type === 'asset' && m.name === o.asset && m.date).sort((a, b) => a.date.localeCompare(b.date));
    const first = o.buyYear || (vals[0] ? +vals[0].date.slice(0, 4) : now);
    const g = o.growth == null ? 2 : +o.growth;
    const lastVal = vals.length ? vals[vals.length - 1] : null;
    const loans = objLoans(o);
    const rows = [];
    for (let y = first; y <= now + 10; y++) {
      const end = `${y}-12-31`;
      let v = null;
      const past = vals.filter(x => x.date <= end);
      if (y <= now) v = past.length ? past[past.length - 1].amount : (y === o.buyYear && o.buy ? o.buy : null);
      else if (lastVal) v = Math.round(lastVal.amount * Math.pow(1 + g / 100, y - now));
      let debt = 0, known = true;
      for (const l of loans) { const r = F._test.loanAt(l, end); if (r) debt += r.bal; else known = false; }
      rows.push({ y, v, debt: loans.length && known ? debt : null, eq: v != null && loans.length && known ? v - debt : null, future: y > now });
    }
    const pts = rows.filter(r => r.eq != null);
    const W = 640, H = 200, P = 36;
    let chart = '';
    if (pts.length > 1) {
      const max = Math.max(...pts.map(r => Math.max(r.v, r.debt))), min = Math.min(0, ...pts.map(r => r.eq));
      const x = i => P + i * (W - P - 10) / (pts.length - 1), yv = v => H - 24 - (v - min) / ((max - min) || 1) * (H - 40);
      const path = k => pts.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yv(r[k]).toFixed(1)}`).join(' ');
      chart = `<svg class="vp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wert, Kredite und Eigenkapital"><path d="${path('v')}" class="vp-l-v"/><path d="${path('debt')}" class="vp-l-d"/><path d="${path('eq')}" class="vp-l-e"/>
        ${pts.map((r, i) => i % Math.ceil(pts.length / 8) === 0 || i === pts.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="vp-ax">${r.y}</text>` : '').join('')}</svg>
        <div class="vp-legend"><span><i class="vp-l-v"></i>Wert</span><span><i class="vp-l-d"></i>Kredite</span><span><i class="vp-l-e"></i>Eigenkapital</span></div>`;
    }
    return `<section class="set"><h3>${ms('show_chart')} Vermögensverlauf · ${esc(o.name)}</h3>
      ${!o.asset ? '<p class="hint">Vermögenswert noch nicht verknüpft – bei der Immobilie unter „Ändern“ auswählen.</p>' : ''}
      ${!loans.length ? '<p class="hint">Kein Kredit verknüpft – bei der Immobilie unter „Ändern“ auswählen.</p>' : ''}
      ${chart}
      <div class="ct-table fin-table"><table><thead><tr><th>Jahr</th><th>Wert</th><th>Kredite</th><th>Eigenkapital</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="${r.future ? 'muted' : ''}"><th>${r.y}${r.future ? ' <small>Prognose</small>' : ''}</th><td>${r.v != null ? eur(r.v) : ''}</td><td>${r.debt != null ? eur(-r.debt) : ''}</td><td>${r.eq != null ? `<b>${eur(r.eq)}</b>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <form class="vp-inline" data-vp-form="growth" data-id="${esc(o.id)}"><span>Wertsteigerung für die Prognose</span><input name="g" inputmode="decimal" value="${num(g)}"><span>% im Jahr</span><button class="btn ghost small">Übernehmen</button></form>
      <p class="hint">Vergangene Werte aus „Vermögen“ in der Finanzen-App (bei der Immobilie verknüpft), Kredite aus den Tilgungsplänen (vor Planbeginn unbekannt). Zukunft: Wert mit ${num(g)} % pro Jahr, Kredite nach Plan.</p></section>`;
  }

  // ---------- Druck: Anlage V und Mieterhöhungsbrief ----------
  function print(p) {
    const { obj, ten, eur, esc, fmt, ms, sender, todayISO, num } = A();
    const bar = `<div class="vm-print-bar"><button class="btn ghost small" data-vm="print-close">${ms('arrow_back')} Zurück</button><button class="btn small" data-vm="print-go">${ms('print')} Drucken / PDF</button></div>`;
    if (p.kind === 'av') {
      const o = obj(p.obj); if (!o) return '';
      return `${bar}<article class="vm-letter"><h2>Einkünfte aus Vermietung ${p.y}</h2><p>${esc(o.name)}${o.addr ? ` · ${esc(o.addr)}` : ''}</p>${avTable(o, avCalc(o, p.y))}
        <p class="hint">Erstellt am ${fmt(todayISO())} aus Patricks Vermietungs-App. Grobe Zusammenstellung als Grundlage für die Anlage V, keine Steuerberatung.</p></article>`;
    }
    if (p.kind === 'raise') {
      const t = ten(p.id), o = t && obj(t.obj); if (!t || !o) return '';
      const r = raiseInfo(t, o), s = sender(o), area = r.area;
      const why = { mietspiegel: `dem aktuellen Mietspiegel der Gemeinde, nach dem die ortsübliche Vergleichsmiete für vergleichbare Wohnungen ${o.vgl ? `bei ${eur(o.vgl)} je m²` : 'bei [Betrag] je m²'} liegt`, vergleich: 'drei vergleichbaren Wohnungen (Anlage: Adressen, Größe, Miete je m²)', gutachten: 'dem beigefügten Gutachten eines Sachverständigen' }[p.why || 'mietspiegel'];
      const toAddr = (t.addr || o.addr || '').split(/\s*,\s*|\n/).filter(Boolean);
      return `${bar}<article class="vm-letter">
        <p class="vm-from">${esc(s.landlord || '')}${s.laddr ? ` · ${esc(s.laddr)}` : ''}</p>
        <p>${esc(t.toName || t.name)}<br>${toAddr.map(esc).join('<br>')}</p>
        <p style="text-align:right">${esc(s.place || '')}${s.place ? ', ' : ''}${fmt(todayISO())}</p>
        <p><b>Mieterhöhungsverlangen nach § 558 BGB – Wohnung ${esc(o.addr || o.name)}</b></p>
        <p>${esc(t.salut || 'Guten Tag')},</p>
        <p>die Kaltmiete für Ihre Wohnung (${num(area)} m²) beträgt derzeit ${eur(r.cur.cold)} und ist seit ${fmt(r.last)} unverändert. Ich bitte Sie, einer Erhöhung der Kaltmiete auf <b>${eur(p.cold)}</b> (${area ? `${eur(Math.round(p.cold / area))} je m²` : ''}) mit Wirkung ab <b>${fmt(r.eff)}</b> zuzustimmen.</p>
        <p>Die neue Miete übersteigt die ortsübliche Vergleichsmiete nicht. Zur Begründung beziehe ich mich auf ${why}. Die Kappungsgrenze von ${r.kapp} % innerhalb von drei Jahren ist eingehalten. Die Nebenkosten-Vorauszahlung bleibt unverändert.</p>
        <p>Bitte erteilen Sie Ihre Zustimmung schriftlich bis zum Ende des zweiten Kalendermonats nach Zugang dieses Schreibens.</p>
        <p>Mit freundlichen Grüßen</p><p><br>${esc(s.landlord || '')}</p>
        <p class="hint vm-noprint">Vorlage, keine Rechtsberatung. Vor dem Versand prüfen: Mietspiegel-Wert, Begründung, Zugang nachweisbar (z. B. Einwurf-Einschreiben).</p></article>`;
    }
    return '';
  }

  // ---------- Bedienung ----------
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-vp]');
    if (!b || b.tagName === 'INPUT') return;
    const a = b.dataset.vp, id = b.dataset.id, { save, obj, ten, toast, rerender, ui, render, S, todayISO } = A();
    if (a === 'done') { setDone(b.dataset.k, true); toast('Als erledigt markiert.'); }
    else if (a === 'due-done') { const d = S.fmeta.find(m => m.id === id); if (d) { if (+d.every > 0) { let n = d.next; while (n <= todayISO()) n = addMonths(n, +d.every); save({ ...d, next: n, last: todayISO() }); toast(`Erledigt – nächstes Mal ${A().fmt(n)}.`); } else { S.deleteFmeta(d.id); toast('Erledigt.'); } } }
    else if (a === 'due-del') { if (confirm('Termin löschen?')) S.deleteFmeta(id); }
    else if (a === 'due-sug') { st.open = { title: b.dataset.t, every: +b.dataset.e, next: addMonths(todayISO(), 1) }; rerender(); const f = document.querySelector('[data-vp-form="due"] [name="next"]'); if (f) f.focus(); }
    else if (a === 'meter-del') { if (confirm('Zählerstand löschen?')) S.deleteFmeta(id); }
    else if (a === 'rep-del') { if (confirm('Reparatur löschen?')) S.deleteFmeta(id); }
    else if (a === 'doc-del') { const t = ten(id); if (t) save({ ...t, docs: (t.docs || []).filter((_, i) => i !== +b.dataset.i) }); }
    else if (a === 'raise-doc') { st.raiseDoc = { id, from: b.dataset.from }; rerender(); const f = document.querySelector(`[data-vp-form="raise-add"][data-id="${id}"] [name="doc"]`); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }
    else if (a === 'av-year') { st.avYear = +b.dataset.y; rerender(); }
    else if (a === 'av-print') { ui.print = { plus: true, kind: 'av', obj: id, y: +b.dataset.y }; window.scrollTo(0, 0); document.getElementById('main').scrollTop = 0; render(); }
    void obj;
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || el.dataset.vp !== 'chk') return;
    const { ten, save } = A(), t = ten(el.dataset.id);
    if (t) save({ ...t, [el.dataset.kind]: { ...(t[el.dataset.kind] || {}), [el.dataset.k]: el.checked } });
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-vp-form]');
    if (!f) return;
    ev.preventDefault();
    const { save, obj, ten, toast, parseEuro, parseNum, S, ui, render, loansAll, eur } = A();
    const rerenderLater = () => setTimeout(() => A().rerender(), 0);
    const v = k => (f.elements[k] ? String(f.elements[k].value || '').trim() : '');
    const kind = f.dataset.vpForm, id = f.dataset.id;
    if (kind === 'due') {
      const every = Math.max(0, parseInt(v('every'), 10) || 0);
      if (!v('title') || !v('next')) { toast('Bitte „Was“ und „Nächstes Mal“ eintragen.'); return; }
      save({ type: 'rdue', obj: v('obj'), title: v('title'), every, next: v('next') }); st.open = null; toast(`${v('title')} angelegt.`);
    } else if (kind === 'fix') { const l = loansAll().find(x => x.id === id); if (l) { save({ ...l, fixEnd: v('fix') || undefined }); toast('Zinsbindung gespeichert.'); } }
    else if (kind === 'buydate') { const o = obj(id); if (o) { save({ ...o, buyDate: v('d') || undefined, ...(v('d') ? { buyYear: +v('d').slice(0, 4) } : {}) }); toast('Kaufdatum gespeichert.'); } }
    else if (kind === 'meter') {
      const val = parseFloat(v('value').replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(val)) { toast('Bitte einen Zählerstand eintragen.'); return; }
      if (v('url') && !/^https:\/\//i.test(v('url'))) { toast('Der Foto-Link muss mit https:// beginnen.'); return; }
      save({ type: 'rmeter', obj: f.dataset.obj, kind: v('kind'), date: v('date'), value: val, reason: v('reason'), url: v('url') || undefined }); toast('Zählerstand gespeichert.');
    } else if (kind === 'deposit') {
      const t = ten(id); if (!t) return;
      const back = f.elements.backDate ? { date: v('backDate'), amount: parseEuro(v('backAmt')) || 0, note: v('backNote') } : t.depositBack;
      save({ ...t, deposit: parseEuro(v('deposit')) || 0, depositAt: v('at'), depositDate: v('date'), ...(back ? { depositBack: back } : {}) }); toast('Kaution gespeichert.');
    } else if (kind === 'doc') {
      const t = ten(id); if (!t) return;
      if (!httpsOk(v('url'))) { toast('Bitte einen Link eintragen, der mit https:// beginnt (Drive: Teilen → Link kopieren).'); return; }
      save({ ...t, docs: [...(t.docs || []), { name: v('name'), url: v('url') }] }); toast(`${v('name')} hinzugefügt.`);
    } else if (kind === 'raise') {
      const o = obj(f.dataset.obj), t = ten(id); if (!o || !t) return;
      const vgl = parseEuro(v('vgl')), cold = parseEuro(v('cold'));
      save({ ...o, kapp: +v('kapp') || 20, vgl: vgl || undefined });
      st.raise[id] = { cold };
      if (ev.submitter && ev.submitter.name === 'letter') {
        if (!cold) { toast('Bitte die neue Kaltmiete eintragen.'); return; }
        // nie mehr verlangen als Kappungsgrenze bzw. Vergleichsmiete erlauben
        const r = raiseInfo(t, { ...o, kapp: +v('kapp') || 20, vgl: vgl || undefined });
        if (cold > r.max) { st.raise[id] = { cold: r.max }; toast(r.max <= (r.cur.cold || 0) ? `Gerade keine Erhöhung möglich: höchstens ${eur(r.max)}, die Miete ist schon ${eur(r.cur.cold)}.` : `Höchstens ${eur(r.max)} möglich – Betrag angepasst, bitte prüfen.`); rerenderLater(); return; }
        if (cold <= (r.cur.cold || 0)) { toast('Die neue Miete muss höher sein als die jetzige.'); return; }
        ui.print = { plus: true, kind: 'raise', id, cold, why: v('why') }; window.scrollTo(0, 0); document.getElementById('main').scrollTop = 0; render();
      } else toast('Übernommen.');
    } else if (kind === 'raise-add') {
      const t = ten(id); if (!t) return;
      const from = v('from'), doc = v('doc');
      if (!from) { toast('Bitte das Datum eintragen, ab dem die neue Miete gilt.'); return; }
      if (doc && !httpsOk(doc)) { toast('Der Link muss mit https:// beginnen (Drive: Teilen → Link kopieren).'); return; }
      const { stepAt, steps } = A(), base = stepAt(t, from) || steps(t)[0] || {};
      const prev = (t.steps || []).find(x => x.from === from) || {};
      const cold = v('cold') ? parseEuro(v('cold')) : base.cold;
      if (cold == null) { toast('Bitte die neue Kaltmiete eintragen.'); return; }
      save({ ...t, steps: [...(t.steps || []).filter(x => x.from !== from), { ...prev, from, cold, nk: prev.nk != null ? prev.nk : base.nk || 0, raise: true, ...(doc ? { doc } : {}) }] });
      st.raiseDoc = null; toast(`Mieterhöhung ab ${A().fmt(from)} eingetragen${doc ? ' mit Brief' : ''}.`);
    } else if (kind === 'rep') {
      const amount = parseEuro(v('amount'));
      if (!v('what') || amount == null) { toast('Bitte „Was“ und die Kosten eintragen.'); return; }
      if (v('url') && !httpsOk(v('url'))) { toast('Der Rechnungs-Link muss mit https:// beginnen.'); return; }
      save({ type: 'rrep', obj: f.dataset.obj, date: v('date'), what: v('what'), amount: Math.abs(amount), kind: v('kind'), warranty: v('warranty') || undefined, url: v('url') || undefined }); toast(`${v('what')}: ${eur(Math.abs(amount))} gespeichert.`);
    } else if (kind === 'bld') { const o = obj(id); if (o) { save({ ...o, bld: parseEuro(v('bld')) || undefined }); toast('Gebäudewert gespeichert.'); } }
    else if (kind === 'growth') { const o = obj(id), g = parseFloat(v('g').replace(',', '.')); if (o && Number.isFinite(g)) { save({ ...o, growth: g }); toast(`Prognose mit ${String(g).replace('.', ',')} % im Jahr.`); } }
    void parseNum; void S;
  });

  window.TB_VM_PLUS = {
    subs: {
      mieter: { label: ['badge', 'Mieter'], hint: 'Kaution, Dokumente, Zählerstände, Mieterhöhung und Ein-/Auszug', view: mieterView },
      reparaturen: { label: ['handyman', 'Reparaturen'], hint: 'Was wann gemacht wurde, Kosten, Garantie – und die 15-%-Grenze', view: repView },
      steuer: { label: ['receipt', 'Anlage V'], hint: 'Einnahmen und Werbungskosten je Jahr – als PDF für den Steuerberater', view: avView },
      verlauf: { label: ['show_chart', 'Verlauf'], hint: 'Wert, Kredite und Eigenkapital über die Jahre', view: verlaufView },
    },
    parts: { fristen: { title: 'Fristen', hint: 'Was wann fällig ist – mit Erinnerung aufs Handy', view: fristenView } },
    print,
    start: () => { try { syncAlerts(); } catch (e) { console.warn('vm-alerts', e); } },
    _test: { raiseInfo, deadlines, avCalc, loanYearInterest },
  };
})();
