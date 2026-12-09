import { describe, expect, it } from 'vitest';
import { carTuning } from '../config/car';
import { trafficTuning } from '../config/traffic';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from '../config/town';
import { TownGrid } from '../world/townGrid';
import { Traffic, type TrafficCab, type TrafficCar } from './traffic';

const DT = 1 / 60;
/** Row 1 is a straight east–west road across the whole town (src/config/town.ts). */
const ROW = 1;

/** A cab moved by the test at a fixed speed along the road's centre line; records every contact. */
function cabOnCentre(grid: TownGrid, x: number, vx: number): TrafficCab & { contacts: number } {
  return {
    x,
    z: grid.centerZ(ROW),
    yaw: vx >= 0 ? Math.PI / 2 : -Math.PI / 2,
    vx,
    vz: 0,
    contacts: 0,
    pushOut() {
      this.contacts++;
    },
  };
}

/** One traffic car in its lane on row 1, heading east (+1) or west (-1). Straight on at every crossing. */
function oneCar(grid: TownGrid, col: number, dir: 1 | -1): { traffic: Traffic; car: TrafficCar } {
  const traffic = new Traffic(grid, trafficTuning, carTuning, () => 0);
  const car = traffic.cars[0];
  if (!car) throw new Error('pool');
  Object.assign(car, {
    active: true,
    dc: dir,
    dr: 0,
    col: col + dir,
    row: ROW,
    x: grid.centerX(col),
    z: grid.centerZ(ROW) + dir * trafficTuning.laneOffset,
    yaw: Math.atan2(dir, 0),
    speed: trafficTuning.speed,
  });
  traffic.target = 1;
  return { traffic, car };
}

describe('traffic fairness (DESIGN §9 O6, phase 7): a cab on the route line passes traffic', () => {
  const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);

  it('overtaking a car going the same way on the centre line: no contact, and the car does not brake', () => {
    const { traffic, car } = oneCar(grid, 8, 1);
    const cab = cabOnCentre(grid, grid.centerX(3), 20);
    let minSpeed = Infinity;
    for (let i = 0; i < 6 / DT; i++) {
      cab.x += cab.vx * DT;
      traffic.step(DT, [cab], cab, cab.x, cab.z);
      minSpeed = Math.min(minSpeed, car.speed);
    }
    expect(cab.x).toBeGreaterThan(car.x + 10);
    expect(cab.contacts).toBe(0);
    expect(minSpeed).toBeGreaterThan(trafficTuning.speed * 0.9);
  });

  it('meeting an oncoming car on the centre line: no contact', () => {
    const { traffic, car } = oneCar(grid, 18, -1);
    const cab = cabOnCentre(grid, grid.centerX(3), 20);
    for (let i = 0; i < 6 / DT; i++) {
      cab.x += cab.vx * DT;
      traffic.step(DT, [cab], cab, cab.x, cab.z);
    }
    expect(cab.x).toBeGreaterThan(car.x + 10);
    expect(cab.contacts).toBe(0);
  });

  it('a cab stopped in the lane ahead: the car brakes and stops short, without touching it', () => {
    const { traffic, car } = oneCar(grid, 6, 1);
    const cab = cabOnCentre(grid, grid.centerX(9), 0);
    cab.z = car.z;
    for (let i = 0; i < 4 / DT; i++) traffic.step(DT, [cab], cab, cab.x, cab.z);
    expect(cab.contacts).toBe(0);
    expect(car.speed).toBe(0);
    expect(cab.x - car.x).toBeGreaterThan(carTuning.bodyRadius + trafficTuning.radius);
    expect(cab.x - car.x).toBeLessThanOrEqual(trafficTuning.yieldAhead);
  });

  it('lanes leave room: centre-line clearance ≥ 0.5 m, and the car keeps off the curb', () => {
    const half = carTuning.bodyRadius + trafficTuning.radius;
    expect(trafficTuning.laneOffset - half).toBeGreaterThanOrEqual(0.5);
    expect(trafficTuning.yieldHalfWidth).toBeGreaterThan(half);
    expect(trafficTuning.yieldHalfWidth).toBeLessThan(trafficTuning.laneOffset);
    // Phase 9: clear of the road's darker 1 m edge band (art/town_build.py), so cars read as in lane.
    expect(trafficTuning.laneOffset + trafficTuning.radius).toBeLessThanOrEqual(TILE_SIZE / 2 - 1);
  });
});
