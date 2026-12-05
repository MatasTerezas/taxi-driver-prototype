import type { CarTuning } from './car';
import { palette } from './render';

/**
 * Garage shop and upgrades (DESIGN §4 Shop, §7). All data: prices, effects, colours.
 * The user's tuned car (src/config/car.ts) is Lv0; every level multiplies those base values.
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

/** Multipliers on base car tuning keys; a key not listed stays at 1. */
export type CarMultipliers = Partial<Record<keyof CarTuning, number>>;

export interface UpgradeLevelData {
  /** Price in typical rides (fare + regular tip); converted to dollars by `upgradePrice`. */
  priceInRides: number;
  /** Absolute multipliers for this level (not stacked on the previous level). */
  mul: CarMultipliers;
}

export interface UpgradeData {
  name: string;
  icon: string;
  /** Lv1, Lv2, ... Lv0 is the base tuning. */
  levels: readonly UpgradeLevelData[];
}

/**
 * Picked so Lv1 is felt in the first second of driving, not only in a stat:
 * - Engine Lv1: 1 s from a standstill reaches ~62 km/h instead of ~44 (+40%). Brakes scale with top
 *   speed, so stopping time stays ~0.85 s and pickups stay as easy as at Lv0.
 * - Tires Lv1: a full-speed 90° corner needs ~13% less road (11.2 → 9.7 m: it now fits a 10 m street),
 *   less understeer slide, a ~40% bigger drift boost. Lv2: ~21% (8.8 m), +80% boost.
 */
export const UPGRADES = {
  engine: {
    name: 'Engine',
    icon: '\u{1F525}',
    levels: [
      { priceInRides: 2.75, mul: { maxSpeed: 1.12, accelTau: 0.7, brakeDecel: 1.12 } },
      { priceInRides: 5.5, mul: { maxSpeed: 1.24, accelTau: 0.55, brakeDecel: 1.24 } },
    ],
  },
  tires: {
    name: 'Tires',
    icon: '\u{1F6DE}',
    levels: [
      {
        priceInRides: 2.75,
        mul: { grip: 1.3, yawRateTopSpeed: 1.25, yawRateLowSpeed: 1.1, boostPerDriftSecond: 1.4, boostMax: 1.4 },
      },
      {
        priceInRides: 5.5,
        mul: { grip: 1.6, yawRateTopSpeed: 1.45, yawRateLowSpeed: 1.2, boostPerDriftSecond: 1.8, boostMax: 1.8 },
      },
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
