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
  var booted = false;

  var state = {
    personas: [],
    newSource: "",
    newDraft: null,
    newFilled: [],
    newMeta: null,
    newModel: "",
    models: null,
    modelsPromise: null,
    chat: null,
    renderSeq: 0
  };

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

  function api(path, options) {
    var opts = Object.assign({}, options || {});
    if (opts.body && !opts.headers) {
      opts.headers = { "Content-Type": "application/json" };
    }
    return fetch(path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
        if (!res.ok) {
          var message = (data && data.error) || ("请求失败（" + res.status + "）");
          throw new Error(message);
        }
        return data;
      });
    });
  }

  function typeLabel(type) {
    return type === "story" ? "剧情型" : "陪伴型";
  }

  function prettyModel(id) {
    var s = String(id || "");
    if (/claude/i.test(s)) return "Claude";
    if (/gemini/i.test(s)) return "Gemini";
    if (/deepseek/i.test(s)) return "DeepSeek";
    if (/gpt/i.test(s)) return "GPT";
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
      '<circle class="mark-ink" cx="16" cy="20" r="11.5"/>' +
      '<circle class="mark-accent" cx="24" cy="20" r="11.5"/>' +
    "</svg>";

  function brandHTML() {
    return '<a class="brand" href="#/" aria-label="跨领域 首页">' + BRAND_SVG + "<span>跨领域</span></a>";
  }

  function topbarHTML() {
    return '<header class="topbar">' + brandHTML() +
      '<div class="top-right"><span class="adult" title="仅限 18 岁及以上">18+</span></div>' +
    "</header>";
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

  function personaCardHTML(p) {
    var tagline = p.tagline || "还没有一句话介绍。";
    return '<a class="persona-card" href="#/chat/' + p.id + '">' +
      '<div class="persona-top">' +
        '<span class="avatar ' + toneClass(p.name) + '" aria-hidden="true">' + esc(firstChar(p.name)) + "</span>" +
        '<div class="persona-text">' +
          "<h3>" + esc(p.name) + "</h3>" +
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

  function homeHTML(personas) {
    var cards = personas.map(personaCardHTML).join("");
    var count = personas.length ? personas.length + " 位" : "";
    return '<div class="page home">' +
      topbarHTML() +
      '<main class="home-main">' +
        '<section class="hero">' +
          '<div class="hero-copy">' +
            '<p class="eyebrow">把设定带进来</p>' +
            "<h1>把你想的<br>那个人，<br><span class=\"h1-em\">带进来。</span></h1>" +
            '<p class="lede">上传一段人设。TA 会有自己的口吻、脾气，和开口说的第一句话。</p>' +
            '<div class="hero-actions">' +
              '<a class="btn btn-ink" href="#/new">＋ 新建角色</a>' +
            "</div>" +
          "</div>" +
          '<div class="hero-art" aria-hidden="true">' +
            '<div class="hero-art-inner">' +
              vennSvg("hero-venn") +
              '<p class="art-caption">两个世界，在这里重叠。</p>' +
            "</div>" +
          "</div>" +
        "</section>" +
        '<section class="roster" aria-labelledby="roster-title">' +
          '<div class="section-head">' +
            '<h2 id="roster-title">你的角色</h2>' +
            '<span class="count">' + esc(count) + "</span>" +
          "</div>" +
          (personas.length ? '<div class="persona-grid">' + cards + "</div>" : emptyRosterHTML()) +
        "</section>" +
      "</main>" +
      '<footer class="foot">' +
        "<span>跨领域 · 第一步原型</span>" +
        "<span>角色由 AI 扮演 · 对话保存在这台机器上</span>" +
      "</footer>" +
    "</div>";
  }

  function renderHome() {
    var seq = ++state.renderSeq;
    state.chat = null;
    state.newDraft = null;
    state.newFilled = [];
    state.newMeta = null;
    state.newModel = "";
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas").then(function (data) {
      if (seq !== state.renderSeq) return;
      state.personas = (data && data.items) || [];
      app.innerHTML = homeHTML(state.personas);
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
      name: "", tagline: "", type: "companion", age: "", relation: "",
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
            '<button type="button" class="btn btn-ghost btn-small" id="file-btn">上传 .txt / .md</button>' +
            '<input type="file" id="file-input" accept=".txt,.md,.json,text/plain,text/markdown,application/json" hidden>' +
            '<span id="source-count" class="counter">0 字</span>' +
          "</div>" +
          '<button type="button" class="linklike" id="manual-btn">直接手填角色卡</button>' +
        "</div>" +
        '<div class="source-actions">' +
          '<button type="button" id="parse-btn" class="btn btn-ink">让 AI 帮我整理 →</button>' +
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

    $("#file-btn").addEventListener("click", function () { fileInput.click(); });
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (file.size > 300 * 1024) {
        showToast("这个文件太大了（最多 300 KB）。");
        fileInput.value = "";
        return;
      }
      file.text().then(function (text) {
        ta.value = text;
        state.newSource = text;
        updateCount();
        showToast("已读入：" + file.name);
        fileInput.value = "";
      }).catch(function () {
        showToast("这个文件读不出来，换成 .txt / .md 试试。");
        fileInput.value = "";
      });
    });

    parseBtn.addEventListener("click", function () {
      var text = ta.value.trim();
      if (text.length < 10) { showToast("再多写几句，AI 才整理得出来。"); return; }
      if (text.length > 24000) { showToast("太长了（最多 24000 字）。"); return; }
      parseBtn.disabled = true;
      parseBtn.textContent = "正在整理…";
      api("/api/personas/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text })
      }).then(function (data) {
        state.newSource = ta.value;
        state.newDraft = data.card;
        state.newFilled = Array.isArray(data.filled) ? data.filled : [];
        state.newMeta = {
          parse_model: data.parse_model || "",
          creative_model: data.creative_model || "",
          creative_error: data.creative_error || ""
        };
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
    }
    var type = card.type === "story" ? "story" : "companion";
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
            '<div class="type-options" role="radiogroup" aria-labelledby="type-label">' +
              option("companion", "陪伴", "日常关系里的说话") +
              option("story", "剧情", "有场景、有故事的扮演") +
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
            '<p class="hint">创建后，在聊天页顶部也能随时换。主模型没接上时，DeepSeek Flash 自动备选。</p>' +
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
      var newCard = {
        name: name,
        tagline: $("#f-tagline").value.trim(),
        type: type,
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
    var modelLabel = state.models ? modelDisplayName(persona.chat_model) : "选择";
    return '<div class="page chat-page">' +
      '<header class="chat-header"><div class="chat-header-inner">' +
        '<a class="back" href="#/" aria-label="返回角色列表">←</a>' +
        '<button type="button" class="who" id="open-card" aria-label="查看角色卡">' +
          '<span class="avatar ' + toneClass(persona.name) + '" aria-hidden="true">' + esc(firstChar(persona.name)) + "</span>" +
          '<span class="who-text">' +
            "<strong>" + name + "</strong>" +
            "<small>AI 角色 · " + esc(typeLabel(c.type)) + " · 18+</small>" +
          "</span>" +
        "</button>" +
        '<button type="button" class="model-btn" id="model-btn" aria-label="切换聊天模型">' +
          '<span class="model-btn-lead">模型</span>' +
          '<span class="model-btn-name" id="model-btn-name">' + esc(modelLabel) + "</span>" +
          '<span class="model-caret" aria-hidden="true">▾</span>' +
        "</button>" +
      "</div></header>" +
      '<main class="chat-scroll" id="chat-scroll">' +
        '<div class="chat-thread" id="chat-thread"></div>' +
      "</main>" +
      '<div class="composer-dock">' +
        '<form class="composer" id="composer" autocomplete="off">' +
          '<label class="sr-only" for="chat-input">对 ' + name + " 说</label>" +
          '<textarea id="chat-input" rows="1" maxlength="4000" placeholder="和 ' + name + ' 说点什么…"></textarea>' +
          '<button class="send" id="send-btn" type="submit" aria-label="发送">' +
            '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          "</button>" +
        "</form>" +
        '<p class="composer-hint">Enter 发送 · Shift + Enter 换行</p>' +
      "</div>" +
      '<dialog class="card-dialog" id="card-dialog" aria-label="角色卡"></dialog>' +
      '<dialog class="card-dialog model-dialog" id="model-dialog" aria-label="选择聊天模型"></dialog>' +
    "</div>";
  }

  function messageEl(m, persona) {
    var wrap = document.createElement("div");
    wrap.className = "msg " + (m.role === "assistant" ? "msg-a" : "msg-u");
    if (m.id) wrap.dataset.id = String(m.id);
    if (m.role === "assistant") {
      var who = document.createElement("div");
      who.className = "msg-who";
      who.appendChild(document.createTextNode((persona.name || "TA") + " · "));
      var ai = document.createElement("span");
      ai.className = "ai-mark";
      ai.textContent = "AI";
      who.appendChild(ai);
      wrap.appendChild(who);
    }
    var text = document.createElement("div");
    text.className = "msg-text";
    text.textContent = m.content || "";
    wrap.appendChild(text);
    return wrap;
  }

  function rebuildThread() {
    var chat = state.chat;
    var thread = $("#chat-thread");
    if (!chat || !thread) return;
    thread.innerHTML = "";
    var note = document.createElement("p");
    note.className = "chat-note";
    note.textContent = "你正在和 AI 扮演的「" + chat.persona.name + "」对话。TA 不是真人，回复由模型生成。";
    thread.appendChild(note);
    var msgs = chat.messages || [];
    msgs.forEach(function (m) { thread.appendChild(messageEl(m, chat.persona)); });
    if (!msgs.length) {
      var empty = document.createElement("p");
      empty.className = "chat-empty";
      empty.textContent = "还没开口。跟 TA 说第一句话吧。";
      thread.appendChild(empty);
    }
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

  function renderChat(pid) {
    var seq = ++state.renderSeq;
    state.chat = { personaId: pid, persona: null, messages: [], streaming: false };
    app.innerHTML = '<div class="loading">……</div>';
    api("/api/personas/" + pid).then(function (data) {
      if (seq !== state.renderSeq) return;
      state.chat = {
        personaId: pid,
        persona: data.persona,
        messages: data.messages || [],
        streaming: false
      };
      app.innerHTML = chatShellHTML(data.persona);
      rebuildThread();
      wireChat();
      scrollBottom($("#chat-scroll"));
      loadModels().then(updateModelButton).catch(function () {});
    }).catch(function (err) {
      if (seq !== state.renderSeq) return;
      app.innerHTML = errorPageHTML(err.message || "这个角色不存在。");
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
    }
    html += '<div class="sheet-foot"><button type="button" class="danger-link" id="delete-persona">删除这个角色</button></div>';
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
      if (!window.confirm("删除「" + chat.persona.name + "」和所有对话？这不可撤销。")) return;
      api("/api/personas/" + chat.personaId, { method: "DELETE" }).then(function () {
        dialog.close();
        location.hash = "#/";
      }).catch(function (err) {
        showToast(err.message || "删除失败。");
      });
    });
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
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

  function modelSheetHTML(current) {
    var items = (state.models && state.models.items) || [];
    var rows = items.map(function (m) {
      var active = m.id === current;
      return '<button type="button" class="model-row' + (active ? " is-current" : "") +
        '" data-model="' + esc(m.id) + '">' +
        '<span class="model-row-top"><strong>' + esc(m.name) + "</strong>" +
          (m.group ? '<span class="tag">' + esc(m.group) + "</span>" : "") +
          (m.badge && m.badge !== m.group ? '<span class="model-badge">' + esc(m.badge) + "</span>" : "") +
          (active ? '<span class="model-current">使用中</span>' : "") +
        "</span>" +
        (m.note ? '<span class="model-row-note">' + esc(m.note) + "</span>" : "") +
      "</button>";
    }).join("");
    return '<div class="card-sheet model-sheet">' +
      '<div class="sheet-head">' +
        '<div><p class="eyebrow">聊天模型</p><h2 class="sheet-name">让谁来演 TA？</h2></div>' +
        '<button type="button" class="sheet-close" id="model-sheet-close" aria-label="关闭">×</button>' +
      "</div>" +
      '<p class="model-sheet-note">选完，这个角色就用这个模型说话。它没接上时，DeepSeek Flash 会自动顶上。现在还没有计费。</p>' +
      '<div class="model-list">' + rows + "</div>" +
    "</div>";
  }

  function chooseChatModel(model) {
    var chat = state.chat;
    var dialog = $("#model-dialog");
    if (!chat) return;
    if (chat.persona.chat_model === model) { if (dialog) dialog.close(); return; }
    api("/api/personas/" + chat.personaId, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_model: model })
    }).then(function (data) {
      if (state.chat === chat) {
        chat.persona.chat_model = data.persona.chat_model;
        chat.persona.updated_at = data.persona.updated_at;
        updateModelButton();
      }
      if (dialog) dialog.close();
      showToast("已换成 " + modelDisplayName(model));
    }).catch(function (err) {
      showToast(err.message || "切换失败，再试一次。");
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
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    };
    if (state.models && state.models.items && state.models.items.length) { open(); return; }
    loadModels().then(open).catch(function () { showToast("模型列表暂时拿不到。"); });
  }

  function wireChat() {
    var ta = $("#chat-input");
    var form = $("#composer");
    if (!ta || !form) return;
    autoGrow(ta);
    ta.addEventListener("input", function () { autoGrow(ta); });
    ta.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        sendChat();
      }
    });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      sendChat();
    });
    $("#open-card").addEventListener("click", openCardDialog);
    $("#model-btn").addEventListener("click", openModelDialog);
  }

  function sendChat() {
    var chat = state.chat;
    if (!chat || chat.streaming) return;
    var ta = $("#chat-input");
    var sendBtn = $("#send-btn");
    var scroller = $("#chat-scroll");
    var thread = $("#chat-thread");
    if (!ta || !sendBtn || !scroller || !thread) return;
    var text = ta.value.trim();
    if (!text) return;
    if (text.length > 4000) { showToast("这太长了，分几段说给 TA 听。"); return; }

    chat.streaming = true;
    sendBtn.disabled = true;
    ta.value = "";
    autoGrow(ta);

    var oldEmpty = thread.querySelector(".chat-empty");
    if (oldEmpty) oldEmpty.remove();

    var userEl = messageEl({ role: "user", content: text }, chat.persona);
    var assistantEl = messageEl({ role: "assistant", content: "" }, chat.persona);
    var assistantText = assistantEl.querySelector(".msg-text");
    assistantText.classList.add("is-streaming");
    assistantText.textContent = "……";
    thread.appendChild(userEl);
    thread.appendChild(assistantEl);
    scrollBottom(scroller);

    var assistantContent = "";
    var failure = null;
    var doneEvent = null;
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
          if (assistantText.textContent === "……") assistantText.textContent = "";
          assistantContent += ev.delta;
          assistantText.textContent = assistantContent;
          if (nearBottom(scroller)) scrollBottom(scroller);
        } else if (ev.error) {
          failure = ev.error;
        } else if (ev.done) {
          doneEvent = ev;
        }
      }
    };

    fetch("/api/personas/" + chat.personaId + "/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text })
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
            if (failure) throw new Error(failure);
            if (!assistantContent.trim()) throw new Error("TA 没有回答，再试一次。");
            assistantText.classList.remove("is-streaming");
            if (doneEvent && doneEvent.message_id) assistantEl.dataset.id = String(doneEvent.message_id);
            if (state.chat === chat) {
              chat.messages.push({ role: "user", content: text });
              chat.messages.push({ role: "assistant", content: assistantContent });
            }
            if (state.chat === chat && doneEvent && doneEvent.model &&
                doneEvent.model !== chat.persona.chat_model) {
              showToast("「" + modelDisplayName(chat.persona.chat_model) + "」这次没接上，" +
                modelDisplayName(doneEvent.model) + " 代答。", 4200);
            }
            return;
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
      // 失败：把刚画的两条收回去，跟服务器对齐
      userEl.remove();
      assistantEl.remove();
      if (ta && document.body.contains(ta)) {
        ta.value = text;
        autoGrow(ta);
      }
      showToast(err.message || "发送失败，再试一次。", 4600);
      if (state.chat === chat) {
        return api("/api/personas/" + chat.personaId + "/messages").then(function (fresh) {
          if (state.chat !== chat) return;
          chat.messages = (fresh && fresh.messages) || [];
          rebuildThread();
          scrollBottom($("#chat-scroll"));
        }).catch(function () { /* ignore resync failure */ });
      }
    }).then(function () {
      chat.streaming = false;
      if (state.chat === chat) {
        var btn = $("#send-btn");
        if (btn) btn.disabled = false;
        if (ta && document.body.contains(ta)) ta.focus();
      }
    });
  }

  // -----------------------------------------------------------------------
  // 路由 / 启动
  // -----------------------------------------------------------------------

  function route() {
    var hash = location.hash || "#/";
    if (hash === "#/" || hash === "#") { renderHome(); return; }
    if (hash === "#/new") { renderNew(); return; }
    var m = hash.match(/^#\/chat\/(\d+)$/);
    if (m) { renderChat(Number(m[1])); return; }
    location.hash = "#/";
  }

  function boot() {
    if (booted) return;
    booted = true;
    gate.hidden = true;
    window.addEventListener("hashchange", route);
    route();
    loadModels().catch(function () {});
  }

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
