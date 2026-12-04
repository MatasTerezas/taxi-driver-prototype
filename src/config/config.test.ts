import { describe, expect, it } from 'vitest';
import { distanceForWidth } from '../render/cameraRig';
import { cameraTuning } from './camera';
import { carTuning } from './car';
import { footTuning } from './foot';
import { inputTuning } from './input';
import { juiceTuning } from './juice';

const all = { car: carTuning, camera: cameraTuning, foot: footTuning, input: inputTuning, juice: juiceTuning };

describe('tuning config', () => {
  it('every value is a finite number or boolean (so sliders and JSON export work)', () => {
    for (const [group, obj] of Object.entries(all)) {
      for (const [key, v] of Object.entries(obj)) {
        const ok = typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
        expect(ok, `${group}.${key}`).toBe(true);
      }
    }
  });

  it('round-trips through JSON unchanged (the debug "copy config" button)', () => {
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
  });

  it('keeps the DESIGN §4 timings', () => {
    expect(footTuning.ringFillTime).toBeCloseTo(0.7);
    expect(carTuning.exitDelay).toBeCloseTo(0.3);
    expect(carTuning.unstickTime).toBeCloseTo(2);
    expect(footTuning.enterRadius).toBeCloseTo(2);
  });

  it('orders ranges sensibly', () => {
    expect(cameraTuning.widthDrivingMin).toBeLessThan(cameraTuning.widthDrivingMax);
    expect(carTuning.driftExitAngle).toBeLessThan(carTuning.driftEnterAngle);
    expect(carTuning.handbrakeDriftMinSpeed).toBeLessThan(carTuning.driftMinSpeed);
    expect(carTuning.driftGrip).toBeLessThan(carTuning.grip);
  });
});

describe('camera width fitting (DESIGN §5)', () => {
  it('shows the same world width on any aspect ratio', () => {
    for (const aspect of [9 / 16, 9 / 19.5, 3 / 4]) {
      const d = distanceForWidth(20, 35, aspect);
      const hHalf = Math.tan((35 * Math.PI) / 360) * aspect;
      expect(2 * d * hHalf).toBeCloseTo(20);
    }
  });

  it('pulls back further on narrower screens', () => {
    expect(distanceForWidth(20, 35, 9 / 19.5)).toBeGreaterThan(distanceForWidth(20, 35, 9 / 16));
  });
});
