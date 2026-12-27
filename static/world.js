/* =====================================================================
   跨领域 · 1vN 多人世界工坊与「剧情 ⇄ 多人」记忆互通前端模块 v1.0
   - 接入真实后端：/api/worlds、/api/worlds/parse、/api/worlds/<id>/generate-scenes、/api/worlds/<id>/chat
   - 支持单账号无限多座 1vN 世界、单世界挂载多本世界书
   - 与「剧情」单人角色双向共享好感度与在场/私聊记忆（零角色头像，纯文字名牌+低饱和圆点）
   ===================================================================== */
(function () {
  "use strict";

  var DOT_COLORS = ["var(--dot-0)", "var(--dot-1)", "var(--dot-2)", "var(--dot-3)", "var(--dot-4)"];
  var RATIO_META = {
    "9:16": { label: "9:16 竖屏", cssClass: "ratio-9-16", short: "手机推荐" },
    "3:4":  { label: "3:4 竖版",  cssClass: "ratio-3-4",  short: "平板/通用" },
    "16:9": { label: "16:9 横屏", cssClass: "ratio-16-9", short: "电脑宽屏" }
  };
  var ROOM_INFO = {
    "south-room": "3F 南间：方铮的住处，朝南采光最好，靠窗架着绘图桌。",
    "attic-store": "3F 储物阁楼：堆着换季被褥和未拆封旧纸箱。",
    "study": "2F 共享书房：策展画册与合租公约便签都在这里。",
    "terrace": "2F 露台与录音角：挂着暖黄防风灯，适合晚风小聊。",
    "wicker-chair": "1F 门厅与旧藤椅：断尾橘白猫「老四」的专属宝座。",
    "supper-table": "1F 餐厅与宵夜桌：每晚十点半后自然聚人的长木桌。"
  };
  var DEFAULT_REPLACEMENTS = [
    { name: "深夜预约制私厨吧台", prompt: "低照明预约制私厨吧台，深胡桃木台面与石材肌理，微距暖光克制高级，空景无人物。" },
    { name: "老洋房庭院宵夜长桌", prompt: "雨后老洋房庭院里的长木餐桌与温暖庭院灯，红砖绿植低饱和电影感，空景无人物。" },
    { name: "黑胶听音室微醺角落", prompt: "胡桃木黑胶架、真皮单人沙发与低角度壁灯，安静私密的听音室空景无人物。" }
  ];

  var ws = {
    container: null,
    mode: "hub",          // "hub" | "creator" | "template"
    theme: "light",
    worlds: [],
    storyPersonas: [],
    models: [],
    defaultModel: "",
    balanceCents: 0,
    sceneCostCents: 43,
    samples: {
      main_book: "",
      addon_book: "",
      tpl_images: {
        exterior: "/static/world-scene-exterior.jpg",
        supper: "/static/world-scene-supper.jpg",
        terrace: "/static/world-scene-terrace.jpg",
        moving: "/static/world-scene-moving.jpg"
      }
    },
    tplTab: "photo",
    tplRoomKey: "supper-table",
    preloadTemplate: false,

    // Current editing / active world state
    worldId: 0,
    step: 1,
    maxStep: 1,
    started: false,
    worldName: "",
    books: [],            // { id, name, chars, text, is_sample, charged }
    pasteText: "",
    includeEmbedded: true,
    uploadedChars: [],
    entries: [],
    chars: [],
    scenes: [],
    aesthetic: { era: "", classTone: "", material: "", customNote: "" },
    bgMode: "gen",
    aspectRatio: "9:16",
    activeSceneId: "",
    povCharId: "",
    scheduleMode: "natural",
    stageViewport: "phone",
    chatModel: "",
    messages: [],
    packOpen: false,
    editingEntryId: "",
    parsing: false,
    generatingScenes: false,
    sendingChat: false,
    parseIdemKey: "",
    chatIdem: null,        // { key: worldId+text, id } — 同一次发言失败重试沿用，成功清掉
    modalType: "",        // "" | "bill" | "delete"
    pendingDeleteId: 0
  };

  function host() { return window.KYWorldHost; }
  function esc(s) { return host().esc(s); }
  function money(c) { return host().money(c); }
  function toast(msg) { host().showToast(msg); }
  function wtitle(n) {
    var s = String(n || "未命名世界").trim() || "未命名世界";
    return (s.indexOf("《") >= 0 || s.indexOf("》") >= 0) ? s : ("《" + s + "》");
  }

  function loadSavedTheme() {
    try {
      var saved = localStorage.getItem("kly-world-theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch (e) {}
    // 0.12.130：没在本模块单独选过主题时，跟随全站夜间主题（html.ky-dark）。
    try {
      if (document.documentElement.classList.contains("ky-dark")) return "dark";
    } catch (e) {}
    return "light";
  }

  function resetDraft() {
    ws.worldId = 0;
    ws.step = 1;
    ws.maxStep = 1;
    ws.started = false;
    ws.worldName = "";
    ws.books = [];
    ws.pasteText = "";
    ws.includeEmbedded = true;
    ws.uploadedChars = [];
    ws.entries = [];
    ws.chars = [];
    ws.scenes = [];
    ws.aesthetic = { era: "", classTone: "", material: "", customNote: "" };
    ws.bgMode = "gen";
    ws.aspectRatio = "9:16";
    ws.activeSceneId = "";
    ws.povCharId = "";
    ws.scheduleMode = "natural";
    ws.stageViewport = "phone";
    ws.chatModel = ws.defaultModel || "";
    ws.messages = [];
    ws.editingEntryId = "";
    ws.parseIdemKey = "";
  }

  function hydrateWorld(detail) {
    ws.worldId = Number(detail.id || 0);
    ws.worldName = detail.name || "";
    ws.books = (detail.books || []).slice();
    ws.pasteText = "";
    ws.includeEmbedded = true;
    ws.uploadedChars = [];
    ws.entries = (detail.entries || []).slice();
    ws.chars = (detail.chars || []).slice();
    ws.scenes = (detail.scenes || []).slice();
    ws.aesthetic = Object.assign({ era: "", classTone: "", material: "", customNote: "" }, detail.aesthetic || {});
    ws.bgMode = detail.bg_mode || "gen";
    ws.aspectRatio = detail.aspect_ratio || "9:16";
    ws.activeSceneId = detail.active_scene_id || ((ws.scenes[0] && ws.scenes[0].id) || "");
    ws.povCharId = detail.pov_char_id || ((ws.chars[0] && ws.chars[0].id) || "");
    ws.scheduleMode = detail.schedule_mode || "natural";
    ws.stageViewport = ws.aspectRatio === "16:9" ? "wide" : "phone";
    ws.chatModel = detail.chat_model || ws.defaultModel || "";
    ws.step = Number(detail.step || 1);
    ws.maxStep = Math.max(ws.step, Number(detail.max_step || ws.step));
    ws.started = Boolean(detail.started);
    ws.messages = (detail.messages || []).slice();
    ws.editingEntryId = "";
  }

  function collectAllBooks() {
    var list = ws.books.slice();
    var pt = String(ws.pasteText || "").trim();
    if (pt) {
      list.push({
        id: "paste_" + pt.length,
        name: "补充粘贴世界书.md",
        chars: pt.length,
        text: pt,
        is_sample: false,
        charged: false
      });
    }
    return list;
  }

  function buildSavePayload(extra) {
    return Object.assign({
      name: String(ws.worldName || "").trim() || "未命名 1vN 世界",
      books: collectAllBooks(),
      entries: ws.entries,
      chars: ws.chars,
      scenes: ws.scenes,
      aesthetic: ws.aesthetic,
      bg_mode: ws.bgMode,
      aspect_ratio: ws.aspectRatio,
      active_scene_id: ws.activeSceneId,
      pov_char_id: ws.povCharId,
      schedule_mode: ws.scheduleMode,
      chat_model: ws.chatModel,
      step: ws.step,
      max_step: ws.maxStep,
      started: ws.started
    }, extra || {});
  }

  function persistWorld(extra) {
    var payload = buildSavePayload(extra);
    var req = ws.worldId
      ? host().api("/api/worlds/" + ws.worldId, { method: "PATCH", body: payload })
      : host().api("/api/worlds", { method: "POST", body: payload });
    return req.then(function (res) {
      if (res && res.world) hydrateWorld(res.world);
      if (res && typeof res.balance_cents === "number") {
        ws.balanceCents = res.balance_cents;
        host().syncBalance(res.balance_cents);
      }
      if (res && Array.isArray(res.personas)) {
        host().syncPersonas(res.personas);
        ws.storyPersonas = res.personas.filter(function (p) { return p.type === "story"; });
      }
      return host().api("/api/worlds").then(function (listData) {
        if (listData && Array.isArray(listData.items)) {
          ws.worlds = listData.items;
          host().syncWorlds(listData.items);
        }
        return res;
      });
    });
  }

  function sceneImageSrc(sc) {
    if (!sc) return "";
    if (sc.imageUrl) return sc.imageUrl;
    if (sc.generated && sc.tplKey && ws.samples.tpl_images[sc.tplKey]) {
      return ws.samples.tpl_images[sc.tplKey];
    }
    return "";
  }

  function isSceneReadyForRatio(sc) {
    return Boolean(sc && sc.generated && (sc.generatedRatio || "9:16") === ws.aspectRatio && (sc.imageUrl || sc.tplKey));
  }

  function pendingScenesToGen() {
    if (ws.bgMode !== "gen") return [];
    return ws.scenes.filter(function (s) {
      return s.selected && !isSceneReadyForRatio(s);
    });
  }

  /* =====================================================================
     HTML Rendering
     ===================================================================== */
  function topNavHTML() {
    var themeIcon = ws.theme === "dark"
      ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/>'
      : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    return (
      '<header class="gnav" role="banner">' +
        '<div class="gnav-in">' +
          '<a class="brand" href="#/" data-back-app="1" title="返回跨领域主对话列表">' +
            '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
            '<span>跨领域</span>' +
            '<span class="brand-sep" aria-hidden="true"></span>' +
            '<span class="brand-sub">1vN 多人世界</span>' +
          '</a>' +
          '<nav class="mode-switch" aria-label="多人世界导航">' +
            '<a href="#/worlds" aria-pressed="' + (ws.mode === "hub" ? "true" : "false") + '">我的世界 (' + ws.worlds.length + ')</a>' +
            '<a href="#/worlds/new" aria-pressed="' + (ws.mode === "creator" && !ws.worldId ? "true" : "false") + '">+ 新建世界</a>' +
            '<a href="#/worlds/template" aria-pressed="' + (ws.mode === "template" ? "true" : "false") + '">《梧桐四号》示例</a>' +
          '</nav>' +
          '<div class="gnav-act">' +
            '<a class="balance-pill" href="#/recharge" title="账户真实余额，点击前往充值">' +
              '<span class="bal-label">钱包</span>' +
              '<strong class="num">' + esc(money(ws.balanceCents)) + '</strong>' +
            '</a>' +
            '<button type="button" class="icon-btn" data-act="toggle-theme" aria-label="切换深浅主题" title="切换暖纸/暖黑主题">' +
              '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + themeIcon + '</svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</header>'
    );
  }

  function hubViewHTML() {
    var cards = ws.worlds.map(function (w) {
      var enabledChars = (w.chars || []).filter(function (c) { return c.enabled; });
      var preview = w.last_preview || "尚未开启对话，点击进入舞台开聊。";
      var bgInfo = w.bg_mode === "gen" && w.generated_scene_count > 0
        ? ("空景图 " + w.generated_scene_count + " 张")
        : "纯色/纸纹背景";
      return (
        '<article class="world-card">' +
          '<div class="world-card-top">' +
            '<span class="tag tag-accent num">' + (w.book_count || 1) + ' 本世界书</span>' +
            '<span class="caption">' + esc(bgInfo) + '</span>' +
          '</div>' +
          '<h3 class="world-name">' + esc(wtitle(w.name)) + '</h3>' +
          '<div class="world-members">' +
            enabledChars.map(function (c, idx) {
              var dot = DOT_COLORS[idx % DOT_COLORS.length];
              return '<span class="member-chip"><i style="background:' + dot + ';"></i>' + esc(c.name) + ' <span class="num">' + (c.aff || 30) + '</span></span>';
            }).join("") +
          '</div>' +
          '<p class="world-last">' + esc(preview) + '</p>' +
          '<div class="world-actions">' +
            '<a class="btn btn-ink btn-sm" href="#/world/' + w.id + '">进入舞台</a>' +
            '<a class="btn btn-outline btn-sm" href="#/world/' + w.id + '?step=2">世界书 / 角色</a>' +
            '<button type="button" class="file-chip-rm" data-act="ask-delete-world" data-wid="' + w.id + '">删除</button>' +
          '</div>' +
        '</article>'
      );
    });

    cards.push(
      '<a class="world-card world-new" href="#/worlds/new">' +
        '<strong>+ 新建一座 1vN 多人世界</strong>' +
        '<span class="caption">支持导入单本或多本世界书，与现有世界独立存档；同名角色自动与「剧情」单人栏双向互通记忆</span>' +
      '</a>'
    );

    return (
      '<div class="view-panel">' +
        '<section class="page-hero">' +
          '<div class="wrap">' +
            '<div class="creator-hero-top">' +
              '<div>' +
                '<p class="eyebrow">多人 · 1vN 世界工坊</p>' +
                '<h1 class="display">每本世界书，都能单独开一座世界。</h1>' +
                '<p class="lede">世界数量不设上限，每座世界也可放入多本世界书合并拆解。世界里的角色会自动同步到「剧情」栏，单聊与群聊共享记忆和好感度。</p>' +
              '</div>' +
              '<div class="hero-actions">' +
                '<a class="btn btn-outline" href="#/">← 回「剧情」单人栏查看互通</a>' +
                '<a class="btn btn-ink" href="#/worlds/new">+ 新建世界</a>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section class="step-stage">' +
          '<div class="wrap">' +
            '<div class="hub-head">' +
              '<h2 class="h-card">我的多人世界 <span class="caption num">· ' + ws.worlds.length + ' 座</span></h2>' +
              '<a class="tlink" href="#/worlds/template">浏览《梧桐四号》官方示例 →</a>' +
            '</div>' +
            '<div class="world-grid">' + cards.join("") + '</div>' +
          '</div>' +
        '</section>' +
      '</div>'
    );
  }

  function step1HTML() {
    var allBooks = collectAllBooks();
    var totalChars = allBooks.reduce(function (s, b) { return s + Number(b.chars || (b.text || "").length); }, 0);
    var statusText = allBooks.length
      ? ("已准备 " + allBooks.length + " 本世界书（共 " + totalChars.toLocaleString() + " 字）" + (ws.uploadedChars.length ? (" + " + ws.uploadedChars.length + " 位独立引入角色") : ""))
      : "请先上传/粘贴世界书（支持多本合并），或点击右上角一键加入官方示例世界书。";

    var existingStoryOptions = ws.storyPersonas.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + "（" + esc(p.tagline || "剧情角色") + "）</option>";
    }).join("");

    return (
      '<div id="kyw-step-1">' +
        '<div class="name-row">' +
          '<div class="name-field">' +
            '<label class="field-label" for="kyw-world-name">1vN 世界名称</label>' +
            '<input id="kyw-world-name" class="input" type="text" value="' + esc(ws.worldName) + '" placeholder="例如：海边灯塔书店、深夜列车三号车厢">' +
          '</div>' +
          '<span class="caption">支持 .md / .txt / .json / .docx 多文件上传，存档实时保存在你的跨领域账号中。</span>' +
        '</div>' +

        '<div class="upload-grid">' +
          '<div class="panel-card">' +
            '<div class="panel-head">' +
              '<div>' +
                '<h2 class="h-card">上传世界书（支持多本合并）</h2>' +
                '<p class="caption" style="margin:4px 0 0;">必填 · 同一个世界可挂载多本世界书，AI 按本拆解并合并去重</p>' +
              '</div>' +
              '<span class="tag tag-accent">按实际 token 计费</span>' +
            '</div>' +

            '<div class="dropzone">' +
              '<input type="file" id="kyw-wb-files" accept=".md,.txt,.json,.docx" multiple>' +
              '<strong>点击选择世界书文件（可一次多选或分批追加）</strong>' +
              '<span>支持 .md / .txt / .json / .docx，也可在下方直接粘贴补充设定</span>' +
            '</div>' +

            '<div class="file-chips">' +
              ws.books.map(function (b, idx) {
                return (
                  '<div class="file-chip">' +
                    '<div class="file-chip-info">' +
                      '<span class="tag tag-accent num">世界书 ' + (idx + 1) + '</span>' +
                      '<strong>' + esc(b.name) + '</strong>' +
                      '<span class="caption num">' + Number(b.chars || 0).toLocaleString() + ' 字' + (b.charged ? ' · 已拆解' : '') + '</span>' +
                    '</div>' +
                    '<button type="button" class="file-chip-rm" data-act="rm-book" data-idx="' + idx + '">移除</button>' +
                  '</div>'
                );
              }).join("") +
            '</div>' +

            '<div style="margin-top:14px;">' +
              '<label class="field-label" for="kyw-wb-paste">补充粘贴世界书正文（可选，非空时计为一本）</label>' +
              '<textarea id="kyw-wb-paste" class="textarea" placeholder="在此粘贴主世界书或补充附卷内容（如 # 空间地图、## 公约、## 角色 等段落）……">' + esc(ws.pasteText) + '</textarea>' +
              '<div style="display:flex;justify-content:space-between;margin-top:6px;">' +
                '<span class="caption num" id="kyw-wb-count">粘贴区 ' + ws.pasteText.length.toLocaleString() + ' 字 · 当前共 ' + allBooks.length + ' 本世界书</span>' +
                '<button type="button" class="tlink" data-act="clear-paste" style="font-size:12px;padding:0;">清空粘贴区</button>' +
              '</div>' +
            '</div>' +

            '<div class="toggle-row">' +
              '<div class="toggle-row-text">' +
                '<strong>此世界书内已附带角色设定，请一并提取</strong>' +
                '<span>开启后将自动识别内嵌人物并同步打通「剧情」单人角色记忆</span>' +
              '</div>' +
              '<button type="button" class="toggle" data-act="toggle-embedded" role="switch" aria-checked="' + (ws.includeEmbedded ? "true" : "false") + '" aria-label="提取内嵌角色开关"></button>' +
            '</div>' +
          '</div>' +

          '<div class="panel-card">' +
            '<div class="panel-head">' +
              '<div>' +
                '<h2 class="h-card">引入独立角色 / 关联已有剧情角色</h2>' +
                '<p class="caption" style="margin:4px 0 0;">可选 · 批量上传角色卡，或直接把「剧情」栏已有角色拉进这座世界</p>' +
              '</div>' +
              '<span class="tag">纯文字名牌</span>' +
            '</div>' +

            '<div class="dropzone">' +
              '<input type="file" id="kyw-char-files" accept=".md,.txt,.json,.docx" multiple>' +
              '<strong>批量上传角色卡文件</strong>' +
              '<span>支持多选 .md / .txt / .json / .docx，与内嵌角色自动合并去重</span>' +
            '</div>' +

            (ws.storyPersonas.length ? (
              '<div class="manual-char-add">' +
                '<span class="field-label" style="margin:0;">从「剧情」栏已有单人角色直接拉入本世界（记忆自动互通）</span>' +
                '<div style="display:flex;gap:8px;">' +
                  '<select id="kyw-pick-story-persona" class="select" style="flex:1;">' + existingStoryOptions + '</select>' +
                  '<button type="button" class="btn btn-outline btn-sm" data-act="import-story-persona" style="height:42px;">拉入世界</button>' +
                '</div>' +
              '</div>'
            ) : "") +

            '<div class="manual-char-add">' +
              '<span class="field-label" style="margin:0;">或手动快速补录一位角色</span>' +
              '<div class="manual-char-row">' +
                '<input id="kyw-manual-name" class="input" type="text" placeholder="角色姓名">' +
                '<input id="kyw-manual-role" class="input" type="text" placeholder="定位（如：夜班调酒师）">' +
                '<button type="button" class="btn btn-outline btn-sm" data-act="add-manual-char" style="height:42px;">添加</button>' +
              '</div>' +
            '</div>' +

            '<div class="file-chips">' +
              ws.uploadedChars.map(function (c, idx) {
                return (
                  '<div class="file-chip">' +
                    '<div class="file-chip-info"><span class="tag tag-ok">独立角色</span><strong>' + esc(c.name) + '</strong><span class="caption">' + esc(c.role || "") + '</span></div>' +
                    '<button type="button" class="file-chip-rm" data-act="rm-uchar" data-idx="' + idx + '">移除</button>' +
                  '</div>'
                );
              }).join("") +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="step-action-bar">' +
          '<span class="small t-soft" id="kyw-step1-status">' + esc(statusText) + '</span>' +
          '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
            '<button type="button" class="btn btn-outline" data-act="load-main-sample">加入《梧桐四号》主书</button>' +
            '<button type="button" class="btn btn-ink btn-lg" data-act="start-parse"' + (ws.parsing ? " disabled" : "") + '>' + (ws.parsing ? "正在拆解……" : "开始 AI 整理 →") + '</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function step2HTML() {
    if (ws.parsing) {
      return (
        '<div class="ai-progress">' +
          '<p class="eyebrow">AI 正在拆解世界书</p>' +
          '<h2 class="h-sec">正在合并多本世界书并对齐角色记忆分区……</h2>' +
          '<div class="ai-progress-track"><div class="ai-progress-fill" style="width:72%;"></div></div>' +
          '<p class="caption">正在分离公共设定条目、关联「剧情」栏同名角色、校验空间阶层一致性</p>' +
          '<div class="ai-stage-list">' +
            '<span class="tag tag-accent">读取世界书</span>' +
            '<span class="tag tag-accent">合并公共条目</span>' +
            '<span class="tag tag-accent">打通剧情角色</span>' +
            '<span class="tag">提取空景清单</span>' +
          '</div>' +
        '</div>'
      );
    }

    var enabledCount = ws.chars.filter(function (c) { return c.enabled; }).length;
    return (
      '<div class="organize-grid">' +
        '<div class="panel-card">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2 class="h-card">公共世界书条目</h2>' +
              '<p class="caption" style="margin:4px 0 0;">所有在场角色共享只读，也会同步注入关联「剧情」单聊的世界观背景</p>' +
            '</div>' +
            '<button type="button" class="btn btn-outline btn-sm" data-act="add-entry">+ 新增条目</button>' +
          '</div>' +
          '<div class="wb-entry-list">' +
            ws.entries.map(function (en) {
              if (ws.editingEntryId === en.id) {
                return (
                  '<div class="wb-entry"><div class="wb-entry-edit">' +
                    '<input class="input" id="kyw-edit-title" value="' + esc(en.title) + '">' +
                    '<textarea class="textarea" style="min-height:80px;" id="kyw-edit-body">' + esc(en.body) + '</textarea>' +
                    '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
                      '<button type="button" class="btn btn-outline btn-sm" data-act="cancel-entry">取消</button>' +
                      '<button type="button" class="btn btn-ink btn-sm" data-act="save-entry" data-id="' + esc(en.id) + '">保存</button>' +
                    '</div>' +
                  '</div></div>'
                );
              }
              return (
                '<div class="wb-entry">' +
                  '<div class="wb-entry-head">' +
                    '<div class="wb-entry-title-row"><span class="tag">' + esc(en.kind || "设定") + '</span><span class="wb-entry-title">' + esc(en.title) + '</span></div>' +
                    '<div style="display:flex;gap:8px;">' +
                      '<button type="button" class="tlink" style="font-size:12px;" data-act="edit-entry" data-id="' + esc(en.id) + '">编辑</button>' +
                      '<button type="button" class="file-chip-rm" data-act="del-entry" data-id="' + esc(en.id) + '">删除</button>' +
                    '</div>' +
                  '</div>' +
                  '<p class="wb-entry-body">' + esc(en.body) + '</p>' +
                '</div>'
              );
            }).join("") +
          '</div>' +
        '</div>' +

        '<div class="panel-card">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2 class="h-card">独立角色列表（纯文字名牌 · 剧情记忆双向互通）</h2>' +
              '<p class="caption" style="margin:4px 0 0;">角色之间在场记忆严格隔离；开启「剧情互通」的角色会自动出现在主站「剧情」栏并共享单聊与群聊记忆</p>' +
            '</div>' +
            '<span class="caption num">' + enabledCount + ' / ' + ws.chars.length + ' 在场</span>' +
          '</div>' +
          '<div class="char-grid">' +
            ws.chars.map(function (c, idx) {
              var dot = DOT_COLORS[idx % DOT_COLORS.length];
              var isPov = ws.povCharId === c.id && c.enabled;
              var syncMode = c.sync_mode || "synced";
              var curVal = syncMode === "isolated" ? "isolated" : (c.persona_id ? ("p:" + c.persona_id) : "auto");
              var optHtml = '<option value="auto"' + (curVal === "auto" ? " selected" : "") + '>自动同步至「剧情」栏（同名互通）</option>';
              ws.storyPersonas.forEach(function (sp) {
                var v = "p:" + sp.id;
                optHtml += '<option value="' + v + '"' + (curVal === v ? " selected" : "") + '>互通剧情角色：' + esc(sp.name) + '</option>';
              });
              optHtml += '<option value="isolated"' + (curVal === "isolated" ? " selected" : "") + '>仅限本世界独立记忆（不互通）</option>';

              return (
                '<article class="char-card' + (isPov ? " is-pov" : "") + (c.enabled ? "" : " is-off") + '">' +
                  '<div class="char-card-top">' +
                    '<div class="char-nameplate">' +
                      '<span class="char-dot" style="background:' + dot + ';" aria-hidden="true"></span>' +
                      '<h3 class="h-card">' + esc(c.name) + '</h3>' +
                    '</div>' +
                    '<button type="button" class="toggle" role="switch" aria-checked="' + (c.enabled ? "true" : "false") + '" data-act="toggle-char" data-id="' + esc(c.id) + '" aria-label="切换在场状态"></button>' +
                  '</div>' +
                  '<div class="char-meta-row">' +
                    '<span class="caption">' + esc(c.role || "成员") + (c.room ? (" · " + esc(c.room)) : "") + '</span>' +
                    '<span class="tag ' + (c.origin === "uploaded" ? "tag-ok" : "tag-accent") + '">' + (c.origin === "uploaded" ? "独立引入" : "世界书拆出") + '</span>' +
                    (syncMode !== "isolated" && c.persona_id ? '<span class="tag tag-ok">已连通剧情单聊</span>' : '') +
                  '</div>' +
                  '<p class="char-trait">' + esc(c.trait || "") + '</p>' +
                  '<div class="aff-box">' +
                    '<div class="aff-row"><span>同步好感轴</span><span class="num" id="kyw-aff-lbl-' + esc(c.id) + '">' + (c.aff || 30) + ' / 100</span></div>' +
                    '<input class="aff-range" type="range" min="0" max="100" step="5" value="' + (c.aff || 30) + '" data-aff-char="' + esc(c.id) + '">' +
                  '</div>' +
                  '<div class="link-row">' +
                    '<span>剧情互通</span>' +
                    '<select class="select" data-sync-char="' + esc(c.id) + '">' + optHtml + '</select>' +
                  '</div>' +
                  '<div class="char-foot">' +
                    (syncMode !== "isolated" && c.persona_id
                      ? '<a class="tlink" style="font-size:12px;color:var(--accent);" href="#/chat/' + c.persona_id + '">去 1v1 剧情单聊 →</a>'
                      : '<span class="caption">' + (syncMode === "isolated" ? "仅本世界独立记忆" : "保存后自动连通剧情栏") + '</span>') +
                    '<button type="button" class="pov-btn" data-act="set-pov" data-id="' + esc(c.id) + '" aria-pressed="' + (isPov ? "true" : "false") + '"' + (c.enabled ? "" : " disabled") + '>' + (isPov ? "首发视角" : "设为首发") + '</button>' +
                  '</div>' +
                '</article>'
              );
            }).join("") +
          '</div>' +
        '</div>' +

        '<div class="panel-card">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2 class="h-card">世界观美学与阶层锚点</h2>' +
              '<p class="caption" style="margin:4px 0 0;">AI 已根据世界书与角色身份自动锁定，生图时统一按此档次渲染，防止出现阶层割裂</p>' +
            '</div>' +
            '<span class="tag tag-ok">自动植入 · 免费</span>' +
          '</div>' +
          '<div class="anchor-grid">' +
            '<div><label class="field-label" for="kyw-aes-era">时代 / 地域语境</label><input id="kyw-aes-era" class="input" type="text" value="' + esc(ws.aesthetic.era || "") + '"></div>' +
            '<div><label class="field-label" for="kyw-aes-class">角色阶层与气质基准</label><input id="kyw-aes-class" class="input" type="text" value="' + esc(ws.aesthetic.classTone || "") + '"></div>' +
            '<div><label class="field-label" for="kyw-aes-mat">空间材质与光影基调</label><input id="kyw-aes-mat" class="input" type="text" value="' + esc(ws.aesthetic.material || "") + '"></div>' +
          '</div>' +
        '</div>' +

        '<div class="panel-card">' +
          '<div class="panel-head">' +
            '<div>' +
              '<h2 class="h-card">提取出的无人物空景清单</h2>' +
              '<p class="caption" style="margin:4px 0 0;">将在下一步由你自主决定使用免费纯色背景，或按张生成空景聊天背景图</p>' +
            '</div>' +
            '<span class="tag tag-accent num">' + ws.scenes.length + ' 个场景</span>' +
          '</div>' +
          '<div class="wb-entry-list">' +
            ws.scenes.map(function (sc) {
              var badge = (sc.mismatch && !sc.overrideRisk)
                ? '<span class="tag tag-warn">阶层割裂警告</span>'
                : (sc.overrideRisk ? '<span class="tag tag-warn">已保留（含风险）</span>' : '<span class="tag tag-ok">阶层一致</span>');
              return (
                '<div class="wb-entry">' +
                  '<div class="wb-entry-head">' +
                    '<div class="wb-entry-title-row"><span class="tag tag-accent">空景</span><span class="wb-entry-title">' + esc(sc.title) + '</span>' + badge + '</div>' +
                    '<span class="caption">' + esc(sc.meta || "") + '</span>' +
                  '</div>' +
                  '<p class="wb-entry-body">' + esc(sc.prompt || "") + '</p>' +
                '</div>'
              );
            }).join("") +
          '</div>' +
        '</div>' +

        '<div class="step-action-bar">' +
          '<button type="button" class="btn btn-outline" data-act="goto-step" data-step="1">← 返回修改/追加世界书</button>' +
          '<button type="button" class="btn btn-ink btn-lg" data-act="save-step2">保存角色互通并进入下一步 →</button>' +
        '</div>' +
      '</div>'
    );
  }

  function step3HTML() {
    var isGen = ws.bgMode === "gen";
    var rMeta = RATIO_META[ws.aspectRatio] || RATIO_META["9:16"];
    var pending = pendingScenesToGen();
    var imgFee = pending.length * ws.sceneCostCents;
    var afterBal = ws.balanceCents - imgFee;
    var unitPriceStr = money(ws.sceneCostCents);

    var packTags = [
      "时代：" + (ws.aesthetic.era || "自动匹配"),
      "阶层：" + (ws.aesthetic.classTone || "统一档次"),
      "材质光影：" + (ws.aesthetic.material || "克制自然光比"),
      "正向约束：电影留白构图 / 真实肌理 / 纯无人物空景",
      "负向剔除：人物正脸人影 / 网红滤镜 / 塑料高饱和 / 杂字水印 / 大白棚光"
    ];

    return (
      '<div>' +
        '<div class="bg-mode-grid" role="group" aria-label="聊天背景方案选择">' +
          '<button type="button" class="bg-mode-card" data-act="set-bg-mode" data-bg="solid" aria-pressed="' + (!isGen ? "true" : "false") + '">' +
            '<div class="bg-mode-head"><strong>暂不生成，使用纯色 / 纸纹背景</strong><span class="tag tag-ok">免费 · ¥0.00</span></div>' +
            '<p>聊天舞台保持极简暖纸 / 暖黑实色底面，文字对比度最高，不产生任何场景生图费用。</p>' +
          '</button>' +
          '<button type="button" class="bg-mode-card" data-act="set-bg-mode" data-bg="gen" aria-pressed="' + (isGen ? "true" : "false") + '">' +
            '<div class="bg-mode-head"><strong>按世界书场景生成聊天背景图</strong><span class="tag tag-accent">按张计费 · ' + esc(unitPriceStr) + '/张</span></div>' +
            '<p>调用 GPT Image 2.5 仅生成无人物空景氛围图（严禁混入角色肖像），勾选几张按几张计费，失败自动退回。</p>' +
          '</button>' +
        '</div>' +

        (isGen ? (
          '<div class="ratio-box">' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">' +
              '<strong style="font-size:13px;">背景图规格选择</strong>' +
              '<span class="caption">三种规格同价（' + esc(unitPriceStr) + ' / 张），默认推荐手机竖屏</span>' +
            '</div>' +
            '<div class="ratio-grid" role="group" aria-label="背景图规格">' +
              ["9:16", "3:4", "16:9"].map(function (r) {
                var rm = RATIO_META[r];
                var shapeCls = "is-" + r.replace(":", "-");
                return (
                  '<button type="button" class="ratio-opt" data-act="set-ratio" data-ratio="' + r + '" aria-pressed="' + (ws.aspectRatio === r ? "true" : "false") + '">' +
                    '<span class="ratio-shape ' + shapeCls + '" aria-hidden="true"></span>' +
                    '<span class="ratio-text"><strong>' + esc(rm.label + "（" + rm.short + "）") + '</strong><span>' + (r === "9:16" ? "适配手机全屏聊天背景" : (r === "3:4" ? "兼顾手机与平板窗口" : "适配桌面端宽屏沉浸")) + '</span></span>' +
                  '</button>'
                );
              }).join("") +
            '</div>' +
          '</div>' +

          '<div class="aesthetic-bar">' +
            '<div class="aesthetic-bar-top">' +
              '<div class="aesthetic-bar-text">' +
                '<strong>高级美学已自动植入（无需手写生图提示词）</strong>' +
                '<span>① 电影级构图留白与自然光比，剔除网红滤镜、塑料感、大白棚光与杂字水印；② 角色身份 × 空间阶层自动对齐，杜绝廉价割裂感。</span>' +
              '</div>' +
              '<button type="button" class="btn btn-outline btn-sm" data-act="toggle-pack">' + (ws.packOpen ? "收起美学词包 ▴" : "查看自动植入的美学词包 ▾") + '</button>' +
            '</div>' +
            (ws.packOpen ? (
              '<div class="aesthetic-pack">' +
                '<div class="pack-tags">' + packTags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join("") + '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
                  '<label class="caption" for="kyw-aes-note">高阶微调（可选）：</label>' +
                  '<input id="kyw-aes-note" class="input" style="flex:1;min-width:200px;height:34px;font-size:13px;" type="text" value="' + esc(ws.aesthetic.customNote || "") + '" placeholder="例如：加强雨夜冷暖反差、保留胶片细颗粒">' +
                '</div>' +
              '</div>'
            ) : "") +
          '</div>'
        ) : "") +

        '<div class="gen-layout">' +
          '<div class="panel-card">' +
            '<div class="panel-head">' +
              '<div>' +
                '<h2 class="h-card">' + (isGen ? ("勾选需要生成的 " + rMeta.label + " 空景背景") : "当前已选用纯色 / 纸纹背景") + '</h2>' +
                '<p class="caption" style="margin:4px 0 0;">' + (isGen ? ("预览画幅已联动为 " + rMeta.label + "；弹窗二次确认前绝不扣费") : "不生成图片时不会产生任何生图费用") + '</p>' +
              '</div>' +
              (isGen ? (
                '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">' +
                  '<button type="button" class="btn btn-outline btn-sm" data-act="demo-mismatch">试试违和拦截：富家公子 × 路边大排档</button>' +
                  '<span class="caption num">待生成 ' + pending.length + ' 张</span>' +
                '</div>'
              ) : "") +
            '</div>' +

            (!isGen ? (
              '<div class="billing-protect"><strong>已选择纯色 / 纸纹背景（免费）</strong>：本次不会发起任何场景生图，也不会扣除生图余额。进入舞台后随时可返回勾选生成。</div>'
            ) : (
              '<div class="scene-select-grid">' +
                ws.scenes.map(function (sc) {
                  var ready = isSceneReadyForRatio(sc);
                  var hasDiff = sc.generated && sc.generatedRatio && sc.generatedRatio !== ws.aspectRatio;
                  var src = sceneImageSrc(sc);
                  var mediaHtml = (sc.generated && src)
                    ? ('<img src="' + esc(src) + '" alt="' + esc(sc.title) + '">')
                    : ('<div class="gen-placeholder">待生成 · ' + esc(rMeta.label) + ' 无人物空景<br>' + esc(sc.meta || "") + '</div>');
                  var isWarn = sc.mismatch && !sc.overrideRisk;
                  var statusBadge = isWarn
                    ? '<span class="tag tag-warn">阶层割裂警告</span>'
                    : (sc.overrideRisk ? '<span class="tag tag-warn">风险保留</span>' : '<span class="tag tag-ok">阶层一致</span>');
                  var reps = (Array.isArray(sc.replacements) && sc.replacements.length) ? sc.replacements : DEFAULT_REPLACEMENTS;
                  return (
                    '<div class="gen-scene-card' + (sc.selected ? " is-selected" : "") + (isWarn ? " mismatch-card" : "") + '" data-act="toggle-scene" data-id="' + esc(sc.id) + '">' +
                      '<div class="gen-scene-media ' + rMeta.cssClass + '">' + mediaHtml + '</div>' +
                      '<div class="gen-scene-body">' +
                        '<div class="gen-scene-top">' +
                          '<strong>' + esc(sc.title) + '</strong>' +
                          '<span class="tag ' + (ready ? "tag-ok" : "tag-accent") + ' num">' + (ready ? ("已就绪 " + (sc.generatedRatio || "9:16")) : ((hasDiff ? "重绘 " : "") + unitPriceStr)) + '</span>' +
                        '</div>' +
                        '<div>' + statusBadge + '</div>' +
                        '<p>' + esc(sc.prompt || "") + '</p>' +
                        (isWarn ? (
                          '<div class="mismatch-box">' +
                            '<strong>违和拦截：' + esc(sc.mismatchReason || "角色阶层与空间档次不符") + '</strong>' +
                            '<span>一键替换为同阶层高级场景：</span>' +
                            '<div class="replace-chips">' +
                              reps.map(function (rp, rIdx) {
                                return '<button type="button" class="replace-chip" data-act="replace-scene" data-id="' + esc(sc.id) + '" data-ridx="' + rIdx + '">' + esc(rp.name) + '</button>';
                              }).join("") +
                            '</div>' +
                            '<button type="button" class="replace-override" data-act="override-scene" data-id="' + esc(sc.id) + '">仍坚持保留此场景（标注风险）</button>' +
                          '</div>'
                        ) : "") +
                        '<div class="gen-check-row">' +
                          '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">' +
                            '<input type="checkbox" ' + (sc.selected ? "checked" : "") + (ready ? " disabled" : "") + ' tabindex="-1">' +
                            '<span>' + (ready ? "当前规格已落盘" : (hasDiff ? ("按 " + ws.aspectRatio + " 重绘") : "勾选生成")) + '</span>' +
                          '</label>' +
                          '<span class="caption">' + esc(rMeta.label) + '</span>' +
                        '</div>' +
                      '</div>' +
                    '</div>'
                  );
                }).join("") +
              '</div>'
            )) +
          '</div>' +

          '<aside class="billing-card" aria-label="扣费规则与费用汇总">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
              '<h2 class="h-card">扣费规则明细</h2>' +
              '<span class="tag tag-ok">与全站钱包打通</span>' +
            '</div>' +
            '<table class="billing-table"><tbody>' +
              '<tr><td><strong>世界书 AI 解析与角色互通</strong><br><span class="caption">支持多本合并拆解，已在上一步结算完成</span></td><td class="num">已计入</td></tr>' +
              '<tr><td><strong>高级美学植入与阶层一致性校验</strong><br><span class="caption">自动绑定光影构图与身份档次，拦截违和场景</span></td><td class="num" style="color:var(--ok);">免费 · ¥0.00</td></tr>' +
              '<tr><td><strong>无人物空景聊天背景图生成</strong><br><span class="caption">9:16 / 3:4 / 16:9 同价，按实际勾选张数计费（GPT Image 2.5）</span></td><td class="num">' + esc(unitPriceStr) + ' / 张</td></tr>' +
            '</tbody></table>' +
            '<div class="billing-protect"><strong>保护与自动退款机制：</strong>任何一张生图失败或超时将<strong>自动原路退回对应余额并记录账单</strong>，只按成功落盘的张数扣除；点击确认前强制弹窗二次核对。</div>' +
            '<div class="billing-total-box">' +
              '<div class="billing-total-row"><span>当前钱包可用余额</span><span class="num"><strong>' + esc(money(ws.balanceCents)) + '</strong></span></div>' +
              '<div class="billing-total-row"><span>' + (isGen ? (esc(rMeta.label) + " · " + pending.length + " 张 × " + esc(unitPriceStr)) : "场景背景图（纯色免费）") + '</span><span class="num">' + esc(money(imgFee)) + '</span></div>' +
              '<div class="billing-total-row is-grand"><span>本次预估合计</span><span class="num">' + esc(money(imgFee)) + '</span></div>' +
              '<div class="billing-total-row"><span>确认后预计余额</span><span class="num">' + esc(money(afterBal)) + '</span></div>' +
            '</div>' +
            '<div style="display:flex;flex-direction:column;gap:8px;margin-top:16px;">' +
              '<button type="button" class="btn btn-ink btn-lg" data-act="confirm-step3"' + (ws.generatingScenes ? " disabled" : "") + '>' +
                (ws.generatingScenes ? "正在生成无人物空景图……" : (imgFee > 0 ? ("确认生成并扣费（" + esc(money(imgFee)) + "）") : "进入 1vN 聊天舞台 →")) +
              '</button>' +
              '<button type="button" class="btn btn-outline btn-sm" data-act="goto-step" data-step="2">← 返回角色与世界书整理</button>' +
            '</div>' +
          '</aside>' +
        '</div>' +
      '</div>'
    );
  }

  function step4HTML() {
    var activeChars = ws.chars.filter(function (c) { return c.enabled; });
    var curScene = ws.scenes.filter(function (s) { return s.id === ws.activeSceneId; })[0] || ws.scenes[0] || null;
    var src = (ws.bgMode === "gen" && curScene && curScene.generated) ? sceneImageSrc(curScene) : "";
    var useImg = Boolean(src);
    var activeRatio = (curScene && curScene.generatedRatio) || ws.aspectRatio;
    var isPhone = ws.stageViewport === "phone";
    var bookCnt = Math.max(1, ws.books.length);

    var modelOptions = ws.models.length
      ? ws.models.map(function (m) {
          return '<option value="' + esc(m.id) + '"' + (m.id === ws.chatModel ? " selected" : "") + '>' + esc(m.name) + '</option>';
        }).join("")
      : '<option value="">默认聊天模型</option>';

    var genScenes = ws.scenes.filter(function (s) { return s.generated && sceneImageSrc(s); });
    var bannerHtml = "";
    var canvasCls = "";
    var canvasStyle = "";
    if (useImg && isPhone) {
      canvasCls = "stage-phone-bg";
      canvasStyle = ' style="background-image:url(\'' + esc(src) + '\');"';
      bannerHtml = '<div class="stage-phone-meta"><strong>' + esc(curScene.title) + '（' + esc(activeRatio) + '）</strong>' + esc(curScene.meta || "") + '</div>';
    } else if (useImg) {
      bannerHtml =
        '<div class="stage-banner-media"><img src="' + esc(src) + '" alt="' + esc(curScene.title) + '"></div>' +
        '<div class="stage-banner-solid"><strong>' + esc(curScene.title) + '（' + esc(activeRatio) + '）</strong>' + esc((curScene.meta || "") + " · " + (curScene.prompt || "")) + '</div>';
    } else {
      bannerHtml =
        '<div class="stage-banner-solid"><strong>纯色 / 纸纹模式（免费）</strong>' +
        (curScene ? esc(curScene.title + " · " + (curScene.meta || "")) : "极简专注群聊") + '</div>';
    }

    var firstChar = activeChars[0];
    var quickList = [
      "大家这会儿都在忙什么？",
      "聊聊我们这儿的规矩和分工吧",
      firstChar ? ("@" + firstChar.name + " 刚才说的事你怎么看？") : "打个招呼"
    ];

    return (
      '<div>' +
        '<div class="stage-card' + (isPhone ? " is-phone-frame" : "") + '">' +
          '<div class="stage-top-bar">' +
            '<div>' +
              '<strong style="font-size:16px;">' + esc(wtitle(ws.worldName)) + '</strong>' +
              '<div class="caption">' +
                (useImg ? ("背景：" + esc(activeRatio) + " 空景图") : "背景：纯色 / 纸纹") +
                ' · ' + bookCnt + ' 本世界书 · 在场记忆与「剧情」单聊实时互通' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">' +
              '<select class="stage-model-sel" id="kyw-stage-model" aria-label="切换群聊模型" title="切换驱动本世界角色的模型">' + modelOptions + '</select>' +
              '<div class="seg" role="group" aria-label="视角切换">' +
                '<button type="button" data-act="set-viewport" data-vp="phone" aria-pressed="' + (isPhone ? "true" : "false") + '">手机视角</button>' +
                '<button type="button" data-act="set-viewport" data-vp="wide" aria-pressed="' + (!isPhone ? "true" : "false") + '">宽屏视角</button>' +
              '</div>' +
              '<div class="seg" role="group" aria-label="发言调度">' +
                '<button type="button" data-act="set-sched" data-sched="natural" aria-pressed="' + (ws.scheduleMode === "natural" ? "true" : "false") + '">自然群聊</button>' +
                '<button type="button" data-act="set-sched" data-sched="mention" aria-pressed="' + (ws.scheduleMode === "mention" ? "true" : "false") + '">点名轮询</button>' +
                '<button type="button" data-act="set-sched" data-sched="pov" aria-pressed="' + (ws.scheduleMode === "pov" ? "true" : "false") + '">主视角</button>' +
              '</div>' +
              '<button type="button" class="btn btn-outline btn-sm" data-act="reset-stage">重开本场</button>' +
            '</div>' +
          '</div>' +

          (ws.worlds.length > 1 ? (
            '<div class="scene-switch-strip">' +
              '<span class="caption">切换我的 1vN 世界：</span>' +
              ws.worlds.map(function (w) {
                var cur = Number(w.id) === Number(ws.worldId);
                return '<a class="quick-chip" style="display:inline-flex;align-items:center;' + (cur ? "border-color:var(--ink);color:var(--ink);font-weight:600;" : "") + '" href="#/world/' + w.id + '">' + esc(wtitle(w.name)) + '</a>';
              }).join("") +
              '<a class="quick-chip" style="display:inline-flex;align-items:center;" href="#/worlds/new">+ 新建世界</a>' +
            '</div>'
          ) : "") +

          '<div class="presence-strip" aria-label="在场角色（点击姓名 @点名，点击单聊跳转剧情 1v1 私聊）">' +
            activeChars.map(function (c, idx) {
              var dot = DOT_COLORS[idx % DOT_COLORS.length];
              var hasDm = c.sync_mode !== "isolated" && Number(c.persona_id) > 0;
              return (
                '<div class="presence-item">' +
                  '<button type="button" class="presence-chip' + (hasDm ? "" : " is-solo-pill") + '" data-act="mention-char" data-name="' + esc(c.name) + '" title="点击在群里 @' + esc(c.name) + '">' +
                    '<span style="width:7px;height:7px;border-radius:50%;background:' + dot + ';" aria-hidden="true"></span>' +
                    '<span>' + esc(c.name) + '</span>' +
                    '<span class="aff-val num">' + (c.aff || 30) + '/100</span>' +
                  '</button>' +
                  (hasDm ? '<a class="presence-dm" href="#/chat/' + c.persona_id + '" data-open-persona="' + c.persona_id + '" title="进入「剧情」与' + esc(c.name) + '单独私聊（共享记忆与好感）">单聊</a>' : "") +
                '</div>'
              );
            }).join("") +
          '</div>' +

          (ws.bgMode === "gen" && genScenes.length > 1 ? (
            '<div class="scene-switch-strip">' +
              '<span class="caption">切换空景舞台：</span>' +
              genScenes.map(function (s) {
                var active = s.id === (curScene && curScene.id);
                return '<button type="button" class="quick-chip" style="' + (active ? "border-color:var(--ink);color:var(--ink);font-weight:600;" : "") + '" data-act="switch-scene" data-id="' + esc(s.id) + '">' + esc(s.title) + '</button>';
              }).join("") +
            '</div>'
          ) : "") +

          '<div class="' + canvasCls + '"' + canvasStyle + '>' +
            bannerHtml +
            '<div class="stage-feed" id="kyw-stage-feed" aria-live="polite">' +
              ws.messages.map(function (m) {
                if (m.type === "user") {
                  return '<div class="msg is-user"><div class="msg-head"><span>你</span></div><div class="msg-bubble">' + esc(m.text) + '</div></div>';
                }
                if (m.type === "delta") {
                  return '<div class="aff-delta num">' + esc(m.text) + '</div>';
                }
                var cIdx = ws.chars.findIndex(function (x) { return x.id === m.charId; });
                var ch = ws.chars[cIdx] || { name: m.speakerName || "角色", role: m.speakerRole || "" };
                var dot = DOT_COLORS[Math.max(0, cIdx) % DOT_COLORS.length];
                return (
                  '<div class="msg is-char">' +
                    '<div class="msg-head"><span style="width:7px;height:7px;border-radius:50%;background:' + dot + ';"></span><strong>' + esc(m.speakerName || ch.name) + '</strong><span>' + esc(m.speakerRole || ch.role || "") + '</span></div>' +
                    '<div class="msg-bubble">' + esc(m.text) + '</div>' +
                  '</div>'
                );
              }).join("") +
              (ws.sendingChat ? '<div class="aff-delta">在场角色正在接话……</div>' : "") +
            '</div>' +
          '</div>' +

          '<div class="stage-composer">' +
            '<div class="quick-prompts">' +
              quickList.map(function (q) {
                return '<button type="button" class="quick-chip" data-act="quick-send" data-text="' + esc(q) + '"' + (ws.sendingChat ? " disabled" : "") + '>' + esc(q) + '</button>';
              }).join("") +
            '</div>' +
            '<form class="composer-form" id="kyw-stage-form" autocomplete="off">' +
              '<label class="sr" for="kyw-stage-input">输入群聊对话</label>' +
              '<input id="kyw-stage-input" class="input" type="text" placeholder="说点什么，或点击上方角色名 @ 点名，点「单聊」转入剧情私聊……"' + (ws.sendingChat ? " disabled" : "") + '>' +
              '<button type="submit" class="btn btn-ink"' + (ws.sendingChat ? " disabled" : "") + '>' + (ws.sendingChat ? "发送中" : "发送") + '</button>' +
            '</form>' +
          '</div>' +
        '</div>' +

        '<div class="step-action-bar">' +
          '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
            '<button type="button" class="btn btn-outline" data-act="goto-step" data-step="2">调整世界书 / 角色在场</button>' +
            '<button type="button" class="btn btn-outline" data-act="goto-step" data-step="3">背景与空景生图</button>' +
          '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
            '<a class="btn btn-subtle" href="#/worlds">+ 管理 / 新建其他世界</a>' +
            '<a class="btn btn-ink" href="#/" data-back-story="1">去「剧情」栏查看互通角色 →</a>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function creatorViewHTML() {
    var eyebrowText = ws.worldId
      ? ("当前世界 · " + wtitle(ws.worldName) + "（账号共拥有 " + ws.worlds.length + " 座世界）")
      : ("新建第 " + (ws.worlds.length + 1) + " 座多人世界 · 玩家自建工坊");

    var stepsMeta = [
      { n: 1, title: "上传素材", sub: "多本世界书与角色" },
      { n: 2, title: "AI 整理拆解", sub: "条目 / 角色互通 / 场景" },
      { n: 3, title: "背景与扣费", sub: "可选生图 · 透明计费" },
      { n: 4, title: "启动舞台", sub: "1vN 群聊 ⇄ 剧情互通" }
    ];

    var stepBody = "";
    if (ws.step === 1) stepBody = step1HTML();
    else if (ws.step === 2) stepBody = step2HTML();
    else if (ws.step === 3) stepBody = step3HTML();
    else stepBody = step4HTML();

    return (
      '<div class="view-panel">' +
        '<section class="creator-hero">' +
          '<div class="wrap">' +
            '<div class="creator-hero-top">' +
              '<div>' +
                '<a class="tlink back-link" href="#/worlds">← 我的多人世界 (' + ws.worlds.length + ')</a>' +
                '<p class="eyebrow">' + esc(eyebrowText) + '</p>' +
                '<h1 class="display">带上你的世界书，搭起一座不串戏的 1vN 世界。</h1>' +
                '<p class="lede">支持挂载多本世界书合并拆解；世界里的角色与「剧情」单人角色实时共享在场记忆与好感度。</p>' +
              '</div>' +
              '<div class="hero-actions">' +
                '<button type="button" class="btn btn-outline btn-sm" data-act="load-main-sample">加入《梧桐四号》主书</button>' +
                '<button type="button" class="btn btn-outline btn-sm" data-act="load-addon-sample">+ 追加《雨季附卷》第二本书</button>' +
              '</div>' +
            '</div>' +

            '<nav class="stepper" aria-label="创建步骤">' +
              stepsMeta.map(function (st) {
                var isCur = ws.step === st.n;
                var isDone = st.n < ws.step && st.n <= ws.maxStep;
                return (
                  '<button type="button" class="step-btn' + (isDone ? " is-done" : "") + '" data-act="goto-step" data-step="' + st.n + '"' + (isCur ? ' aria-current="step"' : "") + '>' +
                    '<span class="step-num num">' + st.n + '</span>' +
                    '<span class="step-text"><strong>' + esc(st.title) + '</strong><span>' + esc(st.sub) + '</span></span>' +
                  '</button>'
                );
              }).join("") +
            '</nav>' +
          '</div>' +
        '</section>' +
        '<section class="step-stage"><div class="wrap">' + stepBody + '</div></section>' +
      '</div>'
    );
  }

  // 0.12.129：把角色回复里的「非说话内容」拆出来（做成小字），不混在对白正文里。
  // 约定：动作/神态用（…）或 (…) 包住；也兼容 *…*。没有括号就当整段都是对白。
  function splitStageNarration(text) {
    var src = String(text || "");
    var narr = [];
    var rest = src.replace(/[（(]([^（）()\n]{1,120})[）)]/g, function (all, inner) {
      if (String(inner).trim()) narr.push(String(inner).trim());
      return " ";
    }).replace(/\*([^*\n]{1,120})\*/g, function (all, inner) {
      if (String(inner).trim()) narr.push(String(inner).trim());
      return " ";
    });
    rest = rest.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
    return { speech: rest, narration: narr.join(" ") };
  }

  function stageMessageHTML(m) {
    if (m.type === "user") {
      return '<div class="msg is-user"><div class="msg-head"><span>你</span></div><div class="msg-bubble">' + esc(m.text) + '</div></div>';
    }
    if (m.type === "delta") {
      return '<div class="aff-delta num">' + esc(m.text) + '</div>';
    }
    var cIdx = ws.chars.findIndex(function (x) { return x.id === m.charId; });
    var ch = ws.chars[cIdx] || { name: m.speakerName || "角色", role: m.speakerRole || "" };
    var dot = DOT_COLORS[Math.max(0, cIdx) % DOT_COLORS.length];
    var parts = splitStageNarration(m.text);
    return (
      '<div class="msg is-char">' +
        '<div class="msg-head"><span style="width:7px;height:7px;border-radius:50%;background:' + dot + ';"></span><strong>' + esc(m.speakerName || ch.name) + '</strong><span>' + esc(m.speakerRole || ch.role || "") + '</span></div>' +
        (parts.narration ? '<div class="msg-narration">' + esc(parts.narration) + '</div>' : '') +
        (parts.speech ? '<div class="msg-bubble">' + esc(parts.speech) + '</div>' : '') +
      '</div>'
    );
  }

  // 0.12.129：独立舞台做成和「剧情 / 陪伴」单人聊天一样的全屏聊天界面：
  // 只有世界名顶部栏、在场角色条、消息区、底部输入框；模型/视角/调度/切场景等收进右上「⋯」。
  function stageScreenHTML() {
    var activeChars = ws.chars.filter(function (c) { return c.enabled; });
    var curScene = ws.scenes.filter(function (s) { return s.id === ws.activeSceneId; })[0] || ws.scenes[0] || null;
    var src = (ws.bgMode === "gen" && curScene && curScene.generated) ? sceneImageSrc(curScene) : "";
    var useImg = Boolean(src);
    var activeRatio = (curScene && curScene.generatedRatio) || ws.aspectRatio;
    var bookCnt = Math.max(1, ws.books.length);
    var modelOptions = ws.models.length
      ? ws.models.map(function (m) {
          return '<option value="' + esc(m.id) + '"' + (m.id === ws.chatModel ? " selected" : "") + '>' + esc(m.name) + '</option>';
        }).join("")
      : '<option value="">默认聊天模型</option>';
    var genScenes = ws.scenes.filter(function (s) { return s.generated && sceneImageSrc(s); });
    var feedHtml = (ws.messages || []).map(stageMessageHTML).join("");
    var quickList = [
      "大家这会儿都在忙什么？",
      "聊聊我们这儿的规矩和分工吧",
      (activeChars[0] ? ("@" + activeChars[0].name + " 刚才说的事你怎么看？") : "打个招呼")
    ];
    return (
      '<div class="kys-shell">' +
        '<header class="kys-head">' +
          '<a class="kys-back" href="#/worlds" aria-label="返回我的多人世界">‹</a>' +
          '<div class="kys-titles">' +
            '<strong>' + esc(wtitle(ws.worldName)) + '</strong>' +
            '<span>' + activeChars.length + ' 位在场 · ' + bookCnt + ' 本世界书' + (useImg ? (' · ' + esc(activeRatio) + ' 空景') : ' · 纯色 / 纸纹') + '</span>' +
          '</div>' +
          '<details class="kys-more">' +
            '<summary aria-label="舞台设置" title="舞台设置">⋯</summary>' +
            '<div class="kys-more-panel">' +
              '<label class="kys-more-label" for="kyw-stage-model">群聊模型</label>' +
              '<select class="stage-model-sel" id="kyw-stage-model" aria-label="切换群聊模型">' + modelOptions + '</select>' +
              '<div class="kys-more-row"><span>视角</span><div class="seg" role="group" aria-label="视角切换">' +
                '<button type="button" data-act="set-viewport" data-vp="phone" aria-pressed="' + (ws.stageViewport === "phone" ? "true" : "false") + '">手机视角</button>' +
                '<button type="button" data-act="set-viewport" data-vp="wide" aria-pressed="' + (ws.stageViewport !== "phone" ? "true" : "false") + '">宽屏视角</button>' +
              '</div></div>' +
              '<div class="kys-more-row"><span>调度</span><div class="seg" role="group" aria-label="发言调度">' +
                '<button type="button" data-act="set-sched" data-sched="natural" aria-pressed="' + (ws.scheduleMode === "natural" ? "true" : "false") + '">自然群聊</button>' +
                '<button type="button" data-act="set-sched" data-sched="mention" aria-pressed="' + (ws.scheduleMode === "mention" ? "true" : "false") + '">点名轮询</button>' +
                '<button type="button" data-act="set-sched" data-sched="pov" aria-pressed="' + (ws.scheduleMode === "pov" ? "true" : "false") + '">主视角</button>' +
              '</div></div>' +
              (genScenes.length > 1 ? ('<div class="kys-more-row"><span>场景</span><div class="kys-more-chips">' +
                genScenes.map(function (s) {
                  return '<button type="button" class="quick-chip" data-act="switch-scene" data-id="' + esc(s.id) + '"' + (s.id === (curScene && curScene.id) ? ' style="border-color:var(--ink);font-weight:600;"' : '') + '>' + esc(s.title) + '</button>';
                }).join("") + '</div></div>') : "") +
              (ws.worlds.length > 1 ? ('<div class="kys-more-row"><span>切换世界</span><div class="kys-more-chips">' +
                ws.worlds.map(function (w) {
                  return '<a class="quick-chip" href="#/world/' + w.id + '">' + esc(wtitle(w.name)) + '</a>';
                }).join("") + '</div></div>') : "") +
              '<div class="kys-more-actions">' +
                '<button type="button" class="btn btn-outline btn-sm" data-act="reset-stage">重开本场</button>' +
                '<a class="btn btn-outline btn-sm" href="#/world/' + ws.worldId + '?step=1">编辑世界书 / 角色</a>' +
                '<a class="btn btn-outline btn-sm" href="#/world/' + ws.worldId + '?step=3">背景与空景</a>' +
                '<a class="btn btn-outline btn-sm" href="#/worlds">全部世界</a>' +
                '<button type="button" class="btn btn-outline btn-sm" data-act="toggle-theme">切换深浅主题</button>' +
              '</div>' +
            '</div>' +
          '</details>' +
        '</header>' +
        '<div class="kys-scene">' +
          '<span>' + (useImg ? ('空景 · ' + esc(activeRatio)) : '纯色 / 纸纹模式（免费）') + '</span>' +
          (curScene ? '<span> · ' + esc(curScene.title || "") + (curScene.meta ? ' · ' + esc(curScene.meta) : '') + '</span>' : '') +
        '</div>' +
        '<div class="presence-strip kys-presence" aria-label="在场角色（点击姓名 @点名，点击单聊跳转剧情 1v1 私聊）">' +
          activeChars.map(function (c, idx) {
            var dot = DOT_COLORS[idx % DOT_COLORS.length];
            var hasDm = c.sync_mode !== "isolated" && Number(c.persona_id) > 0;
            return (
              '<div class="presence-item">' +
                '<button type="button" class="presence-chip' + (hasDm ? "" : " is-solo-pill") + '" data-act="mention-char" data-name="' + esc(c.name) + '" title="点击在群里 @' + esc(c.name) + '">' +
                  '<span style="width:7px;height:7px;border-radius:50%;background:' + dot + ';" aria-hidden="true"></span>' +
                  '<span>' + esc(c.name) + '</span>' +
                  '<span class="aff-val num">' + (c.aff || 30) + '/100</span>' +
                '</button>' +
                (hasDm ? '<a class="presence-dm" href="#/chat/' + c.persona_id + '" data-open-persona="' + c.persona_id + '" title="进入「剧情」与' + esc(c.name) + '单独私聊">单聊</a>' : "") +
              '</div>'
            );
          }).join("") +
        '</div>' +
        '<main class="kys-feed" id="kyw-stage-feed" aria-live="polite">' +
          feedHtml +
          (ws.sendingChat ? '<div class="aff-delta">在场角色正在接话……</div>' : '') +
        '</main>' +
        '<div class="kys-quick">' +
          quickList.map(function (q) {
            return '<button type="button" class="quick-chip" data-act="quick-send" data-text="' + esc(q) + '"' + (ws.sendingChat ? " disabled" : "") + '>' + esc(q) + '</button>';
          }).join("") +
        '</div>' +
        '<form class="kys-composer" id="kyw-stage-form" autocomplete="off">' +
          '<label class="sr" for="kyw-stage-input">输入群聊对话</label>' +
          '<input id="kyw-stage-input" class="input" type="text" placeholder="说点什么，或点上方角色名 @ 点名……"' + (ws.sendingChat ? " disabled" : "") + '>' +
          '<button type="submit" class="btn btn-ink kys-send"' + (ws.sendingChat ? " disabled" : "") + '>' + (ws.sendingChat ? "发送中" : "发送") + '</button>' +
        '</form>' +
      '</div>'
    );
  }

  function stageViewHTML() {
    // 0.12.129：已启动的世界直接进全屏群聊舞台（模仿剧情/陪伴单聊界面，没有世界工坊导航/向导）。
    return stageScreenHTML();
  }

  function templateViewHTML() {
    var imgs = ws.samples.tpl_images;
    var isPhoto = ws.tplTab === "photo";
    var roomDesc = isPhoto
      ? "<strong>三层红砖洋房</strong>：铁门微掩，暖黄门灯照着刚停雨的石砖地，门口摆着老四避雨的木屋。"
      : esc(ROOM_INFO[ws.tplRoomKey] || ROOM_INFO["supper-table"]);

    return (
      '<div class="view-panel">' +
        '<section class="tpl-hero">' +
          '<div class="wrap tpl-hero-inner">' +
            '<a class="tlink back-link" href="#/worlds">← 我的多人世界</a>' +
            '<p class="eyebrow">官方参考示例模板 · 《梧桐四号》v2.2</p>' +
            '<h2 class="display">一栋老洋房，四段不串戏的日常。</h2>' +
            '<p class="lede">这是 1vN 多人世界的完整示范成品。你可以浏览其外景、空间剖面与三组空景图，或一键将它作为模板新建一座世界。</p>' +
            '<div style="margin-top:20px;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;">' +
              '<button type="button" class="btn btn-ink btn-lg" data-act="use-template-new">作为模板新建一座世界 →</button>' +
            '</div>' +

            '<div class="signature-wrap">' +
              '<div class="signature-head">' +
                '<span><strong>《梧桐四号》</strong> · ' + (isPhoto ? "周六雨停傍晚外景" : "空间剖面（点击房间查看动线）") + '</span>' +
                '<div class="seg" role="group">' +
                  '<button type="button" data-act="tpl-tab" data-tab="photo" aria-pressed="' + (isPhoto ? "true" : "false") + '">建筑外景</button>' +
                  '<button type="button" data-act="tpl-tab" data-tab="plan" aria-pressed="' + (!isPhoto ? "true" : "false") + '">空间剖面</button>' +
                '</div>' +
              '</div>' +

              (isPhoto ? (
                '<div class="hero-media-frame"><img class="hero-photo" src="' + esc(imgs.exterior) + '" alt="梧桐四号三层红砖洋房外景"></div>'
              ) : (
                '<div class="arch-stage">' +
                  '<svg class="arch-svg" viewBox="0 0 840 340" fill="none" role="img" aria-label="梧桐四号三层空间剖面">' +
                    '<path d="M90 66 L420 18 L750 66 Z" fill="var(--arch-brick)" opacity="0.92"/>' +
                    '<path d="M74 66 H766" stroke="var(--arch-stroke)" stroke-width="2" stroke-linecap="round"/>' +
                    '<rect x="108" y="66" width="624" height="252" fill="var(--arch-wall)" stroke="var(--arch-stroke)" stroke-width="2"/>' +
                    '<rect class="arch-room-rect" data-room="south-room" x="122" y="66" width="388" height="84" fill="' + (ws.tplRoomKey === "south-room" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<rect class="arch-room-rect" data-room="attic-store" x="510" y="66" width="208" height="84" fill="' + (ws.tplRoomKey === "attic-store" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<text x="142" y="90" fill="var(--arch-muted)" font-size="12">3F · 南间（方铮卧室 / 绘图桌）</text>' +
                    '<text x="530" y="90" fill="var(--arch-muted)" font-size="12">3F · 储物阁楼</text>' +
                    '<rect class="arch-room-rect" data-room="study" x="122" y="150" width="290" height="84" fill="' + (ws.tplRoomKey === "study" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<rect class="arch-room-rect" data-room="terrace" x="412" y="150" width="306" height="84" fill="' + (ws.tplRoomKey === "terrace" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<text x="142" y="174" fill="var(--arch-muted)" font-size="12">2F · 共享书房与走廊</text>' +
                    '<text x="432" y="174" fill="var(--arch-muted)" font-size="12">2F · 露台与录音角</text>' +
                    '<rect class="arch-room-rect" data-room="wicker-chair" x="122" y="234" width="230" height="84" fill="' + (ws.tplRoomKey === "wicker-chair" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<rect class="arch-room-rect" data-room="supper-table" x="352" y="234" width="366" height="84" fill="' + (ws.tplRoomKey === "supper-table" ? "var(--arch-room-active)" : "var(--arch-room)") + '" stroke="var(--arch-floor)" stroke-width="1.5"/>' +
                    '<text x="142" y="258" fill="var(--arch-muted)" font-size="12">1F · 门厅与旧藤椅</text>' +
                    '<text x="372" y="258" fill="var(--arch-muted)" font-size="12">1F · 餐厅与宵夜桌</text>' +
                    '<line x1="56" y1="318" x2="784" y2="318" stroke="var(--arch-stroke)" stroke-width="2" stroke-linecap="round"/>' +
                    '<text x="200" y="122" fill="var(--ink)" font-size="12" font-weight="600">· 方铮</text>' +
                    '<text x="200" y="206" fill="var(--ink)" font-size="12" font-weight="600">· 简畅</text>' +
                    '<text x="490" y="206" fill="var(--ink)" font-size="12" font-weight="600">· 陆止</text>' +
                    '<text x="456" y="290" fill="var(--ink)" font-size="12" font-weight="600">· 徐嘉衡</text>' +
                    '<text x="150" y="290" fill="var(--accent)" font-size="12" font-weight="600">· 老四（猫）</text>' +
                  '</svg>' +
                '</div>'
              )) +

              '<div class="signature-foot"><span>' + roomDesc + '</span><span class="caption">纯文字名牌 · 零角色肖像</span></div>' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="sec sec-alt">' +
          '<div class="wrap">' +
            '<header class="sec-head">' +
              '<p class="eyebrow">内置空景场景包</p>' +
              '<h2 class="h-sec">三组无人物聊天背景图示例</h2>' +
            '</header>' +
            '<div class="tpl-scenes-grid">' +
              '<article class="tpl-scene-card"><img src="' + esc(imgs.supper) + '" alt="雨夜宵夜桌"><div class="tpl-scene-card-body"><strong>主开场 · 雨夜宵夜桌</strong><span>22:40 · 一楼餐厅与旧藤椅 · 暖黄吊灯与细雨窗格</span></div></article>' +
              '<article class="tpl-scene-card"><img src="' + esc(imgs.terrace) + '" alt="清晨三楼露台"><div class="tpl-scene-card-body"><strong>备选一 · 清晨三楼露台</strong><span>07:50 · 敞开的木格玻璃门 · 红砖矮墙与晨光</span></div></article>' +
              '<article class="tpl-scene-card"><img src="' + esc(imgs.moving) + '" alt="周末搬箱整理日"><div class="tpl-scene-card-body"><strong>备选二 · 周末搬箱整理日</strong><span>14:20 · 门厅旧藤椅 · 阳光斜照下的待拆纸箱</span></div></article>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>'
    );
  }

  function modalHTML() {
    if (!ws.modalType) return "";
    if (ws.modalType === "bill") {
      var pending = pendingScenesToGen();
      var rMeta = RATIO_META[ws.aspectRatio] || RATIO_META["9:16"];
      var total = pending.length * ws.sceneCostCents;
      return (
        '<div class="kyw-scrim" data-act="close-modal"></div>' +
        '<div class="kyw-modal" role="dialog" aria-modal="true" aria-labelledby="kyw-bill-title">' +
          '<div class="modal-head">' +
            '<h3 id="kyw-bill-title">确认本次余额扣除</h3>' +
            '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">×</button>' +
          '</div>' +
          '<p class="small t-soft" style="margin:0;">确认后将调用 GPT Image 2.5 生成无人物空景背景图；单张失败或超时会自动原路退回对应费用。</p>' +
          '<div class="modal-rows">' +
            '<div class="modal-row"><span>空景规格与张数</span><strong class="num">' + esc(rMeta.label) + ' · ' + pending.length + ' 张</strong></div>' +
            '<div class="modal-row"><span>单张定价</span><span class="num">' + esc(money(ws.sceneCostCents)) + ' / 张</span></div>' +
            '<div class="modal-row"><span>当前钱包余额</span><span class="num">' + esc(money(ws.balanceCents)) + '</span></div>' +
            '<div class="modal-row is-total"><span>本次扣除合计</span><span class="num">' + esc(money(total)) + '</span></div>' +
            '<div class="modal-row"><span>扣费后预计余额</span><strong class="num">' + esc(money(ws.balanceCents - total)) + '</strong></div>' +
          '</div>' +
          '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">' +
            '<button type="button" class="btn btn-outline btn-sm" data-act="close-modal">取消</button>' +
            '<button type="button" class="btn btn-accent btn-sm" data-act="exec-scene-gen">确认扣费并生成</button>' +
          '</div>' +
        '</div>'
      );
    }
    if (ws.modalType === "delete") {
      var target = ws.worlds.filter(function (w) { return Number(w.id) === Number(ws.pendingDeleteId); })[0];
      return (
        '<div class="kyw-scrim" data-act="close-modal"></div>' +
        '<div class="kyw-modal" role="dialog" aria-modal="true" aria-labelledby="kyw-del-title">' +
          '<div class="modal-head">' +
            '<h3 id="kyw-del-title">删除这座多人世界？</h3>' +
            '<button type="button" class="icon-btn" data-act="close-modal" aria-label="关闭">×</button>' +
          '</div>' +
          '<p class="small t-soft" style="margin:0;">将移除 ' + esc(wtitle(target ? target.name : "")) + ' 的群聊舞台存档；已同步到「剧情」栏的单人角色与单聊记录仍会完整保留。</p>' +
          '<div style="display:flex;justify-content:flex-end;gap:10px;margin-top:18px;">' +
            '<button type="button" class="btn btn-outline btn-sm" data-act="close-modal">取消</button>' +
            '<button type="button" class="btn btn-accent btn-sm" data-act="exec-delete-world">确认删除</button>' +
          '</div>' +
        '</div>'
      );
    }
    return "";
  }

  function footerHTML() {
    return (
      '<footer class="site-footer">' +
        '<div class="wrap footer-in">' +
          '<span>© 跨领域 · 1vN 多人世界工坊。本站在场角色均须为已满 18 周岁的成年人；对话与空景内容由 AI 模型生成。</span>' +
          '<span>与「剧情」单人角色双向互通记忆与好感</span>' +
        '</div>' +
      '</footer>'
    );
  }

  function paint() {
    if (!ws.container) return;
    if (ws.mode === "stage") {
      // 全屏聊天舞台：不带世界工坊的顶部导航 / 页脚。
      ws.container.innerHTML =
        '<div class="kyw-root kyw-stage-mode" data-theme="' + esc(ws.theme) + '">' +
          stageScreenHTML() +
          modalHTML() +
        '</div>';
      var sfeed = document.getElementById("kyw-stage-feed");
      if (sfeed) sfeed.scrollTop = sfeed.scrollHeight;
      return;
    }
    var bodyHtml = "";
    if (ws.mode === "hub") bodyHtml = hubViewHTML();
    else if (ws.mode === "template") bodyHtml = templateViewHTML();
    else bodyHtml = creatorViewHTML();

    ws.container.innerHTML =
      '<div class="kyw-root" data-theme="' + esc(ws.theme) + '">' +
        topNavHTML() +
        '<main>' + bodyHtml + '</main>' +
        footerHTML() +
        modalHTML() +
      '</div>';

    if (ws.mode === "creator" && ws.step === 4) {
      var feed = document.getElementById("kyw-stage-feed");
      if (feed) feed.scrollTop = feed.scrollHeight;
    }
  }

  /* =====================================================================
     Actions & Event Delegation
     ===================================================================== */
  function readFileAsTextOrDocx(file) {
    return new Promise(function (resolve, reject) {
      if (/\.docx$/i.test(file.name)) {
        var rDoc = new FileReader();
        rDoc.onload = function () {
          var dataUrl = String(rDoc.result || "");
          var b64 = dataUrl.indexOf(",") >= 0 ? dataUrl.split(",")[1] : dataUrl;
          host().api("/api/extract-docx", { method: "POST", body: { data: b64 } }).then(function (res) {
            resolve(String((res && res.text) || ""));
          }).catch(reject);
        };
        rDoc.onerror = function () { reject(new Error("读取 .docx 失败")); };
        rDoc.readAsDataURL(file);
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || "")); };
      reader.onerror = function () { reject(new Error("读取文件失败")); };
      reader.readAsText(file);
    });
  }

  function addSampleBook(kind) {
    var isMain = kind === "main";
    var id = isMain ? "sample_main" : "sample_addon";
    if (ws.books.some(function (b) { return b.id === id; })) {
      ws.step = 1;
      paint();
      toast(isMain ? "《梧桐四号》主世界书已在列表中" : "《雨季附卷》第二本世界书已在列表中");
      return;
    }
    var text = isMain ? ws.samples.main_book : ws.samples.addon_book;
    var fname = isMain ? "wutong4_v2.2_worldbook_with_chars.md" : "wutong4_addon_rainy_guest.md";
    ws.books.push({
      id: id,
      name: fname,
      chars: text.length,
      text: text,
      is_sample: true,
      charged: true
    });
    if (!ws.worldName.trim()) {
      ws.worldName = isMain ? "《梧桐四号》v2.2" : "《梧桐四号》合订世界";
    }
    ws.step = 1;
    paint();
    toast(isMain ? "已加入《梧桐四号》主世界书" : "已追加第二本世界书《雨季附卷》（含邻院角色梁清禾）");
  }

  function runParse() {
    var books = collectAllBooks();
    if (!books.length && !ws.uploadedChars.length) {
      toast("请先上传/粘贴世界书，或点击加入《梧桐四号》示例世界书");
      return;
    }
    if (!ws.parseIdemKey) {
      ws.parseIdemKey = "wp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    }
    ws.parsing = true;
    ws.step = 2;
    if (ws.maxStep < 2) ws.maxStep = 2;
    paint();

    host().api("/api/worlds/parse", {
      method: "POST",
      body: {
        books: books,
        uploaded_chars: ws.uploadedChars,
        include_embedded: ws.includeEmbedded,
        request_id: ws.parseIdemKey
      }
    }).then(function (res) {
      ws.parsing = false;
      ws.parseIdemKey = "";
      if (typeof res.balance_cents === "number") {
        ws.balanceCents = res.balance_cents;
        host().syncBalance(res.balance_cents);
      }
      var parsed = res.parsed || {};
      var prevByName = {};
      ws.chars.forEach(function (pc) { prevByName[pc.name] = pc; });
      var storyByName = {};
      ws.storyPersonas.forEach(function (sp) { if (!storyByName[sp.name]) storyByName[sp.name] = sp.id; });

      ws.entries = (parsed.entries || []).slice();
      ws.chars = (parsed.chars || []).map(function (c, idx) {
        var prev = prevByName[c.name];
        var matchedPid = (prev && prev.persona_id) || storyByName[c.name] || 0;
        return {
          id: c.id || ("c_" + idx),
          name: c.name,
          role: c.role || "世界成员",
          room: c.room || "共享空间",
          trait: c.trait || "",
          origin: c.origin || "embedded",
          enabled: prev ? prev.enabled : (c.enabled !== false),
          aff: prev ? prev.aff : (c.aff || 30),
          persona_id: matchedPid,
          sync_mode: prev ? (prev.sync_mode || "synced") : "synced",
          replies: c.replies || ["嗯，我记下了。"]
        };
      });
      if (!ws.chars.length) {
        ws.chars = [{
          id: "c_fallback", name: "待命名角色", role: "新成员", room: "共享空间",
          trait: "未检测到明显角色列表，可返回第一步添加独立角色。", origin: "uploaded",
          enabled: true, aff: 30, persona_id: 0, sync_mode: "isolated", replies: ["你好，随时可以开始。"]
        }];
      }

      var oldSceneMap = {};
      ws.scenes.forEach(function (s) { oldSceneMap[s.title] = s; });
      ws.scenes = (parsed.scenes || []).map(function (sc) {
        var old = oldSceneMap[sc.title];
        if (old && old.generated) {
          sc.generated = true;
          sc.generatedRatio = old.generatedRatio;
          sc.imageUrl = old.imageUrl;
          sc.imageId = old.imageId;
        }
        return sc;
      });
      ws.aesthetic = Object.assign({ era: "", classTone: "", material: "", customNote: "" }, parsed.aesthetic || {});
      ws.books = collectAllBooks().map(function (b) {
        return Object.assign({}, b, { charged: true });
      });
      ws.pasteText = "";
      ws.uploadedChars = [];
      ws.povCharId = ws.chars[0].id;
      ws.activeSceneId = (ws.scenes[0] && ws.scenes[0].id) || "";

      return persistWorld({ step: 2, max_step: Math.max(ws.maxStep, 2) }).then(function () {
        paint();
        var feeNote = res.charged_cents > 0 ? ("（扣除 " + money(res.charged_cents) + "）") : "";
        toast("已拆解 " + ws.books.length + " 本世界书：" + ws.chars.length + " 位角色已与「剧情」栏对齐 " + feeNote);
      });
    }).catch(function (err) {
      ws.parsing = false;
      ws.step = 1;
      paint();
      toast(err.message || "世界书拆解失败，未扣费");
    });
  }

  function execSceneGeneration() {
    var pending = pendingScenesToGen();
    ws.modalType = "";
    if (!pending.length) {
      ws.started = true;
      ws.step = 4;
      ws.maxStep = 4;
      persistWorld({ started: true, step: 4, max_step: 4 }).then(function () {
        ws.mode = "stage";
        paint();
      }).catch(function (e) { toast(e.message); });
      return;
    }
    ws.generatingScenes = true;
    paint();

    var ensureSaved = ws.worldId ? persistWorld({ step: 3, max_step: Math.max(ws.maxStep, 3) }) : persistWorld({ step: 3, max_step: 3 });
    ensureSaved.then(function () {
      return host().api("/api/worlds/" + ws.worldId + "/generate-scenes", {
        method: "POST",
        body: {
          scene_ids: pending.map(function (s) { return s.id; }),
          aspect_ratio: ws.aspectRatio,
          aesthetic: ws.aesthetic
        }
      });
    }).then(function (res) {
      ws.generatingScenes = false;
      if (res && res.world) hydrateWorld(res.world);
      if (res && typeof res.balance_cents === "number") {
        ws.balanceCents = res.balance_cents;
        host().syncBalance(res.balance_cents);
      }
      ws.step = 4;
      ws.maxStep = 4;
      ws.started = true;
      ws.mode = "stage";
      paint();
      if (res.failed && res.failed.length) {
        toast("成功生成 " + (res.succeeded || []).length + " 张，" + res.failed.length + " 张失败已自动退回 " + money(res.refunded_cents));
      } else {
        toast("已生成 " + (res.succeeded || []).length + " 张 " + ws.aspectRatio + " 无人物空景图（扣除 " + money(res.charged_cents) + "）");
      }
    }).catch(function (err) {
      ws.generatingScenes = false;
      paint();
      toast(err.message || "空景图生成未成功，费用已退回");
    });
  }

  function sendStageChat(rawText) {
    var text = String(rawText || "").trim();
    if (!text || ws.sendingChat || !ws.worldId) return;
    ws.sendingChat = true;
    ws.messages.push({ type: "user", text: text });
    paint();

    if (!ws.chatIdem || ws.chatIdem.key !== (ws.worldId + ":" + text)) {
      ws.chatIdem = { key: ws.worldId + ":" + text,
        id: "wc_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8) };
    }
    host().api("/api/worlds/" + ws.worldId + "/chat", {
      method: "POST",
      body: {
        message: text,
        schedule_mode: ws.scheduleMode,
        active_scene_id: ws.activeSceneId,
        chat_model: ws.chatModel,
        request_id: ws.chatIdem.id
      }
    }).then(function (res) {
      ws.chatIdem = null;
      ws.sendingChat = false;
      if (res && res.world) hydrateWorld(res.world);
      if (res && typeof res.balance_cents === "number") {
        ws.balanceCents = res.balance_cents;
        host().syncBalance(res.balance_cents);
      }
      // 清除关联单人角色的旧聊天缓存，切过去 1v1 时保持最新时间与状态
      ws.chars.forEach(function (c) {
        if (c.persona_id) host().invalidateChatCache(c.persona_id);
      });
      paint();
    }).catch(function (err) {
      ws.sendingChat = false;
      ws.messages.pop();
      paint();
      toast(err.message || "发送未成功，本次未扣费");
    });
  }

  function wireContainer(el) {
    if (el.__kywWired) return;
    el.__kywWired = true;

    el.addEventListener("input", function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.id === "kyw-world-name") { ws.worldName = t.value; }
      else if (t.id === "kyw-wb-paste") {
        ws.pasteText = t.value;
        ws.parseIdemKey = "";
        var cntEl = document.getElementById("kyw-wb-count");
        if (cntEl) cntEl.textContent = "粘贴区 " + ws.pasteText.length.toLocaleString() + " 字 · 当前共 " + collectAllBooks().length + " 本世界书";
      }
      else if (t.id === "kyw-aes-era") { ws.aesthetic.era = t.value; }
      else if (t.id === "kyw-aes-class") { ws.aesthetic.classTone = t.value; }
      else if (t.id === "kyw-aes-mat") { ws.aesthetic.material = t.value; }
      else if (t.id === "kyw-aes-note") { ws.aesthetic.customNote = t.value; }
      else if (t.getAttribute && t.getAttribute("data-aff-char")) {
        var cid = t.getAttribute("data-aff-char");
        var ch = ws.chars.filter(function (x) { return x.id === cid; })[0];
        if (ch) {
          ch.aff = Number(t.value);
          var lbl = document.getElementById("kyw-aff-lbl-" + cid);
          if (lbl) lbl.textContent = ch.aff + " / 100";
        }
      }
    });

    el.addEventListener("change", function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.id === "kyw-wb-files") {
        var files = Array.prototype.slice.call(t.files || []);
        if (!files.length) return;
        Promise.all(files.map(function (f) {
          return readFileAsTextOrDocx(f).then(function (txt) {
            return {
              id: "f_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
              name: f.name,
              chars: txt.length,
              text: txt,
              is_sample: false,
              charged: false
            };
          });
        })).then(function (added) {
          added.forEach(function (nb) {
            var existIdx = ws.books.findIndex(function (b) { return b.name === nb.name; });
            if (existIdx >= 0) ws.books[existIdx] = nb;
            else ws.books.push(nb);
          });
          if (!ws.worldName.trim() && added[0]) {
            ws.worldName = added[0].name.replace(/\.(md|txt|json|docx)$/i, "");
          }
          ws.parseIdemKey = "";
          paint();
          toast(added.length > 1 ? ("已加入 " + added.length + " 本世界书") : ("已加入世界书：" + added[0].name));
        }).catch(function (err) { toast(err.message || "读取文件失败"); });
        t.value = "";
        return;
      }

      if (t.id === "kyw-char-files") {
        var cfiles = Array.prototype.slice.call(t.files || []);
        if (!cfiles.length) return;
        Promise.all(cfiles.map(function (f) {
          return readFileAsTextOrDocx(f).then(function (txt) {
            var cname = f.name.replace(/\.(md|txt|json|docx)$/i, "");
            return {
              id: "u_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
              name: cname,
              role: "独立导入",
              room: "共享空间",
              trait: txt.replace(/\s+/g, " ").slice(0, 80) || "由角色卡文件导入。",
              origin: "uploaded"
            };
          });
        })).then(function (list) {
          ws.uploadedChars = ws.uploadedChars.concat(list);
          paint();
          toast("已加入 " + list.length + " 份独立角色设定");
        }).catch(function (err) { toast(err.message || "读取角色卡失败"); });
        t.value = "";
        return;
      }

      if (t.id === "kyw-stage-model") {
        ws.chatModel = t.value;
        if (ws.worldId) persistWorld({ chat_model: ws.chatModel }).catch(function () {});
        return;
      }

      var syncCid = t.getAttribute && t.getAttribute("data-sync-char");
      if (syncCid) {
        var ch = ws.chars.filter(function (x) { return x.id === syncCid; })[0];
        if (!ch) return;
        var val = t.value;
        if (val === "isolated") {
          ch.sync_mode = "isolated";
          ch.persona_id = 0;
        } else if (val.indexOf("p:") === 0) {
          ch.sync_mode = "synced";
          ch.persona_id = Number(val.slice(2)) || 0;
        } else {
          ch.sync_mode = "synced";
          ch.persona_id = 0;
        }
        paint();
      }
    });

    el.addEventListener("submit", function (ev) {
      if (ev.target && ev.target.id === "kyw-stage-form") {
        ev.preventDefault();
        var inp = document.getElementById("kyw-stage-input");
        if (!inp) return;
        var val = inp.value;
        inp.value = "";
        sendStageChat(val);
      }
    });

    el.addEventListener("click", function (ev) {
      var raw = ev.target instanceof Element ? ev.target : null;
      if (!raw) return;

      var backStory = raw.closest("[data-back-story]");
      if (backStory) {
        host().getState().rosterTab = "story";
        return;
      }
      var backApp = raw.closest("[data-back-app]");
      if (backApp) {
        host().getState().rosterTab = "multi";
        host().getState().keepMultiTabOnce = true;
        return;
      }
      var openPersona = raw.closest("[data-open-persona]");
      if (openPersona) {
        var pid = Number(openPersona.getAttribute("data-open-persona"));
        if (pid) host().invalidateChatCache(pid);
        return;
      }

      var roomRect = raw.closest(".arch-room-rect");
      if (roomRect) {
        ws.tplRoomKey = roomRect.getAttribute("data-room") || "supper-table";
        paint();
        return;
      }

      var actEl = raw.closest("[data-act]");
      if (!actEl) return;
      var act = actEl.getAttribute("data-act");

      if (act === "toggle-theme") {
        ws.theme = ws.theme === "dark" ? "light" : "dark";
        try { localStorage.setItem("kly-world-theme", ws.theme); } catch (e) {}
        paint();
        return;
      }
      if (act === "tpl-tab") {
        ws.tplTab = actEl.getAttribute("data-tab") || "photo";
        paint();
        return;
      }
      if (act === "use-template-new") {
        ws.preloadTemplate = true;
        location.hash = "#/worlds/new";
        return;
      }
      if (act === "load-main-sample") { addSampleBook("main"); return; }
      if (act === "load-addon-sample") { addSampleBook("addon"); return; }
      if (act === "clear-paste") {
        ws.pasteText = "";
        paint();
        return;
      }
      if (act === "rm-book") {
        ws.books.splice(Number(actEl.getAttribute("data-idx")), 1);
        ws.parseIdemKey = "";
        paint();
        return;
      }
      if (act === "rm-uchar") {
        ws.uploadedChars.splice(Number(actEl.getAttribute("data-idx")), 1);
        paint();
        return;
      }
      if (act === "toggle-embedded") {
        ws.includeEmbedded = !ws.includeEmbedded;
        ws.parseIdemKey = "";
        paint();
        return;
      }
      if (act === "import-story-persona") {
        var sel = document.getElementById("kyw-pick-story-persona");
        if (!sel || !sel.value) return;
        var sp = ws.storyPersonas.filter(function (p) { return Number(p.id) === Number(sel.value); })[0];
        if (!sp) return;
        if (ws.uploadedChars.some(function (u) { return u.name === sp.name; })) {
          toast(sp.name + " 已在待引入列表中");
          return;
        }
        ws.uploadedChars.push({
          id: "sp_" + sp.id,
          name: sp.name,
          role: (sp.tagline || "剧情角色").slice(0, 18),
          room: "共享空间",
          trait: sp.tagline || "从「剧情」栏引入，单聊与群聊共用记忆。",
          origin: "uploaded",
          persona_id: sp.id
        });
        paint();
        toast("已引入剧情角色：" + sp.name);
        return;
      }
      if (act === "add-manual-char") {
        var ni = document.getElementById("kyw-manual-name");
        var ri = document.getElementById("kyw-manual-role");
        var cname = ni ? ni.value.trim() : "";
        var crole = (ri && ri.value.trim()) || "新成员";
        if (!cname) { toast("请先输入角色姓名"); return; }
        ws.uploadedChars.push({
          id: "m_" + Date.now().toString(36),
          name: cname,
          role: crole,
          room: "共享空间",
          trait: crole + "，拥有独立记忆分区并与剧情栏互通。",
          origin: "uploaded"
        });
        paint();
        toast("已添加角色：" + cname);
        return;
      }
      if (act === "start-parse") { runParse(); return; }

      if (act === "goto-step") {
        var targetStep = Number(actEl.getAttribute("data-step"));
        if (targetStep > ws.maxStep) {
          toast("请先完成上一步操作");
          return;
        }
        ws.mode = "creator";
        ws.step = targetStep;
        paint();
        window.scrollTo(0, 0);
        return;
      }

      if (act === "add-entry") {
        var nid = "wb_u_" + Date.now().toString(36);
        ws.entries.push({ id: nid, kind: "自定义", title: "新公共设定条目", body: "在这里补充所有在场角色都应知晓的共同事实。" });
        ws.editingEntryId = nid;
        paint();
        return;
      }
      if (act === "edit-entry") {
        ws.editingEntryId = actEl.getAttribute("data-id") || "";
        paint();
        return;
      }
      if (act === "cancel-entry") {
        ws.editingEntryId = "";
        paint();
        return;
      }
      if (act === "save-entry") {
        var eid = actEl.getAttribute("data-id");
        var en = ws.entries.filter(function (x) { return x.id === eid; })[0];
        if (en) {
          var ti = document.getElementById("kyw-edit-title");
          var bi = document.getElementById("kyw-edit-body");
          if (ti && ti.value.trim()) en.title = ti.value.trim();
          if (bi && bi.value.trim()) en.body = bi.value.trim();
        }
        ws.editingEntryId = "";
        paint();
        return;
      }
      if (act === "del-entry") {
        var did = actEl.getAttribute("data-id");
        ws.entries = ws.entries.filter(function (x) { return x.id !== did; });
        paint();
        return;
      }

      if (act === "toggle-char") {
        var tcid = actEl.getAttribute("data-id");
        var tch = ws.chars.filter(function (x) { return x.id === tcid; })[0];
        if (!tch) return;
        var onCnt = ws.chars.filter(function (x) { return x.enabled; }).length;
        if (tch.enabled && onCnt <= 1) { toast("至少保留 1 位角色在场"); return; }
        tch.enabled = !tch.enabled;
        if (!tch.enabled && ws.povCharId === tch.id) {
          var nxt = ws.chars.filter(function (x) { return x.enabled; })[0];
          ws.povCharId = nxt ? nxt.id : "";
        }
        paint();
        return;
      }
      if (act === "set-pov") {
        ws.povCharId = actEl.getAttribute("data-id") || ws.povCharId;
        paint();
        return;
      }
      if (act === "save-step2") {
        ws.step = 3;
        if (ws.maxStep < 3) ws.maxStep = 3;
        persistWorld({ step: 3, max_step: ws.maxStep }).then(function () {
          paint();
          window.scrollTo(0, 0);
          toast("已同步角色至「剧情」栏");
        }).catch(function (err) { toast(err.message || "保存失败"); });
        return;
      }

      if (act === "set-bg-mode") {
        ws.bgMode = actEl.getAttribute("data-bg") || "gen";
        paint();
        return;
      }
      if (act === "set-ratio") {
        ws.aspectRatio = actEl.getAttribute("data-ratio") || "9:16";
        ws.stageViewport = ws.aspectRatio === "16:9" ? "wide" : "phone";
        paint();
        return;
      }
      if (act === "toggle-pack") {
        ws.packOpen = !ws.packOpen;
        paint();
        return;
      }
      if (act === "demo-mismatch") {
        if (ws.scenes.some(function (s) { return s.id === "sc_mismatch_demo"; })) {
          toast("违和拦截演示场景已在列表中，请点击替换芯片体验");
          return;
        }
        ws.scenes.unshift({
          id: "sc_mismatch_demo",
          title: "路边塑料桌大排档",
          meta: "违和拦截演示 · 自动检测",
          prompt: "嘈杂街边红色塑料凳、一次性桌布与强荧光白灯下的普通大排档。",
          tplKey: null,
          selected: true,
          generated: false,
          mismatch: true,
          overrideRisk: false,
          mismatchReason: "角色身份基准为隐形老钱 / 世家精英，路边塑料桌大排档会导致空间阶层严重割裂。",
          replacements: DEFAULT_REPLACEMENTS.slice()
        });
        paint();
        toast("已触发阶层违和拦截：可一键替换为同阶层高级场景");
        return;
      }
      if (act === "replace-scene") {
        ev.stopPropagation();
        var rsid = actEl.getAttribute("data-id");
        var ridx = Number(actEl.getAttribute("data-ridx") || 0);
        var rsc = ws.scenes.filter(function (s) { return s.id === rsid; })[0];
        if (rsc) {
          var reps = (Array.isArray(rsc.replacements) && rsc.replacements.length) ? rsc.replacements : DEFAULT_REPLACEMENTS;
          var chosen = reps[ridx] || reps[0];
          rsc.title = chosen.name;
          rsc.meta = "同阶层替换 · 已通过校验";
          rsc.prompt = chosen.prompt;
          rsc.mismatch = false;
          rsc.overrideRisk = false;
          rsc.generated = false;
          rsc.imageUrl = "";
          rsc.selected = true;
          paint();
          toast("已替换为同阶层高级场景：" + rsc.title);
        }
        return;
      }
      if (act === "override-scene") {
        ev.stopPropagation();
        var osid = actEl.getAttribute("data-id");
        var osc = ws.scenes.filter(function (s) { return s.id === osid; })[0];
        if (osc) {
          osc.overrideRisk = true;
          paint();
          toast("已保留该场景并标注阶层割裂风险");
        }
        return;
      }
      if (act === "toggle-scene") {
        if (raw.closest("[data-act='replace-scene']") || raw.closest("[data-act='override-scene']")) return;
        var scid = actEl.getAttribute("data-id");
        var tsc = ws.scenes.filter(function (s) { return s.id === scid; })[0];
        if (!tsc || isSceneReadyForRatio(tsc)) return;
        tsc.selected = !tsc.selected;
        paint();
        return;
      }
      if (act === "confirm-step3") {
        var pend = pendingScenesToGen();
        var fee = pend.length * ws.sceneCostCents;
        if (fee === 0) {
          ws.started = true;
          ws.step = 4;
          ws.maxStep = 4;
          persistWorld({ bg_mode: ws.bgMode, aspect_ratio: ws.aspectRatio, started: true, step: 4, max_step: 4 }).then(function () {
            if (location.hash !== "#/world/" + ws.worldId) {
              history.replaceState(null, "", "#/world/" + ws.worldId);
            }
            ws.mode = "stage";
            paint();
            window.scrollTo(0, 0);
          }).catch(function (e) { toast(e.message); });
          return;
        }
        var blocked = pend.filter(function (s) { return s.mismatch && !s.overrideRisk; });
        if (blocked.length) {
          toast("请先处理「" + blocked[0].title + "」的阶层割裂警告（一键替换或标注风险保留）");
          return;
        }
        if (fee > ws.balanceCents) {
          toast("钱包余额不足（需 " + money(fee) + "，当前 " + money(ws.balanceCents) + "），请先充值或选用免费纯色背景");
          return;
        }
        ws.modalType = "bill";
        paint();
        return;
      }
      if (act === "exec-scene-gen") { execSceneGeneration(); return; }
      if (act === "close-modal") { ws.modalType = ""; ws.pendingDeleteId = 0; paint(); return; }

      if (act === "ask-delete-world") {
        ws.pendingDeleteId = Number(actEl.getAttribute("data-wid"));
        ws.modalType = "delete";
        paint();
        return;
      }
      if (act === "exec-delete-world") {
        var delId = ws.pendingDeleteId;
        ws.modalType = "";
        ws.pendingDeleteId = 0;
        if (!delId) return;
        host().api("/api/worlds/" + delId, { method: "DELETE" }).then(function (res) {
          ws.worlds = ws.worlds.filter(function (w) { return Number(w.id) !== Number(delId); });
          host().syncWorlds(ws.worlds);
          if (res && Array.isArray(res.personas)) host().syncPersonas(res.personas);
          paint();
          toast("已删除该多人世界（关联单人剧情角色仍保留）");
        }).catch(function (e) { toast(e.message || "删除失败"); });
        return;
      }

      if (act === "set-viewport") {
        ws.stageViewport = actEl.getAttribute("data-vp") || "phone";
        paint();
        return;
      }
      if (act === "set-sched") {
        ws.scheduleMode = actEl.getAttribute("data-sched") || "natural";
        paint();
        return;
      }
      if (act === "switch-scene") {
        ws.activeSceneId = actEl.getAttribute("data-id") || ws.activeSceneId;
        paint();
        return;
      }
      if (act === "mention-char") {
        var mname = actEl.getAttribute("data-name") || "";
        var inp = document.getElementById("kyw-stage-input");
        if (inp && mname) {
          inp.value = "@" + mname + " " + inp.value.replace(/^\s+/, "");
          inp.focus();
        }
        return;
      }
      if (act === "quick-send") {
        sendStageChat(actEl.getAttribute("data-text") || "");
        return;
      }
      if (act === "reset-stage") {
        if (!ws.worldId) return;
        host().api("/api/worlds/" + ws.worldId + "/reset-chat", { method: "POST", body: {} }).then(function (res) {
          if (res && res.world) hydrateWorld(res.world);
          paint();
          toast("已重置本场舞台对话");
        }).catch(function (e) { toast(e.message || "重置失败"); });
      }
    });
  }

  /* =====================================================================
     Mount Entry Called by app.js Router
     ===================================================================== */
  function mount(container, routeMode, worldId, seq, query) {
    ws.container = container;
    ws.theme = loadSavedTheme();
    ws.modalType = "";
    wireContainer(container);

    container.innerHTML = '<div class="loading">正在载入多人世界工坊……</div>';

    var modelsP = host().api("/api/models").catch(function () { return { items: [] }; });
    var listP = host().api("/api/worlds");
    var detailP = (routeMode === "world" && worldId > 0)
      ? host().api("/api/worlds/" + worldId)
      : Promise.resolve(null);

    Promise.all([listP, modelsP, detailP]).then(function (all) {
      if (host().getState().renderSeq !== seq) return;
      var listData = all[0] || {};
      var modelData = all[1] || {};
      var detailData = all[2];

      ws.worlds = listData.items || [];
      host().syncWorlds(ws.worlds);
      if (typeof listData.balance_cents === "number") {
        ws.balanceCents = listData.balance_cents;
        host().syncBalance(listData.balance_cents);
      }
      if (typeof listData.scene_image_cost_cents === "number") {
        ws.sceneCostCents = listData.scene_image_cost_cents;
      }
      if (Array.isArray(listData.story_personas)) {
        ws.storyPersonas = listData.story_personas;
      }
      if (listData.samples) {
        ws.samples = Object.assign(ws.samples, listData.samples);
      }
      ws.models = modelData.items || [];
      ws.defaultModel = modelData.default || (ws.models[0] && ws.models[0].id) || "";

      if (routeMode === "template") {
        ws.mode = "template";
      } else if (routeMode === "new") {
        ws.mode = "creator";
        resetDraft();
        if (ws.preloadTemplate) {
          ws.preloadTemplate = false;
          ws.worldName = "《梧桐四号》新副本";
          ws.books.push({
            id: "sample_main",
            name: "wutong4_v2.2_worldbook_with_chars.md",
            chars: (ws.samples.main_book || "").length,
            text: ws.samples.main_book || "",
            is_sample: true,
            charged: true
          });
        }
      } else if (routeMode === "world" && detailData && detailData.world) {
        ws.mode = "creator";
        hydrateWorld(detailData.world);
        if (query && query.step) {
          var reqStep = Number(query.step);
          if (reqStep >= 1 && reqStep <= ws.maxStep) ws.step = reqStep;
        } else if (ws.started) {
          // 建好并启动过的世界 → 直接进独立群聊舞台（顶部仍留「编辑世界书 / 角色」入口）。
          ws.mode = "stage";
        }
      } else {
        ws.mode = "hub";
      }
      paint();
      window.scrollTo(0, 0);
    }).catch(function (err) {
      if (host().getState().renderSeq !== seq) return;
      container.innerHTML = '<div class="loading">' + esc(err.message || "多人世界加载失败，请刷新再试。") + '</div>';
    });
  }

  window.KYWorld = { mount: mount };
})();
