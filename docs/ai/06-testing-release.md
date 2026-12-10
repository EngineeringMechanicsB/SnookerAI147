# 06 测试、截图、发布

## 1. 本地服务器

项目本身支持 `file://`，但 Playwright 测试用本地 HTTP 更稳：

```bash
cd C:\Users\Administrator\Desktop\AI\Mini-Snooker-AI147-20261008
python -m http.server 8001 --bind 127.0.0.1
```

Playwright 核心库路径（项目自带，不要重装）：

```text
tmp/mobile-tests/ref/upstream/tmp/pw/node_modules/playwright-core
C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe
```

## 2. 现有测试脚本（tmp/）

| 脚本 | 验证 |
|---|---|
| `test-mobile-modes.js` | 手机顶视 / Orbit / FP / 观察视图 / 退出 |
| `test-desktop-regress.js` | 桌面 HUD/画布尺寸/无 D-pad |
| `test-console.js` | 新功能一轮操作后的 pageerror / console.error |
| `test-all-load.js` | 20 首 BGM 全部加载、菜单项数量 |
| `test-fp-cam-v2.js` / `test-fp-track.js` / `test-fp-return.js` | 第一人称原地升高、只转镜头跟随、回位 |
| `test-fp-fine.js` | 手机 Fine 按住拖动环视、松手回弹、轻点仍是精度 |
| `test-sound-menu.js` | 声音三页、音量/播放模式/逐项开关 |
| `test-setup-window.js` | 球杆架设置、8 球重载后选手保留 |
| `test-audio-v2.js` | 环境声事件、20 首曲目切换无异常 |
| `test-mobile-mode-reload.js` | 手机切 8/9 球后仍保持 `layout=mobile` |
| `test-sound-v3.js` | 音乐播放器布局、播放/暂停、时间钮轮换 |
| `test-fp-orbit-poke.js` | 第一人称“3D 自由视图”按钮、FP 内点击物件 |
| `test-fp-orbit-free.js` | 非击球回合方向键绕台/升降、钢琴/窗户 solo 菜单 |
| `test-fp-fine-free.js` | 手机 Fine 在自由环视下当摇杆 |
| `test-events-play.js` | 完整 MIDI 曲目播放，无异常 |
| `test-events-count.js` | 用 Oscillator 计数确认事件真的在排 |
| `test-song-menu.js` | 点钢琴开菜单、选中切曲 |
| `test-piano-mobile-menu.js` | 手机点钢琴 → 菜单 → 选曲 |
| `test-calendar.js` | 挂历弹层、当月天数、今天高亮 |
| `test-decor-reset.js` | 连续 reset 重建随机家具，无报错/花瓶不漏删 |
| `test-camclamp.js` | 轨道相机拉远/俯仰后仍被夹在房间内 |
| `test-headlight.js` / `test-siren.js` | 车灯/警灯扫过、红蓝交替 |
| `test-board-click.js` | 排行榜射线拾取返回 `board` |
| `test-aimramp.js` / `test-fan-final.js` | 瞄准加速、辅助线扇形 |
| `test-fp*.js` / `test-mobile-*.js` | 第一人称、摆球、D-pad、抽屉 |

跑单个：

```bash
node tmp/test-mobile-modes.js
```

新增功能时**复制一个最接近的脚本**改断言，不要从零写。

## 3. 语法检查

```bash
for f in js/*.js; do node --check "$f" || echo "FAIL $f"; done
```

JSON/数据文件不适用；`js/music/*.js` 也是普通脚本，同样要过 `node --check`。

## 4. 截图

统一输出到 `C:\Users\Administrator\Desktop\Snooker截图\`（用户验收用）。
仓库内 README 用图在 `docs/screenshots/`。

生成 README 图：`tmp/shots-readme-final.js`（hero/atmosphere/mobile/选曲）；
第一人称图用 `tmp/shot-fp-readme-v3.js`（旧脚本的绕台参数已经过时）。

- 用 `deviceScaleFactor: 2/3` + `locator('#canvasFit').boundingBox()` **裁掉
  页面黑边**；不要整页 1440×900 直接塞进 Markdown。
- 当前比例（已压到适合 README 的宽度）：
  - `hero.png` / `first-person.png` / `atmosphere.png`：1800×935（1.93:1）
  - `mobile-landscape.png`：1600×739（2.16:1）
  - `desktop-2d.png`：1600×832（1.92:1）
  - `song-menu.png`：720×1224（0.59:1，仅文档内小图）
  - `3d-orbit-demo.gif`：820 宽，约 3.1MB
- README 只放 5 张图 + 1 个 GIF；不要把所有截图都塞进去。

生成 GIF：`tmp/make-orbit-gif-final.js` 输出 `tmp/gif-orbit-final/*.jpg`，
再：

```bash
ffmpeg -y -framerate 8 -i tmp/gif-orbit-final/f%03d.jpg \
  -vf "scale=820:-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=80[p];[s1][p]paletteuse=dither=bayer" \
  -loop 0 docs/screenshots/3d-orbit-demo.gif
```

GIF 超过 4MB 就降宽度/颜色，不要把 6MB 的文件提交进仓库。

## 4b. 发到手机测试

手机用 USB 连接、开启 ADB 时：

```bash
mkdir -p dist/mobile-test
cp index.html dist/mobile-test/
cp -r css js vendor dist/mobile-test/
MSYS2_ARG_CONV_EXCL='*' adb shell mkdir -p /sdcard/Download/SnookerAI147
MSYS2_ARG_CONV_EXCL='*' adb push dist/mobile-test/. /sdcard/Download/SnookerAI147/
```

`dist/` 已在 `.gitignore`；只推运行文件，不推 docs/tmp/backup。

## 5. README / 文档更新检查

- README 只保留：一句话介绍、Hero 图、亮点、视角/氛围/手机三张图、GIF、
  运行、常用操作、文档索引、音乐来源、License。
- 控制表/技术细节放 `docs/08` 等；README 不展开。
- 行为/接口变化同步：
  - `README.md` + `README.zh-CN.md`
  - `CHANGELOG.md` + `CHANGELOG.zh-CN.md`
  - `docs/01`–`11`（至少相关章节）
  - `docs/ai/*`（代码地图/recipe/坑）
- 项目说明主存储是 Obsidian：
  `C:\Users\Administrator\Documents\Obsidian\zxw_obsidian\ai\`
  索引 `AI项目索引.md`、`README详细索引.md` 永远保持一行指针。

## 6. 发布前清单

### 代码

- [ ] 所有 `js/*.js` `node --check` 通过。
- [ ] `?selftest=1` 自检通过（改物理/规则/AI 必跑）。
- [ ] 无调试 `console.log`、无临时 UI、无注释掉的死代码。
- [ ] 新文件都加进 `index.html`（尤其 `js/music/*.js` 在 `bgm.js` 之前）。

### 运行

- [ ] `file://` 双击 `index.html` 能玩（字体、音频、3D、Worker）。
- [ ] 桌面 2D / 3D 顶视 / Orbit / 第一人称。
- [ ] 手机横屏 / 竖屏：顶视、Orbit、FP、摆球、D-pad、选曲、日历。
- [ ] 声音：首次点击解锁；切曲、静音、环境声不报错。
- [ ] 连续 reset 3 次，随机家具不穿模、不累积、不泄漏。

### 视觉

- [ ] README 图是当前版本，裁掉黑边，比例正常。
- [ ] GIF < 4MB，循环无跳帧。
- [ ] 窗/光柱/窗帘/钢琴/随机家具在默认轨道机可见。
- [ ] 手机 UI 不遮挡球台（除短暂提示/弹层）。

### 文档

- [ ] README 双语同步。
- [ ] CHANGELOG 双语同步。
- [ ] `docs/ai` 的“现状/坑”与新代码一致。

## 7. 备份与 Git

- 没有版本控制的项目，改前复制到 `backup/<日期>-<主题>/`。
- `.git` 已于 2026-12-09 从远端接回，远端 main 以 `git log -1` 为准。发布前先 `git status`；`backup/`、`dist/`、`tmp/`、`index.original.html`、`screenshot.jpg` 已在 `.gitignore`。
- 不自动 push，除非用户明确要求。

## 8. 文件大小 / 资源

- `docs/screenshots/` 控制在 ~10MB 内；GIF 是最大头。
- `js/music/*.js` 是纯文本，9 首完整曲约 170KB；不要改成音频文件。
- 不引入外部模型/图片/字体文件；字体已 base64 内嵌。
