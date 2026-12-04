import type { FootTuning } from '../config/foot';
import { expBlend, lerpAngle, wrapAngle } from '../core/math';
import type { InputState } from '../input/input';
import { makeCircleHit, type CollisionWorld } from '../world/collision';

/** A circle the walker can't walk through (the parked cab). */
export interface BlockingCircle {
  x: number;
  z: number;
  r: number;
}

/** The driver on foot (R1). Speed follows drag distance; faces where it walks. */
export class Walker {
  x = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vz = 0;
  prevX = 0;
  prevZ = 0;
  prevYaw = 0;
  speed = 0;

  private readonly hit = makeCircleHit();

  constructor(private readonly t: FootTuning) {}

  teleport(x: number, z: number, yaw: number): void {
    this.x = this.prevX = x;
    this.z = this.prevZ = z;
    this.yaw = this.prevYaw = yaw;
    this.vx = this.vz = this.speed = 0;
  }

  /** Keeps interpolation still while the walker isn't simulated. */
  hold(): void {
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
  }

  step(input: InputState, dt: number, world: CollisionWorld, blockers: readonly BlockingCircle[]): void {
    const t = this.t;
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;

    const target = input.magnitude * t.runSpeed;
    const tx = input.magnitude > 0 ? input.dirX * target : 0;
    const tz = input.magnitude > 0 ? input.dirZ * target : 0;
    const k = 1 - Math.exp(-dt / t.accelTau);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    for (const b of blockers) {
      const dx = this.x - b.x;
      const dz = this.z - b.z;
      const minD = b.r + t.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        this.x += (dx / d) * (minD - d);
        this.z += (dz / d) * (minD - d);
      }
    }
    world.resolveCircle(this.x, this.z, t.radius, 'foot', this.hit);
    if (this.hit.hit) {
      this.x += this.hit.pushX;
      this.z += this.hit.pushZ;
      const vn = this.vx * this.hit.nx + this.vz * this.hit.nz;
      if (vn < 0) {
        this.vx -= vn * this.hit.nx;
        this.vz -= vn * this.hit.nz;
      }
    }

    this.speed = Math.hypot(this.vx, this.vz);
    if (input.magnitude > 0.05) {
      this.yaw = wrapAngle(lerpAngle(this.yaw, Math.atan2(input.dirX, input.dirZ), expBlend(t.turnResponse, dt)));
    }
  }
}
