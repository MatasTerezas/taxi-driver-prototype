import * as THREE from 'three';
import type { HudTuning } from '../config/ui';

/** `garage` = an upgrade is affordable (lit, pulsing); `garageIdle` = always-on, subdued (DESIGN §7). */
export type ArrowKind = 'passenger' | 'destination' | 'cab' | 'garage' | 'garageIdle';

const ICON: Record<ArrowKind, string> = { passenger: '🙋', destination: '🏁', cab: '🚕', garage: '🔧', garageIdle: '🔧' };

interface Slot {
  el: HTMLElement;
  pointer: HTMLElement;
  icon: HTMLElement;
  shown: boolean;
  x: number;
  y: number;
  angle: number;
  kind: ArrowKind | null;
}

/**
 * Edge-of-screen arrows for off-screen targets (DESIGN §5): hailing passengers, the destination,
 * the cab while on foot, and the garage (subdued, or lit and pulsing once an upgrade is affordable,
 * DESIGN §7). A fixed pool of DOM elements; each frame call begin(), point() per target, end().
 * Writes to the DOM only when a rounded value changes.
 */
export class EdgeArrows {
  private readonly slots: Slot[] = [];
  private used = 0;
  private readonly v = new THREE.Vector3();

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
      const icon = document.createElement('span');
      icon.className = 'edge-arrow-icon';
      el.append(pointer, icon);
      container.appendChild(el);
      this.slots.push({ el, pointer, icon, shown: false, x: Number.NaN, y: Number.NaN, angle: Number.NaN, kind: null });
    }
  }

  begin(): void {
    this.used = 0;
  }

  /** Shows an arrow for a world point if it is off screen. `w`/`h` are the frame size in CSS px. */
  point(x: number, z: number, kind: ArrowKind, w: number, h: number): void {
    const slot = this.slots[this.used];
    if (!slot) return;
    const ndc = this.v.set(x, 1, z).project(this.camera);
    const f = this.t.onScreenFraction;
    if (Math.abs(ndc.x) < f && Math.abs(ndc.y) < f && ndc.z < 1) return;
    this.used++;
    // Screen offset from the centre (y down), pushed out to the inset rectangle along the same direction.
    let sx = ndc.x * (w / 2);
    let sy = -ndc.y * (h / 2);
    if (ndc.z > 1) {
      // Behind the camera (can't happen with this rig, but never draw a mirrored arrow).
      sx = -sx;
      sy = -sy;
    }
    // Inset rectangle around the frame centre; top and bottom leave room for the HUD and buttons.
    const t = this.t;
    const cy = (t.edgeArrowInsetTop + (h - t.edgeArrowInsetBottom)) / 2;
    const halfW = w / 2 - t.edgeArrowInset;
    const halfH = (h - t.edgeArrowInsetBottom - t.edgeArrowInsetTop) / 2;
    sy += h / 2 - cy;
    const k = Math.min(halfW / Math.max(Math.abs(sx), 1e-3), halfH / Math.max(Math.abs(sy), 1e-3));
    const px = Math.round(w / 2 + sx * k);
    const py = Math.round(cy + sy * k);
    const angle = Math.round((Math.atan2(sy, sx) * 180) / Math.PI);

    if (!slot.shown) {
      slot.shown = true;
      slot.el.classList.remove('hidden');
    }
    if (slot.kind !== kind) {
      if (slot.kind) slot.el.classList.remove(slot.kind);
      slot.el.classList.add(kind);
      slot.icon.textContent = ICON[kind];
      slot.kind = kind;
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

  end(): void {
    for (let i = this.used; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot?.shown) {
        slot.shown = false;
        slot.el.classList.add('hidden');
      }
    }
  }
}
