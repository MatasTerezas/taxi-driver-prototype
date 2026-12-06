import { DEFAULT_TIP_RULE, type RidesTuning, type TipRuleId } from '../config/rides';
import { clamp } from '../core/math';
import { UNREACHABLE, type CurbSpot, type RoadGraph } from '../world/roadGraph';
import { computeFare, computeParTime, tipStrategy, type TipState } from './tips';

/**
 * Ride system (R2, DESIGN §3–4, §7, §10): hailing passengers, pickup by stopping, boarding, route,
 * drop-off by stopping in the zone, fare + tip. Pure logic: no DOM, no three.js; views read it.
 *
 * Every state has an exit (DESIGN §10):
 *  - hailing  → boarding (cab stops close) · inactive (timed out far away, then respawned elsewhere)
 *  - boarding → aboard (fixed duration) · hailing (cab drives off or the driver gets out; walks back)
 *  - aboard   → leaving (drop-off; the destination is always reachable, by construction)
 *  - leaving  → inactive (fixed duration)
 */
export type PassengerState = 'inactive' | 'hailing' | 'boarding' | 'aboard' | 'leaving';
export type RidePhase = 'search' | 'boarding' | 'riding';

export class Passenger {
  state: PassengerState = 'inactive';
  x = 0;
  z = 0;
  prevX = 0;
  prevZ = 0;
  yaw = 0;
  /** Curb spot: where they hail, or where they walk to after the ride. */
  spot = -1;
  /** Seconds in the current state. */
  timer = 0;
  /** Seconds since spawning (hail timeout). */
  age = 0;
  /** Boarding/leaving: start point, duration and which door (+1 left, -1 right). */
  fromX = 0;
  fromZ = 0;
  duration = 0;
  doorSign = 1;
  /** 1 = visible; fades to 0 at the end of leaving. */
  opacity = 1;
  /** Look variation for the view (0–1). */
  look = 0;
  /** True while walking (for the view's bob). */
  walking = false;
}

/** The cab as the ride system sees it. */
export interface CabState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  stoppedTime: number;
}

/** Door placement, cab-local (DESIGN §4; same numbers as the R1 ring). */
export interface DoorOffsets {
  doorSideOffset: number;
  doorForwardOffset: number;
}

/** Money earned so far; shared with the shop later (DESIGN §7). */
export interface Wallet {
  money: number;
  ridesDone: number;
}

/**
 * What objectives change about rides (DESIGN §9: one ride system, different data). Free roam uses the
 * defaults (`resetPlan`). Flat and mutable, so the objective runner can set it without allocating.
 */
export interface RidePlan {
  /** Hailing passengers kept in town. */
  hailCap: number;
  /** New hailing passengers spawn this far from the cab, m. */
  spawnMin: number;
  spawnMax: number;
  /**
   * 'range' = free-roam ride lengths; 'spot' = a fixed drop-off; 'meters' = a route at least `destMeters`
   * long to drive (up to `routeSlack` longer), through checkpoints when no single drop-off is that far
   * (DESIGN §9 ride sizing: the objectives' 30 s floors hold at any upgrade level).
   */
  destKind: 'range' | 'spot' | 'meters';
  destSpot: number;
  destMeters: number;
  /** 'meters' without checkpoints: only pickups with a long-enough direct route spawn (O1 keeps the loop plain). */
  directOnly: boolean;
  /** Hailing passengers spawn this far from the cab by road, m; 0 = the straight-line spawnMin/spawnMax. */
  pickupRoadMin: number;
  pickupRoadMax: number;
  /** With 'meters': prefer drop-offs at least `avoidMinSteps` road tiles from this field's zero (e.g. the park). */
  avoidField: Int16Array | null;
  avoidMinSteps: number;
  /** Drop-off zone radius multiplier (intro assist grows it). */
  dropScale: number;
}

/** One-shot events since the last `consumeEvents()`, for audio, HUD and particles. */
export interface RideEvents {
  boardStart: boolean;
  /** A route checkpoint was passed this frame. */
  viaPassed: boolean;
  boarded: boolean;
  boardCancelled: boolean;
  /** Payout this frame, $ (0 = none). */
  paidFare: number;
  paidTip: number;
  payX: number;
  payZ: number;
}

export class RideSystem {
  readonly passengers: Passenger[] = [];
  readonly events: RideEvents = {
    boardStart: false,
    viaPassed: false,
    boarded: false,
    boardCancelled: false,
    paidFare: 0,
    paidTip: 0,
    payX: 0,
    payZ: 0,
  };
  phase: RidePhase = 'search';
  /** Boarding or riding passenger (index into `passengers`), -1 if none. */
  current = -1;
  /** Destination spot index while riding, -1 if none. */
  dest = -1;
  /** Length of the whole ride (checkpoints included) by road, m: fare and par time follow it. */
  routeMeters = 0;
  /** Checkpoints (road tile indices) the ride passes before its drop-off, in order; `viaIndex` = next one. */
  readonly via: Int32Array;
  viaCount = 0;
  viaIndex = 0;
  readonly tip: TipState = { fare: 0, parTime: 0, elapsed: 0, driverAboard: true, tip: 0 };
  /** Tip rule for the next ride; objectives swap it (DESIGN §9). */
  tipRule: TipRuleId = DEFAULT_TIP_RULE;
  readonly plan: RidePlan;
  private activeRule: TipRuleId = DEFAULT_TIP_RULE;

  /** Route guidance: tiles from the cab's tile to the destination tile. Refreshed when the cab changes tile. */
  readonly routeTiles: Int32Array;
  routeCount = 0;
  /** Bumped whenever routeTiles changes, so views rebuild only then. */
  routeVersion = 0;

  private readonly routeField: Int16Array;
  private readonly scratch: Int16Array;
  private routeFrom = -1;
  private cabTile = -1;
  private cabDirCol = 0;
  private cabDirRow = 1;
  private spawnTimer = 0;

  constructor(
    private readonly graph: RoadGraph,
    readonly spots: readonly CurbSpot[],
    private readonly t: RidesTuning,
    private readonly door: DoorOffsets,
    private readonly rng: () => number = Math.random,
    readonly wallet: Wallet = { money: 0, ridesDone: 0 },
  ) {
    for (let i = 0; i < t.passengerPool; i++) this.passengers.push(new Passenger());
    this.via = new Int32Array(t.maxVia);
    this.plan = {
      hailCap: 0,
      spawnMin: 0,
      spawnMax: 0,
      destKind: 'range',
      destSpot: -1,
      destMeters: 0,
      directOnly: false,
      pickupRoadMin: 0,
      pickupRoadMax: 0,
      avoidField: null,
      avoidMinSteps: 0,
      dropScale: 1,
    };
    this.resetPlan();
    this.routeField = graph.makeField();
    this.scratch = graph.makeField();
    this.routeTiles = new Int32Array(graph.size);
  }

  get hailingCount(): number {
    let n = 0;
    for (const p of this.passengers) if (p.state === 'hailing') n++;
    return n;
  }

  get destSpot(): CurbSpot | undefined {
    return this.dest >= 0 ? this.spots[this.dest] : undefined;
  }

  /** The checkpoint the ride heads for now, as a road tile index, or -1 (none left: the drop-off is next). */
  get nextVia(): number {
    return this.phase === 'riding' && this.viaIndex < this.viaCount ? (this.via[this.viaIndex] ?? -1) : -1;
  }

  /** Free-roam defaults (DESIGN §7, §10). */
  resetPlan(): void {
    const p = this.plan;
    const t = this.t;
    p.hailCap = t.maxHailing;
    p.spawnMin = t.spawnMinDistance;
    p.spawnMax = t.spawnMaxDistance;
    p.destKind = 'range';
    p.destSpot = -1;
    p.destMeters = 0;
    p.directOnly = false;
    p.pickupRoadMin = 0;
    p.pickupRoadMax = 0;
    p.avoidField = null;
    p.avoidMinSteps = 0;
    p.dropScale = 1;
    this.tipRule = DEFAULT_TIP_RULE;
  }

  /** Effective drop-off radius, m. */
  get dropRadius(): number {
    return this.t.dropRadius * this.plan.dropScale;
  }

  consumeEvents(): void {
    const e = this.events;
    e.boardStart = e.boarded = e.boardCancelled = e.viaPassed = false;
    e.paidFare = e.paidTip = 0;
  }

  /** One fixed step. `driving` is false while the driver is on foot (or hopping in). */
  step(dt: number, cab: CabState, driving: boolean): void {
    const t = this.t;
    this.trackCab(cab);

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = t.spawnInterval;
      const plan = this.plan;
      if (this.hailingCount < plan.hailCap) {
        // Objectives size the search by road (DESIGN §9); free roam by straight-line distance.
        const byRoad = plan.pickupRoadMax > 0;
        this.spawn(cab, byRoad ? plan.pickupRoadMin : plan.spawnMin, byRoad ? plan.pickupRoadMax : plan.spawnMax, byRoad);
      }
    }

    for (const p of this.passengers) {
      p.prevX = p.x;
      p.prevZ = p.z;
      p.timer += dt;
      switch (p.state) {
        case 'hailing':
          this.stepHailing(p, cab, dt);
          break;
        case 'boarding':
          this.stepBoarding(p, cab, driving);
          break;
        case 'aboard':
          p.x = cab.x;
          p.z = cab.z;
          p.walking = false;
          break;
        case 'leaving':
          this.stepLeaving(p);
          break;
        case 'inactive':
          break;
      }
    }

    const stopped = driving && cab.stoppedTime >= t.stopConfirmTime;
    if (this.phase === 'search' && stopped) this.tryPickup(cab);
    if (this.phase === 'riding') {
      const s = this.tip;
      s.elapsed += dt;
      s.driverAboard = driving;
      tipStrategy(this.activeRule).update(s, dt);
      if (this.viaIndex < this.viaCount) {
        // Checkpoints are driven through, not stopped at: entering the tile counts.
        if (this.cabTile === this.via[this.viaIndex]) {
          this.viaIndex++;
          this.events.viaPassed = true;
          this.aimRoute();
        }
        this.refreshRoute();
        return;
      }
      const d = this.destSpot;
      if (d && stopped && (cab.x - d.zoneX) ** 2 + (cab.z - d.zoneZ) ** 2 <= this.dropRadius ** 2) this.dropOff(cab);
      else this.refreshRoute();
    }
  }

  /**
   * Plans a ride from a pickup spot exactly as boarding would: sets `dest`, the checkpoints and
   * `routeMeters`, and returns the drop-off spot. For the floor tests (DESIGN §9); the ride doesn't start.
   */
  planFrom(spot: number): number {
    this.viaCount = 0;
    this.viaIndex = 0;
    const s = this.spots[spot];
    this.dest = this.pickDestination(s ? s.roadIndex : this.cabTile, spot);
    return this.dest;
  }

  /** Debug: spawn a passenger close to the cab now (ignores the timer and the cap; needs a free slot). */
  spawnNow(cab: CabState): boolean {
    this.trackCab(cab);
    return this.spawn(cab, 12, 45, false);
  }

  /** Scripted spawn at a given curb spot (intro). False if the spot is unknown or no slot is free. */
  spawnAt(spot: number): boolean {
    const s = this.spots[spot];
    const p = this.passengers.find((q) => q.state === 'inactive');
    if (!s || !p) return false;
    this.place(p, spot);
    return true;
  }

  /** The curb spot closest to a point, -1 if there are none. */
  nearestSpot(x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s) continue;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /**
   * Assist (DESIGN §9 O1, §8 intro): the hailing passenger nearest the cab moves to the kerb spot nearest
   * (x, z), usually just ahead of the cab. Returns false if nobody is hailing.
   */
  bringPassengerNear(cab: CabState, x: number, z: number): boolean {
    let best: Passenger | undefined;
    let bestD = Infinity;
    for (const p of this.passengers) {
      if (p.state !== 'hailing') continue;
      const d = (p.x - cab.x) ** 2 + (p.z - cab.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    const spot = this.nearestSpot(x, z);
    if (!best || spot < 0) return false;
    this.place(best, spot);
    return true;
  }

  /** Waiting passengers leave (an objective without rides starts: nothing to distract from it). */
  clearHailing(): void {
    for (const p of this.passengers) if (p.state === 'hailing') p.state = 'inactive';
  }

  /** Every passenger gone, no ride (objective restart). */
  clearAll(): void {
    for (const p of this.passengers) p.state = 'inactive';
    this.phase = 'search';
    this.current = -1;
    this.dest = -1;
    this.viaCount = this.viaIndex = 0;
    this.routeCount = 0;
    this.routeVersion++;
    this.spawnTimer = 0;
  }

  /** Cancels a boarding in progress (the cab was teleported by Reset cab). */
  cancelBoarding(): void {
    const p = this.passengers[this.current];
    if (this.phase !== 'boarding' || !p) return;
    p.state = 'hailing';
    p.timer = 0;
    this.phase = 'search';
    this.current = -1;
  }

  /** Finishes the current boarding/ride on the spot with normal pay (debug skip, objective graceful end). */
  skipRide(cab: CabState): void {
    const p = this.passengers[this.current];
    if (!p) return;
    if (this.phase === 'boarding') this.finishBoarding(p);
    if (this.phase === 'riding') this.dropOff(cab);
  }

  // --- States ---

  private stepHailing(p: Passenger, cab: CabState, dt: number): void {
    const s = this.spots[p.spot];
    if (!s) {
      p.state = 'inactive';
      return;
    }
    p.age += dt;
    // Walk back to the spot after a cancelled boarding.
    const dx = s.x - p.x;
    const dz = s.z - p.z;
    const d = Math.hypot(dx, dz);
    const stepLen = this.t.walkSpeed * dt;
    if (d > stepLen) {
      p.x += (dx / d) * stepLen;
      p.z += (dz / d) * stepLen;
      p.yaw = Math.atan2(dx, dz);
      p.walking = true;
    } else {
      p.x = s.x;
      p.z = s.z;
      p.yaw = Math.atan2(s.nx, s.nz);
      p.walking = false;
    }
    if (p.age > this.t.hailTimeout) {
      const far = (cab.x - p.x) ** 2 + (cab.z - p.z) ** 2 > this.t.hailDespawnDistance ** 2;
      if (far) p.state = 'inactive';
      else p.age = 0;
    }
  }

  private stepBoarding(p: Passenger, cab: CabState, driving: boolean): void {
    if (!driving || cab.speed > this.t.boardCancelSpeed) {
      // Driving off (or getting out) cancels cleanly: they walk back and keep hailing.
      p.state = 'hailing';
      p.timer = 0;
      this.phase = 'search';
      this.current = -1;
      this.events.boardCancelled = true;
      return;
    }
    const k = clamp(p.timer / p.duration, 0, 1);
    const e = k * k * (3 - 2 * k);
    const dx = this.doorX(cab, p.doorSign);
    const dz = this.doorZ(cab, p.doorSign);
    p.x = p.fromX + (dx - p.fromX) * e;
    p.z = p.fromZ + (dz - p.fromZ) * e;
    p.yaw = Math.atan2(dx - p.fromX, dz - p.fromZ);
    p.walking = true;
    if (k >= 1) this.finishBoarding(p);
  }

  private stepLeaving(p: Passenger): void {
    const s = this.spots[p.spot];
    const t = this.t;
    if (p.timer < t.leaveTime && s) {
      const k = p.timer / t.leaveTime;
      p.x = p.fromX + (s.x - p.fromX) * k;
      p.z = p.fromZ + (s.z - p.fromZ) * k;
      p.yaw = Math.atan2(s.x - p.fromX, s.z - p.fromZ);
      p.walking = true;
      return;
    }
    p.walking = false;
    p.opacity = 1 - (p.timer - t.leaveTime) / t.fadeTime;
    if (p.opacity <= 0 || !s) {
      p.opacity = 0;
      p.state = 'inactive';
    }
  }

  private tryPickup(cab: CabState): void {
    let best = -1;
    let bestD2 = this.t.pickupRadius ** 2;
    for (let i = 0; i < this.passengers.length; i++) {
      const p = this.passengers[i];
      if (!p || p.state !== 'hailing') continue;
      const d2 = (cab.x - p.x) ** 2 + (cab.z - p.z) ** 2;
      if (d2 <= bestD2) {
        best = i;
        bestD2 = d2;
      }
    }
    const p = this.passengers[best];
    if (!p) return;
    const lx = this.doorX(cab, 1);
    const lz = this.doorZ(cab, 1);
    const rx = this.doorX(cab, -1);
    const rz = this.doorZ(cab, -1);
    p.doorSign = (p.x - lx) ** 2 + (p.z - lz) ** 2 <= (p.x - rx) ** 2 + (p.z - rz) ** 2 ? 1 : -1;
    const dist = Math.sqrt((p.doorSign > 0 ? (p.x - lx) ** 2 + (p.z - lz) ** 2 : (p.x - rx) ** 2 + (p.z - rz) ** 2));
    p.state = 'boarding';
    p.timer = 0;
    p.fromX = p.x;
    p.fromZ = p.z;
    p.duration = clamp(dist / this.t.boardWalkSpeed, this.t.boardMinTime, this.t.boardMaxTime);
    this.phase = 'boarding';
    this.current = best;
    this.events.boardStart = true;
  }

  private finishBoarding(p: Passenger): void {
    p.state = 'aboard';
    p.timer = 0;
    p.walking = false;
    const from = this.spots[p.spot];
    this.viaCount = 0;
    this.viaIndex = 0;
    this.dest = this.pickDestination(from ? from.roadIndex : this.cabTile, p.spot);
    const d = this.destSpot;
    if (!d) {
      // No destination at all (cannot happen on a connected map): end the ride without pay, never stuck.
      p.state = 'inactive';
      this.phase = 'search';
      this.current = -1;
      return;
    }
    this.aimRoute();
    this.activeRule = this.tipRule;
    const s = this.tip;
    s.fare = computeFare(this.routeMeters, this.t);
    s.parTime = computeParTime(this.routeMeters, this.t);
    s.elapsed = 0;
    s.driverAboard = true;
    tipStrategy(this.activeRule).start(s);
    this.phase = 'riding';
    this.routeFrom = -1;
    this.refreshRoute();
    this.events.boarded = true;
  }

  /** Points route guidance at the next checkpoint, or at the drop-off once they're all passed. */
  private aimRoute(): void {
    const target = this.viaIndex < this.viaCount ? (this.via[this.viaIndex] ?? -1) : (this.destSpot?.roadIndex ?? -1);
    this.graph.distancesFrom(target, this.routeField);
    this.routeFrom = -1;
  }

  private dropOff(cab: CabState): void {
    const p = this.passengers[this.current];
    const e = this.events;
    const tip = Math.round(this.tip.tip);
    e.paidFare += this.tip.fare;
    e.paidTip += tip;
    this.wallet.money += this.tip.fare + tip;
    this.wallet.ridesDone++;
    e.payX = cab.x;
    e.payZ = cab.z;
    if (p) {
      p.state = 'leaving';
      p.timer = 0;
      p.spot = this.dest;
      p.fromX = this.doorX(cab, p.doorSign);
      p.fromZ = this.doorZ(cab, p.doorSign);
      p.x = p.prevX = p.fromX;
      p.z = p.prevZ = p.fromZ;
      p.opacity = 1;
    }
    this.phase = 'search';
    this.current = -1;
    this.dest = -1;
    this.viaCount = this.viaIndex = 0;
    this.routeCount = 0;
    this.routeVersion++;
  }

  // --- Selection (pure given rng; reservoir sampling, so no candidate arrays) ---

  /**
   * Spawns a hailing passenger on a sidewalk spot reachable by road from the cab, between minD and maxD
   * from it (straight line), spaced from other passengers and the destination. Relaxes the max distance
   * if nothing fits. Returns false if there is no free slot or no spot.
   */
  private spawn(cab: CabState, minD: number, maxD: number, byRoad: boolean): boolean {
    let p: Passenger | undefined;
    for (const q of this.passengers) {
      if (q.state === 'inactive') {
        p = q;
        break;
      }
    }
    if (!p || this.cabTile < 0) return false;
    this.graph.distancesFrom(this.cabTile, this.scratch);
    let pick = this.sampleSpawn(cab, minD, maxD, byRoad);
    if (pick < 0) pick = this.sampleSpawn(cab, minD, Infinity, byRoad);
    if (pick < 0) pick = this.sampleSpawn(cab, 0, Infinity, byRoad);
    if (!this.spots[pick]) return false;
    this.place(p, pick);
    return true;
  }

  private place(p: Passenger, spot: number): void {
    const s = this.spots[spot];
    if (!s) return;
    p.state = 'hailing';
    p.spot = spot;
    p.x = p.prevX = s.x;
    p.z = p.prevZ = s.z;
    p.yaw = Math.atan2(s.nx, s.nz);
    p.timer = 0;
    p.age = 0;
    p.opacity = 1;
    p.walking = false;
    p.look = this.rng();
  }

  /**
   * `byRoad`: the bounds are road metres from the cab (objectives size the search, DESIGN §9), and with a
   * `directOnly` plan the spot must have a long-enough direct ride (the last relaxation, min 0, drops that).
   */
  private sampleSpawn(cab: CabState, minD: number, maxD: number, byRoad: boolean): number {
    const minD2 = minD * minD;
    const maxD2 = maxD * maxD;
    const space2 = this.t.spawnSpacing ** 2;
    const dest = this.destSpot;
    const plan = this.plan;
    const tile = this.graph.grid.tileSize;
    const direct = plan.destKind === 'meters' && plan.directOnly ? this.legSteps(plan.destMeters) + 1 : 0;
    const anyFar = direct > 0 && this.anyFar;
    let seen = 0;
    let pick = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      const steps = s ? (this.scratch[s.roadIndex] ?? UNREACHABLE) : UNREACHABLE;
      if (!s || steps === UNREACHABLE) continue;
      if (byRoad) {
        const m = steps * tile;
        if (m < minD || m > maxD) continue;
      } else {
        const d2 = (s.x - cab.x) ** 2 + (s.z - cab.z) ** 2;
        if (d2 < minD2 || d2 > maxD2) continue;
      }
      if (direct > 0 && minD > 0 && this.reach(s.roadIndex, i, anyFar) < direct) continue;
      if (dest && (s.x - dest.x) ** 2 + (s.z - dest.z) ** 2 < space2) continue;
      if (this.crowded(s, space2)) continue;
      seen++;
      if (this.rng() * seen < 1) pick = i;
    }
    return pick;
  }

  /**
   * Picks the drop-off by the plan and sets `routeMeters`. Returns -1 only if nothing is reachable.
   *  - 'range': road distance in the free-roam ride range; else the farthest reachable spot.
   *  - 'spot': that spot (intro).
   *  - 'meters': a route within ±20% of the target length (random among those, else the closest), away
   *    from `avoidField` when any spot can be (DESIGN §9 ride length vs upgrade level).
   */
  private pickDestination(fromRoad: number, fromSpot: number): number {
    const t = this.t;
    const plan = this.plan;
    const tile = this.graph.grid.tileSize;
    const space2 = t.spawnSpacing ** 2;
    this.graph.distancesFrom(fromRoad, this.scratch);
    let pick = -1;
    if (plan.destKind === 'spot') {
      const s = this.spots[plan.destSpot];
      if (s && plan.destSpot !== fromSpot && (this.scratch[s.roadIndex] ?? UNREACHABLE) !== UNREACHABLE) pick = plan.destSpot;
    } else if (plan.destKind === 'meters') {
      pick = this.pickByLength(fromRoad, fromSpot, plan.destMeters, space2);
      if (pick >= 0) return pick;
    }
    if (pick < 0) pick = this.pickInRange(fromSpot, space2);
    const s = this.spots[pick];
    this.routeMeters = s ? (this.scratch[s.roadIndex] ?? 0) * tile : 0;
    return pick;
  }

  /** Road tiles a leg needs so the driven distance is at least `meters` (the cab may stop anywhere in the end tile). */
  private legSteps(meters: number): number {
    return Math.ceil(meters / this.graph.grid.tileSize);
  }

  /** A drop-off spot may be used: not the pickup, and away from the plan's avoid field when possible. */
  private dropAllowed(s: CurbSpot, i: number, fromSpot: number, anyFar: boolean): boolean {
    const plan = this.plan;
    if (i === fromSpot) return false;
    if (anyFar && plan.avoidField && (plan.avoidField[s.roadIndex] ?? 0) < plan.avoidMinSteps) return false;
    return true;
  }

  /** Longest direct road distance, in steps, from a road tile to an allowed drop-off (-1 if none). */
  private reach(fromRoad: number, fromSpot: number, anyFar: boolean): number {
    let best = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar)) continue;
      best = Math.max(best, this.graph.dist(fromRoad, s.roadIndex));
    }
    return best;
  }

  /** Some spot is far enough from the avoid field (else the rule is dropped rather than leave no drop-off). */
  private get anyFar(): boolean {
    const plan = this.plan;
    if (!plan.avoidField) return false;
    for (const s of this.spots) if ((plan.avoidField[s.roadIndex] ?? 0) >= plan.avoidMinSteps) return true;
    return false;
  }

  /**
   * 'meters' plans (DESIGN §9): a drop-off whose route is at least `meters` to drive and at most `routeSlack`
   * longer. With n legs (checkpoints + 1) the road route must be ≥ the driven length + n tiles, because the
   * cab counts a checkpoint on entering its tile and may stop anywhere in the end tile. When no single
   * drop-off is far enough (a fast cab in a small town), checkpoints are added: each a road tile far from the
   * previous points from which the rest of the length can still be found. Falls back to the farthest spot.
   */
  private pickByLength(fromRoad: number, fromSpot: number, meters: number, space2: number): number {
    const t = this.t;
    const tile = this.graph.grid.tileSize;
    const need = this.legSteps(meters);
    const anyFar = this.anyFar;
    let cur = fromRoad;
    let used = 0;
    for (let legs = 1; legs <= t.maxVia + 1; legs++) {
      const lo = need + legs - used;
      const hi = Math.ceil((need + legs) * (1 + t.routeSlack)) - used;
      const pick = this.spotAtSteps(cur, fromSpot, lo, hi, space2, anyFar);
      if (pick >= 0) {
        this.routeMeters = (used + this.graph.dist(cur, this.spots[pick]?.roadIndex ?? -1)) * tile;
        return pick;
      }
      if (legs > t.maxVia || this.plan.directOnly) break;
      const v = this.pickVia(cur, fromRoad, lo, fromSpot, anyFar);
      if (v < 0) break;
      used += this.graph.dist(cur, v);
      cur = v;
      this.via[this.viaCount++] = v;
    }
    // Nothing fits (cannot happen at the tested levels): the longest drive available from here.
    let far = -1;
    let farD = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar)) continue;
      const d = this.graph.dist(cur, s.roadIndex);
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far < 0) {
      this.viaCount = 0;
      return -1;
    }
    this.routeMeters = (used + farD) * tile;
    return far;
  }

  /** A random allowed, uncrowded drop-off between lo and hi road steps from `from`, or -1. */
  private spotAtSteps(from: number, fromSpot: number, lo: number, hi: number, space2: number, anyFar: boolean): number {
    let seen = 0;
    let pick = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar) || this.crowded(s, space2)) continue;
      const d = this.graph.dist(from, s.roadIndex);
      if (d < lo || d > hi) continue;
      seen++;
      if (this.rng() * seen < 1) pick = i;
    }
    return pick;
  }

  /**
   * A checkpoint after `cur`: a road tile at least `viaMinLegTiles` from every point of the route so far
   * (no doubling back over the same corner), from which a drop-off can still close the remaining length.
   * Random among those; otherwise the one that gets furthest.
   */
  private pickVia(cur: number, start: number, remaining: number, fromSpot: number, anyFar: boolean): number {
    const g = this.graph;
    const minLeg = this.t.viaMinLegTiles;
    let seen = 0;
    let pick = -1;
    let best = -1;
    let bestScore = -1;
    for (let v = 0; v < g.size; v++) {
      if (!g.isDrivable(v) || this.graph.grid.rule(g.colOf(v), g.rowOf(v))?.kind === 'garagePad') continue;
      const dv = g.dist(cur, v);
      if (dv < minLeg || dv >= remaining) continue;
      if (g.dist(start, v) < minLeg) continue;
      let clash = false;
      for (let k = 0; k < this.viaCount; k++) if (g.dist(this.via[k] ?? -1, v) < minLeg) clash = true;
      if (clash) continue;
      // +1: the next leg is one more leg (see pickByLength).
      const rest = remaining - dv + 1;
      const r = this.reach(v, fromSpot, anyFar);
      if (r >= rest) {
        seen++;
        if (this.rng() * seen < 1) pick = v;
      } else if (dv + r > bestScore) {
        bestScore = dv + r;
        best = v;
      }
    }
    return pick >= 0 ? pick : best;
  }

  private pickInRange(fromSpot: number, space2: number): number {
    const t = this.t;
    const tile = this.graph.grid.tileSize;
    let seen = 0;
    let pick = -1;
    let far = -1;
    let farD = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || i === fromSpot) continue;
      const steps = this.scratch[s.roadIndex] ?? UNREACHABLE;
      if (steps === UNREACHABLE) continue;
      const m = steps * tile;
      if (m > farD) {
        farD = m;
        far = i;
      }
      if (m < t.rideMinDistance || m > t.rideMaxDistance) continue;
      // Not next to someone hailing: stopping there would pick them up straight away.
      if (this.crowded(s, space2)) continue;
      seen++;
      if (this.rng() * seen < 1) pick = i;
    }
    return pick < 0 ? far : pick;
  }

  /** A hailing, boarding or leaving passenger stands within the spacing of this spot. */
  private crowded(s: CurbSpot, space2: number): boolean {
    for (const q of this.passengers) {
      if (q.state === 'inactive' || q.state === 'aboard') continue;
      if ((s.x - q.x) ** 2 + (s.z - q.z) ** 2 < space2) return true;
    }
    return false;
  }

  // --- Cab tracking and route ---

  private trackCab(cab: CabState): void {
    const g = this.graph.grid;
    const col = g.colAt(cab.x);
    const row = g.rowAt(cab.z);
    // Push-out keeps the cab centre on drivable tiles; if it ever isn't, keep the last good tile.
    if (g.isDrivable(col, row)) this.cabTile = this.graph.index(col, row);
    const fx = Math.sin(cab.yaw);
    const fz = Math.cos(cab.yaw);
    if (Math.abs(fx) > Math.abs(fz)) {
      this.cabDirCol = fx > 0 ? 1 : -1;
      this.cabDirRow = 0;
    } else {
      this.cabDirCol = 0;
      this.cabDirRow = fz > 0 ? 1 : -1;
    }
  }

  private refreshRoute(): void {
    if (this.cabTile === this.routeFrom || this.cabTile < 0) return;
    const n = this.graph.trace(this.routeField, this.cabTile, this.cabDirCol, this.cabDirRow, this.routeTiles);
    // Keep the previous route if this tile somehow has none (never leave guidance empty mid-ride).
    if (n === 0) return;
    this.routeFrom = this.cabTile;
    this.routeCount = n;
    this.routeVersion++;
  }

  private doorX(cab: CabState, sign: number): number {
    return cab.x + Math.cos(cab.yaw) * this.door.doorSideOffset * sign + Math.sin(cab.yaw) * this.door.doorForwardOffset;
  }

  private doorZ(cab: CabState, sign: number): number {
    return cab.z - Math.sin(cab.yaw) * this.door.doorSideOffset * sign + Math.cos(cab.yaw) * this.door.doorForwardOffset;
  }
}
