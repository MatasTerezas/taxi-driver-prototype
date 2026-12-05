import { inputTuning } from '../config/input';
import { StickTracker } from './stickTracker';
import type { StickVector } from './stickMath';

/**
 * DOM side of the fixed-anchor floating joystick (DESIGN §4), for touch and mouse.
 * Logic lives in StickTracker; this class feeds it pointer events and draws the base and knob.
 * The surface is the canvas: Brake/Exit sit above it in the HUD and take their own pointers,
 * so a touch on a button never reaches the stick.
 */
export class PointerStick {
  lastPointerType = 'touch';

  private readonly tracker = new StickTracker();
  private shownActive = false;
  private shownX = Number.NaN;
  private shownY = Number.NaN;
  private shownKnobX = Number.NaN;
  private shownKnobY = Number.NaN;
  private shownRadius = Number.NaN;
  private shownKnobSize = Number.NaN;

  constructor(
    private readonly surface: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
  ) {
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('lostpointercapture', this.onRelease);
    // On the window, so an up or cancel still lands if capture failed or the finger left the surface.
    window.addEventListener('pointerup', this.onRelease, { capture: true });
    window.addEventListener('pointercancel', this.onRelease, { capture: true });
  }

  get value(): StickVector {
    return this.tracker.value;
  }

  get active(): boolean {
    return this.tracker.active;
  }

  /** Releases the stick (pause, blur, mode change). */
  reset(): void {
    const id = this.tracker.pointerId;
    this.tracker.reset();
    if (id !== -1 && this.surface.hasPointerCapture(id)) this.surface.releasePointerCapture(id);
  }

  /** Writes the joystick to the DOM, only what changed. Called once per frame. */
  updateView(): void {
    const t = this.tracker;
    if (t.active !== this.shownActive) {
      this.shownActive = t.active;
      this.base.classList.toggle('hidden', !t.active);
    }
    if (!t.active) return;
    if (inputTuning.stickRadius !== this.shownRadius || inputTuning.knobSize !== this.shownKnobSize) {
      this.applySize();
    }
    if (t.anchorX !== this.shownX || t.anchorY !== this.shownY) {
      this.base.style.transform = `translate(${t.anchorX}px, ${t.anchorY}px)`;
      this.shownX = t.anchorX;
      this.shownY = t.anchorY;
    }
    if (t.knobX !== this.shownKnobX || t.knobY !== this.shownKnobY) {
      this.knob.style.transform = `translate(${t.knobX}px, ${t.knobY}px)`;
      this.shownKnobX = t.knobX;
      this.shownKnobY = t.knobY;
    }
  }

  /** Sizes follow the config so the lil-gui sliders show live. */
  private applySize(): void {
    const d = inputTuning.stickRadius * 2;
    const k = inputTuning.knobSize;
    this.base.style.width = this.base.style.height = `${d}px`;
    this.base.style.margin = `${-d / 2}px 0 0 ${-d / 2}px`;
    this.knob.style.width = this.knob.style.height = `${k}px`;
    this.knob.style.margin = `${-k / 2}px 0 0 ${-k / 2}px`;
    this.shownRadius = inputTuning.stickRadius;
    this.shownKnobSize = k;
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const owner = this.tracker.pointerId;
    // A lost up event must never block the stick: if the owner no longer holds capture, it is gone.
    if (owner !== -1 && owner !== e.pointerId && !this.surface.hasPointerCapture(owner)) this.tracker.reset();
    const rect = this.surface.getBoundingClientRect();
    const ok = this.tracker.down(
      e.pointerId,
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
      inputTuning,
    );
    if (!ok) return;
    e.preventDefault();
    this.lastPointerType = e.pointerType;
    try {
      this.surface.setPointerCapture(e.pointerId);
    } catch {
      // The pointer may already be gone (fast tap); the window up/cancel listeners still release it.
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.tracker.pointerId) return;
    // A mouse released outside the window sends no pointerup; its next move has no buttons held.
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      this.reset();
      return;
    }
    e.preventDefault();
    const rect = this.surface.getBoundingClientRect();
    this.tracker.move(e.pointerId, e.clientX - rect.left, e.clientY - rect.top, inputTuning);
  };

  private readonly onRelease = (e: PointerEvent): void => {
    this.tracker.release(e.pointerId);
  };
}
