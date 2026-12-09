import * as THREE from 'three';
import type { HudTuning } from '../config/ui';
import type { TargetKind } from '../game/guidance';
import { fromPerimeter, spreadOnPerimeter, toPerimeter, type EdgeRect } from './edgeLayout';

/**
 * `garage` = an upgrade is affordable (lit, pulsing); `garageIdle` = always-on, subdued (DESIGN §7).
 * `park`, `owner`, `gate` = objective markers (R4: the O2 park and scarf owner, the O3 test-drive gate).
 * `errand` = the next errand stop; its icon is the errand's own (💍, 💐, 🎁), passed to `point`.
 */
export type ArrowKind = TargetKind;

const ICON: Record<ArrowKind, string> = {
  passenger: '🙋',
  destination: '🏁',
  errand: '🛍️',
  cab: '🚕',
  garage: '🔧',
  garageIdle: '🔧',
  park: '🌳',
  owner: '🧣',
  gate: '🏁',
};

interface Slot {
  el: HTMLElement;
  pointer: HTMLElement;
  iconEl: HTMLElement;
  shown: boolean;
  x: number;
  y: number;
  angle: number;
  kind: ArrowKind | null;
  icon: string;
  /** This frame's layout, written to the DOM in end() once overlaps are resolved. */
  nextX: number;
  nextY: number;
  nextAngle: number;
  nextKind: ArrowKind;
  nextIcon: string;
}

/**
 * World point (in `p`) → normalized screen x/y in `p` (the right direction even past the far plane or behind
 * the lens). Returns true if the point is in front of the camera and within its far plane.
 *
 * Phase 9 fix (O9 carpool, R2): `Vector3.project` gives ndc.z > 1 both behind the camera and past the far
 * plane. The old code took ndc.z > 1 to mean "behind" and mirrored the arrow, and since phase 8 the far plane
 * is fitted to the fog, so a drop-off far up the map got an arrow pointing down, across the harbour.
 */
export function projectForArrow(camera: THREE.Camera, p: THREE.Vector3): boolean {
  p.applyMatrix4(camera.matrixWorldInverse);
  const depth = -p.z;
  p.applyMatrix4(camera.projectionMatrix);
  // Behind the lens the perspective divide mirrors x and y; undo it so the arrow points the right way.
  if (depth <= 0) {
    p.x = -p.x;
    p.y = -p.y;
  }
  const far = camera instanceof THREE.PerspectiveCamera ? camera.far : Infinity;
  return depth > 0 && depth <= far;
}

/**
 * Edge-of-screen arrows for off-screen targets (DESIGN §5): hailing passengers, the destination,
 * the cab while on foot, and the garage (subdued, or lit and pulsing once an upgrade is affordable,
 * DESIGN §7). A fixed pool of DOM elements; each frame call begin(), point() per target, end().
 * Arrows that would overlap are nudged apart along the edge in end() (src/ui/edgeLayout.ts); each still
 * points at its own target. Writes to the DOM only when a rounded value changes.
 */
export class EdgeArrows {
  private readonly slots: Slot[] = [];
  private used = 0;
  private readonly v = new THREE.Vector3();
  private readonly rect: EdgeRect = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly perim: Float64Array;
  private readonly order: Int32Array;
  private readonly at = { x: 0, y: 0 };

  constructor(
    container: HTMLElement,
    count: number,
    private readonly camera: THREE.Camera,
    private readonly t: HudTuning,
  ) {
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'edge-arrow hidden';
      const pointer = document.createElement('div');
      pointer.className = 'edge-arrow-pointer';
      const iconEl = document.createElement('span');
      iconEl.className = 'edge-arrow-icon';
      el.append(pointer, iconEl);
      container.appendChild(el);
      this.slots.push({
        el,
        pointer,
        iconEl,
        shown: false,
        x: Number.NaN,
        y: Number.NaN,
        angle: Number.NaN,
        kind: null,
        icon: '',
        nextX: 0,
        nextY: 0,
        nextAngle: 0,
        nextKind: 'passenger',
        nextIcon: '',
      });
    }
    this.perim = new Float64Array(count);
    this.order = new Int32Array(count);
  }

  begin(): void {
    this.used = 0;
  }

  /**
   * Shows an arrow for a world point if it is off screen. `w`/`h` are the frame size in CSS px; `icon`
   * overrides the kind's icon (errands).
   */
  point(x: number, z: number, kind: ArrowKind, w: number, h: number, icon: string = ICON[kind]): void {
    const slot = this.slots[this.used];
    if (!slot) return;
    const ndc = this.v.set(x, 1, z);
    const visible = projectForArrow(this.camera, ndc);
    const f = this.t.onScreenFraction;
    if (visible && Math.abs(ndc.x) < f && Math.abs(ndc.y) < f) return;
    this.used++;
    // Screen offset from the centre (y down), pushed out to the inset rectangle along the same direction.
    let sx = ndc.x * (w / 2);
    let sy = -ndc.y * (h / 2);
    // Inset rectangle around the frame centre; top and bottom leave room for the HUD and buttons.
    const t = this.t;
    const cy = (t.edgeArrowInsetTop + (h - t.edgeArrowInsetBottom)) / 2;
    const halfW = w / 2 - t.edgeArrowInset;
    const halfH = (h - t.edgeArrowInsetBottom - t.edgeArrowInsetTop) / 2;
    sy += h / 2 - cy;
    const k = Math.min(halfW / Math.max(Math.abs(sx), 1e-3), halfH / Math.max(Math.abs(sy), 1e-3));
    slot.nextX = w / 2 + sx * k;
    slot.nextY = cy + sy * k;
    slot.nextAngle = Math.round((Math.atan2(sy, sx) * 180) / Math.PI);
    slot.nextKind = kind;
    slot.nextIcon = icon;
    const r = this.rect;
    r.left = w / 2 - halfW;
    r.right = w / 2 + halfW;
    r.top = cy - halfH;
    r.bottom = cy + halfH;
  }

  end(): void {
    const r = this.rect;
    const n = this.used;
    for (let i = 0; i < n; i++) {
      const slot = this.slots[i];
      if (slot) this.perim[i] = toPerimeter(r, slot.nextX, slot.nextY);
    }
    const perimeter = 2 * (r.right - r.left + (r.bottom - r.top));
    spreadOnPerimeter(this.perim, n, perimeter, this.t.edgeArrowSpacing, this.order);
    for (let i = 0; i < n; i++) {
      const slot = this.slots[i];
      if (!slot) continue;
      fromPerimeter(r, this.perim[i] ?? 0, this.at);
      this.write(slot, Math.round(this.at.x), Math.round(this.at.y), slot.nextAngle, slot.nextKind, slot.nextIcon);
    }
    for (let i = this.used; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot?.shown) {
        slot.shown = false;
        slot.el.classList.add('hidden');
      }
    }
  }

  private write(slot: Slot, px: number, py: number, angle: number, kind: ArrowKind, icon: string): void {
    if (!slot.shown) {
      slot.shown = true;
      slot.el.classList.remove('hidden');
    }
    if (slot.kind !== kind) {
      if (slot.kind) slot.el.classList.remove(slot.kind);
      slot.el.classList.add(kind);
      slot.kind = kind;
    }
    if (slot.icon !== icon) {
      slot.iconEl.textContent = icon;
      slot.icon = icon;
    }
    if (px !== slot.x || py !== slot.y) {
      slot.el.style.transform = `translate(${px}px, ${py}px)`;
      slot.x = px;
      slot.y = py;
    }
    if (angle !== slot.angle) {
      slot.pointer.style.transform = `rotate(${angle}deg)`;
      slot.angle = angle;
    }
  }
}
