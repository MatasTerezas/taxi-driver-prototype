import { describe, expect, it } from 'vitest';
import { OBJECTIVES } from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { shopTuning } from '../config/shop';
import { upgradePrice } from './garage';
import { assignProgress, clearProgress, loadProgress, newProgress, parseSave, SAVE_KEY, saveProgress, serialize, oldRefund, type StorageLike } from './save';

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('save / load (localStorage)', () => {
  it('round-trips money, rides, levels, paint, owned colours and coupons', () => {
    const s = memory();
    const p = newProgress();
    p.wallet.money = 137;
    p.wallet.ridesDone = 9;
    p.garage.levels.engine = 5;
    p.garage.levels.turbo = 3;
    p.garage.levels.tires = 1;
    p.garage.paintsOwned.push('mint');
    p.garage.paint = 'mint';
    p.garage.coupons = 1;
    p.garage.freePaints = 1;
    // Past the last objective (free roam), so no tier cap applies.
    p.objective = OBJECTIVES.length;
    expect(saveProgress(s, p)).toBe(true);
    expect(loadProgress(s)).toEqual(p);
  });

  it('starts fresh with nothing saved, corrupt JSON, a wrong version or no storage', () => {
    const s = memory();
    expect(loadProgress(s)).toEqual(newProgress());
    s.data.set(SAVE_KEY, '{nope');
    expect(loadProgress(s)).toEqual(newProgress());
    s.data.set(SAVE_KEY, JSON.stringify({ v: 99, money: 5 }));
    expect(loadProgress(s)).toEqual(newProgress());
    expect(loadProgress(null)).toEqual(newProgress());
  });

  it('survives storage that throws (private mode, quota)', () => {
    expect(loadProgress(throwing)).toEqual(newProgress());
    expect(saveProgress(throwing, newProgress())).toBe(false);
    expect(() => clearProgress(throwing)).not.toThrow();
  });

  it('clamps tampered values and drops unknown colours', () => {
    const p = parseSave({
      v: 3,
      money: -50,
      ridesDone: 'x',
      levels: { engine: 99, turbo: 2.7, tires: -1, wings: 3 },
      paint: 'gold',
      paintsOwned: ['gold', 'sky', 7],
      coupons: 1e9,
      objective: OBJECTIVES.length,
    });
    expect(p.wallet.money).toBe(0);
    expect(p.wallet.ridesDone).toBe(0);
    expect(p.garage.levels).toEqual({ engine: 5, turbo: 2, tires: 0 });
    expect(p.garage.paintsOwned).toEqual(['classic', 'sky']);
    expect(p.garage.paint).toBe('classic');
    expect(p.garage.coupons).toBeLessThanOrEqual(9);
  });

  it('reset clears the save; assignProgress keeps live references', () => {
    const s = memory();
    const live = newProgress();
    live.wallet.money = 500;
    live.garage.levels.engine = 1;
    saveProgress(s, live);
    clearProgress(s);
    expect(s.data.has(SAVE_KEY)).toBe(false);
    const wallet = live.wallet;
    assignProgress(live, newProgress());
    expect(wallet.money).toBe(0);
    expect(live.garage.levels.engine).toBe(0);
    expect(JSON.parse(serialize(live))).toMatchObject({ v: 4, money: 0 });
  });

  it('migrates a phase-3 (v1) save: keeps money, rides, paints and coupons, refunds old upgrades, levels at 0', () => {
    const s = memory();
    s.data.set(
      SAVE_KEY,
      JSON.stringify({ v: 1, money: 35, ridesDone: 12, levels: { engine: 2, tires: 1 }, paint: 'mint', paintsOwned: ['classic', 'mint'], coupons: 1 }),
    );
    const p = loadProgress(s);
    // Engine Lv1 + Lv2 ($60 + $120) + Tires Lv1 ($60) come back as money.
    expect(p.wallet.money).toBe(35 + 240);
    expect(p.wallet.ridesDone).toBe(12);
    expect(p.garage.levels).toEqual({ engine: 0, turbo: 0, tires: 0 });
    expect(p.garage.paint).toBe('mint');
    expect(p.garage.paintsOwned).toEqual(['classic', 'mint']);
    expect(p.garage.coupons).toBe(1);
    // Saving writes v4, and loading that is stable (no second refund).
    saveProgress(s, p);
    expect(loadProgress(s)).toEqual(p);
  });

  it('migrates a phase-4 (v2) save: refunds every level at the v2 prices, levels at 0', () => {
    const s = memory();
    s.data.set(
      SAVE_KEY,
      JSON.stringify({ v: 2, money: 10, ridesDone: 30, levels: { engine: 5, turbo: 2, tires: 1 }, paint: 'sky', paintsOwned: ['sky'], coupons: 0 }),
    );
    const p = loadProgress(s);
    // Engine Lv1–5 ($525) + Turbo Lv1–2 ($100) + Tires Lv1 ($40).
    expect(p.wallet.money).toBe(10 + 525 + 100 + 40);
    expect(p.garage.levels).toEqual({ engine: 0, turbo: 0, tires: 0 });
    expect(p.garage.paint).toBe('sky');
    saveProgress(s, p);
    expect(JSON.parse(s.data.get(SAVE_KEY) ?? '{}')).toMatchObject({ v: 4 });
    expect(loadProgress(s)).toEqual(p);
  });

  it('migrates a v3 save to the level tiers (phase 7): levels above the saved objective’s cap are refunded at today’s prices', () => {
    const o5 = OBJECTIVES.findIndex((o) => o.id === 'O5');
    const cap = OBJECTIVES[o5]?.maxLevels.engine ?? 0;
    const p = parseSave({ v: 3, money: 7, levels: { engine: 5, turbo: cap, tires: 0 }, objective: o5, paint: 'classic', paintsOwned: ['classic'] });
    let refund = 0;
    for (let l = cap + 1; l <= 5; l++) refund += upgradePrice('engine', l, ridesTuning, shopTuning);
    expect(p.garage.levels).toEqual({ engine: cap, turbo: cap, tires: 0 });
    expect(p.wallet.money).toBe(7 + refund);
    // Before O3 the garage is closed: nothing may stay bought.
    const early = parseSave({ v: 3, money: 0, levels: { engine: 1, turbo: 0, tires: 2 }, objective: 1 });
    expect(early.garage.levels).toEqual({ engine: 0, turbo: 0, tires: 0 });
    expect(early.wallet.money).toBe(upgradePrice('engine', 1, ridesTuning, shopTuning) + upgradePrice('tires', 1, ridesTuning, shopTuning) + upgradePrice('tires', 2, ridesTuning, shopTuning));
    // Free roam keeps everything; the migrated save is stable on the next load.
    expect(parseSave({ v: 3, levels: { engine: 5, turbo: 5, tires: 5 }, objective: OBJECTIVES.length }).garage.levels).toEqual({ engine: 5, turbo: 5, tires: 5 });
    expect(parseSave(JSON.parse(serialize(p)))).toEqual(p);
  });

  it('clamps a tampered old refund to that version’s max level', () => {
    expect(oldRefund(1, { engine: 99, tires: 99 })).toBe(360);
    expect(oldRefund(2, { engine: 99 })).toBe(525);
    expect(oldRefund(1, null)).toBe(0);
    expect(oldRefund(2, { engine: 'x' })).toBe(0);
  });

  it('keeps the objective position (R4); saves from before it start at the intro', () => {
    const p = newProgress();
    p.objective = 3;
    expect(parseSave(JSON.parse(serialize(p))).objective).toBe(3);
    expect(parseSave({ v: 3, money: 5, levels: {} }).objective).toBe(0);
    expect(parseSave({ v: 3, objective: -4 }).objective).toBe(0);
    expect(parseSave({ v: 3, objective: 1e9 }).objective).toBe(99);
  });
});
