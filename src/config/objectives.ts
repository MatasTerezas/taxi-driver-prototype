import type { TipRuleId } from './rides';
import type { GarageAccessLevel, UpgradeId } from './shop';

/**
 * Intro and objectives as data (R4, DESIGN §8–9, §11). The runner in src/game/objectives.ts only knows the
 * step kinds below; names, hints, timings, passengers, places and rules all live here, so retuning an
 * objective after a timing run means editing this file.
 *
 * Places are in tile coordinates (col, row; fractions allowed; row 0 = north), so they follow the map.
 */

/** Shared timing rules (DESIGN §9 timing safety), in seconds of active play. */
export const objectiveTiming = {
  /** Soft assist for objectives that have one. */
  assistSec: 75,
  /** Graceful end: the objective completes on its own, never a fail. */
  endSec: 90,
  /**
   * Objectives with a floor must take a competent player at least this long (tested, not waited): the fastest
   * possible run × `competentFactor`. Phase 7 (user): sized for a realistic good player, not the perfect bot.
   */
  floorSec: 30,
  competentFactor: 1.3,
  /** A step's hint pulses again after this long without progress or input (DESIGN §8 idle hints). */
  hintNudgeSec: 5,
  /** The "objective complete" tick shows this long before the next objective's title. */
  doneBannerSec: 1.4,
  /** Hint text is at most this many words (DESIGN §8: no walls of text). */
  hintMaxWords: 4,
};

export type ObjectiveTiming = typeof objectiveTiming;

/** Named points on the map, tile coordinates. The park and the garage pad come from the map itself. */
export const PLACES = {
  /** Intro passenger: north sidewalk of the cab's street, ~65 m ahead (east) of the spawn. */
  introPassenger: { col: 18, row: 15.4 },
  /** Intro drop-off ("the bakery"): two turns, ~90 m by road from the pickup. */
  introDest: { col: 21, row: 9.4 },
  /**
   * Scarf owner (O2): the middle of the car-free park in the north-west corner, ~25 m on foot from any kerb.
   * O1 ends across town by the harbour, so O2's 30 s floor holds (objectives.test.ts).
   */
  scarfOwner: { col: 4, row: 4 },
  /**
   * O3 test-drive gate (was "speed trap"): one street east of the garage's own, mid-block between the row-1
   * and row-4 crossings, at the end of a straight north (165 m from the garage's row-19 street), so the upgraded pass
   * has room to show its speed. Phase 7: the garage opens at O3, so the first pass is at Lv0 and the second at
   * Lv1 at most. Phase 10: col 19 (was 16) moves ~9 s of play here from O5/O6 (fast bot 48 s, was 39);
   * park → gate → garage → gate is ~34 s flat out (objectives.test.ts). Col 22 made it 54 s, the top of the range.
   */
  speedGate: { col: 19, row: 2.5 },
  /**
   * O7 photographer: the kerb just east of the garage pad, so the showcase starts as the shop closes. Phase 9:
   * the pad moved south of the garage (row 18), so the garage's open bay faces the camera.
   */
  photographer: { col: 16.7, row: 18 },
} as const;

export type PlaceId = keyof typeof PLACES;

/** Areas a ride can be made to end in (tile rectangles, inclusive): drop-offs on their road tiles only. */
export const AREAS = {
  /** The harbour road along the water (O7 photo spot, O10 finale). */
  seafront: { col0: 1, col1: 25, row0: 25, row1: 25 },
} as const;

export type AreaId = keyof typeof AREAS;

/** The intro's coin trail: a gentle drift toward the passenger's kerb lane (tile coords). */
export const INTRO_COINS: readonly { col: number; row: number }[] = [
  { col: 12.6, row: 16 },
  { col: 13.6, row: 15.9 },
  { col: 14.6, row: 15.8 },
  { col: 15.6, row: 15.75 },
  { col: 16.5, row: 15.75 },
];

/** Coin pickup radius around the cab centre, m, and what each coin pays, $. */
export const introCoinTuning = { radius: 2.4, value: 1 };

/** The speed gate: a line across the road, half its width, m. */
export const gateTuning = { halfWidth: 5.5 };

export interface Hint {
  icon: string;
  /** At most `hintMaxWords` words (tested). `{best}` is replaced by the recorded gate speed. */
  text: string;
  /** Shows the animated drag hand (intro). */
  hand?: boolean;
}

/**
 * Which hint a step shows depends on what the player is doing, so one step can say "Drive to the park",
 * then "Tap EXIT", then "Bring the scarf". First match wins: foot, riding, boarding, near, drive.
 */
export interface StepHints {
  foot?: Hint;
  riding?: Hint;
  boarding?: Hint;
  /** Driving within the step's `near` radius of its target. */
  near?: Hint;
  drive?: Hint;
}

/**
 * Errand stops (DESIGN §9 v1.2, phase 7): where a ride needs more length than one drop-off gives, the
 * passenger asks for a real, labelled stop on the way, with a reason, instead of an anonymous flag to drive
 * through. The cab stops in the zone as at a drop-off; the final destination shows once the errands are done.
 * The kerb is picked per ride anywhere in town, so names and hints must fit any street (tested, phase 11).
 */
export interface ErrandData {
  /** Beacon sign and edge arrow. */
  icon: string;
  name: string;
  /** Toast when the passenger boards (the reason). */
  ask: string;
  /** Riding hint until the stop is made. */
  hint: Hint;
  /** Toast at the stop. */
  done: string;
}

export const ERRANDS = {
  jeweller: {
    icon: '\u{1F48D}',
    name: 'Jeweller',
    ask: '\u{1F48D} The rings! Quick stop at the jeweller',
    hint: { icon: '\u{1F48D}', text: 'Stop at the jeweller' },
    done: '\u{1F48D} Got the rings! To the wedding',
  },
  florist: {
    icon: '\u{1F490}',
    name: 'Florist',
    ask: '\u{1F490} Flowers first: stop at the florist',
    hint: { icon: '\u{1F490}', text: 'Stop at the florist' },
    done: '\u{1F490} Lovely flowers!',
  },
  giftShop: {
    icon: '\u{1F381}',
    name: 'Gift shop',
    ask: '\u{1F381} And a gift, please!',
    hint: { icon: '\u{1F381}', text: 'Stop at gift shop' },
    done: '\u{1F381} Gift wrapped! To the harbour',
  },
  balloons: {
    icon: '\u{1F388}',
    name: 'Balloons',
    ask: '\u{1F388} Balloons for the party! Gently...',
    hint: { icon: '\u{1F388}', text: 'Stop for balloons, gently' },
    done: '\u{1F388} Party ready! Now home, gently',
  },
  photoStop: {
    icon: '\u{1F4F8}',
    name: 'Photo spot',
    ask: '\u{1F4F8} New paint! A photo stop first',
    hint: { icon: '\u{1F4F8}', text: 'Stop at photo spot' },
    done: '\u{1F4F8} Click! Now a longer lens',
  },
  // Phase 9 (run length, meaningful): each new stop is a story beat and one more stop-and-launch to practise.
  skateShop: {
    icon: '\u{1F6F9}',
    name: 'Skate shop',
    ask: '\u{1F6F9} New board! Then ice cream. Drift!',
    hint: { icon: '\u{1F6F9}', text: 'Drift to skate shop' },
    done: '\u{1F6F9} Sick board! Ice cream next',
  },
  iceCream: {
    icon: '\u{1F366}',
    name: 'Ice cream',
    ask: '\u{1F366} Ice cream stop!',
    hint: { icon: '\u{1F366}', text: 'Drift for ice cream' },
    done: '\u{1F366} Yum! Now drift me home',
  },
  // Phase 11: was a "Lookout" (a sea view), usually blocks from the water. A shop fits any street.
  lensShop: {
    icon: '\u{1F52D}',
    name: 'Lens shop',
    ask: '\u{1F52D} A longer lens, please!',
    hint: { icon: '\u{1F52D}', text: 'Stop at lens shop' },
    done: '\u{1F52D} Great zoom! Now by the sea',
  },
  candles: {
    icon: '\u{1F56F}\u{FE0F}',
    name: 'Candles',
    ask: '\u{1F56F}\u{FE0F} Candles for the cake! Gently...',
    hint: { icon: '\u{1F56F}\u{FE0F}', text: 'Stop for candles, gently' },
    done: '\u{1F56F}\u{FE0F} Got the candles!',
  },
  pizza: {
    icon: '\u{1F355}',
    name: 'Pizza',
    ask: '\u{1F355} Pizza first, then drop us off!',
    hint: { icon: '\u{1F355}', text: 'Stop for pizza' },
    done: '\u{1F355} Pizza! Now you pick the order',
  },
} as const satisfies Record<string, ErrandData>;

export type ErrandId = keyof typeof ERRANDS;

/** How the ride picks its destination (DESIGN §9 "ride sizing"). */
export type DestRule =
  /** A fixed place (intro). */
  | { kind: 'place'; place: PlaceId }
  /**
   * A route sized in seconds at the cab's *current* top speed (v1.0): the driven route is at least
   * `fastestSec` × top speed (up to `routeSlack` longer), so even a flat-out run at any upgrade level takes
   * `fastestSec` and the objective keeps its length (the level tiers keep that inside the town). Without
   * `errands` the ride is direct and only pickups with a long-enough direct route spawn; with them the route
   * is split into legs through those labelled stops. `farFromParkMeters` keeps the drop-off this far by road
   * from the park (O1).
   */
  | {
      kind: 'duration';
      fastestSec: number;
      errands?: readonly ErrandId[];
      farFromParkMeters?: number;
      /** Drop-offs in one ride (carpool: 2, any order); `fastestSec` covers the shorter order. Default 1. */
      stops?: number;
      /** The ride ends on this area's road (O7 photo spot, O10 harbour). */
      endNear?: AreaId;
      /**
       * Grow the ride so the objective's fastest run reaches this many seconds: the route is sized at boarding
       * to max(`fastestSec`, `fillToSec` − seconds already spent). O7's floor holds wherever the shop stop was.
       */
      fillToSec?: number;
    };

/** Passenger types (DESIGN §7 table); each has its own look and tip rule. */
export type PassengerKind = 'regular' | 'hurry' | 'thrill' | 'careful' | 'friends' | 'photographer' | 'vip';

export interface RideRule {
  passenger: PassengerKind;
  tipRule: TipRuleId;
  /** Scripted pickup spot (intro). Without it, the free-roam hailing pool is the search. */
  spawnAt?: PlaceId;
  /**
   * Hailing passengers spawn [min, max] seconds away by road at the cab's current top speed (the search is
   * sized like the ride). Without it they spawn `spawnMin`–`spawnMax` m away in a straight line.
   */
  pickupSec?: readonly [number, number];
  spawnMin: number;
  spawnMax: number;
  dest: DestRule;
}

/** What every step may carry. */
export interface StepBase {
  /**
   * The garage while this step runs, instead of the objective's `garage` (O3, phase 8: closed for the first
   * test-drive pass, so nothing can be bought before the free upgrade).
   */
  garage?: GarageAccessLevel;
}

export type StepData = StepBase &
  (
  /** Intro camera glide over the town; input locked; a tap skips. */
  | { kind: 'glide'; seconds: number }
  /** Get into the cab (walk + ring). */
  | { kind: 'enterCab'; hints: StepHints }
  /** Intro: drive along the coin trail until close to the waiting passenger. */
  | { kind: 'coins'; untilNear: PlaceId; nearRadius: number; hints: StepHints }
  /** Deliver one ride. `chain`: keep delivering until the objective's buzzer (O8). */
  | { kind: 'ride'; chain?: boolean; hints: StepHints }
  /** O2: walk to the scarf owner. `near` = driving this close to the park counts as "there". */
  | { kind: 'reachOwner'; near: number; reachRadius: number; reward: number; hints: StepHints }
  /** O3: pass the speed gate. `record` stores the speed; `beatFrac` needs that fraction of top speed. */
  | { kind: 'gate'; record: boolean; beatFrac: number; hints: StepHints }
  /**
   * Buy at the garage. O3 (`item: 'upgrade'`, phase 8): `coupon` names the free upgrade (its next level); while
   * it waits the garage sells nothing else, and `couponToast` opens the step (`{upgrade}` = its name). If that
   * upgrade is already at the tier cap (an old save), the first one below it is free instead; if none is, the
   * step is already done. The graceful end installs it. O7 (`item: 'paint'`): a new colour (or switching to
   * one already owned); `freeIfBroke` makes the next colour free when the player can't afford one, so the step
   * is never a dead end.
   */
  | { kind: 'buy'; item: 'upgrade' | 'paint'; coupon: UpgradeId | null; couponToast?: string; freeIfBroke?: boolean; hints: StepHints }
  /** A card that auto-advances (a tap skips). */
  | { kind: 'card'; seconds: number; lines: readonly string[] }
  );

export type StepKind = StepData['kind'];

/** Soft help at `assistSec` (DESIGN §9 table). */
export type AssistId =
  | 'passengerNear'
  | 'ownerWalks'
  | 'highlightShop'
  | 'introHelp'
  /** O4, O10: the remaining errands are skipped ("done by phone"), the route runs to the drop-off; the zone grows. */
  | 'shortRoute'
  /** O5: the handbrake hint comes back. */
  | 'brakeHint'
  /** O6: the cake stops losing slices; the drop-off zone grows. */
  | 'protectCargo'
  /** O8: "Last call!", a passenger right next to the cab. */
  | 'lastCall'
  /** O9: the route line picks the nearer stop. */
  | 'nearerStop';
/** What the graceful end at `endSec` does (DESIGN §9). `buzzer` = O8's normal end; `maybeLater` = O7. */
export type EndId = 'dropHere' | 'ownerTakes' | 'freeUpgrade' | 'buzzer' | 'maybeLater';

/** O8 Rush Hour: the score attack's rules (DESIGN §9). */
export interface RushRule {
  /** Earnings goal for the full bonus, $; the bonus scales with progress toward it and never fails. */
  goal: number;
  bonusMax: number;
  /** Each on-time delivery raises the tip multiplier by this, up to `streakMax`; a late one resets it. */
  streakStep: number;
  streakMax: number;
}

export interface ObjectiveData {
  id: 'intro' | 'O1' | 'O2' | 'O3' | 'O4' | 'O5' | 'O6' | 'O7' | 'O8' | 'O9' | 'O10';
  name: string;
  /** What it teaches (shown in the debug table, used in docs). */
  teaches: string;
  /** Target active duration, s, and the accepted range (DESIGN §9). */
  targetSec: number;
  rangeSec: readonly [number, number];
  assist: AssistId | null;
  /** Seconds into the objective for the assist; null = `objectiveTiming.assistSec`. */
  assistAt: number | null;
  end: EndId | null;
  /** Needs the 30 s floor (checked by objectives.test.ts from the map and tuning). */
  floor: boolean;
  /** Free-roam hailing passengers kept in town during the objective. */
  hailing: number;
  ride: RideRule | null;
  /** What the garage sells while it runs (DESIGN §7 tiers): closed before O3, paint from O7. */
  garage: GarageAccessLevel;
  /**
   * The level cap per upgrade while it runs (DESIGN §7 tiers, phase 7): the shop sells nothing above it, so
   * this is also the best cab a player can have here (floor and ride-length checks). Caps never go down.
   */
  maxLevels: Record<UpgradeId, number>;
  /** Shown once as a toast when the objective starts. */
  startToast: string | null;
  /** Paid into the wallet when the objective completes, $ (DESIGN §7: counts toward the price pacing). */
  bonus?: number;
  /** Most paid rides the objective can contain (pacing bound); default 1 when it has a ride. */
  ridesMax?: number;
  /** Traffic cars in town while it runs (O6 on); free roam keeps the last value. Default 0. */
  traffic?: number;
  /** Rush hour rules (O8). */
  rush?: RushRule;
  /** The finale (O10): sunset light, confetti, the end-of-shift summary. */
  finale?: boolean;
  steps: readonly StepData[];
}

const backToCab: Hint = { icon: '\u{1F695}', text: 'Back to the cab' };
/**
 * Level tiers (DESIGN §7, phase 8): Lv1 from O3, Lv2 from O5, Lv3 (and paint) from O7, Lv4 from O9, Lv5 after
 * O10 (post-game). The story reaches Lv4 on every upgrade (money checked by the story bot, bot.test.ts).
 */
const LV0 = { engine: 0, turbo: 0, tires: 0 } as const;
const LV1 = { engine: 1, turbo: 1, tires: 1 } as const;
const LV2 = { engine: 2, turbo: 2, tires: 2 } as const;
const LV3 = { engine: 3, turbo: 3, tires: 3 } as const;
const LV4 = { engine: 4, turbo: 4, tires: 4 } as const;

/** The sequence: intro, then O1–O10 (DESIGN §8–9). After the last one the town is free roam. */
export const OBJECTIVES: readonly ObjectiveData[] = [
  {
    id: 'intro',
    name: 'Welcome',
    teaches: 'Joystick, enter the cab (R1), stop to pick up, route, drop-off, cash and tips (R2)',
    targetSec: 45,
    // Brief: first input ≤ 15 s, whole intro ≤ 60 s. No floor: a quick intro is a good intro.
    rangeSec: [0, 60],
    // DESIGN §8 60 s guard: from ~45 s a stalled beat gets help; there is no forced end (idle is logged).
    assist: 'introHelp',
    assistAt: 45,
    end: null,
    floor: false,
    hailing: 0,
    ride: { passenger: 'regular', tipRule: 'regular', spawnAt: 'introPassenger', spawnMin: 0, spawnMax: 0, dest: { kind: 'place', place: 'introDest' } },
    garage: 'closed',
    maxLevels: LV0,
    startToast: null,
    steps: [
      { kind: 'glide', seconds: 2.8 },
      { kind: 'enterCab', hints: { foot: { icon: '\u{1F446}', text: 'Drag to walk', hand: true } } },
      {
        kind: 'coins',
        untilNear: 'introPassenger',
        nearRadius: 26,
        hints: { drive: { icon: '\u{1F446}', text: 'Drag to drive', hand: true }, foot: backToCab },
      },
      {
        kind: 'ride',
        hints: {
          drive: { icon: '✋', text: 'Let go to stop' },
          boarding: { icon: '\u{1F64B}', text: 'Hop in!' },
          riding: { icon: '\u{1F3C1}', text: 'Follow the arrows' },
          foot: backToCab,
        },
      },
      { kind: 'card', seconds: 3, lines: ['Earn fares.', 'Earn tips.', 'Upgrade your cab.'] },
    ],
  },
  {
    id: 'O1',
    name: 'Find a Fare',
    teaches: 'Searching: hail icons, edge arrows, choosing a passenger',
    targetSec: 45,
    rangeSec: [35, 60],
    assist: 'passengerNear',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 3,
    ride: {
      passenger: 'regular',
      tipRule: 'regular',
      // Searching is the lesson (edge arrows, three choices), so the fares wait a real drive away. With the
      // ride below, every choice takes ≥ 30 s flat out (objectives.test.ts), ~40 s for a first-timer.
      pickupSec: [9, 16],
      spawnMin: 0,
      spawnMax: 0,
      // A direct ride (no errands) to the harbour quarter, across town from the park.
      dest: { kind: 'duration', fastestSec: 20, farFromParkMeters: 330 },
    },
    // The garage opens at O3 (phase 7): O1 is driven at Lv0.
    garage: 'closed',
    maxLevels: LV0,
    startToast: null,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F64B}', text: 'Find a passenger' },
          boarding: { icon: '\u{1F64B}', text: 'Hop in!' },
          riding: { icon: '\u{1F3C1}', text: 'Drop them off' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O2',
    name: 'Lost & Found',
    teaches: 'Exit when stopped, walking, getting back in (R1)',
    targetSec: 40,
    rangeSec: [30, 50],
    assist: 'ownerWalks',
    assistAt: null,
    end: 'ownerTakes',
    floor: true,
    hailing: 0,
    ride: null,
    garage: 'closed',
    maxLevels: LV0,
    startToast: '\u{1F9E3} A scarf was left behind!',
    steps: [
      {
        kind: 'reachOwner',
        near: 14,
        // Generous: walking up to her is the point, not lining up exactly (the 30 s floor counts it).
        reachRadius: 3,
        reward: 15,
        hints: {
          drive: { icon: '\u{1F333}', text: 'Drive to the park' },
          near: { icon: '\u{1F6AA}', text: 'Stop, tap EXIT' },
          foot: { icon: '\u{1F9E3}', text: 'Bring the scarf' },
        },
      },
      { kind: 'enterCab', hints: { foot: backToCab } },
    ],
  },
  {
    id: 'O3',
    name: 'First Upgrade',
    teaches: 'Spending: drive to the garage, buy an upgrade, feel the difference at the test-drive gate',
    targetSec: 45,
    rangeSec: [35, 55],
    assist: 'highlightShop',
    assistAt: null,
    end: 'freeUpgrade',
    floor: true,
    hailing: 0,
    ride: null,
    // Phase 8 order: the first test-drive pass with the garage closed (the baseline), then the garage opens
    // with one free Engine level (nothing else on sale until it is taken), then beat the baseline. After the
    // free one, money buys the other Lv1s.
    garage: 'upgrades',
    maxLevels: LV1,
    // "Speed trap" read like police and a fine to a casual audience (phase 6): it's a friendly test drive.
    startToast: '\u{1F3C1} Time for a test drive!',
    steps: [
      { kind: 'gate', garage: 'closed', record: true, beatFrac: 0, hints: { drive: { icon: '\u{1F3C1}', text: 'Through the test gate' }, foot: backToCab } },
      {
        kind: 'buy',
        item: 'upgrade',
        coupon: 'engine',
        couponToast: '\u{1F381} Garage open! Free {upgrade} upgrade',
        hints: { drive: { icon: '\u{1F381}', text: 'Get your free upgrade' }, foot: backToCab },
      },
      { kind: 'gate', record: false, beatFrac: 0.8, hints: { drive: { icon: '\u{1F3C1}', text: 'Beat {best} km/h' }, foot: backToCab } },
    ],
  },
  {
    id: 'O4',
    name: 'Late for the Wedding',
    teaches: 'Tips = speed: a draining tip meter, par time, shortcuts',
    targetSec: 60,
    rangeSec: [45, 75],
    assist: 'shortRoute',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    // Named passengers wait alone (phase 7): only O1 and free roam offer a choice.
    hailing: 1,
    // The groom forgot the rings: a labelled stop at the jeweller, then the church.
    ride: { passenger: 'hurry', tipRule: 'hurry', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 30, errands: ['jeweller'] } },
    garage: 'upgrades',
    maxLevels: LV1,
    startToast: '\u{1F48D} Late for a wedding!',
    bonus: 5,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F48D}', text: 'Find the groom' },
          boarding: { icon: '\u{1F48D}', text: 'Hop in!' },
          riding: { icon: '⏱\u{FE0F}', text: 'Hurry! Cut corners' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O5',
    name: 'Thrill Seeker',
    teaches: 'Drifting and the drift boost; the Brake/handbrake button (one-time hint)',
    // Phase 10: the user's phone run took 80.8 s (drifting costs a player more than the bot), so the ride is
    // shorter: fast bot 48 s, ~68 s for that player.
    targetSec: 62,
    rangeSec: [45, 75],
    assist: 'brakeHint',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 1,
    // Phase 9: two stops on the way (skate shop, ice cream): three legs of corners to drift through and two more
    // launches, so the drift lesson gets more practice (31 s, was 29 s direct; one stop led back at Lv2). Phase 10: 24 s.
    ride: { passenger: 'thrill', tipRule: 'thrill', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 24, errands: ['skateShop', 'iceCream'] } },
    garage: 'upgrades',
    maxLevels: LV2,
    startToast: '\u{1F60E} A thrill seeker!',
    bonus: 5,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F60E}', text: 'Find the thrill seeker' },
          boarding: { icon: '\u{1F60E}', text: 'Hop in!' },
          // The one-time introduction of the Brake button (DESIGN §9 O5): only this ride shows it.
          riding: { icon: '\u{1F4A8}', text: 'Hold BRAKE to drift' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O6',
    name: 'Handle With Care',
    teaches: 'Smooth driving: bumps, hard brakes and swerves cost cake slices (tip); light traffic',
    targetSec: 62,
    rangeSec: [45, 75],
    assist: 'protectCargo',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 1,
    // Labelled stops on the way to the party: a stop with a cake aboard is the lesson (brake gently). Phase 8:
    // balloons, 26 s. Phase 9: candles too, 31 s (three legs fit at Lv2 leading on; one stop at 27+ doubled back).
    // Phase 10: 26 s (the user's phone run took 76.3 s; fast bot now 52 s, ~68 s for that player).
    ride: { passenger: 'careful', tipRule: 'careful', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 26, errands: ['candles', 'balloons'] } },
    garage: 'upgrades',
    maxLevels: LV2,
    startToast: '\u{1F382} Grandma has a cake!',
    bonus: 5,
    traffic: 6,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F475}', text: 'Find grandma' },
          boarding: { icon: '\u{1F382}', text: 'Hop in!' },
          riding: { icon: '\u{1F382}', text: 'Gently! Cake aboard' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O7',
    name: 'Make It Yours',
    teaches: 'Self-expression: paint unlocks, repaint the cab, then a showcase drive to the seafront',
    targetSec: 58,
    rangeSec: [40, 70],
    assist: 'highlightShop',
    assistAt: null,
    end: 'maybeLater',
    floor: true,
    hailing: 0,
    ride: {
      passenger: 'photographer',
      tipRule: 'regular',
      spawnAt: 'photographer',
      spawnMin: 0,
      spawnMax: 0,
      // A photo stop for the new paint, then the seafront; grown so the whole objective takes a competent
      // player ≥ 30 s wherever the shop stop was (phase 7: a labelled stop instead of checkpoints).
      // fillToSec 33 (phase 9, was 25): a second stop (the lens shop); with two stops the showcase grows
      // without doubling back (one stop at 26+ did). Phase 10: 35 (37 doubled back on one seed, 71 s fast).
      dest: { kind: 'duration', fastestSec: 12, errands: ['photoStop', 'lensShop'], endNear: 'seafront', fillToSec: 35 },
    },
    garage: 'all',
    maxLevels: LV3,
    // The unlock toast after it says what is new at the garage ("Lv3 upgrades + paint!"): this one sets the scene.
    startToast: '\u{1F3A8} Time for a new look!',
    traffic: 6,
    steps: [
      {
        kind: 'buy',
        item: 'paint',
        coupon: null,
        freeIfBroke: true,
        hints: { drive: { icon: '\u{1F3A8}', text: 'Repaint your cab' }, foot: backToCab },
      },
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F4F8}', text: 'Pick up the photographer' },
          boarding: { icon: '\u{1F4F8}', text: 'Hop in!' },
          riding: { icon: '\u{1F4F8}', text: 'Photo by the sea' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O8',
    name: 'Rush Hour',
    teaches: 'Loop efficiency: chain short fares; on-time drops grow a tip streak',
    targetSec: 90,
    rangeSec: [85, 91],
    assist: 'lastCall',
    assistAt: 80,
    end: 'buzzer',
    // Fixed length: the buzzer ends it at 90 s (DESIGN §9), so it needs no floor.
    floor: false,
    hailing: 1,
    ride: { passenger: 'regular', tipRule: 'regular', pickupSec: [1.5, 4], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 7 } },
    garage: 'all',
    maxLevels: LV3,
    startToast: '⏰ Rush hour! 90 seconds',
    ridesMax: 8,
    rush: { goal: 100, bonusMax: 30, streakStep: 0.5, streakMax: 3 },
    traffic: 6,
    steps: [
      {
        kind: 'ride',
        chain: true,
        hints: {
          drive: { icon: '⏰', text: 'Grab the next fare' },
          boarding: { icon: '⏰', text: 'Hop in!' },
          riding: { icon: '⏰', text: 'Quick, drop off!' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O9',
    name: 'Carpool',
    teaches: 'Multi-stop routing: two friends, two stops, you pick the order',
    targetSec: 60,
    rangeSec: [45, 75],
    assist: 'nearerStop',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    // One pair of friends waiting together at one spot (phase 7).
    hailing: 1,
    // 22 s (phase 8, was 24): with Lv4 on sale from O9, a 24 s carpool no longer fits the town from every pickup.
    // Phase 9: a pizza stop first (guided), then both drop-offs in the player's order; the errand leg lets the
    // route grow without doubling back (24 s, was 22 s direct).
    ride: { passenger: 'friends', tipRule: 'regular', pickupSec: [8, 13], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 24, stops: 2, errands: ['pizza'] } },
    garage: 'all',
    maxLevels: LV4,
    startToast: '\u{1F91D} Two friends, two stops',
    bonus: 10,
    traffic: 6,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F91D}', text: 'Find the friends' },
          boarding: { icon: '\u{1F91D}', text: 'Hop in!' },
          riding: { icon: '\u{1F9ED}', text: 'Pick your order' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O10',
    name: 'The Big Fare',
    teaches: 'Mastery: a VIP with two errands, then the harbour at sunset (speed and drift style)',
    targetSec: 70,
    // Phase 8 (user): 45–90 s, still inside the brief; the phone run's 59.96 s was a good finale, not a short one.
    rangeSec: [45, 90],
    assist: 'shortRoute',
    assistAt: 65,
    end: 'dropHere',
    floor: true,
    hailing: 1,
    ride: {
      passenger: 'vip',
      tipRule: 'vip',
      pickupSec: [5, 10],
      spawnMin: 0,
      spawnMax: 0,
      // Two labelled stops for the VIP (florist, gift shop), then the harbour.
      // 31 s (phase 8, was 28): the whole game stays over 10 minutes after the routing fix (O4 no longer 90 s).
      // 29 s (phase 9): with the garage row swap the three legs can loop the whole town; at 31 s a 60%-stick
      // driver hit the 90 s end on every seed.
      dest: { kind: 'duration', fastestSec: 29, errands: ['florist', 'giftShop'], endNear: 'seafront' },
    },
    garage: 'all',
    maxLevels: LV4,
    // The VIP rule in one line (phase 7: no cake slices here, that is O6's rule): quick, and drifts add style.
    startToast: '\u{1F3A9} VIP! Be quick, drift in style',
    // Phase 9: $20 → $12; the longer phase 9 rides pay more, and Lv5 stays a post-game goal (garage.test.ts pacing).
    bonus: 12,
    traffic: 6,
    finale: true,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F3A9}', text: 'Find the VIP' },
          boarding: { icon: '\u{1F3A9}', text: 'Hop in!' },
          riding: { icon: '\u{1F4A8}', text: 'Drift for big tips' },
          foot: backToCab,
        },
      },
    ],
  },
];

/** Shown when the last built objective is done: the town stays open (DESIGN §9 free roam). */
export const FREE_ROAM_CARD: readonly string[] = ['Shift done!', 'The town is yours.', 'Keep earning.'];
