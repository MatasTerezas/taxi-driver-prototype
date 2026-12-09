/**
 * Greybox town as data (DESIGN §13): a tile grid, read top row = north.
 * The game builds meshes and colliders from this; no layout lives in logic.
 *
 * Legend:
 *   .  road         drivable, walkable
 *   S  plaza        drivable, walkable (open paved space for shortcuts and drifts)
 *   B  building     sidewalk slab + building; the car hits the curb, the player the wall
 *   P  park         car-free (the car hits its hedge), walkable — used by O2
 *   G  garage pad   drivable, walkable — where the shop opens later
 *   H  garage       building, garage colour
 *   T  trees        map edge, solid
 *   W  water        harbour edge, solid
 */
export const TILE_SIZE = 10;

export const TOWN_MAP: readonly string[] = [
  'TTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'T.........................T',
  'T.PPPPP.BB.BB.BB.BB.BB.BB.T',
  'T.PPPPP.BB.BB.BB.BB.BB.BB.T',
  'T.PPPPP...................T',
  'T.PPPPP.BB.BB.BB.BB.SS.BB.T',
  'T.PPPPP.BB.BB.BB.BB.SS.BB.T',
  'T.........................T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.........................T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.........................T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.........................T',
  'T.BB.BB.BB.BB.GG.BB.BB.BB.T',
  'T.BB.BB.BB.BB.HH.BB.BB.BB.T',
  'T.........................T',
  'T.BB.BB.SS.BB.BB.BB.BB.BB.T',
  'T.BB.BB.SS.BB.BB.BB.BB.BB.T',
  'T.........................T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.BB.BB.BB.BB.BB.BB.BB.BB.T',
  'T.........................T',
  'WWWWWWWWWWWWWWWWWWWWWWWWWWW',
];

export type TileKind = 'road' | 'plaza' | 'building' | 'park' | 'garagePad' | 'garage' | 'trees' | 'water';

export interface TileRule {
  kind: TileKind;
  /** The car collides with the whole tile. */
  carSolid: boolean;
  /** The player collides with the tile shrunk by this inset (m); null = walkable. */
  footInset: number | null;
}

export const TILE_RULES: Readonly<Record<string, TileRule>> = {
  '.': { kind: 'road', carSolid: false, footInset: null },
  S: { kind: 'plaza', carSolid: false, footInset: null },
  B: { kind: 'building', carSolid: true, footInset: 1.3 },
  P: { kind: 'park', carSolid: true, footInset: null },
  G: { kind: 'garagePad', carSolid: false, footInset: null },
  H: { kind: 'garage', carSolid: true, footInset: 1.3 },
  T: { kind: 'trees', carSolid: true, footInset: 0 },
  W: { kind: 'water', carSolid: true, footInset: 0 },
};

/** Start of the game: the cab on a road tile, the driver ~4 m from its door (DESIGN §8). */
export const SPAWN = {
  cab: { col: 11, row: 16, yawDeg: 90 },
  /** Player offset from the cab centre, m (x east, z south). */
  playerOffset: { x: -3, z: -4.1 },
};

/** Greybox heights. Building heights vary per tile, deterministically. */
export const TOWN_LOOK = {
  curbHeight: 0.15,
  buildingMinHeight: 5,
  buildingMaxHeight: 14,
  garageHeight: 6,
  hedgeHeight: 0.9,
  hedgeThickness: 0.8,
  treesPerParkTile: 1,
  treesPerEdgeTile: 2,
  laneDashLength: 2.2,
  laneDashWidth: 0.25,
  /**
   * Flat layers, m. The road plane is at 0 and spans the whole grid, so anything drawn over it must sit a
   * clear step above (≥ 1 cm; depth precision is fine at that gap with the camera's fitted near plane).
   * The grass ground sits below everything; water tops sit above the road plane (harbour row).
   */
  groundY: -0.1,
  waterTop: 0.03,
  /**
   * Phase 9: the whole road tile is drivable, so the visible edge of the road must be the next tile's edge.
   * Water and the tree belt get a kerb strip on their side of the line (the cab bumps into it right where it
   * stands): a stone quay coping on the harbour, a low kerb before the trees. Depth into the tile and top, m.
   */
  quayDepth: 0.9,
  quayTop: 0.35,
  edgeKerbDepth: 0.6,
  /** Plaza parking bays (phase 9): stripes along a plaza side that faces a kerb, m. */
  bayStripeLength: 2.6,
  bayStripeSpacing: 2.5,
};
