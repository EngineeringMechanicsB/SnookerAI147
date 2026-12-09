// ================================================================
//  决策对拍工具：把一局里前 N 杆的**决策本身**打出来，用来秒级对比两版代码。
//
//  为什么需要它：跑分台一次要 4~6 分钟（一杆 1000ms 预算是被测对象本身，
//  不是脚本慢），而且统计量（单杆/上手均分）是**结果**——
//  两版代码只差一杆选球，也会让整局走向分岔，看统计量根本看不出"改没改"。
//
//  直接打印决策就对了：
//    · 两版输出逐行相同 → 这处改动对决策**零影响**（纯重构可以放心）；
//    · 哪一行开始不同 → 那一杆就是分岔点，对着它查。
//
//  用法：
//    node tools/probe.js --profiles ding --shots 12
//    node tools/probe.js --profiles master --shots 8 --ticks 2600 --seed 20261008
//    node tools/probe.js --profiles ding --json > a.json     # 两个版本各存一份再 diff
// ================================================================

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
  // ★ 沙箱是独立 realm：宿主里改 Math.random 动不了沙箱里的 Math。
  //   不换这个的话，带出杆误差的画像（ronnie/higgins/trump/ding/selby）
  //   每跑一次决策都不一样，对拍就废了。见 tools/bench.js 同一处注释。
  const sandboxMath = vm.runInContext('Math', sandbox);
  SNK.setRandom = function (fn) { sandboxMath.random = fn; };
  return SNK;
}

// 和 bench.js 同一套可复现随机，保证两个版本跑的是同一个随机流
function seedRandom(s) {
  let x = (s >>> 0) || 1;
  return function () {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (name, dflt) => {
    const i = argv.indexOf('--' + name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
  };
  const levels = arg('profiles', 'ding').split(',').map(s => s.trim()).filter(Boolean);
  const shots = Number(arg('shots', 12));
  const seed = Number(arg('seed', 20261008));
  const asJson = argv.indexOf('--json') >= 0;

  const C = loadSNK();
  C.ai.setVirtualClock(true, 0);           // 虚拟时钟：预算是"模拟杆数"，可复现

  const rows = [];
  for (const lv of levels) {
    const prof = C.ai.PROFILES[lv];
    const ticks = Number(arg('ticks', 0)) || prof.ticks || prof.budget;
    C.setRandom(seedRandom(seed));
    const balls = C.selftest.standardRack();
    C.separateBalls(balls);
    const G = { balls: balls, state: C.selftest.freshState(balls),
                scores: [0, 0], break: 0, maxBreak: 0, maxBreakBy: [0, 0] };

    let sims = 0;
    for (let i = 0; i < shots; i++) {
      const before = C.ai.clockTicks();
      const r = C.selftest.stepGame(G, lv, ticks);
      const used = C.ai.clockTicks() - before;
      sims += used;
      if (r.error) { rows.push({ lv: lv, i: i, err: r.error, sims: used }); break; }
      if (r.over) { rows.push({ lv: lv, i: i, over: true, sims: used }); break; }
      const d = r.decision;
      rows.push({
        lv: lv, i: i, kind: d.kind,
        ang: Number(d.shot.angle.toFixed(7)),
        pow: Number(d.shot.power.toFixed(4)),
        sx: d.shot.spinX, sy: d.shot.spinY,
        pts: (r.verdict && r.verdict.points) || 0,
        foul: !!(r.verdict && !r.verdict.legal),
        sims: used,
      });
    }
    if (!asJson) {
      console.log(`— ${lv}（ticks ${ticks}，seed ${seed}）`);
      for (const r of rows) {
        if (r.err) { console.log(`  ${r.i}: ❌ ${r.err}`); continue; }
        if (r.over) { console.log(`  ${r.i}: 局面结束`); continue; }
        console.log(`  ${String(r.i).padStart(2)} ${String(r.kind).padEnd(7)} `
          + `ang ${String(r.ang).padStart(12)}  pow ${String(r.pow).padStart(8)}  `
          + `塞(${r.sx},${r.sy})  ${r.pts}分${r.foul ? ' 犯规' : ''}  模拟 ${r.sims}`);
      }
      console.log(`  合计模拟 ${sims} 杆`);
    }
  }
  if (asJson) console.log(JSON.stringify(rows, null, 1));
}

main();
