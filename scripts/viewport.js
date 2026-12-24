(function () {
  "use strict";

  var STYLE_ID = "lvp-viewport-style-v1";
  var DEFAULT_FOV_DEG = 60;
  var EYE_HEIGHT = 1.8;
  var WALK_SPEED = 4.5;
  var WALKABLE_KINDS = { floor: 1, room: 1, door: 1, ramp: 1, stairs: 1, bridge: 1 };
  var KIND_LABEL = {
    floor: "地板", room: "房间", wall: "墙", block: "障碍", door: "门",
    water: "水", ramp: "坡道", stairs: "楼梯", bridge: "桥",
    cylinder: "圆柱", dome: "穹顶", box: "体块"
  };
  var KIND_RGB = {
    floor: [0.85, 0.84, 0.80],
    room: [0.86, 0.84, 0.80],
    wall: [0.65, 0.63, 0.60],
    block: [0.60, 0.57, 0.52],
    door: [0.78, 0.64, 0.47],
    water: [0.54, 0.69, 0.78],
    ramp: [0.80, 0.76, 0.67],
    stairs: [0.82, 0.77, 0.66],
    bridge: [0.74, 0.76, 0.79],
    cylinder: [0.72, 0.74, 0.77],
    dome: [0.73, 0.75, 0.79],
    box: [0.71, 0.73, 0.76]
  };

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = [
      ".lvp-root{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background:#eceae4;color:#2e2c28;font:12px/1.4 'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif;user-select:none;-webkit-user-select:none}",
      ".lvp-bar{flex:none;display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:5px 8px;background:#faf9f6;border-bottom:1px solid #dedbd2;z-index:2}",
      ".lvp-btn{font:inherit;line-height:1.2;padding:3px 8px;border:1px solid #d4d0c5;border-radius:4px;background:#fff;color:#2e2c28;cursor:pointer;white-space:nowrap}",
      ".lvp-btn:hover{border-color:#aaa496;background:#f7f6f2}",
      ".lvp-btn.on{background:#2e2c28;color:#fff;border-color:#2e2c28}",
      ".lvp-btn.acc{background:#d85a30;color:#fff;border-color:#d85a30}",
      ".lvp-btn.acc:hover{background:#c24d26;border-color:#c24d26}",
      ".lvp-sep{width:1px;height:16px;background:#e0ddd4;margin:0 2px}",
      ".lvp-sp{flex:1;min-width:4px}",
      ".lvp-stage{position:relative;flex:1;min-height:0;min-width:0;overflow:hidden;background:#eceae4}",
      ".lvp-cv{display:block;width:100%;height:100%;touch-action:none}",
      ".lvp-hud{position:absolute;left:8px;top:8px;max-width:calc(100% - 16px);padding:5px 9px;border-radius:5px;background:rgba(36,34,30,.76);color:#f5f4f0;font-size:12px;line-height:1.45;pointer-events:none;white-space:pre-line;backdrop-filter:blur(3px)}",
      ".lvp-hud:empty{display:none}",
      ".lvp-cross{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;pointer-events:none;display:none}",
      ".lvp-cross::before,.lvp-cross::after{content:'';position:absolute;background:rgba(46,44,40,.82);box-shadow:0 0 0 1px rgba(255,255,255,.7)}",
      ".lvp-cross::before{left:6px;top:0;width:2px;height:14px}",
      ".lvp-cross::after{left:0;top:6px;width:14px;height:2px}",
      ".lvp-root.lvp-walk .lvp-cross{display:block}",
      ".lvp-guide{flex:none;padding:4px 8px;background:#faf9f6;border-top:1px solid #dedbd2;color:#6b675e;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".lvp-toast{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);padding:5px 12px;border-radius:5px;background:rgba(46,44,40,.88);color:#fff;font-size:12px;pointer-events:none;opacity:0;transition:opacity .18s;z-index:4;white-space:nowrap}",
      ".lvp-toast.show{opacity:1}",
      ".lvp-err{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:#f3f2ee;color:#4a463f;z-index:5}",
      ".lvp-err strong{font-size:14px;color:#2e2c28;margin-bottom:6px}"
    ].join("\n");
    document.head.appendChild(st);
  }

  // ------------------------------------------------------------------ math
  function mat4Perspective(out, fovy, aspect, near, far) {
    var f = 1.0 / Math.tan(fovy * 0.5);
    var nf = 1.0 / (near - far);
    out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
    out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
    out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
    out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
    return out;
  }

  function mat4LookAt(out, eye, center) {
    var zx = eye[0] - center[0];
    var zy = eye[1] - center[1];
    var zz = eye[2] - center[2];
    var len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;
    var xx = zz;
    var xy = 0;
    var xz = -zx;
    len = Math.hypot(xx, xy, xz);
    if (len < 1e-6) { xx = 1; xy = 0; xz = 0; } else { xx /= len; xz /= len; }
    var yx = zy * xz - zz * xy;
    var yy = zz * xx - zx * xz;
    var yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  function mat4Mul(out, a, b) {
    for (var c = 0; c < 4; c++) {
      var b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function fmtM(v) { return (Math.round(v * 10) / 10).toFixed(1) + "m"; }

  function cameraBasis(yaw, pitch) {
    var cp = Math.cos(pitch), sp = Math.sin(pitch);
    var sy = Math.sin(yaw), cy = Math.cos(yaw);
    var fx = sy * cp, fy = sp, fz = -cy * cp;
    var rx = cy, ry = 0, rz = sy;
    var ux = ry * fz - rz * fy;
    var uy = rz * fx - rx * fz;
    var uz = rx * fy - ry * fx;
    var ul = Math.hypot(ux, uy, uz) || 1;
    return {
      f: [fx, fy, fz],
      r: [rx, ry, rz],
      u: [ux / ul, uy / ul, uz / ul]
    };
  }

  // ------------------------------------------------------------------ shaders
  var FILL_VS = [
    "#version 300 es",
    "precision highp float;",
    "layout(location=0) in vec3 aPos;",
    "uniform mat4 uVP;",
    "out vec3 vWorld;",
    "void main(){",
    "  vWorld = aPos;",
    "  gl_Position = uVP * vec4(aPos, 1.0);",
    "}"
  ].join("\n");

  var FILL_FS = [
    "#version 300 es",
    "precision highp float;",
    "in vec3 vWorld;",
    "uniform vec3 uColor;",
    "uniform vec2 uYRange;",
    "uniform float uElevOn;",
    "uniform float uWireOn;",
    "uniform float uFar;",
    "uniform float uSelected;",
    "uniform float uHovered;",
    "out vec4 fragColor;",
    "vec3 elevRamp(float t){",
    "  vec3 c0 = vec3(0.58, 0.67, 0.72);",
    "  vec3 c1 = vec3(0.76, 0.80, 0.72);",
    "  vec3 c2 = vec3(0.87, 0.79, 0.64);",
    "  vec3 c3 = vec3(0.83, 0.62, 0.54);",
    "  if (t < 0.333) return mix(c0, c1, t * 3.0);",
    "  if (t < 0.666) return mix(c1, c2, (t - 0.333) * 3.0);",
    "  return mix(c2, c3, (t - 0.666) * 3.0);",
    "}",
    "void main(){",
    "  vec3 dx = dFdx(vWorld);",
    "  vec3 dy = dFdy(vWorld);",
    "  vec3 n = cross(dx, dy);",
    "  float nl = length(n);",
    "  n = nl > 1e-8 ? (n / nl) : vec3(0.0, 1.0, 0.0);",
    "  if (!gl_FrontFacing) n = -n;",
    "  float shade = clamp(0.77 + 0.23 * n.y + 0.11 * n.x - 0.05 * n.z, 0.52, 1.03);",
    "  vec3 base = uColor;",
    "  if (uElevOn > 0.5 && uFar < 0.5) {",
    "    float span = max(uYRange.y - uYRange.x, 1.0);",
    "    float t = clamp((vWorld.y - uYRange.x) / span, 0.0, 1.0);",
    "    base = mix(base, elevRamp(t), 0.62);",
    "  }",
    "  if (uFar > 0.5) {",
    "    base = mix(base, vec3(0.78, 0.79, 0.81), 0.45);",
    "    shade = mix(shade, 0.88, 0.35);",
    "  }",
    "  if (uWireOn > 0.5) {",
    "    base = mix(base, vec3(0.95, 0.94, 0.91), 0.72);",
    "    shade = mix(shade, 0.96, 0.55);",
    "  }",
    "  vec3 col = base * shade;",
    "  if (uHovered > 0.5) col = mix(col, vec3(1.0, 0.99, 0.95), 0.16);",
    "  if (uSelected > 0.5) col = mix(col, vec3(0.18, 0.44, 0.69), 0.34);",
    "  fragColor = vec4(col, 1.0);",
    "}"
  ].join("\n");

  var LINE_VS = [
    "#version 300 es",
    "precision highp float;",
    "layout(location=0) in vec3 aPos;",
    "uniform mat4 uVP;",
    "void main(){ gl_Position = uVP * vec4(aPos, 1.0); }"
  ].join("\n");

  var LINE_FS = [
    "#version 300 es",
    "precision highp float;",
    "uniform vec4 uColor;",
    "out vec4 fragColor;",
    "void main(){ fragColor = uColor; }"
  ].join("\n");

  function compileShader(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var msg = gl.getShaderInfoLog(sh) || "shader compile error";
      gl.deleteShader(sh);
      throw new Error(msg);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    var p = gl.createProgram();
    var vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      var msg = gl.getProgramInfoLog(p) || "program link error";
      gl.deleteProgram(p);
      throw new Error(msg);
    }
    return p;
  }

  // ------------------------------------------------------------------ geometry & raycast
  function buildFeatureEdges(verts, indices) {
    var edgeMap = Object.create(null);
    var triCount = (indices.length / 3) | 0;
    function vKey(idx) {
      var o = idx * 3;
      return Math.round(verts[o] * 500) + "," + Math.round(verts[o + 1] * 500) + "," + Math.round(verts[o + 2] * 500);
    }
    for (var t = 0; t < triCount; t++) {
      var i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
      var a0 = i0 * 3, a1 = i1 * 3, a2 = i2 * 3;
      var e1x = verts[a1] - verts[a0], e1y = verts[a1 + 1] - verts[a0 + 1], e1z = verts[a1 + 2] - verts[a0 + 2];
      var e2x = verts[a2] - verts[a0], e2y = verts[a2 + 1] - verts[a0 + 1], e2z = verts[a2 + 2] - verts[a0 + 2];
      var nx = e1y * e2z - e1z * e2y;
      var ny = e1z * e2x - e1x * e2z;
      var nz = e1x * e2y - e1y * e2x;
      var nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-8) continue;
      nx /= nl; ny /= nl; nz /= nl;

      var pairs = [[i0, i1], [i1, i2], [i2, i0]];
      for (var p = 0; p < 3; p++) {
        var ia = pairs[p][0], ib = pairs[p][1];
        var ka = vKey(ia), kb = vKey(ib);
        if (ka === kb) continue;
        var ek = ka < kb ? (ka + "|" + kb) : (kb + "|" + ka);
        var rec = edgeMap[ek];
        if (!rec) {
          edgeMap[ek] = { a: ia, b: ib, nx: nx, ny: ny, nz: nz, count: 1, sharp: false };
        } else {
          rec.count++;
          var dot = rec.nx * nx + rec.ny * ny + rec.nz * nz;
          if (dot < 0.965) rec.sharp = true;
        }
      }
    }
    var out = [];
    for (var k in edgeMap) {
      var e = edgeMap[k];
      if (e.count === 1 || e.sharp) {
        var oa = e.a * 3, ob = e.b * 3;
        out.push(verts[oa], verts[oa + 1], verts[oa + 2], verts[ob], verts[ob + 1], verts[ob + 2]);
      }
    }
    return new Float32Array(out);
  }

  function computeBounds(verts) {
    var minX = Infinity, minY = Infinity, minZ = Infinity;
    var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (var i = 0; i < verts.length; i += 3) {
      var x = verts[i], y = verts[i + 1], z = verts[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    return { minX: minX, minY: minY, minZ: minZ, maxX: maxX, maxY: maxY, maxZ: maxZ };
  }

  function rayAABB(ox, oy, oz, dx, dy, dz, b, maxT) {
    var tmin = 0.0005, tmax = maxT;
    var inv, t1, t2, tmp;
    if (Math.abs(dx) < 1e-9) { if (ox < b.minX || ox > b.maxX) return false; }
    else {
      inv = 1 / dx; t1 = (b.minX - ox) * inv; t2 = (b.maxX - ox) * inv;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
    if (Math.abs(dy) < 1e-9) { if (oy < b.minY || oy > b.maxY) return false; }
    else {
      inv = 1 / dy; t1 = (b.minY - oy) * inv; t2 = (b.maxY - oy) * inv;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
    if (Math.abs(dz) < 1e-9) { if (oz < b.minZ || oz > b.maxZ) return false; }
    else {
      inv = 1 / dz; t1 = (b.minZ - oz) * inv; t2 = (b.maxZ - oz) * inv;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }
    return true;
  }

  function raycastList(items, o, d, opts) {
    var ox = o[0], oy = o[1], oz = o[2];
    var dx = d[0], dy = d[1], dz = d[2];
    var bestT = Infinity;
    var best = null;
    var onlyWalk = !!(opts && opts.onlyWalkable);
    var filterFar = opts && opts.farOnly !== undefined ? opts.farOnly : null;
    var includeFar = opts && opts.includeFar !== undefined ? opts.includeFar : true;

    for (var m = 0; m < items.length; m++) {
      var it = items[m];
      if (!includeFar && it.far) continue;
      if (filterFar === true && !it.far) continue;
      if (filterFar === false && it.far) continue;
      if (onlyWalk && (it.far || !WALKABLE_KINDS[it.kind])) continue;
      if (!it.icount || !rayAABB(ox, oy, oz, dx, dy, dz, it.bounds, bestT)) continue;

      var v = it.verts, idx = it.indices;
      for (var t = 0; t < idx.length; t += 3) {
        var i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
        var v0x = v[i0], v0y = v[i0 + 1], v0z = v[i0 + 2];
        var e1x = v[i1] - v0x, e1y = v[i1 + 1] - v0y, e1z = v[i1 + 2] - v0z;
        var e2x = v[i2] - v0x, e2y = v[i2 + 1] - v0y, e2z = v[i2 + 2] - v0z;

        var px = dy * e2z - dz * e2y;
        var py = dz * e2x - dx * e2z;
        var pz = dx * e2y - dy * e2x;
        var det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-8) continue;
        var invDet = 1.0 / det;

        var tx = ox - v0x, ty = oy - v0y, tz = oz - v0z;
        var u = (tx * px + ty * py + tz * pz) * invDet;
        if (u < 0 || u > 1) continue;

        var qx = ty * e1z - tz * e1y;
        var qy = tz * e1x - tx * e1z;
        var qz = tx * e1y - ty * e1x;
        var vv = (dx * qx + dy * qy + dz * qz) * invDet;
        if (vv < 0 || u + vv > 1) continue;

        var hitT = (e2x * qx + e2y * qy + e2z * qz) * invDet;
        if (hitT <= 0.001 || hitT >= bestT) continue;

        var nx = e1y * e2z - e1z * e2y;
        var ny = e1z * e2x - e1x * e2z;
        var nz = e1x * e2y - e1y * e2x;
        var nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        if (onlyWalk && ny <= 0.35) continue;

        bestT = hitT;
        best = {
          t: hitT,
          x: ox + dx * hitT,
          y: oy + dy * hitT,
          z: oz + dz * hitT,
          nx: nx, ny: ny, nz: nz,
          item: it
        };
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ main factory
  window.createViewport = function (host, actions) {
    injectStyle();
    actions = actions || {};

    host.innerHTML = "";
    var root = document.createElement("div");
    root.className = "lvp-root";

    var bar = document.createElement("div");
    bar.className = "lvp-bar";
    function mkBtn(label, title, cls) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "lvp-btn" + (cls ? " " + cls : "");
      b.textContent = label;
      if (title) b.title = title;
      bar.appendChild(b);
      return b;
    }
    function mkSep() {
      var s = document.createElement("span");
      s.className = "lvp-sep";
      bar.appendChild(s);
    }

    var btnReset = mkBtn("归位", "重置鸟瞰镜头框选近景");
    var btnPickWalk = mkBtn("选点实走", "点击可通行地板/坡道/桥面进入 1.8m 实走");
    var btnWalk = mkBtn("1.8m实走", "从默认出生点进入 1.8m 人眼漫游", "acc");
    mkSep();
    var btnMeasure = mkBtn("两点测距", "依次点两点测直线、水平与高差");
    var btnWire = mkBtn("线框", "切换清晰结构线框（隐藏多余三角对角线）");
    var btnElev = mkBtn("高度色", "按高度阶梯着色");
    var sp = document.createElement("span");
    sp.className = "lvp-sp";
    bar.appendChild(sp);
    var btnFull = mkBtn("全屏", "全屏查看 3D 灰盒");

    var stage = document.createElement("div");
    stage.className = "lvp-stage";
    var canvas = document.createElement("canvas");
    canvas.className = "lvp-cv";
    var hud = document.createElement("div");
    hud.className = "lvp-hud";
    var cross = document.createElement("div");
    cross.className = "lvp-cross";
    var toastEl = document.createElement("div");
    toastEl.className = "lvp-toast";
    stage.appendChild(canvas);
    stage.appendChild(hud);
    stage.appendChild(cross);
    stage.appendChild(toastEl);

    var guide = document.createElement("div");
    guide.className = "lvp-guide";

    root.appendChild(bar);
    root.appendChild(stage);
    root.appendChild(guide);
    host.appendChild(root);

    var toastTimer = 0;
    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2000);
    }

    var gl = null;
    try {
      gl = canvas.getContext("webgl2", { antialias: true, alpha: false, depth: true, preserveDrawingBuffer: true });
    } catch (e) { gl = null; }

    if (!gl) {
      var err = document.createElement("div");
      err.className = "lvp-err";
      err.innerHTML = "<strong>当前浏览器不支持 WebGL2 灰盒视窗</strong><div>请开启浏览器硬件加速或改用新版 Chrome / Edge / Firefox，2D 编辑与保存不受影响。</div>";
      stage.appendChild(err);
      return {
        setScene: function () {},
        focus: function () {},
        stop: function () {},
        getCamera: function () { return null; },
        jump: function () {},
        snapshot: function () { return ""; }
      };
    }

    // Programs & uniform locations
    var fillProg = createProgram(gl, FILL_VS, FILL_FS);
    var fillU = {
      vp: gl.getUniformLocation(fillProg, "uVP"),
      color: gl.getUniformLocation(fillProg, "uColor"),
      yRange: gl.getUniformLocation(fillProg, "uYRange"),
      elevOn: gl.getUniformLocation(fillProg, "uElevOn"),
      wireOn: gl.getUniformLocation(fillProg, "uWireOn"),
      far: gl.getUniformLocation(fillProg, "uFar"),
      selected: gl.getUniformLocation(fillProg, "uSelected"),
      hovered: gl.getUniformLocation(fillProg, "uHovered")
    };
    var lineProg = createProgram(gl, LINE_VS, LINE_FS);
    var lineU = {
      vp: gl.getUniformLocation(lineProg, "uVP"),
      color: gl.getUniformLocation(lineProg, "uColor")
    };

    // Dynamic overlay line buffer (measure, hover walk marker, reference grid)
    var dynVao = gl.createVertexArray();
    var dynBuf = gl.createBuffer();
    gl.bindVertexArray(dynVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // State
    var sceneData = null;
    var gpuMeshes = [];
    var nearBounds = null;
    var allBounds = null;
    var nearSpan = 40;
    var farRadius = 500;
    var hasFramed = false;

    var wireMode = false;
    var elevMode = false;
    var mode = "orbit"; // "orbit" | "pick-walk" | "walk" | "measure"
    var selectedRef = null; // { floor, ch, mesh }
    var hoveredMesh = null;

    // Orbit camera (yaw=0 looks -Z, positive turns +X; pitch<0 looks down)
    var fovDeg = DEFAULT_FOV_DEG;
    var fovRad = DEFAULT_FOV_DEG * Math.PI / 180;
    var orbit = { tx: 0, ty: 0, tz: 0, dist: 32, yaw: 0.55, pitch: -0.62 };
    var anim = null;

    // Walk state
    var walker = null;
    var walkCam = { yaw: 0, pitch: 0 };
    var keys = Object.create(null);
    var hadPointerLock = false;
    var walkDragLook = false;
    var walkLookLast = null;
    var walkSight = null; // { t, name, far, dx, dy }
    var rafId = 0;
    var lastFrameTime = 0;
    var dirtyRender = false;

    // Measure & pick-walk preview state
    var measureA = null;
    var measureB = null;
    var measureHover = null;
    var pickWalkHover = null;

    // Pointer drag in orbit/measure/pick-walk
    var drag = null;

    // Scratch matrices
    var mProj = new Float32Array(16);
    var mView = new Float32Array(16);
    var mVP = new Float32Array(16);

    function isHostVisible() {
      if (document.hidden) return false;
      if (!host || !host.isConnected) return false;
      return stage.clientWidth > 0 && stage.clientHeight > 0;
    }

    function syncCanvasSize() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (w <= 0 || h <= 0) return false;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var pw = Math.max(1, Math.round(w * dpr));
      var ph = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      return true;
    }

    function getCurrentEyeAndAngles() {
      if (mode === "walk" && walker) {
        return {
          eye: [walker.x, walker.y + EYE_HEIGHT, walker.z],
          yaw: walkCam.yaw,
          pitch: walkCam.pitch
        };
      }
      var b = cameraBasis(orbit.yaw, orbit.pitch);
      return {
        eye: [
          orbit.tx - b.f[0] * orbit.dist,
          orbit.ty - b.f[1] * orbit.dist,
          orbit.tz - b.f[2] * orbit.dist
        ],
        yaw: orbit.yaw,
        pitch: orbit.pitch
      };
    }

    function screenRay(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      var ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      var ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
      var aspect = rect.width / rect.height;
      var tanH = Math.tan(fovRad * 0.5);
      var cam = getCurrentEyeAndAngles();
      var basis = cameraBasis(cam.yaw, cam.pitch);
      var sx = ndcX * aspect * tanH;
      var sy = ndcY * tanH;
      var dx = basis.f[0] + basis.r[0] * sx + basis.u[0] * sy;
      var dy = basis.f[1] + basis.r[1] * sx + basis.u[1] * sy;
      var dz = basis.f[2] + basis.r[2] * sx + basis.u[2] * sy;
      var dl = Math.hypot(dx, dy, dz) || 1;
      return { o: cam.eye, d: [dx / dl, dy / dl, dz / dl] };
    }

    function formatItemName(it) {
      if (!it) return "";
      var nm = it.name || KIND_LABEL[it.kind] || it.kind || "对象";
      var tags = [];
      if (it.floor) tags.push(it.floor);
      if (it.far) tags.push("远景");
      else if (it.kind && KIND_LABEL[it.kind] && nm.indexOf(KIND_LABEL[it.kind]) === -1) tags.push(KIND_LABEL[it.kind]);
      return tags.length ? (nm + "（" + tags.join(" · ") + "）") : nm;
    }

    function updateToolbarAndGuide() {
      btnPickWalk.classList.toggle("on", mode === "pick-walk");
      btnMeasure.classList.toggle("on", mode === "measure");
      btnWire.classList.toggle("on", wireMode);
      btnElev.classList.toggle("on", elevMode);
      btnWalk.textContent = mode === "walk" ? "退出实走" : "1.8m实走";
      root.classList.toggle("lvp-walk", mode === "walk");
      stage.style.cursor = mode === "walk" ? "crosshair" : ((mode === "pick-walk" || mode === "measure") ? "crosshair" : "grab");

      if (mode === "walk") {
        guide.textContent = "WASD 移动 4.5 m/s · 点击画面后鼠标转向 · P 截图 · Esc 退出";
      } else if (mode === "pick-walk") {
        guide.textContent = "选点实走：点击地板、坡道、楼梯或桥面落地（墙/障碍/水/远景不可）· ESC 取消";
      } else if (mode === "measure") {
        guide.textContent = "两点测距：依次点 A、B 两点测直线/水平/高差 · 再次点击重测 · ESC 退出";
      } else {
        guide.textContent = "左键旋转 · 右键/Shift拖动平移 · 滚轮缩放 · 单击拾取地块 · 点「1.8m实走」体验人眼视角";
      }
      updateHud();
    }

    function updateHud() {
      var lines = [];
      if (mode === "walk" && walker) {
        var eyeY = walker.y + EYE_HEIGHT;
        lines.push("眼高 1.8 m · 脚底 " + fmtM(walker.y) + " · FOV 60°");
        lines.push("X " + fmtM(walker.x) + " · Y " + fmtM(eyeY) + " · Z " + fmtM(walker.z));
        if (walkSight) {
          lines.push("视线 " + fmtM(walkSight.t) + " → " + formatItemName(walkSight.item));
        } else {
          lines.push("视线 无遮挡");
        }
      } else if (mode === "measure") {
        var end = measureB || measureHover;
        if (measureA && end) {
          var dx = end.x - measureA.x, dy = end.y - measureA.y, dz = end.z - measureA.z;
          var dist3 = Math.hypot(dx, dy, dz);
          var distH = Math.hypot(dx, dz);
          var sign = dy >= 0 ? "+" : "";
          lines.push("直线 " + fmtM(dist3) + " · 水平 " + fmtM(distH) + " · 高差 " + sign + fmtM(dy));
          lines.push("A: " + formatItemName(measureA.item) + "  →  B: " + formatItemName(end.item));
        } else if (measureA) {
          lines.push("起点 A 已定（" + formatItemName(measureA.item) + "），请点击终点 B");
        } else {
          lines.push("两点测距：请点击起点 A");
        }
      } else if (mode === "pick-walk") {
        if (pickWalkHover) {
          lines.push("可落脚：" + formatItemName(pickWalkHover.item) + " · 高程 " + fmtM(pickWalkHover.y));
        } else {
          lines.push("请将鼠标移到可通行的地板 / 坡道 / 楼梯 / 桥面上点击");
        }
      } else {
        if (selectedRef && selectedRef.mesh) {
          lines.push("已选：" + formatItemName(selectedRef.mesh));
        } else if (selectedRef && selectedRef.ch) {
          lines.push("已选：" + (selectedRef.floor ? selectedRef.floor + " · " : "") + selectedRef.ch);
        }
        if (hoveredMesh && (!selectedRef || hoveredMesh !== selectedRef.mesh)) {
          lines.push("悬停：" + formatItemName(hoveredMesh));
        }
      }
      hud.textContent = lines.join("\n");
    }

    function frameBounds(b, instant) {
      if (!b || !isFinite(b.minX)) {
        orbit.tx = 0; orbit.ty = 0; orbit.tz = 0; orbit.dist = 30; orbit.yaw = 0.55; orbit.pitch = -0.62;
        anim = null; requestRender(); return;
      }
      var cx = (b.minX + b.maxX) * 0.5;
      var cy = (b.minY + b.maxY) * 0.5;
      var cz = (b.minZ + b.maxZ) * 0.5;
      var sx = b.maxX - b.minX, sy = b.maxY - b.minY, sz = b.maxZ - b.minZ;
      var radius = Math.max(Math.hypot(sx, sy, sz) * 0.5, 2.5);
      var aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
      var fit = Math.max(1, Math.min(2.3, 0.8 / Math.max(.1,aspect)));
      var targetDist = clamp(radius / Math.sin(fovRad * 0.5) * 0.98 * fit, 4, Math.max(400, radius * 8));
      if (instant) {
        orbit.tx = cx; orbit.ty = cy; orbit.tz = cz;
        orbit.dist = targetDist;
        anim = null;
        requestRender();
      } else {
        anim = {
          t0: performance.now(),
          dur: 260,
          from: { tx: orbit.tx, ty: orbit.ty, tz: orbit.tz, dist: orbit.dist },
          to: { tx: cx, ty: cy, tz: cz, dist: targetDist }
        };
        ensureLoop();
      }
    }

    function disposeMeshes() {
      for (var i = 0; i < gpuMeshes.length; i++) {
        var m = gpuMeshes[i];
        if (m.vao) gl.deleteVertexArray(m.vao);
        if (m.vbo) gl.deleteBuffer(m.vbo);
        if (m.ibo) gl.deleteBuffer(m.ibo);
        if (m.eVao) gl.deleteVertexArray(m.eVao);
        if (m.eVbo) gl.deleteBuffer(m.eVbo);
      }
      gpuMeshes = [];
    }

    function mergeBounds(a, b) {
      if (!a) return { minX: b.minX, minY: b.minY, minZ: b.minZ, maxX: b.maxX, maxY: b.maxY, maxZ: b.maxZ };
      return {
        minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), minZ: Math.min(a.minZ, b.minZ),
        maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY), maxZ: Math.max(a.maxZ, b.maxZ)
      };
    }

    function setScene(data) {
      sceneData = data || { meshes: [] };
      disposeMeshes();
      nearBounds = null;
      allBounds = null;
      hoveredMesh = null;
      measureA = null; measureB = null; measureHover = null; pickWalkHover = null;

      var list = Array.isArray(sceneData.meshes) ? sceneData.meshes : [];
      for (var i = 0; i < list.length; i++) {
        var src = list[i];
        if (!src || !src.v || !src.i || !src.v.length || !src.i.length) continue;
        var verts = src.v instanceof Float32Array ? src.v : new Float32Array(src.v);
        var indices = src.i instanceof Uint32Array ? src.i : new Uint32Array(src.i);
        var bounds = computeBounds(verts);
        var edges = buildFeatureEdges(verts, indices);

        var vao = gl.createVertexArray();
        var vbo = gl.createBuffer();
        var ibo = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);

        var eVao = null, eVbo = null;
        if (edges.length > 0) {
          eVao = gl.createVertexArray();
          eVbo = gl.createBuffer();
          gl.bindVertexArray(eVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, eVbo);
          gl.bufferData(gl.ARRAY_BUFFER, edges, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
          gl.bindVertexArray(null);
        }

        var kind = src.kind || "box";
        var item = {
          name: src.name || "",
          kind: kind,
          floor: src.floor !== undefined && src.floor !== null ? String(src.floor) : "",
          ch: src.ch !== undefined && src.ch !== null ? String(src.ch) : "",
          far: !!src.far,
          color: KIND_RGB[kind] || KIND_RGB.box,
          verts: verts,
          indices: indices,
          icount: indices.length,
          ecount: edges.length / 3,
          bounds: bounds,
          vao: vao, vbo: vbo, ibo: ibo,
          eVao: eVao, eVbo: eVbo
        };
        gpuMeshes.push(item);
        allBounds = mergeBounds(allBounds, bounds);
        if (!item.far) nearBounds = mergeBounds(nearBounds, bounds);
      }

      var nb = nearBounds || allBounds;
      if (nb) {
        nearSpan = Math.max(Math.hypot(nb.maxX - nb.minX, nb.maxY - nb.minY, nb.maxZ - nb.minZ), 12);
      } else {
        nearSpan = 40;
      }
      if (allBounds) {
        farRadius = Math.max(
          Math.hypot(allBounds.maxX - allBounds.minX, allBounds.maxY - allBounds.minY, allBounds.maxZ - allBounds.minZ),
          Math.hypot(allBounds.minX, allBounds.minY, allBounds.minZ),
          Math.hypot(allBounds.maxX, allBounds.maxY, allBounds.maxZ),
          200
        );
      } else {
        farRadius = 500;
      }

      // Preserve selection reference across model edits
      if (selectedRef && selectedRef.ch) {
        selectedRef.mesh = null;
        for (var j = 0; j < gpuMeshes.length; j++) {
          if (gpuMeshes[j].floor === selectedRef.floor && gpuMeshes[j].ch === selectedRef.ch) {
            selectedRef.mesh = gpuMeshes[j];
            break;
          }
        }
      } else {
        selectedRef = null;
      }

      // Re-bind walker cleanly if scene updated during walk
      if (mode === "walk" && walker) {
        if (typeof window.createWalker === "function") {
          var nw = window.createWalker(sceneData, walker.x, walker.y, walker.z);
          if (!nw && sceneData.spawn && sceneData.spawn.length >= 3) {
            nw = window.createWalker(sceneData, sceneData.spawn[0], sceneData.spawn[1], sceneData.spawn[2]);
          }
          if (nw) walker = nw;
          else exitWalk("场景更新后当前站立点失效，已返回鸟瞰");
        } else {
          exitWalk();
        }
      }

      // Frame near-scene only on first valid scene load; keep camera on subsequent edits
      if (!hasFramed && nb) {
        orbit.yaw = 0.55;
        orbit.pitch = -0.62;
        frameBounds(nb, true);
        hasFramed = true;
      } else {
        requestRender();
      }
      updateHud();
    }

    function isMeshSelected(it) {
      if (!selectedRef) return false;
      if (selectedRef.ch) {
        return it.ch === selectedRef.ch && (!selectedRef.floor || it.floor === selectedRef.floor);
      }
      return selectedRef.mesh === it;
    }

    function focus(floor, ch) {
      var fl = floor !== undefined && floor !== null ? String(floor) : "";
      var c = ch !== undefined && ch !== null ? String(ch) : "";
      if (!c) {
        selectedRef = null;
        requestRender();
        updateHud();
        return;
      }
      if (mode === "walk") exitWalk();
      var box = null, first = null;
      for (var i = 0; i < gpuMeshes.length; i++) {
        var it = gpuMeshes[i];
        if (it.ch === c && (!fl || it.floor === fl)) {
          if (!first) first = it;
          box = mergeBounds(box, it.bounds);
        }
      }
      selectedRef = { floor: fl, ch: c, mesh: first };
      if (box) frameBounds(box, false);
      else requestRender();
      updateHud();
    }

    // ------------------------------------------------------------------ walk control
    function enterWalkAt(x, y, z, yaw) {
      if (!sceneData) { toast("场景未加载"); return false; }
      if (typeof window.createWalker !== "function") {
        toast("未找到 window.createWalker，无法进入实走");
        return false;
      }
      var w = window.createWalker(sceneData, x, y, z);
      if (!w) return false;
      walker = w;
      fovDeg = DEFAULT_FOV_DEG;
      fovRad = fovDeg * Math.PI / 180;
      walkCam.yaw = isFinite(yaw) ? yaw : orbit.yaw;
      walkCam.pitch = 0;
      keys = Object.create(null);
      hadPointerLock = false;
      walkDragLook = false;
      walkLookLast = null;
      anim = null;
      measureA = null; measureB = null; measureHover = null; pickWalkHover = null;
      mode = "walk";
      updateWalkSight();
      updateToolbarAndGuide();
      // Keep the toolbar usable until the user explicitly clicks to capture the mouse.
      canvas.tabIndex = 0;
      canvas.focus({preventScroll:true});
      ensureLoop();
      return true;
    }

    function enterDefaultWalk() {
      if (mode === "walk") { exitWalk(); return; }
      if (!sceneData) { toast("场景未加载"); return; }
      if (sceneData.spawn && sceneData.spawn.length >= 3) {
        var s = sceneData.spawn;
        if (enterWalkAt(s[0], s[1], s[2], s.length >= 4 ? s[3] : 0)) return;
      }
      // Fallback: try centers of walkable near meshes
      for (var i = 0; i < gpuMeshes.length; i++) {
        var it = gpuMeshes[i];
        if (it.far || !WALKABLE_KINDS[it.kind]) continue;
        var b = it.bounds;
        var cx = (b.minX + b.maxX) * 0.5;
        var cz = (b.minZ + b.maxZ) * 0.5;
        var hit = raycastList([it], [cx, b.maxY + 2, cz], [0, -1, 0], { onlyWalkable: true });
        if (hit && enterWalkAt(hit.x, hit.y, hit.z, 0)) return;
      }
      toast("未找到有效落脚点，请用「选点实走」点选地板");
    }

    function exitWalk(msg) {
      if (mode !== "walk") return;
      // Sync orbit target lightly ahead of player so transition back is smooth
      if (walker) {
        var b = cameraBasis(walkCam.yaw, 0);
        orbit.tx = walker.x + b.f[0] * 4;
        orbit.ty = walker.y + 1.0;
        orbit.tz = walker.z + b.f[2] * 4;
        orbit.yaw = walkCam.yaw;
        orbit.pitch = -0.55;
        orbit.dist = Math.max(12, Math.min(orbit.dist, Math.max(24, nearSpan * 0.5)));
      }
      mode = "orbit";
      walker = null;
      walkSight = null;
      keys = Object.create(null);
      hadPointerLock = false;
      walkDragLook = false;
      walkLookLast = null;
      if (document.pointerLockElement === canvas && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
      updateToolbarAndGuide();
      if (msg) toast(msg);
      requestRender();
    }

    function updateWalkSight() {
      if (mode !== "walk" || !walker) { walkSight = null; return; }
      var eye = [walker.x, walker.y + EYE_HEIGHT, walker.z];
      var basis = cameraBasis(walkCam.yaw, walkCam.pitch);
      var hitNear = raycastList(gpuMeshes, eye, basis.f, { farOnly: false });
      walkSight = hitNear || raycastList(gpuMeshes, eye, basis.f, { farOnly: true });
    }
    function raycastWalkable(ray) {
      var hit = raycastList(gpuMeshes, ray.o, ray.d, { farOnly: false });
      if (!hit || !WALKABLE_KINDS[hit.item.kind] || hit.ny <= 0.35) return null;
      return hit;
    }

    function stop() {
      if (mode === "walk") exitWalk();
      else if (mode !== "orbit") { mode = "orbit"; updateToolbarAndGuide(); }
      keys = Object.create(null);
      drag = null;
      anim = null;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      dirtyRender = false;
    }

    function getCamera() {
      var cam = getCurrentEyeAndAngles();
      return {
        x: cam.eye[0],
        y: cam.eye[1],
        z: cam.eye[2],
        yaw: cam.yaw * 180 / Math.PI,
        pitch: cam.pitch * 180 / Math.PI,
        fov: fovDeg
      };
    }

    function jump(cam) {
      if (!cam || typeof cam !== "object") return;
      if (mode === "walk") exitWalk();
      else if (mode !== "orbit") {
        mode = "orbit";
        measureA = null; measureB = null; measureHover = null; pickWalkHover = null;
        updateToolbarAndGuide();
      }
      anim = null;
      var cur = getCurrentEyeAndAngles();
      var ex = isFinite(cam.x) ? Number(cam.x) : cur.eye[0];
      var ey = isFinite(cam.y) ? Number(cam.y) : cur.eye[1];
      var ez = isFinite(cam.z) ? Number(cam.z) : cur.eye[2];
      var yawRad = isFinite(cam.yaw) ? (Number(cam.yaw) * Math.PI / 180) : cur.yaw;
      var pitchRad = isFinite(cam.pitch) ? clamp(Number(cam.pitch) * Math.PI / 180, -Math.PI/2 + 1e-6, Math.PI/2 - 1e-6) : cur.pitch;
      if (isFinite(cam.fov)) {
        fovDeg = clamp(Number(cam.fov), 10, 130);
        fovRad = fovDeg * Math.PI / 180;
      }
      var basis = cameraBasis(yawRad, pitchRad);
      var hit = raycastList(gpuMeshes, [ex, ey, ez], basis.f, { farOnly: false });
      var d = (hit && hit.t >= 2 && hit.t <= Math.max(80, nearSpan * 1.5))
        ? hit.t
        : clamp(nearSpan * 0.35, 6, 40);
      orbit.yaw = yawRad;
      orbit.pitch = pitchRad;
      orbit.dist = d;
      orbit.tx = ex + basis.f[0] * d;
      orbit.ty = ey + basis.f[1] * d;
      orbit.tz = ez + basis.f[2] * d;
      hasFramed = true;
      updateHud();
      if (isHostVisible()) {
        dirtyRender = false;
        renderFrame();
      } else {
        requestRender();
      }
    }

    function snapshot() {
      if (isHostVisible()) {
        dirtyRender = false;
        renderFrame();
      }
      return canvas.toDataURL("image/png");
    }

    // ------------------------------------------------------------------ rendering
    function buildOverlayLines() {
      var pts = [];
      var accentPts = [];
      // Pick-walk ring marker on hovered floor
      if (mode === "pick-walk" && pickWalkHover) {
        var p = pickWalkHover;
        var r = Math.max(0.35, Math.min(1.0, (Number(sceneData && sceneData.cell) || 2) * 0.28));
        var segs = 20;
        var yy = p.y + 0.04;
        for (var i = 0; i < segs; i++) {
          var a0 = (i / segs) * Math.PI * 2;
          var a1 = ((i + 1) / segs) * Math.PI * 2;
          accentPts.push(
            p.x + Math.cos(a0) * r, yy, p.z + Math.sin(a0) * r,
            p.x + Math.cos(a1) * r, yy, p.z + Math.sin(a1) * r
          );
        }
        accentPts.push(p.x, yy, p.z, p.x, yy + EYE_HEIGHT, p.z);
      }
      // Two-point measure line + right-angle elevation guide + pins
      if (mode === "measure" && measureA) {
        var end = measureB || measureHover;
        var pin = Math.max(0.25, orbit.dist * 0.015);
        function addPin(q) {
          accentPts.push(q.x - pin, q.y, q.z, q.x + pin, q.y, q.z);
          accentPts.push(q.x, q.y - pin, q.z, q.x, q.y + pin, q.z);
          accentPts.push(q.x, q.y, q.z - pin, q.x, q.y, q.z + pin);
        }
        addPin(measureA);
        if (end) {
          addPin(end);
          accentPts.push(measureA.x, measureA.y, measureA.z, end.x, end.y, end.z);
          pts.push(measureA.x, measureA.y, measureA.z, end.x, measureA.y, end.z);
          pts.push(end.x, measureA.y, end.z, end.x, end.y, end.z);
        }
      }
      return { sub: pts, acc: accentPts };
    }

    function drawDynamicLines(arr, vp, rgba, depthTest) {
      if (!arr.length) return;
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(lineU.vp, false, vp);
      gl.uniform4f(lineU.color, rgba[0], rgba[1], rgba[2], rgba[3]);
      if (!depthTest) gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(dynVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, arr.length / 3);
      gl.bindVertexArray(null);
      if (!depthTest) gl.enable(gl.DEPTH_TEST);
    }

    function drawMeshPass(isFar, vp) {
      var yMin = nearBounds ? nearBounds.minY : (allBounds ? allBounds.minY : 0);
      var yMax = nearBounds ? nearBounds.maxY : (allBounds ? allBounds.maxY : 10);

      // Fill pass
      gl.useProgram(fillProg);
      gl.uniformMatrix4fv(fillU.vp, false, vp);
      gl.uniform2f(fillU.yRange, yMin, yMax);
      gl.uniform1f(fillU.elevOn, elevMode ? 1.0 : 0.0);
      gl.uniform1f(fillU.wireOn, wireMode ? 1.0 : 0.0);
      gl.uniform1f(fillU.far, isFar ? 1.0 : 0.0);

      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);
      for (var i = 0; i < gpuMeshes.length; i++) {
        var it = gpuMeshes[i];
        if (it.far !== isFar) continue;
        var sel = isMeshSelected(it);
        var hov = !isFar && hoveredMesh === it && mode !== "walk";
        gl.uniform3f(fillU.color, it.color[0], it.color[1], it.color[2]);
        gl.uniform1f(fillU.selected, sel ? 1.0 : 0.0);
        gl.uniform1f(fillU.hovered, hov ? 1.0 : 0.0);
        gl.bindVertexArray(it.vao);
        gl.drawElements(gl.TRIANGLES, it.icount, gl.UNSIGNED_INT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // Crisp feature-edge pass (no redundant coplanar diagonals)
      gl.useProgram(lineProg);
      gl.uniformMatrix4fv(lineU.vp, false, vp);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      var edgeAlpha = isFar ? (wireMode ? 0.42 : 0.14) : (wireMode ? 0.84 : 0.22);
      for (var j = 0; j < gpuMeshes.length; j++) {
        var jm = gpuMeshes[j];
        if (jm.far !== isFar || !jm.eVao || !jm.ecount) continue;
        var jsel = isMeshSelected(jm);
        if (jsel) gl.uniform4f(lineU.color, 0.15, 0.41, 0.68, 0.95);
        else gl.uniform4f(lineU.color, 0.18, 0.17, 0.15, edgeAlpha);
        gl.bindVertexArray(jm.eVao);
        gl.drawArrays(gl.LINES, 0, jm.ecount);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }

    function renderFrame() {
      if (!isHostVisible() || !syncCanvasSize()) return;
      var w = canvas.width, h = canvas.height;
      var aspect = w / h;
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.925, 0.918, 0.894, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      var cam = getCurrentEyeAndAngles();
      var basis = cameraBasis(cam.yaw, cam.pitch);
      var center = [cam.eye[0] + basis.f[0], cam.eye[1] + basis.f[1], cam.eye[2] + basis.f[2]];
      mat4LookAt(mView, cam.eye, center);

      var eyeToNear = nearBounds
        ? Math.hypot(
            cam.eye[0] - (nearBounds.minX + nearBounds.maxX) * 0.5,
            cam.eye[1] - (nearBounds.minY + nearBounds.maxY) * 0.5,
            cam.eye[2] - (nearBounds.minZ + nearBounds.maxZ) * 0.5
          )
        : 0;

      // Pass 1: Far backdrop / megastructure anchors (dedicated depth range)
      var hasFar = false;
      for (var i = 0; i < gpuMeshes.length; i++) { if (gpuMeshes[i].far) { hasFar = true; break; } }
      if (hasFar) {
        var fNear = Math.max(1.5, nearSpan * 0.04);
        var fFar = Math.max(2500, farRadius * 3.5 + eyeToNear);
        mat4Perspective(mProj, fovRad, aspect, fNear, fFar);
        mat4Mul(mVP, mProj, mView);
        drawMeshPass(true, mVP);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }

      // Pass 2: Near playable scene (tight depth range for zero z-fighting)
      var nNear = mode === "walk" ? 0.08 : clamp(orbit.dist * 0.004, 0.1, 2.0);
      var nFar = Math.max(240, nearSpan * 6 + orbit.dist * 3, eyeToNear + nearSpan * 2);
      mat4Perspective(mProj, fovRad, aspect, nNear, nFar);
      mat4Mul(mVP, mProj, mView);
      drawMeshPass(false, mVP);

      // Pass 3: Measure / pick-walk overlays (extended far plane so lines to far anchors never clip)
      var ov = buildOverlayLines();
      if (ov.sub.length || ov.acc.length) {
        var ovFar = Math.max(nFar, farRadius * 3.5);
        mat4Perspective(mProj, fovRad, aspect, nNear, ovFar);
        mat4Mul(mVP, mProj, mView);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        drawDynamicLines(ov.sub, mVP, [0.18, 0.44, 0.69, 0.72], false);
        drawDynamicLines(ov.acc, mVP, [0.85, 0.35, 0.19, 0.96], false);
        gl.disable(gl.BLEND);
      }
    }

    function requestRender() {
      dirtyRender = true;
      ensureLoop();
    }

    function ensureLoop() {
      if (rafId || !isHostVisible()) return;
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }

    function tick(now) {
      rafId = 0;
      if (!isHostVisible()) { dirtyRender = false; return; }
      var dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
      lastFrameTime = now;
      var keepGoing = false;

      if (anim) {
        var u = clamp((now - anim.t0) / anim.dur, 0, 1);
        var ease = 1 - Math.pow(1 - u, 3);
        orbit.tx = anim.from.tx + (anim.to.tx - anim.from.tx) * ease;
        orbit.ty = anim.from.ty + (anim.to.ty - anim.from.ty) * ease;
        orbit.tz = anim.from.tz + (anim.to.tz - anim.from.tz) * ease;
        orbit.dist = anim.from.dist + (anim.to.dist - anim.from.dist) * ease;
        dirtyRender = true;
        if (u >= 1) anim = null;
        else keepGoing = true;
      }

      if (mode === "walk" && walker) {
        var fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
        var str = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
        if (fwd || str) {
          var sy = Math.sin(walkCam.yaw), cy = Math.cos(walkCam.yaw);
          var mx = sy * fwd + cy * str;
          var mz = -cy * fwd + sy * str;
          var ml = Math.hypot(mx, mz) || 1;
          var step = WALK_SPEED * dt;
          walker.move((mx / ml) * step, (mz / ml) * step);
        }
        updateWalkSight();
        updateHud();
        dirtyRender = true;
        keepGoing = true;
      }

      if (dirtyRender) {
        dirtyRender = false;
        renderFrame();
      }
      if (keepGoing) rafId = requestAnimationFrame(tick);
    }

    // ------------------------------------------------------------------ toolbar events
    btnReset.onclick = function () {
      if (mode === "walk") exitWalk();
      fovDeg = DEFAULT_FOV_DEG;
      fovRad = fovDeg * Math.PI / 180;
      orbit.yaw = 0.55;
      orbit.pitch = -0.62;
      frameBounds(nearBounds || allBounds, false);
    };
    btnPickWalk.onclick = function () {
      if (mode === "walk") exitWalk();
      mode = mode === "pick-walk" ? "orbit" : "pick-walk";
      pickWalkHover = null;
      updateToolbarAndGuide();
      requestRender();
    };
    btnWalk.onclick = enterDefaultWalk;
    btnMeasure.onclick = function () {
      if (mode === "walk") exitWalk();
      if (mode === "measure") {
        mode = "orbit";
        measureA = null; measureB = null; measureHover = null;
      } else {
        mode = "measure";
        measureA = null; measureB = null; measureHover = null;
      }
      updateToolbarAndGuide();
      requestRender();
    };
    btnWire.onclick = function () {
      wireMode = !wireMode;
      updateToolbarAndGuide();
      requestRender();
    };
    btnElev.onclick = function () {
      elevMode = !elevMode;
      updateToolbarAndGuide();
      requestRender();
    };
    btnFull.onclick = function () {
      if (document.fullscreenElement === root) {
        if (document.exitFullscreen) document.exitFullscreen();
      } else if (root.requestFullscreen) {
        var p = root.requestFullscreen();
        if (p && typeof p.catch === "function") p.catch(function () { toast("当前环境不支持全屏"); });
      } else {
        toast("当前环境不支持全屏");
      }
    };
    document.addEventListener("fullscreenchange", function () {
      btnFull.classList.toggle("on", document.fullscreenElement === root);
      btnFull.textContent = document.fullscreenElement === root ? "退全屏" : "全屏";
      requestRender();
    });

    // ------------------------------------------------------------------ pointer & wheel
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    canvas.addEventListener("pointerdown", function (e) {
      if (mode === "walk") {
        if (e.button === 0) {
          if (document.pointerLockElement !== canvas) {
            try {
              var pr = canvas.requestPointerLock && canvas.requestPointerLock();
              if (pr && typeof pr.catch === "function") pr.catch(function () {});
            } catch (err) {}
            walkDragLook = true;
            walkLookLast = { x: e.clientX, y: e.clientY };
            try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
          }
        }
        return;
      }
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      e.preventDefault();
      anim = null;
      var kind = (e.button === 2 || e.button === 1 || e.shiftKey) ? "pan" : "rotate";
      drag = {
        kind: kind,
        id: e.pointerId,
        sx: e.clientX, sy: e.clientY,
        lx: e.clientX, ly: e.clientY,
        moved: false
      };
      if (mode === "orbit") stage.style.cursor = "grabbing";
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    });

    canvas.addEventListener("pointermove", function (e) {
      if (mode === "walk") {
        if (document.pointerLockElement !== canvas && walkDragLook && walkLookLast) {
          var ddx = e.clientX - walkLookLast.x, ddy = e.clientY - walkLookLast.y;
          walkLookLast.x = e.clientX; walkLookLast.y = e.clientY;
          walkCam.yaw += ddx * 0.0035;
          walkCam.pitch = clamp(walkCam.pitch - ddy * 0.0035, -1.48, 1.48);
          dirtyRender = true;
          ensureLoop();
        }
        return;
      }

      if (drag) {
        var dx = e.clientX - drag.lx, dy = e.clientY - drag.ly;
        drag.lx = e.clientX; drag.ly = e.clientY;
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
        if (drag.kind === "rotate") {
          orbit.yaw += dx * 0.0065;
          orbit.pitch = clamp(orbit.pitch - dy * 0.0065, -1.55, 1.55);
        } else {
          var rect = canvas.getBoundingClientRect();
          var panScale = (2 * orbit.dist * Math.tan(fovRad * 0.5)) / Math.max(rect.height, 1);
          var basis = cameraBasis(orbit.yaw, orbit.pitch);
          orbit.tx += (-basis.r[0] * dx + basis.u[0] * dy) * panScale;
          orbit.ty += (-basis.r[1] * dx + basis.u[1] * dy) * panScale;
          orbit.tz += (-basis.r[2] * dx + basis.u[2] * dy) * panScale;
        }
        requestRender();
        return;
      }

      // Hover feedback in orbit / pick-walk / measure
      var ray = screenRay(e.clientX, e.clientY);
      if (!ray) return;
      if (mode === "pick-walk") {
        var wh = raycastWalkable(ray);
        pickWalkHover = wh;
        hoveredMesh = wh ? wh.item : null;
        updateHud();
        requestRender();
      } else if (mode === "measure") {
        var mh = raycastList(gpuMeshes, ray.o, ray.d, { farOnly: false }) || raycastList(gpuMeshes, ray.o, ray.d, { farOnly: true });
        measureHover = mh;
        hoveredMesh = mh ? mh.item : null;
        updateHud();
        requestRender();
      } else {
        var hit = raycastList(gpuMeshes, ray.o, ray.d, { farOnly: false }) || raycastList(gpuMeshes, ray.o, ray.d, { farOnly: true });
        var nextHov = hit ? hit.item : null;
        if (nextHov !== hoveredMesh) {
          hoveredMesh = nextHov;
          updateHud();
          requestRender();
        }
      }
    });

    document.addEventListener("mousemove", function (e) {
      if (mode === "walk" && document.pointerLockElement === canvas) {
        walkCam.yaw += (e.movementX || 0) * 0.0024;
        walkCam.pitch = clamp(walkCam.pitch - (e.movementY || 0) * 0.0024, -1.48, 1.48);
        dirtyRender = true;
        ensureLoop();
      }
    });

    function endDrag(e) {
      if (mode === "walk") {
        walkDragLook = false; walkLookLast = null;
        return;
      }
      if (!drag) return;
      var d = drag;
      drag = null;
      if (mode === "orbit") stage.style.cursor = "grab";
      if (!d.moved && e.button === 0) {
        var ray = screenRay(e.clientX, e.clientY);
        if (!ray) return;
        if (mode === "pick-walk") {
          var wh = raycastWalkable(ray);
          if (!wh) { toast("此处不可落脚，请点选地板、坡道或桥面"); return; }
          if (!enterWalkAt(wh.x, wh.y, wh.z, orbit.yaw)) {
            toast("落点无效，请换一处可通行地面");
          }
          return;
        }
        if (mode === "measure") {
          var mh = raycastList(gpuMeshes, ray.o, ray.d, { farOnly: false }) || raycastList(gpuMeshes, ray.o, ray.d, { farOnly: true });
          if (!mh) return;
          if (!measureA || measureB) {
            measureA = mh; measureB = null;
          } else {
            measureB = mh;
          }
          updateHud();
          requestRender();
          return;
        }
        // Orbit pick
        var hit = raycastList(gpuMeshes, ray.o, ray.d, { farOnly: false }) || raycastList(gpuMeshes, ray.o, ray.d, { farOnly: true });
        if (hit) {
          var it = hit.item;
          selectedRef = { floor: it.floor, ch: it.ch, mesh: it };
          if (it.ch && typeof actions.pick === "function") {
            actions.pick(it.floor, it.ch, hit.x, hit.z);
          }
        } else {
          selectedRef = null;
        }
        updateHud();
        requestRender();
      }
    }

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", function () { drag = null; walkDragLook = false; walkLookLast = null; });
    canvas.addEventListener("pointerleave", function () {
      if (!drag && mode !== "walk") {
        hoveredMesh = null; pickWalkHover = null; measureHover = null;
        updateHud();
        requestRender();
      }
    });

    canvas.addEventListener("wheel", function (e) {
      if (mode === "walk") return;
      e.preventDefault();
      anim = null;
      var maxDist = Math.max(300, nearSpan * 5, farRadius * 1.2);
      orbit.dist = clamp(orbit.dist * Math.exp(e.deltaY * 0.0012), 1.0, maxDist);
      requestRender();
    }, { passive: false });

    // ------------------------------------------------------------------ keyboard & pointer lock
    document.addEventListener("pointerlockchange", function () {
      if (document.pointerLockElement === canvas) {
        hadPointerLock = true;
      } else if (mode === "walk" && hadPointerLock) {
        exitWalk();
      }
    });

    window.addEventListener("keydown", function (e) {
      if (mode === "walk") {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        if (e.code === "KeyK" || e.code === "KeyP") {
          e.preventDefault(); e.stopPropagation();
          if (!e.repeat) document.dispatchEvent(new CustomEvent("blockout-capture", {detail:e.code}));
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          exitWalk();
          return;
        }
        // Allow browser reload / devtools F-keys, intercept everything else so editor hotkeys never trigger
        if (!/^F\d+$/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          keys[e.code] = true;
          ensureLoop();
        }
        return;
      }
      if (e.key === "Escape" && (mode === "pick-walk" || mode === "measure")) {
        mode = "orbit";
        measureA = null; measureB = null; measureHover = null; pickWalkHover = null;
        updateToolbarAndGuide();
        requestRender();
      }
    }, true);

    window.addEventListener("keyup", function (e) {
      if (mode === "walk") {
        keys[e.code] = false;
        if (!/^F\d+$/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }, true);

    window.addEventListener("blur", function () {
      keys = Object.create(null);
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden && mode === "walk") keys = Object.create(null);
      else if (!document.hidden) requestRender();
    });

    if (typeof ResizeObserver === "function") {
      var ro = new ResizeObserver(function () {
        if (isHostVisible()) requestRender();
        else if (mode === "walk") exitWalk();
      });
      ro.observe(stage);
    } else {
      window.addEventListener("resize", function () { if (isHostVisible()) requestRender(); });
    }

    updateToolbarAndGuide();
    return {
      setScene: setScene,
      focus: focus,
      stop: stop,
      getCamera: getCamera,
      jump: jump,
      snapshot: snapshot
    };
  };
})();
