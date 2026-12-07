import { afterEach, describe, expect, it, vi } from 'vitest';
import { OBJECTIVES, objectiveTiming } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { PAINTS, UPGRADE_IDS } from '../config/shop';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { TownGrid } from '../world/townGrid';
import { Game } from './game';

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
const SLOW: Style = { level: 0, stick: 0.7, hesitate: 1.5 };

/** A plain autopilot: road routes by BFS, steering at a point two tiles ahead, stopping in zones. */
class Bot {
  private readonly field: Int16Array;
  private readonly path: Int32Array;
  private fieldTarget = -1;
  private wait = 0;
  private wasStopped = true;
  private shopTime = 0;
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
    if (g.mode !== 'drive') return;
    // The shop (O7): browse, buy the cheapest thing on offer, leave.
    if (g.shop.open) {
      this.shopTime += DT;
      if (this.shopTime >= this.s.hesitate) this.shop();
      return;
    }
    this.shopTime = 0;
    const step = g.objectives.stepData;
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
    // A traffic car ahead in the cab's path: slow down behind it, as a player does (never ram it).
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    for (const q of g.traffic.cars) {
      if (!q.active) continue;
      const along = (q.x - c.x) * fx + (q.z - c.z) * fz;
      if (along > 0 && along < 16 && Math.abs((q.x - c.x) * fz - (q.z - c.z) * fx) < 2.6) inp.magnitude = Math.min(inp.magnitude, along < 7 ? 0 : 0.3);
    }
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
  style: string;
  active: number;
  graceful: boolean;
  assist: boolean;
  rides: number;
  earned: number;
}

function play(id: string, style: Style, seed: number): RunResult {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  const g = new Game(grid, new TileCollisionWorld(grid));
  const data = OBJECTIVES.find((o) => o.id === id);
  for (const u of UPGRADE_IDS) g.garage.state.levels[u] = style.level >= 0 ? style.level : (data?.maxLevels[u] ?? 0);
  // Money a player brings to O7's shop (enough for one thing, not everything).
  g.rides.wallet.money = 60;
  const index = OBJECTIVES.findIndex((o) => o.id === id);
  const r = g.objectives;
  r.start(index);
  g.mode = 'drive';
  const bot = new Bot(g, style);
  const rides0 = g.rides.wallet.ridesDone;
  const earned0 = g.rides.wallet.earned;
  for (let i = 0; i < 100 / DT && r.index === index; i++) {
    bot.step();
    g.step(bot.input, DT);
    g.consumeEvents();
    g.rides.consumeEvents();
    r.consumeEvents();
  }
  const row = r.log.run.rows.find((x) => x.id === id);
  return {
    id,
    style: style === FAST ? 'fast' : 'slow',
    active: row?.end !== null ? (row?.active ?? -1) : -1,
    graceful: row?.graceful ?? false,
    assist: row?.assist ?? false,
    rides: g.rides.wallet.ridesDone - rides0,
    earned: g.rides.wallet.earned - earned0,
  };
}

const RIDE_OBJECTIVES = ['O1', 'O4', 'O5', 'O6', 'O7', 'O8', 'O9', 'O10'];
const results: RunResult[] = [];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('bot runs (R4): fastest and slow play per ride objective land in 30–90 s and always end', () => {
  for (const id of RIDE_OBJECTIVES) {
    for (const style of [FAST, SLOW]) {
      const name = style === FAST ? 'fast' : 'slow';
      it(`${id} ${name}`, () => {
        const res = play(id, style, 1234 + RIDE_OBJECTIVES.indexOf(id) * 17 + (style === FAST ? 0 : 7));
        results.push(res);
        // Ends (a stuck run would never finish its row).
        expect(res.active, `${id} ${name} never ended`).toBeGreaterThan(0);
        expect(res.active).toBeLessThanOrEqual(objectiveTiming.endSec + 1);
        expect(res.active).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
        // The fastest run finishes by itself; only O8 runs to its clock.
        if (style === FAST && id !== 'O8') expect(res.graceful, `${id} fast needed the 90 s end`).toBe(false);
        if (id === 'O8') expect(res.rides).toBeGreaterThan(0);
      }, 30_000);
    }
  }

  it('report', () => {
    const lines = results.map(
      (x) => `${x.id.padEnd(4)} ${x.style}  ${x.active.toFixed(1).padStart(5)} s  rides ${x.rides}  $${x.earned}${x.assist ? '  assist' : ''}${x.graceful ? '  90s-end' : ''}`,
    );
    console.log(`bot runs (seeded):\n${lines.join('\n')}`);
    expect(results.length).toBe(RIDE_OBJECTIVES.length * 2);
  });
});

describe('cake calibration (DESIGN §9 O6, phase 7): the real sim at the O6 tier, no easing off before corners', () => {
  /** Cake slices lost on one O6 ride. */
  function slicesLost(stick: number, seed: number): number {
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed));
    const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
    const g = new Game(grid, new TileCollisionWorld(grid));
    const index = OBJECTIVES.findIndex((o) => o.id === 'O6');
    for (const u of UPGRADE_IDS) g.garage.state.levels[u] = OBJECTIVES[index]?.maxLevels[u] ?? 0;
    g.objectives.start(index);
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
