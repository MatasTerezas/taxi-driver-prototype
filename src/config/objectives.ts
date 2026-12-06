import type { TipRuleId } from './rides';
import type { UpgradeId } from './shop';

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
  /** Objectives with a floor must take at least this long on their fastest path (tested, not waited). */
  floorSec: 30,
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
   * O3 test-drive gate (was "speed trap"): across the east edge road, mid-block between the row-4 and row-7
   * crossings, at the end of a 110 m straight north from the garage. Park → gate → garage → gate takes
   * ≥ 30 s even with the best cab the money and the coupon can buy by then (objectives.test.ts, phase 6;
   * it was at col 22, row 11, too close once a garage stop in O2 counts).
   */
  speedGate: { col: 25, row: 5.5 },
  /** O7 photographer: the kerb just east of the garage pad, so the showcase starts as the shop closes. */
  photographer: { col: 16.7, row: 17 },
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

/** How the ride picks its destination (DESIGN §9 "ride sizing"). */
export type DestRule =
  /** A fixed place (intro). */
  | { kind: 'place'; place: PlaceId }
  /**
   * A route sized in seconds at the cab's *current* top speed (v1.0): the driven route is at least
   * `fastestSec` × top speed (up to `routeSlack` longer), so even a flat-out run at any upgrade level takes
   * `fastestSec` and the objective keeps its length. Checkpoints fill in when no single drop-off is that far,
   * unless `direct`. `farFromParkMeters` keeps the drop-off this far by road from the park (O2's floor).
   */
  | {
      kind: 'duration';
      fastestSec: number;
      direct?: boolean;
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

export type StepData =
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
   * Buy at the garage. O3: any upgrade level, `coupon` grants the free one when the step starts. O7: `paint`
   * counts too, and `couponIfBroke` grants a free level only if nothing is affordable (never a dead end).
   */
  | { kind: 'buy'; coupon: boolean; couponIfBroke?: boolean; paint?: boolean; fallback: UpgradeId; hints: StepHints }
  /** A card that auto-advances (a tap skips). */
  | { kind: 'card'; seconds: number; lines: readonly string[] };

export type StepKind = StepData['kind'];

/** Soft help at `assistSec` (DESIGN §9 table). */
export type AssistId =
  | 'passengerNear'
  | 'ownerWalks'
  | 'highlightShop'
  | 'introHelp'
  /** O4, O10: the route drops its remaining checkpoints (the straight way to the drop-off); O10 also grows the zone. */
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
  /** Upgrade levels a player can have at most while doing it (floor and ride-length checks). */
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
const LV0 = { engine: 0, turbo: 0, tires: 0 } as const;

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
      // No checkpoints in the first open ride; it ends in the harbour quarter, across town from the park.
      dest: { kind: 'duration', fastestSec: 20, direct: true, farFromParkMeters: 330 },
    },
    // The intro pays ~$21 and Lv1 costs $25 (objectives.test.ts locks it): O1 is driven at Lv0.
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
    // O1's fare lands as O2 starts (≤ ~$57 in all): a garage stop on the way could buy Engine Lv2.
    maxLevels: { engine: 2, turbo: 2, tires: 2 },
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
    // ≤ ~$72 by now plus the coupon's free level: Lv3 of any one upgrade at most (objectives.test.ts).
    maxLevels: { engine: 3, turbo: 3, tires: 3 },
    // "Speed trap" read like police and a fine to a casual audience (phase 6): it's a friendly test drive.
    startToast: '\u{1F3C1} Time for a test drive!',
    steps: [
      { kind: 'gate', record: true, beatFrac: 0, hints: { drive: { icon: '\u{1F3C1}', text: 'Through the test gate' }, foot: backToCab } },
      { kind: 'buy', coupon: true, fallback: 'engine', hints: { drive: { icon: '\u{1F381}', text: 'Free upgrade!' }, foot: backToCab } },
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
    hailing: 2,
    ride: { passenger: 'hurry', tipRule: 'hurry', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 30 } },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
    startToast: '\u{1F48D} Late for a wedding!',
    bonus: 5,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F48D}', text: 'Find the groom' },
          boarding: { icon: '\u{1F48D}', text: 'Hop in!' },
          riding: { icon: '⏱', text: 'Hurry! Cut corners' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O5',
    name: 'Thrill Seeker',
    teaches: 'Drifting and the drift boost; the Brake/handbrake button (one-time hint)',
    targetSec: 55,
    rangeSec: [45, 70],
    assist: 'brakeHint',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 2,
    ride: { passenger: 'thrill', tipRule: 'thrill', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 29 } },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
    startToast: '\u{1F60E} A thrill seeker!',
    bonus: 5,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F60E}', text: 'Find the thrill seeker' },
          boarding: { icon: '\u{1F60E}', text: 'Hop in!' },
          // The one-time introduction of the Brake button (DESIGN §9 O5): only this ride shows it.
          riding: { icon: '\u{1F6DE}', text: 'Hold BRAKE to drift' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O6',
    name: 'Handle With Care',
    teaches: 'Smooth driving: bumps, hard brakes and swerves cost cake slices (tip); light traffic',
    targetSec: 60,
    rangeSec: [45, 75],
    assist: 'protectCargo',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 2,
    ride: { passenger: 'careful', tipRule: 'careful', pickupSec: [5, 9], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 26 } },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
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
    teaches: 'Spending choice (an upgrade or a paint), then a showcase drive to the seafront',
    targetSec: 40,
    rangeSec: [30, 50],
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
      // A short drive to a photo spot on the seafront, grown so the whole objective takes ≥ 30 s flat out.
      dest: { kind: 'duration', fastestSec: 12, endNear: 'seafront', fillToSec: 31 },
    },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
    startToast: '\u{1F3A8} Make it yours!',
    traffic: 6,
    steps: [
      {
        kind: 'buy',
        coupon: false,
        couponIfBroke: true,
        paint: true,
        fallback: 'engine',
        hints: { drive: { icon: '\u{1F3A8}', text: 'Treat your cab' }, foot: backToCab },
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
    hailing: 3,
    ride: { passenger: 'regular', tipRule: 'regular', pickupSec: [1.5, 4], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 7 } },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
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
    targetSec: 75,
    rangeSec: [60, 90],
    assist: 'nearerStop',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 2,
    ride: { passenger: 'friends', tipRule: 'regular', pickupSec: [8, 14], spawnMin: 0, spawnMax: 0, dest: { kind: 'duration', fastestSec: 26, stops: 2 } },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
    startToast: '\u{1F46F} Two friends, two stops',
    bonus: 10,
    traffic: 6,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F46F}', text: 'Find the friends' },
          boarding: { icon: '\u{1F46F}', text: 'Hop in!' },
          riding: { icon: '\u{1F9ED}', text: 'Pick your order' },
          foot: backToCab,
        },
      },
    ],
  },
  {
    id: 'O10',
    name: 'The Big Fare',
    teaches: 'Mastery: a VIP across town to the harbour at sunset (speed, drift and care)',
    targetSec: 75,
    rangeSec: [60, 90],
    assist: 'shortRoute',
    assistAt: null,
    end: 'dropHere',
    floor: true,
    hailing: 1,
    ride: {
      passenger: 'vip',
      tipRule: 'vip',
      pickupSec: [6, 12],
      spawnMin: 0,
      spawnMax: 0,
      dest: { kind: 'duration', fastestSec: 38, endNear: 'seafront' },
    },
    maxLevels: { engine: 5, turbo: 5, tires: 5 },
    startToast: '\u{1F3A9} The Big Fare!',
    bonus: 20,
    traffic: 6,
    finale: true,
    steps: [
      {
        kind: 'ride',
        hints: {
          drive: { icon: '\u{1F3A9}', text: 'Find the VIP' },
          boarding: { icon: '\u{1F3A9}', text: 'Hop in!' },
          riding: { icon: '\u{1F305}', text: 'To the harbour!' },
          foot: backToCab,
        },
      },
    ],
  },
];

/** Shown when the last built objective is done: the town stays open (DESIGN §9 free roam). */
export const FREE_ROAM_CARD: readonly string[] = ['Shift done!', 'The town is yours.', 'Keep earning.'];
