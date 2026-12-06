import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { suspensionPose, wheelAxleY } from './carView';

// Blender cab axles (art/cab.blend): x ±0.93, z ±1.25, radius 0.36.
const X = 0.93;
const Z = 1.25;
const R = 0.36;
const t = carTuning;

/** World height of a body-frame point after the body's roll (z), pitch (x, XYZ order) and lift. */
function worldY(x: number, y: number, z: number, roll: number, pitch: number, lift: number): number {
  return lift + (x * Math.sin(roll) + y * Math.cos(roll)) * Math.cos(pitch) - z * Math.sin(pitch);
}

describe('visual suspension (wheels never clip the body)', () => {
  const pose = { roll: 0, pitch: 0, lift: 0 };

  it('keeps every tyre on the ground and inside its travel, for any roll and pitch up to 1.5× the max', () => {
    for (let i = -6; i <= 6; i++) {
      for (let j = -6; j <= 6; j++) {
        suspensionPose((i / 4) * t.leanMax, (j / 4) * t.pitchMax, X, Z, R, t, pose);
        for (const sx of [1, -1]) {
          for (const sz of [1, -1]) {
            const y = wheelAxleY(sx * X, sz * Z, R, pose.roll, pose.pitch, pose.lift);
            expect(y - R, `roll ${i} pitch ${j}`).toBeLessThanOrEqual(t.wheelCompressMax + 1e-9);
            expect(R - y, `roll ${i} pitch ${j}`).toBeLessThanOrEqual(t.wheelDroopMax + 1e-9);
            expect(worldY(sx * X, y, sz * Z, pose.roll, pose.pitch, pose.lift)).toBeCloseTo(R, 9);
          }
        }
      }
    }
  });

  it('keeps the full lean and the full squat/dive when each acts alone (feel unchanged)', () => {
    suspensionPose(t.leanMax, 0, X, Z, R, t, pose);
    expect(pose.roll).toBeCloseTo(t.leanMax);
    suspensionPose(0, t.pitchMax, X, Z, R, t, pose);
    expect(pose.pitch).toBeCloseTo(t.pitchMax);
  });

  it('rests flat with no lift', () => {
    suspensionPose(0, 0, X, Z, R, t, pose);
    expect(pose.lift).toBe(0);
    expect(wheelAxleY(X, Z, R, 0, 0, 0)).toBeCloseTo(R);
  });
});
