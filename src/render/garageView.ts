import * as THREE from 'three';
import { heroArt, type HeroPiece } from '../config/heroArt';
import { palette } from '../config/render';
import { TOWN_LOOK } from '../config/town';
import type { GarageSignTuning } from '../config/ui';
import type { TownGrid } from '../world/townGrid';
import { paletteMaterial } from './paletteMaterial';
import { signTexture } from './signTexture';

const padVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Pad outline: a dashed border marching around the pad; brighter and pulsing when an upgrade is affordable.
const padFragment = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uHot;
uniform vec2 uSize;
uniform vec3 uColor;
void main() {
  vec2 m = min(vUv, 1.0 - vUv) * uSize;
  float edge = min(m.x, m.y);
  float border = smoothstep(0.75, 0.55, edge);
  float along = (vUv.x * uSize.x + vUv.y * uSize.y);
  float dash = step(0.5, fract(along / 3.0 - uTime * 0.8));
  float pulse = 0.5 + 0.5 * sin(uTime * 6.0);
  float a = border * mix(0.55, 1.0, dash) * mix(0.45, 0.8 + 0.2 * pulse, uHot);
  a += smoothstep(3.0, 0.0, edge) * 0.22 * uHot * pulse;
  gl_FragColor = vec4(uColor, a);
}
`;

/**
 * The garage landmark (DESIGN §7 goal visibility): a camera-facing sign over the garage and a marching border on
 * the pad, both pulsing once an upgrade is affordable; with the hero model (phase 9, B1) the Blender garage too,
 * whose roller doors are down while the garage is CLOSED (before O3) and roll up when it opens. Four draw calls,
 * no per-frame allocation.
 */
export class GarageView {
  readonly root = new THREE.Group();
  /** Pad centre in world space (edge arrow, shop). */
  readonly padX: number;
  readonly padZ: number;
  private readonly sign: THREE.Mesh;
  private readonly signMat: THREE.MeshBasicMaterial;
  private readonly pad: THREE.Mesh;
  private readonly openTex: THREE.CanvasTexture;
  /** Built on first use (most sessions resume past O3 and never show it). */
  private closedTex: THREE.CanvasTexture | null = null;
  private open = true;
  private readonly uniforms = {
    uTime: { value: 0 },
    uHot: { value: 0 },
    uSize: { value: new THREE.Vector2(1, 1) },
    uColor: { value: new THREE.Color(palette.garagePad).lerp(new THREE.Color(0xffffff), 0.35) },
  };
  private time = 0;
  private hot = 0;
  /** Garage tiles: centre and front (south) edge. */
  private readonly garageX: number;
  private readonly garageZ: number;
  private door: THREE.Mesh | null = null;
  /** 0 = closed, 1 = rolled up. */
  private doorOpen = 1;

  constructor(
    grid: TownGrid,
    private readonly t: GarageSignTuning,
  ) {
    let minC = Infinity;
    let maxC = -Infinity;
    let minR = Infinity;
    let maxR = -Infinity;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (grid.rule(c, r)?.kind !== 'garagePad') continue;
        minC = Math.min(minC, c);
        maxC = Math.max(maxC, c);
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
      }
    }
    if (!Number.isFinite(minC)) throw new Error('Town map has no garage pad (G)');
    let gx = 0;
    let gz = 0;
    let gn = 0;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (grid.rule(c, r)?.kind !== 'garage') continue;
        gx += grid.centerX(c);
        gz += grid.centerZ(r);
        gn++;
      }
    }
    if (!gn) throw new Error('Town map has no garage (H)');
    this.garageX = gx / gn;
    this.garageZ = gz / gn;
    const x0 = grid.colMinX(minC);
    const z0 = grid.rowMinZ(minR);
    const w = (maxC - minC + 1) * grid.tileSize;
    const d = (maxR - minR + 1) * grid.tileSize;
    this.padX = x0 + w / 2;
    this.padZ = z0 + d / 2;

    const padGeo = new THREE.PlaneGeometry(w, d);
    padGeo.rotateX(-Math.PI / 2);
    this.uniforms.uSize.value.set(w, d);
    const pad = new THREE.Mesh(
      padGeo,
      new THREE.ShaderMaterial({ vertexShader: padVertex, fragmentShader: padFragment, uniforms: this.uniforms, transparent: true, depthWrite: false }),
    );
    pad.position.set(this.padX, 0.06, this.padZ);
    pad.renderOrder = 2;
    this.pad = pad;

    // The sign floats over the garage (phase 9: north of the pad) and reads through buildings. A landmark:
    // fully readable whenever it is on screen. Only with the player on the pad does it fade (the pad border
    // and the shop take over), so it never covers the cab or the panel.
    this.openTex = signTexture('\u{1F527} GARAGE', palette.garage);
    this.signMat = new THREE.MeshBasicMaterial({ map: this.openTex, transparent: true, depthTest: false, depthWrite: false });
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.signMat);
    this.sign.position.set(this.garageX, t.elevation, this.garageZ + t.forward);
    this.sign.renderOrder = 6;
    this.root.add(pad, this.sign);
  }

  /**
   * The Blender garage (hero.glb): replaces the greybox garage block (the town view leaves it out when this is
   * available). Its doors start in the current open/closed state, then roll.
   */
  useModel(pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): boolean {
    const body = pieces.get('Garage_Body');
    const door = pieces.get('Garage_Door');
    if (!body || !door) return false;
    const y = TOWN_LOOK.curbHeight;
    const mat = paletteMaterial();
    const b = new THREE.Mesh(body, mat);
    b.position.set(this.garageX, y, this.garageZ);
    // The door rolls about the top of the bay: geometry hangs below its origin.
    const top = heroArt.garage.doorTop;
    door.translate(0, -top, 0);
    this.door = new THREE.Mesh(door, mat);
    this.door.position.set(this.garageX, y + top, this.garageZ);
    this.doorOpen = this.open ? 1 : 0;
    this.applyDoor();
    this.root.add(b, this.door);
    return true;
  }

  private applyDoor(): void {
    if (!this.door) return;
    const k = this.doorOpen * this.doorOpen * (3 - 2 * this.doorOpen);
    this.door.scale.y = 1 - (1 - heroArt.garage.doorRolled) * k;
  }

  /**
   * `open` false (before O3): the sign reads CLOSED and the pad border is off (DESIGN §7 tiers).
   * `playerX/Z`: the cab while driving, the driver on foot.
   */
  update(frameDt: number, open: boolean, affordable: boolean, camQuat: THREE.Quaternion, playerX: number, playerZ: number): void {
    const t = this.t;
    if (this.time === 0 && this.door) {
      // First frame: the doors start as the garage is (a resumed save past O3 doesn't watch them open).
      this.doorOpen = open ? 1 : 0;
      this.applyDoor();
    }
    this.time += frameDt;
    if (open !== this.open) {
      this.open = open;
      this.closedTex ??= signTexture('\u{1F512} CLOSED', 0x9a958c);
      this.signMat.map = open ? this.openTex : this.closedTex;
      this.signMat.needsUpdate = true;
      this.pad.visible = open;
    }
    if (this.door) {
      const want = open ? 1 : 0;
      if (this.doorOpen !== want) {
        const step = heroArt.garage.doorSpeed * frameDt;
        this.doorOpen = want > this.doorOpen ? Math.min(want, this.doorOpen + step) : Math.max(want, this.doorOpen - step);
        this.applyDoor();
      }
    }
    const k = Math.min(1, Math.hypot(playerX - this.padX, playerZ - this.padZ) / t.fadeRadius);
    this.signMat.opacity = t.minOpacity + (1 - t.minOpacity) * k * k;
    this.hot += ((affordable ? 1 : 0) - this.hot) * Math.min(1, frameDt * 4);
    this.uniforms.uTime.value = this.time;
    this.uniforms.uHot.value = this.hot;
    this.sign.quaternion.copy(camQuat);
    const s = 1 + this.hot * 0.12 * (0.5 + 0.5 * Math.sin(this.time * 6));
    this.sign.scale.set(t.width * s, t.height * s, 1);
    this.sign.position.y = t.elevation + this.hot * 0.4 * Math.sin(this.time * 3);
  }
}
