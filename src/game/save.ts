import { OBJECTIVES } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { DEFAULT_PAINT, PAINTS, shopTuning, UPGRADE_IDS } from '../config/shop';
import { maxLevel, newGarageState, upgradePrice, type GarageState } from './garage';
import type { Wallet } from './rides';

/** Minimal storage interface, so tests can pass a fake and the game survives a blocked localStorage. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_KEY = 'taxi-save-v1';

export interface Progress {
  wallet: Wallet;
  garage: GarageState;
  /**
   * Objective sequence position (R4): 0 = intro. A reload resumes the start of this objective, so a
   * reload mid-intro restarts the intro. Saves without it (before phase 5) start at the intro.
   */
  objective: number;
}

interface SaveData {
  v: 4;
  money: number;
  ridesDone: number;
  levels: Record<string, number>;
  paint: string;
  paintsOwned: string[];
  coupons: number;
  objective: number;
  /** Lifetime totals for the end-of-shift summary (phase 6; older saves read as 0). */
  earned?: number;
  tips?: number;
  /** O7's free colour (phase 7; older saves read as 0). */
  freePaints?: number;
}

/** Highest objective index a save may hold (all built objectives done). */
export const MAX_OBJECTIVE = 99;

export function newProgress(): Progress {
  return { wallet: { money: 0, ridesDone: 0, earned: 0, tips: 0 }, garage: newGarageState(), objective: 0 };
}

/**
 * Older saves hold levels that meant different handling, so they can't map onto today's curves. They keep
 * money, rides and paints and get back what their upgrades cost at the prices of their time; levels
 * restart at 0 (DESIGN §7 save).
 *  - v1 (phase 3): Engine/Tires Lv1–2 at $60 / $120.
 *  - v2 (phase 4): Engine/Turbo/Tires Lv1–5 at $40 / 60 / 90 / 135 / 200; phase 5 rebased Lv0 to the old Lv1.
 */
const OLD_UPGRADES: Record<1 | 2, { ids: string[]; prices: number[] }> = {
  1: { ids: ['engine', 'tires'], prices: [60, 120] },
  2: { ids: ['engine', 'turbo', 'tires'], prices: [40, 60, 90, 135, 200] },
};

export function oldRefund(version: 1 | 2, levels: unknown): number {
  if (!levels || typeof levels !== 'object') return 0;
  const { ids, prices } = OLD_UPGRADES[version];
  let refund = 0;
  for (const id of ids) {
    const lv = count((levels as Record<string, unknown>)[id], prices.length);
    for (let i = 0; i < lv; i++) refund += prices[i] ?? 0;
  }
  return refund;
}

function count(v: unknown, max = Number.MAX_SAFE_INTEGER): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;
}

/**
 * Level tiers (DESIGN §7, phase 7): a save from before them (v3) may hold levels above the cap of the
 * objective it resumes at. Those levels are refunded at today's prices and removed, so the objective plays
 * with the cab its routes are sized for. Also applied to v4 saves (tampered or hand-edited).
 */
function clampToTier(p: Progress): void {
  const o = OBJECTIVES[p.objective];
  if (!o) return;
  for (const id of UPGRADE_IDS) {
    const cap = o.garage === 'closed' ? 0 : o.maxLevels[id];
    while (p.garage.levels[id] > cap) {
      p.wallet.money += Math.max(0, upgradePrice(id, p.garage.levels[id], ridesTuning, shopTuning));
      p.garage.levels[id]--;
    }
  }
}

/**
 * Reads a save defensively: unknown fields are ignored, numbers are clamped, unknown colours dropped.
 * Anything unusable falls back to a fresh start, never a crash (DESIGN §10).
 */
export function parseSave(raw: unknown): Progress {
  const p = newProgress();
  if (!raw || typeof raw !== 'object') return p;
  const d = raw as Partial<Omit<SaveData, 'v'>> & { v?: unknown };
  if (d.v !== 1 && d.v !== 2 && d.v !== 3 && d.v !== 4) return p;
  p.wallet.money = count(d.money);
  p.wallet.ridesDone = count(d.ridesDone);
  p.wallet.earned = count(d.earned);
  p.wallet.tips = count(d.tips);
  if (d.v === 1 || d.v === 2) {
    p.wallet.money += oldRefund(d.v, d.levels);
  } else {
    const levels = d.levels && typeof d.levels === 'object' ? d.levels : {};
    for (const id of UPGRADE_IDS) p.garage.levels[id] = count(levels[id], maxLevel(id));
  }
  const known = new Set(PAINTS.map((x) => x.id));
  const owned = Array.isArray(d.paintsOwned) ? d.paintsOwned.filter((x): x is string => typeof x === 'string' && known.has(x)) : [];
  p.garage.paintsOwned = [...new Set([DEFAULT_PAINT, ...owned])];
  p.garage.paint = typeof d.paint === 'string' && p.garage.paintsOwned.includes(d.paint) ? d.paint : DEFAULT_PAINT;
  p.garage.coupons = count(d.coupons, 9);
  p.garage.freePaints = count(d.freePaints, 9);
  p.objective = count(d.objective, MAX_OBJECTIVE);
  clampToTier(p);
  return p;
}

export function serialize(p: Progress): string {
  const data: SaveData = {
    v: 4,
    money: p.wallet.money,
    ridesDone: p.wallet.ridesDone,
    levels: { ...p.garage.levels },
    paint: p.garage.paint,
    paintsOwned: [...p.garage.paintsOwned],
    coupons: p.garage.coupons,
    objective: p.objective,
    earned: p.wallet.earned,
    tips: p.wallet.tips,
    freePaints: p.garage.freePaints,
  };
  return JSON.stringify(data);
}

export function loadProgress(storage: StorageLike | null): Progress {
  if (!storage) return newProgress();
  try {
    const raw = storage.getItem(SAVE_KEY);
    return parseSave(raw ? (JSON.parse(raw) as unknown) : null);
  } catch {
    // Corrupt JSON or blocked storage: start fresh.
    return newProgress();
  }
}

/** Returns false if the write failed (private mode, quota); the game carries on unsaved. */
export function saveProgress(storage: StorageLike | null, p: Progress): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SAVE_KEY, serialize(p));
    return true;
  } catch {
    return false;
  }
}

export function clearProgress(storage: StorageLike | null): void {
  try {
    storage?.removeItem(SAVE_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** localStorage, or null where it is missing or access throws (some privacy modes). */
export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Copies progress into live objects in place (debug "Reset progress"), so references stay valid. */
export function assignProgress(target: Progress, from: Progress): void {
  target.wallet.money = from.wallet.money;
  target.wallet.ridesDone = from.wallet.ridesDone;
  target.wallet.earned = from.wallet.earned;
  target.wallet.tips = from.wallet.tips;
  Object.assign(target.garage.levels, from.garage.levels);
  target.garage.paint = from.garage.paint;
  target.garage.paintsOwned.length = 0;
  target.garage.paintsOwned.push(...from.garage.paintsOwned);
  target.garage.coupons = from.garage.coupons;
  target.garage.freePaints = from.garage.freePaints;
  target.objective = from.objective;
}
