# Snooker · AI 147

[English](README.md) | **简体中文**

双击 `index.html` 就能玩的斯诺克 / 8 球 / 9 球游戏。
无构建步骤、无 npm、无服务器、无网络；three.js 已放在本地 `vendor/`。

![3D 台球厅](docs/screenshots/hero.png)

## 这是什么

一个完整的离线斯诺克游戏：真实物理、规则裁判、会搜索的 AI、教学和三点规划，
外面套着一间小台球厅——吧台、能点的排行榜、点一下换 BGM 的立式钢琴，以及一扇
把街道让进屋里的窗。

桌面和手机共用同一份页面。布局是显式开关，不读取 UA、指针类型或触摸能力。

## 主要特性

- **真实规则与物理**：红彩交替、犯规罚分、清台、抢黑；滑动/滚动摩擦、高低杆、
  加塞、库边挤压与后斯诺克架杆几何。AI 和玩家用同一套 `stepWorld()` 验证。
- **AI 与练习工具**：Novice → Master 147、五个真实球员画像、加权选球、三点规划、
  4 组 15 步教学与自动演示。
- **三种视角**：2D 俯视、3D 俯视、3D 环绕，以及第一人称——眼睛在母球后方
  45–75cm；击球后原地升高、只转镜头保持母球在画面里，不再甩头。
- **会呼吸的房间**：磨砂马赛克窗与昼夜街景；阳光光柱、窗帘、浮尘、光斑、
  车灯与警笛；每局重新摆放的咖啡桌、椅子、酒瓶、水果、挂画和后吧台。
- **音乐与声音**：20 首——14 首完整公有领域曲（致爱丽丝、月光、萨蒂、肖邦、
  德彪西、演艺人、蓝色多瑙河……）+ 程序爵士和原创 lounge。点钢琴开音乐，
  点窗户调环境声，点球杆架开对局设置。
- **手机**：Orbit/第一人称全屏房间、毛玻璃侧栏、虚拟方向键、加塞盘、摆球 D 区，
  竖屏横屏都支持。
- **离线功能**：Web Audio 音效与环境声、自动存档 + 三个手动槽、JSON 导入导出、
  中英双语、自检（`?selftest=1`）。

## 视角

![第一人称观察视角](docs/screenshots/first-person.png)

第一人称瞄球时在白球后方，需要架杆时后撤到 75cm；击球后原地升高、不甩镜头。
按住 `B`（手机按住 `Fine` 拖动）可以原地环视，出杆角不变。

## 氛围

![窗户、光柱与车灯](docs/screenshots/atmosphere.png)

窗是 2×2 磨砂玻璃；阳光按当前时间角度从窗格射入。夜里路过的车会把白/黄/淡蓝
车灯打进房间，警笛红蓝交替；休闲区家具每局重新随机摆放。

## 手机

![手机 3D 环绕](docs/screenshots/mobile-landscape.png)

横屏：`3D 环绕`/第一人称下房间铺满屏幕，台面保持大小；左栏默认收成一列按钮。
竖屏：球台在上，比分点、加塞盘、方向键和 Shoot 在下。布局用显式按钮切换：
桌面 `Mobile layout`、手机抽屉 `Desktop layout`，或 `index.html?layout=mobile`。

## 房间环视

![3D 环绕，无 UI](docs/screenshots/3d-orbit-demo.gif)

## 运行

双击 `index.html` 即可，`file://` 下字体和音频都能用。想用本地服务器：

```bash
python -m http.server 8000
# 打开 http://localhost:8000/
```

第一次点击/触摸解锁音频（浏览器自动播放限制）。可用参数：
`?flat=1`（2D 渲染）、`?layout=mobile`、`?selftest=1`。

## 常用操作

| 操作 | 输入 |
|---|---|
| 瞄准 / 力度 | 鼠标瞄准、拖力度条；`A/D` · `W/S` · 方向键 · `HJKL` |
| 出杆 | `Space` 或 **Shoot** |
| 慢速精准 | `F` 切换；按住方向键会加速 |
| 加塞 / 俯仰 | `Shift + 方向`；`Ctrl+Shift+↑/↓` 调球杆俯仰 |
| 3D 环绕 / 顶视 | `O`；`Esc` 隐藏 UI 并进全屏 |
| 第一人称 | **1st Person**；`V` 切换击球/观察 |
| 摆白球 | 第一人称光标在 D 区内移动，点击/Space 确认；手机用方向键 |

完整键位、手机布局和交互细节：[docs/08](docs/08-ui-and-input.md)。

## 文档

| 内容 | 位置 |
|---|---|
| 文档索引 | [docs/README.md](docs/README.md) |
| 架构、物理、规则、AI、渲染、音频、UI、测试 | [docs/](docs/README.md) |
| **给 AI / 维护者**：代码地图、修改步骤、坑 | [docs/ai/README.md](docs/ai/README.md) |
| 更新日志 | [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md) · [English](CHANGELOG.md) |

## 音乐来源

公有领域作品，曲谱由 [Mutopia Project](https://www.mutopiaproject.org/) 与
[Pianovera](https://pianovera.com/) 的 MIDI 转写。原创 lounge/爵士由本项目代码生成。

## 许可

MIT，见 [LICENSE](LICENSE)。
