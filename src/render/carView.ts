import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarTuning } from '../config/car';
import { palette } from '../config/render';
import { clamp, lerp, lerpAngle } from '../core/math';
import type { Car } from '../game/car';
import { makeBlobShadow } from './blobShadow';
import type { CabParts } from './cabModel';

/** Builds a box part with a flat vertex colour, positioned in cab-local space (forward = +z). */
function part(sx: number, sy: number, sz: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** One axis of a damped spring for the body's lean and pitch. */
interface Spring {
  value: number;
  velocity: number;
}

/** A wheel in the body's frame: its mesh and its rest axle position. */
interface Wheel {
  mesh: THREE.Object3D;
  x: number;
  /** Axle height at rest = wheel radius (the tyre touches the ground). */
  y: number;
  z: number;
  front: boolean;
}

const SPRING_MAX_DT = 1 / 120;

/** Name of the cab's one repaintable material (DESIGN §13): the Blender cab must use the same name. */
export const PAINT_MATERIAL_NAME = 'Paint';

/**
 * The cab with visual-only body motion (DESIGN §6.2): it leans in turns, squats on throttle and
 * dives on braking. The simulation never sees these springs. The wheels ride in the body's frame with a
 * visual suspension, so roll, pitch and the purchase pulse can never push a wheel through the body
 * (see `placeWheels`). It starts as a greybox placeholder
 * (instant, no download) and swaps to the Blender model once `useModel` gets it (DESIGN §13);
 * if that never happens the placeholder simply stays. Body panels use one material named "Paint"
 * whose colour the shop sets (DESIGN §7, §13); everything else shares one vertex-colour material.
 */
export class CarView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  /** All four wheels roll; the front pair also steers. Children of `body`. */
  private wheels: Wheel[] = [];
  private wheelRadius = 0.36;
  /** Largest |x| and |z| of the axles, for the roll/pitch budget. */
  private wheelHalfTrack = 0.92;
  private wheelHalfBase = 1.25;
  /** ?debug: hold the body at a fixed roll and pitch (wheel-clipping checks). */
  private poseOverride: { roll: number; pitch: number } | null = null;
  /** Placeholder meshes, removed when the model arrives. */
  private readonly placeholder: THREE.Mesh[] = [];
  private readonly brakeMat: THREE.MeshBasicMaterial;
  private readonly palette = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly roll: Spring = { value: 0, velocity: 0 };
  private readonly pitch: Spring = { value: 0, velocity: 0 };
  private readonly paint: THREE.MeshLambertMaterial;
  private wheelSpin = 0;
  private brakeOn = false;
  private pulseLeft = 0;
  private pulseTime = 1;
  private pulseScale = 0;

  constructor(private readonly t: CarTuning) {
    // Paint slot: white vertex colour, so the material colour alone sets the shade.
    const paintGeo = mergeGeometries([part(2.0, 0.7, 3.8, 0, 0.65, 0, 0xffffff), part(1.76, 0.1, 2.08, 0, 1.66, -0.25, 0xffffff)]);
    this.paint = new THREE.MeshLambertMaterial({ name: PAINT_MATERIAL_NAME, color: palette.cabBody });
    this.addPlaceholder(this.body, new THREE.Mesh(paintGeo, this.paint));
    const bodyGeo = mergeGeometries([
      part(1.7, 0.62, 2.0, 0, 1.31, -0.25, palette.cabCabin),
      part(0.8, 0.32, 0.36, 0, 1.87, -0.25, palette.cabSign),
      part(2.04, 0.18, 0.2, 0, 0.42, 1.9, palette.cabTrim),
      part(2.04, 0.18, 0.2, 0, 0.42, -1.9, palette.cabTrim),
      // Chequer stripe along both sides: reads as "taxi" from above.
      part(2.04, 0.12, 3.0, 0, 0.82, 0, palette.cabTrim),
    ]);
    this.addPlaceholder(this.body, new THREE.Mesh(bodyGeo, this.palette));

    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.32, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: palette.cabTrim });
    for (const z of [1.25, -1.25]) {
      for (const side of [1, -1]) {
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        this.addWheel(w, 0.92 * side, 0.36, z, z > 0);
        this.placeholder.push(w);
      }
    }

    const lightGeo = mergeGeometries([
      new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(0.7, 0.75, -1.92),
      new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(-0.7, 0.75, -1.92),
    ]);
    this.brakeMat = new THREE.MeshBasicMaterial({ color: 0x8a2a2a });
    this.addPlaceholder(this.body, new THREE.Mesh(lightGeo, this.brakeMat));

    this.root.add(this.body);
    this.root.add(makeBlobShadow(2.8, 4.8, 0.45));
  }

  private addPlaceholder(parent: THREE.Object3D, mesh: THREE.Mesh): void {
    this.placeholder.push(mesh);
    parent.add(mesh);
  }

  private addWheel(mesh: THREE.Object3D, x: number, y: number, z: number, front: boolean): void {
    mesh.position.set(x, y, z);
    // Steer about Y, then spin about the steered axle.
    mesh.rotation.order = 'YXZ';
    this.body.add(mesh);
    this.wheels.push({ mesh, x, y, z, front });
    this.wheelHalfTrack = 0;
    this.wheelHalfBase = 0;
    for (const w of this.wheels) {
      this.wheelHalfTrack = Math.max(this.wheelHalfTrack, Math.abs(w.x));
      this.wheelHalfBase = Math.max(this.wheelHalfBase, Math.abs(w.z));
    }
  }

  /** ?debug: pin the body at this roll and pitch (rad), or null to follow the springs again. */
  setPoseOverride(pose: { roll: number; pitch: number } | null): void {
    this.poseOverride = pose;
  }

  /**
   * Swaps the placeholder for the Blender cab. Same groups, so springs, the purchase pulse and paint
   * keep working; the paint material instance is reused, so the current colour carries over.
   * Draw calls: body, trim (merged), brake lights, 4 wheels.
   */
  useModel(parts: CabParts): void {
    for (const m of this.placeholder) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.placeholder.length = 0;
    this.body.add(new THREE.Mesh(parts.body, this.paint), new THREE.Mesh(parts.trim, this.palette), new THREE.Mesh(parts.brakeLights, this.brakeMat));
    this.wheels = [];
    for (const w of parts.wheels) this.addWheel(new THREE.Mesh(w.geometry, this.palette), w.x, w.y, w.z, w.front);
    this.wheelRadius = parts.wheelRadius;
  }

  private readonly pose = { roll: 0, pitch: 0, lift: 0 };

  /** Body roll/pitch/lift and per-wheel suspension (see `suspensionPose`). */
  private placeWheels(roll: number, pitch: number): void {
    const p = this.pose;
    suspensionPose(roll, pitch, this.wheelHalfTrack, this.wheelHalfBase, this.wheelRadius, this.t, p);
    this.body.rotation.z = p.roll;
    this.body.rotation.x = p.pitch;
    this.body.position.y = p.lift;
    const t = this.t;
    for (const w of this.wheels) {
      const y = wheelAxleY(w.x, w.z, w.y, p.roll, p.pitch, p.lift);
      // Safety net only: the pose budget already keeps y inside these limits.
      w.mesh.position.y = clamp(y, w.y - t.wheelDroopMax, w.y + t.wheelCompressMax);
    }
  }

  /** Repaints the cab instantly (shop). */
  setPaint(color: number): void {
    this.paint.color.setHex(color);
  }

  /** A short "boing" swell on purchase. */
  pulse(scale: number, time: number): void {
    this.pulseScale = scale;
    this.pulseTime = time;
    this.pulseLeft = time;
  }

  /** Interpolates the sim state and advances the body springs. */
  update(car: Car, alpha: number, frameDt: number): void {
    const t = this.t;
    this.root.position.set(lerp(car.prevX, car.x, alpha), 0, lerp(car.prevZ, car.z, alpha));
    this.root.rotation.y = lerpAngle(car.prevYaw, car.yaw, alpha);

    const rollTarget = clamp(car.accelLateral * t.leanPerAccel, -t.leanMax, t.leanMax);
    const pitchTarget = clamp(-car.accelForward * t.pitchPerAccel, -t.pitchMax, t.pitchMax);
    let remaining = Math.min(frameDt, 0.1);
    while (remaining > 1e-6) {
      const dt = Math.min(SPRING_MAX_DT, remaining);
      stepSpring(this.roll, rollTarget, t.bodySpringStiffness, t.bodySpringDamping, dt);
      stepSpring(this.pitch, pitchTarget, t.bodySpringStiffness, t.bodySpringDamping, dt);
      remaining -= dt;
    }
    const pose = this.poseOverride;
    this.placeWheels(pose ? pose.roll : this.roll.value, pose ? pose.pitch : this.pitch.value);

    if (this.pulseLeft > 0) {
      this.pulseLeft = Math.max(0, this.pulseLeft - frameDt);
      const k = 1 - this.pulseLeft / this.pulseTime;
      // Swell, then a damped wobble back to 1.
      const s = 1 + this.pulseScale * Math.sin(k * Math.PI * 3) * (1 - k);
      this.body.scale.set(s, 2 - s, s);
    }

    const steer = clamp(car.yawRate * t.wheelSteerPerYawRate * Math.sign(car.forwardSpeed || 1), -t.wheelSteerMax, t.wheelSteerMax);
    this.wheelSpin += (car.forwardSpeed / this.wheelRadius) * frameDt;
    for (const w of this.wheels) {
      w.mesh.rotation.x = this.wheelSpin;
      if (w.front) w.mesh.rotation.y = steer;
    }

    const braking = car.handbrakeStopping || (car.speed > 0.5 && car.accelForward * Math.sign(car.forwardSpeed) < -8);
    if (braking !== this.brakeOn) {
      this.brakeOn = braking;
      this.brakeMat.color.setHex(braking ? 0xff3b30 : 0x8a2a2a);
    }
  }
}

/**
 * Visual suspension, the reason wheels never clip. Rotating the body about its base lowers one side by
 * up to halfTrack·sin(roll) + halfBase·sin(pitch) (~0.26 m at full lean and dive), far more than the
 * ~0.03 m the model leaves above each tyre. So:
 *  1. Roll and pitch together are scaled down if the hanging wheel would need more than `wheelDroopMax`.
 *  2. The body lifts by whatever would push a wheel past `wheelCompressMax`: it leans on its outer wheels.
 *  3. Each wheel, a child of the body, slides along the body's up axis until its tyre touches the ground.
 * The body shell and the wheels move together, so the purchase pulse can't clip either. No allocation.
 */
export function suspensionPose(
  roll: number,
  pitch: number,
  halfTrack: number,
  halfBase: number,
  radius: number,
  t: Pick<CarTuning, 'wheelCompressMax' | 'wheelDroopMax'>,
  out: { roll: number; pitch: number; lift: number },
): void {
  // Worst corner's drop with the body pivoting at ground level; the opposite corner rises as much.
  const reach = halfTrack * Math.abs(Math.sin(roll)) + halfBase * Math.abs(Math.sin(pitch));
  // With lift L = reach − c, the far corner hangs reach + L = 2·reach − c: keep that ≤ droop.
  const budget = (t.wheelDroopMax + t.wheelCompressMax) / 2;
  // 0.98: room for the second-order terms the small-angle estimate above leaves out.
  const k = reach > budget ? (0.98 * budget) / reach : 1;
  const r = (out.roll = roll * k);
  const p = (out.pitch = pitch * k);
  // Exact rise needed at the worst corner with no lift.
  let rise = -Infinity;
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) rise = Math.max(rise, wheelAxleY(sx * halfTrack, sz * halfBase, radius, r, p, 0) - radius);
  }
  // Lifting the body by L lowers every axle (in the body frame) by L / (cos roll · cos pitch).
  out.lift = Math.max(0, (rise - t.wheelCompressMax) * Math.cos(r) * Math.cos(p));
}

/**
 * Axle height in the body frame that puts the tyre on the ground, for a body rolled by `roll` (about z),
 * pitched by `pitch` (about x, three.js XYZ order) and lifted by `lift`. Solves world y of the axle = r.
 */
export function wheelAxleY(x: number, z: number, r: number, roll: number, pitch: number, lift: number): number {
  return ((r - lift + z * Math.sin(pitch)) / Math.cos(pitch) - x * Math.sin(roll)) / Math.cos(roll);
}

function stepSpring(s: Spring, target: number, k: number, d: number, dt: number): void {
  s.velocity += ((target - s.value) * k - s.velocity * d) * dt;
  s.value += s.velocity * dt;
}
