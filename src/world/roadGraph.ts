import type { TownGrid } from './townGrid';

export const UNREACHABLE = -1;

/**
 * Tile pathfinding on the drivable grid (R2 route guidance, DESIGN §4). Every step costs one tile, so
 * breadth-first search gives shortest routes. All buffers are preallocated: no allocation per call.
 *
 * Route guidance uses a distance field toward the destination: one BFS when the ride starts, then the
 * path from wherever the cab is (also after straying) is a downhill walk on that field.
 */
export class RoadGraph {
  readonly size: number;
  private readonly queue: Int32Array;

  constructor(readonly grid: TownGrid) {
    this.size = grid.cols * grid.rows;
    this.queue = new Int32Array(this.size);
  }

  index(col: number, row: number): number {
    return row * this.grid.cols + col;
  }

  colOf(index: number): number {
    return index % this.grid.cols;
  }

  rowOf(index: number): number {
    return Math.floor(index / this.grid.cols);
  }

  isDrivable(index: number): boolean {
    return this.grid.isDrivable(this.colOf(index), this.rowOf(index));
  }

  /**
   * Like `distancesFrom`, but from several start tiles at once (each counts as distance 0): e.g. every
   * road tile next to the park. Non-drivable starts are skipped.
   */
  distancesFromMany(starts: readonly number[], out: Int16Array): void {
    out.fill(UNREACHABLE);
    const g = this.grid;
    const q = this.queue;
    let head = 0;
    let tail = 0;
    for (const s of starts) {
      if (s < 0 || s >= this.size || !this.isDrivable(s) || out[s] === 0) continue;
      out[s] = 0;
      q[tail++] = s;
    }
    while (head < tail) {
      const cur = q[head++] ?? 0;
      const col = cur % g.cols;
      const row = (cur - col) / g.cols;
      const d = (out[cur] ?? 0) + 1;
      for (let k = 0; k < 4; k++) {
        const nc = col + DIR_COL[k]!;
        const nr = row + DIR_ROW[k]!;
        if (!g.isDrivable(nc, nr)) continue;
        const ni = nr * g.cols + nc;
        if (out[ni] !== UNREACHABLE) continue;
        out[ni] = d;
        q[tail++] = ni;
      }
    }
  }

  /**
   * Road steps between two drivable tiles (UNREACHABLE if either isn't drivable or they don't connect).
   * Backed by an all-pairs table over drivable tiles, built on first use (~400² Int16, a few ms), so ride
   * planning can compare many candidate routes without a BFS each (DESIGN §9 ride sizing).
   */
  dist(a: number, b: number): number {
    const t = this.table();
    const ia = this.compact[a] ?? -1;
    const ib = this.compact[b] ?? -1;
    if (ia < 0 || ib < 0) return UNREACHABLE;
    return t[ia * this.drivableCount + ib] ?? UNREACHABLE;
  }

  private compact = new Int32Array(0);
  private drivableCount = 0;
  private pairs: Int16Array | null = null;

  private table(): Int16Array {
    if (this.pairs) return this.pairs;
    this.compact = new Int32Array(this.size).fill(-1);
    const tiles: number[] = [];
    for (let i = 0; i < this.size; i++) {
      if (!this.isDrivable(i)) continue;
      this.compact[i] = tiles.length;
      tiles.push(i);
    }
    const n = tiles.length;
    this.drivableCount = n;
    const pairs = new Int16Array(n * n);
    const field = this.makeField();
    for (let r = 0; r < n; r++) {
      this.distancesFrom(tiles[r] ?? 0, field);
      for (let c = 0; c < n; c++) pairs[r * n + c] = field[tiles[c] ?? 0] ?? UNREACHABLE;
    }
    this.pairs = pairs;
    return pairs;
  }

  /** A field sized for this graph. Allocate once, at start-up. */
  makeField(): Int16Array {
    return new Int16Array(this.size).fill(UNREACHABLE);
  }

  /**
   * Fills `out` with the tile-step distance from `start` over drivable tiles (UNREACHABLE elsewhere).
   * Returns false, with the field all UNREACHABLE, if `start` isn't drivable.
   */
  distancesFrom(start: number, out: Int16Array): boolean {
    out.fill(UNREACHABLE);
    if (start < 0 || start >= this.size || !this.isDrivable(start)) return false;
    const g = this.grid;
    const q = this.queue;
    let head = 0;
    let tail = 0;
    out[start] = 0;
    q[tail++] = start;
    while (head < tail) {
      const cur = q[head++] ?? 0;
      const col = cur % g.cols;
      const row = (cur - col) / g.cols;
      const d = (out[cur] ?? 0) + 1;
      for (let k = 0; k < 4; k++) {
        const nc = col + DIR_COL[k]!;
        const nr = row + DIR_ROW[k]!;
        if (!g.isDrivable(nc, nr)) continue;
        const ni = nr * g.cols + nc;
        if (out[ni] !== UNREACHABLE) continue;
        out[ni] = d;
        q[tail++] = ni;
      }
    }
    return true;
  }

  /**
   * Walks downhill on `field` from `start` to its zero, writing tile indices (start first) into `out`.
   * Ties keep the current direction (seeded with dirCol/dirRow, e.g. the cab's heading), so routes run
   * straight and turn only where they must, instead of zig-zagging. Returns the count, 0 if unreachable.
   */
  trace(field: Int16Array, start: number, dirCol: number, dirRow: number, out: Int32Array): number {
    if (start < 0 || start >= this.size || (field[start] ?? UNREACHABLE) < 0) return 0;
    const cols = this.grid.cols;
    let cur = start;
    let n = 0;
    let dc = dirCol;
    let dr = dirRow;
    out[n++] = cur;
    while ((field[cur] ?? 0) > 0 && n < out.length) {
      const col = cur % cols;
      const row = (cur - col) / cols;
      const want = (field[cur] ?? 0) - 1;
      let next = -1;
      let nextDc = 0;
      let nextDr = 0;
      for (let k = 0; k < 4; k++) {
        const c = DIR_COL[k]!;
        const r = DIR_ROW[k]!;
        const nc = col + c;
        const nr = row + r;
        if (!this.grid.inBounds(nc, nr)) continue;
        const ni = nr * cols + nc;
        if (field[ni] !== want) continue;
        if (next < 0 || (c === dc && r === dr)) {
          next = ni;
          nextDc = c;
          nextDr = r;
        }
      }
      if (next < 0) break;
      cur = next;
      dc = nextDc;
      dr = nextDr;
      out[n++] = cur;
    }
    return n;
  }
}

const DIR_COL = [1, -1, 0, 0] as const;
const DIR_ROW = [0, 0, 1, -1] as const;

/** A place on a sidewalk where a passenger can wait or be dropped off. */
export interface CurbSpot {
  /** Where the passenger stands, m. */
  x: number;
  z: number;
  /** Unit vector from the sidewalk toward the road. */
  nx: number;
  nz: number;
  /** The road tile in front of the spot. */
  roadIndex: number;
  /** Drop-off zone centre on that road tile, pulled toward this curb. */
  zoneX: number;
  zoneZ: number;
}

/**
 * Passenger spots, derived from the town data: one per sidewalk edge that faces a road tile
 * (DESIGN §13 town as data). The passenger stands mid-sidewalk; the sidewalk depth is the tile's
 * foot inset. Plazas and the garage pad are skipped, so spots line real streets.
 */
export function findCurbSpots(grid: TownGrid, graph: RoadGraph, zoneCurbOffset: number): CurbSpot[] {
  const spots: CurbSpot[] = [];
  const half = grid.tileSize / 2;
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const rule = grid.rule(col, row);
      if (!rule || rule.footInset === null || rule.footInset <= 0) continue;
      for (let k = 0; k < 4; k++) {
        const c = DIR_COL[k]!;
        const r = DIR_ROW[k]!;
        if (!grid.isRoad(col + c, row + r)) continue;
        const depth = rule.footInset / 2;
        const ex = grid.centerX(col) + c * half;
        const ez = grid.centerZ(row) + r * half;
        const roadCx = grid.centerX(col + c);
        const roadCz = grid.centerZ(row + r);
        spots.push({
          x: ex - c * depth,
          z: ez - r * depth,
          nx: c,
          nz: r,
          roadIndex: graph.index(col + c, row + r),
          zoneX: roadCx - c * zoneCurbOffset,
          zoneZ: roadCz - r * zoneCurbOffset,
        });
      }
    }
  }
  return spots;
}
