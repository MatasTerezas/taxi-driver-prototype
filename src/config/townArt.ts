/**
 * Town art (phase 8, DESIGN §13, docs/ART.md): which kit piece goes where, as data. The tile map
 * (`town.ts`) stays the source of truth; `src/world/townDressing.ts` reads it and these rules.
 * Pieces come from `public/assets/town.glb` (Kenney CC0 kits, built by `art/town_build.py`).
 */

/** Mesh names in town.glb. Each is one Palette mesh in metres, origin at the base centre, front facing +z. */
export const TOWN_PIECES = [
  'Road_Straight',
  'Road_Cross',
  'Road_T',
  'Road_Corner',
  'Road_End',
  'Lamp',
  'House_A',
  'House_H',
  'House_I',
  'House_M',
  'Parasol',
  'Tree_Round',
  'Tree_Oak',
  'Tree_Fat',
  'Bush',
  'Flowers_Red',
  'Flowers_Yellow',
  'Rock',
] as const;

export type TownPiece = (typeof TOWN_PIECES)[number];

/** Open sides of each road piece as modelled (bits: N 1, E 2, S 4, W 8; north = −z). */
export const ROAD_OPEN = {
  Road_Straight: 2 | 8,
  Road_T: 2 | 4 | 8,
  Road_Corner: 4 | 8,
  Road_End: 2,
  Road_Cross: 1 | 2 | 4 | 8,
} as const satisfies Partial<Record<TownPiece, number>>;

export const townArt = {
  /** Kit file, under the site base URL. */
  url: 'assets/town.glb',
  /**
   * The intro waits this long for the kit, then starts on the greybox (DESIGN §10, §12). The kit is ~85 KB,
   * so even a slow phone connection is well inside it; the 15 s first-input budget counts load time.
   */
  loadTimeoutSec: 6,
  /** Instances are culled per sector of this many tiles (a sector is in or out of view as a whole). */
  sectorTiles: 3,
  /** The view rectangle on the ground grows by this, m, so tall pieces just outside it still draw. */
  viewPad: 10,
  houses: ['House_A', 'House_H', 'House_I', 'House_M'] as const satisfies readonly TownPiece[],
  /** Houses stand on the building tile's sidewalk slab (`TOWN_LOOK.curbHeight`). */
  houseScale: [0.94, 1] as const,
  trees: ['Tree_Round', 'Tree_Oak', 'Tree_Fat'] as const satisfies readonly TownPiece[],
  treeScale: [0.85, 1.2] as const,
  /** Crowns and bushes get the palette green with this much random lightness, ± (HSL). */
  greenJitter: 0.05,
  edgeTreesPerTile: 2,
  edgeBushChance: 0.5,
  parkTreesPerTile: 1,
  parkBushChance: 0.6,
  parkFlowerChance: 0.45,
  parkRockChance: 0.2,
  parkParasolChance: 0.12,
  /** Share of building tiles with a street lamp on a road-facing edge. */
  lampChance: 0.28,
  /** Lamp pole: this far in from the tile edge and from the tile's corner, m. */
  lampEdgeInset: 0.6,
  lampCornerInset: 1.2,
  /** Where the lamp model's pole stands, m from its origin along its own +z (its arm points −z). */
  lampPoleOffsetZ: 0.81,
} as const;
