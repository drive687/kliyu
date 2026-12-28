/* 跨领域 · 角色主动发消息与 Web Push 通知栏授权前端模块 v1.0 */
(function () {
  "use strict";

  var DISMISS_PREFIX = "ky_proactive_dismiss_";
  var COOLDOWN_MS = 7 * 24 * 3600 * 1000;
  var activeBackdrop = null;
  var shownInSession = {};

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._kyTimer);
    el._kyTimer = setTimeout(function () {
      el.classList.remove("show");
    }, 2800);
  }

  async function reqJson(url, opts) {
    var res = await fetch(url, Object.assign({
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" }
    }, opts || {}));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ("请求失败 (" + res.status + ")"));
    return data;
  }

  function detectPlatform() {
    var ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "android";
    if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      return "ios";
    }
    return "desktop";
  }

  function detectEnv() {
    var ua = navigator.userAgent || "";
    if (/MicroMessenger|QQ\/|Weibo|ByteLocale|Aweme|XiaoHongShu/i.test(ua)) {
      return "inapp-webview";
    }
    var platform = detectPlatform();
    var isStandalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
    if (platform === "ios" && !isStandalone) {
      return "ios-need-install";
    }
    // 0.12.133：安卓版 Edge 的 Web Push 目前是坏的——就算浏览器/系统通知都允许，
    // pushManager.subscribe() 也会抛 "push service error"，或者给 https://permanently-removed.invalid/…
    // 这种占位 endpoint（服务器根本送不到）。单独识别出来，别让它一直显示「尚未授权通知栏」。
    if (platform === "android" && /\bEdgA\//i.test(ua)) {
      return "edge-android";
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return "unsupported";
    }
    if (Notification.permission === "granted") return "granted";
    if (Notification.permission === "denied") return "denied";
    return "ready";
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function closeModal() {
    if (activeBackdrop && activeBackdrop.parentNode) {
      activeBackdrop.parentNode.removeChild(activeBackdrop);
    }
    activeBackdrop = null;
  }

  function renderBackdrop(html) {
    closeModal();
    var div = document.createElement("div");
    div.className = "proactive-backdrop";
    div.setAttribute("role", "dialog");
    div.setAttribute("aria-modal", "true");
    div.innerHTML = '<div class="proactive-sheet">' + html + "</div>";
    div.addEventListener("click", function (e) {
      if (e.target === div) closeModal();
    });
    document.body.appendChild(div);
    activeBackdrop = div;
    var closeBtn = div.querySelector("[data-proactive-close]");
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    return div;
  }

  function avatarNodeHtml(persona) {
    var av = persona && persona.appearance && persona.appearance.avatar;
    var initial = ((persona && persona.name) || "TA").slice(0, 1);
    if (av && av !== "") {
      return '<div class="proactive-lock-avatar"><img src="/api/personas/' + persona.id + '/avatar" alt=""></div>';
    }
    return '<div class="proactive-lock-avatar">' + esc(initial) + "</div>";
  }

  // 必须直接绑定在用户点击事件内同步触发 Notification.requestPermission()
  async function authorizeAndSubscribe(vapidPublicKey, personaId, sendConfirm) {
    var env = detectEnv();
    if (env === "inapp-webview" || env === "ios-need-install" || env === "unsupported") {
      return { ok: false, reason: env };
    }
    if (!vapidPublicKey) {
      throw new Error("服务端推送密钥尚未就绪");
    }
    var perm = Notification.permission;
    if (perm === "default") {
      perm = await Notification.requestPermission();
    }
    if (perm !== "granted") {
      return { ok: false, reason: perm };
    }

    var reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
        });
      } catch (subErr) {
        var smsg = String((subErr && (subErr.message || subErr.name)) || subErr || "");
        if (/push service|permission denied|could not connect|Registration failed/i.test(smsg)) {
          throw new Error("这个浏览器注册推送服务失败（常见于安卓版 Edge）。请换 Chrome 或 Firefox 打开本站再试。");
        }
        throw subErr;
      }
    }
    if (!sub || !sub.endpoint) throw new Error("这个浏览器没有给出推送地址，请换 Chrome 或 Firefox 再试。");
    if (/^https:\/\/permanently-removed\.invalid/i.test(String(sub.endpoint))) {
      throw new Error("这个浏览器给的是占位推送地址（安卓版 Edge 的已知问题），通知送不到。请换 Chrome 或 Firefox 打开本站再开启。");
    }
    var tz = "Asia/Shanghai";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    } catch (e) {}

    var resp = await reqJson("/api/push/subscribe", {
      method: "POST",
      body: JSON.stringify({
        subscription: sub.toJSON(),
        timezone: tz,
        persona_id: personaId || 0,
        send_confirm: sendConfirm !== false
      })
    });
    return { ok: true, confirm_sent: !!resp.confirm_sent };
  }

  function envBannerHtml(env, name) {
    var platform = detectPlatform();
    if (env === "inapp-webview") {
      return '<div class="proactive-env-banner"><strong>当前在应用内置浏览器中，无法直接弹系统通知</strong>' +
        "请点右上角「···」选择「在浏览器中打开」：" +
        '<ul class="proactive-steps">' +
        "<li><b>安卓手机</b>：用 Chrome、Firefox 或手机自带浏览器打开，点允许即可（安卓版 Edge 目前收不到网页推送）。</li>" +
        "<li><b>iPhone / iPad</b>：用 Safari 打开，添加到主屏幕后再从桌面打开。</li>" +
        "</ul></div>";
    }
    if (env === "ios-need-install") {
      return '<div class="proactive-env-banner"><strong>iPhone / iPad 开启通知只需两步</strong>' +
        '<ol class="proactive-steps">' +
        "<li>点击 Safari 底部的 <b>分享图标</b>（方框向上箭头）</li>" +
        "<li>选择「<b>添加到主屏幕</b>」，再从桌面图标打开，即可接收 " + esc(name) + " 的锁屏推送。</li>" +
        "</ol></div>";
    }
    if (env === "edge-android") {
      return '<div class="proactive-env-banner"><strong>安卓版 Edge 目前收不到网页推送通知</strong>' +
        "这不是你没开权限：就算「浏览器通知已允许 + 手机系统通知已允许」，安卓版 Edge 现在也送不到推送" +
        "（它可能直接报 push service error，或者只给一个 permanently-removed.invalid 的占位地址）。" +
        "请把本站链接复制到 <b>Chrome</b>、<b>Firefox</b> 或手机自带浏览器打开，再点「开启通知栏提醒」；" +
        "同一个账号，换一个浏览器重新开启就可以。</div>";
    }
    if (env === "denied") {
      if (platform === "android") {
        return '<div class="proactive-env-banner"><strong>浏览器已拦截本站通知（安卓）</strong>' +
          "请点击浏览器地址栏左侧图标 →「权限 / 网站设置」→「通知」改为<b>允许</b>，并确认手机系统设置里已允许该浏览器发通知，然后刷新页面。</div>";
      }
      if (platform === "ios") {
        return '<div class="proactive-env-banner"><strong>系统已关闭本站通知（iPhone / iPad）</strong>' +
          "请打开手机「设置 → 通知 → 跨领域」，打开「允许通知」后返回刷新。</div>";
      }
      return '<div class="proactive-env-banner"><strong>浏览器已拦截本站通知（电脑）</strong>' +
        "请点击浏览器地址栏左侧的锁形/设置图标，将「通知」改为<b>允许</b>后刷新页面。</div>";
    }
    if (env === "unsupported") {
      if (platform === "android") {
        return '<div class="proactive-env-banner"><strong>当前安卓浏览器暂不支持网页通知栏推送</strong>' +
          "部分精简/厂商自带浏览器会屏蔽网页推送，建议复制本站链接到 <b>Chrome、Firefox 或手机自带浏览器</b> 打开，点允许即可直接收到通知栏消息（无需装 App；安卓版 Edge 目前收不到网页推送）。</div>";
      }
      return '<div class="proactive-env-banner"><strong>当前浏览器不支持网页通知推送</strong>' +
        "请更换为最新版 <b>Chrome、Edge、Firefox 或 Safari</b> 打开本站。</div>";
    }
    if (env === "ready") {
      if (platform === "android") {
        return '<div class="proactive-env-banner"><strong>安卓手机直接开启（无需下载 App）</strong>' +
          "点下方按钮并在弹出框选择「<b>允许</b>」即可；如果收不到锁屏提醒，请在手机「设置 → 通知」确认已允许当前浏览器发通知，也可把本站「添加到主屏幕」更稳。</div>";
      }
      if (platform === "desktop") {
        return '<div class="proactive-env-banner"><strong>电脑浏览器直接开启（Windows / Mac 通用）</strong>' +
          "点下方按钮并在浏览器弹窗选择「<b>允许</b>」即可收到桌面通知（请确保系统勿扰/专注模式未静音浏览器）。</div>";
      }
    }
    return "";
  }

  function allDeviceGuideHtml() {
    return '<details class="proactive-guide">' +
      "<summary>不同设备怎么开启通知栏？（安卓 / 电脑 / iPhone）</summary>" +
      '<div class="proactive-guide-body">' +
        "<p><b>安卓手机（华为 / 小米 / OPPO / vivo / 三星等）</b>：无需装 App。用 <b>Chrome、Firefox 或支持推送的系统浏览器</b>打开本站（安卓版 Edge 目前收不到网页推送，别用它），点上方开启并选择「允许」即可；建议在手机「设置 → 通知」打开该浏览器的锁屏与横幅通知。</p>" +
        "<p><b>Windows / Mac 电脑</b>：用 Chrome、Edge、Firefox 或 Safari 打开本站，点开启并允许通知即可在电脑右上/右下角收到提醒。</p>" +
        "<p><b>iPhone / iPad（iOS 16.4+）</b>：用 Safari 打开 → 点底部分享 →「添加到主屏幕」→ 从桌面图标进入后再点开启。</p>" +
        "<p><b>微信 / QQ / 小红书内打开</b>：内置网页不支持推送，需先点右上角「···」→「在浏览器中打开」。</p>" +
      "</div>" +
    "</details>";
  }

  function isDismissedRecently(pid) {
    try {
      var ts = Number(localStorage.getItem(DISMISS_PREFIX + pid) || 0);
      return ts > 0 && (Date.now() - ts) < COOLDOWN_MS;
    } catch (e) {
      return false;
    }
  }

  function markDismissed(pid) {
    try {
      localStorage.setItem(DISMISS_PREFIX + pid, String(Date.now()));
    } catch (e) {}
  }

  async function maybeShowSoftPrompt(persona, userMsgCount) {
    if (!persona || !persona.id) return;
    if (Number(userMsgCount || 0) < 3) return;
    if (shownInSession[persona.id]) return;
    if (isDismissedRecently(persona.id)) return;

    var env = detectEnv();
    if (env === "granted" || env === "denied" || env === "unsupported") return;

    shownInSession[persona.id] = true;
    try {
      var data = await reqJson("/api/personas/" + persona.id + "/proactive");
      if (data.subscribed_count > 0 && env === "granted") return;
      openSoftPromptModal(persona, data, env);
    } catch (e) {}
  }

  function openSoftPromptModal(persona, data, env) {
    var sp = (data && data.soft_prompt) || {};
    var name = persona.name || "TA";
    var canDirectAsk = (env === "ready");
    var html =
      '<div class="proactive-head">' +
        '<div><h2 class="proactive-title">' + esc(name) + "</h2></div>" +
        '<button type="button" class="proactive-close" data-proactive-close aria-label="关闭">×</button>' +
      "</div>" +
      '<p class="proactive-quote">「' + esc(sp.ask_line || "把通知栏提醒开一下吧，我有空会直接发你。") + "」</p>" +
      '<div class="proactive-lock-preview">' +
        avatarNodeHtml(persona) +
        '<div class="proactive-lock-body">' +
          '<div class="proactive-lock-top">' +
            '<span class="proactive-lock-name">' + esc(name) + "</span>" +
            '<span class="proactive-lock-time">刚刚</span>' +
          "</div>" +
          '<div class="proactive-lock-msg">' + esc(sp.preview_text || "忙完了没，回我一句。") + "</div>" +
        "</div>" +
      "</div>" +
      envBannerHtml(env, name) +
      '<div class="proactive-actions">' +
        '<button type="button" class="btn btn-ghost" id="proactive-decline">' + esc(sp.decline_label || "先不用") + "</button>" +
        (canDirectAsk
          ? '<button type="button" class="btn btn-ink" id="proactive-accept">' + esc(sp.accept_label || "好，开着吧") + "</button>"
          : '<button type="button" class="btn btn-ink" data-proactive-close>我知道了</button>') +
      "</div>" +
      '<p class="proactive-footer-note">随时可在顶栏「主动消息」里关闭、调频率或开启锁屏隐藏正文。</p>' +
      allDeviceGuideHtml();

    var box = renderBackdrop(html);
    var declineBtn = box.querySelector("#proactive-decline");
    if (declineBtn) {
      declineBtn.addEventListener("click", function () {
        markDismissed(persona.id);
        closeModal();
      });
    }
    var acceptBtn = box.querySelector("#proactive-accept");
    if (acceptBtn) {
      acceptBtn.addEventListener("click", async function () {
        acceptBtn.disabled = true;
        acceptBtn.textContent = "正在开启…";
        try {
          var res = await authorizeAndSubscribe(data.vapid_public_key, persona.id, true);
          if (res.ok) {
            closeModal();
            showToast(res.confirm_sent ? (name + " 已发来一条测试通知") : "已开启通知栏提醒");
          } else if (res.reason === "denied") {
            closeModal();
            showToast("你拒绝了通知权限，后续可在浏览器设置里手动开启");
          } else {
            acceptBtn.disabled = false;
            acceptBtn.textContent = sp.accept_label || "好，开着吧";
          }
        } catch (err) {
          showToast(err.message || "开启失败，请稍后重试");
          acceptBtn.disabled = false;
          acceptBtn.textContent = sp.accept_label || "好，开着吧";
        }
      });
    }
  }

  async function openSettingsModal(persona) {
    if (!persona || !persona.id) return;
    var env = detectEnv();
    var loadingBox = renderBackdrop(
      '<div class="proactive-head"><div><p class="proactive-eyebrow">主动消息</p>' +
      '<h2 class="proactive-title">' + esc(persona.name) + " 的通知设置</h2></div>" +
      '<button type="button" class="proactive-close" data-proactive-close aria-label="关闭">×</button></div>' +
      '<p class="proactive-quote">正在读取角色定制设置…</p>'
    );

    var data;
    try {
      data = await reqJson("/api/personas/" + persona.id + "/proactive");
    } catch (err) {
      closeModal();
      showToast(err.message || "读取通知设置失败");
      return;
    }
    if (activeBackdrop !== loadingBox) return;

    var sp = data.soft_prompt || {};
    var uPrefs = data.user_prefs || {};
    var pPrefs = data.persona_prefs || {};
    var isSubscribed = (env === "granted" && Number(data.subscribed_count || 0) > 0);
    var freq = pPrefs.frequency || "normal";

    var statusHtml = isSubscribed
      ? '<span class="proactive-status-pill">● 通知栏已连接</span>'
      : (env === "edge-android"
          ? '<span class="proactive-status-pill is-off">○ 安卓版 Edge 收不到网页推送，请换 Chrome / Firefox</span>'
          : '<span class="proactive-status-pill is-off">○ 尚未授权通知栏</span>');

    var authActionHtml = "";
    if (env === "ready" || (env === "granted" && !isSubscribed)) {
      authActionHtml =
        '<div class="proactive-actions" style="margin-bottom:14px">' +
          '<button type="button" class="btn btn-ink" id="proactive-enable-btn">' +
            esc(sp.accept_label || "开启通知栏提醒") +
          "</button>" +
        "</div>";
    }

    var html =
      '<div class="proactive-head">' +
        '<div><p class="proactive-eyebrow">主动发消息 · ' + statusHtml + "</p>" +
        '<h2 class="proactive-title">' + esc(persona.name) + "</h2></div>" +
        '<button type="button" class="proactive-close" data-proactive-close aria-label="关闭">×</button>' +
      "</div>" +
      '<p class="proactive-quote">「' + esc(sp.ask_line || "") + "」</p>" +
      '<div class="proactive-lock-preview">' +
        avatarNodeHtml(persona) +
        '<div class="proactive-lock-body">' +
          '<div class="proactive-lock-top">' +
            '<span class="proactive-lock-name">' + esc(persona.name) + "</span>" +
            '<span class="proactive-lock-time">预览</span>' +
          "</div>" +
          '<div class="proactive-lock-msg" id="proactive-preview-line">' +
            esc(uPrefs.hide_preview ? "发来一条新消息" : (sp.preview_text || "")) +
          "</div>" +
        "</div>" +
      "</div>" +
      envBannerHtml(env, persona.name) +
      authActionHtml +
      '<div class="proactive-section">' +
        '<div class="proactive-row">' +
          '<div><div class="proactive-row-label">允许 ' + esc(persona.name) + ' 主动找我</div>' +
          '<div class="proactive-row-sub">连续 2 条未回会自动暂停，不死缠烂打</div></div>' +
          '<input type="checkbox" id="proactive-persona-toggle" ' + (pPrefs.enabled ? "checked" : "") + ">" +
        "</div>" +
        '<div class="proactive-row">' +
          '<div><div class="proactive-row-label">主动频率</div><div class="proactive-row-sub">自动加随机时间抖动，避免闹钟感</div></div>' +
          '<div class="proactive-seg" id="proactive-freq-seg">' +
            '<button type="button" data-freq="low" class="' + (freq === "low" ? "is-active" : "") + '">克制</button>' +
            '<button type="button" data-freq="normal" class="' + (freq === "normal" ? "is-active" : "") + '">自然</button>' +
            '<button type="button" data-freq="high" class="' + (freq === "high" ? "is-active" : "") + '">粘人</button>' +
          "</div>" +
        "</div>" +
        '<div class="proactive-row">' +
          '<div><div class="proactive-row-label">锁屏隐藏消息正文</div><div class="proactive-row-sub">防社死：仅显示「发来一条新消息」</div></div>' +
          '<input type="checkbox" id="proactive-hide-preview" ' + (uPrefs.hide_preview ? "checked" : "") + ">" +
        "</div>" +
        '<div class="proactive-row">' +
          '<div><div class="proactive-row-label">免打扰时段</div><div class="proactive-row-sub">此期间不弹系统通知</div></div>' +
          '<div class="proactive-time-row">' +
            '<input type="time" id="proactive-quiet-start" value="' + esc(uPrefs.quiet_start || "23:30") + '">' +
            "<span>—</span>" +
            '<input type="time" id="proactive-quiet-end" value="' + esc(uPrefs.quiet_end || "07:30") + '">' +
          "</div>" +
        "</div>" +
      "</div>" +
      '<div class="proactive-section">' +
        '<div class="proactive-actions">' +
          '<button type="button" class="btn btn-ghost" id="proactive-test-btn">让 ' + esc(persona.name) + ' 现在发一条试试</button>' +
        "</div>" +
      "</div>" +
      '<p class="proactive-footer-note">主动发来的消息会直接留在聊天记录里，点开就能接着聊。</p>' +
      allDeviceGuideHtml();

    var box = renderBackdrop(html);

    var enableBtn = box.querySelector("#proactive-enable-btn");
    if (enableBtn) {
      enableBtn.addEventListener("click", async function () {
        enableBtn.disabled = true;
        enableBtn.textContent = "正在连接通知栏…";
        try {
          var res = await authorizeAndSubscribe(data.vapid_public_key, persona.id, true);
          if (res.ok) {
            showToast(res.confirm_sent ? (persona.name + " 已发来一条确认通知") : "通知栏授权成功");
            openSettingsModal(persona);
          } else {
            showToast("未获得通知权限");
            openSettingsModal(persona);
          }
        } catch (err) {
          showToast(err.message || "开启失败");
          enableBtn.disabled = false;
          enableBtn.textContent = sp.accept_label || "开启通知栏提醒";
        }
      });
    }

    var pToggle = box.querySelector("#proactive-persona-toggle");
    if (pToggle) {
      pToggle.addEventListener("change", async function () {
        try {
          await reqJson("/api/personas/" + persona.id + "/proactive", {
            method: "PATCH",
            body: JSON.stringify({ enabled: pToggle.checked })
          });
          showToast(pToggle.checked ? "已开启主动找你" : "已暂停该角色主动发消息");
        } catch (err) {
          showToast(err.message || "保存失败");
        }
      });
    }

    var seg = box.querySelector("#proactive-freq-seg");
    if (seg) {
      seg.addEventListener("click", async function (e) {
        var btn = e.target.closest("button[data-freq]");
        if (!btn) return;
        var nextFreq = btn.getAttribute("data-freq");
        Array.prototype.forEach.call(seg.querySelectorAll("button"), function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        try {
          await reqJson("/api/personas/" + persona.id + "/proactive", {
            method: "PATCH",
            body: JSON.stringify({ frequency: nextFreq })
          });
          showToast("已调整主动频率");
        } catch (err) {
          showToast(err.message || "保存失败");
        }
      });
    }

    var hideChk = box.querySelector("#proactive-hide-preview");
    var qStart = box.querySelector("#proactive-quiet-start");
    var qEnd = box.querySelector("#proactive-quiet-end");
    async function saveUserPrefs() {
      var prevLine = box.querySelector("#proactive-preview-line");
      if (prevLine) {
        prevLine.textContent = hideChk.checked ? "发来一条新消息" : (sp.preview_text || "");
      }
      try {
        await reqJson("/api/push/prefs", {
          method: "PATCH",
          body: JSON.stringify({
            hide_preview: hideChk.checked,
            quiet_start: qStart.value || "23:30",
            quiet_end: qEnd.value || "07:30"
          })
        });
        showToast("已保存通知偏好");
      } catch (err) {
        showToast(err.message || "保存失败");
      }
    }
    if (hideChk) hideChk.addEventListener("change", saveUserPrefs);
    if (qStart) qStart.addEventListener("change", saveUserPrefs);
    if (qEnd) qEnd.addEventListener("change", saveUserPrefs);

    var testBtn = box.querySelector("#proactive-test-btn");
    if (testBtn) {
      testBtn.addEventListener("click", async function () {
        testBtn.disabled = true;
        testBtn.textContent = persona.name + " 正在想发什么…";
        try {
          var res = await reqJson("/api/personas/" + persona.id + "/proactive/test", { method: "POST", body: "{}" });
          closeModal();
          if (res.push_ok) {
            showToast("已推到通知栏：" + (res.content || ""));
          } else {
            showToast("已写入聊天记录（尚未授权通知栏，本次仅站内送达）");
          }
          // 触发聊天页刷新消息流
          if (typeof window.__kliyuRefreshChat === "function") {
            window.__kliyuRefreshChat(persona.id);
          } else {
            location.reload();
          }
        } catch (err) {
          showToast(err.message || "发送失败");
          testBtn.disabled = false;
          testBtn.textContent = "让 " + persona.name + " 现在发一条试试";
        }
      });
    }
  }

  function notifyOpenedFromPush(personaId) {
    if (!personaId) return;
    reqJson("/api/personas/" + personaId + "/proactive/opened", { method: "POST", body: "{}" }).catch(function () {});
  }

  window.KliyuProactive = {
    detectEnv: detectEnv,
    maybeShowSoftPrompt: maybeShowSoftPrompt,
    openSettingsModal: openSettingsModal,
    notifyOpenedFromPush: notifyOpenedFromPush
  };
})();
