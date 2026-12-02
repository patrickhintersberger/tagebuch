// Vermietung: Reiter „Objektakte“ je Immobilie (Kaufdaten, Schlüssel, Bilder wie Grundriss, Dokument-Links).
// Das Verkaufs-CRM (Interessenten) ist ein eigenes, abschaltbares Modul: vm-verkauf.js.
// Geladen nach vm-plus.js/vm-rank.js und vor vermietung.js, hängt sich in window.TB_VM_PLUS.subs ein.
// Bilder laufen über den Foto-Speicher des Tagebuchs (TB_STORE.addPhoto → photos/<id>.jpg, synchronisiert).
// Daten in fmeta (Beträge in Cent):
//   robj zusätzlich: buyDate (Notartermin), built (Baujahr), land (Grundbuch/Flurstück), hv (Hausverwaltung), info (Notiz),
//     keys [{what, total, owner, tenant, note}], meters [{kind, no, malo, where, supplier, grund, note}], pics [{id, kind, name, w, h}], files [{name, url, kind}],
//
(function () {
  if (window.TB_GESPERRT) return;
  'use strict';
  const A = () => window.TB_VERMIETUNG.api;
  const st = { keyEdit: null, addKey: false, meter: null, read: null };
  // Zuordnung zu den Zählerständen aus vm-plus.js (fmeta 'rmeter', kind-Schlüssel); Stände hier zusätzlich mit no (Zählernummer)
  const RKIND = { 'Strom': ['strom', 'kWh'], 'Wasser': ['wasser', 'm³'], 'Warmwasser': ['warmwasser', 'm³'], 'Gas': ['gas', 'm³'], 'Wärme / Heizung': ['heizung', 'kWh'] };
  function readings(o, m) {
    const k = (RKIND[m.kind] || [])[0]; if (!k) return [];
    const same = (o.meters || []).filter(x => (RKIND[x.kind] || [])[0] === k).length;
    return A().S.fmeta.filter(r => r.type === 'rmeter' && r.obj === o.id && r.kind === k && (r.no ? r.no === m.no : same === 1)).sort((a, b) => b.date.localeCompare(a.date));
  }
  const METER_KINDS = ['Strom', 'Wasser', 'Warmwasser', 'Gas', 'Wärme / Heizung', 'Sonstiges'];
  const KEY_TYPES = ['Haustür', 'Wohnungstür', 'Briefkasten', 'Keller', 'Garage', 'Dachboden', 'Fahrradraum', 'Sonstiges'];
  const PIC_KINDS = [['grundriss', 'Grundriss'], ['foto', 'Foto'], ['sonst', 'Sonstiges']];
  const DOC_KINDS = ['Kaufvertrag', 'Grundbuchauszug', 'Energieausweis', 'Teilungserklärung', 'Exposé', 'Versicherung', 'Protokoll Eigentümerversammlung', 'Sonstiges'];
  const httpsOk = u => /^https:\/\//i.test(String(u || '').trim());

  // Vorschaubilder nach dem Zeichnen nachladen (kommen aus dem Gerätespeicher oder vom Server)
  function loadPics() {
    document.querySelectorAll('img[data-va-pic]:not([src])').forEach(img => {
      A().S.photoURL(img.dataset.vaPic, true).then(u => { if (u) img.src = u; else img.alt = 'Bild noch nicht geladen'; });
    });
  }
  async function showPic(id) {
    const u = await A().S.photoURL(id, false);
    if (!u) { A().toast('Bild ist noch nicht da – erst „Abgleich“ abwarten.'); return; }
    const d = document.createElement('div');
    d.className = 'va-light'; d.innerHTML = `<img src="${u}" alt=""><button class="icon-btn" aria-label="Schließen">${A().ms('close')}</button>`;
    d.addEventListener('click', () => d.remove());
    document.body.appendChild(d);
  }


  // ---------- Exposé (Druckansicht, über TB_VM_PLUS.print mit kind 'expose') ----------
  function exposeView(p) {
    const { obj, eur, esc, ms, num, tens, todayISO } = A();
    const o = obj(p.obj); if (!o) return '';
    const e = o.expo || {}, sale = o.sale || {}, pics = o.pics || [];
    const fotos = pics.filter(x => x.kind === 'foto'), plans = pics.filter(x => x.kind === 'grundriss');
    const where = e.fullAddr ? (o.addr || '') : ((o.addr || '').match(/\b\d{5}\b[^,]*/) || [''])[0].trim();
    const iso = todayISO(), cur = tens(o.id).filter(t => !t.end || t.end >= iso);
    const cold = cur.reduce((s, t) => { const st2 = (t.steps || []).filter(x => x.from <= iso).sort((a, b) => a.from.localeCompare(b.from)).pop(); return s + ((st2 && st2.cold) || 0); }, 0);
    const facts = [
      ['Kaufpreis', sale.price ? eur(sale.price) : null], ['Wohnfläche', o.area ? `ca. ${num(o.area)} m²` : null], ['Zimmer', o.rooms ? num(String(o.rooms).replace(',', '.')) : null],
      ['Baujahr', o.built || null], ['Einheiten', +o.units > 1 ? o.units : null], ['Preis je m²', sale.price && o.area ? eur(Math.round(sale.price / o.area)) : null],
      ['Vermietet', cur.length ? `ja, Kaltmiete ${eur(cold)} im Monat` : 'nein, frei'], ['Mieteinnahmen im Jahr', cold ? eur(cold * 12) : null],
      ['Kaufpreisfaktor', sale.price && cold ? num(Math.round(sale.price / (cold * 12) * 10) / 10) : null],
    ].filter(x => x[1] != null);
    setTimeout(() => document.querySelectorAll('img[data-va-full]:not([src])').forEach(img => A().S.photoURL(img.dataset.vaFull, false).then(u => { if (u) img.src = u; })), 0);
    const img = (x, cls) => `<img class="${cls}" data-va-full="${esc(x.id)}" alt="${esc(x.name || '')}">`;
    const para = t => esc(t || '').split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => `<p>${x}</p>`).join('');
    const bar = `<div class="vm-print-bar"><button class="btn ghost small" data-vm="print-close">${ms('arrow_back')} Zurück</button><button class="btn small" data-vm="print-go">${ms('print')} Drucken / als PDF sichern</button></div>`;
    return `${bar}<article class="vm-letter va-expose">
      ${fotos[0] ? img(fotos[0], 'va-ex-hero') : ''}
      <h1>${esc(e.title || o.name)}</h1>
      ${where ? `<p class="va-ex-where">${esc(where)}</p>` : ''}
      <div class="va-ex-facts">${facts.map(([l, v]) => `<div><span>${l}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
      ${e.text ? `<h2>Beschreibung</h2>${para(e.text)}` : ''}
      ${e.equip ? `<h2>Ausstattung</h2>${para(e.equip)}` : ''}
      ${e.loc ? `<h2>Lage</h2>${para(e.loc)}` : ''}
      ${fotos.length > 1 ? `<h2>Bilder</h2><div class="va-ex-gal">${fotos.slice(1).map(x => img(x, '')).join('')}</div>` : ''}
      ${plans.length ? `<div class="va-ex-plans"><h2>Grundriss</h2>${plans.map(x => img(x, '')).join('')}</div>` : ''}
      ${e.contact ? `<h2>Kontakt</h2>${para(e.contact)}` : ''}
      <p class="hint va-ex-small">Alle Angaben ohne Gewähr. Grundrisse nicht maßstabsgetreu.</p>
    </article>`;
  }

  // ---------- Objektakte ----------
  function akteView(o) {
    const { eur, esc, ms, fmt, de, num, tens } = A();
    const keys = o.keys || [], pics = o.pics || [], files = o.files || [];
    const tenNow = tens(o.id).filter(t => !t.end).map(t => t.name).join(', ');
    setTimeout(loadPics, 0);
    const ke = st.keyEdit != null && st.keyEdit.obj === o.id ? st.keyEdit : null;
    const keyForm = ke || (st.addKey === o.id ? { obj: o.id } : null);
    const kv = keyForm && keyForm.i != null ? keys[keyForm.i] : {};
    const totals = keys.reduce((s, k) => ({ total: s.total + (+k.total || 0), owner: s.owner + (+k.owner || 0), tenant: s.tenant + (+k.tenant || 0) }), { total: 0, owner: 0, tenant: 0 });
    return `<section class="set"><h3>${ms('folder')} Stammdaten</h3>
        <form class="vm-form" data-va-form="base" data-id="${esc(o.id)}"><div class="vm-grid">
          <label>Ankaufsdatum (Notartermin)<input name="buyDate" type="date" value="${esc(o.buyDate || '')}"></label>
          <label>Kaufpreis (ohne Nebenkosten)<input name="buy" inputmode="decimal" placeholder="z. B. 249.000" value="${de(o.buy)}"></label>
          <label>Baujahr<input name="built" inputmode="numeric" placeholder="z. B. 1994" value="${esc(o.built || '')}"></label>
          <label>Zimmer<input name="rooms" inputmode="decimal" placeholder="z. B. 3" value="${esc(o.rooms || '')}"></label>
          <label>Grundbuch / Flurstück<input name="land" placeholder="z. B. Blatt 1234, Flst. 56/7" value="${esc(o.land || '')}"></label>
          <label class="wide">Hausverwaltung (Name, Telefon)<input name="hv" placeholder="z. B. Muster Immobilien, 0911 123456" value="${esc(o.hv || '')}"></label>
          <label class="wide">Notiz<textarea name="info" rows="2" placeholder="z. B. Heizung 2019 neu, Dach 2008">${esc(o.info || '')}</textarea></label>
          <div class="row-btns left wide"><button class="btn small">${ms('check')} Speichern</button>${o.buyDate ? `<small class="hint">Im Besitz seit ${fmt(o.buyDate)} · steuerfrei verkaufbar ab ${fmt(`${+o.buyDate.slice(0, 4) + 10}${o.buyDate.slice(4)}`)}</small>` : ''}</div>
        </div></form>
      </section>

      <section class="set"><h3>${ms('key')} Schlüssel</h3>
        ${keys.length ? `<div class="ct-table fin-table"><table><thead><tr><th class="l">Schlüssel</th><th>gesamt</th><th>bei dir</th><th>beim Mieter</th><th class="l">Notiz</th><th></th></tr></thead><tbody>
          ${keys.map((k, i) => { const miss = (+k.total || 0) - (+k.owner || 0) - (+k.tenant || 0);
            return `<tr><td class="l"><b>${esc(k.what)}</b></td><td>${num(k.total)}</td><td>${num(k.owner)}</td><td>${num(k.tenant)}</td><td class="l">${esc(k.note || '')}${miss ? ` <span class="vr-tag ${miss > 0 ? 'bad' : 'mid'}">${miss > 0 ? `${miss} unklar wo` : `${-miss} zu viel gezählt`}</span>` : ''}</td>
              <td class="vr-act"><button class="icon-btn" data-va="key-edit" data-id="${esc(o.id)}" data-i="${i}" aria-label="Ändern">${ms('edit')}</button><button class="icon-btn" data-va="key-del" data-id="${esc(o.id)}" data-i="${i}" aria-label="Löschen">${ms('delete')}</button></td></tr>`; }).join('')}
          <tr class="tot"><th class="l">Zusammen</th><td><b>${num(totals.total)}</b></td><td><b>${num(totals.owner)}</b></td><td><b>${num(totals.tenant)}</b></td><td class="l"><small>${tenNow ? `Mieter: ${esc(tenNow)}` : ''}</small></td><td></td></tr></tbody></table></div>`
          : '<p class="hint">Noch keine Schlüssel eingetragen. Praktisch bei Mieterwechsel und Verkauf: Wie viele gibt es, wie viele hast du, wie viele hat der Mieter?</p>'}
        ${keyForm ? `<form class="vm-form" data-va-form="key" data-id="${esc(o.id)}" data-i="${keyForm.i != null ? keyForm.i : ''}"><div class="vm-grid">
            <datalist id="va-keytypes">${KEY_TYPES.map(k => `<option value="${k}">`).join('')}</datalist>
            <label>Schlüssel<input name="what" list="va-keytypes" required value="${esc(kv.what || '')}" placeholder="z. B. Haustür"></label>
            <label>Anzahl gesamt<input name="total" inputmode="numeric" value="${esc(kv.total != null ? kv.total : '')}"></label>
            <label>Davon bei dir (Eigentümer)<input name="owner" inputmode="numeric" value="${esc(kv.owner != null ? kv.owner : '')}"></label>
            <label>Davon beim Mieter<input name="tenant" inputmode="numeric" value="${esc(kv.tenant != null ? kv.tenant : '')}"></label>
            <label class="wide">Notiz<input name="note" value="${esc(kv.note || '')}" placeholder="z. B. 1 bei der Hausverwaltung, Schließanlage Nr. 4711"></label>
            <div class="row-btns left wide"><button class="btn small">${ms('check')} Speichern</button><button type="button" class="btn ghost small" data-va="key-cancel">Abbrechen</button></div>
          </div></form>`
          : `<div class="row-btns left"><button class="chip" data-va="key-new" data-id="${esc(o.id)}">${ms('add')} Schlüssel eintragen</button></div>`}
      </section>

      <section class="set"><h3>${ms('speed')} Zähler</h3>
        ${(o.meters || []).length ? `<div class="ct-table fin-table"><table><thead><tr><th class="l">Zähler</th><th class="l">Zählernummer</th><th class="l">Wo</th><th class="l">Versorger</th><th class="l">Grundversorger</th><th>Letzter Stand</th><th></th></tr></thead><tbody>
          ${(o.meters || []).map((m, i) => `<tr><td class="l"><b>${esc(m.kind)}</b></td><td class="l">${esc(m.no || '')}${m.malo ? `<br><small>MaLo ${esc(m.malo)}</small>` : ''}</td><td class="l">${esc(m.where || '')}</td><td class="l">${esc(m.supplier || '')}</td><td class="l">${esc(m.grund || '')}${m.note ? `<br><small>${esc(m.note)}</small>` : ''}</td>
            <td>${(() => { const r = readings(o, m), u = (RKIND[m.kind] || [])[1] || ''; return r.length ? `<b>${num(r[0].value)} ${u}</b><br><small>am ${A().fmt(r[0].date)}${r[1] ? ` · davor ${num(r[1].value)} am ${A().fmt(r[1].date)}` : ''}</small>` : '<small>noch keiner</small>'; })()}
              ${RKIND[m.kind] ? `<br><button class="chip" data-va="read-new" data-id="${esc(o.id)}" data-i="${i}">${ms('add')} Stand</button>` : ''}</td>
            <td class="vr-act"><button class="icon-btn" data-va="meter-edit" data-id="${esc(o.id)}" data-i="${i}" aria-label="Ändern">${ms('edit')}</button><button class="icon-btn" data-va="meter-del" data-id="${esc(o.id)}" data-i="${i}" aria-label="Löschen">${ms('delete')}</button></td></tr>`).join('')}</tbody></table></div>`
          : '<p class="hint">Strom-, Wasser- und Gaszähler mit Nummer eintragen. Praktisch beim Mieterwechsel und beim Ummelden: Der Grundversorger ist der, bei dem ein Zähler ohne Vertrag automatisch landet.</p>'}
        ${st.read && st.read.obj === o.id && (o.meters || [])[st.read.i] ? (() => { const m = o.meters[st.read.i]; return `<form class="vp-inline" data-va-form="read" data-id="${esc(o.id)}" data-i="${st.read.i}"><span>Stand ${esc(m.kind)} ${esc(m.no || '')}</span><input name="date" type="date" required value="${A().todayISO()}"><input name="value" inputmode="decimal" required placeholder="Zählerstand"><span>${(RKIND[m.kind] || [])[1] || ''}</span><input name="reason" list="va-reasons" placeholder="Anlass (optional)"><datalist id="va-reasons">${['Jahresablesung', 'Einzug', 'Auszug', 'Zählerwechsel'].map(x => `<option value="${x}">`).join('')}</datalist><button class="btn small">${ms('check')} Speichern</button><button type="button" class="btn ghost small" data-va="read-cancel">Abbrechen</button></form>`; })() : ''}
        ${st.meter && st.meter.obj === o.id ? (() => { const m = st.meter.i != null ? (o.meters || [])[st.meter.i] || {} : {}; return `<form class="vm-form" data-va-form="meter" data-id="${esc(o.id)}" data-i="${st.meter.i != null ? st.meter.i : ''}"><div class="vm-grid">
            <label>Art<select name="kind">${METER_KINDS.map(k => `<option${m.kind === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
            <label>Zählernummer<input name="no" required value="${esc(m.no || '')}" placeholder="z. B. 1ESY1160123456"></label>
            <label>Marktlokation (MaLo, optional)<input name="malo" value="${esc(m.malo || '')}" placeholder="11-stellig, steht auf der Rechnung"></label>
            <label>Wo / für wen<input name="where" value="${esc(m.where || '')}" placeholder="z. B. Keller, Wohnung EG, Allgemein"></label>
            <label>Versorger (aktueller Vertrag)<input name="supplier" value="${esc(m.supplier || '')}" placeholder="z. B. Mieter selbst, Stadtwerke …"></label>
            <label>Grundversorger<input name="grund" value="${esc(m.grund || '')}" placeholder="z. B. Stadtwerke Musterstadt"></label>
            <label class="wide">Notiz<input name="note" value="${esc(m.note || '')}" placeholder="z. B. Kundennummer, Ablesung jährlich im Dezember"></label>
            <div class="row-btns left wide"><button class="btn small">${ms('check')} Speichern</button><button type="button" class="btn ghost small" data-va="meter-cancel">Abbrechen</button></div>
          </div></form>`; })()
          : `<div class="row-btns left"><button class="chip" data-va="meter-new" data-id="${esc(o.id)}">${ms('add')} Zähler eintragen</button></div>`}
      </section>

      <section class="set"><h3>${ms('image')} Bilder und Grundriss</h3>
        ${pics.length ? `<div class="va-pics">${pics.map((p, i) => `<figure><button class="va-pic" data-va="pic-open" data-pic="${esc(p.id)}" aria-label="Groß ansehen"><img data-va-pic="${esc(p.id)}" alt="${esc(p.name || '')}" loading="lazy"></button>
            <figcaption><span class="fin-tag">${esc((PIC_KINDS.find(k => k[0] === p.kind) || PIC_KINDS[1])[1])}</span> ${esc(p.name || '')}<button class="icon-btn" data-va="pic-del" data-id="${esc(o.id)}" data-i="${i}" aria-label="Bild entfernen">${ms('delete')}</button></figcaption></figure>`).join('')}</div>`
          : '<p class="hint">Noch keine Bilder. Grundriss am besten als Foto oder Screenshot hochladen, PDFs unten als Link.</p>'}
        <div class="vp-inline"><span>Hochladen als</span><select id="va-pickind-${esc(o.id)}">${PIC_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          <label class="btn small va-upload">${ms('upload')} Bilder wählen<input type="file" accept="image/*" multiple data-va="pic-file" data-id="${esc(o.id)}" hidden></label></div>
      </section>

      <section class="set"><h3>${ms('print')} Exposé</h3>
        <form class="vm-form" data-va-form="expo" data-id="${esc(o.id)}"><div class="vm-grid">
          <label class="wide">Überschrift<input name="title" value="${esc((o.expo || {}).title || '')}" placeholder="z. B. Helle 3-Zimmer-Wohnung mit Balkon in ruhiger Lage"></label>
          <label class="wide">Beschreibung<textarea name="text" rows="4" placeholder="Was die Immobilie ausmacht">${esc((o.expo || {}).text || '')}</textarea></label>
          <label class="wide">Ausstattung<textarea name="equip" rows="3" placeholder="z. B. Einbauküche, Tageslichtbad, Kellerabteil, Stellplatz">${esc((o.expo || {}).equip || '')}</textarea></label>
          <label class="wide">Lage<textarea name="loc" rows="3" placeholder="z. B. 5 Minuten zur S-Bahn, Schulen und Einkauf fußläufig">${esc((o.expo || {}).loc || '')}</textarea></label>
          <label>Kontakt im Exposé<input name="contact" value="${esc((o.expo || {}).contact || '')}" placeholder="Name, Telefon, E-Mail"></label>
          <label class="vm-check"><input type="checkbox" name="fullAddr"${(o.expo || {}).fullAddr ? ' checked' : ''}> Genaue Anschrift zeigen (sonst nur PLZ und Ort)</label>
          <div class="row-btns left wide"><button class="btn small">${ms('check')} Speichern</button><button type="submit" name="make" value="1" class="btn small">${ms('print')} Exposé erstellen</button></div>
        </div></form>
        <p class="hint">Im Exposé erscheinen: erstes Foto als Titelbild, weitere Fotos, Grundrisse, Eckdaten (Wohnfläche, Zimmer, Baujahr, Preis aus „Verkauf“) und diese Texte. Tipp: Die Texte kann dir Claude im Chat schreiben.</p>
      </section>

      <section class="set"><h3>${ms('description')} Dokumente</h3>
        ${files.length ? files.map((f, i) => `<div class="ms-row"><span><span class="fin-tag">${esc(f.kind || 'Dokument')}</span> <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name || f.kind || 'Dokument')}</a></span><button class="icon-btn" data-va="doc-del" data-id="${esc(o.id)}" data-i="${i}" aria-label="Entfernen">${ms('close')}</button></div>`).join('')
          : '<p class="hint">Kaufvertrag, Grundbuchauszug, Energieausweis, Teilungserklärung … als Link (z. B. Google Drive: Teilen → Link kopieren).</p>'}
        <form class="vp-inline" data-va-form="doc" data-id="${esc(o.id)}"><select name="kind">${DOC_KINDS.map(k => `<option>${k}</option>`).join('')}</select><input name="name" placeholder="Name (optional)"><input name="url" type="url" inputmode="url" required placeholder="https://drive.google.com/…"><button class="btn ghost small">${ms('add')} Hinzufügen</button></form>
      </section>`;
  }

  // ---------- Aktionen ----------
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-va]');
    if (!b || b.tagName === 'INPUT' || b.tagName === 'SELECT') return;
    const a = b.dataset.va, { S, save, obj, rerender } = A();
    const o = b.dataset.id ? obj(b.dataset.id) : null;
    const focus = sel => setTimeout(() => { const f = document.querySelector(sel); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } }, 0);
    if (a === 'key-new') { st.addKey = o.id; st.keyEdit = null; rerender(); focus('[data-va-form="key"] [name="what"]'); }
    else if (a === 'key-edit') { st.keyEdit = { obj: o.id, i: +b.dataset.i }; rerender(); focus('[data-va-form="key"] [name="total"]'); }
    else if (a === 'key-cancel') { st.keyEdit = null; st.addKey = false; rerender(); }
    else if (a === 'key-del') { if (confirm('Schlüssel-Eintrag löschen?')) save({ ...o, keys: (o.keys || []).filter((_, i) => i !== +b.dataset.i) }); }
    else if (a === 'pic-open') showPic(b.dataset.pic);
    else if (a === 'pic-del') { if (confirm('Bild aus der Objektakte entfernen?')) save({ ...o, pics: (o.pics || []).filter((_, i) => i !== +b.dataset.i) }); }
    else if (a === 'meter-new') { st.meter = { obj: o.id }; rerender(); focus('[data-va-form="meter"] [name="no"]'); }
    else if (a === 'meter-edit') { st.meter = { obj: o.id, i: +b.dataset.i }; rerender(); focus('[data-va-form="meter"] [name="no"]'); }
    else if (a === 'read-new') { st.read = { obj: o.id, i: +b.dataset.i }; rerender(); focus('[data-va-form="read"] [name="value"]'); }
    else if (a === 'read-cancel') { st.read = null; rerender(); }
    else if (a === 'meter-cancel') { st.meter = null; rerender(); }
    else if (a === 'meter-del') { if (confirm('Zähler löschen?')) save({ ...o, meters: (o.meters || []).filter((_, i) => i !== +b.dataset.i) }); }
    else if (a === 'doc-del') { if (confirm('Dokument-Link entfernen?')) save({ ...o, files: (o.files || []).filter((_, i) => i !== +b.dataset.i) }); }
  });
  document.addEventListener('change', async ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.va) return;
    const { S, save, obj, toast } = A();
    if (el.dataset.va === 'pic-file') {
      const o = obj(el.dataset.id), files = [...el.files]; el.value = '';
      if (!o || !files.length) return;
      const kindSel = document.getElementById('va-pickind-' + o.id), kind = kindSel ? kindSel.value : 'foto';
      toast(files.length > 1 ? `${files.length} Bilder werden verarbeitet …` : 'Bild wird verarbeitet …');
      const add = [];
      for (const f of files) {
        try { const p = await S.addPhoto(f); add.push({ id: p.id, w: p.w, h: p.h, kind, name: f.name.replace(/\.[^.]+$/, '') }); }
        catch (e) { toast(`${f.name}: ${e.message || 'konnte nicht gelesen werden'}`); }
      }
      const cur = obj(o.id);
      if (add.length) { save({ ...cur, pics: [...(cur.pics || []), ...add] }); toast(`${add.length} Bild${add.length === 1 ? '' : 'er'} gespeichert, Upload beim nächsten Abgleich.`); }
    }
  });
  document.addEventListener('submit', ev => {
    const f = ev.target.closest && ev.target.closest('[data-va-form]');
    if (!f) return;
    ev.preventDefault();
    const { S, save, obj, toast, parseEuro, todayISO } = A();
    const v = k => (f.elements[k] ? String(f.elements[k].value || '').trim() : '');
    const int = k => { const n = parseInt(v(k), 10); return Number.isFinite(n) ? n : undefined; };
    const kind = f.dataset.vaForm, o = f.dataset.id ? obj(f.dataset.id) : null;
    if (kind === 'base' && o) {
      const d = v('buyDate');
      save({ ...o, buyDate: d || undefined, ...(d ? { buyYear: +d.slice(0, 4) } : {}), buy: v('buy') ? parseEuro(v('buy')) : o.buy, built: v('built') || undefined, rooms: v('rooms') || undefined, land: v('land') || undefined, hv: v('hv') || undefined, info: v('info') || undefined });
      toast('Stammdaten gespeichert.');
    } else if (kind === 'key' && o) {
      const k = { what: v('what'), total: int('total'), owner: int('owner'), tenant: int('tenant'), note: v('note') || undefined };
      const keys = (o.keys || []).slice(), i = f.dataset.i === '' ? -1 : +f.dataset.i;
      if (i >= 0) keys[i] = k; else keys.push(k);
      st.keyEdit = null; st.addKey = false; save({ ...o, keys }); toast(`${k.what}: gespeichert.`);
    } else if (kind === 'read' && o) {
      const m = (o.meters || [])[+f.dataset.i], val = parseFloat(v('value').replace(/\./g, '').replace(',', '.'));
      if (!m || !RKIND[m.kind] || !Number.isFinite(val) || !v('date')) { toast('Bitte Datum und Zählerstand eintragen.'); return; }
      st.read = null;
      save({ type: 'rmeter', obj: o.id, kind: RKIND[m.kind][0], no: m.no || undefined, date: v('date'), value: val, reason: v('reason') || undefined });
      toast(`Zählerstand ${m.kind} gespeichert.`);
    } else if (kind === 'meter' && o) {
      const m = { kind: v('kind'), no: v('no'), malo: v('malo') || undefined, where: v('where') || undefined, supplier: v('supplier') || undefined, grund: v('grund') || undefined, note: v('note') || undefined };
      const list = (o.meters || []).slice(), i = f.dataset.i === '' ? -1 : +f.dataset.i;
      if (i >= 0) list[i] = m; else list.push(m);
      st.meter = null; save({ ...o, meters: list }); toast(`${m.kind}zähler gespeichert.`);
    } else if (kind === 'expo' && o) {
      const expo = { title: v('title') || undefined, text: v('text') || undefined, equip: v('equip') || undefined, loc: v('loc') || undefined, contact: v('contact') || undefined, fullAddr: !!(f.elements.fullAddr && f.elements.fullAddr.checked) || undefined };
      save({ ...o, expo });
      if (ev.submitter && ev.submitter.name === 'make') { const { ui, render } = A(); ui.print = { plus: true, kind: 'expose', obj: o.id }; window.scrollTo(0, 0); document.getElementById('main').scrollTop = 0; render(); }
      else toast('Exposé-Texte gespeichert.');
    } else if (kind === 'doc' && o) {
      if (!httpsOk(v('url'))) { toast('Der Link muss mit https:// beginnen (Drive: Teilen → Link kopieren).'); return; }
      save({ ...o, files: [...(o.files || []), { kind: v('kind'), name: v('name') || undefined, url: v('url') }] }); toast(`${v('name') || v('kind')} hinzugefügt.`);
    }
  });

  const P = window.TB_VM_PLUS;
  if (!P) return;
  const printBase = P.print;
  P.print = p => (p && p.kind === 'expose' ? exposeView(p) : printBase(p));
  P.subs.akte = { label: ['folder', 'Objektakte'], hint: 'Kaufdaten, Schlüssel, Grundriss und Bilder, Dokumente', view: akteView };
})();
