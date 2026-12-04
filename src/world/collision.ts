import type { TownGrid } from './townGrid';

export type CollisionLayer = 'car' | 'foot';

/** Result of resolving one circle; reused by callers to avoid allocations. */
export interface CircleHit {
  hit: boolean;
  /** Total push-out applied, m. */
  pushX: number;
  pushZ: number;
  /** Unit normal of the combined push (points away from the obstacle). */
  nx: number;
  nz: number;
}

export function makeCircleHit(): CircleHit {
  return { hit: false, pushX: 0, pushZ: 0, nx: 0, nz: 0 };
}

/** Anything a body can collide with. Kept abstract so controllers can be tested without a town. */
export interface CollisionWorld {
  /** Pushes a circle out of solid geometry. Returns the push in `out` (does not move anything). */
  resolveCircle(x: number, z: number, radius: number, layer: CollisionLayer, out: CircleHit): CircleHit;
}

const ITERATIONS = 3;

/**
 * Circle vs. tile boxes (DESIGN §10): push-out runs every step, so nothing can pass through
 * walls, and tiles outside the map are solid, so the map edge is a wall.
 */
export class TileCollisionWorld implements CollisionWorld {
  constructor(private readonly grid: TownGrid) {}

  resolveCircle(x: number, z: number, radius: number, layer: CollisionLayer, out: CircleHit): CircleHit {
    out.hit = false;
    out.pushX = 0;
    out.pushZ = 0;
    out.nx = 0;
    out.nz = 0;
    const g = this.grid;
    let cx = x;
    let cz = z;
    for (let it = 0; it < ITERATIONS; it++) {
      let moved = false;
      const c0 = g.colAt(cx - radius);
      const c1 = g.colAt(cx + radius);
      const r0 = g.rowAt(cz - radius);
      const r1 = g.rowAt(cz + radius);
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          const rule = g.rule(col, row);
          let inset = 0;
          if (rule) {
            if (layer === 'car') {
              if (!rule.carSolid) continue;
            } else {
              if (rule.footInset === null) continue;
              inset = rule.footInset;
            }
          }
          const minX = g.colMinX(col) + inset;
          const minZ = g.rowMinZ(row) + inset;
          const maxX = minX + g.tileSize - inset * 2;
          const maxZ = minZ + g.tileSize - inset * 2;
          if (pushOutOfBox(cx, cz, radius, minX, minZ, maxX, maxZ, scratch)) {
            cx += scratch.x;
            cz += scratch.z;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    out.pushX = cx - x;
    out.pushZ = cz - z;
    const len = Math.hypot(out.pushX, out.pushZ);
    if (len > 1e-6) {
      out.hit = true;
      out.nx = out.pushX / len;
      out.nz = out.pushZ / len;
    }
    return out;
  }
}

const scratch = { x: 0, z: 0 };

/** Push vector that moves a circle out of an axis-aligned box. Returns false if not touching. */
export function pushOutOfBox(
  cx: number,
  cz: number,
  r: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  out: { x: number; z: number },
): boolean {
  const px = cx < minX ? minX : cx > maxX ? maxX : cx;
  const pz = cz < minZ ? minZ : cz > maxZ ? maxZ : cz;
  const dx = cx - px;
  const dz = cz - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    out.x = (dx / d) * (r - d);
    out.z = (dz / d) * (r - d);
    return true;
  }
  // Centre inside the box: leave along the shortest axis.
  const left = cx - minX;
  const right = maxX - cx;
  const top = cz - minZ;
  const bottom = maxZ - cz;
  const m = Math.min(left, right, top, bottom);
  out.x = 0;
  out.z = 0;
  if (m === left) out.x = -(left + r);
  else if (m === right) out.x = right + r;
  else if (m === top) out.z = -(top + r);
  else out.z = bottom + r;
  return true;
}
