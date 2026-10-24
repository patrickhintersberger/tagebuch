// Bereich „Gruppen“ der Finanzen-App (Patricks Seite). Die Gruppen-Ansicht selbst kommt aus gruppen.js.
// Hier: Gruppen anlegen und bearbeiten, Einladungslink (WhatsApp, kopieren, zurückziehen, neu) und die Verknüpfung
// mit Patricks eigenen Bankbuchungen:
// - Ausgabe, die Patrick bezahlt hat → Anteile der anderen werden split-Anteile der Bankbuchung
//   (split: [{who, a, g: '<Gruppe>:<Eintrag>'}]), damit bei ihm nur sein eigener Teil zählt.
// - Ausgleich an/von Patrick → die Überweisung wird Rückzahlung (repay: <Name>, rg: '<Gruppe>:<Eintrag>').
// Die Verknüpfung liegt nur in Patricks Finanzdaten, der Server und die Gäste sehen davon nichts. Ändert sich eine
// verknüpfte Ausgabe in der Gruppe (auch durch den Gast), passt die App die Anteile beim nächsten Laden an.
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const S = window.TB_STORE, G = window.TB_GRUPPEN;
  const { esc, eur, nameOf } = G;
  const $ = (s, r = document) => r.querySelector(s);
  const ms = n => `<span class="ms">${n}</span>`;
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
  const ui = { gid: lsGet('fin-grp') || null, creating: false, editOpen: false, linkOpen: null, msg: '', groups: null, err: '' };
  try { ui.groups = JSON.parse(lsGet('fin-groups') || 'null'); } catch { ui.groups = null; }
  let ctl = null;

  const api = async (method, p, body) => {
    const r = await fetch(location.origin + '/store/groups' + p, {
      method, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + (lsGet('tb-token') || ''), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!r) throw new Error('Keine Verbindung zum Server.');
    const d = await r.json().catch(() => ({}));
    if (r.status === 404 && !d.message) throw new Error('Gruppen gehen nur in der Online-Version auf dem Server.');
    if (!r.ok) throw new Error(d.message || `Fehler ${r.status}`);
    return d;
  };
  const cache = list => { ui.groups = list; lsSet('fin-groups', JSON.stringify(list.map(g => ({ ...g, invite: undefined })))); };
  const meId = g => (g.members.find(m => m.me) || {}).id;
  const inviteUrl = key => new URL('gruppe.html#' + key, location.href.split('#')[0]).href;
  const waText = (g, key) => `Hi! Ich habe in meiner Finanzen-App die Gruppe „${g.name}“ angelegt. Über diesen Link kannst du unsere gemeinsamen Ausgaben eintragen und siehst, wer wem was schuldet (ohne Anmeldung):\n${inviteUrl(key)}`;

  // ---------- Verknüpfung mit Bankbuchungen ----------
  const ref = (g, it) => `${g.id}:${it.id}`;
  const linked = r => S.finance.find(t => (t.split || []).some(x => x.g === r) || t.rg === r);
  const txLabel = t => `${new Date(t.date).toLocaleDateString('de-DE')} · ${t.payee || (t.text || '').split('\n')[0] || 'Buchung'} · ${eur(t.amount)}`;
  const others = (g, it) => g.members.filter(m => !m.me && (it.shares || {})[m.id] > 0).map(m => ({ who: m.name, a: it.shares[m.id] }));
  function linkable(g, it) {
    const me = meId(g);
    if (it.kind === 'settle') return it.from === me || it.to === me;
    return it.paidBy === me && others(g, it).length > 0;
  }
  function candidates(g, it) {
    const me = meId(g), d0 = Date.parse(it.date);
    const out = it.kind === 'settle' ? it.from === me : true; // Ausgabe/Überweisung von mir: Abbuchung
    return S.finance.filter(t => t.kind !== 'summary' && (out ? t.amount < 0 : t.amount > 0) && !t.repay && !t.rg
      && (it.kind === 'settle' ? !(t.split || []).length : true)
      && Math.abs(Date.parse(t.date) - d0) <= 21 * 864e5)
      .map(t => ({ t, diff: Math.abs(Math.abs(t.amount) - it.amount), days: Math.abs(Date.parse(t.date) - d0) }))
      .sort((a, b) => a.diff - b.diff || a.days - b.days).slice(0, 8);
  }
  /** Erwarteter Stand der Bankbuchung t für den Gruppen-Eintrag it (oder ohne Verknüpfung, wenn it fehlt). */
  function apply(t, r, g, it) {
    const n = { ...t };
    const rest = (t.split || []).filter(x => x.g !== r);
    if (t.rg === r) { delete n.repay; delete n.rg; }
    if (rest.length) n.split = rest; else delete n.split;
    if (!it || !linkable(g, it)) return n;
    if (it.kind === 'settle') {
      const other = it.from === meId(g) ? it.to : it.from;
      return { ...n, repay: nameOf(g, other), rg: r };
    }
    return { ...n, split: [...rest, ...others(g, it).map(x => ({ ...x, g: r }))] };
  }
  const splitTotal = t => (t.split || []).reduce((s, x) => s + (x.a || 0), 0);
  function link(g, it, txId) {
    const t = S.finance.find(x => x.id === txId);
    if (!t) return;
    const r = ref(g, it);
    const n = apply(t, r, g, it);
    if (n.split && splitTotal(n) > Math.abs(t.amount)) { ui.msg = 'Die Anteile der anderen sind größer als diese Buchung – bitte eine andere wählen.'; return; }
    const old = linked(r);
    if (old && old.id !== t.id) S.saveFinance([apply(old, r, g, null)], true);
    S.saveFinance([n], true);
    ui.msg = it.kind === 'settle' ? `„${t.payee || 'Buchung'}“ ist jetzt Rückzahlung von/an ${n.repay} und zählt nicht als Einnahme oder Ausgabe.`
      : `Verknüpft: bei „${t.payee || 'Buchung'}“ zählt für dich nur noch ${eur(t.amount + splitTotal(n))}.`;
  }
  /** Nach jedem Laden: verknüpfte Buchungen an den aktuellen Stand der Gruppe anpassen. */
  function syncLinks(g) {
    const pre = g.id + ':';
    const changed = [];
    for (const t of S.finance) {
      const refs = new Set([...(t.split || []).map(x => x.g), t.rg].filter(r => r && r.startsWith(pre)));
      if (!refs.size) continue;
      let n = t;
      for (const r of refs) n = apply(n, r, g, g.items.find(i => i.id === r.slice(pre.length)));
      if (JSON.stringify(n.split || null) !== JSON.stringify(t.split || null) || n.repay !== t.repay || n.rg !== t.rg) {
        if (n.split && splitTotal(n) > Math.abs(n.amount)) continue; // passt nicht mehr, so lassen
        changed.push(n);
      }
    }
    if (changed.length) S.saveFinance(changed, true);
  }
  function unlinkGroup(gid) {
    const pre = gid + ':';
    const changed = S.finance.filter(t => (t.split || []).some(x => (x.g || '').startsWith(pre)) || (t.rg || '').startsWith(pre)).map(t => {
      const n = { ...t, split: (t.split || []).filter(x => !(x.g || '').startsWith(pre)) };
      if (!n.split.length) delete n.split;
      if ((t.rg || '').startsWith(pre)) { delete n.repay; delete n.rg; }
      return n;
    });
    if (changed.length) S.saveFinance(changed, true);
  }

  function extra(g, it) {
    if (!linkable(g, it)) return '';
    const r = ref(g, it), t = linked(r);
    if (t) return `<div class="grp-bank">${ms('link')}<span>${it.kind === 'settle' ? 'Rückzahlung' : 'Bankbuchung'}: ${esc(txLabel(t))}</span><button class="grp-link" data-g="o-unlink" data-id="${esc(it.id)}">lösen</button></div>`;
    if (ui.linkOpen !== it.id) return `<div class="grp-bank"><button class="grp-link" data-g="o-link" data-id="${esc(it.id)}">${ms('link')} ${it.kind === 'settle' ? 'Überweisung in deinen Buchungen markieren' : 'Mit deiner Bankbuchung verknüpfen'}</button></div>`;
    const c = candidates(g, it);
    return `<div class="grp-pick"><p class="hint">${it.kind === 'settle' ? 'Welche Überweisung war das?' : 'Welche Abbuchung war das? Danach zählt dort nur noch dein Anteil.'}</p>
      ${c.length ? c.map(x => `<button class="grp-cand" data-g="o-pick" data-id="${esc(it.id)}" data-tx="${esc(x.t.id)}"><span>${esc(txLabel(x.t))}</span>${!x.diff ? '<small>gleicher Betrag</small>' : ''}</button>`).join('')
        : '<p class="hint">Keine passende Buchung in den 3 Wochen um das Datum.</p>'}
      <button class="btn ghost small" data-g="o-link-close">Abbrechen</button></div>`;
  }

  // ---------- Kopf der Gruppe (nur Patrick) ----------
  function head(g, editing) {
    const key = g.invite, msg = ui.msg;
    ui.msg = ''; // Meldung nur einmal zeigen
    const title = `<header class="page-head row"><div><button class="grp-link grp-back" data-g="o-back">${ms('arrow_back')} Alle Gruppen</button><h1>${esc(g.name)}</h1><p>${g.members.map(m => esc(m.name) + (m.me ? ' (du)' : '')).join(', ')}</p></div></header>`;
    if (editing) return title; // beim Eintragen nur der Name, damit das Formular oben steht
    return `${title}
      ${msg ? `<p class="fin-msg">${esc(msg)}</p>` : ''}
      <section class="set grp-invite">${key
        ? `<div class="row-btns left"><a class="btn grp-wa" href="https://wa.me/?text=${encodeURIComponent(waText(g, key))}" target="_blank" rel="noopener">${ms('share')} Per WhatsApp einladen</a><button class="btn ghost small" data-g="o-copy">${ms('content_copy')} Link kopieren</button></div>
          <details class="grp-more"><summary>Link verwalten</summary><p class="hint">Wer den Link hat, sieht nur diese Gruppe und kann dort Ausgaben eintragen und ändern – nichts sonst. Ein neuer Link macht den alten sofort ungültig.</p>
          <div class="row-btns left"><button class="btn ghost small" data-g="o-invite">Neuen Link erzeugen</button><button class="btn ghost small danger" data-g="o-revoke">Link zurückziehen</button></div></details>`
        : `<p class="hint">Lade die anderen mit einem Link ein. Sie brauchen kein Konto und sehen nur diese Gruppe.</p><button class="btn" data-g="o-invite">${ms('share')} Einladungslink erstellen</button>`}
      </section>
      <details class="set grp-editbox"${ui.editOpen ? ' open' : ''}><summary data-g="o-edit-toggle">Gruppe bearbeiten</summary>
        <form class="grp-edit">
          <label class="grp-f"><span>Name</span><input name="name" value="${esc(g.name)}" maxlength="60" required></label>
          <div class="grp-f"><span>Mitglieder</span>${g.members.map(m => `<input class="grp-mem" data-id="${esc(m.id)}" value="${esc(m.name)}" maxlength="40"${m.me ? ' data-me="1" required' : ''} aria-label="Mitglied">`).join('')}
            <input class="grp-mem" placeholder="Neues Mitglied" maxlength="40" aria-label="Neues Mitglied"></div>
          <p class="hint">Namen leeren entfernt ein Mitglied (nur ohne Einträge).</p>
          <div class="row-btns"><button type="button" class="btn ghost small danger" data-g="o-delete">Gruppe löschen</button><button class="btn small">Speichern</button></div>
        </form></details>`;
  }

  async function act(a, b, g, c) {
    const it = g && b.dataset.id ? g.items.find(x => x.id === b.dataset.id) : null;
    try {
      if (a === 'o-back') { ui.gid = null; lsSet('fin-grp', ''); leave(); view($('#main')); }
      else if (a === 'o-invite') {
        if (g.invite && !confirm('Neuen Link erzeugen? Der bisherige Link funktioniert dann nicht mehr.')) return;
        await api('POST', `/${g.id}/invite`);
        ui.msg = g.invite ? 'Neuer Link erzeugt – der alte gilt nicht mehr.' : 'Link erstellt. Jetzt per WhatsApp verschicken.';
        await c.refresh(true);
      } else if (a === 'o-revoke') {
        if (!confirm('Link zurückziehen? Wer ihn hat, kommt dann nicht mehr in die Gruppe.')) return;
        await api('DELETE', `/${g.id}/invite`);
        ui.msg = 'Link zurückgezogen.'; await c.refresh(true);
      } else if (a === 'o-copy') {
        try { await navigator.clipboard.writeText(inviteUrl(g.invite)); ui.msg = 'Link kopiert.'; } catch { prompt('Link zum Kopieren:', inviteUrl(g.invite)); }
        c.render();
      } else if (a === 'o-edit-toggle') { ui.editOpen = !b.closest('details').open; }
      else if (a === 'o-delete') {
        if (!confirm(`Gruppe „${g.name}“ mit allen Einträgen löschen? Der Einladungslink funktioniert dann nicht mehr.`)) return;
        await api('DELETE', `/${g.id}`);
        unlinkGroup(g.id);
        ui.gid = null; ui.editOpen = false; lsSet('fin-grp', ''); ui.msg = `„${g.name}“ gelöscht.`; leave(); view($('#main'));
      } else if (a === 'o-link') { ui.linkOpen = it && it.id; c.render(); }
      else if (a === 'o-link-close') { ui.linkOpen = null; c.render(); }
      else if (a === 'o-pick') { link(g, it, b.dataset.tx); ui.linkOpen = null; c.render(); }
      else if (a === 'o-unlink') { const t = linked(ref(g, it)); if (t) S.saveFinance([apply(t, ref(g, it), g, null)], true); ui.msg = 'Verknüpfung gelöst.'; c.render(); }
      else return false;
    } catch (e) { ui.msg = e.message || String(e); c.render(); }
    return true;
  }

  // ---------- Liste und Anlegen ----------
  function listHtml() {
    const gs = ui.groups || [];
    const my = n => n > 0 ? `<b class="pos">du bekommst ${eur(n)}</b>` : n < 0 ? `<b class="neg">du schuldest ${eur(-n)}</b>` : '<b>ausgeglichen</b>';
    return `<div class="page fin grp-owner">
      <header class="page-head row"><div><h1>Gruppen</h1><p>Ausgaben mit Freunden teilen – wie Splitwise</p></div>${ui.creating ? '' : `<button class="btn" data-og="new">${ms('add')} Neue Gruppe</button>`}</header>
      ${ui.msg ? `<p class="fin-msg">${esc(ui.msg)}</p>` : ''}
      ${ui.err ? `<p class="grp-err">${esc(ui.err)}</p>` : ''}
      ${ui.creating ? `<form class="set grp-form grp-create"><h3>Neue Gruppe</h3>
        <label class="grp-f"><span>Name</span><input name="name" placeholder="z. B. Urlaub Kroatien" maxlength="60" required autocomplete="off"></label>
        <label class="grp-f"><span>Dein Name</span><input name="me" value="${esc(lsGet('fin-myname') || 'Patrick')}" maxlength="40" required autocomplete="off"></label>
        <label class="grp-f"><span>Wer ist noch dabei?</span><input name="others" placeholder="z. B. Sascha, Larissa" required autocomplete="off"></label>
        <p class="hint">Mehrere Namen mit Komma trennen. Mitglieder kannst du später noch ändern.</p>
        <div class="row-btns"><button type="button" class="btn ghost small" data-og="cancel">Abbrechen</button><button class="btn small">Anlegen</button></div></form>` : ''}
      ${gs.length ? `<div class="list grp-groups">${gs.map(g => `<button class="grp-row" data-og="open" data-id="${esc(g.id)}">
          <span class="grp-ic">${ms('group')}</span><span class="grp-main"><b>${esc(g.name)}</b><small>${g.members.map(m => esc(m.name)).join(', ')} · ${g.items.length} ${g.items.length === 1 ? 'Eintrag' : 'Einträge'}</small></span>
          <span class="grp-amt">${my(G.balances(g)[meId(g)] || 0)}</span></button>`).join('')}</div>`
        : ui.groups && !ui.creating ? '<section class="set"><h3>Noch keine Gruppe</h3><p class="hint">Lege eine Gruppe an (z. B. „Urlaub“ mit Sascha), lade die anderen per WhatsApp-Link ein und tragt beide eure Ausgaben ein. Die App rechnet aus, wer wem wie viel zahlt.</p></section>' : ''}
      ${!ui.groups && !ui.err ? '<p class="hint">Lädt …</p>' : ''}
      ${window.TB_FINANZEN.debtsHtml()}
    </div>`;
  }
  async function loadList(main) {
    try { const d = await api('GET', ''); cache(d.groups); ui.err = ''; d.groups.forEach(syncLinks); }
    catch (e) { ui.err = e.message || String(e); }
    if (!ui.gid && main.querySelector('.grp-owner') && !main.querySelector('.grp-create')) main.innerHTML = listHtml();
  }

  function detail(main, gid) {
    main.innerHTML = '<div class="page fin grp-owner" data-gid="' + esc(gid) + '"><div class="grp-box"></div></div>';
    const cached = (ui.groups || []).find(g => g.id === gid);
    ctl = G.mount($('.grp-box', main), {
      load: () => api('GET', '/' + encodeURIComponent(gid)),
      put: it => api('PUT', `/${gid}/items/${encodeURIComponent(it.id)}`, it),
      del: id => api('DELETE', `/${gid}/items/${encodeURIComponent(id)}`),
      me: meId, head, extra, act: (a, b, g, c) => { if (!a.startsWith('o-')) return false; act(a, b, g, c); return true; },
      hold: () => ui.editOpen || !!ui.linkOpen,
      loaded: g => { syncLinks(g); if (ui.groups) cache(ui.groups.map(x => (x.id === g.id ? g : x))); },
    });
    if (cached && !ctl.group) { ctl.group = cached; ctl.render(); }
  }

  function view(main) {
    // schon offen (z. B. nach einer Änderung der Finanzdaten): nur neu zeichnen, Formulare bleiben
    const open = main.querySelector('.grp-owner');
    if (open && ui.gid && open.dataset.gid === ui.gid && ctl) { if (!ctl.editing && !ui.editOpen) ctl.render(); return; }
    if (open && !ui.gid && !open.dataset.gid) return;
    leave();
    if (ui.gid) return detail(main, ui.gid);
    main.innerHTML = listHtml();
    loadList(main);
  }
  function leave() { if (ctl) { ctl.stop(); ctl = null; } ui.linkOpen = null; }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-og]');
    if (!b || !b.closest('.grp-owner')) return;
    const a = b.dataset.og, main = $('#main');
    if (a === 'new') { ui.creating = true; ui.msg = ''; main.innerHTML = listHtml(); const f = $('.grp-create input', main); if (f) f.focus(); }
    else if (a === 'cancel') { ui.creating = false; main.innerHTML = listHtml(); }
    else if (a === 'open') { ui.gid = b.dataset.id; ui.msg = ''; ui.editOpen = false; lsSet('fin-grp', ui.gid); leave(); detail(main, ui.gid); main.scrollTop = 0; }
  });
  document.addEventListener('submit', async ev => {
    const f = ev.target.closest && ev.target.closest('.grp-create, .grp-edit');
    if (!f || !f.closest('.grp-owner')) return;
    ev.preventDefault();
    const main = $('#main');
    try {
      if (f.classList.contains('grp-create')) {
        const me = f.me.value.trim();
        const names = f.others.value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
        lsSet('fin-myname', me);
        const g = await api('POST', '', { name: f.name.value, members: [{ name: me, me: true }, ...names.map(name => ({ name }))] });
        ui.creating = false; ui.groups = [...(ui.groups || []), g]; cache(ui.groups);
        ui.gid = g.id; lsSet('fin-grp', g.id); ui.msg = `Gruppe „${g.name}“ angelegt. Jetzt den Einladungslink erstellen und per WhatsApp schicken.`;
        detail(main, g.id);
      } else {
        const g = ctl && ctl.group;
        if (!g) return;
        const members = [...f.querySelectorAll('.grp-mem')].map(i => ({ id: i.dataset.id, name: i.value.trim(), me: !!i.dataset.me })).filter(m => m.name);
        await api('PATCH', '/' + g.id, { name: f.name.value, members });
        ui.editOpen = false; ui.msg = 'Gruppe gespeichert.';
        await ctl.refresh(true);
      }
    } catch (e) {
      ui.msg = e.message || String(e);
      if (f.classList.contains('grp-create')) { const p = f.querySelector('.grp-err') || f.insertBefore(document.createElement('p'), f.querySelector('.row-btns')); p.className = 'grp-err'; p.textContent = ui.msg; ui.msg = ''; }
      else if (ctl) ctl.render();
    }
  });

  // Für „Offen bei anderen“: Gruppen aus dem Zwischenspeicher, refresh() holt sie im Hintergrund neu vom Server
  const groups = () => { if (ui.groups) return ui.groups; try { return JSON.parse(lsGet('fin-groups') || '[]'); } catch { return []; } };
  async function refresh() { try { const d = await api('GET', ''); cache(d.groups); d.groups.forEach(syncLinks); return true; } catch { return false; } }
  window.TB_FIN_GRUPPEN = { view, leave, groups, refresh };
})();
