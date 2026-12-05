import type { CarTuning } from '../config/car';
import { DEFAULT_TIP_RULE, TIP_RULES, type RidesTuning } from '../config/rides';
import {
  DEFAULT_PAINT,
  PAINTS,
  UPGRADE_IDS,
  UPGRADE_MAX_LEVEL,
  UPGRADES,
  upgradeTuning,
  type PaintData,
  type ShopTuning,
  type UpgradeId,
  type UpgradeTuning,
} from '../config/shop';
import { computeFare } from './tips';
import type { Wallet } from './rides';

/** What the player owns (DESIGN §7). Saved by src/game/save.ts. */
export interface GarageState {
  levels: Record<UpgradeId, number>;
  /** Equipped paint id. */
  paint: string;
  paintsOwned: string[];
  /** Free upgrade coupons (O3 "grand opening" grants one; DESIGN §7 safety net). */
  coupons: number;
}

export function newGarageState(): GarageState {
  return { levels: { engine: 0, turbo: 0, tires: 0 }, paint: DEFAULT_PAINT, paintsOwned: [DEFAULT_PAINT], coupons: 0 };
}

export function maxLevel(_id: UpgradeId): number {
  return UPGRADE_MAX_LEVEL;
}

/** What one typical free-roam ride pays: the fare at mid ride length plus the default tip's start. */
export function ridePayEstimate(r: RidesTuning): number {
  const fare = computeFare((r.rideMinDistance + r.rideMaxDistance) / 2, r);
  return fare * (1 + TIP_RULES[DEFAULT_TIP_RULE].startPct);
}

/** Prices follow fares (DESIGN §7): "N rides" in dollars, rounded; never free unless N is 0. */
export function priceFromRides(rides: number, r: RidesTuning, s: Pick<ShopTuning, 'priceRounding'>): number {
  if (rides <= 0) return 0;
  const step = s.priceRounding;
  return Math.max(step, Math.round((rides * ridePayEstimate(r)) / step) * step);
}

/** Escalating price in typical rides for `level` (1-based): Lv1 × growth^(level − 1). */
export function priceInRides(level: number, u: Pick<UpgradeTuning, 'priceLv1Rides' | 'priceGrowth'> = upgradeTuning): number {
  return u.priceLv1Rides * u.priceGrowth ** (level - 1);
}

/** Price of `level` (1-based) of an upgrade, or -1 if there is no such level. Same curve for every upgrade. */
export function upgradePrice(
  id: UpgradeId,
  level: number,
  r: RidesTuning,
  s: Pick<ShopTuning, 'priceRounding'>,
  u: Pick<UpgradeTuning, 'priceLv1Rides' | 'priceGrowth'> = upgradeTuning,
): number {
  if (level < 1 || level > maxLevel(id)) return -1;
  return priceFromRides(priceInRides(level, u), r, s);
}

/** How far `level` is along the Lv0 → Lv5 path, 0–1. */
export function levelProgress(level: number, curve: number): number {
  const k = Math.min(1, Math.max(0, level / UPGRADE_MAX_LEVEL));
  return k === 0 ? 0 : k ** curve;
}

const CAR_KEYS: (keyof CarTuning)[] = [];

/**
 * Effective handling = base tuning moved toward each upgrade's Lv5 values by its level (DESIGN §7).
 * Writes into `out` (no allocation); at all-Lv0 `out` equals `base` exactly. Runs every step, so
 * ?debug sliders on the base and on `upgradeTuning` act live.
 */
export function applyUpgrades(
  base: CarTuning,
  levels: Record<UpgradeId, number>,
  out: CarTuning,
  u: UpgradeTuning = upgradeTuning,
): CarTuning {
  if (CAR_KEYS.length === 0) CAR_KEYS.push(...(Object.keys(base) as (keyof CarTuning)[]));
  for (let i = 0; i < CAR_KEYS.length; i++) {
    const k = CAR_KEYS[i] as keyof CarTuning;
    out[k] = base[k];
  }
  for (let i = 0; i < UPGRADE_IDS.length; i++) {
    const id = UPGRADE_IDS[i] as UpgradeId;
    const data = UPGRADES[id];
    const f = levelProgress(levels[id], u[data.curve]);
    if (f === 0) continue;
    for (let j = 0; j < data.stats.length; j++) {
      const st = data.stats[j];
      if (!st) continue;
      const b = base[st.car];
      const target = u[st.lv5];
      out[st.car] = st.mode === 'abs' ? b + (target - b) * f : b * (1 + (target - 1) * f);
    }
  }
  return out;
}

export type OfferState = 'buy' | 'free' | 'poor' | 'max' | 'owned' | 'equipped';
export type BuyResult = 'bought' | 'equipped' | 'already' | 'max' | 'poor' | 'unknown';

/** Next affordable-goal summary for the HUD hint and the garage marker. Reused, never allocated per frame. */
export interface UpgradeGoal {
  id: UpgradeId | null;
  /** The level it would buy (1-based). */
  level: number;
  price: number;
  affordable: boolean;
}

/**
 * Purchase rules (DESIGN §7). Spending goes through the shared ride wallet. Pure: no DOM, no storage.
 */
export class Garage {
  constructor(
    readonly state: GarageState,
    private readonly rides: RidesTuning,
    private readonly shop: ShopTuning,
  ) {}

  level(id: UpgradeId): number {
    return this.state.levels[id];
  }

  /** Price of the next level, 0 with a coupon, -1 when maxed. */
  nextPrice(id: UpgradeId): number {
    const next = this.level(id) + 1;
    if (next > maxLevel(id)) return -1;
    return this.state.coupons > 0 ? 0 : upgradePrice(id, next, this.rides, this.shop);
  }

  /** Full price of the next level, ignoring coupons (for "FREE, was $60"); -1 when maxed. */
  listPrice(id: UpgradeId): number {
    const next = this.level(id) + 1;
    return next > maxLevel(id) ? -1 : upgradePrice(id, next, this.rides, this.shop);
  }

  upgradeOffer(id: UpgradeId, money: number): OfferState {
    const price = this.nextPrice(id);
    if (price < 0) return 'max';
    if (price === 0) return 'free';
    return money >= price ? 'buy' : 'poor';
  }

  paintPrice(p: PaintData): number {
    return priceFromRides(p.priceInRides, this.rides, this.shop);
  }

  paintOffer(id: string, money: number): OfferState {
    const p = PAINTS.find((x) => x.id === id);
    if (!p) return 'poor';
    if (this.state.paint === id) return 'equipped';
    if (this.state.paintsOwned.includes(id)) return 'owned';
    return money >= this.paintPrice(p) ? 'buy' : 'poor';
  }

  buyUpgrade(id: UpgradeId, wallet: Wallet): BuyResult {
    if (!(id in UPGRADES)) return 'unknown';
    const price = this.nextPrice(id);
    if (price < 0) return 'max';
    if (wallet.money < price) return 'poor';
    if (price === 0) this.state.coupons--;
    wallet.money -= price;
    this.state.levels[id]++;
    return 'bought';
  }

  /** Buys a colour if needed, then puts it on. Owned colours switch for free. */
  choosePaint(id: string, wallet: Wallet): BuyResult {
    const p = PAINTS.find((x) => x.id === id);
    if (!p) return 'unknown';
    if (this.state.paint === id) return 'already';
    if (!this.state.paintsOwned.includes(id)) {
      const price = this.paintPrice(p);
      if (wallet.money < price) return 'poor';
      wallet.money -= price;
      this.state.paintsOwned.push(id);
      this.state.paint = id;
      return 'bought';
    }
    this.state.paint = id;
    return 'equipped';
  }

  /** Hook for O3's "grand opening" coupon (DESIGN §7): the next Engine/Tires level is free. */
  grantCoupon(count = 1): void {
    this.state.coupons += count;
  }

  paintColor(): number {
    return (PAINTS.find((p) => p.id === this.state.paint) ?? PAINTS[0])?.color ?? 0xffffff;
  }

  /** The cheapest next Engine/Tires level (Engine first on a tie). Paint is cosmetic and not a goal. */
  nextGoal(money: number, out: UpgradeGoal): UpgradeGoal {
    out.id = null;
    out.level = 0;
    out.price = -1;
    out.affordable = false;
    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const id = UPGRADE_IDS[i] as UpgradeId;
      const price = this.nextPrice(id);
      if (price < 0) continue;
      if (out.id === null || price < out.price) {
        out.id = id;
        out.level = this.level(id) + 1;
        out.price = price;
      }
    }
    out.affordable = out.id !== null && money >= out.price;
    return out;
  }
}
