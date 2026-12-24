#!/usr/bin/env python3
"""Blockout Studio: 2D planning and walkable 3D blockouts from a single text file.

Python standard library only (3.9+). Works on Windows, macOS and Linux.

  python studio.py check   map.layout.txt              # parse + lint, exit 1 on errors
  python studio.py render  map.layout.txt [-o out.svg] [--px N] [--no-ruler]
  python studio.py preview map.layout.txt [-o out.html]  # SVG + source in one page
  python studio.py edit    map.layout.txt [--port N] [--no-browser] [--new 28x20]
  python studio.py export  map.layout.txt [--format glb|obj|html] [-o out.glb]

`edit` starts a local editor (127.0.0.1 only) in the browser: paint cells, drag rooms,
drop marks, draw routes. Saving rewrites the source file and its .svg next to it.

The file format is documented in ../references/format.md.
"""
from __future__ import annotations

import argparse
import base64
import html
import http.server
import json
import math
import os
import pathlib
import re
import sys
import threading
import webbrowser

if __package__:
    from . import blockout
else:
    import blockout

HERE = pathlib.Path(__file__).resolve().parent

# --------------------------------------------------------------------------- vocabulary

KINDS = ["room", "zone", "road", "ground", "wall", "door", "block", "water"]
KIND_ALIASES = {
    "房间": "room", "区域": "zone", "路": "road", "通路": "road", "地面": "ground",
    "墙": "wall", "门": "door", "出入口": "door", "障碍": "block", "水": "water",
}
KIND_LABEL = {
    "room": "房间", "zone": "区域", "road": "路", "ground": "地面",
    "wall": "墙", "door": "门", "block": "障碍", "water": "水",
}
MARK_KINDS = ["loot", "spawn", "vehicle", "npc", "entry", "poi", "note"]
MARK_ALIASES = {
    "物资": "loot", "刷怪": "spawn", "车": "vehicle", "人物": "npc", "人": "npc",
    "出入口": "entry", "入口": "entry", "要点": "poi", "注释": "note",
}
MARK_LABEL = {
    "loot": "物资", "spawn": "刷怪", "vehicle": "车停点", "npc": "人物",
    "entry": "出入口", "poi": "要点", "note": "注释",
}
DIRS = {"up": "up", "down": "down", "left": "left", "right": "right",
        "↑": "up", "↓": "down", "←": "left", "→": "right"}
DIR_ANGLE = {"right": 0, "down": 90, "left": 180, "up": 270}

EMPTY = {".", " "}

ROOM_PALETTE = ["#F6D5BE", "#CFE3F3", "#D9EBC9", "#F2E3A6", "#E3D7F1",
                "#F4CCD8", "#C9E8E1", "#E8D8C6", "#DADDE8", "#F0DCC0"]
ZONE_PALETTE = ["#5B86C2", "#C47A45", "#4F9A62", "#9C64BE", "#C0504D"]
KIND_COLOR = {"road": "#DEDBD2", "ground": "#ECEEDC", "wall": "#4E4B45",
              "block": "#C9C4B8", "water": "#CBE3F2", "door": "#F3E0B8"}
ROUTE_PALETTE = ["#D85A30", "#2F6FB0", "#3A8A3A", "#8E44AD", "#B8860B"]

INK = "#2E2C28"
SUBINK = "#6B675E"
WALL_INK = "#4A463F"
FONT = "'Microsoft YaHei','PingFang SC','Noto Sans SC','Source Han Sans SC',sans-serif"

# Mark icons, drawn in a 24x24 box centred on the mark.
ICONS = {
    "loot": '<rect x="4" y="6" width="16" height="13" rx="2" fill="#E3A33B" stroke="#7A5512" stroke-width="1.5"/>'
            '<path d="M4 10.5H20M12 6V10.5" stroke="#7A5512" stroke-width="1.5" fill="none"/>',
    "spawn": '<path d="M12 3L22 20H2Z" fill="#D94A3D" stroke="#7E1F17" stroke-width="1.5" stroke-linejoin="round"/>'
             '<path d="M12 9V14" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>'
             '<circle cx="12" cy="17" r="1.3" fill="#fff"/>',
    "vehicle": '<rect x="2" y="5" width="20" height="12" rx="3" fill="#3D7CC9" stroke="#1D4677" stroke-width="1.5"/>'
               '<rect x="5" y="7.5" width="5" height="4" rx="1" fill="#DCEBFA"/>'
               '<rect x="12" y="7.5" width="7" height="4" rx="1" fill="#DCEBFA"/>'
               '<circle cx="7" cy="18" r="2.4" fill="#2B2B2B"/><circle cx="17" cy="18" r="2.4" fill="#2B2B2B"/>',
    "npc": '<circle cx="12" cy="7" r="4" fill="#3F9A5B" stroke="#1E5A31" stroke-width="1.5"/>'
           '<path d="M4.5 21C5 15.5 8 13 12 13s7 2.5 7.5 8Z" fill="#3F9A5B" stroke="#1E5A31" '
           'stroke-width="1.5" stroke-linejoin="round"/>',
    "entry": '<circle cx="12" cy="12" r="10" fill="#1F8F8A" stroke="#0E4F4C" stroke-width="1.5"/>'
             '<path d="M6.5 12H17M13 7.5L17.5 12L13 16.5" fill="none" stroke="#fff" stroke-width="2.2" '
             'stroke-linecap="round" stroke-linejoin="round"/>',
    "poi": '<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8Z" '
           'fill="#8E5CC2" stroke="#4E2B73" stroke-width="1.3" stroke-linejoin="round"/>',
    "note": '<circle cx="12" cy="12" r="10.5" fill="#3B3833"/>',
}

# --------------------------------------------------------------------------- model helpers


def num(v: float):
    return int(v) if float(v).is_integer() else round(float(v), 2)


def fmt_num(v) -> str:
    v = num(v)
    return str(v)


def text_width(s: str, size: float) -> float:
    w = 0.0
    for ch in s:
        o = ord(ch)
        if o >= 0x2E80 or 0xFF00 <= o <= 0xFFEF:
            w += size
        elif ch in "iljI.,:;'|!":
            w += size * 0.3
        elif ch.isupper() or ch in "mwMW@%":
            w += size * 0.72
        else:
            w += size * 0.56
    return w


def disp_width(s: str) -> int:
    """Monospace columns: CJK / full-width characters take two."""
    return sum(2 if (ord(c) >= 0x2E80 or 0xFF00 <= ord(c) <= 0xFFEF) else 1 for c in s)


def esc(s) -> str:
    return html.escape(str(s), quote=True)


def floor_names(model) -> list[str]:
    return [f["name"] for f in model["floors"]]


def default_floor(model) -> str:
    return model["floors"][0]["name"] if model["floors"] else ""


def grid_of(floor) -> list[str]:
    rows = floor["rows"]
    w = max((len(r) for r in rows), default=0)
    return [r.ljust(w, ".") for r in rows]


def key_map(model) -> dict:
    return {k["ch"]: k for k in model["key"]}


def resolve_colors(model) -> dict:
    """Colour per key char. Explicit colours win; others come from the kind palettes."""
    out, ri, zi = {}, 0, 0
    for k in model["key"]:
        if k.get("color"):
            out[k["ch"]] = k["color"]
        elif k["kind"] == "room":
            out[k["ch"]] = ROOM_PALETTE[ri % len(ROOM_PALETTE)]
        elif k["kind"] == "zone":
            out[k["ch"]] = ZONE_PALETTE[zi % len(ZONE_PALETTE)]
        else:
            out[k["ch"]] = KIND_COLOR.get(k["kind"], "#DDDDDD")
        if not k.get("color"):
            if k["kind"] == "room":
                ri += 1
            elif k["kind"] == "zone":
                zi += 1
    return out


def route_colors(model) -> list[str]:
    out, i = [], 0
    for r in model["routes"]:
        if r.get("color"):
            out.append(r["color"])
        else:
            out.append(ROUTE_PALETTE[i % len(ROUTE_PALETTE)])
            i += 1
    return out


def empty_model(title="未命名布局", cols=28, rows=20) -> dict:
    return {
        "title": title, "cell": "2m", "desc": [],
        "floors": [{"name": "", "rows": ["." * cols for _ in range(rows)]}],
        "key": [
            {"ch": "R", "name": "房间", "kind": "room", "color": None},
            {"ch": "=", "name": "路", "kind": "road", "color": None},
            {"ch": "g", "name": "地面", "kind": "ground", "color": None},
            {"ch": "+", "name": "门", "kind": "door", "color": None},
        ],
        "marks": [], "routes": [], "groups": [],
    }

# --------------------------------------------------------------------------- parse

HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
TOP = re.compile(r"^([A-Za-z_]+)(?:[ \t]+([^:：]*?))?\s*[:：]\s*(.*)$")
COORD = r"(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)"
MARK_RE = re.compile(r"^(\S+)\s+(\S+)\s+" + COORD + r"(?:@(\S+))?(?:\s+(.*))?$")
GROUP_RE = re.compile(r"^(.+?)\s*[:：]\s*(-?\d+)\s*,\s*(-?\d+)\s*-\s*(-?\d+)\s*,\s*(-?\d+)(?:\s*@(\S+))?\s*$")
POINT_RE = re.compile(r"^" + COORD + r"$")


def parse(text: str):
    """Return (model, problems). problems: list of (level, line, message)."""
    m = {"title": "", "cell": "", "desc": [], "floors": [], "key": [], "marks": [], "routes": [], "groups": []}
    probs: list[tuple[str, int, str]] = []
    section = None
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    if lines and lines[0].startswith("﻿"):
        lines[0] = lines[0][1:]
    for no, raw in enumerate(lines, 1):
        line = raw.rstrip()
        if not line.strip():
            if section == "map":
                section = None
            continue
        indented = raw[:1] in (" ", "\t")
        if not indented:
            t = TOP.match(line)
            if not t:
                probs.append(("error", no, f"看不懂这一行：{line.strip()[:40]}"))
                section = None
                continue
            word, arg, val = t.group(1).lower(), (t.group(2) or "").strip(), t.group(3).strip()
            if word == "title":
                m["title"] = val
            elif word == "cell":
                m["cell"] = val
            elif word == "desc":
                m["desc"].append(val)
            elif word == "map":
                m["floors"].append({"name": arg, "rows": [], "_line": no})
                section = "map"
                if val:
                    probs.append(("error", no, "map: 后面要换行再写格子"))
            elif word in blockout.SECTIONS:
                section = word
                if val:
                    probs.append(("error", no, f"{word}: 后面请换行"))
            elif word in ("key", "marks", "routes", "groups"):
                section = word
            else:
                probs.append(("error", no, f"未知的段：{word}"))
                section = None
            continue
        body = line.strip()
        if section in blockout.SECTIONS:
            try:
                item = blockout.read_item(section, body)
                item["_line"] = no
                m.setdefault(section, []).append(item)
            except ValueError as exc:
                probs.append(("error", no, f"{section}：{exc}"))
        elif section == "map":
            m["floors"][-1]["rows"].append(body)
        elif section == "key":
            toks = body.split()
            color = None
            if len(toks) >= 2 and HEX.match(toks[-1]):
                color = toks.pop()
            if len(toks) < 3 or len(toks[0]) != 1:
                probs.append(("error", no, "图例行格式：<一个字符> <名字> <类型> [#颜色]"))
                continue
            ch, kind = toks[0], KIND_ALIASES.get(toks[-1], toks[-1].lower())
            if ch in EMPTY:
                probs.append(("error", no, "'.' 是空地，不能当图例字符"))
                continue
            if kind not in KINDS:
                probs.append(("error", no, f"未知类型 {toks[-1]}（可用：{' '.join(KINDS)}）"))
                continue
            m["key"].append({"ch": ch, "name": " ".join(toks[1:-1]), "kind": kind,
                             "color": color.upper() if color else None})
        elif section == "marks":
            mm = MARK_RE.match(body)
            if not mm:
                probs.append(("error", no, "标记行格式：<编号> <类型> x,y[@层] [方向] [文字]"))
                continue
            mid, kind, x, y, fl, rest = mm.groups()
            kind = MARK_ALIASES.get(kind, kind.lower())
            if kind not in MARK_KINDS:
                probs.append(("error", no, f"未知标记类型 {kind}（可用：{' '.join(MARK_KINDS)}）"))
                continue
            rest = (rest or "").strip()
            d = None
            if rest:
                first = rest.split(None, 1)
                if first[0] in DIRS:
                    d = DIRS[first[0]]
                    rest = first[1] if len(first) > 1 else ""
            m["marks"].append({"id": mid, "kind": kind, "x": num(float(x)), "y": num(float(y)),
                               "floor": fl or "", "dir": d, "label": rest, "_line": no})
        elif section == "routes":
            if ":" in body:
                head, _, tail = body.partition(":")
            elif "：" in body:
                head, _, tail = body.partition("：")
            else:
                probs.append(("error", no, "动线行格式：<名字> [dashed] [#颜色] [@层]: 点 > 点 > ..."))
                continue
            toks = head.split()
            dashed, color, fl = False, None, ""
            while toks and (toks[-1] in ("dashed", "虚线") or HEX.match(toks[-1]) or toks[-1].startswith("@")):
                t = toks.pop()
                if t in ("dashed", "虚线"):
                    dashed = True
                elif t.startswith("@"):
                    fl = t[1:]
                else:
                    color = t.upper()
            pts = []
            for p in [s.strip() for s in tail.split(">") if s.strip()]:
                pm = POINT_RE.match(p)
                pts.append([num(float(pm.group(1))), num(float(pm.group(2)))] if pm else p)
            m["routes"].append({"name": " ".join(toks) or "动线", "dashed": dashed, "color": color,
                                "floor": fl, "points": pts, "_line": no})
        elif section == "groups":
            gm = GROUP_RE.match(body)
            if not gm:
                probs.append(("error", no, "分组行格式：<名字>: x1,y1 - x2,y2 [@层]"))
                continue
            name, x1, y1, x2, y2, fl = gm.groups()
            m["groups"].append({"name": name.strip(), "x1": int(x1), "y1": int(y1), "x2": int(x2),
                                "y2": int(y2), "floor": fl or "", "_line": no})
        else:
            probs.append(("error", no, "这一行不属于任何段（缩进的行要放在 map/key/marks/routes/groups 下面）"))
    normalize(m)
    return m, probs


def normalize(m):
    if not m["floors"]:
        m["floors"].append({"name": "", "rows": []})
    if len(m["floors"]) > 1:
        for i, f in enumerate(m["floors"]):
            if not f["name"]:
                f["name"] = f"{i + 1}F"
    d = default_floor(m)
    blockout.resolve(m)
    for coll in ("marks", "routes", "groups"):
        for it in m[coll]:
            if not it.get("floor"):
                it["floor"] = d
    for f in m["floors"]:
        f["rows"] = grid_of(f)


def strip_private(m):
    """Drop parser bookkeeping (keys starting with _)."""
    def clean(v):
        if isinstance(v, dict):
            return {k: clean(x) for k, x in v.items() if not k.startswith("_")}
        if isinstance(v, list):
            return [clean(x) for x in v]
        return v
    return clean(m)

# --------------------------------------------------------------------------- lint


def check(m, raw_rows_ragged=None) -> list[tuple[str, int, str]]:
    probs = []
    keys = key_map(m)
    seen = set()
    for k in m["key"]:
        if k["ch"] in seen:
            probs.append(("error", 0, f"图例字符 '{k['ch']}' 重复"))
        seen.add(k["ch"])
    names = floor_names(m)
    if len(set(names)) != len(names):
        probs.append(("error", 0, "层名重复"))
    used = set()
    sizes = {}
    for f in m["floors"]:
        rows = f["rows"]
        if not rows:
            probs.append(("error", f.get("_line", 0), f"层「{f['name'] or '默认'}」没有格子"))
            continue
        sizes[f["name"]] = (len(rows[0]), len(rows))
        unknown = {}
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch in EMPTY:
                    continue
                used.add(ch)
                if ch not in keys:
                    unknown.setdefault(ch, []).append((x, y))
        for ch, where in unknown.items():
            pos = " ".join(f"{x},{y}" for x, y in where[:4]) + (" …" if len(where) > 4 else "")
            probs.append(("error", f.get("_line", 0), f"格子里的 '{ch}' 没在图例里（{pos}）"))
        # doors that touch no room
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if keys.get(ch, {}).get("kind") != "door":
                    continue
                nb = [_at(rows, x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))]
                if not any(keys.get(c, {}).get("kind") == "room" for c in nb):
                    probs.append(("warn", f.get("_line", 0), f"门 {x},{y} 不挨着任何房间"))
    for k in m["key"]:
        if k["ch"] not in used:
            probs.append(("warn", 0, f"图例「{k['name']}」('{k['ch']}') 没用到"))
    ids, cells = {}, {}
    for mk in m["marks"]:
        ln = mk.get("_line", 0)
        if mk["id"] in ids:
            probs.append(("error", ln, f"标记编号 {mk['id']} 重复"))
        ids[mk["id"]] = mk
        if mk["floor"] not in sizes:
            probs.append(("error", ln, f"标记 {mk['id']} 的层「{mk['floor']}」不存在"))
            continue
        w, h = sizes[mk["floor"]]
        if not (0 <= mk["x"] < w and 0 <= mk["y"] < h):
            probs.append(("error", ln, f"标记 {mk['id']} 在图外（{fmt_num(mk['x'])},{fmt_num(mk['y'])}，图大小 {w}×{h}）"))
        c = (mk["floor"], round(mk["x"] * 2), round(mk["y"] * 2))
        if c in cells:
            probs.append(("warn", ln, f"标记 {mk['id']} 和 {cells[c]} 叠在同一点"))
        cells[c] = mk["id"]
        if mk["dir"] and mk["kind"] != "entry":
            probs.append(("warn", ln, f"标记 {mk['id']} 不是出入口，方向会被忽略"))
    for r in m["routes"]:
        ln = r.get("_line", 0)
        if r["floor"] not in sizes:
            probs.append(("error", ln, f"动线「{r['name']}」的层「{r['floor']}」不存在"))
            continue
        if len(r["points"]) < 2:
            probs.append(("error", ln, f"动线「{r['name']}」至少要两个点"))
        w, h = sizes[r["floor"]]
        for p in r["points"]:
            if isinstance(p, str):
                if p not in ids:
                    probs.append(("error", ln, f"动线「{r['name']}」引用了不存在的标记 {p}"))
                elif ids[p]["floor"] != r["floor"]:
                    probs.append(("warn", ln, f"动线「{r['name']}」引用的标记 {p} 在别的层"))
            elif not (0 <= p[0] < w and 0 <= p[1] < h):
                probs.append(("error", ln, f"动线「{r['name']}」的点 {fmt_num(p[0])},{fmt_num(p[1])} 在图外"))
    for g in m["groups"]:
        ln = g.get("_line", 0)
        if g["floor"] not in sizes:
            probs.append(("error", ln, f"分组「{g['name']}」的层「{g['floor']}」不存在"))
            continue
        if g["x2"] < g["x1"] or g["y2"] < g["y1"]:
            probs.append(("error", ln, f"分组「{g['name']}」右下角要在左上角的右下方"))
        w, h = sizes[g["floor"]]
        if g["x1"] < 0 or g["y1"] < 0 or g["x2"] >= w or g["y2"] >= h:
            probs.append(("warn", ln, f"分组「{g['name']}」超出图范围"))
    if raw_rows_ragged:
        probs.extend(raw_rows_ragged)
    probs.extend(blockout.check(m))
    return probs


def ragged_warnings(text: str):
    """Rows of unequal length are padded with '.'; warn so the author notices."""
    out, cur, start, widths = [], None, 0, []
    for no, raw in enumerate(text.replace("\r\n", "\n").split("\n"), 1):
        if raw[:1] not in (" ", "\t") and raw.strip():
            if cur and len(set(widths)) > 1:
                out.append(("warn", start, f"层「{cur}」各行长度不一（{min(widths)}–{max(widths)}），短的行已在右边补空地"))
            t = TOP.match(raw.rstrip())
            cur = None
            if t and t.group(1).lower() == "map":
                cur, start, widths = (t.group(2) or "默认").strip(), no, []
            continue
        if cur is not None:
            if not raw.strip():
                if len(set(widths)) > 1:
                    out.append(("warn", start, f"层「{cur}」各行长度不一（{min(widths)}–{max(widths)}），短的行已在右边补空地"))
                cur = None
            else:
                widths.append(len(raw.strip()))
    if cur and len(set(widths)) > 1:
        out.append(("warn", start, f"层「{cur}」各行长度不一（{min(widths)}–{max(widths)}），短的行已在右边补空地"))
    return out


def load(path: pathlib.Path):
    text = path.read_text(encoding="utf-8")
    m, probs = parse(text)
    probs += check(m, ragged_warnings(text))
    return m, probs

# --------------------------------------------------------------------------- serialize


def dump(m) -> str:
    out = [f"title: {m.get('title', '')}".rstrip()]
    if m.get("cell"):
        out.append(f"cell: {m['cell']}")
    for d in m.get("desc", []):
        out.append(f"desc: {d}".rstrip())
    multi = len(m["floors"]) > 1
    for f in m["floors"]:
        out.append("")
        out.append(f"map {f['name']}:" if (multi or f["name"]) else "map:")
        for row in grid_of(f):
            out.append("  " + row)
    out += ["", "key:"]
    nw = max((disp_width(k["name"]) for k in m["key"]), default=4)
    for k in m["key"]:
        pad = " " * (nw - disp_width(k["name"]) + 2)
        line = f"  {k['ch']}  {k['name']}{pad}{k['kind']}"
        if k.get("color"):
            line += f"  {k['color']}"
        out.append(line)
    if m["marks"]:
        out += ["", "marks:"]
        iw = max(len(mk["id"]) for mk in m["marks"])
        for mk in m["marks"]:
            pos = f"{fmt_num(mk['x'])},{fmt_num(mk['y'])}" + (f"@{mk['floor']}" if multi else "")
            line = f"  {mk['id']:<{iw}}  {mk['kind']:<7} {pos:<8}"
            if mk.get("dir"):
                line += f" {mk['dir']}"
            if mk.get("label"):
                line += f"  {mk['label']}"
            out.append(line.rstrip())
    if m["routes"]:
        out += ["", "routes:"]
        for r in m["routes"]:
            head = r["name"]
            if r.get("dashed"):
                head += " dashed"
            if r.get("color"):
                head += " " + r["color"]
            if multi:
                head += " @" + r["floor"]
            pts = " > ".join(p if isinstance(p, str) else f"{fmt_num(p[0])},{fmt_num(p[1])}" for p in r["points"])
            out.append(f"  {head}: {pts}")
    if m["groups"]:
        out += ["", "groups:"]
        for g in m["groups"]:
            line = f"  {g['name']}: {g['x1']},{g['y1']} - {g['x2']},{g['y2']}"
            if multi:
                line += f" @{g['floor']}"
            out.append(line)
    for section in blockout.SECTIONS:
        if m.get(section):
            out += ["", section + ":"]
            out.extend("  " + blockout.item_text(section, item) for item in m[section])
    return "\n".join(out) + "\n"


def model_from_json(data) -> dict:
    """Validate the editor's JSON enough to serialise it safely."""
    m = {"title": str(data.get("title", "")).replace("\n", " "),
         "cell": str(data.get("cell", "")).replace("\n", " "),
         "desc": [str(d).replace("\n", " ") for d in data.get("desc", []) if str(d).strip()],
         "floors": [], "key": [], "marks": [], "routes": [], "groups": []}
    for f in data.get("floors", []):
        rows = [re.sub(r"\s", ".", str(r)) for r in f.get("rows", [])]
        m["floors"].append({"name": re.sub(r"[\s:：@]", "", str(f.get("name", ""))), "rows": rows})
    for k in data.get("key", []):
        ch = str(k.get("ch", ""))
        if len(ch) != 1 or ch in EMPTY or ch.isspace():
            continue
        kind = k.get("kind") if k.get("kind") in KINDS else "room"
        color = k.get("color")
        m["key"].append({"ch": ch, "name": re.sub(r"\s+", " ", str(k.get("name", "")).strip()) or "未命名",
                         "kind": kind, "color": color.upper() if isinstance(color, str) and HEX.match(color) else None})
    for mk in data.get("marks", []):
        kind = mk.get("kind") if mk.get("kind") in MARK_KINDS else "poi"
        mid = re.sub(r"\s", "", str(mk.get("id", ""))) or "m"
        m["marks"].append({"id": mid, "kind": kind, "x": num(float(mk.get("x", 0))), "y": num(float(mk.get("y", 0))),
                           "floor": str(mk.get("floor", "")), "dir": mk.get("dir") if mk.get("dir") in DIR_ANGLE else None,
                           "label": str(mk.get("label", "")).replace("\n", " ").strip()})
    for r in data.get("routes", []):
        pts = []
        for p in r.get("points", []):
            if isinstance(p, list) and len(p) == 2:
                pts.append([num(float(p[0])), num(float(p[1]))])
            elif isinstance(p, str) and p:
                pts.append(p)
        color = r.get("color")
        name = re.sub(r"[:：>]", "", str(r.get("name", "动线"))).strip() or "动线"
        m["routes"].append({"name": name, "dashed": bool(r.get("dashed")),
                            "color": color.upper() if isinstance(color, str) and HEX.match(color) else None,
                            "floor": str(r.get("floor", "")), "points": pts})
    for g in data.get("groups", []):
        m["groups"].append({"name": re.sub(r"[:：]", "", str(g.get("name", "分组"))).strip() or "分组",
                            "x1": int(g.get("x1", 0)), "y1": int(g.get("y1", 0)),
                            "x2": int(g.get("x2", 0)), "y2": int(g.get("y2", 0)),
                            "floor": str(g.get("floor", ""))})
    blockout.copy_sections(data, m)
    normalize(m)
    return m

# --------------------------------------------------------------------------- geometry


def _at(rows, x, y):
    if 0 <= y < len(rows) and 0 <= x < len(rows[y]):
        return rows[y][x]
    return None


def regions(rows) -> list[tuple[str, set]]:
    seen, out = set(), []
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in EMPTY or (x, y) in seen:
                continue
            cells, stack = set(), [(x, y)]
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                cells.add((cx, cy))
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if (nx, ny) not in seen and _at(rows, nx, ny) == ch:
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            out.append((ch, cells))
    return out


def largest_rect(cells: set):
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    w = x1 - x0 + 1
    heights = [0] * w
    best = (0, x0, y0, 1, 1)
    for y in range(y0, y1 + 1):
        for i in range(w):
            heights[i] = heights[i] + 1 if (x0 + i, y) in cells else 0
        stack: list[tuple[int, int]] = []
        for i in range(w + 1):
            h = heights[i] if i < w else 0
            start = i
            while stack and stack[-1][1] >= h:
                idx, hh = stack.pop()
                area, rw = hh * (i - idx), i - idx
                if hh and (area > best[0] or (area == best[0] and rw > best[3])):
                    best = (area, x0 + idx, y - hh + 1, rw, hh)
                start = idx
            stack.append((start, h))
    return best[1:]


def merge_segments(segs):
    """segs: dict style -> list of (axis, fixed, a, b). Merge collinear contiguous runs."""
    out = {}
    for style, lst in segs.items():
        by = {}
        for axis, fixed, a, b in lst:
            by.setdefault((axis, fixed), []).append((a, b))
        merged = []
        for (axis, fixed), runs in by.items():
            runs.sort()
            ca, cb = runs[0]
            for a, b in runs[1:]:
                if a <= cb:
                    cb = max(cb, b)
                else:
                    merged.append((axis, fixed, ca, cb))
                    ca, cb = a, b
            merged.append((axis, fixed, ca, cb))
        out[style] = merged
    return out

# --------------------------------------------------------------------------- render


def auto_px(cols: int) -> int:
    return max(14, min(36, round(900 / max(cols, 1))))


def mark_xy(m, ref, floor):
    if isinstance(ref, str):
        for mk in m["marks"]:
            if mk["id"] == ref:
                return (mk["x"], mk["y"]) if mk["floor"] == floor else None
        return None
    return (ref[0], ref[1])


def render_floor(m, floor, ox, oy, px, colors, rcolors, ruler=True) -> list[str]:
    keys = key_map(m)
    rows = grid_of(floor)
    fname = floor["name"]
    rows_n, cols_n = len(rows), (len(rows[0]) if rows else 0)
    W, H = cols_n * px, rows_n * px
    o: list[str] = []
    kind_of = lambda ch: keys.get(ch, {}).get("kind")  # noqa: E731

    # background + ruler
    o.append(f'<rect x="{ox}" y="{oy}" width="{W}" height="{H}" fill="#FBFAF6" stroke="#D8D4CA" stroke-width="1"/>')
    if ruler:
        for x in range(0, cols_n, 5):
            o.append(f'<text class="rl" x="{ox + x * px + px / 2:g}" y="{oy - 4}" text-anchor="middle">{x}</text>')
        for y in range(0, rows_n, 5):
            o.append(f'<text class="rl" x="{ox - 4}" y="{oy + y * px + px / 2 + 3:g}" text-anchor="end">{y}</text>')

    # fills, merged in horizontal runs
    def door_fill(x, y):
        for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
            c = _at(rows, x + dx, y + dy)
            if kind_of(c) == "room":
                return colors[c]
        return colors.get(rows[y][x], KIND_COLOR["door"])

    for y, row in enumerate(rows):
        x = 0
        while x < cols_n:
            ch = row[x]
            if ch in EMPTY or ch not in keys:
                if ch not in EMPTY:
                    o.append(f'<rect x="{ox + x * px}" y="{oy + y * px}" width="{px}" height="{px}" fill="#FF00FF" opacity=".5"/>')
                x += 1
                continue
            if kind_of(ch) == "door":
                o.append(f'<rect x="{ox + x * px}" y="{oy + y * px}" width="{px}" height="{px}" fill="{door_fill(x, y)}"/>')
                x += 1
                continue
            x2 = x
            while x2 + 1 < cols_n and row[x2 + 1] == ch:
                x2 += 1
            k = kind_of(ch)
            fill = colors[ch]
            extra = ' fill-opacity=".16"' if k == "zone" else ""
            o.append(f'<rect x="{ox + x * px}" y="{oy + y * px}" width="{(x2 - x + 1) * px}" height="{px}" fill="{fill}"{extra}/>')
            x = x2 + 1

    # faint grid
    d = [f"M{ox + x * px} {oy}V{oy + H}" for x in range(1, cols_n)]
    d += [f"M{ox} {oy + y * px}H{ox + W}" for y in range(1, rows_n)]
    if d:
        o.append(f'<path d="{"".join(d)}" stroke="#000" stroke-opacity=".07" stroke-width=".6" fill="none"/>')

    # outlines
    segs: dict = {}

    def edge(a, b, axis, fixed, s0):
        if a == b:
            return
        ka, kb = kind_of(a), kind_of(b)
        if "door" in (ka, kb):
            return
        if "room" in (ka, kb):
            style = ("wall", WALL_INK)
        elif "zone" in (ka, kb):
            style = ("zone", colors[a] if ka == "zone" else colors[b])
        else:
            return
        segs.setdefault(style, []).append((axis, fixed, s0, s0 + 1))

    for y in range(rows_n):
        for x in range(cols_n):
            a = rows[y][x]
            edge(a, _at(rows, x + 1, y), "v", x + 1, y)
            edge(a, _at(rows, x, y + 1), "h", y + 1, x)
            if x == 0:
                edge(a, None, "v", 0, y)
            if y == 0:
                edge(a, None, "h", 0, x)
    wall_w = max(1.6, px / 11)
    for (style, color), runs in merge_segments(segs).items():
        d = "".join(
            f"M{ox + fixed * px} {oy + a * px}V{oy + b * px}" if axis == "v" else f"M{ox + a * px} {oy + fixed * px}H{ox + b * px}"
            for axis, fixed, a, b in runs)
        if style == "wall":
            o.append(f'<path d="{d}" stroke="{color}" stroke-width="{wall_w:.1f}" stroke-linecap="square" fill="none"/>')
        else:
            o.append(f'<path d="{d}" stroke="{color}" stroke-width="1.6" stroke-dasharray="5 3" fill="none"/>')

    # door bars
    for y in range(rows_n):
        for x in range(cols_n):
            if kind_of(rows[y][x]) != "door":
                continue
            lr = sum(kind_of(_at(rows, x + dx, y)) in ("room", "wall") for dx in (-1, 1))
            ud = sum(kind_of(_at(rows, x, y + dy)) in ("room", "wall") for dy in (-1, 1))
            t = max(3.0, px * 0.16)
            cx, cy = ox + x * px + px / 2, oy + y * px + px / 2
            if ud > lr:  # wall runs vertically, bar vertical
                o.append(f'<rect x="{cx - t / 2:.1f}" y="{cy - px * .35:.1f}" width="{t:.1f}" height="{px * .7:.1f}" rx="1" fill="#8A5A2B"/>')
            else:
                o.append(f'<rect x="{cx - px * .35:.1f}" y="{cy - t / 2:.1f}" width="{px * .7:.1f}" height="{t:.1f}" rx="1" fill="#8A5A2B"/>')

    # Project connectors onto each of their landings. Leave legacy SVG untouched.
    for link in m.get("links", []):
        a, b = link["a"], link["b"]
        if fname not in (a[2], b[2]):
            continue
        (x0, y0), (x1, y1) = [(ox + (p[0]+.5)*px, oy + (p[1]+.5)*px) for p in (a, b)]
        dash = {"bridge": "", "ramp": "8 3", "stairs": "2 3"}[link["kind"]]
        attr = f' stroke-dasharray="{dash}"' if dash else ""
        o.append(f'<path d="M{x0:g} {y0:g}L{x1:g} {y1:g}" stroke="#23685F" stroke-width="2.5"{attr}/>')
        for p, cx, cy in ((a, x0, y0), (b, x1, y1)):
            if p[2] == fname:
                o.append(f'<circle cx="{cx:g}" cy="{cy:g}" r="3.5" fill="#23685F"/>')

    # groups
    glabels = []
    for g in m["groups"]:
        if g["floor"] != fname:
            continue
        gx, gy = ox + g["x1"] * px - 3, oy + g["y1"] * px - 3
        gw, gh = (g["x2"] - g["x1"] + 1) * px + 6, (g["y2"] - g["y1"] + 1) * px + 6
        o.append(f'<rect x="{gx}" y="{gy}" width="{gw}" height="{gh}" rx="4" fill="none" stroke="#5A564E" '
                 f'stroke-width="1.3" stroke-dasharray="7 4"/>')
        glabels.append(f'<text class="lb gl" x="{gx + 6}" y="{gy + 15}">{esc(g["name"])}</text>')

    # routes
    route_out = []
    rw = max(2.2, px / 10)
    for r, color in zip(m["routes"], rcolors):
        if r["floor"] != fname:
            continue
        pts = [mark_xy(m, p, fname) for p in r["points"]]
        pts = [(ox + (p[0] + .5) * px, oy + (p[1] + .5) * px) for p in pts if p]
        if len(pts) < 2:
            continue
        dash = ' stroke-dasharray="7 5"' if r.get("dashed") else ""
        poly = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
        route_out.append(f'<polyline points="{poly}" fill="none" stroke="{color}" stroke-width="{rw:.1f}" '
                         f'stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".9"{dash}/>')
        (x0, y0), (x1, y1) = pts[-2], pts[-1]
        ang = math.atan2(y1 - y0, x1 - x0)
        a = max(9.0, px * .45)
        tip = (x1, y1)
        lft = (x1 - a * math.cos(ang - .45), y1 - a * math.sin(ang - .45))
        rgt = (x1 - a * math.cos(ang + .45), y1 - a * math.sin(ang + .45))
        route_out.append(f'<polygon points="{tip[0]:.1f},{tip[1]:.1f} {lft[0]:.1f},{lft[1]:.1f} {rgt[0]:.1f},{rgt[1]:.1f}" fill="{color}"/>')
        route_out.append(f'<circle cx="{pts[0][0]:.1f}" cy="{pts[0][1]:.1f}" r="{rw * 1.6:.1f}" fill="#fff" stroke="{color}" stroke-width="{rw:.1f}"/>')
    o += route_out

    # marks
    s = max(14.0, min(26.0, px * .85))
    mlabels = []
    boxes: list[tuple[float, float, float, float]] = []  # x, y, w, h of things labels must avoid
    fs_m = max(11, min(13, round(px * .45)))
    for mk in m["marks"]:
        if mk["floor"] != fname:
            continue
        cx, cy = ox + (mk["x"] + .5) * px, oy + (mk["y"] + .5) * px
        rot = ""
        if mk["kind"] == "entry" and mk.get("dir"):
            rot = f" rotate({DIR_ANGLE[mk['dir']]} 12 12)"
        o.append(f'<g transform="translate({cx - s / 2:.1f} {cy - s / 2:.1f}) scale({s / 24:.3f}){rot}">{ICONS[mk["kind"]]}</g>')
        boxes.append((cx - s / 2, cy - s / 2, s, s))
        if mk["kind"] == "note":
            o.append(f'<text x="{cx:.1f}" y="{cy + s * .17:.1f}" text-anchor="middle" '
                     f'style="font-size:{s * .5:.1f}px;font-weight:700;fill:#fff">{esc(mk["id"])}</text>')
        if mk.get("label"):
            tw = text_width(mk["label"], fs_m)
            ty = cy + fs_m * .36
            if cx + s / 2 + 3 + tw > ox + W + 2 and cx - s / 2 - 3 - tw >= ox - 2:
                mlabels.append(f'<text class="lb ml" x="{cx - s / 2 - 3:.1f}" y="{ty:.1f}" text-anchor="end">{esc(mk["label"])}</text>')
                boxes.append((cx - s / 2 - 3 - tw, cy - fs_m * .7, tw, fs_m * 1.4))
            else:
                mlabels.append(f'<text class="lb ml" x="{cx + s / 2 + 3:.1f}" y="{ty:.1f}">{esc(mk["label"])}</text>')
                boxes.append((cx + s / 2 + 3, cy - fs_m * .7, tw, fs_m * 1.4))

    def hits(b):
        bx, by, bw, bh = b
        return any(bx < x + w and x < bx + bw and by < y + h and y < by + bh for x, y, w, h in boxes)

    # region labels
    fs = max(11, min(15, round(px * .5)))
    for ch, cells in regions(rows):
        k = keys.get(ch)
        if not k or k["kind"] in ("door", "wall") or not k["name"]:
            continue
        rx, ry, rw_, rh = largest_rect(cells)
        bx, by, bw, bh = ox + rx * px, oy + ry * px, rw_ * px, rh * px
        name, size = k["name"], fs
        big = k["kind"] in ("room", "zone")
        if not big:
            size = fs - 1
            if text_width(name, size) > bw - 4 or size * 1.2 > bh:
                continue
        lines = [name]
        if text_width(name, size) > bw - 4 and len(name) >= 3 and bh >= size * 2.6:
            h = math.ceil(len(name) / 2)
            lines = [name[:h], name[h:]]
        while size > 10 and max(text_width(t, size) for t in lines) > bw - 2:
            size -= 1
        cls = "lb rn" if big else "lb gn"
        lh = size * 1.2
        tw = max(text_width(t, size) for t in lines)
        th = lh * len(lines)
        cxl = bx + bw / 2
        # try the centre first, then step up/down inside the rectangle to dodge marks
        cands = [by + bh / 2]
        step = px / 2
        for k in range(1, int(bh / step) + 1):
            cands += [by + bh / 2 - k * step, by + bh / 2 + k * step]
        cy_l = cands[0]
        for c in cands:
            if c - th / 2 < by - 1 or c + th / 2 > by + bh + 1:
                continue
            if not hits((cxl - tw / 2, c - th / 2, tw, th)):
                cy_l = c
                break
        boxes.append((cxl - tw / 2, cy_l - th / 2, tw, th))
        y0 = cy_l - lh * (len(lines) - 1) / 2 + size * .36
        for i, t in enumerate(lines):
            o.append(f'<text class="{cls}" x="{cxl:.1f}" y="{y0 + i * lh:.1f}" text-anchor="middle" '
                     f'style="font-size:{size}px">{esc(t)}</text>')
    o += glabels + mlabels
    # route names: beside the longest segment that has room
    for r, color in zip(m["routes"], rcolors):
        if r["floor"] != fname:
            continue
        pts = [mark_xy(m, p, fname) for p in r["points"]]
        pts = [(ox + (p[0] + .5) * px, oy + (p[1] + .5) * px) for p in pts if p]
        if len(pts) < 2:
            continue
        tw, fsr = text_width(r["name"], 12), 12
        segs_r = sorted(zip(pts, pts[1:]), key=lambda ab: -math.dist(ab[0], ab[1]))
        place = None
        for (x0, y0_), (x1, y1) in segs_r:
            mx, my = (x0 + x1) / 2, (y0_ + y1) / 2
            if abs(x1 - x0) >= abs(y1 - y0_):
                cands = [(mx - tw / 2, my - 7), (mx - tw / 2, my + fsr + 5)]
            else:
                cands = [(mx + 7, my + 4), (mx - 7 - tw, my + 4)]
            for tx, ty in cands:
                b = (tx, ty - fsr, tw, fsr * 1.3)
                if not hits(b):
                    place = (tx, ty)
                    boxes.append(b)
                    break
            if place:
                break
        if not place:
            (x0, y0_), (x1, y1) = segs_r[0]
            place = ((x0 + x1) / 2 - tw / 2, (y0_ + y1) / 2 - 7)
        o.append(f'<text class="lb rt" x="{place[0]:.1f}" y="{place[1]:.1f}" style="fill:{color}">{esc(r["name"])}</text>')
    return o


def legend_items(m, colors, rcolors):
    keys = key_map(m)
    used = set()
    for f in m["floors"]:
        for row in grid_of(f):
            used.update(row)
    items, seen = [], set()
    for k in m["key"]:
        if k["ch"] not in used or k["kind"] in ("room", "zone"):
            continue
        sig = (k["name"], k["kind"], colors[k["ch"]])
        if sig in seen:
            continue
        seen.add(sig)
        items.append(("swatch", k, colors[k["ch"]]))
    kinds_used = []
    for mk in m["marks"]:
        if mk["kind"] not in kinds_used:
            kinds_used.append(mk["kind"])
    for kd in MARK_KINDS:
        if kd in kinds_used:
            items.append(("mark", kd, None))
    for r, c in zip(m["routes"], rcolors):
        items.append(("route", r, c))
    if m["groups"]:
        items.append(("group", None, None))
    return items, keys


def render_legend(items, x0, y0, width, cell_label):
    o, x, y = [], x0, y0
    row_h = 24

    def place(w):
        nonlocal x, y
        if x + w > x0 + width and x > x0:
            x, y = x0, y + row_h

    for kind, obj, color in items:
        if kind == "swatch":
            label = obj["name"]
        elif kind == "mark":
            label = MARK_LABEL[obj]
        elif kind == "route":
            label = obj["name"]
        else:
            label = "分组（虚线框）"
        w = 26 + text_width(label, 12) + 18
        place(w)
        cy = y + 8
        if kind == "swatch":
            k = obj
            if k["kind"] == "door":
                o.append(f'<rect x="{x}" y="{cy - 7}" width="16" height="14" fill="#F3E0B8" stroke="#B9AE98" stroke-width=".6"/>'
                         f'<rect x="{x + 3}" y="{cy - 1.5}" width="10" height="3" rx="1" fill="#8A5A2B"/>')
            else:
                o.append(f'<rect x="{x}" y="{cy - 7}" width="16" height="14" fill="{color}" stroke="#B9AE98" stroke-width=".6"/>')
        elif kind == "mark":
            o.append(f'<g transform="translate({x - 1} {cy - 9}) scale(.75)">{ICONS[obj]}</g>')
        elif kind == "route":
            dash = ' stroke-dasharray="5 3"' if obj.get("dashed") else ""
            o.append(f'<path d="M{x} {cy}H{x + 16}" stroke="{color}" stroke-width="2.6" stroke-linecap="round"{dash}/>')
        else:
            o.append(f'<rect x="{x + 1}" y="{cy - 6}" width="14" height="12" rx="2" fill="none" stroke="#5A564E" stroke-width="1.2" stroke-dasharray="4 2"/>')
        o.append(f'<text class="lg" x="{x + 22}" y="{cy + 4}">{esc(label)}</text>')
        x += w
    if cell_label:
        w = 150
        place(w)
        cy = y + 8
        o.append(f'<text class="lg" x="{x}" y="{cy + 4}">{esc(cell_label)}</text>')
        x += w
    return o, (y + row_h if items or cell_label else y0)


def scale_text(cell: str) -> str:
    if not cell:
        return ""
    mm = re.match(r"^\s*(\d+(?:\.\d+)?)\s*([a-zA-Z一-鿿]*)\s*$", cell)
    if mm:
        return f"比例：1 格 = {mm.group(1)}{mm.group(2) or 'm'}"
    return f"比例：1 格 = {cell}"


def render(m, px=None, ruler=True, chrome=True, only_floor=None):
    """Return (svg_text, meta). meta['floors'][name] = {ox, oy, px, cols, rows}."""
    colors = resolve_colors(m)
    rcolors = route_colors(m)
    floors = [f for f in m["floors"] if only_floor is None or f["name"] == only_floor] or m["floors"][:1]
    cols = max((len(grid_of(f)[0]) if f["rows"] else 0) for f in floors)
    px = px or auto_px(cols)
    margin = 16
    rul = 22 if ruler else 0
    ox = margin + rul
    y = margin
    body: list[str] = []
    meta = {"px": px, "floors": {}}
    if chrome:
        if m.get("title"):
            body.append(f'<text class="tt" x="{margin}" y="{y + 18}">{esc(m["title"])}</text>')
            y += 30
        for d in m.get("desc", []):
            body.append(f'<text class="ds" x="{margin}" y="{y + 12}">{esc(d)}</text>')
            y += 18
        if m.get("title") or m.get("desc"):
            y += 8
    show_floor_names = chrome and (len(m["floors"]) > 1 or any(f["name"] for f in floors))
    width_content = cols * px
    for f in floors:
        rows = grid_of(f)
        if show_floor_names:
            body.append(f'<text class="fl" x="{margin}" y="{y + 14}">{esc(f["name"])}</text>')
            y += 22
        y += 14 if ruler else 0
        oy = y
        body += render_floor(m, f, ox, oy, px, colors, rcolors, ruler)
        meta["floors"][f["name"]] = {"ox": ox, "oy": oy, "px": px, "cols": len(rows[0]) if rows else 0, "rows": len(rows)}
        y = oy + len(rows) * px + 18
    total_w = ox + width_content + margin
    if chrome:
        items, _ = legend_items(m, colors, rcolors)
        total_w = max(total_w, 420)
        leg, y2 = render_legend(items, margin, y, total_w - 2 * margin, scale_text(m.get("cell", "")))
        body += leg
        y = y2 + 4
    total_h = y + margin - 10
    style = (f"text{{font-family:{FONT};fill:{INK}}}"
             ".lb{paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round}"
             ".rn{font-weight:600}.gn{fill:#5F5B52}.ml{font-size:" + str(max(11, min(13, round(px * .45)))) + "px}"
             ".gl{font-size:12px;font-weight:600;fill:#4A463F}.rt{font-size:12px;font-weight:700}"
             ".rl{font-size:9px;fill:#9A958A}.tt{font-size:18px;font-weight:700}.ds{font-size:12px;fill:#6B675E}"
             ".fl{font-size:14px;font-weight:700;fill:#4A463F}.lg{font-size:12px;fill:#4A463F}")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{total_w:g}" height="{total_h:g}" '
           f'viewBox="0 0 {total_w:g} {total_h:g}" role="img">'
           f'<title>{esc(m.get("title") or "布局示意图")}</title><style>{style}</style>'
           f'<rect width="100%" height="100%" fill="#ffffff"/>' + "".join(body) + "</svg>")
    meta["width"], meta["height"] = total_w, total_h
    return svg, meta


def preview_html(m, svg, src_text) -> str:
    return ("<!doctype html><meta charset=utf-8><title>" + esc(m.get("title") or "布局示意图") + "</title>"
            "<style>body{margin:0;padding:16px;background:#f3f2ee;font-family:" + FONT + "}"
            ".card{background:#fff;display:inline-block;box-shadow:0 1px 3px #0002}"
            "pre{background:#fff;padding:12px;font:13px/1.45 Consolas,'Cascadia Mono',monospace;overflow:auto}"
            "</style><div class=card>" + svg + "</div><details><summary>源文件</summary><pre>"
            + esc(src_text) + "</pre></details>")

def artifact(m, kind):
    errors = [msg for lv, _, msg in check(m) if lv == "error"]
    if errors:
        raise ValueError(" / ".join(errors))
    scene = blockout.scene_for(m)
    if not scene["meshes"]:
        raise ValueError("请先在地图上画一块地面")
    if kind == "obj":
        return blockout.export_obj(scene), "text/plain; charset=utf-8"
    if kind == "glb":
        return blockout.export_glb(scene), "model/gltf-binary"
    if kind != "html":
        raise ValueError("只支持 glb / obj / html")
    # Snapshot is portable, without server paths, remote assets or executable user text.
    payload = dict(title=m["title"], scene=scene, svg=render(m)[0], source=dump(m),
                   cameras=m.get("cameras", []),
                   glb=base64.b64encode(blockout.export_glb(scene)).decode(),
                   obj=base64.b64encode(blockout.export_obj(scene)).decode())
    text = (HERE / "share.html").read_text(encoding="utf-8")
    scripts = "\n".join((HERE / file).read_text(encoding="utf-8")
                        for file in ("walk.js", "viewport.js", "bookmarks.js"))
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    text = text.replace("/*SCRIPTS*/", scripts).replace("/*PAYLOAD*/", data)
    return text.encode(), "text/html; charset=utf-8"


# --------------------------------------------------------------------------- outputs


def out_base(path: pathlib.Path) -> pathlib.Path:
    name = path.name
    for suf in (".layout.txt", ".txt"):
        if name.endswith(suf):
            return path.with_name(name[: -len(suf)])
    return path.with_suffix("")


def print_problems(probs, path) -> int:
    errors = 0
    for level, line, msg in probs:
        where = f"{path}:{line}" if line else str(path)
        print(f"{'错误' if level == 'error' else '提醒'} {where}  {msg}", file=sys.stderr)
        errors += level == "error"
    return errors


def write_atomic(path: pathlib.Path, text: str | bytes):
    tmp = path.with_name(path.name + ".tmp")
    if isinstance(text, bytes):
        tmp.write_bytes(text)
    else:
        with tmp.open("w", encoding="utf-8", newline="\n") as dest:
            dest.write(text)
    os.replace(tmp, path)

# --------------------------------------------------------------------------- editor server


class EditorState:
    def __init__(self, path: pathlib.Path):
        self.path = path
        self.lock = threading.Lock()

    def mtime(self):
        try:
            return str(self.path.stat().st_mtime_ns)
        except FileNotFoundError:
            return 0


def make_handler(state: EditorState, port_ref: dict):

    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _host_ok(self):
            host = (self.headers.get("Host") or "").split(":")[0]
            return host in ("127.0.0.1", "localhost")

        def _send(self, code, body, ctype="application/json; charset=utf-8"):
            data = body.encode("utf-8") if isinstance(body, str) else body
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj, ensure_ascii=False))

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n > 20_000_000:
                raise ValueError("too large")
            return json.loads(self.rfile.read(n).decode("utf-8") or "{}")

        def do_GET(self):
            if not self._host_ok():
                return self._send(403, "forbidden", "text/plain")
            if self.path in ("/", "/index.html"):
                return self._send(200, (HERE / "editor.html").read_text(encoding="utf-8"), "text/html; charset=utf-8")
            if self.path in ("/walk.js", "/viewport.js", "/bookmarks.js", "/space.js", "/space.css"):
                mime = "text/css" if self.path.endswith(".css") else "text/javascript"
                return self._send(200, (HERE / self.path[1:]).read_bytes(), mime + "; charset=utf-8")
            if self.path == "/api/state":
                with state.lock:
                    m, probs = load(state.path)
                    return self._json({
                        "model": strip_private(m), "mtime": state.mtime(), "path": str(state.path),
                        "problems": [list(p) for p in probs], "icons": ICONS,
                        "kinds": KINDS, "kindLabel": KIND_LABEL, "markKinds": MARK_KINDS,
                        "markLabel": MARK_LABEL, "roomPalette": ROOM_PALETTE, "zonePalette": ZONE_PALETTE,
                        "kindColor": KIND_COLOR, "routePalette": ROUTE_PALETTE})
            if self.path == "/api/mtime":
                return self._json({"mtime": state.mtime()})
            return self._send(404, "not found", "text/plain")

        def do_POST(self):
            if not self._host_ok():
                return self._send(403, "forbidden", "text/plain")
            try:
                data = self._body()
                if self.path == "/api/sections":
                    result = {}
                    for section in ("links", "anchors", "cameras"):
                        for line in data.get(section, "").splitlines():
                            if line.strip():
                                result.setdefault(section, []).append(blockout.read_item(section, line))
                    return self._json(result)
                m = model_from_json(data.get("model", {}))
                if self.path == "/api/scene":
                    return self._json(blockout.scene_for(m))
                if self.path == "/api/export":
                    body, mime = artifact(m, data.get("kind"))
                    return self._send(200, body, mime)
            except Exception as e:  # noqa: BLE001
                return self._json({"ok": False, "error": f"数据有误：{e}"}, 400)
            if self.path == "/api/render":
                floor = data.get("floor")
                chrome = bool(data.get("chrome"))
                svg, meta = render(m, px=data.get("px"), ruler=True, chrome=chrome,
                                   only_floor=None if chrome else floor)
                return self._json({"svg": svg, "meta": meta, "colors": resolve_colors(m),
                                   "routeColors": route_colors(m),
                                   "problems": [list(p) for p in check(m)]})
            if self.path == "/api/save":
                with state.lock:
                    if data.get("mtime", state.mtime()) != state.mtime():
                        return self._json({"ok": False, "error": "文件已在外部修改，请先处理版本冲突"})
                    old, parse_errors = parse(state.path.read_text(encoding="utf-8"))
                    if any(lv == "error" for lv, _, _ in parse_errors):
                        return self._json({"ok": False, "error": "原文有无法识别的行，先修正原文再保存，避免丢失数据"})
                    if any(old.get(s) for s in blockout.SECTIONS) and not data.get("supportsSpace"):
                        return self._json({"ok": False, "error": "请刷新编辑器再保存，以免丢失 3D 参数"})
                    errors = [s for lv, _, s in blockout.check(m) if lv == "error"]
                    if errors:
                        return self._json({"ok": False, "error": " / ".join(errors)})
                    text = dump(m)
                    write_atomic(state.path, text)
                    svg, _ = render(m)
                    svg_path = out_base(state.path).with_suffix(".svg")
                    write_atomic(svg_path, svg)
                    return self._json({"ok": True, "mtime": state.mtime(), "svg": str(svg_path),
                                       "problems": [list(p) for p in check(m)]})
            return self._send(404, "not found", "text/plain")

    return H


def cmd_edit(args) -> int:
    path = pathlib.Path(args.file).resolve()
    if not path.exists():
        if not args.new:
            print(f"文件不存在：{path}\n新建请加 --new 宽x高，例如 --new 28x20", file=sys.stderr)
            return 1
        mm = re.match(r"^(\d+)[xX×](\d+)$", args.new)
        if not mm:
            print("--new 的格式是 宽x高，例如 28x20", file=sys.stderr)
            return 1
        path.parent.mkdir(parents=True, exist_ok=True)
        title = out_base(path).name
        write_atomic(path, dump(empty_model(title, int(mm.group(1)), int(mm.group(2)))))
        print(f"已新建 {path}")
    _, probs = load(path)
    if print_problems(probs, path):
        print("请先修正源文件中无法识别的行，以免保存时丢失内容。", file=sys.stderr)
    state = EditorState(path)
    port_ref: dict = {}
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(state, port_ref))
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    print(f"编辑器已启动：{url}\n正在编辑：{path}\n按 Ctrl+C 结束。", flush=True)
    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0

# --------------------------------------------------------------------------- CLI


def main(argv=None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Blockout Studio: 2D 平面、3D 灰盒与离线审阅")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check")
    p.add_argument("file")
    p = sub.add_parser("export")
    p.add_argument("file")
    p.add_argument("--format", choices=("glb", "obj", "html"))
    p.add_argument("-o", "--out")
    p = sub.add_parser("render")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--px", type=int)
    p.add_argument("--no-ruler", action="store_true")
    p = sub.add_parser("preview")
    p.add_argument("file")
    p.add_argument("-o", "--out")
    p.add_argument("--px", type=int)
    p = sub.add_parser("edit")
    p.add_argument("file")
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--no-browser", action="store_true")
    p.add_argument("--new", help="文件不存在时新建，宽x高，例如 28x20")
    args = ap.parse_args(argv)

    if args.cmd == "edit":
        return cmd_edit(args)
    path = pathlib.Path(args.file)
    m, probs = load(path)
    errors = print_problems(probs, path)
    if args.cmd == "check":
        print("没有错误" if not errors else f"{errors} 个错误", file=sys.stderr)
        return 1 if errors else 0
    if args.cmd == "export":
        if errors:
            return 1
        ext = pathlib.Path(args.out).suffix.lower()[1:] if args.out else None
        kind = args.format or ext or "glb"
        if ext is not None and ext != kind:
            ap.error("输出扩展名与 --format 不一致")
        out = pathlib.Path(args.out) if args.out else pathlib.Path(str(out_base(path)) +
            (".share.html" if kind == "html" else "." + kind))
        try:
            body, _ = artifact(m, kind)
            write_atomic(out, body)
        except ValueError as exc:
            print(f"无法导出：{exc}", file=sys.stderr)
            return 1
        print(out)
        return 0
    svg, _ = render(m, px=args.px, ruler=not getattr(args, "no_ruler", False))
    if args.cmd == "render":
        out = pathlib.Path(args.out) if args.out else out_base(path).with_suffix(".svg")
        write_atomic(out, svg)
    else:
        out = pathlib.Path(args.out) if args.out else out_base(path).with_suffix(".html")
        write_atomic(out, preview_html(m, svg, path.read_text(encoding="utf-8")))
    print(out)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
