import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heroArt, type HeroPiece } from '../config/heroArt';
import type { ErrandId } from '../config/objectives';
import { newPlacement, placeLandmarks, roofTile, storefront, type PropPlacement, type RoofSpot } from '../world/landmarks';
import type { CurbSpot } from '../world/roadGraph';
import type { TownGrid } from '../world/townGrid';
import { paletteMaterial } from './paletteMaterial';

const LM = heroArt.landmarks;

/**
 * B3 landmarks (phase 9): the static ones (bakery front, park fountain and benches, harbour piers, boats, crates,
 * lamps) merged into one mesh, one draw call; and the storefront of the next errand stop (awning in the shop's
 * colour + its icon prop), popping in when the stop becomes the next errand (two draw calls while shown).
 */
export class LandmarkView {
  readonly root = new THREE.Group();
  private readonly awning: THREE.InstancedMesh;
  private readonly props = new Map<ErrandId, THREE.Mesh>();
  private readonly tint = new THREE.Color();
  private shown: ErrandId | null = null;
  private shownSpot: CurbSpot | null = null;
  private pop = 0;
  private readonly a = newPlacement(LM.awning);
  private readonly p = newPlacement(LM.awning);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly roof: RoofSpot = { x: 0, z: 0, top: 0 };
  /** Roof heights from the kit town (A2), set once it is built; null keeps every prop on the sidewalk. */
  private roofTop: ((col: number, row: number) => number) | null = null;

  /** Null if the awning is missing (no landmarks; the town stays as it was). */
  static create(grid: TownGrid, spots: readonly CurbSpot[], pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): LandmarkView | null {
    if (!pieces.has(LM.awning)) return null;
    return new LandmarkView(grid, spots, pieces);
  }

  /** The kit town's roof lookup, for rooftop props on stops whose facade faces away from the camera. */
  useRoofs(roofTop: (col: number, row: number) => number): void {
    this.roofTop = roofTop;
  }

  private constructor(private readonly grid: TownGrid, spots: readonly CurbSpot[], pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>) {
    this.root.name = 'landmarks';
    const mat = paletteMaterial();
    const parts: THREE.BufferGeometry[] = [];
    for (const p of placeLandmarks(grid, spots)) {
      const g = pieces.get(p.piece);
      if (g) parts.push(placed(g, p));
    }
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const g of parts) g.dispose();
    if (merged) this.root.add(new THREE.Mesh(merged, mat));
    else if (parts.length) console.warn('[landmarks] static pieces could not be merged; left out');

    this.awning = new THREE.InstancedMesh(pieces.get(LM.awning), mat, 1);
    this.awning.setColorAt(0, this.tint.setHex(0xffffff));
    this.awning.frustumCulled = false;
    this.awning.visible = false;
    this.root.add(this.awning);
    for (const id of Object.keys(LM.errands) as ErrandId[]) {
      const g = pieces.get(LM.errands[id].prop);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, mat);
      mesh.visible = false;
      mesh.matrixAutoUpdate = false;
      this.props.set(id, mesh);
      this.root.add(mesh);
    }
  }

  /** `spot` / `id`: the ride's next errand stop (RideSystem.nextErrand / nextErrandId), or none. */
  update(spot: CurbSpot | undefined, id: ErrandId | null, frameDt: number): void {
    const want = spot && id ? id : null;
    if (want !== this.shown || (spot ?? null) !== this.shownSpot) {
      if (this.shown) {
        const old = this.props.get(this.shown);
        if (old) old.visible = false;
      }
      this.shown = want;
      this.shownSpot = spot ?? null;
      this.pop = 0;
      this.awning.visible = want !== null;
      if (want && spot) {
        let roof: RoofSpot | null = null;
        if (this.roofTop) {
          const t = roofTile(this.grid, spot);
          this.roof.x = this.grid.centerX(t.col);
          this.roof.z = this.grid.centerZ(t.row);
          this.roof.top = this.roofTop(t.col, t.row);
          roof = this.roof;
        }
        storefront(spot, this.a, this.p, roof);
        this.awning.setColorAt(0, this.tint.setHex(LM.errands[want].tint));
        if (this.awning.instanceColor) this.awning.instanceColor.needsUpdate = true;
        const prop = this.props.get(want);
        if (prop) prop.visible = true;
      }
    }
    if (!this.shown || this.pop >= 1) return;
    this.pop = Math.min(1, this.pop + frameDt / LM.popTime);
    const s = easeOutBack(this.pop);
    this.compose(this.a, s);
    this.awning.setMatrixAt(0, this.m);
    this.awning.instanceMatrix.needsUpdate = true;
    const prop = this.props.get(this.shown);
    if (prop) {
      this.compose(this.p, s * this.p.scale);
      prop.matrix.copy(this.m);
      prop.matrixWorldNeedsUpdate = true;
    }
  }

  private compose(p: PropPlacement, s: number): void {
    this.pos.set(p.x, p.y, p.z);
    this.q.setFromAxisAngle(this.up, p.yaw);
    this.scl.setScalar(Math.max(1e-3, s));
    this.m.compose(this.pos, this.q, this.scl);
  }
}

/** A copy of `g` at the placement, its tint-key vertices recoloured (static: baked once). */
function placed(g: THREE.BufferGeometry, p: PropPlacement): THREE.BufferGeometry {
  const out = g.clone();
  if (p.tint >= 0) {
    const col = out.getAttribute('color');
    const c = new THREE.Color(p.tint);
    if (col) {
      for (let i = 0; i < col.count; i++) {
        if (col.getX(i) + col.getY(i) + col.getZ(i) >= 2.97) col.setXYZ(i, c.r, c.g, c.b);
      }
    }
  }
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(p.x, p.y, p.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw),
    new THREE.Vector3(p.scale, p.scale, p.scale),
  );
  return out.applyMatrix4(m);
}

function easeOutBack(t: number): number {
  const c = 1.70158;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}
