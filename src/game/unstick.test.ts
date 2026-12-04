import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { UnstickDetector } from './unstick';

const DT = 1 / 60;

function stepsUntilFire(d: UnstickDetector, steps: number, mag: number, speed: number, touching: boolean): number {
  for (let i = 1; i <= steps; i++) if (d.update(DT, mag, speed, touching, carTuning)) return i;
  return -1;
}

describe('UnstickDetector (DESIGN §10)', () => {
  it('fires after 2 s wedged with input held', () => {
    const at = stepsUntilFire(new UnstickDetector(), 200, 1, 0, true);
    expect(at * DT).toBeCloseTo(carTuning.unstickTime, 1);
  });

  it('never fires without input, while moving, or away from walls', () => {
    expect(stepsUntilFire(new UnstickDetector(), 300, 0, 0, true)).toBe(-1);
    expect(stepsUntilFire(new UnstickDetector(), 300, 1, 5, true)).toBe(-1);
    expect(stepsUntilFire(new UnstickDetector(), 300, 1, 0, false)).toBe(-1);
  });

  it('restarts the timer when the car frees itself', () => {
    const d = new UnstickDetector();
    stepsUntilFire(d, 100, 1, 0, true);
    d.update(DT, 1, 3, true, carTuning);
    const at = stepsUntilFire(d, 200, 1, 0, true);
    expect(at * DT).toBeCloseTo(carTuning.unstickTime, 1);
  });
});
