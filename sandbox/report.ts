// Prints every saved build with its current numbers. Usage: npm run report
import { readFile } from 'node:fs/promises';
import { assemble, validateGame, validateBuilds } from './engine.ts';
import type { Build, Game } from './types.ts';

const read = async (name: string) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const [game, builds]: [Game, Build[]] = [await read('game'), await read('builds')];
const errors = [...validateGame(game), ...validateBuilds(builds)];
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

const units = builds.map((b) => assemble(game, b));
console.table(Object.fromEntries(units.map((u) => [u.name, {
  Cost: u.cost, Saved: u.saved, Threat: `${u.threat}/${u.threatCap ?? '-'}`, Draw: `${u.draw}/${u.capacity}`,
  Durability: u.durability, 'Armor/Heat/Expl': `${u.armor}/${u.heatRes}/${u.explosiveRes}`,
  Evasion: `${u.evasion}%`, Move: u.movement, Overboost: u.overboost, Damage: u.damage, Legal: u.legal ? 'yes' : 'NO',
}])));
for (const u of units.filter((x) => !x.legal)) console.log(`${u.name}: ${u.problems.join('; ')}`);
