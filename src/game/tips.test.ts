import { describe, expect, it } from 'vitest';
import { ridesTuning, TIP_RULES } from '../config/rides';
import { computeFare, computeParTime, isRough, makeTipStrategy, newTipState, parTimeFor, tipStrategy, type TipSignals, type TipState } from './tips';

const state = (fare: number, parTime: number): TipState => ({ ...newTipState(), fare, parTime });
// Lv0-like cab: 14.9 m/s top, 28.9 m/s² release brake.
const CALM: TipSignals = { drifting: false, bump: 0, accelForward: 0, accelLateral: 0, speed: 10, topSpeed: 14.9, brakeDecel: 28.9 };
const sig = (o: Partial<TipSignals>): TipSignals => ({ ...CALM, ...o });

describe('fare (DESIGN §7)', () => {
  it('is base + distance, in whole dollars', () => {
    expect(computeFare(0, { fareBase: 6, farePerMeter: 0.05 })).toBe(6);
    expect(computeFare(200, { fareBase: 6, farePerMeter: 0.05 })).toBe(16);
    expect(computeFare(-50, { fareBase: 6, farePerMeter: 0.05 })).toBe(6);
  });

  it('lands in ~$10–25 across the configured ride range', () => {
    expect(computeFare(ridesTuning.rideMinDistance, ridesTuning)).toBeGreaterThanOrEqual(10);
    expect(computeFare(ridesTuning.rideMaxDistance, ridesTuning)).toBeLessThanOrEqual(25);
  });

  it('par time grows with the route', () => {
    expect(computeParTime(300, ridesTuning)).toBeGreaterThan(computeParTime(100, ridesTuning));
    expect(computeParTime(0, { parSpeed: 10, parGrace: 4 })).toBe(4);
  });
});

describe('draining tip rule (regular passenger)', () => {
  const rule = makeTipStrategy({ kind: 'regular', startPct: 0.3, drainPctPerSec: 0.02, waitDrainPctPerSec: 0.05 });

  it('starts at the start percentage of the fare', () => {
    const s = state(20, 10);
    rule.start(s);
    expect(s.tip).toBeCloseTo(6);
  });

  it('holds until par time, then drains', () => {
    const s = state(20, 10);
    rule.start(s);
    s.elapsed = 9;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(6);
    s.elapsed = 11;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(6 - 0.4);
  });

  it('drains while the driver is out, even before par (DESIGN §4)', () => {
    const s = state(20, 100);
    rule.start(s);
    s.driverAboard = false;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(5);
  });

  it('never goes below zero', () => {
    const s = state(20, 0);
    rule.start(s);
    s.elapsed = 1;
    for (let i = 0; i < 1000; i++) rule.update(s, 1, CALM);
    expect(s.tip).toBe(0);
  });

  it('the data registry builds every configured rule once', () => {
    for (const id of Object.keys(TIP_RULES) as (keyof typeof TIP_RULES)[]) {
      expect(tipStrategy(id)).toBe(tipStrategy(id));
    }
  });
});

describe('passenger tip rules (DESIGN §7: O4 hurry, O5 thrill, O6 careful, O10 VIP)', () => {
  it("in a hurry: par from the cab's own top speed, fast drain after it, bonus only within par", () => {
    const hurry = TIP_RULES.hurry;
    // A faster cab gets a shorter par for the same route (upgrades don't make it trivial).
    expect(parTimeFor(hurry, 400, 25, ridesTuning)).toBeLessThan(parTimeFor(hurry, 400, 15, ridesTuning));
    expect(parTimeFor(TIP_RULES.regular, 400, 25, ridesTuning)).toBeCloseTo(computeParTime(400, ridesTuning));
    const rule = tipStrategy('hurry');
    const s = state(20, 10);
    rule.start(s);
    expect(s.tip).toBeCloseTo(20 * hurry.startPct);
    s.elapsed = 9;
    expect(rule.bonus(s)).toBeCloseTo(20 * hurry.earlyBonusPct);
    s.elapsed = 12;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(20 * (hurry.startPct - hurry.drainPctPerSec));
    expect(rule.bonus(s)).toBe(0);
  });

  it('thrill seeker: grows only while drifting, capped', () => {
    const rule = tipStrategy('thrill');
    const s = state(20, 1000);
    rule.start(s);
    const t0 = s.tip;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(t0);
    rule.update(s, 1, sig({ drifting: true }));
    expect(s.tip).toBeGreaterThan(t0);
    expect(s.driftSec).toBeCloseTo(1);
    for (let i = 0; i < 100; i++) rule.update(s, 1, sig({ drifting: true }));
    expect(s.tip).toBeCloseTo(20 * TIP_RULES.thrill.maxPct);
  });

  it('careful: a bump, a hard brake at speed or a hard swerve costs one slice, with a cooldown', () => {
    const rule = tipStrategy('careful');
    const s = state(20, 1000);
    rule.start(s);
    const slices = TIP_RULES.careful.slices;
    expect(s.slices).toBe(slices);
    const t0 = s.tip;
    rule.update(s, 1 / 60, sig({ bump: 5 }));
    expect(s.slices).toBe(slices - 1);
    expect(s.tip).toBeCloseTo(t0 - t0 / slices);
    // Cooldown: a second bump right after doesn't count.
    rule.update(s, 1 / 60, sig({ bump: 5 }));
    expect(s.slices).toBe(slices - 1);
    s.sliceCooldown = 0;
    rule.update(s, 1 / 60, sig({ accelLateral: 30 }));
    expect(s.slicesLost).toBe(2);
    // Gentle driving and the arcade stop at walking pace cost nothing.
    s.sliceCooldown = 0;
    rule.update(s, 1 / 60, sig({ accelForward: -30, speed: 3 }));
    rule.update(s, 1 / 60, sig({ accelForward: -5, accelLateral: 8, bump: 1 }));
    expect(s.slicesLost).toBe(2);
    // Assist: protected cargo keeps its slices.
    s.protect = true;
    rule.update(s, 1 / 60, sig({ bump: 9 }));
    expect(s.slicesLost).toBe(2);
  });

  it('rough-driving thresholds: a full-speed hard brake counts, easing off does not', () => {
    expect(isRough(sig({ accelForward: -28.9, speed: 14 }))).toBe(true);
    expect(isRough(sig({ accelForward: -8, speed: 14 }))).toBe(false);
    // Measured Lv0: a 45° bend at full speed (27 m/s² sideways) counts, a 90° turn at 40% stick (15) doesn't.
    expect(isRough(sig({ accelLateral: 27 }))).toBe(true);
    expect(isRough(sig({ accelLateral: 15 }))).toBe(false);
    // Lv5 (26.5 m/s top): its 40% turn (34) doesn't count either.
    expect(isRough(sig({ accelLateral: 34, topSpeed: 26.5, brakeDecel: 36.5 }))).toBe(false);
  });

  it('VIP mixes them: drift grows the tip, rough driving costs', () => {
    const rule = tipStrategy('vip');
    const s = state(40, 1000);
    rule.start(s);
    const t0 = s.tip;
    rule.update(s, 1, sig({ drifting: true }));
    expect(s.tip).toBeGreaterThan(t0);
    const t1 = s.tip;
    rule.update(s, 1 / 60, sig({ bump: 6 }));
    expect(s.tip).toBeLessThan(t1);
  });
});
