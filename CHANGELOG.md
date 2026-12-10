# Changelog

[English](CHANGELOG.md) | [简体中文](CHANGELOG.zh-CN.md)

## 2026-12-10 — first-person feel, sound menu, random room

- First person rewritten: after a shot the camera no longer jumps to an orbit
  around the table. It rises in place to 2.00 m over 0.62 s; while balls move
  the position and height stay fixed and only yaw/pitch turn to keep the cue
  ball inside the central 70% of frame; after the balls stop you can look
  around from the same spot, and the next shot eases back behind the cue ball.
- Aim-time look-around: hold the D-pad centre `Fine` on mobile and drag, or
  press `B` on desktop. Yaw and eye height (1.10–2.00 m) change, the shot angle
  does not; releasing springs back. A tap on `Fine` still toggles precision.
- Mobile HUD adds a `1P` quick button; first person confirmed in 8-ball/9-ball.
- Pot drop animation duration follows entry speed (0.16–0.48 s).
- Sound unified into one submenu: HUD “Sound” opens the master tab, the piano
  opens music, the window opens ambience. Separate music/ambience volumes,
  repeat-one / in-order / shuffle, and per-source toggles for city hum, room
  voices, traffic, horns and sirens. Default ambience is 65% of the old level.
- Car horn rebuilt as a dual-tone horn (≈400 + 500 Hz) with harmonics,
  distance low-pass and a slight pitch fall. Piano voice now uses five
  inharmonic partials with independent decays and velocity brightness.
- Click the cue rack to open table setup (snooker / 8-ball / 9-ball + both
  seats); seat choices survive the 8/9-ball reload via localStorage.
- Back-bar shelves re-dealt every game with bottles, glasses, fruit and a few
  fallen bottles, slot-spaced to avoid clipping. Table heights (295–329) and
  chair seat heights (166–214) are random; tabletop props follow the real top.
- Wall art re-dealt every game: 5–9 frames, nine procedural styles (posters,
  newspaper, monochrome photo, cue ad, schedule, Bauhaus, starry night, etc.),
  random frame size and position.
- Sconces get a real short-range PointLight plus a wall glow sprite. Curtains
  moved clear of the window frame; glasses/bottles lifted 0.7 px to stop
  z-fighting flicker.
- BGM expanded to 20 tracks: Satie Gymnopédie No.2/3, Gnossienne No.2/3 and
  Chopin Nocturne Op.9 No.1.
- Tutorial copy rewritten in a pool-hall regular’s voice; menu copy shortened.
- Mobile keeps its layout when switching to 8/9-ball; first person adds a
  “Free 3D view” button and can poke scene props while looking around.
- Ambience page gains a round time knob (clock/sun/half-moon/moon). The music
  page is now a player: track list above, play/mode/volume below, no clipping
  by the close button in landscape.
- Siren restored to a two-tone hi-lo variant; ball impact gets a 3–7 kHz
  contact transient while still scaling with collision speed.
- Ceiling, wall and bar lamps now use downward spot cones with shade caps, so
  light no longer spills onto the ceiling.
- Glasses, bottles, fruit, plates, ashtrays and candles can be clicked to
  wobble; new candles have a flickering flame and a small warm light.
- Mobile first person in non-shot turns restores left/right orbit around the
  table and up/down height control; `Fine` works as a joystick in all FP modes,
  with double the horizontal sensitivity.
- Piano opens music only, window opens ambience only; HUD “Sound” still shows
  all tabs. A persistent mobile `3D` button jumps straight to free view.
- Ball impact is about 25% quieter, with the modal base lowered to
  1.45–1.80 kHz and a 92–420 Hz body layer plus a low-pass thump.
- The camera hides a pendant lamp’s visible parts when it gets within 380 px;
  the spotlight keeps lighting the table.
- Local JS/CSS URLs carry `?v=20261210f` to defeat mobile browser caching.

## 2026-12-09 — room, music and camera pass

- Window rebuilt as a 2×2 frosted-glass mosaic: procedural day/night sky,
  sun/moon/stars, trees, buildings, and slowly moving cars/people/birds.
- Sun shafts now enter as four parallel prisms whose entrance matches each
  window pane (previously an inverted cone). Direction, colour and brightness
  follow the current time-of-day preset.
- Curtains reshaped into a gathered hourglass with fold texture and a tieback;
  added floating dust and coloured bokeh.
- HDR pass: ACES filmic tone mapping, PMREM environment reflections on balls,
  glass and piano lacquer, and above-1.0 emissive lamp bulbs.
- Evening/night car headlights sweep through the window (white / yellow / pale
  blue, left-to-right or right-to-left, slight steering); sirens alternate
  red/blue. Spawned by the ambient car/siren audio events with a 26–60 s
  cooldown.
- The café area is re-dealt every frame: three tables, two or three chairs,
  random orientations, a chance of a toppled chair, glass and bottle fill
  levels, lit/unlit cigars with random burn length, ashtrays, fruit, pasta and
  steak. Fallen bottles are empty. Table positions use zone sampling, spacing
  and slot checks; the same circles feed camera collision.
- New upright piano at real scale (1.5 × 1.2 × 0.6 m). Clicking it opens a
  track-selection menu instead of blindly cycling.
- 15 BGM tracks: 9 complete public-domain pieces (Für Elise, Moonlight Sonata,
  Ode to Joy, Canon in D, Gymnopédie No.1, Chopin Op.9 No.2, Clair de Lune,
  The Entertainer, The Blue Danube), 5 original lounge tracks and the
  procedural jazz trio. One file per track in `js/music/`.
- Wall calendar reads the browser date; clicking the calendar or clock opens a
  local date/time panel. Leaderboard click behaviour unchanged.
- Camera collision sphere: walls, bar, piano and café tables push the camera
  out; the ceiling is intentionally left open for portrait full-screen framing.
- README rewritten with current screenshots; added `docs/ai/` for AI agents and
  maintainers.

## 2026-12-09

- Mobile starts in 3D. Top view (2D/3D) renders the table only; `3D Orbit` and
  first person fill the screen with the live room while the table keeps its size.
  Translucent side rails show the live room in those modes.
- Mobile left rail collapsed by default as one vertical column of round icon
  buttons; expand it for round score badges, break/high and menu/fullscreen.
- Mobile right rail: removed the vertical power slider; a virtual D-pad now
  aims left/right and sets power up/down, with a centre `Fine` toggle.
- First person observation: D-pad orbits and raises/lowers the camera.
- Rest model rebuilt with a long tapered shaft, brass ferrule/butt and an
  X-shaped brass cross-rest head.
- Mobile rails use translucent frosted glass; the portrait hint is a two-second
  "landscape recommended" toast; the aim-lock chip is hidden on mobile.
- Cue stroke animation: 450 ms slow pull-back + 120 ms pause, then a
  power-dependent forward stroke.

## 2026-12-08

- Added a first-person view: eye 45 cm behind the cue ball at 1.10 m; pulls
  back to 75 cm when the rest is used; after the shot the camera rises to
  1.80 m and can be dragged around the table.
- Cue and rest models scaled to real dimensions (cue ≈ 145 cm, rest ≈ 145 cm).
- Mouse/touch aim in first person uses relative movement; click/tap locks the
  aim. After a shot, drag orbits the table and the wheel zooms.
- New default aiming guide: cue-ball path fades out after at most 2.8 m and the
  first contacted ball shows a direction fan whose width narrows with speed.
  The fan is anchored at the contact position and projected on the table plane.
- Unified keys: WASD, HJKL and arrows are equivalent. Aim with horizontal keys, power with vertical keys, `F` toggles slow
  precision, Shift applies spin, Ctrl+Shift+↑/↓ (or Shift+PageUp/PageDown)
  controls cue pitch. Q/E shortcuts removed.
- Held aim keys now accelerate exponentially; slow mode ramps from 0.01 to
  0.10° per 60 Hz step, normal from 0.05 to 0.25° (`F` toggles).
- Cue-ball placement: first-person cursor follow inside the D, WASD/HJKL/
  arrows nudge, click/Space confirms; keyboard/D-pad suspends cursor follow
  relative to the current view (mouse takes over again after 30 px); mobile
  shows a virtual D-pad while placing. Guide lines/fan now render as table-plane
  geometry under the balls.
- First person: V toggles shot view and 1.80 m observation view; in observation
  horizontal keys orbit and vertical keys raise/lower the camera (top view at
  the top).
- Mobile layout: side rails on landscape, lower panel on portrait, large spin
  pad (147/150 px) and a vertical power bar; spin pad no longer jumps on release.
- Explicit desktop/mobile layout switch (no user-agent or pointer detection).

## 2026-11-18

- AI legality guard: `guardDecision()` re-checks every shot with the same physics
  before release; illegal shots are replaced by `fallbackShot()`.
- Forced potting is enabled only in AI-vs-AI games; human-vs-AI no longer shows
  "Must score" prompts.
- New next-shot quality term in AI weighting: `nextQuality` scores the resulting
  position, and all player profiles give it top-tier weight.
- Thinking UI no longer exposes worker counts or internal "must score" state.
- 3D camera enters perspective only via right-drag or `3D Orbit`; idle orbit is
  delayed by 60–90 seconds.
- Graphics quality presets: Auto/Low/Medium/High.
- 100+ and 147 wins trigger confetti and synthesised crowd/brass; no audio files.
- Night window stars; day/night ambience and clickable props in the 3D room.
- Wall leaderboard with name entry, sorting by score then time.
- Chinese localisation extended to player names, AI reasons and option labels.
- `H` / `Esc` now hide the UI and enter browser fullscreen.
- Orthographic top view hides the room; the full room is rendered only in 3D
  orbit.
- Separate BGM on/off switch.
- Fixed first-contact detection for touching balls, preventing repeated fouls
  after being snookered.

## 2026-11-15

- AI shot selection rewritten as feature weighting (`js/ai-style.js`): pot
  probability, distance, cut angle, spin, cue-ball travel, object-ball travel,
  safety difficulty, complexity and table openness.
- Player profiles get their own tactics weights; search still keeps its original
  value ordering and only re-ranks the top candidates.
- Safety shots are compared only when the weighted attack score falls below the
  player's threshold, so easy pots are not traded for long snookers.
- Per-player forced-attack thresholds after consecutive misses (AI-vs-AI only).
- Safety scoring now uses the same weights on the main thread and in workers.
- Headless self-test: claimed vs reproduced AI shots remain 100% consistent.

## 2026-11-14

- Snooker rule: after a foul while snookered, the incoming player may ask the
  offender to replay from the original position.
- Three-point planner added: first contact → object-ball target → cue-ball
  target; searches aim, power and spin and shows predicted paths.
- Chalk cubes appear on the cushion rails and accumulate up to three.
- UI hiding now uses a spring animation with top/bottom handles.
- Pockets slightly tightened; pocket jaws behave more realistically.
- Shot sound rebuilt with real contact-time and broadband characteristics.
- 3D pocket brass follows the rail arcs instead of full rings.
- Lamps sway slightly with occasional gusts; shadows follow the movement.

## 2026-11-08

- Cue-block physics: when the cue has to reach over a ball or cushion, the
  minimum cue elevation is solved geometrically and applied automatically.
- Spin pad shows the minimum elevation; the cue is drawn at the real angle in
  2D and 3D.
- AI safety evaluation now includes cue-block difficulty.
- Tutorial rebuilt into 4 groups and 15 steps with coach notes and demos.
- Cushion collisions now include the torque term from the normal impulse.
- Player chatter cooldowns lengthened.

## 2026-11-01

- Key remap: `W/S` and `↑/↓` set power; `A/D` and `←/→` aim; `Shift` plus those
  keys applies spin; `Q/E` remain side-spin shortcuts.
- Ball-on indicator added for snooker, 8-ball and 9-ball.
- English/Chinese UI switch without reloading; setting stored in `snk.lang`.
- Player chatter system with per-player lines and cooldowns.
- More horn varieties in the street ambience.
- Rectangular ball-return track under the table.
- First-person camera follows the object ball after first contact.
- Fixed statistics on the final shot, keyboard power counting, cue-ball drag
  outside the canvas, and touch placement.

## 2026-10-20

- Cue-ball placement in the D at the start of each frame; click or drag inside
  the D and confirm with `Space`.
- First-person follow camera switches from the cue ball to the first object ball.
- Ball-return track moved fully below the table body with pocket chutes.
- Placement state no longer leaks between breaks, resets and loaded saves.

## 2026-10-18

- AI forced scoring after consecutive misses, including thin cuts, multiple
  powers, spin variants, bank shots and combinations.
- More 3D life: plants, candle flames and smoke, occasional flies, lamp sway.
- All audio moved to runtime synthesis; the `audio/` folder and ~13 MB of files
  were removed.
- Ball collision sound rebuilt with modal synthesis; room reverb added in code.
- 3D cue anti-clipping based on distance to the cushion behind the cue ball.
- Table decoration: brass inlays, diamond sights, pocket rings, nameplate,
  return tracks and ball box.
- Cinematic first-person shot camera with smooth blends and a cooldown.

## 2026-10-17

- Aiming guide records exact cushion/ball/pocket contact points instead of
  coarse samples.
- Audio reworked, then replaced by fully synthesised music and SFX.
- 3D colour management fixed; room rebuilt with two-tone walls, bar, shelves,
  paintings, clock, dartboard, cue rack and neon sign.
- AI search moved into a Web Worker pool with synchronous fallback.
- Pocket capture radius aligned with the drawn pocket; slow balls no longer
  bounce out at the lip.
- Save menu z-index fixed; respotted colours no longer disappear when their spot
  is occupied.
- AI break-off search and negative-play detection added.
- Collision SFX batched perceptually; low-speed cushion bounce fixed.
- Flair escapes added for AI; 3D details, real-time ambience and cue model
  improved.
- AI pacing, player profiles and break-off scoring refined.
