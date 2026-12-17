/* عامل الخدمة: يحفظ واجهة التطبيق ليفتح بسرعة ويعمل عند ضعف الإنترنت.
   البيانات نفسها لا تُحفظ هنا؛ التطبيق يحفظ آخر نسخة منها ويعرضها مع وقتها. */
var CACHE = 'kg-app-v6';
var SHELL = ['/app/', '/app/style.css', '/app/app.js', '/app/i18n.js', '/app/qr.js', '/app/logic.js', '/app/logo.png', '/app/logo-mark.png', '/app/icon-192.png', '/app/manifest.webmanifest', '/fonts/fonts.css', '/fonts/readex-pro-arabic-wght-normal.woff2', '/fonts/readex-pro-latin-wght-normal.woff2', '/fonts/reem-kufi-arabic-700-normal.woff2', '/fonts/reem-kufi-latin-700-normal.woff2'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.indexOf('/app/api/') === 0) return;
  if (u.pathname.indexOf('/fonts/') === 0) { e.respondWith(caches.match(e.request).then(function (m) { return m || fetch(e.request).then(function (r) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, cp); }); return r; }); })); return; }
  // الشبكة أولاً حتى تصل التحديثات فوراً، والنسخة المحفوظة عند الانقطاع
  e.respondWith(fetch(e.request).then(function (r) {
    if (r.ok && (SHELL.indexOf(u.pathname) >= 0 || u.pathname === '/app/index.html')) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, cp); }); }
    return r;
  }).catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match('/app/'); }); }));
});
