import * as THREE from 'three';
import { townArt, TOWN_PIECES, type TownPiece } from '../config/townArt';
import type { Placement } from '../world/townDressing';
import type { TownGrid } from '../world/townGrid';
import { paletteMaterial } from './paletteMaterial';
import { buildTownView } from './townView';

/** One kit piece: a GPU-instanced mesh, fed from its placements sorted by sector. */
interface PieceInstances {
  mesh: THREE.InstancedMesh;
  /** All placements' matrices (16 floats each) and tints (3 each), in sector order. */
  mats: Float32Array;
  cols: Float32Array;
  /** start[s] .. start[s + 1] = this piece's instances in sector s. */
  start: Int32Array;
}

/**
 * The town from kit pieces (phase 8, DESIGN §12–13): the base from `buildTownView(grid, true)` plus one
 * InstancedMesh per piece (≈ 18 draw calls for the whole town, whatever its size). Each frame the camera's
 * ground rectangle picks the sectors in view; only when that set changes are their instances copied into the
 * meshes, so triangles drawn stay at what is on screen. No allocation per frame.
 */
export class KitTownView {
  readonly root = new THREE.Group();
  private readonly pieces: PieceInstances[] = [];
  /** Highest roof point per building tile (row * cols + col), m; 0 = no house there. */
  private readonly roofs: Float32Array;
  private readonly sectorsX: number;
  private readonly sectorsZ: number;
  private lastKey = -1;
  private readonly ndc = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(
    private readonly grid: TownGrid,
    geometries: ReadonlyMap<TownPiece, THREE.BufferGeometry>,
    placements: readonly Placement[],
    garageModel = false,
  ) {
    this.root.name = 'kit-town';
    this.root.add(buildTownView(grid, true, garageModel));
    const S = townArt.sectorTiles;
    this.sectorsX = Math.ceil(grid.cols / S);
    this.sectorsZ = Math.ceil(grid.rows / S);
    const sectors = this.sectorsX * this.sectorsZ;
    const material = paletteMaterial();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    this.roofs = new Float32Array(grid.cols * grid.rows);
    const houses: readonly TownPiece[] = townArt.houses;
    for (const pl of placements) {
      const geo = geometries.get(pl.piece);
      if (!geo || !houses.includes(pl.piece)) continue;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const t = grid.rowAt(pl.z) * grid.cols + grid.colAt(pl.x);
      const top = pl.y + (geo.boundingBox?.max.y ?? 0) * pl.scale;
      if (t >= 0 && t < this.roofs.length && top > (this.roofs[t] ?? 0)) this.roofs[t] = top;
    }

    for (const piece of TOWN_PIECES) {
      const list = placements.filter((pl) => pl.piece === piece);
      const geo = geometries.get(piece);
      if (!list.length || !geo) continue;
      const sectorOf = list.map((pl) => this.sector(pl.x, pl.z));
      // counting sort by sector, so each sector's instances are one contiguous run
      const start = new Int32Array(sectors + 1);
      for (const sec of sectorOf) start[sec + 1] = (start[sec + 1] ?? 0) + 1;
      for (let i = 0; i < sectors; i++) start[i + 1] = (start[i + 1] ?? 0) + (start[i] ?? 0);
      const fill = start.slice();
      const mats = new Float32Array(list.length * 16);
      const cols = new Float32Array(list.length * 3);
      list.forEach((pl, i) => {
        const sec = sectorOf[i] ?? 0;
        const at = fill[sec] ?? 0;
        fill[sec] = at + 1;
        q.setFromAxisAngle(up, pl.turns * (Math.PI / 2) + pl.yaw);
        m.compose(p.set(pl.x, pl.y, pl.z), q, s.set(pl.scale, pl.scale, pl.scale));
        m.toArray(mats, at * 16);
        if (pl.tint >= 0) c.setHex(pl.tint);
        else c.setRGB(1, 1, 1);
        c.toArray(cols, at * 3);
      });
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      mesh.name = piece;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      // Culling is ours (by sector); three's whole-mesh test would keep every instance or none.
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.root.add(mesh);
      this.pieces.push({ mesh, mats, cols, start });
    }
  }

  /** The roof top of the house on tile (col, row), m, or 0 when there is none (errand rooftop props, A2). */
  roofTop(col: number, row: number): number {
    if (col < 0 || row < 0 || col >= this.grid.cols || row >= this.grid.rows) return 0;
    return this.roofs[row * this.grid.cols + col] ?? 0;
  }

  /** Total triangles of every placed instance (what drawing the whole town at once would cost). */
  get totalTriangles(): number {
    let t = 0;
    for (const pc of this.pieces) t += (pc.mesh.geometry.index?.count ?? pc.mesh.geometry.getAttribute('position').count) / 3 * (pc.mats.length / 16);
    return t;
  }

  private sector(x: number, z: number): number {
    const S = townArt.sectorTiles;
    const col = Math.min(this.grid.cols - 1, Math.max(0, this.grid.colAt(x)));
    const row = Math.min(this.grid.rows - 1, Math.max(0, this.grid.rowAt(z)));
    return Math.floor(row / S) * this.sectorsX + Math.floor(col / S);
  }

  /** Call after the camera moved (its matrices up to date). Refills the meshes only when the sectors change. */
  update(camera: THREE.PerspectiveCamera): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const cam = camera.position;
    for (let i = 0; i < 4; i++) {
      // the four screen corners, as rays onto the ground plane (y = 0)
      this.ndc.set(i === 0 || i === 3 ? -1 : 1, i < 2 ? -1 : 1, 0.5).unproject(camera);
      this.dir.subVectors(this.ndc, cam).normalize();
      const t = this.dir.y < -0.05 ? -cam.y / this.dir.y : camera.far;
      const x = cam.x + this.dir.x * t;
      const z = cam.z + this.dir.z * t;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const pad = townArt.viewPad;
    const S = townArt.sectorTiles;
    const g = this.grid;
    const c0 = Math.floor(Math.max(0, Math.min(g.cols - 1, g.colAt(minX - pad))) / S);
    const c1 = Math.floor(Math.max(0, Math.min(g.cols - 1, g.colAt(maxX + pad))) / S);
    const r0 = Math.floor(Math.max(0, Math.min(g.rows - 1, g.rowAt(minZ - pad))) / S);
    const r1 = Math.floor(Math.max(0, Math.min(g.rows - 1, g.rowAt(maxZ + pad))) / S);
    const key = c0 | (c1 << 8) | (r0 << 16) | (r1 << 24);
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const pc of this.pieces) {
      const dstM = pc.mesh.instanceMatrix.array as Float32Array;
      const dstC = pc.mesh.instanceColor?.array as Float32Array;
      let w = 0;
      for (let r = r0; r <= r1; r++) {
        // one row of sectors is one contiguous run in the sorted arrays
        const a = pc.start[r * this.sectorsX + c0] ?? 0;
        const b = pc.start[r * this.sectorsX + c1 + 1] ?? a;
        if (b <= a) continue;
        dstM.set(pc.mats.subarray(a * 16, b * 16), w * 16);
        dstC.set(pc.cols.subarray(a * 3, b * 3), w * 3);
        w += b - a;
      }
      pc.mesh.count = w;
      pc.mesh.visible = w > 0;
      pc.mesh.instanceMatrix.needsUpdate = true;
      if (pc.mesh.instanceColor) pc.mesh.instanceColor.needsUpdate = true;
    }
  }
}
