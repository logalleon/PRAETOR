import assert from 'node:assert/strict';
import { test } from 'vitest';
import { act, createBattle, findUnit, moveOptions, previewAttack, systemsTargets } from '../sandbox/combat.ts';
import { key } from '../sandbox/hex.ts';
import type { Battle, UnitSystems } from '../sandbox/types.ts';
import { at, fight, realBuilds, realGame, unit } from './fixtures.ts';

const TELEMETRY: UnitSystems = { name: 'Telemetry', text: '', kind: 'boost', side: 'ally', range: 3, stat: 'evasion', add: 10, lasts: 'yourNextTurn' };
const JAM: UnitSystems = { name: 'Jam', text: '', kind: 'boost', side: 'enemy', range: 6, stat: 'evasion', add: -10, lasts: 'nextAttack' };
const LEAD: UnitSystems = { name: 'Lead', text: '', kind: 'boost', side: 'ally', range: 3, stat: 'movement', add: 1, lasts: 'theirNextTurn' };
const PULL: UnitSystems = { name: 'Pull', text: '', kind: 'pull', side: 'any', range: 3, distance: 1 };

/** The support unit "s" acts first, then its ally "p", then the enemy "e". */
const start = (systems: UnitSystems, map: Partial<Battle['map']> = {}) => fight([
  unit('s', 'player', at(3, 3), { systems: [systems] }),
  unit('p', 'player', at(5, 3), { evasion: 20 }),
  unit('e', 'enemy', at(3, 6), { evasion: 20, durability: 99 }),
], map);
const use = (b: Battle, target: string) => act(b, { type: 'systems', unit: 's', index: 0, target });
const end = (b: Battle) => act(b, { type: 'endTurn' });

test('Systems are free, once per turn, and only on the right side and in range', () => {
  const b = use(start(TELEMETRY), 'p');
  assert.deepEqual(findUnit(b, 's').used, { mobility: null, tactical: null, weapons: 0, systems: ['Telemetry'] });
  assert.throws(() => use(b, 'p'), /Already used/);
  assert.throws(() => use(start(TELEMETRY), 'e'), /Choose an ally/);
  assert.throws(() => use(start(TELEMETRY), 's'), /Choose an ally/);
  assert.throws(() => use(start({ ...TELEMETRY, range: 1 }), 'p'), /2 hexes away/);
  assert.throws(() => use(end(start(TELEMETRY)), 'p'), /isn't/);
  const stunned = start(TELEMETRY);
  findUnit(stunned, 's').conditions.stunned = true;
  assert.throws(() => use(stunned, 'p'), /Stunned/);
});

test('Systems work after both actions are spent', () => {
  let b = act(start(TELEMETRY), { type: 'move', unit: 's', to: at(4, 3) });
  b = act(b, { type: 'attack', unit: 's', weapon: 0, target: 'e' });
  assert.equal(findUnit(use(b, 'p'), 'p').evasion, 30);
});

test("a change until the user's next turn covers everyone else's turns", () => {
  let b = end(use(start(TELEMETRY), 'p'));
  assert.equal(findUnit(b, 'p').evasion, 30, "the ally's own turn");
  b = end(b);
  assert.equal(previewAttack(b, findUnit(b, 'e'), 0, findUnit(b, 'p')).evasion, 30, "the enemy's turn");
  b = end(b);
  assert.equal(findUnit(b, 'p').evasion, 20);
  assert.equal(systemsTargets(b, findUnit(b, 's'), TELEMETRY)[0].problem, null, 'ready again');
});

test('a change still ends if its user is destroyed', () => {
  let b = end(use(start(TELEMETRY), 'p'));
  b = act(b, { type: 'setDurability', unit: 's', value: 1 });
  b = structuredClone(b);
  findUnit(b, 's').durability = 0;
  b = end(end(b));
  assert.equal(findUnit(b, 'p').evasion, 20);
});

test('a change to the next attack goes away after one attack, hit or miss', () => {
  const b = use(start(JAM), 'e');
  assert.equal(previewAttack(b, findUnit(b, 's'), 0, findUnit(b, 'e')).evasion, 10);
  const after = act(b, { type: 'attack', unit: 's', weapon: 0, target: 'e' });
  assert.equal(findUnit(after, 'e').evasion, 20);
  assert.equal(findUnit(end(end(b)), 'e').evasion, 10, 'it waits for that attack');
});

test("Evasion can't go below 0", () => {
  const b = start(JAM);
  findUnit(b, 'e').evasion = 0;
  const jammed = use(b, 'e');
  assert.equal(previewAttack(jammed, findUnit(jammed, 's'), 0, findUnit(jammed, 'e')).evasion, 0);
});

test('extra movement lasts through the next turn of the ally', () => {
  let b = end(use(start(LEAD), 'p'));
  assert.ok(moveOptions(b, findUnit(b, 'p')).has(key(at(8, 3))), '3 hexes instead of 2');
  b = end(b);
  assert.equal(findUnit(b, 'p').movement, 2);
});

test("a pull moves its target closer, and doesn't push it into anything", () => {
  const b = use(start(PULL), 'p');
  assert.deepEqual(findUnit(b, 'p').hex, at(4, 3));
  assert.equal(findUnit(b, 'p').moved, 0);
  const adjacent = start(PULL);
  findUnit(adjacent, 'p').hex = at(4, 3);
  assert.throws(() => use(adjacent, 'p'), /Can't be pulled/);
  assert.throws(() => use(start(PULL, { cover: [key(at(4, 3))] }), 'p'), /Can't be pulled/, 'full cover is in the way');
});

test('two targets means two uses, on different units', () => {
  const b = start({ ...TELEMETRY, targets: 2 });
  b.units.push(unit('q', 'player', at(2, 3), { group: 'p' }));
  const once = use(b, 'p');
  assert.throws(() => use(once, 'p'), /Already has Telemetry/);
  assert.throws(() => use(use(once, 'q'), 'q'), /Already used/);
});

test('the real Corvus controller gets its three Systems, and the rest stay by hand', () => {
  const players = realBuilds.filter((b) => b.id.startsWith('corvus'));
  const [u] = createBattle(realGame, { players, blocks: [{ name: 'Block', enemies: ['ucam'] }] }).units;
  assert.deepEqual(u.systems.map((s) => s.name).sort(), ['Lead the way', 'Shared telemetry', 'Soft jam']);
  assert.ok(u.notes.every((n) => !u.systems.some((s) => s.name === n.name)));
});
