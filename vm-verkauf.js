// Vermietung, Zusatzmodul „Verkauf“ (eigenes, abschaltbares Modul): Interessenten-CRM je Immobilie beim Verkauf.
// Abschalten (z. B. für Hausverwaltungen, die das nicht brauchen): die Zeile mit vm-verkauf.js in vermietung.html
// weglassen. Dann fehlt nur der Reiter „Verkauf“, alles andere läuft unverändert; gespeicherte Daten bleiben erhalten.
// Geladen nach vm-plus.js und vor vermietung.js, hängt sich in window.TB_VM_PLUS.subs ein.
// Daten in fmeta (Beträge in Cent):
//   robj zusätzlich: sale {price (Angebotspreis), start, url (Inserat)}
//   {type: 'rlead', obj, name, phone, email, source, status, offer, visit (Datum+Uhrzeit), fin (bool), notes [{d, t}]}
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const A = () => window.TB_VERMIETUNG.api;
  const st = { lead: null, filter: '' };
  const STAGES = [
    ['neu', 'Neu'], ['kontakt', 'Im Kontakt'], ['termin', 'Besichtigung geplant'], ['besichtigt', 'Besichtigt'],
    ['angebot', 'Angebot liegt vor'], ['notar', 'Notartermin'], ['verkauft', 'Gekauft'], ['abgesagt', 'Abgesagt'],
  ];
  const STAGE = Object.fromEntries(STAGES);
  const stageIdx = s => Math.max(0, STAGES.findIndex(x => x[0] === s));
  const httpsOk = u => /^https:\/\//i.test(String(u || '').trim());
  const leads = o => A().S.fmeta.filter(m => m.type === 'rlead' && m.obj === o.id);
  const dt = s => s ? new Date(s.length > 10 ? s : s + 'T12:00').toLocaleString('de-DE', s.length > 10 ? { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

  function verkaufView(o) {
    const { eur, esc, ms, de, todayISO, fmt } = A();
    const sale = o.sale || {};
    const all = leads(o);
    const active = all.filter(l => l.status !== 'abgesagt');
    const now = todayISO();
    const visits = all.filter(l => l.visit && l.visit.slice(0, 10) >= now && l.status !== 'abgesagt').sort((a, b) => a.visit.localeCompare(b.visit));
    const best = all.filter(l => l.offer && l.status !== 'abgesagt').reduce((m, l) => l.offer > (m ? m.offer : 0) ? l : m, null);
    const shown = all.filter(l => !st.filter || l.status === st.filter)
      .sort((a, b) => (a.status === 'abgesagt') - (b.status === 'abgesagt') || stageIdx(b.status) - stageIdx(a.status) || (b.offer || 0) - (a.offer || 0) || (b.createdAt || 0) - (a.createdAt || 0));
    const lf = st.lead && st.lead.obj === o.id ? st.lead : null;
    const leadForm = v => `<form class="set vm-form" data-vv-form="lead" data-id="${esc(o.id)}" data-lid="${esc(v.id || '')}"><h3>${v.id ? 'Interessent ändern' : 'Neuer Interessent'}</h3><div class="vm-grid">
        <label>Name<input name="name" required value="${esc(v.name || '')}" placeholder="Vor- und Nachname"></label>
        <label>Telefon<input name="phone" type="tel" value="${esc(v.phone || '')}"></label>
        <label>E-Mail<input name="email" type="email" value="${esc(v.email || '')}"></label>
        <label>Woher<input name="source" list="vv-sources" value="${esc(v.source || '')}" placeholder="z. B. ImmoScout24"></label>
        <datalist id="vv-sources">${['ImmoScout24', 'Kleinanzeigen', 'Immowelt', 'Empfehlung', 'Makler', 'Mieter', 'Nachbar'].map(x => `<option value="${x}">`).join('')}</datalist>
        <label>Status<select name="status">${STAGES.map(([k, l]) => `<option value="${k}"${(v.status || 'neu') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Besichtigung<input name="visit" type="datetime-local" value="${esc(v.visit || '')}"></label>
        <label>Angebot (Kaufpreis)<input name="offer" inputmode="decimal" value="${de(v.offer)}" placeholder="z. B. 310.000"></label>
        <label class="vm-check"><input type="checkbox" name="fin"${v.fin ? ' checked' : ''}> Finanzierung bestätigt</label>
        ${v.id ? '' : '<label class="wide">Erste Notiz<input name="note" placeholder="z. B. sucht für die Tochter, Barzahler"></label>'}
        <div class="row-btns left wide"><button class="btn small">${ms('check')} Speichern</button><button type="button" class="btn ghost small" data-vv="lead-cancel">Abbrechen</button></div>
      </div></form>`;
    const card = l => {
      if (lf && lf.id === l.id) return leadForm(l);
      const notes = (l.notes || []).slice().reverse();
      return `<article class="va-lead${l.status === 'abgesagt' ? ' off' : ''}">
        <header><div><b>${esc(l.name)}</b><small>${esc([l.source, l.createdAt ? `seit ${fmt(new Date(l.createdAt).toISOString().slice(0, 10))}` : ''].filter(Boolean).join(' · '))}</small></div>
          <select class="va-stage s-${esc(l.status || 'neu')}" data-vv="lead-status" data-id="${esc(l.id)}" aria-label="Status">${STAGES.map(([k, lb]) => `<option value="${k}"${(l.status || 'neu') === k ? ' selected' : ''}>${lb}</option>`).join('')}</select></header>
        <div class="va-lead-facts">
          ${l.visit ? `<span>${ms('event')} ${esc(dt(l.visit))}</span>` : ''}
          ${l.offer ? `<span>${ms('payments')} Angebot <b>${eur(l.offer)}</b>${sale.price ? ` <small>(${l.offer >= sale.price ? '+' : ''}${eur(l.offer - sale.price)} zum Preis)</small>` : ''}</span>` : ''}
          <span class="${l.fin ? 'ok' : ''}">${ms(l.fin ? 'check_circle' : 'help')} Finanzierung ${l.fin ? 'bestätigt' : 'offen'}</span>
        </div>
        <div class="row-btns left">
          ${l.phone ? `<a class="chip" href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${ms('call')} ${esc(l.phone)}</a>` : ''}
          ${l.email ? `<a class="chip" href="mailto:${esc(l.email)}">${ms('mail')} E-Mail</a>` : ''}
          <button class="chip" data-vv="lead-edit" data-id="${esc(l.id)}">${ms('edit')} Ändern</button>
          <button class="chip" data-vv="lead-del" data-id="${esc(l.id)}">${ms('delete')} Löschen</button>
        </div>
        <form class="vp-inline va-note" data-vv-form="note" data-id="${esc(l.id)}"><input name="t" placeholder="Notiz, z. B. „Rückruf Freitag, will Keller sehen“"><button class="btn ghost small">${ms('add')}</button></form>
        ${notes.length ? `<ul class="va-notes">${notes.map(n => `<li><small>${esc(fmt(n.d))}</small> ${esc(n.t)}</li>`).join('')}</ul>` : ''}
      </article>`;
    };
    const count = k => all.filter(l => l.status === k).length;
    return `<section class="fin-kpis vm-kpis">
        <div><span>Angebotspreis</span><b>${sale.price ? eur(sale.price) : '–'}</b><small>${sale.start ? `inseriert seit ${fmt(sale.start)}` : 'unten eintragen'}</small></div>
        <div><span>Interessenten</span><b>${active.length}</b><small>${all.length - active.length ? `${all.length - active.length} abgesagt` : 'aktiv'}</small></div>
        <div><span>Bestes Angebot</span><b class="${best && sale.price && best.offer < sale.price ? 'bad' : 'ok'}">${best ? eur(best.offer) : '–'}</b><small>${best ? esc(best.name) + (best.fin ? ' · Finanzierung bestätigt' : '') : 'noch keins'}</small></div>
        <div><span>Nächste Besichtigung</span><b>${visits[0] ? esc(dt(visits[0].visit)) : '–'}</b><small>${visits[0] ? esc(visits[0].name) + (visits.length > 1 ? ` · ${visits.length - 1} weitere` : '') : 'keine geplant'}</small></div>
      </section>
      <section class="set"><h3>${ms('handshake')} Verkauf</h3>
        <form class="vp-inline" data-vv-form="sale" data-id="${esc(o.id)}"><span>Angebotspreis</span><input name="price" inputmode="decimal" value="${de(sale.price)}" placeholder="z. B. 329.000"><span>inseriert seit</span><input name="start" type="date" value="${esc(sale.start || '')}"><input name="url" type="url" inputmode="url" value="${esc(sale.url || '')}" placeholder="Link zum Inserat (optional)"><button class="btn ghost small">Speichern</button>${sale.url ? `<a class="chip" href="${esc(sale.url)}" target="_blank" rel="noopener">${ms('open_in_new')} Inserat</a>` : ''}</form>
      </section>
      ${all.length ? `<div class="chips va-filter"><button class="chip" data-vv="lead-filter" data-k="" aria-pressed="${!st.filter}">Alle (${all.length})</button>${STAGES.filter(([k]) => count(k)).map(([k, l]) => `<button class="chip" data-vv="lead-filter" data-k="${k}" aria-pressed="${st.filter === k}">${l} (${count(k)})</button>`).join('')}</div>` : ''}
      ${lf && !lf.id ? leadForm(lf) : `<div class="row-btns left"><button class="btn small" data-vv="lead-new" data-id="${esc(o.id)}">${ms('person_add')} Interessent anlegen</button></div>`}
      <div class="va-leads">${shown.map(card).join('') || (all.length ? '<p class="hint">Niemand in diesem Status.</p>' : '<p class="hint">Noch keine Interessenten. Leg jeden an, der sich meldet: Dann siehst du jederzeit, wer schon besichtigt hat, wer ein Angebot gemacht hat und wessen Finanzierung steht.</p>')}</div>`;
  }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-vv]');
    if (!b || b.tagName === 'SELECT') return;
    const a = b.dataset.vv, { S, obj, rerender } = A();
    const focus = sel => setTimeout(() => { const f = document.querySelector(sel); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }, 0);
    if (a === 'lead-new') { const o = obj(b.dataset.id); if (o) { st.lead = { obj: o.id }; rerender(); focus('[data-vv-form="lead"] [name="name"]'); } }
    else if (a === 'lead-edit') { const l = S.fmeta.find(m => m.id === b.dataset.id); if (l) { st.lead = { ...l }; rerender(); focus('[data-vv-form="lead"] [name="name"]'); } }
    else if (a === 'lead-cancel') { st.lead = null; rerender(); }
    else if (a === 'lead-del') { const l = S.fmeta.find(m => m.id === b.dataset.id); if (l && confirm(`${l.name} als Interessent löschen?`)) S.deleteFmeta(l.id); }
    else if (a === 'lead-filter') { st.filter = b.dataset.k; rerender(); }
  });
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || el.dataset.vv !== 'lead-status') return;
    const { S, save, toast, todayISO } = A(), l = S.fmeta.find(m => m.id === el.dataset.id);
    if (l) { save({ ...l, status: el.value, notes: [...(l.notes || []), { d: todayISO(), t: `Status: ${STAGE[el.value]}` }] }); toast(`${l.name}: ${STAGE[el.value]}`); }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-vv-form]');
    if (!f) return;
    ev.preventDefault();
    const { S, save, obj, toast, parseEuro, todayISO, eur } = A();
    const v = k => (f.elements[k] ? String(f.elements[k].value || '').trim() : '');
    const kind = f.dataset.vvForm, o = f.dataset.id ? obj(f.dataset.id) : null;
    if (kind === 'sale' && o) {
      if (v('url') && !httpsOk(v('url'))) { toast('Der Link muss mit https:// beginnen.'); return; }
      save({ ...o, sale: { ...(o.sale || {}), price: v('price') ? parseEuro(v('price')) : undefined, start: v('start') || undefined, url: v('url') || undefined } }); toast('Verkaufsdaten gespeichert.');
    } else if (kind === 'lead' && o) {
      const prev = f.dataset.lid ? S.fmeta.find(m => m.id === f.dataset.lid) || {} : {};
      const offer = v('offer') ? parseEuro(v('offer')) : undefined;
      const notes = [...(prev.notes || [])];
      if (v('note')) notes.push({ d: todayISO(), t: v('note') });
      if (prev.id && prev.status !== v('status')) notes.push({ d: todayISO(), t: `Status: ${STAGE[v('status')]}` });
      if (prev.id && offer && offer !== prev.offer) notes.push({ d: todayISO(), t: `Angebot: ${eur(offer)}` });
      st.lead = null;
      save({ ...prev, type: 'rlead', obj: o.id, name: v('name'), phone: v('phone') || undefined, email: v('email') || undefined, source: v('source') || undefined, status: v('status') || 'neu', visit: v('visit') || undefined, offer, fin: !!(f.elements.fin && f.elements.fin.checked), notes });
      toast(prev.id ? 'Gespeichert.' : `${v('name')} angelegt.`);
    } else if (kind === 'note') {
      const l = S.fmeta.find(m => m.id === f.dataset.id);
      if (l && v('t')) { save({ ...l, notes: [...(l.notes || []), { d: todayISO(), t: v('t') }] }); toast('Notiz gespeichert.'); }
    }
  });

  const P = window.TB_VM_PLUS;
  if (!P) return;
  P.subs.verkauf = { label: ['handshake', 'Verkauf'], hint: 'Interessenten, Besichtigungen und Angebote beim Verkauf (Zusatzmodul)', view: verkaufView };
})();
