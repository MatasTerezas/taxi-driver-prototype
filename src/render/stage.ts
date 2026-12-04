import * as THREE from 'three';
import { lighting, renderTuning } from '../config/render';

/**
 * Renderer, scene and the one lighting setup (DESIGN §12–13): one directional sun, one hemisphere,
 * linear fog, no post-processing, no shadow maps (blob shadows instead).
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly fog: THREE.Fog;
  width = 1;
  height = 1;
  pixelRatio = 1;

  private slowFor = 0;
  private avgFrameMs = 16.7;
  private lowTier = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: renderTuning.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(lighting.background);
    this.camera = new THREE.PerspectiveCamera(35, 9 / 16, 0.5, 400);

    this.scene.background = new THREE.Color(lighting.background);
    this.fog = new THREE.Fog(lighting.fogColor, 60, 150);
    this.scene.fog = this.fog;

    const hemi = new THREE.HemisphereLight(lighting.hemiSky, lighting.hemiGround, lighting.hemiIntensity);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(lighting.sunColor, lighting.sunIntensity);
    const d = lighting.sunDirection;
    sun.position.set(d.x, d.y, d.z).normalize().multiplyScalar(50);
    this.scene.add(sun);

    this.pixelRatio = Math.min(window.devicePixelRatio || 1, renderTuning.maxPixelRatio);
    this.resize();
  }

  /** Matches the canvas to its CSS size. Call on resize / orientation change. */
  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * DESIGN §12: if the average frame stays slower than the budget for a while,
   * drop the pixel ratio to 1. One-way, so it can't oscillate.
   */
  trackFrame(frameDt: number): void {
    if (this.lowTier || frameDt <= 0) return;
    this.avgFrameMs += (frameDt * 1000 - this.avgFrameMs) * 0.05;
    if (this.avgFrameMs > renderTuning.lowTierFrameMs) this.slowFor += frameDt;
    else this.slowFor = 0;
    if (this.slowFor >= renderTuning.lowTierHoldSeconds && this.pixelRatio > 1) {
      this.lowTier = true;
      this.pixelRatio = 1;
      this.resize();
    }
  }

  /** Keeps the fog band around the focus point as the camera distance changes. */
  setFocusDistance(distance: number): void {
    this.fog.near = distance + lighting.fogStartBeyondFocus;
    this.fog.far = distance + lighting.fogEndBeyondFocus;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
