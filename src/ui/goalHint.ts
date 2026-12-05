import type { UpgradeGoal } from '../game/garage';
import { levelLabel } from '../game/upgradeEffects';

/**
 * "Something to strive for" (DESIGN §7): a small top-right pill with progress toward the next
 * upgrade ("$34 / $60 Engine Lv1"); it turns into a pulsing "ready" pill once it is affordable.
 * DOM writes only when the shown text, fill or state changes.
 */
export class GoalHint {
  private shown = false;
  private text = '';
  private fill = -1;
  private ready = false;
  private lastMoney = -1;
  private lastPrice = -2;
  private lastLevel = -1;
  private lastId: string | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly label: HTMLElement,
    private readonly bar: HTMLElement,
  ) {}

  update(visible: boolean, goal: UpgradeGoal, money: number): void {
    const show = visible && goal.id !== null;
    if (show !== this.shown) {
      this.shown = show;
      this.root.classList.toggle('hidden', !show);
    }
    if (!show || goal.id === null) return;
    // Text and fill only change with these inputs: skip the string building otherwise (runs per frame).
    if (money === this.lastMoney && goal.price === this.lastPrice && goal.level === this.lastLevel && goal.id === this.lastId) return;
    this.lastMoney = money;
    this.lastPrice = goal.price;
    this.lastLevel = goal.level;
    this.lastId = goal.id;
    const name = levelLabel(goal.id, goal.level);
    const text = goal.price === 0 ? `FREE ${name}` : goal.affordable ? `${name} ready!` : `$${money} / $${goal.price}  ${name}`;
    if (text !== this.text) {
      this.text = text;
      this.label.textContent = text;
    }
    const fill = goal.price <= 0 ? 100 : Math.min(100, Math.floor((money / goal.price) * 100));
    if (fill !== this.fill) {
      this.fill = fill;
      this.bar.style.transform = `scaleX(${fill / 100})`;
    }
    if (goal.affordable !== this.ready) {
      this.ready = goal.affordable;
      this.root.classList.toggle('ready', goal.affordable);
    }
  }
}
