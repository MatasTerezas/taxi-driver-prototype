import { afterEach, describe, expect, it, vi } from 'vitest';
import { OBJECTIVES, objectiveTiming } from '../config/objectives';
import { ridesTuning, TIP_RULES, type TipRuleData } from '../config/rides';
import { PAINTS, shopTuning, UPGRADE_IDS, type UpgradeId } from '../config/shop';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { TownGrid } from '../world/townGrid';
import { competentSec } from './floor';
import { Game } from './game';
import { upgradePrice } from './garage';

/**
 * Scripted headless bot runs (R4, DESIGN §9 timing safety): each ride objective played start to finish by a
 * simple autopilot on the real sim (car controller, collisions, traffic, rides, objective runner), once as
 * fast as possible (upgrades at the most the objective allows, full stick, no hesitation) and once slowly
 * (Lv0, 70% stick, 1.5 s pause before every move and in the shop). It turns around rather than reversing
 * and eases off before corners and stops, as a player does. Asserts 30–90 s and that every run ends (no
 * stuck state). The fast run is the empirical side of the 30 s floor tests in objectives.test.ts; neither
 * replaces human timing.
 */

const DT = 1 / 60;

/** Seeded RNG so a failing run can be replayed (Math.random drives spawns and destinations). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Style {
  /** Upgrade level of all three; -1 = the most the objective allows (its `maxLevels`). */
  level: number;
  /** Stick magnitude while driving. */
  stick: number;
  /** Seconds of hesitation before moving off after a stop, and in the shop. */
  hesitate: number;
  /** Ease off before corners at speed (default true). */
  cornerEase?: boolean;
}

const FAST: Style = { level: -1, stick: 1, hesitate: 0 };
const HUMAN: Style = { level: -1, stick: 0.6, hesitate: 0.8 };
const SLOW: Style = { level: 0, stick: 0.7, hesitate: 1.5 };

/** A plain autopilot: road routes by BFS, steering at a point two tiles ahead, stopping in zones. */
class Bot {
  private readonly field: Int16Array;
  private readonly path: Int32Array;
  private fieldTarget = -1;
  private wait = 0;
  private wasStopped = true;
  private shopTime = 0;
  /** O3 gate: on the straight south of the gate, heading north through it. */
  private gateRunUp = false;
  readonly input: InputState = { dirX: 0, dirZ: 1, magnitude: 0, brake: false, exit: false };

  constructor(
    private readonly g: Game,
    private readonly s: Style,
  ) {
    this.field = g.graph.makeField();
    this.path = new Int32Array(g.graph.size);
  }

  step(): void {
    const g = this.g;
    const r = g.rides;
    const inp = this.input;
    inp.magnitude = 0;
    inp.exit = false;
    const obj = g.objectives;
    const step = obj.stepData;
    if (step?.kind === 'glide' || step?.kind === 'card') return;
    if (g.mode === 'foot') {
      this.walk();
      return;
    }
    if (g.mode !== 'drive') return;
    // The shop (O7): browse, buy the cheapest thing on offer, leave.
    if (g.shop.open) {
      this.shopTime += DT;
      if (this.shopTime >= this.s.hesitate) this.shop();
      return;
    }
    this.shopTime = 0;
    // O2: the chevrons lead to the park kerb by the owner; stop there and get out.
    if (step?.kind === 'reachOwner' && !obj.owner.happy && obj.guideKind === 'park') {
      const gd = obj.guide;
      this.go(gd.target, gd.endX, gd.endZ, 3);
      if (g.car.canExit && Math.hypot(gd.endX - g.car.x, gd.endZ - g.car.z) <= 3.5) inp.exit = true;
      return;
    }
    if (step?.kind === 'gate') {
      this.gate();
      return;
    }
    if (step?.kind === 'buy') {
      const pad = this.padTile();
      this.go(pad, g.grid.centerX(g.graph.colOf(pad)), g.grid.centerZ(g.graph.rowOf(pad)), 2.5);
      return;
    }
    if (r.phase === 'boarding') return;
    if (r.phase === 'search') {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < r.passengers.length; i++) {
        const p = r.passengers[i];
        const sp = p && p.state === 'hailing' ? r.spots[p.spot] : undefined;
        if (!sp) continue;
        const d = g.graph.dist(this.cabTile(), sp.roadIndex);
        if (d >= 0 && d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const p = r.passengers[best];
      const sp = p ? r.spots[p.spot] : undefined;
      if (p && sp) this.go(sp.roadIndex, p.x, p.z, ridesTuning.pickupRadius * 0.6);
      return;
    }
    // Riding: stop at the next errand, else at the (nearer, for a carpool) drop-off zone.
    const errand = r.nextErrand;
    if (errand) {
      this.go(errand.roadIndex, errand.zoneX, errand.zoneZ, r.dropRadius * 0.5);
      return;
    }
    let d = r.destSpot;
    const d2 = r.dest2Spot;
    if (d && d2 && g.graph.dist(this.cabTile(), d2.roadIndex) < g.graph.dist(this.cabTile(), d.roadIndex)) d = d2;
    if (d) this.go(d.roadIndex, d.zoneX, d.zoneZ, r.dropRadius * 0.5);
  }

  /** Drive toward road tile `tile`, stopping within `stopR` of (x, z) (-1 = drive through). */
  private go(tile: number, x: number, z: number, stopR: number): void {
    const g = this.g;
    const c = g.car;
    const inp = this.input;
    const near = Math.hypot(x - c.x, z - c.z);
    if (stopR > 0 && near <= stopR) {
      this.wasStopped = true;
      this.wait = this.s.hesitate;
      return;
    }
    if (this.wasStopped && c.speed < 0.5) {
      this.wait -= DT;
      if (this.wait > 0) return;
    }
    this.wasStopped = false;
    if (tile !== this.fieldTarget) {
      g.graph.distancesFrom(tile, this.field);
      this.fieldTarget = tile;
    }
    const n = g.graph.trace(this.field, this.cabTile(), 0, 0, this.path);
    let tx = x;
    let tz = z;
    let corner = false;
    if (n > 2) {
      const ahead = this.path[2] ?? tile;
      tx = g.grid.centerX(g.graph.colOf(ahead));
      tz = g.grid.centerZ(g.graph.rowOf(ahead));
      // A turn within the next tiles: ease off at speed, as a player does before a corner.
      const a = this.path[0] ?? 0;
      const b = this.path[1] ?? 0;
      const cc = this.path[2] ?? 0;
      corner = b - a !== cc - b;
      // Turning: aim at the corner tile itself, not across the building on the inside of the turn.
      if (corner) {
        tx = g.grid.centerX(g.graph.colOf(b));
        tz = g.grid.centerZ(g.graph.rowOf(b));
      }
    }
    const dx = tx - c.x;
    const dz = tz - c.z;
    const len = Math.hypot(dx, dz) || 1;
    inp.dirX = dx / len;
    inp.dirZ = dz / len;
    // Target behind a slow cab: the controller would reverse all the way. Turn around instead (a player
    // steers sideways first), by asking for ~80° off the heading toward the target's side.
    const want = Math.atan2(inp.dirX, inp.dirZ);
    let err = want - c.yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    if (Math.abs(err) > Math.PI * 0.6 && (c.speed < 8 || c.reversing)) {
      const turn = c.yaw + Math.sign(err || 1) * Math.PI * 0.45;
      inp.dirX = Math.sin(turn);
      inp.dirZ = Math.cos(turn);
    }
    // Ease off for the last metres before a stop, as a player would.
    inp.magnitude = stopR > 0 && near < 14 ? Math.min(this.s.stick, 0.45) : corner && c.speed > 12 && this.s.cornerEase !== false ? Math.min(this.s.stick, 0.55) : this.s.stick;
    // A traffic car ahead in the cab's path, going its way: slow down behind it, as a player does.
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    for (const q of g.traffic.cars) {
      // Cars going the other way pass in their own lane (traffic.test.ts): only follow those going this way.
      if (!q.active || Math.sin(q.yaw) * fx + Math.cos(q.yaw) * fz < 0.5) continue;
      const along = (q.x - c.x) * fx + (q.z - c.z) * fz;
      if (along > 0 && along < 16 && Math.abs((q.x - c.x) * fz - (q.z - c.z) * fx) < 2.6) inp.magnitude = Math.min(inp.magnitude, along < 7 ? 0 : 0.3);
    }
  }

  /** On foot: to the scarf owner (O2), else back to the cab's door (the ring fills while standing there). */
  private walk(): void {
    const g = this.g;
    const o = g.objectives.owner;
    const toOwner = g.objectives.stepData?.kind === 'reachOwner' && o.active && !o.happy;
    const tx = toOwner ? o.x : g.doorX;
    const tz = toOwner ? o.z : g.doorZ;
    const dx = tx - g.walker.x;
    const dz = tz - g.walker.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.6) return;
    this.input.dirX = dx / d;
    this.input.dirZ = dz / d;
    this.input.magnitude = Math.min(1, this.s.stick + 0.3);
  }

  /** O3: a straight run north through the gate from the crossing four rows south of it (a real run-up). */
  private gate(): void {
    const g = this.g;
    const r = g.objectives;
    const col = g.grid.colAt(r.gateX);
    const startRow = g.grid.rowAt(r.gateZ) + 4;
    const row = g.grid.rowAt(g.car.z);
    if (!this.gateRunUp && g.grid.colAt(g.car.x) === col && row >= startRow) this.gateRunUp = true;
    if (!this.gateRunUp) {
      const x = g.grid.centerX(col);
      const z = g.grid.centerZ(startRow);
      this.go(g.graph.index(col, startRow), x, z, 4);
      if (Math.hypot(x - g.car.x, z - g.car.z) <= 4) this.gateRunUp = true;
      return;
    }
    this.go(g.graph.index(col, 1), g.grid.centerX(col), g.grid.centerZ(1), -1);
    if (row <= 1) this.gateRunUp = false;
  }

  private shop(): void {
    const g = this.g;
    // O7 asks for a colour: that first (a player follows the hint).
    const step = g.objectives.stepData;
    if (step?.kind === 'buy' && step.item === 'paint') for (const p of PAINTS) if (g.choosePaint(p.id) === 'bought') return g.shop.dismiss();
    for (const id of UPGRADE_IDS) if (g.buyUpgrade(id) === 'bought') return g.shop.dismiss();
    for (const p of PAINTS) if (g.choosePaint(p.id) === 'bought') return g.shop.dismiss();
    g.shop.dismiss();
  }

  private padTile(): number {
    const g = this.g;
    for (let i = 0; i < g.graph.size; i++) if (g.grid.rule(g.graph.colOf(i), g.graph.rowOf(i))?.kind === 'garagePad') return i;
    return -1;
  }

  private cabTile(): number {
    const g = this.g;
    return g.graph.index(g.grid.colAt(g.car.x), g.grid.rowAt(g.car.z));
  }
}

interface RunResult {
  id: string;
  profile: string;
  active: number;
  graceful: boolean;
  assist: boolean;
  rides: number;
  earned: number;
  /** The first ride: its time aboard (boarding to payout), the full-tip hold, and its tip rule. */
  rideSec: number;
  holdSec: number;
  rule: string;
}

function play(id: string, profile: Profile, seed: number): RunResult {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  const g = new Game(grid, new TileCollisionWorld(grid));
  const index = OBJECTIVES.findIndex((o) => o.id === id);
  const data = OBJECTIVES[index];
  const style = profile.style;
  // Levels: the tier cap (the most the shop sells here), or Lv0 for the slow profile.
  for (const u of UPGRADE_IDS) g.garage.state.levels[u] = style.level >= 0 ? style.level : (data?.maxLevels[u] ?? 0);
  // Money a player brings to O7's shop (enough for one thing, not everything).
  g.rides.wallet.money = 60;
  const r = g.objectives;
  r.start(index);
  g.mode = 'drive';
  const bot = new Bot(g, style);
  const rides0 = g.rides.wallet.ridesDone;
  const earned0 = g.rides.wallet.earned;
  let rideSec = -1;
  let holdSec = 0;
  let rule = '';
  for (let i = 0; i < 100 / DT && r.index === index; i++) {
    bot.step();
    g.step(bot.input, DT);
    if (g.rides.phase === 'riding' && g.rides.wallet.ridesDone === rides0) {
      rideSec = g.rides.tip.elapsed;
      holdSec = g.rides.tip.holdTime;
      rule = g.rides.rule;
    }
    g.consumeEvents();
    g.rides.consumeEvents();
    r.consumeEvents();
  }
  const row = r.log.run.rows.find((x) => x.id === id);
  return {
    id,
    profile: profile.name,
    active: row?.end !== null ? (row?.active ?? -1) : -1,
    graceful: row?.graceful ?? false,
    assist: row?.assist ?? false,
    rides: g.rides.wallet.ridesDone - rides0,
    earned: g.rides.wallet.earned - earned0,
    rideSec,
    holdSec,
    rule,
  };
}

interface Profile {
  name: 'fast' | 'human' | 'slow';
  style: Style;
}

/**
 * Three players (phase 7): `fast` = the perfect run at the tier cap; `human` = a typical player at the tier
 * cap (60% stick, ~0.8 s to get going after every stop and in the shop); `slow` = a cautious first-timer at Lv0.
 */
const PROFILES: readonly Profile[] = [
  { name: 'fast', style: FAST },
  { name: 'human', style: HUMAN },
  { name: 'slow', style: SLOW },
];
const SEEDS = [1234, 5678, 9012];
const RIDE_OBJECTIVES = ['O1', 'O4', 'O5', 'O6', 'O7', 'O8', 'O9', 'O10'];
const results: RunResult[] = [];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('bot runs (R4, phase 7): fast, human and slow play per ride objective, 3 seeds each', () => {
  for (const id of RIDE_OBJECTIVES) {
    for (const profile of PROFILES) {
      it(`${id} ${profile.name}`, () => {
        for (const seed of SEEDS) {
          const res = play(id, profile, seed + RIDE_OBJECTIVES.indexOf(id) * 17);
          results.push(res);
          const label = `${id} ${profile.name} seed ${seed}`;
          // Ends by itself (a stuck run would never finish its row), never at the 90 s cap (O8: its buzzer).
          expect(res.active, `${label} never ended`).toBeGreaterThan(0);
          expect(res.active, label).toBeLessThanOrEqual(objectiveTiming.endSec + 1);
          if (id === 'O8') expect(res.rides, label).toBeGreaterThan(0);
          else expect(res.graceful, `${label} hit the 90 s end`).toBe(false);
          // The floor: a competent player (1.3 × the perfect run) and every real profile take ≥ 30 s.
          const t = profile.name === 'fast' ? competentSec(res.active, objectiveTiming) : res.active;
          expect(t, label).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
          // Phase 8: a competent driver (1.3 × the fastest ride) keeps the full tip of a draining rule.
          const d: TipRuleData | undefined = res.rule ? TIP_RULES[res.rule as keyof typeof TIP_RULES] : undefined;
          if (profile.name === 'fast' && d?.drainSec !== undefined && res.rideSec > 0) {
            expect(competentSec(res.rideSec, objectiveTiming), `${label}: competent ride keeps the full tip (hold ${res.holdSec.toFixed(1)} s)`).toBeLessThanOrEqual(res.holdSec);
          }
        }
      }, 60_000);
    }
  }

  it('report', () => {
    const lines: string[] = [];
    const holds: string[] = [];
    let humanTotal = 0;
    for (const id of RIDE_OBJECTIVES) {
      const cells = PROFILES.map((p) => {
        const runs = results.filter((x) => x.id === id && x.profile === p.name);
        const t = runs.map((x) => x.active);
        const mean = t.reduce((a, b) => a + b, 0) / Math.max(1, t.length);
        if (p.name === 'human') humanTotal += mean;
        const flags = runs.some((x) => x.assist) ? '*' : ' ';
        if (p.name === 'fast') {
          const ride = runs.filter((x) => x.rideSec > 0);
          if (ride.length) holds.push(`${id} ${ride.map((x) => `${(x.rideSec * objectiveTiming.competentFactor).toFixed(0)}/${x.holdSec.toFixed(0)}`).join(' ')}`);
        }
        return `${p.name} ${mean.toFixed(1).padStart(5)} (${Math.min(...t).toFixed(0)}–${Math.max(...t).toFixed(0)})${flags}`;
      });
      // A real player from the fast run: ×1.25 matched the phone test on O1 (44.3 s), whose data is unchanged.
      const fast = results.filter((x) => x.id === id && x.profile === 'fast').map((x) => x.active);
      const player = (fast.reduce((a, b) => a + b, 0) / Math.max(1, fast.length)) * 1.25;
      const data = OBJECTIVES.find((o) => o.id === id);
      lines.push(`${id.padEnd(4)} ${cells.join('  ')}  player~${player.toFixed(0)} [${data?.rangeSec.join('–') ?? ''}]`);
    }
    console.log(`bot runs, mean (min–max) of ${SEEDS.length} seeds, * = an assist fired:\n${lines.join('\n')}\nhuman total, ride objectives: ${humanTotal.toFixed(0)} s\ncompetent ride s / full-tip hold s (fast × ${objectiveTiming.competentFactor}): ${holds.join(' · ')}`);
    expect(results.length).toBe(RIDE_OBJECTIVES.length * PROFILES.length * SEEDS.length);
  });
});

describe('cake calibration (DESIGN §9 O6, phase 7): the real sim at the O6 tier, no easing off before corners', () => {
  /**
   * Cake slices lost on one O6 ride, driving style only: traffic is off, because this bot has no eyes for a
   * car turning across a crossing, and a real crash rightly costs a slice (traffic.test.ts covers fairness).
   */
  function slicesLost(stick: number, seed: number): number {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
    const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
    const g = new Game(grid, new TileCollisionWorld(grid));
    const index = OBJECTIVES.findIndex((o) => o.id === 'O6');
    for (const u of UPGRADE_IDS) g.garage.state.levels[u] = OBJECTIVES[index]?.maxLevels[u] ?? 0;
    g.objectives.start(index);
    g.traffic.target = 0;
    g.mode = 'drive';
    const bot = new Bot(g, { level: -1, stick, hesitate: 0.3, cornerEase: false });
    let lost = 0;
    for (let i = 0; i < 100 / DT && g.objectives.index === index; i++) {
      bot.step();
      g.step(bot.input, DT);
      if (g.rides.phase === 'riding') lost = g.rides.tip.slicesLost;
      g.consumeEvents();
      g.rides.consumeEvents();
      g.objectives.consumeEvents();
    }
    return lost;
  }

  it('a brisk drive (70% stick) loses at most one slice; flat out without slowing down loses several', () => {
    const seeds = [101, 202, 303, 404, 505];
    const brisk = seeds.map((s) => slicesLost(0.7, s));
    const reckless = seeds.map((s) => slicesLost(1, s));
    console.log(`cake slices lost per ride: brisk 70% ${brisk.join(' ')} · flat out ${reckless.join(' ')}`);
    for (const n of brisk) expect(n).toBeLessThanOrEqual(1);
    expect(reckless.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(seeds.length);
  });
});


/** Instant spending at the garage (story runs): the cheapest level on sale while affordable, as the goal pill suggests. */
function spendAll(g: Game): void {
  for (;;) {
    let best: UpgradeId | null = null;
    let price = Infinity;
    for (const id of UPGRADE_IDS) {
      const p = g.garage.nextPrice(id);
      if (p >= 0 && p < price) {
        price = p;
        best = id;
      }
    }
    if (!best || g.buyUpgrade(best) !== 'bought') return;
  }
}

interface StoryResult {
  profile: string;
  rows: { id: string; active: number; graceful: boolean }[];
  total: number;
  /** Levels when the last objective ended, and what bringing every upgrade to Lv4 would still cost then. */
  levels: string;
  toLv4: number;
  money: number;
}

/**
 * The whole story on one save (phase 8): intro → O10 by the bot, spending at each objective start whatever the
 * garage sells (cheapest first). Answers: is the money enough to reach Lv4 on every upgrade by the end of
 * the story, and how long is the whole game for each profile.
 */
function story(profile: Profile, seed: number): StoryResult {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  const g = new Game(grid, new TileCollisionWorld(grid));
  const r = g.objectives;
  r.start(0);
  const bot = new Bot(g, profile.style);
  let index = r.index;
  for (let i = 0; i < 25 * 60 / DT && r.index < OBJECTIVES.length; i++) {
    bot.step();
    g.step(bot.input, DT);
    if (r.index !== index) {
      index = r.index;
      if (r.index < OBJECTIVES.length) spendAll(g);
    }
    g.consumeEvents();
    g.rides.consumeEvents();
    r.consumeEvents();
  }
  // What Lv4 everywhere still costs when the story ends (Lv5 is the post-game goal).
  let toLv4 = 0;
  for (const id of UPGRADE_IDS) for (let lv = g.garage.level(id) + 1; lv <= 4; lv++) toLv4 += upgradePrice(id, lv, ridesTuning, shopTuning);
  const rows = r.log.run.rows.map((x) => ({ id: x.id, active: x.active, graceful: x.graceful }));
  return {
    profile: profile.name,
    rows,
    total: rows.reduce((a, x) => a + x.active, 0),
    levels: UPGRADE_IDS.map((id) => `${id} ${g.garage.level(id)}`).join(', '),
    toLv4,
    money: g.rides.wallet.money,
  };
}

/** Phase 10: three story seeds per profile (one seed hid how often O6 reached its 90 s end). */
const STORY_SEEDS = [4242, 777, 31337];

describe('story runs (phase 8): the whole game on one save, intro → O10', () => {
  for (const profile of PROFILES) {
    it(`${profile.name}: finishes every objective, and the story pays for Lv4 on every upgrade`, () => {
      const fmt = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
      for (const seed of STORY_SEEDS) {
        const res = story(profile, seed);
        console.log(
          `story ${profile.name} seed ${seed}: total ${fmt(res.total)} (${res.total.toFixed(0)} s) · ${res.rows.map((x) => `${x.id} ${x.active.toFixed(0)}${x.graceful ? '!' : ''}`).join(' ')} · levels ${res.levels} · $${res.money} left, Lv4 needs $${res.toLv4}`,
        );
        expect(res.rows.map((x) => x.id)).toEqual(OBJECTIVES.map((o) => o.id));
        // O3 (and the rest) never needs the 90 s rescue for the fast player.
        if (profile.name === 'fast') expect(res.rows.filter((x) => x.graceful).map((x) => x.id)).toEqual([]);
        expect(res.money, `${profile.name} seed ${seed}: money left vs Lv4 still to buy`).toBeGreaterThanOrEqual(res.toLv4);
      }
    }, 240_000);
  }
});
