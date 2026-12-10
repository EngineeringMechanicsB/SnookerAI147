// ================================================================
//  tutorial.js — 教学模式的数据与判定
//
//  课程只保留四组核心能力：
//    1. 单球加塞：高杆 / 低杆 / 右塞 / 左塞，白球和母球各往哪走
//    2. 两球叫位：打红叫黑、打黑叫红、打黑同时拆球堆
//    3. 库边加塞：顺塞 / 反塞改变反弹角
//    4. 开球：薄碰球堆、白球回开球区
//
//  每步提供：
//    title / goal / focus   标题、目标、一句话要点
//    tip                    台面提示
//    coach                  教练笔记（目标 → 动作 → 白球线路 → 常见错误）
//    demo                   正确杆法，Watch demo 用
//    setup(C)               摆球、瞄准、力度、目标圈
//    check(ctx, C)          球停稳后的真实物理判定
// ================================================================
(function (SNK) {
  'use strict';
  if (!SNK) return;

  function L(en, zh) { return { en: en, zh: zh }; }
  function txt(o) {
    if (!o) return '';
    const lang = SNK.i18n && SNK.i18n.lang === 'zh' ? 'zh' : 'en';
    return o[lang] || o.en || '';
  }
  function near(ball, zone) {
    return zone && ball && ball.isOnTable() &&
      Math.hypot(ball.x - zone.x, ball.y - zone.y) <= zone.r;
  }
  function potted(ctx, label) {
    return ctx.potted && ctx.potted.indexOf(label) >= 0;
  }
  function aimAtPocket(cue, red, pocket, offset) {
    const dx = pocket.x - red.x, dy = pocket.y - red.y;
    const d = Math.hypot(dx, dy) || 1;
    const gx = red.x - dx / d * 2 * SNK.BALL_R;
    const gy = red.y - dy / d * 2 * SNK.BALL_R;
    return Math.atan2(gy - cue.y, gx - cue.x) + (offset || 0);
  }
  function standardRack(C) {
    const balls = [];
    const apexX = C.PINK_X + C.BALL_D + 1;
    const rowStep = Math.round(Math.sqrt(3) / 2 * C.BALL_D * 100) / 100;
    for (let row = 0; row < 5; row++) {
      const rx = apexX + row * rowStep;
      for (let col = 0; col <= row; col++) {
        balls.push({ label: 'red', x: rx, y: C.CY2 + (col - row / 2) * C.BALL_D });
      }
    }
    for (const label of C.COL_ORDER) {
      const p = C.getColorPos(label);
      if (p) balls.push({ label: label, x: p.x, y: p.y });
    }
    return balls;
  }
  function moved(ctx, label, threshold) {
    if (!ctx.startBalls || !ctx.balls) return 0;
    let n = 0;
    const lim = threshold == null ? 12 : threshold;
    for (let i = 0; i < ctx.startBalls.length; i++) {
      const a = ctx.startBalls[i], b = ctx.balls[i];
      if (!a || a.label !== label || !b) continue;
      if (Math.hypot(b.x - a.x, b.y - a.y) > lim) n++;
    }
    return n;
  }
  function redBall(ctx) {
    return ctx.balls ? ctx.balls.find(b => b.label === 'red') : null;
  }

  const LESSONS = [
    {
      id: 'spin',
      icon: '1',
      title: L('Spin on one ball', '单球加塞'),
      intro: L('Forget cushions for now. One ball: top makes the white chase it, bottom drags it back, side sends the white one way and throws the red the other.',
        '先别管库边，就一颗球。高杆白球追着走，低杆拉回来，侧塞呢——白球往一边飘，红球被甩到另一边。'),
      steps: [
        {
          title: L('Dead centre: stun', '打正中间：定杆'),
          goal: L('Stop the white at the contact point', '白球就停在撞点边上'),
          focus: L('Middle of the ball, nothing else. Red takes the pace.', '正中一杆，别多想，速度全给红球。'),
          tip: L('Hit the middle of the white, smooth through it. If it follows or draws back, you missed the centre.',
            '打白球正中心，顺顺地送出去。要是跟了或者缩了，就是没打正。'),
          coach: L(
            '1. Dead centre, no side, no top, no bottom. The white dies near the contact point and the red carries the pace. That is stun.\n' +
            '2. Cue level, accelerate through it. Commit and it is clean; poke at it and the cloth drags the white into a little roll.\n' +
            '3. Every other shot is measured against this one. Next ball near the contact point? Stun is usually the easy answer.',
            '1. 打正中心，不加塞、不高不低。白球在撞点附近就不动了，速度全让红球带走——这就是定杆。\n' +
            '2. 杆放平，加速穿过去。果断就干净；软绵绵一戳，台呢会把白球带着多滚一点。\n' +
            '3. 别的杆法都拿它当参照。下一颗球就在撞点边上？定杆往往最省事。'),
          demo: { angle: 0, power: 14, spinX: 0, spinY: 0 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 14, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 101, y: C.CY2, r: 35 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('Clean stun. White parked at the contact point.',
                '干净。白球就停在撞点边上。') };
            }
            return { pass: false, msg: L('White ran on. Catch the centre and keep the stroke smooth.',
              '白球跑过头了。打正中心，出杆顺一点。') };
          },
        },
        {
          title: L('Tilt the butt', '杆尾抬一点'),
          goal: L('White inside the front circle', '白球停进前面那个圈'),
          focus: L('Raise the butt: more follow, less speed.', '抬杆尾：跟球多，速度少。'),
          tip: L('Use the outer pitch ring. A bit of tilt adds follow; too steep and the white dies.',
            '调外面那圈俯仰。抬一点有跟球；抬太陡，白球反而走不动。'),
          coach: L(
            '1. Where you hit and how the cue sits are two different things. Contact point sets the spin; butt angle tilts the approach, adds follow and costs speed by cos(angle).\n' +
            '2. Around 15–30° is the sweet spot here. At 45–60° the speed loss beats the follow and the white can finish shorter than a flat centre hit.\n' +
            '3. Need follow without moving the contact point, or a ball or cushion forces the butt up? That is this. The game lifts the cue over a blocker by itself; the ring lets you add more.',
            '1. 打哪儿和杆怎么架是两码事。击点决定旋转；杆角改变出杆角度，多给跟球，速度按 cos(角度) 打折。\n' +
            '2. 这儿 15–30° 最划算。到 45–60°，丢的速度比赚的跟球多，白球可能比平杆还停得近。\n' +
            '3. 想加跟球又不想动击点，或者被球/库边逼得抬杆尾——就靠它。被挡时游戏自己会抬，俯仰环是让你再加。'),
          demo: { angle: 0, power: 16, spinX: 0, spinY: 0, pitchDeg: 25 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 16, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 168, y: C.CY2, r: 45 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('That is pitch. Butt up, contact point untouched, extra follow.',
                '这就对了。杆尾抬起来，击点没动，跟球多了一点。') };
            }
            return { pass: false, msg: L('Pitch ring to 20–30°, hit the middle of the white.',
              '俯仰调到 20–30°，打白球中间。') };
          },
        },
        {
          title: L('High on the ball: follow', '打高一点：跟球'),
          goal: L('White inside the circle ahead', '白球停进前面的圈'),
          focus: L('High contact: white chases the red.', '打高：白球追着红球走。'),
          tip: L('One or two tips above centre, cue level, accelerate and hold the finish.',
            '中心上方一两个皮头，杆放平，加速送到底，别急着收。'),
          coach: L(
            '1. A tip or two above centre, bridge a touch higher so the cue stays level. The tip must not dig into the cloth.\n' +
            '2. Accelerate through and hold the finish. The white keeps rolling after contact, so it chases the red.\n' +
            '3. Jab at it and you get stun instead of follow; white stopping at contact means you slowed down. Next ball past the contact point? This is the shot.',
            '1. 中心上方一两个皮头，架手稍高让杆保持平，皮头别扎进台呢。\n' +
            '2. 加速穿过去，送完杆停住。白球撞完还带着前滚，所以追着红球走。\n' +
            '3. 短促一戳出来的是定杆；白球撞完就停，说明你减速了。下一颗球在撞点前面、想让白球跟着过去？就这杆。'),
          demo: { angle: 0, power: 14, spinX: 0, spinY: 0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 14, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 198, y: C.CY2, r: 55 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('That is follow. White kept rolling after contact.',
                '这就是跟球。白球撞完还带着前滚往前走。') };
            }
            return { pass: false, msg: L('Not enough follow. More top, and finish the stroke.',
              '跟得不够。再打高一点，杆送到底。') };
          },
        },
        {
          title: L('Low on the ball: draw', '打低一点：缩杆'),
          goal: L('White inside the circle behind', '白球停进后面那个圈'),
          focus: L('Low contact: white comes back.', '打低：白球往回缩。'),
          tip: L('One or two tips below centre, cue level, accelerate. Do not poke.',
            '中心下方一两个皮头，杆放平，加速。别戳。'),
          coach: L(
            '1. A tip or two below centre, cue level. Drop the butt and the tip jumps or tears the cloth.\n' +
            '2. Draw needs speed through the ball: accelerate, do not poke. The white slides first, then the backspin bites and drags it back.\n' +
            '3. Soft and slowing down gives stun, not screw. Hit it firm, finish the stroke; next ball behind you, or white stuck in a crowd? Draw.',
            '1. 中心下方一两个皮头，杆放平。杆尾一掉，皮头容易跳球或者刮台呢。\n' +
            '2. 低杆要穿过球的速度：加速，别戳。白球先滑一段，回旋咬住再拉回来。\n' +
            '3. 软绵绵还减速，出来的是定杆不是缩杆。发力送完杆；下一颗球在后面、或者白球陷在人堆里，就用它。'),
          demo: { angle: 0, power: 18, spinX: 0, spinY: -0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 18, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE - 108, y: C.CY2, r: 55 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('That is draw. White bit and came back.',
                '这就是缩杆。白球咬住，缩回来了。') };
            }
            return { pass: false, msg: L('Not enough draw. Lower contact, firmer stroke.',
              '缩得不够。击点再低点，出杆再果断点。') };
          },
        },
        {
          title: L('Right side: it goes left', '右塞：白球偏左'),
          goal: L('Throw the red into the right circle', '把红球甩进右边那个圈'),
          focus: L('Right side: white kicks left, red gets thrown right.', '右塞：白球往左飘，红球往右甩。'),
          tip: L('Hit the right half. Two things: white squirts left, red gets thrown right.',
            '打白球右半边。看两点：白球往左飘，红球往右甩。'),
          coach: L(
            '1. Sides are named from where you stand: right side is the right half of the white. The tip shoves the white off the tip, so it leaves a little left. That is squirt.\n' +
            '2. At contact the spinning white rubs across the red and throws it right. That is throw, not a bad aim. Allow for it, or use it on purpose.\n' +
            '3. Side on everything is the rookie habit. Side brings squirt, swerve and throw; long pots are safer with centre.\n' +
            '4. Good uses: throwing a ball in, squirting the white past a blocker, setting the angle for the next cushion.',
            '1. 左右按你自己站的角度说：右塞就是白球右半边。皮头把白球往反方向推，所以出杆时白球略往左——这叫偏杆。\n' +
            '2. 撞球那一下，带旋的白球在红球上蹭过去，把它甩向右边。这是甩球，不是你瞄歪了。要么留出修正，要么故意用它。\n' +
            '3. 每杆都加塞是菜鸟毛病。侧塞带来偏杆、弧线和甩球；长台还是中心球靠谱。\n' +
            '4. 什么时候好用：把球甩进袋、让白球从挡球边上绕过去、给下一库调角度。'),
          demo: { angle: 0, power: 14, spinX: 0.6, spinY: 0 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 14, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 313, y: C.CY2 + 35, r: 45 },
            };
          },
          check: function (ctx) {
            const red = redBall(ctx);
            if (ctx.firstContact === 'red' && near(red, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('That is right side. White left, red thrown right.',
                '这就是右塞。白球往左，红球往右甩。') };
            }
            return { pass: false, msg: L('More right side. Watch the white go left and the red go right.',
              '右塞再狠点。看白球往左、红球往右。') };
          },
        },
        {
          title: L('Left side: mirror image', '左塞：照镜子'),
          goal: L('Throw the red into the left circle', '把红球甩进左边那个圈'),
          focus: L('Left side: white kicks right, red gets thrown left.', '左塞：白球往右飘，红球往左甩。'),
          tip: L('Hit the left half and everything flips: white right, red left.',
            '打左半边，全反过来：白球往右，红球往左。'),
          coach: L(
            '1. Left is right\'s mirror: the white leaves a little right, the red gets thrown left.\n' +
            '2. More side and a slower shot gives swerve time to bend the white. Firm shots are mostly squirt.\n' +
            '3. Use side for a reason: position, cushion angle, throwing a ball in. Not out of habit.\n' +
            '4. Same job as right side, other direction.',
            '1. 左塞就是右塞的镜像：白球略往右出杆，红球被甩向左。\n' +
            '2. 塞越大、球越慢，弧线越有时间把白球带弯。发力球主要还是偏杆。\n' +
            '3. 加塞得有目的：走位、库边角度、把球甩进袋。别养成习惯。\n' +
            '4. 和右塞一个活，只是方向反过来。'),
          demo: { angle: 0, power: 14, spinX: -0.6, spinY: 0 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 14, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 313, y: C.CY2 - 35, r: 45 },
            };
          },
          check: function (ctx) {
            const red = redBall(ctx);
            if (ctx.firstContact === 'red' && near(red, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('That is left side. White right, red thrown left.',
                '这就是左塞。白球往右，红球往左甩。') };
            }
            return { pass: false, msg: L('More left side. Watch the white go right and the red go left.',
              '左塞再狠点。看白球往右、红球往左。') };
          },
        },
        {
          title: L('High + right: forward-left', '高杆右塞：前左'),
          goal: L('White in the front-left circle', '白球停在前偏左的圈'),
          focus: L('Roll forward, bend left; red thrown right.', '往前滚，再往左弯；红球往右甩。'),
          tip: L('Top and right together. White goes forward then bends left; red gets thrown right.',
            '高杆加右塞。白球先往前，再往左弯；红球往右甩。'),
          coach: L(
            '1. Top gets the white rolling forward, right side bends it left, and the red gets thrown right.\n' +
            '2. Follow first, then the bend: land in the front-left circle. The red also goes right, so allow for that on the pot.\n' +
            '3. Common position shot: pot the red, high right, white on the black side. Too much side bends past the circle; one to one-and-a-half tips is plenty.',
            '1. 高杆让白球往前滚，右塞把它带向左，红球被甩向右。\n' +
            '2. 先跟再弯，落进前偏左的圈。红球也往右跑，进球留点修正。\n' +
            '3. 常见叫位：红球打进，高杆右塞，白球落黑球那侧。塞多了会弯出圈，一到一点五个皮头就够。'),
          demo: { angle: 0, power: 18, spinX: 0.6, spinY: 0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 18, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 282, y: C.CY2 - 82, r: 35 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('High + right: white followed and bent left. Forward-left route.',
                '高杆右塞：白球往前跟，再往左弯。前左线路。') };
            }
            return { pass: false, msg: L('More top, more right side. Send the white into the front-left circle.',
              '高杆和右塞都再加点。把白球送进前偏左的圈。') };
          },
        },
        {
          title: L('High + left: forward-right', '高杆左塞：前右'),
          goal: L('White in the front-right circle', '白球停在前偏右的圈'),
          focus: L('Roll forward, bend right; red thrown left.', '往前滚，再往右弯；红球往左甩。'),
          tip: L('Top and left. Forward, then bend right; red goes left.',
            '高杆加左塞。先往前，再往右弯；红球往左。'),
          coach: L(
            '1. Mirror of high + right: white follows, left side bends it right, red gets thrown left.\n' +
            '2. Route: front-right circle. Natural when the red is on the left of the table and the next ball is on the right, and handy when you want to follow into the right side of the pack.\n' +
            '3. Hitting too hard is the usual slip: the follow overshoots and the bend gets hard to read. Keep it smooth.',
            '1. 高杆右塞的镜像：白球先跟，左塞把它带向右，红球被甩向左。\n' +
            '2. 线路：前偏右的圈。红球在台面左边、下一颗在右边时很自然，想高杆跟进右边球堆也好用。\n' +
            '3. 常犯的是发力太猛：跟过头，弯线难判断。力度放顺。'),
          demo: { angle: 0, power: 18, spinX: -0.6, spinY: 0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 18, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE + 282, y: C.CY2 + 82, r: 35 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('High + left: white followed and bent right. Forward-right route.',
                '高杆左塞：白球往前跟，再往右弯。前右线路。') };
            }
            return { pass: false, msg: L('More top, more left side. Send the white into the front-right circle.',
              '高杆和左塞都再加点。把白球送进前偏右的圈。') };
          },
        },
        {
          title: L('Low + right: draw-left', '低杆右塞：后左'),
          goal: L('White in the back-left circle', '白球停在后面偏左的圈'),
          focus: L('Screw back, bend left; red thrown right.', '往回缩，再往左弯；红球往右甩。'),
          tip: L('Low and right, firm. White screws back, bends left; red gets thrown right.',
            '低杆加右塞，发力。白球缩回来再往左弯；红球往右甩。'),
          coach: L(
            '1. White screws back, right side bends it left, red gets thrown right.\n' +
            '2. Route: back-left circle. It is a rescue route: pot the ball, pull the white out of the pack towards the left.\n' +
            '3. Weak draw is the usual miss: white dies short of the circle. Get low and accelerate; next ball behind-left, or need out of a crowd? This one.',
            '1. 白球缩回来，右塞带向左，红球被甩向右。\n' +
            '2. 线路：后偏左的圈。这是解围线路——球进了，把白球从球堆里往左拉。\n' +
            '3. 常见是低杆不够，白球停在圈前面。打低点加速；下一颗在后方偏左、或者要从人堆脱身就用它。'),
          demo: { angle: 0, power: 18, spinX: 0.6, spinY: -0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 18, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE - 23, y: C.CY2 - 34, r: 35 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('Draw + right: white screwed back and bent left. Back-left route.',
                '低杆右塞：白球缩回来还往左弯。后左线路。') };
            }
            return { pass: false, msg: L('Deeper draw, more right side. Get the white into the back-left circle.',
              '低杆再深点，右塞再多点。把白球送进后偏左的圈。') };
          },
        },
        {
          title: L('Low + left: draw-right', '低杆左塞：后右'),
          goal: L('White in the back-right circle', '白球停在后面偏右的圈'),
          focus: L('Screw back, bend right; red thrown left.', '往回缩，再往右弯；红球往左甩。'),
          tip: L('Low and left. Back, then bend right; red goes left.',
            '低杆加左塞。先往回缩，再往右弯；红球往左。'),
          coach: L(
            '1. Mirror of low + right: white screws back, bends right, red gets thrown left.\n' +
            '2. Route: back-right circle — next ball behind and right, this one. Hardest of the four; draw and side both eat the white\'s energy, so firm and cue level.\n' +
            '3. Slow shot with too much side and the white swerves. Firm stroke, one to one-and-a-half tips.',
            '1. 低杆右塞的镜像：白球缩回来，往右弯，红球被甩向左。\n' +
            '2. 线路：后偏右的圈——下一颗在后方偏右就它。四种里最难：低杆和侧塞都在抢白球的能量，发力、杆放平。\n' +
            '3. 慢球塞多了白球会走弧线。发力打，一到一点五个皮头。'),
          demo: { angle: 0, power: 18, spinX: -0.6, spinY: -0.6 },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE - 150, y: C.CY2 },
              balls: [{ label: 'red', x: C.CX_TABLE + 50, y: C.CY2 }],
              aimAngle: 0,
              power: 18, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 2,
              zone: { x: C.CX_TABLE - 23, y: C.CY2 + 34, r: 35 },
            };
          },
          check: function (ctx) {
            if (ctx.firstContact === 'red' && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('Draw + left: white screwed back and bent right. Back-right route.',
                '低杆左塞：白球缩回来还往右弯。后右线路。') };
            }
            return { pass: false, msg: L('Deeper draw, more left side. Get the white into the back-right circle.',
              '低杆再深点，左塞再多点。把白球送进后偏右的圈。') };
          },
        },
      ],
    },

    {
      id: 'position',
      icon: '2',
      title: L('Position play', '两球叫位'),
      intro: L('You play position one shot early. Pot what is in front of you, but leave the white on an angle that makes the next one easy.',
        '叫位得提前一杆想。把眼前这颗打进，同时把白球留在下一颗球顺手的角度上。'),
      steps: [
        {
          title: L('Red → black', '打红叫黑'),
          goal: L('Pot the red, white in the circle by the black', '红球进袋，白球停到黑球旁边的圈里'),
          focus: L('Pot for the next ball, not for the pocket.', '为下一杆打，不是为这个袋打。'),
          tip: L('Read the pot first, then pick spin for the white. The demo uses a touch of left side; watch where the white ends up.',
            '先看进球线，再给白球挑塞。演示用了点左塞，看白球撞完往哪走。'),
          coach: L(
            '1. Read the pot first: ghost ball, pocket, line. Then choose spin for where the white goes, not for the pot.\n' +
            '2. The demo uses a touch of left side to hold the white on the black side. Side also squirts the white off the tip, so allow for it.\n' +
            '3. The white leaves along the tangent, then the spin bends it. Finishing in the circle is the shot; potting the red is just the start. Leave the black a natural angle and the next one is easy.',
            '1. 先看进球线：假想球、袋口、瞄准线。然后按白球要去的方向选塞，不是按进球选塞。\n' +
            '2. 演示用一点左塞，把白球压在黑球那一侧。侧塞也会让白球往皮头反方向偏，要留修正。\n' +
            '3. 白球先沿切线走，再被塞带弯。停进圈才算打完这杆，红球进袋只是开头。黑球留个自然角，下一杆就轻松。'),
          demo: function (C) {
            const cue = { x: C.CX_TABLE + 142, y: C.CY2 + 82 };
            const red = { x: C.CX_TABLE + 292, y: C.CY2 - 68 };
            return {
              angle: aimAtPocket(cue, red, { x: C.R, y: C.T }, 0),
              power: 16, spinX: -0.2, spinY: 0,
            };
          },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE + 142, y: C.CY2 + 82 },
              balls: [
                { label: 'red', x: C.CX_TABLE + 292, y: C.CY2 - 68 },
                { label: 'black', x: C.CX_TABLE + 322, y: C.CY2 - 138 },
              ],
              aimAngle: aimAtPocket(
                { x: C.CX_TABLE + 142, y: C.CY2 + 82 },
                { x: C.CX_TABLE + 292, y: C.CY2 - 68 },
                { x: C.R, y: C.T }, 0),
              power: 16, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 3,
              zone: { x: C.CX_TABLE + 301, y: C.CY2 - 154, r: 55 },
            };
          },
          check: function (ctx) {
            const blackOn = ctx.balls.some(b => b.label === 'black' && b.isOnTable());
            if (potted(ctx, 'red') && blackOn && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('Red potted, white on the black. That is position.',
                '红球进了，白球也到黑球边上。这就叫叫位。') };
            }
            return { pass: false, msg: L('Pot the red, then left side brings the white into the circle.',
              '先把红球打进，再用左塞把白球送进圈。') };
          },
        },
        {
          title: L('Black → red', '打黑叫红'),
          goal: L('Pot the black, white in the circle by the red', '黑球进袋，白球停到红球旁边的圈里'),
          focus: L('Same idea, other way round.', '一个道理，方向反过来。'),
          tip: L('Black scores, but the red keeps the break alive. Pot the black, leave the white by the red.',
            '黑球值钱，但下一颗红球才让单杆继续。黑球打进，白球留红球边上。'),
          coach: L(
            '1. Potting a ball and playing position are two separate jobs. Black goes in clean; the white goes to the red.\n' +
            '2. Same touch of left side holds the white on the red side. Longer pot, so watch the squirt.\n' +
            '3. Do not smash the black. The white runs past the red and you are rescuing the next shot. Smooth pace, finish the stroke.',
            '1. 把球打进和叫位是两件事。黑球干净落袋，白球去红球那边。\n' +
            '2. 同样一点左塞，让白球停在红球这侧。距离长，偏杆要看住。\n' +
            '3. 别对黑球下死力。白球冲过红球，下一杆就变成救球了。力度放顺，杆送完。'),
          demo: function (C) {
            const cue = { x: C.CX_TABLE + 142, y: C.CY2 + 82 };
            const black = { x: C.CX_TABLE + 292, y: C.CY2 - 68 };
            return {
              angle: aimAtPocket(cue, black, { x: C.R, y: C.T }, 0),
              power: 16, spinX: -0.2, spinY: 0,
            };
          },
          setup: function (C) {
            return {
              cue: { x: C.CX_TABLE + 142, y: C.CY2 + 82 },
              balls: [
                { label: 'black', x: C.CX_TABLE + 292, y: C.CY2 - 68 },
                { label: 'red', x: C.CX_TABLE + 322, y: C.CY2 - 138 },
              ],
              aimAngle: aimAtPocket(
                { x: C.CX_TABLE + 142, y: C.CY2 + 82 },
                { x: C.CX_TABLE + 292, y: C.CY2 - 68 },
                { x: C.R, y: C.T }, 0),
              power: 16, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 3,
              zone: { x: C.CX_TABLE + 301, y: C.CY2 - 154, r: 55 },
            };
          },
          check: function (ctx) {
            const redOn = ctx.balls.some(b => b.label === 'red' && b.isOnTable());
            if (potted(ctx, 'black') && redOn && near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
              return { pass: true, msg: L('Black potted, white on the red. Break keeps going.',
                '黑球进了，白球也到红球边上。单杆还能续。') };
            }
            return { pass: false, msg: L('Pot the black, then left side brings the white to the red.',
              '先把黑球打进，再用左塞把白球送到红球边上。') };
          },
        },
        {
          title: L('Pot black, split the pack', '打黑拆球堆'),
          goal: L('Pot the black, move at least two reds', '黑球进袋，撞动至少两颗红球'),
          focus: L('Deep screw: black in, then dive into the pack.', '强低杆：黑球进袋，白球钻进堆里。'),
          tip: L('Practice setup: straight black into the top middle, deep screw brings the white back through the reds. Watch the demo.',
            '练习摆法：黑球直进上中袋，强低杆把白球从红球堆里拉回来。先看演示。'),
          coach: L(
            '1. The pack sits right behind the white here, so the geometry is real: straight black, deep screw, white comes back through the reds.\n' +
            '2. Low contact, accelerate, cue level. Black drops; the white has to come back through the pack, not stop in front of it.\n' +
            '3. Match angles are never this clean. Same rule: split only when you can reach the pack with controlled screw. Otherwise take position off the black and keep the break going.',
            '1. 这摆法把球堆放在白球正后方，几何是真的：黑球直进，强低杆，白球从红球中间穿回来。\n' +
            '2. 打低点，加速，杆放平。黑球落袋，白球必须穿进球堆，不能停在堆前面。\n' +
            '3. 实战哪有这么正的角。原则一样：低杆能控住、够得到球堆才拆；够不到就老实叫位，保住单杆。'),
          demo: { angle: -Math.PI / 2, power: 22, spinX: 0, spinY: -0.75 },
          setup: function (C) {
            const cx = C.CX_TABLE, cy = C.CY2;
            return {
              cue: { x: cx, y: cy + 82 },
              balls: [
                { label: 'black', x: cx, y: cy - 68 },
                { label: 'red', x: cx, y: cy + 177 },
                { label: 'red', x: cx - 12, y: cy + 197 },
                { label: 'red', x: cx + 12, y: cy + 197 },
                { label: 'red', x: cx - 24, y: cy + 217 },
                { label: 'red', x: cx, y: cy + 217 },
                { label: 'red', x: cx + 24, y: cy + 217 },
              ],
              aimAngle: -Math.PI / 2,
              power: 22, spinX: 0, spinY: 0, pitchDeg: 0,
              guideMode: 3,
              zone: { x: cx, y: cy + 197, r: 82 },
            };
          },
          check: function (ctx) {
            if (potted(ctx, 'black') && moved(ctx, 'red', 12) >= 2 && !ctx.cue.potted) {
              return { pass: true, msg: L('Black potted, pack open. That is a split.',
                '黑球进了，球堆也开了。这就叫拆球堆。') };
            }
            return { pass: false, msg: L('Pot the black, then deep screw sends the white back through the pack.',
              '先把黑球打进，再用强低杆把白球从球堆里穿回来。') };
          },
        },
      ],
    },

    {
      id: 'cushion',
      icon: '3',
      title: L('Side spin and the cushion', '库边加塞'),
      intro: L('Side is named after the first cushion it hits. Running side opens the rebound and keeps speed; check side tightens the angle and kills it.',
        '侧塞按撞的第一条库来叫。顺塞把反弹角打开、还留着速度；反塞把角度收小、速度也吃掉。'),
      steps: [{
        title: L('Bend it off the rail', '用塞改反弹'),
        goal: L('White inside the circle', '白球停进圈里'),
        focus: L('Running side opens it, check side closes it.', '顺塞开角，反塞收角。'),
        tip: L('Aim up-right at about 45°. Demo uses running side; watch the rebound open up.',
          '朝右上大概 45° 瞄。演示用顺塞，看反弹角怎么打开。'),
        coach: L(
          '1. Name the side by the first cushion: cushion on your left, right side is running; cushion on your right, left side is running. Running lengthens the angle and keeps speed; check shortens it and kills speed.\n' +
          '2. One or two tips, not the edge of the ball. Side also squirts the white off the tip and swerves it; allow for both.\n' +
          '3. Side on every shot is a habit, not a plan. Long pots want centre; save side for position, cushions and escapes.',
          '1. 按第一条库来叫：库在你左边，右塞就是顺塞；库在右边，左塞就是顺塞。顺塞放大角度、留速度；反塞收角度、吃速度。\n' +
          '2. 一到两个皮头，别蹭球边。侧塞还会偏杆（白球往皮头反方向飘）和走弧线，两样都要留修正。\n' +
          '3. 每杆都加塞是习惯不是计划。长台用中心球，侧塞留着走位、玩库和解球。'),
        demo: { angle: -Math.PI / 4, power: 14, spinX: 0.5, spinY: 0 },
        setup: function (C) {
          return {
            cue: { x: C.CX_TABLE - 308, y: C.CY2 + 132 },
            balls: [],
            aimAngle: -Math.PI / 4,
            power: 14, spinX: 0, spinY: 0, pitchDeg: 0,
            guideMode: 3,
            zone: { x: C.CX_TABLE + 221, y: C.T + 48, r: 40 },
          };
        },
        check: function (ctx) {
          if (near(ctx.cue, ctx.zone) && !ctx.cue.potted) {
            return { pass: true, msg: L('That is side spin. Cushion bent the angle, white found the circle.',
              '这就是侧塞。库边把角度改了，白球进圈了。') };
          }
          return { pass: false, msg: L('Missed the circle. Medium running side, keep the pace calm.',
            '没进圈。中等顺塞，力度别太猛。') };
        },
      }],
    },

    {
      id: 'breakoff',
      icon: '4',
      title: L('The break-off', '开球'),
      intro: L('The break is a safety shot. Thin the outside red, hit it firm, get the white back to baulk.',
        '开球是防守杆。薄薄碰最外面那颗红球，力度给够，白球回开球区。'),
      steps: [{
        title: L('Open the pack', '打开红球堆'),
        goal: L('Hit the pack first, move at least three reds', '先碰到红球堆，撞动至少三颗红球'),
        focus: L('Thin on the outside, white back home.', '外侧薄碰，白球回家。'),
        tip: L('Aim at the outside edge, not the middle. Firm, a little side, bring the white back.',
          '瞄球堆外沿，别打中间。发力，带点塞，把白球送回来。'),
        coach: L(
          '1. Outside edge of the pack, not the middle. A thin contact nudges the pack and sends the white back up the table.\n' +
          '2. Firm, accelerating stroke with a little side. The side helps the white come off the cushion and head for baulk.\n' +
          '3. You want to finish behind the baulk line with nothing on. Spreading the pack and leaving a pot is a bad break. Safety first.',
          '1. 瞄球堆外沿，不打中间。薄碰只轻轻撞动球堆，白球顺着回台面上方。\n' +
          '2. 有力、加速的出杆，带一点塞。塞能帮白球撞库以后往开球区走。\n' +
          '3. 目标是停在开球线后面，不给对手留球。球堆散了还漏一颗，就是烂开球——先想着防守。'),
        demo: { angle: -0.02501315078939266, power: 30, spinX: -0.4, spinY: 0.35 },
        setup: function (C) {
          return {
            cue: { x: C.CUE_START.x, y: C.CUE_START.y },
            balls: standardRack(C),
            aimAngle: -0.02501315078939266,
            power: 30, spinX: 0, spinY: 0, pitchDeg: 0,
            guideMode: 3,
            zone: { x: C.PINK_X + C.BALL_D * 2, y: C.CY2, r: 80 },
          };
        },
        check: function (ctx) {
          if (ctx.firstContact === 'red' && moved(ctx, 'red', 10) >= 3 && !ctx.cue.potted) {
            return { pass: true, msg: L('Good break. Pack is open and the white is safe.',
              '不错。球堆开了，白球也安全。') };
          }
          return { pass: false, msg: L('Hit the reds first and spread them. Thin contact, firm pace.',
            '先碰到红球，把堆撞开。薄碰，发力。') };
        },
      }],
    },
  ];

  SNK.tutorial = {
    lessons: LESSONS,
    byId: function (id) {
      for (let i = 0; i < LESSONS.length; i++) if (LESSONS[i].id === id) return LESSONS[i];
      return null;
    },
    txt: txt,
  };
})(window.SNK = window.SNK || {});
