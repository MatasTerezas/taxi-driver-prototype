import type { HudTuning } from '../config/ui';
import type { RideSystem } from '../game/rides';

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
        this.tipStart = Math.max(1, rides.tip.tip);
        this.shownFare = this.shownTip = this.shownFill = -1;
      }
    }
    if (riding) {
      const s = rides.tip;
      if (s.fare !== this.shownFare) {
        this.shownFare = s.fare;
        this.fare.textContent = `$${s.fare}`;
      }
      const tip = Math.round(s.tip);
      if (tip !== this.shownTip) {
        this.shownTip = tip;
        this.tipText.textContent = `+$${tip}`;
      }
      const fill = Math.round((s.tip / this.tipStart) * 100);
      if (fill !== this.shownFill) {
        this.shownFill = fill;
        this.tipFill.style.transform = `scaleX(${fill / 100})`;
        this.pill.classList.toggle('draining', s.elapsed > s.parTime || !s.driverAboard);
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
