import { describe, expect, it } from 'vitest';
import { StickTracker, type StickTuning } from './stickTracker';

const W = 390;
const H = 844;
const t: StickTuning = { stickRadius: 70, deadZone: 0.12, stickZoneTop: 0.3, edgeMargin: 28 };

function started(x = 100, y = 700, id = 1): StickTracker {
  const s = new StickTracker();
  expect(s.down(id, x, y, W, H, t)).toBe(true);
  return s;
}

describe('StickTracker: anchor lock (DESIGN §4)', () => {
  it('locks the anchor where the finger lands and starts at rest', () => {
    const s = started(100, 700);
    expect(s.anchorX).toBe(100);
    expect(s.anchorY).toBe(700);
    expect(s.value.magnitude).toBe(0);
  });

  it('never moves the anchor, however far the finger drags', () => {
    const s = started(100, 700);
    s.move(1, 300, 700, t);
    s.move(1, 380, 400, t);
    s.move(1, 0, 840, t);
    expect(s.anchorX).toBe(100);
    expect(s.anchorY).toBe(700);
  });

  it('reverses at once after an overdrag (no origin to drag back)', () => {
    const s = started(100, 700);
    s.move(1, 300, 700, t);
    s.move(1, 50, 700, t);
    expect(s.value.dirX).toBeCloseTo(-1);
    expect(s.value.magnitude).toBeGreaterThan(0.5);
  });

  it('a new touch after release creates a new anchor', () => {
    const s = started(100, 700);
    s.release(1);
    expect(s.down(2, 250, 600, W, H, t)).toBe(true);
    expect(s.anchorX).toBe(250);
    expect(s.anchorY).toBe(600);
  });

  it('does not start in the HUD band at the top', () => {
    expect(new StickTracker().down(1, 100, H * 0.2, W, H, t)).toBe(false);
  });

  it('keeps the anchor inside the edge margin, with the knob still under the finger', () => {
    const s = started(5, 840);
    expect(s.anchorX).toBe(28);
    expect(s.anchorY).toBe(H - 28);
    expect(s.knobX).toBe(5 - 28);
    expect(s.knobY).toBe(840 - (H - 28));
  });
});

describe('StickTracker: clamping', () => {
  it('clamps the knob to the radius and caps magnitude at 1', () => {
    const s = started(100, 700);
    s.move(1, 100 + 300, 700 - 400, t);
    expect(Math.hypot(s.knobX, s.knobY)).toBeCloseTo(70);
    expect(s.knobX / s.knobY).toBeCloseTo(300 / -400);
    expect(s.value.magnitude).toBe(1);
  });

  it('scales magnitude with knob distance inside the radius', () => {
    const s = started(100, 700);
    s.move(1, 135, 700, t);
    expect(s.knobX).toBe(35);
    expect(s.value.magnitude).toBeCloseTo((0.5 - 0.12) / 0.88);
    expect(s.value.dirX).toBeCloseTo(1);
  });
});

describe('StickTracker: dead zone', () => {
  it('reads zero inside the dead zone but still moves the knob', () => {
    const s = started(100, 700);
    s.move(1, 105, 703, t);
    expect(s.value.magnitude).toBe(0);
    expect(s.knobX).toBe(5);
  });

  it('starts from zero just outside the dead zone', () => {
    const s = started(100, 700);
    s.move(1, 100, 700 - 70 * 0.12 - 0.5, t);
    expect(s.value.magnitude).toBeGreaterThan(0);
    expect(s.value.magnitude).toBeLessThan(0.02);
    expect(s.value.dirZ).toBeCloseTo(-1);
  });
});

describe('StickTracker: multi-pointer', () => {
  it('ignores a second pointer going down while the stick is held', () => {
    const s = started(100, 700, 1);
    s.move(1, 150, 700, t);
    expect(s.down(2, 300, 750, W, H, t)).toBe(false);
    expect(s.anchorX).toBe(100);
    expect(s.pointerId).toBe(1);
  });

  it('ignores moves and releases from other pointers (a thumb on Brake or Exit)', () => {
    const s = started(100, 700, 1);
    s.move(1, 150, 700, t);
    const mag = s.value.magnitude;
    expect(s.move(2, 0, 0, t)).toBe(false);
    expect(s.release(2)).toBe(false);
    expect(s.active).toBe(true);
    expect(s.knobX).toBe(50);
    expect(s.value.magnitude).toBe(mag);
  });

  it('a move before any touch does nothing', () => {
    const s = new StickTracker();
    expect(s.move(-1, 10, 10, t)).toBe(false);
    expect(s.active).toBe(false);
  });
});

describe('StickTracker: release and cancel', () => {
  it('up, cancel or lost capture on the owner returns to rest', () => {
    const s = started(100, 700, 7);
    s.move(7, 170, 700, t);
    expect(s.release(7)).toBe(true);
    expect(s.active).toBe(false);
    expect(s.value.magnitude).toBe(0);
    expect(s.knobX).toBe(0);
  });

  it('a later move from the released pointer is ignored (no stuck input)', () => {
    const s = started(100, 700, 7);
    s.release(7);
    expect(s.move(7, 170, 700, t)).toBe(false);
    expect(s.value.magnitude).toBe(0);
  });

  it('a double release (cancel then lost capture) is harmless', () => {
    const s = started(100, 700, 7);
    expect(s.release(7)).toBe(true);
    expect(s.release(7)).toBe(false);
    expect(s.down(8, 120, 650, W, H, t)).toBe(true);
  });

  it('reset (pause, blur, stale owner) frees the stick for the next touch', () => {
    const s = started(100, 700, 7);
    s.move(7, 170, 700, t);
    s.reset();
    expect(s.value.magnitude).toBe(0);
    expect(s.down(9, 200, 700, W, H, t)).toBe(true);
    expect(s.pointerId).toBe(9);
  });
});
