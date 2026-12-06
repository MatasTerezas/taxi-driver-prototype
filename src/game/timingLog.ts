/**
 * Timing logger (R4 "measured", DESIGN §11). One row per segment (intro, O1, O2, ...): start and end on the
 * run clock, active duration (paused time excluded), paused and idle time, and flags for the assist, the
 * graceful 90 s end and debug skips. Pure: the caller feeds it time and persists `run` as JSON.
 */
export interface TimingRow {
  id: string;
  name: string;
  /** Target and accepted range from the objective data, s. */
  target: number;
  min: number;
  max: number;
  /** Run clock (active seconds since the run began) at start and end; end is null while running. */
  start: number;
  end: number | null;
  /** Active seconds in this segment. */
  active: number;
  /** Wall seconds spent paused during it (not in `active`). */
  paused: number;
  /** Active seconds without any input (a player who stops touching the screen, DESIGN §8). */
  idle: number;
  assist: boolean;
  graceful: boolean;
  /** Skipped from ?debug: never counts as a measurement. */
  skipped: boolean;
}

export interface TimingRun {
  v: 1;
  /** When the run began (ISO date), to tell runs apart in exports. */
  startedAt: string;
  /**
   * When the intro started, s on the page clock (`performance.now()`): 0 = page open (fresh load or reload).
   * A Reset progress or Restart objectives in the same page starts a new run at that moment, so its first
   * input is measured from the new intro start, not from page open (phase 6).
   */
  originSec: number;
  /** Seconds from `originSec` to the input unlock and to the first input after it (intro runs only). */
  unlockSec: number | null;
  firstInputSec: number | null;
  /** Active seconds since the run began. */
  clock: number;
  rows: TimingRow[];
}

export const TIMING_KEY = 'taxi-timing-v1';

export class TimingLog {
  run: TimingRun;

  constructor(run?: TimingRun) {
    this.run = run ?? TimingLog.fresh('');
  }

  static fresh(startedAt: string, originSec = 0): TimingRun {
    return { v: 1, startedAt, originSec, unlockSec: null, firstInputSec: null, clock: 0, rows: [] };
  }

  /** Reads a stored run; anything malformed gives null (the caller starts a fresh one). */
  static parse(raw: unknown): TimingRun | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Partial<TimingRun>;
    if (r.v !== 1 || !Array.isArray(r.rows) || typeof r.clock !== 'number' || !Number.isFinite(r.clock)) return null;
    const rows = r.rows.filter(
      (x): x is TimingRow =>
        !!x && typeof x === 'object' && typeof (x as TimingRow).id === 'string' && Number.isFinite((x as TimingRow).active),
    );
    return {
      v: 1,
      startedAt: typeof r.startedAt === 'string' ? r.startedAt : '',
      originSec: typeof r.originSec === 'number' && Number.isFinite(r.originSec) ? r.originSec : 0,
      unlockSec: typeof r.unlockSec === 'number' ? r.unlockSec : null,
      firstInputSec: typeof r.firstInputSec === 'number' ? r.firstInputSec : null,
      clock: r.clock,
      rows,
    };
  }

  /** A new run; `originSec` is the page-clock time of the intro start (0 = page open). */
  newRun(startedAt: string, originSec = 0): void {
    this.run = TimingLog.fresh(startedAt, originSec);
  }

  /** Records the input unlock at page-clock `nowSec` (relative to the run's origin). */
  markUnlock(nowSec: number): void {
    this.run.unlockSec = Math.max(0, nowSec - this.run.originSec);
  }

  /** Records the first input at page-clock `nowSec`; later calls change nothing. */
  markFirstInput(nowSec: number): void {
    if (this.run.firstInputSec === null) this.run.firstInputSec = Math.max(0, nowSec - this.run.originSec);
  }

  get current(): TimingRow | null {
    const last = this.run.rows[this.run.rows.length - 1];
    return last && last.end === null ? last : null;
  }

  /**
   * Starts a segment. An unfinished row (the page was reloaded mid-objective, which restarts it) is
   * dropped, so every row is one uninterrupted attempt.
   */
  begin(id: string, name: string, target: number, min: number, max: number): void {
    if (this.current) this.run.rows.pop();
    this.run.rows.push({
      id,
      name,
      target,
      min,
      max,
      start: this.run.clock,
      end: null,
      active: 0,
      paused: 0,
      idle: 0,
      assist: false,
      graceful: false,
      skipped: false,
    });
  }

  /** One active step. */
  tick(dt: number, idle: boolean): void {
    this.run.clock += dt;
    const row = this.current;
    if (!row) return;
    row.active += dt;
    if (idle) row.idle += dt;
  }

  addPaused(seconds: number): void {
    const row = this.current;
    if (row) row.paused += seconds;
  }

  markAssist(): void {
    const row = this.current;
    if (row) row.assist = true;
  }

  finish(opts: { graceful?: boolean; skipped?: boolean } = {}): void {
    const row = this.current;
    if (!row) return;
    row.end = this.run.clock;
    row.graceful = opts.graceful ?? false;
    row.skipped = opts.skipped ?? false;
  }

  /** A finished, unskipped row inside its range. */
  static inRange(row: TimingRow): boolean {
    return row.end !== null && !row.skipped && row.active >= row.min && row.active <= row.max;
  }

  /** Total active time of finished rows, s. */
  get total(): number {
    let t = 0;
    for (const r of this.run.rows) if (r.end !== null) t += r.active;
    return t;
  }

  /** Markdown table for the README / docs/PLAYTEST.md (DESIGN §11). */
  toMarkdown(): string {
    const f = (n: number): string => n.toFixed(1);
    const from = this.run.originSec > 0 ? 'the intro restart' : 'page open';
    const lines = [
      `Run ${this.run.startedAt || '(undated)'}: first input ${this.run.firstInputSec === null ? 'n/a' : `${f(this.run.firstInputSec)} s`} after ${from}` +
        ` (input unlocked at ${this.run.unlockSec === null ? 'n/a' : `${f(this.run.unlockSec)} s`}); total ${f(this.total)} s active` +
        ` (${clock(this.total)}; brief: 10–15 min).`,
      '',
      '| Segment | Target (range) | Active s | Paused s | Idle s | Assist | 90 s end | Skipped | In range |',
      '|---|---|---|---|---|---|---|---|---|',
    ];
    for (const r of this.run.rows) {
      const done = r.end !== null;
      lines.push(
        `| ${r.id} ${r.name} | ${r.target} (${r.min}–${r.max}) | ${f(r.active)}${done ? '' : ' (running)'} | ${f(r.paused)} | ${f(r.idle)} | ` +
          `${r.assist ? 'yes' : '-'} | ${r.graceful ? 'yes' : '-'} | ${r.skipped ? 'SKIPPED' : '-'} | ${done ? (TimingLog.inRange(r) ? 'yes' : '**NO**') : '-'} |`,
      );
    }
    // Totals (phase 6): the whole shift against the targets, and how many segments landed in range.
    const rows = this.run.rows;
    const finished = rows.filter((r) => r.end !== null);
    const sum = (k: 'target' | 'active' | 'paused' | 'idle'): number => rows.reduce((s, r) => s + r[k], 0);
    const count = (p: (r: TimingRow) => boolean): number => rows.filter(p).length;
    lines.push(
      `| **Total** (${finished.length}/${rows.length} done) | ${sum('target')} (${clock(sum('target'))}) | ${f(sum('active'))} (${clock(sum('active'))}) | ` +
        `${f(sum('paused'))} | ${f(sum('idle'))} | ${count((r) => r.assist)} | ${count((r) => r.graceful)} | ${count((r) => r.skipped)} | ` +
        `${count((r) => TimingLog.inRange(r))}/${finished.length} |`,
    );
    return lines.join('\n');
  }

  toJson(): string {
    return JSON.stringify(this.run, null, 2);
  }
}

/** Seconds as m:ss. */
function clock(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
