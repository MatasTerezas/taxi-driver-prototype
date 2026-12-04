import * as THREE from 'three';
import type { JuiceTuning } from '../config/juice';
import { palette } from '../config/render';

/**
 * Pooled smoke puffs (DESIGN §6.3, §12): fixed typed arrays, one InstancedMesh.
 * Puffs grow then shrink instead of fading, so no per-instance alpha is needed.
 */
export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private next = 0;
  private emitTimer = 0;
  private readonly m = new THREE.Matrix4();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly t: JuiceTuning) {
    const n = t.smokePool;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.age = new Float32Array(n).fill(1);
    this.life = new Float32Array(n).fill(1);
    this.size = new Float32Array(n);
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshLambertMaterial({ color: palette.smoke, flatShading: true }),
      n,
    );
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.hidden);
  }

  spawn(x: number, z: number, vx: number, vz: number, sizeMul = 1): void {
    const i = this.next;
    this.next = (this.next + 1) % this.t.smokePool;
    this.px[i] = x + (Math.random() - 0.5) * 0.3;
    this.py[i] = 0.3;
    this.pz[i] = z + (Math.random() - 0.5) * 0.3;
    this.vx[i] = vx + (Math.random() - 0.5) * 1.2;
    this.vy[i] = this.t.smokeRise * (0.6 + Math.random() * 0.8);
    this.vz[i] = vz + (Math.random() - 0.5) * 1.2;
    this.age[i] = 0;
    this.life[i] = this.t.smokeLife * (0.7 + Math.random() * 0.6);
    this.size[i] = this.t.smokeSize * sizeMul * (0.7 + Math.random() * 0.6);
  }

  /** A ring of puffs (bumps, drift boost). */
  burst(x: number, z: number, strength: number): void {
    const n = this.t.burstCount;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      this.spawn(x, z, Math.sin(a) * 2.5 * strength, Math.cos(a) * 2.5 * strength, 0.9);
    }
  }

  /** Emits behind the rear wheels while sliding, then advances every puff. */
  update(dt: number, sliding: boolean, carX: number, carZ: number, yaw: number, carVx: number, carVz: number): void {
    const t = this.t;
    if (sliding) {
      this.emitTimer -= dt;
      if (this.emitTimer <= 0) {
        this.emitTimer = t.smokeInterval;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        for (let side = 1; side >= -1; side -= 2) {
          const wx = carX + fz * t.rearWheelX * side + fx * t.rearWheelZ;
          const wz = carZ - fx * t.rearWheelX * side + fz * t.rearWheelZ;
          this.spawn(wx, wz, carVx * 0.2, carVz * 0.2);
        }
      }
    }
    const n = t.smokePool;
    const drag = Math.exp(-3 * dt);
    for (let i = 0; i < n; i++) {
      const life = this.life[i];
      let age = this.age[i];
      if (age >= life) continue;
      age += dt;
      this.age[i] = age;
      if (age >= life) {
        this.mesh.setMatrixAt(i, this.hidden);
        continue;
      }
      this.vx[i] *= drag;
      this.vz[i] *= drag;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      const s = this.size[i] * Math.sin((Math.PI * age) / life);
      this.m.makeScale(s, s, s);
      this.m.setPosition(this.px[i], this.py[i], this.pz[i]);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
