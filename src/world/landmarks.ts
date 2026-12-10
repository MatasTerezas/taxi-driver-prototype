import { heroArt, type HeroPiece } from '../config/heroArt';
import { TOWN_LOOK } from '../config/town';
import type { CurbSpot } from './roadGraph';
import type { TownGrid } from './townGrid';

/** One hero prop in the town (B3 landmarks): ground point, facing (model +z turned by `yaw`), scale, tint. */
export interface PropPlacement {
  piece: HeroPiece;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Colour for the model's tint-key (white) vertices; -1 keeps them. */
  tint: number;
}

const LM = heroArt.landmarks;

/** A position in tiles (fractions allowed, like PLACES) to metres. */
function tileX(grid: TownGrid, col: number): number {
  return grid.centerX(0) + col * grid.tileSize;
}

function tileZ(grid: TownGrid, row: number): number {
  return grid.centerZ(0) + row * grid.tileSize;
}

/** The house behind a kerb spot: its tile centre and roof top, m (`top` 0 = unknown, e.g. the greybox town). */
export interface RoofSpot {
  x: number;
  z: number;
  top: number;
}

/**
 * The camera looks north and never turns (config/camera.ts), so a facade facing north (a stop on the south
 * side of a road) is behind its own house as seen on screen.
 */
export function facesAway(spot: CurbSpot): boolean {
  return spot.nz < -0.5;
}

/** The building tile behind a kerb spot (the spot's normal points from the facade to the road). */
export function roofTile(grid: TownGrid, spot: CurbSpot): { col: number; row: number } {
  const back = grid.tileSize * 0.3;
  return { col: grid.colAt(spot.x - spot.nx * back), row: grid.rowAt(spot.z - spot.nz * back) };
}

/**
 * The storefront of a kerb stop (phase 9): the awning on the facade behind the spot, facing the road, and the
 * icon prop on the sidewalk beside it. Phase 10 (A2): where the facade faces away from the camera and the
 * house's roof is known, the prop stands on the ridge instead, larger and turned to the camera, because the
 * house hides the sidewalk behind it. Writes into `awning` / `prop` (reused, no allocation).
 */
export function storefront(spot: CurbSpot, awning: PropPlacement, prop: PropPlacement, roof: RoofSpot | null = null): void {
  const yaw = Math.atan2(spot.nx, spot.nz);
  awning.x = spot.x - spot.nx * LM.awningBack;
  awning.z = spot.z - spot.nz * LM.awningBack;
  awning.y = TOWN_LOOK.curbHeight;
  awning.yaw = yaw;
  // Along the kerb (perpendicular to the road normal), on the same sidewalk.
  prop.x = spot.x - spot.nz * LM.propSide;
  prop.z = spot.z + spot.nx * LM.propSide;
  prop.y = TOWN_LOOK.curbHeight;
  prop.yaw = yaw;
  prop.scale = LM.propScale;
  if (roof && roof.top > 0 && facesAway(spot)) {
    prop.x = roof.x;
    prop.z = roof.z;
    prop.y = roof.top - LM.roofSink;
    prop.yaw = 0;
    prop.scale = LM.roofPropScale;
  }
}

export function newPlacement(piece: HeroPiece, tint = -1): PropPlacement {
  return { piece, x: 0, y: 0, z: 0, yaw: 0, scale: 1, tint };
}

/** Tiles whose kit dressing gives way to a landmark (the park features), as `row * cols + col`. */
export function reservedTiles(grid: TownGrid): Set<number> {
  const out = new Set<number>();
  for (const p of LM.park) out.add(Math.round(p.row) * grid.cols + Math.round(p.col));
  return out;
}

/** The static landmarks (bakery front, park, harbour), deterministic from the map and the kerb spots. */
export function placeLandmarks(grid: TownGrid, spots: readonly CurbSpot[]): PropPlacement[] {
  const out: PropPlacement[] = [];
  const ts = grid.tileSize;

  // Bakery: the storefront of the kerb spot nearest the intro drop-off.
  const bx = tileX(grid, LM.bakery.col);
  const bz = tileZ(grid, LM.bakery.row);
  let best: CurbSpot | undefined;
  let bestD = Infinity;
  for (const s of spots) {
    const d = (s.x - bx) ** 2 + (s.z - bz) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (best) {
    const awning = newPlacement(LM.awning, LM.bakery.tint);
    const prop = newPlacement(LM.bakery.prop);
    storefront(best, awning, prop);
    out.push(awning, prop);
  }

  for (const p of LM.park) out.push({ piece: p.piece, x: tileX(grid, p.col), y: 0, z: tileZ(grid, p.row), yaw: p.yaw, scale: 1, tint: -1 });

  // Harbour: the first water row; its north edge is the quay along the seafront road.
  let waterRow = -1;
  for (let r = 0; r < grid.rows && waterRow < 0; r++) if (grid.rule(1, r)?.kind === 'water') waterRow = r;
  if (waterRow >= 0) {
    const H = LM.harbour;
    const edge = grid.centerZ(waterRow) - ts / 2;
    const quayZ = edge + H.quayInset;
    const top = TOWN_LOOK.quayTop;
    H.piers.forEach((col, i) => {
      const x = grid.centerX(col);
      out.push({ piece: 'Harbour_Pier', x, y: 0, z: edge, yaw: 0, scale: 1, tint: -1 });
      out.push({ piece: 'Harbour_Boat', x: x + H.boatX, y: H.boatY, z: edge + H.boatZ, yaw: 0.08, scale: 1, tint: H.boatTints[i % H.boatTints.length] ?? -1 });
      out.push({ piece: 'Harbour_Crates', x: x - 0.4, y: 0.4, z: edge + 2.2, yaw: Math.PI / 2, scale: 1, tint: -1 });
      for (const side of [-1, 1]) out.push({ piece: 'Harbour_Bollard', x: x + side * 2.2, y: top, z: quayZ, yaw: 0, scale: 1, tint: -1 });
    });
    for (const col of H.lamps) out.push({ piece: 'Harbour_Lamp', x: tileX(grid, col), y: top, z: quayZ, yaw: 0, scale: 1, tint: -1 });
  }
  return out;
}
