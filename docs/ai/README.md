# AI / 维护者文档索引

这套文档是给**接手代码的人或 AI** 看的：不解释游戏怎么玩，只回答
“功能在哪个文件、改哪里、为什么这样写、别踩什么坑”。面向玩家的说明在根目录
`README.md`，面向人类的开发文档在 `docs/01`–`11`。

## 先读这三条硬约束

1. **双击 `index.html` 必须能玩**。不能引入构建步骤、npm 依赖、后端、
   ES Module（`file://` 下会被 CORS 拦）、外部图片/模型/音频文件。
   所有模块是 IIFE，挂在 `window.SNK` 上。
2. **桌面和手机是同一份页面**。布局靠 `html.mobile` / `body.mobile-3d`
   类切换，**禁止**用 UA、指针类型、触摸能力做判断。
3. **AI 不许作弊**。AI 搜索、玩家预览、教学判定都必须走 `js/sim.js` 的
   `stepWorld()`，不能写近似公式另算一套。

## 文档地图

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-code-map.md](01-code-map.md) | 文件、加载顺序、全局状态、主循环、API 地图 | 第一次接手 / 找入口 |
| [02-render3d.md](02-render3d.md) | 3D 场景：相机、窗、光柱、车灯、随机家具、钢琴、HDR、交互 | 改视觉、加物件 |
| [03-audio-music.md](03-audio-music.md) | 音频总线、SFX、环境声、BGM 引擎、写谱/加曲 | 改声音、加 BGM |
| [04-ui-mobile.md](04-ui-mobile.md) | 桌面/手机布局、D-pad、弹层、选曲/日历、i18n | 改 UI、加按钮/弹窗 |
| [05-gameplay.md](05-gameplay.md) | 物理、规则、AI、规划、教学、存档 | 改玩法/规则/AI |
| [06-testing-release.md](06-testing-release.md) | 测试脚本、截图/GIF、发布清单、备份 | 改完验证 / 发布 |

## 改一个功能，先看哪里

| 需求 | 首选文件 | 关键函数 / 锚点 |
|---|---|---|
| 桌面/手机布局 | `js/main.js`, `js/mobile.js`, `css/mobile.css` | `refreshViewClass`, `enterMobile`, `layout` |
| 第一人称相机 | `js/render3d.js` | `updateFirstPerson`, `camFP`, `fpMode`, `firstPersonLook*` |
| 声音子菜单 | `js/bgm.js` + `js/main.js` | `openSoundMenu`, `setAmbientFlag`, `setPlayMode` |
| 对局设置（球杆架） | `js/render3d.js` + `js/main.js` | `buildCueRack`, `openSetupMenu`, `snk.seats` |
| 3D 窗/光柱/窗帘/车灯 | `js/render3d.js` | `buildWindow`, `updateShafts`, `buildCurtains`, `spawnHeadlight` |
| 3D 家具/桌面小物件 | `js/render3d.js` | `buildCafeSet`, `makeGlass`, `makeBottle`, `makeAshtray` |
| 钢琴/BGM 菜单 | `js/render3d.js` + `js/main.js` + `js/bgm.js` | `buildPiano`, `openSongMenu`, `SNK.bgm` |
| 挂历/挂钟 | `js/render3d.js` + `js/main.js` | `makeCalendar`, `openCalendar` |
| 3D 点击交互 | `js/render3d.js` + `js/main.js` | `registerInteractable`, `pokeObject` |
| 2D 渲染 | `js/render.js` | `draw` |
| 物理/规则 | `js/physics.js`, `js/rules.js` | `stepWorld`, `referee` |
| AI 决策/权重 | `js/ai.js`, `js/ai-style.js` | `decide`, `scorePot` |
| 教学/规划 | `js/tutorial.js`, `js/planner.js` | `TUTORIAL`, `plan` |
| 音频/BGM | `js/bgm.js`, `js/music/*.js` | `SNK.bgm`, `scheduleSheetBar`, `eventsTick` |
| 中英文文案 | `js/i18n.js` | `DICT`, `PHRASES` |

## 修改流程（固定套路）

1. **备份**：没有 git 的项目先复制到 `backup/<日期>-<主题>/`；
   当前工作目录若没有 `.git`，不要假装能提交。
2. **定位**：用上面的表 + `grep -n "function 名称"`；不要用行号硬编码，
   行号会漂移。
3. **改最小面**：只动一个模块时不要重排整个文件；JS 用 2 空格缩进，注释中文。
4. **语法检查**：`node --check js/<file>.js`。
5. **浏览器冒烟**：`python -m http.server 8001 --bind 127.0.0.1`，用
   `tmp/mobile-tests/ref/upstream/tmp/pw/node_modules/playwright-core` 的脚本。
6. **桌面 + 手机横/竖 + Orbit/FP** 都看一眼；截图放
   `C:\Users\Administrator\Desktop\Snooker截图\`。
7. **改文档**：行为/接口/坑变化时同步 `docs/` 与 `docs/ai/`；README 只放概览。

## 功能现状（2026-12-10）

| 模块 | 状态 | 备注 |
|---|---|---|
| 斯诺克 / 8 球 / 9 球规则与物理 | 稳定 | 自检覆盖；改常数要跑自检 |
| AI（档位/画像/搜索/防守） | 稳定 | 有 Worker 池与非法杆护栏 |
| 教学 / 三点规划 | 稳定 | 共用 `sim.js` |
| 2D / 3D 顶视 / Orbit / 第一人称 | 稳定 | 手机全屏房间已验证 |
| 手机横/竖布局、D-pad、摆球 | 稳定 | 不读 UA，显式切换 |
| 3D 房间（窗/光柱/车灯/窗帘/随机家具/钢琴/HDR） | 稳定 | 性能靠 draw call，低端 GPU 可能掉帧 |
| BGM（20 首） / SFX / 环境声 | 稳定 | 完整曲目为合成器音色；无音频文件 |
| 选曲 / 挂历 / 排行榜弹层 | 稳定 | 手机横竖屏已适配 |
| 相机碰撞 | 稳定 | 天花板不封顶是刻意取舍 |
| README / docs / docs/ai | 完成 | 截图已换新；文档随行为同步 |

## 已知边界

- 没有 bloom 后处理；HDR 仅 ACES + 环境反射。
- 完整 MIDI 曲目不还原踏板/左右手，密集曲目手机端更吃力。
- 随机家具是规则化采样，不是物理模拟；极端种子仍可能轻微视觉重叠。
- `.git` 已恢复，远端 main 以 `git log -1` 为准；本地 `backup/`、`dist/`、`tmp/` 已忽略。

