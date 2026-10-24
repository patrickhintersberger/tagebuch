// Vermietung als eigene App (vermietung.html, eigenes Symbol): gleiche Anmeldung, gleicher Speicher und gleiche Sync wie
// die Finanzen-App. Je Immobilie Mieter mit Mietverlauf (Kaltmiete + Nebenkosten-Vorauszahlung ab Datum), Mieteingänge aus
// den Bankbuchungen, umlagefähige Kosten je Jahr (auch aus Bankbuchungen) mit Umlageschlüssel, Prognose der Vorauszahlung
// und die Nebenkostenabrechnung als Druckansicht (PDF über „Drucken“).
// Daten in fmeta (alle Beträge in Cent, synchronisiert wie die übrigen Finanz-Einstellungen):
//   {type: 'robj', name, addr, area (m² gesamt), units, persons, loans: [IDs der Kredite aus der Finanzen-App], afa (Cent/Jahr), asset (Name des Sachwerts in der Finanzen-App), sender {landlord, laddr, place, iban, days}, buy (Kaufpreis, Cent), buyYear}                       Immobilie
//   {type: 'rten', obj, name, addr, persons, area, start, end, match, doc (Link zum Mietvertrag), toName/salut (Adressfeld/Anrede im Brief), fcHide (Prognose in Übersicht aus), steps: [{from, cold, nk}], tx: [Buchungs-IDs], notx: [...]}
//   {type: 'rcost', obj, year, name, amount (pro Jahr), per, raw, key, umlage, pct (davon umlagefähig, %), tx: [...], note, est}
//   {id: 'vm-settings', type: 'rset', landlord, laddr, iban, place, days, taxRate}             Absender der Abrechnung
//   {id: 'vm-hidden', type: 'rhide', tx: [...]}                                         ausgeblendete Mieteingänge
(function () {
  if (window.TB_GESPERRT) return; // ohne Anmeldung startet nichts (sperre.js)
  'use strict';
  const S = window.TB_STORE, F = window.TB_FINANZEN;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Patrick will überall den genauen Betrag mit Cent sehen
  const eur = c => ((c || 0) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const de = c => c == null || c === '' ? '' : (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = v => (+v || 0).toLocaleString('de-DE', { maximumFractionDigits: 2 });
  const pct = v => (v * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %';
  const ms = n => `<span class="ms">${n}</span>`;
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
  const parseEuro = v => {
    let t = String(v || '').replace(/[€\s]|EUR/gi, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  };
  const parseNum = v => { const n = Number(String(v || '').replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  const fold = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();

  // ---------- Datum ----------
  const p2 = n => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const THIS_YEAR = new Date().getFullYear();
  const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dayNum = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
  const fromDayNum = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const addDays = (iso, n) => fromDayNum(dayNum(iso) + n);
  const fmt = iso => iso ? new Date(iso + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  const yearDays = y => dayNum(`${y}-12-31`) - dayNum(`${y}-01-01`) + 1;

  // ---------- Daten ----------
  const objs = () => S.fmeta.filter(m => m.type === 'robj').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const obj = id => S.fmeta.find(m => m.type === 'robj' && m.id === id);
  const tens = oid => S.fmeta.filter(m => m.type === 'rten' && (!oid || m.obj === oid)).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const ten = id => S.fmeta.find(m => m.type === 'rten' && m.id === id);
  const costs = (oid, year) => S.fmeta.filter(m => m.type === 'rcost' && m.obj === oid && (year == null || m.year === year))
    .sort((a, b) => (a.umlage === false) - (b.umlage === false) || (a.name || '').localeCompare(b.name || ''));
  const settings = () => S.fmeta.find(m => m.id === 'vm-settings') || {};
  // Absender der Abrechnung je Immobilie (robj.sender); ohne eigenen Eintrag gilt der frühere gemeinsame aus vm-settings
  const SENDER = ['landlord', 'laddr', 'place', 'iban', 'days'];
  const sender = o => { const g = settings(), x = (o && o.sender) || null; return x || Object.fromEntries(SENDER.map(k => [k, g[k]])); };
  // Umlagefähiger Teil einer Kostenart: z. B. Hausgeld nur zu 70 % (Rest = Verwaltung, Rücklage …). pct fehlt = 100 %.
  const pctOf = c => c.umlage === false ? 0 : c.pct == null ? 100 : +c.pct;
  const ulAmt = c => Math.round((c.amount || 0) * pctOf(c) / 100);
  const pctTxt = p => String(p).replace('.', ',') + ' %';
  const save = m => S.saveFmeta(m);

  // ---------- Mietverlauf ----------
  const steps = t => (t.steps || []).slice().sort((a, b) => a.from.localeCompare(b.from));
  function stepAt(t, iso) { let cur = null; for (const s of steps(t)) if (s.from <= iso) cur = s; return cur; }
  const isActive = (t, iso) => (t.start || '0000') <= iso && (!t.end || t.end >= iso);
  function activeIn(t, y, m) {
    const a = `${y}-${p2(m)}-01`, b = `${y}-${p2(m)}-${p2(lastDay(y, m))}`;
    return (t.start || '0000') <= b && (!t.end || t.end >= a);
  }
  // Was im Monat gilt: Stand am 1. (bzw. am Einzugstag)
  function rentIn(t, y, m) {
    if (!activeIn(t, y, m)) return null;
    const first = `${y}-${p2(m)}-01`;
    return stepAt(t, t.start > first ? t.start : first) || steps(t)[0] || null;
  }
  const warm = s => s ? (s.cold || 0) + (s.nk || 0) : 0;
  const current = o => tens(o.id).filter(t => isActive(t, todayISO()));
  // Tage des Mietverhältnisses im Jahr (für Ein-/Auszug während des Jahres)
  function daysIn(t, y) {
    const a = Math.max(dayNum(`${y}-01-01`), dayNum(t.start || `${y}-01-01`));
    const b = Math.min(dayNum(`${y}-12-31`), t.end ? dayNum(t.end) : Infinity);
    return Math.max(0, b - a + 1);
  }

  // ---------- Umlageschlüssel ----------
  const KEYS = { area: 'Wohnfläche', persons: 'Personen', units: 'Einheiten', direct: 'Direkt (100 %)' };
  // Ohne Gesamtwert am Objekt gilt der Mieter als einziger (z. B. ganzes Haus an einen Mieter) → 100 %
  function keyShare(key, t, o) {
    if (key === 'area') { const tot = +o.area || 0, mine = +t.area || tot; return tot && mine ? Math.min(1, mine / tot) : 1; }
    if (key === 'persons') { const tot = +o.persons || 0, mine = +t.persons || tot; return tot && mine ? Math.min(1, mine / tot) : 1; }
    if (key === 'units') return 1 / Math.max(1, +o.units || 1);
    return 1;
  }
  function keyText(key, t, o) {
    if (key === 'area') { const tot = +o.area || 0, mine = +t.area || tot; return tot ? `Wohnfläche ${num(mine)} von ${num(tot)} m²` : 'Wohnfläche (ganzes Objekt)'; }
    if (key === 'persons') { const tot = +o.persons || 0, mine = +t.persons || tot; return tot ? `Personen ${num(mine)} von ${num(tot)}` : 'Personen (ganzes Objekt)'; }
    if (key === 'units') return `Einheiten 1 von ${Math.max(1, +o.units || 1)}`;
    return 'direkt zugeordnet';
  }

  // ---------- Nebenkostenabrechnung ----------
  function settle(t, y) {
    const o = obj(t.obj) || {};
    const d = daysIn(t, y), yd = yearDays(y), tf = d / yd;
    const lines = costs(o.id, y).filter(c => pctOf(c) > 0).map(c => {
      const ks = keyShare(c.key, t, o), share = ks * tf;
      return { c, ks, tf, share, base: ulAmt(c), amt: Math.round(ulAmt(c) * share) };
    });
    const total = lines.reduce((s, l) => s + l.amt, 0);
    const months = [];
    for (let m = 1; m <= 12; m++) { const r = rentIn(t, y, m); if (r) months.push({ m, nk: r.nk || 0 }); }
    const pre = months.reduce((s, x) => s + x.nk, 0);
    const from = fromDayNum(Math.max(dayNum(`${y}-01-01`), dayNum(t.start || `${y}-01-01`)));
    const to = fromDayNum(Math.min(dayNum(`${y}-12-31`), t.end ? dayNum(t.end) : Infinity));
    const fc = forecast(t, y);
    return { o, t, y, d, yd, tf, lines, total, months, pre, result: total - pre, from, to, fc };
  }

  // Prognose: je Kostenart der neueste erfasste Jahreswert (bis zum Jahr bis), auf 12 Monate verteilt, gegen die Vorauszahlung
  function forecast(t, upto) {
    const o = obj(t.obj) || {};
    const by = {};
    for (const c of costs(o.id).filter(c => pctOf(c) > 0 && (!upto || c.year <= upto))) {
      const k = fold(c.name);
      const e = by[k] = by[k] || {};
      (e[c.year] = e[c.year] || { name: c.name, year: c.year, amount: 0, key: c.key, est: true }).amount += ulAmt(c);
      if (!c.est) e[c.year].est = false;
    }
    const items = Object.values(by).map(e => e[Math.max(...Object.keys(e).map(Number))]);
    const yearly = items.reduce((s, x) => s + Math.round(x.amount * keyShare(x.key, t, o)), 0);
    const monthly = Math.round(yearly / 12);
    const s = stepAt(t, todayISO()) || steps(t).slice(-1)[0];
    const nk = s ? s.nk || 0 : 0;
    const suggest = Math.ceil(monthly / 100) * 100; // auf volle Euro aufrunden
    const diff = nk - monthly;
    const state = !items.length ? 'none' : Math.abs(diff) < 500 ? 'ok' : diff < 0 ? 'low' : 'high';
    return { items, yearly, monthly, nk, suggest, diff, state };
  }
  // closable: in der Übersicht mit ✕ ausblendbar (rten.fcHide, je Mieter); unter „Kosten“ steht der Hinweis immer
  function forecastHtml(t, closable) {
    const html = forecastText(t);
    return closable ? html.replace('</p>', `<button class="icon-btn vm-fc-x" data-vm="fc-hide" data-id="${esc(t.id)}" title="Hinweis in der Übersicht ausblenden (unter „Kosten“ bleibt er)" aria-label="Ausblenden">${ms('close')}</button></p>`) : html;
  }
  function forecastText(t) {
    const f = forecast(t);
    if (f.state === 'none') return `<p class="vm-fc"><span class="ms">info</span> Noch keine Kosten erfasst – unter „Kosten“ eintragen, dann zeigt die App hier, ob die Vorauszahlung reicht.</p>`;
    const head = `Kosten ${eur(f.yearly)} im Jahr = <b>${eur(f.monthly)}</b> im Monat · Vorauszahlung <b>${eur(f.nk)}</b>`;
    if (f.state === 'ok') return `<p class="vm-fc ok">${ms('check_circle')} ${head} – passt.</p>`;
    if (f.state === 'low') return `<p class="vm-fc low">${ms('warning')} ${head} – reicht nicht, im Jahr fehlen etwa ${eur(-f.diff * 12)}. Vorauszahlung auf <b>${eur(f.suggest)}</b> erhöhen.</p>`;
    return `<p class="vm-fc high">${ms('trending_down')} ${head} – zu hoch, im Jahr etwa ${eur(f.diff * 12)} Guthaben. Du kannst auf <b>${eur(f.suggest)}</b> senken.</p>`;
  }

  // ---------- Monatsergebnis je Immobilie ----------
  // Was am Monatsende übrig bleibt: Kaltmiete − Kosten, die der Vermieter selbst trägt − Kreditrate(n). Die Nebenkosten
  // sind ein durchlaufender Posten: Vorauszahlung minus umlagefähiger Anteil (Prognose je Mieter) ist das künftige
  // Guthaben des Mieters (bzw. seine Nachzahlung) und zählt nicht als Gewinn. Eigene Kosten = alle Kosten (neuester
  // Jahreswert je Kostenart, ÷ 12) − was davon auf die Mieter umgelegt wird. Die Kredite kommen aus der Finanzen-App (Bereich Kredite, fmeta 'loan'),
  // an der Immobilie verknüpft über robj.loans [IDs]. Zinsen = Restschuld heute × Sollzins ÷ 12, der Rest der Rate ist Tilgung.
  const loansAll = () => S.fmeta.filter(m => m.type === 'loan' && m.name && m.start);
  function loanNow(l) {
    const r = (F._test.loanAt && F._test.loanAt(l, todayISO())) || { bal: l.principal || 0 };
    const zins = Math.min(l.payment || 0, Math.round((r.bal || 0) * (l.rate || 0) / 1200));
    return { l, bal: r.bal || 0, zins, tilg: r.bal > 0 ? (l.payment || 0) - zins : 0, rate: r.bal > 0 ? l.payment || 0 : 0 };
  }
  function monthResult(o) {
    const iso = todayISO();
    const cur = current(o), stp = t => stepAt(t, iso) || steps(t)[0] || {};
    const rent = cur.reduce((s2, t) => s2 + warm(stp(t)), 0);
    const cold = cur.reduce((s2, t) => s2 + (stp(t).cold || 0), 0), nkPre = cur.reduce((s2, t) => s2 + (stp(t).nk || 0), 0);
    const tenantShare = cur.reduce((s2, t) => s2 + forecast(t).monthly, 0); // umlagefähige Kosten, die die Mieter tragen
    const by = {};
    for (const c of costs(o.id)) {
      const e = by[fold(c.name)] = by[fold(c.name)] || {};
      e[c.year] = (e[c.year] || 0) + (c.amount || 0);
    }
    const costYear = Object.values(by).reduce((s2, e) => s2 + e[Math.max(...Object.keys(e).map(Number))], 0);
    const cost = Math.round(costYear / 12);
    const ownCost = cost - tenantShare, nkBack = nkPre - tenantShare; // nkBack > 0: Guthaben des Mieters, < 0: Nachzahlung
    const loans = (o.loans || []).map(id => loansAll().find(l => l.id === id)).filter(Boolean).map(loanNow);
    const zins = loans.reduce((s2, x) => s2 + x.zins, 0), tilg = loans.reduce((s2, x) => s2 + x.tilg, 0);
    const result = cold - ownCost - zins - tilg;
    // Grobe Steuer (keine Steuerberatung): Einkünfte aus Vermietung = Miete − Kosten − Zinsen − AfA (Abschreibung);
    // Tilgung ist nicht absetzbar. Mal persönlichem Steuersatz (Einstellung, Standard 42 %). Negativ = Ersparnis.
    const afa = Math.round((o.afa || 0) / 12);
    const vv = cold - ownCost - zins - afa;
    const rate = taxRate();
    const tax = Math.round(vv * rate / 100);
    // Vermögenswert (Finanzen-App, Bereich Vermögen: fmeta 'asset', letzter Wert bis heute) gegen Restschuld der Kredite
    const value = o.asset ? assetValue(o.asset) : null;
    const debt = loans.reduce((s2, x) => s2 + x.bal, 0);
    return { rent, cold, nkPre, tenantShare, ownCost, nkBack, cost, loans, zins, tilg, result, profit: result + tilg, afa, vv, rate, tax, after: result - tax, value, debt };
  }
  const assetNames = () => [...new Set(S.fmeta.filter(m => m.type === 'asset' && m.name && (m.amount || 0) > 0).map(m => m.name))].sort();
  function assetValue(name) {
    const iso = todayISO();
    const l = S.fmeta.filter(m => m.type === 'asset' && m.name === name && m.date && m.date <= iso).sort((a, b) => a.date.localeCompare(b.date) || (a.updatedAt || 0) - (b.updatedAt || 0));
    return l.length ? l[l.length - 1].amount || 0 : null;
  }
  const taxRate = () => { const r = settings().taxRate; return r == null || r === '' ? 42 : +r; };
  function resultHtml(o) {
    const r = monthResult(o);
    const line = (label, v, cls = '') => `<div class="ms-row ${cls}"><span>${label}</span><b class="${v < 0 ? 'neg' : ''}">${eur(v)}</b></div>`;
    const sg = v => `${v >= 0 ? '+' : ''}${eur(v)}`;
    return `<details class="vm-result"${ui.resOpen.has(o.id) ? ' open' : ''} data-id="${esc(o.id)}"><summary>
        <span class="vm-res-n"><small>Am Monatsende</small><b class="${r.result < 0 ? 'neg' : 'pos'}">${sg(r.result)}</b></span>
        <span class="vm-res-n"><small>nach Steuern ≈</small><b class="${r.after < 0 ? 'neg' : 'pos'}">${sg(r.after)}</b></span>
        <span class="vm-res-n" title="Nach Steuern, aber die Tilgung zählt nicht als Ausgabe (sie baut dein Eigenkapital auf)"><small>nach Steuern ohne Tilgung</small><b class="${r.profit - r.tax < 0 ? 'neg' : 'pos'}">${sg(r.profit - r.tax)}</b></span>
        <span class="vm-res-more">${ms('expand_more')}<span>Details</span></span>
        ${r.value != null ? `<span class="vm-res-eq">Wert ${eur(r.value)} · Kredite ${eur(-r.debt)} · <b>Eigenkapital ${eur(r.value - r.debt)}</b>${r.value ? ` (${Math.round((r.value - r.debt) / r.value * 100)} %)` : ''}</span>`
          : `<span class="vm-res-eq">Vermögenswert noch nicht verknüpft – unter „Ändern“ auswählen.</span>`}</summary>
      <div class="vm-res-body">
      ${line('Kaltmiete', r.cold)}
      ${line('Kosten, die du selbst trägst (nicht umlagefähig, ÷ 12)', -r.ownCost)}
      <p class="hint">Nebenkosten laufen durch: Vorauszahlung ${eur(r.nkPre)} − umlagefähige Kosten ${eur(r.tenantShare)} = ${r.nkBack >= 0 ? `${eur(r.nkBack)} Guthaben des Mieters` : `${eur(-r.nkBack)} Nachzahlung des Mieters`} im Monat (≈ ${eur(Math.abs(r.nkBack) * 12)} im Jahr). Das zählt nicht als dein Gewinn, sondern geht mit der Abrechnung ${r.nkBack >= 0 ? 'zurück' : 'von ihm an dich'}.</p>
      ${r.loans.map(x => line(`${esc(x.l.name)}: Zinsen`, -x.zins) + line(`${esc(x.l.name)}: Tilgung`, -x.tilg)).join('') || `<p class="hint">Kein Kredit verknüpft – unter „Ändern“ den Kredit aus der Finanzen-App auswählen.</p>`}
      ${line('Bleibt am Monatsende (vor Steuern)', r.result, 'tot')}
      <h4 class="vm-h4">Steuer grob geschätzt</h4>
      ${line('Einkünfte aus Vermietung (Kaltmiete − eigene Kosten − Zinsen' + (r.afa ? ' − AfA' : '') + ')', r.vv)}
      ${r.afa ? `<div class="ms-row"><span>davon Abschreibung (AfA) ${eur(o.afa)} im Jahr</span><b>${eur(-r.afa)}</b></div>` : ''}
      ${line(r.tax >= 0 ? `Steuer darauf (${pctTxt(r.rate)})` : `Steuerersparnis (${pctTxt(r.rate)})`, -r.tax)}
      ${line('Bleibt nach Steuern ungefähr', r.after, 'tot')}
      ${r.tilg ? line('+ Tilgung (baut dein Eigenkapital auf)', r.tilg) + line('Vermögenszuwachs pro Monat (nach Steuern)', r.after + r.tilg, 'tot') : ''}
      <form class="vm-taxrate" data-vm-form="taxrate"><label>Dein Steuersatz <input name="rate" inputmode="decimal" value="${esc(String(r.rate).replace('.', ','))}"> %</label><button class="btn ghost small">Übernehmen</button></form>
      <p class="hint">Grober Rahmen, keine Steuerberatung. Absetzbar: Kosten und Zinsen, nicht die Tilgung (die baut Vermögen auf).${r.afa ? '' : ' Abschreibung (AfA) fehlt noch – unter „Ändern“ eintragen.'}</p>
      </div>
    </details>`;
  }

  // ---------- Bankbuchungen ----------
  let bankCache = null, bankKey = '';
  function bank() {
    const k = S.finance.length + ':' + S.fmeta.length;
    if (!bankCache || k !== bankKey) { bankCache = F.enriched().filter(t => t.kind !== 'summary'); bankKey = k; }
    return bankCache;
  }
  const txText = x => `${x.payee || ''} ${x.text || ''}`.trim();
  const txLabel = x => (x.payee || (x.text || '').split('\n')[0] || 'Buchung');
  // Mieteingänge eines Mieters: Text der Überweisung enthält einen der Suchbegriffe (Komma getrennt), im Zeitraum des
  // Mietverhältnisses (±45 Tage), oder von Hand zugeordnet; von Hand entfernte zählen nicht
  function paysOf(t) {
    const terms = (t.match || '').split(',').map(fold).filter(w => w.length >= 3);
    const lo = t.start ? addDays(t.start, -45) : '0000', hi = t.end ? addDays(t.end, 45) : '9999';
    const inc = new Set(t.tx || []), exc = new Set(t.notx || []);
    return bank().filter(x => !exc.has(x.id) && (inc.has(x.id) || (x.amount > 0 && terms.length && x.date >= lo && x.date <= hi && terms.some(w => fold(txText(x)).includes(w)))))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  // Monat, für den eine Zahlung gilt: ab dem 20. überwiesen zählt sie für den nächsten Monat (Miete wird vorab gezahlt)
  function payMonth(x) {
    let y = +x.date.slice(0, 4), m = +x.date.slice(5, 7);
    if (+x.date.slice(8, 10) >= 20) { m++; if (m > 12) { m = 1; y++; } }
    return { y, m };
  }
  function payGrid(t, y) {
    const rows = [];
    const pays = paysOf(t);
    const nowKey = todayISO().slice(0, 7);
    let saldo = 0;
    for (let m = 1; m <= 12; m++) {
      const r = rentIn(t, y, m);
      const ist = pays.filter(x => { const p = payMonth(x); return p.y === y && p.m === m; });
      const istSum = ist.reduce((s, x) => s + x.amount, 0);
      const soll = r ? warm(r) : 0;
      const due = `${y}-${p2(m)}` <= nowKey;
      if (due) saldo += istSum - soll;
      rows.push({ m, r, soll, ist, istSum, due, saldo: due ? saldo : null });
    }
    return { rows, saldo };
  }
  const rentTx = () => bank().filter(x => x.amount > 0 && x.cat === 'Vermietung');
  // Ausgeblendete Mieteingänge (z. B. private Zahlungen, die als „Vermietung“ kategorisiert sind): fmeta {id: 'vm-hidden', type: 'rhide', tx}.
  // Die Buchung selbst bleibt in der Finanzen-App, sie taucht nur hier nicht mehr auf.
  const hiddenTx = () => new Set((S.fmeta.find(m => m.id === 'vm-hidden') || {}).tx || []);
  const setHidden = list => save({ ...(S.fmeta.find(m => m.id === 'vm-hidden') || {}), id: 'vm-hidden', type: 'rhide', tx: [...new Set(list)] });
  function unassigned(y, hidden) {
    const used = new Set(tens().flatMap(t => paysOf(t).map(x => x.id))), hide = hiddenTx();
    return rentTx().filter(x => x.date.startsWith(String(y)) && !used.has(x.id) && hide.has(x.id) === !!hidden).sort((a, b) => b.date.localeCompare(a.date));
  }
  // Zahler-Namen aus den Mieteingängen (Vorschläge für „Erkennen an“)
  function payers() {
    const seen = new Map();
    for (const x of rentTx()) {
      const n = (x.payee || x.text || '').replace(/^(SEPA-[A-Z-]+|ECHTZEITGUTSCHRIFT)\s+/i, '').split(/\s+/).slice(0, 3).join(' ');
      if (n && !seen.has(fold(n))) seen.set(fold(n), n);
    }
    return [...seen.values()];
  }

  const COST_NAMES = ['Grundsteuer', 'Wasser / Abwasser', 'Müllabfuhr', 'Gebäudeversicherung', 'Haftpflichtversicherung', 'Schornsteinfeger', 'Allgemeinstrom',
    'Heizung / Warmwasser', 'Wartung Heizung', 'Gartenpflege', 'Hausmeister', 'Winterdienst', 'Straßenreinigung', 'Hausgeld', 'Rauchmelder-Wartung'];
  const GUESS = [[/grundsteuer/, 'Grundsteuer'], [/schornstein|kaminkehr|kaminfeger/, 'Schornsteinfeger'], [/abwasser|kanal|wasser|stadtwerk/, 'Wasser / Abwasser'],
    [/muell|abfall|entsorg/, 'Müllabfuhr'], [/wohngebaeude|gebaeudevers/, 'Gebäudeversicherung'], [/haftpflicht/, 'Haftpflichtversicherung'],
    [/hausgeld|weg\b|verwaltung/, 'Hausgeld'], [/heizoel|fernwaerme|erdgas|\bgas\b/, 'Heizung / Warmwasser'], [/wartung/, 'Wartung Heizung'],
    [/rauchmelder/, 'Rauchmelder-Wartung'], [/garten/, 'Gartenpflege'], [/hausmeister/, 'Hausmeister'], [/winterdienst|schnee/, 'Winterdienst'], [/strom/, 'Allgemeinstrom'],
    [/gemeinde|stadtkasse|stadt /, 'Grundsteuer'], [/versicherung|allianz|ergo|huk|provinzial|vkb|gothaer/, 'Gebäudeversicherung']];
  const COST_CATS = ['Kredit + Hausgeld', 'Monatliche Zahlungen Haus', 'Haus (Sonderzahlungen etc)', 'Versicherungen'];
  const guessName = x => { const h = fold(txText(x)); const g = GUESS.find(([re]) => re.test(h)); return g ? g[1] : ''; };
  function costCandidates(y) {
    const used = new Set([...S.fmeta.filter(m => m.type === 'rcost').flatMap(c => c.tx || []), ...hiddenTx()]);
    const q = fold(ui.costQ);
    return bank().filter(x => x.amount < 0 && x.date.startsWith(String(y)) && !used.has(x.id)
      && (q ? fold(txText(x) + ' ' + (x.cat || '')).includes(q) : (COST_CATS.includes(x.cat) || guessName(x))))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, q ? 60 : 40);
  }

  // ---------- Zustand der Ansicht ----------
  // Bereiche: Übersicht (alle Immobilien) oder eine Immobilie mit den Reitern Zahlungen, Kosten, Abrechnung.
  // Adresse: #uebersicht bzw. #objekt-<id>
  // Erweiterungen aus vm-plus.js (vor dieser Datei geladen): weitere Reiter je Immobilie (subs) und eigene Bereiche (parts)
  const PLUS = window.TB_VM_PLUS || { subs: {}, parts: {}, print: null };
  const SUBS = ['zahlungen', 'kosten', 'abrechnung', ...Object.keys(PLUS.subs)];
  const PARTS_X = ['rechner', 'kalkulation', ...Object.keys(PLUS.parts)];
  const fromHash = () => { const h = location.hash.slice(1); return h.startsWith('objekt-') ? { part: 'objekt', obj: h.slice(7) } : h === 'uebersicht' || PARTS_X.includes(h) ? { part: h } : null; };
  const start = fromHash() || (lsGet('vm-part') === 'objekt' ? { part: 'objekt', obj: lsGet('vm-obj') || '' } : PARTS_X.includes(lsGet('vm-part')) ? { part: lsGet('vm-part') } : { part: 'uebersicht' });
  let part = start.part;
  const ui = { obj: start.obj || lsGet('vm-obj') || '', sub: SUBS.includes(lsGet('vm-sub')) ? lsGet('vm-sub') : 'zahlungen', fold: new Set((lsGet('vm-fold') || '').split(',').filter(Boolean)), payYear: THIS_YEAR, costYear: THIS_YEAR - 1, setYear: THIS_YEAR - 1, form: null, costQ: '', print: null, printAdj: null, costEdit: null, showHidden: false, resOpen: new Set() };
  const curObj = () => { const all = objs(); return all.find(o => o.id === ui.obj) || all[0] || null; };

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- Bausteine ----------
  const SUB_LABEL = { zahlungen: ['payments', 'Zahlungen'], kosten: ['receipt_long', 'Kosten'], abrechnung: ['description', 'Abrechnung'], ...Object.fromEntries(Object.entries(PLUS.subs).map(([k, v]) => [k, v.label])) };
  const subTabs = () => `<div class="vm-subtabs" role="tablist">${SUBS.map(k => `<button role="tab" data-vm="sub" data-s="${k}" aria-selected="${ui.sub === k}">${ms(SUB_LABEL[k][0])} ${SUB_LABEL[k][1]}</button>`).join('')}</div>`;
  const yearChips = (years, cur, act) => `<div class="chips vm-years">${years.map(y => `<button class="chip" data-vm="${act}" data-y="${y}" aria-pressed="${y === cur}">${y}</button>`).join('')}</div>`;
  const stepLine = s => `Kalt ${eur(s.cold)} + Nebenkosten ${eur(s.nk)} = <b>Warm ${eur(warm(s))}</b>`;

  function objForm(o) {
    const v = o || {};
    return `<form class="set vm-form" data-vm-form="obj"${o ? ` data-id="${esc(o.id)}"` : ''}><h3>${o ? 'Immobilie ändern' : 'Neue Immobilie'}</h3>
      <div class="vm-grid">
        <label>Name<input name="name" required placeholder="z. B. Haus Hermann-Löns-Straße" value="${esc(v.name)}"></label>
        <label>Anschrift<input name="addr" placeholder="Straße Nr., PLZ Ort" value="${esc(v.addr)}"></label>
        <label>Wohnfläche gesamt (m²)<input name="area" inputmode="decimal" placeholder="nur bei mehreren Mietern nötig" value="${v.area ? esc(String(v.area).replace('.', ',')) : ''}"></label>
        <label>Einheiten<input name="units" inputmode="numeric" placeholder="1" value="${esc(v.units || '')}"></label>
        <label>Personen gesamt<input name="persons" inputmode="numeric" placeholder="nur bei mehreren Mietern nötig" value="${esc(v.persons || '')}"></label>
        <label>Vermögenswert (aus Finanzen → Vermögen)<select name="asset"><option value="">– keiner –</option>${assetNames().map(n => `<option value="${esc(n)}"${v.asset === n ? ' selected' : ''}>${esc(n)} (${eur(assetValue(n))})</option>`).join('')}</select></label>
        <label>Kaufpreis (ohne Nebenkosten)<input name="buy" inputmode="decimal" placeholder="z. B. 149.000" value="${de(v.buy)}"></label>
        <label>Kaufjahr<input name="buyYear" inputmode="numeric" placeholder="z. B. 2018" value="${esc(v.buyYear || '')}"></label>
        <label>Abschreibung (AfA) pro Jahr<input name="afa" inputmode="decimal" placeholder="z. B. 2 % vom Gebäudewert" value="${de(v.afa)}"></label>
        <div class="wide vm-loans"><span>Kredit(e) dieser Immobilie (aus der Finanzen-App, Bereich Kredite)</span>
          ${loansAll().map(l => `<label class="vm-check"><input type="checkbox" name="loan" value="${esc(l.id)}"${(v.loans || []).includes(l.id) ? ' checked' : ''}> ${esc(l.name)} <small>Rate ${eur(l.payment)}</small></label>`).join('') || '<small>Noch keine Kredite mit Tilgungsplan in der Finanzen-App.</small>'}</div>
      </div>
      <p class="hint">Bei einem Mieter für das ganze Objekt reicht der Name – alle Kosten gehen dann zu 100 % an ihn.</p>
      <div class="row-btns left"><button class="btn small">Speichern</button><button type="button" class="btn ghost small" data-vm="form-close">Abbrechen</button>${o ? `<button type="button" class="btn ghost small danger" data-vm="obj-del" data-id="${esc(o.id)}">Immobilie löschen</button>` : ''}</div></form>`;
  }
  function tenForm(t, oid) {
    const v = t || {};
    const first = t ? null : {};
    return `<form class="set vm-form" data-vm-form="ten" data-obj="${esc(oid)}"${t ? ` data-id="${esc(t.id)}"` : ''}><h3>${t ? `Mieter „${esc(t.name)}“ ändern` : 'Neuer Mieter'}</h3>
      <datalist id="vm-payers">${payers().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="vm-grid">
        <label>Name(n)<input name="name" required placeholder="Vor- und Nachname" value="${esc(v.name)}"></label>
        <label>Anschrift für die Abrechnung<input name="addr" placeholder="leer = Anschrift der Immobilie" value="${esc(v.addr)}"></label>
        <label>Name im Adressfeld<input name="toName" placeholder="z. B. Frau und Herr Tatjana und Sergio Köberlein" value="${esc(v.toName)}"></label>
        <label>Anrede im Brief<input name="salut" list="vm-saluts" placeholder="z. B. Sehr geehrte Frau Hamann" value="${esc(v.salut)}"></label>
        <datalist id="vm-saluts">${['Sehr geehrte Frau ', 'Sehr geehrter Herr ', 'Sehr geehrte Frau , sehr geehrter Herr ', 'Sehr geehrte Damen und Herren', 'Liebe ', 'Lieber '].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <label>Einzug / Mietbeginn<input name="start" type="date" required value="${esc(v.start || '')}"></label>
        <label>Auszug (leer = läuft)<input name="end" type="date" value="${esc(v.end || '')}"></label>
        <label>Personen<input name="persons" inputmode="numeric" value="${esc(v.persons || '')}"></label>
        <label>Wohnfläche (m²)<input name="area" inputmode="decimal" value="${v.area ? esc(String(v.area).replace('.', ',')) : ''}"></label>
        <label class="wide">Mietvertrag (Link, z. B. Google Drive)<input name="doc" type="url" inputmode="url" placeholder="https://drive.google.com/…" value="${esc(v.doc)}"></label>
        <label class="wide">Mieteingang erkennen an (Name in der Überweisung, mehrere mit Komma)<input name="match" list="vm-payers" placeholder="z. B. Nachname" value="${esc(v.match)}"></label>
        ${first ? `<label>Kaltmiete<input name="cold" inputmode="decimal" required placeholder="0,00"></label>
        <label>Nebenkosten-Vorauszahlung<input name="nk" inputmode="decimal" required placeholder="0,00"></label>` : ''}
      </div>
      ${first ? '<p class="hint">Mieterhöhungen trägst du danach mit „Miete ändern“ ab dem Datum ein – so bleibt der Verlauf erhalten.</p>' : ''}
      <div class="row-btns left"><button class="btn small">Speichern</button><button type="button" class="btn ghost small" data-vm="form-close">Abbrechen</button>${t ? `<button type="button" class="btn ghost small danger" data-vm="ten-del" data-id="${esc(t.id)}">Mieter löschen</button>` : ''}</div></form>`;
  }
  function stepForm(t) {
    const s = stepAt(t, todayISO()) || steps(t).slice(-1)[0] || {};
    const d = new Date(); const next = `${d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear()}-${p2(d.getMonth() === 11 ? 1 : d.getMonth() + 2)}-01`;
    return `<form class="set vm-form" data-vm-form="step" data-id="${esc(t.id)}"><h3>Miete ändern für ${esc(t.name)}</h3>
      <p class="hint">Neue Kaltmiete bzw. neue Vorauszahlung ab einem Datum (Mieterhöhung, Anpassung nach der Abrechnung). Bis dahin gilt die alte Miete.</p>
      <div class="vm-grid">
        <label>Gilt ab<input name="from" type="date" required value="${next}"></label>
        <label>Kaltmiete<input name="cold" inputmode="decimal" required value="${de(s.cold)}"></label>
        <label>Nebenkosten-Vorauszahlung<input name="nk" inputmode="decimal" required value="${de(s.nk)}"></label>
        <label>Art<select name="why"><option value="">Anpassung (z. B. Nebenkosten)</option><option value="raise">Mieterhöhung</option></select></label>
        <label>Brief / Dokument (Drive-Link, optional)<input name="doc" type="url" inputmode="url" placeholder="https://drive.google.com/…"></label>
      </div>
      <div class="row-btns left"><button class="btn small">Speichern</button><button type="button" class="btn ghost small" data-vm="form-close">Abbrechen</button></div></form>`;
  }

  // ---------- Rücklagen: reicht, was du zurücklegst? ----------
  // Empfehlung wie im Immocation-Cockpit: kalkulatorischer Mietausfall (Standard 3 % der Warmmiete) plus eigene
  // Instandhaltungsrücklage (Standard 10 € je m² Wohnfläche und Jahr). Ist = monatliche Rücklage aus vm-settings
  // (reserve, Cent), dazu der Stand eines Rücklagen-Kontos aus den Finanzen (Kontoname mit „Rücklage“), falls vorhanden.
  function reserveHtml(all) {
    if (!all.length) return '';
    const st = settings(), iso = todayISO();
    const aus = st.resAusfall == null ? 3 : +st.resAusfall, ih = st.resIh == null ? 1000 : +st.resIh;
    const rows = all.map(o => {
      const w = current(o).reduce((s2, t) => s2 + warm(stepAt(t, iso) || steps(t)[0]), 0);
      const a = Math.round(w * aus / 100), i = Math.round((+o.area || 0) * ih / 12);
      const weg = costs(o.id).some(c => /hausgeld/i.test(c.name || ''));
      return { o, w, a, i, sum: a + i, weg };
    });
    const need = rows.reduce((s2, r) => s2 + r.sum, 0), have = st.reserve || 0, diff = have - need;
    let acc = null;
    try {
      const bal = F._test.balancesAt(F._test.balanceIndex(bank()), iso);
      const n = Object.keys(bal).find(k => /r(ü|ue)cklage/i.test(k) && /immo/i.test(k)) || Object.keys(bal).find(k => /r(ü|ue)cklage/i.test(k));
      if (n) acc = { name: n, bal: bal[n].bal };
    } catch { /* ohne Finanzdaten */ }
    const line = (label, v, cls = '') => `<div class="ms-row ${cls}"><span>${label}</span><b class="${v < 0 ? 'neg' : ''}">${eur(v)}</b></div>`;
    const de = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const verdict = !have ? '<p class="hint">Trag unten ein, wie viel du im Monat zurücklegst, dann siehst du, ob es reicht.</p>'
      : diff >= 0 ? `<p class="vm-res-ok">${ms('check_circle')} Reicht: Du legst ${eur(diff)} im Monat mehr zurück als empfohlen.</p>`
        : `<p class="vm-res-bad">${ms('warning')} Zu wenig: Es fehlen ${eur(-diff)} im Monat (${eur(-diff * 12)} im Jahr) zur Empfehlung.</p>`;
    // eingeklappt: nur Titel und rechts ein Haken (reicht) bzw. Warnzeichen (zu wenig); Zustand merkt sich ui.resvOpen
    const badge = !have ? `<span class="vm-resv-badge">${ms('help')}</span>` : diff >= 0 ? `<span class="vm-resv-badge ok" title="Reicht">${ms('check_circle')}</span>` : `<span class="vm-resv-badge bad" title="Zu wenig">${ms('warning')}</span>`;
    return `<details class="set vm-reserve"${ui.resvOpen ? ' open' : ''}><summary data-vm="resv-toggle"><h3>${ms('savings')} Rücklagen – reicht das?</h3>${badge}</summary>
      ${rows.map(r => `<h4 class="vm-h4">${esc(r.o.name)}</h4>
        ${line(`Mietausfall ${pctTxt(aus)} von ${eur(r.w)} Warmmiete`, r.a)}
        ${r.o.area ? line(`Instandhaltung ${num(r.o.area)} m² × ${eur(ih)} im Jahr ÷ 12`, r.i) : '<p class="hint">Wohnfläche fehlt – unter „Ändern“ bei der Immobilie eintragen, sonst fehlt die Instandhaltung.</p>'}
        ${r.weg ? '<p class="hint">Im Hausgeld steckt schon die WEG-Rücklage für das Gemeinschaftseigentum (Dach, Fassade, Treppenhaus). Die eigene Rücklage hier ist für deine Wohnung selbst: Bad, Küche, Böden, Türen, Leerstand.</p>' : ''}`).join('')}
      ${line('Empfohlen im Monat', need, 'tot')}
      ${line('Du legst zurück', have)}
      ${have ? line(diff >= 0 ? 'Mehr als empfohlen' : 'Fehlt im Monat', diff, 'tot') : ''}
      ${verdict}
      ${acc ? `<p class="hint">Stand ${esc(acc.name)}: <b>${eur(acc.bal)}</b>${need ? ` – das reicht für ${num(Math.round(acc.bal / need * 10) / 10)} Monate der empfohlenen Rücklage.` : ''}</p>` : ''}
      <form class="vm-taxrate vm-reserve-form" data-vm-form="reserve">
        <label>Du legst im Monat zurück <input name="reserve" inputmode="decimal" value="${have ? de(have) : ''}" placeholder="z. B. 240,00"> €</label>
        <label>Mietausfall <input name="aus" inputmode="decimal" value="${esc(String(aus).replace('.', ','))}"> %</label>
        <label>Instandhaltung <input name="ih" inputmode="decimal" value="${de(ih)}"> € je m² und Jahr</label>
        <button class="btn ghost small">Übernehmen</button></form>
      <p class="hint">Faustregeln wie bei Immocation: 2–4 % Mietausfall, 7–15 € je m² und Jahr Instandhaltung (ältere Häuser eher mehr). Keine Steuer- oder Finanzberatung.</p></details>`;
  }

  // ---------- Übersicht ----------
  function overview() {
    const all = objs();
    const iso = todayISO(), y = +iso.slice(0, 4), m = +iso.slice(5, 7);
    const now = all.flatMap(o => current(o).map(t => ({ o, t, s: stepAt(t, iso) || steps(t)[0] })));
    const sum = k => now.reduce((s, x) => s + (x.s ? (k === 'warm' ? warm(x.s) : x.s[k] || 0) : 0), 0);
    const saldo = now.reduce((s, x) => s + payGrid(x.t, y).saldo, 0);
    const res = all.reduce((s, o) => s + monthResult(o).result, 0), resAfter = all.reduce((s, o) => s + monthResult(o).after, 0);
    const f = ui.form || {};
    const kpis = all.length ? `<section class="fin-kpis vm-kpis">
        <div><span>Warmmiete im Monat</span><b>${eur(sum('warm'))}</b><small>alle Mieter zusammen</small></div>
        <div><span>Davon Kaltmiete</span><b class="ok">${eur(sum('cold'))}</b><small>deine Mieteinnahme</small></div>
        <div><span>Davon Nebenkosten</span><b>${eur(sum('nk'))}</b><small>Vorauszahlungen</small></div>
        <div><span>Am Monatsende</span><b class="${res < 0 ? 'bad' : 'ok'}">${res >= 0 ? '+' : ''}${eur(res)}</b><small>nach Kosten und Kreditraten · nach Steuern ≈ ${resAfter >= 0 ? '+' : ''}${eur(resAfter)}</small></div>
        <div><span>Mietkonto ${y}</span><b class="${saldo < 0 ? 'bad' : 'ok'}">${eur(saldo)}</b><small>${saldo < 0 ? 'Rückstand bis heute' : 'alles bezahlt bis heute'}</small></div>
      </section>` : '';
    const objHtml = o => {
      if (f.kind === 'obj' && f.id === o.id) return objForm(o);
      const cur = current(o), old = tens(o.id).filter(t => !cur.includes(t));
      const folded = ui.fold.has(o.id) && !(f.obj === o.id || (f.id && (ten(f.id) || {}).obj === o.id));
      const tenHtml = t => {
        if (f.kind === 'ten' && f.id === t.id) return tenForm(t, o.id);
        const s = stepAt(t, iso) || steps(t)[0];
        const st = steps(t);
        const pg = payGrid(t, y), thisM = pg.rows[m - 1];
        const paid = thisM.istSum >= thisM.soll && thisM.soll > 0;
        return `<div class="vm-ten">
          <div class="vm-ten-head"><div><b>${esc(t.name)}</b><small>seit ${fmt(t.start)}${t.persons ? ` · ${t.persons} Pers.` : ''}${t.area ? ` · ${num(t.area)} m²` : ''}${t.end ? ` · Auszug ${fmt(t.end)}` : ''}</small></div>
            <span class="vm-paid ${paid ? 'ok' : 'miss'}">${ms(paid ? 'check_circle' : 'schedule')} Miete ${MONTHS_LONG[m - 1]} ${paid ? 'eingegangen' : thisM.istSum ? `teilweise (${eur(thisM.istSum)})` : 'noch offen'}</span></div>
          ${s ? `<div class="vm-rent"><div><span>Kaltmiete</span><b>${eur(s.cold)}</b></div><div><span>Nebenkosten</span><b>${eur(s.nk)}</b></div><div><span>Warmmiete</span><b>${eur(warm(s))}</b></div><div><span>gilt seit</span><b>${fmt(s.from)}</b></div></div>` : '<p class="hint">Noch keine Miete eingetragen.</p>'}
          ${t.fcHide ? '' : forecastHtml(t, true)}
          ${st.length > 1 ? `<details class="vm-hist"><summary>Mietverlauf (${st.length})</summary>${st.slice().reverse().map((x, i) => `<div class="ms-row"><span>ab ${fmt(x.from)}${x.raise ? ' <small class="fin-tag">Mieterhöhung</small>' : ''}${x.doc ? ` <a class="chip vm-doc" href="${esc(x.doc)}" target="_blank" rel="noopener">${ms('description')} Brief</a>` : ''}</span><span>${stepLine(x)}</span><button class="icon-btn" data-vm="step-del" data-id="${esc(t.id)}" data-from="${esc(x.from)}" aria-label="Eintrag löschen" title="Eintrag löschen"${st.length === 1 ? ' hidden' : ''}>${ms('close')}</button></div>`).join('')}</details>` : ''}
          ${f.kind === 'step' && f.id === t.id ? stepForm(t) : ''}
          <div class="row-btns left">
            <button class="btn small" data-vm="print" data-id="${esc(t.id)}" data-y="${y - 1}">${ms('description')} Abrechnung ${y - 1}</button>
            <button class="chip" data-vm="step-new" data-id="${esc(t.id)}">${ms('trending_up')} Miete ändern</button>
            ${t.doc ? `<a class="chip vm-doc" href="${esc(t.doc)}" target="_blank" rel="noopener">${ms('description')} Mietvertrag</a>` : `<button class="chip" data-vm="ten-edit" data-id="${esc(t.id)}" data-focus="doc">${ms('link')} Mietvertrag verlinken</button>`}
            <button class="chip" data-vm="ten-edit" data-id="${esc(t.id)}">${ms('edit')} Mieter</button>
            <button class="chip" data-vm="go-obj" data-id="${esc(o.id)}" data-s="zahlungen">${ms('payments')} Zahlungen</button>
          </div></div>`;
      };
      const sumWarm = cur.reduce((s2, t) => s2 + warm(stepAt(t, iso) || steps(t)[0]), 0);
      return `<section class="set vm-obj${folded ? ' folded' : ''}">
        <header class="vm-obj-head"><button class="vm-fold" data-vm="fold" data-id="${esc(o.id)}" aria-expanded="${!folded}">${ms('expand_more')}<span><h3>${ms('home')} ${esc(o.name)}</h3><small>${esc([o.addr, cur.map(t => t.name).join(', '), folded && sumWarm ? `Warmmiete ${eur(sumWarm)}` : ''].filter(Boolean).join(' · '))}</small></span></button>
          <div class="row-btns"><button class="chip" data-vm="go-obj" data-id="${esc(o.id)}">${ms('chevron_right')} Öffnen</button><button class="chip" data-vm="obj-edit" data-id="${esc(o.id)}">${ms('edit')} Ändern</button></div></header>
        ${resultHtml(o)}
        ${folded ? '' : `${cur.map(tenHtml).join('') || '<p class="hint">Gerade kein Mieter eingetragen.</p>'}
        ${old.length ? `<details class="vm-hist"><summary>Frühere Mieter (${old.length})</summary>${old.map(tenHtml).join('')}</details>` : ''}
        ${f.kind === 'ten' && !f.id && f.obj === o.id ? tenForm(null, o.id) : `<div class="row-btns left"><button class="chip" data-vm="ten-new" data-id="${esc(o.id)}">${ms('person_add')} Mieter anlegen</button></div>`}`}
      </section>`;
    };
    return `${kpis}
      ${all.length ? '' : `<section class="set"><h3>Los geht's</h3><p class="hint">Lege zuerst deine Immobilien an (z. B. „Haus Hermann-Löns-Straße“ und „Wohnung“), dann je einen Mieter mit Kaltmiete und Nebenkosten-Vorauszahlung. Die Mieteingänge findet die App danach selbst in deinen Bankbuchungen.</p></section>`}
      ${all.map(objHtml).join('')}
      ${reserveHtml(all)}
      ${f.kind === 'obj' && !f.id ? objForm(null) : `<div class="row-btns left"><button class="btn small" data-vm="obj-new">${ms('add')} Immobilie anlegen</button></div>`}`;
  }

  // ---------- Zahlungen ----------
  function payments() {
    const o = curObj();
    if (!o) return '<p class="hint">Zuerst unter „Übersicht“ eine Immobilie anlegen.</p>';
    const y = ui.payYear;
    const years = [...new Set([THIS_YEAR, THIS_YEAR - 1, ...tens(o.id).map(t => +(t.start || '').slice(0, 4)).filter(Boolean)])].filter(x => x <= THIS_YEAR).sort((a, b) => b - a);
    const list = tens(o.id).filter(t => daysIn(t, y) > 0);
    const allTens = tens();
    const un = unassigned(y), hid = unassigned(y, true);
    return `${yearChips(years, y, 'pay-year')}
      ${list.map(t => {
        const g = payGrid(t, y);
        const pays = paysOf(t).filter(x => payMonth(x).y === y);
        return `<section class="set"><h3>${esc(t.name)} <small class="vm-sub">${esc(o.name)}</small></h3>
          <p class="vm-saldo ${g.saldo < 0 ? 'neg' : 'pos'}">Mietkonto ${y} bis heute: <b>${eur(g.saldo)}</b> ${g.saldo < 0 ? '(Rückstand)' : g.saldo > 0 ? '(mehr gezahlt)' : '(genau bezahlt)'}</p>
          <div class="ct-table fin-table vm-table"><table><thead><tr><th>Monat</th><th>Kalt</th><th>Nebenkosten</th><th>Soll (warm)</th><th>Eingegangen</th><th>Differenz</th><th>Saldo</th></tr></thead><tbody>
          ${g.rows.map(r => `<tr${r.r ? '' : ' class="vm-off"'}><th>${MONTHS_LONG[r.m - 1]}</th><td>${r.r ? eur(r.r.cold) : '–'}</td><td>${r.r ? eur(r.r.nk) : '–'}</td><td>${r.r ? eur(r.soll) : '–'}</td>
            <td>${r.istSum ? eur(r.istSum) : r.due && r.soll ? '<span class="neg">fehlt</span>' : '–'}</td><td class="${r.istSum - r.soll < 0 ? 'neg' : r.istSum - r.soll > 0 ? 'pos' : ''}">${r.due || r.istSum ? eur(r.istSum - r.soll) : ''}</td><td>${r.saldo != null ? eur(r.saldo) : ''}</td></tr>`).join('')}
          </tbody><tfoot><tr class="tot"><th>Summe</th><td>${eur(g.rows.reduce((s, r) => s + (r.r ? r.r.cold : 0), 0))}</td><td>${eur(g.rows.reduce((s, r) => s + (r.r ? r.r.nk : 0), 0))}</td><td>${eur(g.rows.reduce((s, r) => s + r.soll, 0))}</td><td>${eur(g.rows.reduce((s, r) => s + r.istSum, 0))}</td><td></td><td>${eur(g.saldo)}</td></tr></tfoot></table></div>
          <details><summary>Zugeordnete Buchungen (${pays.length})</summary>
            ${pays.length ? pays.slice().reverse().map(x => `<div class="ms-row"><span>${fmt(x.date)} · ${esc(txLabel(x))}<small>für ${MONTHS[payMonth(x).m - 1]}</small></span><b>${eur(x.amount)}</b><button class="icon-btn" data-vm="pay-off" data-id="${esc(t.id)}" data-tx="${esc(x.id)}" title="Gehört nicht zu diesem Mieter" aria-label="Zuordnung entfernen">${ms('close')}</button></div>`).join('') : `<p class="hint">Keine Buchung gefunden. ${t.match ? `Gesucht wird nach „${esc(t.match)}“.` : 'Beim Mieter unter „Mieteingang erkennen an“ den Namen aus der Überweisung eintragen.'}</p>`}
            <p class="hint">Eine Überweisung ab dem 20. zählt für den Folgemonat (Miete wird vorab gezahlt).</p>
          </details></section>`;
      }).join('') || `<p class="hint">In ${y} gab es für ${esc(o.name)} keinen Mieter.</p>`}
      ${un.length || hid.length ? `<section class="set"><h3>Mieteingänge ohne Mieter (${y})</h3><p class="hint">Buchungen der Kategorie „Vermietung“, die keinem Mieter zugeordnet sind. Hier zuordnen – oder mit ✕ ausblenden, wenn sie nichts mit der Vermietung zu tun haben (in der Finanzen-App bleiben sie erhalten).</p>
        ${un.map(x => `<div class="ms-row vm-assign"><span>${fmt(x.date)} · ${esc(txLabel(x))}</span><b>${eur(x.amount)}</b>
          <select data-tx="${esc(x.id)}" aria-label="Mieter wählen"><option value="">Mieter wählen…</option>${allTens.map(t => `<option value="${esc(t.id)}">${esc(t.name)} (${esc((obj(t.obj) || {}).name || '')})</option>`).join('')}</select>
          <button class="chip" data-vm="pay-on" data-tx="${esc(x.id)}">Zuordnen</button><button class="icon-btn vm-hide" data-vm="pay-hide" data-tx="${esc(x.id)}" title="Ausblenden – gehört nicht zur Vermietung" aria-label="Ausblenden">${ms('close')}</button></div>`).join('')}
        <div class="row-btns left">${un.length > 1 ? `<button class="chip" data-vm="pay-hide-all" data-y="${y}">${ms('close')} Alle ${un.length} ausblenden</button>` : ''}${hid.length ? `<button class="chip" data-vm="pay-show-hidden">${ui.showHidden ? 'Ausgeblendete verbergen' : `Ausgeblendete zeigen (${hid.length})`}</button>` : ''}</div>
        ${ui.showHidden ? hid.map(x => `<div class="ms-row vm-assign vm-hidden-row"><span>${fmt(x.date)} · ${esc(txLabel(x))}</span><b>${eur(x.amount)}</b><button class="chip" data-vm="pay-unhide" data-tx="${esc(x.id)}">Wieder zeigen</button></div>`).join('') : ''}
      </section>` : ''}`;
  }

  // ---------- Kosten ----------
  function costView() {
    const o = curObj();
    if (!o) return '<p class="hint">Zuerst unter „Übersicht“ eine Immobilie anlegen.</p>';
    const y = ui.costYear;
    const years = [...new Set([THIS_YEAR + 1, THIS_YEAR, THIS_YEAR - 1, THIS_YEAR - 2, ...costs(o.id).map(c => c.year)])].sort((a, b) => b - a);
    const list = costs(o.id, y);
    // Vorauszahlungen und Kostenanteil der Mieter in diesem Jahr (wie in der Abrechnung, mit Ein-/Auszug und Schlüssel)
    const setl = tens(o.id).filter(t => daysIn(t, y) > 0).map(t => settle(t, y));
    const pre = setl.reduce((s2, r) => s2 + r.pre, 0), diff = pre - setl.reduce((s2, r) => s2 + r.total, 0);
    const totUl = list.reduce((s2, c) => s2 + ulAmt(c), 0), totNul = list.reduce((s2, c) => s2 + (c.amount || 0) - ulAmt(c), 0);
    const prev = costs(o.id, y - 1);
    const ed = ui.costEdit ? list.find(c => c.id === ui.costEdit) : null;
    const v = ed || { key: 'direct', per: 'year', umlage: true, pct: 100 };
    const raw = ed ? (ed.raw != null ? ed.raw : ed.amount) : null;
    const cand = costCandidates(y);
    const hide = hiddenTx(), hidC = bank().filter(x => x.amount < 0 && hide.has(x.id) && x.date.startsWith(String(y)));
    const row = c => `<tr${pctOf(c) === 0 ? ' class="vm-off"' : ''}><th>${esc(c.name)}${c.est ? ' <small>Schätzung</small>' : ''}${c.note ? `<small>${esc(c.note)}</small>` : ''}${/hausgeld/i.test(c.name) && pctOf(c) === 100 ? '<small class="neg">Hausgeld ist meist nur teilweise umlagefähig – Anteil eintragen (✎)</small>' : ''}</th><td>${eur(c.amount)}</td><td>${pctOf(c) === 100 ? '100 %' : `${pctTxt(pctOf(c))} = ${eur(ulAmt(c))}`}</td><td>${eur(Math.round(ulAmt(c) / 12))}</td><td>${esc(KEYS[c.key] || KEYS.direct)}</td><td>${(c.tx || []).length ? `${ms('link')} ${(c.tx || []).length}` : 'von Hand'}</td>
      <td class="vm-act"><button class="icon-btn" data-vm="cost-edit" data-id="${esc(c.id)}" aria-label="Ändern">${ms('edit')}</button><button class="icon-btn" data-vm="cost-del" data-id="${esc(c.id)}" aria-label="Löschen">${ms('delete')}</button></td></tr>`;
    return `${yearChips(years, y, 'cost-year')}
      <section class="fin-kpis vm-kpis">
        <div><span>Umlagefähig pro Monat</span><b>${eur(Math.round(totUl / 12))}</b><small>${eur(totUl)} im Jahr ${y}</small></div>
        <div><span>Vorauszahlung pro Monat</span><b>${eur(Math.round(pre / 12))}</b><small>${eur(pre)} im Jahr ${y}</small></div>
        <div><span>${diff >= 0 ? 'Plus' : 'Minus'} pro Monat</span><b class="${diff >= 0 ? 'ok' : 'bad'}">${diff >= 0 ? '+' : ''}${eur(Math.round(diff / 12))}</b><small>${diff >= 0 ? 'Guthaben für den Mieter' : 'Nachzahlung vom Mieter'}: ${eur(Math.abs(diff))} im Jahr</small></div>
        <div><span>Nicht umlagefähig pro Monat</span><b>${eur(Math.round(totNul / 12))}</b><small>${eur(totNul)} im Jahr · trägst du selbst</small></div>
      </section>
      ${current(o).map(t => `<section class="set vm-fc-box"><h3>Reicht die Vorauszahlung von ${esc(t.name)}?</h3>${forecastHtml(t)}<p class="hint">Gerechnet mit dem neuesten Wert jeder Kostenart (auch aus Vorjahren, falls für ${THIS_YEAR} noch nichts da ist), dem Umlageschlüssel und geteilt durch 12.</p>${t.fcHide ? `<div class="row-btns left"><button class="chip" data-vm="fc-show" data-id="${esc(t.id)}">In der Übersicht wieder anzeigen</button></div>` : ''}</section>`).join('')}
      <section class="set"><h3>Kosten ${y} – ${esc(o.name)}</h3>
        ${list.length ? `<div class="ct-table fin-table vm-table"><table><thead><tr><th>Kostenart</th><th>Im Jahr</th><th>Umlagefähig</th><th>Pro Monat (umlagef.)</th><th>Schlüssel</th><th>Quelle</th><th></th></tr></thead><tbody>${list.map(row).join('')}</tbody>
          <tfoot><tr class="tot"><th>Umlagefähig gesamt</th><td></td><td>${eur(totUl)}</td><td>${eur(Math.round(totUl / 12))}</td><td colspan="3"></td></tr></tfoot></table></div>`
          : `<p class="hint">Für ${y} noch keine Kosten.${prev.length ? '' : ' Unten eintragen oder aus Bankbuchungen übernehmen.'}</p>`}
        ${prev.length && !list.length ? `<div class="row-btns left"><button class="chip" data-vm="cost-copy">${ms('content_copy')} ${prev.length} Kostenarten aus ${y - 1} als Schätzung übernehmen</button></div>` : ''}
      </section>
      <section class="set" id="vm-cost-form"><h3>${ed ? `„${esc(ed.name)}“ ändern` : 'Kosten eintragen'}</h3>
        <p class="hint">Z. B. Schornsteinfeger 120,00 € im Jahr – die App rechnet es auf den Monat um. Beim Hausgeld den ganzen Betrag eintragen und bei „Davon umlagefähig“ den Anteil laut Hausgeldabrechnung (z. B. 65 %); Verwaltung und Rücklage trägst du selbst. Mehrere Rechnungen derselben Art (z. B. Wasser je Quartal) einfach unter dem gleichen Namen eintragen, sie werden zusammengezählt.</p>
        <datalist id="vm-cost-names">${COST_NAMES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <form class="vm-grid" data-vm-form="cost"${ed ? ` data-id="${esc(ed.id)}"` : ''}>
          <label>Kostenart<input name="name" list="vm-cost-names" required value="${esc(v.name)}" placeholder="z. B. Grundsteuer"></label>
          <label>Betrag<input name="amount" inputmode="decimal" required value="${raw != null ? de(raw) : ''}" placeholder="0,00"></label>
          <label>Betrag gilt<select name="per">${[['year', 'für das ganze Jahr'], ['quarter', 'pro Quartal (×4)'], ['month', 'pro Monat (×12)']].map(([k, l]) => `<option value="${k}"${(v.per || 'year') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Umlageschlüssel<select name="key">${Object.entries(KEYS).map(([k, l]) => `<option value="${k}"${(v.key || 'direct') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label>Notiz<input name="note" value="${esc(v.note)}" placeholder="optional, z. B. Rechnung vom …"></label>
          <label>Davon umlagefähig (%)<input name="pct" inputmode="decimal" value="${esc(String(pctOf(v)).replace('.', ','))}" placeholder="100" title="z. B. Hausgeld: umlagefähiger Anteil laut Hausgeldabrechnung, 0 = trägst du ganz selbst"></label>
          <div class="row-btns left wide"><button class="btn small">${ed ? 'Speichern' : 'Hinzufügen'}</button>${ed ? '<button type="button" class="btn ghost small" data-vm="cost-cancel">Abbrechen</button>' : ''}</div>
        </form></section>
      <section class="set"><h3>Aus Bankbuchungen ${y} übernehmen</h3>
        <p class="hint">Vorschläge: Abbuchungen, die nach Grundsteuer, Wasser, Müll, Versicherung, Hausgeld, Schornsteinfeger usw. aussehen. Andere findest du über die Suche. Was nicht dazugehört, mit ✕ ausblenden.</p>
        <form class="vm-search" data-vm-form="cost-q"><input name="q" type="search" placeholder="Buchung suchen, z. B. Gemeinde" value="${esc(ui.costQ)}"><button class="btn ghost small">Suchen</button></form>
        ${cand.map(x => { const g = guessName(x); return `<div class="ms-row vm-assign"><span>${fmt(x.date)} · ${esc(txLabel(x))}<small>${esc(x.cat || '')}</small></span><b class="neg">${eur(x.amount)}</b>
          <select data-tx="${esc(x.id)}" aria-label="Kostenart wählen"><option value="new:${esc(g || 'Sonstige Betriebskosten')}">Neu: ${esc(g || 'Sonstige Betriebskosten')}</option>${list.map(c => `<option value="${esc(c.id)}"${g && fold(c.name) === fold(g) ? ' selected' : ''}>zu „${esc(c.name)}“ addieren</option>`).join('')}</select>
          <button class="chip" data-vm="cost-take" data-tx="${esc(x.id)}">Übernehmen</button><button class="icon-btn vm-hide" data-vm="pay-hide" data-tx="${esc(x.id)}" title="Ausblenden – gehört nicht zu den Nebenkosten" aria-label="Ausblenden">${ms('close')}</button></div>`; }).join('') || '<p class="hint">Keine passenden Buchungen gefunden.</p>'}
        ${hidC.length ? `<div class="row-btns left"><button class="chip" data-vm="cost-show-hidden">${ui.showHiddenCost ? 'Ausgeblendete verbergen' : `Ausgeblendete zeigen (${hidC.length})`}</button></div>` : ''}
        ${ui.showHiddenCost ? hidC.map(x => `<div class="ms-row vm-assign vm-hidden-row"><span>${fmt(x.date)} · ${esc(txLabel(x))}</span><b class="neg">${eur(x.amount)}</b><button class="chip" data-vm="pay-unhide" data-tx="${esc(x.id)}">Wieder zeigen</button></div>`).join('') : ''}
      </section>`;
  }

  // ---------- Abrechnung ----------
  function settleView() {
    const y = ui.setYear;
    const years = [...new Set([THIS_YEAR, THIS_YEAR - 1, THIS_YEAR - 2, ...S.fmeta.filter(m => m.type === 'rcost').map(c => c.year)])].filter(x => x <= THIS_YEAR).sort((a, b) => b - a);
    const st = sender(curObj());
    const cards = [curObj()].filter(Boolean).map(o => {
      const list = tens(o.id).filter(t => daysIn(t, y) > 0);
      return `<section class="set"><h3>${ms('home')} ${esc(o.name)}</h3>
        ${list.map(t => { const r = settle(t, y);
          return `<div class="vm-settle">
            <div><b>${esc(t.name)}</b><small>${fmt(r.from)} – ${fmt(r.to)} · ${r.lines.length} Kostenarten</small></div>
            <div class="vm-settle-nums"><span>Kosten <b>${eur(r.total)}</b></span><span>Vorauszahlungen <b>${eur(r.pre)}</b></span>
            <span class="${r.result > 0 ? 'neg' : 'pos'}">${r.result > 0 ? 'Nachzahlung' : 'Guthaben'} <b>${eur(Math.abs(r.result))}</b></span></div>
            <button class="btn small" data-vm="print" data-id="${esc(t.id)}" data-y="${y}">${ms('print')} Abrechnung öffnen</button></div>`; }).join('') || `<p class="hint">In ${y} kein Mieter.</p>`}
        ${costs(o.id, y).length ? '' : `<p class="hint">${ms('warning')} Für ${y} sind noch keine Kosten erfasst – unter „Kosten“ eintragen.</p>`}
      </section>`;
    }).join('');
    return `${yearChips(years, y, 'set-year')}
      ${cards || '<p class="hint">Zuerst unter „Übersicht“ eine Immobilie mit Mieter anlegen.</p>'}
      ${curObj() ? `<section class="set"><h3>Absender auf der Abrechnung – ${esc(curObj().name)}</h3>
        <p class="hint">Gilt nur für diese Immobilie.${curObj().sender ? '' : ' Noch nicht gespeichert – vorausgefüllt mit dem bisherigen Absender.'}</p>
        <form class="vm-grid" data-vm-form="settings" data-id="${esc(curObj().id)}">
          <label>Vermieter (Name)<input name="landlord" value="${esc(st.landlord)}" placeholder="Vor- und Nachname"></label>
          <label>Anschrift<input name="laddr" value="${esc(st.laddr)}" placeholder="Straße Nr., PLZ Ort"></label>
          <label>Ort für das Datum<input name="place" value="${esc(st.place)}" placeholder="z. B. Mering"></label>
          <label>IBAN für Nachzahlungen<input name="iban" value="${esc(st.iban)}" placeholder="DE…"></label>
          <label>Zahlungsfrist (Tage)<input name="days" inputmode="numeric" value="${esc(st.days || 30)}"></label>
          <div class="row-btns left wide"><button class="btn small">Speichern</button></div>
        </form></section>` : ''}`;
  }

  function printView() {
    const t = ten(ui.print.id);
    if (!t) { ui.print = null; return ''; }
    const r = settle(t, ui.print.y), o = r.o, st = sender(r.o);
    const adj = ui.printAdj != null ? ui.printAdj : r.fc.state === 'low' || r.fc.state === 'high';
    const today = todayISO(), due = addDays(today, +(st.days || 30));
    const nd = new Date(); nd.setDate(1); nd.setMonth(nd.getMonth() + 2);
    const nextFrom = `${nd.getFullYear()}-${p2(nd.getMonth() + 1)}-01`;
    const cur = stepAt(t, today) || steps(t).slice(-1)[0] || {};
    const toAddr = (t.addr || o.addr || '').split(/\s*,\s*|\n/).filter(Boolean);
    const shareTxt = l => `${l.ks < 1 ? pct(l.ks) : '100 %'}${l.tf < 1 ? ` × ${r.d}/${r.yd} Tage` : ''}`;
    return `<div class="vm-print-bar">
        <button class="btn ghost small" data-vm="print-close">${ms('arrow_back')} Zurück</button>
        <label class="vm-check"><input type="checkbox" data-vm="print-adj"${adj ? ' checked' : ''}> Neue Vorauszahlung vorschlagen</label>
        <button class="btn small" data-vm="print-go">${ms('print')} Drucken / als PDF sichern</button></div>
      <article class="vm-letter">
        <p class="vm-from">${esc([st.landlord, st.laddr].filter(Boolean).join(' · ') || 'Absender unter „Abrechnung“ eintragen')}</p>
        <p class="vm-to">${esc(t.toName || t.name)}${toAddr.map(l => `<br>${esc(l)}`).join('')}</p>
        <p class="vm-date">${esc(st.place ? st.place + ', ' : '')}${fmt(today)}</p>
        <h2>Nebenkostenabrechnung ${r.y}</h2>
        <p>Mietobjekt: ${esc(o.name)}${o.addr ? `, ${esc(o.addr)}` : ''}<br>Abrechnungszeitraum: ${fmt(r.from)} bis ${fmt(r.to)} (${r.d} Tage)</p>
        <p>${esc((t.salut || `Guten Tag ${t.name}`).replace(/[,\s]+$/, ''))},<br>hiermit erhalten Sie die Abrechnung der Betriebskosten für ${r.y}.</p>
        <table class="vm-ltable"><thead><tr><th>Kostenart</th><th>Gesamtkosten</th><th>Umlageschlüssel</th><th>Ihr Anteil</th><th>Betrag</th></tr></thead><tbody>
          ${r.lines.map(l => `<tr><td>${esc(l.c.name)}</td><td>${eur(l.base)}${pctOf(l.c) < 100 ? `<small class="vm-lsmall">${pctTxt(pctOf(l.c))} von ${eur(l.c.amount)}</small>` : ''}</td><td>${esc(keyText(l.c.key, t, o))}</td><td>${shareTxt(l)}</td><td>${eur(l.amt)}</td></tr>`).join('') || '<tr><td colspan="5">Keine umlagefähigen Kosten erfasst.</td></tr>'}
        </tbody><tfoot>
          <tr><td colspan="4">Ihre Betriebskosten ${r.y}</td><td>${eur(r.total)}</td></tr>
          <tr><td colspan="4">abzüglich Ihrer Vorauszahlungen (${r.months.length} Monate${new Set(r.months.map(x => x.nk)).size === 1 && r.months.length ? ` × ${eur(r.months[0].nk)}` : ''})</td><td>− ${eur(r.pre)}</td></tr>
          <tr class="vm-res"><td colspan="4">${r.result > 0 ? 'Nachzahlung' : 'Guthaben'}</td><td>${eur(Math.abs(r.result))}</td></tr>
        </tfoot></table>
        ${r.result > 0 ? `<p>Bitte überweisen Sie die Nachzahlung von <b>${eur(r.result)}</b> bis zum ${fmt(due)}${st.iban ? ` auf das Konto IBAN ${esc(st.iban)}` : ''}${st.landlord ? ` (Kontoinhaber ${esc(st.landlord)})` : ''}.</p>`
          : r.result < 0 ? `<p>Ihr Guthaben von <b>${eur(-r.result)}</b> überweise ich Ihnen in den nächsten Tagen auf Ihr Konto.</p>` : '<p>Ihre Vorauszahlungen decken die Kosten genau.</p>'}
        ${adj && r.fc.suggest !== cur.nk ? `<p>Damit die Vorauszahlungen künftig zu den Kosten passen, beträgt Ihre monatliche Nebenkosten-Vorauszahlung ab dem ${fmt(nextFrom)} <b>${eur(r.fc.suggest)}</b> (bisher ${eur(cur.nk)}). Ihre Warmmiete beträgt dann ${eur((cur.cold || 0) + r.fc.suggest)}.</p>` : ''}
        <p>Die Belege können Sie nach Absprache gerne bei mir einsehen. Bei Fragen melden Sie sich einfach.</p>
        <p>Mit freundlichen Grüßen<br><br>${esc(st.landlord || '')}</p>
      </article>
      ${adj && r.fc.suggest !== cur.nk ? `<div class="vm-print-bar vm-after"><p class="hint">Die neue Vorauszahlung steht nur im Brief. In der App übernehmen, damit Soll und Prognose stimmen:</p><button class="btn ghost small" data-vm="print-apply" data-from="${nextFrom}" data-nk="${r.fc.suggest}">${ms('check')} ${eur(r.fc.suggest)} ab ${fmt(nextFrom)} eintragen</button></div>` : ''}`;
  }

  // ---------- Rechner: Bierdeckelrechnung ----------
  // Schnellcheck für ein Angebot: Kaufpreis, Kaltmiete, Wohnfläche → Preis/m², Miete/m², Bruttomietrendite
  // (Jahreskaltmiete ÷ Kaufpreis) und Kaufpreisfaktor. Letzte Eingaben je Gerät übergreifend in fmeta {id: 'vm-calc', type: 'rcalc'}.
  const CALC_DEF = { price: 25000000, rent: 85000, area: 62 };
  const calcData = () => ({ ...CALC_DEF, ...(S.fmeta.find(m => m.id === 'vm-calc') || {}) });
  const CALC_RANGE = { price: [0, 150000000, 100000], rent: [0, 500000, 500], area: [10, 400, 1] };
  function calcNums(c) {
    const yieldPct = c.price > 0 ? c.rent * 12 / c.price * 100 : 0;
    return { yieldPct, factor: c.rent > 0 ? c.price / (c.rent * 12) : 0, pricePerM2: c.area ? Math.round(c.price / c.area) : 0, rentPerM2: c.area ? Math.round(c.rent / c.area) : 0 };
  }
  const RATING = [
    [5, 'good', 'Gute Mietrendite – das Angebot solltest du dir genauer anschauen.'],
    [4, 'ok', 'Könnte sich lohnen. Rechne es genauer durch (Kosten, Finanzierung, Steuer).'],
    [3, 'mid', 'Eher teuer im Verhältnis zur Miete. Lohnt sich meist nur bei besonderer Lage oder Wertsteigerung.'],
    [-1, 'bad', 'Sehr teuer im Verhältnis zur Miete – rechnet sich als Kapitalanlage kaum.'],
  ];
  const pct1 = v => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
  function calcView() {
    const c = calcData(), n = calcNums(c);
    const [, cls, text] = RATING.find(([min]) => n.yieldPct >= min);
    const slider = (k, label, unit, per) => {
      const [min, max, step] = CALC_RANGE[k];
      const val = k === 'area' ? c[k] : c[k];
      return `<section class="set vm-calc-card"><div class="vm-calc-row"><span class="vm-calc-label">${label}</span><span class="vm-calc-per" data-calc-per="${k}">${per}</span>
        <input class="vm-calc-num" data-calc-num="${k}" inputmode="decimal" value="${k === 'area' ? num(val) : de(val)}" aria-label="${label}"><span class="vm-calc-unit">${unit}</span></div>
        <input type="range" class="vm-range" data-calc="${k}" min="${min}" max="${max}" step="${step}" value="${Math.min(max, Math.max(min, val))}" aria-label="${label} Regler"></section>`;
    };
    // Vergleich: eigene Immobilien mit Wert (Finanzen → Vermögen) und aktueller Kaltmiete
    const own = objs().map(o => {
      const cold = current(o).reduce((s2, t) => s2 + ((stepAt(t, todayISO()) || steps(t)[0] || {}).cold || 0), 0);
      const value = o.asset ? assetValue(o.asset) : null;
      return cold && (value || o.buy) ? { o, cold, value, buy: o.buy || 0, yv: value ? cold * 12 / value * 100 : null, yb: o.buy ? cold * 12 / o.buy * 100 : null } : null;
    }).filter(Boolean);
    return `<div class="vm-calc">
      <section class="vm-calc-head ${cls}"><div class="vm-calc-row"><span>Bruttomietrendite</span><b data-calc-out="yield">${pct1(n.yieldPct)}</b></div>
        <div class="vm-meter"><i data-calc-out="bar" style="width:${Math.min(100, n.yieldPct / 8 * 100)}%"></i></div>
        <p data-calc-out="text">${text}</p>
        <small data-calc-out="factor">Kaufpreisfaktor ${n.factor ? n.factor.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '–'} · Jahreskaltmiete ${eur(c.rent * 12)}</small></section>
      ${slider('price', 'Kaufpreis', '€', `${eur(n.pricePerM2)}/m²`)}
      ${slider('rent', 'Kaltmiete pro Monat', '€', `${eur(n.rentPerM2)}/m²`)}
      ${slider('area', 'Wohnfläche', 'm²', '')}
      ${own.length ? `<section class="set"><h3>Zum Vergleich: deine Immobilien</h3>
        <div class="ms-row vm-cmp-head"><span>Kaltmiete × 12 ÷ …</span><b>Kaufpreis</b><b>heutiger Wert</b></div>
        ${own.map(x => `<div class="ms-row vm-cmp"><span>${esc(x.o.name)}<small>${x.buy ? `gekauft ${eur(x.buy)}${x.o.buyYear ? ` (${x.o.buyYear})` : ''}` : 'Kaufpreis fehlt – unter „Ändern“ eintragen'}${x.value ? ` · Wert ${eur(x.value)}` : ''} · Kaltmiete ${eur(x.cold)}</small></span><b>${x.yb != null ? pct1(x.yb) : '–'}</b><b>${x.yv != null ? pct1(x.yv) : '–'}</b></div>`).join('')}
        <p class="hint"><b>Auf den Kaufpreis</b> = was dein damals eingesetztes Geld heute abwirft (deine persönliche Rendite). <b>Auf den heutigen Wert</b> = was das Geld abwirft, das heute in der Immobilie steckt – damit vergleichst du sie mit einem neuen Angebot oder einem Verkauf.</p></section>` : ''}
      <div class="row-btns"><button class="btn" data-vm="calc-deep">${ms('table_chart')} Jetzt genauer kalkulieren</button></div>
      <p class="hint">Faustregel: Bruttomietrendite = Jahreskaltmiete ÷ Kaufpreis. Kaufnebenkosten, Hausgeld, Finanzierung und Steuer rechnet die Kalkulation.</p>
    </div>`;
  }
  // Live beim Ziehen nur die Zahlen aktualisieren (kein Neuzeichnen), gespeichert wird beim Loslassen bzw. nach der Eingabe
  let calcLive = null;
  function calcUpdate(k, v) {
    const c = calcLive = { ...(calcLive || calcData()), [k]: v };
    const n = calcNums(c), main = $('#main');
    const [, cls, text] = RATING.find(([min]) => n.yieldPct >= min);
    const head = main.querySelector('.vm-calc-head');
    if (!head) return;
    head.className = 'vm-calc-head ' + cls;
    main.querySelector('[data-calc-out="yield"]').textContent = pct1(n.yieldPct);
    main.querySelector('[data-calc-out="bar"]').style.width = Math.min(100, n.yieldPct / 8 * 100) + '%';
    main.querySelector('[data-calc-out="text"]').textContent = text;
    main.querySelector('[data-calc-out="factor"]').textContent = `Kaufpreisfaktor ${n.factor ? n.factor.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : '–'} · Jahreskaltmiete ${eur(c.rent * 12)}`;
    main.querySelector('[data-calc-per="price"]').textContent = `${eur(n.pricePerM2)}/m²`;
    main.querySelector('[data-calc-per="rent"]').textContent = `${eur(n.rentPerM2)}/m²`;
    for (const key of ['price', 'rent', 'area']) {
      const box = main.querySelector(`[data-calc-num="${key}"]`), r = main.querySelector(`[data-calc="${key}"]`);
      if (box && box !== document.activeElement) box.value = key === 'area' ? num(c[key]) : de(c[key]);
      if (r && r !== document.activeElement) r.value = c[key];
    }
  }
  function calcSave() { if (!calcLive) return; const c = calcLive; calcLive = null; save({ ...(S.fmeta.find(m => m.id === 'vm-calc') || {}), id: 'vm-calc', type: 'rcalc', price: c.price, rent: c.rent, area: c.area }); }
  document.addEventListener('input', ev => {
    const r = ev.target.closest('[data-calc]');
    if (r) calcUpdate(r.dataset.calc, +r.value);
  });
  document.addEventListener('change', ev => {
    const r = ev.target.closest('[data-calc]');
    if (r) { calcUpdate(r.dataset.calc, +r.value); calcSave(); return; }
    const b = ev.target.closest('[data-calc-num]');
    if (b) {
      const k = b.dataset.calcNum, v = k === 'area' ? parseNum(b.value) : parseEuro(b.value);
      if (v == null || v < 0) { toast('Bitte eine Zahl eintragen.'); return; }
      calcUpdate(k, v); b.blur(); calcSave();
    }
  });

  // ---------- Rahmen ----------
  const SUB_HINT = {
    zahlungen: 'Mieteingänge aus deinen Bankbuchungen, Monat für Monat',
    kosten: 'Umlagefähige Nebenkosten je Jahr und ob die Vorauszahlung reicht',
    abrechnung: 'Nebenkostenabrechnung je Mieter und Jahr – zum Drucken oder als PDF',
    ...Object.fromEntries(Object.entries(PLUS.subs).map(([k, v]) => [k, v.hint])),
  };
  // Navigation: Übersicht, dann je Immobilie ein Eintrag
  function navObjs() {
    const nav = $('#nav'), all = objs();
    const sig = all.map(o => o.id + ':' + o.name).join('|');
    if (nav.dataset.sig !== sig) {
      nav.dataset.sig = sig;
      nav.querySelectorAll('.vm-navobj').forEach(b => b.remove());
      $('#sync-btn').insertAdjacentHTML('beforebegin', all.map(o => `<button class="vm-navobj" data-part="objekt" data-id="${esc(o.id)}" title="${esc(o.name)}"><span class="ms">home</span><span>${esc(o.name)}</span></button>`).join(''));
    }
    const o = curObj();
    nav.querySelectorAll('[data-part]').forEach(b => b.setAttribute('aria-current', b.dataset.part === part && (part !== 'objekt' || (o && b.dataset.id === o.id)) ? 'page' : 'false'));
    const cur = nav.querySelector('[aria-current="page"] span:last-child'); $('#top-title').textContent = cur ? cur.textContent : 'Vermietung';
  }
  function render() {
    if (part === 'objekt' && !curObj()) part = 'uebersicht';
    navObjs();
    const btn = $('#sync-btn'); btn.dataset.status = S.status; btn.title = S.statusText || '';
    const main = $('#main');
    document.body.classList.toggle('vm-printing', !!ui.print);
    if (ui.print) { main.innerHTML = `<div class="page vm-page">${ui.print.plus ? PLUS.print(ui.print) : printView()}</div>`; return; }
    // Eingaben in offenen Formularen beim Neuzeichnen (z. B. nach dem Abgleich) nicht verlieren
    const keep = {}, fkey = f => f.dataset.vmForm + ':' + (f.dataset.id || f.dataset.obj || '');
    let focus = null;
    if (!skipKeep) main.querySelectorAll('[data-vm-form]').forEach(f => [...f.elements].forEach(el => {
      if (!el.name) return;
      const k = fkey(f) + ':' + el.name + (el.type === 'checkbox' ? ':' + el.value : '');
      keep[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (el === document.activeElement) focus = k;
    }));
    const top = main.scrollTop;
    const o = curObj();
    // Rechner: während eine Eingabe aktiv ist (Regler ziehen, Zahl tippen) nicht neu zeichnen
    // Bierdeckel (#rechner) und Kalkulation (#kalkulation) sind eigene Einträge in der Navigation
    if ((part === 'rechner' || part === 'kalkulation') && main.contains(document.activeElement) && document.activeElement.closest('.vm-calc, .vm-kalk')) return;
    main.innerHTML = part === 'rechner'
      ? `<div class="page vm-page vm-calc-page"><header class="page-head"><div><h1>Bierdeckel</h1><p>Lohnt sich ein Angebot auf den ersten Blick?</p></div></header>${calcView()}</div>`
      : part === 'kalkulation'
      ? `<div class="page vm-page vm-calc-page"><header class="page-head"><div><h1>Kalkulation</h1><p>Lohnt sich die Immobilie – Cashflow, Steuer und Vermögen über die Jahre</p></div></header>${window.TB_VM_KALK.view()}</div>`
      : PLUS.parts[part]
      ? `<div class="page vm-page"><header class="page-head"><div><h1>${PLUS.parts[part].title}</h1><p>${PLUS.parts[part].hint}</p></div></header>${PLUS.parts[part].view()}</div>`
      : part === 'uebersicht'
      ? `<div class="page vm-page"><header class="page-head"><div><h1>Vermietung</h1><p>Was gerade gilt: Kaltmiete, Nebenkosten, Warmmiete je Mieter</p></div></header>${overview()}</div>`
      : `<div class="page vm-page"><header class="page-head"><div><h1>${esc(o.name)}</h1><p>${esc(o.addr ? o.addr + ' · ' : '')}${SUB_HINT[ui.sub]}</p></div></header>
        ${resultHtml(o)}${subTabs()}${PLUS.subs[ui.sub] ? PLUS.subs[ui.sub].view(o) : ui.sub === 'zahlungen' ? payments() : ui.sub === 'kosten' ? costView() : settleView()}</div>`;
    main.querySelectorAll('[data-vm-form]').forEach(f => [...f.elements].forEach(el => {
      const k = fkey(f) + ':' + el.name + (el.type === 'checkbox' ? ':' + el.value : '');
      if (!el.name || !(k in keep)) return;
      if (el.type === 'checkbox') el.checked = keep[k]; else el.value = keep[k];
      if (k === focus) el.focus();
    }));
    main.scrollTop = top;
  }

  function go(p, oid) {
    ui.resOpen.clear(); // Monatsergebnis startet wieder zugeklappt
    part = p; lsSet('vm-part', p); ui.form = null; ui.print = null; ui.costEdit = null;
    if (oid) { ui.obj = oid; lsSet('vm-obj', oid); }
    const h = p === 'objekt' ? '#objekt-' + ui.obj : '#' + p;
    if (location.hash !== h) history.replaceState(null, '', h);
    $('#main').scrollTop = 0;
    closeMenu();
    render();
  }
  // Handy: Menü mit den drei Strichen oben links wie in Daily
  function closeMenu() { $('#nav').classList.remove('open'); $('#nav-backdrop').hidden = true; }
  const rerender = () => { const f = document.activeElement; if (f && f.blur && f.closest && f.closest('#main')) f.blur(); render(); };

  // ---------- Aktionen ----------
  function addTx(t, txId) {
    save({ ...t, tx: [...new Set([...(t.tx || []), txId])], notx: (t.notx || []).filter(x => x !== txId) });
  }
  document.addEventListener('click', ev => {
    const nav = ev.target.closest('#nav [data-part]');
    if (nav) { go(nav.dataset.part, nav.dataset.id); return; }
    const b = ev.target.closest('[data-act], [data-vm]');
    if (!b) return;
    if (b.dataset.act === 'menu') { $('#nav').classList.add('open'); $('#nav-backdrop').hidden = false; return; }
    if (b.dataset.act === 'menu-close') { closeMenu(); return; }
    if (b.dataset.act === 'sync') {
      closeMenu();
      b.dataset.status = 'syncing';
      Promise.all([S.sync(), F.pull()]).then(() => { render(); toast(S.statusText || 'Abgeglichen'); });
      return;
    }
    const a = b.dataset.vm, id = b.dataset.id;
    if (!a || b.tagName === 'INPUT') return;
    if (a === 'calc-deep') { b.blur(); window.TB_VM_KALK.prefill(calcData()); go('kalkulation'); return; }
    if (a === 'sub') { ui.sub = b.dataset.s; lsSet('vm-sub', ui.sub); ui.costEdit = null; rerender(); }
    else if (a === 'resv-toggle') ui.resvOpen = !b.closest('details').open; // Rücklagen-Kasten auf/zu (bleibt beim Neuzeichnen)
    else if (a === 'fold') { ui.fold.has(id) ? ui.fold.delete(id) : ui.fold.add(id); lsSet('vm-fold', [...ui.fold].join(',')); rerender(); }
    else if (a === 'go-obj') { if (b.dataset.s) { ui.sub = b.dataset.s; lsSet('vm-sub', ui.sub); } go('objekt', id); }
    else if (a === 'pay-year') { ui.payYear = +b.dataset.y; rerender(); }
    else if (a === 'cost-year') { ui.costYear = +b.dataset.y; ui.costEdit = null; rerender(); }
    else if (a === 'set-year') { ui.setYear = +b.dataset.y; rerender(); }
    else if (a === 'obj-new') { ui.form = { kind: 'obj' }; rerender(); }
    else if (a === 'obj-edit') { ui.form = { kind: 'obj', id }; rerender(); }
    else if (a === 'ten-new') { ui.form = { kind: 'ten', obj: id }; rerender(); }
    else if (a === 'ten-edit') {
      ui.form = { kind: 'ten', id }; rerender();
      const el = b.dataset.focus && $(`[data-vm-form="ten"][data-id="${id}"] [name="${b.dataset.focus}"]`);
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
    }
    else if (a === 'step-new') { ui.form = { kind: 'step', id }; rerender(); }
    else if (a === 'form-close') { ui.form = null; rerender(); }
    else if (a === 'obj-del') {
      if (tens(id).length || costs(id).length) { toast('Erst Mieter und Kosten dieser Immobilie löschen.'); return; }
      if (confirm('Immobilie wirklich löschen?')) { S.deleteFmeta(id); ui.form = null; }
    } else if (a === 'ten-del') {
      if (confirm('Mieter mit Mietverlauf wirklich löschen? (Beim Auszug besser nur das Auszugsdatum eintragen.)')) { S.deleteFmeta(id); ui.form = null; }
    } else if (a === 'step-del') {
      const t = ten(id); if (!t || (t.steps || []).length < 2) return;
      if (confirm(`Mietstand ab ${fmt(b.dataset.from)} löschen?`)) save({ ...t, steps: t.steps.filter(s => s.from !== b.dataset.from) });
    }
    else if (a === 'pay-off') { const t = ten(id); save({ ...t, tx: (t.tx || []).filter(x => x !== b.dataset.tx), notx: [...new Set([...(t.notx || []), b.dataset.tx])] }); toast('Zuordnung entfernt.'); }
    else if (a === 'pay-on') {
      const sel = b.parentElement.querySelector('select'), t = sel && ten(sel.value);
      if (!t) { toast('Bitte zuerst den Mieter wählen.'); return; }
      addTx(t, b.dataset.tx); toast(`Zugeordnet zu ${t.name}.`);
    } else if (a === 'pay-hide') { setHidden([...hiddenTx(), b.dataset.tx]); toast('Ausgeblendet. In der Finanzen-App bleibt die Buchung.'); }
    else if (a === 'pay-hide-all') { const l = unassigned(+b.dataset.y); setHidden([...hiddenTx(), ...l.map(x => x.id)]); toast(`${l.length} Buchungen ausgeblendet.`); }
    else if (a === 'pay-unhide') { const h = hiddenTx(); h.delete(b.dataset.tx); setHidden([...h]); }
    else if (a === 'fc-hide') { save({ ...ten(id), fcHide: true }); toast('Ausgeblendet – unter „Kosten“ siehst du den Hinweis weiterhin.'); }
    else if (a === 'fc-show') { const t = ten(id); const n = { ...t }; delete n.fcHide; save(n); }
    else if (a === 'pay-show-hidden') { ui.showHidden = !ui.showHidden; rerender(); }
    else if (a === 'cost-show-hidden') { ui.showHiddenCost = !ui.showHiddenCost; rerender(); }
    else if (a === 'cost-edit') { ui.costEdit = id; rerender(); const f = $('#vm-cost-form'); if (f) f.scrollIntoView({ block: 'start' }); }
    else if (a === 'cost-cancel') { ui.costEdit = null; rerender(); }
    else if (a === 'cost-del') { const c = S.fmeta.find(m => m.id === id); if (c && confirm(`„${c.name}“ (${eur(c.amount)}) löschen?`)) { S.deleteFmeta(id); if (ui.costEdit === id) ui.costEdit = null; } }
    else if (a === 'cost-copy') {
      const o = curObj(), y = ui.costYear;
      costs(o.id, y - 1).forEach(c => save({ type: 'rcost', obj: o.id, year: y, name: c.name, amount: c.amount, per: c.per, raw: c.raw, key: c.key, umlage: c.umlage, pct: c.pct, note: c.note, tx: [], est: true }));
      toast(`Kosten aus ${y - 1} als Schätzung übernommen – mit den echten Rechnungen ersetzen, sobald sie da sind.`);
    } else if (a === 'cost-take') {
      const sel = b.parentElement.querySelector('select'), x = bank().find(t => t.id === b.dataset.tx), o = curObj();
      if (!sel || !x || !o) return;
      const amt = Math.abs(x.amount);
      if (sel.value.startsWith('new:')) {
        save({ type: 'rcost', obj: o.id, year: ui.costYear, name: sel.value.slice(4), amount: amt, per: 'year', raw: amt, key: 'direct', umlage: true, tx: [x.id], note: '' });
        toast(`Als „${sel.value.slice(4)}“ übernommen – Name und Schlüssel kannst du in der Liste ändern.`);
      } else {
        const c = S.fmeta.find(m => m.id === sel.value);
        // eine Schätzung wird von der ersten echten Buchung ersetzt, danach wird addiert
        const base = c.est ? 0 : c.amount || 0;
        save({ ...c, amount: base + amt, raw: base + amt, per: 'year', tx: [...(c.tx || []), x.id], est: false });
        toast(`Zu „${c.name}“ addiert.`);
      }
    } else if (a === 'print') { ui.print = { id, y: +b.dataset.y }; ui.printAdj = null; window.scrollTo(0, 0); $('#main').scrollTop = 0; render(); }
    else if (a === 'print-close') { ui.print = null; render(); }
    else if (a === 'print-go') window.print();
    else if (a === 'print-apply') {
      const t = ten(ui.print.id), cur = stepAt(t, b.dataset.from) || steps(t).slice(-1)[0] || {};
      save({ ...t, steps: [...(t.steps || []).filter(s => s.from !== b.dataset.from), { from: b.dataset.from, cold: cur.cold || 0, nk: +b.dataset.nk }] });
      toast(`Neue Vorauszahlung ab ${fmt(b.dataset.from)} eingetragen.`);
    }
  });
  document.addEventListener('toggle', ev => {
    const d = ev.target;
    if (d.classList && d.classList.contains('vm-result')) { if (d.open) ui.resOpen.add(d.dataset.id); else ui.resOpen.delete(d.dataset.id); }
  }, true);
  document.addEventListener('change', ev => {
    const c = ev.target.closest('[data-vm="print-adj"]');
    if (c) { ui.printAdj = c.checked; render(); }
  });
  // Nach dem Speichern sollen die Formulare frisch sein (nicht die alten Eingaben wiederherstellen)
  let skipKeep = false;
  document.addEventListener('submit', ev => {
    const f = ev.target.closest('[data-vm-form]');
    if (!f) return;
    ev.preventDefault();
    skipKeep = true;
    try { submit(f); } finally { skipKeep = false; }
    render();
  });
  function submit(f) {
    const v = n => (f.elements[n] ? f.elements[n].value.trim() : '');
    const kind = f.dataset.vmForm, id = f.dataset.id;
    if (kind === 'obj') {
      const old = id ? obj(id) : null;
      const o = save({ ...(old || { type: 'robj' }), name: v('name'), addr: v('addr'), area: parseNum(v('area')), units: parseNum(v('units')), persons: parseNum(v('persons')), loans: [...f.querySelectorAll('[name="loan"]:checked')].map(x => x.value), afa: parseEuro(v('afa')) || 0, asset: v('asset'), buy: parseEuro(v('buy')) || 0, buyYear: parseNum(v('buyYear')) || null });
      ui.obj = o.id; lsSet('vm-obj', o.id); ui.form = null; toast('Immobilie gespeichert.');
    } else if (kind === 'ten') {
      const old = id ? ten(id) : null;
      const base = { name: v('name'), addr: v('addr'), start: v('start'), end: v('end'), persons: parseNum(v('persons')), area: parseNum(v('area')), match: v('match'), doc: v('doc'), toName: v('toName'), salut: v('salut') };
      if (base.end && base.end < base.start) { toast('Auszug liegt vor dem Einzug.'); return; }
      if (old) save({ ...old, ...base });
      else {
        const cold = parseEuro(v('cold')), nk = parseEuro(v('nk'));
        if (cold == null || nk == null) { toast('Bitte Kaltmiete und Vorauszahlung eintragen.'); return; }
        save({ type: 'rten', obj: f.dataset.obj, ...base, steps: [{ from: base.start, cold, nk }], tx: [], notx: [] });
      }
      ui.form = null; toast('Mieter gespeichert.');
    } else if (kind === 'step') {
      const t = ten(id), cold = parseEuro(v('cold')), nk = parseEuro(v('nk')), from = v('from');
      if (!t || cold == null || nk == null || !from) { toast('Bitte Datum, Kaltmiete und Vorauszahlung eintragen.'); return; }
      if (v('doc') && !/^https:\/\//i.test(v('doc'))) { toast('Der Link muss mit https:// beginnen (Drive: Teilen → Link kopieren).'); return; }
      // Mieterhöhung (raise) und Brief-Link (doc) bleiben am Schritt; die nächste mögliche Erhöhung rechnet ab hier
      const prev = (t.steps || []).find(s => s.from === from) || {};
      save({ ...t, steps: [...(t.steps || []).filter(s => s.from !== from), { ...prev, from, cold, nk, ...(v('why') === 'raise' ? { raise: true } : {}), ...(v('doc') ? { doc: v('doc') } : {}) }] });
      ui.form = null; toast(`Ab ${fmt(from)}: Warmmiete ${eur(cold + nk)}.`);
    } else if (kind === 'cost') {
      const raw = parseEuro(v('amount')), per = v('per') || 'year', o = curObj();
      if (raw == null || !o) { toast('Bitte einen Betrag eintragen.'); return; }
      const amount = Math.abs(raw) * (per === 'month' ? 12 : per === 'quarter' ? 4 : 1);
      const old = id ? S.fmeta.find(m => m.id === id) : null;
      const pct = v('pct') === '' ? 100 : Math.min(100, Math.max(0, Number(v('pct').replace(',', '.').replace('%', '')) || 0));
      save({ ...(old || { type: 'rcost', obj: o.id, year: ui.costYear, tx: [] }), name: v('name'), amount, per, raw: Math.abs(raw), key: v('key') || 'direct', umlage: pct > 0, pct, note: v('note'), est: false });
      ui.costEdit = null; toast(`${v('name')}: ${eur(amount)} im Jahr${pct < 100 ? `, davon ${pctTxt(pct)} umlagefähig` : ''} = ${eur(Math.round(amount * pct / 100 / 12))} im Monat für den Mieter.`);
    } else if (kind === 'taxrate') {
      const r = Number(v('rate').replace(',', '.').replace('%', ''));
      if (!Number.isFinite(r) || r < 0 || r > 60) { toast('Bitte einen Steuersatz zwischen 0 und 60 % eintragen.'); return; }
      save({ ...settings(), id: 'vm-settings', type: 'rset', taxRate: r }); toast(`Steuersatz ${pctTxt(r)} übernommen.`);
    } else if (kind === 'reserve') {
      const r = parseEuro(v('reserve')), a = Number(v('aus').replace(',', '.').replace('%', '')), i = parseEuro(v('ih'));
      if (!Number.isFinite(a) || a < 0 || a > 20 || i == null || i < 0) { toast('Bitte Mietausfall (z. B. 3) und Instandhaltung je m² (z. B. 10) eintragen.'); return; }
      save({ ...settings(), id: 'vm-settings', type: 'rset', reserve: Math.abs(r || 0), resAusfall: a, resIh: Math.abs(i) });
      toast(r ? `Rücklage ${eur(Math.abs(r))} im Monat übernommen.` : 'Übernommen.');
    } else if (kind === 'cost-q') { ui.costQ = v('q'); rerender(); }
    else if (kind === 'settings') {
      const o = obj(id); if (!o) return;
      save({ ...o, sender: { landlord: v('landlord'), laddr: v('laddr'), place: v('place'), iban: v('iban').toUpperCase(), days: parseNum(v('days')) || 30 } });
      toast(`Absender für ${o.name} gespeichert.`);
    }
  }
  window.addEventListener('hashchange', () => { const h = fromHash(); if (h && (h.part !== part || (h.obj && h.obj !== ui.obj))) go(h.part, h.obj); });
  window.addEventListener('afterprint', () => { /* Druckansicht bleibt offen, „Zurück“ schließt sie */ });

  // ---------- Seitenleiste am Mac breiter/schmaler ziehen (Breite je Gerät in localStorage 'vm-nav-w', Doppelklick = Standard) ----------
  const setNavW = w => { if (w) document.body.style.setProperty('--vm-nav', w + 'px'); else document.body.style.removeProperty('--vm-nav'); };
  setNavW(+lsGet('vm-nav-w') || 0);
  (function () {
    const h = document.createElement('div');
    h.className = 'vm-resize'; h.title = 'Ziehen: Seitenleiste breiter oder schmaler · Doppelklick: Standard';
    $('#app').appendChild(h);
    h.addEventListener('pointerdown', e => {
      e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add('on');
      const move = ev => setNavW(Math.round(Math.min(480, Math.max(170, ev.clientX))));
      const up = () => { h.classList.remove('on'); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); lsSet('vm-nav-w', parseInt(getComputedStyle(document.body).getPropertyValue('--vm-nav')) || ''); };
      h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
    });
    h.addEventListener('dblclick', () => { setNavW(0); lsSet('vm-nav-w', ''); });
  })();

  // ---------- Start ----------
  S.ready.then(() => {
    S.onChange(render);
    render();
    if (PLUS.start) PLUS.start();
    Promise.resolve(S.sync()).then(() => F.pull()).then(render);
    setInterval(() => { S.sync(); F.pull(); }, 15 * 60e3);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { S.sync(); F.pull(); } });
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('vm-sw.js', { scope: './vermietung.html' }).catch(() => {});
  }
  // Schnittstelle für vm-plus.js (Fristen, Anlage V, Mieter-Akte, Reparaturen, Vermögensverlauf)
  const api = { S, F, ui, eur, de, num, esc, ms, fmt, fold, todayISO, parseEuro, parseNum, pctTxt, save, toast, rerender, go, render,
    objs, obj, tens, ten, costs, current, steps, stepAt, warm, rentIn, payGrid, paysOf, payMonth, monthResult, forecast, settle, sender, loansAll, loanNow, assetValue, bank, txLabel, curObj, settings };
  window.TB_VERMIETUNG = { api, _test: { settle, forecast, payGrid, paysOf, payMonth, keyShare, daysIn, rentIn, stepAt } };
})();
