import * as THREE from 'three';
import { ACCESSORIES, heroArt, type AccessoryId, type CharacterLookData, type HeroPiece } from '../config/heroArt';
import { paletteMaterial } from './paletteMaterial';

/** Per-instance look, reused by the caller (colours set in place, no allocation per frame). */
export interface CharacterLook {
  shirt: THREE.Color;
  trousers: THREE.Color;
  hair: THREE.Color;
  acc: AccessoryId | null;
  accTint: THREE.Color;
}

export function newLook(): CharacterLook {
  return { shirt: new THREE.Color(), trousers: new THREE.Color(), hair: new THREE.Color(), acc: null, accTint: new THREE.Color() };
}

const C = heroArt.character;

/**
 * The Blender character (phase 9, B2) for `n` figures: torso, head, two arms, two legs and the accessories,
 * each one InstancedMesh on the palette material, tinted per instance (tint key: shirt, trousers, hair). Arms and
 * legs pivot at the shoulder and hip, so the views keep their procedural walk, wave and hop-in. Accessory
 * meshes nobody wears are hidden (no draw call). No per-frame allocation.
 */
export class CharacterRig {
  readonly root = new THREE.Group();
  private readonly torso: THREE.InstancedMesh;
  private readonly head: THREE.InstancedMesh;
  private readonly arms: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  private readonly acc = new Map<AccessoryId, THREE.InstancedMesh>();
  /** Which accessory each figure wears (index into ACCESSORIES, -1 none). */
  private readonly accOf: Int8Array;
  private readonly meshes: THREE.InstancedMesh[] = [];

  private readonly m = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly rot = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  /** Returns null if a body piece is missing (the caller keeps its placeholder). */
  static create(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>, n: number): CharacterRig | null {
    for (const p of C.pieces) if (!pieces.has(p)) return null;
    return new CharacterRig(pieces, n);
  }

  private constructor(
    pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>,
    private readonly n: number,
  ) {
    const geo = (name: HeroPiece, px = 0, py = 0): THREE.BufferGeometry | undefined => pieces.get(name)?.clone().translate(-px, -py, 0);
    const mat = paletteMaterial();
    this.torso = this.instanced(geo('Char_Torso'), mat, n);
    this.head = this.instanced(geo('Char_Head'), mat, n);
    this.arms = this.instanced(geo('Char_Arm', C.shoulder.x, C.shoulder.y), mat, n * 2);
    this.legs = this.instanced(geo('Char_Leg', C.hip.x, C.hip.y), mat, n * 2);
    for (const id of ACCESSORIES) {
      const g = geo(C.accessories[id]);
      if (g) this.acc.set(id, this.instanced(g, mat, n));
    }
    this.accOf = new Int8Array(n).fill(-1);
  }

  /**
   * One figure. `world`: its ground point, facing and scale. `stride` in [-1, 1]: walk phase (legs and arms swing
   * opposite). `wave`: the right arm's raise about the forward axis (0 = hanging, π ≈ straight up).
   */
  pose(i: number, world: THREE.Matrix4, look: CharacterLook, stride: number, wave: number): void {
    this.torso.setMatrixAt(i, world);
    this.head.setMatrixAt(i, world);
    this.torso.setColorAt(i, look.shirt);
    this.head.setColorAt(i, look.hair);
    const leg = stride * C.legSwing;
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? 1 : -1;
      // Arms: the right one (+x) waves; walking swings each arm against its leg.
      this.local.makeTranslation(side * C.shoulder.x, C.shoulder.y, 0);
      this.rot.makeRotationZ(side > 0 ? Math.max(wave, C.armRest) : -C.armRest);
      this.local.multiply(this.rot);
      this.rot.makeRotationX(side * -stride * C.armSwing * (side > 0 && wave > C.armRest * 2 ? 0 : 1));
      this.local.multiply(this.rot);
      this.arms.setMatrixAt(i * 2 + s, this.m.multiplyMatrices(world, this.local));
      this.arms.setColorAt(i * 2 + s, look.shirt);
      this.local.makeTranslation(side * C.hip.x, C.hip.y, 0);
      this.rot.makeRotationX(side * leg);
      this.local.multiply(this.rot);
      this.legs.setMatrixAt(i * 2 + s, this.m.multiplyMatrices(world, this.local));
      this.legs.setColorAt(i * 2 + s, look.trousers);
    }
    const want = look.acc ? ACCESSORIES.indexOf(look.acc) : -1;
    const had = this.accOf[i] ?? -1;
    if (had !== want && had >= 0) this.acc.get(ACCESSORIES[had] as AccessoryId)?.setMatrixAt(i, this.zero);
    this.accOf[i] = want;
    const a = look.acc ? this.acc.get(look.acc) : undefined;
    if (a) {
      a.setMatrixAt(i, world);
      a.setColorAt(i, look.accTint);
    }
  }

  hide(i: number): void {
    this.torso.setMatrixAt(i, this.zero);
    this.head.setMatrixAt(i, this.zero);
    for (let s = 0; s < 2; s++) {
      this.arms.setMatrixAt(i * 2 + s, this.zero);
      this.legs.setMatrixAt(i * 2 + s, this.zero);
    }
    const had = this.accOf[i] ?? -1;
    if (had >= 0) this.acc.get(ACCESSORIES[had] as AccessoryId)?.setMatrixAt(i, this.zero);
    this.accOf[i] = -1;
  }

  /** Uploads this frame's matrices; accessory meshes nobody wears skip their draw call. */
  flush(): void {
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (let k = 0; k < ACCESSORIES.length; k++) {
      const mesh = this.acc.get(ACCESSORIES[k] as AccessoryId);
      if (!mesh) continue;
      let used = false;
      for (let i = 0; i < this.n && !used; i++) used = this.accOf[i] === k;
      if (mesh.visible !== used) mesh.visible = used;
    }
  }

  private instanced(geo: THREE.BufferGeometry | undefined, mat: THREE.Material, count: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo ?? new THREE.BufferGeometry(), mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, this.zero);
      // The colour attribute must exist before the first render (it picks the shader variant).
      mesh.setColorAt(i, white);
    }
    this.root.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }
}

/** Fills `out` with a named look (heroArt.looks). */
export function setLook(out: CharacterLook, d: CharacterLookData): CharacterLook {
  out.shirt.setHex(d.shirt);
  out.trousers.setHex(d.trousers);
  out.hair.setHex(d.hair);
  out.acc = d.acc ?? null;
  out.accTint.setHex(d.accTint ?? d.hair);
  return out;
}
