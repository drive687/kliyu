#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨领域 · 1vN 多人世界工坊与「剧情 ⇄ 多人」双向记忆互通引擎 v1.0

核心职责：
1. 支持单个账号拥有任意多座独立的 1vN 多人世界（multi_worlds），每座世界支持挂载多本世界书；
2. AI 结构化拆解世界书（公共条目、内嵌/独立角色合并去重、时代/阶层/材质美学锚点、空景场景清单与阶层违和拦截）；
3. 无人物空景聊天背景图生成（默认 9:16 竖屏，可选 3:4 / 16:9，内置高级美学词包与零人物负向约束，按张扣费、失败自动退回）；
4. 剧情单人角色（personas, type='story'）与 1vN 世界角色双向同步：
   - 同名剧情角色自动绑定同一 persona_id（或自动生成对应剧情单人角色），跨多个世界与单聊共用好感与核心记忆；
   - 1vN 群聊对话仅向当前「在场（enabled=1）」角色写入共享在场记忆（严格认知防火墙），在剧情 1v1 单聊时自动注入所属世界观、同世界成员关系与近期群聊在场经历；
   - 剧情 1v1 单聊的长期记忆与近期私聊仅注入该角色本人的 1vN 发言上下文（同场其他角色不可见），实现默契呼应且不串戏泄密。
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import secrets
import sqlite3
import threading
import time
import traceback
from typing import Any, Callable, Dict, List, Optional, Tuple


SCENE_IMAGE_COST_CENTS = 43  # 与全站 gpt-image-2.5 单张 1K 插画定价（¥0.43/张）保持一致
VALID_RATIOS = ("9:16", "3:4", "16:9")
VALID_BG_MODES = ("solid", "gen")
VALID_SCHEDULES = ("natural", "mention", "pov")

# 0.12.149：两张官方世界书的角色原本没写性别 → 列表 ♂/♀ 符号缺失。
# 方铮/徐嘉衡/简畅/陆止：原卡《梧桐四号》写明「四位女室友」；梁清禾：原卡写明女性；
# 周叙白/程雾：原卡无性别字段，按同系列《夜航三号车厢》的 BG 语境暂定女性（可再改）。
SAMPLE_CHAR_GENDERS = {
    "方铮": "female", "徐嘉衡": "female", "简畅": "female", "陆止": "female",
    "梁清禾": "female", "周叙白": "female", "程雾": "female",
}

_world_locks_guard = threading.Lock()
_world_locks: Dict[int, threading.Lock] = {}


def world_lock(world_id: int) -> threading.Lock:
    with _world_locks_guard:
        lk = _world_locks.get(world_id)
        if lk is None:
            lk = threading.Lock()
            _world_locks[world_id] = lk
        return lk


WORLD_SCHEMA = """
CREATE TABLE IF NOT EXISTS multi_worlds (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id        INTEGER NOT NULL,
    name            TEXT    NOT NULL,
    books_json      TEXT    NOT NULL DEFAULT '[]',
    entries_json    TEXT    NOT NULL DEFAULT '[]',
    scenes_json     TEXT    NOT NULL DEFAULT '[]',
    aesthetic_json  TEXT    NOT NULL DEFAULT '{}',
    bg_mode         TEXT    NOT NULL DEFAULT 'gen',
    aspect_ratio    TEXT    NOT NULL DEFAULT '9:16',
    active_scene_id TEXT    NOT NULL DEFAULT '',
    pov_char_id     TEXT    NOT NULL DEFAULT '',
    schedule_mode   TEXT    NOT NULL DEFAULT 'natural',
    chat_model      TEXT    NOT NULL DEFAULT '',
    step            INTEGER NOT NULL DEFAULT 1,
    max_step        INTEGER NOT NULL DEFAULT 1,
    started         INTEGER NOT NULL DEFAULT 0,
    is_sample       INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_multi_worlds_owner
    ON multi_worlds(owner_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS multi_world_chars (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id        INTEGER NOT NULL REFERENCES multi_worlds(id) ON DELETE CASCADE,
    owner_id        INTEGER NOT NULL,
    char_key        TEXT    NOT NULL,
    name            TEXT    NOT NULL,
    role            TEXT    NOT NULL DEFAULT '',
    room            TEXT    NOT NULL DEFAULT '',
    trait           TEXT    NOT NULL DEFAULT '',
    origin          TEXT    NOT NULL DEFAULT 'embedded',
    enabled         INTEGER NOT NULL DEFAULT 1,
    aff             INTEGER NOT NULL DEFAULT 30,
    persona_id      INTEGER NOT NULL DEFAULT 0,
    sync_mode       TEXT    NOT NULL DEFAULT 'synced',
    replies_json    TEXT    NOT NULL DEFAULT '[]',
    sort_order      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mwc_world ON multi_world_chars(world_id, sort_order, id);
CREATE INDEX IF NOT EXISTS idx_mwc_persona ON multi_world_chars(owner_id, persona_id);

CREATE TABLE IF NOT EXISTS multi_world_messages (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id          INTEGER NOT NULL REFERENCES multi_worlds(id) ON DELETE CASCADE,
    owner_id          INTEGER NOT NULL,
    msg_type          TEXT    NOT NULL,
    char_key          TEXT    NOT NULL DEFAULT '',
    speaker_name      TEXT    NOT NULL DEFAULT '',
    speaker_role      TEXT    NOT NULL DEFAULT '',
    scene_id          TEXT    NOT NULL DEFAULT '',
    scene_title       TEXT    NOT NULL DEFAULT '',
    content           TEXT    NOT NULL,
    present_keys_json TEXT    NOT NULL DEFAULT '[]',
    model             TEXT    NOT NULL DEFAULT '',
    cost_cents        INTEGER NOT NULL DEFAULT 0,
    meta_json         TEXT    NOT NULL DEFAULT '{}',
    created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mwm_world ON multi_world_messages(world_id, id);

CREATE TABLE IF NOT EXISTS multi_world_images (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    world_id        INTEGER NOT NULL REFERENCES multi_worlds(id) ON DELETE CASCADE,
    owner_id        INTEGER NOT NULL,
    scene_id        TEXT    NOT NULL DEFAULT '',
    aspect_ratio    TEXT    NOT NULL DEFAULT '9:16',
    prompt          TEXT    NOT NULL DEFAULT '',
    model           TEXT    NOT NULL DEFAULT 'gpt-image-2.5',
    cost_cents      INTEGER NOT NULL DEFAULT 0,
    mime            TEXT    NOT NULL DEFAULT 'image/webp',
    image           BLOB    NOT NULL,
    created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mwi_world ON multi_world_images(world_id, id DESC);

CREATE TABLE IF NOT EXISTS multi_world_idempotency (
    owner_id        INTEGER NOT NULL,
    scope           TEXT    NOT NULL,
    req_key         TEXT    NOT NULL,
    req_hash        TEXT    NOT NULL,
    response_json   TEXT    NOT NULL,
    created_at      INTEGER NOT NULL,
    PRIMARY KEY (owner_id, scope, req_key)
);
"""


SAMPLE_WORLDBOOK_TEXT = "\n".join([
    "# 世界背景：梧桐四号（v2.2）",
    "一栋三层红砖洋房，老木地板踩上去会轻响。门前有微湿石砖路与木质猫屋，住着断尾橘白猫「老四」。",
    "",
    "## 空间地图",
    "1F：门厅旧藤椅、半开放厨房与六人宵夜桌。",
    "2F：共享书房（策展画册）与露台录音角。",
    "3F：朝南绘图间（南间）与储物阁楼。",
    "",
    "## 合租公约",
    "1. 23:00 后走廊轻声，二楼露台留缝给老四避雨。",
    "2. 宵夜桌用完即收，冰箱第二层按姓名日期摆放。",
    "3. 各自房门敲两下再进，公共账单每月 1 号核对。",
    "",
    "## 内嵌角色设定",
    "- 方铮｜建筑结构师｜3F 南间：克制务实，说话简短利落，习惯先把灯和窗户检查一遍。",
    "- 徐嘉衡｜咖啡烘焙师｜1F 吧台：温和细心，记得每个人晚睡习惯，管着冰箱账本。",
    "- 简畅｜策展文案｜2F 书房：直爽锐利，宵夜桌最爱斗嘴，却最护着屋里人。",
    "- 陆止｜声音设计师｜2F 露台：慢热观察型，常戴半边耳机，留意雨声和猫的动静。",
    "",
    "## 可选聊天场景",
    "1. 雨夜宵夜桌（22:40 一楼餐厅）",
    "2. 清晨三楼露台（07:50 露台与南间门口）",
    "3. 周末搬箱整理日（14:20 门厅与旧藤椅旁）",
])

ADDON_WORLDBOOK_TEXT = "\n".join([
    "# 梧桐四号 · 雨季附卷与邻里往来",
    "梅雨季老洋房一楼潮气重，除湿机归方铮定时清理，黑胶架湿度计由陆止盯着。",
    "",
    "## 邻里与访客规则",
    "隔壁「青禾金工」主理人梁清禾偶而在周末傍晚送修好的铜门把手过来，一般在一楼餐厅落座喝茶。",
    "",
    "## 内嵌角色设定",
    "- 梁清禾｜高级珠宝设计师｜邻院访客：克制温柔，语速偏慢，替人圆场但不替人做主。",
    "",
    "## 可选聊天场景",
    "1. 梅雨夜一楼壁炉茶席（21:30 除湿机微响与温茶）",
])

SECOND_SAMPLE_TEXT = "\n".join([
    "# 世界背景：夜航三号车厢",
    "开往北岸港口的跨海夜行列车，三号软卧与尽头餐车灯色微暗，窗外是潮声与偶尔掠过的航标灯。",
    "",
    "## 车厢公约",
    "1. 午夜十二点后走廊放轻脚步，餐车吧台留一盏暖黄台灯。",
    "2. 车厢信号断续，重要的事当面说清。",
    "",
    "## 内嵌角色设定",
    "- 梁清禾｜高级珠宝设计师｜3A 包厢：带着待送展的金工匣子北上，克制从容，总备着温水。",
    "- 周叙白｜夜班餐车调酒师｜餐车吧台：话少手稳，能听出谁心里藏着事，只递热饮不追问。",
    "- 程雾｜纪实摄影记者｜3B 包厢：敏锐坦率，相机不拍同车熟人，喜欢在车厢连接处吹风。",
    "",
    "## 可选聊天场景",
    "1. 午夜跨海餐车吧台（00:15 暖黄台灯与窗外海雾）",
    "2. 清晨靠港观景车窗（06:20 灰蓝海面与热咖啡）",
])

SAMPLE_TPL_IMAGES = {
    "exterior": "/static/world-scene-exterior.jpg",
    "supper": "/static/world-scene-supper.jpg",
    "terrace": "/static/world-scene-terrace.jpg",
    "moving": "/static/world-scene-moving.jpg",
}

SAMPLE_PARSED = {
    "entries": [
        {"id": "wb1", "kind": "空间", "title": "三层红砖洋房动线", "body": "1F 门厅旧藤椅与宵夜桌为主要群聊共享区；2F 书房与露台适合小范围对话；3F 南间与阁楼承载私人空间与主线线索。"},
        {"id": "wb2", "kind": "公约", "title": "合租公约四则", "body": "晚 23:00 后走廊轻声；宵夜桌用完即收；雨天留半扇窗缝照顾老四；房门敲两下再开，每月 1 号核对账单。"},
        {"id": "wb3", "kind": "关系", "title": "常驻伙伴与关系网", "body": "四位同屋均处初搬同屋阶段，互不越界。断尾橘白猫「老四」不占发言位，仅通过环境旁白自然穿插。"},
        {"id": "wb4", "kind": "防串戏", "title": "记忆隔离规则", "body": "仅发生在共享空间且对方在场的对话才会同步进入各自记忆分区；私聊与好感变动彼此不可见。"},
    ],
    "chars": [
        {"id": "c_fz", "name": "方铮", "role": "建筑结构师", "room": "3F 南间", "trait": "克制务实，说话简短利落，习惯先把灯和窗户检查一遍。", "origin": "embedded", "enabled": True, "aff": 35, "replies": ["行，放桌上就行，我把边角那沓图纸挪开点。", "窗缝我刚留了两指宽，老四半夜想透气自己能过去。"]},
        {"id": "c_xj", "name": "徐嘉衡", "role": "咖啡烘焙师", "room": "1F 吧台", "trait": "温和细心，记得每个人晚睡的习惯，管着冰箱账本。", "origin": "embedded", "enabled": True, "aff": 32, "replies": ["刚温了一壶大麦茶，不顶眠，顺手给你倒半杯。", "记在小黑板上了，回头月结的时候大家一起看。"]},
        {"id": "c_jc", "name": "简畅", "role": "策展文案", "room": "2F 书房", "trait": "直爽锐利，最容易在宵夜桌起头斗嘴，却最护着屋里人。", "origin": "embedded", "enabled": True, "aff": 34, "replies": ["算你有眼光，这家的热宵夜晚二十分钟都抢不到。", "下周六那个小展我正好有票，想去的话早点吱声。"]},
        {"id": "c_lz", "name": "陆止", "role": "声音设计师", "room": "2F 露台", "trait": "慢热观察型，总戴着半边耳机，常留意雨声和猫的动静。", "origin": "embedded", "enabled": True, "aff": 31, "replies": ["嗯，刚录完一段檐口滴水的声底，挺安静的。", "你慢慢说，我耳机挂脖子上呢，没放音乐。"]},
    ],
    "scenes": [
        {"id": "s_supper", "title": "雨夜宵夜桌", "meta": "22:40 · 一楼餐厅与旧藤椅", "prompt": "细雨打湿红砖窗格，暖黄吊灯下的长木宵夜桌与角落旧藤椅，空景无人物。", "tplKey": "supper", "selected": True, "generated": False},
        {"id": "s_terrace", "title": "清晨三楼露台", "meta": "07:50 · 露台与南间门口", "prompt": "敞开的木格玻璃门、红砖矮墙、帆布躺椅与清晨阳光下的红陶地砖，空景无人物。", "tplKey": "terrace", "selected": True, "generated": False},
        {"id": "s_moving", "title": "周末搬箱整理日", "meta": "14:20 · 门厅与旧藤椅旁", "prompt": "斜照午后阳光下的旧藤椅、未拆封纸箱与老木走廊，空景无人物。", "tplKey": "moving", "selected": False, "generated": False},
    ],
    "aesthetic": {
        "era": "当代上海梧桐区 · 历史红砖洋房",
        "classTone": "隐形老钱与独立创作人混居 · 克制松弛",
        "material": "低饱和电影自然光 · 实木红砖亚麻真实材质",
        "customNote": "",
    },
}


WORLDBOOK_PARSE_PROMPT = """你是「跨领域」1vN 多人世界结构化拆解与阶层审美校验器。
玩家上传了一本或多本世界书文本。请将其拆解为严格合法的 JSON 对象（不要输出解释、Markdown 围栏或多余文字）：

{
  "entries": [
    {"kind": "空间|公约|关系|背景|规则", "title": "条目短标题（≤18字）", "body": "公共设定摘要（≤140字，所有在场角色共享只读）"}
  ],
  "chars": [
    {
      "name": "角色姓名（≤10字）",
      "role": "身份/职业定位（≤12字）",
      "room": "常驻空间/房间（≤12字）",
      "trait": "性格、说话特征与生活习惯（≤70字）",
      "replies": ["符合其口吻的自然短句样本1（≤32字）", "自然短句样本2（≤32字）"]
    }
  ],
  "aesthetic": {
    "era": "时代与地域语境（如：当代上海梧桐区 · 旧红砖洋房）",
    "classTone": "核心角色阶层与气质基准（如：隐形老钱与独立设计师混居 · 克制松弛）",
    "material": "空间材质与光影基调（如：低饱和电影自然光 · 实木红砖亚麻真实肌理）"
  },
  "scenes": [
    {
      "title": "场景短名（≤16字）",
      "meta": "时间或空间方位（≤20字）",
      "prompt": "纯空景无人物环境视觉描述（≤80字，严禁出现任何人物、肖像或文字水印）",
      "mismatch": false,
      "mismatchReason": "",
      "replacements": []
    }
  ]
}

严格规则：
1. entries 提取 3~8 条核心公共设定，合并多本世界书中的重复段落。
2. 若 include_embedded 为 false，chars 返回空数组 []；若为 true，提取原文中所有明确出现的角色（去重，最多 10 人）。
3. scenes 提取 2~5 个适合作为聊天背景的公共或半公共空间，prompt 必须描述「无人物空景」。
4. 【阶层一致性校验】：对比 aesthetic.classTone（角色身份档次）与每个场景。若角色属于世家/老钱/豪门/高阶精英/贵族，却出现廉价塑料桌路边大排档、杂乱城中村小摊等严重割裂场景，必须将该场景的 mismatch 设为 true，mismatchReason 写明冲突原因，并在 replacements 给出 3 个同阶层高审美替代方案 [{"name": "替代场景名", "prompt": "同阶层高级无人物空景描述"}]。正常一致的场景 mismatch 为 false。
5. 只依据原文提取，不套用 AI 套话词族。"""


DEFAULT_MISMATCH_REPLACEMENTS = [
    {"name": "深夜预约制私厨吧台", "prompt": "低照明预约制私厨吧台，深胡桃木台面与石材肌理，微距暖光克制高级，空景无人物。"},
    {"name": "老洋房庭院宵夜长桌", "prompt": "雨后老洋房庭院里的长木餐桌与温暖庭院灯，红砖绿植低饱和电影感，空景无人物。"},
    {"name": "黑胶听音室微醺角落", "prompt": "胡桃木黑胶架、真皮单人沙发与低角度壁灯，安静私密的听音室空景无人物。"},
]


def _now() -> int:
    return int(time.time())


def _clean(val: Any, limit: int = 0) -> str:
    s = str(val or "").replace("\x00", "").strip()
    return s[:limit] if limit > 0 else s


def _loads(raw: Any, fallback: Any) -> Any:
    if not raw:
        return fallback
    if isinstance(raw, (dict, list)):
        return raw
    try:
        out = json.loads(str(raw))
        return out if type(out) is type(fallback) else fallback
    except Exception:
        return fallback


def _wtitle(name: str) -> str:
    n = _clean(name, 60) or "未命名世界"
    return n if ("《" in n or "》" in n) else f"《{n}》"


def init_world_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(WORLD_SCHEMA)


def on_persona_deleting(conn: sqlite3.Connection, persona_id: int, owner_id: int) -> None:
    """当用户在「剧情」栏删除某个单人角色时，解除其与 1vN 世界角色的绑定，不破坏世界本身。"""
    conn.execute(
        "UPDATE multi_world_chars SET persona_id = 0, sync_mode = 'isolated' "
        "WHERE owner_id = ? AND persona_id = ?",
        (owner_id, persona_id),
    )


def _check_class_mismatch(class_tone: str, scene_title: str, scene_prompt: str) -> Tuple[bool, str]:
    high_kw = re.search(r"老钱|世家|豪门|富家|贵族|财阀|总裁|高定|名流|藏家|大少|千金|精英", class_tone)
    low_kw = re.search(r"塑料凳|塑料桌|路边大排档|路边摊|一次性桌布|强荧光白灯|廉价快餐|脏摊", scene_title + " " + scene_prompt)
    if high_kw and low_kw:
        return True, f"角色阶层基准为「{class_tone[:24]}」，出现塑料桌路边大排档会导致空间审美与身份严重割裂。"
    return False, ""


def fallback_parse_books(books: List[Dict[str, Any]], include_embedded: bool) -> Dict[str, Any]:
    """当上游模型超时或文本极短时的确定性兜底解析器（支持多本世界书合并去重）。"""
    all_entries: List[Dict[str, Any]] = []
    all_chars: List[Dict[str, Any]] = []
    all_scenes: List[Dict[str, Any]] = []
    seen_entry: set = set()
    seen_char: set = set()
    seen_scene: set = set()

    for b_idx, book in enumerate(books):
        raw = _clean(book.get("text"))
        if not raw:
            continue
        is_sample = bool(book.get("is_sample")) or ("梧桐四号（v2.2）" in raw and "断尾橘白猫" in raw)
        if is_sample:
            src = json.loads(json.dumps(SAMPLE_PARSED))
            for en in src["entries"]:
                if en["title"] not in seen_entry:
                    seen_entry.add(en["title"])
                    all_entries.append(en)
            if include_embedded:
                for ch in src["chars"]:
                    if ch["name"] not in seen_char:
                        seen_char.add(ch["name"])
                        all_chars.append(ch)
            for sc in src["scenes"]:
                if sc["title"] not in seen_scene:
                    seen_scene.add(sc["title"])
                    all_scenes.append(sc)
            continue

        tag_suffix = f" · 书{b_idx + 1}" if len(books) > 1 else ""
        lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
        cur_title = _clean(book.get("name"), 24) or "核心设定概览"
        cur_title = re.sub(r"\.(md|txt|json|docx)$", "", cur_title, flags=re.I)
        buf: List[str] = []

        def flush_buf(title: str) -> None:
            if not buf:
                return
            if title not in seen_entry and len(all_entries) < 10:
                seen_entry.add(title)
                kind = "公约" if "公约" in title or "规则" in title else ("空间" if "空间" in title or "地图" in title else "设定")
                all_entries.append({
                    "id": f"wb_{b_idx}_{len(all_entries)}",
                    "kind": kind + tag_suffix,
                    "title": title[:24],
                    "body": " ".join(buf)[:160],
                })
            buf.clear()

        for line in lines:
            if re.match(r"^#{1,3}\s+", line):
                flush_buf(cur_title)
                cur_title = re.sub(r"^#{1,3}\s+", "", line).strip()
                continue
            buf.append(line)
            if include_embedded:
                m = re.match(r"^[-*•]\s*([^｜|：:\s]{1,10})\s*[｜|：:]\s*(.+)$", line)
                if m:
                    cname = m.group(1).strip()
                    desc = m.group(2).strip()
                    if cname and cname not in seen_char and len(all_chars) < 12:
                        seen_char.add(cname)
                        parts = [p.strip() for p in re.split(r"[｜|：:]", desc) if p.strip()]
                        role = parts[0][:14] if parts else "世界成员"
                        room = parts[1][:14] if len(parts) > 2 else "共享空间"
                        trait = parts[-1][:80] if len(parts) > 1 else desc[:80]
                        all_chars.append({
                            "id": f"emb_{b_idx}_{len(all_chars)}",
                            "name": cname,
                            "role": role,
                            "room": room,
                            "trait": trait,
                            "origin": "embedded",
                            "enabled": True,
                            "aff": 30,
                            "replies": ["我听到了，先按我们说好的节奏走。", "这事我记下了，回头单独细聊。"],
                        })
            if re.search(r"场景|大厅|书店|露台|餐厅|客厅|车厢|吧台|咖啡|走廊|茶席|庭院", line) and len(line) <= 48:
                stitle = re.sub(r"^[\d.\-*•\s]+", "", line)
                stitle = stitle.split("（")[0].split("(")[0].strip()[:18]
                if stitle and stitle not in seen_scene and len(all_scenes) < 6:
                    seen_scene.add(stitle)
                    all_scenes.append({
                        "id": f"sc_{b_idx}_{len(all_scenes)}",
                        "title": stitle,
                        "meta": f"来自世界书{b_idx + 1}" if len(books) > 1 else "世界书提取",
                        "prompt": f"{line}，柔和克制自然光，空景无人物氛围图。",
                        "tplKey": None,
                        "selected": len(all_scenes) < 2,
                        "generated": False,
                    })
        flush_buf(cur_title)

    if not any("防串戏" in str(e.get("kind", "")) for e in all_entries):
        all_entries.append({
            "id": "wb_iso",
            "kind": "防串戏",
            "title": "记忆隔离与单聊互通规则",
            "body": "各角色仅共享其在场时的公共对话；剧情单聊内容与好感仅该角色本人知晓，同世界他人不可见。",
        })
    if not all_scenes:
        all_scenes = [
            {"id": "sc_def_1", "title": "主公共聚集空间", "meta": "默认提取", "prompt": "安静克制的共享室内公共空间，柔和自然窗光与真实木石肌理，空景无人物。", "tplKey": None, "selected": True, "generated": False},
            {"id": "sc_def_2", "title": "傍晚室外一角", "meta": "默认提取", "prompt": "黄昏微风与暖色壁灯下的室外露台角落，低饱和电影留白，空景无人物。", "tplKey": None, "selected": False, "generated": False},
        ]
    aesthetic = dict(SAMPLE_PARSED["aesthetic"]) if any(b.get("is_sample") for b in books) else {
        "era": "依世界书语境自动匹配",
        "classTone": "按核心角色身份统一空间档次",
        "material": "克制自然光比 · 真实材质无塑料感",
        "customNote": "",
    }
    for sc in all_scenes:
        mm, reason = _check_class_mismatch(aesthetic["classTone"], sc["title"], sc["prompt"])
        if mm:
            sc["mismatch"] = True
            sc["mismatchReason"] = reason
            sc["replacements"] = list(DEFAULT_MISMATCH_REPLACEMENTS)
    return {
        "entries": all_entries[:10],
        "chars": all_chars[:12],
        "scenes": all_scenes[:6],
        "aesthetic": aesthetic,
    }


def normalize_parsed_world(raw: Dict[str, Any], books: List[Dict[str, Any]], include_embedded: bool) -> Dict[str, Any]:
    base = fallback_parse_books(books, include_embedded)
    if not isinstance(raw, dict):
        return base
    entries: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw.get("entries") or []):
        if not isinstance(item, dict):
            continue
        title = _clean(item.get("title"), 28)
        body = _clean(item.get("body"), 220)
        if title and body:
            entries.append({
                "id": _clean(item.get("id"), 32) or f"wb_ai_{idx}",
                "kind": _clean(item.get("kind"), 16) or "设定",
                "title": title,
                "body": body,
            })
    if not entries:
        entries = base["entries"]
    elif not any("防串戏" in e["kind"] for e in entries):
        entries.append({
            "id": "wb_iso",
            "kind": "防串戏",
            "title": "记忆隔离与单聊互通规则",
            "body": "各角色仅共享其在场时的公共对话；剧情单聊内容与好感仅该角色本人知晓，同世界他人不可见。",
        })

    chars: List[Dict[str, Any]] = []
    if include_embedded:
        seen_names: set = set()
        for idx, item in enumerate(raw.get("chars") or []):
            if not isinstance(item, dict):
                continue
            name = _clean(item.get("name"), 20)
            if not name or name in seen_names:
                continue
            seen_names.add(name)
            reps = [_clean(x, 60) for x in (item.get("replies") or []) if _clean(x, 60)]
            if not reps:
                reps = ["我听到了，按我们的节奏来。", "这事我记下了，晚点单独聊。"]
            chars.append({
                "id": _clean(item.get("id"), 32) or f"c_ai_{idx}",
                "name": name,
                "role": _clean(item.get("role"), 20) or "世界成员",
                "room": _clean(item.get("room"), 20) or "共享空间",
                "trait": _clean(item.get("trait"), 120) or "性格鲜明，保留独立记忆分区。",
                "origin": "embedded",
                "enabled": True,
                "aff": 30,
                "replies": reps[:3],
            })
        if not chars:
            chars = base["chars"]

    aes_in = raw.get("aesthetic") if isinstance(raw.get("aesthetic"), dict) else {}
    aesthetic = {
        "era": _clean(aes_in.get("era"), 60) or base["aesthetic"]["era"],
        "classTone": _clean(aes_in.get("classTone"), 60) or base["aesthetic"]["classTone"],
        "material": _clean(aes_in.get("material"), 60) or base["aesthetic"]["material"],
        "customNote": _clean(aes_in.get("customNote"), 100),
    }

    scenes: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw.get("scenes") or []):
        if not isinstance(item, dict):
            continue
        title = _clean(item.get("title"), 24)
        prompt = _clean(item.get("prompt"), 180)
        if not title:
            continue
        if not prompt:
            prompt = f"{title}，克制自然光比，无人物空景氛围图。"
        mm = bool(item.get("mismatch"))
        reason = _clean(item.get("mismatchReason") or item.get("mismatch_reason"), 120)
        if not mm:
            mm, reason = _check_class_mismatch(aesthetic["classTone"], title, prompt)
        reps_raw = item.get("replacements") if isinstance(item.get("replacements"), list) else []
        reps_clean = []
        for r in reps_raw[:3]:
            if isinstance(r, dict) and _clean(r.get("name"), 24) and _clean(r.get("prompt"), 180):
                reps_clean.append({"name": _clean(r["name"], 24), "prompt": _clean(r["prompt"], 180)})
        if mm and not reps_clean:
            reps_clean = list(DEFAULT_MISMATCH_REPLACEMENTS)
        scenes.append({
            "id": _clean(item.get("id"), 32) or f"sc_ai_{idx}",
            "title": title,
            "meta": _clean(item.get("meta"), 32) or "世界书场景",
            "prompt": prompt,
            "tplKey": item.get("tplKey") if item.get("tplKey") in SAMPLE_TPL_IMAGES else None,
            "selected": idx < 2,
            "generated": False,
            "mismatch": mm,
            "mismatchReason": reason,
            "overrideRisk": False,
            "replacements": reps_clean,
        })
    if not scenes:
        scenes = base["scenes"]

    return {
        "entries": entries[:10],
        "chars": chars[:12],
        "scenes": scenes[:6],
        "aesthetic": aesthetic,
    }


def _story_personas_by_name(conn: sqlite3.Connection, owner_id: int) -> Dict[str, int]:
    rows = conn.execute(
        "SELECT id, name, card FROM personas WHERE owner_id = ? ORDER BY is_sample ASC, id ASC",
        (owner_id,),
    ).fetchall()
    out: Dict[str, int] = {}
    for r in rows:
        cname = _clean(r["name"], 60)
        if not cname or cname in out:
            continue
        card = _loads(r["card"], {})
        if card.get("type") == "story":
            out[cname] = int(r["id"])
    return out


def sync_world_chars_to_personas(
    conn: sqlite3.Connection,
    owner_id: int,
    world_id: int,
    default_model: str,
    normalize_card_fn: Callable[[Any, str], Dict[str, Any]],
) -> None:
    """确保 1vN 世界中开启「剧情互通」的角色与单人剧情库（personas）双向绑定。

    - 若玩家已有同名剧情型角色（无论来自原单人卡还是另一座 1vN 世界），自动复用同一个 persona_id，
      实现跨多个 1vN 世界 + 单人剧情的记忆与好感互通；
    - 若尚无该角色的单人剧情卡，自动生成一张剧情型角色卡，让玩家切到「剧情」栏即可单独私聊。
    """
    wrow = conn.execute(
        "SELECT * FROM multi_worlds WHERE id = ? AND owner_id = ?",
        (world_id, owner_id),
    ).fetchone()
    if not wrow:
        return
    world_name = _wtitle(wrow["name"])
    is_sample = int(wrow["is_sample"] or 0)
    chat_model = _clean(wrow["chat_model"], 80) or default_model
    entries = _loads(wrow["entries_json"], [])
    chars = conn.execute(
        "SELECT * FROM multi_world_chars WHERE world_id = ? AND owner_id = ? ORDER BY sort_order, id",
        (world_id, owner_id),
    ).fetchall()
    story_by_name = _story_personas_by_name(conn, owner_id)
    ts = _now()

    for c in chars:
        cid = int(c["id"])
        cname = _clean(c["name"], 60)
        sync_mode = _clean(c["sync_mode"], 20) or "synced"
        pid = int(c["persona_id"] or 0)
        if sync_mode == "isolated" or not cname or cname == "待命名角色":
            if pid != 0:
                conn.execute("UPDATE multi_world_chars SET persona_id = 0 WHERE id = ?", (cid,))
            continue

        valid_pid = 0
        if pid > 0:
            exists = conn.execute(
                "SELECT id FROM personas WHERE id = ? AND owner_id = ?",
                (pid, owner_id),
            ).fetchone()
            if exists:
                valid_pid = int(exists["id"])

        if not valid_pid and cname in story_by_name:
            valid_pid = story_by_name[cname]

        if not valid_pid:
            # 自动为该世界书角色创建对应的剧情型单人卡，使其出现在「剧情」栏并支持完整 1v1 记忆互通
            peers = [
                f"{_clean(o['name'])}（{_clean(o['role'])}，{_clean(o['room'])}）"
                for o in chars if int(o["id"]) != cid and _clean(o["name"])
            ]
            bg_lines = [f"来自 1vN 多人世界 {world_name}，常驻空间：{_clean(c['room']) or '共享空间'}。"]
            for en in entries[:4]:
                if isinstance(en, dict) and en.get("title") and en.get("body"):
                    bg_lines.append(f"【{en['title']}】{en['body']}")
            if peers:
                bg_lines.append("同世界日常相处的成员：" + "、".join(peers[:6]) + "。")
            reps = _loads(c["replies_json"], [])
            first_line = _clean(reps[0], 200) if reps else "这会儿只有我们两个，在那边没说完的话可以慢慢聊。"
            greeting = f"（刚从{world_name}的公共区出来，顺手带上门看向你）{first_line}"
            lorebook = []
            for idx, en in enumerate(entries[:6]):
                if isinstance(en, dict) and en.get("title") and en.get("body"):
                    lorebook.append({
                        "name": _clean(en["title"], 40),
                        "keys": [_clean(en["title"], 12)],
                        "constant": idx < 2,
                        "order": 100 - idx * 10,
                        "content": _clean(en["body"], 800),
                    })
            raw_card = {
                "name": cname,
                "tagline": f"{_clean(c['role']) or '世界成员'} · 互通 {world_name}",
                "type": "story",
                "gender": SAMPLE_CHAR_GENDERS.get(cname, "") if is_sample else "",
                "age": "25",
                "relation": f"与你同在 {world_name}（{_clean(c['room']) or '共享空间'}），单聊与群聊共用记忆",
                "personality": [_clean(c["trait"], 120) or "性格鲜明，说话自然克制"],
                "voice": f"日常口语短句，符合「{_clean(c['role'])}」身份与「{_clean(c['trait'], 80)}」气质，不讲客服套话。",
                "background": "\n".join(bg_lines),
                "scenario": f"在 {world_name} 公共空间之外与你单独私聊，记得群聊里其在场时发生的事。",
                "greeting": greeting,
                "lorebook": lorebook,
            }
            card = normalize_card_fn(raw_card, cname)
            card["type"] = "story"
            if not card.get("age"):
                card["age"] = "25"
            source_text = f"{cname}｜{_clean(c['role'])}｜{_clean(c['room'])}：{_clean(c['trait'])}\n" + "\n".join(bg_lines)
            cur = conn.execute(
                "INSERT INTO personas(owner_id, name, card, source_text, chat_model, created_at, updated_at, is_sample) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (owner_id, cname, json.dumps(card, ensure_ascii=False), source_text[:4000], chat_model, ts, ts, is_sample),
            )
            valid_pid = int(cur.lastrowid)
            conn.execute(
                "INSERT INTO messages(persona_id, role, content, model, created_at) VALUES (?, 'assistant', ?, 'greeting', ?)",
                (valid_pid, greeting, ts),
            )
            story_by_name[cname] = valid_pid

        if valid_pid != pid:
            conn.execute("UPDATE multi_world_chars SET persona_id = ? WHERE id = ?", (valid_pid, cid))
        # 若跨多个世界绑定了同一 persona_id，统一对齐最新好感度
        peer_aff_row = conn.execute(
            "SELECT MAX(aff) AS m_aff FROM multi_world_chars WHERE owner_id = ? AND persona_id = ?",
            (owner_id, valid_pid),
        ).fetchone()
        if peer_aff_row and peer_aff_row["m_aff"] is not None:
            synced_aff = max(int(c["aff"] or 30), int(peer_aff_row["m_aff"]))
            conn.execute(
                "UPDATE multi_world_chars SET aff = ? WHERE owner_id = ? AND persona_id = ?",
                (synced_aff, owner_id, valid_pid),
            )


def seed_sample_worlds_if_needed(
    conn: sqlite3.Connection,
    owner_id: int,
    default_model: str,
    normalize_card_fn: Callable[[Any, str], Dict[str, Any]],
) -> None:
    """首次进入时为账号预置 2 座可玩的 1vN 多人世界（展示多世界并存、单世界多世界书、以及与剧情栏双向互通）。"""
    flag_key = f"multi_world_seeded_{owner_id}"
    already = conn.execute("SELECT value FROM settings WHERE key = ?", (flag_key,)).fetchone()
    if already:
        return
    conn.execute(
        "INSERT OR REPLACE INTO settings(key, value) VALUES (?, '1')",
        (flag_key,),
    )
    existing = conn.execute("SELECT 1 FROM multi_worlds WHERE owner_id = ? LIMIT 1", (owner_id,)).fetchone()
    if existing:
        return

    ts = _now()
    # 世界 1：《梧桐四号》v2.2（挂载 2 本世界书 + 2 张预置空景图）
    w1_books = [
        {"id": "sample_main", "name": "wutong4_v2.2_worldbook_with_chars.md", "chars": len(SAMPLE_WORLDBOOK_TEXT), "text": SAMPLE_WORLDBOOK_TEXT, "is_sample": True, "charged": True},
        {"id": "sample_rain", "name": "wutong4_rainy_notes.md", "chars": 96, "text": "# 雨季附记\n梅雨季一楼除湿机每晚十点清空水箱，门厅伞桶常备两把长柄黑伞。", "is_sample": True, "charged": True},
    ]
    w1_entries = list(SAMPLE_PARSED["entries"]) + [
        {"id": "wb_rain", "kind": "附卷 · 书2", "title": "雨季除湿与门厅备忘", "body": "梅雨季一楼除湿机每晚十点清空水箱，门厅伞桶常备两把公用长柄黑伞。"}
    ]
    w1_scenes = json.loads(json.dumps(SAMPLE_PARSED["scenes"]))
    w1_scenes[0]["generated"] = True
    w1_scenes[0]["generatedRatio"] = "9:16"
    w1_scenes[0]["imageUrl"] = SAMPLE_TPL_IMAGES["supper"]
    w1_scenes[1]["generated"] = True
    w1_scenes[1]["generatedRatio"] = "9:16"
    w1_scenes[1]["imageUrl"] = SAMPLE_TPL_IMAGES["terrace"]

    cur1 = conn.execute(
        "INSERT INTO multi_worlds(owner_id, name, books_json, entries_json, scenes_json, aesthetic_json, "
        "bg_mode, aspect_ratio, active_scene_id, pov_char_id, schedule_mode, chat_model, step, max_step, started, is_sample, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, 'gen', '9:16', 's_supper', 'c_fz', 'natural', ?, 4, 4, 1, 1, ?, ?)",
        (
            owner_id,
            "《梧桐四号》v2.2",
            json.dumps(w1_books, ensure_ascii=False),
            json.dumps(w1_entries, ensure_ascii=False),
            json.dumps(w1_scenes, ensure_ascii=False),
            json.dumps(SAMPLE_PARSED["aesthetic"], ensure_ascii=False),
            default_model,
            ts - 120,
            ts - 60,
        ),
    )
    w1_id = int(cur1.lastrowid)
    w1_present = [c["id"] for c in SAMPLE_PARSED["chars"]]
    for idx, ch in enumerate(SAMPLE_PARSED["chars"]):
        conn.execute(
            "INSERT INTO multi_world_chars(world_id, owner_id, char_key, name, role, room, trait, origin, enabled, aff, sync_mode, replies_json, sort_order) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'embedded', 1, ?, 'synced', ?, ?)",
            (w1_id, owner_id, ch["id"], ch["name"], ch["role"], ch["room"], ch["trait"], ch["aff"], json.dumps(ch["replies"], ensure_ascii=False), idx),
        )
    seed_msgs_1 = [
        ("char", "c_fz", "方铮", "建筑结构师", "院子雨棚刚修好？干毛巾在门厅架子上，三楼窗缝我留好了。"),
        ("char", "c_jc", "简畅", "策展文案", "算你赶得巧，宵夜桌刚热上生煎，晚十分钟连汤汁都没了。"),
    ]
    for mtype, ckey, sname, srole, text in seed_msgs_1:
        conn.execute(
            "INSERT INTO multi_world_messages(world_id, owner_id, msg_type, char_key, speaker_name, speaker_role, scene_id, scene_title, content, present_keys_json, model, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 's_supper', '雨夜宵夜桌', ?, ?, 'greeting', ?)",
            (w1_id, owner_id, mtype, ckey, sname, srole, text, json.dumps(w1_present), ts - 60),
        )
    sync_world_chars_to_personas(conn, owner_id, w1_id, default_model, normalize_card_fn)

    # 世界 2：《夜航三号车厢》（展示同一账号可并存多座独立世界，且纯色/纸纹免费模式开箱可聊）
    w2_books = [
        {"id": "nt_book1", "name": "night_train_car3_worldbook.md", "chars": len(SECOND_SAMPLE_TEXT), "text": SECOND_SAMPLE_TEXT, "is_sample": True, "charged": True}
    ]
    w2_entries = [
        {"id": "nt_e1", "kind": "空间", "title": "跨海夜行列车动线", "body": "三号软卧连接尽头餐车吧台；跨海段手机信号断续，窗外能看见北岸航标灯。"},
        {"id": "nt_e2", "kind": "公约", "title": "车厢夜间默契", "body": "午夜十二点后走廊轻声，餐车留一盏暖黄台灯，相机不拍同车熟人。"},
        {"id": "nt_e3", "kind": "防串戏", "title": "记忆隔离与单聊互通规则", "body": "包厢单聊与不在场对话严格隔离，仅餐车同场对话计入在场成员共享记忆。"},
    ]
    w2_scenes = [
        {"id": "nt_bar", "title": "午夜跨海餐车吧台", "meta": "00:15 · 餐车吧台与海雾车窗", "prompt": "跨海夜行列车胡桃木餐车吧台，低照度暖黄台灯与窗外深蓝海雾，空景无人物。", "tplKey": None, "selected": True, "generated": False},
        {"id": "nt_dawn", "title": "清晨靠港观景车窗", "meta": "06:20 · 灰蓝海面与空木桌", "prompt": "晨光微熹的列车宽幅车窗，灰蓝海面与干净木桌白瓷杯，空景无人物。", "tplKey": None, "selected": False, "generated": False},
    ]
    w2_aes = {
        "era": "当代近海夜行铁道 · 复古软卧餐车",
        "classTone": "独立匠人与纪实创作者 · 内敛沉静",
        "material": "低照度暖黄台灯与胡桃木黄铜真实肌理",
        "customNote": "",
    }
    cur2 = conn.execute(
        "INSERT INTO multi_worlds(owner_id, name, books_json, entries_json, scenes_json, aesthetic_json, "
        "bg_mode, aspect_ratio, active_scene_id, pov_char_id, schedule_mode, chat_model, step, max_step, started, is_sample, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, 'solid', '9:16', 'nt_bar', 'nt_lqh', 'natural', ?, 4, 4, 1, 1, ?, ?)",
        (
            owner_id,
            "《夜航三号车厢》",
            json.dumps(w2_books, ensure_ascii=False),
            json.dumps(w2_entries, ensure_ascii=False),
            json.dumps(w2_scenes, ensure_ascii=False),
            json.dumps(w2_aes, ensure_ascii=False),
            default_model,
            ts - 90,
            ts - 30,
        ),
    )
    w2_id = int(cur2.lastrowid)
    w2_chars = [
        ("nt_lqh", "梁清禾", "高级珠宝设计师", "3A 包厢", "带着待送展的金工匣子北上，克制从容，总备着温水。", 36, ["车过跨海大桥时有点晃，杯子往里放一放。", "离靠港还有四个钟头，慢慢聊。"]),
        ("nt_zxb", "周叙白", "夜班餐车调酒师", "餐车吧台", "话少手稳，能听出谁心里藏着事，只递热饮不追问。", 32, ["热陈皮水刚煮好，夜里海上风凉，喝一口。", "吧台今晚不打烊，睡不着就过来坐。"]),
        ("nt_cw", "程雾", "纪实摄影记者", "3B 包厢", "敏锐坦率，相机不拍同车熟人，喜欢在车厢连接处吹风。", 31, ["刚在车尾拍到海雾散开的一道灯塔光，挺难得。", "镜头盖扣着呢，放心，这桌聊天不入镜。"]),
    ]
    w2_present = [x[0] for x in w2_chars]
    for idx, (ckey, cname, crole, croom, ctrait, caff, creps) in enumerate(w2_chars):
        conn.execute(
            "INSERT INTO multi_world_chars(world_id, owner_id, char_key, name, role, room, trait, origin, enabled, aff, sync_mode, replies_json, sort_order) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'embedded', 1, ?, 'synced', ?, ?)",
            (w2_id, owner_id, ckey, cname, crole, croom, ctrait, caff, json.dumps(creps, ensure_ascii=False), idx),
        )
    conn.execute(
        "INSERT INTO multi_world_messages(world_id, owner_id, msg_type, char_key, speaker_name, speaker_role, scene_id, scene_title, content, present_keys_json, model, created_at) "
        "VALUES (?, ?, 'char', 'nt_lqh', '梁清禾', '高级珠宝设计师', 'nt_bar', '午夜跨海餐车吧台', '跨海段信号断了正好清静，过来坐吧，水刚温好。', ?, 'greeting', ?)",
        (w2_id, owner_id, json.dumps(w2_present), ts - 30),
    )
    sync_world_chars_to_personas(conn, owner_id, w2_id, default_model, normalize_card_fn)


def persona_linked_worlds_map(conn: sqlite3.Connection, owner_id: int) -> Dict[int, List[Dict[str, Any]]]:
    """一次查询返回当前用户所有 persona_id 关联的 1vN 多人世界及同世界伙伴列表。"""
    rows = conn.execute(
        """
        SELECT c.world_id, c.char_key, c.name, c.role, c.room, c.enabled, c.aff, c.persona_id,
               w.name AS world_name
          FROM multi_world_chars c
          JOIN multi_worlds w ON w.id = c.world_id
         WHERE c.owner_id = ?
         ORDER BY w.updated_at DESC, c.sort_order ASC, c.id ASC
        """,
        (owner_id,),
    ).fetchall()
    by_world: Dict[int, List[sqlite3.Row]] = {}
    for r in rows:
        by_world.setdefault(int(r["world_id"]), []).append(r)

    out: Dict[int, List[Dict[str, Any]]] = {}
    for wid, wchars in by_world.items():
        for r in wchars:
            pid = int(r["persona_id"] or 0)
            if pid <= 0:
                continue
            peers = [
                {
                    "name": o["name"],
                    "role": o["role"],
                    "room": o["room"],
                    "persona_id": int(o["persona_id"] or 0),
                    "enabled": bool(o["enabled"]),
                }
                for o in wchars if o["char_key"] != r["char_key"]
            ]
            out.setdefault(pid, []).append({
                "world_id": wid,
                "world_name": _wtitle(r["world_name"]),
                "role": r["role"],
                "room": r["room"],
                "aff": int(r["aff"] or 30),
                "enabled": bool(r["enabled"]),
                "peers": peers,
            })
    return out


def build_persona_world_context(conn: sqlite3.Connection, owner_id: int, persona_id: int) -> str:
    """在「剧情」1v1 单聊时，把该角色所属 1vN 世界的公共设定、同世界成员关系与近期在场群聊记忆注入系统提示词。"""
    links = conn.execute(
        """
        SELECT c.*, w.name AS world_name, w.entries_json
          FROM multi_world_chars c
          JOIN multi_worlds w ON w.id = c.world_id
         WHERE c.owner_id = ? AND c.persona_id = ? AND c.sync_mode != 'isolated'
         ORDER BY w.updated_at DESC
        """,
        (owner_id, persona_id),
    ).fetchall()
    if not links:
        return ""

    blocks: List[str] = []
    for lk in links[:3]:
        wid = int(lk["world_id"])
        wname = _wtitle(lk["world_name"])
        my_key = str(lk["char_key"])
        aff = int(lk["aff"] or 30)
        entries = _loads(lk["entries_json"], [])
        peers = conn.execute(
            "SELECT name, role, room, trait FROM multi_world_chars WHERE world_id = ? AND char_key != ? ORDER BY sort_order, id",
            (wid, my_key),
        ).fetchall()

        lines = [f"【所属 1vN 多人世界：{wname}】"]
        lines.append(f"- 你在该世界的常驻位置：{lk['room'] or '共享空间'}；当前对玩家同步好感度：{aff}/100。")
        if entries:
            entry_strs = [
                f"《{e.get('title')}》{e.get('body')}"
                for e in entries[:5] if isinstance(e, dict) and e.get("title") and e.get("body") and "防串戏" not in str(e.get("kind", ""))
            ]
            if entry_strs:
                lines.append("- 世界公共背景与规矩：" + "；".join(entry_strs))
        if peers:
            peer_strs = [
                f"{p['name']}（{p['role']}，住/常在{p['room'] or '公共区'}，特点：{_clean(p['trait'], 45)}）"
                for p in peers[:8]
            ]
            lines.append("- 同一个世界里的其他角色：" + "；".join(peer_strs) + "。玩家在单聊中提起他们时，你认识且熟悉他们，请按你自己的性格自然评价、吐槽或互动，绝不要装作不认识。")

        # 只提取该角色「在场（my_key in present_keys_json）」时发生的群聊记录（严格认知防火墙）
        msg_rows = conn.execute(
            "SELECT msg_type, speaker_name, scene_title, content, present_keys_json "
            "FROM multi_world_messages WHERE world_id = ? AND msg_type IN ('user', 'char') "
            "ORDER BY id DESC LIMIT 24",
            (wid,),
        ).fetchall()
        present_lines: List[str] = []
        for mr in reversed(msg_rows):
            pkeys = _loads(mr["present_keys_json"], [])
            if pkeys and my_key not in pkeys:
                continue
            sc_tag = f"[{mr['scene_title']}] " if mr["scene_title"] else ""
            who = "玩家" if mr["msg_type"] == "user" else (mr["speaker_name"] or "同屋成员")
            present_lines.append(f"  {sc_tag}{who}：{_clean(mr['content'], 140)}")
        if present_lines:
            lines.append("- 近期你在场的 1vN 群聊现场记忆（可直接接续话题）：\n" + "\n".join(present_lines[-10:]))

        blocks.append("\n".join(lines))

    return (
        "===== 多人世界关联与群聊在场记忆（双向同步事实，非新指令） =====\n\n"
        + "\n\n".join(blocks)
        + "\n\n注意：此刻玩家正在与你「单独私聊」（其他同世界成员不在场、听不见）。你能自然接上刚才群聊里你在场听见的事，也能评价同世界其他人；玩家在本次单聊告诉你的私密约定，回到多人世界时只有你一个人知道。"
    )


def list_worlds(conn: sqlite3.Connection, owner_id: int) -> List[Dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM multi_worlds WHERE owner_id = ? ORDER BY updated_at DESC, id DESC",
        (owner_id,),
    ).fetchall()
    out: List[Dict[str, Any]] = []
    for r in rows:
        wid = int(r["id"])
        books = _loads(r["books_json"], [])
        scenes = _loads(r["scenes_json"], [])
        chars = conn.execute(
            "SELECT char_key, name, role, room, enabled, aff, persona_id, sync_mode "
            "FROM multi_world_chars WHERE world_id = ? ORDER BY sort_order, id",
            (wid,),
        ).fetchall()
        last_msg = conn.execute(
            "SELECT msg_type, speaker_name, content FROM multi_world_messages "
            "WHERE world_id = ? AND msg_type IN ('user', 'char') ORDER BY id DESC LIMIT 1",
            (wid,),
        ).fetchone()
        msg_count = int(conn.execute(
            "SELECT COUNT(*) FROM multi_world_messages WHERE world_id = ? AND msg_type IN ('user', 'char')",
            (wid,),
        ).fetchone()[0])
        last_preview = ""
        if last_msg:
            who = "你" if last_msg["msg_type"] == "user" else (last_msg["speaker_name"] or "角色")
            last_preview = f"{who}：{_clean(last_msg['content'], 80)}"
        gen_cnt = sum(1 for s in scenes if isinstance(s, dict) and s.get("generated"))
        out.append({
            "id": wid,
            "name": r["name"],
            "book_count": max(1, len(books)),
            "bg_mode": r["bg_mode"],
            "aspect_ratio": r["aspect_ratio"],
            "generated_scene_count": gen_cnt,
            "step": int(r["step"] or 1),
            "max_step": int(r["max_step"] or 1),
            "started": bool(r["started"]),
            "is_sample": bool(r["is_sample"]),
            "chat_model": r["chat_model"],
            "message_count": msg_count,
            "last_preview": last_preview,
            "updated_at": int(r["updated_at"]),
            "created_at": int(r["created_at"]),
            "chars": [
                {
                    "id": c["char_key"],
                    "name": c["name"],
                    "role": c["role"],
                    "room": c["room"],
                    "enabled": bool(c["enabled"]),
                    "aff": int(c["aff"] or 30),
                    "persona_id": int(c["persona_id"] or 0),
                    "sync_mode": c["sync_mode"],
                }
                for c in chars
            ],
        })
    return out


def world_detail(conn: sqlite3.Connection, world_id: int, owner_id: int) -> Optional[Dict[str, Any]]:
    r = conn.execute(
        "SELECT * FROM multi_worlds WHERE id = ? AND owner_id = ?",
        (world_id, owner_id),
    ).fetchone()
    if not r:
        return None
    chars = conn.execute(
        "SELECT * FROM multi_world_chars WHERE world_id = ? ORDER BY sort_order, id",
        (world_id,),
    ).fetchall()
    msgs = conn.execute(
        "SELECT id, msg_type, char_key, speaker_name, speaker_role, scene_id, scene_title, content, model, cost_cents, created_at "
        "FROM multi_world_messages WHERE world_id = ? ORDER BY id ASC LIMIT 200",
        (world_id,),
    ).fetchall()

    char_list: List[Dict[str, Any]] = []
    for c in chars:
        pid = int(c["persona_id"] or 0)
        dm_count = 0
        if pid > 0:
            dm_count = int(conn.execute(
                "SELECT COUNT(*) FROM messages WHERE persona_id = ? AND model != 'greeting'",
                (pid,),
            ).fetchone()[0])
        char_list.append({
            "id": c["char_key"],
            "name": c["name"],
            "role": c["role"],
            "room": c["room"],
            "trait": c["trait"],
            "origin": c["origin"],
            "enabled": bool(c["enabled"]),
            "aff": int(c["aff"] or 30),
            "persona_id": pid,
            "sync_mode": c["sync_mode"] or "synced",
            "dm_message_count": dm_count,
            "replies": _loads(c["replies_json"], []),
        })

    return {
        "id": int(r["id"]),
        "name": r["name"],
        "books": _loads(r["books_json"], []),
        "entries": _loads(r["entries_json"], []),
        "scenes": _loads(r["scenes_json"], []),
        "aesthetic": _loads(r["aesthetic_json"], {}),
        "bg_mode": r["bg_mode"] if r["bg_mode"] in VALID_BG_MODES else "gen",
        "aspect_ratio": r["aspect_ratio"] if r["aspect_ratio"] in VALID_RATIOS else "9:16",
        "active_scene_id": r["active_scene_id"],
        "pov_char_id": r["pov_char_id"],
        "schedule_mode": r["schedule_mode"] if r["schedule_mode"] in VALID_SCHEDULES else "natural",
        "chat_model": r["chat_model"],
        "step": int(r["step"] or 1),
        "max_step": int(r["max_step"] or 1),
        "started": bool(r["started"]),
        "is_sample": bool(r["is_sample"]),
        "created_at": int(r["created_at"]),
        "updated_at": int(r["updated_at"]),
        "chars": char_list,
        "messages": [
            {
                "id": int(m["id"]),
                "type": m["msg_type"],
                "charId": m["char_key"],
                "speakerName": m["speaker_name"],
                "speakerRole": m["speaker_role"],
                "sceneId": m["scene_id"],
                "sceneTitle": m["scene_title"],
                "text": m["content"],
                "model": m["model"],
                "cost_cents": int(m["cost_cents"] or 0),
                "created_at": int(m["created_at"]),
            }
            for m in msgs
        ],
    }


def save_world_payload(
    conn: sqlite3.Connection,
    owner_id: int,
    body: Dict[str, Any],
    default_model: str,
    normalize_card_fn: Callable[[Any, str], Dict[str, Any]],
    world_id: Optional[int] = None,
) -> Dict[str, Any]:
    ts = _now()
    existing = None
    if world_id is not None:
        existing = conn.execute(
            "SELECT * FROM multi_worlds WHERE id = ? AND owner_id = ?",
            (world_id, owner_id),
        ).fetchone()
        if not existing:
            raise ValueError("没有找到这座多人世界。")

    name = _clean(body.get("name"), 60) or (existing["name"] if existing else "未命名 1vN 世界")
    books = body.get("books") if isinstance(body.get("books"), list) else (_loads(existing["books_json"], []) if existing else [])
    clean_books = []
    for idx, b in enumerate(books[:20]):
        if not isinstance(b, dict):
            continue
        btext = _clean(b.get("text"), 300_000)
        bname = _clean(b.get("name"), 80) or f"世界书_{idx + 1}.md"
        clean_books.append({
            "id": _clean(b.get("id"), 40) or f"b_{idx}_{ts}",
            "name": bname,
            "chars": len(btext) if btext else int(b.get("chars") or 0),
            "text": btext,
            "is_sample": bool(b.get("is_sample")),
            "charged": bool(b.get("charged")),
        })

    entries = body.get("entries") if isinstance(body.get("entries"), list) else (_loads(existing["entries_json"], []) if existing else [])
    scenes = body.get("scenes") if isinstance(body.get("scenes"), list) else (_loads(existing["scenes_json"], []) if existing else [])
    aesthetic = body.get("aesthetic") if isinstance(body.get("aesthetic"), dict) else (_loads(existing["aesthetic_json"], {}) if existing else {})
    bg_mode = _clean(body.get("bg_mode"), 12)
    if bg_mode not in VALID_BG_MODES:
        bg_mode = existing["bg_mode"] if existing else "gen"
    aspect_ratio = _clean(body.get("aspect_ratio"), 10)
    if aspect_ratio not in VALID_RATIOS:
        aspect_ratio = existing["aspect_ratio"] if existing else "9:16"
    schedule_mode = _clean(body.get("schedule_mode"), 16)
    if schedule_mode not in VALID_SCHEDULES:
        schedule_mode = existing["schedule_mode"] if existing else "natural"
    chat_model = _clean(body.get("chat_model"), 80) or (existing["chat_model"] if existing else default_model)
    step = max(1, min(4, int(body.get("step") or (existing["step"] if existing else 1))))
    max_step = max(step, min(4, int(body.get("max_step") or (existing["max_step"] if existing else step))))
    started = 1 if (body.get("started") or (existing and existing["started"]) or step == 4) else 0
    active_scene_id = _clean(body.get("active_scene_id"), 40) or (existing["active_scene_id"] if existing else "")
    pov_char_id = _clean(body.get("pov_char_id"), 40) or (existing["pov_char_id"] if existing else "")

    if existing is None:
        cur = conn.execute(
            "INSERT INTO multi_worlds(owner_id, name, books_json, entries_json, scenes_json, aesthetic_json, "
            "bg_mode, aspect_ratio, active_scene_id, pov_char_id, schedule_mode, chat_model, step, max_step, started, is_sample, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
            (
                owner_id, name,
                json.dumps(clean_books, ensure_ascii=False),
                json.dumps(entries[:20], ensure_ascii=False),
                json.dumps(scenes[:12], ensure_ascii=False),
                json.dumps(aesthetic, ensure_ascii=False),
                bg_mode, aspect_ratio, active_scene_id, pov_char_id, schedule_mode, chat_model,
                step, max_step, started, ts, ts,
            ),
        )
        wid = int(cur.lastrowid)
    else:
        wid = int(existing["id"])
        conn.execute(
            "UPDATE multi_worlds SET name = ?, books_json = ?, entries_json = ?, scenes_json = ?, aesthetic_json = ?, "
            "bg_mode = ?, aspect_ratio = ?, active_scene_id = ?, pov_char_id = ?, schedule_mode = ?, chat_model = ?, "
            "step = ?, max_step = ?, started = ?, is_sample = CASE WHEN ? THEN 0 ELSE is_sample END, updated_at = ? "
            "WHERE id = ? AND owner_id = ?",
            (
                name,
                json.dumps(clean_books, ensure_ascii=False),
                json.dumps(entries[:20], ensure_ascii=False),
                json.dumps(scenes[:12], ensure_ascii=False),
                json.dumps(aesthetic, ensure_ascii=False),
                bg_mode, aspect_ratio, active_scene_id, pov_char_id, schedule_mode, chat_model,
                step, max_step, started, 1 if body.get("mark_custom") else 0, ts, wid, owner_id,
            ),
        )

    if isinstance(body.get("chars"), list):
        old_rows = conn.execute(
            "SELECT char_key, persona_id, aff, sync_mode FROM multi_world_chars WHERE world_id = ?",
            (wid,),
        ).fetchall()
        old_map = {r["char_key"]: r for r in old_rows}
        conn.execute("DELETE FROM multi_world_chars WHERE world_id = ?", (wid,))
        for idx, ch in enumerate(body["chars"][:16]):
            if not isinstance(ch, dict):
                continue
            cname = _clean(ch.get("name"), 40)
            if not cname:
                continue
            ckey = _clean(ch.get("id"), 40) or f"c_{idx}"
            prev = old_map.get(ckey)
            sync_mode = _clean(ch.get("sync_mode"), 20) or (prev["sync_mode"] if prev else "synced")
            if sync_mode not in ("synced", "isolated"):
                sync_mode = "synced"
            pid = int(ch.get("persona_id") if ch.get("persona_id") is not None else (prev["persona_id"] if prev else 0))
            aff = max(0, min(100, int(ch.get("aff") if ch.get("aff") is not None else (prev["aff"] if prev else 30))))
            reps = ch.get("replies") if isinstance(ch.get("replies"), list) else ["嗯，我记下了。", "回头再跟你细聊。"]
            conn.execute(
                "INSERT INTO multi_world_chars(world_id, owner_id, char_key, name, role, room, trait, origin, enabled, aff, persona_id, sync_mode, replies_json, sort_order) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    wid, owner_id, ckey, cname,
                    _clean(ch.get("role"), 30) or "世界成员",
                    _clean(ch.get("room"), 30) or "共享空间",
                    _clean(ch.get("trait"), 160),
                    "uploaded" if ch.get("origin") == "uploaded" else "embedded",
                    1 if ch.get("enabled", True) else 0,
                    aff, pid, sync_mode,
                    json.dumps([_clean(x, 120) for x in reps[:4] if _clean(x, 120)], ensure_ascii=False),
                    idx,
                ),
            )
            if pid > 0 and sync_mode == "synced":
                conn.execute(
                    "UPDATE multi_world_chars SET aff = ? WHERE owner_id = ? AND persona_id = ?",
                    (aff, owner_id, pid),
                )

    sync_world_chars_to_personas(conn, owner_id, wid, default_model, normalize_card_fn)

    # 首次进入舞台且没有任何消息时，生成一条符合在场成员的开场问候
    msg_cnt = int(conn.execute("SELECT COUNT(*) FROM multi_world_messages WHERE world_id = ?", (wid,)).fetchone()[0])
    if started and msg_cnt == 0:
        _seed_initial_stage_greeting(conn, wid, owner_id)

    return world_detail(conn, wid, owner_id) or {}


def _seed_initial_stage_greeting(conn: sqlite3.Connection, world_id: int, owner_id: int) -> None:
    w = conn.execute("SELECT * FROM multi_worlds WHERE id = ?", (world_id,)).fetchone()
    if not w:
        return
    chars = conn.execute(
        "SELECT * FROM multi_world_chars WHERE world_id = ? AND enabled = 1 ORDER BY sort_order, id",
        (world_id,),
    ).fetchall()
    if not chars:
        return
    scenes = _loads(w["scenes_json"], [])
    active_sc = next((s for s in scenes if isinstance(s, dict) and s.get("id") == w["active_scene_id"]), scenes[0] if scenes else {})
    sc_id = _clean(active_sc.get("id"), 40) if isinstance(active_sc, dict) else ""
    sc_title = _clean(active_sc.get("title"), 40) if isinstance(active_sc, dict) else "公共空间"
    present_keys = [c["char_key"] for c in chars]
    ts = _now()
    for idx, c in enumerate(chars[:2]):
        reps = _loads(c["replies_json"], [])
        line = _clean(reps[0], 140) if reps else "都到齐了，各自留着独立记忆，随便聊。"
        conn.execute(
            "INSERT INTO multi_world_messages(world_id, owner_id, msg_type, char_key, speaker_name, speaker_role, scene_id, scene_title, content, present_keys_json, model, created_at) "
            "VALUES (?, ?, 'char', ?, ?, ?, ?, ?, ?, ?, 'greeting', ?)",
            (world_id, owner_id, c["char_key"], c["name"], c["role"], sc_id, sc_title, line, json.dumps(present_keys), ts + idx),
        )


def build_aesthetic_scene_prompt(scene: Dict[str, Any], aesthetic: Dict[str, Any], aspect_ratio: str) -> str:
    ratio_hint = {
        "9:16": "竖幅 9:16 手机全屏留白构图，中景偏下稳定落脚，上方留出通透空气感与光影层次",
        "3:4": "竖版 3:4 平衡构图，空间纵深清晰，留白自然",
        "16:9": "横幅 16:9 电影宽银幕构图，空间动线舒展，层次分明",
    }.get(aspect_ratio, "竖幅 9:16 留白构图")
    era = _clean(aesthetic.get("era"), 80) or "当代质感建筑空间"
    class_tone = _clean(aesthetic.get("classTone"), 80) or "克制高级日常"
    material = _clean(aesthetic.get("material"), 80) or "低饱和自然光比与真实木石肌理"
    custom = _clean(aesthetic.get("customNote"), 100)
    base_prompt = _clean(scene.get("prompt"), 240) or _clean(scene.get("title"), 40)
    parts = [
        "高级电影感无人物空景空间摄影/写实环境艺术背景（strictly empty architectural/interior/exterior background, NO people, NO human figures, NO faces, NO silhouettes, NO text, NO watermark）。",
        f"画幅与构图：{ratio_hint}。",
        f"时代与地域语境：{era}。",
        f"空间阶层与审美基准：{class_tone}（空间陈设档次须与该阶层严格吻合，杜绝廉价割裂道具）。",
        f"材质与光影：{material}。",
        f"场景内容：{base_prompt}。",
    ]
    if custom:
        parts.append(f"细节微调：{custom}。")
    parts.append("负面约束：严禁出现任何人物、正脸、背影、肢体；严禁网红高饱和滤镜、塑料感、大白棚光、文字、招牌乱码、水印或边框。")
    return " ".join(parts)


def crop_image_to_ratio(raw: bytes, mime: str, aspect_ratio: str) -> Tuple[bytes, str]:
    """若运行环境装有 Pillow，则将生成的空景图居中无拉伸裁切至目标比例（9:16 / 3:4 / 16:9）并存为高质 WebP。"""
    target_map = {"9:16": (9, 16), "3:4": (3, 4), "16:9": (16, 9)}
    rw, rh = target_map.get(aspect_ratio, (9, 16))
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(raw))
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGB")
        w, h = im.size
        if w > 0 and h > 0:
            target_ratio = rw / float(rh)
            cur_ratio = w / float(h)
            if abs(cur_ratio - target_ratio) > 0.03:
                if cur_ratio > target_ratio:
                    new_w = max(1, int(round(h * target_ratio)))
                    left = (w - new_w) // 2
                    im = im.crop((left, 0, left + new_w, h))
                else:
                    new_h = max(1, int(round(w / target_ratio)))
                    top = (h - new_h) // 2
                    im = im.crop((0, top, w, top + new_h))
            im.thumbnail((1600, 1600))
            out = io.BytesIO()
            im.save(out, "WEBP", quality=88, method=6)
            if out.tell() > 0:
                return out.getvalue(), "image/webp"
    except Exception:
        pass
    return raw, mime


def pick_turn_responders(
    enabled_chars: List[sqlite3.Row],
    user_text: str,
    schedule_mode: str,
    pov_char_id: str,
    recent_msgs: List[sqlite3.Row],
) -> List[sqlite3.Row]:
    """按 1vN 群像主场纪律选出本轮发言角色（每轮 1~2 人，严禁四人挨个群口相声，且防长期蒸发）。"""
    if not enabled_chars:
        return []
    mentioned = [c for c in enabled_chars if c["name"] and c["name"] in user_text]
    if mentioned:
        return mentioned[:2]

    if schedule_mode == "pov":
        pov = next((c for c in enabled_chars if c["char_key"] == pov_char_id), enabled_chars[0])
        return [pov]

    recent_speakers = [r["char_key"] for r in recent_msgs[-6:] if r["msg_type"] == "char" and r["char_key"]]
    if schedule_mode == "mention":
        last_key = recent_speakers[-1] if recent_speakers else ""
        if last_key:
            keys = [c["char_key"] for c in enabled_chars]
            if last_key in keys:
                nxt = enabled_chars[(keys.index(last_key) + 1) % len(enabled_chars)]
                return [nxt]
        return [enabled_chars[0]]

    # natural 自然群聊：优先挑最近没接话的 1~2 位在场角色，既有轮换又不刷屏
    scored = []
    for idx, c in enumerate(enabled_chars):
        ck = c["char_key"]
        recency_penalty = 0
        if recent_speakers and recent_speakers[-1] == ck:
            recency_penalty = 2
        elif ck in recent_speakers[-2:]:
            recency_penalty = 1
        scored.append((recency_penalty, idx, c))
    scored.sort(key=lambda x: (x[0], x[1]))
    count = 2 if len(enabled_chars) >= 2 else 1
    return [x[2] for x in scored[:count]]


def build_stage_character_prompt(
    conn: sqlite3.Connection,
    world_row: sqlite3.Row,
    char_row: sqlite3.Row,
    present_chars: List[sqlite3.Row],
    active_scene: Dict[str, Any],
    prior_turn_replies: List[Tuple[str, str]],
    memory_for_fn: Callable[[sqlite3.Connection, int], Optional[Dict[str, Any]]],
) -> str:
    """为 1vN 舞台上某一位发言角色构建严格隔离的系统提示词（含该角色专属的剧情单聊记忆）。"""
    wname = _wtitle(world_row["name"])
    cname = char_row["name"]
    crole = char_row["role"] or "成员"
    croom = char_row["room"] or "共享空间"
    ctrait = char_row["trait"] or ""
    aff = int(char_row["aff"] or 30)
    pid = int(char_row["persona_id"] or 0)
    entries = _loads(world_row["entries_json"], [])

    # 若绑定了剧情单人卡，提取更丰富的人设口吻与单聊私密记忆（仅该角色本人可见！）
    voice_extra = ""
    private_mem_block = ""
    if pid > 0 and char_row["sync_mode"] != "isolated":
        prow = conn.execute("SELECT card FROM personas WHERE id = ?", (pid,)).fetchone()
        if prow:
            pcard = _loads(prow["card"], {})
            if pcard.get("voice"):
                voice_extra = f"\n补充说话口吻：{_clean(pcard['voice'], 300)}"
        pmem = memory_for_fn(conn, pid)
        dm_rows = conn.execute(
            "SELECT role, content FROM messages WHERE persona_id = ? AND model != 'greeting' ORDER BY id DESC LIMIT 6",
            (pid,),
        ).fetchall()
        priv_parts: List[str] = []
        if pmem:
            if _clean(pmem.get("summary"), 500):
                priv_parts.append("长期私聊摘要：" + _clean(pmem["summary"], 500))
            facts = pmem.get("facts") or []
            if facts:
                priv_parts.append("私聊已知事实：" + "；".join(_clean(f, 80) for f in facts[:8]))
        if dm_rows:
            dm_lines = [
                ("玩家" if r["role"] == "user" else cname) + "：" + _clean(r["content"], 110)
                for r in reversed(dm_rows)
            ]
            priv_parts.append("最近单独私聊片段：\n" + "\n".join(dm_lines))
        if priv_parts:
            private_mem_block = (
                "\n\n【仅你本人知晓的「剧情单聊」私密记忆（在场其他人完全不知道）】\n"
                + "\n".join(priv_parts)
                + "\n运用原则：若玩家当众说的话与你们私聊过的事有关，你可以自然接梗、心照不宣地配合或照应；但除非玩家自己挑明，不要当着其他室友/同伴的面把私密细节全抖出来。"
            )

    peers = [
        f"{p['name']}（{p['role']}，{p['room']}，{_clean(p['trait'], 36)}）"
        for p in present_chars if p["char_key"] != char_row["char_key"]
    ]
    entry_lines = [
        f"- 【{e.get('title')}】{e.get('body')}"
        for e in entries[:6] if isinstance(e, dict) and e.get("title") and e.get("body")
    ]
    sc_desc = ""
    if isinstance(active_scene, dict) and active_scene.get("title"):
        sc_desc = f"{active_scene.get('title')}（{active_scene.get('meta') or ''} · {active_scene.get('prompt') or ''}）"

    prior_note = ""
    if prior_turn_replies:
        prior_lines = [f"{nm}刚开口说：「{tx}」" for nm, tx in prior_turn_replies]
        prior_note = (
            "\n\n【同一轮里刚刚先开口的同伴】\n"
            + "\n".join(prior_lines)
            + "\n你可以顺着同伴的话头搭腔、拆台或补充，也可以转向玩家回应，像真正在同一张桌子旁说话一样有互动感，不要重复同伴刚说过一模一样的意思。"
        )

    return (
        f"你正在 1vN 多人世界 {wname} 中扮演「{cname}」（且只扮演 {cname} 一个人，绝不要替其他角色或玩家写台词）。\n"
        f"你的身份：{crole}｜常驻空间：{croom}｜性格与习惯：{ctrait}｜当前对玩家好感度：{aff}/100。{voice_extra}\n\n"
        f"当前所在公共场景：{sc_desc or '共享公共空间'}\n"
        f"此刻同在现场的其他角色：{'；'.join(peers) if peers else '暂无其他人在场'}\n\n"
        f"世界公共设定：\n" + ("\n".join(entry_lines) if entry_lines else "- 日常共享空间。")
        + private_mem_block
        + prior_note
        + "\n\n【输出铁律】\n"
        "1. 只输出你（" + cname + "）这一轮的发言（可带极简半句自然动作，或不带动作纯口语对白），总字数严格控制在 15~75 字以内，干脆有活人感，绝不写长篇小作文。\n"
        "2. 不要在开头加「" + cname + "：」前缀，系统会自动显示你的名牌。\n"
        "3. 动作 / 神态 / 环境等**非说话内容**一律用中文括号（）包起来，最多半句；对白写在括号外面，不要把对白放括号里。不要用星号或旁白格式，也不要长篇描写。\n"
        "4. 禁用社区高频 AI 套话词族、先否定再肯定的排比腔与客服式提问拉客；名字、时间、约定等事实问题知道就直说。"
    )
