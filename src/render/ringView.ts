import * as THREE from 'three';
import { palette } from '../config/render';
import type { Game } from '../game/game';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// Fill sweeps clockwise from the top (north). The unfilled part stays faint so the door is findable.
const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform float uProgress;
uniform float uPulse;
uniform vec3 uColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float inner = 0.7;
  if (r > 1.0 || r < inner) discard;
  float a = atan(p.x, p.y);
  float t = fract(a / 6.2831853 + 1.0);
  float filled = step(t, uProgress);
  float edge = smoothstep(1.0, 0.94, r) * smoothstep(inner, inner + 0.06, r);
  vec3 col = mix(vec3(1.0), uColor, filled);
  float alpha = mix(0.35 + 0.25 * uPulse, 0.95, filled) * edge;
  gl_FragColor = vec4(col, alpha);
}
`;

/** R1 progress cue: a ring on the ground at the driver's door. One draw call, no allocations. */
export class RingView {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uProgress: { value: 0 },
    uPulse: { value: 0 },
    uColor: { value: new THREE.Color(palette.ring) },
  };
  private time = 0;

  constructor(radius: number) {
    const mat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.06;
    this.mesh.renderOrder = 2;
  }

  update(game: Game, frameDt: number): void {
    const visible = game.mode === 'foot' || game.mode === 'hopIn';
    if (this.mesh.visible !== visible) this.mesh.visible = visible;
    if (!visible) return;
    this.time += frameDt;
    this.mesh.position.x = game.doorX;
    this.mesh.position.z = game.doorZ;
    this.uniforms.uProgress.value = game.mode === 'hopIn' ? 1 : game.ring.progress;
    this.uniforms.uPulse.value = game.atDoor ? 0 : 0.5 + 0.5 * Math.sin(this.time * 4);
    const s = game.atDoor ? 1.08 : 1;
    this.mesh.scale.set(s, s, 1);
  }
}
