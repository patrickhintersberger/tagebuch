// Rubbelkarte: Weltkarte zum Freirubbeln. Zeigt, in wie vielen der 195 Länder Patrick schon war und wie viele fehlen.
// Automatisch frei: Länder mit Tagebuch-Eintrag samt Ort (TB_GEO) und Länder mit erledigten Orten der Reisekarte.
// Von Hand: fmeta 'rubbelkarte' {on: {Land: Datum}, off: {Land: Datum}}, „off“ schlägt die Automatik.
// Gezählt werden die 193 UN-Mitglieder plus Vatikanstadt und Palästina. Kosovo, Taiwan und abhängige Gebiete
// lassen sich ebenfalls freirubbeln, stehen aber getrennt neben der Zählung.
// Die Karte (SVG) entsteht einmal aus geo.js und bleibt bei neuen Daten stehen, damit Zoom und Auswahl erhalten bleiben.
(function () {
  if (window.TB_GESPERRT) return; // ohne Anmeldung startet nichts (sperre.js)
  'use strict';
  const S = window.TB_STORE;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ms = name => `<span class="ms">${name}</span>`;
  const toast = t => window.TB_toast && window.TB_toast(t);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const flag = cc => cc.length === 2 ? String.fromCodePoint(...[...cc].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65)) : '🏳️';
  const today = () => new Date().toLocaleDateString('sv-SE');

  const CONTINENTS = {
    Europa: 'AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA',
    Asien: 'AE AF AM AZ BD BH BN BT CN GE ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR UZ VN YE',
    Afrika: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG ZA ZM ZW',
    Nordamerika: 'AG BB BS BZ CA CR CU DM DO GD GT HN HT JM KN LC MX NI PA SV TT US VC',
    Südamerika: 'AR BO BR CL CO EC GY PE PY SR UY VE',
    Ozeanien: 'AU FJ FM KI MH NR NZ PG PW SB TO TV VU WS',
  };
  const REST = 'Weitere Gebiete';
  const HUES = { Europa: [356, 78], Asien: [172, 62], Afrika: [268, 66], Nordamerika: [214, 88], Südamerika: [136, 52], Ozeanien: [324, 76], [REST]: [205, 22] };
  // Gebiete ohne eigene Zeile auf der Karte oder im selben Staat. Die Antarktis bleibt draußen.
  const ALIAS = { CYN: 'CY', SOL: 'SO', KAS: 'IN', SJ: 'NO', GF: 'FR', GP: 'FR', MQ: 'FR', RE: 'FR', YT: 'FR' };
  const NAMES = { TW: 'Taiwan', FM: 'Mikronesien', MD: 'Moldau', CG: 'Kongo (Republik)', CD: 'Kongo (Dem. Republik)', VA: 'Vatikanstadt' };
  const REC = 'rubbelkarte';
  const LS_PLACES = 'tb-rubbel-orte';
  const PLACES_MAX_AGE = 10 * 60 * 1000;

  // ---------- Kartenbau ----------
  // Robinson-Projektion: wirkt wie ein Wandposter, Grönland und Russland bleiben in vernünftiger Größe
  const ROB = [[1, 0], [.9986, .062], [.9954, .124], [.99, .186], [.9822, .248], [.973, .31], [.96, .372], [.9427, .434], [.9216, .4958], [.8962, .5571], [.8679, .6176], [.835, .6769], [.7986, .7346], [.7597, .7903], [.7186, .8435], [.6732, .8936], [.6213, .9394], [.5722, .9761], [.5322, 1]];
  const W = 1000, H = 440, HALF_H = 253.6;
  function proj(lng, lat) {
    const a = Math.min(Math.abs(lat), 89.99) / 5, i = Math.floor(a), f = a - i;
    const X = ROB[i][0] + (ROB[i + 1][0] - ROB[i][0]) * f, Y = ROB[i][1] + (ROB[i + 1][1] - ROB[i][1]) * f;
    return [500 + lng / 180 * 500 * X, HALF_H - Math.sign(lat) * Y * HALF_H];
  }
  // Fläche auf der Kugel (für „Anteil der Landfläche“), Löcher in Ländern fallen dabei nicht ins Gewicht
  function ringArea(r) {
    let sum = 0;
    for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) sum += (r[2 * i] - r[2 * j]) * (Math.sin(r[2 * j + 1] * Math.PI / 180) + Math.sin(r[2 * i + 1] * Math.PI / 180));
    return Math.abs(sum);
  }
  function ringPath(r) {
    let d = '', lx = 0, ly = 0, n = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const last = r.length - 2;
    for (let i = 0; i <= last; i += 2) {
      const [x, y] = proj(r[i], r[i + 1]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (i && i < last && Math.hypot(x - lx, y - ly) < .45) continue; // reicht für 6-fachen Zoom und hält die Karte am Handy flüssig
      d += (n ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      lx = x; ly = y; n++;
    }
    return { d: n >= 3 ? d + 'Z' : '', x0, y0, x1, y1 };
  }

  let lands = null; // Land -> { cc, name, cont, area, d, dot }
  let total = 0, worldArea = 0;
  function build() {
    if (lands) return;
    const cont = {};
    Object.entries(CONTINENTS).forEach(([k, v]) => v.split(' ').forEach(cc => { cont[cc] = k; }));
    lands = new Map();
    (window.TB_COUNTRIES || []).forEach(([code, name, rings]) => {
      const cc = ALIAS[code] || code;
      if (cc === 'AQ') return;
      if (!lands.has(cc)) lands.set(cc, { cc, name: '', cont: cont[cc] || REST, area: 0, d: '', main: null, mainArea: -1 });
      const c = lands.get(cc);
      if (!ALIAS[code] && !c.name) c.name = NAMES[cc] || name;
      rings.forEach(r => {
        const a = ringArea(r), p = ringPath(r);
        c.area += a;
        if (a > c.mainArea) { c.mainArea = a; c.main = p; }
        c.parts = c.parts || [];
        c.parts.push(p);
      });
    });
    lands.forEach(c => {
      const big = c.main.x1 - c.main.x0 >= 6 || c.main.y1 - c.main.y0 >= 6;
      c.d = c.parts.filter(p => p === c.main || p.x1 - p.x0 > .7 || p.y1 - p.y0 > .7).map(p => p.d).join('');
      if (!big) c.dot = [(c.main.x0 + c.main.x1) / 2, (c.main.y0 + c.main.y1) / 2];
      delete c.parts;
      worldArea += c.area;
      if (c.cont !== REST) total++;
    });
  }
  function shade(c) {
    const [h, s] = HUES[c.cont];
    const n = c.cc.charCodeAt(0) * 7 + c.cc.charCodeAt(1) * 3;
    return `hsl(${h} ${s}% ${54 + n % 3 * 7}%)`;
  }

  let svg = null;
  let vb = { x: 0, y: 0, w: W };
  function makeSvg() {
    const stops = [['0', '#a87a30'], ['.14', '#e6cb86'], ['.3', '#bd9140'], ['.46', '#f4e4ae'], ['.62', '#b78a39'], ['.8', '#ebd492'], ['1', '#a67729']];
    const list = [...lands.values()];
    const wrap = document.createElement('div');
    wrap.innerHTML = `<svg class="rb-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Weltkarte zum Freirubbeln">
      <defs><linearGradient id="rb-foil" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="${H}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient></defs>
      <g class="rb-lands">${list.map(c => `<path data-cc="${c.cc}" fill="url(#rb-foil)" fill-rule="evenodd" d="${c.d}"><title>${esc(c.name)}</title></path>`).join('')}</g>
      <g class="rb-dots">${list.filter(c => c.dot).map(c => `<circle data-cc="${c.cc}" fill="url(#rb-foil)" cx="${c.dot[0].toFixed(1)}" cy="${c.dot[1].toFixed(1)}" r="${c.cont === REST ? 1.3 : 2.2}"><title>${esc(c.name)}</title></circle>`).join('')}</g>
    </svg>`;
    svg = wrap.firstElementChild;
    bindMap();
  }

  // ---------- Verschieben und Zoomen ----------
  function applyVb() {
    vb.w = clamp(vb.w, W / 14, W);
    const h = vb.w * H / W;
    vb.x = clamp(vb.x, 0, W - vb.w);
    vb.y = clamp(vb.y, 0, H - h);
    svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${h.toFixed(1)}`);
    svg.classList.toggle('zoomed', vb.w < W);
  }
  function zoomAt(f, cx = .5, cy = .5) {
    const nw = clamp(vb.w * f, W / 14, W);
    vb.x += (vb.w - nw) * cx;
    vb.y += (vb.w - nw) * H / W * cy;
    vb.w = nw;
    applyVb();
  }
  function bindMap() {
    const pts = new Map();
    let moved = 0, downOn = null, pinch = 0;
    svg.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { moved = 0; downOn = e.target; }
      else moved = 99;
      try { svg.setPointerCapture(e.pointerId); } catch {}
    });
    svg.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const box = svg.getBoundingClientRect(), dx = e.clientX - p[0], dy = e.clientY - p[1];
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 1 && vb.w < W) {
        vb.x -= dx * vb.w / box.width; vb.y -= dy * vb.w / box.width;
        applyVb();
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoomAt(pinch / dist, ((a[0] + b[0]) / 2 - box.left) / box.width, ((a[1] + b[1]) / 2 - box.top) / box.height);
        pinch = dist;
      }
    });
    const end = e => {
      if (!pts.delete(e.pointerId)) return;
      pinch = 0;
      if (e.type === 'pointerup' && !pts.size && moved < 8) {
        const cc = downOn && downOn.dataset && downOn.dataset.cc;
        select(cc || null);
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    // Zwei-Finger-Zoom am Trackpad; normales Scrollen bewegt weiter die Seite
    svg.addEventListener('wheel', e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const box = svg.getBoundingClientRect();
      zoomAt(Math.exp(e.deltaY * .012), (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
    }, { passive: false });
  }

  // ---------- Daten ----------
  const lsJson = k => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch { return null; } };
  let places = lsJson(LS_PLACES) || { at: 0, c: {} };
  let placesBusy = false;
  // Erledigte Orte der Reisekarte je Land. Die letzte Fassung liegt auf dem Gerät, damit die Karte auch offline stimmt.
  async function loadPlaces() {
    if (placesBusy || !/^\/daily(\/|$)/.test(location.pathname) || Date.now() - places.at < PLACES_MAX_AGE) return;
    const token = localStorage.getItem('tb-token');
    if (!token) return;
    placesBusy = true;
    try {
      const res = await fetch(`${location.origin}/store/reisekarte/contents/places.json?ref=main`, { cache: 'no-store', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json' } });
      if (!res.ok) throw new Error(res.status);
      const c = {};
      ((await res.json()).places || []).forEach(p => {
        if (!p.visited || p.deleted || !p.country) return;
        const code = String(p.country).toUpperCase(), cc = ALIAS[code] || code;
        c[cc] = (c[cc] || 0) + 1;
      });
      const changed = JSON.stringify(c) !== JSON.stringify(places.c);
      places = { at: Date.now(), c };
      try { localStorage.setItem(LS_PLACES, JSON.stringify(places)); } catch {}
      if (changed && $('.rb-page')) update();
    } catch { /* ohne Netz bleibt die letzte Fassung */ } finally { placesBusy = false; }
  }
  const record = () => S.fmeta.find(m => m.id === REC) || { id: REC, type: 'rubbelkarte', on: {}, off: {} };
  // Liefert je Land, ob es frei ist und woher das kommt.
  function compute() {
    const days = {};
    window.TB_GEO.stats().years.forEach(Y => Y.countries.forEach(c => {
      const cc = ALIAS[c.cc] || c.cc;
      days[cc] = (days[cc] || 0) + c.doc + c.est;
    }));
    const rec = record(), out = new Map();
    lands.forEach(c => {
      const d = days[c.cc] || 0, p = places.c[c.cc] || 0, hand = !!rec.on[c.cc], off = !!rec.off[c.cc];
      out.set(c.cc, { on: !off && (!!d || !!p || hand), days: d, places: p, hand, off });
    });
    return out;
  }
  function toggle(cc) {
    const rec = record(), on = { ...rec.on }, off = { ...rec.off }, st = compute().get(cc);
    if (st.on) { delete on[cc]; if (st.days || st.places) off[cc] = today(); }
    else { delete off[cc]; if (!st.days && !st.places) on[cc] = today(); }
    S.saveFmeta({ ...rec, on, off });
    return !st.on;
  }

  // ---------- Freirubbeln ----------
  // Eine Zickzack-Linie frisst sich durch die Folie, darunter liegt schon die Farbe des Landes.
  function scratch(cc, done) {
    const el = $(`.rb-lands [data-cc="${cc}"]`, svg);
    if (!el || lands.get(cc).dot || matchMedia('(prefers-reduced-motion: reduce)').matches || !el.animate) return done();
    const box = el.getBBox(), NS = 'http://www.w3.org/2000/svg';
    const step = Math.max(box.width, box.height) / 12;
    const line = [];
    for (let y = box.y - step, i = 0; y < box.y + box.height + step; y += step, i++) line.push(`${i % 2 ? box.x - step : box.x + box.width + step},${y}`, `${i % 2 ? box.x + box.width + step : box.x - step},${y + step}`);
    const under = el.cloneNode(false);
    under.style.fill = shade(lands.get(cc));
    under.removeAttribute('data-cc');
    el.before(under);
    const mask = document.createElementNS(NS, 'mask');
    mask.id = 'rb-mask';
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    Object.entries({ x: box.x - step, y: box.y - step, width: box.width + 2 * step, height: box.height + 2 * step }).forEach(([k, v]) => mask.setAttribute(k, v));
    mask.innerHTML = `<rect x="${box.x - step}" y="${box.y - step}" width="${box.width + 2 * step}" height="${box.height + 2 * step}" fill="#fff"/><polyline points="${line.join(' ')}" fill="none" stroke="#000" stroke-width="${step * 1.5}" stroke-linecap="round" stroke-linejoin="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>`;
    $('defs', svg).appendChild(mask);
    el.setAttribute('mask', 'url(#rb-mask)');
    if (navigator.vibrate) navigator.vibrate(15);
    $('polyline', mask).animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 850, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => {
      el.removeAttribute('mask');
      mask.remove();
      under.remove();
      done();
    };
  }

  // ---------- Ansicht ----------
  let sel = null;
  let state = new Map();
  function select(cc) {
    sel = cc;
    $$('.sel', svg).forEach(n => n.classList.remove('sel'));
    if (cc) $$(`[data-cc="${cc}"]`, svg).forEach(n => { n.classList.add('sel'); n.parentNode.appendChild(n); });
    paintSel();
  }
  function paintSel() {
    const box = $('#rb-sel');
    if (!box) return;
    if (!sel) { box.innerHTML = `<p class="hint">Tippe auf ein Land. Kleine Länder sind Punkte: Zoome hinein oder nimm die Liste unten.</p>`; return; }
    const c = lands.get(sel), st = state.get(sel);
    const why = [];
    if (st.days) why.push(`${st.days} ${st.days === 1 ? 'Tag' : 'Tage'} laut Tagebuch`);
    if (st.places) why.push(`${st.places} erledigte ${st.places === 1 ? 'Ort' : 'Orte'} in der Reisekarte`);
    if (st.hand) why.push('von Hand freigerubbelt');
    const note = st.off ? 'Von dir wieder zugerubbelt, die Automatik ist für dieses Land aus.' : why.join(' · ') || 'Noch nicht freigerubbelt';
    box.innerHTML = `<div class="rb-pick"><i>${flag(sel)}</i><div><b>${esc(c.name)}</b><small>${esc(c.cont)} · ${esc(note)}</small></div>
      <button class="btn ${st.on ? 'ghost' : ''}" data-rb="toggle">${st.on ? 'Wieder zurubbeln' : 'Freirubbeln'}</button></div>`;
  }
  function shell() {
    const conts = [...Object.keys(CONTINENTS), REST];
    const byName = (a, b) => a.name.localeCompare(b.name, 'de');
    return `<div class="page rb-page">
      <header class="page-head"><h1>Rubbelkarte</h1><p>Deine Weltkarte zum Freirubbeln</p></header>
      <div class="ct-tiles"><div><b id="rb-on"></b><span id="rb-on-l"></span></div><div><b id="rb-off"></b><span>fehlen noch</span></div><div><b id="rb-area"></b><span>der Landfläche der Erde</span></div></div>
      <div class="rb-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}"><b></b></div>
      <section class="rb-poster"><div class="rb-tools"><button data-rb="in" aria-label="Hineinzoomen">${ms('add')}</button><button data-rb="out" aria-label="Herauszoomen">${ms('remove')}</button></div></section>
      <div id="rb-sel" class="rb-sel"></div>
      <section class="ct-chart rb-conts"><h2>Kontinente</h2>${conts.slice(0, -1).map(k => `<div class="rb-cont" data-cont="${esc(k)}"><span>${esc(k)}</span><span class="rb-bar"><b style="background:hsl(${HUES[k][0]} ${HUES[k][1]}% 54%)"></b></span><span class="rb-n"></span></div>`).join('')}</section>
      <p class="hint rb-rest" id="rb-rest" hidden></p>
      <h2 class="ct-h">Alle Länder</h2>
      <input class="rb-search" id="rb-search" type="search" placeholder="Land suchen" aria-label="Land suchen" autocomplete="off">
      <div class="rb-list">${conts.map(k => `<details data-cont="${esc(k)}"><summary><span>${esc(k)}</span><span class="rb-n"></span></summary><div class="rb-chips">${[...lands.values()].filter(c => c.cont === k).sort(byName).map(c => `<button class="chip" data-rb="chip" data-land="${c.cc}" data-name="${esc(c.name.toLowerCase())}" aria-pressed="false">${flag(c.cc)} ${esc(c.name)}</button>`).join('')}</div></details>`).join('')}</div>
      <p class="hint">Gezählt werden die 193 UN-Staaten plus Vatikanstadt und Palästina, zusammen ${total}. Kosovo, Taiwan und abhängige Gebiete wie Grönland kannst du freirubbeln, sie zählen aber nicht zu dieser Zahl. Länder gehen von selbst auf, sobald ein Tagebuch-Eintrag mit Ort dort liegt oder ein Ort der Reisekarte als erledigt markiert ist.</p>
    </div>`;
  }
  function update() {
    state = compute();
    const page = $('.rb-page');
    if (!page) return;
    lands.forEach(c => {
      const on = state.get(c.cc).on;
      $$(`[data-cc="${c.cc}"]`, svg).forEach(el => { el.style.fill = on ? shade(c) : ''; });
    });
    const main = [...lands.values()].filter(c => c.cont !== REST);
    const done = main.filter(c => state.get(c.cc).on);
    const area = [...lands.values()].filter(c => state.get(c.cc).on).reduce((n, c) => n + c.area, 0) / worldArea * 100;
    $('#rb-on', page).textContent = done.length;
    $('#rb-on-l', page).textContent = `von ${total} Ländern besucht`;
    $('#rb-off', page).textContent = total - done.length;
    $('#rb-area', page).textContent = `${area.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;
    const bar = $('.rb-progress', page);
    bar.setAttribute('aria-valuenow', done.length);
    $('b', bar).style.width = `${done.length / total * 100}%`;
    $$('[data-cont]', page).forEach(el => {
      const k = el.dataset.cont, all = [...lands.values()].filter(c => c.cont === k), n = all.filter(c => state.get(c.cc).on).length;
      $('.rb-n', el).textContent = `${n} von ${all.length}`;
      const b = $('.rb-bar b', el);
      if (b) b.style.width = `${n / all.length * 100}%`;
    });
    const rest = [...lands.values()].filter(c => c.cont === REST && state.get(c.cc).on).map(c => c.name).sort((a, b) => a.localeCompare(b, 'de'));
    const restEl = $('#rb-rest', page);
    restEl.hidden = !rest.length;
    restEl.textContent = rest.length ? `Außerhalb der Zählung frei: ${rest.join(', ')}.` : '';
    $$('[data-land]', page).forEach(b => b.setAttribute('aria-pressed', state.get(b.dataset.land).on));
    paintSel();
  }
  function bindPage(page) {
    page.addEventListener('click', e => {
      const b = e.target.closest('[data-rb]');
      if (!b) return;
      const act = b.dataset.rb;
      if (act === 'in') zoomAt(.6);
      else if (act === 'out') zoomAt(1 / .6);
      else if (act === 'toggle') {
        if (state.get(sel).on) toggle(sel);
        else { const cc = sel; b.disabled = true; scratch(cc, () => { toggle(cc); toast(`${lands.get(cc).name} freigerubbelt`); }); }
      } else if (act === 'chip') {
        const cc = b.dataset.land, on = toggle(cc);
        select(cc);
        toast(`${lands.get(cc).name} ${on ? 'freigerubbelt' : 'wieder zugerubbelt'}`);
      }
    });
    $('#rb-search', page).addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase();
      $$('.rb-list details', page).forEach(d => {
        let any = false;
        $$('[data-land]', d).forEach(c => { const hit = !q || c.dataset.name.includes(q); c.hidden = !hit; any = any || hit; });
        d.hidden = !any;
        if (q) d.open = true;
      });
    });
  }
  function view(main) {
    if (!window.TB_GEO.ready()) {
      main.innerHTML = `<div class="page"><header class="page-head"><h1>Rubbelkarte</h1></header><p class="hint">Lade Länderdaten …</p></div>`;
      window.TB_GEO.load().then(() => window.TB_RERENDER(), err => { const h = $('.hint', main); if (h) h.textContent = err.message; });
      return;
    }
    build();
    if (!svg) makeSvg();
    if (!$('.rb-page', main)) {
      main.innerHTML = shell();
      $('.rb-poster', main).prepend(svg);
      bindPage($('.rb-page', main));
      applyVb();
    }
    update();
    loadPlaces();
  }

  window.TB_RUBBEL = { view };
})();
