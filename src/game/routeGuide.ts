import type { RoadGraph } from '../world/roadGraph';

/**
 * Route guidance on the road graph (R2, DESIGN §4): one breadth-first field per target, then a downhill trace
 * from the cab's tile whenever the cab changes tile (also after straying). Shared by rides (pickup → errands →
 * drop-off) and objective steps (park, test-drive gate, garage, a named passenger; phase 8). Preallocated: no
 * allocation per step.
 */
export class RouteGuide {
  /** Road tiles from the cab's tile to the target, cab first. */
  readonly tiles: Int32Array;
  count = 0;
  /** Bumped whenever `tiles` or the target changes, so views rebuild only then. */
  version = 0;
  /** Target road tile, -1 = none. */
  target = -1;
  /** Where the line ends (a drop-off zone, the gate line, the pad centre), m. */
  endX = 0;
  endZ = 0;
  /** The cab's road tile (the last drivable one) and its heading snapped to the grid. */
  tile = -1;
  private dirCol = 0;
  private dirRow = 1;
  private readonly field: Int16Array;
  private from = -1;

  constructor(private readonly graph: RoadGraph) {
    this.tiles = new Int32Array(graph.size);
    this.field = graph.makeField();
  }

  /** Something to show: a target and a traced path to it. */
  get active(): boolean {
    return this.target >= 0 && this.count > 0;
  }

  /** Follows the cab (call every step). Push-out keeps the cab on drivable tiles; if not, keeps the last good one. */
  track(x: number, z: number, yaw: number): void {
    const g = this.graph.grid;
    const col = g.colAt(x);
    const row = g.rowAt(z);
    if (g.isDrivable(col, row)) this.tile = this.graph.index(col, row);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (Math.abs(fx) > Math.abs(fz)) {
      this.dirCol = fx > 0 ? 1 : -1;
      this.dirRow = 0;
    } else {
      this.dirCol = 0;
      this.dirRow = fz > 0 ? 1 : -1;
    }
  }

  /** Points at road tile `target`, the line ending at (x, z). The field is rebuilt only for a new target. */
  aim(target: number, x: number, z: number): void {
    this.endX = x;
    this.endZ = z;
    if (target === this.target) return;
    this.target = target;
    this.graph.distancesFrom(target, this.field);
    this.from = -1;
    this.count = 0;
    this.version++;
  }

  clear(): void {
    if (this.target < 0 && this.count === 0) return;
    this.target = -1;
    this.from = -1;
    this.count = 0;
    this.version++;
  }

  /** Re-traces when the cab is on a new tile. Keeps the last path if this tile somehow has none (never empty mid-guide). */
  refresh(): void {
    if (this.target < 0 || this.tile < 0 || this.tile === this.from) return;
    const n = this.graph.trace(this.field, this.tile, this.dirCol, this.dirRow, this.tiles);
    if (n === 0) return;
    this.from = this.tile;
    this.count = n;
    this.version++;
  }
}

/**
 * The guide as a polyline on the ground (x, z pairs into `out`): the cab, the centres of the route tiles after
 * the cab's own, then the end point (which lies in the target tile). Returns the point count. Pure, so tests can
 * check that every segment stays on drivable road (phase 8: a leg aimed at the wrong target drew a diagonal).
 */
export function routePolyline(graph: RoadGraph, guide: RouteGuide, cabX: number, cabZ: number, out: Float32Array): number {
  const g = graph.grid;
  let n = 0;
  out[n++] = cabX;
  out[n++] = cabZ;
  for (let i = 1; i < guide.count && n + 4 <= out.length; i++) {
    const tile = guide.tiles[i] ?? 0;
    out[n++] = g.centerX(graph.colOf(tile));
    out[n++] = g.centerZ(graph.rowOf(tile));
  }
  out[n++] = guide.endX;
  out[n++] = guide.endZ;
  return n / 2;
}
