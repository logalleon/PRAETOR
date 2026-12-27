// How each enemy style behaves. This is the code side of ENEMY_STYLES.md, so
// change the two together. enemy-logic.ts does the rest.
//
// To change a style, edit its numbers here. To add one, copy the closest match.

/** What a style can use to rank a player. */
export interface TargetFacts {
  distance: number;
  /** Hexes from where this unit started the fight. */
  fromPost: number;
  /** No full cover in between. */
  seen: boolean;
  /** The best odds to hit, from 0 to 1. */
  chance: number;
  locked: boolean;
  durability: number;
  threat: number;
  failing: boolean;
  /** Hexes to its closest ally. */
  alone: number;
}

/** What a style can use to score a hex. The focus is the player it wants most. */
export interface PlaceFacts {
  /** Steps from the hex to the focus, around full cover. */
  walk: number;
  /** The unit's longest range. */
  range: number;
  /** It has a Homing or Arcing weapon. */
  indirect: boolean;
  /** Hexes to the closest player. */
  nearest: number;
  /** How many players can see the hex. */
  watchers: number;
  /** Partial cover from the focus. */
  cover: boolean;
  /** Hexes from where it started the fight. */
  post: number;
  /** Allies next to the hex. */
  crowd: number;
  /** Allies on the same side of the focus. */
  sameSide: number;
  /** An ally is closer to the focus. */
  behindAlly: boolean;
}

export interface Style {
  name: string;
  /** Ranks the players. The highest becomes the focus, and hits on it count double. */
  target: (t: TargetFacts) => number;
  /** Scores a hex to end the turn on. One point is worth about 1 damage. */
  place: (h: PlaceFacts) => number;
  /** What a Lock On to the focus is worth, or 0 to never do it. */
  lockOn: number;
  /** What putting a new condition on a target is worth. */
  condition: number;
  /** Ignores Opportunity attacks. */
  careless?: boolean;
  /** Disrupts as soon as someone is Locked On to it. */
  disrupts?: boolean;
}

export const STYLES = {
  ravager: {
    name: 'Ravager',
    target: (t) => (t.seen ? 100 : 0) - t.distance,
    place: (h) => -Math.max(0, h.walk - 1),
    lockOn: 0,
    condition: 1,
    careless: true,
  },
  launcher: {
    name: 'Launcher',
    target: (t) => 100 * t.chance + (t.locked ? 10 : 0) - t.distance / 10,
    place: (h) => -Math.max(0, h.walk - h.range) - 0.4 * Math.max(0, h.range - h.walk) - (h.nearest <= 3 ? 4 : 0) + (h.indirect && !h.watchers ? 2 : 0),
    lockOn: 5,
    condition: 1,
  },
  sentinel: {
    name: 'Sentinel',
    target: (t) => -t.fromPost,
    place: (h) => (h.post > 2 ? -10 * h.post : -0.5 * h.post) + (h.cover ? 2 : 0),
    lockOn: 0.5,
    condition: 1,
  },
  swarm: {
    name: 'Swarm',
    target: (t) => -t.durability,
    place: (h) => -0.5 * Math.max(0, h.walk - 2) - 2 * h.crowd - 0.5 * h.sameSide,
    lockOn: 0,
    condition: 1,
  },
  hunter: {
    name: 'Hunter',
    target: (t) => (t.failing ? 100 : 0) + t.alone - t.distance / 10,
    place: (h) => -0.6 * Math.max(0, h.walk - h.range + 1) - 1.5 * h.watchers + (h.cover ? 1 : 0),
    lockOn: 0,
    condition: 1,
  },
  disruptor: {
    name: 'Disruptor',
    target: (t) => 10 * t.threat - t.distance / 10,
    place: (h) => -Math.max(0, h.walk - h.range) - 0.4 * Math.max(0, h.range - h.walk) + (h.behindAlly ? 1 : 0),
    lockOn: 0,
    condition: 6,
    disrupts: true,
  },
} satisfies Record<string, Style>;
export const DEFAULT_STYLE = 'ravager';
