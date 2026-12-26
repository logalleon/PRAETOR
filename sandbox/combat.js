// PRAETOR combat rules. Pure functions: no DOM, no files.
//
// A battle is plain JSON. act(battle, action) returns a new battle and never
// changes the old one, so undo is just keeping the old one. The dice are part
// of the battle, which makes a fight repeatable from its seed. A person, or
// later the enemy logic, plays by choosing actions.

import { assemble } from './engine.js';
import { distance, fromCell, key, onMap, reachable, straightLines } from './hex.js';

export const COMBAT_RULES = { moveAfterAttack: false, overboostEvery: 3 };
const RESISTS = { Kinetic: 'armor', Heat: 'heatRes', Explosive: 'explosiveRes', Electric: 'electricRes' };
const STAT_NAMES = {
  durability: 'Durability', movement: 'Movement', evasion: 'Evasion',
  armor: 'Armor', heatRes: 'Heat Res', explosiveRes: 'Explosive Res', electricRes: 'Electric Res',
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 'es'}`;

// ---------------------------------------------------------------- reading a battle

export const findUnit = (battle, id) => battle.units.find((u) => u.id === id);
export const alive = (unit) => unit.durability > 0;
export const actingGroup = (battle) => (battle.phase === 'fight' ? battle.groups.find((g) => g.id === battle.order[battle.turn]) : null);
export const unitsIn = (battle, group) => battle.units.filter((u) => u.group === group.id);
const occupied = (battle, except) => new Set(battle.units.filter((u) => alive(u) && u.id !== except.id).map((u) => key(u.hex)));

/** What an enemy still needs before it can fight. Empty when it is ready. Threat may stay undecided. */
export function missingStats(enemy) {
  const missing = Object.keys(STAT_NAMES).filter((k) => enemy[k] === null || enemy[k] === undefined).map((k) => STAT_NAMES[k]);
  for (const w of enemy.attacks) {
    if (!w.damage.length) missing.push(`${w.name} damage`);
    if (w.range === null) missing.push(`${w.name} range`);
  }
  return missing;
}

/** Where a unit can move now: a Map of hex key to { hex, cost }. */
export function moveOptions(battle, unit) {
  if (unit.attacked && !battle.rules.moveAfterAttack) return new Map();
  return reachable(battle.map, unit.hex, unit.movement - unit.moved, occupied(battle, unit));
}

export const overboostReady = (battle, unit) => unit.overboost > 0 && battle.round >= unit.overboostRound;

export function overboostOptions(battle, unit) {
  if (!overboostReady(battle, unit)) return new Map();
  return straightLines(battle.map, unit.hex, unit.overboost, occupied(battle, unit));
}

/**
 * Everything about an attack before the dice: whether it is allowed, the number
 * needed, the chance to hit, and the damage. `adjust` holds one-off changes to
 * roll, damage and range, for effects the simulator doesn't apply by itself.
 */
export function previewAttack(battle, unit, weaponIndex, target, adjust = {}) {
  const { roll: bonus = 0, damage: extra = 0, range: reach = 0 } = adjust;
  const weapon = unit.weapons[weaponIndex];
  const player = unit.side === 'player';
  const sides = player ? 20 : 100;
  const accuracy = (player ? unit.accuracy : 0) + bonus;
  const needed = target.evasion - accuracy;
  const away = distance(unit.hex, target.hex);
  const range = weapon.range + reach;
  const base = weapon.damage[Math.min(unit.fired[weaponIndex], weapon.damage.length - 1)] ?? 0;
  let problem = null;
  if (!weapon.damage.length) problem = `${weapon.name} has no attack`;
  else if (unit.fired[weaponIndex] >= weapon.damage.length) problem = `${weapon.name} has already fired this turn`;
  else if (target.side === unit.side) problem = `${target.name} is on the same side`;
  else if (!alive(target)) problem = `${target.name} is already destroyed`;
  else if (away > range) problem = `${target.name} is ${plural(away, 'hex')} away, and ${weapon.name} reaches ${range}`;
  return {
    problem, sides, accuracy, needed,
    chance: Math.min(1, Math.max(0, (sides + 1 - needed) / sides)),
    damage: Math.max(1, base + extra - (target[RESISTS[weapon.type]] ?? 0)),
  };
}

// ---------------------------------------------------------------- setting up

function makeUnit(stats, extra) {
  const weapons = stats.weapons ?? stats.attacks;
  const pick = ['name', 'threat', 'durability', 'movement', 'evasion', 'armor', 'heatRes', 'explosiveRes', 'electricRes'];
  return {
    ...Object.fromEntries(pick.map((k) => [k, stats[k]])),
    maxDurability: stats.durability,
    accuracy: stats.accuracy ?? 0,
    overboost: stats.overboost ?? 0,
    overboostRound: 1, // the first round it can be used
    weapons: weapons.map(({ name, type, range, melee, damage, effect }) => ({ name, type, range, melee: Boolean(melee), damage: [...damage], effect: effect ?? '' })),
    ...extra,
    ...freshTurn({ weapons }),
  };
}
const freshTurn = (unit) => ({ moved: 0, attacked: false, fired: unit.weapons.map(() => 0) });

/**
 * Set up a battle. `players` is a list of builds. `blocks` is a list of
 * { name, enemies: [enemy id, ...] }. Units start on opposite edges and can be
 * placed anywhere until the fight starts.
 */
export function createBattle(game, { players, blocks, cols = 15, rows = 11, seed = 1 }) {
  const groups = [];
  const units = [];
  const used = blocks.filter((b) => b.enemies.length);
  if (!players.length) throw new Error('Add at least one player');
  if (!used.length) throw new Error('Add at least one enemy');

  for (const build of players) {
    const u = assemble(game, build);
    if (!u.legal) throw new Error(`${u.name} isn't a legal build: ${u.problems[0]}`);
    const group = `player-${groups.length + 1}`;
    const notes = [...u.bonuses.filter((b) => b.active && !b.effects), ...u.traits].map(({ name, text }) => ({ name, text }));
    groups.push({ id: group, name: u.name, side: 'player', rolls: [] });
    units.push(makeUnit(u, { id: group, group, side: 'player', notes }));
  }
  for (const [i, block] of used.entries()) {
    const group = `block-${i + 1}`;
    groups.push({ id: group, name: block.name, side: 'enemy', rolls: [] });
    for (const id of block.enemies) {
      const enemy = game.enemies.find((e) => e.id === id);
      if (!enemy) throw new Error(`Unknown enemy: ${id}`);
      const missing = missingStats(enemy);
      if (missing.length) throw new Error(`${enemy.name} still needs: ${missing.join(', ')}`);
      units.push(makeUnit(enemy, { id: `enemy-${units.length + 1}`, group, side: 'enemy', notes: [] }));
    }
  }

  // Number units that share a name, so the log is clear about which one acted.
  const names = units.map((u) => u.name);
  const seen = {};
  for (const u of units) {
    if (names.filter((n) => n === u.name).length === 1) continue;
    seen[u.name] = (seen[u.name] ?? 0) + 1;
    u.name += ` ${seen[u.name]}`;
  }
  for (const g of groups.filter((x) => x.side === 'player')) g.name = units.find((u) => u.group === g.id).name;

  // Line each side up on its own edge, spread over the rows.
  const map = { cols, rows };
  for (const side of ['player', 'enemy']) {
    const team = units.filter((u) => u.side === side);
    if (team.length > Math.floor(cols / 3) * rows) throw new Error('The map is too small for this many units');
    team.forEach((u, i) => {
      const depth = Math.floor(i / rows);
      const inColumn = Math.min(rows, team.length - depth * rows);
      const row = Math.floor((((i % rows) + 0.5) * rows) / inColumn);
      const col = 1 + depth;
      u.hex = fromCell(side === 'player' ? col : cols - 1 - col, row);
    });
  }
  return {
    map, units, groups, rules: { ...COMBAT_RULES, ...game.rules.combat },
    phase: 'deploy', round: 0, order: [], turn: 0, dice: seed >>> 0, winner: null, log: [],
  };
}

// ---------------------------------------------------------------- playing

/** Roll one die with the battle's own dice (mulberry32). */
function roll(battle, sides) {
  battle.dice = (battle.dice + 0x6d2b79f5) >>> 0;
  let t = battle.dice;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return 1 + Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * sides);
}

function rollOrder(battle) {
  const tied = (list) => {
    for (const g of list) g.rolls.push(roll(battle, 20));
    const totals = [...new Set(list.map((g) => g.rolls.at(-1)))].sort((a, b) => b - a);
    return totals.map((n) => list.filter((g) => g.rolls.at(-1) === n)).flatMap((same) => (same.length > 1 ? tied(same) : same));
  };
  return tied(battle.groups).map((g) => g.id);
}

function beginTurn(battle) {
  const group = actingGroup(battle);
  for (const u of unitsIn(battle, group)) Object.assign(u, freshTurn(u));
  battle.log.push({ kind: 'turn', side: group.side, text: `Round ${battle.round}: ${group.name}` });
}

function nextTurn(battle) {
  do {
    battle.turn++;
    if (battle.turn === battle.order.length) { battle.turn = 0; battle.round++; }
  } while (!unitsIn(battle, actingGroup(battle)).some(alive));
  beginTurn(battle);
}

/** End the fight when a side is gone, or resume it if the GM brings a unit back. */
function checkEnd(battle) {
  if (battle.phase === 'deploy') return;
  const standing = new Set(battle.units.filter(alive).map((u) => u.side));
  const wasOver = battle.phase === 'over';
  battle.phase = standing.size === 2 ? 'fight' : 'over';
  battle.winner = standing.size === 1 ? [...standing][0] : null;
  if (battle.phase === 'over' && !wasOver) {
    battle.log.push({ kind: 'end', text: { player: 'The players win.', enemy: 'The enemies win.' }[battle.winner] ?? 'Nobody is left standing.' });
  }
}

const ACTIONS = {
  /** Place a unit anywhere free: before the fight, or as a GM move for pushes, jumps and the like. */
  place(battle, { unit: id, to }) {
    const unit = findUnit(battle, id);
    if (!onMap(battle.map, to)) throw new Error('That hex is off the map');
    if (occupied(battle, unit).has(key(to))) throw new Error('That hex is taken');
    unit.hex = to;
    if (battle.phase !== 'deploy') battle.log.push({ kind: 'gm', text: `GM moved ${unit.name}` });
  },

  start(battle) {
    if (battle.phase !== 'deploy') throw new Error('The fight has already started');
    battle.phase = 'fight';
    battle.round = 1;
    battle.order = rollOrder(battle);
    for (const id of battle.order) {
      const g = battle.groups.find((x) => x.id === id);
      battle.log.push({ kind: 'roll', side: g.side, text: `${g.name} rolled ${g.rolls.join(', then ')} for turn order` });
    }
    beginTurn(battle);
  },

  move(battle, { unit: id, to }) {
    const unit = ready(battle, id);
    const option = moveOptions(battle, unit).get(key(to));
    if (!option) throw new Error(`${unit.name} can't move there`);
    unit.hex = option.hex;
    unit.moved += option.cost;
    battle.log.push({ kind: 'move', side: unit.side, text: `${unit.name} moved ${plural(option.cost, 'hex')}` });
  },

  overboost(battle, { unit: id, to }) {
    const unit = ready(battle, id);
    const option = overboostOptions(battle, unit).get(key(to));
    if (!option) throw new Error(`${unit.name} can't Overboost there`);
    unit.hex = option.hex;
    unit.overboostRound = battle.round + battle.rules.overboostEvery;
    battle.log.push({ kind: 'move', side: unit.side, text: `${unit.name} Overboosted ${plural(option.cost, 'hex')}` });
  },

  attack(battle, { unit: id, weapon, target: targetId, adjust }) {
    const unit = ready(battle, id);
    const target = findUnit(battle, targetId);
    if (!unit.weapons[weapon] || !target) throw new Error('Choose a weapon and a target');
    const shot = previewAttack(battle, unit, weapon, target, adjust);
    if (shot.problem) throw new Error(shot.problem);
    const die = roll(battle, shot.sides);
    const hit = die >= shot.needed;
    unit.attacked = true;
    unit.fired[weapon]++;
    if (hit) target.durability = Math.max(0, target.durability - shot.damage);
    const total = shot.accuracy ? `${die} ${shot.accuracy < 0 ? '-' : '+'} ${Math.abs(shot.accuracy)} = ${die + shot.accuracy}` : die;
    const result = hit ? `hit for ${shot.damage}${alive(target) ? '' : ', destroyed'}` : 'missed';
    battle.log.push({
      kind: hit ? 'hit' : 'miss', side: unit.side,
      text: `${unit.name} fired ${unit.weapons[weapon].name} at ${target.name}: d${shot.sides} ${total} against Evasion ${target.evasion}, ${result}`,
    });
  },

  /** GM control: set a unit's Durability by hand. */
  setDurability(battle, { unit: id, value }) {
    const unit = findUnit(battle, id);
    if (!Number.isFinite(value) || value < 0) throw new Error('Durability must be 0 or more');
    if (value > 0 && !alive(unit) && occupied(battle, unit).has(key(unit.hex))) throw new Error(`Move ${unit.name} to a free hex first`);
    battle.log.push({ kind: 'gm', text: `GM set ${unit.name} to ${value} Durability (was ${unit.durability})` });
    unit.durability = value;
  },

  endTurn(battle) {
    if (battle.phase !== 'fight') throw new Error('No turn to end');
    nextTurn(battle);
  },
};

function ready(battle, id) {
  const unit = findUnit(battle, id);
  if (!unit || unit.group !== actingGroup(battle)?.id) throw new Error(`It isn't ${unit?.name ?? 'that unit'}'s turn`);
  if (!alive(unit)) throw new Error(`${unit.name} is destroyed`);
  return unit;
}

/** Take one action. Returns the new battle, or throws an Error that says why it isn't allowed. */
export function act(battle, action) {
  const run = Object.hasOwn(ACTIONS, action.type) ? ACTIONS[action.type] : null;
  if (!run) throw new Error(`Unknown action: ${action.type}`);
  const next = structuredClone(battle);
  run(next, action);
  checkEnd(next);
  return next;
}
