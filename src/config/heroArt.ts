/**
 * Hero assets (phase 9, DESIGN §13, docs/ART.md): the garage, characters, landmarks and traffic cars, modelled
 * in Blender by `art/hero_build.py` into one `public/assets/hero.glb`. Each view uses its pieces when they load
 * and keeps its placeholder when they don't (DESIGN §10: an asset failure is never a stuck state).
 */

export const ACCESSORIES = ['topHat', 'cap', 'bun', 'bowtie', 'shades', 'camera', 'beanie', 'scarf'] as const;
export type AccessoryId = (typeof ACCESSORIES)[number];

/** A character's palette swap (the tint key of ART.md) and accessory. */
export interface CharacterLookData {
  shirt: number;
  trousers: number;
  hair: number;
  acc?: AccessoryId | undefined;
  /** Colour of a tinted accessory (the beanie; the thrill seeker's quiff). Default: the hair colour. */
  accTint?: number;
}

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
  /**
   * B2 characters (`build_characters`): one rig for the driver, passengers and the scarf owner. Pivots match
   * `CHAR` in hero_build.py (game x / y, m). Facing +z.
   */
  character: {
    pieces: ['Char_Torso', 'Char_Head', 'Char_Arm', 'Char_Leg'] as const,
    accessories: {
      topHat: 'Acc_TopHat',
      cap: 'Acc_Cap',
      bun: 'Acc_Bun',
      bowtie: 'Acc_Bowtie',
      shades: 'Acc_Shades',
      camera: 'Acc_Camera',
      beanie: 'Acc_Beanie',
      scarf: 'Acc_Scarf',
    } as const satisfies Record<AccessoryId, string>,
    shoulder: { x: 0.4, y: 1.08 },
    hip: { x: 0.15, y: 0.5 },
    /** Walk cycle: leg swing and the opposite arm swing at full stride, rad. */
    legSwing: 0.55,
    armSwing: 0.4,
    /** The arm that isn't waving hangs this far out from the body, rad. */
    armRest: 0.12,
  },
  /** Named characters (DESIGN §7 table, R4 story). Hex colours from the ART.md palette. */
  looks: {
    driver: { shirt: 0x4a7bd6, trousers: 0x3a3a48, hair: 0x6b4a3a, acc: 'cap' },
    owner: { shirt: 0x8a6ad6, trousers: 0x5a5a68, hair: 0xc77d4a },
    /** O4 groom (the "hurry" rider): navy suit, bow tie, flower. */
    hurry: { shirt: 0x34466e, trousers: 0x2b3450, hair: 0x3a2a22, acc: 'bowtie' },
    /** O5 thrill seeker: pink jacket, shades, a blond quiff. */
    thrill: { shirt: 0xff5fa2, trousers: 0x4a4e6b, hair: 0xf2c94c, acc: 'shades' },
    /** O6 grandma: lilac cardigan, grey bun, glasses, shawl. */
    careful: { shirt: 0xb9a3e3, trousers: 0x8a7fb0, hair: 0xd9d6cf, acc: 'bun' },
    photographer: { shirt: 0x2f8f83, trousers: 0x5c6170, hair: 0x6b4a3a, acc: 'camera' },
    /** O10 VIP: black suit, top hat with a red band, silver hair. */
    vip: { shirt: 0x2b2b33, trousers: 0x2b2b33, hair: 0xb0b0b8, acc: 'topHat' },
  } as const satisfies Record<string, CharacterLookData>,
  /** Regulars and carpool friends: a swap from these per passenger (`look` in [0, 1)); shirts = palette.passengers. */
  crowd: {
    trousers: [0x3a4a6b, 0x5a5a68, 0x8a6448, 0x4a7bd6, 0x2f8f83],
    hair: [0x6b4a3a, 0x2b2b35, 0xc77d4a, 0xe9c46a, 0xb0b0b8, 0x8a4a3a],
    beanie: [0xf4a261, 0x3fb59a, 0xe86a92, 0x4aa3df, 0xffd166],
    /** One regular in this many wears a beanie; carpool friends always do (they read as a pair). */
    beanieEvery: 3,
  },
} as const;

const C = heroArt.character;

/** Every mesh name the game may look up in hero.glb. A missing one only drops that view to its placeholder. */
export const HERO_PIECES = [...heroArt.garage.pieces, ...C.pieces, ...Object.values(C.accessories)] as const;

export type HeroPiece = (typeof HERO_PIECES)[number];
