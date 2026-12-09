# Snooker · AI 147

[English](README.md) | **简体中文**

纯前端斯诺克小游戏，双击 `index.html` 即可离线游玩。无构建步骤、无 npm 依赖，
three.js 已放在 `vendor/` 内。桌面与手机共用同一个页面，布局可随时在界面里切换。

![斯诺克球台](docs/screenshots/desktop.png)

![对局演示](docs/screenshots/desktop-demo.gif)

## 截图

| 3D 台球厅 | 第一人称 |
|---|---|
| ![3D 房间](docs/screenshots/desktop-3d.png) | ![第一人称](docs/screenshots/first-person.png) |

| 手机横屏 | 手机竖屏 |
|---|---|
| ![手机横屏](docs/screenshots/mobile-landscape.png) | ![手机竖屏](docs/screenshots/mobile-portrait.png) |

3D 环视（无 UI）：

![3D 环视](docs/screenshots/3d-orbit-demo.gif)

手机横屏演示：

![手机对局](docs/screenshots/mobile-demo.gif)

## 功能

- **完整斯诺克规则**：红球/彩球交替、清彩、复位黑球、犯规罚分、单杆计分；
  被斯诺克后解球犯规，对手可选择自己打，或要求犯规方从**出杆前原位**重解
  （罚分保留；人类弹窗选择，AI 按难度概率决定）。
- **真实物理**：滑动/滚动摩擦、高杆/低杆、左右塞、库边摩擦与踢球、
  球球 throw，以及后斯诺克时球杆被挡的抬杆几何。
- **AI 对手**：多档水平 + 五个真实球员画像。搜索与实机共用同一套
  `stepWorld()` 物理，不做结果作弊；搜索走 Web Worker 线程池
  （默认 `hardwareConcurrency - 1`，上限 8）。
- **AI 选球加权**：每杆拆成进球概率、距离、薄厚/切角、加塞量、母球走位、
  目标球行程、防守难度、击球复杂度、球局开放程度和**下一杆质量**；
  不同球员使用不同权重。奥沙利文偏好高概率、低复杂度；特鲁姆普几乎不惩罚
  长台；希金斯/塞尔比明显更看重防守。
- **三点规划**：依次点击“白球首碰球 → 被撞球终点 → 白球终点”，
  搜索瞄准角、力度和塞，画出两条预测轨迹，显示力度百分比、塞法与误差，
  可一键应用到当前出杆。
- **教学模式**：4 组核心课程、15 个步骤——单球加塞、两球叫位、库边加塞、
  开球。每步有目标圈、中英提示、教练笔记、自动演示和真实物理判定。
- **2D / 3D / 第一人称**：3D 默认俯视正交相机；右键拖动或 `3D Orbit` 进入
  透视轨道。`第一人称` 把视线放到母球后方 45cm、眼高 1.10m；需要架杆时后撤
  到 75cm；击球后升到 1.80m，可拖动绕球台环视。房间里有吧台、酒架、吊灯、
  挂画、挂钟、飞镖盘和墙上排行榜。
- **按住加速**：方向键起步慢、按住后按指数曲线加速；慢速 0.01→0.10°/帧，正常 0.05→0.25°/帧，`F` 切换。
- **渐变 + 扇形辅助线**（默认）：母球轨迹最多 2.8m，越远越淡直到消失；
  首个被撞球只显示一个出球方向扇形，球速越快扇形越窄。原有辅助线模式保留。
- **出杆动画**：球杆先慢速回收（450ms），停顿后按力度加速前送。
- **程序化音频**：爵士 BGM、击球/撞球/撞库/落袋、环境声全部由 Web Audio
  实时合成，项目内没有任何音频文件。
- **画质设置**：Auto/Low/Medium/High，自动按 CPU/内存选档；只调整阴影、
  像素比和浮尘，球桌与球始终保留高精度几何与材质。
- **存档**：自动存档 + 3 个手动槽 + JSON 导出/导入。
- **中英文界面**：切换语言不重载页面，当前局面保持不变。
- **摆白球**：第一人称光标跟随 + 键盘微调，点击/Space 确认；手机进入摆球时显示虚拟方向键。
- **手机布局**：显式开关切换（桌面 `Mobile layout`，手机抽屉
  `Desktop layout`），或直接打开 `index.html?layout=mobile`。
  不读取 UA、指针类型或触摸能力。

## 桌面操作

| 操作 | 输入 |
|---|---|
| 瞄准 | 移动鼠标 |
| 锁定 / 解锁方向 | 点击台面 |
| 设置力度 | 拖动力度条 |
| 出杆 | `Space` 或 **Shoot** |
| 微调方向 | 滚轮、`Shift+←/→`、或力度条旁的箭头按钮 |
| 调整方向 | `A`/`D`、`H`/`L` 或 `←`/`→` |
| 增加 / 减少力度 | `W`/`S`、`J`/`K` 或 `↑`/`↓` |
| 慢速精准 | `F` 切换正常/慢速（`Ctrl` 兼容）；按住方向键会逐渐加速 |
| 左 / 右侧塞 | `Shift` + 横向键 |
| 高杆 / 低杆 | `Shift` + 纵向键 |
| 球杆俯仰 | `Ctrl+Shift+↑/↓` 或 `Shift+PageUp/PageDown` |
| 清空加塞 | `X` |
| 切换辅助线 | `G` |
| 3D 轨道视角 | `O` |
| 暂停 | `P` |
| 隐藏 / 显示界面（并切换浏览器全屏） | `Esc` |
| 第一人称 | **1st Person** 按钮；WASD/HJKL/方向键同一套映射；`V` 切换击球/观察视角；`F` 慢速 |
| 摆白球 | 第一人称下白球跟随光标、限制在 D 区；键盘按当前视角的上下左右移动，并暂停光标跟随（鼠标移动 30px 后恢复）；点击/Space 确认 |
| 观察视角绕台 | `A`/`D`、`H`/`L` 或 `←`/`→` 绕台；`W`/`S`、`J`/`K` 或 `↑`/`↓` 升降视角；拖动也可 |
| 三点规划 | **Planner** 按钮 |
| 教学课程 | **Tutorial** 按钮 |
| 存档 / 读档 | **Saves** 菜单 |

## 手机布局

- **横屏**：顶视（2D/3D）和以前一样只渲染球台；`3D 环绕` 或第一人称下，
  实时房间铺满全屏，台面保持大小居中。左侧栏默认收起成最左侧
  一列竖向圆形按钮（菜单/全屏/展开）；展开后显示两个圆形比分点（颜色 =
  目标球，数字 = 得分）、单杆/最高分和同一列按钮。右侧操作区保持原尺寸：
  大加塞盘、虚拟方向键和 **Shoot**。方向键左右瞄准、上下力度，中心
  `Fine` 切换精准；不再有力度滑条。两侧都是透明毛玻璃，透出后面的真实房间。
- **竖屏**：球台在上半屏；圆形比分点、菜单、全屏、加塞盘（150px）、同一套
  方向键和出杆在下半屏。
- 竖屏只弹两秒“推荐横屏游玩”短提示；手机版不再显示方向锁定提示。
- **瞄准**：在台面拖动瞄准，抬手锁定；锁定状态下点一下解锁；
  锁定状态下直接拖动可在同一手势里改向并重新锁定。
- **双指缩放**：双指缩放/平移球台，仅限 2D 俯视；3D、观战和轨道视角自动禁用。
- **全屏**：侧栏/竖屏比分栏里有独立按钮。
- **布局切换**：桌面底栏 `Mobile layout`；手机抽屉 `Desktop layout`；
  也可用 `index.html?layout=mobile` 直接进入手机布局。

手机操作：

| 操作 | 输入 |
|---|---|
| 瞄准 | 在台面拖动 |
| 锁定 / 解锁 | 点一下台面 |
| 力度 | 方向键 ↑ / ↓ |
| 出杆 | **Shoot** 按钮 |
| 瞄准（方向键） | 方向键 ← / →（按住加速） |
| 精准模式 | 方向键中心 `Fine` |
| 加塞 / 俯仰 | 横屏右侧栏或竖屏下方面板里的加塞盘 |
| 菜单 | `☰` |
| 全屏 | `⛶` |
| 缩放 / 平移球台 | 双指（仅 2D） |

## 运行

双击 `index.html` 即可，`file://` 下字体和音频都能正常工作。需要本地服务器时：

```bash
python -m http.server 8000
# 然后打开 http://localhost:8000/
```

手机通过 USB 连电脑时，可用 `adb reverse tcp:8000 tcp:8000` 配合上面的命令，
手机浏览器打开 `http://127.0.0.1:8000/`。

常用 URL 参数：

- `?flat=1`：强制 2D 渲染
- `?layout=mobile`：直接以手机布局打开
- `?selftest=1`：运行内置自检，结果打印在控制台

## 目录结构

```
index.html           页面骨架、HUD、控制条
css/style.css        桌面布局与主题
css/mobile.css       手机布局（左右侧栏 / 下方信息面板）
css/fonts.css        内嵌字体（base64，file:// 可用）
js/constants.js      台面尺寸、球色、物理常数
js/cueclear.js       后斯诺克：球杆被挡时的可击球面与击点夹紧
js/physics.js        球体物理步进、碰撞、库边、落袋
js/rules.js          斯诺克规则与判罚
js/sim.js            单杆模拟器（预览 / AI / 规划共用）
js/planner.js        三点规划：首碰球 / 目标球终点 / 白球终点 的反向搜索
js/ai-style.js       AI 选球加权：特征提取、球局开放度、各球员权重
js/ai.js             AI 决策、搜索、可切片的 worker 入口
js/ai-pool.js        AI 搜索的 Web Worker 线程池
js/render.js         2D 绘制
js/render3d.js       three.js 3D 场景
js/bgm.js            背景音乐、音效、环境声与胜利欢呼（Web Audio 合成）
js/celebration.js    胜利彩纸 Canvas 效果
js/save.js           存档序列化与 localStorage
js/i18n.js           中英文界面与球名
js/chatter.js        球员对话台词（中英双语）
js/tutorial.js       教学模式：4 课 15 步
js/main.js           主循环、输入、UI
js/mobile.js         手机布局切换、抽屉、双指缩放
js/selftest.js       自检脚本（index.html?selftest=1）
vendor/three.min.js  three.js
docs/                架构、物理、AI、UI、测试、发布说明
docs/screenshots/    README 截图与演示 GIF
```

## 音频

项目内**没有任何音频文件**，全部运行时合成：

- BGM：程序化爵士三重奏，8 小节循环，奇数八分音符带 swing，
  钢琴 comping / walking bass / ride + brush。
- 音效：皮头、球球碰撞、撞库、落袋，用噪声瞬态 + 带通滤波 + 指数包络合成。
- 环境：街道/室内底噪，随机插入远处喇叭、警笛和低声交谈。

首次进入需要点击一次页面（浏览器自动播放策略）。声音开关与音量在顶部 HUD。

## 文档

- [docs/](docs/README.md)——架构、物理与规则、AI 搜索、AI 加权、教学/规划、
  3D 渲染、音频、UI 与输入、测试、难度和发布/构建说明。
- [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)——中文更新日志。
- [CHANGELOG.md](CHANGELOG.md)——英文更新日志。

## 参考资料

- BBC Sport — *Learn to control the cue ball*
- Cornilleau — *Play like a pro: spin techniques and white ball control*
- PJ Nolan / EBSA — *Learn the Science behind the Game*
- Snooker Shorts — *Snooker Check Side & Running Side*
- AimGeometry — *Snooker Side Spin: When to Use Running vs Check Side*
- AllAboutSnooker — 红球叫黑、拆球堆、running side 回开球区等训练资料

## 许可

MIT，见 [LICENSE](LICENSE)。
