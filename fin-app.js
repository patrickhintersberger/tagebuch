// Finanzen als eigene App (finanzen.html, eigenes Symbol): gleiche Anmeldung, gleicher Speicher und gleiche Sync
// wie Daily, aber nur die Finanz-Bereiche. Neue Bankbuchungen erscheinen als Pop-up wie bei Finanzguru; ist die App
// im Hintergrund offen (z. B. am Mac) und Mitteilungen sind erlaubt, zusätzlich als Mitteilung des Systems. Bei
// geschlossener App meldet das CRM neue Buchungen per Push (Knopf „Mitteilungen einschalten“).
// Gesehen-Stand je Gerät in localStorage 'fin-seen' (Zeitpunkt), damit jede Buchung nur einmal aufpoppt.
(function () {
  if (window.TB_GESPERRT) return; // ohne Anmeldung startet nichts (sperre.js)
  'use strict';
  const S = window.TB_STORE, F = window.TB_FINANZEN;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = c => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
  const X = window.TB_FIN_EXTRA; // Rückblick, Steuermappe, Belege, Erstattungen, Freiheits-Zahl (fin-extra.js)
  const PARTS = ['konten', 'monat', 'uebersicht', 'jahr', 'vermoegen', 'kredite', 'planung', 'vorschau', 'rueckblick', 'steuer', 'gruppen'];
  const MORE = ['jahr', 'kredite', 'planung', 'vorschau', 'rueckblick', 'steuer']; // am Handy hinter „Mehr“
  let part = PARTS.includes(location.hash.slice(1)) ? location.hash.slice(1) : (PARTS.includes(lsGet('fin-part')) ? lsGet('fin-part') : 'monat');

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function render() {
    document.querySelectorAll('#nav [data-part], #fin-more [data-part]').forEach(b => b.setAttribute('aria-current', b.dataset.part === part ? 'page' : 'false'));
    const more = $('#nav .nav-more'); if (more) more.setAttribute('aria-current', MORE.includes(part) ? 'page' : 'false');
    // Zahl wie bei Finanzguru: Bankbuchungen, deren Kategorie noch bestätigt werden will
    const n = F.checkCount(), ov = $('#nav [data-part="uebersicht"]');
    ov.querySelectorAll('.fin-badge').forEach(x => x.remove());
    if (n) ov.insertAdjacentHTML('beforeend', `<i class="fin-badge" title="${n} Buchungen zu prüfen">${n}</i>`);
    const cur = $('#nav [aria-current="page"] span:not(.ms)'); $('#top-title').textContent = cur ? cur.textContent : 'Finanzen';
    const btn = $('#sync-btn'); btn.dataset.status = S.status; btn.title = S.statusText || '';
    const nb = $('#notify-btn');
    if (nb) nb.hidden = push.on || !F.bankCfg() || !(F.bankCfg() || {}).key;
    if (part === 'konten') window.TB_FIN_KONTEN.view($('#main')); // Konten-Dashboard wie Finanzguru (fin-konten.js)
    else if (part === 'gruppen') window.TB_FIN_GRUPPEN.view($('#main')); // Gruppen wie Splitwise (fin-gruppen.js)
    else if (X && X.PARTS.includes(part)) X.view($('#main'), part);
    else F.view($('#main'), part);
    if (X && !X.PARTS.includes(part)) X.leave();
    const note = X && X.notice(part), head = $('#main .page-head');
    if (note && head) head.insertAdjacentHTML('afterend', note);
    pushCard();
    pops();
    if (X) X.maintain();
  }
  window.TB_FIN_RENDER = () => render();
  window.TB_FIN_GO = p => go(p);
  function go(p) {
    if (part === 'gruppen' && p !== 'gruppen') window.TB_FIN_GRUPPEN.leave();
    part = p; lsSet('fin-part', p);
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    $('#main').scrollTop = 0;
    $('#fin-more').hidden = true;
    closeMenu();
    render();
  }
  // Handy: Menü mit den drei Strichen oben links wie in Daily
  function closeMenu() { $('#nav').classList.remove('open'); $('#nav-backdrop').hidden = true; }

  // ---------- Pop-ups bei neuen Bankbuchungen ----------
  // Erster Start auf einem Gerät: ab jetzt zählen, sonst käme die ganze Vorgeschichte auf einmal
  if (!lsGet('fin-seen')) lsSet('fin-seen', String(Date.now()));
  const seen = () => +(lsGet('fin-seen') || 0);
  function pops() {
    const box = $('#fin-pops');
    const list = F.newBank(seen());
    if (!list.length) { box.innerHTML = ''; return; }
    const card = t => `<div class="fin-pop" data-id="${esc(t.id)}"><div class="fin-pop-ic ${t.amount < 0 ? 'out' : 'in'}"><span class="ms">${t.amount < 0 ? 'arrow_upward' : 'arrow_downward'}</span></div>
      <div class="fin-pop-main"><small>${t.amount < 0 ? 'Neue Abbuchung' : 'Neuer Zahlungseingang'} · ${new Date(t.date).toLocaleDateString('de-DE')}</small><b>${esc(t.payee || (t.text || '').split('\n')[0] || 'Buchung')}</b><small>${esc(t.account || '')}</small></div>
      <b class="fin-pop-amt ${t.amount < 0 ? 'neg' : 'pos'}">${eur(t.amount)}</b></div>`;
    const shown = list.slice(0, 3);
    box.innerHTML = `<section class="fin-pop-box"><header><b>${list.length === 1 ? 'Neue Buchung' : `${list.length} neue Buchungen`}</b><button class="icon-btn" data-act="pops-close" aria-label="Alle als gesehen markieren"><span class="ms">close</span></button></header>
      ${shown.map(card).join('')}${list.length > shown.length ? `<p class="hint">und ${list.length - shown.length} weitere</p>` : ''}
      <div class="row-btns"><button class="btn ghost small" data-act="pops-close">Gesehen</button><button class="btn small" data-act="pops-show" data-date="${esc(list[0].date)}">Ansehen und zuordnen</button></div></section>`;
    notify(list);
  }
  // Mitteilung des Systems, wenn die App gerade nicht vorne ist (nur je Buchung einmal)
  async function notify(list) {
    if (document.visibilityState === 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const done = +(lsGet('fin-notified') || 0);
    const fresh = list.filter(t => (t.createdAt || 0) > done);
    if (!fresh.length) return;
    lsSet('fin-notified', String(Math.max(...fresh.map(t => t.createdAt || 0))));
    const t = fresh[0];
    const body = fresh.length === 1 ? `${t.payee || 'Buchung'}: ${eur(t.amount)}` : `${fresh.length} neue Buchungen, zuletzt ${t.payee || 'Buchung'}: ${eur(t.amount)}`;
    try {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      const opts = { body, icon: 'fin-icon-512.png', badge: 'fin-icon-192.png', tag: 'fin-neu', data: { url: './finanzen.html#uebersicht' } };
      if (reg) await reg.showNotification('Finanzen', opts); else new Notification('Finanzen', opts);
    } catch { /* egal */ }
  }

  // ---------- Push-Mitteilungen vom CRM (auch bei geschlossener App) ----------
  // Das CRM ruft die Banken selbst ab und meldet neue Buchungen per Web-Push an die hier angemeldeten Geräte.
  // Anmeldung mit Adresse und Schlüssel des Bankabrufs (fmeta '_bankabruf'), Endpunkt …/api/daily/push.
  // Eigener Service Worker fin-sw.js (Bereich ./finanzen.html), damit Daily seine Erinnerungs-Anmeldung behält.
  const push = { on: false, ready: false };
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const deviceLabel = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) || ios ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Gerät';
  const b64urlBytes = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - str.length % 4) % 4)), ch => ch.charCodeAt(0));
  const pushUrl = () => { const c = F.bankCfg(); return c && c.url && c.key ? c.url.replace(/\/finance\/?$/, '/push') : null; };
  const crm = (method, body) => fetch(pushUrl(), { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + F.bankCfg().key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Fehler ' + r.status); return d; });
  const finReg = () => navigator.serviceWorker.getRegistration('./finanzen.html');
  async function pushCheck() {
    try {
      const reg = 'serviceWorker' in navigator && 'PushManager' in window ? await finReg() : null;
      const sub = reg && await reg.pushManager.getSubscription();
      push.on = !!sub && Notification.permission === 'granted';
    } catch { push.on = false; }
    push.ready = true;
    S.ready.then(render);
  }
  function pushCard() {
    const head = $('#main .page-head');
    if (!push.ready || !pushUrl()) return;
    let html = '';
    if (!push.on && part !== 'vorschau' && part !== 'gruppen' && +(lsGet('fin-push-later') || 0) < Date.now()) {
      const hint = ios && !standalone()
        ? '<p class="hint">Auf dem iPhone geht das nur in der installierten App: in Safari auf Teilen → „Zum Home-Bildschirm“, die Finanzen-App von dort öffnen und hier einschalten.</p>'
        : !('PushManager' in window) ? '<p class="hint">Dieser Browser kann keine Mitteilungen.</p>'
        : `<div class="row-btns left"><button class="btn small" data-act="push-on"><span class="ms">notifications</span> Mitteilungen einschalten</button><button class="btn ghost small" data-act="push-later">Später</button></div>${Notification.permission === 'denied' ? '<p class="hint">Mitteilungen sind für diese App blockiert. Bitte in den Einstellungen des Geräts wieder erlauben.</p>' : ''}`;
      html = `<section class="set fin-push"><h3>Mitteilung bei neuen Buchungen</h3><p class="hint">Wie bei Finanzguru: „Neue Abbuchung: Amazon −25,37 €“ – auch wenn die App geschlossen ist. Das CRM fragt die Banken etwa alle 6 Stunden ab (mehr erlauben die Banken nicht).</p>${hint}</section>`;
    } else if (push.on && part === 'uebersicht') {
      html = `<section class="set fin-push"><p class="status" data-status="ok"><i class="sync-dot"></i>Mitteilungen bei neuen Buchungen sind auf diesem Gerät an</p><div class="row-btns left"><button class="btn ghost small" data-act="push-test">Test-Mitteilung</button><button class="btn ghost small danger" data-act="push-off">Ausschalten</button></div></section>`;
    }
    if (html && head) head.insertAdjacentHTML('afterend', html);
  }
  async function pushOn() {
    try {
      if (!('Notification' in window) || !('PushManager' in window)) throw new Error('Dieser Browser kann keine Mitteilungen.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('Mitteilungen wurden nicht erlaubt.'); return render(); }
      const { publicKey } = await crm('GET');
      const reg = await finReg() || await navigator.serviceWorker.register('fin-sw.js', { scope: './finanzen.html' });
      let sub = await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe().catch(() => {}); // evtl. mit anderem Schlüssel angemeldet
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlBytes(publicKey) });
      await crm('POST', { sub: sub.toJSON(), device: deviceLabel() });
      push.on = true;
      await crm('POST', { test: sub.endpoint }).catch(() => {});
      toast('Mitteilungen eingeschaltet – eine Test-Mitteilung ist unterwegs.');
    } catch (err) { toast('Einschalten fehlgeschlagen: ' + (err && err.message || err)); }
    render();
  }
  async function pushOff() {
    try {
      const reg = await finReg();
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) { await crm('DELETE', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
      push.on = false; toast('Mitteilungen auf diesem Gerät ausgeschaltet.');
    } catch (err) { toast('Ausschalten fehlgeschlagen: ' + (err && err.message || err)); }
    render();
  }
  async function pushTest() {
    try {
      const sub = await (await finReg()).pushManager.getSubscription();
      const r = await crm('POST', { test: sub.endpoint });
      toast(r.sent ? 'Test-Mitteilung gesendet.' : 'Dieses Gerät ist beim CRM nicht mehr angemeldet – bitte aus- und wieder einschalten.');
    } catch (err) { toast('Test fehlgeschlagen: ' + (err && err.message || err)); }
  }

  document.addEventListener('click', ev => {
    const nav = ev.target.closest('#nav [data-part], #fin-more [data-part]');
    if (nav) { go(nav.dataset.part); return; }
    const b = ev.target.closest('[data-act]');
    // Menü „Mehr“ schließt bei jedem Tippen daneben
    if (!(b && b.dataset.act === 'more') && !ev.target.closest('#fin-more')) $('#fin-more').hidden = true;
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'menu') { $('#nav').classList.add('open'); $('#nav-backdrop').hidden = false; return; }
    if (a === 'menu-close') { closeMenu(); return; }
    if (a === 'more') { const m = $('#fin-more'); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); return; }
    if (a === 'sync') {
      $('#fin-more').hidden = true; closeMenu();
      b.dataset.status = 'syncing';
      Promise.all([S.sync(), F.pull()]).then(() => { render(); toast(S.statusText || 'Abgeglichen'); });
    } else if (a === 'pops-close') { lsSet('fin-seen', String(Date.now())); pops(); }
    else if (a === 'pops-show') {
      lsSet('fin-seen', String(Date.now()));
      F.showBookings(b.dataset.date);
      go('uebersicht');
      const h = document.getElementById('fin-buchungen'); if (h) h.scrollIntoView({ block: 'start' });
    } else if (a === 'notify-on' || a === 'push-on') pushOn();
    else if (a === 'push-off') pushOff();
    else if (a === 'push-test') pushTest();
    else if (a === 'push-later') { lsSet('fin-push-later', String(Date.now() + 14 * 864e5)); render(); }
  });
  window.addEventListener('hashchange', () => { const p = location.hash.slice(1); if (PARTS.includes(p) && p !== part) go(p); });

  // ---------- Start ----------
  S.ready.then(() => {
    S.onChange(render);
    render();
    Promise.resolve(S.sync()).then(() => F.pull());
    // Gruppen-Salden für „Offen bei anderen“ auch ohne die Seite Gruppen zu öffnen
    window.TB_FIN_GRUPPEN.refresh().then(ok => { if (ok && part !== 'gruppen') render(); });
    // Solange die App offen ist: alle 15 Minuten beim CRM nach neuen Buchungen fragen, und beim Zurückholen nach vorne
    setInterval(() => { S.sync(); F.pull(); }, 15 * 60e3);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { S.sync(); F.pull(); } });
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // eigener Bereich nur für finanzen.html (siehe fin-sw.js)
    navigator.serviceWorker.register('fin-sw.js', { scope: './finanzen.html' }).catch(() => {}).then(pushCheck);
  }
})();
