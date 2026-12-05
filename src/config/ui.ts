/** HUD, edge arrows and ride visuals (DESIGN §5 off-screen targets, §6 rewards). Visual only. */
export const hudTuning = {
  /** Edge arrows sit this far inside the frame's sides, CSS px. */
  edgeArrowInset: 34,
  /** ...and clear of the top HUD row (pause, money, ride pill) and the bottom buttons / home bar. */
  edgeArrowInsetTop: 128,
  edgeArrowInsetBottom: 150,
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
  /** Pickup ring line width, m. */
  pickupRingWidth: 0.35,
};

export type HudTuning = typeof hudTuning;
export type RideViewTuning = typeof rideViewTuning;
