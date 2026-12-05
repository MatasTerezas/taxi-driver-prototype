/** Camera framing and motion (DESIGN §5). Fixed north-up yaw: the camera never rotates. */
export const cameraTuning = {
  /** Vertical field of view, degrees. */
  fovDeg: 35,
  /** Downward pitch, degrees. */
  pitchDeg: 55,
  /** Visible world width on foot, m. Every aspect ratio sees the same width. */
  widthOnFoot: 14,
  /** Visible world width while driving, from standstill to top speed, m. */
  widthDrivingMin: 20,
  widthDrivingMax: 28,
  /** Smoothing of the width (also the walk/drive blend), s. */
  widthSmoothTime: 0.4,
  /** The focus leads the target by this much of its velocity, s. */
  lookAheadTime: 0.35,
  /** Max look-ahead, m. 8 = 0.35 s at the 23 m/s top speed, so the cap only bites during boosts. */
  lookAheadMax: 8,
  /** Critically damped follow, s. */
  followSmoothTime: 0.25,

  // --- Juice ---
  /** Max shake offset at full trauma, m. */
  shakeMax: 0.45,
  /** Trauma lost per second (0–1 scale). */
  shakeDecay: 2.2,
  /** Shake frequency, Hz. */
  shakeFrequency: 22,
  /** Trauma added per m/s of impact above the bump threshold. */
  shakePerImpact: 0.06,
  /** Trauma for a drift-boost kick. */
  shakeOnBoost: 0.25,
  /** Extra visible width on a drift-boost kick, m per m/s of boost. */
  zoomKickPerBoost: 0.9,
  /** Zoom kick decay, 1/s. */
  zoomKickDecay: 4,
};

export type CameraTuning = typeof cameraTuning;
