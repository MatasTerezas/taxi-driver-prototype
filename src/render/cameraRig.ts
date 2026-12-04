import type * as THREE from 'three';
import type { CameraTuning } from '../config/camera';
import { smoothDamp, type DampState } from '../core/math';

/**
 * Distance from the focus point at which a perspective camera sees `width` metres horizontally
 * (DESIGN §5 width-fitted framing). Width, not FOV, is held constant, so every phone aspect sees
 * the same width and taller phones simply see more road ahead.
 */
export function distanceForWidth(width: number, vFovDeg: number, aspect: number): number {
  const halfV = (vFovDeg * Math.PI) / 360;
  return width / (2 * Math.tan(halfV) * aspect);
}

export interface CameraTarget {
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Visible width this target wants, m. */
  width: number;
}

/**
 * Fixed-yaw (north-up) follow camera: critically damped follow, velocity look-ahead,
 * speed-based width, trauma shake and a zoom kick (DESIGN §5–6).
 */
export class CameraRig {
  private readonly fx: DampState = { value: 0, velocity: 0 };
  private readonly fz: DampState = { value: 0, velocity: 0 };
  private readonly w: DampState = { value: 14, velocity: 0 };
  private trauma = 0;
  private zoomKick = 0;
  private time = 0;
  private fov = 0;
  /** Camera-to-focus distance after the last update, m. */
  distance = 0;
  private readonly reducedMotion: boolean;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly t: CameraTuning,
  ) {
    this.reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Jumps straight to the target (spawn, reset). */
  snap(target: CameraTarget): void {
    this.fx.value = target.x;
    this.fz.value = target.z;
    this.fx.velocity = this.fz.velocity = 0;
    this.w.value = target.width;
    this.w.velocity = 0;
  }

  /** Adds shake trauma (0–1). */
  shake(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  kickZoom(extraWidth: number): void {
    this.zoomKick = Math.max(this.zoomKick, extraWidth);
  }

  update(target: CameraTarget, dt: number): void {
    const t = this.t;
    this.time += dt;

    let leadX = target.vx * t.lookAheadTime;
    let leadZ = target.vz * t.lookAheadTime;
    const lead = Math.hypot(leadX, leadZ);
    if (lead > t.lookAheadMax) {
      leadX *= t.lookAheadMax / lead;
      leadZ *= t.lookAheadMax / lead;
    }
    smoothDamp(this.fx, target.x + leadX, t.followSmoothTime, dt);
    smoothDamp(this.fz, target.z + leadZ, t.followSmoothTime, dt);
    smoothDamp(this.w, target.width, t.widthSmoothTime, dt);

    this.zoomKick *= Math.exp(-t.zoomKickDecay * dt);
    this.trauma = Math.max(0, this.trauma - t.shakeDecay * dt);
    const s = this.trauma * this.trauma * t.shakeMax;
    const ph = this.time * t.shakeFrequency;
    const shakeX = s * (Math.sin(ph * 1.0) + Math.sin(ph * 1.73 + 1.3)) * 0.5;
    const shakeZ = s * (Math.sin(ph * 1.21 + 0.7) + Math.sin(ph * 1.57 + 2.1)) * 0.5;

    if (this.fov !== t.fovDeg) {
      this.fov = t.fovDeg;
      this.camera.fov = t.fovDeg;
      this.camera.updateProjectionMatrix();
    }
    const dist = distanceForWidth(this.w.value + this.zoomKick, t.fovDeg, this.camera.aspect);
    this.distance = dist;
    const pitch = (t.pitchDeg * Math.PI) / 180;
    const fx = this.fx.value + shakeX;
    const fz = this.fz.value + shakeZ;
    this.camera.position.set(fx, Math.sin(pitch) * dist, fz + Math.cos(pitch) * dist);
    this.camera.lookAt(fx, 0, fz);
  }

  /** Current visible width (for debug). */
  get width(): number {
    return this.w.value + this.zoomKick;
  }
}
