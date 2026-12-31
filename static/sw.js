/* 跨领域 PWA Service Worker
 * /api/* → 不缓存，直接走网络
 * 页面 → 缓存优先（立即出壳），后台拉新 index；没有缓存才等网络
 * 静态资源 → 缓存优先、后台刷新；其他同源 GET 仍网络优先
 * 0.12.68：安装时只拉当前 index 里的带版本资源，不再把无 ?v= 的 CSS/JS 重复下一次；
 *          导航改缓存优先，打开过的用户下次不用先等跨境 TTFB。
 */
const VERSION = "kliyu-v106-moment-reactions-avatars";
const EXTRA_SHELL = ["/manifest.webmanifest"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      // 只拉一次首页：同一份 HTML 存 / 和 /index.html 两个键；
      // 再按 HTML 里真实的带 ?v= 地址缓存 CSS / JS / 图标，避免无 ?v= 的重复下载。
      return fetch("/", { cache: "reload" }).then(function (r) {
        if (!r || !r.ok) throw new Error("index fetch failed");
        var htmlCopy = r.clone();
        var htmlP = htmlCopy.text();
        return Promise.all([
          htmlP,
          c.put("/index.html", r.clone()),
          c.put("/", r)
        ]).then(function (out) {
          var html = out[0];
          var urls = EXTRA_SHELL.slice();
          var re = /(?:href|src)="(\/static\/[^"]+)"/g;
          var m;
          while ((m = re.exec(html))) {
            if (urls.indexOf(m[1]) === -1) urls.push(m[1]);
          }
          return Promise.allSettled(urls.map(function (u) {
            return c.add(new Request(u, { cache: "reload" }));
          }));
        });
      });
    }).catch(function () { return null; })
    .then(function () { return self.skipWaiting(); })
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
    // 先把缓存的应用壳交出去（毫秒级），网络在后台更新。没有缓存才等网络。
    var fresh = fetch(req).then(function (r) {
      if (!r || !r.ok) return r;
      return caches.open(VERSION).then(function (c) {
        return c.put("/index.html", r.clone());
      }).catch(function () {}).then(function () { return r; });
    });
    e.respondWith(
      caches.match("/index.html").then(function (cached) {
        if (cached) {
          e.waitUntil(fresh.then(function () {}, function () {}));
          return cached;
        }
        return fresh.catch(function () {
          return caches.match("/index.html").then(function (c) { return c || Response.error(); });
        });
      })
    );
    return;
  }

  if (url.pathname.startsWith("/static/") || url.pathname === "/manifest.webmanifest") {
    // 静态资源的 URL 带版本号（index 里的 ?v=），旧版本已经完成切换时直接走缓存；
    // 同时在后台更新，避免每次从桌面打开都重新下载 165KB JS 和 251KB 二维码。
    var network = fetch(req).then(function (r) {
      if (r && r.ok && r.type === "basic") {
        return caches.open(VERSION).then(function (c) {
          return c.put(req, r.clone());
        }).catch(function () {}).then(function () { return r; });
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

self.addEventListener("push", function (e) {
  if (!e.data) return;
  var data = {};
  try {
    data = e.data.json();
  } catch (err) {
    data = { title: "新消息", body: e.data.text() || "发来一条新消息" };
  }
  var title = data.title || "新消息";
  var opts = {
    body: data.body || "发来一条新消息",
    icon: data.icon || "/static/icon-192.png",
    badge: data.badge || "/static/icon-48.png",
    tag: data.tag || "kliyu-proactive",
    renotify: true,
    data: { url: data.url || "/" }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var targetUrl = (e.notification && e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var client = list[i];
        if (client.url && client.url.indexOf(self.location.origin) === 0 && "focus" in client) {
          try { client.navigate(targetUrl); } catch (err) {}
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
