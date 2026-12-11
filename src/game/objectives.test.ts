import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { ERRANDS, INTRO_COINS, introCoinTuning, OBJECTIVES, objectiveTiming, type ErrandId, type ObjectiveData, type PlaceId } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { shopTuning, UPGRADE_IDS, UPGRADE_MAX_LEVEL, type UpgradeId } from '../config/shop';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { UNREACHABLE } from '../world/roadGraph';
import { TownGrid } from '../world/townGrid';
import { Game } from './game';
import { competentSec, driveLegSec, rideFloorSec, type FloorTuning } from './floor';
import { applyUpgrades } from './garage';
import type { ObjectiveRunner } from './objectives';

const competent = (fastest: number): number => competentSec(fastest, objectiveTiming);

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
  // The best handling the objective allows: its tier caps are enforced by the shop (phase 7).
  return { base: tuningAt(LV0), best: tuningAt(o.maxLevels), rides: ridesTuning, tile: TILE_SIZE };
}

const LV0 = { engine: 0, turbo: 0, tires: 0 };

/** Every engine level up to the objective's cap: route sizing must hold at each (the cab may have any). */
function engineLevels(o: ObjectiveData): number[] {
  return Array.from({ length: o.maxLevels.engine + 1 }, (_, i) => i);
}

/** Lower bound on the distance a planned ride makes the cab drive: road route minus one tile per leg. */
function drivenMin(g: Game): number {
  return g.rides.routeMeters - (g.rides.errandCount + 1) * TILE_SIZE;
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
    // Errand hints show while riding too (phase 9: they were not checked; two new ones were too long).
    for (const [id, e] of Object.entries(ERRANDS)) {
      expect(e.hint.text.split(/\s+/).length, `${id}: "${e.hint.text}"`).toBeLessThanOrEqual(objectiveTiming.hintMaxWords);
    }
    // Every errand is used by some objective (no dead data).
    const used = new Set(OBJECTIVES.flatMap((o) => (o.ride?.dest.kind === 'duration' ? (o.ride.dest.errands ?? []) : [])));
    for (const id of Object.keys(ERRANDS)) expect(used.has(id as ErrandId), id).toBe(true);
  });

  it('errand texts fit where the stop is (phase 11): any street, and the sea only as the next stop of a seafront ride', () => {
    const place = /\b(sea|seafront|harbou?r|pier|beach|lookout|viewpoint|park|church)\b/i;
    for (const [id, e] of Object.entries(ERRANDS)) {
      for (const text of [e.name, e.ask, e.hint.text]) expect(text, id).not.toMatch(place);
    }
    for (const o of OBJECTIVES) {
      const dest = o.ride?.dest;
      if (dest?.kind !== 'duration' || !dest.errands) continue;
      for (const [k, id] of dest.errands.entries()) {
        const seaNext = k === dest.errands.length - 1 && dest.endNear === 'seafront';
        if (!seaNext) expect(ERRANDS[id].done, `${o.id} ${id}`).not.toMatch(place);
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

  it('errand routes (phase 7) from every pickup, Lv0 to the tier cap: long enough, not too long, every stop apart, leading on', () => {
    const g = makeGame();
    const plan = g.rides.plan;
    const minLeg = ridesTuning.errandMinLegTiles;
    for (const o of OBJECTIVES) {
      const dest = o.ride?.dest;
      if (dest?.kind !== 'duration' || !dest.errands) continue;
      const errands: readonly ErrandId[] = dest.errands;
      for (const lv of engineLevels(o)) {
        planFor(g, o, lv);
        expect(plan.errands).toEqual(errands);
        let back = 0;
        let n = 0;
        const only = o.ride?.spawnAt ? g.rides.nearestSpot(g.objectives.placeX(o.ride.spawnAt), g.objectives.placeZ(o.ride.spawnAt)) : -1;
        for (let i = 0; i < g.rides.spots.length; i++) {
          if (only >= 0 && i !== only) continue;
          n++;
          const from = g.rides.spots[i]?.roadIndex ?? -1;
          g.rides.planFrom(i);
          const label = `${o.id} Lv${lv} from spot ${i}`;
          expect(g.rides.errandCount, label).toBe(errands.length);
          expect(drivenMin(g), label).toBeGreaterThanOrEqual(plan.destMeters);
          // Not absurdly long either: within the slack (+ one tile per leg, + one of rounding up). A carpool
          // (phase 9, O9 pizza) has one leg more: two drop-offs.
          const legs = errands.length + (dest.stops ?? 1);
          expect(g.rides.routeMeters, label).toBeLessThanOrEqual((plan.destMeters + (legs + 1) * TILE_SIZE) * (1 + ridesTuning.routeSlack) + TILE_SIZE);
          const stops = [...g.rides.errandSpots.slice(0, g.rides.errandCount)].map((e) => g.rides.spots[e]?.roadIndex ?? -1);
          const end = g.rides.destSpot?.roadIndex ?? -1;
          for (const [k, s] of [...stops, end].entries()) {
            expect(g.graph.dist(from, s), label).toBeGreaterThanOrEqual(minLeg);
            for (const t of stops.slice(0, k)) expect(g.graph.dist(t, s), label).toBeGreaterThanOrEqual(minLeg);
          }
          // The drop-off leads on, not back toward the pickup (soft rule: rare exceptions allowed).
          const last = stops[stops.length - 1] ?? from;
          if (g.graph.dist(from, end) < g.graph.dist(from, last)) back++;
        }
        expect(back / n, `${o.id} Lv${lv}: rides leading back`).toBeLessThan(0.1);
      }
    }
    // Every pickup × every level × a few random tries: slow on purpose.
  }, 60_000);
});

describe('level tiers (DESIGN §7 phase 7: the garage opens at O3, levels unlock as objectives are done)', () => {
  it('data: closed before O3, caps never go down, paint from O7; free roam sells Lv5', () => {
    const o3 = OBJECTIVES.findIndex((o) => o.id === 'O3');
    const o7 = OBJECTIVES.findIndex((o) => o.id === 'O7');
    let prev = -1;
    OBJECTIVES.forEach((o, i) => {
      expect(o.garage === 'closed', o.id).toBe(i < o3);
      expect(o.garage === 'all', o.id).toBe(i >= o7);
      const caps = UPGRADE_IDS.map((id) => o.maxLevels[id]);
      if (o.garage === 'closed') expect(caps.every((c) => c === 0), o.id).toBe(true);
      expect(Math.min(...caps), o.id).toBeGreaterThanOrEqual(prev);
      expect(Math.max(...caps)).toBeLessThan(UPGRADE_MAX_LEVEL);
      prev = Math.max(...caps);
    });
  });

  it('runner: a closed garage says so and never opens; tiers cap the shop; paint waits for O7; free roam opens all', () => {
    const g = makeGame();
    const r = g.objectives;
    const pad = padTiles(g)[0] ?? -1;
    const parkOnPad = (): boolean => {
      g.car.teleport(g.grid.centerX(g.graph.colOf(pad)), g.grid.centerZ(g.graph.rowOf(pad)), 0);
      let closed = false;
      for (let i = 0; i < 30; i++) {
        g.step(IDLE, DT);
        closed ||= g.events.garageClosed;
        g.consumeEvents();
      }
      return closed;
    };
    g.rides.wallet.money = 1000;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O1'));
    g.mode = 'drive';
    expect(parkOnPad()).toBe(true);
    expect(g.shop.open).toBe(false);
    expect(g.buyUpgrade('engine')).toBe('locked');
    // Driving off and back says it again (once per visit, never a loop of toasts while parked).
    expect(parkOnPad()).toBe(false);
    g.car.teleport(g.grid.centerX(1), g.grid.centerZ(1), 0);
    runFor(g, DT);
    expect(parkOnPad()).toBe(true);

    // O3 (phase 8): closed for the first test-drive pass; then only the free Engine level; then the Lv1s.
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O3'));
    expect(g.garage.access.open).toBe(false);
    expect(g.buyUpgrade('turbo')).toBe('locked');
    r.jumpToStep(1);
    expect(parkOnPad()).toBe(false);
    expect(g.shop.open).toBe(true);
    expect(g.buyUpgrade('turbo')).toBe('locked');
    expect(g.choosePaint('mint')).toBe('locked');
    expect(g.buyUpgrade('engine')).toBe('bought');
    runFor(g, DT);
    expect(r.stepData?.kind).toBe('gate');
    expect(g.buyUpgrade('engine')).toBe('locked');
    expect(g.buyUpgrade('turbo')).toBe('bought');
    expect(g.choosePaint('mint')).toBe('locked');

    r.start(OBJECTIVES.findIndex((o) => o.id === 'O7'));
    expect(g.choosePaint('mint')).toBe('bought');
    for (let i = 0; i < 10; i++) g.buyUpgrade('turbo');
    expect(g.garage.level('turbo')).toBe(obj('O7').maxLevels.turbo);

    r.start(OBJECTIVES.length);
    expect(g.buyUpgrade('turbo')).toBe('bought');
  });

  it('unlock toasts: the garage opening, each new tier, paint, and everything after the last objective', () => {
    const g = makeGame();
    const r = g.objectives;
    const seen: string[] = [];
    r.start(0);
    for (let i = 0; i < OBJECTIVES.length; i++) {
      r.skip();
      if (r.events.unlock) seen.push(`${r.current?.id ?? 'free'}: ${r.events.unlock}`);
      r.consumeEvents();
    }
    // O3 opens the garage mid-objective with its own toast (the free upgrade); skipped from its closed first
    // step, O4 is where the garage is first seen open.
    expect(seen).toEqual([
      'O4: \u{1F527} The garage is open!',
      'O5: \u{1F513} Lv2 upgrades unlocked!',
      'O7: \u{1F513} Lv3 upgrades + paint!',
      'O9: \u{1F513} Lv4 upgrades unlocked!',
      'free: \u{1F513} Upgrades up to Lv5!',
    ]);
  });
});

describe('30 s floors (DESIGN §9 timing safety): the fastest possible run of every objective', () => {
  it('O1 Find a Fare: every passenger it can offer, at every level it allows, takes ≥ 30 s flat out', () => {
    const g = makeGame();
    const o1 = obj('O1');
    const ride = o1.ride;
    if (!ride?.pickupSec || ride.dest.kind !== 'duration') throw new Error('O1 is a sized ride');
    expect(competent(rideFloorSec(ride, floorTuning(o1)))).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    for (const engine of engineLevels(o1)) {
      const meters = planFor(g, o1, engine);
      const plan = g.rides.plan;
      expect(plan.errands).toHaveLength(0);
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
          if (drivenMin(g) < meters) continue;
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
        expect(g.rides.errandCount).toBe(0);
        expect(drivenMin(g)).toBeGreaterThanOrEqual(meters);
      }
    }
    // Every cab tile × every engine level: ~5 s, over Vitest's default timeout under a full parallel run.
  }, 60_000);

  it('every objective has a floor model, and it is ≥ 30 s (O8 is a fixed 90 s)', () => {
    for (const o of OBJECTIVES) {
      if (o.id === 'intro') continue;
      if (o.end === 'buzzer') {
        // Fixed length: it can't end before the buzzer (no step completes it).
        expect(o.steps.every((s) => s.kind === 'ride' && s.chain)).toBe(true);
        continue;
      }
      expect(o.floor, `${o.id} declares a floor`).toBe(true);
      if (o.ride) expect(competent(rideFloorSec(o.ride, floorTuning(o))), o.id).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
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
    // The garage is closed until O3 (phase 7 tiers): O2 is driven with O2's cab, nothing can be bought on the way.
    const t0 = tuningAt(o2.maxLevels);
    const kerbs: number[] = [];
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) kerbs.push(i);
    let floor = Infinity;
    let allowed = 0;
    for (const s of g.rides.spots) {
      if (r.parkSteps(s.roadIndex) < minSteps) continue;
      allowed++;
      for (const k of kerbs) {
        const steps = g.graph.dist(s.roadIndex, k);
        if (steps === UNREACHABLE) continue;
        const drive = driveLeg(steps, t0, true);
        const kx = g.grid.centerX(g.graph.colOf(k));
        const kz = g.grid.centerZ(g.graph.rowOf(k));
        // The cab can stop anywhere in the kerb tile; the driver steps out ~2 m beside it.
        const walk = Math.max(0, Math.hypot(kx - px(r, 'scarfOwner'), kz - pz(r, 'scarfOwner')) - TILE_SIZE / 2 - 2 - reachRadius);
        const total = drive + carTuning.exitDelay + (2 * walk) / footTuning.runSpeed + footTuning.ringFillTime + footTuning.hopInTime;
        floor = Math.min(floor, total);
      }
    }
    expect(allowed).toBeGreaterThan(3);
    expect(competent(floor)).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
  });

  it('O3 First Upgrade: park → gate → garage → gate, with the Lv0 cab and then the best Lv1 cab, takes ≥ 30 s', () => {
    const g = makeGame();
    const r = g.objectives;
    // The garage opens at O3 (phase 7 tiers): Lv0 before the shop stop, at most O3's caps after it.
    const tStart = [tuningAt(obj('O2').maxLevels)];
    const tUp = [tuningAt(obj('O3').maxLevels)];
    const gate = g.graph.index(g.grid.colAt(r.gateX), g.grid.rowAt(r.gateZ));
    let toPark = Infinity;
    for (let i = 0; i < g.graph.size; i++) if (r.parkSteps(i) === 0) toPark = Math.min(toPark, g.graph.dist(gate, i));
    let toPad = Infinity;
    for (const pad of padTiles(g)) toPad = Math.min(toPad, g.graph.dist(gate, pad));
    const leg = (steps: number, ts: (typeof carTuning)[], standing: boolean): number =>
      Math.min(...ts.map((t) => driveLeg(steps, t, standing)));
    const floor = leg(toPark, tStart, true) + leg(toPad, tStart, false) + shopTuning.openDelay + leg(toPad, tUp, true);
    expect(competent(floor)).toBeGreaterThanOrEqual(objectiveTiming.floorSec);
    // And not long for a first-timer (DESIGN §9 range 35–55 s). Phase 10: the gate moved one street east to take
    // time from O5/O6 (34 s flat out; the fast bot runs O3 in 48 s, its human profile in 73 s).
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
  const sized = OBJECTIVES.filter((o) => o.ride?.dest.kind === 'duration' && (o.ride.dest.errands || o.ride.dest.stops || o.ride.spawnAt) && o.end !== 'buzzer');

  it('every sized ride is long enough from every pickup, at Lv0 and at its max engine (carpool: the shorter order)', () => {
    const g = makeGame();
    const r = g.objectives;
    for (const o of sized) {
      const dest = o.ride?.dest;
      if (dest?.kind !== 'duration') continue;
      for (const engine of [0, o.maxLevels.engine]) {
        const meters = planFor(g, o, engine);
        let short = 0;
        // A scripted passenger (O7's photographer) only ever boards at their own spot.
        const only = o.ride?.spawnAt ? g.rides.nearestSpot(r.placeX(o.ride.spawnAt), r.placeZ(o.ride.spawnAt)) : -1;
        for (let i = 0; i < g.rides.spots.length; i++) {
          if (only >= 0 && i !== only) continue;
          g.rides.planFrom(i);
          const legs = g.rides.errandCount + (dest.stops ?? 1);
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
    // Phase 9: the pizza stop first, guided; then both stops show and the route line goes off (the choice).
    const pizza = g.rides.nextErrand;
    expect(pizza).toBeTruthy();
    expect(g.rides.guide).toBe(true);
    expect(g.rides.route.target).toBe(pizza?.roadIndex);
    g.car.teleport(pizza?.zoneX ?? 0, pizza?.zoneZ ?? 0, 0);
    runFor(g, 1);
    expect(g.rides.nextErrand).toBeUndefined();
    expect(g.rides.guide).toBe(false);
    expect(g.rides.dest2Spot).toBeTruthy();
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

  it('O7: a new colour is the goal (an upgrade is not); the photographer then waits by the garage; broke players get a free colour', () => {
    const g = makeGame();
    const r = g.objectives;
    g.rides.wallet.money = 0;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O7'));
    expect(g.garage.state.freePaints).toBe(1);
    expect(g.garage.state.coupons).toBe(0);
    expect(g.rides.hailingCount).toBe(0);
    g.garage.state.freePaints = 0;
    g.rides.wallet.money = 100;
    expect(g.buyUpgrade('engine')).toBe('bought');
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('buy');
    const paint = g.garage.state.paint;
    const other = ['mint', 'cherry', 'sky', 'grape'].find((id) => g.choosePaint(id) === 'bought');
    expect(other).toBeTruthy();
    expect(g.garage.state.paint).not.toBe(paint);
    runFor(g, 0.1);
    expect(r.stepData?.kind).toBe('ride');
    runFor(g, 0.1);
    const p = g.rides.passengers.find((q) => q.state === 'hailing');
    expect(p?.kind).toBe('photographer');
    expect(Math.hypot((p?.x ?? 0) - px(r, 'photographer'), (p?.z ?? 0) - pz(r, 'photographer'))).toBeLessThan(6);
  });

  it('O7: spending everything on upgrades first, in the same visit, still leaves a colour to take (phase 8)', () => {
    const g = makeGame();
    const r = g.objectives;
    g.rides.wallet.money = 60;
    r.start(OBJECTIVES.findIndex((o) => o.id === 'O7'));
    expect(g.garage.state.freePaints).toBe(0);
    while (UPGRADE_IDS.some((id) => g.buyUpgrade(id) === 'bought'));
    // Broke for paint now: the cheapest colour costs more than what is left.
    expect(g.rides.wallet.money).toBeLessThan(g.garage.cheapestPaint());
    runFor(g, DT);
    expect(g.garage.state.freePaints).toBe(1);
    expect(g.choosePaint('mint')).toBe('bought');
    runFor(g, DT);
    expect(r.stepData?.kind).toBe('ride');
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

describe('O3 First Upgrade (phase 8): test drive → free Engine level → beat it, never soft-locked', () => {
  const o3 = OBJECTIVES.findIndex((o) => o.id === 'O3');
  const beat = obj('O3').steps.find((s) => s.kind === 'gate' && !s.record);
  const beatFrac = beat?.kind === 'gate' ? beat.beatFrac : 1;

  function cross(g: Game, speed: number): void {
    const r = g.objectives;
    g.car.teleport(r.gateX, r.gateZ + 0.2, Math.PI);
    g.car.speed = speed;
    g.car.vz = -speed;
    runFor(g, 4 / 60);
  }

  function onPad(g: Game): void {
    const pad = padTiles(g)[0] ?? -1;
    g.car.teleport(g.grid.centerX(g.graph.colOf(pad)), g.grid.centerZ(g.graph.rowOf(pad)), 0);
    runFor(g, 0.5);
  }

  it('the garage stays closed for the first pass, then sells only the free Engine level, then the Lv1s', () => {
    const g = makeGame();
    const r = g.objectives;
    g.rides.wallet.money = 1000;
    r.start(o3);
    g.mode = 'drive';
    expect(r.stepData?.kind).toBe('gate');
    expect(g.garage.access.open).toBe(false);
    for (const id of UPGRADE_IDS) expect(g.buyUpgrade(id)).toBe('locked');
    cross(g, g.carTuning.maxSpeed);
    expect(r.stepData?.kind).toBe('buy');
    expect(r.couponFor).toBe('engine');
    expect(r.wantsGarage).toBe(true);
    onPad(g);
    expect(g.shop.open).toBe(true);
    expect(g.garage.upgradeOffer('engine', 1000)).toBe('free');
    expect(g.garage.upgradeOffer('turbo', 1000)).toBe('locked');
    expect(g.buyUpgrade('turbo')).toBe('locked');
    expect(g.choosePaint('mint')).toBe('locked');
    const money = g.rides.wallet.money;
    expect(g.buyUpgrade('engine')).toBe('bought');
    expect(g.rides.wallet.money).toBe(money);
    runFor(g, DT);
    expect(r.stepData?.kind).toBe('gate');
    expect(g.buyUpgrade('turbo')).toBe('bought');
    expect(g.buyUpgrade('tires')).toBe('bought');
  });

  it('can always be finished, whatever the wallet, the levels owned or a leftover coupon (old saves)', () => {
    let cases = 0;
    for (let mask = 0; mask < 8; mask++) {
      for (const money of [0, 25, 1000]) {
        for (const coupons of [0, 1]) {
          const g = makeGame();
          const r = g.objectives;
          const label = `levels ${mask.toString(2).padStart(3, '0')}, $${money}, ${coupons} coupon(s)`;
          UPGRADE_IDS.forEach((id, k) => (g.garage.state.levels[id] = (mask >> k) & 1));
          g.rides.wallet.money = money;
          g.garage.state.coupons = coupons;
          r.start(o3);
          g.mode = 'drive';
          // The worst baseline: flat out at top speed.
          cross(g, g.carTuning.maxSpeed);
          if (mask === 7) expect(r.couponFor, `${label}: nothing left to give`).toBeNull();
          if (r.stepData?.kind === 'buy') {
            // A player who taps every button on the panel.
            onPad(g);
            expect(g.shop.open, label).toBe(true);
            for (const id of [...UPGRADE_IDS].reverse()) g.buyUpgrade(id);
            for (const p of ['mint', 'cherry']) g.choosePaint(p);
            runFor(g, DT);
          }
          expect(r.stepData?.kind, label).toBe('gate');
          expect(UPGRADE_IDS.every((id) => g.garage.level(id) >= 1) || g.garage.level('engine') >= 1, label).toBe(true);
          // Any pass at the beat fraction of the cab's top speed beats it, even when the baseline was flat out.
          // (+1 m/s: with no stick the cab brakes during the crossing frame.)
          cross(g, beatFrac * g.carTuning.maxSpeed + 1);
          expect(r.current?.id, label).toBe('O4');
          expect(r.log.run.rows.find((x) => x.id === 'O3')?.graceful, label).toBe(false);
          cases++;
        }
      }
    }
    expect(cases).toBe(48);
  });

  it('the graceful end installs the free level even from the first pass (garage still closed)', () => {
    const g = makeGame();
    const r = g.objectives;
    r.start(o3);
    g.mode = 'drive';
    runFor(g, objectiveTiming.endSec + 0.5);
    expect(r.current?.id).toBe('O4');
    expect(g.garage.level('engine')).toBe(1);
  });
});
