import * as THREE from 'three';
import { heroArt, type HeroPiece } from '../config/heroArt';
import { gateTuning, introCoinTuning } from '../config/objectives';
import { palette } from '../config/render';
import type { objectiveViewTuning } from '../config/ui';
import type { ObjectiveRunner } from '../game/objectives';
import { CharacterRig, newLook, setLook } from './characterRig';

/**
 * World markers for the objectives (R4, DESIGN §8–9): the intro coin trail, the O2 scarf owner and the
 * O3 test-drive gate. A handful of meshes built once; per frame only transforms and visibility change.
 */
export class ObjectiveView {
  readonly root = new THREE.Group();
  private readonly coins: THREE.InstancedMesh;
  private readonly owner = new THREE.Group();
  private readonly ownerBody: THREE.Mesh;
  private readonly ownerArm: THREE.Mesh;
  private readonly ownerBeacon: THREE.Mesh;
  private readonly ownerScarf: THREE.Mesh;
  /** The capsule owner; swapped for the Blender character (phase 9, B2) when hero.glb loads. */
  private readonly ownerPlaceholder = new THREE.Group();
  private ownerRig: CharacterRig | null = null;
  private readonly ownerLook = setLook(newLook(), heroArt.looks.owner);
  private readonly ownerWorld = new THREE.Matrix4();
  private readonly gate = new THREE.Group();
  private readonly gateBarMat: THREE.MeshLambertMaterial;
  private readonly coinRadius: number;
  private time = 0;
  private gateFlash = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3(1, 1, 1);
  private readonly hidden = new THREE.Vector3(0, 0, 0);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    count: number,
    private readonly t: typeof objectiveViewTuning,
  ) {
    this.coinRadius = introCoinTuning.radius * t.coinSizeFrac;
    const coinGeo = new THREE.CylinderGeometry(this.coinRadius, this.coinRadius, 0.16, 18);
    coinGeo.rotateX(Math.PI / 2);
    this.coins = new THREE.InstancedMesh(coinGeo, new THREE.MeshLambertMaterial({ color: palette.coin, emissive: 0x6a4a00 }), count);
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coins.frustumCulled = false;

    // Owner: the same capsule language as the passengers, in a purple coat, waving.
    this.ownerBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.66, 4, 10), new THREE.MeshLambertMaterial({ color: palette.ownerCoat }));
    this.ownerBody.position.y = 0.65;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 8), new THREE.MeshLambertMaterial({ color: palette.passengerHead }));
    head.position.y = 1.42;
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.07, 6, 14), new THREE.MeshLambertMaterial({ color: palette.scarf }));
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.16;
    scarf.visible = false;
    this.ownerScarf = scarf;
    const armGeo = new THREE.BoxGeometry(0.14, 0.62, 0.14);
    armGeo.translate(0, 0.31, 0);
    this.ownerArm = new THREE.Mesh(armGeo, new THREE.MeshLambertMaterial({ color: palette.ownerCoat }));
    this.ownerArm.position.set(0.36, 1.05, 0);
    // A bobbing diamond over her head: easy to spot among the park trees.
    this.ownerBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), new THREE.MeshBasicMaterial({ color: palette.scarf }));
    this.ownerBeacon.position.y = 2.4;
    this.ownerPlaceholder.add(this.ownerBody, head, scarf, this.ownerArm);
    this.owner.add(this.ownerPlaceholder, this.ownerBeacon);
    this.owner.visible = false;

    // Test-drive gate: two posts and a striped bar across the road.
    const half = gateTuning.halfWidth + t.gatePostOut;
    const postGeo = new THREE.BoxGeometry(0.35, t.gateHeight, 0.35);
    postGeo.translate(0, t.gateHeight / 2, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: palette.gatePost });
    const left = new THREE.Mesh(postGeo, postMat);
    const right = new THREE.Mesh(postGeo, postMat);
    left.position.x = -half;
    right.position.x = half;
    this.gateBarMat = new THREE.MeshLambertMaterial({ color: palette.gateStripe, emissive: 0x401000 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.35, 0.55, 0.3), this.gateBarMat);
    bar.position.y = t.gateHeight - 0.3;
    const lineGeo = new THREE.PlaneGeometry(gateTuning.halfWidth * 2, 0.5);
    lineGeo.rotateX(-Math.PI / 2);
    const line = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ color: palette.gatePost, transparent: true, opacity: 0.8, depthWrite: false }));
    line.position.y = 0.06;
    this.gate.add(left, right, bar, line);
    this.gate.visible = false;

    this.root.add(this.coins, this.owner, this.gate);
  }

  /** The O2 scarf owner as the Blender character (wears the scarf once it's back). False keeps the capsule. */
  useModel(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): boolean {
    const rig = CharacterRig.create(pieces, 1);
    if (!rig) return false;
    this.ownerRig = rig;
    this.owner.remove(this.ownerPlaceholder);
    this.owner.add(rig.root);
    return true;
  }

  /** The trap flashes green after a good pass. */
  flashGate(): void {
    this.gateFlash = this.t.gateFlashTime;
  }

  update(r: ObjectiveRunner, alpha: number, frameDt: number): void {
    this.time += frameDt;
    const t = this.t;

    let live = 0;
    // The coin stands on edge: its lowest point (centre − radius − bob) stays this clear of the road.
    const coinY = this.coinRadius + t.coinBob + t.coinClearance;
    for (let i = 0; i < r.coinLive.length; i++) {
      if (r.coinLive[i]) {
        this.pos.set(r.coinX[i] ?? 0, coinY + Math.sin(this.time * 3 + i) * t.coinBob, r.coinZ[i] ?? 0);
        this.q.setFromAxisAngle(this.up, this.time * t.coinSpin + i * 0.7);
        this.m.compose(this.pos, this.q, this.scl);
        live++;
      } else {
        this.m.compose(this.pos.set(0, -50, 0), this.q.identity(), this.hidden);
      }
      this.coins.setMatrixAt(i, this.m);
    }
    this.coins.visible = live > 0;
    if (live > 0) this.coins.instanceMatrix.needsUpdate = true;

    const o = r.owner;
    this.owner.visible = o.active;
    if (o.active) {
      this.owner.position.set(o.prevX + (o.x - o.prevX) * alpha, 0, o.prevZ + (o.z - o.prevZ) * alpha);
      this.owner.rotation.y = o.yaw;
      const wave = o.happy ? 1.6 : 0.9;
      const raise = 2.4 + Math.sin(this.time * 8) * 0.45 * wave;
      const bob = o.walking ? Math.abs(Math.sin(this.time * 10)) * 0.06 : 0;
      this.ownerArm.rotation.z = raise;
      this.ownerBody.position.y = 0.65 + bob;
      if (this.ownerRig) {
        this.ownerLook.acc = o.happy ? 'scarf' : null;
        this.ownerWorld.makeTranslation(0, bob, 0);
        this.ownerRig.pose(0, this.ownerWorld, this.ownerLook, o.walking ? Math.sin(this.time * 10) : 0, raise);
        this.ownerRig.flush();
      }
      this.ownerBeacon.visible = !o.happy;
      this.ownerBeacon.position.y = 2.4 + Math.sin(this.time * 3) * 0.15;
      this.ownerBeacon.rotation.y = this.time * 2;
      this.ownerScarf.visible = o.happy;
    }

    const gateOn = r.stepData?.kind === 'gate' || this.gateFlash > 0;
    this.gate.visible = gateOn;
    if (gateOn) {
      this.gate.position.set(r.gateX, 0, r.gateZ);
      this.gateFlash = Math.max(0, this.gateFlash - frameDt);
      this.gateBarMat.color.setHex(this.gateFlash > 0 ? palette.gatePassed : palette.gateStripe);
    }
  }
}
