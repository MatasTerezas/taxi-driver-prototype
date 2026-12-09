/**
 * Renderer, lighting and palette (DESIGN §12–13). The same sun direction, hemisphere colours
 * and fog are to be mirrored in the Blender preview scene, so assets are judged under the
 * light they ship with.
 */
export const renderTuning = {
  /** Pixel ratio cap (DESIGN §12). */
  maxPixelRatio: 1.5,
  /** Drop to pixel ratio 1 if the average frame is slower than this for `lowTierHoldSeconds`. */
  lowTierFrameMs: 18,
  lowTierHoldSeconds: 2,
  antialias: true,
  /**
   * Camera near plane = focus distance × this (≥ `nearMin`, m). The closest thing ever in view is a ~15 m
   * roof at the bottom edge, ~0.5× the focus distance away at the 55° pitch, so 0.3 keeps a margin.
   */
  nearFrac: 0.3,
  nearMin: 1,
  /** Far plane this far past the fog's full point, m (everything beyond is fog colour anyway). */
  farBeyondFog: 20,
};

export const lighting = {
  /** Sun direction: the vector pointing from the ground toward the sun (normalised in code). */
  sunDirection: { x: -0.45, y: 1, z: 0.35 },
  sunColor: 0xfff1d6,
  sunIntensity: 2.1,
  hemiSky: 0xcfe8ff,
  hemiGround: 0xb59f86,
  hemiIntensity: 1.25,
  fogColor: 0xbfe3ee,
  /**
   * Fog starts this far beyond the focus point and is full this far beyond it, m. Relative to the
   * camera distance, because the width-fitted camera moves between ~50 and ~100 m away.
   */
  fogStartBeyondFocus: 25,
  fogEndBeyondFocus: 110,
  background: 0xbfe3ee,
  /** O10 finale and the free roam after it (DESIGN §9): golden-hour light, eased in by the runner. */
  sunset: {
    sunColor: 0xffc48f,
    sunIntensity: 2.0,
    hemiSky: 0xe9dcf0,
    hemiGround: 0xb89a8a,
    hemiIntensity: 1.2,
    fogColor: 0xf5b48f,
    background: 0xf5b48f,
  },
};

/** Greybox palette: warm pastels, one source of truth until the palette texture lands. */
export const palette = {
  asphalt: 0x5c6170,
  laneMark: 0xf3efe2,
  sidewalk: 0xd9d2c4,
  /** Plaza paving (phase 9): drivable, so asphalt-like and lighter than the road, never sidewalk beige. */
  plaza: 0x6c7080,
  /** Harbour quay coping and edge kerbs (phase 9): where the road meets water or the tree belt. */
  quay: 0xb9b2a6,
  grass: 0x9dcf7a,
  parkGrass: 0x8cc96b,
  hedge: 0x5e9e4c,
  treeTrunk: 0x8a6448,
  treeCrown: 0x6fb35a,
  water: 0x6cc3d9,
  garagePad: 0xf2b632,
  garage: 0xe07b54,
  buildings: [0xf4c7a1, 0xf6e2b3, 0xc9e2d0, 0xbcd6ee, 0xf2b8b8, 0xe8d3f0, 0xfbe0c4],
  /**
   * Kit house roofs (phase 8), one per house. Muted, mid saturation and clear of the gameplay signals (cab
   * yellow, route cyan, drop-off green, errand orange), so those stay the brightest things on screen.
   */
  roofs: [0xd98c8c, 0xc98466, 0x7f9cc7, 0xa890cf, 0x6fa6a0, 0xb88a6e, 0xc7a27c],
  cabBody: 0xffc83a,
  cabCabin: 0xfff3c4,
  cabTrim: 0x3a3a48,
  cabSign: 0xff6b4a,
  player: 0x4a7bd6,
  playerHead: 0xf5d0b0,
  shadow: 0x1d2030,
  ring: 0xffe066,
  tireMark: 0x2a2b33,
  smoke: 0xf4f4f4,
  /** Passenger outfits (placeholder capsules); picked per passenger. */
  passengers: [0xe86a92, 0x3fb59a, 0x9b6ad6, 0xf08a3c, 0x4aa3df],
  /** Passenger types (DESIGN §7 table): a fixed outfit each; regulars and friends pick from `passengers`. */
  passengerKinds: { hurry: 0x34466e, thrill: 0xff5fa2, careful: 0xb9a3e3, photographer: 0x2f8f83, vip: 0x2b2b33 } as Record<string, number>,
  vipHat: 0x1d1d22,
  /** Traffic placeholder cars (pastel, so the yellow cab stays the hero) and their roofs. */
  traffic: [0x8ecae6, 0xf4a261, 0xa8dadc, 0xe9c46a, 0xcdb4db, 0x90be6d],
  trafficRoof: 0xf4f1ea,
  /** O6 cake box. */
  cakeBox: 0xffd6e5,
  cakeRibbon: 0xe8577e,
  passengerHead: 0xf2c9a8,
  hailBubble: 0xffffff,
  hailText: 0xe0533d,
  pickupRing: 0xffffff,
  pickupRingActive: 0xffe066,
  route: 0x39d7ff,
  dropZone: 0x5be37d,
  /** Errand stops (DESIGN §9 v1.2): warm, unlike the green drop-off. */
  errand: 0xffb347,
  /** Objectives (R4): intro coin trail, the O2 scarf owner, the O3 test-drive gate. */
  coin: 0xf6c032,
  ownerCoat: 0x8a6ad6,
  scarf: 0xe8483b,
  gatePost: 0xf3efe2,
  gateStripe: 0xff6b4a,
  gatePassed: 0x5be37d,
};
