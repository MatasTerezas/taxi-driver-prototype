import type { TileRule } from '../config/town';

/**
 * The town map parsed into a lookup grid. World axes: x east, z south, y up.
 * The map is centred on the origin; row 0 is the north edge.
 */
export class TownGrid {
  readonly cols: number;
  readonly rows: number;
  readonly width: number;
  readonly depth: number;
  private readonly cells: (TileRule | undefined)[];
  private readonly chars: string[];

  constructor(
    map: readonly string[],
    rules: Readonly<Record<string, TileRule>>,
    readonly tileSize: number,
  ) {
    this.rows = map.length;
    this.cols = map[0]?.length ?? 0;
    this.width = this.cols * tileSize;
    this.depth = this.rows * tileSize;
    this.cells = [];
    this.chars = [];
    for (let r = 0; r < this.rows; r++) {
      const line = map[r] ?? '';
      if (line.length !== this.cols) throw new Error(`Town map row ${r} has ${line.length} tiles, expected ${this.cols}`);
      for (let c = 0; c < this.cols; c++) {
        const ch = line[c] ?? '';
        const rule = rules[ch];
        if (!rule) throw new Error(`Unknown town tile '${ch}' at row ${r}, col ${c}`);
        this.cells.push(rule);
        this.chars.push(ch);
      }
    }
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.cols && row < this.rows;
  }

  /** Tile rule, or undefined outside the map (treated as solid by collision). */
  rule(col: number, row: number): TileRule | undefined {
    return this.inBounds(col, row) ? this.cells[row * this.cols + col] : undefined;
  }

  char(col: number, row: number): string {
    return this.inBounds(col, row) ? (this.chars[row * this.cols + col] ?? '') : '';
  }

  /** World x of the west edge of a column. */
  colMinX(col: number): number {
    return col * this.tileSize - this.width / 2;
  }

  /** World z of the north edge of a row. */
  rowMinZ(row: number): number {
    return row * this.tileSize - this.depth / 2;
  }

  centerX(col: number): number {
    return this.colMinX(col) + this.tileSize / 2;
  }

  centerZ(row: number): number {
    return this.rowMinZ(row) + this.tileSize / 2;
  }

  colAt(x: number): number {
    return Math.floor((x + this.width / 2) / this.tileSize);
  }

  rowAt(z: number): number {
    return Math.floor((z + this.depth / 2) / this.tileSize);
  }

  isDrivable(col: number, row: number): boolean {
    const r = this.rule(col, row);
    return r !== undefined && !r.carSolid;
  }

  isRoad(col: number, row: number): boolean {
    return this.rule(col, row)?.kind === 'road';
  }
}
