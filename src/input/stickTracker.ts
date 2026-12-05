import { clamp } from '../core/math';
import type { InputTuning } from '../config/input';
import { stickFromDrag, type StickVector } from './stickMath';

export type StickTuning = Pick<InputTuning, 'stickRadius' | 'deadZone' | 'stickZoneTop' | 'edgeMargin'>;

const NONE = -1;

/**
 * Fixed-anchor floating joystick, pure logic (DESIGN §4). Coordinates are CSS px relative to the
 * touch surface. The anchor locks where the finger lands and never moves until that pointer is
 * released, so the thumb can't drift across the screen; the knob follows the finger, clamped to
 * the radius. One pointer owns the stick: other pointers (a second thumb) are ignored.
 */
export class StickTracker {
  readonly value: StickVector = { dirX: 0, dirZ: -1, magnitude: 0 };
  pointerId = NONE;
  anchorX = 0;
  anchorY = 0;
  /** Knob offset from the anchor, px, already clamped to the radius. */
  knobX = 0;
  knobY = 0;

  get active(): boolean {
    return this.pointerId !== NONE;
  }

  /**
   * A pointer went down. Returns true if it now owns the stick: the stick is free and the
   * touch is below the HUD band. `width`/`height` are the surface size.
   */
  down(id: number, x: number, y: number, width: number, height: number, t: StickTuning): boolean {
    if (this.active) return false;
    if (y < height * t.stickZoneTop) return false;
    this.pointerId = id;
    // Keep the base on screen: an anchor at the very edge leaves no room to steer toward it.
    const m = Math.min(t.edgeMargin, width / 2, height / 2);
    this.anchorX = clamp(x, m, width - m);
    this.anchorY = clamp(y, m, height - m);
    // The knob starts under the finger, so a clamped anchor stays honest (usually inside the dead zone).
    this.track(x, y, t);
    return true;
  }

  /** The owning pointer moved. Other pointers are ignored. Returns true if it was the owner. */
  move(id: number, x: number, y: number, t: StickTuning): boolean {
    if (id !== this.pointerId || id === NONE) return false;
    this.track(x, y, t);
    return true;
  }

  /** Up, cancel or lost capture. Releases only if it is the owning pointer. */
  release(id: number): boolean {
    if (id !== this.pointerId || id === NONE) return false;
    this.reset();
    return true;
  }

  /** Drops the stick whatever owns it (pause, blur, stale pointer). */
  reset(): void {
    this.pointerId = NONE;
    this.knobX = 0;
    this.knobY = 0;
    this.value.magnitude = 0;
  }

  private track(x: number, y: number, t: StickTuning): void {
    let dx = x - this.anchorX;
    let dy = y - this.anchorY;
    const r = t.stickRadius;
    const len = Math.hypot(dx, dy);
    if (len > r) {
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    this.knobX = dx;
    this.knobY = dy;
    stickFromDrag(dx, dy, r, t.deadZone, this.value);
  }
}
