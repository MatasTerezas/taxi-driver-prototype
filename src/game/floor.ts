import type { CarTuning } from '../config/car';
import type { ObjectiveTiming, RideRule } from '../config/objectives';
import type { RidesTuning } from '../config/rides';

/**
 * The 30 s floor model (R4, DESIGN §9 timing safety), shared by every objective's floor test. The fastest
 * possible run: road distance at the top speed of the best levels the objective allows from the first
 * metre, no cornering loss, the launch lag (`accelTau`) per standing start, and only fixed interaction
 * times (stop confirm, boarding, exit delay, ring fill, hop-in, shop open delay). Pure: tests feed it the
 * map distances and the tuning.
 */
export interface FloorTuning {
  /** Lv0 handling: its top speed gives the largest one-tile allowance (conservative). */
  base: CarTuning;
  /** The fastest handling the objective allows (its `maxLevels`, Turbo included). */
  best: CarTuning;
  rides: Pick<RidesTuning, 'stopConfirmTime' | 'boardMinTime'>;
  tile: number;
}

/**
 * One road leg driven flat out, s: `steps` road tiles minus one (the cab may stop anywhere in the end tile)
 * at top speed, plus the launch lag when it starts from a stop.
 */
export function driveLegSec(steps: number, t: CarTuning, tile: number, standingStart: boolean): number {
  return Math.max(0, steps * tile - tile) / t.maxSpeed + (standingStart ? t.accelTau : 0);
}

/**
 * A competent player's time for a run whose perfect time is `fastestSec` (DESIGN §9 v1.2, phase 7): the floor
 * is checked against this, not against the perfect run, so objectives are sized for real players.
 */
export function competentSec(fastestSec: number, t: Pick<ObjectiveTiming, 'competentFactor'>): number {
  return fastestSec * t.competentFactor;
}

/** Seconds a passenger needs to be picked up: the stop confirm, then the shortest boarding walk. */
export function boardSec(f: FloorTuning): number {
  return f.rides.stopConfirmTime + f.rides.boardMinTime;
}

/**
 * Fastest run of a ride sized in seconds (DESIGN §9 v1.0): the search leg (its road minimum, a moving
 * start), boarding, a launch, the ride (planned so the driven route is ≥ `fastestSec` × top speed, so it
 * takes `fastestSec` flat out at any level) and the stop at the drop-off. Each extra stop (a carpool's
 * second drop-off, an errand) adds a stop and a launch.
 */
export function rideFloorSec(ride: RideRule, f: FloorTuning): number {
  const tileSec = f.tile / f.base.maxSpeed;
  const pickup = ride.pickupSec
    ? Math.max(0, ride.pickupSec[0] - tileSec)
    : Math.max(0, ride.spawnMin - f.tile) / f.best.maxSpeed;
  const drive = ride.dest.kind === 'duration' ? ride.dest.fastestSec : 0;
  // Errand stops are stops like a carpool's first drop-off: a stop and a launch each (DESIGN §9 v1.2).
  const stops = ride.dest.kind === 'duration' ? (ride.dest.stops ?? 1) + (ride.dest.errands?.length ?? 0) : 1;
  const stop = f.rides.stopConfirmTime;
  const core = pickup + boardSec(f) + f.best.accelTau + drive + stops * stop + (stops - 1) * f.best.accelTau;
  // A ride grown to fill the objective (O7) ends no sooner than `fillToSec` after the objective started.
  const fill = ride.dest.kind === 'duration' && ride.dest.fillToSec ? ride.dest.fillToSec + stop : 0;
  return Math.max(core, fill);
}
