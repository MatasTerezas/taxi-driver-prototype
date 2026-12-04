import GUI from 'lil-gui';
import { cameraTuning } from '../config/camera';
import { carTuning } from '../config/car';
import { footTuning } from '../config/foot';
import { inputTuning } from '../config/input';
import { juiceTuning } from '../config/juice';
import type { Game } from '../game/game';
import type { Stage } from '../render/stage';

/** Everything that the "copy config" button exports, keyed like the config files. */
export function tuningSnapshot(): Record<string, unknown> {
  return {
    car: carTuning,
    camera: cameraTuning,
    foot: footTuning,
    input: inputTuning,
    juice: juiceTuning,
  };
}

export interface DebugHooks {
  game: Game;
  stage: Stage;
  resetCab(): void;
  cameraWidth(): number;
}

/**
 * ?debug only (DESIGN §11–12). Loaded with a dynamic import, so lil-gui is not in the
 * normal bundle. Shows fps / frame ms / draw calls / triangles and live tuning sliders.
 */
export function startDebug(frame: HTMLElement, hooks: DebugHooks): (frameDt: number) => void {
  const stats = document.createElement('div');
  stats.id = 'debug-stats';
  frame.appendChild(stats);

  const gui = new GUI({ title: 'Tuning', container: frame });
  gui.domElement.style.position = 'absolute';
  gui.domElement.style.top = '64px';
  gui.domElement.style.right = '0';
  gui.close();

  addNumbers(gui.addFolder('Car'), carTuning);
  addNumbers(gui.addFolder('Camera'), cameraTuning);
  addNumbers(gui.addFolder('On foot'), footTuning);
  addNumbers(gui.addFolder('Input'), inputTuning);
  gui.folders.forEach((f) => f.close());

  const actions = {
    copyConfig: (): void => copyText(JSON.stringify(tuningSnapshot(), null, 2)),
    resetCab: (): void => hooks.resetCab(),
  };
  gui.add(actions, 'copyConfig').name('Copy config JSON');
  gui.add(actions, 'resetCab').name('Reset cab');

  let frames = 0;
  let acc = 0;
  let worst = 0;
  return (frameDt: number): void => {
    frames++;
    acc += frameDt;
    worst = Math.max(worst, frameDt);
    if (acc < 0.5) return;
    const info = hooks.stage.renderer.info.render;
    const car = hooks.game.car;
    const speed = hooks.game.mode === 'drive' ? car.speed : hooks.game.walker.speed;
    stats.textContent =
      `${Math.round(frames / acc)} fps  ${((acc / frames) * 1000).toFixed(1)} ms (max ${(worst * 1000).toFixed(0)})\n` +
      `draws ${info.calls}  tris ${(info.triangles / 1000).toFixed(1)}k  px ${hooks.stage.pixelRatio}\n` +
      `${hooks.game.mode}  ${speed.toFixed(1)} m/s  w ${hooks.cameraWidth().toFixed(1)} m\n` +
      `${car.drifting ? 'DRIFT ' + car.driftTime.toFixed(1) + 's' : car.reversing ? 'REV' : ''}`;
    frames = 0;
    acc = 0;
    worst = 0;
  };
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
function copyText(text: string): void {
  console.info('[debug] tuning config:\n' + text);
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(
      () => toast('Config copied'),
      () => fallbackCopy(text),
    );
    return;
  }
  fallbackCopy(text);
}

function fallbackCopy(text: string): void {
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
  toast(ok ? 'Config copied' : 'Copy failed: see console');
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
