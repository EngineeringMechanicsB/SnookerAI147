// ================================================================
//  main.js — 游戏状态机 / 输入 / 主循环 / AI 调度
// ================================================================
(function (SNK) {
  'use strict';

  const C = SNK;
  const R = C.rules;
  const RENDER = C.render;
  const I = C.i18n;
  const t = (key, vars) => (I ? I.t(key, vars) : key);
  const tr = (text) => (I ? I.tr(text) : text);

  // ================================================================
  //  DOM
  // ================================================================
  const $ = (id) => document.getElementById(id);
  const canvas = $('gc');
  const ctx = canvas.getContext('2d');
  canvas.width = C.W;
  canvas.height = C.H;

  // ---------- 3D 台面（俯视正交）----------
  // 两层画布尺寸完全一致，#gc 仍然是最上面的输入层，
  // 所以 cpos() 那套屏幕坐标换算一个字都不用改。
  const canvas3d = $('gc3d');
  let use3d = false;
  let orbitView = false;      // 人类主动进入 3D 轨道视角（第九轮）
  let orbitAimPrev = false;   // 轨道视角下是否显示瞄准光标（第十轮）
  // 摆球时：一旦用键盘/D-pad 移动，暂停“跟随光标”，
  // 直到鼠标主动移动一段距离才恢复，避免鼠标微抖把球拽回去。
  let placingKeyboardMode = false;
  let placingMouseAnchor = null;
  let placingLastClient = { x: 0, y: 0 };

  const R3D = C.render3d;
  // ?flat=1 强制 2D（3D 万一在某个机器上出问题，有个后路）
  const force2d = location.search.indexOf('flat') >= 0;
  // 手机：启动时先不建 3D。整间台球厅的 WebGL 初始化 + 阴影贴图在手机上
  // 既慢又烫，而手机横屏默认就该用 2D 俯视打。用户真要看 3D 时，
  // toggle3d() 会按需 init（那条路本来就有）。
  // 布局可以在运行中切换，所以提示文案每次现查 class，不用启动时的快照。
  function mobileUI() { return document.documentElement.classList.contains('mobile'); }
  // 手机也启动 3D：全屏房间背景需要真实 3D 场景；失败会自然回退 2D。
  if (!force2d && canvas3d && R3D && R3D.available()) {
    try {
      R3D.init(canvas3d);
      use3d = true;
      R3D.on = true;
    } catch (e) {
      console.warn('3D 渲染初始化失败，回退到 2D 台面', e);
      use3d = false;
      R3D.on = false;
    }
  }

  const spinPad = $('spinPad');
  const spinCtx = spinPad ? spinPad.getContext('2d') : null;

  const dom = {
    p1Score: $('p1Score'), p2Score: $('p2Score'),
    p1Box: $('p1Box'), p2Box: $('p2Box'),
    p1Name: $('p1Name'), p2Name: $('p2Name'),
    turnLabel: $('turnLabel'),
    powerWrap: $('powerWrap'), powerFill: $('powerFill'),
    powerLabel: $('powerLabel'), powerValue: $('powerValue'),
    aimReadout: $('aimReadout'),
    powerTrack: $('powerTrack'), powerKnob: $('powerKnob'), shootBtn: $('shootBtn'),
    statusLine: $('statusLine'), statusMain: $('statusMain'), statusPrev: $('statusPrev'),
    aimChip: $('aimChip'),
    ballCount: $('ballCount'),
    modeSelect: $('modeSelect'),
    seatASelect: $('seatASelect'), seatBSelect: $('seatBSelect'),
    speedSelect: $('speedSelect'), pauseBtn: $('pauseBtn'),
    breakLabel: $('breakLabel'), highLabel: $('highLabel'), breakWord: $('breakWord'),
    spinText: $('spinText'), thinkLabel: $('thinkLabel'),
    viewBtn: $('viewBtn'), orbitBtn: $('orbitBtn'), fpBtn: $('fpBtn'),
    // 声音
    soundBtn: $('soundBtn'), bgmBtn: $('bgmBtn'), volRange: $('volRange'),
    // 光照氛围 / 画质
    ambienceSelect: $('ambienceSelect'),
    qualitySelect: $('qualitySelect'),
    // 辅助线模式
    guideSelect: $('guideSelect'),
    // 语言 / 对话
    langSelect: $('langSelect'),
    chatterBox: $('chatterBox'), chatterName: $('chatterName'), chatterText: $('chatterText'),
    // 存档子菜单
    saveMenuWrap: $('saveMenuWrap'), saveMenuBtn: $('saveMenuBtn'),
    saveMenu: $('saveMenu'), saveSlots: $('saveSlots'),
    saveMenuNote: $('saveMenuNote'),
    exportSaveBtn: $('exportSaveBtn'), importSaveBtn: $('importSaveBtn'),
    importSaveFile: $('importSaveFile'),
    // 观战 / 隐藏 UI
    spectateHint: $('spectateHint'),
    // 结算
    summaryOverlay: $('summaryOverlay'), sumTitle: $('sumTitle'), sumScore: $('sumScore'),
    sumNameA: $('sumNameA'), sumNameB: $('sumNameB'), sumBody: $('sumBody'),
    sumRematch: $('sumRematch'), sumClose: $('sumClose'), sumHint: $('sumHint'),
    boardOverlay: $('boardOverlay'), boardTitle: $('boardTitle'), boardSub: $('boardSub'),
    boardEntry: $('boardEntry'), boardRecord: $('boardRecord'), boardSkip: $('boardSkip'),
    boardNameRow: $('boardNameRow'), boardName: $('boardName'), boardSave: $('boardSave'),
    boardEmpty: $('boardEmpty'), boardBody: $('boardBody'), boardNameHead: $('boardNameHead'),
    boardScoreHead: $('boardScoreHead'), boardTimeHead: $('boardTimeHead'),
    boardBestHead: $('boardBestHead'), boardClose: $('boardClose'),
    // 钢琴选曲
    songOverlay: $('songOverlay'), songTitle: $('songTitle'), songSub: $('songSub'),
    soundTabs: [$('soundTabMaster'), $('soundTabMusic'), $('soundTabAmb')],
    soundPanes: { master: $('soundPaneMaster'), music: $('soundPaneMusic'), amb: $('soundPaneAmb') },
    soundMasterBtn: $('soundMasterBtn'), soundMasterRange: $('soundMasterRange'),
    soundMusicBtn: $('soundMusicBtn'), soundMusicRange: $('soundMusicRange'),
    soundAmbBtn: $('soundAmbBtn'), soundAmbRange: $('soundAmbRange'),
    soundModes: $('soundModes'), soundFlags: $('soundFlags'),
    soundPlayBtn: $('soundPlayBtn'), ambTimeBtn: $('ambTimeBtn'), ambTimeName: $('ambTimeName'),
    soundPaneMusic: $('soundPaneMusic'),
    setupOverlay: $('setupOverlay'), setupModes: $('setupModes'),
    setupSeatA: $('setupSeatA'), setupSeatB: $('setupSeatB'),
    setupStart: $('setupStart'), setupClose: $('setupClose'),
    songList: $('songList'), songClose: $('songClose'),
    calendarOverlay: $('calendarOverlay'), calTitle: $('calTitle'), calClock: $('calClock'),
    calSub: $('calSub'), calGrid: $('calGrid'), calClose: $('calClose'),
    // 规划
    plannerBtn: $('plannerBtn'), plannerHud: $('plannerHud'),
    planStep: $('planStep'), planTitle: $('planTitle'), planHint: $('planHint'),
    planResult: $('planResult'), planApply: $('planApply'),
    planClear: $('planClear'), planExit: $('planExit'),
    // 教学
    tutorialBtn: $('tutorialBtn'),
    tutorialHud: $('tutorialHud'), tutStep: $('tutStep'), tutName: $('tutName'), tutGoal: $('tutGoal'),
    tutDemo: $('tutDemo'), tutCoach: $('tutCoach'), tutCoachLine: $('tutCoachLine'),
    tutRetry: $('tutRetry'), tutMenuBtn: $('tutMenuBtn'), tutExitBtn: $('tutExitBtn'),
    tutorialCoach: $('tutorialCoach'), tutCoachKicker: $('tutCoachKicker'), tutCoachTitle: $('tutCoachTitle'),
    replayOverlay: $('replayOverlay'), replayTitle: $('replayTitle'), replayText: $('replayText'),
    replayPlay: $('replayPlay'), replayAgain: $('replayAgain'),
    tutCoachBody: $('tutCoachBody'), tutCoachClose: $('tutCoachClose'),
    tutCoachDemo: $('tutCoachDemo'), tutCoachOk: $('tutCoachOk'),
    tutorialOverlay: $('tutorialOverlay'), tutorialGrid: $('tutorialGrid'),
    tutKicker: $('tutKicker'), tutTitle: $('tutTitle'), tutClose: $('tutClose'), tutNote: $('tutNote'),
    tutorialResult: $('tutorialResult'), tutResultMark: $('tutResultMark'),
    tutResultTitle: $('tutResultTitle'), tutResultText: $('tutResultText'),
    tutRetryBtn: $('tutRetryBtn'), tutNextBtn: $('tutNextBtn'), tutLessonsBtn: $('tutLessonsBtn'),
  };

  // ================================================================
  //  画布等比适配（第九轮）
  //  两层画布共用一个 1416:736 的盒子：窗口再窄再扁，台面只缩小、不变形、
  //  不裁切。尺寸不写死在 CSS 里 —— grid/flex 的 max-width/max-height 组合
  //  会在某些比例下算出非等比尺寸或溢出被裁。
  // ================================================================
  const stageEl = document.querySelector('.stage');
  const canvasFit = $('canvasFit');
  let fitPending = false;

  function fitCanvases() {
    fitPending = false;
    if (!stageEl || !canvasFit) return;
    const aw = stageEl.clientWidth;
    const ah = stageEl.clientHeight;
    if (aw < 2 || ah < 2) return;            // 隐藏中 / 尚未布局，等下一次
    const s = Math.min(aw / C.W, ah / C.H);
    const w = Math.max(1, Math.floor(C.W * s));
    const h = Math.max(1, Math.floor(C.H * s));
    const ws = w + 'px', hs = h + 'px';
    // CSS 圆角按真实显示比例跟着台面 CORNER_R 走。2D 的桌角是画出来的，
    // 3D 俯视时如果不裁掉画布四角，圆角桌外会露出地毯的直角。
    // ★ 每次 fit 都写，不能只在尺寸变化时写：切换 3D/俯视/H 隐藏 UI 时
    //   宽高可能恰好没变，但合成层和裁剪状态会重建，圆角会丢。
    const radius = Math.max(1, C.CORNER_R * s).toFixed(1) + 'px';
    canvasFit.style.borderRadius = radius;
    canvasFit.style.clipPath = 'inset(0 round ' + radius + ')';
    // 再直接裁两层画布：父级 overflow + clip-path 在某些合成层切换后
    // （尤其 3D/俯视/H 隐藏 UI）会丢掉圆角，直接裁 canvas 最稳。
    for (const cv of [canvas, canvas3d]) {
      if (!cv) continue;
      cv.style.borderRadius = radius;
      cv.style.clipPath = 'inset(0 round ' + radius + ')';
    }
    // 只有真的变了才写尺寸 —— 否则 ResizeObserver 会被自己的写入再触发一轮
    if (canvasFit.style.width === ws && canvasFit.style.height === hs) return;
    canvasFit.style.width = ws;
    canvasFit.style.height = hs;
  }

  function scheduleFit() {
    if (fitPending) return;
    fitPending = true;
    requestAnimationFrame(fitCanvases);
  }

  window.addEventListener('resize', scheduleFit);
  if (typeof ResizeObserver !== 'undefined' && stageEl) {
    new ResizeObserver(scheduleFit).observe(stageEl);
  }
  scheduleFit();

  // ================================================================
  //  游戏状态
  // ================================================================
  const G = {
    balls: [],
    cueBall: null,
    scores: [0, 0],
    breaks: [0, 0],
    highBreak: 0,
    currentPlayer: 0,
    state: 'aim',            // aim | powering | dragging | stroking | placing | moving | over
    fpView: false,           // 第一人称视图（3D 透视，母球后方）
    fpObserve: false,        // 第一人称观察视角（1.8m 绕台），V 切换
    preciseMode: false,      // F：正常/慢速精准
    aimAngle: 0,
    aimLocked: false,        // 瞄准是否被"定住"（点台面切换）。锁定期间鼠标移动不改方向
    power: 0,
    spinX: 0, spinY: 0,
    pitchDeg: 0,          // 球杆俯仰（0..PITCH_MAX_DEG），第八轮
    cueClear: null,       // 后斯诺克：本杆可击球面（cueclear.js 的 analyze 结果）
    cueBlockNotice: '',   // 本回合已提示过"球杆被挡"的去重键
    tutorial: null,       // 教学模式：{id, stepIndex, waiting, zone} 或 null
    preShot: null,        // 出杆前的球位快照（用于"让对方重解"）
    preShotSnookered: false,
    replayCandidate: null,// 犯规后等待人类对手决定是否让对方重解
    replayPromptOpen: false,
    plan: null,           // 规划模式：{stage,targetIndex,objPoint,cuePoint,solution,busy}
    chalks: [],           // 库边粉块：{x,y,rot,css,hex}
    shotCount: 0,         // 距离下次出现粉块的杆数
    chalkAt: 14,
    guideMode: 4,         // 辅助线：0 全无 / 1 母球 / 2 母球+首触 / 3 所有 / 4 渐变+扇形（默认）
    stroke: null,         // 出杆动画快照：{angle,power,spinX,spinY,pitchDeg,t,pull,fired}
    needRed: true,
    pottedRedThisTurn: false,
    isRespottedBlack: false,
    gameMode: 'classic',
    opening: true,        // 本局第一杆（只给 AI 开球用）
    cueInHand: false,     // 规则意义上的自由球（可用于限制 P 键摆球）
    negativeStreak: 0,    // 连续"消极/贴球"杆数（用于提示与 AI 反消极）
    negativeNotice: 0,
    noPotStreak: [0, 0],  // 每位选手连续没进球的杆数；到 3 杆强制进攻
    forceNotice: [0, 0],  // 「必须进球」提示去重
    shotStartCue: null,   // 本杆出杆前白球位置，用于判断白球移动量
    poolOpen: true,       // 8-ball：开放球台
    poolGroups: [null, null], // 8-ball：每位选手的 solids / stripes
    players: [
      { type: 'human', level: 'master' },
      { type: 'ai', level: 'master' },
    ],
    draggingCueBall: false,
    dragStartX: 0, dragStartY: 0,
    mx: 0, my: 0,
    keysPressed: {},
    ballsVersion: 0,
    trail: [],
    trailTime: 0,
    aiToken: 0,
    aiThinking: false,
    lastReason: '',
    pendingKind: '',    // AI 决策种类，等 shoot() 取走写进本杆统计
    // ---- AI 对战 ----
    aiVs: 'off',        // 派生缓存：双方都是 AI 时是 'on'，否则 'off'
    aiSpeed: 1,         // 0.5 / 1 / 2 / 4：同时压缩等待时间和搜索预算
    animSpeed: 1,       // 每秒多少组 60Hz 物理步（0.5 / 1 / 2 / 4）
    paused: false,
    autoRestart: true,  // AI 对战模式下打完自动开下一局
    restartTimer: null,
    stats: null,        // [座位1, 座位2] 的本局统计，newSeatStats() 生成
    summaryOpen: false,
    boardOpen: false,
    boardOffer: null,   // 赢局后待录入 {score,bestBreak,timeMs}
    frameStartedAt: 0,  // 本局开始时刻，用于排行榜计时
    // ---- 提示去重（第十一轮）----
    breakMilestone: 0,       // 本杆已提示过的单杆里程碑（50 / 100）
    maxOnNoticed: false,     // 本杆是否已提示过 “147 on”
    snookerReqNotice: '',    // 上次提示“超分/需要斯诺克”的局面签名
    snookerNotice: '',       // 上次提示“做成斯诺克”的签名
  };

  // 池球模式通过 URL 重新加载，让 constants.js 按 8/9 球桌尺寸初始化。
  if (C.REQUESTED_MODE &&
      ['classic', 'eightball', 'nineball', 'clearance', 'respottedBlack'].indexOf(C.REQUESTED_MODE) >= 0) {
    G.gameMode = C.REQUESTED_MODE;
  }

  // 启动阶段 applySeats()/resetGame() 会跑两次；那时不能写自动档，
  // 否则会把玩家上次留下的 auto 存档在"还没点 Load"之前就覆盖掉。
  let autoSaveEnabled = false;

  function bothAI() {
    return G.players[0].type === 'ai' && G.players[1].type === 'ai';
  }

  // 观战 = 双方都是 AI。整个体验层只认这一个判据：
  // 自由镜头、隐藏 UI、自动开下一局，全部挂在它上面。
  function spectate() {
    return bothAI();
  }

  // 搜索预算直接读画像（每个球员不一样）；AI 对战加速时按倍率缩减，
  // 否则每杆仍要等满 700ms，"极快"根本快不起来。
  function budgetFor(level) {
    const prof = C.ai.PROFILES[level];
    const base = prof ? (prof.budget || 0) : 0;
    if (!base) return 0;
    return Math.max(150, Math.round(base / G.aiSpeed));
  }

  // 与速度倍率联动的延时；再乘球员自己的节奏（奥沙利文 0.45 = 飞快）
  function delayFor(ms, level) {
    const pace = level ? C.ai.paceOf(level) : 1;
    return Math.max(30, Math.round(ms * pace / G.aiSpeed));
  }

  // AI 出杆节奏。宁可慢一点：这段停顿既是"思考时间"，也让玩家看清它想干什么。
  // 加 ±18% 抖动，否则每杆一样长会很机械。
  // ★ 思考停顿和搜索预算是**两笔账**，别叠太多：AI 本身要算 300~1300ms
  //   （见 ai.js 的 budget），期间 "Thinking" 是画出来的，那已经是思考时间了。
  //   这里只留一点点，免得一杆等两秒半；摆瞄准线那段（TRACE）才值得留着看。
  // 观战节奏：AI 不是机器，出杆前留出明显的观察/思考时间。
  // 两个基数都会再乘 ±随机和球员 pace；按 4× 加速时一起缩短。
  const THINK_BASE = 1600;  // 决策前的思考停顿（显示 "Thinking"）
  const TRACE_BASE = 1600;  // 决策后、出杆前：摆好瞄准线让人看清选球
  function paced(base, level) {
    const jitter = 0.82 + Math.random() * 0.36;
    return Math.max(60, Math.round(delayFor(base, level) * jitter));
  }

  const potFxQueue = [];   // 真实落袋事件队列（只给 3D 落袋动画用）

  const live = {           // 本杆的实时事件累积
    potted: [],
    firstContact: null,
    firstContactBall: null, // 本杆第一次碰到的球对象（3D 跟拍切换目标用）
    pottedByLabel: {},
    kind: '',              // 本杆的决策种类（AI 有，人类为 ''）
    onLabel: null,         // 出杆那一刻的合法目标球（人类"是否尝试进攻"的判据）
  };

  // ================================================================
  //  状态行（HUD 下方通栏，永不遮挡台呢，也不占宽度）
  // ================================================================
  // showMsg 的签名保持不变（title, sub, duration, cls）→ 11 个调用点都不用改。
  // 三代演进：
  //   ① 台面正中弹大字块 —— 观战时正好挡在黑球点上；
  //   ② 台面右侧独立一列 —— 不挡台面，但平白吃掉 300px 宽度，球台被挤窄；
  //   ③ HUD 下方一行（现在）—— 两边都不占，球台铺满整个页面宽度。
  // 左边是最新一条，右边是上一条的灰字残影（"刚才发生了什么"）。
  const STATUS_HOLD = 2200;        // 多久没新消息就把主行淡下去，表示"这条旧了"
  let msgTimer = null;             // 只有一个计时器（不再一卡一个）
  let lastPlain = '';              // 上一条的纯文本，给右侧残影用

  // 残影走纯文本：sub 里带 <em>/<br>，直接塞进 textContent 会把标记也显示出来
  function plainOf(html) {
    return String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '');
  }

  function showMsg(title, sub, duration, cls) {
    title = tr(title);
    sub = tr(sub);
    const line = dom.statusLine, main = dom.statusMain, prev = dom.statusPrev;
    if (!line || !main) return null;

    // 先让上一条沉到右边，再换主行 —— 这样两条永远同时在，读起来是连续的
    if (prev) prev.textContent = lastPlain;
    lastPlain = (title || '') + (sub ? ' · ' + plainOf(sub) : '');

    main.textContent = '';
    const b = document.createElement('b');
    b.textContent = title || '';     // 标题纯文本（与旧卡片一致）
    main.appendChild(b);
    if (sub) {
      const s = document.createElement('span');
      s.className = 's-sub';
      s.innerHTML = ' · ' + sub;     // 说明允许 <em>…</em> 高亮（与旧卡片一致）
      main.appendChild(s);
    }

    // 重置 → 重新打上，动画才会重播（同一个类名不加这步不会再触发）
    line.classList.remove('foul', 'flash');
    main.classList.remove('idle');
    if (cls === 'foul') line.classList.add('foul');
    void line.offsetWidth;           // 强制回流，动画重启
    line.classList.add('flash');

    if (msgTimer) clearTimeout(msgTimer);
    msgTimer = setTimeout(() => {
      msgTimer = null;
      main.classList.add('idle');    // 淡下去，而不是整条消失（消失会闪）
    }, duration || STATUS_HOLD);

    return main;
  }

  function clearMsgPanel() {
    if (msgTimer) { clearTimeout(msgTimer); msgTimer = null; }
    lastPlain = '';
    if (dom.statusMain) { dom.statusMain.textContent = ''; dom.statusMain.classList.remove('idle'); }
    if (dom.statusPrev) dom.statusPrev.textContent = '';
    if (dom.statusLine) dom.statusLine.classList.remove('foul', 'flash');
  }

  // 犯规：整行转红（原样式是台面上方的一个 toast，再之前是红边卡片）
  function showFoul(text) {
    showMsg(text, '', 3200, 'foul');
  }

  // ================================================================
  //  本局统计
  // ================================================================
  // 口径说明（对人类和 AI 必须同样公平，否则数据没法看）：
  //   AI 有 decide().kind（pot/safety/fallback），人类没有。
  //   所以"是否算一次进攻尝试"统一定义为：
  //     AI   = kind === 'pot'
  //     人类 = 本杆第一次接触的球正好是合法目标球（firstContact === onLabel）
  //   两者回答的是同一个问题："这一杆是不是奔着进球去的"，
  //   而且全部来自已有数据 —— 一次额外模拟都不需要。
  //   命中率 = attemptsOk / attempts（UI 上标注 "of shots that first hit the ball on"）。
  function newSeatStats() {
    return {
      shots: 0,          // 出杆数
      pots: 0,           // 进球数（不含白球）
      attempts: 0,       // 进攻尝试
      attemptsOk: 0,     // 尝试中至少进了一颗
      safeties: 0,       // 防守杆
      fallbacks: 0,      // 兜底杆
      fouls: 0,          // 犯规次数
      foulPoints: 0,     // 因己方犯规送给对手的分数
      points: 0,         // 总分
      bestBreak: 0,      // 单杆最高
      visits: 0,         // 上手次数
      visitPoints: 0,    // 手上累计得分（/visits = 每上手均分）
      visitStart: 0,     // 本次上手开始时的累计分
      snookers: 0,       // 做成的斯诺克（只有"铁桶斯诺克"这类才算）
    };
  }

  // 上手 / 下手的簿记：每上手均分必须按"一段连续上手"来切，
  // 按杆平均会被防守杆和薄碰稀释得没有意义。
  function beginVisit(p) {
    if (!G.stats || !G.stats[p]) return;
    const st = G.stats[p];
    st.visits++;
    st.visitStart = st.points;
  }

  function endVisit(p) {
    if (!G.stats || !G.stats[p]) return;
    const st = G.stats[p];
    st.visitPoints += Math.max(0, st.points - st.visitStart);
    st.visitStart = st.points;
  }

  function recordShot(verdict) {
    if (!G.stats) return;
    const p = G.currentPlayer;
    const st = G.stats[p];
    if (!st) return;

    const kind = live.kind;
    const pottedN = verdict.pottedLegal ? verdict.pottedLegal.length : 0;
    // "进攻尝试"的统一口径：AI 看 kind，人类看首触球是不是合法目标球
    const tryingPot = (kind === 'pot') ||
      (!kind && !!live.onLabel && live.firstContact === live.onLabel);

    st.shots++;
    st.pots += pottedN;
    st.points = G.scores[p];
    st.bestBreak = Math.max(st.bestBreak, G.breaks[p]);

    if (tryingPot) {
      st.attempts++;
      if (pottedN > 0) st.attemptsOk++;
    } else if (kind === 'safety') {
      st.safeties++;
      if (G.lastReason.indexOf('Tight snooker') === 0) st.snookers++;
    } else if (kind === 'fallback') {
      st.fallbacks++;
    }

    if (verdict.penalty > 0) {
      st.fouls++;
      st.foulPoints += verdict.penalty;
    }
  }

  // 每上手均分（保留一位小数）
  function visitAvg(st) {
    if (!st || !st.visits) return '—';
    return (st.visitPoints / st.visits).toFixed(1);
  }

  function publicState() {
    const p = G.currentPlayer;
    const pl = G.players && G.players[p];
    const opp = G.players && G.players[1 - p];
    const forceAt = (pl && pl.type === 'ai' && C.ai.PROFILES[pl.level] &&
      C.ai.PROFILES[pl.level].forceAfter) || 3;
    // 强制进球只对 AI 自战启用。人机对战里 AI 不需要“几杆不进就硬拼”：
    // 那会把正常的防守/试探变成非受迫进攻。人类自己决定什么时候拼。
    const forceAllowed = !!(pl && pl.type === 'ai' && opp && opp.type === 'ai');
    return {
      mode: G.gameMode,
      isRespottedBlack: G.isRespottedBlack,
      needRed: G.needRed,
      pottedRedThisTurn: G.pottedRedThisTurn,
      currentPlayer: p,
      scores: G.scores.slice(),
      opening: !!G.opening,
      negativeStreak: G.negativeStreak || 0,
      noPotStreak: (G.noPotStreak && G.noPotStreak[p]) || 0,
      forceAllowed: forceAllowed,
      forcePot: !!(forceAllowed && G.noPotStreak && G.noPotStreak[p] >= forceAt),
      poolOpen: G.poolOpen !== false,
      poolGroups: (G.poolGroups || [null, null]).slice(),
    };
  }

  // 座位显示名：人类固定 "Human"，AI 用画像名（已经全英文）
  function seatName(p) {
    if (!p) return 'Player';
    if (p.type === 'human') return t('ui.human');
    const prof = C.ai.LEVELS[p.level] || {};
    return (I && I.lang === 'zh' && prof.nameZh) ? prof.nameZh : (prof.name || 'AI');
  }

  function labelText(label) {
    if (I) return I.labelText(label);
    return C.COL_CN[label] || label;
  }

  function updateHUD() {
    const poolMode = (G.gameMode === 'eightball' || G.gameMode === 'nineball');
    document.body.classList.toggle('pool-mode', poolMode);
    document.body.classList.toggle('placing', G.state === 'placing');
    if (G.state !== 'placing') { placingKeyboardMode = false; placingMouseAnchor = null; }
    dom.p1Score.textContent = G.scores[0];
    dom.p2Score.textContent = G.scores[1];
    dom.p1Box.classList.toggle('active', G.currentPlayer === 0 && G.state !== 'over');
    dom.p2Box.classList.toggle('active', G.currentPlayer === 1 && G.state !== 'over');

    dom.p1Name.textContent = seatName(G.players[0]);
    dom.p2Name.textContent = seatName(G.players[1]);

    // 手机比分圆点：颜色 = 该座位接下来该打的球；分数写在圆点里。
    // 斯诺克两边通常同色；8 球/9 球会按各自球组/最低号球取色。
    const ballCss = (label) => {
      if (label === 'solids') return '#d9b44a';
      if (label === 'stripes') return '#4dabf7';
      if (label === 'open table') return '#cfd8e3';
      if (label === 'eight') return C.COL.eight;
      if (label === '—' || !label) return '#555';
      return C.COL[label] || '#777';
    };
    for (let p = 0; p < 2; p++) {
      const box = p === 0 ? dom.p1Box : dom.p2Box;
      const sel = p === 0 ? dom.p1Score : dom.p2Score;
      if (!box) continue;
      let label = '—';
      try {
        const st = publicState();
        st.currentPlayer = p;
        label = R.ballOn(st, G.balls).label;
      } catch (e) { /* ignore */ }
      box.style.setProperty('--ball-color', ballCss(label));
      box.classList.toggle('ball-any', label === 'any');
      const nm = seatName(G.players[p]);
      box.title = nm + ' · ' + (p === 0 ? dom.p1Score : dom.p2Score).textContent + ' · ' + label;
      box.setAttribute('aria-label', box.title);
    }

    // 摆白球时，中央按钮从 Shoot 变成 Confirm，点击等同按空格确认
    if (dom.shootBtn) {
      dom.shootBtn.textContent = G.state === 'placing' ? t('ui.confirm') : t('ui.shoot');
      dom.shootBtn.title = G.state === 'placing' ? 'Confirm cue ball position (Space)' : 'Space';
    }

    if (G.state === 'placing') {
      dom.turnLabel.textContent = t('turn.placing', { seat: G.currentPlayer + 1 });
    } else if (G.isRespottedBlack) {
      dom.turnLabel.textContent = t('turn.respotted', { seat: G.currentPlayer + 1 });
    } else if (G.gameMode === 'eightball') {
      const on = R.ballOn(publicState(), G.balls);
      dom.turnLabel.textContent = t('turn.eight', {
        seat: G.currentPlayer + 1, group: labelText(on.label),
      });
    } else if (G.gameMode === 'nineball') {
      const on = R.ballOn(publicState(), G.balls);
      dom.turnLabel.textContent = t('turn.nine', {
        seat: G.currentPlayer + 1, ball: I ? I.ballName(on.label) : on.label,
      });
    } else if (G.gameMode === 'clearance') {
      dom.turnLabel.textContent = t('turn.clearance', { seat: G.currentPlayer + 1 });
    } else {
      const on = R.ballOn(publicState(), G.balls);
      dom.turnLabel.textContent = t('turn.seatOn', {
        seat: G.currentPlayer + 1, ball: labelText(on.label),
      });
    }

    dom.breakLabel.textContent = String(G.breaks[G.currentPlayer]);
    dom.highLabel.textContent = t('ui.high', { n: G.highBreak });
    const think = G.aiThinking
      ? t('ui.thinking')
      : (G.paused && G.aiVs !== 'off' ? t('ui.paused') : '');
    dom.thinkLabel.textContent = think;
    dom.thinkLabel.style.opacity = think ? '1' : '0';

    updateBallCount();
  }

  function onHint(label) {
    return `<div class="bc-hint" data-prefix="${t('ui.ballOn')}">${label}</div>`;
  }

  function updateBallCount() {
    if (G.isRespottedBlack) {
      dom.ballCount.innerHTML =
        '<div class="ball-count-group"><span class="ball-count-label" style="color:#ffd93d;">&#9679;</span>'
        + `<span class="ball-count-num" style="color:#ffd93d;">${t('ui.respotted')}</span></div>`
        + onHint(I ? I.ballName('black') : 'Black');
      return;
    }
    const on = R.ballOn(publicState(), G.balls);
    if (G.gameMode === 'nineball') {
      const on = R.ballOn(publicState(), G.balls);
      const left = G.balls.filter(b => C.POOL_NINE.indexOf(b.label) >= 0 && b.isOnTable()).length;
      dom.ballCount.innerHTML =
        `<div class="ball-count-group"><span class="ball-count-label">${t('ui.on')}</span>`
        + `<span class="ball-count-num">${C.COL_CN[on.label] || '—'}</span>`
        + `<span class="ball-count-sep">|</span><span class="ball-count-label">${t('ui.ballsLeft')}</span>`
        + `<span class="ball-count-num">${left}</span></div>`
        + onHint(`${C.COL_CN[on.label] || '—'} · ${t('ui.lowestFirst')}`);
      return;
    }
    if (G.gameMode === 'eightball') {
      const group = G.poolGroups && G.poolGroups[G.currentPlayer];
      const set = group === 'stripes' ? C.POOL_STRIPES : C.POOL_SOLIDS;
      const left = group ? set.filter(l => G.balls.some(b => b.label === l && b.isOnTable())).length : 0;
      const eight = G.balls.some(b => b.label === 'eight' && b.isOnTable()) ? 1 : 0;
      dom.ballCount.innerHTML =
        `<div class="ball-count-group"><span class="ball-count-label">${group ? (group === 'solids' ? t('ui.solids') : t('ui.stripes')) : t('ui.openTable')}</span>`
        + `<span class="ball-count-num">${group ? left : '—'}</span>`
        + `<span class="ball-count-sep">|</span><span class="ball-count-label">${t('ui.eight')}</span>`
        + `<span class="ball-count-num">${eight}</span></div>`
        + onHint(labelText(on.label));
      return;
    }
    const colorLabels = C.COL_ORDER;
    let html = '<div class="ball-count-group">';

    if (G.gameMode === 'clearance') {
      html += `<span class="ball-count-label" style="color:#2ed573;">${t('ui.clearance')}</span>`;
    } else {
      const reds = G.balls.filter(b => b.label === 'red' && b.isOnTable()).length;
      html += `<span class="ball-count-label">${t('ui.reds')}</span>`
        + `<div class="ball-count-item"><span class="ball-count-dot" style="background:${C.COL.red}"></span>`
        + `<span class="ball-count-num">${reds}</span></div>`;
    }

    for (const label of colorLabels) {
      const n = G.balls.filter(b => b.label === label && b.isOnTable()).length;
      if (n > 0) {
        html += '<span class="ball-count-sep">|</span>'
          + `<div class="ball-count-item"><span class="ball-count-dot" style="background:${C.COL[label]}"></span>`
          + `<span class="ball-count-num">${n}</span></div>`;
      }
    }
    html += '</div>';
    html += onHint(labelText(on.label));
    dom.ballCount.innerHTML = html;
  }

  // ================================================================
  //  球员对话
  //
  //  台词数据在 chatter.js，这里只负责"什么时候说、谁说"。
  //  节奏：全局至少隔 18 秒；催促 60 秒最多一次；闲聊 120 秒最多一次。
  // ================================================================
  let chatterHideTimer = null;
  let lastChatterAt = -1e9;
  let lastHurryAt = -1e9;
  let lastIdleAt = -1e9;
  let lastHumanInput = performance.now();

  function aiOpponentSeat(p) {
    const o = 1 - p;
    return G.players[o] && G.players[o].type === 'ai' ? o : -1;
  }

  function say(seat, category, ctx) {
    if (!C.chatter || !G.players[seat]) return false;
    if (G.players[seat].type !== 'ai') return false;
    const nw = performance.now();
    if (nw - lastChatterAt < 18000) return false;
    const level = G.players[seat].level || 'master';
    const text = C.chatter.pick(level, category, ctx || {});
    if (!text) return false;

    dom.chatterName.textContent = seatName(G.players[seat]);
    dom.chatterText.textContent = text;
    dom.chatterBox.hidden = false;
    requestAnimationFrame(() => dom.chatterBox.classList.add('show'));
    if (chatterHideTimer) clearTimeout(chatterHideTimer);
    chatterHideTimer = setTimeout(() => {
      dom.chatterBox.classList.remove('show');
      chatterHideTimer = setTimeout(() => { dom.chatterBox.hidden = true; }, 260);
    }, 5500);
    lastChatterAt = nw;
    return true;
  }

  function chatterAfterShot(verdict, p) {
    if (!C.chatter) return;
    const shooter = seatName(G.players[p]);
    const shooterAI = G.players[p].type === 'ai';
    const opponent = aiOpponentSeat(p);

    if (verdict.gameOver) return;         // 结算弹窗会盖住对话

    // 犯规：对手 AI 反应；没有 AI 对手时，AI 自己嘀咕一句
    if (verdict.penalty > 0 || (verdict.legal === false && verdict.foulReason)) {
      if (opponent >= 0) say(opponent, 'foul', { opponent: shooter });
      else if (shooterAI) say(p, 'selfFoul', { opponent: shooter });
      return;
    }

    // 得分：按单杆高度选语气
    if (verdict.points > 0) {
      const brk = G.breaks[p] || verdict.points;
      if (brk >= 147) {
        if (opponent >= 0) say(opponent, 'max', { opponent: shooter, break: brk });
        else if (shooterAI) say(p, 'selfMax', { opponent: shooter, break: brk });
      } else if (brk >= 100) {
        if (opponent >= 0) say(opponent, 'century', { opponent: shooter, break: brk });
        else if (shooterAI) say(p, 'selfPot', { opponent: shooter, break: brk });
      } else if (brk >= 50) {
        if (opponent >= 0 && Math.random() < 0.25) say(opponent, 'praise', { opponent: shooter });
        else if (shooterAI && Math.random() < 0.12) say(p, 'selfPot', {});
      } else if (Math.random() < 0.06) {
        if (opponent >= 0) say(opponent, 'praise', { opponent: shooter });
        else if (shooterAI && Math.random() < 0.5) say(p, 'selfPot', {});
      }
      return;
    }

    // 没进球：人类打丢时对手偶尔补一句；AI 没有 AI 对手时自己嘀咕
    if (Math.random() < 0.10) {
      if (opponent >= 0) say(opponent, 'miss', { opponent: shooter });
      else if (shooterAI) say(p, 'selfMiss', { opponent: shooter });
    }
  }

  // 人类长时间不击球 → 对手催促 / 闲聊
  document.addEventListener('pointerdown', () => { lastHumanInput = performance.now(); }, true);
  document.addEventListener('keydown', () => { lastHumanInput = performance.now(); }, true);
  setInterval(() => {
    const nw = performance.now();

    // 兜底：气泡的隐藏计时器若被意外打断，超过 6.5s 也强制收掉。
    if (dom.chatterBox && !dom.chatterBox.hidden &&
        nw - lastChatterAt > 6500) {
      dom.chatterBox.classList.remove('show');
      dom.chatterBox.hidden = true;
      if (chatterHideTimer) { clearTimeout(chatterHideTimer); chatterHideTimer = null; }
    }

    if (!G || G.paused || G.summaryOpen || G.state === 'moving' || G.state === 'stroking') return;

    if (spectate()) {
      if (nw - lastIdleAt > 120000 && Math.random() < 0.35) {
        const seat = Math.random() < 0.5 ? 0 : 1;
        if (say(seat, 'idle', {})) lastIdleAt = nw;
      }
      return;
    }

    if (!humanTurn()) return;
    if (nw - lastHumanInput > 25000 && nw - lastHurryAt > 60000) {
      const opp = aiOpponentSeat(G.currentPlayer);
      if (opp >= 0 && say(opp, 'hurry', { opponent: seatName(G.players[G.currentPlayer]) })) {
        lastHurryAt = nw;
      }
    } else if (nw - lastHumanInput > 60000 && nw - lastIdleAt > 120000) {
      const opp = aiOpponentSeat(G.currentPlayer);
      if (opp >= 0 && say(opp, 'idle', {})) lastIdleAt = nw;
    }
  }, 4500);

  // ================================================================
  //  教学模式（单课练习）
  // ================================================================
  const TUT_DONE_KEY = 'snk.tutorial.done';
  let tutorialMenuWasPaused = false;
  let tutorialNextTimer = null;

  function tutText(o) {
    return C.tutorial ? C.tutorial.txt(o) : ((o && o.en) || '');
  }
  function tutLesson() {
    return G.tutorial && C.tutorial ? C.tutorial.byId(G.tutorial.id) : null;
  }
  function tutStep() {
    const lesson = tutLesson();
    return lesson ? lesson.steps[G.tutorial.stepIndex] : null;
  }
  function tutDoneList() {
    try {
      const raw = localStorage.getItem(TUT_DONE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function tutMarkDone(id) {
    try {
      const arr = tutDoneList();
      if (arr.indexOf(id) < 0) arr.push(id);
      localStorage.setItem(TUT_DONE_KEY, JSON.stringify(arr));
    } catch (e) { /* ignore */ }
  }
  function tutStepLabel() {
    const lesson = tutLesson();
    if (!lesson) return '';
    return t('tut.step', {
      n: G.tutorial.stepIndex + 1,
      total: lesson.steps.length,
    });
  }

  function updateTutorialHud() {
    if (!dom.tutorialHud) return;
    const lesson = tutLesson();
    const step = tutStep();
    const active = !!(G.tutorial && lesson && step);
    if (dom.statusMain && !G.plan) dom.statusMain.hidden = active;
    if (dom.statusPrev && !G.plan) dom.statusPrev.hidden = active;
    if (!active) {
      dom.tutorialHud.hidden = true;
      return;
    }
    dom.tutorialHud.hidden = false;
    dom.tutStep.textContent = tutStepLabel();
    dom.tutName.textContent = tutText(step.title);
    dom.tutGoal.textContent = tutText(step.goal);
    if (dom.tutCoachLine) {
      dom.tutCoachLine.textContent = tutText(step.focus || step.tip || '');
    }
    if (dom.tutCoach) {
      dom.tutCoach.hidden = !step.coach;
      dom.tutCoach.textContent = t('tut.coach');
    }
    if (dom.tutDemo) {
      dom.tutDemo.hidden = !step.demo;
      dom.tutDemo.textContent = t('tut.demo');
    }
    dom.tutRetry.textContent = t('tut.retry');
    dom.tutMenuBtn.textContent = t('tut.lessons');
    dom.tutExitBtn.textContent = t('tut.exit');
  }

  function renderTutorialGrid() {
    if (!dom.tutorialGrid || !C.tutorial) return;
    const done = tutDoneList();
    dom.tutorialGrid.textContent = '';
    for (const lesson of C.tutorial.lessons) {
      const card = document.createElement('button');
      card.className = 'tut-card' + (done.indexOf(lesson.id) >= 0 ? ' done' : '');
      card.type = 'button';
      const top = document.createElement('div');
      top.className = 'tut-card-top';
      const num = document.createElement('span');
      num.className = 'tut-num';
      num.textContent = done.indexOf(lesson.id) >= 0 ? '✓' : lesson.icon;
      const title = document.createElement('span');
      title.className = 'tut-card-title';
      title.textContent = tutText(lesson.title);
      const check = document.createElement('span');
      check.className = 'tut-check';
      check.textContent = done.indexOf(lesson.id) >= 0 ? '✓' : '';
      top.appendChild(num); top.appendChild(title); top.appendChild(check);
      const desc = document.createElement('div');
      desc.className = 'tut-card-desc';
      desc.textContent = tutText(lesson.intro);
      card.appendChild(top); card.appendChild(desc);
      card.addEventListener('click', () => startTutorial(lesson.id, 0));
      dom.tutorialGrid.appendChild(card);
    }
    if (dom.tutKicker) dom.tutKicker.textContent = t('tut.kicker');
    if (dom.tutTitle) dom.tutTitle.textContent = t('tut.title');
    if (dom.tutNote) {
      dom.tutNote.textContent = done.length >= C.tutorial.lessons.length
        ? t('tut.allDone') : t('tut.note');
    }
  }

  function openTutorialMenu() {
    if (!C.tutorial) return;
    if (G.plan) exitPlanner();
    clearTimeout(tutorialNextTimer);
    if (C.TABLE_MODE !== 'snooker') {
      location.href = location.pathname + '?mode=classic&tutorial=1';
      return;
    }
    if (G.state === 'moving' || G.state === 'stroking') {
      showMsg(t('tut.wait'), '', 1600);
      return;
    }
    if (G.tutorial) G.tutorial.waiting = true;
    tutorialMenuWasPaused = G.paused;
    G.paused = true;
    updatePauseBtn();
    renderTutorialGrid();
    dom.tutorialOverlay.hidden = false;
  }

  function closeTutorialMenu() {
    dom.tutorialOverlay.hidden = true;
    if (G.tutorial) {
      loadTutorialStep(G.tutorial.stepIndex);
    } else {
      G.paused = tutorialMenuWasPaused;
      updatePauseBtn();
      if (!G.paused) maybeScheduleAI();
    }
  }

  function clearTutorialResult() {
    if (dom.tutorialResult) dom.tutorialResult.hidden = true;
  }

  function startTutorial(id, stepIndex) {
    if (!C.tutorial) return;
    if (G.plan) exitPlanner();
    if (C.TABLE_MODE !== 'snooker') {
      location.href = location.pathname + '?mode=classic&tutorial=1';
      return;
    }
    const lesson = C.tutorial.byId(id);
    if (!lesson) return;
    dom.tutorialOverlay.hidden = true;
    clearTutorialResult();
    closeTutorialCoach();
    clearTimeout(tutorialNextTimer);
    G.tutorial = {
      id: id,
      stepIndex: C.clamp(stepIndex | 0, 0, lesson.steps.length - 1),
      waiting: false,
      demo: false,
      zone: null,
    };
    G.chalks = [];
    G.players = [
      { type: 'human', level: 'master' },
      { type: 'human', level: 'master' },
    ];
    G.currentPlayer = 0;
    G.gameMode = 'classic';
    if (dom.modeSelect) dom.modeSelect.value = 'classic';
    G.scores = [0, 0];
    G.breaks = [0, 0];
    G.highBreak = 0;
    G.stats = [newSeatStats(), newSeatStats()];
    G.paused = false;
    G.aiThinking = false;
    G.aiToken++;
    G.pendingKind = '';
    updatePauseBtn();
    loadTutorialStep(G.tutorial.stepIndex);
  }

  function loadTutorialStep(index) {
    clearTimeout(tutorialNextTimer);
    const lesson = tutLesson();
    if (!lesson) return;
    if (!G.tutorial) return;
    const idx = C.clamp(index | 0, 0, lesson.steps.length - 1);
    const step = lesson.steps[idx];
    const spec = step.setup(C);
    if (!spec) return;

    G.tutorial.stepIndex = idx;
    G.tutorial.waiting = false;
    G.tutorial.demo = false;
    G.tutorial.zone = spec.zone || null;

    G.balls = [];
    G.cueBall = new C.Ball(spec.cue.x, spec.cue.y, 'white');
    G.balls.push(G.cueBall);
    for (const b of (spec.balls || [])) {
      G.balls.push(new C.Ball(b.x, b.y, b.label));
    }
    G.tutorial.startBalls = G.balls.map(b => ({ label: b.label, x: b.x, y: b.y }));

    G.state = 'aim';
    G.paused = false;
    updatePauseBtn();
    G.aimAngle = Number.isFinite(spec.aimAngle) ? spec.aimAngle : 0;
    G.aimLocked = false;
    document.body.classList.remove('aim-locked');
    G.power = Number.isFinite(spec.power) ? spec.power : 14;
    G.spinX = Number.isFinite(spec.spinX) ? spec.spinX : 0;
    G.spinY = Number.isFinite(spec.spinY) ? spec.spinY : 0;
    G.pitchDeg = Number.isFinite(spec.pitchDeg) ? spec.pitchDeg : 0;
    G.guideMode = Number.isFinite(spec.guideMode) ? spec.guideMode : 4;
    if (dom.guideSelect) dom.guideSelect.value = String(G.guideMode);
    G.opening = false;
    G.cueInHand = false;
    G.isRespottedBlack = false;
    G.needRed = true;
    G.pottedRedThisTurn = false;
    G.poolOpen = true;
    G.poolGroups = [null, null];
    G.negativeStreak = 0;
    G.noPotStreak = [0, 0];
    G.forceNotice = [0, 0];
    G.cueClear = null;
    G.trail = [];
    G.trailTime = 0;
    G.shotStartCue = null;
    G.ballsVersion++;
    live.potted = []; live.firstContact = null; live.firstContactBall = null;
    live.pottedByLabel = {}; live.kind = ''; live.onLabel = null;

    updatePowerDisplay();
    updateHUD();
    updateBallCount();
    updateTutorialHud();
    clearTutorialResult();
    closeTutorialCoach();
    lastPlain = '';
    if (dom.statusPrev) dom.statusPrev.textContent = '';
    showMsg(tutText(step.title), tutText(step.tip), 5200);
    if (SNK.bgm) SNK.bgm.duck(false);
  }

  function renderTutorialCoach() {
    const lesson = tutLesson();
    const step = tutStep();
    if (!lesson || !step || !step.coach || !dom.tutCoachBody) return;
    dom.tutCoachKicker.textContent = t('tut.coach');
    dom.tutCoachTitle.textContent = tutText(step.title);
    dom.tutCoachBody.textContent = '';
    const paras = tutText(step.coach).split('\n');
    for (const para of paras) {
      if (!para) continue;
      const p = document.createElement('p');
      p.textContent = para;
      dom.tutCoachBody.appendChild(p);
    }
    if (dom.tutCoachDemo) {
      dom.tutCoachDemo.hidden = !step.demo;
      dom.tutCoachDemo.textContent = t('tut.demo');
    }
    if (dom.tutCoachOk) dom.tutCoachOk.textContent = t('tut.close');
  }

  function openTutorialCoach() {
    if (!G.tutorial) return;
    if (G.state === 'moving' || G.state === 'stroking') {
      showMsg(t('tut.wait'), '', 1200);
      return;
    }
    renderTutorialCoach();
    if (dom.tutorialCoach) dom.tutorialCoach.hidden = false;
  }

  function closeTutorialCoach() {
    if (dom.tutorialCoach) dom.tutorialCoach.hidden = true;
  }

  function runTutorialDemo() {
    if (!G.tutorial || G.tutorial.waiting) return;
    if (G.state !== 'aim' && G.state !== 'powering') return;
    const step = tutStep();
    if (!step || !step.demo) return;
    const d = typeof step.demo === 'function' ? step.demo(C) : step.demo;
    if (!d) return;
    clearTutorialResult();
    clearTimeout(tutorialNextTimer);
    G.aimAngle = Number.isFinite(d.angle) ? d.angle : G.aimAngle;
    G.power = Number.isFinite(d.power) ? d.power : G.power;
    G.spinX = Number.isFinite(d.spinX) ? d.spinX : 0;
    G.spinY = Number.isFinite(d.spinY) ? d.spinY : 0;
    G.pitchDeg = Number.isFinite(d.pitchDeg) ? d.pitchDeg : 0;
    updatePowerDisplay();
    G.tutorial.demo = true;
    G.tutorial.waiting = false;
    shoot();
    if (G.tutorial) {
      if (G.state === 'aim') {
        // 出杆被拒（例如力度异常）：恢复可操作
        G.tutorial.demo = false;
        G.tutorial.waiting = false;
      } else {
        G.tutorial.waiting = true;
      }
    }
  }

  function tutorialOnSettled() {
    const lesson = tutLesson();
    const step = tutStep();
    if (!lesson || !step) return;
    if (G.tutorial.demo) {
      G.tutorial.demo = false;
      G.tutorial.waiting = true;
      G.state = 'aim';
      updateHUD();
      showMsg(t('tut.demoDone'), t('tut.demoDoneSub'), 2200);
      clearTimeout(tutorialNextTimer);
      tutorialNextTimer = setTimeout(() => {
        if (G.tutorial) loadTutorialStep(G.tutorial.stepIndex);
      }, 2600);
      return;
    }
    const ctx = {
      potted: live.potted.slice(),
      firstContact: live.firstContact,
      cue: G.cueBall,
      balls: G.balls,
      startBalls: G.tutorial.startBalls,
      startCue: G.shotStartCue,
      zone: G.tutorial.zone,
    };
    let result;
    try { result = step.check(ctx, C) || { pass: false }; }
    catch (e) { result = { pass: false, msg: { en: 'Check failed.', zh: '判定出错。' } }; }

    G.state = 'aim';
    G.tutorial.waiting = true;
    updateHUD();

    if (result.pass) {
      if (G.tutorial.stepIndex < lesson.steps.length - 1) {
        const next = G.tutorial.stepIndex + 1;
        showMsg(t('tut.stepClear'), tutText(result.msg), 1800);
        clearTimeout(tutorialNextTimer);
        tutorialNextTimer = setTimeout(() => {
          if (G.tutorial && G.tutorial.id === lesson.id && G.tutorial.stepIndex === next - 1) {
            loadTutorialStep(next);
          }
        }, 1100);
      } else {
        tutMarkDone(lesson.id);
        showTutorialResult(true, tutText(result.msg));
      }
    } else {
      showTutorialResult(false, tutText(result.msg));
    }
  }

  function showTutorialResult(pass, text) {
    const lesson = tutLesson();
    if (!lesson) return;
    G.tutorial.waiting = true;
    if (dom.tutorialResult) {
      dom.tutorialResult.hidden = false;
      dom.tutorialResult.classList.toggle('fail', !pass);
      dom.tutResultMark.textContent = pass ? '✓' : '×';
      dom.tutResultTitle.textContent = pass ? t('tut.pass') : t('tut.fail');
      dom.tutResultText.textContent = text || '';
      dom.tutRetryBtn.textContent = t('tut.retry');
      dom.tutNextBtn.textContent = t('tut.next');
      dom.tutLessonsBtn.textContent = t('tut.lessons');
      const idx = C.tutorial.lessons.indexOf(lesson);
      dom.tutNextBtn.hidden = !pass || idx >= C.tutorial.lessons.length - 1;
    }
    updateTutorialHud();
  }

  function retryTutorialStep() {
    if (!G.tutorial) return;
    clearTutorialResult();
    loadTutorialStep(G.tutorial.stepIndex);
  }

  function nextTutorialLesson() {
    const lesson = tutLesson();
    if (!lesson) return;
    const idx = C.tutorial.lessons.indexOf(lesson);
    const next = C.tutorial.lessons[idx + 1];
    if (next) startTutorial(next.id, 0);
    else openTutorialMenu();
  }

  function exitTutorial() {
    clearTimeout(tutorialNextTimer);
    G.tutorial = null;
    dom.tutorialHud.hidden = true;
    dom.tutorialOverlay.hidden = true;
    clearTutorialResult();
    closeTutorialCoach();
    applySeats();          // 恢复座位下拉里的正常对手，并重开一局
  }

  // ================================================================
  //  三点规划：先撞谁 → 目标球去哪 → 白球停哪
  // ================================================================
  function plannerSpinText(shot) {
    return tr(RENDER.spinText(shot.spinX || 0, shot.spinY || 0));
  }

  function updatePlannerHud() {
    if (!dom.plannerHud) return;
    const p = G.plan;
    if (dom.statusMain) dom.statusMain.hidden = !!p || !!G.tutorial;
    if (dom.statusPrev) dom.statusPrev.hidden = !!p || !!G.tutorial;
    if (!p) {
      dom.plannerHud.hidden = true;
      return;
    }
    dom.plannerHud.hidden = false;
    dom.planTitle.textContent = t('plan.title');
    const stage = p.stage;
    dom.planStep.textContent = t(stage === 0 ? 'plan.step0' : stage === 1 ? 'plan.step1' : stage === 2 ? 'plan.step2' : 'plan.step3');
    dom.planHint.textContent = t(stage === 0 ? 'plan.hint0' : stage === 1 ? 'plan.hint1' : stage === 2 ? 'plan.hint2' : 'plan.hint3');
    dom.planApply.textContent = t('plan.apply');
    dom.planClear.textContent = t('plan.clear');
    dom.planExit.textContent = t('plan.exit');
    dom.planApply.hidden = !p.solution;
    if (p.busy) {
      dom.planResult.textContent = t('plan.solving');
    } else if (p.solution && p.solution.ok) {
      dom.planResult.textContent = t('plan.result', {
        pct: Math.round(p.solution.shot.power / C.MAX_POWER * 100),
        spin: plannerSpinText(p.solution.shot),
        obj: Math.round(p.solution.objErr),
        cue: Math.round(p.solution.cueErr),
      });
    } else if (p.error) {
      dom.planResult.textContent = t('plan.no', { error: p.error });
    } else {
      dom.planResult.textContent = '';
    }
  }

  function startPlanner() {
    if (!C.planner) return;
    if (G.tutorial) {
      showMsg(t('plan.title'), t('plan.noTutorial'), 1800);
      return;
    }
    if (!humanTurn() || G.state !== 'aim' || !G.cueBall || !G.cueBall.isOnTable()) {
      showMsg(t('plan.title'), t('plan.needAim'), 1800);
      return;
    }
    G.plan = {
      stage: 0, targetIndex: -1,
      objPoint: null, cuePoint: null,
      solution: null, busy: false, error: '',
    };
    G.aimLocked = false;
    document.body.classList.remove('aim-locked');
    updatePlannerHud();
    showMsg(t('plan.title'), t('plan.enter'), 3200);
  }

  function exitPlanner() {
    G.plan = null;
    updatePlannerHud();
  }

  function clearPlanner() {
    if (!G.plan) return;
    G.plan.stage = 0;
    G.plan.targetIndex = -1;
    G.plan.objPoint = null;
    G.plan.cuePoint = null;
    G.plan.solution = null;
    G.plan.busy = false;
    G.plan.error = '';
    updatePlannerHud();
  }

  function plannerPickBall(x, y) {
    let best = -1, bestD = C.BALL_R * 1.7;
    for (let i = 0; i < G.balls.length; i++) {
      const b = G.balls[i];
      if (!b.isOnTable() || b === G.cueBall) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function handlePlannerClick(x, y) {
    const p = G.plan;
    if (!p || p.busy) return;
    if (p.stage === 0) {
      const idx = plannerPickBall(x, y);
      if (idx < 0) {
        p.error = t('plan.badBall');
        updatePlannerHud();
        setTimeout(() => {
          if (G.plan === p && p.stage === 0) { p.error = ''; updatePlannerHud(); }
        }, 1400);
        return;
      }
      p.error = '';
      p.targetIndex = idx;
      p.stage = 1;
      updatePlannerHud();
      return;
    }
    if (p.stage === 1) {
      p.objPoint = { x: x, y: y };
      p.stage = 2;
      updatePlannerHud();
      return;
    }
    if (p.stage === 2) {
      p.cuePoint = { x: x, y: y };
      p.stage = 3;
      solvePlanner();
    }
  }

  function solvePlanner() {
    const p = G.plan;
    if (!p || p.targetIndex < 0 || !p.objPoint || !p.cuePoint) return;
    p.busy = true;
    p.solution = null;
    p.error = '';
    updatePlannerHud();
    const snapshot = {
      plan: p,
      targetIndex: p.targetIndex,
      objPoint: p.objPoint,
      cuePoint: p.cuePoint,
      data: G.balls.map(b => ({
        label: b.label, x: b.x, y: b.y,
        active: b.active !== false, potted: !!b.potted,
      })),
    };
    setTimeout(() => {
      if (G.plan !== snapshot.plan) return;
      let res;
      try {
        res = C.planner.solve(snapshot.data, snapshot.targetIndex, snapshot.objPoint, snapshot.cuePoint);
      } catch (e) {
        res = { ok: false, error: String(e && e.message || e) };
      }
      if (G.plan !== snapshot.plan) return;
      G.plan.busy = false;
      if (res && res.ok) G.plan.solution = res;
      else G.plan.error = (res && res.error) || 'unknown';
      updatePlannerHud();
    }, 60);
  }

  function applyPlannerSolution() {
    const p = G.plan;
    if (!p || !p.solution || !p.solution.ok) return;
    const s = p.solution;
    G.aimAngle = s.shot.angle;
    G.power = s.shot.power;
    G.spinX = s.shot.spinX || 0;
    G.spinY = s.shot.spinY || 0;
    G.pitchDeg = 0;
    G.guideMode = 4;
    if (dom.guideSelect) dom.guideSelect.value = '4';
    const pct = Math.round(G.power / C.MAX_POWER * 100);
    const spin = plannerSpinText(s.shot);
    exitPlanner();
    // 方案确认后把方向冻住：鼠标移动不再改线，点一下台面才解锁。
    setAimLock(true);
    updatePowerDisplay();
    updateHUD();
    renderSpinPad();
    showMsg(t('plan.title'), t('plan.applied', { pct: pct, spin: spin }), 3200);
  }

  function drawPlanOverlay(ctx) {
    const p = G.plan;
    if (!p) return;
    ctx.save();
    ctx.lineWidth = 2;
    if (p.targetIndex >= 0 && G.balls[p.targetIndex]) {
      const tgt = G.balls[p.targetIndex];
      ctx.strokeStyle = 'rgba(255,217,61,0.9)';
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(tgt.x, tgt.y, C.BALL_R + 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    const mark = (pt, color, label) => {
      if (!pt) return;
      ctx.strokeStyle = color;
      ctx.fillStyle = color.replace('0.9', '0.12');
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 20, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, pt.x, pt.y);
    };
    mark(p.objPoint, 'rgba(255,107,125,0.9)', '2');
    mark(p.cuePoint, 'rgba(110,210,255,0.9)', '3');
    if (p.solution && p.solution.ok) {
      const line = (path, color) => {
        if (!path || path.length < 2) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(path[0].x, path[0].y);
        for (let i = 1; i < path.length; i++) ctx.lineTo(path[i].x, path[i].y);
        ctx.stroke();
      };
      line(p.solution.cuePath, 'rgba(110,210,255,0.85)');
      line(p.solution.targetPath, 'rgba(255,217,61,0.85)');
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // ================================================================
  //  开局 / 复位
  // ================================================================
  function initBalls() {
    G.balls = [];

    if (G.gameMode === 'clearance') {
      G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
      G.balls.push(G.cueBall);
      for (const label of C.COL_ORDER) {
        const pos = C.getColorPos(label);
        if (pos) G.balls.push(new C.Ball(pos.x, pos.y, label));
      }
      return;
    }
    if (G.gameMode === 'respottedBlack') {
      G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
      G.balls.push(G.cueBall);
      G.balls.push(new C.Ball(C.BLACK_X, C.CY2, 'black'));
      return;
    }
    if (G.gameMode === 'nineball') {
      G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
      G.balls.push(G.cueBall);
      const rack = [
        ['b1'],
        ['b2', 'b3'],
        ['b4', 'b9', 'b5'],
        ['b6', 'b7'],
        ['b8'],
      ];
      const apexX = C.PINK_X + C.BALL_D + 1;
      const rowStep = Math.round(Math.sqrt(3) / 2 * C.BALL_D * 100) / 100;
      for (let row = 0; row < rack.length; row++) {
        const rx = apexX + row * rowStep;
        for (let col = 0; col < rack[row].length; col++) {
          const py = C.CY2 + (col - (rack[row].length - 1) / 2) * C.BALL_D;
          G.balls.push(new C.Ball(rx, py, rack[row][col]));
        }
      }
      return;
    }
    if (G.gameMode === 'eightball') {
      G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
      G.balls.push(G.cueBall);
      const rack = [
        ['s1'],
        ['t1', 's2'],
        ['s3', 'eight', 't2'],
        ['t3', 's4', 't4', 's5'],
        ['s6', 't5', 's7', 't6', 't7'],
      ];
      const apexX = C.PINK_X + C.BALL_D + 1;
      const rowStep = Math.round(Math.sqrt(3) / 2 * C.BALL_D * 100) / 100;
      for (let row = 0; row < rack.length; row++) {
        const rx = apexX + row * rowStep;
        for (let col = 0; col < rack[row].length; col++) {
          const py = C.CY2 + (col - (rack[row].length - 1) / 2) * C.BALL_D;
          G.balls.push(new C.Ball(rx, py, rack[row][col]));
        }
      }
      G.poolOpen = true;
      G.poolGroups = [null, null];
      return;
    }

    // 经典：15 红三角 + 6 彩 + 白球
    G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
    G.balls.push(G.cueBall);

    const apexX = C.PINK_X + C.BALL_D + 1;
    const rowStep = Math.round(Math.sqrt(3) / 2 * C.BALL_D * 100) / 100;
    for (let row = 0; row < 5; row++) {
      const rx = apexX + row * rowStep;
      for (let col = 0; col <= row; col++) {
        const py = C.CY2 + (col - row / 2) * C.BALL_D;
        G.balls.push(new C.Ball(rx, py, 'red'));
      }
    }
    for (const label of C.COL_ORDER) {
      const pos = C.getColorPos(label);
      if (pos) G.balls.push(new C.Ball(pos.x, pos.y, label));
    }
  }

  function resetAimToDefault() {
    if (G.cueBall && G.cueBall.isOnTable()) G.aimAngle = -Math.PI / 8;
    setAimLock(false, true);          // 新一杆/换人一律回到"跟着鼠标"，不留上一杆的锁定
  }

  function resetGame() {
    // 从教学里点 Restart / 正常开局：把教学 UI 一并收掉
    if (G.tutorial) {
      G.tutorial = null;
      clearTimeout(tutorialNextTimer);
      if (dom.tutorialHud) dom.tutorialHud.hidden = true;
      if (dom.tutorialOverlay) dom.tutorialOverlay.hidden = true;
      clearTutorialResult();
      closeTutorialCoach();
      // 教学把两位都临时设成 human；Restart 时必须按座位下拉恢复
      G.players[0] = makePlayer(seatVal(dom.seatASelect, 'human'));
      G.players[1] = makePlayer(seatVal(dom.seatBSelect, 'master'));
      G.aiVs = bothAI() ? 'on' : 'off';
      G.paused = false;
      updatePauseBtn();
    }
    G.preShot = null;
    G.preShotSnookered = false;
    G.replayCandidate = null;
    G.replayPromptOpen = false;
    G.plan = null;
    if (G.fpView) G.fpObserve = false;
    if (dom.replayOverlay) dom.replayOverlay.hidden = true;
    if (dom.plannerHud) dom.plannerHud.hidden = true;
    G.scores = [0, 0];
    G.breaks = [0, 0];
    G.frameStartedAt = Date.now();
    G.boardOffer = null;
    G.boardOpen = false;
    if (dom.boardOverlay) { dom.boardOverlay.hidden = true; dom.boardOverlay.classList.remove('show'); }
    G.currentPlayer = 0;
    G.state = 'aim';
    G.power = 0;
    G.spinX = 0; G.spinY = 0;
    G.pitchDeg = 0;
    G.stroke = null;
    physAccMs = 0;
    G.needRed = (G.gameMode === 'classic');
    G.pottedRedThisTurn = false;
    G.isRespottedBlack = (G.gameMode === 'respottedBlack');
    G.opening = (G.gameMode === 'classic' || G.gameMode === 'eightball' || G.gameMode === 'nineball');
    G.cueInHand = false;
    G.negativeStreak = 0;
    G.negativeNotice = 0;
    G.noPotStreak = [0, 0];
    G.forceNotice = [0, 0];
    G.shotStartCue = null;
    G.poolOpen = true;
    G.poolGroups = [null, null];
    G.trail = [];
    G.trailTime = 0;
    G.aiThinking = false;
    G.aiToken++;
    G.draggingCueBall = false;
    G.pendingKind = '';
    G.breakMilestone = 0;
    G.maxOnNoticed = false;
    G.snookerReqNotice = '';
    G.snookerNotice = '';
    G.cueBlockNotice = '';
    live.potted = []; live.firstContact = null; live.firstContactBall = null;
    live.pottedByLabel = {};
    live.kind = ''; live.onLabel = null;

    updatePowerDisplay();
    dom.powerWrap.classList.remove('show');
    clearMsgPanel();
    hideSummary();
    // 每开一局都回到俯视位 —— "进入对战默认是俯视图"就是靠这一行保证的。
    // （观战时的斜视巡游是"闲置够久"才自动发生的，跟开局无关。）
    setOrbitView(false);
    if (R3D && R3D.resetView) R3D.resetView();
    if (SNK.bgm) SNK.bgm.duck(false);
    clearTimeout(G.restartTimer);
    G.restartTimer = null;

    // 统计是**整局**口径：抢黑由 startRespottedBlack() 单独开，不重置这里
    G.stats = [newSeatStats(), newSeatStats()];
    beginVisit(0);

    initBalls();
    resetChalks();
    // 每局重新布置休闲区：桌子/椅子/酒杯/酒瓶/烟灰缸等在允许范围内随机
    if (R3D && R3D.redealDecor) R3D.redealDecor();
    if (G.gameMode === 'classic') C.separateBalls(G.balls);
    G.ballsVersion++;
    potFxQueue.length = 0;
    resetAimToDefault();

    if (G.gameMode === 'eightball') {
      showMsg('8-Ball', 'Open table · pot any colour to choose solids or stripes, then the 8-ball', 4200);
    } else if (G.gameMode === 'nineball') {
      showMsg('9-Ball', 'Hit the lowest-numbered ball first · pot the 9 to win', 4200);
    } else if (G.gameMode === 'clearance') {
      showMsg('Clearance', 'Pot the colours in order: yellow &rarr; green &rarr; brown &rarr; blue &rarr; pink &rarr; black', 3400);
    } else if (G.gameMode === 'respottedBlack') {
      showMsg('Respotted black', 'Pot the black to win the frame', 3200);
    } else {
      showMsg('New frame', mobileUI()
        ? 'Drag on the table or use the D-pad to aim · ↑/↓ sets power · tap <em>Shoot</em>'
        : 'Aim with the mouse · set power on the bar · <em>Shoot</em> with Space', 3400);
    }

    // 斯诺克开球：白球在 D 区内自由摆放。原来一开局就固定放在 CUE_START，
    // 少了"开球前摆球"这一步。人类开球时直接进 placing 状态；
    // AI 开球仍走自己的 breakOff（它本来就会从 D 区出杆）。
    if (G.gameMode === 'classic' && G.players[0].type === 'human' &&
        G.cueBall && G.cueBall.isOnTable()) {
      G.state = 'placing';
      G.draggingCueBall = false;
      showMsg('白球自由球', 'D 区内摆球', 2600);
    }
    updateHUD();
    autoSaveGame();
    maybeScheduleAI();
  }

  // ================================================================
  //  出杆
  // ================================================================
  // 现在出杆是**独立动作**：鼠标只负责方向，力度和塞由各自控件调，
  // 真正击球要点 "Shoot" 按钮或按空格。
  function canShoot() {
    if (G.replayPromptOpen || G.plan) return false;
    if (G.tutorial && G.tutorial.waiting) return false;
    return humanTurn() && G.state === 'aim' && G.cueBall && G.cueBall.isOnTable();
  }

  // 出杆动画：先往后拉杆，再加速前送，杆头触球的那一瞬才真正 strike。
  // 这段时间状态是 'stroking'，所有瞄准/力度/再出杆输入都被状态机挡在外面。
  const STROKE_PULL_MS = 450;   // 慢速回收
  const STROKE_HOLD_MS = 120;   // 拉到位后停一下
  const STROKE_HIT_MIN = 70;    // 满力前送最快
  const STROKE_HIT_MAX = 140;   // 轻推最慢

  function shoot() {
    if (G.replayPromptOpen || G.plan) return;
    if (G.tutorial && G.tutorial.waiting) return;
    if (G.state !== 'aim' && G.state !== 'powering' && G.state !== 'dragging') return;
    if (!G.cueBall || !G.cueBall.isOnTable()) return;
    if (G.power < C.MIN_POWER) {
      G.state = 'aim';
      showMsg('先加力', 'W/S 或拖力度条', 1600);
      return;
    }

    // 出杆前更新一次可击球面（提示 + 3D 抬杆用）。击点本身不在
    // 这里改，strike() 会按同一份 cueClear 夹紧。
    refreshCueClear();

    live.potted = [];
    live.firstContact = null;
    live.firstContactBall = null;
    live.pottedByLabel = {};
    // 出杆这一刻定下本杆的两个统计要素：目标球（给人类判"是否进攻"）和决策种类（AI 给）
    live.onLabel = R.ballOn(publicState(), G.balls).label;
    live.kind = G.pendingKind || '';
    G.pendingKind = '';
    G.shotStartCue = { x: G.cueBall.x, y: G.cueBall.y };
    G.opening = false;                   // 第一杆已经出杆，后面的 AI 不再走开球逻辑
    G.cueInHand = false;

    // 这一杆之前的完整球位：犯规后对手可以要求"从原位重解"。
    G.preShot = snapshotPreShot();
    G.preShotSnookered = isSnookered();

    // 快照本杆参数。真正发力在动画结束时，改这些值也不会影响已经出杆的这一杆。
    G.stroke = {
      angle: G.aimAngle, power: G.power,
      spinX: G.spinX, spinY: G.spinY,
      pitchDeg: G.pitchDeg,
      t: 0, pull: 0, fired: false,
      hitMs: STROKE_HIT_MAX - (STROKE_HIT_MAX - STROKE_HIT_MIN) * C.clamp(G.power / C.MAX_POWER, 0, 1),
    };
    G.state = 'stroking';
    setAimLock(false, true);                    // 出杆后解锁：下一杆从"跟着鼠标"开始
    dom.powerWrap.classList.remove('show');
    updateHUD();
  }

  // 由主循环按真实时间推进（不受 0.5×~4× 游戏速度影响：出杆手感必须稳定）
  function updateStroke(dtMs) {
    const s = G.stroke;
    if (!s) return;
    s.t += dtMs;
    if (s.t < STROKE_PULL_MS) {
      const u = s.t / STROKE_PULL_MS;
      s.pull = u * u * (3 - 2 * u);            // smoothstep：缓慢回杆
    } else if (s.t < STROKE_PULL_MS + STROKE_HOLD_MS) {
      s.pull = 1;                              // 回到位停顿
    } else {
      const u = Math.min(1, (s.t - STROKE_PULL_MS - STROKE_HOLD_MS) / (s.hitMs || 110));
      s.pull = 1 - u * u;                      // 按力度加速前送
      if (u >= 1) strikeNow(s);
    }
  }

  function strikeNow(s) {
    if (s.fired || !G.cueBall) return;
    s.fired = true;
    C.strike(G.cueBall, s.angle, s.power, s.spinX, s.spinY,
      s.pitchDeg * Math.PI / 180, G.balls);
    if (SNK.bgm) SNK.bgm.cueHit(s.power);      // 皮头触球声（与物理事件无关，出杆即有）
    G.trail = G.balls.map(b => ({ label: b.label, pts: [], color: trailColor(b) }));
    G.trailTime = 0;
    physAccMs = 0;                             // 触球这一帧不补跑积压时间
    G.stroke = null;
    G.state = 'moving';
    updateHUD();
  }

  // 出杆前的球位快照：只存规则相关状态，不存动画/计时器。
  function snapshotPreShot() {
    return {
      balls: G.balls.map(b => ({
        label: b.label, x: b.x, y: b.y,
        active: b.active !== false, potted: !!b.potted,
      })),
      needRed: !!G.needRed,
      pottedRedThisTurn: !!G.pottedRedThisTurn,
      isRespottedBlack: !!G.isRespottedBlack,
      cueInHand: !!G.cueInHand,
      opening: !!G.opening,
      aimAngle: G.aimAngle,
      power: G.power,
      spinX: G.spinX, spinY: G.spinY, pitchDeg: G.pitchDeg,
    };
  }

  function restorePreShot(snap) {
    if (!snap) return false;
    G.balls = [];
    for (const s of snap.balls) {
      const b = new C.Ball(s.x, s.y, s.label);
      b.active = s.active !== false;
      b.potted = !!s.potted;
      b.px = b.x; b.py = b.y;
      G.balls.push(b);
    }
    G.cueBall = G.balls.find(b => b.label === 'white') || null;
    if (!G.cueBall) return false;
    G.needRed = !!snap.needRed;
    G.pottedRedThisTurn = !!snap.pottedRedThisTurn;
    G.isRespottedBlack = !!snap.isRespottedBlack;
    G.cueInHand = !!snap.cueInHand;
    G.opening = !!snap.opening;
    G.aimAngle = Number.isFinite(snap.aimAngle) ? snap.aimAngle : 0;
    G.power = Number.isFinite(snap.power) ? snap.power : 14;
    G.spinX = Number.isFinite(snap.spinX) ? snap.spinX : 0;
    G.spinY = Number.isFinite(snap.spinY) ? snap.spinY : 0;
    G.pitchDeg = Number.isFinite(snap.pitchDeg) ? snap.pitchDeg : 0;
    return true;
  }

  function aiWantsReplay(incoming, offender) {
    const p = G.players[incoming];
    if (!p || p.type !== 'ai') return false;
    const level = p.level || 'master';
    const prob = level === 'master' ? 0.9 : level === 'hard' ? 0.7 :
      level === 'medium' ? 0.45 : 0.2;
    return Math.random() < prob;
  }

  // 让犯规方从"出杆前"的同一球位重解。罚分已经记给对手；这里只还原球位。
  function replayTurn(offender, afterSwitch) {
    const snap = G.preShot;
    if (!snap || !restorePreShot(snap)) return false;
    if (afterSwitch) {
      // 人类对手的提示是在 switchPlayer 之后弹的：撤销刚开给接球方的访问，
      // 否则统计里会多记一次他们没打过的上手。
      const incoming = 1 - offender;
      endVisit(incoming);
      if (G.stats && G.stats[incoming]) {
        G.stats[incoming].visits = Math.max(0, G.stats[incoming].visits - 1);
      }
    }
    G.currentPlayer = offender;
    G.state = 'aim';
    G.breaks[offender] = 0;
    G.breakMilestone = 0;
    G.maxOnNoticed = false;
    G.negativeStreak = 0;
    G.negativeNotice = 0;
    G.pendingKind = '';
    G.aiThinking = false;
    G.aiToken++;
    G.stroke = null;
    G.cueClear = null;
    G.cueBlockNotice = '';
    G.trail = [];
    G.trailTime = 0;
    G.shotStartCue = null;
    G.ballsVersion++;
    G.preShot = null;
    G.preShotSnookered = false;
    G.replayCandidate = null;
    G.replayPromptOpen = false;
    if (dom.replayOverlay) dom.replayOverlay.hidden = true;
    live.potted = []; live.firstContact = null; live.firstContactBall = null;
    live.pottedByLabel = {}; live.kind = ''; live.onLabel = null;
    endVisit(offender);
    beginVisit(offender);
    updatePowerDisplay();
    updateHUD();
    updateBallCount();
    autoSaveGame();
    showMsg(t('replay.title'), t('replay.playing', { offender: seatName(G.players[offender]) }), 3200);
    maybeScheduleAI();
    return true;
  }

  function showReplayPrompt() {
    const c = G.replayCandidate;
    if (!c) return;
    G.replayPromptOpen = true;
    const offender = c.offender;
    if (dom.replayTitle) dom.replayTitle.textContent = t('replay.title');
    if (dom.replayText) {
      dom.replayText.textContent = t('replay.text', {
        offender: seatName(G.players[offender]),
      });
    }
    if (dom.replayPlay) dom.replayPlay.textContent = t('replay.play');
    if (dom.replayAgain) dom.replayAgain.textContent = t('replay.again');
    if (dom.replayOverlay) dom.replayOverlay.hidden = false;
    updateHUD();
  }

  function declineReplay() {
    G.replayPromptOpen = false;
    G.replayCandidate = null;
    G.preShot = null;
    G.preShotSnookered = false;
    if (dom.replayOverlay) dom.replayOverlay.hidden = true;
    updateHUD();
  }

  function acceptReplayPrompt() {
    const c = G.replayCandidate;
    G.replayPromptOpen = false;
    if (dom.replayOverlay) dom.replayOverlay.hidden = true;
    if (!c) return;
    replayTurn(c.offender, true);
  }

  // ---- 库边粉块（生活细节）----
  const CHALK_COLORS = [
    { css: '#2f6cff', hex: 0x2f6cff },
    { css: '#26c6da', hex: 0x26c6da },
    { css: '#2ed573', hex: 0x2ed573 },
    { css: '#ffd93d', hex: 0xffd93d },
    { css: '#ff6b7d', hex: 0xff6b7d },
  ];
  function chalkSpot() {
    const cushion = C.CUSHION;
    for (let tries = 0; tries < 40; tries++) {
      const rail = (Math.random() * 4) | 0;
      let x, y;
      if (rail === 0) {
        x = C.L + cushion + Math.random() * (C.TABLE_W - cushion * 2);
        y = C.T - cushion * 0.55;
      } else if (rail === 1) {
        x = C.L + cushion + Math.random() * (C.TABLE_W - cushion * 2);
        y = C.B + cushion * 0.55;
      } else if (rail === 2) {
        x = C.L - cushion * 0.55;
        y = C.T + cushion + Math.random() * (C.TABLE_H - cushion * 2);
      } else {
        x = C.R + cushion * 0.55;
        y = C.T + cushion + Math.random() * (C.TABLE_H - cushion * 2);
      }
      let ok = true;
      for (const p of C.pockets) {
        if (Math.hypot(x - p.x, y - p.y) < 72) { ok = false; break; }
      }
      if (!ok) continue;
      for (const c of G.chalks) {
        if (Math.hypot(x - c.x, y - c.y) < 42) { ok = false; break; }
      }
      if (ok) return { x: x, y: y, rot: (Math.random() - 0.5) * 0.7 };
    }
    return null;
  }
  function addChalk() {
    if (!G.chalks) G.chalks = [];
    if (G.chalks.length >= 3) return false;
    const spot = chalkSpot();
    if (!spot) return false;
    const col = CHALK_COLORS[(Math.random() * CHALK_COLORS.length) | 0];
    G.chalks.push({ x: spot.x, y: spot.y, rot: spot.rot, css: col.css, hex: col.hex });
    return true;
  }
  function resetChalks() {
    G.chalks = [];
    G.shotCount = 0;
    G.chalkAt = 10 + ((Math.random() * 11) | 0); // 10~20 杆
    addChalk();
    if (Math.random() < 0.55) addChalk();
  }
  function maybeAddChalk() {
    if (!G.chalks) G.chalks = [];
    G.shotCount++;
    if (G.shotCount < G.chalkAt) return;
    G.shotCount = 0;
    G.chalkAt = 10 + ((Math.random() * 11) | 0);
    if (G.chalks.length >= 3) G.chalks.shift(); // 旧的被拿走，留出位置
    addChalk();
  }

  function trailColor(b) {
    const a = { white: '255,255,255', red: '255,71,87', yellow: '255,217,61', green: '46,213,115',
      brown: '192,133,74', blue: '77,171,247', pink: '255,107,157', black: '150,150,150' }[b.label] || '200,200,200';
    return 'rgba(' + a + ',0.55)';
  }

  // ================================================================
  //  物理推进 + 事件收集
  // ================================================================
  // audioOn 是**唯一**打开音效事件采集的开关。AI 搜索（sim.js）和跑分工具
  // 自己造 ev，不带这个字段 → 物理里那两处 `if (ev.audioOn)` 走 falsy 分支，
  // 一次数组 push 都不会发生。tools/bench.js 的数字不变就是这条设计的证明。
  const ev = { potted: [], pottedBalls: [], firstContact: null, bounces: 0,
               cueBall: null, audioOn: true, hits: [], cushions: [] };

  function tickPhysics() {
    ev.potted = [];
    ev.pottedBalls = [];
    ev.firstContact = null;
    ev.bounces = 0;
    ev.cueBall = G.cueBall;
    ev.hits = [];
    ev.cushions = [];

    const moving = C.stepWorld(G.balls, ev);

    // 落袋事件必须在 onSettled() 复位彩球之前抓下来：
    // 复位会立刻把同一颗球 reset() 回点位，等渲染帧再查 isOnTable() 就晚了。
    for (let i = 0; i < ev.pottedBalls.length; i++) {
      const rec = ev.pottedBalls[i];
      potFxQueue.push({
        ball: rec.ball, x: rec.x, y: rec.y, label: rec.ball.label,
        speed: rec.speed || 0, vx: rec.vx || 0, vy: rec.vy || 0,
      });
    }

    // 当帧的碰撞翻成声音（撞球 / 撞库 / 进袋）
    if (SNK.bgm && SNK.bgm.audible()) SNK.bgm.shot(ev);

    // 收集落袋
    for (const label of ev.potted) {
      live.potted.push(label);
      live.pottedByLabel[label] = (live.pottedByLabel[label] || 0) + 1;
    }
    if (ev.firstContact && !live.firstContact) {
      live.firstContact = ev.firstContact.label;
      live.firstContactBall = ev.firstContact;
    }

    // 轨迹录制（每移动 3px 记一个点，别把内存刷爆）
    for (let i = 0; i < G.balls.length; i++) {
      const t = G.trail[i];
      if (!t) continue;
      const b = G.balls[i];
      if (!b.isOnTable()) continue;
      const last = t.pts[t.pts.length - 1];
      if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 3) {
        t.pts.push({ x: b.x, y: b.y });
      }
    }

    if (!moving) {
      for (const b of G.balls) {
        b.vx = 0; b.vy = 0;
        b.wx = 0; b.wy = 0; b.wz = 0;
      }
      onSettled();
    }
  }

  // ================================================================
  //  局势提示（第十一轮）：斯诺克 / 超分 / 147 / 单杆里程碑
  // ================================================================
  // 台面还能打出多少分。
  //   有红球时：每颗红球最多再配一颗黑球（8 分），加六颗彩球 27 分。
  //   没红球时：台面上剩余彩球的分值之和（清彩阶段每颗只算一次）。
  function pointsOnTable() {
    const reds = R.countOnTable(G.balls, 'red');
    if (reds > 0) return reds * 8 + 27;
    let sum = 0;
    for (const b of G.balls) {
      if (b.isOnTable() && b.isColor) sum += R.valOf(b.label);
    }
    return sum;
  }

  // 白球到目标球中心线 + 左右各一个球半径的边线，只要有一条干净就算能打到。
  // 这是"有没有被完全斯诺克"的几何判据；不模拟，所以不会拖慢主循环。
  function canSeeTarget(cue, t) {
    const dx = t.x - cue.x, dy = t.y - cue.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return true;
    const ox = -dy / d * C.BALL_R, oy = dx / d * C.BALL_R;
    for (let k = -1; k <= 1; k++) {
      const tx = t.x + ox * k, ty = t.y + oy * k;
      if (!C.pathBlocked(G.balls, cue.x, cue.y, tx, ty, cue, t, 0)) return true;
    }
    return false;
  }

  function isSnookered() {
    const cue = G.cueBall;
    if (!cue || !cue.isOnTable()) return false;
    const targets = R.legalTargets(publicState(), G.balls);
    if (!targets.length) return false;
    for (const t of targets) {
      if (canSeeTarget(cue, t)) return false;
    }
    return true;
  }

  // 一杆结束、轮到下一位时调用。inHand = 白球在手中（可自由摆 D 区），
  // 这时不存在"被斯诺克"。
  function notifyTurnStart(inHand) {
    if (G.state === 'over' || G.isRespottedBlack ||
        G.gameMode === 'eightball' || G.gameMode === 'nineball') return;
    if (inHand) { G.snookerNotice = ''; return; }

    if (isSnookered()) {
      const key = G.currentPlayer + '|' + G.stats[G.currentPlayer].visits;
      if (key !== G.snookerNotice) {
        G.snookerNotice = key;
        showMsg('Snooker', t('msg.snookered', { name: seatName(G.players[G.currentPlayer]) }), 2600);
        const opp = aiOpponentSeat(G.currentPlayer);
        if (opp >= 0) {
          say(opp, 'snooker', { opponent: seatName(G.players[G.currentPlayer]) });
        }
      }
    } else {
      G.snookerNotice = '';
    }
  }

  // 每次得分/罚分后调用：超分 / 147 / 50+ / 100+
  function notifyScoreState(p, scored, endFrame) {
    if (G.state === 'over') return;

    const br = G.breaks[p] || 0;
    const rem = pointsOnTable();
    const canMakeMax = G.gameMode === 'classic' && br >= 8 && (br + rem) === 147;

    if (scored) {
      // 第一次红+黑之后提示 "147 on"，本杆只提示一次。
      if (canMakeMax && !G.maxOnNoticed) {
        G.maxOnNoticed = true;
        if (br < 50) {
          showMsg('147 on',
            `${seatName(G.players[p])} is on for a maximum — ${br} scored, ${rem} left`,
            3600);
        }
      }

      if (br >= 147) {
        G.breakMilestone = 147;
        showMsg('Maximum 147', `${seatName(G.players[p])} has made a 147`, 6500);
      } else if (br >= 100) {
        if (G.breakMilestone < 100) {
          G.breakMilestone = 100;
          showMsg('Century', `${seatName(G.players[p])} breaks 100`, 3200);
        }
      } else if (br >= 50) {
        if (G.breakMilestone < 50) {
          G.breakMilestone = 50;
          showMsg('Half-century', `${seatName(G.players[p])} passes 50`, 2800);
        }
      }
    }

    // 超分：领先方分数 > 落后方分数 + 台面剩余分 → 落后方只能靠斯诺克追。
    // 只在一进入这个局面时提示一次；分数/剩余分变化后可以再提示。
    // 终局/抢黑时没有"剩余分"概念，跳过。
    if (endFrame || G.isRespottedBlack) { G.snookerReqNotice = ''; return; }
    const diff = G.scores[0] - G.scores[1];
    if (Math.abs(diff) > rem) {
      const leader = diff > 0 ? 0 : 1;
      const trailer = 1 - leader;
      const key = leader + '|' + Math.abs(diff) + '|' + rem;
      if (key !== G.snookerReqNotice) {
        G.snookerReqNotice = key;
        showMsg('Snookers required',
          `${seatName(G.players[trailer])} trails by ${Math.abs(diff)} with ${rem} on the table`,
          4400);
      }
    } else {
      G.snookerReqNotice = '';
    }
  }

  // ================================================================
  //  球停稳 → 判罚 → 结算
  // ================================================================
  function onSettled() {
    // 教学模式：不进正常判罚/换人流程，只走课程判定
    if (G.tutorial) { tutorialOnSettled(); return; }

    const pool = (G.gameMode === 'eightball' || G.gameMode === 'nineball');
    const afterLabels = [];
    for (const b of G.balls) if (b.isOnTable()) afterLabels.push(b.label);

    const pre = publicState();
    const verdict = R.judge(pre, {
      firstContactLabel: live.firstContact,
      pottedLabels: live.potted.slice(),
      cuePotted: G.cueBall.potted,
      afterLabels: afterLabels,
    });

    const p = G.currentPlayer;

    // 8-ball 开球打进黑八：重开一局，不直接判负
    if (pool && verdict.rerack) {
      showMsg('8-Ball break', '8-ball potted on the break — re-racking', 2600);
      resetGame();
      return;
    }

    // ---- 得分 ----
    if (verdict.points > 0) {
      G.scores[p] += verdict.points;
      G.breaks[p] += verdict.points;
      if (G.breaks[p] > G.highBreak) G.highBreak = G.breaks[p];
    }
    if (verdict.penalty > 0) {
      G.scores[1 - p] += verdict.penalty;
      showFoul(`${verdict.foulReason} · ${verdict.penalty} away`);
    } else if (pool && !verdict.legal && verdict.foulReason) {
      showFoul(verdict.foulReason);
    }

    // 统计与对话放在加分之后：否则最后一杆的得分/单杆会被漏记。
    recordShot(verdict);
    chatterAfterShot(verdict, p);
    maybeAddChalk();

    // ---- 斯诺克规则：对手可以让犯规方从原位重解 ----
    // 只在"这一杆开始前确实被斯诺克、这一杆犯规"时提供。
    const replayPossible = !pool && G.gameMode === 'classic' && !G.isRespottedBlack &&
      verdict.penalty > 0 && G.preShotSnookered && G.preShot &&
      !verdict.gameOver && !verdict.tie;
    if (replayPossible) {
      const incoming = 1 - p;
      if (G.players[incoming].type === 'ai') {
        if (aiWantsReplay(incoming, p)) {
          showMsg(t('replay.title'), t('replay.asked', {
            incoming: seatName(G.players[incoming]),
            offender: seatName(G.players[p]),
          }), 2800);
          replayTurn(p, false);
          return;
        }
      } else {
        G.replayCandidate = { offender: p };
      }
    } else {
      G.preShot = null;
      G.preShotSnookered = false;
    }

    // ---- 彩球复位 ----
    // 规则 7(f)：多颗彩球同时复位时，分值高的先放。
    // C.respotColor 会处理"自己的点位被白球/别的球占住"的情况：
    // 先找最高分值空点位，再沿顶库方向找最近空位，不会让球凭空消失。
    const respotOrder = pool ? [] : verdict.respot.slice().sort((a, b) => (C.COL_VAL[b] || 0) - (C.COL_VAL[a] || 0));
    for (const label of respotOrder) {
      for (const b of G.balls) {
        if (b.label === label && b.potted) {
          C.respotColor(G.balls, b, label);
          break;
        }
      }
    }

    // ---- 白球 ----
    if (verdict.cueBallInHand || G.cueBall.potted) {
      if (pool) C.placeCueBallInHand(G.balls, G.cueBall);
      else C.placeCueBallInDZ(G.balls, G.cueBall);
      G.cueInHand = true;
    }

    // ---- 消极/贴球判断 ----
    // 斯诺克没有"消极打球"的正式罚则（只有超时/不当行为的裁判警告），
    // 所以这里不罚分：只记录"连续没有进球、白球几乎没走或停在别的球旁边"
    // 的杆数，用于提示对手和让 AI 主动打开局面。
    let negative = false;
    if (!pool && live.potted.length === 0 && G.cueBall && G.cueBall.isOnTable() && G.shotStartCue) {
      const travel = Math.hypot(G.cueBall.x - G.shotStartCue.x, G.cueBall.y - G.shotStartCue.y);
      const negLabel = G.isRespottedBlack ? 'black' : 'red';
      let nearTarget = Infinity;
      for (const b of G.balls) {
        if (b.label !== negLabel || !b.isOnTable()) continue;
        const d = Math.hypot(b.x - G.cueBall.x, b.y - G.cueBall.y);
        if (d < nearTarget) nearTarget = d;
      }
      // 只看"白球贴着红球堆"（抢黑时看黑球）。白球贴着台底彩球做斯诺克
      // 是正常防守，不算消极。
      negative = travel < 55 || nearTarget < C.BALL_R * 2.6;
    }
    if (negative) {
      G.negativeStreak++;
      if (G.negativeStreak >= 3 && G.negativeNotice < 3) {
        G.negativeNotice = 3;
        showMsg('Negative play',
          'Repeated short safeties / cue ball left in the pack — open the table', 3600);
      }
    } else {
      G.negativeStreak = 0;
      G.negativeNotice = 0;
    }

    // ---- 连续不进球计数 ----
    // 和上面的"消极/贴球"不是一回事：只要这杆没得分就算一次，不管它是
    // 主动防守还是尝试进攻。到 3 杆后 AI 会进入强制进球模式（forcedPot）。
    if (!G.noPotStreak) G.noPotStreak = [0, 0];
    if (!G.forceNotice) G.forceNotice = [0, 0];
    if (verdict.points > 0) {
      G.noPotStreak[p] = 0;
      G.forceNotice[p] = 0;
    } else {
      G.noPotStreak[p] = (G.noPotStreak[p] || 0) + 1;
      const shooter = G.players[p];
      const opponent = G.players[1 - p];
      const forceAfter = (shooter && C.ai.PROFILES[shooter.level] &&
        C.ai.PROFILES[shooter.level].forceAfter) || 3;
      const bothAI = !!(shooter && shooter.type === 'ai' &&
        opponent && opponent.type === 'ai');
      // 只记内部计数，不把“几杆没进、下一杆必须拼”这种设计暴露给玩家。
      if (bothAI && G.noPotStreak[p] >= forceAfter) {
        G.forceNotice[p] = forceAfter;
      }
    }

    G.ballsVersion++;
    G.trailTime = performance.now();

    // ---- 得分提示（147 / 百分杆 / 50+ / 超分）----
    if (!pool && (verdict.points > 0 || verdict.penalty > 0)) {
      notifyScoreState(p, verdict.points > 0, verdict.gameOver || verdict.tie);
    }

    // ---- 终局 ----
    if (verdict.gameOver) {
      G.preShot = null;
      G.preShotSnookered = false;
      G.state = 'over';
      G.aiThinking = false;
      endVisit(p);
      // 终局也留一句：赢家 AI 说 win，输家 AI 说 lose
      const winnerSeat = verdict.winner;
      if (winnerSeat === 0 || winnerSeat === 1) {
        const winnerP = G.players[winnerSeat];
        const loserP = G.players[1 - winnerSeat];
        if (winnerP && winnerP.type === 'ai') {
          say(winnerSeat, 'win', { opponent: seatName(loserP) });
        } else if (loserP && loserP.type === 'ai') {
          say(1 - winnerSeat, 'lose', { opponent: seatName(winnerP) });
        }
      }
      const auto = G.autoRestart && spectate() && !G.paused;
      showSummary(verdict.winner, auto);
      updateHUD();
      // 观战：自动开下一局，方便挂着看对局。4.2s 是给总结弹窗留的阅读时间，
      // 而且走 delayFor() → 仍然受"极快"档缩放。
      if (auto) {
        clearTimeout(G.restartTimer);
        G.restartTimer = setTimeout(() => {
          if (G.state === 'over' && G.autoRestart && !G.paused && !G.boardOpen) resetGame();
        }, delayFor(4200));
      }
      return;
    }
    if (verdict.tie) {
      G.preShot = null;
      G.preShotSnookered = false;
      endVisit(p);
      startRespottedBlack();
      return;
    }

    // ---- 阶段推进 ----
    if (pool) {
      G.poolOpen = verdict.poolOpen !== false;
      G.poolGroups = (verdict.poolGroups || [null, null]).slice();
      G.needRed = false;
      G.pottedRedThisTurn = false;
    } else {
      G.needRed = verdict.nextNeedRed;
      G.pottedRedThisTurn = verdict.nextPottedRedThisTurn;
    }

    if (verdict.turnContinues) {
      G.state = 'aim';
      G.preShot = null;
      G.preShotSnookered = false;
      resetAimToDefault();
      updateHUD();
      autoSaveGame();
      maybeScheduleAI();
      return;
    }

    switchPlayer(verdict.cueBallInHand);
    if (G.replayCandidate) showReplayPrompt();
    else { G.preShot = null; G.preShotSnookered = false; }
  }

  function switchPlayer(inHand) {
    endVisit(G.currentPlayer);             // 这一段上手结束，结算它的得分
    G.breaks[G.currentPlayer] = 0;         // 本杆结束，单杆得分归零
    G.breakMilestone = 0;
    G.maxOnNoticed = false;
    G.cueInHand = !!(inHand || (G.cueBall && G.cueBall.potted));
    G.currentPlayer = 1 - G.currentPlayer;
    G.needRed = R.countOnTable(G.balls, 'red') > 0;
    G.pottedRedThisTurn = false;
    G.state = 'aim';
    resetAimToDefault();
    live.potted = []; live.firstContact = null; live.firstContactBall = null;
    live.pottedByLabel = {};
    live.kind = ''; live.onLabel = null;
    beginVisit(G.currentPlayer);           // 新的一段上手开始
    updateHUD();
    notifyTurnStart(!!inHand);
    autoSaveGame();
    maybeScheduleAI();
  }

  function startRespottedBlack() {
    G.isRespottedBlack = true;
    G.needRed = false;
    G.pottedRedThisTurn = false;
    G.opening = false;
    G.negativeStreak = 0;
    G.negativeNotice = 0;
    G.balls = [];
    G.cueBall = new C.Ball(C.CUE_START.x, C.CUE_START.y, 'white');
    G.balls.push(G.cueBall);
    G.balls.push(new C.Ball(C.BLACK_X, C.CY2, 'black'));
    G.state = 'aim';
    G.breaks = [0, 0];
    resetAimToDefault();
    // 统计**不重置**（整局口径），但上手簿记要重新开一段
    beginVisit(G.currentPlayer);
    updateHUD();
    showMsg('Respotted black', `Scores level at ${G.scores[0]} : ${G.scores[1]} — black respotted, first pot wins`, 4200);
    autoSaveGame();
    maybeScheduleAI();
  }

  // ================================================================
  //  一局总结
  // ================================================================
  function showSummary(winner, auto) {
    const ov = dom.summaryOverlay;
    if (!ov) return;
    const a = G.stats[0], b = G.stats[1];

    dom.sumTitle.textContent = (G.highBreak >= 147) ? t('summary.max') : t('summary.frame');
    dom.sumScore.textContent = G.scores[0] + ' : ' + G.scores[1];
    const nameA = seatName(G.players[0]), nameB = seatName(G.players[1]);
    dom.sumNameA.textContent = nameA;
    dom.sumNameB.textContent = nameB;
    dom.sumNameA.className = winner === 0 ? 'win' : '';
    dom.sumNameB.className = winner === 1 ? 'win' : '';

    const rate = (st) => st.attempts ? Math.round(st.attemptsOk / st.attempts * 100) + '%' : '—';
    const rows = [
      [t('summary.points'), a.points, b.points, true],
      [t('summary.shots'), a.shots, b.shots],
      [t('summary.pots'), a.pots, b.pots],
      [t('summary.rate'), rate(a), rate(b)],
      [t('summary.best'), a.bestBreak, b.bestBreak],
      [t('summary.fouls'), a.fouls, b.fouls],
      [t('summary.foulPoints'), a.foulPoints, b.foulPoints],
      [t('summary.safeties'), a.safeties, b.safeties],
      [t('summary.snookers'), a.snookers, b.snookers],
      [t('summary.visits'), a.visits, b.visits],
      [t('summary.avg'), visitAvg(a), visitAvg(b)],
    ];
    let html = '';
    for (const [k, va, vb, hl] of rows) {
      html += `<tr${hl ? ' class="hl"' : ''}><td class="k">${k}</td>`
        + `<td class="v">${va}</td><td class="v">${vb}</td></tr>`;
    }
    dom.sumBody.innerHTML = html;

    dom.sumHint.textContent = auto
      ? t('summary.nextAuto')
      : t('summary.hint');

    // 人类赢下高分局：短促彩纸 + 程序化欢呼/铜管；147 加强。
    const wp = G.players[winner];
    const ws = G.stats[winner];
    if (wp && wp.type === 'human' && ws && C.celebration) {
      const best = ws.bestBreak || 0;
      if (best >= 147) C.celebration.play('maximum');
      else if (best >= 100 || G.scores[winner] >= 100) C.celebration.play('century');
    }

    // 人类赢局：稍等总结出现，再让玩家在排行榜里输入名字。
    if (wp && wp.type === 'human' && ws) {
      const offer = {
        score: G.scores[winner], bestBreak: ws.bestBreak || 0,
        timeMs: Math.max(1000, Date.now() - (G.frameStartedAt || Date.now())),
      };
      setTimeout(() => {
        if (G.state === 'over' && G.summaryOpen && !G.boardOpen) openBoard(offer);
      }, 1500);
    }

    if (!ov.hidden) {
      // 已经是开着的（连打两局）：不重播动画，只换内容
      return;
    }
    ov.hidden = false;
    G.summaryOpen = true;
    requestAnimationFrame(() => ov.classList.add('show'));
  }

  function hideSummary() {
    const ov = dom.summaryOverlay;
    if (!ov || ov.hidden) { G.summaryOpen = false; return; }
    ov.classList.remove('show');
    G.summaryOpen = false;
    const done = () => { ov.hidden = true; };
    setTimeout(done, 220);
  }

  // ================================================================
  //  排行榜：最高分优先，同分用时短者靠前
  // ================================================================
  const BOARD_KEY = 'snk.leaderboard.v1';
  const BOARD_NAME_KEY = 'snk.playerName';

  function loadBoard() {
    try {
      const raw = localStorage.getItem(BOARD_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(e => e && typeof e.score === 'number') : [];
    } catch (e) { return []; }
  }

  function sortBoard(entries) {
    return entries.slice().sort((a, b) => {
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      return (a.timeMs || 0) - (b.timeMs || 0);
    }).slice(0, 10);
  }

  function saveBoard(entries) {
    const clean = sortBoard(entries);
    try { localStorage.setItem(BOARD_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
    refreshBoard3D(clean);
    return clean;
  }

  function boardTime(ms) {
    const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    const m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function refreshBoard3D(entries) {
    if (R3D && R3D.setLeaderboard) R3D.setLeaderboard(entries || loadBoard(), t('board.title'));
  }

  function renderBoardRows(entries) {
    if (!dom.boardBody) return;
    dom.boardBody.innerHTML = '';
    if (dom.boardEmpty) dom.boardEmpty.hidden = entries.length > 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const tr = document.createElement('tr');
      if (i === 0) tr.className = 'top';
      tr.innerHTML = '<td>' + (i + 1) + '</td><td></td><td></td><td></td><td></td>';
      const cells = tr.children;
      cells[1].textContent = e.name || 'Player';
      cells[2].textContent = String(e.score || 0);
      cells[3].textContent = boardTime(e.timeMs);
      cells[4].textContent = String(e.bestBreak || 0);
      dom.boardBody.appendChild(tr);
    }
  }

  function openBoard(offer) {
    if (!dom.boardOverlay) return;
    const entries = loadBoard();
    G.boardOffer = offer || null;
    if (dom.boardTitle) dom.boardTitle.textContent = t('board.title');
    if (dom.boardSub) dom.boardSub.textContent = t('board.sub');
    if (dom.boardNameHead) dom.boardNameHead.textContent = t('board.name');
    if (dom.boardScoreHead) dom.boardScoreHead.textContent = t('board.score');
    if (dom.boardTimeHead) dom.boardTimeHead.textContent = t('board.time');
    if (dom.boardBestHead) dom.boardBestHead.textContent = t('board.best');
    if (dom.boardClose) dom.boardClose.textContent = t('summary.close');
    // 赢局后先只问“要不要记录”，玩家点 Record 才显示名字输入。
    if (dom.boardEntry) dom.boardEntry.hidden = !offer;
    if (dom.boardRecord) dom.boardRecord.textContent = t('board.record');
    if (dom.boardSkip) dom.boardSkip.textContent = t('board.skip');
    if (dom.boardNameRow) dom.boardNameRow.hidden = true;
    if (dom.boardName) dom.boardName.placeholder = t('board.placeholder');
    if (offer && dom.boardName) {
      let n = 'Player';
      try { n = localStorage.getItem(BOARD_NAME_KEY) || 'Player'; } catch (e) { /* ignore */ }
      dom.boardName.value = n;
    }
    renderBoardRows(entries);
    dom.boardOverlay.hidden = false;
    G.boardOpen = true;
    requestAnimationFrame(() => dom.boardOverlay.classList.add('show'));
  }

  function closeBoard() {
    if (!dom.boardOverlay || dom.boardOverlay.hidden) { G.boardOpen = false; return; }
    dom.boardOverlay.classList.remove('show');
    G.boardOpen = false;
    setTimeout(() => { dom.boardOverlay.hidden = true; }, 220);
  }

  function commitBoardEntry() {
    const offer = G.boardOffer;
    if (!offer) return;
    let name = (dom.boardName && dom.boardName.value || '').trim();
    if (!name) name = 'Player';
    name = name.slice(0, 12);
    try { localStorage.setItem(BOARD_NAME_KEY, name); } catch (e) { /* ignore */ }
    const entries = loadBoard();
    entries.push({
      name: name, score: offer.score || 0, bestBreak: offer.bestBreak || 0,
      timeMs: offer.timeMs || 0, date: new Date().toISOString(),
    });
    const clean = saveBoard(entries);
    renderBoardRows(clean);
    G.boardOffer = null;
    if (dom.boardEntry) dom.boardEntry.hidden = true;
    if (dom.boardNameRow) dom.boardNameRow.hidden = true;
  }

  if (dom.boardRecord) dom.boardRecord.addEventListener('click', () => {
    if (!G.boardOffer) return;
    if (dom.boardEntry) dom.boardEntry.hidden = true;
    if (dom.boardNameRow) dom.boardNameRow.hidden = false;
    if (dom.boardName) { dom.boardName.focus(); dom.boardName.select(); }
  });
  if (dom.boardSkip) dom.boardSkip.addEventListener('click', () => {
    G.boardOffer = null;
    closeBoard();
  });
  if (dom.boardSave) dom.boardSave.addEventListener('click', commitBoardEntry);
  if (dom.boardName) dom.boardName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitBoardEntry(); }
  });
  if (dom.boardClose) dom.boardClose.addEventListener('click', closeBoard);
  if (dom.boardOverlay) dom.boardOverlay.addEventListener('click', (e) => {
    if (e.target === dom.boardOverlay) closeBoard();
  });

  // ================================================================
  //  钢琴选曲：点 3D 钢琴打开，列表来自 SNK.bgm.tracks()
  // ================================================================
  function songLabel(tr) {
    return (tr.name && (tr.name[SNK.i18n.lang] || tr.name.en)) || tr.id;
  }

  let soundTab = 'master';

  function setSoundTab(tab) {
    if (tab !== 'music' && tab !== 'amb') tab = 'master';
    soundTab = tab;
    for (let i = 0; i < dom.soundTabs.length; i++) {
      const b = dom.soundTabs[i];
      if (b) b.classList.toggle('on', b.dataset.tab === tab);
    }
    for (const k in dom.soundPanes) {
      const p = dom.soundPanes[k];
      if (p) p.hidden = (k !== tab);
    }
  }

  function refreshSoundMenu() {
    if (!SNK.bgm) return;
    const on = SNK.bgm.enabled();
    const music = SNK.bgm.musicEnabled();
    const amb = SNK.bgm.ambEnabled ? SNK.bgm.ambEnabled() : true;
    if (dom.soundMasterBtn) {
      dom.soundMasterBtn.textContent = on ? t('sound.on') : t('sound.off');
      dom.soundMasterBtn.classList.toggle('on', on);
    }
    if (dom.soundMusicBtn) {
      dom.soundMusicBtn.textContent = music ? t('sound.on') : t('sound.off');
      dom.soundMusicBtn.classList.toggle('on', music);
    }
    if (dom.soundPlayBtn) {
      dom.soundPlayBtn.textContent = music ? '❚❚' : '▶';
      dom.soundPlayBtn.classList.toggle('on', music);
      dom.soundPlayBtn.title = music ? t('sound.pause') : t('sound.play');
    }
    if (dom.soundAmbBtn) {
      dom.soundAmbBtn.textContent = amb ? t('sound.on') : t('sound.off');
      dom.soundAmbBtn.classList.toggle('on', amb);
    }
    if (dom.soundMasterRange) dom.soundMasterRange.value = String(SNK.bgm.volume());
    if (dom.soundMusicRange && SNK.bgm.musicVolume) dom.soundMusicRange.value = String(SNK.bgm.musicVolume());
    if (dom.soundAmbRange && SNK.bgm.ambVolume) dom.soundAmbRange.value = String(SNK.bgm.ambVolume());

    const mode = SNK.bgm.playMode ? SNK.bgm.playMode() : 'loop';
    if (dom.soundModes) {
      const btns = dom.soundModes.querySelectorAll('.sound-mode');
      for (let i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i].dataset.mode === mode);
    }
    refreshAmbTime();
    if (dom.soundFlags && SNK.bgm.ambientFlags) {
      const flags = SNK.bgm.ambientFlags();
      const btns = dom.soundFlags.querySelectorAll('.sound-flag');
      for (let i = 0; i < btns.length; i++) btns[i].classList.toggle('on', !!flags[btns[i].dataset.flag]);
    }

    // 曲目列表
    if (!dom.songList || !SNK.bgm.tracks) return;
    const list = SNK.bgm.tracks();
    const cur = SNK.bgm.track ? SNK.bgm.track() : '';
    dom.songList.innerHTML = '';
    for (let i = 0; i < list.length; i++) {
      const tr = list[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'song-item' + (tr.id === cur ? ' active' : '');
      const name = document.createElement('span');
      name.className = 'song-name';
      name.textContent = songLabel(tr);
      b.appendChild(name);
      const other = tr.name && (SNK.i18n.lang === 'zh' ? tr.name.en : tr.name.zh);
      const meta = document.createElement('span');
      meta.className = 'song-meta';
      meta.textContent = other || '';
      b.appendChild(meta);
      const credit = document.createElement('span');
      credit.className = 'song-credit';
      credit.textContent = tr.credit || (tr.id === 'jazz' ? t('music.live') : '');
      b.appendChild(credit);
      b.addEventListener('click', () => {
        SNK.bgm.setTrack(tr.id);
        SNK.bgm.resume();
        refreshSoundMenu();
        showMsg('♪ ' + songLabel(tr), '', 1800);
      });
      dom.songList.appendChild(b);
    }
  }

  const AMB_CYCLE = ['day', 'evening', 'night', 'auto'];
  function ambIconSvg(kind) {
    const s = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"';
    if (kind === 'day' || kind === 'match') {
      let rays = '';
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        rays += '<line x1="' + (32 + Math.cos(a) * 17) + '" y1="' + (32 + Math.sin(a) * 17) +
          '" x2="' + (32 + Math.cos(a) * 25) + '" y2="' + (32 + Math.sin(a) * 25) + '"/>';
      }
      return '<svg viewBox="0 0 64 64" ' + s + '><circle cx="32" cy="32" r="11"/>' + rays + '</svg>';
    }
    if (kind === 'evening') {
      return '<svg viewBox="0 0 64 64" ' + s + '><path d="M32 10a22 22 0 0 0 0 44z" fill="currentColor" stroke="none"/><path d="M32 10a22 22 0 0 1 0 44"/></svg>';
    }
    if (kind === 'night') {
      return '<svg viewBox="0 0 64 64" ' + s + '><path d="M40 10a23 23 0 1 0 14 35A19 19 0 0 1 40 10z"/></svg>';
    }
    return '<svg viewBox="0 0 64 64" ' + s + '><circle cx="32" cy="32" r="21"/><path d="M32 19v14l10 6"/></svg>';
  }

  function refreshAmbTime() {
    if (!dom.ambTimeBtn || !R3D) return;
    const cur = (R3D.ambience && R3D.ambience()) || 'match';
    const kind = AMB_CYCLE.indexOf(cur) >= 0 ? cur : (cur === 'match' ? 'match' : 'auto');
    dom.ambTimeBtn.innerHTML = ambIconSvg(kind);
    dom.ambTimeBtn.title = t('amb.' + kind);
    if (dom.ambTimeName) dom.ambTimeName.textContent = t('amb.' + kind);
  }

  function cycleAmbTime() {
    if (!R3D || !R3D.setAmbience) return;
    const cur = (R3D.ambience && R3D.ambience()) || 'match';
    const idx = AMB_CYCLE.indexOf(cur);
    const next = idx < 0 ? 'day' : AMB_CYCLE[(idx + 1) % AMB_CYCLE.length];
    R3D.setAmbience(next);
    if (dom.ambienceSelect) dom.ambienceSelect.value = next;
    refreshAmbTime();
  }

  let soundSolo = false;

  function openSoundMenu(tab, solo) {
    if (!dom.songOverlay || !SNK.bgm) return;
    soundSolo = !!solo;
    const tabsEl = dom.songOverlay.querySelector('.sound-tabs');
    if (tabsEl) tabsEl.hidden = soundSolo;
    if (dom.songTitle) {
      dom.songTitle.textContent = soundSolo
        ? (tab === 'amb' ? t('sound.amb') : t('music.title'))
        : t('sound.title');
    }
    if (dom.songSub) dom.songSub.textContent = t('music.subtitle');
    if (dom.songClose) dom.songClose.textContent = t('music.close');
    setSoundTab(tab || 'master');
    refreshSoundMenu();
    dom.songOverlay.hidden = false;
    requestAnimationFrame(() => dom.songOverlay.classList.add('show'));
  }

  // 钢琴 = 音乐，窗户 = 环境，各自独立；HUD“声音”才显示三个 tab。
  function openSongMenu() { openSoundMenu('music', true); }

  function closeSongMenu() {
    if (!dom.songOverlay || dom.songOverlay.hidden) return;
    dom.songOverlay.classList.remove('show');
    setTimeout(() => { dom.songOverlay.hidden = true; }, 220);
  }

  if (dom.songClose) dom.songClose.addEventListener('click', closeSongMenu);
  if (dom.songOverlay) dom.songOverlay.addEventListener('click', (e) => {
    if (e.target === dom.songOverlay) closeSongMenu();
  });
  for (let i = 0; i < dom.soundTabs.length; i++) {
    const b = dom.soundTabs[i];
    if (b) b.addEventListener('click', () => setSoundTab(b.dataset.tab));
  }
  if (dom.soundMasterBtn) dom.soundMasterBtn.addEventListener('click', () => {
    SNK.bgm.setEnabled(!SNK.bgm.enabled());
    SNK.bgm.resume();
    refreshSoundMenu();
  });
  if (dom.soundMusicBtn) dom.soundMusicBtn.addEventListener('click', () => {
    SNK.bgm.setMusicEnabled(!SNK.bgm.musicEnabled());
    SNK.bgm.resume();
    refreshSoundMenu();
  });
  if (dom.soundPlayBtn) dom.soundPlayBtn.addEventListener('click', () => {
    SNK.bgm.setMusicEnabled(!SNK.bgm.musicEnabled());
    SNK.bgm.resume();
    refreshSoundMenu();
  });
  if (dom.soundAmbBtn) dom.soundAmbBtn.addEventListener('click', () => {
    SNK.bgm.setAmbEnabled(!SNK.bgm.ambEnabled());
    refreshSoundMenu();
  });
  if (dom.soundMasterRange) dom.soundMasterRange.addEventListener('input', () => {
    SNK.bgm.setVolume(Number(dom.soundMasterRange.value));
  });
  if (dom.soundMusicRange) dom.soundMusicRange.addEventListener('input', () => {
    SNK.bgm.setMusicVolume(Number(dom.soundMusicRange.value));
  });
  if (dom.soundAmbRange) dom.soundAmbRange.addEventListener('input', () => {
    SNK.bgm.setAmbVolume(Number(dom.soundAmbRange.value));
  });
  if (dom.soundModes) dom.soundModes.addEventListener('click', (e) => {
    const b = e.target.closest('.sound-mode');
    if (!b || !SNK.bgm.setPlayMode) return;
    SNK.bgm.setPlayMode(b.dataset.mode);
    refreshSoundMenu();
  });
  if (dom.soundFlags) dom.soundFlags.addEventListener('click', (e) => {
    const b = e.target.closest('.sound-flag');
    if (!b || !SNK.bgm.setAmbientFlag) return;
    const key = b.dataset.flag;
    const cur = SNK.bgm.ambientFlags()[key];
    SNK.bgm.setAmbientFlag(key, !cur);
    refreshSoundMenu();
  });
  if (dom.ambTimeBtn) dom.ambTimeBtn.addEventListener('click', cycleAmbTime);
  if (SNK.bgm && SNK.bgm.onchange) SNK.bgm.onchange(refreshSoundMenu);

  // ================================================================
  // 球杆架：对局设置（项目 + 双方选手）
  // ================================================================
  let setupMode = 'classic';

  function syncSetupUI() {
    if (!dom.setupModes) return;
    const btns = dom.setupModes.querySelectorAll('.sound-mode');
    for (let i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', btns[i].dataset.mode === setupMode);
    }
  }

  function openSetupMenu() {
    if (!dom.setupOverlay) return;
    setupMode = G.gameMode;
    if (dom.setupSeatA && dom.seatASelect) {
      dom.setupSeatA.innerHTML = dom.seatASelect.innerHTML;
      dom.setupSeatA.value = dom.seatASelect.value;
    }
    if (dom.setupSeatB && dom.seatBSelect) {
      dom.setupSeatB.innerHTML = dom.seatBSelect.innerHTML;
      dom.setupSeatB.value = dom.seatBSelect.value;
    }
    syncSetupUI();
    dom.setupOverlay.hidden = false;
    requestAnimationFrame(() => dom.setupOverlay.classList.add('show'));
  }

  function closeSetupMenu() {
    if (!dom.setupOverlay || dom.setupOverlay.hidden) return;
    dom.setupOverlay.classList.remove('show');
    setTimeout(() => { dom.setupOverlay.hidden = true; }, 220);
  }

  function startSetup() {
    const a = dom.setupSeatA ? dom.setupSeatA.value : 'human';
    const b = dom.setupSeatB ? dom.setupSeatB.value : 'master';
    try { localStorage.setItem('snk.seats', JSON.stringify({ a: a, b: b })); } catch (e) { /* ignore */ }
    if (dom.seatASelect) dom.seatASelect.value = a;
    if (dom.seatBSelect) dom.seatBSelect.value = b;
    closeSetupMenu();
    if (setupMode !== G.gameMode) {
      if (dom.modeSelect) {
        dom.modeSelect.value = setupMode;
        dom.modeSelect.dispatchEvent(new Event('change'));
      }
      return;
    }
    applySeats();
  }

  if (dom.setupModes) dom.setupModes.addEventListener('click', (e) => {
    const b = e.target.closest('.sound-mode');
    if (!b) return;
    setupMode = b.dataset.mode;
    syncSetupUI();
  });
  if (dom.setupStart) dom.setupStart.addEventListener('click', startSetup);
  if (dom.setupClose) dom.setupClose.addEventListener('click', closeSetupMenu);
  if (dom.setupOverlay) dom.setupOverlay.addEventListener('click', (e) => {
    if (e.target === dom.setupOverlay) closeSetupMenu();
  });

  // ================================================================
  //  挂历 / 挂钟：显示本机日期时间，打开期间每秒刷新
  // ================================================================
  let calTimer = null;

  function renderCalendar() {
    if (!dom.calGrid) return;
    const now = new Date();
    const zh = SNK.i18n.lang === 'zh';
    const loc = zh ? 'zh-CN' : 'en-US';
    if (dom.calTitle) dom.calTitle.textContent = t('cal.title');
    if (dom.calClose) dom.calClose.textContent = t('cal.close');
    if (dom.calClock) {
      dom.calClock.textContent = now.toLocaleTimeString(loc, {
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    }
    if (dom.calSub) {
      dom.calSub.textContent = now.toLocaleDateString(loc, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
      }) + ' · ' + t('cal.today') + ' ' + now.getDate();
    }
    const wd = zh ? ['日', '一', '二', '三', '四', '五', '六']
                  : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const y = now.getFullYear(), m = now.getMonth();
    const first = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    dom.calGrid.innerHTML = '';
    for (let i = 0; i < 7; i++) {
      const h = document.createElement('div');
      h.className = 'cal-wd'; h.textContent = wd[i];
      dom.calGrid.appendChild(h);
    }
    for (let i = 0; i < first; i++) {
      const e = document.createElement('div');
      e.className = 'cal-day empty';
      dom.calGrid.appendChild(e);
    }
    for (let d = 1; d <= days; d++) {
      const c = document.createElement('div');
      c.className = 'cal-day' + (d === now.getDate() ? ' today' : '');
      c.textContent = String(d);
      dom.calGrid.appendChild(c);
    }
  }

  function openCalendar() {
    if (!dom.calendarOverlay) return;
    renderCalendar();
    dom.calendarOverlay.hidden = false;
    requestAnimationFrame(() => dom.calendarOverlay.classList.add('show'));
    if (calTimer) clearInterval(calTimer);
    calTimer = setInterval(renderCalendar, 1000);
  }

  function closeCalendar() {
    if (!dom.calendarOverlay || dom.calendarOverlay.hidden) return;
    if (calTimer) { clearInterval(calTimer); calTimer = null; }
    dom.calendarOverlay.classList.remove('show');
    setTimeout(() => { dom.calendarOverlay.hidden = true; }, 220);
  }

  if (dom.calClose) dom.calClose.addEventListener('click', closeCalendar);
  if (dom.calendarOverlay) dom.calendarOverlay.addEventListener('click', (e) => {
    if (e.target === dom.calendarOverlay) closeCalendar();
  });

  // ================================================================
  //  AI 调度
  // ================================================================
  function maybeScheduleAI() {
    if (G.tutorial) return;
    const p = G.players[G.currentPlayer];
    if (!p || p.type !== 'ai') return;
    if (G.state !== 'aim') return;
    if (G.paused) return;                 // 暂停中：不再排下一杆

    const token = ++G.aiToken;
    G.pendingKind = '';                   // 新的决策排期 → 上一杆留下的 kind 作废
    G.aiThinking = true;
    updateHUD();

    // 先让"思考中"提示画出来，再搜索。有 Worker 时搜索在线程池里跑，
    // 主线程只等结果；没有 Worker 时自动退回原来的同步 decide()。
    setTimeout(async () => {
      if (token !== G.aiToken) return;
      if (G.state !== 'aim') return;
      if (G.paused) return;
      if (G.players[G.currentPlayer].type !== 'ai') return;

      let decision = null;
      const opts = { level: p.level, budgetMs: budgetFor(p.level) };
      try {
        decision = (C.aiPool && C.aiPool.available())
          ? await C.aiPool.decide(publicState(), G.balls, opts)
          : C.ai.decide(publicState(), G.balls, opts);
      } catch (e) {
        console.warn('AI 决策异常，改用兜底', e);
      }
      if (token !== G.aiToken) return;
      if (G.state !== 'aim') return;
      if (!decision || !decision.shot) {
        decision = { shot: { angle: G.aimAngle, power: 9, spinX: 0, spinY: 0 }, kind: 'fallback', reason: 'Nothing found — playing a basic shot' };
      }
      // 出杆前合法性护栏：human error 可能把合法杆改成先碰彩球。
      // 花一次模拟换“不会连续犯规”，比省这点 CPU 重要。
      decision = C.ai.guardDecision(publicState(), G.balls, decision, p.level);

      G.aiThinking = false;
      applyAIShot(decision, token);
    }, paced(THINK_BASE * (0.78 + Math.random() * 0.75) *
      (0.9 + Math.min(0.5, G.balls.reduce((n, b) => n + (b.isOnTable() ? 1 : 0), 0) / 40)),
      p.level));
  }

  function applyAIShot(d, token) {
    const shot = d.shot;
    G.aimAngle = shot.angle;
    G.spinX = shot.spinX || 0;
    G.spinY = shot.spinY || 0;
    G.pitchDeg = 0;             // AI 的搜索假设平杆，绝不能继承人类设的俯仰
    G.power = C.clamp(shot.power, 0, C.MAX_POWER);
    G.lastReason = d.reason || '';
    updatePowerDisplay();
    updateHUD();

    const tag = d.kind === 'safety' ? tr('Safety') + ' · '
      : (d.kind === 'pot' ? tr('Pot') + ' · ' : tr('Shot') + ' · ');
    showMsg(tag + (tr(d.reason || 'AI shot')), '', 1600);

    // 让玩家看清瞄准线和走位预览，再出杆
    setTimeout(() => {
      if (token !== G.aiToken) return;
      if (G.state !== 'aim') return;
      if (G.paused) return;
      // kind 只在这里、shoot() 前一行写：aiToken 一失效这段排期就作废，
      // 脏 kind 不会留到下一杆去污染统计。
      G.pendingKind = d.kind || '';
      G.state = 'powering';
      shoot();
    }, paced(TRACE_BASE * (0.85 + Math.random() * 0.55), G.players[G.currentPlayer].level));
  }

  // ================================================================
  //  瞄准预览（真实模拟）
  // ================================================================
  let previewCache = null;
  let previewKey = '';

  function getPreview() {
    if (G.guideMode === 0) return null;                 // 全无：连模拟都不跑
    if (!G.cueBall || !G.cueBall.isOnTable()) return null;
    if (G.state === 'moving' || G.state === 'placing' || G.state === 'over') return null;
    // 俯仰、后斯诺克夹紧、cos 力度损失全部在 strike() 里做。
    // 预览只要把**同一组原始参数**交给 sim.js，就不会和实机算出两种结果。
    const base = G.power < C.MIN_POWER ? 8 : G.power;

    const key = [
      G.aimAngle.toFixed(4), base.toFixed(2),
      G.spinX.toFixed(3), G.spinY.toFixed(3), G.pitchDeg,
      G.currentPlayer, G.ballsVersion, G.cueBall.x.toFixed(2), G.cueBall.y.toFixed(2),
    ].join('|');
    if (key === previewKey && previewCache) return previewCache;
    previewKey = key;
    previewCache = C.sim.simulateShot(
      G.balls,
      {
        angle: G.aimAngle, power: base,
        spinX: G.spinX, spinY: G.spinY, pitchDeg: G.pitchDeg,
      },
      { track: true }
    );
    previewCache.angle = G.aimAngle;
    return previewCache;
  }

  // ================================================================
  //  绘制
  // ================================================================
  function render() {
    ctx.clearRect(0, 0, C.W, C.H);
    const effSpin = effectiveSpin();
    const potEvents = potFxQueue.splice(0);

    // 3D 模式：台面/球/球杆全交给 three.js，#gc 只当透明输入层
    if (use3d) {
      const pv3d = (G.state === 'aim' || G.state === 'powering' || G.state === 'dragging' || G.state === 'stroking') ? getPreview() : null;
      R3D.render({
        balls: G.balls,
        cueBall: G.cueBall,
        aimAngle: G.aimAngle,
        power: G.power,
        spinX: effSpin.sx, spinY: effSpin.sy,
        state: G.state,
        humanTurn: humanTurn(),
        fpView: !!G.fpView,
        fpAim: fpAimActive(),
        preview: pv3d,
        guideMode: G.guideMode,
        pitchDeg: effSpin.pitchDeg,
        tutorialZone: (G.tutorial && G.tutorial.zone) ? G.tutorial.zone : null,
        plan: G.plan,
        chalks: G.chalks,
        strokePull: G.stroke ? G.stroke.pull : 0,
        trail: G.trail,
        trailTime: G.trailTime,
        firstContact: live.firstContactBall,
        onLabel: (G.state === 'over') ? null : R.ballOn(publicState(), G.balls).label,
        potEvents: potEvents,
      });
      return;
    }

    RENDER.drawTable(ctx);

    // 库边粉块：只画在库边木框上，不碰台呢
    if (G.chalks && G.chalks.length) {
      for (const c of G.chalks) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot || 0);
        // 上彩下黑：粉块下半是黑色底座，上半是彩色粉面
        ctx.fillStyle = '#141414';
        ctx.fillRect(-5, -0.5, 10, 4);
        ctx.fillStyle = c.css;
        ctx.fillRect(-5, -3.5, 10, 3);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-5, -3.5, 10, 7);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(-4, -2.7, 8, 1.3);
        ctx.restore();
      }
    }

    // 教学目标圈：白球最终位置 / 袋口 / 需要碰到的球
    if (G.tutorial && G.tutorial.zone) {
      const z = G.tutorial.zone;
      ctx.save();
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,217,61,0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,61,0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 开球摆白球：把 D 区淡淡地高亮出来，提示"只能放在这里"
    if (G.state === 'placing' && C.TABLE_MODE === 'snooker') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(C.BAULK_X, C.CY2, C.DR, Math.PI / 2, Math.PI * 1.5, false);
      ctx.lineTo(C.BAULK_X, C.CY2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(110, 210, 255, 0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(150, 225, 255, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    const on = (G.state === 'over') ? null : R.ballOn(publicState(), G.balls);

    if (G.state === 'aim' || G.state === 'powering' || G.state === 'dragging' || G.state === 'stroking') {
      RENDER.drawTargets(ctx, G.balls, on);
      if (G.guideMode > 0) RENDER.drawPreview(ctx, G.cueBall, getPreview(), G.aimAngle, G.guideMode);
    }

    RENDER.drawBalls(ctx, G.balls, G.cueBall, effSpin.sx, effSpin.sy, G.aimAngle, effSpin.pitchDeg);
    if (G.plan) drawPlanOverlay(ctx);

    // 上一杆轨迹回放：停杆后 1.6 秒内淡出
    if (G.trailTime && G.trail.length && G.state !== 'moving') {
      const age = (performance.now() - G.trailTime) / 1000;
      if (age < 1.6) RENDER.drawTrail(ctx, G.trail, 0.55 * (1 - age / 1.6));
      else { G.trail = []; G.trailTime = 0; }
    }

    if (G.state === 'aim' || G.state === 'powering' || G.state === 'dragging' || G.state === 'stroking') {
      // 球杆按实际仰角画（被挡时已由 fitContact 抬到最低安全角）
      RENDER.drawCue(ctx, G.cueBall, G.aimAngle, G.power, G.state,
        effSpin.pitchDeg, G.stroke ? G.stroke.pull : 0);
    }

    // 白球脉冲
    if (G.cueBall && G.cueBall.isOnTable() &&
        (G.state === 'aim' || G.state === 'powering' || G.state === 'placing' || G.state === 'dragging')) {
      ctx.save();
      const pulse = Math.sin(Date.now() * 0.004) * 0.15 + 0.25;
      const g = ctx.createRadialGradient(G.cueBall.x, G.cueBall.y, C.BALL_R * 0.5,
        G.cueBall.x, G.cueBall.y, C.BALL_R * 3);
      g.addColorStop(0, `rgba(255,255,255,${pulse * 0.4})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(G.cueBall.x, G.cueBall.y, C.BALL_R * 3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function renderSpinPad() {
    if (!spinCtx) return;
    const human = G.players[G.currentPlayer].type === 'human';
    const eff = effectiveSpin();
    RENDER.drawSpinPad(spinCtx, spinPad.width, eff.sx, eff.sy, human,
      eff.pitchDeg, eff);
    if (dom.spinText) {
      let txt = tr(RENDER.spinText(eff.sx, eff.sy));
      if (eff.raised && eff.requiredDeg >= (SNK.cueClear ? SNK.cueClear.NOTICE_DEG : 6)) {
        txt += ' · ' + t('ui.cueRaised', { deg: Math.round(eff.pitchDeg) });
      }
      dom.spinText.textContent = txt;
    }
  }

  // ================================================================
  //  主循环
  // ================================================================
  // 物理固定 60 Hz：一“帧”物理永远是 1/60 秒，与显示器刷新率/CPU 快慢无关。
  // 旧版一帧推一步：170 Hz 屏幕上球速是 60 Hz 的 2.8 倍 —— 用户实测到了。
  const PHYS_HZ = 60;
  const PHYS_STEP_MS = 1000 / PHYS_HZ;
  const MAX_FRAME_MS = 100;         // 切标签页/断点回来时，别补跑几秒的物理
  const MAX_CATCHUP_STEPS = 8;      // 4× 速度 + 30 fps 正好 8 步
  let lastFrameMs = performance.now();
  let aimHoldDir = 0, aimHoldT = 0;
  let physAccMs = 0;

  function loop(ts) {
    const now = typeof ts === 'number' ? ts : performance.now();
    const dtMs = C.clamp(now - lastFrameMs, 0, MAX_FRAME_MS);
    lastFrameMs = now;

    // 动画速度 = 每秒多少组 60Hz 物理步。物理参数本身一步都不改。
    if (G.state === 'moving') {
      physAccMs += dtMs * G.animSpeed;
      let steps = Math.floor(physAccMs / PHYS_STEP_MS);
      if (steps > MAX_CATCHUP_STEPS) {
        steps = MAX_CATCHUP_STEPS;
        physAccMs = 0;                 // 积压太多就丢弃，宁可卡一下也不要暴走
      } else {
        physAccMs -= steps * PHYS_STEP_MS;
      }
      while (steps-- > 0 && G.state === 'moving') {
        tickPhysics();
      }
      if (G.state !== 'moving') physAccMs = 0;   // 停稳/结算，别把余量带进下一杆
    } else {
      physAccMs = 0;
    }

    // 出杆动画走真实时间（不跟 0.5×~4× 缩放）
    if (G.state === 'stroking') updateStroke(dtMs);

    // 按住横向键：指数加速瞄准。F 慢速 0.01→0.10°/帧；
    // 正常 0.05→0.25°/帧；时间常数 0.9s，像 log 一样先快后慢地逼近上限。
    let aimDir = 0;
    if (G.keysPressed['a'] || G.keysPressed['A'] || G.keysPressed['h'] || G.keysPressed['H'] ||
        G.keysPressed['ArrowLeft']) aimDir -= 1;
    if (G.keysPressed['d'] || G.keysPressed['D'] || G.keysPressed['l'] || G.keysPressed['L'] ||
        G.keysPressed['ArrowRight']) aimDir += 1;
    if (aimDir !== aimHoldDir) { aimHoldDir = aimDir; aimHoldT = 0; }
    const aimShift = !!G.keysPressed['Shift'];
    const aimCtrl = !!(G.keysPressed['Control'] || G.keysPressed['Meta']);
    if (aimDir && !aimShift) {
      if (G.state === 'aim' && humanTurn() && !G.fpObserve &&
          G.cueBall && G.cueBall.isOnTable()) {
        aimHoldT += dtMs / 1000;
        const slow = G.preciseMode || aimCtrl;
        const minD = slow ? C.AIM_RAMP_SLOW_MIN : C.AIM_RAMP_MIN;
        const maxD = slow ? C.AIM_RAMP_SLOW_MAX : C.AIM_RAMP_MAX;
        const k = 1 - Math.exp(-aimHoldT / C.AIM_RAMP_TAU);
        const stepDeg = minD + (maxD - minD) * k;
        G.aimAngle = C.normAngle(G.aimAngle + aimDir * stepDeg * Math.PI / 180 * (dtMs / (1000 / 60)));
        setAimLock(true);
      }
    } else {
      aimHoldT = 0;
    }

    // 按住方向键持续调力度（瞄准状态一直有效）。按 60Hz 的步长折算成真实时间，
    // 这样 170Hz 屏幕上不会变成 3 倍速。
    if (G.state === 'aim' && humanTurn() && !G.fpObserve &&
        G.cueBall && G.cueBall.isOnTable()) {
      const ctrlDown = !!(G.keysPressed['Control'] || G.keysPressed['Meta']);
      const shiftDown = !!G.keysPressed['Shift'];
      // Ctrl 慢速加减力度；Shift（加塞）和 Ctrl+Shift（俯仰）不推进力度
      const step = 0.12 * (dtMs / PHYS_STEP_MS) *
        ((ctrlDown || G.preciseMode) && !shiftDown ? 0.25 : 1);
      let d = 0;
      if (!shiftDown) {
        if (G.keysPressed['w'] || G.keysPressed['W'] || G.keysPressed['k'] || G.keysPressed['K'] ||
            G.keysPressed['ArrowUp']) d += step;
        if (G.keysPressed['s'] || G.keysPressed['S'] || G.keysPressed['j'] || G.keysPressed['J'] ||
            G.keysPressed['ArrowDown']) d -= step;
      }
      if (d) { G.power = C.clamp(G.power + d, 0, C.MAX_POWER); updatePowerDisplay(); }
    }

    // 后斯诺克：每帧按当前瞄准方向重算"背后有没有东西挡杆"。
    // 显示和预览用 effectiveSpin() 夹；真正的击球由 strike() 再夹一次。
    refreshCueClear();

    // 瞄准角度读数（度，三位小数）。0.001° 的微调需要这个反馈才有意义。
    if (dom.aimReadout) {
      const showAim = humanTurn() && G.state === 'aim' && G.cueBall && G.cueBall.isOnTable();
      const txt = showAim
        ? ((G.aimAngle * 180 / Math.PI + 360) % 360).toFixed(3) + '°'
        : '';
      if (dom.aimReadout.textContent !== txt) dom.aimReadout.textContent = txt;
    }

    // 力度条：人类回合、瞄准中就显示（里面还有 "Shoot" 按钮）
    dom.powerWrap.classList.toggle('show',
      humanTurn() && (G.state === 'aim' || G.state === 'placing'));

    // 3D Orbit 里人类回合可以瞄准了：光标从"抓镜头"切成准星，
    // 但真的按住拖拽时仍由 .dragging 覆盖成 grabbing（见 CSS）。
    const orbitAim = orbitView && humanTurn() && G.state === 'aim';
    if (orbitAim !== orbitAimPrev) {
      orbitAimPrev = orbitAim;
      document.body.classList.toggle('orbit-aim', orbitAim);
    }

    render();
    renderSpinPad();
    requestAnimationFrame(loop);
  }

  function updatePowerDisplay() {
    const pct = Math.round(G.power / C.MAX_POWER * 100);
    const vertical = document.documentElement.classList.contains('mobile');
    if (vertical) {
      // 手机：竖条在侧边，从下往上长
      dom.powerFill.style.width = '100%';
      dom.powerFill.style.height = pct + '%';
      if (dom.powerKnob) {
        dom.powerKnob.style.left = '50%';
        dom.powerKnob.style.top = 'auto';
        dom.powerKnob.style.bottom = 'calc(' + pct + '% - 11px)';
        dom.powerKnob.style.transform = 'translateX(-50%)';
      }
    } else {
      dom.powerFill.style.width = pct + '%';
      dom.powerFill.style.height = '100%';
      if (dom.powerKnob) {
        dom.powerKnob.style.left = 'calc(' + pct + '% - 6px)';
        dom.powerKnob.style.top = '50%';
        dom.powerKnob.style.bottom = 'auto';
        dom.powerKnob.style.transform = '';
      }
    }
    dom.powerValue.textContent = pct + '%';
    dom.powerLabel.style.opacity = G.power >= C.MIN_POWER ? '0' : '1';
  }

  // ================================================================
  //  输入：台面
  // ================================================================
  function cpos(e) {
    const rect = canvas.getBoundingClientRect();
    const scX = canvas.width / rect.width, scY = canvas.height / rect.height;
    const cx = (e.touches ? e.touches[0].clientX : e.clientX);
    const cy = (e.touches ? e.touches[0].clientY : e.clientY);
    return { x: (cx - rect.left) * scX, y: (cy - rect.top) * scY };
  }

  function humanTurn() {
    return G.players[G.currentPlayer].type === 'human';
  }

  // 第一人称：瞄准位（母球后方） vs 击球后环视位（180cm 绕台）
  function fpAimActive() {
    return !!G.fpView && !G.fpObserve && humanTurn() &&
      (G.state === 'aim' || G.state === 'powering' || G.state === 'dragging' ||
       G.state === 'stroking' || G.state === 'placing');
  }
  function fpOrbitActive() {
    return !!G.fpView && !fpAimActive();
  }

  // ----------------------------------------------------------------
  //  后斯诺克：本杆可击球面
  // ----------------------------------------------------------------
  // 只在这几个"要出杆"的状态下算；球在动/结算时没有意义。
  function refreshCueClear() {
    G.cueClear = null;
    if (!SNK.cueClear || !G.cueBall || !G.cueBall.isOnTable()) return null;
    if (G.state !== 'aim' && G.state !== 'powering' &&
        G.state !== 'dragging' && G.state !== 'stroking') return null;
    G.cueClear = SNK.cueClear.analyze(G.balls, G.cueBall, G.aimAngle);

    // 自动抬杆：把当前击点、当前俯仰交给同一份 fitContact，算出实际仰角。
    const fit = SNK.cueClear.fitContact(G.cueClear, G.spinX, G.spinY,
      G.pitchDeg * Math.PI / 180);
    G.cueClear.fit = fit;
    G.cueClear.hardSy = SNK.cueClear.minReachableSy(G.cueClear, fit.sx);

    // 被迫抬杆且角度明显时提示一次（远处的库边 2° 不算）。
    const raised = fit.raised && fit.requiredDeg >= SNK.cueClear.NOTICE_DEG &&
      humanTurn() && !G.snookerNotice && !G.tutorial;
    const visit = (G.stats && G.stats[G.currentPlayer])
      ? (G.stats[G.currentPlayer].visits || 0) : 0;
    const key = raised
      ? G.currentPlayer + '|' + visit + '|' + (fit.kind || '')
      : '';
    if (raised && key !== G.cueBlockNotice) {
      G.cueBlockNotice = key;
      showMsg(t('msg.cueBlockedTitle'), t('msg.cueBlocked', {
        deg: Math.ceil(fit.requiredDeg),
      }), 3200);
    }
    return G.cueClear;
  }

  // 实际生效的击点/仰角。**不改 G.spinX/G.spinY 本身**——否则玩家只是
  // 把瞄准线扫过挡球，设置就会被永久顶到高杆，转开以后也回不来。
  function effectiveSpin() {
    const f = G.cueClear && G.cueClear.fit;
    if (f) {
      // 玩家主动抬杆还会带来高杆增量；盘面显示的是最终真正打到的点。
      const tip = C.effectiveTip(f.sx, f.sy, G.pitchDeg * Math.PI / 180);
      return {
        sx: tip.sx, sy: tip.sy,
        pitchDeg: f.pitchRad * 180 / Math.PI,
        requiredDeg: f.requiredDeg,
        raised: f.raised,
        clamped: f.clamped,
        hardSy: G.cueClear.hardSy,
      };
    }
    const tip = C.effectiveTip(G.spinX, G.spinY, G.pitchDeg * Math.PI / 180);
    return {
      sx: tip.sx, sy: tip.sy, pitchDeg: G.pitchDeg,
      requiredDeg: 0, raised: false,
      clamped: false, hardSy: -C.SPIN_MAX,
    };
  }

  function aimAt(px, py) {
    if (!G.cueBall || !G.cueBall.isOnTable()) return;
    const dx = px - G.cueBall.x, dy = py - G.cueBall.y;
    if (Math.hypot(dx, dy) < 6) return;
    // 不做插值：鼠标位置就是瞄准方向。旧的 0.15 平滑会让轨迹线明显慢半拍。
    G.aimAngle = C.normAngle(Math.atan2(dy, dx));
  }

  // ---------- 瞄准锁定 ----------
  // 玩法：鼠标移动 = 连续瞄准；点一下台面 = 把当前方向**定住**；
  // 再点一下 = 解锁，又能重新移动。走的是成熟台球游戏的"锁定/释放"，不是拖拽出杆。
  // 锁定期间鼠标怎么移都不改方向（mousemove 里挡掉），所以必须给视觉反馈 ——
  // 左上角那块 chip + 光标的形状变化，见 css 的 .aim-chip / body.aim-locked。
  // 微调（滚轮、Shift+←→）会**自动锁定**：不锁的话下一次 mousemove 会用 0.15 的插值
  // 把刚调好的角度瞬间拽回鼠标位置，微调等于白做。
  let aimChipTimer = null;

  // silent = 用户没主动锁定（出杆后复位、开局、换人），只改状态，不弹提示
  function setAimLock(on, silent) {
    if (G.aimLocked === on) return;
    G.aimLocked = on;
    document.body.classList.toggle('aim-locked', on);

    const chip = dom.aimChip;
    if (chip && silent) { chip.classList.remove('show'); return; }
    if (chip) {
      chip.textContent = on
        ? tr(mobileUI()
            ? 'Aim locked · tap to move · ← → to fine-tune'
            : 'Aim locked · click to move · wheel or ← → to fine-tune')
        : tr(mobileUI() ? 'Tap the table to lock the aim' : 'Click the table to lock the aim');
      chip.classList.toggle('locked', on);
      chip.classList.add('show');
      if (aimChipTimer) clearTimeout(aimChipTimer);
      // 解锁后的提示只是"教一次"，1.8s 就收；锁定中则常驻（状态提示）
      aimChipTimer = setTimeout(() => {
        aimChipTimer = null;
        if (!G.aimLocked) chip.classList.remove('show');
      }, 1800);
    }
  }

  // 所有"微调方向"的入口都走这里：先锁定，再加法。
  // dir=+1 顺时针、dir=-1 逆时针（屏幕坐标 y 向下，所以 +角度 = 顺时针，看着就是往右转）。
  function nudgeAim(dir, step) {
    setAimLock(true);
    G.aimAngle = C.normAngle(G.aimAngle + dir * step);
  }

  // 拖力度条时不要顺便改瞄准方向——两个控件都压在台面上。
  let powerDragging = false;


  canvas.addEventListener('mousemove', e => {
    const p = cpos(e);
    G.mx = p.x; G.my = p.y;
    placingLastClient.x = e.clientX; placingLastClient.y = e.clientY;
    if (G.plan) return;
    // 第一人称：鼠标相对移动转方向（点台面锁定后不再转）
    if (G.fpView) {
      if (!humanTurn() || powerDragging) return;
      if (G.state === 'aim' && !G.fpObserve && G.cueBall && G.cueBall.isOnTable() && !G.aimLocked &&
          !(R3D && R3D.firstPersonLooking && R3D.firstPersonLooking())) {
        const dx = e.movementX || 0;
        if (dx) G.aimAngle = C.normAngle(G.aimAngle + dx * 0.0026);
      } else if (G.state === 'placing' && G.cueBall && G.cueBall.isOnTable() &&
                 R3D && R3D.pickTable) {
        // 键盘刚移动过白球：鼠标要主动走出 30px 才重新接管，
        // 否则鼠标的 1~2px 抖动会立刻把球拽回光标位置。
        if (placingKeyboardMode) {
          if (placingMouseAnchor) {
            const d = Math.hypot(e.clientX - placingMouseAnchor.x,
                                 e.clientY - placingMouseAnchor.y);
            if (d < 30) return;
          }
          placingKeyboardMode = false;
          placingMouseAnchor = null;
        }
        // 第一人称摆球：白球直接跟随光标，并夹在 D 区/台面内
        const q = R3D.pickTable(e.clientX, e.clientY);
        if (q) placeCueBallAt(q.x, q.y);
      }
      return;
    }
    // 轨道视角下鼠标优先属于镜头，但**人类回合仍然可以瞄准**：
    // 透视机不能用屏幕坐标直接当台面坐标，改由 R3D.pickTable() 射线求交。
    // 按住拖拽时 pointermove 在转镜头，这里不抢 —— 松手后悬停即可继续瞄。
    if (orbitEnabled()) {
      if (orbitView && !orbitDrag && humanTurn() && G.state === 'aim' &&
          G.cueBall && G.cueBall.isOnTable() &&
          R3D && R3D.pickTable) {
        const q = R3D.pickTable(e.clientX, e.clientY);
        if (q) { G.mx = q.x; G.my = q.y; aimAt(q.x, q.y); }
      }
      return;
    }
    if (!humanTurn() || powerDragging) return;

    // 鼠标（含按住拖动）**只改方向**，永远不出杆。
    // 锁定期间直接跳过 —— 这就是"按下后就定住、再按一下才能继续移动"的那一半。
    if (G.state === 'aim' && G.cueBall.isOnTable() && !G.aimLocked) {
      aimAt(G.mx, G.my);
    }
    if (G.state === 'placing' && G.cueBall.isOnTable() && G.draggingCueBall) {
      const dx = G.mx - C.BAULK_X, dy = G.my - C.CY2;
      if (Math.hypot(dx, dy) <= C.DR && G.mx <= C.BAULK_X) {
        if (!C.ballOverlaps(G.balls, G.mx, G.my, G.cueBall)) {
          G.cueBall.x = G.mx; G.cueBall.y = G.my;
        }
      }
    }
  });

  canvas.addEventListener('mousedown', e => {
    if (G.plan) {
      if (e.button !== 0) return;
      let q = cpos(e);
      if (use3d && orbitEnabled() && R3D && R3D.pickTable) {
        const hit = R3D.pickTable(e.clientX, e.clientY);
        if (hit) q = hit;
      }
      G.mx = q.x; G.my = q.y;
      handlePlannerClick(q.x, q.y);
      return;
    }
    if (G.fpView) {
      if (e.button !== 0) return;
      if (G.plan && R3D && R3D.pickTable) {
        const q = R3D.pickTable(e.clientX, e.clientY);
        if (q) handlePlannerClick(q.x, q.y);
        return;
      }
      if (!humanTurn() || !G.cueBall || !G.cueBall.isOnTable()) return;
      if (G.state === 'aim' && !G.fpObserve) { setAimLock(!G.aimLocked); return; }
      if (G.state === 'placing') {
        const q = (R3D && R3D.pickTable) ? R3D.pickTable(e.clientX, e.clientY) : null;
        if (q) placeCueBallAt(q.x, q.y);
        confirmPlacement();
        G.draggingCueBall = false;
        return;
      }
      return;
    }
    if (orbitEnabled()) return;
    if (e.button !== 0 || !humanTurn()) return;
    // 瞄准中：点台面 = 锁定 / 解锁（切换），不出杆。出杆只认空格和 Shoot 按钮，
    // 免得"想定住方向"的那一下把球打出去。
    if (G.state === 'aim' && G.cueBall.isOnTable()) {
      setAimLock(!G.aimLocked);
      return;
    }
    // 摆白球：点 D 区任意位置就把球放过去，然后可以继续按住拖。
    // 旧版必须先点中球才能开始拖，开球时很容易以为"不能摆"。
    if (G.state === 'placing' && G.cueBall.isOnTable()) {
      const dx = G.mx - C.BAULK_X, dy = G.my - C.CY2;
      const inD = Math.hypot(dx, dy) <= C.DR && G.mx <= C.BAULK_X;
      const hitBall = Math.hypot(G.mx - G.cueBall.x, G.my - G.cueBall.y) <= C.BALL_R + 8;
      if (inD && !C.ballOverlaps(G.balls, G.mx, G.my, G.cueBall)) {
        G.cueBall.x = G.mx;
        G.cueBall.y = G.my;
        G.draggingCueBall = true;
      } else if (hitBall) {
        G.draggingCueBall = true;
      }
    }
  });

  canvas.addEventListener('mouseup', () => {
    if (G.state === 'placing') G.draggingCueBall = false;
  });
  // 在画布外松手也要结束拖球，否则白球会一直跟着光标
  window.addEventListener('mouseup', () => { G.draggingCueBall = false; });

  canvas.addEventListener('mouseleave', () => { /* 瞄准状态不因移出画面而改变 */ });

  // 滚轮微调方向（成熟台球游戏的标配）。第八轮把步长收细到 ≈ 0.046° / 0.011°。
  // 滚轮上 = 逆时针（往左转），下 = 顺时针。
  // 观战时的滚轮是轨道相机缩放 —— 那个监听器一开始就 `if (!orbitEnabled()) return`，
  // 而 orbitEnabled() 要求 spectate()，所以两边不会同时命中。
  canvas.addEventListener('wheel', e => {
    if (orbitEnabled()) return;          // 轨道视角的滚轮是缩放镜头
    if (G.fpView && fpOrbitActive()) { e.preventDefault(); if (R3D.firstPersonZoom) R3D.firstPersonZoom(e.deltaY > 0 ? 1.06 : 0.94); return; }
    if (G.plan) return;
    if (!humanTurn() || G.state !== 'aim' || !G.cueBall.isOnTable()) return;
    e.preventDefault();                       // 别让页面跟着滚
    const step = e.shiftKey ? C.AIM_STEP_FINE : C.AIM_STEP_COARSE;
    nudgeAim(e.deltaY < 0 ? -1 : 1, step);
  }, { passive: false });

  // 触摸：未锁定时按下拖动 = 瞄准，**抬手即定住**（触摸没有"悬停瞄准"这东西）；
  // 已锁定时点一下 = 解锁。和鼠标是同一套语义，只是"按下/抬起"分了工。
  // touchAimed：本次触摸到底是不是在瞄准 —— 不解锁那次抬手不能再把它锁回去，
  // 否则"点一下解锁"会被同一次触摸的 touchend 立刻撤销，等于点不动。
  let touchAimed = false;
  let touchMoved = false;
  let fpLastTouchX = 0;
  let fpTouchOrbit = null;
  let touchWasLocked = false;
  // 双指缩放（mobile.js 接管）：只要这一次触摸里出现过第二根手指，
  // 整次触摸就不再算"瞄准"，抬手也不能把方向锁上。
  let touchMulti = false;

  canvas.addEventListener('touchstart', e => {
    e.preventDefault();
    if (e.touches.length > 1) {
      touchMulti = true;
      touchAimed = false;
      return;
    }
    if (G.fpView) {
      if (G.plan && R3D && R3D.pickTable) {
        const q = R3D.pickTable(e.touches[0].clientX, e.touches[0].clientY);
        if (q) handlePlannerClick(q.x, q.y);
        return;
      }
      // 击球后 / AI 回合：单指拖动绕台
      if (!fpAimActive()) {
        fpTouchOrbit = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        return;
      }
      if (!humanTurn() || !G.cueBall || !G.cueBall.isOnTable()) return;
      if (G.state === 'aim') {
        touchWasLocked = G.aimLocked;
        touchMoved = false;
        fpLastTouchX = e.touches[0].clientX;
        if (G.aimLocked) setAimLock(false);
        touchAimed = true;
        return;
      }
      if (G.state === 'placing') {
        placingKeyboardMode = false;
        placingMouseAnchor = null;
        const q = (R3D && R3D.pickTable) ? R3D.pickTable(e.touches[0].clientX, e.touches[0].clientY) : null;
        if (q) placeCueBallAt(q.x, q.y);
        G.draggingCueBall = true;
        return;
      }
      return;
    }
    let p = cpos(e);
    if (G.plan) {
      if (use3d && orbitEnabled() && R3D && R3D.pickTable) {
        const hit = R3D.pickTable(e.touches[0].clientX, e.touches[0].clientY);
        if (hit) p = hit;
      }
      G.mx = p.x; G.my = p.y;
      handlePlannerClick(p.x, p.y);
      return;
    }
    if (orbitEnabled()) return;
    G.mx = p.x; G.my = p.y;
    if (!humanTurn()) return;
    if (G.state === 'aim' && G.cueBall.isOnTable()) {
      touchWasLocked = G.aimLocked;
      touchMoved = false;
      if (G.aimLocked) {
        // 已锁定：这一下先解锁。如果接下来说的是拖动，就在同一次手势里
        // 继续瞄准、抬手再锁上；如果只是点一下（没动），就停在解锁状态。
        setAimLock(false);
      } else {
        aimAt(G.mx, G.my);
      }
      touchAimed = true;
    } else if (G.state === 'placing' && G.cueBall.isOnTable()) {
      const dx = G.mx - C.BAULK_X, dy = G.my - C.CY2;
      const inD = Math.hypot(dx, dy) <= C.DR && G.mx <= C.BAULK_X;
      if (inD && !C.ballOverlaps(G.balls, G.mx, G.my, G.cueBall)) {
        G.cueBall.x = G.mx;
        G.cueBall.y = G.my;
        G.draggingCueBall = true;
      }
    }
  }, { passive: false });

  canvas.addEventListener('touchend', e => {
    G.draggingCueBall = false;
    if (fpTouchOrbit) { fpTouchOrbit = null; return; }
    if (touchMulti) {
      if (!e.touches || e.touches.length === 0) touchMulti = false;
      touchAimed = false;
      return;
    }
    if (!touchAimed) return;
    touchAimed = false;
    if (!humanTurn()) return;
    if (G.state === 'aim' && G.cueBall.isOnTable()) {
      // 锁定状态的「点一下」= 纯解锁，不能再被这次抬手锁回去；
      // 拖动过（哪怕是从锁定状态开始拖）就在抬手时锁住，和鼠标点台面一致。
      if (!(touchWasLocked && !touchMoved)) setAimLock(true);
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', e => {
    e.preventDefault();
    if (e.touches.length > 1) { touchMulti = true; touchAimed = false; return; }
    if (touchMulti) return;
    if (G.fpView) {
      const tp = e.touches[0];
      if (fpTouchOrbit) {
        const dx = tp.clientX - fpTouchOrbit.x, dy = tp.clientY - fpTouchOrbit.y;
        fpTouchOrbit.x = tp.clientX; fpTouchOrbit.y = tp.clientY;
        if (R3D && R3D.firstPersonOrbit) R3D.firstPersonOrbit(dx, dy);
        return;
      }
      if (!humanTurn() || !G.cueBall || !G.cueBall.isOnTable()) return;
      if (G.state === 'aim' && !G.aimLocked &&
          !(R3D && R3D.firstPersonLooking && R3D.firstPersonLooking())) {
        const dx = tp.clientX - fpLastTouchX;
        fpLastTouchX = tp.clientX;
        if (dx) { G.aimAngle = C.normAngle(G.aimAngle + dx * 0.0035); touchMoved = true; }
      } else if (G.state === 'placing' && G.draggingCueBall) {
        const q = (R3D && R3D.pickTable) ? R3D.pickTable(tp.clientX, tp.clientY) : null;
        if (q) placeCueBallAt(q.x, q.y);
      }
      return;
    }
    if (orbitEnabled()) return;
    const p = cpos(e); G.mx = p.x; G.my = p.y;
    if (G.plan) return;
    if (!humanTurn()) return;
    if (G.state === 'aim' && G.cueBall.isOnTable() && !G.aimLocked) {
      aimAt(G.mx, G.my);
      touchMoved = true;
    } else if (G.state === 'placing' && G.cueBall.isOnTable() && G.draggingCueBall) {
      const dx = G.mx - C.BAULK_X, dy = G.my - C.CY2;
      if (Math.hypot(dx, dy) <= C.DR && G.mx <= C.BAULK_X &&
          !C.ballOverlaps(G.balls, G.mx, G.my, G.cueBall)) {
        G.cueBall.x = G.mx;
        G.cueBall.y = G.my;
      }
    }
  }, { passive: false });

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  // ================================================================
  //  输入：力度条（拖动改力度）+ 出杆按钮
  // ================================================================
  function setPowerFromClient(clientX, clientY) {
    if (!dom.powerTrack) return;
    const rect = dom.powerTrack.getBoundingClientRect();
    const vertical = document.documentElement.classList.contains('mobile');
    const t = vertical
      ? (rect.bottom - clientY) / Math.max(1, rect.height)
      : (clientX - rect.left) / Math.max(1, rect.width);
    G.power = C.clamp(t, 0, 1) * C.MAX_POWER;
    updatePowerDisplay();
  }

  if (dom.powerTrack) {
    const onDown = (e) => {
      if (!humanTurn() || G.state !== 'aim') return;
      powerDragging = true;
      setPowerFromClient(e.touches ? e.touches[0].clientX : e.clientX, e.touches ? e.touches[0].clientY : e.clientY);
      e.preventDefault();
    };
    dom.powerTrack.addEventListener('mousedown', onDown);
    dom.powerTrack.addEventListener('touchstart', onDown, { passive: false });
    window.addEventListener('mousemove', e => { if (powerDragging) setPowerFromClient(e.clientX, e.clientY); });
    window.addEventListener('touchmove', e => {
      if (powerDragging) setPowerFromClient(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    window.addEventListener('mouseup', () => { powerDragging = false; });
    window.addEventListener('touchend', () => { powerDragging = false; });
  }

  if (dom.shootBtn) {
    dom.shootBtn.addEventListener('click', () => {
      if (G.state === 'placing') {
        confirmPlacement();
        return;
      }
      if (canShoot()) shoot();
    });
  }

  // 方向微调按钮（← →）。单击一步；**按住连发**（成熟台球游戏的常规手感：
  // 先 350ms 延迟再每 60ms 一步，免得手一抖就过头）。
  function nudgeHold(btn, dir) {
    if (!btn) return;
    let delay = null, rep = null, lastDown = 0;
    const ready = () => humanTurn() && G.state === 'aim' && G.cueBall && G.cueBall.isOnTable();
    const stop = () => {
      if (delay) { clearTimeout(delay); delay = null; }
      if (rep) { clearInterval(rep); rep = null; }
    };
    const step = (fine) => {
      if (!ready()) return;
      nudgeAim(dir, fine ? C.AIM_STEP_FINE : C.AIM_STEP_COARSE);
    };
    // 键盘可达性：Tab 到按钮后按 Enter/Space 只会触发 click，没有 pointer 事件。
    // 而 pointerdown 那一下之后浏览器**还会**补一个 click —— 用时间戳把那个尾巴认出来，
    // 否则点一下会走两步（单击 + click 各一次）。
    btn.addEventListener('click', e => {
      if (Date.now() - lastDown < 500) return;
      step(e.shiftKey);
    });
    btn.addEventListener('pointerdown', e => {
      e.preventDefault();
      lastDown = Date.now();
      step(e.shiftKey);
      delay = setTimeout(() => {
        delay = null;
        // 连发固定用中等步长：连发时还要按住 Shift 手会很别扭
        rep = setInterval(() => { if (!ready()) { stop(); return; } nudgeAim(dir, C.AIM_STEP_COARSE); }, 60);
      }, 350);
    });
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('pointercancel', stop);
  }
  nudgeHold($('aimLeftBtn'), -1);
  nudgeHold($('aimRightBtn'), 1);

  // ================================================================
  //  输入：加塞盘
  // ================================================================
  if (spinPad) {
    let dragMode = null;            // 'spin' | 'pitch'
    const PAD_BALL_R = 0.30;        // 与 render.drawSpinPad 同一套比例
    const PAD_RING_R = 0.42;
    const PAD_RING_W = 9;

    const padCoords = (e) => {
      const rect = spinPad.getBoundingClientRect();
      const px = e.touches ? e.touches[0].clientX : e.clientX;
      const py = e.touches ? e.touches[0].clientY : e.clientY;
      const size = spinPad.width;
      return {
        size, cx: size / 2, cy: size / 2,
        x: (px - rect.left) * (size / rect.width),
        y: (py - rect.top) * (size / rect.height),
      };
    };

    const canEdit = () => humanTurn() && (G.state === 'aim' || G.state === 'powering');

    const applySpin = (p) => {
      // 球面半径 r 对应 **1 个球半径**的击点偏移；但超过 0.75R 会跳球，
      // 所以有效范围是内侧的虚线圆（半径 0.75r）。
      // 以前除以 r*SPIN_MAX 又把结果夹到 ±1，等于把有效圈缩到 0.56r，
      // 盘面外侧 44% 是死区 —— 这里直接换算成物理单位。
      const r = p.size * PAD_BALL_R;
      let sx = (p.x - p.cx) / r;
      // 纵轴反号：屏幕上往上拖 = 打高杆（物理里 spinY>0 = 跟杆）
      let sy = (p.cy - p.y) / r;
      const m = Math.hypot(sx, sy);
      if (m > C.SPIN_MAX) { const k = C.SPIN_MAX / m; sx *= k; sy *= k; }
      G.spinX = sx;
      G.spinY = sy;
    };

    const applyPitch = (p) => {
      // 下半圆：左端 0°，右端 60°。角度只在 [0, π] 内有效。
      let th = Math.atan2(p.y - p.cy, p.x - p.cx);
      // 拖到上半圆（没有环）时夹到较近的一端：右端 = 60°，左端 = 0°
      if (th < 0) th = (th > -Math.PI / 2) ? 0 : Math.PI;
      const t = C.clamp(th / Math.PI, 0, 1);
      G.pitchDeg = (1 - t) * C.PITCH_MAX_DEG;
    };

    const onDown = (e) => {
      if (!canEdit()) return;
      const p = padCoords(e);
      const d = Math.hypot(p.x - p.cx, p.y - p.cy);
      const ringR = p.size * PAD_RING_R;
      // 先判外圈半环，再判球面 —— 否则点击环会瞬间把加塞甩到边缘
      if (p.y >= p.cy - 2 && Math.abs(d - ringR) <= PAD_RING_W / 2 + 6) {
        dragMode = 'pitch'; applyPitch(p);
      } else if (d <= p.size * PAD_BALL_R + 6) {
        dragMode = 'spin'; applySpin(p);
      } else {
        dragMode = null;
      }
    };
    const onMove = (e) => {
      if (!dragMode) return;
      const p = padCoords(e);
      if (dragMode === 'pitch') applyPitch(p); else applySpin(p);
    };
    const onUp = () => { dragMode = null; };

    // 统一走 Pointer Events + 指针捕获：
    //   · 手指/鼠标拖出圆盘以后仍然继续收到 move，不会半路丢事件；
    //   · 抬手只结束拖动，不会在释放点再触发一次“按下”，
    //     之前手指离开时加塞点瞬间跳一下就是这个原因。
    spinPad.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (!canEdit()) return;
      try { spinPad.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      onDown(e);
    });
    spinPad.addEventListener('pointermove', e => {
      if (!dragMode) return;
      e.preventDefault();
      onMove(e);
    });
    const endDrag = e => {
      if (!dragMode) return;
      dragMode = null;
      try { spinPad.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    spinPad.addEventListener('pointerup', endDrag);
    spinPad.addEventListener('pointercancel', endDrag);
    spinPad.addEventListener('contextmenu', e => e.preventDefault());
  }

  // 点 “Centre / Left …” 文字 → 加塞归中（用户要求的快捷归零）
  if (dom.spinText) {
    dom.spinText.style.cursor = 'pointer';
    dom.spinText.title = 'Click to centre the spin';
    dom.spinText.addEventListener('click', () => {
      if (!humanTurn()) return;
      G.spinX = 0; G.spinY = 0;
    });
  }

  // ================================================================
  //  输入：键盘
  // ================================================================
  document.addEventListener('keydown', e => {
    // 输入框/下拉框获得焦点时，键盘归控件（音量条、语言选择等）
    if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
    G.keysPressed[e.key] = true;

    const isAim = G.state === 'aim' && G.cueBall.isOnTable();
    const isPower = G.state === 'powering' && G.cueBall.isOnTable();
    const isDrag = G.state === 'dragging' && G.cueBall.isOnTable();
    const isPlacing = G.state === 'placing' && G.cueBall.isOnTable();

    // ---- 排行榜弹窗优先 ----
    if (G.boardOpen) {
      if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) closeBoard(); return; }
      return;
    }

    // ---- 结算弹窗开着时的快捷键（优先级最高：Esc 先关弹窗）----
    if (G.summaryOpen) {
      if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) hideSummary(); return; }
      if (e.key === 'r' || e.key === 'R') { e.preventDefault(); if (!e.repeat) resetGame(); return; }
    }

    // ---- 观战热键（与回合无关）----
    if (spectate()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) toggleUiHidden();
        return;
      }
      if (use3d && R3D && R3D.setSpectate) {
        if (e.key === 'c' || e.key === 'C') { e.preventDefault(); R3D.orbitReset(); return; }
        if (e.key === '=' || e.key === '+') { e.preventDefault(); R3D.orbitZoom(0.9); return; }
        if (e.key === '-' || e.key === '_') { e.preventDefault(); R3D.orbitZoom(1.1); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); R3D.orbitNudge(-0.08, 0, 0); return; }
        if (e.key === 'ArrowRight') { e.preventDefault(); R3D.orbitNudge(0.08, 0, 0); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); R3D.orbitNudge(0, -0.05, 0); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); R3D.orbitNudge(0, 0.05, 0); return; }
      }
    }

    // ---- 主动 3D 轨道视角（手打也能看房间）----
    if (orbitView) {
      if (e.key === 'Escape') { e.preventDefault(); setOrbitView(false); return; }
      if (e.key === 'c' || e.key === 'C') { e.preventDefault(); R3D.orbitReset(); return; }
      if (e.key === '=' || e.key === '+') { e.preventDefault(); R3D.orbitZoom(0.9); return; }
      if (e.key === '-' || e.key === '_') { e.preventDefault(); R3D.orbitZoom(1.1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); R3D.orbitNudge(-0.08, 0, 0); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); R3D.orbitNudge(0.08, 0, 0); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); R3D.orbitNudge(0, -0.05, 0); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); R3D.orbitNudge(0, 0.05, 0); return; }
    }
    if ((e.key === 'o' || e.key === 'O') && use3d && !spectate() && !G.fpView && !e.repeat) {
      e.preventDefault();
      setOrbitView(!orbitView);
      return;
    }

    // ---- 隐藏 / 恢复全部 UI：Esc（H 现在是击球方向键）----
    if (e.key === 'Escape' && !e.repeat) {
      e.preventDefault();
      toggleUiHidden();
      return;
    }

    // ---- 辅助线切换 ----
    if ((e.key === 'g' || e.key === 'G') && !e.repeat) {
      e.preventDefault();
      setGuideMode((G.guideMode + 1) % 5);
      return;
    }

    // ---- F：切换正常 / 慢速精准 ----
    if ((e.key === 'f' || e.key === 'F') && !e.repeat) {
      e.preventDefault();
      G.preciseMode = !G.preciseMode;
      aimHoldT = 0;
      document.body.classList.toggle('precise-mode', G.preciseMode);
      if (SNK.mobile && SNK.mobile.refreshText) SNK.mobile.refreshText();
      showMsg(G.preciseMode ? '精细' : '正常', '', 1200);
      return;
    }

    // ---- 统一键位：WASD / HJKL / 方向键完全等价 ----
    const keyUp = e.key === 'w' || e.key === 'W' || e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp';
    const keyDown = e.key === 's' || e.key === 'S' || e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown';
    const keyLeft = e.key === 'a' || e.key === 'A' || e.key === 'h' || e.key === 'H' || e.key === 'ArrowLeft';
    const keyRight = e.key === 'd' || e.key === 'D' || e.key === 'l' || e.key === 'L' || e.key === 'ArrowRight';
    const ctrl = !!(e.ctrlKey || e.metaKey);
    const shift = !!e.shiftKey;

    // V：第一人称击球视角 ↔ 1.8m 观察视角
    if ((e.key === 'v' || e.key === 'V') && G.fpView && !e.repeat) {
      e.preventDefault();
      toggleFpObserve();
      return;
    }

    // B：瞄准时原地环视（左/右转头，上/下升降），再按一次回正。
    if ((e.key === 'b' || e.key === 'B') && G.fpView && fpAimActive() && !e.repeat) {
      e.preventDefault();
      const on = R3D && R3D.firstPersonLookToggle ? R3D.firstPersonLookToggle() : false;
      showMsg(on ? '环视' : '瞄准', on ? '转动镜头，出杆方向不变' : '', 1600);
      return;
    }
    if (G.fpView && fpAimActive() && R3D && R3D.firstPersonLooking && R3D.firstPersonLooking()) {
      const st = (ctrl || G.preciseMode) ? 0.15 : 0.6;
      if (keyLeft) { e.preventDefault(); R3D.firstPersonLookMove(-st / 0.011, 0); return; }
      if (keyRight) { e.preventDefault(); R3D.firstPersonLookMove(st / 0.011, 0); return; }
      if (keyUp) { e.preventDefault(); R3D.firstPersonLookMove(0, -st / 1.8); return; }
      if (keyDown) { e.preventDefault(); R3D.firstPersonLookMove(0, st / 1.8); return; }
    }

    // 第一人称观察视角：A/D/H/L 绕台；W/S/J/K/↑↓ 升降
    if (G.fpView && !fpAimActive() && G.state !== 'placing') {
      const st = (ctrl || G.preciseMode) ? C.ORBIT_KEY_SLOW : C.ORBIT_KEY_STEP;
      if (keyLeft) { e.preventDefault(); R3D.firstPersonAzimuth(-st); return; }
      if (keyRight) { e.preventDefault(); R3D.firstPersonAzimuth(st); return; }
      if (keyUp) { e.preventDefault(); R3D.firstPersonElevate(st); return; }
      if (keyDown) { e.preventDefault(); R3D.firstPersonElevate(-st); return; }
    }

    // ★ 回合守卫必须放在空格分支之前。
    if (!humanTurn()) return;

    // 摆白球：WASD/HJKL/方向键直接移动白球（F 慢速时步长更小）
    if (isPlacing) {
      let up = 0, right = 0;
      const s = G.preciseMode ? 1 : 3;
      if (keyUp) up += 1;
      if (keyDown) up -= 1;
      if (keyLeft) right -= 1;
      if (keyRight) right += 1;
      if (up || right) {
        e.preventDefault();
        placingKeyboardMode = true;
        placingMouseAnchor = { x: placingLastClient.x, y: placingLastClient.y };
        moveCueBallRelative(up, right, s);
        return;
      }
    }

    if (e.key === ' ' || e.key === 'Space') {
      if (e.repeat) return;
      e.preventDefault();
      if (isPlacing) {
        confirmPlacement();
      } else if (isDrag || isPower) shoot();
      else if (isAim) shoot();          // 空格 = 出杆
      return;
    }

    if (isAim || isPower) {
      // 球杆俯仰：Ctrl+Shift+↑/↓（避开 Ctrl+Shift+W 关窗口、Ctrl+Shift+J 开发者工具），
      // 或 Shift+PageUp/PageDown（完全无浏览器冲突）
      const pitchUp = (e.key === 'PageUp') || (ctrl && shift && e.key === 'ArrowUp');
      const pitchDown = (e.key === 'PageDown') || (ctrl && shift && e.key === 'ArrowDown');
      if (pitchUp || pitchDown) {
        e.preventDefault();
        const pstep = G.preciseMode ? 0.25 : C.PITCH_KEY_STEP;
        G.pitchDeg = C.clamp(G.pitchDeg + (pitchUp ? 1 : -1) * pstep,
          0, C.PITCH_MAX_DEG);
        return;
      }
      // Shift + 方向 = 加塞（横向左右塞、纵向上/下杆）
      if (shift && !ctrl) {
        const sp = 0.10;
        let used = false;
        if (keyLeft) { G.spinX = C.clamp(G.spinX - sp, -C.SPIN_MAX, C.SPIN_MAX); used = true; }
        if (keyRight) { G.spinX = C.clamp(G.spinX + sp, -C.SPIN_MAX, C.SPIN_MAX); used = true; }
        if (keyUp) { G.spinY = C.clamp(G.spinY + sp, -C.SPIN_MAX, C.SPIN_MAX); used = true; }
        if (keyDown) { G.spinY = C.clamp(G.spinY - sp, -C.SPIN_MAX, C.SPIN_MAX); used = true; }
        if (used) { e.preventDefault(); return; }
      }
      // 横向方向由 loop() 按按住时长加速处理，这里只阻止页面滚动
      if (keyLeft || keyRight) {
        e.preventDefault();
        return;
      }
      // 纵向：力度由 loop() 按按住状态连续推进，这里只阻止页面滚动
      if (keyUp || keyDown) e.preventDefault();
    }

    // ---- 精调 0.001°：[ / ]（不按住时的单击也有效，按住会由浏览器重复触发）----
    if (isAim) {
      if (e.key === '[') { e.preventDefault(); nudgeAim(-1, C.AIM_STEP_FINE); }
      if (e.key === ']') { e.preventDefault(); nudgeAim(1, C.AIM_STEP_FINE); }
    }

    if (isAim && G.gameMode === 'classic' && (e.key === 'p' || e.key === 'P') && !e.repeat &&
        (G.opening || G.cueInHand)) {
      e.preventDefault();
      G.state = 'placing';
      G.draggingCueBall = false;
      setAimLock(false, true);           // 摆白球时瞄准锁定没有意义，顺手清掉
      G.cueBall.vx = 0; G.cueBall.vy = 0;
      G.cueBall.wx = 0; G.cueBall.wy = 0; G.cueBall.wz = 0;
      updateHUD();
      showMsg('摆球', 'D 区内拖动 · 确认', 2400);
    }
  });

  document.addEventListener('keyup', e => { G.keysPressed[e.key] = false; });
  // 切走窗口时不会收到 keyup；清空按住状态，避免回来还在自动加力
  window.addEventListener('blur', () => { G.keysPressed = {}; });

  // ---------- 白球放置：光标跟随 + 方向键/D-pad ----------
  // 限制在 D 区（斯诺克）或整张台面（池球自由球），不越界、不压球。
  function clampCuePlacement(x, y) {
    x = C.clamp(x, C.L + C.BALL_R, C.R - C.BALL_R);
    y = C.clamp(y, C.T + C.BALL_R, C.B - C.BALL_R);
    if (!C.IS_POOL_TABLE) {
      if (x > C.BAULK_X) x = C.BAULK_X;
      const dx = x - C.BAULK_X, dy = y - C.CY2;
      const d = Math.hypot(dx, dy);
      if (d > C.DR) {
        const k = C.DR / d;
        x = C.BAULK_X + dx * k;
        y = C.CY2 + dy * k;
      }
    }
    return { x, y };
  }

  function placeCueBallAt(x, y) {
    if (!G.cueBall || G.state !== 'placing') return false;
    const p = clampCuePlacement(x, y);
    if (C.ballOverlaps(G.balls, p.x, p.y, G.cueBall)) return false;
    G.cueBall.x = p.x; G.cueBall.y = p.y;
    G.cueBall.vx = 0; G.cueBall.vy = 0;
    G.cueBall.wx = 0; G.cueBall.wy = 0; G.cueBall.wz = 0;
    G.mx = p.x; G.my = p.y;
    G.ballsVersion++;
    return true;
  }

  function suspendPlacementFollow() {
    placingKeyboardMode = true;
    placingMouseAnchor = { x: placingLastClient.x, y: placingLastClient.y };
  }

  function moveCueBallStep(dx, dy) {
    if (!G.cueBall || G.state !== 'placing') return false;
    return placeCueBallAt(G.cueBall.x + dx, G.cueBall.y + dy);
  }

  // 方向键/D-pad 的“上下左右”永远按当前视角解释：
  // 第一人称：上 = 镜头前方，右 = 镜头右手边；俯视：上 = 屏幕上方。
  // 手机 D-pad 的单击即时反馈；按住时仍由 loop() 的虚拟键继续推进。
  // 第一人称观察视角：手机 D-pad 也能绕台/升降
  function fpPad(dir, step) {
    if (!G.fpView || !R3D || fpAimActive()) return false;
    if (dir === 'left' || dir === 'right') {
      R3D.firstPersonAzimuth(dir === 'left' ? -(step || 0.05) : (step || 0.05));
    } else if (dir === 'up') R3D.firstPersonElevate(step || 0.05);
    else if (dir === 'down') R3D.firstPersonElevate(-(step || 0.05));
    else return false;
    return true;
  }

  function dpadNudge(dir) {
    if (!humanTurn() || G.state !== 'aim' || G.fpObserve) return;
    if (dir === 'left' || dir === 'right') {
      nudgeAim(dir === 'left' ? -1 : 1, G.preciseMode ? C.AIM_STEP_SLOW : C.AIM_STEP_COARSE);
    } else if (dir === 'up' || dir === 'down') {
      const step = G.preciseMode ? 0.4 : 1.6;
      G.power = C.clamp(G.power + (dir === 'up' ? step : -step), 0, C.MAX_POWER);
      updatePowerDisplay();
    }
  }

  function moveCueBallRelative(up, right, step) {
    if (!G.cueBall || G.state !== 'placing') return false;
    let fx = 0, fy = -1, rx = 1, ry = 0;
    if (G.fpView) {
      const a = G.aimAngle || 0;
      fx = Math.cos(a); fy = Math.sin(a);
      rx = -fy; ry = fx;
    }
    const m = Math.hypot(up, right) || 1;
    const dx = (fx * up + rx * right) / m * step;
    const dy = (fy * up + ry * right) / m * step;
    return moveCueBallStep(dx, dy);
  }

  function confirmPlacement() {
    if (G.state !== 'placing') return false;
    if (!isCueBallInDZ() && !C.IS_POOL_TABLE) { showFoul('The cue ball must be inside the D'); return false; }
    G.state = 'aim';
    updateHUD();
    maybeScheduleAI();
    return true;
  }

  function isCueBallInDZ() {
    if (!G.cueBall) return false;
    const dx = G.cueBall.x - C.BAULK_X, dy = G.cueBall.y - C.CY2;
    return Math.hypot(dx, dy) <= C.DR && G.cueBall.x <= C.BAULK_X;
  }

  // ================================================================
  //  模式 / 对手选择
  // ================================================================
  dom.modeSelect.addEventListener('change', () => {
    const val = dom.modeSelect.value;
    if (val === 'restart') {
      resetGame();
      dom.modeSelect.value = G.gameMode;
      return;
    }
    // 池球和斯诺克台面几何不同，切换时重新加载页面让 constants.js
    // 按对应官方尺寸初始化，而不是在运行时硬改所有常量。
    // 重载必须保留布局参数，否则手机会掉回桌面布局。
    if (val === 'eightball' || val === 'nineball' || C.IS_POOL_TABLE) {
      const params = new URLSearchParams(location.search);
      params.set('mode', val);
      if (document.documentElement.classList.contains('mobile') && !params.has('layout')) {
        params.set('layout', 'mobile');
      }
      window.location.search = '?' + params.toString();
      return;
    }
    G.gameMode = val;
    resetGame();
  });

  // ---- 两个座位：各自独立选 Human / 任意一档 AI ----
  // 单一数据源：选项列表由 SNK.ai.LEVELS 生成，新增画像不用改 HTML。
  function seatOptions() {
    return [['human', t('ui.human')]].concat(
      Object.keys(C.ai.LEVELS).map(k => {
        const p = C.ai.LEVELS[k] || {};
        return [k, (I && I.lang === 'zh' && p.nameZh) ? p.nameZh : (p.name || k)];
      })
    );
  }

  function fillSeatSelect(sel) {
    if (!sel) return;
    const old = sel.value;
    sel.innerHTML = '';
    for (const [val, text] of seatOptions()) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = text;
      sel.appendChild(o);
    }
    if (old) sel.value = old;
  }
  fillSeatSelect(dom.seatASelect);
  fillSeatSelect(dom.seatBSelect);

  function seatVal(sel, fallback) {
    return (sel && sel.value) ? sel.value : fallback;
  }

  // 把一个下拉的取值变成球员对象；level 对 Human 无意义但保留字段
  function makePlayer(val) {
    return val === 'human'
      ? { type: 'human', level: 'master' }
      : { type: 'ai', level: val };
  }

  let seatSync = false;                  // 防止两个下拉互相触发死循环
  function applySeats() {
    if (seatSync) return;
    seatSync = true;
    G.players[0] = makePlayer(seatVal(dom.seatASelect, 'human'));
    G.players[1] = makePlayer(seatVal(dom.seatBSelect, 'master'));
    // aiVs 退化成派生缓存：既有的 `G.aiVs !== 'off'` 守卫全部继续有效
    G.aiVs = bothAI() ? 'on' : 'off';
    if (dom.seatASelect) dom.seatASelect.value = G.players[0].type === 'human' ? 'human' : G.players[0].level;
    if (dom.seatBSelect) dom.seatBSelect.value = G.players[1].type === 'human' ? 'human' : G.players[1].level;
    try {
      localStorage.setItem('snk.seats', JSON.stringify({
        a: dom.seatASelect ? dom.seatASelect.value : 'human',
        b: dom.seatBSelect ? dom.seatBSelect.value : 'master',
      }));
    } catch (e) { /* ignore */ }
    if (G.aiVs === 'off') G.paused = false;
    if (SNK.bgm) SNK.bgm.duck(G.paused);     // 换座位一律解除降音

    G.aiToken++;
    G.aiThinking = false;
    G.pendingKind = '';
    clearTimeout(G.restartTimer);
    G.restartTimer = null;

    applySpectateMode();
    updatePauseBtn();
    seatSync = false;
    resetGame();
  }

  if (dom.seatASelect) dom.seatASelect.addEventListener('change', applySeats);
  if (dom.seatBSelect) dom.seatBSelect.addEventListener('change', applySeats);

  function updatePauseBtn() {
    if (!dom.pauseBtn) return;
    dom.pauseBtn.style.display = G.aiVs === 'off' ? 'none' : '';
    dom.pauseBtn.textContent = G.paused ? t('ui.resume') : t('ui.pause');
  }

  // ---- 观战模式：切透视轨道相机 + 提示条 + 光标 ----
  function applySpectateMode() {
    const on = spectate();
    document.body.classList.toggle('spectating', on);
    if (on) {
      if (use3d && R3D && R3D.setSpectate) R3D.setSpectate(true);
      showSpectateHint();
    } else {
      document.body.classList.remove('ui-hidden');
      if (R3D && R3D.setSpectate) R3D.setSpectate(false);
      if (dom.spectateHint) dom.spectateHint.classList.remove('show');
    }
    // 观战自己管镜头；切进/切出观战时把主动轨道状态清掉，免得两套状态打架
    orbitView = false;
    document.body.classList.remove('orbit-view');
    refreshOrbitBtn();
    refreshViewClass();
  }

  // ================================================================
  //  存档 / 读档
  //
  //  只在“球停稳、等出杆”时快照，所以不用保存计时器、出杆动画和本杆事件。
  //  自动档每杆结算后写一次；手动槽位和导入导出都在控制条的 Saves 子菜单里。
  // ================================================================
  const SAVE_SLOT_NAMES = { auto: 'Auto', slot1: 'Slot 1', slot2: 'Slot 2', slot3: 'Slot 3' };
  function slotName(slot) {
    if (slot === 'auto') return t('save.auto');
    return t('save.slot', { n: String(slot).replace(/\D/g, '') });
  }

  function canSnapshot() {
    return G.state === 'aim' && !!G.cueBall;
  }

  function fmtSaveTime(ts) {
    if (!ts) return t('save.empty');
    const d = new Date(ts);
    const p = n => (n < 10 ? '0' + n : String(n));
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function setSaveNote(text, kind) {
    if (!dom.saveMenuNote) return;
    dom.saveMenuNote.textContent = text || '';
    dom.saveMenuNote.className = 'save-menu-note' + (kind ? ' ' + kind : '');
  }

  function renderSaveSlots() {
    if (!dom.saveSlots) return;
    dom.saveSlots.innerHTML = '';
    const allowSave = canSnapshot();

    for (const slot of C.save.SLOTS) {
      const info = C.save.slotInfo(slot);
      const row = document.createElement('div');
      row.className = 'save-slot';

      const label = document.createElement('div');
      const name = document.createElement('span');
      name.className = 'save-slot-name';
      name.textContent = slotName(slot);
      const time = document.createElement('span');
      time.className = 'save-slot-time';
      time.textContent = info.empty ? t('save.empty') : fmtSaveTime(info.savedAt);
      label.appendChild(name);
      label.appendChild(time);
      row.appendChild(label);

      // Auto 档只读：它由每杆结算自动写入，避免玩家手滑覆盖回退点。
      if (slot !== 'auto') {
        const saveBtn = document.createElement('button');
        saveBtn.className = 'save-slot-btn';
        saveBtn.textContent = t('save.save');
        saveBtn.disabled = !allowSave;
        saveBtn.title = allowSave ? t('save.saveTo', { slot: slotName(slot) }) : t('save.wait');
        saveBtn.addEventListener('click', () => {
          const res = C.save.write(slot, C.save.serialize(G));
          if (res.ok) {
            setSaveNote(t('save.savedTo', { slot: slotName(slot) }), 'ok');
            renderSaveSlots();
          } else {
            setSaveNote('Save failed: ' + res.error, 'err');
          }
        });
        row.appendChild(saveBtn);
      }

      const loadBtn = document.createElement('button');
      loadBtn.className = 'save-slot-btn';
      loadBtn.textContent = t('save.load');
      loadBtn.disabled = info.empty;
      loadBtn.title = info.empty ? 'Empty slot' : 'Load this game';
      loadBtn.addEventListener('click', () => loadSlot(slot));
      row.appendChild(loadBtn);

      dom.saveSlots.appendChild(row);
    }
  }

  function setSaveMenu(open) {
    if (!dom.saveMenu) return;
    dom.saveMenu.hidden = !open;
    if (dom.saveMenuBtn) dom.saveMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      setSaveNote('');
      renderSaveSlots();
    }
  }

  function autoSaveGame() {
    if (G.tutorial) return;
    if (!autoSaveEnabled || !canSnapshot() || G.summaryOpen) return;
    C.save.write('auto', C.save.serialize(G));
  }

  // 读档：先把所有异步排期作废，再整体替换状态。
  function restoreGame(data, label) {
    let s;
    try {
      s = C.save.deserialize(data);
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : 'Bad save' };
    }
    const savedPool = (s.mode === 'eightball' || s.mode === 'nineball');
    if (savedPool !== C.IS_POOL_TABLE ||
        (savedPool && s.mode !== C.TABLE_MODE)) {
      return { ok: false, error: 'Switch to ' + s.mode + ' table first' };
    }

    G.aiToken++;                       // 作废旧 AI 的 setTimeout
    G.aiThinking = false;
    clearTimeout(G.restartTimer);
    G.restartTimer = null;
    G.stroke = null;
    G.paused = false;
    if (SNK.bgm) SNK.bgm.duck(false);

    G.balls = s.balls;
    G.cueBall = s.cueBall;
    G.gameMode = s.mode;
    // 提示状态不能跟着上一局残留
    G.breakMilestone = 0;
    G.maxOnNoticed = false;
    G.snookerReqNotice = '';
    G.snookerNotice = '';
    G.players = s.players;
    G.currentPlayer = s.currentPlayer;
    G.scores = s.scores;
    G.breaks = s.breaks;
    G.highBreak = s.highBreak;
    G.needRed = s.needRed;
    G.pottedRedThisTurn = s.pottedRedThisTurn;
    G.isRespottedBlack = s.isRespottedBlack;
    G.opening = s.opening;
    G.cueInHand = !!s.cueInHand;
    G.negativeStreak = s.negativeStreak || 0;
    G.negativeNotice = 0;
    G.noPotStreak = (s.noPotStreak || [0, 0]).slice(0, 2);
    G.forceNotice = [0, 0];
    G.shotStartCue = null;
    G.poolOpen = s.poolOpen !== false;
    G.poolGroups = (s.poolGroups || [null, null]).slice();
    G.aimAngle = s.aimAngle;
    G.power = s.power;
    G.spinX = s.spinX;
    G.spinY = s.spinY;
    G.pitchDeg = s.pitchDeg;
    G.stats = s.stats;

    G.state = 'aim';
    G.pendingKind = '';
    G.lastReason = '';
    G.draggingCueBall = false;
    G.trail = [];
    G.trailTime = 0;
    G.ballsVersion++;
    previewCache = null;
    previewKey = '';
    physAccMs = 0;
    live.potted = []; live.firstContact = null; live.firstContactBall = null;
    live.pottedByLabel = {};
    live.kind = ''; live.onLabel = null;

    if (dom.modeSelect) dom.modeSelect.value = G.gameMode;
    dom.powerWrap.classList.remove('show');
    hideSummary();
    clearMsgPanel();
    setGuideMode(s.guideMode || 0);
    syncSeatUi();
    setAimLock(false, true);
    setOrbitView(false);
    if (R3D && R3D.resetView) R3D.resetView();
    updatePowerDisplay();
    updateHUD();
    showMsg('Game loaded', label || 'Saved game', 2400);
    maybeScheduleAI();
    return { ok: true };
  }

  function loadSlot(slot) {
    const data = C.save.read(slot);
    if (!data) {
      setSaveNote('That slot is empty or unreadable', 'err');
      return;
    }
    const res = restoreGame(data, slotName(slot) + ' · ' + fmtSaveTime(data.savedAt));
    if (res.ok) setSaveMenu(false);
    else setSaveNote('Load failed: ' + res.error, 'err');
  }

  function syncSeatUi() {
    if (dom.seatASelect) {
      dom.seatASelect.value = G.players[0].type === 'human' ? 'human' : G.players[0].level;
    }
    if (dom.seatBSelect) {
      dom.seatBSelect.value = G.players[1].type === 'human' ? 'human' : G.players[1].level;
    }
    G.aiVs = bothAI() ? 'on' : 'off';
    if (G.aiVs === 'off') G.paused = false;
    applySpectateMode();
    updatePauseBtn();
  }

  function exportSave() {
    if (!canSnapshot()) {
      setSaveNote('Wait for the balls to stop before exporting', 'err');
      return;
    }
    const data = C.save.serialize(G);
    const text = JSON.stringify(data, null, 2);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const p = n => (n < 10 ? '0' + n : String(n));
    a.href = url;
    a.download = 'snooker-save-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
      '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    setSaveNote('Exported ' + a.download, 'ok');
  }

  function importSave(file) {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setSaveNote('Save file is too large', 'err');
      return;
    }
    file.text().then(text => {
      let data;
      try { data = JSON.parse(text); }
      catch (e) { setSaveNote('Not valid JSON', 'err'); return; }
      const res = restoreGame(data, 'Imported · ' + file.name);
      if (res.ok) setSaveMenu(false);
      else setSaveNote('Import failed: ' + res.error, 'err');
    }).catch(() => setSaveNote('Could not read the file', 'err'));
  }

  if (dom.saveMenuBtn) {
    dom.saveMenuBtn.setAttribute('aria-expanded', 'false');
    dom.saveMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setSaveMenu(dom.saveMenu.hidden);
    });
  }
  if (dom.exportSaveBtn) dom.exportSaveBtn.addEventListener('click', exportSave);
  if (dom.importSaveBtn) dom.importSaveBtn.addEventListener('click', () => {
    if (dom.importSaveFile) dom.importSaveFile.click();
  });
  if (dom.importSaveFile) {
    dom.importSaveFile.addEventListener('change', () => {
      const f = dom.importSaveFile.files && dom.importSaveFile.files[0];
      importSave(f);
      dom.importSaveFile.value = '';
    });
  }
  document.addEventListener('click', (e) => {
    if (!dom.saveMenu || dom.saveMenu.hidden) return;
    if (dom.saveMenuWrap && !dom.saveMenuWrap.contains(e.target)) setSaveMenu(false);
  });
  // 捕获阶段先关菜单：Esc 在游戏里还负责退出 3D Orbit，不该一次按两件事。
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dom.saveMenu && !dom.saveMenu.hidden) {
      e.stopPropagation();
      setSaveMenu(false);
    }
  }, true);

  let hintTimer = null;
  function showSpectateHint() {
    const el = dom.spectateHint;
    if (!el) return;
    const txt = use3d
      ? 'Drag to enter 3D · idle 1–1.5 min then slow orbit · Wheel to zoom · C for the top view · Esc to hide the UI'
      : 'Spectating (2D view) · Esc to hide the UI';
    el.textContent = tr(txt);
    el.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => el.classList.remove('show'), 4200);
  }

  // Esc 切换"隐藏全部 UI"（H 已改为击球方向键）。
  // .spectate-hint 故意不在隐藏名单里（见 CSS），否则按完 H 就没人知道怎么操作了。
  let uiAnimTimer = null;
  function setUiHidden(hidden, fromFullscreen) {
    const body = document.body;
    clearTimeout(uiAnimTimer);
    if (hidden) {
      // 隐藏：台面立即铺满，HUD/控制条用带过冲的曲线弹出去
      body.classList.remove('ui-showing');
      body.classList.add('ui-anim', 'ui-hiding');
      scheduleFit();
      // H 同时进入网页全屏；必须由用户手势触发，所以放在这里。
      if (!fromFullscreen && !document.fullscreenElement &&
          document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {});
      }
      uiAnimTimer = setTimeout(() => {
        body.classList.remove('ui-anim', 'ui-hiding');
        body.classList.add('ui-hidden');
        scheduleFit();
      }, 650);
    } else {
      // 恢复：先撤掉 display:none，固定布局播放入场回弹，再回到网格
      if (!fromFullscreen && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
      body.classList.remove('ui-hidden');
      body.classList.remove('ui-hiding');
      body.classList.add('ui-anim', 'ui-showing');
      scheduleFit();
      uiAnimTimer = setTimeout(() => {
        body.classList.remove('ui-anim', 'ui-showing');
        scheduleFit();
        showSpectateHint();
      }, 650);
    }
  }

  function toggleUiHidden() {
    const hidden = document.body.classList.contains('ui-hidden') ||
      document.body.classList.contains('ui-hiding');
    setUiHidden(!hidden, false);
  }

  // 浏览器自带 Esc 退出全屏时，UI 也要跟着恢复，不能留一个没有任何控件的页面。
  document.addEventListener('fullscreenchange', function () {
    scheduleFit();
    if (!document.fullscreenElement && document.body.classList.contains('ui-hidden')) {
      setUiHidden(false, true);
    }
  });

  if ($('uiHandleTop')) $('uiHandleTop').addEventListener('click', toggleUiHidden);
  if ($('uiHandleBottom')) $('uiHandleBottom').addEventListener('click', toggleUiHidden);

  // ---- 2D / 3D 视角切换 ----
  function viewBtnText() {
    return use3d ? t('ui.view2d') : t('ui.view3d');
  }

  // ---- 主动 3D 轨道视角（第九轮）----
  // 默认的 3D 是"正上方正交俯视"，看起来仍像 2D；这个按钮把人送进斜视透视图，
  // 手打时也能看房间/家具/球的立体感。轨道视角下鼠标归镜头，瞄准先回俯视。
  // ---- 第一人称视图 ----
  function fpBtnText() { return G.fpView ? t('ui.fpExit') : t('ui.fp'); }

  function refreshFpBtn() {
    if (!dom.fpBtn) return;
    const avail = !!(R3D && R3D.available());
    dom.fpBtn.style.display = avail ? '' : 'none';
    dom.fpBtn.textContent = fpBtnText();
  }

  function toggleFpObserve() {
    if (!G.fpView) return false;
    G.fpObserve = !G.fpObserve;
    if (G.fpObserve) setAimLock(false, true);
    showMsg(G.fpObserve ? '环视' : '瞄准', '', 1600);
    if (SNK.mobile && SNK.mobile.refreshText) SNK.mobile.refreshText();
    return true;
  }

  function refreshViewClass() {
    // 全屏房间只在 3D Orbit / 第一人称里出现；顶视（3D/2D）仍然只渲染球台。
    const wide = !!use3d &&
      document.documentElement.classList.contains('mobile') &&
      (orbitView || !!G.fpView);
    document.body.classList.toggle('mobile-3d', wide);
  }

  function setFirstPerson(on) {
    on = !!on;
    if (on) {
      if (!use3d) toggle3d();
      if (!use3d || !R3D || !R3D.on || !R3D.setFirstPerson) {
        showMsg('3D 不可用', '需要 WebGL', 2000);
        return;
      }
      setOrbitView(false);
      G.fpView = true;
      G.fpObserve = false;
      R3D.setFirstPerson(true);
      refreshViewClass();
      document.body.classList.add('fp-view');
      if (dom.fpBtn) dom.fpBtn.textContent = fpBtnText();
      showMsg('第一人称', G.state === 'placing' ? '拖动摆球 · 确认' : '拖动瞄准 · B 环视', 2200);
    } else {
      G.fpView = false;
      if (R3D && R3D.setFirstPerson) R3D.setFirstPerson(false);
      refreshViewClass();
      document.body.classList.remove('fp-view');
      if (R3D && R3D.resetView) R3D.resetView();
      if (dom.fpBtn) dom.fpBtn.textContent = fpBtnText();
    }
    refreshFpBtn();
    refreshOrbitBtn();
    if (SNK.mobile && SNK.mobile.refreshText) SNK.mobile.refreshText();
    scheduleFit();
  }

  function orbitBtnText() {
    if (G.fpView) return t('ui.freeView');
    return orbitView ? t('ui.topView') : t('ui.orbit');
  }

  function refreshOrbitBtn() {
    if (!dom.orbitBtn) return;
    // 第一人称里也要留着这个按钮：一键切回 3D 自由视图，
    // 不用先退到 2D/俯视再进 Orbit。
    const show = use3d && !spectate() && R3D && R3D.available();
    dom.orbitBtn.style.display = show ? '' : 'none';
    dom.orbitBtn.textContent = orbitBtnText();
  }

  function setOrbitView(on) {
    on = !!on && use3d && R3D && R3D.on;
    orbitView = on;
    if (R3D && R3D.setOrbit) R3D.setOrbit(on);
    document.body.classList.toggle('orbit-view', on);
    if (dom.orbitBtn) dom.orbitBtn.textContent = orbitBtnText();
    refreshViewClass();
    if (on) {
      // 轨道视角里没有"点台面锁定"这个动作（左键要留给镜头拖拽），
      // 所以进来先解锁，悬停即瞄准；出去后维持正常锁定逻辑。
      setAimLock(false, true);
      showMsg('环绕视角', '拖动看四周 · 滚轮缩放', 2200);
    }
  }

  function toggle3d() {
    if (!canvas3d || !R3D || !R3D.available()) {
      showMsg('3D 不可用', '需要 WebGL', 2000);
      return;
    }
    if (!use3d && !R3D.on) {
      try { R3D.init(canvas3d); R3D.on = true; }
      catch (e) { console.warn('3D 初始化失败', e); return; }
    }
    use3d = !use3d;
    R3D.on = use3d;
    refreshViewClass();
    canvas3d.style.display = use3d ? '' : 'none';
    if (use3d) refreshBoard3D(loadBoard());
    if (dom.viewBtn) dom.viewBtn.textContent = viewBtnText();
    if (!use3d) {
      if (G.fpView) setFirstPerson(false);
      setOrbitView(false);                          // 2D 下没有镜头可转
      if (R3D.resetView) R3D.resetView();
    }
    refreshAmbienceUI();
    applySpectateMode();     // 观战中切视角：重挂/摘掉轨道相机
    refreshOrbitBtn();
    refreshFpBtn();
    scheduleFit();           // 画布显示切换后重新按槽位等比适配
    // 手机会在 3D 下禁用缩放；切回 2D 时恢复按钮状态
    if (SNK.mobile && SNK.mobile.syncZoom) SNK.mobile.syncZoom();
  }

  dom.speedSelect.addEventListener('change', () => {
    G.aiSpeed = Number(dom.speedSelect.value) || 1;
    G.animSpeed = G.aiSpeed;      // 球速与节奏一起变，不然 4× 时球还是慢的
    G.aiToken++;                  // 打断当前这一杆的延时链，按新速度重排
    G.aiThinking = false;
    G.pendingKind = '';
    maybeScheduleAI();
  });

  dom.pauseBtn.addEventListener('click', () => {
    if (G.aiVs === 'off') return;
    G.paused = !G.paused;
    updatePauseBtn();
    if (SNK.bgm) SNK.bgm.duck(G.paused);     // 暂停：音乐压低、音效静掉
    if (G.paused) {
      G.aiToken++;                // 作废已排队的出杆
      G.aiThinking = false;
      G.pendingKind = '';
      clearTimeout(G.restartTimer);
      updateHUD();
    } else {
      maybeScheduleAI();
    }
  });

  // ---- 结算弹窗按钮 ----
  if (dom.sumRematch) dom.sumRematch.addEventListener('click', () => resetGame());
  if (dom.sumClose) dom.sumClose.addEventListener('click', () => hideSummary());

  // ---- 教学：菜单 / 目标条 / 结果 ----
  if (dom.tutorialBtn) dom.tutorialBtn.addEventListener('click', openTutorialMenu);
  if (dom.tutClose) dom.tutClose.addEventListener('click', closeTutorialMenu);
  if (dom.tutCoach) dom.tutCoach.addEventListener('click', openTutorialCoach);
  if (dom.tutCoachClose) dom.tutCoachClose.addEventListener('click', closeTutorialCoach);
  if (dom.tutCoachOk) dom.tutCoachOk.addEventListener('click', closeTutorialCoach);
  if (dom.tutCoachDemo) dom.tutCoachDemo.addEventListener('click', () => {
    closeTutorialCoach();
    runTutorialDemo();
  });
  if (dom.replayPlay) dom.replayPlay.addEventListener('click', declineReplay);
  if (dom.replayAgain) dom.replayAgain.addEventListener('click', acceptReplayPrompt);
  if (dom.plannerBtn) dom.plannerBtn.addEventListener('click', startPlanner);
  if (dom.planApply) dom.planApply.addEventListener('click', applyPlannerSolution);
  if (dom.planClear) dom.planClear.addEventListener('click', clearPlanner);
  if (dom.planExit) dom.planExit.addEventListener('click', exitPlanner);
  if (dom.tutDemo) dom.tutDemo.addEventListener('click', runTutorialDemo);
  if (dom.tutRetry) dom.tutRetry.addEventListener('click', retryTutorialStep);
  if (dom.tutMenuBtn) dom.tutMenuBtn.addEventListener('click', openTutorialMenu);
  if (dom.tutExitBtn) dom.tutExitBtn.addEventListener('click', exitTutorial);
  if (dom.tutRetryBtn) dom.tutRetryBtn.addEventListener('click', retryTutorialStep);
  if (dom.tutNextBtn) dom.tutNextBtn.addEventListener('click', nextTutorialLesson);
  if (dom.tutLessonsBtn) dom.tutLessonsBtn.addEventListener('click', () => {
    clearTutorialResult();
    openTutorialMenu();
  });

  // ================================================================
  //  观战镜头手势（全部挂在 #gc 上；非观战时一律直接 return）
  //  #gc 上现有的 mousemove/mousedown 都以 humanTurn() 开头，
  //  而观战时双方都是 AI → humanTurn() 恒为 false，所以两套手势不会打架。
  // ================================================================
  let orbitDrag = false, orbitPanning = false, orbitLX = 0, orbitLY = 0;
  let fpDrag = false, fpLX = 0, fpLY = 0;

  // 自由镜头：观战自动开，人类回合由 3D Orbit 按钮主动开。
  // 第十轮起，主动轨道视角下人类**也能瞄准**：透视机不能用屏幕坐标直当台面坐标，
  // 改走 R3D.pickTable() 的射线-台面求交；拖拽仍是转镜头，悬停即瞄准。
  // 观战的镜头输入照旧不碰球杆 —— 那边没有"人类回合"。
  function orbitEnabled() {
    return !!use3d && (spectate() || orbitView);
  }

  if (canvas && R3D) {
    // 右键/中键拖动 = 主动进入 3D 轨道。左键仍留给瞄准/击球。
    canvas.addEventListener('contextmenu', e => {
      if (use3d && R3D && R3D.available()) e.preventDefault();
    });
    canvas.addEventListener('wheel', e => {
      if (G.fpView && fpOrbitActive() && R3D.firstPersonZoom) {
        e.preventDefault();
        R3D.firstPersonZoom(e.deltaY > 0 ? 1.06 : 0.94);
        return;
      }
      if (!orbitEnabled()) return;
      e.preventDefault();
      R3D.orbitZoom(e.deltaY > 0 ? 1.08 : 0.93);
    }, { passive: false });

    canvas.addEventListener('pointerdown', e => {
      // 第一人称击球后 / AI 回合：先看有没有点到可互动物件，再开始拖动环视。
      if (G.fpView && fpOrbitActive()) {
        if (R3D && R3D.pokeObject && e.button === 0) {
          const poked = R3D.pokeObject(e.clientX, e.clientY);
          if (poked) {
            if (poked === 'board') openBoard(null);
            else if (poked === 'piano') openSongMenu();
            else if (poked === 'window') openSoundMenu('amb', true);
            else if (poked === 'rack') openSetupMenu();
            else if (poked === 'calendar' || poked === 'clock') openCalendar();
            e.preventDefault();
            return;
          }
        }
        fpDrag = true; fpLX = e.clientX; fpLY = e.clientY;
        document.body.classList.add('dragging');
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        return;
      }
      // 普通对局里右键/中键按下才进 3D；不由时间自动切。
      if (use3d && R3D && R3D.available() && !orbitEnabled() && !G.fpView &&
          (e.button === 2 || e.button === 1)) {
        setOrbitView(true);
        e.preventDefault();
      }
      if (!orbitEnabled()) return;
      // 3D 里点酒杯/吊灯/花瓶：只做轻微晃动，不启动镜头拖拽。
      if (R3D.pokeObject && e.button === 0) {
        const poked = R3D.pokeObject(e.clientX, e.clientY);
        if (poked) {
          if (poked === 'board') openBoard(null);
          else if (poked === 'piano') openSongMenu();
          else if (poked === 'window') openSoundMenu('amb', true);
          else if (poked === 'rack') openSetupMenu();
          else if (poked === 'calendar' || poked === 'clock') openCalendar();
          e.preventDefault();
          return;
        }
      }
      orbitDrag = true;
      // 右键拖动 = 转镜头；Shift + 拖动 = 平移。
      orbitPanning = e.shiftKey;
      orbitLX = e.clientX; orbitLY = e.clientY;
      document.body.classList.add('dragging');
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 不支持就算了 */ }
    });

    canvas.addEventListener('pointermove', e => {
      if (fpDrag) {
        const dx = (e.movementX || (e.clientX - fpLX));
        const dy = (e.movementY || (e.clientY - fpLY));
        fpLX = e.clientX; fpLY = e.clientY;
        if (R3D && R3D.firstPersonOrbit) R3D.firstPersonOrbit(dx, dy);
        return;
      }
      if (!orbitDrag) return;
      const dx = (e.movementX || (e.clientX - orbitLX));
      const dy = (e.movementY || (e.clientY - orbitLY));
      orbitLX = e.clientX; orbitLY = e.clientY;
      if (orbitPanning) R3D.orbitPan(dx, dy);
      else R3D.orbitDrag(dx, dy);
    });

    const orbitEnd = (e) => {
      if (fpDrag) {
        fpDrag = false;
        document.body.classList.remove('dragging');
        try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        return;
      }
      if (!orbitDrag) return;
      orbitDrag = false;
      document.body.classList.remove('dragging');
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* 同上 */ }
    };
    canvas.addEventListener('pointerup', orbitEnd);
    canvas.addEventListener('pointercancel', orbitEnd);
  }

  // ================================================================
  //  声音：开关 / 音量（首次用户操作前，浏览器不允许出声）
  // ================================================================
  function refreshSoundUI() {
    if (!dom.soundBtn || !SNK.bgm) return;
    const on = SNK.bgm.enabled();
    const audible = SNK.bgm.audible();
    dom.soundBtn.textContent = on
      ? (audible ? t('ui.soundOn') : t('ui.soundClick'))
      : t('ui.soundOff');
    dom.soundBtn.classList.toggle('on', on);
    if (dom.bgmBtn) {
      const music = SNK.bgm.musicEnabled ? SNK.bgm.musicEnabled() : true;
      dom.bgmBtn.textContent = music ? t('ui.bgmOn') : t('ui.bgmOff');
      dom.bgmBtn.classList.toggle('on', music && on);
    }
    if (dom.volRange) dom.volRange.value = String(SNK.bgm.volume());
  }

  if (dom.soundBtn && SNK.bgm) {
    // 一个入口进子菜单：总开关、主音量、音乐、环境都在里面。
    // 首次点击同时负责解锁 AudioContext。
    dom.soundBtn.addEventListener('click', () => {
      SNK.bgm.resume();
      openSoundMenu('master');
      refreshSoundUI();
    });
    // 旧的两个快捷控件收进子菜单，避免控制条越来越长。
    if (dom.bgmBtn) dom.bgmBtn.style.display = 'none';
    if (dom.volRange) dom.volRange.style.display = 'none';
    if (dom.bgmBtn) {
      dom.bgmBtn.addEventListener('click', () => {
        SNK.bgm.setMusicEnabled(!SNK.bgm.musicEnabled());
        SNK.bgm.resume();
        refreshSoundUI();
      });
    }
    if (dom.volRange) {
      dom.volRange.addEventListener('input', () => {
        SNK.bgm.setVolume(Number(dom.volRange.value));
      });
    }
    SNK.bgm.onchange(refreshSoundUI);
    // 浏览器的自动播放策略：AudioContext 必须在一次真实用户操作里 resume()。
    // 挂一次性监听，第一次点/按键就把音乐接上（如果开关是开的）。
    const arm = () => {
      SNK.bgm.resume();
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('keydown', arm);
      setTimeout(refreshSoundUI, 120);
    };
    window.addEventListener('pointerdown', arm);
    window.addEventListener('keydown', arm);
    refreshSoundUI();
  }

  // ================================================================
  //  光照氛围：下拉切换（Match / Day / Evening / Night）
  //  选项文案写死在 index.html，但**当前值**从 render3d 读回来 ——
  //  它自己会从 localStorage 恢复上次选的，这里只负责让下拉显示一致。
  // ================================================================
  function refreshAmbienceUI() {
    if (!dom.ambienceSelect) return;
    dom.ambienceSelect.disabled = !use3d;
    dom.ambienceSelect.style.opacity = use3d ? '' : '0.35';
  }

  if (dom.ambienceSelect && R3D && R3D.setAmbience) {
    dom.ambienceSelect.value = R3D.ambience ? R3D.ambience() : 'match';
    dom.ambienceSelect.addEventListener('change', () => {
      R3D.setAmbience(dom.ambienceSelect.value);
    });
    if (R3D.onAmbience) R3D.onAmbience((name) => {
      dom.ambienceSelect.value = name;
      refreshAmbTime();
    });
    refreshAmbienceUI();
  }

  // 画质：只影响阴影/像素比/浮尘；球和球桌几何始终高精度。
  if (dom.qualitySelect && R3D && R3D.setQuality) {
    let q = 'auto';
    try { q = localStorage.getItem('snk.gfx') || 'auto'; } catch (e) { /* file:// 限制 */ }
    if (['auto', 'low', 'medium', 'high'].indexOf(q) < 0) q = 'auto';
    dom.qualitySelect.value = q;
    R3D.setQuality(q);
    dom.qualitySelect.addEventListener('change', () => {
      const v = dom.qualitySelect.value;
      R3D.setQuality(v);
      try { localStorage.setItem('snk.gfx', v); } catch (e) { /* ignore */ }
    });
  }

  // 墙上排行榜：启动时把本地记录画到 3D 黑板。
  refreshBoard3D(loadBoard());

  // ================================================================
  //  辅助线模式：0 全无 / 1 只有母球 / 2 母球+第一颗碰到的球 / 3 所有动的球
  //  下拉与 G 键同步；选择写进 localStorage。
  // ================================================================
  function setGuideMode(mode) {
    G.guideMode = C.clamp(mode | 0, 0, 4);
    try { localStorage.setItem('snk.guide3', String(G.guideMode)); } catch (_) {}
    if (dom.guideSelect) dom.guideSelect.value = String(G.guideMode);
  }

  if (dom.guideSelect) {
    let saved = 4;
    try {
      const v = localStorage.getItem('snk.guide3');
      if (v !== null) saved = C.clamp(parseInt(v, 10) || 0, 0, 4);
    } catch (_) {}
    setGuideMode(saved);
    dom.guideSelect.addEventListener('change', () => {
      setGuideMode(parseInt(dom.guideSelect.value, 10) || 0);
    });
  }

  // ================================================================
  //  观战闲置检测：有人操作就把"自动巡游"推后
  //  只推迟、不改机位 —— 观战本来就不需要用户操作，太敏感会让巡游永远不启动。
  //  （真正"接管镜头"是拖拽/滚轮/方向键，那些走 R3D 的 orbit* 接口。）
  // ================================================================
  (function () {
    const bump = () => {
      if (use3d && spectate() && R3D && R3D.notifyActivity) R3D.notifyActivity();
    };
    window.addEventListener('pointermove', bump, { passive: true });
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('wheel', bump, { passive: true });
    window.addEventListener('keydown', bump);
  })();

  // ================================================================
  //  启动
  // ================================================================
  // ================================================================
  //  语言切换
  // ================================================================
  function setOptions(sel, map) {
    if (!sel) return;
    for (const opt of sel.options) {
      if (map[opt.value]) opt.textContent = map[opt.value];
    }
  }

  function setSelectTexts(sel, map) {
    if (!sel) return;
    for (const opt of sel.options) {
      if (map[opt.value]) opt.textContent = t(map[opt.value]);
    }
  }

  function applyLanguage() {
    if (!I) return;
    if (dom.langSelect) dom.langSelect.value = I.lang;
    fillSeatSelect(dom.seatASelect);
    fillSeatSelect(dom.seatBSelect);
    setSelectTexts(dom.speedSelect, {
      0.5: 'speed.slow', 1: 'speed.normal', 2: 'speed.fast', 4: 'speed.turbo',
    });
    setSelectTexts(dom.modeSelect, {
      restart: 'mode.restart', classic: 'mode.snooker', eightball: 'mode.eight',
      nineball: 'mode.nine', clearance: 'mode.clearance', respottedBlack: 'mode.respotted',
    });
    setSelectTexts(dom.ambienceSelect, {
      auto: 'amb.auto', match: 'amb.match', day: 'amb.day',
      evening: 'amb.evening', night: 'amb.night',
    });
    setSelectTexts(dom.qualitySelect, {
      auto: 'gfx.auto', low: 'gfx.low', medium: 'gfx.medium', high: 'gfx.high',
    });
    setSelectTexts($('guideSelect'), {
      0: 'guide.off', 1: 'guide.cue', 2: 'guide.first', 3: 'guide.all', 4: 'guide.fan',
    });
    if (dom.breakWord) dom.breakWord.textContent = t('ui.break');
    if (dom.pauseBtn) dom.pauseBtn.textContent = G.paused ? t('ui.resume') : t('ui.pause');
    if (dom.saveMenuBtn) dom.saveMenuBtn.innerHTML = t('ui.saves') + ' &#9662;';
    const restart = $('restartBtn');
    if (restart) restart.textContent = t('ui.restart');
    if (dom.viewBtn) dom.viewBtn.textContent = viewBtnText();
    if (dom.orbitBtn) dom.orbitBtn.textContent = orbitBtnText();
    if (dom.powerLabel) dom.powerLabel.textContent = t('ui.powerDrag');
    const spinTitle = document.querySelector('.spin-title');
    if (spinTitle) spinTitle.textContent = t('ui.spinTitle');
    const spinHint = document.querySelector('.spin-hint');
    if (spinHint) spinHint.innerHTML = t('ui.spinHint').replace(/\n/g, '<br>');
    if (dom.volRange) dom.volRange.title = t('ui.volume');
    // 声音子菜单的中英文字
    if (dom.songTitle && !soundSolo) dom.songTitle.textContent = t('sound.title');
    if (dom.songSub) dom.songSub.textContent = t('music.subtitle');
    if (dom.soundTabs[0]) dom.soundTabs[0].textContent = t('sound.master');
    if (dom.soundTabs[1]) dom.soundTabs[1].textContent = t('sound.music');
    if (dom.soundTabs[2]) dom.soundTabs[2].textContent = t('sound.amb');
    const soundLabels = document.querySelectorAll('#songOverlay .sound-label');
    const labelKeys = ['sound.sound', 'sound.volume', 'sound.amb', 'sound.volume',
      'sound.time'];
    for (let i = 0; i < soundLabels.length; i++) {
      if (labelKeys[i]) soundLabels[i].textContent = t(labelKeys[i]);
    }
    const modes = document.querySelectorAll('#soundModes .sound-mode');
    if (modes[0]) modes[0].title = t('sound.loop');
    if (modes[1]) modes[1].title = t('sound.seq');
    if (modes[2]) modes[2].title = t('sound.shuffle');
    const flagKeys = ['city', 'chatter', 'cars', 'horns', 'sirens'];
    const flags = document.querySelectorAll('.sound-flag');
    for (let i = 0; i < flags.length; i++) flags[i].textContent = t('sound.' + flagKeys[i]);
    if ($('setupTitle')) $('setupTitle').textContent = t('setup.title');
    const setupLabels = document.querySelectorAll('.setup-card .sound-label');
    const setupKeys = ['setup.mode', 'setup.seat1', 'setup.seat2'];
    for (let i = 0; i < setupLabels.length; i++) {
      if (setupKeys[i]) setupLabels[i].textContent = t(setupKeys[i]);
    }
    if ($('setupStart')) $('setupStart').textContent = t('setup.start');
    if ($('setupClose')) $('setupClose').textContent = t('setup.close');
    const setupModes = document.querySelectorAll('#setupModes .sound-mode');
    const setupModeKeys = ['mode.snooker', 'mode.eight', 'mode.nine', 'mode.clearance', 'mode.respotted'];
    for (let i = 0; i < setupModes.length; i++) {
      if (setupModeKeys[i]) setupModes[i].textContent = t(setupModeKeys[i]);
    }
    if (dom.sumRematch) dom.sumRematch.textContent = t('summary.rematch');
    if (dom.sumClose) dom.sumClose.textContent = t('summary.close');
    refreshBoard3D(loadBoard());
    if (dom.tutorialBtn) dom.tutorialBtn.textContent = t('ui.tutorial');
    if (dom.plannerBtn) dom.plannerBtn.textContent = t('ui.planner');
    if (G.plan) updatePlannerHud();
    if (G.replayPromptOpen) showReplayPrompt();
    if (dom.tutorialOverlay && !dom.tutorialOverlay.hidden) renderTutorialGrid();
    if (dom.tutorialCoach && !dom.tutorialCoach.hidden) renderTutorialCoach();
    updateTutorialHud();
    const saveTitle = document.querySelector('.save-menu-title');
    if (saveTitle) saveTitle.textContent = t('save.title');
    if (dom.exportSaveBtn) dom.exportSaveBtn.textContent = t('save.export');
    if (dom.importSaveBtn) dom.importSaveBtn.textContent = t('save.import');

    setOptions($('modeSelect'), {
      restart: t('mode.restart'), classic: t('mode.classic'),
      eightball: t('mode.eight'), nineball: t('mode.nine'),
      clearance: t('mode.clearance'), respottedBlack: t('mode.respotted'),
    });
    setOptions($('speedSelect'), {
      '0.5': t('speed.slow'), '1': t('speed.normal'),
      '2': t('speed.fast'), '4': t('speed.turbo'),
    });
    setOptions($('ambienceSelect'), {
      auto: t('amb.auto'), match: t('amb.match'), day: t('amb.day'),
      evening: t('amb.evening'), night: t('amb.night'),
    });
    setOptions($('guideSelect'), {
      0: t('guide.off'), 1: t('guide.cue'), 2: t('guide.first'), 3: t('guide.all'), 4: t('guide.fan'),
    });
    for (const sel of [dom.seatASelect, dom.seatBSelect]) {
      if (!sel) continue;
      const op = sel.querySelector('option[value="human"]');
      if (op) op.textContent = t('ui.human');
    }

    if (dom.statusPrev) dom.statusPrev.textContent = '';
    updateHUD();
    updateBallCount();
    refreshSoundUI();
    refreshOrbitBtn();
    refreshFpBtn();
    renderSpinPad();
    // 手机抽屉的标题/按钮文案也跟着切
    if (SNK.mobile && SNK.mobile.refreshText) SNK.mobile.refreshText();
  }

  if (dom.langSelect) {
    dom.langSelect.addEventListener('change', () => {
      if (!I) return;
      I.setLang(dom.langSelect.value);
      applyLanguage();
      dom.langSelect.blur();
      showMsg('Language / 语言', I.lang === 'zh' ? '界面已切换为中文' : 'Interface switched to English', 1800);
    });
  }

  window.SNK.game = {
    G: G,
    resetGame: resetGame,
    publicState: publicState,
    showMsg: showMsg,
    toggle3d: toggle3d,
    setOrbit: function (on) { setOrbitView(on); },
    setFirstPerson: setFirstPerson,
    isFirstPerson: function () { return !!G.fpView; },
    isFpAim: function () { return fpAimActive(); },
    fpLookToggle: function () {
      if (!R3D || !R3D.firstPersonLookToggle) return false;
      return R3D.firstPersonLookToggle();
    },
    fpLookStart: function () { if (R3D && R3D.firstPersonLookStart) R3D.firstPersonLookStart(); },
    fpLookMove: function (dx, dy) { if (R3D && R3D.firstPersonLookMove) R3D.firstPersonLookMove(dx, dy); },
    fpLookEnd: function () { if (R3D && R3D.firstPersonLookEnd) R3D.firstPersonLookEnd(); },
    is3d: function () { return use3d; },
    refreshViewClass: refreshViewClass,
    toggleFpObserve: toggleFpObserve,
    openSongMenu: openSongMenu,
    closeSongMenu: closeSongMenu,
    openSoundMenu: openSoundMenu,
    openSetupMenu: openSetupMenu,
    closeSetupMenu: closeSetupMenu,
    openCalendar: openCalendar,
    closeCalendar: closeCalendar,
    isFpObserve: function () { return !!G.fpObserve; },
    updatePowerDisplay: updatePowerDisplay,
    moveCueBallStep: moveCueBallStep,
    moveCueBallRelative: moveCueBallRelative,
    dpadNudge: dpadNudge,
    fpPad: fpPad,
    setVirtualKey: function (key, down) { G.keysPressed[key] = !!down; },
    togglePrecise: function () {
      G.preciseMode = !G.preciseMode;
      aimHoldT = 0;
      document.body.classList.toggle('precise-mode', G.preciseMode);
      return G.preciseMode;
    },
    isPrecise: function () { return !!G.preciseMode; },
    suspendPlacementFollow: suspendPlacementFollow,
    confirmPlacement: confirmPlacement,
    spectate: spectate,
    toggleUiHidden: toggleUiHidden,
    showSummary: showSummary,
    // 调试/测试入口：直接让某个座位说一句，不参与正式逻辑
    chat: function (seat, category, ctx) { return say(seat, category, ctx); },
  };

  // 起始座位：默认 1=Human、2=大师 147；从球杆架菜单选过的组合要跨 8/9 球
  // 重载保留，所以先读 localStorage。
  let savedSeats = null;
  try { savedSeats = JSON.parse(localStorage.getItem('snk.seats') || 'null'); } catch (e) { /* ignore */ }
  if (dom.seatASelect) dom.seatASelect.value = (savedSeats && savedSeats.a) || 'human';
  if (dom.seatBSelect) dom.seatBSelect.value = (savedSeats && savedSeats.b) || 'master';
  applySeats();
  applyLanguage();

  if (dom.viewBtn) {
    dom.viewBtn.textContent = viewBtnText();
    if (!R3D || !R3D.available()) dom.viewBtn.style.display = 'none';
  }
  if (dom.orbitBtn) {
    dom.orbitBtn.addEventListener('click', () => {
      if (G.fpView) {
        setFirstPerson(false);
        setOrbitView(true);
        return;
      }
      setOrbitView(!orbitView);
    });
  }
  if (dom.fpBtn) {
    dom.fpBtn.addEventListener('click', () => setFirstPerson(!G.fpView));
  }
  refreshOrbitBtn();
  refreshFpBtn();
  refreshViewClass();
  if (canvas3d && !use3d) canvas3d.style.display = 'none';
  if (dom.modeSelect) dom.modeSelect.value = G.gameMode;

  resetGame();
  // 启动期的两次 resetGame 已经跑完，从这里开始才允许写 auto 档。
  autoSaveEnabled = true;
  autoSaveGame();
  loop();

  // 从 8/9 球模式点教程时自动切回斯诺克并直接打开课程菜单
  if (location.search.indexOf('tutorial=1') >= 0) {
    setTimeout(openTutorialMenu, 350);
  }

  // 注意：selftest.js 在本文件之后加载，所以判断必须放进回调里再查一次
  if (location.search.indexOf('selftest') >= 0) {
    setTimeout(() => {
      if (C.selftest && C.selftest.run) C.selftest.run();
    }, 200);
  }
})(window.SNK = window.SNK || {});
