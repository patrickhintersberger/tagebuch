// Macht die App offline nutzbar (z.B. im Flugzeug).
// Beim Installieren wird die ganze App samt Bibliotheken und Schriften auf dem Gerät abgelegt.
// Eigene Dateien kommen zuerst aus dem Netz (damit Updates sofort ankommen), aber nur, wenn das Netz
// schnell antwortet; sonst sofort aus dem Zwischenspeicher. Bibliotheken und Schriften kommen direkt aus dem Zwischenspeicher.
const CACHE = 'tagebuch-v152';
const LIBS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const SHELL = ['index.html', 'app.js', 'store.js', 'finanzen.js', 'identitaet.js', 'freigabe.js', 'rubbelkarte.js', 'config.js', 'sperre.js', 'style.css', 'geo.js', 'mediabunny.min.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
  'finanzen.html', 'fin-app.js', 'fin-konten.js', 'fin-extra.js', 'gruppen.js', 'fin-gruppen.js', 'gruppe.html', 'fin-sw.js', 'fin.webmanifest', 'fin-icon.svg', 'fin-icon-180.png', 'fin-icon-192.png', 'fin-icon-512.png', 'fin-icon-maskable-512.png',
  'vermietung.html', 'vermietung.js', 'vm-plus.js', 'vm-rank.js', 'vm-akte.js', 'vm-verkauf.js', 'vm-kalk.js', 'vm-sw.js', 'vm.webmanifest', 'vm-icon.svg', 'vm-icon-180.png', 'vm-icon-192.png', 'vm-icon-512.png', 'vm-icon-maskable-512.png'];
const NET_WAIT = 1500; // so lange auf das Netz warten (ganze Datei), wenn eine gespeicherte Fassung da ist

// Eigene Dateien ohne ?v=… ablegen, damit immer genau eine (die neueste) Fassung im Speicher liegt.
function ownKey(url) {
  const u = new URL(url, location.href);
  let path = u.pathname;
  if (path.endsWith('/')) path += 'index.html';
  return u.origin + path;
}

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // Eigene Dateien: alle müssen klappen, sonst bleibt die bisherige Fassung aktiv
  await Promise.all(SHELL.map(async f => {
    const res = await fetch(f, { cache: 'no-cache' });
    if (!res.ok) throw new Error(f);
    await cache.put(ownKey(f), res);
  }));
  // Bibliotheken und Schriften aus der index.html heraussuchen
  const html = await (await cache.match(ownKey('index.html'))).text();
  const urls = [...html.matchAll(/(?:href|src)="(https:\/\/[^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&'))
    .filter(u => LIBS.includes(new URL(u).hostname));
  await Promise.allSettled(urls.map(async u => {
    const res = await fetch(u, { mode: 'cors' });
    if (!res.ok) return;
    if (new URL(u).hostname === 'fonts.googleapis.com') {
      // Die Schrift-Beschreibung verweist auf die eigentlichen Schriftdateien – die auch ablegen
      const css = await res.clone().text();
      const fonts = [...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]);
      await Promise.allSettled(fonts.map(async f => { const r = await fetch(f, { mode: 'cors' }); if (r.ok) await cache.put(f, r); }));
    }
    await cache.put(u, res);
  }));
  self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('tagebuch-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Ordner des Service Workers statt seines Bereichs: fin-sw.js gilt nur für finanzen.html, braucht aber alle Dateien daneben
  const own = url.origin === location.origin && url.pathname.startsWith(new URL('./', location.href).pathname);
  const lib = LIBS.includes(url.hostname);
  if (!own && !lib) return; // GitHub-API, Kartenkacheln, Ortssuche: nicht zwischenspeichern
  e.respondWith(own ? fromOwn(req, e) : fromLib(req));
});

async function fromLib(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

// Schlechtes Netz (Fitnessstudio, Zug): Sobald eine Datei zu lange braucht, kommt für eine Weile alles sofort aus
// dem Zwischenspeicher. So passen die Dateien eines Starts zusammen und niemand wartet vor einem schwarzen Bildschirm.
const SLOW_FOR = 60000;
let slowUntil = 0;

async function fromOwn(req, e) {
  const cache = await caches.open(CACHE);
  const key = ownKey(req.url);
  let hit = await cache.match(key);
  if (!hit && req.mode === 'navigate') hit = await cache.match(ownKey('index.html'));
  // Beim Server nachfragen statt den Browser-Zwischenspeicher zu nehmen (GitHub Pages erlaubt dort 10 Minuten),
  // sonst kommt ein Update erst verspätet an. Unverändertes wird mit „nicht geändert“ beantwortet und kostet kaum etwas.
  // Wichtig: erst die GANZE Datei laden, dann entscheiden. Bei schlechtem Netz kommt die Antwort oft schnell an,
  // der Inhalt tröpfelt danach aber minutenlang – darauf darf die App nicht warten.
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), 120000);
  const net = fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache', signal: ctl.signal }).then(async res => {
    if (!res.ok) return res;
    const body = await res.arrayBuffer();
    const full = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    await cache.put(key, full.clone());
    return full;
  }).finally(() => clearTimeout(stop));
  if (!hit) return net;
  // Im Hintergrund weiterladen, damit das Update beim nächsten Start da ist
  e.waitUntil(net.catch(() => {}));
  if (Date.now() < slowUntil) return hit;
  // Gespeicherte Fassung vorhanden: Netz nur kurz abwarten
  const res = await Promise.race([net.catch(() => null), new Promise(r => setTimeout(() => r('slow'), NET_WAIT))]);
  if (res === 'slow' || !res) { slowUntil = Date.now() + SLOW_FOR; return hit; }
  return res.ok ? res : hit;
}

// Mitteilungen: tägliche Erinnerung (verschlüsselt vom Zeitplan im Daten-Repo) und neue Bankbuchungen für die
// Finanzen-App (vom CRM, mit eigenem Symbol und Ziel ./finanzen.html#uebersicht).
self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Daily', {
    body: data.body || 'Es ist noch etwas offen.',
    tag: data.tag || 'daily-erinnerung',
    icon: data.icon || 'icon-512.png',
    badge: data.icon ? 'fin-icon-192.png' : 'icon-180.png',
    data: { url: data.url || './' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL(e.notification.data && e.notification.data.url || './', location.href);
    const page = p => p.replace(/index\.html$/, '');
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Offenes Fenster derselben App nach vorne holen (Daily oder Finanzen), sonst neu öffnen
    for (const c of all) if ('focus' in c && page(new URL(c.url).pathname) === page(url.pathname)) return c.focus();
    return self.clients.openWindow(url.href);
  })());
});
