import { describe, expect, it } from 'vitest';
import { ridesTuning } from '../config/rides';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { findCurbSpots, RoadGraph, UNREACHABLE } from './roadGraph';
import { TownGrid } from './townGrid';

// A small test town: a ring road around one block, a dead-end stub, and an island road cut off by trees.
const MAP = [
  'TTTTTTT', //
  'T.....T',
  'T.BBB.T',
  'T.BBB.T',
  'T.....T',
  'T.TTTTT',
  'TTT..TT',
];

function setup(map: readonly string[] = MAP): { grid: TownGrid; graph: RoadGraph } {
  const grid = new TownGrid(map, TILE_RULES, 10);
  return { grid, graph: new RoadGraph(grid) };
}

describe('RoadGraph pathfinding', () => {
  it('counts tile steps over drivable tiles only', () => {
    const { graph } = setup();
    const f = graph.makeField();
    expect(graph.distancesFrom(graph.index(1, 1), f)).toBe(true);
    expect(f[graph.index(5, 1)]).toBe(4);
    expect(f[graph.index(5, 4)]).toBe(7);
    expect(f[graph.index(1, 5)]).toBe(4);
    expect(f[graph.index(3, 2)]).toBe(UNREACHABLE); // building
  });

  it('marks cut-off roads unreachable', () => {
    const { graph } = setup();
    const f = graph.makeField();
    graph.distancesFrom(graph.index(1, 1), f);
    expect(f[graph.index(3, 6)]).toBe(UNREACHABLE);
  });

  it('refuses a non-drivable start', () => {
    const { graph } = setup();
    const f = graph.makeField();
    expect(graph.distancesFrom(graph.index(3, 2), f)).toBe(false);
    expect(f.every((v) => v === UNREACHABLE)).toBe(true);
  });

  it('traces a shortest path that keeps going straight and turns once', () => {
    const { graph } = setup();
    const field = graph.makeField();
    graph.distancesFrom(graph.index(5, 4), field); // destination: bottom-right corner
    const out = new Int32Array(graph.size);
    const n = graph.trace(field, graph.index(1, 1), 1, 0, out); // heading east
    expect(n).toBe(8);
    const cols = Array.from(out.subarray(0, n), (i) => graph.colOf(i));
    const rows = Array.from(out.subarray(0, n), (i) => graph.rowOf(i));
    // East along row 1 to the corner, then south: an L, not a staircase.
    expect(cols).toEqual([1, 2, 3, 4, 5, 5, 5, 5]);
    expect(rows).toEqual([1, 1, 1, 1, 1, 2, 3, 4]);
  });

  it('recomputes from anywhere on the field (straying needs no new search)', () => {
    const { graph } = setup();
    const field = graph.makeField();
    graph.distancesFrom(graph.index(5, 4), field);
    const out = new Int32Array(graph.size);
    const n = graph.trace(field, graph.index(1, 5), 0, -1, out); // the dead-end stub
    expect(n).toBe(field[graph.index(1, 5)]! + 1);
    expect(out[n - 1]).toBe(graph.index(5, 4));
  });

  it('returns 0 from an unreachable tile', () => {
    const { graph } = setup();
    const field = graph.makeField();
    graph.distancesFrom(graph.index(5, 4), field);
    expect(graph.trace(field, graph.index(3, 6), 1, 0, new Int32Array(graph.size))).toBe(0);
  });
});

describe('curb spots', () => {
  it('puts one spot mid-sidewalk on each building edge that faces a road', () => {
    const { grid, graph } = setup();
    const spots = findCurbSpots(grid, graph, 2);
    // The 3×2 block has 3 + 3 + 2 + 2 road-facing edges.
    expect(spots).toHaveLength(10);
    const inset = TILE_RULES.B!.footInset!;
    for (const s of spots) {
      const col = grid.colAt(s.x);
      const row = grid.rowAt(s.z);
      expect(grid.char(col, row)).toBe('B');
      expect(grid.isRoad(graph.colOf(s.roadIndex), graph.rowOf(s.roadIndex))).toBe(true);
      // Mid-sidewalk: half the inset from the road edge.
      const edge = s.nx !== 0 ? grid.centerX(col) + s.nx * 5 : grid.centerZ(row) + s.nz * 5;
      const along = s.nx !== 0 ? s.x : s.z;
      expect(Math.abs(edge - along)).toBeCloseTo(inset / 2);
      // The zone sits on the road tile, pulled toward this curb.
      expect(grid.isRoad(grid.colAt(s.zoneX), grid.rowAt(s.zoneZ))).toBe(true);
    }
  });
});

describe('the real town map', () => {
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
  const graph = new RoadGraph(grid);
  const spots = findCurbSpots(grid, graph, ridesTuning.dropCurbOffset);

  it('is one connected road network (no unreachable passengers or destinations)', () => {
    const f = graph.makeField();
    let start = -1;
    for (let i = 0; i < graph.size && start < 0; i++) if (graph.isDrivable(i)) start = i;
    graph.distancesFrom(start, f);
    for (let i = 0; i < graph.size; i++) {
      if (graph.isDrivable(i)) expect(f[i], `tile ${graph.colOf(i)},${graph.rowOf(i)}`).not.toBe(UNREACHABLE);
    }
  });

  it('offers a destination in the ride range from every spot', () => {
    const f = graph.makeField();
    const tile = grid.tileSize;
    for (const from of spots) {
      graph.distancesFrom(from.roadIndex, f);
      const ok = spots.some((s) => {
        const m = f[s.roadIndex]! * tile;
        return m >= ridesTuning.rideMinDistance && m <= ridesTuning.rideMaxDistance;
      });
      expect(ok).toBe(true);
    }
  });
});
