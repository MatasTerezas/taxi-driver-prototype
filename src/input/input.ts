import { inputTuning } from '../config/input';
import { Keyboard } from './keyboard';
import { PointerStick } from './pointerStick';
import { keysToVector, smoothDirection, type StickVector } from './stickMath';

/**
 * The one thing controllers read (DESIGN §4). Raw DOM events never leave src/input/.
 * Direction is a unit vector on the ground plane, screen-relative (x east, z south).
 */
export interface InputState {
  dirX: number;
  dirZ: number;
  /** 0–1. 0 means "let go", which brakes the car. */
  magnitude: number;
  /** Brake/handbrake held (button or Space). */
  brake: boolean;
  /** Exit pressed since the last step (button or E). */
  exit: boolean;
}

/** Menu key edges since the last call (shop). */
export interface MenuKeys {
  confirm: boolean;
  cancel: boolean;
  /** +1 / −1 / 0 */
  cycle: number;
  /** 1–9, or 0 for none. */
  digit: number;
}

export interface InputElements {
  surface: HTMLElement;
  stickBase: HTMLElement;
  stickKnob: HTMLElement;
  brakeButton: HTMLElement;
  exitButton: HTMLElement;
}

export class Input {
  readonly state: InputState = { dirX: 0, dirZ: -1, magnitude: 0, brake: false, exit: false };

  private readonly stick: PointerStick;
  private readonly keyboard: Keyboard;
  private readonly keyTarget: StickVector = { dirX: 0, dirZ: -1, magnitude: 0 };
  private readonly keySmoothed: StickVector = { dirX: 0, dirZ: -1, magnitude: 0 };
  private brakeButtonHeld = false;
  private brakePointer = -1;
  private exitLatched = false;
  private anyInputSeen = false;

  constructor(private readonly els: InputElements) {
    this.stick = new PointerStick(els.surface, els.stickBase, els.stickKnob);
    this.keyboard = new Keyboard(window);

    const brake = els.brakeButton;
    brake.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.brakePointer = e.pointerId;
      brake.setPointerCapture(e.pointerId);
      this.setBrakeButton(true);
    });
    const releaseBrake = (e: PointerEvent): void => {
      if (e.pointerId !== this.brakePointer) return;
      this.brakePointer = -1;
      this.setBrakeButton(false);
    };
    brake.addEventListener('pointerup', releaseBrake);
    brake.addEventListener('pointercancel', releaseBrake);
    brake.addEventListener('lostpointercapture', releaseBrake);

    els.exitButton.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.exitLatched = true;
    });

    const seen = (): void => {
      this.anyInputSeen = true;
      this.inputCount++;
    };
    window.addEventListener('pointerdown', seen, { capture: true });
    window.addEventListener('keydown', seen, { capture: true });
  }

  /** Touches, clicks and key presses so far: first-input timing compares it with its value at a run start. */
  inputCount = 0;

  /** True once the player has touched, clicked or pressed anything (vibration needs a user gesture). */
  get hasHadInput(): boolean {
    return this.anyInputSeen;
  }

  get keyboardUsedLast(): boolean {
    return this.keyboard.usedLast;
  }

  /** Builds the input for one fixed step. Edge flags are consumed here. */
  sample(dt: number): InputState {
    const s = this.state;
    const kb = this.keyboard;
    keysToVector(kb.up, kb.down, kb.left, kb.right, this.keyTarget);
    smoothDirection(this.keySmoothed, this.keyTarget, inputTuning.keySmoothRate, dt);

    if (this.stick.active && this.stick.value.magnitude > 0) {
      s.dirX = this.stick.value.dirX;
      s.dirZ = this.stick.value.dirZ;
      s.magnitude = this.stick.value.magnitude;
    } else if (this.keySmoothed.magnitude > 0) {
      s.dirX = this.keySmoothed.dirX;
      s.dirZ = this.keySmoothed.dirZ;
      s.magnitude = 1;
    } else {
      s.magnitude = 0;
    }
    s.brake = this.brakeButtonHeld || kb.brake;
    s.exit = this.exitLatched || kb.exitPressed;
    this.exitLatched = false;
    kb.exitPressed = false;
    return s;
  }

  /** Pause key edge; polled per frame because steps don't run while paused. */
  consumePause(): boolean {
    const p = this.keyboard.pausePressed;
    this.keyboard.pausePressed = false;
    return p;
  }

  /** Menu key edges, polled per frame like pause. Clears them. */
  consumeMenu(out: MenuKeys): MenuKeys {
    const kb = this.keyboard;
    out.confirm = kb.confirmPressed;
    out.cancel = kb.cancelPressed;
    out.cycle = kb.cycle;
    out.digit = kb.digit;
    kb.confirmPressed = kb.cancelPressed = false;
    kb.cycle = kb.digit = 0;
    return out;
  }

  /** Called per frame to move the on-screen stick. */
  updateView(): void {
    this.stick.updateView();
  }

  /** Drops everything held: used on pause, blur and when buttons hide. */
  releaseAll(): void {
    this.stick.reset();
    this.keyboard.reset();
    this.setBrakeButton(false);
    this.brakePointer = -1;
    this.exitLatched = false;
    this.keyboard.exitPressed = false;
  }

  private setBrakeButton(held: boolean): void {
    if (this.brakeButtonHeld === held) return;
    this.brakeButtonHeld = held;
    this.els.brakeButton.classList.toggle('pressed', held);
  }
}
