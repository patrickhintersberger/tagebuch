// Konten-Dashboard wie die Übersicht bei Finanzguru (Bereich „Konten“ der Finanzen-App): je Konto der aktuelle Stand
// und wann er zuletzt aktualisiert wurde, gruppiert nach Privat / Geschäftlich / Rücklagen. Nur Anzeige, keine eigenen Daten.
// Stand je Konto: letzter Kontostand aus den Buchungen oder von Hand (balancesAt in finanzen.js). „Aktualisiert“:
// bei Bankabruf-Konten der letzte Abruf des CRM bei der Bank (tb-bank-status, lastSync), sonst das Datum des Stands.
// Konten ohne Bewegung seit 120 Tagen mit Stand 0 € stehen zugeklappt unter „Alte Konten“.
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const F = window.TB_FINANZEN, L = F.lib, S = L.S, esc = L.esc, eur = L.eur, ms = L.ms;
  const BIZ_ACC = /commerz|amex|american express|gesch(ä|ae)ft|business/i; // wie acctBlock in finanzen.js
  const SAVE_ACC = /spar|depot|invest|generation|spaß|spass|immo|rücklag|ruecklag|weiterbild|spende|tagesgeld|steuer|kreditkonto|darlehen/i;
  const GROUPS = [['p', 'Privat'], ['b', 'Geschäftlich'], ['r', 'Rücklagen & Vermögen']];
  const block = (acc, meta) => (meta[acc] && meta[acc].blk) || (() => { const n = `${acc} ${(meta[acc] && meta[acc].label) || ''}`; return SAVE_ACC.test(n) ? 'r' : BIZ_ACC.test(n) ? 'b' : 'p'; })();
  // Bank-Kennzeichen statt Logo: Farbe und Kürzel nach dem Namen
  const BRANDS = [[/commerz|klassikgesch/i, '#ffcc00', '#111', 'CB'], [/hvb|hypo|unicredit|^\d{6,}$/i, '#e2231a', '#fff', 'HVB'], [/paypal|@/i, '#003087', '#fff', 'PP'],
    [/amex|american express/i, '#016fd0', '#fff', 'AX'], [/sparkasse/i, '#ff0000', '#fff', 'S'], [/ing\b|diba/i, '#ff6200', '#fff', 'ING'], [/trade republic/i, '#111', '#fff', 'TR'],
    [/bar(geld)?$|kasse/i, '#7a5af8', '#fff', '€']];
  const brand = (acc, bank) => BRANDS.find(([re]) => re.test(acc) || re.test(bank || '')) || [null, 'var(--surface-2, #e9ecf1)', 'var(--ink-2)', String(acc).replace(/[^A-Za-zÄÖÜ]/g, '').slice(0, 2).toUpperCase() || '€'];
  const open = { old: false };

  const fmtWhen = ms => {
    const d = new Date(ms), now = new Date();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((today - day) / 864e5), time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return diff === 0 ? `heute, ${time} Uhr` : diff === 1 ? `gestern, ${time} Uhr` : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}, ${time} Uhr`;
  };
  const fmtDay = iso => { const t = L.todayISO(); return iso === t ? 'heute' : new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: iso.slice(0, 4) === t.slice(0, 4) ? undefined : '2-digit' }); };

  function accounts() {
    const meta = L.acctMeta(), cfg = F.bankCfg() || {};
    let st = {}; try { st = JSON.parse(localStorage.getItem('tb-bank-status') || '{}'); } catch { /* egal */ }
    const bal = F._test.balancesAt(L.balanceIndex(S.finance), L.todayISO());
    // Bankabruf-Konten unter dem Namen, unter dem ihre Buchungen in der App stehen
    const bank = {};
    for (const a of st.accounts || []) bank[((cfg.map || {})[a.account]) || a.account] = a;
    const names = new Set([...Object.keys(bal), ...Object.keys(bank)]);
    const old = Date.now() - 120 * 864e5;
    return [...names].map(acc => {
      const b = bal[acc], k = bank[acc];
      const amount = k && k.balance != null && (!b || !b.manual) ? k.balance : b ? b.bal : null;
      const days = k && k.validUntil ? Math.ceil((Date.parse(k.validUntil) - Date.now()) / 864e5) : null;
      const synced = k && k.lastSync ? Date.parse(k.lastSync) : null;
      let when, src;
      if (synced) { when = fmtWhen(synced); src = 'bank'; }
      else if (b && b.manual) { when = fmtDay(b.date); src = 'hand'; }
      else if (b) { when = fmtDay(b.date); src = 'datei'; }
      else { when = ''; src = 'bank'; }
      const stale = !k && (!b || (Date.parse(b.date) < old && !b.bal));
      return { acc, label: L.acctLabel(acc, meta), bank: k && k.bank, blk: block(acc, meta), amount, when, src, renew: !!k && ((days != null && days <= 7) || !!k.lastError), expired: days != null && days <= 0, stale };
    }).sort((a, b) => (b.amount || 0) - (a.amount || 0));
  }

  function row(a) {
    const [, bg, fg, txt] = brand(a.acc, a.bank);
    const status = a.renew
      ? `<button class="kt-renew" data-kt="renew">${ms('autorenew')} ${a.expired ? 'Zugang erneuern' : 'Zugang bald erneuern'}</button>`
      : a.when ? `<small>${a.src === 'bank' ? 'Aktualisiert' : a.src === 'hand' ? 'Von Hand, Stand' : 'Stand'} ${esc(a.when)}${a.src === 'datei' ? ' · Datei' : ''}</small>` : '';
    return `<div class="kt-row"><span class="kt-logo" style="background:${bg};color:${fg}">${esc(txt)}</span>
      <div class="kt-name"><b>${esc(a.label)}</b>${status}</div>
      <b class="kt-bal ${a.amount == null ? '' : a.amount < 0 ? 'neg' : 'pos'}">${a.amount == null ? '–' : eur(a.amount)}</b></div>`;
  }
  const sum = list => list.reduce((s, a) => s + (a.amount || 0), 0);

  function view(main) {
    const all = accounts(), live = all.filter(a => !a.stale), old = all.filter(a => a.stale);
    let st = {}; try { st = JSON.parse(localStorage.getItem('tb-bank-status') || '{}'); } catch { /* egal */ }
    const cfg = F.bankCfg() || {};
    main.innerHTML = `<div class="page fin kt">
      <header class="page-head row"><div><h1>Konten</h1><p>Aktueller Stand aller Konten</p></div>
        ${cfg.key ? `<button class="btn ghost" data-kt="pull"${open.pulling ? ' disabled' : ''}>${ms('sync')} ${open.pulling ? 'Ruft ab …' : 'Aktualisieren'}</button>` : ''}</header>
      <section class="kt-total"><span>Gesamt</span><b class="${sum(live) < 0 ? 'neg' : ''}">${eur(sum(live))}</b>
        <small>${st.error ? `${ms('warning')} ${esc(st.error)}` : st.at ? `Zuletzt abgeholt ${esc(fmtWhen(st.at))}` : 'Noch kein Bankabruf'}</small></section>
      ${F.checkCount() ? `<button class="kt-check" data-kt="check"><span class="fin-badge">${F.checkCount()}</span><span>${F.checkCount() === 1 ? 'Buchung' : 'Buchungen'} bitte prüfen</span>${ms('chevron_right')}</button>` : ''}
      ${GROUPS.map(([k, name]) => { const list = live.filter(a => a.blk === k); return list.length ? `<details class="kt-group" open>
        <summary><h2>${name}</h2><span>${eur(sum(list))}</span>${ms('expand_more')}</summary>
        <div class="kt-card">${list.map(row).join('')}</div></details>` : ''; }).join('')}
      ${old.length ? `<details class="kt-group kt-old"${open.old ? ' open' : ''} data-kt-old><summary><h2>Alte Konten</h2><span>${old.length}</span>${ms('expand_more')}</summary>
        <p class="hint">Seit über 120 Tagen kein neuer Stand und 0 €.</p><div class="kt-card">${old.map(row).join('')}</div></details>` : ''}
      ${all.length ? '' : '<p class="hint">Noch keine Konten. Verbinde unter „Übersicht“ eine Bank oder lies eine Finanzguru-Datei ein.</p>'}
    </div>`;
  }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-kt]');
    if (!b || !b.closest('.kt')) return;
    if (b.dataset.kt === 'pull') {
      open.pulling = true; window.TB_FIN_RENDER();
      F.pull().finally(() => { open.pulling = false; window.TB_FIN_RENDER(); });
    } else if (b.dataset.kt === 'check') {
      window.TB_FIN_GO('uebersicht');
      const c = document.getElementById('fin-check'); if (c) c.scrollIntoView({ block: 'start' });
    } else if (b.dataset.kt === 'renew') { // Freigaben erneuern geht im Kasten „Automatischer Bankabruf“ der Übersicht
      location.hash = 'uebersicht'; window.TB_FIN_GO('uebersicht');
    }
  });
  document.addEventListener('toggle', ev => { if (ev.target.matches && ev.target.matches('[data-kt-old]')) open.old = ev.target.open; }, true);

  document.head.insertAdjacentHTML('beforeend', `<style>
    .kt-total { background: var(--surface); border-radius: var(--radius); box-shadow: var(--shadow); padding: 16px 18px; margin-bottom: 18px; display: grid; gap: 2px; }
    .kt-total span { color: var(--ink-2); font-size: 14px; }
    .kt-total b { font-size: 30px; font-weight: 700; letter-spacing: -.01em; color: var(--ok); font-variant-numeric: tabular-nums; }
    .kt-total small { color: var(--ink-3); font-size: 13px; display: flex; align-items: center; gap: 4px; }
    .kt .neg { color: var(--danger) !important; }
    .kt-group { margin-bottom: 18px; }
    .kt-group summary { list-style: none; display: flex; align-items: center; gap: 10px; cursor: pointer; padding: 4px 2px 10px; }
    .kt-group summary::-webkit-details-marker { display: none; }
    .kt-group summary h2 { font-size: 20px; font-weight: 700; flex: 1; }
    .kt-group summary span:not(.ms) { color: var(--ink-2); font-variant-numeric: tabular-nums; font-weight: 600; }
    .kt-group summary .ms { color: var(--accent); transition: transform .2s; }
    .kt-group:not([open]) summary .ms { transform: rotate(-90deg); }
    .kt-card { background: var(--surface); border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
    .kt-row { display: flex; align-items: center; gap: 12px; padding: 13px 16px; min-height: 64px; }
    .kt-row + .kt-row { border-top: 1px solid var(--line); }
    .kt-logo { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 800; letter-spacing: -.02em; }
    .kt-name { flex: 1; min-width: 0; display: grid; gap: 3px; justify-items: start; }
    .kt-name b { font-weight: 600; font-size: 15.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .kt-name small { color: var(--ink-3); font-size: 12.5px; }
    .kt-bal { flex: none; font-variant-numeric: tabular-nums; font-weight: 600; font-size: 15.5px; color: var(--ink); }
    .kt-bal.pos { color: var(--ok); }
    .kt-renew { border: 0; border-radius: 8px; padding: 4px 9px; background: var(--accent-soft); color: var(--accent); font: inherit; font-size: 12.5px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
    .kt-renew .ms { font-size: 16px; }
    .kt-old .kt-row { opacity: .6; }
    .kt-check { width: 100%; display: flex; align-items: center; gap: 10px; border: 0; background: var(--accent-soft); color: var(--ink); border-radius: var(--radius); padding: 13px 16px; margin: -6px 0 18px; font: inherit; font-weight: 600; cursor: pointer; text-align: left; }
    .kt-check span:nth-child(2) { flex: 1; }
    .kt-check .ms { color: var(--accent); }
  </style>`);

  window.TB_FIN_KONTEN = { view, _test: { accounts } };
})();
