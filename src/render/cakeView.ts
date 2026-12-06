import * as THREE from 'three';
import { palette } from '../config/render';
import type { cakeTuning } from '../config/ui';
import { clamp, lerp } from '../core/math';
import type { Car } from '../game/car';

/**
 * O6 cargo (DESIGN §9 "the wobbling cake box"): a pastel cake box riding on the cab while the careful
 * passenger is aboard. A damped spring on tilt and slide, driven by the same signals as the tip rule
 * (braking, sideways acceleration, bumps): gentle driving sways it, rough driving jolts it, and a lost slice
 * makes it hop. One small group, no physics. (Greybox stand-in for the Blender prop.)
 */
export class CakeView {
  readonly root = new THREE.Group();
  private readonly box = new THREE.Group();
  /** Spring state: tilt about the cab's right (pitch) and forward (roll) axes, and the hop. */
  private pitch = 0;
  private pitchV = 0;
  private roll = 0;
  private rollV = 0;
  private hop = 0;
  private hopV = 0;

  constructor(private readonly t: typeof cakeTuning) {
    const s = t.size;
    const box = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.7, s), new THREE.MeshLambertMaterial({ color: palette.cakeBox }));
    box.position.y = s * 0.35;
    const ribbonMat = new THREE.MeshLambertMaterial({ color: palette.cakeRibbon });
    const r1 = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.72, s * 0.16), ribbonMat);
    r1.position.y = s * 0.35;
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.16, s * 0.72, s * 1.02), ribbonMat);
    r2.position.y = s * 0.35;
    const bow = new THREE.Mesh(new THREE.SphereGeometry(s * 0.16, 8, 6), ribbonMat);
    bow.position.y = s * 0.74;
    this.box.add(box, r1, r2, bow);
    this.root.add(this.box);
    this.root.visible = false;
  }

  /** A slice was lost: a visible hop. */
  jolt(): void {
    this.hopV = this.t.hopSpeed;
    this.pitchV += this.t.joltKick * (Math.random() - 0.5);
    this.rollV += this.t.joltKick * (Math.random() - 0.5);
  }

  update(visible: boolean, car: Car, alpha: number, frameDt: number): void {
    if (this.root.visible !== visible) this.root.visible = visible;
    if (!visible) return;
    const t = this.t;
    const dt = Math.min(frameDt, 1 / 30);
    // Inertia: braking tips it forward, a turn tips it outward, both scaled down and clamped.
    const wantPitch = clamp(-car.accelForward * t.tiltPerAccel, -t.maxTilt, t.maxTilt);
    const wantRoll = clamp(car.accelLateral * t.tiltPerAccel, -t.maxTilt, t.maxTilt);
    this.pitchV += ((wantPitch - this.pitch) * t.stiffness - this.pitchV * t.damping) * dt;
    this.rollV += ((wantRoll - this.roll) * t.stiffness - this.rollV * t.damping) * dt;
    this.pitch += this.pitchV * dt;
    this.roll += this.rollV * dt;
    this.hopV -= t.gravity * dt;
    this.hop = Math.max(0, this.hop + this.hopV * dt);
    if (this.hop === 0 && this.hopV < 0) this.hopV = 0;

    const x = lerp(car.prevX, car.x, alpha);
    const z = lerp(car.prevZ, car.z, alpha);
    const yaw = car.yaw;
    this.root.position.set(x - Math.sin(yaw) * t.back, t.height + this.hop, z - Math.cos(yaw) * t.back);
    this.root.rotation.set(0, yaw, 0);
    this.box.rotation.set(this.pitch, 0, -this.roll);
  }
}
