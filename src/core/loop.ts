/**
 * Fixed 60 Hz simulation with render interpolation (DESIGN §12), so handling feels the same
 * on 60, 90 and 120 Hz screens.
 */
export const FIXED_DT = 1 / 60;
/** Caps catch-up after a stall (tab switch, GC), so the sim never spirals. */
const MAX_STEPS_PER_FRAME = 5;

export interface LoopCallbacks {
  /** One fixed simulation step. */
  step(dt: number): void;
  /** Once per animation frame. `alpha` is how far we are between the last two steps (0–1). */
  render(alpha: number, frameDt: number): void;
}

export class FixedLoop {
  private accumulator = 0;
  private last = 0;
  private running = false;
  private rafId = 0;
  paused = false;

  constructor(private readonly cb: LoopCallbacks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);
    const frameDt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;

    if (!this.paused) {
      this.accumulator += frameDt;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
        this.cb.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;
    }
    this.cb.render(this.paused ? 1 : this.accumulator / FIXED_DT, this.paused ? 0 : frameDt);
  };
}
