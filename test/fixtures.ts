// Fixed units and battles, so tests keep passing while the real data is rebalanced.
import { readFile } from 'node:fs/promises';
import { fromCell } from '../sandbox/hex.ts';
import type { Battle, Build, Game, Hex, Side, Unit, UnitTactical, UnitWeapon } from '../sandbox/types.ts';

const read = async (name: string) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
export const realGame: Game = await read('game');
/** The real builds with an open budget, so price changes don't stop them from fighting. */
export const realBuilds: Build[] = (await read('builds')).map((b: Build) => ({ ...b, budget: 1e6 }));

export const at = fromCell;

export const weapon = (extra: Partial<UnitWeapon> = {}): UnitWeapon => ({
  name: 'Gun', type: 'Kinetic', range: 5, melee: false, damage: [3], effect: '', tags: [], opportunity: null, spread: null, burst: null, falloff: null, limited: null, charges: null,
  minimum: 0, accuracy: 0, inflicts: null, unarmed: false, lost: false, ...extra,
});

export const unit = (id: string, side: Side, hex: Hex, extra: Partial<Unit> = {}): Unit => {
  const u: Omit<Unit, 'fired'> = {
    id, name: id, group: id, side, hex, post: hex, style: null, threat: 0, durability: 10, maxDurability: 10, movement: 2, evasion: 0, armor: 0, heatRes: 0,
    explosiveRes: 0, electricRes: 0, flying: false, accuracy: 0, overboost: 0, overboostEvery: 3, cooldown: 0, targeting: 1, scanning: 0, reacted: 0, license: 1, failed: false, unique: false,
    boosts: [], patrols: false, alerted: true, locks: [], conditions: {}, tactical: [], systems: [], weapons: [weapon()], notes: [], moved: 0, used: { mobility: null, tactical: null, weapons: 0, systems: [] }, ...extra,
  };
  return { ...u, fired: u.weapons.map(() => 0) };
};

/** A fight already under way, with groups acting in the order given. */
export const fight = (units: Unit[], map: Partial<Battle['map']> = {}): Battle => {
  const ids = [...new Set(units.map((u) => u.group))];
  return {
    map: { cols: 15, rows: 11, cover: [], partial: [], ...map }, units,
    groups: ids.map((id) => ({ id, name: id, side: units.find((u) => u.group === id)!.side, rolls: [1] })),
    rules: { lockOnBonus: 2, unarmedDamage: 1, partialCoverEvasion: 20, enemyScanning: 10, explosionBurst: 1 },
    phase: 'fight', round: 1, order: ids, turn: 0, dice: 1, winner: null, pending: null, log: [],
  };
};

export const DISENGAGE: UnitTactical = { name: 'Disengage', kind: 'disengage', distance: 2, text: '' };
export const DISRUPT: UnitTactical = { name: 'Disrupt', kind: 'disrupt', text: '' };
