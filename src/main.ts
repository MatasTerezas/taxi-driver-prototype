import './style.css';
import { GameAudio } from './audio/audio';
import { cameraTuning } from './config/camera';
import { carTuning } from './config/car';
import { footTuning } from './config/foot';
import { juiceTuning } from './config/juice';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from './config/town';
import { FixedLoop } from './core/loop';
import { clamp01, lerp } from './core/math';
import { Game } from './game/game';
import { Input } from './input/input';
import { CameraRig, type CameraTarget } from './render/cameraRig';
import { CarView } from './render/carView';
import { RingView } from './render/ringView';
import { Smoke } from './render/smoke';
import { Stage } from './render/stage';
import { TireMarks } from './render/tireMarks';
import { buildTownView } from './render/townView';
import { WalkerView } from './render/walkerView';
import { el, Hud } from './ui/hud';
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
stage.scene.add(buildTownView(grid), tireMarks.mesh, carView.root, walkerView.root, ringView.mesh, smoke.mesh);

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
      if (navigator.vibrate) navigator.vibrate(20 + strength * 30);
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
    });
  });
}
