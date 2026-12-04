import { describe, expect, it } from 'vitest';
import { TILE_RULES } from '../config/town';
import { makeCircleHit, pushOutOfBox, TileCollisionWorld } from './collision';
import { TownGrid } from './townGrid';

describe('pushOutOfBox', () => {
  it('pushes a touching circle out along the nearest face', () => {
    const out = { x: 0, z: 0 };
    expect(pushOutOfBox(-0.5, 0.5, 1, 0, 0, 2, 2, out)).toBe(true);
    expect(out.x).toBeCloseTo(-0.5);
    expect(out.z).toBeCloseTo(0);
  });

  it('ignores circles that do not touch', () => {
    expect(pushOutOfBox(-2, 0.5, 1, 0, 0, 2, 2, { x: 0, z: 0 })).toBe(false);
  });

  it('gets a centre that is inside the box out the shortest way', () => {
    const out = { x: 0, z: 0 };
    pushOutOfBox(0.2, 1, 0.5, 0, 0, 2, 2, out);
    expect(out.x).toBeCloseTo(-0.7);
  });
});

describe('TileCollisionWorld', () => {
  // 3×3: a building in the middle, roads around it, park on the right.
  const grid = new TownGrid(['...', '.BP', '...'], TILE_RULES, 10);
  const world = new TileCollisionWorld(grid);
  const hit = makeCircleHit();

  it('blocks the car at the building curb', () => {
    // Building tile spans x -5..5, z -5..5. A car circle at x = -5.5 overlaps by 0.5.
    world.resolveCircle(-5.5, 0, 1, 'car', hit);
    expect(hit.hit).toBe(true);
    expect(hit.nx).toBeCloseTo(-1);
    expect(hit.pushX).toBeCloseTo(-0.5);
  });

  it('lets the player onto the sidewalk but not into the building', () => {
    world.resolveCircle(-4.5, 0, 0.35, 'foot', hit);
    expect(hit.hit).toBe(false);
    world.resolveCircle(-3.5, 0, 0.35, 'foot', hit);
    expect(hit.hit).toBe(true);
  });

  it('keeps the car out of the park but lets the player in', () => {
    world.resolveCircle(10, 0, 1, 'car', hit);
    expect(hit.hit).toBe(true);
    world.resolveCircle(12, 0, 0.35, 'foot', hit);
    expect(hit.hit).toBe(false);
  });

  it('treats outside the map as a wall', () => {
    world.resolveCircle(-14.5, -10, 1, 'car', hit);
    expect(hit.hit).toBe(true);
    expect(hit.nx).toBeCloseTo(1);
  });
});
