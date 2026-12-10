import './style.css';
import * as THREE from 'three';
import { GameAudio } from './audio/audio';
import { cameraTuning } from './config/camera';
import { carTuning } from './config/car';
import { footTuning } from './config/foot';
import { juiceTuning } from './config/juice';
import { ridesTuning } from './config/rides';
import { shopTuning, type UpgradeId } from './config/shop';
import { FREE_ROAM_CARD } from './config/objectives';
import { trafficTuning } from './config/traffic';
import { cakeTuning, garageSignTuning, hudTuning, objectiveViewTuning, rideViewTuning } from './config/ui';
import { TILE_RULES, TILE_SIZE, TOWN_MAP } from './config/town';
import { HERO_PIECES, heroArt, type HeroPiece } from './config/heroArt';
import { townArt } from './config/townArt';
import { FixedLoop } from './core/loop';
import { clamp, clamp01, lerp } from './core/math';
import { Game } from './game/game';
import { GuidanceTargets } from './game/guidance';
import type { UpgradeGoal } from './game/garage';
import { assignProgress, browserStorage, clearProgress, loadProgress, newProgress, saveProgress } from './game/save';
import { TIMING_KEY, TimingLog } from './game/timingLog';
import { Input, type MenuKeys } from './input/input';
import { shadowTexture } from './render/blobShadow';
import { CakeView } from './render/cakeView';
import { CameraRig, type CameraTarget } from './render/cameraRig';
import { CarView } from './render/carView';
import { GarageView } from './render/garageView';
import { LandmarkView } from './render/landmarkView';
import { ObjectiveView } from './render/objectiveView';
import { PassengerView } from './render/passengerView';
import { RingView } from './render/ringView';
import { RouteView } from './render/routeView';
import { Smoke } from './render/smoke';
import { Stage } from './render/stage';
import { TireMarks } from './render/tireMarks';
import { TrafficView } from './render/trafficView';
import { KitTownView } from './render/kitTownView';
import { buildTownView } from './render/townView';
import { WalkerView } from './render/walkerView';
import { EdgeArrows } from './ui/edgeArrows';
import { GoalHint } from './ui/goalHint';
import { el, Hud } from './ui/hud';
import { ObjectiveHud } from './ui/objectiveHud';
import { RideHud } from './ui/rideHud';
import { ShopPanel, type ShopItem } from './ui/shopPanel';
import { TileCollisionWorld } from './world/collision';
import { reservedTiles } from './world/landmarks';
import { dressTown } from './world/townDressing';
import { TownGrid } from './world/townGrid';

const frame = el('frame');
const canvas = el<HTMLCanvasElement>('game');
const pauseOverlay = el('pause');
const rotateOverlay = el('rotate');

const stage = createStage();

/**
 * three.js needs WebGL 2 (iOS Safari 15+). Without it the page would stay on the loading bar, so it says why
 * instead (DESIGN §10: no silent dead end). The probe uses its own canvas: a context made on the game canvas
 * would fix its attributes (antialias) before three asks for them.
 */
function createStage(): Stage {
  const probe = document.createElement('canvas').getContext('webgl2');
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  try {
    if (!probe) throw new Error('WebGL 2 is not available');
    return new Stage(canvas);
  } catch (err) {
    el('loading').classList.add('hidden');
    el('hud').classList.add('hidden');
    el('no-webgl').classList.remove('hidden');
    throw err;
  }
}
const grid = new TownGrid(TOWN_MAP, TILE_RULES, TILE_SIZE);
const world = new TileCollisionWorld(grid);
// Money and upgrades persist across reloads (DESIGN §7); a blocked localStorage just means no saving.
const storage = browserStorage();

/** The timing log (DESIGN §11) survives reloads, so finished rows of a run are kept. */
function loadTiming(): TimingLog {
  try {
    const raw = storage?.getItem(TIMING_KEY);
    return new TimingLog(TimingLog.parse(raw ? (JSON.parse(raw) as unknown) : null) ?? undefined);
  } catch {
    return new TimingLog();
  }
}

function saveTiming(): void {
  try {
    storage?.setItem(TIMING_KEY, JSON.stringify(runner.log.run));
  } catch {
    // Storage full or blocked: the live table in ?debug still works.
  }
}

const game = new Game(grid, world, loadProgress(storage), loadTiming());
const wallet = game.rides.wallet;
// R4: a fresh save starts the intro; a reload resumes the start of the saved objective (mid-intro restarts it).
const runner = game.objectives;
runner.start(game.progress.objective);

const carView = new CarView(carTuning);
const walkerView = new WalkerView();
const ringView = new RingView(footTuning.enterRadius * 0.55);
const tireMarks = new TireMarks(juiceTuning);
const smoke = new Smoke(juiceTuning);
const passengerView = new PassengerView(ridesTuning.passengerPool, ridesTuning, rideViewTuning, shadowTexture());
const routeView = new RouteView(game.graph, ridesTuning, rideViewTuning);
const garageView = new GarageView(grid, garageSignTuning);
const objectiveView = new ObjectiveView(runner.coinLive.length, objectiveViewTuning);
const trafficView = new TrafficView(trafficTuning.pool, shadowTexture());
const cakeView = new CakeView(cakeTuning);
carView.setPaint(game.garage.paintColor());
// The Blender cab (26 KB, plus the glTF loader in its own ~21 KB gz chunk) loads in the background; the
// greybox cab drives until it arrives and stays if loading fails, so the model never delays the first
// input or blocks the game (DESIGN §8, §10, §12).
import('./render/cabModel')
  .then(({ loadCabParts }) => loadCabParts(`${import.meta.env.BASE_URL}assets/cab.glb`))
  .then(
    (parts) => carView.useModel(parts),
    (err: unknown) => console.warn('[cab] Blender model unavailable, keeping the placeholder:', err),
  );
// The town (phase 8) and the hero assets (phase 9) are preloaded together before the intro starts (the 15 s
// first-input budget counts load time, DESIGN §8), under one small loading bar. If the kit fails or the pair
// takes longer than `loadTimeoutSec`, the greybox town is used and late files are ignored, so nothing pops
// mid-game (DESIGN §10). A missing hero piece only keeps that view's placeholder.
const townRoot = new THREE.Group();
let kitTown: KitTownView | null = null;
let landmarkView: LandmarkView | null = null;
const loadingBar = el('loading');
const loadingFill = el('loading-fill');
const townReady = new Promise<void>((resolve) => {
  let settled = false;
  const frac = [0, 0];
  const progress = (i: number) => (f: number) => {
    frac[i] = f;
    loadingFill.style.width = `${Math.round(((frac[0] ?? 0) + (frac[1] ?? 0)) * 50)}%`;
  };
  const hero = import('./render/assetPack')
    .then(({ loadPieces }) => loadPieces(`${import.meta.env.BASE_URL}${heroArt.url}`, HERO_PIECES, progress(1)))
    .catch((err: unknown) => {
      console.warn('[hero] assets unavailable, keeping the placeholders:', err);
      return new Map<HeroPiece, THREE.BufferGeometry>();
    });
  // Characters and landmarks swap in wherever the town comes from; the garage tells the town whether to skip
  // its block, the landmarks which kit dressing gives way (the park features).
  const useHero = (pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry>): { garage: boolean; reserved: ReadonlySet<number> } => {
    walkerView.useModel(pieces);
    passengerView.useModel(pieces);
    objectiveView.useModel(pieces);
    trafficView.useModel(pieces);
    landmarkView = LandmarkView.create(grid, game.rides.spots, pieces);
    if (landmarkView) townRoot.add(landmarkView.root);
    return { garage: garageView.useModel(pieces), reserved: landmarkView ? reservedTiles(grid) : new Set() };
  };
  const useGreybox = (why: unknown, pieces: ReadonlyMap<HeroPiece, THREE.BufferGeometry> = new Map()): void => {
    if (settled) return;
    settled = true;
    console.warn('[town] kit unavailable, using the greybox town:', why);
    townRoot.add(buildTownView(grid, false, useHero(pieces).garage));
    resolve();
  };
  const timer = setTimeout(() => useGreybox(`timeout after ${townArt.loadTimeoutSec} s`), townArt.loadTimeoutSec * 1000);
  const kit = import('./render/townKit').then(({ loadTownKit }) => loadTownKit(`${import.meta.env.BASE_URL}${townArt.url}`, progress(0)));
  Promise.all([kit, hero]).then(
    ([pieces, heroPieces]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const used = useHero(heroPieces);
      kitTown = new KitTownView(grid, pieces, dressTown(grid, used.reserved), used.garage);
      townRoot.add(kitTown.root);
      const town = kitTown;
      landmarkView?.useRoofs((col, row) => town.roofTop(col, row));
      resolve();
    },
    (err: unknown) => {
      clearTimeout(timer);
      void hero.then((heroPieces) => useGreybox(err, heroPieces));
    },
  );
});
stage.scene.add(
  townRoot,
  garageView.root,
  objectiveView.root,
  tireMarks.mesh,
  routeView.root,
  carView.root,
  trafficView.root,
  cakeView.root,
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
// Passengers or the destination, plus the cab, the garage and one objective marker.
const arrowLayer = el('edge-arrows');
const arrows = new EdgeArrows(arrowLayer, ridesTuning.maxHailing + 5, stage.camera, hudTuning);
const targets = new GuidanceTargets(ridesTuning.maxHailing + 5);
let arrowPulse = false;
const rideHud = new RideHud(frame, hudTuning);
rideHud.setMoney(wallet.money, false, wallet.money > 0 || wallet.ridesDone > 0);
const goalHint = new GoalHint(el('goal'), el('goal-text'), el('goal-fill'));
const goal: UpgradeGoal = { id: null, level: 0, price: -1, affordable: false };
const menu: MenuKeys = { confirm: false, cancel: false, cycle: 0, digit: 0 };
const shopPanel = new ShopPanel(el('hud'), game.garage, carTuning, shopTuning, buy, () => game.shop.dismiss());
const objHud = new ObjectiveHud(objectiveViewTuning);

function persist(): void {
  saveProgress(storage, game.progress);
}

/** Shop purchase moment (DESIGN §7): sound, a pulse on the cab, paint applied at once, a "NEW!" tag. */
function buy(item: ShopItem): void {
  if (paused || !game.shop.open) return;
  const paint = item.startsWith('paint:');
  const result = paint ? game.choosePaint(item.slice(6)) : game.buyUpgrade(item as UpgradeId);
  if (result === 'bought' || result === 'equipped') {
    carView.setPaint(game.garage.paintColor());
    if (result === 'bought') {
      audio.purchase();
      carView.pulse(shopTuning.pulseScale, shopTuning.pulseTime);
      smoke.burst(game.car.x, game.car.z, 1);
      if (navigator.vibrate && input.hasHadInput) navigator.vibrate([20, 50, 40]);
      shopPanel.markNew(item);
      rideHud.setMoney(wallet.money, true, true);
    } else {
      audio.chime();
      carView.pulse(shopTuning.pulseScale * 0.5, shopTuning.pulseTime);
    }
    persist();
    shopPanel.refresh(wallet.money);
  } else if (result === 'poor' || result === 'locked') {
    audio.deny();
    shopPanel.deny(item);
  }
}

const projected = new THREE.Vector3();
/** World point → frame CSS px (camera matrices must be current). Writes into `projected` (x, y). */
function toScreen(x: number, y: number, z: number): THREE.Vector3 {
  projected.set(x, y, z).project(stage.camera);
  projected.set(((projected.x + 1) / 2) * stage.width, ((1 - projected.y) / 2) * stage.height, 0);
  return projected;
}

function updateArrows(): void {
  const w = stage.width;
  const h = stage.height;
  arrows.begin();
  const n = targets.collect(game, goal.affordable, garageView.padX, garageView.padZ);
  for (let i = 0; i < n; i++) {
    const t = targets.list[i];
    if (t) arrows.point(t.x, t.z, t.kind, w, h, t.icon || undefined);
  }
  arrows.end();
  if (runner.pulse !== arrowPulse) {
    arrowPulse = runner.pulse;
    arrowLayer.classList.toggle('pulse', arrowPulse);
  }
}

const camTarget: CameraTarget = { x: 0, z: 0, vx: 0, vz: 0, width: cameraTuning.widthOnFoot };

function updateCameraTarget(alpha: number): void {
  if (game.mode === 'drive') {
    const c = game.car;
    camTarget.x = lerp(c.prevX, c.x, alpha);
    camTarget.z = lerp(c.prevZ, c.z, alpha);
    camTarget.vx = c.vx;
    camTarget.vz = c.vz;
    const s = clamp01(c.speed / cameraTuning.widthFullSpeed);
    camTarget.width = lerp(cameraTuning.widthDrivingMin, cameraTuning.widthDrivingMax, s);
    if (game.shop.open) camTarget.z -= shopTuning.cameraShift;
  } else {
    const w = game.walker;
    camTarget.x = lerp(w.prevX, w.x, alpha);
    camTarget.z = lerp(w.prevZ, w.z, alpha);
    camTarget.vx = w.vx;
    camTarget.vz = w.vz;
    // Hopping in already widens toward driving framing.
    camTarget.width = game.mode === 'hopIn' ? cameraTuning.widthDrivingMin : cameraTuning.widthOnFoot;
  }
  if (runner.glide >= 0) {
    // Intro glide (DESIGN §8): from a wide view north of the driver, eased down into the walk framing.
    const g = runner.glide;
    const e = g * g * (3 - 2 * g);
    camTarget.width = lerp(objectiveViewTuning.glideStartWidth, camTarget.width, e);
    camTarget.z += lerp(objectiveViewTuning.glideStartOffsetZ, 0, e);
    camTarget.vx = camTarget.vz = 0;
  }
}

function snapCamera(): void {
  updateCameraTarget(1);
  rig.snap(camTarget);
}

updateCameraTarget(1);
rig.snap(camTarget);

// --- Pause, focus and orientation (DESIGN §10: every state has an exit, no reload needed) ---
let paused = false;
let pausedAt = 0;
let rotateBlocked = false;
const landscapePhone = window.matchMedia('(orientation: landscape) and (pointer: coarse)');

function setPaused(p: boolean): void {
  if (rotateBlocked && !p) return;
  // Paused time is logged separately and never counts toward an objective (DESIGN §11).
  if (p && !paused) {
    pausedAt = performance.now();
    saveTiming();
  } else if (!p && paused) {
    runner.log.addPaused((performance.now() - pausedAt) / 1000);
  }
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
  snapCamera();
}

/** A tap (or key) skips the intro glide and closes cards (DESIGN §8). */
function skipCinematic(): void {
  if (paused) return;
  runner.skipCinematic();
  objHud.closeFreeRoamCard();
}
frame.addEventListener('pointerdown', skipCinematic, { capture: true });
window.addEventListener('keydown', skipCinematic);
objHud.callButton.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (paused || !game.canCallCab) return;
  // Call cab (DESIGN §10): the cab pulls up on the nearest road; getting in still uses the ring.
  game.callCab();
  audio.chime();
  smoke.burst(game.car.x, game.car.z, 0.8);
});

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
/** Cake slices lost so far this ride, as last shown (a new loss jolts the box). */
let cakeSlices = 0;

const loop = new FixedLoop({
  step(dt) {
    game.step(input.sample(dt), dt);
  },
  render(alpha, frameDt) {
    // Esc closes the shop instead of pausing; Enter / Tab / digits drive the shop (DESIGN §4 keyboard).
    input.consumeMenu(menu);
    const pausePressed = input.consumePause();
    const shopOpen = shopPanel.isOpen && !paused;
    if (shopOpen && menu.cancel) game.shop.dismiss();
    else if (pausePressed) setPaused(!paused);
    if (shopOpen) {
      if (menu.cycle !== 0) shopPanel.key(menu.cycle > 0 ? 'next' : 'prev');
      if (menu.digit > 0) shopPanel.key(menu.digit);
      if (menu.confirm) shopPanel.key('confirm');
    }

    const ev = game.events;
    if (ev.bumpSpeed > 0) {
      const strength = clamp01((ev.bumpSpeed - carTuning.bumpMinSpeed) / 10);
      rig.shake(cameraTuning.shakePerImpact * (ev.bumpSpeed - carTuning.bumpMinSpeed + 1));
      audio.bump(strength);
      smoke.burst(game.car.x, game.car.z, 0.4 + strength * 0.6);
      if (navigator.vibrate && input.hasHadInput) navigator.vibrate(20 + strength * 30);
    }
    if (ev.boost > 0) {
      const t = game.carTuning;
      const strength = clamp01(ev.boost / (t.boostMaxFrac * t.maxSpeed));
      rig.shake(cameraTuning.shakeOnBoost * (0.5 + strength));
      rig.kickZoom(ev.boost * cameraTuning.zoomKickPerBoost);
      audio.boost(strength);
      smoke.burst(game.car.x, game.car.z, 0.8);
    }
    if (ev.door) audio.door();
    if (ev.garageClosed) {
      objHud.toast('\u{1F512} Garage closed. Opens soon!');
      audio.deny();
    }
    game.consumeEvents();
    handleObjectiveEvents();

    const re = game.rides.events;
    if (re.boardStart) audio.chime();
    if (re.boarded) {
      audio.door();
      cakeSlices = 0;
    }
    if (re.errandDone) audio.errand();
    if (re.early) objHud.toast('⏱\u{FE0F} Early bonus!');
    if (re.firstStop) objHud.toast('👋 One friend out!');
    // O6 cake: a lost slice hops the box, squishes and pops over the cab (DESIGN §9 cargo).
    const lost = game.rides.phase === 'riding' ? game.rides.tip.slicesLost : 0;
    if (lost > cakeSlices) {
      cakeView.jolt();
      audio.squish();
      const at = toScreen(game.car.x, 2.5, game.car.z);
      objHud.pop('−1 🍰', at.x, at.y);
    }
    cakeSlices = lost;
    const paid = re.paidFare + re.paidTip;

    const car = game.car;
    const driving = game.mode === 'drive';
    carView.update(car, alpha, frameDt);
    walkerView.update(game, alpha, frameDt);
    trafficView.update(game.traffic, alpha);
    cakeView.update(game.rides.phase === 'riding' && game.rides.rule === 'careful', car, alpha, frameDt);
    stage.setSunset(runner.sunset);
    ringView.update(game, frameDt);
    if (!paused) {
      const sliding = driving && car.sliding;
      tireMarks.update(sliding, car.x, car.z, car.yaw);
      smoke.update(frameDt, sliding, car.x, car.z, car.yaw, car.vx, car.vz);
    }
    updateCameraTarget(alpha);
    // The glide drives the camera directly (snap), then update() places it.
    if (runner.glide >= 0) rig.snap(camTarget);
    rig.update(camTarget, frameDt);
    stage.setFocusDistance(rig.distance);
    stage.camera.updateMatrixWorld();
    kitTown?.update(stage.camera);

    // Ride visuals need the camera of this frame (billboards, projection).
    const cabX = lerp(car.prevX, car.x, alpha);
    const cabZ = lerp(car.prevZ, car.z, alpha);
    passengerView.update(game.rides, alpha, frameDt, car.x, car.z, stage.camera.quaternion, rig.width);
    objectiveView.update(runner, alpha, frameDt);
    routeView.update(game.rides, runner.guide, runner.guideKind, cabX, cabZ, frameDt);
    landmarkView?.update(game.rides.nextErrand, game.rides.nextErrandId, frameDt);
    if (paid > 0) {
      // Clamped into the frame so the reward is always seen, even if the camera is still catching up.
      const at = toScreen(re.payX, 1.5, re.payZ);
      const m = hudTuning.payoutInset;
      const px = clamp(at.x, m, stage.width - m);
      const py = clamp(at.y, m * 2, stage.height - m * 2);
      rideHud.payout(re.paidFare, re.paidTip, wallet.money, px, py);
      persist();
      audio.coin(re.paidTip > 0);
      smoke.burst(re.payX, re.payZ, 0.5);
      if (navigator.vibrate && input.hasHadInput) navigator.vibrate([15, 40, 25]);
    }
    game.rides.consumeEvents();
    rideHud.update(frameDt, game.rides);
    // Goals follow the counter as shown, so "ready!" lands with the coins, not before them.
    game.garage.nextGoal(rideHud.displayedMoney, goal);
    const px = driving || game.mode === 'hopIn' ? cabX : lerp(game.walker.prevX, game.walker.x, alpha);
    const pz = driving || game.mode === 'hopIn' ? cabZ : lerp(game.walker.prevZ, game.walker.z, alpha);
    garageView.update(frameDt, game.garage.access.open, goal.affordable, stage.camera.quaternion, px, pz);
    shopPanel.setOpen(game.shop.open, wallet.money, input.keyboardUsedLast);
    shopPanel.update(frameDt, wallet.money);
    // The goal pill shows once the garage is open (O3); it hides when every level on sale is bought.
    goalHint.update(rideHud.moneyShown && !game.shop.open && game.garage.access.open, goal, rideHud.displayedMoney);
    objHud.update(runner, frameDt, { shopOpen: game.shop.open, moving: input.state.magnitude > 0.05, canCallCab: game.canCallCab });
    updateArrows();

    hud.update(driving, car.canExit);
    input.updateView();
    audio.updateDriving(
      driving && !paused,
      // 1 at the Lv0 top speed; Engine levels rev past it (up to ~1.4 at Lv5), an audible upgrade.
      clamp(Math.abs(car.forwardSpeed) / ((carTuning.maxSpeed + game.carTuning.maxSpeed) / 2), 0, 1.4),
      input.state.magnitude,
      clamp01((Math.abs(car.lateralSpeed) - carTuning.slipForEffects * 0.5) / 6),
    );

    stage.trackFrame(frameDt);
    stage.render();
    debugTick?.(frameDt);
  },
});

/** Input count when the current timing run began (0 = page open): first input must come after it. */
let inputMark = 0;

/** Back to the intro with a new timing run measured from now (debug Reset progress / Restart objectives). */
function restartObjectives(): void {
  runner.restart(performance.now() / 1000);
  inputMark = input.inputCount;
  snapCamera();
  persist();
  saveTiming();
}

/** Objective HUD, audio and save for this frame's runner events (R4). */
function handleObjectiveEvents(): void {
  const oe = runner.events;
  const log = runner.log;
  const now = performance.now() / 1000;
  if (oe.unlocked) log.markUnlock(now);
  // First input counts from page open (performance.now() starts at navigation), including load (DESIGN §8);
  // after a restart in the same page, from the new intro start, and only for an input made after it.
  if (runner.index === 0 && input.inputCount > inputMark) log.markFirstInput(now);
  if (oe.completed) {
    objHud.done(runner.doneName);
    audio.purchase();
    if (!runner.current) {
      const summary = runner.endCard !== FREE_ROAM_CARD;
      objHud.showFreeRoamCard(runner.endCard, summary ? objectiveViewTuning.summaryCardSec : objectiveViewTuning.freeRoamCardSec);
    }
  }
  if (oe.started || oe.completed) {
    persist();
    saveTiming();
  }
  if (oe.toast) objHud.toast(oe.toast);
  if (oe.unlock) objHud.toast(oe.unlock, true);
  if (oe.pop) {
    const at = toScreen(oe.popX, 2.5, oe.popZ);
    const m = hudTuning.payoutInset;
    objHud.pop(oe.pop, clamp(at.x, m, stage.width - m), clamp(at.y, m * 2, stage.height - m * 2));
  }
  if (oe.paid > 0) {
    rideHud.setMoney(wallet.money, true, true);
    audio.coin(false);
    persist();
  }
  if (oe.gate) objectiveView.flashGate();
  if (oe.confetti) objHud.confetti();
  if (oe.buzzer) audio.buzzer();
  if (oe.nudge) objHud.nudge();
  if (oe.assist) audio.chime();
  if (oe.teleport) snapCamera();
  runner.consumeEvents();
}

checkOrientation();
void townReady.then(() => {
  loadingBar.classList.add('hidden');
  loop.start();
});

if (new URLSearchParams(location.search).has('debug')) {
  void import('./debug/debug').then(({ startDebug }) => {
    debugTick = startDebug(frame, {
      game,
      stage,
      resetCab,
      cameraWidth: () => rig.width,
      spawnPassenger: () => game.rides.spawnNow(game.car),
      skipRide: () => game.rides.skipRide(game.car),
      addMoney: (amount: number) => {
        wallet.money += amount;
        rideHud.setMoney(wallet.money, true, true);
        persist();
      },
      giveCoupon: () => {
        game.garage.grantCoupon();
        persist();
        shopPanel.refresh(wallet.money);
      },
      resetProgress: () => {
        clearProgress(storage);
        assignProgress(game.progress, newProgress());
        carView.setPaint(game.garage.paintColor());
        rideHud.setMoney(0, false, false);
        shopPanel.refresh(wallet.money);
        // A fresh save starts at the intro (R4), with a new timing run.
        restartObjectives();
      },
      objectives: {
        runner,
        skip: () => {
          runner.skip();
          persist();
          saveTiming();
        },
        restart: restartObjectives,
      },
      poseCab: (pose) => carView.setPoseOverride(pose),
    });
  });
}
