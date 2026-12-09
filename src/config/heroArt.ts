/**
 * Hero assets (phase 9, DESIGN §13, docs/ART.md): the garage, characters, landmarks and traffic cars, modelled
 * in Blender by `art/hero_build.py` into one `public/assets/hero.glb`. Each view uses its pieces when they load
 * and keeps its placeholder when they don't (DESIGN §10: an asset failure is never a stuck state).
 */

export const heroArt = {
  /** Under the site base URL. Loaded with the town kit, before the intro (one loading bar). */
  url: 'assets/hero.glb',
  /** B1 garage (`build_garage`): origin at the centre of the garage tiles, on the ground, doors facing +z. */
  garage: {
    pieces: ['Garage_Body', 'Garage_Door'] as const,
    /** Top of the bay openings, m above the slab: the roller door rolls up about it. */
    doorTop: 3.4,
    /** The rolled-up door keeps this fraction of its height (the roll under the lintel). */
    doorRolled: 0.08,
    /** Roll speed, fraction of the height per second (open/close is seen, not instant). */
    doorSpeed: 0.9,
  },
} as const;

/** Every mesh name the game may look up in hero.glb. A missing one only drops that view to its placeholder. */
export const HERO_PIECES = [...heroArt.garage.pieces] as const;

export type HeroPiece = (typeof HERO_PIECES)[number];
