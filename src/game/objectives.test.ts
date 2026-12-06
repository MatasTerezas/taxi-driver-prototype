import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { INTRO_COINS, OBJECTIVES, objectiveTiming, type ObjectiveData, type PlaceId } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { shopTuning, type UpgradeId } from '../config/shop';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { UNREACHABLE } from '../world/roadGraph';
import { TownGrid } from '../world/townGrid';
import { Game } from './game';
import { applyUpgrades } from './garage';
import type { ObjectiveRunner } from './objectives';

const DT = 1 / 60;
const IDLE: InputState = { dirX: 0, dirZ: -1, magnitude: 0, brake: false, exit: false };

function makeGame(): Game {
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  return new Game(grid, new TileCollisionWorld(grid));
}

function obj(id: ObjectiveData['id']): ObjectiveData {
  const o = OBJECTIVES.find((x) => x.id === id);
  if (!o) throw new Error(`no objective ${id}`);
  return o;
}

function tuningAt(levels: Record<UpgradeId, number>): typeof carTuning {
  const t = { ...carTuning };
  applyUpgrades(carTuning, levels, t);
  return t;
}

const px = (r: ObjectiveRunner, id: PlaceId): number => r.placeX(id);
const pz = (r: ObjectiveRunner, id: PlaceId): number => r.placeZ(id);

/**
 * Fastest-possible model for the 30 s floors (DESIGN §9): road distance (the cab can't cut through blocks;
 * minus one tile, since it can stop anywhere in the end tiles) at the level's top speed from the first metre,
 * plus the launch lag (accelTau) for each standing start, no cornering loss, walking at full run speed
 * in straight lines, and only the fixed interaction times (exit delay, ring fill, hop-in, shop open delay).
 */
function driveLeg(steps: number, t: typeof carTuning, standingStart: boolean): number {
  return Math.max(0, steps * TILE_SIZE - TILE_SIZE) / t.maxSpeed + (standingStart ? t.accelTau : 0);
}

describe('objective data (R4, DESIGN §8–9)', () => {
  it('hints stay at most 4 words, and every objective has a name, steps and a sane range', () => {
    for (const o of OBJECTIVES) {
      expect(o.name.length).toBeGreaterThan(0);
      expect(o.steps.length).toBeGreaterThan(0);
      expect(o.rangeSec[0]).toBeGreaterThanOrEqual(o.id === 'intro' ? 0 : 30);
      expect(o.rangeSec[1]).toBeLessThanOrEqual(o.id === 'intro' ? 60 : 90);
      expect(o.targetSec).toBeGreaterThanOrEqual(o.rangeSec[0]);
      expect(o.targetSec).toBeLessThanOrEqual(o.rangeSec[1]);
      for (const s of o.steps) {
        if (!('hints' in s)) continue;
        for (const h of Object.values(s.hints)) {
          if (!h) continue;
          expect(h.text.split(/\s+/).length, `${o.id}: "${h.text}"`).toBeLessThanOrEqual(objectiveTiming.hintMaxWords);
        }
      }
    }
  });

  it('places sit where the map says: coins and gate on roads, the owner in the park', () => {
    const g = makeGame();
    const r = g.objectives;
    const grid = g.grid;
    for (const c of INTRO_COINS) {
      expect(grid.isDrivable(grid.colAt(r.tileX(c.col)), grid.rowAt(r.tileZ(c.row)))).toBe(true);
    }
    const gc = grid.colAt(r.gateX);
    const gr = grid.rowAt(r.gateZ);
    // Gate across a north–south street (the pass is a z crossing): road above and below, buildings beside.
    expect(grid.isRoad(gc, gr) && grid.isRoad(gc, gr - 1) && grid.isRoad(gc, gr + 1)).toBe(true);
    expect(grid.isRoad(gc - 1, gr) || grid.isRoad(gc + 1, gr)).toBe(false);
    expect(grid.rule(grid.colAt(px(r, 'scarfOwner')), grid.rowAt(pz(r, 'scarfOwner')))?.kind).toBe('park');
  });

  it('intro: the passenger waits ~65 m ahead of the cab and the ride is ~1 block with two turns', () => {
    const g = makeGame();
    const r = g.objectives;
    const pick = g.rides.spots[g.rides.nearestSpot(px(r, 'introPassenger'), pz(r, 'introPassenger'))];
    const dest = g.rides.spots[g.rides.nearestSpot(px(r, 'introDest'), pz(r, 'introDest'))];
    expect(pick && dest).toBeTruthy();
    if (!pick || !dest) return;
    expect(Math.hypot(pick.x - px(r, 'introPassenger'), pick.z - pz(r, 'introPassenger'))).toBeLessThan(4);
    const ahead = pick.x - g.car.x;
    expect(ahead).toBeGreaterThan(50);
    expect(ahead).toBeLessThan(80);
    const f = g.graph.makeField();
    g.graph.distancesFrom(pick.roadIndex, f);
    const meters = (f[dest.roadIndex] ?? UNREACHABLE) * TILE_SIZE;
    // ~12 s at the Lv0 cruise speed (DESIGN §8 retune: the 21–36 s beat incl. stop and drop-off).
    expect(meters).toBeGreaterThanOrEqual(90);
    expect(meters).toBeLessThanOrEqual(140);
  });

  it('duration-sized rides fit the town at Lv0 and Lv5 (B3: a faster cab gets a longer route)', () => {
    const g = makeGame();
    const f = g.graph.makeField();
    const seconds = 20;
    for (const lv of [0, 5]) {
      const t = tuningAt({ engine: lv, turbo: lv, tires: lv });
      const target = seconds * ridesTuning.cruiseSpeedFrac * t.maxSpeed;
      let fits = 0;
      for (const from of g.rides.spots) {
        g.graph.distancesFrom(from.roadIndex, f);
        const ok = g.rides.spots.some((s) => Math.abs((f[s.roadIndex] ?? UNREACHABLE) * TILE_SIZE - target) <= target * 0.2);
        if (ok) fits++;
      }
      // From nearly every pickup there is a drop-off of the right length (a few corner spots get the closest).
      expect(fits / g.rides.spots.length).toBeGreaterThan(0.9);
    }
  });
});

describe('30 s floors by layout (DESIGN §9 timing safety)', () => {
  it('O2 Lost & Found: from any O1 drop-off the rule allows, the fastest run takes ≥ 30 s', () => {
    const g = makeGame();
    const r = g.objectives;
    const o1 = obj('O1');
    const o2 = obj('O2');
    const dest = o1.ride?.dest;
    expect(dest?.kind).toBe('duration');
    const minSteps = Math.ceil((dest?.kind === 'duration' ? (dest.farFromParkMeters ?? 0) : 0) / TILE_SIZE);
    const reach = o2.steps.find((s) => s.kind === 'reachOwner');
    const reachRadius = reach?.kind === 'reachOwner' ? reach.reachRadius : 0;
    const t = tuningAt(o2.maxLevels);
    const kerbs: number[] = [];
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) kerbs.push(i);
    const f = g.graph.makeField();
    let floor = Infinity;
    let allowed = 0;
    for (const s of g.rides.spots) {
      if (r.parkSteps(s.roadIndex) < minSteps) continue;
      allowed++;
      g.graph.distancesFrom(s.roadIndex, f);
      for (const k of kerbs) {
        const steps = f[k] ?? UNREACHABLE;
        if (steps === UNREACHABLE) continue;
        const kx = g.grid.centerX(g.graph.colOf(k));
        const kz = g.grid.centerZ(g.graph.rowOf(k));
        // The cab can stop anywhere in the kerb tile; the driver steps out ~2 m beside it.
        const walk = Math.max(0, Math.hypot(kx - px(r, 'scarfOwner'), kz - pz(r, 'scarfOwner')) - TILE_SIZE / 2 - 2 - reachRadius);
        const total =
          driveLeg(steps, t, true) + carTuning.exitDelay + (2 * walk) / footTuning.runSpeed + footTuning.ringFillTime + footTuning.hopInTime;
        floor = Math.min(floor, total);
      }
    }
    expect(allowed).toBeGreaterThan(3);
    expect(floor).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
  });

  it('O3 First Upgrade: park → gate → garage → gate at the best levels O3 allows takes ≥ 30 s', () => {
    const g = makeGame();
    const r = g.objectives;
    const o3 = obj('O3');
    const t0 = tuningAt({ engine: 0, turbo: 0, tires: 0 });
    // The upgraded leg: Engine at its cap and a Turbo level on top, faster than anything O3 can afford.
    const tUp = tuningAt({ ...o3.maxLevels, turbo: o3.maxLevels.turbo + 1 });
    const gate = g.graph.index(g.grid.colAt(r.gateX), g.grid.rowAt(r.gateZ));
    const f = g.graph.makeField();
    g.graph.distancesFrom(gate, f);
    let toPark = Infinity;
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) toPark = Math.min(toPark, f[i] ?? UNREACHABLE);
    let toPad = Infinity;
    for (let row = 0; row < g.grid.rows; row++) {
      for (let col = 0; col < g.grid.cols; col++) {
        if (g.grid.rule(col, row)?.kind === 'garagePad') toPad = Math.min(toPad, f[g.graph.index(col, row)] ?? UNREACHABLE);
      }
    }
    const floor =
      driveLeg(toPark, t0, true) + driveLeg(toPad, t0, false) + shopTuning.openDelay + driveLeg(toPad, tUp, true);
    expect(floor).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    // And not absurdly long for a first-timer (~1.7× the fastest run, DESIGN §9 range 35–55 s).
    expect(floor).toBeLessThan(34);
  });
});

function runFor(g: Game, seconds: number, input: InputState = IDLE): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    g.step(input, DT);
    g.consumeEvents();
    g.rides.consumeEvents();
  }
}

describe('objective runner: every step has an exit (DESIGN §10)', () => {
  it('runs intro → O1 → O2 → O3 → free roam, with graceful 90 s ends and timing rows', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(0);
    expect(r.current?.id).toBe('intro');
    expect(r.inputLocked).toBe(true);
    runFor(g, 3);
    expect(r.inputLocked).toBe(false);
    expect(r.stepData?.kind).toBe('enterCab');

    // Get in (as if the ring filled), drive up to the waiting passenger and stop.
    g.mode = 'drive';
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('coins');
    const p = g.rides.passengers.find((q) => q.state === 'hailing');
    expect(p).toBeTruthy();
    g.car.teleport(p?.x ?? 0, (p?.z ?? 0) + 3, Math.PI / 2);
    runFor(g, 3);
    expect(r.stepData?.kind).toBe('ride');
    expect(g.rides.phase).toBe('riding');
    g.rides.skipRide(g.car);
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('card');
    runFor(g, 3.1);
    expect(r.current?.id).toBe('O1');
    expect(g.progress.objective).toBe(1);

    // O1 idle: the assist fires at 75 s, the graceful end at 90 s.
    runFor(g, 76);
    expect(r.log.current?.assist).toBe(true);
    runFor(g, 15);
    expect(r.current?.id).toBe('O2');
    const o1Row = r.log.run.rows.find((x) => x.id === 'O1');
    expect(o1Row?.graceful).toBe(true);

    // O2 on foot and idle: the owner takes the scarf and the driver ends up in the cab.
    g.car.speed = 0;
    g.mode = 'foot';
    const money = g.rides.wallet.money;
    runFor(g, 91);
    expect(r.current?.id).toBe('O3');
    expect(g.mode).toBe('drive');
    expect(g.rides.wallet.money).toBeGreaterThan(money);

    // O3 idle: the coupon's free upgrade is applied, the gate counts as passed, then free roam.
    runFor(g, 91);
    expect(r.current).toBeNull();
    expect(g.garage.state.levels.engine).toBe(1);
    expect(g.progress.objective).toBe(OBJECTIVES.length);
    expect(r.log.run.rows.map((x) => x.id)).toEqual(['intro', 'O1', 'O2', 'O3']);
    expect(r.log.run.rows.every((x) => x.end !== null)).toBe(true);
    // Free roam restores the normal ride settings.
    expect(g.rides.plan.hailCap).toBe(ridesTuning.maxHailing);
  });

  it('O3 gate: the first pass records the speed; after the upgrade a faster pass completes it', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O3'));
    g.mode = 'drive';
    const cross = (speed: number): void => {
      g.car.teleport(r.gateX, r.gateZ - 0.2, 0);
      g.car.speed = speed;
      g.car.vz = speed;
      runFor(g, 4 / 60);
    };
    cross(13);
    expect(r.stepData?.kind).toBe('buy');
    expect(r.gateBest).toBeGreaterThan(10);
    expect(g.garage.state.coupons).toBe(1);
    g.buyUpgrade('engine');
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('gate');
    cross(5);
    expect(r.stepData?.kind).toBe('gate');
    cross(r.gateBest + 2);
    expect(r.current).toBeNull();
  });

  it('a reload resumes the saved objective; index 0 restarts the intro with a new timing run', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(2);
    expect(r.current?.id).toBe('O2');
    r.start(0);
    expect(r.current?.id).toBe('intro');
    expect(r.log.run.rows).toHaveLength(1);
  });
});
