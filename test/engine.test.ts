import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assemble, averageDamage, parseDamage, threatPremium, formulaPrice, validateGame, validateBuilds, weaponFits } from '../sandbox/engine.ts';
import type { Bonus, Build, Game, Part, PartType, Slot, Weapon } from '../sandbox/types.ts';

// A small fixed ruleset, so these tests keep passing while the real data is rebalanced.
const part = (id: string, type: PartType, extra: object) => ({ id, name: id, part: type, role: null, durability: 2, threat: 0, price: 1000, traits: [], bonuses: [], ...extra }) as unknown as Part;
const weapon = (id: string, size: Slot, extra: Partial<Weapon> = {}): Weapon => ({ id, name: id, size, type: 'Kinetic', range: 3, damage: [2], threat: 0, price: 500, effect: '', ...extra });
const makeGame = (): Game => ({
  rules: {
    startingBudget: 20000, overboostCap: 4, coreCountsAs: 2, threatCapScope: 'mech',
    licenses: [{ name: 'I', price: 0, threatCap: 6 }, { name: 'V', price: 1, threatCap: null }],
    pricing: { core: 500, perCapacity: 500, head: 1500, mountpoints: 2500, mobility: 2500, roleTag: 500, weapon: { Light: 1000, Medium: 1500, Heavy: 2500 }, headExtra: 500, energyExtra: 500, explosiveExtra: 500, threat: { perPoint: 2000, highAbove: 10, perHighPoint: 3000 } },
  },
  parts: [
    part('core', 'core', {
      role: 'Velox', capacity: 6, armor: 0, heatRes: 0, explosiveRes: 0, overboostMax: 4,
      bonuses: [
        { count: 2, name: 'light', type: 'passive', text: '', effects: [{ stat: 'damage', add: 1, sizes: ['Light'] }] },
        { count: 4, name: 'evade', type: 'passive', text: '', effects: [{ stat: 'evasion', add: 10 }] },
      ],
    }),
    part('any', 'core', { role: 'Any', capacity: 12, armor: 1, heatRes: 0, explosiveRes: 0, overboostMax: 2 }),
    part('head', 'head', { draw: 1, role: 'Velox' }),
    part('arms', 'mountpoints', { draw: 2, slots: ['Medium', 'Medium'] }),
    part('big-arms', 'mountpoints', { draw: 5, slots: ['Heavy', 'Unique'], integrated: ['blade'] }),
    part('legs', 'mobility', { draw: 2, role: 'Velox', movement: 3, evasion: 20 }),
  ],
  weapons: [
    weapon('smg', 'Light'), weapon('rifle', 'Medium', { damage: [4] }), weapon('railgun', 'Heavy', { damage: [9], threat: 6 }),
    weapon('twin', 'Light', { damage: [1, 1], threat: 2 }), weapon('blade', 'Unique', { damage: [6], price: 0 }),
    weapon('shield', 'Medium', { type: null, damage: [], effects: [{ stat: 'armor', add: 1 }] }),
  ],
});
const build = (extra: Partial<Build> = {}, parts: Build['parts'] = {}): Build => ({
  id: 'b', name: 'b', license: 'I', budget: null, coreRole: null, weapons: ['smg', 'smg'], ...extra,
  parts: { core: 'core', head: 'head', mountpoints: 'arms', mobility: 'legs', ...parts },
});

test('the ultralight example in the rules has Overboost 3', () => {
  const u = assemble(makeGame(), build());
  assert.deepEqual([u.capacity, u.draw, u.underweight, u.overboost, u.legal], [6, 5, 2, 3, true]);
  assert.equal(u.burst, 6);
});

test('durability adds up across all parts', () => assert.equal(assemble(makeGame(), build()).durability, 8));

test('the Core counts twice, so Core + 2 matching parts reaches the 4 bonus', () => {
  const u = assemble(makeGame(), build());
  assert.equal(u.roleCounts.Velox, 4);
  assert.equal(u.evasion, 30);
  const g = makeGame();
  g.rules.coreCountsAs = 1;
  assert.equal(assemble(g, build()).evasion, 20);
});

test('a "choose one weapon" bonus goes to one weapon, on every attack it makes', () => {
  assert.equal(assemble(makeGame(), build()).damage, 5);
  assert.deepEqual(assemble(makeGame(), build({ weapons: ['smg', 'twin'] })).weapons.map((w) => w.damage), [[2], [2, 2]]);
  assert.equal(assemble(makeGame(), build({ weapons: ['rifle', null] })).damage, 4);
});

test('Heavy slot with a Light weapon is 2 Underweight; empty and Unique slots give none', () => {
  const u = assemble(makeGame(), build({ coreRole: 'Velox', weapons: ['smg', null] }, { core: 'any', mountpoints: 'big-arms' }));
  assert.equal(u.underweight, 2);
  assert.deepEqual(u.weapons.map((w) => w.id), ['smg', 'blade']);
  assert.equal(assemble(makeGame(), build({ weapons: [null, null] })).underweight, 0);
});

test('Overboost stops at the Core maximum and at the overall cap', () => {
  assert.equal(assemble(makeGame(), build({ coreRole: 'Velox' }, { core: 'any' })).overboost, 2);
  const g = makeGame();
  g.rules.overboostCap = 1;
  assert.equal(assemble(g, build()).overboost, 1);
});

test('illegal builds say why', () => {
  const over = (b: Build, g = makeGame()) => assemble(g, b).problems.join(' | ');
  assert.match(over(build({}, { mountpoints: 'big-arms' })), /Draw 8 is over Capacity 6/);
  assert.match(over(build({ weapons: ['railgun', null] })), /doesn't fit Medium slot 1/);
  assert.match(over(build({ budget: 100 })), /over the \$100 budget/);
  assert.match(over(build({ weapons: ['twin', 'twin'] }), (() => { const g = makeGame(); g.rules.licenses[0].threatCap = 3; return g; })()), /Threat 4 is over/);
  assert.match(over(build({}, { core: 'any' })), /Choose a Role/);
  assert.match(over(build({}, { head: 'deleted' })), /Unknown head: deleted/);
  assert.match(over(build({ weapons: [null, null] })), /No weapon/);
});

test('the Threat cap can apply per item, and License V has none', () => {
  const g = makeGame();
  g.rules.licenses[0].threatCap = 3;
  g.rules.threatCapScope = 'item';
  assert.equal(assemble(g, build({ weapons: ['twin', 'twin'] })).legal, true);
  g.rules.threatCapScope = 'mech';
  assert.equal(assemble(g, build({ license: 'V', weapons: ['twin', 'twin'] })).legal, true);
});

test('weapon effects apply, and assembling never changes the game data', () => {
  const g = makeGame();
  const before = structuredClone(g);
  assert.equal(assemble(g, build({ weapons: ['shield', 'smg'] })).armor, 1);
  assert.deepEqual(g, before);
});

test('slot sizes', () => {
  const g = makeGame();
  assert.equal(weaponFits(g.weapons[0], 'Heavy'), true);
  assert.equal(weaponFits(g.weapons[2], 'Medium'), false);
  assert.equal(weaponFits(g.weapons[0], 'Unique'), false);
});

test('price formula', () => {
  const g = makeGame();
  const price = (item: Part | Weapon, extra: Partial<Weapon> = {}) => formulaPrice(g, { ...item, ...extra } as Part | Weapon);
  const [core, , head] = g.parts;
  const [smg] = g.weapons;
  assert.equal(price(core), 4000);
  assert.equal(price(head), 2500, 'base, Role tag and the Head extra');
  assert.deepEqual([price(smg), price(smg, { type: 'Heat' }), price(smg, { type: 'Electric' }), price(smg, { type: 'Explosive' })], [1000, 1500, 1500, 1500]);
  assert.equal(price(smg, { type: 'Explosive', threat: 1 }), 3500);
  assert.equal(price(smg, { size: 'Unique' }), null);
  assert.deepEqual([0, 1, 3, 10, 13].map((t) => threatPremium(g.rules.pricing, t)), [0, 2000, 6000, 20000, 29000]);
});

test('validation catches bad data', () => {
  const g = makeGame();
  Object.assign(g.parts[2], { draw: 'lots' });
  g.weapons[1].id = 'smg';
  assert.equal(validateGame(g).length, 2);
});

test('the real data files are valid', async () => {
  const read = async (n: string) => JSON.parse(await readFile(new URL(`../data/${n}.json`, import.meta.url), 'utf8'));
  assert.deepEqual(validateGame(await read('game')), []);
  assert.deepEqual(validateBuilds(await read('builds')), []);
});

test('damage can be dice, and bonuses add to them', () => {
  assert.deepEqual([averageDamage(4), averageDamage('1d6'), averageDamage('2d6+1')], [4, 3.5, 8]);
  for (const bad of ['d6', '1d0', '1d6+', '6', -1, null]) assert.equal(parseDamage(bad), null, String(bad));
  const g = makeGame();
  g.weapons[0].damage = ['1d6'];
  const u = assemble(g, build());
  assert.deepEqual(u.weapons.map((w) => w.damage), [['1d6+1'], ['1d6']]);
  assert.equal(u.damage, 8);
  g.weapons[0].damage = ['lots'];
  assert.equal(validateGame(g).length, 1);
});

test('other parts can add Evasion, and a Head can add Accuracy', () => {
  const g = makeGame();
  const base = assemble(g, build());
  Object.assign(g.parts.find((p) => p.id === build().parts.head)!, { evasion: 5, accuracy: 1 });
  const u = assemble(g, build());
  assert.deepEqual([u.evasion - base.evasion, u.accuracy - base.accuracy, u.licenseLevel], [5, 1, 1]);
});

const telemetry: Bonus = { count: 2, name: 'telemetry', type: 'systems', text: '', action: { kind: 'boost', side: 'ally', range: 3, stat: 'evasion', add: 10, lasts: 'yourNextTurn' } };

test('an active upgrade changes the bonus it names', () => {
  const g = makeGame();
  g.parts[0].bonuses = [telemetry, { count: 4, name: 'choir', type: 'upgrade', text: '', of: 'telemetry', set: { range: 5, targets: 2 } }];
  const action = (b: Build) => { const x = assemble(g, b).bonuses[0]; return x.type === 'systems' ? x.action : null; };
  assert.deepEqual(action(build()), { ...telemetry.action, range: 5, targets: 2 });
  g.parts.find((p) => p.id === 'legs')!.role = null;
  assert.deepEqual(action(build()), telemetry.action, 'only 3 of the 4 parts now');
});

test('validation checks that a bonus has the fields its type needs', () => {
  const errors = (b: object) => { const g = makeGame(); g.parts[0].bonuses = [b as Bonus]; return validateGame(g); };
  assert.deepEqual(errors(telemetry), []);
  assert.match(errors({ count: 2, name: 'x', text: '' })[0], /"type" must be one of/);
  assert.match(errors({ ...telemetry, action: undefined })[0], /side/);
  assert.match(errors({ ...telemetry, action: { ...telemetry.action, lasts: 'forever' } })[0], /"lasts"/);
  assert.match(errors({ ...telemetry, action: { ...telemetry.action, range: 0 } })[0], /"range"/);
  assert.match(errors({ count: 4, name: 'x', type: 'upgrade', text: '', of: 'nothing' })[0], /"of"/);
  assert.match(errors({ count: 2, name: 'x', type: 'triggered', text: '', effects: [] })[0], /passive/);
});
