import type { CarTuning } from '../config/car';
import { UPGRADES, type UpgradeId } from '../config/shop';
import { makeCircleHit, type CircleHit, type CollisionWorld } from '../world/collision';
import { Car } from './car';
import { applyUpgrades, maxLevel } from './garage';

/** Plain-words effect of an upgrade level for the shop panel (DESIGN §7: "felt, not just a number"). */
export interface EffectText {
  headline: string;
  /** "now → next" in units a driver knows (km/h, %). */
  detail: string;
}

const KMH = 3.6;

/** Speed after `seconds` of full throttle from a standstill (the exponential approach in Car.step). */
export function speedAfter(t: Pick<CarTuning, 'maxSpeed' | 'accelTau'>, seconds: number): number {
  return t.maxSpeed * (1 - Math.exp(-seconds / t.accelTau));
}

const openGround: CollisionWorld = {
  resolveCircle(_x, _z, _r, _layer, out: CircleHit): CircleHit {
    return Object.assign(out, makeCircleHit());
  },
};
const cornerInput = { dirX: 1, dirZ: 0, magnitude: 1, brake: false, exit: false };

/**
 * Road a full-stick 90° corner needs at speed `v`: metres travelled straight on before the cab faces
 * 81° off its start heading. Simulated with the real controller (steering limits, auto drift and speed
 * bleed all shape it), so the shop's "% tighter" is what the driver gets. ~30 steps; panel refresh only.
 */
export function cornerRoom(t: CarTuning, v: number): number {
  const c = new Car(t);
  c.teleport(0, 0, 0);
  c.vz = v;
  for (let i = 0; i < 120; i++) {
    c.step(cornerInput, 1 / 60, openGround);
    if (Math.abs(c.yaw) >= Math.PI * 0.45) return c.z;
  }
  return c.z;
}

/** Drift boost from a long handbrake drift (the most a skilled driver gets), m/s. */
export function maxDriftBoost(t: Pick<CarTuning, 'boostMaxFrac' | 'handbrakeBoostMul' | 'maxSpeed'>): number {
  return t.boostMaxFrac * t.maxSpeed * t.handbrakeBoostMul;
}

/** Seconds from a standstill to 90% of top speed (the exponential approach: tau · ln 10). */
export function timeToTopSpeed(t: Pick<CarTuning, 'accelTau'>): number {
  return t.accelTau * Math.LN10;
}

function kmh(v: number): number {
  return Math.round(v * KMH);
}

function secs(s: number): string {
  return s.toFixed(1);
}

/**
 * Describes going from the current levels to the next level of `id` (or the current state when maxed).
 * Called when the panel refreshes, never per frame.
 */
export function describeUpgrade(
  id: UpgradeId,
  base: CarTuning,
  levels: Record<UpgradeId, number>,
  scratchA: CarTuning,
  scratchB: CarTuning,
): EffectText {
  const now = applyUpgrades(base, levels, scratchA);
  const maxed = levels[id] >= maxLevel(id);
  const next = applyUpgrades(base, { ...levels, [id]: Math.min(levels[id] + 1, maxLevel(id)) }, scratchB);
  if (id === 'engine') {
    if (maxed) return { headline: 'Engine maxed', detail: `top speed ${kmh(now.maxSpeed)} km/h` };
    return { headline: 'Higher top speed', detail: `top ${kmh(now.maxSpeed)} → ${kmh(next.maxSpeed)} km/h · better brakes` };
  }
  if (id === 'turbo') {
    if (maxed) return { headline: 'Turbo maxed', detail: `full speed in ${secs(timeToTopSpeed(now))} s` };
    return { headline: 'Quicker off the line', detail: `full speed in ${secs(timeToTopSpeed(now))} → ${secs(timeToTopSpeed(next))} s` };
  }
  // Tires: compare at the cab's current top speed, the speed this driver actually corners at.
  const v = now.maxSpeed;
  if (maxed) return { headline: 'Tires maxed', detail: `drift boost up to +${kmh(maxDriftBoost(now))} km/h` };
  const tighter = Math.round((1 - cornerRoom(next, v) / cornerRoom(now, v)) * 100);
  return {
    headline: 'Sharper turns, bigger boost',
    detail: `turns ${tighter}% tighter · boost +${kmh(maxDriftBoost(now))} → +${kmh(maxDriftBoost(next))} km/h`,
  };
}

/** Short level label, e.g. "Engine Lv1". */
export function levelLabel(id: UpgradeId, level: number): string {
  return `${UPGRADES[id].name} Lv${level}`;
}
