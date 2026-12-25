/* 筋トレトラッカー アプリ版 Service Worker
 * 画面ファイルを端末に保存し、オフラインでも開けるようにする。
 * 通信（Google Apps Script への送信）は扱わない（api.js 側で送信待ちとして保存）。
 */
var PREFIX = 'kt-stable-v'; // 自分のキャッシュの印。同じサイトにほかのアプリや配布版（stable/）もあるため、これで始まるものだけ消す
var VERSION = PREFIX + '107';
var FILES = ['./', './index.html', './analytics.html', './cardio.html', './cardio-lib.js', './body.html', './body-lib.js', './photo.html', './photo-lib.js', './meal.html', './meal-lib.js', './plan.html', './plan-lib.js', './roadmap-lib.js', './plan-page.js', './yk-lib.js', './counsel-lib.js', './ex-search-lib.js', './ffmi-lib.js', './api.js', './coach.js', './advice.js', './guide.js', './manifest.webmanifest', './icon-v2-192.png', './icon-v2-512.png'];

self.addEventListener('install', function (e) {
  // 新しい版を入れるときは、ブラウザのHTTPキャッシュを通さずに取り直す（古いファイルを新しい版として保存しないため。GitHub Pages は10分キャッシュされる）
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// 同じサイトのファイル：保存版を先に返して即表示し、裏で最新版を取りにいく（次回起動から反映）。
// 保存版が無いときだけ通信を待つ。更新を確実に配るため、画面を直したら VERSION を上げること（install時に最新を取り直す）
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req, { cache: 'no-cache' }).then(function (res) {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      });
      if (hit) { var bg = net.catch(function () {}); e.waitUntil(bg); return hit; }
      return net;
    });
  }));
});
