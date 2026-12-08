import { ridesTuning, roughTuning, TIP_RULES, type RidesTuning, type TipRuleData, type TipRuleId } from '../config/rides';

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
 * top speed, so upgrading doesn't make them trivial; the rest use the default par. `stops` = extra stops on
 * the way (errands, a carpool's first drop-off), each allowed `parStopSec`.
 */
export function parTimeFor(
  rule: TipRuleData,
  routeMeters: number,
  topSpeed: number,
  t: Pick<RidesTuning, 'parSpeed' | 'parGrace' | 'parStopSec'>,
  stops = 0,
): number {
  const extra = stops * t.parStopSec;
  if (rule.parFrac && topSpeed > 0) return Math.max(0, routeMeters) / (rule.parFrac * topSpeed) + t.parGrace + extra;
  return computeParTime(routeMeters, t) + extra;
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
  /** Draining rules: the full tip holds until this ride time, s (`tipHoldFrac` × par)... */
  holdTime: number;
  /** ...then drains at this rate, $/s (the start tip over `drainSec`). 0 = no time drain. */
  drainRate: number;
  /** Sideways acceleration smoothed over `roughTuning.lateralTau`, m/s² (swerves, not one-step spikes). */
  lateral: number;
}

export function newTipState(): TipState {
  return { fare: 0, parTime: 0, elapsed: 0, driverAboard: true, tip: 0, slices: 0, sliceCooldown: 0, slicesLost: 0, driftSec: 0, protect: false, holdTime: 0, drainRate: 0, lateral: 0 };
}

/**
 * A tip rule (DESIGN §7): one per passenger type, all data. One strategy reads every optional part of the
 * data: the full tip held through a grace, then a steady drain to zero (regular, in a hurry, VIP), growth per drift
 * second (thrill seeker, VIP), cargo slices lost to rough driving (careful) and an early-arrival bonus (in a hurry).
 */
export interface TipStrategy {
  start(s: TipState): void;
  update(s: TipState, dt: number, sig: TipSignals): void;
  /** Bonus added at the drop-off, $ (early arrival). */
  bonus(s: TipState): number;
}

/**
 * A move rough enough to cost a cake slice (DESIGN §9 O6): a real bump, a hard stop from speed or a hard
 * swerve. `lateral` = the smoothed sideways acceleration (`TipState.lateral`), so a one-step spike from a
 * wall scrape or a slip correction doesn't count as a swerve.
 */
export function isRough(sig: TipSignals, lateral: number, t: typeof roughTuning = roughTuning): boolean {
  const hardBrake = -sig.accelForward >= t.brakeFrac * sig.brakeDecel && sig.speed >= t.brakeMinSpeedFrac * sig.topSpeed;
  return sig.bump >= t.bumpSpeed || hardBrake || Math.abs(lateral) >= t.lateralPerTopSpeed * sig.topSpeed;
}

export function makeTipStrategy(d: TipRuleData, holdFrac: number = ridesTuning.tipHoldFrac): TipStrategy {
  const slices = d.slices ?? 0;
  const cap = Math.max(d.startPct, d.maxPct ?? d.startPct);
  return {
    start(s) {
      s.tip = s.fare * d.startPct;
      s.holdTime = s.parTime * holdFrac;
      s.drainRate = d.drainSec !== undefined ? s.tip / Math.max(1, d.drainSec) : 0;
      s.lateral = 0;
      s.slices = slices;
      s.sliceCooldown = 0;
      s.slicesLost = 0;
      s.driftSec = 0;
    },
    update(s, dt, sig) {
      // Aboard: nothing through the grace, then the steady drain; the driver out: the waiting drain (DESIGN §4).
      const loss = s.driverAboard ? (s.elapsed > s.holdTime ? s.drainRate : 0) : s.fare * d.waitDrainPctPerSec;
      if (loss > 0) s.tip = Math.max(0, s.tip - loss * dt);
      if (d.driftPctPerSec && sig.drifting && s.driverAboard) {
        s.driftSec += dt;
        s.tip = Math.min(s.fare * cap, s.tip + s.fare * d.driftPctPerSec * dt);
      }
      if (slices > 0) {
        s.lateral += (sig.accelLateral - s.lateral) * Math.min(1, dt / roughTuning.lateralTau);
        s.sliceCooldown = Math.max(0, s.sliceCooldown - dt);
        if (!s.protect && s.slices > 0 && s.sliceCooldown <= 0 && isRough(sig, s.lateral)) {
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
