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
export function maxDriftBoost(t: Pick<CarTuning, 'boostMax' | 'handbrakeBoostMul'>): number {
  return t.boostMax * t.handbrakeBoostMul;
}

function kmh(v: number): number {
  return Math.round(v * KMH);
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
    if (maxed) return { headline: 'Engine maxed', detail: `1 s from a stop: ${kmh(speedAfter(now, 1))} km/h · top ${kmh(now.maxSpeed)} km/h` };
    return {
      headline: 'Quicker off the line, higher top speed',
      detail: `1 s from a stop: ${kmh(speedAfter(now, 1))} → ${kmh(speedAfter(next, 1))} km/h · top ${kmh(now.maxSpeed)} → ${kmh(next.maxSpeed)} km/h`,
    };
  }
  // Tires: compare at the base top speed, the speed a driver knows.
  const v = base.maxSpeed;
  if (maxed) return { headline: 'Tires maxed', detail: `drift boost up to +${kmh(maxDriftBoost(now))} km/h` };
  const tighter = Math.round((1 - cornerRoom(next, v) / cornerRoom(now, v)) * 100);
  return {
    headline: 'Sharper turns, bigger drift boost',
    detail: `turns ${tighter}% tighter at full speed · drift boost +${kmh(maxDriftBoost(now))} → +${kmh(maxDriftBoost(next))} km/h`,
  };
}

/** Short level label, e.g. "Engine Lv1". */
export function levelLabel(id: UpgradeId, level: number): string {
  return `${UPGRADES[id].name} Lv${level}`;
}
