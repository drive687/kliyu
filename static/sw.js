/* 跨领域 PWA Service Worker
 * /api/* → 不缓存，直接走网络
 * 页面 → 网络优先，失败回退缓存的 index
 * 其他同源 GET → 网络优先，成功就写缓存，离线回退缓存
 */
const VERSION = "kliyu-v1";
const SHELL = [
  "/",
  "/index.html",
  "/static/styles.css",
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
