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
};

export type ShopTuning = typeof shopTuning;

/** Levels per upgrade; Lv0 is the base tuning (src/config/car.ts). */
export const UPGRADE_MAX_LEVEL = 5;

/**
 * Upgrade levels and prices (DESIGN §7), flat so ?debug can retune them live. Each stat moves from its
 * Lv0 value to its Lv5 value along `(level / 5) ^ curve`: 1 = equal steps, below 1 = bigger early steps.
 */
export const upgradeTuning = {
  /** Engine: top speed at Lv5, m/s (Lv0 = car maxSpeed 12). Equal steps of ~2.9 m/s (~10 km/h). */
  engineMaxSpeedLv5: 26.5,
  /** Engine also strengthens the brakes (user decision 2026-12-05): brake decel ×this at Lv5. */
  engineBrakeMulLv5: 1.35,
  engineCurve: 1,
  /** Turbo: acceleration time constant at Lv5, s (Lv0 = car accelTau 2.0). Front-loaded steps. */
  turboAccelTauLv5: 1,
  turboCurve: 0.75,
  /** Tires at Lv5, as multipliers on Lv0 (old Lv2 was grip ×1.6, yaw ×1.45 / ×1.2, boost ×1.8). */
  tiresGripMulLv5: 1.7,
  tiresYawTopMulLv5: 1.5,
  tiresYawLowMulLv5: 1.25,
  tiresBoostMulLv5: 1.8,
  tiresCurve: 0.8,
  /**
   * Price of Lv1 in typical rides; each next level costs `priceGrowth` times more. 1.8 rides ≈ $40 →
   * $40 / 60 / 90 / 135 / 200: ~20 objective rides buy ~7 levels; maxing all three takes ~70 rides.
   */
  priceLv1Rides: 1.8,
  priceGrowth: 1.5,
};

export type UpgradeTuning = typeof upgradeTuning;

type NumKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

/** One car stat an upgrade moves: to an absolute Lv5 value, or to a Lv5 multiplier of the base. */
export interface UpgradeStat {
  car: NumKey<CarTuning>;
  lv5: NumKey<UpgradeTuning>;
  mode: 'abs' | 'mul';
}

export interface UpgradeData {
  name: string;
  icon: string;
  curve: NumKey<UpgradeTuning>;
  stats: readonly UpgradeStat[];
}

/**
 * Three upgrades, Lv0–Lv5 (DESIGN §7). Engine = top speed (+ brakes), Turbo = acceleration,
 * Tires = grip, steering limits and drift boost. Effects are felt, not just numbers (tests in garage.test.ts).
 */
export const UPGRADES = {
  engine: {
    name: 'Engine',
    icon: '\u{1F525}',
    curve: 'engineCurve',
    stats: [
      { car: 'maxSpeed', lv5: 'engineMaxSpeedLv5', mode: 'abs' },
      { car: 'brakeDecel', lv5: 'engineBrakeMulLv5', mode: 'mul' },
    ],
  },
  turbo: {
    name: 'Turbo',
    icon: '⚡',
    curve: 'turboCurve',
    stats: [{ car: 'accelTau', lv5: 'turboAccelTauLv5', mode: 'abs' }],
  },
  tires: {
    name: 'Tires',
    icon: '\u{1F6DE}',
    curve: 'tiresCurve',
    stats: [
      { car: 'grip', lv5: 'tiresGripMulLv5', mode: 'mul' },
      { car: 'yawRateTopSpeed', lv5: 'tiresYawTopMulLv5', mode: 'mul' },
      { car: 'yawRateLowSpeed', lv5: 'tiresYawLowMulLv5', mode: 'mul' },
      { car: 'boostPerDriftSecondFrac', lv5: 'tiresBoostMulLv5', mode: 'mul' },
      { car: 'boostMaxFrac', lv5: 'tiresBoostMulLv5', mode: 'mul' },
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
  { id: 'cherry', name: 'Cherry', color: 0xec5a64, priceInRides: 1 },
  { id: 'mint', name: 'Mint', color: 0x5fd3a8, priceInRides: 1 },
  { id: 'sky', name: 'Sky', color: 0x5aa9e6, priceInRides: 1 },
  { id: 'grape', name: 'Grape', color: 0xa07ee6, priceInRides: 1 },
];

export const DEFAULT_PAINT = 'classic';
