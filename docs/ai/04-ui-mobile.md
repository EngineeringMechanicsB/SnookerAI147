# 04 UI / 手机布局

## 1. 两条布局，一份 DOM

- 桌面：`#app` 单列，HUD / 状态行 / 球台 / 控制条。
- 手机：`html.mobile`；横屏左右侧栏，竖屏上下分区。
- 切换入口：桌面控制条 `Mobile layout`；手机抽屉 `Desktop layout`；
  URL `?layout=mobile`。
- **禁止** UA / pointer / touch 检测。所有判断只看
  `document.documentElement.classList.contains('mobile')` 和
  `body.classList.contains('mobile-3d')`。

关键类：

| 类 | 作用 |
|---|---|
| `html.mobile` | 手机布局总开关 |
| `body.mobile-3d` | 3D Orbit / 第一人称全屏房间 |
| `.mobile-drawer-open` | 抽屉展开 |
| `.ui-hidden` | `Esc` 隐藏 UI |
| `.placing` | 摆白球状态（手机隐藏加塞/力度，只留 Confirm） |

`main.js` 的 `refreshViewClass()` 决定 `mobile-3d`：

```js
const wide = !!use3d && html.mobile && (orbitView || G.fpView);
document.body.classList.toggle('mobile-3d', wide);
```

顶视（2D/3D）只渲染球台；只有 Orbit/FP 才把 `#gc3d` fixed 铺满全屏。
`render3d.js` 的 `applyMobileWide()` 负责反算正交视锥、对齐 `#gc` 输入坐标。

## 2. `js/mobile.js`

- `enterMobile()` / `exitMobile()`：切类、搬家 `#hudMore` / `#barMoreRest`
  到抽屉、恢复原位。**不要在 CSS 里复制一份桌面控件**。
- `#mobileMenuBtn` 打开 `#mobileSheet`；抽屉里的控件是桌面控件搬过来的。
- `#mobileDpad`：左右瞄准、上下力度、中心 `Fine`（`preciseMode`）。
  摆球时按当前视角移动白球；第一人称非击球回合左右绕球台、上下升降。
- 第一人称瞄准时**按住 `Fine` 拖动** = 原地环视/升降（出杆角不变，松手弹回）；
  位移小于 4px 仍按轻点处理，切换精度。
- HUD 收起栏有 `1P` / `3D` 快捷按钮（`#mobileFpBtn` / `#mobileOrbitBtn`），
  不必进抽屉找第一人称或自由视图。
- 第一人称时 `#orbitBtn` 仍显示，文字“3D 自由视图”；点击会退出 FP 并直接
  进入 Orbit，不需要先回 2D/俯视。
- 切换 8/9 球会重载页面；`modeSelect` 的 change 处理器会保留当前
  `layout=mobile` 等 URL 参数，不会掉回桌面布局。
- 双指缩放只允许 2D 俯视；3D/Orbit/观战禁用（否则会把 3D 区域一起拉大）。
- 全屏按钮调用 `requestFullscreen()`；`fullscreenchange` 恢复 UI。
- `refreshText()` 重刷手机专属文案。

## 3. 输入映射（统一键位）

WASD / HJKL / 方向键等价：

| 操作 | 键 |
|---|---|
| 瞄准 | `A/D`、`H/L`、`←/→` |
| 力度 | `W/S`、`J/K`、`↑/↓` |
| 慢速 | `F` 切换 |
| 加塞 | `Shift` + 方向 |
| 球杆俯仰 | `Ctrl+Shift+↑/↓`、`Shift+PageUp/PageDown` |
| 出杆 | `Space` / Shoot |
| 3D 轨道 | `O` |
| 第一人称 | 按钮 / 手机 `1P`；`V` 击球/观察；`B` 瞄准时原地环视 |
| 隐藏 UI | `Esc` |
| 循环辅助线 | `G` |
| 暂停 | `P` |

按住横向键有指数加速（`AIM_RAMP_*`，τ=0.9s）；不要退回系统 key-repeat。

## 4. 摆白球

- `main.js`：`placeCueBallAt()` 把点夹进 D 区/台面并避开其他球；
  `moveCueBallStep()` / `moveCueBallRelative()`；`confirmPlacement()`。
- 第一人称：白球跟随光标，必须用 `camFP` 做 `pickTable()`。
- 键盘/D-pad 一动 → `placingKeyboardMode=true`，暂停光标跟随；
  鼠标主动走 30px 或触屏按下才恢复。
- 手机摆球时 `body.placing` 隐藏加塞盘/力度，D-pad 中心按钮变成 Confirm。

## 5. 弹层

所有弹层优先复用 `.summary-overlay` + `.summary-card`：

- `#summaryOverlay` 结算
- `#boardOverlay` 排行榜
- `#songOverlay` 声音子菜单（总览/音乐/环境三个 tab）
- `#setupOverlay` 对局设置（球杆架入口）
- `#calendarOverlay` 挂历/挂钟
- `#tutorialOverlay` / `#replayOverlay` 教学/重解

手机 CSS（`css/mobile.css` 第 741 行附近）已经把 `.summary-overlay` 改成
`fixed` 铺满视口、`overflow-y:auto`、卡片限高内部滚动、横屏 `.summary-actions`
sticky 在底部。**新弹层不要再写一套 fixed 规则**，直接复用类即可。

### 声音子菜单

- HTML：`#songOverlay` 三个 tab（`#soundTabMaster/Music/Amb`）+ 三个
  `#soundPane*`；曲目列表 `#songList`，关闭 `#songClose`。
- `openSoundMenu(tab, solo)`：HUD `#soundBtn` 用 `solo=false`，显示三个 tab；
  钢琴用 `openSongMenu()` → 音乐页 `solo=true`，窗户用 `openSoundMenu('amb', true)`
  → 环境页。solo 时 tab 栏隐藏，两个入口不再共用同一套菜单内容。
- 音乐页：上方 `#songList`，下方 `.sound-transport`：
  `#soundPlayBtn`（播放/暂停音乐）、`.sound-mode`（↻1/≡/⤨）、
  `#soundMusicRange`。点击曲目只切歌并刷新高亮，不关闭弹层。
- 环境页：`#soundAmbRange`、`.sound-flag`（city/chatter/cars/horns/sirens）、
  圆形时间钮 `#ambTimeBtn`（时钟=自动 / 太阳=白天 / 半月=傍晚 / 圆月=夜晚），
  点击循环切换并同步 HUD 的 `#ambienceSelect`。
- 弹层用 `.song-card` flex 列布局：标题/tabs/transport 固定，歌单 `flex:1`
  自己滚动；矮屏（`max-height:430px`）隐藏副标题并压缩列表项。
- 总览页：`#soundMasterBtn`、`#soundMasterRange`。
- 列表项样式：`.song-item`、`.song-name`、`.song-meta`、`.song-credit`；
  landscape 矮屏有 `@media (max-height:430px)` 压缩。

### 对局设置

- HTML：`#setupOverlay`，`#setupModes`（经典/8 球/9 球）、两个座位下拉。
- 球杆架点击 → `openSetupMenu()`；下拉选项从 HUD 的座位下拉复制。
- 开始：座位写入 `localStorage['snk.seats']`；8/9 球会重载页面初始化台面，
  重载后从同一个 key 恢复，否则选手选择会丢。

### 挂历弹层

- HTML：`#calendarOverlay`，`#calClock`、`#calSub`、`#calGrid`。
- `openCalendar()` 读取 `new Date()`，每秒刷新；`closeCalendar()` 清定时器。
- 3D 挂历/挂钟点击返回 `'calendar'`/`'clock'`，都打开同一个面板。
- 网格用 CSS Grid 7 列；今天 `.cal-day.today`。

## 6. 状态行与提示

`showMsg(title, sub, duration, cls)` 写入 `#statusLine`；`tr()` 会翻译。
手机和桌面提示应不同：`mobileUI()` 判断当前布局，例如开局提示：

- 桌面：鼠标瞄准、力度条、Space；
- 手机：拖动/D-pad 瞄准、↑/↓ 力度、Shoot。

新增提示时别写死“拖动动力条”这类桌面文案；用 `mobileUI()` 分支。

## 7. i18n

`js/i18n.js`：

- `DICT.en` / `DICT.zh`：UI key（`ui.*`、`music.*`、`cal.*`、`mobile.*`）。
- `PHRASES`：中文长句/状态行文本的整句映射（英文原文 → 中文）。
- `t(key, vars)` 支持 `{name}` 占位；`tr(text)` 翻译动态句子。
- 球名 `ballName` / `labelText`。

加文案：先加 `DICT.en` 和 `DICT.zh` 的同名 key；动态句子再加 `PHRASES`。
不要在中英文里各写一套 HTML。

## 8. 新增 UI 的检查清单

1. HTML 放合适的弹层容器，复用 `.summary-*` 类。
2. CSS：桌面基础样式 + `@media (max-height:430px)`（横屏手机）。
3. `main.js`：DOM 引用、open/close、事件监听、`showMsg` 文案。
4. i18n key 中英都加。
5. 手机横屏/竖屏、桌面 1440×900 各截一张图。
6. 弹层关闭后不能残留 `show` 类或定时器（`setInterval` 要 clear）。

## 9. 常见坑

- `hidden` 属性会被手机 CSS 的 `display:flex` 覆盖：必须显式写
  `html.mobile .summary-overlay[hidden]{display:none}`（已有）。
- 横屏弹层按钮点不到：让卡片内部滚动 + `.summary-actions` sticky。
- `#gc3d` 全屏时如果 `canvasFit` 还带 `transform`/`clip-path`，3D 只会在
  中间一块——`mobile.css` 里已经强制 `transform:none!important`。
- 布局切换时控件被搬来搬去，重复进入/退出要幂等；不要用 `innerHTML` 重建。
- 手机 localStorage 可能被浏览器清理；存档/语言/曲目都要 try/catch。
