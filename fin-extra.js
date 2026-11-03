// Erweiterungen der Finanzen-App (Ideenliste vom 24.10.2026, um Finanzguru ganz abzulösen). Baut auf finanzen.js auf
// (TB_FINANZEN.lib) und hängt sich über Haken ein (Übersicht, Buchungszeile, Vermögen) bzw. bringt eigene Bereiche mit
// (Rückblick, Steuermappe; Aufruf aus fin-app.js). Alles liegt in fmeta, Beträge in Cent.
//
// 1. Buchungen ohne Beleg: geschäftliche Ausgaben ab Start des DMS ohne passenden Beleg im CRM (Bereich „Dokumente“).
//    Das DMS verknüpft Belege noch nicht mit Bankbuchungen (kommt dort erst mit Stufe 3, Kontierung/DATEV). Daher gleicht
//    die App selbst ab: Belege holt sie über /store/belege (der MCP-Server liest dafür die CRM-Datenbank). Treffer =
//    Brutto gleich (±1 Cent) oder gleicher Lieferant und höchstens 3 % Abweichung (Fremdwährung), Belegdatum 10 Tage nach
//    bis 60 Tage vor der Zahlung. Von Hand: fmeta {id: 'bl-<Buchung>', type: 'belegtx', tx, nr (Belegnummer) | none: true}.
// 2. Erstattungen: Ausgabe als „Erstattung erwartet“ markieren (Rücksendung, Auslage): fmeta {id: 'rf-<Buchung>',
//    type: 'refund', tx, date, payee, amount, done, credit (Gutschrift), doneAt}. Passende Gutschrift (Händler oder genau
//    der Betrag, danach, höchstens 180 Tage) wird als erledigt vorgeschlagen.
// 3. Freiheits-Zahl: frei verfügbar (Konten ohne Steuerkonto, wahlweise plus Anlagen) ÷ übliche Ausgaben im Monat
//    (Standard-Ausgaben oder Ø der letzten 6 Monate) minus Mieteinnahmen. Einstellungen fmeta 'freedom' {basis, biz, rent, inv: [Namen]}.
//    Momentaufnahme des Vermögens je Monat: fmeta {id: 'nw-YYYY-MM', type: 'nwsnap', …}; der laufende Monat wird bei
//    jeder Änderung überschrieben, so bleibt der Stand zum Monatsende stehen.
// 4. Steuer-Sammelmappe (privat): Spenden, § 35a, Versicherungen/Vorsorge, Sonstiges. Automatisch über Kategorie,
//    Suchwörter und eigene Regeln (fmeta {type: 'taxrule', match, k}), von Hand je Buchung fmeta {id: 'tm-<Buchung>',
//    type: 'taxmark', tx, k ('' = gehört nicht dazu), a (anrechenbarer Betrag, z. B. nur Arbeitskosten)}.
// 5. Monatsabschluss: Rückblick „Plan gegen Ist“ (Monatsplanung mp-YYYY-MM gegen die Buchungen) mit den 3 größten
//    Ausreißern gegenüber dem Ø der 6 Monate davor. Den Text für die Mitteilung am 1. legt die App in fmeta
//    'fin-close' {months: {YYYY-MM: {title, body, asOf}}} ab; der Server (MCP-Server src/daily/fin-close-push.ts)
//    schickt ihn am 1. ab 8 Uhr an die Geräte der Finanzen-App.
(function () {
  if (window.TB_GESPERRT) return; // ohne Anmeldung startet nichts (sperre.js)
  'use strict';
  const F = window.TB_FINANZEN;
  if (!F || !F.lib) return;
  const L = F.lib, S = L.S;
  const { esc, ms, eur, MONTHS, MONTHS_LONG, norm } = L;
  const $ = (s, r = document) => r.querySelector(s);
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
  const fmtD = d => new Date(d).toLocaleDateString('de-DE');
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
  const meta = id => S.fmeta.find(m => m.id === id);
  const de = c => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const words = s => L.tokens(s || '');
  const textOf = t => norm(`${t.payee || ''} ${t.text || ''}`);
  const who = t => (t && (t.payee || (t.text || '').split('\n')[0])) || 'Buchung';
  const mLabel = key => `${MONTHS_LONG[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`;
  const ui = { part: null, taxPick: null, taxYear: String(new Date().getFullYear()), taxQ: '', rbMonth: null };

  function rerender() { if (window.TB_FIN_RENDER) window.TB_FIN_RENDER(); else L.rerender(); }

  // ---------- 1. Buchungen ohne Beleg ----------
  const BELEG_FROM = '2026-10-01'; // DMS im Echtbetrieb (Parallelphase); änderbar über fmeta 'beleg-settings'.from
  const NO_RECEIPT = new Set(['Steuer', 'Bankgebühren']); // Kontoauszug bzw. Bescheid genügt
  const belegFrom = () => (meta('beleg-settings') || {}).from || BELEG_FROM;
  const bel = { list: null, at: 0, tried: 0, error: '', loading: false };
  try { const c = JSON.parse(lsGet('fin-belege') || 'null'); if (c && Array.isArray(c.list)) { bel.list = c.list; bel.at = c.at || 0; } } catch { /* egal */ }
  function loadBelege(force) {
    if (bel.loading || (!force && Date.now() - Math.max(bel.at, bel.tried) < 10 * 60e3)) return;
    bel.tried = Date.now();
    if (!S.onServer) { if (!bel.list) bel.error = 'Die Belege kommen aus dem CRM – das geht nur in der App auf dem Server (crm.mountainmediaonline.de/daily/finanzen.html).'; return; }
    bel.loading = true;
    fetch(`${location.origin}/store/belege?since=${addDays(belegFrom(), -60)}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + (lsGet('tb-token') || '') } })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Fehler ' + r.status); return d; })
      .then(d => { bel.list = d.receipts || []; bel.at = Date.now(); bel.error = ''; lsSet('fin-belege', JSON.stringify({ list: bel.list, at: bel.at })); })
      .catch(e => { bel.error = 'Belege aus dem CRM nicht geladen: ' + (e && e.message || e); })
      .finally(() => { bel.loading = false; rerender(); });
  }
  /** Vorsteuer aus den CRM-Belegen je Monat (Belegdatum = Rechnungseingang). Ohne Privat-Belege, Reverse-Charge
   *  (USt und Vorsteuer heben sich auf) und Fremdwährung; Gutschriften mindern. Monate vor dem Abrufzeitraum: unbekannt. */
  function vorsteuer(keys) {
    loadBelege(false);
    const from = addDays(belegFrom(), -60).slice(0, 7);
    const known = keys.filter(k => k >= from);
    let cents = 0, n = 0;
    for (const r of bel.list || []) {
      if (!r.vat || !r.date || r.rc || r.status === 'privat' || (r.cur && r.cur !== 'EUR') || !known.includes(r.date.slice(0, 7))) continue;
      cents += r.kind === 'gutschrift' ? -Math.abs(r.vat) : r.vat;
      n++;
    }
    return { cents, n, loaded: !!bel.list, missing: bel.list ? keys.filter(k => k < from) : keys };
  }
  function belegCheck(tx) {
    const start = belegFrom();
    const marks = {};
    S.fmeta.filter(m => m.type === 'belegtx' && m.tx).forEach(m => { marks[m.tx] = m; });
    const recs = (bel.list || []).filter(r => r.status !== 'privat' && r.kind !== 'gutschrift');
    const cands = tx.filter(t => t.amount < 0 && t.g === 'biz' && t.date >= start && !NO_RECEIPT.has(t.cat)).sort((a, b) => a.date.localeCompare(b.date));
    const used = new Set(Object.values(marks).filter(m => m.nr).map(m => m.nr));
    const out = { ok: [], none: [], open: [], loaded: !!bel.list, start };
    for (const t of cands) {
      const m = marks[t.id];
      if (m && m.none) { out.none.push({ t, m }); continue; }
      if (m && m.nr) { out.ok.push({ t, r: recs.find(r => r.nr === m.nr) || { nr: m.nr }, m }); continue; }
      const amt = -t.amount, w = words(t.payee || t.text), h = textOf(t);
      const fit = recs.filter(r => !used.has(r.nr) && r.gross && r.date && days(r.date, t.date) >= -10 && days(r.date, t.date) <= 60)
        .map(r => {
          const vend = w.some(x => norm(r.vendor).includes(x)) || words(r.vendor).some(x => h.includes(x));
          const diff = Math.abs(r.gross - amt);
          return { r, vend, diff, ok: diff <= 1 || (vend && diff <= Math.max(100, amt * 0.03)) };
        })
        .filter(x => x.ok).sort((a, b) => (b.vend - a.vend) || a.diff - b.diff || Math.abs(days(a.r.date, t.date)) - Math.abs(days(b.r.date, t.date)));
      if (fit[0]) { used.add(fit[0].r.nr); out.ok.push({ t, r: fit[0].r }); } else out.open.push({ t });
    }
    out.free = recs.filter(r => !used.has(r.nr));
    return out;
  }
  function belegBox(tx) {
    loadBelege(false);
    const c = belegCheck(tx);
    if (!c.loaded) return `<details class="set fin-assets" id="fin-belege"><summary>${ms('receipt_long')} Buchungen ohne Beleg</summary><p class="hint">${esc(bel.error || 'Belege werden aus dem CRM geladen …')}</p></details>`;
    const n = c.open.length;
    const opts = t => {
      const amt = -t.amount;
      return c.free.slice().sort((a, b) => Math.abs((a.gross || 0) - amt) - Math.abs((b.gross || 0) - amt)).slice(0, 20)
        .map(r => `<option value="${esc(r.nr)}">${esc(r.nr)} · ${esc(r.vendor || 'ohne Lieferant')} · ${r.gross != null ? eur(r.gross) : '?'}${r.date ? ' · ' + fmtD(r.date) : ''}</option>`).join('');
    };
    const sel = t => `<select data-fx="beleg" data-tx="${esc(t.id)}" aria-label="Beleg zuordnen"><option value="">Beleg zuordnen …</option><option value="_none">Kein Beleg nötig</option>${c.free.length ? `<optgroup label="Belege im CRM ohne Buchung">${opts(t)}</optgroup>` : ''}</select>`;
    const done = [...c.ok, ...c.none].sort((a, b) => b.t.date.localeCompare(a.t.date));
    return `<details class="set fin-assets" id="fin-belege"${n ? ' open' : ''}><summary>${ms('receipt_long')} ${n ? `${n} ${n === 1 ? 'Buchung' : 'Buchungen'} ohne Beleg` : 'Alle geschäftlichen Buchungen haben einen Beleg'} <small>seit ${fmtD(c.start)}</small></summary>
      <p class="hint">Geschäftliche Ausgaben, zu denen im CRM unter „Dokumente“ kein passender Beleg liegt (gleicher Betrag, Datum bis 60 Tage vor der Zahlung). Beleg im CRM hochladen bzw. fotografieren – oder hier zuordnen. ${c.ok.length} mit Beleg${c.none.length ? `, ${c.none.length} ohne Beleg nötig` : ''}. Stand der Belege: ${bel.at ? new Date(bel.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–'}${bel.error ? ` · <span class="neg">${esc(bel.error)}</span>` : ''}</p>
      ${n ? `<div class="ct-table fin-table fx-table"><table><thead><tr><th>Datum</th><th>Empfänger</th><th>Kategorie</th><th>Betrag</th><th>Beleg</th></tr></thead><tbody>
        ${c.open.slice().reverse().map(({ t }) => `<tr><td>${fmtD(t.date)}</td><th>${esc(who(t))}<small>${esc(t.account || '')}</small></th><td>${esc(t.cat || '')}</td><td class="neg">${eur(t.amount)}</td><td>${sel(t)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <div class="row-btns left">${S.onServer ? `<a class="btn ghost small" href="${location.origin}/eingang" target="_blank" rel="noopener">${ms('open_in_new')} Belege im CRM</a>` : ''}<button class="btn ghost small" data-fx="bl-reload">${ms('sync')} Belege neu laden</button></div>
      ${done.length ? `<details><summary>Zugeordnet (${done.length})</summary><div class="ct-table fin-table fx-table"><table><tbody>
        ${done.slice(0, 60).map(x => `<tr><td>${fmtD(x.t.date)}</td><th>${esc(who(x.t))}</th><td class="neg">${eur(x.t.amount)}</td><td>${x.m && x.m.none ? 'kein Beleg nötig' : `${esc(x.r.nr)}${x.r.vendor ? ' · ' + esc(x.r.vendor) : ''}${x.r.gross != null && x.r.gross !== -x.t.amount ? ` · ${eur(x.r.gross)}` : ''}`}${x.m ? ' <small>von Hand</small>' : ''}</td><td>${x.m ? `<button class="chip" data-fx="bl-del" data-id="${esc(x.m.id)}">lösen</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></details>` : ''}
    </details>`;
  }

  // ---------- 2. Erstattungen ----------
  const refunds = () => S.fmeta.filter(m => m.type === 'refund' && m.tx);
  function refundState(tx) {
    const byId = new Map(tx.map(t => [t.id, t]));
    const usedCredit = new Set(refunds().filter(r => r.credit).map(r => r.credit));
    const open = [], done = [];
    for (const r of refunds().sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
      const t = byId.get(r.tx);
      if (r.done) { done.push({ r, t, c: r.credit ? byId.get(r.credit) : null }); continue; }
      const w = words(r.payee || who(t));
      const hit = tx.filter(c => c.amount > 0 && c.date >= r.date && !usedCredit.has(c.id) && days(r.date, c.date) <= 180)
        .map(c => ({ c, vend: w.some(x => textOf(c).includes(x)), diff: Math.abs(c.amount - r.amount) }))
        .filter(x => x.diff <= 1 || (x.vend && x.c.amount <= r.amount + 100))
        .sort((a, b) => (b.vend - a.vend) || a.diff - b.diff)[0];
      if (hit) usedCredit.add(hit.c.id);
      open.push({ r, t, hit: hit && hit.c, age: days(r.date, L.todayISO()) });
    }
    done.sort((a, b) => (b.r.doneAt || 0) - (a.r.doneAt || 0));
    return { open, done };
  }
  function refundBox(tx) {
    const st = refundState(tx);
    if (!st.open.length && !st.done.length) return '';
    const sum = st.open.reduce((s, x) => s + (x.r.amount || 0), 0);
    return `<details class="set fin-assets" id="fin-erstattungen"${st.open.length ? ' open' : ''}><summary>${ms('autorenew')} Erstattungen offen: ${st.open.length} · ${eur(sum)}</summary>
      <p class="hint">Ausgaben, für die noch Geld zurückkommt (Rücksendung, Auslage). Markieren in der Buchungsliste mit „Erstattung erwartet“. Kommt eine passende Gutschrift (gleicher Händler oder genau der Betrag), steht sie rechts als Vorschlag.</p>
      ${st.open.length ? `<div class="ct-table fin-table fx-table"><table><thead><tr><th>Seit</th><th>Wofür</th><th>Erwartet</th><th>Alter</th><th>Gutschrift</th><th></th></tr></thead><tbody>
        ${st.open.map(x => `<tr${x.age > 30 ? ' class="fx-old"' : ''}><td>${fmtD(x.r.date)}</td><th>${esc(x.r.payee || who(x.t))}${x.t && -x.t.amount !== x.r.amount ? `<small>Buchung ${eur(x.t.amount)}</small>` : ''}</th>
          <td><input type="text" inputmode="decimal" class="fx-amt" data-fx="rf-amt" data-id="${esc(x.r.id)}" value="${de(x.r.amount || 0)}" aria-label="Erwarteter Betrag"></td>
          <td>${x.age} ${x.age === 1 ? 'Tag' : 'Tage'}</td>
          <td>${x.hit ? `<span class="pos">${fmtD(x.hit.date)} · ${esc(who(x.hit))} · ${eur(x.hit.amount)}</span> <button class="chip on" data-fx="rf-done" data-id="${esc(x.r.id)}" data-credit="${esc(x.hit.id)}">Passt – erledigt</button>` : '<small>noch keine</small>'}</td>
          <td><button class="chip" data-fx="rf-done" data-id="${esc(x.r.id)}">Erledigt</button><button class="chip" data-fx="rf-del" data-id="${esc(x.r.id)}" title="Markierung entfernen">×</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="hint">Gerade ist keine Erstattung offen.</p>'}
      ${st.done.length ? `<details><summary>Erledigt (${st.done.length})</summary><div class="ct-table fin-table fx-table"><table><tbody>
        ${st.done.slice(0, 20).map(x => `<tr><td>${fmtD(x.r.date)}</td><th>${esc(x.r.payee || who(x.t))}</th><td>${eur(x.r.amount || 0)}</td><td>${x.c ? `${fmtD(x.c.date)} · ${eur(x.c.amount)}` : 'von Hand erledigt'}</td><td><button class="chip" data-fx="rf-undo" data-id="${esc(x.r.id)}">wieder offen</button></td></tr>`).join('')}
      </tbody></table></div></details>` : ''}
    </details>`;
  }

  // ---------- 4. Steuer-Sammelmappe ----------
  const TAX_KINDS = [['spende', 'Spenden'], ['35a', 'Handwerker & haushaltsnahe Dienste (§ 35a)'], ['vers', 'Versicherungen & Vorsorge'], ['sonst', 'Sonstiges']];
  const taxLabel = k => (TAX_KINDS.find(x => x[0] === k) || [k, k])[1];
  const TAX_CAT = { 'Spenden': 'spende', 'Versicherungen': 'vers' };
  const TAX_WORDS = [
    [/schornsteinfeger|handwerker|hausmeister|gartenpflege|gärtner|haushaltshilfe|reinigungsservice|winterdienst/, '35a'],
    [/spende|caritas|unicef|rotes kreuz|\bdrk\b|misereor|brot für die welt|ärzte ohne grenzen|\bwwf\b|greenpeace/, 'spende'],
    [/haftpflicht|berufsunfähig|lebensversicherung|rentenversicherung|krankenversicherung|pflegeversicherung|rürup|riester|unfallversicherung/, 'vers'],
  ];
  const taxRules = () => S.fmeta.filter(m => m.type === 'taxrule' && m.match && m.k);
  const taxMarks = () => { const m = {}; S.fmeta.filter(x => x.type === 'taxmark' && x.tx).forEach(x => { m[x.tx] = x; }); return m; };
  function taxOf(t, marks, rules) {
    if (t.amount >= 0) return null;
    const m = marks[t.id];
    if (m) return m.k ? { k: m.k, how: 'von Hand', a: m.a != null ? m.a : -t.amount, m } : null;
    if (['biz', 'skip', 'prop'].includes(t.g)) return null;
    const h = textOf(t);
    const r = rules.find(x => h.includes(norm(x.match)));
    if (r) return { k: r.k, how: 'Regel', a: -t.amount };
    if (TAX_CAT[t.cat]) return { k: TAX_CAT[t.cat], how: 'Kategorie', a: -t.amount };
    const w = TAX_WORDS.find(([re]) => re.test(h));
    return w ? { k: w[1], how: 'Suchwort', a: -t.amount } : null;
  }
  const taxSelect = (t, cur) => `<select data-fx="tax-k" data-tx="${esc(t.id)}" aria-label="Steuer-Art"><option value="">nicht in der Mappe</option>${TAX_KINDS.map(([k, l]) => `<option value="${k}"${cur === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}${taxMarks()[t.id] ? '<option value="_auto">automatisch (Markierung entfernen)</option>' : ''}</select>`;

  function taxView(main) {
    const d = L.dataSets();
    // Steuer nach Zahlungsdatum (paid), nicht nach dem „zählt für“-Monat
    const years = [...new Set([ui.taxYear, ...d.tx.map(t => (t.paid || t.date).slice(0, 4))])].sort().reverse();
    const marks = taxMarks(), rules = taxRules();
    const yearTx = d.tx.filter(t => (t.paid || t.date).startsWith(ui.taxYear));
    const items = yearTx.map(t => ({ t, x: taxOf(t, marks, rules) })).filter(i => i.x).sort((a, b) => a.t.date.localeCompare(b.t.date));
    const total = items.reduce((s, i) => s + i.x.a, 0);
    const q = norm(ui.taxQ);
    const found = q.length >= 2 ? yearTx.filter(t => t.amount < 0 && !items.some(i => i.t.id === t.id) && (textOf(t).includes(q) || norm(t.cat).includes(q))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30) : [];
    const section = ([k, label]) => {
      const list = items.filter(i => i.x.k === k);
      const sum = list.reduce((s, i) => s + i.x.a, 0);
      return `<section class="set fx-tax"><header class="fx-tax-h"><h3>${esc(label)}</h3><b>${eur(sum)}</b></header>
        ${list.length ? `<div class="ct-table fin-table fx-table"><table><thead><tr><th>Datum</th><th>Empfänger</th><th>Kategorie</th><th>Betrag</th><th class="fx-noprint">Woher</th><th class="fx-noprint">Art</th></tr></thead><tbody>
          ${list.map(({ t, x }) => `<tr><td>${fmtD(t.date)}</td><th>${esc(who(t))}${t.note ? `<small>${esc(t.note)}</small>` : ''}</th><td>${esc(t.cat || '')}</td>
            <td><input type="text" inputmode="decimal" class="fx-amt" data-fx="tax-a" data-tx="${esc(t.id)}" data-k="${k}" value="${de(x.a)}" title="Anrechenbarer Betrag (bei § 35a nur Arbeits- und Fahrtkosten)" aria-label="Betrag"><span class="fx-print">${eur(x.a)}</span>${x.a !== -t.amount ? `<small>Buchung ${eur(-t.amount)}</small>` : ''}</td>
            <td class="fx-noprint"><small>${x.how}</small></td><td class="fx-noprint">${taxSelect(t, k)}</td></tr>`).join('')}
          <tr class="tot"><th colspan="3">Summe</th><td>${eur(sum)}</td><td class="fx-noprint" colspan="2"></td></tr></tbody></table></div>` : '<p class="hint">Noch nichts gesammelt.</p>'}
        ${k === '35a' ? '<p class="hint">Bei Handwerkern und haushaltsnahen Diensten zählen nur Arbeits- und Fahrtkosten (nicht das Material), und nur per Überweisung bezahlt. Den Anteil laut Rechnung im Betrag eintragen. Steuerermäßigung 20 %.</p>' : ''}
      </section>`;
    };
    ui.part = 'steuer';
    main.innerHTML = `<div class="page fin fx-steuer">
      <header class="page-head row"><div><h1>Steuer-Sammelmappe ${esc(ui.taxYear)}</h1><p>Belege fürs Finanzamt (privat): Spenden, Handwerker, Versicherungen und Sonstiges</p></div>
        <button class="btn ghost fx-noprint" data-fx="tax-print">${ms('download')} Drucken / PDF</button></header>
      <div class="chips fin-years fx-noprint">${years.map(y => `<button class="chip" aria-pressed="${y === ui.taxYear}" data-fx="tax-year" data-y="${y}">${y}</button>`).join('')}</div>
      <section class="fin-kpis">${TAX_KINDS.map(([k, l]) => `<div><span>${esc(l)}</span><b>${eur(items.filter(i => i.x.k === k).reduce((s, i) => s + i.x.a, 0))}</b><small>${items.filter(i => i.x.k === k).length} Buchungen</small></div>`).join('')}<div><span>Gesamt</span><b class="ok">${eur(total)}</b><small>${items.length} Buchungen</small></div></section>
      ${TAX_KINDS.map(section).join('')}
      <section class="set fx-noprint"><h3>Weitere Buchungen dazunehmen</h3>
        <input type="search" data-fx="tax-q" value="${esc(ui.taxQ)}" placeholder="Suchen, z. B. Schornsteinfeger, Brille, Kirche …" aria-label="Buchung suchen">
        ${found.length ? `<div class="ct-table fin-table fx-table"><table><tbody>${found.map(t => `<tr><td>${fmtD(t.date)}</td><th>${esc(who(t))}<small>${esc(t.account || '')}</small></th><td>${esc(t.cat || '')}</td><td class="neg">${eur(t.amount)}</td><td>${taxSelect(t, '')}</td></tr>`).join('')}</tbody></table></div>` : q.length >= 2 ? '<p class="hint">Nichts gefunden.</p>' : '<p class="hint">Mindestens zwei Buchstaben eintippen. In der Übersicht geht es auch direkt an der Buchung mit „Steuer“.</p>'}
      </section>
      <details class="set fin-rules fx-noprint"${rules.length ? '' : ' open'}><summary>Regeln (${rules.length})</summary>
        <p class="hint">Automatisch gesammelt werden die Kategorien „Spenden“ und „Versicherungen“ sowie typische Wörter (z. B. Schornsteinfeger, Haftpflicht). Eigene Regel: ein Wort aus Empfänger oder Verwendungszweck.</p>
        <div class="list">${rules.map(r => `<div class="listrow"><span>„${esc(r.match)}“ → ${esc(taxLabel(r.k))}</span><button class="icon-btn" data-fx="taxrule-del" data-id="${esc(r.id)}" aria-label="Regel löschen">${ms('delete')}</button></div>`).join('')}</div>
        <form class="fin-split" data-fx-form="taxrule"><input name="match" placeholder="Suchwort, z. B. Malerbetrieb Huber" required><select name="k">${TAX_KINDS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select><button class="btn small">Regel anlegen</button></form>
      </details>
      <p class="hint fx-noprint">Die Mappe ist eine Sammlung für die Steuererklärung, keine Steuerberatung. Für Spenden über 300 € braucht es eine Zuwendungsbestätigung; Versicherungen wirken nur bis zu den Höchstbeträgen.</p>
    </div>`;
  }

  // ---------- 3. Freiheits-Zahl und Verlauf ----------
  const INV_RE = /depot|etf|aktie|krypto|crypto|bitcoin|gold|fonds|anlage|trade ?republic|scalable/i;
  const freeSettings = () => ({ basis: 'list', biz: true, rent: true, inv: null, ...(meta('freedom') || {}) });
  // v = Ausgaben − Mieteinnahmen (die laufen weiter, auch wenn sonst nichts reinkommt); 0 oder weniger = Miete deckt alles
  function monthlyCost(counted, fs) {
    const res = (gross, rent, n) => ({ gross: Math.round(gross), rent: Math.round(rent), v: Math.round(gross - (fs.rent ? rent : 0)), n });
    if (fs.basis === 'avg') {
      const cur = L.todayISO().slice(0, 7);
      const keys = Array.from({ length: 6 }, (_, i) => L.addMonthsKey(cur, -1 - i)).filter(k => counted.some(t => t.date.startsWith(k)));
      if (!keys.length) return res(0, 0, 0);
      const inK = counted.filter(t => keys.includes(t.date.slice(0, 7)));
      const sum = inK.filter(t => t.g === 'out' || (fs.biz && t.g === 'biz')).reduce((s, t) => s - t.amount, 0);
      const rent = inK.filter(t => t.cat === 'Vermietung').reduce((s, t) => s + t.amount, 0);
      return res(sum / keys.length, Math.max(0, rent / keys.length), keys.length);
    }
    const b = L.budgetEntries();
    return res(b.filter(x => x.g === 'out' || (fs.biz && x.g === 'biz')).reduce((s, x) => s + L.perMonth(x), 0), b.filter(x => x.g === 'in').reduce((s, x) => s + L.perMonth(x), 0), 0);
  }
  const monthsOf = (free, cost) => !cost.gross ? null : cost.v <= 0 ? Infinity : free / cost.v;
  function freedom(d) {
    const fs = freeSettings();
    const index = L.balanceIndex(d.tx), meta0 = L.acctMeta();
    const w = L.worthAt(index, L.todayISO(), meta0);
    const free = w.liquid - w.tax - (w.deposits || 0); // Mietkautionen gehören den Mietern
    const assets = Object.entries(w.assets).filter(([, a]) => a.amount > 0).map(([n, a]) => ({ n, v: a.amount }));
    const invNames = fs.inv || assets.filter(a => INV_RE.test(a.n)).map(a => a.n);
    const inv = assets.filter(a => invNames.includes(a.n)).reduce((s, a) => s + a.v, 0);
    const cost = monthlyCost(d.counted, fs);
    return { fs, w, index, meta: meta0, free, inv, invNames, assets, cost, months: monthsOf(free, cost), monthsInv: monthsOf(free + inv, cost) };
  }
  const fmtM = m => m == null ? '–' : m === Infinity ? 'unbegrenzt' : `${Math.max(0, m).toLocaleString('de-DE', { maximumFractionDigits: 1 })} ${Math.abs(m - 1) < 0.05 ? 'Monat' : 'Monate'}`;
  const until = m => { if (m === Infinity) return 'Miete deckt die Ausgaben'; if (m == null || m <= 0) return ''; const k = L.addMonthsKey(L.todayISO().slice(0, 7), Math.floor(m)); return `reicht bis etwa ${mLabel(k)}`; };
  function history(f) {
    const cur = L.todayISO().slice(0, 7);
    return Array.from({ length: 13 }, (_, i) => L.addMonthsKey(cur, i - 12)).map(k => {
      const s = meta('nw-' + k);
      if (s) return { k, total: s.total, free: s.free, months: s.cost > 0 ? s.free / s.cost : s.cost != null && s.cost <= 0 && s.free > 0 ? Infinity : null, snap: true };
      const end = L.monthEnd(+k.slice(0, 4), +k.slice(5, 7) - 1);
      const w = L.worthAt(f.index, end > L.todayISO() ? L.todayISO() : end, f.meta);
      const any = Object.keys(w.acc).length || Object.keys(w.assets).length;
      const free = w.liquid - w.tax - (w.deposits || 0);
      return any ? { k, total: w.total, free, months: monthsOf(free, f.cost), snap: false } : null;
    }).filter(Boolean);
  }
  function historyChart(rows) {
    if (rows.length < 2) return '';
    const vals = rows.map(r => r.total);
    const hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
    const raw = (hi - lo) / 4 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(x => x * p).find(x => x >= raw);
    const top = Math.ceil(hi / step) * step, bot = Math.floor(lo / step) * step;
    const W = 760, H = 220, Lm = 56, B = 26, T = 10, ph = H - B - T, gw = (W - Lm) / rows.length, bw = Math.min(28, gw - 10);
    const y = c => T + ph - ((c - bot) / ((top - bot) || 1)) * ph;
    const k = c => { const e = c / 100; return Math.abs(e) >= 1000 ? `${(e / 1000).toLocaleString('de-DE', { maximumFractionDigits: 0 })}k` : Math.round(e).toLocaleString('de-DE'); };
    let svg = '';
    for (let s = bot; s <= top; s += step) svg += `<line x1="${Lm}" x2="${W}" y1="${y(s)}" y2="${y(s)}" class="fin-grid"/><text x="${Lm - 6}" y="${y(s) + 4}" text-anchor="end" class="fin-ax">${k(s)}</text>`;
    rows.forEach((r, i) => {
      const x = Lm + i * gw + (gw - bw) / 2, y0 = y(0), y1 = y(r.total);
      svg += `<rect x="${x}" y="${Math.min(y0, y1)}" width="${bw}" height="${Math.max(1, Math.abs(y1 - y0))}" rx="3" class="${r.total >= 0 ? 'fin-c-in' : 'fin-c-out'}${r.snap ? '' : ' fx-calc'}"><title>${mLabel(r.k)}: ${eur(r.total)}${r.snap ? '' : ' (aus den Kontoständen berechnet)'}</title></rect>
        <text x="${Lm + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" class="fin-ax">${MONTHS[+r.k.slice(5, 7) - 1]}</text>`;
    });
    return `<div class="fin-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Netto-Vermögen je Monat">${svg}</svg></div>`;
  }
  function wealthBox(tx) {
    const d = L.dataSets();
    const f = freedom(d);
    const basisText = f.fs.basis === 'avg' ? `Ø der letzten ${f.cost.n || 6} Monate` : 'Standard-Ausgaben (Vorschau)';
    const rows = history(f);
    return `<h2 class="ct-h" id="fin-freiheit">Freiheits-Zahl</h2>
      <section class="fin-kpis">
        <div><span>Frei verfügbar</span><b>${eur(f.free)}</b><small>Konten ohne Steuerkonto${f.w.deposits ? ' und Mietkautionen' : ''}</small></div>
        <div><span>${f.fs.rent && f.cost.rent ? 'Fehlt im Monat' : 'Übliche Ausgaben im Monat'}</span><b>${eur(Math.max(0, f.cost.v))}</b><small>${f.fs.rent && f.cost.rent ? `Ausgaben ${eur(f.cost.gross)} − Miete ${eur(f.cost.rent)}; ` : ''}${basisText}${f.fs.biz ? ', privat + geschäftlich' : ', nur privat'}</small></div>
        <div><span>Reicht für</span><b class="${f.months != null && f.months < 3 ? 'bad' : 'ok'}">${fmtM(f.months)}</b><small>${until(f.months) || (f.cost.gross ? '' : 'erst Standard-Ausgaben anlegen')}</small></div>
        ${f.inv ? `<div><span>Mit Anlagen</span><b class="ok">${fmtM(f.monthsInv)}</b><small>+ ${eur(f.inv)} (${esc(f.invNames.join(', '))})</small></div>` : ''}
      </section>
      <div class="fx-set">
        <span>Ausgaben aus</span><button class="chip" aria-pressed="${f.fs.basis === 'list'}" data-fx="fr-basis" data-v="list">Standard-Ausgaben</button><button class="chip" aria-pressed="${f.fs.basis === 'avg'}" data-fx="fr-basis" data-v="avg">Ø 6 Monate</button>
        <label><input type="checkbox" data-fx="fr-biz"${f.fs.biz ? ' checked' : ''}> geschäftliche Ausgaben mitzählen</label>
        <label><input type="checkbox" data-fx="fr-rent"${f.fs.rent ? ' checked' : ''}> Mieteinnahmen abziehen</label>
        ${f.assets.length ? `<span>Anlagen dazu:</span>${f.assets.map(a => `<label><input type="checkbox" data-fx="fr-inv" data-name="${esc(a.n)}"${f.invNames.includes(a.n) ? ' checked' : ''}> ${esc(a.n)}</label>`).join('')}` : ''}
      </div>
      <p class="hint">So viele Monate könntest du mit dem frei verfügbaren Geld leben, wenn dein Geschäft nichts mehr bringt. Die Miete läuft weiter und deckt einen Teil (${f.fs.basis === 'avg' ? 'Kategorie „Vermietung“ im Ø' : 'feste Einnahmen aus den Standard-Ausgaben'}). Immobilien und Autos zählen nicht, nur was du anhakst (z. B. Depot).</p>
      ${rows.length ? `<h2 class="ct-h">Netto-Vermögen im Verlauf</h2>${historyChart(rows)}
      <div class="ct-table fin-table fx-table"><table><thead><tr><th>Monat</th><th>Netto-Vermögen</th><th>Veränderung</th><th>Frei verfügbar</th><th>Freiheits-Zahl</th></tr></thead><tbody>
        ${rows.slice().reverse().map((r, i, a) => { const p = a[i + 1]; const diff = p ? r.total - p.total : null;
          return `<tr><th>${mLabel(r.k)}${r.snap ? '' : ' <small>berechnet</small>'}</th><td>${eur(r.total)}</td><td class="${diff < 0 ? 'neg' : diff > 0 ? 'pos' : ''}">${diff == null ? '' : (diff > 0 ? '+' : '') + eur(diff)}</td><td>${eur(r.free)}</td><td>${fmtM(r.months)}</td></tr>`; }).join('')}
      </tbody></table></div>
      <p class="hint">Jeden Monat merkt sich die App den Stand zum Monatsende (Momentaufnahme). Monate davor sind aus den Kontoständen berechnet.</p>` : ''}`;
  }

  // ---------- 5. Monatsabschluss: Plan gegen Ist ----------
  const short = c => String(c).replace(/\s*\(.*\)\s*$/, '');
  function review(d, key) {
    const { tsP, rate } = L.mpTax(d.counted);
    const sheet = L.mpSheet(key);
    const plan = L.mpCalc(sheet.lists, tsP, rate);
    const rows = d.counted.filter(t => t.date.startsWith(key));
    const sum = fn => rows.filter(fn).reduce((s, t) => s + t.amount, 0);
    const rev = sum(t => t.g === 'in' && t.cat === L.REVENUE_CAT);
    const ist = L.mpCalc({
      bin: [{ n: 'Ist', a: Math.round(rev / (1 + L.UST_RATE)) }], bout: [{ n: 'Ist', a: -sum(t => t.g === 'biz') }],
      pin: [{ n: 'Ist', a: sum(t => t.g === 'in' && t.cat !== L.REVENUE_CAT) }], pout: [{ n: 'Ist', a: -sum(t => t.g === 'out' || t.g === 'save') }],
    }, tsP, rate);
    // Ausreißer: Kategorien (privat und geschäftlich) gegen ihren Ø der 6 Monate davor (nur Monate mit Buchungen)
    const byCat = list => { const m = {}; list.forEach(t => { if ((t.g === 'out' || t.g === 'biz') && t.cat) m[t.cat] = (m[t.cat] || 0) - t.amount; }); return m; };
    const prev = Array.from({ length: 6 }, (_, i) => L.addMonthsKey(key, -1 - i)).filter(k => d.counted.some(t => t.date.startsWith(k)));
    const now = byCat(rows), avg = {};
    prev.forEach(k => Object.entries(byCat(d.counted.filter(t => t.date.startsWith(k)))).forEach(([c, v]) => { avg[c] = (avg[c] || 0) + v / prev.length; }));
    const all = [...new Set([...Object.keys(now), ...Object.keys(avg)])].map(c => ({ c, v: now[c] || 0, avg: Math.round(avg[c] || 0) })).map(x => ({ ...x, diff: x.v - x.avg }));
    const outliers = prev.length ? all.filter(x => x.diff >= 2000).sort((a, b) => b.diff - a.diff).slice(0, 3) : [];
    const below = prev.length ? all.filter(x => x.diff <= -2000).sort((a, b) => a.diff - b.diff).slice(0, 3) : [];
    const big = rows.filter(t => t.amount < 0 && t.kind !== 'summary' && (t.g === 'out' || t.g === 'biz')).sort((a, b) => a.amount - b.amount).slice(0, 5);
    const m = +key.slice(5, 7) - 1;
    const delta = ist.left - plan.left;
    const title = `Monatsabschluss ${MONTHS_LONG[m]}`;
    const body = `Plan ${eur(plan.left)} übrig, Ist ${eur(ist.left)} (${delta >= 0 ? '+' : ''}${eur(delta)}). `
      + (outliers.length ? `Ausreißer: ${outliers.map(o => `${short(o.c)} +${eur(o.diff)}`).join(', ')}.` : 'Keine großen Ausreißer.');
    return { key, sheet, plan, ist, outliers, below, big, prev, title, body, empty: !rows.length };
  }
  function reviewView(main) {
    const d = L.dataSets();
    const cur = L.todayISO().slice(0, 7);
    const key = ui.rbMonth || L.addMonthsKey(cur, -1);
    const r = review(d, key);
    const months = Array.from({ length: 12 }, (_, i) => L.addMonthsKey(cur, i - 11));
    const line = (label, p, i, income, cls = '') => {
      const diff = i - p, good = income ? diff >= 0 : diff <= 0;
      return `<tr class="${cls}"><th>${label}</th><td>${eur(p)}</td><td>${eur(i)}</td><td class="${Math.abs(diff) < 100 ? '' : good ? 'pos' : 'neg'}">${diff > 0 ? '+' : ''}${eur(diff)}</td></tr>`;
    };
    const P = r.plan, I = r.ist;
    ui.part = 'rueckblick';
    main.innerHTML = `<div class="page fin">
      <header class="page-head"><div><h1>Rückblick ${esc(mLabel(key))}${key === cur ? ' (bisher)' : ''}</h1><p>Monatsabschluss: Plan aus der Monatsplanung gegen das, was wirklich gebucht wurde</p></div></header>
      <div class="chips fin-months">${months.map(k => `<button class="chip" aria-pressed="${k === key}" data-fx="rb-month" data-m="${k}">${MONTHS[+k.slice(5, 7) - 1]}${k.slice(0, 4) !== cur.slice(0, 4) ? ' ' + k.slice(2, 4) : ''}</button>`).join('')}</div>
      <section class="fin-kpis">
        <div><span>Geplant übrig</span><b>${eur(P.left)}</b><small>${r.sheet.saved ? 'Monatsplanung' : 'Vorlage (nicht gespeichert)'}</small></div>
        <div><span>Wirklich übrig</span><b class="${I.left >= 0 ? 'ok' : 'bad'}">${eur(I.left)}</b><small>nach Steuer-Rücklage</small></div>
        <div><span>Abweichung</span><b class="${I.left - P.left >= 0 ? 'ok' : 'bad'}">${I.left - P.left > 0 ? '+' : ''}${eur(I.left - P.left)}</b><small>${I.left >= P.left ? 'besser als geplant' : 'schlechter als geplant'}</small></div>
      </section>
      ${r.empty ? `<p class="hint">Für ${esc(mLabel(key))} sind noch keine Buchungen da.</p>` : ''}
      ${r.sheet.saved ? '' : `<p class="hint">Für ${esc(mLabel(key))} gibt es keine eigene Monatsplanung – verglichen wird mit der Vorlage${r.sheet.from ? ` (Kopie von ${esc(mLabel(r.sheet.from))})` : ''}.</p>`}
      <h2 class="ct-h">Plan gegen Ist</h2>
      <div class="ct-table fin-table fx-table"><table><thead><tr><th></th><th>Plan</th><th>Ist</th><th>Abweichung</th></tr></thead><tbody>
        ${line('Einnahmen geschäftlich (netto)', P.bin, I.bin, true)}
        ${line('Ausgaben geschäftlich', P.bout, I.bout, false)}
        ${line('Gewinn vor Steuern', P.profit, I.profit, true, 'tot')}
        ${line('Steuern (Rücklage)', Math.round(P.tax || 0), Math.round(I.tax || 0), false)}
        ${line('Einnahmen privat', P.pin, I.pin, true)}
        ${line('Ausgaben privat (inkl. Sparen)', P.pout, I.pout, false)}
        ${line('Bleibt übrig', Math.round(P.left), Math.round(I.left), true, 'tot')}
      </tbody></table></div>
      <p class="hint">Ist: Geschäftseinnahmen netto (ohne ${Math.round(L.UST_RATE * 100)} % USt) und Ausgaben aus den Buchungen, Steuer-Rücklage wie in der Monatsplanung gerechnet. Umbuchungen und Immobilie (über Kredit) zählen nicht.</p>
      <h2 class="ct-h">Die größten Ausreißer</h2>
      ${r.outliers.length ? `<div class="ct-table fin-table fx-table"><table><thead><tr><th>Kategorie</th><th>${esc(MONTHS_LONG[+key.slice(5, 7) - 1])}</th><th>Ø vorher</th><th>Mehr als üblich</th></tr></thead><tbody>
        ${r.outliers.map(o => `<tr><th>${esc(o.c)}</th><td>${eur(o.v)}</td><td>${eur(o.avg)}</td><td class="neg">+${eur(o.diff)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="hint">${r.prev.length ? 'Keine Kategorie lag mehr als 20,00 € über ihrem Durchschnitt.' : 'Für einen Vergleich fehlen Buchungen aus den Monaten davor.'}</p>`}
      ${r.below.length ? `<p class="hint">Weniger als üblich: ${r.below.map(o => `${esc(short(o.c))} ${eur(o.diff)}`).join(' · ')} (Ø der ${r.prev.length} Monate davor).</p>` : ''}
      ${r.big.length ? `<h2 class="ct-h">Größte Einzelausgaben</h2><div class="ct-table fin-table fx-table"><table><tbody>
        ${r.big.map(t => `<tr><td>${fmtD(t.date)}</td><th>${esc(who(t))}<small>${esc(t.account || '')}</small></th><td>${esc(t.cat || '')}</td><td class="neg">${eur(t.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="hint">Am 1. jedes Monats kommt dieser Rückblick für den Vormonat als Mitteilung („${esc(r.title)}: …“) auf die Geräte, auf denen die Mitteilungen der Finanzen-App an sind.</p>
    </div>`;
  }

  // ---------- Pflege im Hintergrund: Momentaufnahme Vermögen, Text für den Monatsabschluss ----------
  let mTimer = null;
  function maintain() { clearTimeout(mTimer); mTimer = setTimeout(doMaintain, 3000); }
  function doMaintain() {
    const d = L.dataSets();
    if (!d.tx.length) return; // noch nichts geladen (frisches Gerät vor dem ersten Abgleich)
    const key = L.todayISO().slice(0, 7);
    const f = freedom(d);
    const snap = { total: f.w.total, liquid: f.w.liquid, tax: f.w.tax, free: f.free, goods: f.w.goods, debts: f.w.debts, inv: f.inv, cost: f.cost.v };
    const old = meta('nw-' + key);
    if (!old || Object.keys(snap).some(k => old[k] !== snap[k])) S.saveFmeta({ ...(old || {}), id: 'nw-' + key, type: 'nwsnap', month: key, date: L.todayISO(), ...snap });
    const months = {};
    [L.addMonthsKey(key, -1), key].forEach(k => { const r = review(d, k); months[k] = { title: r.title, body: r.body, asOf: L.todayISO() }; });
    const oc = meta('fin-close');
    const same = oc && oc.months && Object.keys(months).every(k => oc.months[k] && oc.months[k].body === months[k].body && oc.months[k].title === months[k].title);
    if (!same) S.saveFmeta({ ...(oc || {}), id: 'fin-close', type: 'setting', url: './finanzen.html#rueckblick', months });
  }

  // ---------- Haken für finanzen.js / fin-app.js ----------
  function overview() {
    const { tx } = L.dataSets();
    return belegBox(tx) + refundBox(tx);
  }
  function rowChips(t) {
    let html = '';
    if (t.amount < 0 && !refunds().some(r => r.tx === t.id)) html += '<button class="chip" data-fx="rf-add" title="Für diese Ausgabe kommt noch Geld zurück (Rücksendung, Auslage)">Erstattung erwartet</button>';
    if (t.amount < 0 && t.g !== 'biz') html += '<button class="chip" data-fx="tax-pick" title="In die Steuer-Sammelmappe">Steuer</button>';
    return html;
  }
  function rowExtra(t) {
    const r = refunds().find(x => x.tx === t.id);
    const x = taxOf(t, taxMarks(), taxRules());
    const tags = [
      r ? `<span class="fin-tag">${r.done ? 'erstattet' : `Erstattung erwartet ${eur(r.amount || 0)}`}${r.done ? '' : ` <button class="fin-x" data-fx="rf-del" data-id="${esc(r.id)}" aria-label="Markierung entfernen">×</button>`}</span>` : '',
      x ? `<span class="fin-tag">Steuermappe: ${esc(taxLabel(x.k))}</span>` : '',
    ].filter(Boolean).join('');
    const pick = ui.taxPick === t.id ? `<div class="fin-split"><span>Steuer-Sammelmappe</span>${taxSelect(t, x ? x.k : '')}<button type="button" class="btn ghost small" data-fx="tax-close">Fertig</button></div>` : '';
    return (tags ? `<div class="fin-split-tags">${tags}</div>` : '') + pick;
  }
  function notice(part) {
    if (part !== 'monat') return '';
    const { tx } = L.dataSets();
    loadBelege(false);
    const c = bel.list ? belegCheck(tx) : null;
    const st = refundState(tx);
    const bits = [
      c && c.open.length ? `<a href="#uebersicht" data-fx="go-belege">${c.open.length} ${c.open.length === 1 ? 'Buchung' : 'Buchungen'} ohne Beleg</a>` : '',
      st.open.length ? `<a href="#uebersicht" data-fx="go-erstattungen">${st.open.length} ${st.open.length === 1 ? 'Erstattung' : 'Erstattungen'} offen (${eur(st.open.reduce((s, x) => s + (x.r.amount || 0), 0))})${st.open.some(x => x.hit) ? ' – Gutschrift passt' : ''}</a>` : '',
    ].filter(Boolean);
    return bits.length ? `<p class="fin-msg fx-notice">${ms('warning')} ${bits.join(' · ')}</p>` : '';
  }
  function view(main, part) {
    if (part === 'steuer') taxView(main); else reviewView(main);
  }

  // ---------- Bedienung ----------
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-fx]');
    if (!b || !b.closest('.fin')) return;
    const a = b.dataset.fx;
    const rowId = () => (b.closest('.fin-row') || {}).dataset.id;
    if (a === 'bl-reload') { loadBelege(true); rerender(); }
    else if (a === 'bl-del') S.deleteFmeta(b.dataset.id);
    else if (a === 'rf-add') {
      const t = S.finance.find(x => x.id === rowId());
      if (!t) return;
      const amount = -(t.amount + (t.split || []).reduce((s, x) => s + (x.a || 0), 0)); // eigener Anteil
      S.saveFmeta({ id: 'rf-' + t.id, type: 'refund', tx: t.id, date: t.date, payee: who(t).slice(0, 80), amount: amount > 0 ? amount : -t.amount, done: false });
    } else if (a === 'rf-done') {
      const r = meta(b.dataset.id); if (!r) return;
      S.saveFmeta({ ...r, done: true, doneAt: Date.now(), ...(b.dataset.credit ? { credit: b.dataset.credit } : {}) });
    } else if (a === 'rf-undo') { const r = meta(b.dataset.id); if (r) { const n = { ...r, done: false }; delete n.credit; delete n.doneAt; S.saveFmeta(n); } }
    else if (a === 'rf-del') S.deleteFmeta(b.dataset.id);
    else if (a === 'tax-pick') { ui.taxPick = ui.taxPick === rowId() ? null : rowId(); rerender(); }
    else if (a === 'tax-close') { ui.taxPick = null; rerender(); }
    else if (a === 'tax-year') { ui.taxYear = b.dataset.y; rerender(); }
    else if (a === 'tax-print') { document.body.classList.add('fx-printing'); window.print(); setTimeout(() => document.body.classList.remove('fx-printing'), 500); }
    else if (a === 'taxrule-del') S.deleteFmeta(b.dataset.id);
    else if (a === 'rb-month') { ui.rbMonth = b.dataset.m; rerender(); }
    else if (a === 'fr-basis') S.saveFmeta({ ...freeSettings(), id: 'freedom', type: 'setting', basis: b.dataset.v });
    else if (a === 'go-belege' || a === 'go-erstattungen') {
      setTimeout(() => { const el = document.getElementById(a === 'go-belege' ? 'fin-belege' : 'fin-erstattungen'); if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); } }, 50);
    }
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.fx || !el.closest('.fin')) return;
    const a = el.dataset.fx;
    if (a === 'beleg' && el.value) {
      const id = 'bl-' + el.dataset.tx;
      S.saveFmeta({ id, type: 'belegtx', tx: el.dataset.tx, ...(el.value === '_none' ? { none: true } : { nr: el.value }) });
    } else if (a === 'rf-amt') {
      const r = meta(el.dataset.id), v = L.parseEuro(el.value);
      if (r && v) S.saveFmeta({ ...r, amount: Math.abs(v) }); else rerender();
    } else if (a === 'tax-k') {
      const id = 'tm-' + el.dataset.tx;
      if (el.value === '_auto') S.deleteFmeta(id);
      else S.saveFmeta({ ...(meta(id) || {}), id, type: 'taxmark', tx: el.dataset.tx, k: el.value });
    } else if (a === 'tax-a') {
      const id = 'tm-' + el.dataset.tx, v = L.parseEuro(el.value);
      if (v == null) { rerender(); return; }
      S.saveFmeta({ ...(meta(id) || {}), id, type: 'taxmark', tx: el.dataset.tx, k: el.dataset.k, a: Math.abs(v) });
    } else if (a === 'fr-biz') S.saveFmeta({ ...freeSettings(), id: 'freedom', type: 'setting', biz: el.checked });
    else if (a === 'fr-rent') S.saveFmeta({ ...freeSettings(), id: 'freedom', type: 'setting', rent: el.checked });
    else if (a === 'fr-inv') {
      const fs = freeSettings();
      const f = freedom(L.dataSets());
      const set = new Set(f.invNames);
      if (el.checked) set.add(el.dataset.name); else set.delete(el.dataset.name);
      S.saveFmeta({ ...fs, id: 'freedom', type: 'setting', inv: [...set] });
    }
  });
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (!el.dataset || el.dataset.fx !== 'tax-q') return;
    ui.taxQ = el.value;
    clearTimeout(ui.qTimer);
    ui.qTimer = setTimeout(() => {
      rerender();
      const f = $('[data-fx="tax-q"]');
      if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    }, 250);
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-fx-form="taxrule"]');
    if (!f) return;
    ev.preventDefault();
    const match = norm(f.match.value);
    if (!match) return;
    const old = taxRules().find(r => norm(r.match) === match);
    S.saveFmeta({ ...(old || {}), type: 'taxrule', match, k: f.k.value });
  });

  window.TB_FIN_EXTRA = {
    PARTS: ['rueckblick', 'steuer'],
    view, notice, maintain, vorsteuer,
    leave() { ui.part = null; },
    hooks: { overview, wealth: wealthBox, rowChips, rowExtra },
    _test: { belegCheck, refundState, taxOf, freedom, review, monthlyCost, setBelege(list) { bel.list = list; bel.at = Date.now(); bel.error = ''; } },
  };
})();
