import type { CarTuning } from './car';
import { palette } from './render';

/**
 * Garage shop and upgrades (DESIGN §4 Shop, §7). All data: prices, effects, colours.
 * The base car (src/config/car.ts) is Lv0; `upgradeTuning` says where each stat is at Lv5.
 */
export const shopTuning = {
  /** The shop opens after the cab has stood on the garage pad this long, s. */
  openDelay: 0.25,
  /** Rolling faster than this closes it ("driving off"), m/s. A bump's creep doesn't. */
  closeSpeed: 1.5,
  /** Prices are in "rides" (see `ridePayEstimate`), rounded to this many dollars. */
  priceRounding: 5,
  /** How long the "NEW!" tag stays on a changed stat in the panel, s. */
  newTagTime: 6,
  /** The cab's purchase pulse: peak extra scale and duration, s. */
  pulseScale: 0.18,
  pulseTime: 0.55,
  /**
   * While the shop is open the camera looks this far north of the cab, m, so the cab shows below the
   * panel (~75% down the screen at the 20 m driving width) and the paint and pulse are seen.
   */
  cameraShift: 12,
  /**
   * The share of the fare a typical ride keeps as a tip, for the price unit (`ridePayEstimate`). Fixed here
   * so retuning a tip rule doesn't silently move every price.
   */
  typicalTipPct: 0.3,
};

export type ShopTuning = typeof shopTuning;

/** Levels per upgrade; Lv0 is the base tuning (src/config/car.ts). */
export const UPGRADE_MAX_LEVEL = 5;

/**
 * Upgrade levels and prices (DESIGN §7), flat so ?debug can retune them live. Every stat is an absolute
 * Lv5 target; each level moves it from its Lv0 value (src/config/car.ts) toward the target along
 * `(level / 5) ^ curve`: 1 = equal steps, below 1 = bigger early steps.
 * Phase 5 rebase: Lv0 = the old Lv1, Lv5 unchanged, equal steps in between (all curves 1).
 */
export const upgradeTuning = {
  /** Engine: top speed at Lv5, m/s (Lv0 14.9). Equal steps of 2.32 m/s (~8.4 km/h). */
  engineMaxSpeedLv5: 26.5,
  /** Engine also strengthens the brakes (user decision 2026-12-05): release brake at Lv5, m/s² (Lv0 28.9). */
  engineBrakeDecelLv5: 36.45,
  engineCurve: 1,
  /** Turbo: acceleration time constant at Lv5, s (Lv0 1.7). Steps of 0.14 s = 0.32 s sooner to full speed. */
  turboAccelTauLv5: 1,
  turboCurve: 1,
  /** Tires at Lv5: grip, yaw-rate limits and drift boost (Lv0 13.1, 2.85, 3.63, 0.138, 0.317). */
  tiresGripLv5: 18.7,
  tiresYawTopLv5: 3.75,
  tiresYawLowLv5: 4.25,
  tiresBoostPerDriftSecondFracLv5: 0.2034,
  tiresBoostMaxFracLv5: 0.468,
  tiresCurve: 1,
  /**
   * Price of Lv1 in typical rides (~$22 each); each next level costs `priceGrowth` times more.
   * Phase 7 (level tiers): 1 ride × 1.3 → $20 / 30 / 35 / 50 / 65 per upgrade. Levels unlock in tiers as
   * the objectives go on (`garage` + `maxLevels` in src/config/objectives.ts), so the cheap low levels are
   * what the objectives can buy (each tier is bought before the next one opens), and the dearer Lv4–Lv5 are
   * the free-roam goal (several rides after the shift). Locked by the pacing test in garage.test.ts.
   */
  priceLv1Rides: 1,
  priceGrowth: 1.3,
};

export type UpgradeTuning = typeof upgradeTuning;

type NumKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

/** One car stat an upgrade moves, to an absolute Lv5 value. */
export interface UpgradeStat {
  car: NumKey<CarTuning>;
  lv5: NumKey<UpgradeTuning>;
}

export interface UpgradeData {
  name: string;
  icon: string;
  curve: NumKey<UpgradeTuning>;
  stats: readonly UpgradeStat[];
}

/**
 * Three upgrades, Lv0–Lv5 (DESIGN §7). Engine = top speed (+ brakes), Turbo = acceleration (forward and
 * reverse), Tires = grip, steering limits and drift boost. Effects are felt, not just numbers (garage.test.ts).
 */
export const UPGRADES = {
  engine: {
    name: 'Engine',
    icon: '\u{1F525}',
    curve: 'engineCurve',
    stats: [
      { car: 'maxSpeed', lv5: 'engineMaxSpeedLv5' },
      { car: 'brakeDecel', lv5: 'engineBrakeDecelLv5' },
    ],
  },
  turbo: {
    name: 'Turbo',
    icon: '⚡',
    curve: 'turboCurve',
    stats: [{ car: 'accelTau', lv5: 'turboAccelTauLv5' }],
  },
  tires: {
    name: 'Tires',
    // 🏎️ (Unicode 7), not 🛞 (Unicode 14: an empty box on phones from before ~2022).
    icon: '\u{1F3CE}\u{FE0F}',
    curve: 'tiresCurve',
    stats: [
      { car: 'grip', lv5: 'tiresGripLv5' },
      { car: 'yawRateTopSpeed', lv5: 'tiresYawTopLv5' },
      { car: 'yawRateLowSpeed', lv5: 'tiresYawLowLv5' },
      { car: 'boostPerDriftSecondFrac', lv5: 'tiresBoostPerDriftSecondFracLv5' },
      { car: 'boostMaxFrac', lv5: 'tiresBoostMaxFracLv5' },
    ],
  },
} as const satisfies Record<string, UpgradeData>;

export type UpgradeId = keyof typeof UPGRADES;
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

export interface PaintData {
  id: string;
  name: string;
  color: number;
  /** 0 = owned from the start. */
  priceInRides: number;
}

/** Cab colours (DESIGN §7 cosmetics). Applied to the cab's single paint material slot (DESIGN §13). */
export const PAINTS: readonly PaintData[] = [
  { id: 'classic', name: 'Taxi Yellow', color: palette.cabBody, priceInRides: 0 },
  { id: 'cherry', name: 'Cherry', color: 0xec5a64, priceInRides: 0.9 },
  { id: 'mint', name: 'Mint', color: 0x5fd3a8, priceInRides: 0.9 },
  { id: 'sky', name: 'Sky', color: 0x5aa9e6, priceInRides: 0.9 },
  { id: 'grape', name: 'Grape', color: 0xa07ee6, priceInRides: 0.9 },
];

export const DEFAULT_PAINT = 'classic';

/**
 * What the garage sells during an objective (DESIGN §7 tiers, phase 7): `closed` before O3 (no shop, no goal
 * pill, no garage arrow), `upgrades` from O3 (levels up to the objective's `maxLevels`), `all` from O7 (paint
 * too). After the last objective everything is open up to Lv5.
 */
export type GarageAccessLevel = 'closed' | 'upgrades' | 'all';
