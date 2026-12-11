# CLAUDE.md — Taxi Driver prototype (game prototyper task)

## Project
A relaxed, top-down taxi game for portrait phones in the browser: you walk to your cab, give people rides and buy upgrades with the fares.
This is a game prototyper task. The brief (a PDF in this folder, gitignored) is the source of truth;
`docs/DESIGN.md` is the agreed design. Deliverable: a Git link (plus a playable URL). The brief expects ~8 hours of effort,
so prefer the simplest thing that plays well.

## Decision rule
- When a choice is open, pick what makes the game better while still meeting every requirement in the brief exactly.
- Features beyond the brief only after the core loop is polished and within the performance budget (DESIGN §12).
- Protect Feel (35%) and Intro/objectives (25%) first; when time is short, cut elsewhere.

## Session start
1. This file loads automatically.
2. Read **only the newest** file in `handoffs/` (filenames sort chronologically). Ignore older handoffs unless the user asks for one.
3. No handoff yet? Read `docs/DESIGN.md` and the Status table below.
4. Say in 1–2 lines where things stand and what you will do next, then proceed (or wait, if the handoff says a decision is pending).

## Hard rules
- Write only inside this folder. Anything outside it (e.g. old projects) is read-only.
- Respect approval gates: when the user says "stop and wait", finish the current step, report, and stop. Do not start the next phase on your own.
- `Claude Code outputs/` belongs to the user (their saved answers). It is gitignored. Never read, edit, move or delete anything in it.
- `wrong_routing/` belongs to the user (their bug screenshots). It is gitignored. Never edit, move or delete anything in it (viewing is fine when they point to it).
- `wrong_stuff/` belongs to the user (their bug screenshots). It is gitignored. Never edit or move anything in it; viewing is fine when they point to it. Exception (user, 2026-12-09): the pictures in it may be deleted once the issues they show are fixed.
- `docs/DESIGN.md` is approved in full (v0.7, 2026-12-05). Objectives stay data-driven (timings, assists and buzzers in data files).
- **Published history (2026-12-11):** the history was rewritten once, before the first push (identifiers scrubbed, old `.blend` versions dropped). The original is a git bundle in `../backups/` (next to this folder, outside the repo; never push it). Never rewrite history or force-push again: fixes go in normal follow-up commits.
- No commits or pushes unless asked. Never commit secrets: API keys (e.g. Blender MCP integrations) live in env vars or Blender preferences, never in the repo.
- New dependency → one line saying why, in the prompt log or the handoff.
- Stop every dev/preview server and background process you start before you finish a turn, and verify nothing is left listening on ports 5173/4173 (a leftover Vite process blocked the user's phone test).

## Communication
- English, short. Result first, then details.
- Say what you verified and how (typecheck, build, test, browser, real phone) and what you did not verify. Never report fps or objective durations that were not measured.
- Ask only when blocked on a decision that is genuinely the user's. Otherwise pick a sensible default, state it in one line, and continue.
- When there are options, recommend one with the reason; do not hand over a menu.
- Design changes: propose first, then update `docs/DESIGN.md` once agreed.
- Flag scope creep against the ~8 h budget early.
- Don't comment on context-window usage; the user tracks it.

## Effort levels (Pro plan)
- **high** by default.
- **xhigh** sparingly: car controller / feel tuning, intro design, hard bugs.
- **medium** for simple tasks: copy and docs edits, renames, config tweaks, small mechanical changes.
- Claude can't switch its own level. When a task clearly fits a different level than the current one, say so in one line at the start, so the user can switch with `/model`.
- Subagents: set `effort` by the same rule (high by default, medium for searches and simple edits).

## Code quality
- TypeScript strict. No `any` without a comment saying why.
- Small modules with one job. Tuning values (car handling, camera, economy, objective timings) live in config/data files, not as magic numbers in logic.
- Per-frame code: no allocations (reuse vectors/objects), no DOM writes unless the value changed.
- Stay inside the performance budget (DESIGN §12). After adding geometry, materials or per-frame work, check the `?debug` numbers.
- Every game state has an exit: no stuck states (DESIGN §10).
- Touch first; keep the keyboard/mouse fallback working.
- Comments explain *why*. No commented-out code, no dead files.
- Fix root causes. If you ship a workaround, say so and log it as a known bug in the next handoff.
- Before calling anything done: typecheck and `npm run build` pass, no console errors on load, and the change was exercised in the browser.
  Changes to controls, camera, feel or performance also need a real-phone check — or say clearly that it is still pending.
- Reference brief IDs (R1–R4) and objective IDs (O1–O10) in commit messages, and in code comments where a module implements them.

## Handoffs — `handoffs/`
- **When:** whenever the user says they are switching or ending the session, or asks for a handoff. Offer one after a big milestone.
- **Filename:** `handoffs/YYYY-MM-DD_HHMM_short-topic.md` (local time, 24 h). Name order = time order; the newest is the last one.
- **At session start:** read only the newest handoff (see Session start).
- **Self-contained:** the next session has only this file and the handoff. Use file paths, not "as discussed".
- **Never edit an old handoff.** Corrections go in the next one.
- **Template:**

```markdown
# Handoff YYYY-MM-DD HH:MM — <topic>
## Done
## Next (ordered; item 1 is where the next session starts)
## Decisions (what + why)
## Known bugs / risks
## How to run / verify
## Files touched
## Waiting on the user
```

## AI workflow log — `docs/ai-workflow/`
- Reviewers score "AI workflow" (10%); this log is the evidence.
- Append one entry to `docs/ai-workflow/prompt-log.md` per **major** prompt: number, date, the prompt verbatim
  (long pasted material may be trimmed, marked `[trimmed]`), a one-line outcome, and the tools used.
- Major = starts or changes a phase, makes a design/tech decision, produces a deliverable, or uses a notable tool
  (Blender MCP, subagents, web research). Small follow-ups: fold into the next entry or skip.
- Append-only. Corrections go in a new entry.
- `docs/ai-workflow/` and `handoffs/` are **gitignored** (user's choice, 2026-12-03), so they stay local. Near the end, a cleaned summary gets published (user's plan); ask before publishing anything.
- Third-party assets and their licenses go in `docs/CREDITS.md` (CC0 only).

## Requirements (binding, from the brief)
| ID | Requirement |
|---|---|
| R1 Core | Getting in and out: the player boards by standing next to the cab while a visible cue fills; they can step out once the cab has stopped |
| R2 Core | Rides pay: find someone who wants a ride, stop to let them in, follow on-screen guidance to their stop, get paid |
| R3 Top priority | Handling: arcade-style, quick to learn with room to get good |
| R4 Design | 10 objectives of 30–90 s each, timed for real (**measured**), about 10–15 min together, teaching the core loop |
| Intro | Player input within the first 15 s; the intro is over by 60 s |
| Design / Controls | For a broad casual mobile audience; good-looking; polish over volume; controls that feel natural and rewarding |
| Platform | Portrait phones, in the browser. Deliverable: a Git repository link |

Scoring: Feel 35% · Intro & objectives 25% · Core loop (enter/exit, rides, tips, spending) 20% · Stability (no stuck states, stable mobile fps) 10% · AI workflow 10%.

## Tech stack (approved 2026-12-03 — DESIGN §2)
Three.js (WebGL2) + Vite + strict TypeScript · custom arcade car controller, no physics engine · DOM/CSS HUD · thin Web Audio wrapper ·
Vitest for pure logic · GitHub Pages for the playable build.
Controls: floating joystick + Brake/handbrake button + keyboard (WASD/arrows) for desktop (DESIGN §4).
Assets: `.glb`, optimized with gltf-transform. CC0-only kits (Kenney, Quaternius) for generic roads and props; Blender MCP for the cab,
characters and landmarks; one shared palette and lighting setup (DESIGN §13).

## Structure (update when it changes)
```
taxi-driver-prototype/
├── CLAUDE.md                               # this file
├── .gitignore
├── .mcp.json                               # Blender MCP server (project scope, no secrets)
├── *.pdf                                   # the brief (source of truth) — gitignored
├── Claude Code outputs/                    # the user's own files — gitignored, never touch
├── wrong_routing/                          # the user's bug screenshots — gitignored, never edit or move
├── wrong_stuff/                            # the user's bug screenshots — gitignored, never edit or move (may delete once fixed)
├── README.md                               # public overview: play link, controls, R1–R4, measured lengths, run/build
├── .github/workflows/deploy.yml            # GitHub Pages: npm ci, tests, Vite build, deploy
├── index.html, package.json, tsconfig.json, vite.config.ts (Pages base /taxi-driver-prototype/ for build/preview), .gitattributes
├── art/                                    # Blender sources (*.blend, town_build.py, hero_build.py, blend_clean.py strips local paths before commit); raw exports *.raw.glb and kits/ (CC0 zips) gitignored
├── public/assets/                          # optimized .glb: cab, town (kit), hero (garage, characters, landmarks, cars) — npm run assets:cab / assets:town / assets:hero
├── src/
│   ├── main.ts                             # wiring only: stage, game, views, input, HUD, loop, ?debug
│   ├── config/                             # ALL tuning + data: car, camera, foot, input, juice, render (light/palette), town (map), townArt (kit pieces + dressing rules), heroArt (hero pieces, pivots, character looks, landmark placement), rides (+ tip rules), shop (upgrades, paints, prices), ui, traffic, objectives (intro + O1–O10 as data, errands, level tiers)
│   ├── core/                               # math helpers, tile hash, fixed 60 Hz loop with interpolation
│   ├── input/                              # joystick, keyboard, buttons → one InputState (pure logic in stickMath.ts, stickTracker.ts)
│   ├── world/                              # town grid from data, circle-vs-tile collision, road graph (BFS routes, curb spots), town dressing (kit pieces from the map), landmarks (storefront + static landmark placement)
│   ├── game/                               # pure sim: car controller, walker, enter ring, unstick, rides (R2), route guide (BFS path + polyline), guidance targets (arrows), tips/fare, garage (upgrades, purchase rules), shop gate, save, objectives (R4 state machine), traffic, floor model, timing log, Game (modes); bot.test.ts = headless bot runs + whole-story runs; guidance.test.ts = every objective step has an arrow and an on-road route
│   ├── render/                             # three.js views: stage/lighting, town, cab (+ cabModel GLB loader), walker, ring, camera rig, tire marks, smoke, passengers, route, garage marker, objective markers (coins, owner, test-drive gate), traffic, cake box, errand beacons + signs (shared signTexture), town kit loader + instanced kit town (sector culling), greybox town (base + fallback), assetPack (GLB → named geometry), paletteMaterial (shared, tint key), characterRig (instanced character parts), landmarkView (storefronts + merged landmarks)
│   ├── audio/                              # Web Audio wrapper (synth engine, squeal, SFX)
│   ├── ui/                                 # DOM HUD: Brake/Exit, money + ride pill + coins, edge arrows, shop panel, goal hint, objective HUD (banner, hints, hand, card, Call cab)
│   └── debug/                              # ?debug overlay + lil-gui (lazy chunk) + live timing table / export
├── docs/
│   ├── DESIGN.md                           # design + performance budget
│   ├── ART.md                              # style guide: palette, light, shapes, budgets, naming, CC0 kits
│   ├── CREDITS.md                          # third-party CC0 packs
│   ├── AI_WORKFLOW.md                      # public, curated summary of the AI workflow
│   ├── screenshots/                        # README images (headless captures, compressed)
│   └── ai-workflow/prompt-log.md           # prompt log — gitignored, local only
└── handoffs/                               # dated session handoffs — gitignored, local only
```
Tests sit next to their module (`*.test.ts`). Commands: `npm run dev` · `npm run dev:phone` · `npm test` · `npm run build`.

## Status
| Item | Status |
|---|---|
| Brief summary, CLAUDE.md, handoffs/, prompt log | DONE |
| docs/DESIGN.md | APPROVED v0.7 (including objectives §9) |
| Git repo | DONE: `main` tracks `origin` (github.com/MatasTerezas/taxi-driver-prototype, public); history rewritten once before the first push, see Hard rules |
| Blender 5.3 + MCP for Blender add-on | Add-on installed and answering on port 9876 |
| Claude Code ↔ Blender MCP | CONNECTED 2026-12-03: `get_scene_info` via MCP returns the default scene |
| Phase 1: foundation + driving (greybox) | DONE 2026-12-04. Phone feedback 2026-12-05: feel good; fixed-anchor joystick; maxSpeed 23 / accelTau 1.3 |
| Phase 2: ride system R2 (greybox) | DONE 2026-12-05: free roam, pickup, route, drop-off, fare + regular tip, money HUD. Phone check DONE (all passed) |
| Phase 3: shop and upgrades | DONE 2026-12-05: garage shop, paint, prices from fares, coupon hook, goal hint, save. Phone check DONE (9/9) |
| Phase 4A: progression rework | DONE 2026-12-05: base 12 m/s / accelTau 2.0; Engine, Turbo, Tires Lv0–5; escalating prices; save v2; garage sign + arrow (phone check pending) |
| Phase 4B: art direction + hero cab | DONE 2026-12-05: docs/ART.md, Blender cab (2.9k tris, 26 KB GLB) in game with fallback (user's phone look check pending) |
| Phase 5A: fixes (wheels, rebase Lv0, pacing, reverse, arrows) | DONE 2026-12-06: committed; DESIGN v0.8 |
| Phase 5B: objective framework, timing logger, intro, O1–O3 | DONE 2026-12-06 (bot-verified in headless Edge; phone check + human timing runs pending); DESIGN v0.9, park moved NW |
| Phase 6A: fixes (coins, water, timing, floors, prices, Test drive) | DONE 2026-12-06; DESIGN v1.0 |
| Phase 6B: tip types, traffic, O4–O10, views, bot runs | DONE 2026-12-06; phone run 2026-12-07: 10:59 active, fps 60 |
| Phase 7: tiers + garage locks, errand stops, tip drain, cake, VIP, traffic, emoji, bot profiles | DONE 2026-12-07 (tests + bots + headless browser; phone timed run pending); DESIGN v1.2 |
| Phase 8A: O3 flow + soft lock, step guidance, routing fix, tip grace, Lv4 in O9–O10, timing | DONE 2026-12-08 (tests, bots, story runs, headless browser; phone timed run pending); DESIGN v1.3 |
| Phase 8B: town environment from CC0 kits (roads, houses, trees, props) | DONE 2026-12-08 (tests, headless browser screenshots; phone check pending); DESIGN v1.3 §13 |
| Phase 9A: carpool arrow fix, road edge art (quay, kerbs, plazas), run length ~11 min (new stops) | DONE 2026-12-09 (tests, bots, headless browser; phone timed run pending); DESIGN v1.4 |
| Phase 9B: hero assets (garage, characters, errand storefronts + landmarks, traffic cars) from Blender | DONE 2026-12-09 (tests, build, headless screenshots, fallback checked; phone run 2026-12-10: 10:21, fps good); DESIGN v1.5 |
| Phase 10A: O5/O6 trim (time to O3/O7), rooftop errand props, iOS Safari review | DONE 2026-12-10 (tests, 9 story bot runs, headless browser; phone timed run pending; no iPhone test); DESIGN v1.6 |
| Phase 10B: README, AI_WORKFLOW.md, repo hygiene (neutral wording, .blend paths), Pages workflow + base, fresh-clone test | DONE 2026-12-10 (build, preview under the Pages path, fresh clone: npm ci + tests + build) |
| Phase 11A: final phone run in README, errand names match their places (lens shop), README screenshots | DONE 2026-12-11 (phone run 9:56 active, 11/11 in range; tests, build, headless browser) |
| Phase 11B: history scrub (one time), push, GitHub Pages deploy | DONE 2026-12-11: every object scanned clean, rewritten clone passes npm ci + tests + build; live at https://matasterezas.github.io/taxi-driver-prototype/ (headless load checked; phone check on the live URL pending) |
