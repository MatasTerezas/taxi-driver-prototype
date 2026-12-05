import { describe, expect, it } from 'vitest';
import { ridesTuning, TIP_RULES } from '../config/rides';
import { computeFare, computeParTime, makeTipStrategy, tipStrategy, type TipState } from './tips';

const state = (fare: number, parTime: number): TipState => ({ fare, parTime, elapsed: 0, driverAboard: true, tip: 0 });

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
  const rule = makeTipStrategy({ kind: 'draining', startPct: 0.3, drainPctPerSec: 0.02, waitDrainPctPerSec: 0.05 });

  it('starts at the start percentage of the fare', () => {
    const s = state(20, 10);
    rule.start(s);
    expect(s.tip).toBeCloseTo(6);
  });

  it('holds until par time, then drains', () => {
    const s = state(20, 10);
    rule.start(s);
    s.elapsed = 9;
    rule.update(s, 1);
    expect(s.tip).toBeCloseTo(6);
    s.elapsed = 11;
    rule.update(s, 1);
    expect(s.tip).toBeCloseTo(6 - 0.4);
  });

  it('drains while the driver is out, even before par (DESIGN §4)', () => {
    const s = state(20, 100);
    rule.start(s);
    s.driverAboard = false;
    rule.update(s, 1);
    expect(s.tip).toBeCloseTo(5);
  });

  it('never goes below zero', () => {
    const s = state(20, 0);
    rule.start(s);
    s.elapsed = 1;
    for (let i = 0; i < 1000; i++) rule.update(s, 1);
    expect(s.tip).toBe(0);
  });

  it('the data registry builds every configured rule once', () => {
    for (const id of Object.keys(TIP_RULES) as (keyof typeof TIP_RULES)[]) {
      expect(tipStrategy(id)).toBe(tipStrategy(id));
    }
  });
});
