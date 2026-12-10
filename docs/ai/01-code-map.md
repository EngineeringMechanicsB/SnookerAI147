# 01 代码地图

## 1. 入口与加载顺序

入口只有 `index.html`。页面底部按顺序加载脚本，**这个顺序是依赖顺序，不能乱**：

```text
constants → cueclear → physics → rules → sim → planner
→ ai-style → ai → ai-pool → render → vendor/three.min.js → render3d
→ js/music/nocturne.js … js/music/entertainer.js   （一首一文件）
→ bgm → celebration → save → i18n → chatter → tutorial → main → mobile → selftest
```

关键点：

- `js/music/*.js` 必须在 `js/bgm.js` **之前**加载：每个文件只做一件事——
  往 `window.SNK.MUSIC_TRACKS` 里 push 一个曲目对象；`bgm.js` 在加载时
  复制一份 `SHEET_TRACKS`，之后再 push 就晚了。
- `render3d.js` 依赖 `vendor/three.min.js`；`main.js` 最后启动主循环。
- Worker 的加载顺序在 `js/ai-pool.js` 里单独维护：
  `constants, cueclear, physics, rules, sim, ai-style, ai`。

所有模块都是 IIFE，例如：

```js
(function (SNK) {
  'use strict';
  // ...
})(window.SNK = window.SNK || {});
```

不要改成 ES Module：`file://` 下跨文件 import 会被 CORS 拦。

## 2. 文件职责

| 文件 | 职责 | 主要导出 / 入口 |
|---|---|---|
| `index.html` | 页面骨架、HUD、控制条、所有弹层、脚本标签 | DOM id |
| `css/style.css` | 桌面布局、主题、状态行、弹层、选曲/日历卡片 | — |
| `css/mobile.css` | 手机布局、毛玻璃侧栏、抽屉、全屏 3D、弹层适配 | `html.mobile` 规则 |
| `css/fonts.css` | 内嵌字体（base64，`file://` 可用） | — |
| `js/constants.js` | 台面尺寸、球色、物理常数、袋口、球杆几何、`SNK` 命名空间 | `C.*` |
| `js/cueclear.js` | 后斯诺克/架杆可击球面、最小仰角 | `SNK.cueclear` |
| `js/physics.js` | 球体运动、碰撞、库边、落袋、`strike()` | `SNK.physics`, `stepWorld` |
| `js/rules.js` | 斯诺克/8 球/9 球裁判、犯规、胜负 | `SNK.rules` |
| `js/sim.js` | 单杆模拟：克隆球局 → 击球 → 跑完 → 结果 | `SNK.sim.simulate` |
| `js/planner.js` | 三点规划反向搜索 | `SNK.planner` |
| `js/ai-style.js` | AI 特征、球局开放度、球员权重 | `SNK.aiStyle` |
| `js/ai.js` | AI 候选枚举、搜索、防守、开球、决策 | `SNK.ai` |
| `js/ai-pool.js` | AI 搜索 Web Worker 池 | `SNK.aiPool` |
| `js/render.js` | 2D 俯视渲染 | `SNK.render` |
| `js/render3d.js` | three.js 场景、相机、房间、球台、氛围、交互 | `SNK.render3d` |
| `js/bgm.js` | Web Audio：BGM 调度、SFX、环境声 | `SNK.bgm` |
| `js/music/*.js` | 曲目数据（写谱或 MIDI 事件） | `SNK.MUSIC_TRACKS` |
| `js/celebration.js` | 胜利彩纸 | `SNK.celebration` |
| `js/save.js` | 存档序列化 / localStorage | `SNK.save` |
| `js/i18n.js` | 中英文 UI 文案、球名、`PHRASES` | `SNK.i18n` |
| `js/chatter.js` | 球员性格台词 | `SNK.chatter` |
| `js/tutorial.js` | 教学数据、摆球、演示、通过判定 | `SNK.tutorial` |
| `js/main.js` | 游戏状态 `G`、输入、主循环、UI 编排、弹层 | `SNK.game` |
| `js/mobile.js` | 布局切换、抽屉搬家、D-pad、缩放、全屏 | `SNK.mobile` |
| `js/selftest.js` | 浏览器自检 | `?selftest=1` |
| `vendor/three.min.js` | three.js r149（核心库，无 addon） | `THREE` |

## 3. 全局状态 `G`（main.js）

`main.js` 顶部有一个巨大的 `G` 对象，是游戏唯一可变状态。常用字段：

| 字段 | 含义 |
|---|---|
| `G.mode` / `G.gameMode` | 玩法：`classic` / `eightball` / `nineball` / `clearance` / `respottedBlack` |
| `G.players[0..1]` | 双方类型（human / ai）、AI 档位、画像 |
| `G.currentPlayer`, `G.scores`, `G.breaks` | 当前回合、比分、单杆 |
| `G.state` | `aim` / `placing` / `stroking` / `moving` / `over` 等 |
| `G.balls` | 球对象数组；每球有 `x,y,vx,vy,label,isOnTable()` |
| `G.cueBall` | 白球引用 |
| `G.aimAngle`, `G.power`, `G.spinX`, `G.spinY`, `G.pitchDeg` | 当前击球参数 |
| `G.preciseMode` | `F` 切换的慢速模式 |
| `G.fpView`, `G.fpObserve` | 第一人称开关 / 观察视角 |
| `G.orbitView` | 3D 环绕是否开启 |
| `G.guideMode` | 辅助线模式（默认 4 = Fade + Fan） |
| `G.plan`, `G.tutorial` | 规划/教学模式 |
| `G.stats`, `G.frameStartedAt` | 本局统计和开始时间 |
| `G.keysPressed` | 键盘/虚拟键按住状态 |

**不要**把新状态挂到 `window` 上；放 `G`，并在 `resetGame()` 里重置。

## 4. 主循环

`main.js` 的 `loop(now)` 是唯一帧循环：

1. 计算 `dtMs`（`MAX_FRAME_MS` 夹紧）。
2. `G.state === 'moving'` 时按固定 60Hz 物理步推进 `tickPhysics()`。
3. `G.state === 'stroking'` 时 `updateStroke(dtMs)`。
4. 处理按住键的瞄准加速/力度（不依赖系统 key-repeat）。
5. 更新 HUD、辅助线、AI 调度。
6. 调用 `R3D.render()`（内部再调度相机、灯光、氛围）。

帧率无关的加速公式：

```text
v = vmin + (vmax - vmin) * (1 - e^(-t / 0.9))
```

## 5. `SNK.game` 对外 API（main.js 末尾）

调试/测试常用：

```js
SNK.game.resetGame();            // 新一局（同时重新随机休闲区）
SNK.game.is3d();                 // 3D 是否开启
SNK.game.setFirstPerson(true);   // 第一人称
SNK.game.toggleFpObserve();      // 击球/观察视角
SNK.game.toggleUiHidden();       // 隐藏/恢复 UI
SNK.game.openSongMenu();         // 钢琴选曲弹层
SNK.game.closeSongMenu();
SNK.game.openCalendar();         // 挂历/挂钟弹层
SNK.game.closeCalendar();
```

`SNK.render3d` 对外：

```js
SNK.render3d.setAmbience('day' | 'evening' | 'night' | 'match' | 'auto');
SNK.render3d.orbitDrag(dx, dy);  // 以像素模拟拖动
SNK.render3d.orbitZoom(factor);
SNK.render3d.setFirstPerson(on);
SNK.render3d.redealDecor();      // 重摆休闲区（resetGame 已自动调用）
SNK.render3d.windowEvent(kind, pan); // 调试窗外事件/车灯
SNK.render3d._scene(); _camera(); _info(); // 只读调试
```

`SNK.bgm` 对外：

```js
SNK.bgm.tracks();                // [{id,name,credit,...}]
SNK.bgm.track();                 // 当前曲目 id
SNK.bgm.setTrack('moonlight');
SNK.bgm.nextTrack();
SNK.bgm.resume();                // 必须在用户手势里调用
```

## 6. DOM 结构（index.html）

- `#gc`：2D/输入画布；`#gc3d`：three.js 画布；`#canvasFit`：等比缩放容器。
- `#stage`：球台区域；`.control-bar`：桌面控制条。
- 手机：`#mobileSheet`（抽屉）、`#mobileDpad`、`#spinPad`、`#shootBtn`、
  `#mobileMenuBtn`、`#hudToggleBtn`、`#rotateTip`。
- 弹层：`#summaryOverlay`、`#boardOverlay`、`#songOverlay`（声音三页）、
  `#setupOverlay`（球杆架对局设置）、`#calendarOverlay`、
  `#tutorialOverlay`、`#replayOverlay`。
- 声音状态：`localStorage['snk.audio.v2']`；座位：`localStorage['snk.seats']`
  （8/9 球重载后恢复选手）。
- 状态行：`#statusLine`、`#statusMain`、`#statusPrev`。

新增弹层优先复用 `.summary-overlay` / `.summary-card`：手机 CSS 已经处理了
`fixed`、安全区、内部滚动和横屏 sticky 按钮。

## 7. 数据流（一句版）

输入 → `G`（aim/power/spin）→ `simulate()`/`strike()` → `physics.stepWorld()`
→ `rules.referee()` → 更新 `G`/比分 → `render.js` / `render3d.js` 绘制
→ `bgm.js` 播声音 → `main.js` 更新 HUD。

AI 只是把同一套 `simulate()` 跑很多次，排序后把 aim/power/spin 写回 `G`。

## 8. 调试入口

- `index.html?selftest=1`：自检，控制台输出。
- `?flat=1`：强制 2D。
- `?layout=mobile`：手机布局。
- `SNK.render3d._info()`：draw calls / triangles。
- 3D 物件点击返回 `userData.interact`（`board` / `piano` / `clock` /
  `calendar` / `vase` / `glass` / `lamp`）。
