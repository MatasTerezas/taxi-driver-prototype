import { TIP_RULES, type RidesTuning, type TipRuleData, type TipRuleId } from '../config/rides';

/** Fare from the route length along the roads (DESIGN §7): base + per metre, whole dollars. */
export function computeFare(routeMeters: number, t: Pick<RidesTuning, 'fareBase' | 'farePerMeter'>): number {
  return Math.round(t.fareBase + Math.max(0, routeMeters) * t.farePerMeter);
}

/** Time a decent driver needs for the route, s. Tip rules drain after it. */
export function computeParTime(routeMeters: number, t: Pick<RidesTuning, 'parSpeed' | 'parGrace'>): number {
  return Math.max(0, routeMeters) / t.parSpeed + t.parGrace;
}

/** What a tip rule sees and changes during a ride. Owned by the ride; reused across rides. */
export interface TipState {
  fare: number;
  parTime: number;
  /** Ride time so far, s. */
  elapsed: number;
  /** False while the driver is out of the cab with the passenger waiting. */
  driverAboard: boolean;
  /** Current tip, $ (fractional while it drains; rounded at payout). */
  tip: number;
}

/**
 * A tip rule (DESIGN §7): one per passenger type. Strategies are picked by data (`kind`), so objectives
 * swap rules without code changes. Later rules (hurry, thrill, careful) read extra driving signals.
 */
export interface TipStrategy {
  start(s: TipState): void;
  update(s: TipState, dt: number): void;
}

function drainingStrategy(d: Extract<TipRuleData, { kind: 'draining' }>): TipStrategy {
  return {
    start(s) {
      s.tip = s.fare * d.startPct;
    },
    update(s, dt) {
      let rate = 0;
      if (!s.driverAboard) rate = d.waitDrainPctPerSec;
      else if (s.elapsed > s.parTime) rate = d.drainPctPerSec;
      if (rate > 0) s.tip = Math.max(0, s.tip - s.fare * rate * dt);
    },
  };
}

/** The largest tip a rule can pay, as a fraction of the fare (pacing bounds, DESIGN §7). */
export function tipMaxPct(id: TipRuleId): number {
  const d: TipRuleData = TIP_RULES[id];
  switch (d.kind) {
    case 'draining':
      return d.startPct;
  }
}

export function makeTipStrategy(data: TipRuleData): TipStrategy {
  switch (data.kind) {
    case 'draining':
      return drainingStrategy(data);
  }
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
