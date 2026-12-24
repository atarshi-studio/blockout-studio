"use strict";
let page = "plan", viewport, refreshCameras, sceneTimer, sceneSeq = 0, linkPick = null;
const parts = ["links", "anchors", "cameras"];
const meters = label => {
  const match = /^(\d+(?:\.\d+)?)\s*(m|米|cm|厘米)?$/i.exec(label.trim());
  return match ? Number(match[1]) / (/^(cm|厘米)$/i.test(match[2]) ? 100 : 1) : 0;
};
const fmtM = n => Number(n.toFixed(2));
const override = (name, ch) => (M.elevation || []).find(v => v.floor === name && v.ch === ch);
function floorHeight(name, ch) {
  return override(name,ch)?.floor_y ?? override(name,"")?.floor_y ??
    Math.max(0,M.floors.findIndex(f => f.name === name))*4;
}
function refreshSpace(delay=0) {
  const size = meters(M.cell);
  $("dimension").innerHTML = size ? '<button id="changeMetric">预设</button><strong>' +
    fmtM(W()*size) + " × " + fmtM(Hh()*size) + ' m</strong>横穿约 ' + fmtM(W()*size/4.5) +
    ' 秒 · 每格 ' + size + ' m' : '设置每格米数后可开启 3D';
  if ($("changeMetric")) $("changeMetric").onclick = learn;
  const seq = ++sceneSeq;
  clearTimeout(sceneTimer);
  if (page === "plan" || !viewport) return;
  refreshCameras();
  sceneTimer = setTimeout(async () => {
    try {
      const scene = await api("/api/scene", {model:M});
      if (seq !== sceneSeq) return;
      viewport.setScene(scene);
      $("sceneError").hidden = true;
    } catch (err) {
      if (seq !== sceneSeq) return;
      $("sceneError").textContent = "3D 未更新 · " + err.message;
      $("sceneError").hidden = false;
    }
  }, Math.max(35, delay));
}

function showPage(id) {
  if (!M) return;
  const previous = page;
  page = document.body.dataset.page = id;
  if (id !== previous && id !== "space") {
    px = id === "split" ? Math.max(8, Math.min(32, Math.floor(($("scroll").clientWidth-86)/W()))) : autoPx();
    scheduleRender();
  }
  renderSpaceProps();
  document.querySelectorAll("[data-page]").forEach(b => {
    if (b.tagName === "BUTTON") b.classList.toggle("on", b.dataset.page === id);
  });
  if (id === "plan") viewport?.stop();
  if (id !== "plan" && !viewport) {
    viewport = createViewport($("viewer"), {pick(name,ch,x,z) {
      const idx = M.floors.findIndex(f=>f.name === name);
      if (idx < 0 || !keyOf(ch)) return;
      floorIdx = idx; renderFloors();
      const size = meters(M.cell);
      const candidates = [0, .07, -.07].flatMap(dx => [0, .07, -.07].map(dz =>
        [Math.floor((x+dx)/size),Math.floor((z+dz)/size)]));
      const region = candidates.find(([u,v]) => at(u,v) === ch);
      select({type:"key",ch,region});
      scheduleRender();
    }});
    refreshCameras = bookmarkBar($("camBar"), viewport, () => M.cameras || [], (index,cam) => {
      pushUndo();
      if (!M.cameras) M.cameras = [];
      M.cameras.splice(index,1,...(cam ? [cam] : []));
    }, toast);
  }
  refreshSpace();
}
document.querySelectorAll("#modes button").forEach(b => b.onclick = () => showPage(b.dataset.page));
for (const [id,kind] of [["share","html"],["glb","glb"],["obj","obj"]]) $(id).onclick = async () => {
  const title = ("Blockout-Studio-" + (M.title || "scene")).replace(/[\\/:*?"<>|]/g,"_");
  try {
    const res = await fetch("/api/export",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({model:M,kind})});
    if (!res.ok) throw new Error((await res.json()).error);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = title + (kind === "html" ? ".share.html" : "." + kind);
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href),5000);
    if (kind === "html") toast("分享页包含源文本与模型，双击即可离线查看");
  } catch (e) { toast("导出失败 · " + e.message); }
};

function setHeight(ch, patch) {
  const name = fname();
  const next = {...override(name,ch),floor:name,ch};
  for (const [key,value] of Object.entries(patch)) {
    if (value === "") delete next[key]; else next[key] = Number(value);
  }
  M.elevation = (M.elevation || []).filter(it => it.floor !== name || it.ch !== ch);
  if ("floor_y" in next || "height" in next) M.elevation.push(next);
}
function renderSpaceProps() {
  const panel = $("spaceProps");
  panel.replaceChildren();
  if (sel && sel.type !== "key") return;
  const ch = sel?.ch || "", item = override(fname(),ch);
  const slab = ch && !["room","wall","block"].includes(kindOf(ch));
  const height = slab ? .15 : (override(fname(),"")?.height ?? 3);
  const size = meters(M.cell), bounds = sel?.region && regionBounds(flood(...sel.region).cells);
  const summary = bounds && size ? " · " + fmtM((bounds.x2-bounds.x1+1)*size) + " × " +
    fmtM((bounds.y2-bounds.y1+1)*size) + " m" : "";
  const head = document.createElement("h3");
  head.textContent = (ch ? "本层同类地块" : "本层默认值") + summary;
  panel.append(head);
  for (const [key,label,value] of [["floor_y","地面高程",floorHeight(fname(),ch)],["height",slab?"板厚（向下）":"高度",height]]) {
    const row = document.createElement("label"); row.className = "row"; row.textContent = label + " (m)";
    const input = document.createElement("input");
    input.type = "number"; input.step = "any"; input.id = "p_" + key;
    input.placeholder = String(value); input.value = item?.[key] ?? "";
    input.onchange = () => {
      if (input.validity.badInput || input.value && (Math.abs(input.valueAsNumber)>1e6 || key==="height" && input.valueAsNumber<=0)) {
        toast("请检查数值，高度应为正数"); renderSpaceProps(); return;
      }
      pushUndo(); setHeight(ch,{[key]:input.value}); renderSpaceProps(); scheduleRender();
    };
    row.append(input); panel.append(row);
  }
  if (ch && page !== "plan") {
    const focus = document.createElement("button"); focus.textContent = "3D 定位此类地块";
    focus.onclick = () => viewport.focus(fname(), ch); panel.append(focus);
  }
  if (!sel && page === "plan") {
    const tip = document.createElement("p");
    tip.className = "muted";
    tip.textContent = "初次使用？点「尺度与入门」试选格距，或切到分屏，从入口实走。";
    panel.append(tip);
  }
}

const presets = [
  ["室内探索",.5,3,"单门 2 格 · 走廊 4 格"],
  ["街区通行",1,4,"单门 1 格 · 车道 4 格"],
  ["巨构总览",5,20,"广场 10 格 · 约 50 米"]
];
let presetIndex;
function previewPreset(i) {
  presetIndex = i;
  Array.from($("presets").children).forEach((b,n)=>b.classList.toggle("on",i===n));
  const [,size,h] = presets[i];
  $("estimate").textContent = "应用后本层 " + fmtM(W()*size) + " × " + fmtM(Hh()*size) +
    " 米，横穿约 " + fmtM(W()*size/4.5) + " 秒，默认墙高 " + h + " 米。" +
    (size > 1 ? "要验证窄门，请另用室内尺度细画。" : "");
}
function learn() {
  if (!M) return;
  $("presets").replaceChildren();
  presets.forEach(([name,cell,h,hint],i) => {
    const b = document.createElement("button");
    b.innerHTML = "<b>"+name+"</b>"+cell+" m / 格<br>"+hint;
    b.onclick = () => previewPreset(i);
    $("presets").append(b);
  });
  const size = meters(M.cell);
  previewPreset(size < 1 ? 0 : size >= 5 ? 2 : 1);
  $("learn").showModal();
}
$("guide").onclick = learn;
$("usePreset").onclick = () => {
  const [,size,h] = presets[presetIndex];
  pushUndo(); M.cell = size+"m"; setHeight("",{height:h});
  $("learn").close(); renderAll(); showPage("split");
};
$("seeSplit").onclick = () => { $("learn").close(); showPage("split"); };

function renameSpaceFloor(old,name) {
  for (const e of M.elevation || []) if (e.floor === old) e.floor = name;
  for (const l of M.links || []) for (const p of [l.a,l.b]) if (p[2] === old) p[2] = name;
}
function moveEnds(name,dx,dy,inside=()=>true) {
  for (const l of M.links || []) for (const p of [l.a,l.b]) {
    if (p[2] === name && inside(p[0],p[1])) {p[0]+=dx; p[1]+=dy;}
  }
}
const pointName = p => p[0]+","+p[1]+(p[2] ? "@"+p[2] : "");
function formatPart(it) {
  const {kind,name,a,b,...args} = it;
  const head = a ? kind+": "+pointName(a)+" > "+pointName(b) : name+":"+(kind ? " "+kind : "");
  return head+" "+Object.entries(args).map(([k,v])=>k+"="+v).join(" ");
}
$("structures").onclick = () => {
  for (const key of parts) $(key).value = (M[key]||[]).map(formatPart).join("\n");
  $("formError").textContent = ""; $("sceneForm").showModal();
};
async function applyParts() {
  try {
    const data = await api("/api/sections",Object.fromEntries(parts.map(k=>[k,$(k).value])));
    const next = {...M};
    for (const key of parts) next[key] = data[key] || [];
    await api("/api/scene",{model:next});
    pushUndo(); M=next; $("sceneForm").close(); scheduleRender();
    return true;
  } catch(e) { $("formError").textContent = e.message; return false; }
}
$("applyParts").onclick = applyParts;
$("pickEnds").onclick = async () => {
  const width = Number($("linkWidth").value);
  if (!(width>0)) { $("formError").textContent="请填写正宽度"; return; }
  if (!await applyParts()) return;
  if (page === "space") showPage("split");
  linkPick = {kind:$("linkKind").value,width};
  $("hint").textContent = "选择起点格，可切换楼层。Esc 取消";
};
function pickEnd(p) {
  const ch = at(p.x,p.y);
  if (!["room","zone","ground","road","door"].includes(kindOf(ch))) return toast("请选择可走的地面");
  const end = [p.x,p.y,fname()], y = floorHeight(fname(),ch);
  if (!linkPick.a) {
    linkPick.a=end; linkPick.y=y; $("hint").textContent="选择终点格，可切换楼层。Esc 取消"; return;
  }
  const {kind,width,a} = linkPick;
  if (end[0]===a[0] && end[1]===a[1]) return toast("两端需要水平距离");
  if (kind === "bridge" && y !== linkPick.y) return toast("平桥需要等高的两端");
  const link = {kind,width,a,b:end};
  if (kind === "stairs") link.steps = Math.max(1,Math.min(1024,Math.ceil(Math.abs(y-linkPick.y)/.17)));
  pushUndo(); (M.links ||= []).push(link); linkPick=null; setTool("move"); scheduleRender();
}

loadState("first").catch(e => { $("status").textContent = "载入失败：" + e.message; });
