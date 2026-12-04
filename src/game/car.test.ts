import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import type { InputState } from '../input/input';
import { makeCircleHit, type CircleHit, type CollisionWorld } from '../world/collision';
import { Car } from './car';

const DT = 1 / 60;

/** Open ground, optionally with a wall at z = wallZ (solid for z > wallZ). */
function world(wallZ = Infinity): CollisionWorld {
  return {
    resolveCircle(_x: number, z: number, r: number, _layer, out: CircleHit): CircleHit {
      const h = makeCircleHit();
      Object.assign(out, h);
      const pen = z + r - wallZ;
      if (pen > 0) {
        out.hit = true;
        out.pushZ = -pen;
        out.nz = -1;
      }
      return out;
    },
  };
}

function input(dirX: number, dirZ: number, magnitude: number, brake = false): InputState {
  const len = Math.hypot(dirX, dirZ) || 1;
  return { dirX: dirX / len, dirZ: dirZ / len, magnitude, brake, exit: false };
}

/** A car at the origin facing south (+z), the direction input (0, 1) points. */
function car(): Car {
  const c = new Car({ ...carTuning });
  c.teleport(0, 0, 0);
  return c;
}

function drive(c: Car, inp: InputState, seconds: number, w = world()): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) c.step(inp, DT, w);
}

describe('Car controller (R3 numbers from DESIGN §6)', () => {
  it('reaches ~70% of top speed in ~1 s', () => {
    const c = car();
    drive(c, input(0, 1, 1), 1);
    expect(c.speed / carTuning.maxSpeed).toBeGreaterThan(0.6);
    expect(c.speed / carTuning.maxSpeed).toBeLessThan(0.8);
  });

  it('stops within ~0.6 s of letting go at cruising speed', () => {
    const c = car();
    drive(c, input(0, 1, 1), 6);
    let t = 0;
    while (c.speed > 0.05 && t < 3) {
      c.step(input(0, 1, 0), DT, world());
      t += DT;
    }
    expect(t).toBeLessThan(0.7);
  });

  it('handbrake going straight stops in ~0.3 s', () => {
    const c = car();
    drive(c, input(0, 1, 1), 6);
    let t = 0;
    while (c.speed > 0.05 && t < 3) {
      c.step(input(0, 1, 1, true), DT, world());
      t += DT;
    }
    expect(t).toBeLessThan(0.4);
  });

  it('turns to face the drag direction ("point where you want to go")', () => {
    const c = car();
    drive(c, input(0, 1, 1), 1);
    drive(c, input(1, 0, 1), 2); // east
    expect(Math.sin(c.yaw)).toBeGreaterThan(0.95);
  });

  it('does not spin on the spot without throttle', () => {
    const c = car();
    drive(c, input(1, 0, 0), 1);
    expect(c.yaw).toBe(0);
  });

  it('reverses when dragging backward from a standstill', () => {
    const c = car();
    drive(c, input(0, -1, 1), 1);
    expect(c.reversing).toBe(true);
    expect(c.forwardSpeed).toBeLessThan(-1);
  });

  it('drifts automatically on a sharp turn at speed, and boosts on exit', () => {
    const c = car();
    drive(c, input(0, 1, 1), 3);
    let drifted = false;
    let boost = 0;
    for (let i = 0; i < 180; i++) {
      c.step(input(1, -0.3, 1), DT, world());
      drifted ||= c.drifting;
      boost = Math.max(boost, c.boostGiven);
      c.clearEvents();
    }
    expect(drifted).toBe(true);
    expect(boost).toBeGreaterThan(0);
  });

  it('handbrake in a turn starts a drift at lower speed', () => {
    const c = car();
    drive(c, input(0, 1, 0.5), 2);
    expect(c.speed).toBeLessThan(carTuning.driftMinSpeed);
    expect(c.speed).toBeGreaterThan(carTuning.handbrakeDriftMinSpeed);
    c.step(input(1, 0, 1, true), DT, world());
    expect(c.drifting).toBe(true);
    expect(c.driftUsedHandbrake).toBe(true);
  });

  it('bounces off walls without stopping dead or passing through', () => {
    const c = car();
    const w = world(20);
    let bump = 0;
    for (let i = 0; i < 240; i++) {
      c.step(input(0, 1, 1), DT, w);
      bump = Math.max(bump, c.bumpSpeed);
      c.clearEvents();
      expect(c.z + carTuning.bodyCircleOffset + carTuning.bodyRadius).toBeLessThanOrEqual(20 + 1e-6);
    }
    expect(bump).toBeGreaterThan(carTuning.bumpMinSpeed);
  });

  it('nudges itself free when wedged against a wall with input held', () => {
    const c = car();
    const w = world(3);
    let unstuck = false;
    for (let i = 0; i < 60 * 4 && !unstuck; i++) {
      c.step(input(0, 1, 1), DT, w);
      unstuck = c.unstuck;
      c.clearEvents();
    }
    expect(unstuck).toBe(true);
  });

  it('allows exit only after being stopped for the exit delay (R1)', () => {
    const c = car();
    drive(c, input(0, 1, 1), 1);
    expect(c.canExit).toBe(false);
    let t = 0;
    while (!c.canExit && t < 3) {
      c.step(input(0, 1, 0), DT, world());
      t += DT;
    }
    expect(c.canExit).toBe(true);
    expect(c.speed).toBeLessThan(carTuning.stoppedSpeed);
  });

  it('never produces NaN under random input', () => {
    const c = car();
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 3000; i++) {
      c.step(input(rnd() * 2 - 1, rnd() * 2 - 1, rnd() > 0.2 ? rnd() : 0, rnd() > 0.8), DT, world(40));
      c.clearEvents();
    }
    expect(Number.isFinite(c.x + c.z + c.yaw + c.vx + c.vz)).toBe(true);
  });
});
