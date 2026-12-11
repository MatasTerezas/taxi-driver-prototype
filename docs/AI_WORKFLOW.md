# How AI tools were used

A curated, honest summary of how this prototype was built with AI. The raw material (a prompt log with every
major prompt verbatim, and one handoff file per session) stays local and out of the repo; this page is drawn from
it. Dates are December 2026.

## The setup

- **Claude Code** (Claude Opus 5.5, effort *high* by default) wrote the code, tests, docs and build scripts. I
  wrote the prompts, made the design calls, played every build on a real phone and decided what changed.
- **[`CLAUDE.md`](../CLAUDE.md)** holds the working rules, loaded at the start of every session. The ones that
  mattered most:
  - a **decision rule**: when a choice is open, pick what makes the game better while meeting every requirement
    exactly; extras only after the core loop is polished and within the performance budget; protect Feel and
    Intro/objectives first;
  - **approval gates**: design changes are proposed first and written into `docs/DESIGN.md` only once agreed;
    "stop and wait" means stop;
  - **verify before "done"**: typecheck, build, tests, no console errors, exercised in a browser, and say what
    was *not* verified (phone checks were mine). Never report an fps or a duration that wasn't measured;
  - **code rules**: strict TypeScript, tuning values in config files (never magic numbers), no per-frame
    allocations, every game state has an exit, requirement and objective IDs (R1–R4, O1–O10) in commits;
  - **effort levels**: *high* by default, *xhigh* only for controller feel, intro design and hard bugs, *medium*
    for small edits; Claude says when a task fits another level.
- **Sessions and handoffs.** Each phase ran in a fresh session with a ~200k-token context. At the end of a
  session (or of each part of a phase) Claude wrote a dated handoff (done, next, decisions, known bugs, how to
  verify, files touched). The next session read only `CLAUDE.md` and the newest handoff, so every session was
  self-contained and no session depended on chat history. I tracked context use myself; `CLAUDE.md` tells
  Claude not to comment on it.
- **Prompt log.** One entry per major prompt (verbatim, a one-line outcome, the tools used) as evidence of the
  workflow. Fourteen entries over the project.

## How a phase went

1. I wrote one prompt for the phase: status from my last phone test, then numbered parts (fixes first, then new
   work), each with the result I wanted and any decision already made.
2. Claude read the newest handoff, said in two lines where things stood, and worked part by part: code and tests,
   then a headless browser check, then a commit per part and an updated handoff.
3. Claude reported what it measured and how, and what was still pending, usually my phone test.
4. I played the build on my phone (often a full timed run from a fresh save, exported from the `?debug`
   timing table) and the findings became the next prompt.

| Phase | What it built |
|---|---|
| Kickoff | Brief summary, `CLAUDE.md` (adapted from rules I used on an earlier project), handoffs, prompt log, stack choice, `docs/DESIGN.md`, Blender MCP setup instructions |
| 1–2 | Greybox town, input (fixed-anchor joystick after the first phone test), arcade car controller, get-in ring (R1); ride system with pickup, route and payout (R2) |
| 3–4 | Garage shop and upgrades, then a progression rework (Lv0–5, escalating prices); art direction and the first Blender asset (the cab) |
| 5–6 | Objective framework as data, timing logger, intro, O1–O10, tip types, traffic, headless bot runs |
| 7–9 | Three rounds of design rework from my timed phone runs; town from CC0 kits; hero assets from Blender |
| 10–11 | Last timing trim, iOS Safari review, repo hygiene, README, GitHub Pages; errand names checked against where the stops can be |

## Blender MCP

Blender ran locally with the *MCP for Blender* add-on, and Claude Code drove it through `execute_blender_code`
(Python with `bpy`) and `look` (renders to check its own work). Every asset is built by a **committed script**
rather than by hand, so a rebuild is one call and the result is reviewable as code.

- **The cab** (phase 4): built in four Python steps plus three `look` renders, one iteration on the roof and
  the triangle count; 2.9k triangles, 26 KB after gltf-transform (meshopt). The game shows a box cab first and
  swaps the model in when it loads; if it fails, the box stays.
- **The town kit** (phase 8): four CC0 Kenney packs (licences checked on each official page and in each zip).
  `art/town_build.py` imports the pieces, samples each face's atlas colour, remaps it to the game's palette by
  role (roof, wall, trunk...), adds a white "tint key" so the game can recolour roofs per house, drops faces
  nobody sees, and scales everything to metres. Result: 18 pieces in an 80 KB file, placed from the tile map
  and drawn as one instanced mesh per piece.
- **Hero assets** (phase 9): the kits had no garage, no characters with separate limbs and no errand icons, so
  `art/hero_build.py` models them from bevelled primitives on the same palette material: a garage with roller
  doors, one character rig with eight accessories, a storefront awning and ten errand props, park and harbour
  landmarks, three traffic cars. 200 KB for all of it.
- **Snags:** Claude Code could not start the MCP server at first because `uvx` was installed after Claude Code
  launched and was not on its PATH (a direct socket test proved the add-on itself worked; connected the same day); later the add-on reported an older protocol version but
  still worked. Before publishing, a background `blender -b` script (`art/blend_clean.py`) stripped local paths
  that Blender stores inside `.blend` files.

## Tests and bots

- **Vitest for the pure game logic** (~245 tests): car handling at every upgrade level, the get-in ring, rides,
  tips, prices and pacing, save migration, collisions, the road graph, placement of every landmark off the road,
  and a guidance test that walks every step of every objective and checks it has an arrow and an on-road route.
- **Headless bot runs.** A simple autopilot plays each objective on the real simulation (car controller,
  collisions, traffic, rides, objective runner) with three player profiles (perfect, typical, cautious) and
  three seeds. The tests assert every run ends by itself (no stuck state), stays under 90 s, and that a
  competent player keeps the full tip. A **story run** plays the whole game on one save from the intro to O10,
  spending at the garage like a player, to check lengths and that the money reaches the planned upgrade tier.
- **Headless browser checks.** Claude drove a headless Edge over the DevTools protocol to load the game, jump to a
  situation through the `?debug` hooks and take screenshots: guidance arrows, storefronts, the fallback when a
  model file is missing, the WebGL 2 message, the production build under the Pages path. These use software
  rendering, so their fps was never reported.
- **The phone was the ground truth.** My full timed runs (10:59, 10:05, 10:04, 10:21 active) drove the retunes; the
  final one took 9:56 with every objective in range.
  The bots are a guide, not a player: in one run I was about as fast as the perfect bot on most objectives
  but 1.3–1.45 × slower on the drift and cake objectives, which the bots could not predict.

## What worked, what didn't

- **Worked:** data-driven objectives (each retune was a config edit plus a bot run); bots for catching stuck
  states and timing regressions before I played; committed Blender scripts; handoffs that made each session
  start cold without losing anything; Claude stating what it had not verified.
- **Needed a human:** feel (the joystick change came from my first phone test), readability (an emoji that
  read wrong, storefronts hidden behind houses, a garage sign that faded away), and real objective lengths.
  Several bugs were found by playing, not by tests: an edge arrow mirrored across the water by the camera's far
  plane, a route line that cut diagonally across town to an errand stop because it was aimed one phase too early. Claude then wrote tests that pin them down.
- **Trade-offs Claude flagged instead of hiding:** for example in phase 10, that my target total (10:30–10:45)
  and the typical-player bot ceiling (13:30) pull against each other, with the numbers for both.

## Representative prompts

Trimmed where marked; local paths, the earlier project's name and one word about an emoji were neutralized.

**Kickoff** (session 1):

```text
You are my coding agent for a game prototyper task. [...]
Step 1. Read the task brief in this folder. Summarize the requirements and scoring in your own words (short).
Step 2. Read my old rules file [from a previous project] (read-only, do not modify anything outside this folder).
Propose a new CLAUDE.md for THIS project: keep general working rules (communication, code quality, how to handle
handoffs), drop anything specific to the old project. Show me what you kept and what you dropped before writing it.
Step 3. Handoff protocol: store handoffs in .\handoffs\ [...] At session start, read ONLY the latest handoff.
Step 4. Create docs\ai-workflow\ and log each major prompt I give you plus a one-line outcome there.
Step 5. Propose a tech stack for a mobile-portrait web game [...] Then write docs\DESIGN.md [...]
Step 6. Tell me exactly how to set up Blender + Blender MCP on Windows for use with Claude Code (check the add-on's
current README, don't guess), but do not start building yet.
Do not write game code yet. Stop after this and wait for my approval.
```

**Real-phone feedback** (phase 1 follow-up):

```text
Real-phone feedback: the game feels great overall. One problem: the joystick base follows the thumb whenever
the finger moves past the stick radius, so my thumb wanders across the screen and I can't reach the Brake button.
Change to a fixed-anchor floating joystick (touch and mouse): [...]
```

**A rework from a timed run** (phase 7):

```text
Status: Phase 6 phone test done. Full timed run from a fresh save, total 10:59 active. Human timings (active s):
intro 23.5, O1 44.3, O2 41.9, O3 50.6, O4 52.0, O5 68.2, O6 90.0 (hit the 90 s end), O7 45.0, O8 90.0 (by design),
O9 63.5, O10 90.0 (hit the 90 s end). fps 60 on my phone. Everything works, but the issues below are design problems.
1. PASS-THROUGH CHECKPOINTS: players found them illogical [...]
4. CAKE (O6): far too sensitive [...] Calibrate with a test. A careful human driver must finish O6 in under 75 s.
7. EMOJI: the friends emoji looks wrong. Replace it [...] review every emoji/icon [...]
```

**Progression rework with measurable targets** (phase 4):

```text
3. Because the base top speed drops from 23 to 12, make speed-relative values fractions where it makes sense and
re-verify at EVERY level: driftMinSpeed (auto-drift must still trigger on sharp turns at Lv0 [...]), camera
look-ahead and zoom, tire marks, stopping distance against the 8 m pickup radius [...]. A slow car must still feel
snappy [...]. Report what you changed. All base and level numbers live in config so I can retune [...]
```

**Shipping** (phase 10):

```text
1. Trim O5 and O6 to about 65-70 s for an experienced player (a slower newcomer at 1.2x must stay under 90 s
without the rescue). Move that time to objectives with spare range [...] Re-run the bots [...] and report the numbers.
2. Hidden storefronts: on stops south of a road the house hides its own awning and prop. Fix it simply [...]
3. iOS Safari review (I may not have an iPhone to test): check audio unlock on first touch, safe-area insets,
100vh/dvh, touch-action and pointer events, WebGL2 limits, no vibrate dependence, the loading path and the fallback.
```

## Tools used

Claude Code (Read/Edit/Write, shell, web search and fetch for licence and add-on checks, a few subagents for
web lookups) · Blender with MCP for Blender · gltf-transform (meshopt) · Vitest · Vite · headless Microsoft Edge over
the DevTools protocol · git. Runtime dependencies are only three.js (plus lil-gui in the `?debug` build).
