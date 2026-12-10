# 03 音频与 BGM

## 1. 约束

- 不发布任何音频文件；全部用 Web Audio 实时合成。
- 浏览器要求 AudioContext 在真实用户手势里 `resume()`。项目在
  `main.js` 挂了 window 级一次性 `pointerdown/keydown → SNK.bgm.resume()`。
- 音频上下文/总线都在 `js/bgm.js` 的 IIFE 里，不暴露内部节点，只暴露
  `SNK.bgm` API。

## 2. 文件与加载顺序

```text
js/bgm.js                 引擎：总线、SFX、环境声、BGM 调度
js/music/nocturne.js      原创曲目（bars 格式）
js/music/waltz.js
js/music/rain.js
js/music/after-hours.js
js/music/blue-hour.js
js/music/blue-danube.js   完整公有领域（events 格式，MIDI 转写）
js/music/fur-elise.js
js/music/ode.js
js/music/canon.js
js/music/gymnopedie.js
js/music/chopin-nocturne.js
js/music/clair-de-lune.js
js/music/moonlight.js
js/music/entertainer.js
js/music/gymnopedie-2.js
js/music/gymnopedie-3.js
js/music/gnossienne-2.js
js/music/gnossienne-3.js
js/music/chopin-nocturne-op9-no1.js
```

`index.html` 里所有 `js/music/*.js` 必须排在 `js/bgm.js` **之前**。
每个文件只做：

```js
(function (SNK) {
  'use strict';
  if (!SNK) return;
  (SNK.MUSIC_TRACKS = SNK.MUSIC_TRACKS || []).push({ /* 曲目 */ });
})(window.SNK = window.SNK || {});
```

`bgm.js` 加载时执行 `const SHEET_TRACKS = (SNK.MUSIC_TRACKS || []).slice();`。
之后再 push 的文件不会被看到。

## 3. 总线

```text
master ← musicBus（BGM）
       ← ambBus（环境声）
       ← sfxBus → sfxLp（9kHz 低通）→ master
                         └→ sfxVerbSend → sfxVerb（0.16s 程序卷积）→ master
```

- `S = { on, music, vol, musicVol, ambVol, ambOn, playMode, amb:{city,chatter,cars,horns,sirens} }`，
  持久化在 `localStorage['snk.audio.v2']`；旧存档缺字段时用默认值。
- 默认 `ambVol=0.65`（比旧版环境声低 35%），音乐/环境各有独立音量。
- `duck(on)` 在弹窗/结算时压低音乐；`setEnabled` / `setMusicEnabled` /
  `setVolume` / `setMusicVolume` / `setAmbVolume` / `setAmbEnabled` /
  `setAmbientFlag` 会 `refreshBusLevels()` 并 `notify()`。
- `playMode`：`loop`（单曲循环）/`seq`（顺序）/`shuffle`（随机）。
  完整 MIDI 在 `eventsTick` 一轮结束时切歌；写谱/爵士按小节数计一轮。
- 环境单次事件按 `amb` 开关过滤；关警笛后 `windowEvent('siren')` 也不会触发，
  所以红蓝警灯一起消失。
- SFX：`sfxCue`、`sfxBall`、`sfxCushion`、`sfxPot`，由 `main.js` 的
  `strike`/碰撞/落袋事件调用。碰撞用 `queueHits()` 合批，避免一杆几十个声音。

## 4. BGM 三种格式

### 4.1 程序爵士（`trackId === 'jazz'`）

- 不走曲目文件；`scheduleStep(step, when)` 实时生成 8 小节爵士三重奏。
- `BPM=92`，`STEPS=64`（8 小节 × 8 个八分音符），swing 把奇数八分延后
  1/10 拍；钢琴 comping + walking bass + ride/brush。
- 这是默认曲目，也是唯一“无限不重复”的曲目。

### 4.2 写谱曲目（`bars`）

```js
{
  id: 'waltz', name: { en: 'Closing Time Waltz', zh: '打烊圆舞曲' },
  bpm: 104, beats: 3, style: 'waltz', brushes: true,
  bars: [
    { bass: 'C2', chord: ['C4','E4','G4'],
      mel: [['G4', 0, 1], ['E4', 1, 1], ['C5', 2, 1]] },
  ],
}
```

- `bass`：每小节第一拍的低音；`beats` 是每小节拍数。
- `chord`：和弦音，按 `style` 自动伴奏：
  - `arp`：8 个八分音符分解（可用 `arp:[0,1,2,1,...]` 覆盖）。
  - `block`：整小节柱式和弦。
  - `waltz`：第 2、3 拍和弦（3/4 拍）。
  - `stride`：第 1/3 拍和弦 + 第 2 拍低音（4/4 拉格泰姆/爵士）。
- `mel`：`[音名, 起始拍, 时值拍, 音量?]`，音名如 `'C4'`、`'F#5'`、`'Bb2'`。
- `brushes:true` 时每小节加刷鼓。
- 调度：`scheduleSheetBar(track, bar, when)`，`sheetTick()` 提前 0.35s 排下一小节，
  `sheetBar` 循环整曲。

### 4.3 完整 MIDI 事件（`unit:'ms'`）

```js
{
  id: 'moonlight', name: { en: 'Moonlight Sonata', zh: '月光奏鸣曲（第一乐章）' },
  bpm: 60, unit: 'ms', credit: 'Beethoven · public domain',
  events: [midi, startMs, durMs, velocity, ...],  // 扁平数组，每 4 个一组
}
```

- `eventsTick(track)` 按 `evAnchor + startMs/1000` 排事件，提前 0.55s；
  曲终后停 2s 从头循环。
- 音量映射：`gain = 0.006 + velocity/127*0.020`。
- 时值夹在 0.08–4.5s，避免极端长音。
- 这些文件由 `tmp/midi2js.py` + `tmp/gen_tracks.py` 从公有领域 MIDI 生成：
  解析 tempo map → 绝对毫秒 → 去重 → 写 `events` 扁平数组。
  （`tmp/` 是开发临时目录；要长期保留转换工具就把它挪到 `tools/`。）

## 5. `SNK.bgm` API

```js
SNK.bgm.init(); resume();
SNK.bgm.enabled(); musicEnabled();
SNK.bgm.setEnabled(on); setMusicEnabled(on); setVolume(0..1); duck(on);
SNK.bgm.tracks();       // [{id,name,credit,events|bars,...}]
SNK.bgm.track();        // 当前 id
SNK.bgm.trackInfo();    // 当前曲目对象
SNK.bgm.setTrack(id);   // 立即切换并持久化到 localStorage['snk.bgm.track']
SNK.bgm.nextTrack();    // 循环下一首（菜单外/测试用）
SNK.bgm.ambientActive();
SNK.bgm.cueHit(power); shot(ev); celebrate(kind);
```

- `setTrack()` 会重置 `musicStep/nextStepTime/sheetBar/sheetNextTime/evIdx/evAnchor`，
  旧曲已排的音符自然衰减，不会硬切。
- 切换后 `startMusic()` 只在 `ctx` 已存在时启动；页面首次点击仍要靠
  `resume()` 解锁。

## 6. 加一首 BGM

1. 在 `js/music/` 新建 `my-song.js`，按上面的 IIFE 模板 push 一个对象。
2. 在 `index.html` 的 `bgm.js` 之前加 `<script src="js/music/my-song.js"></script>`。
3. 写谱曲目：填 `bpm/beats/style/bars`；旋律用音名+拍位。
4. 完整曲目：准备公有领域 MIDI，用 `tmp/midi2js.py` 解析，再生成
   `unit:'ms'` 的 `events` 文件；确认来源/许可，把 `credit` 写进 track。
5. 刷新页面，点 3D 钢琴 → 菜单应出现新曲目；选中后听 15s 确认无爆音/静音。

**注意**：
- `events` 是扁平的四元组，不是对象数组；长度必须能被 4 整除。
- 曲目 id 必须唯一，且不要用已经删除的旧 id（localStorage 可能还存着）。
- 写谱的拍位是“拍”，不是毫秒；`unit:'ms'` 的才是毫秒。
- 不要把音频文件塞进 `js/music/`——那不是这个项目的做法。

## 7. 环境声与 3D 同步

`playAmbientOneShot()` 按当前氛围抽事件：

| 氛围 | 事件 |
|---|---|
| `day` | 鸟 / 人声 / 车流 / 短喇叭 |
| `night` | 虫鸣 / 鸟 / 人声 / 车流 / 警笛 |
| 其它（含 evening） | 长喇叭 / 车流 / 双音 / 气喇叭 / 警笛 / 人声 |

每个事件同时调用：

```js
SNK.render3d.windowEvent(kind, pan);
```

`render3d.windowEvent()` 会画窗外车/人/鸟剪影，并在 `evening/night` 触发
`spawnHeadlight(siren, pan)`（26–60s 冷却）。这样**声音和灯光是同一个事件**，
不会出现“有喇叭没车灯”。调试可直接调 `SNK.render3d.windowEvent('car', -1)`。

### 7.1 音色要点（2026-12 改）

- 钢琴 `pianoNote()`：5 个正弦谐波，比例 1/2.003/3.008/4.017/5.031
  （轻微非谐性），每个谐波独立衰减；力度同时改音量与低通亮度。
  别再改回“两个三角波”，那会变成电钢琴。
- 轿车喇叭 `hornVoice()`：约 390–460Hz + 1.26 倍（大三度）双音，
  各带 1/2/3 次谐波；20ms 起音、尾部 1.5% 下滑；远处用 900Hz 低通。
- 警笛 `synthSiren()`：60% 走双音 hi-lo（660/880Hz 交替），40% 走慢滑音；
  两种都保留，别再删成单一版本。
- 击球 `sfxBall()`：参考公开台球录音，最终取约 1.45–1.80kHz 模态
  （2.4kHz 以上太薄）+ 92–420Hz 低频“力道”层 + 3–7kHz 接触瞬态；
  整体增益比上一版降低约 25%，`vol/rate` 仍由碰撞速度决定。
- 环境事件有逐项开关：`city/chatter/cars/horns/sirens`。关掉某一类后
  该事件不排、不触发对应窗景/车灯。

## 8. 已知限制 / 坑

- 没有音频文件，所以不要指望“换一首 mp3”就能改 BGM。
- 完整曲目是钢琴事件，不区分左右手/踏板；密集曲目（演艺人 2600+ 音符）
  会创建很多振荡器，手机上音质/性能不如桌面。
- `AudioContext` 不 resume 时一切静音，但 UI 看起来正常；先检查
  `SNK.bgm.unlocked()` / `audible()`。
- `trackId` 校验只认 `TRACK_IDS`（加载时快照）；删曲目后旧 localStorage
  会回退到 `jazz`。
- 不要在 `bgm.js` 里 `import` 曲目文件；`file://` 不支持 ES Module。
