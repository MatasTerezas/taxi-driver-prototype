/** On-foot movement and getting into the cab (R1, DESIGN §4). */
export const footTuning = {
  /** Run speed at full stick, m/s. Speed follows drag distance. */
  runSpeed: 6,
  /** Approach to target velocity, s. */
  accelTau: 0.08,
  /** Turn-to-face smoothing, 1/s. */
  turnResponse: 14,
  /** Player collision radius, m. */
  radius: 0.35,

  // --- Get-in ring (R1 progress cue) ---
  /** Stand within this distance of the door to fill the ring, m. */
  enterRadius: 2,
  /** Time to fill the ring, s. */
  ringFillTime: 0.7,
  /** Time to drain a full ring after walking away, s (fast, per DESIGN §4). */
  ringDrainTime: 0.25,
  /** Hop-in animation, s. Input is ignored during it. */
  hopInTime: 0.25,
  /** The door ring sits this far to the cab's left of its centre, m (clear of the 2 m wide body). */
  doorSideOffset: 2.1,
  /** ...and this far forward of the centre, m. */
  doorForwardOffset: 0.2,
};

export type FootTuning = typeof footTuning;
