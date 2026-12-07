import * as THREE from 'three';
import { palette } from '../config/render';
import type { GarageSignTuning } from '../config/ui';
import type { TownGrid } from '../world/townGrid';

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

/** The sign board: `🔧 GARAGE` in the garage colour, or a grey `🔒 CLOSED` before O3 (DESIGN §7 tiers). */
function signTexture(text: string, color: number): THREE.CanvasTexture {
  // 2× the old 256×96 board, so it stays crisp at phone pixel ratios.
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    g.beginPath();
    // roundRect is missing on iOS < 16: fall back to a square board.
    if (typeof g.roundRect === 'function') g.roundRect(10, 10, 492, 172, 52);
    else g.rect(10, 10, 492, 172);
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = '#ffffff';
    g.stroke();
    // A dark outline under the white text, so it reads over bright ground too.
    g.font = '900 88px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(60, 30, 20, 0.55)';
    g.strokeText(text, 256, 102);
    g.fillStyle = '#ffffff';
    g.fillText(text, 256, 102);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * The garage landmark marker (DESIGN §7 goal visibility): a camera-facing sign over the garage and a
 * marching border on the pad. Both pulse once an upgrade is affordable. Two draw calls, no per-frame allocation.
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

    // The sign stands on the garage's front wall (the pad's south edge) and reads through buildings.
    // A landmark: fully readable whenever it is on screen. Only with the player on the pad does it fade
    // (the pad border and the shop take over), so it never covers the cab or the panel.
    this.openTex = signTexture('\u{1F527} GARAGE', palette.garage);
    this.signMat = new THREE.MeshBasicMaterial({ map: this.openTex, transparent: true, depthTest: false, depthWrite: false });
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.signMat);
    this.sign.position.set(this.padX, t.elevation, this.padZ + d * 0.5);
    this.sign.renderOrder = 6;
    this.root.add(pad, this.sign);
  }

  /**
   * `open` false (before O3): the sign reads CLOSED and the pad border is off (DESIGN §7 tiers).
   * `playerX/Z`: the cab while driving, the driver on foot.
   */
  update(frameDt: number, open: boolean, affordable: boolean, camQuat: THREE.Quaternion, playerX: number, playerZ: number): void {
    const t = this.t;
    this.time += frameDt;
    if (open !== this.open) {
      this.open = open;
      this.closedTex ??= signTexture('\u{1F512} CLOSED', 0x9a958c);
      this.signMat.map = open ? this.openTex : this.closedTex;
      this.signMat.needsUpdate = true;
      this.pad.visible = open;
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
