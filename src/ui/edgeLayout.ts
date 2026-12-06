/**
 * Spreads edge arrows apart along the frame edge (DESIGN §5): two targets in the same direction would
 * otherwise draw one arrow on top of the other. Positions live on a rectangle; each is turned into its
 * distance along the perimeter, neighbours closer than `spacing` are pushed apart symmetrically, and the
 * result is mapped back. Pure and allocation-free: callers pass preallocated arrays.
 */
export interface EdgeRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Clockwise distance along the rectangle from its top-left corner to a point on its edge. */
export function toPerimeter(r: EdgeRect, x: number, y: number): number {
  const w = r.right - r.left;
  const h = r.bottom - r.top;
  // Distance to each edge; the point sits on the nearest one.
  const dTop = Math.abs(y - r.top);
  const dRight = Math.abs(x - r.right);
  const dBottom = Math.abs(y - r.bottom);
  const dLeft = Math.abs(x - r.left);
  const m = Math.min(dTop, dRight, dBottom, dLeft);
  if (m === dTop) return clampTo(x - r.left, w);
  if (m === dRight) return w + clampTo(y - r.top, h);
  if (m === dBottom) return w + h + clampTo(r.right - x, w);
  return 2 * w + h + clampTo(r.bottom - y, h);
}

/** Point on the rectangle at perimeter distance `s` (wraps). Writes into `out`. */
export function fromPerimeter(r: EdgeRect, s: number, out: { x: number; y: number }): void {
  const w = r.right - r.left;
  const h = r.bottom - r.top;
  const p = 2 * (w + h);
  let t = ((s % p) + p) % p;
  if (t <= w) {
    out.x = r.left + t;
    out.y = r.top;
    return;
  }
  t -= w;
  if (t <= h) {
    out.x = r.right;
    out.y = r.top + t;
    return;
  }
  t -= h;
  if (t <= w) {
    out.x = r.right - t;
    out.y = r.bottom;
    return;
  }
  t -= w;
  out.x = r.left;
  out.y = r.bottom - t;
}

/**
 * Pushes perimeter positions `s[0..n)` apart to at least `spacing` (including across the wrap-around),
 * keeping their order. `order` is scratch of length ≥ n. A few relaxation passes settle small clusters.
 */
export function spreadOnPerimeter(s: Float64Array, n: number, perimeter: number, spacing: number, order: Int32Array): void {
  if (n < 2) return;
  for (let i = 0; i < n; i++) order[i] = i;
  // Insertion sort by position: n is tiny (≤ 6 arrows).
  for (let i = 1; i < n; i++) {
    const k = order[i] ?? 0;
    let j = i - 1;
    while (j >= 0 && (s[order[j] ?? 0] ?? 0) > (s[k] ?? 0)) {
      order[j + 1] = order[j] ?? 0;
      j--;
    }
    order[j + 1] = k;
  }
  const gapMin = Math.min(spacing, perimeter / n);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      const a = order[i] ?? 0;
      const b = order[(i + 1) % n] ?? 0;
      const sa = s[a] ?? 0;
      let sb = s[b] ?? 0;
      if (i === n - 1) sb += perimeter;
      const gap = sb - sa;
      if (gap >= gapMin) continue;
      const push = (gapMin - gap) / 2;
      s[a] = sa - push;
      s[b] = (s[b] ?? 0) + push;
    }
  }
}

function clampTo(v: number, max: number): number {
  return v < 0 ? 0 : v > max ? max : v;
}
