import { describe, expect, it } from 'vitest';
import { ridesTuning } from '../config/rides';
import { heroArt } from '../config/heroArt';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { townArt } from '../config/townArt';
import { findCurbSpots, RoadGraph } from './roadGraph';
import { facesAway, newPlacement, placeLandmarks, reservedTiles, roofTile, storefront } from './landmarks';
import { dressTown } from './townDressing';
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

  it('A2: a stop whose facade faces away from the camera has a house behind it, and its prop goes on that roof', () => {
    const houses: readonly string[] = townArt.houses;
    const houseTiles = new Set(dressTown(grid, reservedTiles(grid)).filter((pl) => houses.includes(pl.piece)).map((pl) => grid.rowAt(pl.z) * grid.cols + grid.colAt(pl.x)));
    const away = spots.filter(facesAway);
    expect(away.length).toBeGreaterThan(10);
    const a = newPlacement('Shop_Awning');
    const p = newPlacement('Prop_Ring');
    let onHouse = 0;
    for (const s of away) {
      const t = roofTile(grid, s);
      expect(grid.rule(t.col, t.row)?.kind, `tile behind spot ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`).not.toBe('road');
      if (!houseTiles.has(t.row * grid.cols + t.col)) continue;
      onHouse++;
      storefront(s, a, p, { x: grid.centerX(t.col), z: grid.centerZ(t.row), top: 7 });
      expect([p.x, p.z, p.yaw, p.scale]).toEqual([grid.centerX(t.col), grid.centerZ(t.row), 0, heroArt.landmarks.roofPropScale]);
      expect(p.y).toBeCloseTo(7 - heroArt.landmarks.roofSink);
    }
    // Most back-facing stops stand in front of a house (plazas and the garage have none: the prop stays down).
    expect(onHouse / away.length).toBeGreaterThan(0.7);
    // A stop facing the camera keeps its sidewalk prop whatever the roof.
    const front = spots.find((s) => !facesAway(s));
    if (front) {
      storefront(front, a, p, { x: 0, z: 0, top: 7 });
      expect(p.y).toBeLessThan(1);
      expect(p.scale).toBe(heroArt.landmarks.propScale);
    }
  });

  it('reserves only park tiles for the park features', () => {
    for (const t of reservedTiles(grid)) expect(grid.rule(t % grid.cols, Math.floor(t / grid.cols))?.kind).toBe('park');
  });
});
