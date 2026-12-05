import type { ShopTuning } from '../config/shop';

/**
 * When the garage shop is open (DESIGN §4 Shop). Pure and derived from the cab every step, so it can't
 * get stuck: stop on the pad → open; drive off, leave the pad or get out → closed. Closing it by hand
 * keeps it shut until the cab moves or leaves the pad, so it doesn't pop straight back up.
 */
export class ShopGate {
  open = false;
  private dismissed = false;

  constructor(private readonly t: Pick<ShopTuning, 'openDelay' | 'closeSpeed'>) {}

  /** Returns true when `open` changed this step. */
  update(onPad: boolean, driving: boolean, speed: number, stoppedTime: number): boolean {
    const was = this.open;
    const away = !onPad || !driving || speed > this.t.closeSpeed;
    if (away) {
      this.open = false;
      this.dismissed = false;
    } else if (!this.open && !this.dismissed && stoppedTime >= this.t.openDelay) {
      this.open = true;
    }
    return this.open !== was;
  }

  /** Close button / Esc. */
  dismiss(): void {
    this.open = false;
    this.dismissed = true;
  }

  reset(): void {
    this.open = false;
    this.dismissed = false;
  }
}
