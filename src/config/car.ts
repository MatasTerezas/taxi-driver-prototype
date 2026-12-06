/**
 * Car handling (R3 feel, DESIGN §4–6). Every handling number lives here so it can be
 * tuned live in ?debug and pasted back as JSON. Units: metres, seconds, radians.
 */
export const carTuning = {
  // --- Speed ---
  /**
   * Lv0 top speed, m/s (14.9 ≈ 54 km/h; phase 5 rebase: the old Lv1). Engine upgrades raise it in equal
   * steps to 26.5 at Lv5 (src/config/shop.ts). Values marked "Frac" below are fractions of the *effective*
   * top speed, so they scale with every level.
   */
  maxSpeed: 14.9,
  /** Reverse top speed as a fraction of the effective top speed (Lv0 6.7 m/s, Engine Lv5 11.9 m/s). */
  reverseSpeedFrac: 0.45,
  /**
   * Lv0 time constant of the approach to target speed, s. 1.7 → 44% of top (24 km/h) in 1 s, 90% in 3.9 s.
   * Turbo lowers it to 1.0 at Lv5. Reverse uses the same approach, so Turbo also quickens reversing.
   */
  accelTau: 1.7,
  /** How much a large heading error lowers the target speed when not drifting (0 = none). */
  turnSlowdown: 0.35,

  // --- Braking ---
  /** Lv0 release-to-brake deceleration, m/s². 14.9 m/s → 0 in ~0.52 s (~3.8 m). Engine levels strengthen it. */
  brakeDecel: 28.9,
  /** Handbrake while going straight, m/s². Lv5 26.5 m/s → 0 in ~0.5 s. */
  handbrakeStopDecel: 54,

  // --- Steering ("point where you want to go") ---
  /** Yaw rate per radian of heading error, 1/s. Higher = snappier aiming. */
  steerGain: 5,
  /** Max yaw rate at low speed, rad/s. */
  yawRateLowSpeed: 3.63,
  /** Max yaw rate at top speed, rad/s. */
  yawRateTopSpeed: 2.85,
  /** How fast the yaw rate eases toward its target, 1/s (lower = softer, less twitchy). */
  yawResponse: 9,
  /** Below this speed steering fades out, so the car can't spin on the spot. m/s. */
  steerFullSpeed: 3,
  /** Steering left at a standstill with full stick, so a car pinned to a wall can still turn. 0–1. */
  minSteerFactor: 0.3,

  // --- Grip ---
  /** Sideways slip decay with full grip, 1/s. */
  grip: 13.1,
  /** Grip during an automatic drift. */
  driftGrip: 1.9,
  /** Grip during a handbrake drift (lower = looser, longer slide). */
  handbrakeGrip: 1.1,
  /** How fast grip recovers or drops between those values, 1/s. */
  gripResponse: 6,

  // --- Drift ---
  /** Heading error that starts an automatic drift, rad (~55°). */
  driftEnterAngle: 0.95,
  /** Heading error below which a drift ends, rad. */
  driftExitAngle: 0.3,
  /** Min speed for an automatic drift, fraction of top speed (Lv0 6 m/s). */
  driftMinSpeedFrac: 0.4,
  /** Min speed for a handbrake drift, fraction of top speed (Lv0 3.7 m/s). */
  handbrakeDriftMinSpeedFrac: 0.25,
  /** Heading error that counts as "turning" for the handbrake, rad. */
  handbrakeTurnAngle: 0.25,
  /** Yaw rate multiplier while drifting. */
  driftYawBoost: 1.35,
  /**
   * Slip speed (m/s sideways) that counts as sliding for marks and smoke. Absolute on purpose: a slide is
   * a sideways speed you see on the ground; a Lv0 drift still reaches it (tested in car.test.ts).
   */
  slipForEffects: 2.2,

  // --- Drift boost ---
  /** A drift must last this long to earn a boost, s. */
  boostMinDrift: 0.5,
  /** Boost per second of drift, fraction of top speed. */
  boostPerDriftSecondFrac: 0.138,
  /** Max boost from one drift, fraction of top speed (Lv0 4.7 m/s, ×1.5 with the handbrake). */
  boostMaxFrac: 0.317,
  /** Boost multiplier when the drift used the handbrake. */
  handbrakeBoostMul: 1.5,

  // --- Reverse ---
  /** Drag this far from the car's facing (rad, ~130°) while slow to reverse. */
  reverseAngle: 2.27,
  /** Below this forward speed, dragging backward reverses instead of U-turning. m/s. */
  reverseSpeedThreshold: 2.5,

  // --- Body and collisions ---
  /** The cab collides as two circles along its length. */
  bodyRadius: 1.0,
  bodyCircleOffset: 0.85,
  /** Bounciness off walls, 0–1. */
  restitution: 0.35,
  /** Speed kept along the wall on a scrape, 0–1. */
  wallSlide: 0.85,
  /** Impact speed that counts as a bump (shake, sound), m/s. */
  bumpMinSpeed: 2.5,

  // --- Stopped / exit (R1) ---
  /** Speed below which the cab counts as stopped, m/s. */
  stoppedSpeed: 0.3,
  /** The Exit button appears this long after the cab stops, s (DESIGN §4). */
  exitDelay: 0.3,

  // --- Unstick (DESIGN §10) ---
  /** Input held but wedged for this long → nudge, s. */
  unstickTime: 2,
  /** "Wedged" means slower than this while touching a wall, m/s. */
  unstickSpeed: 0.3,
  /** Stick magnitude that counts as "input held". */
  unstickMinInput: 0.3,
  /** Speed of the nudge away from the wall, m/s. */
  unstickNudge: 4,

  // --- Visual body motion (springs on the mesh only; the simulation is untouched) ---
  /** Roll per m/s² of sideways acceleration, rad. */
  leanPerAccel: 0.012,
  leanMax: 0.16,
  /**
   * Pitch per m/s² of forward acceleration, rad (squat on throttle, dive on brake). Doubled in phase 4 for
   * the softer launch (~9 m/s² at Lv0 instead of ~18), so the cab still squats visibly off the line.
   */
  pitchPerAccel: 0.012,
  pitchMax: 0.09,
  bodySpringStiffness: 160,
  bodySpringDamping: 14,
  /**
   * Wheel suspension (visual). The wheels ride in the body's frame and stretch down to stay on the ground.
   * A wheel may rise into the body only this far, m: measured on art/cab.blend, the wheel top sits ~0.03 m
   * under the body shoulder. When roll + pitch would push a wheel higher, the body lifts instead, so the cab
   * leans on its outer wheels and never clips.
   */
  wheelCompressMax: 0.03,
  /** How far a wheel may hang below its rest point, m. Roll and pitch together are scaled down to fit it. */
  wheelDroopMax: 0.3,
  /** Front-wheel steer angle per rad/s of yaw rate (visual only). */
  wheelSteerPerYawRate: 0.22,
  wheelSteerMax: 0.5,
};

export type CarTuning = typeof carTuning;
