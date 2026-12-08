/**
 * Ride system tuning (R2, DESIGN §4, §7, §10). Flat numbers, so lil-gui and the JSON export see them.
 * Distances in m, times in s, money in $.
 */
export const ridesTuning = {
  // --- Hailing passengers (free roam) ---
  /** Hailing passengers kept in town at once (DESIGN §12 caps waiting passengers at 4). */
  maxHailing: 3,
  /** Seconds between spawns while below maxHailing. */
  spawnInterval: 2.5,
  /** Spawn no closer to the cab than this (not on top of the player)... */
  spawnMinDistance: 25,
  /** ...and preferably no farther than this (findable). Relaxed if nothing fits. */
  spawnMaxDistance: 120,
  /** Keep hailing passengers this far apart, so each gets its own street corner. */
  spawnSpacing: 30,
  /** A hailing passenger this old and this far from the cab is replaced elsewhere (DESIGN §10). */
  hailTimeout: 90,
  hailDespawnDistance: 50,

  // --- Pickup ---
  /**
   * Stop with the cab centre this close to a hailing passenger to pick them up. DESIGN said ~6 m; at the
   * Engine Lv5 top speed (26.5 m/s) a release stops in ~9.4 m, so 8 m keeps an early release from
   * overshooting (Lv0: 3.7 m). Release windows per level are tested in config.test.ts.
   */
  pickupRadius: 8,
  /** The cab must be stopped this long first, so rolling past doesn't count. */
  stopConfirmTime: 0.1,
  /** Passenger walk speed to the door; boarding time = distance / speed, clamped. */
  boardWalkSpeed: 7,
  boardMinTime: 0.5,
  boardMaxTime: 1.2,
  /** Driving faster than this during boarding cancels it; the passenger walks back. */
  boardCancelSpeed: 1.5,
  /** Walking speed of passengers going back to their spot or leaving after a ride. */
  walkSpeed: 3.5,

  // --- Destination and route ---
  /** Ride length along the roads, m. Fare and par time follow it. */
  rideMinDistance: 120,
  rideMaxDistance: 320,
  /** Drop-off zone radius around its centre on the road, m. */
  dropRadius: 4.5,
  /** The zone sits this far from the road-tile centre toward the curb, m. */
  dropCurbOffset: 2,
  /** After a drop-off the passenger walks to the curb, then fades out. */
  leaveTime: 0.9,
  fadeTime: 0.35,

  // --- Fare (DESIGN §7: ~$10–25 per ride) ---
  fareBase: 6,
  farePerMeter: 0.05,
  /**
   * Par time = route length / parSpeed + parGrace. Average speed incl. corners, not top speed. 8 (was 10)
   * so a Lv0 driver (top 14.9 m/s) can beat par and keep the tip.
   */
  parSpeed: 8,
  parGrace: 4,
  /**
   * Par time added per extra stop on the way (an errand, a carpool's first drop-off), s. 5 (phase 8, was 3): a real
   * stop costs slowing down, the stop and a launch; measured with the fast bot (bot.test.ts competent full tip).
   */
  parStopSec: 5,
  /**
   * Draining tips hold the full tip for this share of par time, then drain (phase 8). Phase 6 held it to par
   * (a bit too forgiving), phase 7 drained from the first second (a full tip was out of reach). A competent
   * driver (1.3 × the fastest run) keeps the full tip: tested on the real sim in bot.test.ts.
   */
  tipHoldFrac: 0.9,
  /**
   * Objective rides are sized in seconds, not metres (DESIGN §9 v1.0): the driven route is at least the
   * objective's *fastest* seconds × the cab's effective top speed, so the 30 s floor holds at any level.
   * Up to this fraction longer, so drop-offs vary.
   */
  routeSlack: 0.25,
  /** Most errand stops one ride can have (objective data, DESIGN §9 v1.2). */
  maxErrands: 2,
  /**
   * Errand stops and the drop-off sit at least this many road tiles from each other and from the pickup, so a
   * ride never revisits a corner; the drop-off prefers not to lead back toward the pickup.
   */
  errandMinLegTiles: 5,
  /** Random tries at an errand route before falling back to the longest drive available. */
  errandTries: 6,
  /**
   * A typical first-timer's average speed as a fraction of top speed, corners, launches and stops included.
   * Only for estimates (DESIGN §9 targets, the bot's "slow run"); calibrated from the phase 5 phone timings.
   */
  cruiseSpeedFrac: 0.75,
  /** The intro's 60 s guard grows the drop-off zone by this much (DESIGN §8). */
  assistDropScale: 2.2,

  // --- Pooling ---
  /** Passenger slots: maxHailing + 1 riding + 1 leaving + a carpool friend leaving first. */
  passengerPool: 6,
};

export type RidesTuning = typeof ridesTuning;

/**
 * Tip rules as data (DESIGN §7): one per passenger type; objectives pick one by id. One strategy in
 * src/game/tips.ts reads every optional part. Percentages are of the fare.
 * Phase 8: a draining tip holds in full through a grace period (`tipHoldFrac` × par), then drains steadily to
 * zero over `drainSec` (phase 6 held to par, then crashed; phase 7 drained from boarding, phone tests).
 */
export const TIP_RULES = {
  /** Regular townsfolk: +50 %, held through the grace, then a slow drain to zero over 25 s. */
  regular: { kind: 'regular', startPct: 0.5, drainSec: 25, waitDrainPctPerSec: 0.03 },
  /** In a hurry (O4): a big tip, a grace from the cab's own top speed, then a fast drain (12 s to zero); early = bonus.
   *  parFrac 0.6 (phase 8, was 0.7): the fast bot × 1.3 kept the full tip only from 0.6. */
  hurry: { kind: 'hurry', startPct: 0.8, drainSec: 12, waitDrainPctPerSec: 0.08, parFrac: 0.6, earlyBonusPct: 0.2 },
  /** Thrill seeker (O5): starts small and grows with every second of drifting ("Wheee!"). No time drain. */
  thrill: { kind: 'thrill', startPct: 0.1, waitDrainPctPerSec: 0.03, driftPctPerSec: 0.25, maxPct: 1 },
  /** Careful (O6, grandma's cake): six slices; a real bump, a hard stop from speed or a hard swerve costs one. No time drain. */
  careful: { kind: 'careful', startPct: 0.6, waitDrainPctPerSec: 0.03, slices: 6 },
  /** VIP (O10): be quick (a grace from the cab's top speed, then 20 s to zero) and stylish (drifts add to it).
   *  parFrac 0.55 (phase 8, was 0.6): a three-leg finale; the fast bot × 1.3 keeps the full tip. */
  vip: { kind: 'vip', startPct: 0.5, drainSec: 20, waitDrainPctPerSec: 0.05, parFrac: 0.55, driftPctPerSec: 0.15, maxPct: 1 },
} as const satisfies Record<string, TipRuleData>;

export type TipRuleId = keyof typeof TIP_RULES;

export interface TipRuleData {
  /** Passenger type label (HUD styling, docs). */
  kind: string;
  startPct: number;
  /** Draining tip: after the hold (`tipHoldFrac` × par) the starting tip drains linearly to zero over this, s. */
  drainSec?: number;
  /** Drain per second while the driver is out of the cab with the passenger waiting (DESIGN §4). */
  waitDrainPctPerSec: number;
  /** Par time from the cab's own top speed: route ÷ (parFrac × top speed) + grace. */
  parFrac?: number;
  /** Bonus at the drop-off when delivered within par. */
  earlyBonusPct?: number;
  /** Growth per second of drifting, up to `maxPct`. */
  driftPctPerSec?: number;
  maxPct?: number;
  /** Cargo slices: rough driving loses one (startPct ÷ slices of the fare). */
  slices?: number;
}

/**
 * Rough driving (DESIGN §9 O6): what costs a slice of the careful passenger's cake. Thresholds scale with the
 * cab's own top speed and brake, because upgrades multiply the forces. Phase 7 recalibration (the phone test
 * lost slices on a normal drive), measured on the real sim in bot.test.ts at Lv2: a brisk 70% stick drive
 * peaks at 1.8 × top speed sideways (smoothed) and loses no slice; full stick without easing off loses ~2 per
 * ride (hard stops from speed). Letting go of the stick always stops hard (arcade stop), so that only counts
 * from real speed: slowing down first is the skill O6 teaches.
 */
export const roughTuning = {
  /** Wall or traffic impact, m/s: a gentle nudge (≤ ~4 m/s) is free. */
  bumpSpeed: 4.5,
  /** Braking at ≥ this fraction of the cab's release brake, while faster than this fraction of its top speed. */
  brakeFrac: 0.75,
  brakeMinSpeedFrac: 0.7,
  /** Smoothed sideways acceleration ≥ this × top speed (m/s² per m/s): Lv2 ~39 m/s². */
  lateralPerTopSpeed: 2,
  /** Smoothing of the sideways acceleration for swerves, s. */
  lateralTau: 0.12,
  /** After a lost slice, the next can't go for this long, s. */
  cooldown: 1.2,
};

/** The free-roam passenger's rule. */
export const DEFAULT_TIP_RULE: TipRuleId = 'regular';
