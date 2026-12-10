// ================================================================
//  i18n.js — 中英文界面
//
//  只做三件事：
//    1. 保存/读取语言（localStorage: snk.lang）；
//    2. t(key, vars) 给静态 UI 与格式串用；
//    3. tr(text) 给现有 showMsg/showFoul 的英文原文做整句替换。
//  动态球名、座位名、单杆数字等由 main.js 调 t / ballName 组合。
// ================================================================
(function (SNK) {
  'use strict';
  if (!SNK) return;

  const KEY = 'snk.lang';
  let lang = 'en';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'zh' || saved === 'en') lang = saved;
    else if ((navigator.language || '').toLowerCase().indexOf('zh') === 0) lang = 'zh';
  } catch (e) { /* ignore */ }

  const DICT = {
    en: {
      'ui.human': 'Human',
      'ui.break': 'Break',
      'ui.high': 'High {n}',
      'ui.shoot': 'Shoot',
      'ui.confirm': 'Confirm',
      'ui.pause': 'Pause',
      'ui.resume': 'Resume',
      'ui.restart': 'Restart',
      'ui.view2d': '2D View',
      'ui.view3d': '3D View',
      'ui.orbit': '3D Orbit',
      'ui.topView': 'Top View',
      'ui.fp': '1st Person',
      'ui.fpExit': 'Exit 1st',
      'music.title': 'Music',
      'music.subtitle': 'Click to play',
      'sound.title': 'Sound',
      'sound.on': 'On',
      'sound.off': 'Off',
      'sound.sound': 'Sound',
      'sound.master': 'Master',
      'sound.music': 'Music',
      'sound.amb': 'Ambience',
      'sound.volume': 'Volume',
      'sound.play': 'Play',
      'sound.pause': 'Pause',
      'sound.time': 'Time',
      'sound.loop': 'Repeat one',
      'sound.seq': 'In order',
      'sound.shuffle': 'Shuffle',
      'sound.city': 'City hum',
      'sound.chatter': 'Room voices',
      'sound.cars': 'Traffic',
      'sound.horns': 'Horns',
      'sound.sirens': 'Sirens',
      'setup.title': 'Table setup',
      'setup.mode': 'Game',
      'setup.seat1': 'Seat 1',
      'setup.seat2': 'Seat 2',
      'setup.start': 'Start',
      'setup.close': 'Close',
      'music.live': 'Live jazz trio · procedural',
      'music.close': 'Close',
      'cal.title': 'Calendar',
      'cal.close': 'Close',
      'cal.today': 'Today',
      'cal.clockHint': 'Wall clock · local time',
      'ui.saves': 'Saves',
      'ui.soundOn': 'Sound On',
      'msg.snookered': '{name} is snookered',
      'ui.soundOff': 'Sound Off',
      'ui.soundClick': 'Sound: click to enable',
      'ui.spinTitle': 'Spin / pitch',
      'ui.spinCentre': 'Centre',
      'ui.tutorial': 'Tutorial',
      'ui.planner': 'Planner',
      'mobile.menu': 'Settings',
      'mobile.players': 'Players & game',
      'mobile.spin': 'Spin & power',
      'mobile.view': 'Guide, view & saves',
      'mobile.fullscreen': 'Fullscreen',
      'mobile.fullscreenExit': 'Exit fullscreen',
      'mobile.desktopLayout': 'Desktop layout',
      'mobile.mobileLayout': 'Mobile layout',
      'mobile.zoom': 'Zoom {x}×',
      'mobile.rotateTitle': 'Landscape recommended',
      'mobile.rotateDesc': 'Turn the phone sideways and go fullscreen — the table gets much bigger.',
      'mobile.gotIt': 'Got it',
      'mobile.fine': 'Fine',
      'mobile.observeView': 'Observe view',
      'mobile.shotView': 'Shot view',
      'mobile.hideUi': 'Hide UI (watch only)',
      'mobile.foot': 'Tap ☰ to reopen. Pinch with two fingers to zoom the table; drag to pan. Drag on the table to aim, tap to lock the aim, then press <b>Shoot</b>.',
      'plan.title': 'Shot planner',
      'plan.step0': 'Step 1 / 3',
      'plan.step1': 'Step 2 / 3',
      'plan.step2': 'Step 3 / 3',
      'plan.step3': 'Solution',
      'plan.hint0': 'Click the ball the white should hit first.',
      'plan.hint1': 'Click where that ball should finish.',
      'plan.hint2': 'Click where the white should stop.',
      'plan.hint3': 'Apply, then adjust power or spin if you want.',
      'plan.solving': 'Solving…',
      'plan.result': 'Power {pct}% · {spin} · target miss {obj}px · white miss {cue}px',
      'plan.no': 'No route found: {error}',
      'plan.apply': 'Apply',
      'plan.clear': 'Clear',
      'plan.exit': 'Exit',
      'plan.enter': 'Planner: click 3 points — first contact, object target, white target.',
      'plan.applied': 'Solution applied: {pct}% power · {spin}.',
      'plan.needAim': 'Planner works on your turn, with the balls still.',
      'plan.noTutorial': 'Exit the tutorial first.',
      'plan.badBall': 'Click a ball (not the white).',
      'tut.title': 'Tutorial',
      'tut.note': 'Pick any lesson. Progress is saved on this device.',
      'tut.allDone': 'All lessons complete.',
      'tut.step': 'Step {n} / {total}',
      'tut.coach': 'Coach notes',
      'tut.close': 'Close',
      'tut.demo': 'Watch demo',
      'tut.demoDone': 'Demo shot',
      'tut.demoDoneSub': 'Watch the white ball. The setup resets for your turn.',
      'tut.retry': 'Retry',
      'tut.lessons': 'Lessons',
      'tut.exit': 'Exit',
      'tut.next': 'Next lesson',
      'tut.pass': 'Lesson complete',
      'tut.fail': 'Not yet',
      'tut.stepClear': 'Step clear',
      'tut.wait': 'Wait for the balls to stop',
      'replay.title': 'Foul and a miss',
      'replay.text': '{offender} failed to escape. Ask them to play again from the same position?',
      'replay.play': 'Play from here',
      'replay.again': 'Ask again',
      'replay.asked': '{incoming} asks {offender} to play again from the same position.',
      'replay.playing': '{offender} plays again from the same position.',
      'ui.cueRaised': 'cue {deg}°',
      'msg.cueBlockedTitle': 'Cue blocked',
      'msg.cueBlocked': 'Something is tight behind the cue ball. The cue has been raised to {deg}° automatically; raise it further for even lower contact.',
      'ui.powerDrag': 'Drag to set power',
      'ui.volume': 'Volume',
      'ui.spinHint': 'Click label to centre\nW/S or ↑/↓ power · A/D or ←/→ aim\nShift spin · F slow mode\nCtrl+Shift/PageUp pitch · X reset',
      'ui.reds': 'Reds',
      'ui.ballsLeft': 'Balls left',
      'ui.on': 'On',
      'ui.ballOn': 'Ball on',
      'ui.lowestFirst': 'lowest first',
      'ui.openTable': 'Open table',
      'ui.solids': 'Solids',
      'ui.stripes': 'Stripes',
      'ui.eight': '8-ball',
      'ui.clearance': 'Clearance',
      'ui.respotted': 'Respotted black',
      'ui.turn': 'Turn',
      'ui.thinking': 'Thinking…', 'ui.paused': 'Paused',
      'ui.bgmOn': 'BGM On', 'ui.bgmOff': 'BGM Off',
      'speed.slow': 'Slow', 'speed.normal': 'Normal', 'speed.fast': 'Fast', 'speed.turbo': 'Turbo',
      'mode.restart': 'Restart', 'mode.snooker': 'Snooker', 'mode.eight': '8-Ball',
      'mode.nine': '9-Ball', 'mode.clearance': 'Clearance', 'mode.respotted': 'Respotted Black',
      'amb.auto': 'Auto (real time)', 'amb.match': 'Match', 'amb.day': 'Day',
      'amb.evening': 'Evening', 'amb.night': 'Night',
      'gfx.auto': 'Quality: Auto', 'gfx.low': 'Quality: Low',
      'gfx.medium': 'Quality: Medium', 'gfx.high': 'Quality: High',
      'guide.off': 'Guide: Off', 'guide.cue': 'Guide: Cue',
      'guide.first': 'Guide: Cue + First', 'guide.all': 'Guide: All', 'guide.fan': 'Guide: Fade + Fan',
      'turn.seatOn': 'Seat {seat} · on {ball}',
      'turn.eight': '8-Ball · Seat {seat} · {group}',
      'turn.nine': '9-Ball · Seat {seat} · on {ball}',
      'turn.clearance': 'Clearance · Seat {seat}',
      'turn.respotted': 'Respotted black · Seat {seat}',
      'turn.placing': 'Cue ball in hand · Seat {seat} · inside the D',
      'label.anyColor': 'any colour',
      'label.anyBall': 'any ball',
      'label.solids': 'solids',
      'label.stripes': 'stripes',
      'label.eight': 'the 8-ball',
      'label.open': 'open table',
      'label.red': 'red ball', 'label.yellow': 'yellow ball', 'label.green': 'green ball',
      'label.brown': 'brown ball', 'label.blue': 'blue ball', 'label.pink': 'pink ball',
      'label.black': 'black ball', 'label.white': 'white ball',
      'summary.frame': 'Frame',
      'summary.max': 'Frame · Maximum 147',
      'summary.points': 'Points', 'summary.shots': 'Shots', 'summary.pots': 'Balls potted',
      'summary.rate': 'Pot rate*', 'summary.best': 'Highest break', 'summary.fouls': 'Fouls',
      'summary.foulPoints': 'Points given away', 'summary.safeties': 'Safeties played',
      'summary.snookers': 'Snookers made', 'summary.visits': 'Visits',
      'summary.avg': 'Points per visit',
      'summary.nextAuto': 'Next frame starts automatically…',
      'summary.hint': 'Press R to rematch · Esc to close',
      'summary.rematch': 'Rematch', 'summary.close': 'Close',
      'board.title': 'Leaderboard', 'board.sub': 'Highest score first · same score, faster time wins',
      'board.name': 'Name', 'board.score': 'Score', 'board.time': 'Time', 'board.best': 'Best break',
      'board.placeholder': 'Your name', 'board.record': 'Record this score', 'board.skip': 'Skip',
      'save.title': 'Saved games', 'save.empty': 'Empty', 'save.save': 'Save', 'save.load': 'Load',
      'save.export': 'Export save file…', 'save.import': 'Import save file…',
      'save.auto': 'Auto', 'save.slot': 'Slot {n}',
      'save.saveTo': 'Save to {slot}', 'save.wait': 'Wait for the balls to stop',
      'save.savedTo': 'Saved to {slot}',
      'mode.restart': 'Restart', 'mode.classic': 'Snooker', 'mode.eight': '8-Ball',
      'mode.nine': '9-Ball', 'mode.clearance': 'Clearance', 'mode.respotted': 'Respotted Black',
      'speed.slow': 'Slow', 'speed.normal': 'Normal', 'speed.fast': 'Fast', 'speed.turbo': 'Turbo',
      'amb.auto': 'Auto (real time)', 'amb.match': 'Match', 'amb.day': 'Day',
      'amb.evening': 'Evening', 'amb.night': 'Night',
      'guide.off': 'Guide: Off', 'guide.cue': 'Guide: Cue',
      'guide.first': 'Guide: Cue + First', 'guide.all': 'Guide: All', 'guide.fan': 'Guide: Fade + Fan',
    },
    zh: {
      'ui.human': '玩家',
      'ui.break': '单杆',
      'ui.high': '最高 {n}',
      'ui.shoot': '击球',
      'ui.confirm': '确认',
      'ui.pause': '暂停',
      'ui.resume': '继续',
      'ui.restart': '重新开始',
      'ui.view2d': '2D 视图',
      'ui.view3d': '3D 视图',
      'ui.orbit': '3D 环绕',
      'ui.topView': '俯视图',
      'ui.freeView': '3D 自由视图',
      'ui.fp': '第一人称',
      'ui.fpExit': '退出第一人称',
      'music.title': '音乐',
      'music.subtitle': '点击即播放',
      'sound.title': '声音',
      'sound.on': '开',
      'sound.off': '关',
      'sound.sound': '声音',
      'sound.master': '总览',
      'sound.music': '音乐',
      'sound.amb': '环境',
      'sound.volume': '音量',
      'sound.play': '播放',
      'sound.pause': '暂停',
      'sound.time': '时间',
      'sound.loop': '单曲循环',
      'sound.seq': '顺序',
      'sound.shuffle': '随机',
      'sound.city': '城市底噪',
      'sound.chatter': '室内人声',
      'sound.cars': '车流',
      'sound.horns': '汽车喇叭',
      'sound.sirens': '警笛',
      'setup.title': '对局设置',
      'setup.mode': '项目',
      'setup.seat1': '座位 1',
      'setup.seat2': '座位 2',
      'setup.start': '开始',
      'setup.close': '关闭',
      'music.live': '实时爵士三重奏 · 程序生成',
      'music.close': '关闭',
      'cal.title': '日历',
      'cal.close': '关闭',
      'cal.today': '今天',
      'cal.clockHint': '墙上挂钟 · 本机时间',
      'ui.saves': '存档',
      'ui.soundOn': '声音开',
      'msg.snookered': '{name} 被做斯诺克',
      'ui.soundOff': '声音关',
      'ui.soundClick': '声音：点击启用',
      'ui.spinTitle': '加塞 / 俯仰',
      'ui.spinCentre': '中心',
      'ui.tutorial': '教程',
      'ui.planner': '规划',
      'mobile.menu': '设置',
      'mobile.players': '选手与模式',
      'mobile.spin': '加塞与力度',
      'mobile.view': '辅助线、视角与存档',
      'mobile.fullscreen': '全屏',
      'mobile.fullscreenExit': '退出全屏',
      'mobile.desktopLayout': '桌面布局',
      'mobile.mobileLayout': '手机布局',
      'mobile.zoom': '缩放 {x}×',
      'mobile.rotateTitle': '推荐横屏游玩',
      'mobile.rotateDesc': '把手机横过来并进全屏，球台会大很多。',
      'mobile.gotIt': '知道了',
      'mobile.fine': '微调',
      'mobile.observeView': '观察视角',
      'mobile.shotView': '击球视角',
      'mobile.hideUi': '隐藏界面（只看球台）',
      'mobile.foot': '点右上角 ☰ 再打开。双指缩放球台、拖动平移；单指在台面拖动瞄准，点一下锁定方向，再按 <b>击球</b>。',
      'plan.title': '三点规划',
      'plan.step0': '第 1 / 3 步',
      'plan.step1': '第 2 / 3 步',
      'plan.step2': '第 3 / 3 步',
      'plan.step3': '方案',
      'plan.hint0': '点一颗球：白球要先撞到它。',
      'plan.hint1': '点一个位置：被撞球最终要去哪。',
      'plan.hint2': '点一个位置：白球最终要停在哪。',
      'plan.hint3': '点应用，再按需要调力度或加塞。',
      'plan.solving': '计算中…',
      'plan.result': '力度 {pct}% · {spin} · 目标球误差 {obj}px · 白球误差 {cue}px',
      'plan.no': '没找到线路：{error}',
      'plan.apply': '应用',
      'plan.clear': '清空',
      'plan.exit': '退出',
      'plan.enter': '规划：点 3 个位置——首碰球、目标球终点、白球终点。',
      'plan.applied': '方案已应用：力度 {pct}% · {spin}。',
      'plan.needAim': '轮到你、球停稳时才能用规划。',
      'plan.noTutorial': '先退出教学模式。',
      'plan.badBall': '点一颗球（不是白球）。',
      'tut.title': '教学模式',
      'tut.note': '任选一课。进度保存在本机。',
      'tut.allDone': '全部课程完成。',
      'tut.step': '第 {n} / {total} 步',
      'tut.coach': '教练笔记',
      'tut.close': '关闭',
      'tut.demo': '看演示',
      'tut.demoDone': '演示杆',
      'tut.demoDoneSub': '注意白球路线，马上重置，轮到你。',
      'tut.retry': '重试',
      'tut.lessons': '课程',
      'tut.exit': '退出',
      'tut.next': '下一课',
      'tut.pass': '课程完成',
      'tut.fail': '还差一点',
      'tut.stepClear': '本步完成',
      'tut.wait': '等球停下来',
      'replay.title': '犯规与未解到',
      'replay.text': '{offender} 没能解到球。要他/她从原位再解一次吗？',
      'replay.play': '我来打',
      'replay.again': '让对方重解',
      'replay.asked': '{incoming} 要求 {offender} 从原位再解一次。',
      'replay.playing': '{offender} 从原位重新解球。',
      'ui.cueRaised': '抬杆 {deg}°',
      'msg.cueBlockedTitle': '后斯诺克',
      'msg.cueBlocked': '白球背后被球/库边挡住。球杆已自动抬到 {deg}°；想打更低的位置，可在俯仰环上继续抬高。',
      'ui.powerDrag': '拖动力度条设置力度',
      'ui.volume': '音量',
      'ui.spinHint': '点击文字回正\nW/S 或 ↑/↓ 力度 · A/D 或 ←/→ 方向\nShift 调塞 · F 切换慢速\nCtrl+Shift/PageUp 俯仰 · X 清空',
      'ui.reds': '红球',
      'ui.ballsLeft': '剩余球',
      'ui.on': '目标',
      'ui.ballOn': '目标球',
      'ui.lowestFirst': '先打最小号',
      'ui.openTable': '开放球台',
      'ui.solids': '全色球',
      'ui.stripes': '花色球',
      'ui.eight': '8 号球',
      'ui.clearance': '清彩',
      'ui.respotted': '复位黑球',
      'ui.turn': '回合',
      'ui.thinking': '思考中…', 'ui.paused': '已暂停',
      'ui.bgmOn': 'BGM 开', 'ui.bgmOff': 'BGM 关',
      'speed.slow': '慢', 'speed.normal': '正常', 'speed.fast': '快', 'speed.turbo': '极快',
      'mode.restart': '重新开始', 'mode.snooker': '斯诺克', 'mode.eight': '8 球',
      'mode.nine': '9 球', 'mode.clearance': '清彩', 'mode.respotted': '复位黑球',
      'amb.auto': '自动（按现实时间）', 'amb.match': '比赛', 'amb.day': '白天',
      'amb.evening': '傍晚', 'amb.night': '夜晚',
      'gfx.auto': '画质：自动', 'gfx.low': '画质：低',
      'gfx.medium': '画质：中', 'gfx.high': '画质：高',
      'guide.off': '辅助线：关', 'guide.cue': '辅助线：母球',
      'guide.first': '辅助线：母球 + 首触', 'guide.all': '辅助线：全部', 'guide.fan': '辅助线：渐变 + 扇形',
      'turn.seatOn': '座位 {seat} · 目标 {ball}',
      'turn.eight': '8 球 · 座位 {seat} · {group}',
      'turn.nine': '9 球 · 座位 {seat} · 目标 {ball}',
      'turn.clearance': '清彩 · 座位 {seat}',
      'turn.respotted': '复位黑球 · 座位 {seat}',
      'turn.placing': '自由球 · 座位 {seat} · D 区内摆球',
      'label.anyColor': '任意彩球',
      'label.anyBall': '任意球',
      'label.solids': '全色球',
      'label.stripes': '花色球',
      'label.eight': '8 号球',
      'label.open': '开放球台',
      'label.red': '红球', 'label.yellow': '黄球', 'label.green': '绿球',
      'label.brown': '棕球', 'label.blue': '蓝球', 'label.pink': '粉球',
      'label.black': '黑球', 'label.white': '白球',
      'summary.frame': '本局',
      'summary.max': '本局 · 满分 147',
      'summary.points': '得分', 'summary.shots': '出杆', 'summary.pots': '进球',
      'summary.rate': '进球率*', 'summary.best': '最高单杆', 'summary.fouls': '犯规',
      'summary.foulPoints': '送分', 'summary.safeties': '防守',
      'summary.snookers': '做成斯诺克', 'summary.visits': '上手',
      'summary.avg': '每次上手得分',
      'summary.nextAuto': '下一局将自动开始…',
      'summary.hint': '按 R 再来一局 · Esc 关闭',
      'summary.rematch': '再来一局', 'summary.close': '关闭',
      'board.title': '排行榜', 'board.sub': '分数高者在前 · 同分用时短者在前',
      'board.name': '名字', 'board.score': '分数', 'board.time': '用时', 'board.best': '最高单杆',
      'board.placeholder': '输入名字', 'board.record': '记录本次成绩', 'board.skip': '不记录',
      'save.title': '存档', 'save.empty': '空', 'save.save': '保存', 'save.load': '读取',
      'save.export': '导出存档…', 'save.import': '导入存档…',
      'save.auto': '自动', 'save.slot': '存档 {n}',
      'save.saveTo': '保存到 {slot}', 'save.wait': '等球停稳',
      'save.savedTo': '已保存到 {slot}',
      'mode.restart': '重新开始', 'mode.classic': '斯诺克', 'mode.eight': '8 球',
      'mode.nine': '9 球', 'mode.clearance': '清彩', 'mode.respotted': '复位黑球',
      'speed.slow': '慢速', 'speed.normal': '正常', 'speed.fast': '快速', 'speed.turbo': '极快',
      'amb.auto': '自动（跟随时间）', 'amb.match': '比赛', 'amb.day': '白天',
      'amb.evening': '傍晚', 'amb.night': '夜晚',
      'guide.off': '辅助线：关', 'guide.cue': '辅助线：母球',
      'guide.first': '辅助线：母球 + 首触', 'guide.all': '辅助线：全部', 'guide.fan': '辅助线：渐变 + 扇形',
    },
  };

  // 现有 showMsg/showFoul 的整句替换。英文原文作为 key，只维护中文。
  const PHRASES = {
    'New frame': '新的一局',
    'Aim with the mouse · set power on the bar · <em>Shoot</em> with Space':
      '鼠标瞄准 · 力度条设置力度 · 按 <em>空格</em> 或点击击球',
    'Drag on the table to aim · set power on the bar · tap <em>Shoot</em>':
      '在台面拖动瞄准 · 力度条设置力度 · 点 <em>击球</em>',
    'Aim locked · tap to move · ← → to fine-tune':
      '方向已锁定 · 点台面解除 · ← → 微调',
    'Drag on the table or use the D-pad to aim · ↑/↓ sets power · tap <em>Shoot</em>':
      '在台面拖动或用方向键瞄准 · ↑/↓ 调力度 · 点 <em>击球</em>',
    'Use the D-pad ↑ / ↓ to set power, then tap <em>Shoot</em>':
      '用方向键 ↑/↓ 调力度，然后点 <em>击球</em>',
    'Drag to orbit · D-pad ←/→ orbit · ↑/↓ height · Shoot to play':
      '拖动绕台 · 方向键 ←/→ 绕台 · ↑/↓ 升降 · 点击球',
    'Move the cue ball with the D-pad or by dragging · tap Confirm when done':
      '用方向键或拖动移动白球 · 放好后点确认',
    'Drag or D-pad to aim · ↑/↓ power · Observe view in the menu · tap Shoot':
      '拖动或方向键瞄准 · ↑/↓ 力度 · 菜单里切观察视角 · 点出杆',
    'Observation view · D-pad ←/→ orbit · ↑/↓ height · tap Observe again to return':
      '观察视角 · 方向键 ←/→ 绕台 · ↑/↓ 升降 · 再点观察返回',
    'Shot view · D-pad ←/→ aim · ↑/↓ power':
      '击球视角 · 方向键 ←/→ 瞄准 · ↑/↓ 力度',

    'Tap the table to lock the aim': '点一下台面锁定方向',
    'Set some power first': '先设置力度',
    'Drag the power bar, or press <em>&larr;</em> <em>&rarr;</em>':
      '拖动力度条，或按方向键调整',
    'Drag the power bar, or press <em>W</em>/<em>S</em> or <em>&uarr;</em>/<em>&darr;</em>':
      '拖动力度条，或按 W/S 或 ↑/↓ 调整',
    'Cue ball in hand': '白球自由球',
    'Drag the white anywhere inside the D, then press <em>Space</em> to confirm':
      '把白球拖到 D 区任意位置，然后按 <em>空格</em> 确认',
    'Drag the white anywhere inside the D, then tap <em>Confirm</em>':
      '把白球拖到 D 区任意位置，然后点 <em>确认</em>',
    'Move the white inside the D with the D-pad, then tap <em>Confirm</em>':
      '用方向键把白球移到 D 区内，然后点 <em>确认</em>',
    'Placing the cue ball': '摆放白球',
    'Drag inside the D, then press Space to confirm': '在 D 区内拖动，按空格确认',
    'Drag inside the D, then tap Confirm': '在 D 区内拖动，点确认',
    'Move the white inside the D, then tap Confirm': '在 D 区内移动白球，点确认',
    'The cue ball must be inside the D': '白球必须放在 D 区内',
    '8-Ball': '8 球',
    'Open table · pot any colour to choose solids or stripes, then the 8-ball':
      '开放球台 · 先进任意球定组，再打 8 号球',
    '9-Ball': '9 球',
    'Hit the lowest-numbered ball first · pot the 9 to win':
      '必须先碰台面最小号球 · 打进 9 号球获胜',
    'Clearance': '清彩',
    'Pot the colours in order: yellow &rarr; green &rarr; brown &rarr; blue &rarr; pink &rarr; black':
      '按顺序清彩：黄球 &rarr; 绿球 &rarr; 棕球 &rarr; 蓝球 &rarr; 粉球 &rarr; 黑球',
    'Respotted black': '复位黑球',
    'Pot the black to win the frame': '打进黑球赢下本局',
    'Snooker': '斯诺克',
    '8-Ball break': '8 球开球',
    '8-ball potted on the break — re-racking': '开球打进 8 号球——重新摆球',
    '147 on': '147 在望',
    'Maximum 147': '满分 147',
    'Century': '百分杆',
    'Half-century': '五十分杆',
    'Snookers required': '需要斯诺克',
    'Negative play': '消极球',
    'Game loaded': '读档成功',
    'Orbit view': '环绕视角',
    'Move mouse to aim · drag to look around · wheel zoom · Space/Shoot to play · C reset · Esc top view':
      '移动鼠标瞄准 · 拖动看四周 · 滚轮缩放 · 空格/击球按钮出杆 · C 重置 · Esc 回俯视',
    '3D unavailable': '3D 不可用',
    'three.js not found, or this browser has no WebGL': 'three.js 未加载，或浏览器不支持 WebGL',
    'Frame': '本局',
    'Frame · Maximum 147': '本局 · 满分 147',
    'Points': '得分', 'Shots': '出杆', 'Balls potted': '进球', 'Pot rate*': '进球率*',
    'Highest break': '最高单杆', 'Fouls': '犯规', 'Points given away': '送分',
    'Safeties played': '防守', 'Snookers made': '做成斯诺克', 'Visits': '上手',
    'Points per visit': '每次上手得分',
    'Next frame starts automatically…': '下一局将自动开始…',
    'Press R to rematch · Esc to close': '按 R 再来一局 · Esc 关闭',
    'Rematch': '再来一局', 'Close': '关闭',
    'Saved games': '存档', 'Empty': '空', 'Save': '保存', 'Load': '读取',
    'Export save file…': '导出存档…', 'Import save file…': '导入存档…',
    'Auto': '自动',
    'Ball on': '目标球',
    'Open table': '开放球台', 'Solids': '全色球', 'Stripes': '花色球',
    'Reds': '红球', 'Balls left': '剩余球', 'On': '目标', 'Clearance': '清彩',
    'Respotted black': '复位黑球', '8-ball': '8 号球',
    'any colour': '任意彩球', 'any ball': '任意球', 'solids': '全色球',
    'stripes': '花色球', 'the 8-ball': '8 号球', 'open table': '开放球台',
    'red ball': '红球', 'yellow ball': '黄球', 'green ball': '绿球',
    'brown ball': '棕球', 'blue ball': '蓝球', 'pink ball': '粉球',
    'black ball': '黑球', 'white ball': '白球',
    'Centre': '中心', 'Top': '高杆', 'Bottom': '低杆', 'Left': '左塞', 'Right': '右塞',
    'Top + Right': '高杆 + 右塞', 'Top + Left': '高杆 + 左塞',
    'Bottom + Right': '低杆 + 右塞', 'Bottom + Left': '低杆 + 左塞',
    'Drag to enter 3D · idle 1–1.5 min then slow orbit · Wheel to zoom · C for the top view · Esc to hide the UI':
      '拖动进入 3D · 闲置 1~1.5 分钟后缓慢环绕 · 滚轮缩放 · C 回俯视 · Esc 隐藏界面',
    'Spectating (2D view) · Esc to hide the UI': '观战中（2D）· 按 Esc 隐藏界面',
    'Aim locked · click to move · wheel or ← → to fine-tune':
      '瞄准已锁定 · 点击解锁 · 滚轮或 ← → 微调',
    'Click the table to lock the aim': '点击台面锁定瞄准',
    'Free ball': '自由球',
    'Foul': '犯规',
    'Foul: no ball hit': '犯规：空杆',
    'Foul: wrong ball first': '犯规：先碰错球',
    'Foul: cue ball potted': '犯规：白球落袋',
    'Foul: no ball on the table': '犯规：台面无目标球',
    'Foul: no ball hit the cushion': '犯规：没有球碰库',
    'Foul: ball off the table': '犯规：球跳出台面',
    'Foul: push shot': '犯规：推杆',
    'Safety': '防守', 'Pot': '进球', 'Shot': '出杆',
    'Tight snooker · opponent must go off cushions': '严密斯诺克 · 对手只能撞库解',
    'Nothing on · playing safe': '没有机会 · 打安全球',
    'Risk too high · playing safe': '风险太高 · 打安全球',
    'Break off · thin on the pack, cue ball away from the pack':
      '开球 · 薄碰球堆，白球回开球区',
    'No pot and no safe shot available': '没有进球线路，也没有安全球',
    'AI shot': 'AI 出杆',
  };

  function dict() { return DICT[lang] || DICT.en; }

  function t(key, vars) {
    const d = dict();
    let s = d[key];
    if (s === undefined) s = (DICT.en[key] !== undefined ? DICT.en[key] : key);
    if (vars) {
      for (const k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          s = s.split('{' + k + '}').join(String(vars[k]));
        }
      }
    }
    return s;
  }

  function tr(text) {
    if (lang === 'en' || !text) return text;
    if (PHRASES[text] !== undefined) return PHRASES[text];

    let m;
    if ((m = /^(.+) has made a 147$/.exec(text))) return m[1] + ' 打出了 147';
    if ((m = /^(.+) breaks 100$/.exec(text))) return m[1] + ' 单杆破百';
    if ((m = /^(.+) passes 50$/.exec(text))) return m[1] + ' 单杆超过 50';
    if ((m = /^(.+) is snookered — no direct line to a legal ball$/.exec(text)))
      return m[1] + ' 被做斯诺克——没有直接解球线路';
    if ((m = /^(.+) is on for a maximum — (.+) scored, (.+) left$/.exec(text)))
      return m[1] + ' 有机会打出 147——已得 ' + m[2] + '，台面剩 ' + m[3];
    if ((m = /^(.+) trails by (\d+) with (\d+) on the table$/.exec(text)))
      return m[1] + ' 落后 ' + m[2] + ' 分，台面还剩 ' + m[3] + ' 分';
    if ((m = /^Scores level at (.+) — black respotted, first pot wins$/.exec(text)))
      return '比分 ' + m[1] + ' 打平，黑球复位，先打进者获胜';
    if ((m = /^(.+) · (\d+) away$/.exec(text))) return m[1] + ' · 罚 ' + m[2] + ' 分';

    const zhBall = {
      red: '红球', yellow: '黄球', green: '绿球', brown: '棕球',
      blue: '蓝球', pink: '粉球', black: '黑球', white: '白球',
      eight: '8 号球',
    };
    if ((m = /^Potting the (\w+)$/.exec(text)))
      return '打进' + (zhBall[m[1]] || m[1]);
    if ((m = /^Attacking · (\w+) for (\d+)$/.exec(text)))
      return '进攻 · ' + (zhBall[m[1]] || m[1]) + ' ' + m[2] + ' 分';
    if ((m = /^Chasing 147 · (\w+) for (\d+)$/.exec(text)))
      return '追 147 · ' + (zhBall[m[1]] || m[1]) + ' ' + m[2] + ' 分';
    if ((m = /^Legal correction · (.+)$/.exec(text)))
      return '合法修正 · ' + tr(m[1]);
    if ((m = /^Forced pot · (.+)$/.exec(text)))
      return '强行进攻 · ' + (m[1] === 'attacking' ? '进攻' : m[1]);
    if ((m = /^Banked pot$/.exec(text))) return '翻袋';
    if ((m = /^Combination pot$/.exec(text))) return '组合球';
    if ((m = /^Cushion-route pot$/.exec(text))) return '一库进球';

    if (text === 'No ball hit') return '空杆';
    if (text === 'Cue ball potted') return '白球落袋';
    if (text === 'Must hit a colour first, but hit a red') return '必须先碰彩球，但碰到了红球';
    if ((m = /^Must hit a red first, but hit (.+)$/.exec(text))) return '必须先碰红球，但碰到了' + m[1];
    if ((m = /^Must hit (.+) first, but hit (.+)$/.exec(text))) return '必须先碰' + m[1] + '，但碰到了' + m[2];
    if ((m = /^Potted (.+) while on a red$/.exec(text))) return '打红球阶段打进了' + m[1];
    if ((m = /^Must pot (.+), but potted (.+)$/.exec(text))) return '必须打进' + m[1] + '，但打进了' + m[2];
    if (text === 'Potted a red while on a colour') return '打彩球阶段打进了红球';
    if ((m = /^Must hit (.+) first$/.exec(text))) return '必须先碰' + m[1];
    if (text === 'Must hit your own group first') return '必须先碰自己组别的球';
    if (text === 'Must hit the 8-ball first') return '必须先碰 8 号球';
    if (text === 'Open table · must hit a colour first') return '开放球台 · 必须先碰彩球';
    if (text === '8-ball potted too early') return '8 号球打进过早';
    if (text === 'Repeated short safeties / cue ball left in the pack — open the table')
      return '连续短防守 / 白球留在球堆里 —— 把台面打开';
    return text;
  }

  function ballName(label) {
    if (lang === 'zh') {
      if (label === 'red') return '红球';
      if (label === 'yellow') return '黄球';
      if (label === 'green') return '绿球';
      if (label === 'brown') return '棕球';
      if (label === 'blue') return '蓝球';
      if (label === 'pink') return '粉球';
      if (label === 'black') return '黑球';
      if (label === 'white') return '白球';
    }
    return SNK.COL_CN[label] || label;
  }

  function labelText(label) {
    if (!label) return '—';
    if (label === 'any') return t('label.anyColor');
    if (label === 'any ball') return t('label.anyBall');
    if (label === 'open table') return t('label.open');
    if (label === 'solids') return t('label.solids');
    if (label === 'stripes') return t('label.stripes');
    if (label === 'eight') return t('label.eight');
    if (lang === 'zh') {
      const key = 'label.' + label;
      const s = t(key);
      if (s !== key) return s;
    }
    return (SNK.COL_CN[label] || label) + (lang === 'en' ? ' ball' : '');
  }

  function setLang(next) {
    if (next !== 'en' && next !== 'zh') return;
    lang = next;
    try { localStorage.setItem(KEY, lang); } catch (e) { /* ignore */ }
  }

  SNK.i18n = {
    get lang() { return lang; },
    setLang: setLang,
    t: t,
    tr: tr,
    ballName: ballName,
    labelText: labelText,
    humanName: function () { return t('ui.human'); },
  };
})(window.SNK = window.SNK || {});
