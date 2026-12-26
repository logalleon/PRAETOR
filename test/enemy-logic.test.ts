import { test } from 'vitest';
import assert from 'node:assert/strict';
import { act, alive, canSee, createBattle, findUnit } from '../sandbox/combat.ts';
import { isEnemyChoice, nextAction } from '../sandbox/enemy-logic.ts';
import { STYLES } from '../sandbox/enemy-styles.ts';
import { distance, key } from '../sandbox/hex.ts';
import type { Action, Battle, Hex, StyleId, Unit } from '../sandbox/types.ts';
import { DISRUPT, at, fight, realBuilds as builds, realGame as game, unit, weapon } from './fixtures.ts';

const tough = { durability: 20, maxDurability: 20, movement: 3, scanning: 10 };
const foe = (id: string, style: StyleId, hex: Hex, extra: Partial<Unit> = {}) => unit(id, 'enemy', hex, { ...tough, group: 'enemy', style, ...extra });
const player = (id: string, hex: Hex, extra: Partial<Unit> = {}) => unit(id, 'player', hex, { ...tough, ...extra });
const styles = Object.keys(STYLES) as StyleId[];

/** Play the block's whole turn. Returns the battle at the end of it and the actions taken. */
const playTurn = (b: Battle) => {
  const actions: Action[] = [];
  for (;;) {
    const action = nextAction(b);
    if (!action || action.type === 'endTurn') return { b, actions };
    actions.push(action);
    assert.ok(actions.length < 50, 'the turn never ends');
    b = act(b, action);
  }
};
const targets = (actions: Action[]) => actions.filter((a) => a.type === 'attack').map((a) => a.target);

test('a person decides on player turns, and when an enemy provokes a player', () => {
  const b = fight([foe('e', 'ravager', at(5, 5)), player('p', at(7, 5))]);
  assert.equal(isEnemyChoice(b), true);
  const theirs = act(b, { type: 'endTurn' });
  assert.deepEqual([isEnemyChoice(theirs), nextAction(theirs)], [false, null]);
  const waiting = act(fight([foe('e', 'ravager', at(5, 5)), player('p', at(6, 5), { weapons: [weapon({ opportunity: 1 })] })]), { type: 'move', unit: 'e', to: at(3, 5) });
  assert.deepEqual([waiting.pending?.unit, nextAction(waiting)], ['e', null]);
});

test('enemies take an Opportunity attack, unless Armor would stop it', () => {
  const start = (armor: number) => {
    const b = act(fight([foe('e', 'ravager', at(5, 5), { weapons: [weapon({ opportunity: 1 })] }), player('p', at(6, 5), { armor })]), { type: 'endTurn' });
    return nextAction(act(b, { type: 'move', unit: 'p', to: at(9, 5) }));
  };
  assert.deepEqual(start(0), { type: 'opportunity', unit: 'e', weapon: 0 });
  assert.deepEqual(start(3), { type: 'pass' });
});

test('every style finishes a target off, and skips one it cannot hurt', () => {
  for (const style of styles) {
    const start = (a: Partial<Unit>, b: Partial<Unit>) => fight([foe('e', style, at(5, 5), { movement: 0 }), player('a', at(8, 5), a), player('b', at(8, 6), b)]);
    assert.deepEqual(targets(playTurn(start({}, { durability: 2, failed: true })).actions), ['b'], `${style} finishes`);
    assert.deepEqual(targets(playTurn(start({ armor: 9, threat: 9, durability: 5 }, {})).actions), ['b'], `${style} skips Armor`);
    assert.deepEqual(targets(playTurn(start({ armor: 9 }, { armor: 9 })).actions), [], `${style} doesn't waste shots`);
  }
});

test('explosions that would catch their own side are not used', () => {
  const bomb = weapon({ type: 'Explosive', burst: 1, falloff: 2, tags: ['Arcing'] });
  const start = (ally: Hex) => fight([foe('e', 'launcher', at(3, 5), { movement: 0, weapons: [bomb] }), foe('ally', 'sentinel', ally, { movement: 0, weapons: [] }), player('p', at(7, 5))]);
  const fired = (b: Battle) => playTurn(b).actions.filter((a) => a.type === 'attack');
  assert.equal(fired(start(at(12, 9))).length, 1);
  const near = playTurn(start(at(6, 5))).b;
  assert.equal(findUnit(near, 'ally').durability, 20);
});

test('a Ravager charges the closest player, and passes over one behind full cover', () => {
  const { b, actions } = playTurn(fight([foe('e', 'ravager', at(2, 5)), player('p', at(9, 5)), player('q', at(13, 5))]));
  assert.equal(distance(findUnit(b, 'e').hex, at(9, 5)), 4);
  assert.deepEqual(targets(actions), ['p']);
  const wall = [at(4, 4), at(4, 5), at(4, 6)].map(key);
  const hidden = playTurn(fight([foe('e', 'ravager', at(2, 5)), player('p', at(5, 5)), player('q', at(6, 10))], { cover: wall }));
  assert.ok(distance(findUnit(hidden.b, 'e').hex, at(6, 10)) < distance(at(2, 5), at(6, 10)));
});

test('a Launcher Locks On and fires, and backs away when a player is close', () => {
  const start = (p: Hex) => fight([foe('e', 'launcher', at(6, 5), { weapons: [weapon({ range: 8 })] }), player('p', p)]);
  assert.deepEqual(playTurn(start(at(14, 5))).actions.map((a) => a.type), ['lockOn', 'attack']);
  assert.ok(distance(findUnit(playTurn(start(at(7, 5))).b, 'e').hex, at(7, 5)) > 3);
});

test('a Sentinel stays near its post', () => {
  let b = fight([foe('e', 'sentinel', at(2, 5)), player('p', at(12, 5))]);
  for (let i = 0; i < 3; i++) b = act(act(playTurn(b).b, { type: 'endTurn' }), { type: 'endTurn' });
  assert.ok(distance(findUnit(b, 'e').hex, at(2, 5)) <= 2);
});

test('a Swarm picks one target and spreads out', () => {
  const drones = [at(2, 3), at(2, 5), at(2, 7)].map((h, i) => foe(`d${i}`, 'swarm', h, { movement: 6, flying: true }));
  const { b, actions } = playTurn(fight([...drones, player('p', at(8, 5)), player('weak', at(9, 8), { durability: 12 })]));
  assert.deepEqual([...new Set(targets(actions))], ['weak']);
  const spots = b.units.filter((u) => u.side === 'enemy').map((u) => u.hex);
  assert.ok(spots.every((x, i) => spots.every((y, j) => i === j || distance(x, y) > 1)));
});

test('a Hunter goes for whoever is alone, then gets out of sight', () => {
  const cover = [at(4, 4), at(4, 5)].map(key);
  const { b, actions } = playTurn(fight([foe('e', 'hunter', at(4, 6)), player('p', at(7, 2)), player('q', at(8, 2)), player('lone', at(9, 6))], { cover }));
  assert.deepEqual(targets(actions), ['lone']);
  assert.equal(actions.at(-1)?.type, 'move', 'attack, then move');
  assert.ok(!canSee(b, at(9, 6), findUnit(b, 'e').hex) || !canSee(b, at(7, 2), findUnit(b, 'e').hex));
});

test('a Disruptor clears locks first, then puts conditions on the highest Threat', () => {
  const dart = weapon({ name: 'Dart', damage: [1], inflicts: 'jammed' });
  const start = (conditions: Unit['conditions']) => fight([
    foe('e', 'disruptor', at(5, 5), { weapons: [weapon(), dart], tactical: [DISRUPT] }),
    player('p', at(9, 4), { locks: ['e'], conditions }), player('big', at(9, 6), { threat: 4, conditions }),
  ]);
  const { actions } = playTurn(start({}));
  assert.deepEqual(actions.map((a) => a.type), ['tactical', 'attack']);
  assert.deepEqual(actions[1], { type: 'attack', unit: 'e', weapon: 1, target: 'big' });
  assert.deepEqual(playTurn(start({ jammed: true })).actions[1], { type: 'attack', unit: 'e', weapon: 0, target: 'big' }, 'it does not repeat a condition');
});

test('a patrolling machine keeps to its route until a player is in Scanning range or attacks it', () => {
  const start = (scanning: number, extra: Partial<Unit> = {}) => fight([
    foe('e', 'swarm', at(3, 5), { patrols: true, alerted: false, scanning, ...extra }), foe('f', 'swarm', at(1, 5), { patrols: true, alerted: false, scanning: 0 }), player('p', at(12, 5), { weapons: [weapon({ range: 20 })] }),
  ]);
  const round = (b: Battle) => act(act(playTurn(b).b, { type: 'endTurn' }), { type: 'endTurn' });
  let b = start(4);
  const seen = new Set();
  for (let i = 0; i < 6; i++) { b = round(b); seen.add(key(findUnit(b, 'e').hex)); assert.ok(distance(findUnit(b, 'e').hex, at(3, 5)) <= 3); }
  assert.ok(seen.size > 1, 'it moves about');
  assert.deepEqual(b.units.map((u) => u.alerted), [false, false, true]);
  assert.ok(act(start(9), { type: 'endTurn' }).units[1].alerted, 'its Scanning also wakes its block');
  const shot = act(act(start(4), { type: 'endTurn' }), { type: 'attack', unit: 'p', weapon: 0, target: 'e' });
  assert.ok(shot.units[0].alerted);
  const passing = act(start(2), { type: 'endTurn' });
  Object.assign(passing.units[2], { hex: at(0, 8), movement: 8 });
  passing.units[0].hex = at(3, 6);
  assert.ok(act(passing, { type: 'move', unit: 'p', to: at(7, 8) }).units[0].alerted, 'passing through is enough');
  assert.ok(targets(playTurn(start(9, { alerted: true, weapons: [weapon({ range: 9 })] })).actions).length);
  assert.deepEqual(playTurn(start(4, { movement: 0 })).actions.filter((a) => 'unit' in a && a.unit === 'e'), [], 'a turret just waits');
});

test('whole fights with the real data are legal and end, whatever the style', () => {
  for (const style of styles) {
    let ended = 0;
    for (let seed = 1; seed <= 4; seed++) {
      let b = createBattle(game, {
        players: builds.slice(0, 4), seed,
        blocks: [{ name: 'A', enemies: ['ucam', 'ucam', 'ucam-heavy'] }, { name: 'B', enemies: ['ucam-disruptor', 'drone', 'light-kinetic-cannon'] }],
      });
      b = act(b, { type: 'scatterCover' });
      for (const u of b.units) u.style = u.side === 'enemy' ? style : 'ravager';
      b = act(b, { type: 'start' });
      while (b.phase === 'fight' && b.round < 60) b = act(b, nextAction(b, ['enemy', 'player'])!);
      if (b.phase === 'over') ended++;
      assert.ok(b.units.some((u) => !alive(u)));
    }
    assert.ok(ended >= 3, `${style}: only ${ended} of 4 fights ended`);
  }
});
