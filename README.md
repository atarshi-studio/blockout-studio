# Blockout Studio

在平面图上拖动房间，切到 3D，亲自走一遍刚改过的路。平面图、灰盒、关键机位和导出的模型都来自同一份 `.layout.txt`。

**[下载完整编辑器](https://github.com/atarshi-studio/blockout-studio/releases/latest/download/Blockout-Studio.zip)**　·　**[下载离线体验包](https://github.com/atarshi-studio/blockout-studio/releases/latest/download/Blockout-Studio-Demo.zip)**　·　[地图格式](references/format.md)

![冰原转运站的第一人称视角](docs/ice-station.png)

## 先走一遍冰原转运站

解压体验包，双击 `Blockout-Studio-Demo.html`，用支持 WebGL2 的桌面浏览器打开。全程可以断网，无需安装 Python。

点 **1.8m 实走**，按住 **W** 沿坡道上行，过桥后抬头看远景。也可以从右上角切到「桥下净空」，看同一座桥在下层挡住了多少视野。

- **WASD** 移动，点击画面后用鼠标转向，**Esc** 退出。
- **两点测距** 显示直线距离、水平距离和高差。实走时，准星显示视线最先碰到的物体。
- **P** 保存当前画面。编辑器里还可以按 **K** 记录眼点、朝向与视野角。

## 自己做一张图

编辑器使用 Python 3.9+ 标准库和浏览器原生 WebGL2。无需安装第三方包，也没有 CDN 依赖。

**Windows** 解压完整编辑器后双击 `启动编辑器.bat`，浏览器会打开冰原样例的工作副本。已有地图可直接拖到启动器上。编辑期间请保留终端窗口。

**macOS / Linux** 在解压目录运行下列命令。第一行复制一份工作图，已有同名文件会保留。

```sh
cp -n examples/ice-station.layout.txt my-design.layout.txt
python3 scripts/studio.py edit my-design.layout.txt
```

从空白地图开始，可在项目目录执行 `python scripts/studio.py edit station.layout.txt --new 32x24`。如系统使用 `python3`，请相应替换命令。

打开「尺度与入门」，选择室内、街区或巨构预设。先画一条 2 米宽、18 米长的走廊，用 4.5 米/秒的步速走一遍，大约需要 4 秒。再试着加一道门，切到分屏检查门洞和视线。

## 如何交给别人

- **只想请人走图**　点「分享 HTML」，把生成的单文件发给对方。第一张机位是默认画面。分享文件包含源文本、机位和可下载的模型，请确认这些内容都适合转发。
- **请对方接着改图**　把完整编辑器和 `.layout.txt` 一起发过去。对方也能从离线网页下载源文本继续编辑。保存会写回当前文件，建议保留原稿。
- **交接给 3D 工具**　导出 GLB 或 OBJ。GLB 以米为单位，OBJ 导入时指定每单位 1 米，Y 轴向上。可用样例中长 10 米、宽 3 米的桥面校准。导出内容为灰盒几何，不含引擎碰撞组件和导航数据。

平面旧图仍可直接使用。想加高差、楼梯、连桥和远景，请看[冰原转运站源文件](examples/ice-station.layout.txt)与[格式说明](references/format.md)。

第三方代码的许可与署名见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
