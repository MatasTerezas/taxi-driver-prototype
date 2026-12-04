import { describe, expect, it } from 'vitest';
import { SPAWN, TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { TownGrid } from './townGrid';

describe('town data', () => {
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);

  it('parses: rectangular, known tiles only', () => {
    expect(grid.cols).toBeGreaterThan(5);
    expect(grid.rows).toBeGreaterThan(5);
  });

  it('spawns the cab on a road', () => {
    expect(grid.isRoad(SPAWN.cab.col, SPAWN.cab.row)).toBe(true);
  });

  it('spawns the driver ~4 m from the cab (DESIGN §8)', () => {
    const d = Math.hypot(SPAWN.playerOffset.x, SPAWN.playerOffset.z);
    expect(d).toBeGreaterThan(3);
    expect(d).toBeLessThan(6);
  });

  it('has a park, a garage pad and a solid edge', () => {
    let park = 0;
    let pad = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const kind = grid.rule(c, r)?.kind;
        if (kind === 'park') park++;
        if (kind === 'garagePad') pad++;
        const edge = r === 0 || c === 0 || r === grid.rows - 1 || c === grid.cols - 1;
        if (edge) expect(grid.rule(c, r)?.carSolid).toBe(true);
      }
    }
    expect(park).toBeGreaterThan(0);
    expect(pad).toBeGreaterThan(0);
  });

  it('round-trips tile <-> world coordinates', () => {
    expect(grid.colAt(grid.centerX(7))).toBe(7);
    expect(grid.rowAt(grid.centerZ(3))).toBe(3);
  });

  it('rejects ragged rows and unknown tiles', () => {
    expect(() => new TownGrid(['..', '...'], TILE_RULES, 10)).toThrow();
    expect(() => new TownGrid(['.?'], TILE_RULES, 10)).toThrow();
  });
});
