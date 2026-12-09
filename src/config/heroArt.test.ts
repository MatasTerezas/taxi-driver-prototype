import { describe, expect, it } from 'vitest';
import { ACCESSORIES, HERO_PIECES, heroArt } from './heroArt';
import { OBJECTIVES } from './objectives';

describe('hero art data (phase 9)', () => {
  it('names every hero piece once', () => {
    expect(new Set(HERO_PIECES).size).toBe(HERO_PIECES.length);
  });

  it('gives every named story passenger its own look (regulars and friends come from the crowd swaps)', () => {
    const looks = heroArt.looks as Record<string, unknown>;
    for (const o of OBJECTIVES) {
      const kind = o.ride?.passenger;
      if (kind && kind !== 'regular' && kind !== 'friends') expect(looks[kind], `${o.id} ${kind}`).toBeDefined();
    }
  });

  it('has a mesh for every accessory a look wears', () => {
    for (const look of Object.values(heroArt.looks)) {
      const acc = 'acc' in look ? look.acc : undefined;
      if (acc) expect(ACCESSORIES).toContain(acc);
    }
    for (const id of ACCESSORIES) expect(HERO_PIECES).toContain(heroArt.character.accessories[id]);
  });
});
