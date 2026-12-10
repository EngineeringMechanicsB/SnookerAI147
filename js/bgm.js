// ================================================================
//  bgm.js — 台球厅背景音乐 + 击球音效（纯代码合成）
//
//  为什么不再用 mp3：
//    整个项目要能双击 index.html 离线玩，体积越小越好。音频全部改成
//    Web Audio 实时合成，不再依赖任何音频文件：
//      · BGM：程序化爵士三重奏（钢琴 comping / walking bass / 刷鼓 + 秋千
//        八分音符），8 小节循环，和弦进行随机轮换声部；
//      · 音效：皮头、球球碰撞、撞库、落袋，用噪声 + 带通 + 短包络合成；
//      · 环境：街道低频噪声、室内人声底噪，以及随机出现的远处喇叭、
//        警笛和低声交谈——全部是振荡器 / 滤波噪声。
//
//  参考思路（不是直接引库，项目保持零依赖）：
//    · felixroos/jazzband：Web Audio 实时 comping 的和弦/贝斯分工；
//    · mysimulator.uk "Procedural Music with Web Audio API"：
//      lookahead 时钟 + ADSR + 和弦进行；
//    · collision-synth：短促冲击声 = 噪声瞬态 + 快速指数衰减。
//
//  浏览器自动播放策略：AudioContext 必须在一次真实用户手势里 resume()。
//  对外接口与上一版完全一致，main.js 不用改。
// ================================================================
(function (SNK) {
  'use strict';

  if (!SNK) return;

  // ----------------------------------------------------------------
  //  状态与持久化
  // ----------------------------------------------------------------
  const S = {
    on: false, music: true, vol: 0.7,
    musicVol: 1.0, ambVol: 0.65, ambOn: true,
    playMode: 'loop',                 // loop | seq | shuffle
    amb: { city: true, chatter: true, cars: true, horns: true, sirens: true },
  };
  const listeners = [];

  let ctx = null;
  let master = null, musicBus = null, ambBus = null, sfxBus = null;
  let sfxVerb = null, sfxVerbSend = null, sfxLp = null;
  let ready = false;
  let unlocked = false;
  let ducked = false;

  try {
    const raw = window.localStorage.getItem('snk.audio.v2');
    const old = raw ? null : window.localStorage.getItem('snk.audio');
    const o = JSON.parse(raw || old || 'null');
    if (o) {
      if (typeof o.on === 'boolean') S.on = o.on;
      if (typeof o.music === 'boolean') S.music = o.music;
      if (typeof o.vol === 'number') S.vol = Math.min(1, Math.max(0, o.vol));
      if (typeof o.musicVol === 'number') S.musicVol = Math.min(1, Math.max(0, o.musicVol));
      if (typeof o.ambVol === 'number') S.ambVol = Math.min(1, Math.max(0, o.ambVol));
      if (typeof o.ambOn === 'boolean') S.ambOn = o.ambOn;
      if (o.playMode === 'seq' || o.playMode === 'shuffle' || o.playMode === 'loop') S.playMode = o.playMode;
      if (o.amb && typeof o.amb === 'object') {
        for (const k of ['city', 'chatter', 'cars', 'horns', 'sirens']) {
          if (typeof o.amb[k] === 'boolean') S.amb[k] = o.amb[k];
        }
      }
    }
  } catch (e) { /* 读不到就用默认值 */ }

  function save() {
    try {
      window.localStorage.setItem('snk.audio.v2', JSON.stringify({
        on: S.on, music: S.music, vol: S.vol,
        musicVol: S.musicVol, ambVol: S.ambVol, ambOn: S.ambOn,
        playMode: S.playMode, amb: S.amb,
      }));
    }
    catch (e) { /* 存不了不影响本局 */ }
  }

  function notify() {
    for (let i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (e) { /* 回调出错不能拖垮音频 */ }
    }
  }

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  // ----------------------------------------------------------------
  //  AudioContext / 总线
  // ----------------------------------------------------------------
  const MUSIC_LEVEL = 0.55;
  const AMB_LEVEL = 0.62;
  const SFX_LEVEL = 0.95;

  function ensureCtx() {
    if (ctx) return ctx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = clamp01(S.vol);
      master.connect(ctx.destination);

      musicBus = ctx.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(master);

      ambBus = ctx.createGain();
      ambBus.gain.value = 0;
      ambBus.connect(master);

      sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_LEVEL;
      // 音效总线低通：保留咔哒的轮廓，削掉刺耳的"玻璃渣"。
      // 9kHz 给皮头瞬态留出真实的高频空气；球/库边本身能量仍在 3kHz 以下。
      sfxLp = ctx.createBiquadFilter();
      sfxLp.type = 'lowpass';
      sfxLp.frequency.value = 9000;
      sfxLp.Q.value = 0.5;
      sfxBus.connect(sfxLp);
      sfxLp.connect(master);

      // 极短的房间混响：球厅的硬墙会把 clack 拉出一点点尾巴。
      // 冲激响应是代码生成的衰减噪声，没有采样文件。
      if (ctx.createConvolver) {
        const len = Math.floor(ctx.sampleRate * 0.16);
        const buf = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = buf.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
          }
        }
        sfxVerb = ctx.createConvolver();
        sfxVerb.buffer = buf;
        sfxVerbSend = ctx.createGain();
        sfxVerbSend.gain.value = 0.085;
        sfxLp.connect(sfxVerbSend);
        sfxVerbSend.connect(sfxVerb);
        sfxVerb.connect(master);
      }

      ready = true;
    } catch (e) {
      ctx = null;
      ready = false;
    }
    return ctx;
  }

  function now() { return ctx ? ctx.currentTime : 0; }

  function rampTo(node, v, seconds) {
    if (!ctx || !node) return;
    const t = ctx.currentTime;
    try {
      node.gain.cancelScheduledValues(t);
      node.gain.setTargetAtTime(v, t, Math.max(0.01, seconds / 3));
    } catch (e) { node.gain.value = v; }
  }

  function refreshBusLevels() {
    if (!ctx) return;
    const duck = ducked ? 0.25 : 1;
    rampTo(musicBus, (S.on && S.music) ? MUSIC_LEVEL * S.musicVol * duck : 0, 0.35);
    rampTo(ambBus, (S.on && S.ambOn) ? AMB_LEVEL * S.ambVol * duck : 0, 0.6);
    master.gain.setTargetAtTime(clamp01(S.vol), ctx.currentTime, 0.05);
  }

  // 共享噪声源：白噪声用于瞬态/人声，棕噪声用于街道底噪
  let whiteBuf = null, brownBuf = null;
  function whiteNoise() {
    if (whiteBuf) return whiteBuf;
    const len = Math.floor(ctx.sampleRate * 2);
    whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return whiteBuf;
  }
  function brownNoise() {
    if (brownBuf) return brownBuf;
    const len = Math.floor(ctx.sampleRate * 4);
    brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    return brownBuf;
  }

  function noiseSource(buffer, loop) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = !!loop;
    return src;
  }

  function osc(type, freq, when, stop) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    o.start(when);
    o.stop(stop);
    return o;
  }

  // ----------------------------------------------------------------
  //  音效合成
  // ----------------------------------------------------------------
  // 带指数阻尼的单个模态。冲击声不是一段噪声，而是一组很快衰减的正弦。
  function mode(freq, when, decay, gain) {
    const o = osc('sine', freq, when, when + decay + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    o.connect(g); g.connect(sfxBus);
    return o;
  }

  function sfxCue(power) {
    const t = now() + 0.001;
    const p = clamp01(power);
    const hit = Math.pow(p, 0.65);

    // 真实皮头触球是 1~2ms 的宽带冲击，能量约 500Hz~10kHz。
    // 分四层：
    //   1. 宽带接触噪声：高通的"嘶" + 9kHz 低通
    //   2. 3~4.5kHz 共振尖响：清脆的"啪"
    //   3. 800~1200Hz 木头/皮头的中频
    //   4. 150~700Hz 杆身低频重量
    // 力度越大：噪声更亮、尖响更强、低频更重。

    // 1) broadband contact crack
    const n1 = noiseSource(whiteNoise(), false);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(650 + p * 650, t);
    hp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(7800 + p * 1200, t);
    lp.Q.value = 0.5;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.linearRampToValueAtTime(0.075 + hit * 0.24, t + 0.0006);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.010 + p * 0.007);
    n1.connect(hp); hp.connect(lp); lp.connect(g1); g1.connect(sfxBus);
    n1.start(t); n1.stop(t + 0.04);

    // 2) resonant tip crack
    const n2 = noiseSource(whiteNoise(), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200 + p * 1200 + (Math.random() - 0.5) * 260, t);
    bp.Q.value = 2.2;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(0.04 + hit * 0.17, t + 0.0007);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.009 + p * 0.004);
    n2.connect(bp); bp.connect(g2); g2.connect(sfxBus);
    n2.start(t); n2.stop(t + 0.035);

    // 3) wood / tip midrange
    const n3 = noiseSource(whiteNoise(), false);
    const bp3 = ctx.createBiquadFilter();
    bp3.type = 'bandpass';
    bp3.frequency.setValueAtTime(820 + p * 300, t);
    bp3.Q.value = 1.1;
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.0001, t);
    g3.gain.linearRampToValueAtTime(0.035 + hit * 0.09, t + 0.001);
    g3.gain.exponentialRampToValueAtTime(0.0001, t + 0.028 + p * 0.012);
    n3.connect(bp3); bp3.connect(g3); g3.connect(sfxBus);
    n3.start(t); n3.stop(t + 0.06);

    // 4) ball/cue high modes
    const f0 = 2600 + p * 980 + (Math.random() - 0.5) * 160;
    mode(f0, t, 0.014, 0.035 + hit * 0.14);
    mode(f0 * 1.47, t, 0.009, 0.018 + hit * 0.075);
    mode(f0 * 2.11, t, 0.006, 0.008 + hit * 0.040);
    mode(6200 + p * 800, t, 0.004, 0.008 + hit * 0.022);

    // 5) low body weight
    mode(145 + p * 40, t, 0.080, 0.075 + hit * 0.14);
    mode(300 + p * 80, t, 0.050, 0.040 + hit * 0.080);
    mode(600 + p * 140, t, 0.028, 0.018 + hit * 0.040);
  }

  function sfxBall(vol, rate) {
    const t = now() + 0.001;
    const amp = Math.min(1, clamp01(vol));
    const k = Math.max(0.76, Math.min(1.34, rate || 1));
    // 参考一段 CC0 台球录音做频谱：干净碰撞的主能量在 2.4–2.8kHz，
    // 不是旧版假设的 760Hz；低频 200–500Hz 只是"体感"层。
    // 用非谐模态 + 一点带通噪声，避免每帧随机高频造成玻璃感。
    const f0 = (1450 + Math.random() * 350) * k;

    // 接触瞬态：带通噪声，短到几乎只是一个边缘
    const src = noiseSource(whiteNoise(), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(f0 * 1.35, t);
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05 + amp * 0.13, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.016 + amp * 0.008);
    src.connect(bp); bp.connect(g); g.connect(sfxBus);
    src.start(t); src.stop(t + 0.05);

    // 高频接触层：真实球碰撞的"嗒"有一小段 3–7kHz 的空气声；
    // 只给 5–7ms，让声音有边缘，但不变成玻璃渣。
    const hs = noiseSource(whiteNoise(), false);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600, t);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(0.025 + amp * 0.08, t + 0.0005);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.006 + amp * 0.003);
    hs.connect(hp); hp.connect(hg); hg.connect(sfxBus);
    hs.start(t); hs.stop(t + 0.02);

    // 酚醛树脂球的模态：基频 + 三个非谐分音，越高越弱、衰减越快。
    const modalGain = 0.10 + amp * 0.36;
    mode(f0, t, 0.060, modalGain);
    mode(f0 * 1.51, t, 0.045, modalGain * 0.42);
    mode(f0 * 2.23, t, 0.032, modalGain * 0.17);
    mode(f0 * 3.02, t, 0.021, modalGain * 0.045);
    mode(f0 * 4.05, t, 0.012, modalGain * 0.085);
    mode(f0 * 5.37, t, 0.008, modalGain * 0.040);

    // 低频"力道"：清脆的 2.4kHz 之外，必须有一层 100–350Hz 的闷响，
    // 否则只剩"叮"，没有球撞球的"叭"。
    const body = 0.08 + amp * 0.28;
    mode(92, t, 0.115, body * 0.95);
    mode(150, t, 0.090, body * 0.80);
    mode(260, t, 0.062, body * 0.45);
    mode(420, t, 0.040, body * 0.20);

    // 低通噪声冲击：给低频一点"空气被挤出来"的厚度
    const ls = noiseSource(whiteNoise(), false);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(450, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.045);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0.0001, t);
    lg.gain.linearRampToValueAtTime(0.045 + amp * 0.13, t + 0.003);
    lg.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    ls.connect(lp); lp.connect(lg); lg.connect(sfxBus);
    ls.start(t); ls.stop(t + 0.08);
  }

  function sfxCushion(vol, rate) {
    const t = now() + 0.001;
    const amp = clamp01(vol);
    // 橡胶库边：低频"咚"，没有高频边缘
    const src = noiseSource(whiteNoise(), false);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(360, t);
    lp.frequency.exponentialRampToValueAtTime(150, t + 0.10);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07 + amp * 0.26, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    src.connect(lp); lp.connect(g); g.connect(sfxBus);
    src.start(t); src.stop(t + 0.18);

    const o = osc('sine', 105 * (rate || 1), t, t + 0.22);
    o.frequency.exponentialRampToValueAtTime(64, t + 0.16);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.07 + amp * 0.14, t + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    o.connect(og); og.connect(sfxBus);

    // 橡胶的短共鸣，给"库边"一点材质感
    mode(190, t, 0.055, 0.02 + amp * 0.035);
  }

  function sfxPot(vol) {
    const t = now() + 0.001;
    const amp = clamp01(vol);
    // 袋子里的球不是再"咔"一次：先是轻碰袋口，再是软垫上的下坠。
    mode(620, t, 0.032, 0.10 + amp * 0.10);
    mode(940, t, 0.022, 0.04 + amp * 0.05);

    const o = osc('sine', 210, t, t + 0.30);
    o.frequency.exponentialRampToValueAtTime(78, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07 + amp * 0.12, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
    o.connect(g); g.connect(sfxBus);

    const src = noiseSource(whiteNoise(), false);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 260;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t + 0.03);
    ng.gain.linearRampToValueAtTime(0.06 + amp * 0.09, t + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    src.connect(lp); lp.connect(ng); ng.connect(sfxBus);
    src.start(t); src.stop(t + 0.32);
  }

  function playSfx(key, vol, rate) {
    if (!ensureCtx() || !S.on || ducked || !unlocked) return;
    if (ctx.state === 'suspended') return;
    try {
      if (key === 'cue') sfxCue(rate === undefined ? vol : vol);
      else if (key === 'ball') sfxBall(vol, rate);
      else if (key === 'cushion') sfxCushion(vol, rate);
      else if (key === 'pot') sfxPot(vol);
    } catch (e) { /* 合成失败不能影响游戏 */ }
  }

  // ----------------------------------------------------------------
  //  BGM：8 小节爵士循环
  //
  //  Cmaj7 | Am7 | Dm7 | G7 | Em7 | A7 | Dm7 | G7
  //  钢琴只弹 3 个音（省 CPU，也更像 comping）；贝斯走四分音符；
  //  鼓组用滤波噪声做 ride / brush，奇数八分音符稍微延后 = swing。
  // ----------------------------------------------------------------
  const MIDI = [48, 45, 50, 43, 40, 45, 50, 43];
  const CHORDS = [
    [52, 55, 59, 62],  // Cmaj7
    [48, 52, 55, 59],  // Am7
    [53, 57, 60, 62],  // Dm7
    [47, 50, 53, 57],  // G7
    [52, 55, 59, 62],  // Em7 (voiced high)
    [49, 52, 55, 59],  // A7
    [53, 57, 60, 62],  // Dm7
    [47, 50, 53, 57],  // G7
  ];
  const BPM = 92;
  const BEAT = 60 / BPM;
  const EIGHTH = BEAT / 2;
  const STEPS = 64;                    // 8 小节 × 8 个八分音符

  let musicStep = 0;
  let nextStepTime = 0;
  let musicTimer = null;

  // ----------------------------------------------------------------
  //  写谱曲目：点钢琴切换 BGM
  //
  //  一个曲目 = { id, name:{en,zh}, bpm, beats, style, brushes, bars }
  //  一小节 = { bass:'A2', chord:['A3','C4','E4'], style, arp, mel:[['E5',0,2], ...] }
  //    · bass     低音，每小节第一拍
  //    · chord    和弦音（pad/arp/waltz 都从这取）
  //    · mel      旋律：[音名, 起始拍(0 起), 时值拍, 音量(可选)]
  //    · style    'arp' | 'block' | 'waltz'（小节可覆盖曲目默认）
  //  新增 BGM：复制一个对象、改 id/name/bars 即可，调度器全自动。
  // ----------------------------------------------------------------
  const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function noteMidi(name) {
    const m = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(String(name).trim());
    if (!m) return NaN;
    const acc = m[2] === '#' ? 1 : (m[2] === 'b' ? -1 : 0);
    return 12 * (parseInt(m[3], 10) + 1) + NOTE_BASE[m[1].toUpperCase()] + acc;
  }

  // 曲目数据在 js/music/*.js 里，每个文件一首，加载顺序见 index.html。
  const SHEET_TRACKS = (SNK.MUSIC_TRACKS || []).slice();

  const TRACK_IDS = ['jazz'].concat(SHEET_TRACKS.map(t => t.id));
  function trackDef(id) {
    if (!id || id === 'jazz') return null;
    for (let i = 0; i < SHEET_TRACKS.length; i++) {
      if (SHEET_TRACKS[i].id === id) return SHEET_TRACKS[i];
    }
    return null;
  }
  let trackId = 'jazz';
  try {
    const v = window.localStorage.getItem('snk.bgm.track');
    if (v && TRACK_IDS.indexOf(v) >= 0) trackId = v;
  } catch (e) { /* ignore */ }
  let sheetBar = 0;
  let sheetNextTime = 0;
  let evIdx = 0;
  let evAnchor = 0;
  let pendingAdvance = false;
  let jazzCycles = 0;

  function advanceTrack() {
    const idx = TRACK_IDS.indexOf(trackId);
    let next = TRACK_IDS[(idx + 1) % TRACK_IDS.length];
    if (S.playMode === 'shuffle' && TRACK_IDS.length > 1) {
      const pool = TRACK_IDS.filter(function (id) { return id !== trackId; });
      next = pool[(Math.random() * pool.length) | 0];
    }
    pendingAdvance = false;
    jazzCycles = 0;
    setTrack(next);
  }

  function trackList() {
    const out = [{ id: 'jazz', name: { en: 'Late Session', zh: '深夜爵士' } }];
    for (let i = 0; i < SHEET_TRACKS.length; i++) out.push(SHEET_TRACKS[i]);
    return out;
  }
  function trackInfo() {
    const list = trackList();
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === trackId) return list[i];
    }
    return list[0];
  }
  function setTrack(id) {
    trackId = TRACK_IDS.indexOf(id) >= 0 ? id : 'jazz';
    sheetBar = 0; sheetNextTime = 0;
    evIdx = 0; evAnchor = 0;
    musicStep = 0; nextStepTime = 0;
    pendingAdvance = false; jazzCycles = 0;
    try { window.localStorage.setItem('snk.bgm.track', trackId); } catch (e) { /* ignore */ }
    if (ctx) startMusic();
    notify();
    return trackInfo();
  }
  function nextTrack() {
    const idx = TRACK_IDS.indexOf(trackId);
    return setTrack(TRACK_IDS[(idx + 1) % TRACK_IDS.length]);
  }

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // 钢琴：加法合成。每个音 5 个谐波，高次谐波略偏高（非谐性），
  // 各自独立衰减；力度决定亮度和音量。比原来的"双三角波"更像琴，
  // 又不需要采样文件。
  const PIANO_HARM = [
    [1.000, 1.00, 1.00],
    [2.003, 0.46, 1.55],
    [3.008, 0.24, 2.10],
    [4.017, 0.14, 2.70],
    [5.031, 0.08, 3.40],
  ];
  function pianoNote(midi, when, dur, gain) {
    const f = mtof(midi);
    const body = Math.max(0.10, Math.min(3.2, dur));
    const vel = Math.max(0.15, Math.min(1, gain / 0.026));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900 + vel * 3200, when);
    lp.frequency.exponentialRampToValueAtTime(600 + vel * 700, when + body);
    lp.Q.value = 0.35;
    lp.connect(musicBus);
    for (let i = 0; i < PIANO_HARM.length; i++) {
      const h = PIANO_HARM[i];
      if (f * h[0] > 16000) continue;
      const o = osc('sine', f * h[0], when, when + body + 0.12);
      const g = ctx.createGain();
      const a = h[1] * gain;
      const decay = body / h[2];
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(a, when + 0.004 + i * 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.05, decay));
      o.connect(g); g.connect(lp);
    }
  }

  function bassNote(midi, when, dur, gain) {
    const f = mtof(midi);
    const o = osc('sine', f, when, when + dur + 0.05);
    const o2 = osc('triangle', f, when, when + dur + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicBus);
  }

  function ride(when, accent) {
    const src = noiseSource(whiteNoise(), false);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(accent ? 0.026 : 0.015, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
    src.connect(hp); hp.connect(g); g.connect(musicBus);
    src.start(when); src.stop(when + 0.08);
  }

  function brush(when) {
    const src = noiseSource(whiteNoise(), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(0.030, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.13);
    src.connect(bp); bp.connect(g); g.connect(musicBus);
    src.start(when); src.stop(when + 0.17);
  }

  function nextChordRoot(bar) {
    return MIDI[(bar + 1) % 8];
  }

  function scheduleStep(step, when) {
    const bar = Math.floor(step / 8);
    const sub = step % 8;
    const chord = CHORDS[bar];
    const root = MIDI[bar];

    // 贝斯：四分音符 walking
    if (sub % 2 === 0) {
      const q = sub / 2;
      let midi;
      if (q === 0) midi = root;
      else if (q === 1) midi = root + 7;
      else if (q === 2) midi = chord[1] - 12;
      else {
        const nr = nextChordRoot(bar);
        midi = Math.abs((root - 1) - nr) <= Math.abs((root + 1) - nr) ? root - 1 : root + 1;
      }
      bassNote(midi, when, BEAT * 0.72, 0.075);
    }

    // 钢琴 comping：第 1 拍和（有时）第 3 拍
    if (sub === 0 || (sub === 4 && Math.random() < 0.7)) {
      const voicing = chord.slice(1, 4);
      for (let i = 0; i < voicing.length; i++) {
        pianoNote(voicing[i], when + i * 0.006, BEAT * (sub === 0 ? 1.5 : 0.9), 0.028);
      }
    }

    // 稀疏旋律：偶尔在高音区补一个和弦音，像 vibraphone
    if ((sub === 5 || sub === 7) && Math.random() < 0.30) {
      const m = chord[(Math.random() * chord.length) | 0] + 12;
      pianoNote(m, when + 0.01, BEAT * 1.1, 0.020);
    }

    // 鼓：ride 每个八分；2、4 拍加 brush
    if (Math.random() < 0.92) ride(when, sub === 0 || sub === 2 || sub === 4 || sub === 6);
    if (sub === 2 || sub === 6) brush(when);
  }

  // 写谱曲目：按小节预排，提前 0.35s 排下一个小节。曲目/速度切换时
  // sheetNextTime 归零，下一次 tick 从新曲第 0 小节接上（旧音符自然衰减）。
  function scheduleSheetBar(track, bar, when) {
    const beat = 60 / track.bpm;
    if (bar.bass) {
      const m = noteMidi(bar.bass);
      if (isFinite(m)) bassNote(m, when, beat * (bar.bassDur || 2), 0.072);
    }
    const chord = (bar.chord || []).map(noteMidi).filter(isFinite);
    const style = bar.style || track.style || 'arp';
    if (style === 'stride' && bar.bass) {
      const m = noteMidi(bar.bass);
      if (isFinite(m)) bassNote(m, when + beat * 2, beat * 1.6, 0.060);
    }
    if (chord.length) {
      if (style === 'stride') {
        for (const bt of [1, 3]) {
          for (let i = 0; i < chord.length; i++) {
            pianoNote(chord[i] + 12, when + bt * beat + i * 0.004, beat * 0.72, 0.015);
          }
        }
      } else if (style === 'waltz') {
        for (let bt = 1; bt < (track.beats || 3); bt++) {
          for (let i = 0; i < chord.length; i++) {
            pianoNote(chord[i] + 12, when + bt * beat + i * 0.004, beat * 0.62, 0.017);
          }
        }
      } else if (style === 'block') {
        for (let i = 0; i < chord.length; i++) {
          pianoNote(chord[i] + 12, when + i * 0.006, beat * ((track.beats || 4) - 0.3), 0.022);
        }
      } else {
        const seq = bar.arp || [0, 1, 2, 1, 3, 2, 1, 2];
        const step = beat / 2;
        for (let s = 0; s < seq.length; s++) {
          const m = chord[seq[s] % chord.length];
          pianoNote(m + 12 + (s >= 4 ? 12 : 0), when + s * step, step * 0.95, 0.016);
        }
      }
    }
    const mel = bar.mel || [];
    for (let i = 0; i < mel.length; i++) {
      const e = mel[i], m = noteMidi(e[0]);
      if (!isFinite(m)) continue;
      pianoNote(m, when + (e[1] || 0) * beat, Math.max(0.12, (e[2] || 1) * beat), e[3] || 0.030);
    }
    if (track.brushes) {
      brush(when + beat);
      if ((track.beats || 4) >= 4) brush(when + beat * 3);
    }
  }

  // 完整曲目：MIDI 转成的绝对时间轴事件 [midi, 起始ms, 时长ms, 力度]。
  // 以"整曲"为单位循环，播放到末尾后停两秒再从头来。
  function eventsTick(track) {
    const E = track.events, N = E.length;
    if (!N) return;
    if (!evAnchor) { evAnchor = ctx.currentTime + 0.15; evIdx = 0; }
    if (track._lastMs == null) {
      let last = 0;
      for (let i = 1; i < N; i += 4) last = Math.max(last, E[i] + E[i + 2]);
      track._lastMs = last;
    }
    const horizon = ctx.currentTime + 0.55;
    let guard = 0;
    while (guard++ < 1400) {
      if (evIdx * 4 >= N) {
        // 完整曲目播完一轮：单曲循环 / 顺序 / 随机由这里决定。
        if (S.playMode !== 'loop') { pendingAdvance = true; break; }
        evAnchor += track._lastMs / 1000 + 2.0;
        evIdx = 0;
        if (evAnchor > horizon) break;
        continue;
      }
      const o = evIdx * 4;
      const when = evAnchor + E[o + 1] / 1000;
      if (when > horizon) break;
      if (when >= ctx.currentTime - 0.30) {
        const dur = Math.max(0.08, Math.min(4.5, E[o + 2] / 1000));
        const gain = 0.006 + (E[o + 3] / 127) * 0.020;
        pianoNote(E[o], Math.max(ctx.currentTime + 0.015, when), dur, gain);
      }
      evIdx++;
    }
  }

  function sheetTick() {
    const track = trackDef(trackId);
    if (!track) return;
    if (track.unit === 'ms') { eventsTick(track); return; }
    const beat = 60 / track.bpm;
    const barDur = beat * (track.beats || 4);
    if (!sheetNextTime || sheetNextTime < ctx.currentTime - 0.5) {
      sheetNextTime = ctx.currentTime + 0.12;
      sheetBar = 0;
    }
    let guard = 0;
    while (sheetNextTime < ctx.currentTime + 0.35 && guard++ < 4) {
      scheduleSheetBar(track, track.bars[sheetBar % track.bars.length], sheetNextTime);
      sheetNextTime += barDur;
      sheetBar = (sheetBar + 1) % track.bars.length;
      if (sheetBar === 0 && S.playMode !== 'loop') pendingAdvance = true;
    }
  }

  function musicTick() {
    if (!ctx || !S.on || !S.music || ducked || ctx.state === 'suspended') return;
    if (trackId !== 'jazz') { sheetTick(); return; }
    const ahead = ctx.currentTime + 0.28;
    if (!nextStepTime || nextStepTime < ctx.currentTime - 0.4) {
      nextStepTime = ctx.currentTime + 0.08;
    }
    let guard = 0;
    while (nextStepTime < ahead && guard++ < 32) {
      const step = musicStep % STEPS;
      const sub = step % 8;
      // swing：奇数八分音符延后约 1/6 拍
      const when = nextStepTime + (sub % 2 ? BEAT * 0.10 : 0);
      scheduleStep(step, when);
      nextStepTime += EIGHTH;
      musicStep = (musicStep + 1) % STEPS;
      if (musicStep === 0 && ++jazzCycles >= 4 && S.playMode !== 'loop') pendingAdvance = true;
    }
  }

  function startMusic() {
    if (!ctx || !S.on || !S.music || ducked) return;
    if (musicTimer) return;
    nextStepTime = ctx.currentTime + 0.10;
    musicTicker();
  }

  function musicTicker() {
    if (!S.on || !S.music || ducked) { musicTimer = null; return; }
    musicTick();
    if (pendingAdvance) advanceTrack();
    musicTimer = setTimeout(musicTicker, 55);
  }

  function stopMusic() {
    if (musicTimer) { clearTimeout(musicTimer); musicTimer = null; }
  }

  // ----------------------------------------------------------------
  //  环境声：城市低频 + 室内人声底噪 + 随机单次事件
  // ----------------------------------------------------------------
  let ambBuilt = false;
  let ambNodes = null;
  let ambTimer = null;
  let ambDriftTimer = null;

  function buildAmbience() {
    if (ambBuilt || !ctx) return;
    ambBuilt = true;
    const city = noiseSource(brownNoise(), true);
    const cityLp = ctx.createBiquadFilter();
    cityLp.type = 'lowpass';
    cityLp.frequency.value = 300;
    const cityGain = ctx.createGain();
    cityGain.gain.value = S.amb.city ? 0.10 : 0;
    const cityPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    city.connect(cityLp); cityLp.connect(cityGain);
    if (cityPan) { cityPan.pan.value = -0.15; cityGain.connect(cityPan); cityPan.connect(ambBus); }
    else cityGain.connect(ambBus);

    const room = noiseSource(whiteNoise(), true);
    const roomBp = ctx.createBiquadFilter();
    roomBp.type = 'bandpass';
    roomBp.frequency.value = 480;
    roomBp.Q.value = 0.55;
    const roomGain = ctx.createGain();
    roomGain.gain.value = S.amb.chatter ? 0.018 : 0;
    const roomPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    room.connect(roomBp); roomBp.connect(roomGain);
    if (roomPan) { roomPan.pan.value = 0.12; roomGain.connect(roomPan); roomPan.connect(ambBus); }
    else roomGain.connect(ambBus);

    try { city.start(); room.start(); } catch (e) { /* ignore */ }
    ambNodes = {
      city: city, cityGain: cityGain, cityPan: cityPan,
      room: room, roomGain: roomGain, roomPan: roomPan,
    };
  }

  function driftAmbience() {
    if (!ctx || !ambNodes) return;
    const t = ctx.currentTime;
    if (ambNodes.cityPan) ambNodes.cityPan.pan.linearRampToValueAtTime(-0.35 + Math.random() * 0.7, t + 9);
    if (ambNodes.roomPan) ambNodes.roomPan.pan.linearRampToValueAtTime(-0.25 + Math.random() * 0.5, t + 7);
    // 室内人声像涨潮退潮一样缓慢起伏
    if (ambNodes.roomGain) {
      const base = S.amb.chatter ? (0.012 + Math.random() * 0.020) : 0;
      ambNodes.roomGain.gain.setTargetAtTime(base, t, 3.5);
    }
  }

  function startAmbience() {
    if (!ensureCtx() || !S.on || !S.ambOn) return;
    buildAmbience();
    if (ambDriftTimer) clearInterval(ambDriftTimer);
    ambDriftTimer = setInterval(driftAmbience, 8500);
    driftAmbience();
    if (!ambTimer) scheduleAmbient();
  }

  function stopAmbience() {
    if (ambTimer) { clearTimeout(ambTimer); ambTimer = null; }
    if (ambDriftTimer) { clearInterval(ambDriftTimer); ambDriftTimer = null; }
  }

  function scheduleAmbient() {
    if (ambTimer) clearTimeout(ambTimer);
    ambTimer = setTimeout(function () {
      ambTimer = null;
      if (S.on && S.ambOn && !ducked && unlocked) playAmbientOneShot();
      scheduleAmbient();
    }, 22000 + Math.random() * 42000);
  }

  // 单次环境事件：喇叭 / 警笛 / 低声交谈
  function ambientPan() {
    if (!ctx.createStereoPanner) return null;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.6 - 0.8;
    p.connect(ambBus);
    return p;
  }

  // 真实轿车喇叭：两只喇叭约 400Hz + 500Hz（大三度），叠加少量奇次谐波，
  // 20ms 起音、尾部轻微下滑；远处再被空气吸收成闷响。
  function hornVoice(t, base, dur, gain, dest, far) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(far ? 900 : 2400, t);
    if (!far) lp.frequency.exponentialRampToValueAtTime(1500, t + dur);
    lp.Q.value = 0.6;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.022);
    g.gain.setValueAtTime(gain, t + Math.max(0.05, dur * 0.72));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    hp.connect(g); g.connect(lp); lp.connect(dest);
    // 二音喇叭：基频 + 大三度，各带 1/2/3 次谐波
    const tones = [base, base * 1.26];
    for (let i = 0; i < tones.length; i++) {
      const f = tones[i];
      for (let k = 1; k <= 3; k++) {
        if (f * k > 5000) continue;
        const o = osc('sine', f * k, t, t + dur + 0.08);
        // 车喇叭经过时有很轻的音高下滑（多普勒/司机松手）
        o.frequency.linearRampToValueAtTime(f * k * 0.985, t + dur);
        const og = ctx.createGain();
        og.gain.value = (k === 1 ? 0.55 : (k === 2 ? 0.22 : 0.10)) * (i === 0 ? 1 : 0.82);
        o.connect(og); og.connect(hp);
      }
    }
  }

  function synthHorn(t, dest) {
    const dur = 0.9 + Math.random() * 0.9;
    const base = 390 + Math.random() * 70;
    hornVoice(t, base, dur, 0.055, dest, false);
  }

  // 单声短促喇叭：双音 + 低通，像真实轿车
  function carBeep(t, base, dur, pan, vol) {
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (p) { p.pan.setValueAtTime(pan, t); p.connect(ambBus); }
    const out = p || ambBus;
    hornVoice(t, base, dur, vol, out, vol < 0.018);
    if (p) {
      // 播完把一次性 panner 从总线摘掉，长时间挂机不会积累节点
      const kill = setTimeout(function () {
        try { p.disconnect(); } catch (e) { /* ignore */ }
      }, (dur + 0.4) * 1000);
      if (kill && kill.unref) kill.unref();
    }
  }

  // 城市堵车：几辆远处车错开按喇叭，噼噼叭叭
  function synthTraffic(t) {
    const n = 2 + ((Math.random() * 5) | 0);
    for (let i = 0; i < n; i++) {
      const tt = t + Math.random() * 2.8;
      const base = 280 + Math.random() * 420;
      carBeep(tt, base, 0.10 + Math.random() * 0.22,
        Math.random() * 1.6 - 0.8, 0.010 + Math.random() * 0.018);
    }
  }

  // 近距离双音短喇叭
  function synthHornShort(t, dest) {
    carBeep(t, 360 + Math.random() * 90, 0.16, (Math.random() * 1.2 - 0.6), 0.030);
    carBeep(t + 0.22, 420 + Math.random() * 100, 0.20, (Math.random() * 1.2 - 0.6), 0.026);
  }

  // 卡车低音气喇叭
  function synthAirHorn(t, dest) {
    const dur = 1.1 + Math.random() * 0.7;
    hornVoice(t, 245, dur, 0.050, dest, false);
  }

  // 欧陆双音警笛：高低两个音来回切，比连续滑音更像真实警车。
  function synthSirenHiLo(t, dest) {
    const dur = 3.0 + Math.random() * 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.020, t + 0.18);
    g.gain.setValueAtTime(0.020, t + dur - 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    lp.Q.value = 0.7;
    const o = osc('sine', 660, t, t + dur + 0.05);
    const step = 0.32;
    for (let i = 0; t + i * step < t + dur - 0.1; i++) {
      const tt = t + i * step;
      o.frequency.setValueAtTime(i % 2 ? 660 : 880, tt);
      o.frequency.setValueAtTime(i % 2 ? 660 : 880, tt + step * 0.72);
    }
    const o2 = osc('triangle', 1320, t, t + dur + 0.05);
    const g2 = ctx.createGain();
    g2.gain.value = 0.12;
    o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(dest);
  }

  function synthSiren(t, dest) {
    // 保留两种：双音（更真实）和慢滑音。随机出现，避免每次一模一样。
    if (Math.random() < 0.6) { synthSirenHiLo(t, dest); return; }
    const dur = 3.2 + Math.random() * 1.5;
    const o = osc('sine', 620, t, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.022, t + 0.25);
    g.gain.setValueAtTime(0.022, t + dur - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    const cycles = 2;
    for (let i = 0; i < cycles; i++) {
      const t0 = t + i * dur / cycles;
      o.frequency.setValueAtTime(600, t0);
      o.frequency.linearRampToValueAtTime(1250, t0 + dur / cycles * 0.45);
      o.frequency.linearRampToValueAtTime(600, t0 + dur / cycles * 0.9);
    }
    o.connect(lp); lp.connect(g); g.connect(dest);
  }

  function synthMurmur(t, dest) {
    const dur = 2.0 + Math.random() * 2.2;
    const pan = Math.random() * 1.2 - 0.6;
    if (dest && dest.pan) dest.pan.setValueAtTime(pan, t);

    // 3 个共振峰叠在一起，像隔着一堵墙的人声
    const src = noiseSource(whiteNoise(), false);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.connect(dest);
    const formants = [520, 1180, 2400];
    for (let i = 0; i < formants.length; i++) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = formants[i] * (0.9 + Math.random() * 0.2);
      bp.Q.value = 4 + i * 2;
      const fg = ctx.createGain();
      fg.gain.value = [0.30, 0.18, 0.09][i];
      src.connect(bp); bp.connect(fg); fg.connect(g);
    }

    // 音节包络：每秒 3~5 个短促起伏
    const syllables = Math.max(4, Math.floor(dur * (3 + Math.random() * 2)));
    for (let i = 0; i < syllables; i++) {
      const tt = t + (i / syllables) * dur;
      const peak = i === 0 ? 0.06 : 0.02 + Math.random() * 0.035;
      g.gain.setValueAtTime(0.008, tt);
      g.gain.linearRampToValueAtTime(peak, tt + 0.035);
      g.gain.exponentialRampToValueAtTime(0.006, tt + Math.min(0.18, dur / syllables * 0.8));
    }
    g.gain.setValueAtTime(0.0001, t + dur);
    src.start(t); src.stop(t + dur + 0.05);
  }

  // 鸟叫：几声高频短啁啾，频率快速上滑/下滑。
  function synthBird(t, dest) {
    const n = 2 + ((Math.random() * 4) | 0);
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.12 + Math.random() * 0.18) + Math.random() * 0.08;
      const base = 1900 + Math.random() * 1800;
      const dur = 0.055 + Math.random() * 0.08;
      const o = osc('sine', base, tt, tt + dur + 0.02);
      o.frequency.linearRampToValueAtTime(base * (1.12 + Math.random() * 0.35), tt + dur * 0.65);
      o.frequency.linearRampToValueAtTime(base * (0.78 + Math.random() * 0.18), tt + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.020 + Math.random() * 0.014, tt + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + dur);
      o.connect(g); g.connect(dest);
    }
  }

  // 虫鸣：高频带通噪声的短脉冲，夜里偶尔响一阵。
  function synthInsects(t, dest) {
    const dur = 1.4 + Math.random() * 1.4;
    const src = noiseSource(whiteNoise(), false);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 4600 + Math.random() * 1400;
    bp.Q.value = 7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 16; i++) {
      const tt = t + (i / 16) * dur + Math.random() * 0.02;
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.006 + Math.random() * 0.004, tt + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.028);
    }
    src.connect(bp); bp.connect(g); g.connect(dest);
    src.start(t); src.stop(t + dur + 0.05);
  }

  function playAmbientOneShot() {
    if (!ensureCtx() || !S.on || ducked || !unlocked) return;
    if (!ambBuilt) buildAmbience();
    const t = ctx.currentTime + 0.05;
    const dest = ambientPan() || ambBus;
    const r = Math.random();
    const eff = (SNK.render3d && SNK.render3d.effectiveAmbience)
      ? SNK.render3d.effectiveAmbience() : 'match';
    try {
      const we = function (kind) {
        if (SNK.render3d && SNK.render3d.windowEvent) SNK.render3d.windowEvent(kind, 0);
      };
      // 逐项开关：关掉的那一类直接不排，随机下一次再抽别的。
      const onKind = function (kind) {
        if (kind === 'person') return S.amb.chatter;
        if (kind === 'car') return S.amb.cars;
        if (kind === 'horn') return S.amb.horns;
        if (kind === 'siren') return S.amb.sirens;
        return S.amb.city;                       // bird / insect
      };
      const fire = function (kind, fn) {
        if (!onKind(kind)) return;
        we(kind === 'horn' ? 'car' : kind);
        fn();
      };
      if (eff === 'day') {
        if (r < 0.34) fire('bird', function () { synthBird(t, dest); });
        else if (r < 0.62) fire('person', function () { synthMurmur(t, dest); });
        else if (r < 0.82) fire('car', function () { synthTraffic(t); });
        else fire('horn', function () { synthHornShort(t, dest); });
      } else if (eff === 'night') {
        if (r < 0.34) fire('bird', function () { synthInsects(t, dest); });
        else if (r < 0.52) fire('bird', function () { synthBird(t, dest); });
        else if (r < 0.68) fire('person', function () { synthMurmur(t, dest); });
        else if (r < 0.84) fire('car', function () { synthTraffic(t); });
        else fire('siren', function () { synthSiren(t, dest); });
      } else if (r < 0.12) fire('horn', function () { synthHorn(t, dest); });
      else if (r < 0.38) fire('car', function () { synthTraffic(t); });
      else if (r < 0.48) fire('horn', function () { synthHornShort(t, dest); });
      else if (r < 0.56) fire('horn', function () { synthAirHorn(t, dest); });
      else if (r < 0.68) fire('siren', function () { synthSiren(t, dest); });
      else fire('person', function () { synthMurmur(t, dest); });
      if (dest && dest !== ambBus) {
        setTimeout(function () {
          try { dest.disconnect(); } catch (e) { /* ignore */ }
        }, 9000);
      }
    } catch (e) { /* ignore */ }
  }

  // ----------------------------------------------------------------
  //  撞球"感知合批"：保留上一版参数
  // ----------------------------------------------------------------
  const HIT_WINDOW_MS = 55;
  const HIT_MAX_WINDOW = 175;
  const HIT_COOLDOWN = 95;
  let pendingHits = [];
  let hitTimer = null;
  let hitBatchStart = 0;
  let lastHitFlush = 0;
  let pendingCushion = 0;
  let cushionTimer = null;

  function clearImpactQueue() {
    pendingHits = [];
    if (hitTimer) { clearTimeout(hitTimer); hitTimer = null; }
    hitBatchStart = 0;
    lastHitFlush = 0;
    pendingCushion = 0;
    if (cushionTimer) { clearTimeout(cushionTimer); cushionTimer = null; }
  }

  function queueHits(hits) {
    if (!hits || !hits.length) return;
    for (let i = 0; i < hits.length; i++) {
      if (hits[i].v > 0.35) pendingHits.push(hits[i].v);
    }
    if (!pendingHits.length) return;

    const nw = performance.now();
    if (!hitTimer) hitBatchStart = nw;
    else clearTimeout(hitTimer);

    const since = nw - hitBatchStart;
    const quiet = Math.max(0, HIT_WINDOW_MS - 0);
    const room = Math.max(0, HIT_MAX_WINDOW - since);
    const gap = Math.max(0, HIT_COOLDOWN - (nw - lastHitFlush));
    hitTimer = setTimeout(flushHits, Math.max(18, Math.min(quiet, room), gap));
  }

  function flushHits() {
    hitTimer = null;
    lastHitFlush = performance.now();
    const batch = pendingHits;
    pendingHits = [];
    if (!batch.length || !S.on || ducked || !unlocked) return;

    let maxV = 0, energy = 0;
    for (let i = 0; i < batch.length; i++) {
      const v = batch[i];
      if (v > maxV) maxV = v;
      energy += v * v;
    }
    const n = batch.length;
    const eq = Math.sqrt(energy);
    const amp = Math.min(0.92, 0.10 + eq / 30 + Math.log2(n + 1) * 0.04);
    const rate = Math.min(1.30, 0.74 + maxV / 60);
    playSfx('ball', amp, rate);

    if (n >= 5) {
      setTimeout(function () {
        if (S.on && !ducked && unlocked) playSfx('ball', Math.min(0.42, amp * 0.42), 0.62);
      }, 18);
    }
  }

  function queueCushion(v) {
    if (!(v > 1.2)) return;
    if (v > pendingCushion) pendingCushion = v;
    if (cushionTimer) return;
    const gap = Math.max(0, 90 - (performance.now() - lastHitFlush));
    cushionTimer = setTimeout(function () {
      cushionTimer = null;
      const vv = pendingCushion;
      pendingCushion = 0;
      if (!S.on || ducked || !unlocked) return;
      playSfx('cushion', Math.min(0.42, 0.08 + vv / 45), 0.60);
    }, 70 + gap);
  }

  // 胜利庆祝：人群噪声 + 三声铜管。全部程序化，不加载音频文件。
  function celebrate(kind) {
    if (!ctx || !S.on || ducked || !unlocked || ctx.state !== 'running') return;
    const max = kind === 'maximum';
    const t = ctx.currentTime + 0.02;
    const dur = max ? 4.2 : 3.0;
    const level = max ? 0.15 : 0.10;

    // 人群：两层带通噪声，慢慢起、慢慢落。
    for (let k = 0; k < 2; k++) {
      const src = noiseSource(whiteNoise(), true);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = k ? 1450 : 850;
      bp.Q.value = k ? 0.75 : 0.55;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(level * (k ? 0.55 : 0.85), t + 0.18);
      g.gain.setValueAtTime(level * (k ? 0.55 : 0.85), t + dur * 0.62);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(sfxBus);
      src.start(t); src.stop(t + dur + 0.05);
    }

    // 铜管：三声上行短音，147 再加一组低八度。
    const notes = max ? [261.6, 329.6, 392.0, 523.3] : [261.6, 329.6, 392.0];
    for (let i = 0; i < notes.length; i++) {
      const tt = t + i * (max ? 0.24 : 0.28);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(max ? 0.075 : 0.052, tt + 0.025);
      g.gain.setValueAtTime(max ? 0.060 : 0.042, tt + 0.16);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.34);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      g.connect(lp); lp.connect(sfxBus);
      for (const mul of [1, 1.5, 2]) {
        const o = osc('sawtooth', notes[i] * mul, tt, tt + 0.4);
        const og = ctx.createGain();
        og.gain.value = mul === 1 ? 0.70 : 0.24;
        o.connect(og); og.connect(g);
      }
    }
  }

  // ----------------------------------------------------------------
  //  生命周期
  // ----------------------------------------------------------------
  function init() {
    return ensureCtx() !== null;
  }

  function resume() {
    if (!ensureCtx()) return;
    const finish = function () {
      unlocked = true;
      if (S.on) { startMusic(); startAmbience(); }
      refreshBusLevels();
      notify();
    };
    if (ctx.state === 'running') {
      finish();
      return;
    }
    try {
      const p = ctx.resume();
      if (p && p.then) p.then(finish).catch(function () { unlocked = false; });
      else finish();
    } catch (e) {
      unlocked = false;
    }
  }

  function stopAll() {
    stopMusic();
    stopAmbience();
    clearImpactQueue();
    refreshBusLevels();
  }

  // ----------------------------------------------------------------
  //  对外接口（与旧版同名）
  // ----------------------------------------------------------------
  SNK.bgm = {
    init: init,
    resume: resume,
    enabled: function () { return S.on; },
    musicEnabled: function () { return S.music; },
    setMusicEnabled: function (on) {
      S.music = !!on;
      save();
      if (S.music) {
        ensureCtx();
        if (unlocked && S.on && !ducked) startMusic();
      } else {
        stopMusic();
      }
      refreshBusLevels();
      notify();
    },
    unlocked: function () { return unlocked; },
    audible: function () {
      if (!ready || !S.on || ducked || !unlocked || !ctx) return false;
      return ctx.state === 'running';
    },
    ambientActive: function () { return !!(S.on && S.ambOn && ambBuilt && !ducked); },
    setEnabled: function (on) {
      S.on = !!on;
      save();
      if (S.on) { ensureCtx(); resume(); } else { stopAll(); }
      notify();
    },
    volume: function () { return S.vol; },
    setVolume: function (v) {
      S.vol = clamp01(Number(v) || 0);
      save();
      refreshBusLevels();
      notify();
    },
    musicVolume: function () { return S.musicVol; },
    setMusicVolume: function (v) {
      S.musicVol = clamp01(Number(v) || 0);
      save();
      refreshBusLevels();
      notify();
    },
    ambVolume: function () { return S.ambVol; },
    setAmbVolume: function (v) {
      S.ambVol = clamp01(Number(v) || 0);
      save();
      refreshBusLevels();
      notify();
    },
    ambEnabled: function () { return S.ambOn; },
    setAmbEnabled: function (on) {
      S.ambOn = !!on;
      save();
      if (S.ambOn && S.on && unlocked) startAmbience(); else stopAmbience();
      refreshBusLevels();
      notify();
    },
    ambientFlags: function () {
      return { city: S.amb.city, chatter: S.amb.chatter, cars: S.amb.cars,
        horns: S.amb.horns, sirens: S.amb.sirens };
    },
    setAmbientFlag: function (key, on) {
      if (!(key in S.amb)) return;
      S.amb[key] = !!on;
      // 连续底噪要立刻生效，不等下一次 drift
      if (ambNodes) {
        if (key === 'city') ambNodes.cityGain.gain.setTargetAtTime(on ? 0.10 : 0, ctx.currentTime, 0.4);
        if (key === 'chatter') ambNodes.roomGain.gain.setTargetAtTime(on ? 0.018 : 0, ctx.currentTime, 0.4);
      }
      save();
      notify();
    },
    playMode: function () { return S.playMode; },
    setPlayMode: function (m) {
      if (m !== 'loop' && m !== 'seq' && m !== 'shuffle') return;
      S.playMode = m;
      save();
      notify();
    },
    duck: function (on) {
      ducked = !!on;
      if (ducked) clearImpactQueue();
      refreshBusLevels();
      if (!ducked && S.on && unlocked) {
        startMusic();
        startAmbience();
      }
    },
    onchange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    // ---- BGM 曲目：点 3D 钢琴循环切换 ----
    tracks: trackList,
    track: function () { return trackId; },
    trackInfo: trackInfo,
    setTrack: setTrack,
    nextTrack: nextTrack,
    credits: function () {
      const t = trackInfo();
      return [{ title: t.name.en, artist: 'Generated in code' }];
    },

    celebrate: celebrate,

    cueHit: function (power) {
      init();
      const p = Math.min(1, Math.max(0, (Number(power) || 0) / (SNK.MAX_POWER || 36)));
      // 直接把 0..1 的力度交给合成器，保留轻杆/重杆的细微差别。
      playSfx('cue', p, 1);
    },

    // 调试入口：立即触发一次环境单次声，用来检查喇叭/警笛合成
    _ambientTest: function () { playAmbientOneShot(); },

    shot: function (ev) {
      init();
      if (!ev || !S.on || ducked) return;

      queueHits(ev.hits);

      const cs = ev.cushions;
      if (cs && cs.length) {
        let best = cs[0];
        for (let i = 1; i < cs.length; i++) if (cs[i].v > best.v) best = cs[i];
        queueCushion(best.v);
      }

      const potted = ev.potted;
      if (potted && potted.length) {
        for (let i = 0; i < potted.length; i++) playSfx('pot', 0.72, 1);
      }
    },
  };
})(window.SNK);
