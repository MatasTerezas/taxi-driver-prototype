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

/** Plays a whole ride second by second (the driver aboard), returning the tip each second. */
function tipCurve(id: keyof typeof TIP_RULES, fare: number, par: number, seconds: number): number[] {
  const rule = tipStrategy(id);
  const s = state(fare, par);
  rule.start(s);
  const out = [s.tip];
  for (let t = 1; t <= seconds; t++) {
    for (let k = 0; k < 60; k++) {
      s.elapsed += 1 / 60;
      rule.update(s, 1 / 60, CALM);
    }
    out.push(s.tip);
  }
  return out;
}

describe('draining tip rule (regular passenger)', () => {
  const rule = makeTipStrategy({ kind: 'regular', startPct: 0.3, drainSec: 20, waitDrainPctPerSec: 0.05 }, 0.9);

  it('starts at the start percentage of the fare', () => {
    const s = state(20, 10);
    rule.start(s);
    expect(s.tip).toBeCloseTo(6);
  });

  it('holds the full tip through the grace (0.9 × par), then drains steadily to zero (phase 8)', () => {
    const s = state(20, 10);
    rule.start(s);
    expect(s.holdTime).toBeCloseTo(9);
    for (let t = 1; t <= 9; t++) {
      s.elapsed = t;
      rule.update(s, 1, CALM);
    }
    // Nothing lost in the grace: a full tip for a driver who makes it.
    expect(s.tip).toBeCloseTo(6);
    // Then 6 over 20 s: 0.3 per second.
    s.elapsed = 10;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(6 - 0.3);
    for (let t = 11; t <= 29; t++) {
      s.elapsed = t;
      rule.update(s, 1, CALM);
    }
    expect(s.tip).toBeCloseTo(0);
  });

  it('every draining rule: full through the grace, then a steady, visible drain to zero (no cliff, no plateau)', () => {
    for (const id of ['regular', 'hurry', 'vip'] as const) {
      const d = TIP_RULES[id];
      const par = 30;
      const hold = par * ridesTuning.tipHoldFrac;
      // Grace slightly shorter than phase 6's (which held to par), but a real one.
      expect(ridesTuning.tipHoldFrac).toBeGreaterThanOrEqual(0.8);
      expect(ridesTuning.tipHoldFrac).toBeLessThan(1);
      const curve = tipCurve(id, 30, par, Math.ceil(hold + d.drainSec + 5));
      const start = curve[0] ?? 0;
      for (let t = 1; t < curve.length; t++) {
        const prev = curve[t - 1] ?? 0;
        const now = curve[t] ?? 0;
        if (t <= Math.floor(hold)) expect(now, `${id} second ${t}: held`).toBeCloseTo(start, 5);
        else if (t >= Math.ceil(hold) + 1 && t <= hold + d.drainSec) {
          expect(prev - now, `${id} second ${t}`).toBeCloseTo(start / d.drainSec, 5);
          expect((prev - now) / start, `${id} second ${t}: visible`).toBeGreaterThan(0.03);
        } else if (t >= hold + d.drainSec + 1) expect(now, `${id} after the drain`).toBe(0);
      }
    }
  });

  it('rules without a drain keep their tip while the driver drives (thrill, careful)', () => {
    for (const id of ['thrill', 'careful'] as const) {
      const curve = tipCurve(id, 30, 10, 60);
      expect(curve[60]).toBeCloseTo(curve[0] ?? -1);
    }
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
  it("in a hurry: par from the cab's own top speed (+ a stop allowance), a fast drain, bonus only within par", () => {
    const hurry = TIP_RULES.hurry;
    // A faster cab gets a shorter par for the same route (upgrades don't make it trivial).
    expect(parTimeFor(hurry, 400, 25, ridesTuning)).toBeLessThan(parTimeFor(hurry, 400, 15, ridesTuning));
    expect(parTimeFor(TIP_RULES.regular, 400, 25, ridesTuning)).toBeCloseTo(computeParTime(400, ridesTuning));
    expect(parTimeFor(hurry, 400, 15, ridesTuning, 2) - parTimeFor(hurry, 400, 15, ridesTuning)).toBeCloseTo(2 * ridesTuning.parStopSec);
    const rule = tipStrategy('hurry');
    const s = state(20, 10);
    rule.start(s);
    expect(s.tip).toBeCloseTo(20 * hurry.startPct);
    s.elapsed = 9;
    expect(rule.bonus(s)).toBeCloseTo(20 * hurry.earlyBonusPct);
    // Held through the grace (0.9 × par = 9 s), then 1 s of drain.
    s.elapsed = 10;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeCloseTo(20 * hurry.startPct * (1 - 1 / hurry.drainSec));
    s.elapsed = 12;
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
    // A held hard swerve (the smoothed value builds up over a few steps).
    s.sliceCooldown = 0;
    for (let i = 0; i < 30; i++) rule.update(s, 1 / 60, sig({ accelLateral: 40 }));
    expect(s.slicesLost).toBe(2);
    s.lateral = 0;
    // Gentle driving and the arcade stop at walking pace cost nothing.
    s.sliceCooldown = 0;
    rule.update(s, 1 / 60, sig({ accelForward: -30, speed: 3 }));
    rule.update(s, 1 / 60, sig({ accelForward: -5, accelLateral: 8, bump: 3 }));
    expect(s.slicesLost).toBe(2);
    // Assist: protected cargo keeps its slices.
    s.protect = true;
    rule.update(s, 1 / 60, sig({ bump: 9 }));
    expect(s.slicesLost).toBe(2);
  });

  it('rough-driving thresholds: a hard stop from speed counts, easing off does not; swerves are smoothed', () => {
    // Lv0: 14.9 m/s top, 28.9 m/s² release brake.
    expect(isRough(sig({ accelForward: -28.9, speed: 14 }), 0)).toBe(true);
    expect(isRough(sig({ accelForward: -28.9, speed: 8 }), 0)).toBe(false);
    expect(isRough(sig({ accelForward: -8, speed: 14 }), 0)).toBe(false);
    // A gentle nudge is free, a real knock is not.
    expect(isRough(sig({ bump: 3 }), 0)).toBe(false);
    expect(isRough(sig({ bump: 6 }), 0)).toBe(true);
    // Swerves read the smoothed value, not this step's spike.
    expect(isRough(sig({ accelLateral: 60 }), 10)).toBe(false);
    expect(isRough(sig({}), 2 * 14.9 + 1)).toBe(true);
  });


  it('VIP: drains like a hurry, drifts add style; no cake slices (phase 7)', () => {
    const rule = tipStrategy('vip');
    const s = state(40, 30);
    rule.start(s);
    expect(s.slices).toBe(0);
    s.elapsed = 30;
    const t0 = s.tip;
    rule.update(s, 1, CALM);
    expect(s.tip).toBeLessThan(t0);
    const t1 = s.tip;
    rule.update(s, 1, sig({ drifting: true }));
    expect(s.tip).toBeGreaterThan(t1);
    const t2 = s.tip;
    rule.update(s, 1 / 60, sig({ bump: 9 }));
    expect(s.tip).toBeCloseTo(t2 - s.drainRate / 60);
  });

});
