import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { act, actingGroup, alive, burstTargets, createBattle, findUnit, missingStats, moveOptions, pendingOffers, previewAttack, previewBlast, spreadOptions, unitsIn } from '../sandbox/combat.js';
import { distance, fromCell, key, reachable, toCell, triangles } from '../sandbox/hex.js';
import { validateGame } from '../sandbox/engine.js';

const game = JSON.parse(await readFile(new URL('../data/game.json', import.meta.url), 'utf8'));
// An open budget, so price changes don't stop these builds from fighting.
const builds = JSON.parse(await readFile(new URL('../data/builds.json', import.meta.url), 'utf8')).map((b) => ({ ...b, budget: 1e6 }));

// Fixed units, so these tests keep passing while the real data is rebalanced.
const weapon = (extra) => ({ name: 'Gun', type: 'Kinetic', range: 5, damage: [3], effect: '', tags: [], opportunity: null, spread: null, burst: null, falloff: null, limited: null, charges: null, minimum: 0, accuracy: 0, inflicts: null, unarmed: false, lost: false, ...extra });
const unit = (id, side, hex, extra = {}) => {
  const u = {
    id, name: id, group: id, side, hex, threat: 0, durability: 10, maxDurability: 10, movement: 2, evasion: 0, armor: 0, heatRes: 0,
    explosiveRes: 0, electricRes: 0, accuracy: 0, overboost: 0, overboostEvery: 3, cooldown: 0, targeting: 1, scanning: 0, reacted: 0, license: 1, failed: false, unique: false, boosts: [], alerted: true,
    locks: [], conditions: {}, tactical: [], weapons: [weapon()], notes: [], moved: 0, used: { mobility: null, tactical: null, weapons: 0 }, ...extra,
  };
  return { ...u, fired: u.weapons.map(() => 0) };
};
/** A fight already under way, with groups acting in the order given. */
const fight = (units) => {
  const ids = [...new Set(units.map((u) => u.group))];
  return {
    map: { cols: 15, rows: 11, cover: [], partial: [] }, units, groups: ids.map((id) => ({ id, name: id, side: units.find((u) => u.group === id).side, rolls: [1] })),
    rules: { lockOnBonus: 2, explosionBurst: 1 }, phase: 'fight', round: 1, order: ids, turn: 0, dice: 1, winner: null, pending: null, log: [],
  };
};
const at = (col, row) => fromCell(col, row);

test('hex distance, cells and paths around obstacles', () => {
  assert.deepEqual(toCell(at(4, 7)), { col: 4, row: 7 });
  assert.equal(distance(at(0, 0), at(5, 0)), 5);
  assert.equal(distance(at(3, 2), at(3, 4)), 2);
  const map = { cols: 5, rows: 1 };
  assert.equal(reachable(map, at(0, 0), 4, new Set()).size, 4);
  assert.equal(reachable(map, at(0, 0), 4, new Set([key(at(2, 0))])).size, 1);
});

test('players hit on d20 + Accuracy, enemies on d100, and both must beat Evasion', () => {
  const b = fight([unit('p', 'player', at(1, 1), { evasion: 30, accuracy: 2 }), unit('e', 'enemy', at(3, 1), { evasion: 55 })]);
  const [p, e] = b.units;
  assert.deepEqual([previewAttack(b, p, 0, e).sides, previewAttack(b, p, 0, e).chance], [20, 0.55]);
  assert.deepEqual([previewAttack(b, e, 0, p).sides, previewAttack(b, e, 0, p).chance], [100, 0.7]);
  assert.equal(previewAttack(b, p, 0, { ...e, evasion: 0 }).chance, 1, 'Evasion 0 is always hit');
  assert.equal(previewAttack(b, p, 0, { ...e, evasion: 200 }).chance, 0);
});

test('Armor and resistances can stop a hit completely, unless it has a Minimum', () => {
  const b = fight([unit('p', 'player', at(1, 1)), unit('e', 'enemy', at(3, 1), { armor: 1, electricRes: 9 })]);
  const [p, e] = b.units;
  assert.equal(previewAttack(b, p, 0, e).damage, 2);
  assert.equal(previewAttack(b, p, 0, e, { damage: 2 }).damage, 4);
  p.weapons[0].type = 'Electric';
  assert.equal(previewAttack(b, p, 0, e).damage, 0);
  assert.equal(findUnit(attack(b), 'e').durability, 10);
  p.weapons[0].minimum = 2;
  assert.equal(findUnit(attack(b), 'e').durability, 8);
  p.weapons[0].type = 'Heat';
  assert.equal(previewAttack(b, p, 0, e).damage, 3);
});

const turn = (b) => act(act(b, { type: 'endTurn' }), { type: 'endTurn' });
const attack = (b, weapon = 0, target = 'e') => act(b, { type: 'attack', unit: 'p', weapon, target });
const moveTo = (b, to) => act(b, { type: 'move', unit: 'p', to });

test('a turn is two actions: at most one Mobility, one Tactical, and a weapon in either place', () => {
  const start = () => fight([unit('p', 'player', at(1, 1), { overboost: 2, weapons: [weapon(), weapon(), weapon()] }), unit('e', 'enemy', at(5, 1), { durability: 99 })]);
  const lock = (b) => act(b, { type: 'lockOn', unit: 'p', target: 'e' });
  assert.throws(() => attack(attack(attack(start()), 1), 2), /no actions left/);
  assert.throws(() => attack(attack(start())), /already been used/, 'the same weapon twice');
  assert.throws(() => attack(lock(moveTo(start(), at(2, 1)))), /no actions left/);
  assert.throws(() => moveTo(attack(attack(start()), 1), at(2, 1)), /can't move/);
  assert.throws(() => lock(lock(start())), /already used/);
  attack(lock(start()));
  assert.throws(() => act(moveTo(start(), at(2, 1)), { type: 'overboost', unit: 'p', to: at(3, 1) }), /can't Overboost/);
});

test('a move can be interrupted by an attack, and both attacks of a weapon are one action', () => {
  let b = fight([unit('p', 'player', at(1, 1), { movement: 4, weapons: [weapon({ damage: [4, 1] })] }), unit('e', 'enemy', at(3, 3))]);
  b = attack(moveTo(b, at(2, 1)));
  b = attack(moveTo(b, at(3, 1)));
  assert.equal(findUnit(b, 'e').durability, 5);
  b = moveTo(b, at(5, 1));
  assert.equal(findUnit(b, 'p').moved, 4);
  assert.throws(() => moveTo(b, at(6, 1)), /can't move/);
});

test('Overboost goes Overboost + Movement in a straight line, then cools down for 3 turns', () => {
  const start = (e) => fight([unit('p', 'player', at(1, 1), { overboost: 3 }), unit('e', 'enemy', e)]);
  assert.throws(() => act(start(at(4, 1)), { type: 'overboost', unit: 'p', to: at(5, 1) }), /can't Overboost/, 'units block it');
  assert.throws(() => act(start(at(9, 9)), { type: 'overboost', unit: 'p', to: at(7, 1) }), /can't Overboost/);
  let b = act(start(at(9, 9)), { type: 'overboost', unit: 'p', to: at(6, 1) });
  assert.throws(() => moveTo(b, at(7, 1)), /can't move/);
  const die = [];
  for (let i = 0; i < 4; i++) { die.push(findUnit(b, 'p').cooldown); b = turn(b); }
  assert.deepEqual(die, [3, 2, 1, 0]);
});

test('Lock On adds 2 Accuracy, is limited by Targeting, and lasts until Disrupt', () => {
  let b = fight([
    unit('p', 'player', at(1, 1), { evasion: 50 }),
    unit('e', 'enemy', at(4, 1), { group: 'es', evasion: 50, tactical: [{ name: 'Disrupt', kind: 'disrupt' }] }), unit('f', 'enemy', at(4, 3), { group: 'es', evasion: 50 }),
  ]);
  const odds = (from, to) => previewAttack(b, findUnit(b, from), 0, findUnit(b, to)).chance;
  assert.equal(odds('p', 'e'), 0.5);
  b = act(b, { type: 'lockOn', unit: 'p', target: 'e' });
  assert.equal(odds('p', 'e'), 0.6);
  b = act(b, { type: 'endTurn' });
  assert.equal(odds('e', 'p'), 0.5);
  b = act(b, { type: 'lockOn', unit: 'f', target: 'p' });
  assert.equal(odds('f', 'p'), 0.6, 'enemies get 10 on the d100');
  const disrupted = act(b, { type: 'tactical', unit: 'e', index: 0 });
  assert.deepEqual([findUnit(disrupted, 'p').locks, findUnit(disrupted, 'f').locks], [[], ['p']]);
  b = act(act(b, { type: 'endTurn' }), { type: 'lockOn', unit: 'p', target: 'f' });
  assert.deepEqual(findUnit(b, 'p').locks, ['f'], 'Targeting 1 keeps only the new lock');
});

test('Stunned, Immobilized and Jammed block the right actions, and wear off after a turn', () => {
  const start = () => fight([unit('p', 'player', at(1, 1), { weapons: [weapon(), weapon({ melee: true, range: 1 }), weapon({ melee: true, range: 1, type: 'Heat' })] }), unit('e', 'enemy', at(2, 1), { durability: 99 })]);
  const suffer = (condition) => act(start(), { type: 'setCondition', unit: 'p', condition, on: true });
  assert.throws(() => attack(suffer('stunned')), /Stunned/);
  assert.throws(() => moveTo(suffer('stunned'), at(1, 2)), /can't move/);
  assert.throws(() => moveTo(suffer('immobilized'), at(1, 2)), /can't move/);
  attack(suffer('immobilized'));
  assert.throws(() => attack(suffer('jammed')), /Jammed/);
  attack(suffer('jammed'), 1);
  assert.throws(() => attack(suffer('jammed'), 2), /Jammed/);
  moveTo(suffer('jammed'), at(1, 2));
  assert.deepEqual(findUnit(act(suffer('stunned'), { type: 'endTurn' }), 'p').conditions, {});
});

test('Limited weapons run out until resupplied, and Disengage moves 2', () => {
  const one = { limited: 1, charges: 1 };
  let b = fight([unit('p', 'player', at(1, 1), { weapons: [weapon(one)], tactical: [{ name: 'Disengage', kind: 'disengage', distance: 2 }] }), unit('e', 'enemy', at(4, 1), { durability: 99 })]);
  b = turn(attack(b));
  assert.throws(() => attack(b), /out of charges/);
  assert.throws(() => act(b, { type: 'tactical', unit: 'p', index: 0, to: at(1, 4) }), /can't Disengage/);
  b = act(b, { type: 'tactical', unit: 'p', index: 0, to: at(1, 3) });
  attack(act(b, { type: 'resupply', unit: 'p' }));
});

const missile = (extra) => weapon({ range: 8, tags: ['Homing'], ...extra });

test('cover blocks direct fire, movement and sight, but Homing can go around it', () => {
  const b = fight([unit('p', 'player', at(1, 2), { scanning: 10, weapons: [weapon({ range: 8 }), missile()] }), unit('e', 'enemy', at(6, 2))]);
  const problem = (w, extra = {}) => previewAttack(b, { ...b.units[0], ...extra }, w, b.units[1]).problem;
  assert.deepEqual([problem(0), problem(1)], [null, null]);
  b.map.cover = [key(at(3, 2)), key(at(3, 1)), key(at(3, 3))];
  assert.match(problem(0), /can't see/);
  assert.equal(problem(1), null, 'Scanning finds it and the missile flies around');
  assert.match(problem(1, { scanning: 4 }), /hasn't picked up/);
  assert.match(problem(1, { weapons: [weapon(), missile({ range: 5 })] }), /reaches 5|around the cover/, 'the detour is longer than the range');
  b.map.cover = [key(at(5, 2))];
  assert.equal(problem(1), null, 'Homing also hits behind full cover');
  assert.equal(previewAttack(b, b.units[0], 1, b.units[1]).partial, false, 'with no Evasion bonus');
  b.map.cover = Array.from({ length: 11 }, (_, r) => key(at(5, r)));
  assert.match(problem(1), /around the cover/, 'but it needs a way around');
  const arcing = { weapons: [weapon({ range: 5, tags: ['Arcing'] })] };
  assert.equal(problem(0, arcing), null, 'Arcing goes over');
  assert.match(problem(0, { ...arcing, scanning: 2 }), /hasn't picked up/);
  b.map.cover = [key(at(2, 2))];
  assert.equal(problem(1), null, 'firing from cover is fine');
  assert.ok(!moveOptions(b, b.units[0]).has(key(at(2, 2))));
});

test('Lock On needs the enemy to be seen or scanned', () => {
  const b = fight([unit('p', 'player', at(1, 2)), unit('e', 'enemy', at(6, 2))]);
  b.map.cover = [key(at(3, 2))];
  assert.throws(() => act(b, { type: 'lockOn', unit: 'p', target: 'e' }), /hasn't picked up/);
  b.units[0].scanning = 5;
  act(b, { type: 'lockOn', unit: 'p', target: 'e' });
});

test('moving past an Opportunity weapon lets its owner attack, once a round', () => {
  const start = (n = 1, extra = {}) => fight([
    unit('p', 'player', at(1, 1), { movement: 6, durability: 5, ...extra }),
    unit('e', 'enemy', at(3, 2), { weapons: [weapon({ opportunity: n, range: 2 })] }),
  ]);
  assert.equal(moveTo(start(), at(2, 1)).pending, null, 'arriving next to it is safe');
  let b = moveTo(start(), at(6, 1));
  assert.equal(b.pending.unit, 'p');
  assert.equal(distance(findUnit(b, 'p').hex, at(3, 2)), 1, 'stopped as it steps away');
  assert.throws(() => act(b, { type: 'endTurn' }), /Opportunity/);
  const passed = act(b, { type: 'pass' });
  assert.deepEqual([findUnit(passed, 'p').hex, passed.pending], [at(6, 1), null]);
  b = act(b, { type: 'opportunity', unit: 'e', weapon: 0 });
  assert.deepEqual([findUnit(b, 'p').hex, findUnit(b, 'p').durability, findUnit(b, 'p').moved], [at(6, 1), 2, 5]);
  assert.equal(findUnit(b, 'e').used.weapons, 0, 'it does not use up a turn action');
  b.units[0].moved = 0;
  assert.equal(moveTo(b, at(1, 1)).pending, null, 'only once a round');
  const dead = act(moveTo(start(1, { durability: 1, failed: true, license: 0 }), at(6, 1)), { type: 'opportunity', unit: 'e', weapon: 0 });
  assert.deepEqual([dead.phase, dead.winner, dead.pending], ['over', 'enemy', null]);
  assert.equal(moveTo(start(2), at(2, 1)).pending, null, 'closing in is safe, even with Opportunity 2');
  b = moveTo(start(2), at(6, 1));
  assert.ok(b.pending, 'moving away is not');
});

test('Disengage and a safe route avoid Opportunity attacks', () => {
  const b = fight([
    unit('p', 'player', at(3, 1), { movement: 3, tactical: [{ name: 'Disengage', kind: 'disengage', distance: 2 }] }),
    unit('e', 'enemy', at(3, 2), { weapons: [weapon({ opportunity: 1 })] }),
  ]);
  assert.ok(moveOptions(b, b.units[0]).get(key(at(5, 1))).risk > 0);
  assert.equal(act(b, { type: 'tactical', unit: 'p', index: 0, to: at(5, 1) }).pending, null);
});

test('partial cover adds 20% Evasion against ranged attacks', () => {
  const b = fight([unit('p', 'player', at(1, 2), { evasion: 30, weapons: [weapon({ range: 9 }), weapon({ range: 9, melee: true })] }), unit('e', 'enemy', at(6, 2), { evasion: 10, weapons: [weapon({ range: 9 })] })]);
  b.rules.partialCoverEvasion = 20;
  const chance = (from, to, w = 0) => previewAttack(b, findUnit(b, from), w, findUnit(b, to)).chance;
  assert.equal(chance('p', 'e'), 0.9);
  b.map.partial = [key(at(5, 2))];
  assert.equal(chance('p', 'e'), 0.7);
  assert.equal(chance('p', 'e', 1), 0.9, 'melee ignores it');
  assert.equal(chance('e', 'p'), 0.7, 'it is not in front of the player');
  b.map.partial = [key(at(1, 2))];
  assert.equal(chance('e', 'p'), 0.5, 'standing in it counts');
});

test('fliers cross full cover without stopping on it, and melee cannot reach them', () => {
  const b = fight([unit('p', 'player', at(1, 2), { movement: 3, flying: true }), unit('e', 'enemy', at(1, 3), { weapons: [weapon({ melee: true, range: 1, opportunity: 1 }), weapon()] })]);
  b.map.cover = Array.from({ length: 11 }, (_, r) => key(at(2, r)));
  const reach = () => moveOptions(b, b.units[0]);
  assert.ok(reach().has(key(at(3, 2))));
  assert.ok(!reach().has(key(at(2, 2))));
  assert.equal(moveTo(b, at(3, 2)).pending, null, 'no melee Opportunity either');
  assert.match(previewAttack(b, b.units[1], 0, b.units[0]).problem, /flying/);
  assert.equal(previewAttack(b, b.units[1], 1, b.units[0]).problem, null);
  b.units[0].flying = false;
  assert.ok(!reach().has(key(at(3, 2))));
});

test('Spread hits a triangle with one damage roll and an attack roll each', () => {
  for (const t of triangles(at(5, 5), 2)) {
    assert.deepEqual(t.map((h) => distance(at(5, 5), h)).sort(), [1, 2, 2]);
    assert.equal(distance(t[1], t[2]), 1, 'three touching hexes');
  }
  const [near, a, z] = triangles(at(5, 5), 2)[0];
  const foe = (id, hex) => unit(id, 'enemy', hex, { group: 'es' });
  const shotgun = weapon({ range: 2, spread: 2, damage: ['1d6'] });
  const start = (dice) => ({ ...fight([unit('p', 'player', at(5, 5), { weapons: [shotgun] }), foe('e', near), foe('f', a), foe('g', z), foe('far', at(12, 5))]), dice });
  const b = start(1);
  assert.equal(spreadOptions(b, b.units[0], 0)[0].length, 3);
  const seen = new Set();
  for (let dice = 1; dice <= 60; dice++) {
    const after = attack(start(dice));
    const lost = after.units.slice(1).map((u) => 10 - u.durability);
    assert.equal(lost[3], 0);
    assert.deepEqual(lost.slice(0, 3), Array(3).fill(lost[0]), 'Evasion 0, so all are hit for the same roll');
    assert.equal(after.units[0].used.weapons, 1);
    seen.add(lost[0]);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4, 5, 6]);
  assert.throws(() => attack(start(1), 0, 'far'), /away/);
});

test('Burst deals falloff damage around the target, and evaded explosives deal half', () => {
  const grenade = weapon({ type: 'Explosive', range: 4, damage: [4], burst: 1, falloff: 2, tags: ['Arcing'] });
  const start = (evasion) => fight([
    unit('p', 'player', at(1, 1), { weapons: [grenade] }), unit('ally', 'player', at(4, 2)),
    ...[['e', at(4, 1)], ['f', at(5, 1)], ['g', at(7, 1)]].map(([id, hex]) => unit(id, 'enemy', hex, { group: 'es', evasion })),
  ]);
  const lost = (b) => ['e', 'f', 'g', 'ally'].map((id) => 10 - findUnit(b, id).durability);
  assert.deepEqual(burstTargets(start(0), start(0).units[0], 0, start(0).units[2]).map((x) => x.target.id), ['ally', 'f']);
  assert.deepEqual(lost(attack(start(0))), [4, 2, 0, 2], 'all hit, the ally included');
  assert.deepEqual(lost(attack(start(500))), [2, 1, 0, 2], 'the enemies evade');
  const tough = start(500);
  for (const u of tough.units) u.explosiveRes = 1;
  assert.deepEqual(lost(attack(tough)), [1, 0, 0, 1]);
  const close = start(0);
  close.units[0].hex = at(3, 1);
  assert.equal(findUnit(attack(close), 'p').durability, 8, 'too close, so it catches itself');
  const rifle = start(500);
  rifle.units[0].weapons = [weapon()];
  assert.deepEqual(lost(attack(rifle)), [0, 0, 0, 0], 'other damage types do nothing when they miss');
});

test('a Burst weapon can be aimed at an empty hex, to spare an ally', () => {
  const grenade = weapon({ type: 'Explosive', range: 4, damage: [4], burst: 1, falloff: 2, tags: ['Arcing'], limited: 3, charges: 3 });
  const b = fight([unit('p', 'player', at(1, 1), { weapons: [grenade, weapon()] }), unit('ally', 'player', at(2, 1)), unit('e', 'enemy', at(4, 1), { group: 'es' }), unit('f', 'enemy', at(6, 1), { group: 'es' })]);
  const throwAt = (hex, i = 0) => act(b, { type: 'attack', unit: 'p', weapon: i, hex });
  const after = throwAt(at(5, 1));
  assert.deepEqual(after.units.map((u) => u.durability), [10, 10, 8, 8]);
  assert.deepEqual([after.units[0].used.weapons, after.units[0].weapons[0].charges], [1, 2]);
  assert.deepEqual(previewBlast(b, b.units[0], 0, at(3, 1)).hits.map((x) => x.target.id), ['ally', 'e'], 'it warns about allies');
  assert.throws(() => throwAt(at(4, 1)), /standing there/);
  assert.throws(() => throwAt(at(7, 1)), /away/);
  assert.throws(() => throwAt(at(5, 1), 1), /target an enemy/);
  b.map.cover = [key(at(5, 1))];
  assert.throws(() => throwAt(at(5, 1)), /Full cover/);
});

test('a player at 0 Durability rolls a d10: it explodes on a 10, or limps on without two weapons', () => {
  const start = (dice, extra = {}) => ({
    ...fight([
      unit('e', 'enemy', at(1, 1), { group: 'es', weapons: [weapon({ damage: [50] })] }), unit('near', 'enemy', at(4, 2), { group: 'es', durability: 99 }), unit('far', 'enemy', at(8, 8), { group: 'es' }),
      unit('p', 'player', at(4, 1), { license: 2, weapons: [weapon({ name: 'A' }), weapon({ name: 'B' }), weapon({ name: 'C' }), weapon({ name: 'Fists', unarmed: true }), weapon({ name: 'Shield', damage: [] })], ...extra }),
      unit('q', 'player', at(12, 1)),
    ]), dice,
  });
  const shoot = (b) => act(b, { type: 'attack', unit: 'e', weapon: 0, target: 'p' });
  let blown = 0;
  for (let dice = 1; dice <= 300; dice++) {
    const b = shoot(start(dice));
    const p = findUnit(b, 'p');
    const taken = 99 - findUnit(b, 'near').durability;
    if (alive(p)) {
      assert.deepEqual([p.durability, p.failed, taken], [3, true, 0], 'License 2 comes back with 3');
      const lost = p.weapons.filter((w) => w.lost).map((w) => w.name);
      assert.ok(lost.length === 2 && !lost.includes('Fists') && !lost.includes('Shield'));
    } else {
      blown++;
      assert.ok(taken >= 2 && taken <= 24, '2d12');
      assert.equal(findUnit(b, 'far').durability, 10);
    }
  }
  assert.ok(blown > 10 && blown < 60, `about 1 in 10, got ${blown} of 300`);
  for (let dice = 1; dice <= 20; dice++) assert.ok(!alive(findUnit(shoot(start(dice, { failed: true })), 'p')), 'the second time it always explodes');
  const enemy = act(fight([unit('p', 'player', at(1, 1), { weapons: [weapon({ damage: [50] })] }), unit('e', 'enemy', at(2, 1)), unit('f', 'enemy', at(5, 5))]), { type: 'attack', unit: 'p', weapon: 0, target: 'e' });
  assert.deepEqual([alive(findUnit(enemy, 'e')), findUnit(enemy, 'p').durability], [false, 10], 'enemies are just destroyed');
});

test('an explosion can set off another player, and a lost weapon cannot be used', () => {
  let b = fight([unit('e', 'enemy', at(1, 1), { weapons: [weapon({ damage: [50] })] }), unit('p', 'player', at(4, 1), { failed: true }), unit('q', 'player', at(5, 1), { failed: true, durability: 1 })]);
  b = act(b, { type: 'attack', unit: 'e', weapon: 0, target: 'p' });
  assert.deepEqual([b.phase, b.winner, b.log.filter((l) => l.text.includes('exploded')).length], ['over', 'enemy', 2]);
  const c = fight([unit('p', 'player', at(1, 1), { weapons: [weapon({ lost: true })] }), unit('e', 'enemy', at(3, 1))]);
  assert.throws(() => attack(c), /out of action/);
});

test('lost weapons are rolled on a d6, or a bigger die for more weapons, until two are hit', () => {
  const lose = (n, dice) => {
    const guns = Array.from({ length: n }, (_, i) => weapon({ name: `W${i + 1}` }));
    const b = { ...fight([unit('p', 'player', at(1, 1), { weapons: guns }), unit('e', 'enemy', at(9, 9))]), dice };
    const after = act(b, { type: 'setDurability', unit: 'p', value: 0 });
    return { p: findUnit(after, 'p'), text: after.log.at(-1).text };
  };
  for (const [n, die] of [[3, 'd6'], [7, 'd8']]) {
    for (let dice = 1; dice <= 30; dice++) {
      const { p, text } = lose(n, dice);
      if (!alive(p)) continue;
      const rolls = text.match(new RegExp(`\\(${die}: ([\\d, ]+)\\)`))[1].split(', ').map(Number);
      const lost = p.weapons.flatMap((w, i) => (w.lost ? [i + 1] : [])).sort();
      assert.deepEqual([...new Set(rolls.filter((x) => x <= n))].sort(), lost);
      assert.equal(lost.length, 2);
    }
  }
});

test('a Unique enemy can fail or explode at 0 Durability like a player', () => {
  const ends = new Set();
  for (let dice = 1; dice <= 60; dice++) {
    const b = { ...fight([unit('p', 'player', at(1, 1), { durability: 99, weapons: [weapon({ damage: [50] })] }), unit('e', 'enemy', at(2, 1), { unique: true })]), dice };
    const after = attack(b);
    const e = findUnit(after, 'e');
    const taken = 99 - findUnit(after, 'p').durability;
    ends.add(alive(e) ? 'failing' : 'exploded');
    if (alive(e)) assert.deepEqual([e.durability, taken], [2, 0]);
    else assert.ok(taken >= 1 && taken <= 12);
  }
  assert.equal(ends.size, 2);
});

test('the Shield Unit gives 1 Armor until the next turn, twice', () => {
  const wall = builds.find((x) => x.id === 'testudo-wall');
  let b = createBattle(game, { players: [wall], blocks: [{ name: 'A', enemies: ['ucam'] }] });
  b = act(b, { type: 'start' });
  const mine = () => findUnit(b, 'player-1');
  const next = () => { b = act(b, { type: 'endTurn' }); };
  if (actingGroup(b).side === 'enemy') next();
  const armor = mine().armor;
  for (let i = 0; i < 2; i++) {
    b = act(b, { type: 'tactical', unit: 'player-1', index: 0 });
    assert.equal(mine().armor, armor + 1);
    next();
    assert.equal(mine().armor, armor + 1, 'it lasts through the enemy turn');
    next();
    assert.equal(mine().armor, armor);
  }
  assert.throws(() => act(b, { type: 'tactical', unit: 'player-1', index: 0 }), /out of charges/);
  b = act(b, { type: 'resupply', unit: 'player-1' });
  act(b, { type: 'tactical', unit: 'player-1', index: 0 });
});

test('a weapon can inflict a condition on a hit, and its Accuracy is its own', () => {
  const start = (evasion) => fight([unit('p', 'player', at(1, 1), { weapons: [weapon({ inflicts: 'jammed' }), weapon({ accuracy: 2 })] }), unit('e', 'enemy', at(3, 1), { evasion })]);
  const b = attack(start(0));
  assert.deepEqual(findUnit(b, 'e').conditions, { jammed: true });
  assert.throws(() => act(act(b, { type: 'endTurn' }), { type: 'attack', unit: 'e', weapon: 0, target: 'p' }), /Jammed/);
  assert.deepEqual(findUnit(turn(b), 'e').conditions, {}, 'it lasts through the next turn');
  assert.deepEqual(findUnit(attack(start(500)), 'e').conditions, {}, 'a miss does nothing');
  const [p, e] = start(50).units;
  assert.deepEqual([0, 1].map((i) => previewAttack(start(50), p, i, e).chance), [0.5, 0.6]);
});

test('an enemy without a Scanning value gets the default', () => {
  const g = structuredClone(game);
  g.rules.combat.enemyScanning = 10;
  g.enemies[0].scanning = null;
  const b = createBattle(g, { players: [builds[0]], blocks: [{ name: 'A', enemies: [g.enemies[0].id] }] });
  assert.equal(b.units[1].scanning, 10);
});

test('a block acts together in any order, and only on its own turn', () => {
  let b = fight([unit('a', 'enemy', at(1, 1), { group: 'block' }), unit('b', 'enemy', at(1, 3), { group: 'block' }), unit('p', 'player', at(3, 1), { evasion: 1 })]);
  b = act(b, { type: 'move', unit: 'b', to: at(2, 3) });
  b = act(b, { type: 'attack', unit: 'a', weapon: 0, target: 'p' });
  b = act(b, { type: 'attack', unit: 'b', weapon: 0, target: 'p' });
  assert.throws(() => act(b, { type: 'move', unit: 'p', to: at(4, 1) }), /isn't p's turn/);
  assert.throws(() => act(b, { type: 'attack', unit: 'a', weapon: 0, target: 'b' }), /already been used/);
});

test('destroyed groups lose their turn, and the fight ends when a side is gone', () => {
  let b = fight([unit('p', 'player', at(1, 1)), unit('e', 'enemy', at(3, 1), { durability: 3 }), unit('f', 'enemy', at(3, 3))]);
  const before = structuredClone(b);
  const after = act(b, { type: 'attack', unit: 'p', weapon: 0, target: 'e' });
  assert.deepEqual(b, before, 'act leaves the old battle alone');
  b = act(after, { type: 'endTurn' });
  assert.equal(actingGroup(b).id, 'f');
  b = act(b, { type: 'setDurability', unit: 'f', value: 0 });
  assert.deepEqual([b.phase, b.winner], ['over', 'player']);
  b = act(b, { type: 'setDurability', unit: 'f', value: 2 });
  assert.equal(b.phase, 'fight');
});

test('an enemy with undecided stats cannot be fielded, but undecided Threat is fine', () => {
  const g = structuredClone(game);
  const cannon = g.enemies.find((e) => e.id === 'light-kinetic-cannon');
  Object.assign(cannon, { threat: null, evasion: null });
  assert.deepEqual(validateGame(g), []);
  assert.deepEqual(missingStats(cannon), ['Evasion']);
  assert.throws(() => createBattle(g, { players: [builds[0]], blocks: [{ name: 'A', enemies: [cannon.id] }] }), /still needs: Evasion/);
});

test('whole fights with the real data play out legally from any seed', () => {
  for (let seed = 1; seed <= 20; seed++) {
    let b = createBattle(game, {
      players: builds.slice(0, 4), seed,
      blocks: [{ name: 'UCAMs', enemies: ['ucam', 'ucam-disruptor'] }, { name: 'Guns', enemies: ['light-kinetic-cannon', 'light-kinetic-cannon', 'drone'] }],
    });
    assert.equal(new Set(b.units.map((u) => key(u.hex))).size, b.units.length);
    b = act(act(b, { type: 'scatterCover' }), { type: 'start' });
    assert.deepEqual([...b.order].sort(), b.groups.map((g) => g.id).sort());
    while (b.phase === 'fight' && b.round < 90) {
      for (const { id } of unitsIn(b, actingGroup(b)).filter(alive)) {
        const near = () => b.units.filter((u) => alive(u) && u.side !== findUnit(b, id).side).sort((x, y) => distance(x.hex, findUnit(b, id).hex) - distance(y.hex, findUnit(b, id).hex))[0];
        const best = [...moveOptions(b, findUnit(b, id)).values()].sort((x, y) => distance(x.hex, near().hex) - distance(y.hex, near().hex))[0];
        if (best) b = act(b, { type: 'move', unit: id, to: best.hex });
        for (let n = 0; b.pending; n++) {
          const [offer] = pendingOffers(b);
          assert.throws(() => act(b, { type: 'endTurn' }), /Opportunity/);
          b = act(b, n % 2 ? { type: 'pass' } : { type: 'opportunity', ...offer });
        }
        if (b.phase !== 'fight') break;
        if (!alive(findUnit(b, id))) continue;
        findUnit(b, id).weapons.forEach((w, i) => {
          for (const _ of w.damage) if (b.phase === 'fight' && !previewAttack(b, findUnit(b, id), i, near()).problem) b = act(b, { type: 'attack', unit: id, weapon: i, target: near().id });
        });
        if (b.phase !== 'fight') break;
      }
      const spots = b.units.filter(alive).map((u) => key(u.hex));
      assert.equal(new Set(spots).size, spots.length, 'two units share a hex');
      if (b.phase === 'fight') b = act(b, { type: 'endTurn' });
    }
    assert.equal(b.phase, 'over', `seed ${seed} never finished`);
  }
});
