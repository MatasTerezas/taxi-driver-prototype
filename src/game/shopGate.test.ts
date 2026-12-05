import { describe, expect, it } from 'vitest';
import { shopTuning } from '../config/shop';
import { ShopGate } from './shopGate';

describe('shop gate (DESIGN §4 Shop, §10 no stuck states)', () => {
  it('opens only after stopping on the pad while driving', () => {
    const g = new ShopGate(shopTuning);
    g.update(true, true, 5, 0);
    expect(g.open).toBe(false);
    g.update(true, true, 0, shopTuning.openDelay / 2);
    expect(g.open).toBe(false);
    expect(g.update(true, true, 0, shopTuning.openDelay)).toBe(true);
    expect(g.open).toBe(true);
    g.update(false, true, 0, 5);
    expect(g.open).toBe(false);
    g.update(true, false, 0, 5);
    expect(g.open).toBe(false);
  });

  it('closes when driving off, getting out or leaving the pad', () => {
    for (const [onPad, driving, speed] of [
      [true, true, shopTuning.closeSpeed + 0.1],
      [true, false, 0],
      [false, true, 0],
    ] as const) {
      const g = new ShopGate(shopTuning);
      g.update(true, true, 0, 1);
      expect(g.update(onPad, driving, speed, 0)).toBe(true);
      expect(g.open).toBe(false);
    }
  });

  it('a small creep (bump) does not close it', () => {
    const g = new ShopGate(shopTuning);
    g.update(true, true, 0, 1);
    g.update(true, true, shopTuning.closeSpeed * 0.5, 0);
    expect(g.open).toBe(true);
  });

  it('stays shut after a manual close until the cab moves, then can reopen', () => {
    const g = new ShopGate(shopTuning);
    g.update(true, true, 0, 1);
    g.dismiss();
    g.update(true, true, 0, 5);
    expect(g.open).toBe(false);
    g.update(true, true, shopTuning.closeSpeed + 1, 0);
    g.update(true, true, 0, 1);
    expect(g.open).toBe(true);
  });
});
