import * as THREE from 'three';
import { ERRANDS, type ErrandId } from '../config/objectives';
import { palette } from '../config/render';
import type { RidesTuning } from '../config/rides';
import type { RideViewTuning } from '../config/ui';
import type { GuideKind } from '../game/objectives';
import type { RideSystem } from '../game/rides';
import { routePolyline, type RouteGuide } from '../game/routeGuide';
import type { RoadGraph } from '../world/roadGraph';
import { signTexture } from './signTexture';

const zoneVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Glowing drop-off disc: a bright rim, a soft fill and a ripple running outward.
const zoneFragment = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uColor;
void main() {
  float r = length(vUv * 2.0 - 1.0);
  if (r > 1.0) discard;
  float rim = smoothstep(0.86, 0.93, r) * smoothstep(1.0, 0.96, r);
  float ripple = smoothstep(0.08, 0.0, abs(r - fract(uTime * 0.6))) * 0.35;
  float fill = 0.18 + 0.06 * sin(uTime * 4.0);
  gl_FragColor = vec4(uColor, max(rim, fill + ripple));
}
`;

// Light column: fades out upward.
const beamFragment = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uColor;
void main() {
  float a = (1.0 - vUv.y) * (1.0 - vUv.y) * (0.2 + 0.05 * sin(uTime * 3.0));
  gl_FragColor = vec4(uColor, a);
}
`;

/** A glowing zone disc plus a light column, in one colour. */
class Beacon {
  readonly root = new THREE.Group();
  readonly zone: THREE.Mesh;
  readonly uniforms: { uTime: { value: number }; uColor: { value: THREE.Color } };

  constructor(radius: number, height: number, color: number) {
    this.uniforms = { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } };
    const zoneGeo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    zoneGeo.rotateX(-Math.PI / 2);
    this.zone = new THREE.Mesh(
      zoneGeo,
      new THREE.ShaderMaterial({ vertexShader: zoneVertex, fragmentShader: zoneFragment, uniforms: this.uniforms, transparent: true, depthWrite: false }),
    );
    this.zone.position.y = 0.07;
    this.zone.renderOrder = 2;
    // Thin column: marks the spot from afar without hiding the cab parked in the zone.
    const beamGeo = new THREE.CylinderGeometry(radius * 0.22, radius * 0.3, height, 16, 1, true);
    beamGeo.translate(0, height / 2, 0);
    const beam = new THREE.Mesh(
      beamGeo,
      new THREE.ShaderMaterial({
        vertexShader: zoneVertex,
        fragmentShader: beamFragment,
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    beam.renderOrder = 3;
    this.root.add(this.zone, beam);
    this.root.visible = false;
  }

  /** Shows it at (x, z) with the zone scaled by `scale`, or hides it. */
  set(visible: boolean, x: number, z: number, scale: number, time: number): void {
    if (this.root.visible !== visible) this.root.visible = visible;
    if (!visible) return;
    this.uniforms.uTime.value = time;
    if (this.zone.scale.x !== scale) this.zone.scale.set(scale, 1, scale);
    this.root.position.x = x;
    this.root.position.z = z;
  }
}

/**
 * R2 route guidance (DESIGN §4): chevrons along the road path to the next target, scrolling toward it, plus
 * glowing beacons: the drop-off (two for a carpool, DESIGN §9 O9) and the next errand stop (its own colour,
 * with a sign such as "💍 Jeweller"; the drop-off shows once the errands are done). Chevrons are anchored to the
 * target end, so they stay put on the road as the cab moves; a carpool hides them while the order is the
 * player's choice.
 */
export class RouteView {
  readonly root = new THREE.Group();
  private readonly chevrons: THREE.InstancedMesh;
  private readonly dest: Beacon;
  private readonly dest2: Beacon;
  private readonly errand: Beacon;
  private readonly errandSign: THREE.Sprite;
  private readonly errandMat: THREE.SpriteMaterial;
  /** One sign texture per errand, built the first time it is shown. */
  private readonly errandTex = new Map<ErrandId, THREE.CanvasTexture>();
  private errandShown: ErrandId | null = null;
  private time = 0;
  private readonly pts: Float32Array;
  private readonly endClear: number;
  private readonly m = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly scl = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly graph: RoadGraph,
    rides: RidesTuning,
    private readonly t: RideViewTuning,
  ) {
    this.pts = new Float32Array((graph.size + 2) * 2);
    this.endClear = rides.dropRadius;

    const s = t.chevronSize;
    const shape = new THREE.Shape();
    shape.moveTo(0, s * 0.45);
    shape.lineTo(s * 0.5, -s * 0.15);
    shape.lineTo(s * 0.28, -s * 0.15);
    shape.lineTo(0, s * 0.15);
    shape.lineTo(-s * 0.28, -s * 0.15);
    shape.lineTo(-s * 0.5, -s * 0.15);
    shape.closePath();
    const chevGeo = new THREE.ShapeGeometry(shape);
    // Lie flat: shape +y becomes world +z (the chevron's forward). Drawn double-sided.
    chevGeo.rotateX(Math.PI / 2);
    this.chevrons = new THREE.InstancedMesh(
      chevGeo,
      new THREE.MeshBasicMaterial({ color: palette.route, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
      t.chevronPool,
    );
    this.chevrons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chevrons.frustumCulled = false;
    this.chevrons.renderOrder = 2;
    this.chevrons.count = 0;

    this.dest = new Beacon(rides.dropRadius, t.beaconHeight, palette.dropZone);
    this.dest2 = new Beacon(rides.dropRadius, t.beaconHeight, palette.dropZone);
    this.errand = new Beacon(rides.dropRadius, t.beaconHeight, palette.errand);
    this.errandMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false });
    this.errandSign = new THREE.Sprite(this.errandMat);
    this.errandSign.scale.set(t.errandSignWidth, t.errandSignHeight, 1);
    this.errandSign.position.y = t.errandSignElevation;
    this.errandSign.renderOrder = 6;
    this.errand.root.add(this.errandSign);
    this.root.add(this.chevrons, this.dest.root, this.dest2.root, this.errand.root);
    this.root.visible = false;
  }

  /**
   * The ride's route while a passenger rides; otherwise the objective step's guide (phase 8: the park kerb, the
   * test-drive gate, the garage pad, the waiting passenger), with a zone where the player should stop.
   */
  update(r: RideSystem, step: RouteGuide, stepKind: GuideKind, cabX: number, cabZ: number, frameDt: number): void {
    const dest = r.destSpot;
    const riding = r.phase === 'riding' && dest !== undefined;
    const stepOn = !riding && step.active;
    const visible = riding || stepOn;
    if (this.root.visible !== visible) this.root.visible = visible;
    if (!visible) return;
    this.time += frameDt;
    if (!riding || !dest) {
      // Gate and passenger have their own markers (the gate arch, the hail bubble): a zone only where to stop.
      const zone = stepKind === 'park' || stepKind === 'garage';
      this.errand.set(false, 0, 0, 1, this.time);
      this.dest2.set(false, 0, 0, 1, this.time);
      this.dest.set(zone, step.endX, step.endZ, 1, this.time);
      this.placeChevrons(step, cabX, cabZ);
      return;
    }
    const errand = r.nextErrand;
    const id = r.nextErrandId;
    const s = r.plan.dropScale;
    this.errand.set(errand !== undefined, errand?.zoneX ?? 0, errand?.zoneZ ?? 0, 1, this.time);
    if (id !== this.errandShown && id) {
      let tex = this.errandTex.get(id);
      if (!tex) {
        tex = signTexture(`${ERRANDS[id].icon} ${ERRANDS[id].name}`, palette.errand);
        this.errandTex.set(id, tex);
      }
      this.errandMat.map = tex;
      this.errandMat.needsUpdate = true;
    }
    this.errandShown = id;
    this.dest.set(!errand, dest.zoneX, dest.zoneZ, s, this.time);
    const d2 = r.dest2Spot;
    this.dest2.set(!errand && d2 !== undefined, d2?.zoneX ?? 0, d2?.zoneZ ?? 0, s, this.time);
    if (!r.guide) {
      this.chevrons.count = 0;
      return;
    }
    this.placeChevrons(r.route, cabX, cabZ);
  }

  /** Chevrons along the guide's polyline (cab → route tile centres → its end), anchored to the end. */
  private placeChevrons(guide: RouteGuide, cabX: number, cabZ: number): void {
    const pts = this.pts;
    const count = routePolyline(this.graph, guide, cabX, cabZ, pts);

    let total = 0;
    for (let i = 1; i < count; i++) total += Math.hypot((pts[i * 2] ?? 0) - (pts[i * 2 - 2] ?? 0), (pts[i * 2 + 1] ?? 0) - (pts[i * 2 - 1] ?? 0));

    // Chevron k sits u = k·spacing + phase before the end; phase shrinks over time, so they flow to the end.
    const t = this.t;
    const spacing = t.chevronSpacing;
    const phase = spacing - ((this.time * t.chevronScrollSpeed) % spacing) + this.endClear;
    const kMax = Math.min(t.chevronPool - 1, Math.floor((total - t.chevronCarClear - phase) / spacing));
    let placed = 0;
    let seg = 1;
    let segStart = 0;
    let segLen = count > 1 ? Math.hypot((pts[2] ?? 0) - (pts[0] ?? 0), (pts[3] ?? 0) - (pts[1] ?? 0)) : 0;
    for (let k = kMax; k >= 0; k--) {
      const s = total - (k * spacing + phase);
      while (seg < count - 1 && s > segStart + segLen) {
        segStart += segLen;
        seg++;
        segLen = Math.hypot((pts[seg * 2] ?? 0) - (pts[seg * 2 - 2] ?? 0), (pts[seg * 2 + 1] ?? 0) - (pts[seg * 2 - 1] ?? 0));
      }
      if (segLen < 1e-4) continue;
      const ax = pts[seg * 2 - 2] ?? 0;
      const az = pts[seg * 2 - 1] ?? 0;
      const dx = ((pts[seg * 2] ?? 0) - ax) / segLen;
      const dz = ((pts[seg * 2 + 1] ?? 0) - az) / segLen;
      const along = s - segStart;
      this.pos.set(ax + dx * along, 0.08, az + dz * along);
      this.q.setFromAxisAngle(this.up, Math.atan2(dx, dz));
      this.m.compose(this.pos, this.q, this.scl);
      this.chevrons.setMatrixAt(placed++, this.m);
    }
    this.chevrons.count = placed;
    this.chevrons.instanceMatrix.needsUpdate = true;
  }
}
