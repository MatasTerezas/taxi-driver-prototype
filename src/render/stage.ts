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
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private sunsetShown = 0;
  private readonly day = { sun: new THREE.Color(lighting.sunColor), sky: new THREE.Color(lighting.hemiSky), ground: new THREE.Color(lighting.hemiGround), fog: new THREE.Color(lighting.fogColor) };
  private readonly dusk = {
    sun: new THREE.Color(lighting.sunset.sunColor),
    sky: new THREE.Color(lighting.sunset.hemiSky),
    ground: new THREE.Color(lighting.sunset.hemiGround),
    fog: new THREE.Color(lighting.sunset.fogColor),
  };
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
    this.hemi = hemi;
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(lighting.sunColor, lighting.sunIntensity);
    this.sun = sun;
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

  /**
   * Keeps the fog band around the focus point as the camera distance changes, and fits the depth range to
   * it. The camera sits 50–240 m from the focus, so a fixed 0.5 m near plane wasted almost all depth
   * precision close to the lens and flat layers far away shimmered while the camera moved (phones often
   * have less depth precision than desktops). Nothing is ever closer than ~half the focus distance (the
   * tallest roof at the bottom of the view), and nothing past the fog end can be seen.
   */
  setFocusDistance(distance: number): void {
    this.fog.near = distance + lighting.fogStartBeyondFocus;
    this.fog.far = distance + lighting.fogEndBeyondFocus;
    const near = Math.max(renderTuning.nearMin, distance * renderTuning.nearFrac);
    const far = distance + lighting.fogEndBeyondFocus + renderTuning.farBeyondFog;
    const cam = this.camera;
    // Only when it moved noticeably: updateProjectionMatrix is cheap, but not free every frame.
    if (Math.abs(cam.near - near) > near * 0.02 || Math.abs(cam.far - far) > far * 0.02) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }

  /** Day (0) to golden hour (1) for the finale (DESIGN §9 O10). Writes only when the value changes. */
  setSunset(k: number): void {
    if (Math.abs(k - this.sunsetShown) < 0.004 && !(k === 1 && this.sunsetShown !== 1)) return;
    this.sunsetShown = k;
    const s = lighting.sunset;
    this.sun.color.lerpColors(this.day.sun, this.dusk.sun, k);
    this.sun.intensity = lighting.sunIntensity + (s.sunIntensity - lighting.sunIntensity) * k;
    this.hemi.color.lerpColors(this.day.sky, this.dusk.sky, k);
    this.hemi.groundColor.lerpColors(this.day.ground, this.dusk.ground, k);
    this.hemi.intensity = lighting.hemiIntensity + (s.hemiIntensity - lighting.hemiIntensity) * k;
    this.fog.color.lerpColors(this.day.fog, this.dusk.fog, k);
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.fog.color);
    this.renderer.setClearColor(this.fog.color);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
