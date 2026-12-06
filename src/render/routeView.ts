import * as THREE from 'three';
import { palette } from '../config/render';
import type { RidesTuning } from '../config/rides';
import type { RideViewTuning } from '../config/ui';
import type { RideSystem } from '../game/rides';
import type { RoadGraph } from '../world/roadGraph';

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

/**
 * R2 route guidance (DESIGN §4): chevrons along the road path to the destination, scrolling toward it,
 * plus the glowing drop-off zone and a light column visible from afar. One draw call each.
 * Chevrons are anchored to the destination end, so they stay put on the road as the cab moves.
 */
export class RouteView {
  readonly root = new THREE.Group();
  private readonly chevrons: THREE.InstancedMesh;
  private readonly zone: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly uniforms = { uTime: { value: 0 }, uColor: { value: new THREE.Color(palette.dropZone) } };
  /** Polyline x/z pairs: cab, tile centres, zone centre. */
  private readonly pts: Float32Array;
  private time = 0;
  /** Chevrons stop at the zone rim; inside, the glowing disc is the guide. */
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

    const zoneGeo = new THREE.PlaneGeometry(rides.dropRadius * 2, rides.dropRadius * 2);
    zoneGeo.rotateX(-Math.PI / 2);
    this.zone = new THREE.Mesh(
      zoneGeo,
      new THREE.ShaderMaterial({
        vertexShader: zoneVertex,
        fragmentShader: zoneFragment,
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.zone.position.y = 0.07;
    this.zone.renderOrder = 2;

    // Thin column: marks the spot from afar without hiding the cab parked in the zone.
    const beamGeo = new THREE.CylinderGeometry(rides.dropRadius * 0.22, rides.dropRadius * 0.3, t.beaconHeight, 16, 1, true);
    beamGeo.translate(0, t.beaconHeight / 2, 0);
    this.beam = new THREE.Mesh(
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
    this.beam.renderOrder = 3;
    this.root.add(this.chevrons, this.zone, this.beam);
    this.root.visible = false;
  }

  update(r: RideSystem, cabX: number, cabZ: number, frameDt: number): void {
    const dest = r.destSpot;
    const visible = r.phase === 'riding' && dest !== undefined;
    if (this.root.visible !== visible) this.root.visible = visible;
    if (!visible || !dest) return;
    this.time += frameDt;
    this.uniforms.uTime.value = this.time;
    const s = r.plan.dropScale;
    if (this.zone.scale.x !== s) this.zone.scale.set(s, 1, s);
    this.zone.position.x = this.beam.position.x = dest.zoneX;
    this.zone.position.z = this.beam.position.z = dest.zoneZ;

    // Polyline: cab → centres of the route tiles after the cab's own → zone centre.
    const g = this.graph.grid;
    const pts = this.pts;
    let n = 0;
    pts[n++] = cabX;
    pts[n++] = cabZ;
    for (let i = 1; i < r.routeCount; i++) {
      const tile = r.routeTiles[i] ?? 0;
      pts[n++] = g.centerX(this.graph.colOf(tile));
      pts[n++] = g.centerZ(this.graph.rowOf(tile));
    }
    pts[n++] = dest.zoneX;
    pts[n++] = dest.zoneZ;
    const count = n / 2;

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
