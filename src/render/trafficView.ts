import * as THREE from 'three';
import { palette } from '../config/render';
import { lerp } from '../core/math';
import type { Traffic } from '../game/traffic';

/**
 * Light traffic (DESIGN §9 O6): greybox placeholder cars, pastel bodies and a roof, plus blob shadows.
 * Three instanced draw calls for the whole pool; hidden cars get a zero matrix.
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

  update(t: Traffic, alpha: number): void {
    for (let i = 0; i < this.n; i++) {
      const c = t.cars[i];
      if (!c?.active) {
        this.body.setMatrixAt(i, this.zero);
        this.roof.setMatrixAt(i, this.zero);
        this.shadow.setMatrixAt(i, this.zero);
        continue;
      }
      // Yaw interpolated the short way round.
      let dy = c.yaw - c.prevYaw;
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      this.pos.set(lerp(c.prevX, c.x, alpha), 0, lerp(c.prevZ, c.z, alpha));
      this.q.setFromAxisAngle(this.up, c.prevYaw + dy * alpha);
      this.m.compose(this.pos, this.q, this.one);
      this.body.setMatrixAt(i, this.m);
      this.roof.setMatrixAt(i, this.m);
      this.pos.y = 0.04;
      this.shadow.setMatrixAt(i, this.m.compose(this.pos, this.q, this.one));
      this.body.setColorAt(i, this.colors[Math.floor(c.look * this.colors.length) % this.colors.length] ?? this.colors[0]!);
    }
    for (const mesh of [this.body, this.roof, this.shadow]) mesh.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < this.n; i++) mesh.setMatrixAt(i, this.zero);
    this.root.add(mesh);
    return mesh;
  }
}
