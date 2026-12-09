import * as THREE from 'three';
import { heroArt, type HeroPiece } from '../config/heroArt';
import { palette } from '../config/render';
import { lerp } from '../core/math';
import type { Traffic } from '../game/traffic';
import { paletteMaterial } from './paletteMaterial';

/**
 * Light traffic (DESIGN §9 O6): pastel cars plus blob shadows. With hero.glb (phase 9, B4) three Blender cars
 * (hatchback, sedan, van), one InstancedMesh each, tinted per car; without it the greybox body + roof. Hidden
 * cars get a zero matrix; ~4 draw calls for the whole pool.
 */
export class TrafficView {
  readonly root = new THREE.Group();
  private readonly body: THREE.InstancedMesh;
  private readonly roof: THREE.InstancedMesh;
  private readonly shadow: THREE.InstancedMesh;
  private readonly colors: THREE.Color[] = palette.traffic.map((c) => new THREE.Color(c));
  private readonly m = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Blender cars, one mesh per model; empty while the placeholder is used. */
  private models: THREE.InstancedMesh[] = [];
  /** Every instanced mesh, uploaded each frame. */
  private readonly all: THREE.InstancedMesh[] = [];

  constructor(
    private readonly n: number,
    shadowMap: THREE.Texture,
  ) {
    const bodyGeo = new THREE.BoxGeometry(1.9, 0.85, 4.1);
    bodyGeo.translate(0, 0.72, 0);
    this.body = this.instanced(bodyGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    const roofGeo = new THREE.BoxGeometry(1.6, 0.6, 2.1);
    roofGeo.translate(0, 1.42, -0.25);
    this.roof = this.instanced(roofGeo, new THREE.MeshLambertMaterial({ color: palette.trafficRoof }));
    const shadowGeo = new THREE.PlaneGeometry(2.6, 5);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadow = this.instanced(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: palette.shadow, alphaMap: shadowMap, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    this.shadow.renderOrder = 1;
    for (let i = 0; i < n; i++) this.body.setColorAt(i, this.colors[0] ?? new THREE.Color());
  }

  /** Swaps the boxes for the Blender cars (hero.glb). False keeps the placeholder. */
  useModel(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): boolean {
    const geos = heroArt.cars.map((name) => pieces.get(name));
    if (geos.some((g) => !g)) return false;
    const mat = paletteMaterial();
    this.models = geos.map((g) => this.instanced(g ?? new THREE.BufferGeometry(), mat));
    for (const m of this.models) for (let i = 0; i < this.n; i++) m.setColorAt(i, this.colors[0] ?? new THREE.Color());
    this.body.visible = false;
    this.roof.visible = false;
    return true;
  }

  update(t: Traffic, alpha: number): void {
    const k = this.models.length;
    for (let i = 0; i < this.n; i++) {
      const c = t.cars[i];
      if (!c?.active) {
        this.body.setMatrixAt(i, this.zero);
        this.roof.setMatrixAt(i, this.zero);
        this.shadow.setMatrixAt(i, this.zero);
        for (const m of this.models) m.setMatrixAt(i, this.zero);
        continue;
      }
      // Yaw interpolated the short way round.
      let dy = c.yaw - c.prevYaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      this.pos.set(lerp(c.prevX, c.x, alpha), 0, lerp(c.prevZ, c.z, alpha));
      this.q.setFromAxisAngle(this.up, c.prevYaw + dy * alpha);
      this.m.compose(this.pos, this.q, this.one);
      const color = this.colors[Math.floor(c.look * this.colors.length) % this.colors.length] ?? this.colors[0]!;
      if (k > 0) {
        // The model from a second digit of `look`, so colour and shape vary independently.
        const pick = Math.floor(c.look * this.colors.length * k) % k;
        for (let j = 0; j < k; j++) this.models[j]?.setMatrixAt(i, j === pick ? this.m : this.zero);
        this.models[pick]?.setColorAt(i, color);
      } else {
        this.body.setMatrixAt(i, this.m);
        this.roof.setMatrixAt(i, this.m);
        this.body.setColorAt(i, color);
      }
      this.pos.y = 0.04;
      this.shadow.setMatrixAt(i, this.m.compose(this.pos, this.q, this.one));
    }
    for (const mesh of this.all) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < this.n; i++) mesh.setMatrixAt(i, this.zero);
    this.root.add(mesh);
    this.all.push(mesh);
    return mesh;
  }
}
