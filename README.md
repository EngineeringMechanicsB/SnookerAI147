# Snooker · AI 147

**English** | [简体中文](README.zh-CN.md)

A pure front-end snooker game. Open `index.html` and play — no build step, no npm
install, no server, no network. three.js is bundled in `vendor/`. Desktop and
mobile share the same page; the layout can be switched from the UI at any time.

![Snooker table](docs/screenshots/desktop.png)

![Gameplay](docs/screenshots/desktop-demo.gif)

## Screenshots

| 3D billiard room | First person |
|---|---|
| ![3D room](docs/screenshots/desktop-3d.png) | ![First person](docs/screenshots/first-person.png) |

| Mobile landscape | Mobile portrait |
|---|---|
| ![Mobile landscape](docs/screenshots/mobile-landscape.png) | ![Mobile portrait](docs/screenshots/mobile-portrait.png) |

3D orbit, no UI:

![3D orbit](docs/screenshots/3d-orbit-demo.gif)

Mobile landscape demo:

![Mobile gameplay](docs/screenshots/mobile-demo.gif)

## Features

- **Full snooker rules** — reds/colours alternating, clearance, respotted black,
  fouls and penalties, break scoring. After a foul while snookered, the incoming
  player may ask the offender to play again from the original position (human:
  choice dialog, AI: probability by difficulty).
- **Real physics** — sliding-to-rolling friction, top/back spin, side spin,
  cushion friction and throw, ball-to-ball throw, and cue-block geometry when
  the cue has to reach over a ball or cushion.
- **AI opponents** — multiple levels plus five real-player profiles. The AI
  searches with the same `stepWorld()` physics as the live game; no result
  cheating. Searches run in a Web Worker pool (`hardwareConcurrency - 1`, max 8).
- **Weighted shot selection** — pot probability, distance, cut angle, spin,
  cue-ball travel, object-ball travel, safety difficulty, shot complexity,
  table openness, and **next-shot quality**. Player profiles use different
  weights (e.g. O'Sullivan prefers high probability and low complexity, Trump
  barely penalises long pots, Higgins/Selby value safety highly).
- **Three-point planner** — click first contact → object-ball target → cue-ball
  target; the game searches aim, power and spin, draws both predicted paths and
  shows power, spin and miss distances. Apply the solution with one click.
- **Tutorial mode** — 4 lesson groups, 15 steps: single-ball spin, two-ball
  position, cushion spin and break-off. Each step has target rings, coach notes,
  an automatic demo and real-physics pass/fail checks.
- **2D / 3D / first-person views** — 3D starts as a top-down orthographic view;
  right-drag or `3D Orbit` enters the perspective camera. `1st Person` puts the
  eye 45 cm behind the cue ball at 1.10 m, pulls back to 75 cm when the rest is
  needed, and rises to 1.80 m after the shot for a manual orbit around the table.
  The room includes a bar, shelves, bottles, lamps, pictures, a clock, a dartboard
  and a working leaderboard.
- **Held-key acceleration** — aim keys start slow and ramp up logarithmically: slow mode 0.01→0.10° per 60 Hz step, normal 0.05→0.25°; `F` toggles the curves.
- **Fade + fan aiming guide** (default) — the cue-ball path fades out after at
  most 2.8 m; the first contacted ball shows a direction fan whose width narrows
  as the ball's resulting speed increases. The older guide modes remain available.
- **Shot animation** — the cue pulls back slowly (450 ms), pauses, then drives forward at a speed based on power.
- **Procedural audio** — jazz BGM, cue/ball/cushion/pocket sounds and room
  ambience are synthesised with Web Audio. No audio files are shipped.
- **Graphics quality** — Auto/Low/Medium/High; Auto picks a preset from CPU and
  memory. Only shadows, pixel ratio and dust are reduced; table and ball geometry
  stay high quality.
- **Saves** — autosave, three manual slots, JSON export/import.
- **Bilingual UI** — English and Chinese, switchable without reloading.
- **Cue-ball placement** — first person: cursor-follow inside the D, keyboard nudging, click/Space to confirm. Mobile: a virtual D-pad appears while placing.
- **Mobile layout** — explicit toggle (desktop: `Mobile layout`, mobile drawer:
  `Desktop layout`) or `index.html?layout=mobile`. No user-agent, pointer or
  touch-capability detection is used.

## Desktop controls

| Action | Input |
|---|---|
| Aim | Move the mouse |
| Lock / unlock aim | Click the table |
| Set power | Drag the power bar |
| Shoot | `Space` or **Shoot** |
| Fine-tune aim | Mouse wheel, `Shift+←/→`, or the arrow buttons |
| Adjust aim | `A`/`D`, `H`/`L`, or `←`/`→` |
| Power up/down | `W`/`S`, `J`/`K`, or `↑`/`↓` |
| Slow precision | `F` toggles normal / slow mode (`Ctrl` also slows on browser-safe keys); holding a direction key accelerates |
| Side spin | `Shift` + horizontal key |
| Top/back spin | `Shift` + vertical key |
| Cue pitch | `Ctrl+Shift+↑/↓` or `Shift+PageUp/PageDown` |
| Reset spin | `X` |
| Cycle aiming guide | `G` |
| 3D orbit camera | `O` |
| Pause | `P` |
| Hide / show UI (and browser fullscreen) | `Esc` |
| First-person view | **1st Person** button; same WASD/HJKL/arrow mapping; `V` toggles shot ↔ observation view; `F` slow mode |
| Place cue ball | In first person the cue ball follows the cursor, clamped to the D; WASD/HJKL/arrows move relative to the current view and suspend cursor follow (mouse resumes after moving 30 px); click/Space confirms |
| Orbit in observation | `A`/`D`, `H`/`L`, or `←`/`→` orbit; `W`/`S`, `J`/`K`, or `↑`/`↓` raise/lower the view; drag also orbits |
| Planner | **Planner** button |
| Tutorial | **Tutorial** button |
| Save / load | **Saves** menu |

## Mobile layout

- **Landscape** — top view (2D or 3D) renders the table only, as before. In
  `3D Orbit` or first person the live room fills the whole screen while the table
  keeps its size and stays centred. The left rail starts as a single vertical column of round
  icon buttons (menu / fullscreen / expand). Expand it for the two round score
  badges (colour = ball on, number = score), break/high and the same buttons.
  The right rail keeps its full size: large spin pad, virtual D-pad and Shoot.
  D-pad left/right aims, up/down sets power, and the centre `Fine` button
  toggles fine mode; the old power slider is gone. Both rails are translucent
  frosted glass over the live room.
- **Portrait** — the table sits in the upper half; round score badges, menu,
  fullscreen, spin pad (150 px), the same D-pad and Shoot are in the lower half.
- A short "landscape recommended" toast appears for two seconds in portrait;
  the aim-lock chip is hidden on mobile.
- **Aim** — drag on the table to aim, release to lock. Tapping while locked
  unlocks. Dragging while locked adjusts and re-locks in one gesture.
- **Pinch zoom** — two-finger zoom/pan, 2D top view only (disabled in 3D,
  spectate and orbit views).
- **Fullscreen** — dedicated button in the left rail / portrait score bar.
- **Layout switch** — desktop: bottom control bar → `Mobile layout`; mobile:
  drawer → `Desktop layout`. Direct link: `index.html?layout=mobile`.

Mobile controls:

| Action | Input |
|---|---|
| Aim | Drag on the table |
| Lock / unlock | Tap the table |
| Power | D-pad ↑ / ↓ |
| Shoot | **Shoot** button |
| Aim (keypad) | D-pad ← / → (hold to accelerate) |
| Fine mode | Centre `Fine` button in the D-pad |
| Spin / pitch | Spin pad on the right rail (landscape) or lower panel (portrait) |
| Menu | `☰` |
| Fullscreen | `⛶` |
| Zoom / pan table | Two fingers (2D only) |

## Run

Double-click `index.html` — `file://` works, including fonts and audio. If you
prefer a local web server:

```bash
python -m http.server 8000
# then open http://localhost:8000/
```

On a phone connected by USB to a PC, `adb reverse tcp:8000 tcp:8000` plus the
command above lets the phone open `http://127.0.0.1:8000/`.

Useful URL parameters:

- `?flat=1` — force the 2D renderer
- `?layout=mobile` — open in the mobile layout
- `?selftest=1` — run the built-in self-test and print results to the console

## Project layout

```
index.html            page shell, HUD, control bar
css/style.css         desktop layout and theme
css/mobile.css        mobile layout (side rails / lower panel)
css/fonts.css         embedded font (base64, works over file://)
js/constants.js       table dimensions, colours, physics constants
js/cueclear.js        cue-block reachable contact area
js/physics.js         ball physics, collisions, cushions, pockets
js/rules.js           snooker rules and fouls
js/sim.js             single-shot simulator (preview / AI / planner)
js/planner.js         three-point planner search
js/ai-style.js        AI feature extraction and player weights
js/ai.js              AI decisions and search entry point
js/ai-pool.js         Web Worker pool for AI search
js/render.js          2D renderer
js/render3d.js        three.js room and table
js/bgm.js             synthesised music, SFX and ambience
js/celebration.js     confetti
js/save.js            save serialisation
js/i18n.js            English/Chinese UI strings
js/chatter.js         player dialogue
js/tutorial.js        tutorial lessons
js/main.js            main loop, input, UI
js/mobile.js          mobile layout switching, drawer, pinch zoom
js/selftest.js        self-test (index.html?selftest=1)
vendor/three.min.js   three.js
docs/                 architecture, physics, AI, UI, testing, release notes
docs/screenshots/     README images
```

## Audio

No audio files are shipped. Everything is generated at runtime with Web Audio:

- BGM: procedural jazz trio, 8-bar loop, swing eighths, walking bass and brushed
  ride.
- SFX: tip, ball-to-ball, cushion and pocket sounds built from noise transients,
  filtered modes and exponential envelopes.
- Ambience: street/room noise with distant horns, sirens and low chatter.

Browsers require one user gesture before audio can start; click anywhere once.

## Documentation

- [docs/](docs/README.md) — architecture, physics/rules, AI search, weighting,
  tutorial/planner, 3D rendering, audio, UI/input, testing, difficulties and
  release/build notes.
- [CHANGELOG.md](CHANGELOG.md) — release history (English).
- [CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md) — release history (Chinese).

## References

- BBC Sport — *Learn to control the cue ball*
- Cornilleau — *Play like a pro: spin techniques and white ball control*
- PJ Nolan / EBSA — *Learn the Science behind the Game*
- Snooker Shorts — *Snooker Check Side & Running Side*
- AimGeometry — *Snooker Side Spin: When to Use Running vs Check Side*
- AllAboutSnooker — training notes on red-to-black, splitting the pack and
  running side back to baulk

## License

MIT. See [LICENSE](LICENSE).
