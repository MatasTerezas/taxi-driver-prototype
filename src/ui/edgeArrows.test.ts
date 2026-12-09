import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { projectForArrow } from './edgeArrows';

/** A rig like the game's: south of the focus, looking north and down, far plane fitted close (phase 8). */
function rig(far: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(30, 412 / 915, 20, far);
  cam.position.set(0, 60, 42);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}

describe('edge arrow direction (phase 9 fix, O9 carpool marker across the water)', () => {
  it('points up the screen at a drop-off far north, past the far plane', () => {
    const cam = rig(110);
    const p = new THREE.Vector3(10, 1, -200);
    const visible = projectForArrow(cam, p);
    expect(visible).toBe(false);
    // North is up the screen (ndc y > 0); the old code mirrored it to point down, into the harbour.
    expect(p.y).toBeGreaterThan(0);
    expect(p.x).toBeGreaterThan(0);
  });

  it('matches Vector3.project for points inside the frustum', () => {
    const cam = rig(400);
    for (const [x, z] of [
      [0, 0],
      [30, -40],
      [-25, 20],
    ] as const) {
      const a = new THREE.Vector3(x, 1, z);
      const b = a.clone().project(cam);
      expect(projectForArrow(cam, a)).toBe(true);
      expect(a.x).toBeCloseTo(b.x, 6);
      expect(a.y).toBeCloseTo(b.y, 6);
    }
  });

  it('still points the right way at a point behind the lens', () => {
    const cam = rig(400);
    // Behind and above the camera, a bit to the east: the arrow must point east (x > 0), not west.
    const p = new THREE.Vector3(20, 200, 200);
    expect(projectForArrow(cam, p)).toBe(false);
    expect(p.x).toBeGreaterThan(0);
  });
});
