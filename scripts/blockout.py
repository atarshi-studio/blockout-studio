"""Optional layout extensions. Coordinates in metres, +X east, +Y up, +Z south."""
import json
import math
import re
import struct

SECTIONS = ("elevation", "links", "anchors", "cameras")
WALKABLE = {"room", "ground", "road", "door", "zone"}
SHAPES = {"box": ("width", "depth", "height"), "cylinder": ("radius", "height"),
          "dome": ("radius",)}
LENS = ("x", "y", "z", "yaw", "pitch", "fov")


def number(value):
    n = float(value)
    if not math.isfinite(n) or abs(n) > 1e6:
        raise ValueError("数值必须有限且绝对值不超过 1000000")
    return int(n) if n.is_integer() else n


def metres(label):
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(m|米|cm|厘米)?\s*", label, re.I)
    if not match:
        raise ValueError("请先填写每格的米数，例如 1m 或 50cm")
    size = float(match[1]) / (100 if (match[2] or "").lower() in ("cm", "厘米") else 1)
    if not .01 <= size <= 10000:
        raise ValueError("每格应在 0.01 到 10000 米之间")
    return size


def point(token):
    match = re.fullmatch(r"(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:@([^@\s:：]+))?", token)
    if not match:
        raise ValueError("端点格式为 x,y@层")
    return [number(match[1]), number(match[2]), match[3] or ""]


def read_item(section, line):
    parts = re.split("[:：]", line, maxsplit=1)
    if len(parts) != 2 or not parts[0].strip():
        raise ValueError("缺少名称或冒号")
    name, words = parts[0].strip(), parts[1].split()
    args = {}
    if section == "elevation":
        ch, _, floor = name.rpartition("@")
        if len(ch) > 1 or not floor or name.startswith("@") and not ch:
            raise ValueError("地块写成单字符@层名")
        item = dict(floor="" if floor == "*" else floor, ch=ch)
        fields = ("floor_y", "height")
    elif section == "links":
        if name not in ("ramp", "stairs", "bridge") or len(words) < 3 or words[1] != ">":
            raise ValueError("示例 ramp: 1,2@1F > 9,2@2F width=2")
        item = dict(kind=name, a=point(words[0]), b=point(words[2]))
        fields = ("width", "steps") if name == "stairs" else ("width",)
        words = words[3:]
    elif section == "anchors":
        if not words or words[0] not in SHAPES:
            raise ValueError("远景形体可选 cylinder / dome / box")
        item = dict(name=name, kind=words.pop(0))
        fields = ("x", "z", "floor_y") + SHAPES[item["kind"]]
    else:
        item, fields = {"name": name}, LENS
    for word in words:
        key, _, value = word.partition("=")
        if key == "elevation":
            key = "floor_y"
        if key not in fields or key in args or not value:
            raise ValueError("未知、重复或缺值的参数 " + key)
        args[key] = number(value)
    if section == "elevation":
        if not args:
            raise ValueError("至少填写 floor_y 或 height")
    else:
        for key in fields:
            if key not in args:
                raise ValueError("缺少 " + key)
    for key in ("height", "radius", "width", "depth"):
        if key in args and args[key] <= 0:
            raise ValueError(key + " 必须大于 0")
    if "steps" in args and (not isinstance(args["steps"], int) or not 1 <= args["steps"] <= 1024):
        raise ValueError("steps 应为 1–1024 的整数")
    if section == "cameras" and (abs(args["pitch"]) > 90 or not 10 <= args["fov"] <= 130):
        raise ValueError("pitch 范围 ±90°，fov 范围 10–130°")
    return {**item, **args}


def item_text(section, item):
    def ref(pt):
        return f"{number(pt[0])},{number(pt[1])}" + ("@" + pt[2] if pt[2] else "")

    if section == "elevation":
        head = (item["ch"] + "@" if item["ch"] else "") + (item["floor"] or "*") + ":"
        fields = [k for k in ("floor_y", "height") if k in item]
    elif section == "links":
        head = f"{item['kind']}: {ref(item['a'])} > {ref(item['b'])}"
        fields = ("width", "steps") if item["kind"] == "stairs" else ("width",)
    elif section == "anchors":
        head = item["name"] + ": " + item["kind"]
        fields = ("x", "z", "floor_y") + SHAPES[item["kind"]]
    else:
        head, fields = item["name"] + ":", LENS
    line = " ".join([head] + [f"{k}={number(item[k])}" for k in fields])
    if len(line.splitlines()) != 1:
        raise ValueError("3D 参数不能换行")
    return line


def copy_sections(data, model):
    # Same validation for text and browser input. No silent field loss on save.
    for section in SECTIONS:
        for item in data.get(section, []):
            parsed = read_item(section, item_text(section, item))
            if parsed != item:
                raise ValueError(f"{section} 格式无效，请检查名称及参数")
            model.setdefault(section, []).append(parsed)


def resolve(model):
    default = model["floors"][0]["name"]
    for item in model.get("elevation", []):
        item["floor"] = item["floor"] or default
    for link in model.get("links", []):
        for pt in (link["a"], link["b"]):
            pt[2] = pt[2] or default


def terrain(m):
    # Without explicit data these are preview defaults only, never serialized.
    keys = {k["ch"]: k for k in m["key"]}
    overrides = {(it["floor"], it["ch"]): it for it in m.get("elevation", [])}
    cells = {}
    for n, f in enumerate(m["floors"]):
        floor = f["name"]
        base = overrides.get((floor, ""), {})
        for y, row in enumerate(f["rows"]):
            for x, ch in enumerate(row):
                if ch not in keys:
                    continue
                kind = keys[ch]["kind"]
                own = overrides.get((floor, ch), {})
                level = own.get("floor_y", base.get("floor_y", n * 4))
                default = base.get("height", 3) if kind in ("wall", "room", "block") else .15
                cells[floor, x, y] = (ch, kind, level, own.get("height", default))
    for (floor, x, y), (ch, kind, level, h) in cells.items():
        if kind == "door" and "floor_y" not in overrides.get((floor, ch), {}):
            for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)):
                nb = cells.get((floor, x + dx, y + dy))
                if nb and nb[1] == "room":
                    cells[floor, x, y] = ch, kind, nb[2], h
                    break
    return cells


def at(cells, pt):
    x, y, floor = pt
    return cells.get((floor, math.floor(x + .5), math.floor(y + .5)))


def check(m, force=False):
    if not force and not any(m.get(section) for section in SECTIONS):
        return []
    try:
        size = metres(m["cell"])
    except ValueError as error:
        return [("error", 0, str(error))]
    issues = []
    floors = {f["name"] for f in m["floors"]}
    keys = {k["ch"] for k in m["key"]}
    for section in ("anchors", "cameras", "elevation"):
        seen = set()
        for item in m.get(section, []):
            ln = item.get("_line", 0)
            ref = item.get("name") if section != "elevation" else (item["floor"], item["ch"])
            if ref in seen:
                issues.append(("error", ln, f"{section} 重复定义 {ref}"))
            seen.add(ref)
            if section == "elevation" and (item["floor"] not in floors or
                                           item["ch"] and item["ch"] not in keys):
                issues.append(("error", ln, f"高程引用无效 {ref}"))
    cells = terrain(m)
    for idx, link in enumerate(m.get("links", []), 1):
        kind, a, b = link["kind"], link["a"], link["b"]
        sa, sb = at(cells, a), at(cells, b)
        ln, label = link.get("_line", 0), f"{kind} #{idx}"
        if not sa or not sb or sa[1] not in WALKABLE or sb[1] not in WALKABLE:
            issues.append(("error", ln, label + " 两端必须落在可走格内"))
            continue
        rise = abs(sa[2] - sb[2])
        run = math.dist(a[:2], b[:2]) * size
        if run:
            run *= 1-2*landing_trim(b[0]-a[0], b[1]-a[1])
        if run < .01 or kind == "bridge" and rise > .001:
            issues.append(("error", ln, label + " 需有水平距离，平桥两端须等高"))
        elif kind == "stairs" and (rise / link["steps"] > .3 or run / link["steps"] < .2):
            issues.append(("warn", ln, label + " 踏步偏高或偏窄，建议每阶高 0.15–0.18m、深 ≥0.28m"))
        elif kind == "ramp" and rise / run > .5:
            issues.append(("warn", ln, label + " 坡度超过 1:2，实走可能受阻"))
        if link["width"] < .65:
            issues.append(("warn", ln, label + " 宽度不足，可能无法通行"))
    return issues


def landing_trim(dx, dz):
    return min(.45, .5 / max(abs(dx), abs(dz)))


def prism(scene, mesh, x, z, dx, dz, width, y0, y1, depth, walk, solid=True):
    """A rectangular strip with a linear top. Render and collision share dimensions."""
    length = math.hypot(dx, dz)
    ux, uz = dx / length, dz / length
    rx, rz = -uz * width / 2, ux * width / 2
    base = len(mesh["v"]) // 3
    for offset in (0, -depth):
        for px, pz, h, side in ((x, z, y0, -1), (x, z, y0, 1),
                                (x + dx, z + dz, y1, 1), (x + dx, z + dz, y1, -1)):
            mesh["v"].extend((px + rx * side, h + offset, pz + rz * side))
    for a, b, c, d in ((0, 1, 2, 3), (7, 6, 5, 4), (1, 0, 4, 5),
                       (2, 1, 5, 6), (3, 2, 6, 7), (0, 3, 7, 4)):
        mesh["i"].extend(base + i for i in (a, b, c, a, c, d))
    if solid:
        scene["solids"].append([x, z, ux, uz, length, width / 2, y0, y1, depth, walk])


def landmark(scene, mesh, item):
    x, z, y = item["x"], item["z"], item["floor_y"]
    if item["kind"] == "box":
        h = item["height"]
        prism(scene, mesh, x - item["width"]/2, z, item["width"], 0,
              item["depth"], y+h, y+h, h, False, False)
        return
    radius, segments = item["radius"], 32
    dome = item["kind"] == "dome"
    rings = 10 if dome else 2
    for j in range(rings):
        phi = math.pi * j / (2 * rings) if dome else 0
        r = radius * math.cos(phi)
        h = radius * math.sin(phi) if dome else j * item["height"]
        for k in range(segments):
            theta = math.tau * k / segments
            mesh["v"].extend((x + r * math.cos(theta), y+h, z + r * math.sin(theta)))
            if j:
                a = (j-1)*segments + k
                b = (j-1)*segments + (k+1) % segments
                mesh["i"].extend((a, a+segments, b, b, a+segments, b+segments))
    top, last = rings * segments, (rings-1)*segments
    mesh["v"].extend((x, y+item.get("height", radius), z, x, y, z))
    for k in range(segments):
        nxt = (k+1) % segments
        mesh["i"].extend((last+k, top, last+nxt, k, nxt, top+1))


def scene_for(m):
    errors = [s for lv, _, s in check(m, True) if lv == "error"]
    if errors:
        raise ValueError(" / ".join(errors))
    size, cells = metres(m["cell"]), terrain(m)
    names = {k["ch"]: k["name"] for k in m["key"]}
    scene = dict(cell=size, meshes=[], solids=[], spawn=None)
    groups = {}

    def group(floor, ch, kind, name="", far=False):
        key = (floor, ch, kind, name)
        if key not in groups:
            label = name or (ch + "_" + names[ch])
            prefix = "Far" if far else (floor or "1F")
            mesh = dict(name=f"{prefix}_{kind}_{label}", kind=kind, floor=floor,
                        ch=ch, far=far, v=[], i=[])
            scene["meshes"].append(mesh)
            groups[key] = mesh
        return groups[key]

    # Consolidate equal cells into rectangles without filling non-rectangular holes.
    used = set()
    walls = {}
    for pos, tile in cells.items():
        floor, x, z = pos
        ch, kind, y, h = tile
        if pos not in used:
            end, bottom = x+1, z+1
            while cells.get((floor, end, z)) == tile and (floor, end, z) not in used:
                end += 1
            while all(cells.get((floor, u, bottom)) == tile and (floor, u, bottom) not in used
                      for u in range(x, end)):
                bottom += 1
            used.update((floor, u, v) for v in range(z, bottom) for u in range(x, end))
            top = y+h if kind in ("block", "wall") else y
            mesh = group(floor, ch, kind if kind not in ("zone", "road", "ground") else "floor")
            prism(scene, mesh, x*size, (z+bottom)*size/2, (end-x)*size, 0, (bottom-z)*size,
                  top, top, .15 if kind == "room" else h, kind in WALKABLE)
        if kind != "room":
            continue
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = cells.get((floor, x+dx, z+dz))
            if nb and (nb[0] == ch or nb[1] == "door"):
                continue
            if nb and nb[1] == "room" and (dx < 0 or dz < 0):
                continue
            lo, hi = y, y+h
            if nb and nb[1] == "room":
                lo, hi = min(y, nb[2]), max(y+h, nb[2]+nb[3])
            fixed, start = (x+(dx > 0), z) if dx else (z+(dz > 0), x)
            walls.setdefault((floor, ch, bool(dx), fixed, lo, hi), []).append(start)
    for (floor, ch, vertical, fixed, lo, hi), runs in walls.items():
        start, stop = runs[0], runs[0]+1
        for val in runs[1:] + [None]:
            if val == stop:
                stop += 1
                continue
            x, z = (fixed, start) if vertical else (start, fixed)
            span = (stop-start)*size
            prism(scene, group(floor, ch, "wall"), x*size, z*size,
                  0 if vertical else span, span if vertical else 0, min(.12, size*.15),
                  hi, hi, hi-lo, False)
            if val is not None:
                start, stop = val, val+1
    for idx, link in enumerate(m.get("links", []), 1):
        a, b, kind = link["a"], link["b"], link["kind"]
        low, high = at(cells, a)[2], at(cells, b)[2]
        if low > high:
            a, b, low, high = b, a, high, low
        mesh = group(a[2], "", kind, f"{idx:02d}_to_{b[2] or '1F'}")
        x, z = (a[0]+.5)*size, (a[1]+.5)*size
        dx, dz = (b[0]-a[0])*size, (b[1]-a[1])*size
        # Terminate on landing edges so a raised landing never covers a ramp.
        trim = landing_trim(b[0]-a[0], b[1]-a[1])
        x, z = x+dx*trim, z+dz*trim
        dx, dz = dx*(1-2*trim), dz*(1-2*trim)
        steps = link.get("steps", 1)
        for j in range(steps):
            top = low + (high-low)*(j+1)/steps
            prism(scene, mesh, x+dx*j/steps, z+dz*j/steps, dx/steps, dz/steps, link["width"],
                  low if kind == "ramp" else top, top, .2+(high-low)/steps if kind == "stairs" else .2, True)
    for item in m.get("anchors", []):
        landmark(scene, group("", "", item["kind"], item["name"], True), item)
    for mk in m["marks"]:
        if mk["kind"] != "entry":
            continue
        tile = at(cells, (mk["x"], mk["y"], mk["floor"]))
        if tile and tile[1] in WALKABLE:
            yaw = {"right": math.pi/2, "down": math.pi, "left": -math.pi/2}.get(mk.get("dir"), 0)
            scene["spawn"] = [(mk["x"]+.5)*size, tile[2], (mk["y"]+.5)*size, yaw]
            break
    if not scene["spawn"]:
        for (_, x, z), (_, kind, y, _) in cells.items():
            if kind in WALKABLE:
                scene["spawn"] = [(x+.5)*size, y, (z+.5)*size, 0]
                break
    if not scene["spawn"]:
        scene["spawn"] = [0, 0, 0, 0]
    return scene


def export_obj(scene):
    rows, start = ["# Blockout Studio | metres | Y up"], 1
    for mesh in scene["meshes"]:
        name = re.sub(r"[\s#/\\]+", "_", mesh["name"])
        rows.extend(("o " + name, "g " + name))
        for x, y, z in zip(*[iter(mesh["v"])]*3):
            rows.append(f"v {x:.9g} {y:.9g} {z:.9g}")
        for a, b, c in zip(*[iter(mesh["i"])]*3):
            rows.append(f"f {a+start} {b+start} {c+start}")
        start += len(mesh["v"]) // 3
    return ("\n".join(rows) + "\n").encode()


def export_glb(scene):
    if not scene["meshes"]:
        raise ValueError("还没有可导出的几何体")
    binary = bytearray()
    doc = dict(asset={"version": "2.0", "generator": "Blockout Studio"}, scene=0,
               scenes=[{"nodes": []}], nodes=[], meshes=[], accessors=[], bufferViews=[])
    parents = {}

    def accessor(values, vertices):
        idx = len(doc["accessors"])
        code = "f" if vertices else "I"
        packed = struct.pack(f"<{len(values)}{code}", *values)
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(packed),
                                       target=34962 if vertices else 34963))
        binary.extend(packed)
        acc = dict(bufferView=idx, componentType=5126 if vertices else 5125,
                   count=len(values)//3 if vertices else len(values), type="VEC3" if vertices else "SCALAR")
        if vertices:
            xyz = list(zip(*struct.iter_unpack("<fff", packed)))
            acc.update(min=list(map(min, xyz)), max=list(map(max, xyz)))
        doc["accessors"].append(acc)
        return idx

    for mesh in scene["meshes"]:
        parent = "Far" if mesh["far"] else "Level_" + (mesh["floor"] or "1F")
        if parent not in parents:
            doc["scenes"][0]["nodes"].append(len(doc["nodes"]))
            parents[parent] = dict(name=parent, children=[])
            doc["nodes"].append(parents[parent])
        parents[parent]["children"].append(len(doc["nodes"]))
        doc["nodes"].append(dict(name=mesh["name"], mesh=len(doc["meshes"])))
        prim = dict(attributes={"POSITION": accessor(mesh["v"], True)}, indices=accessor(mesh["i"], False))
        doc["meshes"].append(dict(name=mesh["name"], primitives=[prim]))
    doc["buffers"] = [dict(byteLength=len(binary))]
    js = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 28+len(js)+len(binary), len(js), b"JSON") + js
            + struct.pack("<I4s", len(binary), b"BIN\0") + binary)
