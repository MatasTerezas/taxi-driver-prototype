/** Particles and effect pools (DESIGN §6, §12: pooled, ≤ 200 alive, one draw call per system). */
export const juiceTuning = {
  /** Tire-mark segments kept on the ground (oldest are reused first). */
  tireMarkPool: 600,
  tireMarkWidth: 0.32,
  /** A new segment every this many metres of travel. */
  tireMarkStep: 0.35,
  tireMarkOpacity: 0.32,
  /** Rear wheel positions in cab-local space, m (x left, z forward). */
  rearWheelX: 0.92,
  rearWheelZ: -1.25,

  smokePool: 90,
  /** Seconds between puffs per wheel while sliding. */
  smokeInterval: 0.045,
  smokeLife: 0.7,
  smokeSize: 0.55,
  smokeRise: 1.2,
  /** Puffs in a burst on bumps and drift boosts. */
  burstCount: 10,
};

export type JuiceTuning = typeof juiceTuning;
