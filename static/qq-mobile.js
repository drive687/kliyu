/* =====================================================================
   跨领域 · 手机端 QQ9 风格 UI 交互模块（<= 760px）
   严格约束：仅在 <= 760px 视口激活；桌面端（> 760px）完全不动。
   ===================================================================== */
(function () {
  "use strict";

  var BUBBLE_THEMES = [
    { id: "qq", name: "QQ 经典蓝", color: "#0099ff" },
    { id: "mist", name: "雾蓝", color: "#526d80" },
    { id: "violet", name: "柔紫", color: "#6e6bf2" },
    { id: "sand", name: "暖砂", color: "#b88656" }
  ];

  var FEED_COVER_PRESETS = [
    { id: "qq_sky", name: "晴空蓝", style: "linear-gradient(135deg,#0099ff,#38bdf8)" },
    { id: "night_sea", name: "夜航深海", style: "linear-gradient(135deg,#172554,#0369a1)" },
    { id: "paper_mist", name: "素纸暖雾", style: "linear-gradient(135deg,#6b8fa3,#b4c7d1)" },
    { id: "sunset", name: "暮色晚霞", style: "linear-gradient(135deg,#f97316,#ec4899)" },
    { id: "forest", name: "雨后松林", style: "linear-gradient(135deg,#2d5a4c,#6b9080)" },
    { id: "obsidian", name: "极夜星空", style: "linear-gradient(135deg,#111827,#312e81)" }
  ];

  var EMOJI_LIBRARY = {
    common: ["😊", "😂", "🥹", "😍", "🤔", "😳", "😅", "😭", "😏", "🫡", "🙏", "👍", "❤️", "✨", "🔥", "🎉", "🌙", "☕", "🌧️", "🐱", "👀"],
    mood: ["😌", "🥺", "😤", "😮‍💨", "🫠", "🤭", "🤨", "😴", "🥶", "🤯", "🫶", "💔", "💫", "❄️", "🌸", "🍵", "🕯️", "📖", "🎵", "🌃", "🌊"],
    gesture: ["👋", "🤝", "👌", "✌️", "🤞", "👏", "🙌", "🫂", "✍️", "📷", "🎧", "🌂", "🧳", "🚂", "🔑", "🕰️", "💌", "🎁", "🍰", "🍜", "🥂"]
  };

  var AVATAR_GRADIENTS = [
    "linear-gradient(135deg,#6b8fa3,#4c6b7c)",
    "linear-gradient(135deg,#5a7062,#3e5246)",
    "linear-gradient(135deg,#5c6475,#3a404d)",
    "linear-gradient(135deg,#9b7b86,#735862)",
    "linear-gradient(135deg,#4f7cac,#34567a)",
    "linear-gradient(135deg,#7c6d5c,#594d3f)",
    "linear-gradient(135deg,#5a8789,#3d6365)",
    "linear-gradient(135deg,#736896,#50466e)"
  ];

  var PREFS_KEY = "ky_qqm_prefs_v1";
  var FAVS_KEY = "ky_qqm_favs_v1";

  var ms = {
    prefsLoadedFor: 0,
    prefs: {
      pinned_chats: {},
      hidden_chats: {},
      unread_marks: {},
      muted_chats: {},
      opened_chats: {},
      bubble_id: "qq",
      bubble_name: "QQ 经典蓝",
      bubble_color: "#0099ff",
      custom_theme_img: "",
      custom_theme_scrim: 30,
      feed_cover_type: "preset",
      feed_cover_id: "qq_sky",
      feed_cover_img: "",
      default_model: ""
    },
    favorites: [],
    moments: [],
    momentsLoadedFor: 0,
    momentAuto: null,
    contactTab: "story",
    collapsed: { "story:system": false, "story:self": true, "story:world": false, "companion:system": false, "companion:self": true },
    msgSearch: "",
    contactSearch: "",
    favSearch: "",
    favFilter: "all",
    openSwipeId: "",
    lastMainTab: "messages",
    activeQuote: null,
    activeCommentPostId: 0,
    activeReplyCommentId: 0,
    activeReplyName: "",
    emojiCat: "common",
    drawerOpen: false,
    emojiOpen: false,
    meDrawerOpen: false,
    popoverOpen: false,
    translatedMap: {},
    worldMultiMode: false,
    worldSelected: {},
    worldReturnHash: "#/"
  };

  function isMobile() {
    if (window.matchMedia) return window.matchMedia("(max-width: 760px)").matches;
    return window.innerWidth <= 760;
  }

  // ---------- 自适应尺寸：自动识别当前手机的阅读尺寸，等比缩放到最合适 ----------
  function applyAdaptiveScale() {
    try {
      if (!isMobile()) {
        document.documentElement.style.removeProperty("--qqm-k");
        return;
      }
      var vv = window.visualViewport;
      // 0.12.168：用户双指放大时不要重算（否则会把放大后的视口当成新基准）。
      if (vv && vv.scale > 1.01) return;
      var w = window.innerWidth || document.documentElement.clientWidth || 390;
      // 0.12.168：用真正的可见高度（扣掉 Safari 地址栏 / 工具栏），不再用
      // screen.height —— 那个永远是整块手机屏幕，地址栏占掉的部分看不到，
      // 「矮屏再缩一点」在浏览器里就永远不生效。键盘弹出时 window.innerHeight
      // 在 iOS 不变，所以不会因为打字把整页缩小。
      var h = window.innerHeight || document.documentElement.clientHeight || 0;
      if (!h) h = (window.screen && window.screen.height) || 844;
      // 设计基准 390 宽：窄屏略缩、大屏略放；屏幕特别矮时再缩一点。
      var s = Math.min(w / 390, h / 820 + 0.05);
      s = Math.max(0.82, Math.min(1.14, s));
      document.documentElement.style.setProperty("--qqm-k", s.toFixed(4) + "px");
    } catch (e) {}
  }

  (function () {
    applyAdaptiveScale();
    var timer = 0;
    var onResize = function () {
      if (timer) return;
      timer = setTimeout(function () { timer = 0; applyAdaptiveScale(); }, 60);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener("resize", onResize);
    }
  })();

  // ---------- iOS Safari 输入框聚焦自动放大 / 失焦不还原（0.12.168） ----------
  // iOS 只对 font-size < 16px 的可输入控件做自动放大；qq-mobile.css 已把手机端
  // 可输入控件的字号下限提到 16px，正常不会再放大。这里再给旧缓存 / 旧系统一道
  // 兜底：失焦后如果页面还停在放大状态，就临时把 viewport 锁成 maximum-scale=1
  // 让 Safari 复位，120ms 后恢复原设置（不永久禁用用户的双指缩放）。
  (function () {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    var base = meta.getAttribute("content") || "";
    var timer = 0;
    function isTextField(el) {
      if (!el) return false;
      var tag = String(el.tagName || "").toLowerCase();
      if (tag === "textarea" || tag === "select") return true;
      if (el.isContentEditable) return true;
      if (tag !== "input") return false;
      return !/^(button|submit|reset|checkbox|radio|file|hidden|range|color|image)$/i.test(el.type || "");
    }
    function resetZoom() {
      if (!window.visualViewport || window.visualViewport.scale <= 1.001) return;
      meta.setAttribute("content", base + ", maximum-scale=1");
      clearTimeout(timer);
      timer = setTimeout(function () { meta.setAttribute("content", base); }, 120);
      try { window.scrollTo(0, 0); } catch (e) {}
    }
    document.addEventListener("focusout", function (e) {
      if (!isTextField(e.target)) return;
      setTimeout(resetZoom, 80);
    }, true);
  })();

  function host() { return window.KYQQHost || null; }
  function displayNameOf(u) {
    u = u || {};
    var n = String(u.display_name || "").trim();
    if (n) return n;
    return u.email ? String(u.email).split("@")[0] : "跨领域玩家";
  }

  function meDisplayName() {
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    return displayNameOf(u);
  }


  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function toast(msg, msTime) {
    var h = host();
    if (h && h.showToast) h.showToast(msg, msTime || 2200);
  }

  function money(cents) {
    var h = host();
    if (h && h.money) return h.money(cents);
    return "¥" + (Number(cents || 0) / 100).toFixed(2);
  }

  function gradFor(name) {
    var s = String(name || "友");
    var sum = 0;
    for (var i = 0; i < s.length; i++) sum = (sum + s.charCodeAt(i)) % AVATAR_GRADIENTS.length;
    return AVATAR_GRADIENTS[sum];
  }

  function avatarInner(name, imgUrl, fallbackChar) {
    var ch = esc(fallbackChar || String(name || "友").trim().slice(0, 1) || "友");
    if (imgUrl && /^(https?:|\/|data:image\/)/i.test(String(imgUrl))) {
      return '<img src="' + esc(imgUrl) + '" alt="' + esc(name || "") + '" loading="lazy">';
    }
    return ch;
  }

  function convTime(ts) {
    var n = Number(ts || 0);
    if (!n) return "";
    var d = new Date(n * 1000);
    if (!isFinite(d.getTime())) return "";
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diff = Math.round((today - day) / 86400000);
    if (diff <= 0) return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (diff === 1) return "昨天";
    if (diff > 1 && diff < 7) return "周" + ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function relTime(ts) {
    var n = Number(ts || 0);
    if (!n) return "刚刚";
    var diff = Math.max(0, Math.floor(Date.now() / 1000) - n);
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + "分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + "小时前";
    return convTime(n);
  }

  function futureTimeText(ts) {
    var n = Number(ts || 0);
    if (!n) return "";
    var diff = Math.max(0, n - Math.floor(Date.now() / 1000));
    if (diff < 60) return "马上";
    if (diff < 3600) return Math.round(diff / 60) + " 分钟后";
    if (diff < 86400) return Math.round(diff / 3600) + " 小时后";
    return Math.round(diff / 86400) + " 天后";
  }

  function copyFallback(text) {
    var s = String(text || "");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(s).catch(function () {});
    }
    try {
      var ta = document.createElement("textarea");
      ta.value = s;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    } catch (e) {}
    return Promise.resolve();
  }

  function userId() {
    var h = host();
    var u = h && h.getUser ? h.getUser() : null;
    return u ? Number(u.id || 0) : 0;
  }

  function savePrefsLocal() {
    try {
      var safe = Object.assign({}, ms.prefs);
      localStorage.setItem(PREFS_KEY + "_" + userId(), JSON.stringify(safe));
    } catch (e) {}
  }

  function loadPrefsLocal() {
    try {
      var raw = localStorage.getItem(PREFS_KEY + "_" + userId());
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          ms.prefs = Object.assign({}, ms.prefs, parsed);
        }
      }
    } catch (e) {}
    try {
      var fraw = localStorage.getItem(FAVS_KEY + "_" + userId());
      if (fraw) {
        var fp = JSON.parse(fraw);
        if (Array.isArray(fp)) ms.favorites = fp;
      }
    } catch (e) {}
  }

  function saveFavsLocal() {
    try { localStorage.setItem(FAVS_KEY + "_" + userId(), JSON.stringify(ms.favorites)); } catch (e) {}
  }

  function patchPrefs(partial) {
    Object.keys(partial || {}).forEach(function (k) { ms.prefs[k] = partial[k]; });
    savePrefsLocal();
    applyThemeVars();
    var h = host();
    if (h && h.api && userId()) {
      var serverBody = Object.assign({}, partial);
      delete serverBody.opened_chats;
      if (Object.keys(serverBody).length) {
        h.api("/api/me/ui-prefs", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(serverBody)
        }).catch(function () {});
      }
    }
  }

  function ensureUserData(cb) {
    var uid = userId();
    if (!uid) { if (cb) cb(); return; }
    if (ms.prefsLoadedFor === uid) { if (cb) cb(); return; }
    ms.prefsLoadedFor = uid;
    loadPrefsLocal();
    applyThemeVars();
    var h = host();
    if (!h || !h.api) { if (cb) cb(); return; }
    Promise.all([
      h.api("/api/me/ui-prefs").catch(function () { return null; }),
      h.api("/api/favorites").catch(function () { return null; })
    ]).then(function (res) {
      if (res[0] && res[0].prefs && typeof res[0].prefs === "object") {
        var localOpened = ms.prefs.opened_chats || {};
        ms.prefs = Object.assign({}, ms.prefs, res[0].prefs);
        ms.prefs.opened_chats = Object.assign({}, localOpened, ms.prefs.opened_chats || {});
        savePrefsLocal();
        applyThemeVars();
      }
      if (res[1] && Array.isArray(res[1].items)) {
        ms.favorites = res[1].items;
        saveFavsLocal();
      }
      updateMeDrawerCounts();
      if (cb) cb();
    });
  }

  function applyThemeVars() {
    var root = document.documentElement;
    var color = ms.prefs.bubble_color || "#0099ff";
    root.style.setProperty("--qqm-bubble-me", color);
    // Apply custom theme background to 1v1 chat scroll & 1vN world stage feed when on mobile
    if (!isMobile()) return;
    var img = ms.prefs.custom_theme_img || "";
    var scrim = Number(ms.prefs.custom_theme_scrim == null ? 30 : ms.prefs.custom_theme_scrim);
    var alpha = (Math.max(0, Math.min(80, scrim)) / 100).toFixed(2);
    var dark = document.documentElement.classList.contains("ky-dark");
    var tint = dark ? "rgba(17,18,20," + alpha + ")" : "rgba(255,255,255," + alpha + ")";
    ["#chat-scroll", "#kyw-stage-feed"].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (img) {
        el.style.backgroundImage = "linear-gradient(" + tint + ", " + tint + '), url("' + img + '")';
        el.style.backgroundSize = "cover";
        el.style.backgroundPosition = "center";
        el.style.backgroundRepeat = "no-repeat";
      } else if (!el.dataset.hasPersonaBg) {
        el.style.backgroundImage = "";
      }
    });
  }

  function setShellClasses(active, hideGlobalNotice) {
    document.documentElement.classList.toggle("qqm-active", !!active);
    document.body.classList.toggle("qqm-active", !!active);
    document.body.classList.toggle("qqm-hide-global-notice", !!hideGlobalNotice);
  }

  // -------------------- 全局单例浮层（左侧边栏 / +弹窗 / Sheet / 长按菜单） --------------------
  function ensureGlobalOverlays() {
    if (document.getElementById("qqm-me-drawer")) return;
    var wrap = document.createElement("div");
    wrap.id = "qqm-overlays";
    wrap.innerHTML =
      '<div class="qqm-me-backdrop" id="qqm-me-backdrop"></div>' +
      '<aside class="qqm-me-drawer" id="qqm-me-drawer" aria-label="我的侧边栏"></aside>' +
      '<div class="qqm-popover" id="qqm-plus-popover">' +
        '<a class="qqm-pop-item" href="#/new" id="qqm-pop-new-char">' +
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>' +
          '<span>新建角色</span></a>' +
        '<a class="qqm-pop-item" href="#/worlds/new" id="qqm-pop-new-world">' +
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 0 0 18M12 3a14 14 0 0 1 0 18"/></svg>' +
          '<span>新建多人世界</span></a>' +
        '<a class="qqm-pop-item" href="#/new" id="qqm-pop-import-card">' +
          '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>' +
          '<span>导入角色卡</span></a>' +
      '</div>' +
      '<div class="qqm-msg-menu-backdrop" id="qqm-msg-menu-backdrop">' +
        '<div class="qqm-msg-context-menu" id="qqm-msg-context-menu"></div>' +
      '</div>' +
      '<div class="qqm-sheet-backdrop" id="qqm-sheet-backdrop">' +
        '<div class="qqm-sheet" id="qqm-sheet-content"></div>' +
      '</div>';
    document.body.appendChild(wrap);

    document.getElementById("qqm-me-backdrop").addEventListener("click", closeMeDrawer);
    document.getElementById("qqm-sheet-backdrop").addEventListener("click", function (ev) {
      if (ev.target && ev.target.id === "qqm-sheet-backdrop") closeSheet();
    });
    document.getElementById("qqm-msg-menu-backdrop").addEventListener("click", function (ev) {
      if (ev.target && ev.target.id === "qqm-msg-menu-backdrop") closeMsgMenu();
    });
    document.getElementById("qqm-plus-popover").addEventListener("click", function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest(".qqm-pop-item")) closePopover();
    });
    document.addEventListener("click", function (ev) {
      if (!ms.popoverOpen) return;
      var pop = document.getElementById("qqm-plus-popover");
      if (pop && pop.contains(ev.target)) return;
      if (ev.target && ev.target.closest && ev.target.closest("[data-qqm-plus-toggle]")) return;
      closePopover();
    });
  }

  function closePopover() {
    ms.popoverOpen = false;
    var el = document.getElementById("qqm-plus-popover");
    if (el) el.classList.remove("open");
  }

  function togglePopover() {
    ensureGlobalOverlays();
    ms.popoverOpen = !ms.popoverOpen;
    var el = document.getElementById("qqm-plus-popover");
    if (el) el.classList.toggle("open", ms.popoverOpen);
  }

  function openSheet(title, html) {
    ensureGlobalOverlays();
    closePopover();
    var sheet = document.getElementById("qqm-sheet-content");
    sheet.innerHTML =
      '<div class="qqm-sheet-head"><span class="qqm-sheet-title">' + esc(title) + '</span>' +
      '<button type="button" class="qqm-sheet-close" id="qqm-sheet-close" aria-label="关闭">✕</button></div>' + html;
    var sheetEl = document.getElementById("qqm-sheet-content");
    if (sheetEl) sheetEl.scrollTop = 0;
    document.getElementById("qqm-sheet-backdrop").classList.add("open");
    document.getElementById("qqm-sheet-close").addEventListener("click", closeSheet);
  }

  function closeSheet() {
    var bd = document.getElementById("qqm-sheet-backdrop");
    if (bd) bd.classList.remove("open");
  }

  function refreshMeNameEverywhere() {
    var nm = meDisplayName();
    Array.prototype.forEach.call(document.querySelectorAll('.qqm-moment-author[data-qqm-jump="me"]'), function (el) {
      el.textContent = nm;
    });
    var coverName = document.querySelector('#qqm-feed-cover .qqm-moments-cover-name');
    if (coverName) coverName.textContent = nm;
    var drawerName = document.querySelector('#qqm-me-drawer .qqm-me-name');
    if (drawerName) drawerName.childNodes[0] && (drawerName.childNodes[0].nodeValue = nm);
  }

  function openNameEditor(onDone) {
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    openSheet("修改名字",
      '<div class="qqm-sheet-card">显示在侧边栏和你的朋友圈动态里；留空就用邮箱前缀。</div>' +
      '<input class="qqm-composer-textarea" id="qqm-name-edit-input" type="text" maxlength="24" placeholder="给自己起个名字" value="' + esc(u.display_name || "") + '" autocomplete="nickname">' +
      '<button type="button" class="qqm-btn-primary" id="qqm-name-edit-save" style="width:100%">保存</button>'
    );
    var inp = document.getElementById("qqm-name-edit-input");
    var btn = document.getElementById("qqm-name-edit-save");
    if (!inp || !btn) return;
    function save() {
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = "保存中…";
      h.api("/api/me/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: String(inp.value || "").trim() })
      }).then(function (d) {
        if (d && d.user && h.setUser) h.setUser(d.user);
        closeSheet();
        refreshMeNameEverywhere();
        toast("名字改好了");
        if (onDone) onDone();
      }).catch(function (err) {
        btn.disabled = false;
        btn.textContent = "保存";
        toast((err && err.message) || "名字没改成，再试一次", 4200);
      });
    }
    btn.addEventListener("click", save);
    inp.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); save(); }
    });
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60);
  }

  function openMeDrawer() {
    ensureGlobalOverlays();
    closePopover();
    renderMeDrawer();
    document.getElementById("qqm-me-backdrop").classList.add("open");
    document.getElementById("qqm-me-drawer").classList.add("open");
    ms.meDrawerOpen = true;
  }

  function closeMeDrawer() {
    ms.meDrawerOpen = false;
    var bd = document.getElementById("qqm-me-backdrop");
    var dr = document.getElementById("qqm-me-drawer");
    if (bd) bd.classList.remove("open");
    if (dr) dr.classList.remove("open");
  }

  function updateMeDrawerCounts() {
    var fc = document.getElementById("qqm-me-fav-count");
    if (fc) fc.textContent = ms.favorites.length + " 条";
    var bn = document.getElementById("qqm-me-bubble-name");
    if (bn) bn.textContent = (ms.prefs.bubble_name || "QQ 经典蓝") + (ms.prefs.custom_theme_img ? " · 自定义" : "");
    var mn = document.getElementById("qqm-me-model-name");
    if (mn) mn.textContent = activeDefaultModelLabel();
  }

  function activeDefaultModelLabel() {
    var h = host();
    var id = ms.prefs.default_model || "";
    if (!id && h && h.getPersonas) {
      var list = h.getPersonas() || [];
      if (list[0]) id = list[0].chat_model || "";
    }
    if (h && h.modelDisplayName && id) return h.modelDisplayName(id);
    return id || "默认模型";
  }

  function renderMeDrawer() {
    var dr = document.getElementById("qqm-me-drawer");
    if (!dr) return;
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    var isDark = document.documentElement.classList.contains("ky-dark");
    var nick = displayNameOf(u);
    var bubbleLabel = (ms.prefs.bubble_name || "QQ 经典蓝") + (ms.prefs.custom_theme_img ? " · 自定义" : "");
    dr.innerHTML =
      '<div class="qqm-me-scroll">' +
        '<div class="qqm-me-hero"><div class="qqm-me-card">' +
          '<div class="qqm-me-profile">' +
            '<span class="qqm-avatar-online"><span class="qqm-avatar qqm-avatar-lg">' + avatarInner("我", u.avatar, "我") + '</span></span>' +
            '<div style="min-width:0;flex:1">' +
              '<button type="button" class="qqm-me-name qqm-me-name-edit" id="qqm-me-name-edit" title="点击修改名字">' + esc(nick) + '<span class="qqm-me-name-pen">✎</span></button>' +
              '<div class="qqm-me-id">账号：' + esc(String(u.email || ("ID " + (u.id || 0)))) + ' · ' + (isDark ? "夜间主题" : "蓝白主题") + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="qqm-balance-row">' +
            '<div><div class="qqm-balance-label">当前余额（按价格扣费）</div><div class="qqm-balance-val">' + esc(money(u.balance_cents || 0)) + '</div></div>' +
            '<a class="qqm-btn-sm" href="#/recharge" id="qqm-dr-recharge">去充值</a>' +
          '</div>' +
        '</div></div>' +
        '<div class="qqm-me-body">' +
          '<div class="qqm-settings-group">' +
            '<button type="button" class="qqm-settings-row" id="qqm-dr-fav">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>' +
                '<span>我的收藏</span></span>' +
              '<span class="qqm-settings-right"><span id="qqm-me-fav-count">' + ms.favorites.length + ' 条</span> ›</span>' +
            '</button>' +
          '</div>' +
          '<div class="qqm-settings-group">' +
            '<button type="button" class="qqm-settings-row" id="qqm-dr-dark">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>' +
                '<span>夜间模式</span></span>' +
              '<span class="qqm-switch' + (isDark ? " on" : "") + '" id="qqm-dr-dark-sw"></span>' +
            '</button>' +
            '<button type="button" class="qqm-settings-row" id="qqm-dr-appearance">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/><circle cx="15" cy="10" r="1.2" fill="currentColor"/><circle cx="12" cy="15" r="1.2" fill="currentColor"/></svg>' +
                '<span>气泡与外观</span></span>' +
              '<span class="qqm-settings-right"><span id="qqm-me-bubble-name">' + esc(bubbleLabel) + '</span> ›</span>' +
            '</button>' +
            '<button type="button" class="qqm-settings-row" id="qqm-dr-model">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/></svg>' +
                '<span>默认模型</span></span>' +
              '<span class="qqm-settings-right"><span id="qqm-me-model-name">' + esc(activeDefaultModelLabel()) + '</span> ›</span>' +
            '</button>' +
          '</div>' +
          '<div class="qqm-settings-group">' +
            '<a class="qqm-settings-row" href="#/install" id="qqm-dr-pwa">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>' +
                '<span>添加到主屏幕</span></span>' +
              '<span class="qqm-settings-right">安装指引 ›</span>' +
            '</a>' +
            '<button type="button" class="qqm-settings-row" id="qqm-dr-qq">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>' +
                '<span>售后 QQ 群</span></span>' +
              '<span class="qqm-settings-right">467086608 ›</span>' +
            '</button>' +
            '<a class="qqm-settings-row" href="#/feedback" id="qqm-dr-fb">' +
              '<span class="qqm-settings-left">' +
                '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' +
                '<span>意见收集箱</span></span>' +
              '<span class="qqm-settings-right">反馈 ›</span>' +
            '</a>' +
          '</div>' +
          '<div class="qqm-settings-group">' +
            '<a class="qqm-settings-row" href="#/settings" id="qqm-dr-settings"><span>头像与账号设置</span><span class="qqm-settings-right">管理 ›</span></a>' +
            '<button type="button" class="qqm-settings-row qqm-danger-text" id="qqm-dr-logout">退出登录</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    ["qqm-dr-recharge", "qqm-dr-pwa", "qqm-dr-fb", "qqm-dr-settings"].forEach(function (id) {
      var a = document.getElementById(id);
      if (a) a.addEventListener("click", closeMeDrawer);
    });
    document.getElementById("qqm-dr-fav").addEventListener("click", function () {
      closeMeDrawer();
      location.hash = "#/favorites";
    });
    var meNameEdit = document.getElementById("qqm-me-name-edit");
    if (meNameEdit) meNameEdit.addEventListener("click", function () {
      openNameEditor(function () { renderMeDrawer(); });
    });
    document.getElementById("qqm-dr-dark").addEventListener("click", function () {
      var next = !document.documentElement.classList.contains("ky-dark");
      if (h && h.applyTheme) h.applyTheme(next ? "dark" : "light", true);
      applyThemeVars();
      renderMeDrawer();
      toast(next ? "已切到夜间模式" : "已切回日间模式");
    });
    document.getElementById("qqm-dr-appearance").addEventListener("click", function () {
      closeMeDrawer();
      openAppearanceSheet();
    });
    document.getElementById("qqm-dr-model").addEventListener("click", function () {
      closeMeDrawer();
      openDefaultModelSheet();
    });
    document.getElementById("qqm-dr-qq").addEventListener("click", function () {
      closeMeDrawer();
      openSheet("售后 QQ 群",
        '<div class="qqm-sheet-card"><strong>官方交流与售后群：467086608</strong>遇到问题或想提建议，复制群号到 QQ 搜索加入。</div>' +
        '<button type="button" class="qqm-btn-primary" id="qqm-copy-qq" style="width:100%">复制群号 467086608</button>'
      );
      document.getElementById("qqm-copy-qq").addEventListener("click", function () {
        copyFallback("467086608");
        closeSheet();
        toast("已复制群号 467086608");
      });
    });
    document.getElementById("qqm-dr-logout").addEventListener("click", function () {
      closeMeDrawer();
      if (h && h.logout) h.logout();
    });
  }

  function openNoticeSheet() {
    var h = host();
    if (h && h.markAllAnnouncementsRead) h.markAllAnnouncementsRead();
    var dot = document.getElementById("qqm-notice-dot");
    if (dot) dot.style.display = "none";
    var topText = (h && h.topNoticeText) ? h.topNoticeText : "本站仅限成年人参与。所有角色均须明确设定为已满 18 周岁的成年人。";
    var updateText = (h && h.updateNoticeText) ? h.updateNoticeText : "";
    openSheet("站内公告",
      '<div class="qqm-sheet-card"><strong>置顶公告</strong>' + esc(topText) + '</div>' +
      '<div class="qqm-sheet-card"><strong>更新公告</strong>' + esc(updateText).replace(/\n/g, "<br>") + '</div>' +
      '<div class="qqm-sheet-card"><strong>活动公告</strong>欢迎到「意见收集箱」或售后 QQ 群 467086608 反馈体验建议。</div>'
    );
    var qsheet = document.getElementById("qqm-sheet-content");
    if (qsheet) qsheet.scrollTop = 0;
  }

  function openAppearanceSheet(onDone) {
    var img = ms.prefs.custom_theme_img || "";
    var scrim = Number(ms.prefs.custom_theme_scrim == null ? 30 : ms.prefs.custom_theme_scrim);
    var previewStyle = img ? 'background-image:url("' + img + '")' : "";
    openSheet("气泡与外观",
      '<div class="qqm-sheet-card"><strong>己方气泡配色</strong>' +
        '<div class="qqm-swatch-row">' +
          BUBBLE_THEMES.map(function (b) {
            return '<button type="button" class="qqm-swatch' + (ms.prefs.bubble_id === b.id ? " active" : "") + '" data-qqm-btheme="' + b.id + '">' +
              '<span class="qqm-swatch-dot" style="background:' + b.color + '"></span><span>' + b.name + '</span></button>';
          }).join("") +
          '<label class="qqm-color-pick-label"><input type="color" id="qqm-custom-bubble-color" value="' + esc(ms.prefs.bubble_color || "#0099ff") + '"><span>自定义色</span></label>' +
        '</div>' +
      '</div>' +
      '<div class="qqm-sheet-card"><strong>自定义主题外观（玩家自行上传）</strong>' +
        '上传本地图片作为聊天背景，实时生效。' +
        '<div class="qqm-theme-preview-box" id="qqm-theme-preview" style="' + previewStyle + '">' +
          '<span class="' + (img ? "qqm-theme-preview-badge" : "") + '">' + (img ? "已应用自定义主题图" : "暂未上传自定义主题图") + '</span>' +
        '</div>' +
        '<input type="file" id="qqm-theme-file" accept="image/*" style="display:none">' +
        '<div style="display:flex;gap:calc(8 * var(--qqm-k));margin-bottom:calc(6 * var(--qqm-k))">' +
          '<button type="button" class="qqm-btn-primary" id="qqm-btn-upload-theme" style="flex:1;padding:calc(9 * var(--qqm-k)) calc(12 * var(--qqm-k));font-size:calc(13 * var(--qqm-k))">上传自定义主题图</button>' +
          (img ? '<button type="button" class="qqm-btn-sec" id="qqm-btn-clear-theme" style="flex:0 0 auto;padding:calc(8 * var(--qqm-k)) calc(12 * var(--qqm-k));font-size:calc(12 * var(--qqm-k))">恢复默认</button>' : "") +
        '</div>' +
        (img ? '<div class="qqm-theme-slider-row"><span>柔和遮罩</span><input type="range" id="qqm-theme-scrim" min="0" max="75" value="' + scrim + '"><span id="qqm-theme-scrim-val">' + scrim + '%</span></div>' : "") +
      '</div>'
    );

    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-btheme]"), function (btn) {
      btn.addEventListener("click", function () {
        var found = BUBBLE_THEMES.filter(function (x) { return x.id === btn.getAttribute("data-qqm-btheme"); })[0];
        if (!found) return;
        patchPrefs({ bubble_id: found.id, bubble_name: found.name, bubble_color: found.color });
        updateMeDrawerCounts();
        openAppearanceSheet(onDone);
        if (onDone) onDone();
        toast("气泡已切换为「" + found.name + "」");
      });
    });

    var colorInp = document.getElementById("qqm-custom-bubble-color");
    if (colorInp) colorInp.addEventListener("input", function () {
      var hex = colorInp.value;
      patchPrefs({ bubble_id: "custom", bubble_name: "自定义色", bubble_color: hex });
      updateMeDrawerCounts();
      if (onDone) onDone();
    });

    var themeFile = document.getElementById("qqm-theme-file");
    document.getElementById("qqm-btn-upload-theme").addEventListener("click", function () { themeFile.click(); });
    themeFile.addEventListener("change", function () {
      var f = themeFile.files && themeFile.files[0];
      themeFile.value = "";
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || "");
        patchPrefs({ custom_theme_img: dataUrl });
        updateMeDrawerCounts();
        openAppearanceSheet(onDone);
        if (onDone) onDone();
        toast("已应用自定义主题外观");
      };
      reader.readAsDataURL(f);
    });

    var clearBtn = document.getElementById("qqm-btn-clear-theme");
    if (clearBtn) clearBtn.addEventListener("click", function () {
      patchPrefs({ custom_theme_img: "" });
      updateMeDrawerCounts();
      openAppearanceSheet(onDone);
      if (onDone) onDone();
      toast("已恢复默认主题外观");
    });

    var scrimRange = document.getElementById("qqm-theme-scrim");
    if (scrimRange) scrimRange.addEventListener("input", function () {
      var v = Number(scrimRange.value);
      document.getElementById("qqm-theme-scrim-val").textContent = v + "%";
      patchPrefs({ custom_theme_scrim: v });
      if (onDone) onDone();
    });
  }

  function openDefaultModelSheet() {
    var h = host();
    var p = h && h.loadModels ? h.loadModels() : Promise.resolve(null);
    p.then(function (data) {
      var items = (data && data.items) || [];
      if (!items.length) {
        openSheet("默认模型", '<div class="qqm-sheet-card">暂无可选模型。</div>');
        return;
      }
      var cur = ms.prefs.default_model || (items[0] && items[0].id) || "";
      openSheet("默认对话模型",
        '<div class="qqm-swatch-row">' +
          items.map(function (m) {
            return '<button type="button" class="qqm-swatch' + (m.id === cur ? " active" : "") + '" data-qqm-def-model="' + esc(m.id) + '">' + esc(m.name || m.id) + '</button>';
          }).join("") +
        '</div>'
      );
      Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-def-model]"), function (b) {
        b.addEventListener("click", function () {
          var mid = b.getAttribute("data-qqm-def-model");
          patchPrefs({ default_model: mid });
          updateMeDrawerCounts();
          closeSheet();
          toast("默认模型已设为 " + (h && h.modelDisplayName ? h.modelDisplayName(mid) : mid));
        });
      });
    });
  }

  // -------------------- 数据助手（会话列表 / 未读数） --------------------
  function threadKey(kind, id) { return kind + ":" + id; }

  function unreadCountForPersona(p) {
    var k = threadKey("persona", p.id);
    if (ms.prefs.unread_marks && Object.prototype.hasOwnProperty.call(ms.prefs.unread_marks, k)) {
      return Number(ms.prefs.unread_marks[k] || 0);
    }
    var h = host();
    var read = h && h.readChatCount ? h.readChatCount(p.id) : -1;
    var mc = Number(p.message_count || 0);
    if (mc > 0 && read >= 0 && mc > read) return mc - read;
    return 0;
  }

  function unreadCountForWorld(w) {
    var k = threadKey("world", w.id);
    if (ms.prefs.unread_marks && Object.prototype.hasOwnProperty.call(ms.prefs.unread_marks, k)) {
      return Number(ms.prefs.unread_marks[k] || 0);
    }
    return 0;
  }

  function buildMessageThreads() {
    var h = host();
    var personas = (h && h.getPersonas ? h.getPersonas() : []) || [];
    var worlds = (h && h.getWorlds ? h.getWorlds() : []) || [];
    var hidden = ms.prefs.hidden_chats || {};
    var pinned = ms.prefs.pinned_chats || {};
    var opened = ms.prefs.opened_chats || {};
    var out = [];

    personas.forEach(function (p) {
      var k = threadKey("persona", p.id);
      if (hidden[k]) return;
      var hasMsgs = Number(p.message_count || 0) > 1;
      if (!hasMsgs && !opened[k]) return;
      out.push({
        key: k, kind: "persona", id: p.id, name: p.name, avatar: p.avatar,
        isWorld: false, pinned: !!pinned[k],
        preview: p.last_content || p.tagline || "开始一段对话",
        ts: Number(opened[k] || p.updated_at || 0),
        time: hasMsgs ? convTime(p.updated_at) : "刚刚",
        unread: unreadCountForPersona(p),
        href: "#/chat/" + p.id
      });
    });

    worlds.forEach(function (w) {
      var k = threadKey("world", w.id);
      if (hidden[k]) return;
      var hasMsgs = !!w.started;
      if (!hasMsgs && !opened[k]) return;
      out.push({
        key: k, kind: "world", id: w.id, name: w.name, avatar: "",
        isWorld: true, pinned: !!pinned[k],
        preview: w.last_preview || "进入 1vN 群聊舞台",
        ts: Number(opened[k] || w.updated_at || 0),
        time: convTime(w.updated_at) || "刚刚",
        unread: unreadCountForWorld(w),
        href: "#/world/" + w.id
      });
    });

    out.sort(function (a, b) {
      if (a.pinned !== b.pinned) return b.pinned ? 1 : -1;
      return b.ts - a.ts;
    });
    return out;
  }

  function totalUnreadCount() {
    return buildMessageThreads().reduce(function (s, t) { return s + (t.unread || 0); }, 0);
  }

  function bottomNavHTML(activeTab) {
    var total = totalUnreadCount();
    var badge = total > 0 ? '<span class="qqm-nav-badge" id="qqm-nav-unread-badge">' + (total > 99 ? "99+" : total) + '</span>' : "";
    return '<nav class="qqm-bottom-nav" aria-label="主导航">' +
      '<a class="qqm-nav-item' + (activeTab === "messages" ? " active" : "") + '" href="#/">' +
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
        '<span>消息</span>' + badge + '</a>' +
      '<a class="qqm-nav-item' + (activeTab === "contacts" ? " active" : "") + '" href="#/contacts">' +
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>' +
        '<span>联系人</span></a>' +
      '<a class="qqm-nav-item' + (activeTab === "feed" ? " active" : "") + '" href="#/feed">' +
        '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>' +
        '<span>动态</span></a>' +
    '</nav>';
  }

  function meAvatarBtnHTML() {
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    return '<button type="button" class="qqm-avatar-btn" data-qqm-open-me aria-label="打开我的侧边栏">' +
      '<span class="qqm-avatar-online"><span class="qqm-avatar qqm-avatar-sm">' + avatarInner("我", u.avatar, "我") + '</span></span></button>';
  }

  function bindMeBtns(root) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-qqm-open-me]"), function (b) {
      b.addEventListener("click", openMeDrawer);
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-qqm-plus-toggle]"), function (b) {
      b.addEventListener("click", function (ev) { ev.stopPropagation(); togglePopover(); });
    });
  }

  // -------------------- 1. 消息页 (#/) --------------------
  function renderMessages(container) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    ms.lastMainTab = "messages";
    var h = host();
    var unreadNotice = h && h.anyAnnouncementUnread ? h.anyAnnouncementUnread() : false;

    container.innerHTML =
      '<div class="qqm-root"><section class="qqm-screen">' +
        '<header class="qqm-header no-border">' +
          '<div class="qqm-hdr-left">' + meAvatarBtnHTML() +
            '<div><div class="qqm-hdr-title">跨领域</div>' +
            '<div class="qqm-hdr-sub"><span class="qqm-dot-online"></span>在线</div></div>' +
          '</div>' +
          '<div class="qqm-hdr-actions">' +
            '<button type="button" class="qqm-icon-btn" id="qqm-btn-notice" aria-label="公告">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
              (unreadNotice ? '<span class="qqm-red-dot" id="qqm-notice-dot"></span>' : "") +
            '</button>' +
            '<button type="button" class="qqm-icon-btn" data-qqm-plus-toggle aria-label="新建">' +
              '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
            '</button>' +
          '</div>' +
        '</header>' +
        '<div class="qqm-search-wrap"><div class="qqm-search-box">' +
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
          '<input id="qqm-msg-search" type="search" placeholder="搜索聊天记录或角色" value="' + esc(ms.msgSearch) + '">' +
        '</div></div>' +
        '<button type="button" class="qqm-notice-bar" id="qqm-notice-strip">' +
          '<span class="qqm-notice-bar-left"><span class="qqm-pin-notice-tag">置顶公告</span>' +
          '<span class="qqm-notice-bar-text">本站仅限成年人参与 · 新版与《夜航三号车厢》已上线</span></span>' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0"><polyline points="9 18 15 12 9 6"/></svg>' +
        '</button>' +
        '<div class="qqm-scroll" id="qqm-msg-list"></div>' +
        bottomNavHTML("messages") +
      '</section></div>';

    bindMeBtns(container);
    document.getElementById("qqm-btn-notice").addEventListener("click", openNoticeSheet);
    document.getElementById("qqm-notice-strip").addEventListener("click", openNoticeSheet);
    document.getElementById("qqm-msg-search").addEventListener("input", function () {
      ms.msgSearch = this.value || "";
      paintMsgList();
    });
    paintMsgList();
  }

  function paintMsgList() {
    var box = document.getElementById("qqm-msg-list");
    if (!box) return;
    var threads = buildMessageThreads();
    var q = String(ms.msgSearch || "").trim().toLowerCase();

    var nav = document.querySelector(".qqm-bottom-nav");
    if (nav) {
      var temp = document.createElement("div");
      temp.innerHTML = bottomNavHTML("messages");
      if (temp.firstChild) nav.parentNode.replaceChild(temp.firstChild, nav);
    }

    if (!threads.length) {
      box.innerHTML =
        '<div class="qqm-empty">' +
          '<div class="qqm-empty-icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg></div>' +
          '<h3 class="qqm-empty-title">还没有聊天消息</h3>' +
          '<p class="qqm-empty-desc">去「联系人」挑一位角色，或进入多人世界开始对话</p>' +
          '<a class="qqm-btn-primary" href="#/contacts">去联系人挑人</a>' +
          '<a class="qqm-empty-sub-btn" href="#/new">或点右上角 + 新建角色</a>' +
        '</div>';
      return;
    }

    var filtered = threads.filter(function (t) {
      if (!q) return true;
      return String(t.name || "").toLowerCase().indexOf(q) >= 0 ||
        String(t.preview || "").toLowerCase().indexOf(q) >= 0;
    });

    if (!filtered.length) {
      box.innerHTML = '<div class="qqm-empty"><p class="qqm-empty-desc">没有找到匹配“' + esc(q) + '”的聊天记录</p></div>';
      return;
    }

    var SW = 198;
    box.innerHTML = filtered.map(function (t) {
      var isOpen = ms.openSwipeId === t.key;
      var avStyle = t.isWorld ? "background:linear-gradient(135deg,#1d4ed8,#0284c7)" : "background:" + gradFor(t.name);
      return '<div class="qqm-swipe-item' + (isOpen ? " is-open" : "") + '" data-swipe-key="' + esc(t.key) + '">' +
        '<div class="qqm-swipe-actions">' +
          '<button type="button" class="qqm-swipe-btn qqm-swipe-pin" data-sact="pin" data-skey="' + esc(t.key) + '">' + (t.pinned ? "取消置顶" : "置顶") + '</button>' +
          '<button type="button" class="qqm-swipe-btn qqm-swipe-hide" data-sact="hide" data-skey="' + esc(t.key) + '">不显示</button>' +
          '<button type="button" class="qqm-swipe-btn qqm-swipe-read" data-sact="read" data-skey="' + esc(t.key) + '">' + (t.unread > 0 ? "已读" : "标未读") + '</button>' +
        '</div>' +
        '<div class="qqm-chat-row' + (t.pinned ? " pinned" : "") + '" data-href="' + esc(t.href) + '" data-tkey="' + esc(t.key) + '" style="transform:translateX(' + (isOpen ? -SW : 0) + 'px)">' +
          '<div class="qqm-avatar qqm-avatar-md" style="' + avStyle + '">' + avatarInner(t.name, t.avatar, t.isWorld ? "群" : t.name.slice(0, 1)) + '</div>' +
          '<div class="qqm-row-body">' +
            '<div class="qqm-row-top">' +
              '<div class="qqm-name-wrap"><span class="qqm-row-name">' + esc(t.name) + '</span>' +
              (t.isWorld ? '<span class="qqm-tag-pill">群</span>' : "") +
              (t.pinned ? '<span class="qqm-tag-pill">置顶</span>' : "") + '</div>' +
              '<span class="qqm-row-time">' + esc(t.time) + '</span>' +
            '</div>' +
            '<div class="qqm-row-bottom">' +
              '<span class="qqm-row-preview">' + esc(t.preview) + '</span>' +
              (t.unread > 0 ? '<span class="qqm-unread-badge">' + t.unread + '</span>' : "") +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join("") + '<div class="qqm-swipe-hint">向左滑动会话行可「置顶」「不显示」「已读」</div>';

    Array.prototype.forEach.call(box.querySelectorAll(".qqm-swipe-btn"), function (btn) {
      btn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var key = btn.getAttribute("data-skey");
        var act = btn.getAttribute("data-sact");
        var t = threads.filter(function (x) { return x.key === key; })[0];
        ms.openSwipeId = "";
        if (!t) return;
        if (act === "pin") {
          var pinned = Object.assign({}, ms.prefs.pinned_chats || {});
          pinned[key] = !pinned[key];
          patchPrefs({ pinned_chats: pinned });
          toast(pinned[key] ? "已置顶「" + t.name + "」" : "已取消置顶「" + t.name + "」");
        } else if (act === "hide") {
          var hidden = Object.assign({}, ms.prefs.hidden_chats || {});
          hidden[key] = true;
          patchPrefs({ hidden_chats: hidden });
          toast("已不显示「" + t.name + "」，聊天记录仍保留");
        } else if (act === "read") {
          var um = Object.assign({}, ms.prefs.unread_marks || {});
          if (t.unread > 0) {
            um[key] = 0;
            toast("已将「" + t.name + "」标为已读");
          } else {
            um[key] = 1;
            toast("已将「" + t.name + "」标为未读");
          }
          patchPrefs({ unread_marks: um });
        }
        paintMsgList();
      });
    });

    Array.prototype.forEach.call(box.querySelectorAll(".qqm-swipe-item"), function (item) {
      var key = item.getAttribute("data-swipe-key");
      var row = item.querySelector(".qqm-chat-row");
      var sx = 0, sy = 0, base = 0, cur = 0, tracking = false, moved = false, lockX = false;

      function onStart(x, y) {
        if (ms.openSwipeId && ms.openSwipeId !== key) {
          ms.openSwipeId = "";
          Array.prototype.forEach.call(box.querySelectorAll(".qqm-swipe-item"), function (it) {
            if (it !== item) {
              it.classList.remove("is-open");
              var rr = it.querySelector(".qqm-chat-row");
              if (rr) rr.style.transform = "translateX(0px)";
            }
          });
        }
        sx = x; sy = y; base = (ms.openSwipeId === key ? -SW : 0); cur = base;
        tracking = true; moved = false; lockX = false;
      }
      function onMove(x, y, ev) {
        if (!tracking) return;
        var dx = x - sx, dy = y - sy;
        if (!lockX) {
          if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
          if (Math.abs(dx) > 6) { lockX = true; item.classList.add("dragging"); }
          else return;
        }
        if (ev && ev.cancelable) ev.preventDefault();
        moved = true;
        cur = Math.max(-SW, Math.min(0, base + dx));
        row.style.transform = "translateX(" + cur + "px)";
      }
      function onEnd() {
        if (!tracking) return;
        tracking = false;
        item.classList.remove("dragging");
        if (moved) {
          if (cur < -SW * 0.35) {
            ms.openSwipeId = key;
            item.classList.add("is-open");
            row.style.transform = "translateX(" + (-SW) + "px)";
          } else {
            ms.openSwipeId = "";
            item.classList.remove("is-open");
            row.style.transform = "translateX(0px)";
          }
        }
      }

      row.addEventListener("touchstart", function (e) { onStart(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
      row.addEventListener("touchmove", function (e) { onMove(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
      row.addEventListener("touchend", onEnd);
      row.addEventListener("mousedown", function (e) {
        if (e.button !== 0) return;
        onStart(e.clientX, e.clientY);
        var mm = function (ev) { onMove(ev.clientX, ev.clientY, ev); };
        var mu = function () {
          window.removeEventListener("mousemove", mm);
          window.removeEventListener("mouseup", mu);
          onEnd();
        };
        window.addEventListener("mousemove", mm);
        window.addEventListener("mouseup", mu);
      });
      row.addEventListener("click", function () {
        if (moved) { moved = false; return; }
        if (ms.openSwipeId === key) {
          ms.openSwipeId = "";
          item.classList.remove("is-open");
          row.style.transform = "translateX(0px)";
          return;
        }
        markThreadOpened(key);
        location.hash = row.getAttribute("data-href");
      });
    });
  }

  function markThreadOpened(key) {
    var hidden = Object.assign({}, ms.prefs.hidden_chats || {});
    var opened = Object.assign({}, ms.prefs.opened_chats || {});
    var um = Object.assign({}, ms.prefs.unread_marks || {});
    delete hidden[key];
    opened[key] = Math.floor(Date.now() / 1000);
    um[key] = 0;
    patchPrefs({ hidden_chats: hidden, opened_chats: opened, unread_marks: um });
  }

  // -------------------- 2. 联系人页 (#/contacts) --------------------
  function renderContacts(container) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    ms.lastMainTab = "contacts";

    container.innerHTML =
      '<div class="qqm-root"><section class="qqm-screen">' +
        '<header class="qqm-header no-border">' +
          '<div class="qqm-hdr-left">' + meAvatarBtnHTML() + '</div>' +
          '<div class="qqm-hdr-center"><div class="qqm-hdr-title">联系人</div></div>' +
          '<div class="qqm-hdr-actions">' +
            '<button type="button" class="qqm-icon-btn" data-qqm-plus-toggle aria-label="添加或新建">' +
              '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
            '</button>' +
          '</div>' +
        '</header>' +
        '<div class="qqm-search-wrap"><div class="qqm-search-box">' +
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
          '<input id="qqm-contact-search" type="search" placeholder="搜索联系人" value="' + esc(ms.contactSearch) + '">' +
        '</div></div>' +
        '<div class="qqm-ctabs" id="qqm-ctabs">' +
          [["story", "剧情"], ["companion", "陪伴"], ["added", "已加"], ["multi", "多人"]].map(function (t) {
            return '<button type="button" class="qqm-ctab' + (ms.contactTab === t[0] ? " active" : "") + '" data-qqm-ctab="' + t[0] + '">' + t[1] + '</button>';
          }).join("") +
        '</div>' +
        '<div class="qqm-scroll" id="qqm-contact-list"></div>' +
        bottomNavHTML("contacts") +
      '</section></div>';

    bindMeBtns(container);
    document.getElementById("qqm-contact-search").addEventListener("input", function () {
      ms.contactSearch = this.value || "";
      paintContactsList();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-ctab]"), function (b) {
      b.addEventListener("click", function () {
        ms.contactTab = b.getAttribute("data-qqm-ctab");
        Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-ctab]"), function (x) {
          x.classList.toggle("active", x === b);
        });
        paintContactsList();
      });
    });
    paintContactsList();
  }

  function genderBadge(gender) {
    var g = String(gender || "").toLowerCase();
    if (g === "female" || g === "f" || g === "女") return '<span class="qqm-gender-mark qqm-gender-f">♀</span>';
    if (g === "male" || g === "m" || g === "男") return '<span class="qqm-gender-mark qqm-gender-m">♂</span>';
    return "";
  }

  function contactItemHTML(p) {
    var lw = (p.linked_worlds && p.linked_worlds[0]) ? p.linked_worlds[0] : null;
    return '<a class="qqm-contact-item" href="#/profile/' + p.id + '">' +
      '<span class="qqm-avatar-online"><span class="qqm-avatar qqm-avatar-md" style="background:' + gradFor(p.name) + '">' +
        avatarInner(p.name, p.avatar, p.name.slice(0, 1)) + '</span></span>' +
      '<div class="qqm-row-body">' +
        '<div class="qqm-name-wrap"><span class="qqm-row-name">' + esc(p.name) + '</span>' +
          genderBadge(p.gender) + (lw ? '<span class="qqm-tag-pill">' + esc(lw.world_name) + '</span>' : "") + '</div>' +
        '<div class="qqm-contact-bio">' + esc(p.tagline || p.last_content || "在线 · 点击查看资料卡") + '</div>' +
      '</div>' +
    '</a>';
  }

  function groupHTML(key, title, items, emptyText) {
    var col = !!ms.collapsed[key];
    return '<div>' +
      '<button type="button" class="qqm-group-hdr' + (col ? " collapsed" : "") + '" data-qqm-gkey="' + esc(key) + '">' +
        '<span class="qqm-group-hdr-left"><svg class="qqm-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>' +
        '<span>' + esc(title) + '</span></span>' +
        '<span class="qqm-group-count">' + items.length + '/' + items.length + '</span>' +
      '</button>' +
      (col ? "" : (items.length ? items.map(contactItemHTML).join("") : '<div class="qqm-group-empty">' + esc(emptyText) + '</div>')) +
    '</div>';
  }

  function paintContactsList() {
    var box = document.getElementById("qqm-contact-list");
    if (!box) return;
    var h = host();
    var personas = (h && h.getPersonas ? h.getPersonas() : []) || [];
    var worlds = (h && h.getWorlds ? h.getWorlds() : []) || [];
    var q = String(ms.contactSearch || "").trim().toLowerCase();

    if (ms.contactTab === "multi") {
      var ws = worlds.filter(function (w) {
        if (!q) return true;
        return String(w.name || "").toLowerCase().indexOf(q) >= 0 ||
          String(w.last_preview || "").toLowerCase().indexOf(q) >= 0;
      });
      box.innerHTML = ws.map(function (w) {
        var members = (w.chars || []).filter(function (c) { return c.enabled !== false; }).map(function (c) { return c.name; });
        return '<a class="qqm-world-card" href="#/world/' + w.id + '">' +
          '<div class="qqm-world-card-title"><span>' + esc(w.name) + '</span><span class="qqm-tag-pill">多人世界</span></div>' +
          '<p class="qqm-world-card-desc">' + esc(w.last_preview || "点击进入 1vN 多人世界群聊舞台") + '</p>' +
          '<div class="qqm-world-members">' + members.map(function (m) { return '<span class="qqm-member-chip">' + esc(m) + '</span>'; }).join("") + '</div>' +
        '</a>';
      }).join("") +
      '<div style="padding:calc(8 * var(--qqm-k)) calc(14 * var(--qqm-k)) calc(20 * var(--qqm-k))"><a class="qqm-btn-primary" href="#/worlds/new" style="width:100%">新建多人世界</a></div>';
      return;
    }

    var match = function (p) {
      if (!q) return true;
      return String(p.name || "").toLowerCase().indexOf(q) >= 0 || String(p.tagline || "").toLowerCase().indexOf(q) >= 0;
    };
    var isWorldChar = function (p) { return !!(p.linked_worlds && p.linked_worlds.length); };
    var html = "";
    if (ms.contactTab === "story") {
      var st = personas.filter(function (p) { return p.type === "story" && match(p); });
      html += groupHTML("story:system", "系统好友", st.filter(function (p) { return p.is_sample && !isWorldChar(p); }), "暂无系统剧情好友");
      html += groupHTML("story:self", "自添好友", st.filter(function (p) { return !p.is_sample && !isWorldChar(p); }), "暂无自添剧情好友");
      html += groupHTML("story:world", "多人世界好友", st.filter(isWorldChar), "暂无多人世界好友");
    } else if (ms.contactTab === "companion") {
      var co = personas.filter(function (p) { return p.type !== "story" && match(p); });
      html += groupHTML("companion:system", "系统好友", co.filter(function (p) { return p.is_sample; }), "暂无系统陪伴好友");
      html += groupHTML("companion:self", "自添好友", co.filter(function (p) { return !p.is_sample; }), "暂无自添陪伴好友");
    } else {
      var ad = personas.filter(function (p) { return !p.is_sample && match(p); });
      html += groupHTML("added:all", "已加角色", ad, "还没有自添角色，点右上角 + 新建");
    }
    box.innerHTML = html;

    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-gkey]"), function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-qqm-gkey");
        ms.collapsed[k] = !ms.collapsed[k];
        paintContactsList();
      });
    });
  }

  // -------------------- 3. 角色资料卡 (#/profile/<id>) --------------------
  function renderProfile(container, pid) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    var h = host();
    var p = ((h && h.getPersonas ? h.getPersonas() : []) || []).filter(function (x) { return Number(x.id) === Number(pid); })[0];
    if (!p && h && h.api) {
      container.innerHTML = '<div class="qqm-root"><div class="qqm-empty"><p class="qqm-empty-desc">正在加载资料卡…</p></div></div>';
      h.api("/api/personas/" + pid + "?light=1").then(function (d) {
        if (d && d.persona) renderProfileWithData(container, d.persona);
      }).catch(function () {
        container.innerHTML = '<div class="qqm-root"><div class="qqm-empty"><p class="qqm-empty-desc">没有找到该角色。</p><a class="qqm-btn-primary" href="#/contacts">返回联系人</a></div></div>';
      });
      return;
    }
    if (p) {
      renderProfileWithData(container, {
        id: p.id, name: p.name, tagline: p.tagline, type: p.type, gender: p.gender,
        is_sample: p.is_sample, chat_model: p.chat_model, linked_worlds: p.linked_worlds || [],
        appearance: { avatar: p.avatar }
      });
      if (h && h.api) {
        h.api("/api/personas/" + pid + "?light=1").then(function (d) {
          if (d && d.persona && location.hash === "#/profile/" + pid) renderProfileWithData(container, d.persona);
        }).catch(function () {});
      }
    }
  }

  function renderProfileWithData(container, persona) {
    var h = host();
    var card = persona.card || {};
    var type = card.type || persona.type || "companion";
    var catLabel = type === "story" ? "剧情型" : "陪伴型";
    var lw = (persona.linked_worlds && persona.linked_worlds[0]) ? persona.linked_worlds[0] : null;
    var groupLabel = lw ? "多人世界好友" : (persona.is_sample ? "系统好友" : "自添好友");
    var avatarUrl = (persona.appearance && persona.appearance.avatar) || persona.avatar || "";
    var sign = card.opening || card.tagline || persona.tagline || "很高兴认识你。";
    var bio = card.tagline || card.background || persona.tagline || "跨领域 AI 角色";
    var modelLabel = h && h.modelDisplayName ? h.modelDisplayName(persona.chat_model) : (persona.chat_model || "默认模型");

    container.innerHTML =
      '<div class="qqm-root"><section class="qqm-screen">' +
        '<div class="qqm-profile-scroll">' +
          '<div class="qqm-profile-cover" style="background:' + gradFor(persona.name) + '">' +
            '<button type="button" class="qqm-cover-btn" id="qqm-prof-back" aria-label="返回联系人">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg></button>' +
            '<button type="button" class="qqm-cover-btn" id="qqm-prof-more" aria-label="更多">' +
              '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/></svg></button>' +
          '</div>' +
          '<div class="qqm-profile-head-card">' +
            '<div class="qqm-profile-avatar-row">' +
              '<span class="qqm-profile-avatar-wrap"><span class="qqm-profile-avatar-lg" style="background:' + gradFor(persona.name) + '">' + avatarInner(persona.name, avatarUrl, persona.name.slice(0, 1)) + '</span></span>' +
              '<span class="qqm-tag-pill" style="font-size:calc(11 * var(--qqm-k));padding:calc(3 * var(--qqm-k)) calc(8 * var(--qqm-k))">' + esc(catLabel + " · " + groupLabel) + '</span>' +
            '</div>' +
            '<div class="qqm-profile-name-line"><span class="qqm-profile-name">' + esc(persona.name) + '</span>' +
              genderBadge(card.gender || persona.gender) +
              (lw ? '<span class="qqm-tag-pill">' + esc(lw.world_name) + '</span>' : "") + '</div>' +
            '<div class="qqm-profile-meta">在线 · 跨领域角色资料卡</div>' +
            '<div class="qqm-profile-sign"><strong>个性签名：</strong>' + esc(sign) + '</div>' +
          '</div>' +
          '<div class="qqm-profile-body">' +
            '<div class="qqm-settings-group">' +
              '<div class="qqm-settings-row" style="cursor:default"><span style="color:var(--qqm-ink-3);flex-shrink:0">身份与场景</span><span style="font-size:calc(13 * var(--qqm-k));text-align:right;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.45">' + esc(bio) + '</span></div>' +
              '<a class="qqm-settings-row" href="#/chat/' + persona.id + '"><span>对话模型</span><span class="qqm-settings-right">' + esc(modelLabel) + ' ›</span></a>' +
            '</div>' +
            '<div class="qqm-settings-group">' +
              '<a class="qqm-settings-row" href="#/moments/' + persona.id + '"><span>TA 的动态</span><span class="qqm-settings-right">朋友圈与关联动态 ›</span></a>' +
              '<a class="qqm-settings-row" href="#/memory/' + persona.id + '"><span>共同记录</span><span class="qqm-settings-right">查看双方记忆 ›</span></a>' +
              '<button type="button" class="qqm-settings-row" id="qqm-prof-card-btn"><span>角色卡详细设定</span><span class="qqm-settings-right">背景与设定 ›</span></button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="qqm-profile-footer">' +
          '<a class="qqm-btn-sec" href="#/moments/' + persona.id + '">TA 的动态</a>' +
          '<button type="button" class="qqm-btn-primary" id="qqm-prof-send">发消息</button>' +
        '</div>' +
      '</section></div>';

    document.getElementById("qqm-prof-back").addEventListener("click", function () { location.hash = "#/contacts"; });
    document.getElementById("qqm-prof-send").addEventListener("click", function () {
      markThreadOpened(threadKey("persona", persona.id));
      location.hash = "#/chat/" + persona.id;
    });
    document.getElementById("qqm-prof-card-btn").addEventListener("click", function () {
      openSheet(persona.name + " · 角色卡设定",
        '<div class="qqm-sheet-card"><strong>身份简介</strong>' + esc(card.tagline || bio) + '</div>' +
        (card.background ? '<div class="qqm-sheet-card"><strong>背景设定</strong>' + esc(card.background) + '</div>' : "") +
        (card.opening ? '<div class="qqm-sheet-card"><strong>开场白</strong>' + esc(card.opening) + '</div>' : "") +
        '<a class="qqm-btn-primary" href="#/persona/' + persona.id + '/edit" style="width:100%" id="qqm-prof-edit-go">编辑角色卡</a>'
      );
      var eg = document.getElementById("qqm-prof-edit-go");
      if (eg) eg.addEventListener("click", closeSheet);
    });
    document.getElementById("qqm-prof-more").addEventListener("click", function () {
      openSheet(persona.name + " · 更多操作",
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-prof-copy"><span>复制角色名</span><span class="qqm-settings-right">复制</span></button>' +
          '<a class="qqm-settings-row" href="#/phone/' + persona.id + '" id="qqm-prof-phone"><span>查看 TA 的小手机</span><span class="qqm-settings-right">进入 ›</span></a>' +
          '<a class="qqm-settings-row" href="#/appearance/' + persona.id + '" id="qqm-prof-app"><span>角色外观与头像</span><span class="qqm-settings-right">设置 ›</span></a>' +
        '</div>'
      );
      document.getElementById("qqm-prof-copy").addEventListener("click", function () {
        copyFallback(persona.name);
        closeSheet();
        toast("已复制「" + persona.name + "」");
      });
      ["qqm-prof-phone", "qqm-prof-app"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener("click", closeSheet);
      });
    });
  }

  // -------------------- 4. 我的收藏 (#/favorites) --------------------
  function renderFavorites(container) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    container.innerHTML =
      '<div class="qqm-root"><section class="qqm-screen">' +
        '<header class="qqm-header no-border">' +
          '<div class="qqm-hdr-left"><button type="button" class="qqm-icon-btn" id="qqm-fav-back" aria-label="返回">' +
            '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="15 18 9 12 15 6"/></svg></button></div>' +
          '<div class="qqm-hdr-center"><div class="qqm-hdr-title">我的收藏</div></div>' +
          '<div class="qqm-hdr-actions"></div>' +
        '</header>' +
        '<div class="qqm-search-wrap"><div class="qqm-search-box">' +
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
          '<input id="qqm-fav-search" type="search" placeholder="搜索收藏内容或角色" value="' + esc(ms.favSearch) + '">' +
        '</div></div>' +
        '<div class="qqm-fav-filters">' +
          [["all", "全部"], ["assistant", "角色回复"], ["user", "我发出的"]].map(function (f) {
            return '<button type="button" class="qqm-fav-pill' + (ms.favFilter === f[0] ? " active" : "") + '" data-qqm-ffilter="' + f[0] + '">' + f[1] + '</button>';
          }).join("") +
        '</div>' +
        '<div class="qqm-fav-list" id="qqm-fav-list"></div>' +
      '</section></div>';

    document.getElementById("qqm-fav-back").addEventListener("click", function () {
      location.hash = ms.lastMainTab === "contacts" ? "#/contacts" : (ms.lastMainTab === "feed" ? "#/feed" : "#/");
      setTimeout(openMeDrawer, 80);
    });
    document.getElementById("qqm-fav-search").addEventListener("input", function () {
      ms.favSearch = this.value || "";
      paintFavoritesList();
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-ffilter]"), function (b) {
      b.addEventListener("click", function () {
        ms.favFilter = b.getAttribute("data-qqm-ffilter");
        Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-ffilter]"), function (x) {
          x.classList.toggle("active", x === b);
        });
        paintFavoritesList();
      });
    });
    paintFavoritesList();
  }

  function paintFavoritesList() {
    var box = document.getElementById("qqm-fav-list");
    if (!box) return;
    var q = String(ms.favSearch || "").trim().toLowerCase();
    var list = ms.favorites.filter(function (f) {
      if (ms.favFilter !== "all" && f.role !== ms.favFilter) return false;
      if (q && String(f.text || "").toLowerCase().indexOf(q) < 0 &&
          String(f.sender_name || "").toLowerCase().indexOf(q) < 0 &&
          String(f.chat_name || "").toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (!list.length) {
      box.innerHTML =
        '<div class="qqm-empty">' +
          '<div class="qqm-empty-icon" style="color:#f59e0b;background:rgba(245,158,11,0.12)"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></div>' +
          '<h3 class="qqm-empty-title">' + (ms.favorites.length ? "没有找到匹配的收藏" : "还没有收藏内容") + '</h3>' +
          '<p class="qqm-empty-desc">' + (ms.favorites.length ? "换个关键词或筛选分类试试" : "在聊天中长按任意消息点击「收藏」，就会自动保存在这里") + '</p>' +
        '</div>';
      return;
    }
    box.innerHTML = list.map(function (f) {
      var jumpHref = f.chat_kind === "world" ? ("#/world/" + f.chat_id) : ("#/chat/" + f.chat_id);
      return '<div class="qqm-fav-card">' +
        '<div class="qqm-fav-head">' +
          '<div class="qqm-fav-sender">' +
            '<span class="qqm-avatar qqm-avatar-sm" style="width:calc(26 * var(--qqm-k));height:calc(26 * var(--qqm-k));font-size:calc(11 * var(--qqm-k));background:' + (f.role === "user" ? "linear-gradient(135deg,#0099ff,#38bdf8)" : gradFor(f.sender_name)) + '">' +
              esc((f.role === "user" ? "我" : (f.sender_name || "友")).slice(0, 1)) + '</span>' +
            '<span>' + esc(f.sender_name || (f.role === "user" ? "我" : "角色")) + '</span>' +
            (f.chat_name && f.chat_name !== f.sender_name ? '<span class="qqm-tag-pill">' + esc(f.chat_name) + '</span>' : "") +
          '</div>' +
          '<span class="qqm-fav-time">' + esc(relTime(f.created_at)) + '</span>' +
        '</div>' +
        '<div class="qqm-fav-text">' + esc(f.text) + '</div>' +
        '<div class="qqm-fav-actions">' +
          (f.chat_id ? '<a class="qqm-fav-act-btn" href="' + jumpHref + '" style="text-decoration:none">回到聊天</a>' : "") +
          '<button type="button" class="qqm-fav-act-btn" data-qqm-fcopy="' + f.id + '">复制</button>' +
          '<button type="button" class="qqm-fav-act-btn del" data-qqm-fdel="' + f.id + '">取消收藏</button>' +
        '</div>' +
      '</div>';
    }).join("");

    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-fcopy]"), function (b) {
      b.addEventListener("click", function () {
        var fid = Number(b.getAttribute("data-qqm-fcopy"));
        var item = ms.favorites.filter(function (x) { return Number(x.id) === fid; })[0];
        if (item) { copyFallback(item.text); toast("已复制收藏内容"); }
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-fdel]"), function (b) {
      b.addEventListener("click", function () {
        var fid = Number(b.getAttribute("data-qqm-fdel"));
        ms.favorites = ms.favorites.filter(function (x) { return Number(x.id) !== fid; });
        saveFavsLocal();
        updateMeDrawerCounts();
        paintFavoritesList();
        var h = host();
        if (h && h.api) h.api("/api/favorites/" + fid, { method: "DELETE" }).catch(function () {});
        toast("已移出收藏");
      });
    });
  }

  function toggleFavorite(payload, cb) {
    var h = host();
    if (!h || !h.api) { if (cb) cb(false); return; }
    h.api("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (d) {
      if (d && Array.isArray(d.items)) {
        ms.favorites = d.items;
        saveFavsLocal();
        updateMeDrawerCounts();
      }
      if (cb) cb(!!(d && d.favorited));
    }).catch(function () { if (cb) cb(false); });
  }

  function isFavoritedMsg(chatKind, chatId, msgId, text) {
    return ms.favorites.some(function (f) {
      if (f.chat_kind !== chatKind || Number(f.chat_id) !== Number(chatId)) return false;
      if (msgId && f.msg_id && String(f.msg_id) === String(msgId)) return true;
      return f.text === text;
    });
  }

  // -------------------- 5. 动态广场 / TA 的动态 / 我的动态 --------------------
  function coverStyleCSS() {
    if (ms.prefs.feed_cover_type === "image" && ms.prefs.feed_cover_img) {
      // 0.12.171：原来 url("...") 的双引号把 HTML 的 style="..." 属性提前截断，
      // 上传后封面一直是白的；改用单引号（data URL 里不含引号）。
      var coverImg = String(ms.prefs.feed_cover_img).replace(/'/g, "%27");
      return "background-image:url('" + coverImg + "');background-size:cover;background-position:center";
    }
    var found = FEED_COVER_PRESETS.filter(function (x) { return x.id === ms.prefs.feed_cover_id; })[0] || FEED_COVER_PRESETS[0];
    return "background:" + found.style;
  }

  function openCoverPickerSheet(onChange) {
    openSheet("自定义动态背景图",
      '<div class="qqm-sheet-card">从手机相册选一张图，或挑选内置风格封面。</div>' +
      '<input type="file" id="qqm-feed-cover-file" accept="image/*" style="display:none">' +
      '<button type="button" class="qqm-btn-primary" id="qqm-btn-upload-cover" style="width:100%">从本地相册上传图片</button>' +
      '<div class="qqm-cover-preset-grid">' +
        FEED_COVER_PRESETS.map(function (pr) {
          var act = ms.prefs.feed_cover_type !== "image" && (ms.prefs.feed_cover_id || "qq_sky") === pr.id;
          return '<button type="button" class="qqm-cover-preset-btn' + (act ? " active" : "") + '" data-qqm-cpreset="' + pr.id + '" style="background:' + pr.style + '">' + pr.name + '</button>';
        }).join("") +
      '</div>' +
      '<button type="button" class="qqm-btn-sec" id="qqm-btn-reset-cover" style="width:100%;height:calc(38 * var(--qqm-k));font-size:calc(13 * var(--qqm-k))">恢复默认封面</button>'
    );
    var fileInp = document.getElementById("qqm-feed-cover-file");
    document.getElementById("qqm-btn-upload-cover").addEventListener("click", function () { fileInp.click(); });
    fileInp.addEventListener("change", function () {
      var f = fileInp.files && fileInp.files[0];
      fileInp.value = "";
      if (!f) return;
      var applyCover = function (dataUrl) {
        patchPrefs({ feed_cover_type: "image", feed_cover_id: "custom", feed_cover_img: String(dataUrl || "") });
        closeSheet();
        if (onChange) onChange();
        toast("已更换动态封面");
      };
      var hs = host();
      if (hs && hs.compressImageFile) {
        // 手机原图常 >4MB：先压到 1600px webp 再传（api 的 body 上限 5.5MB）。
        hs.compressImageFile(f, 1600, false, 0.82).then(applyCover).catch(function (err) {
          toast((err && err.message) || "这张图没处理成功，换一张试试。", 4200);
        });
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { applyCover(reader.result || ""); };
      reader.readAsDataURL(f);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-cpreset]"), function (b) {
      b.addEventListener("click", function () {
        var pid = b.getAttribute("data-qqm-cpreset");
        patchPrefs({ feed_cover_type: "preset", feed_cover_id: pid, feed_cover_img: "" });
        closeSheet();
        if (onChange) onChange();
        toast("已切换封面");
      });
    });
    document.getElementById("qqm-btn-reset-cover").addEventListener("click", function () {
      patchPrefs({ feed_cover_type: "preset", feed_cover_id: "qq_sky", feed_cover_img: "" });
      closeSheet();
      if (onChange) onChange();
      toast("已恢复默认封面");
    });
  }

  function openPublishMomentSheet(desc, personaId, onPublished) {
    var draftImages = [];
    openSheet("发布新动态",
      '<div class="qqm-sheet-card">' + esc(desc) + '</div>' +
      '<textarea class="qqm-composer-textarea" id="qqm-moment-draft" placeholder="分享此刻的想法..."></textarea>' +
      '<input type="file" id="qqm-moment-files" accept="image/*" multiple style="display:none">' +
      '<div class="qqm-upload-grid" id="qqm-upload-grid"></div>' +
      '<button type="button" class="qqm-btn-primary" id="qqm-moment-submit" style="width:100%">发布</button>'
    );
    var fileInp = document.getElementById("qqm-moment-files");
    function paintGrid() {
      var grid = document.getElementById("qqm-upload-grid");
      if (!grid) return;
      grid.innerHTML = draftImages.map(function (src, i) {
        return '<div class="qqm-upload-thumb"><img src="' + src + '" alt="待上传图片">' +
          '<button type="button" class="qqm-upload-thumb-del" data-del-idx="' + i + '">✕</button></div>';
      }).join("") + (draftImages.length < 9
        ? '<button type="button" class="qqm-upload-add-tile" id="qqm-add-moment-img">' +
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>' +
            '<span>加图(' + draftImages.length + '/9)</span></button>'
        : "");
      Array.prototype.forEach.call(grid.querySelectorAll("[data-del-idx]"), function (b) {
        b.addEventListener("click", function () {
          draftImages.splice(Number(b.getAttribute("data-del-idx")), 1);
          paintGrid();
        });
      });
      var addBtn = document.getElementById("qqm-add-moment-img");
      if (addBtn) addBtn.addEventListener("click", function () { fileInp.click(); });
    }
    fileInp.addEventListener("change", function () {
      var files = Array.prototype.slice.call(fileInp.files || [], 0, 9 - draftImages.length);
      fileInp.value = "";
      files.forEach(function (f) {
        var r = new FileReader();
        r.onload = function () { draftImages.push(String(r.result || "")); paintGrid(); };
        r.readAsDataURL(f);
      });
    });
    paintGrid();
    document.getElementById("qqm-moment-submit").addEventListener("click", function () {
      var txt = (document.getElementById("qqm-moment-draft").value || "").trim();
      if (!txt && !draftImages.length) { toast("请先写点文字或上传图片"); return; }
      var h = host();
      var submitBtn = document.getElementById("qqm-moment-submit");
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中…";
      h.api("/api/moments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: txt, images: draftImages, persona_id: personaId || 0 })
      }).then(function (d) {
        closeSheet();
        if (onPublished) onPublished(d);
        toast(draftImages.length ? ("已发布图文动态（" + draftImages.length + " 张图）") : "已发布新动态");
      }).catch(function (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = "发布";
        toast((err && err.message) || "发布失败，请重试");
      });
    });
  }

  function momentPostHTML(p, allowDelete, album) {
    // album === true：我的动态（全是自己，全部走相册样式）
    // album === 数字：TA 的动态；只有这个 TA 自己发的帖子才隐藏头像/名字，
    // 关联角色和“我”发的帖子仍保留作者，不能把别人说的话算到 TA 头上。
    var hideHead = (album === true) ||
      (typeof album === "number" && p.author_type === "persona" && Number(p.persona_id) === album);
    var albumLook = !!album;
    var imgs = Array.isArray(p.images) ? p.images : [];
    var photoHtml = "";
    if (imgs.length === 1) {
      photoHtml = '<img class="qqm-moment-img-single" src="' + esc(imgs[0]) + '" alt="动态配图">';
    } else if (imgs.length > 1) {
      photoHtml = '<div class="qqm-moment-img-grid">' + imgs.map(function (s) { return '<img src="' + esc(s) + '" alt="动态配图">'; }).join("") + '</div>';
    }
    var likes = Array.isArray(p.likes) ? p.likes : [];
    var cms = Array.isArray(p.comments) ? p.comments : [];
    var social = (likes.length || cms.length) ?
      '<div class="qqm-moment-social">' +
        (likes.length ? '<div class="qqm-moment-likes' + (cms.length ? "" : " only") + '">♥ ' + esc(likes.join("、")) + '</div>' : "") +
        cms.map(function (c) {
          var rp = c.reply_to_name ? '<span class="qqm-moment-reply-to">回复 ' + esc(c.reply_to_name) + '：</span>' : "";
          var cAvatar = c.avatar ? '<span class="qqm-moment-comment-avatar">' +
            avatarInner(c.author_name || "我", c.avatar, (c.author_name || "我").slice(0, 1)) + '</span>' : "";
          return '<div class="qqm-moment-comment">' + cAvatar + '<div class="qqm-moment-comment-main"><strong>' +
            esc(c.author_name || "我") + '：</strong>' + rp + esc(c.text) + '</div>' +
            '<button type="button" class="qqm-moment-comment-reply" data-qqm-mcreply="' + c.id +
            '" data-qqm-mcpost="' + p.id + '" data-qqm-mcreplyname="' + esc(c.author_name || "我") + '">回复</button></div>';
        }).join("") +
      '</div>' : "";
    var replyName = (ms.activeCommentPostId === Number(p.id) && ms.activeReplyCommentId) ? ms.activeReplyName : "";
    var cmRow = ms.activeCommentPostId === Number(p.id) ?
      '<div class="qqm-moment-cm-row"><input class="qqm-moment-cm-input" id="qqm-cm-input" type="text" placeholder="' +
      (replyName ? "回复 " + esc(replyName) + "…" : "评论 " + esc(p.author_name) + "...") + '">' +
      '<button type="button" class="qqm-btn-sm" id="qqm-cm-send" style="border-radius:calc(8 * var(--qqm-k));padding:0 calc(12 * var(--qqm-k))">发送</button></div>' : "";
    var isMe = p.author_type === "me";
    var avStyle = isMe ? "background:linear-gradient(135deg,#0099ff,#38bdf8)" : "background:" + gradFor(p.author_name);
    var authorAttr = isMe ? 'data-qqm-jump="me"' : ('data-qqm-jump="' + p.persona_id + '"');
    var avatarHTML = hideHead ? "" :
      '<div class="qqm-moment-avatar" style="' + avStyle + '" ' + authorAttr + '>' + avatarInner(p.author_name, p.avatar, isMe ? "我" : p.author_name.slice(0, 1)) + '</div>';
    var headHTML = hideHead ? "" :
      '<div class="qqm-moment-head"><span class="qqm-moment-author" ' + authorAttr + '>' + esc(isMe ? meDisplayName() : p.author_name) + '</span>' +
        (p.tag ? '<span class="qqm-tag-pill">' + esc(p.tag) + '</span>' : "") + '</div>';
    var metaHTML = albumLook
      ? '<div class="qqm-moment-meta-row qqm-moment-meta-album">' +
          '<span class="qqm-moment-when">' + esc(relTime(p.created_at)) + '</span>' +
          '<button type="button" class="qqm-moment-more" data-qqm-mmore="' + p.id + '" aria-label="更多操作">••</button>' +
        '</div>'
      : '<div class="qqm-moment-meta-row"><span>' + esc((p.location || "跨领域") + " · " + relTime(p.created_at)) + '</span>' +
          '<div class="qqm-moment-ops">' +
            '<button type="button" class="qqm-moment-op-btn' + (p.liked_by_me ? " liked" : "") + '" data-qqm-mlike="' + p.id + '">' + (p.liked_by_me ? "♥ 已赞" : "♡ 赞") + '</button>' +
            '<button type="button" class="qqm-moment-op-btn" data-qqm-mcm="' + p.id + '">评论</button>' +
            (allowDelete && isMe ? '<button type="button" class="qqm-moment-op-btn" data-qqm-mdel="' + p.id + '" style="color:var(--qqm-unread)">删除</button>' : "") +
          '</div>' +
        '</div>';
    return '<article class="qqm-moment-post' + (hideHead ? ' qqm-moment-is-album' : '') + '">' +
      avatarHTML +
      '<div class="qqm-moment-body">' +
        headHTML +
        (p.text ? '<div class="qqm-moment-text">' + esc(p.text) + '</div>' : "") +
        photoHtml +
        metaHTML +
        social + cmRow +
      '</div>' +
    '</article>';
  }

  function wireMomentPosts(box, reloadFn, allowDelete) {
    var h = host();
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-jump]"), function (el) {
      el.addEventListener("click", function () {
        var j = el.getAttribute("data-qqm-jump");
        if (j === "me") location.hash = "#/my-moments";
        else if (Number(j) > 0) location.hash = "#/profile/" + j;
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-mlike]"), function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-qqm-mlike"));
        h.api("/api/moments/" + id + "/like", { method: "POST" }).then(function () { reloadFn(); }).catch(function () {});
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-mcm]"), function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-qqm-mcm"));
        ms.activeCommentPostId = ms.activeCommentPostId === id ? 0 : id;
        ms.activeReplyCommentId = 0;
        ms.activeReplyName = "";
        reloadFn(true);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-mcreply]"), function (b) {
      b.addEventListener("click", function () {
        ms.activeCommentPostId = Number(b.getAttribute("data-qqm-mcpost"));
        ms.activeReplyCommentId = Number(b.getAttribute("data-qqm-mcreply"));
        ms.activeReplyName = b.getAttribute("data-qqm-mcreplyname") || "";
        reloadFn(true);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-mdel]"), function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-qqm-mdel"));
        h.api("/api/moments/" + id, { method: "DELETE" }).then(function () {
          toast("已删除动态");
          reloadFn();
        }).catch(function () {});
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll("[data-qqm-mmore]"), function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-qqm-mmore"));
        var post = (ms.moments || []).filter(function (x) { return Number(x.id) === id; })[0];
        if (post) openMomentMenu(post, allowDelete, reloadFn);
      });
    });
    var sendBtn = document.getElementById("qqm-cm-send");
    if (sendBtn) sendBtn.addEventListener("click", function () {
      var inp = document.getElementById("qqm-cm-input");
      var txt = (inp && inp.value || "").trim();
      if (!txt) return;
      var pid = ms.activeCommentPostId;
      var payload = { text: txt };
      if (ms.activeReplyCommentId) payload.reply_to_comment_id = ms.activeReplyCommentId;
      h.api("/api/moments/" + pid + "/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function () {
        ms.activeCommentPostId = 0;
        ms.activeReplyCommentId = 0;
        ms.activeReplyName = "";
        toast("评论已发出");
        reloadFn();
      }).catch(function () {});
    });
  }

  function openMomentMenu(post, allowDelete, reloadFn) {
    var h = host();
    var liked = !!post.liked_by_me;
    var isMe = post.author_type === "me";
    openSheet("动态",
      '<div class="qqm-moment-act-menu">' +
        '<button type="button" class="qqm-moment-act" data-qqm-mact="like">' + (liked ? "取消赞" : "♡ 赞") + '</button>' +
        '<button type="button" class="qqm-moment-act" data-qqm-mact="comment">评论</button>' +
        (allowDelete && isMe ? '<button type="button" class="qqm-moment-act is-danger" data-qqm-mact="delete">删除</button>' : "") +
      '</div>');
    Array.prototype.forEach.call(document.querySelectorAll("#qqm-sheet-content [data-qqm-mact]"), function (btn) {
      btn.addEventListener("click", function () {
        var act = btn.getAttribute("data-qqm-mact");
        closeSheet();
        if (act === "like") {
          h.api("/api/moments/" + post.id + "/like", { method: "POST" }).then(function () { reloadFn(); }).catch(function () {});
        } else if (act === "comment") {
          ms.activeCommentPostId = Number(post.id);
          ms.activeReplyCommentId = 0;
          ms.activeReplyName = "";
          reloadFn(true);
        } else if (act === "delete") {
          h.api("/api/moments/" + post.id, { method: "DELETE" }).then(function () {
            toast("已删除动态");
            reloadFn();
          }).catch(function () {});
        }
      });
    });
  }

  function scheduleMomentsReload(loadFn, boxId) {
    if (ms._momentsSeedTimer) clearTimeout(ms._momentsSeedTimer);
    ms._momentsSeedTimer = setTimeout(function () {
      ms._momentsSeedTimer = 0;
      if (document.getElementById(boxId)) loadFn();
    }, 900);
  }

  function renderFeed(container) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    ms.lastMainTab = "feed";
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    var nick = displayNameOf(u);

    container.innerHTML =
      '<div class="qqm-root qqm-moments-wx"><section class="qqm-screen">' +
        '<header class="qqm-header">' +
          '<div class="qqm-hdr-left">' + meAvatarBtnHTML() + '</div>' +
          '<div class="qqm-hdr-actions">' +
            '<button type="button" class="qqm-icon-btn" id="qqm-btn-feed-post" aria-label="发动态">' +
              '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>' +
            '</button>' +
          '</div>' +
        '</header>' +
        '<div class="qqm-moments-scroll" id="qqm-feed-scroll"></div>' +
        bottomNavHTML("feed") +
      '</section></div>';

    bindMeBtns(container);
    var load = function (noFetch) {
      var box = document.getElementById("qqm-feed-scroll");
      if (!box) return;
      var paint = function (items) {
        box.innerHTML =
          '<div class="qqm-moments-cover is-tab-cover" id="qqm-feed-cover" style="' + coverStyleCSS() + ';cursor:pointer">' +
            '<div></div><div></div>' +
            '<div class="qqm-moments-cover-info" id="qqm-feed-me">' +
              '<span class="qqm-moments-cover-name" id="qqm-feed-name-edit" role="button" tabindex="0" title="点击修改名字">' + esc(meDisplayName()) + '</span>' +
              '<div class="qqm-moments-cover-avatar" style="background:linear-gradient(135deg,#0084e6,#0ea5e9)">' + avatarInner("我", u.avatar, "我") + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="qqm-moments-spacer"></div>' +
          '<div>' + (items.length ? items.map(function (p) { return momentPostHTML(p, false); }).join("") : '<div class="qqm-empty"><p class="qqm-empty-desc">还没有动态，点右上角相机发第一条吧</p></div>') + '</div>';
        document.getElementById("qqm-feed-cover").addEventListener("click", function () {
          openCoverPickerSheet(function () { load(true); });
        });
        document.getElementById("qqm-feed-me").addEventListener("click", function (ev) {
          ev.stopPropagation();
          location.hash = "#/my-moments";
        });
        var feedNameEdit = document.getElementById("qqm-feed-name-edit");
        if (feedNameEdit) feedNameEdit.addEventListener("click", function (ev) {
          ev.stopPropagation();
          openNameEditor(function () { load(); });
        });
        wireMomentPosts(box, load);
        var inp = document.getElementById("qqm-cm-input");
        if (inp) inp.focus();
      };
      if (noFetch) { paint(ms.moments); return; }
      h.api("/api/moments").then(function (d) {
        ms.moments = (d && d.items) || [];
        ms.momentsSeeding = !!(d && d.seeding);
        paint(ms.moments);
        if (ms.momentsSeeding) scheduleMomentsReload(load, "qqm-feed-scroll");
        else if ((ms.moments || []).some(function (x) { return x && (x.reaction_pending || x.comment_reply_pending); })) scheduleMomentsReload(load, "qqm-feed-scroll");
      }).catch(function () { paint(ms.moments); });
    };
    document.getElementById("qqm-btn-feed-post").addEventListener("click", function () {
      openPublishMomentSheet("发布后将展示在「动态」广场中，支持文字与最多 9 张配图。", 0, function () { load(); });
    });
    load();
  }

  function renderPersonaMoments(container, pid) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    var h = host();
    var p = ((h && h.getPersonas ? h.getPersonas() : []) || []).filter(function (x) { return Number(x.id) === Number(pid); })[0] || { id: pid, name: "角色" };
    container.innerHTML = '<div class="qqm-root qqm-moments-wx"><section class="qqm-screen"><div class="qqm-moments-scroll qqm-moments-album" id="qqm-pm-scroll"></div></section></div>';
    ms.momentAuto = null;
    var coverStyle = p.background_image
      ? "background-image:url('" + String(p.background_image).replace(/'/g, "%27") + "');background-size:cover;background-position:center"
      : "background:" + gradFor(p.name);
    var load = function (noFetch) {
      var box = document.getElementById("qqm-pm-scroll");
      if (!box) return;
      var paint = function (items) {
        var auto = ms.momentAuto || null;
        var autoLine = auto
          ? ("按 TA 的人设自动发朋友圈 · 约每 " + auto.cadence_hours + " 小时一条" +
             (auto.next_at ? " · 下次 " + futureTimeText(auto.next_at) : ""))
          : "按 TA 的人设自动发朋友圈";
        box.innerHTML =
          '<div class="qqm-moments-cover" style="' + coverStyle + '">' +
            '<button type="button" class="qqm-cover-btn" id="qqm-pm-back" aria-label="返回资料卡">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg></button>' +
            '<button type="button" class="qqm-cover-btn" id="qqm-pm-post" aria-label="发动态">' +
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>' +
            '<div class="qqm-moments-cover-info">' +
              '<span class="qqm-moments-cover-name">' + esc(p.name) + '的动态</span>' +
              '<div class="qqm-moments-cover-avatar" style="background:' + gradFor(p.name) + '">' + avatarInner(p.name, p.avatar, p.name.slice(0, 1)) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="qqm-moments-spacer"></div>' +
          '<div class="qqm-moment-ai-bar">' +
            '<div class="qqm-moment-auto-line" id="qqm-pm-auto">' + esc(autoLine) + '</div>' +
            '<button type="button" class="qqm-btn-sec" id="qqm-pm-ai">让 TA 发一条</button>' +
            '<label class="qqm-moment-ai-chk"><input type="checkbox" id="qqm-pm-ai-img"><span>配图</span></label>' +
          '</div>' +
          '<div>' + (items.length ? items.map(function (it) { return momentPostHTML(it, false, Number(pid)); }).join("") : '<div class="qqm-empty"><p class="qqm-empty-desc">' + (ms.momentsSeeding ? "TA 正在发动态… 稍等一下" : "暂时还没有动态，点右上角相机发一条吧") + '</p></div>') + '</div>';
        document.getElementById("qqm-pm-back").addEventListener("click", function () { location.hash = "#/profile/" + pid; });
        document.getElementById("qqm-pm-post").addEventListener("click", function () {
          openPublishMomentSheet("发布后将出现在「" + p.name + "的动态」中，TA 与关联角色都能看到并互动。", pid, function () { load(); });
        });
        var aiBtn = document.getElementById("qqm-pm-ai");
        if (aiBtn) aiBtn.addEventListener("click", function () {
          if (aiBtn.disabled) return;
          var imgChk = document.getElementById("qqm-pm-ai-img");
          aiBtn.disabled = true;
          aiBtn.textContent = "TA 正在想…";
          h.api("/api/personas/" + pid + "/moments/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ with_image: !!(imgChk && imgChk.checked) })
          }).then(function (d) {
            toast("TA 发了一条新动态" + ((d && d.image_error) ? "（配图失败，只发了文字）" : ""), 3200);
            load();
          }).catch(function (err) {
            aiBtn.disabled = false;
            aiBtn.textContent = "让 TA 发一条";
            toast((err && err.message) || "TA 这次没想好，稍后再试", 4200);
          });
        });
        wireMomentPosts(box, load, false);
        var inp = document.getElementById("qqm-cm-input");
        if (inp) inp.focus();
      };
      if (noFetch) { paint(ms.moments); return; }
      h.api("/api/moments?persona_id=" + pid).then(function (d) {
        ms.moments = (d && d.items) || [];
        ms.momentsSeeding = !!(d && d.seeding);
        ms.momentAuto = (d && d.auto) || null;
        paint(ms.moments);
        if (ms.momentsSeeding) scheduleMomentsReload(load, "qqm-pm-scroll");
        else if ((ms.moments || []).some(function (x) { return x && (x.reaction_pending || x.comment_reply_pending); })) scheduleMomentsReload(load, "qqm-pm-scroll");
      }).catch(function () { paint([]); });
    };
    load();
  }

  function renderMyMoments(container) {
    ensureGlobalOverlays();
    setShellClasses(true, true);
    var h = host();
    var u = (h && h.getUser ? h.getUser() : null) || {};
    container.innerHTML = '<div class="qqm-root qqm-moments-wx"><section class="qqm-screen"><div class="qqm-moments-scroll qqm-moments-album" id="qqm-mm-scroll"></div></section></div>';
    var load = function (noFetch) {
      var box = document.getElementById("qqm-mm-scroll");
      if (!box) return;
      var paint = function (items) {
        box.innerHTML =
          '<div class="qqm-moments-cover" style="' + coverStyleCSS() + '">' +
            '<button type="button" class="qqm-cover-btn" id="qqm-mm-back" aria-label="返回动态">' +
              '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 18 9 12 15 6"/></svg></button>' +
            '<button type="button" class="qqm-cover-btn" id="qqm-mm-post" aria-label="发动态">' +
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></button>' +
            '<div class="qqm-moments-cover-info">' +
              '<span class="qqm-moments-cover-name">我的动态</span>' +
              '<div class="qqm-moments-cover-avatar" style="background:linear-gradient(135deg,#0084e6,#0ea5e9)">' + avatarInner("我", u.avatar, "我") + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="qqm-moments-spacer"></div>' +
          '<div>' + (items.length ? items.map(function (it) { return momentPostHTML(it, true, true); }).join("") :
            '<div class="qqm-empty"><h3 class="qqm-empty-title">还没有发过动态</h3><p class="qqm-empty-desc">记录此刻的想法或配图，好友角色都能看到并互动</p>' +
            '<button type="button" class="qqm-btn-primary" id="qqm-mm-empty-post">发布第一条动态</button></div>') + '</div>';
        document.getElementById("qqm-mm-back").addEventListener("click", function () { location.hash = "#/feed"; });
        var doPost = function () {
          openPublishMomentSheet("发布后将同时展示在「我的动态」和「动态」广场中，支持文字与最多 9 张配图。", 0, function () { load(); });
        };
        document.getElementById("qqm-mm-post").addEventListener("click", doPost);
        var eb = document.getElementById("qqm-mm-empty-post");
        if (eb) eb.addEventListener("click", doPost);
        wireMomentPosts(box, load, true);
        var inp = document.getElementById("qqm-cm-input");
        if (inp) inp.focus();
      };
      if (noFetch) { paint(ms.moments); return; }
      h.api("/api/moments?mine=1").then(function (d) {
        ms.moments = (d && d.items) || [];
        ms.momentsSeeding = !!(d && d.seeding);
        paint(ms.moments);
        if (ms.momentsSeeding) scheduleMomentsReload(load, "qqm-mm-scroll");
        else if ((ms.moments || []).some(function (x) { return x && (x.reaction_pending || x.comment_reply_pending); })) scheduleMomentsReload(load, "qqm-mm-scroll");
      }).catch(function () { paint([]); });
    };
    load();
  }

  // -------------------- 6. 聊天页长按悬浮菜单（对方 2×4 / 己方 5 项） --------------------
  var _activeCtxCallback = null;

  function openMsgMenu(isSelf, anchorEl, onAction) {
    ensureGlobalOverlays();
    if (_chatDrawers) _chatDrawers.closeAll();
    if (_worldDrawers) _worldDrawers.closeAll();
    _activeCtxCallback = onAction;
    var menu = document.getElementById("qqm-msg-context-menu");
    menu.classList.toggle("self-menu", !!isSelf);
    var items = isSelf ? [
      ["copy", "复制", '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'],
      ["delete", "删除", '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>', true],
      ["multiselect", "多选", '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'],
      ["forward", "转发", '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'],
      ["fav", "收藏", '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>']
    ] : [
      ["copy", "复制", '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'],
      ["quote", "引用", '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'],
      ["delete", "删除", '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>', true],
      ["regen", "重新生成", '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'],
      ["translate", "翻译", '<path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>'],
      ["multiselect", "多选", '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'],
      ["forward", "转发", '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'],
      ["fav", "收藏", '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>']
    ];
    menu.innerHTML = items.map(function (it) {
      return '<button type="button" class="qqm-ctx-btn' + (it[3] ? " danger" : "") + '" data-qqm-mact="' + it[0] + '">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">' + it[2] + '</svg>' +
        '<span>' + it[1] + '</span></button>';
    }).join("");

    var rect = anchorEl.getBoundingClientRect();
    var mh = isSelf ? 72 : 128;
    var top = rect.top - mh - 8;
    if (top < 54) top = Math.min(window.innerHeight - mh - 24, rect.bottom + 8);
    menu.style.top = Math.max(54, top) + "px";
    document.getElementById("qqm-msg-menu-backdrop").classList.add("open");

    Array.prototype.forEach.call(menu.querySelectorAll("[data-qqm-mact]"), function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-qqm-mact");
        var cb = _activeCtxCallback;
        closeMsgMenu();
        if (cb) cb(act);
      });
    });
  }

  function closeMsgMenu() {
    _activeCtxCallback = null;
    var bd = document.getElementById("qqm-msg-menu-backdrop");
    if (bd) bd.classList.remove("open");
  }

  function openForwardSheet(messages, excludePersonaId) {
    var h = host();
    var personas = ((h && h.getPersonas ? h.getPersonas() : []) || []).filter(function (p) {
      return Number(p.id) !== Number(excludePersonaId || 0);
    }).slice(0, 8);
    openSheet("转发 " + messages.length + " 条消息给",
      '<div class="qqm-settings-group">' +
        (personas.length ? personas.map(function (p) {
          return '<button type="button" class="qqm-settings-row" data-qqm-fwd="' + p.id + '">' +
            '<span class="qqm-settings-left"><span class="qqm-avatar qqm-avatar-sm" style="background:' + gradFor(p.name) + '">' + avatarInner(p.name, p.avatar, p.name.slice(0, 1)) + '</span><span>' + esc(p.name) + '</span></span>' +
            '<span class="qqm-settings-right">复制并跳转 ›</span></button>';
        }).join("") : '<div class="qqm-sheet-card">暂无其他可转发角色。</div>') +
      '</div>'
    );
    var combined = messages.map(function (t) { return "[转发] " + t; }).join("\n");
    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-fwd]"), function (b) {
      b.addEventListener("click", function () {
        var targetId = Number(b.getAttribute("data-qqm-fwd"));
        copyFallback(combined);
        closeSheet();
        markThreadOpened(threadKey("persona", targetId));
        toast("已复制转发内容，跳转后可直接粘贴发送");
        location.hash = "#/chat/" + targetId;
      });
    });
  }

  // -------------------- 7. 表情库 & + 抽屉通用构造器 --------------------
  function createComposerDrawers(opts) {
    // opts: { inputEl, containerEl, actions: { image, scene, phone, memory, model, card, translate, regen } }
    var quoteBar = document.createElement("div");
    quoteBar.className = "qqm-quote-bar";
    quoteBar.innerHTML = '<div class="qqm-quote-bar-text"></div><button type="button" class="qqm-quote-bar-close" aria-label="取消引用">✕</button>';

    var emojiDrawer = document.createElement("div");
    emojiDrawer.className = "qqm-emoji-drawer";
    emojiDrawer.innerHTML =
      '<div class="qqm-emoji-tabs">' +
        [["common", "常用表情"], ["mood", "情绪氛围"], ["gesture", "手势与生活"]].map(function (t) {
          return '<button type="button" class="qqm-emoji-tab' + (ms.emojiCat === t[0] ? " active" : "") + '" data-qqm-ecat="' + t[0] + '">' + t[1] + '</button>';
        }).join("") +
      '</div>' +
      '<div class="qqm-emoji-grid"></div>' +
      '<div class="qqm-emoji-footer"><span>点击表情插入输入框</span><button type="button" class="qqm-emoji-del-btn">⌫ 删除</button></div>';

    var plusDrawer = document.createElement("div");
    plusDrawer.className = "qqm-plus-drawer";
    var tiles = [
      ["image", "发图片", '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>'],
      ["scene", "场景插画", '<path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8 5.8 21.3l2.4-7.4L2 9.4h7.6z"/>'],
      ["phone", opts.isWorld ? "共享世界书" : "TA的小手机", '<rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="11" y1="18" x2="13" y2="18"/>'],
      ["memory", "共同记录", '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'],
      ["model", "切换模型", '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/>'],
      ["card", opts.isWorld ? "世界成员" : "角色卡", '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M15 9h3M15 13h3M6 16c1-1.5 5-1.5 6 0"/>'],
      ["translate", "自动翻译", '<path d="M5 8l6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>'],
      ["regen", "重新生成", '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>']
    ];
    plusDrawer.innerHTML = tiles.map(function (t) {
      return '<button type="button" class="qqm-drawer-tile" data-qqm-dact="' + t[0] + '">' +
        '<span class="qqm-drawer-icon"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">' + t[2] + '</svg></span>' +
        '<span>' + t[1] + '</span></button>';
    }).join("");

    var paintEmoji = function () {
      var grid = emojiDrawer.querySelector(".qqm-emoji-grid");
      var list = EMOJI_LIBRARY[ms.emojiCat] || EMOJI_LIBRARY.common;
      grid.innerHTML = list.map(function (e) { return '<button type="button" class="qqm-emoji-btn">' + e + '</button>'; }).join("");
      Array.prototype.forEach.call(grid.querySelectorAll(".qqm-emoji-btn"), function (b) {
        b.addEventListener("click", function () {
          var inp = opts.inputEl();
          if (!inp) return;
          inp.value = (inp.value || "") + b.textContent;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          inp.focus();
        });
      });
    };

    Array.prototype.forEach.call(emojiDrawer.querySelectorAll("[data-qqm-ecat]"), function (t) {
      t.addEventListener("click", function () {
        ms.emojiCat = t.getAttribute("data-qqm-ecat");
        Array.prototype.forEach.call(emojiDrawer.querySelectorAll("[data-qqm-ecat]"), function (x) {
          x.classList.toggle("active", x === t);
        });
        paintEmoji();
      });
    });
    emojiDrawer.querySelector(".qqm-emoji-del-btn").addEventListener("click", function () {
      var inp = opts.inputEl();
      if (!inp) return;
      var chars = Array.from(inp.value || "");
      chars.pop();
      inp.value = chars.join("");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.focus();
    });

    Array.prototype.forEach.call(plusDrawer.querySelectorAll("[data-qqm-dact]"), function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-qqm-dact");
        plusDrawer.classList.remove("open");
        if (opts.onAction) opts.onAction(act);
      });
    });

    quoteBar.querySelector(".qqm-quote-bar-close").addEventListener("click", function () {
      ms.activeQuote = null;
      quoteBar.classList.remove("open");
    });

    return {
      quoteBar: quoteBar,
      emojiDrawer: emojiDrawer,
      plusDrawer: plusDrawer,
      toggleEmoji: function () {
        var opening = !emojiDrawer.classList.contains("open");
        plusDrawer.classList.remove("open");
        emojiDrawer.classList.toggle("open", opening);
        if (opening) paintEmoji();
      },
      togglePlus: function () {
        var opening = !plusDrawer.classList.contains("open");
        emojiDrawer.classList.remove("open");
        plusDrawer.classList.toggle("open", opening);
      },
      closeAll: function () {
        emojiDrawer.classList.remove("open");
        plusDrawer.classList.remove("open");
      },
      setQuote: function (sender, text) {
        ms.activeQuote = { sender: sender, text: text };
        quoteBar.querySelector(".qqm-quote-bar-text").textContent = "回复 " + sender + "：" + text;
        quoteBar.classList.add("open");
        var inp = opts.inputEl();
        if (inp) inp.focus();
      },
      consumeQuote: function () {
        var q = ms.activeQuote;
        ms.activeQuote = null;
        quoteBar.classList.remove("open");
        return q;
      }
    };
  }

  // -------------------- 8. 1v1 聊天页增强 --------------------
  var _chatDrawers = null;

  function enhanceChatView(chat) {
    if (!isMobile() || !chat || !chat.persona) return;
    ensureGlobalOverlays();
    setShellClasses(true, true);
    markThreadOpened(threadKey("persona", chat.personaId));
    applyThemeVars();

    var dock = document.querySelector(".sq-app.is-chat .composer-dock");
    var form = document.getElementById("composer");
    var ta = document.getElementById("chat-input");
    var moreBtn = document.getElementById("chat-more-btn");
    if (!dock || !form || !ta || form.__qqmEnhanced) return;
    form.__qqmEnhanced = true;

    _chatDrawers = createComposerDrawers({
      isWorld: false,
      inputEl: function () { return document.getElementById("chat-input"); },
      onAction: function (act) {
        var h = host();
        if (act === "image") { var bi = document.getElementById("composer-image-btn"); if (bi) bi.click(); }
        else if (act === "scene") { if (h && h.openImageDialog) h.openImageDialog(); }
        else if (act === "phone") { location.hash = "#/phone/" + chat.personaId; }
        else if (act === "memory") { location.hash = "#/memory/" + chat.personaId; }
        else if (act === "model") { if (h && h.openModelDialog) h.openModelDialog(); }
        else if (act === "card") { if (h && h.openCardDialog) h.openCardDialog(); }
        else if (act === "translate") { if (h && h.toggleTranslate) h.toggleTranslate(); }
        else if (act === "regen") {
          var msgs = chat.messages || [];
          for (var i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i].role === "assistant" && msgs[i].id && h && h.regenerateMessage) {
              h.regenerateMessage(msgs[i]); return;
            }
          }
          toast("还没有可重新生成的回复");
        }
      }
    });

    dock.insertBefore(_chatDrawers.quoteBar, form);
    dock.appendChild(_chatDrawers.emojiDrawer);
    dock.appendChild(_chatDrawers.plusDrawer);

    var emojiBtn = document.createElement("button");
    emojiBtn.type = "button";
    emojiBtn.className = "qqm-inline-bar-btn";
    emojiBtn.id = "qqm-chat-emoji-btn";
    emojiBtn.setAttribute("aria-label", "表情库");
    emojiBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>';

    var plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "qqm-inline-bar-btn";
    plusBtn.id = "qqm-chat-plus-btn";
    plusBtn.setAttribute("aria-label", "更多功能");
    plusBtn.innerHTML = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>';

    var sendBtn = document.createElement("button");
    sendBtn.type = "submit";
    sendBtn.className = "qqm-inline-send-btn";
    sendBtn.id = "qqm-chat-send-btn";
    sendBtn.textContent = "发送";

    form.insertBefore(emojiBtn, ta);
    form.appendChild(plusBtn);
    form.appendChild(sendBtn);

    emojiBtn.addEventListener("click", function () { _chatDrawers.toggleEmoji(); });
    plusBtn.addEventListener("click", function () { _chatDrawers.togglePlus(); });

    // Override ··· button on mobile to open QQ Chat Settings overlay
    if (moreBtn && !moreBtn.__qqmBound) {
      moreBtn.__qqmBound = true;
      moreBtn.addEventListener("click", function (ev) {
        if (!isMobile()) return;
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        if (_chatDrawers) _chatDrawers.closeAll();
        openChatSettingsOverlay(chat);
      }, true);
    }

    // Bind swipe-to-quote + long-press on messages thread
    bindChatThreadGestures(chat);
    decorateChatMessages(chat);
  }

  function consumeActiveQuoteForSend(text) {
    if (!isMobile() || !_chatDrawers) return text;
    var q = _chatDrawers.consumeQuote();
    if (!q) return text;
    var shortQ = String(q.text || "").replace(/\s+/g, " ").slice(0, 80);
    return "> 回复 " + q.sender + "：" + shortQ + "\n" + text;
  }

  function decorateChatMessages(chat) {
    if (!isMobile() || !chat) return;
    var thread = document.getElementById("chat-thread");
    if (!thread) return;
    if (!thread.querySelector(".qqm-chat-hint") && (chat.messages || []).length) {
      var hint = document.createElement("div");
      hint.className = "qqm-chat-hint";
      hint.textContent = "对方消息左滑引用 · 长按双方气泡唤出菜单";
      thread.insertBefore(hint, thread.firstChild);
    }
    Array.prototype.forEach.call(thread.querySelectorAll(".msg"), function (el) {
      var id = el.getAttribute("data-id");
      if (!id) return;
      var msg = (chat.messages || []).filter(function (m) { return String(m.id) === String(id); })[0];
      if (!msg) return;
      var bubble = el.querySelector(".msg-text");
      if (!bubble) return;
      var raw = String(msg.content || "");
      var favOn = isFavoritedMsg("persona", chat.personaId, msg.id, raw);
      var oldFav = bubble.querySelector(".qqm-bubble-fav-tag");
      if (favOn && !oldFav) {
        var ft = document.createElement("div");
        ft.className = "qqm-bubble-fav-tag";
        ft.textContent = "★ 已收藏";
        bubble.appendChild(ft);
      } else if (!favOn && oldFav) {
        oldFav.remove();
      }
      var transText = ms.translatedMap["p:" + id] || "";
      var oldTr = bubble.querySelector(".qqm-bubble-trans");
      if (transText && !oldTr) {
        var tr = document.createElement("div");
        tr.className = "qqm-bubble-trans";
        tr.textContent = transText;
        bubble.appendChild(tr);
      } else if (!transText && oldTr) {
        oldTr.remove();
      }
      if (el.classList.contains("msg-a") && !el.querySelector(".msg-swipe-badge")) {
        var badge = document.createElement("div");
        badge.className = "msg-swipe-badge";
        badge.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
        el.appendChild(badge);
      }
    });
  }

  function bindChatThreadGestures(chat) {
    var thread = document.getElementById("chat-thread");
    if (!thread || thread.__qqmGestures) return;
    thread.__qqmGestures = true;
    var h = host();
    var sx = 0, sy = 0, offset = 0, tracking = false, swiped = false, lockX = false, lpTimer = 0;
    var targetMsg = null, targetBody = null, targetBadge = null;

    function clearLP() { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } }

    function runAction(act, msgObj, el) {
      var senderName = msgObj.role === "user" ? "我" : (chat.persona.name || "角色");
      var plain = h && h.messageDisplayText ? h.messageDisplayText(msgObj) : (msgObj.content || "");
      if (act === "copy") { copyFallback(plain); toast("已复制消息"); }
      else if (act === "quote") { if (_chatDrawers) _chatDrawers.setQuote(senderName, plain); toast("已引用该消息"); }
      else if (act === "delete") {
        if (h && h.confirmAndDeleteMessage) h.confirmAndDeleteMessage(msgObj.id);
      } else if (act === "regen") {
        if (h && h.regenerateMessage) h.regenerateMessage(msgObj);
      } else if (act === "translate") {
        var tk = "p:" + msgObj.id;
        if (ms.translatedMap[tk]) {
          delete ms.translatedMap[tk];
          toast("已收起译文");
        } else {
          ms.translatedMap[tk] = "[译文] " + plain.slice(0, 180) + (plain.length > 180 ? "…" : "") + " (Translated preview)";
          toast("已翻译该条消息");
        }
        decorateChatMessages(chat);
      } else if (act === "multiselect") {
        if (h && h.startSelection) h.startSelection(msgObj.id);
      } else if (act === "forward") {
        openForwardSheet([plain], chat.personaId);
      } else if (act === "fav") {
        toggleFavorite({
          chat_kind: "persona", chat_id: chat.personaId, chat_name: chat.persona.name || "",
          msg_id: String(msgObj.id || ""), role: msgObj.role === "user" ? "user" : "assistant",
          sender_name: senderName, text: String(msgObj.content || plain).slice(0, 4000)
        }, function (favNow) {
          decorateChatMessages(chat);
          toast(favNow ? "已加入「我的收藏」" : "已取消收藏");
        });
      }
    }

    function onStart(el, x, y) {
      if (!isMobile() || chat.streaming || chat.selecting) return;
      var id = el.getAttribute("data-id");
      if (!id) return;
      targetMsg = el;
      targetBody = el.querySelector(".msg-body") || el.querySelector(".msg-text");
      targetBadge = el.querySelector(".msg-swipe-badge");
      sx = x; sy = y; offset = 0; tracking = true; swiped = false; lockX = false;
      clearLP();
      lpTimer = setTimeout(function () {
        if (tracking && !swiped) {
          tracking = false;
          var msgObj = (chat.messages || []).filter(function (m) { return String(m.id) === String(id); })[0];
          if (msgObj) {
            openMsgMenu(msgObj.role === "user", el.querySelector(".msg-text") || el, function (act) {
              runAction(act, msgObj, el);
            });
          }
        }
      }, 420);
    }

    function onMove(x, y, ev) {
      if (!tracking || !targetMsg) return;
      var dx = x - sx, dy = y - sy;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) clearLP();
      if (!targetMsg.classList.contains("msg-a")) return;
      if (!lockX) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
        if (dx < -6) { lockX = true; if (targetBody) targetBody.style.transition = "none"; }
        else return;
      }
      if (ev && ev.cancelable) ev.preventDefault();
      swiped = true;
      offset = Math.max(-58, Math.min(0, dx * 0.72));
      if (targetBody) targetBody.style.transform = "translateX(" + offset + "px)";
      if (targetBadge) {
        var prog = Math.min(1, Math.abs(offset) / 34);
        targetBadge.style.opacity = String(prog);
        targetBadge.style.transform = "translateY(-50%) scale(" + (0.65 + prog * 0.35) + ")";
        targetBadge.classList.toggle("ready", Math.abs(offset) >= 34);
      }
    }

    function onEnd() {
      clearLP();
      if (!tracking || !targetMsg) { tracking = false; return; }
      var shouldQuote = swiped && Math.abs(offset) >= 34 && targetMsg.classList.contains("msg-a");
      var id = targetMsg.getAttribute("data-id");
      if (targetBody) {
        targetBody.style.transition = "transform 0.28s cubic-bezier(0.22, 1.35, 0.36, 1)";
        targetBody.style.transform = "translateX(0px)";
      }
      if (targetBadge) {
        targetBadge.style.opacity = "0";
        targetBadge.style.transform = "translateY(-50%) scale(0.6)";
        targetBadge.classList.remove("ready");
      }
      tracking = false;
      if (shouldQuote) {
        var msgObj = (chat.messages || []).filter(function (m) { return String(m.id) === String(id); })[0];
        if (msgObj && _chatDrawers) {
          var plain = h && h.messageDisplayText ? h.messageDisplayText(msgObj) : (msgObj.content || "");
          _chatDrawers.setQuote(chat.persona.name || "角色", plain);
          toast("已引用该消息");
        }
      }
      targetMsg = null;
    }

    thread.addEventListener("touchstart", function (e) {
      if (e.target.closest && e.target.closest("a, button")) return;
      var msg = e.target.closest && e.target.closest(".msg");
      if (msg) onStart(msg, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    thread.addEventListener("touchmove", function (e) { onMove(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
    thread.addEventListener("touchend", onEnd);
    thread.addEventListener("touchcancel", onEnd);

    thread.addEventListener("mousedown", function (e) {
      if (e.button !== 0 || (e.target.closest && e.target.closest("a, button"))) return;
      var msg = e.target.closest && e.target.closest(".msg");
      if (!msg) return;
      onStart(msg, e.clientX, e.clientY);
      var mm = function (ev) { onMove(ev.clientX, ev.clientY, ev); };
      var mu = function () { window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu); onEnd(); };
      window.addEventListener("mousemove", mm);
      window.addEventListener("mouseup", mu);
    });

    thread.addEventListener("contextmenu", function (e) {
      if (!isMobile() || chat.streaming || chat.selecting) return;
      var msg = e.target.closest && e.target.closest(".msg");
      if (!msg || !msg.dataset.id) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      var msgObj = (chat.messages || []).filter(function (m) { return String(m.id) === String(msg.dataset.id); })[0];
      if (msgObj) {
        openMsgMenu(msgObj.role === "user", msg.querySelector(".msg-text") || msg, function (act) {
          runAction(act, msgObj, msg);
        });
      }
    }, true);
  }

  function openChatSettingsOverlay(chat) {
    ensureGlobalOverlays();
    var h = host();
    var p = chat.persona || {};
    var k = threadKey("persona", chat.personaId);
    var isPinned = !!(ms.prefs.pinned_chats && ms.prefs.pinned_chats[k]);
    var isMuted = !!(ms.prefs.muted_chats && ms.prefs.muted_chats[k]);
    var isTransOff = h && h.languageConversionDisabled ? h.languageConversionDisabled() : false;
    var modelLabel = h && h.modelDisplayName ? h.modelDisplayName(p.chat_model) : (p.chat_model || "默认");
    var avatarUrl = (p.appearance && p.appearance.avatar) || "";

    var old = document.getElementById("qqm-cs-overlay");
    if (old) old.remove();
    var ov = document.createElement("div");
    ov.id = "qqm-cs-overlay";
    ov.className = "qqm-cs-overlay";
    ov.innerHTML =
      '<header class="qqm-header">' +
        '<div class="qqm-hdr-left"><button type="button" class="qqm-icon-btn" id="qqm-cs-back" aria-label="返回聊天">' +
          '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="15 18 9 12 15 6"/></svg></button></div>' +
        '<div class="qqm-hdr-center"><div class="qqm-hdr-title">聊天设置</div></div>' +
        '<div class="qqm-hdr-actions"></div>' +
      '</header>' +
      '<div class="qqm-cs-body">' +
        '<button type="button" class="qqm-cs-profile-card" id="qqm-cs-profile">' +
          '<div style="display:flex;align-items:center;gap:calc(12 * var(--qqm-k));min-width:0">' +
            '<span class="qqm-avatar-online"><span class="qqm-avatar qqm-avatar-md" style="background:' + gradFor(p.name) + '">' + avatarInner(p.name, avatarUrl, (p.name || "友").slice(0, 1)) + '</span></span>' +
            '<div style="min-width:0"><div style="font-size:calc(15 * var(--qqm-k));font-weight:600;color:var(--qqm-ink)">' + esc(p.name) + '</div>' +
              '<div style="font-size:calc(12 * var(--qqm-k));color:var(--qqm-ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc((p.card && p.card.tagline) || "查看角色资料卡与设定") + '</div></div>' +
          '</div>' +
          '<span class="qqm-settings-right">角色卡 ›</span>' +
        '</button>' +
        '<div class="qqm-settings-group">' +
          '<a class="qqm-settings-row" href="#/memory/' + chat.personaId + '" id="qqm-cs-mem"><span>查找聊天记录 / 共同记录</span><span class="qqm-settings-right">查看 ›</span></a>' +
          '<a class="qqm-settings-row" href="#/phone/' + chat.personaId + '" id="qqm-cs-phone"><span>TA 的小手机</span><span class="qqm-settings-right">进入 ›</span></a>' +
          '<button type="button" class="qqm-settings-row" id="qqm-cs-model"><span>当前对话模型</span><span class="qqm-settings-right">' + esc(modelLabel) + ' ›</span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-cs-pin"><span>置顶聊天</span><span class="qqm-switch' + (isPinned ? " on" : "") + '"></span></button>' +
          '<button type="button" class="qqm-settings-row" id="qqm-cs-mute"><span>消息免打扰</span><span class="qqm-switch' + (isMuted ? " on" : "") + '"></span></button>' +
          '<button type="button" class="qqm-settings-row" id="qqm-cs-trans"><span>自动翻译</span><span class="qqm-switch' + (!isTransOff ? " on" : "") + '"></span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-cs-bg"><span>聊天背景与气泡</span><span class="qqm-settings-right">' + esc(ms.prefs.bubble_name || "QQ 经典蓝") + ' ›</span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row qqm-danger-text" id="qqm-cs-clear">清空聊天记录</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    document.getElementById("qqm-cs-back").addEventListener("click", function () { ov.remove(); });
    document.getElementById("qqm-cs-profile").addEventListener("click", function () { ov.remove(); location.hash = "#/profile/" + chat.personaId; });
    ["qqm-cs-mem", "qqm-cs-phone"].forEach(function (id) {
      document.getElementById(id).addEventListener("click", function () { ov.remove(); });
    });
    document.getElementById("qqm-cs-model").addEventListener("click", function () {
      ov.remove();
      if (h && h.openModelDialog) h.openModelDialog();
    });
    document.getElementById("qqm-cs-pin").addEventListener("click", function () {
      var pinned = Object.assign({}, ms.prefs.pinned_chats || {});
      pinned[k] = !pinned[k];
      patchPrefs({ pinned_chats: pinned });
      toast(pinned[k] ? "已置顶该聊天" : "已取消置顶");
      openChatSettingsOverlay(chat);
    });
    document.getElementById("qqm-cs-mute").addEventListener("click", function () {
      var muted = Object.assign({}, ms.prefs.muted_chats || {});
      muted[k] = !muted[k];
      patchPrefs({ muted_chats: muted });
      toast(muted[k] ? "已开启消息免打扰" : "已关闭消息免打扰");
      openChatSettingsOverlay(chat);
    });
    document.getElementById("qqm-cs-trans").addEventListener("click", function () {
      if (h && h.toggleTranslate) h.toggleTranslate();
      setTimeout(function () { openChatSettingsOverlay(chat); }, 150);
    });
    document.getElementById("qqm-cs-bg").addEventListener("click", function () {
      openAppearanceSheet(function () { applyThemeVars(); });
    });
    document.getElementById("qqm-cs-clear").addEventListener("click", function () {
      openSheet("确认清空聊天记录？",
        '<div class="qqm-sheet-card">清空后仅重置当前对话记录，不会删除「' + esc(p.name) + '」的联系人与角色卡。</div>' +
        '<button type="button" class="qqm-btn-primary" id="qqm-cs-clear-ok" style="width:100%;background:var(--qqm-unread)">确认清空</button>'
      );
      document.getElementById("qqm-cs-clear-ok").addEventListener("click", function () {
        closeSheet();
        var ids = (chat.messages || []).map(function (m) { return m.id; }).filter(Boolean);
        if (!ids.length) { toast("当前没有可清空的消息"); return; }
        if (h && h.deleteMessages) h.deleteMessages(ids);
        ov.remove();
        toast("已清空聊天记录");
      });
    });
  }

  // -------------------- 9. 1vN 多人世界群聊手机端增强 --------------------
  var _worldDrawers = null;

  function enhanceWorldStage(ws, callbacks) {
    if (!isMobile()) return;
    ensureGlobalOverlays();
    setShellClasses(true, true);
    if (ws.worldId) markThreadOpened(threadKey("world", ws.worldId));
    applyThemeVars();

    var head = document.querySelector(".kyw-root .kys-head");
    var form = document.getElementById("kyw-stage-form");
    var inp = document.getElementById("kyw-stage-input");
    var feed = document.getElementById("kyw-stage-feed");
    if (!head || !form || !inp || form.__qqmWorldEnhanced) return;
    form.__qqmWorldEnhanced = true;

    // Add QQ ··· button on right of 1vN header
    if (!head.querySelector(".kys-qqm-more-btn")) {
      var mbtn = document.createElement("button");
      mbtn.type = "button";
      mbtn.className = "kys-qqm-more-btn";
      mbtn.setAttribute("aria-label", "群聊设置");
      mbtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/></svg>';
      head.appendChild(mbtn);
      mbtn.addEventListener("click", function () { openWorldSettingsOverlay(ws, callbacks); });
    }

    // Wrap composer with drawers + multi-select bar
    var wrap = document.createElement("div");
    wrap.className = "kys-composer-wrap";
    form.parentNode.insertBefore(wrap, form);
    wrap.appendChild(form);

    _worldDrawers = createComposerDrawers({
      isWorld: true,
      inputEl: function () { return document.getElementById("kyw-stage-input"); },
      onAction: function (act) {
        if (act === "image") toast("多人世界暂不支持直接发图，可前往 1v1 私聊发送");
        else if (act === "scene") { location.hash = "#/world/" + ws.worldId + "?step=3"; }
        else if (act === "phone") {
          var books = ws.books || [];
          openSheet("共享世界书 · " + (ws.worldName || ""),
            books.length ? books.map(function (b) { return '<div class="qqm-sheet-card"><strong>' + esc(b.name) + '</strong>' + esc(String(b.text || "").slice(0, 260)) + '</div>'; }).join("") :
              '<div class="qqm-sheet-card">当前世界书内容已加载在后台。</div>'
          );
        } else if (act === "memory") {
          openSheet("共同记录 · 在场角色",
            (ws.chars || []).map(function (c) {
              return '<div class="qqm-sheet-card"><strong>' + esc(c.name) + ' · 好感 ' + (c.aff || 30) + '/100</strong>' + esc(c.role || "") + '</div>';
            }).join("")
          );
        } else if (act === "model") {
          openWorldModelSheet(ws, callbacks);
        } else if (act === "card") {
          openWorldSettingsOverlay(ws, callbacks);
        } else if (act === "translate") {
          toast("已切换翻译预览");
        } else if (act === "regen") {
          toast("1vN 群聊请直接发送新消息继续推进");
        }
      }
    });

    wrap.insertBefore(_worldDrawers.quoteBar, form);
    wrap.appendChild(_worldDrawers.emojiDrawer);
    wrap.appendChild(_worldDrawers.plusDrawer);

    var emojiBtn = document.createElement("button");
    emojiBtn.type = "button";
    emojiBtn.className = "qqm-inline-bar-btn";
    emojiBtn.setAttribute("aria-label", "表情库");
    emojiBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>';

    var plusBtn = document.createElement("button");
    plusBtn.type = "button";
    plusBtn.className = "qqm-inline-bar-btn";
    plusBtn.setAttribute("aria-label", "更多功能");
    plusBtn.innerHTML = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>';

    form.insertBefore(emojiBtn, inp);
    form.insertBefore(plusBtn, form.querySelector(".kys-send"));
    emojiBtn.addEventListener("click", function () { _worldDrawers.toggleEmoji(); });
    plusBtn.addEventListener("click", function () { _worldDrawers.togglePlus(); });

    // Multi-select bar for 1vN
    var mbar = document.createElement("div");
    mbar.className = "kys-multi-bar";
    mbar.hidden = true;
    mbar.innerHTML = '<span id="qqm-wm-count" style="font-size:calc(12 * var(--qqm-k));color:var(--qqm-ink-2)">已选 0 条</span>' +
      '<div style="display:flex;gap:calc(6 * var(--qqm-k))">' +
        '<button type="button" class="qqm-fav-act-btn" id="qqm-wm-fwd">转发</button>' +
        '<button type="button" class="qqm-fav-act-btn" id="qqm-wm-fav">收藏</button>' +
        '<button type="button" class="qqm-fav-act-btn del" id="qqm-wm-del">删除</button>' +
        '<button type="button" class="qqm-fav-act-btn" id="qqm-wm-cancel">取消</button>' +
      '</div>';
    wrap.appendChild(mbar);

    if (feed && !feed.__qqmWorldGestures) {
      feed.__qqmWorldGestures = true;
      bindWorldGestures(feed, ws, mbar, form, callbacks);
    }
  }

  function consumeWorldQuote(text) {
    if (!isMobile() || !_worldDrawers) return text;
    var q = _worldDrawers.consumeQuote();
    if (!q) return text;
    return "> 回复 " + q.sender + "：" + String(q.text || "").replace(/\s+/g, " ").slice(0, 80) + "\n" + text;
  }

  function bindWorldGestures(feed, ws, mbar, form, callbacks) {
    var sx = 0, sy = 0, offset = 0, tracking = false, swiped = false, lockX = false, lpTimer = 0;
    var targetEl = null, targetIdx = -1;
    function clearLP() { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } }

    function syncMultiBar() {
      var keys = Object.keys(ms.worldSelected).filter(function (k) { return ms.worldSelected[k]; });
      mbar.hidden = !ms.worldMultiMode;
      form.style.display = ms.worldMultiMode ? "none" : "";
      var ce = document.getElementById("qqm-wm-count");
      if (ce) ce.textContent = "已选 " + keys.length + " 条";
      Array.prototype.forEach.call(feed.querySelectorAll(".msg"), function (m, i) {
        m.classList.toggle("is-selected", !!ms.worldSelected[i]);
      });
    }

    document.getElementById("qqm-wm-cancel").addEventListener("click", function () {
      ms.worldMultiMode = false; ms.worldSelected = {}; syncMultiBar();
    });
    document.getElementById("qqm-wm-del").addEventListener("click", function () {
      var idxs = Object.keys(ms.worldSelected).filter(function (k) { return ms.worldSelected[k]; }).map(Number).sort(function (a, b) { return b - a; });
      idxs.forEach(function (i) { if (ws.messages[i]) ws.messages.splice(i, 1); });
      ms.worldMultiMode = false; ms.worldSelected = {}; syncMultiBar();
      if (callbacks && callbacks.repaint) callbacks.repaint();
      toast("已移除 " + idxs.length + " 条展示消息");
    });
    document.getElementById("qqm-wm-fwd").addEventListener("click", function () {
      var texts = Object.keys(ms.worldSelected).filter(function (k) { return ms.worldSelected[k]; }).map(Number).sort(function (a, b) { return a - b; })
        .map(function (i) { return (ws.messages[i] && ws.messages[i].text) || ""; }).filter(Boolean);
      if (texts.length) openForwardSheet(texts, 0);
      ms.worldMultiMode = false; ms.worldSelected = {}; syncMultiBar();
    });
    document.getElementById("qqm-wm-fav").addEventListener("click", function () {
      var idxs = Object.keys(ms.worldSelected).filter(function (k) { return ms.worldSelected[k]; }).map(Number);
      var cnt = 0;
      idxs.forEach(function (i) {
        var m = ws.messages[i];
        if (!m || !m.text) return;
        cnt++;
        toggleFavorite({
          chat_kind: "world", chat_id: ws.worldId, chat_name: ws.worldName || "",
          msg_id: "w_" + i, role: m.type === "user" ? "user" : "assistant",
          sender_name: m.type === "user" ? "我" : (m.speakerName || "角色"), text: m.text
        });
      });
      ms.worldMultiMode = false; ms.worldSelected = {}; syncMultiBar();
      toast("已收藏 " + cnt + " 条消息");
    });

    function runWorldAction(act, m, idx, el) {
      if (!m) return;
      var sender = m.type === "user" ? "我" : (m.speakerName || "角色");
      if (act === "copy") { copyFallback(m.text || ""); toast("已复制消息"); }
      else if (act === "quote") { if (_worldDrawers) _worldDrawers.setQuote(sender, m.text || ""); toast("已引用该消息"); }
      else if (act === "delete") {
        ws.messages.splice(idx, 1);
        if (callbacks && callbacks.repaint) callbacks.repaint();
        toast("已移除该条消息");
      } else if (act === "regen") { toast("请在群里继续发送新发言推进剧情"); }
      else if (act === "translate") { toast("已生成译文预览：" + String(m.text || "").slice(0, 24)); }
      else if (act === "multiselect") { ms.worldMultiMode = true; ms.worldSelected = {}; ms.worldSelected[idx] = true; syncMultiBar(); }
      else if (act === "forward") { openForwardSheet([m.text || ""], 0); }
      else if (act === "fav") {
        toggleFavorite({
          chat_kind: "world", chat_id: ws.worldId, chat_name: ws.worldName || "",
          msg_id: "w_" + idx, role: m.type === "user" ? "user" : "assistant",
          sender_name: sender, text: m.text || ""
        }, function (favNow) { toast(favNow ? "已加入「我的收藏」" : "已取消收藏"); });
      }
    }

    function getMsgIdx(el) {
      var all = Array.prototype.slice.call(feed.querySelectorAll(".msg, .aff-delta"));
      return all.indexOf(el);
    }

    function onStart(el, x, y) {
      if (ms.worldMultiMode) return;
      targetEl = el; targetIdx = getMsgIdx(el);
      sx = x; sy = y; offset = 0; tracking = true; swiped = false; lockX = false;
      clearLP();
      lpTimer = setTimeout(function () {
        if (tracking && !swiped && targetIdx >= 0) {
          tracking = false;
          var m = ws.messages[targetIdx];
          if (m && m.type !== "delta") {
            openMsgMenu(m.type === "user", el.querySelector(".msg-bubble") || el, function (act) {
              runWorldAction(act, m, targetIdx, el);
            });
          }
        }
      }, 420);
    }

    function onMove(x, y, ev) {
      if (!tracking || !targetEl) return;
      var dx = x - sx, dy = y - sy;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) clearLP();
      if (!targetEl.classList.contains("is-char")) return;
      if (!lockX) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
        if (dx < -6) { lockX = true; targetEl.style.transition = "none"; }
        else return;
      }
      if (ev && ev.cancelable) ev.preventDefault();
      swiped = true;
      offset = Math.max(-54, Math.min(0, dx * 0.72));
      targetEl.style.transform = "translateX(" + offset + "px)";
    }

    function onEnd() {
      clearLP();
      if (!tracking || !targetEl) { tracking = false; return; }
      var shouldQuote = swiped && Math.abs(offset) >= 32 && targetEl.classList.contains("is-char");
      targetEl.style.transition = "transform 0.28s cubic-bezier(0.22, 1.35, 0.36, 1)";
      targetEl.style.transform = "translateX(0px)";
      tracking = false;
      if (shouldQuote && targetIdx >= 0 && ws.messages[targetIdx] && _worldDrawers) {
        var m = ws.messages[targetIdx];
        _worldDrawers.setQuote(m.speakerName || "角色", m.text || "");
        toast("已引用该消息");
      }
      targetEl = null;
    }

    feed.addEventListener("touchstart", function (e) {
      var msg = e.target.closest && e.target.closest(".msg");
      if (msg) onStart(msg, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    feed.addEventListener("touchmove", function (e) { onMove(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
    feed.addEventListener("touchend", onEnd);
    feed.addEventListener("click", function (e) {
      if (!ms.worldMultiMode) return;
      var msg = e.target.closest && e.target.closest(".msg");
      if (!msg) return;
      var idx = getMsgIdx(msg);
      if (idx >= 0) { ms.worldSelected[idx] = !ms.worldSelected[idx]; syncMultiBar(); }
    });
    feed.addEventListener("contextmenu", function (e) {
      var msg = e.target.closest && e.target.closest(".msg");
      if (!msg) return;
      e.preventDefault();
      var idx = getMsgIdx(msg);
      var m = ws.messages[idx];
      if (m && m.type !== "delta") {
        openMsgMenu(m.type === "user", msg.querySelector(".msg-bubble") || msg, function (act) {
          runWorldAction(act, m, idx, msg);
        });
      }
    });
  }

  function openWorldModelSheet(ws, callbacks) {
    var models = ws.models || [];
    openSheet("切换群聊模型",
      '<div class="qqm-swatch-row">' +
        models.map(function (m) {
          return '<button type="button" class="qqm-swatch' + (m.id === ws.chatModel ? " active" : "") + '" data-qqm-wmodel="' + esc(m.id) + '">' + esc(m.name || m.id) + '</button>';
        }).join("") +
      '</div>'
    );
    Array.prototype.forEach.call(document.querySelectorAll("[data-qqm-wmodel]"), function (b) {
      b.addEventListener("click", function () {
        var mid = b.getAttribute("data-qqm-wmodel");
        if (callbacks && callbacks.setModel) callbacks.setModel(mid);
        closeSheet();
        toast("已切换群聊模型");
      });
    });
  }

  function openWorldSettingsOverlay(ws, callbacks) {
    ensureGlobalOverlays();
    var k = threadKey("world", ws.worldId);
    var isPinned = !!(ms.prefs.pinned_chats && ms.prefs.pinned_chats[k]);
    var isMuted = !!(ms.prefs.muted_chats && ms.prefs.muted_chats[k]);
    var activeChars = (ws.chars || []).filter(function (c) { return c.enabled !== false; });

    var old = document.getElementById("qqm-cs-overlay");
    if (old) old.remove();
    var ov = document.createElement("div");
    ov.id = "qqm-cs-overlay";
    ov.className = "qqm-cs-overlay";
    ov.innerHTML =
      '<header class="qqm-header">' +
        '<div class="qqm-hdr-left"><button type="button" class="qqm-icon-btn" id="qqm-ws-back" aria-label="返回群聊">' +
          '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="15 18 9 12 15 6"/></svg></button></div>' +
        '<div class="qqm-hdr-center"><div class="qqm-hdr-title">群聊设置</div></div>' +
        '<div class="qqm-hdr-actions"></div>' +
      '</header>' +
      '<div class="qqm-cs-body">' +
        '<div class="qqm-cs-members-card">' +
          '<div style="display:flex;justify-content:space-between;align-items:center">' +
            '<strong style="font-size:calc(14 * var(--qqm-k))">群聊成员 (' + (activeChars.length + 1) + ')</strong>' +
            '<span style="font-size:calc(12 * var(--qqm-k));color:var(--qqm-ink-3)">' + esc(ws.worldName || "") + '</span>' +
          '</div>' +
          '<div class="qqm-cs-members-row">' +
            activeChars.map(function (c) {
              return '<div class="qqm-cs-member-mini"><span class="qqm-avatar qqm-avatar-chat" style="background:' + gradFor(c.name) + '">' + esc((c.name || "角").slice(0, 1)) + '</span><span>' + esc(c.name) + '</span></div>';
            }).join("") +
            '<div class="qqm-cs-member-mini"><span class="qqm-avatar qqm-avatar-chat">我</span><span>我</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-book"><span>共享世界书与场景</span><span class="qqm-settings-right">进入 ›</span></button>' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-model"><span>当前对话模型</span><span class="qqm-settings-right">' + esc(ws.chatModel || "默认") + ' ›</span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-pin"><span>置顶聊天</span><span class="qqm-switch' + (isPinned ? " on" : "") + '"></span></button>' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-mute"><span>消息免打扰</span><span class="qqm-switch' + (isMuted ? " on" : "") + '"></span></button>' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-trans"><span>自动翻译</span><span class="qqm-switch"></span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row" id="qqm-ws-bg"><span>聊天背景与气泡</span><span class="qqm-settings-right">' + esc(ms.prefs.bubble_name || "QQ 经典蓝") + ' ›</span></button>' +
        '</div>' +
        '<div class="qqm-settings-group">' +
          '<button type="button" class="qqm-settings-row qqm-danger-text" id="qqm-ws-clear">清空聊天记录（重开本场）</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    document.getElementById("qqm-ws-back").addEventListener("click", function () { ov.remove(); });
    document.getElementById("qqm-ws-book").addEventListener("click", function () { ov.remove(); location.hash = "#/world/" + ws.worldId + "?step=1"; });
    document.getElementById("qqm-ws-model").addEventListener("click", function () { openWorldModelSheet(ws, callbacks); });
    document.getElementById("qqm-ws-pin").addEventListener("click", function () {
      var pinned = Object.assign({}, ms.prefs.pinned_chats || {});
      pinned[k] = !pinned[k];
      patchPrefs({ pinned_chats: pinned });
      toast(pinned[k] ? "已置顶该群聊" : "已取消置顶");
      openWorldSettingsOverlay(ws, callbacks);
    });
    document.getElementById("qqm-ws-mute").addEventListener("click", function () {
      var muted = Object.assign({}, ms.prefs.muted_chats || {});
      muted[k] = !muted[k];
      patchPrefs({ muted_chats: muted });
      toast(muted[k] ? "已开启消息免打扰" : "已关闭消息免打扰");
      openWorldSettingsOverlay(ws, callbacks);
    });
    document.getElementById("qqm-ws-trans").addEventListener("click", function () { toast("已切换自动翻译偏好"); });
    document.getElementById("qqm-ws-bg").addEventListener("click", function () { openAppearanceSheet(applyThemeVars); });
    document.getElementById("qqm-ws-clear").addEventListener("click", function () {
      openSheet("确认重开本场群聊？",
        '<div class="qqm-sheet-card">清空后将重置《' + esc(ws.worldName || "") + '》当前舞台记录，不会删除世界书和角色设定。</div>' +
        '<button type="button" class="qqm-btn-primary" id="qqm-ws-clear-ok" style="width:100%;background:var(--qqm-unread)">确认清空</button>'
      );
      document.getElementById("qqm-ws-clear-ok").addEventListener("click", function () {
        closeSheet();
        ov.remove();
        if (callbacks && callbacks.resetStage) callbacks.resetStage();
      });
    });
  }

  window.KYQQMobile = {
    isMobile: isMobile,
    ensureUserData: ensureUserData,
    setShellClasses: setShellClasses,
    applyThemeVars: applyThemeVars,
    renderMessages: renderMessages,
    renderContacts: renderContacts,
    renderProfile: renderProfile,
    renderFavorites: renderFavorites,
    renderFeed: renderFeed,
    renderPersonaMoments: renderPersonaMoments,
    renderMyMoments: renderMyMoments,
    enhanceChatView: enhanceChatView,
    decorateChatMessages: decorateChatMessages,
    consumeActiveQuoteForSend: consumeActiveQuoteForSend,
    enhanceWorldStage: enhanceWorldStage,
    consumeWorldQuote: consumeWorldQuote,
    closeOverlays: function () { closeMeDrawer(); closePopover(); closeSheet(); closeMsgMenu(); },
    applyAdaptiveScale: applyAdaptiveScale
  };
})();
