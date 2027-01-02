/* 跨领域 · 第一步原型
   一路到底的原生 JS，没有构建步骤、没有外部依赖。 */
(function () {
  "use strict";

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var app = $("#app");
  var gate = $("#gate");
  var toastEl = $("#toast");
  var toastTimer = 0;
  var AGE_KEY = "ky_age_18_v1";
  var MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
  var MAX_SOURCE_CHARS = 2097152;
  var booted = false;
  var TOP_NOTICE_KEY = "ky_top_notice_dismissed";
  var TOP_NOTICE_ID = "2026-12-25-adult-only";
  var TOP_NOTICE_TEXT = "本站仅限成年人参与。所有角色均须明确设定为已满 18 周岁的成年人。禁止涉及未成年人的恋爱、性暗示、亲密行为或其他成人化内容；不得将未成年人设为恋爱或亲密关系对象。一经发现直接封号，概不退款，解释权归制作组所有。";
  var THEME_KEY = "ky_theme";
  var ANNOUNCEMENT_SEEN_KEY = "ky_announcement_seen_v1";
  var ACTIVITY_NOTICE_ID = "2027-01-02-mojo-image-models-6";
  var UPDATE_NOTICE_ID = "2027-01-02-model-intros-badges";
  var UPDATE_NOTICE_TEXT = [
    "本次更新：① 42 个对话模型和 6 个图片模型的中文介绍全部换新，更像朋友介绍一样告诉你它是什么、适合聊什么。",
    "② 模型列表整理：3 个非聊天向模型已移除，徽章只留 4 个「主推」：千问 3.8 Flash、GLM 5.3 Flash 无审查版、DeepSeek V4.1 Flash 破甲版、Gemini 3.8 Flash（按次）；另有「默认」GPT-6.2 Sol 和「按次」Gemini 4 Argon。",
    "③ 已修复并恢复 Gemini 4 Argon、Claude Sonnet 5，Grok 4.6 / 4.7、Kimi K3.1 Pro 也恢复可选。",
    "④ 图片模型当前 6 个：Seedream 5.5 暂时下架，其余在「生成插画」里可选，价格按所选档位实时显示，默认 GPT Image 2.6 · 1K。",
    "⑤ 每个模型仍带「¥10 约算」并随上游成本自动跟价；默认聊天模型仍是 GPT-6.2 Sol，原有角色、聊天记录和余额不变。"
  ].join("\n");
  var ANNOUNCEMENT_IDS = [ACTIVITY_NOTICE_ID, UPDATE_NOTICE_ID];

  var state = {
    personas: [],
    personasLoaded: false,
    rosterTab: "companion",
    rosterCollapsed: {},
    rosterQuery: "",
    newSource: "",
    newDraft: null,
    newFilled: [],
    newMeta: null,
    newModel: "",
    models: null,
    modelsPromise: null,
    chat: null,
    chatCache: {},
    chatCacheGen: {},
    chatPrefetching: {},
    chatCacheEpoch: 0,
    chatSending: {},
    chatDataGen: {},
    chatWarmTimer: 0,
    chatWarmRunning: false,
    chatWarmAbort: null,
    chatWarmSeq: 0,
    user: null,
    verifyMailSent: null,
    signupBonus: null,
    installPrompt: null,
    adminOrdersOpen: false,
    worlds: [],
    worldsLoaded: false,
    keepMultiTabOnce: false,
    renderSeq: 0
  };

  var loadedAppVersion = (function () {
    var tag = document.querySelector('script[src*="/static/app.js"]');
    var src = tag ? (tag.getAttribute("src") || "") : "";
    var m = /[?&]v=([^&#]+)/.exec(src);
    return m ? decodeURIComponent(m[1]).split("-")[0] : "";
  })();

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function showToast(message, ms) {
    toastEl.textContent = String(message || "");
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, ms || 3200);
  }

  var confirmDialogResolve = null;

  function confirmDialog(message) {
    var dialog = document.getElementById("confirm-dialog");
    if (!dialog) {
      try { return Promise.resolve(window.confirm(message)); }
      catch (e) { return Promise.resolve(false); }
    }
    if (dialog.open || confirmDialogResolve) return Promise.resolve(false);
    var copy = document.getElementById("confirm-message");
    if (copy) copy.textContent = String(message || "");
    return new Promise(function (resolve) {
      confirmDialogResolve = resolve;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else { confirmDialogResolve = null; resolve(window.confirm(message)); }
    });
  }

  function finishConfirmDialog(ok) {
    if (!confirmDialogResolve) return;
    var resolve = confirmDialogResolve;
    confirmDialogResolve = null;
    var dialog = document.getElementById("confirm-dialog");
    if (dialog && dialog.open) dialog.close();
    resolve(!!ok);
  }

  function noticeDialog(message, title) {
    var dialog = document.getElementById("notice-dialog");
    if (!dialog) {
      try { window.alert(String(message || "")); } catch (e) {}
      return;
    }
    var titleEl = document.getElementById("notice-title");
    var msgEl = document.getElementById("notice-message");
    if (titleEl) titleEl.textContent = title || "提示";
    if (msgEl) msgEl.textContent = String(message || "");
    var ok = document.getElementById("notice-ok");
    if (ok) ok.onclick = function () { dialog.close(); };
    dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
  }

  function rechargeNoticeFor(time) {
    var t = String(time || "").trim() || "10:30";
    return "网站暂时为人工审核，想充值的小伙伴请在" + t + "后充值，给老师们添麻烦了，望谅解。";
  }

  function money(cents) {
    return "¥" + (Number(cents || 0) / 100).toFixed(2);
  }

  function giftExpiryNoteHTML(u) {
    if (!u) return "";
    var out = "";
    if (Number(u.gift_expired_cents) > 0) {
      out += '<p class="muted small"><b>余额已过期</b>：赠送 ' +
        esc(money(u.gift_expired_cents)) + " 已过期并收回（" +
        esc(timeText(u.gift_expired_at)) + "）。</p>";
    }
    if (Number(u.parse_free_expired_at) > 0) {
      out += '<p class="muted small">新用户福利 · 整理人设免单已过期。</p>';
    }
    return out;
  }

  function isPerCallPrice(p) {
    return !!(p && p.mode === "per_call");
  }

  function roundHintsForPrice(p) {
    if (isPerCallPrice(p)) {
      // 0.12.107：按次模型——标准价 vs 刚过 100K 阈值的长上下文价。
      var stdCost = Math.max(1, Number(p.per_call || 0));
      var longCallCost = Math.max(1, Number(p.per_call_long || 0));
      return { short: Math.floor(1000 / stdCost), long: Math.floor(1000 / longCallCost), perCall: true };
    }
    var pin = Number((p && p.in) || 0);
    var pout = Number((p && p.out) || 0);
    var shortCost = Math.max(1, Math.ceil((5000 * pin + 150 * pout) / 1000000));
    var longCost = Math.max(1, Math.ceil((12000 * pin + 500 * pout) / 1000000));
    return { short: Math.floor(1000 / shortCost), long: Math.floor(1000 / longCost) };
  }

  function priceChangeText(change) {
    var from = (change && change.from) || {};
    var to = (change && change.to) || {};
    if (change && change.direction === "billing") {
      if (change.mode_to === "per_call") {
        return "较 " + ((change && change.since) || "上次") + "：原按 token 输入 " +
          money(from.in) + " / 输出 " + money(from.out) + "（每百万 token）→ 现按次 " +
          money(to.per_call) + "/次，输入超 100K " + money(to.per_call_long) + "/次";
      }
      return "较 " + ((change && change.since) || "上次") + "：计费方式有调整";
    }
    if (from.per_call != null || to.per_call != null) {
      return "较 " + ((change && change.since) || "上次") + "：按次 标准 " +
        money(from.per_call) + " → " + money(to.per_call) + " / 长上下文 " +
        money(from.per_call_long) + " → " + money(to.per_call_long) + "（每次）";
    }
    return "较 " + ((change && change.since) || "上次") + "：输入 " +
      money(from.in) + " → " + money(to.in) + " / 输出 " +
      money(from.out) + " → " + money(to.out) + "（每百万 token）";
  }

  function priceChangeTagHTML(change) {
    if (!change) return "";
    if (change.direction === "billing") {
      return '<span class="price-change mixed" title="' + esc(priceChangeText(change)) + '">按次计费</span>';
    }
    var dir = change.direction === "down" ? "down" : (change.direction === "mixed" ? "mixed" : "up");
    var label = dir === "down" ? "降价" : (dir === "mixed" ? "有涨有降" : "涨价");
    return '<span class="price-change ' + dir + '" title="' + esc(priceChangeText(change)) + '">' +
      label + "</span>";
  }

  function takeBootPrefetch(path) {
    // index.html 在解析时已经发出的 GET（见 window.__kliyuBootPrefetch）。
    // 只用一次；登录态变了 / 放太久就不用了，回退到正常 fetch。
    var bucket = window.__kliyuBootPrefetch;
    if (!bucket || !Object.prototype.hasOwnProperty.call(bucket, path)) return null;
    var item = bucket[path];
    delete bucket[path];
    if (!item || !item.p || Date.now() - item.at > 30000) return null;
    return item.p;
  }

  // ---------------------------------------------------------------------
  // 0.12.194 · 首屏快照秒开（stale-while-revalidate）
  // 只对只读 GET 的 JSON 做 localStorage 快照。每次打开页面，同一条路径的
  // 第一次请求先用快照立即返回，同时后台拉实时数据、回来后悄悄更新界面。
  // 每条路径每次页面加载只用一次快照：后面的刷新/轮询照常走网络，不会卡旧值。
  // ---------------------------------------------------------------------
  var SNAP_PREFIX = "ky_snap_v1:";
  var SNAP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  var SNAP_MAX_CHARS = 400000;
  var snapshotUsed = {};
  var snapshotRevalidating = {};
  // 本页一旦发生写操作（发消息、改设置……），后面的 GET 就不再拿快照当先手，照常走网络。
  var snapshotLocked = false;
  var SNAPSHOT_PATH_RES = [
    /^\/api\/me$/,
    /^\/api\/me\/ui-prefs$/,
    /^\/api\/models$/,
    /^\/api\/pricing$/,
    /^\/api\/image-models$/,
    /^\/api\/personas$/,
    /^\/api\/worlds$/,
    /^\/api\/favorites$/,
    /^\/api\/worlds\/\d+(?:\?.*)?$/,
    /^\/api\/moments(?:\?.*)?$/,
    /^\/api\/personas\/\d+(?:\?.*)?$/,
    /^\/api\/personas\/\d+\/(?:phone(?:\/[^?]*)?|proactive|moments)(?:\?.*)?$/
  ];

  function snapshotAllowed(path) {
    if (typeof path !== "string") return false;
    for (var i = 0; i < SNAPSHOT_PATH_RES.length; i++) {
      if (SNAPSHOT_PATH_RES[i].test(path)) return true;
    }
    return false;
  }

  function snapshotLoad(path) {
    if (!snapshotAllowed(path)) return null;
    try {
      var raw = localStorage.getItem(SNAP_PREFIX + path);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj.t !== "number" || Date.now() - obj.t > SNAP_MAX_AGE_MS) return null;
      if (Date.now() - obj.t < -3600000) return null; // 时钟异常就当没有
      return obj;
    } catch (e) { return null; }
  }

  function snapshotSave(path, data) {
    if (!snapshotAllowed(path) || data === undefined) return;
    try {
      var text = JSON.stringify({ t: Date.now(), d: data });
      if (text.length > SNAP_MAX_CHARS) { localStorage.removeItem(SNAP_PREFIX + path); return; }
      localStorage.setItem(SNAP_PREFIX + path, text);
      snapshotPrune();
    } catch (e) {
      try { snapshotClearAll(); } catch (e2) {}
    }
  }

  // 快照总量太大时（localStorage 才 5MB），按时间丢掉最旧的，留出空间。
  function snapshotPrune() {
    try {
      var keys = [];
      var total = 0;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(SNAP_PREFIX) !== 0) continue;
        total += k.length + (localStorage.getItem(k) || "").length;
        keys.push(k);
      }
      if (total <= 2500000) return;
      keys.sort(function (a, b) {
        var ta = 0, tb = 0;
        try { ta = JSON.parse(localStorage.getItem(a) || "{}").t || 0; } catch (e) {}
        try { tb = JSON.parse(localStorage.getItem(b) || "{}").t || 0; } catch (e) {}
        return ta - tb;
      });
      for (var j = 0; j < keys.length && total > 1500000; j++) {
        total -= keys[j].length + (localStorage.getItem(keys[j]) || "").length;
        localStorage.removeItem(keys[j]);
      }
    } catch (e) {}
  }

  function snapshotClearAll() {
    try {
      var dead = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(SNAP_PREFIX) === 0) dead.push(k);
      }
      for (var j = 0; j < dead.length; j++) localStorage.removeItem(dead[j]);
    } catch (e) {}
    snapshotUsed = {};
    snapshotRevalidating = {};
  }

  // 用快照渲染后，后台拉同一路径的实时数据；回来更新快照并悄悄重绘。
  function snapshotRevalidate(path, prefetched) {
    if (snapshotRevalidating[path]) return snapshotRevalidating[path];
    var p = prefetched || fetch(path, { credentials: "same-origin" });
    var req = p.then(function (res) {
      if (!res) throw new Error("no response");
      if (res.status === 401 || res.status === 403) {
        snapshotClearAll(); // 登录失效（快照还在、会话已过期）
        throw new Error("unauthorized");
      }
      if (!res.ok) throw new Error("http " + res.status);
      return res.text();
    }).then(function (text) {
      var data = text ? JSON.parse(text) : null;
      snapshotSave(path, data);
      snapshotFreshApply(path, data);
      return data;
    }).catch(function () {}).then(function () {
      delete snapshotRevalidating[path];
    });
    snapshotRevalidating[path] = req;
    return req;
  }

  function snapshotRefreshBalanceTexts() {
    if (!state.user) return;
    var amount = money(state.user.balance_cents);
    try {
      var top = document.querySelectorAll(".top-balance");
      for (var i = 0; i < top.length; i++) top[i].textContent = "钱包 " + amount;
      var side = document.querySelectorAll(".sq-user-link small");
      for (var j = 0; j < side.length; j++) side[j].textContent = "钱包 " + amount;
      var mob = document.querySelectorAll(".qqm-balance-val");
      for (var k = 0; k < mob.length; k++) mob[k].textContent = amount;
      var wb = document.getElementById("wallet-balance");
      if (wb) wb.textContent = amount;
    } catch (e) {}
  }

  // 快照数据回来了 → 把当前屏幕能安全更新的地方悄悄更新（不重进页面、不动输入框）
  function snapshotFreshApply(path, data) {
    if (!data) return;
    if (path === "/api/me") {
      if (!data.user) {
        snapshotClearAll();
        state.user = null;
        state.personasLoaded = false;
        route();
        return;
      }
      state.user = data.user;
      if (data.signup_bonus) state.signupBonus = data.signup_bonus;
      snapshotRefreshBalanceTexts();
      return;
    }
    if (path === "/api/personas") {
      if (!Array.isArray(data.items)) return;
      state.personas = data.items;
      state.personasLoaded = true;
      if (document.getElementById("roster-area")) renderRosterArea();
      if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
        if (document.getElementById("qqm-msg-list")) window.KYQQMobile.renderMessages(app);
        else if (document.getElementById("qqm-contact-list")) window.KYQQMobile.renderContacts(app);
      }
      return;
    }
    if (path === "/api/worlds") {
      if (!Array.isArray(data.items)) return;
      state.worlds = data.items;
      state.worldsLoaded = true;
      if (document.getElementById("roster-area")) renderRosterArea();
      if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
        if (document.getElementById("qqm-msg-list")) window.KYQQMobile.renderMessages(app);
        else if (document.getElementById("qqm-contact-list")) window.KYQQMobile.renderContacts(app);
      }
      return;
    }
    var cm = /^\/api\/personas\/(\d+)\?/.exec(path);
    if (cm && /(?:message_limit|omit_source)=/.test(path)) {
      var pid = Number(cm[1]);
      var chat = state.chat;
      if (!chat || Number(chat.personaId) !== pid) return;
      if (chat.streaming || state.chatSending[String(pid)]) return; // 正在发/收，别覆盖
      if (!Array.isArray(data.messages)) return;
      if (data.persona) chat.persona = data.persona;
      applyChatSnapshot(chat, {
        messages: data.messages,
        message_total: data.message_total,
        has_more_messages: data.has_more_messages,
        chat_busy: data.chat_busy
      });
      try { rememberActiveChat(); } catch (e) {}
      return;
    }
  }

  function api(path, options) {
    var opts = Object.assign({}, options || {});
    // 0.12.131：世界模块调用 api(path, {body: 对象})（0.12.126 起这样写，见 world.js 的
    // persistWorld / worlds/parse / worlds/<id>/chat / generate-scenes）。
    // fetch 不认普通对象，会把它 String() 成 "[object Object]" → 服务端 read_json 直接
    // 400「请求格式不对。」（玩家在「进入 1vN 聊天舞台 →」时撞到）。这里统一把
    // 非字符串 body（FormData / Blob / URLSearchParams / ArrayBuffer 除外）序列化成 JSON。
    var rawBody = opts.body;
    if (rawBody && typeof rawBody !== "string") {
      var isFormLike = (typeof FormData !== "undefined" && rawBody instanceof FormData) ||
        (typeof Blob !== "undefined" && rawBody instanceof Blob) ||
        (typeof URLSearchParams !== "undefined" && rawBody instanceof URLSearchParams) ||
        (typeof ArrayBuffer !== "undefined" && (rawBody instanceof ArrayBuffer || ArrayBuffer.isView(rawBody)));
      if (!isFormLike) {
        try { opts.body = JSON.stringify(rawBody); } catch (e) {}
      }
    }
    if (opts.body && !opts.headers) {
      opts.headers = { "Content-Type": "application/json" };
    }
    var usePrefetch = (!opts.method || opts.method === "GET") && !opts.body && !opts.headers &&
      !opts.signal && !opts.priority;
    // 0.12.194：只读 GET 第一次先用快照秒开；后台再拉真数据（预取还在就直接用它）。
    if (usePrefetch && !snapshotLocked && !snapshotUsed[path]) {
      var snap = snapshotLoad(path);
      if (snap) {
        snapshotUsed[path] = true;
        snapshotRevalidate(path, takeBootPrefetch(path));
        return Promise.resolve(snap.d);
      }
    }
    var pending = usePrefetch ? takeBootPrefetch(path) : null;
    var request = pending ? pending.then(function (res) {
      // 预取可能发生在登录之前（401/403），这种不能复用，重新发正常请求。
      if (res && res.ok) return res;
      return fetch(path, opts);
    }) : fetch(path, opts);
    return request.then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
        if (!res.ok) {
          var message = (data && data.error) || ("请求失败（" + res.status + "）");
          var err = new Error(message);
          err.status = res.status;
          err.code = (data && data.code) || "";
          err.data = data || null;
          throw err;
        }
        if (usePrefetch && snapshotAllowed(path)) {
          snapshotUsed[path] = true;
          snapshotSave(path, data);
        }
        if (String(opts.method || "GET").toUpperCase() !== "GET") snapshotLocked = true;
        return data;
      });
    }).catch(function (err) {
      // Safari/手机 WebView 对断线的 fetch 只给 "Load failed" / "Network request failed"；换成能看懂的话。
      if (err && !err.status && /Load failed|Failed to fetch|NetworkError|network error|Network request failed/i.test(String(err.message || ""))) {
        var e = new Error("网络断了，请检查网络后再点一次（刚填的内容还在）。");
        e.status = 0;
        throw e;
      }
      throw err;
    });
  }

  function typeLabel(type) {
    return type === "story" ? "剧情型" : "陪伴型";
  }

  var TYPE_DESC = {
    story: "你的眼神胜过千言万语。",
    companion: "美好与梦交织，于是我们产生联结。"
  };

  function typeDesc(type) {
    return TYPE_DESC[type === "story" ? "story" : "companion"];
  }

  function prettyModel(id) {
    var s = String(id || "");
    if (/claude/i.test(s)) return "Claude";
    if (/^(gemini|gemma)/i.test(s)) return /^gemma/i.test(s) ? "Gemma" : "Gemini";
    if (/deepseek/i.test(s)) return "DeepSeek";
    if (/gpt/i.test(s)) return "GPT";
    if (/grok/i.test(s)) return "Grok";
    if (/kimi/i.test(s)) return "Kimi";
    if (/doubao/i.test(s)) return "豆包";
    if (/minimax/i.test(s)) return "MiniMax";
    if (/glm/i.test(s)) return "GLM";
    return s;
  }

  function loadModels() {
    if (state.models && state.models.items && state.models.items.length) {
      return Promise.resolve(state.models);
    }
    if (state.modelsPromise) return state.modelsPromise;
    state.modelsPromise = api("/api/models").then(function (d) {
      state.models = d || { items: [], default: "" };
      state.modelsPromise = null;
      return state.models;
    }).catch(function (err) {
      state.modelsPromise = null;
      throw err;
    });
    return state.modelsPromise;
  }

  function modelInfo(id) {
    var items = (state.models && state.models.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id) return items[i];
    }
    return null;
  }

  function modelDisplayName(id) {
    var m = modelInfo(id);
    if (m && m.name) return m.name;
    return id || "模型";
  }

  function toneClass(name) {
    var s = String(name || "");
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "tone-" + (h % 4);
  }

  function firstChar(name) {
    var chars = Array.from(String(name || "").trim());
    return chars.length ? chars[0] : "?";
  }

  function safeImageURL(value) {
    var s = String(value || "");
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/.test(s)) return s;
    if (/^\/(?:api\/me\/avatar|api\/personas\/\d+\/(?:avatar|background))\?v=[0-9a-f]{12}$/.test(s)) return s;
    return "";
  }

  function avatarHTML(name, image, extraClass) {
    var safe = safeImageURL(image);
    if (!safe) {
      var tone = toneClass(name);
      return '<span class="avatar avatar-default ' + tone + (extraClass ? " " + extraClass : "") +
        '" aria-hidden="true"><span class="avatar-letter">' +
        esc(firstChar(name) || "?") + "</span></span>";
    }
    return '<span class="avatar has-img' + (extraClass ? " " + extraClass : "") +
      '" aria-hidden="true"><img src="' + esc(safe) + '" alt=""></span>';
  }

  function avatarEl(name, image, extraClass) {
    var safe = safeImageURL(image);
    if (!safe) {
      var holder = document.createElement("span");
      holder.innerHTML = avatarHTML(name, "", extraClass);
      return holder.firstElementChild;
    }
    var span = document.createElement("span");
    span.className = "avatar has-img" + (extraClass ? " " + extraClass : "");
    span.setAttribute("aria-hidden", "true");
    var img = document.createElement("img");
    img.src = safe;
    img.alt = "";
    span.appendChild(img);
    return span;
  }

  var CHAT_THEMES = {
    sage: { label: "雾绿", meBg: "#e5ece6", meDeep: "#dbe6dd", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" },
    clay: { label: "浅砂", meBg: "#f1e9e0", meDeep: "#e8ded3", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" },
    rose: { label: "灰粉", meBg: "#f1e6e9", meDeep: "#eadadd", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" },
    ocean: { label: "雾蓝", meBg: "#e4edf3", meDeep: "#d8e4ed", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" },
    plum: { label: "灰紫", meBg: "#ebe7f0", meDeep: "#e1dbe9", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" },
    amber: { label: "浅杏", meBg: "#f1eadc", meDeep: "#e8dfce", meInk: "#283137", aiBg: "#ffffff", aiInk: "#283137" }
  };
  var CHAT_THEME_ORDER = ["sage", "clay", "rose", "ocean", "plum", "amber"];
  var CHAT_THEMES_DARK = {
    sage: { meBg: "#2c3a32", meDeep: "#24322b", meInk: "#e3efe7", aiBg: "#202622", aiInk: "#ececec" },
    clay: { meBg: "#3a2e24", meDeep: "#30261d", meInk: "#f1e3d1", aiBg: "#24221f", aiInk: "#ececec" },
    rose: { meBg: "#3a2a2e", meDeep: "#302326", meInk: "#f2e0e4", aiBg: "#232022", aiInk: "#ececec" },
    ocean: { meBg: "#26333c", meDeep: "#1f2b33", meInk: "#deecf5", aiBg: "#202426", aiInk: "#ececec" },
    plum: { meBg: "#312a3a", meDeep: "#29232f", meInk: "#ece1f5", aiBg: "#232124", aiInk: "#ececec" },
    amber: { meBg: "#3a3122", meDeep: "#30281c", meInk: "#f4e8cf", aiBg: "#24221d", aiInk: "#ececec" }
  };

  function autoThemeKey(persona) {
    return "ocean";
  }

  function chatThemeKey(persona) {
    var t = (persona && persona.appearance && persona.appearance.theme) || "";
    if (t && t !== "auto" && CHAT_THEMES[t]) return t;
    return autoThemeKey(persona);
  }

  function cnNumber(s) {
    var digits = { "零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
    var units = { "十": 10, "百": 100, "千": 1000 };
    var clean = String(s || "").replace(/[^\d零〇一二两三四五六七八九十百千]/g, "");
    if (!clean) return null;
    if (/^\d+$/.test(clean)) return Number(clean);
    var total = 0, current = 0;
    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      if (Object.prototype.hasOwnProperty.call(digits, ch)) current = digits[ch];
      else if (Object.prototype.hasOwnProperty.call(units, ch)) {
        if (current === 0) current = 1;
        total += current * units[ch];
        current = 0;
      }
    }
    return total + current || null;
  }

  function ageIsAdult(age) {
    var s = String(age || "");
    var m = s.match(/\d{1,4}/);
    var n = m ? Number(m[0]) : cnNumber(s);
    return n !== null && n >= 18;
  }

  var BRAND_SVG =
    '<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">' +
      '<rect class="mark-ink" x="4.5" y="5" width="23" height="23" rx="1"/>' +
      '<rect class="mark-accent" x="12.5" y="12" width="23" height="23" rx="1"/>' +
      '<path class="mark-overlap" d="M12.5 12h15v16h-15z"/>' +
    "</svg>";

  var SQ_ICONS = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="m15 5-7 7 7 7"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    book: '<path d="M12 5.5C9.7 4 6.7 3.7 3.5 4.5v14c3.2-.8 6.2-.5 8.5 1 2.3-1.5 5.3-1.8 8.5-1v-14c-3.2-.8-6.2-.5-8.5 1Zm0 0v14"/>',
    image: '<rect x="3.5" y="3.5" width="17" height="16" rx="1.5"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m20 16-5-5L4 20"/>',
    card: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><circle cx="12" cy="9" r="2.5"/><path d="M7.5 18c1.2-2.5 7.8-2.5 9 0"/>',
    upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 20h16"/>',
    text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
    chat: '<path d="M4 4.5h16v13H9l-5 3v-16Z"/><path d="M8 9h8m-8 4h5"/>',
    compose: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    person: '<circle cx="12" cy="7.5" r="3.8"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12c0-.4 0-.8-.1-1.2l2-1.5-2-3.4-2.4 1c-.6-.5-1.3-.9-2-1.2L14 3h-4l-.5 2.7c-.7.3-1.4.7-2 1.2l-2.4-1-2 3.4 2 1.5c-.1.4-.1.8-.1 1.2s0 .8.1 1.2l-2 1.5 2 3.4 2.4-1c.6.5 1.3.9 2 1.2L10 21h4l.5-2.7c.7-.3 1.4-.7 2-1.2l2.4 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z"/>',
    translate: '<path d="M3.5 19 7.5 7.5 11.5 19M4.8 15.3h5.4M13.5 7h6M16.5 5v3M13.5 10c1.2 4 3.4 6.3 6 8M19.5 10c-1.2 4-3.5 6.3-6 8"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.2h3"/>'
  };

  function sqIcon(name, cls) {
    return '<svg class="sq-icon' + (cls ? " " + esc(cls) : "") +
      '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      (SQ_ICONS[name] || "") + "</svg>";
  }

  function brandHTML() {
    return '<a class="brand" href="#/" aria-label="跨领域 首页">' + BRAND_SVG + "<span>跨领域</span></a>";
  }

  function currentTheme() {
    return document.documentElement.classList.contains("ky-dark") ? "dark" : "light";
  }

  function applyTheme(theme, persist) {
    var dark = theme === "dark";
    document.documentElement.classList.toggle("ky-dark", dark);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#191919" : "#f8f9f6");
    if (persist) {
      try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch (e) {}
    }
    var toggles = document.querySelectorAll("[data-theme-toggle]");
    for (var i = 0; i < toggles.length; i++) {
      toggles[i].setAttribute("aria-pressed", dark ? "true" : "false");
    }
    var box = document.getElementById("pref-dark-theme");
    if (box) box.checked = dark;
    var topBtns = document.querySelectorAll(".top-theme-btn");
    for (var b = 0; b < topBtns.length; b++) topBtns[b].textContent = dark ? "☀ 日间" : "☾ 夜间";
    // 聊天气泡颜色是 JS 写进 page 的内联变量，切主题后要重新涂一次。
    if (state.chat && document.querySelector(".chat-page")) applyChatAppearance();
  }

  function wireThemeToggle() {
    document.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-theme-toggle]") : null;
      if (!btn) return;
      ev.preventDefault();
      var dark = currentTheme() !== "dark";
      applyTheme(dark ? "dark" : "light", true);
      showToast(dark ? "已切到夜间主题。" : "已切回日间主题。");
    });
  }

  function topbarHTML() {
    var right = "";
    if (state.user) {
      right =
        '<button type="button" class="top-theme-btn" data-theme-toggle aria-label="切换夜间主题" title="切换夜间主题">' +
          (currentTheme() === "dark" ? "☀ 日间" : "☾ 夜间") + "</button>" +
        '<a class="top-balance" href="#/recharge" aria-label="钱包与充值">钱包 ' +
          esc(money(state.user.balance_cents)) + "</a>" +
        (state.user.is_admin ? '<a class="top-link" href="#/admin">审核</a>' : "") +
        '<a class="top-link" href="#/me">我的</a>';
    } else {
      right = '<a class="top-link" href="#/login">登录 / 注册</a>';
    }
    return '<header class="topbar">' + brandHTML() +
      '<div class="top-right">' + right +
        '<span class="adult" title="仅限 18 岁及以上">18+</span></div>' +
    "</header>";
  }

  function announcementUnread(id) {
    try {
      var seen = String(localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) || "").split(",");
      return seen.indexOf(id) < 0;
    } catch (e) {
      return true;
    }
  }

  function anyAnnouncementUnread() {
    return ANNOUNCEMENT_IDS.some(announcementUnread);
  }

  function announcementDotHTML(id) {
    return announcementUnread(id)
      ? '<span class="notice-new-dot" data-announcement-dot="' + esc(id) + '" role="status" aria-label="有新公告"></span>'
      : "";
  }

  function syncSummaryNoticeState() {
    var unread = anyAnnouncementUnread();
    var boxes = document.querySelectorAll(".sq-notices-top");
    for (var k = 0; k < boxes.length; k++) {
      if (unread) boxes[k].setAttribute("data-unread", "1");
      else boxes[k].removeAttribute("data-unread");
    }
    var summaryDots = document.querySelectorAll('[data-announcement-dot="summary"]');
    for (var j = 0; j < summaryDots.length; j++) {
      if (!unread && summaryDots[j].parentNode) summaryDots[j].parentNode.removeChild(summaryDots[j]);
    }
  }

  function markAnnouncementRead(id) {
    if (ANNOUNCEMENT_IDS.indexOf(id) < 0) return;
    try {
      var raw = String(localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) || "");
      var seen = raw.split(",").filter(function (x) { return x; });
      if (seen.indexOf(id) < 0) seen.push(id);
      localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, seen.join(","));
    } catch (e) {}
    var dots = document.querySelectorAll('[data-announcement-dot="' + id + '"]');
    for (var i = 0; i < dots.length; i++) {
      if (dots[i].parentNode) dots[i].parentNode.removeChild(dots[i]);
    }
    var btns = document.querySelectorAll('[data-announcement-read="' + id + '"]');
    for (var j = 0; j < btns.length; j++) {
      if (btns[j].parentNode) btns[j].parentNode.removeChild(btns[j]);
    }
    syncSummaryNoticeState();
  }

  function markAllAnnouncementsRead() {
    try {
      var raw = String(localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) || "");
      var seen = raw.split(",").filter(function (x) { return x; });
      for (var i = 0; i < ANNOUNCEMENT_IDS.length; i++) {
        if (seen.indexOf(ANNOUNCEMENT_IDS[i]) < 0) seen.push(ANNOUNCEMENT_IDS[i]);
      }
      localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, seen.join(","));
    } catch (e) {}
    var dots = document.querySelectorAll("[data-announcement-dot]");
    for (var k = 0; k < dots.length; k++) {
      if (dots[k].parentNode) dots[k].parentNode.removeChild(dots[k]);
    }
    var btns = document.querySelectorAll("[data-announcement-read]");
    for (var j = 0; j < btns.length; j++) {
      if (btns[j].parentNode) btns[j].parentNode.removeChild(btns[j]);
    }
    var boxes = document.querySelectorAll(".sq-notices-top[data-unread]");
    for (var b = 0; b < boxes.length; b++) boxes[b].removeAttribute("data-unread");
  }

  function wireActivityNoticeRead() {
    document.addEventListener("click", function (ev) {
      var el = ev.target && ev.target.closest ? ev.target : null;
      if (!el) return;
      var readBtn = el.closest("[data-announcement-read]");
      if (readBtn) {
        ev.preventDefault();
        markAnnouncementRead(readBtn.getAttribute("data-announcement-read") || "");
        showToast("已取消公告提醒。");
        return;
      }
      var summary = el.closest(".sq-notices-top > summary");
      if (summary) {
        window.setTimeout(function () {
          var box = summary.parentElement;
          if (box && box.open && anyAnnouncementUnread()) markAllAnnouncementsRead();
        }, 0);
      }
    });
  }

  function announcementHTML() {
    var activityUnread = announcementUnread(ACTIVITY_NOTICE_ID);
    var updateUnread = announcementUnread(UPDATE_NOTICE_ID);
    return '<section class="site-notice pinned-notice" role="note" aria-label="置顶公告">' +
        '<span class="notice-tag">置顶公告</span>' +
        '<p>' + esc(TOP_NOTICE_TEXT) + '</p>' +
      '</section>' +
    '<section class="site-notice" role="note" aria-label="公告">' +
      '<span class="notice-tag">公告</span>' +
      "<p>欢迎来到跨领域，带ta来到你的身边。制作不易，多多包涵。如有问题可加" +
        '<button type="button" class="notice-link" data-contact-open aria-haspopup="dialog">QQ群 467086608</button>' +
        "联系我，只要不找茬都会尽量做好。</p>" +
    "</section>" +
    '<section class="site-notice update-notice" role="note" aria-label="更新公告">' +
      '<span class="notice-tag">更新公告' + (updateUnread ? announcementDotHTML(UPDATE_NOTICE_ID) : "") + "</span>" +
      "<p>" + esc(UPDATE_NOTICE_TEXT).replace(/\n/g, "<br>") + " " +
        (updateUnread
          ? ' <button type="button" class="notice-read-btn" data-announcement-read="' + UPDATE_NOTICE_ID + '">已阅，取消提醒</button>'
          : "") +
      "</p>" +
    "</section>" +
    '<section class="site-notice activity-notice" role="note" aria-label="活动公告">' +
      '<span class="notice-tag">活动公告' + (activityUnread ? announcementDotHTML(ACTIVITY_NOTICE_ID) : "") + "</span>" +
      "<p>图片模型也换成 MOJO 了：点右上角「生成插画」，可以在 6 个图片型号里选（Seedream 5.5 暂时下架），价格按你选的档位实时显示；旧的 GPT Image 2.5 已下架。欢迎到站内 " +
        '<a class="notice-link" href="#/feedback">意见收集箱</a>' +
        " 或 QQ 群 467086608 留言。" +
        (activityUnread
          ? ' <button type="button" class="notice-read-btn" data-announcement-read="' + ACTIVITY_NOTICE_ID + '">已阅，取消提醒</button>'
          : "") +
      "</p>" +
    "</section>";
  }

  function vennSvg(cls) {
    return '<svg class="venn ' + cls + '" viewBox="0 0 520 520" aria-hidden="true">' +
      '<circle class="ring-ink" cx="201" cy="260" r="150"/>' +
      '<circle class="ring-accent" cx="319" cy="260" r="150"/>' +
      '<circle class="ring-dash" cx="260" cy="260" r="54"/>' +
      '<circle class="dot-accent" cx="260" cy="260" r="4"/>' +
    "</svg>";
  }

  function errorPageHTML(message) {
    return '<div class="page">' + topbarHTML() +
      '<main class="error-main">' +
        "<h1>这条路没走通。</h1>" +
        "<p>" + esc(message || "出了点问题，稍后再试。") + "</p>" +
        '<a class="btn btn-ink" href="#/">回到首页</a>' +
      "</main>" +
    "</div>";
  }

  // -----------------------------------------------------------------------
  // 首页
  // -----------------------------------------------------------------------

  function genderMarkHTML(gender) {
    if (gender !== "male" && gender !== "female") return "";
    var label = gender === "male" ? "男性" : "女性";
    return '<span class="gender-mark gender-' + gender + '" title="' + label + '" aria-label="' + label + '">' +
      (gender === "male" ? "♂" : "♀") + "</span>";
  }

  function personaCardHTML(p) {
    var tagline = p.tagline || "还没有一句话介绍。";
    return '<a class="persona-card" href="#/chat/' + p.id + '">' +
      '<div class="persona-top">' +
        avatarHTML(p.name, p.avatar) +
        '<div class="persona-text">' +
          "<h3>" + esc(p.name) + genderMarkHTML(p.gender) + "</h3>" +
          '<p class="tagline">' + esc(tagline) + "</p>" +
        "</div>" +
      "</div>" +
      '<div class="persona-foot">' +
        '<span class="tag">' + esc(typeLabel(p.type)) + "</span>" +
        '<span class="go-arrow" aria-hidden="true">→</span>' +
      "</div>" +
    "</a>";
  }

  function emptyRosterHTML() {
    return '<div class="empty-roster">' +
      vennSvg("empty-venn") +
      '<p class="empty-title">还没有人跨过来。</p>' +
      '<p class="muted">从你最想见的那个人开始。</p>' +
    "</div>";
  }

  function typeRosterHTML(type, personas) {
    var label = typeLabel(type);
    var cards = personas.map(personaCardHTML).join("");
    return '<section class="roster-group roster-group-' + type + '" aria-labelledby="roster-' + type + '">' +
      '<div class="roster-group-head">' +
        '<div class="roster-group-title">' +
          '<h3 id="roster-' + type + '">' + label + "</h3>" +
          '<span class="count">' + personas.length + " 位</span>" +
        "</div>" +
        '<p class="type-desc">' + esc(typeDesc(type)) + "</p>" +
      "</div>" +
      (personas.length
        ? '<div class="persona-grid">' + cards + "</div>"
        : '<div class="roster-empty"><span>还没有' + label + '角色。</span><a class="text-link" href="#/new">去新建 →</a></div>') +
    "</section>";
  }

  var ROSTER_TABS = [
    { key: "story", label: "剧情" },
    { key: "companion", label: "陪伴" },
    { key: "added", label: "已加" },
    { key: "multi", label: "多人" }
  ];

  function rosterTabItems(personas, tab) {
    if (tab === "multi") return [];
    return personas.filter(function (p) {
      if (tab === "added") return !p.is_sample;
      return (p.type === "story" ? "story" : "companion") === tab;
    });
  }

  function rosterTabCount(personas, tab) {
    if (tab === "multi") return (state.worlds || []).length;
    if (tab === "added") {
      var customWorlds = (state.worlds || []).filter(function (w) { return !w.is_sample; }).length;
      return rosterTabItems(personas, "added").length + customWorlds;
    }
    return rosterTabItems(personas, tab).length;
  }

  function ensureWorldsQuietly() {
    if (!state.user || !state.user.verified) return;
    api("/api/worlds").then(function (d) {
      if (d && Array.isArray(d.items)) {
        state.worlds = d.items;
        state.worldsLoaded = true;
        if (document.getElementById("roster-area")) renderRosterArea();
        if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
          if (document.getElementById("qqm-msg-list")) window.KYQQMobile.renderMessages(app);
          else if (document.getElementById("qqm-contact-list")) window.KYQQMobile.renderContacts(app);
        }
      }
    }).catch(function () {});
  }

  function rosterDesc(tab) {
    if (tab === "added") return "我这死板的山 竟也会因你而哗然";
    return typeDesc(tab);
  }

  function convTimeText(ts) {
    var d = new Date(Number(ts || 0) * 1000);
    if (!ts || !isFinite(d.getTime())) return "";
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diff = Math.round((today - day) / 86400000);
    if (diff <= 0) {
      return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
    if (diff === 1) return "昨天";
    if (diff > 1 && diff < 7) return "周" + ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + "月" + d.getDate() + "日";
    return d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function lastPersonaId() {
    try { return Number(localStorage.getItem("ky_last_persona_id") || 0); }
    catch (e) { return 0; }
  }

  function rememberPersonaId(pid) {
    try { localStorage.setItem("ky_last_persona_id", String(pid)); }
    catch (e) { /* storage is optional */ }
  }

  function sqListTitle(tab) {
    if (tab === "story") return "你的剧情角色";
    if (tab === "added") return "已加的世界与角色";
    if (tab === "multi") return "你的 1vN 多人世界";
    return "你的陪伴角色";
  }

  function readChatCount(pid) {
    try {
      var v = parseInt(localStorage.getItem("ky_chat_read_v1_" +
        ((state.user && state.user.id) || 0) + "_" + pid), 10);
      return isFinite(v) ? v : -1;
    } catch (e) { return -1; }
  }

  function markChatRead(pid, count) {
    try {
      var key = "ky_chat_read_v1_" + ((state.user && state.user.id) || 0) + "_" + pid;
      var old = readChatCount(pid);
      if (Number(count || 0) > old) localStorage.setItem(key, String(Number(count || 0)));
    } catch (e) {}
  }

  function worldConversationHTML(w) {
    var activeChars = (w.chars || []).filter(function (c) { return c.enabled; });
    var memberNames = activeChars.map(function (c) { return c.name; }).join("、");
    var preview = w.last_preview || (memberNames ? ("在场：" + memberNames) : "进入 1vN 群聊舞台");
    var timeLabel = convTimeText(w.updated_at) || "新";
    return '<a class="conversation is-world" href="#/world/' + w.id + '" title="' + esc(w.name + " · " + preview) + '">' +
      '<span class="conv-world-badge" aria-hidden="true">1vN<small>' + (w.book_count || 1) + '书</small></span>' +
      '<span class="conversation-copy">' +
        '<span class="conversation-top">' +
          '<span class="conversation-name">' + esc(w.name) + "</span>" +
          '<span class="conversation-side"><span class="conversation-time">' + esc(timeLabel) + "</span></span>" +
        "</span>" +
        '<span class="conversation-preview">' + esc(preview) + "</span>" +
      "</span>" +
    "</a>";
  }

  function conversationHTML(p, activeId) {
    var selected = Number(activeId) === Number(p.id);
    var preview = p.last_content || p.tagline || "开始一段对话";
    var timeLabel = p.message_count ? convTimeText(p.updated_at) : "新";
    var read = readChatCount(p.id);
    var unread = Number(p.message_count || 0) > 0 && read >= 0 && Number(p.message_count) > read;
    var lw = (p.linked_worlds && p.linked_worlds[0]) ? p.linked_worlds[0] : null;
    var worldBadge = lw ? ('<span class="conv-world-tag">互通' + esc(lw.world_name) + '</span>') : "";
    return '<a class="conversation' + (selected ? " selected" : "") +
      '" href="#/chat/' + p.id + '"' + (selected ? ' aria-current="page"' : "") +
      ' title="' + esc(p.name + " · " + preview) + '">' +
      avatarHTML(p.name, p.avatar, "conv-avatar") +
      '<span class="conversation-copy">' +
        '<span class="conversation-top">' +
          '<span class="conversation-name"><span class="conversation-name-text">' + esc(p.name) + "</span>" + genderMarkHTML(p.gender) + worldBadge + "</span>" +
          '<span class="conversation-side">' +
            '<span class="conversation-time">' + esc(timeLabel) + "</span>" +
            (unread ? '<span class="conversation-unread">未读</span>' : "") +
          "</span>" +
        "</span>" +
        '<span class="conversation-preview">' + esc(preview) + "</span>" +
      "</span>" +
    "</a>";
  }

  function rosterWorldFriend(p) {
    return !!(p && p.linked_worlds && p.linked_worlds.length);
  }

  function rosterGroupsFor(tab, personas) {
    var storyOnly = function (p) { return p.type === "story"; };
    if (tab === "story") {
      var stories = personas.filter(storyOnly);
      return [
        { id: "story:system", label: "系统好友", empty: "还没有系统好友。",
          items: stories.filter(function (p) { return p.is_sample && !rosterWorldFriend(p); }) },
        { id: "story:self", label: "自添好友", empty: "还没有自添的剧情角色。",
          items: stories.filter(function (p) { return !p.is_sample && !rosterWorldFriend(p); }) },
        { id: "story:world", label: "多人世界好友", empty: "还没有多人世界好友。",
          items: stories.filter(rosterWorldFriend) }
      ];
    }
    if (tab === "companion") {
      return [
        { id: "companion:system", label: "系统好友", empty: "还没有系统好友。",
          items: personas.filter(function (p) { return !storyOnly(p) && p.is_sample; }) },
        { id: "companion:self", label: "自添好友", empty: "还没有自添的陪伴角色。",
          items: personas.filter(function (p) { return !storyOnly(p) && !p.is_sample; }) }
      ];
    }
    if (tab === "added") {
      return [
        { id: "added:companion", label: "陪伴", empty: "还没有已加的陪伴角色。",
          items: personas.filter(function (p) { return !storyOnly(p) && !p.is_sample; }) },
        { id: "added:story", label: "剧情", empty: "还没有已加的剧情角色。",
          items: personas.filter(function (p) { return storyOnly(p) && !p.is_sample; }) },
        { id: "added:world", label: "多人世界", empty: "还没有已加的多人世界。",
          worlds: (state.worlds || []).filter(function (w) { return !w.is_sample; }) }
      ];
    }
    return [];
  }

  function rosterGroupHTML(group, activeId) {
    var count = group.worlds ? group.worlds.length : group.items.length;
    var collapsed = !!(state.rosterCollapsed && state.rosterCollapsed[group.id]);
    var body = "";
    if (count) {
      if (group.worlds) body = group.worlds.map(worldConversationHTML).join("");
      else body = group.items.map(function (p) { return conversationHTML(p, activeId); }).join("");
    } else {
      body = '<div class="sq-roster-group-empty">' + esc(group.empty || "暂无。") + "</div>";
    }
    return '<section class="sq-roster-group" data-roster-group="' + esc(group.id) + '">' +
      '<button type="button" class="sq-roster-group-toggle" data-roster-group-toggle="' + esc(group.id) +
        '" aria-expanded="' + (collapsed ? "false" : "true") + '">' +
        '<span class="sq-roster-group-caret" aria-hidden="true">' + (collapsed ? "▸" : "▾") + "</span>" +
        '<span class="sq-roster-group-label">' + esc(group.label) + "</span>" +
        '<span class="sq-roster-group-count">' + count + "</span>" +
      "</button>" +
      (collapsed ? "" : '<div class="sq-roster-group-body">' + body + "</div>") +
    "</section>";
  }

  function sidebarRosterHTML(personas, activeId) {
    var tab = state.rosterTab;
    if (tab !== "story" && tab !== "companion" && tab !== "added" && tab !== "multi") tab = "companion";
    if (!state.worldsLoaded && state.user && state.user.verified) {
      state.worldsLoaded = true;
      ensureWorldsQuietly();
    }
    var tabs = ROSTER_TABS.map(function (t) {
      var n = rosterTabCount(personas, t.key);
      return '<button type="button" class="sq-tab" role="tab"' +
        ' aria-selected="' + (tab === t.key ? "true" : "false") + '"' +
        ' aria-controls="conversation-list" data-roster-tab="' + t.key + '"' +
        ' id="roster-tab-' + t.key + '">' + esc(t.label) +
        "<small>" + n + "</small></button>";
    }).join("");
    var query = String(state.rosterQuery || "").trim().toLowerCase();

    if (tab === "multi") {
      var wItems = (state.worlds || []).filter(function (w) {
        if (!query) return true;
        var names = (w.chars || []).map(function (c) { return c.name; }).join(" ");
        return [w.name, w.last_preview, names].some(function (part) {
          return String(part || "").toLowerCase().indexOf(query) >= 0;
        });
      });
      var wList = '<div class="sq-world-quick">' +
        '<a class="is-primary" href="#/worlds/new">＋ 新建 1vN 世界</a>' +
        '<a class="is-ghost" href="#/worlds">世界库总览</a>' +
      "</div>" +
      (wItems.length
        ? wItems.map(worldConversationHTML).join("")
        : '<div class="list-empty"><strong>' + (query ? "没有找到相关世界" : "还没有创建多人世界") +
          '</strong><p>上传一本或多本世界书，搭一座不串戏且与剧情单聊互通的 1vN 世界。</p>' +
          '<a class="text-link" href="#/worlds/new">＋ 新建 1vN 世界 →</a></div>');
      return '<div class="sq-tabs" role="tablist" aria-label="角色分类">' + tabs + "</div>" +
        '<div class="sq-list-head"><span id="sq-list-title">' + sqListTitle("multi") + "</span>" +
          '<a class="text-link" style="font-size:12px;" href="#/worlds/template">《夜航三号车厢》示例</a>' +
        "</div>" +
        '<div class="conversation-list" id="conversation-list" role="tabpanel" aria-labelledby="roster-tab-multi">' +
          wList +
        "</div>";
    }

    var matchPersona = function (p) {
      if (!query) return true;
      return [p.name, p.tagline, p.last_content].some(function (part) {
        return String(part || "").toLowerCase().indexOf(query) >= 0;
      });
    };
    var matchWorld = function (w) {
      if (!query) return true;
      var names = (w.chars || []).map(function (c) { return c.name; }).join(" ");
      return [w.name, w.last_preview, names].some(function (part) {
        return String(part || "").toLowerCase().indexOf(query) >= 0;
      });
    };
    var groups = rosterGroupsFor(tab, personas);
    groups.forEach(function (g) {
      if (g.items) g.items = g.items.filter(matchPersona);
      if (g.worlds) g.worlds = g.worlds.filter(matchWorld);
    });
    var totalGroups = groups.reduce(function (sum, g) {
      return sum + (g.worlds ? g.worlds.length : g.items.length);
    }, 0);
    var list = "";
    if (!totalGroups) {
      list = '<div class="list-empty"><strong>' +
        (query ? "没有找到相关角色" : (tab === "added" ? "还没有已加的角色或世界" : "这个分类里还没有角色")) +
        "</strong><p>" + (query ? "换个名字或关键词试试。" : "从你最想见的那个人开始。") +
        '</p><a class="text-link" href="#/new">＋ 新建角色 →</a></div>';
    } else {
      list = groups.map(function (g) {
        var n = g.worlds ? g.worlds.length : g.items.length;
        return (query && !n) ? "" : rosterGroupHTML(g, activeId);
      }).join("");
    }
    return '<div class="sq-tabs" role="tablist" aria-label="角色分类">' + tabs + "</div>" +
      '<div class="conversation-list" id="conversation-list" role="tabpanel" aria-labelledby="roster-tab-' + tab + '">' +
        list +
      "</div>";
  }

  function sqBrandHTML() {
    return '<a class="brand sq-brand" href="#/" aria-label="跨领域 首页">' + BRAND_SVG +
      '<span class="sq-brand-copy"><strong>跨领域</strong><small>在这里，慢慢靠近。</small></span></a>';
  }

  function sqMobileNavHTML() {
    return '<nav class="sq-mobile-nav" aria-label="主要导航">' +
      '<a class="is-active" href="#/">' + sqIcon("chat") + "聊天</a>" +
      '<a href="#/new">' + sqIcon("compose") + "新建</a>" +
      '<a href="#/me">' + sqIcon("person") + "我的</a>" +
    "</nav>";
  }

  function sidebarHTML(activeId) {
    var u = state.user || {};
    var userAvatar = avatarHTML("我", u.avatar, "sq-me");
    return '<aside class="sq-side" aria-label="角色与会话">' +
      '<div class="side-brand-row">' + sqBrandHTML() +
        '<a class="sq-new-mobile" href="#/new" aria-label="新建角色" title="新建角色">' + sqIcon("plus") + "</a>" +
      "</div>" +
      '<details class="sq-notices sq-notices-top"' + (anyAnnouncementUnread() ? ' data-unread="1"' : "") + '>' +
        '<summary>公告' + (anyAnnouncementUnread()
          ? '<span class="notice-new-dot" data-announcement-dot="summary" role="status" aria-label="有新公告"></span>'
          : "") + "</summary>" +
        '<div class="sq-notices-body">' + announcementHTML() + "</div>" +
      "</details>" +
      '<label class="sq-search">' + sqIcon("search") +
        '<input id="roster-search" type="search" autocomplete="off" aria-label="搜索角色或聊天"' +
          ' placeholder="搜索角色或聊天" value="' + esc(state.rosterQuery || "") + '">' +
        "<kbd>⌘ K</kbd>" +
      "</label>" +
      '<div class="sq-roster" id="roster-area">' + sidebarRosterHTML(state.personas || [], activeId) + "</div>" +
      '<div class="sq-side-bottom">' +
        '<div class="sq-support">' +
          '<button type="button" class="sq-support-qq" data-contact-open>' +
            sqIcon("chat") + '<span>售后 QQ 群 <b>467086608</b></span></button>' +
          '<a class="sq-support-feedback" href="#/feedback">' +
            sqIcon("compose") + '<span>意见收集箱</span></a>' +
        "</div>" +
        '<div class="sq-quick">' +
          '<a href="#/new">' + sqIcon("plus") + "新建角色</a>" +
          '<button type="button" data-side-tab="added">' + sqIcon("card") + "已加角色</button>" +
        "</div>" +
        '<div class="sq-user">' + userAvatar +
          '<a class="sq-user-link" href="#/me"><strong>我的空间</strong><small>钱包 ' +
            esc(money(u.balance_cents || 0)) + "</small></a>" +
          '<a class="sq-gear" href="#/settings" aria-label="外观与设置" title="外观与设置">' + sqIcon("settings") + "</a>" +
        "</div>" +
      "</div>" +
      sqMobileNavHTML() +
    "</aside>";
  }

  function welcomeHTML() {
    return '<main class="sq-main sq-welcome">' +
      '<div class="sq-welcome-inner">' +
        '<div class="sq-welcome-art" aria-hidden="true"><i></i><i></i></div>' +
        '<p class="sq-welcome-kicker">从第一句话开始</p>' +
        "<h1>把一个人，<br>放进方寸之间。</h1>" +
        '<p class="sq-welcome-copy">上传一段设定，写下第一句话。TA 会有自己的口吻、脾气，和留在你这里的每一段对话。</p>' +
        '<div class="sq-welcome-actions">' +
          '<a class="btn btn-ink" href="#/new">＋ 新建角色</a>' +
          '<a class="btn btn-ghost" href="#/install">装到桌面</a>' +
        "</div>" +
        '<p class="sq-welcome-foot">角色由 AI 扮演 · 对话只保存在你的账号里</p>' +
      "</div>" +
    "</main>";
  }

  function homeHTML(personas) {
    return '<div class="sq-app is-home">' +
      sidebarHTML(null) +
      welcomeHTML() +
    "</div>";
  }

  function renderRosterArea() {
    var area = document.getElementById("roster-area");
    if (!area) return;
    var activeId = state.chat ? state.chat.personaId : null;
    var oldList = document.getElementById("conversation-list");
    var oldScroll = oldList ? oldList.scrollTop : 0;
    area.innerHTML = sidebarRosterHTML(state.personas || [], activeId);
    var list = document.getElementById("conversation-list");
    if (list) list.scrollTop = oldScroll;
  }

  function refreshRosterQuietly() {
    if (document.hidden || !state.user || !state.user.verified) return;
    var p = parseHash(location.hash || "#/").path;
    if (p !== "#/" && p !== "#") return;
    api("/api/personas").then(function (data) {
      var now = parseHash(location.hash || "#/").path;
      if (now !== "#/" && now !== "#") return;
      var items = (data && data.items) || [];
      var key = function (list) {
        return JSON.stringify(list.map(function (x) {
          return [x.id, x.message_count, x.updated_at, x.last_content];
        }));
      };
      var changed = key(items) !== key(state.personas || []);
      state.personas = items;
      state.personasLoaded = true;
      if (changed) renderRosterArea();
    }).catch(function () {});
  }

  function wireRosterArea() {
    var area = document.getElementById("roster-area");
    if (area) {
      area.addEventListener("click", function (ev) {
        var fold = ev.target.closest ? ev.target.closest("[data-roster-group-toggle]") : null;
        if (fold) {
          var gid = fold.getAttribute("data-roster-group-toggle") || "";
          state.rosterCollapsed = state.rosterCollapsed || {};
          state.rosterCollapsed[gid] = !state.rosterCollapsed[gid];
          renderRosterArea();
          var freshFold = document.querySelector('[data-roster-group-toggle="' + gid + '"]');
          if (freshFold) freshFold.focus();
          return;
        }
        var tab = ev.target.closest ? ev.target.closest("[data-roster-tab]") : null;
        if (!tab) return;
        var nextTab = tab.getAttribute("data-roster-tab") || "companion";
        state.rosterTab = nextTab;
        if (nextTab === "multi") {
          ensureWorldsQuietly();
          var isDesktopNow = window.matchMedia
            ? window.matchMedia("(min-width: 761px)").matches
            : window.innerWidth > 760;
          if (isDesktopNow) {
            location.hash = "#/worlds";
            return;
          }
        }
        renderRosterArea();
        var fresh = document.querySelector('[data-roster-tab="' + state.rosterTab + '"]');
        if (fresh) fresh.focus();
      });
      var prefetchFrom = function (ev) {
        var link = ev.target.closest ? ev.target.closest(".conversation") : null;
        if (!link) return;
        var hit = /^#\/chat\/(\d+)$/.exec(link.getAttribute("href") || "");
        if (hit) prefetchChatDetail(Number(hit[1]));
      };
      area.addEventListener("pointerover", prefetchFrom);
      area.addEventListener("focusin", prefetchFrom);
    }
    var search = document.getElementById("roster-search");
    if (search) {
      search.addEventListener("input", function () {
        state.rosterQuery = search.value || "";
        renderRosterArea();
      });
      search.addEventListener("keydown", function (ev) {
        if (ev.key !== "Escape") return;
        search.value = "";
        state.rosterQuery = "";
        renderRosterArea();
        search.blur();
      });
    }
    var side = document.querySelector(".sq-side");
    if (side) {
      side.addEventListener("click", function (ev) {
        var quick = ev.target.closest ? ev.target.closest("[data-side-tab]") : null;
        if (!quick) return;
        state.rosterTab = quick.getAttribute("data-side-tab") || "added";
        renderRosterArea();
      });
    }
  }

  function renderHome() {
    if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
      var mseq = ++state.renderSeq;
      state.chat = null;
      var paintMobileHome = function () {
        if (mseq !== state.renderSeq) return;
        window.KYQQMobile.ensureUserData(function () {
          if (mseq !== state.renderSeq) return;
          window.KYQQMobile.renderMessages(app);
        });
      };
      if (state.personasLoaded) {
        paintMobileHome();
        if (!state.worldsLoaded) ensureWorldsQuietly();
        api("/api/personas").then(function (data) {
          if (mseq !== state.renderSeq) return;
          state.personas = (data && data.items) || [];
          if (location.hash === "" || location.hash === "#" || location.hash === "#/") paintMobileHome();
        }).catch(function () {});
        return;
      }
      app.innerHTML = '<div class="loading">……</div>';
      Promise.all([
        api("/api/personas"),
        api("/api/worlds").catch(function () { return null; })
      ]).then(function (res) {
        if (mseq !== state.renderSeq) return;
        state.personas = (res[0] && res[0].items) || [];
        state.personasLoaded = true;
        if (res[1] && Array.isArray(res[1].items)) {
          state.worlds = res[1].items;
          state.worldsLoaded = true;
        }
        paintMobileHome();
      }).catch(function (err) {
        if (mseq !== state.renderSeq) return;
        app.innerHTML = errorPageHTML(err.message);
      });
      return;
    }
    var seq = ++state.renderSeq;
    state.chat = null;
    state.newDraft = null;
    state.newFilled = [];
    state.newMeta = null;
    state.newModel = "";
    var paint = function () {
      app.innerHTML = homeHTML(state.personas);
      var isDesktop = window.matchMedia
        ? window.matchMedia("(min-width: 761px)").matches
        : window.innerWidth > 760;
      if (isDesktop && state.personas.length) {
        var preferred = state.personas.filter(function (p) {
          return Number(p.id) === lastPersonaId();
        })[0];
        var picked = preferred || state.personas[0];
        history.replaceState(null, "", "#/chat/" + picked.id);
        route();
        return;
      }
      wireRosterArea();
      scheduleChatWarm(null);
    };
    if (state.personasLoaded) {
      // 从聊天页返回列表：先用内存里的列表立即画，网络刷新放后台。
      paint();
      api("/api/personas").then(function (data) {
        if (seq !== state.renderSeq) return;
        state.personas = (data && data.items) || [];
        if (document.getElementById("roster-area")) renderRosterArea();
      }).catch(function () {});
      return;
    }
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas").then(function (data) {
      if (seq !== state.renderSeq) return;
      state.personas = (data && data.items) || [];
      state.personasLoaded = true;
      paint();
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message);
    });
  }

  // -----------------------------------------------------------------------
  // 新建角色
  // -----------------------------------------------------------------------

  function blankCard() {
    return {
      name: "", tagline: "", type: "companion", gender: "", age: "", relation: "",
      personality: [], voice: "", background: "", scenario: "",
      greeting: "", examples: [], boundaries: "", rating: "general"
    };
  }

  function fieldHTML(opts) {
    var id = opts.id;
    var control;
    if (opts.area) {
      control = '<textarea id="' + id + '" rows="' + (opts.rows || 3) + '" placeholder="' +
        esc(opts.placeholder || "") + '">' + esc(opts.value || "") + "</textarea>";
    } else {
      control = '<input id="' + id + '" type="text" value="' + esc(opts.value || "") +
        '" placeholder="' + esc(opts.placeholder || "") + '"' +
        (opts.inputmode ? ' inputmode="' + opts.inputmode + '"' : "") + ">";
    }
    return '<div class="field">' +
      '<label for="' + id + '">' + esc(opts.label) +
        (opts.required ? ' <span class="req" aria-hidden="true">*</span>' : "") +
      "</label>" +
      control +
      (opts.hint ? '<p class="hint">' + esc(opts.hint) + "</p>" : "") +
    "</div>";
  }

  function newInputHTML() {
    return '<div class="page new-page">' +
      topbarHTML() +
      '<main class="new-main">' +
        '<div class="new-head">' +
          '<p class="eyebrow">新建角色</p>' +
          '<h1 class="step-title">先把 TA 的文字，<br>给我。</h1>' +
          '<p class="lede">一段随笔、一份设定、一张角色卡都行。原样贴进来，AI 会整理成一张你可以改的角色卡。</p>' +
        "</div>" +
        '<label class="sr-only" for="source-text">角色设定文本</label>' +
        '<textarea id="source-text" class="source-input" spellcheck="false" placeholder="' +
          esc("比如：\n她叫沈栖，三十岁，在城西开一家旧书店。说话慢，句子短，很少用感叹号。\n她不太会安慰人，但会记得你上次说过的话。……") +
        '"></textarea>' +
        '<div class="source-bar">' +
          '<div class="source-tools">' +
            '<button type="button" class="btn btn-ghost btn-small" id="file-btn">上传 .txt / .md / .docx</button>' +
            '<input type="file" id="file-input" accept=".txt,.md,.docx,.json,text/plain,text/markdown,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>' +
            '<span id="source-count" class="counter">0 字</span>' +
            '<button type="button" class="linklike" id="clear-source-btn" title="清空上面的原文">清空</button>' +
          "</div>" +
          '<button type="button" class="linklike" id="manual-btn">直接手填角色卡</button>' +
        "</div>" +
        '<div class="source-actions">' +
          '<button type="button" id="parse-btn" class="btn btn-ink">让 AI 帮我整理 →</button>' +
          '<span class="free-parse-hint" id="parse-free-hint"' +
            (state.user && state.user.free_parse_available ? "" : " hidden") +
            '>新用户福利 · 本次整理免单（3 天内有效）</span>' +
        "</div>" +
      "</main>" +
    "</div>";
  }

  function renderNew() {
    if (state.newDraft) { renderReview(); return; }
    ++state.renderSeq;
    state.chat = null;
    app.innerHTML = newInputHTML();
    var ta = $("#source-text");
    var counter = $("#source-count");
    var parseBtn = $("#parse-btn");
    var fileInput = $("#file-input");
    ta.value = state.newSource || "";
    updateCount();

    function updateCount() {
      counter.textContent = ta.value.length + " 字";
    }

    ta.addEventListener("input", function () {
      state.newSource = ta.value;
      updateCount();
    });

    $("#clear-source-btn").addEventListener("click", function () {
      if (!ta.value) { showToast("原文已经是空的。"); return; }
      confirmDialog("确定清空上面的原文吗？清空后找不回来。").then(function (ok) {
        if (!ok) return;
        ta.value = "";
        state.newSource = "";
        state.newFilled = [];
        state.newMeta = null;
        fileInput.value = "";
        updateCount();
        ta.focus();
        showToast("已清空原文。");
      });
    });

    $("#file-btn").addEventListener("click", function () { fileInput.click(); });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var isDocx = /\.docx$/i.test(file.name || "");
      function finish(text) {
        text = String(text || "").replace(/^\uFEFF/, "");
        ta.value = text;
        state.newSource = text;
        updateCount();
        showToast("已读入：" + file.name);
        fileInput.value = "";
      }
      function fail(message) {
        showToast(message || "这个文件读不出来，换成 .txt / .md 试试。");
        fileInput.value = "";
      }
      if (isDocx) {
        if (file.size > 10 * 1024 * 1024) { fail("Word 文档太大了（最多 10 MB）。"); return; }
        showToast("正在读取 Word 文档…");
        var reader = new FileReader();
        reader.onload = function () {
          var dataUrl = String(reader.result || "");
          var comma = dataUrl.indexOf(",");
          var data = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
          api("/api/extract-docx", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: data })
          }).then(function (d) {
            finish(d && d.text);
          }).catch(function (err) {
            fail((err && err.message) || "Word 文档读不出来。");
          });
        };
        reader.onerror = function () { fail("这个 Word 文档读不出来。"); };
        reader.readAsDataURL(file);
        return;
      }
      if (file.size > MAX_TEXT_FILE_BYTES) {
        fail("这个文件太大了（最多 2 MB）。");
        return;
      }
      file.text().then(function (text) {
        finish(text);
      }).catch(function () {
        fail("这个文件读不出来，换成 .txt / .md 试试。");
      });
    });

    parseBtn.addEventListener("click", function () {
      var text = ta.value.trim();
      if (text.length < 10) { showToast("再多写几句，AI 才整理得出来。"); return; }
      if (text.length > MAX_SOURCE_CHARS) { showToast("太长了（最多 2097152 字）。"); return; }
      if (!state.newParseIdem || state.newParseIdem.key !== text) {
        state.newParseIdem = { key: text, id: newClientMessageId() };
      }
      parseBtn.disabled = true;
      parseBtn.textContent = "正在整理…";
      api("/api/personas/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text, request_id: state.newParseIdem.id })
      }).then(function (data) {
        state.newParseIdem = null;
        state.newSource = ta.value;
        state.newDraft = data.card;
        if (typeof data.balance_cents === "number" && state.user) {
          state.user.balance_cents = data.balance_cents;
        }
        state.newFilled = Array.isArray(data.filled) ? data.filled : [];
        state.newMeta = {
          parse_model: data.parse_model || "",
          creative_model: data.creative_model || "",
          creative_error: data.creative_error || "",
          free_parse: !!data.free_parse,
          saved_cents: Number(data.saved_cents || 0)
        };
        if (state.user) {
          state.user.free_parse_available = !!data.free_parse_available;
          var freeHint = document.getElementById("parse-free-hint");
          if (freeHint) freeHint.hidden = !state.user.free_parse_available;
        }
        renderReview();
      }).catch(function (err) {
        showToast(err.message || "整理失败，再试一次。");
        parseBtn.disabled = false;
        parseBtn.textContent = "让 AI 帮我整理 →";
      });
    });

    $("#manual-btn").addEventListener("click", function () {
      state.newSource = ta.value;
      state.newDraft = blankCard();
      state.newFilled = [];
      state.newMeta = null;
      renderReview();
    });
  }

  function examplesHTML(card) {
    var examples = Array.isArray(card.examples) ? card.examples : [];
    if (!examples.length) {
      return '<p class="example-empty">原文里没有示例对话。回到原文补两句 TA 会说的话，口吻会稳很多。</p>';
    }
    return '<div class="examples">' + examples.map(function (ex) {
      var u = ex && ex.user ? ex.user : "";
      var a = ex && ex.assistant ? ex.assistant : "";
      return '<div class="example">' +
        (u ? '<p class="ex-u">用户：' + esc(u) + "</p>" : "") +
        (a ? '<p class="ex-a">' + esc(card.name || "TA") + "：" + esc(a) + "</p>" : "") +
      "</div>";
    }).join("") + "</div>";
  }

  function renderReview() {
    var card = state.newDraft || blankCard();
    ++state.renderSeq;
    var sourceText = state.newSource || "";
    var fillLabels = {
      tagline: "一句话", greeting: "开场白", scenario: "当前场景", examples: "示例对话"
    };
    var filled = (state.newFilled || []).map(function (k) { return fillLabels[k] || k; }).filter(Boolean);
    var meta = state.newMeta || null;
    var roleNote = "";
    if (meta) {
      roleNote = '<p class="ai-note">' + esc(prettyModel(meta.parse_model)) + " 整理" +
        (filled.length ? " · " + esc(prettyModel(meta.creative_model)) + " 补全：" + esc(filled.join("、")) : "") +
        "</p>";
      if (meta.creative_error && !filled.length) {
        roleNote += '<p class="ai-note ai-warn">创意补全这次没成功，开场白、示例可以回原文补两句，或直接手填。</p>';
      }
      if (meta.free_parse) {
        roleNote += '<p class="ai-note">本次整理已免单' +
          (meta.saved_cents ? "（免 " + esc(money(meta.saved_cents)) + "）" : "") + "</p>";
      }
    }
    var type = card.type === "story" ? "story" : "companion";
    var gender = card.gender === "female" ? "female" : (card.gender === "male" ? "male" : "");
    var genderOption = function (value, icon, label) {
      return '<label class="gender-option" title="' + label + '">' +
        '<input type="radio" name="gender" value="' + value + '" aria-label="' + label + '"' +
        (gender === value ? " checked" : "") + ">" +
        "<span>" + icon + "</span></label>";
    };
    var personality = Array.isArray(card.personality) ? card.personality.join("\n") : String(card.personality || "");
    var hasAgencyFields = ["goal_now", "secret", "stake", "stress_tell", "attitude", "body"].some(function (k) { return !!card[k]; });
    var option = function (value, title, desc) {
      return '<label class="type-option">' +
        '<input type="radio" name="type" value="' + value + '"' + (type === value ? " checked" : "") + ">" +
        "<span><b>" + title + "</b><small>" + desc + "</small></span>" +
      "</label>";
    };

    app.innerHTML = '<div class="page new-page">' +
      topbarHTML() +
      '<main class="new-main">' +
        '<div class="review-head">' +
          '<p class="eyebrow">第二步 · 确认</p>' +
          '<h1 class="step-title">看看 TA 的样子。</h1>' +
          '<p class="lede">这些是从你的设定里整理出来的草稿。哪里不像，直接改。</p>' +
          roleNote +
        "</div>" +
        '<form id="persona-form" class="review-form" novalidate>' +
          '<div class="field-row">' +
            fieldHTML({ id: "f-name", label: "名字", value: card.name || "", required: true, placeholder: "TA 叫什么？" }) +
            fieldHTML({ id: "f-age", label: "年龄", value: card.age || "", required: true, inputmode: "numeric", placeholder: "例如 25", hint: "必须为 18 岁以上。这是硬门槛。" }) +
          "</div>" +
          fieldHTML({ id: "f-tagline", label: "一句话", value: card.tagline || "", placeholder: "用一句话介绍 TA" }) +
          '<div class="field">' +
            '<p class="field-label" id="type-label">类型</p>' +
            '<p class="hint type-choice-note">是纯粹的陪伴还是极致的演绎。世上无后悔药，请慎重选择你与TA的路。</p>' +
            '<div class="type-options" role="radiogroup" aria-labelledby="type-label">' +
              option("companion", "陪伴型", typeDesc("companion")) +
              option("story", "剧情型", typeDesc("story")) +
            "</div>" +
          "</div>" +
          '<div class="field">' +
            '<p class="field-label" id="gender-label">性别</p>' +
            '<div class="gender-options" role="radiogroup" aria-labelledby="gender-label">' +
              genderOption("male", "♂", "男性") +
              genderOption("female", "♀", "女性") +
            "</div>" +
          "</div>" +
          fieldHTML({ id: "f-relation", label: "与你的关系", value: card.relation || "", placeholder: "例如：住在同一条街的旧识" }) +
          fieldHTML({ id: "f-personality", label: "性格", value: personality, area: true, rows: 3, placeholder: "一行一条", hint: "一行一条，最多 5 条。" }) +
          fieldHTML({ id: "f-voice", label: "口吻", value: card.voice || "", area: true, rows: 2, placeholder: "语气、句子长短、称呼、不会说的话" }) +
          fieldHTML({ id: "f-background", label: "背景", value: card.background || "", area: true, rows: 4 }) +
          fieldHTML({ id: "f-scenario", label: "现在所在", value: card.scenario || "", area: true, rows: 2, placeholder: "这个场景里，你们现在在哪里？" }) +
          fieldHTML({ id: "f-greeting", label: "开场白", value: card.greeting || "", area: true, rows: 2, hint: "TA 对你说第一句话。留空也可以。" }) +
          fieldHTML({ id: "f-boundaries", label: "边界", value: card.boundaries || "", area: true, rows: 2, placeholder: "不希望 TA 主动提的事" }) +
          '<details class="source-details"' + (hasAgencyFields ? " open" : "") + ">" +
            "<summary>角色动力（可选 · 让 TA 更像一个活着的人）</summary>" +
            fieldHTML({ id: "f-goal-now", label: "此刻想办的事", value: card.goal_now || "", area: true, rows: 2, placeholder: "TA 现在正忙着什么？" }) +
            fieldHTML({ id: "f-secret", label: "不想被知道的事", value: card.secret || "", area: true, rows: 2, placeholder: "没说出口的话 / 秘密" }) +
            fieldHTML({ id: "f-stake", label: "在意、会失去的东西", value: card.stake || "" }) +
            fieldHTML({ id: "f-stress-tell", label: "有压力时的小动作", value: card.stress_tell || "", placeholder: "例如：拧紧袖口、把杯子转两圈" }) +
            fieldHTML({ id: "f-attitude", label: "对玩家的初始态度", value: card.attitude || "", placeholder: "戒备 / 试探 / 熟络 / 亲近……" }) +
            fieldHTML({ id: "f-body", label: "外观与身体限制", value: card.body || "", area: true, rows: 2, placeholder: "外貌、惯常衣着、身体的限制" }) +
          "</details>" +
          '<div class="field">' +
            '<label for="f-model">聊天模型</label>' +
            '<select id="f-model" class="select-control" disabled><option value="">加载中…</option></select>' +
            '<p class="hint">创建后，在聊天页顶部也能随时换。主模型用不了时，会自动切换到备选模型继续回答。</p>' +
          "</div>" +
          '<div class="field"><p class="field-label">说话的样子（来自原文，暂不在此修改）</p>' + examplesHTML(card) + "</div>" +
          (sourceText ? '<details class="source-details"><summary>查看原始设定</summary><pre>' + esc(sourceText) + "</pre></details>" : "") +
          '<div class="form-actions">' +
            '<button type="button" class="btn btn-ghost" id="back-to-source">← 修改原文</button>' +
            '<button type="submit" class="btn btn-ink" id="create-btn">创建角色，开始聊 →</button>' +
          "</div>" +
        "</form>" +
      "</main>" +
    "</div>";

    initReviewModelSelect();

    $("#back-to-source").addEventListener("click", function () {
      state.newDraft = null;
      renderNew();
    });

    $("#persona-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var name = $("#f-name").value.trim();
      if (!name) { showToast("先给角色起个名字。"); $("#f-name").focus(); return; }
      var age = $("#f-age").value.trim();
      if (!ageIsAdult(age)) { showToast("角色年龄必须是 18 岁或以上。"); $("#f-age").focus(); return; }
      var checked = document.querySelector('input[name="type"]:checked');
      var type = checked ? checked.value : "companion";
      var genderChecked = document.querySelector('input[name="gender"]:checked');
      if (!genderChecked) { showToast("选一下性别图标。"); return; }
      var gender = genderChecked.value;
      var newCard = {
        name: name,
        tagline: $("#f-tagline").value.trim(),
        type: type,
        gender: gender,
        age: age,
        relation: $("#f-relation").value.trim(),
        personality: $("#f-personality").value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8),
        voice: $("#f-voice").value.trim(),
        background: $("#f-background").value.trim(),
        scenario: $("#f-scenario").value.trim(),
        greeting: $("#f-greeting").value.trim(),
        boundaries: $("#f-boundaries").value.trim(),
        goal_now: $("#f-goal-now").value.trim(),
        secret: $("#f-secret").value.trim(),
        stake: $("#f-stake").value.trim(),
        stress_tell: $("#f-stress-tell").value.trim(),
        attitude: $("#f-attitude").value.trim(),
        body: $("#f-body").value.trim(),
        examples: (card.examples || []).slice(),
        rating: "general"
      };
      var btn = $("#create-btn");
      btn.disabled = true;
      btn.textContent = "正在创建…";
      var modelSel = $("#f-model");
      var chatModel = modelSel && modelSel.value ? modelSel.value : "";
      var payload = { name: name, card: newCard, source_text: sourceText };
      if (chatModel) payload.chat_model = chatModel;
      api("/api/personas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function (data) {
        state.newDraft = null;
        state.newSource = "";
        state.newFilled = [];
        state.newMeta = null;
        state.newModel = "";
        location.hash = "#/chat/" + data.id;
      }).catch(function (err) {
        showToast(err.message || "创建失败，再试一次。");
        btn.disabled = false;
        btn.textContent = "创建角色，开始聊 →";
      });
    });
  }

  function initReviewModelSelect() {
    var sel = $("#f-model");
    if (!sel) return;
    sel.addEventListener("change", function () { state.newModel = sel.value; });
    var apply = function (d) {
      if (!document.getElementById("f-model")) return;
      var items = (d && d.items) || [];
      if (!items.length) return;
      sel.innerHTML = items.map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(m.name) + "</option>";
      }).join("");
      var wanted = state.newModel || (d && d.default) || "";
      var found = items.some(function (m) { return m.id === wanted; });
      if (!found) wanted = items[0].id;
      sel.value = wanted;
      state.newModel = sel.value;
      sel.disabled = false;
    };
    if (state.models) {
      apply(state.models);
      return;
    }
    loadModels().then(apply).catch(function () {
      if (!document.getElementById("f-model")) return;
      sel.innerHTML = '<option value="">默认模型</option>';
      sel.disabled = false;
    });
  }

  // -----------------------------------------------------------------------
  // 聊天
  // -----------------------------------------------------------------------

  function chatShellHTML(persona) {
    var name = esc(persona.name);
    var c = persona.card || {};
    var linkedWorlds = Array.isArray(persona.linked_worlds) ? persona.linked_worlds : [];
    var primaryWorld = linkedWorlds[0] || null;
    var subText = "AI 角色 · " + typeLabel(c.type) +
      (primaryWorld ? (" · 互通" + primaryWorld.world_name + "（好感 " + primaryWorld.aff + "/100）") : "");
    var worldSyncBarHTML = "";
    if (primaryWorld) {
      var peerChips = (primaryWorld.peers || []).slice(0, 6).map(function (pr) {
        if (pr.persona_id > 0) {
          return '<a class="ky-world-peer-chip" href="#/chat/' + pr.persona_id + '" title="切换到同世界成员 ' + esc(pr.name) + ' 的单聊">' + esc(pr.name) + '</a>';
        }
        return '<span class="ky-world-peer-chip">' + esc(pr.name) + '</span>';
      }).join("");
      worldSyncBarHTML =
        '<div class="ky-world-sync-bar" role="region" aria-label="1vN 多人世界记忆互通">' +
          '<div class="ky-world-sync-main">' +
            '<strong>1vN 记忆已互通：</strong>' +
            '<span>' + esc(linkedWorlds.map(function (w) { return w.world_name; }).join("、")) + '（群聊在场经历与私聊约定双向同步）</span>' +
            (peerChips ? ('<span>· 同世界：</span>' + peerChips) : "") +
          '</div>' +
          '<a class="ky-world-goto-btn" href="#/world/' + primaryWorld.world_id + '">回群聊舞台 →</a>' +
        '</div>';
    }
    var modelLabel = state.models ? modelDisplayName(persona.chat_model) : "选择";
    var prefs = state.user || {};
    var pageClass = "page chat-page" +
      (prefs.hide_own_avatar ? " hide-own-avatar" : "") +
      (prefs.hide_other_avatar ? " hide-other-avatar" : "");
    return '<div class="sq-app is-chat">' + sidebarHTML(persona.id) +
    '<div class="sq-main"><div class="' + pageClass + '">' +
      '<header class="chat-header"><div class="chat-header-inner">' +
        '<a class="back" href="#/" aria-label="返回角色列表">' + sqIcon("back") + "</a>" +
        '<button type="button" class="who" id="open-card" aria-label="查看角色卡">' +
          avatarHTML(persona.name, (persona.appearance || {}).avatar) +
          '<span class="who-text">' +
            "<strong>" + name + "</strong>" +
            "<small>" + esc(subText) + "</small>" +
            '<span class="who-typing" id="chat-typing" role="status" aria-live="polite" hidden>对方正在输入中</span>' +
          "</span>" +
        "</button>" +
        '<div class="sq-header-actions">' +
          (primaryWorld
            ? ('<a class="sq-header-link" href="#/world/' + primaryWorld.world_id + '" aria-label="回 1vN 群聊舞台" title="回 1vN 群聊舞台">' +
               sqIcon("chat") + '<span>1vN 群聊</span></a>')
            : "") +
          '<a class="sq-header-link" href="#/phone/' + persona.id + '" aria-label="TA 的手机" title="TA 的手机">' +
            sqIcon("phone") + "<span>TA 的手机</span></a>" +
          '<button type="button" class="sq-header-link" id="proactive-btn" aria-label="主动消息与通知" title="主动消息与通知">' +
            '<svg class="sq-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3a4.5 4.5 0 0 0-4.5 4.5v2.7L4 12.6v1.1h12v-1.1l-1.5-2.4V7.5A4.5 4.5 0 0 0 10 3Zm-1.8 12.2a2 2 0 0 0 3.6 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
            "<span>主动消息</span></button>" +
          '<a class="sq-header-link" href="#/memory/' + persona.id + '" aria-label="共同记录" title="共同记录">' +
            sqIcon("book") + "<span>共同记录</span></a>" +
          '<button type="button" class="translate-btn is-on" id="translate-btn" role="switch" aria-checked="false" aria-label="取消语言转换" title="取消语言转换：关">' +
            sqIcon("translate") +
          "</button>" +
          '<button type="button" class="model-btn" id="model-btn" aria-label="切换聊天模型">' +
            '<span class="model-btn-lead">模型</span>' +
            '<span class="model-btn-name" id="model-btn-name">' + esc(modelLabel) + "</span>" +
            '<span class="model-caret" aria-hidden="true">▾</span>' +
          "</button>" +
          '<button type="button" class="chat-more-btn" id="chat-more-btn" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false">' +
            sqIcon("more") + "</button>" +
        "</div>" +
      "</div>" +
      '<div class="chat-menu" id="chat-menu" role="menu" hidden>' +
        '<a class="chat-menu-item" role="menuitem" href="#/phone/' + persona.id + '">TA 的手机</a>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="proactive">主动消息与通知</button>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-contact-open>售后 QQ 群 467086608</button>' +
        '<a class="chat-menu-item" role="menuitem" href="#/feedback">意见收集箱</a>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="proactive">主动消息与通知</button>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="model">切换聊天模型</button>' +
        '<a class="chat-menu-item" role="menuitem" href="#/appearance/' + persona.id + '">更改外观</a>' +
        '<a class="chat-menu-item" role="menuitem" href="#/memory/' + persona.id + '">导入旧对话</a>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="image">生成插画 · 按张收费</button>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="card">查看角色卡</button>' +
        '<a class="chat-menu-item" role="menuitem" href="#/persona/' + persona.id + '/edit">修改角色卡</a>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-chat-menu="select">多选消息</button>' +
        '<button type="button" class="chat-menu-item" role="menuitem" data-theme-toggle>切换夜间 / 日间主题</button>' +
        '<a class="chat-menu-item" role="menuitem" href="#/settings">头像与显示设置</a>' +
      "</div>" +
      "</header>" +
      worldSyncBarHTML +
      '<main class="chat-scroll" id="chat-scroll">' +
        '<div class="chat-thread" id="chat-thread" role="log" aria-live="polite" aria-label="对话消息"></div>' +
      "</main>" +
      '<div class="composer-dock">' +
        '<form class="composer" id="composer" autocomplete="off">' +
          '<label class="sr-only" for="chat-input">对 ' + name + " 说</label>" +
          '<textarea id="chat-input" rows="1" maxlength="4000" placeholder="想说什么，都可以从这里开始。"></textarea>' +
          '<div class="composer-attachment" id="composer-attachment" hidden></div>' +
          '<div class="composer-bottom">' +
            '<div class="composer-tools">' +
              '<button type="button" class="composer-tool" id="composer-file-btn" aria-label="上传文件" title="上传文件">' +
                sqIcon("upload") + "<span>上传文件</span></button>" +
              '<button type="button" class="composer-tool" id="composer-image-btn" aria-label="上传图片" title="上传图片">' +
                sqIcon("image") + "<span>上传图片</span></button>" +
              '<button type="button" class="composer-tool" id="composer-text-btn" aria-label="粘贴文本" title="粘贴文本">' +
                sqIcon("text") + "<span>文本</span></button>" +
            "</div>" +
            '<div class="send-area">' +
              '<span class="keyboard-hint">Enter 换行 · Ctrl/⌘ + Enter 发送</span>' +
              '<button class="send" id="send-btn" type="submit" aria-label="发送">' +
                '<span class="sq-send-label">发送</span>' +
                '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
              "</button>" +
            "</div>" +
          "</div>" +
        "</form>" +
        '<input type="file" id="composer-file-input" accept=".txt,.md,.json,.docx,text/plain,text/markdown,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>' +
        '<input type="file" id="composer-image-input" accept="image/png,image/jpeg,image/webp,image/gif" hidden>' +
        '<p class="composer-queue" id="composer-queue" hidden></p>' +
        '<p class="composer-note">AI 角色 · 回复由模型生成 · 角色发图默认 GPT Image 2.6 · 1K，按生成时实价扣费 · 上传图片按识图用量计费' +
          '<span class="composer-support">找不到人？<button type="button" class="notice-link" data-contact-open>售后 QQ 群 467086608</button> · ' +
          '<a class="notice-link" href="#/feedback">意见收集箱</a></span></p>' +
      "</div>" +
      '<div class="multi-bar" id="multi-bar" hidden>' +
        '<span id="multi-count">已选 0 条</span>' +
        '<div class="multi-actions">' +
          '<button type="button" class="multi-btn" id="multi-edit">编辑</button>' +
          '<button type="button" class="multi-btn" id="multi-copy">复制</button>' +
          '<button type="button" class="multi-btn" id="multi-export">导出</button>' +
          '<button type="button" class="multi-btn is-danger" id="multi-delete">删除</button>' +
          '<button type="button" class="multi-btn is-quiet" id="multi-cancel">取消</button>' +
        "</div>" +
      "</div>" +
      '<dialog class="card-dialog" id="card-dialog" aria-label="角色卡"></dialog>' +
      '<dialog class="card-dialog model-dialog" id="model-dialog" aria-label="选择聊天模型"></dialog>' +
      '<dialog class="card-dialog edit-dialog" id="edit-dialog" aria-label="编辑消息"></dialog>' +
      '<dialog class="card-dialog export-dialog" id="export-dialog" aria-label="导出文件"></dialog>' +
      '<dialog class="card-dialog image-dialog" id="image-dialog" aria-label="生成插画"></dialog>' +
      '<dialog class="card-dialog paste-dialog" id="paste-dialog" aria-label="粘贴文本">' +
        '<div class="card-sheet paste-sheet">' +
          '<div class="sheet-head"><div><p class="eyebrow">文本</p><h2 class="sheet-name">粘贴一段文字</h2></div>' +
            '<button type="button" class="sheet-close" id="paste-close" aria-label="关闭">×</button></div>' +
          '<label class="sr-only" for="paste-text">要放进输入框的文字</label>' +
          '<textarea id="paste-text" rows="8" maxlength="4000" placeholder="把要发给 TA 的文字贴在这里……"></textarea>' +
          '<div class="update-actions">' +
            '<button type="button" class="btn btn-ghost" id="paste-cancel">取消</button>' +
            '<button type="button" class="btn btn-ink" id="paste-insert">放入输入框</button>' +
          "</div>" +
        "</div>" +
      "</dialog>" +
    "</div></div></div>";
  }

  // 0.12.143：剧情型的叙述/动作/环境用 Markdown 引用块（blockquote，左侧竖杠），
  // 对白仍走普通文字。只渲染以 "> " 开头的行，其它文本原样保留。
  function fillStoryQuoteText(el, text) {
    var lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    var quoteRe = /^\s{0,3}>\s?/;
    var i = 0;
    while (i < lines.length) {
      if (quoteRe.test(lines[i])) {
        var q = [];
        while (i < lines.length && quoteRe.test(lines[i])) {
          q.push(lines[i].replace(quoteRe, ""));
          i++;
        }
        var bq = document.createElement("blockquote");
        bq.className = "msg-quote";
        bq.textContent = q.join("\n").replace(/^\n+|\n+$/g, "");
        if (bq.textContent.trim()) el.appendChild(bq);
      } else {
        var seg = [];
        while (i < lines.length && !quoteRe.test(lines[i])) { seg.push(lines[i]); i++; }
        var say = document.createElement("div");
        say.className = "msg-say";
        say.textContent = seg.join("\n").replace(/^\n+|\n+$/g, "");
        if (say.textContent.trim()) el.appendChild(say);
      }
    }
    if (!el.children.length) el.textContent = text;
  }

  function messageEl(m, persona) {
    var isA = m.role === "assistant";
    var wrap = document.createElement("div");
    wrap.className = "msg " + (isA ? "msg-a" : "msg-u");
    if (m.id) wrap.dataset.id = String(m.id);
    if (m.id) wrap.tabIndex = 0;
    if (m.edited_at) wrap.classList.add("is-edited");
    wrap.appendChild(avatarEl(isA ? (persona.name || "TA") : "我",
      isA ? (persona.appearance || {}).avatar : (state.user || {}).avatar, "msg-avatar"));
    var body = document.createElement("div");
    body.className = "msg-body";
    if (isA) {
      var who = document.createElement("div");
      who.className = "msg-who";
      who.appendChild(document.createTextNode((persona.name || "TA") + " · "));
      var ai = document.createElement("span");
      ai.className = "ai-mark";
      ai.textContent = "AI";
      who.appendChild(ai);
      body.appendChild(who);
    }
    if (isA && m.phone_context) {
      var pctx = document.createElement("div");
      pctx.className = "msg-phone-ctx";
      pctx.textContent = "来自 " + (persona.name || "TA") + " 的手机 · " + m.phone_context;
      body.appendChild(pctx);
    }
    var shownContent = messageDisplayText(m);
    var diagramParts = splitDiagramBlocks(shownContent);
    var displayText = diagramParts ? diagramParts.text : shownContent;
    var isCompanion = !!(persona && persona.card && persona.card.type === "companion");
    var bubbleTexts = isCompanion ? splitMessageBubbles(displayText) : [displayText];
    if (!bubbleTexts.length) bubbleTexts = [displayText];
    var text = null;
    bubbleTexts.forEach(function (part, bi) {
      var bubble = document.createElement("div");
      bubble.className = "msg-text";
      if (bubbleTexts.length > 1) {
        bubble.classList.add("msg-bubble");
        if (bi === bubbleTexts.length - 1) bubble.classList.add("msg-bubble-last");
      }
      if (isA && !isCompanion) fillStoryQuoteText(bubble, part);
      else bubble.textContent = part;
      if (!String(displayText || "").trim()) bubble.hidden = true;
      body.appendChild(bubble);
      if (!text) text = bubble;
    });
    if (diagramParts && diagramParts.diagrams.length) {
      diagramParts.diagrams.forEach(function (d, i) {
        body.appendChild(makeDiagramCard(d, i, persona.name, m.id));
      });
    }
    if (m.image_id) {
      var isUserImage = m.role === "user";
      var fig = document.createElement("figure");
      fig.className = "msg-image-card";
      var imgLink = document.createElement("a");
      imgLink.href = "/api/images/" + m.image_id;
      imgLink.target = "_blank";
      imgLink.rel = "noopener";
      imgLink.className = "msg-image-link";
      var imgEl = document.createElement("img");
      imgEl.src = "/api/images/" + m.image_id;
      imgEl.alt = isUserImage ? "你发给角色的图片" : "角色发来的图片";
      imgEl.loading = "lazy";
      imgLink.appendChild(imgEl);
      fig.appendChild(imgLink);
      var imgFoot = document.createElement("a");
      imgFoot.className = "msg-image-download";
      imgFoot.href = "/api/images/" + m.image_id;
      imgFoot.download = "跨领域-" + (isUserImage ? "图片-" : "插画-") + m.image_id + ".webp";
      imgFoot.textContent = "下载图片";
      fig.appendChild(imgFoot);
      body.insertBefore(fig, text);
    }
    if (isA) {
      var phoneCard = phoneInspectCardEl(m, persona);
      if (phoneCard) body.appendChild(phoneCard);
      var costEl = messageCostEl(m.cost_cents, m.balance_after_cents);
      if (costEl) body.appendChild(costEl);
      var fileCard = documentFileCardEl(m);
      if (fileCard) body.appendChild(fileCard);
    }
    if (m.edited_at) {
      var edited = document.createElement("div");
      edited.className = "msg-edited";
      edited.textContent = "已编辑";
      body.appendChild(edited);
    }
    wrap.appendChild(body);
    var check = document.createElement("span");
    check.className = "msg-check";
    check.setAttribute("aria-hidden", "true");
    wrap.appendChild(check);
    return wrap;
  }

  function stripPhoneProtocolTags(text) {
    var s = String(text || "");
    s = s.replace(/<\s*phone(?:\s*:\s*|\s+status\s*=\s*["']?|\s*>)\s*(?:allow|deny)\s*(?:\/\s*>|<\s*\/\s*phone\s*>|>)/ig, "");
    s = s.replace(/<\s*\/?\s*phone(?:\s*:[^>]*)?\s*\/?\s*>/ig, "");
    var low = s.toLowerCase();
    var idx = low.lastIndexOf("<phone");
    if (idx >= 0 && low.indexOf(">", idx) < 0 && s.length - idx <= 32) {
      return s.slice(0, idx).replace(/[ \t]+$/, "");
    }
    var lt = low.lastIndexOf("<");
    if (lt >= 0 && s.length - lt <= 7) {
      var frag = low.slice(lt);
      if ("<phone".indexOf(frag) === 0 || "</phone".indexOf(frag) === 0) {
        return s.slice(0, lt);
      }
    }
    return s;
  }

  function phoneInspectCardEl(m, persona) {
    if (!m || m.role !== "assistant" || !m.phone_card || !persona || !persona.id) return null;
    var pName = persona.name || "TA";
    var card = document.createElement("a");
    card.className = "msg-phone-card";
    card.href = "#/phone/" + persona.id;
    card.setAttribute("aria-label", "查看 " + pName + " 的手机");
    card.innerHTML =
      '<span class="msg-phone-card-ico" aria-hidden="true">' +
        sqIcon("phone") +
        '<i class="msg-phone-card-dot"></i>' +
      "</span>" +
      '<span class="msg-phone-card-main">' +
        "<strong>" + esc(pName) + " 的手机</strong>" +
        "<small>已递给你 · 轻点查看锁屏与生活圈</small>" +
      "</span>" +
      '<span class="msg-phone-card-cta">查看 ›</span>';
    return card;
  }

  function messageDisplayText(m) {
    if (!m) return "";
    var raw = (typeof m.translated_content === "string" && m.translated_content)
      ? m.translated_content : (m.content || "");
    return stripPhoneProtocolTags(raw);
  }

  function messageCostEl(cents, balanceAfter) {
    if (typeof cents !== "number" || cents <= 0) return null;
    var el = document.createElement("div");
    el.className = "msg-cost";
    el.textContent = "本轮花费 " + money(cents) +
      (typeof balanceAfter === "number" ? " · 余额剩余 " + money(balanceAfter) : "");
    return el;
  }

  function splitDiagramBlocks(content) {
    var text = String(content || "");
    var re = /```[ \t]*(mermaid|svg)[ \t]*\r?\n([\s\S]*?)```/gi;
    var diagrams = [];
    var pieces = [];
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      pieces.push(text.slice(last, m.index));
      if (m[2].trim()) diagrams.push({ lang: m[1].toLowerCase(), code: m[2].trim() });
      last = re.lastIndex;
    }
    if (!diagrams.length) return null;
    pieces.push(text.slice(last));
    return { text: pieces.join("").replace(/\n{3,}/g, "\n\n").trim(), diagrams: diagrams };
  }

  function splitMessageBubbles(text) {
    var s = String(text || "").replace(/\r\n?/g, "\n").trim();
    if (!s) return [];
    var parts = s.split(/\n[ \t]*\n+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (p) out.push(p);
    }
    return out.length ? out : [s];
  }

  // 0.12.94：每句非中文后面的 <zh>中文译文</zh> 在界面上显示成行内
  // 「（中文译文）」。服务端会存一份纯原文给历史上下文，另存一份展示文本。
  // 这里同时处理流式 chunk 把 <zh> 标签切开的情况。
  function trimPartialZhOpenTail(text) {
    var s = String(text || "");
    var low = s.toLowerCase();
    var idx = low.lastIndexOf("<zh");
    if (idx >= 0 && low.indexOf(">", idx) < 0 && s.length - idx <= 60) return s.slice(0, idx);
    var lt = low.lastIndexOf("<");
    if (lt >= 0) {
      var frag = low.slice(lt);
      if (frag && frag.length < 3 && "<zh".indexOf(frag) === 0) return s.slice(0, lt);
    }
    return s;
  }

  function trimPartialZhClose(text) {
    var s = String(text || "");
    var low = s.toLowerCase();
    var idx = low.lastIndexOf("</zh");
    if (idx >= 0 && !low.slice(idx).includes(">") && /^<\/zh\s*$/.test(low.slice(idx))) return s.slice(0, idx);
    var lt = low.lastIndexOf("<");
    if (lt >= 0) {
      var frag = low.slice(lt);
      if (frag && frag.length < 4 && "</zh".indexOf(frag) === 0) return s.slice(0, lt);
    }
    return s;
  }

  function formatInlineZh(text) {
    var raw = trimPartialZhOpenTail(String(text || ""));
    var re = /<zh(?:\s[^<>\n]{0,40})?>([\s\S]*?)(?:<\/zh\s*>|$)/ig;
    var out = "";
    var pos = 0;
    var m;
    while ((m = re.exec(raw)) !== null) {
      out += raw.slice(pos, m.index);
      var translation = trimPartialZhClose(m[1]).trim();
      if (translation) out += "（" + translation + "）";
      pos = m.index + m[0].length;
    }
    out += raw.slice(pos);
    return out;
  }

  function hasDiagramBlock(content) {
    return /```[ \t]*(?:mermaid|svg)[ \t]*\r?\n[\s\S]*?```/i.test(String(content || ""));
  }

  function chatTokenBudget(text) {
    return /图纸|流程图|思维导图|关系图|工程图|平面图|示意图|svg|mermaid|论文|报告|文档|方案|表格|简历|合同|大纲|文案|总结|计划书|ppt|文章|作文|演讲稿|开题|综述/i
      .test(String(text || "")) ? 2048 : 900;
  }

  function hasMarkdownTable(text) {
    return /(?:^|\n)\s*\|[^\n]*\|\s*\n\s*\|?\s*:?-{2,}/.test(String(text || ""));
  }

  function messageIsDocument(m) {
    if (!m || m.role !== "assistant") return false;
    var c = String(m.content || "");
    if (!c.trim()) return false;
    if (hasMarkdownTable(c)) return true;
    if (/(^|\n)\s*#{1,3}\s+\S/.test(c)) return true;
    if (/(^|\n)\s*(?:\*\*)?(?:摘要|关键词|参考文献|目录|引言|正文|结论)(?:\*\*)?\s*[:：]?/m.test(c)) return true;
    if (c.length >= 1000) return true;
    return false;
  }

  function documentFileCardEl(m) {
    if (!m.id || !messageIsDocument(m)) return null;
    var hasTable = hasMarkdownTable(m.content || "");
    var card = document.createElement("div");
    card.className = "doc-file-card";
    card.innerHTML = '<div class="doc-file-head"><span class="doc-file-mark" aria-hidden="true">文</span>' +
      '<div class="doc-file-title"><strong>文件</strong><small>按这条回复排版，点一下直接下载 · 不收费</small></div></div>' +
      '<div class="doc-file-actions">' +
        '<a class="doc-file-chip" href="/api/messages/' + m.id + '/export?format=docx" download>Word .docx</a>' +
        '<a class="doc-file-chip" href="/api/messages/' + m.id + '/export?format=pdf" download>PDF</a>' +
        (hasTable ? '<a class="doc-file-chip" href="/api/messages/' + m.id + '/export?format=xlsx" download>Excel .xlsx</a>' : "") +
      "</div>";
    var more = document.createElement("button");
    more.type = "button";
    more.className = "doc-file-more";
    more.textContent = hasTable ? "更多格式" : "更多格式";
    more.addEventListener("click", function () { openExportDialog(m); });
    card.appendChild(more);
    return card;
  }

  function openExportDialog(m) {
    var dialog = $("#export-dialog");
    if (!dialog || !m) return;
    var hasTable = hasMarkdownTable(m.content || "");
    function option(fmt, title, sub) {
      return '<a class="export-option" href="/api/messages/' + m.id + '/export?format=' + fmt +
        '" download><strong>' + title + "</strong><small>" + sub + "</small></a>";
    }
    dialog.innerHTML = '<div class="export-sheet">' +
      '<div class="export-head"><p class="eyebrow">导出文件</p>' +
        '<button type="button" class="sheet-close" id="export-close" aria-label="关闭">×</button></div>' +
      "<h2>把这条回复存下来</h2>" +
      '<p class="muted">会按回复里的标题、段落、列表、代码和表格排版。文件立刻下载，<strong>导出不收费</strong>。</p>' +
      '<div class="export-options">' +
        option("docx", "Word 文档 <small>.docx</small>", "可继续编辑，适合论文/报告/文案") +
        option("pdf", "PDF", "排版固定，适合阅读、打印") +
        (hasTable ? option("xlsx", "Excel 表格 <small>.xlsx</small>", "把回复里的表格变成工作表") : "") +
        (hasTable ? option("csv", "CSV 表格", "轻量表格，适合导入别的软件") : "") +
      "</div>" +
      (!hasTable ? '<p class="export-tip">这条回复里没有 Markdown 表格，所以暂不提供 Excel / CSV。</p>' : "") +
      '<p class="export-foot"><button type="button" class="btn btn-ghost" id="export-cancel">关闭</button></p>' +
    "</div>";
    $("#export-close").addEventListener("click", function () { dialog.close(); });
    $("#export-cancel").addEventListener("click", function () { dialog.close(); });
    dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
    Array.prototype.forEach.call(dialog.querySelectorAll(".export-option"), function (a) {
      a.addEventListener("click", function () { setTimeout(function () { dialog.close(); }, 80); });
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function openImageDialog() {
    var chat = state.chat;
    var dialog = $("#image-dialog");
    if (!chat || !dialog) return;
    if (chat.streaming) { showToast("等 TA 把这边说完，再画。"); return; }
    var ta = $("#chat-input");
    var seed = ta && ta.value.trim() ? ta.value.trim() : "";
    function showIt() {
      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else dialog.setAttribute("open", "");
    }
    dialog.innerHTML = '<div class="image-sheet"><div class="export-head"><p class="eyebrow">生成插画</p>' +
      '<button type="button" class="sheet-close" id="image-close" aria-label="关闭">×</button></div>' +
      '<p class="image-hint" id="image-loading">正在加载图片模型…</p></div>';
    $("#image-close").addEventListener("click", function () { dialog.close(); });
    dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
    showIt();
    api("/api/image-models?persona_id=" + encodeURIComponent(chat.personaId)).then(function (catalog) {
      if (!dialog.open) return;
      renderImageDialog(dialog, chat, seed, catalog, showIt);
    }).catch(function (err) {
      var box = $("#image-loading");
      if (box) {
        box.textContent = "图片模型加载失败：" + ((err && err.message) || "请稍后再试。");
        box.className = "image-state";
      }
    });
  }

  function renderImageDialog(dialog, chat, seed, catalog, showIt) {
    var models = (catalog && catalog.models) || [];
    if (!models.length) {
      dialog.innerHTML = '<div class="image-sheet"><div class="export-head"><p class="eyebrow">生成插画</p>' +
        '<button type="button" class="sheet-close" id="image-close" aria-label="关闭">×</button></div>' +
        '<p class="image-state">现在没有可用的图片模型。</p><p class="image-actions"><button type="button" class="btn btn-ghost" id="image-cancel">关闭</button></p></div>';
      $("#image-close").addEventListener("click", function () { dialog.close(); });
      $("#image-cancel").addEventListener("click", function () { dialog.close(); });
      showIt();
      return;
    }
    var source = catalog.mjv9_source || null;
    var modelsById = {};
    models.forEach(function (m) { modelsById[m.id] = m; });
    var chosenModel = modelsById[catalog.default_model] ? catalog.default_model : models[0].id;
    var chosen = null;
    var busy = false;
    var options = models.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(m.name) +
        (m.badge ? " · " + esc(m.badge) : "") + "</option>";
    }).join("");
    dialog.innerHTML = '<div class="image-sheet">' +
      '<div class="export-head"><p class="eyebrow">生成插画 · ' + models.length + ' 个模型可选 · 按张/按次收费</p>' +
        '<button type="button" class="sheet-close" id="image-close" aria-label="关闭">×</button></div>' +
      "<h2>想画什么？</h2>" +
      '<p class="image-charge-note"><strong>收费提醒：</strong>点「确认生成」才按当前所选模型扣一次；失败退回。下方价格是当前实价。聊天里 TA 自动发图用默认的 GPT Image 2.6 · 1K。文档导出和图纸渲染不收费。</p>' +
      '<label class="image-label" for="image-prompt">画面描述</label>' +
      '<textarea id="image-prompt" maxlength="1000" rows="4" placeholder="比如：雨夜的旧书店，暖黄灯光，水彩插画，画面里不要文字"></textarea>' +
      '<label class="image-label" for="image-model-select">图片模型</label>' +
      '<select id="image-model-select" class="image-model-select">' + options + "</select>" +
      '<p class="image-model-note" id="image-model-note"></p>' +
      '<div class="image-size-row" id="image-variants"></div>' +
      '<div id="image-refs-wrap" hidden>' +
        '<label class="image-label" for="image-refs">参考图（可选）</label>' +
        '<textarea id="image-refs" rows="2" maxlength="4000" placeholder="每行一个公网 https 图片直链"></textarea>' +
        '<p class="image-hint" id="image-refs-help"></p>' +
      "</div>" +
      '<p class="image-hint" id="image-mjv9-hint"></p>' +
      '<p class="image-state" id="image-state" role="status"></p>' +
      '<div class="image-actions">' +
        '<button type="button" class="btn btn-ghost" id="image-cancel">取消</button>' +
        '<button type="button" class="btn btn-ink" id="image-go">确认生成</button>' +
      "</div>" +
    "</div>";
    if (seed) $("#image-prompt").value = seed;
    $("#image-model-select").value = chosenModel;
    var go = $("#image-go");
    var stateText = $("#image-state");
    var variantBox = $("#image-variants");
    var refsWrap = $("#image-refs-wrap");
    var refsInput = $("#image-refs");
    var refsHelp = $("#image-refs-help");
    var mjHint = $("#image-mjv9-hint");
    var imageIdem = null;

    function model() { return modelsById[chosenModel] || models[0]; }
    function variantByKey(modelId, key) {
      var m = modelsById[modelId] || models[0];
      for (var i = 0; i < (m.variants || []).length; i++) {
        if (m.variants[i].key === key) return m.variants[i];
      }
      return null;
    }
    function sourceFast() { return !!(source && /_fast$/.test(String(source.variant || ""))); }
    function chooseDefault() {
      var m = model();
      if (m.id === "mj-v9-4k") {
        chosen = source ? (sourceFast() ? "fast" : "normal") : "";
        return;
      }
      chosen = "";
      var preferred = variantByKey(m.id, catalog.default_variant);
      if (preferred) chosen = preferred.key;
      if (!chosen && m.variants && m.variants.length) chosen = m.variants[0].key;
    }
    function selectedVariant() { return chosen ? variantByKey(model().id, chosen) : null; }
    function refsArray() {
      return String(refsInput.value || "").split(/\r?\n/).map(function (x) { return x.trim(); })
        .filter(function (x) { return !!x; });
    }
    function paint() {
      var m = model(), v = selectedVariant();
      $("#image-model-note").textContent = m.note || "";
      variantBox.innerHTML = "";
      var showRefs = m.reference_mode === "images" && Number(m.max_reference_images || 0) > 0;
      refsWrap.hidden = !showRefs;
      if (showRefs) {
        refsHelp.textContent = m.reference_help || "每行一个公网 https 图片直链。";
        refsInput.maxLength = 4000;
      }
      mjHint.textContent = "";
      if (m.id === "mj-v9-4k") {
        if (!source) {
          mjHint.textContent = "还没有可放大的 MJ V9 原图。先用 Midjourney V9 生成一张，再回来用这个 4K 放大。";
          go.disabled = true;
          go.textContent = "确认生成";
          return;
        }
        mjHint.textContent = "将自动使用你最近一张 MJ V9 原图，并按原图档位（" +
          (sourceFast() ? "快速档" : "普通档") + "）放大。原图 #" + source.image_id + "。";
        if (!v) return;
        variantBox.innerHTML = '<button type="button" class="image-size-choice is-current" disabled>' +
          "自动匹配 · " + esc(v.label) + " · " + money(v.price_cents) + "</button>";
      } else {
        (m.variants || []).forEach(function (vv) {
          var b = document.createElement("button");
          b.type = "button"; b.className = "image-size-choice" + (vv.key === chosen ? " is-current" : "");
          b.setAttribute("data-image-variant", vv.key);
          b.disabled = busy;
          b.textContent = vv.label + " · " + money(vv.price_cents);
          b.title = vv.description || "";
          variantBox.appendChild(b);
        });
      }
      go.disabled = !!busy || !selectedVariant();
      if (!selectedVariant()) return;
      var n = Number(m.count_per_request || 1);
      go.textContent = "确认生成" + (n > 1 ? " " + n + " 张" : "") + " · " + money(selectedVariant().price_cents);
    }
    chooseDefault(); paint();
    $("#image-model-select").addEventListener("change", function () {
      chosenModel = this.value;
      chooseDefault(); paint();
    });
    variantBox.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("[data-image-variant]") : null;
      if (!b || busy) return;
      chosen = b.getAttribute("data-image-variant"); paint();
    });
    $("#image-close").addEventListener("click", function () { dialog.close(); });
    $("#image-cancel").addEventListener("click", function () { dialog.close(); });
    dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
    go.addEventListener("click", function () {
      if (busy) return;
      var prompt = $("#image-prompt").value.trim();
      if (prompt.length < 2) { showToast("先写一下要画什么。"); return; }
      var m = model(), v = selectedVariant();
      if (!v) { showToast("先选一个可用的模型档位。"); return; }
      var refs = m.reference_mode === "images" ? refsArray() : [];
      var imageKey = prompt + "\u0000" + m.id + "\u0000" + chosen + "\u0000" + refs.join("\n");
      if (!imageIdem || imageIdem.key !== imageKey) {
        imageIdem = { key: imageKey, id: newClientMessageId() };
      }
      busy = true; paint();
      stateText.textContent = "正在画图，可能要等 20–60 秒……";
      var payload = { prompt: prompt, model: m.id, variant: chosen, request_id: imageIdem.id };
      if (refs.length) payload.images = refs;
      api("/api/personas/" + chat.personaId + "/images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function (d) {
        if (state.user && typeof d.balance_cents === "number") state.user.balance_cents = d.balance_cents;
        dialog.close();
        if (state.chat !== chat) return null;
        return api(chatMessagesPath(chat.personaId, chatSnapshotLimit(chat))).then(function (fresh) {
          if (state.chat !== chat) return;
          chat.messages = (fresh && fresh.messages) || [];
          chat.messageTotal = Number((fresh && fresh.message_total) != null
            ? fresh.message_total : chat.messages.length);
          chat.hasOlder = !!(fresh && fresh.has_more_messages);
          rebuildThread();
          scrollBottom($("#chat-scroll"));
          var made = (d.image_ids && d.image_ids.length) ? d.image_ids.length : 1;
          showToast("画好了" + (made > 1 ? " · " + made + " 张" : "") + " · 本轮 " +
            money(d.cost) + " · 余额 " + money(d.balance_cents), 5200);
        });
      }).catch(function (err) {
        busy = false; paint();
        var msg = (err && err.message) || "没画出来，再试一次。";
        stateText.textContent = msg;
        showToast(msg, 5200);
      });
    });
    showIt();
    setTimeout(function () { var t = $("#image-prompt"); if (t) t.focus(); }, 80);
  }

  var _mermaidPromise = null;
  var _mermaidSeq = 0;

  function ensureMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (_mermaidPromise) return _mermaidPromise;
    _mermaidPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/static/mermaid.min.js?v=0.12.0";
      s.async = true;
      s.onload = function () {
        if (!window.mermaid) { reject(new Error("图纸渲染器没加载出来")); return; }
        try {
          window.mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            suppressErrorRendering: true,
            theme: "base",
            fontFamily: getComputedStyle(document.body).fontFamily,
            themeVariables: {
              primaryColor: "#e4ebdf",
              primaryTextColor: "#24352b",
              primaryBorderColor: "#91a393",
              lineColor: "#7d8e81",
              secondaryColor: "#f4e7da",
              tertiaryColor: "#fbf8f0",
              fontFamily: getComputedStyle(document.body).fontFamily
            },
            flowchart: { htmlLabels: false, useMaxWidth: true }
          });
        } catch (e) {}
        resolve(window.mermaid);
      };
      s.onerror = function () { reject(new Error("图纸渲染器没加载出来")); };
      document.head.appendChild(s);
    });
    return _mermaidPromise;
  }

  function svgDimensions(svg) {
    var vb = /viewBox\s*=\s*["']([^"']+)["']/i.exec(String(svg || ""));
    if (vb) {
      var nums = vb[1].trim().split(/[\s,]+/).map(Number);
      if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) return { w: nums[2], h: nums[3] };
    }
    var wm = /<svg[^>]*\bwidth\s*=\s*["']([0-9.]+)/i.exec(String(svg || ""));
    var hm = /<svg[^>]*\bheight\s*=\s*["']([0-9.]+)/i.exec(String(svg || ""));
    return { w: wm ? parseFloat(wm[1]) : 800, h: hm ? parseFloat(hm[1]) : 600 };
  }

  function svgDataURL(svg) {
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(String(svg || ""));
  }

  function downloadBlobFile(filename, blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1800);
  }

  function svgToPngBlob(svg, callback) {
    var dim = svgDimensions(svg);
    var img = new Image();
    img.onload = function () {
      try {
        var scale = Math.min(2, 2400 / Math.max(dim.w, dim.h));
        var cw = Math.max(1, Math.round(dim.w * scale));
        var ch = Math.max(1, Math.round(dim.h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fbf8f0";
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        canvas.toBlob(function (blob) {
          if (blob) callback(null, blob);
          else callback(new Error("PNG 导出失败"));
        }, "image/png");
      } catch (e) { callback(e); }
    };
    img.onerror = function () { callback(new Error("这张图转成 PNG 失败")); };
    img.src = svgDataURL(svg);
  }

  function makeDiagramCard(diagram, index, personaName, messageId) {
    var card = document.createElement("section");
    card.className = "diagram-card";
    card.dataset.lang = diagram.lang;
    card.dataset.code = diagram.code;
    card.dataset.base = (personaName || "角色") + "-图纸-" + (index + 1);
    card.innerHTML = '<div class="diagram-head"><span class="diagram-tag">图纸</span>' +
      '<span class="diagram-kind">' + (diagram.lang === "mermaid" ? "结构图" : "示意图") + "</span></div>" +
      '<div class="diagram-body">正在画图…</div>' +
      '<div class="diagram-actions" hidden>' +
        '<button type="button" class="diagram-btn" data-diagram-dl="png">下载 PNG</button>' +
        '<button type="button" class="diagram-btn" data-diagram-dl="svg">下载 SVG</button>' +
      "</div>";
    card.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-diagram-dl]") : null;
      if (!b || !card._svg) return;
      var base = String(card.dataset.base || "图纸").replace(/[\\/:*?"<>|]+/g, " ");
      if (b.getAttribute("data-diagram-dl") === "svg") {
        downloadBlobFile(base + ".svg", new Blob([card._svg], { type: "image/svg+xml;charset=utf-8" }));
      } else {
        svgToPngBlob(card._svg, function (err, blob) {
          if (err || !blob) showToast("PNG 导出失败，先试试下载 SVG。");
          else downloadBlobFile(base + ".png", blob);
        });
      }
    });
    return card;
  }

  function finishDiagram(card, svgText) {
    card._svg = svgText;
    var actions = card.querySelector(".diagram-actions");
    if (actions) actions.hidden = false;
  }

  function diagramError(card, err) {
    var body = card.querySelector(".diagram-body");
    if (!body) return;
    body.textContent = "这张图没画出来：" + ((err && err.message) || "格式有误");
  }

  function hydrateDiagrams(root) {
    Array.prototype.forEach.call(root.querySelectorAll(".diagram-card"), function (card) {
      if (card.dataset.mounted === "1") return;
      card.dataset.mounted = "1";
      var code = card.dataset.code || "";
      var body = card.querySelector(".diagram-body");
      if (card.dataset.lang === "svg") {
        if (!/<svg[\s>]/i.test(code)) { diagramError(card, new Error("没有找到完整的 SVG")); return; }
        body.innerHTML = "";
        var img = document.createElement("img");
        img.className = "diagram-image";
        img.alt = "图纸";
        img.src = svgDataURL(code);
        body.appendChild(img);
        finishDiagram(card, code);
        return;
      }
      ensureMermaid().then(function (m) {
        var id = "kyMermaid" + (++_mermaidSeq);
        return Promise.resolve(m.render(id, code)).then(function (res) {
          var svg = res && res.svg ? res.svg : String(res || "");
          if (!/<svg[\s>]/i.test(svg)) throw new Error("没有画出图形");
          body.innerHTML = svg;
          finishDiagram(card, svg);
        });
      }).catch(function (err) { diagramError(card, err); });
    });
  }

  function setChatTyping(on) {
    var typing = $("#chat-typing");
    var roleLine = document.querySelector(".chat-header .who-text small");
    if (!typing || !roleLine) return;
    typing.hidden = !on;
    roleLine.hidden = !!on;
  }

  function loadOlderMessages(chat) {
    if (!chat || chat.loadingOlder || !chat.hasOlder) return;
    var msgs = chat.messages || [];
    if (!msgs.length) return;
    chat.loadingOlder = true;
    var scroller = $("#chat-scroll");
    var oldHeight = scroller ? scroller.scrollHeight : 0;
    var oldTop = scroller ? scroller.scrollTop : 0;
    var btn = $("#chat-load-older");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "正在加载更早的消息……";
    }
    api(chatMessagesPath(chat.personaId, CHAT_PAGE_SIZE, msgs[0].id)).then(function (fresh) {
      if (state.chat !== chat) return;
      chat.messages = mergeChatMessages((fresh && fresh.messages) || [], chat.messages || []);
      chat.hasOlder = !!(fresh && fresh.has_more_messages);
      if (fresh && fresh.message_total != null && isFinite(Number(fresh.message_total))) {
        chat.messageTotal = Math.max(Number(fresh.message_total), chat.messages.length);
      }
      chat.loadingOlder = false;
      rebuildThread();
      if (scroller) scroller.scrollTop = scroller.scrollHeight - oldHeight + oldTop;
    }).catch(function () {
      if (state.chat !== chat) return;
      chat.loadingOlder = false;
      var b = $("#chat-load-older");
      if (b) {
        b.disabled = false;
        b.textContent = "加载更早的消息";
      }
      showToast("更早的消息没加载出来，再试一次。", 3600);
    });
  }

  function rebuildThread() {
    var chat = state.chat;
    var thread = $("#chat-thread");
    if (!chat || !thread) return;
    thread.innerHTML = "";
    if (chat.hasOlder) {
      var olderBtn = document.createElement("button");
      olderBtn.type = "button";
      olderBtn.id = "chat-load-older";
      olderBtn.className = "btn btn-ghost chat-load-older";
      olderBtn.disabled = !!chat.loadingOlder;
      olderBtn.textContent = chat.loadingOlder ? "正在加载更早的消息……" : "加载更早的消息";
      thread.appendChild(olderBtn);
    }
    var msgs = chat.messages || [];
    msgs.forEach(function (m) { thread.appendChild(messageEl(m, chat.persona)); });
    (chat.pendingSends || []).forEach(function (pendingText) {
      var pendingEl = messageEl({ role: "user", content: pendingText }, chat.persona);
      pendingEl.classList.add("msg-pending");
      thread.appendChild(pendingEl);
    });
    if (!msgs.length && !(chat.pendingSends || []).length) {
      var empty = document.createElement("p");
      empty.className = "chat-empty";
      empty.textContent = "还没开口。跟 TA 说第一句话吧。";
      thread.appendChild(empty);
    }
    applyChatAppearance();
    updateSelectionUI();
    hydrateDiagrams(thread);
    syncSidebarFromChat();
    if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
      window.KYQQMobile.decorateChatMessages(chat);
      window.KYQQMobile.applyThemeVars();
    }
  }

  function syncSidebarFromChat() {
    var chat = state.chat;
    if (!chat || !chat.persona || !chat.personaId || !state.personas) return;
    var item = state.personas.filter(function (p) {
      return Number(p.id) === Number(chat.personaId);
    })[0];
    if (!item) return;
    var msgs = chat.messages || [];
    var total = Math.max(Number(chat.messageTotal || 0), msgs.length);
    item.message_count = total;
    if (msgs.length) {
      var last = msgs[msgs.length - 1];
      var preview = String(last.content || "").replace(/\s+/g, " ").trim();
      if (preview) item.last_content = preview.slice(0, 90);
      item.updated_at = last.created_at || Math.floor(Date.now() / 1000);
    }
    markChatRead(chat.personaId, total);
    renderRosterArea();
  }

  function scrollBottom(scroller) {
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  function nearBottom(scroller) {
    if (!scroller) return true;
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  }

  function autoGrow(ta) {
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 160) + "px";
  }

  var CHAT_BG_PRESETS = ["mist", "peach", "sea", "starry", "meadow"];

  function applyChatAppearance() {
    var chat = state.chat;
    var page = $(".chat-page");
    var scroller = $("#chat-scroll");
    if (!chat || !page || !scroller) return;
    var theme = CHAT_THEMES[chatThemeKey(chat.persona)] || CHAT_THEMES.ocean;
    if (currentTheme() === "dark") {
      var darkTheme = CHAT_THEMES_DARK[chatThemeKey(chat.persona)];
      if (darkTheme) theme = darkTheme;
    }
    page.style.setProperty("--bubble-me", theme.meBg);
    page.style.setProperty("--bubble-me-2", theme.meDeep);
    page.style.setProperty("--bubble-me-ink", theme.meInk);
    page.style.setProperty("--bubble-ai", theme.aiBg);
    page.style.setProperty("--bubble-ai-ink", theme.aiInk);
    CHAT_BG_PRESETS.forEach(function (key) { scroller.classList.remove("bg-" + key); });
    scroller.style.backgroundImage = "";
    scroller.style.backgroundSize = "";
    scroller.style.backgroundPosition = "";
    var app = chat.persona.appearance || {};
    if (app.background_image && safeImageURL(app.background_image)) {
      scroller.style.backgroundImage =
        'linear-gradient(' + (currentTheme() === "dark" ? 'rgba(25,25,25,.86), rgba(25,25,25,.86)' : 'rgba(248,249,246,.88), rgba(248,249,246,.88)') +
        '), url("' + app.background_image + '")';
      scroller.style.backgroundSize = "cover";
      scroller.style.backgroundPosition = "center";
    } else if (app.background_preset && CHAT_BG_PRESETS.indexOf(app.background_preset) >= 0) {
      scroller.classList.add("bg-" + app.background_preset);
    }
  }

  function selectedMessages() {
    var chat = state.chat;
    if (!chat) return [];
    var sel = chat.selected || {};
    return (chat.messages || []).filter(function (m) {
      return m.id && sel[String(m.id)];
    });
  }

  function updateSelectionUI() {
    var chat = state.chat;
    var page = $(".chat-page");
    var thread = $("#chat-thread");
    var bar = $("#multi-bar");
    if (!chat || !page || !thread || !bar) return;
    var yes = !!chat.selecting;
    page.classList.toggle("selecting", yes);
    thread.classList.toggle("selecting", yes);
    bar.hidden = !yes;
    var nodes = thread.querySelectorAll(".msg");
    var sel = chat.selected || {};
    var count = 0;
    Array.prototype.forEach.call(nodes, function (node) {
      var on = !!node.dataset.id && !!sel[node.dataset.id];
      node.classList.toggle("is-selected", on);
      node.setAttribute("aria-selected", on ? "true" : "false");
      if (on) count++;
    });
    var countEl = $("#multi-count");
    if (countEl) countEl.textContent = "已选 " + count + " 条";
    ["multi-copy", "multi-export", "multi-delete"].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = !count;
    });
    var multiEdit = document.getElementById("multi-edit");
    if (multiEdit) multiEdit.disabled = count !== 1;
  }

  function startSelection(initialId) {
    if (!state.chat) return;
    state.chat.selecting = true;
    state.chat.selected = {};
    if (initialId) state.chat.selected[String(initialId)] = true;
    updateSelectionUI();
  }

  function stopSelection() {
    if (!state.chat) return;
    state.chat.selecting = false;
    state.chat.selected = {};
    updateSelectionUI();
  }

  function toggleSelection(id) {
    if (!state.chat || !state.chat.selecting) return;
    var key = String(id);
    if (state.chat.selected[key]) delete state.chat.selected[key];
    else state.chat.selected[key] = true;
    updateSelectionUI();
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy") ? resolve() : reject(new Error("copy failed")); }
      catch (e) { reject(e); }
      finally { ta.remove(); }
    });
  }

  function compressImageFile(file, maxSide, square, quality) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error("还没选图片。")); return; }
      if (file.size > 12 * 1024 * 1024) { reject(new Error("图片太大了（最多 12 MB）。")); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) throw new Error("empty");
            var sx = 0, sy = 0, sw = w, sh = h;
            if (square) {
              var side = Math.min(w, h);
              sx = (w - side) / 2;
              sy = (h - side) / 2;
              sw = sh = side;
            }
            var scale = Math.min(1, maxSide / Math.max(sw, sh));
            var cw = Math.max(1, Math.round(sw * scale));
            var ch = Math.max(1, Math.round(sh * scale));
            var canvas = document.createElement("canvas");
            canvas.width = cw;
            canvas.height = ch;
            var ctx = canvas.getContext("2d");
            ctx.fillStyle = "#f2ede1";
            ctx.fillRect(0, 0, cw, ch);
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
            var out = canvas.toDataURL("image/webp", quality || 0.86);
            if (out.indexOf("data:image/webp") !== 0) {
              out = canvas.toDataURL("image/jpeg", quality || 0.86);
            }
            resolve(out);
          } catch (e) {
            reject(new Error("这张图片没处理成功，换一张试试。"));
          }
        };
        img.onerror = function () { reject(new Error("这好像不是图片。")); };
        img.src = String(reader.result || "");
      };
      reader.onerror = function () { reject(new Error("这个文件读不出来。")); };
      reader.readAsDataURL(file);
    });
  }

  function exportSelectedMessages() {
    var chat = state.chat;
    var list = selectedMessages();
    if (!chat || !list.length) return;
    var lines = ["跨领域 · " + chat.persona.name, ""];
    list.forEach(function (m) {
      lines.push((m.role === "user" ? "我" : chat.persona.name) + "：" + messageDisplayText(m));
      lines.push("");
    });
    var blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "跨领域-" + String(chat.persona.name || "角色").replace(/[\\/:*?"<>|]/g, "_") + "-聊天节选.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast("已导出 " + list.length + " 条。");
  }

  var CHAT_CACHE_TTL = 5 * 60 * 1000;
  // 0.12.193：跨境链路慢，后台预热 6 个角色（每个 80 条）会和首屏/发消息抢带宽；
  // 减到 4 个，弱网时整个跳过。
  var CHAT_PREFETCH_LIMIT = 4;
  var CHAT_PREFETCH_CONCURRENCY = 2;
  var CHAT_PAGE_SIZE = 80;
  var CHAT_PAGE_FETCH_MAX = 1000;

  function chatDetailPath(pid) {
    return "/api/personas/" + pid + "?message_limit=" + CHAT_PAGE_SIZE + "&omit_source=1";
  }

  function chatMessagesPath(pid, limit, beforeId) {
    var n = Math.max(1, Math.min(CHAT_PAGE_FETCH_MAX, Number(limit) || CHAT_PAGE_SIZE));
    var path = "/api/personas/" + pid + "/messages?limit=" + n;
    if (beforeId) path += "&before_id=" + encodeURIComponent(beforeId);
    return path;
  }

  function chatSnapshotLimit(chat) {
    var n = Math.max(CHAT_PAGE_SIZE, ((chat && chat.messages) || []).length + 20);
    return Math.min(CHAT_PAGE_FETCH_MAX, n);
  }

  function mergeChatMessages(oldMsgs, newMsgs) {
    var out = (oldMsgs || []).slice();
    var seen = {};
    out.forEach(function (m) {
      if (m && m.id != null) seen[String(m.id)] = 1;
    });
    (newMsgs || []).forEach(function (m) {
      if (!m) return;
      if (m.id != null && seen[String(m.id)]) return;
      if (m.id != null) seen[String(m.id)] = 1;
      out.push(m);
    });
    return out;
  }

  function chatCacheEntry(pid) {
    var entry = state.chatCache[String(pid)];
    if (!entry || Date.now() - entry.at > CHAT_CACHE_TTL) return null;
    return entry;
  }

  function resetChatCache() {
    snapshotClearAll(); // 换账号 / 登录 / 退出：不能把上一个人的快照拿出来
    snapshotLocked = false;
    state.chatCacheEpoch += 1;
    state.chatCache = {};
    state.chatCacheGen = {};
    state.chatPrefetching = {};
    state.chatSending = {};
    state.chatDataGen = {};
    state.personas = [];
    state.personasLoaded = false;
    state.worlds = [];
    state.worldsLoaded = false;
    // 换账号 / 登录 / 退出时，首屏预取里还没用掉的响应也一并丢掉，不能跨登录态复用。
    window.__kliyuBootPrefetch = {};
    cancelChatWarm();
  }

  function cancelChatWarm() {
    state.chatWarmSeq += 1;
    state.chatWarmRunning = false;
    if (state.chatWarmTimer) {
      clearTimeout(state.chatWarmTimer);
      state.chatWarmTimer = 0;
    }
    if (state.chatWarmAbort) {
      try { state.chatWarmAbort.abort(); } catch (e) {}
      state.chatWarmAbort = null;
    }
  }

  function invalidateChatCache(pid) {
    var key = String(pid);
    state.chatCacheGen[key] = (state.chatCacheGen[key] || 0) + 1;
    delete state.chatCache[key];
    delete state.chatPrefetching[key];
  }

  function rememberActiveChat() {
    var chat = state.chat;
    if (!chat || !chat.persona || !chat.personaId) return;
    // 发消息/重生成还在路上时，chat.messages 不是服务端的完整快照。
    // 这时千万别把它写进 5 分钟内存缓存；否则切回来只看见发消息之前的旧列表。
    if (chat.streaming || state.chatSending[String(chat.personaId)]) {
      invalidateChatCache(chat.personaId);
      return;
    }
    var total = Math.max(Number(chat.messageTotal || 0), (chat.messages || []).length);
    markChatRead(chat.personaId, total);
    state.chatCache[String(chat.personaId)] = {
      persona: chat.persona,
      messages: (chat.messages || []).slice(),
      at: Date.now(),
      messageTotal: total,
      hasOlder: !!chat.hasOlder
    };
  }

  function ensureRosterTabFor(pid) {
    if (state.rosterTab === "multi" && state.keepMultiTabOnce) {
      state.keepMultiTabOnce = false;
      return;
    }
    var item = (state.personas || []).filter(function (p) {
      return Number(p.id) === Number(pid);
    })[0];
    if (!item) return;
    var visible = rosterTabItems(state.personas, state.rosterTab).some(function (p) {
      return Number(p.id) === Number(pid);
    });
    if (!visible) state.rosterTab = item.type === "story" ? "story" : "companion";
  }

  function fetchChatDetail(pid, opts) {
    var key = String(pid);
    var epoch = state.chatCacheEpoch;
    var gen = state.chatCacheGen[key] || 0;
    if (state.chatPrefetching[key]) return state.chatPrefetching[key];
    var req = api(chatDetailPath(pid), opts || undefined).then(function (data) {
      if (epoch === state.chatCacheEpoch && state.chatPrefetching[key] === req) {
        delete state.chatPrefetching[key];
      }
      // 请求在路上时如果这条会话发过/收过新消息，别把旧快照写回缓存。
      if (epoch === state.chatCacheEpoch && gen === (state.chatCacheGen[key] || 0)) {
        state.chatCache[key] = {
          persona: data.persona,
          messages: data.messages || [],
          at: Date.now(),
          messageTotal: Number(data.message_total != null
            ? data.message_total : (data.messages || []).length),
          hasOlder: !!data.has_more_messages
        };
      }
      return data;
    }, function (err) {
      if (epoch === state.chatCacheEpoch && state.chatPrefetching[key] === req) {
        delete state.chatPrefetching[key];
      }
      throw err;
    });
    state.chatPrefetching[key] = req;
    return req;
  }

  function prefetchChatDetail(pid) {
    var key = String(pid);
    if (state.chat && Number(state.chat.personaId) === Number(pid)) return;
    if (chatCacheEntry(pid) || state.chatPrefetching[key]) return;
    fetchChatDetail(pid).catch(function () {});
  }

  function warmChatCache(activePid) {
    if (state.chatWarmRunning) return;
    var conn = navigator.connection || {};
    if (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "")) return;
    // 0.12.193：弱网不预热；先让当前聊天流畅。拿不到 downlink 时照旧。
    if (typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < 3) return;
    var ids = (state.personas || []).filter(function (p) {
      return Number(p.id) !== Number(activePid) && !chatCacheEntry(p.id);
    }).slice(0, CHAT_PREFETCH_LIMIT).map(function (p) { return p.id; });
    if (!ids.length) return;
    var queue = ids.slice();
    var workers = 0;
    state.chatWarmRunning = true;
    var run = ++state.chatWarmSeq;
    var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
    state.chatWarmAbort = controller;
    var signal = controller ? controller.signal : null;
    function next() {
      if (run !== state.chatWarmSeq) return;
      while (workers < CHAT_PREFETCH_CONCURRENCY && queue.length) {
        var id = queue.shift();
        if (chatCacheEntry(id) || state.chatPrefetching[String(id)]) continue;
        workers++;
        fetchChatDetail(id, signal ? { signal: signal, priority: "low" } : { priority: "low" }).catch(function () {}).then(function () {
          if (run !== state.chatWarmSeq) return;
          workers--;
          next();
        });
      }
      if (!workers && !queue.length) {
        state.chatWarmRunning = false;
        state.chatWarmAbort = null;
      }
    }
    next();
  }

  function scheduleChatWarm(activePid) {
    if (state.chatWarmTimer) clearTimeout(state.chatWarmTimer);
    state.chatWarmTimer = setTimeout(function () {
      state.chatWarmTimer = 0;
      warmChatCache(activePid);
    }, 700);
  }

  function paintChat(pid, data, seq, listScroll) {
    if (seq !== state.renderSeq) return;
    var messages = data.messages || [];
    var messageTotal = Number(data.message_total != null ? data.message_total : messages.length);
    if (!isFinite(messageTotal) || messageTotal < 0) messageTotal = messages.length;
    messageTotal = Math.max(messageTotal, messages.length);
    var item = (state.personas || []).filter(function (p) {
      return Number(p.id) === Number(pid);
    })[0];
    if (item) item.message_count = Math.max(Number(item.message_count || 0), messageTotal);
    markChatRead(pid, messageTotal);
    state.chat = {
      personaId: pid,
      persona: data.persona,
      messages: messages,
      messageTotal: messageTotal,
      hasOlder: !!data.has_more_messages,
      streaming: false,
      selecting: false,
      selected: {},
      pendingSends: [],
      attachment: null
    };
    if (data.chat_busy) {
      state.chat.awaitingReply = true;
      // 沿用现有「回复中」保护：等迟到的回复期间不能改/删/重生成/再发。
      state.chat.streaming = true;
    }
    ensureRosterTabFor(pid);
    rememberPersonaId(pid);
    app.innerHTML = chatShellHTML(data.persona);
    rebuildThread();
    wireRosterArea();
    wireChat();
    updateTranslateButton();
    paintComposerAttachment(state.chat);
    var list = document.getElementById("conversation-list");
    if (list) list.scrollTop = listScroll || 0;
    scrollBottom($("#chat-scroll"));
    loadModels().then(updateModelButton).catch(function () {});
    scheduleChatWarm(pid);
    if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
      window.KYQQMobile.ensureUserData(function () {
        window.KYQQMobile.enhanceChatView(state.chat);
      });
    }
    if (state.chat.awaitingReply) resumeChatWatch(state.chat, true);
    window.__kliyuRefreshChat = function (targetPid) {
      if (state.chat && Number(state.chat.personaId) === Number(targetPid)) {
        refreshChatFromServer(targetPid);
      }
    };
    var proactivePersona = data.persona;
    var proactiveBtn = $("#proactive-btn");
    if (proactiveBtn && window.KliyuProactive && proactivePersona) {
      proactiveBtn.addEventListener("click", function () {
        window.KliyuProactive.openSettingsModal(proactivePersona);
      });
    }
    if (window.KliyuProactive && proactivePersona) {
      var userMsgCnt = (messages || []).filter(function (x) { return x && x.role === "user"; }).length;
      if (userMsgCnt >= 3) {
        setTimeout(function () {
          if (state.chat && Number(state.chat.personaId) === Number(proactivePersona.id)) {
            window.KliyuProactive.maybeShowSoftPrompt(proactivePersona, userMsgCnt);
          }
        }, 1200);
      }
    }
  }

  function stopChatWatch(chat) {
    if (!chat) return;
    if (chat.watchTimer) {
      clearTimeout(chat.watchTimer);
      chat.watchTimer = 0;
    }
    chat.watchUntil = 0;
  }

  function queueChatWatch(chat, delay) {
    if (!chat || state.chat !== chat || !chat.awaitingReply) return;
    if (chat.watchTimer) clearTimeout(chat.watchTimer);
    chat.watchTimer = setTimeout(function () {
      chat.watchTimer = 0;
      if (state.chat !== chat || !chat.awaitingReply) return;
      if (chat.watchUntil && Date.now() > chat.watchUntil) {
        chat.awaitingReply = false;
        chat.streaming = false;
        setChatTyping(false);
        return;
      }
      var seq = (chat.syncSeq || 0) + 1;
      chat.syncSeq = seq;
      var all = chat.messages || [];
      var afterId = all.length ? Number(all[all.length - 1].id || 0) : 0;
      api("/api/personas/" + chat.personaId + "/messages?after_id=" + afterId).then(function (fresh) {
        if (state.chat !== chat || chat.syncSeq !== seq) return;
        fresh = fresh || {};
        fresh.messages = mergeChatMessages(chat.messages || [], fresh.messages || []);
        fresh.has_more_messages = !!chat.hasOlder;
        applyChatSnapshot(chat, fresh);
      }).catch(function () {
        if (state.chat !== chat || chat.syncSeq !== seq) return;
        queueChatWatch(chat, 2500);
      });
    }, delay || 1300);
  }

  function applyChatSnapshot(chat, fresh) {
    var msgs = (fresh && fresh.messages) || [];
    var old = chat.messages || [];
    var lastOld = old.length ? old[old.length - 1].id : undefined;
    var lastNew = msgs.length ? msgs[msgs.length - 1].id : undefined;
    var changed = old.length !== msgs.length || lastOld !== lastNew;
    chat.messages = msgs;
    if (fresh && fresh.message_total != null && isFinite(Number(fresh.message_total))) {
      chat.messageTotal = Math.max(Number(fresh.message_total), msgs.length);
    } else {
      chat.messageTotal = Math.max(Number(chat.messageTotal || 0), msgs.length);
    }
    if (fresh && typeof fresh.has_more_messages === "boolean") {
      chat.hasOlder = fresh.has_more_messages;
    }
    chat.awaitingReply = !!(fresh && fresh.chat_busy);
    chat.streaming = chat.awaitingReply;
    if (!chat.awaitingReply && chat.failedRetryText) {
      var tail = msgs[msgs.length - 1];
      var beforeTail = msgs[msgs.length - 2];
      var savedRetry = chat.failedRetryText;
      var input = $("#chat-input");
      if (tail && tail.role === "assistant" && beforeTail && beforeTail.role === "user" &&
          String(beforeTail.content || "") === savedRetry) {
        if (input && input.value.trim() === savedRetry) {
          input.value = "";
          autoGrow(input);
        }
      } else if (input && input.value.trim() === "" && tail && tail.role === "user" &&
                 String(tail.content || "") === savedRetry) {
        // 等完发现上游确实失败：把原文还给输入框，玩家一点发送就能复用同一条重试。
        input.value = savedRetry;
        autoGrow(input);
      }
      chat.failedRetryText = "";
    }
    if (changed) {
      rebuildThread();
      scrollBottom($("#chat-scroll"));
    }
    if (chat.awaitingReply) {
      if (!chat.watchUntil) chat.watchUntil = Date.now() + 8 * 60 * 1000;
      setChatTyping(true);
      queueChatWatch(chat, 1300);
    } else {
      chat.watchUntil = 0;
      setChatTyping(false);
    }
  }

  function resumeChatWatch(chat, busy) {
    if (!chat) return;
    stopChatWatch(chat);
    chat.awaitingReply = !!busy;
    if (state.chat !== chat) return;
    if (busy) {
      chat.watchUntil = Date.now() + 8 * 60 * 1000;
      chat.streaming = true;
      setChatTyping(true);
      queueChatWatch(chat, 900);
    } else {
      chat.streaming = false;
      setChatTyping(false);
    }
  }

  function refreshChatFromServer(pid) {
    var chat = state.chat;
    if (!chat || Number(chat.personaId) !== Number(pid) || !chat.persona) return Promise.resolve(false);
    stopChatWatch(chat);
    var seq = (chat.syncSeq || 0) + 1;
    chat.syncSeq = seq;
    return api(chatMessagesPath(pid, chatSnapshotLimit(chat))).then(function (fresh) {
      if (state.chat !== chat || chat.syncSeq !== seq) return false;
      applyChatSnapshot(chat, fresh);
      return true;
    }).catch(function () { return false; });
  }

  function renderChat(pid) {
    var seq = ++state.renderSeq;
    var list = document.getElementById("conversation-list");
    var listScroll = list ? list.scrollTop : 0;
    var cached = chatCacheEntry(pid);
    var cachedItem = (state.personas || []).filter(function (p) {
      return Number(p.id) === Number(pid);
    })[0];
    // 上一次请求还在服务端生成时，旧缓存里没有刚发的消息（也没有回复）。
    // 必须等真实接口返回；不能把缓存当成最新会话。
    if (state.chatSending[String(pid)]) cached = null;
    if (cached && cachedItem &&
        Number(cachedItem.message_count || 0) > Number(cached.messageTotal || cached.messages.length)) {
      cached = null;
    }
    if (cached) {
      paintChat(pid, {
        persona: cached.persona,
        messages: cached.messages,
        message_total: cached.messageTotal,
        has_more_messages: cached.hasOlder
      }, seq, listScroll);
      return;
    }
    state.chat = { personaId: pid, persona: null, messages: [], streaming: false,
      selecting: false, selected: {}, pendingSends: [], attachment: null };
    ensureRosterTabFor(pid);
    var hasList = (state.personas || []).length > 0;
    if (hasList) {
      app.innerHTML = '<div class="sq-app is-chat">' + sidebarHTML(pid) +
        '<div class="sq-main"><div class="loading sq-main-loading">正在打开对话……</div></div></div>';
      wireRosterArea();
    } else {
      app.innerHTML = '<div class="loading">正在打开对话……</div>';
    }
    var listReq = hasList ? Promise.resolve(true) : api("/api/personas").then(function (d) {
      state.personas = (d && d.items) || [];
      state.personasLoaded = true;
      return true;
    }).catch(function () { return false; });
    var dataGenAtStart = state.chatDataGen[String(pid)] || 0;
    Promise.all([fetchChatDetail(pid), listReq]).then(function (results) {
      if (seq !== state.renderSeq) return;
      paintChat(pid, results[0], seq, listScroll);
      // 加载详情期间刚好有一条发送收尾：刚才拿到的快照可能还是旧的，补拉一次。
      if ((state.chatDataGen[String(pid)] || 0) !== dataGenAtStart) {
        refreshChatFromServer(pid);
      }
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "这个角色不存在。");
    });
  }

  function renderMemory(pid) {
    ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas/" + pid + "/memory").then(function (data) {
      var name = (data.persona && data.persona.name) || "TA";
      var mem = data.memory || null;
      var has = mem && (mem.summary || mem.state || (mem.facts && mem.facts.length));
      var memHTML = "";
      if (has) {
        memHTML = '<div class="memory-blocks">' +
          (mem.summary ? '<div class="memory-block"><h2>故事与关系</h2><p>' + esc(mem.summary) + "</p></div>" : "") +
          (mem.state ? '<div class="memory-block"><h2>当前状态</h2><p>' + esc(mem.state) + "</p></div>" : "") +
          (mem.facts && mem.facts.length
            ? '<div class="memory-block"><h2>长期事实</h2><ul class="memory-facts">' +
              mem.facts.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") +
              "</ul></div>"
            : "") +
        "</div>" +
        '<p class="muted small">上次整理：' + esc(timeText(mem.updated_at)) + "</p>";
      } else {
        memHTML = '<p class="memory-empty">还没有长期记忆。聊几句，TA 会自己记下来；也可以把其他平台的旧对话导入。</p>';
      }
      app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
        '<main class="auth-main"><section class="auth-card memory-card">' +
          '<p class="eyebrow">记忆 · ' + esc(name) + "</p>" +
          "<h1>TA 记得你们。</h1>" +
          '<p class="lede">每次聊天都会读这张记忆卡。聊得再久，也会把旧事整理进来。</p>' +
          memHTML +
          '<section class="memory-import-card">' +
            "<h2>导入其他平台的旧对话</h2>" +
            '<p class="muted small">支持 .txt / .md / .json / .jsonl / .docx / .zip，单个文件 24 MB 以内。只保存整理后的长期记忆，原文件不会保存。' +
              '10 MB 的旧对话会自动分段整理，可能要等几分钟，请不要关闭页面。</p>' +
            '<div class="memory-actions">' +
              '<button type="button" class="btn btn-ghost" id="mem-file-btn">选择对话文件</button>' +
              '<input type="file" id="mem-file-input" accept=".txt,.md,.json,.jsonl,.docx,.zip,text/plain,text/markdown,application/json,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>' +
              '<span class="muted small" id="mem-import-msg"></span>' +
            "</div>" +
            '<p class="muted small">每满 ' + esc(data.update_every || 8) + " 条消息自动整理一次" +
              (data.pending_messages ? "，现在还有 " + esc(data.pending_messages) + " 条待整理" : "") + "。</p>" +
          "</section>" +
          '<p class="auth-alt"><a href="#/chat/' + pid + '">← 回对话</a></p>' +
        "</section></main></div>";

      var fileBtn = $("#mem-file-btn");
      var fileInput = $("#mem-file-input");
      var msg = $("#mem-import-msg");
      fileBtn.addEventListener("click", function () { fileInput.click(); });
      fileInput.addEventListener("change", function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        if (file.size > 24 * 1024 * 1024) {
          showToast("这个文件太大了（最多 24 MB）。");
          fileInput.value = "";
          return;
        }
        fileBtn.disabled = true;
        msg.textContent = "正在读入并整理……超长对话会分段整理，可能要等几分钟，请别关页面。";
        var reader = new FileReader();
        reader.onload = function () {
          api("/api/personas/" + pid + "/import-conversation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ filename: file.name, data: String(reader.result || "") })
          }).then(function (d) {
            showToast((d.imported_messages
              ? "已读入 " + d.imported_messages + " 条对话，记忆已更新。"
              : "已读入这段对话，记忆已更新。") +
              (d.segments > 1 ? "（分 " + d.segments + " 段整理）" : ""), 5200);
            renderMemory(pid);
          }).catch(function (err) {
            fileBtn.disabled = false;
            msg.textContent = "";
            showToast((err && err.message) || "导入失败，请稍后再试。", 5200);
          });
        };
        reader.onerror = function () {
          fileBtn.disabled = false;
          msg.textContent = "";
          showToast("这个文件读不出来。");
        };
        reader.readAsDataURL(file);
      });
    }).catch(function (err) {
      app.innerHTML = errorPageHTML(err.message || "记忆加载失败。");
    });
  }

  function secHTML(label, value) {
    if (!value) return "";
    return '<div class="sheet-sec"><h3>' + esc(label) + "</h3><p>" + esc(value) + "</p></div>";
  }

  function cardSheetHTML(persona) {
    var c = persona.card || {};
    var html = '<div class="card-sheet">' +
      '<div class="sheet-head">' +
        '<div>' +
          '<p class="eyebrow">角色卡</p>' +
          '<h2 class="sheet-name">' + esc(c.name || persona.name) + "</h2>" +
          (c.tagline ? '<p class="sheet-tagline">' + esc(c.tagline) + "</p>" : "") +
        "</div>" +
        '<button type="button" class="sheet-close" id="sheet-close" aria-label="关闭">×</button>' +
      "</div>" +
      '<div class="sheet-tags"><span class="tag">' + esc(typeLabel(c.type)) + "</span>" +
        (c.age ? '<span class="tag">' + esc(c.age) + "</span>" : "") +
      "</div>";

    if (Array.isArray(c.personality) && c.personality.length) {
      html += '<div class="sheet-sec"><h3>性格</h3><div class="chips">' +
        c.personality.map(function (x) { return '<span class="tag">' + esc(x) + "</span>"; }).join("") +
      "</div></div>";
    }
    html += secHTML("与你的关系", c.relation);
    html += secHTML("口吻", c.voice);
    html += secHTML("背景", c.background);
    html += secHTML("现在所在", c.scenario);
    html += secHTML("此刻想办的事", c.goal_now);
    html += secHTML("不想被知道的事", c.secret);
    html += secHTML("在意、会失去的", c.stake);
    html += secHTML("有压力时的小动作", c.stress_tell);
    html += secHTML("对玩家的初始态度", c.attitude);
    html += secHTML("外观与身体限制", c.body);
    html += secHTML("边界", c.boundaries);
    html += secHTML("开场白", c.greeting);

    if (Array.isArray(c.examples) && c.examples.length) {
      html += '<div class="sheet-sec"><h3>说话的样子</h3><div class="examples">' +
        c.examples.map(function (ex) {
          var u = ex && ex.user ? ex.user : "";
          var a = ex && ex.assistant ? ex.assistant : "";
          return '<div class="example">' +
            (u ? '<p class="ex-u">用户：' + esc(u) + "</p>" : "") +
            (a ? '<p class="ex-a">' + esc(c.name || persona.name) + "：" + esc(a) + "</p>" : "") +
          "</div>";
        }).join("") +
      "</div></div>";
    }
    if (persona.source_text) {
      html += '<details class="source-details"><summary>原始设定</summary><pre>' + esc(persona.source_text) + "</pre></details>";
    } else if (typeof persona.source_text === "undefined") {
      html += '<details class="source-details" id="source-details-pending"><summary>原始设定</summary><pre>正在载入……</pre></details>';
    }
    html += '<div class="sheet-foot" style="display:flex;flex-wrap:wrap;align-items:center;gap:18px;">' +
      '<a class="text-link" id="edit-persona-link" style="margin-top:0;font-size:13px;" href="#/persona/' + persona.id + '/edit">编辑角色卡</a>' +
      '<button type="button" class="danger-link" id="delete-persona">删除这个角色</button></div>';
    html += "</div>";
    return html;
  }

  function openCardDialog() {
    var chat = state.chat;
    if (!chat) return;
    var dialog = $("#card-dialog");
    if (!dialog) return;
    dialog.innerHTML = cardSheetHTML(chat.persona);
    $("#sheet-close").addEventListener("click", function () { dialog.close(); });
    $("#delete-persona").addEventListener("click", function () {
      confirmDialog("删除「" + chat.persona.name + "」和所有对话？这不可撤销。").then(function (ok) {
        if (!ok) return;
        api("/api/personas/" + chat.personaId, { method: "DELETE" }).then(function () {
          dialog.close();
          delete state.chatCache[String(chat.personaId)];
          state.chat = null;
          location.hash = "#/";
        }).catch(function (err) {
          showToast(err.message || "删除失败。");
        });
      });
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    if (typeof chat.persona.source_text === "undefined") {
      api("/api/personas/" + chat.personaId + "/source").then(function (res) {
        var sourceText = res && typeof res.source_text === "string" ? res.source_text : "";
        chat.persona.source_text = sourceText;
        if (!dialog.open || state.chat !== chat) return;
        var pending = document.getElementById("source-details-pending");
        if (!pending) return;
        if (sourceText) {
          pending.outerHTML = '<details class="source-details"><summary>原始设定</summary><pre>' +
            esc(sourceText) + "</pre></details>";
        } else {
          pending.remove();
        }
      }).catch(function () {
        var pending = document.getElementById("source-details-pending");
        if (pending) pending.querySelector("pre").textContent = "原始设定暂时没加载出来。";
      });
    }
  }

  function updateModelButton() {
    var chat = state.chat;
    if (!chat || !chat.persona) return;
    var label = modelDisplayName(chat.persona.chat_model || "");
    var el = $("#model-btn-name");
    if (el) el.textContent = label;
    var btn = $("#model-btn");
    if (btn) btn.setAttribute("aria-label", "切换聊天模型（当前：" + label + "）");
  }

  function languageConversionDisabled() {
    return !!(state.user && state.user.language_conversion_disabled);
  }

  function updateTranslateButton() {
    var btn = $("#translate-btn");
    if (!btn) return;
    var disabled = languageConversionDisabled();
    btn.classList.toggle("is-on", !disabled);
    btn.classList.toggle("is-cancelled", disabled);
    btn.setAttribute("aria-checked", disabled ? "true" : "false");
    btn.title = disabled
      ? "取消语言转换：开。模型只输出原生语言。"
      : "取消语言转换：关。非中文句子后会自动附中文。";
  }

  function setLanguageConversionDisabled(disabled) {
    return api("/api/me/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language_conversion_disabled: !!disabled })
    }).then(function (d) {
      state.user = d.user || state.user;
      updateTranslateButton();
      return d;
    });
  }

  function toggleLanguageConversion() {
    var btn = $("#translate-btn");
    if (btn && btn.disabled) return;
    var next = !languageConversionDisabled();
    if (btn) btn.disabled = true;
    setLanguageConversionDisabled(next).then(function () {
      showToast(next ? "已取消语言转换：模型只输出原生语言。"
        : "已恢复自动翻译：非中文句子后附中文。", 4200);
    }).catch(function (err) {
      showToast((err && err.message) || "没改成，再试一次。", 4600);
    }).then(function () {
      if (btn) btn.disabled = false;
    });
  }

  function modelSheetHTML(current) {
    var items = (state.models && state.models.items) || [];
    var rows = items.map(function (m) {
      var active = m.id === current;
      return '<button type="button" class="model-row' + (active ? " is-current" : "") +
        '" data-model="' + esc(m.id) + '">' +
        '<span class="model-row-top"><strong>' + esc(m.name) + "</strong>" +
          (m.group ? '<span class="tag">' + esc(m.group) + "</span>" : "") +
          (m.badge && m.badge !== m.group ? '<span class="model-badge">' + esc(m.badge) + "</span>" : "") +
          (m.price_change ? priceChangeTagHTML(m.price_change) : "") +
          (active ? '<span class="model-current">使用中</span>' : "") +
        "</span>" +
        (m.note ? '<span class="model-row-note">' + esc(m.note) + "</span>" : "") +
        (typeof m.turns_short === "number"
          ? '<span class="model-row-turns">' + (m.billing === "per_call"
              ? (Number(m.per_call) === Number(m.per_call_long)
                ? "¥10 ≈ " + esc(m.turns_short) + " 次（长短同价）"
                : "¥10 ≈ 标准 " + esc(m.turns_short) + " 次 / 长上下文 " + esc(m.turns_long) + " 次")
              : "¥10 ≈ 短 " + esc(m.turns_short) + " 轮 / 长 " + esc(m.turns_long) + " 轮") + "</span>"
          : "") +
        (m.price_change
          ? '<span class="model-row-pricechange">' + esc(priceChangeText(m.price_change)) + "</span>"
          : "") +
      "</button>";
    }).join("");
    return '<div class="card-sheet model-sheet">' +
      '<div class="sheet-head">' +
        '<div><p class="eyebrow">聊天模型</p><h2 class="sheet-name">让谁来演 TA？</h2></div>' +
        '<button type="button" class="sheet-close" id="model-sheet-close" aria-label="关闭">×</button>' +
      "</div>" +
      '<p class="model-sheet-note">选完，这个角色就用这个模型说话。它用不了时，会自动按顺序切换备选模型继续回答。' +
        "按 token 或按次扣余额，每次最低 1 分。按 token 的轮数按 ¥10 估：短对话约 5,000 token/轮，长对话约 12,000 token/轮；" +
        "标「按次」的模型按每次价格扣（输入超 100K 走长上下文价），和 token 用量无关。</p>" +
      '<div class="model-list">' + rows + "</div>" +
    "</div>";
  }

  function confirmChatModelSwitch(chat, model, oldModel, switchSeq) {
    // PATCH 可能已经写进服务端，只是响应没回到手机（Safari 会说 Network request failed）。
    // 不能盲目回滚成旧模型，否则数据库已经是新模型、界面却一直显示旧的。
    // 再向服务端要一次当前状态，以它为准。
    api("/api/personas/" + chat.personaId + "?light=1").then(function (data) {
      if (state.chat !== chat || chat.modelSwitchSeq !== switchSeq) return;
      var persona = (data && data.persona) || {};
      var actual = persona.chat_model || oldModel;
      chat.persona.chat_model = actual;
      if (persona.updated_at) chat.persona.updated_at = persona.updated_at;
      invalidateChatCache(chat.personaId);
      rememberActiveChat();
      updateModelButton();
      if (actual === model) {
        showToast("已换成 " + modelDisplayName(model));
      } else {
        showToast("网络断了，模型没换成，再试一次。", 4600);
      }
    }).catch(function () {
      if (state.chat !== chat || chat.modelSwitchSeq !== switchSeq) return;
      chat.persona.chat_model = oldModel;
      invalidateChatCache(chat.personaId);
      rememberActiveChat();
      updateModelButton();
      showToast("网络断了，模型没换成，再试一次。", 4600);
    });
  }

  function chooseChatModel(model) {
    var chat = state.chat;
    var dialog = $("#model-dialog");
    if (!chat) return;
    var oldModel = chat.persona.chat_model || "";
    if (oldModel === model) { if (dialog) dialog.close(); return; }
    var switchSeq = (chat.modelSwitchSeq || 0) + 1;
    chat.modelSwitchSeq = switchSeq;
    // 点了就关：不要等 PATCH 的跨境往返才让弹层消失（也可以不滚回顶部关它）。
    if (dialog) dialog.close();
    chat.persona.chat_model = model;
    updateModelButton();
    api("/api/personas/" + chat.personaId, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_model: model })
    }).then(function (data) {
      if (state.chat !== chat || chat.modelSwitchSeq !== switchSeq) return;
      chat.persona.chat_model = data.persona.chat_model;
      chat.persona.updated_at = data.persona.updated_at;
      invalidateChatCache(chat.personaId);
      rememberActiveChat();
      updateModelButton();
      showToast("已换成 " + modelDisplayName(model));
    }).catch(function (err) {
      if (state.chat !== chat || chat.modelSwitchSeq !== switchSeq) return;
      if (err && err.status) {
        // 服务端明确拒绝（400/401/404…）：没有改，回滚并显示它的原因。
        chat.persona.chat_model = oldModel;
        invalidateChatCache(chat.personaId);
        rememberActiveChat();
        updateModelButton();
        showToast(err.message || "切换失败，再试一次。");
        return;
      }
      confirmChatModelSwitch(chat, model, oldModel, switchSeq);
    });
  }

  function openModelDialog() {
    var chat = state.chat;
    var dialog = $("#model-dialog");
    if (!chat || !dialog) return;
    var open = function () {
      dialog.innerHTML = modelSheetHTML(chat.persona.chat_model || "");
      $("#model-sheet-close").addEventListener("click", function () { dialog.close(); });
      var rows = dialog.querySelectorAll(".model-row");
      Array.prototype.forEach.call(rows, function (row) {
        row.addEventListener("click", function () { chooseChatModel(row.dataset.model); });
      });
      dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    };
    if (state.models && state.models.items && state.models.items.length) { open(); return; }
    loadModels().then(open).catch(function () { showToast("模型列表暂时拿不到。"); });
  }

  function postChatStream(pid, payload, onDelta) {
    return fetch("/api/personas/" + pid + "/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          var d = null;
          try { d = JSON.parse(t); } catch (e) {}
          throw new Error((d && d.error) || ("请求失败（" + res.status + "）"));
        });
      }
      if (!res.body) throw new Error("这个浏览器不支持流式读取。");
      return new Promise(function (resolve, reject) {
        var reader = res.body.getReader();
        var decoder = new TextDecoder("utf-8");
        var buf = "";
        var content = "";
        var failure = null;
        var doneEvent = null;
        function handleBlock(block) {
          var lines = block.split("\n");
          for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (line.indexOf("data:") !== 0) continue;
            var payloadText = line.slice(5).trim();
            if (!payloadText) continue;
            var ev;
            try { ev = JSON.parse(payloadText); } catch (e) { continue; }
            if (ev.delta) {
              content += ev.delta;
              if (onDelta) onDelta(content);
            } else if (ev.error) {
              failure = ev.error;
            } else if (ev.done) {
              doneEvent = ev;
            }
          }
        }
        function pump() {
          return reader.read().then(function (r) {
            if (r.done) {
              buf += decoder.decode();
              if (buf.trim()) handleBlock(buf);
              if (failure) return reject(new Error(failure));
              if (!content.trim()) return reject(new Error("TA 没有回答，再试一次。"));
              return resolve({ content: content, doneEvent: doneEvent });
            }
            buf += decoder.decode(r.value, { stream: true });
            var idx;
            while ((idx = buf.indexOf("\n\n")) !== -1) {
              handleBlock(buf.slice(0, idx));
              buf = buf.slice(idx + 2);
            }
            return pump();
          });
        }
        pump().catch(reject);
      });
    });
  }

  function findChatMessage(id) {
    var msgs = (state.chat && state.chat.messages) || [];
    for (var i = 0; i < msgs.length; i++) {
      if (String(msgs[i].id) === String(id)) return msgs[i];
    }
    return null;
  }

  function messageMenuHTML(m) {
    var isA = m.role === "assistant";
    var actions = [
      ["edit", "改", "编辑"],
      ["copy", "复", "复制"]
    ];
    if (isA && !m.image_id) actions.push(["export", "导", "导出"], ["regenerate", "↻", "重新生成"]);
    actions.push(["multi", "选", "多选"]);
    actions.push(["delete", "删", "删除"]);
    return '<div class="msg-action-grid">' +
      actions.map(function (a) {
        return '<button type="button" class="msg-action' + (a[0] === "delete" ? " is-danger" : "") +
          '" role="menuitem" data-msg-action="' + a[0] + '">' +
          '<span class="msg-action-icon" aria-hidden="true">' + a[1] + "</span>" +
          "<span>" + a[2] + "</span></button>";
      }).join("") +
    "</div>";
  }

  var _msgPopoverBound = false;

  function closeMessagePopover() {
    var menu = document.getElementById("message-popover");
    if (menu) menu.remove();
  }

  function bindMessagePopoverDismiss() {
    if (_msgPopoverBound) return;
    _msgPopoverBound = true;
    document.addEventListener("pointerdown", function (ev) {
      var menu = document.getElementById("message-popover");
      if (!menu) return;
      if (menu.contains(ev.target)) return;
      closeMessagePopover();
    }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closeMessagePopover();
    });
    window.addEventListener("resize", closeMessagePopover);
  }

  var _chatMenuBound = false;

  function closeChatMenu() {
    var menu = document.getElementById("chat-menu");
    if (menu) menu.hidden = true;
    var btn = document.getElementById("chat-more-btn");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function bindChatMenuDismiss() {
    if (_chatMenuBound) return;
    _chatMenuBound = true;
    document.addEventListener("pointerdown", function (ev) {
      var menu = document.getElementById("chat-menu");
      if (!menu || menu.hidden) return;
      if (menu.contains(ev.target)) return;
      if (ev.target.closest && ev.target.closest("#chat-more-btn")) return;
      closeChatMenu();
    }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closeChatMenu();
    });
    window.addEventListener("resize", closeChatMenu);
  }

  function openMessageMenu(id) {
    var chat = state.chat;
    var m = findChatMessage(id);
    if (!chat || !m) return;
    if (chat.streaming) { showToast("等 TA 把这条说完，再操作消息。"); return; }
    var anchor = null;
    var nodes = document.querySelectorAll("#chat-thread .msg");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].dataset.id === String(id)) { anchor = nodes[i].querySelector(".msg-text"); break; }
    }
    if (!anchor) return;
    closeMessagePopover();
    var menu = document.createElement("div");
    menu.id = "message-popover";
    menu.className = "msg-popover";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "消息操作");
    menu.innerHTML = messageMenuHTML(m);
    document.body.appendChild(menu);
    var rect = anchor.getBoundingClientRect();
    var menuW = menu.offsetWidth;
    var menuH = menu.offsetHeight;
    var scroller = $("#chat-scroll");
    var bounds = scroller ? scroller.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    var pad = 10;
    var left = Math.max(pad, Math.min(window.innerWidth - menuW - pad,
      rect.left + rect.width / 2 - menuW / 2));
    var top = rect.bottom + 10;
    var above = false;
    if (top + menuH > bounds.bottom - 8) {
      top = rect.top - menuH - 10;
      above = true;
    }
    if (top < bounds.top + 8) {
      top = Math.min(rect.bottom + 10, bounds.bottom - menuH - 8);
      above = false;
    }
    menu.classList.toggle("is-above", above);
    menu.style.left = left + "px";
    menu.style.top = Math.max(bounds.top + 8, top) + "px";
    menu.style.setProperty("--arrow-x", Math.max(18, Math.min(menuW - 18,
      rect.left + rect.width / 2 - left)) + "px");
    Array.prototype.forEach.call(menu.querySelectorAll("[data-msg-action]"), function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-msg-action");
        closeMessagePopover();
        if (act === "edit") openEditMessage(m);
        else if (act === "copy") {
          copyText(messageDisplayText(m)).then(function () { showToast("已复制。"); })
            .catch(function () { showToast("复制失败，长按文字也能复制。"); });
        } else if (act === "regenerate") {
          regenerateMessage(m);
        } else if (act === "export") {
          openExportDialog(m);
        } else if (act === "multi") {
          startSelection(m.id);
        } else if (act === "delete") {
          confirmDialog("删除这条消息？删掉的内容也会从长期记忆里清掉重建。").then(function (ok) {
            if (ok) deleteMessages([m.id]);
          });
        }
      });
    });
    bindMessagePopoverDismiss();
  }

  function closeEditDialog() {
    var dialog = $("#edit-dialog");
    if (dialog && dialog.open) dialog.close();
  }

  function openEditMessage(m) {
    var chat = state.chat;
    var dialog = $("#edit-dialog");
    if (!chat || !dialog) return;
    if (chat.streaming) { showToast("等 TA 把这条说完，再改。"); return; }
    var later = (chat.messages || []).filter(function (x) {
      return x.id && Number(x.id) > Number(m.id);
    }).length;
    var isA = m.role === "assistant";
    dialog.innerHTML = '<div class="edit-sheet">' +
      '<h2>' + (isA ? "编辑角色回复" : "编辑你的话") + "</h2>" +
      "<textarea id=\"edit-message-text\" maxlength=\"4000\" rows=\"6\">" + esc(m.content || "") + "</textarea>" +
      '<p class="edit-warning">' +
        (isA
          ? "保存后会删掉这条之后的 " + later + " 条消息。"
          : "保存后会删掉这条和后面的 " + later + " 条消息，再用新文字让 TA 重新回答。") +
      "</p>" +
      '<div class="edit-actions">' +
        '<button type="button" class="btn btn-ghost" id="edit-cancel">取消</button>' +
        '<button type="button" class="btn btn-ink" id="edit-save">保存并重来</button>' +
      "</div>" +
    "</div>";
    $("#edit-cancel").addEventListener("click", closeEditDialog);
    dialog.onclick = function (ev) { if (ev.target === dialog) dialog.close(); };
    $("#edit-save").addEventListener("click", function () {
      var text = $("#edit-message-text").value.trim();
      if (!text) { showToast("消息不能是空的。"); return; }
      if (text.length > 4000) { showToast("这太长了，最多 4000 字。"); return; }
      confirmDialog(isA
        ? "保存后会删掉后面 " + later + " 条消息，确定？"
        : "保存后会删掉这条和后面 " + later + " 条消息，并让 TA 按新文字重新回答。确定？").then(function (ok) {
          if (ok) saveEditedMessage(m, text);
        });
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    setTimeout(function () { var t = $("#edit-message-text"); if (t) t.focus(); }, 60);
  }

  function saveEditedMessage(m, text) {
    var chat = state.chat;
    if (!chat) return;
    if (m.role === "user") {
      api("/api/personas/" + chat.personaId + "/truncate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from_id: m.id })
      }).then(function (d) {
        if (state.chat !== chat) return;
        closeEditDialog();
        chat.messages = d.messages || [];
        chat.messageTotal = Number(d.message_total != null ? d.message_total : chat.messages.length);
        chat.hasOlder = !!d.has_more_messages;
        chat.selecting = false;
        chat.selected = {};
        rebuildThread();
        scrollBottom($("#chat-scroll"));
        var ta = $("#chat-input");
        if (ta) { ta.value = text; autoGrow(ta); ta.focus(); }
        sendChat();
      }).catch(function (err) { showToast(err.message || "编辑失败，再试一次。"); });
    } else {
      api("/api/messages/" + m.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text })
      }).then(function (d) {
        if (state.chat !== chat) return;
        closeEditDialog();
        chat.messages = d.messages || [];
        chat.messageTotal = Number(d.message_total != null ? d.message_total : chat.messages.length);
        chat.hasOlder = !!d.has_more_messages;
        rebuildThread();
        scrollBottom($("#chat-scroll"));
        showToast("已改好。" + (d.deleted_after ? "后面 " + d.deleted_after + " 条已按新内容截断。" : ""), 4600);
      }).catch(function (err) { showToast(err.message || "编辑失败，再试一次。"); });
    }
  }

  function deleteMessages(ids) {
    var chat = state.chat;
    if (!chat || !ids.length) return;
    api("/api/personas/" + chat.personaId + "/messages/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ids })
    }).then(function (d) {
      if (state.chat !== chat) return;
      chat.messages = d.messages || [];
      chat.messageTotal = Number(d.message_total != null ? d.message_total : chat.messages.length);
      chat.hasOlder = !!d.has_more_messages;
      chat.selecting = false;
      chat.selected = {};
      rebuildThread();
      scrollBottom($("#chat-scroll"));
      showToast("已删除 " + (d.deleted || ids.length) + " 条。长期记忆正在后台重建。", 4600);
    }).catch(function (err) { showToast(err.message || "删除失败，再试一次。"); });
  }

  function regenerateMessage(m) {
    var chat = state.chat;
    if (!chat || chat.streaming) return;
    var idx = -1;
    for (var i = 0; i < chat.messages.length; i++) {
      if (String(chat.messages[i].id) === String(m.id)) { idx = i; break; }
    }
    if (idx < 0) return;
    var later = chat.messages.length - idx - 1;
    confirmDialog("重新生成这条回复？" +
      (later ? "它后面的 " + later + " 条消息会一起删掉。" : "") +
      "这次会按正常一轮扣费。").then(function (ok) {
        if (!ok) return;
        chat.streaming = true;
    chat.regenerating = true;
    chat.messages = chat.messages.slice(0, idx);
    rebuildThread();
    var scroller = $("#chat-scroll");
    var thread = $("#chat-thread");
    if (!scroller || !thread) return;
    setChatTyping(true);
    scrollBottom(scroller);
    var assistantContent = "";
    var regenReqKey = "regen:" + m.id;
    if (!chat.regenIdem || chat.regenIdem.key !== regenReqKey) {
      chat.regenIdem = { key: regenReqKey, id: newClientMessageId() };
    }
    var regenRequestId = chat.regenIdem.id;
    postChatStream(chat.personaId, { regenerate_message_id: m.id, max_tokens: hasDiagramBlock(m.content || "") ? 2048 : 900, request_id: regenRequestId }, null).then(function (result) {
      if (chat.regenIdem && chat.regenIdem.id === regenRequestId) chat.regenIdem = null;
      var doneEvent = result.doneEvent || {};
      assistantContent = result.content;
      if (typeof doneEvent.content === "string") assistantContent = doneEvent.content;
      if (state.chat === chat) {
        chat.messages.push({
          id: doneEvent.message_id,
          role: "assistant",
          content: assistantContent,
          translated_content: typeof doneEvent.translated_content === "string" ? doneEvent.translated_content : "",
          cost_cents: typeof doneEvent.cost === "number" ? doneEvent.cost : 0,
          balance_after_cents: typeof doneEvent.balance_cents === "number" ? doneEvent.balance_cents : null,
          phone_card: !!doneEvent.phone_card,
          edited_at: 0,
          image_id: doneEvent.image_id || 0
        });
        if (typeof doneEvent.message_total === "number") {
          chat.messageTotal = Math.max(doneEvent.message_total, chat.messages.length);
        }
      }
      if (doneEvent && typeof doneEvent.balance_cents === "number" && state.user) {
        state.user.balance_cents = doneEvent.balance_cents;
      }
      if (typeof doneEvent.cost === "number") {
        var regenToast = "已重新生成 · 本轮 " + money(doneEvent.cost);
        if (doneEvent.image_cost) regenToast += "（含角色图 " + money(doneEvent.image_cost) + "）";
        if (doneEvent.image_error) regenToast += " · " + doneEvent.image_error;
        showToast(regenToast + " · 余额 " + money(doneEvent.balance_cents), 5200);
      }
      if (state.chat === chat && doneEvent.model &&
          doneEvent.model !== chat.persona.chat_model) {
        showToast("「" + modelDisplayName(doneEvent.fallback_from || chat.persona.chat_model) +
          "」用不了，已自动切换到「" + modelDisplayName(doneEvent.model) + "」继续回答。", 6000);
      }
      if (state.chat === chat) {
        rebuildThread();
        scrollBottom($("#chat-scroll"));
      }
    }).catch(function (err) {
      showToast(err.message || "重新生成失败，已恢复原消息。", 4600);
      if (state.chat === chat) {
        return api(chatMessagesPath(chat.personaId, chatSnapshotLimit(chat))).then(function (fresh) {
          if (state.chat !== chat) return;
          chat.messages = (fresh && fresh.messages) || [];
          chat.messageTotal = Number((fresh && fresh.message_total) != null
            ? fresh.message_total : chat.messages.length);
          chat.hasOlder = !!(fresh && fresh.has_more_messages);
          rebuildThread();
          scrollBottom($("#chat-scroll"));
        }).catch(function () {});
      }
    }).then(function () {
      if (!chat.awaitingReply) chat.streaming = false;
      chat.regenerating = false;
      if (state.chat === chat) {
        var btn = $("#send-btn");
        if (btn) btn.disabled = false;
        setChatTyping(false);
        if (chat.pendingSends && chat.pendingSends.length) {
          if (chat.flushTimer) clearTimeout(chat.flushTimer);
          chat.flushTimer = setTimeout(function () { chat.flushTimer = 0; flushOutgoing(chat); }, 250);
        } else {
          var ri = $("#chat-input");
          if (ri && document.body.contains(ri)) ri.focus();
        }
      }
    });
    });
  }

  function paintComposerAttachment(chat) {
    var box = document.getElementById("composer-attachment");
    if (!box) return;
    var att = chat && chat.attachment;
    if (!att || !att.preview) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    box.hidden = false;
    box.innerHTML = '<img alt="待发送的图片">' +
      '<div class="composer-attachment-text"><strong>图片已附上</strong>' +
      "<span>发送时会一起发给 TA</span></div>" +
      '<button type="button" class="composer-attachment-remove" id="composer-attachment-remove" aria-label="移除图片">×</button>';
    box.querySelector("img").src = att.preview;
    box.querySelector("#composer-attachment-remove").addEventListener("click", function () {
      if (chat) chat.attachment = null;
      paintComposerAttachment(chat);
    });
  }

  function wireChat() {
    var ta = $("#chat-input");
    var form = $("#composer");
    if (!ta || !form) return;
    var translateBtn = $("#translate-btn");
    if (translateBtn) translateBtn.addEventListener("click", toggleLanguageConversion);
    autoGrow(ta);
    ta.addEventListener("input", function () { autoGrow(ta); });
    ta.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        queueOutgoing();
      }
    });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      queueOutgoing();
    });
    $("#open-card").addEventListener("click", openCardDialog);
    $("#model-btn").addEventListener("click", openModelDialog);
    var composerImage = $("#composer-image-btn");
    var composerImageInput = $("#composer-image-input");
    if (composerImage && composerImageInput) {
      composerImage.addEventListener("click", function () {
        if (!state.chat) return;
        if (state.chat.streaming) { showToast("等 TA 回完这条再传图片。", 3600); return; }
        composerImageInput.click();
      });
      composerImageInput.addEventListener("change", function () {
        var file = composerImageInput.files && composerImageInput.files[0];
        composerImageInput.value = "";
        if (!file) return;
        var chat = state.chat;
        if (!chat) return;
        if (chat.streaming) { showToast("等 TA 回完这条再传图片。", 3600); return; }
        if (!/^image\//i.test(file.type || "")) {
          showToast("只能传图片（JPG / PNG / WebP / GIF）。", 3600);
          return;
        }
        chat.attachmentBusy = true;
        composerImage.disabled = true;
        showToast("正在处理图片…", 1800);
        compressImageFile(file, 1400, false, 0.82).then(function (dataUrl) {
          return api("/api/personas/" + chat.personaId + "/upload-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: dataUrl })
          }).then(function (d) { return { d: d, dataUrl: dataUrl }; });
        }).then(function (res) {
          chat.attachmentBusy = false;
          composerImage.disabled = false;
          if (state.chat !== chat) return;
          chat.attachment = { image_id: Number(res.d.image_id || 0), preview: res.dataUrl };
          paintComposerAttachment(chat);
          showToast("图片已附上，点发送或按 Ctrl/⌘ + Enter 发给 TA。", 3800);
          if (ta && document.body.contains(ta)) ta.focus();
        }).catch(function (err) {
          chat.attachmentBusy = false;
          composerImage.disabled = false;
          showToast((err && err.message) || "图片没传上，换一张再试。", 4600);
        });
      });
    }
    function putIntoComposer(text, notice) {
      var clean = String(text || "").replace(/^\uFEFF/, "").trim();
      if (!clean) { showToast("这里没有可用的文字。"); return; }
      var current = ta.value.trim();
      var room = 4000 - current.length - (current ? 2 : 0);
      if (room <= 0) { showToast("输入框已满（最多 4000 字）。"); return; }
      var cut = clean.length > room;
      if (cut) clean = clean.slice(0, room);
      ta.value = current ? current + "\n\n" + clean : clean;
      autoGrow(ta);
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      showToast((notice || "已放入输入框") + (cut ? "（内容较长，已截到 4000 字）" : "，确认后再发送。"));
    }
    var composerFile = $("#composer-file-btn");
    var composerFileInput = $("#composer-file-input");
    if (composerFile && composerFileInput) {
      composerFile.addEventListener("click", function () { composerFileInput.click(); });
      composerFileInput.addEventListener("change", function () {
        var file = composerFileInput.files && composerFileInput.files[0];
        if (!file) return;
        function finish(text) {
          composerFileInput.value = "";
          putIntoComposer(text, "已读入「" + file.name + "」");
        }
        function fail(msg) {
          composerFileInput.value = "";
          showToast(msg || "这个文件读不出来，换成 .txt / .md 试试。");
        }
        if (/\.docx$/i.test(file.name || "")) {
          if (file.size > 10 * 1024 * 1024) { fail("Word 文档太大了（最多 10 MB）。"); return; }
          showToast("正在读取 Word 文档…", 1400);
          var reader = new FileReader();
          reader.onload = function () {
            var dataUrl = String(reader.result || "");
            var comma = dataUrl.indexOf(",");
            api("/api/extract-docx", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl })
            }).then(function (d) { finish(d && d.text); })
              .catch(function (err) { fail((err && err.message) || "Word 文档读不出来。"); });
          };
          reader.onerror = function () { fail("这个 Word 文档读不出来。"); };
          reader.readAsDataURL(file);
          return;
        }
        if (file.size > MAX_TEXT_FILE_BYTES) { fail("这个文件太大了（最多 2 MB）。"); return; }
        file.text().then(finish).catch(function () { fail("这个文件读不出来，换成 .txt / .md 试试。"); });
      });
    }
    var composerText = $("#composer-text-btn");
    var pasteDialog = $("#paste-dialog");
    var pasteText = $("#paste-text");
    if (composerText && pasteDialog && pasteText) {
      var closePaste = function () {
        if (pasteDialog.open) pasteDialog.close();
        else pasteDialog.removeAttribute("open");
      };
      composerText.addEventListener("click", function () {
        pasteText.value = "";
        if (typeof pasteDialog.showModal === "function") pasteDialog.showModal();
        else pasteDialog.setAttribute("open", "");
        pasteText.focus();
      });
      $("#paste-close").addEventListener("click", closePaste);
      $("#paste-cancel").addEventListener("click", closePaste);
      $("#paste-insert").addEventListener("click", function () {
        putIntoComposer(pasteText.value, "已把文本放入输入框");
        closePaste();
      });
      pasteDialog.addEventListener("click", function (ev) {
        if (ev.target === pasteDialog) closePaste();
      });
    }

    var thread = $("#chat-thread");
    if (thread) {
      var holdTimer = 0;
      var holdStart = null;
      var cancelHold = function () {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
        holdStart = null;
      };
      thread.addEventListener("pointerdown", function (ev) {
        if (!state.chat || state.chat.streaming || state.chat.selecting) return;
        if (ev.pointerType === "mouse" && ev.button !== 0) return;
        if (ev.target.closest && ev.target.closest("a, button")) return;
        var msg = ev.target.closest ? ev.target.closest(".msg") : null;
        if (!msg || !msg.dataset.id) return;
        holdStart = { x: ev.clientX, y: ev.clientY, id: msg.dataset.id };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(function () {
          var id = holdStart && holdStart.id;
          holdTimer = 0;
          holdStart = null;
          if (id) openMessageMenu(id);
        }, 520);
      });
      thread.addEventListener("pointermove", function (ev) {
        if (!holdTimer || !holdStart) return;
        var dx = ev.clientX - holdStart.x;
        var dy = ev.clientY - holdStart.y;
        if (dx * dx + dy * dy > 100) cancelHold();
      });
      thread.addEventListener("pointerup", cancelHold);
      thread.addEventListener("pointercancel", cancelHold);
      thread.addEventListener("pointerleave", cancelHold);
      thread.addEventListener("contextmenu", function (ev) {
        if (!state.chat || state.chat.streaming || state.chat.selecting) return;
        var msg = ev.target.closest ? ev.target.closest(".msg") : null;
        if (!msg || !msg.dataset.id) return;
        ev.preventDefault();
        openMessageMenu(msg.dataset.id);
      });
      thread.addEventListener("click", function (ev) {
        var olderBtn = ev.target.closest ? ev.target.closest("#chat-load-older") : null;
        if (olderBtn) {
          ev.preventDefault();
          loadOlderMessages(state.chat);
          return;
        }
        if (!state.chat || !state.chat.selecting) return;
        var msg = ev.target.closest ? ev.target.closest(".msg") : null;
        if (msg && msg.dataset.id) toggleSelection(msg.dataset.id);
      });
      thread.addEventListener("keydown", function (ev) {
        if (ev.key !== "Enter" && ev.key !== " ") return;
        var msg = ev.target.closest ? ev.target.closest(".msg") : null;
        if (!msg || !msg.dataset.id) return;
        ev.preventDefault();
        if (state.chat && state.chat.selecting) toggleSelection(msg.dataset.id);
        else openMessageMenu(msg.dataset.id);
      });
    }
    var scroller = $("#chat-scroll");
    if (scroller) scroller.addEventListener("scroll", closeMessagePopover, { passive: true });
    var moreBtn = $("#chat-more-btn");
    var chatMenu = $("#chat-menu");
    if (moreBtn && chatMenu) {
      moreBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var opening = chatMenu.hidden;
        closeMessagePopover();
        chatMenu.hidden = !opening;
        moreBtn.setAttribute("aria-expanded", opening ? "true" : "false");
      });
      chatMenu.addEventListener("click", function (ev) {
        var item = ev.target.closest ? ev.target.closest(".chat-menu-item") : null;
        if (!item) return;
        closeChatMenu();
        if (item.tagName === "A") return;
        var action = item.getAttribute("data-chat-menu");
        if (action === "model") openModelDialog();
        if (action === "proactive" && window.KliyuProactive && state.chat && state.chat.persona) {
          window.KliyuProactive.openSettingsModal(state.chat.persona);
        }
        if (action === "image") openImageDialog();
        if (action === "card") openCardDialog();
        else if (action === "select") startSelection();
      });
      bindChatMenuDismiss();
    }
    var multiCancel = $("#multi-cancel");
    if (multiCancel) multiCancel.addEventListener("click", stopSelection);
    var multiEdit = $("#multi-edit");
    if (multiEdit) multiEdit.addEventListener("click", function () {
      var list = selectedMessages();
      if (list.length !== 1) {
        showToast("多选时一次只能编辑一条消息。", 3200);
        return;
      }
      var selected = list[0];
      stopSelection();
      openEditMessage(selected);
    });
    var multiCopy = $("#multi-copy");
    if (multiCopy) multiCopy.addEventListener("click", function () {
      var list = selectedMessages();
      if (!list.length) return;
      copyText(list.map(function (m) { return messageDisplayText(m); }).join("\n\n")).then(function () {
        showToast("已复制 " + list.length + " 条。");
      }).catch(function () { showToast("复制失败，再试一次。"); });
    });
    var multiExport = $("#multi-export");
    if (multiExport) multiExport.addEventListener("click", exportSelectedMessages);
    var multiDelete = $("#multi-delete");
    if (multiDelete) multiDelete.addEventListener("click", function () {
      var list = selectedMessages();
      if (!list.length) return;
      confirmDialog("删除选中的 " + list.length + " 条消息？删掉的内容也会从长期记忆里清掉重建。").then(function (ok) {
        if (ok) deleteMessages(list.map(function (m) { return m.id; }));
      });
    });
  }

  function renderQueueHint(chat) {
    var hint = $("#composer-queue");
    if (!hint) return;
    var n = (chat && chat.pendingSends) ? chat.pendingSends.length : 0;
    hint.hidden = !n;
    hint.textContent = n ? "已连发 " + n + " 条" : "";
  }

  function flushOutgoing(chat) {
    if (state.chat !== chat || chat.streaming || !chat.pendingSends || !chat.pendingSends.length) return;
    if (chat.flushTimer) { clearTimeout(chat.flushTimer); chat.flushTimer = 0; }
    var batch = chat.pendingSends.splice(0);
    renderQueueHint(chat);
    var threadNow = $("#chat-thread");
    if (threadNow) {
      var pend = threadNow.querySelectorAll(".msg-pending");
      for (var pi = 0; pi < pend.length; pi++) pend[pi].remove();
    }
    var joined = batch.join("\n\n");
    if (joined.length > 4000) {
      chat.pendingSends = batch.concat(chat.pendingSends || []);
      renderQueueHint(chat);
      rebuildThread();
      showToast("一次连发太长了（合计超过 4000 字），删掉一点再发。", 3600);
      return;
    }
    sendChat(joined);
  }

  function queueOutgoing() {
    var chat = state.chat;
    if (!chat) return;
    if (chat.awaitingReply) { showToast("TA 还在回上一条，等它说完再发。", 3600); return; }
    if (chat.selecting) { showToast("正在多选消息：点底部「编辑」，或点「取消」回到聊天。", 3600); return; }
    var ta = $("#chat-input");
    if (!ta) return;
    var text = ta.value.trim();
    var attachment = chat.attachment;
    if (!text && !attachment) return;
    if (chat.attachmentBusy) { showToast("图片还在上传，稍等一下。", 3200); return; }
    if (text.length > 4000) { showToast("这太长了，分几段说给 TA 听。"); return; }
    if (attachment) {
      if (chat.streaming) { showToast("等 TA 回完这条再发图片。", 3600); return; }
      if ((chat.pendingSends || []).length) { showToast("先等排队的文字发完，再发图片。", 3600); return; }
      chat.attachment = null;
      paintComposerAttachment(chat);
      ta.value = "";
      autoGrow(ta);
      sendChat(text, attachment.image_id, attachment);
      return;
    }
    chat.pendingSends = chat.pendingSends || [];
    if (chat.pendingSends.length >= 8) { showToast("先攒 8 条，等 TA 回完再加。", 3200); return; }
    if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
      text = window.KYQQMobile.consumeActiveQuoteForSend(text);
    }
    chat.pendingSends.push(text);
    ta.value = "";
    autoGrow(ta);
    renderQueueHint(chat);
    if (chat.streaming) {
      // 不等上一条回完：这条消息的气泡立刻上屏，回复流照常。
      var threadNow = $("#chat-thread");
      var scrollerNow = $("#chat-scroll");
      if (threadNow) {
        var pendingEl = messageEl({ role: "user", content: text }, chat.persona);
        pendingEl.classList.add("msg-pending");
        threadNow.appendChild(pendingEl);
        if (scrollerNow) scrollBottom(scrollerNow);
      }
      if (!chat.regenerating) {
        fetch("/api/personas/" + chat.personaId + "/chat/interrupt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }).catch(function () {});
      }
    } else {
      rebuildThread();
      var scrollerNow2 = $("#chat-scroll");
      if (scrollerNow2) scrollBottom(scrollerNow2);
      if (chat.flushTimer) clearTimeout(chat.flushTimer);
      chat.flushTimer = setTimeout(function () { chat.flushTimer = 0; flushOutgoing(chat); }, 650);
    }
  }

  function newClientMessageId() {
    // 0.12.123：每条「玩家发出的这条消息」一个稳定的幂等键。同一个键的重复
    // POST（浏览器重放 / 断线重试）由服务端回放第一次的结果，不再插消息、不再扣费。
    var rnd = "";
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        var a = new Uint8Array(8);
        window.crypto.getRandomValues(a);
        for (var i = 0; i < a.length; i++) rnd += ("0" + a[i].toString(16)).slice(-2);
      }
    } catch (e) { rnd = ""; }
    if (!rnd) rnd = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
    return "cm-" + Date.now().toString(36) + "-" + rnd;
  }

  function sendChat(queuedText, imageId, attachment) {
    var chat = state.chat;
    if (!chat) return;
    if (chat.awaitingReply) { showToast("TA 还在回上一条，等它说完再发。", 3600); return; }
    if (chat.selecting) {
      showToast("正在多选消息：点底部「编辑」，或点「取消」回到聊天。", 3600);
      return;
    }
    var ta = $("#chat-input");
    var sendBtn = $("#send-btn");
    var scroller = $("#chat-scroll");
    var thread = $("#chat-thread");
    if (!ta || !sendBtn || !scroller || !thread) return;
    var fromQueue = typeof queuedText === "string";
    var text = (fromQueue ? queuedText : ta.value).trim();
    var imgId = Number(imageId || 0);
    var sentAttachment = attachment || null;
    if (!text && !imgId) return;
    if (text.length > 4000) { showToast("这太长了，分几段说给 TA 听。"); return; }

    if (chat.streaming) {
      if (fromQueue) return;
      chat.pendingSends = chat.pendingSends || [];
      if (chat.pendingSends.length >= 5) {
        showToast("先排 5 条，等 TA 回完这些再加。", 3200);
        return;
      }
      chat.pendingSends.push(text);
      ta.value = "";
      autoGrow(ta);
      renderQueueHint(chat);
      showToast("已排好，TA 回完这条就接着发。", 2600);
      return;
    }

    // 同一次发送（含失败后把原文放回输入框、再点一次重试）沿用同一个幂等键；
    // 换了文字 / 成功之后再发同句，就是新的 key，正常算新消息。
    var sendKey = text + "\u0000" + imgId;
    if (!chat.sendIdem || chat.sendIdem.key !== sendKey) {
      chat.sendIdem = { key: sendKey, id: newClientMessageId() };
    }
    var clientMsgId = chat.sendIdem.id;

    invalidateChatCache(chat.personaId);
    state.chatSending[String(chat.personaId)] = chat;
    chat.failedRetryText = "";
    chat.streaming = true;
    if (!fromQueue) {
      ta.value = "";
      autoGrow(ta);
    }

    var oldEmpty = thread.querySelector(".chat-empty");
    if (oldEmpty) oldEmpty.remove();

    var userEl = messageEl({ role: "user", content: text, image_id: imgId }, chat.persona);
    thread.appendChild(userEl);
    setChatTyping(true);
    scrollBottom(scroller);

    var failed = false;
    var assistantContent = "";
    var requestAutoTranslate = !languageConversionDisabled();
    var assistantDisplayFinal = "";
    var failure = null;
    var doneEvent = null;
    var interrupted = false;
    var interruptedUserMessageId = 0;
    var interruptedMessageTotal = 0;
    var liveShown = 0;
    var liveStopped = false;
    var liveTimer = 0;
    var liveDone = false;
    var liveFinishCb = null;
    var stopLiveAssistant = function () {
      liveStopped = true;
      if (liveTimer) { clearTimeout(liveTimer); liveTimer = 0; }
    };
    var liveDisplayText = function () {
      if (assistantDisplayFinal) return stripPhoneProtocolTags(assistantDisplayFinal);
      var cleanLive = stripPhoneProtocolTags(assistantContent);
      return requestAutoTranslate ? formatInlineZh(cleanLive) : cleanLive;
    };
    var drawLiveAssistant = function () {
      if (liveStopped || state.chat !== chat || !assistantContent) return;
      var displayText = liveDisplayText();
      var liveOld = thread.querySelector(".msg-live");
      var liveNew = messageEl({
        role: "assistant",
        content: displayText.slice(0, liveShown)
      }, chat.persona);
      liveNew.classList.add("msg-live");
      if (liveOld && liveOld.parentNode) liveOld.parentNode.replaceChild(liveNew, liveOld);
      else thread.appendChild(liveNew);
      scrollBottom(scroller);
    };
    var tickLiveAssistant = function () {
      liveTimer = 0;
      if (liveStopped) return;
      if (state.chat !== chat) {
        // 用户在打字机还没播完时切走了：不要再碰旧 DOM，但要收尾并让
        // sendChat 的 Promise 结束，否则 chatSending 会一直挂着。
        if (liveDone && liveFinishCb) {
          var leaveCb = liveFinishCb;
          liveFinishCb = null;
          stopLiveAssistant();
          leaveCb();
        }
        return;
      }
      var visibleLen = liveDisplayText().length;
      if (liveShown < visibleLen) {
        var step = Math.max(1, Math.ceil(visibleLen / 70));
        liveShown = Math.min(visibleLen, liveShown + step);
        drawLiveAssistant();
      } else if (assistantContent) {
        drawLiveAssistant();
      }
      if (liveShown < visibleLen) {
        liveTimer = setTimeout(tickLiveAssistant, 28);
      } else if (liveDone && liveFinishCb) {
        var doneCb = liveFinishCb;
        liveFinishCb = null;
        doneCb();
      }
    };
    var scheduleLiveAssistant = function () {
      if (liveStopped || liveTimer) return;
      liveTimer = setTimeout(tickLiveAssistant, 28);
    };
    var handleBlock = function (block) {
      var lines = block.split("\n");
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.indexOf("data:") !== 0) continue;
        var payload = line.slice(5).trim();
        if (!payload) continue;
        var ev;
        try { ev = JSON.parse(payload); } catch (e) { continue; }
        if (ev.delta) {
          assistantContent += ev.delta;
          scheduleLiveAssistant();
        } else if (ev.error) {
          failure = ev.error;
        } else if (ev.interrupted) {
          interrupted = true;
          if (typeof ev.user_message_id === "number") interruptedUserMessageId = ev.user_message_id;
          if (typeof ev.message_total === "number") interruptedMessageTotal = ev.message_total;
        } else if (ev.done) {
          doneEvent = ev;
        }
      }
    };

    var sendPayload = { message: text, max_tokens: chatTokenBudget(text) };
    if (imgId) sendPayload.image_id = imgId;
    sendPayload.client_msg_id = clientMsgId;
    fetch("/api/personas/" + chat.personaId + "/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sendPayload)
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          var d = null;
          try { d = JSON.parse(t); } catch (e) {}
          throw new Error((d && d.error) || ("请求失败（" + res.status + "）"));
        });
      }
      if (!res.body) throw new Error("这个浏览器不支持流式读取。");
      var reader = res.body.getReader();
      var decoder = new TextDecoder("utf-8");
      var buf = "";
      var pump = function () {
        return reader.read().then(function (r) {
          if (r.done) {
            buf += decoder.decode();
            if (buf.trim()) handleBlock(buf);
            if (interrupted) {
              stopLiveAssistant();
              if (state.chat === chat) {
                if (!interruptedUserMessageId || !findChatMessage(interruptedUserMessageId)) {
                  chat.messages.push({
                    id: interruptedUserMessageId || undefined,
                    role: "user",
                    content: text,
                    image_id: imgId || 0,
                    edited_at: 0
                  });
                }
                if (interruptedMessageTotal) chat.messageTotal = interruptedMessageTotal;
                rebuildThread();
                scrollBottom($("#chat-scroll"));
              }
              return;
            }
            if (failure) throw new Error(failure);
            if (!assistantContent.trim()) throw new Error("TA 没有回答，再试一次。");
            if (doneEvent && typeof doneEvent.content === "string") assistantContent = doneEvent.content;
            if (doneEvent && typeof doneEvent.translated_content === "string") {
              assistantDisplayFinal = doneEvent.translated_content;
            }
            if (!assistantDisplayFinal) assistantDisplayFinal = assistantContent;
            if (liveShown > assistantDisplayFinal.length) liveShown = assistantDisplayFinal.length;

            var applyFinalReply = function () {
              if (state.chat === chat) {
                // 退避重试/连发时，服务端可能复用上一条还没回答的用户消息；
                // 这条 id 已经跟着 interrupted 事件进了 chat.messages，不要再画一遍。
                if (!doneEvent || !doneEvent.user_message_id ||
                    !findChatMessage(doneEvent.user_message_id)) {
                  chat.messages.push({
                    id: doneEvent && doneEvent.user_message_id ? doneEvent.user_message_id : undefined,
                    role: "user",
                    content: text,
                    image_id: imgId || 0,
                    edited_at: 0
                  });
                }
                // 幂等回放（同一个 client_msg_id 的重复响应）可能把已经画过的
                // assistant 再带一次；按消息 id 去重，不要把回复画成两条。
                if (!doneEvent || !doneEvent.message_id ||
                    !findChatMessage(doneEvent.message_id)) {
                  chat.messages.push({
                    id: doneEvent && doneEvent.message_id ? doneEvent.message_id : undefined,
                    role: "assistant",
                    content: assistantContent,
                    translated_content: assistantDisplayFinal !== assistantContent ? assistantDisplayFinal : "",
                    cost_cents: doneEvent && typeof doneEvent.cost === "number" ? doneEvent.cost : 0,
                    balance_after_cents: doneEvent && typeof doneEvent.balance_cents === "number" ? doneEvent.balance_cents : null,
                    phone_card: !!(doneEvent && doneEvent.phone_card),
                    edited_at: 0,
                    image_id: doneEvent && doneEvent.image_id ? doneEvent.image_id : 0
                  });
                }
                if (doneEvent && typeof doneEvent.message_total === "number") {
                  chat.messageTotal = Math.max(doneEvent.message_total, chat.messages.length);
                }
              }
              if (doneEvent && typeof doneEvent.balance_cents === "number" && state.user) {
                state.user.balance_cents = doneEvent.balance_cents;
              }
              if (doneEvent && typeof doneEvent.cost === "number") {
                var chatToast = "本轮 " + money(doneEvent.cost);
                if (doneEvent.image_cost) chatToast += "（含角色图 " + money(doneEvent.image_cost) + "）";
                if (doneEvent.image_error) chatToast += " · " + doneEvent.image_error;
                showToast(chatToast + " · 余额 " + money(doneEvent.balance_cents), 5200);
              }
              if (state.chat === chat && doneEvent && doneEvent.model &&
                    doneEvent.model !== chat.persona.chat_model) {
                showToast("「" + modelDisplayName(doneEvent.fallback_from || chat.persona.chat_model) +
          "」用不了，已自动切换到「" + modelDisplayName(doneEvent.model) + "」继续回答。", 6000);
              }
              if (state.chat === chat) {
                rebuildThread();
                scrollBottom($("#chat-scroll"));
              }
            };
            liveDone = true;
            if (liveShown >= assistantDisplayFinal.length) {
              stopLiveAssistant();
              applyFinalReply();
              return;
            }
            return new Promise(function (resolve) {
              liveFinishCb = function () {
                stopLiveAssistant();
                applyFinalReply();
                resolve();
              };
              scheduleLiveAssistant();
            });
          }
          buf += decoder.decode(r.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            handleBlock(buf.slice(0, idx));
            buf = buf.slice(idx + 2);
          }
          return pump();
        });
      };
      return pump();
    }).catch(function (err) {
      // 失败：把刚画的流式气泡收回去，先跟服务器对齐。
      // 服务端现在会保留失败这轮的用户消息（不再偷偷删掉）；能不能把原文放回
      // 输入框，要看 /messages 的真实结果，不能一刀切。
      stopLiveAssistant();
      failed = true;
      userEl.remove();
      var canRestore = !!(ta && document.body.contains(ta));
      var draft = canRestore ? ta.value.trim() : "";
      var pending = chat.pendingSends || [];
      chat.pendingSends = [];
      if (state.chat === chat) renderQueueHint(chat);
      var putBack = function (includeSentText) {
        if (!canRestore) return;
        var restoreParts = includeSentText ? [text] : [];
        restoreParts = restoreParts.concat(pending);
        if (draft) restoreParts.push(draft);
        ta.value = restoreParts.join("\n\n");
        autoGrow(ta);
        if (includeSentText && sentAttachment && !chat.attachment) {
          chat.attachment = sentAttachment;
          paintComposerAttachment(chat);
        }
      };
      showToast(err.message || "发送失败，再试一次。", 4600);
      if (state.chat === chat) {
        return api(chatMessagesPath(chat.personaId, chatSnapshotLimit(chat))).then(function (fresh) {
          if (state.chat !== chat) return;
          var msgs = (fresh && fresh.messages) || [];
          chat.messages = msgs;
          chat.messageTotal = Number((fresh && fresh.message_total) != null
            ? fresh.message_total : msgs.length);
          chat.hasOlder = !!(fresh && fresh.has_more_messages);
          rebuildThread();
          scrollBottom($("#chat-scroll"));
          // 客户端网络断了，但服务端可能已经把用户消息存下/把回复存完。
          // 最后一条若是刚发的用户消息，说明还没答完，不能让用户直接重发造成重复；
          // 如果它后面已经有回复，这一轮其实已经成功，不需要把原文塞回输入框。
          var replyAlreadyThere = false;
          for (var i = msgs.length - 1; i >= Math.max(0, msgs.length - 2); i--) {
            var m = msgs[i];
            if (!m || m.role !== "user" || String(m.content || "") !== text ||
                Number(m.image_id || 0) !== imgId) continue;
            replyAlreadyThere = !!(i < msgs.length - 1 && msgs[i + 1] && msgs[i + 1].role === "assistant");
            break;
          }
          // 如果服务端还在生成（chat_busy），先把输入框留空，等它回完；
          // 否则容易在回复刚出现时误触发送，变成有意重发。
          putBack(!replyAlreadyThere && !(fresh && fresh.chat_busy));
          if (!replyAlreadyThere && fresh && fresh.chat_busy) chat.failedRetryText = text;
          resumeChatWatch(chat, !!(fresh && fresh.chat_busy));
        }).catch(function () {
          // 断网时连 /messages 都拉不到：先把原文还给输入框，同时短轮询等
          // 网络回来。服务端可能还在生成，回复会由这个轮询接回来。
          putBack(true);
          chat.failedRetryText = text;
          resumeChatWatch(chat, true);
        });
      }
    }).then(function () {
      chat.streaming = false;
      if (!failed) chat.sendIdem = null;
      var key = String(chat.personaId);
      if (state.chatSending[key] === chat) delete state.chatSending[key];
      // 会话数据在服务端变过了：旧内存缓存和之前发出的详情读取都不可信。
      state.chatDataGen[key] = (state.chatDataGen[key] || 0) + 1;
      invalidateChatCache(chat.personaId);
      if (state.chat === chat) {
        var btn = $("#send-btn");
        if (btn) btn.disabled = false;
        if (!chat.awaitingReply) setChatTyping(false);
        if (!failed && chat.pendingSends && chat.pendingSends.length) {
          if (chat.flushTimer) clearTimeout(chat.flushTimer);
          chat.flushTimer = setTimeout(function () { chat.flushTimer = 0; flushOutgoing(chat); }, 250);
        } else if (!chat.awaitingReply && ta && document.body.contains(ta)) ta.focus();
      } else if (state.chat && Number(state.chat.personaId) === Number(chat.personaId) &&
                 state.chat.persona) {
        // 发送途中用户切走又切回来了：当前 DOM 已是另一个聊天对象，
        // 用服务端快照补一次，不能等它靠运气过期。
        refreshChatFromServer(chat.personaId);
      }
    });
  }

  // -----------------------------------------------------------------------
  // 路由 / 启动
  // -----------------------------------------------------------------------

  // -----------------------------------------------------------------------
  // 账号 / 钱包 / 站长
  // -----------------------------------------------------------------------

  function timeText(ts) {
    var d = new Date(Number(ts || 0) * 1000);
    if (!isFinite(d.getTime())) return "";
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + " " +
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function signupBonusCopy(kind) {
    var b = state.signupBonus;
    if (!b) return "新用户验证邮箱后可领取新人礼。";
    if (b.active && Number(b.cents) > 0) {
      var days = Number(b.expire_days) || 3;
      return kind === "verify"
        ? "验证后会送你 " + money(b.cents) + " 余额、1 次整理人设免单和 9 个示例角色（" + days + " 天内未使用会过期）。"
        : "新用户验证邮箱后送 " + money(b.cents) + " 余额、1 次整理人设免单和 9 个示例角色（" + days + " 天内未使用会过期）。";
    }
    return kind === "verify"
      ? "验证后会送你 9 个示例角色。"
      : "新用户验证邮箱后送 9 个示例角色。";
  }

  function renderLogin(mode) {
    ++state.renderSeq;
    state.chat = null;
    var isReg = mode === "register";
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main">' +
        announcementHTML() +
        '<section class="auth-card">' +
          '<p class="eyebrow">' + (isReg ? "第一次来" : "欢迎回来") + "</p>" +
          "<h1>" + (isReg ? "先给自己留个位置。" : "回到你的角色身边。") + "</h1>" +
          '<p class="lede">跨领域现在需要账号。邮箱是登录名，验证码会发到它，也是找回密码的地方。' +
            signupBonusCopy("login") + "</p>" +
          '<form id="auth-form" class="auth-form" novalidate>' +
            '<div class="field"><label for="auth-email">邮箱</label>' +
              '<input id="auth-email" type="email" autocomplete="email" placeholder="name@example.com" maxlength="200"></div>' +
            '<div class="field"><label for="auth-password">密码</label>' +
              '<input id="auth-password" type="password" autocomplete="' +
                (isReg ? "new-password" : "current-password") +
                '" placeholder="至少 8 位" maxlength="200"></div>' +
            (isReg ? "" : '<p class="auth-forgot"><a href="#/forgot">忘记密码？</a></p>') +
            (isReg ? '<div class="field"><label for="auth-password2">再输一次密码</label>' +
              '<input id="auth-password2" type="password" autocomplete="new-password" maxlength="200"></div>' : "") +
            (isReg ? '<label class="checkbox-line"><input id="auth-age" type="checkbox"> ' +
              "我已满 18 岁，知道这里的角色由 AI 扮演。</label>" : "") +
            '<button type="submit" class="btn btn-ink auth-submit" id="auth-submit">' +
              (isReg ? "注册并进入" : "登录") + "</button>" +
          "</form>" +
          '<p class="auth-alt">' + (isReg
            ? '已经有账号？<a href="#/login">去登录</a>'
            : '第一次来？<a href="#/login/register">注册一个账号</a>') + "</p>" +
          '<p class="auth-alt"><a href="#/install">安装到桌面</a></p>' +
        "</section>" +
      "</main></div>";

    $("#auth-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var email = $("#auth-email").value.trim();
      var pw1 = $("#auth-password").value;
      if (!email || !pw1) { showToast("邮箱和密码都要填。"); return; }
      var payload = { email: email, password: pw1 };
      if (isReg) {
        if (pw1.length < 8) { showToast("密码至少 8 位。"); return; }
        if (pw1 !== $("#auth-password2").value) { showToast("两次密码不一样。"); return; }
        if (!$("#auth-age").checked) { showToast("请确认你已经满 18 岁。"); return; }
        payload.age_ok = true;
      }
      var btn = $("#auth-submit");
      btn.disabled = true;
      btn.textContent = isReg ? "正在注册…" : "正在登录…";
      api(isReg ? "/api/register" : "/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function (data) {
        state.user = data.user;
        if (data.signup_bonus) state.signupBonus = data.signup_bonus;
        resetChatCache();
        state.verifyMailSent = isReg ? !!data.mail_sent : null;
        showToast(isReg ? "账号建好了。" : "欢迎回来。");
        location.replace(data.user.verified ? "#/" : "#/verify");
      }).catch(function (err) {
        showToast(err.message || "没成功，再试一次。", 4600);
        btn.disabled = false;
        btn.textContent = isReg ? "注册并进入" : "登录";
      });
    });
  }

  function renderMe() {
    ++state.renderSeq;
    state.chat = null;
    var u = state.user;
    app.innerHTML = '<div class="page wallet-page">' + topbarHTML() +
      '<main class="wallet-main">' +
        '<div class="wallet-head"><p class="eyebrow">我的</p>' +
          '<h1>这个房间是你的。</h1></div>' +
        '<div class="me-grid">' +
          '<section class="wallet-card"><p class="eyebrow">账号</p>' +
            '<h2 class="me-email">' + esc(u.email) + "</h2>" +
            '<p class="muted">注册于 ' + esc(timeText(u.created_at)) + "。账号独立，不与别的站点共用。" +
              ' <a class="privacy-link" href="#/privacy">隐私说明</a></p></section>' +
          '<section class="wallet-card"><p class="eyebrow">钱包</p>' +
            '<div class="wallet-balance">' + esc(money(u.balance_cents)) + "</div>" +
            giftExpiryNoteHTML(u) +
            '<div class="wallet-actions"><a class="btn btn-ink" href="#/recharge">充值 / 兑换码</a></div></section>' +
        "</div>" +
        '<section class="wallet-card me-pinned-notice" role="note" aria-label="置顶公告">' +
          '<p class="eyebrow">置顶公告</p>' +
          '<h2>本站仅限成年人参与。</h2>' +
          '<p class="muted">' + esc(TOP_NOTICE_TEXT) + '</p>' +
        "</section>" +
        '<section class="wallet-card me-support">' +
          '<p class="eyebrow">售后与意见</p>' +
          '<h2>找不到人，就直接找站长。</h2>' +
          '<p class="muted">售后 QQ 群 <strong class="me-support-qq">467086608</strong>。遇到问题、想提建议，也可以投进意见收集箱。</p>' +
          '<div class="wallet-actions">' +
            '<button type="button" class="btn btn-ink" data-contact-open>打开售后 QQ 群</button>' +
            '<a class="btn btn-ghost" href="#/feedback">意见收集箱</a>' +
          "</div></section>" +
        '<section class="wallet-card"><p class="muted">跨领域的余额只能在这里用。角色和聊天记录归这个账号；不要把密码告诉别人。</p>' +
          '<div class="wallet-actions">' +
            (u.is_admin ? '<a class="btn btn-ghost" href="#/admin">站长审核</a>' : "") +
            '<a class="btn btn-ghost" href="#/settings">头像与设置</a>' +
            '<a class="btn btn-ghost" href="#/install">装到桌面</a>' +
            '<button type="button" class="btn btn-ghost" id="me-logout">退出登录</button>' +
          "</div></section>" +
      "</main></div>";
    $("#me-logout").addEventListener("click", function () {
      api("/api/logout", { method: "POST" }).then(function (d) {
        state.user = null;
        if (d && d.signup_bonus) state.signupBonus = d.signup_bonus;
        resetChatCache();
        showToast("已退出登录。");
        location.hash = "#/login";
      }).catch(function (err) {
        showToast(err.message || "退出失败。");
      });
    });
  }

  function renderFeedback() {
    ++state.renderSeq;
    state.chat = null;
    var u = state.user || {};
    app.innerHTML = '<div class="page wallet-page">' + topbarHTML() +
      '<main class="wallet-main">' +
        '<div class="wallet-head"><p class="eyebrow">意见收集箱</p>' +
          '<h1>有什么想对站长说的？</h1>' +
          '<p class="lede">用得不顺手、遇到了问题、想要什么功能，都可以写在这里。只有站长能看到，不会公开。</p></div>' +
        '<section class="wallet-card feedback-card">' +
          '<form id="feedback-form" class="feedback-form">' +
            '<div class="field"><label for="feedback-content">想说的话</label>' +
              '<textarea id="feedback-content" rows="7" maxlength="2000" placeholder="哪里不好用、发生了什么问题、想要什么功能……"></textarea>' +
              '<div class="feedback-count"><span id="feedback-count">0</span> / 2000</div></div>' +
            '<div class="field"><label for="feedback-contact">怎么联系你？（可不填）</label>' +
              '<input id="feedback-contact" type="text" maxlength="120" placeholder="QQ / 邮箱 / 其他联系方式"></div>' +
            '<p class="muted small">提交会带上这个账号的邮箱：' + esc(u.email || "") + '</p>' +
            '<div class="wallet-actions"><button type="submit" class="btn btn-ink" id="feedback-submit">投递到意见箱</button></div>' +
          '</form>' +
        '</section>' +
        '<section class="wallet-card" id="feedback-mine-section">' +
          '<div class="wallet-card-head"><h2>我的意见</h2><span class="muted small">站长回复会显示在这里</span></div>' +
          '<div id="feedback-mine-list" class="feedback-mine-list"><p class="muted small">正在加载……</p></div>' +
        '</section>' +
        '<section class="wallet-card feedback-help">' +
          '<p>急着找人？<button type="button" class="notice-link" data-contact-open>售后 QQ 群 467086608</button></p>' +
        '</section>' +
      '</main></div>';

    var form = $("#feedback-form");
    var contentEl = $("#feedback-content");
    var countEl = $("#feedback-count");
    var mySeq = state.renderSeq;

    function feedbackMineHTML(items) {
      if (!items.length) return '<p class="empty">还没投递过意见。</p>';
      return items.map(function (f) {
        var reply = String(f.reply || "").trim();
        return '<div class="feedback-mine">' +
          '<div class="feedback-mine-meta"><span>' + esc(timeText(f.created_at)) + '</span>' +
            '<span class="ost ' + (reply ? "ok" : "wait") + '">' + (reply ? "站长已回复" : "等待回复") + '</span></div>' +
          '<p class="feedback-mine-content">' + esc(f.content) + '</p>' +
          (reply ? '<div class="feedback-reply"><p class="feedback-reply-label">站长回复 · ' +
            esc(timeText(f.reply_at)) + '</p><p class="feedback-reply-body">' + esc(reply) + '</p></div>' : '') +
        '</div>';
      }).join("");
    }

    function loadMyFeedback() {
      api("/api/feedback").then(function (d) {
        if (mySeq !== state.renderSeq) return;
        var box = $("#feedback-mine-list");
        if (box) box.innerHTML = feedbackMineHTML((d && d.items) || []);
      }).catch(function (err) {
        if (mySeq !== state.renderSeq) return;
        var box = $("#feedback-mine-list");
        if (box) box.innerHTML = '<p class="muted small">' + esc((err && err.message) || "加载失败。") + '</p>';
      });
    }
    loadMyFeedback();
    contentEl.addEventListener("input", function () {
      countEl.textContent = String(contentEl.value.length);
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var content = contentEl.value.trim();
      if (content.length < 4) { showToast("再多写几个字吧（至少 4 个字）。"); return; }
      var btn = $("#feedback-submit");
      btn.disabled = true;
      btn.textContent = "发送中…";
      api("/api/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: content,
          contact: $("#feedback-contact").value.trim(),
          page: location.hash
        })
      }).then(function () {
        showToast("已投递到意见箱，谢谢你的意见。", 4200);
        contentEl.value = "";
        $("#feedback-contact").value = "";
        countEl.textContent = "0";
        btn.disabled = false;
        btn.textContent = "投递到意见箱";
        loadMyFeedback();
      }).catch(function (err) {
        showToast((err && err.message) || "没投递上，稍后再试。", 4600);
        btn.disabled = false;
        btn.textContent = "投递到意见箱";
      });
    });
  }

  function orderStatusText(o) {
    if (o.status === "approved") return "已到账";
    if (o.status === "rejected") return "已拒绝";
    if (o.status === "expired") return "已失效";
    return o.paid_at ? "已付款 · 待确认" : "待付款";
  }

  function orderRowsHTML(items) {
    if (!items || !items.length) return '<div class="empty">还没有充值记录。</div>';
    return items.map(function (o) {
      var cls = o.status === "approved" ? "ok" :
        (o.status === "rejected" || o.status === "expired") ? "bad" : "wait";
      var amount = Number(o.amount_cents || 0);
      var pay = Number(o.pay_cents || amount);
      var copy = o.status === "pending"
        ? ' <button type="button" class="order-copy" data-copy-order="' + esc(o.id) +
          '" aria-label="复制订单号 ' + esc(o.id) + '">复制</button>'
        : "";
      return '<div class="order-row">' +
        '<span class="order-id">' + esc(o.id) + copy + "</span>" +
        '<span>' + esc(money(amount)) +
          (pay !== amount ? ' <small class="muted">旧订单应付 ' + esc(money(pay)) + "</small>" : "") +
        "</span>" +
        '<span class="ost ' + cls + '">' + esc(orderStatusText(o)) + "</span>" +
        '<span class="muted small">' + esc(o.created_at) + "</span>" +
      "</div>";
    }).join("");
  }

  function ledgerRowsHTML(items) {
      var labels = { chat: "对话", parse: "角色整理", creative: "角色创意", parse_free: "整理免单", image: "生成插画", image_refund: "插画失败退回", phone: "补写角色手机", phone_live: "查手机实时反应", world_parse: "多人世界拆解", world_image: "多人世界空景图", world_image_refund: "空景图失败退回", world_chat: "多人世界群聊", topup: "充值到账", redeem: "兑换码", bonus: "新用户赠送", gift: "全站赠送", reward: "奖励余额", gift_expire: "赠送过期", refund: "计费异常退款", admin_grant: "站长加余额", penalty: "违规扣款" };
    if (!items || !items.length) return '<div class="empty">还没有账单。</div>';
    return items.map(function (x) {
      var amt = Number(x.amount_cents || 0);
      return '<div class="ledger-row">' +
        '<span class="ledger-kind">' + esc(labels[x.kind] || x.kind) + "</span>" +
        '<span class="ledger-detail">' + esc(x.detail || "") + "</span>" +
        '<span class="ledger-amt' + (amt >= 0 ? " plus" : "") + '">' +
          (amt >= 0 ? "+" : "") + esc(money(amt)) + "</span>" +
        '<span class="muted small">' + esc(timeText(x.created_at)) + " · 余额 " + esc(money(x.balance_cents)) + "</span>" +
      "</div>";
    }).join("");
  }

  function imagePriceRowsHTML(images) {
    var models = (images && images.models) || [];
    if (!models.length) return "";
    return '<h3 class="price-subhead">图片模型</h3>' +
      '<p class="muted small">图片模型只在「生成插画」里选择，不进入聊天模型列表。按实际选择的那一档收费，失败退回。</p>' +
      '<div class="price-list">' + models.map(function (m) {
        var priceText = (m.variants || []).map(function (v) {
          return v.label + " " + money(v.price_cents) + (Number(m.count_per_request || 1) > 1 ? "/次" : "/张");
        }).join(" / ");
        var unit = Number(m.count_per_request || 1) > 1
          ? "每次请求 " + m.count_per_request + " 张" : "按张计费";
        return '<div class="price-row"><span>' + esc(m.name) +
          (m.badge ? ' <span class="price-change down">' + esc(m.badge) + "</span>" : "") +
          "</span><span>" + esc(priceText) + "</span>" +
          '<span class="price-turns">' + esc(unit) + "</span>" +
          '<span class="price-change-detail">' + esc(m.note || "") + "</span></div>";
      }).join("") + "</div>";
  }

  function priceRowsHTML(pr) {
    var chat = (pr && pr.chat) || {};
    var ids = Object.keys(chat);
    var imageCount = ((pr && pr.images && pr.images.models) || []).length;
    if (!ids.length) return '<p class="muted">价格表还没载入。</p>';
    var changes = (pr && pr.price_changes) || {};
    var since = "";
    ids.forEach(function (id) {
      if (!since && changes[id] && changes[id].since) since = changes[id].since;
    });
    var legend = since
      ? '<p class="price-change-legend">标了「涨价」「降价」的模型，是相对 ' + esc(since) +
        ' 上一次价目的变动（一涨一降写「有涨有降」）；下面列出旧价 → 新价，按 token 的单位是每百万 token，按次的是每次。</p>'
      : "";
    return legend + '<div class="price-list">' + ids.map(function (id) {
      var p = chat[id] || {};
      var hint = roundHintsForPrice(p);
      var change = changes[id];
      var perCall = isPerCallPrice(p);
      var sameCall = perCall && Number(p.per_call) === Number(p.per_call_long);
      var priceText = perCall
        ? (sameCall
          ? "按次 " + money(p.per_call) + "/次 · 长短同价"
          : "按次 " + money(p.per_call) + "/次 · 输入超 " + Math.round(Number(p.long_context_threshold || 100000) / 1000) +
            "K " + money(p.per_call_long) + "/次")
        : "输入 " + money(p.in) + " / 输出 " + money(p.out) + " · 每百万 token";
      var turnsText = perCall
        ? (sameCall
          ? "¥10 ≈ " + esc(hint.short) + " 次（长短同价）"
          : "¥10 ≈ 标准 " + esc(hint.short) + " 次 / 长上下文 " + esc(hint.long) + " 次")
        : "¥10 ≈ 短 " + esc(hint.short) + " 轮 / 长 " + esc(hint.long) + " 轮";
      return '<div class="price-row"><span>' + esc(modelDisplayName(id)) +
        (change ? " " + priceChangeTagHTML(change) : "") +
        "</span><span>" + esc(priceText) + "</span>" +
        '<span class="price-turns">' + turnsText + "</span>" +
        (change ? '<span class="price-change-detail">' + esc(priceChangeText(change)) + "</span>" : "") +
        "</div>";
    }).join("") + "</div>" +
      '<p class="muted small">按 token 的计价 = 输入 token × 输入价 + 输出 token × 输出价，按百万 token 折算；每次调用最低 1 分。</p>' +
      '<p class="muted small">按次计费（如 Gemini 4 Argon）：每次扣一次标价；「非缓存输入 + 缓存读 / 20」超过 100K token 按长上下文价。思考 token 计入输出额度（按 token 模型照常计费）。</p>' +
      '<p class="muted small">聊天里 TA 发图：自动用默认 GPT Image 2.6 · 1K，按「¥10 约算」上方同一张实价扣费，失败退回。</p>' +
      '<p class="muted small">右上角手动「生成插画」：可选下面 ' + imageCount + ' 个图片模型，确认后才扣，失败退回。文档导出与图纸渲染不收费。</p>' +
      imagePriceRowsHTML(pr.images);
  }

  function renderRecharge() {
    var seq = ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="loading">……</div>';
    Promise.all([
      api("/api/me"), api("/api/orders"), api("/api/ledger"), api("/api/qr"), api("/api/pricing")
    ]).then(function (res) {
      if (seq !== state.renderSeq) return;
      if (res[0] && res[0].user) state.user = res[0].user;
      var orders = (res[1] && res[1].items) || [];
      var ledger = (res[2] && res[2].items) || [];
      var qr = res[3] || {};
      var prices = res[4] || {};
      var rechargeClosed = !!qr.recharge_closed;
      var rechargeNotice = qr.recharge_notice || rechargeNoticeFor(qr.recharge_reopen_time);
      var amount = 3000;
      var channel = "alipay";
      var currentOrder = null;
      var amts = [1000, 3000, 5000, 10000, 30000];

      function handleRechargeClosed(err) {
        if (err && err.code === "recharge_closed") {
          rechargeClosed = true;
          rechargeNotice = err.message || rechargeNotice;
          noticeDialog(rechargeNotice, "充值提示");
          return true;
        }
        return false;
      }

      function syncRechargeBanner() {
        var el = document.getElementById("rc-wallet-notice");
        if (!el) return;
        el.classList.toggle("is-closed", rechargeClosed);
        el.textContent = rechargeClosed ? rechargeNotice
          : "充值为人工通过，请在白天10:30-23:00充值，以免影响体验，望谅解。由于为人工手动批阅，下单后一定要点已确认付款，以免订单失效。";
      }

      app.innerHTML = '<div class="page wallet-page">' + topbarHTML() +
        '<main class="wallet-main">' +
          '<div class="wallet-head"><p class="eyebrow">钱包</p>' +
            '<h1>充一点，接着聊。</h1>' +
            '<p class="lede">按模型用量扣费。跨领域的余额独立，只在跨领域用。</p></div>' +
          '<p class="wallet-notice' + (rechargeClosed ? " is-closed" : "") + '" role="note" id="rc-wallet-notice">' +
            esc(rechargeClosed ? rechargeNotice : "充值为人工通过，请在白天10:30-23:00充值，以免影响体验，望谅解。由于为人工手动批阅，下单后一定要点已确认付款，以免订单失效。") + '</p>' +
          '<section class="wallet-card wallet-balance-card"><span class="eyebrow">当前余额</span>' +
            '<div class="wallet-balance" id="wallet-balance">' + esc(money(state.user.balance_cents)) + "</div>" +
            giftExpiryNoteHTML(state.user) +
            '<p class="muted">订单号以 KY- 开头；订单和余额都在这里单独记账。</p></section>' +
          '<section class="wallet-card">' +
            '<div class="wallet-card-head"><h2>扫码充值</h2><span class="muted small">人工确认</span></div>' +
            '<div class="field"><p class="field-label">支付方式</p><div class="wallet-seg" id="rc-ch">' +
              '<button type="button" data-ch="alipay" class="active">支付宝</button>' +
              (qr.has_wx ? '<button type="button" data-ch="wechat">微信支付</button>' : "") +
            '</div></div>' +
            (qr.has_wx ? '<p class="muted small rc-wx-note">微信赞赏不用于商业用途。</p>' : "") +
            '<div class="field"><label for="rc-custom">充值金额（元）</label>' +
              '<input id="rc-custom" type="text" inputmode="decimal" placeholder="1 – 5000" autocomplete="off"></div>' +
            '<div class="wallet-seg wallet-amts" id="rc-amts">' +
              amts.map(function (a) {
                return '<button type="button" data-amt="' + a + '"' + (a === amount ? ' class="active"' : "") + ">" +
                  esc(money(a)) + "</button>";
              }).join("") +
            "</div>" +
            '<button type="button" class="btn btn-ink" id="rc-make">生成付款订单</button>' +
            '<p class="muted small">生成订单后，复制订单号并在付款「备注 / 附言」里填写；未标记付款的订单 15 分钟后失效，付款后等站长确认。</p>' +
            '<div id="rc-pay" class="rc-pay" hidden>' +
              '<div class="qr-box"><img id="rc-qr" src="/static/payqr.png" alt="收款码"></div>' +
              '<div class="rc-pay-side">' +
                '<p class="qr-label">应付金额</p>' +
                '<p class="pay-amount" id="rc-amount"></p>' +
                '<p class="qr-label">付款时请备注这个订单号</p>' +
                '<p class="pay-order-id" id="rc-pay-id"></p>' +
                '<button type="button" class="btn btn-ghost" id="rc-copy-order" aria-label="复制订单号">复制订单号</button>' +
                '<p class="muted small" id="rc-pay-hint"></p>' +
                '<button type="button" class="btn btn-ink" id="rc-paid">我已付款</button>' +
                '<p class="muted small" id="rc-msg"></p>' +
                '<p class="muted small">收款方：无限画布</p>' +
              "</div>" +
            "</div>" +
          "</section>" +
          '<section class="wallet-card">' +
            '<div class="wallet-card-head"><h2>兑换码</h2><span class="muted small">不记名，一次性使用</span></div>' +
            '<div class="inline-form"><input id="rc-code" type="text" placeholder="KY00000000" autocomplete="off" spellcheck="false">' +
              '<button type="button" class="btn btn-ink" id="rc-redeem">兑换</button></div>' +
            '<p class="muted small" id="rc-redeem-msg"></p>' +
          "</section>" +
          '<section class="wallet-card">' +
            '<div class="wallet-card-head"><h2>我的充值记录</h2></div>' +
            '<div id="rc-orders">' + orderRowsHTML(orders) + "</div>" +
          "</section>" +
          '<details class="wallet-card"><summary>价格表</summary>' +
            priceRowsHTML(prices) + "</details>" +
          '<details class="wallet-card"><summary>账单明细</summary>' + ledgerRowsHTML(ledger) + "</details>" +
        "</main></div>";

      function syncAmt() {
        Array.prototype.forEach.call(document.querySelectorAll("#rc-amts button"), function (b) {
          b.classList.toggle("active", Number(b.dataset.amt) === amount);
        });
      }

      function refreshOrders() {
        return api("/api/orders").then(function (d) {
          var box = $("#rc-orders");
          if (box) box.innerHTML = orderRowsHTML((d && d.items) || []);
        }).catch(function () {});
      }

      function showOrder(o, noScroll) {
        currentOrder = o;
        var box = $("#rc-pay");
        if (!box) return;
        var isWechat = o.channel === "wechat";
        var due = Number(o.pay_cents || o.amount_cents || 0);
        var face = Number(o.amount_cents || due);
        var legacyDue = due !== face;
        box.hidden = false;
        $("#rc-qr").src = isWechat ? "/static/wechat-reward.jpg" : "/static/payqr.png";
        $("#rc-qr").alt = isWechat ? "微信支付收款码（微信赞赏不用于商业用途）" : "支付宝收款码";
        $("#rc-amount").textContent = money(due);
        if (legacyDue) {
          $("#rc-pay-hint").textContent = "这张是旧订单，请按原应付金额 " + money(due) +
            " 付款，并备注订单号；下次生成的新订单按所选金额付款。" +
            (isWechat ? "微信赞赏不用于商业用途。" : "");
        } else if (isWechat) {
          $("#rc-pay-hint").textContent = "请用微信扫码，按上面的金额付款，并在付款「备注」里粘贴订单号；" +
            "微信赞赏不用于商业用途。付完点「我已付款」。";
        } else {
          $("#rc-pay-hint").textContent = "请按上面的金额付款，并在支付宝的「备注」或「附言」里粘贴订单号。" +
            "付完点「我已付款」，站长核对后到账。";
        }
        $("#rc-pay-id").textContent = o.id;
        if (o.paid_at) {
          $("#rc-msg").textContent = "这张订单已标记付款，等站长核对后到账。";
          $("#rc-paid").disabled = true;
        } else {
          $("#rc-msg").textContent = (o.reused ? "还是刚才那张订单，没有重复生成。" : "") +
            "15 分钟内完成付款，然后点「我已付款」。";
          $("#rc-paid").disabled = false;
        }
        if (!noScroll) box.scrollIntoView({ behavior: "smooth", block: "center" });
      }

      function resumePendingOrder() {
        // 用户去支付宝/微信付完款再切回来，手机浏览器常会重载页面；原来只把
        // 订单写在页面底部「我的充值记录」里，付款区和「我已付款」按钮被藏起来，
        // 用户就找不到确认入口。重新进入时把那张 pending 订单重新打开。
        var pending = orders.filter(function (o) { return o.status === "pending"; });
        if (!pending.length) return;
        pending.sort(function (a, b) {
          // 已标记付款的排前面（最需要看到「等站长确认」），其次按最新。
          if (!!a.paid_at !== !!b.paid_at) return a.paid_at ? -1 : 1;
          return String(b.created_at || "").localeCompare(String(a.created_at || ""));
        });
        var o = pending[0];
        amount = Number(o.amount_cents || amount);
        channel = o.channel === "wechat" ? "wechat" : "alipay";
        Array.prototype.forEach.call(document.querySelectorAll("#rc-ch button"), function (x) {
          x.classList.toggle("active", x.dataset.ch === channel);
        });
        syncAmt();
        showOrder(o, true);
        if (!o.paid_at) {
          $("#rc-msg").textContent = "你有一张未完成的订单，已为你打开。" + $("#rc-msg").textContent;
        }
      }

      function copyOrderNo(id) {
        if (!id) return;
        copyText(id).then(function () {
          showToast("订单号已复制，付款时请粘贴到「备注 / 附言」。", 3800);
        }).catch(function () {
          showToast("复制失败，请长按选中订单号手动复制。", 3800);
        });
      }

      $("#rc-copy-order").addEventListener("click", function () {
        copyOrderNo(currentOrder && currentOrder.id);
      });
      $("#rc-orders").addEventListener("click", function (ev) {
        var b = ev.target.closest ? ev.target.closest("[data-copy-order]") : null;
        if (b) copyOrderNo(b.getAttribute("data-copy-order"));
      });
      $("#rc-ch").addEventListener("click", function (e) {
        var b = e.target.closest("button[data-ch]");
        if (!b) return;
        channel = b.dataset.ch;
        Array.prototype.forEach.call(document.querySelectorAll("#rc-ch button"), function (x) {
          x.classList.toggle("active", x === b);
        });
        $("#rc-pay").hidden = true;
        currentOrder = null;
      });
      $("#rc-amts").addEventListener("click", function (e) {
        var b = e.target.closest("button[data-amt]");
        if (!b) return;
        amount = Number(b.dataset.amt);
        $("#rc-custom").value = "";
        syncAmt();
      });
      $("#rc-custom").addEventListener("input", function () {
        var v = parseFloat(this.value);
        if (isFinite(v) && v > 0) amount = Math.round(v * 100);
        syncAmt();
      });
      $("#rc-make").addEventListener("click", function () {
        if (amount < 100 || amount > 500000) { showToast("金额需在 ¥1 – ¥5000 之间。"); return; }
        var btn = this;
        btn.disabled = true;
        api("/api/orders", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount_cents: amount, channel: channel })
        }).then(function (o) {
          rechargeClosed = false;
          syncRechargeBanner();
          showOrder(o);
          if (o.reused) {
            showToast(o.paid_at ? "这张订单已经标记付款，等站长确认，不用再生成。" : "你已有一张待付款订单，已打开原订单，没有重复生成。", 4600);
          }
          refreshOrders();
        }).catch(function (err) {
          if (!handleRechargeClosed(err)) showToast(err.message || "下单失败，再试一次。", 4600);
        }).then(function () { btn.disabled = false; });
      });
      $("#rc-paid").addEventListener("click", function () {
        if (!currentOrder) { showToast("先生成付款订单。"); return; }
        var btn = this;
        btn.disabled = true;
        api("/api/orders/mark-paid", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: currentOrder.id })
        }).then(function (d) {
          rechargeClosed = false;
          syncRechargeBanner();
          if (currentOrder) currentOrder.paid_at = (d && d.paid_at) || "已标记";
          showToast("已标记付款，等站长核对后到账。");
          if (currentOrder) showOrder(currentOrder);
          refreshOrders();
        }).catch(function (err) {
          if (!handleRechargeClosed(err)) showToast(err.message || "标记失败。", 4600);
          btn.disabled = false;
        });
      });
      $("#rc-redeem").addEventListener("click", function () {
        var code = ($("#rc-code").value || "").trim().toUpperCase();
        var msg = $("#rc-redeem-msg");
        if (!code) { msg.textContent = "请输入兑换码。"; return; }
        var btn = this;
        btn.disabled = true;
        msg.textContent = "兑换中…";
        api("/api/redeem", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: code })
        }).then(function (d) {
          showToast("兑换成功，+" + money(d.amount_cents));
          renderRecharge();
        }).catch(function (err) {
          if (handleRechargeClosed(err)) {
            msg.textContent = rechargeNotice;
            btn.disabled = false;
            return;
          }
          msg.textContent = err.message || "兑换失败。";
          btn.disabled = false;
        });
      });
      resumePendingOrder();
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "钱包加载失败。");
    });
  }

  function renderAdmin() {
    var seq = ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="loading">……</div>';
    Promise.all([api("/api/admin/orders"), api("/api/admin/codes"), api("/api/admin/feedback"),
      api("/api/admin/users"), api("/api/admin/grants"), api("/api/admin/recharge")]).then(function (res) {
      if (seq !== state.renderSeq) return;
      var orders = (res[0] && res[0].items) || [];
      var codes = (res[1] && res[1].items) || [];
      var feedbackItems = (res[2] && res[2].items) || [];
      var feedbackUnread = (res[2] && res[2].unread) || 0;
      var adminUsers = (res[3] && res[3].items) || [];
      var adminGrants = (res[4] && res[4].items) || [];
      var bonusInfo = res[0] && res[0].signup_bonus;
      var rechargeState = res[5] || { closed: false, reopen_time: "10:30", notice: "" };
      var orderHtml = !orders.length ? '<div class="empty">还没有充值订单。</div>' :
        orders.map(function (o) {
          var cls = o.status === "approved" ? "ok" :
            (o.status === "rejected" || o.status === "expired") ? "bad" : "wait";
          var actions = o.status === "pending"
            ? '<span class="admin-actions">' +
              '<button type="button" class="btn btn-ink btn-small" data-review="approve" data-order="' + esc(o.id) + '">通过</button>' +
              '<button type="button" class="btn btn-ghost btn-small" data-review="reject" data-order="' + esc(o.id) + '">拒绝</button>' +
              "</span>"
            : "";
          return '<div class="admin-order">' +
            '<div class="admin-order-top"><strong>' + esc(o.id) + "</strong>" +
              '<span class="ost ' + cls + '">' + esc(orderStatusText(o)) + "</span></div>" +
            '<div class="admin-order-meta"><span>' + esc(o.email || "（未知用户）") + "</span>" +
              "<span>充值 " + esc(money(o.amount_cents)) + " / 实付 " + esc(money(o.pay_cents)) + "</span>" +
              "<span>" + esc(o.channel || "") + "</span></div>" +
            '<div class="admin-order-meta"><span>下单 ' + esc(o.created_at) + "</span>" +
              (o.paid_at ? "<span>标记付款 " + esc(o.paid_at) + "</span>" : "") +
              (o.reviewed_at ? "<span>处理 " + esc(o.reviewed_at) + "</span>" : "") +
              (o.note ? "<span>" + esc(o.note) + "</span>" : "") + "</div>" +
            actions +
          "</div>";
        }).join("");
      var orderPending = orders.filter(function (o) { return o.status === "pending"; }).length;
      var adminUsersHTML = function (items) {
        if (!items.length) return '<div class="empty">没有用户。</div>';
        return items.map(function (x) {
          return '<div class="code-row">' +
            '<span><strong>#' + esc(x.id) + '</strong> ' + esc(x.email) +
              (x.verified ? "" : ' <span class="muted small">未验证</span>') +
              (x.is_admin ? ' <span class="muted small">站长</span>' : "") + "</span>" +
            '<span>余额 ' + esc(money(x.balance_cents)) + "</span>" +
            '<button type="button" class="btn btn-ghost btn-small" data-fill-user="' + esc(x.email) + '">填入</button>' +
          "</div>";
        }).join("");
      };
      var adminUsersHtml = adminUsersHTML(adminUsers);
      var adminGrantsHtml = !adminGrants.length ? '<div class="empty">还没有手动加过余额。</div>' :
        adminGrants.map(function (g) {
          return '<div class="admin-order">' +
            '<div class="admin-order-top"><strong>' + esc(g.email || ("用户 #" + g.user_id)) + "</strong>" +
              '<span class="ost ok">+' + esc(money(g.amount_cents)) + "</span></div>" +
            '<div class="admin-order-meta">' +
              "<span>加后余额 " + esc(money(g.balance_cents)) + "</span>" +
              (g.detail ? "<span>" + esc(g.detail) + "</span>" : "") +
              "<span>" + esc(timeText(g.created_at)) + "</span>" +
            "</div></div>";
        }).join("");
      var codeHtml = !codes.length ? '<div class="empty">还没有兑换码。</div>' :
        codes.map(function (c) {
          return '<div class="code-row"><code>' + esc(c.code) + "</code>" +
            "<span>" + esc(money(c.amount_cents)) + "</span>" +
            "<span>" + (c.used_at ? "已用 " + esc(timeText(c.used_at)) : "未用") + "</span></div>";
        }).join("");
      var feedbackHtml = !feedbackItems.length ? '<div class="empty">还没有玩家留言。</div>' :
        feedbackItems.map(function (f) {
          var isUnread = !Number(f.read_at || 0);
          var reply = String(f.reply || "");
          var replied = !!reply.trim();
          return '<div class="admin-feedback' + (isUnread ? " is-unread" : "") + '">' +
            '<div class="admin-order-top"><strong>#' + esc(f.id) + "</strong>" +
              '<span class="ost ' + (replied ? "ok" : (isUnread ? "wait" : "ok")) + '">' + (replied ? "已回复" : (isUnread ? "未读" : "已读")) + "</span></div>" +
            '<p class="admin-feedback-body">' + esc(f.content) + "</p>" +
            '<div class="admin-order-meta">' +
              "<span>" + esc(f.email || ("用户 #" + f.user_id)) + "</span>" +
              (f.contact ? "<span>联系：" + esc(f.contact) + "</span>" : "") +
              (f.page ? "<span>来自 " + esc(f.page) + "</span>" : "") +
              "<span>" + esc(timeText(f.created_at)) + "</span>" +
            "</div>" +
            (replied ? '<div class="feedback-reply admin-feedback-reply"><p class="feedback-reply-label">站长回复 · ' +
              esc(timeText(f.reply_at)) + '</p><p class="feedback-reply-body">' + esc(reply) + "</p></div>" : "") +
            '<div class="field admin-feedback-reply-field"><textarea data-feedback-reply-input="' + esc(f.id) +
              '" rows="2" maxlength="2000" placeholder="回复玩家（发送后会清空，玩家本人可见）"></textarea></div>' +
            '<div class="admin-actions">' +
              (isUnread ? '<button type="button" class="btn btn-ink btn-small" data-feedback="read" data-feedback-id="' + esc(f.id) + '">标为已读</button>' : "") +
              '<button type="button" class="btn btn-ink btn-small" data-feedback="reply" data-feedback-id="' + esc(f.id) + '">' + (replied ? "修改回复" : "回复") + "</button>" +
              '<button type="button" class="btn btn-ghost btn-small" data-feedback="delete" data-feedback-id="' + esc(f.id) + '">删除</button>' +
            "</div>" +
          "</div>";
        }).join("");

      app.innerHTML = '<div class="page wallet-page">' + topbarHTML() +
        '<main class="wallet-main">' +
          '<div class="wallet-head"><p class="eyebrow">站长</p><h1>审核与兑换码。</h1>' +
            '<p class="lede">这里只显示跨领域的订单和余额。请核对付款备注里的订单号及实际到账后再点「通过」，余额会马上加到对方账户。</p>' +
            (bonusInfo ? '<p class="muted small">注册用户 ' + esc(bonusInfo.user_count) + ' · 新用户赠送 ' +
              (bonusInfo.active ? esc(money(bonusInfo.cents)) + ' 余额 + 1 次整理人设免单 · 不限人数 · ' +
                esc(Number(bonusInfo.expire_days) || 3) + ' 天未使用过期' : '已关闭') + '</p>' : '') +
          '</div>' +
          '<section class="wallet-card" id="admin-recharge-switch">' +
            '<div class="wallet-card-head"><h2>充值系统开关</h2>' +
              '<span class="ost ' + (rechargeState.closed ? "bad" : "ok") + '">' +
                (rechargeState.closed ? "已关闭" : "已开启") + "</span></div>" +
            '<form id="admin-recharge-form">' +
              '<label class="admin-recharge-check"><input type="checkbox" id="admin-recharge-closed"' +
                (rechargeState.closed ? " checked" : "") +
                '> 关闭充值（关闭期间用户不能生成订单、标记付款、使用兑换码）</label>' +
              '<div class="field"><label for="admin-recharge-time">提示里显示的自定义时间</label>' +
                '<input id="admin-recharge-time" type="text" maxlength="40" autocomplete="off" placeholder="例如 10:30" value="' +
                esc(rechargeState.reopen_time || "10:30") + '"></div>' +
              '<p class="muted small">用户点「生成付款订单」时弹出的提示：</p>' +
              '<p class="admin-recharge-preview" id="admin-recharge-preview">' +
                esc(rechargeNoticeFor(rechargeState.reopen_time)) + "</p>" +
              '<div class="admin-actions"><button type="submit" class="btn btn-ink" id="admin-recharge-save">保存</button></div>' +
            "</form>" +
            '<p class="muted small">关闭立即生效，不用重启。关着时：生成订单、点「我已付款」、兑换码都会被拦，并弹出上面的提示；站长审核订单、手动加余额不受影响。</p>' +
          "</section>" +
          '<section class="wallet-card" id="admin-balance-section">' +
            '<div class="wallet-card-head"><h2>手动加余额</h2>' +
              '<span class="muted small">直接到账 · 写账本</span></div>' +
            '<form id="admin-balance-form">' +
              '<div class="field"><label for="admin-balance-user">用户邮箱 / 数字 ID</label>' +
                '<input id="admin-balance-user" type="text" list="admin-users-list" autocomplete="off" placeholder="someone@qq.com 或 12">' +
              '</div>' +
              '<div class="field"><label for="admin-balance-yuan">加多少（元）</label>' +
                '<input id="admin-balance-yuan" type="text" inputmode="decimal" autocomplete="off" placeholder="10">' +
              '</div>' +
              '<div class="field"><label for="admin-balance-note">备注（可选）</label>' +
                '<input id="admin-balance-note" type="text" autocomplete="off" placeholder="例如：活动奖励 / 补偿">' +
              '</div>' +
              '<div class="admin-actions"><button type="submit" class="btn btn-ink" id="admin-balance-submit">给 TA 加余额</button></div>' +
            '</form>' +
            '<datalist id="admin-users-list">' + adminUsers.map(function (x) {
              return '<option value="' + esc(x.email) + '">#' + esc(x.id) + " · 余额 " + esc(money(x.balance_cents)) + "</option>";
            }).join("") + '</datalist>' +
            '<p class="muted small">加完立刻到账，不用等充值审核。这笔会写进对方的账单，备注也会显示在对方账单里。</p>' +
            '<details class="admin-user-details"><summary>查找用户 / 看余额（最近 30 个）</summary>' +
              '<form id="admin-user-search-form" class="inline-form">' +
                '<input id="admin-user-search-q" type="text" autocomplete="off" placeholder="邮箱或数字 ID">' +
                '<button type="submit" class="btn btn-ghost btn-small">查找</button>' +
              '</form>' +
              '<div id="admin-user-results">' + adminUsersHtml + '</div>' +
            '</details>' +
            '<div class="wallet-card-head" style="margin-top:16px"><h2>最近手动加余额</h2></div>' +
            adminGrantsHtml +
          '</section>' +
          '<details class="wallet-card" id="admin-orders-section"' + (state.adminOrdersOpen ? " open" : "") + '>' +
            '<summary>充值订单 · ' + esc(orders.length) + ' 条' +
              (orderPending ? ' · 待处理 ' + esc(orderPending) + ' 条' : '') + '</summary>' +
            '<div class="wallet-card-head" style="margin-top:10px"><h2>充值订单</h2>' +
            '<button type="button" class="btn btn-ghost btn-small" id="admin-refresh">刷新</button></div>' +
            orderHtml + "</details>" +
          '<section class="wallet-card"><div class="wallet-card-head"><h2>兑换码</h2></div>' +
            '<form id="admin-code-form" class="inline-form">' +
              '<input id="admin-code-yuan" type="text" inputmode="decimal" placeholder="每张面额（元）" value="10">' +
              '<input id="admin-code-count" type="text" inputmode="numeric" placeholder="数量" value="1">' +
              '<button type="submit" class="btn btn-ink" id="admin-code-make">生成</button>' +
            "</form>" +
            '<p class="muted small">兑换码以 KY 开头，一次性使用。生成后请复制给玩家。</p>' +
            '<div class="code-list">' + codeHtml + "</div></section>" +
          '<section class="wallet-card" id="admin-feedback-section">' +
            '<div class="wallet-card-head"><h2>意见收集箱</h2>' +
              '<span class="muted small">' + (feedbackUnread ? "未读 " + esc(feedbackUnread) + " 条 · " : "") +
                "共 " + esc(feedbackItems.length) + " 条</span></div>" +
            '<div class="admin-feedback-list">' + feedbackHtml + "</div></section>" +
        "</main></div>";

      $("#admin-refresh").addEventListener("click", function () { renderAdmin(); });
      var adminOrdersDetails = $("#admin-orders-section");
      if (adminOrdersDetails) {
        adminOrdersDetails.addEventListener("toggle", function () {
          state.adminOrdersOpen = !!adminOrdersDetails.open;
        });
      }
      Array.prototype.forEach.call(document.querySelectorAll("[data-review]"), function (b) {
        b.addEventListener("click", function () {
          var action = b.getAttribute("data-review");
          var oid = b.getAttribute("data-order");
          var submitReview = function () {
            b.disabled = true;
            api("/api/admin/order-review", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: oid, action: action })
            }).then(function () {
              showToast(action === "approve" ? "已通过，余额已加到对方账户。" : "已拒绝。");
              renderAdmin();
            }).catch(function (err) {
              showToast(err.message || "处理失败。", 4600);
              b.disabled = false;
            });
          };
          if (action === "reject") {
            confirmDialog("确定拒绝 " + oid + "？").then(function (ok) {
              if (ok) submitReview();
            });
            return;
          }
          submitReview();
        });
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-feedback]"), function (b) {
        b.addEventListener("click", function () {
          var action = b.getAttribute("data-feedback");
          var fid = b.getAttribute("data-feedback-id");
          var replyText = "";
          if (action === "reply") {
            var ta = document.querySelector('[data-feedback-reply-input="' + fid + '"]');
            replyText = ta ? String(ta.value || "").trim() : "";
            if (!replyText) { showToast("先写点回复内容。"); return; }
            if (replyText.length > 2000) { showToast("回复最多 2000 字。"); return; }
          }
          var submitFeedbackAction = function () {
            b.disabled = true;
            var payload = { id: Number(fid), action: action };
            if (action === "reply") payload.reply = replyText;
            api("/api/admin/feedback", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            }).then(function () {
              showToast(action === "delete" ? "已删除这条意见。" : action === "reply" ? "已回复，玩家能在意见箱看到。" : "已标为已读。");
              renderAdmin();
            }).catch(function (err) {
              showToast(err.message || "操作失败。", 4600);
              b.disabled = false;
            });
          };
          if (action === "delete") {
            confirmDialog("确定删除这条意见？").then(function (ok) { if (ok) submitFeedbackAction(); });
            return;
          }
          submitFeedbackAction();
        });
      });
      var adminRechargeTimeInput = $("#admin-recharge-time");
      var adminRechargePreview = $("#admin-recharge-preview");
      if (adminRechargeTimeInput && adminRechargePreview) {
        adminRechargeTimeInput.addEventListener("input", function () {
          adminRechargePreview.textContent = rechargeNoticeFor(adminRechargeTimeInput.value);
        });
      }
      $("#admin-recharge-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var closed = !!$("#admin-recharge-closed").checked;
        var time = ($("#admin-recharge-time").value || "").trim();
        if (!time) { showToast("请填一个时间，例如 10:30。"); return; }
        if (time.length > 40) { showToast("时间最多 40 个字。"); return; }
        var btn = $("#admin-recharge-save");
        btn.disabled = true;
        api("/api/admin/recharge", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ closed: closed, reopen_time: time })
        }).then(function (d) {
          showToast(d.closed ? "充值系统已关闭。用户点生成订单会看到：" + d.notice : "充值系统已开启。", 5200);
          renderAdmin();
        }).catch(function (err) {
          showToast(err.message || "保存失败。", 4600);
          btn.disabled = false;
        });
      });
      $("#admin-code-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var yuan = parseFloat($("#admin-code-yuan").value);
        var count = parseInt($("#admin-code-count").value, 10);
        if (!isFinite(yuan) || yuan <= 0) { showToast("面额不对。"); return; }
        if (!isFinite(count) || count < 1 || count > 200) { showToast("数量要是 1–200。"); return; }
        var btn = $("#admin-code-make");
        btn.disabled = true;
        api("/api/admin/codes", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ yuan: yuan, count: count })
        }).then(function (d) {
          var codes = (d && d.codes) || [];
          showToast("生成了 " + codes.length + " 个兑换码。");
          if (navigator.clipboard && codes.length) {
            navigator.clipboard.writeText(codes.join("\n")).catch(function () {});
          }
          renderAdmin();
        }).catch(function (err) {
          showToast(err.message || "生成失败。", 4600);
          btn.disabled = false;
        });
      });
      var bindUserFill = function () {
        Array.prototype.forEach.call(document.querySelectorAll("[data-fill-user]"), function (b) {
          b.addEventListener("click", function () {
            var inp = $("#admin-balance-user");
            if (inp) { inp.value = b.getAttribute("data-fill-user") || ""; inp.focus(); }
          });
        });
      };
      bindUserFill();
      $("#admin-user-search-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var q = ($("#admin-user-search-q").value || "").trim();
        api("/api/admin/users" + (q ? "?q=" + encodeURIComponent(q) : "")).then(function (d) {
          var box = $("#admin-user-results");
          if (box) box.innerHTML = adminUsersHTML((d && d.items) || []);
          bindUserFill();
        }).catch(function (err) { showToast(err.message || "查找失败。"); });
      });
      var pendingGrantReq = "";
      $("#admin-balance-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var ident = ($("#admin-balance-user").value || "").trim();
        var yuan = ($("#admin-balance-yuan").value || "").trim();
        var note = ($("#admin-balance-note").value || "").trim();
        if (!ident) { showToast("填对方邮箱或数字 ID。"); return; }
        if (!/^\d+(\.\d{1,2})?$/.test(yuan) || !(parseFloat(yuan) > 0)) {
          showToast("金额要大于 0，最多两位小数。"); return;
        }
        var submitGrant = function () {
          var btn = $("#admin-balance-submit");
          btn.disabled = true;
          if (!pendingGrantReq) pendingGrantReq = "web-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
          api("/api/admin/balance", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ user: ident, yuan: yuan, note: note, request_id: pendingGrantReq })
          }).then(function (d) {
            pendingGrantReq = "";
            showToast((d && d.duplicate ? "这笔已经加过，未重复入账：" : "已加 ") +
              ((d && d.email) || ident) + " " + money((d && d.amount_cents) || 0) +
              "，当前余额 " + money((d && d.balance_cents) || 0) + "。", 5200);
            if (state.user && Number(state.user.id) === Number(d && d.user_id)) {
              state.user.balance_cents = d.balance_cents;
            }
            renderAdmin();
          }).catch(function (err) {
            showToast(err.message || "加余额失败。", 5000);
            btn.disabled = false;
          });
        };
        confirmDialog("给 " + ident + " 加 " + money(Math.round(parseFloat(yuan) * 100)) + " 余额？加完立刻到账。").then(function (ok) {
          if (ok) submitGrant();
        });
      });
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "审核页加载失败。");
    });
  }

  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
  }

  var INSTALL_CHIP_KEY = "ky_install_chip_dismissed_v1";

  function installChipDismissed() {
    try { return localStorage.getItem(INSTALL_CHIP_KEY) === "1"; }
    catch (e) { return false; }
  }

  function dismissInstallChip() {
    try { localStorage.setItem(INSTALL_CHIP_KEY, "1"); }
    catch (e) {}
    var chip = document.getElementById("install-chip");
    if (chip) chip.remove();
  }

  function showInstallChip() {
    if (isStandalone() || !state.installPrompt || installChipDismissed() ||
        document.getElementById("install-chip")) return;
    var p = parseHash(location.hash || "#/").path;
    if (["#/", "#/login", "#/login/register", "#/verify", "#/install"].indexOf(p) < 0) return;
    var box = document.createElement("div");
    box.id = "install-chip";
    box.className = "install-chip" + (p === "#/" ? " install-chip-with-nav" : "");
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "安装到桌面提示");
    var action = document.createElement("button");
    action.type = "button";
    action.className = "install-chip-action";
    action.textContent = "安装「跨领域」到桌面";
    action.addEventListener("click", function () {
      var ev = state.installPrompt;
      state.installPrompt = null;
      if (box.parentNode) box.remove();
      if (!ev) { location.hash = "#/install"; return; }
      try { ev.prompt(); } catch (e) {}
      if (ev.userChoice && ev.userChoice.then) {
        ev.userChoice.then(function (r) {
          if (r && r.outcome === "accepted") showToast("已经装到桌面了。");
        }).catch(function () {});
      }
    });
    var close = document.createElement("button");
    close.type = "button";
    close.className = "install-chip-close";
    close.setAttribute("aria-label", "关闭安装提示");
    close.title = "关闭安装提示";
    close.textContent = "×";
    close.addEventListener("click", dismissInstallChip);
    box.appendChild(action);
    box.appendChild(close);
    document.body.appendChild(box);
    setTimeout(function () { if (box.parentNode) box.remove(); }, 20000);
  }

  function renderInstall() {
    ++state.renderSeq;
    state.chat = null;
    var ua = navigator.userAgent || "";
    var ios = /iPhone|iPad|iPod/i.test(ua);
    var android = /Android/i.test(ua);
    var chrome = /Chrome\//.test(ua) && !/Edg|OPR|MiuiBrowser|HuaweiBrowser/i.test(ua);
    var stand = isStandalone();
    var main;
    if (stand) {
      main = '<p class="lede">已经装好了。下次从桌面的「跨领域」图标打开，就是现在这样没有地址栏。</p>';
    } else if (ios) {
      main = '<h2 class="install-h">iPhone / iPad · Safari</h2>' +
        '<ol class="install-steps">' +
          "<li>点 Safari 底部中间的「分享」按钮（方框带向上箭头）。</li>" +
          "<li>往下滑，点「添加到主屏幕」。</li>" +
          "<li>名称保持「跨领域」，点「添加」。</li>" +
          "<li>回桌面点「跨领域」图标打开，就没有地址栏了。</li>" +
        "</ol>" +
        '<p class="muted small">如果在微信里打开，先点右上角「在浏览器打开」，再用 Safari 操作。</p>';
    } else if (android) {
      main = (chrome
        ? '<h2 class="install-h">安卓 · Chrome</h2>' +
          '<ol class="install-steps">' +
            "<li>点右上角「⋮」菜单。</li>" +
            "<li>选「安装应用」或「添加到主屏幕」。</li>" +
            "<li>确认后，桌面会出现「跨领域」图标。</li>" +
          "</ol>"
        : '<h2 class="install-h">安卓（自带浏览器）</h2>' +
          "<p>自带浏览器通常只能建网页快捷方式，打开后仍有地址栏。想要全屏，请先在应用商店装 Chrome，再用 Chrome 打开 https://kliyu.cn。</p>" +
          '<p class="muted small">或者看下面：</p>' +
          '<ol class="install-steps">' +
            "<li>Chrome 打开 https://kliyu.cn。</li>" +
            "<li>右上角「⋮」→「安装应用」。</li>" +
          "</ol>");
    } else {
      main = '<h2 class="install-h">电脑 · Chrome / Edge</h2>' +
        '<ol class="install-steps">' +
          "<li>看地址栏右侧有没有「安装」小图标（屏幕加向下箭头），点它。</li>" +
          "<li>或右上角菜单 →「安装跨领域」。</li>" +
        "</ol>" +
        '<p class="muted small">Safari 17+：菜单栏「文件」→「添加到程序坞」。</p>';
    }
    var xiaomiHelp = android ? (
      '<details style="margin-top:16px">' +
        '<summary>红米 / 小米（HyperOS）装到桌面没图标？点这里。</summary>' +
        '<ol class="install-steps">' +
          "<li>设置 → 应用设置 → <strong>默认应用 → 桌面</strong> → 选「系统桌面」。</li>" +
          "<li>设置 → 应用管理 → Chrome → 权限管理 → 其他权限 → <strong>桌面快捷方式</strong> → 始终允许。</li>" +
          "<li>设置 → 应用设置 → 特殊权限 → <strong>安装未知应用</strong> → Chrome → 允许。</li>" +
          "<li>强行停止 Chrome 再打开，回到这页重新「安装应用 / 添加到主屏幕」。</li>" +
        "</ol>" +
        '<p class="muted small">小米自带浏览器只能建普通快捷方式；要全屏图标请用 Chrome。' +
          "装了没图标，多半是「桌面快捷方式」权限或默认桌面没设好。</p>" +
      "</details>"
    ) : "";
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card">' +
        '<p class="eyebrow">安装到桌面</p>' +
        "<h1>把它装到桌面上。</h1>" +
        '<p class="lede">装成一个应用：从桌面图标打开，独立窗口，没有地址栏。</p>' +
        main +
        xiaomiHelp +
        '<div class="wallet-actions">' +
          (stand ? "" : '<button type="button" class="btn btn-ink" id="install-one">一键安装</button>') +
          '<button type="button" class="btn btn-ghost" id="install-copy">复制网址</button>' +
        "</div>" +
        '<p class="muted small" style="margin-top:16px">网址：https://kliyu.cn</p>' +
        '<p class="auth-alt"><a href="#/">回跨领域</a></p>' +
      "</section></main></div>";
    var one = $("#install-one");
    if (one && state.installPrompt) {
      one.addEventListener("click", function () {
        var ev = state.installPrompt;
        state.installPrompt = null;
        one.disabled = true;
        try { ev.prompt(); } catch (e) {}
        ev.userChoice.then(function (r) {
          if (r && r.outcome === "accepted") showToast("已经装到桌面了。");
          else one.disabled = false;
        }).catch(function () { one.disabled = false; });
      });
    } else if (one) {
      one.addEventListener("click", function () {
        showToast("这个浏览器没有一键安装，按上面的步骤手动添加。");
      });
    }
    $("#install-copy").addEventListener("click", function () {
      var url = "https://kliyu.cn";
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(function () {
          showToast("已复制：" + url);
        }).catch(function () { showToast(url); });
      } else {
        showToast(url);
      }
    });
  }

  function renderPrivacy() {
    ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card privacy-card">' +
        '<p class="eyebrow">隐私说明</p>' +
        "<h1>你的对话，只属于你。</h1>" +
        '<p class="lede">角色、设定和聊天记录，默认只有你自己能看到。</p>' +
        "<h2>谁能看</h2>" +
        "<p>角色和聊天记录都按登录账号做归属校验：别人拿着链接也打不开。站长后台只有充值订单、兑换码审核和玩家主动提交的意见收集箱，没有查看玩家角色或对话的入口。意见箱的内容只有站长能看到，提交时会带上你的账号邮箱（填写的联系方式也会一并给站长）。</p>" +
        "<h2>我们怎么记</h2>" +
        "<p>服务器访问日志只记录请求路径和状态码，不写对话正文；计费只记录 token 用量和金额，不记录聊天内容。拥有服务器最高权限的人理论上能直接接触数据库文件，但这不是后台功能，只能在下面的例外情况下按最小必要范围调取。</p>" +
        "<h2>例外</h2>" +
        "<p>只有收到有权机关依法出具的正式协查要求，或发生严重危及玩家生命安全的重大事件、相关有权人员正式找到站长时，才会按法律要求和最小必要范围调取必要记录。</p>" +
        "<h2>你的控制</h2>" +
        "<p>你可以随时删除自己的角色和全部对话，也可以退出登录。邮箱用于登录、验证和找回密码。聊天内容会发送给所选的模型供应商来生成回复，对方的留存规则以其服务条款为准。</p>" +
        '<p class="auth-alt"><a href="#/">回跨领域</a></p>' +
      "</section></main></div>";
  }

  function renderSettings() {
    ++state.renderSeq;
    state.chat = null;
    var u = state.user || {};
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card settings-card">' +
        '<p class="eyebrow">账号设置</p>' +
        "<h1>你的样子，也由你。</h1>" +
        '<p class="lede">玩家头像全站共用一张；角色头像、气泡和背景在各自角色的「外观」里改。</p>' +
        '<section class="settings-block">' +
          "<h2>我的名字</h2>" +
          '<div class="settings-name-row">' +
            '<input type="text" id="settings-display-name" maxlength="24" placeholder="给自己起个名字" value="' + esc(u.display_name || "") + '" autocomplete="nickname">' +
            '<button type="button" class="btn btn-ink" id="settings-display-name-save">保存</button>' +
          "</div>" +
          '<p class="muted small">显示在动态、侧边栏；留空就用邮箱前缀。最多 24 字。</p>' +
        "</section>" +
        '<section class="settings-block">' +
          "<h2>我的头像</h2>" +
          '<div class="settings-avatar-row">' +
            avatarHTML("我", u.avatar, "settings-avatar") +
            '<div class="settings-actions">' +
              '<button type="button" class="btn btn-ghost" id="settings-avatar-btn">从相册选一张</button>' +
              (u.avatar ? '<button type="button" class="btn btn-ghost" id="settings-avatar-clear">恢复默认</button>' : "") +
            "</div>" +
          "</div>" +
          '<input type="file" id="settings-avatar-input" accept="image/*" hidden>' +
          '<p class="muted small">上传会裁成正方形。每个角色都会用这张玩家头像。</p>' +
        "</section>" +
        '<section class="settings-block">' +
          "<h2>聊天显示</h2>" +
          '<label class="toggle-line"><input type="checkbox" id="pref-hide-own"' +
            (u.hide_own_avatar ? " checked" : "") + "> <span>聊天里不显示己方头像</span></label>" +
          '<label class="toggle-line"><input type="checkbox" id="pref-hide-other"' +
            (u.hide_other_avatar ? " checked" : "") + "> <span>聊天里不显示对方头像</span></label>" +
          '<p class="muted small">账号全局生效。</p>' +
        "</section>" +
        '<section class="settings-block">' +
          "<h2>自动翻译</h2>" +
          '<label class="toggle-line"><input type="checkbox" id="pref-cancel-translation"' +
            (u.language_conversion_disabled ? " checked" : "") + "> <span>取消语言转换</span></label>" +
          '<p class="muted small">关闭时，模型遇到非中文句子会在原句后自动附上「（中文译文）」；' +
            "开启后只用原生语言回复，不加译文。只影响之后的新回复；翻译和回复一起生成，按 token 计入本轮花费。" +
          "</p>" +
        "</section>" +
        '<section class="settings-block">' +
          "<h2>夜间主题</h2>" +
          '<label class="toggle-line"><input type="checkbox" id="pref-dark-theme"' +
            (currentTheme() === "dark" ? " checked" : "") + "> <span>打开深色夜间主题</span></label>" +
          '<p class="muted small">只换夜间配色，日间主题不变；设置存在这台设备的浏览器里。</p>' +
        "</section>" +
        '<p class="auth-alt"><a href="#/privacy">隐私说明</a> · <a href="#/me">← 回我的</a></p>' +
      "</section></main></div>";
    var darkBox = $("#pref-dark-theme");
    if (darkBox) darkBox.addEventListener("change", function () {
      applyTheme(darkBox.checked ? "dark" : "light", true);
      showToast(darkBox.checked ? "已切到夜间主题。" : "已切回日间主题。");
    });
    var input = $("#settings-avatar-input");
    $("#settings-avatar-btn").addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      showToast("正在处理头像……", 1800);
      compressImageFile(f, 256, true, 0.85).then(function (dataUrl) {
        return api("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ avatar: dataUrl })
        });
      }).then(function (d) {
        state.user = d.user;
        renderSettings();
        showToast("头像换好了。");
      }).catch(function (err) { showToast((err && err.message) || "头像没换成。", 4600); });
    });
    var clearBtn = $("#settings-avatar-clear");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      api("/api/me/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: "" })
      }).then(function (d) {
        state.user = d.user;
        renderSettings();
        showToast("已恢复默认头像。");
      }).catch(function (err) { showToast(err.message || "没改成功。"); });
    });
    var nameSave = $("#settings-display-name-save");
    var nameInput = $("#settings-display-name");
    if (nameSave && nameInput) {
      nameSave.addEventListener("click", function () {
        nameSave.disabled = true;
        api("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ display_name: String(nameInput.value || "").trim() })
        }).then(function (d) {
          state.user = d.user;
          showToast(String(nameInput.value || "").trim() ? "名字改好了。" : "已恢复邮箱前缀。");
          renderSettings();
        }).catch(function (err) {
          nameSave.disabled = false;
          showToast((err && err.message) || "名字没改成。");
        });
      });
    }
    function bindToggle(id, key) {
      var cb = $(id);
      if (!cb) return;
      cb.addEventListener("change", function () {
        var payload = {};
        payload[key] = cb.checked;
        api("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }).then(function (d) {
          state.user = d.user;
          showToast(cb.checked ? "已隐藏。" : "已显示。");
        }).catch(function (err) {
          cb.checked = !cb.checked;
          showToast(err.message || "没改成功。");
        });
      });
    }
    bindToggle("#pref-hide-own", "hide_own_avatar");
    bindToggle("#pref-hide-other", "hide_other_avatar");
    var cancelTranslation = $("#pref-cancel-translation");
    if (cancelTranslation) cancelTranslation.addEventListener("change", function () {
      var disabled = cancelTranslation.checked;
      cancelTranslation.disabled = true;
      setLanguageConversionDisabled(disabled).then(function () {
        showToast(disabled ? "已开启取消语言转换：模型只输出原生语言。"
          : "已恢复自动翻译：非中文句子后附中文。", 4200);
      }).catch(function (err) {
        cancelTranslation.checked = !disabled;
        showToast((err && err.message) || "没改成，再试一次。", 4600);
      }).then(function () {
        cancelTranslation.disabled = false;
      });
    });
  }

  function appearancePageHTML(pid, persona) {
    var app = persona.appearance || {};
    var name = persona.name || "TA";
    var themeKey = chatThemeKey(persona);
    var th = CHAT_THEMES[themeKey] || CHAT_THEMES.sage;
    var savedTheme = app.theme || "";
    var autoOn = !savedTheme || savedTheme === "auto";
    var bgPreset = app.background_preset || "";
    var customBg = safeImageURL(app.background_image);
    var autoKey = autoThemeKey(persona);
    var themeChoices = '<button type="button" class="theme-choice' + (autoOn ? " is-current" : "") +
      '" data-theme-choice=""><span class="theme-swatch"><i style="background:linear-gradient(135deg,' +
      CHAT_THEMES[autoKey].meBg + "," + CHAT_THEMES[autoKey].meDeep +
      ')"></i><i style="background:' + CHAT_THEMES[autoKey].aiBg +
      '"></i></span><span>自动</span></button>';
    CHAT_THEME_ORDER.forEach(function (key) {
      var tt = CHAT_THEMES[key];
      themeChoices += '<button type="button" class="theme-choice' +
        (savedTheme === key ? " is-current" : "") + '" data-theme-choice="' + key +
        '"><span class="theme-swatch"><i style="background:linear-gradient(135deg,' + tt.meBg + ',' + tt.meDeep + ')"></i><i style="background:' +
        tt.aiBg + '"></i></span><span>' + tt.label + "</span></button>";
    });
    var bgNames = { "": "默认", mist: "晨雾", peach: "桃霞", sea: "海盐", starry: "星夜", meadow: "草地" };
    var bgChoices = "";
    ["", "mist", "peach", "sea", "starry", "meadow"].forEach(function (key) {
      var active = !customBg && bgPreset === key;
      bgChoices += '<button type="button" class="bg-choice' + (active ? " is-current" : "") +
        '" data-bg-choice="' + key + '"><span class="bg-thumb' + (key ? " bg-" + key : "") +
        '"></span><span>' + bgNames[key] + "</span></button>";
    });
    return '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card appearance-card">' +
        '<p class="eyebrow">外观 · ' + esc(name) + "</p>" +
        "<h1>让 TA 更像 TA。</h1>" +
        '<p class="lede">每个角色有自己的头像、气泡配色和聊天背景。</p>' +
        '<div class="appearance-preview" style="--bubble-me:' + th.meBg + ";--bubble-me-2:" + th.meDeep + ";--bubble-me-ink:" + th.meInk +
          ";--bubble-ai:" + th.aiBg + ";--bubble-ai-ink:" + th.aiInk + '">' +
          '<div class="preview-line preview-me"><span>今晚的月亮很好看。</span></div>' +
          '<div class="preview-line preview-ai">' +
            avatarHTML(name, app.avatar, "preview-avatar") +
            '<span>嗯，我看见了。</span>' +
          "</div>" +
        "</div>" +
        "<h2>角色头像</h2>" +
        '<div class="appearance-avatar-row">' +
          avatarHTML(name, app.avatar, "appearance-avatar") +
          '<div class="settings-actions">' +
            '<button type="button" class="btn btn-ghost" id="appearance-avatar-btn">从相册选一张</button>' +
            (app.avatar ? '<button type="button" class="btn btn-ghost" id="appearance-avatar-clear">用回默认</button>' : "") +
          "</div>" +
        "</div>" +
        '<input type="file" id="appearance-avatar-input" accept="image/*" hidden>' +
        '<h2>气泡配色</h2>' +
        '<div class="theme-grid">' + themeChoices + "</div>" +
        "<h2>聊天背景</h2>" +
        '<div class="bg-grid">' + bgChoices + "</div>" +
        '<div class="bg-upload-row">' +
          '<button type="button" class="btn btn-ghost" id="appearance-bg-btn">上传自己的背景</button>' +
          (customBg ? '<button type="button" class="btn btn-ghost" id="appearance-bg-clear">用回预设背景</button>' : "") +
          '<span class="muted small">' + (customBg ? "正在使用自定义背景" : "也可以选上面的预设") + "</span>" +
        "</div>" +
        '<input type="file" id="appearance-bg-input" accept="image/*" hidden>' +
        '<p class="appearance-note">改完马上生效。想隐藏头像，去 <a href="#/settings">头像与设置</a>。</p>' +
        '<div class="appearance-foot">' +
          '<button type="button" class="btn btn-ghost" id="appearance-reset">恢复这个角色的默认外观</button>' +
          '<a class="auth-alt" href="#/chat/' + pid + '">← 回对话</a>' +
        "</div>" +
      "</section></main></div>";
  }

  function patchAppearance(pid, payload, okMessage) {
    return api("/api/personas/" + pid + "/appearance", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (d) {
      showToast(okMessage || "外观已保存。");
      delete state.chatCache[String(pid)];
      if (location.hash === "#/appearance/" + pid) renderAppearancePage(pid, d.persona);
      return d;
    });
  }

  function renderAppearancePage(pid, persona) {
    app.innerHTML = appearancePageHTML(pid, persona);
    var avatarInput = $("#appearance-avatar-input");
    $("#appearance-avatar-btn").addEventListener("click", function () { avatarInput.click(); });
    avatarInput.addEventListener("change", function () {
      var f = avatarInput.files && avatarInput.files[0];
      avatarInput.value = "";
      if (!f) return;
      showToast("正在处理头像……", 1800);
      compressImageFile(f, 256, true, 0.85).then(function (dataUrl) {
        return patchAppearance(pid, { avatar: dataUrl }, "头像换好了。");
      }).catch(function (err) { showToast((err && err.message) || "头像没换成。", 4600); });
    });
    var avatarClear = $("#appearance-avatar-clear");
    if (avatarClear) avatarClear.addEventListener("click", function () {
      patchAppearance(pid, { avatar: "" }, "已用回默认头像。").catch(function (e) { showToast(e.message || "没改成功。"); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-theme-choice]"), function (btn) {
      btn.addEventListener("click", function () {
        patchAppearance(pid, { theme: btn.getAttribute("data-theme-choice") || "" }, "气泡配色换好了。")
          .catch(function (e) { showToast(e.message || "没改成功。"); });
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-bg-choice]"), function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-bg-choice") || "";
        patchAppearance(pid, { background_preset: key, background_image: "" }, "背景换好了。")
          .catch(function (e) { showToast(e.message || "没改成功。"); });
      });
    });
    var bgInput = $("#appearance-bg-input");
    $("#appearance-bg-btn").addEventListener("click", function () { bgInput.click(); });
    bgInput.addEventListener("change", function () {
      var f = bgInput.files && bgInput.files[0];
      bgInput.value = "";
      if (!f) return;
      showToast("正在处理背景……", 1800);
      compressImageFile(f, 1024, false, 0.75).then(function (dataUrl) {
        return patchAppearance(pid, { background_image: dataUrl, background_preset: "" }, "背景换好了。");
      }).catch(function (err) { showToast((err && err.message) || "背景没换成。", 4600); });
    });
    var bgClear = $("#appearance-bg-clear");
    if (bgClear) bgClear.addEventListener("click", function () {
      patchAppearance(pid, { background_image: "", background_preset: "" }, "已用回预设背景。")
        .catch(function (e) { showToast(e.message || "没改成功。"); });
    });
    $("#appearance-reset").addEventListener("click", function () {
      confirmDialog("把这个角色的头像、气泡和背景都恢复默认？").then(function (ok) {
        if (!ok) return;
        patchAppearance(pid, { avatar: "", theme: "", background_preset: "", background_image: "" }, "已恢复默认外观。")
          .catch(function (e) { showToast(e.message || "没改成功。"); });
      });
    });
  }

  function renderPersonaEdit(pid) {
    var seq = ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas/" + pid + "?light=1").then(function (data) {
      if (seq !== state.renderSeq) return;
      var p = data.persona;
      var c = p.card || {};
      var type = c.type === "story" ? "story" : "companion";
      var gender = c.gender === "female" ? "female" : (c.gender === "male" ? "male" : "");
      var personality = Array.isArray(c.personality) ? c.personality.join("\n") : String(c.personality || "");
      var hasAgencyFields = ["goal_now", "secret", "stake", "stress_tell", "attitude", "body"].some(function (k) { return !!c[k]; });
      var typeOption = function (value, title, desc) {
        return '<label class="type-option">' +
          '<input type="radio" name="edit-type" value="' + value + '"' + (type === value ? " checked" : "") + ">" +
          "<span><b>" + title + "</b><small>" + desc + "</small></span>" +
        "</label>";
      };
      var genderOption = function (value, icon, label) {
        return '<label class="gender-option" title="' + label + '">' +
          '<input type="radio" name="edit-gender" value="' + value + '" aria-label="' + label + '"' +
          (gender === value ? " checked" : "") + ">" +
          "<span>" + icon + "</span></label>";
      };
      app.innerHTML = '<div class="page new-page">' + topbarHTML() +
        '<main class="new-main">' +
          '<div class="review-head">' +
            '<p class="eyebrow">修改角色卡</p>' +
            '<h1 class="step-title">把 ' + esc(c.name || p.name) + ' 的设定改到对。</h1>' +
            '<p class="lede">保存后，之后的聊天会按新设定来；聊天记录、长期记忆和好感度都不会被清空。</p>' +
          '</div>' +
          '<form id="persona-edit-form" class="review-form" novalidate>' +
            '<div class="field-row">' +
              fieldHTML({ id: "e-name", label: "名字", value: c.name || p.name || "", required: true, placeholder: "TA 叫什么？" }) +
              fieldHTML({ id: "e-age", label: "年龄", value: c.age || "", required: true, inputmode: "numeric", placeholder: "例如 25", hint: "必须为 18 岁以上。这是硬门槛。" }) +
            "</div>" +
            fieldHTML({ id: "e-tagline", label: "一句话", value: c.tagline || "", placeholder: "用一句话介绍 TA" }) +
            '<div class="field">' +
              '<p class="field-label" id="edit-type-label">类型</p>' +
              '<p class="hint type-choice-note">是纯粹的陪伴还是极致的演绎。世上无后悔药，请慎重选择你与TA的路。</p>' +
              '<div class="type-options" role="radiogroup" aria-labelledby="edit-type-label">' +
                typeOption("companion", "陪伴型", typeDesc("companion")) +
                typeOption("story", "剧情型", typeDesc("story")) +
              "</div>" +
            "</div>" +
            '<div class="field">' +
              '<p class="field-label" id="edit-gender-label">性别</p>' +
              '<div class="gender-options" role="radiogroup" aria-labelledby="edit-gender-label">' +
                genderOption("male", "♂", "男性") +
                genderOption("female", "♀", "女性") +
              "</div>" +
            "</div>" +
            fieldHTML({ id: "e-relation", label: "与你的关系", value: c.relation || "", placeholder: "例如：住在同一条街的旧识" }) +
            fieldHTML({ id: "e-personality", label: "性格", value: personality, area: true, rows: 3, placeholder: "一行一条", hint: "一行一条，最多 8 条。" }) +
            fieldHTML({ id: "e-voice", label: "口吻", value: c.voice || "", area: true, rows: 2, placeholder: "语气、句子长短、称呼、不会说的话" }) +
            fieldHTML({ id: "e-background", label: "背景", value: c.background || "", area: true, rows: 4 }) +
            fieldHTML({ id: "e-scenario", label: "现在所在", value: c.scenario || "", area: true, rows: 2, placeholder: "这个场景里，你们现在在哪里？" }) +
            fieldHTML({ id: "e-greeting", label: "开场白", value: c.greeting || "", area: true, rows: 2, hint: "这里只改角色卡；已经发出去的第一句话不会被改写。" }) +
            fieldHTML({ id: "e-boundaries", label: "边界", value: c.boundaries || "", area: true, rows: 2, placeholder: "不希望 TA 主动提的事" }) +
            '<details class="source-details"' + (hasAgencyFields ? " open" : "") + ">" +
              "<summary>角色动力（可选 · 让 TA 更像一个活着的人）</summary>" +
              fieldHTML({ id: "e-goal-now", label: "此刻想办的事", value: c.goal_now || "", area: true, rows: 2, placeholder: "TA 现在正忙着什么？" }) +
              fieldHTML({ id: "e-secret", label: "不想被知道的事", value: c.secret || "", area: true, rows: 2, placeholder: "没说出口的话 / 秘密" }) +
              fieldHTML({ id: "e-stake", label: "在意、会失去的东西", value: c.stake || "" }) +
              fieldHTML({ id: "e-stress-tell", label: "有压力时的小动作", value: c.stress_tell || "", placeholder: "例如：拧紧袖口、把杯子转两圈" }) +
              fieldHTML({ id: "e-attitude", label: "对玩家的初始态度", value: c.attitude || "", placeholder: "戒备 / 试探 / 熟络 / 亲近……" }) +
              fieldHTML({ id: "e-body", label: "外观与身体限制", value: c.body || "", area: true, rows: 2, placeholder: "外貌、惯常衣着、身体的限制" }) +
            "</details>" +
            '<p class="hint">「说话的样子（示例对话）」沿用创建时的内容，不在这里修改；保存不会动它。</p>' +
            '<div class="form-actions">' +
              '<a class="btn btn-ghost" href="#/chat/' + pid + '">取消</a>' +
              '<button type="submit" class="btn btn-ink" id="persona-edit-save">保存角色卡</button>' +
            "</div>" +
          "</form>" +
        "</main>" +
      "</div>";

      $("#persona-edit-form").addEventListener("submit", function (ev) {
        ev.preventDefault();
        var name = $("#e-name").value.trim();
        if (!name) { showToast("先给角色起个名字。"); $("#e-name").focus(); return; }
        var age = $("#e-age").value.trim();
        if (!ageIsAdult(age)) { showToast("角色年龄必须是 18 岁或以上。"); $("#e-age").focus(); return; }
        var t = document.querySelector('input[name="edit-type"]:checked');
        var g = document.querySelector('input[name="edit-gender"]:checked');
        if (!g) { showToast("选一下性别图标。"); return; }
        var newCard = {
          name: name,
          tagline: $("#e-tagline").value.trim(),
          type: t ? t.value : "companion",
          gender: g.value,
          age: age,
          relation: $("#e-relation").value.trim(),
          personality: $("#e-personality").value.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8),
          voice: $("#e-voice").value.trim(),
          background: $("#e-background").value.trim(),
          scenario: $("#e-scenario").value.trim(),
          greeting: $("#e-greeting").value.trim(),
          boundaries: $("#e-boundaries").value.trim(),
          goal_now: $("#e-goal-now").value.trim(),
          secret: $("#e-secret").value.trim(),
          stake: $("#e-stake").value.trim(),
          stress_tell: $("#e-stress-tell").value.trim(),
          attitude: $("#e-attitude").value.trim(),
          body: $("#e-body").value.trim()
        };
        var btn = $("#persona-edit-save");
        btn.disabled = true;
        btn.textContent = "正在保存…";
        api("/api/personas/" + pid, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ card: newCard })
        }).then(function (res) {
          invalidateChatCache(pid);
          state.chat = null;
          showToast("角色卡已更新。");
          location.hash = "#/chat/" + pid;
        }).catch(function (err) {
          showToast(err.message || "保存失败，再试一次。");
          btn.disabled = false;
          btn.textContent = "保存角色卡";
        });
      });
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "角色卡加载失败。");
    });
  }

  function renderAppearance(pid) {
    var seq = ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas/" + pid + "?light=1").then(function (data) {
      if (seq !== state.renderSeq) return;
      renderAppearancePage(pid, data.persona);
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "外观加载失败。");
    });
  }

  function parseHash(raw) {
    var hash = raw || "#/";
    var query = {};
    var i = hash.indexOf("?");
    if (i >= 0) {
      hash.slice(i + 1).split("&").forEach(function (pair) {
        if (!pair) return;
        var pos = pair.indexOf("=");
        var key = pos >= 0 ? pair.slice(0, pos) : pair;
        var value = pos >= 0 ? pair.slice(pos + 1) : "";
        try {
          query[decodeURIComponent(key.replace(/\+/g, " "))] = decodeURIComponent(value.replace(/\+/g, " "));
        } catch (e) {}
      });
      hash = hash.slice(0, i);
    }
    return { path: hash, query: query };
  }

  function renderVerify(token) {
    ++state.renderSeq;
    state.chat = null;
    if (state.user && state.user.verified) { location.replace("#/"); return; }
    if (token) {
      // 旧邮件里的 #/verify?token= 链接仍兼容（新邮件已改发 6 位验证码）。
      app.innerHTML = '<div class="loading">正在验证邮箱……</div>';
      api("/api/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token })
      }).then(function (data) {
        state.user = data.user;
        if (data.signup_bonus) state.signupBonus = data.signup_bonus;
        var bits = [];
        if (data.bonus_cents) bits.push(money(data.bonus_cents) + " 余额");
        if (data.seeded) bits.push(data.seeded + " 个示例角色");
        showToast(bits.length ? "邮箱验证成功，已到账：" + bits.join(" + ") + "。" : "邮箱验证成功。", 5200);
        location.replace("#/");
      }).catch(function (err) {
        app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
          '<main class="auth-main"><section class="auth-card">' +
            '<p class="eyebrow">邮箱验证</p>' +
            "<h1>这个链接没能用上。</h1>" +
            '<p class="lede">' + esc(err.message || "链接无效或已使用。") + "</p>" +
            '<p class="auth-alt"><a href="#/login">去登录</a></p>' +
          "</section></main></div>";
      });
      return;
    }
    if (!state.user) { location.replace("#/login"); return; }
    var mailNote = state.verifyMailSent === false
      ? '<p class="auth-warn">刚才的验证码邮件没发出去。可以点下面重新发送。</p>'
      : (state.verifyMailSent === true ? '<p class="muted small">验证码已发到邮箱，去收件箱看看，也看一下垃圾箱。</p>' : "");
    state.verifyMailSent = null;
    var pageSeq = state.renderSeq;
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card">' +
        '<p class="eyebrow">还差一步</p>' +
        "<h1>填一下邮箱验证码。</h1>" +
        '<p class="lede">验证码已发到 <strong>' + esc(state.user.email) + "</strong>，10 分钟内有效。" +
          signupBonusCopy("verify") + "</p>" +
        '<form id="verify-code-form" class="auth-form" novalidate>' +
          '<div class="field"><label for="verify-code">6 位邮箱验证码</label>' +
            '<input id="verify-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="例如 123456"></div>' +
          '<button type="submit" class="btn btn-ink auth-submit" id="verify-code-submit">验证邮箱</button>' +
        "</form>" +
        mailNote +
        '<p class="muted small">验证码在邮件正文里，直接回复邮件不会完成验证；没有收到就看下垃圾箱，或点下面重发。</p>' +
        '<button type="button" class="btn btn-ghost auth-submit" id="verify-resend" style="margin-top:10px">重新发送验证码</button>' +
        '<button type="button" class="btn btn-ghost auth-submit" id="verify-logout" style="margin-top:10px">退出登录</button>' +
        '<p class="auth-alt"><a href="#/login">用另一个账号登录</a></p>' +
      "</section></main></div>";
    var codeInput = $("#verify-code");
    if (codeInput) {
      codeInput.focus();
      codeInput.addEventListener("input", function () {
        this.value = String(this.value || "").replace(/\D/g, "").slice(0, 6);
      });
    }
    $("#verify-code-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var code = String($("#verify-code").value || "").trim();
      if (!/^\d{6}$/.test(code)) { showToast("请输入 6 位数字验证码。", 3600); return; }
      var btn = $("#verify-code-submit");
      btn.disabled = true;
      btn.textContent = "正在验证…";
      api("/api/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: state.user.email, code: code })
      }).then(function (data) {
        state.user = data.user;
        if (data.signup_bonus) state.signupBonus = data.signup_bonus;
        var bits = [];
        if (data.bonus_cents) bits.push(money(data.bonus_cents) + " 余额");
        if (data.seeded) bits.push(data.seeded + " 个示例角色");
        showToast(bits.length ? "邮箱验证成功，已到账：" + bits.join(" + ") + "。" : "邮箱验证成功。", 5200);
        location.replace("#/");
      }).catch(function (err) {
        btn.disabled = false;
        btn.textContent = "验证邮箱";
        showToast(err.message || "验证失败，再试一次。", 4500);
        var inp = $("#verify-code");
        if (inp) inp.focus();
      });
    });
    $("#verify-resend").addEventListener("click", function () {
      var btn = this;
      btn.disabled = true;
      api("/api/resend-verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: state.user.email })
      }).then(function (d) {
        btn.disabled = false;
        showToast(d.mail_sent ? "验证码已重发。" : "邮件没发出去，稍后再试。", 4200);
      }).catch(function (err) {
        btn.disabled = false;
        showToast(err.message || "发送失败。", 4200);
      });
    });
    var checkVerified = function () {
      return api("/api/me").then(function (d) {
        if (pageSeq !== state.renderSeq) return true;
        if (d && d.user && d.user.verified) {
          state.user = d.user;
          showToast("邮箱验证成功了，欢迎回来。", 4200);
          location.replace("#/");
          return true;
        }
        return false;
      }).catch(function () { return false; });
    };
    setInterval(function () {
      if (pageSeq !== state.renderSeq) return;
      checkVerified();
    }, 2500);
    $("#verify-logout").addEventListener("click", function () {
      api("/api/logout", { method: "POST" }).then(function (d) {
        state.user = null;
        if (d && d.signup_bonus) state.signupBonus = d.signup_bonus;
        resetChatCache();
        location.hash = "#/login";
      }).catch(function () {});
    });
  }

  function renderForgot() {
    ++state.renderSeq;
    state.chat = null;
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card">' +
        '<p class="eyebrow">找回密码</p>' +
        "<h1>把密码找回来。</h1>" +
        '<p class="lede">填注册时的邮箱，我们会发一封 30 分钟内有效的重置链接。</p>' +
        '<form id="forgot-form" class="auth-form" novalidate>' +
          '<div class="field"><label for="forgot-email">邮箱</label>' +
            '<input id="forgot-email" type="email" autocomplete="email" placeholder="name@example.com" maxlength="200"></div>' +
          '<button type="submit" class="btn btn-ink auth-submit" id="forgot-submit">发送重置邮件</button>' +
        "</form>" +
        '<p class="auth-alt" id="forgot-msg"></p>' +
        '<p class="auth-alt"><a href="#/login">← 回登录</a></p>' +
      "</section></main></div>";
    $("#forgot-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var email = $("#forgot-email").value.trim();
      if (!email) { showToast("请填邮箱。"); return; }
      var btn = $("#forgot-submit");
      btn.disabled = true;
      api("/api/forgot", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email })
      }).then(function () {
        btn.disabled = false;
        $("#forgot-msg").textContent = "如果这个邮箱注册过，重置邮件几分钟内会到。记得看垃圾箱。";
        showToast("重置邮件已请求。");
      }).catch(function (err) {
        btn.disabled = false;
        showToast(err.message || "请求失败。", 4200);
      });
    });
  }

  function renderReset(token) {
    ++state.renderSeq;
    state.chat = null;
    if (!token) {
      app.innerHTML = errorPageHTML("重置链接不完整，请回登录页重新申请。");
      return;
    }
    app.innerHTML = '<div class="page auth-page">' + topbarHTML() +
      '<main class="auth-main"><section class="auth-card">' +
        '<p class="eyebrow">重置密码</p>' +
        "<h1>设一个新密码。</h1>" +
        '<p class="lede">至少 8 位。成功后会用这个账号直接登录。</p>' +
        '<form id="reset-form" class="auth-form" novalidate>' +
          '<div class="field"><label for="reset-password">新密码</label>' +
            '<input id="reset-password" type="password" autocomplete="new-password" maxlength="200"></div>' +
          '<div class="field"><label for="reset-password2">再输一次新密码</label>' +
            '<input id="reset-password2" type="password" autocomplete="new-password" maxlength="200"></div>' +
          '<button type="submit" class="btn btn-ink auth-submit" id="reset-submit">改好，进入</button>' +
        "</form>" +
        '<p class="auth-alt"><a href="#/login">← 回登录</a></p>' +
      "</section></main></div>";
    $("#reset-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var pw = $("#reset-password").value;
      if (pw.length < 8) { showToast("密码至少 8 位。"); return; }
      if (pw !== $("#reset-password2").value) { showToast("两次密码不一样。"); return; }
      var btn = $("#reset-submit");
      btn.disabled = true;
      api("/api/reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token, password: pw })
      }).then(function (data) {
        state.user = data.user;
        resetChatCache();
        showToast("密码改好了。");
        location.hash = data.user.verified ? "#/" : "#/verify";
      }).catch(function (err) {
        btn.disabled = false;
        showToast(err.message || "重置失败，再申请一次。", 5000);
      });
    });
  }

  function rememberSessionHint() {
    // index.html 的预取脚本据此决定要不要提前拉登录后的接口（避免未登录时一串 401）。
    try {
      if (state.user) localStorage.setItem("ky_has_session", "1");
      else localStorage.removeItem("ky_has_session");
    } catch (e) {}
  }

  function renderWorlds(mode, wid, query) {
    var seq = ++state.renderSeq;
    state.chat = null;
    state.rosterTab = "multi";
    // 脚本是顺序加载的：app.js 一执行完 boot() 就 route()，这时后面的 world.js
    // 可能还没到（深链 #/world/<id> 刷新时实测会误报「模块还没加载完成」）。
    // 等一等再挂载（最多 ~6 秒），不要第一次就报错。
    var tries = 0;
    (function attempt() {
      if (seq !== state.renderSeq) return;
      if (window.KYWorld && typeof window.KYWorld.mount === "function") {
        window.KYWorld.mount(app, mode, wid, seq, query || {});
        return;
      }
      if (++tries >= 120) {
        app.innerHTML = errorPageHTML("多人世界模块还没加载完成，请刷新页面再试。");
        return;
      }
      setTimeout(attempt, 50);
    })();
  }

  function renderPhone(pid) {
    var seq = ++state.renderSeq;
    state.chat = null;
    var tries = 0;
    (function attempt() {
      if (seq !== state.renderSeq) return;
      if (window.KYPhone && typeof window.KYPhone.mount === "function") {
        window.KYPhone.mount(app, pid, seq);
        return;
      }
      if (++tries >= 120) {
        app.innerHTML = errorPageHTML("手机模块还没加载完成，请刷新页面再试。");
        return;
      }
      setTimeout(attempt, 50);
    })();
  }

  function route() {
    rememberSessionHint();
    var parsed = parseHash(location.hash || "#/");
    var hash = parsed.path;
    var inChat = /^#\/chat\/\d+$/.test(hash);
    if (window.KYQQMobile) {
      window.KYQQMobile.closeOverlays();
      var onMob = window.KYQQMobile.isMobile();
      if (!onMob) {
        window.KYQQMobile.setShellClasses(false, false);
        var oldCs = document.getElementById("qqm-cs-overlay");
        if (oldCs) oldCs.remove();
      } else {
        var oldCs2 = document.getElementById("qqm-cs-overlay");
        if (oldCs2) oldCs2.remove();
      }
    }
    // 离开聊天页时别让后台预热继续占着跨境连接；从列表点进聊天则保留（可能正好用的就是它）。
    if (!inChat) cancelChatWarm();
    rememberActiveChat();
    closeMessagePopover();
    closeChatMenu();
    var shellMode = inChat || hash === "#/" || hash === "#";
    document.documentElement.classList.toggle("chat-mode", inChat);
    document.body.classList.toggle("chat-mode", inChat);
    document.documentElement.classList.toggle("sq-shell-mode", shellMode);
    document.body.classList.toggle("sq-shell-mode", shellMode);
    if (inChat) window.scrollTo(0, 0);
    if (state.installPrompt) showInstallChip();
    if (hash === "#/verify") { renderVerify(parsed.query.token || ""); return; }
    if (hash === "#/reset") { renderReset(parsed.query.token || ""); return; }
    if (hash === "#/forgot") { renderForgot(); return; }
    if (hash === "#/install") { renderInstall(); return; }
    if (hash === "#/privacy") { renderPrivacy(); return; }
    if (hash === "#/login" || hash === "#/login/register") {
      if (state.user) {
        if (!state.user.verified) { location.replace("#/verify"); return; }
        location.replace("#/");
        return;
      }
      renderLogin(hash === "#/login/register" ? "register" : "login");
      return;
    }
    if (!state.user) { location.replace("#/login"); return; }
    if (!state.user.verified) { location.replace("#/verify"); return; }
    if (window.KYQQMobile && window.KYQQMobile.isMobile()) {
      var loadMobDataThen = function (fn) {
        var mseq = ++state.renderSeq;
        state.chat = null;
        var go = function () {
          if (mseq !== state.renderSeq) return;
          window.KYQQMobile.ensureUserData(function () {
            if (mseq !== state.renderSeq) return;
            fn();
          });
        };
        if (state.personasLoaded && state.worldsLoaded) { go(); return; }
        Promise.all([
          state.personasLoaded ? Promise.resolve(null) : api("/api/personas").catch(function () { return null; }),
          state.worldsLoaded ? Promise.resolve(null) : api("/api/worlds").catch(function () { return null; })
        ]).then(function (rs) {
          if (rs[0] && Array.isArray(rs[0].items)) { state.personas = rs[0].items; state.personasLoaded = true; }
          if (rs[1] && Array.isArray(rs[1].items)) { state.worlds = rs[1].items; state.worldsLoaded = true; }
          go();
        });
      };
      if (hash === "#/contacts") { loadMobDataThen(function () { window.KYQQMobile.renderContacts(app); }); return; }
      if (hash === "#/feed") { loadMobDataThen(function () { window.KYQQMobile.renderFeed(app); }); return; }
      if (hash === "#/my-moments") { loadMobDataThen(function () { window.KYQQMobile.renderMyMoments(app); }); return; }
      if (hash === "#/favorites") { loadMobDataThen(function () { window.KYQQMobile.renderFavorites(app); }); return; }
      var prf = hash.match(/^#\/profile\/(\d+)$/);
      if (prf) { loadMobDataThen(function () { window.KYQQMobile.renderProfile(app, Number(prf[1])); }); return; }
      var mmv = hash.match(/^#\/moments\/(\d+)$/);
      if (mmv) { loadMobDataThen(function () { window.KYQQMobile.renderPersonaMoments(app, Number(mmv[1])); }); return; }
    } else if (window.KYQQMobile) {
      window.KYQQMobile.setShellClasses(false, false);
    }
    if (window.KYQQMobile && window.KYQQMobile.isMobile() && !inChat && !/^#\/world\/\d+$/.test(hash)) {
      window.KYQQMobile.setShellClasses(false, false);
    }
    if (hash === "#/" || hash === "#") { renderHome(); return; }
    if (hash === "#/new") { renderNew(); return; }
    if (hash === "#/recharge") { renderRecharge(); return; }
    if (hash === "#/me") { renderMe(); return; }
    if (hash === "#/feedback") { renderFeedback(); return; }
    if (hash === "#/settings") { renderSettings(); return; }
    if (hash === "#/admin") { renderAdmin(); return; }
    if (hash === "#/worlds") { renderWorlds("hub", 0, parsed.query); return; }
    if (hash === "#/worlds/new") { renderWorlds("new", 0, parsed.query); return; }
    if (hash === "#/worlds/template") { renderWorlds("template", 0, parsed.query); return; }
    var wm = hash.match(/^#\/world\/(\d+)$/);
    if (wm) { renderWorlds("world", Number(wm[1]), parsed.query); return; }
    var ap = hash.match(/^#\/appearance\/(\d+)$/);
    if (ap) { renderAppearance(Number(ap[1])); return; }
    var pe = hash.match(/^#\/persona\/(\d+)\/edit$/);
    if (pe) { renderPersonaEdit(Number(pe[1])); return; }
    var ph = hash.match(/^#\/phone\/(\d+)$/);
    if (ph) { renderPhone(Number(ph[1])); return; }
    var m = hash.match(/^#\/chat\/(\d+)$/);
    if (m) {
      var chatPid = Number(m[1]);
      if (parsed.query.from === "push" && window.KliyuProactive) {
        window.KliyuProactive.notifyOpenedFromPush(chatPid);
        delete state.chatCache[String(chatPid)];
      }
      renderChat(chatPid);
      if (parsed.query.from_phone === "1") {
        // 从手机弹窗带回：聊天页可能还在异步拉取，等输入框真正出现再聚焦（最多约 4 秒）。
        var focusSeq = state.renderSeq;
        var focusTries = 0;
        var tryFocus = function () {
          if (focusSeq !== state.renderSeq) return;
          var inp = document.getElementById("chat-input");
          if (inp && document.querySelector("#chat-thread .msg")) { inp.focus(); return; }
          if (++focusTries < 25) setTimeout(tryFocus, 160);
          else if (inp) inp.focus();
        };
        setTimeout(tryFocus, 160);
      }
      return;
    }
    var mm = hash.match(/^#\/memory\/(\d+)$/);
    if (mm) { renderMemory(Number(mm[1])); return; }
    location.replace("#/");
  }

  function initTopNotice() {
    var el = document.getElementById("top-notice");
    if (!el) return;
    // 0.12.130：置顶公告每次打开 / 刷新都要出现一次；玩家点 × 只在这一次页面生命周期里收起，
    // 不再写 localStorage（所以下一次刷新它还会出来）——这是站内硬性年龄提示。
    var textEl = el.querySelector(".top-notice-text");
    if (textEl) textEl.textContent = TOP_NOTICE_TEXT;
    el.hidden = false;
    document.body.classList.add("has-top-notice");
    var measure = function () {
      document.body.style.setProperty("--top-notice-h", el.offsetHeight + "px");
    };
    measure();
    window.addEventListener("resize", measure);
    if (window.ResizeObserver) new ResizeObserver(measure).observe(el);
    var close = document.getElementById("top-notice-close");
    if (close) close.addEventListener("click", function () {
      el.hidden = true;
      document.body.classList.remove("has-top-notice");
      document.body.style.removeProperty("--top-notice-h");
    });
  }

  function boot() {
    if (booted) return;
    booted = true;
    var savedTheme = "light";
    try { savedTheme = localStorage.getItem(THEME_KEY) || "light"; } catch (e) {}
    applyTheme(savedTheme, false);
    wireThemeToggle();
    initTopNotice();
    wireActivityNoticeRead();
    gate.hidden = true;
    var contactDialog = document.getElementById("wecom-dialog");
    if (contactDialog) {
      document.addEventListener("click", function (ev) {
        var trigger = ev.target.closest ? ev.target.closest("[data-contact-open]") : null;
        if (!trigger) return;
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        if (typeof contactDialog.showModal === "function") {
          ev.preventDefault();
          if (!contactDialog.open) contactDialog.showModal();
        }
      });
      contactDialog.addEventListener("click", function (ev) {
        if (ev.target === contactDialog) contactDialog.close();
      });
      var wecomClose = document.getElementById("wecom-close");
      if (wecomClose) wecomClose.addEventListener("click", function () { contactDialog.close(); });
      var qqCopy = document.getElementById("qqgroup-copy");
      if (qqCopy) qqCopy.addEventListener("click", function () {
        var num = "467086608";
        var fallback = function () {
          var ta = document.createElement("textarea");
          ta.value = num;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          var ok = false;
          try { ok = document.execCommand("copy"); } catch (e) {}
          ta.remove();
          showToast(ok ? "群号已复制：" + num : "群号是 " + num + "，请手动复制。", 4000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(num).then(function () {
            showToast("群号已复制：" + num);
          }, fallback);
        } else {
          fallback();
        }
      });
    }

    var updateDialog = document.getElementById("update-dialog");
    var updateCheckedAt = 0;
    var updateRequestSeq = 0;
    var UPDATE_DISMISS_KEY = "ky_update_dismissed_build";
    function updateWasDismissed(build) {
      try { return !!build && localStorage.getItem(UPDATE_DISMISS_KEY) === build; }
      catch (e) { return false; }
    }
    function rememberUpdateDismissed(build) {
      try { if (build) localStorage.setItem(UPDATE_DISMISS_KEY, build); }
      catch (e) {}
    }
    function checkForUpdate(force) {
      if (!updateDialog || !loadedAppVersion) return;
      var now = Date.now();
      if (!force && now - updateCheckedAt < 30000) return;
      updateCheckedAt = now;
      var seq = ++updateRequestSeq;
      fetch("/api/health", { cache: "no-store", credentials: "same-origin" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || seq !== updateRequestSeq) return;
          // 只比较前端资产版本：BUILD 会因只改后端而变，不能拿它逼用户刷新。
          // 旧服务没有 frontend_version 时退回原来的 build 比较。
          var latest = String(d.frontend_version || "");
          if (!latest) latest = String(d.build || "").split("-")[0];
          if (!latest || latest === loadedAppVersion) return;
          if (updateWasDismissed(latest)) return;
          if (updateDialog.open || document.querySelector("dialog[open]")) return;
          updateDialog.dataset.build = latest;
          updateDialog.showModal();
        })
        .catch(function () {});
    }
    function clearShellCacheThenReload() {
      // SW 的导航是缓存优先：直接 reload 可能先拿到旧 index.html。先清掉
      // 「应用壳」缓存条目，下一次导航就会网络优先取新 HTML（新 ?v=）。
      var done = false;
      function go() {
        if (done) return;
        done = true;
        window.location.reload();
      }
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
          navigator.serviceWorker.getRegistration().then(function (reg) {
            if (reg) reg.update().catch(function () {});
          }).catch(function () {});
        }
      } catch (e) {}
      if (!window.caches) { go(); return; }
      var timer = setTimeout(go, 1500);
      try {
        caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (key) {
            return caches.open(key).then(function (cache) {
              return Promise.all([cache.delete("/index.html"), cache.delete("/")]);
            }).catch(function () {});
          }));
        }).catch(function () {}).then(function () {
          clearTimeout(timer);
          go();
        });
      } catch (e) {
        clearTimeout(timer);
        go();
      }
    }
    if (updateDialog) {
      updateDialog.addEventListener("click", function (ev) {
        if (ev.target === updateDialog) updateDialog.close();
      });
      updateDialog.addEventListener("close", function () {
        rememberUpdateDismissed(updateDialog.dataset.build || "");
      });
      function dismissUpdateDialog() {
        // 先同步记下，再关。别等异步的 close 事件——60s 定时 / 切回页面的
        // 可见性检查如果恰好在这个间隙里跑，会以为还没关过，把弹窗又打开。
        rememberUpdateDismissed(updateDialog.dataset.build || "");
        updateDialog.close();
      }
      var updateClose = document.getElementById("update-close");
      if (updateClose) updateClose.addEventListener("click", dismissUpdateDialog);
      var updateLater = document.getElementById("update-later");
      if (updateLater) updateLater.addEventListener("click", dismissUpdateDialog);
      var updateReload = document.getElementById("update-reload");
      if (updateReload) updateReload.addEventListener("click", clearShellCacheThenReload);
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) checkForUpdate(false);
      });
      setInterval(function () {
        if (!document.hidden) checkForUpdate(false);
      }, 60000);
    }
    var confirmDialogEl = document.getElementById("confirm-dialog");
    if (confirmDialogEl) {
      var confirmOk = document.getElementById("confirm-ok");
      if (confirmOk) confirmOk.addEventListener("click", function () { finishConfirmDialog(true); });
      var confirmCancel = document.getElementById("confirm-cancel");
      if (confirmCancel) confirmCancel.addEventListener("click", function () { finishConfirmDialog(false); });
      confirmDialogEl.addEventListener("click", function (ev) {
        if (ev.target === confirmDialogEl) finishConfirmDialog(false);
      });
      confirmDialogEl.addEventListener("cancel", function (ev) {
        ev.preventDefault();
        finishConfirmDialog(false);
      });
      confirmDialogEl.addEventListener("close", function () {
        if (confirmDialogResolve) {
          var resolve = confirmDialogResolve;
          confirmDialogResolve = null;
          resolve(false);
        }
      });
    }
    window.addEventListener("hashchange", route);
    window.KYPhoneHost = {
      api: api,
      esc: esc,
      money: money,
      showToast: showToast,
      invalidateChatCache: invalidateChatCache,
      getState: function () { return state; }
    };
    window.KYWorldHost = {
      api: api,
      esc: esc,
      money: money,
      showToast: showToast,
      modelDisplayName: modelDisplayName,
      invalidateChatCache: invalidateChatCache,
      getState: function () { return state; },
      syncWorlds: function (items) { state.worlds = items || []; state.worldsLoaded = true; },
      syncPersonas: function (items) { if (Array.isArray(items)) { state.personas = items; state.personasLoaded = true; } },
      syncBalance: function (cents) { if (state.user && typeof cents === "number") state.user.balance_cents = cents; }
    };
    window.KYQQHost = {
      api: api,
      esc: esc,
      compressImageFile: compressImageFile,
      money: money,
      showToast: showToast,
      topNoticeText: TOP_NOTICE_TEXT,
      updateNoticeText: UPDATE_NOTICE_TEXT,
      getUser: function () { return state.user; },
      setUser: function (u) { if (u && typeof u === "object") state.user = u; },
      getPersonas: function () { return state.personas || []; },
      getWorlds: function () { return state.worlds || []; },
      loadModels: loadModels,
      modelDisplayName: modelDisplayName,
      applyTheme: applyTheme,
      anyAnnouncementUnread: anyAnnouncementUnread,
      markAllAnnouncementsRead: markAllAnnouncementsRead,
      readChatCount: readChatCount,
      openImageDialog: openImageDialog,
      openModelDialog: openModelDialog,
      openCardDialog: openCardDialog,
      toggleTranslate: toggleLanguageConversion,
      languageConversionDisabled: languageConversionDisabled,
      regenerateMessage: regenerateMessage,
      messageDisplayText: messageDisplayText,
      startSelection: startSelection,
      deleteMessages: deleteMessages,
      confirmAndDeleteMessage: function (id) {
        confirmDialog("删除这条消息？删掉的内容也会从长期记忆里清掉重建。").then(function (ok) {
          if (ok) deleteMessages([id]);
        });
      },
      logout: function () {
        api("/api/logout", { method: "POST" }).then(function (d) {
          state.user = null;
          if (d && d.signup_bonus) state.signupBonus = d.signup_bonus;
          resetChatCache();
          showToast("已退出登录。");
          location.hash = "#/login";
        }).catch(function (err) { showToast(err.message || "退出失败。"); });
      }
    };
    if (window.matchMedia) {
      var mqMob = window.matchMedia("(max-width: 760px)");
      var onMqChange = function () { if (state.user && state.user.verified) route(); };
      if (mqMob.addEventListener) mqMob.addEventListener("change", onMqChange);
      else if (mqMob.addListener) mqMob.addListener(onMqChange);
    }
    setInterval(refreshRosterQuietly, 15000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshRosterQuietly();
    });
    document.addEventListener("keydown", function (ev) {
      if (!(ev.metaKey || ev.ctrlKey) || String(ev.key || "").toLowerCase() !== "k") return;
      var search = document.getElementById("roster-search");
      if (!search) return;
      ev.preventDefault();
      search.focus();
      if (search.select) search.select();
    });
    api("/api/me").then(function (d) {
      state.user = (d && d.user) || null;
      state.signupBonus = (d && d.signup_bonus) || state.signupBonus || null;
    }).catch(function () {
      state.user = null;
    }).then(function () {
      route();
      loadModels().catch(function () {});
      setTimeout(function () { checkForUpdate(true); }, 800);
    });
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    state.installPrompt = event;
    showInstallChip();
  });
  window.addEventListener("appinstalled", function () {
    state.installPrompt = null;
    var chip = document.getElementById("install-chip");
    if (chip) chip.remove();
    showToast("跨领域已装到桌面。");
  });

  if (sessionStorage.getItem(AGE_KEY) === "1") {
    boot();
  } else {
    gate.hidden = false;
    $("#gate-yes").addEventListener("click", function () {
      sessionStorage.setItem(AGE_KEY, "1");
      boot();
    });
    $("#gate-no").addEventListener("click", function () {
      $("#gate-actions").hidden = true;
      $("#gate-denied").hidden = false;
    });
  }
})();
