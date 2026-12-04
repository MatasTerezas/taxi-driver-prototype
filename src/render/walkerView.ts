import * as THREE from 'three';
import { palette } from '../config/render';
import { lerp, lerpAngle } from '../core/math';
import type { Game } from '../game/game';
import { makeBlobShadow } from './blobShadow';

/** Placeholder driver: a capsule with a head and a nose, so facing reads from above. */
export class WalkerView {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private bobPhase = 0;

  constructor() {
    const mat = new THREE.MeshLambertMaterial({ color: palette.player });
    const bodyGeo = new THREE.CapsuleGeometry(0.34, 0.7, 4, 10);
    bodyGeo.translate(0, 0.69, 0);
    this.figure.add(new THREE.Mesh(bodyGeo, mat));
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.27, 12, 8),
      new THREE.MeshLambertMaterial({ color: palette.playerHead }),
    );
    head.position.y = 1.55;
    this.figure.add(head);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.3), new THREE.MeshLambertMaterial({ color: palette.cabBody }));
    cap.position.set(0, 1.78, 0.12);
    this.figure.add(cap);
    this.root.add(this.figure);
    this.root.add(makeBlobShadow(1.1, 1.1, 0.4));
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
      return;
    }
    this.figure.scale.setScalar(1);
    // A little bounce while walking.
    this.bobPhase += frameDt * (4 + w.speed * 2.2);
    this.figure.position.y = w.speed > 0.3 ? Math.abs(Math.sin(this.bobPhase)) * 0.12 : 0;
  }
}
