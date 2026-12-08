import { TIP_RULES } from '../config/rides';
import type { HudTuning } from '../config/ui';
import type { RideSystem } from '../game/rides';

/** Pill icon per passenger tip rule (DESIGN §7 table). */
const RULE_ICON: Record<string, string> = { regular: '\u{1F3C1}', hurry: '⏱\u{FE0F}', thrill: '\u{1F60E}', careful: '\u{1F382}', vip: '\u{1F3A9}' };

interface Coin {
  el: HTMLElement;
  start: number;
  x0: number;
  y0: number;
  active: boolean;
}

/**
 * Ride HUD (R2, DESIGN §6 rewards, §7): the money counter (shown after the first fare, rolls up when
 * the coins land), the live fare/tip pill during a ride, a coin burst flying from the cab to the
 * counter, and a "+$ / TIP" pop. DOM writes only when a shown value changes.
 */
export class RideHud {
  private readonly money: HTMLElement;
  private readonly moneyValue: HTMLElement;
  private readonly pill: HTMLElement;
  private readonly fare: HTMLElement;
  private readonly tipText: HTMLElement;
  private readonly tipFill: HTMLElement;
  private readonly flag: HTMLElement;
  private readonly extra: HTMLElement;
  private shownExtra = '';
  /** Drift seconds last frame, and when they last grew (the 💨 indicator). */
  private lastDrift = 0;
  private driftSeenAt = -1;
  private shownRule = '';
  private readonly pop: HTMLElement;
  private readonly coins: Coin[] = [];

  private time = 0;
  private shownMoney = -1;
  private rollFrom = 0;
  private rollTo = 0;
  private rollStart = 0;
  private moneyVisible = false;
  private pillVisible = false;
  private shownFare = -1;
  private shownTip = -1;
  private shownFill = -1;
  private tipStart = 1;
  private coinsFlying = false;
  private rolling = false;
  private targetX = 0;
  private targetY = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly t: HudTuning,
  ) {
    this.money = el(root, 'money');
    this.moneyValue = el(root, 'money-value');
    this.pill = el(root, 'ride-pill');
    this.fare = el(root, 'ride-fare');
    this.tipText = el(root, 'ride-tip');
    this.tipFill = el(root, 'tip-fill');
    this.flag = el(root, 'ride-flag');
    this.extra = el(root, 'ride-extra');
    this.pop = el(root, 'pay-pop');
    const layer = el(root, 'coins');
    for (let i = 0; i < t.coinCount; i++) {
      const c = document.createElement('div');
      c.className = 'coin hidden';
      layer.appendChild(c);
      this.coins.push({ el: c, start: 0, x0: 0, y0: 0, active: false });
    }
  }

  /** The counter is on screen (after the first fare, or with saved progress). */
  get moneyShown(): boolean {
    return this.moneyVisible;
  }

  /** The value the counter shows right now (it rolls toward the wallet after coins land). */
  get displayedMoney(): number {
    return Math.round(this.currentRoll());
  }

  /**
   * Syncs the counter outside a payout: a purchase rolls it down at once; loading or resetting
   * progress sets it directly. `visible` false hides it again (fresh start).
   */
  setMoney(total: number, animate: boolean, visible: boolean): void {
    if (visible !== this.moneyVisible) {
      this.moneyVisible = visible;
      this.money.classList.toggle('hidden', !visible);
    }
    this.rollFrom = animate ? this.currentRoll() : total;
    this.rollTo = total;
    this.rollStart = this.time;
  }

  /** A fare was paid at screen point (x, y), CSS px in the frame. */
  payout(fare: number, tip: number, newTotal: number, x: number, y: number): void {
    if (!this.moneyVisible) {
      this.moneyVisible = true;
      this.money.classList.remove('hidden');
    }
    // Rare event: reading layout here is fine (never per frame).
    const frame = this.root.getBoundingClientRect();
    const r = this.money.getBoundingClientRect();
    this.targetX = r.left - frame.left + 18;
    this.targetY = r.top - frame.top + r.height / 2;

    this.rollFrom = this.currentRoll();
    this.rollTo = newTotal;
    this.rollStart = this.time + this.t.coinFlightTime;

    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      if (!c) continue;
      c.active = true;
      c.start = this.time + i * this.t.coinStagger;
      c.x0 = x + (Math.random() - 0.5) * 40;
      c.y0 = y + (Math.random() - 0.5) * 24;
      c.el.style.transform = `translate(${c.x0}px, ${c.y0}px) scale(0)`;
      c.el.classList.remove('hidden');
    }
    this.coinsFlying = true;

    this.pop.innerHTML = `+$${fare}${tip > 0 ? `<small>TIP +$${tip}</small>` : ''}`;
    this.pop.style.left = `${Math.round(x)}px`;
    this.pop.style.top = `${Math.round(y)}px`;
    this.pop.classList.remove('show', 'hidden');
    // Restart the CSS animation (a reflow is needed; once per payout).
    void this.pop.offsetWidth;
    this.pop.classList.add('show');
  }

  update(frameDt: number, rides: RideSystem): void {
    this.time += frameDt;

    // Money counter rolls up once the coins arrive.
    if (this.moneyVisible) {
      const v = Math.round(this.currentRoll());
      if (v !== this.shownMoney) {
        this.shownMoney = v;
        this.moneyValue.textContent = `$${v}`;
      }
      const rolling = this.time >= this.rollStart && this.time < this.rollStart + this.t.moneyRollTime;
      if (rolling !== this.rolling) {
        this.rolling = rolling;
        this.money.classList.toggle('bump', rolling);
      }
    }

    // Fare and tip pill while riding.
    const riding = rides.phase === 'riding';
    if (riding !== this.pillVisible) {
      this.pillVisible = riding;
      this.pill.classList.toggle('hidden', !riding);
      if (riding) {
        // The meter's full mark: the starting tip, or the most a growing tip (thrill, VIP) can reach.
        const rule = TIP_RULES[rides.rule];
        this.tipStart = Math.max(1, rides.tip.fare * Math.max(rule.startPct, 'maxPct' in rule ? rule.maxPct : 0));
        this.shownFare = this.shownTip = this.shownFill = -1;
        this.lastDrift = 0;
        if (rides.rule !== this.shownRule) {
          this.shownRule = rides.rule;
          this.flag.textContent = RULE_ICON[rides.rule] ?? RULE_ICON.regular ?? '';
        }
      }
    }
    if (riding) {
      const s = rides.tip;
      // Cake slices (careful), the rush-hour streak (O8), or 💨 while a drift adds to the tip (thrill, VIP).
      const mult = rides.plan.tipMult;
      // Held briefly, so it doesn't flicker on frames without a sim step (high refresh rates).
      if (s.driftSec > this.lastDrift) this.driftSeenAt = this.time;
      this.lastDrift = s.driftSec;
      const drifting = s.driftSec > 0 && this.time - this.driftSeenAt < 0.3;
      const extra =
        s.slices > 0 || s.slicesLost > 0 ? `\u{1F370}×${s.slices}` : mult > 1 ? `\u{1F525}×${mult}` : drifting ? '\u{1F4A8} +' : '';
      if (extra !== this.shownExtra) {
        const lost = extra.length > 0 && this.shownExtra.length > 0 && extra < this.shownExtra && s.slicesLost > 0;
        this.shownExtra = extra;
        this.extra.textContent = extra;
        this.extra.classList.toggle('hidden', extra === '');
        if (lost) {
          this.extra.classList.remove('hit');
          void this.extra.offsetWidth; // restart the CSS animation
          this.extra.classList.add('hit');
        }
      }
      if (s.fare !== this.shownFare) {
        this.shownFare = s.fare;
        this.fare.textContent = `$${s.fare}`;
      }
      const tip = Math.round(s.tip);
      if (tip !== this.shownTip) {
        this.shownTip = tip;
        this.tipText.textContent = `+$${tip}`;
      }
      const fill = Math.min(100, Math.round((s.tip / this.tipStart) * 100));
      if (fill !== this.shownFill) {
        this.shownFill = fill;
        this.tipFill.style.transform = `scaleX(${fill / 100})`;
        // Full through the grace; red once it drains (phase 8), or while the driver is out.
        this.pill.classList.toggle('draining', (s.drainRate > 0 && s.elapsed > s.holdTime && s.tip > 0) || !s.driverAboard);
      }
    }

    if (this.coinsFlying) this.updateCoins();
  }

  private updateCoins(): void {
    let any = false;
    const flight = this.t.coinFlightTime;
    for (const c of this.coins) {
      if (!c.active) continue;
      const k = (this.time - c.start) / flight;
      if (k < 0) {
        any = true;
        continue;
      }
      if (k >= 1) {
        c.active = false;
        c.el.classList.add('hidden');
        continue;
      }
      any = true;
      // Ease in toward the counter along a curve that first pops up.
      const e = k * k;
      const x = c.x0 + (this.targetX - c.x0) * e;
      const y = c.y0 + (this.targetY - c.y0) * e - Math.sin(k * Math.PI) * 60;
      const s = k < 0.15 ? k / 0.15 : 1 - Math.max(0, k - 0.85) / 0.3;
      c.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(2)})`;
    }
    this.coinsFlying = any;
  }

  private currentRoll(): number {
    if (this.time < this.rollStart) return this.rollFrom;
    const k = Math.min(1, (this.time - this.rollStart) / this.t.moneyRollTime);
    const e = 1 - (1 - k) * (1 - k);
    return this.rollFrom + (this.rollTo - this.rollFrom) * e;
  }
}

function el(root: HTMLElement, id: string): HTMLElement {
  const e = root.querySelector<HTMLElement>(`#${id}`);
  if (!e) throw new Error(`Missing #${id} in index.html`);
  return e;
}
