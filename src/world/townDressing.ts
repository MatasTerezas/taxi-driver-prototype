import { palette } from '../config/render';
import { TOWN_LOOK } from '../config/town';
import { ROAD_OPEN, townArt, type TownPiece } from '../config/townArt';
import { hash2 } from '../core/hash';
import type { TownGrid } from './townGrid';

/** One kit piece placed in the town. Pure data, so tests can check the layout without three.js. */
export interface Placement {
  piece: TownPiece;
  x: number;
  y: number;
  z: number;
  /** Turns of 90° about +y (counter-clockwise seen from above: east → north). */
  turns: number;
  /** Extra free rotation about +y, radians (trees and rocks). */
  yaw: number;
  scale: number;
  /** sRGB hex for the piece's tint key (roofs, crowns, bushes); -1 = none. */
  tint: number;
}

/** Side bits: N 1, E 2, S 4, W 8 (north = −z). */
export const SIDE = { N: 1, E: 2, S: 4, W: 8 } as const;
const SIDES = [
  { bit: SIDE.N, dc: 0, dr: -1 },
  { bit: SIDE.E, dc: 1, dr: 0 },
  { bit: SIDE.S, dc: 0, dr: 1 },
  { bit: SIDE.W, dc: -1, dr: 0 },
] as const;

/** A side mask turned 90° counter-clockwise seen from above (+y rotation): E → N → W → S → E. */
export function turnMask(mask: number, turns: number): number {
  let m = mask;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) {
    m = (m & SIDE.E ? SIDE.N : 0) | (m & SIDE.N ? SIDE.W : 0) | (m & SIDE.W ? SIDE.S : 0) | (m & SIDE.S ? SIDE.E : 0);
  }
  return m;
}

/** Which neighbours a road tile connects to: any drivable tile (road, plaza, garage pad). */
export function roadMask(grid: TownGrid, col: number, row: number): number {
  let m = 0;
  for (const s of SIDES) if (grid.isDrivable(col + s.dc, row + s.dr)) m |= s.bit;
  return m;
}

/** The road piece and its turns whose open sides equal `mask` (a lone tile falls back to the crossroad). */
export function roadPiece(mask: number): { piece: TownPiece; turns: number } {
  for (const [piece, open] of Object.entries(ROAD_OPEN) as [TownPiece, number][]) {
    for (let t = 0; t < 4; t++) if (turnMask(open, t) === mask) return { piece, turns: t };
  }
  return { piece: 'Road_Cross', turns: 0 };
}

/** Turns that bring a model's +z front (south) to face `side`. */
function turnsToFace(side: number, from: number = SIDE.S): number {
  for (let t = 0; t < 4; t++) if (turnMask(from, t) === side) return t;
  return 0;
}

/** (x, z) rotated by `turns` × 90° about +y, the same way three.js turns an object. */
function turnXZ(x: number, z: number, turns: number): [number, number] {
  const t = ((turns % 4) + 4) % 4;
  // +90° about +y: (x, z) → (z, −x)
  if (t === 1) return [z, -x];
  if (t === 2) return [-x, -z];
  if (t === 3) return [-z, x];
  return [x, z];
}

function pick<T>(list: readonly T[], h: number): T {
  return list[Math.min(list.length - 1, Math.floor(h * list.length))] as T;
}

/** Palette green with a little lightness jitter, as sRGB hex. */
function jitterGreen(hex: number, h: number): number {
  const k = 1 + (h - 0.5) * 2 * townArt.greenJitter;
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
}

/**
 * Kit pieces for the whole town, from the tile map (DESIGN §13, phase 8). Deterministic. Collision is not
 * touched: it stays on the grid. Decorations go only on tiles the cab can't drive on (building sidewalks,
 * park, edge trees), so it never drives through a prop.
 */
export function dressTown(grid: TownGrid, reserved: ReadonlySet<number> = new Set()): Placement[] {
  const out: Placement[] = [];
  const A = townArt;
  const ts = grid.tileSize;
  const add = (piece: TownPiece, x: number, y: number, z: number, turns: number, yaw: number, scale: number, tint: number): void => {
    out.push({ piece, x, y, z, turns, yaw, scale, tint });
  };
  const scatter = (col: number, row: number, salt: number, spread: number): [number, number] => [
    grid.centerX(col) + (hash2(col, row, salt) - 0.5) * ts * spread,
    grid.centerZ(row) + (hash2(col, row, salt + 1) - 0.5) * ts * spread,
  ];
  const tree = (col: number, row: number, salt: number, spread: number): void => {
    const [x, z] = scatter(col, row, salt, spread);
    const s = A.treeScale[0] + hash2(col, row, salt + 2) * (A.treeScale[1] - A.treeScale[0]);
    add(pick(A.trees, hash2(col, row, salt + 3)), x, 0, z, 0, hash2(col, row, salt + 4) * Math.PI * 2, s, jitterGreen(palette.treeCrown, hash2(col, row, salt + 5)));
  };
  const bush = (col: number, row: number, salt: number, spread: number): void => {
    const [x, z] = scatter(col, row, salt, spread);
    add('Bush', x, 0, z, 0, hash2(col, row, salt + 2) * Math.PI * 2, 0.8 + hash2(col, row, salt + 3) * 0.4, jitterGreen(palette.hedge, hash2(col, row, salt + 4)));
  };

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      // A hero landmark stands here (phase 9: the park fountain): no kit dressing.
      if (reserved.has(row * grid.cols + col)) continue;
      const kind = grid.rule(col, row)?.kind;
      const cx = grid.centerX(col);
      const cz = grid.centerZ(row);
      switch (kind) {
        case 'road': {
          const r = roadPiece(roadMask(grid, col, row));
          add(r.piece, cx, 0, cz, r.turns, 0, 1, -1);
          break;
        }
        case 'building': {
          const facing = SIDES.filter((s) => grid.isDrivable(col + s.dc, row + s.dr));
          const front = facing.length ? pick(facing, hash2(col, row, 21)) : SIDES[2];
          const s = A.houseScale[0] + hash2(col, row, 22) * (A.houseScale[1] - A.houseScale[0]);
          add(pick(A.houses, hash2(col, row, 23)), cx, TOWN_LOOK.curbHeight, cz, turnsToFace(front.bit), 0, s, pick(palette.roofs, hash2(col, row, 24)));
          // A street lamp on a road-facing edge, near a corner (clear of the front door), arm over the road.
          if (facing.length && hash2(col, row, 25) < A.lampChance) {
            const side = pick(facing, hash2(col, row, 26));
            const along = (hash2(col, row, 27) < 0.5 ? -1 : 1) * (ts / 2 - A.lampCornerInset);
            const out_ = ts / 2 - A.lampEdgeInset;
            // the pole's spot in tile space: on the edge facing `side`
            const px = side.dc !== 0 ? side.dc * out_ : along;
            const pz = side.dr !== 0 ? side.dr * out_ : along;
            const turns = turnsToFace(side.bit, SIDE.N); // the arm points along the model's −z (north)
            const [ox, oz] = turnXZ(0, A.lampPoleOffsetZ, turns);
            add('Lamp', cx + px - ox, TOWN_LOOK.curbHeight, cz + pz - oz, turns, 0, 1, -1);
          }
          break;
        }
        case 'trees':
          for (let i = 0; i < A.edgeTreesPerTile; i++) tree(col, row, 3 + i * 10, 0.8);
          if (hash2(col, row, 40) < A.edgeBushChance) bush(col, row, 41, 0.8);
          break;
        case 'park': {
          for (let i = 0; i < A.parkTreesPerTile; i++) tree(col, row, 3 + i * 10, 0.6);
          if (hash2(col, row, 50) < A.parkBushChance) bush(col, row, 51, 0.7);
          if (hash2(col, row, 60) < A.parkFlowerChance) {
            const [x, z] = scatter(col, row, 61, 0.7);
            add(hash2(col, row, 63) < 0.5 ? 'Flowers_Red' : 'Flowers_Yellow', x, 0, z, 0, hash2(col, row, 64) * 6.28, 1.6, -1);
          }
          if (hash2(col, row, 70) < A.parkRockChance) {
            const [x, z] = scatter(col, row, 71, 0.7);
            add('Rock', x, 0, z, 0, hash2(col, row, 73) * 6.28, 0.7 + hash2(col, row, 74) * 0.5, -1);
          }
          if (hash2(col, row, 80) < A.parkParasolChance) {
            const [x, z] = scatter(col, row, 81, 0.5);
            add('Parasol', x, 0, z, 0, hash2(col, row, 83) * 6.28, 1, -1);
          }
          break;
        }
        default:
          // plaza, garage pad, garage, water: drawn by the shared base (townView), no kit pieces
          break;
      }
    }
  }
  return out;
}
