import { describe, expect, it } from 'vitest';
import { ridesTuning } from '../config/rides';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { findCurbSpots, RoadGraph } from './roadGraph';
import { newPlacement, placeLandmarks, reservedTiles, storefront } from './landmarks';
import { TownGrid } from './townGrid';

const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
const graph = new RoadGraph(grid);
const spots = findCurbSpots(grid, graph, ridesTuning.dropCurbOffset);
const onRoad = (x: number, z: number): boolean => grid.isDrivable(grid.colAt(x), grid.rowAt(z));

describe('landmarks (phase 9, B3)', () => {
  it('puts no static landmark on the drivable road', () => {
    const all = placeLandmarks(grid, spots);
    expect(all.length).toBeGreaterThan(10);
    for (const p of all) expect(onRoad(p.x, p.z), `${p.piece} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`).toBe(false);
  });

  it('keeps every possible errand storefront (awning and prop footprint) off the road', () => {
    const a = newPlacement('Shop_Awning');
    const p = newPlacement('Prop_Ring');
    for (const s of spots) {
      storefront(s, a, p);
      expect(onRoad(a.x, a.z)).toBe(false);
      for (const [dx, dz] of [[0, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]] as const) {
        expect(onRoad(p.x + dx, p.z + dz), `prop by spot ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`).toBe(false);
      }
    }
  });

  it('reserves only park tiles for the park features', () => {
    for (const t of reservedTiles(grid)) expect(grid.rule(t % grid.cols, Math.floor(t / grid.cols))?.kind).toBe('park');
  });
});
