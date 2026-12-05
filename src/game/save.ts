import { DEFAULT_PAINT, PAINTS, UPGRADE_IDS } from '../config/shop';
import { maxLevel, newGarageState, type GarageState } from './garage';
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
}

interface SaveData {
  v: 2;
  money: number;
  ridesDone: number;
  levels: Record<string, number>;
  paint: string;
  paintsOwned: string[];
  coupons: number;
}

export function newProgress(): Progress {
  return { wallet: { money: 0, ridesDone: 0 }, garage: newGarageState() };
}

/**
 * v1 (phase 3) had Engine/Tires Lv1–2 with a different meaning. Those levels can't map onto the new
 * Lv0–5 curves, so a v1 save keeps money, rides and paints and gets back what its upgrades cost
 * (the v1 prices, $60 and $120 per upgrade); levels restart at 0 (DESIGN §7 save).
 */
const V1_LEVEL_PRICES = [60, 120];

export function v1Refund(levels: unknown): number {
  if (!levels || typeof levels !== 'object') return 0;
  let refund = 0;
  for (const id of ['engine', 'tires']) {
    const lv = count((levels as Record<string, unknown>)[id], V1_LEVEL_PRICES.length);
    for (let i = 0; i < lv; i++) refund += V1_LEVEL_PRICES[i] ?? 0;
  }
  return refund;
}

function count(v: unknown, max = Number.MAX_SAFE_INTEGER): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0;
}

/**
 * Reads a save defensively: unknown fields are ignored, numbers are clamped, unknown colours dropped.
 * Anything unusable falls back to a fresh start, never a crash (DESIGN §10).
 */
export function parseSave(raw: unknown): Progress {
  const p = newProgress();
  if (!raw || typeof raw !== 'object') return p;
  const d = raw as Partial<Omit<SaveData, 'v'>> & { v?: unknown };
  if (d.v !== 1 && d.v !== 2) return p;
  p.wallet.money = count(d.money);
  p.wallet.ridesDone = count(d.ridesDone);
  if (d.v === 1) {
    p.wallet.money += v1Refund(d.levels);
  } else {
    const levels = d.levels && typeof d.levels === 'object' ? d.levels : {};
    for (const id of UPGRADE_IDS) p.garage.levels[id] = count(levels[id], maxLevel(id));
  }
  const known = new Set(PAINTS.map((x) => x.id));
  const owned = Array.isArray(d.paintsOwned) ? d.paintsOwned.filter((x): x is string => typeof x === 'string' && known.has(x)) : [];
  p.garage.paintsOwned = [...new Set([DEFAULT_PAINT, ...owned])];
  p.garage.paint = typeof d.paint === 'string' && p.garage.paintsOwned.includes(d.paint) ? d.paint : DEFAULT_PAINT;
  p.garage.coupons = count(d.coupons, 9);
  return p;
}

export function serialize(p: Progress): string {
  const data: SaveData = {
    v: 2,
    money: p.wallet.money,
    ridesDone: p.wallet.ridesDone,
    levels: { ...p.garage.levels },
    paint: p.garage.paint,
    paintsOwned: [...p.garage.paintsOwned],
    coupons: p.garage.coupons,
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
  Object.assign(target.garage.levels, from.garage.levels);
  target.garage.paint = from.garage.paint;
  target.garage.paintsOwned.length = 0;
  target.garage.paintsOwned.push(...from.garage.paintsOwned);
  target.garage.coupons = from.garage.coupons;
}
