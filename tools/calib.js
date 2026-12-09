// ================================================================
//  标定工具：ticks 该给多少？
//
//  背景：AI 的搜索预算有两套表示——
//    · 浏览器/正式跑：budget，单位**毫秒**（真实时钟）；
//    · 跑分台：ticks，单位**模拟杆数**（虚拟时钟，见 tools/bench.js）。
//  两者必须表达"同样的工作量"，否则跑分台上测出来的强弱和浏览器里不一致
//  （ticks 给少了 → 跑分台看到的 AI 比浏览器里笨，就会把画像参数调歪）。
//
//  这个工具用真实时钟跑同一批局面，量出"每毫秒能模拟多少杆"，
//  再乘回 budget，就得到该画像应该用的 ticks。
//
//  用法：
//    node tools/calib.js                  # 所有画像
//    node tools/calib.js --profiles ding,ronnie --trials 8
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
  return sandbox.window.SNK;
}

function main() {
  const argv = process.argv.slice(2);
  const arg = (name, dflt) => {
    const i = argv.indexOf('--' + name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
  };
  const levels = arg('profiles', 'hard,master,ronnie,higgins,trump,ding,selby')
    .split(',').map(s => s.trim()).filter(Boolean);
  const trials = Number(arg('trials', 8));

  const C = loadSNK();
  const R = C.rules;
  C.ai.setVirtualClock(false);          // ★ 真实时钟：量毫秒

  console.log(`标定：每画像 ${trials} 次决策 · 真实时钟`);
  console.log('| 画像     | budget(ms) | 实测(ms) | 模拟杆 | 杆/ms | 建议 ticks | 现值 |');
  console.log('|----------|-----------|---------|-------|-------|-----------|------|');

  for (const lv of levels) {
    const prof = C.ai.PROFILES[lv];
    if (!prof || prof.style !== 'strong') continue;

    let ms = 0, sims = 0;
    for (let i = 0; i < trials; i++) {
      const balls = C.selftest.standardRack();
      C.separateBalls(balls);
      const st = C.selftest.freshState(balls);
      const t0 = performance.now();
      const before = C.ai.clockTicks();
      try { C.ai.decide(st, balls, { level: lv }); } catch (e) { /* 忽略单次异常 */ }
      ms += performance.now() - t0;
      sims += C.ai.clockTicks() - before;
    }
    const perMs = ms > 0 ? sims / ms : 0;
    const suggest = Math.round(prof.budget * perMs);
    console.log(`| ${lv.padEnd(8)} | ${String(prof.budget).padStart(9)} | `
      + `${(ms / trials).toFixed(0).padStart(7)} | ${String(Math.round(sims / trials)).padStart(5)} | `
      + `${perMs.toFixed(2).padStart(5)} | ${String(suggest).padStart(9)} | ${String(prof.ticks || prof.budget).padStart(4)} |`);
  }

  console.log('\n建议 ticks = budget × 杆/ms。抖动大是正常的：一杆的局面难度差别很大，'
    + '不同局面搜索走的分支数能差一个量级。取个中位数偏保守的值即可。');
}

main();
