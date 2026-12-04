import { inputTuning } from '../config/input';
import { stickFromDrag, type StickVector } from './stickMath';

/**
 * Floating joystick for touch and mouse (DESIGN §4): it appears under the thumb anywhere in
 * the lower part of the frame. Buttons sit above the canvas and take their own pointers.
 */
export class PointerStick {
  readonly value: StickVector = { dirX: 0, dirZ: -1, magnitude: 0 };
  active = false;
  lastPointerType = 'touch';

  private pointerId = -1;
  private originX = 0;
  private originY = 0;
  private knobX = 0;
  private knobY = 0;
  private shownX = Number.NaN;
  private shownY = Number.NaN;
  private shownKnobX = Number.NaN;
  private shownKnobY = Number.NaN;

  constructor(
    private readonly surface: HTMLElement,
    private readonly base: HTMLElement,
    private readonly knob: HTMLElement,
  ) {
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerup', this.onUp);
    surface.addEventListener('pointercancel', this.onUp);
    surface.addEventListener('lostpointercapture', this.onUp);
  }

  /** Releases the stick (pause, blur, mode change). */
  reset(): void {
    if (this.pointerId !== -1 && this.surface.hasPointerCapture(this.pointerId)) {
      this.surface.releasePointerCapture(this.pointerId);
    }
    this.pointerId = -1;
    this.active = false;
    this.value.magnitude = 0;
    this.base.classList.add('hidden');
  }

  /** Writes the joystick position to the DOM only when it changed. */
  updateView(): void {
    if (!this.active) return;
    if (this.originX !== this.shownX || this.originY !== this.shownY) {
      this.base.style.transform = `translate(${this.originX}px, ${this.originY}px)`;
      this.shownX = this.originX;
      this.shownY = this.originY;
    }
    if (this.knobX !== this.shownKnobX || this.knobY !== this.shownKnobY) {
      this.knob.style.transform = `translate(${this.knobX}px, ${this.knobY}px)`;
      this.shownKnobX = this.knobX;
      this.shownKnobY = this.knobY;
    }
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (this.pointerId !== -1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rect = this.surface.getBoundingClientRect();
    const y = e.clientY - rect.top;
    if (y < rect.height * inputTuning.stickZoneTop) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    this.lastPointerType = e.pointerType;
    this.surface.setPointerCapture(e.pointerId);
    this.originX = e.clientX - rect.left;
    this.originY = y;
    this.knobX = 0;
    this.knobY = 0;
    this.active = true;
    this.value.magnitude = 0;
    this.base.classList.remove('hidden');
    this.updateView();
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    const rect = this.surface.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let dx = px - this.originX;
    let dy = py - this.originY;
    const r = inputTuning.stickRadius;
    const len = Math.hypot(dx, dy);
    if (len > r) {
      if (inputTuning.followOrigin) {
        // Drag the origin along, so flicking back the other way responds at once.
        this.originX = px - (dx / len) * r;
        this.originY = py - (dy / len) * r;
      }
      dx = (dx / len) * r;
      dy = (dy / len) * r;
    }
    this.knobX = dx;
    this.knobY = dy;
    stickFromDrag(dx, dy, r, inputTuning.deadZone, this.value);
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.reset();
  };
}
