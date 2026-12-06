import GUI from 'lil-gui';
import { cameraTuning } from '../config/camera';
import { carTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { inputTuning } from '../config/input';
import { juiceTuning } from '../config/juice';
import { ridesTuning } from '../config/rides';
import { shopTuning, upgradeTuning } from '../config/shop';
import { garageSignTuning } from '../config/ui';
import type { Game } from '../game/game';
import type { ObjectiveRunner } from '../game/objectives';
import { TimingLog } from '../game/timingLog';
import type { Stage } from '../render/stage';

/** Everything that the "copy config" button exports, keyed like the config files. */
export function tuningSnapshot(): Record<string, unknown> {
  return {
    car: carTuning,
    camera: cameraTuning,
    foot: footTuning,
    input: inputTuning,
    juice: juiceTuning,
    rides: ridesTuning,
    shop: shopTuning,
    upgrades: upgradeTuning,
    garageSign: garageSignTuning,
  };
}

/**
 * Slider values survive reloads in ?debug only; the normal game always runs the config defaults.
 * The key changes whenever the base tuning is rebased, so old slider values can't silently undo it:
 * v2 = phase 4 (maxSpeed 23 → 12, fractions), v3 = phase 5 (Lv0 = old Lv1, absolute Lv5 targets).
 */
const STORAGE_KEY = 'taxi-debug-tuning-v3';

type Groups = Record<string, Record<string, unknown>>;

/** Whether the tuning panel was open or collapsed to its tab, kept across reloads (?debug only). */
const PANEL_KEY = 'taxi-debug-panel-open';
/** The tab and the panel's top edge, px: below the top HUD rows (style.css #debug-tab matches). */
const PANEL_TOP_PX = 200;

function loadPanelOpen(): boolean {
  try {
    return localStorage.getItem(PANEL_KEY) === '1';
  } catch {
    return false;
  }
}

function savePanelOpen(open: boolean): void {
  try {
    localStorage.setItem(PANEL_KEY, open ? '1' : '0');
  } catch {
    // Blocked storage: the panel just starts collapsed next time.
  }
}

/** Copies saved values onto the live config objects; only known keys of the same type. Returns how many. */
export function applySaved(target: Groups, saved: unknown): number {
  if (!saved || typeof saved !== 'object') return 0;
  let n = 0;
  for (const [group, values] of Object.entries(saved as Groups)) {
    const live = target[group];
    if (!live || !values || typeof values !== 'object') continue;
    for (const [key, v] of Object.entries(values)) {
      if (key in live && typeof live[key] === typeof v && (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'boolean')) {
        if (live[key] !== v) n++;
        live[key] = v;
      }
    }
  }
  return n;
}

function loadSaved(): unknown {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    // Private mode or corrupt JSON: run with the defaults.
    return null;
  }
}

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tuningSnapshot()));
  } catch {
    // Storage full or blocked: sliders still work for this session.
  }
}

export interface DebugHooks {
  game: Game;
  stage: Stage;
  resetCab(): void;
  cameraWidth(): number;
  spawnPassenger(): void;
  skipRide(): void;
  addMoney(amount: number): void;
  giveCoupon(): void;
  /** Clears the saved money and upgrades (not the debug sliders). */
  resetProgress(): void;
  /** Pins the cab body at a roll and pitch (rad), or null to release it (wheel-clipping checks). */
  poseCab(pose: { roll: number; pitch: number } | null): void;
  /** Objective sequence (R4) and its timing log (DESIGN §11). */
  objectives: {
    runner: ObjectiveRunner;
    /** Ends the current objective, flagged as skipped in the log. */
    skip(): void;
    /** Back to the intro with a new timing run measured from now (money and upgrades stay). */
    restart(): void;
  };
}

/**
 * ?debug only (DESIGN §11–12). Loaded with a dynamic import, so lil-gui is not in the
 * normal bundle. Shows fps / frame ms / draw calls / triangles and live tuning sliders.
 */
export function startDebug(frame: HTMLElement, hooks: DebugHooks): (frameDt: number) => void {
  // Console handle for inspecting state on a phone or in the headless smoke test (?debug only).
  // `tuning` exposes the live config objects, so scripted checks can zoom the camera or retune.
  (window as unknown as { taxiDebug: DebugHooks & { tuning: Record<string, unknown> } }).taxiDebug = {
    ...hooks,
    tuning: tuningSnapshot(),
  };

  const stats = document.createElement('div');
  stats.id = 'debug-stats';
  frame.appendChild(stats);
  // Live timing table (DESIGN §11): rows outside their range are highlighted.
  const timing = document.createElement('div');
  timing.id = 'debug-timing';
  frame.appendChild(timing);
  const runner = hooks.objectives.runner;

  // Defaults are captured before saved values are applied, for "Reset to defaults".
  const defaults = JSON.parse(JSON.stringify(tuningSnapshot())) as Groups;
  const restored = applySaved(tuningSnapshot() as Groups, loadSaved());
  if (restored > 0) toast(`Debug: ${restored} saved slider value${restored > 1 ? 's' : ''} restored`);

  // Collapsed, the panel is a small arrow tab on the right edge, below the top HUD rows (pause, money, ride
  // pill, objective banner) and far above the joystick and Brake. Its title bar collapses it back to the tab.
  const tab = document.createElement('button');
  tab.id = 'debug-tab';
  tab.textContent = '◀';
  tab.setAttribute('aria-label', 'Open the tuning panel');
  frame.appendChild(tab);
  const gui = new GUI({ title: 'Tuning ▶', container: frame });
  gui.domElement.style.position = 'absolute';
  gui.domElement.style.top = `${PANEL_TOP_PX}px`;
  gui.domElement.style.right = '0';

  addNumbers(gui.addFolder('Car'), carTuning);
  addNumbers(gui.addFolder('Camera'), cameraTuning);
  addNumbers(gui.addFolder('On foot'), footTuning);
  addNumbers(gui.addFolder('Input'), inputTuning);
  addNumbers(gui.addFolder('Rides'), ridesTuning);
  addNumbers(gui.addFolder('Shop'), shopTuning);
  addNumbers(gui.addFolder('Upgrades (Lv5 targets, prices)'), upgradeTuning);
  addNumbers(gui.addFolder('Garage sign'), garageSignTuning);
  gui.onFinishChange(save);

  const actions = {
    spawnPassenger: (): void => hooks.spawnPassenger(),
    skipRide: (): void => hooks.skipRide(),
    addMoney: (): void => hooks.addMoney(500),
    giveCoupon: (): void => hooks.giveCoupon(),
    resetProgress: (): void => {
      hooks.resetProgress();
      toast('Progress reset: $0, no upgrades');
    },
    copyConfig: (): void => copyText(JSON.stringify(tuningSnapshot(), null, 2), 'Config'),
    skipObjective: (): void => {
      hooks.objectives.skip();
      toast('Objective skipped (flagged in the log)');
    },
    restartObjectives: (): void => {
      hooks.objectives.restart();
      toast('Objectives restarted: intro, new timing run');
    },
    copyTimingMd: (): void => copyText(runner.log.toMarkdown(), 'Timing table'),
    copyTimingJson: (): void => copyText(runner.log.toJson(), 'Timing JSON'),
    showTiming: true,
    resetCab: (): void => hooks.resetCab(),
    resetDefaults: (): void => {
      applySaved(tuningSnapshot() as Groups, defaults);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Nothing saved to remove.
      }
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
      toast('Tuning reset to defaults');
    },
  };
  const obj = gui.addFolder('Objectives + timing');
  obj.add(actions, 'showTiming').name('Show timing table');
  obj.add(actions, 'copyTimingMd').name('Copy timing (Markdown)');
  obj.add(actions, 'copyTimingJson').name('Copy timing (JSON)');
  obj.add(actions, 'skipObjective').name('Skip objective');
  obj.add(actions, 'restartObjectives').name('Restart objectives');
  gui.add(actions, 'spawnPassenger').name('Spawn passenger now');
  gui.add(actions, 'skipRide').name('Skip ride');
  gui.add(actions, 'addMoney').name('Add $500');
  gui.add(actions, 'giveCoupon').name('Give free-upgrade coupon');
  gui.add(actions, 'resetProgress').name('Reset progress');
  gui.add(actions, 'copyConfig').name('Copy config JSON');
  gui.add(actions, 'resetCab').name('Reset cab');
  gui.add(actions, 'resetDefaults').name('Reset to defaults');

  let panelOpen = loadPanelOpen();
  let shopHides = false;
  const applyVisibility = (): void => {
    gui.domElement.style.display = panelOpen && !shopHides ? '' : 'none';
    tab.style.display = !panelOpen && !shopHides ? '' : 'none';
  };
  const showPanel = (open: boolean): void => {
    panelOpen = open;
    if (open) {
      gui.open();
      gui.folders.forEach((f) => f.close());
    }
    savePanelOpen(open);
    applyVisibility();
  };
  tab.addEventListener('click', () => showPanel(true));
  // The title bar would fold the panel in place; here it collapses it back to the tab instead.
  gui.domElement.addEventListener(
    'click',
    (e) => {
      if (e.target !== gui.$title) return;
      e.stopPropagation();
      showPanel(false);
    },
    { capture: true },
  );
  showPanel(panelOpen);

  let frames = 0;
  let acc = 0;
  let worst = 0;
  return (frameDt: number): void => {
    // The shop panel sits where the tuning panel is: hide the panel and its tab while the shop is open.
    if (hooks.game.shop.open !== shopHides) {
      shopHides = hooks.game.shop.open;
      applyVisibility();
    }
    frames++;
    acc += frameDt;
    worst = Math.max(worst, frameDt);
    if (acc < 0.5) return;
    const info = hooks.stage.renderer.info.render;
    const car = hooks.game.car;
    const lv = hooks.game.garage.state.levels;
    const speed = hooks.game.mode === 'drive' ? car.speed : hooks.game.walker.speed;
    const r = hooks.game.rides;
    stats.textContent =
      `${Math.round(frames / acc)} fps  ${((acc / frames) * 1000).toFixed(1)} ms (max ${(worst * 1000).toFixed(0)})\n` +
      `draws ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k  px ${hooks.stage.pixelRatio}\n` +
      `${hooks.game.mode}  ${speed.toFixed(1)} m/s  w ${hooks.cameraWidth().toFixed(1)} m\n` +
      `ride ${r.phase} ${r.phase === 'riding' ? `${r.routeMeters} m par ${r.tip.parTime.toFixed(0)} s t ${r.tip.elapsed.toFixed(0)} s` : `hail ${r.hailingCount}`}  $${r.wallet.money}
` +
      `eng ${lv.engine} turbo ${lv.turbo} tires ${lv.tires} top ${hooks.game.carTuning.maxSpeed.toFixed(1)} tau ${hooks.game.carTuning.accelTau.toFixed(2)}${hooks.game.shop.open ? ' SHOP' : ''}  ` +
      `${car.drifting ? 'DRIFT ' + car.driftTime.toFixed(1) + 's' : car.reversing ? 'REV' : ''}`;
    timing.style.display = actions.showTiming ? '' : 'none';
    if (actions.showTiming) timing.innerHTML = timingTable(runner);
    frames = 0;
    acc = 0;
    worst = 0;
  };
}

/** The log as a small HTML table (debug only, rebuilt twice a second). */
function timingTable(r: ObjectiveRunner): string {
  const run = r.log.run;
  const f = (n: number): string => n.toFixed(1);
  const rows = run.rows
    .map((x) => {
      const done = x.end !== null;
      const bad = done && !x.skipped && !TimingLog.inRange(x);
      const flags = `${x.assist ? 'A' : ''}${x.graceful ? 'G' : ''}${x.skipped ? 'S' : ''}`;
      return `<tr class="${bad ? 'bad' : done ? '' : 'live'}"><td>${x.id}</td><td>${f(x.active)}</td><td>${x.min}–${x.max}</td><td>${f(x.idle)}</td><td>${flags}</td></tr>`;
    })
    .join('');
  const first = run.firstInputSec === null ? '–' : f(run.firstInputSec);
  const step = r.stepData?.kind ?? 'free roam';
  return (
    `<div>${r.current?.id ?? 'done'} · ${step} · ${f(r.time)} s · 1st input ${first} s · total ${f(r.log.total)} s</div>` +
    `<table><tr><th>seg</th><th>s</th><th>range</th><th>idle</th><th>A/G/S</th></tr>${rows}</table>`
  );
}

/** Adds a slider for every numeric key, with a range around its starting value. */
function addNumbers(folder: GUI, obj: Record<string, unknown>): void {
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (typeof v === 'boolean') {
      folder.add(obj, key);
      continue;
    }
    if (typeof v !== 'number') continue;
    const max = v === 0 ? 1 : Math.abs(v) * 3;
    const min = v < 0 ? -max : 0;
    const step = Math.abs(v) >= 10 ? 0.5 : Math.abs(v) >= 1 ? 0.05 : 0.005;
    folder.add(obj, key, min, max, step);
  }
}

/** Clipboard API needs a secure context; a phone on http://<LAN-IP> isn't one, so fall back. */
function copyText(text: string, what: string): void {
  console.info(`[debug] ${what}:\n${text}`);
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(
      () => toast(`${what} copied`),
      () => fallbackCopy(text, what),
    );
    return;
  }
  fallbackCopy(text, what);
}

function fallbackCopy(text: string, what: string): void {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  toast(ok ? `${what} copied` : 'Copy failed: see console');
}

function toast(msg: string): void {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText =
    'position:fixed;left:50%;top:40%;transform:translateX(-50%);padding:10px 16px;border-radius:10px;' +
    'background:rgba(0,0,0,.75);color:#fff;font:14px system-ui;z-index:99;pointer-events:none';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1400);
}
