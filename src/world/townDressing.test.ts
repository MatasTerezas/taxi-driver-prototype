import { describe, expect, it } from 'vitest';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { ROAD_OPEN, townArt } from '../config/townArt';
import { dressTown, roadMask, roadPiece, SIDE, turnMask, type Placement } from './townDressing';
import { TownGrid } from './townGrid';

const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
const tileOf = (p: Placement): [number, number] => [grid.colAt(p.x), grid.rowAt(p.z)];
const isRoadPiece = (p: Placement): boolean => p.piece.startsWith('Road_');

describe('town dressing (phase 8): kit pieces from the tile map', () => {
  it('turns side masks the way three.js turns objects (east → north → west → south)', () => {
    expect(turnMask(SIDE.E, 1)).toBe(SIDE.N);
    expect(turnMask(SIDE.N, 1)).toBe(SIDE.W);
    expect(turnMask(SIDE.S, 3)).toBe(SIDE.W);
    expect(turnMask(SIDE.E | SIDE.W, 1)).toBe(SIDE.N | SIDE.S);
  });

  it('every connected side mask has a road piece whose open sides match exactly', () => {
    for (let mask = 1; mask < 16; mask++) {
      const r = roadPiece(mask);
      const open = ROAD_OPEN[r.piece as keyof typeof ROAD_OPEN];
      expect(turnMask(open, r.turns), `mask ${mask}`).toBe(mask);
    }
  });

  it('each road tile gets exactly one road piece, open toward every drivable neighbour and closed elsewhere', () => {
    const placed = dressTown(grid);
    const roads = new Map<string, Placement[]>();
    for (const p of placed.filter(isRoadPiece)) {
      const key = tileOf(p).join(',');
      roads.set(key, [...(roads.get(key) ?? []), p]);
    }
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const here = roads.get(`${col},${row}`) ?? [];
        if (grid.rule(col, row)?.kind !== 'road') {
          expect(here, `no road piece on ${col},${row}`).toHaveLength(0);
          continue;
        }
        expect(here, `road tile ${col},${row}`).toHaveLength(1);
        const p = here[0] as Placement;
        expect(p.x).toBe(grid.centerX(col));
        expect(p.z).toBe(grid.centerZ(row));
        const open = ROAD_OPEN[p.piece as keyof typeof ROAD_OPEN];
        expect(turnMask(open, p.turns), `${p.piece} at ${col},${row}`).toBe(roadMask(grid, col, row));
      }
    }
  });

  it('nothing but road pieces stands on a drivable tile, so the cab never drives through a prop (lamp poles included)', () => {
    for (const p of dressTown(grid)) {
      if (isRoadPiece(p)) continue;
      let [col, row] = tileOf(p);
      if (p.piece === 'Lamp') {
        // the pole, not the model's centre: offset along the model's +z, turned
        const a = p.turns * (Math.PI / 2);
        col = grid.colAt(p.x + Math.sin(a) * townArt.lampPoleOffsetZ);
        row = grid.rowAt(p.z + Math.cos(a) * townArt.lampPoleOffsetZ);
      }
      expect(grid.isDrivable(col, row), `${p.piece} at ${col},${row}`).toBe(false);
    }
  });

  it('a house on every building tile, facing a road, with a roof colour; none elsewhere', () => {
    const houses = dressTown(grid).filter((p) => p.piece.startsWith('House_'));
    const buildingTiles = TOWN_MAP.join('').split('').filter((c) => TILE_RULES[c]?.kind === 'building').length;
    expect(houses).toHaveLength(buildingTiles);
    for (const h of houses) {
      const [col, row] = tileOf(h);
      expect(grid.rule(col, row)?.kind).toBe('building');
      expect(h.tint).toBeGreaterThanOrEqual(0);
      // the front (+z of the model) turned to face a drivable neighbour
      const front = turnMask(SIDE.S, h.turns);
      const dc = front === SIDE.E ? 1 : front === SIDE.W ? -1 : 0;
      const dr = front === SIDE.S ? 1 : front === SIDE.N ? -1 : 0;
      expect(grid.isDrivable(col + dc, row + dr), `house at ${col},${row} faces a road`).toBe(true);
    }
  });

  it('is deterministic (the same town on every load)', () => {
    expect(dressTown(grid)).toEqual(dressTown(grid));
  });
});
