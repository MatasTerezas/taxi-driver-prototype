/**
 * R1 get-in cue: a ring that fills while the player stands at the door and drains fast when
 * they walk away. After getting out it stays disarmed until the player has left the door area,
 * so stepping out never bounces you straight back in.
 */
export class EnterRing {
  /** 0–1. */
  progress = 0;
  private armed = true;

  /** Returns true on the step the ring completes. */
  update(dt: number, inRange: boolean, fillTime: number, drainTime: number): boolean {
    if (!this.armed) {
      if (!inRange) this.armed = true;
      this.progress = 0;
      return false;
    }
    if (inRange) {
      this.progress = Math.min(1, this.progress + dt / fillTime);
    } else {
      this.progress = Math.max(0, this.progress - dt / drainTime);
    }
    if (this.progress >= 1) {
      this.progress = 0;
      return true;
    }
    return false;
  }

  /** Call when the player steps out of the cab. */
  disarm(): void {
    this.armed = false;
    this.progress = 0;
  }

  reset(): void {
    this.armed = true;
    this.progress = 0;
  }
}
