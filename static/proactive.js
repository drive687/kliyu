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

  function detectEnv() {
    var ua = navigator.userAgent || "";
    if (/MicroMessenger|QQ\/|Weibo|ByteLocale|Aweme|XiaoHongShu/i.test(ua)) {
      return "inapp-webview";
    }
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var isStandalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true;
    if (isIOS && !isStandalone) {
      return "ios-need-install";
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
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
      });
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
    if (env === "inapp-webview") {
      return '<div class="proactive-env-banner"><strong>当前在应用内置浏览器中</strong>' +
        "微信 / 小红书 / 抖音内置页面不支持系统通知栏。请点右上角「···」，选择「在浏览器中打开」后再开启 " + esc(name) + " 的消息提醒。</div>";
    }
    if (env === "ios-need-install") {
      return '<div class="proactive-env-banner"><strong>iPhone / iPad 开启通知只需两步</strong>' +
        '<ol class="proactive-steps">' +
        "<li>点击 Safari 底部的 <b>分享图标</b>（方框向上箭头）</li>" +
        "<li>选择「<b>添加到主屏幕</b>」，然后从桌面图标重新打开跨领域，即可开启 " + esc(name) + " 的锁屏推送。</li>" +
        "</ol></div>";
    }
    if (env === "denied") {
      return '<div class="proactive-env-banner"><strong>浏览器已拦截本站通知</strong>' +
        "之前拒绝过系统通知，网页无法再次自动弹窗。请点击浏览器地址栏左侧的锁形/设置图标，将「通知」改为「允许」后刷新页面。</div>";
    }
    if (env === "unsupported") {
      return '<div class="proactive-env-banner"><strong>当前浏览器不支持系统通知栏</strong>' +
        "建议使用 Chrome、Edge 或最新版 Safari（iOS 需添加到主屏幕）。</div>";
    }
    return "";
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
        '<div><p class="proactive-eyebrow">来自 ' + esc(name) + " 的提醒请求</p>" +
        '<h2 class="proactive-title">让 ' + esc(name) + " 主动找你？</h2></div>" +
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
      '<p class="proactive-footer-note">随时可在聊天顶栏「主动消息」里关闭、调低频率或开启「锁屏隐藏正文」。</p>';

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
      : '<span class="proactive-status-pill is-off">○ 尚未授权通知栏</span>';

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
      '<p class="proactive-footer-note">所有主动消息均同步写入聊天记录，点开通知即可自然接话。AI 角色生成内容仅供成年人娱乐陪伴。</p>';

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
