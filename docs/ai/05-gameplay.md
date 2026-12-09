# 05 玩法、物理、规则、AI

这一层不负责画面/声音；改完必须用 `index.html?selftest=1` 或
`tmp/test-*.js` 验证，不能只看画面。

## 1. 常量与几何（`js/constants.js`）

- `W=1416, H=736` 固定画布；斯诺克台 `3569×1778mm`，8/9 球按 8/9ft 缩放。
- `C.SCALE = 1360/3569 ≈ 0.381 px/mm`；`BALL_R`、`TABLE_W/H`、
  `L/R/T/B`、袋口、库边、D 区、开球点都由它推导。
- 物理：`ROLL_DECEL=0.0635`（恒定减速度，不是比例衰减）、
  `BOUNCE=0.82`、`BALL_RESTITUTION=0.94`、`MIN_SPEED=0.06`、
  `MAX_POWER=36`。
- 辅助线：`CUE_GUIDE_MAX=2.8m`、`FAN_HALF_SLOW/FAST`。
- 瞄准加速：`AIM_RAMP_SLOW_MIN/MAX=0.01/0.10`、正常 `0.05/0.25`、
  `AIM_RAMP_TAU=0.9`。

**改物理常数会同时影响玩家、AI、教学判定和规划**——改完跑自检和
`tmp/test-aimramp.js`、`test-fan-final.js`。

## 2. 物理（`js/physics.js`）

`stepWorld()` 是唯一物理入口：

- 球：位置/速度、滑动→滚动摩擦、自旋/侧旋、球球碰撞（含 throw）、
  库边反弹/摩擦、落袋。
- `strike()` 处理皮头击球：力度、加塞、俯仰、后斯诺克架杆夹紧。
- 碰撞事件会收集给 `main.js`（声音/统计）和 `sim.js`（AI 判断）。

**不要**在 `main.js`/`render3d.js` 里另写一套移动/碰撞。

## 3. 规则（`js/rules.js`）

`referee()` 按 `G.gameMode` 分流：

- 斯诺克：红彩交替、彩球复位、犯规罚分、free ball/重解、清台、抢黑。
- 8 球：开球、选组、黑 8、犯规。
- 9 球：最低号先碰、9 号进袋胜。
- `clearance` / `respottedBlack` 是练习/加赛模式。

规则改动优先在 `rules.js` 里加分支；不要改 `physics.js` 来“绕过”规则。

## 4. 模拟与 AI

- `js/sim.js`：`simulate(state, shot)` 克隆球局 → `strike()` →
  跑 `stepWorld()` 到静止 → 返回 `firstContact`、进球、走位、犯规。
  玩家预览、AI、规划、教学全部共用。
- `js/ai.js`：候选枚举（进球线、防守、开球）→ `simulate` → 评分 →
  选杆。`guardDecision()` 出杆前用同一物理再验合法性。
- `js/ai-style.js`：特征（进球率、距离、切角、加塞、母球/目标球行程、
  安全球难度、复杂度、开放度、下一杆质量）和球员画像权重。
- `js/ai-pool.js`：Worker 池，`hardwareConcurrency-1`，最多 8；
  Worker 内加载 `constants, cueclear, physics, rules, sim, ai-style, ai`。

改 AI：
1. 加特征 → `ai-style.js` 的 `features()`/`scorePot()`；
2. 调权重 → `PROFILES`；
3. 改搜索/防守 → `ai.js`；
4. 跑 `tmp/test-ai*.js`、`?selftest=1`，确认没有非法杆/超时。

## 5. 规划与教学

- `js/planner.js`：三点规划的反向搜索（首碰 → 目标球 → 母球），
  返回 aim/power/spin 和预测路径。
- `js/tutorial.js`：4 组 15 步课程数据、摆球、自动演示、通过判定。
- 两者都调 `sim.js`；不要在 UI 层自己算“大概能不能进”。

## 6. 存档（`js/save.js`）

- 自动存档 + 3 个手动槽；JSON 导出/导入。
- `localStorage` key 集中在 `save.js`/`main.js`；`file://` 下某些浏览器
  会禁用，所有读写都 try/catch。
- 存档包含球位、比分、球员、模式、当前玩家等；新增 `G` 字段要同步
  `serialize/deserialize`，否则读档丢失。

## 7. 台词 / 庆祝

- `js/chatter.js`：规则触发的固定台词，有冷却/去重；不是 LLM。
- `js/celebration.js`：147/破百彩纸；和 `bgm.celebrate()` 配合。

## 8. 自检

`js/selftest.js` + `index.html?selftest=1`：

- AI 声称 vs 独立复现（同一物理）。
- 大师连续进攻、决策耗时、防守质量、斯诺克质量。
- 结果打印到控制台；改动物理/规则/AI 后必跑。

## 9. 不变量（改代码前记住）

- 玩家预览、AI、教学、规划必须用同一个 `simulate()`/`stepWorld()`。
- 任何“强制进球/作弊”只能用于 AI 自战，不能对人机对战开放。
- 规则判定只看球局状态，不看渲染。
- 物理步长固定 60Hz；动画速度只改 `G.animSpeed`，不改物理参数。
- 新玩法模式要同时处理：开球、犯规、清台/胜负、存档、UI 选项、i18n。

更细的历史设计见 `docs/02`–`docs/05`、`docs/10`。
