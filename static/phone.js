/* =====================================================================
   跨领域 · 角色手机（查 TA 的手机 v1.0）前端模块
   - 真实 API 驱动：整机一键补写、只退不补、进度轮询、锁屏/桌面/5 大应用
   - 角色专属 Apple 主题 + 审美聊天背景切换持久化
   - 1.5s 停留防抖实时调模型吐槽 + Pointer Events 上滑暂不查看 + 轻点带回主聊天继续聊
   ===================================================================== */
(function () {
  "use strict";

  var WALLPAPER_META = [
    { id: "blueprint-night", name: "雨夜蓝图", art: "grid" },
    { id: "concrete-calm",   name: "清水灰墙", art: "arch" },
    { id: "midnight-sea",    name: "深夜海光", art: "horizon" },
    { id: "camellia-paper",  name: "山茶水彩", art: "camellia" },
    { id: "snow-cloud",      name: "初雪晴云", art: "cloud" },
    { id: "journal-grid",    name: "手账格纸", art: "journal" }
  ];

  // 0.12.152：每个角色主题的专属小手机壁纸与三张情绪相片（从 iOS 27 视觉稿拆分）
  var IOS_THEME_ART = {
    "obsidian-silver": { name: "玄武极光", wall: "/static/phone-art-rock.jpg", moods: ["/static/phone-art-rock-1.jpg", "/static/phone-art-rock-2.jpg", "/static/phone-art-rock-3.jpg"] },
    "morning-blossom": { name: "云巅冰湖", wall: "/static/phone-art-lake.jpg", moods: ["/static/phone-art-lake-1.jpg", "/static/phone-art-lake-2.jpg", "/static/phone-art-lake-3.jpg"] },
    "warm-titanium": { name: "凛冬雪岭", wall: "/static/phone-art-winter.jpg", moods: ["/static/phone-art-winter-1.jpg", "/static/phone-art-winter-2.jpg", "/static/phone-art-winter-3.jpg"] },
    "cobalt-silk": { name: "子夜冰海", wall: "/static/phone-art-sea.jpg", moods: ["/static/phone-art-sea-1.jpg", "/static/phone-art-sea-2.jpg", "/static/phone-art-sea-3.jpg"] },
    "forest-mist": { name: "玄武极光", wall: "/static/phone-art-rock.jpg", moods: ["/static/phone-art-rock-1.jpg", "/static/phone-art-rock-2.jpg", "/static/phone-art-rock-3.jpg"] }
  };

  function iosArtFor(profile) {
    var tp = (profile && profile.theme_preset) || "obsidian-silver";
    var art = IOS_THEME_ART[tp] || IOS_THEME_ART["obsidian-silver"];
    return { preset: tp, name: art.name, moods: art.moods };
  }

  var AVATAR_COLORS = {
    blue: "#007AFF",
    green: "#34C759",
    orange: "#FF9500",
    purple: "#AF52DE",
    rose: "#FF2D55",
    slate: "#636366",
    teal: "#32ADE6",
    amber: "#D99B00"
  };

  var JOB_STAGES = [
    { key: "queued",     at: 0,    title: "准备手机快照",         sub: "锁定当前对话与人设边界" },
    { key: "context",    at: 1800, title: "同步世界观与生活圈",   sub: "编排联系人、钱包与购物清单" },
    { key: "generating", at: 4500, title: "整理 TA 的近况与念头", sub: "校验一致性并写入手机记录" }
  ];

  function host() {
    return window.KYPhoneHost;
  }

  function esc(s) {
    return host().esc(s);
  }

  function money(cents) {
    return host().money(cents);
  }

  function fmtMinorMoney(minor, currency) {
    var sym = (!currency || currency === "CNY" || currency === "RMB") ? "¥" : (currency + " ");
    var num = (Number(minor || 0) / 100).toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return sym + num;
  }

  function fmtRelTime(ts) {
    var n = Number(ts || 0);
    if (!n) return "";
    var now = Math.floor(Date.now() / 1000);
    var diff = Math.max(0, now - n);
    if (diff < 90) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + "分钟前";
    var d = new Date(n * 1000);
    var today = new Date();
    var hh = String(d.getHours()).padStart(2, "0");
    var mm = String(d.getMinutes()).padStart(2, "0");
    if (d.toDateString() === today.toDateString()) return hh + ":" + mm;
    var yest = new Date(today.getTime() - 86400000);
    if (d.toDateString() === yest.toDateString()) return "昨天 " + hh + ":" + mm;
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function nowHM() {
    var d = new Date();
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function chatArtSvg(kind, pid) {
    if (kind === "grid") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="none">' +
        '<defs><pattern id="kyg-' + pid + '" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="rgba(180,210,255,.06)" stroke-width="1"/></pattern></defs>' +
        '<rect width="400" height="800" fill="url(#kyg-' + pid + ')"/>' +
        '<line x1="0" y1="210" x2="400" y2="90" stroke="rgba(160,205,255,.08)" stroke-width="1"/>' +
        '<circle cx="320" cy="140" r="90" fill="none" stroke="rgba(160,205,255,.07)" stroke-width="1"/></svg>';
    }
    if (kind === "arch") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">' +
        '<path d="M-20 560 L220 120 L420 560" fill="none" stroke="rgba(255,255,255,.05)" stroke-width="1.2"/>' +
        '<rect x="44" y="96" width="120" height="240" rx="60" fill="none" stroke="rgba(255,255,255,.045)" stroke-width="1"/></svg>';
    }
    if (kind === "horizon") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="none">' +
        '<line x1="0" y1="430" x2="400" y2="430" stroke="rgba(150,200,255,.12)" stroke-width="1"/>' +
        '<ellipse cx="200" cy="430" rx="160" ry="26" fill="rgba(120,185,255,.08)"/></svg>';
    }
    if (kind === "camellia") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">' +
        '<g fill="none" stroke="rgba(186,118,128,.18)" stroke-width="1.4" stroke-linecap="round">' +
        '<path d="M320 790 C310 680 340 600 300 520"/>' +
        '<path d="M312 640 C268 625 256 590 296 585 C312 604 316 624 312 640 Z"/>' +
        '<path d="M318 675 C362 652 380 618 336 622 C322 640 318 658 318 675 Z"/>' +
        '<circle cx="294" cy="496" r="24"/><circle cx="294" cy="496" r="12"/></g></svg>';
    }
    if (kind === "cloud") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">' +
        '<ellipse cx="90" cy="180" rx="110" ry="42" fill="rgba(255,255,255,.55)"/>' +
        '<ellipse cx="310" cy="540" rx="130" ry="48" fill="rgba(255,255,255,.45)"/></svg>';
    }
    if (kind === "journal") {
      return '<svg viewBox="0 0 400 800" preserveAspectRatio="none">' +
        '<defs><pattern id="kyj-' + pid + '" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M 22 0 L 0 0 0 22" fill="none" stroke="rgba(140,124,98,.09)" stroke-width="1"/></pattern></defs>' +
        '<rect width="400" height="800" fill="url(#kyj-' + pid + ')"/></svg>';
    }
    return "";
  }

  function parseCityWeather(str) {
    var raw = String(str || "晴 · 12°");
    var tempMatch = raw.match(/-?\d+°/);
    var temp = tempMatch ? tempMatch[0] : "12°";
    var clean = raw.replace(temp, "").replace(/[·|/]+/g, " ").trim();
    var parts = clean.split(/\s+/).filter(Boolean);
    return {
      city: parts[0] || "本地",
      cond: parts.slice(1).join(" ") || "晴",
      temp: temp
    };
  }

  var activeCleanup = null;

  function mount(container, pid, mountSeq) {
    if (activeCleanup) {
      try { activeCleanup(); } catch (e) {}
      activeCleanup = null;
    }

    var H = host();
    var alive = true;
    var timers = [];

    function isCurrent() {
      return alive && H.getState().renderSeq === mountSeq;
    }

    function addTimer(id) {
      timers.push(id);
      return id;
    }

    var st = {
      overview: null,
      view: "loading", // unbox | lock | home | chat | chat-me | chat-contact | memo | memo-detail | bank | shop | search
      liveEnabledPref: true,
      confirmUpdateInline: false,
      inlineAlert: null, // { text, shortfall, freshQuote }
      job: null,
      jobPollTimer: 0,
      jobAnimTimer: 0,
      session: null,
      contacts: null,
      meMessages: null,
      activeContact: null, // { contact, messages }
      itemsCache: {},      // module -> items[]
      activeMemo: null,
      hideBalance: false,
      shopTab: "cart",
      openSearches: {},
      dwellTimer: 0,
      bannerHideTimer: 0,
      activePopup: null,
      handoffBusy: false,
      charMenuOpen: false,
      switchPeople: null
    };

    container.innerHTML =
      '<div class="ky-phone-page" id="kyPhonePage">' +
        '<a class="ky-stage-back" href="#/chat/' + pid + '">' +
          '<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 4L6 9l5 5"/></svg>' +
          '<span>返回聊天</span>' +
        '</a>' +
        '<div class="ky-iphone-outer ky-theme-obsidian-silver" id="kyOuter">' +
          '<span class="ky-sbtn a" aria-hidden="true"></span>' +
          '<span class="ky-sbtn v1" aria-hidden="true"></span>' +
          '<span class="ky-sbtn v2" aria-hidden="true"></span>' +
          '<span class="ky-sbtn p" aria-hidden="true"></span>' +
          '<div class="ky-chassis"><div class="ky-bezel">' +
            '<div class="ky-phone" id="kyPhone" data-wall="true">' +
              '<div class="ky-status">' +
                '<span class="ky-num" id="kySysTime">' + nowHM() + '</span>' +
                '<div class="ky-di" id="kyDi"><span class="ky-di-dot"></span><span class="ky-di-txt">TA 正在发消息…</span></div>' +
                '<span class="ky-status-r" aria-hidden="true">' +
                  '<svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor"><rect x="0" y="7" width="2.6" height="4" rx=".8"/><rect x="4.2" y="5" width="2.6" height="6" rx=".8"/><rect x="8.4" y="2.5" width="2.6" height="8.5" rx=".8"/><rect x="12.6" y="0" width="2.6" height="11" rx=".8"/></svg>' +
                  '<svg width="24" height="12" viewBox="0 0 24 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x=".8" y="1" width="19.5" height="10" rx="3"/><rect x="2.6" y="2.8" width="14" height="6.4" rx="1.4" fill="currentColor" stroke="none"/><path d="M22.2 4v4" stroke-linecap="round"/></svg>' +
                '</span>' +
              '</div>' +
              '<header class="ky-ios-top" id="kyIosTop">' +
                '<a class="ky-ios-glasspill ky-ios-backbtn" href="#/chat/' + pid + '" aria-label="返回聊天">' +
                  '<svg width="13" height="13" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M11.5 3.5L6 9l5.5 5.5"/></svg>' +
                  '<span>返回</span>' +
                '</a>' +
                '<button type="button" class="ky-ios-glasspill ky-ios-char" id="kyIosCharBtn" data-act="phone-switch" aria-haspopup="listbox" aria-expanded="false" aria-controls="kyIosCharPop">' +
                  '<span class="ky-ios-charname" id="kyIosCharName">TA</span>' +
                  '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6l4 4 4-4"/></svg>' +
                '</button>' +
              '</header>' +
              '<div class="ky-ios-charpop" id="kyIosCharPop" role="listbox" aria-label="切换角色的手机" hidden></div>' +
              '<div class="ky-banner-slot" aria-live="polite">' +
                '<div class="ky-banner" id="kyBanner" role="button" tabindex="0" hidden>' +
                  '<div class="ky-bn-grid">' +
                    '<span class="ky-bn-ico" aria-hidden="true"><svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.8 2 11.5c0 2.4 1.2 4.6 3.1 6.1-.2 1.2-.8 2.4-1.5 3.1 1.6-.1 3.3-.6 4.6-1.4 1.2.4 2.5.7 3.8.7 5.5 0 10-3.8 10-8.5S17.5 3 12 3z"/></svg></span>' +
                    '<div style="min-width:0">' +
                      '<div class="ky-bn-top"><span class="ky-bn-name" id="kyBnName">TA</span><span class="ky-bn-tm">现在</span></div>' +
                      '<p class="ky-bn-msg" id="kyBnMsg"></p>' +
                      '<div class="ky-bn-sub"><span class="ky-bn-cta">轻点回聊天 · 上滑暂不查看</span><span class="ky-num" id="kyBnMeta"></span></div>' +
                    '</div>' +
                  '</div>' +
                  '<div class="ky-bn-grab" aria-hidden="true"></div>' +
                '</div>' +
              '</div>' +
              '<div class="ky-screen" id="kyScreen"><div class="ky-wall"><div class="ky-unbox-wrap"><div class="ky-empty-sub" style="color:#fff">正在打开手机……</div></div></div></div>' +
            '</div>' +
          '</div></div>' +
        '</div>' +
      '</div>';

    var $outer = document.getElementById("kyOuter");
    var $phone = document.getElementById("kyPhone");
    var $screen = document.getElementById("kyScreen");
    var $banner = document.getElementById("kyBanner");
    var $di = document.getElementById("kyDi");

    var clockId = setInterval(function () {
      if (!isCurrent()) return;
      var t = nowHM();
      var s1 = document.getElementById("kySysTime");
      var s2 = document.getElementById("kyLkTime");
      var s3 = document.getElementById("kyClockAppTime");
      if (s1) s1.textContent = t;
      if (s2) s2.textContent = t;
      if (s3) s3.textContent = t;
    }, 20000);

    function applyThemeClass() {
      if (!st.overview || !st.overview.profile) return;
      var tp = st.overview.profile.theme_preset || "obsidian-silver";
      $outer.className = "ky-iphone-outer ky-theme-" + tp;
    }

    function closePhoneSwitcher() {
      var pop = document.getElementById("kyIosCharPop");
      var btn = document.getElementById("kyIosCharBtn");
      st.charMenuOpen = false;
      if (pop) pop.hidden = true;
      if (btn) btn.setAttribute("aria-expanded", "false");
    }

    function paintPhoneSwitcher() {
      var pop = document.getElementById("kyIosCharPop");
      if (!pop) return;
      var people = (H.getState().personas || []).slice();
      if (!people.length) people = (st.switchPeople || []).slice();
      people.sort(function (a, b) {
        if (Number(a.id) === pid) return -1;
        if (Number(b.id) === pid) return 1;
        return String(a.name || "").localeCompare(String(b.name || ""), "zh-Hans-CN");
      });
      if (!people.length) {
        pop.innerHTML = '<div style="padding:12px;font-size:12px;opacity:.7">暂无可切换的角色</div>';
        return;
      }
      pop.innerHTML = people.map(function (p) {
        var cur = Number(p.id) === pid;
        var name = String(p.name || "未命名");
        var initial = Array.from(name)[0] || "?";
        var meta = p.tagline ? String(p.tagline).slice(0, 24) : (p.type === "story" ? "剧情角色" : "陪伴角色");
        return '<button type="button" class="ky-ios-popitem" role="option" aria-selected="' + (cur ? "true" : "false") + '" data-phone-go="' + Number(p.id) + '">' +
          '<span class="ky-ios-popavatar">' + esc(initial) + '</span>' +
          '<span style="min-width:0"><span class="ky-ios-popname">' + esc(name) + '</span><span class="ky-ios-popmeta">' + esc(meta) + '</span></span>' +
          '<span style="font-size:12px;opacity:.78">' + (cur ? "✓" : "") + '</span>' +
        '</button>';
      }).join("");
    }

    function setPhoneSwitcher(open) {
      var pop = document.getElementById("kyIosCharPop");
      var btn = document.getElementById("kyIosCharBtn");
      if (!pop || !btn) return;
      st.charMenuOpen = !!open;
      if (open) {
        pop.hidden = false;
        var people = (H.getState().personas || []);
        if (!people.length && !st.switchPeople) {
          pop.innerHTML = '<div style="padding:12px;font-size:12px;opacity:.7">正在载入角色…</div>';
          H.api("/api/personas").then(function (res) {
            if (!isCurrent() || !st.charMenuOpen) return;
            st.switchPeople = (res && res.items) || [];
            paintPhoneSwitcher();
          }).catch(function () {
            if (isCurrent() && st.charMenuOpen) {
              pop.innerHTML = '<div style="padding:12px;font-size:12px;opacity:.7">角色列表加载失败，请关掉再试。</div>';
            }
          });
        } else {
          paintPhoneSwitcher();
        }
      } else {
        pop.hidden = true;
      }
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }

    function syncPhoneChrome() {
      var top = document.getElementById("kyIosTop");
      var nameEl = document.getElementById("kyIosCharName");
      var showTop = st.view === "lock" || st.view === "home" || st.view === "unbox";
      $phone.dataset.topbar = showTop ? "1" : "0";
      if (top) top.hidden = !showTop;
      var nm = (st.overview && st.overview.persona && st.overview.persona.name) || "";
      if (!nm) {
        var row = (H.getState().personas || []).filter(function (x) { return Number(x.id) === pid; })[0];
        nm = row ? row.name : "TA";
      }
      if (nameEl) nameEl.textContent = nm;
    }

    /* ===== Pointer Events 上滑收起手势 + 轻点回主聊天 ===== */
    var drag = { active: false, startY: 0, dy: 0, moved: false, startAt: 0 };

    $banner.addEventListener("pointerdown", function (e) {
      if ($banner.hidden) return;
      drag = { active: true, startY: e.clientY, dy: 0, moved: false, startAt: performance.now() };
      try { $banner.setPointerCapture(e.pointerId); } catch (_) {}
      $banner.classList.add("is-dragging");
      if (st.bannerHideTimer) { clearTimeout(st.bannerHideTimer); st.bannerHideTimer = 0; }
    });

    $banner.addEventListener("pointermove", function (e) {
      if (!drag.active) return;
      var raw = e.clientY - drag.startY;
      if (Math.abs(raw) > 5) drag.moved = true;
      drag.dy = raw < 0 ? raw : raw * 0.22;
      $banner.style.transform = "translate3d(0," + drag.dy + "px,0)";
      if (raw < 0) $banner.style.opacity = String(Math.max(0.22, 1 + raw / 110));
    });

    function endBannerDrag(e) {
      if (!drag.active) return;
      drag.active = false;
      $banner.classList.remove("is-dragging");
      try { $banner.releasePointerCapture(e.pointerId); } catch (_) {}
      var vel = drag.dy / Math.max(1, performance.now() - drag.startAt);
      $banner.style.transform = "";
      $banner.style.opacity = "";
      if (drag.dy < -24 || vel < -0.35) {
        dismissBanner();
        return;
      }
      if (!drag.moved) {
        handoffPopup();
      } else {
        st.bannerHideTimer = setTimeout(dismissBanner, 4800);
      }
    }
    $banner.addEventListener("pointerup", endBannerDrag);
    $banner.addEventListener("pointercancel", endBannerDrag);
    $banner.addEventListener("keydown", function (e) {
      if (e.key === "Escape") dismissBanner();
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handoffPopup(); }
    });

    function dismissBanner() {
      if (st.bannerHideTimer) { clearTimeout(st.bannerHideTimer); st.bannerHideTimer = 0; }
      $banner.classList.remove("is-show");
      $banner.classList.add("is-dismissed");
      setTimeout(function () {
        if ($banner.classList.contains("is-dismissed")) {
          $banner.hidden = true;
          $banner.classList.remove("is-dismissed");
        }
      }, 240);
    }

    function showPopupBanner(popup, remCount) {
      if (!isCurrent() || !popup || !popup.popup_text) return;
      st.activePopup = popup;
      var pName = (st.overview && st.overview.persona && st.overview.persona.name) || "TA";
      document.getElementById("kyBnName").textContent = pName;
      document.getElementById("kyBnMsg").textContent = popup.popup_text;
      var metaTxt = popup.source_mode === "live"
        ? ("实时 " + money(popup.charged_cents || 0) + (typeof remCount === "number" ? " · 余" + remCount : ""))
        : "即时反应";
      document.getElementById("kyBnMeta").textContent = metaTxt;
      $banner.classList.remove("is-dismissed");
      $banner.style.transform = "";
      $banner.style.opacity = "";
      $banner.hidden = false;
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { $banner.classList.add("is-show"); });
      });
      if (st.bannerHideTimer) clearTimeout(st.bannerHideTimer);
      st.bannerHideTimer = setTimeout(dismissBanner, 6500);
    }

    function scheduleDwellReaction(triggerType, targetModule, targetId) {
      if (st.dwellTimer) { clearTimeout(st.dwellTimer); st.dwellTimer = 0; }
      if (!st.overview || !st.overview.initialized) return;
      st.dwellTimer = addTimer(setTimeout(function () {
        if (!isCurrent() || document.hidden) return;
        var useLive = st.session && st.session.live_enabled && st.session.remaining_count > 0;
        if (useLive) $di.classList.add("is-live");
        H.api("/api/personas/" + pid + "/phone/reactions/live", {
          method: "POST",
          body: JSON.stringify({
            session_id: st.session ? st.session.id : 0,
            trigger_type: triggerType,
            target_module: targetModule || "",
            target_id: targetId || 0
          })
        }).then(function (res) {
          $di.classList.remove("is-live");
          if (!isCurrent() || !res) return;
          if (st.session && typeof res.remaining_count === "number") {
            st.session.remaining_count = res.remaining_count;
            if (st.view === "home") renderHome();
          }
          if (typeof res.balance_cents === "number" && H.getState().user) {
            H.getState().user.balance_cents = res.balance_cents;
          }
          if (res.popup) {
            showPopupBanner(res.popup, res.remaining_count);
          }
        }).catch(function () {
          $di.classList.remove("is-live");
        });
      }, 1500));
    }

    function handoffPopup() {
      if (!st.activePopup || !st.activePopup.id || st.handoffBusy) return;
      st.handoffBusy = true;
      var rid = st.activePopup.id;
      dismissBanner();
      H.api("/api/personas/" + pid + "/phone/reactions/" + rid + "/handoff", {
        method: "POST",
        body: "{}"
      }).then(function () {
        st.handoffBusy = false;
        H.invalidateChatCache(pid);
        location.hash = "#/chat/" + pid + "?from_phone=1";
      }).catch(function (err) {
        st.handoffBusy = false;
        H.showToast((err && err.message) || "带回聊天失败，请稍后再试。");
      });
    }

    /* ===== 整机补写任务与真实时钟进度轮询 ===== */
    function startWholePhoneJob() {
      if (!st.overview || !st.overview.quote) return;
      st.inlineAlert = null;
      var q = st.overview.quote;
      H.api("/api/personas/" + pid + "/phone/jobs", {
        method: "POST",
        body: JSON.stringify({
          accept_max_cents: q.max_cents,
          quote_hash: q.quote_hash
        })
      }).then(function (res) {
        if (!isCurrent()) return;
        if (typeof res.balance_cents === "number" && H.getState().user) {
          H.getState().user.balance_cents = res.balance_cents;
        }
        st.job = res.job;
        st.confirmUpdateInline = false;
        render();
        watchJob(res.job.id);
      }).catch(function (err) {
        if (!isCurrent()) return;
        if (err && err.status === 402) {
          st.inlineAlert = {
            kind: "402",
            text: err.message || "余额不足，未预扣、未创建任务。"
          };
        } else if (err && err.status === 409 && err.data && err.data.fresh_quote) {
          st.overview.quote = err.data.fresh_quote;
          st.inlineAlert = {
            kind: "409",
            text: err.message || ("上限已更新为 " + money(err.data.fresh_quote.max_cents) + "，请再次确认。")
          };
        } else {
          st.inlineAlert = { kind: "err", text: (err && err.message) || "发起补写失败。" };
        }
        render();
      });
    }

    function watchJob(jobId) {
      if (st.jobPollTimer) clearInterval(st.jobPollTimer);
      if (st.jobAnimTimer) clearInterval(st.jobAnimTimer);

      st.jobAnimTimer = setInterval(function () {
        if (!isCurrent() || document.hidden || !st.job) return;
        updateEngraverDom();
      }, 250);

      st.jobPollTimer = setInterval(function () {
        if (!isCurrent()) return;
        H.api("/api/personas/" + pid + "/phone/jobs/" + jobId).then(function (res) {
          if (!isCurrent() || !res || !res.job) return;
          st.job = res.job;
          if (typeof res.balance_cents === "number" && H.getState().user) {
            H.getState().user.balance_cents = res.balance_cents;
          }
          if (st.job.state === "done") {
            clearInterval(st.jobPollTimer);
            clearInterval(st.jobAnimTimer);
            st.itemsCache = {};
            st.contacts = null;
            var wasInitial = !st.overview.initialized;
            H.showToast("手机补写完成 · 实付 " + money(st.job.charged_cents) +
              (st.job.refunded_cents > 0 ? "（已退差额 " + money(st.job.refunded_cents) + "）" : ""));
            reloadOverview(wasInitial ? "lock" : st.view);
          } else if (st.job.state === "failed" || st.job.state === "void") {
            clearInterval(st.jobPollTimer);
            clearInterval(st.jobAnimTimer);
            render();
          } else {
            updateEngraverDom();
          }
        }).catch(function () {});
      }, 1100);
    }

    function updateEngraverDom() {
      var arc = document.getElementById("kyEngArc");
      var stEl = document.getElementById("kyEngStage");
      var subEl = document.getElementById("kyEngSub");
      if (!arc || !stEl || !subEl || !st.job) return;
      var started = (st.job.started_at || st.job.created_at || Math.floor(Date.now() / 1000)) * 1000;
      var elapsed = Math.max(200, Date.now() - started);
      var ratio = Math.min(0.92, 1 - Math.exp(-elapsed / 14000));
      arc.style.strokeDashoffset = (88 * (1 - ratio)).toFixed(1);
      var idx = 0;
      for (var i = 0; i < JOB_STAGES.length; i++) {
        if (elapsed >= JOB_STAGES[i].at || st.job.stage === JOB_STAGES[i].key) idx = i;
      }
      stEl.textContent = JOB_STAGES[idx].title;
      subEl.textContent = elapsed > 22000 ? "TA 想得比平时久一点，还在写…" : JOB_STAGES[idx].sub;
      var segs = document.querySelectorAll(".ky-eng-seg");
      for (var k = 0; k < segs.length; k++) {
        segs[k].classList.toggle("done", k < idx);
        segs[k].classList.toggle("active", k === idx);
      }
    }

    function renderEngraverHTML() {
      var j = st.job;
      if (!j) return "";
      var isFail = j.state === "failed" || j.state === "void";
      var title = isFail ? "这次没写成" : "正在补写 TA 的手机…";
      var sub = isFail
        ? ("预扣的 " + money(j.refunded_cents || j.hold_cents) + " 已全额退回，没有扣费。")
        : "可以随时退出，回来还在写或已写好";
      return '<div class="ky-engraver' + (isFail ? " is-fail" : "") + '" role="status" aria-live="polite">' +
        '<div class="ky-eng-row">' +
          '<div class="ky-eng-ring"><svg viewBox="0 0 32 32"><circle class="ky-eng-tr" cx="16" cy="16" r="14"/><circle class="ky-eng-arc" id="kyEngArc" cx="16" cy="16" r="14" style="stroke-dashoffset:' + (isFail ? "88" : "66") + '"/></svg></div>' +
          '<div style="min-width:0;flex:1">' +
            '<p class="ky-eng-st" id="kyEngStage">' + esc(title) + '</p>' +
            '<p class="ky-eng-sub ky-num" id="kyEngSub">' + esc(sub) + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="ky-eng-segs"><span class="ky-eng-seg active"><i></i></span><span class="ky-eng-seg"><i></i></span><span class="ky-eng-seg"><i></i></span></div>' +
        (isFail ? '<button type="button" class="ky-ub-btn" data-act="retry-job" style="min-height:38px;font-size:13.5px">再试一次</button>' : '') +
      '</div>';
    }

    function ensureLiveSession() {
      if (st.session) return Promise.resolve(st.session);
      var lq = (st.overview && st.overview.live_reaction_quote) || {};
      return H.api("/api/personas/" + pid + "/phone/sessions", {
        method: "POST",
        body: JSON.stringify({
          live_enabled: !!st.liveEnabledPref,
          accept_per_call_cap_cents: lq.per_call_cap_cents || 100
        })
      }).then(function (res) {
        if (res && res.session) st.session = res.session;
        return st.session;
      }).catch(function () { return null; });
    }

    /* ===== 各视图渲染 ===== */
    function renderUnbox() {
      $phone.dataset.wall = "true";
      var ov = st.overview;
      var pName = esc((ov.persona && ov.persona.name) || "TA");
      var q = ov.quote || { max_cents: 0 };
      var lq = ov.live_reaction_quote || { per_call_cap_cents: 0, max_budget_cents: 0 };
      var alertHtml = "";
      if (st.inlineAlert) {
        alertHtml = '<div class="ky-alert-inline" role="alert"><span class="ky-num">' + esc(st.inlineAlert.text) + '</span>' +
          (st.inlineAlert.kind === "402" ? '<a href="#/recharge">去充值</a>' : '') + '</div>';
      }
      var actionArea = st.job
        ? renderEngraverHTML()
        : (alertHtml +
          '<button type="button" class="ky-ub-btn ky-num" data-act="start-job">确认整机补写 · 最多 ' + esc(money(q.max_cents)) + '</button>' +
          '<a class="ky-ub-cancel" href="#/chat/' + pid + '">先不补写，返回聊天</a>');

      $screen.innerHTML =
        '<div class="ky-wall"><div class="ky-unbox-wrap"><div class="ky-unbox-sheet">' +
          '<h1 class="ky-ub-title">查看 ' + pName + ' 的手机</h1>' +
          '<p class="ky-ub-desc">按 TA 的人设、世界观与你们聊过的事，一次性整机补写锁屏通知、生活圈聊天、钱包余额与流水、购物清单、备忘录与搜索记录。确认前不扣费，只退不补。</p>' +
          '<label class="ky-ub-opt">' +
            '<span class="ky-num">开启 TA 实时吐槽（单条最多 ' + esc(money(lq.per_call_cap_cents)) + ' · 封顶 ' + esc(money(lq.max_budget_cents)) + '）</span>' +
            '<input type="checkbox" id="kyChkLive" ' + (st.liveEnabledPref ? "checked" : "") + '>' +
          '</label>' +
          actionArea +
        '</div></div></div>';
    }

    function iosClockDefsHTML() {
      return '<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><defs>' +
        '<linearGradient id="kyIosClockFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity=".88"/><stop offset="46%" stop-color="#d8ebff" stop-opacity=".54"/><stop offset="82%" stop-color="#b8d8ff" stop-opacity=".22"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".06"/></linearGradient>' +
        '<linearGradient id="kyIosClockFillLight" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#16283d" stop-opacity=".74"/><stop offset="52%" stop-color="#355678" stop-opacity=".46"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".16"/></linearGradient>' +
        '<linearGradient id="kyIosClockStroke" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity=".95"/><stop offset="50%" stop-color="#cde6ff" stop-opacity=".38"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".75"/></linearGradient>' +
        '<filter id="kyIosLiquidBevel" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur"/><feSpecularLighting in="blur" surfaceScale="5" specularConstant="1.15" specularExponent="28" lighting-color="#fff" result="spec"><fePointLight x="90" y="-40" z="140"/></feSpecularLighting><feComposite in="spec" in2="SourceAlpha" operator="in" result="specOut"/><feComposite in="SourceGraphic" in2="specOut" operator="arithmetic" k1="0" k2="1" k3=".65" k4="0"/></filter>' +
      '</defs></svg>';
    }

    function renderLock() {
      $phone.dataset.wall = "true";
      syncPhoneChrome();
      var ov = st.overview;
      var pName = esc((ov.persona && ov.persona.name) || "TA");
      var prof = ov.profile || {};
      var cw = parseCityWeather(prof.city_weather);
      var d = new Date();
      var wk = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][d.getDay()];
      var unread = Number((ov.counts && ov.counts.unread_chats) || 0);
      var isLight = (prof.theme_preset === "morning-blossom");
      var clockFill = isLight ? "url(#kyIosClockFillLight)" : "url(#kyIosClockFill)";
      var tempNum = parseInt(String(cw.temp || "0").replace(/[^\-0-9]/g, ""), 10);
      if (isNaN(tempNum)) tempNum = 0;
      var tempMin = tempNum - 2;
      var tempMax = tempNum + 2;
      var notifs = (ov.lock_notifications || []).map(function (n) {
        var isChat = n.kind === "chat";
        var icon = isChat
          ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.8 2 11.5c0 2.4 1.2 4.6 3.1 6.1-.2 1.2-.8 2.4-1.5 3.1 1.6-.1 3.3-.6 4.6-1.4 1.2.4 2.5.7 3.8.7 5.5 0 10-3.8 10-8.5S17.5 3 12 3z"/></svg>'
          : '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>';
        return '<button type="button" class="ky-ios-notif' + (isChat ? "" : " shop") + '" data-lock-jump="' + esc(n.kind + ":" + (n.target_id || 0)) + '">' +
          '<span class="ky-ios-notifico" aria-hidden="true">' + icon + '</span>' +
          '<span style="min-width:0">' +
            '<span class="ky-ios-notifrow"><span class="ky-ios-notift">' + esc(n.title) + '</span><span class="ky-ios-notifm ky-num">' + esc(fmtRelTime(n.display_at)) + '</span></span>' +
            '<span class="ky-ios-notifb">' + esc(n.body) + '</span>' +
          '</span>' +
        '</button>';
      }).join("");

      $screen.innerHTML =
        '<div class="ky-wall ky-ios-lock">' +
          iosClockDefsHTML() +
          '<div class="ky-ios-scrim" aria-hidden="true"></div>' +
          '<div class="ky-ios-lockclock">' +
            '<p class="ky-ios-lockdate"><span>' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wk + '</span>' +
              '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A6 6 0 0 0 6.8 8.2 4 4 0 0 0 6.5 19z"/></svg>' +
              '<span class="ky-num">' + esc(cw.temp) + '</span></p>' +
            '<svg class="ky-ios-clocksvg" viewBox="0 0 380 230" role="img" aria-label="' + nowHM() + '">' +
              '<text id="kyLkTime" x="190" y="130" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,SF Pro Display,Helvetica Neue,sans-serif" font-size="126" font-weight="300" letter-spacing="-5" transform="translate(0,-14) scale(1,1.68)" fill="' + clockFill + '" stroke="url(#kyIosClockStroke)" stroke-width="1.35" filter="url(#kyIosLiquidBevel)">' + nowHM() + '</text>' +
            '</svg>' +
            '<p class="ky-ios-lockdevice">' + pName + '的 iPhone</p>' +
          '</div>' +
          '<div class="ky-ios-lockfore">' +
            '<div class="ky-ios-notifstack">' + notifs + '</div>' +
            '<div class="ky-ios-gaugerow"><div class="ky-ios-tempgauge" aria-label="温度 ' + esc(cw.temp) + '">' +
              '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M14 48 A23 23 0 1 1 46 48" fill="none" stroke="currentColor" stroke-opacity=".24" stroke-width="4.2" stroke-linecap="round"/><path d="M14 48 A23 23 0 0 1 43 13" fill="none" stroke="currentColor" stroke-opacity=".92" stroke-width="4.2" stroke-linecap="round"/><circle cx="43" cy="13" r="2.6" fill="currentColor"/></svg>' +
              '<span class="ky-ios-tempval ky-num">' + tempNum + '</span>' +
              '<span class="ky-ios-temprange ky-num"><span>' + tempMin + '</span><span>' + tempMax + '</span></span>' +
            '</div></div>' +
            '<div class="ky-ios-lockbar">' +
              '<button type="button" class="ky-ios-lockcircle" data-act="phone-tip" data-tip="手电筒只在 TA 手里。现在这是 TA 的手机。" aria-label="手电筒"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 2h8v3.5l-1.5 2V22h-5V7.5L8 5.5V2zm3 9v3h2v-3h-2z"/></svg></button>' +
              '<button type="button" class="ky-ios-unlockbtn" data-act="unlock"><span class="ky-ios-unlockdot"></span><span>' + (unread > 0 ? unread + " 条通知 · " : "") + '轻点解锁</span></button>' +
              '<button type="button" class="ky-ios-lockcircle" data-act="phone-tip" data-tip="这是 TA 的手机，不是你的相机。" aria-label="相机"><svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor"><path d="M9 4l-1.5 2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.5L15 4H9zm3 5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"/></svg></button>' +
            '</div>' +
            '<span class="ky-ios-homebar" aria-hidden="true"></span>' +
          '</div>' +
        '</div>';
    }

    function renderHome() {
      $phone.dataset.wall = "true";
      syncPhoneChrome();
      var ov = st.overview;
      var prof = ov.profile || {};
      var counts = ov.counts || {};
      var cw = parseCityWeather(prof.city_weather);
      var pm = ov.pinned_memo;
      var art = iosArtFor(prof);
      var unread = Number(counts.unread_chats || 0);
      var remTxt = st.session && st.session.live_enabled
        ? ("实时反应余 " + st.session.remaining_count + "/" + st.session.max_live_count)
        : "只读视角";
      var heroTitle = (prof.lock_tagline || (pm && pm.title) || "TA 的手机").trim();
      var heroSub = [cw.city, cw.cond, cw.temp, remTxt].filter(Boolean).join(" · ");
      var memoTitle = (pm && pm.title) || prof.lock_tagline || "今天想记的事";
      var memoBody = (pm && pm.body) || "备忘录里还空着。";
      var badge = unread > 0 ? '<span class="ky-badge ky-num">' + unread + '</span>' : "";
      var moods = (art.moods || []).map(function (src) {
        return '<div class="ky-ios-mood"><img src="' + esc(src) + '" alt="" aria-hidden="true"></div>';
      }).join("");

      var updateHtml = "";
      if (st.job) {
        updateHtml = '<div class="ky-ios-update">' + renderEngraverHTML() + '</div>';
      } else if (ov.has_updates) {
        updateHtml = '<div class="ky-ios-update"><div class="ky-upd-strip">' +
          '<span class="ky-num">' + (st.confirmUpdateInline
            ? ("确认追加新内容 · 最多 " + esc(money(ov.quote.max_cents)) + "（只退不补）")
            : ("TA 的手机有新内容可补写 · 最多 " + esc(money(ov.quote.max_cents)))) + '</span>' +
          (st.confirmUpdateInline
            ? '<button type="button" class="ky-upd-btn" data-act="start-job">确认</button>'
            : '<button type="button" class="ky-upd-btn" data-act="ask-update">更新</button>') +
        '</div>' +
        (st.inlineAlert ? '<div style="margin-bottom:10px" class="ky-alert-inline"><span>' + esc(st.inlineAlert.text) + '</span>' + (st.inlineAlert.kind === "402" ? '<a href="#/recharge">去充值</a>' : '') + '</div>' : '') +
        '</div>';
      }

      var msgSvg = '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.8 2 11.5c0 2.4 1.2 4.6 3.1 6.1-.2 1.2-.8 2.4-1.5 3.1 1.6-.1 3.3-.6 4.6-1.4 1.2.4 2.5.7 3.8.7 5.5 0 10-3.8 10-8.5S17.5 3 12 3z"/></svg>';
      var msgSq = '<span class="ky-sq ky-sq-msg">' + badge + msgSvg + '</span>';
      var notesSq = '<span class="ky-sq ky-sq-notes"><span class="ky-sq-notes-top"></span><span class="ky-sq-notes-lines"><i></i><i></i><i></i><i></i></span></span>';
      var walletSq = '<span class="ky-sq ky-sq-wallet"><span class="ky-wl-cards"><span class="ky-wl-c1"></span><span class="ky-wl-c2"></span><span class="ky-wl-c3"></span><span class="ky-wl-c4"><span class="ky-wl-notch"></span></span></span></span>';
      var shopSq = '<span class="ky-sq ky-sq-shop"><svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg></span>';
      var searchSq = '<span class="ky-sq ky-sq-search"><svg width="44" height="44" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="#1b88ff"/><circle cx="24" cy="24" r="18" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1" stroke-dasharray="1.5 3.2"/><polygon points="24,9 28,24 24,26 20,24" fill="#ff3b30"/><polygon points="24,39 28,24 24,22 20,24" fill="#ffffff"/></svg></span>';
      var lockSq = '<span class="ky-sq ky-sq-exit"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>';
      var klySq = '<span class="ky-sq ky-sq-phone-brand"><svg width="35" height="35" viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="16.5" cy="20" r="9.5" stroke="#1A1D1B" stroke-width="2.4"/><circle cx="23.5" cy="20" r="9.5" stroke="#2B543E" stroke-width="2.4"/><circle cx="20" cy="20" r="2.6" fill="#2B543E"/></svg></span>';

      var liveIcon = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.3L3.5 20l1.2-4.2A8.5 8.5 0 1 1 20.5 11.5z"/><path d="M8 11.5h8M8 15h5"/></svg>';
      var updateIcon = '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 11a8 8 0 0 0-14.5-4M4 5v5h5M4 13a8 8 0 0 0 14.5 4M20 19v-5h-5"/></svg>';
      var clockIcon = '<svg width="45" height="45" viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" fill="#fff" stroke="#e4e7ec"/><text x="24" y="13" text-anchor="middle" font-size="7" font-weight="600" fill="#1c1e22">12</text><text x="37" y="26.5" text-anchor="middle" font-size="7" font-weight="600" fill="#1c1e22">3</text><text x="24" y="40" text-anchor="middle" font-size="7" font-weight="600" fill="#1c1e22">6</text><text x="11" y="26.5" text-anchor="middle" font-size="7" font-weight="600" fill="#1c1e22">9</text><line x1="24" y1="24" x2="24" y2="14" stroke="#1c1e22" stroke-width="2" stroke-linecap="round"/><line x1="24" y1="24" x2="32" y2="27" stroke="#1c1e22" stroke-width="1.6" stroke-linecap="round"/></svg>';

      $screen.innerHTML =
        '<div class="ky-wall ky-ios-screen">' +
          '<div class="ky-ios-scrim" aria-hidden="true"></div>' +
          '<div class="ky-ios-home">' +
            updateHtml +
            '<section class="ky-ios-hero" aria-label="' + esc(heroTitle) + '">' +
              '<div class="ky-ios-moods">' + moods + '</div>' +
              '<div class="ky-ios-herofoot">' +
                '<div style="min-width:0"><p class="ky-ios-herot">' + esc(heroTitle) + '</p><p class="ky-ios-heros">' + esc(heroSub) + '</p></div>' +
                '<span class="ky-ios-ring" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" fill="none" stroke="currentColor" stroke-opacity=".24" stroke-width="2.5"/><circle cx="18" cy="18" r="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="68 88" stroke-linecap="round" transform="rotate(-90 18 18)"/></svg><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></svg></span>' +
              '</div>' +
            '</section>' +
            '<div class="ky-ios-mid">' +
              '<div class="ky-ios-left4">' +
                '<button type="button" class="ky-ios-app" data-open-app="chat">' + msgSq + '<span class="ky-app-lbl">信息</span></button>' +
                '<button type="button" class="ky-ios-app" data-open-app="memo">' + notesSq + '<span class="ky-app-lbl">备忘录</span></button>' +
                '<button type="button" class="ky-ios-app" data-open-app="bank">' + walletSq + '<span class="ky-app-lbl">钱包</span></button>' +
                '<button type="button" class="ky-ios-app" data-open-app="shop">' + shopSq + '<span class="ky-app-lbl">购物</span></button>' +
              '</div>' +
              '<button type="button" class="ky-ios-memowidget" data-open-app="memo" aria-label="打开备忘录">' +
                '<span class="ky-ios-memotag">备忘录 · ' + Number(counts.memo || 0) + '</span>' +
                '<div><p class="ky-ios-memotitle">' + esc(memoTitle) + '</p><p class="ky-ios-memobody">' + esc(memoBody) + '</p></div>' +
                '<span class="ky-ios-memofoot"><span>来自 TA 的手机</span><span aria-hidden="true">→</span></span>' +
              '</button>' +
            '</div>' +
            '<div class="ky-ios-bottomrow">' +
              '<button type="button" class="ky-ios-app" data-open-app="search">' + searchSq + '<span class="ky-app-lbl">搜索</span></button>' +
              '<a class="ky-ios-app" href="#/chat/' + pid + '" aria-label="回聊天">' + klySq + '<span class="ky-app-lbl">回聊天</span></a>' +
              '<button type="button" class="ky-ios-app" data-open-app="clock" aria-label="时钟">' + '<span class="ky-sq" style="background:linear-gradient(180deg,#fff,#e9edf3)">' + clockIcon + '</span>' + '<span class="ky-app-lbl">时钟</span></button>' +
              '<button type="button" class="ky-ios-app" data-act="relock">' + lockSq + '<span class="ky-app-lbl">锁屏</span></button>' +
            '</div>' +
            '<div class="ky-ios-dockarea">' +
              '<button type="button" class="ky-ios-searchpill" data-open-app="search"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><span>Search</span></button>' +
              '<div class="ky-ios-dock">' +
                '<button type="button" class="ky-ios-app" data-open-app="chat" aria-label="信息">' + msgSq + '</button>' +
                '<a class="ky-ios-app ky-ios-docklink" href="#/chat/' + pid + '" aria-label="回聊天">' + klySq + '</a>' +
                '<button type="button" class="ky-ios-app" data-open-app="shop" aria-label="购物">' + shopSq + '</button>' +
                '<button type="button" class="ky-ios-app" data-act="relock" aria-label="锁屏">' + lockSq + '</button>' +
              '</div>' +
              '<span class="ky-home-bar" aria-hidden="true"></span>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    function appShellHTML(title, backText, rightHtml, bodyHtml, footText, opts) {
      $phone.dataset.wall = "false";
      $phone.dataset.topbar = "0";
      var o = opts || {};
      var wpObj = null;
      if (o.chatTheme && st.overview && st.overview.profile) {
        var curId = (o.isPinnedMe && st.overview.profile.pinned_chat_wall)
          ? st.overview.profile.pinned_chat_wall
          : st.overview.profile.chat_wallpaper;
        wpObj = WALLPAPER_META.filter(function (w) { return w.id === curId; })[0] || WALLPAPER_META[0];
      }
      return '<section class="ky-app' + (wpObj ? (" chat-themed ky-chat-wp-" + wpObj.id) : "") + '">' +
        (wpObj ? '<div class="ky-chat-art" aria-hidden="true">' + chatArtSvg(wpObj.art, pid) + '</div>' : '') +
        '<header class="ky-nav">' +
          '<button type="button" class="ky-back' + (o.notes ? " notes" : "") + '" data-act="back">' +
            '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M11.5 3.5L6 9l5.5 5.5"/></svg>' +
            '<span>' + esc(backText) + '</span>' +
          '</button>' +
          '<div class="ky-nav-t">' + (o.compact ? esc(title) : '') + '</div>' +
          '<div class="ky-nav-r ky-num">' + rightHtml + '</div>' +
        '</header>' +
        '<div class="ky-app-body" id="kyAppBody">' +
          (o.compact ? '' : '<h1 class="ky-ltitle">' + esc(title) + '</h1>') +
          bodyHtml +
        '</div>' +
        '<footer class="ky-foot">' + esc(footText) + '</footer>' +
      '</section>';
    }

    function openChatApp() {
      st.view = "chat";
      $screen.innerHTML = appShellHTML("信息", "桌面", "生活圈", '<div class="ky-empty-sub">正在载入会话……</div>', "只读视角");
      var contactsReq = st.contacts
        ? Promise.resolve({ contacts: st.contacts })
        : H.api("/api/personas/" + pid + "/phone/contacts");
      contactsReq.then(function (res) {
        if (!isCurrent() || st.view !== "chat") return;
        st.contacts = (res && res.contacts) || [];
        var lastMe = (st.meMessages && st.meMessages.length)
          ? st.meMessages[st.meMessages.length - 1]
          : (st.overview && st.overview.last_me_message) || null;
        var meRow = '<button type="button" class="ky-msg-row" data-open-me="1">' +
          '<span></span>' +
          '<span class="ky-av" style="background:#007AFF">我</span>' +
          '<span style="min-width:0">' +
            '<span class="ky-m-top"><span class="ky-m-name">我</span><span class="ky-m-tag">置顶 · 原会话</span></span>' +
            '<p class="ky-m-prev">' + esc(lastMe ? lastMe.content : "暂无对话") + '</p>' +
          '</span>' +
          '<span class="ky-m-tm ky-num">' + esc(lastMe ? fmtRelTime(lastMe.created_at) : "") + '</span>' +
        '</button>';

        var cRows = st.contacts.map(function (c) {
          var bg = AVATAR_COLORS[c.avatar_tone] || "#34C759";
          var init = Array.from(String(c.name || "?"))[0] || "?";
          return '<button type="button" class="ky-msg-row" data-cid="' + c.id + '">' +
            '<span>' + (c.unread_count > 0 ? '<span class="ky-udot" style="display:block"></span>' : '') + '</span>' +
            '<span class="ky-av" style="background:' + bg + '">' + esc(init) + '</span>' +
            '<span style="min-width:0">' +
              '<span class="ky-m-top"><span class="ky-m-name">' + esc(c.name) + '</span><span class="ky-m-tag">' + esc(c.relation_tag) + '</span></span>' +
              '<p class="ky-m-prev">' + esc(c.last_preview || "…") + '</p>' +
            '</span>' +
            '<span class="ky-m-tm ky-num">' + esc(fmtRelTime(c.last_message_at)) + '</span>' +
          '</button>';
        }).join("");

        $screen.innerHTML = appShellHTML(
          "信息", "桌面", esc((st.contacts.length + 1) + " 个会话"),
          '<div class="ky-group">' + meRow + cRows + '</div>',
          "「我」直接引用原会话 · 生活圈按世界观生成 · 只读"
        );
      }).catch(function () {});
    }

    function openMeThread() {
      if (st.meMessages) { renderMeThread(); return; }
      st.view = "chat-me";
      $screen.innerHTML = appShellHTML(
        "我（原会话）", "信息", "",
        '<div class="ky-empty-sub">正在载入……</div>',
        "直接引用原会话 · 只读不扣费", { compact: true }
      );
      H.api("/api/personas/" + pid + "/messages").then(function (res) {
        if (!isCurrent() || st.view !== "chat-me") return;
        st.meMessages = (res && res.messages) || [];
        if (st.overview && st.meMessages.length) {
          st.overview.last_me_message = st.meMessages[st.meMessages.length - 1];
        }
        renderMeThread();
      }).catch(function () {
        if (!isCurrent() || st.view !== "chat-me") return;
        $screen.innerHTML = appShellHTML(
          "我（原会话）", "信息", "",
          '<div class="ky-empty-sub">原会话加载失败，点左上角返回再试。</div>',
          "直接引用原会话 · 只读不扣费", { compact: true }
        );
      });
    }

    function currentWallpaperMeta(isPinnedMe) {
      var prof = (st.overview && st.overview.profile) || {};
      var id = (isPinnedMe && prof.pinned_chat_wall) ? prof.pinned_chat_wall : prof.chat_wallpaper;
      return WALLPAPER_META.filter(function (w) { return w.id === id; })[0] || WALLPAPER_META[0];
    }

    function renderMeThread() {
      st.view = "chat-me";
      var msgs = st.meMessages || [];
      var wp = currentWallpaperMeta(true);
      var bubbles = msgs.length ? msgs.map(function (m) {
        // 在 TA 的手机里看：角色自己发的在右侧（out），玩家发的在左侧（in）
        var side = m.role === "assistant" ? "out" : "in";
        return '<div class="ky-b-row ' + side + '">' +
          '<div class="ky-bbl">' + esc(m.content) + '</div>' +
          '<span class="ky-b-ts ky-num">' + esc(fmtRelTime(m.created_at)) + '</span>' +
        '</div>';
      }).join("") : '<div class="ky-empty-sub">还没有聊天记录</div>';
      var wpBtn = '<button type="button" class="ky-wp-btn" data-act="cycle-wp" data-pinned="1">' + esc(wp.name) + '</button>';
      $screen.innerHTML = appShellHTML(
        "我（原会话）", "信息", wpBtn,
        '<div class="ky-bubbles">' + bubbles + '</div>',
        "直接引用原会话 · 只读不扣费 · 右上角可换审美背景",
        { compact: true, chatTheme: true, isPinnedMe: true }
      );
      var bd = document.getElementById("kyAppBody");
      if (bd) bd.scrollTop = bd.scrollHeight;
    }

    function openContactThread(cid) {
      st.view = "chat-contact";
      $screen.innerHTML = appShellHTML("对话", "信息", "", '<div class="ky-empty-sub">正在载入……</div>', "只读视角", { compact: true });
      H.api("/api/personas/" + pid + "/phone/contacts/" + cid + "/messages").then(function (res) {
        if (!isCurrent() || st.view !== "chat-contact") return;
        st.activeContact = res;
        if (st.contacts) {
          st.contacts.forEach(function (c) {
            if (c.id === cid) {
              if (c.unread_count > 0 && st.overview && st.overview.counts) {
                st.overview.counts.unread_count = Math.max(0, (st.overview.counts.unread_chats || 0) - c.unread_count);
                st.overview.counts.unread_chats = Math.max(0, (st.overview.counts.unread_chats || 0) - c.unread_count);
              }
              c.unread_count = 0;
            }
          });
        }
        paintContactThread();
        scheduleDwellReaction("contact_open", "chat_circle", cid);
      }).catch(function () {});
    }

    function paintContactThread() {
      var data = st.activeContact;
      if (!data) return;
      var c = data.contact;
      var wp = currentWallpaperMeta(false);
      var bubbles = (data.messages || []).map(function (m) {
        var side = m.sender_role === "persona" ? "out" : "in";
        return '<div class="ky-b-row ' + side + '">' +
          (c.is_group && side === "in" ? '<span class="ky-b-lbl">' + esc(m.sender_name) + '</span>' : '') +
          '<div class="ky-bbl">' + esc(m.content) + '</div>' +
          '<span class="ky-b-ts ky-num">' + esc(fmtRelTime(m.display_at)) + '</span>' +
        '</div>';
      }).join("");
      var wpBtn = '<button type="button" class="ky-wp-btn" data-act="cycle-wp" data-pinned="0">' + esc(wp.name) + '</button>';
      $screen.innerHTML = appShellHTML(
        c.name, "信息", wpBtn,
        '<div class="ky-bubbles">' + bubbles + '</div>',
        "角色专属审美背景 · 上滑弹窗暂不查看，轻点回主聊天",
        { compact: true, chatTheme: true, isPinnedMe: false }
      );
      var bd = document.getElementById("kyAppBody");
      if (bd) bd.scrollTop = bd.scrollHeight;
    }

    function cycleWallpaper(isPinned) {
      if (!st.overview || !st.overview.profile) return;
      var cur = currentWallpaperMeta(isPinned);
      var idx = WALLPAPER_META.findIndex(function (w) { return w.id === cur.id; });
      var next = WALLPAPER_META[(idx + 1) % WALLPAPER_META.length];
      var payload = isPinned ? { pinned_chat_wall: next.id } : { chat_wallpaper: next.id };
      H.api("/api/personas/" + pid + "/phone/profile", {
        method: "PATCH",
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!isCurrent() || !res || !res.profile) return;
        st.overview.profile = res.profile;
        if (st.view === "chat-me") renderMeThread();
        else if (st.view === "chat-contact") paintContactThread();
      }).catch(function () {});
    }

    function loadModule(mod, cb) {
      if (st.itemsCache[mod]) { cb(st.itemsCache[mod]); return; }
      H.api("/api/personas/" + pid + "/phone/modules/" + mod + "/items").then(function (res) {
        if (!isCurrent()) return;
        st.itemsCache[mod] = (res && res.items) || [];
        cb(st.itemsCache[mod]);
      }).catch(function () { cb([]); });
    }

    function openMemoApp() {
      st.view = "memo";
      $screen.innerHTML = appShellHTML("备忘录", "桌面", "", '<div class="ky-empty-sub">正在载入……</div>', "只读记录", { notes: true });
      loadModule("memo", function (items) {
        if (!isCurrent() || st.view !== "memo") return;
        var rows = items.length ? items.map(function (m) {
          return '<button type="button" class="ky-note-row" data-memo-id="' + m.id + '">' +
            '<h3 class="ky-note-t">' + esc(m.title) + '</h3>' +
            '<p class="ky-note-m"><span class="ky-note-d ky-num">' + esc(fmtRelTime(m.display_at)) + '</span>' + esc(m.body) + '</p>' +
            (m.event_outdated ? '<span class="ky-tag-outdated">关联日程已改期</span>' : '') +
          '</button>';
        }).join("") : '<div class="ky-empty-sub">暂无备忘录</div>';
        $screen.innerHTML = appShellHTML("备忘录", "桌面", esc(items.length + " 篇"), '<div class="ky-group">' + rows + '</div>', "角色随手记录 · 写入后不可编辑", { notes: true });
        scheduleDwellReaction("module_open", "memo", items[0] ? items[0].id : 0);
      });
    }

    function openMemoDetail(mid) {
      var list = st.itemsCache.memo || [];
      var found = list.filter(function (x) { return x.id === mid; })[0];
      if (!found) return;
      st.view = "memo-detail";
      st.activeMemo = found;
      $screen.innerHTML = appShellHTML(
        "备忘录", "备忘录", esc(fmtRelTime(found.display_at)),
        '<article class="ky-note-detail">' +
          '<h2>' + esc(found.title) + '</h2>' +
          (found.event_outdated ? '<span class="ky-tag-outdated" style="align-self:flex-start">关联日程已改期</span>' : '') +
          '<p>' + esc(found.body) + '</p>' +
        '</article>',
        "只读记录 · 不可编辑或删除",
        { notes: true, compact: true }
      );
      scheduleDwellReaction("item_open", "memo", mid);
    }

    function openBankApp() {
      st.view = "bank";
      $screen.innerHTML = appShellHTML("钱包", "桌面", "只读", '<div class="ky-empty-sub">正在载入……</div>', "虚拟世界观资产");
      loadModule("bank_tx", function (items) {
        if (!isCurrent() || st.view !== "bank") return;
        paintBank(items);
        scheduleDwellReaction("bank_balance", "bank", 0);
      });
    }

    function paintBank(items) {
      var prof = (st.overview && st.overview.profile) || {};
      var balStr = st.hideBalance ? "¥••••••" : fmtMinorMoney(prof.bank_balance_minor, prof.bank_currency);
      var rows = items.length ? items.map(function (t) {
        var dir = (t.meta && t.meta.direction) === "in" ? "in" : "out";
        var sign = dir === "in" ? "+" : "-";
        var amt = sign + fmtMinorMoney(t.meta && t.meta.amount_minor, prof.bank_currency);
        return '<button type="button" class="ky-tx-item" data-tx-id="' + t.id + '">' +
          '<span style="min-width:0"><p class="ky-tx-n">' + esc(t.title) + '</p><p class="ky-tx-d ky-num">' + esc(fmtRelTime(t.display_at) + (t.body ? " · " + t.body : "")) + '</p></span>' +
          '<span class="ky-tx-p ky-num ' + dir + '">' + esc(amt) + '</span>' +
        '</button>';
      }).join("") : '<div class="ky-empty-sub">暂无流水记录</div>';

      var body = '<div class="ky-apple-card">' +
        '<div class="ky-ac-top"><span>' + esc(prof.bank_name || "虚拟储蓄卡") + '</span><span class="ky-num">•••• ' + esc(prof.bank_card_last4 || "0418") + '</span></div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between">' +
          '<p class="ky-ac-bal ky-num">' + esc(balStr) + '</p>' +
          '<button type="button" class="ky-ac-eye" data-act="toggle-bal" aria-label="切换余额显示"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="3"/></svg></button>' +
        '</div>' +
        '<div class="ky-ac-bot"><span>剧情虚构余额（非真实账户）</span><span>只读</span></div>' +
      '</div>' +
      '<div style="font:600 13px/1 var(--ky-f-text);color:var(--ink-2);padding:4px 4px 0">最新交易</div>' +
      '<div class="ky-group">' + rows + '</div>';

      $screen.innerHTML = appShellHTML("钱包", "桌面", "只读", body, "虚拟世界观资产 · 与真实钱包完全隔离");
    }

    function openShopApp(initialTab) {
      st.view = "shop";
      if (initialTab) st.shopTab = initialTab;
      $screen.innerHTML = appShellHTML("购物", "桌面", "只读", '<div class="ky-empty-sub">正在载入……</div>', "虚拟购物清单");
      loadModule("shop_item", function (items) {
        if (!isCurrent() || st.view !== "shop") return;
        paintShop(items);
        scheduleDwellReaction(st.shopTab === "cart" ? "shop_cart" : "module_open", "shop", 0);
      });
    }

    function paintShop(items) {
      var prof = (st.overview && st.overview.profile) || {};
      var cartItems = items.filter(function (x) { return (x.meta && x.meta.shop_state) === "cart"; });
      var orderItems = items.filter(function (x) { return (x.meta && x.meta.shop_state) !== "cart"; });
      var shown = st.shopTab === "cart" ? cartItems : orderItems;
      var rows = shown.length ? shown.map(function (it) {
        var price = fmtMinorMoney(it.meta && it.meta.price_minor, prof.bank_currency);
        var lbl = (it.meta && it.meta.state_label) || (st.shopTab === "cart" ? "购物车" : "订单");
        return '<button type="button" class="ky-shop-row" data-shop-id="' + it.id + '">' +
          '<span class="ky-sh-ico"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg></span>' +
          '<span style="min-width:0"><p class="ky-sh-t">' + esc(it.title) + '</p><p class="ky-sh-n">' + esc(it.body) + '</p></span>' +
          '<span class="ky-sh-r"><span class="ky-sh-p ky-num">' + esc(price) + '</span><span class="ky-sh-s">' + esc(lbl) + '</span></span>' +
        '</button>';
      }).join("") : '<div class="ky-empty-sub">这一栏暂时为空</div>';

      var body = '<div class="ky-seg">' +
        '<button type="button" data-shop-tab="cart" aria-pressed="' + (st.shopTab === "cart" ? "true" : "false") + '">购物车 (' + cartItems.length + ')</button>' +
        '<button type="button" data-shop-tab="order" aria-pressed="' + (st.shopTab === "order" ? "true" : "false") + '">订单 (' + orderItems.length + ')</button>' +
      '</div><div class="ky-group">' + rows + '</div>';
      $screen.innerHTML = appShellHTML("购物", "桌面", "只读", body, "虚拟购物清单 · 仅作只读查看");
    }

    function openClockApp() {
      st.view = "clock";
      var d = new Date();
      var wk = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][d.getDay()];
      $screen.innerHTML = appShellHTML("时钟", "桌面", nowHM(),
        '<div class="ky-clockapp">' +
          '<p class="ky-clockapp-date">' + (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + wk + '</p>' +
          '<p class="ky-clockapp-time ky-num" id="kyClockAppTime">' + nowHM() + '</p>' +
          '<p class="ky-clockapp-sub">TA 的手机时间 · 和你此刻一样</p>' +
        '</div>',
        "深夜看表可以，别把 TA 的时间调乱");
    }

    function openSearchApp() {
      st.view = "search";
      $screen.innerHTML = appShellHTML("搜索", "桌面", "", '<div class="ky-empty-sub">正在载入……</div>', "剧情里的搜索，不是真实联网结果");
      loadModule("search", function (items) {
        if (!isCurrent() || st.view !== "search") return;
        if (items[0] && items[0].body && st.openSearches[items[0].id] === undefined) {
          st.openSearches[items[0].id] = true;
        }
        paintSearch(items);
        scheduleDwellReaction("module_open", "search", items[0] ? items[0].id : 0);
      });
    }

    function paintSearch(items) {
      var rows = items.length ? items.map(function (s) {
        var open = !!st.openSearches[s.id];
        return '<div class="ky-q-item" data-open="' + (open ? "true" : "false") + '">' +
          '<button type="button" class="ky-q-btn" data-q-id="' + s.id + '">' +
            '<span class="ky-q-txt">' + esc(s.title) + (s.body ? '<span class="ky-q-badge">碎念</span>' : '') + '</span>' +
            '<span class="ky-q-tm ky-num">' + esc(fmtRelTime(s.display_at)) + '</span>' +
          '</button>' +
          (s.body ? '<div class="ky-th-wrap"><div class="ky-th-in"><p class="ky-th-p">' + esc(s.body) + '</p></div></div>' : '') +
        '</div>';
      }).join("") : '<div class="ky-empty-sub">暂无搜索记录</div>';

      var body = '<div class="ky-searchbar">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>' +
        '<span>TA 最近的搜索</span>' +
      '</div><div class="ky-group">' + rows + '</div>';
      $screen.innerHTML = appShellHTML("搜索", "桌面", esc(items.length + " 条"), body, "剧情里的搜索，不是真实联网结果");
    }

    function render() {
      applyThemeClass();
      closePhoneSwitcher();
      syncPhoneChrome();
      if (st.view === "unbox") renderUnbox();
      else if (st.view === "lock") renderLock();
      else if (st.view === "home") renderHome();
    }

    function reloadOverview(targetView) {
      H.api("/api/personas/" + pid + "/phone").then(function (ov) {
        if (!isCurrent()) return;
        st.overview = ov;
        if (ov.live_session) st.session = ov.live_session;
        st.job = ov.inflight_job || null;
        if (!ov.initialized) {
          st.view = "unbox";
          render();
          if (st.job) watchJob(st.job.id);
          return;
        }
        st.view = targetView || "lock";
        render();
        if (st.job) watchJob(st.job.id);
      }).catch(function (err) {
        if (!isCurrent()) return;
        $screen.innerHTML = '<div class="ky-wall"><div class="ky-unbox-wrap"><div class="ky-unbox-sheet">' +
          '<h2 class="ky-ub-title">打不开手机</h2>' +
          '<p class="ky-ub-desc">' + esc((err && err.message) || "加载失败，请稍后再试。") + '</p>' +
          '<a class="ky-ub-cancel" href="#/chat/' + pid + '">返回聊天</a>' +
        '</div></div></div>';
      });
    }

    /* ===== 事件委托（严格 instanceof Element 防 SVG 点击失效） ===== */
    function onChange(e) {
      var t = e.target instanceof Element ? e.target : null;
      if (t && t.id === "kyChkLive") st.liveEnabledPref = t.checked;
    }

    function onClick(e) {
      var t = e.target instanceof Element ? e.target : null;
      if (!t || t.closest("#kyBanner")) return;

      if (st.charMenuOpen && !t.closest("#kyIosCharPop") && !t.closest("#kyIosCharBtn")) {
        setPhoneSwitcher(false);
      }
      var phoneGo = t.closest("[data-phone-go]");
      if (phoneGo) {
        var goPid = Number(phoneGo.getAttribute("data-phone-go"));
        if (goPid && goPid !== pid) location.hash = "#/phone/" + goPid;
        else setPhoneSwitcher(false);
        return;
      }

      var actBtn = t.closest("[data-act]");
      if (actBtn) {
        var act = actBtn.getAttribute("data-act");
        if (act === "start-job" || act === "retry-job") { startWholePhoneJob(); return; }
        if (act === "ask-update") { st.confirmUpdateInline = true; renderHome(); return; }
        if (act === "phone-switch") { setPhoneSwitcher(!st.charMenuOpen); return; }
        if (act === "phone-tip") { H.showToast(actBtn.getAttribute("data-tip") || "这是 TA 的手机。"); return; }
        if (act === "unlock") {
          ensureLiveSession().then(function () {
            if (!isCurrent()) return;
            st.view = "home";
            renderHome();
            scheduleDwellReaction("unlock", "", 0);
          });
          return;
        }
        if (act === "relock") { st.view = "lock"; dismissBanner(); renderLock(); return; }
        if (act === "back") {
          if (st.view === "chat-me" || st.view === "chat-contact") openChatApp();
          else if (st.view === "memo-detail") openMemoApp();
          else { st.view = "home"; renderHome(); }
          return;
        }
        if (act === "toggle-bal") {
          st.hideBalance = !st.hideBalance;
          paintBank(st.itemsCache.bank_tx || []);
          return;
        }
        if (act === "cycle-wp") {
          cycleWallpaper(actBtn.getAttribute("data-pinned") === "1");
          return;
        }
      }

      var lockJump = t.closest("[data-lock-jump]");
      if (lockJump) {
        var parts = String(lockJump.getAttribute("data-lock-jump") || "").split(":");
        ensureLiveSession().then(function () {
          if (!isCurrent()) return;
          if (parts[0] === "chat" && Number(parts[1]) > 0) openContactThread(Number(parts[1]));
          else if (parts[0] === "shop") openShopApp("order");
          else { st.view = "home"; renderHome(); }
        });
        return;
      }

      var openApp = t.closest("[data-open-app]");
      if (openApp) {
        var appName = openApp.getAttribute("data-open-app");
        if (appName === "chat") openChatApp();
        else if (appName === "memo") openMemoApp();
        else if (appName === "bank") openBankApp();
        else if (appName === "shop") openShopApp("cart");
        else if (appName === "search") openSearchApp();
        else if (appName === "clock") openClockApp();
        return;
      }

      if (t.closest("[data-open-me]")) { openMeThread(); return; }
      var cidBtn = t.closest("[data-cid]");
      if (cidBtn) { openContactThread(Number(cidBtn.getAttribute("data-cid"))); return; }
      var memoBtn = t.closest("[data-memo-id]");
      if (memoBtn) { openMemoDetail(Number(memoBtn.getAttribute("data-memo-id"))); return; }
      var txBtn = t.closest("[data-tx-id]");
      if (txBtn) { scheduleDwellReaction("item_open", "bank_tx", Number(txBtn.getAttribute("data-tx-id"))); return; }
      var sTab = t.closest("[data-shop-tab]");
      if (sTab) {
        st.shopTab = sTab.getAttribute("data-shop-tab");
        paintShop(st.itemsCache.shop_item || []);
        scheduleDwellReaction(st.shopTab === "cart" ? "shop_cart" : "module_open", "shop", 0);
        return;
      }
      var shopRow = t.closest("[data-shop-id]");
      if (shopRow) { scheduleDwellReaction("item_open", "shop_item", Number(shopRow.getAttribute("data-shop-id"))); return; }
      var qBtn = t.closest("[data-q-id]");
      if (qBtn) {
        var qid = Number(qBtn.getAttribute("data-q-id"));
        var list = st.itemsCache.search || [];
        var item = list.filter(function (x) { return x.id === qid; })[0];
        if (item && item.body) {
          st.openSearches[qid] = !st.openSearches[qid];
          paintSearch(list);
        }
      }
    }

    container.addEventListener("click", onClick);
    container.addEventListener("change", onChange);

    activeCleanup = function () {
      alive = false;
      clearInterval(clockId);
      if (st.jobPollTimer) clearInterval(st.jobPollTimer);
      if (st.jobAnimTimer) clearInterval(st.jobAnimTimer);
      if (st.dwellTimer) clearTimeout(st.dwellTimer);
      if (st.bannerHideTimer) clearTimeout(st.bannerHideTimer);
      timers.forEach(function (id) { clearTimeout(id); });
      container.removeEventListener("click", onClick);
      container.removeEventListener("change", onChange);
    };

    reloadOverview("lock");
  }

  window.KYPhone = { mount: mount };
})();
