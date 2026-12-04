/**
 * DOM HUD state (DESIGN §4): Brake only while driving, Exit only when the cab has been stopped
 * for 0.3 s. Writes to the DOM only when a value changes.
 */
export class Hud {
  private brakeShown = false;
  private exitShown = false;

  constructor(
    private readonly brake: HTMLElement,
    private readonly exit: HTMLElement,
  ) {}

  update(driving: boolean, canExit: boolean): void {
    const showBrake = driving;
    const showExit = driving && canExit;
    if (showBrake !== this.brakeShown) {
      this.brakeShown = showBrake;
      this.brake.classList.toggle('hidden', !showBrake);
    }
    if (showExit !== this.exitShown) {
      this.exitShown = showExit;
      this.exit.classList.toggle('hidden', !showExit);
    }
  }
}

/** Grabs a required element or fails loudly at startup (never mid-game). */
export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing #${id} in index.html`);
  return e as T;
}
