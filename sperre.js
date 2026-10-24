// Sperre: Ohne GitHub-Token mit Zugriff auf das private Daten-Repo startet die App nicht.
// Fremde, die den Link öffnen, sehen nur diese Anmeldung und können nichts anlegen.
// Der Token wird beim Anmelden gegen das Daten-Repo geprüft (privat, also nur mit gültigem Token erreichbar).
(function () {
  'use strict';
  const cfg = window.TB_CONFIG;
  // Auf Patricks Server (…/daily/) meldet man sich mit dem CRM-Login an. Das Token gilt dort für alle drei Apps.
  const ON_SERVER = /^\/daily(\/|$)/.test(location.pathname);
  const FIN = /finanzen\.html$/.test(location.pathname); // eigene Finanzen-App, gleiche Anmeldung
  const VM = /vermietung\.html$/.test(location.pathname); // eigene Vermietungs-App, gleiche Anmeldung
  let token = null, repo = null;
  try {
    token = localStorage.getItem('tb-token'); repo = localStorage.getItem('tb-repo');
    if (!token && ON_SERVER) {
      token = localStorage.getItem('rk-token') || localStorage.getItem('fit-token');
      if (token) localStorage.setItem('tb-token', token);
    }
  } catch {}
  if (token) return;
  window.TB_GESPERRT = true;
  repo = repo || `${cfg.owner}/${cfg.dataRepo}`;

  document.addEventListener('DOMContentLoaded', () => {
    const app = document.getElementById('app');
    if (app) app.remove();
    const box = document.createElement('div');
    box.className = 'sperre';
    box.innerHTML = `
      <form class="sperre-karte">
        ${VM ? '<div class="brand"><img src="vm-icon.svg" alt="" width="26" height="26"><b>Vermietung</b></div>' : FIN ? '<div class="brand"><img src="fin-icon.svg" alt="" width="26" height="26"><b>Finanzen</b></div>' : '<div class="brand"><span class="ms fill">auto_stories</span><b>Daily</b></div>'}
        ${ON_SERVER ? `<p>${VM ? 'Deine Vermietung ist privat.' : FIN ? 'Deine Finanzen sind privat.' : 'Dieses Tagebuch ist privat.'} Melde dich mit deinem CRM-Login an.</p>
        <input name="email" type="email" placeholder="E-Mail" autocomplete="username" required>
        <input name="password" type="password" placeholder="Passwort" autocomplete="current-password" required>`
        : `<p>Dieses Tagebuch ist privat. Zum Öffnen mit dem GitHub-Token anmelden.</p>
        <input name="token" type="password" placeholder="GitHub-Token (github_pat_…)" autocomplete="off" required>`}
        <button type="submit" class="btn wide">Anmelden</button>
        <p class="sperre-fehler" hidden></p>
      </form>`;
    document.body.appendChild(box);
    const form = box.querySelector('form');
    const err = box.querySelector('.sperre-fehler');
    const btn = form.querySelector('button');
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (ON_SERVER) return serverLogin();
      const t = String(new FormData(form).get('token') || '').replace(/\s+/g, '');
      if (!t) return;
      btn.disabled = true; err.hidden = true;
      let ok = false, msg = 'Dieser Token hat keinen Zugriff auf das Tagebuch.';
      try {
        const res = await fetch(`https://api.github.com/repos/${repo}`, {
          cache: 'no-store',
          headers: { 'Authorization': `Bearer ${t}`, 'Accept': 'application/vnd.github+json' },
        });
        ok = res.ok;
      } catch { msg = 'Keine Verbindung. Zum Anmelden wird Internet gebraucht.'; }
      if (ok) {
        try { localStorage.setItem('tb-token', t); } catch {}
        location.reload();
        return;
      }
      err.textContent = msg; err.hidden = false; btn.disabled = false;
    });

    async function serverLogin() {
      const fd = new FormData(form);
      btn.disabled = true; err.hidden = true;
      let msg = 'Keine Verbindung. Zum Anmelden wird Internet gebraucht.';
      try {
        const res = await fetch(`${location.origin}/store/login`, {
          method: 'POST', cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: String(fd.get('email') || '').trim(), password: String(fd.get('password') || '') }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.token) {
          try { ['tb-token', 'rk-token', 'fit-token'].forEach(k => localStorage.setItem(k, data.token)); } catch {}
          location.reload();
          return;
        }
        msg = data.message || `Anmeldung fehlgeschlagen (${res.status}).`;
      } catch {}
      err.textContent = msg; err.hidden = false; btn.disabled = false;
    }
  });
})();
