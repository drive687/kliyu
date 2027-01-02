/* 跨领域 PWA Service Worker
 * /api/* → 不缓存，直接走网络
 * 页面 → 缓存优先（立即出壳），后台拉新 index；没有缓存才等网络
 * 静态资源 → 缓存优先，命中即返回；没有才走网络
 * 其他同源 GET → 网络优先
 *
 * 0.12.193：跨发布复用缓存
 * - 静态资源 URL 由服务端按内容哈希生成（app.js 仍用发布版本号），
 *   没改过的文件 URL 不变 → 发布后不用整套重下。
 * - VERSION 改成固定名字，不再每次发布清空整个缓存。
 * - 安装时：已有旧壳 → 只补缓存里没有的（真正改过的）文件；
 *   第一次装 → 只存 index，静态资源等页面 load 后由页面发消息，从 HTTP 缓存搬进来。
 * - 静态资源缓存命中后不再后台重拉（同 URL 同内容）。
 */
const VERSION = "kliyu-shell-hash-v1";
const EXTRA_SHELL = ["/manifest.webmanifest"];

// 从 index HTML 里挑出所有 /static/ 资源（含 ?v=），去重。
function shellAssetUrls(html) {
  var urls = EXTRA_SHELL.slice();
  var re = /(?:href|src)="(\/static\/[^"]+\?v=[^"]+)"/g;
  var m;
  while ((m = re.exec(html))) {
    if (urls.indexOf(m[1]) === -1) urls.push(m[1]);
  }
  return urls;
}

// 把缓存里还没有的 URL 补进来。内容哈希变了才会 miss（= 文件真改过）；
// 没改过的 URL 不变，直接沿用旧缓存。
function cacheMissingAssets(c, html) {
  return Promise.all(shellAssetUrls(html).map(function (u) {
    return c.match(u).then(function (hit) {
      if (hit) return null;
      // 默认 cache 模式：能命中浏览器 HTTP 缓存就不必再走一遍跨境网络。
      return c.add(new Request(u)).catch(function () {});
    });
  }));
}

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return c.match("/index.html").then(function (hadShell) {
        // 只拉一次首页：同一份 HTML 存 / 和 /index.html 两个键；
        // 再按 HTML 里真实的带 ?v= 地址缓存 CSS / JS / 图标。
        return fetch("/", { cache: "reload" }).then(function (r) {
          if (!r || !r.ok) throw new Error("index fetch failed");
          var htmlP = r.clone().text();
          return Promise.all([
            htmlP,
            c.put("/index.html", r.clone()),
            c.put("/", r.clone())
          ]).then(function (out) {
            var html = out[0];
            if (!hadShell) {
              // 头一次装：页面正在/刚把静态资源下完，这里不再重复下一次。
              // 页面 load 以后会发 kliyu-cache-loaded，从 HTTP 缓存里搬进 Cache Storage。
              return null;
            }
            // 升级：只补缓存里没有的 URL（内容哈希变了 = 这个文件真的改过）。
            // 没改过的文件 URL 不变，直接沿用旧缓存，不再整套重下。
            return cacheMissingAssets(c, html);
          });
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

// 第一次安装时页面已经下过这些静态资源（HTTP 缓存里有，immutable）。
// 页面 load 后把用到的 URL 发过来，SW 把它们搬进 Cache Storage，下次打开秒出。
self.addEventListener("message", function (e) {
  var data = e.data || {};
  if (data.type !== "kliyu-cache-loaded" || !data.urls || !data.urls.length) return;
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return Promise.all(data.urls.map(function (raw) {
      try {
        var u = new URL(raw, self.location.origin);
        if (u.origin !== self.location.origin) return null;
        if (u.pathname.indexOf("/static/") !== 0 && u.pathname !== "/manifest.webmanifest") return null;
        return c.match(u.href).then(function (hit) {
          if (hit) return null;
          return c.add(new Request(u.href)).catch(function () {});
        });
      } catch (err) { return null; }
    }));
  }));
});

self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    // 先把缓存的应用壳交出去（毫秒级），网络在后台更新。没有缓存才等网络。
    e.respondWith(
      caches.match("/index.html").then(function (cached) {
        var fresh = fetch(req).then(function (r) {
          if (!r || !r.ok) return r;
          return caches.open(VERSION).then(function (c) {
            return c.put("/index.html", r.clone()).then(function () {
              if (!cached) return null;
              // 0.12.193：还在用旧壳时顺手把新 index 里缺的资源拉好；
              // 用户点「立即刷新」时新的 app.js 已经进缓存，不用当场等跨境下载。
              return r.clone().text().then(function (html) {
                return cacheMissingAssets(c, html);
              }).catch(function () {});
            }).then(function () { return r; });
          }).catch(function () { return r; });
        });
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
    // 静态资源 URL 带内容哈希（app.js 带发布版本号）：同 URL 即同内容。
    // 缓存命中就直接返回，不再每次打开都后台重下一整遍。
    e.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (r) {
          if (r && r.ok && r.type === "basic") {
            var copy = r.clone();
            caches.open(VERSION).then(function (c) { c.put(req, copy); }).catch(function () {});
          }
          return r;
        }).catch(function () {
          return Response.error();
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
