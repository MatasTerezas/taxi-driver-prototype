import { FREE_ROAM_CARD, objectiveTiming } from '../config/objectives';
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
  private freeRoamCard = 0;
  /** The free-roam card waits for the last pop (the test-drive gate) to be read. */
  private freeRoamDelay = 0;

  constructor(private readonly t: typeof objectiveViewTuning) {}

  toast(text: string): void {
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

  showFreeRoamCard(): void {
    this.freeRoamDelay = objectiveTiming.doneBannerSec;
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
      if (this.freeRoamDelay <= 0) this.freeRoamCard = this.t.freeRoamCardSec;
    }
    if (this.toastTime > 0) {
      this.toastTime -= frameDt;
      if (this.toastTime <= 0) this.toastEl.classList.add('hidden');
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
        const lines = s?.kind === 'card' ? s.lines : FREE_ROAM_CARD;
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
      const key = this.doneTime > 0 ? `done:${this.doneName}` : data && data.id !== 'intro' ? data.id : '';
      if (key !== this.titleKey) {
        this.titleKey = key;
        this.title.classList.toggle('hidden', key === '');
        this.title.classList.toggle('done', this.doneTime > 0);
        this.title.textContent = this.doneTime > 0 ? `✓ ${this.doneName}` : data ? data.name : '';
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
