// Editor and standalone review pages use the same camera conventions.
window.bookmarkBar = function (bar, view, list, edit, notify) {
  const menu = document.createElement("select");
  menu.title = "关键机位";
  menu.setAttribute("aria-label", menu.title);
  bar.append(menu);
  function button(label, action, title) {
    const b = document.createElement("button");
    b.textContent = label; b.title = title || label; b.onclick = action;
    bar.append(b);
    return b;
  }
  const go = () => {
    const cam = list()[menu.value];
    if (cam && view.jump) view.jump(cam);
  };
  menu.onchange = go;
  const jump = button("跳转", () => {
    if (!menu.value && list().length) menu.value = "0";
    go();
  });
  const round = value => Math.round(value * 1000) / 1000;
  function add() {
    if (!edit || !view.getCamera) return;
    const cam = view.getCamera();
    if (!cam) return notify("当前没有可用的 3D 视窗");
    view.stop();
    const name = prompt("给当前机位起名（同名覆盖）", "机位 " + (list().length + 1))?.trim();
    if (!name) return;
    if (/[:：\r\n]/.test(name)) return notify("名称不能包含冒号或换行");
    const existing = list().findIndex(it => it.name === name);
    if (existing >= 0 && !confirm("更新「" + name + "」的机位？")) return;
    const item = {name};
    for (const key of ["x","y","z","yaw","pitch","fov"]) item[key] = round(cam[key]);
    const index = existing < 0 ? list().length : existing;
    edit(index, item);
    refresh(); menu.value = String(index); go();
    notify("机位已加入，保存后写入文本");
  }
  let del;
  if (edit) {
    button("＋机位", add, "记录眼点、朝向和视野角。实走中按 K");
    del = button("移除", () => {
      if (list()[menu.value] && confirm("移除选中机位？")) {
        edit(Number(menu.value), null); refresh();
      }
    });
  }
  function shot() {
    if (!view.snapshot) return notify("当前没有可截图的 3D 视窗");
    const a = document.createElement("a");
    const png = view.snapshot();
    if (!png) return notify("当前没有可截图的 3D 视窗");
    a.download = "Blockout-Studio-" + Date.now() + ".png"; a.href = png; a.click();
  }
  button("截图 PNG", shot, "仅保存灰盒画面。实走中按 P");
  // Capture before the viewport consumes walk controls.
  document.addEventListener("blockout-capture", e => e.detail === "KeyK" ? add() : shot());
  function refresh() {
    const prev = menu.selectedOptions[0]?.text;
    menu.replaceChildren(new Option(list().length ? "选择机位…" : "暂无机位", ""));
    list().forEach((cam, i) => {
      const opt = new Option(cam.name, String(i));
      opt.title = "FOV " + cam.fov + "°";
      menu.add(opt);
      if (cam.name === prev) menu.value = String(i);
    });
    menu.disabled = jump.disabled = !list().length;
    if (del) del.disabled = !list().length;
    if (list().length && !menu.value) menu.value = "0";
  }
  refresh();
  return refresh;
};
