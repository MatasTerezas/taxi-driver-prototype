import { carTuning, type CarTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { ridesTuning } from '../config/rides';
import { shopTuning, type UpgradeId } from '../config/shop';
import { SPAWN } from '../config/town';
import { trafficTuning } from '../config/traffic';
import { wrapAngle } from '../core/math';
import type { InputState } from '../input/input';
import type { CollisionWorld } from '../world/collision';
import { findCurbSpots, RoadGraph } from '../world/roadGraph';
import type { TownGrid } from '../world/townGrid';
import { Car } from './car';
import { EnterRing } from './enterRing';
import { applyUpgrades, Garage, type BuyResult } from './garage';
import { RideSystem, STILL } from './rides';
import { ObjectiveRunner } from './objectives';
import { newProgress, type Progress } from './save';
import { ShopGate } from './shopGate';
import { TimingLog } from './timingLog';
import type { TipSignals } from './tips';
import { Traffic, type TrafficObstacle } from './traffic';
import { Walker, type BlockingCircle } from './walker';

export type Mode = 'foot' | 'hopIn' | 'drive';

/** Things that happened since the last frame, for camera, audio and particles. Max-merged across steps. */
export interface FrameEvents {
  bumpSpeed: number;
  boost: number;
  door: boolean;
  unstuck: boolean;
  /** The cab stopped on the pad of the closed garage (before O3). */
  garageClosed: boolean;
}

/**
 * Top-level game state: walk ↔ drive (R1) and rides (R2). Every mode has an exit
 * (DESIGN §10): foot → ring → hopIn → drive → Exit (when stopped) → foot. Rides run alongside
 * (src/game/rides.ts); a passenger aboard waits while the driver is on foot.
 */
export class Game {
  /** Effective handling: the base tuning (live in ?debug) × owned upgrades, refreshed every step. */
  readonly carTuning: CarTuning = { ...carTuning };
  readonly car = new Car(this.carTuning);
  readonly walker = new Walker(footTuning);
  readonly ring = new EnterRing();
  readonly graph: RoadGraph;
  readonly rides: RideSystem;
  readonly garage: Garage;
  readonly shop = new ShopGate(shopTuning);
  /** Light traffic (O6 on, DESIGN §9); the objective runner sets how many cars. */
  readonly traffic: Traffic;
  /** This step's driving, for the tip rules (DESIGN §7); still while on foot. */
  readonly signals: TipSignals = { ...STILL };
  /** Intro and objectives (R4); runs after the ride system every step. Start it with `objectives.start()`. */
  readonly objectives: ObjectiveRunner;
  mode: Mode = 'foot';
  /** Seconds on foot since leaving the cab (Call cab, DESIGN §10). */
  footTime = 0;
  /** 0–1 during the hop-in animation. */
  hopProgress = 0;
  readonly events: FrameEvents = { bumpSpeed: 0, boost: 0, door: false, unstuck: false, garageClosed: false };
  /** "Closed" was already said during this stop on the pad. */
  private closedSaid = false;

  /** Door position, updated each step. */
  doorX = 0;
  doorZ = 0;
  /** Player is close enough to the door for the ring. */
  atDoor = false;

  private readonly blockers: BlockingCircle[] = [
    { x: 0, z: 0, r: carTuning.bodyRadius },
    { x: 0, z: 0, r: carTuning.bodyRadius },
  ];
  private hopFromX = 0;
  private hopFromZ = 0;
  private readonly obstacles: TrafficObstacle[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];

  constructor(
    readonly grid: TownGrid,
    private readonly world: CollisionWorld,
    readonly progress: Progress = newProgress(),
    timing: TimingLog = new TimingLog(),
  ) {
    this.graph = new RoadGraph(grid);
    const spots = findCurbSpots(grid, this.graph, ridesTuning.dropCurbOffset);
    this.rides = new RideSystem(this.graph, spots, ridesTuning, footTuning, Math.random, progress.wallet);
    this.garage = new Garage(progress.garage, ridesTuning, shopTuning);
    this.traffic = new Traffic(grid, trafficTuning, carTuning);
    applyUpgrades(carTuning, progress.garage.levels, this.carTuning);
    this.objectives = new ObjectiveRunner(this, timing);
    this.spawn();
  }

  /** Call cab is offered after this long on foot, away from the cab (DESIGN §10). */
  get canCallCab(): boolean {
    if (this.mode !== 'foot' || this.footTime < footTuning.callCabAfter) return false;
    return (this.walker.x - this.car.x) ** 2 + (this.walker.z - this.car.z) ** 2 > footTuning.callCabMinDistance ** 2;
  }

  /**
   * Call cab (DESIGN §10): the cab jumps to the road tile nearest the driver (at least a few metres away, so
   * it never lands on them), facing along the road. Getting in still uses the ring (R1).
   */
  callCab(): void {
    this.placeCabNear(this.walker.x, this.walker.z, footTuning.callCabMinGap);
    this.rides.cancelBoarding();
    this.footTime = 0;
    this.updateDoor();
  }

  /** Puts the cab on the road tile nearest (x, z) but at least `minGap` m away, facing along the road. */
  private placeCabNear(x: number, z: number, minGap: number): void {
    const g = this.grid;
    let best = -1;
    let bestCol = SPAWN.cab.col;
    let bestRow = SPAWN.cab.row;
    for (let row = 0; row < g.rows; row++) {
      for (let col = 0; col < g.cols; col++) {
        if (!g.isRoad(col, row)) continue;
        const d = (g.centerX(col) - x) ** 2 + (g.centerZ(row) - z) ** 2;
        if (d < minGap * minGap) continue;
        if (best < 0 || d < best) {
          best = d;
          bestCol = col;
          bestRow = row;
        }
      }
    }
    const eastWest = g.isRoad(bestCol - 1, bestRow) || g.isRoad(bestCol + 1, bestRow);
    this.car.teleport(g.centerX(bestCol), g.centerZ(bestRow), eastWest ? Math.PI / 2 : Math.PI);
  }

  /** Graceful end (O2): the cab pulls up and the driver is in it. */
  forceIntoCab(): void {
    if (this.mode === 'drive') return;
    this.callCab();
    this.mode = 'drive';
    this.ring.reset();
    this.walker.teleport(this.doorX, this.doorZ, this.car.yaw);
    this.car.stoppedTime = 0;
    this.events.door = true;
  }

  /** Objective restart (debug): everyone back to the start, no passengers. */
  restartWorld(): void {
    this.rides.clearAll();
    this.traffic.clear();
    this.shop.dismiss();
    this.spawn();
  }

  spawn(): void {
    const cx = this.grid.centerX(SPAWN.cab.col);
    const cz = this.grid.centerZ(SPAWN.cab.row);
    this.car.teleport(cx, cz, (SPAWN.cab.yawDeg * Math.PI) / 180);
    this.walker.teleport(cx + SPAWN.playerOffset.x, cz + SPAWN.playerOffset.z, 0);
    this.mode = 'foot';
    this.footTime = 0;
    this.ring.reset();
    this.updateDoor();
  }

  step(raw: InputState, dt: number): void {
    applyUpgrades(carTuning, this.garage.state.levels, this.carTuning);
    const input = this.objectives.filterInput(raw);
    this.footTime = this.mode === 'foot' ? this.footTime + dt : 0;
    switch (this.mode) {
      case 'foot':
        this.stepFoot(input, dt);
        break;
      case 'hopIn':
        this.stepHopIn(dt);
        break;
      case 'drive':
        this.stepDrive(input, dt);
        break;
    }
    if (this.mode !== 'drive') Object.assign(this.signals, STILL);
    this.stepTraffic(dt);
    this.rides.topSpeed = this.carTuning.maxSpeed;
    this.rides.step(dt, this.car, this.mode === 'drive', this.signals);
    const c = this.car;
    const onPad = this.grid.rule(this.grid.colAt(c.x), this.grid.rowAt(c.z))?.kind === 'garagePad';
    const open = this.garage.access.open;
    this.shop.update(onPad && open, this.mode === 'drive', c.speed, c.stoppedTime);
    // A closed garage (before O3) says so once per visit when the cab stops on its pad; nothing opens, so
    // nothing can hold the player there (DESIGN §7 tiers, §10).
    if (!onPad) this.closedSaid = false;
    else if (!open && !this.closedSaid && this.mode === 'drive' && c.stoppedTime >= shopTuning.openDelay) {
      this.closedSaid = true;
      this.events.garageClosed = true;
    }
    this.objectives.step(dt, input);
  }

  /** Shop purchase (DESIGN §7); the new handling applies from the next step. */
  buyUpgrade(id: UpgradeId): BuyResult {
    return this.garage.buyUpgrade(id, this.rides.wallet);
  }

  choosePaint(id: string): BuyResult {
    return this.garage.choosePaint(id, this.rides.wallet);
  }

  consumeEvents(): void {
    this.events.bumpSpeed = 0;
    this.events.boost = 0;
    this.events.door = false;
    this.events.unstuck = false;
    this.events.garageClosed = false;
  }

  /** Pause-menu / debug "Reset cab": nearest road tile, facing along the road (DESIGN §10). */
  resetCab(): void {
    this.placeCabNear(this.car.x, this.car.z, 0);
    this.rides.cancelBoarding();
    if (this.mode === 'hopIn') this.mode = 'drive';
    this.updateDoor();
  }

  private stepFoot(input: InputState, dt: number): void {
    this.car.hold();
    this.updateDoor();
    const f = carTuning.bodyCircleOffset;
    const fx = Math.sin(this.car.yaw);
    const fz = Math.cos(this.car.yaw);
    const b0 = this.blockers[0];
    const b1 = this.blockers[1];
    if (b0 && b1) {
      b0.x = this.car.x + fx * f;
      b0.z = this.car.z + fz * f;
      b1.x = this.car.x - fx * f;
      b1.z = this.car.z - fz * f;
    }
    this.walker.step(input, dt, this.world, this.blockers);

    const dx = this.walker.x - this.doorX;
    const dz = this.walker.z - this.doorZ;
    this.atDoor = dx * dx + dz * dz <= footTuning.enterRadius ** 2;
    if (this.ring.update(dt, this.atDoor, footTuning.ringFillTime, footTuning.ringDrainTime)) {
      this.mode = 'hopIn';
      this.hopProgress = 0;
      this.hopFromX = this.walker.x;
      this.hopFromZ = this.walker.z;
      this.events.door = true;
    }
  }

  private stepHopIn(dt: number): void {
    this.car.hold();
    this.hopProgress = Math.min(1, this.hopProgress + dt / footTuning.hopInTime);
    this.walker.prevX = this.walker.x;
    this.walker.prevZ = this.walker.z;
    this.walker.x = this.hopFromX + (this.doorX - this.hopFromX) * this.hopProgress;
    this.walker.z = this.hopFromZ + (this.doorZ - this.hopFromZ) * this.hopProgress;
    if (this.hopProgress >= 1) {
      this.mode = 'drive';
      this.car.stoppedTime = 0;
    }
  }

  /** Traffic yields to the cab and the driver; contact with a driven cab shoves it (a bump for the tips). */
  private stepTraffic(dt: number): void {
    if (this.traffic.target === 0 && this.traffic.activeCount === 0) return;
    const o0 = this.obstacles[0];
    const o1 = this.obstacles[1];
    if (o0 && o1) {
      o0.x = this.car.x;
      o0.z = this.car.z;
      // While driving the walker's position is stale (left at the door): the cab is the only obstacle.
      const onFoot = this.mode !== 'drive';
      o1.x = onFoot ? this.walker.x : this.car.x;
      o1.z = onFoot ? this.walker.z : this.car.z;
    }
    const driving = this.mode === 'drive';
    this.traffic.step(dt, this.obstacles, driving ? this.car : null, this.car.x, this.car.z);
    if (driving && this.car.bumpSpeed > this.signals.bump) {
      this.signals.bump = this.car.bumpSpeed;
      this.events.bumpSpeed = Math.max(this.events.bumpSpeed, this.car.bumpSpeed);
    }
    this.car.clearEvents();
  }

  private stepDrive(input: InputState, dt: number): void {
    this.car.step(input, dt, this.world);
    const sg = this.signals;
    sg.drifting = this.car.drifting;
    sg.bump = this.car.bumpSpeed;
    sg.accelForward = this.car.accelForward;
    sg.accelLateral = this.car.accelLateral;
    sg.speed = this.car.speed;
    sg.topSpeed = this.carTuning.maxSpeed;
    sg.brakeDecel = this.carTuning.brakeDecel;
    const ev = this.events;
    ev.bumpSpeed = Math.max(ev.bumpSpeed, this.car.bumpSpeed);
    ev.boost = Math.max(ev.boost, this.car.boostGiven);
    ev.unstuck = ev.unstuck || this.car.unstuck;
    this.car.clearEvents();
    this.updateDoor();

    if (input.exit && this.car.canExit) this.exitCab();
  }

  /** R1: leave the cab when stopped. The driver steps out next to the door. */
  private exitCab(): void {
    this.mode = 'foot';
    this.car.hold();
    const lx = Math.cos(this.car.yaw);
    const lz = -Math.sin(this.car.yaw);
    // Step out a little beyond the door so the walker clears the body.
    const out = 0.5;
    this.walker.teleport(this.doorX + lx * out, this.doorZ + lz * out, wrapAngle(this.car.yaw + Math.PI / 2));
    this.ring.disarm();
    this.events.door = true;
  }

  private updateDoor(): void {
    const fx = Math.sin(this.car.yaw);
    const fz = Math.cos(this.car.yaw);
    const lx = fz;
    const lz = -fx;
    this.doorX = this.car.x + lx * footTuning.doorSideOffset + fx * footTuning.doorForwardOffset;
    this.doorZ = this.car.z + lz * footTuning.doorSideOffset + fz * footTuning.doorForwardOffset;
  }
}
