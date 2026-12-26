// PRAETOR rules engine. Pure functions: no DOM, no files, no hidden state.
// The page, the command-line report and the tests all use it, and a combat
// simulator can too: assemble() turns a build into a ready-to-field unit.

import { STYLES } from './enemy-styles.js';

export const ROLES = ['Testudo', 'Gladius', 'Velox', 'Corvus'];
export const SIZES = ['Light', 'Medium', 'Heavy'];
export const PART_TYPES = ['core', 'head', 'mountpoints', 'mobility'];
export const CONDITION_IDS = ['stunned', 'immobilized', 'jammed'];
export const DAMAGE_TYPES = ['Kinetic', 'Heat', 'Explosive', 'Electric'];

/** Damage is a number, or dice such as "1d6" or "2d6+1". */
export function parseDamage(value) {
  if (Number.isFinite(value) && value >= 0) return { dice: 0, sides: 0, add: value };
  const m = /^([1-9]\d*)d([1-9]\d*)(?:\+(\d+))?$/.exec(value);
  return m && { dice: Number(m[1]), sides: Number(m[2]), add: Number(m[3] ?? 0) };
}
export function averageDamage(value) {
  const { dice, sides, add } = parseDamage(value);
  return (dice * (sides + 1)) / 2 + add;
}
const addDamage = (value, n) => {
  const { dice, sides, add } = parseDamage(value);
  return dice ? `${dice}d${sides}${add + n > 0 ? `+${add + n}` : ''}` : value + n;
};
const averageOf = (weapon) => sum(weapon.damage.map(averageDamage));

const sum = (list) => list.reduce((a, b) => a + b, 0);
const money = (n) => `$${n.toLocaleString('en-US')}`;

export const findPart = (game, id) => game.parts.find((p) => p.id === id);
export const findWeapon = (game, id) => game.weapons.find((w) => w.id === id);
/** What a unit is allowed in one turn: two actions, so at most two weapons. */
export const ACTIONS_PER_TURN = 2;
export const TACTICAL_KINDS = ['disengage', 'disrupt', 'boost'];
export const BOOST_STATS = ['armor', 'heatRes', 'explosiveRes', 'electricRes', 'evasion'];

export const findEnemy = (game, id) => game.enemies?.find((e) => e.id === id);

/** A weapon fits a slot of its own size or larger. Unique slots are fixed. */
export function weaponFits(weapon, slot) {
  if (slot === 'Unique' || weapon.size === 'Unique') return false;
  return SIZES.indexOf(weapon.size) <= SIZES.indexOf(slot);
}

/** One entry per slot: what is mounted there, and whether it is built in. */
export function mountedWeapons(game, build) {
  const mount = findPart(game, build.parts.mountpoints);
  if (!mount) return [];
  let unique = 0;
  return mount.slots.map((slot, i) => {
    const fixed = slot === 'Unique';
    const id = fixed ? mount.integrated?.[unique++] : build.weapons[i];
    return { slot, fixed, id: id ?? null, weapon: id ? findWeapon(game, id) ?? null : null };
  });
}

/** What an item's Threat adds to its price: one rate per point, and a higher one past `highAbove`. */
export function threatPremium(pricing, threat) {
  const { perPoint, highAbove, perHighPoint } = pricing.threat;
  return Math.min(threat, highAbove) * perPoint + Math.max(0, threat - highAbove) * perHighPoint;
}

/** The price the formula in rules.pricing gives, or null for Unique weapons, which are priced with their part. */
export function formulaPrice(game, item) {
  const p = game.rules.pricing;
  if (item.size === 'Unique') return null;
  const premium = threatPremium(p, item.threat);
  if (item.size) {
    const extra = { Heat: p.energyExtra, Electric: p.energyExtra, Explosive: p.explosiveExtra }[item.type] ?? 0;
    return p.weapon[item.size] + extra + premium;
  }
  const base = item.part === 'core' ? p.core + p.perCapacity * item.capacity : p[item.part];
  return base + (item.part === 'head' ? p.headExtra : 0) + (item.role ? p.roleTag : 0) + premium;
}

/**
 * Work out everything about a build.
 *
 * Only constant effects (an item's `effects` list) change the numbers.
 * Conditional ones, such as "if you didn't move", stay as text in `active`.
 */
export function assemble(game, build) {
  const { rules } = game;
  const problems = [];
  const parts = {};
  for (const type of PART_TYPES) {
    const part = findPart(game, build.parts[type]);
    if (part?.part === type) parts[type] = part;
    else problems.push(build.parts[type] ? `Unknown ${type}: ${build.parts[type]}` : `No ${type} chosen`);
  }
  const fitted = PART_TYPES.map((t) => parts[t]).filter(Boolean);
  const { core, mobility } = parts;

  // Roles. The Core counts for more than one part.
  const roleOf = (part) => (part.role === 'Any' ? build.coreRole : part.role);
  const roleCounts = Object.fromEntries(ROLES.map((r) => [r, 0]));
  for (const part of fitted) {
    const role = roleOf(part);
    if (role) roleCounts[role] += part.part === 'core' ? rules.coreCountsAs : 1;
  }
  if (core?.role === 'Any' && !build.coreRole) problems.push(`Choose a Role for ${core.name}`);

  const bonuses = fitted.flatMap((part) => {
    const role = roleOf(part);
    return part.bonuses.map((b) => ({
      ...b, role, source: part.name, active: Boolean(role) && roleCounts[role] >= b.count,
    }));
  });
  const traits = fitted.flatMap((part) => part.traits.map((t) => ({ ...t, source: part.name })));

  // Weapons.
  const mounts = mountedWeapons(game, build);
  mounts.forEach((m, i) => {
    if (m.id && !m.weapon) problems.push(`Unknown weapon: ${m.id}`);
    else if (m.weapon && !m.fixed && !weaponFits(m.weapon, m.slot)) {
      problems.push(`${m.weapon.name} (${m.weapon.size}) doesn't fit ${m.slot} slot ${i + 1}`);
    }
  });
  const weapons = mounts.filter((m) => m.weapon).map((m) => ({ ...m.weapon, slot: m.slot, damage: [...m.weapon.damage] }));
  if (parts.mountpoints && !weapons.length) problems.push('No weapon mounted');

  const steps = sum(mounts.filter((m) => m.weapon && weaponFits(m.weapon, m.slot))
    .map((m) => SIZES.indexOf(m.slot) - SIZES.indexOf(m.weapon.size)));

  const stats = {
    durability: sum(fitted.map((p) => p.durability)),
    armor: core?.armor ?? 0,
    heatRes: core?.heatRes ?? 0,
    explosiveRes: core?.explosiveRes ?? 0,
    electricRes: core?.electricRes ?? 0,
    accuracy: parts.head?.accuracy ?? 0, // each point is 5%
    targeting: parts.head?.targeting ?? 1, // how many enemies it can Lock On to
    scanning: parts.head?.scanning ?? 0, // how far away it picks up enemies it can't see
    overboostEvery: rules.combat?.overboostEvery ?? 3,
    movement: mobility?.movement ?? 0,
    evasion: sum(fitted.map((p) => p.evasion ?? 0)), // the Mobility part sets the base, and others can add to it
    underweight: steps,
  };

  // Constant effects, from active set bonuses and from mounted weapons.
  const effects = [...bonuses.filter((b) => b.active), ...weapons].flatMap((s) => s.effects ?? []);
  for (const e of effects) {
    if (e.when === 'underweight' && steps === 0) continue;
    if (e.stat === 'damage') {
      // "Choose one weapon": take the one that gains the most.
      const best = weapons.filter((w) => w.damage.length && e.sizes.includes(w.size))
        .sort((a, b) => b.damage.length - a.damage.length || averageOf(b) - averageOf(a))[0];
      if (best) best.damage = best.damage.map((d) => addDamage(d, e.add));
    } else stats[e.stat] += e.add;
  }

  // Budgets and caps.
  const capacity = core?.capacity ?? 0;
  const draw = sum(fitted.map((p) => p.draw ?? 0));
  const items = [...fitted, ...weapons];
  const cost = sum(items.map((i) => i.price));
  const threat = sum(items.map((i) => i.threat));
  const budget = build.budget ?? rules.startingBudget;
  const license = rules.licenses.find((l) => l.name === build.license);
  const threatCap = license?.threatCap ?? null;

  if (!license) problems.push(`Unknown License: ${build.license}`);
  if (core && draw > capacity) problems.push(`Draw ${draw} is over Capacity ${capacity}`);
  if (cost > budget) problems.push(`Costs ${money(cost)}, over the ${money(budget)} budget`);
  if (threatCap !== null) {
    if (rules.threatCapScope === 'item') {
      for (const i of items.filter((x) => x.threat > threatCap)) {
        problems.push(`${i.name} is Threat ${i.threat}, over License ${build.license}'s cap of ${threatCap}`);
      }
    } else if (threat > threatCap) {
      problems.push(`Threat ${threat} is over License ${build.license}'s cap of ${threatCap}`);
    }
  }

  const spare = Math.max(0, capacity - draw);
  const overboostMax = Math.min(rules.overboostCap, core?.overboostMax ?? rules.overboostCap);
  const overboost = Math.min(overboostMax, spare + stats.underweight);

  return {
    name: build.name,
    legal: problems.length === 0,
    problems,
    ...stats,
    capacity, draw, spare,
    overboost, overboostMax,
    burst: stats.movement + overboost,
    cost, budget, saved: budget - cost,
    threat, threatCap,
    licenseLevel: rules.licenses.indexOf(license) + 1,
    // The most a turn can deal to one target: its two best weapons, with average dice.
    damage: sum(weapons.map(averageOf).sort((a, b) => b - a).slice(0, ACTIONS_PER_TURN)),
    roleCounts, bonuses, traits, weapons,
  };
}

/** Check a whole game file. Returns a list of readable errors, empty if it is sound. */
export function validateGame(game) {
  const errors = [];
  if (!game?.rules || !Array.isArray(game.parts) || !Array.isArray(game.weapons)) {
    return ['The file needs "rules", "parts" and "weapons".'];
  }
  const seen = new Set();
  const needNumbers = (item, fields) => {
    for (const f of fields) {
      if (!Number.isFinite(item[f]) || item[f] < 0) errors.push(`${item.name ?? item.id}: "${f}" must be a number, 0 or more`);
    }
  };
  const checkEffects = (item, list) => {
    for (const e of list ?? []) {
      const known = ['durability', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'accuracy', 'targeting', 'scanning', 'overboostEvery', 'movement', 'evasion', 'underweight', 'damage'];
      if (!known.includes(e.stat) || !Number.isFinite(e.add)) errors.push(`${item.name}: bad effect ${JSON.stringify(e)}`);
      else if (e.stat === 'damage' && !Array.isArray(e.sizes)) errors.push(`${item.name}: a damage effect needs "sizes"`);
    }
  };
  const checkTactical = (t, name) => {
    if (t.kind && !TACTICAL_KINDS.includes(t.kind)) errors.push(`${name}: unknown tactical kind "${t.kind}"`);
    if (t.kind === 'boost' && !(BOOST_STATS.includes(t.stat) && Number.isFinite(t.add))) errors.push(`${name}: a boost needs an "add" and a "stat", one of ${BOOST_STATS.join(', ')}`);
  };
  // Weapons and enemy attacks can both be Limited and carry tags.
  const checkUse = (w, name) => {
    if (w.limited !== undefined && w.limited !== null && !(Number.isInteger(w.limited) && w.limited > 0)) errors.push(`${name}: "limited" must be a whole number, 1 or more`);
    if (w.opportunity !== undefined && w.opportunity !== null && ![1, 2].includes(w.opportunity)) errors.push(`${name}: "opportunity" must be 1 or 2`);
    if (w.spread !== undefined && w.spread !== null && !(Number.isInteger(w.spread) && w.spread > 0)) errors.push(`${name}: "spread" must be a whole number, 1 or more`);
    const has = (v) => v !== undefined && v !== null;
    if (has(w.burst) && !(Number.isInteger(w.burst) && w.burst > 0)) errors.push(`${name}: "burst" must be a whole number, 1 or more`);
    if (has(w.falloff) && !(Number.isFinite(w.falloff) && w.falloff >= 0)) errors.push(`${name}: "falloff" must be a number, 0 or more`);
    if (has(w.burst) !== has(w.falloff)) errors.push(`${name}: "burst" and "falloff" go together`);
    if (has(w.tactical)) checkTactical(w.tactical, name);
    needNumbers({ name, ...w }, ['minimum', 'accuracy'].filter((f) => has(w[f])));
    if (has(w.inflicts) && !CONDITION_IDS.includes(w.inflicts)) errors.push(`${name}: "inflicts" must be ${CONDITION_IDS.join(', ')} or empty`);
    if (w.tags !== undefined && !(Array.isArray(w.tags) && w.tags.every((t) => typeof t === 'string'))) errors.push(`${name}: "tags" must be a list of words`);
  };
  for (const item of [...game.parts, ...game.weapons, ...(game.enemies ?? [])]) {
    if (!item.id || !item.name) errors.push(`An item is missing its id or name: ${JSON.stringify(item).slice(0, 60)}`);
    if (seen.has(item.id)) errors.push(`Two items share the id "${item.id}"`);
    seen.add(item.id);
  }
  for (const p of game.parts) {
    if (!PART_TYPES.includes(p.part)) { errors.push(`${p.name}: unknown part type "${p.part}"`); continue; }
    needNumbers(p, ['durability', 'threat', 'price', p.part === 'core' ? 'capacity' : 'draw']);
    if (p.part === 'core') needNumbers(p, ['armor', 'heatRes', 'explosiveRes', 'overboostMax']);
    if (p.part === 'core' && p.electricRes !== undefined) needNumbers(p, ['electricRes']);
    needNumbers(p, ['targeting', 'scanning', 'accuracy', 'evasion'].filter((f) => p[f] !== undefined && p[f] !== null));
    if (p.part === 'mobility') needNumbers(p, ['movement', 'evasion']);
    if (p.role !== null && !ROLES.includes(p.role) && !(p.role === 'Any' && p.part === 'core')) errors.push(`${p.name}: unknown Role "${p.role}"`);
    if (!Array.isArray(p.traits) || !Array.isArray(p.bonuses)) errors.push(`${p.name}: needs "traits" and "bonuses" lists`);
    else for (const b of p.bonuses) checkEffects(p, b.effects);
    if (p.part === 'mountpoints') {
      if (!Array.isArray(p.slots) || p.slots.some((s) => ![...SIZES, 'Unique'].includes(s))) errors.push(`${p.name}: slots must be Light, Medium, Heavy or Unique`);
      for (const id of p.integrated ?? []) if (!findWeapon(game, id)) errors.push(`${p.name}: unknown integrated weapon "${id}"`);
    }
  }
  for (const w of game.weapons) {
    needNumbers(w, ['range', 'threat', 'price']);
    if (![...SIZES, 'Unique'].includes(w.size)) errors.push(`${w.name}: unknown size "${w.size}"`);
    if (w.type !== null && !DAMAGE_TYPES.includes(w.type)) errors.push(`${w.name}: unknown damage type "${w.type}"`);
    if (!Array.isArray(w.damage) || w.damage.some((d) => !parseDamage(d))) errors.push(`${w.name}: damage must be a list of numbers or dice like 1d6, one per attack`);
    checkEffects(w, w.effects);
    checkUse(w, w.name);
  }
  // Enemies may have undecided stats, stored as null.
  for (const e of game.enemies ?? []) {
    const undecided = (v) => v === null || v === undefined;
    needNumbers(e, ['durability', 'movement', 'evasion', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'targeting', 'scanning'].filter((f) => !undecided(e[f])));
    if (!undecided(e.threat) && !Number.isFinite(e.threat)) errors.push(`${e.name}: "threat" must be a number`);
    if (e.evasion % 5) errors.push(`${e.name}: enemy Evasion goes in steps of 5%`);
    for (const t of e.tactical ?? []) {
      if (!t.name) errors.push(`${e.name}: a tactical action needs a name`);
      checkTactical(t, `${e.name}, ${t.name}`);
    }
    if (e.style !== undefined && e.style !== null && !Object.hasOwn(STYLES, e.style)) errors.push(`${e.name}: "style" must be one of ${Object.keys(STYLES).join(', ')}`);
    if (e.license !== undefined) needNumbers(e, ['license']);
    if (!Array.isArray(e.attacks)) { errors.push(`${e.name}: needs an "attacks" list`); continue; }
    for (const a of e.attacks) {
      if (!undecided(a.range)) needNumbers({ ...a, name: `${e.name}, ${a.name}` }, ['range']);
      checkUse(a, `${e.name}, ${a.name}`);
      if (!DAMAGE_TYPES.includes(a.type)) errors.push(`${e.name}, ${a.name}: unknown damage type "${a.type}"`);
      if (!Array.isArray(a.damage) || a.damage.some((d) => !parseDamage(d))) errors.push(`${e.name}, ${a.name}: damage must be a list of numbers or dice like 1d6, one per attack`);
    }
  }
  const r = game.rules;
  needNumbers({ name: 'Rules', ...r }, ['startingBudget', 'overboostCap', 'coreCountsAs']);
  if (r.combat) needNumbers({ name: 'Rules', ...r.combat }, ['overboostEvery', 'lockOnBonus', 'unarmedDamage', 'partialCoverEvasion', 'enemyScanning', 'explosionBurst'].filter((k) => r.combat[k] !== undefined));
  if (!['mech', 'item'].includes(r.threatCapScope)) errors.push('Rules: threatCapScope must be "mech" or "item"');
  if (!Array.isArray(r.licenses) || !r.licenses.length) errors.push('Rules: needs a list of licenses');
  if (!r.pricing?.weapon || !r.pricing?.threat) errors.push('Rules: needs a pricing section');
  else {
    needNumbers({ name: 'Rules, pricing', ...r.pricing }, ['core', 'perCapacity', 'head', 'mountpoints', 'mobility', 'roleTag', 'headExtra', 'energyExtra', 'explosiveExtra']);
    needNumbers({ name: 'Rules, pricing by Threat', ...r.pricing.threat }, ['perPoint', 'highAbove', 'perHighPoint']);
  }
  return errors;
}

export function validateBuilds(builds) {
  if (!Array.isArray(builds)) return ['Builds must be a list.'];
  return builds.filter((b) => !b?.id || !b.name || !b.parts || typeof b.parts !== 'object' || !Array.isArray(b.weapons))
    .map((b) => `A build is missing its id, name, parts or weapons: ${JSON.stringify(b)?.slice(0, 60)}`);
}
