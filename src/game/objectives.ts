import {
  AREAS,
  ERRANDS,
  FREE_ROAM_CARD,
  gateTuning,
  INTRO_COINS,
  introCoinTuning,
  OBJECTIVES,
  objectiveTiming,
  PLACES,
  type Hint,
  type ObjectiveData,
  type AreaId,
  type ErrandId,
  type PlaceId,
  type RideRule,
  type StepData,
  type StepHints,
} from '../config/objectives';
import { ridesTuning } from '../config/rides';
import { UPGRADE_IDS, UPGRADES, type UpgradeId } from '../config/shop';
import type { InputState } from '../input/input';
import type { Game } from './game';
import { setFullAccess, type GarageAccess } from './garage';
import { RouteGuide } from './routeGuide';
import { TimingLog } from './timingLog';

/** World-space things the HUD points at (edge arrows) and the views mark. */
export type MarkerKind = 'park' | 'owner' | 'gate';

export interface Marker {
  active: boolean;
  kind: MarkerKind;
  x: number;
  z: number;
}

/**
 * What the objective route guide points at (phase 8): every on-map target of a step gets chevrons, a marker or
 * zone, and an edge arrow. `passenger` = the one named passenger waiting (O4–O10); O1's choice of three and
 * the intro keep their hail bubbles and arrows only.
 */
export type GuideKind = 'none' | 'park' | 'gate' | 'garage' | 'passenger';

/** The O2 scarf owner, a non-player figure in the park. */
export interface Owner {
  active: boolean;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  yaw: number;
  walking: boolean;
  /** Has the scarf back (waves happily). */
  happy: boolean;
}

/** One-shot events for HUD, audio and save; cleared by `consumeEvents()`. */
export interface ObjectiveEvents {
  started: boolean;
  completed: boolean;
  /** The glide ended: input is live (first-input clock, DESIGN §8). */
  unlocked: boolean;
  toast: string | null;
  /** A short pop above a world point (gate speed, reward). */
  pop: string | null;
  popX: number;
  popZ: number;
  /** Money the objective paid out this frame (coins, rewards), $. */
  paid: number;
  card: readonly string[] | null;
  /** The hint should pulse again (idle nudge). */
  nudge: boolean;
  assist: boolean;
  /** The cab or driver jumped (graceful end): snap the camera, fade. */
  teleport: boolean;
  /** A test-drive gate pass counted (the gate flashes). */
  gate: boolean;
  /** The finale was delivered: confetti (O10). */
  confetti: boolean;
  /** The buzzer sounded (O8). */
  buzzer: boolean;
  /** New things on sale at the garage (DESIGN §7 tiers): shown after the start toast. */
  unlock: string | null;
}

const NO_ERRANDS: readonly ErrandId[] = [];

const NEUTRAL_INPUT: InputState = { dirX: 0, dirZ: -1, magnitude: 0, brake: false, exit: false };

/**
 * Objective state machine (R4, DESIGN §8–11). Runs the sequence in src/config/objectives.ts: one objective
 * at a time, its steps in order, hints chosen by what the player is doing, a soft assist (~75 s), a graceful
 * end (90 s) and timing rows for the logger. Never blocks free roam: markers guide, nothing locks the player
 * in, and every step has an exit (DESIGN §10). Pure logic over `Game`; views read its state.
 */
export class ObjectiveRunner {
  /** Index into OBJECTIVES; OBJECTIVES.length = all done (free roam). */
  index = 0;
  data: ObjectiveData | null = null;
  stepIndex = 0;
  /** Active seconds in the current objective / step. */
  time = 0;
  stepTime = 0;
  /** True while input is ignored (intro glide). */
  inputLocked = false;
  /** Intro glide progress 0–1, or -1 when no glide is running (camera reads it). */
  glide = -1;
  /** Current hint; `hintVersion` bumps when its text changes, so the HUD writes the DOM only then. */
  hintIcon = '';
  hintText = '';
  hintHand = false;
  hintVersion = 0;
  /** Assist fired: markers and arrows pulse. */
  pulse = false;
  /** The garage arrow should be lit (O3 buy step). */
  wantsGarage = false;
  /** Route chevrons to the current step's target (park kerb, gate, garage pad, the waiting passenger); rides use their own. */
  readonly guide: RouteGuide;
  guideKind: GuideKind = 'none';
  /** The free upgrade of the current buy step (O3), null when there is none. */
  couponFor: UpgradeId | null = null;
  /** Name of the objective that just finished (the banner flashes it with a tick). */
  doneName = '';
  readonly markers: Marker[] = [
    { active: false, kind: 'gate', x: 0, z: 0 },
    { active: false, kind: 'gate', x: 0, z: 0 },
  ];
  readonly owner: Owner = { active: false, x: 0, z: 0, prevX: 0, prevZ: 0, yaw: 0, walking: false, happy: false };
  /** Intro coins: world positions and which are still out. */
  readonly coinX: Float64Array;
  readonly coinZ: Float64Array;
  readonly coinLive: Uint8Array;
  /** Speed gate (O3): centre, and the recorded speed of the first pass, m/s. */
  readonly gateX: number;
  readonly gateZ: number;
  gateBest = 0;
  readonly events: ObjectiveEvents = {
    started: false,
    completed: false,
    unlocked: false,
    toast: null,
    pop: null,
    popX: 0,
    popZ: 0,
    paid: 0,
    card: null,
    nudge: false,
    assist: false,
    teleport: false,
    gate: false,
    confetti: false,
    buzzer: false,
    unlock: null,
  };
  /** O8: the tip multiplier now (1 = no streak), and seconds left on the clock (-1 when no clock runs). */
  streak = 1;
  countdown = -1;
  /** The card shown when the objectives are done: the end-of-shift summary after the finale. */
  endCard: readonly string[] = FREE_ROAM_CARD;

  /** Park footprint (from the map) and the road distance field from its kerbs. */
  private readonly parkMinX: number;
  private readonly parkMaxX: number;
  private readonly parkMinZ: number;
  private readonly parkMaxZ: number;
  private readonly parkField: Int16Array;
  /** Road distance fields from each area's road tiles (ride end areas, O7 and O10). */
  private readonly areaFields = new Map<AreaId, Int16Array>();
  private assisted = false;
  private ridesSeen = 0;
  private earnedAtStart = 0;
  private paintAtStep = '';
  private paintsAtStep = 0;
  private coinsLeft = 0;
  private stepIdle = 0;
  private ridesAtStep = 0;
  private levelsAtStep = 0;
  private currentHint: Hint | null = null;
  private hintBest = -1;
  private couponLevel = 0;
  /** Guide targets from the map: the park kerb nearest the scarf owner, the gate's tile, a garage pad tile. */
  private readonly ownerKerb: number;
  private readonly gateTile: number;
  private readonly padTile: number;

  constructor(
    private readonly game: Game,
    readonly log: TimingLog,
  ) {
    const g = game.grid;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const parkRoads: number[] = [];
    for (let row = 0; row < g.rows; row++) {
      for (let col = 0; col < g.cols; col++) {
        if (g.rule(col, row)?.kind !== 'park') continue;
        minX = Math.min(minX, g.colMinX(col));
        maxX = Math.max(maxX, g.colMinX(col) + g.tileSize);
        minZ = Math.min(minZ, g.rowMinZ(row));
        maxZ = Math.max(maxZ, g.rowMinZ(row) + g.tileSize);
        for (const [dc, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          if (g.isRoad(col + dc, row + dr)) parkRoads.push(game.graph.index(col + dc, row + dr));
        }
      }
    }
    this.parkMinX = minX;
    this.parkMaxX = maxX;
    this.parkMinZ = minZ;
    this.parkMaxZ = maxZ;
    this.parkField = game.graph.makeField();
    game.graph.distancesFromMany(parkRoads, this.parkField);

    const n = INTRO_COINS.length;
    this.coinX = new Float64Array(n);
    this.coinZ = new Float64Array(n);
    this.coinLive = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const c = INTRO_COINS[i];
      if (!c) continue;
      this.coinX[i] = this.tileX(c.col);
      this.coinZ[i] = this.tileZ(c.row);
    }
    this.gateX = this.placeX('speedGate');
    this.gateZ = this.placeZ('speedGate');
    this.guide = new RouteGuide(game.graph);
    this.gateTile = game.graph.index(g.colAt(this.gateX), g.rowAt(this.gateZ));
    const ox = this.placeX('scarfOwner');
    const oz = this.placeZ('scarfOwner');
    let kerb = -1;
    let kerbD = Infinity;
    let pad = -1;
    for (let i = 0; i < game.graph.size; i++) {
      const cx = g.centerX(game.graph.colOf(i));
      const cz = g.centerZ(game.graph.rowOf(i));
      const d = (cx - ox) ** 2 + (cz - oz) ** 2;
      if (this.parkField[i] === 0 && d < kerbD) {
        kerbD = d;
        kerb = i;
      }
      // Any pad tile opens the shop: the first one found.
      if (pad < 0 && g.rule(game.graph.colOf(i), game.graph.rowOf(i))?.kind === 'garagePad') pad = i;
    }
    this.ownerKerb = kerb;
    this.padTile = pad;
    for (const id of Object.keys(AREAS) as AreaId[]) {
      const a = AREAS[id];
      const tiles: number[] = [];
      for (let row = a.row0; row <= a.row1; row++) for (let col = a.col0; col <= a.col1; col++) if (g.isRoad(col, row)) tiles.push(game.graph.index(col, row));
      const field = game.graph.makeField();
      game.graph.distancesFromMany(tiles, field);
      this.areaFields.set(id, field);
    }
  }

  /** Road steps from an area's road to a road tile (tests). */
  areaSteps(id: AreaId, roadIndex: number): number {
    return this.areaFields.get(id)?.[roadIndex] ?? -1;
  }

  /**
   * Light for the views (DESIGN §9 O10): 0 = day; the finale's sky turns to sunset over its first seconds and
   * the town stays golden in free roam after it.
   */
  get sunset(): number {
    const fin = OBJECTIVES.findIndex((o) => o.finale);
    if (fin < 0 || this.index < fin) return 0;
    if (this.index > fin) return 1;
    return Math.min(1, this.time / 20);
  }

  /** Road tiles from the park's kerbs to a road tile (for tests and the floor check). */
  parkSteps(roadIndex: number): number {
    return this.parkField[roadIndex] ?? -1;
  }

  get current(): ObjectiveData | null {
    return this.data;
  }

  get stepData(): StepData | undefined {
    return this.data?.steps[this.stepIndex];
  }

  /** Input for the sim this step: neutral while the glide plays. */
  filterInput(input: InputState): InputState {
    return this.inputLocked ? NEUTRAL_INPUT : input;
  }

  /** Debug and tests: jump to a step of the current objective (its entry effects run, as if just reached). */
  jumpToStep(i: number): void {
    if (this.data && i >= 0 && i < this.data.steps.length) this.enterStep(i);
  }

  /** Starts (or resumes) at the saved objective. Call once after the timing log is loaded. */
  start(index: number): void {
    // The intro always opens a new timing run (fresh save, or a reload mid-intro, which restarts it).
    if (index <= 0) this.log.newRun(new Date().toISOString());
    this.begin(Math.max(0, Math.min(index, OBJECTIVES.length)));
  }

  /**
   * Debug "Restart objectives" / "Reset progress": back to the intro with a new timing run whose first-input
   * clock starts now (`nowSec` on the page clock), not at page open.
   */
  restart(nowSec: number): void {
    this.log.newRun(new Date().toISOString(), nowSec);
    this.game.restartWorld();
    this.game.progress.objective = 0;
    this.begin(0);
  }

  /** Debug "Skip objective": ends it without pay; the row is flagged so it can't pass as a measurement. */
  skip(): void {
    if (!this.data) return;
    this.log.finish({ skipped: true });
    this.game.rides.clearAll();
    this.next();
  }

  /** A tap during the glide or on a card skips it (DESIGN §8). */
  skipCinematic(): void {
    const s = this.stepData;
    if (s?.kind === 'glide' || s?.kind === 'card') this.stepTime = s.seconds;
  }

  consumeEvents(): void {
    const e = this.events;
    e.started = e.completed = e.unlocked = e.nudge = e.assist = e.teleport = e.gate = e.confetti = e.buzzer = false;
    e.toast = e.pop = e.unlock = null;
    e.card = null;
    e.paid = 0;
  }

  step(dt: number, input: InputState): void {
    const data = this.data;
    const g = this.game;
    this.owner.prevX = this.owner.x;
    this.owner.prevZ = this.owner.z;
    if (!data) return;
    const idle = !this.inputLocked && input.magnitude < 0.05 && !input.brake;
    this.log.tick(dt, idle);
    this.time += dt;
    this.stepTime += dt;
    this.stepIdle = idle ? this.stepIdle + dt : 0;
    if (this.stepIdle >= objectiveTiming.hintNudgeSec) {
      this.events.nudge = true;
      this.stepIdle = 0;
    }
    if (data.ride) this.sizeRide(data.ride);
    this.trackRides(data);
    // Assists that change a ride keep applying to a ride that starts after them (DESIGN §9 table).
    if (this.assisted) this.keepAssist(data);

    const assistAt = data.assistAt ?? objectiveTiming.assistSec;
    if (data.assist && !this.assisted && this.time >= assistAt) {
      this.assisted = true;
      this.pulse = true;
      this.log.markAssist();
      this.events.assist = true;
      this.runAssist(data);
    }
    if (data.end && this.time >= objectiveTiming.endSec) {
      this.gracefulEnd(data);
      return;
    }

    this.stepOwner(dt);
    // Coins stay collectable after the coin step ends: it ends ~26 m short of the passenger, and the trail's
    // last coins sit inside that radius, so collecting only during the step lost them (phase 6 fix).
    if (this.coinsLeft > 0 && g.mode === 'drive') this.collectCoins();
    const s = data.steps[this.stepIndex];
    // The scripted passenger never leaves for good (a wander far away lets them time out): bring them back,
    // until their ride is delivered.
    const spawnAt = data.ride?.spawnAt;
    const waiting = s?.kind === 'coins' || (s?.kind === 'ride' && g.rides.wallet.ridesDone === this.ridesAtStep);
    if (spawnAt && waiting && g.rides.phase === 'search' && g.rides.hailingCount === 0) {
      g.rides.spawnAt(g.rides.nearestSpot(this.placeX(spawnAt), this.placeZ(spawnAt)));
    }
    // Errand stops say why (DESIGN §9 v1.2): the reason when the passenger boards, a thank-you at the stop.
    const re = g.rides.events;
    const errand = g.rides.nextErrandId;
    if (re.boarded && errand) this.events.toast = ERRANDS[errand].ask;
    if (re.errandDone) this.events.toast = ERRANDS[re.errandDone].done;
    if (s) this.keepPaintAffordable(s);
    if (s && this.stepDone(s)) this.advance();
    this.refreshHint();
    this.refreshMarkers();
    this.refreshGuide();
  }

  /**
   * Sizes the search and the route for the cab as it is now (DESIGN §9 v1.0): seconds at the effective top
   * speed, so an upgrade bought mid-objective lengthens the trip instead of shortening the objective.
   */
  private sizeRide(ride: RideRule): void {
    const plan = this.game.rides.plan;
    const v = this.game.carTuning.maxSpeed;
    const d = ride.dest;
    // O7 grows its showcase so the whole objective reaches `fillToSec` flat out, wherever the shop stop was.
    if (d.kind === 'duration') plan.destMeters = Math.max(d.fastestSec, (d.fillToSec ?? 0) - this.time) * v;
    plan.pickupRoadMin = ride.pickupSec ? ride.pickupSec[0] * v : 0;
    plan.pickupRoadMax = ride.pickupSec ? ride.pickupSec[1] * v : 0;
  }

  // --- Sequence ---

  private begin(index: number): void {
    const g = this.game;
    this.index = index;
    this.data = OBJECTIVES[index] ?? null;
    this.time = 0;
    this.assisted = false;
    this.pulse = false;
    this.owner.active = false;
    this.owner.happy = false;
    this.gateBest = 0;
    this.coinLive.fill(0);
    this.coinsLeft = 0;
    this.streak = 1;
    this.countdown = -1;
    this.ridesSeen = g.rides.wallet.ridesDone;
    this.earnedAtStart = g.rides.wallet.earned;
    const d = this.data;
    const plan = g.rides.plan;
    // Traffic from O6 on (DESIGN §9); free roam keeps the last objective's.
    g.traffic.target = d ? (d.traffic ?? 0) : (OBJECTIVES[OBJECTIVES.length - 1]?.traffic ?? 0);
    if (!d) {
      this.setGarageAccess(null);
      this.couponFor = null;
      this.wantsGarage = false;
      g.rides.resetPlan();
      this.glide = -1;
      this.inputLocked = false;
      this.setHint(null);
      for (const m of this.markers) m.active = false;
      this.guide.clear();
      this.guideKind = 'none';
      return;
    }
    this.log.begin(d.id, d.name, d.targetSec, d.rangeSec[0], d.rangeSec[1]);
    plan.hailCap = d.hailing;
    plan.dropScale = 1;
    plan.tipMult = 1;
    plan.stops = 1;
    plan.nearField = null;
    plan.kind = 'regular';
    // Last objective's hailing passengers go: their look, pickup distance (the 30 s floor) and carpool
    // grouping belong to the old objective; the new one spawns its own.
    if (d.hailing === 0 || d.ride) g.rides.clearHailing();
    const ride = d.ride;
    if (ride) {
      g.rides.tipRule = ride.tipRule;
      plan.kind = ride.passenger;
      plan.spawnMin = ride.spawnMin;
      plan.spawnMax = ride.spawnMax;
      if (ride.dest.kind === 'place') {
        plan.destKind = 'spot';
        plan.destSpot = g.rides.nearestSpot(this.placeX(ride.dest.place), this.placeZ(ride.dest.place));
        plan.avoidField = null;
        plan.errands = NO_ERRANDS;
      } else {
        plan.destKind = 'meters';
        plan.errands = ride.dest.errands ?? NO_ERRANDS;
        const far = ride.dest.farFromParkMeters ?? 0;
        plan.avoidField = far > 0 ? this.parkField : null;
        plan.avoidMinSteps = Math.ceil(far / g.grid.tileSize);
        plan.stops = ride.dest.stops ?? 1;
        plan.nearField = ride.dest.endNear ? (this.areaFields.get(ride.dest.endNear) ?? null) : null;
        plan.nearMaxSteps = 0;
      }
      this.sizeRide(ride);
      // A scripted passenger waits from the start (intro), unless a shop step comes first (O7: after buying).
      const firstBuy = d.steps.findIndex((s) => s.kind === 'buy');
      const firstRide = d.steps.findIndex((s) => s.kind === 'ride' || s.kind === 'coins');
      if (ride.spawnAt && g.rides.phase === 'search' && (firstBuy < 0 || firstBuy > firstRide)) {
        g.rides.spawnAt(g.rides.nearestSpot(this.placeX(ride.spawnAt), this.placeZ(ride.spawnAt)));
      }
    } else {
      plan.destKind = 'range';
      plan.avoidField = null;
      plan.errands = NO_ERRANDS;
      plan.pickupRoadMin = plan.pickupRoadMax = 0;
    }
    if (d.id === 'intro') {
      for (let i = 0; i < this.coinLive.length; i++) this.coinLive[i] = 1;
      this.coinsLeft = this.coinLive.length;
    }
    if (d.steps.some((s) => s.kind === 'reachOwner')) {
      const o = this.owner;
      o.active = true;
      o.x = o.prevX = this.placeX('scarfOwner');
      o.z = o.prevZ = this.placeZ('scarfOwner');
      o.yaw = 0;
    }
    this.events.started = true;
    if (d.startToast) this.events.toast = d.startToast;
    this.enterStep(0);
  }

  private enterStep(i: number): void {
    const g = this.game;
    this.stepIndex = i;
    this.stepTime = 0;
    this.stepIdle = 0;
    this.ridesAtStep = g.rides.wallet.ridesDone;
    this.levelsAtStep = this.levelSum();
    this.paintAtStep = g.garage.state.paint;
    this.paintsAtStep = g.garage.state.paintsOwned.length;
    const s = this.stepData;
    this.inputLocked = s?.kind === 'glide';
    this.glide = s?.kind === 'glide' ? 0 : -1;
    this.setGarageAccess(this.data, s);
    // O3's free upgrade (phase 8): one named level, the only thing on sale until it is taken, so neither the
    // wallet nor what is already owned (an old save) can leave the step without a goal.
    this.couponFor = null;
    if (s?.kind === 'buy' && s.coupon) {
      const id = this.couponTarget(s.coupon);
      this.couponFor = id;
      if (id) {
        this.couponLevel = g.garage.level(id);
        if (g.garage.state.coupons === 0) g.garage.grantCoupon();
        g.garage.access.only = id;
      }
      if (s.couponToast) this.events.toast = id ? s.couponToast.replace('{upgrade}', UPGRADES[id].name) : '\u{1F527} The garage is open!';
    }
    this.wantsGarage = s?.kind === 'buy' && (s.item === 'paint' || this.couponFor !== null);
    if (s) this.keepPaintAffordable(s);
    if (s?.kind === 'card') this.events.card = s.lines;
    this.refreshHint();
    this.refreshMarkers();
    this.refreshGuide();
  }

  /**
   * O7 is never a dead end: whenever a player can't afford a colour during the paint step, the next one is free.
   * Checked every step, not only on entry (phase 8 story bot: spending everything on upgrades first, in the same
   * shop visit, left no money for paint and the step waited for its 90 s end).
   */
  private keepPaintAffordable(s: StepData): void {
    const gar = this.game.garage;
    if (s.kind !== 'buy' || s.item !== 'paint' || !s.freeIfBroke || gar.state.freePaints > 0) return;
    const price = gar.cheapestPaint();
    if (price > this.game.rides.wallet.money) gar.grantFreePaint();
  }

  /**
   * The free upgrade for a coupon step: the preferred one if it is below the step's tier cap, else the first that
   * is (an old save may already own it), else null (everything at the cap: nothing to give, the step is done).
   */
  private couponTarget(pref: UpgradeId): UpgradeId | null {
    const gar = this.game.garage;
    if (gar.level(pref) < gar.cap(pref)) return pref;
    for (const id of UPGRADE_IDS) if (gar.level(id) < gar.cap(id)) return id;
    return null;
  }

  private advance(): void {
    const s = this.stepData;
    if (s?.kind === 'glide') this.events.unlocked = true;
    const next = this.stepIndex + 1;
    if (this.data && next < this.data.steps.length) this.enterStep(next);
    else this.complete(false);
  }

  private complete(graceful: boolean): void {
    const d = this.data;
    if (d?.bonus) {
      this.pay(d.bonus);
      this.game.rides.wallet.earned += d.bonus;
      this.events.pop = `+$${d.bonus} bonus!`;
      this.events.popX = this.game.car.x;
      this.events.popZ = this.game.car.z;
    }
    this.log.finish({ graceful });
    if (d?.finale) {
      this.events.confetti = true;
      this.endCard = this.summary();
    }
    this.next();
  }

  /** End-of-shift summary (DESIGN §9 O10): earnings, rides, tips and active time of the whole shift. */
  private summary(): readonly string[] {
    const w = this.game.rides.wallet;
    const sec = Math.round(this.log.total);
    const time = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    return ['\u{1F305} Shift complete!', `Earned $${w.earned}`, `${w.ridesDone} ${w.ridesDone === 1 ? 'ride' : 'rides'} · $${w.tips} in tips`, `Shift time ${time}`];
  }

  private next(): void {
    this.doneName = this.data?.id === 'intro' ? '' : (this.data?.name ?? '');
    this.events.completed = true;
    this.game.progress.objective = this.index + 1;
    const a = this.game.garage.access;
    const wasOpen = a.open;
    const wasPaint = a.paint;
    const wasCap = this.capSum();
    this.begin(this.index + 1);
    if (!this.data) this.events.card = this.endCard;
    this.events.unlock = unlockText(wasOpen, wasPaint, wasCap, a, this.capSum(), this.data === null);
  }

  /**
   * The garage sells what the objective allows (DESIGN §7 tiers), or what the step says (O3's first pass:
   * closed); free roam opens everything. A coupon step narrows it further (`enterStep`).
   */
  private setGarageAccess(d: ObjectiveData | null, step?: StepData): void {
    const a = this.game.garage.access;
    if (!d) {
      setFullAccess(a);
      return;
    }
    const level = step?.garage ?? d.garage;
    a.open = level !== 'closed';
    a.paint = level === 'all';
    a.only = null;
    for (const id of UPGRADE_IDS) a.caps[id] = d.maxLevels[id];
  }

  private capSum(): number {
    const a = this.game.garage.access;
    let n = 0;
    for (const id of UPGRADE_IDS) n += a.open ? a.caps[id] : 0;
    return n;
  }

  /** O8 streak and the countdown; rides delivered since the last step. */
  private trackRides(d: ObjectiveData): void {
    const r = this.game.rides;
    const rush = d.rush;
    this.countdown = rush ? Math.max(0, objectiveTiming.endSec - this.time) : -1;
    if (r.wallet.ridesDone === this.ridesSeen) return;
    this.ridesSeen = r.wallet.ridesDone;
    if (!rush) return;
    const before = this.streak;
    this.streak = r.lastOnTime ? Math.min(rush.streakMax, this.streak + rush.streakStep) : 1;
    r.plan.tipMult = this.streak;
    if (this.streak > before) this.events.toast = `\u{1F525} Streak ×${this.streak}!`;
  }

  // --- Steps ---

  private stepDone(s: StepData): boolean {
    const g = this.game;
    const c = g.car;
    const driving = g.mode === 'drive';
    switch (s.kind) {
      case 'glide':
        this.glide = Math.min(1, this.stepTime / s.seconds);
        return this.stepTime >= s.seconds;
      case 'card':
        return this.stepTime >= s.seconds;
      case 'enterCab':
        return driving;
      case 'coins': {
        const r = g.rides.phase !== 'search';
        return r || (driving && this.dist2(c.x, c.z, this.placeX(s.untilNear), this.placeZ(s.untilNear)) <= s.nearRadius ** 2);
      }
      case 'ride':
        return !s.chain && g.rides.wallet.ridesDone > this.ridesAtStep;
      case 'reachOwner': {
        const o = this.owner;
        if (g.mode !== 'foot' || this.dist2(g.walker.x, g.walker.z, o.x, o.z) > s.reachRadius ** 2) return false;
        this.handOver(s.reward);
        return true;
      }
      case 'gate':
        return driving && this.gatePass(s.record, s.beatFrac);
      case 'buy': {
        if (s.item === 'upgrade' && s.coupon) return this.couponFor === null || g.garage.level(this.couponFor) > this.couponLevel;
        if (s.item === 'upgrade') return this.levelSum() > this.levelsAtStep;
        const gs = g.garage.state;
        return gs.paint !== this.paintAtStep || gs.paintsOwned.length > this.paintsAtStep;
      }
    }
    return false;
  }

  private collectCoins(): void {
    const c = this.game.car;
    const r2 = introCoinTuning.radius ** 2;
    for (let i = 0; i < this.coinLive.length; i++) {
      if (!this.coinLive[i]) continue;
      if (this.dist2(c.x, c.z, this.coinX[i] ?? 0, this.coinZ[i] ?? 0) > r2) continue;
      this.coinLive[i] = 0;
      this.coinsLeft--;
      this.pay(introCoinTuning.value);
    }
  }

  private handOver(reward: number): void {
    const o = this.owner;
    o.happy = true;
    o.walking = false;
    this.pay(reward);
    this.events.pop = `+$${reward} Thanks!`;
    this.events.popX = o.x;
    this.events.popZ = o.z;
  }

  private pay(amount: number): void {
    if (amount <= 0) return;
    this.game.rides.wallet.money += amount;
    this.events.paid += amount;
  }

  /** True when the cab crossed the gate line this step with enough speed (pops say how fast). */
  private gatePass(record: boolean, beatFrac: number): boolean {
    const c = this.game.car;
    const z0 = c.prevZ - this.gateZ;
    const z1 = c.z - this.gateZ;
    if (z0 * z1 > 0 || z0 === z1 || Math.abs(c.x - this.gateX) > gateTuning.halfWidth) return false;
    const v = c.speed;
    const kmh = Math.round(v * 3.6);
    this.events.popX = this.gateX;
    this.events.popZ = this.gateZ;
    if (record) {
      this.gateBest = v;
      this.events.pop = `${kmh} km/h`;
      this.events.gate = true;
      return true;
    }
    if (v > this.gateBest || v >= beatFrac * this.game.carTuning.maxSpeed) {
      const gain = Math.round((v - this.gateBest) * 3.6);
      this.events.pop = gain > 0 ? `${kmh} km/h! +${gain}` : `${kmh} km/h!`;
      this.events.gate = true;
      return true;
    }
    this.events.pop = `${kmh} km/h. Faster!`;
    return false;
  }

  private stepOwner(dt: number): void {
    const o = this.owner;
    if (!o.active || o.happy || !this.assisted) {
      o.walking = false;
      return;
    }
    // Assist (DESIGN §9 O2): the owner walks toward the player.
    const g = this.game;
    const tx = g.mode === 'foot' ? g.walker.x : g.car.x;
    const tz = g.mode === 'foot' ? g.walker.z : g.car.z;
    const dx = tx - o.x;
    const dz = tz - o.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.4) {
      o.walking = false;
      return;
    }
    const step = Math.min(d, ridesTuning.walkSpeed * dt);
    o.x += (dx / d) * step;
    o.z += (dz / d) * step;
    o.yaw = Math.atan2(dx, dz);
    o.walking = true;
  }

  // --- Assist and graceful end (DESIGN §9 tables) ---

  private runAssist(d: ObjectiveData): void {
    const g = this.game;
    const r = g.rides;
    const c = g.car;
    switch (d.assist) {
      case 'passengerNear':
      case 'introHelp': {
        if (r.phase === 'search') {
          const fx = g.mode === 'drive' ? Math.sin(c.yaw) * 14 : 0;
          const fz = g.mode === 'drive' ? Math.cos(c.yaw) * 14 : 0;
          const px = g.mode === 'drive' ? c.x : g.walker.x;
          const pz = g.mode === 'drive' ? c.z : g.walker.z;
          r.bringPassengerNear(c, px + fx, pz + fz);
        }
        if (d.assist === 'introHelp') r.plan.dropScale = ridesTuning.assistDropScale;
        break;
      }
      case 'brakeHint':
        this.events.toast = '\u{1F4A8} Hold BRAKE in the turn';
        break;
      case 'lastCall':
        // "Last call!" (O8): a passenger right next to the cab, so the final seconds still pay.
        if (r.phase === 'search' && g.mode === 'drive') {
          if (r.hailingCount === 0) r.spawnNow(c);
          r.bringPassengerNear(c, c.x + Math.sin(c.yaw) * 14, c.z + Math.cos(c.yaw) * 14);
        }
        this.events.toast = '\u{1F514} Last call!';
        break;
      case 'shortRoute':
        if (r.nextErrand) this.events.toast = '📞 Sorted by phone. Straight there!';
        r.plan.dropScale = ridesTuning.assistDropScale;
        break;
      case 'protectCargo':
        r.plan.dropScale = ridesTuning.assistDropScale;
        break;
      case 'nearerStop':
      case 'ownerWalks':
      case 'highlightShop':
      case null:
        break;
    }
    this.keepAssist(d);
  }

  /** The parts of an assist that act on the ride in progress, every step after it fired. */
  private keepAssist(d: ObjectiveData): void {
    const r = this.game.rides;
    switch (d.assist) {
      case 'shortRoute':
        r.dropErrands();
        break;
      case 'protectCargo':
        r.tip.protect = true;
        break;
      case 'nearerStop':
        r.guideNearerStop();
        break;
      default:
        break;
    }
  }

  private gracefulEnd(d: ObjectiveData): void {
    const g = this.game;
    switch (d.end) {
      case 'dropHere':
        if (g.rides.phase !== 'search') g.rides.skipRide(g.car);
        this.events.toast = 'This is close enough!';
        break;
      case 'ownerTakes':
        if (!this.owner.happy) this.handOver(this.rewardOf(d));
        if (g.mode !== 'drive') {
          g.forceIntoCab();
          this.events.teleport = true;
        }
        this.events.toast = 'Got it, thanks!';
        break;
      case 'buzzer': {
        // O8's normal end (DESIGN §9): a ride in progress pays pro rata, then the bonus for the earnings.
        const rush = d.rush;
        if (g.rides.phase !== 'search') g.rides.completeProRata(g.car);
        const earned = g.rides.wallet.earned - this.earnedAtStart;
        const bonus = rush ? Math.round(rush.bonusMax * Math.min(1, earned / rush.goal)) : 0;
        if (bonus > 0) {
          this.pay(bonus);
          g.rides.wallet.earned += bonus;
        }
        this.events.buzzer = true;
        this.events.toast = bonus > 0 ? `⏰ Time! $${earned} earned, +$${bonus} bonus` : '⏰ Time!';
        break;
      }
      case 'maybeLater':
        if (g.rides.phase !== 'search') {
          g.rides.skipRide(g.car);
          this.events.toast = 'Great shot!';
        } else {
          g.rides.clearHailing();
          this.events.toast = 'Maybe later!';
        }
        break;
      case 'freeUpgrade': {
        // Nothing bought yet (the buy step hasn't finished): the coupon's level is applied for free.
        const buyIndex = d.steps.findIndex((s) => s.kind === 'buy');
        const buy = d.steps[buyIndex];
        if (buy?.kind === 'buy' && buy.coupon && this.stepIndex <= buyIndex) {
          // The garage may still be closed (the first pass): open it as the buy step would, install the free one.
          this.setGarageAccess(d, buy);
          const id = this.couponTarget(buy.coupon);
          if (id) {
            if (g.garage.state.coupons === 0) g.garage.grantCoupon();
            g.buyUpgrade(id);
          }
          this.events.toast = id ? 'Free upgrade installed!' : 'Nice driving!';
        } else {
          this.events.toast = 'Nice driving!';
        }
        break;
      }
      case null:
        break;
    }
    // O8's buzzer is its normal end, not a rescue: only the others count as graceful 90 s ends.
    this.complete(d.end !== 'buzzer');
  }

  private rewardOf(d: ObjectiveData): number {
    for (const s of d.steps) if (s.kind === 'reachOwner') return s.reward;
    return 0;
  }

  // --- Hints and markers ---

  private refreshHint(): void {
    const s = this.stepData;
    const hints: StepHints | undefined = s && 'hints' in s ? s.hints : undefined;
    this.setHint(hints ? this.pickHint(hints) : null);
  }

  private pickHint(h: StepHints): Hint | null {
    const g = this.game;
    if (g.mode !== 'drive') return h.foot ?? null;
    const phase = g.rides.phase;
    const errand = g.rides.nextErrandId;
    if (phase === 'riding' && errand) return ERRANDS[errand].hint;
    if (phase === 'riding' && h.riding) return h.riding;
    if (phase === 'boarding' && h.boarding) return h.boarding;
    if (h.near && this.nearTarget()) return h.near;
    return h.drive ?? null;
  }

  /** Driving close to the step's target (O2: the park). */
  private nearTarget(): boolean {
    const s = this.stepData;
    if (s?.kind !== 'reachOwner') return false;
    const c = this.game.car;
    const dx = Math.max(this.parkMinX - c.x, 0, c.x - this.parkMaxX);
    const dz = Math.max(this.parkMinZ - c.z, 0, c.z - this.parkMaxZ);
    return dx * dx + dz * dz <= s.near ** 2;
  }

  private setHint(h: Hint | null): void {
    const best = Math.round(this.gateBest * 3.6);
    if (h === this.currentHint && best === this.hintBest) return;
    this.currentHint = h;
    this.hintBest = best;
    this.hintIcon = h?.icon ?? '';
    this.hintText = h ? h.text.replace('{best}', String(best)) : '';
    this.hintHand = h?.hand ?? false;
    this.hintVersion++;
  }

  /**
   * Chevrons to the step's target while driving with no ride under way (the ride route takes over once a
   * passenger boards): the park kerb by the scarf owner (O2), the test-drive gate (O3), the garage pad (O3's
   * free upgrade, O7's paint) and the one named passenger waiting (O4–O10).
   */
  private refreshGuide(): void {
    const g = this.game;
    const gd = this.guide;
    const s = this.stepData;
    const grid = g.grid;
    gd.track(g.car.x, g.car.z, g.car.yaw);
    let kind: GuideKind = 'none';
    let tile = -1;
    let x = 0;
    let z = 0;
    if (s && g.mode === 'drive' && g.rides.phase === 'search') {
      switch (s.kind) {
        case 'reachOwner':
          if (!this.owner.happy && this.ownerKerb >= 0) {
            kind = 'park';
            tile = this.ownerKerb;
          }
          break;
        case 'gate':
          kind = 'gate';
          tile = this.gateTile;
          x = this.gateX;
          z = this.gateZ;
          break;
        case 'buy':
          if (this.wantsGarage && !g.shop.open && this.padTile >= 0) {
            kind = 'garage';
            tile = this.padTile;
          }
          break;
        case 'ride': {
          if (this.data?.id === 'intro' || (this.data?.hailing ?? 0) > 1) break;
          const p = g.rides.passengers.find((q) => q.state === 'hailing');
          const spot = p ? g.rides.spots[p.spot] : undefined;
          if (spot) {
            kind = 'passenger';
            tile = spot.roadIndex;
            x = spot.zoneX;
            z = spot.zoneZ;
          }
          break;
        }
        default:
          break;
      }
    }
    this.guideKind = kind;
    if (tile < 0) {
      gd.clear();
      return;
    }
    if (kind === 'park' || kind === 'garage') {
      x = grid.centerX(g.graph.colOf(tile));
      z = grid.centerZ(g.graph.rowOf(tile));
    }
    gd.aim(tile, x, z);
    gd.refresh();
  }

  private refreshMarkers(): void {
    const s = this.stepData;
    const m0 = this.markers[0];
    const m1 = this.markers[1];
    if (!m0 || !m1) return;
    m0.active = m1.active = false;
    if (s?.kind === 'reachOwner' && this.owner.active) {
      m0.active = true;
      m0.kind = this.game.mode === 'drive' ? 'park' : 'owner';
      m0.x = this.owner.x;
      m0.z = this.owner.z;
    } else if (s?.kind === 'gate') {
      m0.active = true;
      m0.kind = 'gate';
      m0.x = this.gateX;
      m0.z = this.gateZ;
    }
  }

  // --- Helpers ---

  private levelSum(): number {
    let n = 0;
    const lv = this.game.garage.state.levels;
    for (const id of UPGRADE_IDS) n += lv[id];
    return n;
  }

  private dist2(ax: number, az: number, bx: number, bz: number): number {
    return (ax - bx) ** 2 + (az - bz) ** 2;
  }

  tileX(col: number): number {
    const g = this.game.grid;
    return g.centerX(0) + col * g.tileSize;
  }

  tileZ(row: number): number {
    const g = this.game.grid;
    return g.centerZ(0) + row * g.tileSize;
  }

  placeX(id: PlaceId): number {
    return this.tileX(PLACES[id].col);
  }

  placeZ(id: PlaceId): number {
    return this.tileZ(PLACES[id].row);
  }
}

/** The toast for what a new objective put on sale at the garage (DESIGN §7 tiers), or null for nothing new. */
export function unlockText(wasOpen: boolean, wasPaint: boolean, wasCaps: number, now: GarageAccess, caps: number, freeRoam: boolean): string | null {
  if (!now.open) return null;
  if (!wasOpen) return '\u{1F527} The garage is open!';
  if (caps <= wasCaps) return now.paint && !wasPaint ? '\u{1F3A8} Paint unlocked!' : null;
  if (freeRoam) return '\u{1F513} Upgrades up to Lv5!';
  let top = 0;
  for (const id of UPGRADE_IDS) top = Math.max(top, now.caps[id]);
  return now.paint && !wasPaint ? `\u{1F513} Lv${top} upgrades + paint!` : `\u{1F513} Lv${top} upgrades unlocked!`;
}
