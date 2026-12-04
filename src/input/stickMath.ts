import { wrapAngle } from '../core/math';

/**
 * Pure input mapping (no DOM). Screen-relative: screen right = world +X (east),
 * screen down = world +Z (south). The camera never rotates, so this mapping is fixed (DESIGN §5).
 */
export interface StickVector {
  dirX: number;
  dirZ: number;
  magnitude: number;
}

/**
 * Converts a joystick drag (pixels from the stick origin) to a unit direction and a 0–1 magnitude.
 * Inside the dead zone the magnitude is 0; outside it is remapped so it still starts at 0.
 */
export function stickFromDrag(dx: number, dy: number, radius: number, deadZone: number, out: StickVector): StickVector {
  const len = Math.hypot(dx, dy);
  const n = Math.min(1, len / radius);
  if (len < 1e-6 || n <= deadZone) {
    out.magnitude = 0;
    return out;
  }
  out.dirX = dx / len;
  out.dirZ = dy / len;
  out.magnitude = (n - deadZone) / (1 - deadZone);
  return out;
}

/** WASD/arrows to a unit direction (8-way). Opposite keys cancel. Magnitude is 1 or 0. */
export function keysToVector(up: boolean, down: boolean, left: boolean, right: boolean, out: StickVector): StickVector {
  const x = (right ? 1 : 0) - (left ? 1 : 0);
  const z = (down ? 1 : 0) - (up ? 1 : 0);
  if (x === 0 && z === 0) {
    out.magnitude = 0;
    return out;
  }
  const len = Math.hypot(x, z);
  out.dirX = x / len;
  out.dirZ = z / len;
  out.magnitude = 1;
  return out;
}

/**
 * Rotates the current keyboard direction toward the target so diagonals don't snap.
 * A new press from rest jumps straight to the target (no lag on the first input);
 * releasing all keys is handled by the caller (magnitude 0 = brake right away).
 */
export function smoothDirection(current: StickVector, target: StickVector, rate: number, dt: number): StickVector {
  if (target.magnitude === 0) {
    current.magnitude = 0;
    return current;
  }
  if (current.magnitude === 0) {
    current.dirX = target.dirX;
    current.dirZ = target.dirZ;
    current.magnitude = 1;
    return current;
  }
  // Rotate by angle, not by lerping vectors: a vector lerp toward the exact opposite key
  // (W then S) never leaves the line and stays stuck pointing the old way.
  const t = 1 - Math.exp(-rate * dt);
  const cur = Math.atan2(current.dirX, current.dirZ);
  const tgt = Math.atan2(target.dirX, target.dirZ);
  const a = cur + wrapAngle(tgt - cur) * t;
  current.dirX = Math.sin(a);
  current.dirZ = Math.cos(a);
  current.magnitude = 1;
  return current;
}
