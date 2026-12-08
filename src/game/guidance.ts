import { ERRANDS } from '../config/objectives';
import type { Game } from './game';

/**
 * What the edge arrows point at (DESIGN §5, R2, R4). `garage` = lit (an upgrade is affordable, or a step sends
 * the player there); `garageIdle` = subdued. `park`, `owner`, `gate` = objective markers. `errand` carries the
 * errand's own icon.
 */
export type TargetKind = 'passenger' | 'destination' | 'errand' | 'cab' | 'garage' | 'garageIdle' | 'park' | 'owner' | 'gate';

export interface GuideTarget {
  kind: TargetKind;
  x: number;
  z: number;
  /** An icon instead of the kind's own ('' = the kind's). */
  icon: string;
}

/**
 * Every on-map target the player should be able to find this frame (phase 8: one list, shared by the HUD's edge
 * arrows and the guidance test, so a step whose target has no arrow fails a test). Pure and preallocated.
 */
export class GuidanceTargets {
  readonly list: GuideTarget[] = [];
  count = 0;

  constructor(size: number) {
    for (let i = 0; i < size; i++) this.list.push({ kind: 'cab', x: 0, z: 0, icon: '' });
  }

  /** Collects this frame's targets; `garageLit` from the shop goal, the pad centre from the map. Returns the count. */
  collect(game: Game, garageLit: boolean, padX: number, padZ: number): number {
    this.count = 0;
    const r = game.rides;
    if (r.phase === 'riding') {
      // An errand stop first (the drop-off shows once they're done); a carpool points at both stops.
      const errand = r.nextErrand;
      const id = r.nextErrandId;
      const d = r.destSpot;
      const d2 = r.dest2Spot;
      if (errand && id) this.add('errand', errand.zoneX, errand.zoneZ, ERRANDS[id].icon);
      else {
        if (d) this.add('destination', d.zoneX, d.zoneZ);
        if (d2) this.add('destination', d2.zoneX, d2.zoneZ);
      }
    } else if (r.phase === 'search') {
      for (const p of r.passengers) if (p.state === 'hailing') this.add('passenger', p.x, p.z);
    }
    if (game.mode === 'foot') this.add('cab', game.car.x, game.car.z);
    for (const m of game.objectives.markers) if (m.active) this.add(m.kind, m.x, m.z);
    // Findable once the garage opens (O3, DESIGN §7 tiers; paint needs it even when everything is maxed).
    const lit = garageLit || game.objectives.wantsGarage;
    if (!game.shop.open && game.garage.access.open) this.add(lit ? 'garage' : 'garageIdle', padX, padZ);
    return this.count;
  }

  has(kind: TargetKind): boolean {
    for (let i = 0; i < this.count; i++) if (this.list[i]?.kind === kind) return true;
    return false;
  }

  private add(kind: TargetKind, x: number, z: number, icon = ''): void {
    const t = this.list[this.count];
    if (!t) return;
    t.kind = kind;
    t.x = x;
    t.z = z;
    t.icon = icon;
    this.count++;
  }
}
