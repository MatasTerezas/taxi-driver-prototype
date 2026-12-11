# Taxi Driver: a cosy taxi game prototype

A top-down taxi game for portrait phones, running in the browser. Walk to your cab, pick up passengers, follow
the route, get paid, and spend fares on upgrades and paint. Built as a game prototyper task: one polished core
loop, an intro and ten short objectives that teach it.

**Play:** https://matasterezas.github.io/taxi-driver-prototype/
· best on a phone held upright; on desktop it runs in a centred 9:16 frame.

<p>
  <img src="docs/screenshots/intro.jpg" width="24%" alt="Intro: the driver next to the cab, with the hint Drag to walk">
  <img src="docs/screenshots/ride-route.jpg" width="24%" alt="A ride: cyan chevrons lead the cab to the jeweller">
  <img src="docs/screenshots/garage.jpg" width="24%" alt="The garage shop: Engine, Turbo, Tires and paint">
  <img src="docs/screenshots/harbour-finale.jpg" width="24%" alt="The finale: confetti at the harbour at sunset">
</p>

<sub>Left to right: the intro, a ride with the route line, the garage, the harbour finale.</sub>

## Controls

| | Touch (main) | Keyboard / mouse (desktop) |
|---|---|---|
| Walk / drive | Drag anywhere in the lower screen: a joystick appears under your thumb. Steering is screen-relative ("point where you want to go"); drag distance sets speed. | WASD / arrow keys (screen-relative, 8 directions), or drag with the mouse |
| Stop / brake | Let go | Release all keys |
| Handbrake drift | Hold **BRAKE** while turning (a longer drift gives a bigger boost) | Space |
| Reverse | Drag against the cab's facing while slow | Same, with keys |
| Get in | Stand next to the cab's door while the ring fills (~0.7 s) | Same (no key, on purpose) |
| Get out | **EXIT** (shown 0.3 s after the cab stops) | E |
| Shop | Stop on the garage pad; tap an upgrade or paint | Tab / 1–8 select, Enter buys, Esc closes |
| Pause | Pause button (top left) | Esc / P |

Sharp turns at speed drift on their own (tyre marks, smoke, a small boost when the drift ends); the handbrake is
the skill layer on top.

## How the requirements are met

| | Requirement (paraphrased) | In the game |
|---|---|---|
| **R1** | Get in by standing close, with a visible progress cue; get out when stopped | A ring at the driver's door fills while you stand there, then you hop in (walking away drains it). EXIT appears only when the cab has stopped; a passenger aboard waits. `src/game/enterRing.ts`, `src/render/ringView.ts` |
| **R2** | Find passengers, stop to accept them, route guidance, ride, get paid | Passengers wave with a hail icon; edge arrows point to off-screen ones. Stop within ~8 m and they walk over and board. A route line with chevrons, edge arrows and a light beacon lead to the drop-off zone; stopping inside pays the fare plus a tip. `src/game/rides.ts`, `src/game/routeGuide.ts`, `src/game/tips.ts` |
| **R3** | Arcade feel: easy to start, room to master | Custom arcade controller (no physics engine): screen-relative steering, strong brakes, automatic drift plus handbrake drift with a boost, bumps that bounce instead of stopping dead. Juice: tyre marks, smoke, camera lead and shake, a synthesized engine and squeal, haptics on Android. `src/game/car.ts`, `src/config/car.ts` |
| **R4** | 10 objectives, 30–90 s each, measured, ~10–15 min, teaching the loop | An intro plus O1–O10, all data in `src/config/objectives.ts` on one ride system. Every active second is logged per objective (`?debug` → timing table). Soft help at ~75 s and a graceful (never failing) end at 90 s keep slow players in range. Floors and lengths are checked by tests and headless bot runs. |
| Intro | First input within 15 s; intro ≤ 60 s | A 2.8 s camera glide (tap to skip), then "Drag to walk": first input at ~3–4 s. The intro (walk, get in, coin trail, first pickup, drop-off, pay card) takes 24–32 s for the bots. |
| Core loop | Enter/exit, rides, tips, spending | Five tip rules (regular, in a hurry, thrill seeker, careful with a cake, VIP); a garage with Engine, Turbo and Tires (Lv0–5) and paints, unlocked in tiers through the objectives; progress saved locally. |
| Stability | No stuck states, stable mobile fps | Every state has an exit (DESIGN §10): unstick and reset, a "call the cab" button, graceful objective ends, a greybox town if assets fail or time out, a message if WebGL 2 is missing. 25–47 draw calls and up to ~90k triangles in gameplay views (budget 80 / 100k); pixel ratio drops to 1 if frames stay slow. |

### The ten objectives

| | Name | Teaches |
|---|---|---|
| Intro | Welcome | Joystick, getting in, stopping for a passenger, route, drop-off, cash and tips |
| O1 | Find a Fare | Searching with hail icons and edge arrows, choosing among three passengers |
| O2 | Lost & Found | Getting out when stopped, walking, getting back in (a scarf to return in the park) |
| O3 | First Upgrade | A test-drive gate, a free upgrade at the garage, then beating your own speed |
| O4 | Late for the Wedding | Tips reward speed: a draining tip, a stop at the jeweller, cutting corners |
| O5 | Thrill Seeker | Drifting and the BRAKE button: drifts raise the tip; two stops to drift between |
| O6 | Handle With Care | Smooth driving with a cake aboard (hard hits cost slices); light traffic |
| O7 | Make It Yours | Paint unlocks: repaint the cab, then a photo drive to the seafront |
| O8 | Rush Hour | Chaining short fares for 90 s; on-time drops grow a tip streak |
| O9 | Carpool | Two friends, a pizza stop, then two drop-offs in the order you choose |
| O10 | The Big Fare | A VIP with two errands, then the harbour at sunset: the finale, then free roam |

### Measured lengths

Active seconds per objective (paused time excluded). The bot runs drive the real simulation headless (car
controller, collisions, traffic, rides, objective runner) on one save from the intro to O10, three seeds each:
**fast** = a perfect player at full stick, **human** = 60% stick and ~0.8 s hesitation after every stop,
**slow** = a cautious player (70% stick, 1.5 s hesitation). The phone column is a human run on a real phone,
from the in-game timing export.

| | Range (s) | Bot fast | Bot human | Bot slow | Phone (final run) |
|---|---|---|---|---|---|
| Intro | 0–60 | 24 | 32 | 30 | 24.5 |
| O1 | 35–60 | 42 | 66 | 58 | 40.1 |
| O2 | 30–50 | 44 | 64 | 57 | 44.8 |
| O3 | 35–55 | 48 | 73 | 67 | 46.1 |
| O4 | 45–75 | 54 | 80 | 71 | 57.8 |
| O5 | 45–75 | 50 | 78 | 71 | 59.8 |
| O6 | 45–75 | 56 | 76 | 76 | 72.4 |
| O7 | 40–70 | 51 | 65 | 62 | 49.0 |
| O8 | 85–91 | 90 | 90 | 90 | 90.0 |
| O9 | 45–75 | 58 | 80 | 74 | 54.8 |
| O10 | 45–90 | 59 | 85 | 74 | 57.1 |
| **Total** | 10–15 min | **9:36** | **13:10** | **12:11** | **9:56** |

Bot numbers are the mean of three seeds (`npx vitest run src/game/bot.test.ts --silent=false`, lines starting
`story`); no run reaches a 90 s end (O8 always lasts 90 s, by design).

**Phone, final run** (the developer, intro to O10): first input at 3.4 s, 596.3 s active in total (9:56) plus
65.7 s idle, so about 11:02 on the clock, and all 11 segments inside their ranges. O8 showed its "Last call!" help.
Earlier full phone runs: 10:59, 10:05, 10:04 and 10:21 active (each followed by a retune; history in
`docs/DESIGN.md` §9).

## Stack

- **three.js** (WebGL 2) for rendering, **Vite** for dev and build, **TypeScript** (strict).
- Custom arcade car controller and tile collisions: no physics engine.
- DOM/CSS HUD; a thin Web Audio wrapper with synthesized sounds (no audio files).
- **Vitest** for the pure game logic, including headless bot and whole-story runs.
- Art: Blender (driven from Claude Code through Blender MCP) for the cab, garage, characters, landmarks and
  traffic cars; CC0 Kenney kits for roads, houses and trees, recoloured to one palette; glTF optimized with
  gltf-transform (meshopt). All shipped models together are ~300 KB.
- GitHub Actions builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`).

## Run and build locally

Needs Node.js 22.12+ (or 24).

```sh
npm ci
npm run dev          # http://localhost:5173
npm run dev:phone    # same, reachable from a phone on the same Wi-Fi: http://<PC-LAN-IP>:5173
npm test             # unit tests + bot and story runs
npm run build        # typecheck + production build into dist/ (base /taxi-driver-prototype/)
npm run preview      # serves dist/ at http://localhost:4173/taxi-driver-prototype/
```

Art sources are in `art/` (`*.blend` plus the build scripts `town_build.py` and `hero_build.py`);
`npm run assets:cab|town|hero` turns raw Blender exports into the optimized files in `public/assets/`.

## Debug mode: `?debug`

Add `?debug` to the URL (e.g. `http://localhost:5173/?debug`) for:

- an overlay with fps, frame time, draw calls, triangles and the cab's state;
- a tuning panel (lil-gui, loaded only in this mode) with live sliders for the car, camera, input, rides, shop
  and upgrades;
- the objective timing table (show, copy as Markdown or JSON), skip or restart objectives;
- helpers: spawn a passenger, skip a ride, add money, reset progress, reset the cab, copy the config.

A full timed run: open `?debug`, **Reset progress**, play from the intro to the end of O10, then
**Copy timing (Markdown)**.

## Credits

- Kenney (www.kenney.nl): City Kit Roads, City Kit Suburban, City Kit Commercial and Nature Kit, all **CC0**.
  Details in [`docs/CREDITS.md`](docs/CREDITS.md).
- Everything else (code, cab, garage, characters, landmarks, traffic cars, UI, sounds) was made for this project.

## Known limitations

- **iPhone not tested on a device.** iOS Safari was reviewed in code (audio unlock, safe areas, `dvh`, touch
  handling, WebGL 2 check); every phone test so far was on a non-iPhone device. The iPhone silent switch mutes the game's
  sound, and iOS has no vibration.
- **Portrait only:** landscape on a phone shows a "rotate your phone" overlay and pauses.
- **WebGL 2 required** (Safari 15+, current Chrome or Firefox); without it the page says so.
- **Sounds are synthesized placeholders** (engine, squeal, bumps, cash); there is no music.
- **Progress is saved in the browser** (`localStorage`); a private window starts fresh every time.
- **Lengths:** the per-objective ranges are tuned for an experienced player, and a first-time player runs
  slower. The phone column above comes from one run; the bots cover the spread.
- **Free roam after O10** has rides and upgrades (Lv5 is the post-game goal) but no new objectives.

## Docs

- [`docs/DESIGN.md`](docs/DESIGN.md): the design, objective tuning history, performance budget.
- [`docs/ART.md`](docs/ART.md): art direction, palette, asset pipeline.
- [`docs/AI_WORKFLOW.md`](docs/AI_WORKFLOW.md): how AI tools were used to build this.
- [`CLAUDE.md`](CLAUDE.md): the working rules given to Claude Code.
