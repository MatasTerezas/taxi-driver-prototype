/**
 * Thin Web Audio wrapper (DESIGN §2): synthesized placeholders, no files, no library.
 * Created on the first user gesture (iOS/Chrome autoplay rules). If Web Audio is missing or
 * fails, every call is a no-op and the game runs silently (DESIGN §10).
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private paused = false;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  // Engine
  private engineGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  // Tire squeal
  private skidGain: GainNode | null = null;
  private skidFilter: BiquadFilterNode | null = null;

  constructor() {
    // iOS Safari only lets audio start inside a gesture it trusts (touchend / click, not always pointerdown),
    // and it can leave the context 'interrupted' after a call or an app switch. So every gesture retries until
    // the context runs; the listeners stay (cheap) for the next interruption.
    const unlock = (): void => {
      this.init();
      const ctx = this.ctx;
      if (ctx && ctx.state !== 'running' && !this.paused) void ctx.resume().catch(() => undefined);
    };
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
      window.addEventListener(type, unlock, { capture: true, passive: true });
    }
  }

  get ready(): boolean {
    return this.ctx !== null;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) void this.ctx.suspend().catch(() => undefined);
    else void this.ctx.resume().catch(() => undefined);
  }

  /**
   * Per-frame engine and skid update. `speed01` is 0–1 of top speed, `throttle` the stick
   * magnitude, `slip` 0–1. Uses setTargetAtTime only: no node creation per frame.
   */
  updateDriving(driving: boolean, speed01: number, throttle: number, slip: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.engineGain || !this.engineOscA || !this.engineOscB || !this.engineFilter) return;
    const now = ctx.currentTime;
    const base = 48 + speed01 * 110 + throttle * 14;
    this.engineOscA.frequency.setTargetAtTime(base, now, 0.06);
    this.engineOscB.frequency.setTargetAtTime(base * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(380 + speed01 * 1400 + throttle * 300, now, 0.08);
    this.engineGain.gain.setTargetAtTime(driving ? 0.07 + throttle * 0.05 : 0, now, 0.12);
    if (this.skidGain && this.skidFilter) {
      this.skidGain.gain.setTargetAtTime(driving ? Math.min(1, slip) * 0.09 : 0, now, 0.05);
      this.skidFilter.frequency.setTargetAtTime(900 + slip * 600, now, 0.05);
    }
  }

  /** Soft "boing" for bumps: pitch falls, louder for harder hits. */
  bump(strength01: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.12 + strength01 * 0.2, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /** Car door thunk (enter/exit). */
  door(): void {
    this.noiseBurst(0.09, 'lowpass', 500, 0.3);
  }

  /** Drift-boost whoosh. */
  boost(strength01: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(600, now);
    f.frequency.exponentialRampToValueAtTime(2600, now + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.1 + strength01 * 0.12, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    src.connect(f).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + 0.45);
  }

  /** Cash "ka-ching" (DESIGN §6.5): two bright blips, a third for a tip. */
  coin(withTip: boolean): void {
    this.blip(1320, 0, 0.09, 0.16);
    this.blip(1760, 0.07, 0.16, 0.16);
    if (withTip) this.blip(2350, 0.16, 0.2, 0.12);
  }

  /** A passenger starts boarding: a soft rising two-note chime. */
  chime(): void {
    this.blip(660, 0, 0.12, 0.1);
    this.blip(880, 0.09, 0.18, 0.1);
  }

  /** Purchase fanfare: a quick rising arpeggio, then the coin. */
  purchase(): void {
    this.blip(784, 0, 0.12, 0.13);
    this.blip(988, 0.07, 0.12, 0.13);
    this.blip(1175, 0.14, 0.12, 0.13);
    this.blip(1568, 0.21, 0.32, 0.15);
    this.noiseBurst(0.12, 'highpass', 4000, 0.05);
  }

  /** An errand stop made (DESIGN §9 v1.2): a bright two-note ding. */
  errand(): void {
    this.blip(988, 0, 0.1, 0.12);
    this.blip(1480, 0.06, 0.16, 0.12);
  }

  /** O6: a cake slice lost: a soft low squish. */
  squish(): void {
    this.noiseBurst(0.18, 'lowpass', 600, 0.22);
    this.blip(150, 0, 0.16, 0.1);
  }

  /** O8: the rush-hour buzzer. */
  buzzer(): void {
    this.blip(330, 0, 0.32, 0.14);
    this.blip(262, 0.3, 0.45, 0.14);
  }

  /** Can't afford it: one soft low "bonk". */
  deny(): void {
    this.blip(196, 0, 0.14, 0.12);
  }

  private blip(freq: number, delay: number, duration: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(volume, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noiseBurst(duration: number, type: BiquadFilterType, freq: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private init(): void {
    if (this.ctx) return;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 1);
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      // Engine: saw + sub square through a lowpass; pitch and brightness follow speed.
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.Q.value = 2;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOscA = ctx.createOscillator();
      this.engineOscA.type = 'sawtooth';
      this.engineOscB = ctx.createOscillator();
      this.engineOscB.type = 'square';
      this.engineOscA.connect(this.engineFilter);
      this.engineOscB.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain).connect(this.master);
      this.engineOscA.start();
      this.engineOscB.start();

      // Tire squeal: looped band-passed noise.
      const skid = ctx.createBufferSource();
      skid.buffer = this.noise;
      skid.loop = true;
      this.skidFilter = ctx.createBiquadFilter();
      this.skidFilter.type = 'bandpass';
      this.skidFilter.Q.value = 6;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      skid.connect(this.skidFilter).connect(this.skidGain).connect(this.master);
      skid.start();
    } catch (err) {
      console.warn('Audio disabled:', err);
      this.ctx = null;
    }
  }
}
