/** HUD, edge arrows and ride visuals (DESIGN §5 off-screen targets, §6 rewards). Visual only. */
export const hudTuning = {
  /** Edge arrows sit this far inside the frame's sides, CSS px. */
  edgeArrowInset: 34,
  /** ...and clear of the top HUD rows (pause, money, ride pill, objective banner) and the bottom buttons / home bar. */
  edgeArrowInsetTop: 210,
  edgeArrowInsetBottom: 150,
  /** Arrows pointing the same way are nudged apart along the edge to at least this centre spacing, CSS px. */
  edgeArrowSpacing: 50,
  /** Pay pops and coins start at the cab, kept at least this far inside the frame, CSS px. */
  payoutInset: 60,
  /** A target counts as on screen inside this fraction of the frame (NDC), so arrows show a bit early. */
  onScreenFraction: 0.86,
  /** Coins flying to the money counter per payout. */
  coinCount: 10,
  coinFlightTime: 0.65,
  /** Delay between coins, s. */
  coinStagger: 0.045,
  /** The counter rolls up over this long once the coins land, s. */
  moneyRollTime: 0.6,
};

export const rideViewTuning = {
  /** Hail bubble width as a fraction of the visible world width, so it reads at any zoom. */
  hailIconScreenFraction: 0.14,
  /** Bubble height above the ground, m. */
  hailIconHeight: 2.9,
  /** Route chevrons: spacing along the route and scroll speed toward the destination. */
  chevronSpacing: 3,
  chevronScrollSpeed: 5,
  chevronSize: 2.1,
  /** Max chevrons (≈ spacing × pool metres of route drawn). */
  chevronPool: 180,
  /** No chevrons this close to the cab (they'd sit under it), m. */
  chevronCarClear: 2.6,
  /** Light column over the drop-off zone, m. */
  beaconHeight: 16,
  /** Errand stop sign (DESIGN §9 v1.2): a label over its beacon, m. */
  errandSignWidth: 9,
  errandSignHeight: 3.4,
  errandSignElevation: 7,
  /** Pickup ring line width, m. */
  pickupRingWidth: 0.35,
};

/** O6 cake box on the cab (DESIGN §9): size, place, and the spring that shows rough driving. */
export const cakeTuning = {
  size: 1.1,
  /** Above the road and back from the cab centre, m (on the roof, behind the taxi sign). */
  height: 1.62,
  back: 0.7,
  /** Tilt per m/s² of braking or sideways acceleration, rad, and its limit. */
  tiltPerAccel: 0.012,
  maxTilt: 0.45,
  stiffness: 90,
  damping: 9,
  /** A lost slice: hop speed, m/s, a random tilt kick, rad/s, and gravity, m/s². */
  hopSpeed: 3.2,
  joltKick: 6,
  gravity: 22,
};

/** Objective HUD and markers (R4, DESIGN §8–9). */
export const objectiveViewTuning = {
  /** Intro camera glide: starts this wide and this far north of the driver, m; eased into the walk framing. */
  glideStartWidth: 70,
  glideStartOffsetZ: -26,
  /** Toast time, s, and how long the free-roam card stays (a tap closes it sooner), s. */
  toastTime: 2.6,
  freeRoamCardSec: 3,
  /** The end-of-shift summary after the finale stays longer (a tap closes it), s. */
  summaryCardSec: 8,
  /** Finale confetti: pieces and how long the layer shows, s. */
  confettiPieces: 70,
  confettiSec: 4,
  /** Coin spin, rad/s, and bob height, m. */
  coinSpin: 4,
  coinBob: 0.18,
  /** Coin radius as a fraction of the pickup radius, and its gap above the road at the bob's low point, m. */
  coinSizeFrac: 0.42,
  coinClearance: 0.25,
  /** Speed-trap posts sit this far outside the gate's half width, m; bar height, m. */
  gatePostOut: 0.4,
  gateHeight: 4.2,
  /** The trap flashes green this long after a good pass, s. */
  gateFlashTime: 1.2,
};

/** The garage landmark sign (DESIGN §7 goal visibility). */
export const garageSignTuning = {
  /** Sign size in world metres (~30% of the ~24 m driving view, so it reads on a phone). */
  width: 7.5,
  height: 2.8,
  /**
   * Height above the ground, m, and how far south of the garage's centre it floats. Phase 9: the garage stands
   * north of its pad (its open bay faces the camera), and the sign hangs over its front roof slope, clear of
   * the 6.4 m ridge. Over the ridge itself (or higher) it left the top of a portrait screen with the cab on the
   * road just south of the pad (headless shot b1-garage-closed-sign).
   */
  elevation: 7.6,
  forward: 2.6,
  /**
   * Fully opaque until the cab or driver is this close to the pad centre, m (≈ inside the pad); then it fades
   * to `minOpacity` at the centre so it never covers the cab or the shop panel. Far away it always reads.
   */
  fadeRadius: 9,
  minOpacity: 0.15,
};

export type HudTuning = typeof hudTuning;
export type GarageSignTuning = typeof garageSignTuning;
export type RideViewTuning = typeof rideViewTuning;
