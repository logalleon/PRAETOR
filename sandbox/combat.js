// PRAETOR combat rules. Pure functions: no DOM, no files.
//
// A battle is plain JSON. act(battle, action) returns a new battle and never
// changes the old one, so undo is just keeping the old one. The dice are part
// of the battle, which makes a fight repeatable from its seed. A person, or
// later the enemy logic, plays by choosing actions.

import { ACTIONS_PER_TURN, assemble, parseDamage } from './engine.js';
import { STYLES } from './enemy-styles.js';
import { distance, fromCell, key, linesBetween, onMap, reachable, sameHex, straightLines, triangles } from './hex.js';

export const COMBAT_RULES = { lockOnBonus: 2, unarmedDamage: 1, partialCoverEvasion: 20, enemyScanning: 10, explosionBurst: 1 };
export const CONDITIONS = {
  stunned: ['Stunned', 'no actions'],
  immobilized: ['Immobilized', "can't move"],
  jammed: ['Jammed', 'only kinetic melee weapons'],
};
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
const others = (battle, unit) => battle.units.filter((u) => alive(u) && u.id !== unit.id).map((u) => key(u.hex));
/** Hexes a unit can't stand on: full cover, and other units. */
const occupied = (battle, unit) => new Set([...battle.map.cover, ...others(battle, unit)]);
/** What gets in a unit's way, as { blocked, over }. Fliers cross terrain, but can't stop on full cover. */
const inTheWay = (battle, unit) => (unit.flying
  ? { blocked: new Set(others(battle, unit)), over: new Set(battle.map.cover) }
  : { blocked: occupied(battle, unit), over: new Set() });

/** What an enemy still needs before it can fight. Empty when it is ready. Threat may stay undecided. */
export function missingStats(enemy) {
  const missing = Object.keys(STAT_NAMES).filter((k) => enemy[k] === null || enemy[k] === undefined).map((k) => STAT_NAMES[k]);
  for (const w of enemy.attacks) {
    if (!w.damage.length) missing.push(`${w.name} damage`);
    if (w.range === null) missing.push(`${w.name} range`);
  }
  return missing;
}

/*
 * A turn is one Mobility or Weapon System action, plus one Tactical or Weapon
 * System action. That comes to two actions, with at most one Mobility and at
 * most one Tactical among them. unit.used counts what has been spent.
 */
export const actionsLeft = (unit) => (unit.conditions.stunned ? 0
  : ACTIONS_PER_TURN - Boolean(unit.used.mobility) - Boolean(unit.used.tactical) - unit.used.weapons);

/** Why a unit can't take a Mobility action now, or null. A move that has started can always be finished. */
export function mobilityProblem(unit, kind) {
  const { mobility } = unit.used;
  if (unit.conditions.stunned) return 'Stunned';
  if (unit.conditions.immobilized) return 'Immobilized';
  if (!unit.movement) return "It can't move";
  if (kind === 'overboost' && !unit.overboost) return 'It has no Overboost';
  if (kind === 'overboost' && unit.cooldown) return `Overboost is cooling down: ${unit.cooldown}`;
  if (mobility === 'move' && kind === 'move') return unit.moved < unit.movement ? null : 'No movement left';
  if (mobility) return 'Mobility action already used';
  return actionsLeft(unit) ? null : 'No actions left';
}

/** Why a unit can't take a Tactical action now, or null. Name one of its own to check that one too. */
export function tacticalProblem(unit, tactical) {
  if (unit.conditions.stunned) return 'Stunned';
  if (unit.used.tactical) return 'Tactical action already used';
  const source = unit.weapons[tactical?.weapon];
  if (source?.lost) return `${source.name} is out of action`;
  if (source?.charges === 0) return `${source.name} is out of charges`;
  return actionsLeft(unit) ? null : 'No actions left';
}

/** Where a unit can move now: a Map of hex key to { hex, cost }. */
export function moveOptions(battle, unit) {
  if (mobilityProblem(unit, 'move')) return new Map();
  const { blocked, over } = inTheWay(battle, unit);
  return reachable(battle.map, unit.hex, unit.movement - unit.moved, blocked, riskFor(battle, unit), over);
}

/** Every hex within `range` steps of a hex, by this unit's rules for what is in the way. */
export function stepsFrom(battle, unit, hex, range) {
  const { blocked, over } = inTheWay(battle, unit);
  return range > 0 ? reachable(battle.map, hex, range, blocked, undefined, over) : new Map();
}

/** Overboost covers its own distance plus Movement, in one straight line. */
export function overboostOptions(battle, unit) {
  if (mobilityProblem(unit, 'overboost')) return new Map();
  const { blocked, over } = inTheWay(battle, unit);
  return straightLines(battle.map, unit.hex, unit.overboost + unit.movement, blocked, riskFor(battle, unit), over);
}

export function disengageOptions(battle, unit, tactical) {
  if (tacticalProblem(unit) || unit.conditions.immobilized) return new Map();
  const { blocked, over } = inTheWay(battle, unit);
  return reachable(battle.map, unit.hex, tactical.distance, blocked, undefined, over);
}

/** Full cover blocks the line between two hexes only if it blocks both ways the line can lean. */
export const canSee = (battle, from, to) => linesBetween(from, to).some((line) => !line.some((h) => battle.map.cover.includes(key(h))));

/** Partial cover helps a unit standing in it, or with it right in front on the side facing `from`. */
export function inPartialCover(battle, from, to) {
  const { cover, partial } = battle.map;
  if (partial.includes(key(to))) return true;
  const inFront = linesBetween(from, to).map((line) => line.length && key(line.at(-1)));
  // A wall alone gives no bonus: it stops a direct shot, and Homing and Arcing shots get past it.
  return inFront.some((k) => partial.includes(k)) && inFront.every((k) => partial.includes(k) || cover.includes(k));
}

/** A unit knows about enemies it can see, and any within its Scanning range. */
export const detects = (battle, unit, target) => canSee(battle, unit.hex, target.hex) || distance(unit.hex, target.hex) <= unit.scanning;

const isJammed = (unit, weapon) => Boolean(unit.conditions.jammed) && !(weapon.melee && weapon.type === 'Kinetic');

/**
 * The Opportunity attacks others can make as `mover` steps from one hex to the
 * next: a list of { unit, weapon } with the weapon's index. It takes a step that
 * starts close enough and moves away. Each unit gets one per round.
 */
export function opportunities(battle, mover, from, to) {
  const target = { ...mover, hex: from };
  return battle.units.filter((u) => u.side !== mover.side && alive(u) && u.reacted !== battle.round).flatMap((u) => u.weapons
    .map((w, i) => ({ unit: u.id, weapon: i, w }))
    .filter(({ w, weapon }) => w.opportunity && distance(u.hex, from) <= w.opportunity && distance(u.hex, to) > distance(u.hex, from) && !previewAttack(battle, u, weapon, target, {}, true).problem)
    .map(({ unit, weapon }) => ({ unit, weapon })));
}
const riskFor = (battle, unit) => (from, to) => new Set(opportunities(battle, unit, from, to).map((o) => o.unit)).size;

/** The enemies a unit is Locked On to, oldest first. */
export const lockedOn = (battle, unit) => unit.locks.map((id) => findUnit(battle, id)).filter(alive);

/**
 * The number a target makes you beat, the chance to hit it, and the damage.
 * `from` is where the shot comes from, and `spec` is the damage before changes.
 */
function shotAt(battle, unit, weapon, target, from, spec, { roll: bonus = 0, damage: extra = 0 }, minimum = 0) {
  const player = unit.side === 'player';
  const sides = player ? 20 : 100;
  // Accuracy points are 5% each, which is 1 on a d20 or 5 on a d100.
  const points = unit.accuracy + weapon.accuracy + (unit.locks.includes(target.id) ? battle.rules.lockOnBonus : 0);
  const accuracy = points * (player ? 1 : 5) + bonus;
  const partial = !weapon.melee && inPartialCover(battle, from, target.hex);
  const evasion = target.evasion + (partial ? battle.rules.partialCoverEvasion : 0);
  const needed = (player ? evasion / 5 : evasion) - accuracy;
  const change = { extra, resist: target[RESISTS[weapon.type]] ?? 0, explosive: weapon.type === 'Explosive', minimum };
  const { dice, sides: faces, add } = parseDamage(spec);
  const span = (hit) => {
    const [low, high] = [dice, dice * faces].map((n) => damageDone(n + add, change, hit));
    return low === high ? low : `${low} to ${high}`;
  };
  return {
    sides, accuracy, evasion, partial, needed, spec, change,
    chance: Math.min(1, Math.max(0, (sides - needed) / sides)),
    damage: span(true),
    evaded: span(false),
  };
}

/**
 * Armor and resistances can stop a hit completely, unless the weapon has a
 * Minimum. Explosives that are evaded still deal half, rounded down.
 */
function damageDone(base, { extra, resist, explosive, minimum }, hit) {
  if (hit) return Math.max(minimum, base + extra - resist);
  return explosive ? Math.max(0, Math.floor((base + extra) / 2) - resist) : 0;
}

/** The average damage a shot from previewAttack deals, over hits and misses, or of a hit alone. */
export function expectedDamage(shot, hitsOnly = false) {
  const { dice, sides, add } = parseDamage(shot.spec);
  let totals = new Map([[add, 1]]);
  for (let i = 0; i < dice; i++) {
    const next = new Map();
    for (const [n, p] of totals) for (let face = 1; face <= sides; face++) next.set(n + face, (next.get(n + face) ?? 0) + p / sides);
    totals = next;
  }
  const average = (hit) => [...totals].reduce((sum, [n, p]) => sum + p * damageDone(n, shot.change, hit), 0);
  return hitsOnly ? average(true) : shot.chance * average(true) + (1 - shot.chance) * average(false);
}

/** Why a unit can't use a weapon now, whatever it aims at, or null. */
function weaponProblem(unit, weaponIndex, reaction = false) {
  const weapon = unit.weapons[weaponIndex];
  const fired = reaction ? 0 : unit.fired[weaponIndex];
  if (unit.conditions.stunned) return `${unit.name} is Stunned`;
  if (weapon.lost) return `${weapon.name} is out of action`;
  if (isJammed(unit, weapon)) return `${unit.name} is Jammed, so it can only use kinetic melee weapons`;
  if (!weapon.damage.length) return `${weapon.name} has no attack`;
  if (fired >= weapon.damage.length) return `${weapon.name} has already been used this turn`;
  if (!reaction && !fired && !actionsLeft(unit)) return `${unit.name} has no actions left`;
  return !fired && weapon.charges === 0 ? `${weapon.name} is out of charges` : null;
}

/** Why a weapon can't reach a spot, or null. A spot is a unit, or { hex, name } for an empty hex. */
function reachProblem(battle, unit, weapon, spot, range) {
  const homing = weapon.tags.includes('Homing');
  const indirect = homing || weapon.tags.includes('Arcing');
  // A Homing shot flies around cover, so its range is the length of that path. An Arcing shot goes over.
  const direct = distance(unit.hex, spot.hex);
  const away = homing && direct && direct <= range && !canSee(battle, unit.hex, spot.hex)
    ? reachable(battle.map, unit.hex, range, new Set(battle.map.cover)).get(key(spot.hex))?.cost ?? Infinity : direct;
  if (indirect && !detects(battle, unit, spot)) return `${unit.name} hasn't picked up ${spot.name}`;
  if (!indirect && direct <= range && !canSee(battle, unit.hex, spot.hex)) return `${unit.name} can't see ${spot.name}`;
  if (away === Infinity) return `${weapon.name} can't reach ${spot.name} around the cover`;
  return away > range ? `${spot.name} is ${plural(away, 'hex')} away, and ${weapon.name} reaches ${range}` : null;
}

/**
 * Everything about an attack before the dice: whether it is allowed, the number
 * to beat, the chance to hit, and the damage. `adjust` holds one-off changes to
 * roll, damage and range, for effects the simulator doesn't apply by itself.
 * An Opportunity attack (`reaction`) happens outside the unit's turn, so it
 * ignores the turn's actions.
 */
export function previewAttack(battle, unit, weaponIndex, target, adjust = {}, reaction = false) {
  const weapon = unit.weapons[weaponIndex];
  const range = weapon.range + (adjust.range ?? 0);
  const spec = weapon.damage[reaction ? 0 : Math.min(unit.fired[weaponIndex], weapon.damage.length - 1)] ?? 0;
  const targetProblem = () => {
    if (target.side === unit.side) return `${target.name} is on the same side`;
    if (!alive(target)) return `${target.name} is already destroyed`;
    if (weapon.melee && target.flying) return `${target.name} is flying, out of melee reach`;
    return reachProblem(battle, unit, weapon, target, range);
  };
  const problem = weaponProblem(unit, weaponIndex, reaction) ?? targetProblem();
  return { problem, ...shotAt(battle, unit, weapon, target, unit.hex, spec, adjust, weapon.minimum) };
}

/**
 * Aim a Burst weapon at an empty hex, to catch whoever is around it. `hits`
 * lists them as { target, shot }, all for falloff damage. Homing needs an enemy.
 */
export function previewBlast(battle, unit, weaponIndex, hex, adjust = {}) {
  const weapon = unit.weapons[weaponIndex];
  const hexProblem = () => {
    if (!weapon.burst || weapon.tags.includes('Homing')) return `${weapon.name} has to target an enemy`;
    if (!onMap(battle.map, hex)) return 'That hex is off the map';
    if (battle.map.cover.includes(key(hex))) return 'Full cover is in that hex';
    if (battle.units.some((u) => alive(u) && sameHex(u.hex, hex))) return 'A unit is standing there';
    return reachProblem(battle, unit, weapon, { name: 'that hex', hex }, weapon.range + (adjust.range ?? 0));
  };
  const problem = weaponProblem(unit, weaponIndex) ?? hexProblem();
  return { problem, hits: problem ? [] : burstTargets(battle, unit, weaponIndex, { id: null, hex }, adjust) };
}

/**
 * Everyone else a Burst weapon catches around its target, for its falloff
 * damage: a list of { target, shot }. That includes the attacker's own side,
 * and the attacker too if it stands close enough.
 */
export function burstTargets(battle, unit, weaponIndex, target, adjust = {}) {
  const weapon = unit.weapons[weaponIndex];
  if (!weapon.burst) return [];
  return battle.units
    .filter((u) => u.id !== target.id && alive(u) && distance(u.hex, target.hex) <= weapon.burst && canSee(battle, target.hex, u.hex))
    .map((u) => ({ target: u, shot: shotAt(battle, unit, weapon, u, target.hex, weapon.falloff, { roll: adjust.roll }) }));
}

/**
 * The ways to aim a Spread weapon: a list of [{ target, shot }, ...] groups that
 * one attack can hit, best first. Aims that only hit part of another are left out.
 */
export function spreadOptions(battle, unit, weaponIndex, adjust = {}, reaction = false) {
  const { spread } = unit.weapons[weaponIndex];
  const foes = battle.units.filter((u) => u.side !== unit.side)
    .map((target) => ({ target, shot: previewAttack(battle, unit, weaponIndex, target, adjust, reaction) })).filter((x) => !x.shot.problem);
  const odds = (group) => group.reduce((n, x) => n + x.shot.chance, 0);
  const groups = triangles(unit.hex, spread).map((hexes) => foes.filter((x) => hexes.some((h) => sameHex(h, x.target.hex))))
    .filter((g) => g.length).sort((a, b) => b.length - a.length || odds(b) - odds(a));
  return groups.filter((g, i) => !groups.slice(0, i).some((bigger) => g.every((x) => bigger.includes(x))));
}

// ---------------------------------------------------------------- setting up

function makeUnit(stats, extra) {
  const weapons = stats.weapons ?? stats.attacks;
  const pick = ['name', 'threat', 'durability', 'movement', 'evasion', 'armor', 'heatRes', 'explosiveRes', 'electricRes'];
  return {
    ...Object.fromEntries(pick.map((k) => [k, stats[k]])),
    maxDurability: stats.durability,
    flying: Boolean(stats.flying), // crosses terrain, and melee can't reach it
    accuracy: stats.accuracy ?? 0,
    overboost: stats.overboost ?? 0,
    overboostEvery: stats.overboostEvery ?? 3,
    license: stats.licenseLevel ?? stats.license ?? 1,
    unique: Boolean(stats.unique),
    style: stats.style ?? null, // how the enemy logic plays it
    patrols: Boolean(stats.patrols), // a simple machine that doesn't know where the players are
    alerted: !stats.patrols, // until something alerts it
    post: null, // where it started the fight
    failed: false, // a player's or Unique mech can survive 0 Durability once
    cooldown: 0, // the d6: Overboost is ready again at 0
    targeting: stats.targeting ?? 1,
    scanning: stats.scanning ?? 0,
    reacted: 0, // the last round it made an Opportunity attack
    locks: [],
    conditions: {},
    // Equipment such as a shield is mounted like a weapon, but used as a Tactical action.
    tactical: structuredClone([...(stats.tactical ?? []), ...weapons.flatMap((w, i) => (w.tactical ? [{ name: w.name, text: w.effect, ...w.tactical, weapon: i }] : []))]),
    boosts: [], // temporary stats, until the start of its next turn
    weapons: weapons.map(({ name, type, range, melee, damage, effect, tags, limited, opportunity, spread, burst, falloff, minimum, accuracy, inflicts, unarmed }) => ({
      name, type, range, melee: Boolean(melee), damage: [...damage], effect: effect ?? '', tags: tags ?? [], opportunity: opportunity ?? null, spread: spread ?? null,
      burst: burst ?? null, falloff: falloff ?? null, limited: limited ?? null, charges: limited ?? null,
      minimum: minimum ?? 0, accuracy: accuracy ?? 0, inflicts: inflicts ?? null, unarmed: Boolean(unarmed), lost: false,
    })),
    ...extra,
    ...freshTurn({ weapons }),
  };
}
const freshTurn = (unit) => ({ moved: 0, used: { mobility: null, tactical: null, weapons: 0 }, fired: unit.weapons.map(() => 0) });

/**
 * Set up a battle. `players` is a list of builds. `blocks` is a list of
 * { name, enemies: [enemy id, ...] }. Units start on opposite edges and can be
 * placed anywhere until the fight starts.
 */
export function createBattle(game, { players, blocks, cols = 15, rows = 11, seed = 1 }) {
  const groups = [];
  const units = [];
  const rules = { ...COMBAT_RULES, ...game.rules.combat };
  const used = blocks.filter((b) => b.enemies.length);
  if (!players.length) throw new Error('Add at least one player');
  if (!used.length) throw new Error('Add at least one enemy');

  for (const build of players) {
    const u = assemble(game, build);
    if (!u.legal) throw new Error(`${u.name} isn't a legal build: ${u.problems[0]}`);
    const group = `player-${groups.length + 1}`;
    // Systems are free actions the simulator can't play out yet, so they stay with the bonuses to apply by hand.
    const describe = ({ name, text, systems }) => ({ name, text: systems ? `Systems - ${text}` : text });
    const bonuses = u.bonuses.filter((b) => b.active && !b.effects);
    const notes = [...bonuses.filter((b) => !b.tactical), ...u.traits].map(describe);
    const unarmed = { name: 'Unarmed', type: 'Kinetic', range: 1, melee: true, damage: [rules.unarmedDamage], unarmed: true };
    groups.push({ id: group, name: u.name, side: 'player', rolls: [] });
    units.push(makeUnit({ ...u, weapons: [...u.weapons, unarmed], tactical: bonuses.filter((b) => b.tactical).map(describe) }, { id: group, group, side: 'player', notes }));
  }
  for (const [i, block] of used.entries()) {
    const group = `block-${i + 1}`;
    groups.push({ id: group, name: block.name, side: 'enemy', rolls: [] });
    for (const id of block.enemies) {
      const enemy = game.enemies.find((e) => e.id === id);
      if (!enemy) throw new Error(`Unknown enemy: ${id}`);
      const missing = missingStats(enemy);
      if (missing.length) throw new Error(`${enemy.name} still needs: ${missing.join(', ')}`);
      units.push(makeUnit({ ...enemy, scanning: enemy.scanning ?? rules.enemyScanning }, { id: `enemy-${units.length + 1}`, group, side: 'enemy', notes: [] }));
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
  const map = { cols, rows, cover: [], partial: [] }; // lists of hex keys: full and partial cover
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
    map, units, groups, rules,
    phase: 'deploy', round: 0, order: [], turn: 0, dice: seed >>> 0, winner: null, pending: null, log: [],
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
  for (const u of unitsIn(battle, group)) {
    for (const { stat, add } of u.boosts) u[stat] -= add;
    u.boosts = [];
  }
  for (const u of unitsIn(battle, group)) Object.assign(u, freshTurn(u), { cooldown: Math.max(0, u.cooldown - 1) });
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
  if (battle.pending && (battle.phase === 'over' || !alive(findUnit(battle, battle.pending.unit)))) battle.pending = null;
  if (battle.phase === 'over' && !wasOver) {
    battle.log.push({ kind: 'end', text: { player: 'The players win.', enemy: 'The enemies win.' }[battle.winner] ?? 'Nobody is left standing.' });
  }
}

/**
 * Walk a unit along a path. If someone can make an Opportunity attack, stop
 * there and leave the rest in battle.pending until they attack or pass.
 */
function walk(battle, { unit: id, path, verb, passed }) {
  const unit = findUnit(battle, id);
  let steps = 0;
  const left = [...path];
  battle.pending = null;
  while (left.length && !unit.conditions.stunned && !unit.conditions.immobilized) {
    if (opportunities(battle, unit, unit.hex, left[0]).some((o) => !passed.includes(o.unit))) {
      battle.pending = { unit: id, path: left, verb, passed };
      break;
    }
    unit.hex = left.shift();
    if (verb === 'moved') unit.moved++;
    steps++;
    raiseAlarms(battle); // passing through is enough to be noticed
  }
  if (steps) battle.log.push({ kind: 'move', side: unit.side, text: `${unit.name} ${verb} ${plural(steps, 'hex')}` });
}

/** The Opportunity attacks waiting for an answer, as { unit, weapon }. */
export function pendingOffers(battle) {
  if (!battle.pending) return [];
  return opportunities(battle, findUnit(battle, battle.pending.unit), findUnit(battle, battle.pending.unit).hex, battle.pending.path[0]).filter((o) => !battle.pending.passed.includes(o.unit));
}

/** A patrolling machine wakes up when a player comes within its Scanning or attacks it, and so does the rest of its block. */
function raiseAlarms(battle) {
  if (battle.phase !== 'fight') return;
  for (const group of battle.groups) {
    const asleep = unitsIn(battle, group).filter((u) => alive(u) && !u.alerted);
    const spotted = asleep.length && unitsIn(battle, group).some((u) => u.attacked
      || (alive(u) && !u.alerted && battle.units.some((t) => t.side !== u.side && alive(t) && distance(u.hex, t.hex) <= u.scanning)));
    if (!spotted) continue;
    for (const u of asleep) u.alerted = true;
    battle.log.push({ kind: 'roll', side: group.side, text: `${group.name} is alerted` });
  }
}

/** Deal damage. Follow it with settle(), once everyone caught in the same attack has taken theirs. */
const hurt = (unit, damage) => { unit.durability = Math.max(0, unit.durability - damage); };

const canFail = (unit) => unit.side === 'player' || unit.unique;

/**
 * Pick two working weapon systems by dice. Each has a number, in mount order,
 * on the smallest die that fits them all. Roll until two different ones come up.
 */
function pickLost(battle, unit) {
  const working = unit.weapons.filter((w) => w.damage.length && !w.unarmed && !w.lost);
  if (working.length <= 2) return { lost: working, how: '' };
  const sides = [6, 8, 10, 12, 20].find((n) => n >= working.length) ?? working.length;
  const rolls = [];
  const lost = new Set();
  while (lost.size < 2) {
    rolls.push(roll(battle, sides));
    if (working[rolls.at(-1) - 1]) lost.add(working[rolls.at(-1) - 1]);
  }
  return { lost: [...lost], how: ` (d${sides}: ${rolls.join(', ')})` };
}

/**
 * What happens to units that just dropped to 0 Durability. Most enemies are
 * destroyed. A player's or Unique enemy's mech rolls a d10 the first time. On a 10 it explodes. Otherwise it
 * loses two weapon systems and carries on with License level + 1 Durability.
 * The second time it always explodes, which can bring down others in turn.
 */
function settle(battle, units) {
  const queue = units.filter((u) => !alive(u) && canFail(u));
  while (queue.length) {
    const unit = queue.shift();
    const die = unit.failed ? null : roll(battle, 10);
    if (die !== null && die < 10) {
      const { lost, how } = pickLost(battle, unit);
      for (const w of lost) w.lost = true;
      Object.assign(unit, { failed: true, durability: unit.license + 1 });
      battle.log.push({ kind: 'hit', side: unit.side, text: `${unit.name} is failing: d10 ${die}. It ${lost.length ? `lost ${lost.map((w) => w.name).join(' and ')}${how}, and ` : ''}is back to ${unit.durability} Durability` });
      continue;
    }
    const total = Array.from({ length: unit.license }, () => roll(battle, 12)).reduce((a, b) => a + b, 0);
    battle.log.push({ kind: 'hit', side: unit.side, text: `${unit.name} exploded${die ? ` on a d10 of ${die}` : ''}, for ${total} damage (${unit.license}d12)` });
    for (const u of battle.units.filter((x) => alive(x) && distance(x.hex, unit.hex) <= battle.rules.explosionBurst)) {
      const damage = Math.max(0, total - u.explosiveRes);
      hurt(u, damage);
      battle.log.push({ kind: damage ? 'hit' : 'miss', side: unit.side, text: `The explosion hit ${u.name} for ${damage}${alive(u) ? '' : canFail(u) ? ', down to 0' : ', destroyed'}` });
      if (!alive(u) && canFail(u)) queue.push(u);
    }
  }
}

/**
 * Attack with one weapon. A Spread weapon hits everyone in its triangle: one
 * damage roll for all of them, and an attack roll for each. `group` names the
 * enemies to aim at, and otherwise it takes the best aim that includes the target.
 * A Burst weapon also deals its falloff damage around the target.
 */
function strike(battle, unit, weaponIndex, target, { adjust, group, reaction = false } = {}) {
  const weapon = unit.weapons[weaponIndex];
  const main = previewAttack(battle, unit, weaponIndex, target, adjust, reaction);
  if (main.problem) throw new Error(main.problem);
  let targets = [{ target, shot: main }, ...burstTargets(battle, unit, weaponIndex, target, adjust)];
  if (weapon.spread) {
    const aims = spreadOptions(battle, unit, weaponIndex, adjust, reaction).filter((g) => g.some((x) => x.target.id === target.id));
    targets = aims.find((g) => group && g.length === group.length && g.every((x) => group.includes(x.target.id))) ?? aims[0];
    if (!targets) throw new Error(`${target.name} isn't in the spread`);
  }
  const { dice, sides, add } = parseDamage(main.spec);
  const rolls = Array.from({ length: dice }, () => roll(battle, sides));
  const base = rolls.reduce((x, y) => x + y, add);
  const label = `${reaction ? 'Opportunity: ' : ''}${unit.name} used ${weapon.name}`;
  if (dice) battle.log.push({ kind: 'roll', side: unit.side, text: `${label} and rolled ${base} for damage (${main.spec})` });
  resolve(battle, unit, weapon, targets, label, (shot) => (shot.spec === main.spec ? base : shot.spec));
}

/** Throw a Burst weapon at an empty hex. */
function blast(battle, unit, weaponIndex, hex, adjust) {
  const weapon = unit.weapons[weaponIndex];
  const { problem, hits } = previewBlast(battle, unit, weaponIndex, hex, adjust);
  if (problem) throw new Error(problem);
  const label = `${unit.name} used ${weapon.name}`;
  battle.log.push({ kind: 'roll', side: unit.side, text: `${label} on an empty hex${hits.length ? '' : ' and caught nobody'}` });
  resolve(battle, unit, weapon, hits, label, (shot) => shot.spec);
}

/** Roll to hit each target, then deal the damage, conditions and anything that follows from them. */
function resolve(battle, unit, weapon, targets, label, damageOf) {
  for (const { target: t, shot } of targets) {
    t.attacked = true;
    const die = roll(battle, shot.sides);
    const hit = die > shot.needed;
    const damage = damageDone(damageOf(shot), shot.change, hit);
    hurt(t, damage);
    const inflicts = hit && weapon.inflicts && alive(t) ? weapon.inflicts : null;
    if (inflicts) t.conditions[inflicts] = true;
    const total = shot.accuracy ? `${die} ${shot.accuracy < 0 ? '-' : '+'} ${Math.abs(shot.accuracy)} = ${die + shot.accuracy}` : die;
    const percent = `Evasion ${shot.evasion}%${shot.partial ? ' with partial cover' : ''}`;
    const evasion = unit.side === 'player' ? `${shot.evasion / 5} (${percent})` : percent;
    battle.log.push({
      kind: damage ? 'hit' : 'miss', side: unit.side,
      text: `${label} on ${t.name}: d${shot.sides} ${total} against ${evasion}, ${hit && !damage ? `hit, but its ${STAT_NAMES[RESISTS[weapon.type]]} stopped all the damage` : hit ? `hit for ${damage}` : damage ? `evaded, but takes ${damage}` : 'missed'}${damage && !alive(t) ? (canFail(t) ? ', down to 0' : ', destroyed') : ''}${inflicts ? `, ${CONDITIONS[inflicts][0]}` : ''}`,
    });
  }
  settle(battle, targets.map((x) => x.target));
}

const ACTIONS = {
  /** While placing units: change a hex from open to full cover, to partial cover, and back. */
  cover(battle, { hex }) {
    if (battle.phase !== 'deploy') throw new Error('Place cover before the fight starts');
    const { cover, partial } = battle.map;
    const k = key(hex);
    if (!onMap(battle.map, hex)) throw new Error('That hex is off the map');
    if (cover.includes(k)) {
      battle.map.cover = cover.filter((x) => x !== k);
      partial.push(k);
    } else if (partial.includes(k)) battle.map.partial = partial.filter((x) => x !== k);
    else if (battle.units.some((u) => sameHex(u.hex, hex))) throw new Error('A unit is standing there');
    else cover.push(k);
  },

  /** While placing units: replace all cover with a random spread between the two sides. */
  scatterCover(battle) {
    if (battle.phase !== 'deploy') throw new Error('Place cover before the fight starts');
    const { cols, rows } = battle.map;
    const cover = new Set();
    for (let i = 0; i < Math.round((cols * rows) / 12); i++) {
      const hex = fromCell(2 + roll(battle, cols - 4) - 1, roll(battle, rows) - 1);
      if (!battle.units.some((u) => sameHex(u.hex, hex))) cover.add(key(hex));
    }
    // Every other piece is partial cover.
    battle.map.cover = [...cover].filter((_, i) => i % 2 === 0);
    battle.map.partial = [...cover].filter((_, i) => i % 2 === 1);
  },

  /** Answer an Opportunity: attack the moving unit. */
  opportunity(battle, { unit: id, weapon }) {
    const { pending } = battle;
    if (!pendingOffers(battle).some((o) => o.unit === id && o.weapon === weapon)) throw new Error("That unit can't make an Opportunity attack now");
    const unit = findUnit(battle, id);
    const target = findUnit(battle, pending.unit);
    strike(battle, unit, weapon, target, { reaction: true });
    unit.reacted = battle.round;
    if (unit.weapons[weapon].charges !== null) unit.weapons[weapon].charges--;
    if (alive(target)) walk(battle, pending);
  },

  /** Let the moving unit go by. The same units aren't asked again during this move. */
  pass(battle) {
    if (!battle.pending) throw new Error('Nothing to pass on');
    walk(battle, { ...battle.pending, passed: [...battle.pending.passed, ...pendingOffers(battle).map((o) => o.unit)] });
  },

  /** Place a unit anywhere free: before the fight, or as a GM move for pushes, jumps and the like. */
  place(battle, { unit: id, to }) {
    const unit = findUnit(battle, id);
    if (!onMap(battle.map, to)) throw new Error('That hex is off the map');
    if (occupied(battle, unit).has(key(to))) throw new Error('That hex is taken');
    unit.hex = to;
    if (battle.pending?.unit === id) battle.pending = null;
    if (battle.phase !== 'deploy') battle.log.push({ kind: 'gm', text: `GM moved ${unit.name}` });
  },

  start(battle) {
    if (battle.phase !== 'deploy') throw new Error('The fight has already started');
    battle.phase = 'fight';
    for (const u of battle.units) u.post = u.hex;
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
    unit.used.mobility = 'move';
    walk(battle, { unit: id, path: option.path, verb: 'moved', passed: [] });
  },

  overboost(battle, { unit: id, to }) {
    const unit = ready(battle, id);
    const option = overboostOptions(battle, unit).get(key(to));
    if (!option) throw new Error(`${unit.name} can't Overboost there`);
    unit.used.mobility = 'overboost';
    unit.cooldown = unit.overboostEvery;
    walk(battle, { unit: id, path: option.path, verb: 'Overboosted', passed: [] });
  },

  /** Tactical: Lock On to an enemy. Over the Targeting limit, the oldest lock is dropped. */
  lockOn(battle, { unit: id, target: targetId }) {
    const unit = ready(battle, id);
    const target = findUnit(battle, targetId);
    const problem = tacticalProblem(unit);
    if (problem) throw new Error(problem);
    if (!target || !alive(target) || target.side === unit.side) throw new Error('Choose an enemy to Lock On to');
    if (unit.locks.includes(targetId)) throw new Error(`Already Locked On to ${target.name}`);
    if (!detects(battle, unit, target)) throw new Error(`${unit.name} hasn't picked up ${target.name}`);
    if (!unit.targeting) throw new Error(`${unit.name} has no Targeting`);
    unit.locks = [...lockedOn(battle, unit).map((u) => u.id), targetId].slice(-unit.targeting);
    unit.used.tactical = 'Lock On';
    battle.log.push({ kind: 'tactical', side: unit.side, text: `${unit.name} Locked On to ${target.name}` });
  },

  /** One of the unit's own Tactical actions. Those without a `kind` only spend the action, for the players to apply. */
  tactical(battle, { unit: id, index, to }) {
    const unit = ready(battle, id);
    const tactical = unit.tactical[index];
    const problem = tacticalProblem(unit, tactical);
    if (problem) throw new Error(problem);
    if (!tactical) throw new Error('Choose a Tactical action');
    let result = `${unit.name} used ${tactical.name}`;
    if (tactical.kind === 'disengage') {
      const option = to && disengageOptions(battle, unit, tactical).get(key(to));
      if (!option) throw new Error(`${unit.name} can't Disengage there`);
      unit.hex = option.hex;
      result += ` and moved ${plural(option.cost, 'hex')}`;
    } else if (tactical.kind === 'disrupt') {
      const holders = battle.units.filter((u) => u.locks.includes(id));
      for (const u of holders) u.locks = u.locks.filter((x) => x !== id);
      result += holders.length ? ` and cleared Lock On from ${holders.map((u) => u.name).join(', ')}` : ', but nothing was Locked On to it';
    }
    if (tactical.kind === 'boost') {
      unit[tactical.stat] += tactical.add;
      unit.boosts.push({ stat: tactical.stat, add: tactical.add });
      result += ` and gained ${tactical.add} ${STAT_NAMES[tactical.stat]} until its next turn`;
    }
    const source = unit.weapons[tactical.weapon];
    if (source?.charges) source.charges--;
    unit.used.tactical = tactical.name;
    battle.log.push({ kind: 'tactical', side: unit.side, text: result });
  },

  /** Attack an enemy, or give a `hex` instead of a `target` to throw a Burst weapon at an empty one. */
  attack(battle, { unit: id, weapon, target: targetId, hex, adjust, group }) {
    const unit = ready(battle, id);
    const target = findUnit(battle, targetId);
    if (!unit.weapons[weapon] || !(target || hex)) throw new Error('Choose a weapon and a target');
    if (target) strike(battle, unit, weapon, target, { adjust, group });
    else blast(battle, unit, weapon, hex, adjust);
    const used = unit.weapons[weapon];
    if (unit.fired[weapon] === 0) { // a weapon's extra attacks are part of the same action
      unit.used.weapons++;
      if (used.charges !== null) used.charges--;
    }
    unit.fired[weapon]++;
  },

  /** GM control: set a unit's Durability by hand. At 0, the usual rules follow. */
  setDurability(battle, { unit: id, value }) {
    const unit = findUnit(battle, id);
    if (!Number.isFinite(value) || value < 0) throw new Error('Durability must be 0 or more');
    if (value > 0 && !alive(unit) && occupied(battle, unit).has(key(unit.hex))) throw new Error(`Move ${unit.name} to a free hex first`);
    battle.log.push({ kind: 'gm', text: `GM set ${unit.name} to ${value} Durability (was ${unit.durability})` });
    unit.durability = value;
    settle(battle, [unit]);
  },

  /** GM control: put a condition on a unit, or take it off. */
  setCondition(battle, { unit: id, condition, on }) {
    const unit = findUnit(battle, id);
    if (!Object.hasOwn(CONDITIONS, condition)) throw new Error(`Unknown condition: ${condition}`);
    if (on) unit.conditions[condition] = true;
    else delete unit.conditions[condition];
    battle.log.push({ kind: 'gm', text: `${unit.name} is ${on ? '' : 'no longer '}${CONDITIONS[condition][0]}` });
  },

  /** GM control: change how the enemy logic plays a unit. */
  setStyle(battle, { unit: id, style }) {
    if (!Object.hasOwn(STYLES, style)) throw new Error(`Unknown style: ${style}`);
    findUnit(battle, id).style = style;
  },

  /** GM control: refill a unit's Limited weapons. */
  resupply(battle, { unit: id }) {
    const unit = findUnit(battle, id);
    for (const w of unit.weapons) w.charges = w.limited;
    battle.log.push({ kind: 'gm', text: `${unit.name} was resupplied` });
  },

  endTurn(battle) {
    if (battle.phase !== 'fight') throw new Error('No turn to end');
    if (battle.pending) throw new Error('Answer the Opportunity attack first');
    for (const u of unitsIn(battle, actingGroup(battle))) u.conditions = {}; // they last through the unit's next turn
    nextTurn(battle);
  },
};

function ready(battle, id) {
  const unit = findUnit(battle, id);
  if (battle.pending) throw new Error('Answer the Opportunity attack first');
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
  raiseAlarms(next);
  checkEnd(next);
  return next;
}
