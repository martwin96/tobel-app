// Liefert die entschlüsselte App vom Gerät aus, auch ohne Netz. Ist noch keine da, kommt die Passwortseite aus dem Netz.
// Abgelegt wird sie von oeffnen.js. Gelände, Untergrund und Touren speichert Tobel getrennt davon.
addEventListener('install', () => skipWaiting());
addEventListener('activate', (e) => e.waitUntil(clients.claim()));
const antwort = async (req) => {
  const stand = await (await caches.open('tobel-stand')).match('./stand');
  const app = stand && await caches.open(`tobel-app-${await stand.text()}`);
  return await app?.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: true }) ?? fetch(req);
};
addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && e.request.url.startsWith(registration.scope)) e.respondWith(antwort(e.request));
});
