// How each enemy style behaves. This is the code side of ENEMY_STYLES.md, so
// change the two together. enemy-logic.js does the rest.
//
// To change a style, edit its numbers here. To add one, copy the closest match.
//
// target(t)  ranks the players. The highest becomes the focus, and hits on it count double.
// place(h)   scores a hex to end the turn on. One point is worth about 1 damage.
// lockOn     what a Lock On to the focus is worth, or 0 to never do it.
// condition  what putting a new condition on a target is worth.
// careless   true to ignore Opportunity attacks.
// disrupts   true to Disrupt as soon as someone is Locked On to it.
//
// What target(t) can use: distance, seen (no full cover in between), chance (the best
// odds to hit), locked, durability, threat, failing, and alone (hexes to its closest ally).
// What place(h) can use: walk (steps from the hex to the focus, around cover), range (the
// unit's longest range), nearest (hexes to the closest player), watchers (players who can
// see the hex), cover (partial cover there), indirect (it has Homing or Arcing), post
// (hexes from where it started), crowd (allies next to the hex), sameSide (allies on the
// same side of the focus), and behindAlly (an ally is closer to the focus).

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
};
export const DEFAULT_STYLE = 'ravager';
