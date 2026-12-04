import { describe, expect, it } from 'vitest';
import { keysToVector, smoothDirection, stickFromDrag, type StickVector } from './stickMath';

const v = (): StickVector => ({ dirX: 0, dirZ: -1, magnitude: 0 });

describe('stickFromDrag', () => {
  it('is zero inside the dead zone', () => {
    expect(stickFromDrag(5, 0, 60, 0.12, v()).magnitude).toBe(0);
  });

  it('remaps so magnitude starts at 0 just outside the dead zone and caps at 1', () => {
    const edge = stickFromDrag(60 * 0.12 + 0.01, 0, 60, 0.12, v());
    expect(edge.magnitude).toBeGreaterThan(0);
    expect(edge.magnitude).toBeLessThan(0.01);
    expect(stickFromDrag(500, 0, 60, 0.12, v()).magnitude).toBe(1);
  });

  it('maps screen-up to north (-z) and screen-right to east (+x)', () => {
    const up = stickFromDrag(0, -60, 60, 0.1, v());
    expect(up.dirX).toBeCloseTo(0);
    expect(up.dirZ).toBeCloseTo(-1);
    const right = stickFromDrag(60, 0, 60, 0.1, v());
    expect(right.dirX).toBeCloseTo(1);
    expect(right.dirZ).toBeCloseTo(0);
  });

  it('returns a unit direction', () => {
    const d = stickFromDrag(30, 40, 60, 0.1, v());
    expect(Math.hypot(d.dirX, d.dirZ)).toBeCloseTo(1);
  });
});

describe('keysToVector', () => {
  it('normalises diagonals', () => {
    const d = keysToVector(true, false, false, true, v());
    expect(d.magnitude).toBe(1);
    expect(d.dirX).toBeCloseTo(Math.SQRT1_2);
    expect(d.dirZ).toBeCloseTo(-Math.SQRT1_2);
  });

  it('cancels opposite keys', () => {
    expect(keysToVector(true, true, false, false, v()).magnitude).toBe(0);
    expect(keysToVector(false, false, true, true, v()).magnitude).toBe(0);
  });

  it('is zero with no keys (releasing all keys brakes)', () => {
    expect(keysToVector(false, false, false, false, v()).magnitude).toBe(0);
  });
});

describe('smoothDirection', () => {
  it('jumps to the target on the first press (no lag)', () => {
    const cur = v();
    const target = keysToVector(false, false, false, true, v());
    smoothDirection(cur, target, 18, 1 / 60);
    expect(cur.dirX).toBeCloseTo(1);
    expect(cur.magnitude).toBe(1);
  });

  it('blends toward a diagonal instead of snapping, staying unit length', () => {
    const cur = v();
    smoothDirection(cur, keysToVector(true, false, false, false, v()), 18, 1 / 60);
    smoothDirection(cur, keysToVector(true, false, false, true, v()), 18, 1 / 60);
    expect(cur.dirX).toBeGreaterThan(0);
    expect(cur.dirX).toBeLessThan(Math.SQRT1_2);
    expect(Math.hypot(cur.dirX, cur.dirZ)).toBeCloseTo(1);
  });

  it('drops to zero at once on release', () => {
    const cur = v();
    smoothDirection(cur, keysToVector(true, false, false, false, v()), 18, 1 / 60);
    smoothDirection(cur, keysToVector(false, false, false, false, v()), 18, 1 / 60);
    expect(cur.magnitude).toBe(0);
  });

  it('survives an exact reversal without a zero-length direction', () => {
    const cur = v();
    smoothDirection(cur, keysToVector(true, false, false, false, v()), 18, 1 / 60);
    for (let i = 0; i < 120; i++) smoothDirection(cur, keysToVector(false, true, false, false, v()), 18, 1 / 60);
    expect(cur.dirZ).toBeCloseTo(1, 2);
    expect(Number.isFinite(cur.dirX)).toBe(true);
  });
});
