import { objectiveTiming } from '../config/objectives';
import { palette } from '../config/render';
import type { objectiveViewTuning } from '../config/ui';
import type { ObjectiveRunner } from '../game/objectives';
import { el } from './hud';

/**
 * Objective HUD (R4, DESIGN §8–9): the intro title over the glide, a top banner with the objective title
 * and a short hint (icon + ≤ 4 words), the animated drag hand, toasts, world pops, the goal card and the
 * Call cab button. Writes the DOM only when something it shows changes.
 */
export class ObjectiveHud {
  private readonly banner = el('obj-banner');
  private readonly title = el('obj-title');
  private readonly hint = el('obj-hint');
  private readonly hintIcon = el('obj-hint-icon');
  private readonly hintText = el('obj-hint-text');
  private readonly hand = el('obj-hand');
  private readonly toastEl = el('obj-toast');
  private readonly popEl = el('obj-pop');
  private readonly card = el('obj-card');
  private readonly cardLines = el('obj-card-lines');
  private readonly introTitle = el('intro-title');
  private readonly confettiLayer = el('confetti');
  private confettiTime = 0;
  private endLines: readonly string[] = [];
  private endSec = 0;
  readonly callButton = el<HTMLButtonElement>('btn-call');

  private shownHint = -1;
  private bannerOn = false;
  private titleKey = '';
  private handOn = false;
  private cardOn = false;
  private glideOn = false;
  private callOn = false;
  private doneTime = 0;
  private doneName = '';
  private toastTime = 0;
  private readonly queued: string[] = [];
  private freeRoamCard = 0;
  /** The free-roam card waits for the last pop (the test-drive gate) to be read. */
  private freeRoamDelay = 0;

  constructor(private readonly t: typeof objectiveViewTuning) {}

  /** `after`: wait until the toast on screen has been read (an unlock after an objective's start toast). */
  toast(text: string, after = false): void {
    if (after && this.toastTime > 0) {
      if (this.queued.length < 3) this.queued.push(text);
      return;
    }
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('show', 'hidden');
    void this.toastEl.offsetWidth; // restart the CSS animation
    this.toastEl.classList.add('show');
    this.toastTime = this.t.toastTime;
  }

  pop(text: string, x: number, y: number): void {
    const p = this.popEl;
    p.textContent = text;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.classList.remove('show');
    void p.offsetWidth; // restart the CSS animation
    p.classList.add('show');
  }

  /** The finished objective's name flashes in the banner before the next title. */
  done(name: string): void {
    if (!name) return;
    this.doneName = name;
    this.doneTime = objectiveTiming.doneBannerSec;
  }

  /** The card after the last objective: "Shift done!", or the end-of-shift summary after the finale. */
  showFreeRoamCard(lines: readonly string[], seconds: number): void {
    this.endLines = lines;
    this.endSec = seconds;
    this.freeRoamDelay = objectiveTiming.doneBannerSec;
  }

  /** Finale confetti (DESIGN §9 O10): pieces built on first use, one CSS animation each. */
  confetti(): void {
    const layer = this.confettiLayer;
    if (layer.childElementCount === 0) {
      const colors = [palette.cabBody, palette.dropZone, palette.route, palette.checkpoint, ...palette.passengers];
      for (let i = 0; i < this.t.confettiPieces; i++) {
        const piece = document.createElement('i');
        const c = colors[i % colors.length] ?? palette.cabBody;
        piece.style.left = `${Math.random() * 100}%`;
        piece.style.background = `#${c.toString(16).padStart(6, '0')}`;
        piece.style.setProperty('--dur', `${(1.8 + Math.random() * 1.6).toFixed(2)}s`);
        piece.style.setProperty('--delay', `${(Math.random() * 0.8).toFixed(2)}s`);
        piece.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 160)}px`);
        layer.appendChild(piece);
      }
    }
    layer.classList.add('hidden');
    void layer.offsetWidth; // restart the animations
    layer.classList.remove('hidden');
    this.confettiTime = this.t.confettiSec;
  }

  closeFreeRoamCard(): void {
    this.freeRoamCard = 0;
  }

  /** The current hint grows for a beat (idle nudge, DESIGN §8). */
  nudge(): void {
    this.hint.classList.remove('nudge');
    void this.hint.offsetWidth; // restart the CSS animation
    this.hint.classList.add('nudge');
  }

  update(r: ObjectiveRunner, frameDt: number, opts: { shopOpen: boolean; moving: boolean; canCallCab: boolean }): void {
    this.doneTime = Math.max(0, this.doneTime - frameDt);
    this.freeRoamCard = Math.max(0, this.freeRoamCard - frameDt);
    if (this.freeRoamDelay > 0) {
      this.freeRoamDelay -= frameDt;
      if (this.freeRoamDelay <= 0) this.freeRoamCard = this.endSec;
    }
    if (this.confettiTime > 0) {
      this.confettiTime -= frameDt;
      if (this.confettiTime <= 0) this.confettiLayer.classList.add('hidden');
    }
    if (this.toastTime > 0) {
      this.toastTime -= frameDt;
      if (this.toastTime <= 0) {
        this.toastEl.classList.add('hidden');
        const next = this.queued.shift();
        if (next) this.toast(next);
      }
    }

    const kind = r.stepData?.kind;
    const glide = kind === 'glide';
    if (glide !== this.glideOn) {
      this.glideOn = glide;
      this.introTitle.classList.toggle('hidden', !glide);
    }

    const cardStep = kind === 'card';
    const card = cardStep || this.freeRoamCard > 0;
    if (card !== this.cardOn) {
      this.cardOn = card;
      if (card) {
        const s = r.stepData;
        const lines = s?.kind === 'card' ? s.lines : this.endLines;
        this.cardLines.replaceChildren(
          ...lines.map((l) => {
            const p = document.createElement('p');
            p.textContent = l;
            return p;
          }),
        );
      }
      this.card.classList.toggle('hidden', !card);
    }

    const data = r.current;
    const showBanner = (!!data || this.doneTime > 0) && !glide && !card && !opts.shopOpen;
    if (showBanner !== this.bannerOn) {
      this.bannerOn = showBanner;
      this.banner.classList.toggle('hidden', !showBanner);
    }
    if (showBanner) {
      // O8 shows its clock in the title, whole seconds (DESIGN §9 Rush Hour).
      const clock = r.countdown >= 0 && this.doneTime <= 0 ? Math.ceil(r.countdown) : -1;
      const key = this.doneTime > 0 ? `done:${this.doneName}` : data && data.id !== 'intro' ? `${data.id}:${clock}` : '';
      if (key !== this.titleKey) {
        this.titleKey = key;
        this.title.classList.toggle('hidden', key === '');
        this.title.classList.toggle('done', this.doneTime > 0);
        this.title.classList.toggle('clock', clock >= 0 && clock <= 10);
        const name = data ? (clock >= 0 ? `${data.name} ⏰ ${clock}s` : data.name) : '';
        this.title.textContent = this.doneTime > 0 ? `✓ ${this.doneName}` : name;
      }
    }
    if (r.hintVersion !== this.shownHint) {
      this.shownHint = r.hintVersion;
      this.hintIcon.textContent = r.hintIcon;
      this.hintText.textContent = r.hintText;
      this.hint.classList.toggle('hidden', r.hintText === '');
    }

    // The hand shows how to drag until the player does (DESIGN §8 "Drag to walk / drive").
    const hand = r.hintHand && !opts.moving && !glide && !card;
    if (hand !== this.handOn) {
      this.handOn = hand;
      this.hand.classList.toggle('hidden', !hand);
    }

    if (opts.canCallCab !== this.callOn) {
      this.callOn = opts.canCallCab;
      this.callButton.classList.toggle('hidden', !opts.canCallCab);
    }
  }
}
