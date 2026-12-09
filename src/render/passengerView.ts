import * as THREE from 'three';
import { heroArt, type CharacterLookData, type HeroPiece } from '../config/heroArt';
import { palette } from '../config/render';
import type { RidesTuning } from '../config/rides';
import type { RideViewTuning } from '../config/ui';
import { lerp } from '../core/math';
import type { RideSystem } from '../game/rides';
import { CharacterRig, newLook, setLook, type CharacterLook } from './characterRig';

/**
 * Passengers (R2 search, DESIGN §4): a figure with a waving arm, a "TAXI!" hail bubble that always faces the
 * camera, a blob shadow, and a ground ring showing the pickup radius. The figure is the Blender character
 * (phase 9, B2: `useModel`, a look per passenger type, walking legs) or, if hero.glb fails, the capsule
 * placeholder. Every part is one InstancedMesh over the passenger pool: ~8 draw calls for all passengers.
 */
export class PassengerView {
  readonly root = new THREE.Group();
  private readonly body: THREE.InstancedMesh;
  private readonly head: THREE.InstancedMesh;
  private readonly arm: THREE.InstancedMesh;
  private readonly bubble: THREE.InstancedMesh;
  private readonly shadow: THREE.InstancedMesh;
  private readonly ring: THREE.InstancedMesh;
  /** VIP top hat (DESIGN §7 look); hidden for everyone else. */
  private readonly hat: THREE.InstancedMesh;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly n: number;
  private time = 0;

  // Scratch objects, reused every frame.
  private readonly m = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly world = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly qSpin = new THREE.Quaternion();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly fwd = new THREE.Vector3(0, 0, 1);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly ringIdle = new THREE.Color(palette.pickupRing);
  private readonly ringActive = new THREE.Color(palette.pickupRingActive);
  private readonly outfit: THREE.Color[] = palette.passengers.map((c) => new THREE.Color(c));
  private readonly kindOutfit = new Map(Object.entries(palette.passengerKinds).map(([k, c]) => [k, new THREE.Color(c)]));
  /** Instances: one figure per passenger slot, then one per slot for a carpool friend standing beside them. */
  private readonly slots: number;
  private rig: CharacterRig | null = null;
  private readonly look: CharacterLook = newLook();
  private readonly crowdLook: { shirt: number; trousers: number; hair: number; acc?: 'beanie' | undefined; accTint: number } = { shirt: 0, trousers: 0, hair: 0, accTint: 0 };

  constructor(
    poolSize: number,
    private readonly rides: RidesTuning,
    private readonly t: RideViewTuning,
    shadowMap: THREE.Texture,
  ) {
    this.n = poolSize * 2;
    this.slots = poolSize;
    const bodyGeo = new THREE.CapsuleGeometry(0.32, 0.66, 4, 10);
    bodyGeo.translate(0, 0.65, 0);
    this.body = this.instanced(bodyGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));
    this.head = this.instanced(new THREE.SphereGeometry(0.26, 12, 8), new THREE.MeshLambertMaterial({ color: palette.passengerHead }));
    // Arm pivots at the shoulder: the box hangs down from its top edge.
    const armGeo = new THREE.BoxGeometry(0.14, 0.62, 0.14);
    armGeo.translate(0, -0.31, 0);
    this.arm = this.instanced(armGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));

    const bubbleGeo = new THREE.PlaneGeometry(1, 0.62);
    this.bubble = this.instanced(
      bubbleGeo,
      // Drawn over buildings: a hail you can't see is no hail.
      new THREE.MeshBasicMaterial({ map: makeHailTexture(), transparent: true, depthWrite: false, depthTest: false, fog: false }),
    );
    this.bubble.renderOrder = 5;

    const shadowGeo = new THREE.PlaneGeometry(1.1, 1.1);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadow = this.instanced(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: palette.shadow, alphaMap: shadowMap, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.shadow.renderOrder = 1;

    const ringGeo = new THREE.RingGeometry(1 - t.pickupRingWidth / rides.pickupRadius, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = this.instanced(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.ring.renderOrder = 1;
    const hatGeo = new THREE.CylinderGeometry(0.2, 0.22, 0.34, 10);
    hatGeo.translate(0, 1.84, 0);
    this.hat = this.instanced(hatGeo, new THREE.MeshLambertMaterial({ color: palette.vipHat }));
    // Instance colours (outfits, ring highlight) need the attribute to exist before first render.
    for (let i = 0; i < this.n; i++) {
      this.body.setColorAt(i, this.outfit[0] ?? this.ringIdle);
      this.arm.setColorAt(i, this.outfit[0] ?? this.ringIdle);
      this.ring.setColorAt(i, this.ringIdle);
    }
  }

  /** Swaps the capsules for the Blender character (hero.glb). False keeps the placeholder. */
  useModel(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): boolean {
    const rig = CharacterRig.create(pieces, this.n);
    if (!rig) return false;
    this.rig = rig;
    for (const m of [this.body, this.head, this.arm, this.hat]) {
      m.visible = false;
    }
    this.root.add(rig.root);
    return true;
  }

  /**
   * @param camQuat the camera's orientation, for billboarding the hail bubbles
   * @param viewWidth visible world width, m (keeps the bubble a constant size on screen)
   */
  update(r: RideSystem, alpha: number, frameDt: number, cabX: number, cabZ: number, camQuat: THREE.Quaternion, viewWidth: number): void {
    this.time += frameDt;
    const showHail = r.phase === 'search';
    const bubbleW = viewWidth * this.t.hailIconScreenFraction;
    const pr = this.rides.pickupRadius;

    for (let i = 0; i < this.slots; i++) {
      const p = r.passengers[i];
      this.hide(i + this.slots);
      if (!p || p.state === 'inactive' || p.state === 'aboard') {
        this.hide(i);
        continue;
      }
      const x = lerp(p.prevX, p.x, alpha);
      const z = lerp(p.prevZ, p.z, alpha);
      const phase = i * 1.7 + this.time;
      const hailing = p.state === 'hailing';

      // Shrink into the door at the end of boarding; fade (by scale) at the end of leaving.
      let s = p.opacity;
      if (p.state === 'boarding') s = 1 - 0.7 * Math.max(0, (p.timer / p.duration - 0.7) / 0.3);
      const bob = p.walking ? Math.abs(Math.sin(phase * 11)) * 0.1 : hailing ? Math.abs(Math.sin(phase * 4)) * 0.05 : 0;

      const raise = hailing && showHail ? Math.PI * 0.85 + Math.sin(phase * 9) * 0.35 : 0.15;
      // Stride in step with the bob (one bob per step).
      const stride = p.walking ? Math.sin(phase * 11) : 0;
      this.figure(i, p.kind, p.look, x, bob, z, p.yaw, s, raise, stride);
      if (p.group > 1 && (hailing || p.state === 'boarding')) {
        // The carpool friend stands beside them along the kerb, waving out of step.
        const side = 0.95;
        this.figure(i + this.slots, p.kind, (p.look + 0.5) % 1, x + Math.cos(p.yaw) * side, bob, z - Math.sin(p.yaw) * side, p.yaw, s, hailing && showHail ? Math.PI * 0.85 + Math.sin(phase * 9 + 1.5) * 0.35 : 0.15, -stride);
      }

      if (hailing && showHail) {
        // Bubble: camera-facing, constant screen size, a little wiggle so it reads as "waving".
        const wig = Math.sin(phase * 5) * 0.12;
        this.qSpin.setFromAxisAngle(this.fwd, wig);
        this.q.copy(camQuat).multiply(this.qSpin);
        this.pos.set(x, this.t.hailIconHeight + Math.sin(phase * 3) * 0.15, z);
        this.scl.setScalar(bubbleW);
        this.bubble.setMatrixAt(i, this.m.compose(this.pos, this.q, this.scl));

        const inside = (cabX - p.x) ** 2 + (cabZ - p.z) ** 2 <= pr * pr;
        this.ring.setColorAt(i, inside ? this.ringActive : this.ringIdle);
        this.pos.set(p.x, 0.05, p.z);
        this.q.identity();
        this.scl.set(pr, 1, pr);
        this.ring.setMatrixAt(i, this.m.compose(this.pos, this.q, this.scl));
      } else {
        this.bubble.setMatrixAt(i, this.zero);
        this.ring.setMatrixAt(i, this.zero);
      }
    }
    this.flush();
  }

  /** One figure: body, head, arm (raised by `raise`), shadow and the VIP hat (or the rig's look). */
  private figure(i: number, kind: string, look: number, x: number, y: number, z: number, yaw: number, s: number, raise: number, stride: number): void {
    if (this.rig) {
      this.pos.set(x, y, z);
      this.q.setFromAxisAngle(this.up, yaw);
      this.scl.setScalar(s);
      this.world.compose(this.pos, this.q, this.scl);
      this.rig.pose(i, this.world, setLook(this.look, this.lookData(kind, look)), stride, raise);
      this.pos.set(x, 0, z);
      this.q.identity();
      this.shadow.setMatrixAt(i, this.m.compose(this.pos, this.q, this.scl));
      return;
    }
    const outfit = this.kindOutfit.get(kind) ?? this.outfit[Math.floor(look * this.outfit.length) % this.outfit.length] ?? this.ringIdle;
    this.body.setColorAt(i, outfit);
    this.arm.setColorAt(i, outfit);
    this.pos.set(x, y, z);
    this.q.setFromAxisAngle(this.up, yaw);
    this.scl.setScalar(s);
    this.world.compose(this.pos, this.q, this.scl);
    this.body.setMatrixAt(i, this.world);
    this.hat.setMatrixAt(i, kind === 'vip' ? this.world : this.zero);
    this.local.makeTranslation(0, 1.5, 0);
    this.head.setMatrixAt(i, this.m.multiplyMatrices(this.world, this.local));
    this.pos.set(0.36, 1.12, 0);
    this.qSpin.setFromAxisAngle(this.fwd, raise);
    this.scl.setScalar(1);
    this.local.compose(this.pos, this.qSpin, this.scl);
    this.arm.setMatrixAt(i, this.m.multiplyMatrices(this.world, this.local));
    this.pos.set(x, 0, z);
    this.q.identity();
    this.scl.setScalar(s);
    this.shadow.setMatrixAt(i, this.m.compose(this.pos, this.q, this.scl));
  }

  /** A named passenger's look, or a regular's swap picked by `look` (heroArt.crowd). */
  private lookData(kind: string, look: number): CharacterLookData {
    const named = (heroArt.looks as Record<string, CharacterLookData>)[kind];
    if (named) return named;
    const c = heroArt.crowd;
    const pick = <T>(list: readonly T[], k: number, fallback: T): T => list[Math.floor(look * k) % list.length] ?? fallback;
    const d = this.crowdLook;
    d.shirt = pick(palette.passengers, palette.passengers.length, 0xffffff);
    d.trousers = pick(c.trousers, 37, 0x5a5a68);
    d.hair = pick(c.hair, 91, 0x6b4a3a);
    const beanie = kind === 'friends' || Math.floor(look * 53) % c.beanieEvery === 0;
    d.acc = beanie ? 'beanie' : undefined;
    d.accTint = pick(c.beanie, 13, 0xffd166);
    return d;
  }

  private hide(i: number): void {
    this.rig?.hide(i);
    this.hat.setMatrixAt(i, this.zero);
    this.body.setMatrixAt(i, this.zero);
    this.head.setMatrixAt(i, this.zero);
    this.arm.setMatrixAt(i, this.zero);
    this.bubble.setMatrixAt(i, this.zero);
    this.shadow.setMatrixAt(i, this.zero);
    this.ring.setMatrixAt(i, this.zero);
  }

  private flush(): void {
    this.rig?.flush();
    for (const mesh of this.meshes) {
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
    this.meshes.push(mesh);
    return mesh;
  }
}

/** "TAXI!" speech bubble, drawn once into a canvas (greybox stand-in for a hail icon sprite). */
function makeHailTexture(): THREE.Texture {
  const w = 256;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
    ctx.fillStyle = hex(palette.hailBubble);
    ctx.strokeStyle = 'rgba(40,44,60,0.35)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 46, 36);
    ctx.moveTo(w / 2 - 22, h - 40);
    ctx.lineTo(w / 2, h - 8);
    ctx.lineTo(w / 2 + 22, h - 40);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hex(palette.hailText);
    ctx.font = '800 64px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TAXI!', w / 2, (h - 38) / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
