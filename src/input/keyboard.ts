/**
 * Keyboard fallback for desktop reviewers (DESIGN §4): WASD/arrows, Space = handbrake,
 * E = exit, Esc/P = pause. Menus (the shop): Enter = confirm, Esc = close, Tab / 1–9 = select.
 * There is deliberately no enter-the-cab key (R1 needs the ring cue).
 */
export class Keyboard {
  up = false;
  down = false;
  left = false;
  right = false;
  brake = false;
  /** Edge flags, latched until consumed. */
  exitPressed = false;
  pausePressed = false;
  /** Menu edges: Enter, Esc, Tab (+1, Shift+Tab −1) and digit keys (1–9; 0 = none). */
  confirmPressed = false;
  cancelPressed = false;
  cycle = 0;
  digit = 0;
  /** True after any key, false after any pointer: lets hints show key icons later. */
  usedLast = false;

  constructor(target: Window) {
    target.addEventListener('keydown', this.onKey);
    target.addEventListener('keyup', this.onKey);
    target.addEventListener('pointerdown', () => (this.usedLast = false));
  }

  get anyMoveKey(): boolean {
    return this.up || this.down || this.left || this.right;
  }

  /** Drops all held keys (on blur the browser never sends keyup). */
  reset(): void {
    this.up = this.down = this.left = this.right = this.brake = false;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const down = e.type === 'keydown';
    let handled = true;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.up = down;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.down = down;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.left = down;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.right = down;
        break;
      case 'Space':
        this.brake = down;
        break;
      case 'KeyE':
        if (down && !e.repeat) this.exitPressed = true;
        break;
      case 'Escape':
        if (down && !e.repeat) this.cancelPressed = this.pausePressed = true;
        break;
      case 'KeyP':
        if (down && !e.repeat) this.pausePressed = true;
        break;
      case 'Enter':
      case 'NumpadEnter':
        if (down && !e.repeat) this.confirmPressed = true;
        break;
      case 'Tab':
        if (down) this.cycle = e.shiftKey ? -1 : 1;
        break;
      default:
        if (down && !e.repeat && e.code.startsWith('Digit') && e.code !== 'Digit0') this.digit = Number(e.code.slice(5));
        else handled = false;
    }
    if (handled) {
      this.usedLast = true;
      e.preventDefault();
    }
  };
}
