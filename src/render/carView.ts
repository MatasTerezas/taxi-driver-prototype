import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarTuning } from '../config/car';
import { palette } from '../config/render';
import { clamp, lerp, lerpAngle } from '../core/math';
import type { Car } from '../game/car';
import { makeBlobShadow } from './blobShadow';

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

const SPRING_MAX_DT = 1 / 120;

/** Name of the cab's one repaintable material (DESIGN §13): the Blender cab must use the same name. */
export const PAINT_MATERIAL_NAME = 'Paint';

/**
 * Placeholder cab (greybox) with visual-only body motion (DESIGN §6.2): it leans in
 * turns, squats on throttle and dives on braking. The simulation never sees these springs.
 * Body panels use one material slot named "Paint" whose colour the shop sets (DESIGN §7, §13);
 * everything else keeps the shared vertex-colour material.
 */
export class CarView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly frontWheels: THREE.Mesh[] = [];
  private readonly brakeLights: THREE.Mesh;
  private readonly brakeMat: THREE.MeshBasicMaterial;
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
    this.body.add(new THREE.Mesh(paintGeo, this.paint));
    const bodyGeo = mergeGeometries([
      part(1.7, 0.62, 2.0, 0, 1.31, -0.25, palette.cabCabin),
      part(0.8, 0.32, 0.36, 0, 1.87, -0.25, palette.cabSign),
      part(2.04, 0.18, 0.2, 0, 0.42, 1.9, palette.cabTrim),
      part(2.04, 0.18, 0.2, 0, 0.42, -1.9, palette.cabTrim),
      // Chequer stripe along both sides: reads as "taxi" from above.
      part(2.04, 0.12, 3.0, 0, 0.82, 0, palette.cabTrim),
    ]);
    const bodyMesh = new THREE.Mesh(bodyGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.body.add(bodyMesh);

    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.32, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: palette.cabTrim });
    const rearGeo = mergeGeometries([wheelGeo.clone().translate(0.92, 0.36, -1.25), wheelGeo.clone().translate(-0.92, 0.36, -1.25)]);
    this.root.add(new THREE.Mesh(rearGeo, wheelMat));
    for (const side of [1, -1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(0.92 * side, 0.36, 1.25);
      // Steer about Y, then spin about the steered axle.
      w.rotation.order = 'YXZ';
      this.frontWheels.push(w);
      this.root.add(w);
    }

    const lightGeo = mergeGeometries([
      new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(0.7, 0.75, -1.92),
      new THREE.BoxGeometry(0.4, 0.16, 0.06).translate(-0.7, 0.75, -1.92),
    ]);
    this.brakeMat = new THREE.MeshBasicMaterial({ color: 0x8a2a2a });
    this.brakeLights = new THREE.Mesh(lightGeo, this.brakeMat);
    this.body.add(this.brakeLights);

    this.root.add(this.body);
    this.root.add(makeBlobShadow(2.8, 4.8, 0.45));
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
    this.body.rotation.z = this.roll.value;
    this.body.rotation.x = this.pitch.value;

    if (this.pulseLeft > 0) {
      this.pulseLeft = Math.max(0, this.pulseLeft - frameDt);
      const k = 1 - this.pulseLeft / this.pulseTime;
      // Swell, then a damped wobble back to 1.
      const s = 1 + this.pulseScale * Math.sin(k * Math.PI * 3) * (1 - k);
      this.body.scale.set(s, 2 - s, s);
    }

    const steer = clamp(car.yawRate * t.wheelSteerPerYawRate * Math.sign(car.forwardSpeed || 1), -t.wheelSteerMax, t.wheelSteerMax);
    this.wheelSpin += (car.forwardSpeed / 0.36) * frameDt;
    for (const w of this.frontWheels) {
      w.rotation.y = steer;
      w.rotation.x = this.wheelSpin;
    }

    const braking = car.handbrakeStopping || (car.speed > 0.5 && car.accelForward * Math.sign(car.forwardSpeed) < -8);
    if (braking !== this.brakeOn) {
      this.brakeOn = braking;
      this.brakeMat.color.setHex(braking ? 0xff3b30 : 0x8a2a2a);
    }
  }
}

function stepSpring(s: Spring, target: number, k: number, d: number, dt: number): void {
  s.velocity += ((target - s.value) * k - s.velocity * d) * dt;
  s.value += s.velocity * dt;
}
