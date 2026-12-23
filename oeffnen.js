// Öffnet die verschlüsselte App: app.bin laden, Siegel prüfen, entschlüsseln und auf dem Gerät ablegen.
// Das Gerät merkt sich nur den abgeleiteten Schlüssel (nicht auslesbar), nie das Passwort.
{
  // iPhone in Safari: Symbole, die ab jetzt angelegt werden, tragen eine Kennung (rand.js)
  if (navigator.standalone === false && !location.search) history.replaceState(history.state, '', './?oben');
  const RUNDEN = 600000, $ = (id) => document.getElementById(id);
  const ART = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const merken = (mode, fn) => new Promise((ok, no) => {
    const r = indexedDB.open('tobel-schluessel', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('s');
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('s', mode), q = fn(tx.objectStore('s'));
      tx.oncomplete = () => { r.result.close(); ok(q.result); };
      tx.onerror = () => no(tx.error);
    };
  });
  const holen = async () => {
    const res = await fetch('app.bin', { cache: 'no-store' });
    if (!res.ok) throw new Error('netz');
    const b = await res.arrayBuffer(), n = b.byteLength;
    return { salz: b.slice(6, 22), iv: b.slice(22, 38), text: b.slice(38, n - 32), alles: b.slice(0, n - 32), siegel: b.slice(n - 32) };
  };
  async function ableiten(passwort, salz) {
    const roh = new TextEncoder().encode(passwort.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const basis = await crypto.subtle.importKey('raw', roh, 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salz, iterations: RUNDEN }, basis, 512);
    return {
      salz: hex(salz),
      aes: await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-CBC', false, ['decrypt']),
      mac: await crypto.subtle.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']),
    };
  }
  const aktuell = async () => (await (await caches.open('tobel-stand')).match('./stand'))?.text();

  // Legt die Fassung vollständig ab und schaltet erst dann um. Liefert, ob sie neu ist; null bei falschem Schlüssel.
  async function einspielen(k, p) {
    if (!await crypto.subtle.verify('HMAC', k.mac, p.siegel, p.alles)) return null;
    const gz = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: p.iv }, k.aes, p.text);
    const buf = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    let at = 4 + new DataView(buf).getUint32(0);
    const { stand, dateien } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, at - 4)));
    if (stand === await aktuell()) return false;
    const c = await caches.open(`tobel-app-${stand}`);
    for (const [name, size] of dateien) {
      await c.put(name === 'index.html' ? './' : name, new Response(buf.slice(at, at + size), { headers: { 'Content-Type': ART[name.split('.').pop()] ?? 'text/plain' } }));
      at += size;
    }
    await (await caches.open('tobel-stand')).put('./stand', new Response(stand));
    for (const n of await caches.keys()) if (n.startsWith('tobel-app-') && n !== `tobel-app-${stand}`) await caches.delete(n);
    return true;
  }
  // Ohne diesen Helfer lässt sich die App nicht vom Gerät aus öffnen; manche Browser sperren ihn, etwa im privaten Modus
  const helfer = navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).then(() => true, (e) => { console.error(e); return false; });
  const neuLaden = async () => { await navigator.serviceWorker.ready; location.reload(); };

  // In der offenen App: nach einer neuen Fassung schauen
  async function nachsehen() {
    const res = await fetch('stand.json', { cache: 'no-store' });
    if (!res.ok || (await res.json()).stand === await aktuell()) return;
    const k = await merken('readonly', (s) => s.get('k')), p = await holen();
    if (k?.salz !== hex(p.salz)) { // Passwort wurde getauscht: beim nächsten Öffnen neu fragen, Touren bleiben
      await merken('readwrite', (s) => s.delete('k'));
      await caches.delete('tobel-stand');
      return;
    }
    // Am Startbildschirm sofort übernehmen, mitten in einer Tour erst beim nächsten Öffnen
    if (await einspielen(k, p) && document.documentElement.classList.contains('willkommen')) neuLaden();
  }

  async function sperrseite() {
    const sagen = (t) => { $('meldung').textContent = t; };
    if (!globalThis.caches || !crypto.subtle || !globalThis.DecompressionStream || !await helfer) return sagen('Hier lässt sich Tobel nicht öffnen. Bitte Safari oder Chrome verwenden, nicht im privaten Modus.');
    const k = await merken('readonly', (s) => s.get('k')).catch(() => null);
    if (k) { // schon freigeschaltet, nur die Dateien fehlen
      sagen('Wird geladen');
      const p = await holen().catch(() => null);
      if (!p) return sagen('Kein Netz. Bitte später noch einmal öffnen.');
      if (k.salz === hex(p.salz) && await einspielen(k, p) !== null) return neuLaden();
      sagen('Das Passwort wurde geändert.');
    }
    $('form').hidden = false;
    $('tipp').hidden = !matchMedia('(pointer: coarse)').matches || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
    $('form').onsubmit = async (e) => {
      e.preventDefault();
      $('knopf').disabled = true;
      sagen('Wird geöffnet');
      try {
        const p = await holen(), neu = await ableiten($('passwort').value, p.salz);
        if (await einspielen(neu, p) === null) sagen('Das Passwort stimmt nicht.');
        else { await merken('readwrite', (s) => s.put(neu, 'k')); return neuLaden(); }
      } catch (err) { console.error(err); sagen(err.message === 'netz' || err instanceof TypeError ? 'Kein Netz. Bitte noch einmal versuchen.' : 'Das hat nicht geklappt. Bitte noch einmal versuchen.'); }
      $('knopf').disabled = false;
    };
  }

  if ($('form')) sperrseite();
  else {
    const still = () => nachsehen().catch(() => {}); // ohne Netz läuft die vorhandene Fassung weiter
    addEventListener('load', still);
    document.addEventListener('visibilitychange', () => document.hidden || still());
  }
}
