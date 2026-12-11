import type { ErrandId } from './objectives';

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
  /**
   * B3 landmarks (`build_landmarks`). Errand stops are picked per ride from the kerb spots (DESIGN §9), so the
   * stop dresses up when it becomes the next errand: a striped awning on the facade in the shop's colour and a
   * big icon prop on the sidewalk beside the zone. Static landmarks (bakery, park, harbour) are merged into one
   * draw call. Positions in tiles (col/row, fractions allowed) like PLACES; yaw turns the model's front (+z).
   */
  landmarks: {
    awning: 'Shop_Awning',
    errands: {
      jeweller: { prop: 'Prop_Ring', tint: 0x4aa3df },
      florist: { prop: 'Prop_Flowers', tint: 0x3fb59a },
      giftShop: { prop: 'Prop_Gift', tint: 0xe86a92 },
      balloons: { prop: 'Prop_Balloons', tint: 0xffd166 },
      photoStop: { prop: 'Prop_Camera', tint: 0x9b6ad6 },
      skateShop: { prop: 'Prop_Skate', tint: 0xff5fa2 },
      iceCream: { prop: 'Prop_IceCream', tint: 0xf4a261 },
      lensShop: { prop: 'Prop_Telescope', tint: 0x4aa3df },
      candles: { prop: 'Prop_Candle', tint: 0xe8577e },
      pizza: { prop: 'Prop_Pizza', tint: 0xe0533d },
    } as const satisfies Record<ErrandId, { prop: string; tint: number }>,
    /** From the passenger spot (mid-sidewalk) back to the facade the awning hangs on, m. */
    awningBack: 0.65,
    /**
     * The prop stands this far along the kerb from the spot, m: clear of the errand sign, which floats over the
     * zone and hides the sidewalk right behind it from the camera (headless shots, phase 9).
     */
    propSide: 3.8,
    propScale: 1.6,
    /**
     * Phase 10 (A2): a stop on the south side of a road has its facade behind its own house (the camera looks
     * north), so its prop goes on the roof ridge: this much bigger, and sunk this far into the ridge, m.
     */
    roofPropScale: 2.4,
    roofSink: 0.3,
    /** Pop-in when a stop becomes the next errand, s. */
    popTime: 0.35,
    /** The intro drop-off (PLACES.introDest) is the bakery, for good. */
    bakery: { col: 21, row: 9.4, tint: 0xf4a261, prop: 'Prop_Bread' },
    /** Park features on the park's north-west tile (its kit dressing is skipped there). */
    park: [
      { piece: 'Park_Fountain', col: 2, row: 2, yaw: 0 },
      { piece: 'Park_Bench', col: 2, row: 2.29, yaw: Math.PI },
      { piece: 'Park_Bench', col: 2.29, row: 2, yaw: -Math.PI / 2 },
      { piece: 'Park_Bench', col: 1.71, row: 2, yaw: Math.PI / 2 },
    ],
    /** Harbour (the water row south of the seafront road): piers with a boat and crates, lamps and bollards. */
    harbour: {
      piers: [6, 19],
      /** Boat beside each pier: offset east of it and out into the water, m; hull tint. */
      boatX: 3.3,
      boatZ: 5,
      /** Waterline: the hull's tinted sides show above the water box. */
      boatY: 0.2,
      boatTints: [0xe0533d, 0x4aa3df],
      lamps: [3, 9.5, 13, 16, 22.5],
      /** Along the quay: lamps and bollards stand this far from the road edge, m (quay 0.9 m deep). */
      quayInset: 0.45,
    },
  },
  /**
   * B4 traffic cars (`build_cars`): 1.9 m wide like the collision circle (config/traffic.ts radius 1.15), bodies
   * in the tint key, so each car takes a pastel from palette.traffic and the yellow cab stays the hero.
   */
  cars: ['Car_Hatch', 'Car_Sedan', 'Car_Van'] as const,
} as const;

const C = heroArt.character;
const LM = heroArt.landmarks;

/** Every mesh name the game may look up in hero.glb. A missing one only drops that view to its placeholder. */
export const HERO_PIECES = [
  ...heroArt.garage.pieces,
  ...C.pieces,
  ...Object.values(C.accessories),
  LM.awning,
  ...Object.values(LM.errands).map((e) => e.prop),
  LM.bakery.prop,
  'Park_Fountain',
  'Park_Bench',
  'Harbour_Pier',
  'Harbour_Boat',
  'Harbour_Crates',
  'Harbour_Lamp',
  'Harbour_Bollard',
  ...heroArt.cars,
] as const;

export type HeroPiece = (typeof HERO_PIECES)[number];
