// ================================================================
//  tools/bench.js — AI 批量跑分台
//
//  用法：
//    node tools/bench.js                              默认：所有画像 × 4 局
//    node tools/bench.js --profiles ronnie,master --games 6
//    node tools/bench.js --profiles master --ticks 3000 --workers 6
//    node tools/bench.js --profiles ronnie --games 4 --set noise=0.0002,powerErr=0.004
//
//  --ticks 不写（或 0）时用画像自带的 ticks（= 它自己的毫秒预算标定值），
//  这样跑出来的强弱跟浏览器里实际打的一致。
//
//  为什么不用原来的临时脚本：
//    1. **虚拟时钟**（--ticks）：AI 的搜索预算从"毫秒"改成"模拟杆数"。
//       同一个局面每次跑出的决策完全一样 → A/B 一次就是一次，不用重测；
//       同时结果与机器快慢无关，慢机器上测出来的强弱是可信的。
//    2. **多进程**（--workers）：8 核上开 6 个 worker 各跑一批对局，
//       总耗时约等于 1/6。原来一轮 3 分钟 → 30 秒。
//    3. 结果落盘到 tools/bench-result.md，方便前后对比。
//
//  输出指标（"像不像职业球员"看这几项）：
//    进攻成功率 / 防守占比 / 最高单杆 / 每上手平均得分 / 场均总分 / 犯规
// ================================================================
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const JS_DIR = path.join(__dirname, '..', 'js');
const ORDER = ['constants', 'physics', 'rules', 'sim', 'ai', 'selftest'];

function loadSNK() {
  const code = ORDER
    .map(n => '\n//=== ' + n + '.js ===\n' + fs.readFileSync(path.join(JS_DIR, n + '.js'), 'utf8'))
    .join('\n');
  const sandbox = {
    console: console,
    performance: { now: () => Number(process.hrtime.bigint()) / 1e6 },
    location: { search: '' },
    setTimeout: setTimeout,
  };
  sandbox.window = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'snk-bundle.js' });
  const SNK = sandbox.window.SNK;
  // ★ 沙箱是**独立 realm**：它有自己的内建对象，宿主里 `Math.random = f`
  //   改的是宿主的 Math，沙箱里的模块照样用沙箱的 Math.random —— 一句话，
  //   不写下面这行，"同种子可复现"就是空话。带出杆误差的画像每跑一次结果都不同
  //   （实测 `🀄 丁俊晖` 同一命令三次给出 187 / 186 / 140 次进攻），
  //   零误差的画像因为不调 Math.random 才显得"稳"，把问题藏住了。
  //   这里用 vm.runInContext('Math') 把沙箱的 Math **对象本身**取出来，
  //   之后 setRandom 换的就是沙箱真正在用的那个 random。
  const sandboxMath = vm.runInContext('Math', sandbox);
  SNK.setRandom = function (fn) { sandboxMath.random = fn; };
  return SNK;
}

// ----------------------------------------------------------------
//  可复现随机：换成种子的 xorshift32，各 worker / 各局互不干扰
// ----------------------------------------------------------------
function seedRandom(s) {
  let x = (s >>> 0) || 1;
  return function () {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

// ----------------------------------------------------------------
//  跑一局：AI 自己跟自己打（两个座位都用同一个画像），
//  这样每一杆都是"该画像的进攻/防守决策"，样本量翻倍。
// ----------------------------------------------------------------
function runGame(C, R, level, bud, seed) {
  const balls = C.selftest.standardRack();
  C.separateBalls(balls);
  const G = { balls: balls, state: C.selftest.freshState(balls), scores: [0, 0], break: 0, maxBreak: 0 };

  let pot = 0, potOk = 0, safe = 0, fall = 0, fouls = 0, maxBreak = 0, score = 0, visits = 0, run = 0;
  let foulPot = 0, foulSafe = 0, foulFall = 0;
  let stuck = 0;

  const orig = C.ai.decide;
  let lastKind = null;
  C.ai.decide = function (st, bs, o) {
    const d = orig.call(this, st, bs, o);
    lastKind = d.kind;
    return d;
  };
  try {
    for (let s = 0; s < 200; s++) {
      const before = G.scores[0] + G.scores[1];
      const r = C.selftest.stepGame(G, level, bud);
      if (r.error) break;
      const pts = (r.verdict && r.verdict.points) || 0;
      if (lastKind === 'pot') { pot++; if (pts > 0) potOk++; }
      else if (lastKind === 'safety') safe++;
      else fall++;
      if (r.verdict && !r.verdict.legal) {
        fouls++;
        if (lastKind === 'pot') foulPot++; else if (lastKind === 'safety') foulSafe++; else foulFall++;
      }
      if (G.maxBreak > maxBreak) maxBreak = G.maxBreak;
      if (pts > 0) run += pts; else if (run > 0) { visits++; score += run; run = 0; }
      if (r.over) break;
      if (G.scores[0] + G.scores[1] === before) { stuck++; if (stuck > 90) break; } else stuck = 0;
    }
    if (run > 0) { visits++; score += run; }
  } finally { C.ai.decide = orig; }

  const tot = pot + safe + fall;
  return {
    pot: pot, potOk: potOk, safe: safe, fall: fall, fouls: fouls,
    foulPot: foulPot, foulSafe: foulSafe, foulFall: foulFall,
    maxBreak: maxBreak, score: score, visits: visits, shots: tot,
  };
}

// ----------------------------------------------------------------
//  worker：跑属于自己那批局，返回汇总
// ----------------------------------------------------------------
function runBatch(spec) {
  const C = loadSNK();
  const R = C.rules;
  C.ai.setVirtualClock(true, 0);           // ★ 虚拟时钟：预算是"模拟杆数"

  const base = C.ai.PROFILES[spec.level];
  const PRISTINE = Object.assign({}, base);
  Object.assign(base, spec.mod || {});

  const agg = {
    level: spec.level, mod: spec.mod || {}, games: 0,
    pot: 0, potOk: 0, safe: 0, fall: 0, fouls: 0, maxBreak: 0, score: 0, visits: 0, shots: 0,
    foulPot: 0, foulSafe: 0, foulFall: 0,
  };

  for (const g of spec.gameSeeds) {
    C.setRandom(seedRandom(g));             // ★ 换的是**沙箱**的 Math.random（见 loadSNK）
    const r = runGame(C, R, spec.level, spec.ticks, g);
    agg.games++;
    agg.pot += r.pot; agg.potOk += r.potOk; agg.safe += r.safe; agg.fall += r.fall;
    agg.fouls += r.fouls; agg.score += r.score; agg.visits += r.visits; agg.shots += r.shots;
    agg.foulPot += r.foulPot; agg.foulSafe += r.foulSafe; agg.foulFall += r.foulFall;
    if (r.maxBreak > agg.maxBreak) agg.maxBreak = r.maxBreak;
  }
  return agg;
}

// ================================================================
//  worker 入口
// ================================================================
if (!isMainThread) {
  try {
    parentPort.postMessage({ ok: true, agg: runBatch(workerData) });
  } catch (e) {
    parentPort.postMessage({ ok: false, error: String(e && e.stack || e) });
  }
} else {
  main();
}

// ================================================================
//  主线程
// ================================================================
function main() {
  const argv = process.argv.slice(2);
  const arg = (name, dflt) => {
    const i = argv.indexOf('--' + name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
  };
  const ALL = ['easy', 'medium', 'hard', 'master', 'ronnie', 'higgins', 'trump', 'ding', 'selby'];
  const levels = arg('profiles', 'hard,master,ronnie,higgins,trump,ding,selby').split(',').map(s => s.trim()).filter(Boolean);
  const games = Number(arg('games', 4));
  const ticksArg = Number(arg('ticks', 0));
  const ticks = ticksArg > 0 ? ticksArg : undefined;   // undefined = 用画像自带的 ticks
  const workers = Math.min(Number(arg('workers', Math.max(1, os.cpus().length - 2))), 8);
  const seed0 = Number(arg('seed', 20261008));
  const setSpec = arg('set', '');
  const mod = {};
  if (setSpec) for (const kv of setSpec.split(',')) { const [k, v] = kv.split('='); mod[k.trim()] = Number(v); }

  const gameSeeds = [];
  for (let i = 0; i < games; i++) gameSeeds.push(seed0 + i * 977);

  // 任务 = 每个画像一批；画像多于 worker 时按队列分发
  const jobs = levels.map(lv => ({ level: lv, mod: mod, ticks: ticks, gameSeeds: gameSeeds }));
  const results = [];
  let next = 0, done = 0;
  const t0 = Date.now();

  console.log(`跑分：${levels.length} 个画像 × ${games} 局 × 预算 ${ticks ? ticks + ' 模拟杆' : '各画像自带'}`
    + ` · ${workers} 进程 · 种子 ${seed0}`);
  if (setSpec) console.log(`  统一覆盖参数：${setSpec}`);

  function fmt(a) {
    const potRate = a.pot ? (a.potOk / a.pot * 100) : 0;
    const safeRate = a.shots ? (a.safe / a.shots * 100) : 0;
    const perVisit = a.visits ? a.score / a.visits : 0;
    const perGame = a.score / Math.max(1, a.games);
    return `| ${a.level.padEnd(8)} | ${String(a.pot).padStart(4)} | ${potRate.toFixed(1).padStart(5)}% | `
      + `${safeRate.toFixed(0).padStart(3)}% | ${String(a.maxBreak).padStart(4)} | ${perVisit.toFixed(1).padStart(5)} | `
      + `${perGame.toFixed(0).padStart(4)} | ${String(a.fouls).padStart(3)} |`;
  }

  // 犯规归因：是进攻打丢犯规，还是做防守犯规（做防守犯规多半是安全球搜索选了
  // 会先碰到非目标球的杆法）—— 两者的修法完全不同，所以要分开看
  function foulDetail(a) {
    if (!a.fouls) return null;
    return `         ↳ 犯规归因：进攻 ${a.foulPot} · 防守 ${a.foulSafe} · 其他 ${a.foulFall}`;
  }

  function spawn() {
    if (next >= jobs.length) return;
    const job = jobs[next++];
    const w = new Worker(__filename, { workerData: job });
    w.on('message', m => {
      if (!m.ok) console.error(`  ❌ ${job.level}: ${m.error}`);
      else {
        results.push(m.agg);
        console.log('  ' + fmt(m.agg));
        const fd = foulDetail(m.agg);
        if (fd) console.log(fd);
      }
      done++;
      w.terminate();
      if (done === jobs.length) finish();
      else spawn();
    });
    w.on('error', e => {
      console.error(`  ❌ ${job.level} worker 崩了: ${e && e.message}`);
      done++;
      if (done === jobs.length) finish(); else spawn();
    });
  }

  console.log('| 画像     | 进攻 | 成功率 | 防守 | 单杆 | 上手均分 | 场均分 | 犯规 |');
  console.log('|----------|------|--------|------|------|----------|--------|------|');
  for (let i = 0; i < Math.min(workers, jobs.length); i++) spawn();

  function finish() {
    const byLevel = {};
    for (const r of results) byLevel[r.level] = r;
    const lines = ['# AI 跑分结果', '',
      `- 时间：${new Date().toISOString()}`,
      `- 每个画像 ${games} 局 · 预算 ${ticks} 模拟杆/杆 · 尺寸 ${workers} 进程 · 种子 ${seed0}`,
      setSpec ? `- 统一覆盖：\`${setSpec}\`` : null, '',
      '| 画像 | 进攻 | 成功率 | 防守 | 单杆 | 上手均分 | 场均分 | 犯规 |',
      '|------|------|--------|------|------|----------|--------|------|',
    ].filter(x => x !== null);
    for (const lv of levels) {
      if (!byLevel[lv]) continue;
      lines.push(fmt(byLevel[lv]));
      if (byLevel[lv].fouls) {
        lines.push(`- ${byLevel[lv].level} 犯规归因：进攻 ${byLevel[lv].foulPot}`
          + ` · 防守 ${byLevel[lv].foulSafe} · 其他 ${byLevel[lv].foulFall}`);
      }
    }
    lines.push('', '> 进攻成功率 = AI 选择进攻并真的得分 / 选择进攻的次数。',
      '> 上手均分 = 一次连续得分回合的平均得分，最能反映"像不像职业球员"。');
    fs.writeFileSync(path.join(__dirname, 'bench-result.md'), lines.join('\n') + '\n', 'utf8');
    console.log(`\n共 ${((Date.now() - t0) / 1000).toFixed(1)}s · 明细已写入 tools/bench-result.md`);
  }
}
