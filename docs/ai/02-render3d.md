# 02 render3d.js 维护指南

`js/render3d.js` 约 6000 行，是项目最大的文件。它只做渲染和 3D 交互，**不碰规则、
比分、AI 决策**。规则/状态全部在 `main.js`，通过 `render(view)` 的 `view` 对象传进来。

## 1. 坐标系与常量

```js
const W = C.W, H = C.H;     // 逻辑画布 1416 × 736
function X(x) { return x - W / 2; }   // 游戏 x → three 世界 x
function Z(y) { return y - H / 2; }   // 游戏 y → three 世界 z
```

- 台面中心是 `(0,0,0)`，台呢在 `y = 0`。
- `FLOOR_Y = -365`，`CEIL_Y = FLOOR_Y + 1750`。
- 房间半宽 `WALL_HX = 3100`，半深 `2600`。
- 1 场景 px ≈ 2.62 mm（`C.SCALE ≈ 0.381 px/mm`）。
- 窗的共用尺寸：`WIN_FRAME / WIN_HALF_Z / WIN_Y0 / WIN_Y1`。
  **墙洞、玻璃、窗帘、光柱都从这里取**，改窗位置只改这四个常量，不要
  在 `buildWalls` 里另写一份魔数。

## 2. 场景组

| 组 | 内容 | 可见性 |
|---|---|---|
| `roomRoot` | 除灯光外的整个房间（墙、家具、窗户、钢琴…） | 顶视正交时隐藏 |
| `cafeRoot` | 每局随机重建的咖啡区（桌/椅/杯瓶/烟缸） | 属于 `roomRoot` |
| `lightShafts` | 2×2 窗格阳光光柱 | 跟随氛围 |
| `headlight`（临时 Group） | 车灯/警灯扫过的光束 | 事件期间 |
| `motes` / `bokeh` | 浮尘 Points / 光斑 Sprite | 画质控制 |
| `curtainMats` | 窗帘 shader uniforms | — |

`init()` 末尾把 `scene.children` 中除灯光外的对象搬进 `roomRoot`。
**新增常驻房间物件要加在 `buildRoom()` 里**，这样会自动进 `roomRoot`，
顶视时不会挡台。临时物件（车灯）自己 `(roomRoot || scene).add()`。

## 3. 相机

| 相机 | 用途 |
|---|---|
| `camOrtho` | 2D/3D 顶视，正交，`position (0,1400,0)` |
| `camPersp` | 3D 环绕；`orb` 用 az/pol/dist/target 阻尼 |
| `camFP` | 第一人称；`fpMode` 状态机（aim/rise/track/free/return） |
| `camShot` / `camBlend` | 出杆/观战镜头插值 |

关键函数：

- `updateOrb(dt)`：把 `orb.cur` 逼近 `orb.tgt`，算 `camPersp.position`。
- `updateFirstPerson(dt, view)`：第一人称状态机。
  - `aim`：白球后方 45cm（架杆 75cm），眼高 1.10m；`fpLookYaw/fpLookLift`
    让玩家原地转头/升降，出杆角不变，松手弹回。
  - 击球后 `rise`：0.62s 内原地升到 2.00m，X/Z 与朝向不动。
  - `track`：球在动时相机位置/高度固定，只转 yaw/pitch，把母球留在
    画面中央 70%（`FP_TRACK_X/Y`，带 0.52 回滞）。
  - `free`：停球后原地自由环视；此时按方向键/拖动 `Fine` 会进入
    `fpOrbitMode`，绕球台转（左右）和升降（上下），半径/方位取当前机位，先不跳。
  - `return`：下一杆 0.42s 降回瞄准位。
  - 灵敏度 `FP_SENS=0.011`（旧版 0.0055 的两倍），`FP_VERT=1.8`。
- `firstPersonLookStart/Move/End/Toggle`：瞄准时原地看；手机按住 Fine 拖动，
  电脑 `B` 切换。`firstPersonOrbit/Zoom/Azimuth/Elevate` 保留给自由环视。
- `clampCameraToRoom(cam)`：**相机碰撞球**。墙、地板、吧台盒、钢琴圆柱、
  `cafeColliders` 圆桌；天花板**故意不封顶**，因为竖屏全屏俯拍需要相机在屋顶上方。
  改它时注意先推家具、再夹墙，否则会被推回墙外。
- `portraitWide` / `tunePortraitCamera`：竖屏全屏时放宽 FOV、拉远、下调投影矩阵。

**坑**：`pickTable()` 必须用 `camFP`（第一人称）或 `camBlend`（镜头混合期），
不能用 `camPersp`，否则第一人称摆球/点击会偏。

## 4. 球台与球（不要随便动）

- `buildTable()`、`buildCue()`、`buildHelpers()`。
- 球体位置由 `main.js` 驱动，`render3d` 只同步 mesh；球面反射靠
  `scene.environment`（见第 9 节）。
- 球杆/架杆真实比例：球杆约 145cm，架杆约 145cm，架杆头是 X 形黄铜。
- 辅助线/扇形是场景几何，不是 2D 叠加：`fadeRibbonGeometry`、`updateFan`，
  画在台面平面 `y≈0.5`，球体 `depthTest` 会遮住它。

## 5. 房间装修

`buildRoom()` 调用顺序：

```text
地板/地毯/桌腿 → buildSideFurniture（吧台/吧凳/植物/固定装饰）
→ buildCafeSet（随机休闲区）→ buildPiano
→ buildWalls（墙/画/钟/排行榜/飞镖盘/挂历）
→ buildWindow → buildCurtains → buildLightShafts → buildMotes → buildBokeh
→ 三盏吊灯 → buildDust
```

- 吧台在 `+Z`（z≈1650），固定不动。
- 墙：`+X` 有画/时钟/排行榜/飞镖盘/挂历；`-X` 是窗；`+Z` 是吧台；
  `-Z` 有画。
- 固定装饰函数：`buildWallArt`、`buildCueRack`、`buildSconces`、
  `buildNeon`、`makeClock`、`makeLeaderboard`、`makeDartboard`、`makeCalendar`。

## 6. 窗外世界与窗

`buildWindow()`：

- 窗洞在 `-X` 墙，`WIN_Y0..WIN_Y1`，2×2 玻璃格，十字中梃。
- 玻璃是 `PlaneGeometry(ww, wh)` + `MeshBasicMaterial`，贴 `windowTex`。
- `drawWindowTexture(now)` 每 55–140ms 重画（按画质）：
  天空/太阳月亮/星/楼/树/车/人/鸟 → 整张模糊 → 切成马赛克玻璃砖 →
  砖缝 + 反光条。
- `windowMood()`：`ambName==='auto'` 时用 `autoApplied/autoPreset()`，
  否则用当前预设。
- `windowEvent(kind, pan)`：由 `bgm.js` 的环境声调用，`kind` 是
  `car` / `person` / `bird` / `siren`；`pan=0` 时随机方向。
  同时触发 `spawnHeadlight()`（傍晚/夜里）。
- 窗外运动速度刻意很慢：车 0.03–0.048/s、人 0.006–0.01/s、鸟 0.016–0.028/s。
  改快会像闪烁。

**坑**：窗的位置以前偏高，默认轨道机看不到；现在 `WIN_Y0 = FLOOR_Y+380`，
`WIN_Y1 = WIN_Y0+560`。如果上调窗，先检查默认 3D 轨道和竖屏构图。

## 7. 阳光光柱

- 不是圆锥！`buildLightShafts()` 建 4 个**窗格平行棱柱**：每个窗格一个
  `makeBeamGeometry(pane, dir, len)`，入口截面严格等于窗格。
- `updateShafts()` 每帧按 `AMBIENCE[eff].sunPos/sun` 算方向、长度、颜色、透明度。
  `match` 预设太阳在 `+X`，会镜像到 `-X`（光必须从窗进来）。
- 低画质显示 2 束，中 3，高 4。
- 修改时注意：棱柱的 8 个顶点在窗平面，远端 = 近端 + `dir*len`；
  截面不能收成点——用户明确要求“入射大小和窗口一致”。

## 8. 车灯 / 警灯

- `windowEvent('car'|'siren')` → `spawnHeadlight(siren, pan)`。
- 两束棱柱 `carBeamGeo()` 从窗高度射入，`-X` 墙前 `x=-WALL_HX+54`，
  沿 `+X` 向房间内，`z` 从 ±980 扫到 ∓980；`group.rotation.y` 轻微摆动模拟转弯。
- 非警灯颜色：暖白 / 黄 / 淡蓝随机；警灯红/蓝以约 0.57s 周期交替，
  `PointLight` 跟着闪。
- 26–60s 冷却（`nextHeadlightAt`），只在 `evening`/`night` 生成。
- 车灯 Group 加进 `roomRoot`，顶视时随房间隐藏；结束要 `parent.remove` 再
  `disposeGroup`。

## 9. HDR / 环境反射

`init()`：

```js
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
buildEnvironment();   // PMREMGenerator.fromEquirectangular
```

- `buildEnvironment()` 画一张 1024×512 等距柱状图：窗亮块 + 三盏吊灯暖光 +
  地面反光，再压暗 55%，只当反射/IBL 用。
- `scene.environment` 让 `MeshStandardMaterial`（球、酒杯、钢琴漆面、黄铜）
  有高光反射。
- 吊灯灯泡用 `MeshBasicMaterial` 的 >1 颜色（`2.4,2.1,1.7`）喂 ACES；
  蜡烛火苗用暖色 `MeshBasicMaterial`，亮度靠颜色本身，不走 emissive。
- 项目没有 `EffectComposer`/`UnrealBloomPass`（three r149 vendor 只有核心库）。
  想加 bloom 必须自己实现后处理或引入 addon，会破坏零依赖约束；先问需求。

## 10. 随机休闲区

`buildCafeSet()` 在 `buildRoom()` 和每次 `redealDecor()` 时调用。

- 先 `disposeGroup(cafeRoot)` + `cafeRoot.clear()`，移除旧花瓶的 interactable；
  再按 `Date.now()` 重新播种 `cafeSeed`。
- 三张桌子的区域 `zones`：
  - 左：x −2200..−1480, z −1100..1020
  - 右：x 1480..2200, z −1100..1020
  - 后：x −820..820, z 800..900
- 每张桌 2–3 把椅子，半径 252；最多一把倒地（旋转 z≈1.32，抬高 108）。
- 桌面 4 个角度槽 `slotA[0..3]`，`used[]` 防重复：
  盘（果盘/意面/牛排）占 0 号；花瓶只在无盘的桌上；酒杯/酒瓶/烟灰缸
  从剩余槽取。酒液高度、雪茄点燃/长度、瓶色随机。
- 地上有 55% 概率一个倒下的空瓶（避开椅子角度）。
- `cafeColliders` 记录桌面圆（r=205），供相机碰撞用；重建时清空。
- 吧台上也补随机杯瓶/烟灰缸（`x=-1020/-930/1080/1180` 附近）。
- **桌椅高度**：每张圆桌 `topY 295–329`，每把椅子 `seatH 166–214`；
  桌面物件必须用 `table.userData.topY + 9.7`，不能写死 310。
- **后吧台酒架**：`buildSideFurniture()` 只记录 `barShelfSpec`；真正的
  瓶/杯/水果/横倒瓶由 `buildBarProps()` 每局重建。它用的是**共享**
  geometry/material，清空时只能 `barPropRoot.clear()`，绝不能
  `disposeGroup`，否则下一局瓶子全黑/消失。
- **墙面挂画**：`buildWallArt()` 每局随机 5–9 幅，9 种程序化纹理
  （147、LATE SESSION、规则牌、报纸、黑白照片、球杆广告、赛程、包豪斯、
  星空）。固定钟/日历/门/飞镖只建一次（`wallExtrasBuilt`），不能跟着重刷。
- **壁灯/吧台灯**：用向下的 SpotLight（不是 PointLight）+ additive 光斑；
  吊灯灯罩加了顶盖，光不会打到天花板上。低画质仍保留，只是别再加更多灯。
- **相机/灯碰撞**：`lampColliders` 记录三盏吊灯的球体（r=380），
  `updateLampOcclusion(lastRenderCamera)` 每帧隐藏相机附近那盏灯的可见部分；
  SpotLight 不隐藏，所以台面照度不变。
- **蜡烛**：`makeCandle()` 每局随机放在 0–2 张桌上，火苗在 `candleFlames`，
  微光在 `flickerLights`；重建时两者都要清旧的（`candle:true` 标记）。

**加新小物件**：
1. 在 `buildCafeSet` 内写 `makeXxx()`，返回 Group，原点在底部；
2. 选槽/半径，保证与相邻物件半径和 < 圆心距；
3. 加进 `table` 或 `cafeRoot`；
4. 如果要点击，`registerInteractable(group,'xxx')` 并在 `main.js` 的
   `pokeObject` 分支里处理。
5. 不要创建每帧 new 的材质；重建时 `disposeGroup` 会统一释放。

## 11. 立式钢琴

- `buildPiano()`：真实 1500×1200×600mm → 572×457×229 px，
  靠 `-X` 墙、窗与挂画之间（z ≈ −2150），正面朝 `+X`。
- 琴键：白键贴图 `pianoKeysTexture()`；黑键用 `InstancedMesh` 一排。
- 谱架/乐谱/琴凳/踏瓣都是基本几何。
- `registerInteractable(g,'piano')`；`pokeObject()` 对 `piano` **不播放晃动**，
  直接返回字符串，`main.js` 打开 `#songOverlay`。
- 改位置时注意不要穿窗、不要压挂画、不要挡相机；相机把钢琴当半径 260 的圆柱。

## 12. 挂历 / 挂钟 / 排行榜

- `makeClock(x,y,z,ry)` 每 256×256 画布画表盘，`clockFace` 每秒重画（在
  `updateAmbient`/`updateClock` 附近，grep `clockFace`）。
- `makeCalendar(...)` 读浏览器 `new Date()` 画当月网格，今天用红圈；
  `registerInteractable(grp,'calendar')`。
- `makeLeaderboard(...)` 画布由 `setLeaderboard(entries,title)` 更新；
  `registerInteractable(...,'board')`。
- `main.js` 的 `pokeObject` 分支：
  - `board` → `openBoard(null)`
  - `piano` → `openSoundMenu('music')`（选曲 + 音乐音量/播放模式）
  - `window` → `openSoundMenu('amb')`（环境声逐项开关）
  - `rack` → `openSetupMenu()`（项目 + 双方选手）
  - `calendar` / `clock` → `openCalendar()`
  - `vase` / `glass` / `lamp` / `bottle` / `fruit` / `dish` / `ashtray` /
    `candle` → 轻微晃动动画
  - `board`/`piano`/`window`/`rack` 不晃，`pokeObject` 直接返回。
  - 第一人称自由环视下也走同一套 `pokeObject`（相机用 `camFP`）；
    `_camera()` 会返回 `camFP` 供测试投影。
  - 重建 `cafeRoot` / `barPropRoot` 前必须 `pruneInteractables(root)`，
    否则射线会命中已删除的旧酒杯。

## 13. 画质

`qualityName`：`auto|low|medium|high`。`applyQuality()` 控制：

- 阴影贴图尺寸、DPR、浮尘数量、光柱数量、光斑数量、马赛克行列数。
- `autoQuality()` 在手机上**一律 low**（按 `html.mobile` 判断，不检测硬件）。
- 低画质仍保留 2 束光柱/5 个光斑，房间不能“空掉”。

性能现状：桌面/手机 headless 约 33–60fps，draw calls ≈ 450（随机家具是
主要来源）。再加大批物件时优先合并/实例化；不要每帧重建几何。

## 14. 常见错误

- **窗看不见**：窗在相机视锥上方 / 被墙盒遮挡 / 平面背面剔除。
  先投影 `new THREE.Vector3(-3092, cy, 0).project(cam)` 看 NDC y。
- **光柱从宽变窄**：圆锥尖放反了。入口必须在窗格，不是台面。
- **相机穿墙/穿家具**：确认 `clampCameraToRoom` 在 `lookAt` 之前调用。
- **竖屏构图被压坏**：不要把相机 y 封在天花板以下；竖屏需要屋顶上方俯拍。
- **窗帘像平板**：贴图褶皱 + 顶点正弦两层都要有；腰部 `k≈0.42`。
- **窗帘穿窗框**：窗框盒体占 `wx .. wx+90`；窗帘必须在 `wx+105`，
  横向中心 `±(ww/2+185)`，别再写回 `+58/+95`。
- **酒杯液体穿模**：液面只画在杯肚 y≈60 往上；酒瓶液面 < 34（瓶肩以下）。
- **随机家具重叠**：新物件必须走槽位/半径检查，不要直接随机 x/z。
- **重建后材质泄漏**：`redealDecor` 里必须 `disposeGroup` 再 `clear`。
