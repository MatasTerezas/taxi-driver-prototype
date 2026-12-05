/** Camera framing and motion (DESIGN §5). Fixed north-up yaw: the camera never rotates. */
export const cameraTuning = {
  /** Vertical field of view, degrees. */
  fovDeg: 35,
  /** Downward pitch, degrees. */
  pitchDeg: 55,
  /** Visible world width on foot, m. Every aspect ratio sees the same width. */
  widthOnFoot: 14,
  /** Visible world width while driving, from standstill to `widthFullSpeed`, m. */
  widthDrivingMin: 20,
  widthDrivingMax: 28,
  /**
   * Speed at which the width reaches max, m/s (≈ Engine Lv5 top speed). Absolute, not a fraction of the
   * cab's top speed: how much road you need to see depends on how fast you really go. So the slow Lv0 cab
   * sits closer (~24 m at 12 m/s) and every Engine level visibly widens the view.
   */
  widthFullSpeed: 26,
  /** Smoothing of the width (also the walk/drive blend), s. */
  widthSmoothTime: 0.4,
  /** The focus leads the target by this much of its velocity, s. */
  lookAheadTime: 0.35,
  /** Max look-ahead, m. 9.5 ≥ 0.35 s at the Engine Lv5 top speed (26.5 m/s), so the cap only bites during boosts. */
  lookAheadMax: 9.5,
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
