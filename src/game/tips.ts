import { roughTuning, TIP_RULES, type RidesTuning, type TipRuleData, type TipRuleId } from '../config/rides';

/** Fare from the route length along the roads (DESIGN §7): base + per metre, whole dollars. */
export function computeFare(routeMeters: number, t: Pick<RidesTuning, 'fareBase' | 'farePerMeter'>): number {
  return Math.round(t.fareBase + Math.max(0, routeMeters) * t.farePerMeter);
}

/** Time a decent driver needs for the route, s. Tip rules drain after it. */
export function computeParTime(routeMeters: number, t: Pick<RidesTuning, 'parSpeed' | 'parGrace'>): number {
  return Math.max(0, routeMeters) / t.parSpeed + t.parGrace;
}

/**
 * Par time for a rule (DESIGN §7): rules with `parFrac` (in a hurry, VIP) measure it against the cab's own
 * top speed, so upgrading doesn't make them trivial; the rest use the default par.
 */
export function parTimeFor(rule: TipRuleData, routeMeters: number, topSpeed: number, t: Pick<RidesTuning, 'parSpeed' | 'parGrace'>): number {
  if (rule.parFrac && topSpeed > 0) return Math.max(0, routeMeters) / (rule.parFrac * topSpeed) + t.parGrace;
  return computeParTime(routeMeters, t);
}

/** Driving signals a tip rule reads each step (from the cab, DESIGN §7). */
export interface TipSignals {
  drifting: boolean;
  /** Impact speed into a wall or traffic this step, m/s (0 = none). */
  bump: number;
  /** Forward acceleration, m/s² (negative = braking). */
  accelForward: number;
  /** Sideways acceleration, m/s². */
  accelLateral: number;
  /** Cab speed, its top speed and release brake (m/s, m/s²): rough-driving thresholds scale with them. */
  speed: number;
  topSpeed: number;
  brakeDecel: number;
}

/** What a tip rule sees and changes during a ride. Owned by the ride; reused across rides. */
export interface TipState {
  fare: number;
  parTime: number;
  /** Ride time so far, s. */
  elapsed: number;
  /** False while the driver is out of the cab with the passenger waiting. */
  driverAboard: boolean;
  /** Current tip, $ (fractional while it changes; rounded at payout). */
  tip: number;
  /** Cargo slices left (careful passenger), and seconds until the next one can be lost. */
  slices: number;
  sliceCooldown: number;
  /** Slices lost so far this ride (views compare it to spot a new loss). */
  slicesLost: number;
  /** Seconds of drifting so far this ride (thrill seeker). */
  driftSec: number;
  /** Assist (DESIGN §9 O6): the cargo stops losing slices. */
  protect: boolean;
}

export function newTipState(): TipState {
  return { fare: 0, parTime: 0, elapsed: 0, driverAboard: true, tip: 0, slices: 0, sliceCooldown: 0, slicesLost: 0, driftSec: 0, protect: false };
}

/**
 * A tip rule (DESIGN §7): one per passenger type, all data. One strategy reads every optional part of the
 * data: a drain after par time (regular, in a hurry), growth per drift second (thrill seeker), cargo slices
 * lost to rough driving (careful), an early-arrival bonus (in a hurry) and any mix of them (VIP).
 */
export interface TipStrategy {
  start(s: TipState): void;
  update(s: TipState, dt: number, sig: TipSignals): void;
  /** Bonus added at the drop-off, $ (early arrival). */
  bonus(s: TipState): number;
}

/** A move rough enough to cost a cake slice: a bump, a hard brake or a hard swerve (DESIGN §9 O6). */
export function isRough(sig: TipSignals, t: typeof roughTuning = roughTuning): boolean {
  const hardBrake = -sig.accelForward >= t.brakeFrac * sig.brakeDecel && sig.speed >= t.brakeMinSpeedFrac * sig.topSpeed;
  return sig.bump >= t.bumpSpeed || hardBrake || Math.abs(sig.accelLateral) >= t.lateralPerTopSpeed * sig.topSpeed;
}

export function makeTipStrategy(d: TipRuleData): TipStrategy {
  const slices = d.slices ?? 0;
  const cap = Math.max(d.startPct, d.maxPct ?? d.startPct);
  return {
    start(s) {
      s.tip = s.fare * d.startPct;
      s.slices = slices;
      s.sliceCooldown = 0;
      s.slicesLost = 0;
      s.driftSec = 0;
    },
    update(s, dt, sig) {
      let rate = 0;
      if (!s.driverAboard) rate = d.waitDrainPctPerSec;
      else if (s.elapsed > s.parTime) rate = d.drainPctPerSec;
      if (rate > 0) s.tip = Math.max(0, s.tip - s.fare * rate * dt);
      if (d.driftPctPerSec && sig.drifting && s.driverAboard) {
        s.driftSec += dt;
        s.tip = Math.min(s.fare * cap, s.tip + s.fare * d.driftPctPerSec * dt);
      }
      if (slices > 0) {
        s.sliceCooldown = Math.max(0, s.sliceCooldown - dt);
        if (!s.protect && s.slices > 0 && s.sliceCooldown <= 0 && isRough(sig)) {
          s.slices--;
          s.slicesLost++;
          s.sliceCooldown = roughTuning.cooldown;
          s.tip = Math.max(0, s.tip - (s.fare * d.startPct) / slices);
        }
      }
    },
    bonus(s) {
      return d.earlyBonusPct && s.elapsed <= s.parTime ? s.fare * d.earlyBonusPct : 0;
    },
  };
}

/** The largest tip a rule can pay, as a fraction of the fare (pacing bounds, DESIGN §7). */
export function tipMaxPct(id: TipRuleId): number {
  const d: TipRuleData = TIP_RULES[id];
  return Math.max(d.startPct, d.maxPct ?? 0) + (d.earlyBonusPct ?? 0);
}

/** One strategy object per rule id, built once (no allocation per ride). */
const strategies = new Map<TipRuleId, TipStrategy>();

export function tipStrategy(id: TipRuleId): TipStrategy {
  let s = strategies.get(id);
  if (!s) {
    s = makeTipStrategy(TIP_RULES[id]);
    strategies.set(id, s);
  }
  return s;
}
