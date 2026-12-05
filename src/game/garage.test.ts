import { describe, expect, it } from 'vitest';
import { carTuning, type CarTuning } from '../config/car';
import { ridesTuning } from '../config/rides';
import { PAINTS, shopTuning, UPGRADE_IDS, UPGRADES } from '../config/shop';
import type { InputState } from '../input/input';
import { makeCircleHit, type CircleHit, type CollisionWorld } from '../world/collision';
import { Car } from './car';
import { applyUpgrades, Garage, newGarageState, priceFromRides, ridePayEstimate, upgradePrice, type UpgradeGoal } from './garage';
import type { Wallet } from './rides';
import { computeFare } from './tips';
import { cornerRoom, describeUpgrade, maxDriftBoost, speedAfter } from './upgradeEffects';

const DT = 1 / 60;
const LV0 = { engine: 0, tires: 0 };
const open: CollisionWorld = {
  resolveCircle(_x, _z, _r, _l, out: CircleHit): CircleHit {
    return Object.assign(out, makeCircleHit());
  },
};

function tuned(levels: { engine: number; tires: number }): CarTuning {
  return applyUpgrades(carTuning, levels, { ...carTuning });
}

function input(dirX: number, dirZ: number, magnitude: number, brake = false): InputState {
  const len = Math.hypot(dirX, dirZ) || 1;
  return { dirX: dirX / len, dirZ: dirZ / len, magnitude, brake, exit: false };
}

/** Full throttle south from a standstill for `seconds`; returns the speed. */
function launch(t: CarTuning, seconds: number): number {
  const c = new Car(t);
  c.teleport(0, 0, 0);
  for (let i = 0; i < Math.round(seconds / DT); i++) c.step(input(0, 1, 1), DT, open);
  return c.speed;
}

function garage(money = 0): { g: Garage; w: Wallet } {
  return { g: new Garage(newGarageState(), ridesTuning, shopTuning), w: { money, ridesDone: 0 } };
}

describe('upgrade multipliers (DESIGN §7)', () => {
  it('leaves the base tuning untouched at Lv0', () => {
    expect(tuned(LV0)).toEqual(carTuning);
  });

  it('never mutates the base config', () => {
    const before = { ...carTuning };
    tuned({ engine: 2, tires: 2 });
    expect(carTuning).toEqual(before);
  });

  it('multiplies only the listed keys, per level (not stacked)', () => {
    const t = tuned({ engine: 2, tires: 0 });
    expect(t.maxSpeed).toBeCloseTo(carTuning.maxSpeed * (UPGRADES.engine.levels[1]?.mul.maxSpeed ?? 0));
    expect(t.grip).toBe(carTuning.grip);
    expect(t.driftMinSpeed).toBe(carTuning.driftMinSpeed);
  });

  it('Engine Lv1 is felt in the first second: ≥ 30% faster after 1 s from a stop', () => {
    const base = launch(tuned(LV0), 1);
    const lv1 = launch(tuned({ engine: 1, tires: 0 }), 1);
    const lv2 = launch(tuned({ engine: 2, tires: 0 }), 1);
    expect(lv1 / base).toBeGreaterThan(1.3);
    expect(lv2).toBeGreaterThan(lv1 * 1.15);
    // The panel's text uses the analytic curve; it matches the sim.
    expect(speedAfter(tuned({ engine: 1, tires: 0 }), 1)).toBeCloseTo(lv1, 0);
  });

  it('Engine keeps stopping time at ~0.85 s from its own top speed (brakes scale too)', () => {
    for (const engine of [1, 2]) {
      const t = tuned({ engine, tires: 0 });
      const c = new Car(t);
      c.teleport(0, 0, 0);
      for (let i = 0; i < 60 * 8; i++) c.step(input(0, 1, 1), DT, open);
      let s = 0;
      while (c.speed > 0.05 && s < 3) {
        c.step(input(0, 1, 0), DT, open);
        s += DT;
      }
      expect(s).toBeLessThan(0.9);
    }
  });

  it('Tires Lv1: a full-speed 90° corner fits a 10 m street (≥ 10% less road) and drift boost is ≥ 30% bigger', () => {
    const v = carTuning.maxSpeed;
    const base = cornerRoom(tuned(LV0), v);
    const lv1 = cornerRoom(tuned({ engine: 0, tires: 1 }), v);
    const lv2 = cornerRoom(tuned({ engine: 0, tires: 2 }), v);
    expect(lv1 / base).toBeLessThan(0.9);
    expect(lv1).toBeLessThan(10);
    expect(lv2).toBeLessThan(lv1 * 0.95);
    expect(maxDriftBoost(tuned({ engine: 0, tires: 1 })) / maxDriftBoost(tuned(LV0))).toBeGreaterThan(1.3);
  });

  it('cannot tunnel through walls even fully upgraded (top speed + max drift boost per step < body radius)', () => {
    const t = tuned({ engine: 2, tires: 2 });
    expect((t.maxSpeed + maxDriftBoost(t)) * DT).toBeLessThan(t.bodyRadius);
  });

  it('describes effects in plain words with now → next numbers', () => {
    const a = { ...carTuning };
    const b = { ...carTuning };
    const e = describeUpgrade('engine', carTuning, LV0, a, b);
    expect(e.detail).toMatch(/1 s from a stop: \d+ → \d+ km\/h/);
    const t = describeUpgrade('tires', carTuning, LV0, a, b);
    expect(t.detail).toMatch(/turns \d+% tighter/);
    expect(describeUpgrade('engine', carTuning, { engine: 2, tires: 0 }, a, b).headline).toMatch(/maxed/);
  });
});

describe('prices (DESIGN §7: scale from fares)', () => {
  it('estimates a typical ride from the fare formula and the default tip', () => {
    const mid = (ridesTuning.rideMinDistance + ridesTuning.rideMaxDistance) / 2;
    expect(ridePayEstimate(ridesTuning)).toBeGreaterThan(computeFare(mid, ridesTuning));
  });

  it('first upgrade costs a few rides (2–4 typical rides)', () => {
    const price = upgradePrice('engine', 1, ridesTuning, shopTuning);
    const rides = price / ridePayEstimate(ridesTuning);
    expect(rides).toBeGreaterThanOrEqual(2);
    expect(rides).toBeLessThanOrEqual(4);
    // Even the shortest free-roam rides (no tip) get there in under 6.
    expect(price / computeFare(ridesTuning.rideMinDistance, ridesTuning)).toBeLessThan(6);
  });

  it('scales with fares: doubling fares doubles prices', () => {
    const doubled = { ...ridesTuning, fareBase: ridesTuning.fareBase * 2, farePerMeter: ridesTuning.farePerMeter * 2 };
    expect(upgradePrice('engine', 1, doubled, shopTuning)).toBeCloseTo(upgradePrice('engine', 1, ridesTuning, shopTuning) * 2, -1);
  });

  it('rounds to whole steps, never free unless priced at 0 rides, and Lv2 costs more than Lv1', () => {
    for (const id of UPGRADE_IDS) {
      const p1 = upgradePrice(id, 1, ridesTuning, shopTuning);
      const p2 = upgradePrice(id, 2, ridesTuning, shopTuning);
      expect(p1 % shopTuning.priceRounding).toBe(0);
      expect(p1).toBeGreaterThan(0);
      expect(p2).toBeGreaterThan(p1);
      expect(upgradePrice(id, 3, ridesTuning, shopTuning)).toBe(-1);
    }
    expect(priceFromRides(0, ridesTuning, shopTuning)).toBe(0);
    expect(priceFromRides(0.01, ridesTuning, shopTuning)).toBe(shopTuning.priceRounding);
  });
});

describe('purchase rules', () => {
  it('buys a level when affordable and takes the money', () => {
    const price = upgradePrice('engine', 1, ridesTuning, shopTuning);
    const { g, w } = garage(price + 3);
    expect(g.upgradeOffer('engine', w.money)).toBe('buy');
    expect(g.buyUpgrade('engine', w)).toBe('bought');
    expect(w.money).toBe(3);
    expect(g.level('engine')).toBe(1);
  });

  it('refuses when too poor and changes nothing', () => {
    const { g, w } = garage(10);
    expect(g.upgradeOffer('tires', w.money)).toBe('poor');
    expect(g.buyUpgrade('tires', w)).toBe('poor');
    expect(w.money).toBe(10);
    expect(g.level('tires')).toBe(0);
  });

  it('stops at the max level', () => {
    const { g, w } = garage(100000);
    expect(g.buyUpgrade('engine', w)).toBe('bought');
    expect(g.buyUpgrade('engine', w)).toBe('bought');
    const left = w.money;
    expect(g.buyUpgrade('engine', w)).toBe('max');
    expect(g.upgradeOffer('engine', w.money)).toBe('max');
    expect(w.money).toBe(left);
  });

  it('a coupon makes the next upgrade free, once (O3 hook)', () => {
    const { g, w } = garage(0);
    g.grantCoupon();
    expect(g.upgradeOffer('engine', 0)).toBe('free');
    expect(g.buyUpgrade('engine', w)).toBe('bought');
    expect(w.money).toBe(0);
    expect(g.state.coupons).toBe(0);
    expect(g.upgradeOffer('tires', 0)).toBe('poor');
  });

  it('paint: buy once, then switch between owned colours for free', () => {
    const cherry = PAINTS[1];
    const mint = PAINTS[2];
    if (!cherry || !mint) throw new Error('paint data');
    const { g, w } = garage(100);
    const price = g.paintPrice(cherry);
    expect(g.paintOffer('classic', w.money)).toBe('equipped');
    expect(g.choosePaint(cherry.id, w)).toBe('bought');
    expect(w.money).toBe(100 - price);
    expect(g.paintColor()).toBe(cherry.color);
    expect(g.choosePaint('classic', w)).toBe('equipped');
    expect(g.choosePaint(cherry.id, w)).toBe('equipped');
    expect(w.money).toBe(100 - price);
    expect(g.choosePaint(cherry.id, w)).toBe('already');
    expect(g.choosePaint('nope', w)).toBe('unknown');
    const poor = garage(0);
    expect(poor.g.choosePaint(mint.id, poor.w)).toBe('poor');
    expect(poor.g.paintColor()).toBe(PAINTS[0]?.color);
  });

  it('names the cheapest next upgrade as the goal and says when it is affordable', () => {
    const { g, w } = garage(0);
    const goal: UpgradeGoal = { id: null, level: 0, price: 0, affordable: false };
    g.nextGoal(w.money, goal);
    expect(goal.id).toBe('engine');
    expect(goal.level).toBe(1);
    expect(goal.affordable).toBe(false);
    w.money = goal.price;
    expect(g.nextGoal(w.money, goal).affordable).toBe(true);
    g.buyUpgrade('engine', w);
    expect(g.nextGoal(w.money, goal).id).toBe('tires');
    w.money = 100000;
    g.buyUpgrade('engine', w);
    g.buyUpgrade('tires', w);
    g.buyUpgrade('tires', w);
    expect(g.nextGoal(w.money, goal).id).toBe(null);
    expect(goal.affordable).toBe(false);
  });
});
