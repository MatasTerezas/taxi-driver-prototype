/**
 * Car handling (R3 feel, DESIGN §4–6). Every handling number lives here so it can be
 * tuned live in ?debug and pasted back as JSON. Units: metres, seconds, radians.
 */
export const carTuning = {
  // --- Speed ---
  /** Top speed, m/s (23 ≈ 83 km/h; the user's phone tuning, 2026-12-05). */
  maxSpeed: 23,
  /** Reverse top speed, m/s. */
  reverseMaxSpeed: 6,
  /** Time constant of the approach to target speed. 1.3 s gives ~54% of top speed (~12 m/s) in 1 s, ~70% in ~1.6 s. */
  accelTau: 1.3,
  /** How much a large heading error lowers the target speed when not drifting (0 = none). */
  turnSlowdown: 0.35,

  // --- Braking ---
  /** Release-to-brake deceleration, m/s². 23 m/s → 0 in ~0.85 s (~10 m). */
  brakeDecel: 27,
  /** Handbrake while going straight, m/s². 23 m/s → 0 in ~0.43 s (~5 m). */
  handbrakeStopDecel: 54,

  // --- Steering ("point where you want to go") ---
  /** Yaw rate per radian of heading error, 1/s. Higher = snappier aiming. */
  steerGain: 5,
  /** Max yaw rate at low speed, rad/s. */
  yawRateLowSpeed: 3.4,
  /** Max yaw rate at top speed, rad/s. */
  yawRateTopSpeed: 2.5,
  /** How fast the yaw rate eases toward its target, 1/s (lower = softer, less twitchy). */
  yawResponse: 9,
  /** Below this speed steering fades out, so the car can't spin on the spot. m/s. */
  steerFullSpeed: 3,
  /** Steering left at a standstill with full stick, so a car pinned to a wall can still turn. 0–1. */
  minSteerFactor: 0.3,

  // --- Grip ---
  /** Sideways slip decay with full grip, 1/s. */
  grip: 11,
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
  /** Min speed for an automatic drift, m/s. */
  driftMinSpeed: 9,
  /** Min speed for a handbrake drift, m/s. */
  handbrakeDriftMinSpeed: 5,
  /** Heading error that counts as "turning" for the handbrake, rad. */
  handbrakeTurnAngle: 0.25,
  /** Yaw rate multiplier while drifting. */
  driftYawBoost: 1.35,
  /** Slip speed (m/s sideways) that counts as sliding for marks and smoke. */
  slipForEffects: 2.2,

  // --- Drift boost ---
  /** A drift must last this long to earn a boost, s. */
  boostMinDrift: 0.5,
  /** Boost per second of drift, m/s. */
  boostPerDriftSecond: 2.6,
  /** Max boost from one drift, m/s. */
  boostMax: 6,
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
  /** Pitch per m/s² of forward acceleration, rad (squat on throttle, dive on brake). */
  pitchPerAccel: 0.006,
  pitchMax: 0.09,
  bodySpringStiffness: 160,
  bodySpringDamping: 14,
  /** Front-wheel steer angle per rad/s of yaw rate (visual only). */
  wheelSteerPerYawRate: 0.22,
  wheelSteerMax: 0.5,
};

export type CarTuning = typeof carTuning;
