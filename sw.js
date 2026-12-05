/* Desenrasca: service worker básico.
   - Guarda o app no aparelho para abrir rápido e funcionar sem internet.
   - Páginas: tenta a rede primeiro (para chegar a versão nova) e cai no que está guardado.
   - Fontes e ícones: usa o guardado e atualiza em segundo plano.
   - Nunca mexe nos seus dados: eles ficam no aparelho (localStorage/IndexedDB), fora deste cache.
   Ao publicar uma versão nova, troque o número em VERSAO. */
const VERSAO = 'desenrasca-v46';
const FONTES = 'desenrasca-fontes';
const BASE = ['./', 'index.html', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VERSAO && k !== FONTES && k !== 'desenrasca-cfg').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mesmaOrigem = url.origin === self.location.origin;
  const ehFonte = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!mesmaOrigem && !ehFonte) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(r => {
        if (r && r.ok) { const c = r.clone(); caches.open(VERSAO).then(ch => ch.put('index.html', c)); }
        return r;
      }).catch(() => caches.match('index.html').then(r => r || caches.match('./')))
    );
    return;
  }

  const nome = ehFonte ? FONTES : VERSAO;
  e.respondWith(
    caches.open(nome).then(ch => ch.match(req).then(guardado => {
      const rede = fetch(req).then(r => {
        if (r && (r.ok || r.type === 'opaque')) ch.put(req, r.clone());
        return r;
      }).catch(() => guardado);
      return guardado || rede;
    }))
  );
});

self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let m = { t: 'Desenrasca', c: 'Dê uma olhada no resumo, sem pressa.' };
    try {
      const c = await caches.open('desenrasca-cfg');
      const r = await c.match('cfg');
      if (r) {
        const cfg = await r.json();
        const x = await fetch(cfg.url + '/msg?id=' + encodeURIComponent(cfg.id), { headers: { 'x-chave': cfg.chave } });
        if (x.ok) { const j = await x.json(); if (j && j.t) m = j; }
      }
    } catch (_) {}
    await self.registration.showNotification(m.t, { body: m.c, tag: m.k || 'desenrasca', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
      for (const c of lista) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./');
    })
  );
});
