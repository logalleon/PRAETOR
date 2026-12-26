import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { act, actingGroup, alive, createBattle, findUnit, missingStats, moveOptions, previewAttack, unitsIn } from '../sandbox/combat.js';
import { distance, fromCell, key, reachable, toCell } from '../sandbox/hex.js';
import { validateGame } from '../sandbox/engine.js';

const game = JSON.parse(await readFile(new URL('../data/game.json', import.meta.url), 'utf8'));
const builds = JSON.parse(await readFile(new URL('../data/builds.json', import.meta.url), 'utf8'));

// Fixed units, so these tests keep passing while the real data is rebalanced.
const weapon = (extra) => ({ name: 'Gun', type: 'Kinetic', range: 5, damage: [3], effect: '', tags: [], limited: null, charges: null, ...extra });
const unit = (id, side, hex, extra = {}) => {
  const u = {
    id, name: id, group: id, side, hex, threat: 0, durability: 10, maxDurability: 10, movement: 2, evasion: 0, armor: 0, heatRes: 0,
    explosiveRes: 0, electricRes: 0, accuracy: 0, overboost: 0, overboostEvery: 3, cooldown: 0, targeting: 1,
    locks: [], conditions: {}, tactical: [], weapons: [weapon()], notes: [], moved: 0, used: { mobility: null, tactical: null, weapons: 0 }, ...extra,
  };
  return { ...u, fired: u.weapons.map(() => 0) };
};
/** A fight already under way, with groups acting in the order given. */
const fight = (units) => {
  const ids = [...new Set(units.map((u) => u.group))];
  return {
    map: { cols: 15, rows: 11 }, units, groups: ids.map((id) => ({ id, name: id, side: units.find((u) => u.group === id).side, rolls: [1] })),
    rules: { lockOnBonus: 2 }, phase: 'fight', round: 1, order: ids, turn: 0, dice: 1, winner: null, log: [],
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

test('players hit on d20 + Accuracy, enemies on d100, and both match or exceed', () => {
  const b = fight([unit('p', 'player', at(1, 1), { evasion: 30, accuracy: 2 }), unit('e', 'enemy', at(3, 1), { evasion: 55 })]);
  const [p, e] = b.units;
  assert.deepEqual([previewAttack(b, p, 0, e).sides, previewAttack(b, p, 0, e).chance], [20, 0.6]);
  assert.deepEqual([previewAttack(b, e, 0, p).sides, previewAttack(b, e, 0, p).chance], [100, 0.71]);
  assert.equal(previewAttack(b, p, 0, { ...e, evasion: 0 }).chance, 1, 'Evasion 0 is always hit');
  assert.equal(previewAttack(b, p, 0, { ...e, evasion: 200 }).chance, 0);
});

test('resistances reduce their own damage type, to a minimum of 1', () => {
  const b = fight([unit('p', 'player', at(1, 1)), unit('e', 'enemy', at(3, 1), { armor: 1, electricRes: 9 })]);
  const [p, e] = b.units;
  assert.equal(previewAttack(b, p, 0, e).damage, 2);
  assert.equal(previewAttack(b, p, 0, e, { damage: 2 }).damage, 4);
  p.weapons[0].type = 'Electric';
  assert.equal(previewAttack(b, p, 0, e).damage, 1);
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
  assert.equal(odds('p', 'e'), 0.55);
  b = act(b, { type: 'lockOn', unit: 'p', target: 'e' });
  assert.equal(odds('p', 'e'), 0.65);
  b = act(b, { type: 'endTurn' });
  assert.equal(odds('e', 'p'), 0.51);
  b = act(b, { type: 'lockOn', unit: 'f', target: 'p' });
  assert.equal(odds('f', 'p'), 0.61, 'enemies get 10 on the d100');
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
    b = act(b, { type: 'start' });
    assert.deepEqual([...b.order].sort(), b.groups.map((g) => g.id).sort());
    while (b.phase === 'fight' && b.round < 90) {
      for (const { id } of unitsIn(b, actingGroup(b)).filter(alive)) {
        const near = () => b.units.filter((u) => alive(u) && u.side !== findUnit(b, id).side).sort((x, y) => distance(x.hex, findUnit(b, id).hex) - distance(y.hex, findUnit(b, id).hex))[0];
        const best = [...moveOptions(b, findUnit(b, id)).values()].sort((x, y) => distance(x.hex, near().hex) - distance(y.hex, near().hex))[0];
        if (best) b = act(b, { type: 'move', unit: id, to: best.hex });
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
