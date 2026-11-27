// Finanzen: Einnahmen und Ausgaben über alle Konten, Kategorien wie in der Jahresübersicht der Numbers-Dateien.
// Quellen: Finanzguru-Export (Excel) bzw. Bank-CSV über „Datei einlesen“ und die Monatswerte der Numbers-Jahresübersichten
// (Import als Sicherung). Für Monate, die in Numbers gepflegt sind, gelten diese Werte; die Buchungen füllen die übrigen
// Monate und zeigen die Einzelheiten. Korrekturen lernen mit: „Immer so“ legt eine Regel an.
// Daten: Buchungen in data/f<Jahr>.json, Regeln in data/fmeta.json (privates Daten-Repo, nie im App-Repo).
(function () {
  if (window.TB_GESPERRT) return; // ohne Anmeldung startet nichts (sperre.js)
  'use strict';
  const S = window.TB_STORE;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = name => `<span class="ms">${name}</span>`;
  const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const eur = c => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  // Patrick will überall den genauen Betrag mit Cent sehen, auch in Übersicht, Vermögen und Vorschau
  const eur0 = eur;
  const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

  // ---------- Kategorien (Zeilen der Jahresübersicht) ----------
  // g: in = Einnahme, out = private Ausgabe, biz = geschäftliche Ausgabe, prop = Immobilie (Kauf & Umbau über Kredit),
  //    save = Sparen & Anlegen, skip = zählt nicht
  const CATS = [
    ['in', 'Gehalt vom Hauptjob'], ['in', 'Empfehlungsmarketing'], ['in', 'Stuff-Verkäufe / Ebay'], ['in', 'Rückzahlungen'], ['in', 'Vermietung'],
    ['in', 'Geldgeschenke, sonstiges, Urlaubsgeld, Bonus'],
    ['out', 'Warmmiete'], ['out', 'Kredit + Hausgeld'], ['out', 'Monatliche Zahlungen Haus'], ['out', 'Haus (Sonderzahlungen etc)'], ['out', 'Allgemein'],
    ['out', 'Versicherungen'], ['out', 'Internet'], ['out', 'Handyvertrag/Prepaid'], ['out', 'Lebensmittel (Supermarkteinkäufe)'], ['out', 'Außer Haus essen / bestellen'],
    ['out', 'Partys, Kneipe, Ausgehen'], ['out', 'Auto (Benzinkosten, Vers. Etc.)'], ['out', 'Gesundheit und Medikamente'], ['out', 'Kleidung'],
    ['out', 'Werkzeuge und Haushaltsgeräte'], ['out', 'Sport'], ['out', 'Spotify, Netflix und Co.'], ['out', 'Geburtstags- und Weihnachtsgeschenke'], ['out', 'Friseur'],
    ['out', 'Urlaub / Reisen (Bus- Zug-, Flugtickets)'], ['out', 'Nahrungsergänzungsmittel'], ['out', 'Andere Ausgaben'], ['out', 'Spaß'], ['out', 'Futter und Tierbedarf'],
    ['out', 'Spenden'], ['out', 'Bauen und Renovieren'],
    ['biz', 'Equipment'], ['biz', 'Leasing'], ['biz', 'Putzkraft'], ['biz', 'Software (Adobe / frame.io / etc.)'], ['biz', 'Autokosten Geschäftlich'],
    ['biz', 'Fahrtkosten (Bahn / Auto / Benzin)'], ['biz', 'Unterkunft / Hotel'], ['biz', 'Geschäftsessen'], ['biz', 'Rechtliches'], ['biz', 'Sonstiges'], ['biz', 'Bücher'], ['biz', 'Marketing'],
    ['biz', 'Weiterbildung / Seminare'], ['biz', 'Mitarbeiter / Gehälter'], ['biz', 'Bankgebühren'], ['biz', 'Steuerberater'], ['biz', 'Steuer'],
    ['prop', 'Immobilie (Kauf & Umbau)'],
    ['save', 'Sparen & Anlegen'],
    ['skip', 'Umbuchung (zählt nicht)'],
  ].map(([g, name]) => ({ g, name }));
  const GROUPS = [['in', 'Einnahmen'], ['out', 'Ausgaben privat'], ['biz', 'Ausgaben geschäftlich'], ['prop', 'Immobilie (über Kredit)'], ['save', 'Sparen & Anlegen'], ['skip', 'Zählt nicht']];
  const catGroup = name => (CATS.find(c => c.name === name) || {}).g;

  // Grundregeln für Bank-CSV ohne Kategorie; eigene Regeln (aus „Immer so“) haben Vorrang.
  const BASE_RULES = [
    [/\b(aral|shell|esso|jet tank|totalenergies|agip|omv|tankstelle|avia)\b/, 'Auto (Benzinkosten, Vers. Etc.)'],
    [/\b(rewe|edeka|lidl|aldi|netto|kaufland|penny|norma|alnatura|tegut|globus|picnic|flink|getir)\b/, 'Lebensmittel (Supermarkteinkäufe)'],
    [/\b(lieferando|wolt|uber eats|mcdonald|burger king|restaurant|pizzeria|bäckerei|starbucks)\b/, 'Außer Haus essen / bestellen'],
    [/\b(spotify|netflix|disney|audible|dazn)\b/, 'Spotify, Netflix und Co.'],
    [/\b(vodafone)\b/, 'Internet'], // wie in Finanzguru: Wohnen / Internet & Telefon
    [/\b(congstar|telekom)\b/, 'Handyvertrag/Prepaid'],
    [/\b(versicherung)\b/, 'Versicherungen'],
    [/\b(rossmann|apotheke|docmorris)\b/, 'Gesundheit und Medikamente'],
    [/\b(obi|bauhaus|hornbach|toom)\b/, 'Bauen und Renovieren'],
    [/\b(friseur|barber)\b/, 'Friseur'],
    // Amex-Umsätze (aus dem CRM): Händlernamen wie auf der Kartenabrechnung
    [/\b(facebk|meta platforms)\b/, 'Marketing'],
    [/\b(webflow|adobe|hostinger|wispr|onepage|digistore24|frame\.io|openai|anthropic|notion)\b/, 'Software (Adobe / frame.io / etc.)'],
    [/\b(deutschebahn|db vertrieb|db fernverkehr)\b/, 'Fahrtkosten (Bahn / Auto / Benzin)'],
  ];

  // Finanzguru: „Hauptkategorie / Unterkategorie“ -> eigene Kategorie. Erst die genaue Unterkategorie, sonst die Hauptkategorie.
  const FG_SUB = {
    'einnahmen / lohn / gehalt': 'Gehalt vom Hauptjob', 'einnahmen / mieteinnahmen': 'Vermietung',
    'essen & trinken / lebensmittel': 'Lebensmittel (Supermarkteinkäufe)', 'essen & trinken / eiweisspulver': 'Nahrungsergänzungsmittel',
    'finanzen / bankgebuehren': 'Bankgebühren', 'finanzen / kredit': 'Kredit + Hausgeld', 'finanzen / spende': 'Spenden', 'finanzen / steuern': 'Steuer',
    'freizeit / urlaub': 'Urlaub / Reisen (Bus- Zug-, Flugtickets)', 'freizeit / sport': 'Sport', 'freizeit / musik & podcasts': 'Spotify, Netflix und Co.',
    'freizeit / serien & filme': 'Spotify, Netflix und Co.', 'freizeit / veranstaltungen': 'Partys, Kneipe, Ausgehen', 'freizeit / kino': 'Partys, Kneipe, Ausgehen',
    'geschaeftlich / equipment': 'Equipment', 'geschaeftlich / fahrtkosten': 'Fahrtkosten (Bahn / Auto / Benzin)', 'geschaeftlich / leasing': 'Leasing',
    'geschaeftlich / marketing': 'Marketing', 'geschaeftlich / mitarbeiter / gehaelter': 'Mitarbeiter / Gehälter', 'geschaeftlich / putzen': 'Putzkraft',
    'geschaeftlich / seminare': 'Weiterbildung / Seminare', 'geschaeftlich / weiterbildung': 'Weiterbildung / Seminare', 'geschaeftlich / software': 'Software (Adobe / frame.io / etc.)',
    'geschaeftlich / steuerberater': 'Steuerberater', 'geschaeftlich / unterkunft / hotel': 'Unterkunft / Hotel', 'geschaeftlich / geschaeftsessen': 'Geschäftsessen',
    'gesundheit / nahrungsergaenzungsmittel': 'Nahrungsergänzungsmittel',
    'lifestyle / bekleidung': 'Kleidung', 'lifestyle / friseur': 'Friseur', 'lifestyle / geschenke': 'Geburtstags- und Weihnachtsgeschenke',
    'lifestyle / mobilfunk': 'Handyvertrag/Prepaid', 'lifestyle / prime-mitgliedschaft': 'Spotify, Netflix und Co.', 'lifestyle / bildung': 'Weiterbildung / Seminare',
    'lifestyle / elektrohandel': 'Werkzeuge und Haushaltsgeräte',
    'mobilitaet / bus & bahn': 'Urlaub / Reisen (Bus- Zug-, Flugtickets)', 'mobilitaet / taxi': 'Urlaub / Reisen (Bus- Zug-, Flugtickets)',
    'sonstiges / bargeld': 'Umbuchung (zählt nicht)', 'sonstiges / kreditkartenabrechnung': 'Umbuchung (zählt nicht)', 'sonstiges / rueckzahlungskonto': 'Umbuchung (zählt nicht)',
    'sonstiges / allgemein': 'Allgemein',
    'versicherungen / kfz-versicherung': 'Auto (Benzinkosten, Vers. Etc.)',
    'wohnen / bauen / renovieren': 'Bauen und Renovieren', 'wohnen / baufinanzierung': 'Kredit + Hausgeld', 'wohnen / miete': 'Warmmiete', 'wohnen / gas': 'Warmmiete',
    'wohnen / strom': 'Warmmiete', 'wohnen / internet & telefon': 'Internet', 'wohnen / haushaltsgeraete': 'Werkzeuge und Haushaltsgeräte', 'wohnen / einrichtung': 'Werkzeuge und Haushaltsgeräte',
    'wohnen / sonstiges wohnen': 'Haus (Sonderzahlungen etc)', 'wohnen / rundfunkgebuehren': 'Allgemein',
  };
  const FG_MAIN = {
    'einnahmen': 'Geldgeschenke, sonstiges, Urlaubsgeld, Bonus', 'essen & trinken': 'Außer Haus essen / bestellen', 'finanzen': 'Andere Ausgaben',
    'freizeit': 'Spaß', 'geschaeftlich': 'Sonstiges', 'gesundheit': 'Gesundheit und Medikamente', 'drogerie': 'Gesundheit und Medikamente',
    'haustiere': 'Futter und Tierbedarf', 'kinder': 'Andere Ausgaben', 'lifestyle': 'Andere Ausgaben', 'mobilitaet': 'Auto (Benzinkosten, Vers. Etc.)',
    'sonstiges': 'Andere Ausgaben', 'sparen': 'Sparen & Anlegen', 'versicherungen': 'Versicherungen', 'wohnen': 'Haus (Sonderzahlungen etc)',
  };

  // „Gehalt vom Hauptjob“ sind wie in der Jahresübersicht die Zahlungseingänge auf dem Geschäftskonto.
  // Dasselbe Etikett auf Privatkonten ist das Geld, das vom Geschäftskonto herüberkommt: zählt nicht doppelt.
  const BUSINESS_ACCOUNT = /geschaeftskonto|geschäftskonto/i;
  // Hauskauf und Umbau laufen über den Kredit und gehören nicht zu den laufenden Ausgaben:
  // Auszahlungen vom Kreditkonto (außer Umbuchungen) und einzelne Bau-/Renovierungsrechnungen ab 5.000 €.
  const LOAN_ACCOUNT = /kreditkonto/i;
  // „Abschluss per …“ auf dem Kreditkonto sind die Zinsen; die stecken schon in der Rate vom Girokonto („Kredit + Hausgeld“)
  const LOAN_CLOSE = /^abschluss per\b/i;
  const BIG_BUILD = -500000;

  // Feste Zuordnungen, die vor der Finanzguru-Kategorie gelten (Finanzguru liegt hier falsch); eigene Regeln haben Vorrang.
  const FIXED_RULES = [
    [/\bopenbank\b/, 'Leasing'], // Leasing-Finanzierung des Geschäftswagens, Finanzguru: „Mobilität / Auto“
  ];
  // Umsatzsteuer: Einnahmen auf dem Geschäftskonto sind brutto. Mit Dauerfristverlängerung wird die Umsatzsteuer eines
  // Monats erst am 10. des übernächsten Monats fällig, am Monatsende sind also der laufende und der Vormonat noch offen.
  const UST_RATE = 0.19;
  const UST_LOOKBACK = 3; // so viele Monate rückwärts auf noch nicht bezahlte USt prüfen

  const userRules = () => S.fmeta.filter(m => m.type === 'rule' && m.match && m.cat);
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const haystack = t => norm(`${t.payee || ''} ${t.text || ''}`);

  /** Kategorie einer Buchung: von Hand gesetzt > eigene Regel > Umbuchung > feste Regel > wie bisher (hist) > Finanzguru-Kategorie > Grundregel */
  // „Wie bisher“: Bankbuchungen ohne Kategorie bekommen die Kategorie, die dieselbe Gegenseite (Name ohne Ziffern,
  // gleiche Richtung Ein-/Ausgang) bei ihren letzten bis zu 6 Buchungen am häufigsten hatte – egal ob von Hand,
  // per Regel oder aus Finanzguru. Der Index wird je enriched()-Aufruf einmal gebaut.
  const payeeKey = t => norm(t.payee || String(t.text || '').split(/\s+/).slice(0, 3).join(' ')).replace(/[^a-zäöüß ]/g, ' ').replace(/\s+/g, ' ').trim();
  const histKey = t => { const k = payeeKey(t); return k ? (t.amount < 0 ? '-' : '+') + k : ''; };
  function history(list) {
    const map = new Map();
    for (const x of list) {
      if (x.kind === 'summary' || x.repay) continue;
      const k = histKey(x), c = k && categorize(x).cat;
      if (c) (map.get(k) || map.set(k, []).get(k)).push({ id: x.id, d: x.date, c });
    }
    return map;
  }
  function learned(hist, t) {
    const prev = (hist.get(histKey(t)) || []).filter(x => x.id !== t.id && x.d <= t.date).sort((a, b) => b.d.localeCompare(a.d)).slice(0, 6);
    if (!prev.length) return null;
    const n = {}; prev.forEach(x => { n[x.c] = (n[x.c] || 0) + 1; });
    return Object.keys(n).sort((a, b) => n[b] - n[a] || prev.findIndex(x => x.c === a) - prev.findIndex(x => x.c === b))[0];
  }
  // Zu prüfen (wie die Zahl bei Finanzguru): Bankabruf-Buchungen der letzten 45 Tage, deren Kategorie nur vorgeschlagen
  // ist (bisher, automatisch) oder fehlt. „Passt“ schreibt die Kategorie fest an die Buchung (dann „von Hand“).
  const CHECK_DAYS = 45;
  const toCheck = list => { const from = new Date(Date.now() - CHECK_DAYS * 864e5).toISOString().slice(0, 10);
    return list.filter(t => String(t.id).startsWith('eb-') && t.date >= from && t.kind !== 'summary' && !['hand', 'regel'].includes(t.how)).sort((a, b) => b.date.localeCompare(a.date)); };

  function categorize(t, hist) {
    if (t.cat) return { cat: t.cat, how: 'hand' };
    const h = haystack(t);
    const r = userRules().find(r => h.includes(norm(r.match)));
    if (r) return { cat: r.cat, how: 'regel' };
    if (t.transfer) return { cat: 'Umbuchung (zählt nicht)', how: 'finanzguru' };
    const fixed = FIXED_RULES.find(([re]) => re.test(h));
    if (fixed) return { cat: fixed[1], how: 'auto' };
    const prev = hist && !t.fgCat && learned(hist, t);
    if (prev) return { cat: prev, how: 'bisher' };
    const fg = norm(t.fgCat);
    if (fg) {
      let cat = FG_SUB[fg] || FG_MAIN[fg.split(' / ')[0]];
      if (cat === 'Gehalt vom Hauptjob' && !BUSINESS_ACCOUNT.test(t.account || '')) cat = 'Umbuchung (zählt nicht)';
      // Abbuchung vom Geschäftskonto, die Finanzguru als Lohn/Gehalt führt (z. B. SAMI Systems), ist eine Geschäftsausgabe
      if (cat === 'Gehalt vom Hauptjob' && t.amount < 0) cat = 'Sonstiges';
      if (LOAN_ACCOUNT.test(t.account || '') && LOAN_CLOSE.test(t.text || '')) cat = 'Umbuchung (zählt nicht)';
      if (t.amount < 0 && cat !== 'Umbuchung (zählt nicht)' && (LOAN_ACCOUNT.test(t.account || '') || (cat === 'Bauen und Renovieren' && t.amount <= BIG_BUILD))) cat = 'Immobilie (Kauf & Umbau)';
      // Gutschriften in einer Ausgaben-Kategorie (Erstattung, Rückgabe) zählen wie in der Jahresübersicht als Rückzahlung
      if (cat && t.amount > 0 && ['out', 'biz'].includes(catGroup(cat))) cat = 'Rückzahlungen';
      if (cat) return { cat, how: 'finanzguru' };
    }
    const b = BASE_RULES.find(([re]) => re.test(h));
    if (b) return { cat: b[1], how: 'auto' };
    return { cat: null, how: '' };
  }

  // ---------- Import ----------
  const toCents = v => {
    if (typeof v === 'number') return Math.round(v * 100);
    let t = String(v || '').replace(/[€\s]|EUR/gi, '');
    if (!t) return null;
    if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  };
  const toISO = v => {
    if (typeof v === 'number' && v > 20000 && v < 80000) { // Excel-Datumszahl
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
      return d.toISOString().slice(0, 10);
    }
    if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    const t = String(v || '').trim();
    let m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/.exec(t);
    if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  };
  function hash(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }

  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/).find(l => l.trim()) || '';
    const delim = [';', ',', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(x => x.trim())) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some(x => String(x).trim())) rows.push(row);
    return rows;
  }

  let xlsxLib = null;
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!xlsxLib) xlsxLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = XLSX_URL; s.crossOrigin = 'anonymous';
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => { xlsxLib = null; reject(new Error('Excel-Dateien lassen sich nur mit Internet einlesen.')); };
      document.head.appendChild(s);
    });
    return xlsxLib;
  }

  // Spalten anhand der Überschriften erkennen (Finanzguru, Banken, PayPal …)
  const COLS = {
    date: /^(buchungstag|buchungs?datum|datum|date|valuta|wertstellung)$/i,
    amount: /^(betrag|betrag \(eur\)|betrag in eur|amount|umsatz|brutto)$/i,
    bal: /^(kontostand|saldo|balance)$/i,
    payee: /^(beguenstigter\/auftraggeber|begünstigter\/auftraggeber|empfänger|empfaenger|zahlungsempfänger|gegenpartei|name|beguenstigter\/zahlungspflichtiger|begünstigter\/zahlungspflichtiger|auftraggeber|händler)$/i,
    text: /^(verwendungszweck|beschreibung|buchungstext|description|zweck)$/i,
    account: /^(name referenzkonto|kontoname|konto|account|bankname)$/i,
    fgMain: /^(analyse-hauptkategorie|hauptkategorie|kategorie|category)$/i,
    fgSub: /^(analyse-unterkategorie|unterkategorie|subcategory)$/i,
    transfer: /^analyse-umbuchung$/i,
    split: /^split-typ$/i,
    id: /^buchungs-id$/i,
    note: /^notiz$/i,
    tags: /^tags$/i,
  };
  function rowsToFinance(rows, source) {
    const hi = rows.findIndex(r => r.some(c => COLS.date.test(String(c).trim())) && r.some(c => COLS.amount.test(String(c).trim())));
    if (hi < 0) throw new Error('In der Datei wurden keine Spalten für Datum und Betrag gefunden.');
    const head = rows[hi].map(c => String(c).trim());
    const col = {};
    for (const [k, re] of Object.entries(COLS)) { const i = head.findIndex(h => re.test(h)); if (i >= 0) col[k] = i; }
    const val = (r, k) => (col[k] === undefined ? '' : r[col[k]]);
    const seen = {};
    const list = [];
    let skipped = 0;
    for (const r of rows.slice(hi + 1)) {
      // Aufgeteilte Buchungen: das Original fällt weg, es zählen Teilbuchung und Restbetrag
      if (/^original$/i.test(String(val(r, 'split')).trim())) { skipped++; continue; }
      const date = toISO(val(r, 'date'));
      const amount = toCents(val(r, 'amount'));
      if (!date || amount === null) continue;
      const t = {
        date, amount,
        payee: String(val(r, 'payee') || '').trim(),
        text: String(val(r, 'text') || '').trim().slice(0, 300),
        account: String(val(r, 'account') || '').trim(),
        fgCat: [val(r, 'fgMain'), val(r, 'fgSub')].map(s => String(s || '').trim()).filter(Boolean).join(' / '),
        src: source,
      };
      if (/^ja$/i.test(String(val(r, 'transfer')).trim())) t.transfer = true;
      const bal = String(val(r, 'bal')).trim() === '' ? null : toCents(val(r, 'bal'));
      if (bal !== null) t.bal = bal;
      const note = String(val(r, 'note') || '').trim(), tags = String(val(r, 'tags') || '').trim();
      if (note) t.note = note;
      if (tags) t.tags = tags;
      const fid = String(val(r, 'id') || '').trim();
      if (fid) t.id = 'fg-' + fid;
      else {
        // Feste ID aus den Inhalten, damit erneutes Einlesen keine Doppelten erzeugt; gleiche Buchungen am selben Tag durchzählen
        const base = `${t.date}|${t.amount}|${norm(t.payee)}|${norm(t.text)}|${norm(t.account)}`;
        seen[base] = (seen[base] || 0) + 1;
        t.id = 'fi-' + hash(base) + (seen[base] > 1 ? '-' + seen[base] : '');
      }
      list.push(t);
    }
    if (!list.length) throw new Error('Die Datei enthält keine lesbaren Buchungen.');
    const dates = list.map(t => t.date).sort();
    // Schon vorhandene Buchungen bekommen beim erneuten Einlesen den Kontostand nachgetragen, sonst bleiben sie unverändert
    const have = new Map(S.finance.map(f => [f.id, f]));
    const withBal = list.filter(t => t.bal != null && have.has(t.id) && have.get(t.id).bal == null).map(t => ({ ...have.get(t.id), bal: t.bal }));
    if (withBal.length) S.saveFinance(withBal, true);
    return { added: S.saveFinance(list, false), total: list.length, skipped, from: dates[0], to: dates[dates.length - 1] };
  }
  async function importFile(file) {
    if (/\.xlsx?$/i.test(file.name)) {
      const X = await loadXLSX();
      const wb = X.read(await file.arrayBuffer(), { type: 'array' });
      const rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      return rowsToFinance(rows, file.name);
    }
    return rowsToFinance(parseCSV(await file.text()), file.name);
  }

  // ---------- Diagramm: je Monat drei Balken (Einnahmen, Ausgaben privat, Ausgaben geschäftlich) ----------
  const SERIES = [['in', 'Einnahmen', 'fin-c-in'], ['out', 'Ausgaben privat', 'fin-c-out'], ['biz', 'Ausgaben geschäftlich', 'fin-c-biz']];
  function chart(rows) {
    const v = MONTHS.map(() => ({ in: 0, out: 0, biz: 0 }));
    for (const t of rows) if (t.g in v[0]) v[+t.date.slice(5, 7) - 1][t.g] += t.g === 'in' ? t.amount : -t.amount;
    const max = Math.max(1, ...v.flatMap(m => [m.in, m.out, m.biz]));
    // runde Skala: 1, 2 oder 5 × Zehnerpotenz
    const step = (() => { const raw = max / 4; const p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(f => f * p).find(s => s >= raw); })();
    const top = Math.ceil(max / step) * step;
    const W = 760, H = 250, L = 48, B = 26, T = 10, plotH = H - B - T, gw = (W - L) / 12, bw = Math.min(16, (gw - 10) / 3);
    const y = c => T + plotH - (c / top) * plotH;
    const k = c => { const e = c / 100; return e >= 1000 ? `${(e / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })}k` : Math.round(e).toLocaleString('de-DE'); };
    let svg = '';
    for (let s = 0; s <= top; s += step) svg += `<line x1="${L}" x2="${W}" y1="${y(s)}" y2="${y(s)}" class="fin-grid"/><text x="${L - 6}" y="${y(s) + 4}" text-anchor="end" class="fin-ax">${k(s)}</text>`;
    v.forEach((m, i) => {
      const x0 = L + i * gw + (gw - bw * 3 - 4) / 2;
      const sel = ui.month === null || ui.month === i;
      svg += `<g class="fin-mon${sel ? '' : ' dim'}" data-fin="month" data-m="${i}"><rect x="${L + i * gw}" y="${T}" width="${gw}" height="${plotH}" class="fin-hit"/>`;
      SERIES.forEach(([g, label, cls], j) => {
        const val = Math.max(0, m[g]);
        svg += `<rect x="${x0 + j * (bw + 2)}" y="${y(val)}" width="${bw}" height="${Math.max(0, T + plotH - y(val))}" rx="3" class="${cls}"><title>${MONTHS_LONG[i]}: ${label} ${eur0(m[g])}</title></rect>`;
      });
      svg += `<text x="${L + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" class="fin-ax">${MONTHS[i]}</text></g>`;
    });
    return `<div class="fin-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Einnahmen und Ausgaben je Monat">${svg}</svg>
      <div class="fin-legend">${SERIES.map(([, label, cls]) => `<span><i class="${cls}"></i>${label}</span>`).join('')}</div></div>`;
  }

  // ---------- Vermögen ----------
  // Konten: letzter Kontostand je Konto aus den Buchungen (Finanzguru-Spalte „Kontostand“). Je Konto lassen sich ein
  // eigener Name und „nicht mitzählen“ festlegen: fmeta {type: 'acct', account, label, hidden}.
  // Sachwerte und Schulden ohne eigenes Konto (Haus, Wohnung, Autos, Depot, Kredite): von Hand gepflegt in fmeta
  // als {type: 'asset', name, date, amount}; es gilt je Name der letzte Wert bis zum Stichtag, negativ = Schuld.
  // Reihenfolge der Zeilen: fmeta 'wealth-order' mit Schlüsseln 'k:<Konto>' und 'a:<Name>'.
  const LOAN_ACC = /kreditkonto|darlehen/i;
  const TAX_ACC = /tagesgeld|steuer/i;
  const assetEntries = () => S.fmeta.filter(m => m.type === 'asset' && m.name && m.date);
  const acctMeta = () => { const m = {}; S.fmeta.filter(x => x.type === 'acct' && x.account).forEach(x => { m[x.account] = x; }); return m; };
  const acctLabel = (acc, meta) => (meta[acc] && meta[acc].label) || acc;
  const orderMeta = () => S.fmeta.find(x => x.id === 'wealth-order');
  const sortByOrder = keys => { const o = (orderMeta() || {}).order || []; const at = k => { const i = o.indexOf(k); return i < 0 ? 1e9 : i; }; return [...keys].sort((a, b) => at(a) - at(b)); };
  const monthEnd = (y, m) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // Auf- und zugeklappte Gruppen der Vermögenstabelle merkt sich nur dieses Gerät
  const loadFold = () => { try { return JSON.parse(localStorage.getItem('fin-wealth-open')) || {}; } catch { return {}; } };
  const saveFold = v => { try { localStorage.setItem('fin-wealth-open', JSON.stringify(v)); } catch { /* egal */ } };
  let groupKeys = { k: [], w: [] }; // zuletzt angezeigte Reihenfolge, fürs Verschieben

  function balanceIndex(tx) {
    const byAcc = {};
    for (const t of tx) if (t.bal != null && t.account) (byAcc[t.account] = byAcc[t.account] || []).push(t);
    for (const list of Object.values(byAcc)) list.sort((a, b) => a.date.localeCompare(b.date));
    return byAcc;
  }
  /** Kontostände je Konto zum Stichtag. Bei mehreren Buchungen am letzten Tag zählt die, auf die keine andere aufbaut. */
  function balancesAt(index, iso) {
    const out = {};
    for (const [acc, list] of Object.entries(index)) {
      let hi = -1;
      for (let i = 0; i < list.length && list[i].date <= iso; i++) hi = i;
      if (hi < 0) continue;
      const day = list.filter(t => t.date === list[hi].date);
      const before = new Set(day.map(t => t.bal - t.amount));
      const end = day.find(t => !before.has(t.bal)) || day[day.length - 1];
      out[acc] = { bal: end.bal, date: end.date };
    }
    // Kontostand von Hand (z. B. Amex ohne Bankabruf): fmeta {type: 'mbal', account, date, bal}; gilt, bis eine neuere Buchung kommt
    const manual = {};
    ((S && S.fmeta) || []).filter(m => m.type === 'mbal' && m.account && m.date && m.date <= iso).forEach(m => {
      const o = manual[m.account];
      if (!o || m.date > o.date || (m.date === o.date && (m.updatedAt || 0) > (o.updatedAt || 0))) manual[m.account] = m;
    });
    for (const [acc, m] of Object.entries(manual)) if (!out[acc] || m.date >= out[acc].date) out[acc] = { bal: m.bal, date: m.date, manual: true };
    return out;
  }
  function assetsAt(iso) {
    const latest = {};
    for (const a of assetEntries()) {
      if (a.date > iso) continue;
      const o = latest[a.name];
      if (!o || a.date > o.date || (a.date === o.date && (a.updatedAt || 0) > (o.updatedAt || 0))) latest[a.name] = a;
    }
    // Stichtag in der Zukunft (z. B. „letzter Stand“): Kredit nur bis heute weiterrechnen
    for (const l of loanEntries()) { const r = loanAt(l, iso > todayISO() ? todayISO() : iso); if (r) latest[l.name] = { name: l.name, date: r.date, amount: -r.bal, loan: l }; }
    // Wert 0 = verkauft oder abbezahlt: ab da steht der Posten nirgends mehr (frühere Monate behalten ihren Wert)
    for (const [n, a] of Object.entries(latest)) if (!a.amount) delete latest[n];
    const dep = depositsAt(iso);
    if (dep) latest[DEPOSIT_ROW] = { name: DEPOSIT_ROW, date: iso, amount: -dep, deposit: true };
    return latest;
  }
  // Mietkautionen liegen auf dem eigenen (Spar-)Konto, gehören aber den Mietern: Kaution aus der Vermietungs-App
  // (fmeta rten.deposit) zählt ab Eingang (depositDate, sonst Mietbeginn) bis zur Rückzahlung (depositBack.date) als Schuld.
  const DEPOSIT_ROW = 'Mietkautionen (Geld der Mieter)';
  function depositsAt(iso) {
    return S.fmeta.filter(m => m.type === 'rten' && m.deposit > 0).reduce((sum, t) => {
      const from = t.depositDate || t.start || '0000';
      const back = t.depositBack && t.depositBack.date;
      return from <= iso && !(back && back <= iso) ? sum + t.deposit : sum;
    }, 0);
  }
  // Kredite mit Tilgungsplan (ohne Bankabruf, z. B. Wohnungskredit HVB): fmeta {type: 'loan', name, start (Datum der
  // Restschuld), principal (Cent, Restschuld positiv), rate (% p. a.), payment (Cent je Monat), day (Abbuchungstag)}.
  // Ab start kommen an jedem Abbuchungstag die Monatszinsen dazu und die Rate geht ab; der Stand erscheint wie ein
  // Sachwert (negativ). Vor start gelten die bisherigen Einträge von Hand. Sondertilgung: neue Restschuld eintragen.
  // Komplett abgelöst (z. B. Auto verkauft): paidOff (Datum), ab da Restschuld 0 und der Kredit verschwindet aus allen Listen.
  const loanEntries = () => S.fmeta.filter(m => m.type === 'loan' && m.name && m.start);
  function loanAt(l, iso, until) {
    if (l.paidOff && iso >= l.paidOff) return { bal: 0, date: l.paidOff, paid: true };
    if (iso < l.start) return null;
    const day = l.day || +l.start.slice(8, 10);
    let bal = l.principal || 0, date = l.start, y = +l.start.slice(0, 4), m = +l.start.slice(5, 7) - 1;
    for (let i = 0; i < 720 && bal > 0; i++, m++) {
      if (m > 11) { m = 0; y++; }
      const d = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())).padStart(2, '0')}`;
      if (d <= l.start) continue;
      if (d > iso) break;
      bal = Math.max(0, bal + Math.round(bal * (l.rate || 0) / 1200) - (l.payment || 0));
      date = d;
    }
    return { bal, date };
  }
  // Monat, in dem der Kredit bei gleicher Rate abbezahlt ist (null, wenn die Rate die Zinsen nicht deckt)
  function loanEnd(l) {
    if (Math.round((l.principal || 0) * (l.rate || 0) / 1200) >= (l.payment || 0)) return null;
    const r = loanAt(l, '2099-12-31');
    return r && r.bal === 0 ? r.date : null;
  }
  function worthAt(index, iso, meta) {
    const acc = balancesAt(index, iso);
    for (const name of Object.keys(acc)) if (meta[name] && meta[name].hidden) delete acc[name];
    // Kreditkonto mit eigenem Tilgungsplan (gleicher Name): ab Planbeginn zählt der Plan, nicht das Konto (sonst doppelt)
    const iPlan = iso > todayISO() ? todayISO() : iso;
    for (const l of loanEntries()) if (iPlan >= l.start) for (const name of Object.keys(acc)) if (name === l.name || acctLabel(name, meta) === l.name) delete acc[name];
    const assets = assetsAt(iso);
    let liquid = 0, tax = 0, loans = 0, goods = 0, debts = 0;
    for (const [name, a] of Object.entries(acc)) {
      if (LOAN_ACC.test(name)) loans += a.bal;
      else { liquid += a.bal; if (TAX_ACC.test(name)) tax += a.bal; }
    }
    for (const a of Object.values(assets)) { if (a.amount >= 0) goods += a.amount; else debts += a.amount; }
    const deposits = assets[DEPOSIT_ROW] ? -assets[DEPOSIT_ROW].amount : 0;
    return { acc, assets, liquid, tax, deposits, goods, debts: debts + loans, total: liquid + goods + debts + loans };
  }
  // Beträge wie „650.000“, „-96.000,50“ oder „38000“
  const parseEuro = v => {
    let t = String(v || '').replace(/[€\s]|EUR/gi, '');
    if (!t) return null;
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  };

  function wealthView(tx) {
    const index = balanceIndex(tx);
    const meta = acctMeta();
    if (!Object.keys(index).length && !assetEntries().length) {
      return `<h2 class="ct-h">Vermögen</h2><section class="set"><p class="hint">Für das Vermögen braucht es Kontostände: den Finanzguru-Export noch einmal über „Datei einlesen“ laden (die Spalte „Kontostand“ wird jetzt mit übernommen). Haus, Wohnung, Autos, Depot und Kredite ohne eigenes Konto trägst du unten von Hand ein.</p></section>${assetForm(index, meta)}`;
    }
    const y = +ui.year;
    const today = todayISO();
    const stich = ui.month !== null ? monthEnd(y, ui.month) : (String(y) === today.slice(0, 4) ? today : monthEnd(y, 11));
    const stichShown = stich > today ? today : stich;
    const w = worthAt(index, stichShown, meta);
    // Monatsenden des Jahres bis heute, wie die Numbers-Übersicht
    const months = MONTHS.map((_, i) => monthEnd(y, i)).map(d => (d > today ? (d.slice(0, 7) === today.slice(0, 7) ? today : null) : d));
    const cols = months.map(d => (d ? worthAt(index, d, meta) : null));
    const prev = worthAt(index, monthEnd(y - 1, 11), meta);
    const accNames = [...new Set(cols.filter(Boolean).flatMap(c => Object.keys(c.acc)))].filter(n => cols.some(c => c && c.acc[n] && c.acc[n].bal));
    const assetNames = [...new Set(cols.filter(Boolean).flatMap(c => Object.keys(c.assets)))].filter(n => cols.some(c => c && c.assets[n] && c.assets[n].amount));
    const kKeys = sortByOrder(accNames.filter(n => !LOAN_ACC.test(n)).sort((a, b) => acctLabel(a, meta).localeCompare(acctLabel(b, meta))).map(n => 'k:' + n));
    const wKeys = sortByOrder([...assetNames.map(n => 'a:' + n), ...accNames.filter(n => LOAN_ACC.test(n)).map(n => 'k:' + n)]);
    const fold = loadFold();
    const cell = (v, i) => `<td class="${ui.month === i ? 'sel' : ''}">${v ? eur0(v) : ''}</td>`;
    const row = (label, vals, cls, title) => `<tr class="${cls || ''}"><th${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</th>${vals.map(cell).join('')}</tr>`;
    const stale = name => { const a = w.acc[name]; return a && a.date < stichShown.slice(0, 8) + '01' ? `Letzter Kontostand ${new Date(a.date).toLocaleDateString('de-DE')}` : ''; };
    const valOf = (c, key) => { if (!c) return 0; const n = key.slice(2); return key[0] === 'k' ? (c.acc[n] ? c.acc[n].bal : 0) : (c.assets[n] ? c.assets[n].amount : 0); };
    const keyRow = key => row(key[0] === 'k' ? acctLabel(key.slice(2), meta) : key.slice(2), cols.map(c => valOf(c, key)), '', key[0] === 'k' ? [key.slice(2) !== acctLabel(key.slice(2), meta) ? key.slice(2) : '', stale(key.slice(2))].filter(Boolean).join(' · ') : '');
    const head = (g, label, n) => `<tr class="grp fin-fold${fold[g] ? ' open' : ''}" data-fin="fold" data-g="${g}"><th colspan="13">${ms('expand_more')}${label} <small>${n} ${fold[g] ? '' : '· zum Aufklappen tippen'}</small></th></tr>`;
    const totals = cols.map(c => (c ? c.total : 0));
    const diffs = cols.map((c, i) => (c ? c.total - (i === 0 ? prev.total : (cols[i - 1] || prev).total) : 0));
    const table = [
      head('k', 'Konten', kKeys.length),
      ...(fold.k ? kKeys.map(keyRow) : []),
      row('Konten gesamt', cols.map(c => (c ? c.liquid : 0)), 'tot'),
      wKeys.length ? head('w', 'Sachwerte und Schulden', wKeys.length) : '',
      ...(fold.w ? wKeys.map(keyRow) : []),
      wKeys.length ? row('Sachwerte und Schulden gesamt', cols.map(c => (c ? c.total - c.liquid : 0)), 'tot') : '',
      row('Netto-Vermögen', totals, 'tot'),
      `<tr class="tot"><th>Veränderung zum Vormonat</th>${diffs.map((v, i) => `<td class="${ui.month === i ? 'sel' : ''} ${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${cols[i] && v ? (v > 0 ? '+' : '') + eur0(v) : ''}</td>`).join('')}</tr>`,
    ].join('');
    return `<h2 class="ct-h">Vermögen · Stand ${new Date(stichShown).toLocaleDateString('de-DE')}</h2>
      <section class="fin-kpis">
        <div><span>Konten</span><b>${eur0(w.liquid)}</b><small>davon Steuerkonto ${eur0(w.tax)}</small></div>
        <div><span>Frei verfügbar</span><b>${eur0(w.liquid - w.tax - w.deposits)}</b><small>Konten ohne Steuerkonto${w.deposits ? ' und Mietkautionen' : ''}</small></div>
        <div><span>Sachwerte</span><b>${eur0(w.goods)}</b><small>Immobilien, Autos, Depot</small></div>
        <div><span>Schulden</span><b class="bad">${eur0(w.debts)}</b><small>Kredite und Finanzierungen${w.deposits ? `, Mietkautionen ${eur0(w.deposits)}` : ''}</small></div>
        <div><span>Netto-Vermögen</span><b class="${w.total >= 0 ? 'ok' : 'bad'}">${eur0(w.total)}</b><small>${prev.total ? `seit Jahresbeginn ${w.total - prev.total >= 0 ? '+' : ''}${eur0(w.total - prev.total)}` : ''}</small></div>
      </section>
      <div class="ct-table fin-table"><table><thead><tr><th></th>${MONTHS.map((m, i) => `<th class="${ui.month === i ? 'sel' : ''}">${m}</th>`).join('')}</tr></thead><tbody>${table}</tbody></table></div>
      ${assetForm(index, meta)}`;
  }

  // ---------- Vorschau ----------
  // Kontostand in den nächsten Monaten: Konten heute (wie „Konten gesamt“ im Vermögen) + Ø je Monat aus den letzten
  // vollen Monaten mit Daten (Einnahmen, Ausgaben privat und geschäftlich, wahlweise Sparen) + eigene geplante Posten.
  // Immobilie (über Kredit) und Umbuchungen zählen nicht. Geplante Posten: fmeta {type: 'plan', name, amount, date, every}.
  const EVERY = { once: ['einmalig', 0], month: ['monatlich', 1], quarter: ['vierteljährlich', 3], year: ['jährlich', 12] };
  const planEntries = () => S.fmeta.filter(m => m.type === 'plan' && m.name && m.date);
  const FC_DEFAULT = { h: 6, b: 6, save: true, mode: 'list', tax: 30 };
  const loadFc = () => { try { return { ...FC_DEFAULT, ...JSON.parse(localStorage.getItem('fin-forecast')) }; } catch { return { ...FC_DEFAULT }; } };
  const saveFc = v => { try { localStorage.setItem('fin-forecast', JSON.stringify(v)); } catch { /* egal */ } };
  const addMonthsKey = (key, n) => { const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const monthLabel = key => `${MONTHS[+key.slice(5, 7) - 1]} ${key.slice(2, 4)}`;

  /** Termine eines geplanten Postens im Monat `key` (nur ab heute) */
  function planHits(p, key, today) {
    const every = EVERY[p.every] ? EVERY[p.every][1] : 0;
    const start = p.date.slice(0, 7);
    if (key < start) return 0;
    const diff = (+key.slice(0, 4) - +start.slice(0, 4)) * 12 + (+key.slice(5, 7) - +start.slice(5, 7));
    if (every === 0 ? diff !== 0 : diff % every !== 0) return 0;
    const day = `${key}-${p.date.slice(8, 10)}`;
    return day >= today ? 1 : 0;
  }

  // Standard-Ausgaben: fmeta {type: 'budget', name, amount (Cent, positiv), g: out|biz|save, every: month|quarter|year, date}.
  // Vierteljährliche und jährliche Posten fallen im Monat ihres Datums an (und dann alle 3 bzw. 12 Monate).
  // g 'in' = feste Einnahme ohne Rechnung (z. B. Mieteinnahmen), mindert, was du verdienen musst
  const BUDGET_G = [['out', 'privat'], ['biz', 'geschäftlich'], ['save', 'Sparen & Anlegen'], ['in', 'feste Einnahmen (z. B. Miete)']];
  const REVENUE_CAT = 'Gehalt vom Hauptjob'; // Umsatz aus dem eigenen Geschäft
  const budgetEntries = () => S.fmeta.filter(m => m.type === 'budget' && m.name);
  const perMonth = b => b.amount / ((EVERY[b.every] || EVERY.month)[1] || 1);

  // ---------- Steuern ----------
  // Einkommensteuer nach Tarif 2026 (§ 32a EStG), Soli, Kirchensteuer (Bayern 8 %) und Gewerbesteuer mit Anrechnung (§ 35 EStG).
  // Einzelunternehmer: zu versteuerndes Einkommen = Gewinn + Mieteinkünfte − Abzüge (Vorsorge usw.), Gewerbeertrag = Gewinn.
  // Mieteinkünfte: eigener Wert, sonst die festen Einnahmen der Liste × 12 (bzw. „Vermietung“ der letzten 12 Monate).
  // Einstellungen synchronisiert in fmeta {id: 'tax-settings'}; Beträge in Cent pro Jahr.
  // Standard: ledig, ohne Kirchensteuer, Hebesatz Mering 360 % (wie im CRM), private Krankenversicherung 299,16 € im Monat.
  const TAX_DEFAULT = { auto: true, splitting: false, hebesatz: 360, kirche: false, mietgewinn: null, abzuege: 29916 * 12 };
  const taxSettings = () => ({ ...TAX_DEFAULT, ...(S.fmeta.find(m => m.id === 'tax-settings') || {}) });
  function estTarif(x) { // Euro, ganzzahlig abgerundet
    x = Math.floor(Math.max(0, x));
    if (x <= 12348) return 0;
    if (x <= 17799) { const y = (x - 12348) / 10000; return Math.floor((914.51 * y + 1400) * y); }
    if (x <= 69878) { const z = (x - 17799) / 10000; return Math.floor((173.10 * z + 2397) * z + 1034.87); }
    if (x <= 277825) return Math.floor(0.42 * x - 11135.63);
    return Math.floor(0.45 * x - 19470.38);
  }
  /** Steuern für einen Jahresgewinn (Cent) */
  function taxesFor(profitYear, ts) {
    const profit = Math.max(0, profitYear / 100);
    const zve = Math.max(0, profit + (ts.mietgewinn || 0) / 100 - (ts.abzuege || 0) / 100);
    const est0 = ts.splitting ? 2 * estTarif(zve / 2) : estTarif(zve);
    const ertrag = Math.max(0, Math.floor(profit / 100) * 100 - 24500);
    const mess = ertrag * 0.035;
    const gewst = mess * (ts.hebesatz || 0) / 100;
    const anr = Math.min(4 * mess, gewst, est0);
    const est = est0 - anr;
    const frei = ts.splitting ? 40700 : 20350; // Soli-Freigrenze 2026
    const soli = est <= frei ? 0 : Math.min(est * 0.055, (est - frei) * 0.119);
    const kist = ts.kirche ? est0 * 0.08 : 0;
    const total = est + soli + kist + gewst;
    return { profit: profit * 100, zve: zve * 100, est: est * 100, soli: soli * 100, kist: kist * 100, gewst: gewst * 100, anr: anr * 100, total: total * 100, rate: zve > 0 ? total / zve : 0 };
  }
  /** Gewinn der letzten 12 vollen Monate: Umsatz ohne USt − geschäftliche Ausgaben (ohne Steuerzahlungen) */
  function profitLast12(counted) {
    const cur = todayISO().slice(0, 7);
    const months = [...new Set(counted.map(t => t.date.slice(0, 7)))].filter(k => k < cur).sort().reverse().slice(0, 12);
    const inM = t => months.includes(t.date.slice(0, 7));
    const revenue = counted.filter(t => inM(t) && t.cat === REVENUE_CAT).reduce((s, t) => s + t.amount, 0) / (1 + UST_RATE);
    const costs = -counted.filter(t => inM(t) && t.g === 'biz' && t.cat !== 'Steuer').reduce((s, t) => s + t.amount, 0);
    const scale = months.length ? 12 / months.length : 0; // weniger als 12 Monate: hochgerechnet
    const rent = counted.filter(t => inM(t) && t.cat === 'Vermietung').reduce((s, t) => s + t.amount, 0) * scale;
    return { months, revenue: revenue * scale, costs: costs * scale, profit: (revenue - costs) * scale, rent };
  }
  /** Steuern auf den Gewinn der letzten 12 Monate; rate: Ø-Satz nach Tarif oder pauschal, je nach Einstellung */
  function profitTax(counted) {
    const ts0 = taxSettings(), p12 = profitLast12(counted), rmV = rentalMonth();
    const ts = { ...ts0, mietgewinn: ts0.mietgewinn == null ? (rmV ? rmV.vv * 12 : p12.rent) : ts0.mietgewinn };
    const t12 = taxesFor(p12.profit, ts);
    return { ts, p12, t12, rate: ts.auto ? (p12.profit > 0 ? t12.total / p12.profit : 0) : loadFc().tax / 100 };
  }
  /** Monatsblatt: Steuer auf den noch offenen Gewinn (base: Rechnungen − offene Geschäftsausgaben) und die Miete. Nach Tarif wird die Jahressteuer aufgeteilt (Steuer ohne Miete → Geschäft, Mehrsteuer durch die Miete → Vermietung), damit nichts doppelt zählt. */
  function sheetTax(counted, base) {
    const { ts, p12, t12 } = profitTax(counted);
    const rm = rentalMonth();
    const t0 = ts.auto ? taxesFor(p12.profit, { ...ts, mietgewinn: 0 }) : null;
    const rate = t0 ? (p12.profit > 0 ? t0.total / p12.profit : 0) : mpSettings().rate / 100;
    const rentRate = !rm ? 0 : t0 ? (ts.mietgewinn ? (t12.total - t0.total) / ts.mietgewinn : 0) : rm.rate / 100;
    const pct = v => (v * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    return { taxBase: Math.max(0, base), taxRes: Math.round(Math.max(0, base) * rate), taxLabel: `${t0 ? 'Tarif ≈ ' : ''}${pct(rate)} %`, vv: rm ? rm.vv : 0, rentTax: rm ? Math.round(rm.vv * rentRate) : 0, rentLabel: `${pct(rentRate)} %` };
  }

  /** Was im Monat nötig ist, damit die Standard-Ausgaben gedeckt sind (Steuern nur auf den Gewinn) */
  function needed(budgets, taxRate, withSave, ts) {
    const sum = g => budgets.filter(b => b.g === g).reduce((s, b) => s + perMonth(b), 0);
    const inc = sum('in');
    const priv = Math.max(0, sum('out') + (withSave ? sum('save') : 0) - inc), biz = sum('biz');
    let profit, taxes = null;
    if (ts && ts.auto) {
      // Gewinn P je Monat, bei dem nach allen Steuern genug übrig bleibt: P − Steuern(12 P) / 12 = privat
      let lo = 0, hi = priv * 4 + 1e7;
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (mid - taxesFor(mid * 12, ts).total / 12 < priv) lo = mid; else hi = mid; }
      profit = hi;
      taxes = taxesFor(profit * 12, ts);
    } else profit = priv / (1 - taxRate); // fester Satz
    const netto = profit + biz;
    return { priv, biz, inc, out: sum('out'), save: withSave ? sum('save') : 0, total: sum('out') + biz + (withSave ? sum('save') : 0), profit, tax: profit - priv, taxes, netto, brutto: netto * (1 + UST_RATE) };
  }

  /** „Warmmiete 1.250“, „Adobe 65 geschäftlich“, „KFZ-Versicherung 480 jährlich“, „Depot 500 sparen“ */
  function parseBudgetLines(text) {
    const out = [];
    for (const raw of String(text || '').split(/\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const nums = line.match(/-?\d[\d.]*(,\d+)?/g);
      if (!nums) continue;
      const amount = parseEuro(nums[nums.length - 1]);
      if (!amount) continue;
      const low = line.toLowerCase();
      // Minus = Einnahme (z. B. „Miete Mering -1.830“)
      const g = amount < 0 || /einnahme/.test(low) ? 'in' : /geschäft|geschaeft|business|firma/.test(low) ? 'biz' : /spar|depot|anlegen|etf|rücklage|ruecklage/.test(low) ? 'save' : 'out';
      const every = /viertel|quartal/.test(low) ? 'quarter' : /jähr|jaehr|jahr/.test(low) ? 'year' : 'month';
      const name = line.replace(nums[nums.length - 1], ' ')
        .replace(/\b(geschäftlich|geschaeftlich|business|firma|privat|sparen|einnahme|monatlich|vierteljährlich|quartalsweise|jährlich|jaehrlich|pro monat|im monat|im jahr|pro jahr)\b/gi, ' ')
        .replace(/€|(^|\s)eur\b/gi, ' ').replace(/[;:|\t]+/g, ' ').replace(/\s+[-–]\s*$/, '').replace(/\s+/g, ' ').trim();
      if (name) out.push({ name, amount: Math.abs(amount), g, every });
    }
    return out;
  }

  function forecast(counted, index, meta, fc) {
    const today = todayISO();
    const cur = today.slice(0, 7);
    const w = worthAt(index, '9999-12-31', meta); // letzter Stand, auch bei Buchungen mit späterem Datum
    const stand = Object.values(w.acc).map(a => a.date).sort()[0] || null;
    // Grundlage: die letzten fc.b vollen Monate mit Daten vor dem laufenden Monat
    const basis = [...new Set(counted.map(t => t.date.slice(0, 7)))].filter(k => k < cur).sort().reverse().slice(0, fc.b).sort();
    const n = Math.max(1, basis.length);
    const avg = { in: 0, out: 0, biz: 0, save: 0 };
    const byCat = {};
    for (const t of counted) {
      if (!basis.includes(t.date.slice(0, 7)) || !(t.g in avg)) continue;
      avg[t.g] += t.amount / n;
      byCat[t.cat] = (byCat[t.cat] || 0) + t.amount / n;
    }
    if (!fc.save) avg.save = 0;
    const budgets = budgetEntries();
    const useList = fc.mode !== 'avg' && budgets.length > 0;
    const ust = Math.max(0, (byCat['Gehalt vom Hauptjob'] || 0) * UST_RATE / (1 + UST_RATE));
    // laufender Monat nur noch anteilig (Rest des Monats)
    const dim = new Date(+cur.slice(0, 4), +cur.slice(5, 7), 0).getDate();
    const rest = (dim - +today.slice(8, 10)) / dim;
    const plans = planEntries();
    let bal = w.liquid;
    const rows = [];
    for (let i = 0; i <= fc.h; i++) {
      const key = addMonthsKey(cur, i);
      const f = i === 0 ? rest : 1;
      const items = plans.filter(p => planHits(p, key, today)).map(p => ({ name: p.name, amount: p.amount }));
      const planned = items.reduce((s, p) => s + p.amount, 0);
      let out = (avg.out + avg.biz) * f, save = avg.save * f;
      if (useList) {
        // monatliche Posten anteilig, seltenere im Monat ihres Datums
        const hit = b => (b.every === 'month' || !b.date ? f : planHits(b, key, today));
        // Umsatzsteuer in den Geschäftseinnahmen geht weiter ans Finanzamt, auch wenn sie nicht in der Liste steht
        out = -budgets.filter(b => b.g === 'out' || b.g === 'biz').reduce((s, b) => s + b.amount * hit(b), 0) - ust * f;
        save = fc.save ? -budgets.filter(b => b.g === 'save').reduce((s, b) => s + b.amount * hit(b), 0) : 0;
      }
      // mit Liste: Umsatz aus dem Ø, feste Einnahmen (Miete) aus der Liste statt aus dem Ø
      const inc = useList ? (byCat[REVENUE_CAT] || 0) * f + budgets.filter(b => b.g === 'in').reduce((s, b) => s + b.amount * (b.every === 'month' || !b.date ? f : planHits(b, key, today)), 0) : avg.in * f;
      const r = { key, in: inc, out, save, planned, items };
      bal += r.in + r.out + r.save + planned;
      rows.push({ ...r, end: Math.round(bal) });
    }
    const full = rows.slice(1);
    const net = full.length ? full.reduce((s, r) => s + r.in + r.out + r.save, 0) / full.length : 0;
    return { start: w.liquid, tax: w.tax, stand, basis, avg, net, byCat, rows, useList, budgets, ust, revenue: byCat[REVENUE_CAT] || 0 };
  }

  function forecastChart(f) {
    const vals = [f.start, ...f.rows.map(r => r.end)];
    const labels = ['heute', ...f.rows.map(r => monthLabel(r.key))];
    const lo = Math.min(0, ...vals), hi = Math.max(1, ...vals);
    const step = (() => { const raw = (hi - lo) / 4 || 1; const p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(x => x * p).find(s => s >= raw); })();
    const top = Math.ceil(hi / step) * step, bot = Math.floor(lo / step) * step;
    const W = 760, H = 230, L = 52, B = 26, T = 12, R = 16, plotH = H - B - T;
    const x = i => L + (i * (W - L - R)) / Math.max(1, vals.length - 1);
    const y = c => T + plotH - ((c - bot) / (top - bot)) * plotH;
    const k = c => { const e = c / 100; return Math.abs(e) >= 1000 ? `${(e / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })}k` : Math.round(e).toLocaleString('de-DE'); };
    let svg = '';
    for (let s = bot; s <= top; s += step) svg += `<line x1="${L}" x2="${W - R}" y1="${y(s)}" y2="${y(s)}" class="fin-grid${s === 0 ? ' fin-zero' : ''}"/><text x="${L - 6}" y="${y(s) + 4}" text-anchor="end" class="fin-ax">${k(s)}</text>`;
    svg += `<polyline points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')}" class="fin-fc-line"/>`;
    vals.forEach((v, i) => {
      svg += `<circle cx="${x(i)}" cy="${y(v)}" r="4" class="fin-fc-dot${v < 0 ? ' neg' : ''}"><title>${labels[i]}: ${eur0(v)}</title></circle>`;
      svg += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="fin-ax">${labels[i]}</text>`;
    });
    return `<div class="fin-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Erwarteter Kontostand je Monatsende">${svg}</svg></div>`;
  }

  const useOptions = cur => `<option value=""${cur === '' ? ' selected' : ''}>Abgleich automatisch</option><option value="fix"${cur === 'fix' ? ' selected' : ''}>eine Abbuchung</option><option value="var"${cur === 'var' ? ' selected' : ''}>Verbrauch (Beträge eintragen)</option>
    <optgroup label="Verbrauch aus Kategorie">${CATS.filter(c => c.g === 'out' || c.g === 'biz').map(c => `<option value="${esc(c.name)}"${cur === c.name ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`;

  function forecastView(counted, index, meta) {
    const fc = loadFc();
    if (!Object.keys(index).length) return `<h2 class="ct-h">Vorschau</h2><section class="set"><p class="hint">Für die Vorschau braucht es Kontostände: den Finanzguru-Export über „Datei einlesen“ laden.</p></section>`;
    const f = forecast(counted, index, meta, fc);
    const last = f.rows[f.rows.length - 1];
    const low = f.rows.reduce((m, r) => (r.end < m.end ? r : m), f.rows[0]);
    const old = f.stand && (Date.now() - new Date(f.stand).getTime()) / 86400000 > 7;
    const chips = (k, opts, label) => `<div class="chips"><span class="fin-chip-label">${label}</span>${opts.map(v => `<button class="chip" aria-pressed="${fc[k] === v}" data-fin="fc" data-k="${k}" data-v="${v}">${v} Monate</button>`).join('')}</div>`;
    const sign = v => `${v > 0 ? '+' : ''}${eur0(v)}`;
    const td = v => `<td class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${Math.round(v) ? sign(v) : ''}</td>`;
    const table = `<div class="ct-table fin-table"><table><thead><tr><th></th>${f.rows.map(r => `<th>${monthLabel(r.key)}${r.key === f.rows[0].key ? '<small>Rest</small>' : ''}</th>`).join('')}</tr></thead><tbody>
      <tr><th>Einnahmen</th>${f.rows.map(r => td(r.in)).join('')}</tr>
      <tr><th>Ausgaben (privat + geschäftlich)</th>${f.rows.map(r => td(r.out)).join('')}</tr>
      ${fc.save ? `<tr><th>Sparen & Anlegen</th>${f.rows.map(r => td(r.save)).join('')}</tr>` : ''}
      <tr><th>Geplante Posten</th>${f.rows.map(r => `<td class="${r.planned < 0 ? 'neg' : r.planned > 0 ? 'pos' : ''}"${r.items.length ? ` title="${esc(r.items.map(p => `${p.name}: ${eur0(p.amount)}`).join('\n'))}"` : ''}>${r.planned ? sign(r.planned) : ''}</td>`).join('')}</tr>
      <tr class="tot"><th>Konten am Monatsende</th>${f.rows.map(r => `<td class="${r.end < 0 ? 'neg' : ''}">${eur0(r.end)}</td>`).join('')}</tr>
    </tbody></table></div>`;
    const top = Object.entries(f.byCat).filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).slice(0, 5);
    const plans = planEntries().sort((a, b) => a.date.localeCompare(b.date));
    const p12 = profitLast12(counted);
    const ts0 = taxSettings();
    const listRent = f.budgets.filter(b => b.g === 'in').reduce((s, b) => s + perMonth(b), 0) * 12;
    const rmV = rentalMonth();
    const rentAuto = rmV ? rmV.vv * 12 : listRent || p12.rent; // Überschuss aus der Vermietungs-App, sonst (alt) volle Mieten
    const ts = { ...ts0, mietgewinn: ts0.mietgewinn == null ? rentAuto : ts0.mietgewinn };
    const need = needed(f.budgets, fc.tax / 100, fc.save, ts);
    const t12 = taxesFor(p12.profit, ts);
    const pct = v => `${(v * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
    const taxDetail = t => [`ESt ${eur0(t.est / 12)}`, t.gewst ? `GewSt ${eur0(t.gewst / 12)}` : '', t.soli ? `Soli ${eur0(t.soli / 12)}` : '', t.kist ? `KiSt ${eur0(t.kist / 12)}` : ''].filter(Boolean).join(' · ');
    const gap = f.revenue - need.brutto;
    const modeChips = `<div class="chips"><span class="fin-chip-label">Ausgaben aus</span><button class="chip" aria-pressed="${f.useList}" data-fin="fc-mode" data-v="list">meiner Liste${f.budgets.length ? '' : ' (leer)'}</button><button class="chip" aria-pressed="${!f.useList}" data-fin="fc-mode" data-v="avg">Durchschnitt</button></div>`;
    const earn = f.budgets.length ? `<h2 class="ct-h">Was du im Monat verdienen musst</h2>
      <section class="fin-kpis">
        <div><span>Ausgaben laut Liste</span><b>${eur0(need.total)}</b><small>privat ${eur0(need.out)}${need.save ? ` · Sparen ${eur0(need.save)}` : ''} · geschäftlich ${eur0(need.biz)}${need.inc ? ` · feste Einnahmen −${eur0(need.inc)}` : ''}</small></div>
        <div><span>Steuern</span><b>${eur0(need.tax)}</b><small>${need.taxes ? `${taxDetail(need.taxes)} · Ø ${pct(need.taxes.rate)}` : `<label>Satz <input type="number" min="0" max="60" step="1" value="${fc.tax}" data-fin="fc-tax" class="fin-tax" aria-label="Steuersatz in Prozent"> % auf den Gewinn</label>`}</small></div>
        <div><span>Nötiger Umsatz netto</span><b>${eur0(need.netto)}</b><small>Gewinn ${eur0(need.profit)} + geschäftliche Ausgaben</small></div>
        <div><span>Als Rechnungsbetrag</span><b>${eur0(need.brutto)}</b><small>inkl. ${Math.round(UST_RATE * 100)} % Umsatzsteuer</small></div>
        <div><span>Ø Umsatz zuletzt</span><b class="${gap >= 0 ? 'ok' : 'bad'}">${eur0(f.revenue)}</b><small>${gap >= 0 ? `${eur0(gap)} über dem Nötigen` : `${eur0(-gap)} fehlen im Monat`}</small></div>
      </section>
      <p class="hint">Vierteljährliche und jährliche Posten sind auf den Monat umgerechnet. Feste Einnahmen wie Miete decken einen Teil der privaten Ausgaben, der Rest muss als Gewinn aus dem Geschäft kommen. ${need.taxes ? `Steuern nach Tarif 2026 auf diesen Gewinn${ts.mietgewinn ? ' plus Mieteinkünfte' : ''}${ts.abzuege ? ' minus Abzüge' : ''}, Gewerbesteuer mit Hebesatz ${ts.hebesatz} % und Anrechnung auf die Einkommensteuer.` : 'Die Steuer rechnet mit dem festen Satz auf den Gewinn (Umsatz minus geschäftliche Ausgaben).'} Sparen zählt ${fc.save ? 'mit' : 'nicht mit'}.</p>
      <h2 class="ct-h">Steuern aus deinen Zahlen</h2>
      <section class="fin-kpis">
        <div><span>Gewinn letzte 12 Monate</span><b>${eur0(p12.profit)}</b><small>Umsatz ohne USt ${eur0(p12.revenue)} − Ausgaben ${eur0(p12.costs)}${p12.months.length && p12.months.length < 12 ? ` · aus ${p12.months.length} Monaten hochgerechnet` : ''}</small></div>
        <div><span>Zu versteuern</span><b>${eur0(t12.zve)}</b><small>Gewinn + Mieteinkünfte ${eur0(ts.mietgewinn)} − Abzüge ${eur0(ts.abzuege)}</small></div>
        <div><span>Einkommensteuer</span><b>${eur0(t12.est + t12.soli + t12.kist)}</b><small>im Jahr${t12.soli ? ` · inkl. Soli ${eur0(t12.soli)}` : ''}${t12.kist ? ` · KiSt ${eur0(t12.kist)}` : ''}${t12.anr ? ` · nach Anrechnung GewSt ${eur0(t12.anr)}` : ''}</small></div>
        <div><span>Gewerbesteuer</span><b>${eur0(t12.gewst)}</b><small>im Jahr · Hebesatz ${ts.hebesatz} %, Freibetrag 24.500 €</small></div>
        <div><span>Steuern gesamt</span><b>${eur0(t12.total)}</b><small>Ø ${pct(t12.rate)} vom zu versteuernden Einkommen</small></div>
        <div><span>Rücklage pro Monat</span><b>${eur0(t12.total / 12)}</b><small>dazu Umsatzsteuer, die du ohnehin abführst</small></div>
      </section>
      <details class="set fin-assets"${ui.taxOpen ? ' open' : ''}><summary data-fin="tax-toggle">Steuer-Einstellungen</summary>
        <p class="hint">Grobe Schätzung, ersetzt nicht den Steuerberater: Der Gewinn kommt aus deinen Buchungen (Umsatz aus „${REVENUE_CAT}“ ohne Umsatzsteuer, minus geschäftliche Ausgaben ohne Steuerzahlungen). Als Einzelunternehmer zählen alle Einkünfte zusammen: Ohne eigenen Wert rechnet Daily die Mieten voll (${eur0(rentAuto)} im Jahr); Zinsen und Abschreibung senken sie, den genauen Wert hat die Anlage V der letzten Steuererklärung. Abzüge wie die private Krankenversicherung senken das zu versteuernde Einkommen.</p>
        <div class="fin-taxset">
          <label class="fin-count"><input type="checkbox" data-t="auto" ${ts.auto ? 'checked' : ''}> automatisch nach Tarif rechnen (sonst fester Satz ${fc.tax} %)</label>
          <label class="fin-count"><input type="checkbox" data-t="splitting" ${ts.splitting ? 'checked' : ''}> verheiratet, Zusammenveranlagung (Splitting)</label>
          <label class="fin-count"><input type="checkbox" data-t="kirche" ${ts.kirche ? 'checked' : ''}> Kirchensteuer (8 %)</label>
          <label>Hebesatz Gewerbesteuer <input type="number" min="0" max="900" step="5" value="${ts.hebesatz}" data-t="hebesatz" class="fin-tax"> %</label>
          <label>Mieteinkünfte pro Jahr <input type="text" inputmode="decimal" value="${ts0.mietgewinn == null ? '' : (ts0.mietgewinn / 100).toLocaleString('de-DE')}" placeholder="${(rentAuto / 100).toLocaleString('de-DE', { maximumFractionDigits: 0 })} (${rmV ? 'Überschuss aus der Vermietungs-App' : 'Mieten voll'})" data-t="mietgewinn" class="fin-tax wide"> €</label>
          <label>Abzüge pro Jahr <input type="text" inputmode="decimal" value="${ts.abzuege ? (ts.abzuege / 100).toLocaleString('de-DE') : ''}" placeholder="0" data-t="abzuege" class="fin-tax wide"> €</label>
          <button class="btn small" data-fin="tax-save">Speichern</button>
        </div>
      </details>` : '';
    const bRow = b => `<div class="fin-asset" data-id="${esc(b.id)}">
        <input type="text" data-k="name" value="${esc(b.name)}" aria-label="Name">
        <input type="text" inputmode="decimal" data-k="amount" value="${(b.amount / 100).toLocaleString('de-DE')}" aria-label="Betrag für ${esc(b.name)}">
        <select data-k="g" aria-label="Art">${BUDGET_G.map(([g, l]) => `<option value="${g}"${b.g === g ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <select data-k="every" aria-label="Rhythmus">${['month', 'quarter', 'year'].map(k => `<option value="${k}"${(b.every || 'month') === k ? ' selected' : ''}>${EVERY[k][0]}</option>`).join('')}</select>
        <input type="date" data-k="date" value="${esc(b.date || '')}" aria-label="Nächste Fälligkeit" title="Bei vierteljährlich und jährlich: wann fällig">
        <select data-k="use" aria-label="Abbuchung" title="Wie der Posten im aktuellen Monat abgeglichen wird">${useOptions(b.use || '')}</select>
        <input type="text" data-k="match" value="${esc(b.match || '')}" placeholder="Suchwort für Abgleich" aria-label="Suchwort für den Abgleich mit den Buchungen" title="Teil des Empfängers in den Buchungen, z. B. „Santander“">
        <span class="fin-acts"><button class="btn small" data-fin="budget-save">Speichern</button>
        <button class="icon-btn" data-fin="budget-split" data-id="${esc(b.id)}" aria-label="${esc(b.name)} aufteilen" title="In zwei Posten aufteilen, z. B. Finanzierung und Versicherung">${ms('call_split')}</button>
        <button class="icon-btn" data-fin="budget-del" data-id="${esc(b.id)}" aria-label="${esc(b.name)} löschen">${ms('delete')}</button></span></div>`;
    const budgetForm = `<details class="set fin-assets"${ui.budgetOpen ? ' open' : ''}><summary data-fin="budget-toggle">Standard-Ausgaben pro Monat (${f.budgets.length}${f.budgets.length ? ` · ${eur0(f.budgets.reduce((t, b) => t + (b.g === 'in' ? -1 : 1) * perMonth(b), 0))} im Monat nach festen Einnahmen` : ''})</summary>
        <p class="hint">Deine feste Monatsliste: Miete, Versicherungen, Lebensmittel, Software usw. Beträge ohne Minus; feste Einnahmen wie Mieteinnahmen mit der Art „feste Einnahmen“. Bei vierteljährlich und jährlich das Datum der nächsten Zahlung eintragen. Einkommensteuer-Vorauszahlungen als vierteljährlichen Posten „geschäftlich“ eintragen; die Umsatzsteuer rechnet die Vorschau selbst.</p>
        ${BUDGET_G.map(([g, l]) => { const list = f.budgets.filter(b => b.g === g).sort((a, b) => b.amount - a.amount); return list.length ? `<h3 class="fin-sub">${l} · ${eur0(list.reduce((s, b) => s + perMonth(b), 0))} im Monat</h3><div class="list">${list.map(bRow).join('')}</div>` : ''; }).join('')}
        <h3 class="fin-sub">Neuer Posten</h3>
        <div class="list"><div class="fin-asset fin-asset-new">
          <input type="text" placeholder="z. B. Warmmiete" aria-label="Name" data-k="name">
          <input type="text" inputmode="decimal" placeholder="Betrag" aria-label="Betrag" data-k="amount">
          <select data-k="g" aria-label="Art">${BUDGET_G.map(([g, l]) => `<option value="${g}">${l}</option>`).join('')}</select>
          <select data-k="every" aria-label="Rhythmus">${['month', 'quarter', 'year'].map(k => `<option value="${k}">${EVERY[k][0]}</option>`).join('')}</select>
          <input type="date" data-k="date" aria-label="Nächste Fälligkeit">
          <button class="btn small" data-fin="budget-add">Hinzufügen</button>
        </div></div>
        <h3 class="fin-sub">Liste einfügen</h3>
        <p class="hint">Eine Zeile pro Posten, z. B. „Warmmiete 1.250“, „Adobe 65 geschäftlich“, „KFZ-Versicherung 480 jährlich“ oder „Depot 500 sparen“ oder „Miete Mering -1.830“ (Minus = Einnahme). Gleiche Namen werden überschrieben.</p>
        <textarea class="fin-paste" rows="5" data-k="paste" aria-label="Liste einfügen" placeholder="Warmmiete 1.250&#10;Lebensmittel 600&#10;Adobe 65 geschäftlich&#10;KFZ-Versicherung 480 jährlich"></textarea>
        <div class="row-btns"><button class="btn small" data-fin="budget-paste">Übernehmen</button>
        ${f.budgets.length ? '' : `<button class="btn small ghost" data-fin="budget-suggest">Aus den letzten Monaten vorschlagen</button>`}</div>
      </details>`;
    return `<h2 class="ct-h">Vorschau · nächste ${fc.h} Monate</h2>
      ${low.end < 0 ? `<p class="fin-msg">${ms('warning')} Im ${MONTHS_LONG[+low.key.slice(5, 7) - 1]} ${low.key.slice(0, 4)} wären die Konten bei ${eur0(low.end)}.</p>` : ''}
      <section class="fin-kpis">
        <div><span>Konten heute</span><b>${eur0(f.start)}</b><small>${f.stand ? `Kontostand vom ${new Date(f.stand).toLocaleDateString('de-DE')}${old ? ' · neu einlesen' : ''}` : ''}</small></div>
        <div><span>Ø pro Monat</span><b class="${f.net >= 0 ? 'ok' : 'bad'}">${sign(f.net)}</b><small>${f.useList ? 'Umsatz Ø, der Rest laut Liste' : `aus ${f.basis.length ? `${monthLabel(f.basis[0])} – ${monthLabel(f.basis[f.basis.length - 1])}` : 'keinen Monaten'}`}</small></div>
        <div><span>Geplante Posten</span><b>${sign(f.rows.reduce((s, r) => s + r.planned, 0))}</b><small>${plans.length} eingetragen</small></div>
        <div><span>Tiefster Stand</span><b class="${low.end >= 0 ? 'ok' : 'bad'}">${eur0(low.end)}</b><small>Ende ${MONTHS_LONG[+low.key.slice(5, 7) - 1]}</small></div>
        <div><span>In ${fc.h} Monaten</span><b class="${last.end >= 0 ? 'ok' : 'bad'}">${eur0(last.end)}</b><small>${sign(last.end - f.start)} gegenüber heute${f.tax ? ` · Steuerkonto heute ${eur0(f.tax)}` : ''}</small></div>
      </section>
      ${modeChips}
      ${chips('h', [3, 6, 12], 'Zeitraum')}
      ${chips('b', [3, 6, 12], 'Ø aus den letzten')}
      <label class="fin-count fin-fc-save"><input type="checkbox" data-fin="fc-save" ${fc.save ? 'checked' : ''}> Sparen & Anlegen als Abfluss rechnen</label>
      ${forecastChart(f)}
      ${table}
      <p class="hint">${f.useList
        ? `Umsatz aus dem Durchschnitt (${eur0(f.revenue)} im Monat), feste Einnahmen und Ausgaben aus deiner Liste${f.ust ? ` plus Umsatzsteuer ans Finanzamt (Ø ${eur0(f.ust)})` : ''}.`
        : `Rechnet mit dem Durchschnitt je Monat: Einnahmen ${eur0(f.avg.in)}, Ausgaben privat ${eur0(-f.avg.out)}, geschäftlich ${eur0(-f.avg.biz)}${fc.save ? `, Sparen ${eur0(-f.avg.save)}` : ''}.${top.length ? ` Größte Posten: ${top.map(([c, v]) => `${esc(c)} ${eur0(-v)}`).join(', ')}.` : ''}`} Einmalige Sachen wie Urlaub, Steuernachzahlung oder eine Anschaffung trägst du unten ein.</p>
      ${budgetForm}
      <details class="set fin-assets"${ui.plansOpen ? ' open' : ''}><summary data-fin="plans-toggle">Geplante Posten (${plans.length})</summary>
        <p class="hint">Ausgaben mit Minus, Einnahmen ohne. Wiederkehrende Posten laufen ab dem Datum weiter.</p>
        <div class="list">${plans.map(p => `<div class="fin-asset"><div class="fin-name"><b>${esc(p.name)}</b><small>${new Date(p.date).toLocaleDateString('de-DE')} · ${(EVERY[p.every] || EVERY.once)[0]}</small></div>
          <b class="fin-amt ${p.amount < 0 ? 'neg' : 'pos'}">${eur(p.amount)}</b>
          <button class="icon-btn" data-fin="plan-del" data-id="${esc(p.id)}" aria-label="${esc(p.name)} löschen">${ms('delete')}</button></div>`).join('')}
          <div class="fin-asset fin-asset-new">
            <input type="text" placeholder="z. B. Urlaub Mallorca" aria-label="Name" data-k="name">
            <input type="text" inputmode="decimal" placeholder="Betrag, Ausgabe mit Minus" aria-label="Betrag" data-k="amount">
            <input type="date" value="${todayISO()}" aria-label="Datum" data-k="date">
            <select data-k="every" aria-label="Rhythmus">${Object.entries(EVERY).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select>
            <button class="btn small" data-fin="plan-add">Hinzufügen</button>
          </div></div>
      </details>
      ${earn}`;
  }

  function assetForm(index, meta) {
    const latest = assetsAt('9999-12-31');
    const now = balancesAt(index, '9999-12-31');
    const allAcc = Object.keys(index);
    // Pflege-Liste in derselben Reihenfolge wie die Tabelle; abgewählte Konten bleiben hier sichtbar
    const kKeys = sortByOrder(allAcc.filter(n => !LOAN_ACC.test(n)).sort((a, b) => acctLabel(a, meta).localeCompare(acctLabel(b, meta))).map(n => 'k:' + n));
    const wKeys = sortByOrder([...Object.keys(latest).map(n => 'a:' + n), ...allAcc.filter(n => LOAN_ACC.test(n)).map(n => 'k:' + n)]);
    groupKeys = { k: kKeys, w: wKeys };
    const moves = (g, key) => `<button class="icon-btn" data-fin="move" data-g="${g}" data-key="${esc(key)}" data-d="-1" aria-label="Nach oben">${ms('arrow_upward')}</button><button class="icon-btn" data-fin="move" data-g="${g}" data-key="${esc(key)}" data-d="1" aria-label="Nach unten">${ms('arrow_downward')}</button>`;
    const accRow = (g, acc) => {
      const m = meta[acc] || {}, b = now[acc];
      return `<div class="fin-asset" data-acc="${esc(acc)}">
        <div class="fin-name"><input type="text" data-k="label" value="${esc(acctLabel(acc, meta))}" aria-label="Name für ${esc(acc)}"><small>Aus Finanzguru${acc !== acctLabel(acc, meta) ? ` (${esc(acc)})` : ''} · ${b ? `${eur0(b.bal)} am ${new Date(b.date).toLocaleDateString('de-DE')}` : 'kein Kontostand'}, aktualisiert sich selbst</small></div>
        <label class="fin-count"><input type="checkbox" data-k="count" ${m.hidden ? '' : 'checked'}> mitzählen</label>
        <span class="fin-acts"><button class="btn small" data-fin="acct-save">Speichern</button>${moves(g, 'k:' + acc)}</span></div>`;
    };
    const assetRow = name => {
      const a = latest[name];
      if (a.deposit) return `<div class="fin-asset"><div class="fin-name"><b>${esc(name)}</b><small>${eur0(a.amount)} · kommt aus der Vermietungs-App (Mieter → Kaution), dort ändern</small></div><span class="fin-acts">${moves('w', 'a:' + name)}</span></div>`;
      return `<div class="fin-asset" data-name="${esc(name)}">
        <div class="fin-name"><input type="text" data-k="name" value="${esc(name)}" aria-label="Name"><small>${eur0(a.amount)} seit ${new Date(a.date).toLocaleDateString('de-DE')}</small></div>
        <input type="text" inputmode="decimal" data-k="amount" placeholder="Neuer Wert" aria-label="Neuer Wert für ${esc(name)}">
        <input type="date" data-k="date" value="${todayISO()}" aria-label="Gültig ab">
        <span class="fin-acts"><button class="btn small" data-fin="asset-save">Speichern</button>${moves('w', 'a:' + name)}
        <button class="icon-btn" data-fin="asset-del" data-id="${esc(a.id)}" aria-label="Letzten Wert von ${esc(name)} löschen" title="Letzten Wert löschen">${ms('delete')}</button></span>
      </div>`;
    };
    return `<details class="set fin-assets"${ui.assetsOpen ? ' open' : ''}><summary data-fin="assets-toggle">Vermögen pflegen: Namen, Werte, Reihenfolge</summary>
      <h3 class="fin-sub">Sachwerte und Schulden</h3>
      <p class="hint">Haus, Wohnung, Autos, Depot und Finanzierungen ohne eigenes Konto trägst du hier ein, Schulden mit Minus. Ein neuer Wert gilt ab dem gewählten Datum, frühere Monate behalten den alten Wert. Wert 0 heißt verkauft oder abbezahlt. Kredite mit eigenem Konto in Finanzguru (z. B. Kreditkonto) stehen automatisch dabei und aktualisieren sich selbst; trag sie nicht noch einmal von Hand ein.</p>
      <div class="list">${wKeys.map(k => (k[0] === 'a' ? assetRow(k.slice(2)) : accRow('w', k.slice(2)))).join('')}
        <div class="fin-asset fin-asset-new">
          <input type="text" placeholder="Name, z. B. Haus" aria-label="Name" data-k="name">
          <input type="text" inputmode="decimal" placeholder="Wert, Schuld mit Minus" aria-label="Wert" data-k="amount">
          <input type="date" value="${todayISO()}" aria-label="Gültig ab" data-k="date">
          <button class="btn small" data-fin="asset-add">Hinzufügen</button>
        </div></div>
      <h3 class="fin-sub">Konten aus Finanzguru</h3>
      <p class="hint">Eigener Name statt Kontonummer, Reihenfolge und ob das Konto ins Vermögen zählt.</p>
      <div class="list">${kKeys.map(k => accRow('k', k.slice(2))).join('')}</div>
    </details>`;
  }

  // ---------- Auswertung ----------
  const ui = { part: 'uebersicht', year: String(new Date().getFullYear()), month: null, filter: 'open', msg: '', busy: false, assetsOpen: false, plansOpen: false, budgetOpen: false, taxOpen: false };

  // ---------- Bankabruf über das CRM (Enable Banking) ----------
  // Commerzbank, HypoVereinsbank, Amex: das CRM holt die Umsätze alle 6 Stunden, Daily zieht sie beim Öffnen der Finanzen
  // (höchstens alle 15 Minuten). Adresse und Schlüssel liegen im privaten Daten-Repo (fmeta '_bankabruf'), damit sie auf
  // allen Geräten gelten. Jedes Bankkonto wird einem Konto in Daily zugeordnet (wie es im Finanzguru-Export heißt).
  // Buchungen haben die ID eb-…; überschneiden sie sich mit einem Finanzguru-Export, gilt der Export.
  const bankCfg = () => S.fmeta.find(m => m.id === '_bankabruf') || null;
  const normAcc = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
  function guessAccount(a, names) {
    const n = normAcc(a.account);
    const digits = String(a.iban || '').replace(/\D/g, '');
    // Nur eindeutige Treffer: gleicher Name oder Kontonummer in der IBAN. Banken melden als Namen oft nur den
    // Kontoinhaber (z. B. „Patrick Hintersberger“) – ein Teilwort-Vergleich landete so beim PayPal-Konto.
    return names.find(x => normAcc(x) === n && !x.includes('@'))
      || names.find(x => /^\d{6,}$/.test(x) && digits.endsWith(x.replace(/^0+/, '')))
      || '';
  }
  const mapAccount = (cfg, acc) => ((cfg && cfg.map) || {})[acc] || acc;
  let pulling = false;
  async function pullBank(force) {
    const cfg = bankCfg();
    if (!cfg || !cfg.url || !cfg.key || pulling) return null;
    const last = +(localStorage.getItem('tb-bank-at') || 0);
    if (!force && Date.now() - last < 15 * 60e3) return null;
    pulling = true;
    localStorage.setItem('tb-bank-at', String(Date.now()));
    try {
      const mine = S.finance.filter(t => t.id && t.id.startsWith('eb-'));
      const newest = mine.reduce((m, t) => (t.date > m ? t.date : m), '');
      const since = newest ? new Date(Date.parse(newest) - 10 * 864e5).toISOString().slice(0, 10) : new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
      const res = await fetch(cfg.url.replace(/\/$/, '') + '?since=' + since, { headers: { Authorization: 'Bearer ' + cfg.key }, cache: 'no-store' });
      if (res.status === 401) throw new Error('Der Schlüssel stimmt nicht. Im CRM unter Bank → „Bankabruf für Daily“ einen neuen erzeugen.');
      if (!res.ok) throw new Error('Das CRM antwortet mit Fehler ' + res.status + '.');
      let data = await res.json();
      // Neu verbundenes Konto: einmal die ganzen letzten 90 Tage holen, sonst fehlt seine Vorgeschichte
      const fresh = (data.accounts || []).filter(a => !(cfg.seen || []).includes(a.account));
      if (fresh.length && newest) {
        const all = await fetch(cfg.url.replace(/\/$/, '') + '?since=' + new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), { headers: { Authorization: 'Bearer ' + cfg.key }, cache: 'no-store' });
        if (all.ok) data = await all.json();
      }
      if (fresh.length) { cfg.seen = [...new Set([...(cfg.seen || []), ...(data.accounts || []).map(a => a.account)])]; S.saveFmeta({ ...bankCfg(), seen: cfg.seen }); }
      // Neue Bankkonten einmalig dem passenden bisherigen Konto zuordnen (lässt sich im Kasten ändern)
      const names = [...new Set(S.finance.filter(t => t.account && !(t.id || '').startsWith('eb-')).map(t => t.account))];
      const map = { ...(cfg.map || {}) };
      let changed = false;
      (data.accounts || []).forEach(a => { if (!(a.account in map)) { map[a.account] = guessAccount(a, names); changed = true; } });
      if (changed) { S.saveFmeta({ ...bankCfg(), map }); cfg.map = map; }
      // Kontostände: vom aktuellen Saldo rückwärts durch die abgerufenen Buchungen
      const bal = {};
      (data.accounts || []).forEach(a => { if (a.balance != null) bal[a.account] = a.balance; });
      const byAcc = {};
      for (const t of data.tx || []) (byAcc[t.account] = byAcc[t.account] || []).push(t);
      const list = [];
      for (const [acc, txs] of Object.entries(byAcc)) {
        txs.sort((a, b) => a.date.localeCompare(b.date));
        let run = bal[acc];
        for (let i = txs.length - 1; i >= 0; i--) {
          const t = txs[i];
          const item = { id: 'eb-' + t.id, date: t.date, amount: t.amount, payee: t.payee || '', text: t.text || '', account: mapAccount(cfg, acc), src: 'Bankabruf' };
          if (run != null) { item.bal = run; run -= t.amount; }
          list.push(item);
        }
      }
      const have = new Map(S.finance.map(f => [f.id, f]));
      const upd = list.filter(t => have.has(t.id) && (have.get(t.id).bal !== t.bal || have.get(t.id).account !== t.account)).map(t => ({ ...have.get(t.id), bal: t.bal, account: t.account }));
      if (upd.length) S.saveFinance(upd, true);
      const added = S.saveFinance(list.filter(t => !have.has(t.id)), false);
      localStorage.setItem('tb-bank-status', JSON.stringify({ at: Date.now(), added, accounts: data.accounts || [] }));
      return added;
    } catch (e) {
      localStorage.setItem('tb-bank-status', JSON.stringify({ ...(JSON.parse(localStorage.getItem('tb-bank-status') || '{}')), error: e.message === 'Failed to fetch' ? 'Das CRM ist nicht erreichbar (Adresse prüfen).' : e.message, errAt: Date.now() }));
      return null;
    } finally { pulling = false; }
  }
  // Bank-Buchungen, die schon aus einem Finanzguru-Export da sind (gleicher Betrag, gleiches Konto, bis 3 Tage Abstand)
  function hiddenBank(list) {
    const hide = new Set(list.filter(t => t.dup).map(t => t.id)); // von Hand als Doppelung markiert
    const eb = list.filter(t => t.id && t.id.startsWith('eb-') && !t.dup);
    if (!eb.length) return hide;
    // dieselbe Bank-Buchung zweimal (HVB liefert sie ohne Buchungsnummer, nur anders umbrochen – und weil die
    // Umbruch-Leerzeichen mitzählen, endet der gekürzte Text an anderer Stelle: dann ist der eine der Anfang des anderen)
    const squash = x => String(x || '').replace(/\s+/g, '').toLowerCase();
    const sameText = (a, b) => a === b || (Math.min(a.length, b.length) >= 20 && (a.startsWith(b) || b.startsWith(a)));
    const seenEb = new Map();
    eb.forEach(t => {
      const k = `${t.account}|${t.date}|${t.amount}|${squash(t.payee)}`, s = squash(t.text);
      const texts = seenEb.get(k) || [];
      if (texts.some(o => sameText(o, s))) hide.add(t.id); else seenEb.set(k, [...texts, s]);
    });
    const byAmt = new Map();
    list.forEach(t => { if (t.kind !== 'summary' && t.id && !t.id.startsWith('eb-')) { if (!byAmt.has(t.amount)) byAmt.set(t.amount, []); byAmt.get(t.amount).push(t); } });
    const used = new Set();
    eb.forEach(t => {
      const m = (byAmt.get(t.amount) || []).find(f => !used.has(f.id) && Math.abs(Date.parse(f.date) - Date.parse(t.date)) <= 3 * 864e5 && (!f.account || !t.account || f.account === t.account));
      if (m) { used.add(m.id); hide.add(t.id); }
    });
    return hide;
  }
  // Bankverwaltung (gespiegelt mit CRM → Bank → Daily, ein Speicherort im CRM): /api/daily/banks mit demselben
  // Schlüssel. Verbinden/Erneuern führt zur Bank (photoTAN) und kommt mit ?bank=ok bzw. ?bankfehler=… hierher zurück.
  const banksUrl = () => { const c = bankCfg(); return c && c.url && c.key ? c.url.replace(/\/finance\/?$/, '/banks') : null; };
  async function banksApi(method, body, query) {
    const res = await fetch(banksUrl() + (query || ''), { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + bankCfg().key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404 && !data.error) throw new Error('Das CRM kennt die Bankverwaltung noch nicht.');
    if (!res.ok) throw new Error(data.error || 'Das CRM antwortet mit Fehler ' + res.status + '.');
    return data;
  }
  function loadBanks() {
    if (!banksUrl() || ui.banksLoading) return;
    ui.banksLoading = true;
    banksApi('GET').then(d => { ui.banks = d; ui.banksErr = ''; }).catch(e => { ui.banksErr = e.message; }).finally(() => { ui.banksLoading = false; rerender(); });
  }
  function loadBankChoices(kind) {
    ui.bankPick = { kind, list: null };
    rerender();
    banksApi('GET', null, '?banks=' + kind).then(d => { if (ui.bankPick && ui.bankPick.kind === kind) ui.bankPick.list = d.banks || []; }).catch(e => { ui.bankPick = null; ui.msg = e.message; }).finally(rerender);
  }
  // Rückkehr von der Bank: Meldung zeigen, Adresse aufräumen, neue Buchungen holen
  {
    const q = new URLSearchParams(location.search);
    if (q.has('bank') || q.has('bankfehler')) {
      ui.msg = q.has('bankfehler') ? 'Bank nicht verbunden: ' + q.get('bankfehler') : 'Bank verbunden – die Buchungen werden geholt.';
      history.replaceState(null, '', location.pathname + location.hash);
      if (!q.has('bankfehler')) setTimeout(() => pullBank(true).then(n => { ui.msg = n == null ? ui.msg : `Bank verbunden: ${n} Buchungen übernommen.`; ui.banks = null; rerender(); }), 1500);
    }
  }
  function banksHtml() {
    if (!banksUrl()) return '';
    if (!ui.banks && !ui.banksErr) { loadBanks(); return '<h4>Banken</h4><p class="hint">Lädt die Verbindungen aus dem CRM …</p>'; }
    if (ui.banksErr) return `<h4>Banken</h4><p class="fin-msg bad">${esc(ui.banksErr)}</p><div class="row-btns left"><button class="btn ghost small" data-fin="banks-reload">Nochmal versuchen</button></div>`;
    const daysLeft = v => v ? Math.ceil((Date.parse(v) - Date.now()) / 864e5) : null;
    const status = (v, last, err) => {
      const d = daysLeft(v);
      return [d == null ? '' : d > 0 ? `Freigabe noch ${d} Tage` : 'Freigabe abgelaufen', last ? 'abgerufen ' + new Date(last).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '', err ? 'Fehler: ' + esc(err) : ''].filter(Boolean).join(' · ');
    };
    const { links = [], business } = ui.banks;
    const pick = ui.bankPick;
    return `<h4>Banken</h4><p class="hint">Dieselben Verbindungen wie im CRM unter Bank → Daily. Was du hier verbindest oder trennst, gilt dort auch.</p>
      <div class="fin-bank-accs">${links.map(l => { const d = daysLeft(l.validUntil); return `<div class="fin-bank-acc"><div><b>${esc(l.bank)} · ${l.psuType === 'business' ? 'geschäftlich' : 'privat'}</b><small>${esc(l.accounts.join(', ') || 'kein Konto freigegeben')}</small><small>${status(l.validUntil, l.lastSync, l.lastError)}</small></div>
        <span class="row-btns"><button class="btn ${d != null && d <= 14 ? '' : 'ghost '}small" data-fin="bank-renew" data-v="${esc(l.value)}" data-k="${esc(l.psuType)}">${ms('autorenew')} Freigabe erneuern</button><button class="btn ghost small danger" data-fin="bank-off" data-id="${esc(l.id)}" data-b="${esc(l.bank)}">Trennen</button></span></div>`; }).join('')}
      ${business ? `<div class="fin-bank-acc"><div><b>${esc(business.bank)} · Geschäftskonto (Rechnungsabgleich)</b><small>${esc(business.accounts.join(', '))}</small><small>${status(business.validUntil, business.lastSync, business.lastError)} · verwalten im CRM unter Bank</small></div></div>` : ''}</div>
      ${pick ? `<form class="fin-split" data-fin-form="bank-connect"><span>Bank verbinden</span>
          <select name="kind" data-fin="bank-kind"><option value="personal"${pick.kind === 'personal' ? ' selected' : ''}>privat</option><option value="business"${pick.kind === 'business' ? ' selected' : ''}>geschäftlich</option></select>
          ${pick.list ? `<input name="bank" list="fin-bank-list" placeholder="Bank suchen, z. B. PayPal" required autocomplete="off" style="flex:1 1 200px"><datalist id="fin-bank-list">${pick.list.map(b => `<option value="${esc(b.label)}">`).join('')}</datalist>
          <button class="btn small">Weiter zur Bank</button>` : '<span>Lädt die Bankliste …</span>'}<button type="button" class="btn ghost small" data-fin="bank-pick-close">Abbrechen</button></form>`
        : `<div class="row-btns left"><button class="btn ghost small" data-fin="bank-pick">${ms('add')} Bank verbinden</button></div>`}`;
  }
  function bankBox() {
    const cfg = bankCfg() || {};
    const st = JSON.parse(localStorage.getItem('tb-bank-status') || '{}');
    const names = [...new Set(S.finance.filter(t => t.account && !(t.id || '').startsWith('eb-')).map(t => t.account))].sort();
    const fmtDT = ms => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    const accs = st.accounts || [];
    return `<details class="set fin-assets fin-bank"${!cfg.key || st.error ? ' open' : ''}><summary>${ms('sync')} Automatischer Bankabruf${cfg.key ? (st.error ? ' · Fehler' : st.at ? ' · ' + fmtDT(st.at) : '') : ' · nicht eingerichtet'}</summary>
      <p class="hint">Die Buchungen kommen über dein CRM. Den Schlüssel erzeugst du einmal im CRM (Bank → „Bankabruf für Daily“), danach verbindest und erneuerst du die Banken hier unten. Die App holt die Buchungen beim Öffnen selbst ab.</p>
      ${st.error ? `<p class="fin-msg bad">${esc(st.error)}</p>` : ''}
      <form class="fin-bank-form" data-fin-form="bank"><input name="url" type="url" placeholder="Adresse aus dem CRM (…/api/daily/finance)" value="${esc(cfg.url || '')}" autocomplete="off"><input name="key" type="password" placeholder="${cfg.key ? 'Schlüssel gespeichert – zum Ändern neu einfügen' : 'Schlüssel aus dem CRM (dly_…)'}" autocomplete="off"><button class="btn small">Speichern</button></form>
      ${cfg.key ? `<div class="row-btns"><button class="btn ghost small" data-fin="bank-pull">${ms('sync')} Jetzt abrufen</button></div>` : ''}
      ${accs.length ? `<h4>Konten</h4><p class="hint">Ordne jedes Bankkonto dem Konto zu, wie es bisher in Daily heißt. Sonst zählt es als eigenes Konto (Kontostand doppelt).</p><div class="fin-bank-accs">${accs.map(a => {
        const guess = ((cfg.map || {})[a.account]) || '';
        const days = a.validUntil ? Math.ceil((Date.parse(a.validUntil) - Date.now()) / 864e5) : null;
        return `<div class="fin-bank-acc"><div><b>${esc(a.bank)} · ${esc(a.account)}</b><small>${a.balance != null ? eur(a.balance) + ' · ' : ''}${days != null ? (days > 0 ? `Freigabe noch ${days} Tage` : 'Freigabe abgelaufen – unten bei Banken erneuern') : ''}${a.lastError ? ' · Fehler: ' + esc(a.lastError) : ''}</small></div>
          <select data-fin="bank-map" data-acc="${esc(a.account)}"><option value="">Eigenes Konto „${esc(a.account)}“</option>${names.map(n => `<option${n === guess ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`;
      }).join('')}</div>` : ''}
      ${banksHtml()}
    </details>`;
  }

  // Geteilte Ausgaben (wie „Split“ bei Finanzguru): an der Buchung split: [{who, a (Cent, Anteil des anderen)}].
  // Gezählt wird nur der eigene Teil (amount), der volle Betrag bleibt in full. Eine Rückzahlung trägt repay: <Name>
  // und zählt nicht als Einnahme. Kommt das Geld nicht aufs Bankkonto (PayPal, bar), steht es am Anteil selbst:
  // split[i].back = {via: 'PayPal' | 'Bar', a (Cent), d (Datum)}. Offen je Person = Anteile − Rückzahlungen.
  const fmTag = t => t.fm ? ` · <span class="fin-tag">zählt für ${MONTHS_LONG[+t.fm.slice(5) - 1]}</span>` : '';
  const splitSum = t => (t.split || []).reduce((s, x) => s + (x.a || 0), 0);
  // „Zählt für“-Monat: Die Buchung behält ihr Zahlungsdatum (paid), die Auswertungen (Übersicht, Jahr, Monatsblatt,
  // Vermietung) rechnen aber mit dem 1. des Monats, für den sie gilt (date). Von Hand: forMonth 'YYYY-MM' an der Buchung
  // ('' = Zahlungsmonat erzwingen). Automatisch nur bei Mieteingängen (Kategorie Vermietung): steht ein Monat im
  // Verwendungszweck („Miete November“), gilt der (nächstliegendes Jahr, höchstens 2 Monate entfernt), sonst ab dem
  // 20. der Folgemonat. Die Steuermappe bleibt beim Zahlungsdatum.
  const MON_RE = [/\bjan(uar)?\b/, /\bfeb(ruar)?\b/, /\bm(ä|ae)r(z)?\b/, /\bapr(il)?\b/, /\bmai\b/, /\bjuni?\b/, /\bjuli?\b/, /\baug(ust)?\b/, /\bsep(t(ember)?)?\b/, /\bokt(ober)?\b/, /\bnov(ember)?\b/, /\bdez(ember)?\b/];
  const RENT_CAT = 'Vermietung';
  function forMonth(t, cat) {
    if (t.forMonth != null) return t.forMonth;
    if (cat !== RENT_CAT || t.amount <= 0 || t.kind === 'summary') return '';
    const own = t.date.slice(0, 7);
    const m = MON_RE.findIndex(re => re.test(norm(t.text)));
    if (m >= 0) {
      const key = [-1, 0, 1].map(dy => `${+own.slice(0, 4) + dy}-${String(m + 1).padStart(2, '0')}`)
        .find(k => Math.abs((+k.slice(0, 4) * 12 + +k.slice(5)) - (+own.slice(0, 4) * 12 + +own.slice(5))) <= 2);
      if (key) return key;
    }
    return +t.date.slice(8, 10) >= 20 ? addMonthsKey(own, 1) : '';
  }
  function enriched() {
    const hide = hiddenBank(S.finance);
    const list = S.finance.filter(t => !hide.has(t.id)), hist = history(list);
    return list.map(t => {
      if (t.kind === 'summary') return { ...t, how: 'numbers', g: catGroup(t.cat) || t.g };
      if (t.repay) return { ...t, cat: 'Umbuchung (zählt nicht)', how: 'hand', g: 'skip' };
      const c = categorize(t, hist);
      const share = t.amount < 0 ? splitSum(t) : 0;
      const fm = forMonth(t, c.cat), shift = fm && fm !== t.date.slice(0, 7) ? { paid: t.date, date: fm + '-01', fm } : {};
      return { ...t, ...(share ? { full: t.amount, amount: t.amount + share } : {}), ...shift, cat: c.cat, how: c.how, g: c.cat ? catGroup(c.cat) || t.g : null };
    });
  }
  function debts() {
    const hide = hiddenBank(S.finance);
    const p = {};
    const person = n => (p[n] = p[n] || { owed: 0, paid: 0, items: [] });
    // Anteile/Rückzahlungen, die aus einer Gruppe stammen (x.g, t.rg), zählen über den Gruppen-Saldo unten, nicht doppelt
    for (const t of S.finance) {
      if (hide.has(t.id)) continue;
      for (const x of t.split || []) {
        if (x.g) continue;
        const o = person(x.who); o.owed += x.a; o.items.push({ t, a: x.a });
        if (x.back) { o.paid += x.back.a; o.items.push({ t, a: -x.back.a, repay: true, via: x.back.via, d: x.back.d }); }
      }
      if (t.repay && !t.rg) { const o = person(t.repay); o.paid += t.amount; o.items.push({ t, a: -t.amount, repay: true }); }
    }
    // Gruppen (wie Splitwise): was laut Ausgleichsvorschlag an mich geht bzw. ich zahlen muss
    const G = window.TB_GRUPPEN, FG = window.TB_FIN_GRUPPEN;
    for (const g of (G && FG && FG.groups()) || []) {
      const me = (g.members.find(m => m.me) || {}).id;
      if (!me) continue;
      for (const x of G.plan(G.balances(g))) {
        if (x.to !== me && x.from !== me) continue;
        const a = x.to === me ? x.amount : -x.amount;
        const o = person(G.nameOf(g, x.to === me ? x.from : x.to));
        o.owed += a; o.items.push({ grp: g.name, date: (g.items.map(i => i.date).sort().pop() || ''), a });
      }
    }
    for (const o of Object.values(p)) { o.open = o.owed - o.paid; o.items.sort((a, b) => (b.t ? b.t.date : b.date).localeCompare(a.t ? a.t.date : a.date)); }
    return p;
  }

  // ---------- Aktueller Monat ----------
  // Standard-Posten (Liste) und geplante Posten dieses Monats zum Abhaken. Abgleich mit den eingelesenen Buchungen:
  // Suchwort (oder Namensteil) in Empfänger/Text und Betrag ±30 %, oder genau derselbe Betrag (±1 €). Variable Posten
  // wie Lebensmittel zeigen, was in der passenden Kategorie schon verbraucht ist. Haken von Hand je Monat in fmeta
  // {id: 'mc-<Monat>-<Posten>', type: 'mcheck', month, ref, done}; am 1. beginnt jeder Monat wieder offen.
  // Posten, die ohne eigene Einstellung als Verbrauch zählen (Name → Kategorie)
  const SPEND_HINTS = [[/sprit|tanken|benzin|diesel/, 'Auto (Benzinkosten, Vers. Etc.)'], [/werbeanzeige|werbung|meta ads|facebook|instagram ads/, 'Marketing']];
  const STOP = new Set(['und', 'inkl', 'konto', 'kredit', 'miete', 'auto', 'versicherung', 'versicherungen', 'automatisch', 'sprit', 'hausgeld', 'mama']);
  const tokens = str => norm(str).replace(/[^a-z0-9äöüß ]/g, ' ').split(' ').filter(w => w.length >= 4 && !STOP.has(w));
  function dueInMonth(b, key) {
    if (b.every === 'month' || !b.date) return true;
    const every = (EVERY[b.every] || EVERY.month)[1] || 1;
    const start = b.date.slice(0, 7);
    const diff = (+key.slice(0, 4) - +start.slice(0, 4)) * 12 + (+key.slice(5, 7) - +start.slice(5, 7));
    return ((diff % every) + every) % every === 0;
  }
  function monthStatus(key, tx) {
    const inMonth = tx.filter(t => t.date.slice(0, 7) === key);
    const used = new Set();
    const checks = {};
    S.fmeta.filter(m => m.type === 'mcheck' && m.month === key).forEach(m => { checks[m.ref] = m; if (m.tx) used.add(m.tx); });
    // variable Posten: zugeordnete Buchungen (fmeta 'mlink') und von Hand eingetragene Beträge (fmeta 'mspend')
    const links = S.fmeta.filter(m => m.type === 'mlink' && m.month === key);
    const spends = S.fmeta.filter(m => m.type === 'mspend' && m.month === key);
    links.forEach(m => used.add(m.tx));
    const posts = [
      ...budgetEntries().filter(b => dueInMonth(b, key)).map(b => ({ id: b.id, name: b.name, g: b.g, amount: b.amount, match: b.match, every: b.every, use: b.use, plan: false })),
      ...planEntries().filter(p => p.date.slice(0, 7) <= key && planHits(p, key, key + '-01')).map(p => ({ id: p.id, name: p.name, g: p.amount < 0 ? 'out' : 'in', amount: Math.abs(p.amount), match: p.match, plan: true })),
    ];
    // Betrag nur für diesen Monat geändert: fmeta {id: 'ma-<Monat>-<Posten>', type: 'mamount', month, ref, amount (Cent)}
    S.fmeta.filter(m => m.type === 'mamount' && m.month === key).forEach(m => {
      const p = posts.find(x => x.id === m.ref);
      if (p && m.amount >= 0) { p.base = p.amount; p.amount = m.amount; p.override = true; }
    });
    const items = posts.map(it => {
      const sign = it.g === 'in' ? 1 : -1;
      const words = it.match ? [norm(it.match)] : tokens(it.name);
      const text = t => norm([t.payee, t.text, t.note].filter(Boolean).join(' '));
      const near = (t, tol) => Math.abs(Math.abs(t.amount) - it.amount) <= Math.max(100, it.amount * tol);
      const cands = inMonth.filter(t => !used.has(t.id) && Math.sign(t.amount) === sign);
      // von Hand zugeordnete Buchung (aus „ohne Standard-Posten“) geht vor
      const linked = checks[it.id] && checks[it.id].tx ? inMonth.find(t => t.id === checks[it.id].tx) : null;
      let hit = linked || (words.length ? cands.find(t => words.some(w => text(t).includes(w)) && near(t, 0.3)) : null);
      if (!hit) hit = cands.find(t => near(t, 0) && Math.abs(Math.abs(t.amount) - it.amount) <= 100);
      if (hit) used.add(hit.id);
      // variable Posten: passende Kategorie (z. B. „Lebensmittel“ → „Lebensmittel (Supermarkteinkäufe)“),
      // dazu zugeordnete Buchungen und Beträge von Hand
      const myLinks = links.filter(m => m.ref === it.id).map(m => inMonth.find(t => t.id === m.tx)).filter(Boolean);
      const mySpends = spends.filter(m => m.ref === it.id);
      // Abbuchungsart am Posten: '' = automatisch, 'fix' = eine Abbuchung, 'var' = Verbrauch, sonst Kategoriename
      const use = it.use || '';
      const hint = SPEND_HINTS.find(([re]) => re.test(norm(it.name)));
      const auto = !hit && use === '' ? CATS.find(c => it.name.length >= 5 && norm(c.name).startsWith(norm(it.name))) || (hint && CATS.find(c => c.name === hint[1])) : null;
      const cat = use && use !== 'fix' && use !== 'var' ? CATS.find(c => c.name === use) || null : auto || null;
      const variable = use === 'var' || !!cat || myLinks.length > 0 || mySpends.length > 0;
      if (use === 'var' || cat) { if (hit && !linked) { used.delete(hit.id); hit = null; } }
      if (variable && hit && !linked) { used.delete(hit.id); hit = null; } // zugeordnete Buchungen/Beträge: Verbrauch statt Einzelbuchung
      const spent = variable ? -inMonth.filter(t => cat && t.cat === cat.name && !links.some(l => l.tx === t.id && l.ref !== it.id)).reduce((s, t) => s + t.amount, 0)
        - myLinks.filter(t => !cat || t.cat !== cat.name).reduce((s, t) => s + t.amount, 0) + mySpends.reduce((s, m) => s + m.amount, 0) : null;
      const manual = checks[it.id];
      const done = manual ? !!manual.done : !!hit;
      const catTx = variable && cat ? inMonth.filter(t => t.cat === cat.name && !links.some(l => l.tx === t.id && l.ref !== it.id)) : [];
      return { ...it, hit, cat, variable, spent, links: myLinks, spends: mySpends, catTx, manual, done };
    });
    return { items, inMonth };
  }

  // Monatsblatt wie in Numbers: farbige Blöcke über der Abhak-Liste. Konten und erwartete Einnahmen privat (gelb),
  // Ausgaben privat (rot), Geschäftlich mit offenen Rechnungen (gelb), Ausgaben geschäftlich (rot), Rücklagen und
  // Vermögen (grün), offene Rechnungen (orange). Konto → Block: fmeta acct.blk ('p' privat, 'b' geschäftlich,
  // 'r' Rücklagen), sonst nach dem Namen geraten. Offene Rechnungen und „Noch zu schreiben“ (netto) von Hand:
  // fmeta {id: 'ms-open', type: 'mopen', inv, todo: [{n, a (Cent)}]}, gelten über den Monat hinaus, bis sie gelöscht werden.
  // Bankabruf schreibt Umlaute aus („KlassikGeschaeftskonto“), Finanzguru nicht
  const BIZ_ACC = /commerz|amex|american express|gesch(ä|ae)ft|business/i;
  const SAVE_ACC = /spar|depot|invest|generation|spaß|spass|immo|rücklag|ruecklag|weiterbild|spende|tagesgeld|steuer/i;
  const MS_BLOCKS = [['p', 'Privat'], ['b', 'Geschäftlich'], ['r', 'Rücklagen & Vermögen']];
  const acctBlock = (acc, meta) => {
    if (meta[acc] && meta[acc].blk) return meta[acc].blk;
    const name = `${acc} ${(meta[acc] && meta[acc].label) || ''}`;
    return LOAN_ACC.test(name) ? 'r' : BIZ_ACC.test(name) ? 'b' : SAVE_ACC.test(name) ? 'r' : 'p';
  };
  const msOpen = () => { const m = S.fmeta.find(x => x.id === 'ms-open') || {}; return { inv: m.inv || [], todo: m.todo || [] }; };
  const MS_LISTS = [['inv', 'Offene Rechnungen'], ['todo', 'Noch zu schreiben']];

  // Zahlungsplan eines Kredits: die nächsten n Abbuchungen ab heute mit Zins- und Tilgungsanteil
  function loanSchedule(l, n) {
    const now = loanAt(l, todayISO()) || { bal: l.principal, date: l.start };
    const day = l.day || +l.start.slice(8, 10);
    const base = now.date > todayISO() ? now.date : todayISO();
    let bal = now.bal, y = +base.slice(0, 4), m = +base.slice(5, 7) - 1;
    const out = [];
    for (let i = 0; i < 24 && out.length < n && bal > 0; i++, m++) {
      if (m > 11) { m = 0; y++; }
      const d = `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())).padStart(2, '0')}`;
      if (d <= base || d <= l.start) continue;
      const zins = Math.round(bal * (l.rate || 0) / 1200), tilg = Math.min(bal, (l.payment || 0) - zins);
      bal = Math.max(0, bal - tilg);
      out.push({ date: d, zins, tilg, bal });
    }
    return out;
  }
  // Zinsen bis zum Ende bei gleicher Rate
  function loanInterestLeft(l) {
    let bal = (loanAt(l, todayISO()) || { bal: l.principal }).bal, sum = 0;
    for (let i = 0; i < 720 && bal > 0; i++) { const z = Math.round(bal * (l.rate || 0) / 1200); if (z >= l.payment) return null; sum += z; bal = Math.max(0, bal + z - l.payment); }
    return sum;
  }

  // Vertrag je Kredit (z. B. Google-Drive-Link), nach Name: fmeta {id: 'ld-<Name>', type: 'loandoc', name, url}
  const loanDoc = name => (S.fmeta.find(m => m.type === 'loandoc' && m.name === name && m.url) || {}).url || '';
  function docChips(name) {
    const url = loanDoc(name);
    if (ui.docOpen === name) return `<form class="fin-split" data-fin-form="loandoc" data-name="${esc(name)}"><input name="url" type="url" inputmode="url" placeholder="Link zum Vertrag, z. B. https://drive.google.com/…" value="${esc(url)}" style="flex:1 1 260px"><button class="btn small">Speichern</button>${url ? '<button type="button" class="btn ghost small" data-fin="doc-del">Link entfernen</button>' : ''}<button type="button" class="btn ghost small" data-fin="doc-close">Abbrechen</button></form>`;
    return url ? `<a class="chip fin-doc" href="${esc(url)}" target="_blank" rel="noopener">${ms('description')} Vertrag öffnen</a><button class="chip" data-fin="doc-open" data-name="${esc(name)}">Link ändern</button>`
      : `<button class="chip" data-fin="doc-open" data-name="${esc(name)}">${ms('link')} Vertrag verlinken</button>`;
  }

  // ---------- Kredite (eigener Bereich) ----------
  // Kredite mit Tilgungsplan, dazu Kredite ohne Plan (Kreditkonten aus Finanzguru, negative Sachwerte) mit „Plan anlegen“.
  function loansView(w) {
    const all = loanEntries();
    const planned = new Set(all.map(l => l.name));
    // abbezahlte Kredite (Restschuld heute 0) stehen nicht mehr in der Liste
    const loans = all.filter(l => { const r = loanAt(l, todayISO()); return !r || r.bal > 0; });
    const de = v => (v / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmt = d => new Date(d).toLocaleDateString('de-DE');
    const mon = d => { const x = new Date(d); return `${MONTHS_LONG[x.getMonth()]} ${x.getFullYear()}`; };
    const pct = r => String(r).replace('.', ',');
    const without = [
      ...Object.entries(w.acc).filter(([n, a]) => LOAN_ACC.test(n) && a.bal < 0).map(([n, a]) => ({ name: acctLabel(n, acctMeta()), bal: -a.bal, date: a.date, acc: true })),
      ...Object.entries(w.assets).filter(([n, a]) => a.amount < 0 && !a.deposit && !planned.has(n)).map(([n, a]) => ({ name: n, bal: -a.amount, date: a.date })),
    ].filter(x => !planned.has(x.name));
    const now = loans.map(l => ({ l, r: loanAt(l, todayISO()) || { bal: l.principal, date: l.start }, next: loanSchedule(l, 12) }));
    const total = now.reduce((s, x) => s + x.r.bal, 0) + without.reduce((s, x) => s + x.bal, 0);
    const rates = loans.reduce((s, l) => s + (l.payment || 0), 0);
    const zinsM = now.reduce((s, x) => s + (x.next[0] ? x.next[0].zins : 0), 0);
    const tilgM = now.reduce((s, x) => s + (x.next[0] ? x.next[0].tilg : 0), 0);
    const pre = ui.loanNew || {};
    const edit = ui.loanEdit ? loans.find(l => l.id === ui.loanEdit) : null;
    const v = edit || { name: pre.name || '', principal: pre.principal || '', rate: '', payment: '', day: '', start: todayISO() };
    const names = [...new Set(without.map(x => x.name))];
    return `<section class="fin-kpis">
        <div><span>Restschuld gesamt</span><b class="bad">${eur(-total)}</b><small>alle Kredite und Finanzierungen</small></div>
        <div><span>Monatsraten</span><b>${eur(rates)}</b><small>Kredite mit Tilgungsplan</small></div>
        <div><span>Davon Zinsen</span><b>${eur(zinsM)}</b><small>nächste Abbuchungen</small></div>
        <div><span>Davon Tilgung</span><b class="ok">${eur(tilgM)}</b><small>so viel weniger Schulden</small></div>
      </section>
      ${now.map(({ l, r, next }) => { const end = loanEnd(l), zl = loanInterestLeft(l);
        return `<section class="set fin-loan">
          <header class="fin-loan-head"><div><h3>${esc(l.name)}</h3><small>${pct(l.rate)} % Sollzins${l.eff ? ` (${pct(l.eff)} % effektiv)` : ''} · Rate ${eur(l.payment)} am ${l.day || +l.start.slice(8, 10)}. · Stand ${fmt(r.date)}</small></div><b class="neg">${eur(-r.bal)}</b></header>
          <div class="fin-loan-facts"><span>${end ? `Abbezahlt <b>${mon(end)}</b>` : '<b class="neg">Rate deckt die Zinsen nicht</b>'}</span>${zl != null ? `<span>Zinsen bis dahin <b>${eur(zl)}</b></span>` : ''}${next[0] ? `<span>Nächste Rate ${fmt(next[0].date)}: <b>${eur(next[0].zins)}</b> Zinsen, <b>${eur(next[0].tilg)}</b> Tilgung</span>` : ''}</div>
          ${next.length ? `<details><summary>Zahlungsplan nächste ${next.length} Monate</summary><div class="ct-table fin-table"><table><thead><tr><th>Datum</th><th>Zinsen</th><th>Tilgung</th><th>Restschuld danach</th></tr></thead><tbody>
            ${next.map(x => `<tr><th>${fmt(x.date)}</th><td>${eur(x.zins)}</td><td>${eur(x.tilg)}</td><td>${eur(-x.bal)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
          <div class="row-btns left">${docChips(l.name)}<button class="chip" data-fin="loan-edit" data-id="${esc(l.id)}">Ändern / Sondertilgung</button><button class="chip" data-fin="loan-paid" data-id="${esc(l.id)}">Komplett abbezahlt</button><button class="chip" data-fin="loan-del" data-id="${esc(l.id)}">Plan löschen</button></div>
          ${ui.loanPaid === l.id ? `<form class="fin-split" data-fin-form="loan-paid" data-id="${esc(l.id)}"><span>Abgelöst am</span><input name="date" type="date" value="${todayISO()}" required><button class="btn small">Kredit abschließen</button><button type="button" class="btn ghost small" data-fin="loan-cancel">Abbrechen</button><p class="hint">Bis zu diesem Tag rechnet die App den Kredit wie bisher, ab dann ist er weg: nicht mehr bei den Krediten und nicht mehr im Vermögen. Frühere Monate behalten ihre Werte.</p></form>` : ''}
        </section>`; }).join('')}
      ${without.length ? `<section class="set"><h3>Ohne Tilgungsplan</h3><p class="hint">Diese Kredite stehen mit dem letzten bekannten Wert drin (Finanzguru-Datei oder von Hand). Mit einem Plan rechnet die App sie jeden Monat selbst weiter.</p>
        ${without.map(x => `<div class="ms-row"><span>${esc(x.name)}<small>${x.acc ? 'Kreditkonto' : 'von Hand'} · Stand ${fmt(x.date)}</small></span><b class="neg">${eur(-x.bal)}</b><button class="chip" data-fin="loan-new" data-name="${esc(x.name)}" data-v="${x.bal}">Plan anlegen</button></div><div class="row-btns left fin-doc-row">${docChips(x.name)}</div>`).join('')}</section>` : ''}
      <section class="set" id="fin-loan-form"><h3>${edit ? `„${esc(edit.name)}“ ändern` : 'Neuer Tilgungsplan'}</h3>
        <p class="hint">Restschuld, Sollzins und Monatsrate eintragen (alles steht im Vertrag bzw. auf dem Kontoauszug). Gerechnet wird mit dem Sollzins: Monatszinsen = Restschuld × Sollzins ÷ 12, der Rest der Rate ist Tilgung – so rechnet auch die Bank. Den effektiven Jahreszins kannst du zur Info dazuschreiben; er ist etwas höher, weil er die monatliche Verzinsung und Gebühren enthält. Ab dem Datum zieht die App an jedem Abbuchungstag die Tilgung ab. Nach einer Sondertilgung hier die neue Restschuld mit heutigem Datum eintragen.</p>
        <form class="fin-split" data-fin-form="loan"${edit ? ` data-id="${esc(edit.id)}"` : ''}>
          <datalist id="fin-loan-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          <input name="name" list="fin-loan-names" placeholder="Name, z. B. Kredit Wohnung" value="${esc(v.name)}" required>
          <input name="principal" inputmode="decimal" placeholder="Restschuld" value="${v.principal ? de(edit ? (loanAt(edit, todayISO()) || { bal: edit.principal }).bal : v.principal) : ''}" required>
          <span>am</span><input name="start" type="date" value="${esc(edit ? todayISO() : v.start)}" required>
          <input name="rate" inputmode="decimal" placeholder="Sollzins % p. a." title="Sollzins (gebundener Sollzins / Nominalzins) laut Vertrag – damit rechnet die Bank die Monatszinsen" value="${v.rate !== '' ? pct(v.rate) : ''}" required>
          <input name="eff" inputmode="decimal" placeholder="Effektivzins % (optional)" title="Effektiver Jahreszins laut Vertrag – nur zur Info, gerechnet wird mit dem Sollzins" value="${v.eff ? pct(v.eff) : ''}">
          <input name="payment" inputmode="decimal" placeholder="Monatsrate" value="${v.payment ? de(v.payment) : ''}" required>
          <input name="day" inputmode="numeric" placeholder="Abbuchungstag" value="${v.day || ''}">
          <button class="btn small">${edit ? 'Speichern' : 'Plan anlegen'}</button>${edit || ui.loanNew ? '<button type="button" class="btn ghost small" data-fin="loan-cancel">Abbrechen</button>' : ''}
        </form></section>`;
  }

  function sheetView(items, w, meta, openOf, sh) {
    const accs = Object.entries(w.acc).filter(([, a]) => a.bal);
    const blk = b => accs.filter(([n]) => acctBlock(n, meta) === b).sort((x, y) => y[1].bal - x[1].bal);
    const sumAcc = list => list.reduce((s, [, a]) => s + a.bal, 0);
    const posts = gs => items.filter(it => gs.includes(it.g)).sort((a, b) => a.done - b.done || b.amount - a.amount);
    const openSum = list => list.reduce((s, it) => s + openOf(it), 0);
    const row = (label, v, sub = '', cls = '') => `<div class="ms-row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b class="${v < 0 ? 'neg' : ''}">${eur(v)}</b></div>`;
    const fmtD = d => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
    // Haus, Wohnung, Autos, Depot, Kredite ohne Bankabruf: Wert direkt hier ändern (neuer Eintrag mit heutigem Datum)
    const assetRow = ([n, a]) => a.deposit ? row(esc(n), a.amount, 'aus der Vermietung') : `<div class="ms-row"><span>${esc(n)}<small>${a.loan ? `Tilgungsplan · Rate ${eur(a.loan.payment)} · ${String(a.loan.rate).replace('.', ',')} % · ` : ''}${fmtD(a.date)}</small></span>
      <input type="text" inputmode="decimal" class="ms-bal${a.amount < 0 ? ' neg' : ''}" data-fin="ms-asset" data-name="${esc(n)}" value="${(a.amount / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}" title="Wert ändern (Schulden mit Minus)" aria-label="Wert ${esc(n)}"></div>`;
    const accRow = ([n, a]) => `<div class="ms-row"><span>${esc(acctLabel(n, meta))}<small>${a.manual ? 'von Hand ' : ''}${fmtD(a.date)}</small></span>
      <input type="text" inputmode="decimal" class="ms-bal${a.bal < 0 ? ' neg' : ''}" data-fin="ms-bal" data-acc="${esc(n)}" value="${(a.bal / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}" title="Kontostand von Hand ändern" aria-label="Kontostand ${esc(acctLabel(n, meta))}"></div>`;
    const postRow = it => row(esc(it.name), it.amount, it.done ? '✓ erledigt' : it.spent != null ? `${eur(it.spent)} verbraucht` : 'offen', it.done ? 'done' : 'open');
    const card = (cls, title, total, body, totalLabel = '') => `<section class="ms-card ms-${cls}"><header><h3>${title}</h3><b${totalLabel ? ` title="${totalLabel}"` : ''}>${eur(total)}</b></header>${body || '<p class="ms-empty">Nichts eingetragen</p>'}</section>`;

    const p = blk('p'), b = blk('b'), r = blk('r');
    const inP = posts(['in']), outP = posts(['out', 'save']), bizP = posts(['biz']);
    const o = msOpen();
    const inv = o.inv.reduce((s, x) => s + (x.a || 0), 0), todo = o.todo.reduce((s, x) => s + (x.a || 0), 0);
    const net = inv + todo;
    const assets = Object.entries(w.assets).filter(([, a]) => a.amount).sort((x, y) => y[1].amount - x[1].amount);
    const editList = ([l, label]) => {
      const rows = [...o[l], ...Array((ui.msExtra || {})[l] || 0).fill({ n: '', a: 0 })];
      return `<div class="ms-list" data-l="${l}"><h4>${label}</h4>${rows.map((x, i) => `<div class="ms-row ms-edit" data-i="${i}"><input type="text" data-ms="n" value="${esc(x.n)}" placeholder="Kunde" aria-label="${label}: Name">
        <input type="text" inputmode="decimal" data-ms="a" value="${x.a ? (x.a / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}" placeholder="0,00" aria-label="${label}: Betrag netto${x.n ? ` ${esc(x.n)}` : ''}">
        <button class="mp-x" data-fin="ms-del" aria-label="Zeile ${esc(x.n)} löschen">×</button></div>`).join('')}
        <button class="mp-add" data-fin="ms-add" data-l="${l}">＋ Zeile</button></div>`;
    };

    return `<div class="ms-grid">
      ${card('y', 'Einnahmen privat', sh.privat, p.map(accRow).join('') + inP.map(postRow).join(''), 'Kontostände + noch erwartete Einnahmen')}
      ${card('r', 'Ausgaben privat', openSum(outP), outP.map(postRow).join(''), 'noch offen')}
      ${card('y', 'Einnahmen geschäftlich', sh.biz, b.map(accRow).join('') + (net ? row('Offene Rechnungen netto', net) + row(`Voraussichtliche Steuer (${sh.taxLabel})`, -sh.taxRes, `auf ${eur(sh.taxBase)} Gewinn: Rechnungen − offene Geschäftsausgaben`) : '') + (sh.rentTax ? row(sh.rentTax > 0 ? 'Steuer auf Mieteinkünfte im Monat' : 'Steuerersparnis Vermietung im Monat', -sh.rentTax, `≈ ${sh.rentLabel} auf ${eur(sh.vv)} Überschuss, aufs Steuerkonto`) : ''), 'Kontostände + offene Rechnungen − Steuer')}
      ${card('r', 'Ausgaben geschäftlich', openSum(bizP), bizP.map(postRow).join(''), 'noch offen')}
      ${card('g wide', 'Rücklagen & Vermögen', sumAcc(r) + assets.reduce((s, [, a]) => s + a.amount, 0), r.map(accRow).join('') + assets.map(assetRow).join('') + row('Vermögen gesamt', w.total, '', 'tot'))}
      ${(() => {
        const d = Object.entries(debts()).filter(([, o]) => o.open);
        return d.length ? card('v wide', 'Offen bei anderen (geteilte Ausgaben)', d.reduce((s, [, o]) => s + o.open, 0),
          d.map(([n, o]) => row(`${esc(n)} ${o.open > 0 ? 'schuldet dir' : 'bekommt von dir'}`, Math.abs(o.open), `${o.items.length} ${o.items.length === 1 ? 'Posten' : 'Posten'}`)).join('')) : '';
      })()}
      <section class="ms-card ms-o wide"><header><h3>Offene Rechnungen</h3><b>${eur(net)}</b></header>
        <div class="ms-open">${MS_LISTS.map(editList).join('')}</div>
        ${net ? `<div class="ms-calc">${row('Netto', net)}${row(`+ USt ${Math.round(UST_RATE * 100)} %`, Math.round(net * UST_RATE))}${row('Gesamt brutto', Math.round(net * (1 + UST_RATE)), '', 'tot')}${row(`− Steuer-Rücklage (${sh.taxLabel})`, -sh.taxRes, `auf ${eur(sh.taxBase)} Gewinn`)}${row('Bleibt nach Steuer', net - sh.taxRes, '', 'tot')}</div>` : ''}
      </section>
    </div>
    ${accs.length ? `<details class="set fin-assets ms-assign"${ui.msAssignOpen ? ' open' : ''}><summary>Konten den Blöcken zuordnen</summary>
      <div class="ms-assign-list">${accs.map(([n]) => `<label><span>${esc(acctLabel(n, meta))}</span><select data-fin="ms-blk" data-acc="${esc(n)}">${MS_BLOCKS.map(([k, l]) => `<option value="${k}"${acctBlock(n, meta) === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="hint">Konto ohne Buchungen (z. B. Geldbeutel, Rücklagen bar) von Hand dazunehmen:</p>
      <form class="ms-newacc" data-fin-form="ms-acc"><input name="name" placeholder="Name" required><select name="blk">${MS_BLOCKS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><input name="bal" inputmode="decimal" placeholder="Stand" required><button class="btn small">Hinzufügen</button></form></details>` : ''}`;
  }

  function monthView(tx, counted, index, meta) {
    const today = todayISO();
    const key = today.slice(0, 7);
    const { items, inMonth } = monthStatus(key, tx);
    // letzter bekannter Kontostand, auch wenn die Bank schon mit späterem Datum gebucht hat (z. B. Amex-Abbuchung)
    const w = worthAt(index, '9999-12-31', meta);
    const last = inMonth.reduce((m, t) => (t.date > m ? t.date : m), '');
    const lastAny = tx.reduce((m, t) => (t.date > m ? t.date : m), '');
    // offen: nicht abgehakte Posten; bei variablen nur der noch nicht verbrauchte Rest
    const openOf = it => (it.done ? 0 : it.spent != null ? Math.max(0, it.amount - it.spent) : it.amount);
    const sumG = (gs, f) => items.filter(it => gs.includes(it.g)).reduce((s, it) => s + f(it), 0);
    const openOut = sumG(['out', 'biz', 'save'], openOf);
    const openIn = sumG(['in'], openOf);
    const planOut = sumG(['out', 'biz', 'save'], it => it.amount);
    const doneOut = planOut - openOut;
    // Frei verfügbar = was wirklich auf den Konten liegt (privat + geschäftlich, ohne Rücklagen); erwartet = feste Einnahmen + offene Rechnungen netto − geschäftliche Ausgaben − Steuer
    const accSum = b => Object.entries(w.acc).reduce((s, [n, a]) => s + (acctBlock(n, meta) === b ? a.bal : 0), 0);
    const o = msOpen();
    const net = [...o.inv, ...o.todo].reduce((s, x) => s + (x.a || 0), 0);
    const openBiz = sumG(['biz'], openOf);
    const st = sheetTax(counted, net - openBiz);
    const sh = { ...st, privat: accSum('p') + openIn, biz: accSum('b') + net - st.taxRes - st.rentTax };
    const free = accSum('p') + accSum('b');
    const openPriv = sumG(['out', 'save'], openOf);
    const expected = openIn + net - openBiz - st.taxRes - st.rentTax;
    const left = free + expected - openPriv;
    // Vergleich nur über die Konten: offene Rechnungen und Steuer früherer Monate sind nicht gespeichert
    const prevKey = addMonthsKey(key, -1);
    const prevW = worthAt(index, monthEnd(+prevKey.slice(0, 4), +prevKey.slice(5, 7) - 1), meta);
    const prevAcc = Object.entries(prevW.acc).filter(([n]) => ['p', 'b'].includes(acctBlock(n, meta)));
    const endPrev = prevAcc.length ? prevAcc.reduce((s, [, a]) => s + a.bal, 0) : null;
    const delta = (label, v, sub) => `<div><span>${label}</span><b class="${v < 0 ? 'bad' : 'ok'}">${v > 0 ? '+' : ''}${eur(v)}</b><small>${sub}</small></div>`;
    const fmtD = d => new Date(d).toLocaleDateString('de-DE');
    // Woraus sich ein Verbrauch zusammensetzt: Buchungen der Kategorie (mit Kategorie zum Ändern) und zugeordnete Buchungen
    const catOptions = cur => `<option value="">Ohne Kategorie</option>${GROUPS.map(([g, label]) => `<optgroup label="${label}">${CATS.filter(c => c.g === g).map(c => `<option${c.name === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}`;
    const txList = it => {
      const list = [...it.catTx, ...it.links.filter(t => !it.catTx.includes(t))].sort((a, b) => a.date.localeCompare(b.date));
      if (!list.length) return '';
      return `<details class="fin-mtxs"><summary>${list.length} ${list.length === 1 ? 'Buchung' : 'Buchungen'}${it.cat ? ` aus „${esc(it.cat.name)}“` : ''}</summary>
        ${list.map(t => `<div class="fin-mtx" data-id="${esc(t.id)}"><span>${fmtD(t.paid || t.date)}</span><span class="fin-mtx-who">${esc(t.payee || t.text || 'Buchung')}${t.account ? `<small>${esc(t.account)}</small>` : ''}</span><b>${eur(-t.amount)}</b>
          <span class="fin-mtx-act">${it.catTx.includes(t) ? `<select data-fin="cat" aria-label="Kategorie von ${esc(t.payee || 'Buchung')}">${catOptions(t.cat)}</select>` : '<small>zugeordnet</small>'}<button class="chip" data-fin="dup" title="Diese Buchung ist doppelt – ausblenden">Doppelt</button></span></div>`).join('')}
        ${it.cat ? '<p class="hint">Gehört eine Buchung nicht dazu, gib ihr eine andere Kategorie. Für dieselbe Firma künftig immer: in der Übersicht „Immer so“.</p>' : ''}</details>`;
    };
    const row = it => {
      const status = it.manual
        ? (it.done ? 'von Hand abgehakt' : 'von Hand offen')
        : it.hit ? `${it.g === 'in' ? 'eingegangen' : 'abgebucht'} ${fmtD(it.hit.date)} · ${eur(Math.abs(it.hit.amount))} · ${esc(it.hit.payee || it.hit.text || '')}`
          : it.spent != null ? `verbraucht ${eur(it.spent)} von ${eur(it.amount)} · noch ${eur(Math.max(0, it.amount - it.spent))}`
            : 'offen';
      const pct = it.spent != null && !it.done ? Math.min(100, Math.round((it.spent / Math.max(1, it.amount)) * 100)) : null;
      const extra = it.variable && !it.done ? `<span class="fin-spend">
          ${[...it.links.map(t => `<span class="fin-tag">${esc(t.payee || t.text || 'Buchung')} ${eur(-t.amount)}</span>`), ...it.spends.map(m => `<span class="fin-tag">${esc(m.note || 'von Hand')} ${eur(m.amount)} <button class="fin-x" data-fin="mspend-del" data-id="${esc(m.id)}" aria-label="Betrag löschen">×</button></span>`)].join('')}
          <input type="text" inputmode="decimal" placeholder="Betrag" data-k="spend" aria-label="Betrag von Hand für ${esc(it.name)}"><input type="text" placeholder="wofür (optional)" data-k="note" aria-label="Notiz">
          <button class="btn small" data-fin="mspend-add" data-ref="${esc(it.id)}" data-month="${key}">＋ eintragen</button></span>` : '';
      return `<div class="fin-mrow${it.done ? ' done' : ''}">
        <input type="checkbox" data-fin="mcheck" data-ref="${esc(it.id)}" data-month="${key}" ${it.done ? 'checked' : ''} aria-label="${esc(it.name)} erledigt">
        <span class="fin-main"><b>${esc(it.name)}${it.plan ? ' <small class="fin-tag">geplant</small>' : ''}${it.every && it.every !== 'month' ? ` <small class="fin-tag">${EVERY[it.every][0]}</small>` : ''}</b><small>${status}</small>
        ${pct !== null ? `<i class="fin-bar"><i style="width:${pct}%" class="${it.spent > it.amount ? 'over' : ''}"></i></i>` : ''}${extra}${txList(it)}</span>
        <span class="fin-amt ${it.g === 'in' ? 'pos' : ''}"><input type="text" inputmode="decimal" class="ms-bal fin-amt-in" data-fin="mamount" data-ref="${esc(it.id)}" data-month="${key}" value="${(it.amount / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €" title="Betrag nur für diesen Monat ändern" aria-label="Betrag ${esc(it.name)} nur für diesen Monat">${it.override ? `<small>sonst ${eur(it.base)} <button class="fin-x" data-fin="mamount-reset" data-ref="${esc(it.id)}" data-month="${key}" aria-label="Wieder ${eur(it.base)}" title="Wieder normaler Betrag">×</button></small>` : ''}</span></div>`;
    };
    const groups = [['in', 'Einnahmen'], ['out', 'Ausgaben privat'], ['biz', 'Ausgaben geschäftlich'], ['save', 'Sparen & Anlegen']].map(([g, label]) => {
      const list = items.filter(it => it.g === g).sort((a, b) => a.done - b.done || b.amount - a.amount);
      if (!list.length) return '';
      const n = list.filter(it => it.done).length;
      return `<h3 class="fin-sub">${label} · ${n} von ${list.length} erledigt · offen ${eur(list.reduce((s, it) => s + openOf(it), 0))}</h3><div class="list fin-mlist">${list.map(row).join('')}</div>`;
    }).join('');
    const ignored = new Set(S.fmeta.filter(m => m.type === 'mignore' && m.month === key).map(m => m.tx));
    const unmatched = inMonth.filter(t => t.amount < 0 && !ignored.has(t.id) && !items.some(it => (it.hit && it.hit.id === t.id) || (it.cat && it.cat.name === t.cat) || it.links.some(l => l.id === t.id)) && t.g !== 'skip' && t.g !== 'prop').sort((a, b) => a.amount - b.amount).slice(0, 20);
    return `<h2 class="ct-h">${MONTHS_LONG[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}</h2>
      <section class="fin-kpis fin-worth">
        <div><span>Frei verfügbar heute</span><b>${eur(free)}</b><small>Konten privat + geschäftlich, ohne Rücklagen</small></div>
        ${endPrev != null ? delta(`Seit Ende ${MONTHS_LONG[+prevKey.slice(5, 7) - 1]}`, free - endPrev, `vorher ${eur(endPrev)}`) : ''}
      </section>
      <section class="fin-kpis fin-four">
        <div><span>Schon abgebucht</span><b>${eur(doneOut)}</b><small>von ${eur(planOut)} geplant</small></div>
        <div><span>Noch offen</span><b class="${openPriv ? 'bad' : 'ok'}">${eur(openPriv)}</b><small>private Ausgaben bis Monatsende</small></div>
        <div><span>Noch erwartet</span><b>${eur(expected)}</b><small>Einnahmen − geschäftliche Ausgaben − Steuer</small></div>
        <div><span>Übrig zum Monatsende</span><b class="${left >= 0 ? 'ok' : 'bad'}">${eur(left)}</b><small>frei + erwartet − offen</small></div>
      </section>
      ${sheetView(items, w, meta, openOf, sh)}
      <h2 class="ct-h ms-h">Abhaken und abgleichen</h2>
      <p class="hint">${last ? `Abgleich mit den Buchungen bis ${fmtD(last)}.` : `Für ${MONTHS_LONG[+key.slice(5, 7) - 1]} sind noch keine Buchungen eingelesen${lastAny ? ` (letzte vom ${fmtD(lastAny)})` : ''}.`} ${bankCfg() && bankCfg().key ? 'Die Buchungen kommen automatisch per Bankabruf aus dem CRM.' : 'Für einen frischen Stand den Finanzguru-Export unter Übersicht → „Datei einlesen“ laden oder unter Übersicht den automatischen Bankabruf einrichten.'} Erkannt wird über ein Suchwort (in den Standard-Ausgaben unter Vorschau) oder den Namen und den Betrag; was nicht erkannt wird, hakst du von Hand ab. Am 1. beginnt jeder Monat wieder offen.</p>
      ${items.length ? groups : `<section class="set"><p class="hint">Noch keine Standard-Posten. Unter Finanzen → Vorschau → „Standard-Ausgaben pro Monat“ anlegen.</p></section>`}
      ${unmatched.length ? `<details class="set fin-assets" open><summary>Ausgaben diesen Monat ohne Standard-Posten (${unmatched.length})</summary>
        <p class="hint">Einem Posten oben zuordnen (er gilt dann als abgebucht und wird nächsten Monat von selbst erkannt), direkt als neuen Standard-Posten übernehmen oder als einmalige Ausgabe ausblenden. Versehentlich angelegte Standard-Posten löschst du unter Vorschau → Standard-Ausgaben mit dem Papierkorb.</p>
        <div class="list">${unmatched.map(t => `<div class="fin-row fin-unm"><div class="fin-main"><b>${esc(t.payee || t.text || 'Ohne Namen')}</b><small>${fmtD(t.date)}${t.cat ? ' · ' + esc(t.cat) : ''}</small></div><b class="fin-amt neg">${eur(t.amount)}</b>
          <select data-fin="assign" data-tx="${esc(t.id)}" data-month="${key}" aria-label="Buchung zuordnen"><option value="">Zuordnen …</option><option value="ignore">Einmalig – ausblenden</option>
            <optgroup label="Als neuer Standard-Posten"><option value="new:out">＋ privat</option><option value="new:biz">＋ geschäftlich</option><option value="new:save">＋ Sparen & Anlegen</option></optgroup>
            ${items.filter(it => it.g !== 'in' && !it.hit).length ? `<optgroup label="Zu offenem Posten">${items.filter(it => it.g !== 'in' && !it.hit).map(it => `<option value="${esc(it.id)}">${esc(it.name)} (${eur(it.amount)})</option>`).join('')}</optgroup>` : ''}
          </select></div>`).join('')}</div></details>` : ''}`;
  }

  // ---------- Monatsplanung ----------
  // Wie das Monatsblatt in Numbers: pro Monat vier Listen (Einnahmen privat, Ausgaben privat, Einnahmen geschäftlich
  // netto, Ausgaben geschäftlich) mit Name und Betrag, unten rechnet es Gewinn, Steuern und was übrig bleibt.
  // Daten: fmeta {id: 'mp-YYYY-MM', type: 'mplan', month, lists: {pin, pout, bin, bout: [{n, a (Cent)}]}}.
  // Ein Monat ohne eigenes Blatt zeigt als Vorlage eine Kopie des letzten Monats davor (sonst die Standard-Ausgaben);
  // gespeichert wird er mit der ersten Änderung.
  const MP_LISTS = [['pin', 'Einnahmen privat'], ['pout', 'Ausgaben privat'], ['bin', 'Einnahmen geschäftlich (netto)'], ['bout', 'Ausgaben geschäftlich']];
  const mpSaved = key => S.fmeta.find(m => m.id === `mp-${key}` && m.type === 'mplan');
  // u: letzter Monat einer Zeile (aus »), Vorlagen späterer Monate lassen sie weg
  const mpClone = (lists, key) => Object.fromEntries(MP_LISTS.map(([l]) => [l, ((lists || {})[l] || []).filter(r => !key || !r.u || r.u >= key).map(r => ({ n: r.n, a: r.a, ...(r.u ? { u: r.u } : {}) }))]));
  function mpSheet(key) {
    const own = mpSaved(key);
    if (own) return { saved: true, lists: mpClone(own.lists) };
    const prev = S.fmeta.filter(m => m.type === 'mplan' && m.month < key).sort((a, b) => b.month.localeCompare(a.month))[0];
    if (prev) return { saved: false, from: prev.month, lists: mpClone(prev.lists, key) };
    // erstes Blatt: aus den Standard-Ausgaben (fällige seltene Posten mit ganzem Betrag)
    const b = budgetEntries().filter(x => dueInMonth(x, key));
    const pick = gs => b.filter(x => gs.includes(x.g)).sort((x, y) => y.amount - x.amount).map(x => ({ n: x.name, a: x.amount }));
    return { saved: false, from: null, lists: { pin: pick(['in']), pout: pick(['out', 'save']), bin: [], bout: pick(['biz']) } };
  }
  // Einkünfte aus Vermietung für die Steuer, gerechnet wie in der Vermietungs-App (fmeta robj/rten/rcost): je Immobilie
  // Kaltmiete der aktuellen Mieter − Kosten, die der Vermieter selbst trägt (alle Kosten, neuester Jahreswert je Kostenart,
  // ÷ 12, minus der umlagefähige Anteil der Mieter nach Umlageschlüssel) − Zinsen der verknüpften Kredite − AfA ÷ 12.
  // Die Nebenkosten-Vorauszahlung läuft durch (Guthaben/Nachzahlung des Mieters) und zählt nicht. Steuer darauf mit dem Steuersatz aus der Vermietungs-App (vm-settings.taxRate, Standard 42 %);
  // negativ = Steuerersparnis. null, solange keine Immobilie angelegt ist.
  function rentalMonth() {
    const objs = S.fmeta.filter(m => m.type === 'robj');
    if (!objs.length) return null;
    const iso = todayISO();
    const fold = x => String(x || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
    let vv = 0;
    for (const o of objs) {
      const tens = S.fmeta.filter(m => m.type === 'rten' && m.obj === o.id && (m.start || '0000') <= iso && (!m.end || m.end >= iso));
      const cold = tens.reduce((sum, t) => {
        const st = (t.steps || []).slice().sort((a, b) => a.from.localeCompare(b.from));
        let cur = null; for (const x of st) if (x.from <= iso) cur = x;
        cur = cur || st[0];
        return sum + (cur ? cur.cold || 0 : 0);
      }, 0);
      const by = {}, ul = {};
      const pct = c => c.umlage === false ? 0 : c.pct == null ? 100 : +c.pct;
      for (const c of S.fmeta.filter(m => m.type === 'rcost' && m.obj === o.id)) {
        const k = fold(c.name), e = by[k] = by[k] || {}; e[c.year] = (e[c.year] || 0) + (c.amount || 0);
        if (pct(c) > 0) { const u = ul[k] = ul[k] || {}; (u[c.year] = u[c.year] || { a: 0, key: c.key }).a += Math.round((c.amount || 0) * pct(c) / 100); }
      }
      const latest = e => e[Math.max(...Object.keys(e).map(Number))];
      const cost = Math.round(Object.values(by).reduce((sum, e) => sum + latest(e), 0) / 12);
      // Anteil der Mieter (Umlageschlüssel wie in der Vermietungs-App)
      const share = (key, t) => {
        const tot = key === 'area' ? +o.area || 0 : key === 'persons' ? +o.persons || 0 : 0, mine = key === 'area' ? +t.area || tot : key === 'persons' ? +t.persons || tot : 0;
        return key === 'units' ? 1 / Math.max(1, +o.units || 1) : (key === 'area' || key === 'persons') && tot && mine ? Math.min(1, mine / tot) : 1;
      };
      const tenantShare = tens.reduce((sum, t) => sum + Math.round(Object.values(ul).reduce((s2, u) => { const x = latest(u); return s2 + Math.round(x.a * share(x.key, t)); }, 0) / 12), 0);
      const zins = (o.loans || []).map(id => loanEntries().find(l => l.id === id)).filter(Boolean)
        .reduce((sum, l) => { const r = loanAt(l, iso) || { bal: l.principal || 0 }; return sum + Math.min(l.payment || 0, Math.round((r.bal || 0) * (l.rate || 0) / 1200)); }, 0);
      vv += cold - (cost - tenantShare) - zins - Math.round((o.afa || 0) / 12);
    }
    const st = S.fmeta.find(m => m.id === 'vm-settings') || {};
    const rate = st.taxRate == null || st.taxRate === '' ? 42 : +st.taxRate;
    return { vv, rate, tax: Math.round(vv * rate / 100) };
  }
  function mpCalc(lists, ts, fixedRate) {
    const sum = l => (lists[l] || []).reduce((s, r) => s + (r.a || 0), 0);
    const r = { pin: sum('pin'), pout: sum('pout'), bin: sum('bin'), bout: sum('bout') };
    r.profit = r.bin - r.bout;
    if (ts.auto) {
      const t = taxesFor(Math.max(0, r.profit) * 12, ts);
      r.tax = t.total / 12; r.rate = t.rate; r.taxes = t;
    } else { r.tax = Math.max(0, r.profit) * fixedRate; r.rate = fixedRate; }
    const rm = !ts.auto && rentalMonth();
    r.rentTax = rm ? rm.tax : 0; r.rentRate = rm ? rm.rate : 0;
    r.afterTax = r.profit - r.tax;
    r.ust = r.bin * UST_RATE;
    r.left = r.afterTax + r.pin - r.pout - r.rentTax;
    return r;
  }
  // Steuer in der Planung: fester Satz (sicher, Standard 30 %) oder nach Tarif; synchronisiert in fmeta {id: 'mp-settings'}
  const mpSettings = () => ({ mode: 'fix', rate: 30, ...(S.fmeta.find(m => m.id === 'mp-settings') || {}) });
  const mpLabel = key => `${MONTHS_LONG[+key.slice(5, 7) - 1]}${key.slice(0, 4) !== todayISO().slice(0, 4) ? ` ${key.slice(0, 4)}` : ''}`;

  // Steuer-Einstellungen der Planung (auch für den Rückblick in fin-extra.js)
  function mpTax(counted) {
    const ts0 = taxSettings();
    const rmV = rentalMonth();
    const rentAuto = rmV ? rmV.vv * 12 : budgetEntries().filter(b => b.g === 'in').reduce((s, b) => s + perMonth(b), 0) * 12 || profitLast12(counted).rent;
    const ts = { ...ts0, mietgewinn: ts0.mietgewinn == null ? rentAuto : ts0.mietgewinn };
    const ms0 = mpSettings();
    return { ts, tsP: { ...ts, auto: ms0.mode === 'auto' }, rate: ms0.rate / 100, ms0 };
  }
  function planView(counted) {
    const cur = todayISO().slice(0, 7);
    const key = ui.mpMonth || addMonthsKey(cur, 1);
    const { ts, tsP, rate, ms0 } = mpTax(counted);
    const sheet = mpSheet(key);
    const c = mpCalc(sheet.lists, tsP, rate);
    const cT = ms0.mode === 'auto' ? null : mpCalc(sheet.lists, { ...ts, auto: true }, rate); // Vergleich nach Tarif
    // Monatsleiste: 1 Monat zurück bis 10 Monate voraus, jeweils mit „bleibt“
    const first = addMonthsKey(cur, -1 + (ui.mpShift || 0));
    const tabs = Array.from({ length: 12 }, (_, i) => addMonthsKey(first, i)).map(k => {
      const s = mpSheet(k), r = mpCalc(s.lists, tsP, rate);
      return `<button class="mp-tab${k === key ? ' on' : ''}${s.saved ? '' : ' draft'}" data-fin="mp-month" data-m="${k}" aria-pressed="${k === key}"><span>${mpLabel(k)}</span><b class="${r.left < 0 ? 'neg' : ''}">${eur0(r.left)}</b></button>`;
    }).join('');
    const list = ([l, label]) => {
      const rows = [...sheet.lists[l], ...Array((ui.mpExtra || {})[l] || 0).fill({ n: '', a: 0 })];
      return `<section class="mp-card mp-${l}" data-l="${l}"><header><h3>${label}</h3><b>${eur(c[l])}</b></header>
        ${rows.map((r, i) => `<div class="mp-row" data-i="${i}"${r.u ? ` data-u="${r.u}" title="bis ${mpLabel(r.u)}"` : ''}><input type="text" data-mp="n" value="${esc(r.n)}" title="${esc(r.n)}" placeholder="Name" aria-label="${label}: Name">
          <input type="text" inputmode="decimal" data-mp="a" value="${r.a ? (r.a / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}" placeholder="0,00" aria-label="${label}: Betrag${r.n ? ` ${esc(r.n)}` : ''}">
          <button class="mp-x mp-fw" data-fin="mp-forward" title="In die nächsten Monate übernehmen" aria-label="${esc(r.n)} in die nächsten Monate übernehmen">»</button>
          <button class="mp-x" data-fin="mp-del" aria-label="Zeile ${esc(r.n)} löschen">×</button></div>`).join('')}
        <button class="mp-add" data-fin="mp-add">＋ Zeile</button></section>`;
    };
    const line = (label, v, cls = '') => `<div class="mp-sum-row ${cls}"><span>${label}</span><b class="${v < 0 ? 'neg' : ''}">${eur(v)}</b></div>`;
    const p1 = v => (v * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    const taxInfo = c.taxes ? `ESt + Soli ${eur0((c.taxes.est + c.taxes.soli + c.taxes.kist) / 12)} · GewSt ${eur0(c.taxes.gewst / 12)} · Ø ${p1(c.rate)} %`
      : `${ms0.rate} % vom Gewinn${cT && c.profit > 0 ? ` · nach Tarif ${eur0(cT.tax)} (${p1(cT.tax / c.profit)} %), Puffer ${eur0(c.tax - cT.tax)}` : ''}`;
    const taxSwitch = `<div class="mp-taxset"><button class="chip" aria-pressed="${ms0.mode === 'fix'}" data-fin="mp-tax" data-v="fix">fester Satz</button>
      <label class="${ms0.mode === 'fix' ? '' : 'off'}"><input type="text" inputmode="decimal" value="${ms0.rate}" data-fin="mp-rate" aria-label="Steuersatz in Prozent"> %</label>
      <button class="chip" aria-pressed="${ms0.mode === 'auto'}" data-fin="mp-tax" data-v="auto">nach Tarif</button></div>`;
    return `<div class="mp-tabs"><button class="icon-btn" data-fin="mp-shift" data-d="-1" aria-label="Früher">${ms('chevron_left')}</button><div class="mp-tabs-in">${tabs}</div><button class="icon-btn" data-fin="mp-shift" data-d="1" aria-label="Später">${ms('chevron_right')}</button></div>
      <div class="mp-head"><h2 class="ct-h">${MONTHS_LONG[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}</h2>
        ${sheet.saved ? `<button class="btn small ghost" data-fin="mp-reset">Neu vom Vormonat</button>` : `<span class="mp-draft">${sheet.from ? `Vorlage: Kopie von ${mpLabel(sheet.from)}` : 'Vorlage aus den Standard-Ausgaben'} – wird mit der ersten Änderung gespeichert</span><button class="btn small" data-fin="mp-keep">So übernehmen</button>`}</div>
      <div class="mp-grid"><div class="mp-lists">${MP_LISTS.map(list).join('')}</div>
        <section class="mp-card mp-sum"><header><h3>Ergebnis</h3></header>
          ${line('Einnahmen geschäftlich (netto)', c.bin)}
          ${line('− Ausgaben geschäftlich', -c.bout)}
          ${line('Gewinn vor Steuern', c.profit, 'tot')}
          ${line('− Steuern (Rücklage)', -c.tax || 0)}
          ${c.rentTax ? line(c.rentTax > 0 ? `− Steuer auf Mieteinkünfte (≈ ${String(c.rentRate).replace('.', ',')} %)` : `+ Steuerersparnis Vermietung (≈ ${String(c.rentRate).replace('.', ',')} %)`, -c.rentTax) : ''}
          ${taxSwitch}<small class="mp-note">${taxInfo}</small>
          ${line('Gewinn nach Steuern', c.afterTax, 'tot')}
          ${line('+ Einnahmen privat', c.pin)}
          ${line('− Ausgaben privat', -c.pout)}
          ${line('Bleibt übrig', c.left, 'big')}
          <small class="mp-note">Rechnungen brutto ${eur0(c.bin + c.ust)} · davon ${Math.round(UST_RATE * 100)} % USt ${eur0(c.ust)} ans Finanzamt</small>
        </section></div>
      <p class="hint">Einfach Zeilen eintragen, ändern oder mit × löschen – Enter im Betrag macht eine neue Zeile. Geschäftliche Einnahmen netto (ohne USt). Ausgaben mit Plus, eine Minus-Zahl zieht ab (z. B. Mieteinnahme in den privaten Ausgaben). Die private Ausschüttung nicht als Einnahme eintragen, der Gewinn nach Steuern zählt schon. Steuern: fester Satz auf den Gewinn des Monats (sicher) oder nach Tarif 2026 auf den Gewinn ×12 hochgerechnet (Einstellungen dazu unter Vorschau).</p>`;
  }

  function partView(main, part) {
    const all = enriched();
    const tx = all.filter(t => t.kind !== 'summary');
    const sums = all.filter(t => t.kind === 'summary');
    const nm = new Set(sums.map(t => t.date.slice(0, 7)));
    const counted = [...sums, ...tx.filter(t => !nm.has(t.date.slice(0, 7)))];
    const index = balanceIndex(tx), meta = acctMeta();
    const title = part === 'monat' ? 'Aktueller Monat' : part === 'planung' ? 'Monatsplanung' : part === 'kredite' ? 'Kredite' : 'Vorschau';
    const sub = part === 'monat' ? 'Standard-Posten abhaken und abgleichen' : part === 'planung' ? 'Kunden, Ausgaben und Steuern der nächsten Monate' : part === 'kredite' ? 'Restschuld, Tilgungspläne und wann alles abbezahlt ist' : 'Kontostand der nächsten Monate, Standard-Ausgaben und was du verdienen musst';
    main.innerHTML = `<div class="page fin">
      <header class="page-head"><div><h1>${title}</h1><p>${sub}</p></div></header>
      ${ui.msg ? `<p class="fin-msg">${esc(ui.msg)}${ui.undo ? ` <button class="chip" data-fin="undup" data-id="${esc(ui.undo)}">Rückgängig</button>` : ''}</p>` : ''}
      ${part === 'monat' ? monthView(tx, counted, index, meta) : part === 'planung' ? planView(counted) : part === 'kredite' ? loansView(worthAt(index, todayISO(), meta)) : forecastView(counted, index, meta)}
    </div>`;
    if (part === 'planung' && ui.mpFocus) {
      const { l, i, k } = ui.mpFocus;
      ui.mpFocus = null;
      const f = main.querySelector(`.mp-card[data-l="${l}"] .mp-row[data-i="${i}"] [data-mp="${k}"]`);
      if (f) { f.focus(); if (f.select) f.select(); }
    }
    if (part === 'monat' && ui.msFocus) {
      const { l, i, k } = ui.msFocus;
      ui.msFocus = null;
      const f = main.querySelector(`.ms-list[data-l="${l}"] .ms-edit[data-i="${i}"] [data-ms="${k}"]`);
      if (f) { f.focus(); if (f.select) f.select(); }
    }
  }

  function view(main, part) {
    ui.part = part || ui.part || 'uebersicht';
    pullBank(false).then(n => { if (n != null) rerender(); });
    // Übersicht, Jahresübersicht und Vermögen teilen sich die Auswertung, zeigen aber je nur ihren Teil
    if (!['uebersicht', 'jahr', 'vermoegen'].includes(ui.part)) return partView(main, ui.part);
    const P = ui.part;
    const all = enriched();
    const tx = all.filter(t => t.kind !== 'summary');
    const sums = all.filter(t => t.kind === 'summary');
    // Monate mit Werten aus der Numbers-Jahresübersicht: dort gelten diese, sonst die Buchungen
    const numbersMonths = new Set(sums.map(t => t.date.slice(0, 7)));
    const counted = [...sums, ...tx.filter(t => !numbersMonths.has(t.date.slice(0, 7)))];
    const years = [...new Set([ui.year, ...all.map(t => t.date.slice(0, 4))])].sort().reverse();
    const yearRows = counted.filter(t => t.date.startsWith(ui.year));
    const inMonth = t => ui.month === null || +t.date.slice(5, 7) - 1 === ui.month;
    const sel = yearRows.filter(inMonth);
    const sum = (list, g) => list.filter(t => t.g === g).reduce((s, t) => s + t.amount, 0);
    const income = sum(sel, 'in');
    const out = -sum(sel, 'out');
    const biz = -sum(sel, 'biz');
    const saved = -sum(sel, 'save');
    const prop = -sum(sel, 'prop');
    // Steuerrücklage: Umsatzsteuer aus den Geschäftseinnahmen (Ist-Versteuerung: Monat des Zahlungseingangs),
    // die am Ende des Zeitraums noch nicht ans Finanzamt ging. Bezahlt = Finanzamt-Buchung „UMS.ST SEP.26“;
    // ohne erkennbare Buchung gilt der Monat ab dem 10. des Folgemonats als bezahlt (keine Dauerfristverlängerung).
    const endKey = ui.month !== null ? `${ui.year}-${String(ui.month + 1).padStart(2, '0')}`
      : yearRows.reduce((m, t) => (t.date.slice(0, 7) > m ? t.date.slice(0, 7) : m), `${ui.year}-01`);
    const today = new Date().toISOString().slice(0, 10);
    const endOfEnd = new Date(Date.UTC(+endKey.slice(0, 4), +endKey.slice(5, 7), 0)).toISOString().slice(0, 10);
    const asOf = endOfEnd < today ? endOfEnd : today;
    const UST_MON = { JAN: 1, FEB: 2, MAR: 3, MRZ: 3, 'MÄR': 3, APR: 4, MAI: 5, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OKT: 10, OCT: 10, NOV: 11, DEZ: 12, DEC: 12 };
    const UST_PAY = /UMS\.?\s*ST\.?\s+([A-ZÄ]{3})\.?\s*(\d{2})/i;
    const ustPaid = {}; // 'YYYY-MM' → Zahltag
    for (const t of tx) {
      const m = t.amount < 0 && UST_PAY.exec(`${t.text || ''} ${t.payee || ''}`);
      const mon = m && UST_MON[m[1].toUpperCase()];
      if (mon) ustPaid[`20${m[2]}-${String(mon).padStart(2, '0')}`] = t.date;
    }
    const openKeys = Array.from({ length: UST_LOOKBACK }, (_, i) => {
      const d = new Date(Date.UTC(+endKey.slice(0, 4), +endKey.slice(5, 7) - 1 - i, 1));
      return d.toISOString().slice(0, 7);
    }).reverse().filter(k => {
      const due = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 10)).toISOString().slice(0, 10);
      return !((ustPaid[k] || due) <= asOf);
    });
    const grossOpen = counted.filter(t => t.cat === REVENUE_CAT && openKeys.includes(t.date.slice(0, 7))).reduce((s, t) => s + t.amount, 0);
    const ustOpen = Math.round(grossOpen * UST_RATE / (1 + UST_RATE));
    // Vorsteuer aus den Eingangsbelegen im CRM für dieselben Monate (z. B. Sami Systems gegen Pflanzhits)
    const X = window.TB_FIN_EXTRA;
    const vst = X && X.vorsteuer ? X.vorsteuer(openKeys) : { cents: 0, n: 0, loaded: false, missing: openKeys };
    const ustReserve = Math.max(0, ustOpen - vst.cents);
    // Einkommen- und Gewerbesteuer auf den Gewinn des Zeitraums: nach Tarif (Ø-Satz aus den letzten 12 Monaten) oder pauschal
    const { ts, p12, t12, rate: estRate } = profitTax(counted);
    const fcTax = loadFc().tax; // pauschaler Satz (Anzeige und Eingabefeld im Modus „pauschal“)
    const periodProfit = sel.filter(t => t.cat === REVENUE_CAT).reduce((s, t) => s + t.amount, 0) / (1 + UST_RATE)
      + sum(sel.filter(t => t.cat !== 'Steuer'), 'biz'); // Ausgaben sind negativ
    // Steuerzahlungen im Zeitraum (USt, Vorauszahlungen) kommen aus der Rücklage früherer Monate: zählen nicht als
    // Ausgabe für „Übrig“. Die ESt/GewSt-Rücklage bleibt trotzdem voll – die Vorauszahlung kann zu niedrig sein.
    const taxPaid = -sel.filter(t => t.g === 'biz' && t.cat === 'Steuer').reduce((s, t) => s + t.amount, 0);
    const estReserve = Math.max(0, Math.round(periodProfit * estRate));
    const reserve = ustReserve + estReserve;
    const beforeReserve = income - out - (biz - taxPaid);
    const left = beforeReserve - reserve;
    const rate = income > 0 ? Math.round((left / income) * 100) : null;
    const period = ui.month === null ? ui.year : `${MONTHS_LONG[ui.month]} ${ui.year}`;
    const open = tx.filter(t => !t.cat);

    // Kategorien × Monate (wie die Jahresübersicht)
    const grid = {};
    const extra = {};
    for (const t of yearRows) {
      if (!t.cat || t.g === 'skip') continue;
      const m = +t.date.slice(5, 7) - 1;
      (grid[t.cat] = grid[t.cat] || Array(12).fill(0))[m] += t.amount;
      if (!catGroup(t.cat)) extra[t.cat] = t.g;
    }
    const monthsWithData = new Set(yearRows.map(t => +t.date.slice(5, 7) - 1));
    const nMonths = Math.max(1, monthsWithData.size);
    const src = MONTHS.map((_, i) => numbersMonths.has(`${ui.year}-${String(i + 1).padStart(2, '0')}`) ? 'N' : tx.some(t => t.date.startsWith(`${ui.year}-${String(i + 1).padStart(2, '0')}`)) ? 'F' : '');
    const table = GROUPS.filter(([g]) => g !== 'skip').map(([g, label]) => {
      const names = [...CATS.filter(c => c.g === g).map(c => c.name), ...Object.keys(extra).filter(n => extra[n] === g)].filter(n => grid[n]);
      if (!names.length) return '';
      const sign = g === 'in' ? 1 : -1;
      const totals = Array(12).fill(0);
      names.forEach(n => grid[n].forEach((v, i) => { totals[i] += v; }));
      const row = (name, vals, cls) => {
        const total = vals.reduce((s, v) => s + v, 0);
        const head = cls ? esc(name) : `<button class="fin-catlink" data-fin="catf" data-c="${esc(name)}" title="Buchungen dieser Kategorie zeigen">${esc(name)}</button>`;
        return `<tr class="${cls || ''}${ui.filter === 'cat:' + name ? ' on' : ''}"><th>${head}</th>${vals.map((v, i) => `<td class="${ui.month === i ? 'sel' : ''}">${v ? eur0(sign * v) : ''}</td>`).join('')}<td class="sum">${eur0(sign * total)}</td><td class="avg">${eur0(sign * total / nMonths)}</td></tr>`;
      };
      return `<tr class="grp"><th colspan="15">${label}</th></tr>${names.map(n => row(n, grid[n])).join('')}${row(label + ' gesamt', totals, 'tot')}`;
    }).join('');
    // Sparrate wie in der Numbers-Übersicht: Einnahmen − Ausgaben privat − Ausgaben geschäftlich (inkl. Steuer).
    // Sparen & Anlegen und Immobilie (über Kredit) sind keine Ausgaben, sondern Vermögen: sie stecken in der Sparrate.
    const byMonth = g => { const a = Array(12).fill(0); yearRows.forEach(t => { if (t.cat && t.g === g) a[+t.date.slice(5, 7) - 1] += t.amount; }); return a; };
    const inM = byMonth('in');
    const spM = [byMonth('out'), byMonth('biz')].reduce((a, b) => a.map((v, i) => v + b[i]), inM);
    const tot = l => l.reduce((s, v) => s + v, 0);
    const quote = (s, e) => e > 0 ? `${(s / e * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %` : '';
    const cell = (v, txt, cls) => `<td class="${[cls, v > 0 ? 'pos' : v < 0 ? 'neg' : ''].filter(Boolean).join(' ')}">${txt}</td>`;
    const has = i => monthsWithData.has(i);
    const sparRows = !table ? '' : `<tr class="grp"><th colspan="15">Sparen</th></tr>
      <tr class="tot"><th title="Einnahmen − Ausgaben privat − Ausgaben geschäftlich">Sparrate</th>${spM.map((v, i) => has(i) ? cell(v, eur0(v), ui.month === i ? 'sel' : '') : `<td class="${ui.month === i ? 'sel' : ''}"></td>`).join('')}${cell(tot(spM), eur0(tot(spM)), 'sum')}${cell(tot(spM), eur0(tot(spM) / nMonths), 'avg')}</tr>
      <tr class="tot"><th title="Sparrate ÷ Einnahmen">Sparquote</th>${spM.map((v, i) => has(i) ? cell(v, quote(v, inM[i]), ui.month === i ? 'sel' : '') : `<td class="${ui.month === i ? 'sel' : ''}"></td>`).join('')}${cell(tot(spM), quote(tot(spM), tot(inM)), 'sum')}<td class="avg"></td></tr>`;

    // Buchungsliste
    // Kategorie aus der Jahresübersicht angetippt: nur deren Buchungen im gewählten Zeitraum
    const catF = (ui.filter || '').startsWith('cat:') ? ui.filter.slice(4) : null;
    const listSrc = (ui.filter === 'open' ? open : tx.filter(t => t.date.startsWith(ui.year) && inMonth(t) && (!catF || t.cat === catF))).sort((a, b) => b.date.localeCompare(a.date));
    const shown = listSrc.slice(0, 200);
    // möglicherweise doppelt: gleicher Betrag innerhalb von 3 Tagen
    const twin = t => shown.some(o => o.id !== t.id && o.amount === t.amount && Math.abs(Date.parse(o.date) - Date.parse(t.date)) <= 3 * 864e5);
    const options = cur => `<option value="">Ohne Kategorie</option>${GROUPS.map(([g, label]) => `<optgroup label="${label}">${CATS.filter(c => c.g === g).map(c => `<option${c.name === cur ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}`;
    const monOpts = t => { const own = (t.paid || t.date).slice(0, 7);
      return [-1, 0, 1, 2].map(i => addMonthsKey(own, i)).map(k => `<option value="${k}"${k === (t.fm || own) ? ' selected' : ''}>${k === own ? 'Zahlungsmonat' : 'zählt für'} ${MONTHS_LONG[+k.slice(5) - 1]}</option>`).join(''); };
    const how = { hand: 'von Hand', regel: 'Regel', finanzguru: 'Finanzguru', auto: 'automatisch', bisher: 'wie bisher' };
    const check = P === 'uebersicht' ? toCheck(tx) : [];
    const checkHtml = !check.length ? '' : `<section class="set fin-check" id="fin-check"><header class="fin-check-head"><div><h3>Zu prüfen <span class="fin-badge">${check.length}</span></h3>
        <p class="hint">Neue Bankbuchungen mit vorgeschlagener Kategorie. Stimmt sie, tippe auf den Haken, sonst wähle eine andere.</p></div>
        ${check.some(t => t.cat) ? `<button class="btn small" data-fin="check-all">${ms('check')} Alle Vorschläge passen</button>` : ''}</header>
      <div class="list">${check.map(t => `<div class="fin-row fin-check-row" data-id="${esc(t.id)}">
        <div class="fin-main"><b>${esc(t.payee || t.text || 'Ohne Namen')}</b><small>${new Date(t.paid || t.date).toLocaleDateString('de-DE')}${fmTag(t)}${t.account ? ' · ' + esc(t.account) : ''}${t.text && t.payee ? ' · ' + esc(t.text.slice(0, 60)) : ''}</small></div>
        <b class="fin-amt ${t.amount < 0 ? 'neg' : 'pos'}">${eur(t.amount)}</b>
        <div class="fin-cat"><select data-fin="cat" aria-label="Kategorie"${t.cat ? '' : ' class="fin-need"'}>${t.cat ? '' : '<option value="" selected>Bitte zuordnen …</option>'}${options(t.cat).replace('<option value="">Ohne Kategorie</option>', '')}</select>${t.cat ? `<small>${how[t.how] || ''}</small><button class="fin-ok" data-fin="check-ok" aria-label="Kategorie passt" title="Passt">${ms('check')}</button>` : ''}</div>
      </div>`).join('')}</div></section>`;
    const people = Object.keys(debts()).sort();
    const splitForm = t => {
      const full = -(t.full || t.amount);
      const dl = `<datalist id="fin-people">${people.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
      if (t.amount > 0 && !t.full) return `<form class="fin-split" data-fin-form="repay">${dl}<span>Wer zahlt dir zurück?</span><input name="who" list="fin-people" placeholder="Name, z. B. Larissa" required><button class="btn small">Als Rückzahlung</button><button type="button" class="btn ghost small" data-fin="split-close">Abbrechen</button></form>`;
      return `<form class="fin-split" data-fin-form="split">${dl}<span>Anteil von</span><input name="who" list="fin-people" placeholder="Name, z. B. Larissa" required>
        <input name="a" inputmode="decimal" placeholder="Betrag" value="${(Math.round(full / 2) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })}" required>
        <button type="button" class="chip" data-fin="split-half" data-v="${Math.round(full / 2)}">Hälfte</button><button class="btn small">Teilen</button><button type="button" class="btn ghost small" data-fin="split-close">Abbrechen</button></form>`;
    };
    // Rückzahlung eines Anteils, die nicht über das Bankkonto kam (PayPal, bar)
    const backForm = (t, i) => {
      const x = (t.split || [])[i];
      if (!x) return '';
      return `<form class="fin-split" data-fin-form="back" data-i="${i}"><span>${esc(x.who)} hat zurückgegeben per</span>
        <select name="via"><option>PayPal</option><option>Bar</option></select>
        <input name="a" inputmode="decimal" aria-label="Betrag" value="${(x.a / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })}" required style="width:90px">
        <input name="d" type="date" aria-label="Datum" value="${todayISO()}" required>
        <button class="btn small">Speichern</button><button type="button" class="btn ghost small" data-fin="back-close">Abbrechen</button></form>`;
    };

    main.innerHTML = `<div class="page fin">
      <header class="page-head row"><div><h1>${P === 'jahr' ? 'Jahresübersicht' : P === 'vermoegen' ? 'Vermögen' : 'Übersicht'}</h1><p>${P === 'jahr' ? `Einnahmen und Ausgaben je Kategorie und Monat · ${esc(ui.year)}` : P === 'vermoegen' ? 'Konten, Sachwerte und Kredite' : `Einnahmen, Ausgaben und Buchungen · ${esc(period)}`}</p></div>
        ${P === 'uebersicht' ? `<label class="btn ghost fin-import">${ms('upload')} ${ui.busy ? 'Liest ein …' : 'Datei einlesen'}<input type="file" accept=".csv,.xlsx,.xls,text/csv" multiple hidden data-fin="import"></label>` : ''}</header>
      ${ui.msg ? `<p class="fin-msg">${esc(ui.msg)}${ui.undo ? ` <button class="chip" data-fin="undup" data-id="${esc(ui.undo)}">Rückgängig</button>` : ''}</p>` : ''}
      ${P === 'uebersicht' ? checkHtml + bankBox() + fx('overview') : ''}
      ${!all.length ? `<section class="set"><h3>Noch keine Buchungen</h3><p class="hint">Lies den Finanzguru-Export (Excel) oder eine CSV aus dem Online-Banking über „Datei einlesen“ ein. Mehrfaches Einlesen erzeugt keine doppelten Buchungen.</p></section>` : `
      <div class="chips fin-years">${years.map(y => `<button class="chip" aria-pressed="${y === ui.year}" data-fin="year" data-y="${y}">${y}</button>`).join('')}</div>
      <div class="chips fin-months"><button class="chip" aria-pressed="${ui.month === null}" data-fin="month" data-m="">Ganzes Jahr</button>${MONTHS.map((m, i) => `<button class="chip" aria-pressed="${ui.month === i}" data-fin="month" data-m="${i}">${m}</button>`).join('')}</div>
      ${P === 'vermoegen' ? `${wealthView(tx)}${fx('wealth')}<p class="hint">Kredite mit Tilgungsplan pflegst du im Bereich „Kredite“.</p>` : ''}
      ${P === 'uebersicht' ? `<section class="fin-kpis">
        <div><span>Einnahmen</span><b>${eur0(income)}</b></div>
        <div><span>Ausgaben privat</span><b>${eur0(out)}</b></div>
        <div><span>Ausgaben geschäftlich</span><b>${eur0(biz - taxPaid)}</b>${taxPaid ? `<small>ohne Steuerzahlungen ${eur0(taxPaid)} – die kommen aus der Rücklage</small>` : ''}</div>
        <div title="Umsatzsteuer: aus den Geschäftseinnahmen (Monat des Geldeingangs), die noch nicht ans Finanzamt ging (fällig um den 10. des Folgemonats), minus Vorsteuer aus den Eingangsbelegen im CRM (Monat des Belegdatums). Einkommen- und Gewerbesteuer: auf den Gewinn dieses Zeitraums (Umsatz ohne USt minus geschäftliche Ausgaben ohne Steuerzahlungen), ${ts.auto ? 'mit dem Durchschnittssatz nach Tarif aus den letzten 12 Monaten (Einstellungen unter Vorschau → Steuer-Einstellungen)' : 'pauschal'}. Vorauszahlungen sind bewusst nicht abgezogen (können zu niedrig sein); Steuerzahlungen zählen bei „Übrig“ nicht als Ausgabe, weil sie aus der Rücklage früherer Monate kommen."><span>Steuerrücklage</span><b>${eur0(reserve)}</b>
          <small>${openKeys.length ? `USt ${openKeys.map(k => MONTHS[+k.slice(5, 7) - 1]).join(' + ')} ${eur0(ustOpen)}${vst.cents ? ` − Vorsteuer ${eur0(vst.cents)}` : ''}${vst.loaded ? (vst.missing.length ? ' (Belege vor ' + MONTHS[+vst.missing[vst.missing.length - 1].slice(5, 7) - 1] + ' fehlen)' : '') : ' (Vorsteuer: Belege nicht geladen)'}` : 'USt bezahlt'}<br>ESt + GewSt ${eur0(estReserve)} · ${ts.auto ? `Tarif Ø ${Math.round(estRate * 100)} %` : `pauschal ${fcTax} %`}</small>
          <small class="chips"><button class="chip" aria-pressed="${!!ts.auto}" data-fin="tax-mode" data-v="1">nach Tarif</button><button class="chip" aria-pressed="${!ts.auto}" data-fin="tax-mode" data-v="0">pauschal</button>${ts.auto ? '' : `<label style="white-space:nowrap"><input type="number" min="0" max="60" step="1" value="${fcTax}" data-fin="fc-tax" class="fin-tax" aria-label="Pauschaler Steuersatz in Prozent"> %</label>`}</small></div>
        <div><span>Übrig nach Rücklage</span><b class="${left >= 0 ? 'ok' : 'bad'}">${eur0(left)}</b><small>vor Rücklage ${eur0(beforeReserve)}${rate === null ? '' : ` · Sparquote ${rate} %`}</small></div>
      </section>
      ${saved || prop ? `<p class="hint">${[saved ? `Gespart und angelegt: ${eur0(saved)}` : '', prop ? `Immobilie (Kauf & Umbau über Kredit, nicht in den Ausgaben): ${eur0(prop)}` : ''].filter(Boolean).join(' · ')}.</p>` : ''}
      ` : ''}
      ${P === 'jahr' ? `<h2 class="ct-h">Monate ${esc(ui.year)}</h2>
      ${chart(yearRows)}
      <h2 class="ct-h">Jahresübersicht ${esc(ui.year)}</h2>
      <div class="ct-table fin-table"><table><thead><tr><th></th>${MONTHS.map((m, i) => `<th class="${ui.month === i ? 'sel' : ''}">${m}${src[i] ? `<small title="${src[i] === 'N' ? 'Werte aus der Numbers-Jahresübersicht' : 'Werte aus den Buchungen'}">${src[i] === 'N' ? 'Numbers' : 'Buchungen'}</small>` : ''}</th>`).join('')}<th>Gesamt</th><th>Ø Monat</th></tr></thead><tbody>${table ? table + sparRows : '<tr><td colspan="15" class="hint">Noch nichts zugeordnet.</td></tr>'}</tbody></table></div>
      <p class="hint">Sparrate = Einnahmen − Ausgaben privat − Ausgaben geschäftlich, Sparquote = Sparrate ÷ Einnahmen. „Sparen &amp; Anlegen“ und „Immobilie (über Kredit)“ sind keine Ausgaben, sondern Vermögen – sie stecken in der Sparrate.</p>
      <p class="hint">Tippe auf eine Kategorie, um ihre Buchungen im gewählten Zeitraum zu sehen. Monate mit Werten in deiner Numbers-Jahresübersicht zeigen diese Werte, die übrigen Monate rechnen aus den Buchungen.</p>` : ''}
      ${P === 'uebersicht' || (P === 'jahr' && catF) ? `
      <h2 class="ct-h" id="fin-buchungen">Buchungen</h2>
      <div class="chips"><button class="chip" aria-pressed="${ui.filter === 'open'}" data-fin="filter" data-f="open">Ohne Kategorie (${open.length})</button><button class="chip" aria-pressed="${ui.filter === 'all'}" data-fin="filter" data-f="all">Alle · ${esc(period)}</button>${catF ? `<button class="chip" aria-pressed="true" data-fin="filter" data-f="all" title="Kategorie-Filter aufheben">„${esc(catF)}“ · ${esc(period)} · ${listSrc.length} · ${eur(listSrc.reduce((s, t) => s + t.amount, 0))} ×</button>` : ''}</div>
      ${catF ? '<p class="hint">Stimmt eine Zuordnung nicht, wähle rechts die richtige Kategorie und für künftige Buchungen derselben Firma „Immer so“. „möglicherweise doppelt“: gleicher Betrag innerhalb von 3 Tagen – mit „Doppelt“ ausblenden.</p>' : ''}
      ${shown.length ? `<div class="list fin-list">${shown.map(t => `<div class="fin-row" data-id="${esc(t.id)}">
          <div class="fin-main"><b>${esc(t.payee || t.text || 'Ohne Namen')}</b><small>${new Date(t.paid || t.date).toLocaleDateString('de-DE')}${fmTag(t)}${t.account ? ' · ' + esc(t.account) : ''}${t.fgCat ? ' · ' + esc(t.fgCat) : ''}${t.note ? ' · ' + esc(t.note) : ''}${twin(t) ? ' · <span class="fin-twin">möglicherweise doppelt</span>' : ''}</small></div>
          <b class="fin-amt ${t.amount < 0 ? 'neg' : 'pos'}">${eur(t.amount)}${t.full ? `<small>von ${eur(t.full)}</small>` : ''}</b>
          <div class="fin-cat">${t.repay ? `<span class="fin-tag">Rückzahlung von ${esc(t.repay)}</span><button class="chip" data-fin="repay-del">Doch keine Rückzahlung</button>` : `<select data-fin="cat" aria-label="Kategorie">${options(t.cat)}</select>${t.how && t.how !== 'hand' ? `<small>${how[t.how] || ''}</small>` : ''}
          ${t.payee ? `<button class="chip" data-fin="rule" title="Alle Buchungen von „${esc(t.payee)}“ künftig so zuordnen">Immer so</button>` : ''}`}<button class="chip" data-fin="dup" title="Diese Buchung ist doppelt – ausblenden">Doppelt</button>
          ${t.fm || ui.monOpen === t.id ? `<select class="fin-mon" data-fin="formonth" aria-label="Zählt für Monat">${monOpts(t)}</select>` : `<button class="chip" data-fin="mon-open" title="Buchung in einem anderen Monat zählen (z. B. Miete für den Folgemonat)">Monat</button>`}
          ${t.amount < 0 || t.full ? `<button class="chip" data-fin="split-open" title="Einen Teil übernimmt jemand anderes">Teilen</button>` : !t.repay ? `<button class="chip" data-fin="split-open" title="Jemand zahlt dir seinen Anteil zurück">Rückzahlung</button>` : ''}${fx('rowChips', t)}</div>
          ${fx('rowExtra', t)}
          ${(t.split || []).length ? `<div class="fin-split-tags">${t.split.map((x, i) => `<span class="fin-tag">${esc(x.who)} übernimmt ${eur(x.a)} <button class="fin-x" data-fin="split-del" data-i="${i}" aria-label="Anteil ${esc(x.who)} löschen">×</button></span>${x.g ? '' : x.back ? `<span class="fin-tag">✓ ${eur(x.back.a)} per ${esc(x.back.via)} zurück am ${new Date(x.back.d).toLocaleDateString('de-DE')} <button class="fin-x" data-fin="back-del" data-i="${i}" aria-label="Rückzahlung von ${esc(x.who)} entfernen">×</button></span>` : `<button class="chip" data-fin="back-open" data-i="${i}" title="${esc(x.who)} hat dir das Geld per PayPal oder bar gegeben">Zurückbekommen</button>`}`).join('')}</div>` : ''}
          ${ui.splitOpen === t.id ? splitForm(t) : ''}${ui.backOpen && ui.backOpen.id === t.id ? backForm(t, ui.backOpen.i) : ''}
        </div>`).join('')}</div>${listSrc.length > shown.length ? `<p class="hint">Es werden die neuesten 200 von ${listSrc.length} angezeigt.</p>` : ''}` : `<p class="hint">${ui.filter === 'open' ? 'Alle Buchungen haben eine Kategorie.' : 'Keine Buchungen im gewählten Zeitraum.'}</p>`}
      ${P === 'uebersicht' && userRules().length ? `<details class="set fin-rules"><summary>Eigene Regeln (${userRules().length})</summary><div class="list">${userRules().map(r => `<div class="listrow"><span>„${esc(r.match)}“ → ${esc(r.cat)}</span><button class="icon-btn" data-fin="rule-del" data-id="${esc(r.id)}" aria-label="Regel löschen">${ms('delete')}</button></div>`).join('')}</div></details>` : ''}
      ` : ''}`}
    </div>`;
  }

  // Monatsplanung: das Blatt wird immer komplett aus den Feldern gelesen und gespeichert
  const mpKey = () => ui.mpMonth || addMonthsKey(todayISO().slice(0, 7), 1);
  function mpSave() {
    const lists = {};
    document.querySelectorAll('.fin .mp-card[data-l]').forEach(card => {
      lists[card.dataset.l] = [...card.querySelectorAll('.mp-row')].map(r => ({ n: r.querySelector('[data-mp="n"]').value.trim(), a: parseEuro(r.querySelector('[data-mp="a"]').value) || 0, ...(r.dataset.u ? { u: r.dataset.u } : {}) })).filter(r => r.n || r.a);
    });
    const key = mpKey();
    ui.mpExtra = {};
    S.saveFmeta({ ...(mpSaved(key) || {}), id: `mp-${key}`, type: 'mplan', month: key, lists });
  }
  function mpAddRow(l) {
    const n = document.querySelectorAll(`.fin .mp-card[data-l="${l}"] .mp-row`).length;
    ui.mpExtra = { ...(ui.mpExtra || {}), [l]: ((ui.mpExtra || {})[l] || 0) + 1 };
    ui.mpFocus = { l, i: n, k: 'n' };
    rerender();
  }
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.mp || !el.closest('.fin .mp-card')) return;
    // erst speichern, wenn der Fokus im nächsten Feld ist; nach dem Neuaufbau dorthin zurück
    setTimeout(() => {
      const f = document.activeElement;
      const row = f && f.closest && f.closest('.mp-row');
      ui.mpFocus = row && f.dataset.mp ? { l: row.closest('.mp-card').dataset.l, i: row.dataset.i, k: f.dataset.mp } : null;
      mpSave();
    });
  });
  document.addEventListener('keydown', ev => {
    const el = ev.target;
    if (ev.key !== 'Enter' || !el.dataset || el.dataset.mp !== 'a' || !el.closest('.fin .mp-card')) return;
    ev.preventDefault();
    const l = el.closest('.mp-card').dataset.l;
    el.blur(); // speichert die Zeile (change)
    setTimeout(() => mpAddRow(l), 10);
  });

  // Offene Rechnungen im Monatsblatt: beide Listen werden komplett aus den Feldern gelesen und gespeichert
  function msSave() {
    const o = {};
    document.querySelectorAll('.fin .ms-list[data-l]').forEach(list => {
      o[list.dataset.l] = [...list.querySelectorAll('.ms-edit')].map(r => ({ n: r.querySelector('[data-ms="n"]').value.trim(), a: parseEuro(r.querySelector('[data-ms="a"]').value) || 0 })).filter(r => r.n || r.a);
    });
    ui.msExtra = {};
    S.saveFmeta({ ...(S.fmeta.find(m => m.id === 'ms-open') || {}), id: 'ms-open', type: 'mopen', ...o });
  }
  function msAddRow(l) {
    const n = document.querySelectorAll(`.fin .ms-list[data-l="${l}"] .ms-edit`).length;
    ui.msExtra = { ...(ui.msExtra || {}), [l]: ((ui.msExtra || {})[l] || 0) + 1 };
    ui.msFocus = { l, i: n, k: 'n' };
    rerender();
  }
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.ms || !el.closest('.fin .ms-list')) return;
    setTimeout(() => {
      const f = document.activeElement;
      const row = f && f.closest && f.closest('.ms-edit');
      ui.msFocus = row && f.dataset.ms ? { l: row.closest('.ms-list').dataset.l, i: row.dataset.i, k: f.dataset.ms } : null;
      msSave();
    });
  });
  document.addEventListener('keydown', ev => {
    const el = ev.target;
    if (ev.key !== 'Enter' || !el.dataset || el.dataset.ms !== 'a' || !el.closest('.fin .ms-list')) return;
    ev.preventDefault();
    const l = el.closest('.ms-list').dataset.l;
    el.blur();
    setTimeout(() => msAddRow(l), 10);
  });

  // Erweiterungen aus fin-extra.js (Belege, Erstattungen, Steuer-Sammelmappe, Freiheits-Zahl); fehlt die Datei, bleibt es leer
  const fx = (hook, ...args) => { const X = window.TB_FIN_EXTRA; return X && X.hooks[hook] ? X.hooks[hook](...args) : ''; };
  // Buchungen ohne Doppelungen, dazu „counted“: Monate aus der Numbers-Jahresübersicht ersetzen dort die Buchungen
  function dataSets() {
    const all = enriched();
    const tx = all.filter(t => t.kind !== 'summary');
    const sums = all.filter(t => t.kind === 'summary');
    const nm = new Set(sums.map(t => t.date.slice(0, 7)));
    return { all, tx, counted: [...sums, ...tx.filter(t => !nm.has(t.date.slice(0, 7)))] };
  }

  // ---------- Bedienung ----------
  function rerender() { const main = $('#main'); if (main && $('.fin', main)) view(main, ui.part); }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-fin]');
    if (!b || !b.closest('.fin')) return;
    const a = b.dataset.fin;
    if (a === 'year') { ui.year = b.dataset.y; ui.month = null; ui.msg = ''; rerender(); }
    else if (a === 'month') { ui.month = b.dataset.m === '' ? null : +b.dataset.m; ui.msg = ''; rerender(); }
    else if (a === 'filter') { ui.filter = b.dataset.f; rerender(); }
    else if (a === 'split-open') { ui.splitOpen = b.closest('.fin-row').dataset.id; rerender(); const f = document.querySelector('.fin-split input[name="who"]'); if (f) f.focus(); }
    else if (a === 'split-close') { ui.splitOpen = null; rerender(); }
    else if (a === 'split-half') { const f = b.closest('form'); f.a.value = (+b.dataset.v / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }); }
    else if (a === 'debts-toggle') ui.debtsOpen = !b.closest('details').open;
    else if (a === 'loan-toggle') ui.loanOpen = !b.closest('details').open;
    else if (a === 'loan-edit') { ui.loanEdit = b.dataset.id; ui.loanNew = null; rerender(); const f = document.getElementById('fin-loan-form'); if (f) f.scrollIntoView({ behavior: 'smooth' }); }
    else if (a === 'loan-new') { ui.loanEdit = null; ui.loanNew = { name: b.dataset.name, principal: +b.dataset.v }; rerender(); const f = document.getElementById('fin-loan-form'); if (f) { f.scrollIntoView({ behavior: 'smooth' }); const r = f.querySelector('[name="rate"]'); if (r) r.focus(); } }
    else if (a === 'doc-open') { ui.docOpen = b.dataset.name; rerender(); const f = document.querySelector('[data-fin-form="loandoc"] input'); if (f) f.focus(); }
    else if (a === 'doc-close') { ui.docOpen = null; rerender(); }
    else if (a === 'doc-del') { const n = b.closest('form').dataset.name; ui.docOpen = null; ui.msg = `Vertragslink bei „${n}“ entfernt.`; S.deleteFmeta(`ld-${n}`); }
    else if (a === 'loan-cancel') { ui.loanEdit = null; ui.loanNew = null; ui.loanPaid = null; rerender(); }
    else if (a === 'loan-paid') { ui.loanPaid = b.dataset.id; ui.loanEdit = null; rerender(); }
    else if (a === 'loan-del') { const l = loanEntries().find(x => x.id === b.dataset.id); if (l && confirm(`Tilgungsplan „${l.name}“ löschen? Der Kredit zählt dann wieder mit dem letzten Wert von Hand.`)) { ui.msg = `Tilgungsplan „${l.name}“ gelöscht.`; S.deleteFmeta(l.id); } }
    else if (a === 'back-open') { ui.backOpen = { id: b.closest('.fin-row').dataset.id, i: +b.dataset.i }; ui.splitOpen = null; rerender(); }
    else if (a === 'back-close') { ui.backOpen = null; rerender(); }
    else if (a === 'back-del') {
      const t = S.finance.find(x => x.id === b.closest('.fin-row').dataset.id);
      if (t) { const n = { ...t, split: (t.split || []).map((x, i) => { if (i !== +b.dataset.i) return x; const y = { ...x }; delete y.back; return y; }) }; S.saveFinance([n], true); }
    }
    else if (a === 'split-del' || a === 'repay-del') {
      const t = S.finance.find(x => x.id === b.closest('.fin-row').dataset.id);
      if (t) { const n = { ...t }; if (a === 'repay-del') delete n.repay; else { n.split = (t.split || []).filter((_, i) => i !== +b.dataset.i); if (!n.split.length) delete n.split; } S.saveFinance([n], true); }
    }
    else if (a === 'catf') { ui.filter = ui.filter === 'cat:' + b.dataset.c ? 'all' : 'cat:' + b.dataset.c; rerender(); const h = document.getElementById('fin-buchungen'); if (h && ui.filter !== 'all') h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (a === 'dup' || a === 'undup') {
      const id = b.dataset.id || (b.closest('.fin-row, .fin-mtx') || {}).dataset.id;
      const t = S.finance.find(x => x.id === id);
      if (t) {
        const n = { ...t }; if (a === 'dup') n.dup = true; else delete n.dup;
        S.saveFinance([n], true);
        ui.msg = a === 'dup' ? `„${(t.payee || t.text || 'Buchung').slice(0, 40)}“ (${eur(t.amount)}) als Doppelung ausgeblendet.` : 'Buchung wieder eingeblendet.';
        ui.undo = a === 'dup' ? id : null;
        rerender();
      }
    }
    else if (a === 'banks-reload') { ui.banks = null; ui.banksErr = ''; rerender(); }
    else if (a === 'bank-pick') loadBankChoices('personal');
    else if (a === 'bank-pick-close') { ui.bankPick = null; rerender(); }
    else if (a === 'bank-renew' || a === 'bank-off') {
      if (a === 'bank-off' && !confirm(`${b.dataset.b} trennen? Es kommen dann keine neuen Buchungen mehr von dieser Bank (auch nicht im CRM). Bisherige Buchungen bleiben.`)) return;
      b.disabled = true;
      banksApi('POST', a === 'bank-renew' ? { action: 'connect', bank: b.dataset.v, psuType: b.dataset.k } : { action: 'disconnect', id: b.dataset.id })
        .then(r => { if (r.url) location.href = r.url; else { ui.msg = `${b.dataset.b} getrennt.`; ui.banks = null; rerender(); } })
        .catch(e => { ui.msg = e.message; rerender(); });
    }
    else if (a === 'bank-pull') {
      // erst die Banken über das CRM frisch abfragen (zählt bei der Bank als Abruf), dann die Buchungen holen
      ui.msg = 'Frage die Banken ab …'; rerender();
      const ask = banksUrl() ? banksApi('POST', { action: 'sync' }).then(r => r.text).catch(() => '') : Promise.resolve('');
      ask.then(text => pullBank(true).then(n => { ui.msg = n == null ? text : `${n} neue Buchungen vom Bankabruf.${text ? ' ' + text : ''}`; ui.banks = null; rerender(); }));
    }
    else if (a === 'mon-open') { ui.monOpen = b.closest('.fin-row').dataset.id; rerender(); }
    else if (a === 'check-ok' || a === 'check-all') {
      const ids = a === 'check-ok' ? [b.closest('.fin-row').dataset.id] : [...document.querySelectorAll('.fin-check-row')].map(r => r.dataset.id);
      const cats = new Map(toCheck(enriched()).filter(t => t.cat).map(t => [t.id, t.cat]));
      const upd = ids.filter(id => cats.has(id)).map(id => ({ ...S.finance.find(x => x.id === id), cat: cats.get(id) })).filter(t => t.id);
      if (upd.length > 1) ui.msg = `${upd.length} Buchungen bestätigt.`;
      if (upd.length) S.saveFinance(upd, true);
    }
    else if (a === 'rule') {
      const row = b.closest('.fin-row');
      const t = S.finance.find(x => x.id === row.dataset.id);
      const cat = row.querySelector('select').value;
      if (!t || !cat) { ui.msg = 'Erst eine Kategorie wählen, dann „Immer so“.'; rerender(); return; }
      const match = norm(t.payee);
      const old = userRules().find(r => norm(r.match) === match);
      ui.msg = `Regel gespeichert: alles von „${t.payee}“ → ${cat}.`;
      S.saveFmeta({ ...(old || {}), type: 'rule', match, cat });
    } else if (a === 'rule-del') S.deleteFmeta(b.dataset.id);
    else if (a === 'assets-toggle') ui.assetsOpen = !b.closest('details').open;
    else if (a === 'plans-toggle') ui.plansOpen = !b.closest('details').open;
    else if (a === 'budget-toggle') ui.budgetOpen = !b.closest('details').open;
    else if (a === 'tax-toggle') ui.taxOpen = !b.closest('details').open;
    else if (a === 'tax-mode') S.saveFmeta({ ...(S.fmeta.find(m => m.id === 'tax-settings') || {}), id: 'tax-settings', type: 'setting', auto: b.dataset.v === '1' });
    else if (a === 'tax-save') {
      const box = b.closest('.fin-taxset');
      const v = k => box.querySelector(`[data-t="${k}"]`);
      ui.taxOpen = true;
      ui.msg = 'Steuer-Einstellungen gespeichert.';
      S.saveFmeta({ ...(S.fmeta.find(m => m.id === 'tax-settings') || {}), id: 'tax-settings', type: 'setting', auto: v('auto').checked, splitting: v('splitting').checked, kirche: v('kirche').checked,
        hebesatz: Math.max(0, +v('hebesatz').value || 0), mietgewinn: v('mietgewinn').value.trim() ? parseEuro(v('mietgewinn').value) || 0 : null, abzuege: Math.abs(parseEuro(v('abzuege').value) || 0) });
    }
    else if (a === 'mp-month') { ui.mpMonth = b.dataset.m; ui.mpExtra = {}; ui.msg = ''; rerender(); }
    else if (a === 'mp-shift') { ui.mpShift = (ui.mpShift || 0) + 3 * +b.dataset.d; rerender(); }
    else if (a === 'mp-add') { const l = b.closest('.mp-card').dataset.l; mpAddRow(l); }
    else if (a === 'mp-del') { const row = b.closest('.mp-row'); row.remove(); mpSave(); }
    else if (a === 'mp-keep') mpSave();
    else if (a === 'ms-add') msAddRow(b.dataset.l);
    else if (a === 'ms-del') { b.closest('.ms-edit').remove(); msSave(); }
    else if (a === 'mp-tax') S.saveFmeta({ ...mpSettings(), id: 'mp-settings', type: 'setting', mode: b.dataset.v });
    else if (a === 'mp-forward') {
      // Zeile (gleicher Name) in die folgenden Monate schreiben, z. B. ein Kunde für 7 Monate
      const row = b.closest('.mp-row'), l = b.closest('.mp-card').dataset.l;
      const n = row.querySelector('[data-mp="n"]').value.trim(), amt = parseEuro(row.querySelector('[data-mp="a"]').value) || 0;
      if (!n) { ui.msg = 'Erst einen Namen eintragen.'; rerender(); return; }
      const cnt = parseInt(prompt(`„${n}“ mit ${eur(amt)} – für wie viele Monate insgesamt (dieser Monat mitgezählt)?`, '7'), 10);
      if (!cnt || cnt < 1) return;
      const key = mpKey();
      const end = addMonthsKey(key, cnt - 1);
      row.dataset.u = end;
      mpSave();
      for (let i = 1; i < cnt; i++) {
        const k = addMonthsKey(key, i);
        const sh = mpSheet(k);
        const rows = sh.lists[l];
        const hit = rows.find(r => norm(r.n) === norm(n));
        if (hit) Object.assign(hit, { a: amt, u: end }); else rows.push({ n, a: amt, u: end });
        S.saveFmeta({ ...(mpSaved(k) || {}), id: `mp-${k}`, type: 'mplan', month: k, lists: sh.lists });
      }
      ui.msg = `„${n}“ ${eur(amt)} eingetragen bis ${MONTHS_LONG[+end.slice(5, 7) - 1]} ${end.slice(0, 4)}.`;
      rerender();
    }
    else if (a === 'mp-reset') {
      const key = mpKey();
      if (!confirm(`${MONTHS_LONG[+key.slice(5, 7) - 1]} verwerfen und wieder als Kopie des Vormonats anzeigen?`)) return;
      S.deleteFmeta(`mp-${key}`);
    }
    else if (a === 'fc-mode') { const fc = loadFc(); fc.mode = b.dataset.v; saveFc(fc); rerender(); }
    else if (a === 'budget-add' || a === 'budget-save') {
      const row = b.closest('.fin-asset');
      const field = k => row.querySelector(`[data-k="${k}"]`);
      const name = field('name').value.trim();
      const amount = parseEuro(field('amount').value);
      const every = field('every').value;
      const date = field('date').value;
      ui.budgetOpen = true;
      if (!name || !amount) { ui.msg = 'Bitte Name und Betrag eintragen.'; rerender(); return; }
      if (every !== 'month' && !date) { ui.msg = 'Bei vierteljährlich und jährlich bitte das Datum der nächsten Zahlung eintragen.'; rerender(); return; }
      const old = a === 'budget-save' ? budgetEntries().find(x => x.id === row.dataset.id) : null;
      ui.msg = `${name}: ${eur0(Math.abs(amount))} ${EVERY[every][0]} gespeichert.`;
      S.saveFmeta({ ...(old || {}), type: 'budget', name, amount: Math.abs(amount), g: field('g').value, every, date: every === 'month' ? '' : date, ...(field('match') ? { match: field('match').value.trim() } : {}), ...(field('use') ? { use: field('use').value } : {}) });
    } else if (a === 'budget-del') { ui.budgetOpen = true; S.deleteFmeta(b.dataset.id); }
    else if (a === 'mspend-add') {
      const box = b.closest('.fin-spend');
      const amount = parseEuro(box.querySelector('[data-k="spend"]').value);
      if (!amount) { ui.msg = 'Bitte einen Betrag eintragen.'; rerender(); return; }
      const note = box.querySelector('[data-k="note"]').value.trim();
      ui.msg = `${eur(Math.abs(amount))}${note ? ` (${note})` : ''} eingetragen. Kommt die Buchung später mit dem Export, den Betrag hier wieder löschen.`;
      S.saveFmeta({ type: 'mspend', month: b.dataset.month, ref: b.dataset.ref, amount: Math.abs(amount), note });
    } else if (a === 'mspend-del') S.deleteFmeta(b.dataset.id);
    else if (a === 'mamount-reset') { ui.msg = 'Wieder der normale Betrag.'; S.deleteFmeta(`ma-${b.dataset.month}-${b.dataset.ref}`); }
    else if (a === 'budget-split') {
      // halbieren und als zweiten Posten anlegen – danach Namen und Beträge anpassen
      const o = budgetEntries().find(x => x.id === b.dataset.id);
      if (!o) return;
      const half = Math.round(o.amount / 2);
      const { id, updatedAt, ...rest } = o; // eslint-disable-line no-unused-vars
      ui.budgetOpen = true;
      ui.msg = `„${o.name}“ aufgeteilt – jetzt beide Namen und Beträge anpassen (z. B. Finanzierung und Versicherung).`;
      S.saveFmeta({ ...o, amount: o.amount - half });
      S.saveFmeta({ ...rest, name: `${o.name} (2)`, amount: half, match: '' });
    }
    else if (a === 'budget-paste') {
      const items = parseBudgetLines(b.closest('details').querySelector('[data-k="paste"]').value);
      ui.budgetOpen = true;
      if (!items.length) { ui.msg = 'Keine Zeile erkannt. Format: Name und Betrag, z. B. „Warmmiete 1.250“.'; rerender(); return; }
      const byName = new Map(budgetEntries().map(x => [norm(x.name), x]));
      // jährliche/vierteljährliche ohne Datum: ab nächstem Monat
      const next = addMonthsKey(todayISO().slice(0, 7), 1) + '-01';
      items.forEach(it => { const old = byName.get(norm(it.name)); S.saveFmeta({ ...(old || {}), type: 'budget', ...it, date: it.every === 'month' ? '' : (old && old.date) || next }); });
      const undated = items.filter(it => it.every !== 'month').length;
      ui.msg = `${items.length} Posten übernommen${undated ? ` – bei ${undated} seltenen Posten bitte das Datum der nächsten Zahlung prüfen` : ''}.`;
    } else if (a === 'budget-suggest') {
      // Vorschlag aus dem Ø der letzten Monate je Kategorie, gerundet auf 10 €
      const all = enriched();
      const tx = all.filter(t => t.kind !== 'summary'), sums = all.filter(t => t.kind === 'summary');
      const nm = new Set(sums.map(t => t.date.slice(0, 7)));
      const f = forecast([...sums, ...tx.filter(t => !nm.has(t.date.slice(0, 7)))], balanceIndex(tx), acctMeta(), { ...loadFc(), mode: 'avg' });
      const items = Object.entries(f.byCat).filter(([c, v]) => v < -500 && ['out', 'biz', 'save'].includes(catGroup(c)))
        .map(([c, v]) => ({ name: c, amount: Math.round(-v / 1000) * 1000, g: catGroup(c), every: 'month', date: '' })).filter(it => it.amount > 0);
      ui.budgetOpen = true;
      ui.msg = items.length ? `${items.length} Posten aus dem Durchschnitt angelegt – jetzt an deine echte Monatsliste anpassen.` : 'Keine Ausgaben in den letzten Monaten gefunden.';
      items.forEach(it => S.saveFmeta({ type: 'budget', ...it }));
      if (!items.length) rerender();
    }
    else if (a === 'fc') { const fc = loadFc(); fc[b.dataset.k] = +b.dataset.v; saveFc(fc); rerender(); }
    else if (a === 'plan-add') {
      const row = b.closest('.fin-asset');
      const field = k => row.querySelector(`[data-k="${k}"]`);
      const name = field('name').value.trim();
      const amount = parseEuro(field('amount').value);
      ui.plansOpen = true;
      if (!name || !amount) { ui.msg = 'Bitte Name und Betrag eintragen, Ausgaben mit Minus.'; rerender(); return; }
      ui.msg = `Geplant: ${name} ${eur0(amount)} ab ${new Date(field('date').value || todayISO()).toLocaleDateString('de-DE')}.`;
      S.saveFmeta({ type: 'plan', name, amount, date: field('date').value || todayISO(), every: field('every').value });
    } else if (a === 'plan-del') { ui.plansOpen = true; S.deleteFmeta(b.dataset.id); }
    else if (a === 'fold') { const f = loadFold(); f[b.dataset.g] = !f[b.dataset.g]; saveFold(f); rerender(); }
    else if (a === 'asset-save' || a === 'asset-add') {
      const row = b.closest('.fin-asset');
      const field = k => row.querySelector(`[data-k="${k}"]`);
      const old = row.dataset.name || '';
      const name = field('name').value.trim();
      const amount = parseEuro(field('amount').value);
      const date = field('date').value || todayISO();
      ui.assetsOpen = true;
      if (!name || (a === 'asset-add' && amount === null)) { ui.msg = 'Bitte Name und Wert eintragen, Schulden mit Minus.'; rerender(); return; }
      if (a === 'asset-save' && name !== old) {
        // Umbenennen: alle Werte dieses Postens bekommen den neuen Namen, die Position in der Reihenfolge bleibt
        if (assetEntries().some(e => e.name === name)) { ui.msg = `„${name}“ gibt es schon.`; rerender(); return; }
        const om = orderMeta();
        if (om && om.order) S.saveFmeta({ ...om, order: om.order.map(k => (k === 'a:' + old ? 'a:' + name : k)) });
        assetEntries().filter(e => e.name === old).forEach(e => S.saveFmeta({ ...e, name }));
        ui.msg = `„${old}“ heißt jetzt „${name}“.`;
      }
      if (amount !== null) {
        ui.msg = `${ui.msg && name !== old ? ui.msg + ' ' : ''}${name}: ${eur0(amount)} ab ${new Date(date).toLocaleDateString('de-DE')} gespeichert.`;
        S.saveFmeta({ type: 'asset', name, date, amount });
      } else if (name === old) { ui.msg = 'Bitte einen neuen Wert oder Namen eintragen.'; rerender(); }
    } else if (a === 'acct-save') {
      const row = b.closest('.fin-asset');
      const acc = row.dataset.acc, m = acctMeta()[acc] || {};
      const label = row.querySelector('[data-k="label"]').value.trim();
      ui.assetsOpen = true;
      ui.msg = `Konto gespeichert: ${label || acc}.`;
      S.saveFmeta({ ...m, type: 'acct', account: acc, label: label && label !== acc ? label : '', hidden: !row.querySelector('[data-k="count"]').checked });
    } else if (a === 'move') {
      const list = [...groupKeys[b.dataset.g]];
      const i = list.indexOf(b.dataset.key), j = i + +b.dataset.d;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      const next = b.dataset.g === 'k' ? [...list, ...groupKeys.w] : [...groupKeys.k, ...list];
      const om = orderMeta() || { id: 'wealth-order', type: 'setting' };
      ui.assetsOpen = true;
      S.saveFmeta({ ...om, order: [...next, ...(om.order || []).filter(k => !next.includes(k))] });
    } else if (a === 'asset-del') { ui.assetsOpen = true; S.deleteFmeta(b.dataset.id); }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="loan-paid"]');
    if (!f) return;
    ev.preventDefault();
    const l = loanEntries().find(x => x.id === f.dataset.id), d = f.date.value;
    if (!l || !d) return;
    ui.loanPaid = null; ui.msg = `„${l.name}“ ist ab ${new Date(d).toLocaleDateString('de-DE')} abbezahlt und steht nicht mehr in den Listen.`;
    S.saveFmeta({ ...l, paidOff: d });
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="loandoc"]');
    if (!f) return;
    ev.preventDefault();
    const url = f.url.value.trim(), name = f.dataset.name;
    if (!/^https:\/\//i.test(url)) { ui.msg = 'Bitte einen vollständigen Link eintragen, der mit https:// beginnt (in Google Drive: Teilen → Link kopieren).'; rerender(); return; }
    ui.docOpen = null; ui.msg = `Vertrag bei „${name}“ verlinkt.`;
    S.saveFmeta({ id: `ld-${name}`, type: 'loandoc', name, url });
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="loan"]');
    if (!f) return;
    ev.preventDefault();
    const principal = Math.abs(parseEuro(f.principal.value) || 0), payment = Math.abs(parseEuro(f.payment.value) || 0);
    const eff = parseFloat(String(f.eff.value).replace(',', '.'));
    const rate = parseFloat(String(f.rate.value).replace(',', '.')), day = Math.min(31, Math.max(0, parseInt(f.day.value, 10) || 0));
    const name = f.name.value.trim();
    if (!name || !principal || !payment || !Number.isFinite(rate) || rate < 0 || rate > 30 || !f.start.value) { ui.msg = 'Bitte Name, Restschuld, Datum, Sollzins (z. B. 3,1) und Monatsrate eintragen.'; rerender(); return; }
    const old = f.dataset.id ? loanEntries().find(l => l.id === f.dataset.id) : loanEntries().find(l => l.name === name);
    ui.loanEdit = null; ui.loanNew = null; ui.loanOpen = true;
    ui.msg = `Tilgungsplan „${name}“ gespeichert – die Restschuld rechnet sich ab jetzt jeden Monat selbst weiter.`;
    S.saveFmeta({ ...(old || {}), type: 'loan', name, principal, start: f.start.value, rate, eff: Number.isFinite(eff) && eff > 0 && eff <= 30 ? eff : undefined, payment, ...(day ? { day } : { day: undefined }) });
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="back"]');
    if (!f) return;
    ev.preventDefault();
    const t = S.finance.find(x => x.id === f.closest('.fin-row').dataset.id);
    const i = +f.dataset.i, x = t && (t.split || [])[i];
    if (!x) return;
    const a = Math.abs(parseEuro(f.a.value) || 0);
    if (!a || a > x.a) { ui.msg = `Der Betrag muss größer als 0 und höchstens ${eur(x.a)} sein.`; rerender(); return; }
    const via = f.via.value, d = f.d.value || todayISO();
    ui.backOpen = null;
    ui.msg = `${eur(a)} per ${via} von ${x.who} zurück – zählt nicht als Einnahme.${a < x.a ? ` Offen bleiben ${eur(x.a - a)}.` : ''}`;
    S.saveFinance([{ ...t, split: t.split.map((y, j) => j === i ? { ...y, back: { via, a, d } } : y) }], true);
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="split"], [data-fin-form="repay"]');
    if (!f) return;
    ev.preventDefault();
    const t = S.finance.find(x => x.id === f.closest('.fin-row').dataset.id);
    const who = f.who.value.trim();
    if (!t || !who) return;
    const n = { ...t };
    if (f.dataset.finForm === 'repay') { n.repay = who; ui.msg = `${eur(t.amount)} als Rückzahlung von ${who} gebucht – zählt nicht als Einnahme.`; }
    else {
      const a = Math.abs(parseEuro(f.a.value) || 0);
      if (!a || a + splitSum(t) > Math.abs(t.amount)) { ui.msg = 'Der Anteil muss größer als 0 und höchstens so groß wie die Buchung sein.'; rerender(); return; }
      n.split = [...(t.split || []), { who, a }];
      ui.msg = `${who} übernimmt ${eur(a)} von „${t.payee || 'Buchung'}“. Bei dir zählt nur noch ${eur(t.amount + splitSum(n))}.`;
    }
    ui.splitOpen = null;
    S.saveFinance([n], true);
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="ms-acc"]');
    if (!f) return;
    ev.preventDefault();
    const name = f.name.value.trim(), bal = parseEuro(f.bal.value);
    if (!name || bal == null) return;
    ui.msAssignOpen = true;
    S.saveFmeta({ ...(acctMeta()[name] || {}), type: 'acct', account: name, blk: f.blk.value });
    S.saveFmeta({ id: `mb-${name}-${todayISO()}`, type: 'mbal', account: name, date: todayISO(), bal });
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="bank"]');
    if (!f) return;
    ev.preventDefault();
    const cfg = bankCfg() || { id: '_bankabruf', type: 'bank' };
    const url = f.url.value.trim(), key = f.key.value.trim();
    if (url && !/^https:\/\/.+\/api\/daily\/finance\/?$/.test(url) && !/^http:\/\/localhost/.test(url)) { ui.msg = 'Die Adresse muss auf /api/daily/finance enden (steht im CRM unter Bank).'; rerender(); return; }
    S.saveFmeta({ ...cfg, url, ...(key ? { key } : {}) });
    localStorage.removeItem('tb-bank-status');
    ui.msg = 'Bankabruf gespeichert.';
    pullBank(true).then(n => { ui.msg = n == null ? '' : `Bankabruf eingerichtet: ${n} Buchungen übernommen.`; rerender(); });
    rerender();
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fin-form="bank-connect"]');
    if (!f) return;
    ev.preventDefault();
    const list = (ui.bankPick && ui.bankPick.list) || [];
    const typed = f.bank.value.trim().toLowerCase();
    const hit = list.find(b => b.label.toLowerCase() === typed) || (list.filter(b => b.label.toLowerCase().includes(typed)).length === 1 ? list.find(b => b.label.toLowerCase().includes(typed)) : null);
    if (!hit) { ui.msg = list.some(b => b.label.toLowerCase().includes(typed)) ? 'Bitte eine Bank aus der Liste wählen.' : `„${f.bank.value.trim()}“ bietet der Bankabruf nicht an.`; rerender(); return; }
    f.querySelector('button.btn.small').disabled = true;
    banksApi('POST', { action: 'connect', bank: hit.value, psuType: ui.bankPick.kind }).then(r => { location.href = r.url; }).catch(e => { ui.msg = e.message; rerender(); });
  });
  document.addEventListener('change', async ev => {
    const el = ev.target;
    if (!el.closest || !el.closest('.fin') || !el.dataset.fin) return;
    if (el.dataset.fin === 'bank-kind') { loadBankChoices(el.value); return; }
    if (el.dataset.fin === 'bank-map') {
      const cfg = bankCfg(); if (!cfg) return;
      const acc = el.dataset.acc, before = mapAccount(cfg, acc), after = el.value || acc;
      const map = { ...(cfg.map || {}) };
      map[acc] = el.value; // leer = eigenes Konto
      S.saveFmeta({ ...cfg, map });
      // schon abgerufene Buchungen des Kontos umhängen
      const move = S.finance.filter(t => (t.id || '').startsWith('eb-') && t.account === before).map(t => ({ ...t, account: after }));
      if (move.length) S.saveFinance(move, true);
      rerender();
      return;
    }
    if (el.dataset.fin === 'assign' && el.value) {
      const t = S.finance.find(x => x.id === el.dataset.tx);
      if (!t) return;
      const payee = String(t.payee || t.text || 'Ausgabe').trim();
      const word = tokens(payee)[0] || '';
      if (el.value === 'ignore') {
        // einmalige Ausgabe (z. B. Urlaub): nur aus der Liste nehmen, kein Standard-Posten
        ui.msg = `„${payee}“ ausgeblendet.`;
        S.saveFmeta({ id: `mi-${t.id}`, type: 'mignore', month: el.dataset.month, tx: t.id });
        return;
      }
      if (el.value.startsWith('new:')) {
        const g = el.value.slice(4);
        ui.msg = `„${payee}“ mit ${eur0(Math.abs(t.amount))} im Monat als Standard-Posten übernommen – Name und Betrag kannst du unter Vorschau anpassen.`;
        S.saveFmeta({ type: 'budget', name: payee.slice(0, 60), amount: Math.abs(t.amount), g, every: 'month', date: '', match: word });
      } else {
        const ref = el.value, id = `mc-${el.dataset.month}-${ref}`;
        const bud = budgetEntries().find(x => x.id === ref);
        const target = monthStatus(el.dataset.month, enriched().filter(x => x.kind !== 'summary')).items.find(x => x.id === ref);
        if (target && target.variable) {
          // variabler Posten (z. B. Lebensmittel): Buchung zählt zum Verbrauch, der Posten bleibt offen
          ui.msg = `„${payee}“ zählt jetzt zu „${target.name}“.`;
          S.saveFmeta({ id: `ml-${t.id}`, type: 'mlink', month: el.dataset.month, ref, tx: t.id });
          return;
        }
        // Suchwort merken, damit die Buchung nächsten Monat von selbst erkannt wird
        if (bud && !bud.match && word) S.saveFmeta({ ...bud, match: word });
        ui.msg = `„${payee}“ zugeordnet${bud ? ` zu „${bud.name}“` : ''}.`;
        S.saveFmeta({ ...(S.fmeta.find(m => m.id === id) || {}), id, type: 'mcheck', month: el.dataset.month, ref, done: true, tx: t.id });
      }
      return;
    }
    if (el.dataset.fin === 'mcheck') {
      const id = `mc-${el.dataset.month}-${el.dataset.ref}`;
      S.saveFmeta({ ...(S.fmeta.find(m => m.id === id) || {}), id, type: 'mcheck', month: el.dataset.month, ref: el.dataset.ref, done: el.checked });
      return;
    }
    if (el.dataset.fin === 'mamount') {
      const amount = parseEuro(el.value.replace('€', '')), id = `ma-${el.dataset.month}-${el.dataset.ref}`;
      if (amount == null) { rerender(); return; }
      const it = monthStatus(el.dataset.month, enriched().filter(x => x.kind !== 'summary')).items.find(x => x.id === el.dataset.ref);
      const base = it ? (it.override ? it.base : it.amount) : null;
      const old = S.fmeta.find(m => m.id === id);
      if (base != null && Math.abs(amount) === base) { if (old) S.deleteFmeta(id); else rerender(); ui.msg = 'Wieder der normale Betrag.'; return; }
      const [y, mo] = el.dataset.month.split('-');
      ui.msg = `${it ? it.name : 'Posten'}: ${eur(Math.abs(amount))} nur für ${MONTHS_LONG[+mo - 1]} ${y}. Danach wieder ${base != null ? eur(base) : 'der normale Betrag'}.`;
      S.saveFmeta({ ...(old || {}), id, type: 'mamount', month: el.dataset.month, ref: el.dataset.ref, amount: Math.abs(amount) });
      return;
    }
    if (el.dataset.fin === 'ms-bal') {
      const bal = parseEuro(el.value), acc = el.dataset.acc;
      if (bal == null) { rerender(); return; }
      ui.msg = `Kontostand ${acctLabel(acc, acctMeta())} von Hand auf ${eur(bal)} gesetzt.`;
      S.saveFmeta({ id: `mb-${acc}-${todayISO()}`, type: 'mbal', account: acc, date: todayISO(), bal });
      return;
    }
    if (el.dataset.fin === 'ms-asset') {
      const amount = parseEuro(el.value), name = el.dataset.name;
      if (amount == null) { rerender(); return; }
      ui.msg = `${name} auf ${eur(amount)} gesetzt (Stand heute).`;
      const loan = loanEntries().find(l => l.name === name);
      if (loan) { S.saveFmeta({ ...loan, start: todayISO(), principal: Math.max(0, -amount) }); return; }
      const same = assetEntries().find(m => m.name === name && m.date === todayISO());
      S.saveFmeta({ ...(same || {}), type: 'asset', name, date: todayISO(), amount });
      return;
    }
    if (el.dataset.fin === 'ms-blk') {
      const acc = el.dataset.acc;
      ui.msAssignOpen = true;
      S.saveFmeta({ ...(acctMeta()[acc] || {}), type: 'acct', account: acc, blk: el.value });
      return;
    }
    if (el.dataset.fin === 'mp-rate') {
      const v = parseFloat(String(el.value).replace(',', '.'));
      if (Number.isFinite(v) && v >= 0 && v <= 60) S.saveFmeta({ ...mpSettings(), id: 'mp-settings', type: 'setting', mode: 'fix', rate: v });
      else rerender();
      return;
    }
    if (el.dataset.fin === 'fc-tax') { const fc = loadFc(); fc.tax = Math.min(60, Math.max(0, +el.value || 0)); saveFc(fc); rerender(); return; }
    if (el.dataset.fin === 'fc-save') { const fc = loadFc(); fc.save = el.checked; saveFc(fc); rerender(); return; }
    if (el.dataset.fin === 'formonth') {
      const t = S.finance.find(x => x.id === el.closest('.fin-row').dataset.id);
      if (t) { ui.monOpen = null; S.saveFinance([{ ...t, forMonth: el.value === t.date.slice(0, 7) ? '' : el.value }], true); }
      return;
    }
    if (el.dataset.fin === 'cat') {
      const t = S.finance.find(x => x.id === el.closest('.fin-row, .fin-mtx').dataset.id);
      if (t) { const n = { ...t }; if (el.value) n.cat = el.value; else delete n.cat; S.saveFinance([n], true); }
    } else if (el.dataset.fin === 'import') {
      const files = [...el.files];
      el.value = '';
      ui.busy = true; rerender();
      const msgs = [];
      for (const f of files) {
        try {
          const r = await importFile(f);
          msgs.push(`${f.name}: ${r.added} neue von ${r.total} Buchungen (${new Date(r.from).toLocaleDateString('de-DE')} bis ${new Date(r.to).toLocaleDateString('de-DE')}).`);
          ui.year = r.to.slice(0, 4); ui.month = null;
        } catch (e) { msgs.push(`${f.name}: ${e.message}`); }
      }
      ui.busy = false; ui.msg = msgs.join(' ');
      rerender();
    }
  });

  // Geteilte Ausgaben je Person (Anteile und Rückzahlungen aus den Bankbuchungen), oben auf der Seite Gruppen
  function debtsHtml() {
        const d = Object.entries(debts()).filter(([, o]) => o.items.length).sort((a, b) => Math.abs(b[1].open) - Math.abs(a[1].open));
        if (!d.length) return '';
        return `<section class="set fin-debts"><h3>Wer schuldet dir was · offen ${eur(d.reduce((s, [, o]) => s + o.open, 0))}</h3><p class="hint">Aus deinen Gruppen sowie geteilten Bankbuchungen und Rückzahlungen.</p>
          ${d.map(([n, o]) => `<h4>${esc(n)} · ${o.open > 0 ? `schuldet dir ${eur(o.open)}` : o.open < 0 ? `bekommt ${eur(-o.open)} von dir` : 'alles ausgeglichen'}</h4>
          <div class="list">${o.items.slice(0, 30).map(x => `<div class="listrow"><span>${x.grp ? `Gruppe „${esc(x.grp)}“ · offener Ausgleich` : `${new Date(x.t.date).toLocaleDateString('de-DE')} · ${esc(x.t.payee || (x.t.text || '').split('\n')[0] || 'Buchung')}${x.via ? ` · ${esc(x.via)} zurück am ${new Date(x.d).toLocaleDateString('de-DE')}` : x.repay ? ' · Rückzahlung' : ` · Anteil von ${eur(-x.t.amount)}`}`}</span><b class="${x.a < 0 ? 'pos' : ''}">${eur(x.a)}</b></div>`).join('')}</div>`).join('')}
          <p class="hint">Teilen: in der Buchungsliste bei der Ausgabe auf „Teilen“. Zahlt die Person aufs Bankkonto zurück, bei der Gutschrift auf „Rückzahlung“ – sie zählt dann nicht als Einnahme. Per PayPal oder bar: beim Anteil auf „Zurückbekommen“.</p></section>`;
      }
  // Neue Bankbuchungen seit einem Zeitpunkt (für die Pop-ups der Finanzen-App), ohne erkannte Doppelungen
  function newBank(since) {
    const hide = hiddenBank(S.finance);
    return S.finance.filter(t => (t.id || '').startsWith('eb-') && (t.createdAt || 0) > since && !hide.has(t.id)).sort((a, b) => b.date.localeCompare(a.date));
  }
  // Übersicht auf den Monat einer Buchung stellen, damit man sie unten in der Liste findet
  function showBookings(iso) { ui.year = iso.slice(0, 4); ui.month = +iso.slice(5, 7) - 1; ui.filter = 'all'; ui.msg = ''; }
  // Bausteine für fin-extra.js
  const lib = { S, esc, ms, eur, MONTHS, MONTHS_LONG, CATS, GROUPS, catGroup, norm, tokens, parseEuro, todayISO, monthEnd, addMonthsKey, monthLabel, dataSets, enriched,
    balanceIndex, acctMeta, acctLabel, worthAt, budgetEntries, perMonth, mpSheet, mpSaved, mpCalc, mpTax, UST_RATE, REVENUE_CAT, ui, rerender };
  window.TB_FINANZEN = { lib, view, enriched, checkCount: () => toCheck(enriched()).length, CATS, debts, debtsHtml, newBank, showBookings, bankCfg, pull: () => pullBank(false).then(n => { if (n) rerender(); return n; }), _test: { parseCSV, toCents, toISO, categorize, history, learned, toCheck, rowsToFinance, balanceIndex, balancesAt, worthAt, parseEuro, forecast, planHits, parseBudgetLines, needed, taxesFor, estTarif, profitLast12, monthStatus, dueInMonth, mpCalc, mpSheet, loanAt, loanEnd } };
})();
