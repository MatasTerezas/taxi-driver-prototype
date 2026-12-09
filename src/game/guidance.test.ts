import { describe, expect, it } from 'vitest';
import { OBJECTIVES, type StepData } from '../config/objectives';
import { SPAWN, TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import type { InputState } from '../input/input';
import { TileCollisionWorld } from '../world/collision';
import { TownGrid } from '../world/townGrid';
import { Game } from './game';
import { GuidanceTargets, type TargetKind } from './guidance';
import { routePolyline, type RouteGuide } from './routeGuide';

/**
 * Guidance (phase 8, R2, R4): every on-map target of every objective step can be found (an edge arrow, a
 * marker or zone, and route chevrons for fixed places), and every route line runs on drivable road: no
 * diagonals across blocks (the bug in wrong_routing/: the first errand leg was aimed at the final drop-off).
 */

const DT = 1 / 60;
const IDLE: InputState = { dirX: 0, dirZ: -1, magnitude: 0, brake: false, exit: false };

function makeGame(): Game {
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  return new Game(grid, new TileCollisionWorld(grid));
}

function runFor(g: Game, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    g.step(IDLE, DT);
    g.consumeEvents();
    g.rides.consumeEvents();
    g.objectives.consumeEvents();
  }
}

/** Centre of the garage pad (the HUD takes it from the garage view; same tiles). */
function padCentre(g: Game): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (let row = 0; row < g.grid.rows; row++) {
    for (let col = 0; col < g.grid.cols; col++) {
      if (g.grid.rule(col, row)?.kind !== 'garagePad') continue;
      x += g.grid.centerX(col);
      z += g.grid.centerZ(row);
      n++;
    }
  }
  return { x: x / n, z: z / n };
}

const pts = new Float32Array(4096);

/** Every segment on drivable tiles; between route tiles, one straight grid step (no diagonals). */
function expectOnRoad(g: Game, guide: RouteGuide, label: string): void {
  expect(guide.active, `${label}: route shown`).toBe(true);
  const n = routePolyline(g.graph, guide, g.car.x, g.car.z, pts);
  expect(n, label).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < n; i++) {
    const ax = pts[2 * i - 2] ?? 0;
    const az = pts[2 * i - 1] ?? 0;
    const bx = pts[2 * i] ?? 0;
    const bz = pts[2 * i + 1] ?? 0;
    if (i > 1 && i < n - 1) {
      expect(Math.abs(bx - ax) + Math.abs(bz - az), `${label}: segment ${i} is one tile`).toBeCloseTo(TILE_SIZE, 3);
      expect(Math.min(Math.abs(bx - ax), Math.abs(bz - az)), `${label}: segment ${i} diagonal`).toBeCloseTo(0, 3);
    }
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    for (let j = 0; j <= k; j++) {
      const x = ax + ((bx - ax) * j) / k;
      const z = az + ((bz - az) * j) / k;
      expect(g.grid.isDrivable(g.grid.colAt(x), g.grid.rowAt(z)), `${label}: segment ${i} leaves the road at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(true);
    }
  }
  // The line ends at its target tile.
  const last = g.graph.index(g.grid.colAt(guide.endX), g.grid.rowAt(guide.endZ));
  const tgt = guide.target;
  const adjacent = Math.abs(g.graph.colOf(last) - g.graph.colOf(tgt)) + Math.abs(g.graph.rowOf(last) - g.graph.rowOf(tgt));
  // (The gate line sits on a tile edge: its point may read as the neighbouring tile.)
  expect(adjacent, `${label}: line ends at its target`).toBeLessThanOrEqual(1);
}

function countKind(t: GuidanceTargets, kind: TargetKind): number {
  let n = 0;
  for (let i = 0; i < t.count; i++) if (t.list[i]?.kind === kind) n++;
  return n;
}

/** Every drop-off / errand target sits on a drivable tile the cab can reach by road (phase 9, O9). */
function expectReachableTargets(g: Game, t: GuidanceTargets, label: string): void {
  const cab = g.graph.index(g.grid.colAt(g.car.x), g.grid.rowAt(g.car.z));
  for (let i = 0; i < t.count; i++) {
    const tg = t.list[i];
    if (!tg || (tg.kind !== 'destination' && tg.kind !== 'errand')) continue;
    const tile = g.graph.index(g.grid.colAt(tg.x), g.grid.rowAt(tg.z));
    expect(g.graph.isDrivable(tile), `${label}: ${tg.kind} on the road`).toBe(true);
    expect(g.graph.dist(cab, tile), `${label}: ${tg.kind} reachable`).toBeGreaterThanOrEqual(0);
  }
}

function placeCab(g: Game, col: number, row: number): void {
  g.car.teleport(g.grid.centerX(col), g.grid.centerZ(row), Math.PI / 2);
  g.car.speed = 0;
  g.car.stoppedTime = 0;
}

/** Drives (by teleport) through one ride, checking each leg's guidance, until it is paid. */
function checkRide(g: Game, t: GuidanceTargets, pad: { x: number; z: number }, label: string, hailing: number, intro: boolean): void {
  const r = g.rides;
  for (let i = 0; i < 20 * 60 && r.hailingCount === 0 && r.phase === 'search'; i++) runFor(g, DT);
  expect(r.hailingCount, `${label}: someone hails`).toBeGreaterThan(0);
  t.collect(g, false, pad.x, pad.z);
  expect(t.has('passenger'), `${label}: passenger arrow`).toBe(true);
  // One named passenger waiting: chevrons to them (O1's choice of three and the intro keep bubbles + arrows).
  if (hailing <= 1 && !intro) {
    expect(g.objectives.guideKind, label).toBe('passenger');
    expectOnRoad(g, g.objectives.guide, `${label} pickup`);
  }
  const p = r.passengers.find((q) => q.state === 'hailing');
  const spot = p ? r.spots[p.spot] : undefined;
  g.car.teleport(spot?.zoneX ?? 0, spot?.zoneZ ?? 0, Math.PI / 2);
  runFor(g, 2);
  expect(r.phase, `${label}: boarded`).toBe('riding');
  const rides = r.wallet.ridesDone;
  for (let leg = 0; leg < 5 && r.wallet.ridesDone === rides; leg++) {
    const ll = `${label} leg ${leg}`;
    t.collect(g, false, pad.x, pad.z);
    const errand = r.nextErrand;
    if (errand) {
      expect(t.has('errand'), `${ll}: errand arrow`).toBe(true);
      expect(r.route.target, `${ll}: route aims at the errand`).toBe(errand.roadIndex);
    } else {
      // Phase 9 (O9): a carpool keeps an arrow on each drop-off until the first friend is out, then one.
      expect(countKind(t, 'destination'), `${ll}: destination arrows`).toBe(r.dest2Spot ? 2 : 1);
    }
    expectReachableTargets(g, t, ll);
    // A carpool's order is the player's: two arrows, no line until they choose (DESIGN §9 O9).
    if (r.guide) {
      expect(errand ? true : r.route.target === r.destSpot?.roadIndex, `${ll}: route aims at the drop-off`).toBe(true);
      expectOnRoad(g, r.route, ll);
    } else expect(r.dest2Spot, `${ll}: unguided only for a carpool`).toBeTruthy();
    // From a different corner of town too (straying re-traces the route).
    placeCab(g, 25, 25);
    runFor(g, DT);
    if (r.guide) expectOnRoad(g, r.route, `${ll} from the harbour corner`);
    const z = errand ?? r.destSpot;
    g.car.teleport(z?.zoneX ?? 0, z?.zoneZ ?? 0, Math.PI / 2);
    runFor(g, 0.5);
  }
  expect(r.wallet.ridesDone, `${label}: delivered`).toBeGreaterThan(rides);
}

describe('drop spots (phase 9, R2): every kerb spot stands on a sidewalk, its zone on road reachable from spawn', () => {
  it('all spots', () => {
    const g = makeGame();
    const spawn = g.graph.index(SPAWN.cab.col, SPAWN.cab.row);
    expect(g.rides.spots.length).toBeGreaterThan(50);
    for (const [i, s] of g.rides.spots.entries()) {
      const stand = g.grid.rule(g.grid.colAt(s.x), g.grid.rowAt(s.z))?.kind;
      expect(stand === 'building' || stand === 'garage', `spot ${i} stands on ${stand}`).toBe(true);
      const zone = g.graph.index(g.grid.colAt(s.zoneX), g.grid.rowAt(s.zoneZ));
      expect(zone, `spot ${i}: zone on its road tile`).toBe(s.roadIndex);
      expect(g.graph.dist(spawn, zone), `spot ${i}: zone reachable`).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('guidance (phase 8): every target of every objective step is shown, every route line on the road', () => {
  for (const [oi, o] of OBJECTIVES.entries()) {
    it(`${o.id}`, () => {
      o.steps.forEach((step: StepData, si) => {
        const g = makeGame();
        const r = g.objectives;
        const pad = padCentre(g);
        const t = new GuidanceTargets(8);
        const label = `${o.id} step ${si} (${step.kind})`;
        g.rides.wallet.money = 500;
        r.start(oi);
        g.mode = 'drive';
        placeCab(g, SPAWN.cab.col, SPAWN.cab.row);
        r.jumpToStep(si);
        runFor(g, DT);
        const has = (k: TargetKind): boolean => {
          t.collect(g, false, pad.x, pad.z);
          return t.has(k);
        };
        switch (step.kind) {
          case 'glide':
          case 'card':
            // Nothing on the map to find (a camera move, a card).
            break;
          case 'enterCab':
            g.mode = 'foot';
            runFor(g, DT);
            expect(has('cab'), label).toBe(true);
            break;
          case 'coins':
            // The coin trail is the route; the passenger has a bubble and an arrow.
            expect(r.coinLive.some((c) => c === 1), label).toBe(true);
            expect(has('passenger'), label).toBe(true);
            break;
          case 'reachOwner':
            expect(has('park'), label).toBe(true);
            expect(r.guideKind, label).toBe('park');
            expectOnRoad(g, r.guide, label);
            expect(r.parkSteps(r.guide.target), `${label}: ends at the park kerb`).toBe(0);
            g.mode = 'foot';
            runFor(g, DT);
            expect(has('owner'), `${label} on foot`).toBe(true);
            break;
          case 'gate':
            expect(has('gate'), label).toBe(true);
            expect(r.guideKind, label).toBe('gate');
            expectOnRoad(g, r.guide, label);
            break;
          case 'buy':
            expect(has('garage'), `${label}: lit garage arrow`).toBe(true);
            expect(r.guideKind, label).toBe('garage');
            expectOnRoad(g, r.guide, label);
            expect(g.grid.rule(g.graph.colOf(r.guide.target), g.graph.rowOf(r.guide.target))?.kind, `${label}: ends on the pad`).toBe('garagePad');
            break;
          case 'ride':
            checkRide(g, t, pad, label, o.hailing, o.id === 'intro');
            break;
          default: {
            // A new step kind must say how it is guided.
            const never: never = step;
            throw new Error(`unguided step kind ${(never as StepData).kind}`);
          }
        }
      });
    }, 60_000);
  }
});
