// ================================================================
//  tools/headless.js — 无头验证（Node 运行，不开浏览器）
//
//  用法：  node tools/headless.js [--quick]
//
//  作用：把 constants/physics/rules/sim/ai/selftest 六个模块装进一个
//        vm 沙箱（这些模块不碰 DOM），然后跑：
//          1. 加塞物理手感测试（跟杆/缩杆/侧旋变向/弧线）
//          2. selftest 的四项测试（一致性 / 清台 / 耗时 / 防守）
//        目的是在浏览器之外也能证明"物理与 AI 这条链是通的"。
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
    location: { search: '?selftest=1' },
    setTimeout: setTimeout,
  };
  sandbox.window = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'snk-bundle.js' });
  return sandbox.window.SNK;
}

const C = loadSNK();
const R = C.rules;

// ================================================================
//  1. 加塞物理手感
// ================================================================
function freeRun(balls) {
  const ev = { potted: [], firstContact: null, bounces: 0, cueBall: balls[0] };
  let f = 0;
  while (f < C.MAX_SIM_FRAMES && C.stepWorld(balls, ev)) f++;
  return f;
}

function shotResult(spinY, spinX) {
  const cue = new C.Ball(300, C.CY2, 'white');
  const red = new C.Ball(700, C.CY2, 'red');
  const balls = [cue, red];
  // 补偿 SPIN_POWER_LOSS：让三杆以相同速度抵达目标球，才看得出"跟/缩"的净效果
  const off = Math.hypot(spinX || 0, spinY || 0);
  const power = 11 / (1 - C.SPIN_POWER_LOSS * off / C.SPIN_MAX);
  C.strike(cue, 0, power, spinX, spinY);
  freeRun(balls);
  return { cueX: cue.x, redX: red.x };
}

function testSpin() {
  console.log('\n=== 1. 加塞物理手感 ===');
  const center = shotResult(0, 0);
  const high = shotResult(0.7, 0);    // 高杆
  const low = shotResult(-0.7, 0);    // 低杆
  console.log(`  中杆   白球停在 x=${center.cueX.toFixed(1)}  目标球 x=${center.redX.toFixed(1)}`);
  console.log(`  高杆   白球停在 x=${high.cueX.toFixed(1)}  (比中杆前进 ${(high.cueX - center.cueX).toFixed(1)}px)`);
  console.log(`  低杆   白球停在 x=${low.cueX.toFixed(1)}  (比中杆后退 ${(center.cueX - low.cueX).toFixed(1)}px)`);
  const follow = high.cueX > center.cueX + 8;
  const draw = low.cueX < center.cueX - 8;
  console.log(`  ${follow ? '✅' : '❌'} 高杆跟进   ${draw ? '✅' : '❌'} 低杆回缩`);

  // 侧旋撞库变向：量**反弹角**（赛后停在哪受摩擦尾巴影响，不可靠）
  function bankAngle(sx) {
    const cue = new C.Ball(600, 300, 'white');
    const balls = [cue];
    // 同样补偿力量损失：不补的话加塞杆初速只有 9.2，滑行 666px，
    // 从 x=600 根本够不到右库（x≈1378），于是"没撞库"被误报成 NaN
    // 第十一轮后行程系数从 ~7.87v² 变为 ~5.20v²（先滑动后滚动），
    // 12 的力度够不到右库，会得到 NaN。留 20% 余量。
    const power = 18 / (1 - C.SPIN_POWER_LOSS * Math.abs(sx || 0) / C.SPIN_MAX);
    // 把 squirt 补偿掉，三杆以同一入射角撞同一位置，才能单独比较库边效应
    C.strike(cue, 0.18 + (sx || 0) * C.SQUIRT_K, power, sx, 0);
    const ev = { potted: [], firstContact: null, bounces: 0, cueBall: cue };
    let f = 0, prev = 0;
    while (f < C.MAX_SIM_FRAMES) {
      const moving = C.stepWorld(balls, ev);
      if (ev.bounces > prev) {                  // 刚撞完库 → 记反弹方向
        return { deg: Math.atan2(cue.vy, cue.vx) * 180 / Math.PI, sxAfter: cue.sx };
      }
      prev = ev.bounces;
      if (!moving) break;
      f++;
    }
    return { deg: NaN, sxAfter: 0 };
  }
  const bA = bankAngle(-0.7), b0 = bankAngle(0), bB = bankAngle(0.7);
  console.log(`  撞右库反弹角： 左塞 ${bA.deg.toFixed(1)}° / 无塞 ${b0.deg.toFixed(1)}° / 右塞 ${bB.deg.toFixed(1)}°`);
  // 角度差必须先归一化到 (-180,180]：右塞结果是 -179.7°，等价于 +180.3°，
  // 直接相减会得到 -347.2°，把"对称"误判成"不对称"。
  const dB = C.normAngle((bB.deg - b0.deg) * Math.PI / 180) * 180 / Math.PI;
  const dA = C.normAngle((bA.deg - b0.deg) * Math.PI / 180) * 180 / Math.PI;
  console.log(`  相对无塞的偏转： 右塞 ${dB.toFixed(1)}° · 左塞 ${dA.toFixed(1)}°`);
  const spread = Math.abs(dB) + Math.abs(dA);
  const sym = Math.abs(dB + dA) < 2.5;   // 左右塞应对称（数值积分误差留一点余量）
  const bankOk = spread > 3 && sym;
  console.log(`  ${bankOk ? '✅' : '❌'} 侧旋改变库边反弹角（左右各偏 ${(bB.deg - b0.deg).toFixed(1)}° / ${(bA.deg - b0.deg).toFixed(1)}°，对称=${sym}）`);

  // 侧旋：真实刚性球模型里，水平侧旋**不产生自由弧线**（那是抬杆/扎杆的
  // 效果）。它的两个真实作用点是球球 throw 和库边切向摩擦。这里测 throw：
  // 中杆瞄准目标球心，加右塞，目标球应被"甩"向一侧。
  function throwTest(sx) {
    const cue = new C.Ball(300, C.CY2, 'white');
    const obj = new C.Ball(500, C.CY2, 'red');
    const balls = [cue, obj];
    C.strike(cue, 0, 10, sx, 0);
    const ev = { potted: [], firstContact: null, bounces: 0, cueBall: cue };
    let f = 0;
    while (f < C.MAX_SIM_FRAMES && C.stepWorld(balls, ev)) f++;
    return obj.y - C.CY2;
  }
  const tR = throwTest(0.7), tL = throwTest(-0.7);
  console.log(`  球球 throw（中杆瞄准球心）：右塞目标球偏 ${tR.toFixed(1)}px · 左塞偏 ${tL.toFixed(1)}px`);
  const throwOk = Math.abs(tR) > 1 && Math.abs(tR) < 30 &&
                  Math.abs(tL) > 1 && Math.abs(tL) < 30 && tR * tL < 0;
  console.log(`  ${throwOk ? '✅' : '❌'} 侧旋通过球球摩擦传递（左右对称）`);

  return follow && draw && bankOk && throwOk;
}

// ================================================================
//  2. 基本物理不炸
// ================================================================
function testBasic() {
  console.log('\n=== 2. 基本物理 ===');
  const balls = [];
  const cue = new C.Ball(C.BAULK_X - C.DR / 2, C.CY2, 'white');
  balls.push(cue);
  C.strike(cue, 0, C.MAX_POWER, 0, 0);
  const f = freeRun(balls);
  const inBounds = cue.x >= C.L - 1 && cue.x <= C.R + 1;
  console.log(`  满力一杆跑了 ${f} 帧，终态 x=${cue.x.toFixed(1)} y=${cue.y.toFixed(1)} ${inBounds ? '界内' : '出界!'}`);
  console.log(`  ${inBounds && f < C.MAX_SIM_FRAMES ? '✅' : '❌'} 满力击球能自然停下且不出界`);
  return inBounds;
}

// ================================================================
//  3. selftest 四项
// ================================================================
function testConsistency(n, budget) {
  console.log(`\n=== 3. AI 声称 vs 独立复现（n=${n}, 预算=${budget}ms）===`);
  const A = C.selftest.testConsistency(n, budget);
  const s = A.stats;
  console.log(`  局面 ${s.total} · 进攻 ${s.pot} · 防守 ${s.safety} · 兜底 ${s.fallback}`);
  console.log(`  不匹配 ${s.mismatch} · 异常 ${s.errors}`);
  if (A.mismatches.length) A.mismatches.slice(0, 5).forEach(m => console.log('   ❌ ' + m));
  else console.log('  ✅ 全部一致');
  return s.mismatch === 0;
}

function testClearance(maxShots, budget) {
  console.log(`\n=== 4. 大师·147 从标准开球连续进攻（上限 ${maxShots} 杆, 预算 ${budget}ms）===`);
  const B = C.selftest.testClearance(maxShots, budget);
  if (B.error) { console.log('  ❌ ' + B.error); return B; }
  console.log(`  出杆 ${B.shots} · 犯规 ${B.fouls} · 最高单杆 ${B.maxBreak} · 比分 ${B.scores[0]}:${B.scores[1]}`);
  console.log(`  剩余红球 ${B.redsLeft} · 剩余彩球 [${B.colorsLeft.join(',')}] · ${B.cleared ? '✅ 清台' : '未清台'}`);
  if (B.maxBreak >= 147) console.log('  🏆 达成 147 满分杆');
  return B;
}

function testSafety(n, budget) {
  console.log(`\n=== 5. 防守质量（${n} 整局）===`);
  const D = C.selftest.testSafety(n, budget);
  console.log(`  ${D.games} 局 / ${D.shots} 杆 · 犯规 ${D.fouls}`);
  console.log(`  对手无球可下 ${D.zeroLines} 次 (${D.zeroRate}%) · 只剩 1 条线路 ${D.oneLine} 次 · 平均线路 ${D.avgLines}`);
  return D;
}

function testTiming(n, budget) {
  console.log(`\n=== 6. 决策耗时（n=${n}, 预算 ${budget}ms）===`);
  const T = C.selftest.testTiming(n, budget);
  for (const k in T) console.log(`  ${k.padEnd(7)} 平均 ${T[k].avg}ms · 最大 ${T[k].max}ms`);
  return T;
}

// ================================================================
//  7. AI 对战（两个档位互打）
// ================================================================
function testMatchups(quick) {
  const BUD = quick ? 250 : 700;
  const PAIRS = quick
    ? [['master', 'easy'], ['master', 'hard']]
    : [['master', 'easy'], ['master', 'medium'], ['master', 'hard'], ['master', 'master']];
  console.log(`\n=== 7. AI 对战（预算 ${BUD}ms/杆）===`);
  let ok = true;
  for (const [a, b] of PAIRS) {
    const t0 = Date.now();
    const M = C.selftest.testMatchup(a, b, BUD, 260);
    if (M.error) { console.log(`  ❌ ${a} vs ${b}: ${M.error}`); ok = false; continue; }
    console.log(`  ${a.padEnd(6)} vs ${b.padEnd(6)}  ${String(M.shots).padStart(3)} 杆 · 犯规 ${M.fouls} · `
      + `比分 ${M.scores[0]}:${M.scores[1]} · 最高单杆 ${M.maxBreak}（A ${M.bestBreak[0]} / B ${M.bestBreak[1]}）`
      + ` · 进攻 ${M.potShots}/防守 ${M.safetyShots} · 剩红 ${M.redsLeft}${M.cleared ? ' ✅清台' : ''} · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    if (M.shots >= 260) { console.log(`     ⚠ ${a} vs ${b} 打完 260 杆仍未终局（可能互相做球做死）`); }
  }
  return ok;
}

// ================================================================
const quick = process.argv.indexOf('--quick') >= 0;
const t0 = Date.now();
const ok = [];
ok.push(['加塞手感', testSpin()]);
ok.push(['基本物理', testBasic()]);
ok.push(['AI 一致性', testConsistency(quick ? 8 : 20, quick ? 250 : 400)]);
testClearance(quick ? 120 : 300, quick ? 250 : 400);
testSafety(quick ? 4 : 8, quick ? 250 : 400);
testTiming(quick ? 3 : 6, quick ? 250 : 400);
testMatchups(quick);

console.log('\n================ 汇总 ================');
ok.forEach(([name, pass]) => console.log(`  ${pass ? '✅' : '❌'} ${name}`));
console.log(`  用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(ok.every(x => x[1]) ? 0 : 1);
