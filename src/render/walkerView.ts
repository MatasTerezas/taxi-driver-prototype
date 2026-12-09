import * as THREE from 'three';
import { heroArt, type HeroPiece } from '../config/heroArt';
import { palette } from '../config/render';
import { lerp, lerpAngle } from '../core/math';
import type { Game } from '../game/game';
import { makeBlobShadow } from './blobShadow';
import { CharacterRig, newLook, setLook } from './characterRig';

/**
 * The driver on foot (R1): the Blender character in the cab cap (phase 9, B2: `useModel`) with a walk cycle, or
 * the capsule placeholder with a cap (facing reads from above) if hero.glb fails. Hop-in scales the figure.
 */
export class WalkerView {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly placeholder = new THREE.Group();
  private bobPhase = 0;
  private rig: CharacterRig | null = null;
  private readonly look = setLook(newLook(), heroArt.looks.driver);
  private readonly identity = new THREE.Matrix4();

  constructor() {
    const mat = new THREE.MeshLambertMaterial({ color: palette.player });
    const bodyGeo = new THREE.CapsuleGeometry(0.34, 0.7, 4, 10);
    bodyGeo.translate(0, 0.69, 0);
    this.placeholder.add(new THREE.Mesh(bodyGeo, mat));
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.27, 12, 8),
      new THREE.MeshLambertMaterial({ color: palette.playerHead }),
    );
    head.position.y = 1.55;
    this.placeholder.add(head);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.3), new THREE.MeshLambertMaterial({ color: palette.cabBody }));
    cap.position.set(0, 1.78, 0.12);
    this.placeholder.add(cap);
    this.figure.add(this.placeholder);
    this.root.add(this.figure);
    this.root.add(makeBlobShadow(1.1, 1.1, 0.4));
  }

  /** Swaps the capsule for the Blender driver (hero.glb). False keeps the placeholder. */
  useModel(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): boolean {
    const rig = CharacterRig.create(pieces, 1);
    if (!rig) return false;
    this.rig = rig;
    this.figure.remove(this.placeholder);
    this.figure.add(rig.root);
    this.pose(0);
    return true;
  }

  private pose(stride: number): void {
    if (!this.rig) return;
    this.rig.pose(0, this.identity, this.look, stride, 0);
    this.rig.flush();
  }

  update(game: Game, alpha: number, frameDt: number): void {
    const w = game.walker;
    const visible = game.mode !== 'drive';
    if (this.root.visible !== visible) this.root.visible = visible;
    if (!visible) return;
    this.root.position.set(lerp(w.prevX, w.x, alpha), 0, lerp(w.prevZ, w.z, alpha));
    this.root.rotation.y = lerpAngle(w.prevYaw, w.yaw, alpha);

    if (game.mode === 'hopIn') {
      const s = 1 - game.hopProgress * 0.7;
      this.figure.scale.setScalar(s);
      this.figure.position.y = Math.sin(game.hopProgress * Math.PI) * 0.6;
      this.pose(0);
      return;
    }
    this.figure.scale.setScalar(1);
    // A little bounce while walking, one per step.
    this.bobPhase += frameDt * (4 + w.speed * 2.2);
    const moving = w.speed > 0.3;
    this.figure.position.y = moving ? Math.abs(Math.sin(this.bobPhase)) * 0.12 : 0;
    this.pose(moving ? Math.sin(this.bobPhase) * Math.min(1, w.speed / 2) : 0);
  }
}
