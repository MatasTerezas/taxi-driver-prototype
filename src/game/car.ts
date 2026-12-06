import type { CarTuning } from '../config/car';
import { clamp, clamp01, expBlend, lerp, moveToward, wrapAngle } from '../core/math';
import type { InputState } from '../input/input';
import { makeCircleHit, type CollisionWorld } from '../world/collision';
import { UnstickDetector } from './unstick';

/**
 * Arcade cab controller (R3, DESIGN §4–6). Kinematic, yaw-only, on the XZ plane: it can't flip,
 * tunnel or get wedged in ways a physics engine invents.
 *
 * Model: velocity is split into a forward and a sideways part each step. Throttle and brakes act
 * on the forward part; grip bleeds off the sideways part. Low grip (drift, handbrake) lets the
 * sideways part live on, which is the slide.
 *
 * Yaw convention: forward = (sin yaw, cos yaw). yaw 0 faces south (+z), π faces north.
 */
export class Car {
  x = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;

  /** Previous step, for render interpolation. */
  prevX = 0;
  prevZ = 0;
  prevYaw = 0;

  // --- Read-only state for views, audio and HUD ---
  speed = 0;
  forwardSpeed = 0;
  lateralSpeed = 0;
  accelForward = 0;
  accelLateral = 0;
  drifting = false;
  driftTime = 0;
  driftUsedHandbrake = false;
  reversing = false;
  handbrakeStopping = false;
  /** Sliding enough for tire marks and smoke. */
  sliding = false;
  touchingWall = false;
  stoppedTime = 0;
  grip: number;

  // --- One-shot events, cleared by `clearEvents()` after the game reads them ---
  /** Largest impact speed into a wall this frame, m/s (0 = none). */
  bumpSpeed = 0;
  /** Drift boost granted this frame, m/s (0 = none). */
  boostGiven = 0;
  /** The unstick nudge fired this frame. */
  unstuck = false;

  private contactNx = 0;
  private contactNz = 0;
  private readonly unstick = new UnstickDetector();
  private readonly hit = makeCircleHit();

  constructor(private readonly t: CarTuning) {
    this.grip = t.grip;
  }

  get canExit(): boolean {
    return this.stoppedTime >= this.t.exitDelay;
  }

  /** Places the car at rest (spawn, reset, tests). */
  teleport(x: number, z: number, yaw: number): void {
    this.x = this.prevX = x;
    this.z = this.prevZ = z;
    this.yaw = this.prevYaw = yaw;
    this.vx = this.vz = this.yawRate = 0;
    this.speed = this.forwardSpeed = this.lateralSpeed = 0;
    this.accelForward = this.accelLateral = 0;
    this.drifting = this.reversing = this.sliding = this.handbrakeStopping = false;
    this.driftTime = 0;
    this.grip = this.t.grip;
    this.stoppedTime = this.t.exitDelay;
    this.unstick.reset();
  }

  /** Parked (driver on foot): keeps interpolation state still. */
  hold(): void {
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.vx = this.vz = this.yawRate = 0;
    this.speed = this.forwardSpeed = this.lateralSpeed = 0;
    this.accelForward = this.accelLateral = 0;
    this.drifting = this.sliding = this.handbrakeStopping = this.reversing = false;
  }

  /**
   * A soft shove out of another body (traffic, DESIGN §9 O6): moved out by `depth` along (nx, nz), the speed
   * into it bounced off like a wall, and recorded as a bump. Never a dead stop.
   */
  pushOut(nx: number, nz: number, depth: number, relSpeed: number): void {
    const t = this.t;
    this.x += nx * depth;
    this.z += nz * depth;
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      this.vx -= vn * (1 + t.restitution) * nx;
      this.vz -= vn * (1 + t.restitution) * nz;
    }
    if (relSpeed >= t.bumpMinSpeed) this.bumpSpeed = Math.max(this.bumpSpeed, relSpeed);
    this.speed = Math.hypot(this.vx, this.vz);
  }

  clearEvents(): void {
    this.bumpSpeed = 0;
    this.boostGiven = 0;
    this.unstuck = false;
  }

  step(input: InputState, dt: number, world: CollisionWorld): void {
    const t = this.t;
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;

    let fx = Math.sin(this.yaw);
    let fz = Math.cos(this.yaw);
    // "Left" of the car as seen from above (x east, z south).
    let lx = fz;
    let lz = -fx;
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * lx + this.vz * lz;
    const vfBefore = vf;
    const vlBefore = vl;

    const m = input.magnitude;
    const hasInput = m > 0.01;
    const brake = input.brake;
    let targetYawRate = 0;
    let targetSpeed = 0;
    let err = 0;

    if (hasInput) {
      const desired = Math.atan2(input.dirX, input.dirZ);
      err = wrapAngle(desired - this.yaw);
      const absErr = Math.abs(err);

      // Reverse when dragging backward while slow; a fast car turns or drifts instead.
      if (!this.reversing && absErr > t.reverseAngle && vf < t.reverseSpeedThreshold) this.reversing = true;
      else if (this.reversing && absErr < Math.PI / 2) this.reversing = false;

      let steerErr: number;
      if (this.reversing) {
        steerErr = wrapAngle(desired - this.yaw - Math.PI);
        targetSpeed = -m * t.reverseSpeedFrac * t.maxSpeed;
      } else {
        steerErr = err;
        const slow = this.drifting ? 0 : t.turnSlowdown * (absErr / Math.PI);
        targetSpeed = m * t.maxSpeed * (1 - slow);

        const absVf = Math.abs(vf);
        if (!this.drifting) {
          const handbrakeDrift = brake && absErr > t.handbrakeTurnAngle && absVf > t.handbrakeDriftMinSpeedFrac * t.maxSpeed;
          const autoDrift = m > 0.5 && absErr > t.driftEnterAngle && absVf > t.driftMinSpeedFrac * t.maxSpeed;
          if (handbrakeDrift || autoDrift) {
            this.drifting = true;
            this.driftTime = 0;
            this.driftUsedHandbrake = handbrakeDrift;
          }
        }
      }

      const speedFactor = Math.max(t.minSteerFactor * m, clamp01(Math.abs(vf) / t.steerFullSpeed));
      const maxRate =
        lerp(t.yawRateLowSpeed, t.yawRateTopSpeed, clamp01(Math.abs(vf) / t.maxSpeed)) *
        (this.drifting ? t.driftYawBoost : 1);
      targetYawRate = clamp(steerErr * t.steerGain, -maxRate, maxRate) * speedFactor;
    } else {
      this.reversing = false;
    }

    // --- Drift lifetime and boost ---
    if (this.drifting) {
      this.driftTime += dt;
      if (brake) this.driftUsedHandbrake = true;
      const absErr = Math.abs(err);
      const keep =
        hasInput &&
        !this.reversing &&
        Math.abs(vf) > t.driftMinSpeedFrac * t.maxSpeed * 0.4 &&
        (absErr > t.driftExitAngle || (brake && absErr > 0.1));
      if (!keep) {
        this.drifting = false;
        if (hasInput && !this.reversing && this.driftTime >= t.boostMinDrift) {
          // Fractions of top speed: a drift kicks just as hard at Lv0 as at Lv5, relative to the cab.
          const boost =
            Math.min(this.driftTime * t.boostPerDriftSecondFrac, t.boostMaxFrac) *
            t.maxSpeed *
            (this.driftUsedHandbrake ? t.handbrakeBoostMul : 1);
          vf += boost;
          this.boostGiven = Math.max(this.boostGiven, boost);
        }
        this.driftTime = 0;
      }
    }

    // --- Longitudinal ---
    this.handbrakeStopping = brake && !this.drifting;
    if (this.handbrakeStopping) {
      vf = moveToward(vf, 0, t.handbrakeStopDecel * dt);
    } else if (hasInput) {
      if (vf * targetSpeed < 0 && Math.abs(vf) > 0.5) {
        // Changing direction: brake through zero first.
        vf = moveToward(vf, 0, t.brakeDecel * dt);
      } else {
        vf += (targetSpeed - vf) * (1 - Math.exp(-dt / t.accelTau));
      }
    } else {
      vf = moveToward(vf, 0, t.brakeDecel * dt);
    }

    // --- Grip ---
    const gripTarget = this.drifting ? (brake ? t.handbrakeGrip : t.driftGrip) : t.grip;
    this.grip += (gripTarget - this.grip) * expBlend(t.gripResponse, dt);
    if (!hasInput && !this.drifting) {
      // Letting go also kills the slide quickly, so stopping is crisp.
      vl = moveToward(vl, 0, t.brakeDecel * dt);
    }
    vl *= Math.exp(-this.grip * dt);

    // --- Yaw ---
    this.yawRate += (targetYawRate - this.yawRate) * expBlend(t.yawResponse, dt);
    if (Math.abs(this.yawRate) < 1e-4 && !hasInput) this.yawRate = 0;
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);

    // Velocity stays in the world frame while the body turns: that difference is the slip.
    this.vx = fx * vf + lx * vl;
    this.vz = fz * vf + lz * vl;
    if (!hasInput && Math.abs(vf) < 0.05 && Math.abs(vl) < 0.05) this.vx = this.vz = 0;

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // --- Collisions: two circles along the body ---
    fx = Math.sin(this.yaw);
    fz = Math.cos(this.yaw);
    lx = fz;
    lz = -fx;
    this.touchingWall = false;
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? 1 : -1;
      const cx = this.x + fx * t.bodyCircleOffset * sign;
      const cz = this.z + fz * t.bodyCircleOffset * sign;
      world.resolveCircle(cx, cz, t.bodyRadius, 'car', this.hit);
      if (!this.hit.hit) continue;
      this.x += this.hit.pushX;
      this.z += this.hit.pushZ;
      this.touchingWall = true;
      this.contactNx = this.hit.nx;
      this.contactNz = this.hit.nz;
      const vn = this.vx * this.hit.nx + this.vz * this.hit.nz;
      if (vn < 0) {
        this.bumpSpeed = Math.max(this.bumpSpeed, -vn);
        // Bounce off the wall, keep most of the speed along it: a soft scrape, never a dead stop.
        const tx = this.vx - vn * this.hit.nx;
        const tz = this.vz - vn * this.hit.nz;
        this.vx = tx * t.wallSlide - vn * t.restitution * this.hit.nx;
        this.vz = tz * t.wallSlide - vn * t.restitution * this.hit.nz;
      }
    }
    if (this.bumpSpeed < t.bumpMinSpeed) this.bumpSpeed = 0;

    // --- Derived state ---
    const newVf = this.vx * fx + this.vz * fz;
    const newVl = this.vx * lx + this.vz * lz;
    this.forwardSpeed = newVf;
    this.lateralSpeed = newVl;
    this.speed = Math.hypot(this.vx, this.vz);
    this.accelForward = (newVf - vfBefore) / dt;
    // Sideways acceleration felt by the body: turning (centripetal) plus slip change.
    this.accelLateral = newVf * this.yawRate + (newVl - vlBefore) / dt;
    this.sliding =
      Math.abs(newVl) > t.slipForEffects || (this.handbrakeStopping && Math.abs(newVf) > t.slipForEffects * 2);

    this.stoppedTime = this.speed < t.stoppedSpeed ? this.stoppedTime + dt : 0;

    // --- DESIGN §10 unstick ---
    if (this.unstick.update(dt, m, this.speed, this.touchingWall, t)) {
      this.vx = this.contactNx * t.unstickNudge;
      this.vz = this.contactNz * t.unstickNudge;
      this.reversing = false;
      this.unstuck = true;
    }
  }
}
