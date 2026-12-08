import type { CarTuning } from '../config/car';
import { PAINTS, UPGRADE_IDS, UPGRADE_MAX_LEVEL, UPGRADES, type ShopTuning, type UpgradeId } from '../config/shop';
import type { Garage } from '../game/garage';
import { maxLevel } from '../game/garage';
import { describeUpgrade } from '../game/upgradeEffects';

const PIPS_ON = '●'.repeat(UPGRADE_MAX_LEVEL);
const PIPS_OFF = '○'.repeat(UPGRADE_MAX_LEVEL);

/** 'engine' | 'turbo' | 'tires' | 'paint:<id>' */
export type ShopItem = string;

export type MenuKey = 'next' | 'prev' | 'confirm' | number;

interface Row {
  item: ShopItem;
  el: HTMLElement;
  buy: HTMLButtonElement;
  newTag: HTMLElement;
  level?: HTMLElement;
  headline?: HTMLElement;
  detail?: HTMLElement;
}

/**
 * Garage shop panel (DESIGN §4 Shop, §7). Not modal: it covers the top half only, so the stick still
 * works below it and driving off closes it. Touches on the panel never reach the stick (it listens on
 * the canvas only). Rebuilt text only on open, purchase or a money change, never per frame.
 */
export class ShopPanel {
  private readonly root: HTMLElement;
  private readonly money: HTMLElement;
  private readonly keysHint: HTMLElement;
  private readonly rows: Row[] = [];
  private readonly paintNewTag: HTMLElement;
  private readonly paintLock: HTMLElement;
  private readonly lockNote: HTMLElement;
  private readonly scratchA: CarTuning;
  private readonly scratchB: CarTuning;
  private shown = false;
  private focus = 0;
  private shownMoney = -1;
  private shownAccess = -1;
  private newItem: ShopItem | null = null;
  private newLeft = 0;

  constructor(
    container: HTMLElement,
    private readonly garage: Garage,
    private readonly baseCar: CarTuning,
    private readonly t: ShopTuning,
    private readonly onBuy: (item: ShopItem) => void,
    private readonly onClose: () => void,
  ) {
    this.scratchA = { ...baseCar };
    this.scratchB = { ...baseCar };
    this.root = div('shop hidden');
    this.root.id = 'shop';
    const head = div('shop-head');
    const title = div('shop-title');
    title.textContent = '\u{1F527} Garage';
    this.money = div('shop-money');
    const close = button('shop-close', '✕');
    close.setAttribute('aria-label', 'Close shop');
    close.addEventListener('click', () => this.onClose());
    head.append(title, this.money, close);
    this.root.append(head);

    for (const id of UPGRADE_IDS) this.rows.push(this.upgradeRow(id));

    const paintRow = div('shop-row paint');
    const icon = div('shop-icon');
    icon.textContent = '\u{1F3A8}';
    const info = div('shop-info');
    const name = div('shop-name');
    name.textContent = 'Paint ';
    this.paintNewTag = span('new-tag hidden', 'NEW!');
    this.paintLock = span('shop-lock hidden', '\u{1F512} Soon');
    name.append(this.paintNewTag, this.paintLock);
    const swatches = div('swatches');
    for (const p of PAINTS) {
      const sw = button('swatch', '');
      sw.style.setProperty('--swatch', `#${p.color.toString(16).padStart(6, '0')}`);
      sw.setAttribute('aria-label', p.name);
      const item = `paint:${p.id}`;
      sw.addEventListener('click', () => this.onBuy(item));
      this.rows.push({ item, el: sw, buy: sw, newTag: this.paintNewTag });
      swatches.append(sw);
    }
    info.append(name, swatches);
    paintRow.append(icon, info);
    this.root.append(paintRow);

    // Level tiers (DESIGN §7): one line says why a row is locked, instead of a word on every button.
    this.lockNote = div('shop-lock-note hidden');
    this.lockNote.textContent = '\u{1F512} More unlocks as you drive';
    this.root.append(this.lockNote);

    this.keysHint = div('shop-keys hidden');
    this.keysHint.textContent = 'Tab select · Enter buy · Esc close';
    this.root.append(this.keysHint);

    // Belt and braces: nothing on the panel may start the stick or scroll the page.
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    container.appendChild(this.root);
  }

  get isOpen(): boolean {
    return this.shown;
  }

  setOpen(open: boolean, money: number, keyboard: boolean): void {
    if (open === this.shown) return;
    this.shown = open;
    this.root.classList.toggle('hidden', !open);
    if (!open) {
      this.newItem = null;
      return;
    }
    this.keysHint.classList.toggle('hidden', !keyboard);
    // Start the keyboard focus on the cheapest next upgrade.
    let best = 0;
    let bestPrice = Infinity;
    for (let i = 0; i < UPGRADE_IDS.length; i++) {
      const p = this.garage.nextPrice(UPGRADE_IDS[i] as UpgradeId);
      if (p >= 0 && p < bestPrice) {
        bestPrice = p;
        best = i;
      }
    }
    this.focus = best;
    this.refresh(money);
  }

  /** A purchase landed: tag the changed stat. */
  markNew(item: ShopItem): void {
    this.newItem = item;
    this.newLeft = this.t.newTagTime;
  }

  /** Per frame while open: only touches the DOM when money, what is on sale or the tag changes. */
  update(frameDt: number, money: number): void {
    if (!this.shown) return;
    if (this.newItem && (this.newLeft -= frameDt) <= 0) {
      this.newItem = null;
      this.refresh(money);
    } else if (money !== this.shownMoney || this.accessStamp() !== this.shownAccess) {
      this.refresh(money);
    }
  }

  /**
   * One number for what the garage sells now (open, paint, the free-upgrade lock, the caps): a step can change it
   * while the panel is open (O3 phase 8: the free upgrade taken, the other Lv1s go on sale). No allocation.
   */
  private accessStamp(): number {
    const a = this.garage.access;
    let k = (a.open ? 1 : 0) + (a.paint ? 2 : 0) + (a.only ? 4 * (UPGRADE_IDS.indexOf(a.only) + 1) : 0);
    for (const id of UPGRADE_IDS) k = k * 8 + a.caps[id];
    return k;
  }

  key(k: MenuKey): void {
    const n = this.rows.length;
    if (k === 'next') this.focus = (this.focus + 1) % n;
    else if (k === 'prev') this.focus = (this.focus + n - 1) % n;
    else if (k === 'confirm') {
      const row = this.rows[this.focus];
      if (row) this.onBuy(row.item);
      return;
    } else if (k >= 1 && k <= n) this.focus = k - 1;
    this.keysHint.classList.remove('hidden');
    this.paintFocus();
  }

  /** Brief red shake on a row the player can't afford. */
  deny(item: ShopItem): void {
    const row = this.rows.find((r) => r.item === item);
    if (!row) return;
    const target = row.el.classList.contains('swatch') ? row.el : row.buy;
    target.classList.remove('deny');
    void target.offsetWidth;
    target.classList.add('deny');
  }

  refresh(money: number): void {
    this.shownMoney = money;
    this.shownAccess = this.accessStamp();
    this.money.textContent = `$${money}`;
    const levels = this.garage.state.levels;
    let locked = false;
    let paintLocked = false;
    for (const row of this.rows) {
      const isNew = this.newItem === row.item;
      if (row.item.startsWith('paint:')) {
        const id = row.item.slice(6);
        const p = PAINTS.find((x) => x.id === id);
        const offer = this.garage.paintOffer(id, money);
        paintLocked ||= offer === 'locked';
        row.el.className = `swatch ${offer}`;
        row.el.textContent =
          offer === 'equipped' ? '✓' : offer === 'owned' ? '' : offer === 'locked' ? '\u{1F512}' : offer === 'free' ? 'FREE' : p ? `$${this.garage.paintPrice(p)}` : '';
        continue;
      }
      const id = row.item as UpgradeId;
      const lv = levels[id];
      const offer = this.garage.upgradeOffer(id, money);
      locked ||= offer === 'locked';
      const text = describeUpgrade(id, this.baseCar, levels, this.scratchA, this.scratchB);
      // Pips show progress out of 5 at a glance; the buy button says what the next one costs.
      if (row.level) row.level.textContent = PIPS_ON.slice(0, lv) + PIPS_OFF.slice(0, maxLevel(id) - lv) + (offer === 'max' ? ' MAX' : '');
      if (row.headline) row.headline.textContent = text.headline;
      if (row.detail) row.detail.textContent = text.detail;
      row.newTag.classList.toggle('hidden', !isNew);
      row.buy.className = `shop-buy ${offer}`;
      const price = this.garage.nextPrice(id);
      row.buy.textContent = offer === 'max' ? 'MAX' : offer === 'locked' ? '\u{1F512}' : offer === 'free' ? 'FREE' : `$${price}`;
      row.buy.disabled = offer === 'max' || offer === 'locked';
    }
    this.paintLock.classList.toggle('hidden', !paintLocked);
    this.lockNote.classList.toggle('hidden', !locked && !paintLocked);
    this.paintNewTag.classList.toggle('hidden', !(this.newItem?.startsWith('paint:') ?? false));
    this.paintFocus();
  }

  private paintFocus(): void {
    for (let i = 0; i < this.rows.length; i++) {
      const row = this.rows[i];
      if (!row) continue;
      row.el.classList.toggle('kb-focus', i === this.focus && !this.keysHint.classList.contains('hidden'));
    }
  }

  private upgradeRow(id: UpgradeId): Row {
    const data = UPGRADES[id];
    const el = div('shop-row');
    const icon = div('shop-icon');
    icon.textContent = data.icon;
    const info = div('shop-info');
    const name = div('shop-name');
    name.textContent = `${data.name} `;
    const level = span('shop-level', '');
    const newTag = span('new-tag hidden', 'NEW!');
    name.append(level, newTag);
    const headline = div('shop-headline');
    const detail = div('shop-detail');
    info.append(name, headline, detail);
    const buy = button('shop-buy', '');
    buy.addEventListener('click', () => this.onBuy(id));
    el.append(icon, info, buy);
    this.root.append(el);
    return { item: id, el, buy, newTag, level, headline, detail };
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}

function span(cls: string, text: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

function button(cls: string, text: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = cls;
  b.type = 'button';
  // Never focusable: Enter/Space are game keys, and a focused button would also "click" on them.
  b.tabIndex = -1;
  b.textContent = text;
  return b;
}
