import * as THREE from 'three';
import type { JuiceTuning } from '../config/juice';
import { palette } from '../config/render';

/** One wheel's emitter state. */
interface Track {
  active: boolean;
  x: number;
  z: number;
}

/**
 * Pooled skid marks (DESIGN §6.3): a ring buffer of flat quads in one InstancedMesh.
 * The oldest segment is reused first, so memory and draw calls stay fixed.
 */
export class TireMarks {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private used = 0;
  private readonly tracks: Track[] = [
    { active: false, x: 0, z: 0 },
    { active: false, x: 0, z: 0 },
  ];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly t: JuiceTuning) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: palette.tireMark,
      transparent: true,
      opacity: t.tireMarkOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, t.tireMarkPool);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Feeds the rear-wheel positions; lays segments while `sliding`. */
  update(sliding: boolean, carX: number, carZ: number, yaw: number): void {
    const t = this.t;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const lx = fz;
    const lz = -fx;
    let changed = false;
    for (let i = 0; i < 2; i++) {
      const track = this.tracks[i];
      if (!track) continue;
      const side = i === 0 ? 1 : -1;
      const wx = carX + lx * t.rearWheelX * side + fx * t.rearWheelZ;
      const wz = carZ + lz * t.rearWheelX * side + fz * t.rearWheelZ;
      if (!sliding) {
        track.active = false;
        continue;
      }
      if (!track.active) {
        track.active = true;
        track.x = wx;
        track.z = wz;
        continue;
      }
      const dx = wx - track.x;
      const dz = wz - track.z;
      const len = Math.hypot(dx, dz);
      if (len < t.tireMarkStep) continue;
      this.pos.set((wx + track.x) / 2, 0.03, (wz + track.z) / 2);
      this.q.setFromAxisAngle(this.up, Math.atan2(dx, dz));
      this.scl.set(t.tireMarkWidth, 1, len + 0.05);
      this.m.compose(this.pos, this.q, this.scl);
      this.mesh.setMatrixAt(this.next, this.m);
      this.next = (this.next + 1) % t.tireMarkPool;
      this.used = Math.min(this.used + 1, t.tireMarkPool);
      track.x = wx;
      track.z = wz;
      changed = true;
    }
    if (changed) {
      this.mesh.count = this.used;
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
