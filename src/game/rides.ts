import type { ErrandId, PassengerKind } from '../config/objectives';
import { DEFAULT_TIP_RULE, TIP_RULES, type RidesTuning, type TipRuleId } from '../config/rides';
import { clamp } from '../core/math';
import { UNREACHABLE, type CurbSpot, type RoadGraph } from '../world/roadGraph';
import { RouteGuide } from './routeGuide';
import { computeFare, newTipState, parTimeFor, tipStrategy, type TipSignals, type TipState } from './tips';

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
  /** Passenger type (look); 2 in `group` = a pair of friends travelling together (carpool, O9). */
  kind: PassengerKind = 'regular';
  group = 1;
}

/** Signals for a parked cab or a driver on foot: nothing moves the cargo. */
export const STILL: TipSignals = { drifting: false, bump: 0, accelForward: 0, accelLateral: 0, speed: 0, topSpeed: 1, brakeDecel: 1 };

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
  /** Lifetime fares + tips + bonuses, and tips alone, $ (end-of-shift summary). */
  earned: number;
  tips: number;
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
   * long to drive (up to `routeSlack` longer), split into legs through the plan's `errands` (DESIGN §9 ride
   * sizing: the objectives keep their length at their level tier).
   */
  destKind: 'range' | 'spot' | 'meters';
  destSpot: number;
  destMeters: number;
  /**
   * Labelled errand stops on the way, in order (DESIGN §9 v1.2). A 'meters' ride without errands (and one
   * stop) is direct: only pickups with a long-enough direct route spawn.
   */
  errands: readonly ErrandId[];
  /** Hailing passengers spawn this far from the cab by road, m; 0 = the straight-line spawnMin/spawnMax. */
  pickupRoadMin: number;
  pickupRoadMax: number;
  /** With 'meters': prefer drop-offs at least `avoidMinSteps` road tiles from this field's zero (e.g. the park). */
  avoidField: Int16Array | null;
  avoidMinSteps: number;
  /** Drop-off zone radius multiplier (intro assist grows it). */
  dropScale: number;
  /** Drop-offs per ride: 2 = carpool, either order (DESIGN §9 O9). */
  stops: number;
  /** With 'meters': drop-offs only within `nearMaxSteps` road tiles of this field's zero (O7, O10 seafront). */
  nearField: Int16Array | null;
  nearMaxSteps: number;
  /** Tip multiplier at payout (O8 streak). */
  tipMult: number;
  /** Passenger type for new spawns. */
  kind: PassengerKind;
}

/** One-shot events since the last `consumeEvents()`, for audio, HUD and particles. */
export interface RideEvents {
  boardStart: boolean;
  /** The errand stop just made (the cab stopped in its zone), else null. */
  errandDone: ErrandId | null;
  boarded: boolean;
  boardCancelled: boolean;
  /** Payout this frame, $ (0 = none). */
  paidFare: number;
  paidTip: number;
  payX: number;
  payZ: number;
  /** The payout included the early-arrival bonus (in a hurry). */
  early: boolean;
  /** The first friend of a carpool got out (the ride goes on). */
  firstStop: boolean;
}

/** No errands (free roam, direct rides). */
const NO_ERRANDS: readonly ErrandId[] = [];

export class RideSystem {
  readonly passengers: Passenger[] = [];
  readonly events: RideEvents = {
    boardStart: false,
    errandDone: null,
    boarded: false,
    boardCancelled: false,
    paidFare: 0,
    paidTip: 0,
    payX: 0,
    payZ: 0,
    early: false,
    firstStop: false,
  };
  phase: RidePhase = 'search';
  /** Boarding or riding passenger (index into `passengers`), -1 if none. */
  current = -1;
  /** Destination spot index while riding, -1 if none. Carpool: the guided stop. */
  dest = -1;
  /** Carpool's other stop, -1 if none (or once the first friend is out). */
  dest2 = -1;
  /** Route chevrons shown. False while a carpool's order is the player's choice (DESIGN §9 O9). */
  guide = true;
  /** Fare already paid this ride (carpool's first stop), $. */
  farePaid = 0;
  /** The last delivered ride arrived within par time (O8 streak). */
  lastOnTime = false;
  /** Effective top speed, m/s, set by the game each step (par time of the in-a-hurry and VIP rules). */
  topSpeed = 0;
  /** Length of the whole ride (errand legs included) by road, m: fare and par time follow it. */
  routeMeters = 0;
  /** Errand stops (curb spot indices) before the drop-off, in order; `errandIndex` = the next one. */
  readonly errandSpots: Int32Array;
  errandCount = 0;
  errandIndex = 0;
  /** The errands of the ride in progress (the plan's, when it boarded). */
  private errandIds: readonly ErrandId[] = NO_ERRANDS;
  readonly tip: TipState = newTipState();
  /** Tip rule for the next ride; objectives swap it (DESIGN §9). */
  tipRule: TipRuleId = DEFAULT_TIP_RULE;
  readonly plan: RidePlan;
  private activeRule: TipRuleId = DEFAULT_TIP_RULE;

  /** Route guidance to the next errand stop, else the (guided) drop-off; it also tracks the cab's road tile. */
  readonly route: RouteGuide;

  private readonly scratch: Int16Array;
  private spawnTimer = 0;

  constructor(
    private readonly graph: RoadGraph,
    readonly spots: readonly CurbSpot[],
    private readonly t: RidesTuning,
    private readonly door: DoorOffsets,
    private readonly rng: () => number = Math.random,
    readonly wallet: Wallet = { money: 0, ridesDone: 0, earned: 0, tips: 0 },
  ) {
    for (let i = 0; i < t.passengerPool; i++) this.passengers.push(new Passenger());
    this.errandSpots = new Int32Array(t.maxErrands);
    this.plan = {
      hailCap: 0,
      spawnMin: 0,
      spawnMax: 0,
      destKind: 'range',
      destSpot: -1,
      destMeters: 0,
      errands: NO_ERRANDS,
      pickupRoadMin: 0,
      pickupRoadMax: 0,
      avoidField: null,
      avoidMinSteps: 0,
      dropScale: 1,
      stops: 1,
      nearField: null,
      nearMaxSteps: 0,
      tipMult: 1,
      kind: 'regular',
    };
    this.resetPlan();
    this.route = new RouteGuide(graph);
    this.scratch = graph.makeField();
  }

  get hailingCount(): number {
    let n = 0;
    for (const p of this.passengers) if (p.state === 'hailing') n++;
    return n;
  }

  get destSpot(): CurbSpot | undefined {
    return this.dest >= 0 ? this.spots[this.dest] : undefined;
  }

  /** Tip rule of the ride in progress (HUD). */
  get rule(): TipRuleId {
    return this.activeRule;
  }

  get dest2Spot(): CurbSpot | undefined {
    return this.dest2 >= 0 ? this.spots[this.dest2] : undefined;
  }

  /** The errand stop the ride heads for now (curb spot), or undefined (none left: the drop-off is next and shows). */
  get nextErrand(): CurbSpot | undefined {
    return this.phase === 'riding' && this.errandIndex < this.errandCount ? this.spots[this.errandSpots[this.errandIndex] ?? -1] : undefined;
  }

  /** Which errand that is (label, icon), or null. */
  get nextErrandId(): ErrandId | null {
    return this.nextErrand ? (this.errandIds[this.errandIndex] ?? null) : null;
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
    p.errands = NO_ERRANDS;
    p.pickupRoadMin = 0;
    p.pickupRoadMax = 0;
    p.avoidField = null;
    p.avoidMinSteps = 0;
    p.dropScale = 1;
    p.stops = 1;
    p.nearField = null;
    p.nearMaxSteps = 0;
    p.tipMult = 1;
    p.kind = 'regular';
    this.tipRule = DEFAULT_TIP_RULE;
  }

  /** Effective drop-off radius, m. */
  get dropRadius(): number {
    return this.t.dropRadius * this.plan.dropScale;
  }

  consumeEvents(): void {
    const e = this.events;
    e.boardStart = e.boarded = e.boardCancelled = e.early = e.firstStop = false;
    e.errandDone = null;
    e.paidFare = e.paidTip = 0;
  }

  /**
   * One fixed step. `driving` is false while the driver is on foot (or hopping in); `sig` = the cab's
   * driving this step, for the tip rules (DESIGN §7).
   */
  step(dt: number, cab: CabState, driving: boolean, sig: TipSignals = STILL): void {
    const t = this.t;
    this.route.track(cab.x, cab.z, cab.yaw);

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
      tipStrategy(this.activeRule).update(s, dt, driving ? sig : STILL);
      const errand = this.nextErrand;
      if (errand) {
        // An errand is a real stop, like a drop-off: stopping in its zone counts (DESIGN §9 v1.2).
        if (stopped && this.inZone(cab, errand)) {
          this.events.errandDone = this.errandIds[this.errandIndex] ?? null;
          this.errandIndex++;
          this.aimRoute();
          // Carpool after its errand (phase 9, O9): now both stops show and the order is the player's.
          if (this.errandIndex >= this.errandCount && this.dest2 >= 0) this.guide = false;
        }
        this.route.refresh();
        return;
      }
      const d = this.destSpot;
      const d2 = this.dest2Spot;
      if (d2 && stopped && this.inZone(cab, d2)) {
        // The other stop first: it becomes the guided one, then the friend gets out there.
        const t2 = this.dest;
        this.dest = this.dest2;
        this.dest2 = t2;
        this.firstStop(cab);
      } else if (d && stopped && this.inZone(cab, d)) {
        if (this.dest2 >= 0) this.firstStop(cab);
        else this.dropOff(cab, 1);
      } else if (this.guide) this.route.refresh();
    }
  }

  private inZone(cab: CabState, s: CurbSpot): boolean {
    return (cab.x - s.zoneX) ** 2 + (cab.z - s.zoneZ) ** 2 <= this.dropRadius ** 2;
  }

  /**
   * Assist (O4, O10): the errands still ahead are done "by phone", so the route runs straight to the
   * drop-off. Pay stays as planned (it never pays less, DESIGN §9).
   */
  dropErrands(): void {
    if (this.phase !== 'riding' || this.errandIndex >= this.errandCount) return;
    this.errandCount = this.errandIndex;
    this.aimRoute();
    this.route.refresh();
  }

  /**
   * Assist (O9): the route line picks the carpool stop nearer the cab by road. An errand still ahead (phase 9)
   * is sorted by phone first, as in O4/O10.
   */
  guideNearerStop(): void {
    if (this.phase !== 'riding' || this.dest2 < 0) return;
    if (this.errandIndex < this.errandCount) this.errandCount = this.errandIndex;
    else if (this.guide) return;
    const a = this.destSpot;
    const b = this.dest2Spot;
    if (a && b && this.graph.dist(this.route.tile, b.roadIndex) < this.graph.dist(this.route.tile, a.roadIndex)) {
      const t = this.dest;
      this.dest = this.dest2;
      this.dest2 = t;
    }
    this.guide = true;
    this.aimRoute();
    this.route.refresh();
  }

  /**
   * O8 buzzer (DESIGN §9): a ride in progress ends where the cab is and pays fare × the share of the route
   * already driven, plus the tip earned so far. A boarding in progress is cancelled (nothing driven yet).
   */
  completeProRata(cab: CabState): void {
    if (this.phase === 'boarding') {
      this.cancelBoarding();
      return;
    }
    if (this.phase !== 'riding') return;
    const g = this.graph;
    let left = 0;
    let at = this.route.tile;
    for (let k = this.errandIndex; k < this.errandCount; k++) {
      const v = this.spots[this.errandSpots[k] ?? -1]?.roadIndex ?? at;
      left += Math.max(0, g.dist(at, v));
      at = v;
    }
    const d = this.destSpot;
    if (d) left += Math.max(0, g.dist(at, d.roadIndex));
    const d2 = this.dest2Spot;
    if (d && d2) left += Math.max(0, g.dist(d.roadIndex, d2.roadIndex));
    const frac = this.routeMeters > 0 ? clamp(1 - (left * g.grid.tileSize) / this.routeMeters, 0, 1) : 1;
    this.dest2 = -1;
    this.dropOff(cab, frac);
  }

  /**
   * Plans a ride from a pickup spot exactly as boarding would: sets `dest`, the errands and
   * `routeMeters`, and returns the drop-off spot. For the floor tests (DESIGN §9); the ride doesn't start.
   */
  planFrom(spot: number): number {
    this.errandCount = 0;
    this.errandIndex = 0;
    this.errandIds = this.plan.errands;
    this.dest2 = -1;
    const s = this.spots[spot];
    this.dest = this.pickDestination(s ? s.roadIndex : this.route.tile, spot);
    return this.dest;
  }

  /** Debug: spawn a passenger close to the cab now (ignores the timer and the cap; needs a free slot). */
  spawnNow(cab: CabState): boolean {
    this.route.track(cab.x, cab.z, cab.yaw);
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
    this.dest = this.dest2 = -1;
    this.errandCount = this.errandIndex = 0;
    this.route.clear();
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
    if (this.phase === 'riding') {
      this.dest2 = -1;
      this.dropOff(cab, 1);
    }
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
    this.errandCount = 0;
    this.errandIndex = 0;
    this.errandIds = this.plan.errands;
    this.dest2 = -1;
    this.dest = this.pickDestination(from ? from.roadIndex : this.route.tile, p.spot);
    const d = this.destSpot;
    if (!d) {
      // No destination at all (cannot happen on a connected map): end the ride without pay, never stuck.
      p.state = 'inactive';
      this.phase = 'search';
      this.current = -1;
      return;
    }
    this.activeRule = this.tipRule;
    const s = this.tip;
    s.fare = computeFare(this.routeMeters, this.t);
    s.parTime = parTimeFor(TIP_RULES[this.activeRule], this.routeMeters, this.topSpeed, this.t, this.errandCount + (this.dest2 >= 0 ? 1 : 0));
    s.elapsed = 0;
    s.driverAboard = true;
    s.protect = false;
    tipStrategy(this.activeRule).start(s);
    this.farePaid = 0;
    // Carpool: the order is the player's call, so no route line until they pick (or the assist does). An errand
    // first (phase 9) is guided as usual; the choice starts once it is done.
    this.guide = this.dest2 < 0 || this.errandCount > 0;
    this.phase = 'riding';
    // Aimed after the errands are planned, at the first errand (phase 8 fix: it used to aim while still
    // boarding, at the final drop-off, and the view drew a diagonal from there to the errand zone).
    this.aimRoute();
    if (this.guide) this.route.refresh();
    this.events.boarded = true;
  }

  /**
   * Points route guidance at the next errand stop, or at the drop-off once they're all done. Chosen by the
   * errand index alone, never by the phase, so it is right whenever it is called (boarding included).
   */
  private aimRoute(): void {
    const errand = this.errandIndex < this.errandCount ? this.spots[this.errandSpots[this.errandIndex] ?? -1] : undefined;
    const s = errand ?? this.destSpot;
    if (s) this.route.aim(s.roadIndex, s.zoneX, s.zoneZ);
    else this.route.clear();
  }

  /**
   * Carpool's first stop (DESIGN §9 O9): one friend gets out with half the fare and half the tip so far; the
   * ride goes on to the other stop with the route line back on.
   */
  private firstStop(cab: CabState): void {
    const s = this.tip;
    const fare = Math.floor(s.fare / 2);
    const tip = Math.floor(s.tip / 2);
    s.tip -= tip;
    this.farePaid = fare;
    this.pay(cab, fare, tip);
    this.events.firstStop = true;
    const rider = this.passengers[this.current];
    if (rider) rider.group = 1;
    const friend = this.passengers.find((q) => q.state === 'inactive');
    if (friend) {
      friend.kind = rider?.kind ?? 'friends';
      friend.look = ((rider?.look ?? 0) + 0.5) % 1;
      friend.group = 1;
      this.leave(friend, cab, rider?.doorSign ?? 1, this.dest);
    }
    this.dest = this.dest2;
    this.dest2 = -1;
    this.guide = true;
    this.aimRoute();
    this.route.refresh();
  }

  private pay(cab: CabState, fare: number, tip: number): void {
    const e = this.events;
    e.paidFare += fare;
    e.paidTip += tip;
    this.wallet.money += fare + tip;
    this.wallet.earned += fare + tip;
    this.wallet.tips += tip;
    e.payX = cab.x;
    e.payZ = cab.z;
  }

  private leave(p: Passenger, cab: CabState, doorSign: number, spot: number): void {
    p.state = 'leaving';
    p.timer = 0;
    p.spot = spot;
    p.doorSign = doorSign;
    p.fromX = this.doorX(cab, doorSign);
    p.fromZ = this.doorZ(cab, doorSign);
    p.x = p.prevX = p.fromX;
    p.z = p.prevZ = p.fromZ;
    p.opacity = 1;
  }

  /** Ends the ride: `frac` of the remaining fare (1 = full; O8's buzzer pays pro rata), the tip and any early bonus. */
  private dropOff(cab: CabState, frac: number): void {
    const p = this.passengers[this.current];
    const s = this.tip;
    const bonus = frac >= 1 ? tipStrategy(this.activeRule).bonus(s) : 0;
    const tip = Math.round((s.tip + bonus) * this.plan.tipMult);
    this.events.early = bonus > 0;
    this.lastOnTime = frac >= 1 && s.elapsed <= s.parTime;
    this.pay(cab, Math.round((s.fare - this.farePaid) * frac), tip);
    this.wallet.ridesDone++;
    if (p) {
      this.leave(p, cab, p.doorSign, this.dest);
      p.group = 1;
    }
    this.phase = 'search';
    this.current = -1;
    this.dest = this.dest2 = -1;
    this.guide = true;
    this.errandCount = this.errandIndex = 0;
    this.route.clear();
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
    if (!p || this.route.tile < 0) return false;
    this.graph.distancesFrom(this.route.tile, this.scratch);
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
    p.kind = this.plan.kind;
    p.group = this.plan.stops > 1 ? 2 : 1;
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
    const direct = plan.destKind === 'meters' && plan.errands.length === 0 && plan.stops === 1 ? this.legSteps(plan.destMeters) + 1 : 0;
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
      pick = plan.stops > 1 ? this.pickPair(fromRoad, fromSpot, plan.destMeters, space2) : this.pickByLength(fromRoad, fromSpot, plan.destMeters, space2);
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
    if (plan.nearField) {
      const d = plan.nearField[s.roadIndex] ?? UNREACHABLE;
      if (d === UNREACHABLE || d > plan.nearMaxSteps) return false;
    }
    return true;
  }

  /**
   * Carpool (DESIGN §9 O9): two drop-offs A and B whose *shorter* order (nearer stop first, then the other)
   * makes the route at least `meters` to drive and at most `routeSlack` longer, each stop well apart from the
   * pickup and from each other (phase 7: no checkpoints; the level tiers keep the length inside the town).
   * Falls back to the pair nearest that length. Phase 9: errands first (O9 pizza). Sets `dest2`; returns A.
   */
  private pickPair(fromRoad: number, fromSpot: number, meters: number, space2: number): number {
    const g = this.graph;
    const n = Math.min(this.errandIds.length, this.errandSpots.length);
    const lo = this.legSteps(meters) + 2 + n;
    const hi = Math.ceil(lo * (1 + this.t.routeSlack));
    const anyFar = this.anyFar;
    // Phase 9 (O9): errands first (the friends' pizza), then the pair from the last errand. The errand leg takes
    // about one third of the length (the pair's two legs the rest). A few tries, then the longest pair found.
    let used = 0;
    let cur = fromRoad;
    // First tries keep both drop-offs leading on from the errand (no nearer the pickup), then any shape.
    const tries = n > 0 ? 2 * Math.max(1, this.t.errandTries) : 1;
    for (let k0 = 0; k0 < tries; k0++) {
      const forward = n > 0 && k0 < this.t.errandTries;
      this.errandCount = 0;
      used = 0;
      cur = fromRoad;
      for (let k = 0; k < n; k++) {
        const e = this.pickErrand(cur, fromRoad, fromSpot, lo - used, n + 2 - k, space2, anyFar, false);
        const s = this.spots[e];
        if (!s) break;
        used += g.dist(cur, s.roadIndex);
        cur = s.roadIndex;
        this.errandSpots[this.errandCount++] = e;
      }
      if (this.errandCount < n) continue;
      if (this.pairFrom(cur, fromRoad, fromSpot, lo - used, hi - used, space2, anyFar, forward ? used : 0)) break;
    }
    if (this.errandCount < n) {
      // No errand fits (not at the tested tiers): a plain carpool rather than no ride.
      this.errandCount = 0;
      used = 0;
      cur = fromRoad;
      this.pairFrom(cur, fromRoad, fromSpot, lo, hi, space2, anyFar);
    }
    const sa = this.spots[this.pairA];
    const sb = this.spots[this.pairB];
    if (!sa || !sb) {
      this.errandCount = 0;
      return -1;
    }
    this.dest2 = this.pairB;
    this.routeMeters = (used + this.pairLen) * this.graph.grid.tileSize;
    return this.pairA;
  }

  private pairA = -1;
  private pairB = -1;
  private pairLen = 0;

  /**
   * A random stop pair from road tile `from` whose shorter order is lo–hi steps (true), else the pair nearest it
   * (false). Both stops ≥ `errandMinLegTiles` from `from`, from the pickup and from each other, and ≥ `back` road
   * steps from the pickup (phase 9: after an errand, the drop-offs lead on). Writes pairA/B/Len.
   */
  private pairFrom(from: number, pickup: number, fromSpot: number, lo: number, hi: number, space2: number, anyFar: boolean, back = 0): boolean {
    const g = this.graph;
    const minLeg = this.t.errandMinLegTiles;
    let seen = 0;
    let best = -1;
    this.pairA = this.pairB = -1;
    let ba = -1;
    let bb = -1;
    let bestLen = 0;
    for (let a = 0; a < this.spots.length; a++) {
      const sa = this.spots[a];
      if (!sa || !this.dropAllowed(sa, a, fromSpot, anyFar) || this.crowded(sa, space2)) continue;
      const da = g.dist(from, sa.roadIndex);
      const pa = g.dist(pickup, sa.roadIndex);
      if (da < minLeg || pa < minLeg || pa < back) continue;
      for (let b = a + 1; b < this.spots.length; b++) {
        const sb = this.spots[b];
        if (!sb || !this.dropAllowed(sb, b, fromSpot, anyFar) || this.crowded(sb, space2)) continue;
        const db = g.dist(from, sb.roadIndex);
        const dab = g.dist(sa.roadIndex, sb.roadIndex);
        const pb = g.dist(pickup, sb.roadIndex);
        if (db < minLeg || dab < minLeg || pb < minLeg || pb < back) continue;
        const len = Math.min(da, db) + dab;
        if (len >= lo && len <= hi) {
          seen++;
          if (this.rng() * seen < 1) {
            this.pairA = a;
            this.pairB = b;
            this.pairLen = len;
          }
        } else if (seen === 0) {
          // Nearest to lo–hi (phase 9: after an errand every pair may be too long; before, the longest won).
          const miss = len < lo ? lo - len : len - hi;
          if (best < 0 || miss < best) {
            best = miss;
            ba = a;
            bb = b;
            bestLen = len;
          }
        }
      }
    }
    if (seen > 0) return true;
    this.pairA = ba;
    this.pairB = bb;
    this.pairLen = bestLen;
    return false;
  }

  /**
   * Longest direct road distance, in steps, from a road tile to an allowed drop-off (-1 if none). With a
   * `pickup` (≥ 0), only drop-offs no nearer the pickup than `fromRoad` count (the ride leads on).
   */
  private reach(fromRoad: number, fromSpot: number, anyFar: boolean, pickup = -1): number {
    const g = this.graph;
    const back = pickup >= 0 ? g.dist(pickup, fromRoad) : 0;
    let best = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar)) continue;
      if (pickup >= 0 && g.dist(pickup, s.roadIndex) < back) continue;
      best = Math.max(best, g.dist(fromRoad, s.roadIndex));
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
   * 'meters' plans (DESIGN §9 v1.2): a route at least `meters` to drive and at most `routeSlack` longer, from
   * the pickup through the plan's errand stops (if any) to the drop-off. With n legs the road route must be
   * ≥ the driven length + n tiles (the cab may stop anywhere in each end tile). Errands split the length into
   * roughly equal legs; no stop comes back within `errandMinLegTiles` of an earlier point, and the drop-off
   * prefers not to lead back toward the pickup. A few random tries, then the longest drive available.
   */
  private pickByLength(fromRoad: number, fromSpot: number, meters: number, space2: number): number {
    const t = this.t;
    const g = this.graph;
    const tile = g.grid.tileSize;
    const n = Math.min(this.errandIds.length, this.errandSpots.length);
    const lo = this.legSteps(meters) + n + 1;
    const hi = Math.ceil(lo * (1 + t.routeSlack));
    const anyFar = this.anyFar;
    let cur = fromRoad;
    let used = 0;
    // First tries keep the drop-off leading on (not back toward the pickup); then any shape that fits.
    for (let tries = 0; tries < 2 * Math.max(1, t.errandTries); tries++) {
      const forward = tries < t.errandTries;
      this.errandCount = 0;
      cur = fromRoad;
      used = 0;
      for (let k = 0; k < n; k++) {
        const e = this.pickErrand(cur, fromRoad, fromSpot, lo - used, n + 1 - k, space2, anyFar, forward);
        const s = this.spots[e];
        if (!s) break;
        used += g.dist(cur, s.roadIndex);
        cur = s.roadIndex;
        this.errandSpots[this.errandCount++] = e;
      }
      if (this.errandCount < n) continue;
      const pick = this.spotAtSteps(cur, fromRoad, fromSpot, lo - used, hi - used, space2, anyFar, forward);
      const s = this.spots[pick];
      if (s) {
        this.routeMeters = (used + g.dist(cur, s.roadIndex)) * tile;
        return pick;
      }
    }
    // Nothing fits (not at the tested tiers): the longest drive available after the errands found.
    let far = -1;
    let farD = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar)) continue;
      const d = g.dist(cur, s.roadIndex);
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far < 0) {
      this.errandCount = 0;
      return -1;
    }
    this.routeMeters = (used + farD) * tile;
    return far;
  }

  /** The spot is at least `errandMinLegTiles` from the pickup and from every errand stop chosen so far. */
  private apart(road: number, pickup: number): boolean {
    const g = this.graph;
    const minLeg = this.t.errandMinLegTiles;
    if (g.dist(pickup, road) < minLeg) return false;
    for (let k = 0; k < this.errandCount; k++) {
      const e = this.spots[this.errandSpots[k] ?? -1];
      if (e && g.dist(e.roadIndex, road) < minLeg) return false;
    }
    return true;
  }

  /**
   * A random allowed, uncrowded drop-off between lo and hi road steps from `from` and apart from the route's
   * earlier points, or -1. `forward`: no nearer the pickup than `from` is (a ride doesn't double back).
   */
  private spotAtSteps(from: number, pickup: number, fromSpot: number, lo: number, hi: number, space2: number, anyFar: boolean, forward: boolean): number {
    const g = this.graph;
    const back = forward ? g.dist(pickup, from) : 0;
    let seen = 0;
    let pick = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || !this.dropAllowed(s, i, fromSpot, anyFar) || this.crowded(s, space2)) continue;
      const d = g.dist(from, s.roadIndex);
      if (d < lo || d > hi) continue;
      if (this.errandCount > 0 && !this.apart(s.roadIndex, pickup)) continue;
      if (forward && g.dist(pickup, s.roadIndex) < back) continue;
      seen++;
      if (this.rng() * seen < 1) pick = i;
    }
    return pick;
  }

  /**
   * An errand stop after `cur`, with `legs` legs (this one included) left to cover `remaining` road steps: a
   * curb spot about one share of it away (75–135%), apart from the route so far, from which the next leg can
   * still reach its own share (the last errand: the whole rest, to an allowed drop-off; `forward`: one that
   * leads on, away from the pickup). Random among those.
   */
  private pickErrand(cur: number, pickup: number, fromSpot: number, remaining: number, legs: number, space2: number, anyFar: boolean, forward: boolean): number {
    const g = this.graph;
    const share = remaining / legs;
    const lo = Math.max(this.t.errandMinLegTiles, Math.floor(share * 0.75));
    const hi = Math.ceil(share * 1.35);
    let seen = 0;
    let pick = -1;
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      if (!s || i === fromSpot || this.crowded(s, space2)) continue;
      const d = g.dist(cur, s.roadIndex);
      if (d < lo || d > hi || !this.apart(s.roadIndex, pickup)) continue;
      // The rest must still be drivable from here: the next leg's share (the drop-off leg: all of it).
      const rest = remaining - d;
      const need = legs > 2 ? Math.ceil(rest / (legs - 1)) : rest;
      if (this.reach(s.roadIndex, fromSpot, anyFar, forward && legs <= 2 ? pickup : -1) < need) continue;
      seen++;
      if (this.rng() * seen < 1) pick = i;
    }
    return pick;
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

  private doorX(cab: CabState, sign: number): number {
    return cab.x + Math.cos(cab.yaw) * this.door.doorSideOffset * sign + Math.sin(cab.yaw) * this.door.doorForwardOffset;
  }

  private doorZ(cab: CabState, sign: number): number {
    return cab.z - Math.sin(cab.yaw) * this.door.doorSideOffset * sign + Math.cos(cab.yaw) * this.door.doorForwardOffset;
  }
}
