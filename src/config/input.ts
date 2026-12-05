/** Joystick and keyboard feel (DESIGN §4). */
export const inputTuning = {
  /** Fixed-anchor stick: knob travel for full magnitude, CSS px. The base circle is drawn at this radius. */
  stickRadius: 70,
  /** Fraction of the radius ignored around the anchor. */
  deadZone: 0.12,
  /** Knob diameter, CSS px (visual only). */
  knobSize: 56,
  /** The stick can start only below this fraction of the frame height (top band is for HUD). */
  stickZoneTop: 0.3,
  /** The anchor is kept at least this far inside the frame edges, CSS px, so the base never spawns half off-screen. */
  edgeMargin: 28,
  /** Keyboard direction smoothing, 1/s (diagonals blend instead of snapping). */
  keySmoothRate: 18,
};

export type InputTuning = typeof inputTuning;
