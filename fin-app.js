// Finanzen als eigene App (finanzen.html, eigenes Symbol): gleiche Anmeldung, gleicher Speicher und gleiche Sync
// wie Daily, aber nur die Finanz-Bereiche. Neue Bankbuchungen erscheinen als Pop-up wie bei Finanzguru; ist die App
// im Hintergrund offen (z. B. am Mac) und Mitteilungen sind erlaubt, zusätzlich als Mitteilung des Systems.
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
  const PARTS = ['monat', 'uebersicht', 'planung', 'vorschau'];
  let part = PARTS.includes(location.hash.slice(1)) ? location.hash.slice(1) : (PARTS.includes(lsGet('fin-part')) ? lsGet('fin-part') : 'monat');

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function render() {
    document.querySelectorAll('#nav [data-part]').forEach(b => b.setAttribute('aria-current', b.dataset.part === part ? 'page' : 'false'));
    const btn = $('#sync-btn'); btn.dataset.status = S.status; btn.title = S.statusText || '';
    const nb = $('#notify-btn');
    if (nb) nb.hidden = !('Notification' in window) || Notification.permission !== 'default';
    F.view($('#main'), part);
    pops();
  }
  function go(p) {
    part = p; lsSet('fin-part', p);
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    $('#main').scrollTop = 0;
    render();
  }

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
  async function askNotify() {
    if (!('Notification' in window)) { toast('Dieser Browser kann keine Mitteilungen.'); return; }
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Mitteilungen an: neue Buchungen melden sich auch, wenn die App im Hintergrund offen ist.' : 'Mitteilungen wurden nicht erlaubt.');
    render();
  }

  document.addEventListener('click', ev => {
    const nav = ev.target.closest('#nav [data-part]');
    if (nav) { go(nav.dataset.part); return; }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'sync') {
      b.dataset.status = 'syncing';
      Promise.all([S.sync(), F.pull()]).then(() => { render(); toast(S.statusText || 'Abgeglichen'); });
    } else if (a === 'pops-close') { lsSet('fin-seen', String(Date.now())); pops(); }
    else if (a === 'pops-show') {
      lsSet('fin-seen', String(Date.now()));
      F.showBookings(b.dataset.date);
      go('uebersicht');
      const h = document.getElementById('fin-buchungen'); if (h) h.scrollIntoView({ block: 'start' });
    } else if (a === 'notify-on') askNotify();
  });
  window.addEventListener('hashchange', () => { const p = location.hash.slice(1); if (PARTS.includes(p) && p !== part) go(p); });

  // ---------- Start ----------
  S.ready.then(() => {
    S.onChange(render);
    render();
    Promise.resolve(S.sync()).then(() => F.pull());
    // Solange die App offen ist: alle 15 Minuten beim CRM nach neuen Buchungen fragen, und beim Zurückholen nach vorne
    setInterval(() => { S.sync(); F.pull(); }, 15 * 60e3);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { S.sync(); F.pull(); } });
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
