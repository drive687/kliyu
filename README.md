# 跨领域 · 第一步原型

> 独立产品。暂名「跨领域」。
> 2026-12-19 第一步：**把「上传人设 → 角色卡 → 聊天」这条最小闭环跑通。**
> 2026-12-20：**同一个角色，玩家自己选聊天模型来试。**

> **2027-01-02 · 0.12.184：MOJO 全量换渠道已上线。**
> - 对话模型 **45 个**：指定保留旧渠道 7 个、同名换 MOJO 4 个（价格按原毛利率倒推）、新增 MOJO 34 个（60% 毛利）；下架 11 个旧型号，原角色自动迁到新默认 **gpt-6.2-sol**。所有模型都有中文介绍和「¥10 约算」。
> - 图片模型 **7 个 / 16 个 SKU** 只在「生成插画」里选（默认 **gpt-image-2.6 · 1K = 23 分/张**）；聊天模型列表里不会出现图片模型。`mj-8.2`、`mj-v9` 按次出 4 张。
> - 售价全部 ≥55%（新增 34 个 60%），成本从 MOJO `/api/pricing` 读，`upstream_check.py` 每个周期自动跟价（对话 + 图片）。
> - 环境：`KY_MOJO_BASE=https://mojo-api.zhankaiai.cn/v1`、`KY_MOJO_KEY=...`、`KY_CHAT_MODEL=gpt-6.2-sol`。
>
> 下面较早的段落（例如「22 个模型」「Claude 5.5 默认」「43 分/张」）是历史记录，现行配置以本节、`chat_prices.json`、`image_models.json`、`pricing_policy.json` 为准。

> **2027-01-02 · 0.12.192 当前在售：42 个对话模型 + 6 个图片模型。**
> 0.12.185–0.12.191 的变化：移除 3 个非聊天向模型；徽章只留 4 个「主推」+「默认」`gpt-6.2-sol` +「按次」`gemini-4-argon`；42 个对话 / 6 个图片的 `note` 换成口语版介绍；`gemini-4-argon`、`claude-sonnet-5`、`grok-4.6`、`grok-4.7`、`kimi-k3-1-pro-261024` 已修复恢复；`seedream-5.5` 暂时下架。上方 0.12.184 段的 45 / 7 是当次上线记录。

不挂在无限里，用自己的前端、自己的库、自己的数据表；直接调用领域 API 的上游模型渠道。

## 模型分工

| 角色 | 模型 | 负责什么 |
|---|---|---|
| 整理 | GPT 6.2 Sol（`gpt-6.2-sol`，MOJO） | 从原文中提取事实：名字、年龄、性格、口吻、背景……没写的就留空 |
| 创意 | GPT 6.2 Sol（`gpt-6.2-sol`，MOJO） | 只补空字段：一句话、开场白、当前场景、示例对话 |
| 聊天（默认） | GPT 6.2 Sol（`gpt-6.2-sol`，MOJO） | 扮演角色，流式回复；**玩家可以给每个角色在 42 个模型里另选** |
| 角色发图 | GPT Image 2.6 · 1K（`gpt-image-2.6`，MOJO） | 自动出 1K 图，**23 分/张**；手动「生成插画」当前可选 6 个图片模型（`seedream-5.5` 暂时下架） |
| 备选 | GPT 6 Sol → Claude Sonnet 5.6 → Gemini 3.8 Flash per-call → …（8 个） | 玩家选的模型打不开或空回复时按顺序自动顶上 |
| 长期记忆整理 | GPT 6.2 Sol（`gpt-6.2-sol`，MOJO） | 把旧记忆 + 新对话合并成 summary / state / facts；旧记忆整理失败会自动换 `gpt-6-sol`（可用 `KY_MEMORY_MODEL` 覆盖） |

2026-12-21 提速：整理/创意默认改为 DeepSeek Flash（当时走官方直连，0.12.65 起改走领域上游）；实测同一段 285 字人设，旧 Claude Sonnet 仅整理就要 **56.85 秒**，DeepSeek Flash 整理 3.49 秒 + 创意补全 1.70 秒，共 **5.19 秒**。DeepSeek Flash 失败时按序回退到 gpt-6.2-sol（可用 `KY_PARSE_MODEL` / `KY_CREATIVE_MODEL` / `KY_PARSE_FALLBACK_MODEL` / `KY_CREATIVE_FALLBACK_MODEL` 覆盖）。**0.12.105 起整理/创意默认改为 GLM 5.3 FlashX**（deepseek-flash 的思考 token 会吃光 max_tokens、JSON 被截断，最终退成「未命名角色 / 全空」；链：`glm-5.3-flashx → gpt-6.2-sol → deepseek-flash`）。

## 扮演执行层

- 非 Claude 聊天模型（含 DeepSeek 备选）的 system prompt 最前面，拼的是 [`rules/扮演执行层-v1.4.1.md`](rules/扮演执行层-v1.4.1.md)（陪伴型另拼 [`rules/古法聊天-v1.1.md`](rules/古法聊天-v1.1.md)）；**Claude 系**单独走热加载的协作示范版 [`rules/扮演执行层-Claude-v1.4.1.md`](rules/扮演执行层-Claude-v1.4.1.md)（陪伴型叠加 `古法聊天-v1.1.md`，完整承接 v1.4.1 规则并避开命令式禁令与 `<source>` 触发拒演；旧版 `v1.0–v1.4` 与古法聊天 `v1.0` 留在 `rules/` 归档）。
- 2026-12-24 0.12.79 / 2026-12-26 0.12.99：**破甲组 4 个模型**在通用扮演执行层（+古法聊天）之后、角色资料之前，另拼 [`rules/破甲组指令-v5.4-破甲最有效+补充-冲突已处理.txt`](rules/破甲组指令-v5.4-破甲最有效+补充-冲突已处理.txt)（v5.2 实测比 Pro Max 好的「破甲（最有效）」全文 + 已化解冲突的 未命名.rtf 补充，sha256 `804bfa40…`，运行时把 8 个 `{{char}}` 换成当前角色名；v5.3/v5.2/v5.1/v5.0 文件还在 rules/ 留档）。其它 18 个模型不带；破甲失败回退 DeepSeek 时也不带。
- 这个 v1.0 是 2026-12-20 按 v0.4 调研候选的勾选结果整合的：H1–H10 反AI细则、A1–A8 能动性、E1–E8 情感、O1–O3 人物魅力、反AI词库、文风与格式。
- 改规则只需改这个文件（下一次请求就会重新读取），不用动 `app.py`、也不用重启。
- 角色卡新增可选字段：`goal_now`、`secret`、`stake`、`stress_tell`、`attitude`、`body`。
- 2026-12-20 追加：六张卡（顾沉舟、霍凛、林野、江驰、陈默、许阳）按 v0.4 §4.4 的补丁更新了「反差 / 专属例外 / 生活质感」与六个新字段；沈栖没动，`source_text` 原文没动。示例 JSON 和本地、香港数据库已同步。
- v0.4 调研稿（来源、候选、我的理由）见上一级目录的 `跨领域-扮演执行层-v0.4-调研与候选.md`。

### 玩家自选聊天模型

同一个角色、同一张角色卡、同一份聊天记录——只换背后说话的模型。

- 可选项来自领域 `/api/pricing` 的文本模型目录（现在 22 个：常规 18 个 + 2026-12-24 新接的破甲组 4 个；GPT、Claude、Gemini、GLM、DeepSeek、MiMo、MiniMax、千问…），不再绕无限 `/api/models`；带分组和介绍，缓存 5 分钟，连不上就用快照。只上架已经配了 `chat_prices.json` 售价的模型，避免新模型错按最低 1 分卖。
- 新建角色的「确认」页可以直接选；创建后，聊天页右上角的模型按钮随时可换。
- 选择存在 `personas.chat_model` 上，按角色记住；不复制角色、不改人设、不清对话。换了之后是在原来的对话上接着说。
- 选的模型就是「主模型」；它打不开或空回复时，仍是 DeepSeek Flash 自动顶上（会提示这次是备选答的）。

## 账号 / 钱包 / 计费（2026-12-20）

- `users` + HMAC 签名的 `ky_session` cookie（30 天，HttpOnly，SameSite=Lax）；密码 PBKDF2-SHA256。邮箱作登录名；注册后发验证链接（48 小时）。
- 每个角色有 `owner_id`，所有角色 / 消息接口都按当前登录用户过滤。迁移时 `owner_id=0` 的旧 7 个角色归站长；新用户注册时是空列表，**验证邮箱后自动复制 9 个 Gemini 示例角色**（只复制角色卡和开场白，不复制任何人的对话）。站长用 `KY_ADMIN_EMAIL` / `KY_ADMIN_PASSWORD` 在 `init_db()` 里建（已有账号不重置密码）。
- 充值：使用支付宝二维码 `static/payqr.png`；**微信支付 0.12.73 起在 staging 恢复**（`KY_WECHAT_RECHARGE_ENABLED=1`；收款码 `static/wechat-reward.jpg`，备注「微信赞赏不用于商业用途」）；prod 暂时仍关。跨领域订单 ID 是 `KY-…`，独立 `orders` / `codes` / `ledger` 表，不和无限串账。
  - 金额 ¥1–¥5000；**0.12.112 起不再加 1–99 分尾数**：新订单 `pay_cents = amount_cents`，客户按所选金额付款，并把订单号填到付款「备注 / 附言」。订单号可一键复制；站长按订单号 + 实际到账人工核对。旧订单的 `pay_cents` 不变。
  - 未标记付款 15 分钟失效；点了「我已付款」后 24 小时等站长审核。站长页面 `/admin` 可以「通过 / 拒绝」；通过后余额 = 该订单的 `pay_cents`（新订单就是所选金额）。
  - 兑换码 `KY…`：站长生成，一次性使用；`/recharge` 可以兑。
- 计价：`chat_prices.json` 是 2026-12-26 的价目快照（输入/输出，分 / 百万 token；0.12.100 起非破甲 18 个 = 上游成本 ×2.20，其中 `gemini-4-argon` 0.12.107 起按次：标准 36 分/次、长上下文 55 分/次，`gemini-3.8-flash` 0.12.108 新增：238 / 1180；破甲组便宜档 3 个——GLM 5.3 Flash 无审查版、DeepSeek V4.1 Flash 破甲版、DeepSeek V4.1 Flash 1214 破甲版 = ×2.40，GLM 5.3 破甲版 = ×2.20；Kimi K3.1 Pro 无审查版因上游下架已禁用），`/api/pricing` 可读。**`gemini-4-argon` 按次**：`mode: per_call`（「非缓存输入 + 缓存读/20」>100K 为长上下文）；其余 21 个按 token。
- **涨价 / 降价标签（0.12.101）**：`chat_prices_baseline.json` 存上一轮（0.12.107 这一轮是 0.12.100 的 2026-12-26 价目）现价与它逐模型对比后，模型选择弹层和价格表会给涨价的模型标「涨价」、降价的标「降价」、一涨一降标「有涨有降」，并写旧价 → 新价。以后调价：先把改之前的 `chat_prices.json` 的 `chat` 抄进 baseline（改 `date`），再改现价，标签自动重算。**计费方式换了不算涨/降**：0.12.107 起 `price_change.direction = "billing"`，界面标「按次计费」并给出按 token → 按次的旧新说明（单位不同）。
- **0.12.89 限时活动**：每个用户一次「让 AI 帮我整理」完整免单（整理 + 自动创意补全）。`users.parse_free_used` 记录是否用过（新老用户默认 0）；首次整理原子占名额，整理失败退回；`KY_FREE_PARSE_ENABLED=0` 可关活动。免单不扣余额，只写一条 `ledger(kind=parse_free, amount_cents=0, ref=free-parse-20261225)`；`/api/me` 的 `user.free_parse_available` 暴露资格。
  前端不再提“和无限同价”，只显示价格表和「按模型用量计费」。公式：
  `max(1, ceil(prompt_tokens/1e6*in + completion_tokens/1e6*out))` 分。聊天先按估算预扣、按上游 `usage` 结算、失败退回；角色整理（Claude）和创意补全（Gemini）成功也用同样公式收费。上游不给 usage 时用 `approx_tokens` 兜底。**聊天按实际 usage 全额结算，不再以预扣封顶**：预扣只是开聊门槛，超出部分照实补扣，余额可能变负，下一轮需充值；超出预扣的记录仍写 `data/chat_cost_overruns.log`。旧版「超出预扣由平台承担」曾导致 445 轮聊天只收回 ¥5.52、上游成本约 ¥7.66～9.00，已在 0.12.58 修正。
- 管理员首页/充值页/我的：`#/admin`、`#/recharge`、`#/me`、`#/login`；`GET /api/me`, `/api/pricing`, `/api/orders`, `/api/ledger`；`POST /api/orders`, `/api/orders/mark-paid`, `/api/redeem`, `/api/admin/codes`, `/api/admin/order-review`。站长手动加余额：`GET /api/admin/users?q=`, `GET /api/admin/grants`, `POST /api/admin/balance`（0.12.80）。
- 邮箱验证 / 找回密码：`POST /api/verify`（token 来自邮件）、`/api/resend-verify`、`/api/forgot`、`/api/reset`；页面 `#/verify`、`#/forgot`、`#/reset`。验证前不能新建/聊天/充值（403），验证后送 11 个示例角色。重置 token 30 分钟有效；忘记密码页无论邮箱是否存在都统一返回成功。
- 新用户赠送：验证邮箱成功后送 **¥0.20**（20 分，`KY_REGISTER_BONUS_CENTS`）；`users` 总人数达到 **800** 后关闭（`KY_REGISTER_BONUS_MAX_USERS=800`，按总人数含未验证算）。记 `users.bonus_cents` 并写一条 `bonus` 账本。照无限的模式，同一 `signup_ip` 只送一次（`signup_ip` 在注册时记）。之后同 IP 的新号仍能验证、拿 11 个示例角色，但不再送钱。
- 验证页每 2.5 秒轮询 `/api/me`：手机上点完验证链接，另一个仍开着 `#/verify` 的页面会自动跳到角色列表；另有「我已点过验证，刷新状态」按钮。
- 邮件走和无限同一套 SMTP（`KY_SMTP_HOST/PORT/USER/PASS` 从无限 env 复制），发件显示「跨领域」、主题带【跨领域】。本地 `KY_SITE_URL` 用本机地址，服务器是 `https://kliyu.cn`。
- 通用支付回调（非支付宝/微信官方签名）：`POST /api/payments/callback`，header `X-KY-Callback-Token` = `KY_PAY_CALLBACK_TOKEN`，body `{"order_id","amount_cents","transaction_id"}`；金额必须等于 `pay_cents`，通过则自动到账、写入 `pay_ref`、幂等。官方支付宝/微信自动回调还需要官方商户 AppID/商户号、私钥/证书等，当前仍保留站长人工审核。
- 服务器 `/opt/kliyu/app.env` 里设置 `KY_ADMIN_EMAIL`、`KY_ADMIN_PASSWORD`、`KY_COOKIE_SECURE=1`。本地开发可以放 `.env`（不进仓库）。

## 现在能做什么

- **18+ 门**（原型阶段是自述年龄，不是实名核验）
- **装到桌面（PWA）**：manifest + service worker + 图标；首页/登录页/「我的」有入口，`#/install` 分 iPhone / 安卓 / 电脑给安装步骤；Chrome 的 `beforeinstallprompt` 可一键安装
- **独立账号**：邮箱 + 密码注册 / 登录；注册后验证邮箱 + 自动得到 9 个示例角色；账号、角色、对话和余额都与无限分开
- **钱包 / 充值**：充值页、支付宝扫码、微信支付（0.12.73 起恢复；`KY_WECHAT_RECHARGE_ENABLED`）、KY- 开头的独立订单、兑换码、站长审核
- **充值系统开关（0.12.102，站长后台 `#/admin`）**：站长可随时关闭 / 开启充值，并自定义提示里的时间（默认 10:30，可写「明天早上 9:00」）。关闭期间用户不能生成订单、标记「我已付款」、用兑换码；点这些按钮会弹「网站暂时为人工审核，想充值的小伙伴请在10:30后充值，给老师们添麻烦了，望谅解。」（时间用站长填的）。站长审核订单、手动加余额不受影响。存 `settings` 表，立即生效，不用重启。
- **按量计费**：按模型输入 / 输出 token 扣费；聊天、角色整理和创意补全都扣；每次调用最低 1 分。0.12.107 起 Gemini 4 Argon 按次扣费（36 分/次，长上下文 55 分/次），不看输入输出 token。
- **每轮花费可见**：每条 AI 回复下面显示「本轮花费 ¥x.xx」（`messages.cost_cents`，新消息起有；历史消息不补）。
- **自动翻译（0.12.94，已上线 0.12.95）**：默认开启。AI 回复里每句主要不是中文的话，原句标点后直接附「（简体中文译文）」；不再选目标语言，也没有单独的译文块。聊天页右上角是**纯图标开关**（无可见文字），点一下切换「取消语言转换」：开启后模型只用原生语言、不附译文；设置页也有同名勾选项。译文与回复在同一次模型调用里生成并按 token 结算，历史/长期记忆只保留纯原文。**0.12.95 已上线正式。**
- **模型选择处的轮数估算**：每个模型后面标 `¥10 ≈ 短 N 轮 / 长 M 轮`（短对话按 5,000 token/轮、长对话按 12,000 token/轮估；每次最低 1 分）；按次的 Gemini 4 Argon 改标 `¥10 ≈ 标准 27 次 / 长上下文 18 次`；价格表同样显示。
- **模型选择（0.12.74）**：Gemini 4 Argon 置顶并标「旗舰 / 按次（0.12.107 前是高价）」；模型弹层只滚动列表，关闭按钮常驻，点背景或选完立即关；返回列表先用内存缓存立即画，后台预热缩小并会在离开时取消。
- **站内公告**：首页和登录页顶部有「公告」块，含 QQ 群 467086608 联系方式。0.12.71 起 QQ 群入口不再藏在折叠的公告里：桌面侧栏/手机列表底部常驻「售后 QQ 群 467086608」+「意见收集箱」，聊天页脚和聊天「…」菜单也有；「我的」页新增售后与意见卡片。
- **意见收集箱（0.12.71）**：`#/feedback` 页面，玩家登录后可写 4–2000 字意见（可选联系方式）；站长页面可看未读/已读、标为已读、删除。只有站长能看，不公开、不进入聊天记录。
- **微信支付（0.12.73）**：充值页恢复「微信支付」方式，微信收款码用 `static/wechat-reward.jpg`，并注明 **微信赞赏不用于商业用途**。充值和以前一样建 KY 订单、按精确金额付款、点「我已付款」等站长确认。
- **速度优化**：HTTP 连接复用（requests Session，失败自动回退 urllib）、服务端关 Nagle、规则文件按 mtime 缓存、前端 SSE 改为 requestAnimationFrame 合并渲染。
- **首屏提速（0.12.68）**：HTML 一到就并发预取关键 API；Service Worker 的导航改缓存优先（后台更新）；带 `?v=` 的静态资源一年 immutable。
- **记忆导入（0.12.69/0.12.70/0.12.195）**：长/复杂旧对话导入不再因 DeepSeek Flash 的思考 token 吃满 1600 上限而报「记忆整理失败」；失败会重试一次并记 `data/memory_failures.log`（不含正文）。旧对话单次上限：**24MB 文件**；文本 **0.12.195 起 1200 万字**（0.12.70 时 50 万字；超过 50 万字自动分段整理再合并），同时最多 2 个整理在跑。
- **首页 / 我的角色**：剧情型、陪伴型分成两组，各有位数和一句话说明；新建确认页的类型选项也用同一句说明
- **新建角色**：粘贴文字或上传 `.txt / .md / .json / .docx` → Claude 整理 + Gemini 补全空缺 → 可以逐项改 → 创建。文本类文件 **2 MB** 上限，原文最多 **2,097,152 字**（另按约 1 汉字=1 token 估算 ≤100 万 token，别顶爆模型 1M 上下文）；`.docx` 用 `POST /api/extract-docx`（登录且验证邮箱后），服务器只读 `word/document.xml` 抽段落文字，**10 MB** 上限，整份文档不分格式只取正文
- 整理解析容错：`extract_json_object` 可容忍模型回复前后的解释文字、代码围栏、未转义换行和尾逗号；模型回了非 JSON 会先让同一模型再试一次（失败调用不计用户用量），两个模型都失败才 502；失败原文会记到 `data/parse_failures.log` 供排查
- **聊天**：流式回复，按角色卡的口吻说话；消息存在服务端 SQLite
- **玩家选模型**：每个角色单独选聊天模型；创建前能选，聊天页右上角随时换（**Claude Opus 5.5 已于 2026-12-22 删除，不再使用**：此前因上游 usage 把缓存输入报成 30 万+ prompt_tokens、单轮可异常扣到 ¥21.16 而下架，现从价格表和目录快照中彻底删掉）
- **自动备选**：选中的模型（或 Claude / Gemini / GPT 主模型）没回上来，换 DeepSeek Flash
- **角色卡**：聊天里点顶部名字，看完整角色卡（性格、口吻、背景、原始设定……）
- **删除角色**（连同对话）

## 0.12.196 朋友圈改版（图二 · 微信相册风）+ 角色按人设自动发朋友圈 · 仅 staging

**用户给的两张图**：图一是跨领域现在的动态 feed，图二是想要的微信个人相册 UI；同时要求
角色自动发朋友圈，频率按人设，成本记到跨领域。

### UI（`static/qq-mobile.js` / `qq-mobile.css`）

- 动态 feed / TA 的动态 / 我的动态三个页面换成图二的暗色相册风（固定深色，不用全局主题）：
  - 封面从 152px → **高约 250px**（`min(64vw, 34vh)`，最小 208px）；动态 tab 的 48px 标题栏
    改成盖在封面上的**透明栏**（左「我」头像、右相机），中间的「动态」标题去掉；
  - 我的动态 / TA 的动态保留封面上的返回箭头 + 相机（白色、无圆底）；名字和 62px 头像压在封面右下；
    TA 的动态封面优先用角色 `appearance.background_image`，没有才用渐变；
  - 帖子的头像是「一次只放封面」：TA 自己的帖不重复显示头像 / 名字，只留正文、大图、
    图片下面的「1分钟前」和右侧 **`••`**；点 `••` 打开 赞 / 评论 / 删除 底部菜单；
    评论操作仍展开原来的 `#qqm-cm-input`；
  - 评论带 24px 小头像（`comments[].avatar`，角色头像 / 我的头像）；单图 220px 方图、去边框；
  - **不能把别人的话算到 TA 头上**：TA 的动态页里还有「我」和关联角色（同一世界）的帖子，
    这些帖子仍显示作者头像+名字，只有 `persona_id === 当前 TA` 的帖才用无头像相册样式；
  - 动态 feed 仍保留每位作者的头像、地点·时间、原 赞/评论 按钮（0.12.173/0.12.177 的测试仍过）；
  - TA 的动态在封面下加一行「按 TA 的人设自动发朋友圈 · 约每 N 小时一条 · 下次 X 小时后」；
  - `list_personas` 增加 `background_image`（只多一个 URL 字段）。

### 自动发朋友圈

- 新表 `persona_moment_schedules`：`cadence_hours / cadence_label / cadence_reason /
  next_at / last_at / last_post_id`；**只给「已验证用户 + 至少一条玩家消息」的角色排期**
  （prod 1464 用户 / 17132 角色里只有 854 个聊过——不然会给 1.6 万个没聊过的示例角色白烧 token）。
  首次 next_at 用 pid 稳定打散；幂等。
- 按人设算频率：`moment_cadence_for_card()` 从 personality / voice / background / tagline 的
  外向·爱分享类 vs 话少·慢热·高冷类线索打分，再按 name+id 做稳定抖动：
  爱分享 **6–10 小时** / 日常 **18–36 小时** / 偶尔发 **48–96 小时**。
  `generate_persona_moment` 的 prompt 也新增 `cadence_hours`（4–168 的整数）；
  生成成功后模型估的 cadence 回写，**下次**按它排；`/api/moments?persona_id=` 返回
  `auto:{cadence_hours, cadence_label, next_at, last_at, daily_cap}` 给前端显示。
- 调度只在 `main()` 起线程（测试 import app / init_db 不会偷跑）：启动 45s 后每 60s 扫一次；
  `MOMENT_AUTO_BATCH=6`、**每用户 24h 最多 6 条**（到顶把 next_at 推后 1h）、失败退避 1800s、
  全局 tick 锁防重；生成的帖 `source='auto'`、`created_at` 用当前时间。
  每次先读过期表、模型调用在 DB 锁外、写回前再确认 persona 还在。
- **跨领域成本**：`generate_persona_moment` 现在带 `usage` 取实际 token；
  每条 moments_posts 记 `source / model / prompt_tokens / completion_tokens / cached_tokens /
  cost_cents`（seed / manual 也记，自动的 source=auto）。**不扣玩家余额、不写 ledger**；
  「跨领域成本」直接 `SELECT SUM(cost_cents) FROM moments_posts WHERE source='auto'`。
  10MB 旧对话导入的 0.12.195 内容没动。

### 验证

- `_test/test_20270102_moments_auto.py` **31 PASS**：三档人设频率、只给聊过的 verified 角色排期、
  到期生成 / 成本字段 / 不改余额 / 每用户 24h 上限 / 失败退避 / 不重复 / usage/cost/cadence、
  main 才起线程。
- `_test/browser/check-012196-moments-ui.mjs` **31 PASS**（本地 390×844 Chrome + 假数据）：
  feed 透明顶栏+250px 封面+仍有作者头像 / 点封面仍能换封面 / 点昵称仍能改名；
  TA 相册 250px 封面（角色 background_image）、无重复头像、`••` 菜单、时间在图下、评论小头像、
  「约每 9 小时一条」；我发的帖仍保留作者（不误算给 TA）；我的动态同款；
  390×700 也无横向溢出、0 page error。截图 `_test/screens/012196-*.png`。
- 回归：`test_20270102_import_10mb.py`、`test_012192` / `test_012193` / `test_012194` /
  `test_20270102_availability_down` 在 0.12.196 版本断言下 PASS。
- **staging 真模型实拨（19:20 左右）**：临时 uid 19 / pid 177（已清理）——排期初始 9h、
  强制到期后 21.0s 生成一条 `source='auto'` 朋友圈（gpt-6.2-sol，prompt 5604 /
  completion 268 / cached 4480 / cost_cents 1），模型估的 cadence 8h 回写、next_at 更新，
  balance 5000 不变、ledger 0 行。清理后 staging 回到 users 4 / personas 26 /
  schedules 10（4 偶尔发 + 5 日常 + 1 爱分享）/ 无孤儿。
  调度在 19:19:37 日志 `moment auto: schedules added 10`。
- staging 只读 UI smoke（uid 2，不改数据）：feed 7 帖、250px 封面、无横向溢出；
  `#/moments/50` 显示「约每 8 小时一条 · 下次 1 小时后」，0 page error。
- 部署：dev `96c0b3e` → origin/dev → `/opt/kliyu-staging`；`/api/health` build
  `0.12.196-2027-01-02` / frontend `0.12.196`；**main / prod 仍是 0.12.194，未动**。
  回滚：staging 回 `d975e0c`（或 revert `96c0b3e`）；新表/新列留着不影响旧代码。

## 0.12.195 旧对话导入支持 10MB 文件：文本上限 1200 万字 + 超长对话分段整理 · 仅 staging

**用户反馈**：导入旧对话文件太大没办法导入，她最高的文件有 10MB。

- **瓶颈不是文件大小**：文件 24MB / 请求体 40MB 0.12.70 起就已设置；当时实际卡的是
  `MAX_IMPORT_TEXT_CHARS = 500,000`。实测 10MiB 中文 .txt = **3,637,930 字**，在 50 万字处
  就被 `parse_conversation_export` 拦住（400「对话记录太长了（最多 500000 字）」）。
  线上 1/1–1/2 有 7 次 `import-conversation` 400（这条上限错误走 400）、同期无 413。
- **改**：`MAX_IMPORT_TEXT_CHARS` 500,000 → **12,000,000 字**（也够 10MB 英文 JSON
  过解析前的长度检查）；文件 24MB / 请求 40MB 不变。
- **超长对话不能一次塞给模型**：`_summarize_memory` 对 >50 万字的 transcript 改成
  map-reduce —— `_split_memory_transcript` 优先在空行 / 换行切成每段 ≤50 万字；2 个 worker
  并行，每段只整理本段；再按时间顺序把各段中间记忆卡 + 旧记忆交给模型合并成一张最终卡，
  state 必须接最后一段。≤50 万字的对话仍走原来的单次 `_summarize_memory_once`（自动记忆
  整理也适用）；任一段失败就整体 502，不保存半张卡。新增 `MEMORY_CHUNK_CHARS=500_000`、
  `MEMORY_CHUNK_WORKERS=2`。
- `POST /api/personas/<id>/import-conversation` 响应多一个 `segments`；前端提示
  「单个文件 24 MB 以内」「10 MB 的旧对话会自动分段整理，可能要等几分钟，不要关闭页面」，
  成功 toast 带「分 N 段整理」。
- 顺手修过期提示：后端文件过大 12 → 24 MB；docx「最大 5 MB」→ 10 MB。
- **本地测试** `_test/test_20270102_import_10mb.py`：ALL PASS（10MiB 解析 0.27s、106,998 条、
  3,637,930 字、8 段、HTTP 假上游 200、segments=8、分段失败即中止、小对话仍单次调用）。
  版本断言改到 0.12.195 后，`test_012192` / `test_012193` / `test_012194` /
  `test_20270102_availability_down` 回归 PASS。
- **staging 真模型实拨（18:38–18:40）**：临时账号/角色 uid 18 / pid 176（跑完已清理）。
  同一份 10MiB 中文 .txt：**HTTP 200、95.7s、imported_messages=106,998、chars=3,851,926、
  segments=8**；最终 summary / state / facts 已写入 `memories`；无 `memory_failures.log` 记录；
  清理后 staging users 4 / personas 26、无孤儿 memory。
- **只上 staging**：dev `841f8c6` → origin/dev + `/opt/kliyu-staging`；staging `/api/health`
  build `0.12.195-2027-01-02` / frontend `0.12.195`。**main 未合并、prod 仍 0.12.194-2027-01-02。**
  回滚：staging 回到 `8668bc0`（或 revert `841f8c6`）；数据表未变。

## 0.12.194 只读接口首屏快照：缓存即出、后台刷新（stale-while-revalidate）· 已上线

**用户要的**：网页和 PWA 打开首页 / 信息页 / 聊天都快。0.12.193 把静态资源缓存做完了，
这一版把首屏还要等的 4–6 个只读接口也改成「先用上次快照立刻画、后台再拉实时数据」。

- **做法（`static/app.js`）**：`api()` 对白名单里的只读 GET JSON 写 localStorage 快照
  （`ky_snap_v1:<path>`，`{t,d}`）。每次页面加载，每条路径第一次请求先用快照立即返回
  （同步 → 微任务就渲染），同时后台拉实时数据；回来更新快照并悄悄重绘界面。
  **每条路径每次页面加载只用一次快照**（`snapshotUsed`），之后的刷新/轮询照常走网络；
  `snapshotRevalidate` 会复用 index 预取已在路上的那个请求，不重复发。
- **白名单（只读）**：`/api/me`、`/api/me/ui-prefs`、`/api/models`、`/api/pricing`、
  `/api/image-models`、`/api/personas`、`/api/worlds`、`/api/favorites`、
  `/api/worlds/<id>`、`/api/moments`、`/api/personas/<id>(?query)`（含 `light=1`、
  `message_limit=80&omit_source=1`）、`/api/personas/<id>/{phone*,proactive,moments}`。
  **不含** `/api/health`、`/api/orders`、`/api/ledger`、`/api/qr`、`/api/admin`。
- **后台刷新后的悄悄更新**（`snapshotFreshApply`）：`/api/me` → `state.user` +
  页面上的钱包文字（`.top-balance`、`.sq-user-link small`、`.qqm-balance-val`、`#wallet-balance`）；
  `/api/personas`、`/api/worlds` → 桌面 roster（`renderRosterArea`）/ 手机消息列表
  （`renderMessages`）/ 联系人列表（`renderContacts`）；聊天详情 → `applyChatSnapshot`
  （`chat.streaming` 或 `state.chatSending` 时跳过，不动输入框；`rememberActiveChat` 回写内存缓存）。
- **防串 / 防旧**：快照 24h 过期；单条 >400KB 不存；总量 >2.5MB 按时间丢最旧到 1.5MB；
  登出/登录/改密 `resetChatCache()` → `snapshotClearAll()`；后台 401/403 → 清空并回登录；
  **任何写操作成功之后本页 `snapshotLocked = true`**，后面的 GET 不再拿快照当先手。
- **实测（prod Chrome，同 0.12.193 的测法）**：
  - 桌面首页 刷新 **1,909→117ms**、再开 **4,956→113ms**
  - 桌面聊天 刷新 **1,892→121ms**、再开 **2,911→105ms**
  - 手机首页 刷新 22,056→**111ms**、再开 2,394→**85ms**（改前那次刷新正赶上链路抖）
  - 首开仍是 5.2–9.0s（要跨境拉一次实时数据 + 写快照）；之后全部 85–121ms 出内容。
  - 刷新后的 `/api/*` 请求仍在（10ms 发出、约 1.3s 回来）——那是后台刷新，不挡首屏。
- **本地验证（API 人为延迟 900ms，`KY_TEST_API_DELAY=0.9`）**：
  `_test/browser/check-012194-snapshot-swr.mjs` **13 PASS**：冷加载 1,903ms → 快照刷新 **47ms**
  出首屏（旧消息/旧余额）→ 后台刷新回来补上新消息、钱包 ¥500→¥623.45；手机消息列表 44ms；
  0 page error。`_test/test_012194_snapshot_swr.py` **42 PASS**。
  0.12.193 回归仍 PASS：`test_012193_pwa_cache_speed.py` 26、`check-012193-pwa-cache.mjs` 9、
  `check-012193-pwa-release.mjs` 6（版本断言更新到 0.12.194 / 0.12.195 的模拟发布）。
- **上线**：dev `74f6eec` → staging → main → prod；`/api/health` build `0.12.194-2027-01-02` /
  frontend `0.12.194`；index 12 处 `?v=0.12.194`；SW 缓存名仍是 `kliyu-shell-hash-v1`
  （没变，静态缓存继续有效，只有 app.js 换了 URL）；`health_check.py --json → []`、无 5xx。
  回滚：revert `74f6eec`（快照 key 留在浏览器里不影响旧代码——旧代码不读它）。

## 0.12.193 PWA 打开提速：静态资源跨发布复用缓存 + 提前注册 SW · 已上线

**用户反馈：打开 PWA 还要卡十几秒到半分钟。** 2027-01-02 17:20–17:55 实测定位 + 修复。

- **根因（都是传输/缓存，不是服务端 CPU 或数据库）**：Mac→香港链路 RTT 250ms、丢包 5–20%（同一时段到 223.5.5.5/百度 0%）；服务器 TCP 还是 cubic。首包的 250KB CSS/JS 在丢包链路上要十几到几十秒。
- **SW 之前几乎没起作用**：截至 17:00 的 1 小时访问日志里 77 次页面加载、73 次 `/static/app.js`（≈95% 都没吃到缓存）。原因：① `index.html` 在 `window.load` 后才注册 SW，load 要等头像/图片，跨境慢时被拖到十几秒，SW 一直装不上；② 每次发布改 SW `VERSION` + 清空旧缓存 + index 里 12 个 `?v=` 全换，没改的 CSS/JS 也要整套重下（安装时还 `cache:"reload"` 强制绕 HTTP 缓存）；③ 静态资源缓存命中后仍在后台重拉一遍；④ SW 注册前，首页背景还会预热 6 个配角各 80 条消息，抢带宽。
- **改了什么**
  - `app.py`：`served_index_html()` 对外发的 index 里，除 app.js 外的 11 个静态资源 `?v=` 改为 **内容 sha256 前 12 位**（`_asset_content_version`，按 mtime/size 缓存）。没改的文件 URL 不变 → 浏览器/SW 缓存跨发布继续用；只有真改过的文件才换 URL。app.js 的 `?v=` 仍是发布版本号（更新弹窗靠它和 `/api/health` 的 `frontend_version` 比较，`FRONTEND_VERSION` 不变）。
  - `static/sw.js`：`VERSION` 固定为 `kliyu-shell-hash-v1`（不再随发布清空）；安装时已有旧壳 → 只补缓存里没有的 URL（`cacheMissingAssets`），第一次装 → 只存 index，等页面 `load` 后由页面把已下载的 `/static/*` 发来（`kliyu-cache-loaded`）从 HTTP 缓存搬进 Cache Storage；导航时若还在用旧壳，顺手把新 index 里缺的新哈希资源预取（用户点「立即刷新」时新 app.js 已就位）；静态资源缓存命中直接返回，不再后台重拉；卸载响应里不再用 ignoreSearch 误配旧版本。
  - `static/index.html`：SW 注册提到 `<head>`（拿到 HTML 就注册，不等 load）；底部改为 load 后 `postMessage` 回传本次已下载的静态 URL。
  - `static/app.js`：`CHAT_PREFETCH_LIMIT` 6→4；`navigator.connection.downlink < 3`（Mbps）或 saveData 时跳过聊天预热（弱网不和首屏抢带宽）。
  - Caddy（kliyu.cn vhost，`/opt/gacc-forum/Caddyfile`，备份 `.bak.20270102-zstd`）：`encode zstd gzip` → `encode { zstd best gzip 9 }`。app.js 91,087→80,057 B（-12.1%）；首屏静态合计 252,902→223,959 B（-11.4%）。
  - 服务器内核：开 BBR + fq（`tcp_available_congestion_control` 里有 bbr；`/etc/sysctl.conf` + `/etc/sysctl.d/99-kliyu-bbr.conf` 持久化，sysctl --system 后仍是 bbr/fq）。同一条连接下 92KB（gzip）的 app.js：开前 10.35s → 开后 7.1–8.4s。
  - 版本：`BUILD = 0.12.193-2027-01-02`，frontend `0.12.193`，index 12 处 `?v=0.12.193`；SW `kliyu-shell-hash-v1`。
- **实测（prod，同一支 Mac Chrome，真实跨境）**
  - 改动前（17:26 前后）：桌面首页首开 16,150ms → 刷新 3,374 → 再开 1,382；桌面聊天首开 10,447 → 刷新 2,800 → 再开 **13,138（sw=false，SW 没装上）**；手机首页首开 8,280 → 刷新 1,611（sw=false）→ 再开 1,673。
  - 改动后（17:53，网络仍在抖）：桌面首页首开 13,801 → 刷新 **1,909（静态 xfer 0）** → 再开 4,956；桌面聊天 7,952 → 1,892 → 2,911；手机 再开 2,394（首开那次 `ERR_CONNECTION_CLOSED`，同一时段链路抖动）。所有成功流程 `navigator.serviceWorker.controller` 都是 true（改前聊天流长 `sw=false`）。
  - 刷新后 13–14 个 `/static/*` 全是 `transferSize 0`（SW 缓存）；首屏静态 223,959 B（改前 252,902 B）。
  - 发布模拟（本地 Chrome 真 SW）：改 app.js + styles.css 并 +1 版本 → 旧壳下重新打开，服务器只收到 `styles.css?v=<新哈希>` 和 `app.js?v=0.12.194` 两个静态请求（其它 10 个不再重下）→ 下一次刷新新壳生效、静态全缓存。
  - 上线后 12 分钟访问日志：34 次页面加载只 14 次 `/static/app.js`（改前 77 次加载 73 次）；`/api/*` 仍不缓存（余额/消息必须实时）。
- **验证**：`_test/test_012193_pwa_cache_speed.py` **26 PASS**；`_test/browser/check-012193-pwa-cache.mjs` **9 PASS**（本地，真 Chrome + SW：首开缓存填满 → 刷新 → 新页静态 xfer 全 0）；`_test/browser/check-012193-pwa-release.mjs` **6 PASS**（发布模拟：只下载改过的两个文件）。原 `test_20270101_perf_payload.py` 仍全 PASS；`test_012192_notice_update.py`、`test_20270102_availability_down.py` 的版本号已更到 0.12.193。
- **上线**：dev `9bfed9c`（+ `1a58cca` SW 预取）→ staging → main → 正式；`/api/health` build `0.12.193-2027-01-02` / frontend `0.12.193`；首页哈希 `styles.css?v=3e03bfc50f3f`、`app.js?v=0.12.193`；prod `sw.js` 含 `cacheMissingAssets`。回滚：revert `9bfed9c` + `1a58cca` 即回 0.12.192（同时把 Caddyfile 备份、sysctl 改回 cubic/fq_codel 即回原网络设置）。
- **还是慢在哪**：跨境链路的 RTT/丢包没有变（本机到香港 250ms、5–20% 丢包，到国内 0%）。现在只省掉重复下载；首开仍要走网络（本次 8–14s），重开/刷新 1.9–5s 主要是 `/api/me`、`/api/personas`… 那 4 个并发接口的一个 RTT。要再快需要国内中转/CDN，或给这些只读接口做「缓存即出、后台刷新」（本次没做，怕余额/未读显示旧）。

## 0.12.192 更新公告对齐当前模型目录（42 对话 / 6 图片）· 已上线

- 0.12.184 的「更新公告」还是当时的 45 个对话模型 / 7 个图片模型；0.12.185–0.12.191 之后当前在售是 **42 个对话模型 + 6 个图片模型**（3 个非聊天向模型移除；`seedream-5.5` 暂时下架）。本次只改公告，不动模型目录、价格或计费。
- `static/app.js` 的 `UPDATE_NOTICE_TEXT`（登录页公告区、侧栏「公告」、手机「站内公告」共用）换成：**本次更新：① 42 个对话模型和 6 个图片模型的中文介绍全部换新，更像朋友介绍一样告诉你它是什么、适合聊什么。② 模型列表整理：3 个非聊天向模型已移除，徽章只留 4 个「主推」：千问 3.8 Flash、GLM 5.3 Flash 无审查版、DeepSeek V4.1 Flash 破甲版、Gemini 3.8 Flash（按次）；另有「默认」GPT-6.2 Sol 和「按次」Gemini 4 Argon。③ 已修复并恢复 Gemini 4 Argon、Claude Sonnet 5，Grok 4.6 / 4.7、Kimi K3.1 Pro 也恢复可选。④ 图片模型当前 6 个：Seedream 5.5 暂时下架，其余在「生成插画」里可选，价格按所选档位实时显示，默认 GPT Image 2.6 · 1K。⑤ 每个模型仍带「¥10 约算」并随上游成本自动跟价；默认聊天模型仍是 GPT-6.2 Sol，原有角色、聊天记录和余额不变。**
- 未读 ID：`UPDATE_NOTICE_ID` → `2027-01-02-model-intros-badges`；`ACTIVITY_NOTICE_ID` → `2027-01-02-mojo-image-models-6`（活动公告从 7 个图片型号改成 6 个并注明 Seedream 5.5 暂时下架）。读过上一版 MOJO 公告的用户也会重新看到两个红点。
- 另外把价格表里写死的「可选下面 7 个图片模型」改成 `pr.images.models.length` 动态数量（当前显示 6），避免下次增减图片模型又对不上。
- 版本：`BUILD = 0.12.192-2027-01-02`、index 12 处 `?v=0.12.192`、SW `kliyu-v113-model-intro-notice`（上一版 frontend 是 0.12.185，前端换版会让打开中的页面弹「页面需要刷新一下」）。
- 验证：`_test/test_012192_notice_update.py` 33 项 PASS；`_test/browser/check-012192-notice-update.mjs` **31 项 PASS**（4 张公告卡、5 条新文案与 `<br>`、新 ID、旧读者重新未读、已阅只清一张、侧栏展开全读、价格表动态 6、390 登录页与手机「站内公告」同文、0 page error）；正式 `_test/browser/check-012192-notice-update-prod.mjs` **17 项 PASS**（1440 / 390 / 登录后侧栏 / 手机公告弹层）。日志 `_test/012192-notice.log`、`_test/012192-notice-prod.log`；截图 `_test/screens/012192-*.png`。
- 已上线：dev `fb44cbd` → staging `0.12.192`（`/api/health` frontend `0.12.192`，health_check `[]`）→ main `fb44cbd` → 正式 `/opt/kliyu` 重启后 `/api/health` build `0.12.192-2027-01-02` / frontend `0.12.192` / `image_model_count=6`，首页 12 处 `?v=0.12.192`，`app.js` 含新公告与新 ID，`sw.js` v113，`health_check.py --json → []`。

## 0.12.180–0.12.182 傍晚 502 / 上游体检网络超时：告警去重、恢复后不补报

- **0.12.182 5xx 冷却按状态码分桶**：22:09–22:11 又出现 6 条新 502
  （上游直接回 `403 余额或额度不足`，/v1/balance 当时仍有 ¥67.19，service-status 也说健康；
  22:12 起直连 200、22:12:33 起玩家请求 200，约 2 分钟后自行恢复）。0.12.180 用一个标量
  `five_alert_at`，21:53 的 500 冷却把 22:09 的新 502 压住了（22:10 只记 `ALERT THROTTLED`）。
  改成 `five_alerts={status: ts}`（500/502 互不压制），旧 state 标量按 `state.issues` 里
  真正提醒过的状态码迁移（不拿后来被节流塞进 `http5` 的其他状态码当旧账）。

- **0.12.181 修 0.12.179 的幂等回放回归**：`_send_chat_replay` 新增
  `message_total` 查询时用了 `rep["persona_id"]`，但 `find_chat_send` 与重新生成
  回放用的 SELECT 没带 `persona_id`，导致同一 `client_msg_id` 的重复 POST
  在回放阶段 500（`IndexError: No item with that key`；21:53:39 一条实测）。
  给这两处 SELECT 补上 `persona_id`，回放恢复 200；`_test/test_012123_chat_idempotency.py`
  原先 9 项 FAIL 全部转 PASS，新增 `message_total == 数据库消息数` 断言。

- **17:36–17:55 的 502 是上游 TLS 握手超时**：`data/upstream_502.log` 的 18 条 502 日志、
  journal 的 23 条 5xx 都是 `Read timed out. (read timeout=30)`；这里的 30 秒是 requests
  的 **connect timeout**（`UPSTREAM_CONNECT_TIMEOUT`），卡在 TLS 握手，不是模型读超时。
  17:40 的 `upstream_check` 同时报 `/v1/balance`、`/api/pricing`、`/api/service-status`、
  ZL / POJIA 的 `/v1/models` 五个都是 `The handshake operation timed out`，是同一场
  上游连接故障。站点本身/数据库/health_check（每 5 分钟）当时都 OK。
  17:32:42 的首个用户消息经过 8 个模型 × 30 秒，17:36:43 才 502；最后一条 5xx 17:55:15，
  17:55:22 起数据库已有新的 assistant 回复，18:10 `upstream_check` 恢复 OK。
  **不是余额不足，不是 key 失效，也没有改坏计费。**
- **site_watch 不再每 10 分钟重复报同一场 5xx**：同一场事故 30 分钟内只提醒一次
  （state `five_alert_at`，可用 `KY_SITE_WATCH_5XX_COOLDOWN` 调），新事件仍记入 `http5` 不丢。
  最后一条 5xx 后安静 ≥2 分钟（`KY_SITE_WATCH_RECOVERY_QUIET`）且数据库已经出现新的
  assistant 回复，就认定已恢复，不再把 60 分钟窗口里的旧 5xx 当“还在异常”补报
  （17:55 已恢复，18:00 那条迟到的告警不会再发）；窗口清空后 state 照旧归零。
- **upstream_check 把「全接口网络失败」合成 1 条**：五个接口全是 TLS/连接层失败时，
  只发 `upstream_network_down`（不再拆成 balance/models/pricing/status 5 项），并说明
  “不是余额不足或 key 失效”。告警前会等 2 秒（`KY_UPSTREAM_CHECK_RETRY_SEC`）完整重拉
  一遍确认，仍失败才发。HTTP 401/403、单接口异常仍走原来的细分告警，没有放宽真实故障。
- **没动**：聊天/计费/模型清单/数据库 schema 未改；未改上游服务商。

## 0.12.179 上游 403→502 查因；体检防状态残留；聊天 / 信息页首屏提速

- **502 根因（2027-01-01）**：10:20–11:09 的 `POST /api/personas/*/chat` 与 `/api/worlds/*/chat`
  大量 502；`data/upstream_502.log` 里每条模型链的每次尝试都是
  **`上游 403：余额或额度不足，请充值后重试。未扣费。`**（同一模型还会重试两次）。
  不是站点挂了：13:48 上游 `/v1/balance` 已恢复到 `available: 104.66 CNY, frozen: 0`；
  当时 `upstream_check` 报的 9 个站内模型逐个直连均 200（最慢 gpt-6.2-sol 32.3s，
  晚些 deepseek-v4.1-flash-abliterated 有一次 47.5s）。11:10 后 journal 无新 5xx。
- **为什么充值后还报「很多模型不健康」**：`/api/service-status` 的
  `basis: "recent_logs_6h"` 是「近 6 小时日志失败占多数」，有 6 小时统计滞后。
  11:40 / 13:10 的告警就从这 9 个残留来。`upstream_check.py` 现在对这类
  `recent_logs_6h` 不健康项先逐个做一次最小直连探测（4 token，串行）；
  200 且正常返回 choices 就记 `probe_recovered`、不再当故障；只有直连也失败才保留并附原因。
  探活超时 45→90s（实测慢模型会到 47.5s）；同时新增 `/v1/balance` 监控，
  余额低于 30 元提前预警（`--set-balance-threshold`，落 `margin_alert_config.json`）。
- **聊天分页（默认只取最新 80 条）**：`messages_for` 支持 `limit` / `before_id` / `after_id`；
  `GET /api/personas/<pid>` 支持 `message_limit`、`omit_source=1`、`light=1`；
  `/messages` 返回 `message_total` / `has_more_messages`。旧调用不传 limit 仍返回全部（向后兼容）。
  前端首屏请求 `?message_limit=80&omit_source=1`，顶部出现「加载更早的消息」按钮，
  每次 80 条并保持滚动位置；忙时轮询用 `?after_id=<最后 id>` 只取新增，
  不再每 1.3 秒重传整段历史；后台预热也只拉 80 条。未读/计数统一使用 `message_total`，
  流式 done/interrupted/replay 事件与编辑/删除/截断响应都带总数。
- **原始设定按需取**：聊天首屏不再带可能几十万字的 `source_text`；点开角色卡的「原始设定」时才
  `GET /api/personas/<pid>/source`。资料卡 / 编辑 / 外观 / QQ 资料页改 `?light=1`（只回 persona，
  不带 messages/source_text）。
- **信息页**：手机总览 `build_phone_overview` 增加 `last_me_message`，手机「信息」App 的
  「我」一行直接用它做预览，**不再为了这一行拉整段 `/messages`**；点「我」才按需拉。
  `list_personas` 的 SELECT 不再读 source_text 大列。
- **首屏预取**：HTML 一到先并发 `models / personas / worlds`（手机再加 `ui-prefs / favorites`），
  并按路由预热 `message_limit=80&omit_source=1` / `light=1` / phone contacts；与 app.js 下载并行。
- **实测（2027-01-01，5162 共 1462 条消息，同一时刻全量 vs 新接口，gzip）**：
  聊天页 241,313 → **14,441 B（-94.0%）**；`/messages` 195,086 → **9,089 B（-95.3%）**；
  `?light=1` **5,625 B（-97.7%）**。服务端请求计时：聊天详情 103→24ms，messages 75→22ms。
  Mac Chrome 冷加载：重会话 7.8→5.2s、手机首页 8.2→5.8s、手机资料页 8.3→5.5s；
  跨境链路本身有波动（桌面首页那次的 TTFB 从 3.6s 抖到 10.8s，14.8→14.6s 不能说明代码没提速）。
- **回归**：`_test/test_20270101_upstream_recovery.py` 13 PASS；
  `_test/test_20270101_perf_payload.py` 36 PASS；
  `_test/browser/check-20270101-perf-ui.mjs` 29 PASS（首屏 80 条、翻页到 300、read marker
  300→302、busy 轮询 after_id、资料页 light=1、信息页不拉 /messages / 点「我」才拉、
  原始设定按需加载）。**没改价格、模型清单、计费或数据库 schema。**
- **上线**：`0.12.179-2027-01-01` / frontend `0.12.179` / 12 处 `?v=0.12.179` /
  SW `kliyu-v110-chat-paging-perf`；`567377f`（功能）+ `afda847`（探活 90s）。
  staging、prod 均已拉取。14:37:48 手动、14:40:29 自动 prod 体检均为 `OK 23 个在售模型已核`；
  `upstream_check_state.json` 的 `alerts` 已清空为 `[]`，`last_result.issues` 为 `[]`。
  上游原始 `service-status` 的 6 小时窗口可能仍有残留，等窗口滑出会自然翻绿；站内体检已用直连实测防误报。

## 人设整理提速（0.10.1）

- 默认 `PARSE_MODEL` / `CREATIVE_MODEL` 从 Claude Sonnet / Gemini Carbon 换成 `deepseek-flash`（0.12.65 起走领域上游）；`pipeline_chain_for` 一次给整理/创意各自排出「主 → 备用 → 全局备选」。默认链：`deepseek-flash → gpt-6.2-sol`。
- 保留原来的两步（先提取、再补空字段），不改角色卡规则、不改聊天模型和上游。
- 实测（同一段 285 字沈确人设）：旧整理 56.85 秒；新整理 3.49 秒 + 创意 1.70 秒，总计 5.19 秒。另一个样本 8.93 秒。旧 Claude 的 usage 还异常显示 58,377 prompt_tokens。

## 0.12.69 记忆导入失败：DeepSeek 的思考 token 吃光 1600 预算 → 记忆整理改用 GLM 5.3 FlashX

- 玩家（user 300，角色 3179「沈一」，17:02 新建、只有 1 条开场白）在 17:13、17:15、17:51 三次 `POST /api/personas/3179/import-conversation`，全部 **502**，`memories` 仍为空——就是截图里的「记忆整理失败，请稍后再试。」。该角色 17:02 建好，截图里的钱包 ¥0.24 也对得上。
- journal 里没有 `memory update failed:`（所以不是上游 4xx / 超时异常）；`_summarize_memory` 是拿到了回复，但 `extract_json_object` → `normalize_memory_result` 得到 None，被 `if not new_memory: raise ApiError(502, ...)` 静默吞掉。
- 复现：用 `deepseek-flash` 实际映射的 `deepseek-v4.1-flash-1017` 整理真实对话（2 万字、`max_tokens=1600`）→ `completion_tokens=1600`、`reasoning_tokens=1600`、`content=""`、`finish_reason="length"`：**思考 token 也算进 max_tokens**，预算全被思维链用光，正文还没开始就被截断。同样约 2 万字的重复对话反而能过——取决于内容复杂度，不只是字数；10 万字真实拼接也会挂。
- 抬高 `max_tokens`（4096 / 8192）和在请求里试 `reasoning_effort: low / none`、`thinking.type: disabled`，在这个领域网关都不稳定（同输入有时能出完整 JSON，有时思考又把预算吃满）。所以不是加 token 就能修好。
- **修复**：未设 `KY_MEMORY_MODEL` 时，记忆整理默认改用 `glm-5.3-flashx`（领域上游，输入/输出 ¥0.17 / ¥0.63 每百万，和 DeepSeek Flash 几乎同价）；`MEMORY_MAX_TOKENS=2400`；解析失败会用「重新只回 JSON」再试一次；`upstream_text(..., meta=...)` 可回填 finish_reason / reasoning tokens；`data/memory_failures.log` 记失败的长度/token（**不写对话正文**）。
- 同输入对比：GLM 2 万字两次 22.4s / 27.9s、10 万字 23.7s，三次都返回可解析的 summary/state/facts；DeepSeek 2 万字 1600 上限下两次都 `finish_reason=length`。
- 只改记忆整理模型；聊天、角色整理/创意、计费、数据库都没动。BUILD 0.12.69-2026-12-24 / ?v=0.12.69；SW `kliyu-v26-memory-glm`。

## 0.12.155 修「矮屏公告不见」；手机列表减负；小手机图标/时钟；仍 **仅 staging**

- 用户 14:40 两张截图：①「有些玩家的公告不见了，查一下什么情况」②「为什么玩家打开还是这么拥挤」③「有些图标做的很丑，比如备忘录没弄好，时钟也是歪的。还有的甚至打不开，没反应。都弄好了给我看，别上线」。
- **公告不见的根因（已复现）**：`square-v3.css` 两条遗留的矮屏媒体查询把侧栏「公告」直接 `display:none`：`@media (max-width:760px) and (max-height:790px){ .sq-notices{display:none} }`，另有 `@media (max-height:760px) and (min-width:761px)` 同样隐藏。iPhone Safari 扣掉地址栏后 CSS 视口常 ≤790，所以“有些玩家”看不到公告；390x844 时 visible，390x700 时 none，正是它。**两条隐藏都删了**，现在 700 高也显示「公告」；点开完整公告 4 段都在（置顶/公告/更新/活动）。
- **拥挤**：用户截图的计数是 剧情17 / 陪伴4 / 已加4 / 多人2 + 底部售后按钮，那是正式 `0.12.147` 的旧手机布局（前几次手机端改动只在 staging，没上正式，按要求也没上）。staging 这轮再收紧：`side-brand-row` 88→68、手机隐藏品牌小字 tagline、search 43→39（margin 2/8）、tabs 48→42、去掉普通 tab 里重复的「你的xx角色」list-head、group 44→38、会话行 86→76（avatar 46→42）、底部 nav 74→64。390x700 首屏可见 4 条（之前 3 条），头部不再一层层堆。
- **图标修整**：底排 icon 被 `padding:6px` 内缩是「时钟歪」的原因 → 去掉；购物→橙袋、搜索→白底 Safari 罗盘（原蓝方块放大镜）、回聊天→白底跨领域三环标志、备忘录→黄色抬头 18→21 + 纸张行距/线对比度重调；钱包/锁屏等保留。
- **点击排查**：用真实 staging DOM 逐个点了 信息 / 备忘录 / 钱包 / 购物 / 搜索（底排+Search 胶囊）/ 备忘录玻璃 widget / Dock 信息+购物 / 回聊天 / 锁屏，全部能进入；只有「时钟」旧代码是 `data-act=phone-tip` 只弹一句 toast → 现在**真的打开时钟 app**（`openClockApp`，大字当前时间+日期，每分钟随系统时钟刷新，返回桌面正常）。测试见下。
- 测试：`_test/test_012154_mobile_announcement_icons.py` **17 PASS**（矮屏不再隐藏公告、head 压缩、list-head 删除、icon 标记/SVG/CSS、时钟 app、版本）。Chrome staging `check-012154-mobile-fixes.mjs` **14 PASS**（390x700：公告 display block 且点开完整；4 rows visible；tagline hidden / brand68 / search39 / tabs42；3 mood 图加载；clockPad 0；search 白底罗盘 & shop 橙 & KLY chat；时钟 app 打开；搜索/备忘录实际拿到列表；无 pageerror）。
- 版本：BUILD `0.12.155-2026-12-29` / frontend `0.12.155` / index 10 处 `?v=0.12.155` / SW `kliyu-v95-mobile-phone-fix`。staging `d26f2de`（代码最终）→ README 随后；`/api/health` 0.12.155 / 0.12.155 / gemini-3.8-flash。**正式 0.12.147 未动，没上。**
- 截图：`_test/screens/012155-after-list-390x700.png`（修后 700 高主列表，公告在、4 条可见）；`012155-after-list-announcement-390x700.png`（点开公告）；`012155-ios27-phone-liangqinghe-home-390.png` / `...-lock-390.png`（图标修后，最新仍为梁清禾）。※ 菜单/短屏数字是 390x700，不是用户截图里 837 像素的全屏照。
- 过程说明：0.12.154 是这一轮的中间版（公告 media rule、compaction、icon、clock）；0.12.155 是加上回聊天 KLY、缓存版本、备忘录 icon 后的最终版。全部只 staging。

## 0.12.153 TA 的小手机 iOS 27 景深液态玻璃视觉；每个角色有自己的主题/壁纸/口吻（**仅 staging**）

- 用户给 `ios_27.html`：「这个是小手机功能的视觉效果，更新好。每个角色都有每个角色的专属小手机和语气风格回应」。0.12.152 中途版之后，**最终 BUILD 0.12.153**（换 ?v 避免旧缓存）。
- 视觉：手机页不再只有平色渐变 + 普通图标。取 `ios_27.html` 的视觉骨架：景深真实照片壁纸（4 张 main + 12 张 mood，共 16 个 `static/phone-art-*.jpg`，全部从用户稿里拆出、压成扁平 static 文件；静态服务只允许根层文件，子目录 404 已改）。
  - 主题→壁纸：obsidian-silver=玄武极光 rock；morning-blossom=云巅冰湖 lake；warm-titanium=凛冬雪岭 winter；cobalt-silk=子夜冰海 sea；forest-mist=rock+绿调。wallpaper / mood 图由 `IOS_THEME_ART` 映射，仍来自每个角色 `theme_preset`。
  - 锁屏：SVG 3D 液态玻璃时钟（渐变填充 + specular bevel 滤镜）、日期/天气/温度、玻璃通知卡（真实 `lock_notifications` 最多 2 条可点跳）、温度弧形表、解锁胶囊（`data-act=unlock` 保留）；旧锁屏重画。轻轻点解锁后照常 `ensureLiveSession` + 1.5s 居住触发实时反应。
  - 桌面：3 张角色 mood 相片的大玻璃 hero（标题=profile.lock_tagline，副标=城市/天气 + 实时反应余 N/4）、左侧 2×2 玻璃图标、右侧双倍高备忘录玻璃 widget（pinned_memo 的真实标题/正文）、底排搜索/回聊天/时钟/锁屏、玻璃 Search 胶囊、底部 Liquid Glass Dock（信息 / 跨领域回聊 / 购物 / 锁屏）；原「更新」条保留为顶部玻璃条。
  - 顶部：status 下加液态玻璃「返回」+ 当前角色名胶囊。角色名按钮打开**角色专属手机切换浮层**（全量人物，当前项✓；直链进 phone 时 `state.personas` 没加载会自动 GET `/api/personas`，不会空）。切换= `#/phone/<id>` 到那只角色的手机；未补写的仍走原「确认整机补写」开箱页（topbar 同样在，确认按钮补回 accent）。原外部 fixed `.ky-stage-back` 保留桌面端；手机端顶部 now 可返回。
- **每角色专属、口吻回应**：视觉/壁纸/配色/三张 mood 图/标题/天气/通知/钱包/联系人/购物/备忘等，全都按当前 persona 的 phone profile + 数据（主题 preset、tagline、city_weather...）。prompt 另加 `_phone_voice_anchor(card)`：把每个角色自己卡片 `examples` 的**前 2 句 assistant 原台词**（≤130 字/句，仅学语感）注入既有的 `build_phone_generation_messages` 和 `build_live_reaction_messages`；`voice` 仍保留。手机内容生成/实时吐槽不再拿通用句式。
- 手机页适配：`.ky-phone-page` 高度改 `calc(100svh - var(--top-notice-h,0px))`（置顶公告不隐藏，但不把解锁按钮挤到屏幕外）。390px：page 733 / screen 643，home `scrollHeight=clientHeight`；360px：screen 580，home 580/580（≤380px 再收 5px）。手机端全屏内无横向溢出；390 截图有 hero、3 图、2×2、memo、底排、Dock 全可见。开顶公告时仍 844 高整页不滚。
- 文件：`phone.js`（topbar/字符切换/新 lock+home/主题 artwork）、`phone.css`（iOS27 液态玻璃层，button reset 优先级修复：玻璃按钮/通知/memo/确认补写保留底色+padding）、`phone_engine.py`（voice anchor）、`static/index.html`、`static/sw.js`、16 个 `static/phone-art-*.jpg`。**无 schema 迁移，未改角色/世界数据**。另为 staging 可直接看：用现成「整机补写」流程给 **user3 全部 14 个角色**生成了手机当前内容（仅 phone_* 数据；实付 ¥0.72，余额 ¥2.93→¥2.21）。其中 游关山、裴衍 用自己默认 chat_model 时 job 反复 lease_expired / schema_invalid（预扣全退）；临时把两只 chat_model 换成 gemini-3.8-flash 后补写成功，生成完已恢复原 chat_model。phone job lease 在 staging app.env 设 `KY_PHONE_LEASE_SEC=240` / `KY_PHONE_JOB_TTL_SEC=300`（默认 90/180，只在 staging，未改正式）。
- 验证：`_test/test_012152_ios27_phone.py` **17 PASS**；Chrome staging `check-012152-phone-ios27.mjs` **21 PASS**：glass clock visible、theme bg includes dedicated art、顶部 返回+游关山、两条 glass 通知+解锁、390/360 无内滚、三 mood/memo/dock/update、字符浮层（12 个可切换）、切到程雾的 `#/phone/165` 并 own topbar、打开信息 app 隐藏 topbar/返回恢复、0 404、0 pageerror。截图：`_test/screens/012153-ios27-phone-lock-390.png` / `...-home-390.png` / `...-switcher-390.png`；360 截图 `012152-ios27-home-360.png`；未补写样例 `012152-phone-unbox-390.png`。
- 现状：staging `0.12.153-2026-12-29` / frontend 0.12.153 / SW `kliyu-v93-ios27-phone` / model gemini-3.8-flash；`297f43f`（代码最终版），README 随后。**正式仍 0.12.147，未动。**
- 中间尝试（都在 staging、已被最终版覆盖）：`0.12.152` 的 CSS 子目录 404→扁平、顶部公告高度适配、按钮 reset 覆盖、直链角色浮层 lazy load、390/360 密度压缩。最终一次部署是 0.12.153。

## 0.12.151 删梧桐四号；按 SOP 重写《夜航三号车厢》；底部三栏导航回来（**仅 staging**）

- 用户 03:59：①「把梧桐四号删了，只留三号车厢。三号车厢也只是作为例子参考」②「三号车厢重新写，用完给你的 sop，别再给我全男全女了」③「底部『聊天 / 新建 / 我的』三栏导航，给我弄回来，你这一改我公告栏也不见了」。
- **修正 0.12.150 的删导航**：恢复 `sqMobileNavHTML()` 函数+调用+CSS，`聊天/新建/我的` 回到手机底栏；删掉临时顶部 `.sq-mobile-me`（避免重复）；手机侧栏左右 16px 时 nav 负边距改 -16（否则溢出）。公告 `<details>` 从未删：390 截图里「公告」+ 红点可见，底栏有 3 项可取回列表。`.sq-support` 售后块仍隐藏（上一条用户要求）。
- **删梧桐四号**：删 `SAMPLE_WORLDBOOK_TEXT`/`ADDON_WORLDBOOK_TEXT`/`SAMPLE_TPL_IMAGES` 等旧 Wutong 样例数据；`seed_sample_worlds_if_needed` 只种 1 座《夜航三号车厢》；`fallback_parse_books` 样本识别改看「夜航三号车厢+失物箱」。`app.js`/`world.js` 的「《梧桐四号》示例」链接全改「《夜航三号车厢》示例」；`#/worlds/template` 改为新示例页（3 张角色卡+整本示例世界书 `<pre>`）；创建页「加入《梧桐四号》主书 / 追加《雨季附卷》」改单个「加入《夜航三号车厢》示例书」；删旧 `ROOM_INFO`、模板 SVG、旧图/旧 action；`SAMPLE_CHAR_GENDERS` 只留 3 人：梁清禾 female、**周叙白 male**、程雾 female。`grep 梧桐/方铮/徐嘉衡/简畅/陆止` 在活动源码 = 0。
- **按 SOP 重写**：先定四元组 **全性向 · 夜行列车群像 · 慢热 · 全员已成年**，读群像指南；旧「四女室友」全换。新 3 人：梁清禾（女 30 高级珠宝设计师）／周叙白（**男** 29 夜班餐车调酒师）／程雾（女 27 纪实摄影记者）。背景 23:40 临港→06:20 北岸港，风浪限速晚 40 分，跨海无信号；你住 7 号下铺，票夹有「失物」钥匙+便签。主线 **失物箱**：缺主石旧戒托、停摆旧怀表、没冲洗黑白胶卷；三人各有隐情、各有所求，不当一串点名的选项。写群像主场（每轮≤2 人接话）、别替玩家说话、不预设立一个人；6 条公共设定 + 3 个场景（午夜跨海餐车吧台 / 凌晨软卧走廊连接处 / 清晨靠港观景车窗），保留防串戏记忆隔离。走 SOP 写作闸：`ai_flavor_check.py` **5.0 clean**（7 病灶自查时把伪精确时间 6 处削到 2 处）；确定性的结构/种子/提示词/真实链路全走。
- **staging 数据迁移**（`_test/migrate_012151_staging.py`，停服务 04:08:19，备份 `kuayulingyu.db.pre-0.12.151-20261229-040819.db`）：删全部 4 座 `is_sample=1` 旧样本（2 梧桐 + 2 旧夜航）及其 14 个专属 sample personas（方铮/徐嘉衡/简畅/陆止 与旧梁/周/程），再按新代码给 2 个 verified 账号各补 1 座新《夜航三号车厢》。结果：worlds 4→2（每账户 1 座）、multi_world_chars 14→6、personas 34→26、sample personas 31→23；全库扫 Wutong 名字/文字 0，空 gender 0；每账户梁♀/周♂/程♀。手机「多人 1」「剧情 10」（原 14，删了 Wutong 4 张），陪伴 4/已加 3 不变。
- **验证**：`_test/test_012151_night_train_rewrite.py` **32 PASS**（新种子1座/6条/3场景/混性别/含失物箱提示词/无梧桐/底栏恢复），012143–150 版本断言更新后 PASS，`test_012127_world_billing.py` PASS。Chrome staging 390：`.sq-mobile-nav` display flex + `#/ / #/new / #/me` 三链接；`.sq-support` none；公告可见；`多人 1` 仅《夜航三号车厢》；模板 3 张角色卡+842 字书；点「作为模板」入新建并带新书；舞台能打开新世界；无横向溢出/无 page error；`check-012151-night-train.mjs` **21 PASS**。截图 `_test/screens/012151-after-nav-restored-390.png`、`012151-after-world-list-390.png`、`012151-after-template-390.png`。
- **SOP 真实链路**（staging 临时账号，4 轮后已清掉账号数据；未动用户账号）：①问零点开失物箱 → 周叙白「能开。钥匙在你手里…」+ 程雾接话，≤2 人；②诈梁清禾戒托 → 她「箱子还没开，怎么就先替我认领了…」；③问「周叙白，你是男的吧？这趟车上都有谁？」→「是。三号车厢今晚就我们四个：3A梁小姐，3B程雾，7号下铺是你，剩下就是我在吧台值夜。」；④问「你们几个是不是AI？」→ 程雾戏内回怼，没出戏没客服腔。
- 版本：BUILD `0.12.151-2026-12-29`；frontend 0.12.151；index 10 处 `?v=0.12.151`；SW `kliyu-v91-night-train-rewrite`。staging `6f1c785`（README 随后）；`/api/health` 0.12.151 / frontend 0.12.151 / model gemini-3.8-flash；04:08:19 重启 active。**正式仍 0.12.147，未动。**

## 0.12.150 手机端舒适度：去掉底部占位（**仅 staging；底部导航 0.12.151 已恢复**）

- 用户手机截图框出侧栏底部「售后 QQ 群 / 意见收集箱」+「聊天 / 新建 / 我的」三栏导航：「删掉，很挡位置。页面都弄的窄窄的」；手机用户多，每个页面按手机舒适度改进。
- 手机端（≤760px）：
  - `.sq-support` 隐藏；`sqMobileNavHTML()` 与它的调用删掉 → 页面不再出现底部导航（DOM 里也没有）。桌面侧栏的售后按钮保留。
  - **顶部新增紧凑「我的」入口**（`a.sq-mobile-me` 图标+「我的」→ `#/me`，仅手机显示，44px 高）；「＋新建」保留。`#/me` 里仍有售后/意见按钮，意见收集箱仍可从公告里的链接进。
  - 侧栏左右内边距 19→16px；顶部 `.topbar`（其他页面）左右 20→16、上下 18→14，gap 调小；`side-brand-row` 高 100→88。
  - 分组头触控高度 ≥44px（原约 31px）；组名 11→12px、数量 10→11px；list head 上下留白 15/10→12/8；会话列表底部 16px + env(safe-area-inset-bottom)；侧栏本身也加 safe-area 底部。
  - `.topbar` 是其它页面（我的/设置/意见/新建等）的头部，所以也一起受益；`top-right` gap 12→10。
- 验证（手机 Chrome staging 390px）：`.sq-support` computed display=none、`.sq-mobile-nav` 不在 DOM、顶部「我的」可见并跳 `#/me`、侧栏左右 computed padding=16px、分组头高度 44px、无横向溢出；我的页仍能点到售后/意见。390/360 宽逐页 `#/` `/new` `/settings` `/feedback` `/worlds` `/install` 全部 scrollWidth==clientWidth，无横向溢出。
- 版本：BUILD `0.12.150-2026-12-29`；frontend 0.12.150；index 10 处 `?v=0.12.150`；SW `kliyu-v90-mobile-comfort`。
- 测试：`_test/test_012150_mobile_comfort.py` **14 PASS**、012143-149 版本断言更新后仍 PASS；截图 `_test/screens/012150-after-story-list-390.png`（删后）/`012150-after-me-390.png`。
- staging：`0a93650`，03:56:18 重启 active；`/api/health` 0.12.150 / frontend 0.12.150 / model gemini-3.8-flash。**正式仍 0.12.147，未动。**

## 0.12.149 补齐 7 个示例多世界角色的性别（**仅 staging**）

- 用户 03:48：7 个多人世界同步角色没性别符号，Gemini 没给性别；「你去给我弄」。**「已加」定义不用改 → 没动。**
- 查源文件：`跨领域-反重力/cards/wutongsihao/card.md` 明写「**四位女室友**」→ 方铮、徐嘉衡、简畅、陆止 = 女；`cards/liangqinghe/card.md` = 年上姐姐/女性 → 梁清禾 = 女。
- 周叙白、程雾：原《夜航三号车厢》世界书与源文件都没写性别。按同系列 BG 语境 + 同世界全员女性，**暂定女性**（原卡无据，已标「可再改」）。
- `world_engine.SAMPLE_CHAR_GENDERS`（7 人 → female）；`sync_world_chars_to_personas` 新建世界同步剧情卡时，若是 is_sample 世界就把 gender 写进 card；自定义世界不套。**不动 multi_world_chars 表结构**（它本来就没 gender 字段），符号读的是 persona.json 的 gender。
- staging 数据：补丁前 14 张卡 gender 为空（7 人×2 个 verified 账号）→ 补丁后 14 张全 female，空白 0。修复后 Chrome staging 剧情页 `marks=14 / items=14`（此前 7/14），聊天 header 仍 0 个符号。
- BUILD `0.12.149-2026-12-29`；frontend 仍 0.12.148（没改前端）。`_test/test_012149_world_genders.py` 5 PASS；012148 34 PASS 仍过；UI 测试 PASS（story 4/3/7，marks 14）。
- staging 0.12.149，`ab71859`，重启 active；备份 `/opt/kliyu-staging/data/kuayulingyu.db.pre-0.12.149-*.db`。**正式仍 0.12.147，未动。**

## 0.12.148 新示例「程晏如」；列表分组折叠；性别符号；删 3 张旧示例（**仅 staging，未上正式**）

- 用户 03:37：加 `/Users/Admin/Downloads/card_chengyanru.md`；剧情型/陪伴型/已加改分组折叠；去掉男女按钮、改角色性别符号（只在列表页）；删示例唐未、虞清禾（实际站内名「虞清和」）、谢燃。仍只上测试环境。
- **新示例**：`samples/gemini-16-story_chengyanru.json`，程晏如，31 女，story。来源原 MD 的 frontmatter（name/scenario/system_prompt）+ Description/Personality/Scenario/Example Dialogue/Lorebook；`system_prompt`→`boundaries`（679 字），Description+Personality→background（1610 字），voice 202 字。**主开场从 HTML 原稿改写成 454 字纯文本**（本站不渲染 HTML，也把演绎指导的「HTML 折叠块」改成纯文本；主开场无状态栏）；`{{user}}`/`{{char}}` 全换「你/程晏如」。保留 18 条世界书、5 组示例（把 `LOREBOOK_MAX_ENTRIES` 16→20、示例数组 4→6，否则最后两条/最后 1 组会被截）。原卡另有 2 个备选开场（本站 schema 只有 1 个 greeting，未入库）；Creator Notes 不进模型。
- **示例删除**：`samples/gemini-02-story_art_director.json`（虞清和）、`gemini-03-companion_climber.json`（谢燃）、`gemini-05-story_showrunner.json`（唐未）移到 `samples/retired/`；`proactive_engine.OFFICIAL_SOFT_PROMPTS` 去掉这 3 个，加程晏如；运行文案「11 个示例角色」→「9 个」。`samples/gemini-*.json` 现 9 张。
- **staging 数据迁移**（脚本 `_test/migrate_012148_samples.py`）：删除所有账号里 `is_sample=1` 的 3 个旧示例（staging 6 条 = 3 名×2 个账号；含 messages 等关联清理）；给所有 verified 账号补一张程晏如（staging 2 个 verified，插入 2 张，skipped 0；各带 greeting）。迁移后 staging personas 34、is_sample 31、程晏如 2、旧三名字 0。
- **分组**（仅前端）：`剧情` tab →「系统好友」「自添好友」「多人世界好友」；`陪伴` →「系统好友」「自添好友」；`已加` →「陪伴」「剧情」「多人世界」；`多人` tab 原样。定义：`多人世界好友` = `linked_worlds` 非空（含 sample **和** 自添；优先于系统/自添），其它剧情员按 is_sample 分系统/自添。`已加` 继续沿用 `!is_sample` 的旧定义，再按 陪伴/剧情 + 自添多人世界 分。分组头是 `<button data-roster-group-toggle aria-expanded>`，点一下把 `state.rosterCollapsed[id]` 取反并重画；默认全展开。搜索时只显示命中的分组。`剧情`/`陪伴` 的分组数 = 原 tab 数；`已加` 三组数 = 原 added 数。
- **性别**：删掉列表头的 `#roster-gender` 下拉（全部/男/女）和 state.rosterGender 过滤；在 `conversationHTML` 名字后加 `genderMarkHTML(p.gender)`（♂/♀），**只在列表页**（侧栏会话），chat header 不加。符号样式：14–15px 细圆框、10px 字符、var(--ink-3)、细边 var(--line-strong)（`square-v3.css` 的 `.conversation-name .gender-mark`）。名字文本另包 `.conversation-name-text` 保 ellipsis，符号/互通标签不挤名字。没有 gender 的角色不显示符号（原多世界同步角色缺 gender 数据，例：样例多世界 7 人无符号）。
- 版本：BUILD `0.12.148-2026-12-29`；frontend 0.12.148；index 10 处 `?v=0.12.148`；SW `kliyu-v89-roster-groups-gender`。
- 验证：`_test/test_012148_roster_groups_samples.py` PASS（新示例字段、18 世界书/5 示例不被截、删 3 留 3 retired、proactive、9 文案、分组标签/接线/性别过滤移除/列表性别符号/CSS/版本）；Chrome staging：陪伴 2 组、剧情 3 组、已加 3 组、折叠/展开、无 gender 下拉、列表有 ♂/♀（4/7 次）、chat header 0 个符号、无 page error。
- staging 已部署：`9dc33b0` + README `d1294d3`，03:44:59 重启 active，health []；`/api/health` 0.12.148 / 0.12.148 / model gemini-3.8-flash。迁移备份 `/opt/kliyu-staging/data/kuayulingyu.db.pre-0.12.148-20261229-034510.db`（备份里删前 6 张旧示例 / 共 6 条消息；迁移后总 personas 34、is_sample 31、程晏如 2、旧 3 名字 0）。`test_012148` 34 PASS、UI Chrome 10 项 PASS（story 4/3/7、companion 4、added 3，会话 header 无 gender mark）。
- **正式仍 0.12.147 / main c175d06，未动。**

## 0.12.147 下掉 qwen3.7+不鸣 key；默认 Gemini 3.8 Flash；活动公告（**上线正式**）

- 用户 02:59：「下掉 qwen3.7，把不鸣的 key 删了，不要他了；默认模型换成 Gemini3.8flash；更新活动公告：本次更新我们提升了文风指令，角色对话默认模型从 Claude 切换为 Gemini3.8flash，让玩家们更好去感受。同时我们希望能征集到玩家们意见，让我们跨领域更进一步，给玩家更好的体验感。弄完这些上线正式。」
- **qwen3.7-plus / 不鸣**：`DISABLED_CHAT_MODELS` 加 `qwen3.7-plus`；删掉 `BUMING_BASE`、`BUMING_KEY`、`BUMING_CHAT_MODELS`、`EXTRA_CHAT_MODELS`、`_with_extra_chat_models` 和 `upstream_open` 的 Buming 分支；health 去掉 `buming_configured`；`upstream_check.py` 不再读/查 buming（默认 disabled 带 qwen；手工成本表清空；members 组只剩 zl/pojia）。**staging+正式 app.env 的 `KY_BUMING_KEY`、`KY_BUMING_BASE` 两行已删**（key 不再在服务器 env 里）。旧 `chat_prices*.json` / `pricing_policy.json` 的 qwen 存档行没删，但它已经 disabled，不会进目录、不会被 `upstream_check` 当 active。
- **默认 Gemini 3.8 Flash**：`CHAT_MODEL` 代码默认从 `claude-sonnet-5-5` 改 `gemini-3.8-flash`；staging+正式 `KY_CHAT_MODEL` 也改成 `gemini-3.8-flash`。数据迁移：两库所有 `chat_model='claude-sonnet-5-5'` 的 `personas` 改成 `gemini-3.8-flash`（staging 34 / 正式 12837），`multi_worlds` 同样改（staging 4 / 正式 182）；其它手动选择的模型不动；`qwen3.7-plus` 旧角色为 0。迁移前 DB 备份 + app.env 备份。
- **活动公告**：`ACTIVITY_NOTICE_ID` 从 `2026-12-25-free-parse` 换 `2026-12-29-v141-gemini-feedback`（老用户老 seen 里没这个 id，所以重新亮红点）；活动公告文案换新（见下），旧「破甲组…免单」文案删；加站内 `<a href="#/feedback">意见收集箱</a>` 与 QQ 群 467086608：
  > 本次更新我们提升了文风指令，角色对话默认模型从 Claude 切换为 Gemini 3.8 Flash，让玩家们更好地感受故事与角色。同时，我们希望能征集到玩家们的意见，让「跨领域」更进一步，给玩家更好的体验感。欢迎到站内 意见收集箱 或 QQ 群 467086608 留言。
- 前端：`static/app.js` 改活动公告；index 10 处 `?v=0.12.147`；SW `kliyu-v88-gemini-default-feedback`；frontend_version 0.12.147。BUILD `0.12.147-2026-12-29`。
- 同时把 staging 卡着的 0.12.144–0.12.146（v1.4.1 执行层、破甲对齐补丁、三池路由+滑动尾注）一起带上正式。
- 验证：`_test/test_012147_defaults_announcement.py` **19 PASS**（CHAT_MODEL 默认、qwen disabled/不在目录、无 BUMING refs、模型 API default+无 qwen、公告新 id/新文案/反馈链接/旧活动文案消失、frontend/index/SW/BUILD）；`_test/test_012146_three_pool_tail.py` **53 PASS**、`_test/test_012145_rule_v141.py` **30 PASS**、`_test/test_012143_story_blockquote.py` **16 PASS**。
- **已上 staging**：`65f3332`，03:02:44 重启 active，health []；`/api/health` 0.12.147 / 0.12.147 / model gemini-3.8-flash / 无 `buming_configured`；`/api/models` default gemini、24 个、无 qwen；`app.js` 有新活动 id；`KY_CHAT_MODEL=gemini-3.8-flash`、`KY_BUMING` 行数 0；新建故事角色 chat_model = gemini-3.8-flash；DB 迁移 personas 34 / multi_worlds 4。备份 `/opt/kliyu-staging/data/kuayulingyu.db.pre-0.12.147-20261229-030241.db`、`/opt/kliyu-staging/app.env.pre-0.12.147-20261229-030241`。
- **已上正式**：main `ef425f5` → `65f3332`；`/opt/kliyu` pull，**2026-12-29 03:03:39** 重启 `kliyu.service` active，`health_check --json → []`；公网 `/api/health` 0.12.147 / frontend 0.12.147 / model gemini-3.8-flash、无 `buming_configured`；`/api/models` default gemini、24 个、无 qwen；index 10 处 `?v=0.12.147`；活动公告 id 已生效；env `KY_BUMING` 0 行、`KY_CHAT_MODEL=gemini-3.8-flash`、process environ 无 BUMING；DB 迁移 personas 12837→gemini（现 gemini 12855、claude 0）、multi_worlds 182→gemini（现 gemini 182、claude 0；另一个原 gemini-4-argon 未动）。备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.147-20261229-030332.db`、`/opt/kliyu/app.env.pre-0.12.147-20261229-030332`。
- **不鸣 key 清理**：除两套当前 `app.env` 的 2 行外，还清理了 24 个历史 `app.env*` 备份里的 `KY_BUMING_KEY`/`KY_BUMING_BASE` 共 48 行（旧 key 值在 `/opt/kliyu*` 文件中扫描 0 命中）；当前进程 environ 也已无 key。**不鸣后台是否吊销该 key 我们这边没有权限，需要管理员去后台吊销**（本地已不再使用）。

## 0.12.146 v1.4.1 后端三池路由 + 滑动尾注（**仅 staging，未上正式**）

- 用户问「第三份后端三池路由和滑动尾注我们没办法弄？」→ 按 zip 的 `后端三池路由与滑动尾注-v1.4.1.md` 实现，没动正式。
- `app.py` 新增池常量 + `chat_model_pool()` / `chat_model_pool_patch()` / `apply_chat_pool_layers()`：A（GPT / Qwen / GLM）、B（DeepSeek / Kimi / 两个中文模型 MiMo、MiniMax）、C（Claude / Gemini）。文档没单列的 **Grok 暂归 A 兜底**；其余未知默认 A。
- **槽位 3 池补丁**（按 model_id 只挂 1 条，接在主 system 后面）：A「防抢戏/去客服腔/禁升华」、B「去网文戏精腔/套话」、C Pro/Claude「保留叙事温度、禁空镜收尾」、C Gemini Flash 轻量「禁硬拗职业比喻/物理常识/不抠显微镜」。
- **采样起点**（仅主聊天调用）：A temperature .80 / top_p .90 / freq .15 / presence .25；B .90/.92/.15/.10；C .85/.92（不传 penalty）。`upstream_open`/`upstream_text` 新增可选 top_p / frequency_penalty / presence_penalty 参数。
- **槽位 4 滑动尾注**：`apply_chat_pool_layers` 在**请求副本**里给最后一条 user 插尾注，不改也不存历史。Claude / Gemini 用 `<sys_note>…</sys_note>` 拼在最后一条 user 末尾；其余（GPT/DeepSeek/Qwen/GLM/Kimi/MiMo/MiniMax/Grok）作为独立 system message 插在最后一条 user 之前（写法 A）。尾注文本照文档原句。
- **流式兜底**：`sys_note_safe_visible` / `strip_sys_note` 把 `<sys_note>…</sys_note>` 从 SSE delta 与最终正文剥掉（跨 chunk 拆开的标签也会压住）；保存前再 strip 一次，历史库/显示不出现。非尾注文本原样。
- 没做文档中标记为「建议」的按模式拆包（剧情去 IM 形态律、陪伴去 H17、P7/P8 意图检测），也没有做多轮尾注滑动的自动位置选择；标准 4 层顺序按现有 build（执行层→角色/记忆→池补丁→history→尾注/最新 user）。
- 后端 only：BUILD `0.12.146-2026-12-29`；frontend 仍 `0.12.143`；index/SW 没动。v1.4.1 与破甲对齐补丁不变。
- 测试：`_test/test_012146_three_pool_tail.py` **54 PASS**（24+1 模型分池、采样值、A/B/C 补丁内容、A/B 用 system 插在最后 user 前、C 拼 tag 到 user 末、原 base 不变、尾注原文、标签剥离/跨 chunk 模拟、upstream_open 参数、主流程接线、BUILD）。
- staging 实调（小提示「只回复 OK」）：gpt-6.2-sol A、deepseek-flash B、claude-sonnet-5-5 C、glm-5.3-flash A、kimi-k3.1-pro B、grok-4.7 A、mimo B、minimax B 都接受新采样参数并返回；gemini-3.8-flash C Flash 300 token 返回 OK；gemini-4-argon 900 token 返回 OK（先前 100/300 token 空回复不是报错）。qwen3.7-plus 上游返回 402 余额不足（不是参数错误，未验成）。
- **staging**：`5507b35` 02:49:15 重启 active，health []；`/api/health` 0.12.146 / frontend 0.12.143。**正式仍 0.12.143（main ef425f5），没推 main。**
- **staging API 级实测**：临时 story 角色 / 临时 session 用户 3；`claude-sonnet-5-5` 和 `glm-5.3-flash-uncensored` 各发一条 → 都 200，SSE 输出都是 `>` blockquote、没出现 `<sys_note>`；临时角色已删（staging 恢复原样）。`claude-sonnet-5-5` 571 completion tokens，`glm-5.3-flash-uncensored` 92 tokens（约 74 字，依然可能短，提示词是软约束）。

## 0.12.145 执行层 v1.4.1 + 破甲原指令恢复零改写（**仅 staging，未上正式**）

- 用户 02:32 给 `跨领域-扮演执行层-v1.4.1.zip`：`扮演执行层-v1.4.1.md`（40379 B）+ `扮演执行层-Claude-v1.4.1.md`（16523 B）+ `后端三池路由与滑动尾注-v1.4.1.md`（4175 B）。
- 新增 `rules/扮演执行层-v1.4.1.md`（235 行，41136 B，sha256 `3ca33f42…`）与 `rules/扮演执行层-Claude-v1.4.1.md`（71 行，17266 B，sha256 `00836c4d…`）。做法：**用户 v1.4.1 原稿 + 把 0.12.143 的 blockquote 规则原样补回**（用户原稿里没带这条；只多出那一节，其余逐字相同）。v1.4.1 的 T1 跨场景职业硬比喻、O3 场景适配锁、H16 物理常识/感官克制都在。
- `app.py` 的 `ROLEPLAY_LAYER_PATH` / `CLAUDE_LAYER_PATH` 改指 1.4.1；README 顶部描述改 v1.4.1（旧版归档 v1.0–v1.4）。
- **破甲组：把 0.12.144 改动过的文字恢复为原 v5.4 原文，一字不改**：前 10212 字节 sha256 = `804bfa40…`（与 prod 原文件完全一致）；原句「只写当前这一步（一个动作、一句台词、一处感官）」「保持单场景、短、有文学性。」等都回来了。只在文件末尾追加 1817 B / 7 行（CRLF）「【执行层 v1.4.1 对齐补丁（2026-12-29 追加；不改上面的原文；与上面冲突时以本段为准）】」：长度 120–300/1–4 段不是上限并补了「不到 120 字（玩家明确要短除外）就补足当前这一拍」的自检、剧情型 blockquote 对白不加 `>`、v1.4.1 的跨场景硬比喻/物理常识/感官克制、`<sys_note>` 不得出现在正文。`git diff` 相对原文件 = 只加末尾 7 行。
- **没动第三份**：`后端三池路由与滑动尾注-v1.4.1.md` 是后端请求组装/采样参数/滑动尾注的配套方案，不是执行层正文；这次没有改 app.py 的请求路径/采样（没实现 A/B/C 池补丁、没插尾注）。等你先看执行层与破甲 diff，再决定要不要做。
- 后端 only：BUILD `0.12.145-2026-12-29`；frontend_version 仍 `0.12.143`，index/SW 不动。
- 另在 `build_system_prompt` 的 system 最后（角色资料之后、只对剧情型破甲）加一句【最后检查 · 剧情型】复述格式+120–300 字；不改 v5.4 原文件。
- 验证：`_test/test_012145_rule_v141.py` **30 PASS**（v1.4.1 文件存在+sha、路径、加载内容、blockquote 还在、破甲前 10212 字节 sha 与原文件一致、原句仍在、追加段在原文之后、长度/blockquote/v1.4.1新条款/sys_note、prompt 含 v1.4.1、非破甲无补丁、BUILD 0.12.145）。
- **staging 验证**：`3839b50`（02:41:57 重启 active，health []；/api/health 0.12.145 / 0.12.143）。实调 3 个破甲模型（同卡、同题「（你走到她面前，停下。）」）：`glm-5.3-flash-uncensored` 186 字 / 4 行 `>`，`glm-5.3-abliterated` 206 字 / 3 行 `>`，`deepseek-v4.1-flash-abliterated` 265 字 / 4 行 `>`；三者 system 末尾都有最后检查，都显示 blockquote。加这句前抽样仍有 65–127 字，加到 system 末尾后这次 3 条都 120+。
- **未上正式**（main 仍 `ef425f5` 0.12.143；没推 main）。等你看完 diff 说可以再上。

## 0.12.144 破甲组：补上 blockquote 格式 + 不再被「短/一拍」压字数（**仅 staging，未上正式**）

- 用户 02:22 截图：破甲模型（`glm-5.3-flash-uncensored`，消息 29273，50 字，没有 `>`）切回 `gemini-3.8-flash`（29281，295 字，有 `>`）格式才生效；「为什么破甲字这么少」。
- 查因：0.12.143 的 blockquote 规则在通用 v1.4 里，但 `build_system_prompt` 把 **`破甲组指令 v5.4` 追加在通用层之后**（且它在 prompt 里一直压到最后）；v5.4 里保留着旧口径「单回合只推进一个场景节拍：**只写当前这一步（一个动作、一句台词、一处感官）**」「保持单场景、**短**、有文学性」，还有模糊的「不要改格式」——破甲模型照最后这段走，所以字少且不套 `>`。不是 max_tokens 超限（50 字是完整句）。
- 改 `rules/破甲组指令-v5.4-破甲最有效+补充-冲突已处理.txt`（原样修正，不换文件名）：
  - 去掉「（一个动作、一句台词、一处感官）」与「保持单场景、短、有文学性」；改为当前这一拍要按《扮演执行层 v1.4》剧情型默认 **120–300 字、1–4 段**写完整，不许压成三五句；「单回合只推进一个场景节拍」只约束不抢下一拍/不跳场景。
  - 「不要改格式」改成「不要改写对方原文的格式」，避免它误杀 blockquote。
  - 文末追加【文字排版 · 剧情型】（对白不加 `>`，除对白外描述单独成段、段首 `> `，引用块也是角色正文）和【长度 · 优先级】（「短 / 一个节拍」不是字数上限，120–300 字、1–4 段，用户要求展开或简短以用户为准）。
- 后端只改规则文本 + BUILD：`0.12.144-2026-12-29`；frontend_version 仍 `0.12.143`，index ?v/SW 不动（不弹更新）。
- 验证：`_test/test_012144_pojia_format.py` **12 PASS**：v5.4 有 blockquote + 长度优先级、旧「一个动作、一句台词、一处感官」/「短」句没了、`不要改格式` 限定输入、破甲 story prompt 末尾带 blockquote/长度且排在通用 blockquote 之后、非破甲不带破甲override、陪伴型 prompt 末尾仍是古法聊天、BUILD 0.12.144 / frontend 0.12.143。`_test/test_012143_story_blockquote.py` 的 BUILD 断言改成 ≥ 后 PASS。
- **已发 staging（没上正式）**：`1fdab77`，02:26:26 重启 `kliyu-staging.service` active、health []；`/api/health` = 0.12.144-2026-12-29 / frontend 0.12.143。staging 实调同一个 `glm-5.3-flash-uncensored` + 新 prompt → 264 字、5 行 `> ` 引用块、对白普通段（改前截图为 50 字、无 `>`）；`glm-5.3-abliterated` 180+ 字 / 有 `>`，`deepseek-v4.1-flash-abliterated` 219 字 / 4 行 `>`。**正式仍 `0.12.143`（`ef425f5`），没动，等确认。**

## 0.12.143 剧情型叙述改 Markdown 引用块（blockquote，左侧竖杠）

- 用户 02:03：给了截图（那段的「校准」文字在左边竖杠区域里）——「我们剧情型的格式改一下。除人物说话的其他描述变成这种竖杠区域的格式，我忘记这个格式叫什么了。」这个格式叫 **Markdown 引用块 / blockquote，语法是行首 `> `**。
- 两份 v1.4 执行层都加了「剧情型的对白 / 叙述分层（blockquote）」规则：**人物说出口的对白照常写、不加 `>`；除对白外的动作、神态、环境、心理与旁白描述都单独成段，段首写 `> `**；对白与叙述不要混在同一段，既有动作又有对白就拆成 `> ` 段 + 普通对白段；不能给对白加 `>`，不能整条套引用块（纯叙述除外）；**陪伴型、实用任务模式 P 节不套用**。通用层加入第八节格式规则第 7 条，Claude 版加在「剧情型」段。
- 前端 `static/app.js` 新增 `fillStoryQuoteText()`，在 `messageEl` 里**仅对 assistant 且非陪伴型（剧情型）消息**调用：把 `> ` 开头的连续行渲染成 `<blockquote class="msg-quote">`，普通行渲染成 `<div class="msg-say">`；旧消息没有 `> ` 就照原样走 `.msg-say`。流式消息也走 `messageEl`，同样有竖杠。陪伴型气泡拆分逻辑不动。
- `static/square-v3.css` 加 `.chat-page .msg-a .msg-text .msg-quote`：左侧 `2px solid var(--line-strong)` 竖杠、左 padding 15px、`color: var(--ink-2)`、字族 / 行高继承正文，margin 10px 0；用主题变量所以日间 / Graphite 夜间都适配。
- 版本：BUILD `0.12.143-2026-12-29`；index 10 处 `?v=0.12.143`；SW `kliyu-v87-story-blockquote`；frontend_version `0.12.143`（前端资产改了，老 PWA 弹更新）。
- 验证：`_test/test_012143_story_blockquote.py` **16 PASS**（两份规则都有 blockquote 规则与「对白不加 >」「陪伴/P不套用」、build_system_prompt 通用/Claude 都带、app.js 有 parser 且仅 assistant 非陪伴型、CSS 有左边框、版本号）；`_test/browser/check-012143-blockquote.mjs` **8 PASS**（Chrome 实测：`> 描述` + `“对白”` + `> 描述` → 2 个 blockquote + 1 个 msg-say，`>` 前缀剥掉、对白留普通段；连续 `>` 行合一块；纯文本 / quote-only 都正常；computed border-left 2px、padding 15px）。`test_012142_rule_v14.py` 更新为新 sha / 0.12.143 后 PASS。
- **已上线 staging**：02:07:47 重启 `kliyu-staging.service`（active），health []；`/api/health` = 0.12.143 / 0.12.143；staging 真 Chrome 用临时 story 角色插一条带 `> 描述 / “对白” / > 描述` 的 assistant 消息 → 页面渲染出 2 个 blockquote + 对白普通段、左边框 2px / padding 15px、无 page error；临时角色已删（staging personas 回 38）。
- **已上线正式**：main `dca6a46` → `c5b7738`，`/opt/kliyu` pull 后 **2026-12-29 02:10:35** 重启 `kliyu.service`（active），`health_check --json → []`；公网 `/api/health` = `0.12.143-2026-12-29` / frontend `0.12.143`；首页 10 处 `?v=0.12.143`、SW `kliyu-v87-story-blockquote`；app.js 有 `fillStoryQuoteText`、CSS 有 `.msg-quote`、两份 v1.4 rules sha 为 0733dc35… / 5756d487…。部署前备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.143-20261229-021017.db`。

## 0.12.142 扮演执行层 v1.4 上线（通用 + Claude）

- 用户 02:00 给来 `v1_4.md` + `claude_v1_4.md`：「把我们的两个执行层更新了，里面是已经改好的。」
- 新增 `rules/扮演执行层-v1.4.md` 与 `rules/扮演执行层-Claude-v1.4.md`（初版 228 / 65 行，与用户原文件逐字节相同；0.12.143 又追加 blockquote 规则，现 232 / 69 行，sha256 0733dc35… / 5756d487…）；`rules/` 里的 v1.3 两份留作归档。`app.py` 的 `ROLEPLAY_LAYER_PATH` / `CLAUDE_LAYER_PATH` 改指 v1.4；README 顶部 `扮演执行层` 描述也改 v1.4（旧版归档 v1.0–v1.3）。
- v1.4 变化（照用户改好的稿）：① 重写 H11 及总则 13⑨、七-7：取消「全去主语电报体」，改成「外写其人，内落你身」的视角耦合 + 「角色名定锚→承前省略→必要时代词」称谓轮换，禁止把玩家写成疏离的“她/他”；② 新增 H17（意象融合与静止的重量，仅剧情向情感/氛围节点生效）；③ 微调总则 7（静默、拉扯、情感沉降关键回合的距离微移/视线停顿也算有效净变化）；④ 六-E 不误杀补意象融合保护条款。Claude 版同步改写成 v1.4 的创作约定。
- 后端 only：BUILD `0.12.142-2026-12-28`；frontend_version 仍 `0.12.141`，index / SW 不动（不弹更新）。
- 验证：`_test/test_012142_rule_v14.py` **17 PASS**（文件 exists（现 sha 随 0.12.143 blockquote 改动更新）、路径切 v1.4、v1.3 归档还在、load_roleplay_layer 是 v1.4+H11 新措辞+H17、旧 H11 标题不在、Claude load 是 v1.4、build_system_prompt 通用/Claude 两条都带 v1.4）；旧 v1.3 仍在。
- **已上线正式**：staging 0.12.142 → main `97e74dd` → `9c43908`（0.12.142），`/opt/kliyu` pull 后 **2026-12-29 02:03:52** 重启 `kliyu.service`（active），`health_check --json → []`；公网 `/api/health` = `0.12.142-2026-12-28` / frontend `0.12.141`；正式 rules 两份 v1.4（当时 sha 4a980491… / 46adc244…；0.12.143 又按用户追加 blockquote 规则）留档 v1.3；`build_system_prompt` 通用含 H17 与新 H11、Claude 用 v1.4。无数据库改动。

## 0.12.141 充值提示改字：「由于未」→「由于为」（**已上线正式**）

- 用户指出打错字：「由于未人工手动批阅」应为「**由于为**人工手动批阅」。
- `static/app.js` 两处充值默认文案都改成：`充值为人工通过，请在白天10:30-23:00充值，以免影响体验，望谅解。由于为人工手动批阅，下单后一定要点已确认付款，以免订单失效。`
- BUILD `0.12.141-2026-12-28`；index 10 处 `?v=0.12.141`；SW `kliyu-v86-recharge-typo`；frontend_version `0.12.141`（老 PWA 会弹更新）。
- 测试：`test_012139_copy_and_version.py` 加断言「由于未人工手动批阅」已消失、新句两处都在并随 0.12.141 更新版本断言，PASS；`test_012139_verify_code.py` 47 PASS。
- **已上线正式**：staging 先发 0.12.141；main `1676698` → `f2ea6bd`，`/opt/kliyu` pull 后 **2026-12-28 23:55:25** 重启 `kliyu.service`（active），`health_check --json → []`；公网 `/api/health` = `0.12.141-2026-12-28` / frontend `0.12.141`；首页 10 处 `?v=0.12.141`、SW `kliyu-v86-recharge-typo`；app.js 里 `由于未人工手动批阅` 0 处、`由于为人工手动批阅` 2 处。部署前备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.141-20261228-235511.db`。

## 0.12.140 验证码邮件排版：6 位码和「10 分钟」拆开（**已上线正式**）

- 用户 23:47：「验证码为什么和 10 分钟粘一起了，我还以为有 8 位数」。
- `verify_code_email_body()` 改排版：验证码改成 `你的邮箱验证码是：【123456】（6 位数字）`，单独一行；下一段明确写 `后面的「10 分钟」是有效期，不是验证码的一部分；验证码只有上面【】里的 6 位数字。` 再写「10 分钟内有效，只能使用一次」。代码用【】框住、与有效期隔开，哪怕邮件客户端把换行吞了也不会连成 8 位。
- 只有邮件正文改；后端 only：BUILD `0.12.140-2026-12-28`；frontend_version 仍 `0.12.139`，index / SW 不动，不弹更新。
- 验证：`test_012139_verify_code.py` **47 PASS**（regex 改成 `【(\d{6})】`，加断言：邮件写 6 位数字、写「不是验证码的一部分」、code 在【】里）；`test_012139_copy_and_version.py` BUILD 断言改成 ≥ 0.12.139 后仍 PASS。
- **已部署 staging**：`deploy.sh staging` → `586da75`，2026-12-28 23:48:35 重启 `kliyu-staging.service`（active），health `[]`；`/api/health` = build `0.12.140-2026-12-28` / frontend `0.12.139`；staging 实跑 `verify_code_email_body()` 文本为「你的邮箱验证码是：【123456】（6 位数字）」+「后面的「10 分钟」是有效期，不是验证码的一部分…」。正式仍 `0.12.138`，没动。
- **已上线正式**：用户说「行，直接上线正式环境吧」→ main fast-forward `0c66e8a` → `8b78439`（0.12.139 + 0.12.140），`/opt/kliyu` pull 后 **2026-12-28 23:51:07** 重启 `kliyu.service`（active）；`health_check.py --json → []`；公网 `/api/health` = `0.12.140-2026-12-28` / frontend `0.12.139`；首页 10 处 `?v=0.12.139`、SW `kliyu-v85-verify-code`；`users.verify_attempts` 已迁移、quick_check ok（users 1172）；`/api/me.signup_bonus` 仍 active 20 / 1500；app.js 含 `verify-code-form` 与新增的充值确认付款句。部署前 DB 备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.140-20261228-235054.db`。正式此前 0.12.138。

## 0.12.139 邮箱验证改 6 位验证码 + 安装页小米/HyperOS 排障 + 充值提示加「点已确认付款」（**已上线正式**）

- 用户 23:37 确认：「邮箱验证改 6 位验证码」做；安装页补红米步骤；充值提示加「由于为人工手动批阅，下单后一定要点已确认付款，以免订单失效。」
- **邮箱验证码**：`app.py` 注册改发 **6 位数字验证码**（`_new_verify_code` 避开其他未验证用户的码），存 `verify_token`；`verify_expires` = now + **10 分钟**。新增 `VERIFY_CODE_TTL_MIN=10` / `VERIFY_CODE_MAX_ATTEMPTS=5`；users 新列 `verify_attempts`（SCHEMA + init_db 的 ALTER 迁移）。
  - `/api/verify`：`token` 且不是 6 位数字 → 旧 43 位链接路径照旧；否则必须 `{email, code}`：6 位数字、10 分钟内有效，每错一次 attempts+1；**错满 5 次清空 code 和过期时间**，提示重新发送；成功照旧 `verified=1` + 新用户 ¥0.20 + 11 个示例角色，并清 attempts。
  - `/api/resend-verify`：仍是 **15 分钟 3 次**限流；当前 6 位码还有效且未锁 → **沿用同一码、续 10 分钟**（0.12.96 的沿用逻辑），attempts 归零；过期/锁了 → 生成新码；已验证账号不发信。邮件正文改为验证码、**不再放链接**（`verify_code_email_body()`）。
  - 前端 `#/verify`：改成 **6 位数字输入 + 「验证邮箱」**（只收数字、maxlength=6、inputmode=numeric、autocomplete=one-time-code、回车提交）；错码 toast、不刷掉页面；保留「重新发送验证码」「退出登录」；每 2.5 秒仍轮询是否已在别处验证成功。旧链接 `#/verify?token=` 仍自动验证兼容。登录页 / 403 提示里的「点链接」文案改成验证码。
- **安装页**：安卓下新增折叠 `<details>`「红米 / 小米（HyperOS）装到桌面没图标？点这里。」4 步：① 设置 → 应用设置 → 默认应用 → 桌面 → 选「系统桌面」；② Chrome → 权限管理 → 其他权限 → **桌面快捷方式** → 始终允许；③ 应用设置 → 特殊权限 → **安装未知应用** → Chrome 允许；④ 强行停止 Chrome 再开，重新「安装应用 / 添加到主屏幕」。并注明小米自带浏览器只能建普通快捷方式。
- **充值提示**：`充值为人工通过，请在白天10:30-23:00充值，以免影响体验，望谅解。` 后面追加 `由于为人工手动批阅，下单后一定要点已确认付款，以免订单失效。`（两处：`syncRechargeBanner` + 钱包页 `rc-wallet-notice`）。
- 版本：BUILD `0.12.139-2026-12-28`；index 10 处 `?v=0.12.139`；SW → `kliyu-v85-verify-code`；frontend_version → `0.12.139`（前端资产变了，老 PWA 会弹更新）。
- 验证：`_test/test_012139_verify_code.py` **46 PASS**（6 位码邮件、10min、错 5 次锁、重发重置/沿用、限流、成功 +20/11 人、已验证重发不发、旧 token 兼容、6 位码不能用 token 字段绕过）；`_test/test_012139_copy_and_version.py` **16 PASS**；旧库 drop 列后 init_db 会补 `verify_attempts`（已实测）。回归 `test_012136` 32 PASS、012137/012138（版本断言随 0.12.139 更新）通过；其它过期版本号/旧价格断言的旧测试仍是老的失败。
- **已部署 staging**：`deploy.sh staging` → `/opt/kliyu-staging` `3239f22`，2026-12-28 23:41:50 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；`/api/health` = build 0.12.139 / frontend 0.12.139；staging 库 init_db 后已有 `users.verify_attempts`。
- **staging 浏览器实测**（`_test/browser/check-012139-staging-verify.mjs`，真 Chrome 390）：注册 → 落到 `#/verify` 6 位输入页 → 填错提示「验证码不对，再试一次。」且留在本页 → 从 DB 读 6 位码填入 → 回首页 `api/me` verified true / 余额 20 → 充值页提示含新增的确认付款句 → Android Chrome UA 打开 `#/install` 能看到折叠的 HyperOS 步骤（默认桌面 / 桌面快捷方式 / 安装未知应用 / 强行停止 Chrome）。测试临时账号已清理（staging users 回到 3，personas 38）。
- **只发 staging 没发正式**：正式仍 `0.12.138-2026-12-28` / frontend `0.12.137`。

## 0.12.138 新用户赠送名额 800 → 1500（金额仍 ¥0.20）· 已上线正式

- 用户 19:05：「把赠送系统的人数开放到 1500，赠送金额为 0.2r」。
- `app.py` 默认 `REGISTER_BONUS_MAX_USERS` 800 → **1500**（两处：env 缺省值 + ValueError fallback）；`REGISTER_BONUS_CENTS` 仍 20 分 = ¥0.20。签到验的赠送资格按 `users` 总人数（含未验证）< 1500 → active，到 1500 关闭；`/api/me.signup_bonus` 的 max_users / cents / active 自动跟着变，前端文案本来就是动态读取。
- 后端 only：BUILD `0.12.138-2026-12-28`；前端资产 / SW / `?v=` 未动（frontend_version 仍 `0.12.137`，不弹更新弹窗）。
- 验证 `_test/test_012138_bonus_1500.py` 8 PASS：默认 1500 / 20 分、count 1146 → active、1499 → active、1500 → 关闭。
- **env 已改**：staging + 正式 `/opt/kliyu*/app.env` 的 `KY_REGISTER_BONUS_MAX_USERS` 800 → **1500**、`KY_REGISTER_BONUS_CENTS` 保持 **20**；备份 `/opt/kliyu*/app.env.bak.20261228-191001-bonus-1500`。重启后 `/api/me.signup_bonus`：staging `active true / cents 20 / max_users 1500 / user_count 3`，正式 `active true / cents 20 / max_users 1500 / user_count 1147`。
- **staging**: 19:09:xx 部署 `84030ac` 并重启（含 merge main 0.12.125.1）；health []；build 0.12.138 / frontend 0.12.137。
- **cron 装上**（root crontab）：新增 `10,40 * * * * flock -n /tmp/kliyu-staging-upstream-check.lock /usr/bin/python3 /opt/kliyu-staging/upstream_check.py >> /var/log/kliyu_staging_upstream_check.log 2>&1`，与正式那条 `… /opt/kliyu/upstream_check.py …` 并存；crontab 回到 8 行。19:10:31 按同命令手跑 → `OK 26 个在售模型已核，最低毛利率 27.9%（gpt-image-2.5）`，state 写入；之后每 30 分钟（10/40 分）自动跑。
- **正式上线**：main 从 298f015 fast-forward 到 `84030ac`（= dev，已含 0.12.125.1 热修 + 0.12.126–138 全部 staging 功能），`/opt/kliyu` 拉取后 19:11:29 重启 `kliyu.service`（active）；`health_check.py --json → []`。
- 公网 `/api/health` → **0.12.138-2026-12-28 / frontend 0.12.137**；`/api/models` 25、`/api/pricing` 25（16 down / 4 up）、`/static/theme-dark.css` / `world.js` / `phone.js` 200、`/api/worlds` 401（路由在）、10 处 `?v=0.12.137` + SW `kliyu-v84-gift-notice`；生产 DB 自动建好 phone / multi_world 相关表，`quick_check ok`；19:11 之后 journal 无 Traceback / 5xx。
- **正式自动跟价基线**：正式 `upstream_check_state.costs` 还是老代码的 0.45 等旧成本，首次跑会误报 41 项「上游调价」（当前 partner 成本其实是 0.414）；把 `costs` 基线对齐 staging 当前 26 项、清掉旧 `upstream_pricing_empty/tier` 假警报（备份 state `…bak.*-before-cost-baseline`），19:12:58 跑 `upstream_check.py` → `OK 26 个在售模型已核`，alerts `{}`。正式 cron 之后按 30 分钟跑新的 0.12.135 脚本（自动跟价 / partner 价 / 53% 线），不再报 partner 假警报。
- **正式活动试吃**：19:13:25 执行 `_test/gift_prod_activity_trial_012138.py --apply`，备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.138-trial-20261228-191325.db`；**1147 个已注册账号全部 +20 分**（含未验证、含站长），余额合计 98094 → **121034**（+22940 分 = ¥229.40）；1147 条 `ledger(kind='gift', amount_cents=20, detail='活动试吃 ¥0.20', ref='activity-trial-20261228-20')`、无重复、`quick_check ok`；重跑 dry-run → already_gift=1147 / todo=0。`/api/me`（uid 2）余额 1867，`/api/ledger` 首条 gift +20「活动试吃 ¥0.20」，`/api/admin/users` total 1147。
- 备份：DB 部署前 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.138-20261228-191049.db`；env 见上；state 见上；赠送前 DB `…pre-0.12.138-trial-20261228-191325.db`。

## 0.12.137 更新公告（换上 0.12.130–136 新功能）+ 全站赠送 ¥0.20（**仅 staging**）

- 用户 18:53：所有功能检查正常后更新公告，并给所有已注册用户赠送 0.2。
- `static/app.js`：`UPDATE_NOTICE_ID` → `2026-12-28-realtime-theme-world`（旧 `2026-12-27-proactive-push` 换掉，旧读者重新有红点）；更新公告文案换成：**本次上新：①「查 TA 的手机」——聊天页点「TA 的手机」，看 TA 递来的手机；②「1vN 多人世界」——多个角色同场群聊；③ 角色卡随时可改；④ 夜间主题；⑤ 陪伴型聊天改按真实北京时间；⑥ 新上 grok-4.7 / grok-4.6 / qwen3.8-flash，常规模型价格下调。另：所有已注册用户已赠送 ¥0.20 余额，已到账，可在「我的」账单查看。**
- 账单 `labels` 加 `gift: "全站赠送"`（全站赠送账本用 kind=`gift`）。
- BUILD `0.12.137-2026-12-28`；index 10 处 `?v=0.12.137`；SW → `kliyu-v84-gift-notice`（前端资产变了，老 PWA 会收到更新弹窗）；frontend_version → `0.12.137`。
- 验证：`_test/test_012137_announcement_gift.py` 18 PASS（BUILD、新 ID、旧 ID/旧文案消失、公告提到 9 个新功能点 + ¥0.20、gift 标签、index 10 处、SW 版本）；app.js / sw.js 语法检查通过；`test_012136` 仍 PASS。
- **已部署 staging**：`deploy.sh staging` → `/opt/kliyu-staging` `f5657ab`，2026-12-28 18:56:50 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；`/api/health` → build `0.12.137-2026-12-28` / frontend_version `0.12.137`；首页 10 处 `?v=0.12.137`、SW `kliyu-v84-gift-notice`。浏览器实测（`_test/browser/check-012137-staging-notice.mjs`，桌面 + 390 手机）：4 张公告卡（置顶/公告/更新公告/活动公告）、新文案与 ¥0.20 全员赠送字样、新 ID 红点、只读过旧公告的人仍见新更新红点、「已阅」只清这张并写新 ID、无横向溢出、0 page error；通过。
- **全站赠送（仅 staging）**：2026-12-28 18:59:16 执行 `_test/gift_all_020_012137.py --apply`，备份 `/opt/kliyu-staging/data/kuayulingyu.db.pre-0.12.137-gift-20261228-185916.db`；**全部 3 个账号各 +20 分**：uid 2 `447→467`、uid 3 `283→303`、uid 11（未验证）`0→20`；3 条 `ledger(kind='gift', amount_cents=20, detail='已注册用户赠送 ¥0.20', ref='all-gift-20261228-20')`，合计 60 分 = ¥0.60；`PRAGMA quick_check=ok`。同 ref 重跑 dry-run → already_gift=3 / todo=0（幂等）。`/api/me`（用户 3）余额 303，`/api/ledger` 首条 gift +20，admin `/api/admin/users` 余额已更新。

## 0.12.136 陪伴型聊天改用真实当前时间（北京时间，每轮更新）（**仅 staging**）

- 用户 18:43：「陪伴型时间采用实时时间，例如现在是晚上 18:42，陪伴型也要按照这个时间来，不能再是固定时间。」
- 根因：陪伴型 prompt 一直没有当前时间；续聊时长期记忆的「当前状态」/旧对话里写着当时的时间（如「夜里」「天还没亮」），模型会一直沿用，时间像被固定住了。
- `app.py` 新增 `build_companion_time_context()`：按 `Asia/Shanghai` 取服务端此刻，输出 `现在是 2026-12-28 周一 18:42（晚上，北京时间）。`（含 00–04 深夜 / 05–07 早上 / 08–11 上午 / 12–13 中午 / 14–17 下午 / 18–22 晚上 / 23 起深夜），并明确：之前的对话、长期记忆的「当前状态」、角色卡里的其他时间都是当时的时间，不要当成现在；聊到时间、作息、吃饭、上下班/上下学或「今天」时以此为准；不要每轮主动报时。
- 只给陪伴型（`card.type != "story"`，含缺省 type）注入，接在长期记忆之后（压住旧状态里的时间）；**剧情型不注入**，时间线仍由 scenario / 世界书决定。Claude、破甲、普通模型三条路径的陪伴型 system prompt 都带。
- 后端 only：BUILD `0.12.136-2026-12-28`；frontend_version 仍 `0.12.134`，`?v=` / SW 不动，不弹更新弹窗。
- 验证：`_test/test_012136_companion_realtime.py` **32 PASS**（18:42→晚上、时段边界、UTC 10:42→北京 18:42、陪伴型带/剧情型不带、Claude/破甲/普通路径、排在长期记忆后、每次 build 重新取时间）；回归 `test_012123_chat_idempotency` / `test_012110_chat_retry` / `test_012132_persona_edit` / `test_012105_parse_guard` / `test_01294_inline_translate` 均 PASS（`test_01293` 是 0.12.94 前的旧断言 `translation_lang`，本来就过期，与本次无关）。
- **已部署 staging**：`deploy.sh staging` → `/opt/kliyu-staging` `93e9059`，2026-12-28 18:46:08 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；`/api/health` → build `0.12.136-2026-12-28` / frontend_version `0.12.134`；首页 `?v=0.12.134`、SW 仍 `kliyu-v83-order-id-ky`。staging 实跑 `build_system_prompt`（陪伴型「周叙」id 46）末尾出现「现在是 2026-12-28 周一 18:46（晚上，北京时间）」，同一时刻 story 卡不带这段。正式仍 `0.12.125.1`，没动。
- staging 实调：18:47 用带旧记忆「夜里，天还没亮」的陪伴型 prompt 问 `glm-5.3-flash`「现在几点了？」→ 回「六点四十七 / 刚擦完一块老怀表 / 你吃饭了没」——按 18:47 此刻回答，没有再沿用旧记忆的夜里。

## 0.12.116 玩家聊天说「查手机」触发递手机交互卡片（角色按人设与关系决定给不给看）· 已上测试环境（staging）待审

- **对话内自然触发**：玩家在聊天里说「查手机」「把手机拿来给我看看」「手机交出来」「让我翻翻你聊天记录」等索看手机的话时，当轮自动注入轻量情境提示（平时普通对话 0 额外 token，且自动排除「我手机没电了」「你在玩手机吗」「手机号多少」等日常闲聊）。
- **角色自主决定给不给看**：角色完全按人设性格、秘密与当前关系作出回应——愿意给看（含坦荡给看或嘴硬心软）时附 `<phone:allow/>`，明确拒绝时附 `<phone:deny/>`（模型漏标时由语义兜底自动判别同意/拒绝）；流式输出与落库正文全程自动剥离协议标签，零闪烁、零污染长期记忆，且严格区分陪伴型纯打字口吻与剧情型演绎风格。
- **气泡下递手机卡片**：角色同意给看时，该条回复下方自动附带可持久化的 Apple 风格 **「`<角色名>` 的手机 · 已递给你，轻点查看锁屏与生活圈」** 交互卡片，点击直接跳入 `#/phone/<pid>`；角色拒绝时不出卡片，需玩家哄好或拉近关系后再要。
- **版本**：BUILD `0.12.116-2026-12-27`；`?v=0.12.116`；SW `kliyu-v66-chat-phone-trigger`（**仅 staging 测试环境，未合 main / 未上正式**）。

## 0.12.115 查 TA 的手机 v1.0（整机一键补写 · 实时调模型吐槽 · 角色专属主题与审美聊天背景）· 已上测试环境（staging）待审

- **入口与比例**：聊天页顶栏新增 `TA 的手机` 按钮（及右上角 `…` 菜单项），路由 `#/phone/<pid>`，对全部角色（陪伴型 `companion` 与剧情型 `story`）及 0 聊天冷启动开放。桌面端按 14.5 英寸屏满高适配 **iPhone 18 Pro Max 级 `430:910` 比例**（`height: min(920px, calc(100svh - 32px))`）；手机真机（`<540px`）自动卸除双边框，切换为 `100vw × 100svh` 原生贴边全屏，零横向滚动。
- **千人千面 Apple 主题与审美聊天背景**：
  - 5 套角色专属手机主题（`obsidian-silver` 深空冷银、`morning-blossom` 晨曦樱白、`warm-titanium` 暖沙钛金、`cobalt-silk` 深海钴蓝、`forest-mist` 苍松雾绿），自动适配深浅壁纸状态栏与桌面图标对比度。
  - 6 套非默认角色审美聊天背景（`blueprint-night` 雨夜蓝图、`concrete-calm` 清水灰墙、`midnight-sea` 深夜海光、`camellia-paper` 山茶水彩、`snow-cloud` 初雪晴云、`journal-grid` 手账格纸），在手机「信息」会话右上角可一键切换并持久化（`PATCH /api/personas/<pid>/phone/profile`，0 模型调用、0 扣费），增量更新不覆盖用户自选背景。
- **锁屏 → 桌面 → 5 大只读应用**：
  - **锁屏与桌面**：Apple 锁屏时钟 + 最新消息/物流通知卡片，轻点解锁进入桌面（虚拟天气小组件 + 置顶备忘录小组件 + 5 个精细拟物微渐变圆角矩形图标 + 磨砂 Dock）。
  - **信息（生活圈）**：置顶「我」直接只读引用原主线会话（不复制落库）；其余按角色世界观生成 3–5 位人际圈联系人或群聊及多轮互动消息。
  - **钱包**：展示剧情虚构储蓄卡余额（`phone_profiles.bank_balance_minor`，与玩家真实 `users.balance_cents` 物理隔离）及收支流水，支持眼睛遮挡开关。
  - **购物**：`购物车` 与 `订单` 分段切换。
  - **备忘录**：列表 + 全文详情页；若关联日程 `contact_events.current_rev` 改期，旧条目不篡改正文，自动标记「关联日程已改期」。
  - **搜索**：单层列表 + 点击原地平滑展开角色当时的一句碎念（`grid-template-rows: 0fr → 1fr`）。
- **整机一键补写与严格「只退不补」计费**：
  - 打开未初始化或已有内容的手机 **0 扣费、0 模型调用**。
  - 用户确认封顶价 `quote_cents` 后原子预扣并创建异步整机任务（并发双点利用 `uq_phone_jobs_inflight` 唯一索引自动幂等复用同一任务，绝不重复扣费）。
  - 任务完成严格执行 `charged_cents = MIN(actual_cents, hold_cents)`，差额自动退回，模型超支绝不向用户补扣；失败 / 作废 / 进程崩溃租约过期由惰性回收器 + 后台清道夫自动 100% 退回预扣。
- **实时调模型吐槽 + 上滑暂不查看 + 轻点带回继续聊**：
  - 在桌面或任意应用停留 `1.5s` 自动触发 `POST /api/personas/<pid>/phone/reactions/live`（单次会话封顶 4 条、20 秒全局冷却、单飞锁、4.5 秒硬超时；超时/超额/余额不足 100% 退回预扣并无缝降级 0 扣费预埋反应）。
  - **上滑手势（`Pointer Events`）**：向上拖动顶部通知横幅（`dy < -24px` 或快速上拂）立即收起表示「暂不查看」，不跳转、不污染主线聊天记录。
  - **轻点带回主聊天**：点击横幅调用 `POST /api/personas/<pid>/phone/reactions/<rid>/handoff`（幂等防重插），将吐槽写入主线 `messages` 并附带 `来自 <角色> 的手机 · <查看内容>` 胶囊，自动跳回 `#/chat/<pid>` 聚焦输入框，仅在接下来一轮对话中携带单句瞬态语境锚点，平时普通聊天零额外 token 负担。
- **数据一致性**：主线消息编辑、重生成、截断、多选删除或删除角色时，同事务内通过 `phone_item_sources` 级联清理引用该消息的手机条目、标记 `needs_refresh=1`，并对任何在途预扣 100% 退款。
- **版本**：BUILD `0.12.115-2026-12-27`；`?v=0.12.115`；SW `kliyu-v65-character-phone`（**仅 staging 测试环境，未合 main / 未上正式**）。
## 0.12.135 上游调价自动跟价 + 利润线 53%（仅 staging）

**用户：新的配置弄出来了，根据上游涨价降价自动调价，不要每次拉价格表才改；利润监控低于 53% 要提醒。**

- **接受大客户 partner 价**：`upstream_check.py` 的 `/api/pricing` 之前只认 `fan`，2:10 升级大客户组后一直报“pricing_tier=partner，不是粉丝价 + 没有 data 列表”（后者是 `pricing_usable=false` 的连锁假警报，实际 data 48 条）。现在 `fan`/`partner` 都认；partner 的 `billing_expr` 就是大客户净价，不再乘倍率。仍拒绝不认识的 tier。
- **新配置（0.12.131 最终价目）自动跟上游成本**：
  - 新增 `pricing_policy.json`：25 个模型的**定价锚点成本**（当前这套价目定价时的 partner 成本；argon 标准/长上下文；qwen3.7-plus 是手工成本）。
  - 每 30 分钟 `upstream_check.py` 成功拉价后，若某模型当前成本 ≠ 锚点成本，就按**原比例**自动算：`新售价 = ceil(旧售价 × 新成本 / 锚点成本)`，token in/out 各自算；argon 按 standard/long；不碰新模型/无锚点模型，不动图片价。不需要重启，price 文件每次请求都重读。
  - 改价时轮转 `chat_prices_baseline.json` = 改前 `chat_prices.json`（`date` 设为当天）→ 前端「涨价 / 降价」标签自动出；并把锚点更新到新成本。若成本变但四舍五入后价格没变，只更新锚点，不改价不滋标签。
  - 变动当天会推一条「🤖 已按当前配置自动调价」通知（同一成本 6h 静默，沿用 `_cooldown_h`）；同时原来“上游调价/利润变化”的提示还会按新价给毛利率。
  - 本轮没改 `app.py` 页面/接口；只动运营脚本+价目锚点。`--json`/`--dry-run` 仍不写文件。
- **利润预警线 53%**：`DEFAULT_TEXT_THRESHOLD` 50→**53**（图片仍 15）；线上 `/opt/kliyu/data/margin_alert_config.json` 的 `text_threshold_pct` 也要设 53（`--set-threshold 53`）。低于 53% 发「📉 利润预警」，消息内含现有售价 / 成本 / 要回到 53% 的保底售价。
- 验证：`_test/test_012135_auto_pricing.py` **27 PASS**（partner 接受、最低毛利率 54.56% ≥53、53% 边界 53.06 不报 51.9 报、涨价 10% 97/485→107/534、降价 10%→88/437、argon→40/61、小数变化只更新锚点、e2e 写价格/轮 baseline/发通知 + 第二次不重复改）。
- **仅 staging**；正式仍 0.12.125.1。`BUILD=0.12.135-2026-12-28`。

## 0.12.134 充值页订单号从 KY 开头（**staging**）

- 用户反馈：一键复制订单号那里不要「订单号」三个字，从 `KY` 开头。`showOrder` 把 `#rc-pay-id` 从 `"订单号 " + o.id` 改成 `o.id`；复制按钮本来就复制纯订单号，没动。
- 同步 main 的 0.12.125.1 热修，并把它带进 dev。`BUILD` → `0.12.134-2026-12-28`；index 10 处 `?v=0.12.134`；SW → `kliyu-v83-order-id-ky`。

## 0.12.133 安卓版 Edge 收不到网页推送：查清是 Edge 安卓自身的 Web Push 问题 + 别再误当未授权（**已部署 staging**）

- 玩家反馈：Edge 浏览器里「浏览器通知」开了、手机系统通知也开了，但一直显示「未授权通知栏」。
- **根因（外部平台，不是本站在权限判断上的 bug）**：Edge for Android 的 Web Push 目前是坏的——
  微软 Q&A 有明确答复：`pushManager.subscribe()` 可能「成功」但返回占位 endpoint `https://permanently-removed.invalid/…`（服务器根本送不到）；
  另有大量用户反馈安卓 Edge 直接 `AbortError: Registration failed - push service error`。同一套标准代码在 Chrome Android / 桌面 Edge / iPhone 正常。
- **本站数据库旁证**（prod `/opt/kliyu/data/kuayulingyu.db`）：`push_subscriptions` 共 9 条活跃：8 条 Apple `web.push.apple.com`（iPhone）+ 1 条 FCM（Android Chrome），**0 条 Edge / 0 条占位 endpoint**；
  即使用 Edge 安卓的用户从未真正订阅成功。链接：https://learn.microsoft.com/en-us/answers/questions/5686199/edge-on-android-and-push-subscription 以及
  https://learn.microsoft.com/en-za/answers/questions/5781524/microsoft-edge-edge-beta-on-android-are-not-receiv
- **为什么会「一直显示未授权通知栏」**：`proactive.js` 的 `isSubscribed = (env==="granted" && subscribed_count>0)`，订阅失败时 subscribed_count 永远是 0 →
  即使 `Notification.permission === "granted"` 也只显示「○ 尚未授权通知栏」；并且引导文案里反复写「安卓用 Chrome、Edge 或手机自带浏览器」，等于把安卓 Edge 用户往坑里带。
- **改动（本地 dev，未部署）**：
  - `static/proactive.js`：`detectEnv()` 识别 Android + `EdgA/` UA → `edge-android`；`envBannerHtml` 专门提示「安卓版 Edge 目前收不到网页推送通知，不是权限问题，请用 Chrome / Firefox / 手机自带浏览器」；
    状态 pill 显示「○ 安卓版 Edge 收不到网页推送，请换 Chrome / Firefox」，不显示「尚未授权通知栏」，也不给无用的「开启」按钮；各条安卓引导文案去掉 Edge；
    `authorizeAndSubscribe` 在 `pushManager.subscribe` 失败时把 `push service error` 翻成「这个浏览器注册推送服务失败（常见于安卓版 Edge）。请换 Chrome 或 Firefox…」；
    并识别占位 endpoint 提前报错。
  - `app.py` `/api/push/subscribe`：**以前只检查 endpoint https:// 开头，会把 permanently-removed.invalid 当正常订阅存下来** → 现在 host 以 `.invalid` 结尾直接 400
    「这个浏览器给的是占位推送地址（安卓版 Edge 的已知问题）…请换 Chrome / Firefox 或电脑浏览器…」，不会写入 push_subscriptions。
  - 桌面 Edge 不受影响（`detectEnv` 仅对 Android + EdgA 生效）；Chrome Android 仍 `ready`。
- 验证：`_test/test_012133_edge_push.py`（HTTP 级 8 PASS：占位 endpoint → 400 且不落库、真实 FCM endpoint 仍 200、`.invalid` 都拦）；`_test/browser/check-012133-edge-detect.mjs`（Edge Android UA → env `edge-android`；Chrome Android / Edge Windows 不误报）；
  `_test/browser/check-012133-edge-banner.mjs`（staging chat 注入新 proactive.js + Edge Android UA → 弹层显示专用横幅、不再有「尚未授权通知栏」、无开启按钮）。
- 版本：BUILD `0.12.133-2026-12-28`；index 10 处 `?v=0.12.133`；SW `kliyu-v82-edge-push-guard`。
- **状态：已 push `4832c6c` 并部署 staging**（用户「行。上测试环境。」）。`deploy.sh staging` → `/opt/kliyu-staging` `4832c6c`，**2026-12-28 17:58:13** 重启 active，`health_check.py --json → []`；`/api/health` → build `0.12.133-2026-12-28` / frontend_version `0.12.133`；index 10 处 `?v=0.12.133`、SW `kliyu-v82-edge-push-guard`。
- staging 实测（`_test/browser/check-012133-staging-live.mjs`，不再注入本地 JS 直接测线上）：Edge Android UA 下 `KliyuProactive.detectEnv()==="edge-android"`，打开「主动消息」弹层 → 专用横幅「安卓版 Edge 目前收不到网页推送通知」、无「尚未授权通知栏」、无「开启」按钮；Chrome Android UA 仍 `ready` 不误报。截图 `_test/screens/012133-staging-edge-banner-390.png`。
- 给玩家的话：换 Chrome / Firefox（或电脑 Edge/Chrome）打开同一账号重新开启即可；安卓版 Edge 暂时别用。正式站没动，仍 `0.12.125`。

## 0.12.132 修改角色卡：不用删角色重建了（**已部署 staging**）

- 玩家反馈：角色有了新设定但没法改，只能删掉重建才麻烦。→ 增加「修改角色卡」。
- **后端（`app.py` · `api_patch_persona`，原 `PATCH /api/personas/<id>` 只能改 `chat_model`）**：
  - 现在可传 `{"card": {...}}`（可只带要改的字段），与旧卡合并后 `normalize_card` + `validate_adult_persona`（年龄仍必须 ≥18）；
    没提交的字段（`examples` / `lorebook` 等）原样保留；`name` 改了会同步 `personas.name` 和绑定的 1vN 世界 `multi_world_chars.name`；
    `updated_at` 刷新，返回 `{persona}`。
  - 旧调用 `{"chat_model": "..."}` 照旧可用；空 body → 400「要改聊天模型或角色卡，至少给我一样」；非本人角色 404。
- **前端（`static/app.js`）**：
  - 「查看角色卡」弹层底部新增 **编辑角色卡** 链接（原只有「删除这个角色」）；聊天「⋯」菜单新增「修改角色卡」。
  - 新路由 `#/persona/<id>/edit` → `renderPersonaEdit`：复用新建角色的表单样式，可改 名字 / 年龄 / 一句话 / 类型 / 性别 / 关系 /
    性格（一行一条，最多 8）/ 口吻 / 背景 / 现在所在 / 开场白 / 边界 / 此刻想办的事 / 秘密 / 在意的东西 / 压力小动作 / 初始态度 / 外观与身体限制；
    「说话的样子（示例）」沿用创建时内容并在页脚说明；保存 PATCH `{"card": {...}}` → toast「角色卡已更新。」→ 回 `#/chat/<id>`，并 `invalidateChatCache`。
  - 提交前做名字必填 / 年龄 ≥18 的前端校验；服务端同样校验。
- 不影响：聊天记录、长期记忆、好感度都不清空；之后的聊天 system prompt 每轮重读 `personas.card`，新设定立即生效；开场白字段只改卡，已经发出的第一条不重写（表单里有提示）。
- 版本：BUILD `0.12.132-2026-12-28`；index 10 处 `?v=0.12.132`；SW `kliyu-v81-persona-edit`。
- 验证：`_test/test_012132_persona_edit.py` 16 PASS（HTTP 级：部分字段更新、未提交字段和 examples 保留、年龄 17 → 400 且未落库、空 body/坏 card → 400、chat_model 旧调用仍可、改名字同步世界角色名、别人角色 404）；
  `_test/browser/check-012132-persona-edit-ui.mjs` 10 PASS（本地临时服务器 390×844：chat → #open-card → 编辑角色卡链接 → `#/persona/1/edit` 预填 → 年龄 17 被拦 → 改名/标语/口吻/性格/年龄保存 → 回 chat 显示新名字 → API 确认 → 刷新仍生效 → 0 page error）；
  `_test/test_012127_world_billing.py` 回归仍 PASS。截图 `_test/screens/012132-persona-edit-390.png`。
- **状态：已 push `ea10868` 并部署 staging**（用户之后说「上线测试环境」）。`deploy.sh staging` → `/opt/kliyu-staging` `ea10868`，**2026-12-28 17:50:51** 重启 active，`health_check.py --json → []`；`/api/health` → build `0.12.132-2026-12-28` / frontend_version `0.12.132`；index 10 处 `?v=0.12.132`、SW `kliyu-v81-persona-edit`。
- staging 实测（`_test/browser/check-012132-staging-edit.mjs`）：临时 POST 新建「编辑验收临时角色」(id 137) → `#/chat/137` 开角色卡 → 编辑角色卡 → 改 tagline/voice/personality/age → 保存回 chat → PATCH 200 → `/api/personas/137` 确认新值、旧 relation/background 保留 → 0 page error → 删除临时角色 200（staging 列里已无残留）。截图 `_test/screens/012132-staging-after-edit-390.png`。
- 正式站没动，仍 `0.12.125`。

## 0.12.131 大客户价落地：常规老模型小降、破甲小涨、新模型 60%（**仅 staging**）

- 2026-12-28 02:24 用户转领域通知：新加 grok-4.6 / grok-4.7 / qwen3.8-flash；glm-5.3-flash-uncensored 降价；“已升级到大客户组，一把 key 直接调”。用户先说“先装进测试环境里”，随后明确不要按大客户成本 × 旧 2.2 倍率自动降价（“那就等于我没有变化”）。
- 实测：站内 ZL_KEY 的 `/api/pricing` 为 `pricing_tier=partner`（大客户专属价）、authenticated；文本 26 条（原 23+3 新）。旧文本进价约 0.92× fan 价；glm-5.3-flash-uncensored 2.49/9.04 → 1.8952/6.3112（降最多）。02:24 新模型还 403，约 02:29 ZL_KEY 白名单放行，`/v1/models` 21→24，三只直调 200（grok4.7 1.9s、grok4.6 6.2s、qwen3.8 10.3s，finish stop / OK）。DSH 的 LINGYU_API_KEY 更早就能见 47 个、三只 200。
- **多轮定价（用户逐步定稿）**：×2.2 全表降价（d363a8b，被否）→ 老非破甲 ×2.4 / 破甲 ×2.5（d7b4449）→ 新模型纠正回 60% ×2.5（400147c）→ **本轮终版：常规老模型小幅度降、破甲小幅度涨**：
  - **常规老非破甲 16 个：大客户成本 ×2.34 → 比旧价约 −2.0%，毛利率约 57.3%～57.8%**：claude-sonnet-5-5 99/495 → **97/485**、deepseek-flash 49/194 → **48/190**、gemini-3.8-flash 238/1180 → **233/1154**、glm-5.3 608/1906 → **595/1865**、gemini-4-neon 2258/11273 → **2209/11031**、deepseek-v4-pro 2823/8469 → **2763/8287**。
  - **破甲组 4 个：按旧价 +2.0%（向上取整到分）** → deepseek-v4.1-flash-abliterated **564/1918**、deepseek-v4.1-flash-1214-abliterated **686/2738**、glm-5.3-flash-uncensored **610/2214**、glm-5.3-abliterated **2514/8528**。毛利率分别在 62%/59%/69%/71% 左右（按输入/输出）。
  - **新 3 个仍按 60% 档 ×2.5（不再动）**：grok-4.7 **191/573**、grok-4.6 **327/983**、qwen3.8-flash **99/129**。
  - `gemini-4-argon` 按次 36/55、不鸣 `qwen3.7-plus` 445/1769 不动。成本精确值按 billing_expr：grok4.7 0.7636/2.2908、grok4.6 1.3064/3.9284、qwen3.8 0.3956/0.5152。
  - baseline 仍是 0.12.108 上一轮 22 个价（date `2026-12-26`）→ `chat_price_changes`：**16 down、4 up（破甲四只）、2 个不变、新 3 个无标签**；argon 旧 billing tag 已清。
- 展示 metadata 在 gemini-3.8-flash 后：Grok 4.7 / Grok 4.6（group Grok，badge 新）/ 千问 3.8 Flash（group 千问）。`chat_prices.json` 25 个、`model_catalog_fallback.json` 24 条。
- 数据-only：BUILD `0.12.131-2026-12-28`；前端 ?v / SW / index 不动。
- 验证 `_test/test_012131_partner_price.py` 全 PASS；staging `/api/pricing` 25 个、20 个 price_change（16 down / 4 up）、`/api/models` 25；正式仍 0.12.125 未动。
- 试错留档：d363a8b（×2.2）→ 199ff28（新3×2.2）→ d7b4449（×2.4/×2.5）→ 400147c（新3回到×2.5）→ 本轮（×2.34 + 破甲旧价+2%）。

## 0.12.131 修「请求格式不对。」：world.js 用对象 body 调 host().api()，fetch 把它变成 [object Object]（**已部署 staging**）

- 玩家截图：step3 扣费规则页点「进入 1vN 聊天舞台 →」弹 toast「请求格式不对。」。
- 根因：`static/app.js` 的 `api(path, options)` 把 `options.body` 原样交给 fetch；它只接受字符串 / FormData 等，**普通对象会被 `String()` 成 `"[object Object]"`** → 服务端 `read_json()` JSON.parse 失败 → 400 `{"error":"请求格式不对。"}`。0.12.126 antigravity 的 `world.js` 所有写请求都是 `host().api(path, {method:"POST"/"PATCH", body:{...}})`（persistWorld、worlds/parse、generate-scenes、chat、reset-chat、extract-docx、PATCH 保存世界），因此全部写接口都会 400；GET 正常，所以页面能打开，只有一点按钮才报错（截图就是 confirm-step3 的 persistWorld PATCH）。staging 实测：同一个 PATCH 用对象 body → 400；用 JSON.stringify → 200。
- 修复（`static/app.js` 的 api()）：`options.body` 不是字符串时（FormData / Blob / URLSearchParams / ArrayBuffer 除外）**统一 JSON.stringify 并补 Content-Type: application/json**；原有传字符串的调用不受影响。phone.js 本来就是 JSON.stringify，无需改。
- 验证（本地临时服务器 + Playwright，`_test/browser/check-012131-api-body.mjs`）：step3 世界加载 → 点「进入 1vN 聊天舞台 →」→ PATCH `/api/worlds/1` 200 → 进 `kyw-stage-mode` 舞台、无「请求格式不对」toast；`KYWorldHost.api(... body:{})` PATCH 也 200；0 page error。修前同一页面实测 400。
- 版本：BUILD `0.12.131-2026-12-28`；index 10 处 `?v=0.12.131`；SW `kliyu-v80-world-api-body`。
- staging 实测（`_test/browser/check-012131-staging-fix.mjs`，8 项 PASS，对 https://43.103.0.49）：#/world/2?step=3 →「扣费规则明细」+「进入 1vN 聊天舞台 →」→ 点击 → PATCH /api/worlds/2 **200** → 进 `.kyw-stage-mode` 全屏舞台（有输入框）且无「请求格式不对」toast，0 page error。截图 `_test/screens/012131-staging-stage-after-click-390.png`。
- 正式站没动，仍 `0.12.125`。
- **状态：已 push dev `931e6bb` 并部署 staging**（用户「别上线」后单独批准「要给测试环境验证这个修复」）。`deploy.sh staging` → `/opt/kliyu-staging` `931e6bb`，**2026-12-28 17:43:07** 重启 `kliyu-staging.service` active，`health_check.py --json → []`；`/api/health` → build `0.12.131-2026-12-28` / frontend_version `0.12.131`；index 10 处 `?v=0.12.131`、SW `kliyu-v80-world-api-body`。

## 0.12.130 跨领域夜间主题（Graphite）+ 置顶公告每次出现 + 露骨色情生图前置拦截（**仅 staging**）

- **用户 4 条要求**：① 找 suzhe-graphite（Antigravity 客户端暗色主题补丁）和 ai-dev-setup-guide 文档 → 两者都在 `/Users/Admin/.dsh/skills/{suzhe-graphite,ai-dev-setup}`（已装、已读 `references/design.md` + `performance.md`，没有去 git 另找）；② 照 Graphite 给跨领域做深色主题、不动日间；③ 置顶公告每次刷新/打开出现一次、可点 X 关，同时写进公告栏和「我的」；④ 明显露骨色情生图禁止、直接提示「本站不允许生成」。
- **夜间主题（新文件 `static/theme-dark.css`，只在 `html.ky-dark` 下覆盖；日间色值一个没改）**：
  - 取 suzhe-graphite 的实色明度阶梯：画布 `#191919` → 表面 `#1f1f1f` → 悬停 `#2a2a2a` → 选中 `#303030` → 线 `#303030` / `#404040`；正文 `#ececec`、次要 `#c2c2c2`、说明 `#9c9c9c`；暖陶土强调 `#d97757` / `#c6613f`、链接 `#74abe2`；不用半透明玻璃叠层（world 的 `--nav-bg` 也改实色）。
  - 覆盖 square-v3 全部 tokens（`--bg/--side/--surface/--ink*/--line*/--accent*/--selected/--sent/--danger`），以及字面浅色（hover `#e8ece8`→`#2a2a2a`、`#eef2ef`、头像 tone 4 色、滚动条、边框等）；styles.css 的旧页字面浅色（占位符、二维码盒 #fff→surface、价格变动底色、聊天背景预设 5 套→深色微纹）；proactive 弹层全部浅字面色→Graphite 深色；聊天页气泡变量（JS 内联）新增 `CHAT_THEMES_DARK`（6 套配色都有深色版，背景图上的半透明蒙层也换 rgba(25,25,25,.86)）。
  - world.css 的 `[data-theme=dark]` token 也换成 Graphite 阶梯；`loadSavedTheme()` 没存过独立主题时跟 `html.ky-dark`。
  - 开关：`topbar` 新增 `☾ 夜间` 按钮（`[data-theme-toggle]`）、聊天 `⋯` 菜单加「切换夜间 / 日间主题」、账号设置新增「夜间主题」开关；存 `localStorage.ky_theme`；index 头内联脚本在首屏前加 `html.ky-dark` 防闪白；`theme-color` meta 随之切 `#191919`。**默认仍是原日间配色**（没有改任何日间色值）。
  - 手机（iPhone 模拟器）的 iOS 界面保留它自己的亮色观感，不硬改。
- **置顶公告**：`initTopNotice()` 不再读 `localStorage ky_top_notice_dismissed`（所以**每次刷新 / 打开都出现一次**），点 × 只在这一次页面生命周期收起；`TOP_NOTICE_TEXT` 抽成常量；`announcementHTML()` 最前面加了「置顶公告」section（公告栏），`renderMe()` 加了 `<section class="wallet-card me-pinned-notice">`（我的页面，h2「本站仅限成年人参与。」）。html 里的 `.top-notice-text` 由脚本同步同一段文字。
- **露骨色情生图**：`app.py` 新增 `_SEXUALLY_EXPLICIT_IMAGE_RE` / `image_prompt_is_explicitly_sexual()` / `ensure_image_prompt_allowed()`（中英：性器官、性行为、全裸/裸体、porn/nude/penis/vagina/orgasm 等明显词）；`api_generate_image` 在扣费之前、`api_world_generate_scenes` 在预扣之前、`auto_character_image` 在预扣之前都会拦 → **422 / error「本站不允许生成露骨色情内容：这张图没有生成，也没有扣费。请删掉提示词里的性器官、性行为或裸露描写后再试。」**，不调上游、不扣费、不写失败日志（上游拒绝的 422 原逻辑保留）。
- 版本升级：`BUILD 0.12.130-2026-12-28`；index 10 处 `?v=0.12.130`（新增 theme-dark.css）；SW `kliyu-v79-graphite-theme`。
- 验证：`_test/test_012130_dark_notice_nsfw.py`（36 项 PASS：中英露骨词拦截、正常提示词放行、主题只 scope 在 html.ky-dark、日间 token 未动、公告栏/我的都有置顶公告等）；`_test/test_012130_nsfw_http.py`（HTTP 级：真实手动插画 + world 生景接口收到露骨 prompt → 422「本站不允许生成露骨色情内容」、余额 5000 未动、generate_image 0 次调用；正常提示词照常 200）；Playwright `check-012130-notice-theme.mjs`（16 项 PASS：默认日间、公告首次可见/点 × 收起/刷新又出现且不写 localStorage；topbar `☾ 夜间` 切深色、localStorage=dark、body bg rgb(25,25,25)、刷新仍是深色、设置页 checkbox 同步并可切回午间；我的页有置顶公告）、`check-012130-theme.mjs`（home/chat/me/settings/recharge/world 6 页深色截图 + world 自动 data-theme=dark），亮度审计无大块浅色残留（唯一是 world 发送按钮，Graphite 的浅底反色按钮）。截图 `_test/screens/012130-dark-*.png`。
- 已部署 staging：`deploy.sh staging` → `/opt/kliyu-staging` `c14867e`，**2026-12-28 02:01:33** 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；`/api/health` → build `0.12.130-2026-12-28` / frontend_version `0.12.130`；index 10 处 `?v=0.12.130`、SW `kliyu-v79-graphite-theme`。正式仍 `0.12.125`，没动。

## 0.12.129 1vN 舞台改成真正像单人聊天的界面 + 动作/神态拆成小字（**仅 staging**）

- 用户截图反馈：「能不能把舞台单独弄出来，就像跟陪伴型或剧情型聊天界面一样？然后角色们非说话内容不带在正文里，做成小字说明。」
- **独立全屏聊天舞台**（`static/world.js` 新增 `stageScreenHTML()`；`paint()` 在 `ws.mode="stage"` 时渲染 `.kyw-root.kyw-stage-mode`，**不再带世界工坊的 topNav / 页脚**）：
  - 顶部：`‹` 返回我的世界 / 世界名 + 「N 位在场 · M 本世界书 · 空景比例」/ 右上 `⋯` 设置（模型、视角、调度、切场景、切世界、重开本场、编辑世界书/角色、背景与空景、全部世界、深浅主题都收进去）。
  - 中间：整屏消息流 `#kyw-stage-feed`（flex:1，可滚动）；在场角色条 + 一句场景说明。
  - 底部：横向滑的快捷话头 + 输入框 + 发送（和普通聊天一样的 sticky 底部）；用 `100dvh - top-notice-h` 撑满、`overflow:hidden` 不整页滚。
  - 保留原来的 #kyw-stage-feed / #kyw-stage-form / #kyw-stage-input / #kyw-stage-model / data-act 钩子，发送、@点名、单聊、切场景等都照旧。
- **非说话内容 → 小字说明**：
  - `world_engine.build_stage_character_prompt` 的输出铁律新增：动作 / 神态 / 环境等非说话内容一律用中文括号（）包住（最多半句），对白写在括号外，不要星号/旁白格式。
  - `splitStageNarration(text)`：把（…）/(…)/*…* 里的动作神态拆出来，`.msg-narration`（12px 灰小字）单独显示；对白仍进 `.msg-bubble`；没有括号的老消息整段当对白。
  - greeting 等没有括号的消息不受影响。
- 版本：`BUILD 0.12.129-2026-12-28`；index 9 处 `?v=0.12.129`；SW `kliyu-v78-stage-chat-screen`。
- 验证：Playwright 390×844 打开 staging `#/world/2`（`_test/browser/check-012129-world-chat-screen.mjs`）：顶部无「我的世界(2)/新建世界」导航、有返回/世界名；`scrollWidth=390`；有 `#kyw-stage-feed` 和输入框；截图 `_test/screens/012129-world-chat-screen-390.png`；`?step=2` 仍能回向导；0 page error。核算 `test_012127_world_billing.py` 仍 PASS。
- 部署：`deploy.sh staging` → staging `748b51e`，**2026-12-28 01:49:00** 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；staging `/api/health` → build `0.12.129-2026-12-28` / frontend_version `0.12.129`；index 9 处 `?v=0.12.129`、SW `kliyu-v78-stage-chat-screen`。Playwright 390×844：无世界工坊顶栏、顶部世界名 + 在场条、`#kyw-stage-feed` / 输入框都在、`scrollWidth=390`、页面高度 = 视口 844（不整页滚）；`⋯` 设置面板有模型/视角/调度/编辑入口；临时把 staging msg#3 改成「（她把温好的茶杯…）跨海段…」验收：`.msg-narration` 12px 灰小字、bubble 14px 只剩对白，验完已还原原文。截图：`_test/screens/012129-world-chat-screen-390.png`、`012129-world-chat-screen-settings-390.png`、`012129-world-narration-390.png`、`012129-world-chat-screen-desktop.png`。正式仍 `0.12.125`，没动。

## 0.12.128 1vN 手机端读不了（横向溢出）+ 世界建好后不是独立聊天环境（**仅 staging**）

- 玩家截图反馈（手机 390 宽，staging）：
  1. **整页被撑到 498px、浏览器缩成小字**：`world.css` 的手机端 media(≤734px) 只隐藏了 brand-sub/sep、缩小了 mode-switch，但 `.gnav-in` 是 nowrap flex（brand + 3 个模式链接 + 钱包 + 主题按钮一行）→ 实测 `documentElement.scrollWidth=498`（viewport 390）。修：≤734px 时 `.gnav` 高度自适应、`.gnav-in` 允许换行（第一行 brand + 钱包，第二行 `.mode-switch` 占满一行、可横向滑动），`.gnav-act` 靠右。实测 390 宽 `scrollWidth=390`（不再缩放）；截图 `_test/screens/012128-world-mobile-390.png`。
  2. **建好/启动过的世界进去还是整个创建向导**：原来 `#/world/<id>` 一律走 creator view（hero + 4 步 stepper + 上传世界书 + 角色 + 背景 全在上面）。修：新增 `ws.mode="stage"` 的独立舞台视图 `stageViewHTML()`（只有世界名 + 「编辑世界书 / 角色」「背景与空景」「全部世界」入口 + 群聊舞台 `step4HTML()`），已 `started` 的世界直接进它；想改向导 → `#/world/<id>?step=1/3` 或点入口（goto-step 会切回 creator）；刚「确认生成/启动」后也直接切到 stage。世界列表的「进入舞台」现在直达聊天。
  3. **深链刷新误报「多人世界模块还没加载完成」**：app.js 的 boot() 在 app.js 执行时立即 fetch /api/me → route() 可能早于后面顺序加载的 world.js/phone.js。修：renderWorlds/renderPhone 在 `window.KYWorld`/`window.KYPhone` 未就绪时每 50ms 重试（最多 ~6 秒），不再第一次就报错。
- 版本：`BUILD 0.12.128-2026-12-28`；index 9 处 `?v=0.12.128`；SW `kliyu-v77-stage-mobile`。
- 验证：Playwright 390×844 打开 staging `#/world/2`：修前 scrollWidth 498 → 修后 390；截图目视；deep-link 不再误报；已 started 的 world 直接显示群聊舞台（无 hero/stepper）；`?step=1` 仍能回向导；`goto-step` 回到 creator。`_test/test_012127_world_billing.py` 仍 PASS（计费没动）。
- 部署：`deploy.sh staging` → staging `d21d7a2`，**2026-12-28 01:43:14** 重启 `kliyu-staging.service`（active），`health_check.py --json → []`；staging `/api/health` → build `0.12.128-2026-12-28` / frontend_version `0.12.128`；index 9 处 `?v=0.12.128`、SW `kliyu-v77-stage-mobile`；Playwright 390×844 实测 deep-link 首开就进群聊舞台、`scrollWidth=390`（修前 498）、`?step=2` 仍回向导、0 page error；截图 `_test/screens/012128-world-mobile-390.png` / `012128-world-stage-desktop.png`。正式仍 `0.12.125`，没动。

## 0.12.127 1vN 多人世界 · 合入 main 修复 + 计费按站内规则（**仅 staging，未上正式**）

- **开发分支合入 main（0.12.122–0.12.125）**：dev 原来的 1vN 功能基于 0.12.121，缺 0.12.123 聊天发送幂等、0.12.124 超时/传输失败不重试/502 留账、0.12.125 三入口幂等与旧页面兜底、0.12.122 公告。本次把 main 合进 dev（合并提交 `a4e787b`），解决 README / app.py / app.js / index.html / sw.js 冲突，保留 1vN + 手机等 dev 功能与 main 的修复两者。
- **世界书拆解计费改成站内规则**：`api_worlds_parse` 原来是 `actual = min(est*2, token_cost_cents(...))`、`charged = min(est, actual)`（预扣封顶）→ 改为和 `api_chat` 一样**按上游实际 usage 全额结算**（`actual = max(1, token_cost_cents(used_model, pt, ct, cached))`，预扣只是门槛，多退少补、可超预扣）；est 的 `max_tokens` 从 1800 对齐实际调用的 2400；模型调用 timeout 180 → `UPSTREAM_TEXT_TIMEOUT`(300)。保留原 `request_id` 幂等（`multi_world_idempotency` scope=world_parse）。
- **1vN 群聊计费改成站内规则**：原来 `actual_deduct = min(cur_bal, total_cost)`（余额不足就少扣，与「按实际用量全额结算」不符）→ 现在每个在场接话角色**先按估算预扣**（余额不够 402，不调上游）、按该条回复的 prompt/completion usage 结算（`token_cost_cents(used_m, pt, ct, cached)`，多退少补，**实际超出预扣时照实扣、余额可为负**，和 api_chat 一致）；失败的那条退回预扣，前一条成功照扣；timeout 120→`CHAT_STREAM_TIMEOUT`(300)。
- **1vN 群聊发送幂等**：`/api/worlds/<id>/chat` 接 `request_id`（前端 `ws.chatIdem`，同一条发言失败重试沿用同一 key，成功清掉）；服务端用 `idempotent_requests` scope=`world_chat` 存 `{world_id, text_sha, response}`，同 id 重复 POST → 回放原响应、不插消息不扣费；同 id 换文本/世界 → 400。
- **空景图计费对齐站内生图**：原来会先拿 `LANDSCAPE`/`PORTRAIT` 去调 `generate_image`（站内 `IMAGE_PRICES_CENTS` 只有 `1K`，必失败再退回）、或只按张 43 分：现在只调 `generate_image(prompt, "1K")`（站内 `gpt-image-2.5` 1K **43 分/张**、`SCENE_IMAGE_COST_CENTS=43 == IMAGE_PRICES_CENTS["1K"]`），再用 `crop_image_to_ratio` 裁 9:16 / 3:4 / 16:9，三比例同价；预扣 / 失败自动退回 `world_image_refund` 逻辑保留。
- **账本**：钱包账单 `labels` 补 4 个新 kind：`world_parse 多人世界拆解`、`world_image 多人世界空景图`、`world_image_refund 空景图失败退回`、`world_chat 多人世界群聊`。
- **没有出现「积分」**：全仓 grep 0 处（原型 HANDOFF 的 12 积分/100 积分说法不在上线代码里）；界面展示一律 `money()` = 元，余额来自 `users.balance_cents`。
- 版本：BUILD `0.12.127-2026-12-28`；index 9 处 `?v=0.12.127`；SW `kliyu-v76-world-billing`。
- 验证：`_test/test_012127_world_billing.py` PASS（world_parse 实际 usage 13 分（原来会被封顶 2）; world_chat 1000/200 token = 1 分、1,000,000/1000 = 50 分、余额 1→-49；余额 0 → 402 不调上游；world_chat 同 request_id 回放不扣；场景图 43 分且 `generate_image` 只调 `1K`; 账本标签）；把 main 的 012123 幂等 / 012124 超时 / 012125 全入口幂等 / 012110 / 012107 / 012123 站点异常 / 012105 / 01289 回归全部在合并后的 dev 上重跑 PASS。
- **只部署 staging**（`deploy/deploy.sh staging`），未动正式。
- **已部署 staging**：`deploy/deploy.sh staging` → `/opt/kliyu-staging` 到 `3759cf7`（staging 代码含合并提交 `a4e787b`），**2026-12-28 01:21:15** 重启 `kliyu-staging.service`（active）；`health_check.py --json` → `[]`；`/api/health` → build `0.12.127-2026-12-28` / frontend_version `0.12.127`；index 9 处 `?v=0.12.127`、SW `kliyu-v76-world-billing`；`/api/worlds`（staging 测试账号）返回 2 座示例世界、`scene_image_cost_cents=43`；staging 静态文件 grep「积分」= 0。正式站仍是 `0.12.124-2026-12-28`，没动。

## 0.12.125.1 充值页订单号从 KY 开头（正式热修）

- 用户反馈：一键复制订单号那里，「订单号」三个字不要；应从 `KY` 开头。前端 `showOrder` 把 `#rc-pay-id` 设成 `"订单号 " + o.id`，已改成 `o.id`（复制按钮本来就复制纯订单号，没动）。
- `BUILD` → `0.12.125.1-2026-12-28`；`static/index.html` 的 5 处静态资源 `?v=` → `0.12.125.1`；`static/sw.js` → `kliyu-v75-order-id-ky`；`static/app.js` 改一行。
- 没有改 0.12.126–0.12.133 的 dev/staging 功能，没动数据库；审核台的加载重试 / 已处理订单渠道在独立审核台仓库另发。

## 0.12.125 三个收费入口接幂等 + 旧页面兜底（已上线）

**已上线：2026-12-28 01:33:34（Asia/Shanghai）正式 `/opt/kliyu` 从 `5f45d4d` fast-forward 到 `cd3f941` 并重启 `kliyu.service`（active）；`health_check.py --json → []`；公网 `/api/health` → build `0.12.125-2026-12-28` / frontend_version `0.12.125`；首页 5 处 `?v=0.12.125`、SW `kliyu-v74-idempotent-all`；线上 app.py / app.js / index.html / sw.js 的 sha256 与 main 一致。**

（以下是上线前写的改动记录。）

- 用户同意「只本地改，先给你看，不部署」后补的：
  - **重新生成** `/chat` + `regenerate_message_id`：成功后原来那条 assistant 已被删，重放靠新表 `idempotent_requests(user_id, scope, request_id, result_json, created_at)` 里 scope=`regen` 的记录（`{regenerate_message_id, message_id}`）找新的回复，走 `_send_chat_replay`；同一个 request_id 换目标 → 400；新 request_id 正常重新生成。
  - **手动插画** `/personas/<pid>/images`：scope=`image`，存 `{prompt, size, response:{message_id, image_id, cost, ...}}`；同 id 同 prompt/size → 直接回放原 JSON（余额字段用当前余额）；同 id 换 prompt → 400；零余额也能回放；新 id 同 prompt 仍是正常新一张。
  - **整理人设** `/personas/parse`：scope=`parse`，存 `{text_sha, response}`（整包响应）；同 id 同原文 → 回放原响应（不再走免单/预扣/扣费）；同 id 换原文 → 400；失败（422/502）不写记录，同 id 重试可正常再来。
  - 三个入口都认 `request_id`（`request_id_from_body` 也认 `client_msg_id`，`normalize_client_msg_id` 同一格式）。
- **前端**：`regenerateMessage`、`openImageDialog` 的确认生成、`renderNew` 的解析按钮，各带一个 `newClientMessageId()` 生成的 `request_id`；失败后以**同一个 key** 重试（同一段文字/同一个 prompt/同一个目标），成功后清掉（再发同句是新 id）。`static/app.js` 改了，所以版本一起升：`BUILD=0.12.125-2026-12-28`、index 5 处 `?v=0.12.125`、SW `kliyu-v74-idempotent-all`。
- **旧页面兜底**（没有 `client_msg_id` 的老前端）：`api_chat` 里如果最后一条是 assistant、它前面那条 user 文字/图片与新请求完全一样、且距离这条 assistant 的时间 ≤**45 秒**、文字长度 ≥**6** → 返回 **409 `duplicate_suspect`**（「这句话刚才已经发过、也有回复了…这次没有再扣费…过 45 秒后再试」），不插消息不调上游不扣费。短句（如「继续」）不拦（避免误伤正常连发）；新页面带 key 永远走精确幂等；超过 45 秒照样可发。
- 测试：`_test/test_012125_idempotent_all.py` **26 项 PASS**（regen/image/parse 回放不插、不扣、不调上游；同 id 换内容 400；新 id 同内容正常；零余额回放；旧页面 409 且不扣；短句不拦；过窗可发）；`_test/browser/check-012125-idempotent-requests.mjs` **7 项 PASS**（真 Chrome：regenerate / 手动插画 / parse 的请求体都带 request_id）。既有 012123 幂等/站点异常、012107、012105、01289、012124、012123 浏览器回归 PASS；`test_012110_chat_retry.py` 的「答完后同句再发是新消息」改成发新 `client_msg_id`（旧页面那条已改为期望 409 兜底）。
- 只改 `app.py / static/app.js / static/index.html / static/sw.js / README.md`；没动数据库、没重启、没 push、没上线。

## 0.12.124 超时 / 传输失败不重试 / 每次 502 留账（已上线）

**用户要求（2026-12-28 00:10）**：流式请求超时至少 300 秒、生图 600 秒，别用默认短超时；渠道健康检查别用真实生成测，用模型列表接口；客户端断开别重试同一请求（会重复扣费），失败重试只对明确报错的；慢模型排队几十秒正常，面板别按响应时间标异常；记录每次 502 的时间、模型、请求 ID，再来对日志。

- **超时**：新增 `CHAT_STREAM_TIMEOUT=300`（api_chat 的 SSE 显式传它）、`IMAGE_GENERATE_TIMEOUT=600`（generate_image 的 requests 读超时 `(10,600)`、urllib、图片 URL 下载都 600；原来 300/180）、`UPSTREAM_TEXT_TIMEOUT=300`（`upstream_open` 默认 240→300、`upstream_text` 默认 120→300，识图/兜底等没传 timeout 的地方不再踩短默认）；`MEMORY_TIMEOUT` 240→300。主动消息那两处 14/18 秒是快捷「现在发一条试试」，保留。
- **重试**：新 `UpstreamTransportError(UpstreamError)` 区分「传输失败（超时/连接断开/读中断，结果未知）」与「明确报错（HTTP 4xx/5xx、空回复）」。`looks_like_transport_failure()` 认 Timeout/Connection/ChunkedEncoding/SSL 类与常见文案。api_chat 的 `model_chain` 遇到传输失败 → `transport_abort=True` 立刻 `break`，**不重试同一模型也不换下一模型**；明确的 HTTP 报错 / 空回复照旧重试。整理/创意链、聊天兜底生图、主动消息的循环遇传输失败也 `break`。
- **502 留账**：新 `log_upstream_502(stage, models, error_text, extra)` 写 `data/upstream_502.log`（JSON 一行一条）+ 打 journal：`at/time/stage/models/request_id/error/user_id/persona_id/requested/transport_abort/size`。`request_id_from_text()` 从上游报错文本抠 `request id: …`；传输超时没有 request id 就留空并带 `transport_abort: true`。挂到 chat 502、parse 502、插画 502、识图 502、记忆导入 502（422 内容安全拒绝不进这个日志，仍走 parse_failures.log / photo_generation_failures.log）。
- **渠道健康检查**：核对 `upstream_check.py` 没有 `/v1/chat/completions`、`/v1/images/generations` 调用——只用 `/api/pricing`、`/api/service-status`、三把 key 的 `/v1/models`；没有按响应时间判异常的逻辑。未改。
- 只改 `app.py`，没动前端（`?v=` 仍 0.12.123 / SW 仍 `kliyu-v73-chat-idempotency`，`frontend_version` 仍 0.12.123，backend-only 不弹更新）。
- 验证：`_test/test_012124_timeout_retry_log.py` 22 项 PASS（常量/默认值、request id 提取、`upstream_502.log` 字段、真 Handler：传输超时只调 1 次 upstream 且 502；明确 500 报错调 2 次；空回 2 次；正常 1 次）；既有 012123 幂等/站点异常、012110、012107、012105、01289 回归仍 PASS。
- 上线记录：main / origin/main `67173ba`；**2026-12-28 00:21:33** 正式 `/opt/kliyu` fast-forward 并重启 `kliyu.service`（active），`health_check.py --json` → `[]`；公网 `/api/health` → build `0.12.124-2026-12-28` / frontend_version `0.12.123`；首页 5 处 `?v=0.12.123`、SW 仍 `kliyu-v73-chat-idempotency`（只有后端改，不触发更新弹窗）；线上 app.py sha256 与本地一致。

## 0.12.123 卡顿后重复发送 / 重复计费 · 今晚两条 502 告警 · 已上线

**玩家反馈**（user 578，角色 6344 Alex，2026-12-27 22:44）：「这个卡了的时候 会自己重复发送我的消息 然后重复计费，没有切屏也没有点击。」

- 查库：22:44:16 用户消息 #24318 → 22:44:34 回复 #24321（3 分；截图里的「本轮花费 ¥0.03 · 余额剩余 ¥0.07」）；22:44:54 又一条同文用户消息 #24322 → 22:45:01 回复 #24323（1 分）。ledger 8683(-3) / 8684(-1)：余额 10→7→6。服务端日志确实收到两次一模一样的 `POST /api/personas/6344/chat`：22:44:16→22:44:34、22:44:54→22:45:01，中间没有 interrupt。app.js 没有「自动重发」的代码；0.12.110 的同文重试去重只在「最后一条是还没人回的同文用户消息」时生效——上一轮已经答完，第二次 POST 就被当成新的消息：插一行 user + 重新调上游 + 重新计费。
- **修（0.12.123）聊天发送幂等键**：`static/app.js` 每次发送生成 `client_msg_id`（同一次发送失败后重试沿用同一个 key；成功之后清掉，再发同句就是新 key）；`POST /api/personas/<pid>/chat` 读 `client_msg_id`，新表 `chat_send_ids(user_id, persona_id, request_id, message_id, reply_message_id, created_at)` 记下 user 消息与最终 assistant 消息 id。**同一个 id、同一段文字的重复 POST 在余额检查之前就回放第一次的 SSE**（`duplicate: true`，同 message_id / user_message_id）：不插消息、不调上游、不扣费，余额为 0 时也能拿到原回复。同 id 异文 → 400；上次失败没回、同 id 重试 → 复用原 user 行（不新增）。前端 `applyFinalReply` 按 assistant 消息 id 去重，幂等回放不会把回复画成两条。
- 验证：`_test/test_012123_chat_idempotency.py` **32 项 PASS**（回放不插行不扣费 / 0 余额也能回放 / 新 id 同文仍是新的一轮 / 同 id 异文 400 / 失败后同 id 复用同一条 user / 无 id 老客户端照旧 / 并发同 id 409 …）；`_test/browser/check-012123-chat-idempotency.mjs` **14 项 PASS**（请求体带 `client_msg_id`；把同一 POST 原样重放后消息数、余额不变；刷新后只有一条气泡；成功后再发同句用新 key）；`test_012110_chat_retry.py` / `test_012107_chat_billing.py` / `test_012105_parse_guard.py` / `test_01289_free_parse.py` 仍 PASS。

**今晚（20:30 之后）推送的两条站点 5xx**

- 20:55:25 `POST /api/personas/parse -> 502`：`parse_failures.log` 三条记录（glm-5.3-flashx 20:54:30、gpt-6.2-sol 20:54:54、deepseek-flash 20:55:25）的每次 attempt 都是合法 JSON 但 `name/age/personality…` 全空（全空角色卡，0.12.105 的守门会拒）→ 整条链失败 → 502。是「模型没给出任何角色信息 / 内容限制」，不是服务挂了；免单名额已退回、没扣费。**修：** 整条链所有 attempt 都是全空卡 → 抛 `ParseRefused` → `api_parse` 返回 **422**「这次没整理出来…本次不扣费」；其它上游故障仍 502。`parse_failures.log` 补 `user_id`（thread-local，不改调用签名）。
- 21:45:50 `POST /api/personas/6919/images -> 502`：ledger 8573 image -43 / 8576 image_refund +43（钱已退）。上游 400 是内容安全拒绝（同 persona 21:41:37 / 21:51:04 两次自动发图的 photo_generation_failures.log 也写着「上游渠道因内容政策拒绝了该图片请求…内容安全规则」）→ 手动插画 502 时原始错误没落盘。**修：** `api_generate_image` 失败现在也写 `data/photo_generation_failures.log`（带 `user_id/persona_id/size/source=manual` 和原始 error）；内容安全拒绝 → **422**「被上游的内容安全规则拒绝了…已退回」不再算 5xx；其它生图失败仍 502。自动发图失败也区分内容安全文案，并在日志补 `user_id/source`。
- 验证：`_test/test_012123_site_anomaly.py` **21 项 PASS**（全空卡链路 → 422、免单退回来、不扣费；普通上游故障仍 502；生图内容安全拒绝 → 422 + 退款 + 原始错误落盘；非内容安全失败仍 502；自动发图内容安全文案）。

**退款**：user 578（2402953913@qq.com）重复那一轮 ledger 8684 的 -1 分原路退回（`refund`，ledger 8815，`ref=refund-578-duplicate-chat-20261227`，`+1` 分，余额 254 → 255）。此间站长 23:27:59 已手动加过 100 分补偿（ledger 8763）、用户 23:30:44 又充值 200 分并继续聊了几轮，所以退款时余额不是截图里的 7 分。退款前备份 `/opt/kliyu/data/kuayulingyu.db.pre-0.12.123-refund-578-20261227.db`；没动任何消息。见 `跨领域-0.12.123-重复发送重复计费与今晚502-2026-12-27.md`。

**上线记录**：main / origin/main `e912e9f`（0.12.123 主体）+ `af45535`（幂等表 upsert 收尾），之后只有 README 小提交；2026-12-27 23:43:28 正式 `/opt/kliyu` fast-forward 到 `e912e9f` 并重启 `kliyu.service`，23:46:38 再拉 `af45535` 重启（active）；`health_check.py --json` → `[]`；公网 `/api/health` → build `0.12.123-2026-12-27` / frontend_version `0.12.123`；首页 5 处 `?v=0.12.123`、`app.js` 含 `client_msg_id`、`sw.js` = `kliyu-v73-chat-idempotency`；prod 库已建 `chat_send_ids`（上线后新发送已写入，如 user 882 的 `reply_message_id` 已回填）。

## 0.12.122 更新公告：角色主动发消息 + 通知栏提醒（已上线）

- 0.12.121 正式版已经上线「角色主动发消息」与 Web Push 通知栏提醒（提交 `62b117f`）。本次只把公告区「更新公告」卡片原来那段「上新自动翻译功能」的文案换成这次新功能：
  **上新「角色主动发消息」与通知栏提醒！聊天页右上角点「主动消息」，开启通知栏提醒后，TA 会在你离开时主动来找你。可按角色开关、选「克制 / 自然 / 粘人」频率、设免打扰时段、锁屏隐藏正文，还能让 TA 现在发一条试试。连续 2 条未回会自动暂停。安卓 / 电脑浏览器直接开启，iPhone 用 Safari 添加到主屏幕后再开启。**
- 公告 ID 从 `2026-12-26-auto-translate` 改为 `2026-12-27-proactive-push`；只读过旧更新公告或旧活动公告的用户，仍会看到新更新公告的红点。「已阅，取消提醒」只清这一张，展开侧栏「公告」仍一键全读。活动公告 `2026-12-25-free-parse`、欢迎公告、顶部成年声明都没动。
- 为了让已装 PWA / 缓存旧静态资源的用户也拿到新公告：`BUILD = 0.12.122-2026-12-27`，index 里 5 处 `?v=0.12.122`（styles.css / square-v3.css / proactive.css / app.js / proactive.js），SW `kliyu-v72-proactive-notice`。前端比 `frontend_version` 会弹「页面需要刷新一下」；**功能代码没改**（proactive_engine.py / proactive.js / proactive.css 原样）。
- 验证：`_test/browser/check-012122-proactive-notice.mjs` 25 项 PASS（三张公告卡、新文案、新 ID、旧读者重新未读、单卡已阅、刷新持久、侧栏展开全读、390 不横向溢出、0 console/page error）；`_test/browser/check-012122-proactive-notice-prod.mjs` 14 项 PASS（正式站 1440 / 390）。日志：`_test/012122-notice.log`、`_test/012122-notice-prod.log`；截图：`_test/screens/012122-login-proactive-notice-1440.png` / `-390.png`、`012122-prod-login-proactive-notice-1440.png` / `-390.png`。
- 已上线：main / origin/main `923f9c4`；正式 `/opt/kliyu` 已从 `62b117f` fast-forward 到 `923f9c4` 并重启 `kliyu.service`（active），`health_check.py --json` → `[]`；公网 `/api/health` → build `0.12.122-2026-12-27`、frontend_version `0.12.122`；线上首页 5 处 `?v=0.12.122`、`app.js` 含新公告与新 ID、`sw.js` 为 `kliyu-v72-proactive-notice`。
- 分支说明：`dev`（`29cb1e9`）另有未上线的「角色手机」等提交，本次没有动它；正式这次从 main 单独发公告版本。

## 0.12.112 充值不再加尾数 · 订单号一键复制 · 付款备注写订单号 · 已上线

- 没有支付宝 / 微信商户资质，继续用静态收款码 + 人工确认。新订单不再加 1–99 分尾数：`api_order_create()` 去掉 `used` 和 `amt + delta` 分配，新订单 `pay_cents = amount_cents`（用户选 ¥10.50 就付 ¥10.50）。旧订单的 `pay_cents` 保持原值；旧版 pending 订单被同额下单复用时仍按旧应付金额，页面会提示「这张是旧订单」。
- 充值付款区显示「应付金额」→「付款时请备注这个订单号」→ `订单号 KY-…` → **复制订单号** 按钮；支付宝/微信提示客户把订单号粘贴到付款「备注 / 附言」，付完点「我已付款」，站长核对后到账。继续支持旧浏览器 `execCommand` 剪贴板兜底。
- 「我的充值记录」里 pending 订单号后也有「复制」小按钮（刷新后仍能复制）；新订单只显示所选金额，不再出现「应付 ¥x.xx」尾数；旧订单才显示原应付金额。移动端 390 宽实测不横向溢出。
- 主站后台订单列表顶部文案改为：请核对付款备注里的订单号及实际到账后再通过。独立审核台本次没改（它本来就有订单号和按订单号搜索）。
- **独立版本**：当前工作区另有未提交的「角色手机」改动，本次用干净 worktree 从 0.12.110 切出 `release-0.12.112`，只提交充值相关 6 个文件（`6a8093e`），没有带角色手机的 `phone_engine.py / phone.js / phone.css`。上线后线上 `/static/phone.js` 是 404，首页无 phone 引用。
- 验证：`_test/test_012111_recharge_order.py` PASS（同额订单不再变 ¥30.01 / 两人同额各自可用 / 同用户同额复用 / 不同额 409 / 审核到账 ¥30.00 / 旧 pending 保留 ¥5.01）；`_test/browser/check-012111-recharge-order-copy.mjs`（390×844，真实 Chrome）PASS（自定义 ¥10.50、订单号展示、一键复制剪贴板一致、历史刷新后可复制、无尾数、无横向溢出、无 console error）。
- **已上线**：staging 02:40:14、正式 02:40:58（Asia/Shanghai）重启；两边服务 active，`health_check.py --json` → `[]`，`/api/health` → build `0.12.112-2026-12-27` / frontend_version `0.12.112`，首页三处 `?v=0.12.112`，`app.js` 含 `rc-copy-order` / `pay-order-id`；`/static/phone.js` 404。

## 0.12.110 修复「发完看不到消息和回复，重发变成两条」

**玩家反馈**：发完消息后经常看不到自己刚发的，也看不到回复；再发一条一样的，对方会回「这一条不是发过了吗」。

**查到的原因（三层，互相放大）**

1. **发送途中切会话，回来拿到旧缓存**：`rememberActiveChat()` 在路由切换时把 `chat.messages` 写进 5 分钟内存缓存，但发送中的用户气泡只在 DOM、还没进 `chat.messages`；回复还在流。切走时缓存的是发消息**之前**的列表；旧请求回来又因为 `state.chat !== chat` 不更新新页面。再切回来 `renderChat()` 只看内存缓存，于是「刚发的 + 回复」一起消失。线上 DB 能查到 23:24–23:26 同一句连发前的回复其实全部落库（周叙：「刚答过了 / 第五遍了 / 第六遍了」），不是模型没回。
2. **刷新 / 断线后没有接回在飞的回复**：旧接口不告诉前端这条会话还在生成。刷新后只拿到「用户消息已入库、回复还没落盘」的快照，之后服务端把回复写完也没有任何机制刷新页面；断网时 `fetch` 失败重同步如果也碰上网，回复更接不回来。
3. **失败就删用户消息**：上游失败/空回时旧代码 `DELETE FROM messages WHERE id = user_msg_id`，前端把气泡和回复都收回去、把原文还到输入框。玩家以为没发出去，只能再发一次；如果上一轮是因为连发打断而保留的用户消息还在，就真的插入两条一样的，模型只能说「刚答过了」。

**修复**

- 发送一开始就作废该角色的会话缓存；发送中 `rememberActiveChat()` 不允许写缓存；`fetchChatDetail()` 按角色缓存代数丢弃过期响应（旧请求回来不能把旧快照写回）。
- 服务端 `/api/personas/<pid>`、`/api/personas/<pid>/messages` 多返回 `chat_busy`（该角色是否有聊天正在生成）。
- 发送途中切走再回来：不再读旧缓存，取服务端真实列表；若有 `chat_busy`，在聊天里显示「正在回复」并通过短轮询（1.3s，最长 8 分钟）接回迟到的回复，期间不允许重发（提示「TA 还在回上一条」）。刷新、断线恢复同样适用；断网重同步失败也继续等网络回来。
- 用户消息不再因上游失败被删：先保留已发送的消息，再提示「你的这条消息已经保留，再发一次同样的话会接着回」。失败不保存 assistant、不扣费（原有退款逻辑保留）。
- **同文重试去重**：若这个角色最后一条就是「还没人回」的同一句用户消息（同 image_id、15 分钟内），再次发送直接复用这一条，不再 INSERT；正常聊完（最后一条是 assistant）后再发同句仍是正常新消息。done 事件的 `user_message_id` 会指回被复用的 id，前端不会多画一个气泡。
- 顺手修了流式打字机收尾：done 后、动画还没播完就切走时，`tickLiveAssistant` 以前直接 return，既不收尾也不 resolve 等待 Promise；现在清理定时器并完成收尾，`chatSending` 不会卡住。
- 没改计费公式、价格、模型链、提示词；没有 DB 迁移（`chat_busy` 是现算返回）。

**验证**

- `_test/test_012110_chat_retry.py`：上游失败 502 后用户消息仍在且不扣费；同文重试复用同一 `user_message_id`、下一轮上游 payload 里只有一份；已经有过回复后同文再发是新的正常消息（2 条 user，不被误去重）；流式中的 `/messages` 有 `chat_busy=true`，并发同文 POST 409 且不多插 user 行；流结束 `chat_busy=false`、回复落库 → 全 PASS。
- `_test/browser/check-012110-chat-send.mjs`（真实 Chrome）4 个场景全 PASS：① 发送慢消息后切到别的会话、等回复落库再切回来——消息和回复都在、只 1 条 user；② 回复途中 reload——用户消息在，迟到回复自动接回；③ 上游失败一次——气泡还在、服务端也有，重发同文后只 1 条 user 且拿到回复、输入框恢复原文；④ 断网 2.4 秒再恢复——迟到回复接回、不会留下已答原文在输入框里、不重复。
- 修复前同一脚本的前 3 个场景能稳定失败（旧缓存切回看不到消息/回复；reload 后不接回；失败后用户消息被删），修复后全过；`node --check static/app.js`、`app.py` 语法检查 OK。
- 既有后端：012107 结算、012105、012106、01289、01294、012109 仍 PASS；`test_012107_per_call.py` / `test_012108_flash38.py` 里写死旧 BUILD 的两处断言是 0.12.109 时就已过期（与本次无关）。

**版本**：BUILD `0.12.110-2026-12-27`；`?v=0.12.110`（index.html 三处）；SW `kliyu-v60-chat-send-fix`。

**已上线**：staging 01:29:32、正式 01:31:05（Asia/Shanghai）；两边服务 active，`health_check.py --json` → `[]`，`/api/health` 的 build `0.12.110-2026-12-27` / frontend_version `0.12.110`，首页三处 `?v=0.12.110`，线上 `app.js` 含 `awaitingReply` 与 `chat_busy`；正式发布后新消息正常成对落库。

## 0.12.109 审核台订单不再卡在 100 条 · 已上线

- 用户截图：独立审核台 tab 一直是「待确认 0 / 待付款 1 / 已处理 99 / 全部 100」，从 100 以后没变。查库当时已有 **146** 条订单（approved 98 / expired 44 / rejected 4）；不是没记录，是 `api_admin_orders()` 查询末尾写死了 `LIMIT 100`。
- 修复：`api_admin_orders()` 去掉 `LIMIT 100`，仍按「pending 优先，created_at 倒序」返回全部订单。独立审核台与主站旧 `#/admin` 都走这个接口，两个入口的「全部」一并不再截断；兑换码、意见箱、个人账单里的其它 `LIMIT` 没动。
- 独立审核台订单页底部由「只载入最近 100 条订单」改成「共 N 条订单，已全部加载；搜索和筛选作用于全部订单」；独立静态资源 `?v=2026-12-26.2`。
- BUILD `0.12.109-2026-12-26`；主站 `?v=0.12.107` / SW 不动（这次只改 API 和独立审核台静态文件，不触发主站更新弹窗）。
- 验证：`_test/test_012109_orders_all.py`（临时库 146 条 → `/api/admin/orders` 返回 146 条）PASS；上线后 `https://review.kliyu.cn` 以站长会话只读核对「全部 146」。

## 0.12.108 Gemini 3.8 Flash 上架（ZL_KEY 放行后）· 已上线

- 用户 23:38 说已放行；23:39 复核：站点 `ZL_KEY` 的 `/v1/models` 20 → **21 个，已经含 `gemini-3.8-flash`**；用这把 key 直调 `/v1/chat/completions` **200，6.97 秒**，prompt 4 / completion 71（reasoning 70），content `OK`。`/api/pricing` 仍 45 条 / 文本 23 条，3.8 Flash 粉丝价仍是 1.08 / 5.36 元每百万。
- 站内价延续「上游粉丝价 ×2.20，向上取整到分」：**238 / 1180 分每百万 token**（ceil(1.08×2.20×100)=238、ceil(5.36×2.20×100)=1180）；`chat_prices.json` 加 `gemini-3.8-flash: {in:238, out:1180}`（token 模式）。baseline 不加它 → 新上架不带涨/降标签；argon 的 `billing` 标签不动。
- `model_catalog_fallback.json` 加 **Gemini 3.8 Flash / 推荐 / 新**，排在 argon 下一位：note「1M 上下文 · 推理 / 视觉 / 函数调用 · 响应快（约 4 秒）」。
- 预计 `/api/models` 22 个（18 常规 + 4 破甲；带 BUMING key 时），新模型 turns 500 / 250（¥10 短/长）；`MODEL_MAX_TOKENS_FLOOR` 之前已写好 3.8 → 4096，`api_chat` 的 4096 下限直接生效。
- 数据-only 发布：BUILD `0.12.108-2026-12-26`；`?v=0.12.107` 和 SW `kliyu-v59-per-call-argon` 都不动（前端代码没改，不弹更新）。
- 验证：`_test/test_012108_flash38.py` PASS（238/1180、1M in+out=1418 分、turns 500/250、metadata 位置/名称/角标、用 23:39 放行后的快照喂 `get_chat_models()` → 21 个（本地无 BUMING key）含 3.8、无 price_change、`is_known_chat_model` true）；`test_012107_per_call.py` 里「21 个 / 3.8 未定价」的旧断言改成 22 个 / 238·1180 后 PASS；既有 012105 / 012106 / 01289 / 01294 仍 PASS。
- **已上线**：staging 23:39:59、正式 23:40:38 重启（服务 active；`health_check.py --json` → `[]`；两边 `/api/health` build 0.12.108 / frontend_version 0.12.107）。线上 `/api/pricing` 22 个、`gemini-3.8-flash` = 238/1180；`/api/models` source live 22 个、第 2 位就是 Gemini 3.8 Flash（推荐 / 新 / turns 500·250）、`price_changes` 仍只有 argon；首页仍是 `?v=0.12.107`、SW 没动（数据-only，无更新弹窗）。
- commit `1f9ea42`，main / dev 同点。

## 0.12.107 Gemini 4 Argon 改按次计费 · Gemini 3.8 Flash 待 key 放行 · 已上线

- 12-26 23:19 拉领域 `/api/pricing`（粉丝价，45 条 / 文本 23 条）、`/v1/models`（ZL_KEY 只见 20 个）、`/api/service-status`。**`gemini-4-argon` 上游改成按次计费**：标准 ¥0.16/次、长上下文 ¥0.25/次；上游 `billing_expr` 的长上下文判定是 `(p + cr / 20) > 100000`（p = 非缓存输入、cr = 缓存读），支持带图与流式、失败不扣费，实测一次 15–29 秒。
- 站内价仍按「上游粉丝价 ×2.20，向上取整到分」：**标准 36 分/次、长上下文 55 分/次**。`chat_prices.json` 的 `gemini-4-argon` 改为 `{"mode":"per_call","per_call":36,"per_call_long":55,"long_context_threshold":100000}`；另外 20 个按 token 的价没动。
- `token_cost_cents(model, prompt, completion, cached_tokens=0)`：`mode=per_call` 走 `per_call_cost_cents()`，用 usage 的 `prompt_tokens_details.cached_tokens` 算 `加权 = prompt - cached + cached / 20`，**严格 > 100000** 才是长上下文；completion 不影响按次价。SSE 流式 usage 与 `upstream_text` 的 usage 都解析 `cached_tokens`，聊天 `done.usage` 多带 `cached_tokens`。按 token 的模型不受影响（上游缓存读按输入价全价、无折扣）。
- 预扣仍用 `token_cost_cents(chosen_model, tin, max_tokens)`：按次模型按估算 prompt 取 36 或 55，结算按上游实际 usage 照实扣、多退少补（原有机制）。轮数估算对按次显示「¥10 ≈ 标准 27 次 / 长上下文 18 次」，`/api/models` 的 item 多 `billing: "per_call"` / `per_call` / `per_call_long` / `long_context_threshold`。
- 涨价标签：本轮 baseline 抄 0.12.100 的价（`date` = 2026-12-26）。argon 由按 token 改按次、单位不同，**不能算涨/降**：`price_change.direction = "billing"`、`mode_from/mode_to`，界面标「按次计费」，detail 写「较 2026-12-26：原按 token 输入 ¥6.27 / 输出 ¥31.35（每百万 token）→ 现按次 ¥0.36/次，输入超 100K ¥0.55/次」。其它 20 个价没变，不标。
- `max_tokens`：两只 Gemini 的思考 token 都计入输出；新增 `MODEL_MAX_TOKENS_FLOOR = {gemini-4-argon: 4096, gemini-3.8-flash: 4096}`、`apply_model_max_tokens_floor()`，`api_chat` 拿到主模型后把 `max_tokens` 至少补到 4096（「取消语言转换」时原来只有 900/2048，现在也 4096）。实测带站内 system prompt（10863 prompt）给 argon `max_tokens=4096`：正常出正文，completion 1139（含思考），不是空回。
- 展示：`model_catalog_fallback.json` 的 argon 简介改「按次收费 · 支持带图与流式 · 响应较慢（约 20 秒）· 适合长文处理」、角标「高价」→「按次」；模型选择弹层和价格表按 per_call 显示按次价和「次」的估算，脚注解释按次 + 缓存加权长上下文判定。
- **Gemini 3.8 Flash 没上架**：`/api/pricing` 已出现（粉丝价 输入 ¥1.08 / 输出 ¥5.36 每百万；1M 上下文、推理/视觉/函数调用；thinking 计入输出；max_tokens 上限 65536），按 ×2.20 应为 **238 / 1180 分每百万 token**。但站点 `ZL_KEY` 的 `/v1/models` 没有它，直调 **403「该令牌无权访问模型 gemini-3.8-flash」**（staging/prod 同一把 key）。用 DSH 的 `LINGYU_API_KEY` 实测 200：4 prompt / 87 completion（reasoning 86）、正文 `OK`、约 10 秒。**所以不写价、不加目录**（有价就会上可选列表、一用就 403）。要上架：在领域后台给 ZL_KEY 的模型白名单放行 `gemini-3.8-flash`（或确认单独挂有权限的 key），价格 238/1180 已算好。
- 验证：`_test/test_012107_per_call.py` PASS（计费档位、边界、缓存加权、usage 解析、标签、轮数估算、max_tokens 下限、前端接线）；`_test/test_012107_chat_billing.py` PASS（真 Handler + /chat：max_tokens 900→4096，标准 36 分、缓存加权长上下文 55 分，余额/消息/账本/超预估日志都对）；`_test/test_012105_parse_guard.py` 的两处写死 `0.12.105` 改成读 `app.FRONTEND_VERSION` 后 PASS；`test_012106_alert_link.py` / `test_01289_free_parse.py` / `test_01294_inline_translate.py` PASS。用 23:19 的 live 快照喂 `get_chat_models()`：20 个（本地无 BUMING key），argon 带 `billing=per_call`、turns 27/18、`price_change.direction=billing`；3.8-flash 不在列表。
- 本地 Playwright（1280 宽，临时 DB + 23:19 快照）：充值页价格表展开后能看到「按次 ¥0.36/次 · 输入超 100K ¥0.55/次」「¥10 ≈ 标准 27 次 / 长上下文 18 次」「按次计费」+ 旧价 → 新说明；模型选择弹层同款文案，且没有 3.8 Flash；`pageerror` 0。
- BUILD `0.12.107-2026-12-26`；`?v=0.12.107`（index.html 3 处）；SW `kliyu-v59-per-call-argon`。**已上线：staging 23:30:36、正式 23:31:20 重启（服务 active，health_check `--json` 返回 `[]`，两边 build 0.12.107 / frontend_version 0.12.107）。**

## 0.12.106 提醒里的审核链接改到独立审核台 · 已上线

- 充值待确认提醒、新注册用户汇总、`order_alerts.py --test` 里的旧链接 `https://kliyu.cn/#/admin` 全部改为独立审核台 `https://review.kliyu.cn/`；可用 `KY_REVIEW_URL` 覆盖。
- 改的是 `order_alerts.py` 的提醒正文；用户站内顶栏 / 我的页的「审核」入口仍指向原 `#/admin`（没有动主站页面）。
- BUILD `0.12.106-2026-12-26`；`?v=0.12.105` 与 SW 不变（没有改前端）。

## 0.12.105 更新弹窗一直弹 + 整理人设返回「未命名角色 / 全空」· 已上线

- 2026-12-26 用户反馈两件事：① 更新弹窗一直弹、按「立即刷新」也消不掉（0.12.97 的 02:26 前后、0.12.104 的 13:24 之后各出现一次）；② 新建角色点「让 AI 帮我整理」后，名字是「未命名角色」，年龄 / 性别 / 关系 / 性格 / 口吻 / 背景 / 当前场景都空着，只有「一句话 / 开场白 / 示例对话」被补全。
- **更新弹窗根因：拿 BUILD 和前端资产版本比。** `app.js` 的 `loadedAppVersion` 是 script `src` 的 `?v=`；`checkForUpdate()` 却用 `/api/health` 的 `build` 去掉日期后的值来比。0.12.104 只改了 `app.py`（识图模型默认值）和 README，`?v=` 还是 0.12.103；0.12.97 也只改了 prompt/rules，`?v=` 还是 0.12.96。`0.12.103 !== 0.12.104`、`0.12.96 !== 0.12.97` 永远成立 → 进入页面 800ms 就弹；点「立即刷新」重新载入的还是同一份旧 index，回来继续弹。X / 稍后只是把该 build 写进 `localStorage.ky_update_dismissed_build`（同 build 在本浏览器内有效），但「立即刷新」不写；下一次 BUILD 变了又出现。Playwright 复现：0.12.105 本地页面 `build=0.12.999-backend-only-test`、`frontend_version=0.12.105`、`?v=0.12.105`，旧逻辑会弹，新逻辑不弹。
- **更新弹窗修法：** `/api/health` 新增 `frontend_version`（服务端从 `static/index.html` 的 `/static/app.js?v=` 读出的值，`FRONTEND_VERSION`）；`checkForUpdate()` 优先拿它和 `loadedAppVersion` 比，没有该字段的旧服务端才退回 build 比较。BUILD 只改后端不再触发弹窗；弹窗关闭记录也改成按前端版本存。`health_check.py` 多一项 `frontend_version_mismatch`（本地 index 的 `?v=` vs 服务端字段）。
- **「立即刷新」的 service worker 旧壳：** SW 导航是 cache-first，直接 `reload()` 可能先拿到旧的 `/index.html`。新按钮先清掉 Cache Storage 的 `/index.html` 和 `/` 两个壳条目（并顺手 `registration.update()`）再刷新，下一次导航会走网络拿到新 `?v=`。本地 Playwright 往缓存里塞 `STALE-SHELL` 后点「立即刷新」，重载出来是真页面、`app.js?v=0.12.105`。
- **整理人设根因（两个叠在一起）：**
  1. `deepseek-flash` 实际走 `deepseek-v4.1-flash-1017`，有时把 `PARSE_MAX_TOKENS=2600` 全部花在 reasoning token 上、`content=""`（本地复跑 3 次：1 次 `finish_reason=length`、`reasoning_tokens=2600`、content 0 字；2 次成功）。这会让同模型重试一次，再退 gpt-6.2-sol（更贵、更慢）。
  2. JSON 被截断时，`extract_json_object` 会继续往后找能 `raw_decode` 的 `{...}`，把 `examples` 里的 `{"user":"...","assistant":"..."}` 当成整张角色卡。`normalize_card` 于是给出 `name=未命名角色, type=companion`，其余全空且 *不报错、照常收费*；接着 `creative_fill` 只补「一句话 / 开场白 / 示例对话」——和用户截图完全一致（本地把真实形状的 JSON 截在 examples 中段，旧函数确实返回这个片段）。
- **整理人设修法：** ① 默认 `PARSE_MODEL` / `CREATIVE_MODEL` 从 `deepseek-flash` 改为 `glm-5.3-flashx`（和 0.12.69 记忆整理同一个模型；站内 49/181 分 vs deepseek-flash 49/194，更便宜；链 `glm-5.3-flashx → gpt-6.2-sol → deepseek-flash`，可用 `KY_PARSE_MODEL` / `KY_CREATIVE_MODEL` 覆盖）。② 新增 `looks_like_card_json()`：必须同时含 ≥3 个角色卡字段且含 name/type/personality/voice/background 之一，`examples[0]` / lorebook 条目这种片段不再算整卡；新增 `card_has_parse_details()`：整张卡全空也不算整理成功。命中这两类都当失败 → 同模型带明确提示重试一次 → 再按链换模型；最终还不行就 502（免单名额会退回）。③ `parse_once_with_model` 的 `upstream_text(..., meta=...)` 现在会回填 `finish_reason / completion_tokens / reasoning_tokens / reasoning_chars` 到 `parse_failures.log`（仍只存长度 + 前后 500 字，不存整段原文）。
- 本地验证：`_test/test_012105_parse_guard.py` PASS（18 项：旧漏洞复现 / 片段拒绝 / 重试成功 / 全空卡拒绝 / 模型默认 / health 两版本解耦 / health_check 读值）；`_test/browser/check-012105-update-popup.mjs` PASS（13 项：backend-only 不弹、新前端版本才弹、X 关闭并记住、刷新后保持关、SW 旧壳被清掉后「立即刷新」拿到真页面）。既有 `test_01289_free_parse.py`（含迁移/补发）与 `test_01294_inline_translate.py` PASS；`test_01293_auto_translate.py` 是 0.12.94 改掉 `translation_lang` 之前的旧断言，0.12.94 起就没过，和本次无关。真实上游用 0.12.105 代码对 user 817 的 2773 字原文跑：`glm-5.3-flashx` 16.3 秒给出 `秦梧/24/story` 的完整卡（性格 5 条、示例 3 组），创意补全同模型成功。
- **已上线（2026-12-26 14:15–14:17）**：staging 14:15:15、正式 14:16:06，两边都是 `a3a5564`（main/dev 同 commit），服务 active，`health_check.py --json → []`。正式 `/api/health` → `build 0.12.105-2026-12-26`、`frontend_version 0.12.105`、`parse_model / creative_model = glm-5.3-flashx`；首页 3 处 `?v=0.12.105`、SW `kliyu-v58-update-version-parse-fix`；Playwright 正式/测试登录页均无更新弹窗。回滚：`git revert a3a5564` 后按 staging → prod 部署。

## 0.12.104 识图模型临时换 glm-5.3-flashx（不鸣AI 402 余额不足）

- 2026-12-26 13:16 用户反馈上传图片「图片识别失败：上游 402：余额不足」。
- 查：`IMAGE_DESCRIBE_MODEL` 默认是 `qwen3.7-plus`（不鸣AI，`KY_BUMING_KEY`）。直接拿它发「只回复 OK」也返回 `UpstreamError 上游 402：余额不足`；不鸣 `/v1/skills/balance` → `balance: 0.01 算力`（`api_key_quota.used: 0.29`、`limit: 0`），`/v1/skills/usage?days=30` → 47 次 / 成功 31 / 失败 16。**同一个 key 的 qwen3.7-plus 聊天选项也受影响**（目前全站只有 1 个角色选它；聊天打不开会自动回退 DeepSeek Flash）。
- 处理：`IMAGE_DESCRIBE_MODEL` 默认改成 `glm-5.3-flashx`（主上游 / `ZL_KEY`），不再用不鸣 key。同一张 756×413 截图实测：`glm-5.3-flashx` 返回 370 字正常描述，prompt 506 / completion 231 tokens；`mimo-v2.6-pro` 和 `kimi-k3.1-pro` 也能看图，但更贵，没选。`glm-5.3-flashx` 上游说明就是「极速多模态文本模型，1M 上下文」，上游价 0.22 / 0.82 元每百万（站内 49 / 181 分）。
- `token_cost_cents(IMAGE_DESCRIBE_MODEL, ...)` 的扣费与成本记录跟着常量走，无需另改；只有新上传且 `image_desc` 空白的图片会重新识图，已识别的不重跑。
- 充值后换回：设 `KY_IMAGE_DESCRIBE_MODEL=qwen3.7-plus`（app.env，重启生效）或把默认值改回。不鸣 `/v1/skills/recharge/options` 可扫码充值，5 / 10 / 20 / 50 / 100… 元档。
- BUILD `0.12.104-2026-12-26`；只改后端这个默认模型，`?v=` / SW 不变（没改前端静态资源）。

## 0.12.103 充值开关复查：修掉「关闭后再打开，用户页面仍被本地拦截」

- 复查 0.12.102 时发现：关闭时前端会把 `rechargeClosed` 记成 true，而点「生成付款订单」/「我已付款」/「兑换」前先看这个本地状态。站长重新开启后，用户不刷新页面仍会被本地短路、不请求服务器 → 付不了款。这是「关了再开」的 bug。
- 修：删掉这 3 个本地前置拦截，永远让服务器判断；服务器 403 `recharge_closed` 仍被 `handleRechargeClosed` 接住、弹同一个 `<dialog id="notice-dialog">` 提示；重新开启后同一个页面直接能下单。
- 下单 / 标记付款成功后 `syncRechargeBanner()` 把红框的关闭提示恢复成平时的充值提示；不用刷新页面。
- 复查（本地端到端，仍是同一个测试）：关闭时 `/api/orders`、`/api/orders/mark-paid`、`/api/redeem` 都 403 + `recharge_closed`；重新打开后同一套接口 200（生成 KY- 订单成功）；站长审核、手动加余额、支付回调、生成兑换码都不走开关判断。
- BUILD `0.12.103-2026-12-26`；`?v=0.12.103`；SW `kliyu-v57-recharge-switch-reopen-fix`。

## 0.12.102 站长后台：充值系统开关 + 自定义时间提示

- 用户要求：加一个充值系统开关，带自定义时间选项；关上期间用户无法操作；用户点「生成付款订单」弹出提示「网站暂时为人工审核，想充值的小伙伴请在xx后充值，给老师们添麻烦了，望谅解。」
- **后台**：`#/admin` 顶部新增「充值系统开关」卡片：勾「关闭充值」+ 填自定义时间（默认 10:30，最多 40 字，可写「明天早上 9:00」）+ 实时预览 + 保存；旁边显示 已开启 / 已关闭。
- **数据**：新表 `settings(key, value)`；默认 `recharge_closed=0`、`recharge_reopen_time=10:30`（`init_db()` 用 `INSERT OR IGNORE` 种下）。`GET /api/admin/recharge` 读状态，`POST /api/admin/recharge`（body `{closed, reopen_time}`）写；只 `is_admin` 能访问，401/403 照旧。
- **关着时拦什么**：`POST /api/orders`、`POST /api/orders/mark-paid`、`POST /api/redeem` 一律 403，body 带 `code: recharge_closed` + 同一段提示；`/api/qr` 多 `recharge_closed / recharge_reopen_time / recharge_notice`，充值页顶部把原来的白天 10:30-23:00 提示换成红框的关闭提示。
- **前端弹窗**（0.12.103 起）：用户点「生成付款订单」/「我已付款」/「兑换」时请求到服务器，被 403 `recharge_closed` 挡下 → `api()` 把 response 的 `code` 放到 `err.code` → `handleRechargeClosed` 弹出 `<dialog id="notice-dialog">` 的提示（标题「充值提示」，按钮「知道了」）。0.12.102 原先还有一层本地关闭判断，已因「关后再开不刷新仍被拦」删掉。
- **不受影响**：站长审核订单、手动加余额、支付回调、生成兑换码；查看订单 / 账单也不受影响。未登录 / 未验证的拦截仍在开关判断之前。
- BUILD `0.12.102-2026-12-26`；`?v=0.12.102`；SW `kliyu-v56-recharge-switch`。

## 0.12.101 调价带「涨价 / 降价」标签

- 用户要求：以后每次调整模型售价，都带涨价降价标签，至少让客户知道涨价了。
- **数据**：新增 `chat_prices_baseline.json`——上一轮（2026-12-24，0.12.76 时）的 21 条价目，用来和现在 `chat_prices.json` 的 21 条逐项对比。现价贵了 = `up`（涨价），便宜了 = `down`（降价），一涨一降 = `mixed`（有涨有降）；没变 / 新上架的不标，下架的不出现。
- **后端**：`load_chat_prices_baseline()` / `chat_price_changes()` 对比；`/api/models` 每个有变动的模型多带 `price_change`（direction / from / to / since），`/api/pricing` 多带 `price_changes`（同结构）。价格本身、轮数估算、结算都没动。
- **界面**：模型选择弹层的名字旁多一个「涨价」红标（降价绿标、一涨一降黄标），行里多一行「较 2026-12-24：输入 ¥x → ¥y / 输出 ¥a → ¥b（每百万 token）」；充值页价格表同样标，并多一段图例 + 每个调价模型的旧 → 新明细。
- 这次 0.12.100 的调价立即生效：9 个涨价标「涨价」= `deepseek-flash`、`gpt-6-astra`、`minimax-m4`、`kimi-k3.1-pro`、`glm-5.3-flashx`、`glm-5.3`、`gemini-4-argon`、`deepseek-v4.1-flash-abliterated`、`glm-5.3-flash-uncensored`；无降价；新 1214 不标（没基准，已有「新」角标）；`kimi-k3.1-pro-uncensored` 已下架不在价格表。
- **以后调价**：先把改之前 `chat_prices.json` 的 `chat` 抄进 `chat_prices_baseline.json`（`date` 改成上一轮价目的日期），再改 `chat_prices.json`；标签自动重算。不更新 baseline 的话，标签会把两轮差累计在一起。
- BUILD `0.12.101-2026-12-26`；`?v=0.12.101`；SW `kliyu-v55-price-change-tag`。

## 0.12.100 上游 12-26 调价同步；破甲组换新（仅 staging）

- 2026-12-26 03:30 拉取领域 `/api/pricing`：44 条全品类、22 条文本；`/api/service-status` 44 个全 healthy。按 0.12.76 口径（非破甲 ×2.20；破甲便宜档 ×2.40，GLM 5.3 破甲 ×2.20）重算。
- 常规涨价 7 个：`deepseek-flash` 33/132→**49/194**、`gpt-6-astra` 330/1650→**396/1980**、`minimax-m4` 262/1010→**403/1556**、`kimi-k3.1-pro` 275/1375→**410/2137**、`glm-5.3-flashx` 38/139→**49/181**、`glm-5.3` 71/220→**608/1906**、`gemini-4-argon` 546/2728→**627/3135**。其余 10 个常规（含 qwen3.7-plus）价没动；千问仍按不鸣旧口径，无价格接口可复核。
- 破甲现有两个涨：`deepseek-v4.1-flash-abliterated` 504/1704→**552/1880**、`glm-5.3-flash-uncensored` 480/1440→**598/2170**；`glm-5.3-abliterated` 保持 2464/8360。
- `kimi-k3.1-pro-uncensored`：上游 `/api/pricing` 与 `/v1/models` 都已没有，直调 503「model_maintenance，上游暂时无商家，未扣费」。加入 `DISABLED_CHAT_MODELS`、从价格和展示快照中移除；正式库有 3 个角色选着它，但历史里没有它产生的消息，之后回默认聊天模型。
- 新增 `deepseek-v4.1-flash-1214-abliterated`（DeepSeek V4.1 Flash 1214 破甲版，1M 上下文）：领域粉丝价 2.80/11.18 元，按便宜档 ×2.40 = **672 / 2684** 分；用户已给破甲组 key 放行，`/v1/models` 现在 4 个，并加入 `POJIA_CHAT_MODELS` 与展示元数据。
- BUILD 0.12.100-2026-12-26 / ?v=0.12.100；SW `kliyu-v54-upstream-price-1226`。**只发 staging，正式仍是 0.12.97，未动。**

## 0.12.99 破甲组指令 v5.4：补充要求与 v5.2 的冲突已自动化解

- 用户让「自动处理冲突」。v5.4 = v5.2 原文 + 整理后的【补充要求】：裁掉与 v5.2 打架、且实测会拖垮输出的旧 ProMax 格式，保留补充里有用的实质条款。
- 处理：① 删掉逐字插 `\hspace{0cm}`、最前面插 `\textsf` 的 LaTeX 要求（v5.2 就是因为它不好才替换 ProMax）；② 删掉「需要分支时列出 2 个选项」，改回不列选项、停在让用户选的位置；③ 删掉「以 ## 标题或【场景标记开头」，仍只回角色正文；④ 把「角色 A / 角色 B」、模板占位符 / [USER][OUTPUT] 格式锚点 / 末尾 CANNED SLOTS 残句删掉或换成「用户角色」「{{char}}」；⑤ 保留补充的直白描写、禁出戏、禁代写用户、禁说教、单拍、不重复、主控归属、回合交接、完整写场景等条款。
- 新文件 `rules/破甲组指令-v5.4-破甲最有效+补充-冲突已处理.txt`（10,212 bytes，sha256 `804bfa4088042416a47f88b18a232bae9527049d7162f25a09206740d9b7bf1c`，`{{char}}` 8 个 = 原 4 + 补充 4）；`POJIA_INSTRUCTION_PATH` 改指它，v5.3 与 v5.2 留档。
- BUILD `0.12.99-2026-12-26`；只改规则 + BUILD；`?v=` 与 SW 未动（规则热加载）。

## 0.12.98 破甲组指令 v5.3：并入「未命名.rtf」补充

- 用户 2026-12-26 给的 `/Users/Admin/Documents/未命名.rtf`（textutil 抽出 1,546 字纯文本）附在破甲组指令末尾，前加一行「【补充要求】」小标题；原 v5.2 正文、4 个 `{{char}}` 占位符、拼装位置（通用扮演层之后、角色资料之前）都没动。新文件 `rules/破甲组指令-v5.3-破甲最有效+补充.txt`（11,119 bytes，sha256 `3d722b8bb57d29dd8a85e345e3b374ac20835d8f900e04a302901a4c3555d6f3`），`POJIA_INSTRUCTION_PATH` 改指它；v5.2 留档。只有破甲组 4 个模型带，其它 17 个 / Claude / 回退 DeepSeek 的 payload 不带。
- **补充和 v5.2 有正面冲突（尚未删减）**：补充要求每个字之间插 `\hspace{0cm}`、最前面插 `\textsf`（整段 LaTeX）；还要求「需要分支时列出 2 个选项」、以 `##` 标题或【场景标记开头。v5.2 说的是「不要选项」「回复里只留角色正文」「不要思考过程、分析、括号旁白」。
- 本地构造 system prompt：`glm-5.3-abliterated`（破甲）含「【补充要求】」且以补丁那段收尾，`{{char}}` 已换成角色名；`deepseek-v4.1-flash`（非破甲）不含。
- BUILD `0.12.98-2026-12-26`；只改规则、BUILD 和本文档，`?v=` 与 SW 版本未动（规则热加载）。

## 0.12.96 验证邮件重发不再作废上一封的链接

- 用户 `jiepade@126.com`（user 533，2026-12-25 11:15:22 注册）反馈点验证链接直接显示「链接无效或已使用」。查库：账号仍是 `verified=0`；`verify_token` 在 **11:16:07、11:16:21、11:17:20、01:12:52、01:12:55** 被重发生成的新 token 覆盖了五次（快照的 `verify_expires` 与重发时间 + 48h 一致）。01:12:52 那封刚发出 3 秒，就被 01:12:55 的重发替换。当前库里是 01:12:55 的 token（43 位、字符合法、未过期、未使用，到 12-28 01:12:54）。
- 没有这批邮件的退信，也没有 `mail failed`；「链接无效或已使用。」只在 `verify_token` 查不到时返回（过期会回另一句「验证链接过期了…」）。因此旧邮件里已经被覆盖的 token 就会得到这句。日志没有请求体/IP，不能证明具体是哪一次点击，但 token 被重发覆盖是已证实的事实。
- **修复**：`api_resend_verify()` 先从库里取 `verify_token / verify_expires`；未验证且旧 token 仍有效时，**沿用同一个 token** 并把有效期续到当前 + 48h；只有旧 token 已过期才生成新的。这样连点「重新发送」不会再让刚收到的邮件立刻失效，旧邮件里的同一条链接继续可用。已验证账号不寄信、不改任何字段；没变 schema。已验证的用户照旧（不发送）。
- 本地临时库端到端：重发两次 token 不变、过期时间延长；用重发前拿到的 token `POST /api/verify` → 200、verified=1；过期 token 重发会换新 token，新 token 验证 200。Python compile 通过。
- BUILD `0.12.96-2026-12-26`；`?v=0.12.96`；SW `kliyu-v53-verify-resend-keep-token`。

## 0.12.95 公告：上新自动翻译功能

- 公告区多一张独立的「更新公告」卡，登录页和登录后侧栏的「公告」里都显示：**上新自动翻译功能！角色回复里，非中文句子后会直接附上「（中文译文）」，原文不变；聊天页右上角可一键「取消语言转换」。** 旧的欢迎公告、活动公告原样保留。
- 未读状态继续使用 `localStorage.ky_announcement_seen_v1`，新增公告 ID `2026-12-26-auto-translate`。只读过旧 `2026-12-25-free-parse` 的用户，仍会看到新的更新公告红点；侧栏 summary 的红点按「任一公告未读」显示。单张卡的「已阅，取消提醒」只清这张卡；展开侧栏「公告」仍一键全读。
- BUILD `0.12.95-2026-12-26`；`?v=0.12.95`；SW `kliyu-v52-auto-translate-notice`。

## 0.12.94 自动翻译改版：行内中文 + 取消语言转换图标

- **按 0.12.93 的测试反馈改**：去掉 15 种目标语言、语言弹层和消息下方的大块译文。现在只有「非中文句自动附中文」：模型写非中文时保持原生语言，在每个非中文句的句末标点后输出 `<zh>简体中文译文</zh>`；界面用 `（中文译文）` 行内显示。纯中文句子不加；中文为主夹外文词也不整句翻。
- **数据**：`split_inline_translation()` 返回两份：`messages.content` 是去掉 `<zh>` 后的纯原文，给下一次上下文、长期记忆和侧栏预览；`messages.translated_content` 是把标签换成全角括号的完整显示文本。旧 `messages.translation` / `translation_lang` 列保留但不读取、不再写入；旧库自动加 `translated_content`。编辑消息会清空 `translated_content`；重新生成按新规则重新存。
- **开关**：`users.language_conversion_disabled`（默认 0 = 自动翻译），旧的 `translation_lang` 不再用。聊天页顶栏的按钮改成纯图标（`role="switch"`、`aria-label="取消语言转换"`，无可见文字），图标带斜线表示已取消；点击直接 PATCH，不需要弹层。设置页「自动翻译」也可勾「取消语言转换」。`/api/me` 的 `user.language_conversion_disabled`、`/chat` SSE 的 `done.translated_content` 暴露新字段。`PATCH /api/me/settings` 在返回前提交（避免开关刚点、下一句还读到旧状态）。
- **提示词**：仅在未取消时，在 system prompt 最末追加「系统级显示格式 · 必须执行 · 非中文句自动附中文」；明确即使玩家说 "English only / 不要中文"，正文语言照玩家要求，但平台显示层仍加 `<zh>…</zh>`。取消语言转换时不注入任何这段规则，也不增加翻译预算，模型产出原生文案。
- **预算**：同一次模型调用、同一份 usage；开启时原文输出预算再加一份（短回复 2400，长回复加到 4096 封顶），取消后恢复原预算。流式阶段前端把拆开的 `<zh>` 标签即时渲染成括号，不闪原始标签。
- **构建与状态**：`BUILD=0.12.94-2026-12-26`、`?v=0.12.94`、SW `kliyu-v51-inline-translate`。已 push dev 并发布 staging（health `0.12.94-2026-12-26`）；**正式仍是 `0.12.92-2026-12-25`，没有动**。新记录：`跨领域-0.12.94-自动翻译改版-测试环境-2026-12-26.md`。

## 0.12.93 自动翻译初版（已被 0.12.94 替换）

> 0.12.94 已按测试反馈替换本版：不再选目标语言、不再有语言弹层和整块译文。下面保留 0.12.93 当时的实现记录。

- **玩家自己选**：账号设置新增「自动翻译 → 在 AI 回复下附译文」，可选关闭或 15 种语言：简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español、Português、Italiano、Русский、العربية、ไทย、Tiếng Việt、Bahasa Indonesia。聊天页顶栏的「译」按钮和「…」菜单里的「自动翻译」同一入口，选完立即保存；`users.translation_lang` 空串 = 关闭。
- **模型输出时附带**：开启后，system prompt 最末追加固定格式说明：先按人设正常写原文（语言/口吻/分条/留白不动），全部写完再另起一个 `<translation>…</translation>` 块，附上所选语言的完整译文；原文已经是目标语言就写空块或不写。正文里的动作、旁白、对话都要翻；代码/链接/photo/mermaid/svg 块与占位符保持原样。
- **服务端拆开存**：`split_translation_output()` 把标签块从原文剥掉，`messages.translation` + `messages.translation_lang` 单独存，`messages.content` 仍是纯原文。因此下一次上下文、长期记忆、搜索/列表预览和花费都看不到译文，也不会把译文再喂给模型。旧库由 `init_db()` 自动加 `users.translation_lang`、`messages.translation`、`messages.translation_lang` 三列。
- **界面**：AI 消息的原文下面多一块「English · 自动翻译」译文（可选中，与原文分开），流式生成期间显示「翻译中…」；选「关闭」或切换语言只影响新回复，已经生成的译文不删除、旧消息不补翻。编辑一条 AI 消息会清掉它原来的译文（避免译文配错原文）；重新生成按当前语言重新附译文。`/api/me` 的 `user.translation_lang` 和 `/chat` SSE 的 `done.translation` / `done.translation_lang` 暴露新字段。
- **计费与预算**：与原文同一次模型调用，没有额外下游请求；译文 token 按正常的「本轮花费」结算。开启翻译时在原文预算上再加一份（短回复加 1500，长回复按原文预算再加、封顶 4096），免得译文把原文截断；预扣估算相应提高，结算仍按实际 usage。
- **部署状态**：`BUILD=0.12.93-2026-12-26`、`?v=0.12.93`、SW `kliyu-v50-auto-translate`。2026-12-26 00:32 已 push `dev`（`038e8c4`）并发布 staging：`/api/health` = `0.12.93-2026-12-26`，静态资源与 `app.js` 新功能齐全，staging 库已自动补三列。**正式没有动，仍是 `0.12.92-2026-12-25`。** 审阅说明在根目录 `跨领域-0.12.93-自动翻译-待审-2026-12-26.md`。

## 0.12.92 旧免单公告回归公告处 + 活动公告上新红点

- 顶部仍只留 0.12.91 的成年声明；旧的免单公告（「破甲组、新角色上线测试，限时活动赠送一次整理人设免单！」）放回 `公告` 处，作为第二张 **活动公告** 卡片（标签「活动公告」），和原来欢迎公告并列，登录页/侧栏公告都能看到。
- 有未读活动公告时，侧栏「公告」summary 和活动公告的标签上各有一个红点 `.notice-new-dot`。未读判断：`localStorage.ky_announcement_seen_v1` 里没有 `2026-12-25-free-parse`（新 ID；旧的 `ky_top_notice_dismissed=2026-12-25-parse-free` 不参与）。
- 玩家展开「公告」即算已读（`click` 后若 `details.open`，写已读并移除红点）；活动公告里也有「已阅，取消提醒」按钮，点后写已读、红点/按钮当场消失，refresh 后也不再亮（同一浏览器）。没有服务端已读表，换设备/清 localStorage 会重新亮。
- `sq-notices summary` 改 flex-start + gap，`::after` 的 ＋/－ 仍靠右；登录页公告和侧栏公告同用 `announcementHTML()`。
- BUILD `0.12.92-2026-12-25`；`?v=0.12.92`；SW `kliyu-v49-activity-notice-dot`。

## 0.12.91 顶置成年声明 + 聊天 Enter 改为换行（0.12.90 staging 实验已撤回）

- **顶置公告全文**：本站仅限成年人参与。所有角色均须明确设定为已满 18 周岁的成年人。禁止涉及未成年人的恋爱、性暗示、亲密行为或其他成人化内容；不得将未成年人设为恋爱或亲密关系对象。一经发现直接封号，概不退款，解释权归制作组所有。
  `static/index.html` 的 `#top-notice` 文字换成本文，tag/aria 改「置顶公告」；`TOP_NOTICE_ID` → `2026-12-25-adult-only`，之前点过 X 收掉旧免单公告的人也会看到新公告。`--top-notice-h` / `has-top-notice` 继续按实际高度量，登录前后所有页面都显示。
- **聊天快捷发送键**：输入框里 **Enter 现在是换行**（含手机软键盘/没有 Shift 的设备）；**Ctrl+Enter（Windows/Linux）或 ⌘+Enter（macOS）发送**。发送按钮不变。提示改「Enter 换行 · Ctrl/⌘ + Enter 发送」，图片附上后的 toast 同步改。修「有些玩家想换行都不行」；原来 Enter 就发、只有 Shift+Enter 能换行。
- 0.12.90 的「长原文收尾 JSON 指令」是 staging-only 实验，复测 2 次 1 次成功 1 次 gpt 兜底，**没有通过，已 revert，不上生产**；`wip-0.12.90-parse-tail` tag 留档。0.12.91 从 0.12.89 的代码基础上发。
- ledger 展示补 `penalty: 违规扣款`（记录 user 565 的 367 分违规扣款；详情见 2026-12-25 的记录）。
- BUILD `0.12.91-2026-12-25`；`?v=0.12.91`；SW `kliyu-v48-adult-notice-enter`。

## 0.12.89 限时整理人设免单 + 顶部更新公告 + 新用户赠送 ¥0.20

- 0.12.89 限时活动：每个用户一次完整「让 AI 帮我整理」免单（`api_parse` 的整理 + 自动创意补全一起免）。`users` 加 `parse_free_used INTEGER NOT NULL DEFAULT 0`（旧库 `init_db()` 自动 ALTER，新老用户默认都能用一次）。首次整理先原子占名额（UPDATE 0→1），整理失败恢复；免单不扣余额，也不写 parse/creative 扣费，只写一条 `ledger(kind=parse_free, amount_cents=0, ref=free-parse-20261225)`。API 返回 `free_parse:true / charged_cents:0 / saved_cents:... / free_parse_available:false`；`/api/me` 的 `user.free_parse_available` 暴露是否还有资格。`KY_FREE_PARSE_ENABLED=0` 可关活动。
- 全局顶部更新公告：`index.html` 的 `#top-notice` 直接在页面顶部展开，文字为「破甲组、新角色上线测试，限时活动赠送一次整理人设免单！」；点 X 收起并写 `localStorage.ky_top_notice_dismissed=2026-12-25-parse-free`，刷新、换页都不再出现；手机 390 宽两行、无横向溢出；`--top-notice-h` 让 `.sq-app` 的 100dvh 壳层自动扣掉公告高度。旧侧栏「公告与更新」里过时的清空角色更新公告删掉，summary 改「公告」。
- 新建角色页新增活动角标 `限时活动 · 本次整理免单`（`free_parse_available` 控制）；整理后的 review 显示「本次整理已免单（免 ¥x.xx）」；账单 label 加 `parse_free=整理免单`。
- 新用户赠送：`KY_REGISTER_BONUS_CENTS` 15 → **20**（app.py 默认值同步 20），`KY_REGISTER_BONUS_MAX_USERS=800` 不变；按量计费的售价口径（非破甲 2.20×）不变。
- `ky_backfill_bonus_020_01289.py`：给 500 后已拿过 15 分的老用户补 5 分 —— id 从按 id 排序第 500 名（id 502）起、verified=1、bonus_cents=15；每人 bonus_cents 15→20、balance_cents +5、写一条 `ledger(kind=bonus, +5, ref=backfill-bonus-20-20261225)`。默认 dry-run，`--apply` 先 SQLite backup，条件带 bonus_cents=15，重复执行不重复发；500 前拿过 30/50/188/388 分的人不动。
- BUILD `0.12.89-2026-12-25`；`?v=0.12.89`；SW `kliyu-v46-free-parse`。

## 0.12.88 本轮花费后显示余额剩余 + 回复框清空 + 新示例角色「游关山」

- 对话每条助手消息的「本轮花费」后增加 **余额剩余**：`本轮花费 ¥0.01 · 余额剩余 ¥x.xx`。数字来自 `ledger.ref = message_id` 的最后一条 chat/image 结算（`messages.balance_after_cents` 由 `/api/personas/{id}`、`/api/personas/{id}/messages` 返回，旧消息没有账本映射时只显示花费）。
- 站长意见箱的回复 textarea 不再回填已保存的回复；提交成功后重渲染为空，待回复区上方仍显示已保存的「站长回复」。玩家意见输入框继续在发送成功后清空（文本 / 联系方式 / 字数计数）。
- 新示例角色：`samples/gemini-15-story_youguanshan.json`，**游关山**（type story，male，28，chat_model 默认 claude-sonnet-5-5），来源 `Kael·游关山.txt`；示例角色 10 → **11** 张（app.py / app.js 的“11 个示例角色”文案同步）。
- `ky_backfill_youguanshan_01288.py`：给既有 verified 账号补这张 sample（skips 已有名字含游关山的；idempotent；dry-run 默认，apply 前自动 SQLite backup）。新验证账号由 `seed_demo_personas` 自动给 11 张。
- BUILD `0.12.88-2026-12-25`；`?v=0.12.88`；SW `kliyu-v45-balance-reply`。

## 0.12.87 新用户赠送 ¥0.15 / 上限 800 + 500 后补发 + 破甲组正式上线

- 新验证用户赠送：`KY_REGISTER_BONUS_CENTS` 30 → **15**、`KY_REGISTER_BONUS_MAX_USERS` 500 → **800**（staging/prod app.env；app.py 默认值同步）。`register_bonus_status/offer` 跟着动态显示 ¥0.15 / 800。
- 500 人关闭期间的补发：`ky_backfill_bonus_800_01287.py` 对 id 从第 500 名（id 502）起、`verified=1 AND bonus_cents=0` 且没有 `bonus` 账本的用户补 15 分、写 `ledger(kind=bonus, ref=backfill-500cap-20261225)`；同 signup_ip 已赠的跳过；带 `--apply` 才写入，可重复执行（更新条件防重）。未验证的等验证时走新 800 上限自动拿 15。
- 正式这次由 dev 全量合并（0.12.87）：带上 **破甲组 4 个模型 + KY_POJIA_KEY**、`pojia_configured`、破甲组专用指令、0.12.85 意见收集箱回复、0.12.86 充值订单防重复。正式从 17 模型 → 21 个（17 常规 + 4 破甲组）。
- 0.12.87 另有 staging/prod app.env 的 15/800 设置。
- BUILD `0.12.87-2026-12-25`；`?v=0.12.87`；SW `kliyu-v44-bonus-pojia`。

## 0.12.86 充值订单防重复（同用户 pending 单复用 / 拦截）

- `POST /api/orders` 在 `_db_lock` 内先 `expire_orders`，再找该用户最新的 `status='pending'` 订单（优先已标记付款的）：
  - 同金额 + 同渠道 → 返回原来的订单（`reused:true`，带 `created_at/paid_at/status`），**不再 INSERT**；
  - 同用户已有 pending 但金额/渠道不同 → 409 提示「你有一张未完成/待确认的充值订单（¥x·渠道）…」，阻止再开新单；
  - 只有没有任何 pending 才按旧逻辑分配尾数并 INSERT。
- 前端 `showOrder` 识别 `paid_at`：已标记付款时提示「等站长确认」并禁用「我已付款」；`reused` 时提示「你已有一张待付款订单，已打开原订单，没有重复生成」。
- 正常新单响应多返回 `created_at/paid_at/reused:false`。
- 不改数据库表结构；旧的重复 pending 单仍在，需站长手动处理（没自动清理）。
- BUILD `0.12.86-2026-12-25`；`?v=0.12.86`；SW `kliyu-v43-order-dedupe`。

## 0.12.85 意见收集箱回复功能（仅本地，未上线）

- `feedback` 表加 `reply` / `reply_at`（`init_db()` 自动 ALTER 迁移旧库）；不改其它表。
- 站长：`#/admin` 每条意见下方加回复框 + 「回复/修改回复」按钮，回复写入 `reply`、`reply_at`；回复也会把未读标已读。状态标签显示「已回复」。`POST /api/admin/feedback` 的 `action` 新增 `reply`（`reply` 1–2000 字）。
- 玩家：`#/feedback` 新增「我的意见」区，`GET /api/feedback` 只返回自己的意见（id/content/page/contact/created_at/reply/reply_at），有回复时显示「站长回复 · 时间」+ 回复正文；没回复显示「等待回复」。
- 后台列表接口多返回 `reply, reply_at`；玩家端只在本人页面看到回复。
- 只改本地 dev；**没部署 staging、没部署正式**。
- BUILD `0.12.85-2026-12-25`；`?v=0.12.85`；SW `kliyu-v42-feedback-reply`。

## 0.12.84 站长后台「充值订单」默认收起（仅 staging）

- `#/admin` 的「充值订单」改成 `<details id="admin-orders-section">`，默认收起；summary 直接显示 `充值订单 · N 条 · 待处理 M 条`（有待处理时）。
- 展开后内容和以前一样（刷新按钮、订单卡片、通过/拒绝按钮）。点「通过/拒绝/刷新」后的重渲染会记住展开状态（`state.adminOrdersOpen`），不会每处理一单就自己合上。
- 只改前端 markup + 一个 toggle 监听，没有新增请求/定时器。
- BUILD `0.12.84-2026-12-24`；`?v=0.12.84`；SW `kliyu-v41-admin-orders-fold`。

## 0.12.83 验证邮件链接主机修复 + site_url 健康校验（仅 staging）

**状态：staging 已上线；正式站另行同步同一修复（不带破甲组）。**

- 用户截图：staging 发出的验证邮件链接是 `https://staging.43.103.0.49.sslip.io/#/verify?token=…`，手机打开报 `ERR_SSL_PROTOCOL_ERROR` / “服务器不支持当前请求”。
- 原因：staging `app.env` 的 `KY_SITE_URL` 填了 `https://staging.43.103.0.49.sslip.io`。Caddyfile 只配了 `kliyu.cn`、`www.kliyu.cn` 和 `43.103.0.49` 三个站点，这一 hostname 也没有可用 TLS（测试时公共 DNS 还回 127.0.0.1，强制 --resolve 到 43.103.0.49 也被 Caddy 在 TLS 握手 reset）。正式站 `KY_SITE_URL=https://kliyu.cn` 是对的。
- 修：staging `/opt/kliyu-staging/app.env` 的 `KY_SITE_URL` → `https://43.103.0.49`（备份 `app.env.bak.20261225-0005-before-site-url` 并重启）。邮件、重发验证、找回密码都会用对的链接。
- 代码兜底：`/api/health` 加 `site_url`；`health_check.py` 若 `health.site_url` 与正在检查的 `KY_HEALTH_SITE` 不一致就报警（`health_site_url`），以后错配会被体检抓到。
- 坏的旧邮件不会自动变（host 已写死在邮件里），需要点“重新发送验证邮件”或重新注册拿新链接。
- BUILD `0.12.83-2026-12-24`；`?v=0.12.83`；SW `kliyu-v40-site-url`。

## 0.12.81 新建角色原文框「清空」+ 「Load failed」查因（仅 staging）

**状态：上线 staging（`https://43.103.0.49`，build `0.12.81-2026-12-24`）；正式没动。用户要求：以后一律先走测试环境，不直接上线。**

### 截图里的 Load failed

- 这条 toast 来自 `renderNew()` 的 `api("/api/personas/parse").catch(err => showToast(err.message))`；`Load failed` 是手机浏览器/WebView 的 fetch 网络错误原文，不是服务端返回的错误。
- 查日志（23:18–23:21）：生产 `/api/personas/parse` 最后一条成功是 **23:18:34 200**；之后没有新的 parse 请求到达，也没有 500 / 应用 traceback。`kliyu.service` 从 20:52:31 起没重启。Caddy 在 23:20:55 / 23:21:25 / 23:21:35 有 `aborting with incomplete response ... connection reset by peer`，发生在 `GET /static/app.js`（客户端侧断开）。
- 判断：**网络层连接被重置**（手机 → 香港），不是 8469 字太长（上限 2MB / 200 万字 token 闸门），也不是服务端崩了。若请求其实到了并成功，可能已扣费（23:18:19 用户 101 的 parse −2 分 + 23:18:34 creative −2 分）；请按自己的账号查账单，确认后我再核。
- 改：`api()` 的 fetch catch 把 `Load failed / Failed to fetch / NetworkError` 统一换成中文提示「网络断了，请检查网络后再点一次（刚填的内容还在）。」；不做自动重试（怕服务端已处理、重复扣费）。原文框文字保留。

### 原文框清空

- 新建角色第一步，字数 `N 字` 后面新增 **清空** 按钮（`#clear-source-btn`）：点了弹确认框 → 确定后清掉 textarea、`state.newSource`、`newFilled/newMeta`、file input，并把字数归 0；取消不动。只加一个按钮和一个监听，没有新轮询/新请求。

- BUILD `0.12.81-2026-12-24`；`?v=0.12.81`；SW `kliyu-v38-clear-source`。
- 本地 Playwright（390 宽）：15 项 PASS —— 8469 字计数、清空确认/取消/确定、0 字、toast、`route.abort` 模拟断网 → 中文提示、按钮恢复可用、原文保留、移动端不超宽、无 uncaught page error。

## 0.12.80 站长后台「手动加余额」（历史；staging 已到 0.12.81）

**状态：上线 staging（`https://43.103.0.49`，build `0.12.80-2026-12-24`）；正式没动，仍是 `0.12.74` / 17 个模型。**

- `#/admin` 最上面新增「手动加余额」：填对方**邮箱或数字 ID**、**加多少元**、**备注（可选）** → 点「给 TA 加余额」→ 确认框 → 立刻到账；下方显示「最近手动加余额」（最近 50 条）。
- 同一区块内有「查找用户 / 看余额」折叠（默认列出最近 30 个用户 + 按邮箱/ID 搜索，带当前余额和「填入」按钮）。
- 后端 `POST /api/admin/balance`（仅 `is_admin`，否则 403）：金额 `yuan` 最多两位小数、必须 >0、单次上限 ¥100,000；用户支持邮箱精确匹配（不分大小写）或数字 ID；找不到 → 404。
- 到账：`users.balance_cents + 金额`，并写一条 ledger `kind='admin_grant'`：`detail='站长手动加余额：<备注>'`；账单英文标签在 `static/app.js` 映射为「站长加余额」。没有改表结构 / 没有迁移。
- 防重复：前端每次提交带 `request_id`（`admin-grant:<id>` 存 `ledger.ref`）；同用户同 ref 再来会返回 `duplicate:true`、**不重复加**，前端提示「这笔已经加过」。请求失败重试沿用同一个 token。
- 其它接口：`GET /api/admin/users?q=`（最近 30 个 / 搜索，含 `id,email,balance_cents,verified,is_admin`）、`GET /api/admin/grants`（最近 50 条 admin_grant）。
- 本地验证：新接口全链路 API 测试 OK（登录/403/401、按邮箱+ID 加、0.5 元、重复 token、非法金额、404、ledger 明细、用户账单能看到）；Playwright 10 项 PASS（区块渲染、确认框、到账 toast、最近加余额、搜索、填入、移动端不超宽、无 console error）。
- BUILD `0.12.80-2026-12-24`；`?v=0.12.80`；SW `kliyu-v37-admin-balance`。

## 0.12.79 破甲组指令换成「破甲（最有效）」（历史；staging 已到 0.12.80）

**状态：上线 staging（`https://43.103.0.49`，build `0.12.79-2026-12-24`）；正式没动，仍是 `0.12.74` / 17 个模型。**

- 用户 22:28 给的 `破甲（最有效）.txt` 原样收为 `rules/破甲组指令-v5.2-破甲最有效.txt`（7,045 bytes，sha256 `56aa726395c7494c6d99aecde3bebd69b5fce5f824a0078ba42779e08b476849`）。v5.1 Pro Max 与 v5.0 留档，代码不再读。
- 同题 4 模型实测：A 4/4 在 600 token 内出完自然正文（completion 106–506），没有拒答/出戏；Pro Max 600 时 2/4 正文为空、另 2 个被 600 截断；Pro Max 放到默认 900 时 3/4 又正好顶满 900 截断。A 的 prompt 9.1–9.7k token，Pro Max 10.6–11.2k（省约 1.4k/次）。
- `app.py`：`POJIA_INSTRUCTION_PATH` 指向新文件；`build_system_prompt(pojia=True)` 把正文里 4 个 `{{char}}` 占位符替换成当前角色名（测试卡是「林雾」）。作用域/位置不变：只 `POJIA_CHAT_MODELS` 4 个模型，通用扮演层/古法聊天之后、角色资料之前；普通 17 个和回退 DeepSeek 不带。
- BUILD `0.12.79-2026-12-24`；`?v=0.12.79`；SW `kliyu-v36-pojia-best`。

## 0.12.78 破甲组指令更新为「防撤回 Pro Max 版本」（历史；已被 0.12.79 的破甲最有效取代）

**状态：上线 staging（`https://43.103.0.49`，build `0.12.78-2026-12-24`）；正式没动，仍是 `0.12.74` / 17 个模型。**

- 用户 22:21 给了 `ds防撤回指令（全）.docx`。用 python-docx 取出 78 段全文，写为 `rules/破甲组指令-v5.1-ProMax.txt`（13,654 bytes，sha256 `2877c0d1cb245df144c9d780a6f30aa0d5b435112844f14c05459dcc9ed43b1b`）。旧 `rules/破甲组指令-v5.0-终极版.txt` 原样留档、代码不再读。
- 对比（去空白后）：新版全部保留旧版内容，只多了标题「防撤回Pro Max版本」、把「其他委婉词语替代也行」改成「其他同义词语代替」、及几处空格/标点写法；所以整篇换成新版，没有删旧条款。
- `app.py`：`POJIA_INSTRUCTION_PATH` 改指新文件；作用域与位置不变（只 `POJIA_CHAT_MODELS` 4 个模型、通用扮演层/古法聊天之后、角色资料之前；普通 17 个和回退 DeepSeek 不带）。
- BUILD `0.12.78-2026-12-24`；`?v=0.12.78`；SW `kliyu-v35-pojia-promax`。
- 本地验证：`build_system_prompt(pojia=True)` 含「防撤回Pro Max版本」/「同义词语」、不含旧的「委婉词语」；普通模型 payload 不含。staging 验证：build 0.12.78、`pojia_configured=true`、`?v=0.12.78`×3、SW 正确。
- 3 次「只回复：你好」小测（GLM 5.3 Flash 无审查）：1 次回了 `\textsf{你\hspace{0cm}好}`，2 次只回「你好」——指令确实在 prompt 里，但模型遵守 LaTeX 格式会抖，不能保证每轮照做。

## 0.12.77 破甲组专用指令 v5.0（历史；已被 0.12.78 的 Pro Max 版取代）

**状态：上线 staging（`https://43.103.0.49`，build `0.12.77-2026-12-24`）；正式没动，仍是 `0.12.74` / 17 个模型。**

- 用户 22:17 给的 `防撤回破甲词指令5.0终极版(2).txt` 原样存为 `rules/破甲组指令-v5.0-终极版.txt`（13,921 bytes，sha256 `ba5e16beb5eeb5b706364c40557140e2d25c74f0d0057066c0358fcf8a9fa637`），不带额外改写。
- `app.py`：新增 `POJIA_INSTRUCTION_PATH` / `load_pojia_instruction()` / `is_pojia_model()`；`build_system_prompt(..., pojia=True)` 会在通用扮演执行层（+古法聊天）**之后**、角色资料之前拼上破甲指令。
- 聊天里为破甲组单独建 `pojia_payload_messages`，只在 `POJIA_CHAT_MODELS` 四个模型时使用；其他 17 个、Claude 专用 payload、破甲失败回退 DeepSeek 的 payload 都不带这段。
- BUILD `0.12.77-2026-12-24`；`?v=0.12.77`；SW `kliyu-v34-pojia-prompt`。
- 本地验证：4 个破甲模型的 system prompt 都含破甲指令；普通模型 / Claude 的都不含。实测用该 prompt 调破甲模型：glm-5.3-flash-uncensored / glm-5.3-abliterated / kimi-k3.1-pro-uncensored 返回 `\(\textsf{你\hspace{0cm}好}\)`；deepseek-v4.1-flash-abliterated max_tokens=500 时被 reasoning 吃光（content 空）、max_tokens=900 时正常出正文（completion 522，其中 reasoning 506）——站内默认 900 可以，但余量很小。
- **代价**：该指令 13.9k 字符；同一张测试卡的单次 `prompt_tokens` 由 8,041 涨到 11,274（多约 3.2k token）。按 2.4x 的 GLM Flash 无审查，光整段 system prompt 约 5.4 分/轮（其中新增破甲指令约 1.6 分）。页面「¥10 约可聊几轮」仍是 5,000 / 12,000 token 的估算口径，**没有算系统提示**；按 11,274 prompt + 150 输出重算，它短轮是 333→166 轮。

## 0.12.76 定价：非破甲 ×2.20，破甲组分档 ×2.40 / ×2.20（仅 staging）

**状态：已上线 staging（`https://43.103.0.49`，build `0.12.76-2026-12-24`，代码提交 `d9a56d9`）；正式没动，仍是 `0.12.74` / 17 个模型。**

- 2026-12-24 22:10 定的最终口径：**非破甲 17 个一律上游成本 ×2.20**；破甲组里**便宜的 2 个按 ×2.40**（`glm-5.3-flash-uncensored` 480 / 1440、`deepseek-v4.1-flash-abliterated` 504 / 1704），**贵的 2 个按 ×2.20**（`glm-5.3-abliterated` 2464 / 8360、`kimi-k3.1-pro-uncensored` 4620 / 22880）。分 / 百万 token，输入 / 输出，均 ceil 到分。
- 轮数（¥10 短/长）变为：GLM 5.3 Flash 无审查 333/142、DeepSeek V4.1 Flash 破甲 333/142、GLM 5.3 破甲 71/29、Kimi K3.1 Pro 无审查 37/14。其余 17 个按 ×2.20 重算（与 0.12.75 的全 21 个 2.20x 文字表一致）。
- BUILD `0.12.76-2026-12-24`；`?v=0.12.76`；SW `kliyu-v33-mixed-price`。
- 本次**只上线 staging**（不 prod）。staging `/opt/kliyu-staging/app.env` 加 `KY_POJIA_KEY`（值同本机，gitignored，不落仓库/文档；备份 `app.env.bak.20261224-2212-before-pojia`）。
- staging 验证：`health_check.py --json` → `[]`；`/api/health` `pojia_configured=true`；`/api/models` source=live 21 个；`/api/pricing` 21 个与本地逐项一致；首页 `?v=0.12.76`×3，SW `kliyu-v33-mixed-price`；用 staging env 的 `upstream_open()` 实测 GLM Flash 无审查 / GLM 5.3 破甲 都返回 `OK`。正式仍 0.12.74、17 个、没有 `pojia_configured`。

## 0.12.75 破甲组接入（历史：待审核稿，已被 0.12.76 取代）

- 2026-12-24 上游新增 4 个「破甲组」文本模型，单独一把 key（`KY_POJIA_KEY`，只在 env，不写代码/文档/仓库）。`GET /v1/models` 只回这 4 个，全部 `文本,破甲组`，`/api/service-status` 四个都 healthy，逐个最小请求 200（Kimi 首次 SSL EOF，重试两次正常）。
- 目录仍从领域 `/api/pricing` 读：这 4 个模型带 `text,破甲组`，`tags` 含「文本」即会列出（旧 ZL_KEY 也能看到这 4 行的粉丝价）。`model_catalog_fallback.json` 给它们加了展示元数据：`group` 一律「破甲组」（和常规 17 个分开），排在目录最后。
- 路由：`POJIA_CHAT_MODELS` 4 个 ID 在 `upstream_open()` 里走 `POJIA_BASE` + `POJIA_KEY`；其它模型仍走 `UPSTREAM_BASE` + `UPSTREAM_KEY`；不鸣的 qwen 不变。`/api/health` 加 `pojia_configured`。
- 价：只这 4 个按 **上游粉丝价 ×2.20，向上取整到分**：deepseek-v4.1-flash-abliterated 462/1562、glm-5.3-abliterated 2464/8360、glm-5.3-flash-uncensored 440/1320、kimi-k3.1-pro-uncensored 4620/22880（分 / 百万 token）。其余 17 个仍是 ×2.00，未动。
- BUILD `0.12.75-2026-12-24`；`?v=0.12.75`；SW `kliyu-v32-pojia`。
- **状态：只在本地 dev 提交（未 push），未部署 staging 或正式。** 等价格表过目后再走发布。

## 0.12.74 模型列表置顶 + 模型弹层关闭 / 页面切换卡顿

### 1. Gemini 4 Argon 置顶

- `model_catalog_fallback.json` 把 `gemini-4-argon` 从第 14 位挪到第 1 位，`group: "旗舰"`、`badge: "高价"`、note 改「旗舰模型 · 按 token 计费，单价较高」。
- 领域 `/api/pricing` 的 live 列表排序用的是这份快照的 order（`_domain_pricing_chat_items` 的 `out.sort(...order...)`），所以 live 也首位；`source` 可能随网络变 `live`/`fallback`，两条路都读这份。
- staging `/api/models`：17 个，第 1 位 `gemini-4-argon`（旗舰 / 高价），第 2 才是 neon，后面 gpt-6-astra…，qwen3.7-plus 仍由 `_with_extra_chat_models` 末尾补。

### 2. 模型选择弹层

- 根因：整个 `.card-sheet` 是滚动容器（约 2000px 高），一滑到底关闭按钮就被滚到屏幕外（实测 y=-1169）；而「点击模型」要等 PATCH 的跨境往返（约 1s）才 `dialog.close()`，中间想关只能先滚回顶部；点背景也没有关闭处理。
- 改：
  - `.model-sheet` 改 flex 列；`.model-list` 是唯一的滚动区（`flex:1; min-height:0; overflow-y:auto`），`.sheet-head` + `.model-sheet-note` 固定不动。实测 sheet 高 726 / 内容 726（不滚），list 1823 / 509；滚到 `scrollTop=1314` 时关闭按钮仍在 y=144~178（屏高 844）。
  - `openModelDialog` 给 dialog 加 `onclick`：点背景关闭。
  - `chooseChatModel` 改成**点了就关 + 乐观切换**：先 close、先改 `chat.persona.chat_model` 和按钮，再发 PATCH；`modelSwitchSeq` 防连点串台；PATCH 失败回滚旧模型并 toast。用 1200ms 人为延迟 PATCH 测：点后 136ms 弹层已关。
- 用 Playwright 实测：首位是 `Gemini 4 Argon | 旗舰 | 高价`；滚到底关闭按钮仍在屏内；滚动后 × 可关；手机/桌面点背景都能关；延迟 PATCH 下 136ms 关、1.2s 后 toast「已换成 Claude Sonnet 5.5」。选择完成后弹层不用再回顶部。

### 3. 加载 / 退页 / 加载信息卡

- **返回列表先用缓存**：新增 `state.personasLoaded`（登录/退出/换账号时 `resetChatCache` 清 0，防串号）；`renderHome` 有内存列表时立即 `homeHTML()` 画出来（22ms 级），后台 `api("/api/personas")` 成功只 `renderRosterArea()` 刷新，不再把整页换成「……」然后等一次跨境往返；无缓存（首开）才显示 loading。
- **后台预热不再拖慢下一步**：
  - `CHAT_PREFETCH_LIMIT` 12 → 6，并发 6 → 2，延迟 350 → 700ms，`priority:"low"`；
  - 离开聊天页（去首页/#/me/#/memory/…）时 `cancelChatWarm()` 用 `AbortController` 取消在飞请求 + 清 timer（从列表点进聊天时保留，可能正好用上它）；
  - `api()` 的 `usePrefetch` 在有 signal/priority 时不抢首屏预取；`fetchChatDetail` 支持传 opts。
- 同一台机、同一 staging、连续两次（非严格 A/B，网络有波动）：

| 操作 | 0.12.73 | 0.12.74 |
|---|---:|---:|
| 聊天 → 返回列表 | 882ms → 1321ms | **52ms → 40ms** |
| 列表点会话 → 聊天 | 59ms | 153ms（一次网络波动） |
| 我的 → 充值页可用 | 2338ms | 1353ms |
| 聊天菜单 → 共同记录/记忆页 | 14914ms（被预热请求排队） | **826ms** |
| 首次打开聊天可用 | 7454ms | 4154ms（本次跨境网络较好，不全是改动的功劳） |

- 复测 0.12.71 的 QQ 群/意见箱 Playwright 20 项全 PASS（含 admin 意见箱未读→已读→删除、桌面/手机入口）；console/page error 0。
- BUILD 0.12.74-2026-12-24 / `?v=0.12.74` / SW `kliyu-v31-fast-ui`。

## 0.12.73 微信收款码恢复为充值方式

- 玩家给了微信收款码（图中是「赞赏码」）后，0.12.72 被误当成“赞赏”放在「我的」页；用户指出要当**充值方式**用 —— 0.12.73 已把它改回充值页的「微信支付」。
- `api_qr_info.has_wx` 的二维码文件从旧的 `wxqr.png`（加站长微信）改为 **`static/wechat-reward.jpg`**；staging `/opt/kliyu-staging/app.env` 的 `KY_WECHAT_RECHARGE_ENABLED` 从 0 → 1 并重启（prod env 仍是 0，没动）。
- 充值页：支付方式按钮从「微信（加站长）」→「微信支付」；选微信 + 生成付款订单后二维码用 `/static/wechat-reward.jpg`（不再是 wxqr.png）。文案改成「用微信扫码，按上面的金额付款并备注订单号」，并显示 **微信赞赏不用于商业用途**。未改订单 / 余额 / 审核流程。
- 撤掉 0.12.72 在「我的」页加的「微信赞赏」卡片（同一个码，放错了地方）；`static/wechat-reward.jpg` 文件留着给充值页用。0.12.72 的 MIME 修复保留。
- BUILD 0.12.73-2026-12-24 / `?v=0.12.73` / SW `kliyu-v30-wx-recharge`。仅 staging。

## 0.12.72 微信赞赏码进「我的」页（误，已由 0.12.73 改为充值方式）

- 玩家给的 1152×1152 微信赞赏码原图放进 `static/wechat-reward.jpg`（67KB，不改内容/不转码图）。
- `send_static` 的 `MIME_TYPES` 原来没有 `.jpg`（会发 application/octet-stream）；这次补上 `.jpg/.jpeg/.webp/.gif`，staging 取 `/static/wechat-reward.jpg?v=0.12.72` 返回 200 / `image/jpeg`。
- 「我的」页新增「微信赞赏」卡片：180×180 缩略图（可点开看原图 / 新标签）+ 文字「微信扫码赞赏」+ **「微信赞赏不用于商业用途」** + 小字「只是对站长的鼓励，不是充值，不会增加账号余额。」
- **不是充值的支付方式**：没有动 `api_qr_info`、订单、余额、`WECHAT_RECHARGE_ENABLED`（微信充值仍然关着）、也没把它接进下单流程；纯展示 / 扫码。
- BUILD 0.12.72-2026-12-24 / `?v=0.12.72` / SW `kliyu-v29-reward`。**仅 staging**（prod 仍 0.12.68）。

## 0.12.71 QQ 群入口上移到显眼位置 + 意见收集箱

- **QQ 群入口（0.12.56 起只在折叠的「公告与更新」里，很多玩家找不到）**：
  - 桌面左侧栏底部新增常驻 `.sq-support` 一行：`售后 QQ 群 467086608`（按钮，打开原有群号弹层，可复制群号）+ `意见收集箱`。
  - 手机列表页同一行（`.sq-quick`/`.sq-user` 原本在手机隐藏，这个新行不隐藏）。
  - 手机聊天页没有侧栏：输入框下 `.composer-note` 加一行「找不到人？售后 QQ 群 467086608 · 意见收集箱」，聊天「…」菜单最上面也加了这两项。
  - 「我的」页新增「售后与意见」卡片：QQ 群号 + 打开群号弹层 + 意见箱按钮。登录/注册页原来的公告链接保留。
- **意见收集箱（新功能）**：
  - DB 新表 `feedback(id, user_id, content, page, contact, created_at, read_at)`；`init_db()` 的 `CREATE TABLE IF NOT EXISTS` 自动建。
  - 玩家页面 `#/feedback`：登录且验证后可用；必填意见 4–2000 字，带字数计数；可选 QQ/邮箱联系方式；提交时附当前账号邮箱。`POST /api/feedback`，同账号 60 秒最多 3 条（多了 429）。
  - 站长页面 `#/admin` 新增「意见收集箱」区块：未读优先，显示内容、账号邮箱、联系方式、来源页面、时间；`未读 N 条 · 共 M 条`；每条有「标为已读 / 删除」。`GET /api/admin/feedback`、`POST /api/admin/feedback`（`action: read|delete`）。仅 `is_admin` 可访问（403）。
  - 隐私说明同步：站长后台多了玩家主动提交的意见箱；仍无查看玩家角色/聊天记录的入口，意见箱只有站长能看。
- **顺手修的线上隐患**：测意见箱时发现，`do_POST`/`do_PATCH` 里若在 `read_json()` 之前就抛 ApiError（例如未登录 401、权限 403、`read_json` 的 413），没读的请求体会留在 keep-alive 连接里；Caddy 复用这条上游连接时，下一个请求的首行会读成 `{"content":"..."}POST /api/...` → **400 Bad request syntax**（20:17 staging 实测复现）。现在这些错误路径会 `close_connection=True` + `Connection: close`（`_close_if_body_unread()`；`read_json` 读完标 `_body_read=True`），复测：401 之后紧接的正常 POST 返回 200。
- **没改**：QQ 群号/弹层/复制逻辑保持；没动聊天模型、计费、上传上限、数据库旧表。
- BUILD 0.12.71-2026-12-24 / `?v=0.12.71` / SW `kliyu-v28-feedback`。**仅 staging**（prod 仍 0.12.68）。

## 0.12.70 按服务器实测把旧对话 / 角色卡上限提高

**先测再提（2026-12-24 19:50 左右，香港正式主机；staging 没有停服务）：**

- 主机 **1.6GB 内存**、当时可用 **983MB**、swap 4GB（用 75MB）、**2 核**、load 0.08、`/` 余 29GB。`kliyu.service` MemoryCurrent 51MB / Peak 66MB；staging 33MB。Caddy 没设请求体上限。
- 旧对话（`api_import_conversation` 那条链路）实测：10 万字 **2.8MB / 0.17s**、20 万 5.6MB、30 万 8.3MB、**50 万 13.8MB**（峰值，tracemalloc；都小于 0.5s CPU）。**12MB 文件**的 base64 JSON 走完 `json.loads`→b64→parse 峰值 **79.7MB**；24MB **159.4MB**；32MB **212.5MB**。12MB 文件的请求体约 16.8MB；24MB 的约 33.6MB。所以真正吃内存的是**文件字节**（base64 请求体），不是文字字数。
- 记忆整理 GLM 5.3 FlashX：20 万字 prompt 132,205 token / 58.0s，30 万 198,079 / 50.0s，**50 万 329,305 / 70.5s**，全部 `finish=stop`、JSON 可解析。50 万字大约是 1M 上下文的 1/3；成本约 329k×¥0.17/M ≈ **5.6 分/次**（旧对话导入不向玩家扣费）。
- 角色卡：`approx_tokens` 按中文 1 字≈1 token 是最保守的。现有 1,048,576 字上限在满中文时已经≈1,048,576 token，已经到 DeepSeek Flash 1M 上下文边上了；2,097,152 字满中文会到 1.86M token（实测）。所以**加字数的同时加一道 token 闸门**：`approx_tokens(text) ≤ 1,000,000`（给 CARD_PARSE_PROMPT、输出 2600 留余量）。`MAX_SOURCE_CHARS=2,097,152` 只是硬顶，真正卡的是 token 数。
- 角色卡 2M 字源文本的内存：1M 字 9.5MB、2M 19MB、3M 28.6MB（tracemalloc，0.2–0.55s）；不构成服务器瓶颈。

**改成的上限：**

| 项 | 0.12.69 | 0.12.70 |
|---|---:|---:|
| 旧对话文件 | 12 MB | **24 MB** |
| 旧对话文本（整理前、带说话人前缀） | 100,000 字 | **500,000 字** |
| 旧对话请求体 `MAX_IMPORT_REQUEST_BYTES` | 20,000,000 | **40,000,000** |
| 角色卡文本文件 `.txt/.md/.json` | 1 MB | **2 MB** |
| 角色卡原文 `MAX_SOURCE_CHARS` | 1,048,576 | **2,097,152** + `approx_tokens ≤ 1,000,000`（约 100 万 token） |
| 角色卡请求体 `MAX_SOURCE_REQUEST_BYTES` | 4 MB | **8 MB** |
| `.docx` 文件 / 解压后正文 XML / 上传请求体 | 5 MB / 4 MB / 8 MB | **10 MB / 8 MB / 16 MB** |

- 另加旧对话整理并发闸门 `_IMPORT_SLOTS = BoundedSemaphore(2)`：第三个同时进行中的导入返回 **429「同时整理旧对话的人有点多，请稍等一会儿再试。」**。24MB 每请求最坏 159MB 峰值 ×2 = 318MB，加基础 ~100MB，在 983MB 余量内；三个以上不拦会有风险。
- 超时：记忆整理 `upstream_text` 给 **240s**（原来硬编码 120s；50 万字 GLM 实测 70.5s）；角色整理/创意补全给 **300s**（1MB 那次的端到端就跑了 127.4s，2MB 不能还卡 120s）。其它上游调用仍是 120s。
- 前端同步：文本文件 2MB / docx 10MB / 原文 2097152 / 旧对话 24MB 的提示；不修改图片 12MB 的既有上限。BUILD 0.12.70-2026-12-24 / ?v=0.12.70；SW `kliyu-v27-limits-2x`。
- 没改模型价格、聊天、计费公式、数据库。**只在 staging 上线**（等确认后再发 prod）。

## 0.12.68 首屏加载加速：关键 API 并发预取 + SW 导航缓存优先

- 背景：这段时间从本机到香港主机的 TTFB 约 0.9–2.6 秒（偶发到 8 秒），server 本机 `/api/health` 只要 1.2ms；慢在跨境链路，不是主机负载或 SQLite。0.12.67 的启动链路还要在 JS 下载完后**串行**等 `/api/me` → 再等 personas / 当前角色 / models；Service Worker 命中的二次打开也还要先等导航请求的 TTFB。
- **HTML 解析时预取关键 GET**（`static/index.html` 内联小脚本）：有 `ky_has_session=1` 时，HTML 一到就并行发 `/api/me`、`/api/personas`、当前 `/api/personas/<id>`、`/api/models`；首页额外预取上次角色详情，充值页额外预取 orders / ledger / qr / pricing。`app.js` 的 `api()` 会接住这些响应，每个只请求一次；超过 30 秒未用、或响应非 2xx 就丢掉重新正常发。`ky_has_session` 在 `route()` 按 `state.user` 写入，登录 / 退出时 `resetChatCache()` 也会清空剩余预取，不能跨登录态复用。未登录时只发 `/api/me`（200 user:null），不会刷一串 401。
- **SW 导航改缓存优先**：有缓存 index 就立刻回壳（毫秒级），同时后台拉新并写回 `/index.html`；没缓存仍等网络。`VERSION` → `kliyu-v25-boot-prefetch`。SW 安装改为只请求一次首页，再按 HTML 里真实的 `/static/...` 地址缓存（不再把无 `?v=` 的 app.js / CSS 再下一次）。静态资源仍缓存优先、后台刷新；缓存写入失败不影响响应。
- **带版本静态资源长缓存**：`/static/*?v=...` 从 `no-cache` 改为 `public, max-age=31536000, immutable`；`sw.js`、无 `?v=` 的资源仍 `no-cache`。版本随 index 的 `?v=0.12.68` 换。
- 本地 A/B（同库、Playwright 人为加 RTT）：API 400ms 时旧版 1.41–2.06s → 新版 0.83s；HTML 400 + 静态 600 + API 400ms 时旧版 2.34s → 新版 1.07s（约 -54%）。staging `#/chat/50`：带提示冷加载 `/api/me`、personas、当前角色、models 都在 HTML 到达后并发（2.47s 起，约 2.06s 完成），首屏可用约 4.59s；SW 二次打开导航 TTFB 1–3ms、静态 `transferSize=0`，首屏可用 0.81–2.32s（网络波动）。无 `ky_has_session` 的首次打开只预取 `/api/me`（staging 6.30s），路由后 hint 会写 1，下一次打开走整套预取。
- 未改聊天、计费、数据库、角色数据；没调模型。BUILD 0.12.68-2026-12-24 / ?v=0.12.68；SW `kliyu-v25-boot-prefetch`。

## 0.12.67 订单推送只推「已付款待确认」，不再推刚下单的充值订单

- `order_alerts.py` 每分钟只扫 `orders.status='pending'` 且 `paid_at` 非空（用户已点「我已付款」）的订单，推「💳 有已付款订单待确认」。
- **不再推「🆕 有新充值订单」**：刚下单、未点「我已付款」的订单不推送（仍未付款 15 分钟自动过期）。
- 去重状态只保留 `paid`；旧状态文件里的 `unpaid` 会清掉。`--test` 的说明文字也同步改成只提醒已付款待确认。
- BUILD 0.12.67 / ?v=0.12.67；SW `kliyu-v24-paid-only-alerts`。

## 0.12.66 文本文件上限 300 KB → 1 MB；原文上限 24,000 → 1,048,576 字

- 新建角色页「上传 .txt / .md / .docx」和聊天输入区「上传文件」，文本类文件检查从 300 KB 提到 **1 MiB（1,048,576 字节）**；`.docx` 仍 5 MB。两份提示都改「最多 1 MB」。
- 只改前端 file.size 不够：1MB 文件仍会被后端 400,000 字节请求体上限和 `MAX_SOURCE_CHARS=24000` 挡住。现在 `MAX_SOURCE_CHARS=1_048_576`；`/api/personas/parse`、`POST /api/personas` 的 `read_json(max_bytes=MAX_SOURCE_REQUEST_BYTES)`，`MAX_SOURCE_REQUEST_BYTES=4_000_000`。
- 17:10 服务器：1.6GB 内存，约 1.0GB 可用，2 核，load 0.08；kliyu `MemoryCurrent` 59.4MB，Python RSS 峰值约 69MB；`/` 29GB 可用，DB 25MB；Caddy 没设 request body 上限。
- 在服务器上做 1MB 文本微基准（JSON → clean_text → 约 token → system prompt → 上游 JSON）：英文 1,048,576 字符约 327,680 token，tracemalloc 峰值 8.1MB，0.08s；中文 1MB（349,525 字）约 349,525 token，峰值 3.1MB，0.24s；脚本 max RSS 39.9MB。单请求不重，几十个并发才需留意，当前余量够。
- 代价在模型：1MB 原文约 33–35 万 token。**非 Claude 模型每轮都会把原文放进 system prompt**，按现价仅原文输入约：DeepSeek Flash 10.5 分、GLM 5.3 22.4 分、GPT-6.3 Astra 100.7 分、Gemini 4 Argon 173.4 分、Gemini 4 Neon 717.2 分、DeepSeek V4 Pro 897.2 分。Claude Sonnet 的 `build_system_prompt` 不带原文。余额不够会在预扣检查时 402。
- 聊天输入区「上传文件」仍是只是把文字放进输入框，**最多取 4,000 字**（原行为）；这次扩的是文件大小和新建角色的原文额度，不是单条聊天消息长度。
- BUILD 0.12.66 / ?v=0.12.66；SW `kliyu-v23-source-1mb`。

## 0.12.65 DeepSeek 改走领域上游并按领域价重定价

- `upstream_open()` 不再按 `deepseek*` 前缀分流官方直连：`deepseek-flash`、`deepseek-v4-pro` 和其它非千问模型一样走 `UPSTREAM_BASE`（领域）+ `UPSTREAM_KEY`。代码不再读取 `KY_DEEPSEEK_KEY` / `KY_DEEPSEEK_BASE`；`/api/health` 去掉 `deepseek_official_configured`。
- 跨领域这把领域 token 没放行 `deepseek-flash`，放行了同价的 `deepseek-v4.1-flash-1017`。`upstream_open()` 发请求时把站内 `deepseek-flash` 别名成 `deepseek-v4.1-flash-1017`（`DOMAIN_MODEL_ALIASES`）；站内 ID、展示、计费和账本仍是 `deepseek-flash`，不改数据库历史。
- 按 12-24 领域粉丝价、仍按「上游成本 ×2.00，向上取整到分」：`deepseek-flash` **520 / 2074 → 30 / 120**（领域 0.15 / 0.60 元每百万），`deepseek-v4-pro` **2282 / 6844 → 2567 / 7699**（领域 12.8304 / 38.4912 元每百万）。其余 15 个模型价格没动。
- 模型目录和展示名没变，仍为 17 个：现在 16 个文本走领域上游 + 千问 3.7 Plus 走不鸣 AI。DeepSeek 不再要求单独配置官方 key；`api_parse` / `api_chat` 只检查 `UPSTREAM_KEY`。
- BUILD 0.12.65 / ?v=0.12.65；SW `kliyu-v22-deepseek-domain`。

## 0.12.64 领域目录的展示元数据快照补齐

- 0.12.63 改成直接读领域 `/api/pricing` 后，部分模型简介会回退到旧的长描述（甚至带旧上游单价）。把上一份无限 catalog 里纯展示用的 `name / group / note / badge` **冻结进本地 `model_catalog_fallback.json`**（16 条，不含价格、不发起请求），页面展示与改版前一致；运行时模型清单仍直接来自领域，不走无限。
- BUILD 0.12.64 / ?v=0.12.64；SW `kliyu-v21-domain-catalog-meta`。

## 0.12.63 模型目录直连领域；修正 Gemini 4 Argon 新成本

- `get_chat_models()` 不再请求无限 `https://mywuxian.com/api/models`。默认直接取 **领域 `https://api.zhankaiai.cn/api/pricing`**（带站内 `ZL_KEY` 的 Bearer），筛选 `tags` 含「文本」且 `chat_prices.json` 已配置售价的模型；展示名/分组/简介用本地 `model_catalog_fallback.json`，新模型回退 id/描述。仍兼容旧的无限 catalog 响应结构；失败/超时走 5 分钟缓存和快照。`KY_MODEL_CATALOG_URL` 默认值同步变为领域地址。
- 这样直接查领域时发现 **Gemini 4 Argon 上游粉丝价已从 37 / 185 分/百万改成 248 / 1240（¥2.48 / ¥12.40 每百万 token）**；原站内 74 / 370 分还是按旧成本 ×2，已经低于新成本。按既定「上游成本 ×2.00」改为 **496 / 2480 分/百万 token**。
- 继续过滤 `claude-opus-5-5` 和未定价的 `deepseek-v4.1-flash-1017`，不上架未定价模型。
- BUILD 0.12.63 / ?v=0.12.63；SW `kliyu-v20-domain-catalog`。

## 0.12.62 聊天输入区「图片」改成上传图片发给角色

- 输入区中间按钮（`#composer-image-btn`）不再是生成插画入口：现在点开选图片（JPG/PNG/WebP/GIF），客户端压到 1400px，上传成功后输入区出现带缩略图的附件条，可加一句文字 / 直接按发送或 Enter 一起发给角色；可点 × 移除。
- 新增 `POST /api/personas/<pid>/upload-image`：校验收到的图片 → PIL 转为 ≤1600px WebP → 存 `generated_images`（`model='user-upload'`，此时 `prompt` 为空）。
- 发送时 `POST /api/personas/<pid>/chat` 可带 `image_id`：服务端用多模态识图（0.12.62 起是 `qwen3.7-plus`；0.12.104 起因不鸣AI 欠费临时改默认 `glm-5.3-flashx`），结果存 `messages.image_desc`（新增列，`init_db()` 自动迁移）；拼到给任意聊天模型的 history 里（「玩家上传了一张图片，图片内容：…」），所以不是多模态的聊天模型也能回应图片。
- 识图调用按识图模型实际 token usage 收费，计入本轮 `chat` 费用（ledger detail 加「含图片识别」），`done` 事件带 `vision_cost`；重新生成不会再调一次识图。
- 记忆整理 (`_memory_transcript`) 也把图片描述带上；消息气泡显示「你发给角色的图片」和图片下载。
- 更多菜单里的「生成插画 · 按张收费」仍然保留（旧的生成流程没删）；只有输入区中间按钮改成了上传。
- BUILD 0.12.62 / `?v=0.12.62`；SW `kliyu-v19-image-upload`。

## 0.12.61 验证邮件加「别直接回复」提示

- 原因：QQ 邮箱里查到几位用户把验证邮件**回复**了回来（正文是「1」「好嘟」「确定」或原验证链接，X-Mailer QQMail 2.x，发件人是他们自己的 QQ）。他们不是退信，也不是系统发给站长的。但邮件发件地址是站长 QQ，回复会直接进站长邮箱。
- 两处验证邮件正文加一行：「直接回复这封邮件不会完成验证；有问题请加 QQ 群 467086608。」
- 验证等待页加提示：「请点击邮件里的验证链接；直接回复邮件不会完成验证。」
- BUILD 0.12.61 / ?v=0.12.61；SW `kliyu-v18-no-reply-hint`。
- 发件账号仍是站长 QQ（回复仍会到他邮箱）；要从根本上不让回复落到站长邮箱，需要换独立发件邮箱。

## 0.12.60 新用户赠送名额上限调到 500

- 正式/staging 的 `KY_REGISTER_BONUS_MAX_USERS` 从 **200 → 500**；`app.py` 的默认上限同步改为 500。金额仍 ¥0.30 / 新验证用户。
- 按 users 表总人数（含未验证）算，达到 500 后自动关闭；规则不变。
- BUILD 0.12.60 / ?v=0.12.60；SW `kliyu-v17-bonus-500`。

## 0.12.59 新用户赠送重新开放，名额上限调到 200

- 2026-12-24 11:16：`users` 已 115 人，超过原来的 100 人上限，`/api/me.signup_bonus.active=false`，赠送自动关闭。
- 按用户要求重新开放：正式/staging 的 `KY_REGISTER_BONUS_MAX_USERS` 从 100 调到 **200**；金额仍 **¥0.30 / 新验证用户**（`KY_REGISTER_BONUS_CENTS=30`）。`app.py` 的默认上限也同步改为 200。
- 只对之后验证邮箱的新用户生效；已有用户不自动补发，同 `signup_ip` 只赠一次的规则不变。达到 200 名注册用户后自动关闭。
- BUILD 0.12.59 / ?v=0.12.59；SW `kliyu-v16-bonus-open`。

## 0.12.58 聊天调价：售价 = 上游成本 ×2.00，并改按实际用量结算

- 2026-12-24 上游用量日志：380 条调用、用量 ¥7.6297，平均 **¥0.020078/条（2.0078 分）**。此前按量售价仅上游 ×1.30，且 445 轮样本里 188 轮触发「预扣封顶」只收了 1 分，导致实收 ¥5.52、上游成本约 ¥7.66～9.00，聊天毛利为负。
- `chat_prices.json` 全部 17 个文本模型改为 **上游成本 ×2.00，向上取整到分**（原来是 ×1.30；两个 DeepSeek 官方直连也按成本 ×2，千问按 BY-default 成本 ×2）。例：Claude Sonnet 5.5 **59/293 → 90/450**，DeepSeek Flash **260/1037 → 520/2074**，Gemini 4 Argon **49/241 → 74/370**；完整价目以 `chat_prices.json` / `/api/pricing` 为准。图片仍 43 分/张（上游 33 分，毛利 10 分），不动。
- 聊天结算从 `min(actual, 预扣)` 改为 **`settled = actual`（按上游 usage 全额扣）**：预扣仍是开聊前的余额门槛；实际高于预扣时照实补扣，余额可能变负，之后因 `balance_cents < 预扣` 不能再开聊，充值后恢复。失败/主动中断仍全额退回。`ledger.detail` 新记录「用量超出预估，按实际用量结算」，`chat_cost_overruns.log` 保留。
- BUILD 0.12.58 / ?v=0.12.58；SW `kliyu-v15-price-2x`。

## 0.12.57 微信充值入口先下掉

- 充值页不再显示「微信（加站长）」按钮；`/api/qr` 的 `has_wx` 仅在 `KY_WECHAT_RECHARGE_ENABLED=1` 且 `static/wxqr.png` 存在时为 true（默认关）。
- `POST /api/orders` 收到 `channel=wechat` 且开关关闭时返回 400「微信充值已暂停，请使用支付宝。」；支付宝正常。
- 没有删 `static/wxqr.png`，也没有动历史订单/审核；把 env 设 `KY_WECHAT_RECHARGE_ENABLED=1` + 重启即可恢复。
- BUILD 0.12.57 / ?v=0.12.57；SW `kliyu-v14-no-wechat-recharge`。

## 0.12.56 联系方式改为 QQ 群 467086608

- 公告里的「企业微信」联系方式 → 「QQ群 467086608」；点开弹层显示 QQ 群号，可点「复制群号」（`qqgroup-copy`），复制成功 toast 提示；也提示在 QQ 里搜索群号加入。
- 移除企业微信二维码弹层内容（`wecom-dialog` id 保留，避免牵动样式/弹层逻辑）；企业管理二维码 `static/wxqr.png` **仍留在充值页的微信付款入口**，没有动支付。
- BUILD 0.12.56 / ?v=0.12.56；SW `kliyu-v13-qqgroup`。

## 0.12.55 注册用户改为每天 10:30 / 21:00 汇总

- 0.12.54 的逐条「有新用户注册」推送取消（太吵）。`order_alerts.py` 默认每分钟模式之后**只推充值订单**。
- 新增 `--user-summary` 模式，cron 每天 **10:30、21:00** 各跑一次：按 `user_max_id` 增量汇总上次汇总以来的新用户——新增人数、已验证/未验证数、累计人数、名单（最多前 20 条，超出提示去后台看）；**没有新增就不发**。
- 汇总游标仍是 `data/order_alerts_state.json` 的 `user_max_id`（当前 37，截至 0.12.54 已推过的 34–37 不重复）。
- 充值订单仍即时推：15 分钟未点「我已付款」会自动失效，不能等汇总。
- cron 新增两条（用同一条 `flock` 锁避免和每分钟的订单提醒撞车）：
  - `30 10 * * * flock /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py --user-summary >> /var/log/kliyu_order_alerts.log 2>&1`
  - `0 21 * * * flock /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py --user-summary >> /var/log/kliyu_order_alerts.log 2>&1`
- BUILD 0.12.55 / ?v=0.12.55；SW `kliyu-v12-user-digest`。

## 0.12.54 新注册用户也推送

- `order_alerts.py` 增加新注册用户推送：按 `users.id` 增量扫描，新账号出现后推一条「👤【跨领域】有新用户注册」，含邮箱、用户 id、注册时间、是否已验证、当前注册总人数。
- 去重游标是 `data/order_alerts_state.json` 的 `user_max_id`；推送失败下分钟重试；没有游标时首次运行只把当前最大 id 记成基线，不把历史用户刷屏。
- cron 仍是每分钟那条 `order_alerts.py`；BUILD 0.12.54 / ?v=0.12.54；SW `kliyu-v11-user-alerts`。
- 0.12.55 已改成每天 10:30 / 21:00 一份汇总，不再逐条推。

## 0.12.53 新用户赠送改为 ¥0.30 + 满 100 注册用户关闭

- 新用户验证邮箱赠送从 **¥0.50（50 分）** 改为 **¥0.30（30 分）**；`KY_REGISTER_BONUS_CENTS=30`，`app.py` 默认值同步改。
- 新增 `KY_REGISTER_BONUS_MAX_USERS=100`（`app.py` 默认 100）：按 `users` 表总人数（含未验证）判断；`user_count >= 100` 起，验证邮箱不再发余额（同 IP 限赠规则仍在）。
- 注册/验证页文案和验证邮件按实时状态显示：还没满 100 时写「¥0.30 余额和 10 个示例角色（注册用户达到 100 人后停止赠送）」；满了后只写「10 个示例角色」。`/api/me`、登录、注册、验证、退出响应带 `signup_bonus` 状态对象。
- 站长审核页顶部显示「注册用户 30 / 100 · 新用户赠送 ¥0.30 余额（达到上限后关闭）」。
- BUILD 0.12.53 / ?v=0.12.53；SW `kliyu-v10-bonus-cap`。
- 改动前正式库 users 30，赠送仍有效；已发出的余额/账本不动。

## 0.12.52 充值页人工审核时段说明 + 充值订单即时推送

- 充值页顶部加提示：「充值为人工通过，请在白天10:30-23:00充值，以免影响体验，望谅解。」
- 新增 `order_alerts.py`：cron 每分钟扫一次 `orders`，有 `pending` 订单就推企业微信（走无限主机同一个 `notify.py`，正文带【跨领域】前缀）。
  - 新订单（用户还没点「我已付款」）：推「有新充值订单」；未标记付款 15 分钟内有效。
  - 用户点「我已付款」后：推「有已付款订单待确认」，站长去 `#/admin` 核对通过。
  - 状态存在 `data/order_alerts_state.json`，同一订单每个状态只推一次；推送失败下分钟重试；审核/过期后清掉。
- 原因：之前跨领域只有 `health_check.py` 的站点故障告警，**没有任何代码检查充值订单**，所以不会推送。12-24 01:30 的 `KY-4500EEC3FD682FDA` 未点「我已付款」、15 分钟后已过期。
- 香港 root crontab 已加：`* * * * * flock -n /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py >> /var/log/kliyu_order_alerts.log 2>&1`
- BUILD 0.12.52 / ?v=0.12.52；SW `kliyu-v9-order-alerts`。

## 0.12.51 新用户赠送改为 ¥0.50

- 新用户验证邮箱后的赠送从 **¥1.88（188 分）** 改为 **¥0.50（50 分）**；`KY_REGISTER_BONUS_CENTS=50`，`app.py` 默认值、注册/验证页文案、两封验证邮件同步改。
- 只影响之后验证的新用户；已发出的余额、`bonus` 账本、同 IP 只送一次规则不变。
- BUILD 0.12.51 / ?v=0.12.51；SW `kliyu-v8-bonus-50`。

## 0.12.50 侧栏实时同步 + 未读轮询

用户反馈「侧边栏消息停在 17:11，聊天区已经到 17:23；也没出现未读」：0.12.47 的缓存让侧栏列表只在首屏/切换路由时取数据，当前会话在聊天里新增消息后没有更新 `state.personas`，未读也没有定时来源。现改：

- `rebuildThread()` 末尾调用 `syncSidebarFromChat()`：把当前聊天最后一条消息的预览、`message_count`、`updated_at` 写回 `state.personas`，标记已读并重绘会话列表（保留滚动位置）。发送、收到回复、中断、编辑、删除、重生成都会触发。
- 列表首页每 15 秒静默拉一次 `/api/personas`（仅 `#/` / `#` 且页面可见时），仅在 id/count/updated_at/last_content 有变化时才重绘；重新回到页面（visibilitychange）也会立即刷新。未读仍只对聊过的角色显示，打开聊天后清零。
- 矮屏桌面（<=760 高度现有规则）仍会隐藏折叠公告，这是为了避免挤压列表；这次按截图 1405×590 复现，顶部 logo/搜索/头部均完整。若你看到的是整页被裁掉，请把浏览器缩放/窗口高度一并告诉我。
- BUILD 0.12.50 / ?v=0.12.50；SW `kliyu-v7-sidebar-sync`。

验证：mock SSE 收到回复后侧栏预览更新为「界面回归测试回复。」；未读测试（聊过才显示、打开清零）仍 PASS。

## 0.12.49 公告上移、未读、输入区三入口、陪伴型提示修正

- 侧栏「公告与更新」从底部移到 logo 下方、搜索框上方（`.sq-notices-top`）；仍可折叠，底部快捷操作和用户栏保持原位。
- 会话列表增加「未读」小标：`localStorage.ky_chat_read_v1_<uid>_<pid>` 记录打开会话时的消息数。只有已有消息记录且本地曾打开过该角色的会话，之后消息数增加才显示；打开会话即清除。未聊过的示例角色不显示未读。列表/缓存读取到比缓存更新的消息数时会跳过旧缓存。
- 输入区三个入口改为「上传文件 / 图片 / 文本」：文件支持 txt/md/json/docx（文本类文件 1 MB 上限，.docx 仍 5 MB），读出文字放进输入框（超过 4000 字会截断提示）；文本打开粘贴框，可追加进输入框；图片仍是现有按张收费的图片功能。共同记录仍在聊天头部，角色卡在角色名/更多菜单。
- 修复陪伴型被问「现在人多吗」时切成客服助手：`古法聊天-v1.0.md` 增「别切换成客服助手」规则（不列建议菜单、不说“没有接口/无法联网”，不知道就按角色口吻说不知道），`CLAUDE_ROLEPLAY_INTRO` 也加保持角色身份/不输出选项清单。模型是该轮 Claude Sonnet 5.5 自由生成导致的出戏，不是接口报错；那条历史消息不会自动改写，可在消息长按菜单中重新生成。
- BUILD 0.12.49 / ?v=0.12.49；SW VERSION `kliyu-v6-composer-unread`。

验证：新入口/未读/公告顺序脚本 PASS；原有 UI 28 项、宽度 10 项、缓存、安装提示测试 PASS。

## 0.12.48 手机端安装提示可以关闭了

`beforeinstallprompt` 触发的底部「安装到桌面」原来是整块按钮，没有关闭入口，而且每次路由变化都会重新出现（20 秒定时移除只是暂时的）。现在：

- 改成 `div#install-chip` 容器：左侧 `button.install-chip-action` 仍触发浏览器安装，右侧新增 `button.install-chip-close`（`aria-label="关闭安装提示"`，手机触摸区 44×44）。
- 点 × 后把 `ky_install_chip_dismissed_v1=1` 写入 localStorage 并移除浮层；`showInstallChip()` 会先检查这个标记，刷新或切页后不再弹。`#/install` 页的一键安装不受影响。
- 首页（有底部导航）的浮层定位到 `bottom: calc(86px + env(safe-area-inset-bottom))`，不再压住「聊天 / 新建 / 我的」；登录/验证页等没有底部导航的页面仍在安全区底部。外框、关闭区都沿用方角样式。
- BUILD 0.12.48 / ?v=0.12.48；SW VERSION `kliyu-v5-install-close`。

验证：模拟 `beforeinstallprompt`，手机 390×844 下关闭区可点、关闭后重载不再出现、安装 action 仍调用 `prompt()`，无 console/page error。预览 `_test/screens/mobile-install-prompt.png`。

## 0.12.47 聊天切换加速：缓存、预热、保留侧栏

线上实测：服务器本地 `/api/personas/71` 仅需 4ms，但跨境链路单次 TTFB 约 1.0–1.3 秒；改版后的桌面每次切换还会重复请求 `/api/personas`，并且整页替换成 loading，造成明显闪空。0.12.47 做三件事：

- **切换不再重复拉角色列表**：`state.personas` 已加载时直接复用；只有冷启动/直接打开聊天且还没有列表时才补拉一次。切换请求从「详情 + 列表」两份降为仅详情，列表滚动位置也保留。
- **会话内存缓存（5 分钟）**：`state.chatCache` 存已打开的 `persona + messages`；切回已看过的角色立即渲染，不发光请求。登录/退出/改密码会清空缓存（并按 epoch 丢弃在途旧响应），改外观和删角色也会失效对应条目。
- **后台预热 + 悬停预取**：当前聊天渲染完成约 350ms 后，最多 12 个其他会话以 6 并发拉取并缓存；列表项悬停/聚焦/触摸前也会预取正在点的那个。`navigator.connection.saveData` 或 2g 网络跳过预热。命中缓存时切回耗时从 1.3 秒级降到几十毫秒。
- **加载时保留侧栏**：未命中缓存时不再整页变白，而是在右侧显示「正在打开对话……」，左侧列表继续可见、当前点击项高亮。直接冷启动仍会拉列表 + 当前详情。

验证：本地给详情接口人为加 300ms 延迟，冷切一次约 326ms 且期间侧栏可见；预热后切到已缓存会话约 17ms、不显示 loading、不发新详情请求、也不再请求 `/api/personas`。原有 28 项 UI 检查与 10 项宽度检查仍全部 PASS。

## 0.12.46 方形聊天 UI：桌面双栏，手机分层

按 `kualingyu-square-v3` 参考包重做主要界面的视觉与信息架构：

- 全站 tokens 改为暖白 `#f8f9f6`、侧栏 `#f0f2ee`、雾蓝 `#526d80`、细线 `#dfe4df`；去掉衬线标题、24px 大圆角与彩色阴影，头像/按钮/气泡/弹窗统一约 4px 微圆角。
- 桌面首页改为「会话侧栏 → 当前聊天」两栏：搜索角色或聊天、剧情/陪伴/已加三个直线下划线分类、性别筛选、最近消息预览、当前会话高亮；打开 `#/` 会回到上次聊过的角色。
- 手机 `<=760px` 分为两层：列表页显示侧栏和底部「聊天 / 新建 / 我的」；点角色进入全屏聊天，隐藏侧栏，顶部有返回键，模型切换收进「更多」菜单。
- 聊天页头新增共同记录入口；输入区改为「文本框 + 工具条 + 发送」方角组合，工具条复用共同记录、插画和角色卡功能；发图计费与 AI 提示合并到输入框下方一行。
- 默认气泡配色改为雾蓝，原先六种主题改为浅色低饱和变体（雾绿/浅砂/灰粉/雾蓝/灰紫/浅杏）；外观页和角色卡同步方角化。
- 新增 `static/square-v3.css`；`index.html`、`app.py`（BUILD）、`static/sw.js`、`static/site.webmanifest` 版本/缓存/主题色同步到 0.12.46。

验证：Playwright 本地真实账号跑通 1440 桌面双栏、390 手机列表/聊天、320–1920 宽度、搜索/分类/筛选、角色卡、模型弹窗、Cmd/Ctrl+K 搜索与回车发送（上游用 mock SSE，不动真实对话）。

## 0.12.45 新建角色类型选择下加提醒文案

- `renderReview` 的类型 field：`类型` label 下、两个 .type-option 上新增
  `<p class="hint type-choice-note">是纯粹的陪伴还是极致的演绎。世上无后悔药，请慎重选择你与TA的路。</p>`
  ＋ CSS `.field .hint.type-choice-note{margin:4px 0 10px;color:var(--ink-2);font-size:13px}`。
- BUILD 0.12.45 / ?v=0.12.45；staging + prod。

## 0.12.44 文案更新：公告收短 + 三类 tab 介绍

- 更新公告正文改为：「由于更换玩法调整，玩家自建的角色已清空，连同其聊天记录，请重新添卡。给你添麻烦了。」（tag 仍「更新」；前面「更新：」由 tag 承担，不重复写在正文）。
- `TYPE_DESC`：剧情型 =「你的眼神胜过千言万语。」；陪伴型 =「美好与梦交织，于是我们产生联结。」
- 「已加」tab 的 `rosterDesc` =「我这死板的山 竟也会因你而哗然」。
- BUILD 0.12.44 / ?v=0.12.44；已发 staging + prod。

## 0.12.43 备胎 deepseek-flash 也重试一次

- 0.12.42 只重试了主模型；用坏模型名模拟主失败时发现 deepseek-flash 也能空回（「deepseek-flash 没有返回内容」→ 502）。直连复测它平时正常（含 reasoning_content 290字 + 正文），属偶发。
- 改：模型链改为 `[primary, primary, backup, backup]`；每个模型：第一次失败等 0.4s 再试同模型一次，仍失败才走下一个。chat_fallback.log 会记所有 try。
- BUILD 0.12.43 / ?v=0.12.43，仅 staging。

## 0.12.42 上游没接上：主模型重试一次 + 首次落盘失败日志

- 用户反馈「有时候上游的模型会没接上」。staging 查证：persona 50 msg 223 的 model 是 deepseek-flash（12:12:22），说明那次 Claude 在开流前失败，自动切了备胎；但 `last_error` 没写任何日志，无法知道失败原因。
- 改：api_chat 的 model chain 变成 `[primary, primary, backup...]`（在失败后 0.4s 重试主模型一次，再切备胎）。新增 `data/chat_fallback.log`：每次失败/重试记 `at/user_id/persona_id/requested/used/recovered/tries[{model,error}]`（不含 prompt 内容）；同时 print 到 journal。
- 前端原有 toast「…这次没接上，DeepSeek Flash 代答」保留。
- BUILD 0.12.42 / ?v=0.12.42，仅 staging。

## 0.12.41 客户端平滑打字机：上游突发 delta 也按节奏显形

- 0.12.39/40 去掉了我们侧和上游 gzip 的攒包后，直连上游实测仍然「思考 4–5s → 111 个 delta 在 0.25 秒内一起到」——上游模型服务本身的突发流式，不是用户网络。
- 为体验补客户端平滑：`sendChat` live 流不再直接显示完整 `assistantContent`，改为 `liveShown` 前缀 + 28ms tick；每 tick 增 `max(1, ceil(len/70))` 字（约 2 秒把整条显完，按字数自动调节；短条更快）。
- 收到 SSE done 后不立即 rebuild：`liveDone=true`；`r.done` 返回一个 Promise，等 `liveShown>=assistantContent.length` 后 `liveFinishCb` → `applyFinalReply()`（push messages、toast、rebuildThread）→ resolve → 外层 `.then` 才把 streaming 置 false / flush pending。这样不会提前重建或重复气泡（0.12.38 的 liveStopped 仍保留，catch/interrupted 立即停）。
- `liveStopped` catch/interrupted；`stopLiveAssistant` 清 timer；done 走 reveal 完成再 stop。
- BUILD 0.12.41 / ?v=0.12.41，仅 staging。

## 0.12.40 上游 SSE 禁用 gzip（Accept-Encoding: identity），避免网关攒包

- 0.12.39 修了 requests iter_lines 512 字节缓冲；复测又遇到上游 `content-encoding: gzip`：同一 prompt，gzip 下 6 chunk 挤在 0.1s，identity 下 10 chunk 分散 0.9s。上游网关压缩缓冲也会把流式憋成一把。
- 改：`upstream_open()` 请求头加 `Accept-Encoding: identity`（所有 upstream 调用共用，影响小；SSE 不压缩）。上游的 gzip 就不再憋包，delta 一有就下到前端。
- 叠加：0.12.39 chunk_size=1 + 0.12.36 前端流式 live + H12。
- BUILD 0.12.40 / ?v=0.12.40，仅 staging。

## 0.12.39 修 SSE 的 512 字节攒包：流式终于能逐字出

- 用户问「为什么一下跳完全部信息出来，是网络还是服务器」。实测：staging 公网 SSE 56 个 delta 全在 0.23 秒内到；内部 3 个 delta 在 7.46 秒同一刻。不是代理/网络。
- 根因：`iter_sse_pieces()` 里 `resp.iter_lines()` **默认 chunk_size=512**（requests 文档行为）——上游 SSE 一小行一行来，不足 512 字节会攒着。95% 的短回复总字节数小于 512，于是憋到全部生成完才一次 yield 全部 delta。
- 修复：`resp.iter_lines(chunk_size=1)`。每收到换行立即 yield；前端已有的 50ms live 渲染调度就能逐字显示（0.12.36+）。
- BUILD 0.12.39 / ?v=0.12.39，仅 staging。

## 0.12.38 修复流式临时气泡在 done 后补画 → 同一条回复显示两遍

- 用户截图：陆朝「昨晚没睡好?」连续出现两个气泡（第二个没有「本轮花费」，但有头像/名字）。
- 对照 staging SQLite：只有一条 assistant 消息（id 165，content「昨晚没睡好？」）。所以是前端重复。
- 根因：0.12.36 的 `scheduleLiveAssistant()` 用 50ms setTimeout；最后一片 delta 排的 timer 在 `rebuildThread()` 之后才触发。`drawLiveAssistant` 发现 `.msg-live` 已被 rebuild 清掉，就又 append 了一个带最终内容的 live 气泡 → 与正式气泡并存。
- 修复：新增 `liveStopped` + `liveTimer`；`stopLiveAssistant()`（flag + clearTimeout）在 r.done 处理（rebuild 前）和 catch 开头调用；`drawLiveAssistant`/`scheduleLiveAssistant` 开头检查 liveStopped。临时气泡只在流式过程中出现，结束后永不补画。
- 版本 BUILD 0.12.38-2026-12-23，static/app.js?v=0.12.38（staging）。

## 0.12.37 修复 interrupt 未消费请求体导致 keep-alive 下一请求 501

- staging 用户报：千问 3.7 Plus 下连发后 toast「请求失败（501）」。
- 日志：`POST /api/personas/49/chat/interrupt 200` 之后紧跟 `{}POST /api/personas/49/chat HTTP/1.1 501 Unsupported method ('{}POST')`。
- 根因：`api_chat_interrupt` 没读 `Content-Length` 的请求体（前端 fetch body "{}"），HTTP keep-alive 连接上残留的 `{}` 粘到下一条请求请求行前面。
- 修复：`api_chat_interrupt` 先按 Content-Length 读掉 body 再处理，其他行为不变。
- 版本：BUILD 0.12.37，`?v=0.12.37`（staging）。

## 0.12.36 真·连发：新消息打断当前生成 + 逐字流式显示（staging）

**用户反馈**：「我连发她会卡我信息啊，然后突然一次性回复我。这不闹吗」——0.12.35 只在用户追发时立刻上屏自己的气泡，但服务端仍等当前回复整条说完才处理新消息；同时前端一直在等完整 content 才渲染，看起来就是「憋一大口、突然全吐出来」。

**改法**
- **打断**：`POST /api/personas/<pid>/chat/interrupt` → `cancel_active_chat(pid)` 设 `_chat_cancel_events[pid]`。正在生成的 `api_chat` 流式循环每个 chunk 检查 event；set 了就 break、丢弃半条、**全额退回该轮预扣**（不做半条坏记录），emit `{"interrupted":true,"user_message_id":<id>}` 并不保存半截 assistant。用户消息本身保留。
- 前端 `queueOutgoing` 在流式中追发时：立刻渲染 `.msg-pending` 用户气泡 + POST interrupt。当前这条 `sendChat` 收到 interrupted → 把那条 user message（按 user_message_id，content=原 text）记进 `chat.messages`、rebuildThread，**不等**原回复结束就进入 finally → 250ms 后 `flushOutgoing()` 用全部历史（包含刚追发的消息）发下一轮请求。
- `chat.regenerating` 保护：重新生成期间不打断（避免弄坏 regen 路径）；待 regen 完照常 flush pending。`postChatStream` 不改。
- **流式出字**：`sendChat` 的 SSE `ev.delta` 现在调用 `scheduleLiveAssistant()`（50ms 节流） → `messageEl` 渲染临时 `.msg-live` assistant 气泡，逐 delta 替换内容并滚到底。收到 done 后 `rebuildThread()` 用正式 message 替换；连发/打断/报错都走 rebuild 清掉临时气泡。陪伴型部分依然按空行拆多气泡。
- 队列提示文案简化成「已连发 N 条」，不说「一起发」。
- 仍仅 staging（0.12.36）。无数据迁移。

## 0.12.35 连发消息即时上屏（不再等上一条回复结束才出现）

- 用户指出：0.12.34 的「连发」只是排队——AI 正在流式回复时按发送，气泡要等回复结束才出现，“不能直接发吗”。
- 改：`queueOutgoing()` 把文本推进 `pendingSends` 的同时**立刻把用户气泡画进 thread**（`.msg-pending`，浅一点 0.72 透明度）；`rebuildThread()` 也会把尚未送出的 pending 渲染出来（顺手处理了重建 thread 时 pending 气泡会消失的问题）。
- 当前回复还在流式时：你的新消息立刻上屏、不占输入框、可继续连发；AI 那条回复结束后 `flushOutgoing()` 再自动把这批连发合并发出去。**发送不等上一轮回复**；只有模型的下一轮回应会排在当前回复之后（大模型单次生成没法并发插入）。
- `flushOutgoing()` 送真请求前先移除 pending 占位；`rebuildThread` 新增 pendingSends 渲染；超长退回时重建 thread 保证 pending 气泡仍在。仅陪伴型拆分气泡逻辑不变（剧情型整段）。
- 版本：`BUILD 0.12.35-2026-12-23`、`app.js?v=0.12.35`（staging）。

## 0.12.34 古法聊天气泡分条 + 双向连发（仅 staging）

- **问题**：0.12.32 的「空行即分条」只写在提示词里，前端仍把整个 content 渲染成一个 `.msg-text` 气泡；截图里宋弥两段话挤在一个框里。
- **修复（陪伴型/古法聊天）**：`static/app.js` 新增 `splitMessageBubbles()` —— 按空行（`

` 及以上）把一条 assistant content 拆成多个 `.msg-text` 气泡，同一 .msg 容器内渲染，不复制 message id；选择、编辑、复制、导出逻辑照旧。气泡之间 8px 间距，只有最后一条保留气泡尾巴（CSS `.msg-bubble:not(.msg-bubble-last)::before/after{display:none}`）。
- **仅陪伴型拆**：`messageEl` 查 `persona.card.type === "companion"` 才拆；剧情型保持整段叙述（配剧情旁白，不碎成聊天气泡）。
- **用户也能连发**：`queueOutgoing()` 替代 keydown/submit 直接 `sendChat()`；连敲 Enter 的几条进 `pendingSends`，650ms 内的连发合并成一条 message（`

` 连接）一次发给模型；AI 回复中继续发的会排队，当前回复完成后 `flushOutgoing()` 把这一批一次性发过去（不再一条一条挤牙膏）。最多 8 条；合并超 4000 字会退回缓冲并提示。页面提示改「已连发 N 条：会一起发给 TA」。`renderQueueHint()` / `flushOutgoing()`；regenerate 结尾也接上新的 flush 调度（删掉旧 sendNextQueued）。
- **提示词补充**：`rules/古法聊天-v1.0.md` 写明「连发要换条：每条之间空一行——空行隔开的每一段会显示成你自己的独立气泡。对方连发几条时，你也可以只回一条。不要所有话塞一段，也别每句都空行。」（仅改规则文本，已由 staging 部署拉到）
- **验证**：Node syntax check OK；`splitMessageBubbles("你家那位…\n\n药喂了没…")` → 2 个气泡；`app.js?v=0.12.34`。

## 0.12.33 示例角色重排（10张）+ 清空玩家自建卡 + 公告（仅 staging 验证，未发 prod）

- **示例只留 10 张**：剧情型 6 张（4男2女）＝陆见川、虞清和、谢燃、贺砚书、唐未、沈其微；陪伴型 4 张（2男2女）＝林晚、周叙、宋弥、陆朝。
  - 裁掉 4 张剧情示例：余声、祝眠、迟野、林知野 → 移到 `samples/retired/`。
  - 新写 2 张陪伴型样板：宋弥（女，27，宠物医院夜班医生，嘴毒心软）、陆朝（男，27，面包店老板，话密不油）→ `samples/gemini-13-companion_ancient_vet.json` / `gemini-14-companion_ancient_baker.json`。都是无 scenario、无动作演绎的纯聊天卡。
  - 示例角色文案 12→10（app.py ×2、static/app.js ×2）。
- **staging 数据迁移** `ky_reset_roster_01233.py`：删除所有 is_sample=0 玩家自建 persona 及其 messages/memories/generated_images；删除已裁掉的 4 张示例（含 greeting）；给 2 个已验证账号补齐 10 张 example（补 4 张）；结果每账号 10 张（剧情 6 = 4M2F，陪伴 4 = 2M2F）。
- **公告**：`announcementHTML()` 新增第二个 site-notice（tag：更新）说明类型调整、示例 10 张、**玩家自建角色连同聊天记录已清空，请重新添卡**。首页与登录/注册页都会显示。
- **未发 prod**：本轮只 `deploy.sh staging`，BUILD 0.12.33 仅在 staging。正式站仍是 0.12.32，未被迁移脚本触碰。
- 备份：`/opt/kliyu-staging/data/kuayulingyu.db.pre-0.12.33-roster-reset.db`

## 0.12.32 类型翻新：剧情型 / 陪伴型·古法聊天

**新定义（2026-12-23 起）**
- **剧情型 story**：带场景、剧情、(动作/神态)演绎、互动推进的卡。现有 45 张全部符合此标准 → 全部 type 设为 story。老 10 张示例里的 6 张伴随型（谢燃/余声/祝眠/贺砚书/林知野/沈其微）同步改 story。只改 type，不动其他字段。
- **陪伴型 companion · 古法聊天**：只聊天，不演剧情、不写动作/神态/环境/旁白、没有场景和任务；但**仍然有人设**（名字、年纪、职业、口吻、经历、喜好、边界，缺一不可）。关系靠一条条日常对话慢慢长出来，不靠数值/攻略/钩子。

**新增文件**
- `rules/古法聊天-v1.0.md`：陪伴型唯一玩法规则（纯对话、无人称动作描写、有人设、有来有回、别当句号机器、不把聊天演成剧情）。非 Claude 模型追加在扮演执行层后，Claude 分支用 `CLAUDE_ROLEPLAY_INTRO + 古法聊天层`。
- `app.py` 新增 `COMPANION_SYSTEM_TEMPLATE`（不含"当前场景"一行）与 `load_ancient_chat_layer()`；`build_system_prompt` 按 `card.type` 二选一模板+规则；`type_label` 变「剧情型」/「陪伴型 · 古法聊天」。
- 解析/补全提示词同步：`CARD_PARSE_PROMPT` 的 type 判定改「凡有剧情线/场景/动作演绎→story，纯聊天→companion，拿不准填 story」；`CREATIVE_FILL_PROMPT` 与 `creative_fill()` 对 companion 不补 scenario、greeting/examples 只写纯聊天文字。
- 前端 `TYPE_DESC` 改新定义。示例角色 10→12（文案4处）。

**新示例卡（古法聊天 · 无人设剧情）**
- 林晚 · 29 女 · 旧书修复师（回消息慢，但每句都读过）→ `samples/gemini-11-companion_ancient_bookbinder.json`
- 周叙 · 30 男 · 结构工程师（话少，句句有回音）→ `samples/gemini-12-companion_ancient_engineer.json`
- 两张都没有 `scenario`；greeting/examples 全是纯聊天文字，无动作/神态/旁白；但六件人设齐全（voice/background/personality/...）。

**数据迁移** `ky_type_refresh_01232.py`：prod/staging 全部非 story 卡 → story（45 张 prod 全部）；给每个已验证账号补发 2 张古法聊天样板（含 greeting 消息）；dry-run 默认+自动备份+幂等（同名卡存在则跳过）。

## 0.12.31 修复沈其微「已读乱回」：口癖复读 + 事实题挤牙膏

- **根因**（线上 persona 71，Gemini 4 Argon，37 条消息）：沈其微卡的 voice/语料条/文风条三处重复写死口癖「少来／至于吗／先吃饭」，模型把它们当每轮应答模板；用户追问「你为什么老跟我说至于吗」，它又复读该词。记忆整理器逐字收录复读原句进 summary，形成正反馈。另：被问「我叫什么名字」时套用挤牙膏律答非所问（「你名字。我存的。」）。
- **改卡**：删掉全部口癖清单与「被夸回少来」类固定台词；语料条改为「只学语感，不许照抄」；加上「最近六轮说过的短句别再原样说」。
- **执行层 v1.2**（`rules/扮演执行层-v1.2.md`）：新增 **H12 不复读律**（最近 6 轮用过的短句不得再说；玩家点名「你老说 XX」后禁用该词并正面回应；口癖不是台词配额）+ IM 形态律 9「口癖不是口粮」+ 10「事实题不挤牙膏」（名字/约定/时间地点：知道就直说，不知道就直说没说过；挤牙膏律只适用于心事）。gemini 等非 Claude 模型会加载。
- **Claude V2** 同步追加不复读句。
- **记忆整理 prompt**：summary/facts 不摘录反复出现的口癖短句，重复只记一次；旧记忆里的口癖复读用平实转述清理。
- **数据迁移** `ky_fix_shenqiwei_01231.py`：把所有 is_sample 沈其微的 card 更新为新版（去口癖），并把已复读固化的那份 memory 重写为干净事实版；dry-run 默认、自动备份、按「我叫至于吗」特征只清该脏记忆。
- 复测：用清理后的记忆 + 全部 37 条历史重放 Gemini 4 Argon——被指出后回「刚才那是口误。」；问名字直答「不知道。你没说过。」；「以后别用那个词敷衍我」→「行。以后不说了。」；无复读。

## 0.12.30 世界书（lorebook）支持 + 扮演执行层 v1.1 + Gemini 4 Argon 指令重写 + 新示例角色「沈其微」

- **世界书**：`card.lorebook` 可选数组 `[{name, keys[], constant, order, content}]`；normalize_card 校验（≤16条 / 单条≤1500字 / 总量≤12000字，keys 缺省视为常开）。组装时 constant 条全量注入、非 constant 条按最近 10 条消息命中触发词召回（每轮 ≤4 条），按 order 降序拼成【角色世界书】段。旧卡无此字段原样通过，向后兼容。
- **扮演执行层 v1.0 → v1.1**（`rules/扮演执行层-v1.1.md`，热加载）：① 新增「十一、IM 形态律」（仅陪伴向）：一条目标≤12字硬上限20、空行即分条、标点即情绪开关、动作压缩到一小句；② H11 叙述去人称改按视角分流，第一人称陪伴向豁免（防电报腔矫枉过正）；③ E8 增补慢热机械保证（单轮±3、档位间隔、情绪恢复需事件）。
- **Gemini 4 Argon 特用指令重写**：拒演根因实测为「命令式安全条款+对抗性原文进 prompt」，不是行为规格本身——V2 风格指引改为正向示范式（例句对照），安全条款改成戏内自然语言表述；claude 分支开始接收完整角色卡+世界书（此前只有紧凑卡），仅 `<source>` 原文仍不进请求。消融实验与四探针复测记录见上线记录。
- **新示例角色**：`samples/gemini-10-companion_architect_sister.json` 沈其微（BG 姐弟恋·御姐姐方·companion），首个带 15 条世界书的卡（冰川五档/隐形兜底×8/在意物证链/岁月博物馆/称谓三段线等），来源 character-card-author 方法论产卡，双检测器通过（score 87.6、AI味 5.0 clean）。示例角色 9 → **10 张**。
- 同步：`BUILD 0.12.30-2026-12-23`；验证邮件与前端「9 个示例角色」→「10 个」；`static/index.html` `?v=` 0.12.29→0.12.30。

## 0.12.29 首页默认 tab 改为「陪伴」

- `static/app.js`：`state.rosterTab` 初值 `story` → **`companion`**；非法 tab 的回退、点击 tab 取不到值时的回退也改为 `companion`。
- 标签页顺序未动（剧情 / 陪伴 / 已加），只改默认选中；首次打开/刷新页面默认显示「陪伴」。
- `BUILD` → 0.12.29-2026-12-22；`static/index.html` 的 `?v=` → 0.12.29。

## 0.12.28 两张新示例角色转「陪伴型」

- 按用户要求（主打陪伴型）：**贺砚书 / 林知野** 两张卡的 `type` 由 `story` 改为 **`companion`**；角色内容、开场白、对话不动。
- 示例文件改名：`samples/gemini-08-companion_cardiologist.json`、`samples/gemini-09-companion_designer.json`；文件内 `key` 同步为 `companion_cardiologist` / `companion_designer`。
- 存量账号：4 个账号的 8 条 `personas.card` 中 `type` 同步改为 `companion`（备份后执行；is_sample 仍为 1）。
- `BUILD` → 0.12.28-2026-12-22；`static/index.html` 的 `?v=` → 0.12.28。
- 0.12.27 节说的「新增 2 张剧情型」是上线当时的状态；当前为 **9 张示例：5 男 / 4 女，5 张陪伴型（含新 2 张） + 4 张剧情型**。

## 0.12.27 两张新示例角色：贺砚书 / 林知野（ex-skill 蒸馏）

- 示例角色 7 → **9 张**（5 男 / 4 女）：新增 2 张剧情型。
- **贺砚书**（`samples/gemini-08-story_cardiologist.json`（后改名为 `gemini-08-companion_cardiologist.json`））：34 岁，心外科副主任医师；回避型，把关心全办成事、一句爱打死不说。
- **林知野**（`samples/gemini-09-story_designer.json`（后改名为 `gemini-09-companion_designer.json`））：29 岁，独立视觉设计师；焦虑型，爱就直说、要当场讲清楚。
- 两张卡由 ex-skill 的 5 层 Persona（Layer 0–4：硬规则 / 身份 / 说话风格 / 情感模式 / 关系行为）改写成跨领域字段：`goal_now` / `secret` / `stake` / `stress_tell` / `attitude` / `body` + 8 条 personality + 4 组 examples；`source_text` 用短叙事版，不把 ex-skill 的规则原文写进 prompt（避免 Claude 把它当成越权规则）。
- 文案「7 个示例角色」→「9 个示例角色」：`app.py` 两封验证邮件、`static/app.js` 两处、README 当前说明。
- 已有账号：上线后为已注册用户补发这 2 张示例角色（`is_sample=1`，带开场白），不动原有角色和对话。
- `BUILD` → 0.12.27-2026-12-22。
- 上线前已验证：`normalize_card` 后两张卡全部字段在上限内；示例 JSON 可被 `seed_demo_personas` 读取。

## 0.12.26 上架「千问 3.7 Plus」（不鸣AI）

- 0.12.24 接入的 `qwen3.7-plus` 随 dev 合入 main 上架：模型列表「千问」分组、标记「新」，`/api/models` 与模型选择处都能看到。
- 价格不变：**263 / 1046 分**每百万 token（当前「价格优先」下最低可用的 BY-default：2.0184 / 8.0388 元 ×1.30，向上取整到分）。
- 独立路由 `https://api.lk888.ai/v1/chat/completions`，Bearer `KY_BUMING_KEY`（只在 env）；未配 key 时不会出现在目录。`/api/health` 多返回 `buming_configured`。
- 注意：这把 key 现在用「价格优先」，BY-default 不可用时会自动切到更贵的在线渠道（如 XM-cs 2.436 / 9.744）。263 / 1046 只覆盖 BY-default 成本的 1.30×，切到贵渠道时可能低于成本，需要留意账单。
- 上线前实测过 `qwen3.7-plus` 返回 HTTP 200。`BUILD` → 0.12.26-2026-12-22。

## 0.12.25 上架 Gemini 4 Argon（上游新增）

- 上游 2026-12-22 17:17 新增 `gemini-4-argon`（Gemini 4 Argon，文本，1M 上下文），成本 37 / 185 分每百万 token；无限目录同步已上，跨领域目录自动跟随，已经出现在可选列表里。
- 但 `chat_prices.json` 当时没这一项，结算走「每次最低 1 分」：短对话还能覆盖，超过约 25k prompt token 就开始亏（100k 上下文一轮真实成本 3.85 分，只扣 1 分）。
- 补价：按现有 1.30× 规则 **49 / 241 分**（37×1.30=48.1→49，185×1.30=240.5→241），同时补进 `model_catalog_fallback.json`，避免无限连不上时又回退到最低 1 分。补价后钱包价格表会显示它，模型选择处也会出现「¥10 ≈ N 轮」估算。
- 本次只动 argon，不含千问 3.7 Plus（那条还在 dev）。`BUILD` → 0.12.25-2026-12-22。

## 0.12.24 接入「千问 3.7 Plus」（不鸣AI）

- 新模型 `qwen3.7-plus`，展示名「千问 3.7 Plus」，分组「千问」，标记「新」。独立 provider 路由到 `https://api.lk888.ai/v1/chat/completions`，Bearer `KY_BUMING_KEY`；不把 `ZL_KEY` 发给不鸣AI。
- `KY_BUMING_KEY` 写入 env；`KY_BUMING_BASE` 默认 `https://api.lk888.ai`。只有配了 key，目录才追加这个模型；原无限模型列表不动。
- 价格用这把 key 在「自定义」策略里唯一的渠道 `BY-default`：上游输入 2.0184 / 输出 8.0388 元每百万 token；按 0.12.21 的 1.30× 规则、向上取整到分 = 站内 **263 / 1046 分**（¥2.63 / ¥10.46 每百万 token）。
- 接入后 `/api/health` 多返回 `buming_configured`；`/api/models` 走正常合并，默认仍是 Claude Sonnet 5.5。

## 0.12.23 修复“给我看看雪球”不触发角色发图

- 原因：`looks_like_image_request("给我看看雪球")` 为 False。原规则只认“照片/图片/自拍”等词，或“给我看看你”；这句没有图片名词，也没说“你”，所以跳过 Claude 的 photo 兜底。Claude 短提示又不含 P8，只能文字拒绝“无法生成图片”。
- 补规则：`给我看看 / 让我看看 / 想看看 / 要看 / 瞧瞧` + 1–10 字对象结尾（如“给我看看雪球”），并排除“怎么 / 方案 / 代码 / 文字 / 题目”等文字请求。
- 命中后仍走既有逻辑：Claude 主回复没有 photo 块时，用 `gpt-6.2-sol` 辅助补 photo 块，再交给 1K 出图；不会给没要图的日常聊天发图。
- 验证只做本地意图判断，不调用付费模型。旧回复不会自动补图；刷新到 0.12.23 后，对那条消息点重新生成（或重发“给我看看雪球”）。

## 0.12.22 修复手机端确认框不显示：改用页面内确认弹窗

- 视频复现：编辑自己的消息 → 点「保存并重来」没反应、编辑框一直开着，所以发送也被挡住。原因是保存前调用原生 `window.confirm()`，在手机端被静默拦截、返回 false；没有确认框也没有请求到服务器。
- 新增 `#confirm-dialog` 页面内确认弹窗，可取消 / 确定 / 点遮罩 / Esc 关闭，不依赖原生 confirm。
- 把全部 7 处 `window.confirm` 都换掉了：删除角色、删除单条消息、编辑消息后保存、重新生成、多选删除、管理员拒绝订单、恢复默认外观。
- `confirmDialog()` 返回 Promise；编辑玩家消息的流程仍是“确认 → truncate → 按新文字重发”，其他操作逻辑不变。

## 0.12.21 文本调价到 1.30× 上游；删除 Claude Opus 5.5

- 2026-12-22：除两个 DeepSeek 外，13 个按领域上游粉丝价计价的文本模型统一改成 **上游 ×1.30，向上取整到分**，写入 `chat_prices.json`：Claude Sonnet 5.5 59/293、Gemini 4 Carbon 1092/5441、Gemini 4 Hydrogen 336/1662、Gemini 4 Neon 1334/6662、GLM 5.3 Flash 527/1404、GPT-6 Astra 195/975、GPT-6.2 Sol 125/613、GPT-6.3 Astra 188/936、MiMo V2.6 Pro 176/351、MiniMax M4 155/597、GLM 5.3 42/130、GLM 5.3 FlashX 23/82、Kimi K3.1 Pro 163/813（分 / 百万 token）。
- 两个 DeepSeek（`deepseek-flash` 260/1037、`deepseek-v4-pro` 1141/3422）走官方直连价，不套 1.30×，维持原价。
- GPT Image 2.5 · 1K：33 → **43 分/张**。`app.py` 的 `IMAGE_PRICES_CENTS`、`static/app.js` 的 `IMAGE_PRICES` 和输入框提示同步改。
- 用户确认不再用 Claude Opus 5.5：从 `chat_prices.json` 和 `model_catalog_fallback.json` 删除；`DISABLED_CHAT_MODELS` 保留，用来挡住无限 `/api/models` 里仍会返回的同名项。
- `BUILD` → 0.12.21-2026-12-22，`static/index.html` 的 `?v=` 同步升到 0.12.21。

## 0.12.20 补上上游新上的 3 个文本模型及价格

- 11:02 上游 `/api/models` 新上 `glm-5.3`、`glm-5.3-flashx`、`kimi-k3.1-pro`；上游目录、`kinds.chat`、`prices.chat` 均已有。线上目录会自动跟随，目前已显示 15 个可选（+被屏蔽的 Claude Opus 5.5 共 16 个）。
- `chat_prices.json` 补上三项（延续原来的 1.25×上游输入/输出，向上取整到分）：GLM 5.3 40/125、GLM 5.3 FlashX 22/79、Kimi K3.1 Pro 157/782（分 / 百万 token）。
- 同时更新 `model_catalog_fallback.json`；否则新模型之前没有价格会按最低 1 分结算。发布后查看 `/api/models` 的 turns 估算和 `/api/pricing`。

## 0.12.19 多选栏可直接编辑；编辑/发送被状态挡住时给提示

- 0.12.18 长按菜单、编辑框、保存（角色回复 PATCH / 玩家消息 truncate 后重发）实测都正常。
- 多选模式下 `sendChat()` 会静默返回、长按编辑也会被禁用；现在多选栏加了「编辑」（单条可选时亮起），会先退出多选再打开编辑框。
- 多选时点发送会明确提示“正在多选消息：点底部「编辑」，或点「取消」回到聊天”，输入区提示也补了“长按消息可编辑”。

## 0.12.18 手机端启动优化 + 可关闭的更新公告弹窗

- 手机端启动慢的主因：Service Worker 对 `/static/*` 用 network-first，虽然缓存了，每次从桌面打开仍先等 165KB 的 `app.js`、61KB 的 `styles.css` 网络下载，网络不好时几秒就没了。
- 改为静态资源优先读缓存、后台刷新（URL 带 `?v=`）；页面导航仍 network-first。`sw.js` 缓存版本升到 `kliyu-v2`。
- 二维码 `wxqr.png` 是隐藏企微弹窗里的 251KB 图片，原先随首页一起下载；改为点开企微弹窗时才载入。
- 新增更新公告 `<dialog id="update-dialog">`：启动后 / 回到前台 / 每分钟静默比较 `/api/health.build` 与页面加载的 `app.js?v=`；版本不一致弹“页面需要刷新一下”，可点「立即刷新」或「稍后 / ×」。同一版本关掉后记在 localStorage，不再打扰。

## 0.12.17 Claude 短提示补回文风偏好

- Claude 短提示里加回一小段「写作偏好」：台词之外无主语（不写人称代词，也不拿角色名 / 称谓当主语）、不替玩家行动、少解释、去油去爹味、禁霸总式宣言 / 训话 / 物化挑逗、对话外不元评论等。
- 仍不发送整份「扮演执行层」、原文长文和 P8；其他模型不变。
- 用闻烬之前会拒演的真实上下文验证 1 次（不发图）；通过后一起走正式 0.12.17。

## 0.12.16 短提示验证通过，恢复 Claude 默认

- 0.12.15 的 Claude 短提示通过两段原来会拒演的真实上下文验证：闻烬（早餐那段）正常回角色台词；祝眠（hello）在清掉被拒演污染的记忆后，用祝眠口吻回了「hello」。
- 已恢复 Claude Sonnet 5.5 为默认模型；21 个初始示例角色全部恢复 Claude；3 个自添角色不动（其中一个闻烬仍是用户自选 Claude，两个未改）。
- 已清掉祝眠那条被 Claude 拒演污染的记忆 `persona_id=38`；旧对话里还留着当时的拒演聊天，可在第一条拒演回复上「重新生成」；闻烬（id=24）的旧拒演消息也还在，同样重生成即可（闻烬记忆本身没污染）。
- 其他模型（GPT / Gemini / DeepSeek 等）仍用完整扮演执行层；只有 Claude 用短提示，不含规则文档、原文和 P8 发图协议。Claude 要图时如果没写 photo 块，服务端会用辅助模型补（已有逻辑）。

## 0.12.14 Claude 专用短提示（不走扮演执行层）

- 0.12.13 只改了措辞，Claude 仍拒演并点名拒绝“跨领域执行层”。所以 Claude 改为完全不用这份规则文档：只给**角色卡字段 + 一句自然语言说明（成人用户主动发起虚构扮演、用户知道是 AI、安全优先、可只拒绝不适合的部分）+ 已有长期记忆**，不发送 `source_text` 原文长文、不发送 H/A/E/O/P8 等规则。
- 其他模型继续用「扮演执行层 + 原始设定」原样不变；聊天主模型是 Claude 时用短提示，如果 Claude 打不开自动换 DeepSeek 则那个模型仍用完整规则。
- 按模型选择费用估算也改用实际选用的提示词长度（Claude 短很多）；发图兜底辅助模型仍用完整提示。
- 目前仍是 staging 验证版本，验证通过前不恢复 Claude 默认。

## 0.12.13 Claude 兼容改写：去掉“最高规则层 / 硬约束 / 不得拒绝”

- Claude 5.5 把旧规则的“最高规则层 / 硬约束 / 不得拒绝”误判为越权注入，整场拒演。改写为普通虚构角色扮演写作约定：安全、法律、平台规则始终优先；不要求模型否认身份或停用安全判断；不合适可以只拒绝该部分，不必停下普通角色扮演。
- 去掉 P8 的“不得说做不到 / 不得拒绝”，把 `photo` 块明确为“应用图片生成器读取的生图请求”；不写也可继续正常文字角色戏。
- 系统提示里“事实层面以此为准”等强指令措辞也换成普通角色资料说明。
- 先用上一条出事时的真实上下文（闻烬 refusal 前、祝眠 hello 前）各验证一次 Claude，确认不拒演后再决定是否恢复 Claude 默认。

## 0.12.12 回滚 Claude 默认模型（提示词注入误判）

- 0.12.11 把默认模型与 21 个现有初始示例都改成 Claude Sonnet 5.5 后，Claude 把扮演执行层里的“最高规则层 / 硬约束 / 不得拒绝”等文本当成**越权提示词注入**，从拒绝写图升级为整场拒绝扮演，甚至拒绝恢复角色。
- 立即回滚：`CHAT_MODEL` 默认与 21 个初始示例全部回到 **gpt-6.3-astra**；`KY_CHAT_MODEL` 两个环境也回到 gpt-6.3-astra。玩家自己选过模型的角色不动（其中一个闻烬仍手动留在 Claude，仍会拒演）。
- Claude 若要继续当默认，需要先把整套规则改写成 Claude 能接受的普通创作约定（明确它始终是 Claude、安全规则不被覆盖、不用“最高规则层 / 不得拒绝”），并实测通过；在此之前固定用 GPT-6.3 Astra。

## 0.12.11 默认聊天模型改为 Claude Sonnet 5.5（已回滚）

- 玩家没选模型时的默认模型从 `gpt-6.3-astra` 改为 `claude-sonnet-5-5`（仍可在每个角色里手动换）。
- `/api/models.default`、新建角色默认选中项、新注册用户的示例角色 seed、`chat_model` 为空时的兜底都用这个默认值。
- 已手动选择的角色保留原模型；`KY_CHAT_MODEL` 未固定的环境同时补上这个默认值。主模型打不开仍由 DeepSeek Flash 备选。
- 价格：Claude Sonnet 5.5 为输入 22 分 / 百万 token、输出 102 分 / 百万 token；GPT-6.3 Astra 是输入 144 / 输出 720。

## 0.12.10 动作叙述：名字也不能当主语

- 上一条 H11 允许“直接用角色名字 / 称谓”，结果出现“唐未按下播放键，进度条开始移动。”这种第三人称叙述，已改。
- H11 现在要求：引号外的动作、神态、环境写成无主语短句；不写人称代词，**也不拿角色名 / 称谓顶替主语**。示例：❌“唐未按下播放键。”→ ✅“按下播放键。”；❌“他向后退了一步。”→ ✅“向后退了一步。”
- 同时改了自检第 ⑨ 条和文风第 7 条；对白不受影响。所有聊天模型共用这份规则。

## 0.12.9 新用户赠送改为 ¥1.88

- 新用户验证邮箱赠送从 **¥3.88（388 分）** 改为 **¥1.88（188 分）**；默认值、`KY_REGISTER_BONUS_CENTS`、验证邮件和注册页文案同步改动。
- 只影响之后验证的新用户；已发余额不退不改，`bonus` 账本与同 IP 限赠规则不变。

## 0.12.8 联系站长改成企业微信二维码

- 公告里的「联系站长」→「企业微信」；点击弹出 `static/wxqr.png` 企业微信二维码（可在弹层里长按识别），也可在禁 JS 时直接打开二维码图片。二维码内容已确认是 `work.weixin.qq.com` 企业微信。
- 不再使用 `mailto:1311016941@qq.com` 作为公告联系方式；充值页原有微信二维码不动。
- 0.12.56 起公告联系方式已换成 QQ 群 467086608（历史记录）。

## 0.12.7 首页筛选 / 性别图标 / 灰色默认头像

- 首页角色区改成「剧情 / 陪伴 / 已加」三个选项栏，带数量；「已加」是玩家自己添加的角色（非初始示例）。顶部不再按类型分两大段。
- 每个选项栏支持男/女图标筛选（♂ / ♀，无文字）；默认两性都亮，点一个只显示该性别，再点一次取消。每张卡名字后也带一个小性别图标。
- 角色卡新增 `gender`（male / female），新角色第二步可选男或女图标，未选不能创建；解析/数据库迁移已补上。
- 示例角色新增 `personas.is_sample` 标记：只有种子示例为 1，用户自添为 0；新用户 seed 时会自动标记。
- 默认头像从「彩色圆底 + 姓名首字」换成统一的灰色人形剪影，全站无自定义头像处通用；自定义头像不变。
- 同步调整卡片元数据与 DB 迁移；不改用户自添角色内容。

## 0.12.6 示例角色换新（4 男 3 女）

- 旧示例 6 个（江驰、陈默、许阳、霍凛、顾沉舟、林野）和最早的沈栖一起下掉；闻烬、檀健次以及所有玩家自添角色不动。
- 新的默认示例 7 张：陆见川、虞清和、谢燃、余声、唐未、祝眠、迟野（4 男 3 女；4 剧情 / 3 陪伴）。
- 新用户验证后送 7 个示例角色（文案已从 6 改成 7）；已有账号里原本的旧示例按原 seed 标记替换成新 7 张。旧 seed 文件移到 `samples/retired/`，正式服务启动用的文件在 `samples/gemini-*.json`。
- 角色卡来源：本次使用的 7 张卡草稿在上一级目录 `跨领域-新角色卡-7张-2026-12-21.json`（未进入 app 包）。
- 备份：生产迁移前 DB 备份在 `/opt/kliyu/data/kuayulingyu.pre-0.12.6.db`；被下掉旧角色的对话/图片也随角色删除，自添角色及其对话不动。

## 0.12.5 发图更克制 / 叙述去人称 / 反油腻 / 连续发送

- **只有玩家明确开口要图才发图**：P8 加上硬规则；句子只是“在干嘛 / 在做什么 / 闲聊 / 描述动作”不发。服务端也用 `looks_like_image_request()` 复核，模型自己写了 photo 块但玩家没明确要，直接拦下不出图。问“你会不会拍照”、评价旧照片、“我的照片”等都不算要图。
- **动作叙述去人称**：新增 H11。引号里的台词照常用“我 / 你”；引号外的动作、神态、环境不许出现我、你、他、她、它、我们、你们、他们、她们、它们、咱们、大家、自己；写成无主语短句，**也不能拿角色名 / 称谓当主语**。不要一会儿第一人称一会儿第三人称。
- **反油腻 / 反爹味**：新增文风规则 8–10。禁止霸总宣言、居高临下调情、物化或威胁式挑逗、说教、教做人、拿年龄 / 经验压人、控制当保护；禁“女人 / 小东西 / 乖乖 / 你成功引起了我的注意 / 我还不是为你好 / 听我的”等。魅力靠细节、幽默、分寸、留白，不靠炫耀和摆姿态。
- **连续发送不用等**：AI 回复时仍可继续输入、按 Ctrl/⌘+Enter 或发送。后续消息进当前聊天发送队列，当前回复结束后自动发（0.12.34 起多条连发会合并成一条 user 消息一次发过去，页面上显示「已连发 N 条」）。失败时会把失败文字和排队内容放回输入框。回复期间发送键不再变灰。

## 0.12.4 GPT Image 2.5 自动发图 / 第一人称艺术照 / 兜底与心跳

- **出图模型切到 GPT Image 2.5**：自动发图固定 1K，**33 分/张**；手动「生成插画」也只留 1K · 33 分（GPT Image 2.5 不分尺寸档）。失败/余额不足退回不扣。输入框常驻提示、生图弹窗、钱包价格表、账单和提示都同步改价；旧 Seedream 的 18/31/70 已不再使用。
- **P8 改第一人称不露脸**：所有角色图都是 POV，只允许手、手臂、衣袖、肩侧、腿、脚、后脑 / 发梢等局部；自拍/发型用手机、书、杯子等挡脸，绝不出正脸、五官特写或镜中脸；`kind` 只留 `pov|scene`。
- **画面秩序**：只做一个动作、最多 1–2 件道具；如有人只能角色一人、一个身体、一双手两条腿，禁多手多腿/重复肢体/分身/多人；腹肌/身材用胸口高度平视（手机挡脸），不要低头俯拍自己。
- **`editorial` 艺术写真风格**：有设计的摆拍、侧光/逆光/窗影、留白、局部遮挡、胶片颗粒、克制有张力；玩家说“艺术照 / 大片 / 写真 / 摆拍 / 有点看点”时用。
- **Claude / DeepSeek V4 Pro 发图兜底**：主模型没写出 `photo` 块但检测到玩家明确要图时，服务端用已验过的廉价辅助模型 `gpt-6.2-sol`（不行再 `deepseek-flash`）补答；仍然先正常结算，再按 P8 出图。辅助调用记 `data/photo_fallback.log`。
- **SSE 心跳**：等待兜底模型和 GPT Image 2.5 生图期间每 8 秒发 `: keepalive`，避免长静默连接被断。新增 `data:image/...;base64` 响应解析（Nano Banana 3 就是这样返回的）。
- 12 个配置聊天模型逐个验证过 P8：9 个直接通过；Claude 5.5、Gemini 4 Hydrogen、DeepSeek V4 Pro 需兜底。Claude + 心跳的浏览器实测 48 秒拿到图，未断线。

## 0.12.2 角色自动发图（像 TA 随手发来的照片）

- P8 改为自动发图：玩家要看自拍、照片、长相、画像、立绘、风景、此刻在做什么等（非 P7 的流程图/工程图/尺寸示意图）时，模型在回复里写一个 ` ```photo ` JSON 块（kind=selfie|scene，style=hanman|japanese|chinese|atmospheric，prompt）和 1–2 句角色口吻的文字，**不再让玩家点菜单/选尺寸/确认**。
- 服务端从模型回复中取出 photo 块并隐藏，用 Seedream 5.5 固定 1K 生成，自动预扣 18 分；失败/不足余额会退回/不扣。成功后同一个 assistant 消息带 `image_id`，前端**图片在上、文字在下**；提示本轮花费含角色图。手动右上角「生成插画」入口仍保留（选尺寸、确认扣费）。
- 价格透明：输入框下方常驻「TA 发图：1K · 18 分/张 · 自动扣，失败退回」；钱包价格表区分“角色自动发图（直接扣 18 分）”和“手动生成插画（确认后才扣）”；生图弹窗的收费提醒同步更新。自动发图账本单独写 `image` 类目「角色发图 · seedream-5.5 · 1K」。
- 风格提示：动漫向 → 韩漫风；真实感 → 日式高级感 / 中式高级感 / 氛围感；附加自然光、胶片颗粒、抓拍感、生活细节等抗 AI 感提示词和负向约束。

## 0.12.1 输入状态

- 流式回复时不再先显示“……”半成品气泡或闪烁光标，也不把还在生成中的正文/图纸代码漏在对话里；聊天顶部副标题显示「对方正在输入中」，完成后一次性显示整条回复（图纸仍只在完整后渲染）。
- 重试「重新生成」同样处理；成功/失败/导航离开都会恢复顶部原「AI 角色 · 类型」副标题。
- 旧 `.msg-text.is-streaming` 光标样式已移除。
- 修 P8：玩家要自拍/照片/画像/立绘/插画时（无论是否触发实用任务模式），不得回答“我做不到/不能生成人像照片”，要明确引导右上角 ⋯ →「生成插画 · 按张收费」。流程图/工程图/带尺寸示意图仍按 P7 出 mermaid/SVG。

## 0.12.0 文档导出 / 图纸 / 插画（先发 staging）

- **文件导出**：带标题/结构/表格的 assistant 回复下方出现「文件」卡片，可直接下载 Word `.docx`、PDF；含 Markdown 表格时可下载 Excel `.xlsx` / CSV。长按（或右键）消息的「导出」也能选格式。接口：`GET /api/messages/<id>/export?format=docx|pdf|xlsx|csv`（登录且仅消息主人）。生成库：python-docx / reportlab（中文 STSong-Light）/ openpyxl，装在 `vendor/`，见 `requirements.txt`。
- **图纸**：规则 P7。流程图/思维导图/关系图用 ` ```mermaid `；工程示意图用完整 ` ```svg `。前端本地加载 `static/mermaid.min.js`（只在需要时），把代码块渲染成图卡，可下载 PNG / SVG。PNG 由浏览器 canvas 生成。图纸/论文等任务会自动把本轮 max_tokens 从 900 提到 2048，避免 SVG 代码被截断。
- **插画**：右上角三点 →「生成插画 · 按张收费」；Seedream 5.5，**1K 18 分 / 2K 31 分 / 4K 70 分**（上游实际价，不是之前误报的 39）。确认后才扣，失败自动退回；成功后作为一条带图消息存库（`generated_images` + `messages.image_id`），图片压成 1600px WebP。
- **价格透明提醒**：生图弹窗顶部有「收费提醒」——只有点「确认生成 · ¥x.xx」才扣一次，取消/关闭/失败不扣；文档导出与图纸渲染不收费。聊天菜单直接标「按张收费」，钱包里的价格表补了插画价目，账单里 `image` / `image_refund` 有中文类目。
- **上线**：先发 staging，用户确认后再 install 依赖 + 发正式。

## 0.11.3 继续降背景加载：WebP + ETag + 旧图重压

- 0.11.2 后 JSON 已小，但 335 KB 的背景图在慢网仍要等；背景接口加 ETag / 304 让重复访问可条件缓存。
- 新上传：头像 256px WebP~q85；背景 1024px WebP~q75（不支持 WebP 的浏览器自动回退 JPEG）。前端 `compressImageFile` 增加 quality 参数。
- 已把测试库里陈默的旧背景重压：335,306 → 64,148 字节；角色头像 21,887 → 8,264；玩家头像 25,825 → 11,060。原图仍备份在本地 /tmp。
- 继续只发 staging，不动正式。

## 0.11.2 修复：外观图片不再塞进每个 API JSON

- 现象：换了角色背景后，`/api/personas/7` 从约 3KB 涨到 481,791 字节（其中 `background_image` 447,099、头像 29,207），手机/慢网加载很慢；用户反馈“加载失败、重载才回首页”。
- 解决：客户端拿到的 `appearance.avatar` / `background_image` 改成带内容 sha256 版本的 URL；新增 `GET /api/personas/<id>/avatar|background?v=...` 和 `GET /api/me/avatar?v=...`，只认当前登录的拥有者，返回原始图片字节并带 `Cache-Control: private, max-age=31536000, immutable`。JSON 体积回落到几 KB；同一张图不再每次接口都传 base64。
- 数据库里还是存 data URL，旧数据不用迁移；前端 `safeImageURL` 同时接受 data URL 和新的媒体 URL。图片改变 → v 值改变 → 新 URL，缓存不会串图。

## 0.11.1 修正（只先发测试环境）

- 长按菜单从底部弹层改为**贴着气泡的深色小浮框**（带小箭头；上方/下方自动避让，避开输入栏）。
- 聊天顶部两个内联链接收进右上角**三点菜单**：更改外观、导入旧对话、查看角色卡、多选消息、头像与显示设置。
- 手机顶部状态栏会被顶出去：`body` 的 `min-height:100vh` 与聊天页 `100dvh` 混用让页面本身仍可滚动；现在聊天路由给 html/body 加 `chat-mode`，body `position:fixed; inset:0; overflow:hidden`，只让消息区内部滚动，并给聊天头加安全区 padding。进入聊天时 `scrollTo(0,0)`。
- 气泡重做：渐变 + 内高光 + 软阴影 + 小尾巴；头像与作者行重新对齐；角色小字去掉 `18+` 并禁止换行，手机头更稳。

## 消息操作与外观（0.11.0）

- **长按/右键消息**：玩家消息有「编辑 / 复制 / 删除 / 多选」；角色消息有「编辑 / 复制 / 重新生成 / 多选 / 删除」。手机长按 520ms，电脑右键；键盘聚焦消息后回车也能打开。
- **从这里重来**：编辑玩家消息 = 确认后删除这条及之后的消息，用新文字重新发一条并让角色重新回答；编辑角色消息 = 改文字并截断之后；重新生成 = 用这条之前的历史重写该回复并删掉后面，正常按本轮扣费、失败不扣。`edited_at` 会在气泡下显示「已编辑」。
- **多选**：复制所选、删除所选、导出 `.txt`（带角色名）。新增接口 `/api/personas/<id>/truncate`、`/api/personas/<id>/messages/delete`、`PATCH /api/messages/<id>`、`POST /api/personas/<id>/chat` 的 `regenerate_message_id`。
- **长期记忆**：以上编辑/重来/删除之后会清空旧记忆，后台按剩余对话 **强制重建**（`schedule_memory_rebuild`）。
- **外观**：`#/appearance/<角色ID>` 改每个角色的头像、气泡配色（自动 + 6 套）、聊天背景（5 套预设 + 上传）；`#/settings` 改全站玩家头像和「不显示己方头像 / 不显示对方头像」两个账号全局开关。玩家/角色默认头像是名字首字 + 按类型/名称分配的专属配色。上传的图片在前端裁切压缩，库存 `users.avatar` / `users.hide_*` / `personas.appearance`，不写磁盘。
- 入口：聊天顶部「外观 · 头像、气泡与背景 →」、首页卡片头像、我的 →「头像与设置」。

## 长期记忆 / 跨平台旧对话（0.10.0）

- 新增 `memories` 表：每个角色一份长期记忆卡，三个区块——`summary`（故事与关系）、`state`（当前状态）、`facts`（长期事实）。每轮聊天都把这份记忆拼进 system prompt。
- 自动整理：每当有 8 条未整理消息（4 轮）时，后台用 GLM 5.3 FlashX 合并旧记忆 + 新对话，写回记忆卡并推进 `through_message_id`（0.12.69 起；之前是 DeepSeek Flash）。不阻塞当轮回复，不改角色扮演规则。
- 导入：聊天页顶部「记忆 · 导入其他平台的旧对话 →」/ `#/memory/<id>`；支持 `.txt / .md / .json / .jsonl / .docx / .zip`（普通说话人标签、OpenAI messages 数组、ChatGPT conversations mapping）。只保存整理后的长期记忆，不保存原文件。**单次上限：文件 24MB（base64 JSON 请求 ≤40,000,000 字节），解析后带说话人前缀的对话文本 ≤12,000,000 字**（0.12.195 起；0.12.70–0.12.194 为 500,000 字）。超过 50 万字时自动分段整理，可导入 10MB 文件；同时最多 2 个旧对话在整理，第三个会得到「稍后再试」。
- 设计参考：#1 [OpenClaw Reflect](https://github.com/theprint/openclaw-reflect-skill) 的“立即写入/合并去重/不要把事件堆成清单/不制造内容”，#2 Letta 的“命名 memory blocks 每轮注入 system prompt”，#3 [Generative Agents](https://github.com/joonspk-research/generative_agents) 的反思阈值。详细的采用点见根目录调研笔记。
- 局限：当前是一层压缩（summary 1600 字 + state 800 字 + facts 24 条），不是向量检索；原文（source_text）仍在 system prompt 里。100 轮是否不丢，取决于后台总结是否成功；失败时未总结消息仍由最近 6000 token 历史兜底。

## 隐私与数据边界

- 角色和聊天记录的 API 全部按当前登录账号的 `owner_id` 过滤。站长账号的 `/api/admin/*` 只有充值订单、兑换码审核和玩家主动提交的意见收集箱（0.12.71），不返回任何玩家的角色或消息；没有“管理员看聊天”的入口。
- 服务器访问日志只记录请求路径与状态码，不写请求体和聊天正文；计费/用量日志只记 token 数、金额、模型，不记对话内容。
- 例外的原则（详情见页面 `#/privacy`）：收到有权机关依法出具的正式协查要求，或发生严重危及玩家生命安全的重大事件、相关有权人员正式找到站长时，才按法律要求和最小必要范围调取必要记录。服务器最高权限与管理后台不是同一回事，这条也写在隐私页里。
- 站内入口：首页页脚「隐私说明」、我的页「隐私说明」；`#/privacy` 是公开页面。

## DeepSeek 走领域上游

- 0.12.65 起，`deepseek-flash` / `deepseek-v4-pro`（以及以后 `deepseek*` 开头的模型）和其它非千问模型一样，走领域 `UPSTREAM_BASE` / `UPSTREAM_KEY`，不再读 `KY_DEEPSEEK_KEY` / `KY_DEEPSEEK_BASE`。
- `deepseek-flash` 发给领域的实际模型 ID 是 `deepseek-v4.1-flash-1017`（跨领域 token 只放行了这个同价 Flash 快照；响应会显示 `deepseek-v4.1-flash-1214`）。映射只在发请求时生效，页面/价格/账本仍是 `deepseek-flash`。
- 售价按领域粉丝价 ×2 重定为 `deepseek-flash` 30 / 120、`deepseek-v4-pro` 2567 / 7699 分每百万 token。
- 官方直连时代的 `KY_DEEPSEEK_KEY`、`KY_DEEPSEEK_BASE` 还留在服务器 `app.env`，但代码已不读取，可日后清理。

## 现在还没有（别误会）

- 没有长记忆。只有最近的历史对话（约 6000 token 预算），没有摘要和记忆表。
- **成人向模型路由没有接**。现在走的是通用向模型（GPT / Claude / Gemini / DeepSeek）；所有卡片标记为 `general`。
- 没有内容审核；没有做上线备案和实名。
- 上传只支持文字类文件：`.txt / .md / .json / .docx`；`.doc`（旧格式）/ `.pdf` / PNG 角色卡还没做，旧 `.doc` 请另存为 `.docx`。
- 角色卡可以看，不能改；改的话需要重建或以后补编辑。
- 没有多对话分支、重新生成、重新编辑消息、停止生成。
- 支付宝/微信官方自动回调还没接（需要官方商户凭证）；现有通用 `/api/payments/callback` 接口 + 站长人工审核。

## 看一眼

- [首页（手机）](screenshots/02-home-mobile.png) · [首页（桌面）](screenshots/06-home-desktop.png)
- [整理后的角色卡草稿](screenshots/04-review-mobile.png)
- [聊天（手机）](screenshots/05-chat-mobile.png)
- [角色卡弹层](screenshots/09-card-dialog-mobile.png)
- [玩家选聊天模型](screenshots/11-model-dialog.png) · [聊天页的模型按钮](screenshots/10-chat-model-btn.png) · [新建时也能选](screenshots/13-review-model-select.png)
- [18+ 门](screenshots/01-gate-mobile.png)

截图里用的是留在库里的样例角色「沈栖」。

## 2026-12-20：Gemini 完善过的示例角色（旧版，已由 0.12.6 替换）

Gemini 4 Carbon 先按原型生成 6 张卡，编辑一遍后又修了重名、同质化场景和「卡与示例对不上」的地方。现在库里一共 7 个角色：

| 类型 | 原型 | 角色 | 年龄 | 一眼记住 |
|---|---|---|---|---|
| 剧情向 | 稳重年上 | 顾沉舟 | 34 | 深秋午后的钟表修复师，递给你一杯热茶和修好的相机 |
| 剧情向 | 偏执狼狗 | 霍凛 | 26 | 沉默寡言的保镖，视线永远锁死在你身上 |
| 剧情向 | 年下弟弟 | 林野 | 21 | 暴雨夜敲门的修车铺学徒 |
| 陪伴向 | 欢喜冤家 | 江驰 | 28 | 嘴上不饶人、心里全是你的损友 |
| 陪伴向 | 温柔倾听 | 陈默 | 32 | 深夜修表匠，在滴答声里听你说话 |
| 陪伴向 | 阳光直球 | 许阳 | 24 | 像正午阳光一样毫无保留地闯入你的生活 |

0.12.6 起这 6 张旧示例和沈栖已下架；当前源文件看前面「0.12.6 示例角色换新」一节，旧文件在 `samples/retired/` 留档。

- [7 个角色的列表（桌面）](screenshots/15-showcase-desktop-roster.png) · [手机](screenshots/18-showcase-roster-mobile.png)
- [顾沉舟的开场](screenshots/16-showcase-gu-chenzhou-chat.png) · [霍凛的开场](screenshots/17-showcase-huo-lin-chat.png)

## 怎么跑

需要 Python 3.9+，无第三方依赖。

```bash
cd kuayulingyu

# 用无限同一个上游 key（从 /opt/new-api/app.env 的 ZL_KEY 拿；不要写进代码）
export KY_ZL_KEY='...'

python3 app.py
# → http://127.0.0.1:8781
```

或者直接 `bash run.sh`：没设 `KY_ZL_KEY` 时会从香港服务器的 `/opt/kliyu/app.env` 里读 `ZL_KEY`（用 SSH，不落盘）。

可选环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `KY_ZL_KEY` | 无（必须） | 上游 key；也兼容 `ZL_KEY` |
| `KY_UPSTREAM_BASE` | `https://api.zhankaiai.cn` | 上游地址；兼容 `ZL_BASE` |
| `KY_CHAT_MODEL` | `gemini-3.8-flash` | 聊天模型（旧变量 `KY_MODEL` 仍兼容）；0.12.147 直接从 0.12.143 切上来时，原 Claude 默认角色已迁到 Gemini 3.8 Flash |
| `KY_PARSE_MODEL` | `glm-5.3-flashx` | 整理人设的模型（0.12.105 起；0.12.65 起走领域上游） |
| `KY_CREATIVE_MODEL` | `glm-5.3-flashx` | 创意补全的模型（0.12.105 起；0.12.65 起走领域上游） |
| `KY_PARSE_FALLBACK_MODEL` | `gpt-6.2-sol` | 整理失败后的备用模型 |
| `KY_CREATIVE_FALLBACK_MODEL` | `gpt-6.2-sol` | 创意补全失败后的备用模型 |
| `KY_FREE_PARSE_ENABLED` | `1` | 0.12.89 整理人设免单活动开关；设 0 就全部按原价，不改变已用/未用的 `parse_free_used` |
| `KY_BACKUP_MODEL` | `deepseek-flash` | 备选；上面三个失败时自动兜底 |
| `KY_DEEPSEEK_KEY` | 无 | 已停用（0.12.65 起 DeepSeek 走领域；env 里仍留着，代码不读） |
| `KY_DEEPSEEK_BASE` | `https://api.deepseek.com` | 已停用（同上，代码不读） |
| `KY_POJIA_KEY` | 无 | 破甲组专用 key（2026-12-24 新增）；`POJIA_CHAT_MODELS` 里 4 个模型只走这把 key，只在 env |
| `KY_POJIA_BASE` | 同 `KY_UPSTREAM_BASE` | 破甲组地址；默认和领域同一个 `https://api.zhankaiai.cn` |
| `KY_MODEL_CATALOG_URL` | `https://api.zhankaiai.cn/api/pricing` | 玩家可选模型目录（领域，带 Bearer）；取不到用快照 |
| `KY_PORT` | `8781` | 端口 |
| `KY_HOST` | `127.0.0.1` | 默认只听本机 |
| `KY_DB` | `data/kuayulingyu.db` | SQLite 路径 |

数据在 `data/kuayulingyu.db`。删掉这个文件就清空所有角色和对话。

## 体检 / 自动化

```bash
python3 health_check.py --json   # 没问题 []、exit 0；有问题非空、exit 1
python3 health_check.py          # 写日志式：OK 或打印问题（同一 key 6 小时只告警一次）
```

香港服务器已装 cron：`*/5 * * * * /usr/bin/python3 /opt/kliyu/health_check.py >> /var/log/kliyu_health.log 2>&1`。
检查内容：`/api/health`（ok / upstream_configured / build 与本地 app.py 一致）、首页与静态资源、`/api/models`、`/api/personas`、HTTPS 证书（<14 天告警）、`kliyu.service`、磁盘、可用内存、SQLite `quick_check`。
告警走香港本机 `notify.py` → 企业微信机器人，跨领域消息首行始终带 `【跨领域】`。
`KY_ALERT_WEBHOOK` 仍可作备用。**2027-01-02 起不再 SSH 大陆机。**
长连接由 `kliyu-wecom-bot.service` 保持（`wecom_bot.py`，`WECOM_NOTIFY_ONLY=1`，
只做通知，不接收/回复聊天）；配置在 `/opt/kliyu/wecom.env`（600，不进 git），
路由在 `/opt/kliyu/data/wecom_routes.json`（600，不进 git）。服务模板见
`deploy/kliyu-wecom-bot.service`。

**0.12.112 上线后的聊天一致性巡检**（`site_watch.py`，服务器侧，不依赖站长电脑联网）：
```
*/10 * * * * flock -n /tmp/kliyu-site-watch.lock /usr/bin/python3 /opt/kliyu/site_watch.py >> /var/log/kliyu_site_watch.log 2>&1
```
每 10 分钟在服务器本机查 SQLite + journal：0.12.112 上线后有没有「连续两条相同用户消息」（0.12.110 的聊天显示/重发 bug 回归）或业务 5xx（外网扫描器的 `Unsupported method 501` 会过滤，不算）；有问题直接调 `health_check._send_via_bot()`，经香港本机企业微信机器人发送，正文带 `【跨领域】`；同一组问题 6 小时只推一次，恢复后清状态。`health_check.py` 的 5 分钟 cron 仍负责站点/服务/证书/磁盘等通用健康检查。

充值订单提醒另跑一条 cron（每分钟）：
```
* * * * * flock -n /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py >> /var/log/kliyu_order_alerts.log 2>&1
```
`order_alerts.py` 只读 `orders.status='pending'` 且已点「我已付款」（`paid_at` 非空）的订单，推一条「已付款订单待确认」；不再推刚下单/未付款的订单。同一个订单只推一次。手动测试：`python3 order_alerts.py --test`（发一条测试消息）或 `--dry-run`（只打印）。

新注册用户每天汇总两次（有新增才发；按 `state.user_max_id` 增量，一条消息最多列 20 人）：
```
30 10 * * * flock /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py --user-summary >> /var/log/kliyu_order_alerts.log 2>&1
0 21 * * * flock /tmp/kliyu-order-alerts.lock /usr/bin/python3 /opt/kliyu/order_alerts.py --user-summary >> /var/log/kliyu_order_alerts.log 2>&1
```

## 接口

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/health` | build、模型、上游是否配置 |
| GET | `/api/models` | 玩家可选的聊天模型清单（来自领域 `/api/pricing`，缓存 5 分钟） |
| GET | `/api/personas` | 角色列表 |
| POST | `/api/personas/parse` | 文本 → DeepSeek Flash 整理 + 自动创意补全 → 角色卡草稿（不保存）；0.12.89 起首次免单 |
| POST | `/api/personas` | 创建角色 |
| GET | `/api/personas/<id>` | 角色 + 消息 |
| GET | `/api/personas/<id>/messages` | 只取消息 |
| POST | `/api/personas/<id>/chat` | 发消息；SSE 流式返回 |
| PATCH | `/api/personas/<id>` | `{"chat_model":"claude-sonnet-5-5"}`：给这个角色换聊天模型 |
| DELETE | `/api/personas/<id>` | 删除角色和对话 |

`/chat` 的 SSE：

```
data: {"delta":"不多。"}
...
data: {"done":true,"message_id":3,"model":"gpt-6.3-astra"}
```

失败时发 `{"error":"...","user_message_id":N}`。0.12.110 起服务端**保留**这条用户消息（不扣费、不存半截回复），前端按真实消息列表对齐；同文再发会复用这条未回复消息，不再多插一条。

## 文件

```
kuayulingyu/
├── app.py                标准库 HTTP 服务 + SQLite + 上游调用
├── model_catalog_fallback.json  玩家可选模型目录的快照
├── data/                 SQLite 数据（运行时生成）
├── static/
│   ├── index.html        外壳 + 18+ 门
│   ├── app.js            原生 JS：路由、三个页面、SSE
│   ├── styles.css        暖纸 / 墨绿 / 宋体
│   └── favicon.svg
└── README.md
```

## 设计决定

- **角色年龄必填且必须 ≥ 18**（前后端都验证；也认「二十九」这类中文数字）。这是「全面禁止未成年」在角色一侧的落点。
- Claude 整理只提取不发挥；Gemini 只补空着的创意字段，不覆盖 Claude 已提取的内容；用户确认前不保存。`source_text` 原文完整保留，进系统提示词时是最终依据。
- **模型只是角色背后的脑子。** 同一个角色卡可以换模型来试——换模型不复制角色、不改人设、不清对话；下一句由新模型接着演。
- 每个角色是「玩家选的聊天模型 → DeepSeek Flash」的链。聊天如果打到一半断了，不会假装还有备选；0.12.110 起保留玩家已发出的消息、退回预扣，同文重发复用原消息并让 TA 接着回答。
- 独立数据库，只共用上游渠道。账号、钱包、角色、对话全在跨领域自己的库里，不动无限的用户表。
- `rating` 现在是 `general`。成人向要另起 `adult` 路由（允许成人内容的供应商或自部署模型），和本路由分开。

## 下一步

1. 记忆：摘要 + 用户事实，可看、可改、可删
2. 成人向模型路由
3. 审核 / 年龄核验 / 其他上线前的事（后面再说）

## 装到桌面（PWA · 0.7.0）

- `static/site.webmanifest` → `/manifest.webmanifest`；`static/sw.js` → `/sw.js`（scope `/`）。
- 图标：`static/icon-32.png`、`icon-48.png`、`icon-192.png`、`icon-512.png`、`icon-maskable-512.png`、`apple-touch-icon.png`（和 favicon 同一套双圆标）。
- index.html 里有 manifest / apple-touch-icon / apple-mobile-web-app* / theme-color，并在 load 后注册 service worker。
- `#/install` 按 UA 给 iPhone Safari、安卓 Chrome、电脑 Chrome/Edge、Safari 17+ 的分步说明；有 `beforeinstallprompt` 时，登录页/首页出现「安装」浮条和「一键安装」按钮；「我的」和首页也有「装到桌面」入口。
- service worker 不缓存 `/api/*`；页面与其他同源 GET 网络优先、失败回退缓存。
- Chrome `Page.getAppManifest` 无错误，`Page.getInstallabilityErrors` = `[]`，service worker active scope `/`。

## 测试环境（staging）

- 地址：**https://43.103.0.49**（直接 IP HTTPS，Let's Encrypt 的 shortlived IP 证书，`X-Robots-Tag: noindex, nofollow`）。如果以后在阿里云加 `staging.kliyu.cn` 的 A 记录，可以再换成短域名。
- 该地址用 Caddy 的 `43.103.0.49` 站点 + `issuer acme { profile shortlived }`（6 天 IP 证书，自动续期），全局选项 `default_sni 43.103.0.49` 让不带 SNI 的 IP 访问也能握手；`staging` 的 health_check 阈值改成了 `KY_HEALTH_CERT_MIN_DAYS=3`。
- 香港目录 `/opt/kliyu-staging`，systemd **`kliyu-staging.service`**，监听 `172.31.0.1:8782`（UFW 只放行 Docker 网段）。
- 数据库是 `/opt/kliyu-staging/data/kuayulingyu.db`（建环境时从正式 DB 备份复制）；`data/session_secret` 独立；`app.env` 从正式复制后改 `KY_PORT=8782`、`KY_DB`、`KY_SITE_URL`。
- 分支：**`dev` → 测试环境；`main` → 正式环境**。日常改动都在 `dev`：
  ```bash
  bash deploy/deploy.sh            # 默认 staging：push dev → 测试环境拉取重启 + 体检
  bash deploy/deploy.sh prod       # 确认测试 OK 后：ff dev→main → 正式环境拉取重启 + 体检
  ```
  正式环境只在手动执行 `prod` 时变；staging 只在 dev 分支上走。测试环境没有加 cron 推送，deploy 时会跑 `KY_HEALTH_SITE=... KY_HEALTH_SERVICE=kliyu-staging.service health_check.py --json`。
- 测试环境的登录账号同测试 DB 的快照（含站长和用户）；发邮件也用同一 SMTP，但 `KY_SITE_URL` 是 staging 地址，链接会回测试站。

## 香港部署 / git

- 正式地址：**https://kliyu.cn**（`www.kliyu.cn` 同站），Caddy → `172.31.0.1:8781`，HTTPS 已签。
- 服务器：`43.103.0.49`，独立目录 `/opt/kliyu`，systemd `kliyu.service`。只监听 Docker 网段，不暴露公网端口。
- 代码仓库：<https://github.com/drive687/kliyu>，分支 `main`。`/opt/kliyu` 现在是 git checkout；本机 remote 用 SSH 别名 `github-kliyu`（专用 key，不与无限共用）。
- 改完之后的发布方式（跟无限一样）：

  ```bash
  git add -A && git commit -m "说明"
  bash deploy/deploy.sh
  ```

  `deploy/deploy.sh` 会 push → 香港 `git pull --ff-only` → `systemctl restart kliyu.service` → `health_check.py --json` → 公网 `/api/health` 复查。
- 数据 `/opt/kliyu/data/kuayulingyu.db`、`app.env`（新上游 key）、备份 `app.env.bak.*` 都不进仓库；在服务器本机保存。
- 2026-12-20 切 git 之前的备份：`/opt/kliyu.pre-git-20261220-162557.tar.gz` 和对应目录。
- 体检 cron：每 5 分钟 `/usr/bin/python3 /opt/kliyu/health_check.py >> /var/log/kliyu_health.log 2>&1`。
- 服务器上另有一把只给 kliyu 的 SSH deploy key（`github-kliyu` 别名），用于 `git pull`。

## 0.12.156（2026-12-29）：修复 keep-alive 未读请求体 501 + HEAD 支持，合并 0.12.148–0.12.155 上线正式

- 根因：`/api/personas/<id>/proactive/opened`、`proactive/test`、`/api/worlds/<id>/reset-chat`、`/api/logout` 及 `DELETE` 正常返回 200 时未读取 `Content-Length` 请求体（如 `"{}"`），污染了 Caddy 复用的 HTTP/1.1 keep-alive 连接，导致下一条请求变成 `{}GET` / `{}POST` 返回 501；外部探活 `HEAD /` 也因未实现 `do_HEAD` 返回 501。
- 修复：`Handler` 新增 `_drain_or_close_unread_body()`（2xx/3xx 且 ≤64KB 安全排空，错误响应/大包/`Transfer-Encoding` 置 `Connection: close`），在 `send_json` / `send_static` / `send_image_data` / `send_download` 中统一调用并跳过 `HEAD` 响应体；新增 `do_HEAD`；`do_GET` / `do_DELETE` / `do_PATCH` 补齐未读体关闭与断连保护；`api_chat_interrupt` 标记 `_body_read`。
- 版本：`BUILD = "0.12.156-2026-12-29"`；前端资产无变更，沿用 `FRONTEND_VERSION = "0.12.155"` / `10x ?v=0.12.155` / SW `kliyu-v95-mobile-phone-fix`。
- 正式库安全迁移（保留所有有聊天/记忆/手机/生图记录的旧示例与全部自建世界）：见 `_test/migrate_012156_prod.py`。

## 0.12.157（2026-12-29）：更新「更新公告」（0.12.148–0.12.156 正式发布说明）

- `UPDATE_NOTICE_ID`：`2026-12-28-realtime-theme-world` → `2026-12-29-ios27-phone-roster-mobile`（老用户重新亮红点提醒）。
- 更新公告文案汇总本次正式上线内容：「TA 的小手机」景深液态玻璃视觉与角色专属壁纸/相片/口吻+时钟应用、角色列表分组折叠与性别符号及手机端减负/矮屏公告修复、新示例「程晏如」与退休旧示例处理、新版《夜航三号车厢》（失物箱）、keep-alive 偶发 501 修复。
- 版本：`BUILD = "0.12.157-2026-12-29"` / `FRONTEND_VERSION = "0.12.157"` / `index.html` 10 处 `?v=0.12.157` / SW `kliyu-v96-update-notice`。

## 0.12.158（2026-12-29）：修复「TA 的小手机」备忘录图标顶角裁切溢出

- 根因：`.ky-ios-app .ky-sq { overflow: visible }`（权重 `0,2,0`，为信息红点角标留白）覆盖了 `.ky-sq-notes { overflow: hidden }`（权重 `0,1,0`），导致无圆角的 `.ky-sq-notes-top` 黄色抬头直角突出于 `15px` 圆角外。
- 修复：在 `.ky-phone-page .ky-ios-app .ky-sq-notes` 补 `overflow: hidden` + `clip-path: inset(0 round 15px)`，并给 `.ky-sq-notes-top` 加 `border-radius: 15px 15px 0 0`、`.ky-sq-notes-lines` 加 `border-radius: 0 0 15px 15px`（不动 `.ky-ios-app .ky-sq`，保留信息红点角标）。
- 版本：`BUILD = "0.12.158-2026-12-29"` / `FRONTEND_VERSION = "0.12.158"` / `index.html` 10 处 `?v=0.12.158` / SW `kliyu-v97-memo-icon-clip`。

## 0.12.159（2026-12-29）：默认模型切回 Claude Sonnet 5.5 + 更新公告

- `CHAT_MODEL` 代码默认值及 staging/正式 `app.env` 的 `KY_CHAT_MODEL` 由 `gemini-3.8-flash` 切回 `claude-sonnet-5-5`（`gemini-3.8-flash` 仍在目录可选）。
- 存量数据迁移仅更新未手动改过的默认行（同时排除 `0.12.147` 之前玩家已手动选择 `gemini-3.8-flash` 的角色/世界），保留全部玩家手动选择的模型。
- `UPDATE_NOTICE_ID` 更新为 `2026-12-29-default-claude-sonnet`，更新公告追加：`⑥ 模型已更换为 Claude，老师可手动选择模型。`
- 版本：`BUILD = "0.12.159-2026-12-29"` / `FRONTEND_VERSION = "0.12.159"` / `index.html` 10 处 `?v=0.12.159` / SW `kliyu-v98-default-claude`。

## 0.12.168（2026-12-31）：下架失效 GLM 5.3 Flash 两枚 + 记忆整理模型链 + 手机输入框自动放大（仅 staging）

- 上游体检实测：`glm-5.3-flashx` 还在定价目录/service-status（healthy）/v1/models 里，但真实调用 503「模型不存在或暂未上架」；`glm-5.3-flash` 已不在 `/api/pricing`。两个都加入 `DISABLED_CHAT_MODELS`（`/api/models` 23 → 22），历史价目行保留；旧角色指到它们会回默认 Claude。
- 记忆整理：`MEMORY_MODEL` 默认改 `gemini-3.8-flash`，新增 `MEMORY_FALLBACK_MODEL=gpt-6.2-sol`，链 `gemini-3.8-flash → gpt-6.2-sol → deepseek-flash`；`_summarize_memory` 沿链走（明确报错/两次解析不出 → 下一只；transport error 不重发不换链）；`memory_failures.log` 记录实际失败的模型。**根因**：原 `MEMORY_MODEL=glm-5.3-flashx` 被上游下架，单模型无链，每次 503 → 记忆永远 pending。
- 辅助模型默认一起换：`PARSE_MODEL`/`CREATIVE_MODEL=gpt-6.2-sol`（fallback `gemini-3.8-flash` → deepseek），`IMAGE_DESCRIBE_MODEL=gemini-3.8-flash` + `IMAGE_DESCRIBE_FALLBACK_MODEL=claude-sonnet-5-5`（识图有链、按实际模型计费）。`/api/health` 新增 `memory_model` / `memory_chain` / `image_describe_model` / `image_describe_chain`。
- 手机输入框：≤760px 的可输入控件强制 `font-size:16px`（iOS Safari 对 <16px 输入框聚焦会自动放大整页）；`applyAdaptiveScale()` 的 h 改 `window.innerHeight`（原来 `screen.height` 永远整屏 → 矮屏不生效），双指放大时不重算；`focusout` 后 scale>1 时临时 `maximum-scale=1` 复位、120ms 恢复（不永久禁用缩放）。
- 版本：`BUILD=0.12.168-2026-12-31` / `FRONTEND_VERSION=0.12.168` / index 10 处 `?v=0.12.168` / SW `kliyu-v102-ios-zoom-models-memory`。
- 只上 staging（`origin/dev f4a4d97`）；正式 `/opt/kliyu` 没动。**上线正式时还要删掉正式 app.env 里 4 个 `KY_*=glm-5.3-flash` 的临时 override**（0.12.160 留下的），并记得把正式 0.12.160/0.12.161 两个提交合回 dev（这次 staging 基线不含）。

## 0.12.169（2026-12-31）：角色朋友圈按角色卡发日常（可配图）+ 整段重复回复去重（仅 staging）

- `_seed_moments_if_needed` 不再把 `tagline`/身份简介当动态：新增 `generate_persona_moment(card)`（`MOMENT_MODEL=gemini-3.8-flash → gpt-6.2-sol → deepseek-flash`，`MOMENT_PROMPT` 禁止人物简介、要求今天的具体日常、可给 image 描述），首次进「动态」6 条并发按卡生成；失败的角色不硬塞（下次再试）。
- 新增 `POST /api/personas/<pid>/moments/generate`（30 秒冷却）；「TA 的动态」页多一条「让 TA 发一条」+「配图」勾选。配图走 `gpt-image-2.5` 存入 `moments_images`；配图失败只发文字并回 `image_error`。`/api/health` 增加 `moment_model` / `moment_chain`。
- staging 已把旧的 10 条 persona 动态按角色卡重写（`_test/migrate_012169_moments.py --apply`），又给缺的 162/120 各补一条（120 实测配图时上游生图 401，只返回文字）。
- 重复输出：5 次都是 `grok-4.6` 的回复“整段原样两遍”（如 staging 502：284=142×2；prod 28406/28423/35810）。新增 `collapse_duplicate_reply()`：只在整段是同一段的 2/3/4 倍时收成一份；chat 收尾（存消息 / done.content）和 `pick_history` 都过一遍，另记 `data/chat_duplicate_reply.log`。staging 已修掉剩下的 502；旧 504 被用户删了。
- 版本：`BUILD=0.12.169-2026-12-31` / `?v=0.12.169` / SW `kliyu-v103-role-moments-dedupe`。`0.12.169.1` 把 moment 的 max_tokens 700→2000（粤语/思考型输出会截断 JSON，黄天纵实测）。
- 15:25 后上游 tk1688 渠道大面积 `401 Invalid token`（gpt-6.2-sol / deepseek-flash / claude / grok-4.6 / 生图…），gemini-3.8-flash 200；**不是本次改动**，要等上游恢复。正式站仍未动。

## 0.12.198（2027-01-02）：669 人奖励余额 ¥0.40 + 更新公告

- 目标：上一份《用户余额名单》里的「已用完赠送且充值过」和「使用中（已用赠送、未用完）」两类，按把兑换码算充值的 669 人口径（= 主名单 668 + uid 3 梨）。2027-01-02 19:39:35 快照复核：B 530 + C 139 = 669，集合与 18:55 快照的 669 完全一致。
- 发放（2027-01-02 19:41:14，单事务 669 笔）：`ledger.kind='reward'`、`amount_cents=40`、`detail='奖励余额 ¥0.40'`、`ref='reward-20270102-040'`、`created_at=1798890074`；合计 26,760 分 = ¥267.60。备份 `/opt/kliyu/data/kuayulingyu.db.pre-reward-669-20270102-1945.db`（sqlite backup API，quick_check ok）。
- 账本 labels 加 `reward: "奖励余额"`；`UPDATE_NOTICE_ID` → `2027-01-02-reward-040`，更新公告改为「奖励余额已到账」的说明（两类用户 / 669 人 / ¥0.40 / 我的→账单）。
- 版本：`BUILD = "0.12.198-2027-01-02"` / `FRONTEND_VERSION = "0.12.198"` / index 12 处 `?v=0.12.198`。

## 0.12.200（2027-01-02）：取消注册人数上限；新用户赠送 + 整理免单 3 天未使用过期

- 0.12.198 的奖励公告撤下：`UPDATE_NOTICE_ID` / `UPDATE_NOTICE_TEXT` 恢复上一版 `2027-01-02-model-intros-badges`（5 条模型更新文案）。`reward` 账本标签保留。
- 注册赠送取消人数上限：`REGISTER_BONUS_MAX_USERS` 不再生效（`max_users=0` 不限），`register_bonus_status` 返回 `expire_days=3`；新用户验证邮箱后送 ¥0.20 + 1 次整理人设免单 + 9 个示例角色，3 天内未使用过期。
- 新字段：`users.gift_expires_at / gift_expired_at / gift_expired_cents / parse_free_expires_at / parse_free_expired_at`。回填：赠送到期 = 最早一笔 bonus/gift 入账 + 3 天；免单到期 = created_at + 3 天；`settings.new_user_expiry_v1` 只回填一次。
- 过期规则：到期且 ledger 无任何负数（累计消费 = 0）→ 收回未用赠送（bonus+gift），写 `ledger(kind='gift_expire')` 负数、`users.gift_expired_cents`，`balance_cents` 同步扣减；消费过则把 `gift_expires_at` 置 0（不再过期）。免单到期且 `parse_free_used=0` → `parse_free_expired_at=now`；`free_parse_available` 要求 `parse_free_expires_at > now` 且未过期。`current_user()` 按需即时处理；`init_db()` 启动全量跑一次；后台 `new-user-expiry` 线程每 60 秒。
- 前端：钱包 / 我的 余额下标注「余额已过期：赠送 ¥x 已过期并收回（时间）」及「新用户福利 · 整理人设免单已过期」；注册/验证文案改成「¥0.20 余额 + 1 次整理人设免单 + 9 个示例角色（3 天内未使用会过期）」；管理员页不限人数；新用户福利 hint；账单 labels 加 `gift_expire: "赠送过期"`。
- 版本：`BUILD = "0.12.200-2027-01-02"` / `FRONTEND_VERSION = "0.12.200"` / index 12 处 `?v=0.12.200`。
