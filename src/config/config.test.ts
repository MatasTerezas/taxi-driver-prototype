import { describe, expect, it } from 'vitest';
import { applyUpgrades } from '../game/garage';
import { distanceForWidth } from '../render/cameraRig';
import { cameraTuning } from './camera';
import { carTuning } from './car';
import { footTuning } from './foot';
import { inputTuning } from './input';
import { juiceTuning } from './juice';
import { ridesTuning } from './rides';
import { shopTuning, upgradeTuning } from './shop';
import { TILE_RULES, TILE_SIZE } from './town';
import { garageSignTuning, hudTuning, rideViewTuning } from './ui';

const all = {
  car: carTuning,
  camera: cameraTuning,
  foot: footTuning,
  input: inputTuning,
  juice: juiceTuning,
  rides: ridesTuning,
  hud: hudTuning,
  rideView: rideViewTuning,
  shop: shopTuning,
  upgrades: upgradeTuning,
  garageSign: garageSignTuning,
};

describe('tuning config', () => {
  it('every value is a finite number or boolean (so sliders and JSON export work)', () => {
    for (const [group, obj] of Object.entries(all)) {
      for (const [key, v] of Object.entries(obj)) {
        const ok = typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
        expect(ok, `${group}.${key}`).toBe(true);
      }
    }
  });

  it('round-trips through JSON unchanged (the debug "copy config" button)', () => {
    expect(JSON.parse(JSON.stringify(all))).toEqual(all);
  });

  it('keeps the DESIGN §4 timings', () => {
    expect(footTuning.ringFillTime).toBeCloseTo(0.7);
    expect(carTuning.exitDelay).toBeCloseTo(0.3);
    expect(carTuning.unstickTime).toBeCloseTo(2);
    expect(footTuning.enterRadius).toBeCloseTo(2);
  });

  it('orders ranges sensibly', () => {
    expect(cameraTuning.widthDrivingMin).toBeLessThan(cameraTuning.widthDrivingMax);
    expect(carTuning.driftExitAngle).toBeLessThan(carTuning.driftEnterAngle);
    expect(carTuning.handbrakeDriftMinSpeedFrac).toBeLessThan(carTuning.driftMinSpeedFrac);
    expect(carTuning.driftMinSpeedFrac).toBeLessThan(1);
    expect(carTuning.driftGrip).toBeLessThan(carTuning.grip);
  });
});

describe('ride tuning (R2)', () => {
  it('has a passenger slot for every hailing passenger plus one riding and one leaving', () => {
    expect(ridesTuning.passengerPool).toBeGreaterThanOrEqual(ridesTuning.maxHailing + 2);
    // DESIGN §12: at most 4 waiting passengers.
    expect(ridesTuning.maxHailing).toBeLessThanOrEqual(4);
  });

  it('keeps ranges ordered', () => {
    expect(ridesTuning.spawnMinDistance).toBeLessThan(ridesTuning.spawnMaxDistance);
    expect(ridesTuning.rideMinDistance).toBeLessThan(ridesTuning.rideMaxDistance);
    expect(ridesTuning.boardMinTime).toBeLessThanOrEqual(ridesTuning.boardMaxTime);
  });

  it('gives a forgiving release window at top speed at every Engine level (Lv0 ~0.95 s, Lv5 > 0.5 s)', () => {
    // Cab in the curb lane (where the drop zone sits), passenger mid-sidewalk: lateral gap between them.
    const lateral = TILE_SIZE / 2 - ridesTuning.dropCurbOffset + (TILE_RULES.B?.footInset ?? 0) / 2;
    const along = Math.sqrt(ridesTuning.pickupRadius ** 2 - lateral ** 2);
    // The stop (v² / 2a) lands inside the radius if the release falls in a stretch 2·along long,
    // centred one stopping distance before the passenger. As time at top speed (brakes don't change it):
    for (let level = 0; level <= 5; level++) {
      const top = applyUpgrades(carTuning, { engine: level, turbo: 0, tires: 0 }, { ...carTuning }).maxSpeed;
      expect((2 * along) / top, `Engine Lv${level}`).toBeGreaterThan(0.5);
    }
    expect((2 * along) / carTuning.maxSpeed).toBeGreaterThan(0.9);
  });

  it('keeps the camera look-ahead at ~0.35 s up to the Engine Lv5 top speed, and widens up to it', () => {
    expect(cameraTuning.lookAheadMax).toBeGreaterThanOrEqual(cameraTuning.lookAheadTime * upgradeTuning.engineMaxSpeedLv5 - 0.1);
    expect(cameraTuning.widthFullSpeed).toBeLessThanOrEqual(upgradeTuning.engineMaxSpeedLv5);
    expect(cameraTuning.widthFullSpeed).toBeGreaterThan(carTuning.maxSpeed);
  });
});

describe('camera width fitting (DESIGN §5)', () => {
  it('shows the same world width on any aspect ratio', () => {
    for (const aspect of [9 / 16, 9 / 19.5, 3 / 4]) {
      const d = distanceForWidth(20, 35, aspect);
      const hHalf = Math.tan((35 * Math.PI) / 360) * aspect;
      expect(2 * d * hHalf).toBeCloseTo(20);
    }
  });

  it('pulls back further on narrower screens', () => {
    expect(distanceForWidth(20, 35, 9 / 19.5)).toBeGreaterThan(distanceForWidth(20, 35, 9 / 16));
  });
});
