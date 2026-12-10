// ================================================================
//  render3d.js — 俯视正交 3D 渲染（three.js）
//
//  为什么是"俯视正交"而不是透视：
//    · 透视相机会让鼠标坐标 → 台面坐标的映射变成非线性，瞄准会飘；
//    · 正交 + 正上方俯视时，屏幕坐标 = 台面坐标（只差一个平移），
//      主循环里那套 cpos() 一个字都不用改。
//  3D 感来自：球体的真实光照与高光、方向光投下的真实阴影、
//            台呢的织纹、库边/木框的高度差。不做透视，视野更直观。
//
//  台面坐标 → three 坐标：  X = x - W/2,  Z = y - H/2,  Y = 高度
// ================================================================
(function (SNK) {
  'use strict';

  if (typeof THREE === 'undefined') {
    // 没加载到 three.js（比如 vendor 目录丢了）→ 优雅退化回 2D
  SNK.render3d = {
      available: function () { return false; },
      on: false,
      render: function () {},
      // 观战 API 在无 3D 时全部是空操作，主循环可以无脑调用
      setSpectate: function () {},
      spectating: function () { return false; },
      setOrbit: function () {},
      orbitActive: function () { return false; },
      orbitDrag: function () {}, orbitPan: function () {}, orbitZoom: function () {},
      orbitReset: function () {}, orbitNudge: function () {},
      pickTable: function () { return null; },
      notifyActivity: function () {}, resetView: function () {},
      setAmbience: function () {}, ambience: function () { return 'match'; },
      onAmbience: function () {},
    };
    return;
  }

  // ---- 颜色管理（three r149 的写法）----
  // 旧代码只设了 renderer.outputEncoding = sRGBEncoding，但没有开色彩管理：
  // 材质里的 0x08401f 被当成**线性值**，输出时再做一次 sRGB 编码，
  // 于是台呢从深墨绿被抬成中等草绿 —— 这正是"3D 桌布颜色很奇怪"的根因。
  // 开启后 setHex/setStyle 会把 sRGB 输入转进线性工作空间，再经 outputEncoding
  // 转回 sRGB，屏幕颜色与色号一致。所有颜色必须在这行之后创建。
  if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;

  const C = SNK;
  const W = C.W, H = C.H;
  const BALL_R = C.BALL_R;
  const CUSHION_H = 14;        // 库边鼻高（约 37mm，真实值）
  const RAIL_W = 12;           // 木框宽度（我们 28px 的库边带里，外侧 12px 是木头）

  let renderer = null, scene = null;
  let roomRoot = null;                  // 房间几何组：俯视正交时整组隐藏
  let cafeRoot = null;                  // 休闲区：每局随机重建
  // 画质只调“渲染开销”：像素比、阴影贴图、环境粒子。
  // 球和球桌的几何/材质不降级，始终保留高精度。
  let qualityName = 'auto';
  let qualityDust = true;
  // 两台相机、两套用途，永远只渲染其中一台：
  //   camOrtho  —— 正上方俯视正交。**手打时唯一使用的相机**：屏幕坐标 == 台面坐标，
  //                cpos() 和所有瞄准换算都建立在它上面，所以它的参数一个字都不能动。
  //   camPersp  —— 观战用的透视相机，由手写轨道控制。
  // 分成两台（而不是一台插值）的意义：透视相机在结构上不可能泄漏到手动模式里。
  let camOrtho = null, camPersp = null;
  let lastRenderCamera = null;       // 给 2D 叠加层做投影用
  let canvasW = W, canvasH = H;
  let mobileWide = false;             // 手机 3D：房间铺满全屏，台面保持大小
  let portraitWide = false;           // 竖屏全屏房间：相机需要额外拉远/上移
  // ---- 第一人称 ----
  let fpOn = false;                  // 用户显式切换的第一人称模式
  let fpWasAim = true;               // 上一帧是否在瞄准位（用于进入/退出环视的过渡）
  let camFP = null;                  // 第一人称专用透视机
  // 第一人称机位状态。旧版 fpOrb 是"绕球台中心公转"，击球后会瞬移+甩头；
  // 现在改成：瞄准位 → 原地升高 → 原地转头跟随母球 → 原地自由环视 → 平滑回位。
  const FP_EYE_AIM = 90;             // 1.10m（台面之上 0.236m）
  const FP_EYE_HIGH = 433;           // 2.00m
  const FP_LOOK_MAX = 1.30;          // 原地看：左右最大 ±74°
  const FP_TRACK_X = 0.70;           // 母球允许的 NDC 边界（画面中央 70%）
  const FP_TRACK_Y = 0.70;
  const FP_TRACK_BACK = 0.52;        // 跟随回滞：回到中央 52% 才停
  let fpMode = 'aim';                // aim | rise | track | free | return
  let fpViewYaw = -Math.PI / 2;
  let fpViewPitch = -0.07;
  let fpRiseT = 0;
  let fpReturnT = 0;
  let fpRiseFromY = FP_EYE_AIM;
  let fpRiseX = 0, fpRiseZ = 0;
  let fpFocus = new THREE.Vector3(0, 0, 0);
  let fpTrackBusy = false;
  let fpOrbitMode = false;           // free 状态下用户主动拖/方向键 → 绕台环视
  let fpLookYaw = 0, fpLookLift = 0, fpLookHeld = false;
  let fpNeedInit = false;
  let fpFov = 52;
  let fpOrb = { az: -Math.PI / 2, r: 1000, elev: 0.37 };   // 兼容旧测试脚本
  let fpSnap = false;
  let cueBackDist = Infinity;        // 白球身后到库边的距离（px），瞄准机位/架杆用
  let cueRestVisible = false;
  let ready = false;

  // ---------- 观战镜头状态机 ----------
  // 只有两个机位，但**什么时候用哪个**是有讲究的：
  //   ortho —— 正上方俯视（正交机）。观战一开始就是这个，每一局重开也回到这里。
  //   persp —— 透视机（斜视）。**只有用户拖动/按 3D Orbit 才进入**；
  //            进入后闲置 60~90 秒才缓慢自转。没有自动切 3D。
  // ⚠ 手打时**永远**是 ortho：屏幕坐标 == 台面坐标是 cpos() 和全部瞄准换算的地基。
  //   透视机只有在 spectating 且用户/巡游要它时才顶上。
  let spectating = false;               // 是否处于观战（两边都是 AI）
  let manualOrbit = false;              // 人类主动进入的轨道视角（第九轮）
  let perspCam = false;                 // 这一帧用不用透视机
  let cineOn = false;                   // 自动巡游中（缓慢自转 + 偶尔跟球）
  let cineFollow = false, cineFollowT = 6;
  let orbDamp = 0.0015;                 // 相机阻尼底数；飞入时临时放慢（见 updateOrb）
  let idleSince = 0;                    // 最近一次用户操作的时刻
  // 自动缓慢旋转只在用户已经进入 3D 轨道后发生。等待 60~90 秒随机，
  // 不固定一分钟，避免每局都在同一时刻“动起来”。
  const CINE_IDLE_MIN = 60000, CINE_IDLE_MAX = 90000;
  let cineDelayMs = CINE_IDLE_MIN + Math.random() * (CINE_IDLE_MAX - CINE_IDLE_MIN);
  function rollCineDelay() {
    cineDelayMs = CINE_IDLE_MIN + Math.random() * (CINE_IDLE_MAX - CINE_IDLE_MIN);
  }
  const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // 三盏吊灯里"看得见的那部分"（吊绳/灯罩/发光面片）各自的 Group。
  // 俯视图下整组隐藏：灯罩罩在台面上方 620px，正交投影上去就是三个大圆，
  // 糊在台呢正中，瞄准都看不清。观战（透视）时再放出来。
  // 灯的 SpotLight 不在这里面 —— 它挂在外层 Group 上，见 buildLamp 的注释。
  const lampVis = [];
  const lampColliders = [];            // { x, y, z, r } 相机靠近灯罩时隐藏整盏灯
  let lampVisOn = true;                 // 当前可见状态，只在变化时改（每帧赋值也行，但不必要）

  // ---------- 环境动态元素（第十三轮）----------
  // 这三组东西只做"活气"：吊灯轻摆、暖光微闪、空气里的灰尘。
  // 全部是振幅极小的低频运动，不会干扰瞄准和物理。
  const lampSway = [];                  // { g, phase } 吊灯外层 Group
  const lampBase = [];                  // 三盏吊灯的基准强度（氛围预设写入）
  const flickerLights = [];             // { light, base, phase, amp } 酒吧灯 / 壁灯
  let neonSign = null, neonLight = null, neonBase = 0.22;
  let dust = null, dustData = null;
  let clockFace = null;                 // 会走的挂钟：canvas + texture + 上次秒数
  let leaderboardMesh = null, leaderboardCanvas = null, leaderboardTex = null;
  let leaderboardEntries = [];
  const ceilingVis = [];                // 天花横梁：俯视正交下会压在台面上，必须藏

  // ---------- 生活细节（第十四轮）----------
  // 只加"低频、极小幅度"的东西：植物叶片摆动、蜡烛火苗/青烟、偶尔飞过的苍蝇。
  // 它们全部收进 ceilingVis 的父组：俯视正交时隐藏，避免干扰瞄准。
  const plantBlades = [];               // { m, baseX, baseZ, phase, amp }
  const candleFlames = [];              // { m, baseY, phase }
  const smokePuffs = [];                // { s, baseX, baseY, baseZ, phase, dur, drift }
  let flyRoot = null, flyGroup = null, flyWings = [];
  let dZone = null;                     // 开球摆球时高亮的 D 区
  let tutorialRing = null;              // 教学：目标圈（3D 台面上的黄圈）
  let planRoot = null;                  // 规划：3D 目标圈/点/轨迹
  let planTargetRing = null, planObjRing = null, planCueRing = null;
  let planCueLine = null, planTargetLine = null;
  let planSolutionRef = null;
  const chalkMeshes = [];               // 库边粉块：{group, top}
  const chalkMatCache = {};
  let chalkBaseMat = null;
  // 3D 可点击物件：酒杯 / 吊灯 / 花瓶。只做轻微晃动，不影响物理。
  const interactables = [];
  const pokeAnims = [];

  // ---------- 球桌细节：包金、袋口铜圈、回球轨道 ----------
  let returnRoot = null;
  let returnTrayX = 0;
  let returnGeom = null;               // 轨道/斜槽/动画共用的一套几何参数
  const returnBalls = [];               // 回球动画用的小球池
  const returnAnims = [];
  const potSeen = [];                   // 每颗球是否已经触发过回球动画
  const lastOn = [];                    // 每颗球最后一次在台上的位置

  // ---------- 轨道相机状态 ----------
  // 球坐标：az 绕 Y 轴方位角、pol 极角（0 = 正上方）、dist 距离。
  // cur 是**实际**值、tgt 是**目标**值，每帧按帧率无关的阻尼逼近（见 render）。
  const ORB_LIMIT = { polMin: 0.10, polMax: 1.35, distMin: 900, distMax: 3400 };
  // 默认轨道机位：比旧版更近、更偏俯视。旧值 pol 1.22 / dist 2350
  // 相机压得太低且退得太远，经常把墙/家具带进画面，球台反而看不清。
  const ORB_DEFAULTS = { az: -1.18, pol: 1.00, dist: 1800, tx: 0, ty: 0, tz: 0 };
  const orb = {
    cur: Object.assign({}, ORB_DEFAULTS),
    tgt: Object.assign({}, ORB_DEFAULTS),
  };
  let lastFrame = 0;                    // 上一帧的时刻，用来算与帧率无关的 dt

  // ---------- 击球者第一视角（偶尔插入，平滑混合） ----------
  // 从当前透视机平滑飞到白球后方、约 170px 高、贴着球杆看出去；
  // 球动起来后镜头跟着球，结束后再平滑退回原来的轨道机位。
  let camShot = null, camBlend = null;
  let lastViewState = '';
  const shotCam = {
    active: false, w: 0, target: 0,
    startedAt: 0, stopAt: 0, stopping: false, lastAt: -1e9,
    followIdx: -1, switched: false,
    dirX: 1, dirZ: 0,
    pos: new THREE.Vector3(),
    look: new THREE.Vector3(),
  };

  // 与帧率无关的帧间隔。掉帧时 dt 变大，阻尼 k 自动变大 —— 手感不随 FPS 变。
  function frameDt() {
    const now = perfNow();
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (!(dt > 0)) dt = 1 / 60;
    return Math.min(dt, 0.1);
  }

  // ---------- 可复用对象 ----------
  const ballMesh = [];         // 按索引复用，球数变化时重建
  const potAnims = [];         // 落袋下坠动画（视觉层，不影响物理）
  const matCache = {};
  // 球滚动：把物理层 wx/wy/wz 转成世界空间四元数增量
  const ballSpinQ = new THREE.Quaternion();
  const ballSpinAxis = new THREE.Vector3();
  let cueGroup = null, cueTilt = null, cueMesh = null, cueTip = null, cueRest = null;
  let ghostMesh = null, cuePulse = null, spinDot = null;
  const ringPool = [];         // "当前目标球"底下的光环

  // 轨迹条带（每次内容变化才重建几何体）
  const aimSlot = { mesh: null }, targetSlot = { mesh: null };
  const fadeSlot = { mesh: null, key: '' }, fanSlot = { mesh: null, key: '' };
  const guideSlots = [];                 // 辅助线模式 3：其余会动的球（按球数复用）
  let aimKey = '', targetKey = '';
  const trailRibbons = [];
  let trailKey = '';

  // ================================================================
  //  小工具
  // ================================================================
  function meshMat(color, rough, metal) {
    const key = color + '|' + rough + '|' + (metal || 0);
    if (!matCache[key]) {
      matCache[key] = new THREE.MeshStandardMaterial({
        color: new THREE.Color(color),
        roughness: rough === undefined ? 0.5 : rough,
        metalness: metal || 0,
      });
    }
    return matCache[key];
  }

  // 8-ball 球面贴图：白底/彩底 + 花色带 + 号码
  const poolMatCache = {};
  function poolBallMat(label) {
    if (poolMatCache[label]) return poolMatCache[label];
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 256;
    const g = cv.getContext('2d');
    const color = C.COL[label] || '#cccccc';
    const stripe = C.isStriped ? C.isStriped(label) : (label.charAt(0) === 't');
    g.fillStyle = stripe ? '#f2f2f2' : color;
    g.fillRect(0, 0, 512, 256);
    if (stripe) {
      g.fillStyle = color;
      g.fillRect(0, 74, 512, 108);
    }
    // 号码白圈（画在两面，球旋转时更容易看到）
    for (const cx of [128, 384]) {
      g.fillStyle = '#f7f7f2';
      g.beginPath(); g.arc(cx, 128, 48, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#141414';
      g.font = 'bold 46px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(C.COL_CN[label] || ''), cx, 130);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    poolMatCache[label] = new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.16, metalness: 0.04,
    });
    return poolMatCache[label];
  }

  // 台呢织纹：一张小噪声贴图重复铺开，近看有颗粒感
  function clothTexture() {
    const s = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, s, s);
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = 235 + Math.random() * 20;
      img.data[i] = n; img.data[i + 1] = n; img.data[i + 2] = n;
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(60, 32);
    // 画布里的像素是 sRGB 色值；不声明的话会被当成线性值二次提亮。
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 木框纹理
  // 木纹贴图。repX/repY 是 repeat 倍数 —— **两种几何要两套值**：
  //   BoxGeometry / LatheGeometry 的 UV 是归一化的 0~1，用默认的 (4,2) 刚好；
  //   ExtrudeGeometry（圆角台身、圆角木框圈）的默认 UV 是**世界坐标原值**
  //   （顶底盖用形状的 x,y，侧面用 x,z），范围 ±708 —— 再乘 4 就等于每个像素
  //   换一次纹理，糊成纯色。所以那两处传 (1/300, 1/300)，一档 300px。
  function woodTexture(repX, repY) {
    const s = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d');
    g.fillStyle = '#a87548';      // 木纹底色。它和材质 color 是**相乘**关系，
                                  // 底色压太暗（原来 #6b4428）再乘一次深棕就糊成黑块
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = 'rgba(0,0,0,' + (0.03 + Math.random() * 0.06) + ')';
      g.lineWidth = 1 + Math.random() * 2.5;
      g.beginPath();
      const yy = Math.random() * s;
      g.moveTo(0, yy);
      for (let x = 0; x <= s; x += 16) g.lineTo(x, yy + Math.sin((x + i * 31) * 0.02) * 4);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX === undefined ? 4 : repX, repY === undefined ? 2 : repY);
    tex.encoding = THREE.sRGBEncoding;   // 同上：木纹是 sRGB 色值，不是线性数据
    return tex;
  }

  // ----------------------------------------------------------------
  //  圆角台身 / 圆角木框圈
  //
  //  2D 那张台面（render.js 的 drawTable）画满整个画布，画布自己有 CSS 圆角，
  //  所以桌角看起来是圆的；3D 里台子是房间里的一个盒子，四个直角全部露在外面 ——
  //  这就是"2D 有圆角、3D 没有"的来源。修法不是在 CSS 上做文章，是把**几何**倒圆。
  // ----------------------------------------------------------------
  // 桌角圆角半径。**和 render.js 的 2D 桌角共用 C.CORNER_R**，
  // 两边画布缓冲与显示尺寸都一样，所以屏幕上就是同一个圆角。
  const TBL_R = C.CORNER_R;

  // 圆角矩形（以原点为中心）。用二次曲线倒角，8 个控制点，够圆了。
  function roundedRect(w, h, r) {
    const x = -w / 2, y = -h / 2;
    const s = new THREE.Shape();
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  // 把形状沿 +Z 挤出 depth，再转成"沿 +Y 挤出"（绕 X 转 -90° → +Z 变成 +Y，
  // 形状的 y 变成世界的 -z，两者都是对称的所以不影响）。
  // UV 不动：ExtrudeGeometry 默认给的就是世界坐标，配 woodTexture(1/300,1/300)。
  function extrudeFlat(shape, depth) {
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth, bevelEnabled: false, curveSegments: 8,
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  // ================================================================
  //  台面搭建
  // ================================================================
  function buildTable() {
    // 库边带的分配（从台面线往外量 C.CUSHION = 28px）：
    //   内 16px = 库边橡胶，外 12px = 木框。
    //   台面线就是 C.L / C.T / C.R / C.B，所以往外 = 坐标变小/变大。
    const BAND = C.CUSHION;
    const CUSH_W = BAND - RAIL_W;      // 16
    const CUSH_H = CUSHION_H;          // 14：库边鼻高（≈37mm）
    const RAIL_H = CUSHION_H + 3;      // 17：木框略高于库边（≈40mm）
    const L = C.L, R = C.R, T = C.T, B = C.B;
    const cx = C.CX_TABLE;
    // 桌子外形（可打区 + 两侧库边带）。池球桌比画布小、居中。
    const OUT_W = C.TABLE_W + C.CUSHION * 2;
    const OUT_H = C.TABLE_H + C.CUSHION * 2;

    // ---- 台身：顶面压在台呢下面（-1），只提供厚度和外侧木纹 ----
    // 圆角：BoxGeometry 是四个直角，换成圆角矩形挤出。厚度 40（跨 -41 ~ -1）。
    // 台身也挖出六个袋口通孔：回球斜槽从袋口往下穿过去时，
    // 才不会切进 40px 厚的实心台身。
    const slabShape = roundedRect(OUT_W, OUT_H, TBL_R);
    for (const p of C.pockets) {
      const hole = new THREE.Path();
      hole.absarc(X(p.x), H / 2 - p.y, p.r + 2.5, 0, Math.PI * 2, true);
      slabShape.holes.push(hole);
    }
    const slab = new THREE.Mesh(
      extrudeFlat(slabShape, 40),
      new THREE.MeshStandardMaterial({ map: woodTexture(1 / 300, 1 / 300), color: 0x59331c, roughness: 0.62 })
    );
    slab.position.y = -41;             // extrudeFlat 转完之后底部在 y=0，往上抬到台身底
    slab.castShadow = true; slab.receiveShadow = true;
    scene.add(slab);

    // ---- 台呢（圆角矩形 + 六个袋口洞，库边与木框压在上面）----
    // 旧版是 PlaneGeometry(W,H)：方角，四角的绿布会从圆角木框下面戳出来。
    // 现在用和台身同一套 roundedRect，再把六个袋口挖成真洞。
    const clothShape = roundedRect(OUT_W, OUT_H, TBL_R);
    for (const p of C.pockets) {
      const hole = new THREE.Path();
      // 形状坐标：x 与台面同向，y 是 -z（Z() 的镜像）。圆对称所以圆心照搬即可。
      hole.absarc(X(p.x), H / 2 - p.y, p.r, 0, Math.PI * 2, true);
      clothShape.holes.push(hole);
    }
    const clothGeo = new THREE.ShapeGeometry(clothShape, 12);
    clothGeo.rotateX(-Math.PI / 2);
    // ShapeGeometry 的 UV 是**形状原始坐标**（±708），texture.repeat(60,32) 会密到糊成
    // 纯色。逐顶点改写成 0~1，密度就与旧 PlaneGeometry 完全一致。
    {
      const pos = clothGeo.attributes.position;
      const uv = clothGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + OUT_W / 2) / OUT_W, (-pos.getZ(i) + OUT_H / 2) / OUT_H);
      }
      uv.needsUpdate = true;
    }
    const cloth = new THREE.Mesh(
      clothGeo,
      new THREE.MeshStandardMaterial({
        // ★ 台呢的固有色。它和 clothTexture() 是**相乘**关系：贴图接近纯白（235~255），
        //   所以这个色值基本就是台呢最终的颜色本身。
        //   演进：0x1a7a3c（太亮）→ 0x0d5a30 → 0x0a4523（还偏草绿）→ 现在 0x08401f。
        //   ⚠ 但它**不是唯一旋钮**了：同一块台呢上还叠着环境光/半球光/主光/补光/
        //   吊灯/窗外光，光总量一动，观感就跟着动。所以现在更好的做法是换
        //   **氛围预设**（Match / Day / Evening / Night，见 AMBIENCE），
        //   色值只管"这块呢子本身有多深"。
        map: clothTexture(), color: 0x08401f, roughness: 0.96, metalness: 0,
      })
    );
    cloth.position.y = 0.02;          // 几何已 rotateX 平放，这里只抬高度
    cloth.receiveShadow = true;
    scene.add(cloth);

    // ---- 木框：一整圈，四条边 + 四个圆角一次成型（真台子的木框本来就是整圈的）----
    // 以前是四条通长 BoxGeometry 拼的 —— 缝可以靠尺寸重叠盖掉，但**四个角是直角**。
    // 现在做成"圆角矩形挖掉一个同心圆角矩形"的环，外沿 W×H、内沿缩进 RAIL_W。
    //   外半径 TBL_R；内半径 TBL_R - RAIL_W —— 同心才不会一头粗一头细。
    const railShape = roundedRect(OUT_W, OUT_H, TBL_R);
    railShape.holes.push(roundedRect(OUT_W - RAIL_W * 2, OUT_H - RAIL_W * 2, TBL_R - RAIL_W));
    const railMat = new THREE.MeshStandardMaterial({
      map: woodTexture(1 / 300, 1 / 300), color: 0x6b3d22, roughness: 0.55,
    });
    const rail = new THREE.Mesh(extrudeFlat(railShape, RAIL_H), railMat);
    rail.position.y = 0;               // 木框坐在台呢平面上，往上挤 RAIL_H
    rail.castShadow = true; rail.receiveShadow = true;
    scene.add(rail);

    // ---- 库边橡胶：只占靠台面线的 16px，被 6 个袋口切成 6 段 ----
    // 袋口端不再是直切的方块：每段两端按袋口圆心切成凹圆弧（半径 = 袋口半径 + 2.5），
    // 这样中袋/角袋的圆形洞口和直库边之间是连续的弧面，不会出现生硬直角。
    const cushMat = new THREE.MeshStandardMaterial({
      color: 0x094c26, roughness: 0.88, side: THREE.DoubleSide,
    });
    const jawGap = 2.5;

    function pocketAt(px, py) {
      let best = null, bd = Infinity;
      for (const p of C.pockets) {
        const d = Math.hypot(p.x - px, p.y - py);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    }

    function arcTo(shape, cx, cy, r, from, to) {
      const a0 = Math.atan2(from.y - cy, from.x - cx);
      const a1 = Math.atan2(to.y - cy, to.x - cx);
      let d = a1 - a0;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      shape.absarc(cx, cy, r, a0, a0 + d, d < 0);
    }

    // 一段库边：isHoriz = 沿 X 方向；line = 内沿坐标；ua/ub = 沿边起止；
    // pa/pb = 两端袋口中心（用于切弧）。
    function buildCushion(isHoriz, line, ua, ub, pa, pb) {
      const out = (line === T || line === L) ? -1 : 1;
      const v0 = CUSH_W;
      const ra = pa.r + jawGap, rb = pb.r + jawGap;

      // 沿边 u / 外法向 v → Shape 坐标（x = world X，y = -world Z）
      function map(u, v) {
        if (isHoriz) {
          const yy = line + out * v;
          return { x: X(u), y: -Z(yy) };
        }
        const xx = line + out * v;
        return { x: X(xx), y: -Z(u) };
      }

      const sa = Math.sqrt(Math.max(1, ra * ra - v0 * v0));
      const sb = Math.sqrt(Math.max(1, rb * rb - v0 * v0));
      const uaInner = ua + ra, uaOuter = ua + sa;
      const ubInner = ub - rb, ubOuter = ub - sb;

      const p1 = map(uaInner, 0);
      const p2 = map(ubInner, 0);
      const o2 = map(ubOuter, v0);
      const o1 = map(uaOuter, v0);
      const ca = map(ua, 0);
      const cb = map(ub, 0);

      const shape = new THREE.Shape();
      shape.moveTo(p1.x, p1.y);
      shape.lineTo(p2.x, p2.y);
      arcTo(shape, cb.x, cb.y, rb, p2, o2);
      shape.lineTo(o1.x, o1.y);
      arcTo(shape, ca.x, ca.y, ra, o1, p1);
      shape.closePath();

      const cush = new THREE.Mesh(extrudeFlat(shape, CUSH_H), cushMat);
      cush.castShadow = true; cush.receiveShadow = true;
      scene.add(cush);
    }

    const cTL = pocketAt(L, T), cTR = pocketAt(R, T), cBL = pocketAt(L, B), cBR = pocketAt(R, B);
    const cMT = pocketAt(cx, T), cMB = pocketAt(cx, B);
    buildCushion(true, T, L, cx, cTL, cMT);       // 上库左段
    buildCushion(true, T, cx, R, cMT, cTR);       // 上库右段
    buildCushion(true, B, L, cx, cBL, cMB);       // 下库左段
    buildCushion(true, B, cx, R, cMB, cBR);       // 下库右段
    buildCushion(false, L, T, B, cTL, cBL);       // 左库
    buildCushion(false, R, T, B, cTR, cBR);       // 右库

    // ---- 袋口：皮革圈 + 向下收口的黑兜 ----
    // 旧版是一根和台面同高的黑圆柱，俯视只看到一个圆盘，不像袋口。
    // 现在台呢上有真洞，袋口用：平放的皮革环（略高于台呢）+ 上宽下窄的开口锥兜。
    // 不做布尔运算 —— 洞是台呢形状上的 hole，锥兜只是塞在洞下面。
    for (let i = 0; i < C.pockets.length; i++) {
      const p = C.pockets[i];
      const px = X(p.x), pz = Z(p.y);

      // 皮革圈（深棕近黑，边缘略微外扩盖住布料切口）
      const leather = new THREE.Mesh(
        new THREE.RingGeometry(p.r * 0.92, p.r + 3, 28),
        new THREE.MeshStandardMaterial({ color: 0x1c1310, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide })
      );
      leather.rotation.x = -Math.PI / 2;
      leather.position.set(px, 0.35, pz);
      leather.receiveShadow = true;
      scene.add(leather);

      // 锥形兜：顶圆 = 袋口半径，往下收到 55%，高 34，顶面贴着台呢下沿
      const pocketDepth = 34;
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(p.r, p.r * 0.55, pocketDepth, 24, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.95, side: THREE.DoubleSide })
      );
      cup.position.set(px, 0.3 - pocketDepth / 2, pz);
      scene.add(cup);

      // 兜底：深黑圆片，俯视时不会透过洞看到台身内部
      const bottom = new THREE.Mesh(
        new THREE.CircleGeometry(p.r * 0.56, 24),
        new THREE.MeshBasicMaterial({ color: 0x020304 })
      );
      bottom.rotation.x = -Math.PI / 2;
      bottom.position.set(px, 0.3 - pocketDepth + 0.2, pz);
      scene.add(bottom);
    }

    // ---- 六个点位标记 ----
    const spotMat = new THREE.MeshBasicMaterial({ color: 0xcfd8cf });
    const snookerSpots = (C.TABLE_MODE !== 'eightball' && C.TABLE_MODE !== 'nineball');
    for (const label of C.COL_ORDER) {
      if (!snookerSpots) break;
      const pos = C.getColorPos(label);
      if (!pos) continue;
      const dot = new THREE.Mesh(new THREE.CircleGeometry(1.2, 12), spotMat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(X(pos.x), 0.05, Z(pos.y));
      scene.add(dot);
    }

    // 开球摆白球时高亮 D 区（半圆，朝开球线左侧开口）
    if (snookerSpots) {
      const dShape = new THREE.Shape();
      const dcx = X(C.BAULK_X), dcy = -Z(C.CY2);
      dShape.moveTo(dcx, dcy);
      dShape.absarc(dcx, dcy, C.DR, Math.PI / 2, Math.PI * 1.5, false);
      dShape.lineTo(dcx, dcy);
      const dGeo = new THREE.ShapeGeometry(dShape, 28);
      dGeo.rotateX(-Math.PI / 2);
      dZone = new THREE.Mesh(
        dGeo,
        new THREE.MeshBasicMaterial({
          color: 0x6ed2ff, transparent: true, opacity: 0.12,
          depthWrite: false, side: THREE.DoubleSide,
        })
      );
      dZone.position.y = 0.14;
      dZone.visible = false;
      scene.add(dZone);
    }

    // ================================================================
    //  包金细节：一圈金色嵌线 + 库边菱形刻度 + 袋口铜圈 + 铜牌
    //  全部是基本几何，不增加纹理/外部模型。
    // ================================================================
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xc9a24a, roughness: 0.26, metalness: 0.88,
    });
    // 外圈金色嵌线（圆角矩形环，平铺在木框顶面）
    const trimShape = roundedRect(OUT_W - 10, OUT_H - 10, TBL_R - 4);
    trimShape.holes.push(roundedRect(OUT_W - 18, OUT_H - 18, TBL_R - 8));
    const trim = new THREE.Mesh(new THREE.ShapeGeometry(trimShape, 18), goldMat);
    trim.rotation.x = -Math.PI / 2;
    trim.position.y = RAIL_H + 0.25;
    scene.add(trim);

    // 库边菱形铜标：长边各 4 个，短边各 2 个
    const sightGeo = new THREE.BoxGeometry(4.2, 1.2, 4.2);
    function sight(x, z) {
      const m = new THREE.Mesh(sightGeo, goldMat);
      m.rotation.y = Math.PI / 4;     // 俯视呈菱形
      m.position.set(x, RAIL_H + 0.9, z);
      scene.add(m);
    }
    const sxL = X(L), sxR = X(R), szT = Z(T), szB = Z(B);
    const railMid = C.CUSHION * 0.5;
    const xs = [0.22, 0.4, 0.6, 0.78].map(t => sxL + (sxR - sxL) * t);
    for (const x of xs) {
      sight(x, szT - railMid);
      sight(x, szB + railMid);
    }
    sight(sxL - railMid, szT + (szB - szT) * 0.5);
    sight(sxR + railMid, szT + (szB - szT) * 0.5);

    // 袋口铜包边：沿桌边/库边走，用半圆/四分之一圆的圆弧包住袋口。
    // 铜件在**不与台呢接触的一侧**（木框/库边外侧），不是压在台面上。
    for (const p of C.pockets) {
      const isMiddle = Math.abs(p.x - cx) < 2;
      let centre, arc;
      if (isMiddle) {
        // 中袋：铜半边朝库外，贴着长库木框
        centre = p.y < C.T + 1 ? -Math.PI / 2 : Math.PI / 2;
        arc = Math.PI;                                        // 半圆
      } else {
        const sx = p.x < cx ? 1 : -1;                         // 朝台内
        const sy = p.y < C.T + 1 ? 1 : -1;
        centre = Math.atan2(sy, sx) + Math.PI;                // 翻到库外
        arc = Math.PI / 2;                                    // 圆角四分之一圆
      }
      const geo = new THREE.TorusGeometry(p.r + 1.8, 1.35, 8, 36, arc);
      geo.rotateZ(centre - arc / 2);
      const rim = new THREE.Mesh(geo, goldMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(X(p.x), RAIL_H + 0.9, Z(p.y));
      scene.add(rim);
    }

    // 长边铜牌：深色底 + 金色字（canvas 纹理，不引外部图片）
    function namePlate(z, flip) {
      const cv = document.createElement('canvas');
      cv.width = 512; cv.height = 96;
      const g = cv.getContext('2d');
      g.fillStyle = '#1a120b';
      g.fillRect(0, 0, 512, 96);
      g.strokeStyle = '#c9a24a';
      g.lineWidth = 6;
      g.strokeRect(4, 4, 504, 88);
      g.fillStyle = '#e8c878';
      g.font = 'bold 44px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('SNOOKER · 147', 256, 50);
      const tex = new THREE.CanvasTexture(cv);
      tex.encoding = THREE.sRGBEncoding;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(120, 22),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      m.position.set(0, 9, z);
      if (flip) m.rotation.y = Math.PI;
      scene.add(m);
    }
    namePlate(Z(B + C.CUSHION) + 0.8, false);
    namePlate(Z(T - C.CUSHION) - 0.8, true);

    buildReturnSystem();
  }

  // ================================================================
  //  回球轨道：台面下两条半开放铜轨，球从袋口落下来后滚向一端球箱。
  //  动画小球只是视觉，不改物理；俯视正交时整组隐藏。
  // ================================================================
  function buildReturnSystem() {
    returnRoot = new THREE.Group();
    ceilingVis.push(returnRoot);
    scene.add(returnRoot);

    // 整套回球机构放到台身下方：轨道顶 -62，球心 -52.5。
    // 球顶约 -43，低于台身底面 -41，不会再穿过桌面。
    // z 方向适当内收：轨道在 z≈±323，避开桌腿（±272）。
    const laneY = -64;
    const ballY = -52.5;
    const pocketY = -34;
    const laneZTop = Z(C.T) + 16;
    const laneZBot = Z(C.B) - 16;
    const x0 = X(C.L);
    const x1 = X(C.R);
    const trayX = x1 - 80;                // 台身端部下方，箱体不伸出桌外/不碰短轨
    const laneEndX = trayX - 90;
    const trayY = -96;
    returnTrayX = trayX;
    returnGeom = {
      laneY: laneY, ballY: ballY, pocketY: pocketY,
      laneZTop: laneZTop, laneZBot: laneZBot,
      x0: x0, x1: x1, laneEndX: laneEndX,
      trayX: trayX, trayY: trayY, trayEndY: -84,
    };

    const wood = new THREE.MeshStandardMaterial({
      color: 0x5a351c, roughness: 0.62, emissive: 0x140a03, emissiveIntensity: 0.5,
    });
    const brass = new THREE.MeshStandardMaterial({
      color: 0xd0a84c, roughness: 0.30, metalness: 0.45,
      emissive: 0x3a2808, emissiveIntensity: 0.55,
    });

    function channel(z) {
      const len = x1 - x0;
      const base = new THREE.Mesh(new THREE.BoxGeometry(len, 4, 22), wood);
      base.position.set((x0 + x1) / 2, laneY, z);
      base.castShadow = true;
      returnRoot.add(base);
      for (const dz of [-10, 10]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(len, 3, 2.2), brass);
        lip.position.set((x0 + x1) / 2, laneY + 3, z + dz);
        returnRoot.add(lip);
      }
      // 从台身底面 -41 吊到轨道顶 -62，完全在桌下
      for (let x = x0 + 120; x < x1 - 80; x += 380) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 23, 8), brass);
        rod.position.set(x, -52.5, z);
        returnRoot.add(rod);
      }
    }
    channel(laneZTop);
    channel(laneZBot);

    // 短边横向轨道：把两条长轨连成一个矩形回球框。
    // 位置放在 x≈±668，避开桌腿（x≈±612, z≈±272）。
    function crossChannel(x) {
      const len = Math.abs(laneZBot - laneZTop);
      const base = new THREE.Mesh(new THREE.BoxGeometry(22, 4, len), wood);
      base.position.set(x, laneY, (laneZTop + laneZBot) / 2);
      base.castShadow = true;
      returnRoot.add(base);
      for (const dx of [-10, 10]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3, len), brass);
        lip.position.set(x + dx, laneY + 3, (laneZTop + laneZBot) / 2);
        returnRoot.add(lip);
      }
      for (let z = laneZTop + 130; z < laneZBot - 80; z += 380) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 23, 8), brass);
        rod.position.set(x, -52.5, z);
        returnRoot.add(rod);
      }
    }
    crossChannel(x0 + 12);
    crossChannel(x1 - 12);

    // 每个袋口到轨道的斜槽（穿过台身上挖出的袋口通孔）
    function chute(fromX, fromY, fromZ, toX, toY, toZ, r0, r1) {
      const dx = toX - fromX, dy = toY - fromY, dz = toZ - fromZ;
      const len = Math.hypot(dx, dy, dz);
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r1 || 9, r0 || 9, len, 14, 1, true), wood
      );
      m.position.set((fromX + toX) / 2, (fromY + toY) / 2, (fromZ + toZ) / 2);
      m.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(dx, dy, dz).normalize()
      );
      returnRoot.add(m);
    }
    for (const p of C.pockets) {
      const zLane = p.y < C.H / 2 ? laneZTop : laneZBot;
      chute(X(p.x), pocketY, Z(p.y), X(p.x), ballY, zLane, 9, 8);
    }

    // 端部球箱：塞在台身下方，和两条轨道真正接上，不再悬在桌外。
    const tray = new THREE.Group();
    tray.position.set(trayX, trayY, 0);
    returnRoot.add(tray);
    const box = new THREE.Mesh(new THREE.BoxGeometry(96, 58, 160), wood);
    box.castShadow = true;
    tray.add(box);
    // 两根吊架把球箱接到台身底面
    for (const dz of [-40, 40]) {
      const hang = new THREE.Mesh(new THREE.BoxGeometry(10, 26, 6), brass);
      hang.position.set(-10, 42, dz);
      tray.add(hang);
    }
    const liner = new THREE.Mesh(
      new THREE.BoxGeometry(82, 48, 146),
      new THREE.MeshStandardMaterial({ color: 0x090807, roughness: 1 })
    );
    liner.position.y = 8;
    tray.add(liner);
    for (const dz of [-74, 74]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(100, 5, 4), brass);
      rail.position.set(0, 30, dz);
      tray.add(rail);
    }
    for (const dx of [-48, 48]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(4, 5, 160), brass);
      rail.position.set(dx, 30, 0);
      tray.add(rail);
    }
    // 轨道到球箱的短连接段
    for (const z of [laneZTop, laneZBot]) {
      chute(laneEndX, ballY, z, trayX, trayY + 26, z * 0.55, 8, 7);
    }
  }

  // 回球动画：球从袋口落到铜轨，再滚到端部球箱。
  const returnMatCache = {};
  function returnBallMesh(slot) {
    if (returnBalls[slot]) return returnBalls[slot];
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R * 0.92, 16, 12),
      meshMat('#ffffff', 0.25, 0.05)
    );
    m.visible = false;
    m.castShadow = true;
    scene.add(m);
    returnBalls[slot] = m;
    return m;
  }

  function spawnReturn(label, fromX, fromY) {
    if (!returnRoot || !returnRoot.visible) return;
    // 找最近的袋口
    let best = null, bd = Infinity;
    for (let i = 0; i < C.pockets.length; i++) {
      const p = C.pockets[i];
      const d = Math.hypot(p.x - fromX, p.y - fromY);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return;
    let slot = -1;
    for (let i = 0; i < 8; i++) {
      if (!returnBalls[i] || !returnBalls[i].visible) { slot = i; break; }
    }
    if (slot < 0) slot = (Math.random() * 8) | 0;
    const m = returnBallMesh(slot);
    if (!returnMatCache[label]) {
      returnMatCache[label] = new THREE.MeshStandardMaterial({
        color: new THREE.Color(C.COL[label] || '#dddddd'),
        roughness: 0.22, metalness: 0.04,
      });
    }
    m.material = returnMatCache[label];
    m.visible = true;
    m.scale.setScalar(1);

    const g = returnGeom;
    if (!g) return;
    const laneZ = best.y < C.H / 2 ? g.laneZTop : g.laneZBot;
    // 用直线段，不用 Catmull-Rom：球必须严格沿轨道中心线走，
    // 任何样条弯曲都会让球和轨道看起来"不在同一个地方"。
    const start = new THREE.Vector3(X(best.x), g.pocketY, Z(best.y));
    const drop = new THREE.Vector3(X(best.x), g.ballY, laneZ);
    const laneEnd = new THREE.Vector3(g.laneEndX, g.ballY, laneZ);
    const trayEntry = new THREE.Vector3(g.trayX, g.trayY + 26, laneZ * 0.55);
    const trayEnd = new THREE.Vector3(g.trayX, g.trayEndY, 0);
    const curve = new THREE.CurvePath();
    curve.add(new THREE.LineCurve3(start, drop));
    curve.add(new THREE.LineCurve3(drop, laneEnd));
    curve.add(new THREE.LineCurve3(laneEnd, trayEntry));
    curve.add(new THREE.LineCurve3(trayEntry, trayEnd));
    returnAnims.push({
      m: m, curve: curve, len: Math.max(1, curve.getLength()),
      t: 0, speed: 430,
    });
  }

  function updateReturnBalls(dt, balls) {
    if (!returnRoot) return;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.isOnTable()) {
        lastOn[i] = { x: b.x, y: b.y };
        potSeen[i] = false;
      } else if (!potSeen[i] && lastOn[i]) {
        potSeen[i] = true;
        // 白球马上会被放回 D 区/自由球，不做回球动画
        if (b.label !== 'white') spawnReturn(b.label, lastOn[i].x, lastOn[i].y);
      }
    }

    for (let i = returnAnims.length - 1; i >= 0; i--) {
      const a = returnAnims[i];
      a.t += a.speed * dt / a.len;
      if (a.t >= 1) {
        a.m.visible = false;
        returnAnims.splice(i, 1);
        continue;
      }
      const pos = a.curve.getPointAt(a.t);
      a.m.position.copy(pos);
      const tan = a.curve.getTangentAt(a.t);
      const axis = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0));
      if (axis.lengthSq() > 1e-8) {
        axis.normalize();
        a.m.rotateOnWorldAxis(axis, -(a.speed * dt) / BALL_R);
      }
    }
  }

  // 台面坐标 → three 坐标
  function X(x) { return x - W / 2; }
  function Z(y) { return y - H / 2; }

  // ================================================================
  //  房间：地板 / 地毯 / 桌腿 / 墙 / 三盏吊灯
  //
  //  台呢仍在 y = 0，**上面那些几何/阴影/坐标换算一行都没动** ——
  //  房间只是往 y < 0 的方向长出来的。
  //  比例：C.SCALE ≈ 0.381 px/mm，真实台高 850mm → 324px，
  //  台身底边在 -41，所以地面放在 FLOOR_Y。
  // ================================================================
  const FLOOR_Y = -365;
  const WALL_H = 1750;
  const CEIL_Y = FLOOR_Y + WALL_H;
  const WALL_HX = 3100;                 // 房间半宽（X 方向）。窗砌在 -X 那面墙上。
  // 窗洞（含窗框）的共用尺寸：墙面开洞、玻璃、窗帘、光柱都从这里取，
  // 改窗位置时只改这两行，别在 buildWalls 里再写一份魔数。
  const WIN_FRAME = 46;                 // 窗框料厚度
  const WIN_HALF_Z = 796;               // 洞的 Z 半宽
  const WIN_Y0 = FLOOR_Y + 380;         // 下沿（≈1.0m，站着能平视窗外）
  const WIN_Y1 = WIN_Y0 + 560;          // 上沿（≈2.5m）

  // 透视机"俯视机位"：观战从正交俯视切到透视巡游时，起飞点就摆在这儿 ——
  // pol 压到夹紧下限、距离取 900，算下来垂直视野 2·900·tan22.5° ≈ 745 ≈ H，
  // 和正交机的取景几乎重合，所以切换的那一下看不出跳变。
  const ORB_TOP = { pol: 0.10, dist: 900, tx: 0, ty: 0, tz: 0 };

  // ================================================================
  //  光照氛围预设 + 窗
  //
  //  用户原话是"3D 视图下颜色感觉很奇怪"。只调度台呢那一个色值解决不了：
  //  同一块台呢上叠着环境光 + 半球光 + 主光 + 补光 + 三盏吊灯 + 窗外光，
  //  改一个数字，另五个会把它淹掉。所以这一版把**整套光照**做成可选预设，
  //  并且真的砌了一扇窗：主光从窗口斜射进来，窗玻璃的亮度、进来的光色、
  //  房间底色（CSS 变量）一起换 —— 这才是"氛围"，不是"深浅"。
  //
  //  主光 sun 仍然是全场**唯一投影光源**（阴影开销不变），三个预设只改它的
  //  位置/颜色/强度。位置一改投影距离就变，所以 shadow far 按 |sunPos| 现算。
  // ================================================================
  const AMBIENCE = {
    // 转播级：色温中性、四角都有光，最接近电视里那张台
    match: {
      label: 'Match',
      ambient: [0xffffff, 0.30], hemi: [0x3d4a63, 0x141010, 0.26],
      sun: [0xffffff, 0.55], sunPos: [1500, 2000, -800],
      fill: [0xcfd8ff, 0.18], lamp: [0xfff2d8, 0.50], room: 0.26,
      pane: [0xdfe8ff, 0.75], glow: [0xdfe8ff, 0.22], fog: 0x0b1016,
      sky: ['#123020', '#0a1a10', '#050c07'], page: ['#1a1a2e', '#16213e'],
    },
    // 白天：窗光最亮、偏冷，房间整体抬亮
    day: {
      label: 'Day',
      ambient: [0xdfe9ff, 0.32], hemi: [0x9fb8d8, 0x2a2018, 0.30],
      sun: [0xfff6e8, 0.70], sunPos: [-3300, 1500, -700],
      fill: [0xcfd8ff, 0.14], lamp: [0xfff2d8, 0.16], room: 0.34,
      pane: [0xf2f7ff, 1.00], glow: [0xe8f0ff, 0.34], fog: 0x232a30,
      sky: ['#20402c', '#132618', '#08120c'], page: ['#26303f', '#1b2430'],
    },
    // 傍晚：太阳压到窗口低处、橙红，房间暗下来，吊灯开始接手
    evening: {
      label: 'Evening',
      ambient: [0xffd9b0, 0.20], hemi: [0x5a4030, 0x140c08, 0.20],
      sun: [0xff9c4a, 0.66], sunPos: [-3400, 380, -500],
      fill: [0xffb070, 0.10], lamp: [0xffd9a0, 0.58], room: 0.28,
      pane: [0xffa860, 1.00], glow: [0xff9840, 0.30], fog: 0x1a0f0c,
      sky: ['#2a1a12', '#180e0a', '#0a0504'], page: ['#2c1d22', '#1c1218'],
    },
    // 夜晚：窗外只剩一点冷色月光，吊灯是主照明
    night: {
      label: 'Night',
      ambient: [0x8fa8d8, 0.10], hemi: [0x1a2438, 0x0a0806, 0.12],
      sun: [0x9fc0ff, 0.16], sunPos: [-3000, 900, -900],
      fill: [0x6f88b8, 0.08], lamp: [0xffd9a0, 0.75], room: 0.14,
      pane: [0x2a3c66, 0.90], glow: [0x5f7fc0, 0.14], fog: 0x05080d,
      sky: ['#0a1420', '#050a12', '#020407'], page: ['#12141f', '#0c0e16'],
    },
  };
  const AMB_KEYS = ['auto', 'match', 'day', 'evening', 'night'];
  let ambName = 'match';
  let starField = null;
  // ---------- 窗外世界 / 磨砂马赛克窗 ----------
  let windowPane = null;
  let windowCanvas = null, windowCtx = null, windowScene = null, windowSceneCtx = null;
  let windowBlur = null, windowBlurCtx = null, windowTex = null;
  let windowLastDraw = 0, windowLastTime = 0;
  const outsideCars = [], outsidePeople = [], outsideBirds = [];
  const curtainMats = [];
  let lightShafts = null;
  let motes = null, moteData = null;
  let bokeh = null, bokehData = null;
  let autoApplied = null;
  let lastAutoCheck = 0;

  function autoPreset() {
    const h = new Date().getHours();
    if (h >= 7 && h < 16) return 'day';
    if (h >= 16 && h < 20) return 'evening';
    return 'night';
  }
  // 让 applyAmbience 能改到光：init() 里把这几盏灯存下来
  const ambRefs = { amb: null, hemi: null, sun: null, fill: null, glow: null, room: null, pane: null };
  const lampLights = [];                // 三盏吊灯的 SpotLight
  const ambListeners = [];

  // 上次选的氛围（file:// 下某些浏览器禁用 localStorage → 包 try/catch）
  try {
    const v = window.localStorage.getItem('snk.ambience');
    if (v && (v === 'auto' || AMBIENCE[v])) ambName = v;
  } catch (e) { /* 读不到就用默认 match */ }

  // 应用一个氛围预设：改光照 + 窗玻璃 + 页面底色（CSS 变量）+ 吊灯。
  // 主光一挪位置，投影距离就变，所以 shadow far 按 |sunPos| 现算 —— 这是本函数
  // 唯一一处"不能写死"的地方（见 init 里那段注释）。
  function applyAmbience(name, save) {
    if (name === 'auto') {
      ambName = 'auto';
    } else {
      if (!AMBIENCE[name]) name = 'match';
      ambName = name;
    }
    const eff = name === 'auto' ? autoPreset() : name;
    autoApplied = eff;
    const a = AMBIENCE[eff];

    const R = ambRefs;
    if (R.amb) {
      R.amb.color.setHex(a.ambient[0]); R.amb.intensity = a.ambient[1];
      R.hemi.color.setHex(a.hemi[0]); R.hemi.groundColor.setHex(a.hemi[1]); R.hemi.intensity = a.hemi[2];
      R.sun.color.setHex(a.sun[0]); R.sun.intensity = a.sun[1];
      const sp = a.sunPos;
      R.sun.position.set(sp[0], sp[1], sp[2]);
      R.sun.shadow.camera.far = Math.hypot(sp[0], sp[1], sp[2]) + 2600;
      R.sun.shadow.camera.updateProjectionMatrix();
      R.fill.color.setHex(a.fill[0]); R.fill.intensity = a.fill[1];
      R.glow.color.setHex(a.glow[0]); R.glow.intensity = a.glow[1];
      if (R.room) R.room.intensity = a.room;
      if (R.pane) { R.pane.material.color.setHex(a.pane[0]); R.pane.material.opacity = a.pane[1]; }
      if (starField) starField.visible = false;
      for (let i = 0; i < lampLights.length; i++) {
        lampLights[i].color.setHex(a.lamp[0]);
        lampLights[i].intensity = a.lamp[1];
        lampBase[i] = a.lamp[1];           // 动态微闪的基准值
      }
      // 霓虹在暗环境里更显眼，白天几乎关掉
      neonBase = eff === 'night' ? 0.34 : (eff === 'evening' ? 0.28 : (eff === 'day' ? 0.08 : 0.22));
      if (neonLight) neonLight.intensity = neonBase;
      if (scene && scene.fog) scene.fog.color.setHex(a.fog);
    }

    // 页面/画布底色。3D 画布是 alpha 透明的（露出来的是 CSS 渐变），
    // 所以"氛围"有一半其实是在 CSS 上 —— 光调暗了底色不变，会显得屋里亮着却发蓝。
    try {
      const st = document.documentElement.style;
      st.setProperty('--sky0', a.sky[0]);
      st.setProperty('--sky1', a.sky[1]);
      st.setProperty('--sky2', a.sky[2]);
      st.setProperty('--page0', a.page[0]);
      st.setProperty('--page1', a.page[1]);
      document.body.setAttribute('data-amb', eff);
    } catch (e) { /* 没有 document 就算了 */ }

    if (save) {
      try { window.localStorage.setItem('snk.ambience', ambName); } catch (e) { /* 同上 */ }
    }
    for (let i = 0; i < ambListeners.length; i++) {
      try { ambListeners[i](ambName); } catch (e) { /* 回调出错不能拖垮渲染 */ }
    }
  }

  // 地毯贴图：暗红底 + 内嵌双层边框，程序化生成（无外部资源）
  function rugTexture() {
    const s = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d');
    g.fillStyle = '#4a1418'; g.fillRect(0, 0, s, s);
    // 一点暗纹，别是一块死红
    for (let i = 0; i < 2200; i++) {
      g.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.10) + ')';
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    g.strokeStyle = '#c2a05a'; g.lineWidth = 5;
    g.strokeRect(14, 14, s - 28, s - 28);
    g.strokeStyle = 'rgba(194,160,90,0.55)'; g.lineWidth = 2;
    g.strokeRect(26, 26, s - 52, s - 52);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.encoding = THREE.sRGBEncoding;   // 地毯贴图同样是 sRGB 色值
    return tex;
  }

  function buildRoom() {
    // ---- 地板 ----
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(6400, 5400),
      new THREE.MeshStandardMaterial({ color: 0x2a2019, roughness: 0.92, metalness: 0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y + 1;      // 抬 1px，别和房间盒子的底面打架
    floor.receiveShadow = true;
    scene.add(floor);

    // ---- 地毯（球桌下面那块）----
    // 地毯也做成圆角：俯视 3D 时即使画布裁剪出问题，桌角外也不会出现
    // 一块直角地毯。圆角半径比台面大，视觉上像一块真实的地毯。
    const rugW = W + 900, rugH = H + 900;
    const rugShape = roundedRect(rugW, rugH, C.CORNER_R + 110);
    const rugGeo = new THREE.ShapeGeometry(rugShape, 18);
    rugGeo.rotateX(-Math.PI / 2);
    {
      const pos = rugGeo.attributes.position;
      const uv = rugGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        uv.setXY(i, (pos.getX(i) + rugW / 2) / rugW, (-pos.getZ(i) + rugH / 2) / rugH);
      }
      uv.needsUpdate = true;
    }
    const rug = new THREE.Mesh(
      rugGeo,
      new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.95, metalness: 0 })
    );
    rug.position.y = FLOOR_Y + 2;
    rug.receiveShadow = true;
    scene.add(rug);
    // 俯视正交下隐藏红地毯：桌子是圆角，红毯的矩形边界露在桌角旁会
    // 被看成"圆角桌旁边一个直角"。轨道视角仍保留地毯。
    ceilingVis.push(rug);

    // ---- 桌腿：四条**车木圆柱**，压在台身四角内侧 ----
    // 原来是 92×92 的方块，像个水泥墩。真台子的腿是车床车出来的回转体：
    // 底盘外撇 → 收腰 → 两道箍 → 细杆 → 到顶部再往外张（国际象棋小兵那一路）。
    // LatheGeometry 正好是"给一条剖面绕着轴旋一圈"，剖面里的鼓-收-鼓就是那些起伏。
    const legMat = new THREE.MeshStandardMaterial({
      map: woodTexture(6, 1), color: 0x4a2a15, roughness: 0.6,
    });
    const legTop = -30;                       // 插进台身里一点，避免看到接缝
    const legH = legTop - FLOOR_Y;            // 335
    const legGeo = new THREE.LatheGeometry(legProfile(legH, 46), 28);
    const outW = C.TABLE_W + C.CUSHION * 2, outH = C.TABLE_H + C.CUSHION * 2;
    const legX = outW / 2 - 96, legZ = outH / 2 - 96;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(sx * legX, FLOOR_Y, sz * legZ);   // 剖面从 y=0 起算 → 放在地面上
        leg.castShadow = true; leg.receiveShadow = true;
        scene.add(leg);
      }
    }

    // ---- 台子旁边的家具：吧台/植物等固定装修 ----
    buildSideFurniture();

    // ---- 咖啡区：每局随机布置的桌子/椅子/杯瓶/烟灰缸 ----
    buildCafeSet();

    // ---- 立式钢琴：靠 -X 墙、窗和挂画之间 ----
    buildPiano();

    // ---- 房间外壳：一个反面盒子，同时当四面墙和天花板 ----
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(6200, WALL_H, 5200),
      new THREE.MeshStandardMaterial({ color: 0x191720, roughness: 0.95, side: THREE.BackSide })
    );
    shell.position.y = FLOOR_Y + WALL_H / 2;
    shell.receiveShadow = true;
    scene.add(shell);

    // ---- 真正看得见的墙：下半截深色护墙板 + 上半截灰绿灰泥 ----
    // 原来只有一层 0x191720 的反面盒子，四面墙像一个纯色隧道。
    // 现在用房间内侧的独立面片重做，窗洞在 -X 墙上留出来。
    buildWalls();

    // ---- 窗（氛围的入口，见 buildWindow）----
    buildWindow();
    buildCurtains();
    buildLightShafts();
    buildMotes();
    buildBokeh();

    // ---- 三盏吊灯：沿长轴均布；每盏都投软阴影，球会有多道影子 ----
    for (const k of [-1, 0, 1]) {
      buildLamp(k * W / 3, k * 40, true);
    }

    // ---- 空气灰尘：台球厅射灯下的浮尘 ----
    buildDust();
  }

  // ================================================================
  //  房间内墙：护墙板 + 灰泥上墙 + 线脚 + 挂画 + 挂钟 + 霓虹 + 球杆架
  //
  //  旧版四面墙就是外壳盒子的同一种颜色，透视机一转过去像一条隧道。
  //  这里把"墙"当成装修来做：下 440px 深色木护墙板（带竖向分格），
  //  上面灰绿色灰泥，腰线/踢脚/顶角线收边；窗洞在 -X 墙上留空。
  //  所有尺寸都按房间的真实坐标算，和窗、吧台、吊灯同一套比例。
  // ================================================================
  function buildWalls() {
    const wallHX = WALL_HX - 5;          // 3100 的外壳内表面，再往里 5px
    const wallHZ = 2600 - 5;
    const floorY = FLOOR_Y + 1;
    const lowH = 440;                    // 护墙板高（≈1.15m）
    const topY = CEIL_Y - 34;            // 灰泥上墙的顶
    const upY0 = floorY + lowH;
    const upH = topY - upY0;

    const upperMat = new THREE.MeshStandardMaterial({
      map: wallTexture(), color: 0x76806a, roughness: 0.96, metalness: 0,
    });
    const wainMat = new THREE.MeshStandardMaterial({
      map: woodTexture(6, 1), color: 0x5c3a20, roughness: 0.62, metalness: 0,
    });
    const stileMat = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x6d4828, roughness: 0.56,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x352113, roughness: 0.5,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x24211c, roughness: 0.98,
    });
    const beamMat = new THREE.MeshStandardMaterial({
      map: woodTexture(5, 1), color: 0x3a2517, roughness: 0.72,
    });

    function box(w, h, d, x, y, z, mat, shadow) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = !!shadow;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    }

    // 重复的线脚/壁柱用 InstancedMesh：同样一屏几十根，只算 1 次 draw call。
    // 这是 three.js 官方推荐的静态重复物体做法，比合并 BufferGeometry 简单，
    // 也不需要 BufferGeometryUtils 那个 addon（vendor 里只有核心库）。
    function instanced(w, h, d, mat, list, shadow) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < list.length; i++) {
        dummy.position.set(list[i][0], list[i][1], list[i][2]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
      m.castShadow = !!shadow;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    }

    // ---- 天花板 ----
    // 用单面朝下的平面，不用盒子：轨道机的默认高度在屋顶之上（dist 2150、
    // 极角 0.62 → 相机 y≈1670 > 1385）。盒子会从上面把整个房间盖死，
    // 单面平面在屋顶上方被背面剔除，仍是"剖开屋顶看进去"的效果。
    const ceilPlane = new THREE.Mesh(new THREE.PlaneGeometry(6200, 5200), ceilMat);
    ceilPlane.rotation.x = Math.PI / 2;
    ceilPlane.position.set(0, CEIL_Y - 4, 0);
    ceilPlane.receiveShadow = true;
    scene.add(ceilPlane);
    // 天花横梁：透视机下把屋顶"压"下来，空间有进深
    {
      const beams = [-1800, -600, 600, 1800].map(bx => [bx, CEIL_Y - 62, 0]);
      ceilingVis.push(instanced(96, 64, 5200, beamMat, beams, true));
    }

    // ---- +Z / -Z 两面长墙 ----
    for (const sz of [-1, 1]) {
      const z = sz * wallHZ;
      box(6200, upH, 14, 0, upY0 + upH / 2, z, upperMat);
      box(6200, lowH, 14, 0, floorY + lowH / 2, z, wainMat);
      box(6200, 30, 26, 0, upY0, z, trimMat);
      box(6200, 76, 22, 0, floorY + 38, z, trimMat);
      box(6200, 30, 24, 0, topY + 12, z, trimMat);
    }

    // ---- +X 长墙（整面） ----
    box(14, upH, 5200, wallHX, upY0 + upH / 2, 0, upperMat);
    box(14, lowH, 5200, wallHX, floorY + lowH / 2, 0, wainMat);
    box(26, 30, 5200, wallHX, upY0, 0, trimMat);
    box(22, 76, 5200, wallHX, floorY + 38, 0, trimMat);
    box(24, 30, 5200, wallHX, topY + 12, 0, trimMat);

    // ---- -X 长墙：中间是窗洞，四块面片围出来 ----
    // 洞口尺寸和 buildWindow 共用 WIN_* 常量（含窗框）。
    const holeZ = WIN_HALF_Z, holeY0 = WIN_Y0 - WIN_FRAME, holeY1 = WIN_Y1 + WIN_FRAME;
    const sideW = 2600 - holeZ;
    for (const sz of [-1, 1]) {
      const zc = sz * (holeZ + sideW / 2);
      box(14, upH, sideW, -wallHX, upY0 + upH / 2, zc, upperMat);
      box(14, lowH, sideW, -wallHX, floorY + lowH / 2, zc, wainMat);
    }
    // 窗下 / 窗上
    box(14, holeY0 - upY0, holeZ * 2, -wallHX, (upY0 + holeY0) / 2, 0, upperMat);
    box(14, topY - holeY1, holeZ * 2, -wallHX, (holeY1 + topY) / 2, 0, upperMat);
    // 下墙整条 + 线脚
    box(14, lowH, holeZ * 2, -wallHX, floorY + lowH / 2, 0, wainMat);
    box(26, 30, 5200, -wallHX, upY0, 0, trimMat);
    box(22, 76, 5200, -wallHX, floorY + 38, 0, trimMat);
    box(24, 30, 5200, -wallHX, topY + 12, 0, trimMat);

    // ---- 护墙板竖向分格 ----
    const stileH = lowH - 108;
    const stileY = floorY + 54 + stileH / 2;
    const stilesZ = [];
    for (let x = -2800; x <= 2800; x += 400) {
      stilesZ.push([x, stileY, wallHZ - 7], [x, stileY, -wallHZ + 7]);
    }
    instanced(18, stileH, 10, stileMat, stilesZ, false);
    const stilesX = [];
    for (let z = -2400; z <= 2400; z += 400) {
      stilesX.push([wallHX - 7, stileY, z], [-wallHX + 7, stileY, z]);
    }
    instanced(10, stileH, 18, stileMat, stilesX, false);

    // ---- 上半墙的竖向壁柱：把大块灰泥分成几段 ----
    const pilMat = new THREE.MeshStandardMaterial({ color: 0x687260, roughness: 0.92 });
    const pilZ = [], pilX = [];
    for (const px of [-2400, -800, 800, 2400]) {
      pilZ.push([px, upY0 + upH / 2, wallHZ - 8], [px, upY0 + upH / 2, -wallHZ + 8]);
    }
    for (const pz of [-2000, 2000]) {
      pilX.push([wallHX - 8, upY0 + upH / 2, pz], [-wallHX + 8, upY0 + upH / 2, pz]);
    }
    instanced(30, upH, 12, pilMat, pilZ, false);
    instanced(12, upH, 30, pilMat, pilX, false);

    // ---- 墙面装饰 ----
    buildWallArt(wallHX, wallHZ, floorY);
    buildCueRack(wallHX, floorY);
    buildSconces(wallHZ, floorY);
    buildNeon(floorY);
  }

  // 灰泥墙的细纹：纯色大平面在透视里像一块塑料板，加一点竖向壁纸纹理
  function wallTexture() {
    const s = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    // 细竖条 + 轻微噪点，远看是墙纸，近看有织理
    for (let x = 0; x < s; x += 12) {
      g.fillStyle = 'rgba(0,0,0,0.045)';
      g.fillRect(x, 0, 2, s);
    }
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 10;
      img.data[i] = Math.max(0, Math.min(255, img.data[i] + n));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + n));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + n));
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 4);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 程序化画框：不做外部图片。9 种风格，每局随机组合。
  function posterTexture(kind, seed) {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 640;
    const g = cv.getContext('2d');
    const rnd = (function () {
      let s = Math.abs(Math.floor((seed == null ? Math.random() * 1e9 : seed * 1000003))) %
        2147483646 + 1;
      return function () {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    })();
    if (kind === 0) {
      g.fillStyle = '#101a13'; g.fillRect(0, 0, 512, 640);
      g.fillStyle = '#d8b25a'; g.font = 'bold 120px serif';
      g.textAlign = 'center'; g.fillText('147', 256, 170);
      g.font = '28px serif'; g.fillStyle = '#cfd8cf';
      g.fillText('A PERFECT BREAK', 256, 230);
      g.strokeStyle = '#6f8f6f'; g.lineWidth = 6;
      g.beginPath(); g.arc(256, 420, 120, 0, Math.PI * 2); g.stroke();
      const cols = ['#d33', '#e8b', '#39c', '#db3', '#3a3', '#742'];
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        g.fillStyle = cols[i];
        g.beginPath(); g.arc(256 + Math.cos(a) * 72, 420 + Math.sin(a) * 72, 26, 0, Math.PI * 2); g.fill();
      }
    } else if (kind === 1) {
      g.fillStyle = '#241a14'; g.fillRect(0, 0, 512, 640);
      g.fillStyle = '#c8a45a';
      for (let i = 0; i < 9; i++) {
        g.globalAlpha = 0.16 + (i % 3) * 0.08;
        g.beginPath(); g.arc(90 + i * 44, 160 + (i % 4) * 70, 54, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      g.fillStyle = '#eee3c8'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center';
      g.fillText('LATE', 256, 470); g.fillText('SESSION', 256, 535);
      g.font = '22px sans-serif'; g.fillStyle = '#c8a45a';
      g.fillText('EVERY FRIDAY · 9 PM', 256, 590);
    } else if (kind === 2) {
      g.fillStyle = '#162019'; g.fillRect(0, 0, 512, 640);
      g.strokeStyle = '#8aa07a'; g.lineWidth = 4;
      g.strokeRect(34, 34, 444, 572);
      g.fillStyle = '#e8e2cf'; g.textAlign = 'center';
      g.font = 'bold 40px serif';
      g.fillText('TABLE', 256, 180); g.fillText('RULES', 256, 230);
      g.font = '22px serif'; g.fillStyle = '#b8c4ad';
      const lines = ['Red first', 'Then colour', 'Call the pocket', 'Chalk is free'];
      for (let i = 0; i < lines.length; i++) g.fillText(lines[i], 256, 320 + i * 54);
    } else if (kind === 3) {
      // 报纸头版
      g.fillStyle = '#e8e2d2'; g.fillRect(0, 0, 512, 640);
      g.fillStyle = '#1a1a1a'; g.textAlign = 'center';
      g.font = 'bold 54px serif'; g.fillText('THE BREAK', 256, 78);
      g.font = '17px serif'; g.fillText('SATURDAY EDITION · ' + (2020 + ((rnd() * 6) | 0)), 256, 108);
      g.fillRect(26, 126, 460, 3);
      g.font = 'bold 34px serif'; g.textAlign = 'left';
      g.fillText('LOCAL PLAYER', 30, 178); g.fillText('CLEARS THE TABLE', 30, 216);
      for (let c = 0; c < 3; c++) {
        for (let i = 0; i < 16; i++) {
          g.fillStyle = 'rgba(30,30,30,' + (0.22 + rnd() * 0.3) + ')';
          g.fillRect(30 + c * 158, 258 + i * 21, 130 - rnd() * 24, 8);
        }
      }
      g.strokeStyle = '#555'; g.lineWidth = 1;
      for (let c = 1; c < 3; c++) { g.beginPath(); g.moveTo(26 + c * 158, 250); g.lineTo(26 + c * 158, 610); g.stroke(); }
    } else if (kind === 4) {
      // 黑白比赛照片感：浅色卡纸边 + 亮一点的球台，不要整幅黑成一块板
      g.fillStyle = '#2a2a28'; g.fillRect(0, 0, 512, 640);
      const gr = g.createRadialGradient(256, 300, 20, 256, 300, 320);
      gr.addColorStop(0, 'rgba(225,225,220,0.85)');
      gr.addColorStop(0.52, 'rgba(140,140,135,0.45)');
      gr.addColorStop(1, 'rgba(20,20,20,0.92)');
      g.fillStyle = gr; g.fillRect(0, 0, 512, 640);
      // 球台
      g.fillStyle = 'rgba(55,55,52,0.9)';
      g.fillRect(40, 360, 432, 210);
      g.strokeStyle = 'rgba(200,200,195,0.55)'; g.lineWidth = 4;
      g.strokeRect(40, 360, 432, 210);
      g.fillStyle = 'rgba(8,8,8,0.92)';
      g.beginPath(); g.ellipse(210, 430, 62, 132, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(212, 268, 46, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(240,240,235,0.85)'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(248, 340); g.lineTo(390, 452); g.stroke();
      g.fillStyle = 'rgba(245,245,240,0.92)';
      g.beginPath(); g.arc(396, 458, 20, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e8e2d2'; g.lineWidth = 16;
      g.strokeRect(8, 8, 496, 624);
      for (let i = 0; i < 700; i++) {
        g.fillStyle = 'rgba(255,255,255,' + (rnd() * 0.07) + ')';
        g.fillRect(rnd() * 512, rnd() * 640, 2, 2);
      }
    } else if (kind === 5) {
      // 球杆广告
      g.fillStyle = '#1a2433'; g.fillRect(0, 0, 512, 640);
      g.save(); g.translate(256, 340); g.rotate(-0.55);
      g.fillStyle = '#c9a45a'; g.fillRect(-260, -8, 520, 16);
      g.fillStyle = '#e8e2cf'; g.fillRect(-260, -8, 44, 16);
      g.restore();
      g.fillStyle = '#ffd93d'; g.textAlign = 'center'; g.font = 'bold 78px sans-serif';
      g.fillText('POWER', 256, 160); g.fillText('LINE', 256, 236);
      g.fillStyle = '#9fb4d0'; g.font = '22px sans-serif';
      g.fillText('ASH · MAPLE · TIP', 256, 560);
    } else if (kind === 6) {
      // 赛程 / 冠军榜
      g.fillStyle = '#0f1a14'; g.fillRect(0, 0, 512, 640);
      g.fillStyle = '#d8b25a'; g.textAlign = 'center'; g.font = 'bold 40px serif';
      g.fillText('CLUB FINAL', 256, 72);
      g.font = '20px serif'; g.fillStyle = '#b8c4ad';
      g.fillText('FRIDAY · 8 PM', 256, 106);
      g.textAlign = 'left'; g.font = '18px monospace';
      const names = ['RONNIE', 'HIGGINS', 'TRUMP', 'DING', 'SELBY', 'JUDD'];
      for (let i = 0; i < 10; i++) {
        g.fillStyle = 'rgba(230,235,225,' + (0.95 - i * 0.06) + ')';
        g.fillText((i + 1) + '  ' + names[(rnd() * names.length) | 0], 60, 180 + i * 42);
        g.fillStyle = '#d8b25a';
        g.fillText(String(50 + ((rnd() * 120) | 0)), 400, 180 + i * 42);
      }
    } else if (kind === 7) {
      // 包豪斯几何
      g.fillStyle = '#e8e2d2'; g.fillRect(0, 0, 512, 640);
      const cols = ['#c8402a', '#e0a81e', '#1e5a8a', '#1a1a1a', '#d8d2c2'];
      for (let i = 0; i < 7; i++) {
        g.fillStyle = cols[(rnd() * cols.length) | 0];
        if (rnd() < 0.5) {
          g.fillRect(rnd() * 380, rnd() * 500, 60 + rnd() * 160, 60 + rnd() * 160);
        } else {
          g.beginPath(); g.arc(80 + rnd() * 350, 80 + rnd() * 480, 30 + rnd() * 90, 0, Math.PI * 2); g.fill();
        }
      }
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 2;
      for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(0, i * 106); g.lineTo(512, i * 106); g.stroke(); }
    } else {
      // 程序化“星空”：深蓝底 + 漩涡 + 星点（致敬风格，不是复制名画）
      g.fillStyle = '#0d1a33'; g.fillRect(0, 0, 512, 640);
      for (let i = 0; i < 34; i++) {
        g.strokeStyle = 'rgba(' + (60 + rnd() * 120 | 0) + ',' +
          (100 + rnd() * 100 | 0) + ',' + (180 + rnd() * 70 | 0) + ',' + (0.16 + rnd() * 0.3) + ')';
        g.lineWidth = 3 + rnd() * 7;
        g.beginPath();
        const cx = rnd() * 512, cy = rnd() * 640, r = 18 + rnd() * 90;
        for (let a = 0; a < Math.PI * 2; a += 0.16) {
          const rr = r * (0.55 + 0.45 * Math.sin(a * 3 + i));
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
      for (let i = 0; i < 160; i++) {
        g.fillStyle = 'rgba(255,240,200,' + (0.3 + rnd() * 0.7) + ')';
        const r = rnd() * 2.2;
        g.beginPath(); g.arc(rnd() * 512, rnd() * 640, r, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgba(240,220,120,0.85)';
      g.beginPath(); g.arc(410, 130, 34, 0, Math.PI * 2); g.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  let artRoot = null;
  let artSpec = [];
  let artArgs = null;
  let wallExtrasBuilt = false;

  function buildWallArt(wallHX, wallHZ, floorY) {
    artArgs = { wallHX: wallHX, wallHZ: wallHZ, floorY: floorY };
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a1b10, roughness: 0.55 });
    const frameMat2 = new THREE.MeshStandardMaterial({ color: 0x8a6a32, roughness: 0.38, metalness: 0.4 });
    if (!artRoot) {
      cafeSeed = (Date.now() % 2147483646) + 1;
      artRoot = new THREE.Group();
      scene.add(artRoot);
    } else {
      disposeGroup(artRoot);
      artRoot.clear();
    }
    if (!artSpec.length) {
      // 墙面槽位：避开窗、钢琴、球杆架、挂钟、壁灯；每局只在这些槽位附近抖动。
      artSpec = [
        { x: wallHX - 12, y: floorY + 980, z: -900, ry: -Math.PI / 2, w: 320, h: 400, jx: 0, jz: 220 },
        { x: wallHX - 12, y: floorY + 1020, z: 900, ry: -Math.PI / 2, w: 380, h: 300, jx: 0, jz: 240 },
        { x: wallHX - 12, y: floorY + 980, z: 1350, ry: -Math.PI / 2, w: 340, h: 260, jx: 0, jz: 160 },
        { x: -1400, y: floorY + 1010, z: -wallHZ + 12, ry: 0, w: 300, h: 380, jx: 180, jz: 0 },
        { x: 1400, y: floorY + 990, z: -wallHZ + 12, ry: 0, w: 360, h: 280, jx: 190, jz: 0 },
        { x: -wallHX + 12, y: floorY + 1010, z: -1750, ry: Math.PI / 2, w: 280, h: 350, jx: 0, jz: 120 },
        { x: -1900, y: floorY + 1020, z: wallHZ - 12, ry: Math.PI, w: 380, h: 300, jx: 220, jz: 0 },
        { x: 1900, y: floorY + 1020, z: wallHZ - 12, ry: Math.PI, w: 320, h: 400, jx: 220, jz: 0 },
      ];
    }

    const count = 5 + ((cafeRand() * 5) | 0);       // 5–9 幅
    const picked = artSpec.slice();
    for (let i = picked.length - 1; i > 0; i--) {
      const j = (cafeRand() * (i + 1)) | 0;
      const tmp = picked[i]; picked[i] = picked[j]; picked[j] = tmp;
    }
    for (let i = 0; i < Math.min(count, picked.length); i++) {
      const s = picked[i];
      const k = (cafeRand() * 9) | 0;
      const sc = 0.82 + cafeRand() * 0.34;
      const w = s.w * sc, h = s.h * sc;
      const x = s.x + (cafeRand() - 0.5) * s.jx;
      const z = s.z + (cafeRand() - 0.5) * s.jz;
      const g = new THREE.Group();
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(w + 30, h + 30, 15),
        cafeRand() < 0.3 ? frameMat2 : frameMat
      );
      // 挂画在墙上，不参与主光投影；否则窗光会在台呢/地板上投出大黑框。
      frame.castShadow = false;
      g.add(frame);
      const pic = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: posterTexture(k, cafeRand() * 9999), roughness: 0.82 })
      );
      pic.position.z = 8;
      g.add(pic);
      g.position.set(x, s.y + (cafeRand() - 0.5) * 90, z);
      g.rotation.y = s.ry;
      artRoot.add(g);
    }

    // 固定墙面件只建一次；重开一局只重刷挂画。
    if (!wallExtrasBuilt) {
      wallExtrasBuilt = true;
      makeClock(wallHX - 12, floorY + 1120, -1980, -Math.PI / 2);
      makeLeaderboard(wallHX - 12, floorY + 1120, -2380, -Math.PI / 2);
      makeDoor(-2350, wallHZ - 14, floorY, Math.PI);
      makeDartboard(wallHX - 12, floorY + 1120, 1700, -Math.PI / 2);
      makeCalendar(wallHX - 12, floorY + 840, 2260, -Math.PI / 2);
    }
  }

  function makeDartboard(x, y, z, ry) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    const cx = 128, cy = 128;
    const rings = [
      [122, '#2b2118'], [112, '#c9b98e'], [92, '#1d1d1d'],
      [78, '#b23a2e'], [64, '#1f6b3a'], [44, '#1d1d1d'],
      [34, '#b23a2e'], [22, '#1f6b3a'], [12, '#c9b98e'],
    ];
    for (const [r, col] of rings) {
      g.fillStyle = col;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    }
    // 20 个扇区线
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.4;
    for (let i = 0; i < 20; i++) {
      const a = i / 20 * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);
      g.lineTo(cx + Math.cos(a) * 112, cy + Math.sin(a) * 112);
      g.stroke();
    }
    g.fillStyle = '#1d1d1d';
    g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;

    const group = new THREE.Group();
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(124, 9, 8, 32),
      new THREE.MeshStandardMaterial({ color: 0x2a1b10, roughness: 0.6 })
    );
    group.add(rim);
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(122, 36),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })
    );
    face.position.z = 4;
    group.add(face);

    // 两支插在靶上的飞镖：金属杆 + 红/黑尾翼
    function makeDart(dx, dy, rz, flightColor) {
      const g = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: 0xc8c8c0, roughness: 0.25, metalness: 0.85 });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 30, 8), steel);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.z = 20;
      g.add(shaft);
      const point = new THREE.Mesh(new THREE.ConeGeometry(1.2, 8, 8), steel);
      point.rotation.x = -Math.PI / 2;
      point.position.z = 4;
      g.add(point);
      const flightMat = new THREE.MeshStandardMaterial({ color: flightColor, roughness: 0.7, side: THREE.DoubleSide });
      const f1 = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), flightMat);
      f1.position.z = 35; f1.rotation.y = Math.PI / 2;
      g.add(f1);
      const f2 = new THREE.Mesh(new THREE.PlaneGeometry(9, 14), flightMat);
      f2.position.z = 35;
      g.add(f2);
      g.position.set(dx, dy, 2);
      g.rotation.z = rz;
      group.add(g);
    }
    makeDart(38, -22, 0.35, 0xd23a2e);
    makeDart(-52, 31, -0.55, 0x2a7a4a);

    group.position.set(x, y, z);
    group.rotation.y = ry;
    scene.add(group);
  }

  function drawClockFace(g, date) {
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = '#e9e1cc'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2a2118'; g.font = 'bold 22px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      g.fillText(String(i === 0 ? 12 : i), 128 + Math.cos(a) * 94, 128 + Math.sin(a) * 94);
    }
    const h = date.getHours() % 12, m = date.getMinutes(), s = date.getSeconds();
    const ah = (h + m / 60) / 12 * Math.PI * 2 - Math.PI / 2;
    const am = (m + s / 60) / 60 * Math.PI * 2 - Math.PI / 2;
    const as = s / 60 * Math.PI * 2 - Math.PI / 2;
    g.lineCap = 'round';
    g.strokeStyle = '#2a2118';
    g.lineWidth = 9;
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(ah) * 58, 128 + Math.sin(ah) * 58); g.stroke();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(am) * 88, 128 + Math.sin(am) * 88); g.stroke();
    g.strokeStyle = '#b23a2e'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(as) * 96, 128 + Math.sin(as) * 96); g.stroke();
    g.fillStyle = '#8a6a32'; g.beginPath(); g.arc(128, 128, 8, 0, Math.PI * 2); g.fill();
  }

  function makeClock(x, y, z, ry) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    drawClockFace(g, new Date());
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    clockFace = { cv: cv, ctx: g, tex: tex, sec: new Date().getSeconds() };

    const ggroup = new THREE.Group();
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(128, 12, 10, 40),
      new THREE.MeshStandardMaterial({ color: 0x8a6a32, roughness: 0.35, metalness: 0.55 })
    );
    ggroup.add(rim);
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(124, 40),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })
    );
    face.position.z = 3;
    ggroup.add(face);
    ggroup.position.set(x, y, z);
    ggroup.rotation.y = ry;
    scene.add(ggroup);
    registerInteractable(ggroup, 'clock');
  }

  // 墙上挂历：读取浏览器日期画当月网格，点一下由 main.js 打开日期面板。
  function makeCalendar(x, y, z, ry) {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 640;
    const g = cv.getContext('2d');
    function draw() {
      const now = new Date();
      const yy = now.getFullYear(), mm = now.getMonth(), dd = now.getDate();
      g.fillStyle = '#efe5cd'; g.fillRect(0, 0, 512, 640);
      g.fillStyle = '#6c1f2a'; g.fillRect(0, 0, 512, 104);
      g.fillStyle = '#f7edd8'; g.textAlign = 'center';
      g.font = '700 38px Georgia, serif';
      const MN = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY',
        'AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
      g.fillText(MN[mm] + '  ' + yy, 256, 66);
      g.fillStyle = 'rgba(60,40,20,0.12)'; g.fillRect(0, 104, 512, 2);
      g.font = '700 22px Arial, sans-serif';
      g.fillStyle = '#5a3c22';
      const WD = ['S','M','T','W','T','F','S'];
      for (let i = 0; i < 7; i++) g.fillText(WD[i], 40 + i * 72, 146);
      const first = new Date(yy, mm, 1).getDay();
      const days = new Date(yy, mm + 1, 0).getDate();
      g.font = '26px Arial, sans-serif';
      for (let d = 1; d <= days; d++) {
        const idx = first + d - 1;
        const col = idx % 7, row = (idx / 7) | 0;
        const cx = 40 + col * 72, cy = 190 + row * 66;
        if (d === dd) {
          g.fillStyle = '#b3273a';
          g.beginPath(); g.arc(cx, cy - 8, 22, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#fff8ea';
        } else {
          g.fillStyle = (col === 0 || col === 6) ? '#9a5a4a' : '#3a2a1a';
        }
        g.fillText(String(d), cx, cy);
      }
      g.fillStyle = 'rgba(90,60,30,0.55)';
      g.font = '18px Arial, sans-serif';
      g.textAlign = 'left';
      g.fillText('SNOOKER CLUB', 24, 620);
      g.textAlign = 'right';
      g.fillText('EST. 1998', 488, 620);
    }
    draw();
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    const grp = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(292, 402, 18),
      new THREE.MeshStandardMaterial({ map: woodTexture(2, 1), color: 0x3a2414, roughness: 0.55 })
    );
    grp.add(frame);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(262, 372),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })
    );
    face.position.z = 10;
    grp.add(face);
    grp.position.set(x, y, z);
    grp.rotation.y = ry;
    scene.add(grp);
    registerInteractable(grp, 'calendar');
  }

  // 房间入口：关着的木门。没有门会像密室，门框/门板/把手给房间一个“出口”。
  function makeDoor(x, z, floorY, ry) {
    const group = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x3a2416, roughness: 0.66,
    });
    const panelMat = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x5a3420, roughness: 0.58,
    });
    const W = 320, H = 820, T = 34;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + T * 2, H + T, 22), frameMat);
    frame.position.y = floorY + H / 2;
    frame.castShadow = true; frame.receiveShadow = true;
    group.add(frame);

    const door = new THREE.Mesh(new THREE.BoxGeometry(W, H, 12), panelMat);
    door.position.set(0, floorY + H / 2, 10);
    door.castShadow = true; door.receiveShadow = true;
    group.add(door);

    // 两块内凹门板：不用贴图也能看出是木门。
    const insetMat = new THREE.MeshStandardMaterial({
      color: 0x3d2314, roughness: 0.7,
    });
    for (const [py, ph] of [[floorY + 520, 300], [floorY + 210, 300]]) {
      const inset = new THREE.Mesh(new THREE.BoxGeometry(W - 74, ph, 4), insetMat);
      inset.position.set(0, py, 17);
      group.add(inset);
    }

    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(10, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.28, metalness: 0.75 })
    );
    knob.position.set(W / 2 - 36, floorY + 430, 20);
    group.add(knob);

    group.position.set(x, 0, z);
    group.rotation.y = ry;
    scene.add(group);
  }

  // ----------------------------------------------------------------
  //  墙上排行榜：时钟旁边的一块黑板，点击打开完整榜单。
  // ----------------------------------------------------------------
  function drawLeaderboard(entries, title) {
    if (!leaderboardCanvas) return;
    const g = leaderboardCanvas.getContext('2d');
    const w = leaderboardCanvas.width, h = leaderboardCanvas.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#120e0a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a6a32';
    g.lineWidth = 8;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#ffd93d';
    g.font = '700 28px Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText(title || 'LEADERBOARD', w / 2, 42);
    g.strokeStyle = 'rgba(255,217,61,0.35)';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(24, 56); g.lineTo(w - 24, 56); g.stroke();

    g.textAlign = 'left';
    g.font = '18px Arial, sans-serif';
    const rows = entries || [];
    if (!rows.length) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.textAlign = 'center';
      g.fillText('No records yet', w / 2, h / 2);
    } else {
      for (let i = 0; i < Math.min(8, rows.length); i++) {
        const e = rows[i];
        const y = 88 + i * 31;
        g.fillStyle = i === 0 ? '#ffd93d' : 'rgba(255,255,255,0.78)';
        g.fillText((i + 1) + '.', 26, y);
        g.fillStyle = i === 0 ? '#fff3c4' : 'rgba(255,255,255,0.86)';
        g.fillText(String(e.name || 'Player').slice(0, 12), 52, y);
        g.textAlign = 'right';
        g.fillStyle = i === 0 ? '#ffd93d' : 'rgba(255,255,255,0.72)';
        g.fillText(String(e.score || 0), w - 118, y);
        g.fillStyle = 'rgba(255,255,255,0.50)';
        g.fillText(formatBoardTime(e.timeMs), w - 26, y);
        g.textAlign = 'left';
      }
    }
    if (leaderboardTex) leaderboardTex.needsUpdate = true;
  }

  function formatBoardTime(ms) {
    const sec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function makeLeaderboard(x, y, z, ry) {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 360;
    leaderboardCanvas = cv;
    leaderboardTex = new THREE.CanvasTexture(cv);
    leaderboardTex.encoding = THREE.sRGBEncoding;
    drawLeaderboard(leaderboardEntries, 'LEADERBOARD');

    const group = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(380, 268, 14),
      new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.62, metalness: 0.08 })
    );
    frame.castShadow = true;
    group.add(frame);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 250),
      new THREE.MeshStandardMaterial({ map: leaderboardTex, roughness: 0.88 })
    );
    face.position.z = 8;
    group.add(face);
    group.position.set(x, y, z);
    group.rotation.y = ry;
    scene.add(group);
    leaderboardMesh = group;
    registerInteractable(group, 'board');
  }

  // 墙上的球杆架：三根竖放的杆 + 黄铜托。整组注册成可点击对象，
  // 点它打开“对局设置”（项目 + 双方选手）。
  function buildCueRack(wallHX, floorY) {
    const x = wallHX - 14, z = -1500;
    const g = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(16, 1120, 380),
      new THREE.MeshStandardMaterial({ map: woodTexture(3, 1), color: 0x412816, roughness: 0.6 })
    );
    board.position.set(x, floorY + 690, z);
    g.add(board);

    const brass = new THREE.MeshStandardMaterial({ color: 0x9a7a3a, roughness: 0.4, metalness: 0.5 });
    for (const dz of [-120, 0, 120]) {
      const cue = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 5.2, 1060, 10),
        new THREE.MeshStandardMaterial({ color: 0xb98a4e, roughness: 0.4 })
      );
      cue.position.set(x - 18, floorY + 700, z + dz);
      cue.rotation.z = 0.012 * (dz / 120);
      cue.castShadow = true;
      g.add(cue);

      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 3.2, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0x2b5a78, roughness: 0.75 })
      );
      tip.position.set(x - 18 - Math.sin(0.012 * (dz / 120)) * 530, floorY + 1236, z + dz);
      g.add(tip);

      for (const yy of [floorY + 340, floorY + 1040]) {
        const clip = new THREE.Mesh(new THREE.TorusGeometry(11, 3.5, 8, 14), brass);
        clip.rotation.x = Math.PI / 2;
        clip.position.set(x - 18, yy, z + dz);
        g.add(clip);
      }
    }
    registerInteractable(g, 'rack');
    scene.add(g);
  }

  // 壁灯：两盏，暖色小光池；灯罩自发光，PointLight 只照附近
  function buildSconces(wallHZ, floorY) {
    const brass = new THREE.MeshStandardMaterial({ color: 0x9a7a3a, roughness: 0.4, metalness: 0.55 });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x3a2a1a, roughness: 0.55, side: THREE.DoubleSide,
      emissive: 0xffa850, emissiveIntensity: 0.55,
    });
    // 避开墙上的海报（海报中心在 x=±1400），挪到两侧靠边位置
    for (const sx of [-2200, 2200]) {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.BoxGeometry(110, 150, 14), brass);
      plate.position.z = 8;
      g.add(plate);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 150, 10), brass);
      arm.rotation.x = Math.PI / 2;
      arm.position.set(0, 20, 90);
      g.add(arm);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(46, 86, 72, 18, 1, true), shadeMat);
      shade.position.set(0, 30, 170);
      g.add(shade);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(15, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
      );
      bulb.position.set(0, 24, 170);
      g.add(bulb);

      // 真实光源：每盏壁灯一盏短距离 PointLight，只照亮附近墙面和家具。
      // 不投影，控制成本；再加一块 additive 光斑，让墙上有明显的暖色光晕。
      // 用向下的 SpotLight 而不是 PointLight：壁灯只往下面照，
      // 不在天花板上打出一片亮斑（那看起来像光从屋顶穿出去）。
      const pl = new THREE.SpotLight(0xffb060, 0.55, 950, 1.05, 0.95, 1);
      pl.position.set(0, 14, 150);
      pl.target.position.set(0, -260, 190);
      g.add(pl);
      g.add(pl.target);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: bokehTexture(), color: 0xffb060, transparent: true, opacity: 0.34,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      sp.scale.set(520, 420, 1);
      sp.position.set(0, 20, 30);
      g.add(sp);

      g.position.set(sx, floorY + 900, -wallHZ + 6);
      scene.add(g);
    }
  }

  // 后吧台上方的霓虹 "147"：自发光面片 + 一盏很弱的红色点光
  function buildNeon(floorY) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 320;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 1024, 320);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#ff5a3a'; g.shadowBlur = 34;
    g.strokeStyle = '#ff7a52'; g.lineWidth = 10;
    g.strokeRect(190, 36, 644, 248);
    g.fillStyle = '#ffd0a0'; g.font = 'bold 190px serif';
    g.fillText('147', 512, 168);
    g.shadowBlur = 10;
    g.fillStyle = '#ff9a6a'; g.font = 'bold 42px sans-serif';
    g.fillText('S N O O K E R', 512, 292);
    const tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;

    neonSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1250, 320),
      new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.92, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      })
    );
    // 不挂在后墙上（会被酒架和瓶子挡住），改成**悬挂在后吧台前方**的霓虹灯牌。
    // 两根细吊绳接到天花板，牌子正对室内，轨道机位一眼能看到。
    const signY = floorY + 1000;
    neonSign.position.set(0, signY, 1900);
    neonSign.rotation.y = Math.PI;
    scene.add(neonSign);

    const cordMat = new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 0.8 });
    for (const cx of [-520, 520]) {
      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(1.6, 1.6, CEIL_Y - (signY + 160), 6),
        cordMat
      );
      cord.position.set(cx, (CEIL_Y + signY + 160) / 2, 1900);
      scene.add(cord);
    }

    neonLight = new THREE.PointLight(0xff6a3a, neonBase, 1300, 2);
    neonLight.position.set(0, signY - 40, 1850);
    scene.add(neonLight);
  }

  // 浮尘：Points 一次 draw call，只在透视机里明显，俯视时几乎看不见
  function buildDust() {
    const n = 260;
    const pos = new Float32Array(n * 3);
    dustData = new Float32Array(n * 6);          // [baseX, baseZ, baseY, speed, phase, drift]
    for (let i = 0; i < n; i++) {
      const bx = (Math.random() - 0.5) * 5200;
      const bz = (Math.random() - 0.5) * 4400;
      const by = FLOOR_Y + 100 + Math.random() * (WALL_H - 200);
      pos[i * 3] = bx;
      pos[i * 3 + 1] = by;
      pos[i * 3 + 2] = bz;
      dustData[i * 6] = bx;
      dustData[i * 6 + 1] = bz;
      dustData[i * 6 + 2] = by;
      dustData[i * 6 + 3] = 5 + Math.random() * 16;
      dustData[i * 6 + 4] = Math.random() * Math.PI * 2;
      dustData[i * 6 + 5] = 4 + Math.random() * 14;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffe6c0, size: 2.4, transparent: true, opacity: 0.28,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    dust = new THREE.Points(geo, mat);
    dust.frustumCulled = false;
    scene.add(dust);
  }

  // ================================================================
  //  休闲区家具（第八轮起，第十轮扩充）：吧台 + 吧凳 + 咖啡桌 + 椅子 + 酒杯
  //
  //  全部用 three.js 自带图元拼（Box / Cylinder / Torus / Lathe），零外部模型：
  //  椅子是盒子拼的，桌腿是圆柱，酒杯与酒瓶是 LatheGeometry 车削 ——
  //  剖面用 Vector2 绕 Y 轴旋一圈，这是 three.js 官方文档里酒杯/酒瓶的
  //  标准做法（LatheGeometry 的典型用例就是花瓶、酒杯、瓶子）。
  //  远处家具不做真实投影：主光的 shadow camera 只罩住台面附近，
  //  所以统一铺一层半透明圆片/矩形当假接触阴影，避免“浮空”。
  //
  //  位置全部在正交俯视视野（W×H）之外，手打瞄准时看不到，也不会挡台；
  //  默认的 3D Orbit 机位从 -Z 方向看过来，+Z 侧的吧台正好当背景。
  //  比例尺：C.SCALE ≈ 0.381 px/mm，即 1000px ≈ 2.6m。
  // ================================================================
  // 后吧台酒架：每局重建的小物件组（瓶/杯/水果/横倒瓶）。
  let barShelfSpec = [];
  let barPropRoot = null;
  let barPropsBuilder = null;

  function buildSideFurniture() {
    const floorY = FLOOR_Y + 1;

    // ---------- 材质（全屋共用，别为每个物件新建） ----------
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x5a3420, roughness: 0.62,
    });
    const darkWood = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x3d2314, roughness: 0.66,
    });
    const counterWood = new THREE.MeshStandardMaterial({
      map: woodTexture(3, 1), color: 0x6b3d22, roughness: 0.55,
    });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.88 });
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0x5c2026, roughness: 0.92 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.32, metalness: 0.75 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdfeee8, roughness: 0.06, metalness: 0.05,
      transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false,
    });
    const wineMat = new THREE.MeshStandardMaterial({
      color: 0x7d1224, roughness: 0.25, transparent: true, opacity: 0.88,
    });
    const candleMat = new THREE.MeshStandardMaterial({
      color: 0xffcf8a, emissive: 0xffa040, emissiveIntensity: 2.0, roughness: 0.5,
    });
    // 酒瓶颜色：绿/琥珀/深紫/香槟金，再加两支透明感和一支蓝色利口酒。
    // 颜色多了，三层酒架才不像同一批货复制出来的。
    const bottleMats = [
      new THREE.MeshStandardMaterial({ color: 0x1d4a2a, roughness: 0.22, metalness: 0.08 }),
      new THREE.MeshStandardMaterial({ color: 0x6a3a10, roughness: 0.25, metalness: 0.08 }),
      new THREE.MeshStandardMaterial({ color: 0x2b2338, roughness: 0.20, metalness: 0.12 }),
      new THREE.MeshStandardMaterial({ color: 0x8a6a1a, roughness: 0.28, metalness: 0.10 }),
      new THREE.MeshStandardMaterial({ color: 0x9a8a5a, roughness: 0.18, metalness: 0.06, transparent: true, opacity: 0.78 }),
      new THREE.MeshStandardMaterial({ color: 0x1b4b6a, roughness: 0.22, metalness: 0.10 }),
      new THREE.MeshStandardMaterial({ color: 0x5a1418, roughness: 0.26, metalness: 0.08 }),
      new THREE.MeshStandardMaterial({ color: 0x3a4a2a, roughness: 0.20, metalness: 0.08 }),
    ];
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false,
    });

    // 假接触阴影：圆片给椅子/凳子/小桌，矩形给吧台。
    function contact(x, z, r, op) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), shadowMat.clone());
      m.material.opacity = op == null ? 0.26 : op;
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, floorY + 1.6, z);
      m.renderOrder = 1;
      scene.add(m);
    }
    function contactRect(x, z, w, d, op) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shadowMat.clone());
      m.material.opacity = op == null ? 0.22 : op;
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, floorY + 1.6, z);
      m.renderOrder = 1;
      scene.add(m);
    }

    function add(mesh, x, y, z, ry, noShadow) {
      mesh.position.set(x, y, z);
      if (ry) mesh.rotation.y = ry;
      mesh.castShadow = !noShadow;
      mesh.receiveShadow = !noShadow;
      scene.add(mesh);
      return mesh;
    }

    // ---------- 椅子：座面 + 四条腿 + 靠背（朝本地 -X） ----------
    // 上一版座面高 430px≈1.1m、靠背再高 520px，整把椅子 2.5m —— 太高太细。
    // 现在按真实比例：座面 190px≈0.5m，靠背顶 375px≈0.98m，腿 22px≈6cm。
    //
    // 性能：每把椅子 11 个网格 × 6 把 = 66 次 draw call。改成**按部件分批
    // InstancedMesh**（座面/坐垫/椅腿/靠背柱/横档各 1 次），总共约 7 次。
    const chairSpecs = [];
    function makeChair(x, z, ry) {
      chairSpecs.push({ x: x, z: z, ry: ry });
      contact(x, z, 130, 0.20);
    }

    function buildChairs() {
      const seatH = 190, seatW = 200, seatD = 210, legT = 22;
      const specs = chairSpecs;
      if (!specs.length) return;
      const base = specs.map(s => new THREE.Matrix4()
        .makeTranslation(s.x, floorY, s.z)
        .multiply(new THREE.Matrix4().makeRotationY(s.ry)));

      function parts(geo, mat, locals, cast) {
        const m = new THREE.InstancedMesh(geo, mat, specs.length * locals.length);
        let k = 0;
        for (let i = 0; i < specs.length; i++) {
          for (let j = 0; j < locals.length; j++) {
            const local = new THREE.Matrix4().makeTranslation(locals[j][0], locals[j][1], locals[j][2]);
            m.setMatrixAt(k++, base[i].clone().multiply(local));
          }
        }
        m.instanceMatrix.needsUpdate = true;
        m.castShadow = !!cast;
        m.receiveShadow = true;
        scene.add(m);
      }

      parts(new THREE.BoxGeometry(seatD, 22, seatW), woodMat, [[0, seatH, 0]], true);
      parts(new THREE.BoxGeometry(seatD - 16, 12, seatW - 16), fabricMat, [[0, seatH + 17, 0]], true);
      const legs = [];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        legs.push([sx * (seatD / 2 - 16), seatH / 2, sz * (seatW / 2 - 16)]);
      }
      parts(new THREE.BoxGeometry(legT, seatH, legT), darkWood, legs, true);
      // 靠背在本地 +X，坐在椅子上的人面朝 -X（由 ry 转到面向桌子）
      parts(new THREE.BoxGeometry(22, 180, 22), darkWood, [
        [seatD / 2 - 14, seatH + 90, -(seatW / 2 - 14)],
        [seatD / 2 - 14, seatH + 90, (seatW / 2 - 14)],
      ], true);
      parts(new THREE.BoxGeometry(18, 44, seatW - 12), woodMat, [[seatD / 2 - 14, seatH + 168, 0]], true);
      parts(new THREE.BoxGeometry(14, 22, seatW - 60), darkWood, [[seatD / 2 - 14, seatH + 96, 0]], true);
    }

    // 椅子摆到桌子周围：a 是椅子相对桌心的极角
    function chairAtTable(cx, cz, tableR, a) {
      const x = cx + Math.cos(a) * tableR;
      const z = cz + Math.sin(a) * tableR;
      const dx = cx - x, dz = cz - z;
      // 本地 -X 经 rotY 后 → (-cosθ, 0, sinθ)，令它朝向桌心
      makeChair(x, z, Math.atan2(dz, -dx));
    }

    // ---------- 酒杯 / 酒瓶：LatheGeometry 车削 ----------
    const glassGeo = new THREE.LatheGeometry(
      [
        [0, 0], [30, 0], [32, 3], [9, 8], [5.5, 18], [5.5, 50],
        [8, 56], [24, 63], [30, 76], [27, 88], [23, 94],
      ].map(p => new THREE.Vector2(p[0], p[1])), 20
    );
    const wineGeo = new THREE.LatheGeometry(
      [[0, 50], [17, 50], [23, 61], [20, 68], [0, 68]]
        .map(p => new THREE.Vector2(p[0], p[1])), 18
    );
    function makeGlass(x, y, z, s, parent) {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.scale.setScalar(s || 1);
      const g = new THREE.Mesh(glassGeo, glassMat);
      g.renderOrder = 3;
      group.add(g);
      const w = new THREE.Mesh(wineGeo, wineMat);
      w.renderOrder = 2;
      group.add(w);
      (parent || scene).add(group);
      registerInteractable(group, 'glass');
      return group;
    }

    // 三种瓶型：葡萄酒瓶（高肩）、烈酒瓶（方肩短颈）、啤酒瓶（细长）
    const bottleGeos = [
      new THREE.LatheGeometry(
        [
          [0, 0], [16, 0], [18, 5], [18, 58], [16, 70], [10, 78],
          [7, 88], [7, 104], [9, 108], [7, 112], [0, 112],
        ].map(p => new THREE.Vector2(p[0], p[1])), 16
      ),
      new THREE.LatheGeometry(
        [
          [0, 0], [19, 0], [21, 5], [21, 64], [19, 72], [9, 82],
          [7, 92], [10, 98], [7, 102], [0, 102],
        ].map(p => new THREE.Vector2(p[0], p[1])), 14
      ),
      new THREE.LatheGeometry(
        [
          [0, 0], [12, 0], [14, 4], [14, 78], [12, 88], [7, 96],
          [6, 116], [8, 120], [6, 124], [0, 124],
        ].map(p => new THREE.Vector2(p[0], p[1])), 12
      ),
    ];
    function makeBottle(x, y, z, s, mi, ry, tilt, geoIdx, parent) {
      const b = new THREE.Mesh(
        bottleGeos[geoIdx === undefined ? (mi % bottleGeos.length) : geoIdx],
        bottleMats[mi % bottleMats.length]
      );
      b.position.set(x, y, z);
      b.scale.setScalar(s || 1);
      b.rotation.y = ry || 0;
      if (tilt) b.rotation.z = tilt;
      b.castShadow = true;
      (parent || scene).add(b);
      registerInteractable(b, 'bottle');
      return b;
    }

    // 架子上的小酒杯：非对称摆放，别像阅兵
    function shelfGlass(x, y, z, s, parent) {
      const g = new THREE.Mesh(glassGeo, glassMat);
      g.position.set(x, y, z);
      g.scale.setScalar(s || 1);
      g.renderOrder = 3;
      (parent || scene).add(g);
      registerInteractable(g, 'glass');
      return g;
    }

    // 咖啡区家具改成每局随机的 buildCafeSet()，见 buildRoom。

    // ---------- 生活细节：盆栽、蜡烛青烟、偶尔的苍蝇 ----------
    // 参考 three.js 社区常见的 "wind sway + particle smoke + bezier fly" 做法，
    // 但这里只用基本图元，不引外部模型/贴图。
    function buildPlant(px, pz) {
      const potMat = new THREE.MeshStandardMaterial({ color: 0x5b3b2a, roughness: 0.82 });
      const soilMat = new THREE.MeshStandardMaterial({ color: 0x24170f, roughness: 1 });
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x3d6b3a, roughness: 0.78, side: THREE.DoubleSide,
      });
      const root = new THREE.Group();
      root.position.set(px, floorY, pz);
      ceilingVis.push(root);            // 俯视时藏掉，避免挡台面
      scene.add(root);

      const pot = new THREE.Mesh(new THREE.CylinderGeometry(46, 34, 74, 18), potMat);
      pot.position.y = 37;
      pot.castShadow = true; pot.receiveShadow = true;
      root.add(pot);
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 5, 18), soilMat);
      soil.position.y = 75;
      root.add(soil);

      // 单片草叶：底部收窄、顶部尖，绕基点摆动
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.quadraticCurveTo(8, 42, 2, 126);
      shape.quadraticCurveTo(-1, 70, -7, 0);
      shape.lineTo(0, 0);
      const bladeGeo = new THREE.ShapeGeometry(shape, 6);
      for (let i = 0; i < 26; i++) {
        const m = new THREE.Mesh(bladeGeo, leafMat);
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * 24;
        m.position.set(Math.cos(a) * rr, 76, Math.sin(a) * rr);
        m.rotation.y = Math.random() * Math.PI * 2;
        const lean = (Math.random() - 0.5) * 0.5;
        m.rotation.z = lean;
        m.castShadow = false;
        root.add(m);
        plantBlades.push({
          m: m, lean: lean, phase: Math.random() * Math.PI * 2,
          amp: 0.018 + Math.random() * 0.022,
        });
      }
    }

    // 青烟贴图：中心亮、边缘透明的软圆
    function smokeTexture() {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d');
      const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(220,220,215,0.55)');
      grad.addColorStop(0.45, 'rgba(190,190,185,0.18)');
      grad.addColorStop(1, 'rgba(180,180,175,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(cv);
      tex.encoding = THREE.sRGBEncoding;
      return tex;
    }

    function buildCandleSmoke() {
      const tex = smokeTexture();
      const root = new THREE.Group();
      ceilingVis.push(root);
      scene.add(root);
      for (let i = 0; i < candleFlames.length; i++) {
        const f = candleFlames[i];
        for (let k = 0; k < 7; k++) {
          const mat = new THREE.SpriteMaterial({
            map: tex, color: 0xcccccc, transparent: true, opacity: 0,
            depthWrite: false,
          });
          const s = new THREE.Sprite(mat);
          s.scale.set(5, 5, 1);
          s.position.set(f.m.position.x, f.m.position.y + 10, f.m.position.z);
          root.add(s);
          smokePuffs.push({
            s: s, baseX: f.m.position.x, baseY: f.m.position.y + 8,
            baseZ: f.m.position.z,
            phase: Math.random() * 1.6, dur: 2.8 + Math.random() * 1.8,
            drift: 4 + Math.random() * 7,
          });
        }
      }
    }

    function buildFly() {
      flyRoot = new THREE.Group();
      ceilingVis.push(flyRoot);
      scene.add(flyRoot);
      flyGroup = new THREE.Group();
      flyGroup.visible = false;
      flyRoot.add(flyGroup);

      const body = new THREE.Mesh(
        new THREE.SphereGeometry(2.8, 8, 6),
        new THREE.MeshStandardMaterial({ color: 0x17140f, roughness: 0.55 })
      );
      body.scale.set(0.85, 0.7, 1.45);
      flyGroup.add(body);

      const wingMat = new THREE.MeshBasicMaterial({
        color: 0x9aa09a, transparent: true, opacity: 0.38,
        side: THREE.DoubleSide, depthWrite: false,
      });
      for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.4), wingMat);
        w.position.set(sx * 3.2, 1.4, 0);
        w.rotation.y = sx * 0.35;
        flyGroup.add(w);
        flyWings.push({ m: w, side: sx });
      }
      flyGroup.userData = {
        target: new THREE.Vector3(0, 420, 0),
        speed: 95, next: 0,
        showUntil: 0, hideUntil: 6 + Math.random() * 10,
      };
    }

    buildPlant(-2380, 1260);
    buildCandleSmoke();
    buildFly();

    buildChairs();          // 所有椅子登记完，一次性提交 InstancedMesh

    // ================================================================
    //  吧台：+Z 侧，默认 3D Orbit 机位正对它
    //  比例：吧台高 440px≈1.15m、深 360px≈0.94m、长 2500px≈6.5m
    // ================================================================
    const barLen = 2500, barDepth = 360, barH = 440, barZ = 1650;
    const barTopY = floorY + barH;
    const backZ = 2300;                      // 后吧台，和主吧台之间留 ~1.1m 过道

    contactRect(0, barZ, barLen + 160, barDepth + 260, 0.22);

    // 台面 / 前板 / 两侧板
    add(new THREE.Mesh(new THREE.BoxGeometry(barLen + 80, 36, barDepth + 40), counterWood),
        0, barTopY, barZ);
    add(new THREE.Mesh(new THREE.BoxGeometry(barLen, barH - 40, 34), darkWood),
        0, floorY + (barH - 40) / 2, barZ - barDepth / 2 + 20);
    for (const sx of [-1, 1]) {
      add(new THREE.Mesh(new THREE.BoxGeometry(34, barH - 40, barDepth - 40), darkWood),
          sx * (barLen / 2), floorY + (barH - 40) / 2, barZ);
    }

    // 前脸竖条：一整块板太死，竖条有节奏
    const slatGeo = new THREE.BoxGeometry(26, barH - 90, 14);
    for (let i = -9; i <= 9; i++) {
      add(new THREE.Mesh(slatGeo, woodMat), i * 125, floorY + (barH - 40) / 2, barZ - barDepth / 2 + 2);
    }

    // 黄铜脚踏杆 + 两个支撑
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, barLen - 120, 12), brassMat);
    rail.rotation.z = Math.PI / 2;
    add(rail, 0, floorY + 130, barZ - barDepth / 2 - 44);
    for (const sx of [-1, 1]) {
      add(new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 74, 10), brassMat),
          sx * (barLen / 2 - 140), floorY + 95, barZ - barDepth / 2 - 44);
    }

    // ---- 后吧台：底柜 + 背板 + 三层酒架 ----
    add(new THREE.Mesh(new THREE.BoxGeometry(2400, 760, 260), darkWood),
        0, floorY + 380, backZ);
    add(new THREE.Mesh(new THREE.BoxGeometry(2460, 30, 300), counterWood),
        0, floorY + 775, backZ);
    add(new THREE.Mesh(new THREE.BoxGeometry(2500, 1250, 24), backMat),
        0, floorY + 625, backZ + 138);

    const shelfGeo = new THREE.BoxGeometry(2320, 18, 210);
    const glowGeo = new THREE.BoxGeometry(2240, 7, 8);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb066 });
    const shelfHeights = [880, 1040, 1190];
    for (let s = 0; s < shelfHeights.length; s++) {
      const sy = floorY + shelfHeights[s];
      add(new THREE.Mesh(shelfGeo, counterWood), 0, sy, backZ + 20);
      // 架下的暖色灯带：假发光，不增加真实光源
      add(new THREE.Mesh(glowGeo, glowMat), 0, sy - 10, backZ + 118, 0, true);
      // 酒瓶背后再垫一条暖色反光板：瓶子有了剪影，不会糊进后墙
      add(new THREE.Mesh(new THREE.BoxGeometry(2320, 96, 4),
        new THREE.MeshBasicMaterial({ color: 0x3a2210 })), 0, sy + 58, backZ + 112, 0, true);
      // 架子上的东西每局重建（酒瓶/杯/水果/横倒瓶）。结构先记下来，
      // 真正的摆放交给 buildBarProps()，redealDecor() 会再调一次。
      barShelfSpec.push({ sy: sy, backZ: backZ, s: s });
    }

    // ---- 酒架小物：每局随机（酒瓶/杯/水果/横倒瓶） ----
    function buildBarProps() {
      if (!barPropRoot) {
        // 首次建场也要随机，不能吃 cafeSeed 的初始值 1。
        cafeSeed = (Date.now() % 2147483646) + 1;
        barPropRoot = new THREE.Group();
        scene.add(barPropRoot);
      } else {
        // 瓶/杯用的是 buildSideFurniture 里共享的 geometry/material，
        // 这里只清空子对象，不能 dispose，否则下一局全变黑/消失。
        pruneInteractables(barPropRoot);
        barPropRoot.clear();
      }
      const fruitMats = [
        new THREE.MeshStandardMaterial({ color: 0xa3242a, roughness: 0.55 }),  // 苹果
        new THREE.MeshStandardMaterial({ color: 0xd9822a, roughness: 0.62 }),  // 橙
        new THREE.MeshStandardMaterial({ color: 0xd9c13a, roughness: 0.55 }),  // 香蕉
      ];
      function fruit(x, y, z, kind, s) {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.scale.setScalar(s || 1);
        if (kind === 2) {
          const m = new THREE.Mesh(new THREE.TorusGeometry(13, 4.5, 6, 12, Math.PI * 1.15),
            fruitMats[2]);
          m.rotation.z = -0.5;
          g.add(m);
        } else {
          const m = new THREE.Mesh(new THREE.SphereGeometry(9.5, 10, 8), fruitMats[kind]);
          g.add(m);
          if (kind === 0) {
            const st = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 6, 6),
              new THREE.MeshStandardMaterial({ color: 0x3a5a2a, roughness: 0.8 }));
            st.position.y = 10;
            g.add(st);
          }
        }
        g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        registerInteractable(g, 'fruit');
        barPropRoot.add(g);
      }
      for (let s = 0; s < barShelfSpec.length; s++) {
        const sp = barShelfSpec[s];
        const y = sp.sy + 10.2;
        const taken = [];
        const n = 8 + ((cafeRand() * 5) | 0);
        for (let i = 0; i < n; i++) {
          let x = -1000 + (i + 0.5) * (2000 / n) + (cafeRand() - 0.5) * 46;
          const roll = cafeRand();
          const wide = roll < 0.12 ? 70 : 28;       // 横倒瓶要更宽
          let guard = 0;
          while (taken.some(u => Math.abs(u - x) < wide) && guard++ < 14) {
            x += x > 0 ? -36 : 36;
          }
          if (Math.abs(x) > 1040) continue;
          taken.push(x);
          const z = sp.backZ + 74 + cafeRand() * 34;
          if (roll < 0.12) {
            // 横倒瓶：沿层板躺下，瓶底朝左/右
            const sc = 0.9 + cafeRand() * 0.22;
            const b = makeBottle(x, y + 18 * sc, z, sc, i + s, cafeRand() * Math.PI, 0, undefined, barPropRoot);
            b.rotation.z = (cafeRand() < 0.5 ? 1 : -1) * Math.PI / 2;
            b.rotation.y = 0;
          } else if (roll < 0.62) {
            const sc = 0.95 + cafeRand() * 0.35;
            makeBottle(x, y, z, sc, i + s * 3, cafeRand() * Math.PI * 2,
              (cafeRand() - 0.5) * 0.06, undefined, barPropRoot);
          } else if (roll < 0.82) {
            shelfGlass(x, y, z, 0.8 + cafeRand() * 0.25, barPropRoot);
          } else {
            const k = (cafeRand() * 3) | 0;
            const cnt = 1 + ((cafeRand() * 3) | 0);
            for (let f = 0; f < cnt; f++) {
              fruit(x + (f - (cnt - 1) / 2) * 15, y + 8, z + (cafeRand() - 0.5) * 14,
                k, 0.85 + cafeRand() * 0.25);
            }
          }
        }
      }
    }
    barPropsBuilder = buildBarProps;
    buildBarProps();

    // ---- 酒架暖光：两盏只照后吧台的点光 ----
    // 距离限制在 1700，到台面中心 >2500，所以只把酒瓶和后墙提亮，
    // 不会把台呢一起打亮。灯泡本身用很小的自发光球表示。
    for (const lx of [-620, 620]) {
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(8, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
      );
      bulb.position.set(lx, floorY + 1215, backZ + 70);
      scene.add(bulb);
    }
    // 视觉上两盏灯，实际只放一盏 PointLight：MeshStandardMaterial 的每个像素
    // 都要遍历灯光列表，能省一盏是一盏；中间一盏 + 两盏自发光灯泡，观感一样。
    const shelfLight = new THREE.SpotLight(0xffb070, 1.15, 1900, 1.35, 0.75, 1);
    shelfLight.position.set(0, floorY + 1400, backZ + 150);
    shelfLight.target.position.set(0, floorY + 600, backZ + 60);
    scene.add(shelfLight);
    scene.add(shelfLight.target);
    flickerLights.push({ light: shelfLight, base: 1.15, phase: Math.random() * 6.28, amp: 0.05 });

    // ---- 吧台台面上的东西：酒杯、酒瓶、黄铜酒头 ----
    add(new THREE.Mesh(new THREE.CylinderGeometry(300, 300, 6, 24), darkWood),
        0, barTopY + 21, barZ + 20, 0, true);          // 一块深色服务垫
    for (const x of [-250, -110, 30]) {
      add(new THREE.Mesh(new THREE.CylinderGeometry(34, 34, 3, 16), darkWood),
          x, barTopY + 26, barZ + 20, 0, true);        // 杯垫
      makeGlass(x, barTopY + 27, barZ + 20, 1.0);
    }
    makeBottle(420, barTopY + 18, barZ + 10, 1.15, 1, 0.2);
    makeBottle(500, barTopY + 18, barZ + 60, 1.05, 0, 1.1);

    // 酒头：底座 + 立柱 + 手柄，纯装饰
    add(new THREE.Mesh(new THREE.CylinderGeometry(46, 52, 26, 14), brassMat),
        780, barTopY + 31, barZ + 10);
    add(new THREE.Mesh(new THREE.CylinderGeometry(16, 18, 120, 12), brassMat),
        780, barTopY + 94, barZ + 10);
    const tapHandle = new THREE.Mesh(new THREE.CylinderGeometry(7, 9, 78, 10), darkWood);
    tapHandle.rotation.z = 0.5;
    add(tapHandle, 800, barTopY + 178, barZ + 10);

    // ---- 吧台小物：水果碗 / 调酒壶 / 抹布 ----
    const bowl = new THREE.Mesh(
      new THREE.LatheGeometry(
        [[0, 0], [90, 0], [108, 18], [104, 42], [78, 64], [70, 66], [0, 66]]
          .map(p => new THREE.Vector2(p[0], p[1])), 24
      ),
      new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.42, metalness: 0.25 })
    );
    add(bowl, -620, barTopY + 24, barZ + 20);
    const fruitMat = new THREE.MeshStandardMaterial({ color: 0xd9822a, roughness: 0.72 });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const f = new THREE.Mesh(new THREE.SphereGeometry(24, 12, 10), fruitMat);
      f.position.set(-620 + Math.cos(a) * 38, barTopY + 78 + (i % 2) * 22, barZ + 20 + Math.sin(a) * 38);
      scene.add(f);
    }
    const shaker = new THREE.Mesh(
      new THREE.CylinderGeometry(30, 36, 130, 16),
      new THREE.MeshStandardMaterial({ color: 0xb8b8b0, roughness: 0.25, metalness: 0.8 })
    );
    add(shaker, -430, barTopY + 90, barZ + 8);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(120, 8, 180), fabricMat);
    add(towel, 200, barTopY + 24, barZ + 40, 0.18);

    // 一支倒下的空酒瓶：吧台不是样板间，留一点使用痕迹
    const tipped = makeBottle(980, barTopY + 34, barZ + 24, 1.1, 5, 0.4);
    tipped.rotation.z = Math.PI / 2;
    tipped.rotation.x = 0.08;

    // ---- 吧台上方的倒挂酒杯架：两排杯口朝下 ----
    for (const rx of [-500, -100, 300]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 620, 8), brassMat);
      rod.rotation.z = Math.PI / 2;
      add(rod, rx, floorY + 1060, barZ + 40, 0, true);
    }
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Mesh(glassGeo, glassMat);
      g.scale.setScalar(0.78);
      g.rotation.z = Math.PI;              // 杯口朝下
      g.position.set(-500 + i * 105, floorY + 1060, barZ + 40);
      g.renderOrder = 3;
      scene.add(g);
    }

    // ---- 吧凳：座面 300px≈0.78m，略低于吧台 ----
    function makeStool(x, z) {
      // ★ 腿高必须用**座面离地高度**（seatH），不能用世界坐标 seatY ——
      //   seatY 已经含 FLOOR_Y（负值），拿它算腿长会得到负高度，圆柱翻到座面上面去。
      const seatH = 300, seatY = floorY + seatH;
      const legH = seatH - 18;
      contact(x, z, 105, 0.20);
      add(new THREE.Mesh(new THREE.CylinderGeometry(70, 74, 16, 20), fabricMat), x, seatY, z);
      add(new THREE.Mesh(new THREE.CylinderGeometry(74, 70, 10, 20), darkWood), x, seatY - 13, z);
      const legGeo = new THREE.CylinderGeometry(8, 10, legH, 8);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const leg = new THREE.Mesh(legGeo, darkWood);
        leg.position.set(x + Math.cos(a) * 46, floorY + legH / 2, z + Math.sin(a) * 46);
        leg.castShadow = true;
        scene.add(leg);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(56, 4.5, 8, 20), brassMat);
      ring.rotation.x = Math.PI / 2;
      add(ring, x, floorY + 100, z);
    }
    // 四张凳子不要排成一条线：有的推进去、有的歪一点、有的离远一点
    for (let i = 0; i < 4; i++) {
      const x = -780 + i * 520 + (i % 2 ? 26 : -16);
      const z = barZ - 300 + (i === 1 ? 34 : (i === 3 ? -22 : 0));
      makeStool(x, z);
    }

    // ---- 吧台上方两盏小吊灯：灯罩自发光 + 低强度点光（距离限制在吧台区） ----
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x3a2a1a, roughness: 0.5, side: THREE.DoubleSide,
      emissive: 0xffa850, emissiveIntensity: 0.55,
    });
    const shadeGeo = new THREE.CylinderGeometry(64, 118, 96, 20, 1, true);
    for (const x of [-680, 680]) {
      add(new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 520, 6), brassMat),
          x, floorY + 1490, barZ, 0, true);                    // 吊绳
      add(new THREE.Mesh(shadeGeo, shadeMat), x, floorY + 1190, barZ, 0, true);
      add(new THREE.Mesh(new THREE.SphereGeometry(20, 12, 10), candleMat),
          x, floorY + 1160, barZ, 0, true);                    // 灯泡
      // distance 1000 < 灯到台面的水平距离（≈1600），不会改台面观感
      const pl = new THREE.PointLight(0xffb070, 0.42, 1000, 2);
      pl.position.set(x, floorY + 1120, barZ);
      scene.add(pl);
      flickerLights.push({ light: pl, base: 0.42, phase: Math.random() * 6.28, amp: 0.05 });
    }

    // ---- 吧台前的地毯（一条长条，和主地毯分开） ----
    const runner = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 520),
      new THREE.MeshStandardMaterial({ color: 0x3b1a1c, roughness: 0.95 })
    );
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, floorY + 2.4, barZ - 470);
    runner.receiveShadow = true;
    scene.add(runner);
  }

  // 桌腿剖面：一条 [半径, 高度] 的折线，绕 Y 轴旋一圈就是车木腿。
  // 基准剖面按"高 296、最大半径 45"设计，调用时按实际腿高/粗细微缩放，
  // 所以改台子高度不用重调这条曲线。
  //   0~16   底盘：落地外撇（r 34 → 44）
  //   16~72  收腰 + 第一道箍（38→29→27→36→28）
  //   72~176 细杆
  //   176~234 第二、三道箍
  //   234~296 中段收细后再往外张，顶到台身（r 45，和底部同宽）
  function legProfile(h, rMax) {
    const P = [
      [0, 0], [34, 0], [42, 6], [45, 16], [38, 24], [29, 34],
      [27, 46], [37, 56], [37, 64], [28, 72], [26, 96], [26, 124],
      [38, 134], [38, 144], [28, 152], [24, 176], [24, 206],
      [34, 216], [34, 226], [26, 234], [25, 258], [30, 274],
      [42, 288], [45, 296],
    ];
    const ky = h / 296, kx = rMax / 45;
    const out = [];
    for (let i = 0; i < P.length; i++) {
      out.push(new THREE.Vector2(P[i][0] * kx, P[i][1] * ky));
    }
    return out;
  }

  // ================================================================
  //  休闲区随机布置（每局重建）
  //  三张小圆桌 + 椅子 + 杯瓶/烟灰缸/水果盘；位置按区域采样并做距离
  //  检查，桌面上按角度分槽，避免堆叠/穿模。点击花瓶仍会晃动。
  // ================================================================
  let cafeSeed = 1;
  function cafeRand() {
    cafeSeed = (cafeSeed * 16807) % 2147483647;
    return (cafeSeed - 1) / 2147483646;
  }

  // 重建家具前，把属于这棵子树的 interactable 一起摘掉；
  // 否则射线还会命中已删除的旧酒杯/旧瓶子。
  function pruneInteractables(root) {
    if (!root) return;
    for (let i = interactables.length - 1; i >= 0; i--) {
      let o = interactables[i];
      while (o && o !== root) o = o.parent;
      if (o === root) interactables.splice(i, 1);
    }
  }

  function disposeGroup(root) {
    const seen = new Set();
    root.traverse(o => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) {
          if (seen.has(m)) continue;
          seen.add(m);
          if (m.map && m.map.dispose) m.map.dispose();
          m.dispose();
        }
      }
    });
  }

  function buildCafeSet() {
    const floorY = FLOOR_Y + 1;
    // 蜡烛火苗/灯光每局重建；先摘掉旧灯，避免数组越积越多。
    candleFlames.length = 0;
    for (let i = flickerLights.length - 1; i >= 0; i--) {
      if (flickerLights[i].candle) flickerLights.splice(i, 1);
    }
    if (!cafeRoot) {
      cafeRoot = new THREE.Group();
      scene.add(cafeRoot);
    } else {
      pruneInteractables(cafeRoot);
      disposeGroup(cafeRoot);
      cafeRoot.clear();
    }
    cafeSeed = (Date.now() % 2147483646) + 1;
    cafeColliders.length = 0;

    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x6b3d22, roughness: 0.55,
    });
    const darkWood = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x3d2314, roughness: 0.66,
    });
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0x5c2026, roughness: 0.92 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.32, metalness: 0.75 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdfeee8, roughness: 0.06, metalness: 0.05,
      transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false,
    });
    const wineMat = new THREE.MeshStandardMaterial({ color: 0x6d1020, roughness: 0.22, transparent: true, opacity: 0.9 });
    const ceramicMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.42 });
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.4 });

    function shadowAt(parent, x, y, z, r, op) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(r, 20), shadowMat.clone());
      m.material.opacity = op == null ? 0.24 : op;
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      m.renderOrder = 1;
      m.userData.shadow = true;
      m.castShadow = false;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    }

    // ---- 小圆桌 ----
    function makeTable() {
      const g = new THREE.Group();
      // 每张桌子的高度不同：295–329px（约 0.77–0.86m），桌腿跟着改。
      const topY = 295 + cafeRand() * 34;
      const a = new THREE.Mesh(new THREE.CylinderGeometry(130, 130, 18, 28), woodMat);
      a.position.y = topY; g.add(a);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(116, 116, 22, 24), darkWood);
      b.position.y = topY - 20; g.add(b);
      const stemH = topY - 40;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, stemH, 14), darkWood);
      c.position.y = stemH / 2; g.add(c);
      const d = new THREE.Mesh(new THREE.CylinderGeometry(64, 72, 14, 20), darkWood);
      d.position.y = 7; g.add(d);
      shadowAt(g, 0, 1.6, 0, 155, 0.22);
      g.traverse(o => { if (o.isMesh && !o.userData.shadow) { o.castShadow = true; o.receiveShadow = true; } });
      g.userData.topY = topY;
      return g;
    }

    // ---- 椅子（正面朝本地 -X） ----
    function makeChair() {
      const g = new THREE.Group();
      // 椅子高矮随机：166–214px（约 0.44–0.56m），扶手/靠背跟着座高走。
      const seatH = 166 + cafeRand() * 48, seatW = 200, seatD = 210, legT = 22;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(seatD, 22, seatW), woodMat);
      seat.position.y = seatH; g.add(seat);
      const cush = new THREE.Mesh(new THREE.BoxGeometry(seatD - 16, 12, seatW - 16), fabricMat);
      cush.position.y = seatH + 17; g.add(cush);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(legT, seatH, legT), darkWood);
          leg.position.set(sx * (seatD / 2 - 16), seatH / 2, sz * (seatW / 2 - 16));
          g.add(leg);
        }
      }
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(22, 180, 22), darkWood);
        post.position.set(seatD / 2 - 14, seatH + 90, sz * (seatW / 2 - 14));
        g.add(post);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(18, 44, seatW - 12), woodMat);
      back.position.set(seatD / 2 - 14, seatH + 168, 0); g.add(back);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(14, 22, seatW - 60), darkWood);
      rail.position.set(seatD / 2 - 14, seatH + 96, 0); g.add(rail);
      g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      return g;
    }

    // ---- 酒杯（可带酒） ----
    const glassProf = [
      [0, 0], [28, 0], [30, 3], [8, 10], [5, 20], [5, 48],
      [7, 54], [22, 60], [28, 72], [25, 84], [20, 92],
    ].map(p => new THREE.Vector2(p[0], p[1]));
    function makeGlass(fill) {
      const g = new THREE.Group();
      const cup = new THREE.Mesh(new THREE.LatheGeometry(glassProf, 18), glassMat);
      cup.renderOrder = 3;
      g.add(cup);
      if (fill > 0) {
        // 酒只画在杯肚宽处（y≈60 往上），别让圆柱穿透杯柄/杯底
        const h = 3 + fill * 20;
        const liq = new THREE.Mesh(new THREE.CylinderGeometry(18, 17, h, 14), wineMat);
        liq.position.y = 60 + h / 2;
        g.add(liq);
      }
      registerInteractable(g, 'glass');
      return g;
    }

    // ---- 酒瓶（fill: 0..1，倒下时传 0） ----
    function makeBottle(colorHex, fill, scale) {
      const s = scale || 1;
      const g = new THREE.Group();
      const prof = [
        [0, 0], [22, 0], [26, 6], [26, 40], [18, 52], [10, 64],
        [8, 90], [10, 96], [8, 104], [7, 112],
      ].map(p => new THREE.Vector2(p[0] * s, p[1] * s));
      const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, 16),
        new THREE.MeshStandardMaterial({
          color: colorHex, roughness: 0.18, metalness: 0.08,
          transparent: true, opacity: 0.78,
        }));
      glass.renderOrder = 2;
      g.add(glass);
      if (fill > 0) {
        // 液面保持在瓶身粗段（y<40），低于瓶肩，不会从细颈穿出来
        const h = Math.max(6, Math.min(34, fill * 36)) * s;
        const liq = new THREE.Mesh(new THREE.CylinderGeometry(16 * s, 20 * s, h, 14),
          new THREE.MeshStandardMaterial({ color: 0x5b0f1c, roughness: 0.2, transparent: true, opacity: 0.92 }));
        liq.position.y = 5 * s + h / 2;
        g.add(liq);
      }
      registerInteractable(g, 'bottle');
      return g;
    }

    // ---- 烟灰缸 + 雪茄 ----
    function makeCigar(lit, len) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5, len, 10),
        new THREE.MeshStandardMaterial({ color: 0x5a3618, roughness: 0.82 }));
      body.rotation.z = Math.PI / 2;
      g.add(body);
      const ash = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.6, 8, 10),
        new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.95 }));
      ash.rotation.z = Math.PI / 2;
      ash.position.x = len / 2 + 4;
      g.add(ash);
      if (lit) {
        const ember = new THREE.Mesh(new THREE.SphereGeometry(4.2, 8, 6),
          new THREE.MeshStandardMaterial({
            color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 2.4, roughness: 0.5,
          }));
        ember.position.x = len / 2 + 8.5;
        g.add(ember);
      }
      return g;
    }

    function makeAshtray() {
      const g = new THREE.Group();
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(36, 40, 12, 20), ceramicMat);
      bowl.position.y = 6; g.add(bowl);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(34, 3.5, 8, 20), ceramicMat);
      rim.rotation.x = Math.PI / 2; rim.position.y = 12; g.add(rim);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(27, 27, 3, 18),
        new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 }));
      inner.position.y = 12; g.add(inner);
      const n = Math.floor(cafeRand() * 4);
      for (let i = 0; i < n; i++) {
        const lit = cafeRand() < 0.5;
        const len = lit ? 26 + cafeRand() * 24 : 46 + cafeRand() * 22;
        const cg = makeCigar(lit, len);
        cg.position.set((cafeRand() - 0.5) * 16, 13, (cafeRand() - 0.5) * 16);
        cg.rotation.y = cafeRand() * Math.PI;
        g.add(cg);
      }
      registerInteractable(g, 'ashtray');
      return g;
    }

    // ---- 小蜡烛：火苗会摇，点它会整支晃 ----
    function makeCandle() {
      const g = new THREE.Group();
      const wax = new THREE.Mesh(
        new THREE.CylinderGeometry(9, 10, 44, 12),
        new THREE.MeshStandardMaterial({ color: 0xe8dfc6, roughness: 0.72 })
      );
      wax.position.y = 22;
      g.add(wax);
      const wick = new THREE.Mesh(
        new THREE.CylinderGeometry(1.3, 1.3, 7, 6),
        new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.9 })
      );
      wick.position.y = 47;
      g.add(wick);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(5.2, 15, 10),
        new THREE.MeshBasicMaterial({ color: 0xffc05a, transparent: true, opacity: 0.92 })
      );
      flame.position.y = 58;
      g.add(flame);
      const core = new THREE.Mesh(
        new THREE.ConeGeometry(2.4, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff8d8 })
      );
      core.position.y = 56;
      g.add(core);
      const pl = new THREE.PointLight(0xffa040, 0.30, 260, 2);
      pl.position.set(0, 56, 0);
      g.add(pl);
      flickerLights.push({ light: pl, base: 0.30, phase: Math.random() * 6.28, amp: 0.22, candle: true });
      candleFlames.push({ m: flame, baseY: 58, baseX: 0, phase: Math.random() * 6.28 });
      registerInteractable(g, 'candle');
      return g;
    }

    // ---- 果盘 / 意面 / 牛排 ----
    function makePlate() {
      const g = new THREE.Group();
      const p = new THREE.Mesh(new THREE.CylinderGeometry(54, 47, 5, 24), plateMat);
      p.position.y = 2.5; g.add(p);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(50, 3, 6, 24), plateMat);
      rim.rotation.x = Math.PI / 2; rim.position.y = 5; g.add(rim);
      return g;
    }
    function makeFruitBowl() {
      const g = makePlate();
      const apple = new THREE.Mesh(new THREE.SphereGeometry(17, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xa3221f, roughness: 0.5 }));
      apple.scale.y = 0.92; apple.position.set(-14, 20, -7); g.add(apple);
      const orange = new THREE.Mesh(new THREE.SphereGeometry(18, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xd98217, roughness: 0.65 }));
      orange.position.set(17, 21, 8); g.add(orange);
      const ban = new THREE.Mesh(new THREE.TorusGeometry(19, 6, 8, 14, Math.PI * 0.9),
        new THREE.MeshStandardMaterial({ color: 0xe8c93a, roughness: 0.6 }));
      ban.rotation.set(Math.PI / 2, 0, 0.4); ban.position.set(0, 24, 0); g.add(ban);
      registerInteractable(g, 'fruit');
      return g;
    }
    function makePasta() {
      const g = makePlate();
      const nest = new THREE.Mesh(new THREE.TorusGeometry(22, 6, 8, 18, Math.PI * 1.7),
        new THREE.MeshStandardMaterial({ color: 0xd8b45a, roughness: 0.7 }));
      nest.rotation.x = Math.PI / 2; nest.position.y = 15; g.add(nest);
      const sauce = new THREE.Mesh(new THREE.SphereGeometry(16, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0x8a2018, roughness: 0.6 }));
      sauce.scale.set(1, 0.35, 1); sauce.position.y = 16; g.add(sauce);
      registerInteractable(g, 'dish');
      return g;
    }
    function makeSteak() {
      const g = makePlate();
      const meat = new THREE.Mesh(new THREE.SphereGeometry(27, 14, 10),
        new THREE.MeshStandardMaterial({ color: 0x5e2414, roughness: 0.55 }));
      meat.scale.set(1, 0.34, 1.22); meat.position.y = 16; g.add(meat);
      registerInteractable(g, 'dish');
      return g;
    }

    // ---- 花瓶（可点击晃动） ----
    function makeVase() {
      const g = new THREE.Group();
      const prof = [
        [0, 0], [30, 0], [38, 10], [46, 44], [42, 82], [27, 112],
        [19, 128], [22, 140], [19, 152],
      ].map(p => new THREE.Vector2(p[0], p[1]));
      const v = new THREE.Mesh(new THREE.LatheGeometry(prof, 24),
        new THREE.MeshStandardMaterial({ color: 0x6f9a86, roughness: 0.35, metalness: 0.15 }));
      v.position.y = 9; g.add(v);
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x3a6b3a, roughness: 0.8 });
      const petalCols = [0xd98a8a, 0xe8d17a, 0xc9a7d8, 0xf0efe4];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        const lean = 10 + (i % 3) * 5;
        const hh = 58 + (i % 2) * 18;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, hh, 6), stemMat);
        stem.position.set(Math.cos(a) * lean * 0.5, 159 + hh / 2 - 10, Math.sin(a) * lean * 0.5);
        stem.rotation.z = Math.cos(a) * 0.12;
        stem.rotation.x = -Math.sin(a) * 0.12;
        g.add(stem);
        const head = new THREE.Mesh(new THREE.SphereGeometry(6.5, 10, 8),
          new THREE.MeshStandardMaterial({ color: petalCols[i % petalCols.length], roughness: 0.55 }));
        head.position.set(Math.cos(a) * lean, 159 + hh - 6, Math.sin(a) * lean);
        g.add(head);
      }
      registerInteractable(g, 'vase');
      return g;
    }

    // ---- 三张桌的位置：区域采样 + 间距检查 ----
    const zones = [
      { x0: -2200, x1: -1480, z0: -1100, z1: 1020 },
      { x0: 1480, x1: 2200, z0: -1100, z1: 1020 },
      { x0: -820, x1: 820, z0: 800, z1: 900 },
    ];
    const centers = [];
    for (let zi = 0; zi < zones.length; zi++) {
      const z0 = zones[zi];
      let placed = null;
      for (let tries = 0; tries < 80 && !placed; tries++) {
        const cx = z0.x0 + cafeRand() * (z0.x1 - z0.x0);
        const cz = z0.z0 + cafeRand() * (z0.z1 - z0.z0);
        if (Math.abs(cx) < 980 && Math.abs(cz) < 560) continue;   // 球台
        if (cz > 1330) continue;                                  // 吧台
        if (cx < -2520 && cz < -1650) continue;                   // 钢琴
        if (Math.abs(cx) > 2500 || Math.abs(cz) > 2200) continue; // 墙
        let ok = true;
        for (const c of centers) {
          if (Math.hypot(cx - c.x, cz - c.z) < 760) { ok = false; break; }
        }
        if (ok) placed = { x: cx, z: cz };
      }
      if (!placed) placed = { x: (z0.x0 + z0.x1) / 2, z: (z0.z0 + z0.z1) / 2 };
      centers.push(placed);
      cafeColliders.push({ x: placed.x, z: placed.z, r: 205 });
    }

    let toppledUsed = false;
    for (let ti = 0; ti < centers.length; ti++) {
      const c = centers[ti];
      const table = makeTable();
      table.position.set(c.x, floorY, c.z);
      table.rotation.y = cafeRand() * Math.PI * 2;
      cafeRoot.add(table);

      // 椅子 2~3 把，其中最多一把倒地
      const n = 2 + (cafeRand() < 0.55 ? 1 : 0);
      const a0 = cafeRand() * Math.PI * 2;
      const chairAngles = [];
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2 + (cafeRand() - 0.5) * 0.45;
        const cx = c.x + Math.cos(a) * 252;
        const cz = c.z + Math.sin(a) * 252;
        if (Math.abs(cx) > 2860 || Math.abs(cz) > 2380) continue;
        const ch = makeChair();
        let toppled = false;
        if (!toppledUsed && n >= 3 && cafeRand() < 0.18) { toppled = true; toppledUsed = true; }
        ch.rotation.y = -a;
        if (toppled) {
          ch.position.set(c.x + Math.cos(a) * 310, floorY + 108, c.z + Math.sin(a) * 310);
          ch.rotation.z = 1.32;
          ch.rotation.x = (cafeRand() - 0.5) * 0.25;
        } else {
          ch.position.set(cx, floorY, cz);
        }
        cafeRoot.add(ch);
        chairAngles.push(a);
      }

      // 桌面分槽：0 主位（盘/花瓶），1~3 杯瓶烟缸
      // 跟着这张桌子的实际高度走；物件再抬高 0.7px，避免 z-fighting 闪烁。
      const topY = (table.userData.topY || 310) + 9 + 0.7;
      const slotA = [0, 1, 2, 3].map(i => table.rotation.y + i * Math.PI / 2 + (cafeRand() - 0.5) * 0.5);
      const slotR = [64, 82, 82, 82];
      const used = [false, false, false, false];
      function nextSlot() {
        for (let i = 0; i < 4; i++) if (!used[i]) { used[i] = true; return i; }
        return -1;
      }
      const hasPlate = cafeRand() < 0.5;
      if (hasPlate) {
        const pick = cafeRand();
        const plate = pick < 0.4 ? makeFruitBowl() : (pick < 0.72 ? makePasta() : makeSteak());
        plate.position.set(Math.cos(slotA[0]) * 38, topY, Math.sin(slotA[0]) * 38);
        plate.rotation.y = cafeRand() * Math.PI * 2;
        table.add(plate);
        used[0] = true;
      }
      if (!hasPlate && (ti === 0 || ti === 1)) {
        // 圆盘和花瓶体积都大，别放同一张桌
        let vi = 1;
        if (used[vi]) vi = nextSlot();
        if (vi >= 0) {
          used[vi] = true;
          const vase = makeVase();
          vase.position.set(Math.cos(slotA[vi]) * 86, topY - 6, Math.sin(slotA[vi]) * 86);
          table.add(vase);
        }
      }
      if (cafeRand() < 0.55) {
        const si = nextSlot();
        if (si >= 0) {
          const candle = makeCandle();
          candle.position.set(Math.cos(slotA[si]) * 62, topY, Math.sin(slotA[si]) * 62);
          candle.rotation.y = cafeRand() * Math.PI * 2;
          table.add(candle);
        }
      }
      const glasses = 1 + (cafeRand() < 0.65 ? 1 : 0);
      for (let gi = 0; gi < glasses; gi++) {
        const si = nextSlot();
        if (si < 0) break;
        const gl = makeGlass(0.15 + cafeRand() * 0.55);
        gl.position.set(Math.cos(slotA[si]) * slotR[si], topY, Math.sin(slotA[si]) * slotR[si]);
        gl.rotation.y = cafeRand() * Math.PI * 2;
        table.add(gl);
      }
      if (cafeRand() < 0.62) {
        const si = nextSlot();
        if (si >= 0) {
          const bottle = makeBottle([0x1d4a2a, 0x6a3a10, 0x2b2338][(cafeRand() * 3) | 0],
            0.2 + cafeRand() * 0.55, 0.92 + cafeRand() * 0.16);
          bottle.position.set(Math.cos(slotA[si]) * slotR[si], topY, Math.sin(slotA[si]) * slotR[si]);
          bottle.rotation.y = cafeRand() * Math.PI * 2;
          table.add(bottle);
        }
      }
      if (cafeRand() < 0.7) {
        const si = nextSlot();
        if (si >= 0) {
          const ash = makeAshtray();
          ash.position.set(Math.cos(slotA[si]) * 66, topY, Math.sin(slotA[si]) * 66);
          ash.rotation.y = cafeRand() * Math.PI * 2;
          table.add(ash);
        }
      }

      // 地上偶尔一个倒下的空瓶/空杯（避开椅子的角度）
      if (cafeRand() < 0.55) {
        let fa = cafeRand() * Math.PI * 2, ok = true;
        for (const ca of chairAngles) {
          let d = Math.abs(fa - ca) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (d < 0.55) { ok = false; break; }
        }
        if (ok) {
          const fallen = makeBottle(0x1d4a2a, 0, 0.95);
          fallen.position.set(c.x + Math.cos(fa) * 228, floorY + 20, c.z + Math.sin(fa) * 228);
          fallen.rotation.set(0, cafeRand() * Math.PI * 2, Math.PI / 2);
          cafeRoot.add(fallen);
          const sh = new THREE.Mesh(new THREE.CircleGeometry(46, 16), shadowMat.clone());
          sh.material.opacity = 0.18;
          sh.rotation.x = -Math.PI / 2;
          sh.position.set(fallen.position.x, floorY + 1.6, fallen.position.z);
          cafeRoot.add(sh);
        }
      }
    }

    // 吧台上：随机杯瓶 + 一个烟灰缸，位置避开已有的固定杯瓶
    const barY = floorY + 440 + 2;
    const bg1 = makeGlass(0.15 + cafeRand() * 0.6);
    bg1.position.set(-1020, barY, 1670);
    cafeRoot.add(bg1);
    if (cafeRand() < 0.7) {
      const bg2 = makeGlass(0.15 + cafeRand() * 0.6);
      bg2.position.set(-930, barY, 1650);
      cafeRoot.add(bg2);
    }
    const bb = makeBottle([0x1d4a2a, 0x6a3a10, 0x2b2338][(cafeRand() * 3) | 0],
      0.2 + cafeRand() * 0.5, 1.0);
    bb.position.set(1080, barY, 1660);
    bb.rotation.y = cafeRand() * Math.PI;
    cafeRoot.add(bb);
    const barAsh = makeAshtray();
    barAsh.position.set(1180, barY, 1660);
    barAsh.rotation.y = cafeRand() * Math.PI;
    cafeRoot.add(barAsh);
  }

  function redealDecor() {
    if (!scene) return;
    buildCafeSet();
    if (barPropsBuilder) barPropsBuilder();
    if (artArgs) buildWallArt(artArgs.wallHX, artArgs.wallHZ, artArgs.floorY);
  }

  // ================================================================
  //  立式钢琴（真实比例）
  //  1500 宽 × 1200 高 × 600 深 mm → 572 × 457 × 229 px。
  //  靠 -X 墙、窗和挂画之间，正面朝 +X。点击琴身切换 BGM。
  // ================================================================
  function pianoKeysTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 1024;
    const g = c.getContext('2d');
    // 白键：沿 y 方向一排；x 方向是琴键进深
    const n = 52, kw = 1024 / n;
    const bg = g.createLinearGradient(0, 0, 256, 0);
    bg.addColorStop(0, '#cfc2a4'); bg.addColorStop(0.55, '#f6efd8'); bg.addColorStop(1, '#fffaf0');
    g.fillStyle = bg; g.fillRect(0, 0, 256, 1024);
    g.strokeStyle = 'rgba(60,44,28,0.55)'; g.lineWidth = 1.4;
    for (let i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(0, i * kw); g.lineTo(256, i * kw); g.stroke();
    }
    // 黑键：每个八度白键 0/1/3/4/5 后面各一个，靠近琴背一侧
    const blackAfter = [0, 1, 3, 4, 5];
    g.fillStyle = '#16110c';
    for (let o = 0; o < 7; o++) {
      for (const off of blackAfter) {
        const wi = o * 7 + off;
        if (wi >= n - 1) continue;
        const y = (wi + 1) * kw - kw * 0.31;
        g.fillRect(0, y, 150, kw * 0.62);
      }
    }
    g.fillStyle = 'rgba(255,255,255,0.10)';
    for (const off of [0, 1, 3, 4, 5]) g.fillRect(8, 0, 4, 1024);
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }

  function pianoSheetTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#efe6cf'; g.fillRect(0, 0, 256, 160);
    g.strokeStyle = 'rgba(60,50,40,0.55)'; g.lineWidth = 0.8;
    for (let s = 0; s < 3; s++) {
      const y0 = 26 + s * 44;
      for (let i = 0; i < 5; i++) {
        g.beginPath(); g.moveTo(12, y0 + i * 5); g.lineTo(244, y0 + i * 5); g.stroke();
      }
      g.fillStyle = 'rgba(30,24,18,0.85)';
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.ellipse(24 + i * 26, y0 + 4 + ((i * 7 + s * 3) % 10), 2.6, 1.9, -0.35, 0, 6.283);
        g.fill();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  function buildPiano() {
    const floorY = FLOOR_Y + 2;
    const PW = 572;                       // 宽（沿 Z）
    const H = 457;                        // 高
    const backX = -WALL_HX + 13;          // 琴背贴墙
    const bodyD = 205;
    const bodyFront = backX + bodyD;
    const cz = -2150;                     // 窗（z=0）与挂画（z=-1750）之间
    const g = new THREE.Group();

    const lacquer = new THREE.MeshStandardMaterial({
      map: woodTexture(4, 2), color: 0x241410, roughness: 0.36, metalness: 0.10,
    });
    const darkWood = new THREE.MeshStandardMaterial({
      map: woodTexture(2, 1), color: 0x302018, roughness: 0.48,
    });
    const brass = new THREE.MeshStandardMaterial({
      color: 0xc9a44e, roughness: 0.28, metalness: 0.85,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0.24, depthWrite: false,
    });

    function part(geo, mat, x, y, z, rx, rz) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      if (rz) m.rotation.z = rz;
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
      return m;
    }

    // 琴箱：背板 + 侧板一体的大盒子
    part(new THREE.BoxGeometry(bodyD, 395, PW - 14), lacquer,
      backX + bodyD / 2, floorY + 232, cz);
    // 顶盖
    part(new THREE.BoxGeometry(bodyD + 20, 18, PW + 4), lacquer,
      backX + bodyD / 2 + 4, floorY + 439, cz);
    // 下前板
    part(new THREE.BoxGeometry(14, 246, PW - 34), darkWood,
      bodyFront + 4, floorY + 136, cz);
    // 键床（伸出的台面）
    part(new THREE.BoxGeometry(124, 24, PW - 20), lacquer,
      bodyFront + 54, floorY + 266, cz);
    // 琴键面
    const keys = part(new THREE.PlaneGeometry(116, PW - 64), new THREE.MeshStandardMaterial({
      map: pianoKeysTexture(), roughness: 0.32, metalness: 0.02,
    }), bodyFront + 54, floorY + 278.6, cz);
    keys.rotation.x = -Math.PI / 2;
    keys.castShadow = false;
    // 黑键做成实体（InstancedMesh 一次 draw call）：远看键床不再是一条白板
    {
      const keyW = (PW - 64) / 52;
      const blackGeo = new THREE.BoxGeometry(66, 9, keyW * 0.62);
      const blackMat = new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.32 });
      const spots = [];
      for (let o = 0; o < 7; o++) {
        for (const off of [0, 1, 3, 4, 5]) {
          const wi = o * 7 + off;
          if (wi >= 51) continue;
          spots.push(cz - (PW - 64) / 2 + (wi + 1) * keyW);
        }
      }
      const inst = new THREE.InstancedMesh(blackGeo, blackMat, spots.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < spots.length; i++) {
        dummy.position.set(bodyFront + 34, floorY + 284.5, spots[i]);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      g.add(inst);
    }
    // 琴键后方的挡板
    part(new THREE.BoxGeometry(12, 116, PW - 60), darkWood,
      bodyFront + 6, floorY + 342, cz);
    // 谱架 + 乐谱
    part(new THREE.BoxGeometry(12, 150, 430), darkWood,
      bodyFront + 12, floorY + 360, cz, 0, 0.10);
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(250, 128),
      new THREE.MeshStandardMaterial({ map: pianoSheetTexture(), roughness: 0.9 })
    );
    sheet.position.set(bodyFront + 20, floorY + 366, cz);
    sheet.rotation.y = Math.PI / 2;
    sheet.rotation.x = -0.10;
    sheet.castShadow = false;
    g.add(sheet);
    // 琴腿 / 踏瓣
    for (const sz of [-1, 1]) {
      part(new THREE.BoxGeometry(16, 240, 26), darkWood,
        bodyFront - 26, floorY + 122, cz + sz * (PW / 2 - 48));
    }
    const pedalY = floorY + 12;
    for (const dz of [-52, 0, 52]) {
      part(new THREE.BoxGeometry(72, 7, 18), brass,
        bodyFront + 74, pedalY, cz + dz);
    }
    part(new THREE.BoxGeometry(10, 220, 34), brass, bodyFront + 18, floorY + 118, cz);
    // 底脚
    for (const sz of [-1, 1]) {
      part(new THREE.BoxGeometry(20, 16, 20), brass,
        bodyFront + 20, floorY + 8, cz + sz * (PW / 2 - 34));
    }
    // 琴凳
    const benchX = bodyFront + 208;
    part(new THREE.BoxGeometry(150, 15, 360), darkWood, benchX, floorY + 188, cz);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        part(new THREE.BoxGeometry(14, 182, 14), darkWood,
          benchX + sx * 58, floorY + 91, cz + sz * 152);
      }
    }
    // 假接触阴影
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(760, 420), shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(bodyFront + 24, floorY + 0.8, cz);
    sh.renderOrder = 1;
    g.add(sh);

    registerInteractable(g, 'piano');
    scene.add(g);
  }

  // 窗：砌在 -X 那面墙上。默认巡游机位在 +X/-Z，看过去正好是正面，一眼就是"台球厅有窗"。
  // 结构 = 上下左右框 + 十字中梃 + 一块发光玻璃 + 窗台。
  // 玻璃是 MeshBasicMaterial（不吃光照，永远自己亮着），颜色/亮度由氛围预设改。
  // 主光的方向也照这个窗口来 —— 光是**从窗户进来的**，不是凭空打在台面上。
  function buildWindow() {
    const wx = -WALL_HX;                        // 墙面内表面
    const ww = WIN_HALF_Z * 2 - WIN_FRAME * 2;  // 玻璃净宽（1500）
    const wh = WIN_Y1 - WIN_Y0;                 // 玻璃净高（720）
    const sillY = WIN_Y0;
    const cy = (WIN_Y0 + WIN_Y1) / 2;
    const T = WIN_FRAME;                        // 框料厚度

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2e2318, roughness: 0.72 });
    const frame = (dy, dz, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(90, dy, dz), frameMat);
      m.position.set(wx + 45, y, z);
      // 窗框不投影：主光是从窗外斜射进来的，一扇 1.5m 宽的窗框会在
      // 台呢上投下一大块矩形阴影，俯视时像"台面脏了一块"。阴影只保留
      // 球、球杆、台身这些与玩法相关的物体。
      m.castShadow = false; m.receiveShadow = true;
      scene.add(m);
    };
    frame(T, ww + T * 2, sillY - T / 2, 0);              // 下框
    frame(T, ww + T * 2, sillY + wh + T / 2, 0);         // 上框
    frame(wh, T, cy, -(ww / 2 + T / 2));                 // 左框
    frame(wh, T, cy, (ww / 2 + T / 2));                  // 右框
    frame(26, ww, cy, 0);                                // 横中梃
    frame(wh, 26, cy, 0);                                // 竖中梃

    const sill = new THREE.Mesh(new THREE.BoxGeometry(170, 30, ww + T * 2 + 40), frameMat);
    sill.position.set(wx + 85, sillY - T - 15, 0);
    sill.castShadow = false; sill.receiveShadow = true;
    scene.add(sill);

    // 玻璃：程序化磨砂马赛克窗。窗外世界画在一张 canvas 上，
    // 再按玻璃砖切成小块，砖缝留细线；这样不需要任何图片资源。
    windowCanvas = document.createElement('canvas');
    windowCanvas.width = 384; windowCanvas.height = 200;
    windowCtx = windowCanvas.getContext('2d');
    windowScene = document.createElement('canvas');
    windowScene.width = 192; windowScene.height = 100;
    windowSceneCtx = windowScene.getContext('2d');
    windowBlur = document.createElement('canvas');
    windowBlur.width = 384; windowBlur.height = 200;
    windowBlurCtx = windowBlur.getContext('2d');
    windowTex = new THREE.CanvasTexture(windowCanvas);
    if (THREE.SRGBColorSpace) windowTex.colorSpace = THREE.SRGBColorSpace;
    windowPane = new THREE.Mesh(
      new THREE.PlaneGeometry(ww, wh),
      new THREE.MeshBasicMaterial({
        map: windowTex, transparent: true, opacity: 1, depthWrite: false,
      })
    );
    windowPane.rotation.y = Math.PI / 2;
    windowPane.position.set(wx + 8, cy, 0);
    scene.add(windowPane);
    registerInteractable(windowPane, 'window');   // 点窗户 = 环境声菜单
    ambRefs.pane = windowPane;
    drawWindowTexture(performance.now());

    // 夜空星点：窗洞外的一块点云，只在 Night 显示。
    const starN = 180;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starN * 3);
    for (let i = 0; i < starN; i++) {
      starPos[i * 3] = wx - 260 - Math.random() * 340;
      starPos[i * 3 + 1] = sillY + 20 + Math.random() * (wh - 30);
      starPos[i * 3 + 2] = (Math.random() * 2 - 1) * (ww / 2 - 30);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xdbe8ff, size: 2.4, transparent: true, opacity: 0.72,
        depthWrite: false, sizeAttenuation: false,
      })
    );
    starField.visible = false;
    scene.add(starField);
  }


  // ================================================================
  //  窗外世界 + 磨砂马赛克玻璃
  //  全部画在 CanvasTexture 上：零外部图片，随氛围/音频事件实时变化。
  // ================================================================
  const winStars = [];
  for (let i = 0; i < 90; i++) {
    winStars.push({ x: Math.random(), y: Math.random() * 0.62, r: 0.4 + Math.random() * 1.1 });
  }
  let winBirdSeed = 0;

  function windowMood() {
    return ambName === 'auto' ? (autoApplied || autoPreset()) : ambName;
  }

  function windowEvent(kind, pan) {
    // pan=0 时随机取一个方向：车和人有时从左往右、有时反过来
    let p = Number.isFinite(pan) ? pan : 0;
    if (p === 0 && (kind === 'car' || kind === 'siren')) p = Math.random() < 0.5 ? -1 : 1;
    if (kind === 'car' || kind === 'siren') {
      outsideCars.push({
        x: p < 0 ? -0.18 : 1.18,
        dir: p < 0 ? 1 : -1,
        y: 0.66 + Math.random() * 0.10,
        // 窗外是远处街景，速度按"隔着一条街"来：慢到几乎察觉不到，
        // 只有盯着看才发现车/人慢慢走过去。
        speed: 0.030 + Math.random() * 0.018,
        life: 0,
      });
    } else if (kind === 'person') {
      outsidePeople.push({
        x: p < 0 ? -0.12 : 1.12,
        dir: p < 0 ? 1 : -1,
        y: 0.70 + Math.random() * 0.08,
        speed: 0.006 + Math.random() * 0.004,
        life: 0,
      });
    } else if (kind === 'bird') {
      outsideBirds.push({ x: 0.05 + Math.random() * 0.5, y: 0.18 + Math.random() * 0.25,
        vx: 0.016 + Math.random() * 0.012, life: 0, seed: winBirdSeed++ });
    }
    if (outsideCars.length > 4) outsideCars.splice(0, outsideCars.length - 4);
    if (outsidePeople.length > 3) outsidePeople.splice(0, outsidePeople.length - 3);
    if (outsideBirds.length > 6) outsideBirds.splice(0, outsideBirds.length - 6);
    const eff = windowMood();
    if ((kind === 'car' || kind === 'siren') && (eff === 'evening' || eff === 'night')) {
      spawnHeadlight(kind === 'siren', p);
    }
  }

  function drawWindowTexture(now) {
    if (!windowCtx || !windowSceneCtx || !windowBlurCtx) return;
    const W = windowCanvas.width, H = windowCanvas.height;
    const S = windowScene, SW = S.width, SH = S.height;
    const c = windowSceneCtx;
    const eff = windowMood();
    const t = now / 1000;
    const dt = windowLastTime ? Math.min(0.15, (now - windowLastTime) / 1000) : 0;
    windowLastTime = now;
    const q = qualityName === 'auto' ? autoQuality() : qualityName;
    const cols = q === 'high' ? 18 : (q === 'medium' ? 14 : 10);
    const rows = q === 'high' ? 10 : (q === 'medium' ? 8 : 6);

    // ---- 天空 ----
    const sky = eff === 'night'
      ? ['#071322', '#02060c']
      : (eff === 'evening' ? ['#8f4e37', '#2c1a26']
        : (eff === 'day' ? ['#9fc7df', '#e8d8b8'] : ['#263849', '#0b121b']));
    const g = c.createLinearGradient(0, 0, 0, SH);
    g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]);
    c.fillStyle = g; c.fillRect(0, 0, SW, SH);

    // ---- 星 / 月 ----
    if (eff === 'night') {
      for (const st of winStars) {
        c.globalAlpha = 0.35 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.7 + st.x * 20));
        c.fillStyle = '#dfe9ff';
        c.beginPath(); c.arc(st.x * SW, st.y * SH, st.r, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;
      const mx = SW * 0.72, my = SH * 0.24;
      const mg = c.createRadialGradient(mx, my, 1, mx, my, 18);
      mg.addColorStop(0, 'rgba(240,246,255,0.95)');
      mg.addColorStop(0.35, 'rgba(210,224,255,0.45)');
      mg.addColorStop(1, 'rgba(180,210,255,0)');
      c.fillStyle = mg; c.beginPath(); c.arc(mx, my, 18, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#eef4ff'; c.beginPath(); c.arc(mx, my, 6, 0, Math.PI * 2); c.fill();
    } else {
      const sx = SW * (eff === 'day' ? 0.68 : 0.55), sy = SH * (eff === 'day' ? 0.22 : 0.30);
      const sg = c.createRadialGradient(sx, sy, 2, sx, sy, 34);
      sg.addColorStop(0, eff === 'day' ? 'rgba(255,250,220,0.95)' : 'rgba(255,190,120,0.9)');
      sg.addColorStop(0.3, eff === 'day' ? 'rgba(255,240,190,0.5)' : 'rgba(255,150,90,0.4)');
      sg.addColorStop(1, 'rgba(255,220,150,0)');
      c.fillStyle = sg; c.beginPath(); c.arc(sx, sy, 34, 0, Math.PI * 2); c.fill();
      c.fillStyle = eff === 'day' ? '#fff8d8' : '#ffd9a0';
      c.beginPath(); c.arc(sx, sy, eff === 'day' ? 7 : 6, 0, Math.PI * 2); c.fill();
    }

    // ---- 远处楼群 ----
    c.fillStyle = eff === 'night' ? '#0a1018' : 'rgba(28,36,44,0.85)';
    let bx = 0;
    while (bx < SW) {
      const bw = 10 + Math.random() * 18;
      const bh = 8 + Math.random() * 26;
      c.fillRect(bx, SH * 0.58 - bh, bw, bh);
      bx += bw + 3;
    }

    // ---- 树影 ----
    const sway = Math.sin(t * 0.55) * 1.1 + Math.sin(t * 1.3) * 0.35;
    c.strokeStyle = eff === 'night' ? '#071018' : 'rgba(18,28,24,0.9)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(SW * 0.18, SH);
    c.quadraticCurveTo(SW * 0.2 + sway, SH * 0.66, SW * 0.22 + sway * 1.5, SH * 0.38);
    c.stroke();
    for (let i = 0; i < 7; i++) {
      const yy = SH * (0.38 + i * 0.05);
      const side = i % 2 ? 1 : -1;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(SW * 0.21 + sway * 1.2, yy);
      c.quadraticCurveTo(SW * (0.21 + side * 0.07) + sway * 2, yy - 3,
        SW * (0.21 + side * 0.12) + sway * 2.4, yy - 7);
      c.stroke();
    }
    c.fillStyle = eff === 'night' ? 'rgba(6,18,14,0.9)' : 'rgba(24,52,34,0.75)';
    for (let i = 0; i < 8; i++) {
      const a = i * 2.1 + sway * 0.1;
      c.beginPath();
      c.ellipse(SW * 0.22 + Math.cos(a) * 15, SH * 0.40 + Math.sin(a) * 9, 8, 5, a, 0, Math.PI * 2);
      c.fill();
    }

    // ---- 街道 ----
    c.fillStyle = eff === 'night' ? '#05090d' : 'rgba(24,28,33,0.85)';
    c.fillRect(0, SH * 0.72, SW, SH * 0.28);
    c.strokeStyle = eff === 'night' ? 'rgba(180,200,230,0.10)' : 'rgba(220,210,180,0.14)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, SH * 0.86); c.lineTo(SW, SH * 0.86); c.stroke();

    // ---- 车 / 人 / 鸟 ----
    for (let i = outsideCars.length - 1; i >= 0; i--) {
      const car = outsideCars[i];
      car.x += car.dir * car.speed * dt;
      if (car.x < -0.3 || car.x > 1.3) { outsideCars.splice(i, 1); continue; }
      const cw = SW * 0.085, ch = SH * 0.075;
      const cx = car.x * SW, cy = car.y * SH;
      c.fillStyle = 'rgba(10,14,20,0.82)';
      c.beginPath();
      c.roundRect(cx - cw / 2, cy - ch, cw, ch, 3);
      c.fill();
      c.fillStyle = 'rgba(255,220,150,0.55)';
      c.fillRect(cx + (car.dir > 0 ? cw / 2 - 2 : -cw / 2), cy - ch * 0.55, 2, 2);
    }
    for (let i = outsidePeople.length - 1; i >= 0; i--) {
      const pp = outsidePeople[i];
      pp.x += pp.dir * pp.speed * dt;
      if (pp.x < -0.2 || pp.x > 1.2) { outsidePeople.splice(i, 1); continue; }
      const px = pp.x * SW, py = pp.y * SH;
      c.fillStyle = 'rgba(8,12,16,0.8)';
      c.beginPath(); c.arc(px, py - 10, 2.2, 0, Math.PI * 2); c.fill();
      c.fillRect(px - 2, py - 8, 4, 8);
    }
    for (let i = outsideBirds.length - 1; i >= 0; i--) {
      const bd = outsideBirds[i];
      bd.x += bd.vx * dt; bd.life += dt;
      if (bd.x > 1.25 || bd.life > 26) { outsideBirds.splice(i, 1); continue; }
      const bx2 = bd.x * SW, by2 = bd.y * SH + Math.sin(t * 3 + bd.seed) * 1.5;
      c.strokeStyle = 'rgba(15,20,24,0.75)'; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(bx2 - 3, by2); c.quadraticCurveTo(bx2, by2 - 2.5, bx2 + 3, by2); c.stroke();
    }

    // ---- 磨砂：先整张模糊 ----
    windowBlurCtx.clearRect(0, 0, W, H);
    try { windowBlurCtx.filter = 'blur(2.8px)'; } catch (e) { /* ignore */ }
    windowBlurCtx.drawImage(S, 0, 0, W, H);
    try { windowBlurCtx.filter = 'none'; } catch (e) { /* ignore */ }

    // ---- 马赛克玻璃砖 ----
    const fc = windowCtx;
    fc.fillStyle = '#141a22'; fc.fillRect(0, 0, W, H);
    const tw = W / cols, th = H / rows, gap = 2;
    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const jx = Math.sin((rx * 12.9 + ry * 7.7)) * 0.6;
        const jy = Math.cos((rx * 8.3 + ry * 11.1)) * 0.6;
        fc.globalAlpha = 0.82 + ((rx * 7 + ry * 3) % 5) * 0.035;
        fc.drawImage(windowBlur,
          rx * tw + jx, ry * th + jy, tw, th,
          rx * tw + gap, ry * th + gap, tw - gap * 2, th - gap * 2);
      }
    }
    fc.globalAlpha = 1;
    fc.strokeStyle = 'rgba(30,38,46,0.55)'; fc.lineWidth = 0.8;
    for (let rx = 1; rx < cols; rx++) {
      fc.beginPath(); fc.moveTo(rx * tw, 0); fc.lineTo(rx * tw, H); fc.stroke();
    }
    for (let ry = 1; ry < rows; ry++) {
      fc.beginPath(); fc.moveTo(0, ry * th); fc.lineTo(W, ry * th); fc.stroke();
    }
    const sheen = fc.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, 'rgba(220,235,255,0.10)');
    sheen.addColorStop(0.45, 'rgba(220,235,255,0.02)');
    sheen.addColorStop(1, 'rgba(255,255,255,0.00)');
    fc.fillStyle = sheen; fc.fillRect(0, 0, W, H);

    if (windowPane) {
      windowPane.material.color.setRGB(1, 1, 1);
      windowPane.material.opacity = 1;
    }
    windowTex.needsUpdate = true;
    windowLastDraw = now;
  }

  // ---- 窗帘 ----
  // 布褶靠两层叠加：贴图上的明暗竖条（远景最有效）+ 顶点正弦扰动
  // （近景/逆光时轮廓会动）。只做顶点位移的话，布料正对镜头时看不出褶。
  function curtainTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#6b2634'; g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 16) {
      const gr = g.createLinearGradient(x, 0, x + 16, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0.42)');
      gr.addColorStop(0.45, 'rgba(255,120,130,0.16)');
      gr.addColorStop(0.62, 'rgba(255,150,150,0.10)');
      gr.addColorStop(1, 'rgba(0,0,0,0.45)');
      g.fillStyle = gr; g.fillRect(x, 0, 16, 256);
    }
    // 底部压暗一点，像垂到地面的旧丝绒
    const vg = g.createLinearGradient(0, 0, 0, 256);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(0.82, 'rgba(0,0,0,0.06)');
    vg.addColorStop(1, 'rgba(0,0,0,0.34)');
    g.fillStyle = vg; g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function buildCurtains() {
    const wx = -WALL_HX;
    const ww = WIN_HALF_Z * 2 - WIN_FRAME * 2;
    const wh = WIN_Y1 - WIN_Y0;
    const cy = (WIN_Y0 + WIN_Y1) / 2;
    const mat = new THREE.MeshStandardMaterial({
      map: curtainTexture(), color: 0xffffff, roughness: 0.82, metalness: 0.0,
      side: THREE.DoubleSide,
    });
    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uGust = { value: 0 };
      shader.vertexShader = 'uniform float uTime;\nuniform float uGust;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          'float hh = uv.y;',
          'float wave = sin(transformed.x * 0.035 + uTime * 1.1) * (0.5 + hh) * 11.0;',
          'wave += sin(transformed.x * 0.11 - uTime * 0.7) * (0.25 + hh) * 3.0;',
          'transformed.z += wave * (0.7 + uGust);',
        ].join('\n')
      );
      curtainMats.push(shader.uniforms);
    };
    mat.customProgramCacheKey = function () { return 'snk-curtain'; };
    const CH = wh + 90;
    const waist = 0.55;                     // 束带高度（0 = 底，1 = 顶）
    const tieMat = new THREE.MeshStandardMaterial({
      color: 0x7d2a38, roughness: 0.72, metalness: 0.0,
    });
    for (const side of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(260, CH, 22, 30);
      // 漏斗形：腰部收窄，上下展开。顶点在本地 x 方向按高度缩放，
      // 再往墙里收一点，束带处自然形成一捆布。
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const yn = pos.getY(i) / CH + 0.5;
        const d = Math.min(1, Math.abs(yn - waist) / Math.max(waist, 1 - waist));
        const k = 0.42 + 0.58 * Math.pow(d, 1.15);
        pos.setX(i, pos.getX(i) * k);
        pos.setZ(i, pos.getZ(i) - (1 - k) * 16);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.rotation.y = Math.PI / 2;
      // 窗框盒体占 wx .. wx+90；窗帘必须挂在框外（房间一侧），
      // 横向也要避开框沿，否则布面和窗框/玻璃互相穿插。
      m.position.set(wx + 105, cy - 10, side * (ww / 2 + 185));
      m.castShadow = false; m.receiveShadow = true;
      scene.add(m);

      // 束带：布捆腰部的一圈绳，告诉眼睛"这里被扎住了"
      const tie = new THREE.Mesh(
        new THREE.TorusGeometry(58, 5.5, 8, 18),
        tieMat
      );
      tie.rotation.x = Math.PI / 2;
      tie.position.set(wx + 105, cy - 10 + (waist - 0.5) * CH, side * (ww / 2 + 185));
      tie.castShadow = false;
      scene.add(tie);
    }
  }

  // ---- 假光柱 / 浮尘 ----
  // 从当前氛围的太阳位置算光柱方向。光线必须从窗户进来，所以太阳在 +X
  // （match 预设）时把 X 镜像到 -X 一侧；高度/亮度/颜色照旧跟随预设，
  // 时间切换（auto）时 updateShafts 每帧重算。
  function shaftSunInfo() {
    const eff = windowMood();
    const a = AMBIENCE[eff] || AMBIENCE.match;
    const sp = a.sunPos;
    const sx = sp[0] > 0 ? -sp[0] : sp[0];
    return {
      dir: new THREE.Vector3(-sx, -sp[1], -sp[2]).normalize(),
      color: a.sun[0], power: a.sun[1],
    };
  }

  // 光柱 = 窗格本身的平行挤压体。阳光是平行光，穿过窗户时**入口截面
  // 就等于窗格大小**，不会收成一个点；四条边都带软边，远端按距离渐隐。
  // 窗是 2×2 格，所以四束光各对应一格，方向随太阳角度变。
  let shaftMat = null;
  let shaftKey = '';
  const shaftPanes = [];

  function buildLightShafts() {
    lightShafts = new THREE.Group();
    lightShafts.visible = false;
    shaftMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffe1a0) },
        uOpacity: { value: 0.08 },
      },
      vertexShader: [
        'attribute float aT;',
        'attribute vec2 aUv;',
        'varying float vT;',
        'varying vec2 vUv;',
        'void main() {',
        '  vT = aT; vUv = aUv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor;',
        'uniform float uOpacity;',
        'varying float vT;',
        'varying vec2 vUv;',
        'void main() {',
        '  float edge = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));',
        '  float fade = pow(max(0.0, 1.0 - vT), 1.25);',
        '  float a = uOpacity * edge * fade;',
        '  gl_FragColor = vec4(uColor * (0.85 + 0.35 * (1.0 - vT)), a);',
        '}',
      ].join('\n'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    // 玻璃净尺寸 1500×560，中间 26px 十字中梃 → 每格约 737×267。
    const glassHW = WIN_HALF_Z - WIN_FRAME;          // 750
    const glassHH = (WIN_Y1 - WIN_Y0) / 2;           // 280
    const cy = (WIN_Y0 + WIN_Y1) / 2;
    const paneHW = (glassHW - 13) / 2 - 6;           // 362
    const paneHH = (glassHH - 13) / 2 - 6;           // 127
    const cz = (glassHW + 13) / 2;                   // 381.5
    const cyOff = (glassHH + 13) / 2;                // 146.5
    shaftPanes.length = 0;
    // 先建上排：低画质只保留前两束时，留下的是更显眼的上排窗格光。
    for (const sy of [1, -1]) {
      for (const sz of [-1, 1]) {
        shaftPanes.push({ cy: cy + sy * cyOff, cz: sz * cz, hw: paneHW, hh: paneHH });
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), shaftMat);
        mesh.renderOrder = 2;
        mesh.frustumCulled = false;
        lightShafts.add(mesh);
      }
    }
    scene.add(lightShafts);
    updateShafts();
  }

  // 一格窗 → 一束棱柱。近端四角在窗平面，远端四角 = 近端 + dir*len，
  // 截面完全不变（平行光），四个侧面各是一块梯形以上下软边。
  function makeBeamGeometry(pane, dir, len) {
    const x0 = -WALL_HX + 22;
    const corners = [
      new THREE.Vector3(x0, pane.cy - pane.hh, pane.cz - pane.hw),
      new THREE.Vector3(x0, pane.cy - pane.hh, pane.cz + pane.hw),
      new THREE.Vector3(x0, pane.cy + pane.hh, pane.cz + pane.hw),
      new THREE.Vector3(x0, pane.cy + pane.hh, pane.cz - pane.hw),
    ];
    const ends = corners.map(c => c.clone().addScaledVector(dir, len));
    const pos = [], tArr = [], uvArr = [];
    const face = (a, b, c, d) => {
      const quad = [a, b, c, d];
      const ts = [0, 0, 1, 1];
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const order = [0, 1, 2, 0, 2, 3];
      for (const k of order) {
        pos.push(quad[k].x, quad[k].y, quad[k].z);
        tArr.push(ts[k]);
        uvArr.push(uvs[k][0], uvs[k][1]);
      }
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(corners[i], corners[j], ends[j], ends[i]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(tArr, 1));
    geo.setAttribute('aUv', new THREE.Float32BufferAttribute(uvArr, 2));
    return geo;
  }

  function updateShafts() {
    if (!lightShafts || !shaftMat) return;
    const sun = shaftSunInfo();
    const dir = sun.dir;
    const qual = qualityName === 'auto' ? autoQuality() : qualityName;
    const shown = qual === 'high' ? 4 : (qual === 'medium' ? 3 : 2);
    lightShafts.visible = true;
    for (let i = 0; i < lightShafts.children.length; i++) {
      lightShafts.children[i].visible = i < shown;
    }
    const key = [dir.x, dir.y, dir.z].map(v => v.toFixed(3)).join(',') + '|' + qual;
    if (key !== shaftKey) {
      shaftKey = key;
      for (let i = 0; i < shaftPanes.length; i++) {
        const p = shaftPanes[i];
        const fall = (p.cy - FLOOR_Y) / Math.max(0.14, -dir.y);
        const len = Math.max(900, Math.min(5400, fall));
        const mesh = lightShafts.children[i];
        const old = mesh.geometry;
        mesh.geometry = makeBeamGeometry(p, dir, len);
        if (old) old.dispose();
      }
    }
    const col = new THREE.Color(sun.color).lerp(new THREE.Color(0xfff3d8), 0.35);
    shaftMat.uniforms.uColor.value.copy(col);
    shaftMat.uniforms.uOpacity.value = 0.05 + 0.075 * Math.min(1, sun.power / 0.7);
  }

  // ---- 车灯：傍晚/夜里从窗外横穿的光束 ----
  // 由环境声事件（喇叭/警笛）触发，和窗外的车影同步；白色/黄色/淡蓝
  // 三种灯，警笛红蓝交替。光束从窗户高度射进来，扫过房间后淡出。
  let headlight = null;
  let nextHeadlightAt = 0;
  function headlightMaterial(color) {
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.20 } },
      vertexShader: [
        'attribute float aT;',
        'attribute vec2 aUv;',
        'varying float vT;',
        'varying vec2 vUv;',
        'void main() {',
        '  vT = aT; vUv = aUv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor;',
        'uniform float uOpacity;',
        'varying float vT;',
        'varying vec2 vUv;',
        'void main() {',
        '  float edge = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x));',
        '  float fade = pow(max(0.0, 1.0 - vT), 1.1);',
        '  gl_FragColor = vec4(uColor * (1.1 + 0.5 * (1.0 - vT)), uOpacity * edge * fade);',
        '}',
      ].join('\n'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }

  function carBeamGeo(hw, hh, len, dir) {
    const corners = [
      new THREE.Vector3(0, -hh, -hw), new THREE.Vector3(0, -hh, hw),
      new THREE.Vector3(0, hh, hw), new THREE.Vector3(0, hh, -hw),
    ];
    const ends = corners.map(c => c.clone().addScaledVector(dir, len));
    const pos = [], tArr = [], uvArr = [];
    const face = (a, b, c, d) => {
      const quad = [a, b, c, d], ts = [0, 0, 1, 1];
      const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(quad[k].x, quad[k].y, quad[k].z);
        tArr.push(ts[k]);
        uvArr.push(uvs[k][0], uvs[k][1]);
      }
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(corners[i], corners[j], ends[j], ends[i]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(tArr, 1));
    geo.setAttribute('aUv', new THREE.Float32BufferAttribute(uvArr, 2));
    return geo;
  }

  function spawnHeadlight(siren, pan) {
    if (headlight || !scene) return;
    const tt = perfNow();
    if (tt < nextHeadlightAt) return;          // 偶尔一辆，别跟着每个喇叭刷屏
    nextHeadlightAt = tt + 26000 + Math.random() * 34000;
    const dir = new THREE.Vector3(1, -0.13, 0).normalize();
    const len = 3800;
    const cols = siren
      ? [0xff2424, 0x2a62ff]
      : [[0xfff4dc, 0xffffff][0], 0xffd27a, 0xdbe8ff];
    const main = siren ? cols[0] : cols[(Math.random() * 3) | 0];
    const group = new THREE.Group();
    const beams = [];
    for (let i = 0; i < 2; i++) {
      const mat = headlightMaterial(siren ? cols[i % 2] : main);
      const mesh = new THREE.Mesh(carBeamGeo(150, 78, len, dir), mat);
      mesh.position.z = (i ? 1 : -1) * 165;
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      group.add(mesh);
      beams.push(mesh);
    }
    const light = new THREE.PointLight(siren ? cols[0] : main, 1.1, 2600, 2);
    light.position.set(1000, 170, 0);
    group.add(light);
    group.position.set(-WALL_HX + 54, 330, 0);
    (roomRoot || scene).add(group);
    const fromLeft = !(Number.isFinite(pan) && pan > 0);
    headlight = {
      group, beams, light, t: 0, dur: 4.8 + Math.random() * 3.2,
      z0: fromLeft ? -980 : 980, z1: fromLeft ? 980 : -980,
      siren, cols, last: perfNow(),
    };
  }

  function updateHeadlight(now) {
    if (!headlight) return;
    const h = headlight;
    const dt = Math.min(0.12, Math.max(0, (now - h.last) / 1000));
    h.last = now;
    h.t += dt;
    const u = Math.min(1, h.t / h.dur);
    const edge = Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.12);
    const z = h.z0 + (h.z1 - h.z0) * u;
    h.group.position.z = z;
    h.group.rotation.y = Math.sin(u * Math.PI) * 0.10;
    let color = h.cols[0];
    if (h.siren) {
      const k = Math.sin(h.t * 11) > 0 ? 0 : 1;
      color = h.cols[k];
      h.beams[0].material.uniforms.uColor.value.setHex(h.cols[0]);
      h.beams[1].material.uniforms.uColor.value.setHex(h.cols[1]);
      h.beams[0].material.uniforms.uOpacity.value = edge * (k === 0 ? 0.30 : 0.08);
      h.beams[1].material.uniforms.uOpacity.value = edge * (k === 1 ? 0.30 : 0.08);
      h.light.color.setHex(color);
      h.light.intensity = edge * (k === 0 ? 2.0 : 1.4);
    } else {
      for (const m of h.beams) {
        m.material.uniforms.uOpacity.value = edge * 0.20;
      }
      h.light.color.setHex(color);
      h.light.intensity = edge * 1.1;
    }
    if (u >= 1) {
      if (h.group.parent) h.group.parent.remove(h.group);
      disposeGroup(h.group);
      headlight = null;
    }
  }

  function buildMotes() {
    const n = 180;
    const pos = new Float32Array(n * 3);
    moteData = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const x = -2600 + Math.random() * 2400;
      const y = FLOOR_Y + 120 + Math.random() * 1200;
      const z = (Math.random() - 0.5) * 1800;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      moteData[i * 4] = x; moteData[i * 4 + 1] = y; moteData[i * 4 + 2] = z;
      moteData[i * 4 + 3] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffe0a8, size: 3.2, transparent: true, opacity: 0.22,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    motes = new THREE.Points(geo, mat);
    motes.frustumCulled = false;
    scene.add(motes);
  }

  // 光斑：窗光里的散景。少量、大小不一、颜色各异，缓慢漂移，
  // 用 additive 的 Sprite（永远面向镜头）叠在光柱附近。
  function bokehTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,0.85)');
    rg.addColorStop(0.35, 'rgba(255,255,255,0.32)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  function buildBokeh() {
    const tex = bokehTexture();
    const cols = [0xffd9a0, 0xffc070, 0xa8d8ff, 0xfff0c8, 0xffb0a0];
    bokeh = new THREE.Group();
    bokehData = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex, color: cols[i % cols.length], transparent: true,
        opacity: 0.10, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const s = new THREE.Sprite(mat);
      const d = {
        x: -2950 + Math.random() * 1500,
        y: 140 + Math.random() * 1050,
        z: -650 + Math.random() * 1300,
        ph: Math.random() * Math.PI * 2,
        size: 34 + Math.random() * 96,
      };
      s.position.set(d.x, d.y, d.z);
      s.scale.set(d.size, d.size, 1);
      s.renderOrder = 3;
      bokeh.add(s);
      bokehData.push(d);
    }
    scene.add(bokeh);
  }

  function configureAtmosphere() {
    const q = qualityName === 'auto' ? autoQuality() : qualityName;
    if (lightShafts) { lightShafts.visible = true; updateShafts(); }
    if (motes) {
      const n = q === 'high' ? 180 : (q === 'medium' ? 120 : 60);
      motes.geometry.setDrawRange(0, n);
    }
    if (bokeh) {
      const n = q === 'high' ? 10 : (q === 'medium' ? 8 : 5);
      for (let i = 0; i < bokeh.children.length; i++) {
        bokeh.children[i].visible = i < n;
      }
    }
  }

  function updateAtmosphere(now) {
    const q = qualityName === 'auto' ? autoQuality() : qualityName;
    // 光柱方向/亮度/颜色每帧跟着太阳预设走（auto 时间切换时自然过渡）
    updateShafts();
    updateHeadlight(now);
    for (let i = 0; i < curtainMats.length; i++) {
      curtainMats[i].uTime.value = now * 0.001;
      curtainMats[i].uGust.value = 0.25 + 0.2 * Math.sin(now * 0.00017);
    }
    if (motes) {
      const n = q === 'high' ? 180 : (q === 'medium' ? 120 : 60);
      const pos = motes.geometry.attributes.position.array;
      for (let i = 0; i < n; i++) {
        const p = moteData[i * 4 + 3];
        pos[i * 3] = moteData[i * 4] + Math.sin(now * 0.00018 + p) * 26;
        pos[i * 3 + 1] = moteData[i * 4 + 1] + Math.sin(now * 0.00013 + p * 1.7) * 18;
        pos[i * 3 + 2] = moteData[i * 4 + 2] + Math.cos(now * 0.00012 + p) * 22;
      }
      motes.geometry.attributes.position.needsUpdate = true;
    }
    if (bokeh && bokehData) {
      const eff = windowMood();
      const boost = eff === 'night' ? 0.55 : (eff === 'evening' ? 1.1 : 1.0);
      const n = q === 'high' ? 10 : (q === 'medium' ? 8 : 5);
      for (let i = 0; i < n; i++) {
        const s = bokeh.children[i], d = bokehData[i];
        s.position.x = d.x + Math.sin(now * 0.00012 + d.ph) * 42;
        s.position.y = d.y + Math.sin(now * 0.00009 + d.ph * 1.7) * 30;
        s.position.z = d.z + Math.cos(now * 0.00011 + d.ph) * 36;
        s.material.opacity = (0.055 + 0.045 * (0.5 + 0.5 * Math.sin(now * 0.0006 + d.ph))) * boost;
      }
    }
    const roomVisible = roomRoot && roomRoot.visible;
    if (roomVisible && now - windowLastDraw > (q === 'high' ? 55 : (q === 'medium' ? 80 : 140))) {
      drawWindowTexture(now);
    }
  }

  // 一盏吊灯 = 吊绳 + 锥形灯罩 + 朝下的发光面片 + 一盏不投影的 SpotLight。
  //
  // ⚠ 结构上必须分成**两层 Group**，不能把五个东西平铺在一个 g 里：
  //   俯视图（正交相机）下三盏灯正好投影在台面上，把台呢糊出三个大圆 —— 必须能藏起来。
  //   但 three.js r149 的 WebGLRenderer.projectObject 遍历时就带 `if (!object.visible) return`
  //   且这一支**同时管光照**：藏了父 Group，里面的 SpotLight 会被一起摘掉，场景立刻变暗。
  //   所以：能藏的网格放内层 vis，灯（和它的 target）留在外层 g 上，永不可见性无关。
  //   藏 vis 同时消掉 shade.castShadow 投出的那道影子 —— 阴影贴图那一趟走的是同一个
  //   projectObject，visible === false 的物体连阴影都不参与。
  function buildLamp(cx, cz, shadowCaster) {
    const shadeY = 620;                    // 灯罩离台呢的高度（≈1630mm）
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);             // cx/cz 已经是 three 世界的坐标

    // 内层：所有看得见的部分，俯视图下整组隐藏
    const vis = new THREE.Group();
    g.add(vis);
    lampVis.push(vis);
    lampColliders.push({ x: cx, y: shadeY, z: cz, r: 420 });

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, CEIL_Y - shadeY, 8),
      new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 0.8 })
    );
    cord.position.y = (CEIL_Y + shadeY) / 2;
    vis.add(cord);

    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x1c3b2c, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide,
    });
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(26, 78, 66, 24, 1, true), shadeMat
    );
    shade.position.y = shadeY;
    shade.castShadow = false;
    vis.add(shade);

    // 顶盖：灯罩原本上下都开口，从高处/屋顶方向看会看到罩内亮面，
    // 像光从顶部穿出去。加一块不透明顶盖，光只从下面的锥口出来。
    const shadeCap = new THREE.Mesh(
      new THREE.CircleGeometry(27, 24), shadeMat
    );
    shadeCap.rotation.x = -Math.PI / 2;      // 法线朝上
    shadeCap.position.y = shadeY + 33;
    vis.add(shadeCap);

    // 朝下的发光面片：灯看着是亮的
    const bulb = new THREE.Mesh(
      new THREE.CircleGeometry(72, 24),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.4, 2.1, 1.7), transparent: true, opacity: 0.9,
      })
    );
    bulb.rotation.x = Math.PI / 2;         // 法线朝下
    bulb.position.y = shadeY - 32;
    vis.add(bulb);

    // 灯光本体：**不投影**（阴影只留主光一盏），纯氛围。
    // 挂在 g（外层）而不是 vis —— 见上面的注释，它必须活得比可见性长。
    // 强度/色温**由氛围预设写**（applyAmbience 里的 lamp 那一项）：
    // 白天吊灯几乎关掉（0.16），夜里它才是主照明（0.75）。这里给的 0.42 只是
    // 建灯时的初值，init() 末尾那次 applyAmbience 会立刻覆盖掉。
    // 压低过（0.55 → 0.42）是因为三盏灯正下方各有一块光斑，加起来把台呢中路顶亮，
    // 俯视图下看就是"中间发白、四角深"，很不均匀。
    const lamp = new THREE.SpotLight(0xffe6bc, 0.42, 2400, 0.62, 0.55, 1);
    lampLights.push(lamp);
    lampBase.push(0.42);
    lampSway.push({ g: g, phase: Math.random() * Math.PI * 2 });
    lamp.position.set(0, shadeY - 30, 0);
    lamp.target.position.set(0, -shadeY, 0);
    if (shadowCaster) {
      // 每盏吊灯都投一张软阴影：三盏不同方位，球会落下多道方向略不同的影子。
      // 灯一摇，三张影子也跟着轻微移动。
      lamp.castShadow = true;
      lamp.shadow.mapSize.width = 1024;
      lamp.shadow.mapSize.height = 1024;
      lamp.shadow.camera.near = 40;
      lamp.shadow.camera.far = 1800;
      lamp.shadow.bias = -0.0012;
      lamp.shadow.normalBias = 0.8;
      lamp.shadow.radius = 1.5;
    }
    g.add(lamp);
    g.add(lamp.target);

    scene.add(g);
    registerInteractable(g, 'lamp');
  }

  // ================================================================
  //  球 / 球杆 / 幽灵球
  // ================================================================
  function ensureBall(i) {
    if (ballMesh[i]) return ballMesh[i];
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 24, 16),
      meshMat('#ffffff', 0.14, 0.05)
    );
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    ballMesh[i] = m;
    return m;
  }

  // ---- 落袋动画：球落进袋口，下沉 + 缩小 + 淡出 ----
  // 物理层在 potBall() 里把球标成 !isOnTable()，并（真实对局里）通过
  // ev.pottedBalls 把球对象和捕获点交给 main.js。这里只做视觉，不改物理。
  function ballBaseMat(b) {
    const col = C.COL[b.label] || '#cccccc';
    return (C.isPoolLabel && C.isPoolLabel(b.label))
      ? poolBallMat(b.label)
      : meshMat(col, b.label === 'white' ? 0.12 : 0.14, 0.05);
  }

  function nearestPocket(x, y) {
    let best = C.pockets[0], bd = Infinity;
    for (let i = 0; i < C.pockets.length; i++) {
      const p = C.pockets[i];
      const dx = x - p.x, dy = y - p.y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function finishPotAnim(a, hide) {
    if (a.mesh) {
      a.mesh.material = a.base;
      a.mesh.scale.setScalar(1);
      a.mesh.castShadow = true;
      if (hide) a.mesh.visible = false;
    }
    if (a.fade) { a.fade.dispose(); a.fade = null; }
  }

  function startPotAnim(idx, ball, x, y, speed) {
    if (!ball) return;
    const m = ensureBall(idx);
    for (let i = potAnims.length - 1; i >= 0; i--) {
      if (potAnims[i].ball === ball) {
        finishPotAnim(potAnims[i], true);
        potAnims.splice(i, 1);
      }
    }
    const base = ballBaseMat(ball);
    const fade = base.clone();
    fade.transparent = true;
    fade.opacity = 1;
    m.material = fade;
    m.visible = true;
    m.castShadow = false;
    m.scale.setScalar(1);
    const pk = nearestPocket(x, y);
    // 入袋速度决定下坠时间：快球 0.16–0.24s，慢球 0.4–0.48s。
    const sp = Math.max(0, speed || 0);
    const dur = Math.max(0.16, Math.min(0.48, 0.16 + sp * 0.008));
    const a = {
      ball: ball, mesh: m, base: base, fade: fade, t: 0, dur: dur,
      x0: X(x), z0: Z(y), x1: X(pk.x), z1: Z(pk.y),
      y0: BALL_R + 0.05, y1: -BALL_R * 2.4,
    };
    m.position.set(a.x0, a.y0, a.z0);
    potAnims.push(a);
  }

  function updatePotAnims(dt, balls) {
    for (let i = potAnims.length - 1; i >= 0; i--) {
      const a = potAnims[i];
      // 换局/抢黑/读档会替换球对象：旧动画立即取消，别留在场上
      if (balls.indexOf(a.ball) < 0) {
        finishPotAnim(a, true);
        potAnims.splice(i, 1);
        continue;
      }
      a.t += dt;
      const u = Math.min(1, a.t / a.dur);
      const e = u * u * (3 - 2 * u);       // 水平缓入缓出
      const sink = u * u;                  // 竖直自由落体感
      a.mesh.position.set(
        a.x0 + (a.x1 - a.x0) * e,
        a.y0 + (a.y1 - a.y0) * sink,
        a.z0 + (a.z1 - a.z0) * e
      );
      a.mesh.scale.setScalar(1 - 0.35 * e);
      a.fade.opacity = 1 - 0.9 * e;
      if (u >= 1) {
        finishPotAnim(a, true);
        potAnims.splice(i, 1);
      }
    }
  }

  function buildCue() {
    cueGroup = new THREE.Group();
    // 三层结构（第八轮）：
    //   cueGroup —— 放在白球上，只改 yaw
    //   cueTilt  —— 绕 Z 轴俯仰，原点就在白球中心，所以**杆头不动、杆尾抬起**
    //   杆身/皮头 —— 沿局部 -X 向后延伸
    cueTilt = new THREE.Group();
    cueGroup.add(cueTilt);

    // 球杆拆成 5 段：先角/前节/后节/握把/尾帽。
    // 圆柱默认沿 Y 轴，绕 Z 转 90° 后：+Y → -X（杆尾），-Y → +X（杆头）。
    // 所以 CylinderGeometry 的第一个半径是杆尾、第二个是杆头 ——
    // 旧代码写成了 (1.5, 3.2)，实际上"杆头比杆尾粗"，像一根牙签。
    cueMesh = new THREE.Group();

    function cuePart(rTop, rBottom, len, x, mat) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, len, 18), mat);
      m.rotation.z = Math.PI / 2;
      m.position.x = x;
      m.castShadow = true;
      cueMesh.add(m);
      return m;
    }

    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xc99b62, roughness: 0.34, metalness: 0.04 });
    const buttMat = new THREE.MeshStandardMaterial({ color: 0x3a2113, roughness: 0.46, metalness: 0.08 });
    const wrapMat = new THREE.MeshStandardMaterial({ color: 0x141018, roughness: 0.82 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.32, metalness: 0.7 });

    // 杆头 → 杆尾：先角 → 前节 → 后节 → 握把 → 尾帽
    // 真实比例：职业杆约 1450mm。场景 1px = 2.62mm（1360px / 3569mm），
    // 所以整根杆约 552px，按杆头→杆尾 10+365+102+54+20 分配。
    cuePart(1.35, 1.35, 10, -5, new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.35 }));
    cuePart(2.15, 1.35, 365, -192.5, shaftMat);
    cuePart(3.1, 2.15, 102, -426, buttMat);
    cuePart(3.5, 3.1, 54, -504, wrapMat);
    cuePart(3.9, 3.5, 20, -541, brassMat);
    cueMesh.castShadow = true;
    cueTilt.add(cueMesh);

    cueTip = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.35, 7, 14),
      new THREE.MeshStandardMaterial({ color: 0x27506e, roughness: 0.72 })
    );
    cueTip.rotation.z = Math.PI / 2;
    cueTilt.add(cueTip);

    cueGroup.visible = false;
    scene.add(cueGroup);

    // 架杆：白球离身后库边太远时，在球杆下面支一个小桥。
    // 纯视觉，不参与物理；位置和朝向每帧由 render() 更新。
    cueRest = new THREE.Group();
    const restWood = new THREE.MeshStandardMaterial({ color: 0x6b4428, roughness: 0.48, metalness: 0.03 });
    const restBrass = new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.32, metalness: 0.65 });
    // 真实架杆：约 145cm 的木杆 + 黄铜 X 形头（cross rest）。
    // 场景比例 1px≈2.62mm，所以杆身约 510px，头部约 30px 宽。
    const restShaft = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, 510, 16), restWood);
    restShaft.rotation.z = Math.PI / 2;
    restShaft.position.set(-265, 6, 0);
    restShaft.castShadow = true;
    cueRest.add(restShaft);

    const restButt = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 18, 14), restBrass);
    restButt.rotation.z = Math.PI / 2;
    restButt.position.set(-526, 6, 0);
    restButt.castShadow = true;
    cueRest.add(restButt);

    const restRing = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.35, 5, 14), restBrass);
    restRing.rotation.z = Math.PI / 2;
    restRing.position.set(-487, 6, 0);
    cueRest.add(restRing);

    // 黄铜 X 头：两根交叉的扁杆，托住球杆。
    const restCollar = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 18, 14), restBrass);
    restCollar.rotation.z = Math.PI / 2;
    restCollar.position.set(-8, 8, 0);
    restCollar.castShadow = true;
    cueRest.add(restCollar);

    for (const ang of [-0.52, 0.52]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(6, 3.2, 34), restBrass);
      bar.rotation.x = ang;
      bar.position.set(0, 11, 0);
      bar.castShadow = true;
      cueRest.add(bar);
      // X 头两端的黄铜小球
      for (const sz of [-1, 1]) {
        const tip = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), restBrass);
        tip.position.set(0, 11 + Math.sin(ang) * 15 * sz, Math.cos(ang) * 15 * sz);
        cueRest.add(tip);
      }
    }

    // 木托底，别让黄铜 X 头看起来悬在桌面
    const restBase = new THREE.Mesh(new THREE.BoxGeometry(9, 4, 24), restWood);
    restBase.position.set(-2, 4, 0);
    restBase.castShadow = true;
    cueRest.add(restBase);

    cueRest.visible = false;
    scene.add(cueRest);
  }

  function buildHelpers() {
    ghostMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 })
    );
    ghostMesh.visible = false;
    scene.add(ghostMesh);

    cuePulse = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 1.3, BALL_R * 2.4, 32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, side: THREE.DoubleSide })
    );
    cuePulse.rotation.x = -Math.PI / 2;
    cuePulse.visible = false;
    scene.add(cuePulse);

    // 击点标记：球杆真正接触的那一点，贴在**朝向球杆**的球面上。
    // 用小圆球而不是圆片：俯视正交机下，接触点在球的侧面，圆片会侧着看不见；
    // 小圆球从任何机位都能读成一个点。
    spinDot = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xff4848 })
    );
    spinDot.visible = false;
    scene.add(spinDot);
  }

  // 目标球光环（按需扩容）
  function ensureRing(i) {
    if (ringPool[i]) return ringPool[i];
    const r = new THREE.Mesh(
      new THREE.RingGeometry(BALL_R * 1.15, BALL_R * 1.75, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd93d, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.5;
    scene.add(r);
    ringPool[i] = r;
    return r;
  }

  // ================================================================
  //  条带几何体（把一串点变成有宽度的带子——three 的 Line 线宽无效）
  // ================================================================
  function ribbonGeometry(points, width, y) {
    const n = points.length;
    if (n < 2) return null;
    const pos = new Float32Array((n - 1) * 6 * 3);
    const hw = width / 2;
    let k = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = points[i], b = points[i + 1];
      let dx = b.x - a.x, dz = b.y - a.y;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const px = -dz * hw, pz = dx * hw;
      const ax = X(a.x), az = Z(a.y), bx = X(b.x), bz = Z(b.y);
      // 两个三角形
      pos[k++] = ax - px; pos[k++] = y; pos[k++] = az - pz;
      pos[k++] = ax + px; pos[k++] = y; pos[k++] = az + pz;
      pos[k++] = bx + px; pos[k++] = y; pos[k++] = bz + pz;

      pos[k++] = ax - px; pos[k++] = y; pos[k++] = az - pz;
      pos[k++] = bx + px; pos[k++] = y; pos[k++] = bz + pz;
      pos[k++] = bx - px; pos[k++] = y; pos[k++] = bz - pz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }

  // 复用一个带子对象，内容变了就换几何体、旧的销毁
  function updateRibbon(slot, points, width, y, color, opacity) {
    if (!slot.mesh) {
      slot.mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: opacity, side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      slot.mesh.renderOrder = 5;
      scene.add(slot.mesh);
    }
    const geo = ribbonGeometry(points, width, y);
    if (!geo) { slot.mesh.visible = false; slot.mesh.geometry.dispose(); slot.mesh.geometry = new THREE.BufferGeometry(); return; }
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = geo;
    slot.mesh.material.color.set(color);
    slot.mesh.material.opacity = opacity;
    slot.mesh.visible = true;
  }


  // 渐变母球轨迹：UV + 一张横向 alpha 渐变纹理，沿长度淡出。
  // 放在 y=0.55 的台面平面上，depthTest 会让球挡住线。
  let fadeTex = null;
  function ensureFadeTexture() {
    if (fadeTex) return fadeTex;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 1;
    const g = c.getContext('2d');
    const img = g.createImageData(256, 1);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      const a = Math.round(Math.pow(1 - t, 1.35) * 255);
      img.data[i * 4] = 255;
      img.data[i * 4 + 1] = 238;
      img.data[i * 4 + 2] = 102;
      img.data[i * 4 + 3] = a;
    }
    g.putImageData(img, 0, 0);
    fadeTex = new THREE.CanvasTexture(c);
    fadeTex.minFilter = THREE.LinearFilter;
    fadeTex.magFilter = THREE.LinearFilter;
    fadeTex.needsUpdate = true;
    return fadeTex;
  }

  function fadeRibbonGeometry(points, maxLen, width, y) {
    if (!points || points.length < 2) return null;
    const clip = [points[0]];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (total + d <= maxLen) { clip.push(b); total += d; }
      else {
        const t = (maxLen - total) / Math.max(0.0001, d);
        clip.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        break;
      }
    }
    const n = clip.length;
    if (n < 2) return null;
    const hw = width / 2;
    const pos = new Float32Array((n - 1) * 6 * 3);
    const uv = new Float32Array((n - 1) * 6 * 2);
    let k = 0, u = 0, run = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = clip[i], b = clip[i + 1];
      let dx = b.x - a.x, dz = b.y - a.y;
      const len = Math.hypot(dx, dz) || 1;
      const u0 = Math.min(1, run / maxLen);
      run += len;
      const u1 = Math.min(1, run / maxLen);
      dx /= len; dz /= len;
      const px = -dz * hw, pz = dx * hw;
      const ax = X(a.x), az = Z(a.y), bx = X(b.x), bz = Z(b.y);
      const verts = [
        ax - px, y, az - pz,  ax + px, y, az + pz,  bx + px, y, bz + pz,
        ax - px, y, az - pz,  bx + px, y, bz + pz,  bx - px, y, bz - pz,
      ];
      for (let j = 0; j < verts.length; j++) pos[k++] = verts[j];
      const us = [u0, u0, u1, u0, u1, u1];
      for (let j = 0; j < 6; j++) { uv[u++] = us[j]; uv[u++] = 0.5; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  function updateFadeRibbon(pv) {
    if (!fadeSlot.mesh) {
      fadeSlot.mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({
          map: ensureFadeTexture(), transparent: true, depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      fadeSlot.mesh.renderOrder = 5;
      scene.add(fadeSlot.mesh);
    }
    const path = pv && pv.cuePath;
    if (!path || path.length < 2) { fadeSlot.mesh.visible = false; fadeSlot.key = ''; return; }
    let key = path.length + ':';
    for (let i = 0; i < path.length; i += 6) {
      key += Math.round(path[i].x) + ',' + Math.round(path[i].y) + ';';
    }
    if (key !== fadeSlot.key) {
      fadeSlot.key = key;
      const geo = fadeRibbonGeometry(path, C.CUE_GUIDE_MAX, 2.4, 0.55);
      fadeSlot.mesh.geometry.dispose();
      fadeSlot.mesh.geometry = geo || new THREE.BufferGeometry();
      fadeSlot.mesh.visible = !!geo;
    } else {
      fadeSlot.mesh.visible = true;
    }
  }

  // 首碰球方向扇形：台面上的平面多边形，球会遮住它。
  function updateFan(pv) {
    if (!fanSlot.mesh) {
      fanSlot.mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({
          color: 0xffc450, transparent: true, opacity: 0.38,
          depthWrite: false, side: THREE.DoubleSide,
        })
      );
      fanSlot.mesh.renderOrder = 4;
      scene.add(fanSlot.mesh);
    }
    const fc = pv && pv.firstContact;
    const dir = pv && pv.firstContactDir;
    if (!fc || !dir) { fanSlot.mesh.visible = false; fanSlot.key = ''; return; }
    const ax = Number.isFinite(pv.firstContactX) ? pv.firstContactX : fc.x;
    const ay = Number.isFinite(pv.firstContactY) ? pv.firstContactY : fc.y;
    const speed = Number.isFinite(pv.firstContactSpeed) ? pv.firstContactSpeed : 6;
    const k = Math.max(0, Math.min(1, speed / 18));
    const half = (C.FAN_HALF_SLOW - (C.FAN_HALF_SLOW - C.FAN_HALF_FAST) * k) * Math.PI / 180;
    const ang = Math.atan2(dir.y, dir.x);
    const r = 150;
    const key = Math.round(ax) + ',' + Math.round(ay) + ',' + Math.round(ang * 1000) + ',' + Math.round(half * 1000);
    if (key !== fanSlot.key) {
      fanSlot.key = key;
      const N = 20;
      const pos = new Float32Array(N * 3 * 3);
      let p = 0;
      for (let i = 0; i < N; i++) {
        const a0 = ang - half + 2 * half * i / N;
        const a1 = ang - half + 2 * half * (i + 1) / N;
        pos[p++] = X(ax); pos[p++] = 0.52; pos[p++] = Z(ay);
        pos[p++] = X(ax + Math.cos(a0) * r); pos[p++] = 0.52; pos[p++] = Z(ay + Math.sin(a0) * r);
        pos[p++] = X(ax + Math.cos(a1) * r); pos[p++] = 0.52; pos[p++] = Z(ay + Math.sin(a1) * r);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      fanSlot.mesh.geometry.dispose();
      fanSlot.mesh.geometry = geo;
    }
    fanSlot.mesh.visible = true;
  }

  // 辅助线末端的进洞白点（第十轮）。和 2D 的 drawPotDot 完全同源：
  // 看 sim 结果里的 finalBalls[i].potted，不另做几何判断。
  // 池化：每个被画的球占一个槽，条带宽度略放大一点当点半径。
  const potDots = [];
  let potDotGeo = null, potDotMat = null;
  function placePotDot(slot, pv, i, width) {
    if (!potDots[slot]) {
      if (!potDotGeo) {
        potDotGeo = new THREE.CircleGeometry(1, 14);
        potDotMat = new THREE.MeshBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0.95,
          side: THREE.DoubleSide, depthWrite: false,
        });
      }
      const d = new THREE.Mesh(potDotGeo, potDotMat);
      d.rotation.x = -Math.PI / 2;
      d.renderOrder = 6;
      d.visible = false;
      scene.add(d);
      potDots[slot] = d;
    }
    const dot = potDots[slot];
    const fb = pv.finalBalls && pv.finalBalls[i];
    const pts = pv.paths && pv.paths[i];
    if (!fb || !fb.potted || !pts || pts.length < 2) {
      dot.visible = false;
      return false;
    }
    const p = pts[pts.length - 1];
    dot.position.set(X(p.x), 0.62, Z(p.y));
    dot.scale.setScalar(width * 0.75 + 1);
    dot.visible = true;
    return true;
  }

  // ================================================================
  //  透视机下的屏幕坐标 → 台面坐标（第十轮：3D Orbit 里也能瞄准）
  //
  //  正交俯视时屏幕 == 台面，直接用 cpos()；透视机不行，必须从相机打一条射线
  //  与台呢平面 y=0 求交。返回值是**台面坐标**（x: 0..W，y: 0..H），
  //  和 cpos() 同一个坐标系，main.js 拿到就能直接喂 aimAt()。
  //  交点落在台面外也照常返回（瞄准时自然指到库外/墙上），由调用方决定怎么用。
  // ================================================================
  const pickRay = new THREE.Raycaster();
  const pickPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const pickNdc = new THREE.Vector2();
  const pickHit = new THREE.Vector3();

  function registerInteractable(obj, kind) {
    if (!obj) return obj;
    obj.userData.interact = kind;
    interactables.push(obj);
    return obj;
  }

  // 3D 模式下点击酒杯/吊灯/花瓶：射线找最近物件，返回类型给 main.js。
  function pokeObject(clientX, clientY) {
    if (!renderer) return null;
    if (!fpOn && (!camPersp || !perspCam)) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pickNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pickNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    const cam = fpOn ? camFP
      : ((shotCam.w > 0.001 && camBlend) ? camBlend : camPersp);
    if (!cam) return null;
    pickRay.setFromCamera(pickNdc, cam);
    const hits = pickRay.intersectObjects(interactables, true);
    if (!hits || !hits.length) return null;
    let obj = hits[0].object;
    while (obj && !obj.userData.interact) obj = obj.parent;
    if (!obj) return null;
    if (obj.userData.interact === 'board' || obj.userData.interact === 'piano' ||
        obj.userData.interact === 'window' || obj.userData.interact === 'rack') {
      return obj.userData.interact;      // 不晃：这些是菜单入口
    }
    // 同一个物件连点：重置计时，不叠加。
    for (let i = pokeAnims.length - 1; i >= 0; i--) {
      if (pokeAnims[i].obj === obj) pokeAnims.splice(i, 1);
    }
    pokeAnims.push({
      obj: obj, t: 0, last: perfNow(),
      baseX: obj.rotation.x, baseZ: obj.rotation.z,
      amp: obj.userData.interact === 'lamp' ? 0.035 : 0.10,
    });
    return obj.userData.interact;
  }

  function pickTable(clientX, clientY) {
    if (!renderer || !camPersp) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pickNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pickNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    // 第一视角混合期间实际渲染的是 camBlend；射线必须跟同一台相机，
    // 否则混合的约 1 秒内鼠标瞄准会偏。
    const cam = (fpOn && camFP) ? camFP
      : ((perspCam && shotCam.w > 0.001 && camBlend) ? camBlend : camPersp);
    pickRay.setFromCamera(pickNdc, cam);
    const hit = pickRay.ray.intersectPlane(pickPlane, pickHit);
    if (!hit) return null;                     // 射线与台面平行（理论上不会）
    return { x: hit.x + W / 2, y: hit.z + H / 2 };
  }

  // ================================================================
  //  画质
  //  低档只压阴影/像素比/浮尘，不压球和桌面的几何精度。
  // ================================================================
  function autoQuality() {
    // 手机一律低档：iOS 没有 deviceMemory（默认 4）、安卓旗舰核心数又常报 8，
    // 只看 cores/mem 会把手机误判成中高档，阴影贴图和 DPR 直接压垮帧率。
    if (typeof document !== 'undefined' &&
        document.documentElement.classList.contains('mobile')) return 'low';
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
    if (cores <= 4 || mem <= 4) return 'low';
    if (cores <= 8 || mem <= 8) return 'medium';
    return 'high';
  }

  function qualityPreset(name) {
    const eff = name === 'auto' ? autoQuality() : name;
    if (eff === 'low') return { pixel: 1.0, sunShadow: 512, lampShadow: 512, dust: false };
    if (eff === 'medium') return { pixel: 1.5, sunShadow: 1024, lampShadow: 768, dust: true };
    return { pixel: 2.0, sunShadow: 2048, lampShadow: 1024, dust: true };
  }

  function resizeShadow(light, size) {
    if (!light || !light.shadow) return;
    if (light.shadow.mapSize.x === size && light.shadow.mapSize.y === size) return;
    light.shadow.mapSize.width = size;
    light.shadow.mapSize.height = size;
    if (light.shadow.map) {
      try { light.shadow.map.dispose(); } catch (e) { /* ignore */ }
      light.shadow.map = null;
    }
  }

  function applyQuality(name) {
    qualityName = name || 'auto';
    const p = qualityPreset(qualityName);
    qualityDust = p.dust;
    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixel));
      renderer.shadowMap.enabled = true;
      if (renderer.shadowMap.needsUpdate !== undefined) renderer.shadowMap.needsUpdate = true;
    }
    if (ambRefs.sun) resizeShadow(ambRefs.sun, p.sunShadow);
    for (let i = 0; i < lampLights.length; i++) {
      resizeShadow(lampLights[i], p.lampShadow);
    }
    if (dust) dust.visible = qualityDust && lampVisOn;
    configureAtmosphere();
  }

  function setQuality(name) {
    applyQuality(name);
  }

  function quality() { return qualityName; }

  // 程序化环境贴图：不做 HDR 文件，画一张等距柱状图再 PMREM 预过滤。
  // 两侧有窗光和吊灯的亮块，球面/玻璃/漆面就会反射出房间的亮部，
  // 而不是只有一片死黑。
  function buildEnvironment() {
    if (!renderer || !THREE.PMREMGenerator) return;
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#0c1119');
    sky.addColorStop(0.45, '#1a2430');
    sky.addColorStop(0.62, '#241d18');
    sky.addColorStop(1, '#100c09');
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 512);

    // 窗（-X 方向）：等距柱状图上大致在 u=0.5
    const win = g.createRadialGradient(512, 250, 10, 512, 250, 260);
    win.addColorStop(0, 'rgba(230,240,255,1)');
    win.addColorStop(0.18, 'rgba(200,220,245,0.65)');
    win.addColorStop(0.55, 'rgba(120,150,190,0.22)');
    win.addColorStop(1, 'rgba(40,60,90,0)');
    g.fillStyle = win;
    g.fillRect(330, 60, 364, 330);

    // 三盏吊灯的暖色高光
    for (const u of [0.18, 0.5, 0.82]) {
      const x = u * 1024;
      const lamp = g.createRadialGradient(x, 110, 2, x, 110, 90);
      lamp.addColorStop(0, 'rgba(255,235,190,1)');
      lamp.addColorStop(0.35, 'rgba(255,190,110,0.45)');
      lamp.addColorStop(1, 'rgba(255,150,60,0)');
      g.fillStyle = lamp; g.fillRect(x - 90, 20, 180, 180);
    }
    // 地面反光
    const fl = g.createLinearGradient(0, 400, 0, 512);
    fl.addColorStop(0, 'rgba(70,45,28,0)');
    fl.addColorStop(1, 'rgba(70,45,28,0.35)');
    g.fillStyle = fl; g.fillRect(0, 400, 1024, 112);
    // 环境光只当"反射"用：整体压暗，避免 IBL 把房间漫反射抬成白天的亮度
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, 1024, 512);

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    try {
      const pm = new THREE.PMREMGenerator(renderer);
      pm.compileEquirectangularShader();
      scene.environment = pm.fromEquirectangular(tex).texture;
      pm.dispose();
    } catch (e) { /* 老显卡/老 three 没有 PMREM 就算了 */ }
    tex.dispose();
  }

  // ================================================================
  //  初始化
  // ================================================================
  function init(canvas) {
    if (ready) return;                 // 同一个 canvas 不能建两次 WebGL 上下文
    renderer = new THREE.WebGLRenderer({
      canvas: canvas, antialias: true, alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    if ('outputEncoding' in renderer) renderer.outputEncoding = THREE.sRGBEncoding;
    // HDR 管线：ACES 影调映射 + 程序化环境贴图（球/酒杯/钢琴漆面有反射）。
    // 灯光/窗玻璃仍按原来的强度写，超过 1 的亮度由 tonemapping 压回屏幕范围。
    if ('toneMapping' in renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.92;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    // 远处墙/家具略略退进暗处，透视机下空间有纵深；俯视正交机距离约 1400，
    // 落在雾起点以内，台面完全不受影响。
    scene.fog = new THREE.Fog(0x0a0d11, 2600, 7600);
    buildEnvironment();

    camOrtho = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 1, 3000);
    camOrtho.position.set(0, 1400, 0);
    camOrtho.up.set(0, 0, -1);        // 让 +Z 在屏幕上朝下，和 canvas 坐标一致
    camOrtho.lookAt(0, 0, 0);

    // 观战用的透视相机。缓冲固定 1416×736（setSize(W,H,false)），
    // 画布靠 CSS 等比缩放，宽高比恒定 → 不需要 resize 监听。
    camPersp = new THREE.PerspectiveCamera(45, W / H, 10, 14000);
    camPersp.up.set(0, 1, 0);
    camFP = new THREE.PerspectiveCamera(52, W / H, 4, 14000);
    camFP.up.set(0, 1, 0);
    // 第一视角相机 + 混合相机：两者都是透视，混合只做位置/四元数/FOV 插值。
    camShot = new THREE.PerspectiveCamera(62, W / H, 8, 14000);
    camShot.up.set(0, 1, 0);
    camBlend = new THREE.PerspectiveCamera(45, W / H, 8, 14000);
    camBlend.up.set(0, 1, 0);
    lastFrame = perfNow();

    // ---- 灯光 ----
    // 房间进来以后总光量要重排：环境光压低（房间本身要暗，才有台球厅的暗调），
    // 补一盏半球光当"墙和地板的反光"，主光（**唯一投影光源**）保持不变的开销。
    //
    // ★ 台呢发白是"总光量"的问题，不只是色值：台面是水平朝上的，
    //   ambient + hemi + sun + fill + 三盏吊灯 SpotLight 会全部叠在同一块台呢上。
    //   原来合计约 1.2（相对白纸），深绿被抬成草绿。现在合计约 1.0。
    //   改深/改浅优先动上面的台呢色值；真想动光，这三行是主要旋钮。
    const amb = new THREE.AmbientLight(0xffffff, 0.20);
    scene.add(amb);
    const hemi = new THREE.HemisphereLight(0x2a3a55, 0x140d08, 0.20);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4e0, 0.48);
    sun.position.set(360, 900, -420);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    // 主光是斜的，投影到光源平面上会比台面大一圈，视锥要放宽，
    // 否则台面边缘的球影会被裁掉。
    // ★ far 必须够大：地板上 FLOOR_Y = -365，主光斜照下来投影一直延伸到地板 ——
    //   far 太小地板就收不到阴影，桌腿看着像**悬空**。这是整块改动的头号翻车点。
    //   主光的位置**由氛围预设决定**，所以 far 不写死，applyAmbience() 里按
    //   |sunPos| 现算（晚上太阳压到窗口低处，距离会明显变）。
    const sc = sun.shadow.camera;
    sc.left = -W / 2 - 480; sc.right = W / 2 + 480;
    sc.top = H / 2 + 480; sc.bottom = -H / 2 - 480;
    sc.near = 100; sc.far = 3600;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
    scene.add(sun);
    scene.add(sun.target);

    const fill = new THREE.DirectionalLight(0xbfd4ff, 0.10);
    fill.position.set(-500, 600, 500);
    scene.add(fill);

    // 窗外光：一盏**不投影**的方向光，从窗口外面斜射进来。
    // 它不负责阴影（阴影只有主光那一盏），只负责"这屋里有一扇亮着的窗"这层氛围。
    const glow = new THREE.DirectionalLight(0xdfe8ff, 0.22);
    glow.position.set(-4200, 900, -500);
    glow.target.position.set(0, 0, 0);
    scene.add(glow);
    scene.add(glow.target);

    // 房间补光：几乎水平地从 -Z 打向 +Z，主要照亮竖向墙面和吧台正面。
    // 台面法线朝上，N·L 很小，所以它不会把台呢一起提亮 —— 这是"只给房间
    // 加亮度、不破坏台面配色"的关键。不投影。
    const room = new THREE.DirectionalLight(0xffdfc0, 0.26);
    room.position.set(0, 360, -3600);
    room.target.position.set(0, 900, 1800);
    scene.add(room);
    scene.add(room.target);

    ambRefs.amb = amb;
    ambRefs.hemi = hemi;
    ambRefs.sun = sun;
    ambRefs.fill = fill;
    ambRefs.glow = glow;
    ambRefs.room = room;

    buildRoom();       // ← 房间先建（地板/桌腿要在地底下），台面再压上去

    // 把“房间”整体收进一个组：俯视正交时整组隐藏，只保留灯光/灯组。
    // 灯光不能跟着隐藏，否则台面会突然变暗；灯组保留是为了让 SpotLight 继续
    // 工作，灯罩本身在俯视时已由 vis 隐藏。
    roomRoot = new THREE.Group();
    scene.add(roomRoot);
    const keep = new Set();
    for (const k in ambRefs) {
      const o = ambRefs[k];
      if (o && o.isObject3D) keep.add(o);
      if (o && o.target && o.target.isObject3D) keep.add(o.target);
    }
    for (let i = 0; i < lampSway.length; i++) {
      if (lampSway[i] && lampSway[i].g) keep.add(lampSway[i].g);
    }
    const roomKids = scene.children.slice();
    for (let i = 0; i < roomKids.length; i++) {
      const o = roomKids[i];
      if (o === roomRoot || keep.has(o)) continue;
      roomRoot.add(o);
    }

    buildTable();
    buildCue();
    buildHelpers();

    ready = true;
    applyAmbience(ambName, true);
    applyQuality(qualityName);
  }

  // ================================================================
  //  观战轨道控制（手写：vendor 里的 three r149 不含 OrbitControls，
  //  项目要求离线零依赖，所以不引 addon）
  // ================================================================
  function clampOrb(o) {
    o.pol = Math.min(ORB_LIMIT.polMax, Math.max(ORB_LIMIT.polMin, o.pol));
    o.dist = Math.min(ORB_LIMIT.distMax, Math.max(ORB_LIMIT.distMin, o.dist));
    return o;
  }

  // 进入/退出观战。**进入时给的是俯视位（正交机）**，不是斜视：
  //   用户的原话是"进入对战默认是俯视图，而非侧视图"。
  //   斜视只在用户拖动/按 3D Orbit 后出现；闲置 60~90 秒才缓慢自转。
  function setSpectate(on) {
    on = !!on;
    if (on === spectating) return;
    spectating = on;
    manualOrbit = false;          // 两套镜头状态互斥
    resetView();
  }

  // 人类主动进入/退出轨道视角（3D Orbit 按钮 / O 键）。
  // 跟观战的区别：不自动巡游、不跟球，镜头完全听用户的；
  // 进入时从俯视位平滑飞到默认斜视位，退出时立刻回正交俯视。
  function setOrbit(on) {
    on = !!on;
    if (spectating) return;       // 观战有自己的镜头，按钮此时隐藏
    if (on === manualOrbit) return;
    manualOrbit = on;
    cineOn = false;
    idleSince = perfNow();
    rollCineDelay();
    if (on) {
      orbDamp = 0.20;             // 约 1~2 秒飞到位，之后恢复跟手
      const d = ORB_DEFAULTS;
      orb.cur = { az: d.az, pol: ORB_TOP.pol, dist: ORB_TOP.dist, tx: 0, ty: 0, tz: 0 };
      orb.tgt = { az: d.az, pol: d.pol, dist: d.dist, tx: d.tx, ty: d.ty, tz: d.tz };
      perspCam = true;
    } else {
      perspCam = false;
      resetView();
    }
  }

  function orbitActive() {
    return spectating ? perspCam : manualOrbit;
  }

  // 回到本局的起始机位：正交俯视 + 重置巡游计时。
  // 每开一局都会调（main.js 的 resetGame 里）—— 所以"进入对战 = 俯视图"是硬保证。
  function resetView() {
    for (let i = potAnims.length - 1; i >= 0; i--) finishPotAnim(potAnims[i], true);
    potAnims.length = 0;
    perspCam = false;
    cineOn = false;
    orbDamp = 0.0015;
    idleSince = perfNow();
    rollCineDelay();
    // 顺手把透视机也摆到俯视位：用户接下来一拖动，就是从俯视平滑接管的
    const d = ORB_DEFAULTS;
    orb.cur = { az: d.az, pol: ORB_TOP.pol, dist: ORB_TOP.dist, tx: 0, ty: 0, tz: 0 };
    orb.tgt = { az: d.az, pol: d.pol, dist: d.dist, tx: d.tx, ty: d.ty, tz: d.tz };
  }

  // 用户接管镜头：停掉自动巡游，切到透视机（从俯视位起飞）。
  // 返回 false = 现在不该有镜头操作（非观战），调用方直接 return。
  function userControl() {
    if (!spectating) {
      if (!manualOrbit) return false;
      idleSince = perfNow();
      cineOn = false;
      orbDamp = 0.0015;
      perspCam = true;
      return true;
    }
    idleSince = perfNow();
    cineOn = false;
    orbDamp = 0.0015;
    if (!perspCam) {
      perspCam = true;
      const d = ORB_DEFAULTS;
      orb.cur = { az: d.az, pol: ORB_TOP.pol, dist: ORB_TOP.dist, tx: 0, ty: 0, tz: 0 };
      orb.tgt = { az: d.az, pol: ORB_TOP.pol, dist: ORB_TOP.dist, tx: 0, ty: 0, tz: 0 };
    }
    return true;
  }

  // 只是"有人动了"（鼠标划过、滚了一下）—— 重置闲置计时，但**不改机位**。
  // 观战时鼠标划过就打断巡游会太敏感，所以只推迟它。
  function notifyActivity() {
    idleSince = perfNow();
    if (cineOn) { cineOn = false; orbDamp = 0.0015; }
  }

  // 进入 3D 轨道后闲置够久 → 从当前机位开始缓慢自转/偶尔跟球。
  // 不再从正交俯视自动“飞进”3D：没有用户拖动/按钮，镜头保持俯视。
  function startCine() {
    if (!spectating && !manualOrbit) return;
    if (!perspCam) return;
    cineOn = true;
    orbDamp = 0.0015;                    // 不重置机位，只接管缓慢旋转
    cineFollow = false;
    cineFollowT = 5 + Math.random() * 4;
    rollCineDelay();
  }

  function orbitDrag(dx, dy) {
    if (!userControl()) return;
    orb.tgt.az -= dx * 0.0045;
    orb.tgt.pol -= dy * 0.0035;
    clampOrb(orb.tgt);
  }

  // 平移：沿相机的右/上方向推目标点（在水平面内推，垂直方向锁住）
  function orbitPan(dx, dy) {
    if (!userControl()) return;
    const s = orb.cur.dist * 0.0013;
    const ca = Math.cos(orb.cur.az), sa = Math.sin(orb.cur.az);
    // 相机朝目标的水平方向 = (-ca, -sa)；它的右手方向 = (-sa, ca)
    orb.tgt.tx += (-sa) * dx * s;
    orb.tgt.tz += (ca) * dx * s;
    orb.tgt.ty = Math.min(280, Math.max(-320, orb.tgt.ty + dy * s));
  }

  function orbitZoom(f) {
    if (!userControl()) return;
    orb.tgt.dist *= f;
    clampOrb(orb.tgt);
  }

  // 复位 = **回到俯视位**（也就是每局的起始机位），不是回到斜视默认位。
  // 巡游看腻了按一下 C 就回到能看清全台的俯视，符合"进入对战默认是俯视图"。
  function orbitReset() {
    if (spectating) { resetView(); return; }
    if (!manualOrbit) return;
    // 主动轨道视角：C 回到默认斜视位，仍在 3D 里；要回俯视用按钮/Esc。
    orbDamp = 0.15;
    orb.tgt = {
      az: ORB_DEFAULTS.az, pol: ORB_DEFAULTS.pol, dist: ORB_DEFAULTS.dist,
      tx: ORB_DEFAULTS.tx, ty: ORB_DEFAULTS.ty, tz: ORB_DEFAULTS.tz,
    };
  }

  // 键盘：方向键转向/俯仰，= / - 缩放
  function orbitNudge(daz, dpol, ddist) {
    if (!userControl()) return;
    if (daz) orb.tgt.az += daz;
    if (dpol) orb.tgt.pol += dpol;
    if (ddist) orbitZoom(ddist);
    clampOrb(orb.tgt);
  }

  // 每帧把 cur 逼近 tgt。k = 1 - damp^dt 是**与帧率无关**的阻尼：
  // damp = 0.0015 → 一帧 k ≈ 0.10（跟手）；进入巡游时临时换成 0.30，约 3 秒飞到位，
  // 到位后再自动换回来 —— 否则巡游结束后手动拖拽会一直黏糊糊的。
  function updateOrb(dt) {
    const k = 1 - Math.pow(orbDamp, dt);
    const c = orb.cur, t = orb.tgt;
    c.az += (t.az - c.az) * k;
    c.pol += (t.pol - c.pol) * k;
    c.dist += (t.dist - c.dist) * k;
    c.tx += (t.tx - c.tx) * k;
    c.ty += (t.ty - c.ty) * k;
    c.tz += (t.tz - c.tz) * k;

    if (orbDamp > 0.002) {
      const err = Math.abs(t.pol - c.pol) + Math.abs(t.az - c.az) +
        Math.abs(t.dist - c.dist) / 900 + (Math.abs(t.tx - c.tx) + Math.abs(t.tz - c.tz)) / 400;
      if (err < 0.05) orbDamp = 0.0015;
    }

    const sp = Math.sin(c.pol), cp = Math.cos(c.pol);
    // 竖屏全屏时侧向视野很窄，轨道机位额外拉远，保证整张台面在屏幕上半部
    const orbitDist = c.dist * (portraitWide ? 1.55 : 1);
    camPersp.position.set(
      c.tx + orbitDist * sp * Math.cos(c.az),
      c.ty + orbitDist * cp,
      c.tz + orbitDist * sp * Math.sin(c.az)
    );
    clampCameraToRoom(camPersp);
    camPersp.lookAt(c.tx, c.ty, c.tz);
  }

  // 相机碰撞球：把机位关在房间内（墙、天花板、地板留出相机半径）。
  // 轨道机拉远时以前会跑到墙外，从背面看墙体消失像"穿墙"；现在会在
  // 墙前停住。第一人称同样套一层，避免贴墙时穿进去。
  const CAM_RADIUS = 110;
  const cafeColliders = [];             // 随机小圆桌的碰撞圆
  function pushOutBox(p, x0, x1, z0, z1, pad) {
    if (p.x <= x0 - pad || p.x >= x1 + pad || p.z <= z0 - pad || p.z >= z1 + pad) return;
    const dx0 = p.x - (x0 - pad), dx1 = (x1 + pad) - p.x;
    const dz0 = p.z - (z0 - pad), dz1 = (z1 + pad) - p.z;
    const m = Math.min(dx0, dx1, dz0, dz1);
    if (m === dx0) p.x = x0 - pad;
    else if (m === dx1) p.x = x1 + pad;
    else if (m === dz0) p.z = z0 - pad;
    else p.z = z1 + pad;
  }
  function clampCameraToRoom(cam) {
    if (!cam) return;
    const p = cam.position;
    if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.z)) return;
    p.x = Math.max(-WALL_HX + CAM_RADIUS, Math.min(WALL_HX - CAM_RADIUS, p.x));
    p.z = Math.max(-2600 + CAM_RADIUS, Math.min(2600 - CAM_RADIUS, p.z));
    // 天花板不封顶：轨道机/竖屏全屏本来就允许在屋顶上方俯拍
    // （天花板是单面朝下的平面，从上面看不到），封顶会把竖屏构图压坏。
    p.y = Math.max(FLOOR_Y + CAM_RADIUS * 0.7, Math.min(2600, p.y));
    // 家具碰撞：吧台、钢琴、随机小圆桌（只在相机高度低于家具顶面时推开）
    if (p.y < 470) {
      pushOutBox(p, -1290, 1290, 1430, 1870, CAM_RADIUS * 0.75);
      // 钢琴当成一个圆柱碰撞体（贴墙的盒子推不出去）
      const pdx = p.x + 2900, pdz = p.z + 2140;
      const pd = Math.hypot(pdx, pdz), pwant = 260 + CAM_RADIUS;
      if (pd > 0.001 && pd < pwant) {
        p.x = -2900 + pdx / pd * pwant;
        p.z = -2140 + pdz / pd * pwant;
      }
      for (let i = 0; i < cafeColliders.length; i++) {
        const c = cafeColliders[i];
        const dx = p.x - c.x, dz = p.z - c.z;
        const d = Math.hypot(dx, dz);
        const want = c.r + CAM_RADIUS;
        if (d > 0.001 && d < want) {
          p.x = c.x + dx / d * want;
          p.z = c.z + dz / d * want;
        }
      }
      p.x = Math.max(-WALL_HX + CAM_RADIUS, Math.min(WALL_HX - CAM_RADIUS, p.x));
      p.z = Math.max(-2600 + CAM_RADIUS, Math.min(2600 - CAM_RADIUS, p.z));
    }
  }

  // 镜头每帧的调度：
  //   没有 3D 轨道（正交俯视） → 什么都不做，绝不自动切 3D；
  //   用户已进入 3D 轨道         → 闲置 60~90 秒后缓慢自转 + 偶尔跟球；
  //   用户拖拽/滚轮              → 立即打断自动旋转，镜头跟手。
  function updateCamera(dt, balls) {
    // 透视机只由两种方式启用：用户按 3D Orbit，或用户拖动观战镜头。
    // 没有用户动作时，正交俯视保持不动，不会自动“切进 3D”。
    if (!spectating && !manualOrbit) {
      perspCam = false;
      return;
    }
    if (!spectating) perspCam = true;
    if (!perspCam) return;

    if (!cineOn && (perfNow() - idleSince) > cineDelayMs) startCine();

    if (cineOn) {
      orb.tgt.az += 0.05 * dt;                 // 缓慢自转 ≈ 2.9°/秒

      cineFollowT -= dt;
      if (cineFollowT <= 0) {
        cineFollow = !cineFollow;
        cineFollowT = cineFollow ? 4.5 : (7 + Math.random() * 8);
      }
      let bx = ORB_DEFAULTS.tx, bz = ORB_DEFAULTS.tz, by = ORB_DEFAULTS.ty;
      if (cineFollow && balls) {
        let t = null;
        for (let i = 0; i < balls.length; i++) {
          if (balls[i].label === 'white' && balls[i].isOnTable()) { t = balls[i]; break; }
        }
        if (!t) {
          for (let i = 0; i < balls.length; i++) {
            if (balls[i].isOnTable()) { t = balls[i]; break; }
          }
        }
        if (t) { bx = X(t.x); bz = Z(t.y); by = -25; }
      }
      // 视点自己再走一遍慢阻尼，避免"跟球"时镜头跟得太硬
      const g = Math.min(1, dt * 0.9);
      orb.tgt.tx += (bx - orb.tgt.tx) * g;
      orb.tgt.tz += (bz - orb.tgt.tz) * g;
      orb.tgt.ty += (by - orb.tgt.ty) * g;
    }
    updateOrb(dt);
  }

  // ================================================================
  //  击球者第一视角
  //
  //  只在透视机（3D Orbit / 观战巡游）下触发，避免正交俯视与透视之间
  //  无法平滑插值投影矩阵。触发后：
  //    · 镜头贴到白球后方、约 150~210px 高，沿出杆方向看出去；
  //    · 出杆后跟着白球（白球落袋就跟着最快的球）移动；
  //    · 球停稳后延迟 0.45 秒退出，退回原来的轨道机位。
  //  进入/退出都用 smoothstep 混合位置、四元数和 FOV，不硬切。
  // ================================================================
  const shotTmpA = new THREE.Vector3();
  const shotTmpB = new THREE.Vector3();
  const SHOT_CAM_COOLDOWN = 18000;

  function updateShotCamera(dt, view) {
    const tnow = perfNow();
    const moving = view.state === 'moving';

    if (!perspCam) {
      shotCam.active = false;
      shotCam.stopping = false;
      shotCam.target = 0;
      shotCam.w = 0;
      lastViewState = view.state;
      return;
    }

    // 只在"刚出杆"这一帧掷骰子，且两次第一视角之间至少隔 18 秒
    if (moving && lastViewState !== 'moving' && !shotCam.active &&
        tnow - shotCam.lastAt > SHOT_CAM_COOLDOWN) {
      const chance = spectating ? 0.22 : 0.07;
      if (Math.random() < chance) {
        shotCam.active = true;
        shotCam.stopping = false;
        shotCam.target = 1;
        shotCam.w = 0;
        shotCam.followIdx = -1;
        shotCam.switched = false;
        shotCam.startedAt = tnow;
        shotCam.lastAt = tnow;
        const a = view.aimAngle || 0;
        shotCam.dirX = Math.cos(a);
        shotCam.dirZ = Math.sin(a);
        const cb = view.cueBall;
        if (cb) {
          const bx = X(cb.x), bz = Z(cb.y);
          shotCam.pos.set(bx - shotCam.dirX * 150, BALL_R + 170, bz - shotCam.dirZ * 150);
          shotCam.look.set(bx + shotCam.dirX * 520, 14, bz + shotCam.dirZ * 520);
        }
      }
    }

    if (shotCam.active) {
      if (!moving && !shotCam.stopping) {
        shotCam.stopping = true;
        shotCam.stopAt = tnow + 450;
      }
      if (shotCam.stopping && tnow >= shotCam.stopAt) shotCam.target = 0;
      if (tnow - shotCam.startedAt > 7500) shotCam.target = 0;

      // 跟拍逻辑：白球一直走到第一次碰到目标球；
      // 碰到之后立刻把跟拍目标换成那颗目标球，而不是继续盯白球。
      if (!shotCam.switched && view.firstContact) {
        const idx = view.balls.indexOf(view.firstContact);
        if (idx >= 0) {
          shotCam.followIdx = idx;
          shotCam.switched = true;
        }
      }
      let b = null;
      if (shotCam.followIdx >= 0) b = view.balls[shotCam.followIdx];
      if (!b || !b.isOnTable()) {
        // 目标球落袋/还没接触：退回白球；白球也没了就跟最快的球
        b = (view.cueBall && view.cueBall.isOnTable()) ? view.cueBall : null;
        if (!b) {
          let best = -1, bestSp = 0;
          for (let i = 0; i < view.balls.length; i++) {
            const o = view.balls[i];
            if (!o.isOnTable()) continue;
            const sp = Math.hypot(o.vx || 0, o.vy || 0);
            if (sp > bestSp) { bestSp = sp; best = i; }
          }
          if (best >= 0) b = view.balls[best];
        }
      }
      if (b) {
        const sp = Math.hypot(b.vx || 0, b.vy || 0);
        let wantX = shotCam.dirX, wantZ = shotCam.dirZ;
        if (sp > 0.8) { wantX = b.vx / sp; wantZ = b.vy / sp; }
        // 方向平滑，球撞库反折时镜头不会瞬间甩头
        const kd = 1 - Math.exp(-dt * 4.2);
        shotCam.dirX += (wantX - shotCam.dirX) * kd;
        shotCam.dirZ += (wantZ - shotCam.dirZ) * kd;
        const dl = Math.hypot(shotCam.dirX, shotCam.dirZ) || 1;
        shotCam.dirX /= dl; shotCam.dirZ /= dl;

        const bx = X(b.x), bz = Z(b.y);
        const back = 145 + Math.min(55, sp * 1.4);
        shotTmpA.set(
          bx - shotCam.dirX * back,
          BALL_R + 155 + Math.min(55, sp * 1.1),
          bz - shotCam.dirZ * back
        );
        shotCam.pos.lerp(shotTmpA, 1 - Math.exp(-dt * 5.5));
        shotTmpB.set(bx + shotCam.dirX * 520, 14, bz + shotCam.dirZ * 520);
        shotCam.look.lerp(shotTmpB, 1 - Math.exp(-dt * 7.5));
      }
    }

    const kw = 1 - Math.exp(-dt * 3.4);
    shotCam.w += (shotCam.target - shotCam.w) * kw;
    if (shotCam.target === 0 && shotCam.w < 0.012) {
      shotCam.w = 0;
      shotCam.active = false;
      shotCam.stopping = false;
      shotCam.followIdx = -1;
      shotCam.switched = false;
    }
    lastViewState = view.state;
  }

  // 手机竖屏：控制区占了下半屏，把投影中心整体上移（等价于镜头下移），
  // 并把 FOV 放宽一点，避免 3D Orbit / 第一人称的球台被按钮挡住。
  function tunePortraitCamera(cam) {
    if (!cam) return cam;
    if (mobileWide && cam.aspect < 0.95) {
      const fov = (cam === camFP) ? 64 : 78;
      if (cam.fov !== fov) { cam.fov = fov; }
      cam.updateProjectionMatrix();
      // projectionMatrix[9] 是 NDC 的常量纵向偏移；正数把画面往上推。
      cam.projectionMatrix.elements[9] -= (cam === camFP ? 0.65 : 0.38);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    } else if (cam === camPersp && cam.fov !== 45) {
      cam.fov = 45;
      cam.updateProjectionMatrix();
    }
    return cam;
  }

  // 返回本帧真正要渲染的相机：需要时把 base 透视机与第一视角机混合。
  function shotRenderCamera() {
    if (fpOn && camFP) return tunePortraitCamera(camFP);
    if (!perspCam) return tunePortraitCamera(camOrtho);
    if (!camShot || !camBlend || shotCam.w <= 0.001) return tunePortraitCamera(camPersp);

    camShot.position.copy(shotCam.pos);
    camShot.lookAt(shotCam.look);

    const w = Math.min(1, Math.max(0, shotCam.w));
    const k = w * w * (3 - 2 * w);
    camBlend.position.lerpVectors(camPersp.position, camShot.position, k);
    camBlend.quaternion.copy(camPersp.quaternion).slerp(camShot.quaternion, k);
    camBlend.fov = camPersp.fov + (camShot.fov - camPersp.fov) * k;
    camBlend.updateProjectionMatrix();
    return tunePortraitCamera(camBlend);
  }

  // ================================================================
  //  环境动效：吊灯微摆、暖光呼吸、霓虹脉动、空气浮尘
  //  全部用低频小幅值，静止画面里几乎察觉不到；动起来之后房间才"有人"。
  // ================================================================
  function updateAmbient(now) {
    const t = now * 0.001;

    // Auto 氛围：每分钟跟现实时间对一次；白天/傍晚/夜晚自动切换
    if (ambName === 'auto' && now - lastAutoCheck > 60000) {
      lastAutoCheck = now;
      const eff = autoPreset();
      if (eff !== autoApplied) applyAmbience('auto', false);
    }

    // 挂钟跟现实时间走：秒针每秒跳一次，分针/时针跟着动
    if (clockFace) {
      const date = new Date();
      if (date.getSeconds() !== clockFace.sec) {
        clockFace.sec = date.getSeconds();
        drawClockFace(clockFace.ctx, date);
        clockFace.tex.needsUpdate = true;
      }
    }

    for (let i = 0; i < lampSway.length; i++) {
      const s = lampSway[i];
      // 基础轻摆 + 偶尔一阵稍大的风。阵风用慢正弦的四次方，峰值稀疏，
      // 最大约 1.1°，不会晃到影响瞄准。
      const gust = Math.pow(Math.max(0, Math.sin(t * 0.18 + s.phase * 0.6)), 4);
      s.g.rotation.z = Math.sin(t * 0.46 + s.phase) * (0.009 + gust * 0.011);
      s.g.rotation.x = Math.cos(t * 0.37 + s.phase * 1.7) * (0.006 + gust * 0.008);
    }

    for (let i = 0; i < lampLights.length; i++) {
      const base = lampBase[i] || 0;
      lampLights[i].intensity = base * (1 + Math.sin(t * 7.3 + i * 2.1) * 0.018
                                        + Math.sin(t * 17.1 + i) * 0.008);
    }

    for (let i = 0; i < flickerLights.length; i++) {
      const f = flickerLights[i];
      f.light.intensity = f.base * (1 + Math.sin(t * 8.7 + f.phase) * f.amp
                                    + Math.sin(t * 23.3 + f.phase * 1.9) * f.amp * 0.5);
    }

    if (starField) {
      starField.material.opacity = 0.58 + Math.sin(t * 1.35) * 0.12 + Math.sin(t * 3.7) * 0.04;
    }

    if (neonSign) {
      const k = 0.90 + Math.sin(t * 2.1) * 0.05 + Math.sin(t * 7.7) * 0.025;
      neonSign.material.opacity = Math.min(1, k);
      if (neonLight) neonLight.intensity = neonBase * (0.85 + Math.sin(t * 2.1 + 0.7) * 0.15);
    }

    // 盆栽：叶尖极小幅摆动（参考 InstancedMesh 草地的"只动上半段"做法，
    // 这里叶片少，直接绕根部旋转即可）
    for (let i = 0; i < plantBlades.length; i++) {
      const b = plantBlades[i];
      b.m.rotation.z = b.lean + Math.sin(t * 1.15 + b.phase) * b.amp;
      b.m.rotation.x = Math.cos(t * 0.83 + b.phase * 1.4) * b.amp * 0.65;
    }

    // 点击物件后的短促晃动：酒杯/吊灯/花瓶。指数衰减，1.4 秒内消失。
    for (let i = pokeAnims.length - 1; i >= 0; i--) {
      const p = pokeAnims[i];
      p.t += (now - p.last) / 1000;
      p.last = now;
      const k = Math.exp(-p.t * 3.4);
      if (p.t > 1.4 || k < 0.004) {
        p.obj.rotation.x = p.baseX;
        p.obj.rotation.z = p.baseZ;
        pokeAnims.splice(i, 1);
        continue;
      }
      p.obj.rotation.z = p.baseZ + Math.sin(p.t * 34) * p.amp * k;
      p.obj.rotation.x = p.baseX + Math.cos(p.t * 27 + 0.4) * p.amp * 0.55 * k;
    }

    // 蜡烛火苗：纵向呼吸 + 轻微左右摇
    for (let i = 0; i < candleFlames.length; i++) {
      const f = candleFlames[i];
      const k = 1 + Math.sin(t * 12.7 + f.phase) * 0.07 + Math.sin(t * 31.1 + f.phase) * 0.03;
      f.m.scale.set(1 / k, k, 1 / k);
      f.m.position.y = f.baseY + Math.sin(t * 9.3 + f.phase) * 0.7;
      f.m.position.x = f.baseX + Math.sin(t * 5.1 + f.phase) * 0.5;
    }

    // 青烟：每缕烟按自己的相位循环上升、放大、淡出
    for (let i = 0; i < smokePuffs.length; i++) {
      const p = smokePuffs[i];
      const age = (t + p.phase) % p.dur;
      const k = age / p.dur;
      const s = p.s;
      s.position.y = p.baseY + age * 22;
      s.position.x = p.baseX + Math.sin(age * 1.6 + p.phase * 3) * p.drift * k;
      s.position.z = p.baseZ + Math.cos(age * 1.2 + p.phase * 2) * p.drift * 0.5 * k;
      s.material.opacity = Math.sin(Math.PI * k) * 0.30 * (1 - k * 0.25);
      const sc = 4 + k * 15;
      s.scale.set(sc, sc, 1);
    }

    // 苍蝇：偶尔出现，绕房间飞一段再消失
    if (flyGroup) {
      const ud = flyGroup.userData;
      if (!flyGroup.visible && t > ud.hideUntil) {
        flyGroup.position.set(
          (Math.random() * 2 - 1) * 2300,
          300 + Math.random() * 560,
          (Math.random() * 2 - 1) * 1800
        );
        flyGroup.visible = true;
        ud.showUntil = t + 7 + Math.random() * 11;
        ud.next = 0;
      } else if (flyGroup.visible && t > ud.showUntil) {
        flyGroup.visible = false;
        ud.hideUntil = t + 26 + Math.random() * 38;
      }
      if (flyGroup.visible) {
        if (t > ud.next) {
          ud.target.set(
            (Math.random() * 2 - 1) * 2500,
            260 + Math.random() * 700,
            (Math.random() * 2 - 1) * 2000
          );
          ud.next = t + 0.8 + Math.random() * 1.8;
        }
        const dx = ud.target.x - flyGroup.position.x;
        const dy = ud.target.y - flyGroup.position.y;
        const dz = ud.target.z - flyGroup.position.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        const step = ud.speed / 60;
        flyGroup.position.x += dx / d * step;
        flyGroup.position.y += dy / d * step;
        flyGroup.position.z += dz / d * step;
        flyGroup.rotation.y = Math.atan2(dz, dx) + Math.PI / 2;
        // 翅膀高频扇动
        for (let i = 0; i < flyWings.length; i++) {
          const w = flyWings[i];
          w.m.rotation.z = w.side * (0.15 + Math.abs(Math.sin(t * 55 + i)) * 0.85);
        }
      }
    }

    if (dust && dustData) {
      const arr = dust.geometry.attributes.position.array;
      const n = arr.length / 3;
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        const by = dustData[o + 2];
        const speed = dustData[o + 3];
        const phase = dustData[o + 4];
        const drift = dustData[o + 5];
        let y = arr[i * 3 + 1] + speed * 0.016;
        if (y > CEIL_Y - 60) y = FLOOR_Y + 80;
        arr[i * 3] = dustData[o] + Math.sin(t * 0.23 + phase) * drift;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = dustData[o + 1] + Math.cos(t * 0.19 + phase) * drift;
      }
      dust.geometry.attributes.position.needsUpdate = true;
      dust.material.opacity = 0.20 + Math.sin(t * 0.8) * 0.06;
    }
  }

  // ================================================================
  //  主渲染
  //  view = { balls, cueBall, aimAngle, power, state, preview, trail, onLabel }
  // ================================================================
  function updateTutorialRing(view) {
    const z = view.tutorialZone;
    if (!z) {
      if (tutorialRing) tutorialRing.visible = false;
      return;
    }
    if (!tutorialRing) {
      const geo = new THREE.RingGeometry(0.94, 1, 64);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd93d, transparent: true, opacity: 0.75,
        side: THREE.DoubleSide, depthWrite: false,
      });
      tutorialRing = new THREE.Mesh(geo, mat);
      tutorialRing.renderOrder = 4;
      scene.add(tutorialRing);
    }
    tutorialRing.visible = true;
    tutorialRing.position.set(X(z.x), 0.55, Z(z.y));
    tutorialRing.scale.set(z.r, 1, z.r);
    tutorialRing.material.opacity = 0.55 + Math.sin(Date.now() * 0.004) * 0.15;
  }

  function ensurePlanRoot() {
    if (planRoot) return planRoot;
    planRoot = new THREE.Group();
    planRoot.renderOrder = 5;
    const makeRing = (color) => {
      const geo = new THREE.RingGeometry(0.90, 1, 64);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.8,
        side: THREE.DoubleSide, depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.y = 0.55;
      planRoot.add(m);
      return m;
    };
    planTargetRing = makeRing(0xffd93d);
    planObjRing = makeRing(0xff6b7d);
    planCueRing = makeRing(0x6ed2ff);
    const makeLine = (color) => {
      const geo = new THREE.BufferGeometry();
      const mat = new THREE.LineBasicMaterial({
        color: color, transparent: true, opacity: 0.85, depthWrite: false,
      });
      const l = new THREE.Line(geo, mat);
      l.renderOrder = 6;
      planRoot.add(l);
      return l;
    };
    planCueLine = makeLine(0x6ed2ff);
    planTargetLine = makeLine(0xffd93d);
    scene.add(planRoot);
    return planRoot;
  }

  function setPlanLine(line, path) {
    if (!line) return;
    if (!path || path.length < 2) { line.visible = false; return; }
    const pts = [];
    for (const p of path) pts.push(new THREE.Vector3(X(p.x), 0.75, Z(p.y)));
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    line.visible = true;
  }

  function updatePlan(view) {
    const p = view.plan;
    if (!p) {
      if (planRoot) planRoot.visible = false;
      planSolutionRef = null;
      return;
    }
    ensurePlanRoot();
    planRoot.visible = true;
    const balls = view.balls;
    const tgt = p.targetIndex >= 0 ? balls[p.targetIndex] : null;
    if (tgt && tgt.isOnTable()) {
      planTargetRing.visible = true;
      planTargetRing.position.set(X(tgt.x), 0.55, Z(tgt.y));
      planTargetRing.scale.set(C.BALL_R + 6, 1, C.BALL_R + 6);
      const pulse = 0.55 + Math.sin(Date.now() * 0.005) * 0.18;
      planTargetRing.material.opacity = pulse;
    } else {
      planTargetRing.visible = false;
    }
    if (p.objPoint) {
      planObjRing.visible = true;
      planObjRing.position.set(X(p.objPoint.x), 0.55, Z(p.objPoint.y));
      planObjRing.scale.set(18, 1, 18);
    } else planObjRing.visible = false;
    if (p.cuePoint) {
      planCueRing.visible = true;
      planCueRing.position.set(X(p.cuePoint.x), 0.55, Z(p.cuePoint.y));
      planCueRing.scale.set(18, 1, 18);
    } else planCueRing.visible = false;

    const sol = p.solution;
    if (sol !== planSolutionRef) {
      planSolutionRef = sol;
      setPlanLine(planCueLine, sol && sol.ok ? sol.cuePath : null);
      setPlanLine(planTargetLine, sol && sol.ok ? sol.targetPath : null);
    }
  }

  function updateChalks(view) {
    const list = view.chalks || [];
    if (!chalkBaseMat) {
      chalkBaseMat = new THREE.MeshStandardMaterial({
        color: 0x141414, roughness: 0.96, metalness: 0.0,
      });
    }
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!chalkMeshes[i]) {
        const group = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 10), chalkBaseMat);
        base.position.y = 2;
        base.castShadow = true;
        base.receiveShadow = true;
        group.add(base);
        const top = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 10), chalkBaseMat);
        top.position.y = 5.5;
        top.castShadow = true;
        top.receiveShadow = true;
        group.add(top);
        scene.add(group);
        chalkMeshes[i] = { group: group, top: top };
      }
      const entry = chalkMeshes[i];
      const key = String(c.hex || c.css || '#2f6cff');
      if (!chalkMatCache[key]) {
        chalkMatCache[key] = new THREE.MeshStandardMaterial({
          color: c.hex || 0x2f6cff, roughness: 0.92, metalness: 0.02,
        });
      }
      if (entry.top.material !== chalkMatCache[key]) entry.top.material = chalkMatCache[key];
      entry.group.visible = true;
      entry.group.position.set(X(c.x), CUSHION_H + 3, Z(c.y));
      entry.group.rotation.y = c.rot || 0;
    }
    for (let i = list.length; i < chalkMeshes.length; i++) {
      if (chalkMeshes[i]) chalkMeshes[i].group.visible = false;
    }
  }

  function render(view) {
    applyMobileWide();
    if (!ready) return;
    const dt = frameDt();
    const balls = view.balls;
    updatePotAnims(dt, balls);
    const potEvents = view.potEvents || [];
    for (let i = 0; i < potEvents.length; i++) {
      const pe = potEvents[i];
      const idx = balls.indexOf(pe.ball);
      if (idx >= 0) startPotAnim(idx, pe.ball, pe.x, pe.y, pe.speed);
    }
    const animating = new Set();
    for (let i = 0; i < potAnims.length; i++) animating.add(potAnims[i].ball);

    // ---- 球 ----
    for (let i = 0; i < balls.length; i++) {
      const m = ensureBall(i);
      const b = balls[i];
      if (animating.has(b)) continue;      // 正在落袋，别被普通同步覆盖
      // 球数变少（抢黑/复位）时多出来的 mesh 要藏掉
      const col = C.COL[b.label] || '#cccccc';
      const mat = (C.isPoolLabel && C.isPoolLabel(b.label))
        ? poolBallMat(b.label)
        : meshMat(col, b.label === 'white' ? 0.12 : 0.14, 0.05);
      if (m.material !== mat) m.material = mat;
      if (!b.isOnTable()) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(X(b.x), BALL_R + 0.05, Z(b.y));

      // ---- 真实滚动 ----
      // 物理层的 wx / wy / wz 是绕台面 x / y / 竖直 z 的角速度。
      // 映射到 three 世界：x → X，台面 y → Z，竖直 → Y。
      // 纯滚动关系 vx=R·wy、vy=−R·wx，所以符号取反。
      // 若角速度缺失（旧存档/静止），用线速度反推一个滚动轴，保证视觉上不是"滑行"。
      let ax = -b.wx, ay = -b.wz, az = -b.wy;
      let av = Math.hypot(ax, ay, az);
      if (av < 1e-5) {
        const sp = Math.hypot(b.vx || 0, b.vy || 0);
        if (sp > 0.01) {
          // 世界轴 = (vz, 0, -vx)，台面 vy → 世界 vz
          ax = b.vy / sp; ay = 0; az = -b.vx / sp;
          av = sp / BALL_R;          // v = ωR
        }
      }
      if (av > 1e-5) {
        ballSpinAxis.set(ax, ay, az).normalize();
        // 物理角速度单位是 rad / 60Hz 帧；换成真实秒
        ballSpinQ.setFromAxisAngle(ballSpinAxis, av * dt * 60);
        m.quaternion.premultiply(ballSpinQ);
      }
    }
    for (let i = balls.length; i < ballMesh.length; i++) {
      if (ballMesh[i]) ballMesh[i].visible = false;
    }

    // 落袋后的小球沿台下铜轨滚向球箱（纯视觉）
    updateReturnBalls(dt, balls);
    if (dZone) dZone.visible = view.state === 'placing';
    updateTutorialRing(view);
    updatePlan(view);
    updateChalks(view);

    // ---- 目标球光环 ----
    let ri = 0;
    if (view.onLabel && view.state !== 'over') {
      for (let i = 0; i < balls.length; i++) {
        if (balls[i].label !== view.onLabel || !balls[i].isOnTable()) continue;
        const ring = ensureRing(ri++);
        ring.visible = true;
        const pulse = 0.32 + Math.sin(Date.now() * 0.005) * 0.16;
        ring.material.opacity = pulse;
        ring.position.set(X(balls[i].x), 0.5, Z(balls[i].y));
      }
    }
    for (let i = ri; i < ringPool.length; i++) ringPool[i].visible = false;

    // ---- 白球脉冲 ----
    const cb = view.cueBall;
    const live = cb && cb.isOnTable() &&
      (view.state === 'aim' || view.state === 'powering' || view.state === 'placing' || view.state === 'dragging');
    if (live) {
      cuePulse.visible = true;
      cuePulse.position.set(X(cb.x), 0.4, Z(cb.y));
      cuePulse.material.opacity = 0.12 + Math.sin(Date.now() * 0.004) * 0.08;
    } else {
      cuePulse.visible = false;
    }

    // ---- 击点标记（球杆接触点，贴在朝向球杆的球面上）----
    // 与 2D drawSpinMark 同一套球面投影：
    //   -d 方向是球杆一侧，sx 沿 ẑ×d 横移，sy 沿 +Y 抬高。
    const sxk = view.spinX || 0, syk = view.spinY || 0;
    if (live && (Math.abs(sxk) > 0.02 || Math.abs(syk) > 0.02)) {
      spinDot.visible = true;
      const a = view.aimAngle || 0;
      const dx = Math.cos(a), dy = Math.sin(a);
      const sideX = -dy, sideY = dx;
      // 和 physics.strike / 2D drawSpinMark 同源：俯仰把击点抬高
      const tip = C.effectiveTip
        ? C.effectiveTip(sxk, syk, (view.pitchDeg || 0) * Math.PI / 180)
        : { sx: sxk, sy: syk };
      const sx = tip.sx / C.SPIN_MAX;
      const sy = tip.sy / C.SPIN_MAX;
      const hs = Math.sqrt(Math.max(0, 1 - sx * sx - sy * sy));
      spinDot.position.set(
        X(cb.x) + (-dx * hs + sideX * sx) * BALL_R,
        BALL_R + 0.05 + sy * BALL_R,
        Z(cb.y) + (-dy * hs + sideY * sx) * BALL_R
      );
    } else {
      spinDot.visible = false;
    }

    // ---- 瞄准预览 ----
    // mode 0 全无 / 1 只有母球 / 2 母球+第一颗被撞球 / 3 所有会动的球
    const pv = view.preview;
    const gmode = (view.guideMode === undefined || view.guideMode === null) ? 2 : view.guideMode;
    let guideUsed = 0;
    let dotUsed = 0;
    if (pv && gmode === 4) {
      // 新辅助线：渐变轨迹 + 首碰扇形，全部画在台面平面（y≈0.5），
      // 球体深度会自然遮住它们，像在台呢上画的线。
      updateFadeRibbon(pv);
      updateFan(pv);
      if (aimSlot.mesh) aimSlot.mesh.visible = false;
      if (targetSlot.mesh) targetSlot.mesh.visible = false;
      ghostMesh.visible = false;
      guideUsed = 0;
      dotUsed = 0;
    } else if (pv && gmode > 0 && pv.cuePath && pv.cuePath.length > 1) {
      const key = pv.cuePath.length + ':' +
        pv.cuePath[pv.cuePath.length - 1].x.toFixed(1) + ',' +
        pv.cuePath[pv.cuePath.length - 1].y.toFixed(1);
      if (key !== aimKey) {
        aimKey = key;
        updateRibbon(aimSlot, pv.cuePath, 2.2, 0.55, '#ffee66', 0.85);
      } else if (aimSlot.mesh) {
        aimSlot.mesh.visible = true;
      }
      if (placePotDot(dotUsed, pv, pv.cueIdx, 2.2)) dotUsed++;
      const fc = pv.firstContact;
      if (gmode >= 2 && fc && pv.paths && pv.paths[fc.__i] && pv.paths[fc.__i].length > 1) {
        const tp = pv.paths[fc.__i];
        const tkey = tp.length + ':' + tp[tp.length - 1].x.toFixed(1);
        if (tkey !== targetKey) {
          targetKey = tkey;
          updateRibbon(targetSlot, tp, 2.0, 0.55, '#f9a825', 0.8);
        } else if (targetSlot.mesh) {
          targetSlot.mesh.visible = true;
        }
        if (placePotDot(dotUsed, pv, fc.__i, 2.0)) dotUsed++;
        const last = pv.cuePath[pv.cuePath.length - 1];
        ghostMesh.visible = true;
        ghostMesh.position.set(X(last.x), BALL_R + 0.05, Z(last.y));
      } else {
        if (targetSlot.mesh) targetSlot.mesh.visible = false;
        ghostMesh.visible = false;
      }

      if (gmode >= 3 && pv.paths) {
        const skip = (fc && fc.__i >= 0) ? fc.__i : -1;
        for (let i = 0; i < pv.paths.length; i++) {
          if (i === pv.cueIdx || i === skip) continue;
          const path = pv.paths[i];
          if (!path || path.length < 2) continue;
          // 跑都没跑起来的球不画线
          const a0 = path[0], aN = path[path.length - 1];
          if (Math.abs(aN.x - a0.x) + Math.abs(aN.y - a0.y) < 0.6) continue;
          if (!guideSlots[guideUsed]) guideSlots[guideUsed] = { mesh: null, key: '' };
          const slot = guideSlots[guideUsed];
          const gkey = path.length + ':' + aN.x.toFixed(1) + ',' + aN.y.toFixed(1);
          if (slot.key !== gkey) {
            slot.key = gkey;
            updateRibbon(slot, path, 1.6, 0.55, '#96ffbe', 0.45);
          } else if (slot.mesh) {
            slot.mesh.visible = true;
          }
          if (placePotDot(dotUsed, pv, i, 1.6)) dotUsed++;
          guideUsed++;
        }
      }
    } else {
      if (aimSlot.mesh) aimSlot.mesh.visible = false;
      if (targetSlot.mesh) targetSlot.mesh.visible = false;
      ghostMesh.visible = false;
    }
    if (gmode !== 4 || !pv) {
      if (fadeSlot.mesh) fadeSlot.mesh.visible = false;
      if (fanSlot.mesh) fanSlot.mesh.visible = false;
      fadeSlot.key = ''; fanSlot.key = '';
    }
    for (let j = guideUsed; j < guideSlots.length; j++) {
      if (guideSlots[j].mesh) guideSlots[j].mesh.visible = false;
      guideSlots[j].key = '';
    }
    for (let j = dotUsed; j < potDots.length; j++) {
      if (potDots[j]) potDots[j].visible = false;
    }

    // ---- 上一杆轨迹 ----
    const trail = view.trail;
    if (trail && trail.length && view.state !== 'moving') {
      const age = (performance.now() - view.trailTime) / 1000;
      const alpha = age < 1.6 ? 0.55 * (1 - age / 1.6) : 0;
      // key 里**不含** alpha：淡出时 alpha 每帧都在变，带上它就会每帧重建
      // 22 条条带的几何体。几何体只在杆数/点数变化时重建。
      let tk = '';
      for (let i = 0; i < trail.length; i++) tk += (trail[i].pts ? trail[i].pts.length : 0) + ',';
      if (tk !== trailKey) {
        trailKey = tk;
        for (let i = 0; i < trail.length; i++) {
          const t = trail[i];
          if (!trailRibbons[i]) {
            trailRibbons[i] = { mesh: null };
            trailRibbons[i].mesh = new THREE.Mesh(
              new THREE.BufferGeometry(),
              new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false })
            );
            trailRibbons[i].mesh.renderOrder = 4;
            scene.add(trailRibbons[i].mesh);
          }
          const pts = t.pts || [];
          const geo = ribbonGeometry(pts, 2.6, 0.4);
          trailRibbons[i].mesh.geometry.dispose();
          trailRibbons[i].mesh.geometry = geo || new THREE.BufferGeometry();
          const rgba = /rgba?\((\d+),(\d+),(\d+)/.exec(t.color || '');
          const col = rgba ? new THREE.Color(+rgba[1] / 255, +rgba[2] / 255, +rgba[3] / 255) : new THREE.Color(0xaaaaaa);
          trailRibbons[i].mesh.material.color.copy(col);
          trailRibbons[i].mesh.material.opacity = alpha;
          trailRibbons[i].mesh.visible = !!geo && alpha > 0.01;
        }
        // 上一杆球多、这一杆球少（抢黑复位）时，多出来的条带要藏掉
        for (let i = trail.length; i < trailRibbons.length; i++) {
          if (trailRibbons[i]) trailRibbons[i].mesh.visible = false;
        }
      } else {
        for (let i = 0; i < trailRibbons.length; i++) {
          if (trailRibbons[i]) trailRibbons[i].mesh.material.opacity = alpha;
        }
      }
    } else if (trailRibbons.length) {
      for (let i = 0; i < trailRibbons.length; i++) {
        if (trailRibbons[i]) trailRibbons[i].mesh.visible = false;
      }
      trailKey = '';
    }

    // ---- 球杆 ----
    const showCue = cb && cb.isOnTable() &&
      (view.state === 'aim' || view.state === 'powering' ||
       view.state === 'dragging' || view.state === 'stroking');
    if (showCue) {
      cueGroup.visible = true;
      cueGroup.position.set(X(cb.x), BALL_R, Z(cb.y));
      cueGroup.rotation.y = -(view.aimAngle || 0);
      const strokePull = view.strokePull || 0;
      const pull = 16 + (view.power / C.MAX_POWER) * 90 + strokePull * 90;
      // cueMesh 的原点在杆头，所有分段沿 -X 展开
      cueMesh.position.x = -pull;
      cueTip.position.x = -(pull + 3.5);

      // ---- 球杆俯仰最低角：避免杆身穿过库边 ----
      // 球杆从球心往后延伸约 620px。库边木框顶面高 17px，而杆头基准高度
      // 只有 15px，所以平杆时杆身必然穿过库边。这里按"身后库边有多远"
      // 反算最低仰角，让杆身越过库边鼻线时已经高于木框顶。
      // 只改视觉俯仰，不改变玩家设置的实际击球俯仰/旋转。
      const a = view.aimAngle || 0;
      const bdx = -Math.cos(a), bdy = -Math.sin(a);
      let backDist = Infinity;
      if (bdx < -1e-6) backDist = Math.min(backDist, (C.L + BALL_R - cb.x) / bdx);
      else if (bdx > 1e-6) backDist = Math.min(backDist, (C.R - BALL_R - cb.x) / bdx);
      if (bdy < -1e-6) backDist = Math.min(backDist, (C.T + BALL_R - cb.y) / bdy);
      else if (bdy > 1e-6) backDist = Math.min(backDist, (C.B - BALL_R - cb.y) / bdy);

      let minPitch = 4 * Math.PI / 180;
      if (isFinite(backDist)) {
        const need = 5;                    // 木框顶 - 杆头基准 + 杆半径余量
        minPitch = Math.max(minPitch, Math.atan2(need, Math.max(12, backDist)));
        // 贴库时平杆怎么都不够，强制把杆尾抬到约 30°
        if (backDist < 26) minPitch = Math.max(minPitch, 0.52);
      }
      minPitch = Math.min(minPitch, C.PITCH_MAX_DEG * Math.PI / 180);
      const visPitch = Math.max((view.pitchDeg || 0) * Math.PI / 180, minPitch);
      // 俯仰：绕原点（球心）转，杆尾抬起、杆头仍贴着球
      if (cueTilt) cueTilt.rotation.z = -visPitch;
      // 球杆稍微抬起一点，俯视时能看到高光和阴影，不是一根线
      cueGroup.position.y = BALL_R + 5;

      // 架杆：白球离"身后那条库"太远 → 在球杆中段支一个桥。
      cueBackDist = backDist;
      if (cueRest) {
        const restDist = Math.min(backDist - 24, 105);
        // 只有白球确实离身后库边很远时才需要架杆；开局白球在 D 区，
        // 离库边只有 200 多像素，不应该一直顶着个木架子。
        if (backDist > 470 && restDist > 70) {
          cueRest.visible = true;
          cueRest.position.set(
            X(cb.x + bdx * restDist), 0.03, Z(cb.y + bdy * restDist)
          );
          cueRest.rotation.y = -a;
        } else {
          cueRest.visible = false;
        }
        cueRestVisible = !!cueRest.visible;
      } else {
        cueRestVisible = false;
      }
    } else {
      cueGroup.visible = false;
      if (cueRest) cueRest.visible = false;
      cueRestVisible = false;
      cueBackDist = Infinity;
    }

    // 第一人称：自己管相机；不跑观战轨道/随机跟拍。
    if (fpOn) {
      perspCam = true;
      updateFirstPerson(dt, view);
    } else {
      // 观战镜头的状态机（闲置→巡游、跟球、起飞阻尼）都在这里推进。
      updateCamera(dt, balls);
      // 偶尔插入的击球者第一视角；混合权重在这里推进。
      updateShotCamera(dt, view);
    }

    // 吊灯只在**透视机**下露出来。俯视图下它们是压在台面上的三个大圆 ——
    // 正上方看过去，620px 高的灯罩就投影在台呢正中。藏的是外层 g 里的内层 vis，
    // 所以灯（SpotLight）照旧亮着，只是"看不见"了；连带灯罩的投影也一起消失。
    // ⚠ 判据是 perspCam 而不是 spectating：观战的头几秒还是俯视（正交），
    //   那几秒里灯同样必须藏着，否则一进观战台呢上就糊三个圆。
    if (lampVisOn !== perspCam) {
      lampVisOn = perspCam;
      for (let i = 0; i < lampVis.length; i++) lampVis[i].visible = lampVisOn;
      // 横梁和浮尘同理：正交俯视时它们会像脏东西一样压在台呢上。
      for (let i = 0; i < ceilingVis.length; i++) ceilingVis[i].visible = lampVisOn;
      if (dust) dust.visible = lampVisOn && qualityDust;
    }
    // 俯视正交：只画球桌/球/球杆，房间整组隐藏，省掉墙/家具的 draw call。
    if (roomRoot) roomRoot.visible = perspCam || mobileWide;

    updateAmbient(perfNow());
    updateAtmosphere(perfNow());

    // 每帧只渲染一台相机：巡游/接管时是透视轨道机，其余永远是那台标定好的正交机
    lastRenderCamera = shotRenderCamera();
    updateLampOcclusion(lastRenderCamera);
    renderer.render(scene, lastRenderCamera);
  }

  // 相机也有体积：靠近某盏吊灯时，把那一盏的可见部分隐藏，
  // 但 SpotLight 继续亮，避免拉高视角时被灯罩/吊绳糊住画面。
  function updateLampOcclusion(cam) {
    if (!cam || !lampColliders.length) return;
    const p = cam.position;
    for (let i = 0; i < lampVis.length; i++) {
      const c = lampColliders[i];
      const d = c ? Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) : Infinity;
      lampVis[i].visible = lampVisOn && d > (c ? c.r : 0);
    }
  }


  // ================================================================
  //  第一人称
  //    · 瞄准：相机在白球后方 45cm（架杆时 75cm），眼高 1.10m；
  //    · 击球/等待：升到 1.80m，绕球台中心手动环视。
  // ================================================================
  const fpTmp = new THREE.Vector3();
  const fpTarget = new THREE.Vector3();

  // 相机朝向 → lookAt 目标点。pitch<0 = 向下看台面。
  function fpApplyLook(px, py, pz, yaw, pitch) {
    const cp = Math.cos(pitch);
    fpTarget.set(px + Math.cos(yaw) * cp * 1000,
                 py + Math.sin(pitch) * 1000,
                 pz + Math.sin(yaw) * cp * 1000);
    camFP.lookAt(fpTarget);
  }

  // 把母球投影到 NDC，判断它是否还在画面中央 70% 里。
  function fpBallNdc(b) {
    if (!camFP || !b) return null;
    const ex = camFP.position.x, ey = camFP.position.y, ez = camFP.position.z;
    const cy = Math.cos(fpViewYaw), sy = Math.sin(fpViewYaw);
    const cp = Math.cos(fpViewPitch), sp = Math.sin(fpViewPitch);
    const fx = cp * cy, fy = sp, fz = cp * sy;
    const rx = -sy, rz = cy;
    const ux = -sp * cy, uy = cp, uz = -sp * sy;
    const vx = X(b.x) - ex, vy = BALL_R - ey, vz = Z(b.y) - ez;
    const z = vx * fx + vy * fy + vz * fz;
    if (z <= 1) return { x: 9, y: 9, behind: true };
    const x = vx * rx + vz * rz;
    const y = vx * ux + vy * uy + vz * uz;
    const ty = Math.tan((camFP.fov * Math.PI / 180) / 2);
    const tx = ty * (camFP.aspect || 1);
    return { x: (x / z) / tx, y: (y / z) / ty, behind: false };
  }

  function fpBallAngles(b) {
    const dx = X(b.x) - camFP.position.x;
    const dz = Z(b.y) - camFP.position.z;
    const dy = BALL_R - camFP.position.y;
    return { yaw: Math.atan2(dz, dx), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  function fpAngleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  const FP_SENS = 0.011;             // 手机/鼠标横向环视灵敏度（比旧版大一倍）
  const FP_VERT = 1.8;               // 上下拖动升降灵敏度

  // 从当前机位切到“绕球台环视”：半径/方位/仰角取当前位置，先不跳。
  function fpEnterOrbit() {
    if (fpOrbitMode || !camFP) return;
    const r = Math.hypot(camFP.position.x, camFP.position.z);
    fpOrb.r = Math.max(700, Math.min(2400, r || 1000));
    fpOrb.az = Math.atan2(camFP.position.z, camFP.position.x);
    fpOrb.elev = Math.max(0.10, Math.min(1.45,
      Math.atan2(camFP.position.y, Math.max(1, r))));
    fpOrbitMode = true;
    fpTrackBusy = false;
  }

  function firstPersonOrbit(dx, dy) {
    if (fpMode === 'free' || fpMode === 'track') {
      fpEnterOrbit();
      fpOrb.az += dx * FP_SENS;
      fpOrb.elev = Math.max(0.10, Math.min(1.45, fpOrb.elev - dy * FP_SENS * 0.8));
      return;
    }
    firstPersonLookMove(dx, dy);
  }
  function firstPersonZoom(f) {
    if (fpOrbitMode) fpOrb.r = Math.max(700, Math.min(2400, fpOrb.r * f));
    else fpFov = Math.max(34, Math.min(72, fpFov * f));
  }
  function firstPersonAzimuth(d) {
    if (fpMode === 'free' || fpMode === 'track') {
      fpEnterOrbit();
      fpOrb.az += d;
    } else {
      firstPersonLookMove(d / FP_SENS, 0);
    }
  }
  function firstPersonElevate(d) {
    if (fpMode === 'free' || fpMode === 'track') {
      fpEnterOrbit();
      fpOrb.elev = Math.max(0.10, Math.min(1.45, fpOrb.elev + d));
    } else {
      firstPersonLookMove(0, -d / FP_VERT);
    }
  }

  // 瞄准时的原地看：左右转头 / 上下升降，出杆角不变，松手弹回。
  function firstPersonLookStart() { fpLookHeld = true; }
  function firstPersonLookEnd() { fpLookHeld = false; }
  function firstPersonLookMove(dx, dy) {
    if (fpMode === 'free' || fpMode === 'track') {
      firstPersonOrbit(dx, dy);
      return;
    }
    fpLookYaw = Math.max(-FP_LOOK_MAX, Math.min(FP_LOOK_MAX, fpLookYaw + dx * FP_SENS));
    fpLookLift = Math.max(0, Math.min(FP_EYE_HIGH - FP_EYE_AIM,
      fpLookLift - dy * FP_VERT));
  }
  function firstPersonLookToggle() {
    fpLookHeld = !fpLookHeld;
    return fpLookHeld;
  }
  function firstPersonLooking() { return fpLookHeld; }

  function updateFirstPerson(dt, view) {
    if (!camFP) return;
    const cb = view.cueBall;
    const aim = !!view.fpAim && cb && cb.isOnTable();
    const prevAim = fpWasAim;

    // 刚进入第一人称：先摆到母球后方，避免从 (0,0,0) 飞过来。
    if (fpNeedInit) {
      fpNeedInit = false;
      if (cb && cb.isOnTable()) {
        const a = view.aimAngle || 0;
        const dx = Math.cos(a), dz = Math.sin(a);
        camFP.position.set(X(cb.x) - dx * 171, aim ? FP_EYE_AIM : FP_EYE_HIGH,
                           Z(cb.y) - dz * 171);
        fpViewYaw = a;
      } else {
        camFP.position.set(0, FP_EYE_HIGH, 0);
        fpViewYaw = -Math.PI / 2;
      }
      fpViewPitch = -0.12;
    }

    if (aim) {
      fpOrbitMode = false;
      if (fpMode !== 'aim' && fpMode !== 'return') {
        // 下一杆：从当前站位平滑降回母球后方，不硬切。
        fpMode = 'return';
        fpReturnT = 0;
      }
      const a = view.aimAngle || 0;
      const dx = Math.cos(a), dz = Math.sin(a);
      let back = cueRestVisible ? 286 : 171;      // 75cm / 45cm
      if (isFinite(cueBackDist)) back = Math.min(back, Math.max(46, cueBackDist - 14));
      const px = X(cb.x) - dx * back;
      const pz = Z(cb.y) - dz * back;

      // 松手后原地看回正（弹性，不瞬移）。
      if (!fpLookHeld) {
        const k = 1 - Math.exp(-dt * 6.5);
        fpLookYaw += (0 - fpLookYaw) * k;
        fpLookLift += (0 - fpLookLift) * k;
      }
      const eyeY = FP_EYE_AIM + fpLookLift;
      fpTmp.set(px, eyeY, pz);

      if (fpSnap && fpMode !== 'return') {
        camFP.position.copy(fpTmp);
        fpSnap = false;
      } else if (fpMode === 'return') {
        fpReturnT += dt;
        const u = Math.min(1, fpReturnT / 0.42);
        const e = u * u * (3 - 2 * u);
        camFP.position.lerp(fpTmp, Math.max(0.18, 1 - Math.exp(-dt * 14)) * e);
        if (u >= 1) { fpMode = 'aim'; fpSnap = false; }
      } else {
        camFP.position.lerp(fpTmp, prevAim ? (1 - Math.exp(-dt * 24)) : (1 - Math.exp(-dt * 7)));
      }
      clampCameraToRoom(camFP);

      // 视线看向前方 1200px 的台面点；抬得越高，俯角越大。
      const yaw = a + fpLookYaw;
      const lookY = 8;
      const dist = 1200;
      fpViewYaw = yaw;
      fpViewPitch = Math.atan2(lookY - camFP.position.y, dist);
      fpApplyLook(camFP.position.x, camFP.position.y, camFP.position.z,
                  fpViewYaw, fpViewPitch);
      if (camFP.fov !== fpFov) { camFP.fov = fpFov; camFP.updateProjectionMatrix(); }
      fpWasAim = true;
      fpTrackBusy = false;
      return;
    }

    // ---- 击球后：原地升高 ----
    if (prevAim && fpMode === 'aim') {
      fpMode = 'rise';
      fpOrbitMode = false;
      fpRiseT = 0;
      fpRiseFromY = camFP.position.y;
      fpRiseX = camFP.position.x;
      fpRiseZ = camFP.position.z;
      fpViewYaw = (view.aimAngle || 0);           // 保持出杆方向
      fpLookYaw = 0; fpLookLift = 0; fpLookHeld = false;
      fpFocus.set(X(cb ? cb.x : 0) + Math.cos(fpViewYaw) * 900, 0,
                  Z(cb ? cb.y : 0) + Math.sin(fpViewYaw) * 900);
    }

    if (fpMode === 'rise') {
      fpRiseT += dt;
      const u = Math.min(1, fpRiseT / 0.62);
      const e = u * u * (3 - 2 * u);
      camFP.position.set(fpRiseX, fpRiseFromY + (FP_EYE_HIGH - fpRiseFromY) * e, fpRiseZ);
      clampCameraToRoom(camFP);
      // 始终看着台面上同一个点，升高时只是俯角变大。
      const dx = fpFocus.x - camFP.position.x;
      const dz = fpFocus.z - camFP.position.z;
      fpViewPitch = Math.atan2(0 - camFP.position.y, Math.hypot(dx, dz) || 1);
      // 升高过程中母球已经跑出中央 70% 的话，先转镜头追住它；位置仍然不动。
      if (cb && cb.isOnTable()) {
        const ndc = fpBallNdc(cb);
        if (ndc && (Math.abs(ndc.x) > FP_TRACK_X || Math.abs(ndc.y) > FP_TRACK_Y)) {
          const want = fpBallAngles(cb);
          const k = 1 - Math.exp(-dt * 3.6);
          fpViewYaw += fpAngleDiff(want.yaw, fpViewYaw) * k;
          fpViewPitch += (want.pitch - fpViewPitch) * k;
        }
      }
      fpApplyLook(camFP.position.x, camFP.position.y, camFP.position.z,
                  fpViewYaw, fpViewPitch);
      if (camFP.fov !== fpFov) { camFP.fov = fpFov; camFP.updateProjectionMatrix(); }
      if (u >= 1) fpMode = 'track';
      fpWasAim = false;
      return;
    }

    // ---- 球在动：位置/高度不动，只转镜头把母球留在中央 70% ----
    if (view.state === 'moving' && cb && cb.isOnTable()) {
      fpMode = 'track';
      const ndc = fpBallNdc(cb);
      if (ndc) {
        const out = Math.abs(ndc.x) > FP_TRACK_X || Math.abs(ndc.y) > FP_TRACK_Y;
        const back = Math.abs(ndc.x) < FP_TRACK_BACK && Math.abs(ndc.y) < FP_TRACK_BACK;
        if (out) fpTrackBusy = true;
        else if (back) fpTrackBusy = false;
        if (fpTrackBusy || ndc.behind) {
          const want = fpBallAngles(cb);
          const k = 1 - Math.exp(-dt * 3.6);
          fpViewYaw += fpAngleDiff(want.yaw, fpViewYaw) * k;
          fpViewPitch += (want.pitch - fpViewPitch) * k;
        }
      }
    } else if (fpMode === 'track' || fpMode === 'rise') {
      fpMode = 'free';                            // 停球：原地自由看
      fpTrackBusy = false;
    }

    // ---- 用户主动拖/按方向键后：绕球台环视（旧手机的左右环绕/上下升降）----
    if (fpOrbitMode && (fpMode === 'free' || fpMode === 'track')) {
      const ce = Math.cos(fpOrb.elev), se = Math.sin(fpOrb.elev);
      camFP.position.set(Math.cos(fpOrb.az) * ce * fpOrb.r,
                         se * fpOrb.r,
                         Math.sin(fpOrb.az) * ce * fpOrb.r);
      clampCameraToRoom(camFP);
      camFP.lookAt(0, 24, 0);
      if (camFP.fov !== 50) { camFP.fov = 50; camFP.updateProjectionMatrix(); }
      fpViewYaw = Math.atan2(-camFP.position.z, -camFP.position.x);
      fpViewPitch = Math.atan2(-camFP.position.y,
        Math.hypot(camFP.position.x, camFP.position.z));
      fpWasAim = false;
      return;
    }

    // ---- 原地自由环视 / 跟随：相机位置与高度都固定 ----
    if (fpMode === 'free' || fpMode === 'track') {
      camFP.position.y = FP_EYE_HIGH;
      clampCameraToRoom(camFP);
    }
    fpViewPitch = Math.max(-1.25, Math.min(1.25, fpViewPitch));
    fpApplyLook(camFP.position.x, camFP.position.y, camFP.position.z,
                fpViewYaw, fpViewPitch);
    if (camFP.fov !== fpFov) { camFP.fov = fpFov; camFP.updateProjectionMatrix(); }
    fpWasAim = false;
  }

  function setFirstPerson(on) {
    fpOn = !!on;
    fpWasAim = true;
    fpSnap = true;
    fpNeedInit = !!on;
    fpMode = 'aim';
    fpOrbitMode = false;
    fpLookYaw = 0; fpLookLift = 0; fpLookHeld = false;
    fpFov = 52;
    if (fpOn) perspCam = true;
  }

  // 手机 3D：把 canvas3d 铺满视口；相机放宽到能看到房间，但让台面
  // 保持和 #gc 输入画布一样大。裁切由 CSS 处理。
  function applyMobileWide() {
    const on = document.documentElement.classList.contains('mobile') &&
      document.body.classList.contains('mobile-3d');
    if (!on) {
      mobileWide = false;
      portraitWide = false;
      if (renderer && (canvasW !== W || canvasH !== H)) {
        renderer.setSize(W, H, false);
        canvasW = W; canvasH = H;
      }
      if (camOrtho) {
        camOrtho.left = -W / 2; camOrtho.right = W / 2;
        camOrtho.top = H / 2; camOrtho.bottom = -H / 2;
        camOrtho.updateProjectionMatrix();
      }
      return;
    }
    const cv = renderer.domElement;
    const rect = cv.getBoundingClientRect();
    const tableRect = (document.getElementById('gc') || cv).getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20 || tableRect.height < 30) return;
    const aspect = rect.width / rect.height;
    const bw = Math.round(H * aspect);
    if (canvasW !== bw || canvasH !== H) {
      renderer.setSize(bw, H, false);
      canvasW = bw; canvasH = H;
    }
    const vext = H * (rect.height / tableRect.height);
    const hext = vext * aspect;
    // 输入画布（台面）不一定在屏幕正中：左右侧栏宽度不同。
    // 把正交视锥中心偏到输入画布中心，3D 台面才会和触摸区域完全重合。
    const tcx = tableRect.left + tableRect.width / 2;
    const tcy = tableRect.top + tableRect.height / 2;
    const offX = ((rect.width / 2 - tcx) / rect.width) * hext;
    camOrtho.left = -hext / 2 + offX;
    camOrtho.right = hext / 2 + offX;
    camOrtho.top = (tcy / rect.height) * vext;
    camOrtho.bottom = camOrtho.top - vext;
    camOrtho.updateProjectionMatrix();
    if (camPersp) { camPersp.aspect = aspect; camPersp.updateProjectionMatrix(); }
    if (camFP) { camFP.aspect = aspect; camFP.updateProjectionMatrix(); }
    mobileWide = true;
    portraitWide = rect.height > rect.width;
  }

  // 把台面坐标投影到画布像素坐标（给 2D 叠加的辅助线用）。
  // 必须在 render() 之后调用：用的就是刚才渲染的那台相机。
  function projectTable(x, y, h) {
    if (!lastRenderCamera) return null;
    const v = new THREE.Vector3(X(x), (h === undefined ? 0.8 : h), Z(y));
    v.project(lastRenderCamera);
    if (v.z < -1 || v.z > 1) return null;
    return { x: (v.x + 1) * 0.5 * W, y: (1 - v.y) * 0.5 * H };
  }

  SNK.render3d = {
    available: function () { return typeof THREE !== 'undefined'; },
    on: false,
    init: init,
    render: render,
    setQuality: setQuality,
    quality: quality,
    projectTable: projectTable,
    windowEvent: windowEvent,
    setFirstPerson: setFirstPerson,
    isFirstPerson: function () { return fpOn; },
    firstPersonOrbit: firstPersonOrbit,
    firstPersonState: function () {
      return {
        on: fpOn, aim: fpWasAim, mode: fpMode, orbit: fpOrbitMode,
        yaw: fpViewYaw, pitch: fpViewPitch, eyeY: camFP ? camFP.position.y : 0,
        x: camFP ? camFP.position.x : 0, z: camFP ? camFP.position.z : 0,
        az: fpOrbitMode ? fpOrb.az : fpViewYaw,
        elev: fpOrbitMode ? fpOrb.elev : fpViewPitch,
        r: fpOrbitMode ? fpOrb.r : 1000,
      };
    },
    firstPersonZoom: firstPersonZoom,
    firstPersonAzimuth: firstPersonAzimuth,
    firstPersonElevate: firstPersonElevate,
    firstPersonLookStart: firstPersonLookStart,
    firstPersonLookMove: firstPersonLookMove,
    firstPersonLookEnd: firstPersonLookEnd,
    firstPersonLookToggle: firstPersonLookToggle,
    firstPersonLooking: firstPersonLooking,
    setLeaderboard: function (entries, title) {
      leaderboardEntries = (entries || []).slice(0, 8);
      drawLeaderboard(leaderboardEntries, title);
    },
    // ---- 观战镜头（主循环只在观战时调用）----
    setSpectate: setSpectate,
    spectating: function () { return spectating; },
    setOrbit: setOrbit,
    orbitActive: orbitActive,
    pickTable: pickTable,
    pokeObject: pokeObject,
    redealDecor: redealDecor,
    resetView: resetView,
    notifyActivity: notifyActivity,
    orbitDrag: orbitDrag,
    orbitPan: orbitPan,
    orbitZoom: orbitZoom,
    orbitReset: orbitReset,
    orbitNudge: orbitNudge,
    // ---- 光照氛围 ----
    ambience: function () { return ambName; },
    effectiveAmbience: function () {
      return ambName === 'auto' ? (autoApplied || autoPreset()) : ambName;
    },
    ambienceKeys: function () { return AMB_KEYS.slice(); },
    setAmbience: function (name) { applyAmbience(name, true); },
    onAmbience: function (fn) { if (typeof fn === 'function') ambListeners.push(fn); },
    // 调试用：只读拿到场景/相机，方便在控制台核对物体位置/数量
    _scene: function () { return scene; },
    _camera: function () {
      if (fpOn && camFP) return camFP;
      if (perspCam && shotCam.w > 0.001 && camBlend) return camBlend;
      return perspCam ? camPersp : camOrtho;
    },
    _shotCam: function () {
      return {
        active: shotCam.active, w: shotCam.w, target: shotCam.target,
        stopping: shotCam.stopping, lastState: lastViewState,
        followIdx: shotCam.followIdx, switched: shotCam.switched,
        pos: { x: shotCam.pos.x, y: shotCam.pos.y, z: shotCam.pos.z },
      };
    },
    _info: function () { return renderer ? renderer.info.render : null; },
  };
})(window.SNK = window.SNK || {});
