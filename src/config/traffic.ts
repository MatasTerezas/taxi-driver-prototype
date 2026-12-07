/**
 * Light traffic (DESIGN §9 O6 "a bit more traffic"; O6–O10 and free roam afterwards). Placeholder cars that
 * keep to the right lane, yield to anything ahead and give way softly on contact: they never block a road
 * for long (a car held up too long reappears elsewhere, out of sight), so traffic can't make a stuck state.
 */
export const trafficTuning = {
  /** Pool size (most cars at once). */
  pool: 8,
  /** Cruise speed and acceleration, m/s and m/s². */
  speed: 7.5,
  accel: 6,
  /**
   * Lane centre, m right of the road's centre line (roads are 10 m wide). Phase 7: 2.9 (was 2.4), so a cab
   * driving the route line down the centre passes traffic both ways with ~0.75 m to spare (cab half-width 1.0
   * + car 1.15 = 2.15); the cars still keep ~0.9 m off the curb. Tested in traffic.test.ts.
   */
  laneOffset: 2.9,
  /**
   * Yield: the cab (or anything) within this far ahead, m, and this close to the lane centre, m, makes the car
   * brake to a stop. 2.6 > 2.15 (the bodies' half-widths), so it stops for anything that would touch it,
   * but not for a cab passing on the centre line.
   */
  yieldAhead: 9,
  yieldHalfWidth: 2.6,
  /** Held up this long, s, the car reappears elsewhere. */
  respawnAfter: 4,
  /** After a bump the car waits this long, s. */
  bumpWait: 1.2,
  /** Body: two circles along it (like the cab), m. */
  radius: 1.15,
  circleOffset: 0.95,
  /** New cars appear at least this far from the cab and each other, m. */
  spawnMinDistance: 70,
  spawnSpacing: 25,
  /** Straight on at a crossing with this chance; otherwise a random turn. */
  straightChance: 0.55,
};

export type TrafficTuning = typeof trafficTuning;
