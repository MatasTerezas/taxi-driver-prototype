/** Joystick and keyboard feel (DESIGN §4). */
export const inputTuning = {
  /** Drag distance for full magnitude, px. */
  stickRadius: 60,
  /** Fraction of the radius ignored around the origin. */
  deadZone: 0.12,
  /** The stick can start only below this fraction of the frame height (top band is for HUD). */
  stickZoneTop: 0.3,
  /** The origin follows the thumb when it drags past the radius, so reversing is quick. */
  followOrigin: true,
  /** Keyboard direction smoothing, 1/s (diagonals blend instead of snapping). */
  keySmoothRate: 18,
};

export type InputTuning = typeof inputTuning;
