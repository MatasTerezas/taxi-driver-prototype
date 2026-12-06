import { describe, expect, it } from 'vitest';
import { fromPerimeter, spreadOnPerimeter, toPerimeter, type EdgeRect } from './edgeLayout';

const r: EdgeRect = { left: 30, top: 120, right: 360, bottom: 700 };
const P = 2 * (330 + 580);

describe('edge arrow layout (DESIGN §5: arrows never stack)', () => {
  it('maps points on every edge to the perimeter and back', () => {
    const out = { x: 0, y: 0 };
    for (const [x, y] of [
      [100, 120],
      [360, 400],
      [200, 700],
      [30, 500],
      [30, 120],
    ] as const) {
      fromPerimeter(r, toPerimeter(r, x, y), out);
      expect(out.x).toBeCloseTo(x);
      expect(out.y).toBeCloseTo(y);
    }
  });

  it('nudges two arrows at the same spot apart to the spacing, along the edge', () => {
    const s = new Float64Array([toPerimeter(r, 360, 400), toPerimeter(r, 360, 400)]);
    spreadOnPerimeter(s, 2, P, 50, new Int32Array(2));
    expect(Math.abs((s[1] ?? 0) - (s[0] ?? 0))).toBeCloseTo(50);
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    fromPerimeter(r, s[0] ?? 0, a);
    fromPerimeter(r, s[1] ?? 0, b);
    expect(a.x).toBe(360);
    expect(b.x).toBe(360);
    expect(Math.abs(a.y - b.y)).toBeCloseTo(50);
  });

  it('leaves arrows that are already apart where they are, and spreads a cluster of three', () => {
    const s = new Float64Array([100, 600, 1200]);
    spreadOnPerimeter(s, 3, P, 50, new Int32Array(3));
    expect([...s]).toEqual([100, 600, 1200]);
    const c = new Float64Array([500, 510, 505]);
    spreadOnPerimeter(c, 3, P, 50, new Int32Array(3));
    const sorted = [...c].sort((x, y) => x - y);
    expect((sorted[1] ?? 0) - (sorted[0] ?? 0)).toBeGreaterThan(45);
    expect((sorted[2] ?? 0) - (sorted[1] ?? 0)).toBeGreaterThan(45);
  });

  it('works across the wrap-around at the top-left corner', () => {
    const s = new Float64Array([2, P - 2]);
    spreadOnPerimeter(s, 2, P, 50, new Int32Array(2));
    const gap = (((s[0] ?? 0) - (s[1] ?? 0)) % P + P) % P;
    expect(gap).toBeCloseTo(50);
  });
});
