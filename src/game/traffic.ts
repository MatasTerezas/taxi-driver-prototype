import type { TrafficTuning } from '../config/traffic';
import { moveToward, wrapAngle } from '../core/math';
import type { TownGrid } from '../world/townGrid';

export interface TrafficCar {
  active: boolean;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  yaw: number;
  prevYaw: number;
  speed: number;
  /** Tile it is driving to, and the direction it entered that tile with. */
  col: number;
  row: number;
  dc: number;
  dr: number;
  /** Seconds held up (yielding) in a row, and the post-bump wait. */
  held: number;
  wait: number;
  /** Look variation for the view (0–1). */
  look: number;
}

/** What traffic must not drive into: the cab (and the driver on foot). */
export interface TrafficObstacle {
  x: number;
  z: number;
}

/** The cab's body for contacts: two circles along it, like the traffic cars (src/config/car.ts). */
export interface CabBody {
  bodyRadius: number;
  bodyCircleOffset: number;
}

/** The cab as traffic sees it on contact. */
export interface TrafficCab {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  pushOut(nx: number, nz: number, depth: number, relSpeed: number): void;
}

const DC = [1, -1, 0, 0] as const;
const DR = [0, 0, 1, -1] as const;

/**
 * Light traffic (DESIGN §9 O6): pooled placeholder cars driving tile to tile on the road kind only (never the
 * plazas or the garage pad), keeping right, turning at random at crossings. They yield to whatever is ahead
 * and a contact shoves the cab softly (`TrafficCab.pushOut`), counting as a bump for the tip rules. Every
 * state has an exit (DESIGN §10): a car held up for `respawnAfter` s reappears out of sight. Pure logic.
 */
export class Traffic {
  readonly cars: TrafficCar[] = [];
  /** Cars wanted in town; extra cars leave once out of sight. */
  target = 0;
  private spawnTimer = 0;

  constructor(
    private readonly grid: TownGrid,
    private readonly t: TrafficTuning,
    private readonly body: CabBody,
    private readonly rng: () => number = Math.random,
  ) {
    for (let i = 0; i < t.pool; i++) {
      this.cars.push({ active: false, x: 0, z: 0, prevX: 0, prevZ: 0, yaw: 0, prevYaw: 0, speed: 0, col: 0, row: 0, dc: 1, dr: 0, held: 0, wait: 0, look: 0 });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const c of this.cars) if (c.active) n++;
    return n;
  }

  clear(): void {
    for (const c of this.cars) c.active = false;
  }

  /**
   * One fixed step. `obstacles` are yielded to (the cab, the driver on foot); `cab` (driving only) is shoved
   * out on contact.
   */
  step(dt: number, obstacles: readonly TrafficObstacle[], cab: TrafficCab | null, viewX: number, viewZ: number): void {
    const t = this.t;
    this.spawnTimer -= dt;
    let n = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c) continue;
      c.prevX = c.x;
      c.prevZ = c.z;
      c.prevYaw = c.yaw;
      if (!c.active) continue;
      n++;
      const far = (c.x - viewX) ** 2 + (c.z - viewZ) ** 2 > t.spawnMinDistance ** 2;
      if (n > this.target && far) {
        c.active = false;
        n--;
        continue;
      }
      this.drive(c, dt, obstacles);
      if (cab) this.contact(c, cab);
      if (c.held >= t.respawnAfter && !this.place(c, viewX, viewZ)) c.held = 0;
    }
    if (n < this.target && this.spawnTimer <= 0) {
      this.spawnTimer = 0.5;
      const c = this.cars.find((q) => !q.active);
      if (c) this.place(c, viewX, viewZ);
    }
  }

  private drive(c: TrafficCar, dt: number, obstacles: readonly TrafficObstacle[]): void {
    const t = this.t;
    const g = this.grid;
    // Aim at the lane point of the target tile: its centre, offset right of the travel direction.
    const tx = g.centerX(c.col) - c.dr * t.laneOffset;
    const tz = g.centerZ(c.row) + c.dc * t.laneOffset;
    let dx = tx - c.x;
    let dz = tz - c.z;
    let d = Math.hypot(dx, dz);
    if (d < 1) {
      this.nextTile(c);
      return;
    }
    const want = Math.atan2(dx, dz);
    c.yaw = wrapAngle(c.yaw + wrapAngle(want - c.yaw) * Math.min(1, dt * 6));
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    let blocked = c.wait > 0;
    c.wait = Math.max(0, c.wait - dt);
    for (const o of obstacles) if (this.ahead(c, fx, fz, o.x, o.z)) blocked = true;
    for (const q of this.cars) if (q !== c && q.active && this.ahead(c, fx, fz, q.x, q.z)) blocked = true;
    c.held = blocked ? c.held + dt : 0;
    c.speed = moveToward(c.speed, blocked ? 0 : t.speed, t.accel * 2 * dt);
    const step = Math.min(d, c.speed * dt);
    dx /= d;
    dz /= d;
    d = step;
    c.x += dx * d;
    c.z += dz * d;
  }

  private ahead(c: TrafficCar, fx: number, fz: number, x: number, z: number): boolean {
    const dx = x - c.x;
    const dz = z - c.z;
    const along = dx * fx + dz * fz;
    if (along <= 0 || along > this.t.yieldAhead) return false;
    return Math.abs(dx * fz - dz * fx) < this.t.yieldHalfWidth;
  }

  /** At the tile's lane point: straight on, or a random turn; a U-turn only at a dead end. */
  private nextTile(c: TrafficCar): void {
    const g = this.grid;
    const straight = g.isRoad(c.col + c.dc, c.row + c.dr);
    let k = -1;
    if (straight && this.rng() < this.t.straightChance) {
      k = DC.findIndex((v, i) => v === c.dc && DR[i] === c.dr);
    } else {
      let seen = 0;
      for (let i = 0; i < 4; i++) {
        const dc = DC[i] ?? 0;
        const dr = DR[i] ?? 0;
        if (dc === -c.dc && dr === -c.dr) continue;
        if (!g.isRoad(c.col + dc, c.row + dr)) continue;
        seen++;
        if (this.rng() * seen < 1) k = i;
      }
    }
    if (k < 0) {
      c.dc = -c.dc;
      c.dr = -c.dr;
    } else {
      c.dc = DC[k] ?? 0;
      c.dr = DR[k] ?? 0;
    }
    c.col += c.dc;
    c.row += c.dr;
  }

  /**
   * Circle pairs (two along each body, each its own size): the cab is pushed out, the traffic car waits a
   * moment. Phase 7: the cab uses its own body (it used the traffic car's, 0.15 m too wide).
   */
  private contact(c: TrafficCar, cab: TrafficCab): void {
    const t = this.t;
    const cfx = Math.sin(cab.yaw);
    const cfz = Math.cos(cab.yaw);
    const tfx = Math.sin(c.yaw);
    const tfz = Math.cos(c.yaw);
    const r = t.radius + this.body.bodyRadius;
    for (let i = 0; i < 2; i++) {
      const si = i === 0 ? 1 : -1;
      for (let j = 0; j < 2; j++) {
        const sj = j === 0 ? 1 : -1;
        const ax = cab.x + cfx * this.body.bodyCircleOffset * si;
        const az = cab.z + cfz * this.body.bodyCircleOffset * si;
        const bx = c.x + tfx * t.circleOffset * sj;
        const bz = c.z + tfz * t.circleOffset * sj;
        const dx = ax - bx;
        const dz = az - bz;
        const d = Math.hypot(dx, dz);
        if (d >= r || d < 1e-6) continue;
        const nx = dx / d;
        const nz = dz / d;
        const rel = -((cab.vx - tfx * c.speed) * nx + (cab.vz - tfz * c.speed) * nz);
        cab.pushOut(nx, nz, r - d, Math.max(0, rel));
        c.speed = 0;
        c.wait = t.bumpWait;
      }
    }
  }

  /** Puts the car on a random road tile out of sight, spaced from the others. False if none fits now. */
  private place(c: TrafficCar, viewX: number, viewZ: number): boolean {
    const g = this.grid;
    const t = this.t;
    let seen = 0;
    let pc = -1;
    let pr = -1;
    for (let row = 0; row < g.rows; row++) {
      for (let col = 0; col < g.cols; col++) {
        if (!g.isRoad(col, row)) continue;
        const x = g.centerX(col);
        const z = g.centerZ(row);
        if ((x - viewX) ** 2 + (z - viewZ) ** 2 < t.spawnMinDistance ** 2) continue;
        let crowded = false;
        for (const q of this.cars) if (q !== c && q.active && (q.x - x) ** 2 + (q.z - z) ** 2 < t.spawnSpacing ** 2) crowded = true;
        if (crowded) continue;
        seen++;
        if (this.rng() * seen < 1) {
          pc = col;
          pr = row;
        }
      }
    }
    if (pc < 0) return false;
    let k = -1;
    let options = 0;
    for (let i = 0; i < 4; i++) {
      if (!g.isRoad(pc + (DC[i] ?? 0), pr + (DR[i] ?? 0))) continue;
      options++;
      if (this.rng() * options < 1) k = i;
    }
    c.dc = DC[k] ?? 1;
    c.dr = DR[k] ?? 0;
    c.col = pc;
    c.row = pr;
    c.x = c.prevX = g.centerX(pc) - c.dr * t.laneOffset;
    c.z = c.prevZ = g.centerZ(pr) + c.dc * t.laneOffset;
    c.col += c.dc;
    c.row += c.dr;
    c.yaw = c.prevYaw = Math.atan2(c.dc, c.dr);
    c.speed = t.speed;
    c.held = 0;
    c.wait = 0;
    c.look = this.rng();
    c.active = true;
    return true;
  }
}
