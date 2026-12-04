/**
 * DESIGN §10 stuck detector: input held, but the car stays slow against a wall for a while →
 * report it once so the controller can nudge the car free. Pure, no world access.
 */
export class UnstickDetector {
  private wedgedFor = 0;

  /** Returns true on the step the car should be nudged; the timer then restarts. */
  update(
    dt: number,
    inputMagnitude: number,
    speed: number,
    touchingWall: boolean,
    t: { unstickTime: number; unstickSpeed: number; unstickMinInput: number },
  ): boolean {
    const wedged = touchingWall && inputMagnitude >= t.unstickMinInput && speed < t.unstickSpeed;
    if (!wedged) {
      this.wedgedFor = 0;
      return false;
    }
    this.wedgedFor += dt;
    if (this.wedgedFor >= t.unstickTime) {
      this.wedgedFor = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.wedgedFor = 0;
  }
}
