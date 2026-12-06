import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { INTRO_COINS, introCoinTuning, OBJECTIVES, objectiveTiming, type ObjectiveData, type PlaceId } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { shopTuning, UPGRADE_IDS, UPGRADE_MAX_LEVEL, type UpgradeId } from '../config/shop';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { UNREACHABLE } from '../world/roadGraph';
import { TownGrid } from '../world/townGrid';
import { Game } from './game';
import { driveLegSec, rideFloorSec, type FloorTuning } from './floor';
import { applyUpgrades, upgradePrice } from './garage';
import { computeFare, tipMaxPct } from './tips';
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

/** The shared floor model (src/game/floor.ts, DESIGN §9): one road leg flat out. */
function driveLeg(steps: number, t: typeof carTuning, standingStart: boolean): number {
  return driveLegSec(steps, t, TILE_SIZE, standingStart);
}

/** Road tiles of the garage pad (the shop opens there). */
function padTiles(g: Game): number[] {
  const out: number[] = [];
  for (let row = 0; row < g.grid.rows; row++) {
    for (let col = 0; col < g.grid.cols; col++) if (g.grid.rule(col, row)?.kind === 'garagePad') out.push(g.graph.index(col, row));
  }
  return out;
}

function floorTuning(o: ObjectiveData): FloorTuning {
  // The best handling the objective allows, plus a Turbo level on top for safety.
  return { base: tuningAt(LV0), best: tuningAt({ ...o.maxLevels, turbo: Math.min(5, o.maxLevels.turbo + 1) }), rides: ridesTuning, tile: TILE_SIZE };
}

const LV0 = { engine: 0, turbo: 0, tires: 0 };

/** Every engine level up to the objective's cap: route sizing must hold at each (the cab may have any). */
function engineLevels(o: ObjectiveData): number[] {
  return Array.from({ length: o.maxLevels.engine + 1 }, (_, i) => i);
}

/** Lower bound on the distance a planned ride makes the cab drive: road route minus one tile per leg. */
function drivenMin(g: Game): number {
  return g.rides.routeMeters - (g.rides.viaCount + 1) * TILE_SIZE;
}

/** Configures the ride plan for an objective at an engine level, as the runner does. */
function planFor(g: Game, o: ObjectiveData, engine: number): number {
  const id = OBJECTIVES.indexOf(o);
  g.objectives.start(id);
  g.garage.state.levels.engine = engine;
  applyUpgrades(carTuning, g.garage.state.levels, g.carTuning);
  runFor(g, DT);
  return g.rides.plan.destMeters;
}

describe('objective data (R4, DESIGN §8–9)', () => {
  it('hints stay at most 4 words, and every objective has a name, steps and a sane range', () => {
    for (const o of OBJECTIVES) {
      expect(o.name.length).toBeGreaterThan(0);
      expect(o.steps.length).toBeGreaterThan(0);
      expect(o.rangeSec[0]).toBeGreaterThanOrEqual(o.id === 'intro' ? 0 : 30);
      // O8's buzzer ends it at 90 s exactly; a frame over still counts as in range.
      expect(o.rangeSec[1]).toBeLessThanOrEqual(o.id === 'intro' ? 60 : o.end === 'buzzer' ? 91 : 90);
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

  it('length-sized routes are always delivered, Lv0 to Lv5: checkpoints fill in when the town is too small', () => {
    const g = makeGame();
    const plan = g.rides.plan;
    for (const lv of [0, 5]) {
      const v = tuningAt({ engine: lv, turbo: 0, tires: 0 }).maxSpeed;
      for (const sec of [20, 30, 40]) {
        plan.destKind = 'meters';
        plan.directOnly = false;
        plan.destMeters = sec * v;
        let vias = 0;
        for (let i = 0; i < g.rides.spots.length; i++) {
          g.rides.planFrom(i);
          expect(drivenMin(g), `Lv${lv} ${sec} s from spot ${i}`).toBeGreaterThanOrEqual(plan.destMeters);
          // Not absurdly long either: within the slack (+ one tile per leg of rounding).
          expect(g.rides.routeMeters).toBeLessThanOrEqual((plan.destMeters + (g.rides.viaCount + 2) * TILE_SIZE) * (1 + ridesTuning.routeSlack));
          vias += g.rides.viaCount;
        }
        if (lv === 0 && sec === 20) expect(vias).toBeLessThan(g.rides.spots.length);
      }
    }
  });
});

/**
 * Upper bound on what an objective can pay (DESIGN §7 pacing, §9 maxLevels): each ride at its longest
 * possible route (all slack and checkpoint rounding) at the fastest engine the objective allows, with the
 * largest tip its rule can reach, plus coins and rewards.
 */
function incomeMax(g: Game, o: ObjectiveData): number {
  let money = 0;
  if (o.id === 'intro') money += INTRO_COINS.length * introCoinTuning.value;
  for (const s of o.steps) if (s.kind === 'reachOwner') money += s.reward;
  money += o.bonus ?? 0;
  const ride = o.ride;
  if (!ride) return money;
  let meters = 0;
  if (ride.dest.kind === 'place') {
    const r = g.objectives;
    const from = g.rides.spots[g.rides.nearestSpot(r.placeX(ride.spawnAt ?? 'introPassenger'), r.placeZ(ride.spawnAt ?? 'introPassenger'))];
    const to = g.rides.spots[g.rides.nearestSpot(r.placeX(ride.dest.place), r.placeZ(ride.dest.place))];
    meters = from && to ? g.graph.dist(from.roadIndex, to.roadIndex) * TILE_SIZE : 0;
  } else {
    const v = tuningAt({ ...LV0, engine: o.maxLevels.engine }).maxSpeed;
    meters = (ride.dest.fastestSec * v + (ridesTuning.maxVia + 2) * TILE_SIZE) * (1 + ridesTuning.routeSlack);
  }
  const fare = computeFare(meters, ridesTuning);
  return money + (fare + Math.ceil(fare * tipMaxPct(ride.tipRule))) * (o.ridesMax ?? 1);
}

/** Levels of one upgrade that `money` (plus coupons) buys, cheapest first: an upper bound per upgrade. */
function affordable(g: Game, id: UpgradeId, money: number, coupons: number): number {
  let lv = 0;
  let left = money;
  while (lv < UPGRADE_MAX_LEVEL) {
    const price = coupons > 0 ? 0 : upgradePrice(id, lv + 1, ridesTuning, shopTuning);
    if (coupons > 0) coupons--;
    else if (price > left) break;
    else left -= price;
    lv++;
  }
  void g;
  return lv;
}

/** Most money a player can hold when objective `id` starts (nothing spent). */
function moneyBefore(g: Game, id: ObjectiveData['id']): number {
  let money = 0;
  for (const o of OBJECTIVES) {
    if (o.id === id) return money;
    money += incomeMax(g, o);
  }
  return money;
}

/** Handling of every level mix `money` and `coupons` can buy, cheapest levels first per upgrade. */
function affordableTunings(money: number, coupons: number): (typeof carTuning)[] {
  const out: (typeof carTuning)[] = [];
  for (let e = 0; e <= UPGRADE_MAX_LEVEL; e++) {
    for (let t = 0; t <= UPGRADE_MAX_LEVEL; t++) {
      // A coupon pays for the dearest level in the mix (the best case for the player).
      const prices: number[] = [];
      for (let l = 1; l <= e; l++) prices.push(upgradePrice('engine', l, ridesTuning, shopTuning));
      for (let l = 1; l <= t; l++) prices.push(upgradePrice('turbo', l, ridesTuning, shopTuning));
      prices.sort((a, b) => b - a);
      const total = prices.slice(coupons).reduce((s2, p) => s2 + p, 0);
      if (total <= money) out.push(tuningAt({ engine: e, turbo: t, tires: 0 }));
    }
  }
  return out;
}

describe('pacing vs levels (DESIGN §7, §9 maxLevels)', () => {
  it('the intro cannot pay for Lv1, so O1 is driven at Lv0', () => {
    const g = makeGame();
    const intro = obj('intro');
    for (const id of UPGRADE_IDS) expect(incomeMax(g, intro)).toBeLessThan(upgradePrice(id, 1, ridesTuning, shopTuning));
  });

  it("every objective's maxLevels covers anything the money before it (and its coupon) could buy", () => {
    const g = makeGame();
    let money = 0;
    let coupons = 0;
    for (const o of OBJECTIVES) {
      const own = o.steps.some((s) => s.kind === 'buy' && s.coupon) ? 1 : 0;
      for (const id of UPGRADE_IDS) {
        expect(o.maxLevels[id], `${o.id} ${id} with $${money.toFixed(0)}`).toBeGreaterThanOrEqual(affordable(g, id, money, coupons + own));
      }
      money += incomeMax(g, o);
      coupons += own;
    }
  });
});

describe('30 s floors (DESIGN §9 timing safety): the fastest possible run of every objective', () => {
  it('O1 Find a Fare: every passenger it can offer, at every level it allows, takes ≥ 30 s flat out', () => {
    const g = makeGame();
    const o1 = obj('O1');
    const ride = o1.ride;
    if (!ride?.pickupSec || ride.dest.kind !== 'duration') throw new Error('O1 is a sized ride');
    expect(rideFloorSec(ride, floorTuning(o1))).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    for (const engine of engineLevels(o1)) {
      const meters = planFor(g, o1, engine);
      const plan = g.rides.plan;
      expect(plan.directOnly).toBe(true);
      // Every pickup the search can offer from any cab position: by road at least the minimum away, with a
      // direct ride long enough. The spawn first looks up to the maximum and only then relaxes the maximum
      // (never the minimum or the ride), so it always finds its three choices among these.
      const offered = new Set<number>();
      let relaxed = 0;
      let cabs = 0;
      for (let cab = 0; cab < g.graph.size; cab++) {
        if (!g.graph.isDrivable(cab)) continue;
        cabs++;
        let inRange = 0;
        let beyond = 0;
        for (let i = 0; i < g.rides.spots.length; i++) {
          const sp = g.rides.spots[i];
          if (!sp) continue;
          const m = g.graph.dist(cab, sp.roadIndex) * TILE_SIZE;
          if (m < plan.pickupRoadMin) continue;
          g.rides.planFrom(i);
          if (g.rides.viaCount > 0 || drivenMin(g) < meters) continue;
          offered.add(i);
          if (m <= plan.pickupRoadMax) inRange++;
          else beyond++;
        }
        expect(inRange + beyond, `cab tile ${cab}, engine Lv${engine}`).toBeGreaterThanOrEqual(o1.hailing);
        if (inRange < o1.hailing) relaxed++;
      }
      // Findable: from most of the town the three choices sit within the search range.
      expect(relaxed / cabs, `engine Lv${engine}: ${relaxed} of ${cabs} cab tiles relax the range`).toBeLessThan(0.25);
      // ...and each of them, planned for real, is a direct ride at least `fastestSec` flat out.
      for (const i of offered) {
        g.rides.planFrom(i);
        expect(g.rides.viaCount).toBe(0);
        expect(drivenMin(g)).toBeGreaterThanOrEqual(meters);
      }
    }
  });

  it('every objective has a floor model, and it is ≥ 30 s (O8 is a fixed 90 s)', () => {
    for (const o of OBJECTIVES) {
      if (o.id === 'intro') continue;
      if (o.end === 'buzzer') {
        // Fixed length: it can't end before the buzzer (no step completes it).
        expect(o.steps.every((s) => s.kind === 'ride' && s.chain)).toBe(true);
        continue;
      }
      expect(o.floor, `${o.id} declares a floor`).toBe(true);
      if (o.ride) expect(rideFloorSec(o.ride, floorTuning(o)), o.id).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    }
  });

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
    // O1's fare lands as O2 starts, so the cab leaves the drop-off at O1's levels; a garage stop on the way
    // can buy up to O2's maxLevels (each upgrade at its cap, more than the money buys together).
    const t0 = tuningAt(o1.maxLevels);
    const tBest = affordableTunings(moneyBefore(g, 'O2'), 0);
    const kerbs: number[] = [];
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) kerbs.push(i);
    const pads = padTiles(g);
    let floor = Infinity;
    let allowed = 0;
    for (const s of g.rides.spots) {
      if (r.parkSteps(s.roadIndex) < minSteps) continue;
      allowed++;
      for (const k of kerbs) {
        const steps = g.graph.dist(s.roadIndex, k);
        if (steps === UNREACHABLE) continue;
        let drive = driveLeg(steps, t0, true);
        for (const pad of pads) {
          const viaGarage =
            driveLeg(g.graph.dist(s.roadIndex, pad), t0, true) +
            shopTuning.openDelay +
            Math.min(...tBest.map((t) => driveLeg(g.graph.dist(pad, k), t, true)));
          drive = Math.min(drive, viaGarage);
        }
        const kx = g.grid.centerX(g.graph.colOf(k));
        const kz = g.grid.centerZ(g.graph.rowOf(k));
        // The cab can stop anywhere in the kerb tile; the driver steps out ~2 m beside it.
        const walk = Math.max(0, Math.hypot(kx - px(r, 'scarfOwner'), kz - pz(r, 'scarfOwner')) - TILE_SIZE / 2 - 2 - reachRadius);
        const total = drive + carTuning.exitDelay + (2 * walk) / footTuning.runSpeed + footTuning.ringFillTime + footTuning.hopInTime;
        floor = Math.min(floor, total);
      }
    }
    expect(allowed).toBeGreaterThan(3);
    expect(floor).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
  });

  it('O3 First Upgrade: park → gate → garage → gate with the best cab the money (and the coupon) buys takes ≥ 30 s', () => {
    const g = makeGame();
    const r = g.objectives;
    const before = moneyBefore(g, 'O3');
    // Before the coupon: whatever the money bought earlier (a garage stop in O2); after it, one more level.
    const tStart = affordableTunings(before, 0);
    const tUp = affordableTunings(before, 1);
    const gate = g.graph.index(g.grid.colAt(r.gateX), g.grid.rowAt(r.gateZ));
    let toPark = Infinity;
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) toPark = Math.min(toPark, g.graph.dist(gate, i));
    let toPad = Infinity;
    for (const pad of padTiles(g)) toPad = Math.min(toPad, g.graph.dist(gate, pad));
    const leg = (steps: number, ts: (typeof carTuning)[], standing: boolean): number =>
      Math.min(...ts.map((t) => driveLeg(steps, t, standing)));
    const floor = leg(toPark, tStart, true) + leg(toPad, tStart, false) + shopTuning.openDelay + leg(toPad, tUp, true);
    expect(floor).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    // And not absurdly long for a first-timer (DESIGN §9 range 35–55 s).
    expect(floor).toBeLessThan(36);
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

    // O3 idle: the coupon's free upgrade is applied, the gate counts as passed.
    runFor(g, 91);
    expect(r.current?.id).toBe('O4');
    expect(g.garage.state.levels.engine).toBe(1);

    // O4–O10 idle: each ends on its own by 90 s (graceful end or O8's buzzer), never stuck.
    for (const id of ['O4', 'O5', 'O6', 'O7', 'O8', 'O9', 'O10']) {
      expect(r.current?.id).toBe(id);
      runFor(g, 91);
    }
    expect(r.current).toBeNull();
    expect(g.progress.objective).toBe(OBJECTIVES.length);
    expect(r.log.run.rows.map((x) => x.id)).toEqual(OBJECTIVES.map((o) => o.id));
    expect(r.log.run.rows.every((x) => x.end !== null && x.active <= 91)).toBe(true);
    // The finale's summary card, then free roam with the normal ride settings and the evening light.
    expect(r.endCard[0]).toContain('Shift complete');
    expect(g.rides.plan.hailCap).toBe(ridesTuning.maxHailing);
    expect(r.sunset).toBe(1);
  });

  it('intro: driving the coin trail collects all five coins, also those past the end of the coin step', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(0);
    runFor(g, 3);
    g.mode = 'drive';
    const money = g.rides.wallet.money;
    // Along the trail, coin to coin, from the cab to the last coin (the coin step ends ~26 m before the
    // passenger, short of the last coins: they used to be lost there).
    const pts = [{ x: g.car.x, z: g.car.z }, ...INTRO_COINS.map((c) => ({ x: r.tileX(c.col), z: r.tileZ(c.row) }))];
    let sawRide = false;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
      for (let k = 1; k <= n; k++) {
        g.car.teleport(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n, Math.PI / 2);
        g.car.stoppedTime = 0;
        runFor(g, DT);
        sawRide ||= r.stepData?.kind === 'ride';
      }
    }
    expect(sawRide).toBe(true);
    expect(Array.from(r.coinLive)).toEqual([0, 0, 0, 0, 0]);
    expect(g.rides.wallet.money - money).toBe(INTRO_COINS.length * introCoinTuning.value);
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
    expect(r.current?.id).toBe('O4');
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

describe('O4–O10 rides (DESIGN §9 v1.1): sized, shaped and paid as the data says', () => {
  it("a new objective doesn't inherit the last one's hailing passengers", () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O4'));
    g.mode = 'drive';
    runFor(g, 8);
    expect(g.rides.passengers.some((p) => p.state === 'hailing' && p.kind === 'hurry')).toBe(true);
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O9'));
    expect(g.rides.passengers.some((p) => p.state === 'hailing')).toBe(false);
    runFor(g, 15);
    const hailing = g.rides.passengers.filter((p) => p.state === 'hailing');
    expect(hailing.length).toBeGreaterThan(0);
    for (const p of hailing) expect([p.kind, p.group]).toEqual(['friends', 2]);
  });

  // O1's direct rides are checked per offered pickup above (its spawn filters them); O8's are fixed-clock.
  const sized = OBJECTIVES.filter((o) => o.ride?.dest.kind === 'duration' && !o.ride.dest.direct && o.end !== 'buzzer');

  it('every sized ride is long enough from every pickup, at Lv0 and at its max engine (carpool: the shorter order)', () => {
    const g = makeGame();
    const r = g.objectives;
    for (const o of sized) {
      const dest = o.ride?.dest;
      if (dest?.kind !== 'duration') continue;
      for (const engine of [0, o.maxLevels.engine]) {
        const meters = planFor(g, o, engine);
        let short = 0;
        for (let i = 0; i < g.rides.spots.length; i++) {
          g.rides.planFrom(i);
          const legs = g.rides.viaCount + (dest.stops ?? 1);
          const driven = g.rides.routeMeters - legs * TILE_SIZE;
          if (driven < meters) short++;
          if (dest.endNear) {
            const s = g.rides.spots[g.rides.dest];
            expect(s && r.areaSteps(dest.endNear, s.roadIndex), `${o.id} ends on the ${dest.endNear}`).toBe(0);
          }
          if ((dest.stops ?? 1) > 1) expect(g.rides.dest2, `${o.id} has a second stop`).toBeGreaterThanOrEqual(0);
        }
        expect(short, `${o.id} engine Lv${engine}: ${short} pickups get a short ride`).toBe(0);
      }
    }
    // Carpool plans pairs over every spot (~460²) per pickup: slow on purpose, so a minute is allowed.
  }, 60_000);

  it('carpool: either stop first; the first pays half and turns the route on; one ride counted', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O9'));
    g.mode = 'drive';
    runFor(g, 3);
    const p = g.rides.passengers.find((q) => q.state === 'hailing');
    expect(p?.group).toBe(2);
    g.car.teleport(p?.x ?? 0, p?.z ?? 0, 0);
    runFor(g, 3);
    expect(g.rides.phase).toBe('riding');
    expect(g.rides.guide).toBe(false);
    const fare = g.rides.tip.fare;
    const second = g.rides.dest2Spot;
    const rides = g.rides.wallet.ridesDone;
    const money = g.rides.wallet.money;
    // Stop at the *second* stop first: the choice is the player's.
    g.car.teleport(second?.zoneX ?? 0, second?.zoneZ ?? 0, 0);
    let first = false;
    for (let i = 0; i < 30; i++) {
      g.step(IDLE, DT);
      first ||= g.rides.events.firstStop;
      g.consumeEvents();
      g.rides.consumeEvents();
    }
    expect(first).toBe(true);
    expect(g.rides.wallet.money - money).toBeGreaterThanOrEqual(Math.floor(fare / 2));
    expect(g.rides.wallet.ridesDone).toBe(rides);
    expect(g.rides.guide).toBe(true);
    expect(g.rides.dest2).toBe(-1);
    const last = g.rides.destSpot;
    g.car.teleport(last?.zoneX ?? 0, last?.zoneZ ?? 0, 0);
    runFor(g, 0.5);
    expect(g.rides.wallet.ridesDone).toBe(rides + 1);
    expect(g.rides.wallet.money - money).toBeGreaterThanOrEqual(fare);
    expect(r.current?.id).toBe('O10');
  });

  it('O8: on-time drops grow the streak; the buzzer pays a ride in progress pro rata, then the bonus', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O8'));
    g.mode = 'drive';
    const deliver = (): void => {
      runFor(g, 1.2);
      const p = g.rides.passengers.find((q) => q.state === 'hailing');
      g.car.teleport(p?.x ?? 0, p?.z ?? 0, 0);
      runFor(g, 2.5);
      expect(g.rides.phase).toBe('riding');
    };
    deliver();
    const d = g.rides.destSpot;
    g.car.teleport(d?.zoneX ?? 0, d?.zoneZ ?? 0, 0);
    runFor(g, 0.5);
    expect(g.rides.lastOnTime).toBe(true);
    expect(r.streak).toBe(1.5);
    expect(g.rides.plan.tipMult).toBe(1.5);
    expect(r.countdown).toBeLessThan(90);
    // A ride under way when the clock runs out: part of the fare, never nothing, never the whole.
    deliver();
    const fare = g.rides.tip.fare;
    const money = g.rides.wallet.money;
    runFor(g, 90 - r.time + 0.1);
    expect(r.current?.id).toBe('O9');
    const paid = g.rides.wallet.money - money;
    expect(paid).toBeGreaterThan(0);
    expect(paid).toBeLessThan(fare + 60);
    expect(r.log.run.rows.at(-1)?.active).toBeLessThanOrEqual(91);
  });

  it('O7: a paint counts as the choice; the photographer then waits by the garage; broke players get a free level', () => {
    const g = makeGame();
    const r = g.objectives;
    g.rides.wallet.money = 0;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O7'));
    expect(g.garage.state.coupons).toBe(1);
    expect(g.rides.hailingCount).toBe(0);
    g.garage.state.coupons = 0;
    g.rides.wallet.money = 100;
    const paint = g.garage.state.paint;
    const other = ['mint', 'coral', 'sky', 'lilac'].find((id) => g.choosePaint(id) === 'bought');
    expect(other).toBeTruthy();
    expect(g.garage.state.paint).not.toBe(paint);
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('ride');
    runFor(g, 0.1);
    const p = g.rides.passengers.find((q) => q.state === 'hailing');
    expect(p?.kind).toBe('photographer');
    expect(Math.hypot((p?.x ?? 0) - px(r, 'photographer'), (p?.z ?? 0) - pz(r, 'photographer'))).toBeLessThan(6);
  });

  it('traffic: cars keep moving, yield and respawn instead of blocking; a contact shoves the cab and counts as a bump', () => {
    const g = makeGame();
    g.traffic.target = 6;
    g.mode = 'drive';
    runFor(g, 5);
    expect(g.traffic.activeCount).toBe(6);
    // Park the cab across a lane in front of a traffic car: it stops, then reappears elsewhere.
    const c = g.traffic.cars.find((q) => q.active);
    if (!c) throw new Error('no traffic');
    g.car.teleport(c.x + Math.sin(c.yaw) * 5, c.z + Math.cos(c.yaw) * 5, 0);
    const x0 = c.x;
    const z0 = c.z;
    runFor(g, 6);
    expect(Math.hypot(c.x - x0, c.z - z0)).toBeGreaterThan(20);
    // Drive into one: shoved out, a bump for the tip rules.
    const d = g.traffic.cars.find((q) => q.active);
    if (!d) throw new Error('no traffic');
    // Rear-end it in its own lane (it waits there).
    const fx = Math.sin(d.yaw);
    const fz = Math.cos(d.yaw);
    d.wait = 5;
    g.car.teleport(d.x - fx * 4.5, d.z - fz * 4.5, d.yaw);
    g.car.vx = fx * 8;
    g.car.vz = fz * 8;
    let bump = 0;
    for (let i = 0; i < 20; i++) {
      g.step({ dirX: fx, dirZ: fz, magnitude: 1, brake: false, exit: false }, DT);
      bump = Math.max(bump, g.signals.bump);
      g.consumeEvents();
    }
    expect(bump).toBeGreaterThan(0);
    // A minute of traffic never leaves a car held up for long.
    let maxHeld = 0;
    for (let i = 0; i < 3600; i++) {
      g.step(IDLE, DT);
      for (const q of g.traffic.cars) if (q.active) maxHeld = Math.max(maxHeld, q.held);
    }
    expect(maxHeld).toBeLessThanOrEqual(4.1);
  });
});
