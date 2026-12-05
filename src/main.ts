import './style.css';
import * as THREE from 'three';
import { GameAudio } from './audio/audio';
import { cameraTuning } from './config/camera';
import { carTuning } from './config/car';
import { footTuning } from './config/foot';
import { juiceTuning } from './config/juice';
import { ridesTuning } from './config/rides';
import { hudTuning, rideViewTuning } from './config/ui';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from './config/town';
import { FixedLoop } from './core/loop';
import { clamp, clamp01, lerp } from './core/math';
import { Game } from './game/game';
import { Input } from './input/input';
import { shadowTexture } from './render/blobShadow';
import { CameraRig, type CameraTarget } from './render/cameraRig';
import { CarView } from './render/carView';
import { PassengerView } from './render/passengerView';
import { RingView } from './render/ringView';
import { RouteView } from './render/routeView';
import { Smoke } from './render/smoke';
import { Stage } from './render/stage';
import { TireMarks } from './render/tireMarks';
import { buildTownView } from './render/townView';
import { WalkerView } from './render/walkerView';
import { EdgeArrows } from './ui/edgeArrows';
import { el, Hud } from './ui/hud';
import { RideHud } from './ui/rideHud';
import { TileCollisionWorld } from './world/collision';
import { TownGrid } from './world/townGrid';

const frame = el('frame');
const canvas = el<HTMLCanvasElement>('game');
const pauseOverlay = el('pause');
const rotateOverlay = el('rotate');

const stage = new Stage(canvas);
const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
const world = new TileCollisionWorld(grid);
const game = new Game(grid, world);

const carView = new CarView(carTuning);
const walkerView = new WalkerView();
const ringView = new RingView(footTuning.enterRadius * 0.55);
const tireMarks = new TireMarks(juiceTuning);
const smoke = new Smoke(juiceTuning);
const passengerView = new PassengerView(ridesTuning.passengerPool, ridesTuning, rideViewTuning, shadowTexture());
const routeView = new RouteView(game.graph, ridesTuning, rideViewTuning);
stage.scene.add(
  buildTownView(grid),
  tireMarks.mesh,
  routeView.root,
  carView.root,
  walkerView.root,
  passengerView.root,
  ringView.mesh,
  smoke.mesh,
);

const input = new Input({
  surface: canvas,
  stickBase: el('joystick'),
  stickKnob: el('joystick-knob'),
  brakeButton: el('btn-brake'),
  exitButton: el('btn-exit'),
});
const hud = new Hud(el('btn-brake'), el('btn-exit'));
const audio = new GameAudio();
const rig = new CameraRig(stage.camera, cameraTuning);
const arrows = new EdgeArrows(el('edge-arrows'), ridesTuning.maxHailing + 2, stage.camera, hudTuning);
const rideHud = new RideHud(frame, hudTuning);

const projected = new THREE.Vector3();
/** World point → frame CSS px (camera matrices must be current). Writes into `projected` (x, y). */
function toScreen(x: number, y: number, z: number): THREE.Vector3 {
  projected.set(x, y, z).project(stage.camera);
  projected.set(((projected.x + 1) / 2) * stage.width, ((1 - projected.y) / 2) * stage.height, 0);
  return projected;
}

function updateArrows(): void {
  const r = game.rides;
  const w = stage.width;
  const h = stage.height;
  arrows.begin();
  if (r.phase === 'riding') {
    const d = r.destSpot;
    if (d) arrows.point(d.zoneX, d.zoneZ, 'destination', w, h);
  } else if (r.phase === 'search') {
    for (const p of r.passengers) if (p.state === 'hailing') arrows.point(p.x, p.z, 'passenger', w, h);
  }
  if (game.mode === 'foot') arrows.point(game.car.x, game.car.z, 'cab', w, h);
  arrows.end();
}

const camTarget: CameraTarget = { x: 0, z: 0, vx: 0, vz: 0, width: cameraTuning.widthOnFoot };

function updateCameraTarget(alpha: number): void {
  if (game.mode === 'drive') {
    const c = game.car;
    camTarget.x = lerp(c.prevX, c.x, alpha);
    camTarget.z = lerp(c.prevZ, c.z, alpha);
    camTarget.vx = c.vx;
    camTarget.vz = c.vz;
    const s = clamp01(c.speed / carTuning.maxSpeed);
    camTarget.width = lerp(cameraTuning.widthDrivingMin, cameraTuning.widthDrivingMax, s);
  } else {
    const w = game.walker;
    camTarget.x = lerp(w.prevX, w.x, alpha);
    camTarget.z = lerp(w.prevZ, w.z, alpha);
    camTarget.vx = w.vx;
    camTarget.vz = w.vz;
    // Hopping in already widens toward driving framing.
    camTarget.width = game.mode === 'hopIn' ? cameraTuning.widthDrivingMin : cameraTuning.widthOnFoot;
  }
}

updateCameraTarget(1);
rig.snap(camTarget);

// --- Pause, focus and orientation (DESIGN §10: every state has an exit, no reload needed) ---
let paused = false;
let rotateBlocked = false;
const landscapePhone = window.matchMedia('(orientation: landscape) and (pointer: coarse)');

function setPaused(p: boolean): void {
  if (rotateBlocked && !p) return;
  paused = p;
  loop.paused = p;
  pauseOverlay.classList.toggle('hidden', !p || rotateBlocked);
  input.releaseAll();
  audio.setPaused(p);
}

function checkOrientation(): void {
  rotateBlocked = landscapePhone.matches;
  rotateOverlay.classList.toggle('hidden', !rotateBlocked);
  if (rotateBlocked) setPaused(true);
  else pauseOverlay.classList.toggle('hidden', !paused);
}

function resetCab(): void {
  game.resetCab();
  updateCameraTarget(1);
  rig.snap(camTarget);
}

el('btn-pause').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  setPaused(true);
});
el('btn-resume').addEventListener('click', () => setPaused(false));
el('btn-reset').addEventListener('click', () => {
  resetCab();
  setPaused(false);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
window.addEventListener('blur', () => setPaused(true));
landscapePhone.addEventListener('change', checkOrientation);
new ResizeObserver(() => stage.resize()).observe(canvas);
// iOS fires a gesture event for pinch even with touch-action: none.
document.addEventListener('gesturestart', (e) => e.preventDefault());

// --- Loop ---
let debugTick: ((frameDt: number) => void) | null = null;

const loop = new FixedLoop({
  step(dt) {
    game.step(input.sample(dt), dt);
  },
  render(alpha, frameDt) {
    if (input.consumePause()) setPaused(!paused);

    const ev = game.events;
    if (ev.bumpSpeed > 0) {
      const strength = clamp01((ev.bumpSpeed - carTuning.bumpMinSpeed) / 10);
      rig.shake(cameraTuning.shakePerImpact * (ev.bumpSpeed - carTuning.bumpMinSpeed + 1));
      audio.bump(strength);
      smoke.burst(game.car.x, game.car.z, 0.4 + strength * 0.6);
      if (navigator.vibrate && input.hasHadInput) navigator.vibrate(20 + strength * 30);
    }
    if (ev.boost > 0) {
      const strength = clamp01(ev.boost / carTuning.boostMax);
      rig.shake(cameraTuning.shakeOnBoost * (0.5 + strength));
      rig.kickZoom(ev.boost * cameraTuning.zoomKickPerBoost);
      audio.boost(strength);
      smoke.burst(game.car.x, game.car.z, 0.8);
    }
    if (ev.door) audio.door();
    game.consumeEvents();

    const re = game.rides.events;
    if (re.boardStart) audio.chime();
    if (re.boarded) audio.door();
    const paid = re.paidFare + re.paidTip;

    const car = game.car;
    const driving = game.mode === 'drive';
    carView.update(car, alpha, frameDt);
    walkerView.update(game, alpha, frameDt);
    ringView.update(game, frameDt);
    if (!paused) {
      const sliding = driving && car.sliding;
      tireMarks.update(sliding, car.x, car.z, car.yaw);
      smoke.update(frameDt, sliding, car.x, car.z, car.yaw, car.vx, car.vz);
    }
    updateCameraTarget(alpha);
    rig.update(camTarget, frameDt);
    stage.setFocusDistance(rig.distance);
    stage.camera.updateMatrixWorld();

    // Ride visuals need the camera of this frame (billboards, projection).
    const cabX = lerp(car.prevX, car.x, alpha);
    const cabZ = lerp(car.prevZ, car.z, alpha);
    passengerView.update(game.rides, alpha, frameDt, car.x, car.z, stage.camera.quaternion, rig.width);
    routeView.update(game.rides, cabX, cabZ, frameDt);
    if (paid > 0) {
      // Clamped into the frame so the reward is always seen, even if the camera is still catching up.
      const at = toScreen(re.payX, 1.5, re.payZ);
      const m = hudTuning.payoutInset;
      const px = clamp(at.x, m, stage.width - m);
      const py = clamp(at.y, m * 2, stage.height - m * 2);
      rideHud.payout(re.paidFare, re.paidTip, game.rides.wallet.money, px, py);
      audio.coin(re.paidTip > 0);
      smoke.burst(re.payX, re.payZ, 0.5);
      if (navigator.vibrate && input.hasHadInput) navigator.vibrate([15, 40, 25]);
    }
    game.rides.consumeEvents();
    rideHud.update(frameDt, game.rides);
    updateArrows();

    hud.update(driving, car.canExit);
    input.updateView();
    audio.updateDriving(
      driving && !paused,
      clamp01(Math.abs(car.forwardSpeed) / carTuning.maxSpeed),
      input.state.magnitude,
      clamp01((Math.abs(car.lateralSpeed) - carTuning.slipForEffects * 0.5) / 6),
    );

    stage.trackFrame(frameDt);
    stage.render();
    debugTick?.(frameDt);
  },
});

checkOrientation();
loop.start();

if (new URLSearchParams(location.search).has('debug')) {
  void import('./debug/debug').then(({ startDebug }) => {
    debugTick = startDebug(frame, {
      game,
      stage,
      resetCab,
      cameraWidth: () => rig.width,
      spawnPassenger: () => game.rides.spawnNow(game.car),
      skipRide: () => game.rides.skipRide(game.car),
    });
  });
}
