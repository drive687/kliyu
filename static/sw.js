/* 跨领域 PWA Service Worker
 * /api/* → 不缓存，直接走网络
 * 页面 → 网络优先，失败回退缓存的 index
 * 静态资源 → 缓存优先、后台刷新；其他同源 GET 仍网络优先
 */
const VERSION = "kliyu-v21-domain-catalog-meta";
const SHELL = [
  "/",
  "/index.html",
  "/static/styles.css",
  "/static/square-v3.css",
  "/static/app.js",
  "/static/favicon.svg",
  "/static/icon-192.png",
  "/static/icon-512.png",
  "/static/apple-touch-icon.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return Promise.allSettled(SHELL.map(function (u) {
        return c.add(new Request(u, { cache: "reload" }));
      }));
    }).catch(function () { return null; })
    .then(function () {
      // 首页里的 JS / CSS 带 ?v=，安装时也把当前版本缓存起来，
      // 这样下次从桌面打开就能直接命中缓存。
      return caches.open(VERSION).then(function (c) {
        return fetch("/", { cache: "reload" }).then(function (r) { return r.text(); }).then(function (html) {
          var urls = [];
          var re = /(?:href|src)="(\/static\/[^"]+\?v=[^"]+)"/g;
          var m;
          while ((m = re.exec(html))) {
            if (urls.indexOf(m[1]) === -1) urls.push(m[1]);
          }
          return Promise.allSettled(urls.map(function (u) {
            return c.add(new Request(u, { cache: "reload" }));
          }));
        }).catch(function () {});
      });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== VERSION; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    e.respondWith(
      fetch(req).then(function (r) {
        if (r && r.ok) caches.open(VERSION).then(function (c) { c.put("/index.html", r.clone()); });
        return r;
      }).catch(function () {
        return caches.match("/index.html");
      })
    );
    return;
  }

  if (url.pathname.startsWith("/static/") || url.pathname === "/manifest.webmanifest") {
    // 静态资源的 URL 带版本号（index 里的 ?v=），旧版本已经完成切换时直接走缓存；
    // 同时在后台更新，避免每次从桌面打开都重新下载 165KB JS 和 251KB 二维码。
    var network = fetch(req).then(function (r) {
      if (r && r.ok && r.type === "basic") {
        caches.open(VERSION).then(function (c) { c.put(req, r.clone()); });
      }
      return r;
    });
    e.waitUntil(network.then(function () {}, function () {}));
    e.respondWith(
      caches.match(req).then(function (cached) {
        return cached || network;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (c) {
          return c || Response.error();
        });
      })
    );
    return;
  }

  e.respondWith(
    fetch(req).then(function (r) {
      if (r && r.ok && r.type === "basic") {
        caches.open(VERSION).then(function (c) { c.put(req, r.clone()); });
      }
      return r;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true });
    })
  );
});
