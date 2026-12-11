# DESIGN — Taxi Driver prototype

> v1.7 · 2026-12-11 · **approved in full** (§9 objectives approved after review, with timing-safety changes; §4 fixed-anchor joystick and §6 handling from real-phone feedback; §7 shop as built, reworked to Lv0–5 progression in v0.7, rebased in v0.8; §8 intro and §9 O1–O3 built in v0.9; §9 O4–O10 built in v1.1, details in §9 "Built so far"; v1.2 phase 7 rework from the user's phone run: level tiers, errand stops, steady tip drain, calibrated cake, fair traffic, see §9 "Phase 7"; v1.3 phase 8 fixes: O3 flow, step guidance, routing fix, tip grace, Lv4 in the story, see §9 "Phase 8"; v1.4 phase 9: carpool arrow fix, road edge art, a longer run with real stops, see §9 "Phase 9"; v1.5 phase 9 hero assets: garage, characters, landmarks, traffic cars, see §13). Decisions: §15; changes: Changelog.
> Every number below is a starting value for tuning (it will live in config files), not a promise.

## 1. What the brief asks, and how this design answers it

| Scoring area (weight) | Design answer |
|---|---|
| Feel (35%) | Build and tune the car before anything else: arcade controller, strong juice, free roam always available. If driving around an empty town isn't fun, nothing else matters. |
| Intro & objectives (25%) | A ~45 s scripted intro with first input at ~4 s. 10 objectives of 30–90 s, built as data on top of one ride system, with soft assists at ~75 s and a graceful end at 90 s so even slow players stay in range. Lengths are **measured in-game** and logged, not guessed (§11). |
| Core loop (20%) | Enter/exit, a ride, a tip and a purchase all happen within the first ~3 minutes. |
| Stability (10%) | No hard fail states, a reset for every situation, and a perf budget checked on a real phone (§10, §12). |
| AI workflow (10%) | Claude Code with `CLAUDE.md`, handoffs and a prompt log; Blender MCP for assets. |

**Decision rule (user, 2026-12-03):**

- **Open choices:** pick what makes the game better while still meeting every requirement in the brief exactly.
- **Extras beyond the brief:** only after the core loop is polished and the performance budget (§12) holds.
- **Priorities:** protect Feel (35%) and Intro/objectives (25%) first.

Notes on the brief:

- **Objective count:** R4 allows five to ten objectives, while the brief's intro section asks for ten adding up to about 10–15 minutes. We build **10**.
- **Tips and spending:** neither appears in R1/R2, only in the scoring table. They are scored, so both are core.
- **Effort:** the expected effort is ~8 hours. So every objective reuses one ride system with different parameters (§9), and §14 says what gets cut first.

## 2. Tech stack

**Approved 2026-12-03: Three.js + Vite**, with these specifics:

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Catches mistakes in AI-written code at build time; costs nothing with Vite. |
| Rendering | three.js `WebGLRenderer` (WebGL2) | Small, mature, best glTF support. `WebGPURenderer` still varies more across mid-range Android/iOS, which isn't worth the risk in a prototype. |
| Build / dev | Vite; `vite --host` to test on a phone over Wi-Fi | Instant reload, and real-device testing from day one. |
| Car & collisions | Custom arcade controller on the XZ plane; circle-vs-box collisions against the city grid. **No physics engine.** | Arcade handling (R3): we tune grip, drift and bounce directly instead of fighting a vehicle sim. The car can't flip, tunnel, or get stuck in ways a physics engine invents. Saves ~1–2 MB of wasm. Rapier stays a fallback if props ever need real tumbling. |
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
- **Godot 4 / Unity web export:** strong engines, but several MB of engine runtime must download and compile before the first frame. That hurts the 15 s first-input limit, and mobile browsers aren't their main target.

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

One control for everything: a **fixed-anchor floating joystick** (touch and mouse). Touch anywhere in the lower ~70% of the screen (except the buttons) and the stick appears under your thumb.
Two buttons add depth without being required: **Brake** (handbrake) and **Exit**.

- **Anchor lock:** the base appears where the finger lands and stays there until that finger lifts. The knob follows the finger, clamped to the radius (~70 CSS px); direction and strength come from the knob's offset, with a small dead zone (12% of the radius). A new touch makes a new anchor. *Why:* on a real phone, a base that followed the thumb past the radius let the thumb wander across the screen, out of reach of Brake.
- **Edges:** the anchor is kept ~28 px inside the frame edges, so the base never spawns half off-screen; the knob still starts under the finger.
- **One owner per stick:** the stick is tracked by pointer id. A second finger (on Brake, on Exit or elsewhere) never moves, steals or cancels it. Up, cancel and lost capture release it; so do pause and blur. A stale owner (its up event lost) is dropped on the next touch, so input can't get stuck.
- **Buttons:** Brake and Exit sit above the touch surface, so the stick can't spawn on them. Each has an invisible 8 px hit margin, so a near-miss presses the button instead of spawning the stick.
- Radius, dead zone, knob size and edge margin live in `src/config/input.ts` and the `?debug` panel.

| Situation | Input | Result |
|---|---|---|
| On foot | Drag | Walk/run toward the drag direction (screen-relative). Speed follows how far you drag. |
| Get in (R1) | Stand within ~2 m of the cab door | A ring around the door fills in ~0.7 s, then you hop in automatically. Walking away drains the ring fast. No button. |
| Driving | Drag | The car turns toward the drag direction (screen-relative; the camera never rotates) and accelerates by drag distance. "Point where you want to go." |
| Sharp turn at speed | Drag far to the side or back | Automatic drift: tire marks, smoke, a small boost when it ends. Easy to trigger, rewarding to chain. This is the mastery layer. |
| Handbrake (skill) | Hold the **Brake** button (bottom right, ≥ 72 px, shown only while driving) | **While turning:** rear grip drops, so drifts start at lower speed, run tighter and last longer, and a longer handbrake drift earns a bigger boost. **Going straight:** a hard stop in under 0.5 s from top speed at any level. Optional: casual players never need it, because letting go already brakes. |
| Stop | Let go | A strong arcade brake. From top speed: ~0.52 s / ~3.7 m at Lv0 (14.9 m/s), ~0.73 s / ~9.4 m at Engine Lv5 (26.5 m/s). Engine levels strengthen the brakes. Stopping is how you pick up and drop off. |
| Reverse | Drag opposite the car's facing while slow or blocked | Reverses, so three-point turns are never needed. Reverse tops out at 45% of the current forward top speed (24 km/h at Lv0, 43 km/h at Engine Lv5) and uses the same acceleration, so Turbo quickens it too. |
| Exit (R1) | **Exit** button, shown only when stopped. It sits above the Brake button and appears 0.3 s after the cab stops, so a brake tap can't turn into an accidental exit. | The driver steps out next to the door. Allowed with a passenger aboard: they wait, and the tip drains. |
| Pick up (R2) | Stop within ~8 m of a waving passenger (a ground ring shows the radius and lights up when you're inside) | The passenger walks over and gets in (0.5–1.2 s, by distance). Driving off or getting out cancels boarding cleanly; they walk back and keep waving. 8 m, not 6, because a release from the Engine Lv5 top speed rolls ~9.4 m. Release window at top speed: ~0.96 s at Lv0, > 0.5 s at Lv5 (tested at every level). |
| Drop off (R2) | Stop inside the glowing zone | Cash and tip pay out. |
| Shop | Stop on the garage pad (0.25 s) | The shop panel opens over the upper half of the screen (not modal) and the camera looks ~12 m ahead, so the cab shows below it and the new paint is seen. Driving off (> 1.5 m/s), getting out or leaving the pad closes it; so do ✕ and Esc. After ✕/Esc it stays shut until the cab moves, so it doesn't pop straight back up. |

- **Keyboard (required, for desktop reviewers):**
  - **WASD / arrow keys** act as the joystick and are screen-relative, like touch: 8 directions, smoothed so diagonals don't snap. Releasing all keys brakes, like letting go on touch.
  - **Space** = handbrake. **E** = exit (when stopped). **Esc / P** = pause. **Enter** = confirm in the shop and menus.
  - **Shop:** **Tab / Shift+Tab** or **1–8** select (focus starts on the cheapest next upgrade), **Enter** buys, **Esc** closes the shop instead of pausing.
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
  - 20 → 28 m while driving, widening with speed up to 26 m/s (≈ the Engine Lv5 top speed). Absolute speed, not a fraction of the cab's top speed: the view you need depends on how fast you really go. So the Lv0 cab (14.9 m/s) sits closer (~24.6 m) and every Engine level visibly widens the view.

  This way every phone aspect ratio sees the same width, and taller phones see more road ahead. (Framing by FOV alone would be far too narrow in portrait.)
- **Look-ahead:** the focus point leads the car by ~0.35 s of its velocity, capped at 9.5 m (≥ 0.35 s at the Engine Lv5 top speed, so the cap only bites during boosts), so you see where you're going.
- **Smoothing:**
  - A critically-damped spring, ~0.25 s.
  - Switching between walking and driving blends over ~0.4 s.
- **Shake:** small and short, on impacts and drift-boost kicks. Off when `prefers-reduced-motion` is set.
- **Off-screen targets:** passengers, the destination, the cab (when on foot) and the garage show as edge-of-screen arrows with icons. The garage arrow is always there but subdued (white, faded) until an upgrade is affordable; then it lights up orange and pulses. Arrows that point the same way would stack, so they are nudged apart along the edge to ≥ 50 px (each still points at its own target; `src/ui/edgeLayout.ts`, tested).
- **Test:** A/B against an orthographic camera in the first feel build. The switch is a few lines.

## 6. Feel toolkit (R3, 35% of the score)

In order of impact:

1. **Responsive handling:**
   - **Lv0 (phase 5 rebase, user's call: the phase-4 Lv0 started too slowly, 17 km/h after 1 s):** Lv0 is now the old Lv1 on all three upgrades. Top speed 14.9 m/s (54 km/h), accel time constant 1.7 s: 24 km/h after 1 s, 90% of top in 3.9 s. Upgrades grow it to 26.5 m/s and 1.0 s (§7).
   - **Speed-relative values are fractions of the effective top speed** (`*Frac` in `src/config/car.ts`): auto-drift threshold (0.4; 6.0 m/s at Lv0, 10.6 at Lv5), handbrake-drift threshold (0.25), drift boost per second and max (0.138, 0.317 at Lv0). So the auto-drift still triggers on sharp turns at every level, and a drift kicks as hard at Lv0 as at Lv5 relative to the cab. Slip for tire marks/smoke stays absolute (2.2 m/s sideways). Tested at every level.
   - **Lv0 must still feel snappy:** release brake 28.9 m/s² (a 0.52 s stop at Lv0), squat on throttle `pitchPerAccel` 0.012.
   - Turns fast but eased.
   - Straightens gently on its own.
   - Never twitchy at low speed.
2. **Visual body motion:** the car leans in turns, squats when accelerating and dives when braking. These are springs on the visual mesh only; the simulation is untouched.
   - **Wheels never clip (phase 5):** the wheels ride in the body's frame with a visual suspension: each slides along the body's up axis to keep its tyre on the ground. The Blender cab leaves only ~0.03 m above each tyre (measured), so where roll or pitch would push a wheel higher, the body lifts instead: it leans on its outer wheels. Roll and pitch together are scaled down only if the hanging wheel would drop more than 0.3 m; roll alone and pitch alone keep their full range. No model change, no extra triangles. Tested for every roll/pitch up to 1.5× the max (`src/render/carView.test.ts`) and checked in screenshots at max roll, max pitch, both, and hard turns at Engine Lv0–5.
3. **Drift:**
   - Tire marks (pooled decals), smoke puffs and a squeal.
   - On exit, a small boost plus a camera zoom kick.
   - Two ways in: an automatic drift on sharp turns (for newcomers), and the handbrake for controlled, longer drifts with a bigger boost (the skill layer).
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

**Fare:** a base amount plus distance along the route, roughly $10–25 per ride at this town's scale. Built: $6 + $0.05 per metre of road route; free-roam rides are 120–320 m, so $12–22 (values in `src/config/rides.ts`).

**Par time** (used by draining tips) = route length ÷ 8 m/s + 4 s, + 5 s per extra stop (errand or second drop-off; v1.3, was 3). The tip rule is data (`TIP_RULES`): objectives swap it by id.

**Tip:** a live meter in the HUD during the ride. Each passenger type rewards a different driving style.

**Draining tips (v1.3):** the full tip is **held through a grace** of 0.9 × par (`tipHoldFrac`), then drains **linearly to zero over `drainSec`**; the pill turns red only while draining or while the driver is out. Phase 6 held it to par (too forgiving), phase 7 drained from boarding (a full tip was out of reach). A competent driver (1.3 × the fastest bot ride) keeps the full tip on every draining ride: tested on the real sim (`bot.test.ts`).

| Passenger type | Look | Tip rule | First seen |
|---|---|---|---|
| Regular | Casual townsfolk | Starts at +50%; held through the grace, then drains to zero over 25 s (v1.3) | Intro, O1 |
| In a hurry | Groom | Starts at +80%; par at 60% of top speed (v1.3), held through the grace, then zero over 12 s; +20% early bonus | O4 |
| Thrill seeker | Sunglasses | Grows with drift time (and near misses, *could*) | O5 |
| Careful | Grandma with a cake | Starts at +60%; a real bump, a hard stop from speed or a hard swerve costs a slice (v1.2 calibrated) | O6 |
| VIP | Top hat | Speed + style: par at 55% of top speed (v1.3), held through the grace, then zero over 20 s; +15% of the fare per drift second; no cake | O10 |

**Upgrades** are bought at the **garage**, a landmark near the start. Three upgrades, **Lv0–Lv5** each. All values are data in `src/config/shop.ts` (`upgradeTuning`, live in ?debug). The base car (`src/config/car.ts`) is Lv0; every stat has an absolute Lv5 target and moves toward it along `(level / 5)^curve` (1 = equal steps). **Phase 5 rebase:** Lv0 = the old Lv1, Lv5 exactly as before, Lv1–Lv4 in equal steps between (all curves 1; tested).

| Upgrade | Moves | Lv0 → Lv5 (measured in the car sim) | Steps |
|---|---|---|---|
| Engine | Top speed, release brake | 54 → 62 → 70 → 79 → 87 → 95 km/h (14.9 → 26.5 m/s). Brake 28.9 → 36.45 m/s²: stop from top speed 0.52 s / 3.7 m → 0.73 s / 9.4 m. | Equal, ~8.4 km/h each |
| Turbo | Accel time constant (forward and reverse) | 1.7 → 1.56 → 1.42 → 1.28 → 1.14 → 1.0 s: full speed (90%) in 3.9 → 3.6 → 3.3 → 2.9 → 2.6 → 2.3 s; after 1 s 24 → 34 km/h (Engine Lv0) | Equal, 0.32 s each |
| Tires | Grip, yaw limits (fast and slow), drift boost | Grip 13.1 → 18.7, yaw 2.85 → 3.75 / 3.63 → 4.25 rad/s, boost ×1.48. At 23 m/s, Lv5 Tires corner in ≤ 8.8 m (old phase-3 Lv2). | Equal |
| Paint | 4 colours besides Taxi Yellow; owned colours switch for free | — | — |

- **Name:** "Turbo" for acceleration. Short, known from games, and the panel's headline says what it does ("Quicker off the line"). "Acceleration" is clearer but too long for the row; "Pickup" would clash with picking up passengers.
- **Measured per level (car sim; all three upgrades at the same level, except Top/Stop/Release by Engine alone and Full speed by Turbo alone):**

  | Lv | Top | Stop from top | Release window | Full speed (90%) | Reverse top | Auto-drift from | Camera width at top | 90° corner at own top |
  |---|---|---|---|---|---|---|---|---|
  | 0 | 54 km/h | 0.52 s / 3.7 m | 0.96 s | 3.9 s | 24 km/h | 6.0 m/s | 24.6 m | 6.7 m |
  | 1 | 62 | 0.57 s / 4.7 m | 0.83 s | 3.6 s | 28 | 6.9 | 25.3 | 7.3 |
  | 2 | 70 | 0.62 s / 5.8 m | 0.73 s | 3.3 s | 32 | 7.8 | 26.0 | 8.1 |
  | 3 | 79 | 0.67 s / 7.0 m | 0.65 s | 2.9 s | 35 | 8.7 | 26.7 | 8.8 |
  | 4 | 87 | 0.70 s / 8.2 m | 0.59 s | 2.6 s | 39 | 9.7 | 27.4 | 9.4 |
  | 5 | 95 | 0.73 s / 9.4 m | 0.54 s | 2.3 s | 43 | 10.6 | 28.0 | 9.9 |

- **Felt, not just a number (Vitest):** every Engine level adds ≥ 8 km/h; every Turbo level reaches full speed ≥ 0.25 s sooner; every Tires level corners tighter at the cab's own top speed (Engine Lv0, 3 and 5). The panel shows "now → next" numbers from the live tuning: top km/h, seconds to full speed, % tighter turns (simulated with the real controller) and drift boost.
- **Panel:** each row shows its level as pips (●●●○○ out of 5), MAX when done.
- **v1.3 (phase 8): Lv4 in the story.** Tiers: closed until O3, Lv1 in O3–O4, Lv2 in O5–O6, Lv3 + paint in O7–O8, **Lv4 in O9–O10**, Lv5 after O10 (the post-game goal). The story bot spends at each objective start and owns Lv4 on all three by the end of O10 on every profile (§9 "Phase 8"); the pacing test checks the same from data. **O3 coupon:** a specific Engine Lv1; while it is unused the shop sells nothing else (`GarageAccess.only`).
- **v1.2 (phase 7): prices $20 / $30 / $35 / $50 / $65** (`priceLv1Rides` 1, `priceGrowth` 1.3), with **level tiers** (§9 "Phase 7"): the garage is closed until O3, Lv1 is the cap in O3–O4, Lv2 in O5–O6, Lv3 + paint in O7–O10, Lv5 in free roam. Each tier is affordable before the next opens (tested); Lv4–Lv5 stay a free-roam goal. The older lines below are history.
- **Prices rise gently, scale from fares:** level n costs `priceLv1Rides × priceGrowth^(n−1)` typical rides (fare at mid ride length + the regular tip's start ≈ $22), rounded to $5. **v1.0 (user, phase 6):** 1.15 rides × 1.15 → **$25 / $30 / $35 / $40 / $45**, the same curve for all three (was $40–60). Paint = 1 ride = $20. Changing the fare formula moves every price with it.
- **Pacing (v1.0 target, locked by tests):** maxing all 15 levels plus one paint costs $545 = **~25 typical rides** (target ~24; all four paints would be ~28). The objectives' own income (their ~12–13 rides, sized from the data, plus coins, the O2 reward and objective bonuses) and the O3 coupon buy **most of the levels** cheapest-first (test range 10–13 of 15), leaving a few for free roam. Lv1 ($25) stays above what the intro can pay (~$21), so O1 runs at Lv0 (its floor relies on it, `objectives.test.ts`).
- **Coupon hook:** `garage.grantCoupon()` makes the next upgrade level free (shown as FREE). O3 will call it; nothing grants it in free roam.
- **Goal visibility:** a top-right pill shows progress to the cheapest next level ("$34 / $40 Engine Lv1"; Engine, Turbo, Tires on a tie). Once it's affordable it turns orange and pulses ("Engine Lv1 ready!"), the garage edge arrow lights up and pulses, and the pad border and the garage sign pulse. Paint is cosmetic, so it isn't a goal. When everything is maxed the pill hides; the garage arrow stays (subdued) because paint still needs the garage.
- **Garage sign:** a camera-facing "GARAGE" board on the garage's front wall, 12 m up, so in portrait it shows over the pad and clear of the bottom buttons. It is fully opaque whenever it's on screen and only fades (to 15%) when the cab or driver is within 9 m of the pad centre, so it never covers the cab or the shop.
- **Purchase moment:** a rising arpeggio, the cab swells and wobbles, sparkle smoke, vibration (Android), the counter rolls down, new paint applies instantly, and a NEW! tag on the changed row. A "can't afford" tap gives a soft bonk and a shake.
- **Save v4 (v1.2):** adds `freePaints` (O7's free colour for a broke player). A v3 save resumed at an objective keeps everything, but levels above that objective's tier cap are refunded at today's prices, so an old save can't break the tiers.
- **Save:** money, rides done, levels, paint and owned colours, coupons and objective progress in `localStorage` (`taxi-save-v1` key, data version 3), validated and clamped on load; blocked storage just means no saving. **Migration:** older saves keep money, rides, paints and coupons and get their upgrade spending refunded at the prices of their time; levels restart at 0, because the old levels meant other handling. v1 (phase 3): $60 + $120 per upgrade. v2 (phase 4): $40 / 60 / 90 / 135 / 200 per level. The ?debug slider store moves to a new key with every rebase (now `taxi-debug-tuning-v3`), so old slider values can't undo it.
- **Par speed 10 → 8 m/s:** par time = route ÷ 8 m/s + 4 s. Set when Lv0 topped out at 12 m/s; kept after the rebase (14.9 m/s), so early rides keep their tip.

**Pacing check (v1.0):**

- **By O3:** the player has at most ~$72 (intro ~$21 + O1 ≤ ~$36 + O2 $15). The coupon makes one level free; the money buys two more.
- **Each objective's `maxLevels`** is test-checked against the most money a player can hold when it starts (every earlier fare at its longest route, the largest tip, rewards and coupons), so the floor tests use levels a player can really have.
- **Safety net:** O3 hands out a "grand opening" coupon, so the first upgrade is always affordable and the player can't get stuck there.

## 8. Intro: the first 60 seconds

**Target:** ~45 s in total, with the first input at ~4 s (the brief allows ≤ 15 s and ≤ 60 s).

- **Loading counts:** the 15 s clock effectively starts when the page opens (see the load budget in §12).
- **It can't run long:** distances are short and the street is fixed, so the intro only overruns if the player stops playing.

| Time | Beat | Player does | Teaches |
|---|---|---|---|
| 0–3 s | The camera glides down over the sunny town to the driver standing by a yellow cab; the title fades in. A tap skips. | Watches | Tone: cosy, bright |
| ~3 s | An animated hand appears: "Drag to walk". Input unlocks. | **First input (~4 s)** | Joystick |
| 4–9 s | Walk ~4 m to the cab. The ring fills and you hop in: door thunk, engine starts, the camera pulls back. | Walks, stands close | R1 enter with progress cue |
| 9–16 s | "Drag to drive." A short gentle curve (~7 s) with a trail of coins invites the first turns. | Drives | Steering, speed |
| 16–21 s | A passenger waves at the corner ahead (hail icon). Hint: "Let go to stop". | Releases near them | R2 pickup by stopping |
| 21–36 s | The route line appears. Drive ~1.5 blocks to the bakery and stop in the glowing zone. | Follows the line | R2 route guidance, drop-off |

> **As built (v0.9, 2026-12-06), retuned for the Lv0 cab (14.9 m/s):** the glide is 2.8 s from a 70 m wide view north of the driver (a tap or any key skips). The passenger waits ~65 m ahead on the cab's own street, with a trail of five $1 coins drifting toward their kerb. The ride is ~110 m by road with two turns (~12 s at the Lv0 cruise speed; human timing pending). The garage goal pill and arrow stay hidden until O1, so the intro shows one idea at a time. A headless bot run unlocked input 4.0–4.3 s after page open (dev server, desktop CPU; a phone check is pending).
| 36–41 s | Coin burst: "+$15 fare, +$5 tip". The money counter appears. | Sees the reward | Cash and tips exist |
| 41–44 s | A card reads "Earn fares. Earn tips. Upgrade your cab." It **auto-advances after 3 s** (a tap skips); O1 starts. | Taps, or waits | Sets the goal |

- **Idle hints:**
  - If there's no input by 8 s, the hand hint pulses bigger.
  - If the player stalls at any step, that step's hint repeats every 5 s.
- **60 s guard (brief's hard cap):** from ~45 s, stalled beats get help: the passenger walks to the cab, and the drop-off zone grows toward the cab. Only a player who stops touching the screen can push the intro past 60 s, and idle time is logged separately (§11).
- **No walls of text:** icons, an animated hand, and at most 4 words per hint.

## 9. Objectives (10, ~11 min target)

> **Status:** approved 2026-12-03 after the user's review (changes: timing safety, O2 on-foot nets, O6 cargo, O7 showcase drive, timing logger). Objective content can now be polished.

**One shared ride system.** All 10 objectives use it, changing only data:

- passenger type
- tip rule
- spawn points
- timer, assist and buzzer settings

Only O2 (on foot) and O3/O7 (shop) need extra logic. That keeps the build inside the time budget.

| # | Name | Target (range) | Teaches | Variety hook | Done when |
|---|---|---|---|---|---|
| O1 | **Find a Fare** | 45 s (35–60) | **Searching:** hail icons, edge arrows, choosing a passenger | First free choice; open search | 1 ride delivered |
| O2 | **Lost & Found** | 40 s (30–50) | **Exit when stopped**, walking, getting back in (the ring again) | On-foot segment, no ride. A **"back to cab" arrow** shows once the scarf is handed over; **Call cab** appears after ~10 s away from the cab | The O1 passenger's forgotten scarf is walked into the car-free park to its owner; you're back in the cab |
| O3 | **First Upgrade** | 45 s (35–55) | **Spending:** a test drive through the gate first (baseline), then the garage opens with a free Engine Lv1, then beat the baseline (v1.3) | Shop, then an immediate "feel the difference" moment | Upgrade bought and the test-drive gate passed |
| O4 | **Late for the Wedding** | 60 s (45–75) | **Tips = speed:** a steadily draining tip meter, par time; a stop at the jeweller for the rings (v1.2) | First time pressure | Delivered (tip scales with time; no fail) |
| O5 | **Thrill Seeker** | 62 s (45–75, v1.4) | **Drifting** (and the drift boost): the passenger tips per drift second ("Wheee!"). A one-time hint introduces the **Brake/handbrake** button. | Style/skill; a route full of corners | Delivered |
| O6 | **Handle With Care** | 62 s (45–75) | **Smooth driving:** bumps and hard brakes cost tip; a bit more traffic; a balloon stop on the way (v1.3) | Opposite of O4/O5: slow and gentle. A **wobbling cake box** on the back seat shows every rough move (see below) | Delivered |
| O7 | **Make It Yours** | 58 s (40–70, v1.2) | **Self-expression:** paint unlocks here; repaint the cab (v1.2: a colour is the goal) | Agency, self-expression (paint the cab), then a short **showcase drive** along the seafront road to a photo spot | Purchase made and showcase drive finished |
| O8 | **Rush Hour** | 90 s (fixed) | **Loop efficiency:** chain fares; passengers spawn close; a streak multiplier on tips | Score attack, time-boxed | The 90 s timer ends (goal $60; bonus scales, never fails) |
| O9 | **Carpool** | 60 s (45–75, v1.2) | **Multi-stop routing:** two friends waiting together, two destinations, you pick the order | Planning / decision | Both dropped off |
| O10 | **The Big Fare** | 70 s (45–90, v1.3) | **Mastery check:** a VIP with two errands (florist, gift shop), then the harbour at sunset; tip for speed and drift style (v1.2) | Spectacle: new area, sunset light, finale confetti | Delivered → end-of-shift summary → free roam |

O10's target moved from 90 s to 75 s, so a first-time player finishes the finale themselves instead of reaching the 90 s buzzer.

### Timing safety: every objective lands in 30–90 s

All timings use **active play time** (paused time excluded, §11). Values live in the objective data, not in code.

- **Soft assist at ~75 s:** a per-objective nudge that makes finishing easier without taking control (table below). It never pays less than normal.
- **Graceful end at 90 s:** the objective completes on its own with a friendly line, never a fail screen:
  - **Ride objectives (O1, O4–O6, O9, O10):** the passenger says "This is close enough!" and steps out at the cab's position. They pay the full fare plus whatever tip is left on the meter.
  - **O8:** the 90 s buzzer is the normal end. A ride in progress at the buzzer **auto-completes with pro-rata pay**: fare × (route distance driven ÷ route length), plus the tip earned so far.
  - **O2:** the scarf owner takes the scarf wherever the player is, and the driver hops into the cab (which pulls up next to them).
  - **O3:** if nothing was bought, the coupon's Engine Lv1 is applied for free; the speed gate counts as passed.
  - **O7:** if nothing was bought, a "Maybe later!" line closes it (the garage stays open in free roam); the showcase drive counts as finished.
- **v1.2: the floor is for a competent player, not a perfect bot:** the fastest possible run × `competentFactor` (1.3, `objectiveTiming`) must be ≥ 30 s (`competentSec` in `src/game/floor.ts`). Phone run 2026-12-07: real players took 1.3–1.5× the modelled fastest time, so sizing for the perfect run padded every ride with checkpoints.
- **30 s floor for every objective (v1.0; O8 is a fixed 90 s):** guaranteed by layout and route sizing, not by waiting. The fastest possible run must take ≥ 30 s. Vitest checks (`src/game/objectives.test.ts`, shared model in `src/game/floor.ts`) compute it from the map and tuning config, so a tuning change can't silently break it; a generic test fails for any objective without a floor model.
  - **Model:** road distance minus one tile (the cab can't cut through blocks, but it can stop anywhere in the end tiles), at the top speed of the best levels a player can have by then from the first metre, plus the launch lag (`accelTau`) per standing start. No cornering loss (at its own top speed the cab turns 90° in ≤ 10 m, so corners are nearly free). Walking is at full run speed in straight lines. Only fixed interaction times count: stop confirm, boarding, exit delay, ring fill, hop-in, shop open delay. A garage stop on the way counts with the best level mix the money can buy after it.
  - **Ride objectives:** sized in fastest seconds (below), so search + boarding + launch + ride + stop ≥ 30 s at any level.
  - **O1 (v1.0):** passengers wait 9–16 s by road away (searching is the lesson), with a direct ride of ≥ 20 s flat out; every choice from any cab position is checked. Fastest run ≈ 30.5 s.
  - **O2:** the park sits in the north-west corner and O1 ends in the harbour quarter, ≥ 330 m by road from the park (v1.0; was 310). The scarf owner stands mid-park, ~25 m on foot from any kerb. A garage stop in O2 (O1's fare buys up to Engine Lv2) is modelled.
  - **O3:** park → test-drive gate → garage → gate, with whatever the money bought before and the coupon's level after. **v1.0: the gate moved to the east edge road (col 25, row 5.5)**, at the end of a 110 m straight north from the garage: fastest run ~33 s (test-locked 30–36 s). At col 22, row 11 it fell to ~25 s once a garage stop in O2 counted.
  - **O7:** purchase + the showcase drive (~15–20 s along the seafront to a photo spot, which also shows off the new paint or speed).

| # | Soft assist at ~75 s |
|---|---|
| O1 | The nearest waiting passenger walks to the curb ahead of the cab; their edge arrow pulses. |
| O2 | The scarf owner walks toward the player; the cab arrow pulses (Call cab is already available). |
| O3 | Garage and gate arrows pulse; the shop highlights the free Engine Lv1. Graceful end: the coupon's upgrade is installed (whatever is owned; v1.3). |
| O4 | "Sorted by phone. Straight there!": the remaining errand drops, the route goes straight to the drop-off, and the zone grows (v1.2). |
| O5 | The Brake hint repeats: "Hold BRAKE in the turn" (v1.1: corner highlights cut). |
| O6 | The cake box stops losing slices (wobble stays visible); the drop-off zone grows. |
| O7 | The garage / photo spot arrows pulse; a broke player gets a coupon (v1.1). |
| O8 | "Last call!": one final passenger spawns right next to the cab. |
| O9 | The route line and chevrons appear, to the nearer stop first. |
| O10 | As O4, at 65 s (v1.2: a three-leg finale needs the help sooner). |

### O6 cargo: the wobbling cake box

- **What:** a pastel cake box with a ribbon. **v1.1 as built:** a two-box procedural prop strapped on the roof (readable from the top-down camera without cutting a sunroof into the cab model; `src/render/cakeView.ts`, `cakeTuning`).
- **How it moves:** a damped spring on tilt and slide, driven by the same signals as the tip rule (lateral acceleration, hard braking, collisions). Gentle driving: a slight sway. Rough driving: it jolts and hops; past the slice-loss threshold it hops visibly, with a "−1 slice" pop and a squish sound.
- **Why:** the player sees the cost of rough driving on the car itself, not only on a HUD meter.
- **Cost:** one small mesh, no physics. It's visible during O6 only (the careful tip rule).
- **Rough-driving thresholds (v1.2, calibrated):** a bump above 4.5 m/s; braking above 75% of the brake force from above 70% of top speed; or a **smoothed** lateral acceleration (EMA, 0.12 s) above 2 × top speed; 1.2 s cooldown (`roughTuning`). Calibrated on the real sim (`bot.test.ts`, 5 seeds, traffic off): a brisk drive at 70% stick that doesn't ease off before corners loses 0 0 0 0 0 slices; flat out without slowing loses 2 on every seed. v1.1 lost slices on normal turns (raw lateral spikes) and on light taps.
- **Rough-driving thresholds (v1.1, superseded):** relative to the cab's own limits, so an upgraded cab isn't punished for the same gentle driving (`roughTuning`): a bump above 2.5 m/s, braking above 75% of the brake force from above 45% of top speed, or lateral acceleration above 1.6 × top speed (measured: a 90° turn at 40% stick is ~15 m/s² at Lv0, ~34 at Lv5). One slice per rough event, 0.9 s cooldown; 6 slices, the tip shrinks per slice.

- **Ride length vs upgrade level (v1.0, phase 6; refines the approved seconds-sized routes):** objective rides are sized in **fastest seconds** at the cab's effective top speed. When a passenger boards, the route the cab must drive is at least `fastestSec` × top speed and at most `routeSlack` (25%) longer, so even a flat-out run takes `fastestSec` at any level, and the floor holds by construction. The search is sized the same way (`pickupSec`: hailing passengers spawn that many seconds away by road). Why the change: with the old ±20% around a cruise estimate (0.6 × top speed), the shortest allowed route at top speed was under half the target, and a 250 m town cannot hold one ~800 m route (30 s at Engine Lv5).
  - **v1.2: checkpoints are gone** (players found an anonymous flag in the wrong direction illogical). Level tiers keep the cab slow enough that most rides fit the town directly; where a ride needs length it gets **labelled errand stops** (below).
  - **Checkpoints (v1.1, removed):** when no single drop-off is far enough (a fast cab in a small town), the ride gets up to 4 (v1.1; was 3, O10 at Lv5 needed it) pass-through checkpoints (drive through, no stop), each ≥ 5 tiles from the route's other points, so the route loops through town instead of doubling back. `direct: true` objectives (O1) only spawn passengers whose direct ride is long enough. The road graph keeps an all-pairs distance table (~400² tiles, built once in a few ms) for this.
  - Fares still follow the whole route, so upgrading pays more per ride; par time follows distance too. `cruiseSpeedFrac` (now 0.75, from the phase 5 phone timings) is only used for estimates. Free roam keeps its 120–320 m range. Each objective states `maxLevels`, checked against the money a player can hold by then.
- **Built so far (v0.9):** the intro and O1–O3, all as data in `src/config/objectives.ts`, run by a small state machine (`src/game/objectives.ts`). Step kinds: glide, enter cab, coin trail, ride, reach the owner, speed trap, buy, card. Hints are picked by context (on foot, boarding, riding, near the target, driving), with ≤ 4 words and an icon (test-locked). Edge arrows show the park, the owner and the trap, and pulse on assist.
  - **O1:** 3 hailing passengers spawn 30–90 m away. The ride is ~20 s and ends in the harbour quarter. Graceful end: the passenger pays on the spot (or the objective closes if still searching).
  - **O2:** a toast says a scarf was left behind. The hint flows: "Drive to the park" → "Stop, tap EXIT" → "Bring the scarf" → "Back to the cab". Handing it over pays $15. The assist makes the owner walk to the player. Graceful end: the owner takes it, and the cab pulls up with the driver in it.
  - **O3:** pass 1 through the test-drive gate records the speed (pop "47 km/h"). The coupon arrives with "Free upgrade!" (any level). Pass 2 must beat the first speed or reach 80% of the new top speed. Graceful end: the coupon's Engine level is applied. **v1.0: renamed from "speed trap" to "Test drive" in the HUD** (a speed trap reads like police and a fine to a casual audience); the mechanic is unchanged.
  - After O3 came O4 (v1.1).
- **Built: O4–O10 (v1.1, phase 6).** All on the same ride system, as data (`src/config/objectives.ts`, tip rules in `TIP_RULES`, `src/config/rides.ts`). A new objective clears the old one's hailing passengers. Sizes are fastest seconds (search `pickupSec` / ride `fastestSec`); each also has an objective bonus that goes through the wallet.
  - **O4 Late for the Wedding:** groom, 5–9 s / 30 s. Hurry tip: starts at 60% of the fare, par is 70% of the normal par, drains 5%/s after par (8%/s while the driver is out), +20% early bonus. +$5.
  - **O5 Thrill Seeker:** 5–9 s / 29 s. Thrill tip: starts at 10%, +25% of the fare per drift second, up to 100%. Riding hint "Hold BRAKE to drift". +$5.
  - **O6 Handle With Care:** grandma with a cake, 5–9 s / 26 s. Careful tip: starts at 60%, 6 slices (cake box above). **Traffic** from O6 on: 6 pooled cars (`src/game/traffic.ts`), right lane, yield to the car ahead and the cab, soft push on contact (no damage, no stop), a car held 4 s respawns out of view. +$5.
  - **O7 Make It Yours:** buy anything (an upgrade or a paint), then pick up the photographer at the garage and drive 12 s fastest to a seafront photo spot (padded to ≥ 31 s from the objective start). A broke player gets a coupon. Graceful end "Maybe later!".
  - **O8 Rush Hour:** fixed 90 s, ⏰ countdown in the title. Passengers 1.5–4 s away, rides 7 s fastest, chained (no objective end on a drop-off). Streak: ×1.5, ×2 … up to ×3 on tips for consecutive rides; goal $100 → bonus up to $30 pro rata. "Last call!" at 80 s. At the buzzer a ride in progress pays pro rata.
  - **O9 Carpool:** two friends (one hailing pair), 8–14 s / 26 s with 2 stops in any order. Checkpoints come first (two legs can't reach the length at Lv5), then both zones show, no route line: the player picks. Each stop pays half; "One friend out!". +$10.
  - **O10 The Big Fare:** VIP, 6–12 s / 38 s, ending on the seafront. VIP tip: 50% start, par 60%, drains 2%/s, +12%/drift s, 5 slices. Sunset eases in during the objective and stays for free roam. Delivered → confetti, an **end-of-shift card** (earned, rides, tips, shift time; 8 s or tap) → free roam. +$20.
  - **HUD:** the ride pill shows the tip rule's icon (🏁 ⏱ 😎 🎂 🎩), 🍰 slices or the 🔥 streak; checkpoints are an orange beacon + 🚩 edge arrow; SFX for checkpoint, slice lost, buzzer.
  - **Pacing:** objective income (data-derived, `garage.test.ts`) buys 11–14 of the 15 levels.
- **Phase 7 (v1.2, 2026-12-07): rework after the user's timed phone run** (10:59 active; O6 and O10 hit the 90 s end).
  - **Level tiers** (`garage`, `maxLevels` per objective): the garage is **closed** in the intro, O1 and O2 (grey "🔒 CLOSED" sign, no shop, no goal pill, no garage arrow; stopping on the pad shows a toast and never opens a panel, so input can't be trapped). O3 opens upgrades (coupon = the free Lv1), Lv2 from O5, Lv3 + **paint** from O7, everything up to Lv5 after O10. An unlock toast follows each objective's start toast. Why: rides are sized in seconds at the cab's top speed; capping the speed keeps those routes inside a 270 m town without padding.
  - **Errand stops** (`ERRANDS` in `src/config/objectives.ts`): a real stop with a reason, shown before it matters: a toast on boarding ("💍 The rings! Quick stop at the jeweller"), a warm beacon with a sign over the stop, an edge arrow with the errand's icon, a riding hint, and a thank-you toast ("Got the rings! To the wedding"). The drop-off appears after the errands. O4 jeweller, O7 photo spot, O10 florist + gift shop. The planner splits the length into roughly equal legs, keeps every stop ≥ 5 tiles from the others, and prefers drop-offs that lead on rather than back (< 10% lead back, tested).
  - **One passenger per story:** O4 groom, O5 thrill seeker, O6 grandma and the O10 VIP hail alone (O8 too, one fare at a time); only O1 (and free roam) offers a choice. **Carpool:** both friends wait together at one spot (🤝), then two drop-offs in any order.
  - **Tip drain:** linear from boarding to zero at par + grace (`drainGraceSec`), so the meter shrinks visibly from the first second; the pill turns red only past par or while the driver is out. A slow-driver test covers the curve.
  - **VIP (O10):** no cake; drain + drift bonus, "💨 +" in the pill while drifting; toast "🎩 VIP! Be quick, drift in style".
  - **Traffic (O6+):** lanes 2.9 m off centre, cars yield to anything within 2.6 m of their lane line ahead; contact uses the cab's real body circle. A cab on the centred route line passes traffic both ways without contact, and a car stops short of a cab stopped in its lane (`src/game/traffic.test.ts`). **The route line stays centred:** with the wider lanes the centre is the one path clear of both directions; a right-lane line would put the cab behind every car going its way.
  - **Emoji review (all ages):** 👯 → 🤝 (carpool), 🛞 → 💨 (drift hints), 🏎️ for Tires, ⏱ → ⏱️ (explicit emoji form on phones).
- **Phase 8 (v1.3, 2026-12-08): fixes after the user's phase 7 phone run** (10:05 active; O4 hit 90 s with help; O10 59.96 s flagged by its 60 s floor).
  - **O3 flow, no soft lock:** step 1 test drive (garage **closed**, `garage` per step) records the baseline; step 2 the garage opens with "🎁 Garage open! Free Engine upgrade", the coupon names one upgrade (`coupon: 'engine'`) and the shop sells **only** it until it is taken; step 3 beat the baseline (or 80% of the new top). The soft lock (all Lv1 bought with coins before the coupon, then nothing left to buy and no faster cab) is gone: the coupon targets Engine, or the first upgrade still below its cap, and the step completes when that upgrade gains a level. A test runs every wallet × owned-levels × coupon mix (48 cases, old saves included) to completion without the 90 s rescue.
  - **Guidance on every on-map target:** chevrons + a zone + an edge arrow for the park kerb (O2), the test-drive gate (O3), the garage pad (O3/O7 buy steps) and the single named passenger of a story ride, not only during rides (`RouteGuide` in `src/game/routeGuide.ts`, shared by rides and the objective runner; arrows from `src/game/guidance.ts`). Git history: not a phase 7 regression. Chevrons only ever existed for rides; park, gate and garage had only off-screen arrows, and phase 7 hid the garage arrow while the garage was closed. `guidance.test.ts` walks every step of every objective and fails if a target lacks its arrow or its route, or if any route segment leaves the road.
  - **Routing bug (diagonal lines until the first errand):** at boarding the route was aimed before the ride's phase became 'riding', so it led to the drop-off while the beacon and arrow showed the errand; the line drawer then joined the route end to the errand with a diagonal. Fixed by aiming after the errands are planned. Tests: the route leads to the errand from boarding; every polyline segment lies on drivable tiles, axis-aligned, for every objective step.
  - **Tip grace back** (§7): hold 0.9 × par, then a linear drain. O4 hurry par 70% → 60% of top speed, VIP 60% → 55%, par + 5 s per stop.
  - **Lv4 in O9–O10** (§7). O9 carpool 24 → 22 s fastest (at Lv4 a 24 s route didn't fit from 20% of pickups).
  - **Length kept above 10 min:** the routing fix makes O4 ~65 s instead of 90. O6 gets a balloon errand (26 s fastest; 27+ doubles back), O7's showcase fills to 25 s (was 23), O9's pickup 10–16 s (was 8–14), O10 31 s fastest (was 28). O10 range 45–90 s (target 70).
- **Phase 9 (v1.4, 2026-12-09): after the user's phase 8 phone run** (10:04 active, 11/11 in range, fps fine).
  - **Carpool arrow across the water (O9):** not a wrong drop spot. Since phase 8 the camera's far plane is fitted to the fog; a drop-off far up the map lay past it, `Vector3.project` gave ndc.z > 1, and the edge arrow took that for "behind the camera" and mirrored itself (north became south, over the harbour). Driving closer brought the stop inside the far plane, so it "fixed itself". Fix: `projectForArrow` (`src/ui/edgeArrows.ts`) projects through view space and mirrors only behind the lens. Tests: the arrow points up the screen at a stop past the far plane; every kerb spot stands on a sidewalk with its zone on road reachable from spawn; during every guided ride each drop-off and errand target is on a reachable road tile, and a carpool shows two drop-off arrows until the first friend is out, then one.
  - **Run length → ~11 min, with real stops (not padding):** O5 thrill seeker stops at the 🛹 skate shop and the 🍦 ice cream (three legs of corners to drift, 31 s; one stop led back at Lv2); O6 grandma also stops for 🕯️ candles (31 s, two stops); O7 the photographer adds a second stop (fill 33 s; a 🌅 lookout until v1.7, now the 🔭 lens shop); O9 the friends want 🍕 pizza first (guided), then both drop-offs in any order (24 s; pickup 8–13 s). The carpool planner takes errands before the pair, keeps both drop-offs leading on from the errand and falls back to the pair nearest the wanted length; the O9 assist drops a pending errand. Tried and rejected by the route tests: O1 22 s, O4 32 s, O5 one stop, O10 33 s (too long for the town at their caps, or the slow bot hit 90 s). O10 bonus $20 → $12 (longer rides pay more; Lv5 stays a post-game goal). Errand hints ≤ 4 words and every errand used (tested).
  - **Bot runs (v1.4).** Active seconds, mean (min–max), * = assist; player~ = fast × 1.25:

    | | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
    |---|---|---|---|---|---|---|---|---|
    | fast | 42.2 (40–47) | 51.5 (50–52) | 56.9 (56–58) | 55.6 (54–58) | 50.9 (46–59) | 90 | 50.3 (48–54) | 53.1 (51–54) |
    | human | 63.0 (61–66) | 77.1 (75–79)* | 85.2 (82–88)* | 81.9 (77–86)* | 65.5 (62–69) | 90 | 69.2 (66–72) | 77.1 (75–79)* |
    | slow | 57.4 (54–63) | 73.0 (71–75) | 82.2 (76–86)* | 78.9 (78–80)* | 63.9 (59–68) | 90 | 74.2 (72–76)* | 78.9 (76–81)* |

  - **Story runs:** fast 9:28 (was 8:54), human 13:09, slow 12:26; all end O10 with Lv4 everywhere. **Estimate:** the user ran 1.13 × the fast story in phase 8 (10:04 vs 8:54), so ~10:43, plus the five new stops, where people lose more time than the bot: **~10:50–11:00**. Per objective (fast × 1.13): O5 ~64, O6 ~63, O7 ~57, O9 ~57 s, all inside their ranges. The phone run decides.
  - **Garage turned to face the camera (v1.5, phase 9 part B):** the garage and its pad swapped rows (garage row 17, pad row 18), so the open bays and the roller doors face the camera from the pad; the O7 photographer moved with the pad (row 18). The changed routes made O10's three legs loop the whole town for some seeds (the human bot hit the 90 s end on every seed), so O10 is 29 s fastest again (was 31). Bot runs after the swap (same profiles and seeds):

    | | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
    |---|---|---|---|---|---|---|---|---|
    | fast | 42.2 (40–47) | 51.2 (49–52) | 55.7 (55–57) | 57.6 (56–61) | 51.1 (47–56) | 90 | 49.0 (44–54) | 51.3 (49–54) |
    | human | 63.0 (61–66) | 77.1 (75–79)* | 85.4 (82–89)* | 80.3 (77–84)* | 65.3 (62–68) | 90 | 69.9 (66–72) | 76.6 (74–78)* |
    | slow | 57.4 (54–63) | 73.0 (71–75) | 82.5 (76–90)* | 79.9 (79–82)* | 63.7 (63–65) | 90 | 76.4 (72–82)* | 80.4 (79–81)* |

  - **Story runs (v1.5):** fast 9:24, human 13:15, slow 12:11; all end with Lv4 everywhere. In the human story run O6 reached its 90 s graceful end once (the per-objective runs stay under it). Estimate unchanged: fast × 1.13 ≈ 10:37 plus the stops, **~10:45–11:00**.
- **Phase 10 (v1.6, 2026-12-10): after the user's phase 9 phone run** (10:21 active, fps good; O5 80.8 s and O6 76.3 s over their 45–75 s ranges).
  - **Why O5/O6 ran long for a player but not the bot:** elsewhere the user ran ~1.04 × the fast story bot; on O5 1.45 × and on O6 1.32 × (drifting for the thrill tip and braking gently with the cake cost a person far more than the autopilot). So they shrink more than the bot numbers suggest: **O5 ride 31 → 24 s, O6 31 → 26 s** (both keep their two stops). Estimate for the user: O5 ~70 s, O6 ~68 s; a newcomer at 1.2 × that stays under 90 s.
  - **Where the time went:** O3's test-drive gate moved one street east (col 19, was 16): longer park → gate → garage → gate legs and still a long straight north for the speed pass (fast bot 48 s, was 39; flat-out floor 34 s). O7 showcase fill 33 → 35 s. **Not O4 or O10:** at O4 32 s (or a longer pickup) the human story bot hit the 90 s end on all three seeds, and O10 with a longer pickup did so on one seed; both have no spare range for a typical player. O7 at 37 s doubled back on one seed (71 s fast). O1/O9 longer pickups only added noise.
  - **Bot runs (v1.6).** Active seconds, mean (min–max), * = assist:

    | | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
    |---|---|---|---|---|---|---|---|---|
    | fast | 42.2 (40–47) | 51.2 (49–52) | 48.1 (44–52) | 51.6 (48–54) | 51.2 (48–55) | 90 | 49.0 (44–54) | 51.3 (49–54) |
    | human | 63.0 (61–66) | 77.1 (75–79)* | 72.2 (66–78)* | 73.3 (71–78)* | 66.1 (65–67) | 90 | 69.9 (66–72) | 76.6 (74–78)* |
    | slow | 57.4 (54–63) | 73.0 (71–75) | 71.9 (68–76)* | 75.1 (74–77)* | 66.8 (65–69) | 90 | 76.4 (72–82)* | 80.4 (79–81)* |

  - **Story runs on three seeds (4242, 777, 31337; was one):** fast 9:27–9:41, **human 13:05–13:19**, slow 12:10–12:13. No objective reaches its 90 s end in any of the nine runs (v1.5: the human run hit it in O6). All end with Lv4 everywhere.
  - **Estimate for the user:** 10:10–10:35 (per-objective ratios from the phone run give ~10:11; the flat 1.10 × fast story gives ~10:34). The targets pull against each other: the human bot runs ~1.45 × the fast bot and the user ~1.04 ×, so every second added for the user costs the human bot ~1.4 s; 13:30 for the human bot caps the user at about 10:30. The phone run decides.
  - **Errand storefronts south of a road:** the camera looks north, so a facade facing north is behind its own house. Those stops now put the icon prop on the house's roof ridge (×2.4, turned to the camera; roof height from the kit house on that tile); the awning stays on the facade and peeks over. Stops facing the camera and the greybox town keep the sidewalk prop.
  - **iOS Safari review (no iPhone tested):** audio unlock retried on every trusted gesture (touchend, click, pointerup, keydown) and after an interruption, never while paused; `100%`/`vh` fallbacks before `dvh` (iOS < 15.4); a WebGL 2 check with a message instead of a stuck loading bar. Already fine: `viewport-fit=cover` + `env(safe-area-inset-*)` on every HUD edge, `touch-action: none` on the page with `pan-y` only in the shop list, `gesturestart` blocked, pointer capture with `pointercancel`/`lostpointercapture` releases, `navigator.vibrate` guarded (iOS has none), pixel ratio ≤ 1.5, asset URLs from the Vite base, greybox fallback after a load failure or timeout. Known: the iPhone silent switch mutes Web Audio (left as is: a casual game should respect it).
- **Bot runs (v1.3, superseded):** same profiles and seeds. Active seconds, mean (min–max), * = the assist fired; "player~" = fast × 1.25:

  | | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
  |---|---|---|---|---|---|---|---|---|
  | fast | 42.2 (40–47) | 51.5 (50–52) | 42.8 (40–46) | 44.8 (43–46) | 38.3 (37–40) | 90 | 46.3 (43–49) | 53.7 (51–56) |
  | human | 63.0 (61–66) | 77.1 (75–79)* | 65.6 (62–71) | 68.0 (65–72) | 50.2 (46–54) | 90 | 66.9 (64–71) | 78.5 (76–81)* |
  | slow | 57.4 (54–63) | 73.0 (71–75) | 74.0 (70–80)* | 66.9 (65–69) | 47.2 (44–49) | 90 | 70.7 (69–74) | 78.7 (76–81)* |
  | player~ | 53 | 64 | 54 | 56 | 48 | 90 | 58 | 67 |

  - **Competent full tip** (fast ride × 1.3 vs the hold, s): O1 33–40 / 40–47, O4 52–55 / 56–59, O7 38–43 / 59–67, O8 16–18 / 24–27, O9 42–48 / 71–79, O10 58–63 / 67–69. All inside (asserted per run).
  - **Story runs** (one save, intro → O10, the bot spends at each objective start): fast 8:56, human 12:30, slow 11:31 active. Everyone ends O10 with Lv4 on Engine, Turbo and Tires and $142–170 left (asserted). The fast bot is a perfect driver; real players ran 1.2–1.3× slower in both phone runs, so a first-time total of ~11 min is the estimate (the phone run decides). The O3 rescue never fires for the fast bot (asserted).
  - **Found by the story run:** spending everything on upgrades before choosing a colour in the O7 visit left the player broke for paint and O7 waited for its 90 s end. The free colour for a broke player is now checked every frame of the paint step, not only on entry (test added).
- **Bot runs (v1.2, superseded):** three profiles × three seeds per ride objective on the real sim: **fast** (tier cap, full stick, no hesitation), **human** (tier cap, 60% stick, 0.8 s hesitation), **slow** (Lv0, 70% stick, 1.5 s). Every run must end by itself before the 90 s end (O8: its buzzer, with rides delivered), take ≥ 30 s (fast: ≥ 30 s after ×1.3), and never get stuck. Active seconds, mean (min–max), * = the assist fired:

  | | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
  |---|---|---|---|---|---|---|---|---|
  | fast | 42.2 (40–47) | 51.5 (50–52) | 42.8 (40–46) | 35.5 (35–36) | 35.9 (33–39) | 90 | 45.5 (41–51) | 53.9 (51–59) |
  | human | 63.0 (61–66) | 77.1 (75–79)* | 65.6 (62–71) | 54.7 (54–56) | 45.2 (44–47) | 90 | 69.1 (64–75)* | 76.9 (74–82)* |
  | slow | 57.4 (54–63) | 73.0 (71–75) | 74.0 (70–80)* | 61.4 (61–62) | 47.2 (44–49) | 90 | 73.9 (72–77)* | 74.1 (72–76)* |

  - **The human profile is pessimistic:** O1's data is unchanged since phase 6, and the user's real O1 took 44.3 s against 63.0 s for this bot. Real players land near fast × 1.25 (O1: 53 s estimate vs 44 s real). So the human profile is a stress test (it must finish without the cap), and targets are sized from fast × ~1.25: O4 ~64, O5 ~54, O6 ~44, O7 ~45, O9 ~57, O10 ~67 s. O6 drops from the user's 90 s cap to an estimated ~45–60 s (smaller cake penalty, fair traffic, ride sized for 60% speed); a phone run decides.
- **Bot runs (v1.1, superseded):** a seeded autopilot plays each ride objective on the real sim (controller, collisions, traffic, rides, runner): **fast** (the objective's max levels, full stick, no hesitation) and **slow** (Lv0, 70% stick, 1.5 s pause before each move and in the shop). It asserts 30–90 s, that the fast run ends by itself, and that nothing gets stuck. Seed 1234, active seconds fast / slow:

  | O1 | O4 | O5 | O6 | O7 | O8 | O9 | O10 |
  |---|---|---|---|---|---|---|---|
  | 46.7 / 60.4 | 44.7 / 70.1 | 48.3 / 66.5 | 45.1 / 62.6 | 42.1 / 54.9 | 90 / 90 (4 / 3 rides) | 48.7 / 66.6 | 61.4 / 84.2 |

  Two other seeds stay within 41–76 s, except O10 slow at 84–90 s (one run reached the 90 s end). A bot is not a human: it knows the route. Human timing (§11) decides.
  - **Applied in v1.2:** O7 range 30–50 → 40–70 (target 55) and O9 60–90 → 45–75 (target 60). The bot's slow O7 (55 s) and fast O9 (49 s) fall outside the current ranges, which only drive the logger's "In range" column.
- **Speed vs. town size:** solved by fastest-seconds sizing with checkpoints (v1.0), not by growing the map.
- **Total target:** intro 0:45 + objectives 9:45 = **~10:30**.
  - First-time players run slower, so ~12–13 min is expected, inside the brief's 10–15 min.
  - **Worst case:** every objective reaching the 90 s buzzer makes 15:45. The ~75 s assists are there so that doesn't happen; the logger (§11) will show it if it does.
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
  - The cab always has a "back to cab" arrow (an edge arrow when off screen).
  - A **Call cab** button appears after ~10 s away from the cab. It teleports the cab (short fade) to the nearest road tile next to the player; getting in still uses the ring. Used in O2 and everywhere else on foot.
- **Passengers:**
  - Passengers spawn only on sidewalks whose road connects to the cab's (a Vitest check also asserts the whole road network is connected).
  - A passenger hailing for 90 s while more than 50 m from the cab is replaced elsewhere.
  - Free roam keeps up to 3 hailing at once.
  - Boarding and drop-off cancel cleanly if you drive off mid-animation.
- **Shop:** never modal and derived from the cab every step: off the pad, out of the cab or moving > 1.5 m/s means closed. The stick works below the panel, and touches on the panel never reach the stick. ✕ and Esc always close it. Pause and blur work as usual (the overlay sits on top). Esc while paused resumes, it doesn't close the shop.
- **Objectives:**
  - No hard fails: timers only change tips.
  - Every objective has a soft assist at ~75 s and a graceful end at 90 s (§9 Timing safety). O8 always ends at 90 s, auto-completing a ride in progress with pro-rata pay.
  - The first upgrade is guaranteed affordable.
- **Lifecycle:**
  - The game pauses on `visibilitychange`/blur and resumes on tap.
  - Money and upgrades save to `localStorage` on every payout and purchase (built). Objective progress saves at each objective change (built, save v3 field `objective`); a reload resumes at the start of the current objective, and a reload mid-intro restarts the intro.
  - Resize and orientation changes are handled.
- **Failures:**
  - If an asset fails to load, a **Retry** button appears instead of a blank screen. The cab never needs it: its greybox stand-in drives until the model arrives and stays if it fails (built).
  - If audio fails, the game runs silently.

## 11. Measuring lengths (the brief says "measured")

- **Timing logger** (a small module, pure logic, Vitest-tested):
  - One row per segment: intro, O1–O10. Each row records start and end (run clock), **duration in active play time** (paused time excluded), paused time, and flags: assist fired (~75 s), graceful end at 90 s.
  - Also records time-to-first-input and total run length. First input counts from page open; after a Reset progress or Restart objectives in the same page, from that restart, and only for an input made after it (v1.0).
  - The intro's range is 0–60 s (v1.0): the brief caps it at 60 s and has no floor.
  - Rows are stored in `localStorage` per run, so a reload keeps finished rows.
  - **Markdown export (v1.1):** a header line (first input, unlock, total active time as m:ss against the brief's 10–15 min), one row per segment (target and range, active / paused / idle s, assist, 90 s end, skipped, in range), then a **Total** row: summed target and active time (m:ss), counts of assists, 90 s ends and skips, and segments in range. O8's buzzer is its normal end, so it is not counted as a 90 s end.
- **`?debug` overlay:**
  - Shows the live objective timer, FPS, frame ms, draw calls and triangles.
  - Shows the timing log as a live table; rows outside 30–90 s are highlighted.
  - Buttons: **Copy as Markdown table** (pasted straight into the README / `docs/PLAYTEST.md`), **Copy as JSON**, and **Skip objective**. A skipped row is flagged so it can't pass as a measurement.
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
- **Paint slot (built for the shop):** the cab has exactly **one repaintable material, named `Paint`** (body panels and roof). The game sets that material's base colour from `PAINTS` (`src/config/shop.ts`); everything else on the cab uses the shared palette material. The Blender cab must keep this rule: one material slot named `Paint` with a white/neutral base colour (no colour baked into its texture), so the tint is the colour. Then the Blender cab drops in with no shop rework. In code: `CarView.setPaint()` and `PAINT_MATERIAL_NAME` in `src/render/carView.ts`.
- **Style guide:** `docs/ART.md` (palette hex, light, shape language, scale/axes, triangle budgets, naming, CC0 kit candidates). The cab is built: `art/cab.blend` → `public/assets/cab.glb` (2,856 triangles, 26 KB, loaded lazily; the greybox cab drives until it arrives and stays if loading fails).
- **Shared palette as vertex colours (2026-12-05, refines "one palette texture"):** models carry a `Color` attribute and use one material `Palette`; no textures. Kit models with a colormap texture get it baked to vertex colours on import. Same draw-call result, no texture memory, and it matches the greybox code.
- **Town from CC0 kits (v1.3, phase 8):** Kenney City Kit Roads, Suburban, Commercial (parasol) and Nature Kit (`docs/CREDITS.md`), rebuilt by `art/town_build.py` in Blender into one 80 KB `public/assets/town.glb` of 18 pieces (roads, lamp, 4 houses, 3 trees, bush, flowers, rock, parasol), each on the `Palette` material. The tile map stays the source of truth: `src/world/townDressing.ts` picks every piece from it (road piece and rotation from the drivable neighbours, a house per building tile facing a road with a palette roof, trees and props only on tiles the cab can't drive on), tested in `townDressing.test.ts`. Collision is unchanged (grid). The greybox builder keeps the base (ground, sidewalk slabs, park and hedges, plaza, garage pad and building, water) and is the whole-town fallback.
  - **Instancing + culling (`src/render/kitTownView.ts`):** one InstancedMesh per piece (18 draw calls for the town at any size). Instances are sorted by 3 × 3-tile sector; each frame the camera's ground rectangle (+10 m) picks the sectors, and only when that set changes are their instances copied into the meshes (no allocation). A tint key in the shared material gives each roof, crown and bush its own colour.
  - **Measured (headless Edge, 412 × 915 portrait):** gameplay views draw 27–60k triangles and 29–43 draw calls (max driving width 28 m: 59.6k / 31); the 150 m debug overview would draw 270k (not a gameplay view). Download +80 KB. Every placed instance together is 258k triangles, which is why per-sector culling is needed.
  - **Preload:** the intro waits for the kit (small loading bar; 0.7 s on localhost). After `loadTimeoutSec` (6 s) or on any load error the greybox town is used and a late kit is ignored, so nothing pops mid-game. First input still counts from page open.
  - **Road edge = collision edge (v1.4, phase 9):** the whole 10 m road tile is drivable, but the kit drew a 1 m sidewalk on each closed side, so the cab and traffic looked like they drove on the pavement (worst on the harbour). `town_build.py` now flattens road pieces to one plane and draws that strip as a darker asphalt edge band; the kerb is the next tile's own edge: building slabs, a stone quay coping on the water tiles (0.9 m, 35 cm high), a low kerb before the tree belt, the park hedge. Plazas (drivable) are paved like a car park (lighter asphalt, painted bays), no longer sidewalk beige. Traffic lanes 2.9 → 2.7 m, so cars stay clear of the edge band (tested).
  - **Hero assets (v1.5, phase 9 part B):** modelled in Blender via MCP (`art/hero_build.py` → `public/assets/hero.glb`, 200 KB, one file), on the same `Palette` material with the tint key. Preloaded with the town under the same loading bar; if the file fails, every view keeps its placeholder (tested by hiding the file: greybox garage, capsules, boxes, no stuck state).
    - **Garage:** two open bays with a lift, tyres and a toolbox, cream pillars, an orange fascia and a gable roof with a big wrench; roller doors down while CLOSED (before O3), rolling up when it opens. The camera-facing 🔧 GARAGE / CLOSED sign now floats over the front roof slope (it left the top of the screen when higher). 2.4k triangles.
    - **Characters:** one rig: torso, head, arm ×2 (shoulder pivot), leg ×2 (hip pivot), plus one accessory; ~680 triangles + 68–192. Shirt, hair and trousers are tinted per instance. Driver (cab cap), groom (bow tie, flower), thrill seeker (shades, quiff), grandma (bun, glasses, shawl), photographer (camera), VIP (top hat), carpool friends (beanies), regulars (palette swaps, some beanies), scarf owner (wears the scarf once it's back). Walk cycle (legs and arms swing in step with the bob), wave and hop-in kept. Passengers: one instanced mesh per part (~8 draw calls for all).
    - **Errand storefronts:** errand stops are picked per ride, so the stop dresses up when it becomes the next errand: an awning in the shop's colour on the facade and a big icon prop on the sidewalk (ring, flowers, gifts, balloons, camera, quarter pipe, ice cream cone, telescope, birthday candle, pizza slice), popping in. On stops south of a road the house hides its own storefront from the 55° camera; the errand sign and beacon carry recognition there.
    - **Static landmarks (one draw call):** the bakery front at the intro drop-off (awning + loaf sign), a fountain with benches on the park's NW tile (its kit dressing gives way), two harbour piers with a moored boat and crates, quay lamps and bollards. Placement is tested off the road.
    - **Traffic cars:** hatchback, sedan and van, 1.9 m wide like the collision, pastel per car, no taxi cues; one instanced mesh per model.
    - **Measured (headless Edge, 412 × 915, ?debug):** gameplay views 25–47 draw calls and 33–64k triangles with the hero assets (budget 80 / 100k). Download before first input: JS 215 KB gz (main) + 21 KB gz (glTF loader chunk) + models 77 + 26 + 200 KB, well inside the 3 MB budget.
- **Pipeline:**
  1. Hero assets are modeled in Blender via Blender MCP. Kit assets are imported into Blender and re-pointed to the palette. Both end up on one shared palette material.
  2. Export `.glb` with transforms applied, Y-up, 1 unit = 1 m.
  3. Run `gltf-transform` (meshopt, quantize, dedup, prune; no join/flatten/palette, so node names survive): `npm run assets:cab`, `npm run assets:town`, `npm run assets:hero`.
  4. Put the result in `public/assets/`.

## 14. Scope: built first, cut first

**Rule:** anything beyond the brief (Should, Could, or new ideas) comes only after the core loop is polished and the performance budget holds. Feel and Intro/objectives are protected first.

- **Must:**
  - Car controller and feel, including drift.
  - Joystick, camera, enter/exit, rides, route guidance.
  - The four tip types used by O1–O9.
  - Garage with 2 upgrades.
  - Intro and 10 objectives.
  - Timers, the timing logger and the debug overlay.
  - No-stuck safety nets, including objective assists/graceful ends and Call cab.
  - O6 wobbling cake box.
  - A perf pass on a real phone.
  - The GitHub Pages build.
- **Should:**
  - Drift boost and the VIP passenger.
  - Paint cosmetics.
  - Light traffic and tumbling props.
  - Music and sunset finale lighting.
- **Could:**
  - Random post-game objectives in free roam (a rotating pick of the O4–O10 rule set with new destinations). Only after polish, if time allows (user, phase 7).
  - Horn and near-miss bonus.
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
3. **Objectives (§9):** approved after the user's review, with these changes:
   - Timing safety: soft assist at ~75 s, graceful end at 90 s (O8: pro-rata pay for a ride in progress), a 30 s floor for O2/O3/O7 by layout (O7 gets a showcase drive).
   - Intro tightened to ~45 s: ~7 s coin-trail drive, final card auto-advances after 3 s.
   - O2: "back to cab" arrow and Call cab after ~10 s away (Call cab moved from Could to Must).
   - O6: a visible wobbling cake box on the back seat.
   - A timing logger with Markdown/JSON export (§11).
   - O5 introduces the Brake/handbrake button (the proposal from v0.2).
   - O10 target 90 → 75 s, so the finale isn't routinely ended by the buzzer.
4. **Assets (§13):**
   - CC0-only kits (Kenney/Quaternius) for generic roads and props.
   - Blender MCP for the cab, characters and landmarks.
   - One shared palette and lighting setup.
5. **Decision rule (§1):** applies to every open choice from now on.

## Changelog

- **v1.7 · 2026-12-11 (phase 11, part A: errand names)**
  - §9 errand texts fit where the stop is: kerbs are picked per ride anywhere in town, so names and hints name no location. O7's lookout (on the harbour road in ~1% of plans) → 🔭 lens shop, same prop; the photo spot's toast leads to it instead of "by the sea"; O4's "Now the church" → "To the wedding" (the drop-off is a house). The other eight names fit any street; O7 and O10 always end on the harbour road, as their texts say. Tested. No timing changes.
  - Final phone run: 9:56 active (596.3 s) + 65.7 s idle, first input 3.4 s, 11/11 in range.
- **v1.6 · 2026-12-10 (phase 10, part A: from the user's phase 9 phone run)**
  - §9 O5 24 s and O6 26 s rides (phone 80.8 / 76.3 s), O3 gate one street east, O7 fill 35; story bot on three seeds; numbers and the user estimate in §9 "Phase 10".
  - Errand props on the roof for stops south of a road; iOS review: WebGL 2 message (no stuck loading bar), audio unlock, dvh fallback (details in §9 "Phase 10").
- **v1.5 · 2026-12-09 (phase 9, part B: hero assets)**
  - §13 hero assets from Blender (one 200 KB GLB, placeholders as fallback): garage with open bays and roller doors, characters on one rig with named looks, errand storefronts for all 10 stops, bakery, park and harbour landmarks, three traffic cars. Measured 25–47 draw calls, 33–64k triangles.
  - Map: garage and pad swapped so the bays face the camera; O7 photographer follows the pad; O10 29 s (was 31) after the swap; bot and story numbers in §9.

- **v1.4 · 2026-12-09 (phase 9, part A: from the user's phase 8 phone run)**
  - Fix: O9 drop-off arrow pointed across the water (edge arrows mirrored past the far plane). Tests for drop spots and both carpool arrows.
  - §13 road edge = collision edge: kit sidewalk strip → darker asphalt edge, quay, tree-belt kerb, paved plazas, traffic lane 2.7 m.
  - §9 run length ~11 min with real stops: O5 skate shop + ice cream, O6 candles, O7 lookout, O9 pizza; O10 bonus $12; bot and story numbers.

- **v1.3 · 2026-12-08 (phase 8, part B: town art)**
  - §13 the town from Kenney CC0 kits: roads, houses, trees, props as one 80 KB GLB; instanced per piece with per-sector culling; dressing from the tile map (tested); preload with a loading bar and a greybox fallback. Measured 27–60k triangles, 29–43 draw calls in gameplay views.

- **v1.3 · 2026-12-08 (phase 8, from the user's phase 7 phone run)**
  - §9 O3: test drive first, then the garage opens with a free Engine Lv1 (only it on sale until taken), then beat the baseline; no soft lock for any wallet or owned levels (48-case test).
  - §9 guidance: chevrons, zone and arrow for every on-map step target (park, gate, garage, story passenger), with a test over every objective step.
  - Fix: the route led to the drop-off instead of the first errand until the errand was reached (diagonal lines). Test: every route segment on road tiles.
  - §7 tips: full tip held for 0.9 × par, then a linear drain; hurry par 60%, VIP 55%, +5 s per stop. Competent full tip asserted.
  - §7/§9 tiers: Lv3 + paint O7–O8, Lv4 O9–O10, Lv5 after O10; the story bot owns Lv4 everywhere by the end. O9 22 s.
  - §9 O6 balloon stop, O7 fill 25 s, O9 pickup 10–16 s, O10 31 s and range 45–90. Story-run bot (whole game on one save). O7 free colour re-checked every frame.

- **v1.2 · 2026-12-07 (phase 7, from the user's timed phone run)**
  - §7/§9 level tiers: garage closed before O3, Lv1 in O3–O4, Lv2 in O5–O6, Lv3 + paint in O7–O10, Lv5 in free roam. Prices $20/30/35/50/65. Save v4 with tier refunds.
  - §9 errand stops replace pass-through checkpoints; floors for a competent player (fastest × 1.3 ≥ 30 s); one passenger per story objective; carpool pair at one spot.
  - §7 tips: steady drain to zero at par + grace; par + 3 s per extra stop. VIP: drain + drift, no cake. §9 cake thresholds calibrated by a test.
  - §9 traffic: wider lanes, yield to the cab ahead, body-accurate contact; route line stays centred.
  - §9 ranges O7 40–70 and O9 45–75 applied; O10 trimmed (28 s ride, 5–10 s pickup) with its assist at 65 s. Bot runs fast / human / slow × 3 seeds.
  - Emoji review: 👯 → 🤝, 🛞 → 💨, 🏎️ for Tires. §14: random post-game objectives noted as a Could.

- **v1.1 · 2026-12-06 (phase 6, part B)**
  - §9 O4–O10 built as data on the shared ride system: tip rules (hurry, thrill, careful, VIP), traffic from O6, O7 shop choice + photographer showcase, O8 rush with streak and pro-rata buzzer, O9 carpool with free order, O10 VIP finale with sunset, confetti and an end-of-shift card. Objective bonuses go through the wallet; pacing 11–14 of 15 levels.
  - §9 checkpoints 3 → 4; carpool takes checkpoints before its two stops. Assist table as built. Rough-driving thresholds relative to the cab. Cake box on the roof instead of a sunroof.
  - §9 headless bot runs (fast / slow per ride objective) with their numbers; O4, O7, O8, O10 retuned from them. Proposed: O7 and O9 ranges.
  - §11 timing table: totals row.
  - Fix: a new objective inherited the last one's hailing passengers (wrong look, rule and pickup distance).

- **v1.0 · 2026-12-06 (phase 6, part A)**
  - §9 ride sizing: objective rides and searches sized in **fastest seconds** at the current top speed (route ≥ seconds × top speed, ≤ 25% longer), pass-through checkpoints when the town is too small; replaces ±20% around a cruise estimate. Floors now hold at any level by construction; O1 got a floor (≥ 30 s for every passenger it offers).
  - §9 floors: one shared model (`src/game/floor.ts`), a generic test that every objective has one; `maxLevels` checked against the money a player can hold. O2 floor counts a garage stop; O1 drop-offs ≥ 330 m from the park. **O3 gate moved to col 25, row 5.5** (fastest ~33 s).
  - §7 prices (user): $25 / 30 / 35 / 40 / 45 per upgrade, ~25 rides for everything plus one paint; objective income buys most levels (tested).
  - §9 O3 "speed trap" → **"Test drive"** in the HUD. §11: first input after a restart counts from the restart; intro range 0–60 s.
  - Fixes: the intro coin trail's last coins were lost (the coin step ended before them; coins now collect while any are left) and coins float clear of the road; the harbour water shimmered (it lay level with the road plane, its tiles had seams, and a 0.5 m near plane wasted depth precision; now a raised merged layer and a near/far fitted to the camera distance). `?debug` tuning panel collapses to an edge tab (state remembered).

- **v0.9 · 2026-12-06**
  - §9 objective framework built: objectives as data, a small state machine, context hints, markers, assists at ~75 s, graceful ends at 90 s. Intro, O1, O2, O3 built; O4–O10 not yet.
  - §9 ride length vs upgrade level (my design call, per the user's brief): objective routes are sized in seconds at the cab's current top speed (`cruiseSpeedFrac` 0.6).
  - §9 floors: the model now uses road distance with launch lag and fixed interaction times, not straight lines. The faster Lv0 (v0.8) made O2 impossible to floor with the park mid-town, so **the park moved to the north-west corner** (greybox map edit) and O1 ends in the harbour quarter. The O3 speed trap is at col 22, row 11. Both floors are test-locked.
  - §8 intro as built and retuned for Lv0. §10: Call cab built (after 10 s on foot, ≥ 8 m from the cab); objective progress saved.
  - §11 timing logger built: rows per segment with active, paused and idle time, assist / 90 s end / skipped flags, and first input from page open. Live table and Markdown/JSON export in `?debug`.

- **v0.8 · 2026-12-06**
  - §6/§7 rebase (user): Lv0 = the old Lv1 on Engine, Turbo and Tires (14.9 m/s, accelTau 1.7); Lv5 unchanged; Lv1–Lv4 in equal steps. Every upgrade stat is now an absolute Lv5 target. Per-level table measured; release window, drift thresholds and camera re-verified at every level.
  - §7 pacing (user): prices $40/45/50/55/60 per upgrade; maxing all ≈ 34 rides; ~20 objective rides buy 9 levels (test-locked). Save v3 refunds v2 levels; debug slider key v3.
  - §4: reverse top speed = 45% of the current top speed; Turbo quickens reverse too.
  - §6.2: visual suspension, so the wheels never clip the body. §5: edge arrows no longer stack.

- **v0.7 · 2026-12-05**
  - §7: progression rework. Three upgrades (Engine = top speed + brakes, new **Turbo** = acceleration, Tires), Lv0–Lv5, defined by Lv5 targets and a curve in `upgradeTuning` (live in ?debug). Escalating prices $40/60/90/135/200; pacing ~6–8 levels from the objectives, maxing all ≈ 72 rides. Save v2 with a v1 refund migration. Goal hint, pips in the panel, garage sign readable (fades only on the pad, raised over the pad), garage edge arrow always on (subdued until affordable). Par speed 10 → 8 m/s.
  - §6: new Lv0 base (user): maxSpeed 23 → 12 m/s, accelTau 1.3 → 2.0 s. Drift thresholds and drift boost became fractions of the effective top speed; squat doubled. §4: stop and pickup numbers per level. §5: camera width by absolute speed (full at 26 m/s), look-ahead cap 8 → 9.5 m.
  - §9: note that objective ride durations must hold at any upgrade level (to solve in the objectives phase).
  - User decision: Engine upgrades keep strengthening the brakes.
  - §13: `docs/ART.md` style guide; shared palette as vertex colours (no textures); the Blender hero cab built and loaded (lazy, with placeholder fallback); `assets:cab` pipeline script. §10: cab load fallback.

- **v0.6 · 2026-12-05**
  - §7: upgrades as built: Engine/Tires Lv1–2 as multipliers on the user's tuning (values and why they're felt), prices from fares ($60 / $120, paint $20), coupon hook, goal hint, purchase moment, save. Roof signs cut (*could*). Pacing check updated.
  - §4: shop row (non-modal panel, camera shift, close rules) and shop keys. §10: shop safety, money/upgrade saving. §13: the single `Paint` material slot rule for the Blender cab.
  - User decisions: 8 m pickup radius and current brakeDecel kept; the route line stays centred on the road. Phase 2 passed the phone check.

- **v0.5 · 2026-12-05**
  - §6 (and §4 Stop/Handbrake rows): the user's phone tuning, maxSpeed 16 → 23 m/s and accelTau 0.83 → 1.3 s. Changed numbers: 1 s → ~54% of top (~12 m/s, was ~70% of 16 = 11.2); ~70% at ~1.6 s; release stop ~0.85 s / ~10 m (was ~0.6 s / ~5 m); handbrake stop ~0.45 s (was ~0.3 s). Tests updated to these numbers, not loosened silently.
  - §5: look-ahead cap 7 → 8 m (keeps 0.35 s at top speed).
  - §4: pickup radius ~6 → ~8 m because of the longer stop; ground ring shows it.
  - §7: fare/par formulas as built. §8: intro ride distance flagged for retuning. §9: town size vs. speed flagged (unmeasured). §10: passenger spawn/timeout rules as built.

- **v0.4 · 2026-12-05**
  - §4: the joystick is now fixed-anchor (it no longer follows past the radius), tracked by pointer id, with an edge margin and 8 px button hit margins. Radius 60 → 70 px. Reason: real-phone feedback (the thumb wandered out of reach of Brake).
  - §4: Brake and Exit positions reviewed and kept. Brake sits in the right thumb's resting arc. Exit is a rare tap while stopped, so sitting higher is fine and also guards against accidental exits.
  - §10: pause on blur stays on all platforms (user's decision).
- **v0.3 · 2026-12-03**
  - §9 approved; changes listed in §15.3. New §9 subsections: Timing safety, O6 cargo.
  - §1 and §8: intro ~45 s, 60 s guard.
  - §10: assists/graceful ends; Call cab.
  - §11: timing logger and export.
  - §14: Call cab and the cake box are Must.
  - `CLAUDE.md`: design fully approved, `Claude Code outputs/` (user's, gitignored, never touched), Blender MCP connected.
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
