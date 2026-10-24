// Gruppen wie bei Splitwise: Ausgaben mit Freunden teilen, die App rechnet aus, wer wem was zahlt.
// Diese Datei nutzen beide Seiten: Patricks Finanzen-App (Bereich „Gruppen“, fin-gruppen.js) und die Gast-Seite
// gruppe.html, die Freunde über den Einladungslink öffnen (ohne Konto, Schlüssel steht hinter dem #).
// Daten liegen auf dem Server (MCP-Server, store/groups.ts), nicht im Gerätespeicher; Beträge immer in Cent.
// Eintrag: Ausgabe {kind: 'expense', what, amount, paidBy, shares: {Mitglied: Cent}, mode: equal|exact, date}
// oder Ausgleich {kind: 'settle', from, to, amount, date}.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = c => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const ms = n => `<span class="ms">${n}</span>`;
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const rid = p => p + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  // „12,50“, „12.50“, „1.234,56“, „12 €“ → Cent; null bei Unsinn
  function cents(str) {
    let s = String(str == null ? '' : str).replace(/[\s€]/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
    if (!/^-?\d*(\.\d{0,2})?$/.test(s) || s === '.' || s === '-') return null;
    return Math.round(parseFloat(s) * 100);
  }
  const euroInput = c => c ? (c / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';

  // ---------- Rechnen ----------
  /** Gleich aufteilen auf den Cent: Rest-Cents gehen der Reihe nach an die ersten. */
  function equalShares(amount, ids) {
    if (!ids.length) return {};
    const base = Math.floor(amount / ids.length), rest = amount - base * ids.length;
    return Object.fromEntries(ids.map((id, i) => [id, base + (i < rest ? 1 : 0)]));
  }
  /** Saldo je Mitglied: + bekommt Geld, − schuldet. */
  function balances(g) {
    const net = Object.fromEntries(g.members.map(m => [m.id, 0]));
    for (const it of g.items) {
      if (it.kind === 'settle') { net[it.from] = (net[it.from] || 0) + it.amount; net[it.to] = (net[it.to] || 0) - it.amount; continue; }
      net[it.paidBy] = (net[it.paidBy] || 0) + it.amount;
      for (const [k, v] of Object.entries(it.shares || {})) net[k] = (net[k] || 0) - v;
    }
    return net;
  }
  /** Möglichst wenige Überweisungen: immer der größte Schuldner an den größten Gläubiger (höchstens n−1). */
  function plan(net) {
    const cred = Object.entries(net).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }));
    const debt = Object.entries(net).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }));
    const out = [];
    while (cred.length && debt.length) {
      cred.sort((a, b) => b.v - a.v); debt.sort((a, b) => b.v - a.v);
      const c = cred[0], d = debt[0], a = Math.min(c.v, d.v);
      out.push({ from: d.id, to: c.id, amount: a });
      c.v -= a; d.v -= a;
      if (!c.v) cred.shift();
      if (!d.v) debt.shift();
    }
    return out;
  }
  const nameOf = (g, id) => (g.members.find(m => m.id === id) || { name: '?' }).name;
  const sorted = g => [...g.items].sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt || 0) - (a.updatedAt || 0));

  // ---------- Ansicht einer Gruppe ----------
  // o: { load() → Gruppe, put(item), del(id), me(g) → eigene Mitglieds-ID, head(g, formOffen) → HTML oben, extra(g, item) → HTML
  //      unter einem Eintrag, act(name, button, g) → true wenn erledigt, sub(g) → Zeile unter dem Namen }
  function mount(el, o) {
    const st = { g: null, form: null, msg: '', err: '', open: null };
    const you = id => (o.me && st.g && o.me(st.g) === id);
    const who = id => you(id) ? 'du' : nameOf(st.g, id);
    const Who = id => you(id) ? 'Du' : nameOf(st.g, id);
    const dir = id => you(id) ? 'dir' : nameOf(st.g, id); // „Sascha zahlt dir“

    function itemRow(it) {
      const g = st.g, me = o.me(g);
      let main, sub, amt, mine = '';
      if (it.kind === 'settle') {
        main = `${esc(Who(it.from))} ${you(it.from) ? 'hast' : 'hat'} ${esc(dir(it.to))} Geld gegeben`;
        sub = 'Ausgleich';
        amt = eur(it.amount);
      } else {
        main = esc(it.what);
        sub = `${esc(Who(it.paidBy))} ${you(it.paidBy) ? 'hast' : 'hat'} bezahlt`;
        amt = eur(it.amount);
        const share = (it.shares || {})[me] || 0;
        const lent = it.paidBy === me ? it.amount - share : -share;
        mine = lent > 0 ? `<small class="pos">du bekommst ${eur(lent)}</small>` : lent < 0 ? `<small class="neg">dein Anteil ${eur(-lent)}</small>` : '<small>nicht beteiligt</small>';
      }
      const extra = o.extra ? o.extra(g, it) : '';
      return `<div class="grp-item" data-id="${esc(it.id)}">
        <button class="grp-row" data-g="edit" data-id="${esc(it.id)}">
          <span class="grp-date">${new Date(it.date + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>
          <span class="grp-ic${it.kind === 'settle' ? ' settle' : ''}">${ms(it.kind === 'settle' ? 'swap_horiz' : 'receipt_long')}</span>
          <span class="grp-main"><b>${main}</b><small>${sub}</small></span>
          <span class="grp-amt"><b>${amt}</b>${mine}</span>
        </button>${extra}</div>`;
    }

    function expenseForm(f) {
      const g = st.g, it = f.item || {}, me = o.me(g);
      const paid = it.paidBy || f.paidBy || me;
      const shares = it.shares || {};
      const inEq = id => it.id ? (shares[id] || 0) > 0 : true;
      const mode = it.mode || 'equal';
      return `<form class="set grp-form" data-g-form="expense" data-mode="${mode}">
        <h3>${it.id ? 'Ausgabe ändern' : 'Neue Ausgabe'}</h3>
        <label class="grp-f"><span>Wofür?</span><input name="what" value="${esc(it.what || '')}" placeholder="z. B. Abendessen" maxlength="120" required autocomplete="off"></label>
        <div class="grp-two">
          <label class="grp-f"><span>Betrag</span><input name="amount" inputmode="decimal" value="${euroInput(it.amount)}" placeholder="0,00" required autocomplete="off"></label>
          <label class="grp-f"><span>Datum</span><input name="date" type="date" value="${esc(it.date || today())}" required></label>
        </div>
        <label class="grp-f"><span>Bezahlt von</span><select name="paidBy">${g.members.map(m => `<option value="${esc(m.id)}"${m.id === paid ? ' selected' : ''}>${esc(you(m.id) ? m.name + ' (du)' : m.name)}</option>`).join('')}</select></label>
        <div class="grp-f"><span>Aufgeteilt auf</span>
          <div class="chips grp-mode"><button type="button" class="chip" data-g="mode" data-m="equal" aria-pressed="${mode === 'equal'}">Gleich</button><button type="button" class="chip" data-g="mode" data-m="exact" aria-pressed="${mode === 'exact'}">Eigene Beträge</button></div>
          <div class="grp-shares">${g.members.map(m => `<div class="grp-share" data-m="${esc(m.id)}">
            <label class="grp-eq"><input type="checkbox" name="eq" value="${esc(m.id)}"${inEq(m.id) ? ' checked' : ''}><span>${esc(m.name)}${you(m.id) ? ' (du)' : ''}</span></label>
            <small class="grp-eqv"></small>
            <input class="grp-ex" name="ex-${esc(m.id)}" inputmode="decimal" placeholder="0,00" value="${mode === 'exact' ? euroInput(shares[m.id]) : ''}" aria-label="Anteil ${esc(m.name)}" autocomplete="off">
          </div>`).join('')}</div>
          <p class="hint grp-rest"></p>
        </div>
        <label class="grp-f"><span>Notiz (optional)</span><input name="note" value="${esc(it.note || '')}" maxlength="300" autocomplete="off"></label>
        ${st.err ? `<p class="grp-err">${esc(st.err)}</p>` : ''}
        <div class="row-btns">${it.id ? '<button type="button" class="btn ghost small danger" data-g="delete">Löschen</button>' : ''}<button type="button" class="btn ghost small" data-g="cancel">Abbrechen</button><button class="btn small">${ms('check')} Speichern</button></div>
      </form>`;
    }
    function settleForm(f) {
      const g = st.g, it = f.item || f.pre || {};
      const sel = (name, cur) => `<select name="${name}">${g.members.map(m => `<option value="${esc(m.id)}"${m.id === cur ? ' selected' : ''}>${esc(you(m.id) ? m.name + ' (du)' : m.name)}</option>`).join('')}</select>`;
      return `<form class="set grp-form" data-g-form="settle">
        <h3>${f.item ? 'Ausgleich ändern' : 'Ausgleich eintragen'}</h3>
        <p class="hint">Wenn jemand Geld überwiesen oder bar gegeben hat.</p>
        <div class="grp-two"><label class="grp-f"><span>Von</span>${sel('from', it.from || o.me(g))}</label><label class="grp-f"><span>An</span>${sel('to', it.to || (g.members.find(m => m.id !== o.me(g)) || {}).id)}</label></div>
        <div class="grp-two"><label class="grp-f"><span>Betrag</span><input name="amount" inputmode="decimal" value="${euroInput(it.amount)}" placeholder="0,00" required autocomplete="off"></label>
          <label class="grp-f"><span>Datum</span><input name="date" type="date" value="${esc(it.date || today())}" required></label></div>
        ${st.err ? `<p class="grp-err">${esc(st.err)}</p>` : ''}
        <div class="row-btns">${f.item ? '<button type="button" class="btn ghost small danger" data-g="delete">Löschen</button>' : ''}<button type="button" class="btn ghost small" data-g="cancel">Abbrechen</button><button class="btn small">${ms('check')} Speichern</button></div>
      </form>`;
    }

    function render() {
      const g = st.g;
      if (!g) { el.innerHTML = `<div class="grp">${st.err ? `<p class="grp-err">${esc(st.err)}</p>` : '<p class="hint">Lädt …</p>'}</div>`; return; }
      const net = balances(g), pl = plan(net), me = o.me(g);
      const mineNet = net[me] || 0;
      const head = o.head ? o.head(g, !!st.form) : '';
      el.innerHTML = `<div class="grp">
        ${head}
        ${st.msg ? `<p class="fin-msg">${esc(st.msg)}</p>` : ''}
        ${st.form ? (st.form.kind === 'settle' ? settleForm(st.form) : expenseForm(st.form)) : `
        <section class="set grp-sum">
          <div class="grp-me ${mineNet > 0 ? 'pos' : mineNet < 0 ? 'neg' : ''}"><small>Dein Stand</small><b>${mineNet > 0 ? `du bekommst ${eur(mineNet)}` : mineNet < 0 ? `du schuldest ${eur(-mineNet)}` : 'alles ausgeglichen'}</b></div>
          ${pl.length ? `<h4>So wird ausgeglichen</h4><div class="grp-plan">${pl.map(p => `<div class="grp-pl"><span><b>${esc(Who(p.from))}</b> ${you(p.from) ? 'zahlst' : 'zahlt'} <b>${esc(dir(p.to))}</b> ${eur(p.amount)}</span>
            <button class="btn ghost small" data-g="settle-pre" data-from="${esc(p.from)}" data-to="${esc(p.to)}" data-a="${p.amount}">Ausgleichen</button></div>`).join('')}</div>`
            : g.items.length ? '<p class="hint">Niemand schuldet jemandem etwas.</p>' : ''}
          <details class="grp-bal"><summary>Stand je Person</summary>${g.members.map(m => `<div class="listrow"><span>${esc(m.name)}${you(m.id) ? ' (du)' : ''}</span><b class="${net[m.id] > 0 ? 'pos' : net[m.id] < 0 ? 'neg' : ''}">${net[m.id] > 0 ? '+' : ''}${eur(net[m.id] || 0)}</b></div>`).join('')}</details>
        </section>
        <div class="row-btns left grp-add"><button class="btn" data-g="new">${ms('add')} Ausgabe</button><button class="btn ghost" data-g="settle-new">${ms('swap_horiz')} Ausgleich</button></div>
        ${g.items.length ? `<div class="list grp-list">${sorted(g).map(itemRow).join('')}</div>` : '<p class="hint">Noch keine Ausgaben. Tippe auf „Ausgabe“, um die erste einzutragen.</p>'}`}
      </div>`;
      if (st.form) {
        const f = $('.grp-form', el);
        if (f && st.form.kind !== 'settle') updateShares(f);
        const first = f && (f.what || f.amount);
        if (first && !st.form.focused) { st.form.focused = true; first.focus(); }
      }
    }

    // Aufteilung live: Vorschau je Person (gleich) oder Rest (eigene Beträge)
    function updateShares(f) {
      const amount = cents(f.amount.value) || 0;
      const mode = f.dataset.mode;
      if (mode === 'equal') {
        const ids = [...f.querySelectorAll('input[name="eq"]:checked')].map(i => i.value);
        const sh = equalShares(amount, ids);
        f.querySelectorAll('.grp-share').forEach(r => { $('.grp-eqv', r).textContent = sh[r.dataset.m] ? eur(sh[r.dataset.m]) : ''; });
        $('.grp-rest', f).textContent = ids.length ? '' : 'Mindestens eine Person auswählen.';
      } else {
        const sum = [...f.querySelectorAll('.grp-ex')].reduce((s, i) => s + (cents(i.value) || 0), 0);
        const rest = amount - sum;
        $('.grp-rest', f).textContent = rest ? (rest > 0 ? `Noch ${eur(rest)} zu verteilen` : `${eur(-rest)} zu viel verteilt`) : 'Passt genau.';
      }
    }
    function readExpense(f) {
      const amount = cents(f.amount.value);
      if (!amount || amount <= 0) return 'Bitte einen Betrag eingeben.';
      let shares;
      if (f.dataset.mode === 'equal') {
        const ids = [...f.querySelectorAll('input[name="eq"]:checked')].map(i => i.value);
        if (!ids.length) return 'Mindestens eine Person auswählen.';
        shares = equalShares(amount, ids);
      } else {
        shares = {};
        for (const i of f.querySelectorAll('.grp-ex')) { const v = cents(i.value); if (v == null && i.value.trim()) return 'Ein Anteil ist keine Zahl.'; if (v) shares[i.name.slice(3)] = v; }
        const sum = Object.values(shares).reduce((s, v) => s + v, 0);
        if (sum !== amount) return `Die Anteile ergeben ${eur(sum)}, die Ausgabe ist ${eur(amount)}.`;
      }
      const it = st.form.item || {};
      return { id: it.id || rid('e'), kind: 'expense', what: f.what.value.trim(), amount, paidBy: f.paidBy.value, shares, mode: f.dataset.mode, date: f.date.value || today(), note: f.note.value.trim(), by: it.by || o.me(st.g) };
    }
    function readSettle(f) {
      const amount = cents(f.amount.value);
      if (!amount || amount <= 0) return 'Bitte einen Betrag eingeben.';
      if (f.from.value === f.to.value) return 'Von und An müssen verschiedene Personen sein.';
      const it = st.form.item || {};
      return { id: it.id || rid('s'), kind: 'settle', from: f.from.value, to: f.to.value, amount, date: f.date.value || today(), by: it.by || o.me(st.g) };
    }

    async function refresh(force) {
      if ((st.form || (o.hold && o.hold())) && !force) return;
      try { st.g = await o.load(); st.err = ''; if (o.loaded) o.loaded(st.g); } catch (e) { st.err = e.message || String(e); if (!st.g) st.g = null; }
      if (!st.form || force) render();
    }
    const flash = m => { st.msg = m; clearTimeout(flash.t); flash.t = setTimeout(() => { st.msg = ''; if (!st.form && el.isConnected) render(); }, 4000); };

    el.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-g]');
      if (!b || !el.contains(b)) return;
      const a = b.dataset.g, g = st.g;
      if (o.act && o.act(a, b, g, api)) return;
      if (a === 'new') { st.form = { kind: 'expense' }; st.err = ''; render(); }
      else if (a === 'settle-new') { st.form = { kind: 'settle' }; st.err = ''; render(); }
      else if (a === 'settle-pre') { st.form = { kind: 'settle', pre: { from: b.dataset.from, to: b.dataset.to, amount: +b.dataset.a } }; st.err = ''; render(); }
      else if (a === 'edit') { const it = g.items.find(x => x.id === b.dataset.id); if (it) { st.form = { kind: it.kind, item: it }; st.err = ''; render(); el.scrollIntoView({ block: 'start' }); } }
      else if (a === 'cancel') { st.form = null; st.err = ''; render(); }
      else if (a === 'mode') {
        const f = b.closest('form'); f.dataset.mode = b.dataset.m;
        f.querySelectorAll('[data-g="mode"]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        if (b.dataset.m === 'exact') { // vorbelegen mit der gleichen Aufteilung
          const sh = equalShares(cents(f.amount.value) || 0, [...f.querySelectorAll('input[name="eq"]:checked')].map(i => i.value));
          f.querySelectorAll('.grp-ex').forEach(i => { if (!i.value) i.value = euroInput(sh[i.name.slice(3)]); });
        }
        updateShares(f);
      } else if (a === 'delete') {
        const it = st.form && st.form.item;
        if (!it || !confirm(it.kind === 'settle' ? 'Diesen Ausgleich löschen?' : `„${it.what}“ löschen?`)) return;
        try { await o.del(it.id); st.form = null; flash('Gelöscht.'); await refresh(true); } catch (e) { st.err = e.message; render(); }
      }
    });
    el.addEventListener('input', ev => { const f = ev.target.closest('.grp-form[data-g-form="expense"]'); if (f) updateShares(f); });
    el.addEventListener('change', ev => { const f = ev.target.closest('.grp-form[data-g-form="expense"]'); if (f) updateShares(f); });
    el.addEventListener('submit', async ev => {
      const f = ev.target.closest('.grp-form');
      if (!f) return;
      ev.preventDefault();
      const item = f.dataset.gForm === 'settle' ? readSettle(f) : readExpense(f);
      if (typeof item === 'string') { st.err = item; const p = $('.grp-err', f) || f.insertBefore(document.createElement('p'), $('.row-btns', f)); p.className = 'grp-err'; p.textContent = item; return; }
      const btn = f.querySelector('button:not([type])'); if (btn) btn.disabled = true;
      try {
        await o.put(item);
        st.form = null; st.err = '';
        flash(item.kind === 'settle' ? 'Ausgleich gespeichert.' : `„${item.what}“ gespeichert.`);
        await refresh(true);
      } catch (e) {
        st.err = e.message || String(e); if (btn) btn.disabled = false;
        const p = $('.grp-err', f) || f.insertBefore(document.createElement('p'), $('.row-btns', f)); p.className = 'grp-err'; p.textContent = st.err;
      }
    });

    // Abgleich: alle 15 Sekunden, solange die Seite vorne ist und kein Formular offen
    const timer = setInterval(() => { if (document.visibilityState === 'visible' && el.isConnected) refresh(); }, 15e3);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    const api = {
      refresh, render, flash,
      get group() { return st.g; },
      set group(g) { st.g = g; },
      get editing() { return !!st.form; },
      stop() { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); },
    };
    render();
    refresh();
    return api;
  }

  window.TB_GRUPPEN = { mount, balances, plan, equalShares, cents, eur, esc, nameOf };

  // ---------- Gast-Seite (gruppe.html) ----------
  if (!document.body || !document.body.classList.contains('grp-gast')) return;
  const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
  const key = (location.hash.slice(1).match(/^g[A-Za-z0-9_-]{43}$/) || [lsGet('grp-key')])[0];
  const main = $('#main');
  if (!key) { main.innerHTML = '<div class="page"><section class="set"><h3>Kein Gruppen-Link</h3><p class="hint">Öffne den Link, den du per WhatsApp bekommen hast.</p></section></div>'; return; }
  lsSet('grp-key', key);
  const call = async (method, p, body) => {
    const r = await fetch(location.origin + '/store/gast' + p, { method, cache: 'no-store', headers: { 'X-Gruppe': key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || `Fehler ${r.status}`);
    return d;
  };
  const meKey = g => 'grp-me-' + g.id;
  const meOf = g => { const id = lsGet(meKey(g)); return g.members.some(m => m.id === id && !m.me) ? id : null; };
  main.innerHTML = '<div class="page"><div id="grp-box"></div><p class="hint grp-foot">Nur diese Gruppe ist über deinen Link sichtbar. Beträge werden für alle in der Gruppe gleich angezeigt.</p></div>';
  const box = $('#grp-box');
  let ctl = null;
  function chooser(g) {
    const others = g.members.filter(m => !m.me);
    if (others.length === 1) { lsSet(meKey(g), others[0].id); return start(g); }
    document.title = g.name;
    box.innerHTML = `<header class="page-head"><h1>${esc(g.name)}</h1><p>Gruppe von ${esc((g.members.find(m => m.me) || {}).name || '')}</p></header>
      <section class="set"><h3>Wer bist du?</h3><div class="grp-who">${others.map(m => `<button class="btn ghost" data-who="${esc(m.id)}">${esc(m.name)}</button>`).join('')}</div></section>`;
    box.onclick = ev => { const b = ev.target.closest('[data-who]'); if (b) { lsSet(meKey(g), b.dataset.who); box.onclick = null; start(g); } };
  }
  function start(g) {
    document.title = g.name;
    ctl = mount(box, {
      load: () => call('GET', ''),
      put: it => call('PUT', '/items/' + encodeURIComponent(it.id), it),
      del: id => call('DELETE', '/items/' + encodeURIComponent(id)),
      me: gg => meOf(gg),
      head: gg => `<header class="page-head"><h1>${esc(gg.name)}</h1><p>${gg.members.map(m => esc(m.name)).join(', ')} · du bist ${esc(nameOf(gg, meOf(gg)))} <button class="grp-link" data-g="whoami">ändern</button></p></header>`,
      act: (a, _b, gg) => { if (a !== 'whoami') return false; ctl.stop(); try { localStorage.removeItem(meKey(gg)); } catch { /* egal */ } location.reload(); return true; },
    });
  }
  call('GET', '').then(g => (meOf(g) ? start(g) : chooser(g))).catch(e => {
    box.innerHTML = `<section class="set"><h3>Gruppe nicht erreichbar</h3><p class="hint">${esc(e.message)}</p></section>`;
  });
})();
