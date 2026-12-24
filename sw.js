// Liefert die entschlüsselte App vom Gerät aus, auch ohne Netz. Ist noch keine da, kommt die Passwortseite aus dem Netz.
// Abgelegt wird sie von oeffnen.js. Gelände, Untergrund und Touren speichert Tobel getrennt davon.
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));

// Schneekarten sind nicht Teil der App: Jede wird erst geladen, wenn Tobel sie zeigt, hier entschlüsselt und auf dem Gerät behalten.
// Der Name kommt aus dem Inhalt (web/schnee.py), eine abgelegte Karte veraltet also nie. Nur der Katalog wird jedes Mal nachgefragt.
const SCHNEE = new URL('../tobel-schnee/', registration.scope), ONLINE = `${registration.scope}schnee/online/`;
const BEHALTEN = 150; // Karten, rund 22 MB. Danach weichen die am längsten abgelegten
const schluessel = () => new Promise((ok, no) => {
  const r = indexedDB.open('tobel-schluessel', 1); // wie in oeffnen.js
  r.onupgradeneeded = () => r.result.createObjectStore('s');
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const q = r.result.transaction('s').objectStore('s').get('k'); q.onsuccess = () => { r.result.close(); ok(q.result); }; q.onerror = () => no(q.error); };
});
async function entschluesselt(b) {
  const k = await schluessel(), n = b.byteLength;
  if (!k || !await crypto.subtle.verify('HMAC', k.mac, b.slice(n - 32), b.slice(0, n - 32))) throw new Error('Siegel passt nicht');
  return crypto.subtle.decrypt({ name: 'AES-CBC', iv: b.slice(22, 38) }, k.aes, b.slice(38, n - 32));
}
async function schnee(url) {
  const katalog = url === `${ONLINE}index.json`, c = await caches.open('tobel-schnee'), da = await c.match(url);
  if (da && !katalog) return da;
  try {
    const res = await fetch(new URL(katalog ? 'katalog.bin' : url.slice(ONLINE.length).replace('.png', '.bin'), SCHNEE), { cache: katalog ? 'no-cache' : 'default', signal: AbortSignal.timeout(katalog ? 8000 : 30000) });
    if (res.status === 404) return new Response(null, { status: 404 });
    if (!res.ok) throw new Error(`Antwort ${res.status}`);
    let klar = await entschluesselt(await res.arrayBuffer());
    if (katalog) klar = await new Response(new Blob([klar]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const neu = new Response(klar, { headers: { 'Content-Type': katalog ? 'application/json' : 'image/png' } });
    await c.put(url, neu.clone()).catch(() => {}); // Speicher voll: zeigen geht trotzdem
    if (!katalog) for (const alt of (await c.keys()).filter((r) => r.url.endsWith('.png')).slice(0, -BEHALTEN)) await c.delete(alt);
    return neu;
  } catch (e) {
    console.warn('Schneekarte nicht geladen:', e.message);
    return da ?? new Response(null, { status: 504 }); // ohne Netz: der Katalog von zuletzt
  }
}

const antwort = async (req) => {
  if (req.url.startsWith(ONLINE)) return schnee(req.url);
  const stand = await (await caches.open('tobel-stand')).match('./stand');
  const app = stand && await caches.open(`tobel-app-${await stand.text()}`);
  return await app?.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: true }) ?? fetch(req);
};
addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && e.request.url.startsWith(registration.scope)) e.respondWith(antwort(e.request));
});
