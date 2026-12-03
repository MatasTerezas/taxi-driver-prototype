# DESIGN — Taxi Driver: core-loop prototype

> v0.2 · 2026-12-03 · **approved**, except the objective list (§9), which the user is still reviewing. Decisions: §15; changes: Changelog.
> Every number below is a starting value for tuning (it will live in config files), not a promise.

## 1. What the brief asks, and how this design answers it

| Scoring area (weight) | Design answer |
|---|---|
| Feel (35%) | Build and tune the car before anything else: arcade controller, strong juice, free roam always available. If driving around an empty town isn't fun, nothing else matters. |
| Intro & objectives (25%) | A ~50 s scripted intro with first input at ~4 s. 10 objectives of 30–90 s, built as data on top of one ride system. Lengths are **measured in-game**, not guessed (§11). |
| Core loop (20%) | Enter/exit, a ride, a tip and a purchase all happen within the first ~3 minutes. |
| Stability (10%) | No hard fail states, a reset for every situation, and a perf budget checked on a real phone (§10, §12). |
| AI workflow (10%) | Claude Code with `CLAUDE.md`, handoffs and a prompt log; Blender MCP for assets. |

**Decision rule (user, 2026-12-03):**

- **Open choices:** pick what makes the game better while still meeting every requirement in the brief exactly.
- **Extras beyond the brief:** only after the core loop is polished and the performance budget (§12) holds.
- **Priorities:** protect Feel (35%) and Intro/objectives (25%) first.

Notes on the brief:

- **Objective count:** R4 says "5–10 objectives", but §4 says "10 objectives … about 10–15 min in total". We build **10**.
- **Tips and spending:** neither appears in R1/R2, only in the scoring table. They are scored, so both are core.
- **Effort:** the expected effort is ~8 hours. So every objective reuses one ride system with different parameters (§9), and §14 says what gets cut first.

## 2. Tech stack

**Approved 2026-12-03: Three.js + Vite**, with these specifics:

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Catches mistakes in AI-written code at build time; costs nothing with Vite. |
| Rendering | three.js `WebGLRenderer` (WebGL2) | Small, mature, best glTF support. `WebGPURenderer` still varies more across mid-range Android/iOS, which isn't worth the risk in a prototype. |
| Build / dev | Vite; `vite --host` to test on a phone over Wi-Fi | Instant reload, and real-device testing from day one. |
| Car & collisions | Custom arcade controller on the XZ plane; circle-vs-box collisions against the city grid. **No physics engine.** | "Arcade, not sim": we tune grip, drift and bounce directly instead of fighting a vehicle sim. The car can't flip, tunnel, or get stuck in ways a physics engine invents. Saves ~1–2 MB of wasm. Rapier stays a fallback if props ever need real tumbling. |
| UI / HUD | Plain DOM + CSS over the canvas | Sharp text at any pixel ratio, easy safe-area handling, no framework overhead (no React). |
| Input | Own Pointer Events joystick + keyboard fallback | ~100 lines. We need a custom feel (floating origin, dead zone, curves) that libraries make awkward. |
| Audio | Thin Web Audio wrapper (no library) | The engine loop needs smooth `playbackRate` changes. The iOS unlock is a few lines. One less dependency. |
| Assets | `.glb`, one shared palette texture, optimized with `gltf-transform` (meshopt + quantize) | Few materials mean few draw calls; the meshopt decoder is small and fast. |
| Tuning | `lil-gui` behind `?debug`, loaded via dynamic import | Tune the car's feel live on the phone; not in the normal bundle. |
| Tests | Vitest for pure logic (tips, economy, objective state machine, route finder) | Fast. The 3D/feel parts are checked by playing on a device. |
| Hosting | GitHub Pages via GitHub Actions | The deliverable is a Git link. A playable URL in the README lets reviewers open it on a phone in one tap. |

Considered and rejected:

- **Babylon.js:** more built in (physics, inspector, GUI), but a heavier bundle, and we need none of the extras.
- **PlayCanvas:** excellent mobile performance, but its strength is the browser editor. That fits a text-first Claude Code workflow worse.
- **Godot 4 / Unity web export:** strong engines, but several MB of engine runtime must download and compile before the first frame. That hurts the "first input within 15 s" rule, and mobile browsers aren't their main target.

## 3. Core loop

```
   WALK ──stand next to cab (ring fills)──▶ DRIVE & SEARCH (hail icons, edge arrows)
    ▲                                              │  stop next to a passenger
    │ exit when stopped                            ▼
    │                                      RIDE (route line, live tip meter)
    │                                              │  stop in the drop-off zone
    │                                              ▼
    └───── DRIVE BETTER ◀── SPEND at garage ◀── CASH + TIP (coin burst)
```

- **Earn:** a fare (based on distance) plus a tip (based on how you drove, which differs per passenger type).
- **Spend:** upgrades you can feel immediately (speed, grip/drift), plus cosmetic paint.
- **Master:** better driving earns bigger tips, which buy upgrades, which make driving more fun.

## 4. Controls (portrait, one thumb)

One control for everything: a **floating joystick**. Touch anywhere in the lower ~70% of the screen (except the button area at the bottom right) and the stick appears under your thumb.
Two buttons add depth without being required: **Brake** (handbrake) and **Exit**.

| Situation | Input | Result |
|---|---|---|
| On foot | Drag | Walk/run toward the drag direction (screen-relative). Speed follows how far you drag. |
| Get in (R1) | Stand within ~2 m of the cab door | A ring around the door fills in ~0.7 s, then you hop in automatically. Walking away drains the ring fast. No button. |
| Driving | Drag | The car turns toward the drag direction (screen-relative; the camera never rotates) and accelerates by drag distance. "Point where you want to go." |
| Sharp turn at speed | Drag far to the side or back | Automatic drift: tire marks, smoke, a small boost when it ends. Easy to trigger, rewarding to chain. This is the "fun to master" layer. |
| Handbrake (skill) | Hold the **Brake** button (bottom right, ≥ 72 px, shown only while driving) | **While turning:** rear grip drops, so drifts start at lower speed, run tighter and last longer, and a longer handbrake drift earns a bigger boost. **Going straight:** a hard stop in ~0.3 s. Optional: casual players never need it, because letting go already brakes. |
| Stop | Let go | A strong arcade brake: ~0.6 s from cruising speed to standstill. Stopping is how you pick up and drop off. |
| Reverse | Drag opposite the car's facing while slow or blocked | Reverses, so three-point turns are never needed. |
| Exit (R1) | **Exit** button, shown only when stopped. It sits above the Brake button and appears 0.3 s after the cab stops, so a brake tap can't turn into an accidental exit. | The driver steps out next to the door. Allowed with a passenger aboard: they wait, and the tip drains. |
| Pick up (R2) | Stop within ~6 m of a waving passenger | The passenger walks over and gets in (~0.8 s). Driving off cancels boarding cleanly. |
| Drop off (R2) | Stop inside the glowing zone | Cash and tip pay out. |
| Shop | Stop on the garage pad | The shop panel opens; driving off closes it. |

- **Keyboard (required, for desktop reviewers):**
  - **WASD / arrow keys** act as the joystick and are screen-relative, like touch: 8 directions, smoothed so diagonals don't snap. Releasing all keys brakes, like letting go on touch.
  - **Space** = handbrake. **E** = exit (when stopped). **Esc / P** = pause. **Enter** = confirm in the shop and menus.
  - **Getting in works as on touch:** stand next to the cab while the ring fills. There is no enter key, because R1 asks for the progress cue.
  - Mouse drag also works as the joystick.
  - The game shows a centered 9:16 frame. Hints show key icons when the last input came from the keyboard.
- **Landscape on a phone:** a "rotate your phone" overlay appears and the game pauses.
- **Touch hygiene:**
  - `touch-action: none`, so the page never pinches, zooms or scrolls.
  - No long-press callout.
  - Safe-area insets are respected.
  - Buttons are ≥ 56 px, in the thumb zone, and clear of the iOS home bar.

## 5. Camera

- **Angle:** a perspective camera with a vertical FOV of ~35°, pitched ~55° down. It gives a cosy "diorama" look.
- **Fixed yaw (north-up):** the camera never rotates, so screen-relative controls always mean the same thing.
- **Width-fitted framing:** every frame, the camera distance is set so a target **horizontal width** of the world is visible:
  - ~14 m on foot
  - 20 → 28 m while driving, widening with speed

  This way every phone aspect ratio sees the same width, and taller phones see more road ahead. (Framing by FOV alone would be far too narrow in portrait.)
- **Look-ahead:** the focus point leads the car by ~0.35 s of its velocity, capped at 7 m, so you see where you're going.
- **Smoothing:**
  - A critically-damped spring, ~0.25 s.
  - Switching between walking and driving blends over ~0.4 s.
- **Shake:** small and short, on impacts and drift-boost kicks. Off when `prefers-reduced-motion` is set.
- **Off-screen targets:** passengers, the destination and the cab (when on foot) show as edge-of-screen arrows with icons.
- **Test:** A/B against an orthographic camera in the first feel build. The switch is a few lines.

## 6. Feel toolkit (R3, 35% of the score)

In order of impact:

1. **Responsive handling:**
   - Reaches ~70% of top speed in ~1 s.
   - Turns fast but eased.
   - Straightens gently on its own.
   - Never twitchy at low speed.
2. **Visual body motion:** the car leans in turns, squats when accelerating and dives when braking. These are springs on the visual mesh only; the simulation is untouched.
3. **Drift:**
   - Tire marks (pooled decals), smoke puffs and a squeal.
   - On exit, a small boost plus a camera zoom kick.
   - Two ways in: an automatic drift on sharp turns (easy to pick up), and the handbrake for controlled, longer drifts with a bigger boost (fun to master).
4. **Soft collisions:**
   - Hitting walls or cars gives a bounce, a "boing" and a small shake. No damage.
   - Cosy props (cones, bins, flower pots) tumble when hit.
5. **Audio:**
   - Engine pitch follows speed.
   - A door thunk and a coin "ka-ching".
   - A light music loop.
   - A horn (*could*).
6. **Rewards:**
   - Coins fly from the passenger into the HUD counter, which rolls up.
   - A "+$5 TIP" pop and a short confetti burst.
7. **Speed sensation:** the camera widens with speed; wind lines appear at top speed; wheels kick up dust.
8. **Haptics:** `navigator.vibrate` on Android for bumps and cash. iOS Safari has no vibration API, so it's skipped there.

## 7. Economy: fares, tips, upgrades

**Fare:** a base amount plus distance along the route, roughly $10–25 per ride at this town's scale.

**Tip:** a live meter in the HUD during the ride. Each passenger type rewards a different driving style:

| Passenger type | Look | Tip rule | First seen |
|---|---|---|---|
| Regular | Casual townsfolk | Starts at +30%; drains slowly after par time | Intro, O1 |
| In a hurry | Suit + briefcase | Starts at +60% and drains fast; bonus under par | O4 |
| Thrill seeker | Sunglasses | Grows with drift time (and near misses, *could*) | O5 |
| Careful | Grandma with a cake | Starts at +60%; each bump or hard brake costs a slice | O6 |
| VIP | Top hat | A mix of all of the above; finale only | O10 |

**Upgrades** are bought at the **garage**, a landmark near the start:

| Upgrade | Effect per level | Draft prices |
|---|---|---|
| Engine | +12% top speed and acceleration | $40 / $80 / $140 |
| Tires | More grip, longer drifts, bigger drift boost | $40 / $80 / $140 |
| Paint & roof sign | Cosmetic (4 colors, 2 signs) | $20 each |

**Pacing check:**

- **By O3:** the player has ~$60 (intro $20 + O1 ~$25 + O2 $15). That buys one Lv1 upgrade.
- **By O7:** they have ~$120. That's a real choice: Lv2 of the same upgrade, or Lv1 of the other plus paint.
- **Safety net:** O3 hands out a "grand opening" coupon, so the first upgrade is always affordable and the player can't get stuck there.

## 8. Intro: the first 60 seconds

**Target:** ~50 s in total, with the first input at ~4 s (the brief allows ≤ 15 s and ≤ 60 s).

- **Loading counts:** the 15 s clock effectively starts when the page opens (see the load budget in §12).
- **It can't run long:** distances are short and the street is fixed, so the intro only overruns if the player stops playing.

| Time | Beat | Player does | Teaches |
|---|---|---|---|
| 0–3 s | The camera glides down over the sunny town to the driver standing by a yellow cab; the title fades in. A tap skips. | Watches | Tone: cosy, bright |
| ~3 s | An animated hand appears: "Drag to walk". Input unlocks. | **First input (~4 s)** | Joystick |
| 4–9 s | Walk ~4 m to the cab. The ring fills and you hop in: door thunk, engine starts, the camera pulls back. | Walks, stands close | R1 enter with progress cue |
| 9–20 s | "Drag to drive." A gentle curve with a trail of coins invites the first turns. | Drives | Steering, speed |
| 20–26 s | A passenger waves at the corner ahead (hail icon). Hint: "Let go to stop". | Releases near them | R2 stop to accept |
| 26–42 s | The route line appears. Drive ~1.5 blocks to the bakery and stop in the glowing zone. | Follows the line | R2 route guidance, drop-off |
| 42–48 s | Coin burst: "+$15 fare, +$5 tip". The money counter appears. | Sees the reward | Cash and tips exist |
| 48–55 s | A card reads "Earn fares. Earn tips. Upgrade your cab." O1 starts. | Taps, or waits 3 s | Sets the goal |

- **Idle hints:**
  - If there's no input by 8 s, the hand hint pulses bigger.
  - If the player stalls at any step, that step's hint repeats every 5 s.
- **No walls of text:** icons, an animated hand, and at most 4 words per hint.

## 9. Objectives (draft: 10, ~10–11 min target)

> **Status:** kept as drafted. The user is reviewing this list separately, so objectives stay data-driven and objective-specific polish waits for confirmation.
> **Proposal for that review:** O5 (Thrill Seeker) introduces the Brake/handbrake button with a one-time hint.

**One shared ride system.** All 10 objectives use it, changing only:

- passenger type
- tip rule
- spawn points
- timer

Only O2 (on foot) and O3/O7 (shop) need extra logic. That keeps the build inside the time budget.

| # | Name | Target (range) | Teaches | Variety hook | Done when |
|---|---|---|---|---|---|
| O1 | **Find a Fare** | 45 s (35–60) | **Searching:** hail icons, edge arrows, choosing a passenger | First free choice; open search | 1 ride delivered |
| O2 | **Lost & Found** | 40 s (30–50) | **Exit when stopped**, walking, getting back in (the ring again) | On-foot segment, no ride | The O1 passenger's forgotten scarf is walked into the car-free park to its owner; you're back in the cab |
| O3 | **First Upgrade** | 45 s (35–55) | **Spending:** drive to the garage, buy Engine Lv1 (coupon), try it on a straight with a speed gate | Shop, then an immediate "feel the difference" moment | Upgrade bought and the speed gate passed |
| O4 | **Late for the Wedding** | 60 s (45–75) | **Tips = speed:** a draining tip meter, par time, shortcuts through an alley/plaza | First time pressure | Delivered (tip scales with time; no fail) |
| O5 | **Thrill Seeker** | 55 s (45–70) | **Drifting** (and the drift boost): the passenger tips per drift second ("Wheee!") | Style/skill; a route full of corners | Delivered |
| O6 | **Handle With Care** | 60 s (45–75) | **Smooth driving:** bumps and hard brakes cost tip; a bit more traffic | Opposite of O4/O5: slow and gentle | Delivered |
| O7 | **Make It Yours** | 40 s (30–50) | **Spending choice:** Engine Lv2, or Tires Lv1 + paint | Agency, self-expression (paint the cab) | Any purchase made |
| O8 | **Rush Hour** | 90 s (fixed) | **Loop efficiency:** chain fares; passengers spawn close; a streak multiplier on tips | Score attack, time-boxed | The 90 s timer ends (goal $60; bonus scales, never fails) |
| O9 | **Carpool** | 75 s (60–90) | **Multi-stop routing:** two friends, two destinations, you pick the order | Planning / decision | Both dropped off |
| O10 | **The Big Fare** | 90 s (75–90) | **Mastery check:** a VIP across town to the harbor at sunset, mixing speed, drift and careful sections | Spectacle: new area, sunset light, finale confetti | Delivered → end-of-shift summary → free roam |

- **Total target:** intro 0:50 + objectives 10:00 = **~10:50**.
  - First-time players run slower, so ~12–13 min is expected, inside the brief's 10–15 min.
- **Pacing shape:**
  1. Hook (intro)
  2. Learn the loop (O1–O3)
  3. Three contrasting tip styles (O4–O6)
  4. A choice (O7)
  5. Intensity (O8)
  6. Thinking (O9)
  7. Climax (O10)
- **Breathers:** the calm objectives (O2, O3, O7) sit between the intense ones.
- **Free roam is never blocked:**
  - Objective markers guide but never lock the player in.
  - After O10, the town stays open with random fares.

## 10. Stability: no stuck states

- **Car:**
  - It moves on yaw only and is kinematic, so it can't flip.
  - Collision push-out runs every step, so it can't pass through walls.
  - The map edges are walls.
- **Stuck detector:** if input is held but the car stays below 0.3 m/s against a collider for 2 s, it nudges into reverse automatically.
- **Pause menu:** **Reset cab** puts the cab on the nearest road tile, facing along the road.
- **On foot:**
  - The cab always has an edge arrow.
  - (*could*) A **Call cab** button brings it to the nearest road when you're more than ~60 m away.
- **Passengers:**
  - An unreachable passenger respawns.
  - Boarding and drop-off cancel cleanly if you drive off mid-animation.
- **Objectives:**
  - No hard fails: timers only change tips, and O8 always ends at 90 s.
  - The first upgrade is guaranteed affordable.
- **Lifecycle:**
  - The game pauses on `visibilitychange`/blur and resumes on tap.
  - Progress saves to `localStorage` after each objective; a reload resumes at the start of the current objective.
  - Resize and orientation changes are handled.
- **Failures:**
  - If an asset fails to load, a **Retry** button appears instead of a blank screen.
  - If audio fails, the game runs silently.

## 11. Measuring lengths (the brief says "measured")

- **Objective timer:** records active play time per objective (paused time excluded), plus time-to-first-input and intro length.
- **`?debug` overlay:**
  - Shows the live objective timer, FPS, frame ms, draw calls and triangles.
  - Has "copy results as JSON" and "skip objective" buttons.
  - Results are stored in `localStorage` per run.
- **`docs/PLAYTEST.md`:**
  - Holds real measurements from **≥ 3 full runs on a phone**.
  - At least one run is by someone who has never seen the game.
- **Tuning rule:** any objective that falls outside 30–90 s gets retuned (distances, par times, spawns) and re-measured.

## 12. Performance budget

**Reference devices:** a mid-range Android (Galaxy A5x / Pixel 6a–7a class) and iPhone 11–13.

**Target:** 60 fps. Logic runs on a fixed 60 Hz step with interpolation, so the feel is identical on 60/90/120 Hz screens.

| Budget | Target | Hard cap |
|---|---|---|
| Frame time (avg / 1% low) | ≤ 16.7 ms / ≥ 50 fps | — |
| Game logic per frame | ≤ 3 ms | 5 ms |
| Draw calls | ≤ 80 | 120 |
| Visible triangles | ≤ 100 k | 150 k |
| Materials (shared) | ≤ 8 | 12 |
| Textures | 1 palette atlas (≤ 1024²) + UI sprites | 32 MB GPU |
| Lights | 1 directional + 1 hemisphere; no dynamic point lights (use emissive/sprites) | — |
| Shadows | 1 map (1024², 512 on low tier) following the camera; only dynamic objects cast; static AO baked into vertex colors | — |
| Pixel ratio | `min(devicePixelRatio, 1.5)`; drops to 1.0 if the average frame is > 18 ms for 2 s | 2.0 |
| Post-processing | None. The look comes from palette, light and fog. | — |
| Particles | Pooled, ≤ 200 alive, 1 draw call per system | — |
| Traffic / pedestrians / waiting passengers | ≤ 10 / ≤ 12 / ≤ 4 | — |
| GC | No per-frame allocations in hot paths; no GC spike > 5 ms | — |
| JS heap / tab memory | ≤ 80 MB / ≤ 200 MB (iOS kills heavy tabs) | — |
| Download before first input | ≤ 3 MB (JS ≤ 300 KB gz, models ≤ 2 MB meshopt) | 5 MB |
| Time to interactive (4G, mid-range) | ≤ 4 s | 8 s (still inside the 15 s first-input rule) |
| Audio | Music lazy-loaded after first input; SFX ≤ 300 KB | — |

**How it's enforced:**

- The `?debug` overlay shows these numbers live.
- Every milestone gets a check on a real phone, with results noted in the handoff.
- One 15-minute continuous session checks for thermal throttling.

## 13. Art direction and assets

- **Look:**
  - Cosy, sunny, low-poly.
  - Warm pastel palette, rounded chunky shapes.
  - Soft light, with linear fog for depth.
  - The yellow cab is the star: slightly toy-like proportions and a readable silhouette.
- **Town:** a compact tile grid (~8×8 blocks) with:
  - downtown
  - a bakery/café street
  - a park (no cars; used in O2)
  - the garage
  - the harbor (finale area)
- **Sources (decided 2026-12-03):**
  - **Blender MCP (hero assets):** the cab, the driver, 4–5 passenger variants (one base plus swaps), and landmarks (garage, bakery, harbor).
  - **CC0-only kits (Kenney, Quaternius) for generic assets:** road tiles (straight, corner, T, cross), 4–5 building types, 2 traffic cars, props (trees, lamps, benches, cones, bins, flower pots).
  - **CC0 only:** no CC-BY or other licenses, even from asset sites that mix licenses. Every pack still gets listed in `docs/CREDITS.md`.
- **Cohesion (one style):**
  - **One shared palette texture:** kit models get re-pointed to our palette in Blender so everything shares one material. Kenney kits usually use a small colormap texture; Quaternius models usually use flat-color materials.
  - **One lighting setup:** the same sun direction, hemisphere colors and fog in Blender's preview and in the game, so assets are judged under the light they ship with.
  - **Common rules:** 1 unit = 1 m, Y-up `.glb`, origin at the base center, consistent roundness/bevels and saturation. Hero assets lead the style, and kit pieces get recolored to match.
- **Pipeline:**
  1. Hero assets are modeled in Blender via Blender MCP. Kit assets are imported into Blender and re-pointed to the palette. Both end up on one shared palette material.
  2. Export `.glb` with transforms applied, Y-up, 1 unit = 1 m.
  3. Run `gltf-transform` (meshopt, quantize, dedup, prune).
  4. Put the result in `public/assets/`.

## 14. Scope: built first, cut first

**Rule:** anything beyond the brief (Should, Could, or new ideas) comes only after the core loop is polished and the performance budget holds. Feel and Intro/objectives are protected first.

- **Must:**
  - Car controller and feel, including drift.
  - Joystick, camera, enter/exit, rides, route guidance.
  - The four tip types used by O1–O9.
  - Garage with 2 upgrades.
  - Intro and 10 objectives.
  - Timers and the debug overlay.
  - No-stuck safety nets.
  - A perf pass on a real phone.
  - The GitHub Pages build.
- **Should:**
  - Drift boost and the VIP passenger.
  - Paint cosmetics.
  - Light traffic and tumbling props.
  - Music and sunset finale lighting.
- **Could:**
  - Horn and near-miss bonus.
  - Call cab.
  - Pedestrians dodging the cab.
  - Haptics.
  - A minimap.

**Order of work:**

1. Greybox town + car feel, tested on a phone.
2. Enter/exit + ride loop.
3. Tips + shop.
4. Intro + objectives + timers.
5. Art pass (Blender MCP).
6. Juice and audio.
7. Perf + stability pass.
8. Playtests and tuning.

## 15. Decisions (resolved 2026-12-03)

1. **Stack (§2):** approved. Three.js + Vite + strict TypeScript, custom arcade controller (no physics engine), DOM HUD, GitHub Pages.
2. **Controls (§4):** approved, with two additions:
   - a Brake/handbrake button for skill depth
   - keyboard support (WASD/arrows) for desktop reviewers
3. **Objectives (§9):** kept as drafted; the user is reviewing them separately.
4. **Assets (§13):**
   - CC0-only kits (Kenney/Quaternius) for generic roads and props.
   - Blender MCP for the cab, characters and landmarks.
   - One shared palette and lighting setup.
5. **Decision rule (§1):** applies to every open choice from now on.

## Changelog

- **v0.2 · 2026-12-03**
  - **This file:** the decisions above.
    - §1 decision rule.
    - §2 approved.
    - §4 Brake/handbrake button, Exit placement and delay, keyboard scheme (no enter key, to keep R1's progress cue).
    - §6 handbrake drift.
    - §9 review status and O5 proposal.
    - §13 asset sources and cohesion rules.
    - §14 extras rule.
  - **`CLAUDE.md`, changed in the same step:**
    - Decision rule added.
    - Effort guidance for the Pro plan (high by default; xhigh only for controller feel, intro design and hard bugs; medium for simple tasks).
    - "Don't comment on context usage."
    - Stack marked approved, with the asset plan.
    - Design gate replaced by "approved except §9".
    - `handoffs/` and `docs/ai-workflow/` marked as gitignored (local only).
    - Structure and status updated.
- **v0.1 · 2026-12-03:** first draft.
