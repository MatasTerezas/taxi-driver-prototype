export const TAU = Math.PI * 2;

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Wraps an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Linear lerp between angles along the shortest arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

/** Moves `v` toward `target` by at most `maxDelta`. */
export function moveToward(v: number, target: number, maxDelta: number): number {
  if (Math.abs(target - v) <= maxDelta) return target;
  return v + Math.sign(target - v) * maxDelta;
}

/** Fraction to blend per step for exponential smoothing at `rate` (1/s), frame-rate independent. */
export function expBlend(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

/** State for a critically damped spring (one axis). */
export interface DampState {
  value: number;
  velocity: number;
}

/**
 * Critically damped spring toward `target` (Game Programming Gems 4, "smooth damp").
 * Stable at any dt and never overshoots on a fixed target. Mutates `s`, allocates nothing.
 */
export function smoothDamp(s: DampState, target: number, smoothTime: number, dt: number): number {
  const omega = 2 / Math.max(0.0001, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = s.value - target;
  const temp = (s.velocity + omega * change) * dt;
  s.velocity = (s.velocity - omega * temp) * exp;
  s.value = target + (change + temp) * exp;
  return s.value;
}
