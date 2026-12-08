import { describe, expect, it } from 'vitest';
import { footTuning } from '../config/foot';
import { ridesTuning, TIP_RULES } from '../config/rides';
import { SPAWN, TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { findCurbSpots, RoadGraph, UNREACHABLE } from '../world/roadGraph';
import { TownGrid } from '../world/townGrid';
import { RideSystem, type CabState } from './rides';

const DT = 1 / 60;

/** Deterministic rng (Park–Miller). */
function seeded(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function setup(map: readonly string[] = TOWN_MAP, tuning = { ...ridesTuning }) {
  const grid = new TownGrid(map, TILE_RULES, TILE_SIZE);
  const graph = new RoadGraph(grid);
  const spots = findCurbSpots(grid, graph, tuning.dropCurbOffset);
  const rides = new RideSystem(graph, spots, tuning, footTuning, seeded());
  const cab: CabState = { x: grid.centerX(SPAWN.cab.col), z: grid.centerZ(SPAWN.cab.row), yaw: Math.PI / 2, speed: 0, stoppedTime: 0 };
  return { grid, graph, spots, rides, cab, tuning };
}

function run(r: RideSystem, cab: CabState, seconds: number, driving = true): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    if (cab.speed < 0.3) cab.stoppedTime += DT;
    else cab.stoppedTime = 0;
    r.step(DT, cab, driving);
  }
}

/** Parks the cab on the road in front of a passenger's spot and stops it. */
function parkAt(cab: CabState, x: number, z: number): void {
  cab.x = x;
  cab.z = z;
  cab.speed = 0;
  cab.stoppedTime = 0;
}

function firstHailing(r: RideSystem) {
  const p = r.passengers.find((q) => q.state === 'hailing');
  if (!p) throw new Error('no hailing passenger');
  return p;
}

/** Spawns, then parks next to a passenger and waits for boarding to finish. */
function boardOne(s: ReturnType<typeof setup>) {
  run(s.rides, s.cab, 0.1);
  const p = firstHailing(s.rides);
  const spot = s.spots[p.spot]!;
  parkAt(s.cab, spot.zoneX, spot.zoneZ);
  run(s.rides, s.cab, 2);
  return p;
}

describe('spawning (free roam, DESIGN §10)', () => {
  it('fills up to maxHailing over time and never exceeds it', () => {
    const { rides, cab, tuning } = setup();
    run(rides, cab, 0.1);
    expect(rides.hailingCount).toBe(1);
    for (let i = 0; i < 20; i++) {
      run(rides, cab, tuning.spawnInterval);
      expect(rides.hailingCount).toBeLessThanOrEqual(tuning.maxHailing);
    }
    expect(rides.hailingCount).toBe(tuning.maxHailing);
  });

  it('spawns on reachable spots, in the distance band, spaced apart', () => {
    const { rides, cab, graph, spots, tuning } = setup();
    run(rides, cab, tuning.spawnInterval * tuning.maxHailing + 0.1);
    const field = graph.makeField();
    graph.distancesFrom(graph.index(SPAWN.cab.col, SPAWN.cab.row), field);
    const hailing = rides.passengers.filter((p) => p.state === 'hailing');
    for (const p of hailing) {
      const s = spots[p.spot]!;
      expect(field[s.roadIndex]).not.toBe(UNREACHABLE);
      const d = Math.hypot(s.x - cab.x, s.z - cab.z);
      expect(d).toBeGreaterThanOrEqual(tuning.spawnMinDistance);
      expect(d).toBeLessThanOrEqual(tuning.spawnMaxDistance);
      for (const q of hailing) if (q !== p) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeGreaterThanOrEqual(tuning.spawnSpacing);
    }
  });

  it('never spawns on a sidewalk whose road is cut off from the cab', () => {
    // An island road (bottom) with its own building, walled off by trees.
    const map = [
      'TTTTTTTTT',
      'T.......T',
      'T.BB.BB.T',
      'T.......T',
      'TTTTTTTTT',
      'T...BB..T',
      'TTTTTTTTT',
    ];
    const tuning = { ...ridesTuning, spawnMinDistance: 0, spawnMaxDistance: 1000, spawnSpacing: 0, maxHailing: 3 };
    const grid = new TownGrid(map, TILE_RULES, TILE_SIZE);
    const graph = new RoadGraph(grid);
    const spots = findCurbSpots(grid, graph, 2);
    const cab: CabState = { x: grid.centerX(1), z: grid.centerZ(1), yaw: 0, speed: 5, stoppedTime: 0 };
    for (let seed = 1; seed < 30; seed++) {
      const rides = new RideSystem(graph, spots, tuning, footTuning, seeded(seed));
      run(rides, cab, tuning.spawnInterval * 3 + 0.1);
      for (const p of rides.passengers) if (p.state === 'hailing') expect(grid.rowAt(p.z)).toBeLessThan(4);
    }
  });

  it('replaces a passenger that waited too long far away', () => {
    const { rides, cab, tuning } = setup(TOWN_MAP, { ...ridesTuning, maxHailing: 1, hailTimeout: 5, hailDespawnDistance: 0 });
    cab.speed = 5; // driving around, no pickup
    run(rides, cab, 0.1);
    const first = firstHailing(rides).spot;
    run(rides, cab, tuning.hailTimeout + tuning.spawnInterval + 0.1);
    expect(rides.hailingCount).toBe(1);
    expect(firstHailing(rides).spot).not.toBe(first);
  });
});

describe('pickup and boarding (R2)', () => {
  it('a stop within the pickup radius boards the passenger, then the ride starts', () => {
    const s = setup();
    run(s.rides, s.cab, 0.1);
    const p = firstHailing(s.rides);
    const spot = s.spots[p.spot]!;
    parkAt(s.cab, spot.zoneX, spot.zoneZ);
    run(s.rides, s.cab, 0.2);
    expect(s.rides.phase).toBe('boarding');
    expect(p.state).toBe('boarding');
    run(s.rides, s.cab, s.tuning.boardMaxTime);
    expect(p.state).toBe('aboard');
    expect(s.rides.phase).toBe('riding');
    expect(s.rides.routeMeters).toBeGreaterThanOrEqual(s.tuning.rideMinDistance);
    expect(s.rides.routeMeters).toBeLessThanOrEqual(s.tuning.rideMaxDistance);
    expect(s.rides.tip.fare).toBeGreaterThan(0);
    // The tip starts at the rule's share of the fare and holds through the grace (phase 8).
    const t = s.rides.tip;
    expect(t.tip).toBeCloseTo(t.fare * TIP_RULES.regular.startPct, 5);
    expect(t.holdTime).toBeCloseTo(t.parTime * s.tuning.tipHoldFrac, 5);
    expect(t.drainRate).toBeCloseTo((t.fare * TIP_RULES.regular.startPct) / TIP_RULES.regular.drainSec, 5);
  });

  it('does not pick up while rolling, outside the radius, or on foot', () => {
    const s = setup();
    run(s.rides, s.cab, 0.1);
    const p = firstHailing(s.rides);
    const spot = s.spots[p.spot]!;
    // Rolling past.
    parkAt(s.cab, spot.zoneX, spot.zoneZ);
    s.cab.speed = 3;
    run(s.rides, s.cab, 1);
    expect(s.rides.phase).toBe('search');
    // Stopped, but too far.
    parkAt(s.cab, spot.x + spot.nx * (s.tuning.pickupRadius + 2), spot.z + spot.nz * (s.tuning.pickupRadius + 2));
    run(s.rides, s.cab, 1);
    expect(s.rides.phase).toBe('search');
    // Close, stopped, but the driver is on foot.
    parkAt(s.cab, spot.zoneX, spot.zoneZ);
    run(s.rides, s.cab, 1, false);
    expect(s.rides.phase).toBe('search');
  });

  it('driving off mid-boarding cancels cleanly: the passenger walks back and hails again', () => {
    const s = setup();
    run(s.rides, s.cab, 0.1);
    const p = firstHailing(s.rides);
    const spot = s.spots[p.spot]!;
    parkAt(s.cab, spot.zoneX, spot.zoneZ);
    run(s.rides, s.cab, 0.3);
    expect(p.state).toBe('boarding');
    s.cab.speed = s.tuning.boardCancelSpeed + 1;
    run(s.rides, s.cab, DT);
    expect(p.state).toBe('hailing');
    expect(s.rides.phase).toBe('search');
    expect(s.rides.current).toBe(-1);
    run(s.rides, s.cab, 3);
    expect(p.x).toBeCloseTo(spot.x);
    expect(p.z).toBeCloseTo(spot.z);
    // And can be picked up again.
    s.cab.speed = 0;
    run(s.rides, s.cab, 2);
    expect(s.rides.phase).toBe('riding');
  });

  it('getting out mid-boarding also cancels', () => {
    const s = setup();
    run(s.rides, s.cab, 0.1);
    const p = firstHailing(s.rides);
    const spot = s.spots[p.spot]!;
    parkAt(s.cab, spot.zoneX, spot.zoneZ);
    run(s.rides, s.cab, 0.3);
    run(s.rides, s.cab, DT, false);
    expect(p.state).toBe('hailing');
  });
});

describe('route guidance', () => {
  it('traces from the cab tile to the destination road tile, and re-traces when the cab strays', () => {
    const s = setup();
    boardOne(s);
    const r = s.rides;
    const g = r.route;
    const dest = r.destSpot!;
    expect(g.count).toBeGreaterThan(1);
    expect(g.tiles[0]).toBe(s.graph.index(s.grid.colAt(s.cab.x), s.grid.rowAt(s.cab.z)));
    expect(g.tiles[g.count - 1]).toBe(dest.roadIndex);
    // Stray: jump the cab to some far road tile. The route restarts from there.
    const v = g.version;
    parkAt(s.cab, s.grid.centerX(1), s.grid.centerZ(1));
    s.cab.speed = 5;
    run(r, s.cab, DT);
    expect(g.version).toBeGreaterThan(v);
    expect(g.tiles[0]).toBe(s.graph.index(1, 1));
    expect(g.tiles[g.count - 1]).toBe(dest.roadIndex);
  });

  it('with an errand, the route leads to the errand from the moment the passenger is aboard, then on to the drop-off (phase 8)', () => {
    const s = setup();
    const r = s.rides;
    r.plan.destKind = 'meters';
    r.plan.destMeters = 250;
    r.plan.errands = ['jeweller'];
    boardOne(s);
    expect(r.phase).toBe('riding');
    const errand = r.nextErrand;
    expect(errand).toBeTruthy();
    const g = r.route;
    // The bug: the first leg was aimed at the drop-off while the passenger was still boarding.
    expect(g.target).toBe(errand?.roadIndex);
    expect(g.tiles[g.count - 1]).toBe(errand?.roadIndex);
    expect([g.endX, g.endZ]).toEqual([errand?.zoneX, errand?.zoneZ]);
    parkAt(s.cab, errand?.zoneX ?? 0, errand?.zoneZ ?? 0);
    run(r, s.cab, 0.3);
    expect(r.nextErrand).toBeUndefined();
    expect(g.target).toBe(r.destSpot?.roadIndex);
    expect(g.tiles[g.count - 1]).toBe(r.destSpot?.roadIndex);
  });
});

describe('drop-off and pay (R2)', () => {
  it('stopping in the zone pays fare + tip, then the passenger walks off and frees the slot', () => {
    const s = setup();
    const p = boardOne(s);
    const r = s.rides;
    const fare = r.tip.fare;
    const tip = Math.round(r.tip.tip);
    const dest = r.destSpot!;
    parkAt(s.cab, dest.zoneX + s.tuning.dropRadius * 0.8, dest.zoneZ);
    run(r, s.cab, 0.2);
    expect(r.events.paidFare).toBe(fare);
    expect(r.events.paidTip).toBe(tip);
    expect(r.phase).toBe('search');
    expect(p.state).toBe('leaving');
    r.consumeEvents();
    run(r, s.cab, s.tuning.leaveTime + s.tuning.fadeTime + 0.1);
    expect(p.state).toBe('inactive');
    expect(r.events.paidFare).toBe(0);
  });

  it('rolling through the zone does not drop off', () => {
    const s = setup();
    boardOne(s);
    const dest = s.rides.destSpot!;
    parkAt(s.cab, dest.zoneX, dest.zoneZ);
    s.cab.speed = 4;
    run(s.rides, s.cab, 1);
    expect(s.rides.phase).toBe('riding');
  });

  it('exit with a passenger aboard: they wait, the tip drains, getting back in resumes (DESIGN §4)', () => {
    const s = setup();
    const p = boardOne(s);
    const r = s.rides;
    const tip0 = r.tip.tip;
    run(r, s.cab, 2, false);
    expect(p.state).toBe('aboard');
    expect(r.phase).toBe('riding');
    expect(r.tip.tip).toBeCloseTo(tip0 - r.tip.fare * TIP_RULES.regular.waitDrainPctPerSec * 2, 1);
    // Dropping off needs the driver back in.
    const dest = r.destSpot!;
    parkAt(s.cab, dest.zoneX, dest.zoneZ);
    run(r, s.cab, 1, false);
    expect(r.phase).toBe('riding');
    run(r, s.cab, 0.2, true);
    expect(r.events.paidFare).toBeGreaterThan(0);
  });

  it('debug skip ride pays and returns to search', () => {
    const s = setup();
    boardOne(s);
    s.rides.skipRide(s.cab);
    expect(s.rides.events.paidFare).toBeGreaterThan(0);
    expect(s.rides.phase).toBe('search');
  });

  it('keeps spawning across many rides without leaking slots', () => {
    const s = setup();
    for (let ride = 0; ride < 15; ride++) {
      boardOne(s);
      expect(s.rides.phase).toBe('riding');
      s.rides.skipRide(s.cab);
      s.rides.consumeEvents();
      s.cab.speed = 5;
      run(s.rides, s.cab, s.tuning.leaveTime + s.tuning.fadeTime + s.tuning.spawnInterval);
      s.cab.speed = 0;
    }
    const used = s.rides.passengers.filter((p) => p.state !== 'inactive').length;
    expect(used).toBeLessThanOrEqual(s.tuning.maxHailing);
  });
});
