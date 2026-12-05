import { describe, expect, it } from 'vitest';
import { carTuning, type CarTuning } from '../config/car';
import { ridesTuning } from '../config/rides';
import { PAINTS, shopTuning, UPGRADE_IDS, UPGRADE_MAX_LEVEL, upgradeTuning, type UpgradeId } from '../config/shop';
import type { InputState } from '../input/input';
import { makeCircleHit, type CircleHit, type CollisionWorld } from '../world/collision';
import { Car } from './car';
import {
  applyUpgrades,
  Garage,
  levelProgress,
  newGarageState,
  priceFromRides,
  ridePayEstimate,
  upgradePrice,
  type UpgradeGoal,
} from './garage';
import type { Wallet } from './rides';
import { computeFare } from './tips';
import { cornerRoom, describeUpgrade, maxDriftBoost, speedAfter, timeToTopSpeed } from './upgradeEffects';

const DT = 1 / 60;
const LEVELS = [0, 1, 2, 3, 4, 5];
const KMH = 3.6;
const open: CollisionWorld = {
  resolveCircle(_x, _z, _r, _l, out: CircleHit): CircleHit {
    return Object.assign(out, makeCircleHit());
  },
};

type Levels = Record<UpgradeId, number>;
function lv(engine = 0, turbo = 0, tires = 0): Levels {
  return { engine, turbo, tires };
}

function tuned(levels: Levels): CarTuning {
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

describe('6-level scaling (DESIGN §7: Lv0–Lv5)', () => {
  it('leaves the base tuning untouched at Lv0 and never mutates the base config', () => {
    const before = { ...carTuning };
    expect(tuned(lv())).toEqual(carTuning);
    tuned(lv(5, 5, 5));
    expect(carTuning).toEqual(before);
  });

  it('hits the requested end points: Lv0 12 m/s and accelTau 2.0, Engine Lv5 ~26–27 m/s, Turbo Lv5 accelTau 1.0', () => {
    expect(carTuning.maxSpeed).toBe(12);
    expect(carTuning.accelTau).toBe(2);
    const top = tuned(lv(5)).maxSpeed;
    expect(top).toBeGreaterThanOrEqual(26);
    expect(top).toBeLessThanOrEqual(27);
    expect(tuned(lv(0, 5)).accelTau).toBeCloseTo(1);
  });

  it('each upgrade moves only its own stats', () => {
    const e = tuned(lv(3));
    expect(e.grip).toBe(carTuning.grip);
    expect(e.accelTau).toBe(carTuning.accelTau);
    const tu = tuned(lv(0, 3));
    expect(tu.maxSpeed).toBe(carTuning.maxSpeed);
    const ti = tuned(lv(0, 0, 3));
    expect(ti.maxSpeed).toBe(carTuning.maxSpeed);
    expect(ti.driftMinSpeedFrac).toBe(carTuning.driftMinSpeedFrac);
  });

  it('level progress runs 0 → 1 along the curve', () => {
    expect(levelProgress(0, 0.7)).toBe(0);
    expect(levelProgress(UPGRADE_MAX_LEVEL, 0.7)).toBe(1);
    expect(levelProgress(1, 0.7)).toBeGreaterThan(levelProgress(1, 1));
  });

  it('Engine: every level is noticeable (≥ 8 km/h more top speed) and brakes get stronger', () => {
    for (let l = 1; l <= 5; l++) {
      const a = tuned(lv(l - 1));
      const b = tuned(lv(l));
      expect((b.maxSpeed - a.maxSpeed) * KMH).toBeGreaterThanOrEqual(8);
      expect(b.brakeDecel).toBeGreaterThan(a.brakeDecel);
    }
  });

  it('Turbo: every level reaches full speed ≥ 0.25 s sooner, and the sim matches the panel', () => {
    for (let l = 1; l <= 5; l++) {
      expect(timeToTopSpeed(tuned(lv(0, l - 1))) - timeToTopSpeed(tuned(lv(0, l)))).toBeGreaterThanOrEqual(0.25);
    }
    const t = tuned(lv(2, 3));
    expect(speedAfter(t, 1)).toBeCloseTo(launch(t, 1), 0);
  });

  it('Tires: every level corners tighter at the cab’s own top speed; Lv5 is at least the old Lv2', () => {
    for (const engine of [0, 3, 5]) {
      const v = tuned(lv(engine)).maxSpeed;
      for (let l = 1; l <= 5; l++) {
        expect(cornerRoom(tuned(lv(engine, 0, l)), v)).toBeLessThan(cornerRoom(tuned(lv(engine, 0, l - 1)), v));
      }
    }
    // Old phase-3 Tires Lv2: grip ×1.6, yaw ×1.45 / ×1.2, boost ×1.8; a 23 m/s corner took 8.8 m.
    const u = upgradeTuning;
    expect(u.tiresGripMulLv5).toBeGreaterThanOrEqual(1.6);
    expect(u.tiresYawTopMulLv5).toBeGreaterThanOrEqual(1.45);
    expect(u.tiresYawLowMulLv5).toBeGreaterThanOrEqual(1.2);
    expect(u.tiresBoostMulLv5).toBeGreaterThanOrEqual(1.8);
    expect(cornerRoom(tuned(lv(4, 0, 5)), 23)).toBeLessThanOrEqual(8.8);
    expect(maxDriftBoost(tuned(lv(0, 0, 5))) / maxDriftBoost(tuned(lv()))).toBeCloseTo(u.tiresBoostMulLv5);
  });

  it('brakes stop within 0.45–0.8 s and inside ~10 m from top speed at every Engine level', () => {
    for (const engine of LEVELS) {
      const c = new Car(tuned(lv(engine)));
      c.teleport(0, 0, 0);
      for (let i = 0; i < 60 * 15; i++) c.step(input(0, 1, 1), DT, open);
      const z0 = c.z;
      let s = 0;
      while (c.speed > 0.05 && s < 3) {
        c.step(input(0, 1, 0), DT, open);
        s += DT;
      }
      expect(s).toBeGreaterThan(0.4);
      expect(s).toBeLessThan(0.8);
      expect(c.z - z0).toBeLessThan(10);
    }
  });

  it('cannot tunnel at any level: top speed + max drift boost per step < body radius', () => {
    for (const l of LEVELS) {
      const t = tuned(lv(l, l, l));
      expect((t.maxSpeed + maxDriftBoost(t)) * DT).toBeLessThan(t.bodyRadius);
    }
  });

  it('auto-drift still triggers on a sharp turn at every level, with slip enough for tire marks', () => {
    for (const l of LEVELS) {
      const c = new Car(tuned(lv(l, l, l)));
      c.teleport(0, 0, 0);
      // 1.5 s of throttle: a typical "just pulled away" speed, the hardest case for the drift threshold.
      for (let i = 0; i < 90; i++) c.step(input(0, 1, 1), DT, open);
      let drifted = false;
      let slid = false;
      for (let i = 0; i < 90; i++) {
        c.step(input(1, 0, 1), DT, open);
        drifted ||= c.drifting;
        slid ||= c.sliding;
      }
      expect(drifted, `Lv${l}`).toBe(true);
      expect(slid, `Lv${l}`).toBe(true);
    }
  });

  it('describes effects in plain words with now → next numbers', () => {
    const a = { ...carTuning };
    const b = { ...carTuning };
    expect(describeUpgrade('engine', carTuning, lv(), a, b).detail).toMatch(/top \d+ → \d+ km\/h/);
    expect(describeUpgrade('turbo', carTuning, lv(), a, b).detail).toMatch(/full speed in \d+\.\d → \d+\.\d s/);
    expect(describeUpgrade('tires', carTuning, lv(), a, b).detail).toMatch(/turns \d+% tighter/);
    expect(describeUpgrade('engine', carTuning, lv(5), a, b).headline).toMatch(/maxed/);
    expect(describeUpgrade('tires', carTuning, lv(0, 0, 5), a, b).headline).toMatch(/maxed/);
  });
});

describe('prices (DESIGN §7: escalate, scale from fares)', () => {
  it('estimates a typical ride from the fare formula and the default tip', () => {
    const mid = (ridesTuning.rideMinDistance + ridesTuning.rideMaxDistance) / 2;
    expect(ridePayEstimate(ridesTuning)).toBeGreaterThan(computeFare(mid, ridesTuning));
  });

  it('escalates every level, rounds to whole steps, and has no Lv0 or Lv6', () => {
    for (const id of UPGRADE_IDS) {
      let prev = 0;
      for (let l = 1; l <= UPGRADE_MAX_LEVEL; l++) {
        const p = upgradePrice(id, l, ridesTuning, shopTuning);
        expect(p % shopTuning.priceRounding).toBe(0);
        expect(p).toBeGreaterThan(prev);
        prev = p;
      }
      expect(upgradePrice(id, 0, ridesTuning, shopTuning)).toBe(-1);
      expect(upgradePrice(id, UPGRADE_MAX_LEVEL + 1, ridesTuning, shopTuning)).toBe(-1);
    }
    expect(priceFromRides(0, ridesTuning, shopTuning)).toBe(0);
    expect(priceFromRides(0.01, ridesTuning, shopTuning)).toBe(shopTuning.priceRounding);
  });

  it('pacing: ~20 objective rides afford 6–8 levels (cheapest first, plus the O3 coupon); maxing all takes ≥ 3× as long', () => {
    const budget = 20 * ridePayEstimate(ridesTuning);
    const prices: number[] = [];
    for (const id of UPGRADE_IDS) for (let l = 1; l <= UPGRADE_MAX_LEVEL; l++) prices.push(upgradePrice(id, l, ridesTuning, shopTuning));
    // Buying cheapest-first respects level order, because every upgrade shares one rising curve.
    prices.sort((a, b) => a - b);
    let spent = 0;
    let bought = 1; // the O3 coupon's free level
    for (const p of prices.slice(1)) {
      if (spent + p > budget) break;
      spent += p;
      bought++;
    }
    expect(bought).toBeGreaterThanOrEqual(6);
    expect(bought).toBeLessThanOrEqual(8);
    const all = prices.reduce((s, p) => s + p, 0);
    expect(all / budget).toBeGreaterThanOrEqual(3);
  });

  it('paint stays cheap (one typical ride)', () => {
    const { g } = garage();
    const p = PAINTS[1];
    if (!p) throw new Error('paint data');
    expect(g.paintPrice(p)).toBeLessThanOrEqual(upgradePrice('engine', 1, ridesTuning, shopTuning));
    expect(g.paintPrice(p) / ridePayEstimate(ridesTuning)).toBeLessThanOrEqual(1.2);
  });

  it('scales with fares: doubling fares doubles prices', () => {
    const doubled = { ...ridesTuning, fareBase: ridesTuning.fareBase * 2, farePerMeter: ridesTuning.farePerMeter * 2 };
    expect(upgradePrice('engine', 3, doubled, shopTuning)).toBeCloseTo(upgradePrice('engine', 3, ridesTuning, shopTuning) * 2, -1);
  });
});

describe('purchase rules', () => {
  it('buys a level when affordable and takes the money', () => {
    const price = upgradePrice('turbo', 1, ridesTuning, shopTuning);
    const { g, w } = garage(price + 3);
    expect(g.upgradeOffer('turbo', w.money)).toBe('buy');
    expect(g.buyUpgrade('turbo', w)).toBe('bought');
    expect(w.money).toBe(3);
    expect(g.level('turbo')).toBe(1);
  });

  it('refuses when too poor and changes nothing', () => {
    const { g, w } = garage(10);
    expect(g.upgradeOffer('tires', w.money)).toBe('poor');
    expect(g.buyUpgrade('tires', w)).toBe('poor');
    expect(w.money).toBe(10);
    expect(g.level('tires')).toBe(0);
  });

  it('stops at Lv5', () => {
    const { g, w } = garage(100000);
    for (let i = 0; i < UPGRADE_MAX_LEVEL; i++) expect(g.buyUpgrade('engine', w)).toBe('bought');
    const left = w.money;
    expect(g.buyUpgrade('engine', w)).toBe('max');
    expect(g.upgradeOffer('engine', w.money)).toBe('max');
    expect(g.nextPrice('engine')).toBe(-1);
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

  it('names the cheapest next upgrade as the goal (Engine, Turbo, Tires on a tie) until all are maxed', () => {
    const { g, w } = garage(0);
    const goal: UpgradeGoal = { id: null, level: 0, price: 0, affordable: false };
    g.nextGoal(w.money, goal);
    expect(goal.id).toBe('engine');
    expect(goal.level).toBe(1);
    expect(goal.affordable).toBe(false);
    w.money = goal.price;
    expect(g.nextGoal(w.money, goal).affordable).toBe(true);
    g.buyUpgrade('engine', w);
    expect(g.nextGoal(w.money, goal).id).toBe('turbo');
    g.state.levels.turbo = 1;
    expect(g.nextGoal(w.money, goal).id).toBe('tires');
    w.money = 100000;
    for (const id of UPGRADE_IDS) while (g.buyUpgrade(id, w) === 'bought');
    expect(g.nextGoal(w.money, goal).id).toBe(null);
    expect(goal.affordable).toBe(false);
  });
});
