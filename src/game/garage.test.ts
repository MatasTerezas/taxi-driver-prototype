import { describe, expect, it } from 'vitest';
import { carTuning, type CarTuning } from '../config/car';
import { INTRO_COINS, introCoinTuning, OBJECTIVES, objectiveTiming } from '../config/objectives';
import { ridesTuning, TIP_RULES } from '../config/rides';
import { PAINTS, shopTuning, UPGRADE_IDS, UPGRADE_MAX_LEVEL, UPGRADES, type UpgradeId } from '../config/shop';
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
  return { g: new Garage(newGarageState(), ridesTuning, shopTuning), w: { money, ridesDone: 0, earned: 0, tips: 0 } };
}

describe('6-level scaling (DESIGN §7: Lv0–Lv5)', () => {
  it('leaves the base tuning untouched at Lv0 and never mutates the base config', () => {
    const before = { ...carTuning };
    expect(tuned(lv())).toEqual(carTuning);
    tuned(lv(5, 5, 5));
    expect(carTuning).toEqual(before);
  });

  it('Lv0 is the old (phase 4) Lv1 and Lv5 is exactly the old Lv5 (phase 5 rebase)', () => {
    const lv0 = tuned(lv());
    // Old Lv1: 12 + 14.5·0.2, 27·1.07, 2 − 0.2^0.75, 11·(1 + 0.7·0.2^0.8), ...
    expect(lv0.maxSpeed).toBeCloseTo(14.9, 2);
    expect(lv0.brakeDecel).toBeCloseTo(28.89, 1);
    expect(lv0.accelTau).toBeCloseTo(1.7, 2);
    expect(lv0.grip).toBeCloseTo(13.12, 1);
    expect(lv0.yawRateTopSpeed).toBeCloseTo(2.845, 1);
    expect(lv0.yawRateLowSpeed).toBeCloseTo(3.63, 1);
    expect(lv0.boostMaxFrac).toBeCloseTo(0.317, 2);
    const lv5 = tuned(lv(5, 5, 5));
    expect(lv5.maxSpeed).toBe(26.5);
    expect(lv5.brakeDecel).toBeCloseTo(27 * 1.35, 9);
    expect(lv5.accelTau).toBe(1);
    expect(lv5.grip).toBeCloseTo(11 * 1.7, 9);
    expect(lv5.yawRateTopSpeed).toBeCloseTo(2.5 * 1.5, 9);
    expect(lv5.yawRateLowSpeed).toBeCloseTo(3.4 * 1.25, 9);
    expect(lv5.boostPerDriftSecondFrac).toBeCloseTo(0.113 * 1.8, 9);
    expect(lv5.boostMaxFrac).toBeCloseTo(0.26 * 1.8, 9);
  });

  it('spaces Lv1–Lv4 evenly between Lv0 and Lv5', () => {
    for (const id of UPGRADE_IDS) {
      for (const st of UPGRADES[id].stats) {
        const at = (l: number): number => tuned({ ...lv(), [id]: l })[st.car];
        const step = (at(5) - at(0)) / 5;
        for (let l = 1; l <= 5; l++) expect(at(l) - at(l - 1), `${id} ${st.car} Lv${l}`).toBeCloseTo(step, 9);
      }
    }
  });

  it('reverse tops out at ~45% of the forward top speed at every Engine level, and Turbo quickens it', () => {
    for (const l of LEVELS) {
      const t = tuned(lv(l));
      const c = new Car(t);
      c.teleport(0, 0, 0);
      for (let i = 0; i < 60 * 8; i++) c.step(input(0, -1, 1), DT, open);
      expect(c.reversing).toBe(true);
      expect(c.speed / t.maxSpeed, `Engine Lv${l}`).toBeCloseTo(0.45, 2);
    }
    const reverseAfter = (t: CarTuning): number => {
      const c = new Car(t);
      c.teleport(0, 0, 0);
      for (let i = 0; i < 45; i++) c.step(input(0, -1, 1), DT, open);
      return c.speed;
    };
    for (let l = 1; l <= 5; l++) expect(reverseAfter(tuned(lv(0, l)))).toBeGreaterThan(reverseAfter(tuned(lv(0, l - 1))));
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

  it('Tires: every level corners tighter at the cab’s own top speed; Lv5 at 23 m/s corners like the old Lv2', () => {
    for (const engine of [0, 3, 5]) {
      const v = tuned(lv(engine)).maxSpeed;
      for (let l = 1; l <= 5; l++) {
        expect(cornerRoom(tuned(lv(engine, 0, l)), v)).toBeLessThan(cornerRoom(tuned(lv(engine, 0, l - 1)), v));
      }
    }
    // Old phase-3 Tires Lv2 took 8.8 m for a 23 m/s corner.
    expect(cornerRoom(tuned(lv(4, 0, 5)), 23)).toBeLessThanOrEqual(8.8);
    expect(maxDriftBoost(tuned(lv(0, 0, 5)))).toBeGreaterThan(maxDriftBoost(tuned(lv())) * 1.4);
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

  it('pacing (phase 8 tiers): $20 / 30 / 35 / 50 / 65; each tier is bought before the next opens; Lv4 by the end of O10, Lv5 for free roam', () => {
    const ride = ridePayEstimate(ridesTuning);
    expect(ride).toBeGreaterThan(20);
    expect(ride).toBeLessThan(24);
    for (const id of UPGRADE_IDS) {
      expect([1, 2, 3, 4, 5].map((l) => upgradePrice(id, l, ridesTuning, shopTuning))).toEqual([20, 30, 35, 50, 65]);
    }
    // A player who buys every level as soon as its tier opens (cheapest first, the O3 coupon on the first),
    // and a colour when paint opens, with typical objective income (below).
    const { perObjective, rides } = typicalObjectiveIncome();
    expect(rides).toBeGreaterThanOrEqual(11);
    expect(rides).toBeLessThanOrEqual(15);
    const { g, w } = garage(0);
    const behind: string[] = [];
    let painted = false;
    OBJECTIVES.forEach((o, i) => {
      // The tier before this objective's must be complete when it starts ("affordable at each stage").
      const prev = OBJECTIVES[i - 1];
      if (prev && o.maxLevels.engine > prev.maxLevels.engine) {
        for (const id of UPGRADE_IDS) if (g.level(id) < prev.maxLevels[id]) behind.push(`${o.id}: ${id} Lv${g.level(id)} < ${prev.maxLevels[id]} with $${w.money}`);
      }
      g.access.open = o.garage !== 'closed';
      g.access.paint = o.garage === 'all';
      for (const id of UPGRADE_IDS) g.access.caps[id] = o.maxLevels[id];
      if (o.steps.some((s) => s.kind === 'buy' && s.coupon)) g.grantCoupon();
      w.money += perObjective[i] ?? 0;
      for (let bought = true; bought; ) {
        bought = false;
        let cheapest: UpgradeId | null = null;
        for (const id of UPGRADE_IDS) if (g.nextPrice(id) >= 0 && (cheapest === null || g.nextPrice(id) < g.nextPrice(cheapest))) cheapest = id;
        if (cheapest && g.buyUpgrade(cheapest, w) === 'bought') bought = true;
      }
      if (!painted && g.access.paint) painted = g.choosePaint('mint', w) === 'bought';
    });
    expect(behind).toEqual([]);
    expect(painted).toBe(true);
    // Every level on sale during the objectives is bought by the end of O10 ...
    const last = OBJECTIVES[OBJECTIVES.length - 1];
    for (const id of UPGRADE_IDS) expect(g.level(id)).toBe(last?.maxLevels[id]);
    // ... and Lv5 of all three is a real post-game goal (several typical rides after the shift).
    let rest = 0;
    for (const id of UPGRADE_IDS) for (let l = g.level(id) + 1; l <= UPGRADE_MAX_LEVEL; l++) rest += upgradePrice(id, l, ridesTuning, shopTuning);
    expect((rest - w.money) / ride).toBeGreaterThan(5);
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
    // Equal up to the $5 rounding of each price.
    const diff = upgradePrice('engine', 3, doubled, shopTuning) - upgradePrice('engine', 3, ridesTuning, shopTuning) * 2;
    expect(Math.abs(diff)).toBeLessThanOrEqual(shopTuning.priceRounding);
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

/**
 * What the objectives pay in typical play, from their data (DESIGN §7 pacing): every ride at its sized length
 * at Engine Lv0 (a low estimate: upgraded cabs get longer, better-paid routes) with the slack half used, plus
 * the tip rule's starting tip, coins, rewards and bonuses. O8 chains as many rides as fit in 90 s at the
 * typical pace (`cruiseSpeedFrac` of top speed) and earns its bonus share.
 */
function typicalObjectiveIncome(): { income: number; rides: number; perObjective: number[] } {
  const v = carTuning.maxSpeed;
  const cruise = ridesTuning.cruiseSpeedFrac;
  let total = 0;
  let rides = 0;
  const perObjective: number[] = [];
  for (const o of OBJECTIVES) {
    let income = o.bonus ?? 0;
    if (o.id === 'intro') income += INTRO_COINS.length * introCoinTuning.value;
    for (const s of o.steps) if (s.kind === 'reachOwner') income += s.reward;
    const r = o.ride;
    if (!r) {
      perObjective.push(income);
      total += income;
      continue;
    }
    const tipPct = TIP_RULES[r.tipRule].startPct;
    // The intro's fixed ride is ~110 m (objectives.test.ts).
    const meters = r.dest.kind === 'duration' ? r.dest.fastestSec * v * (1 + ridesTuning.routeSlack / 2) : 110;
    const fare = computeFare(meters, ridesTuning);
    const pay = fare + Math.round(fare * tipPct);
    let n = 1;
    if (o.rush && r.dest.kind === 'duration') {
      const search = r.pickupSec ? (r.pickupSec[0] + r.pickupSec[1]) / 2 : 5;
      n = Math.floor(objectiveTiming.endSec / ((search + r.dest.fastestSec) / cruise + 3));
      income += Math.round(o.rush.bonusMax * Math.min(1, (n * pay) / o.rush.goal));
    }
    income += n * pay;
    rides += n;
    perObjective.push(income);
    total += income;
  }
  return { income: total, rides, perObjective };
}
