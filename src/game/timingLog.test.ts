import { describe, expect, it } from 'vitest';
import { TimingLog } from './timingLog';

describe('timing logger (DESIGN §11)', () => {
  it('records active time, paused and idle separately, and the run clock', () => {
    const log = new TimingLog();
    log.newRun('2026-12-06T10:00:00Z');
    log.begin('O1', 'Find a Fare', 45, 35, 60);
    for (let i = 0; i < 600; i++) log.tick(1 / 60, i < 120);
    log.addPaused(5);
    log.markAssist();
    log.finish();
    const r = log.run.rows[0];
    expect(r?.active).toBeCloseTo(10);
    expect(r?.idle).toBeCloseTo(2);
    expect(r?.paused).toBe(5);
    expect(r?.assist).toBe(true);
    expect(r?.end).toBeCloseTo(10);
    expect(log.run.clock).toBeCloseTo(10);
    expect(log.total).toBeCloseTo(10);
  });

  it('a restarted segment (reload mid-objective) replaces its unfinished row', () => {
    const log = new TimingLog();
    log.begin('intro', 'Welcome', 45, 30, 60);
    log.tick(3, false);
    log.begin('intro', 'Welcome', 45, 30, 60);
    expect(log.run.rows).toHaveLength(1);
    expect(log.run.rows[0]?.start).toBeCloseTo(3);
  });

  it('flags rows outside their range and skipped rows in the Markdown export', () => {
    const log = new TimingLog();
    log.begin('O2', 'Lost & Found', 40, 30, 50);
    log.tick(20, false);
    log.finish();
    log.begin('O3', 'First Upgrade', 45, 35, 55);
    log.tick(40, false);
    log.finish({ skipped: true });
    log.begin('O1', 'Find a Fare', 45, 35, 60);
    log.tick(45, false);
    log.finish({ graceful: true });
    const md = log.toMarkdown();
    expect(md).toContain('| O2 Lost & Found | 40 (30–50) | 20.0');
    expect(md).toContain('**NO**');
    expect(md).toContain('SKIPPED');
    expect(TimingLog.inRange(log.run.rows[2]!)).toBe(true);
    // Totals row: whole-shift time as m:ss and segments in range.
    expect(md).toContain('| **Total** (3/3 done) | 130 (2:10) | 105.0 (1:45) |');
    expect(md).toContain('| 1/3 |');
    expect(md).toContain('brief: 10–15 min');
    expect(TimingLog.inRange(log.run.rows[1]!)).toBe(false);
  });

  it('round-trips through JSON and rejects junk', () => {
    const log = new TimingLog();
    log.newRun('x');
    log.run.firstInputSec = 3.2;
    log.begin('O1', 'Find a Fare', 45, 35, 60);
    log.tick(1, false);
    expect(TimingLog.parse(JSON.parse(log.toJson()))).toEqual(log.run);
    expect(TimingLog.parse(null)).toBeNull();
    expect(TimingLog.parse({ v: 2 })).toBeNull();
    expect(TimingLog.parse({ v: 1, rows: 'no', clock: 0 })).toBeNull();
  });

  it('a restart in the same page measures first input from the new intro start, once', () => {
    const log = new TimingLog();
    log.newRun('load');
    log.markFirstInput(4.1);
    expect(log.run.firstInputSec).toBeCloseTo(4.1);
    // Reset progress 200 s into the page: the new run's clock starts there.
    log.newRun('restart', 200);
    expect(log.run.firstInputSec).toBeNull();
    log.markUnlock(203);
    log.markFirstInput(205.5);
    log.markFirstInput(260);
    expect(log.run.unlockSec).toBeCloseTo(3);
    expect(log.run.firstInputSec).toBeCloseTo(5.5);
    expect(log.toMarkdown()).toContain('5.5 s after the intro restart');
    // Old stored runs without an origin read as page open.
    const old = { ...log.run } as Partial<typeof log.run>;
    delete old.originSec;
    expect(TimingLog.parse(old)?.originSec).toBe(0);
  });
});
