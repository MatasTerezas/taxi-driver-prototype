import { describe, expect, it } from 'vitest';
import { assignProgress, clearProgress, loadProgress, newProgress, parseSave, SAVE_KEY, saveProgress, serialize, type StorageLike } from './save';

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
    p.garage.levels.engine = 2;
    p.garage.levels.tires = 1;
    p.garage.paintsOwned.push('mint');
    p.garage.paint = 'mint';
    p.garage.coupons = 1;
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
      v: 1,
      money: -50,
      ridesDone: 'x',
      levels: { engine: 99, tires: -1, wings: 3 },
      paint: 'gold',
      paintsOwned: ['gold', 'sky', 7],
      coupons: 1e9,
    });
    expect(p.wallet.money).toBe(0);
    expect(p.wallet.ridesDone).toBe(0);
    expect(p.garage.levels).toEqual({ engine: 2, tires: 0 });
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
    expect(JSON.parse(serialize(live))).toMatchObject({ v: 1, money: 0 });
  });
});
