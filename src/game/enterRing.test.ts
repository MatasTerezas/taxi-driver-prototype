import { describe, expect, it } from 'vitest';
import { EnterRing } from './enterRing';

const DT = 1 / 60;
const FILL = 0.7;
const DRAIN = 0.25;

function run(ring: EnterRing, seconds: number, inRange: boolean): { done: boolean; at: number } {
  const steps = Math.round(seconds / DT);
  for (let i = 1; i <= steps; i++) {
    if (ring.update(DT, inRange, FILL, DRAIN)) return { done: true, at: i * DT };
  }
  return { done: false, at: seconds };
}

describe('EnterRing (R1 progress cue)', () => {
  it('completes after ~0.7 s at the door', () => {
    const r = run(new EnterRing(), 1, true);
    expect(r.done).toBe(true);
    expect(r.at).toBeGreaterThan(0.68);
    expect(r.at).toBeLessThan(0.72);
  });

  it('drains fast when walking away', () => {
    const ring = new EnterRing();
    run(ring, 0.5, true);
    expect(ring.progress).toBeGreaterThan(0.6);
    run(ring, 0.25, false);
    expect(ring.progress).toBe(0);
  });

  it('stays disarmed after exiting until the player leaves the door area', () => {
    const ring = new EnterRing();
    ring.disarm();
    expect(run(ring, 2, true).done).toBe(false);
    run(ring, DT, false);
    expect(run(ring, 1, true).done).toBe(true);
  });
});
