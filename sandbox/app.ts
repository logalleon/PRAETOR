import {
  BONUS_TYPES, ROLES, SIZES, PART_TYPES, CONDITION_IDS, DAMAGE_TYPES,
  assemble, findEnemy, parseDamage, findPart, findWeapon, formulaPrice, mountedWeapons, weaponFits, validateGame,
} from './engine.ts';
import { STYLES } from './enemy-styles.ts';
import { createCombatView } from './combat-view.ts';
import type { DataFiles, FileName, Loaded } from './data-api.ts';
import type { Bonus, Build, BuildStat, Effect, Enemy, Game, Part, PartType, Role, Slot, Weapon } from './types.ts';

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Item = Part | Weapon | Enemy;
type Tab = 'loadout' | 'catalog' | 'rules' | 'combat';
type CatalogTab = PartType | 'weapon' | 'enemy';

const TYPE_NAMES: Record<PartType, string> = { core: 'Core', head: 'Head', mountpoints: 'Mountpoints', mobility: 'Mobility' };
const TYPE_TABS: Record<CatalogTab, string> = { core: 'Cores', head: 'Heads', mountpoints: 'Mountpoints', mobility: 'Mobility', weapon: 'Weapons', enemy: 'Enemies' };
const TABS: Record<Tab, string> = { loadout: 'Loadout', catalog: 'Catalog', rules: 'Rules', combat: 'Combat' };
const LABELS: Record<string, string> = {
  name: 'Name', manufacturer: 'Manufacturer', role: 'Role', capacity: 'Capacity', draw: 'Draw', durability: 'Durability',
  armor: 'Armor', heatRes: 'Heat Res', explosiveRes: 'Expl. Res', electricRes: 'Elec. Res', overboostMax: 'Overboost max', movement: 'Movement',
  evasion: 'Evasion %', slots: 'Slots', threat: 'Threat', price: 'Price $', size: 'Size', type: 'Type', range: 'Range', damage: 'Damage',
  targeting: 'Targeting', targets: 'Targets', scanning: 'Scanning', opportunity: 'Opportunity', spread: 'Spread', burst: 'Burst', falloff: 'Falloff', minimum: 'Minimum', accuracy: 'Accuracy', inflicts: 'Inflicts', style: 'Style', limited: 'Limited', tags: 'Tags',
};
const FIELDS: Record<CatalogTab | 'attack', string[]> = {
  core: ['capacity', 'durability', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'evasion', 'overboostMax', 'threat', 'price', 'role'],
  head: ['draw', 'durability', 'evasion', 'targeting', 'scanning', 'accuracy', 'threat', 'price', 'role'],
  mountpoints: ['draw', 'durability', 'evasion', 'threat', 'price', 'role', 'slots'],
  mobility: ['draw', 'durability', 'movement', 'evasion', 'threat', 'price', 'role'],
  weapon: ['damage', 'falloff', 'burst', 'minimum', 'range', 'accuracy', 'limited', 'spread', 'opportunity', 'threat', 'price', 'size', 'type', 'inflicts', 'tags'],
  enemy: ['threat', 'durability', 'movement', 'evasion', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'targeting', 'scanning', 'style'],
  attack: ['name', 'damage', 'range', 'type', 'falloff', 'burst', 'minimum', 'accuracy', 'limited', 'spread', 'opportunity', 'inflicts', 'tags'],
};
const isPart = (item: Item): item is Part => 'part' in item;

// ---------------------------------------------------------------- state

interface State {
  tab: Tab;
  catalog: CatalogTab;
  /** The working copy, with unsaved edits. This and the next two are null until the files load. */
  game: Game | null;
  /** What is in data/game.json. */
  savedGame: Game | null;
  /** The loadout on screen. */
  build: Build | null;
  /** What is in data/builds.json. */
  builds: Build[];
  /** The version of each file that the page's data comes from. */
  versions: Partial<Record<FileName, string>>;
  /** The newest version of each file the page has looked at. */
  seen: Partial<Record<FileName, string>>;
  fileErrors: string[];
  /** A game file that changed while there were unsaved edits here. */
  conflict: { version: string; data: Game } | null;
}
const state: State = {
  tab: 'loadout', catalog: 'core', game: null, savedGame: null, build: null, builds: [],
  versions: {}, seen: {}, fileErrors: [], conflict: null,
};

function loaded<T>(value: T | null): T {
  if (value === null) throw new Error("The data files haven't loaded yet");
  return value;
}
const theGame = () => loaded(state.game);
const savedGame = () => loaded(state.savedGame);
const theBuild = () => loaded(state.build);
const edited = () => !same(state.game, state.savedGame);

// ---------------------------------------------------------------- editable fields
// An input's data-path says what it edits: "item-id/field.path", or "rules/field.path".

const findItem = (game: Game, id: string): Item | undefined => findPart(game, id) ?? findWeapon(game, id) ?? findEnemy(game, id);
function itemOf(game: Game, id: string): Item {
  const item = findItem(game, id);
  if (!item) throw new Error(`There is no item "${id}"`);
  return item;
}

// A path can lead to any value in the data, so these two can't be typed. KINDS checks what goes in.
type Loose = any;
const follow = (root: Loose, keys: string[]): Loose => keys.reduce((o, k) => o?.[k], root);
const rootOf = (game: Game, id: string) => (id === 'rules' ? game.rules : findItem(game, id));
function read(game: Game, path: string): Loose {
  const [id, keys] = path.split('/');
  return follow(rootOf(game, id), keys.split('.'));
}
function write(game: Game, path: string, value: unknown) {
  const [id, keys] = path.split('/');
  const list = keys.split('.');
  const last = list.pop()!;
  follow(rootOf(game, id), list)[last] = value;
}

const number = (s: string) => (s.trim() !== '' && Number(s) >= 0 ? Number(s) : undefined);
// Each kind turns a value into text and back. parse returns undefined if the text isn't valid.
interface Kind { show: (value: Loose) => string; parse: (text: string) => unknown }
const signedNumber = (s: string) => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined);
const KINDS = {
  text: { show: (v) => v ?? '', parse: (s) => s },
  name: { show: (v) => v ?? '', parse: (s) => s.trim() || undefined },
  num: { show: (v) => String(v ?? ''), parse: number },
  signed: { show: (v) => String(v ?? ''), parse: signedNumber },
  cap: { show: (v) => String(v ?? ''), parse: (s) => (s.trim() === '' ? null : number(s)) },
  signedCap: { show: (v) => String(v ?? ''), parse: (s) => (s.trim() === '' ? null : signedNumber(s)) },
  tags: { show: (v) => (v ?? []).join(', '), parse: (s) => s.split(',').map((x) => x.trim()).filter(Boolean) },
  choice: { show: (v) => v ?? '', parse: (s) => s || null },
  damage: {
    show: (v) => v.join(' + '),
    parse: (s) => {
      if (!s.trim()) return [];
      // A plus right after dice belongs to them, as in 1d6+1.
      const hits = s.trim().split(/\s+\+\s*|(?<!d\d+)\+\s*/).map((x) => (/d/i.test(x) ? x.trim().toLowerCase() : number(x)));
      return hits.every((h) => h !== undefined && parseDamage(h)) ? hits : undefined;
    },
  },
  slots: {
    show: (v) => v.join(', '),
    parse: (s) => {
      const list = s.split(',').map((x) => x.trim().toLowerCase()).map((x) => [...SIZES, 'Unique'].find((n) => n.toLowerCase() === x));
      return list.includes(undefined) ? undefined : list;
    },
  },
} satisfies Record<string, Kind>;
type KindId = keyof typeof KINDS;
const kindOf = (el: HTMLElement): Kind => KINDS[el.dataset.kind as KindId];
const KIND_OF: Record<string, KindId> = { slots: 'slots', damage: 'damage', role: 'choice', type: 'choice', size: 'choice', name: 'name', manufacturer: 'text', limited: 'cap', opportunity: 'cap', spread: 'cap', burst: 'cap', falloff: 'cap', minimum: 'cap', accuracy: 'cap', evasion: 'cap', inflicts: 'choice', tags: 'tags' };
// An enemy's numbers can be blank, which means not decided yet.
const ENEMY_KIND: Record<string, KindId> = { name: 'name', manufacturer: 'text', threat: 'signedCap', damage: 'damage', type: 'choice', inflicts: 'choice', style: 'choice', tags: 'tags' };

function input(path: string, kind: KindId, label: string, extra = '') {
  const attrs = `data-path="${esc(path)}" data-kind="${kind}" aria-label="${esc(label)}" ${extra}`;
  const text = (KINDS[kind] as Kind).show(read(theGame(), path));
  if (kind === 'choice') {
    const field = path.split('/')[1].split('.').pop()!;
    const item = findItem(theGame(), path.split('/')[0]);
    const choices: Record<string, string[][]> = {
      role: [['', 'None'], ...ROLES.map((r) => [r, r]), ...(item && isPart(item) && item.part === 'core' ? [['Any', 'Any']] : [])],
      type: [...(path.includes('attacks') ? [] : [['', 'None']]), ...DAMAGE_TYPES.map((t) => [t, t])],
      inflicts: [['', 'None'], ...CONDITION_IDS.map((c) => [c, c[0].toUpperCase() + c.slice(1)])],
      style: [['', 'Not set'], ...Object.entries(STYLES).map(([k, s]) => [k, s.name])],
      size: (item && 'size' in item && item.size === 'Unique' ? ['Unique'] : SIZES).map((s) => [s, s]),
      threatCapScope: [['mech', 'The whole mech'], ['item', 'Each item']],
    };
    return `<select ${attrs}>${choices[field].map(([v, n]) => `<option value="${v}" ${v === text ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  }
  if (kind === 'text' && /text|effect/.test(path.split('/')[1])) return `<textarea ${attrs}>${esc(text)}</textarea>`;
  const step = path.endsWith('price') || (path.includes('/pricing') && !path.endsWith('highAbove')) ? 500 : 1;
  return kind === 'num' || kind === 'signed'
    ? `<input type="number" step="${step}" ${kind === 'num' ? 'min="0"' : ''} value="${esc(text)}" ${attrs}>`
    : `<input value="${esc(text)}" ${attrs}>`;
}

function markInputs() {
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-path]')) {
    const path = el.dataset.path!;
    const { show } = kindOf(el);
    const now = read(theGame(), path);
    if (el !== document.activeElement) {
      el.value = show(now);
      el.classList.remove('invalid');
    }
    const before = read(savedGame(), path);
    const changed = !same(now, before);
    el.classList.toggle('changed', changed);
    el.title = changed ? `In the file: ${before === undefined ? 'not there yet' : show(before) || 'none'}` : '';
  }
}

// ---------------------------------------------------------------- views

function fieldGrid(item: Part | Weapon) {
  return `<div class="fields">${FIELDS[isPart(item) ? item.part : 'weapon'].map((f) => `
    <label class="${f === 'slots' ? 'w2' : ''}"><span>${LABELS[f]}</span>${input(`${item.id}/${f}`, KIND_OF[f] ?? 'num', `${item.name}: ${LABELS[f]}`)}</label>`).join('')}</div>`;
}

function textEditor(item: Part | Weapon) {
  type Amount = { path: string; label: string; signed: boolean };
  const block = (path: string, label: string, amounts: Amount[] = []) => `<div class="text-edit">
    <label><span>${esc(label)}</span>${input(path, 'text', label)}</label>
    ${amounts.map((a) => `<label><span>${esc(a.label)}</span>${input(a.path, a.signed ? 'signed' : 'num', `${label}: ${a.label}`)}</label>`).join('')}
  </div>`;
  const statName = (stat: string) => LABELS[stat] ?? stat;
  const effectAmounts = (effects: Effect[] | undefined, path: string): Amount[] => (effects ?? []).map((e, i) => ({ path: `${path}.${i}.add`, label: `${e.add < 0 ? '' : '+'} ${statName(e.stat)}`, signed: true }));
  /** The numbers behind a bonus, which have to match its text. */
  const bonusAmounts = (b: Bonus, path: string): Amount[] => {
    if (b.type === 'passive') return effectAmounts(b.effects, `${path}.effects`);
    if (b.type === 'upgrade') return Object.keys(b.set ?? {}).map((k) => ({ path: `${path}.set.${k}`, label: statName(k), signed: false }));
    if (b.type !== 'systems') return [];
    const range = { path: `${path}.action.range`, label: LABELS.range, signed: false };
    return [range, b.action.kind === 'pull'
      ? { path: `${path}.action.distance`, label: 'Hexes', signed: false }
      : { path: `${path}.action.add`, label: statName(b.action.stat), signed: true }];
  };
  const blocks = isPart(item)
    ? [
      ...item.traits.map((t, i) => block(`${item.id}/traits.${i}.text`, `Trait: ${t.name}`)),
      ...item.bonuses.map((b, i) => block(`${item.id}/bonuses.${i}.text`, `${item.role ?? 'Role'} ${b.count}: ${b.name} (${BONUS_TYPES[b.type]})`, bonusAmounts(b, `${item.id}/bonuses.${i}`))),
    ]
    : [block(`${item.id}/effect`, 'Effect', effectAmounts(item.effects, `${item.id}/effects`))];
  if (!blocks.length) return '';
  return `<details data-key="text-${item.id}"><summary>${isPart(item) ? 'Traits and Role bonuses' : 'Effect'}</summary>${blocks.join('')}</details>`;
}

const priceHint = (item: Item) => `<p class="hint" data-hint="${esc(item.id)}"></p>`;

function loadoutView() {
  const game = theGame();
  const build = theBuild();
  const options = (items: (Part | Weapon)[], chosen?: string | null, empty?: string) => {
    const missing = chosen && !items.some((i) => i.id === chosen);
    return `${empty || !chosen ? `<option value="">${empty ?? 'Choose one'}</option>` : ''}
      ${missing ? `<option value="${esc(chosen)}" selected>${esc((findWeapon(game, chosen) ?? findPart(game, chosen))?.name ?? chosen)} (not available here)</option>` : ''}
      ${items.map((i) => `<option value="${i.id}" ${i.id === chosen ? 'selected' : ''}>${esc(i.name)}  ·  ${usd(i.price)}${i.threat ? `  ·  Threat ${i.threat}` : ''}</option>`).join('')}`;
  };
  const card = (label: string, picker: string, item?: Part | Weapon | null) => `<div class="item"><div class="pick">
      <span class="label">${label}</span>${picker}
      ${item ? `<button data-act="copy" data-id="${item.id}" title="Make a variant of this to test beside it">Duplicate</button>` : '<span></span>'}
    </div>${item ? `<p class="hint">${esc(item.manufacturer)}</p>${fieldGrid(item)}${priceHint(item)}${textEditor(item)}` : ''}</div>`;

  const partCards = PART_TYPES.map((type) => {
    const part = findPart(game, build.parts[type]);
    const role = part?.role === 'Any' ? `<div class="item"><label><span>Role for ${esc(part.name)} this mission</span>
      <select data-pick="coreRole" data-key="coreRole"><option value="">Choose a Role</option>${ROLES.map((r) => `<option ${r === build.coreRole ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>` : '';
    return card(TYPE_NAMES[type], `<select data-pick="part" data-type="${type}" data-key="pick-${type}" aria-label="${TYPE_NAMES[type]}">
      ${options(game.parts.filter((p) => p.part === type), build.parts[type])}</select>`, part) + role;
  });
  const weaponCards = mountedWeapons(game, build).map((m, i) => card(
    m.fixed ? 'Unique, fixed' : `${m.slot} slot`,
    m.fixed ? `<b>${esc(m.weapon?.name ?? 'No integrated weapon set')}</b>` : `<select data-pick="weapon" data-slot="${i}" data-key="slot-${i}" aria-label="Weapon in ${m.slot} slot ${i + 1}">
      ${options(game.weapons.filter((w) => weaponFits(w, m.slot)), m.id, 'Empty')}</select>`,
    m.weapon,
  ));
  return `<div class="builder"><div>
    <div class="row">
      <label class="wide"><span>Build name</span><input data-pick="name" data-key="build-name" value="${esc(build.name)}"></label>
      <label><span>License</span><select data-pick="license" data-key="license">${game.rules.licenses.map((l) => `<option ${l.name === build.license ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <label><span>Budget $</span><input type="number" min="0" step="1000" data-pick="budget" data-key="budget" value="${build.budget ?? ''}" placeholder="${game.rules.startingBudget}"></label>
      <button data-act="save-build" data-key="save-build">Save build</button>
    </div>
    ${partCards.join('')}${weaponCards.join('')}
  </div><aside class="sheet" id="sheet" aria-label="Praetor totals"></aside></div>`;
}

/** The totals of a build that the page shows as numbers. */
type Total = BuildStat | 'cost' | 'saved' | 'threat' | 'draw' | 'overboost' | 'damage';
type Show = (n: number) => string;

function sheet() {
  const u = assemble(theGame(), theBuild());
  const old = assemble(savedGame(), theBuild());
  const was = (key: Total, show: Show = String) => (u[key] === old[key] ? '' : ` <span class="was">was ${show(old[key])}</span>`);
  const meter = (label: string, value: number, max: number | null, show: Show, key: Total) => `<div class="meter ${max !== null && value > max ? 'over' : ''}">
    <div><span>${label}</span><span>${show(value)}${max === null ? ', no cap' : ` of ${show(max)}`}${was(key, show)}</span></div>
    <div class="bar"><i style="width:${max ? Math.min(100, (value / max) * 100) : 0}%"></i></div></div>`;
  const stat = (label: string, key: Total, unit = '') => `<div><dt>${label}</dt><dd>${u[key]}${unit}${was(key, (x) => `${x}${unit}`)}</dd></div>`;
  const roles = ROLES.filter((r) => u.roleCounts[r]).map((r) => `${r} ${u.roleCounts[r]}`).join(', ');
  const line = (head: string, text: string, cls = '') => `<li class="${cls}"><b>${head}</b> ${text}</li>`;
  return `
    <div class="verdict"><h2>${esc(u.name || 'Unnamed build')}</h2><b class="${u.legal ? '' : 'bad'}">${u.legal ? 'Legal' : 'Not legal'}</b></div>
    <ul class="problems">${u.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <div class="meters">
      ${meter('Cost', u.cost, u.budget, usd, 'cost')}
      ${meter('Draw', u.draw, u.capacity, String, 'draw')}
      ${theGame().rules.threatCapScope === 'item' ? `<div>Threat ${u.threat}, cap of ${u.threatCap ?? 'none'} per item</div>` : meter('Threat', u.threat, u.threatCap, String, 'threat')}
    </div>
    <dl class="stats">
      ${stat('Durability', 'durability')}${stat('Movement', 'movement')}${stat('Evasion', 'evasion', '%')}
      ${stat('Armor', 'armor')}${stat('Heat Res', 'heatRes')}${stat('Expl. Res', 'explosiveRes')}
      ${stat('Elec. Res', 'electricRes')}${stat('Targeting', 'targeting')}${stat('Scanning', 'scanning')}
      <div class="full"><dt>Overboost</dt><dd>${u.overboost}${was('overboost')}</dd>
        <p>${u.spare} spare Capacity + ${u.underweight} Underweight, max ${u.overboostMax}. Full burst is ${u.burst} hexes.</p></div>
      <div class="full"><dt>Damage to one target in a turn, using two weapons</dt><dd>${u.damage}${was('damage')}</dd></div>
    </dl>
    <h3>Weapons</h3><ul>${u.weapons.map((w) => line(esc(w.name), `${w.damage.length ? `${w.damage.join(' + ')}${w.burst ? `/${w.falloff}` : ''} ${esc(w.type ?? '')}, ${w.melee ? 'melee' : `range ${w.range}`}` : 'no attack'}${w.spread ? `, Spread ${w.spread}` : ''}${w.burst ? `, Burst ${w.burst}` : ''}${w.limited ? `, Limited ${w.limited}` : ''}${w.opportunity ? `, Opportunity ${w.opportunity}` : ''}${w.minimum ? `, Minimum ${w.minimum}` : ''}${w.accuracy ? `, Accuracy +${w.accuracy}` : ''}${w.inflicts ? `, ${LABELS.inflicts} ${w.inflicts}` : ''}${(w.tags ?? []).map((t) => `, ${esc(t)}`).join('')}${w.effect ? `<br><small>${esc(w.effect)}</small>` : ''}`)).join('') || '<li class="off">None mounted</li>'}</ul>
    <h3>Role bonuses${roles ? ` (${roles})` : ''}</h3>
    <ul>${[...u.bonuses].sort((a, b) => Number(b.active) - Number(a.active)).map((b) => line(`${esc(b.role ?? 'Role')} ${b.count}: ${esc(b.name)}`, `${b.active ? '' : '(inactive)'}<br><small>${b.type === 'systems' ? 'Systems - ' : ''}${esc(b.text)}</small>`, b.active ? '' : 'off')).join('') || '<li class="off">None</li>'}</ul>
    ${u.traits.length ? `<h3>Traits</h3><ul>${u.traits.map((t) => line(esc(t.name), `<br><small>${esc(t.text)}</small>`)).join('')}</ul>` : ''}`;
}

function compareView() {
  const cols: [name: string, key: Total, show?: Show][] = [
    ['Cost', 'cost', usd], ['Saved', 'saved', usd], ['Threat', 'threat'], ['Draw', 'draw'], ['Durability', 'durability'],
    ['Armor', 'armor'], ['Heat', 'heatRes'], ['Expl.', 'explosiveRes'], ['Evasion', 'evasion', (x) => `${x}%`],
    ['Move', 'movement'], ['Overboost', 'overboost'], ['Damage', 'damage'],
  ];
  const rows = state.builds.map((b) => {
    const u = assemble(theGame(), b);
    const old = assemble(savedGame(), b);
    return `<tr><td><button class="link" data-act="load-build" data-id="${esc(b.id)}" title="${esc(b.note)}">${esc(b.name)}</button></td>
      ${cols.map(([, k, show = String]) => `<td>${show(u[k])}${u[k] === old[k] ? '' : `<br><span class="was">was ${show(old[k])}</span>`}</td>`).join('')}
      <td class="left ${u.legal ? '' : 'over'}">${u.legal ? 'Yes' : esc(u.problems.join('; '))}</td>
      <td><button class="link" data-act="delete-build" data-id="${esc(b.id)}" aria-label="Delete ${esc(b.name)}">Delete</button></td></tr>`;
  });
  return `<div class="head"><h2>Saved builds</h2><p>Every edit above updates these straight away. Choose a name to open it.</p></div>
    <div class="scroll"><table><thead><tr><th>Build</th>${cols.map(([n]) => `<th>${n}</th>`).join('')}<th class="left">Legal</th><th></th></tr></thead>
    <tbody>${rows.join('') || '<tr><td colspan="15">No saved builds yet.</td></tr>'}</tbody></table></div>`;
}

const catalogTabs = (type: CatalogTab) => `<div class="chips">${Object.entries(TYPE_TABS).map(([k, n]) => `<button data-act="catalog" data-id="${k}" data-key="cat-${k}" aria-pressed="${k === type}">${n}</button>`).join('')}</div>`;

function enemyCatalogView() {
  const field = (e: Enemy, path: string, f: string, cls = '') => `<label class="${cls}"><span>${f === 'evasion' ? 'Evasion %' : LABELS[f]}</span>${input(`${e.id}/${path}`, ENEMY_KIND[f] ?? 'cap', `${e.name}: ${LABELS[f]}`, ['tags', 'limited', 'spread', 'burst', 'falloff', 'minimum', 'accuracy', 'inflicts', 'style', 'opportunity', 'manufacturer'].includes(f) ? '' : `placeholder="${f === 'scanning' ? theGame().rules.combat?.enemyScanning ?? 10 : '?'}"`)}</label>`;
  return `<div class="head">${catalogTabs('enemy')}<p>Enemy Evasion goes in steps of 5%. Leave a number blank if it isn't decided.</p></div>
    <div class="rules">${(theGame().enemies ?? []).map((e) => `<div class="item">
      <div class="row">${field(e, 'name', 'name', 'wide')}${field(e, 'manufacturer', 'manufacturer')}
        <button data-act="unique" data-id="${e.id}" data-key="unique-${e.id}" aria-pressed="${Boolean(e.unique)}" title="A named pilot, whose mech can fail or explode at 0 Durability">Unique</button><button data-act="patrols" data-id="${e.id}" data-key="patrols-${e.id}" aria-pressed="${Boolean(e.patrols)}" title="A simple machine that patrols until a player comes within its Scanning or attacks it">Patrols</button><button data-act="copy" data-id="${e.id}">Duplicate</button><button data-act="delete-item" data-id="${e.id}">Delete</button></div>
      <p class="hint">${e.draft ? 'Draft stats. ' : ''}${e.flying ? 'Flying. ' : ''}${esc(e.note)}</p>
      <div class="fields">${FIELDS.enemy.map((f) => field(e, f, f)).join('')}</div>
      ${e.attacks.map((_, i) => `<div class="fields attack">${FIELDS.attack.map((f) => field(e, `attacks.${i}.${f}`, f, ['name', 'tags'].includes(f) ? 'w2' : '')).join('')}
        <button class="w2" data-act="remove-attack" data-id="${e.id}/${i}">Remove attack</button></div>`).join('')}
      <p style="margin-top:12px"><button data-act="add-attack" data-id="${e.id}" data-key="add-attack-${e.id}">Add attack</button></p>
      ${e.tactical?.length ? `<p class="hint">Tactical: ${e.tactical.map((t) => `${esc(t.name)}. ${esc(t.text)}`).join(' ')}</p>` : ''}</div>`).join('')}</div>`;
}

function catalogView() {
  const type = state.catalog;
  if (type === 'enemy') return enemyCatalogView();
  const items: (Part | Weapon)[] = type === 'weapon' ? theGame().weapons : theGame().parts.filter((p) => p.part === type);
  const fields = ['name', 'manufacturer', ...FIELDS[type]];
  return `<div class="head">${catalogTabs(type)}
      <p>To add something new, duplicate the closest match and change it.</p></div>
    <div class="scroll catalog"><table><thead><tr>${fields.map((f) => `<th class="left">${LABELS[f]}</th>`).join('')}<th class="left">Formula $</th><th></th></tr></thead><tbody>
    ${items.map((i) => `<tr>${fields.map((f) => `<td class="left">${input(`${i.id}/${f}`, KIND_OF[f] ?? 'num', `${i.name}: ${LABELS[f]}`, ['manufacturer', 'slots'].includes(f) ? 'class="txt"' : '')}</td>`).join('')}
      <td class="left" data-formula="${esc(i.id)}"></td>
      <td><button data-act="copy" data-id="${i.id}">Duplicate</button> <button data-act="delete-item" data-id="${i.id}">Delete</button></td></tr>`).join('')}
    </tbody></table></div>`;
}

function rulesView() {
  const { rules } = theGame();
  const field = (label: string, path: string, kind: KindId = 'num') => `<label><span>${label}</span>${input(`rules/${path}`, kind, label)}</label>`;
  return `<div class="rules">
    <div class="item"><h2>Core rules</h2><div class="fields" style="grid-template-columns:1fr 1fr">
      ${field('Starting budget $', 'startingBudget')}${field('Overboost cap', 'overboostCap')}
      ${field('A Role Core counts as', 'coreCountsAs')}${field('Threat cap applies to', 'threatCapScope', 'choice')}
      ${rules.combat ? field('Overboost cooldown, turns', 'combat.overboostEvery') + field('Lock On Accuracy, 5% each', 'combat.lockOnBonus') + field('Unarmed damage', 'combat.unarmedDamage') + field('Partial cover Evasion %', 'combat.partialCoverEvasion') + field('Enemy Scanning, if not set', 'combat.enemyScanning') + field('Mech explosion Burst', 'combat.explosionBurst') : ''}
    </div></div>
    <div class="item"><h2>Licenses</h2><table><thead><tr><th>License</th><th class="left">Price $</th><th class="left">Threat cap</th><th class="left">Pay per mission $</th></tr></thead><tbody>
      ${rules.licenses.map((l, i) => `<tr><td>${esc(l.name)}</td><td>${input(`rules/licenses.${i}.price`, 'num', `License ${l.name} price`)}</td>
        <td>${input(`rules/licenses.${i}.threatCap`, 'cap', `License ${l.name} Threat cap`, 'placeholder="No cap"')}</td>
        <td>${input(`rules/licenses.${i}.missionPay`, 'num', `License ${l.name} mission pay`)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="item"><h2>Price formula</h2><p class="hint">Price = base + extras + Threat. Heat and Electric count as energy. Changing this doesn't change any prices until you reprice.</p>
      <div class="fields">
      ${field('Core base', 'pricing.core')}${field('Per Capacity', 'pricing.perCapacity')}${field('Head', 'pricing.head')}${field('Mountpoints', 'pricing.mountpoints')}${field('Mobility', 'pricing.mobility')}${field('Role tag', 'pricing.roleTag')}
      ${SIZES.map((s) => field(`${s} weapon`, `pricing.weapon.${s}`)).join('')}
      ${field('Head extra', 'pricing.headExtra')}${field('Energy extra', 'pricing.energyExtra')}${field('Explosive extra', 'pricing.explosiveExtra')}
      ${field('Per Threat', 'pricing.threat.perPoint')}${field('High Threat is above', 'pricing.threat.highAbove')}${field('Per high Threat', 'pricing.threat.perHighPoint')}
      </div><p style="margin-top:12px"><button data-act="reprice" data-key="reprice">Reprice everything by formula</button></p></div>
  </div>`;
}

// ---------------------------------------------------------------- rendering

function pricedItem(id: string): Part | Weapon {
  const item = itemOf(theGame(), id);
  if ('attacks' in item) throw new Error('Enemies have no price');
  return item;
}

function renderOutputs() {
  const totals = document.querySelector('#sheet');
  if (totals) totals.innerHTML = sheet();
  $('#compare').hidden = state.tab === 'combat';
  $('#compare').innerHTML = compareView();
  for (const el of document.querySelectorAll<HTMLElement>('[data-hint], [data-formula]')) {
    const item = pricedItem(el.dataset.hint ?? el.dataset.formula ?? '');
    const price = formulaPrice(theGame(), item);
    const use = `<button class="link" data-act="use-price" data-id="${item.id}">Use it</button>`;
    if (el.dataset.formula) el.innerHTML = price === null ? 'n/a' : price === item.price ? usd(price) : `${usd(price)} ${use}`;
    else if (price === null || price === item.price) el.textContent = '';
    else el.innerHTML = `The price formula gives ${usd(price)}. ${use}`;
  }
  const html = edited()
    ? '<span>Unsaved stat edits</span><button data-act="discard">Discard</button><button class="primary" data-act="save">Save to file</button>'
    : '<span>All stats saved</span>';
  if ($('#savebar').innerHTML !== html) $('#savebar').innerHTML = html;
  markInputs();
}

function renderNotice() {
  const el = $('#notice');
  el.hidden = !state.fileErrors.length && !state.conflict;
  el.innerHTML = state.fileErrors.length
    ? `${state.fileErrors.map(esc).join('<br>')}`
    : 'data/game.json was changed outside this page while you had unsaved edits here.<br><button data-act="take-file">Load the file, drop my edits</button><button data-act="keep-mine">Keep my edits, overwrite on save</button>';
}

function render() {
  renderNotice();
  if (!state.game) return;
  const focusKey = (document.activeElement as HTMLElement | null)?.dataset.key;
  const open = [...document.querySelectorAll<HTMLElement>('details[open]')].map((d) => d.dataset.key!);
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, n]) => `<button data-act="tab" data-id="${k}" data-key="tab-${k}" ${k === state.tab ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  $('#view').innerHTML = { loadout: loadoutView, catalog: catalogView, rules: rulesView, combat: combat.view }[state.tab]();
  for (const key of open) document.querySelector(`details[data-key="${CSS.escape(key)}"]`)?.setAttribute('open', '');
  if (focusKey) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  renderOutputs();
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, undo?: () => void) {
  const el = $('#toast');
  el.textContent = text;
  if (undo) {
    const b = Object.assign(document.createElement('button'), { className: 'link', textContent: 'Undo' });
    b.onclick = () => { undo(); el.hidden = true; };
    el.append(b);
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 8000 : 3000);
}

// ---------------------------------------------------------------- files

async function put<N extends FileName>(name: N, data: DataFiles[N]): Promise<DataFiles[N]> {
  const res = await fetch(`/api/${name}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: state.versions[name], data }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.errors.join(' '));
  state.versions[name] = state.seen[name] = body.version;
  return body.data;
}

async function saveGame() {
  const errors = validateGame(theGame());
  if (errors.length) return toast(errors[0]);
  const sent = structuredClone(theGame());
  state.savedGame = await put('game', sent);
  renderOutputs();
  return toast('Saved to data/game.json');
}

async function saveBuilds(builds: Build[], message: string, undo?: () => void) {
  state.builds = await put('builds', builds);
  renderOutputs();
  toast(message, undo);
}

function openBuild(build: Build) {
  state.build = structuredClone(build);
  state.tab = 'loadout';
}

// Pick up edits made to the files by an editor or by Claude Code.
let syncing = false;
async function sync() {
  if (syncing) return;
  syncing = true;
  try {
    const before = JSON.stringify(state.seen);
    const res: { [N in FileName]: Loaded<DataFiles[N]> } = await (await fetch('/api/data')).json();
    if (JSON.stringify(state.seen) !== before) return; // a save landed while this was loading
    const errors = [...(res.game.errors ?? []), ...(res.builds.errors ?? [])];
    const errorsChanged = !same(errors, state.fileErrors);
    state.fileErrors = errors;
    let changed = false;
    if (res.builds.data && res.builds.version !== state.seen.builds) {
      state.builds = res.builds.data;
      state.versions.builds = state.seen.builds = res.builds.version;
      changed = true;
    }
    if (res.game.data && res.game.version !== state.seen.game) {
      state.seen.game = res.game.version;
      if (state.game && edited() && !same(res.game.data, state.game)) state.conflict = { version: res.game.version, data: res.game.data };
      else {
        state.conflict = null;
        state.game = structuredClone(res.game.data);
        state.savedGame = res.game.data;
        state.versions.game = res.game.version;
      }
      changed = true;
    }
    if (state.game && !state.build) openBuild(state.builds[0] ?? { id: '', name: 'New build', license: state.game.rules.licenses[0].name, budget: null, parts: {}, coreRole: null, weapons: [], note: '' });
    if (changed) render();
    else if (errorsChanged) renderNotice();
  } catch {
    if (!state.fileErrors.length) {
      state.fileErrors = ["Can't reach the sandbox server. Run npm start again. Unsaved edits are still on this page."];
      renderNotice();
    }
  } finally {
    syncing = false;
  }
}

// ---------------------------------------------------------------- actions

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
function freeId(base: string, taken: { id: string }[]) {
  let id = base;
  for (let n = 2; id === 'rules' || taken.some((x) => x.id === id); n++) id = `${base}-${n}`;
  return id;
}

function restore(before: Game, buildBefore = state.build) {
  return () => { state.game = before; state.build = buildBefore; render(); };
}

function enemyOf(id: string): Enemy {
  const enemy = findEnemy(theGame(), id);
  if (!enemy) throw new Error(`There is no enemy "${id}"`);
  return enemy;
}
function toggleEnemy(id: string, flag: 'unique' | 'patrols') {
  const enemy = enemyOf(id);
  if (enemy[flag]) delete enemy[flag];
  else enemy[flag] = true;
  render();
}
function loadConflict(takeEdits: (file: Game) => Game) {
  const { version, data } = loaded(state.conflict);
  state.game = takeEdits(data);
  state.savedGame = data;
  state.versions.game = version;
  state.conflict = null;
  render();
}

const combat = createCombatView({
  game: theGame,
  builds: () => state.builds,
  editEnemies: () => { state.tab = 'catalog'; state.catalog = 'enemy'; render(); },
  render, toast,
});

const actions: Record<string, (id: string) => unknown> = {
  ...combat.actions,
  tab: (id) => { state.tab = id as Tab; render(); },
  catalog: (id) => { state.catalog = id as CatalogTab; render(); },
  save: saveGame,
  discard: () => {
    const before = theGame();
    state.game = structuredClone(savedGame());
    render();
    toast('Edits discarded', restore(before));
  },
  'take-file': () => loadConflict((file) => structuredClone(file)),
  'keep-mine': () => loadConflict(theGame),
  'use-price': (id) => {
    const item = pricedItem(id);
    item.price = formulaPrice(theGame(), item) ?? item.price;
    renderOutputs();
  },
  reprice: () => {
    const before = structuredClone(theGame());
    let n = 0;
    for (const item of [...theGame().parts, ...theGame().weapons]) {
      const price = formulaPrice(theGame(), item);
      if (price !== null && price !== item.price) { item.price = price; n++; }
    }
    render();
    toast(n ? `Repriced ${n} item${n === 1 ? '' : 's'}` : 'Every price already matches the formula', n ? restore(before) : undefined);
  },
  copy: (id) => {
    const game = theGame();
    const item = itemOf(game, id);
    const all: Item[] = [...game.parts, ...game.weapons, ...(game.enemies ?? [])];
    let name = `${item.name} variant`;
    for (let n = 2; all.some((x) => x.name === name); n++) name = `${item.name} variant ${n}`;
    const newId = freeId(slug(name), all);
    const insertCopy = <T extends Item>(list: T[] = []) => {
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) list.splice(i + 1, 0, { ...structuredClone(list[i]), id: newId, name });
    };
    insertCopy(game.parts);
    insertCopy(game.weapons);
    insertCopy(game.enemies);
    if (state.tab === 'loadout') {
      const build = theBuild();
      if (isPart(item)) build.parts[item.part] = newId;
      else build.weapons = build.weapons.map((w) => (w === id ? newId : w));
    }
    render();
    toast(`Added ${name}. Rename it in the Catalog.`);
  },
  unique: (id) => toggleEnemy(id, 'unique'),
  patrols: (id) => toggleEnemy(id, 'patrols'),
  'add-attack': (id) => {
    enemyOf(id).attacks.push({ name: 'New attack', type: 'Kinetic', range: null, melee: false, damage: [] });
    render();
  },
  'remove-attack': (arg) => {
    const before = structuredClone(theGame());
    const [id, i] = arg.split('/');
    enemyOf(id).attacks.splice(Number(i), 1);
    render();
    toast('Removed the attack', restore(before));
  },
  'delete-item': (id) => {
    const before = structuredClone(theGame());
    const game = theGame();
    const { name } = itemOf(game, id);
    game.parts = game.parts.filter((p) => p.id !== id);
    game.weapons = game.weapons.filter((w) => w.id !== id);
    if (game.enemies) game.enemies = game.enemies.filter((e) => e.id !== id);
    render();
    toast(`Deleted ${name}`, restore(before));
  },
  'load-build': (id) => {
    const build = state.builds.find((b) => b.id === id);
    if (build) openBuild(build);
    render();
    window.scrollTo({ top: 0 });
  },
  'save-build': async () => {
    const name = theBuild().name.trim();
    if (!name) return toast('Give the build a name first');
    const old = state.builds.find((b) => b.name.toLowerCase() === name.toLowerCase());
    const build = { ...structuredClone(theBuild()), name, id: old?.id ?? freeId(slug(name), state.builds), note: old?.note ?? '' };
    await saveBuilds(old ? state.builds.map((b) => (b === old ? build : b)) : [...state.builds, build], old ? `Updated ${name}` : `Saved ${name}`);
    state.build = structuredClone(build);
    return undefined;
  },
  'delete-build': async (id) => {
    const i = state.builds.findIndex((b) => b.id === id);
    const gone = state.builds[i];
    await saveBuilds(state.builds.filter((b) => b.id !== id), `Deleted ${gone.name}`, () => {
      saveBuilds(state.builds.toSpliced(i, 0, gone), `Restored ${gone.name}`).catch(showError);
    });
  },
};

const showError = (e: unknown) => toast(e instanceof Error ? e.message : String(e));

document.addEventListener('click', async (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-act]');
  if (!el?.dataset.act) return;
  try {
    await actions[el.dataset.act](el.dataset.id ?? '');
  } catch (err) {
    showError(err);
  }
});

document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.path) {
    const value = kindOf(el).parse(el.value);
    el.classList.toggle('invalid', value === undefined);
    if (value === undefined) return;
    write(theGame(), el.dataset.path, value);
    renderOutputs();
  } else if (el.dataset.pick === 'name') {
    theBuild().name = el.value;
    renderOutputs();
  } else if (el.dataset.pick === 'budget') {
    theBuild().budget = number(el.value) ?? null;
    renderOutputs();
  }
});

document.addEventListener('change', (e) => {
  const { dataset, value } = e.target as HTMLSelectElement;
  const { pick, path } = dataset;
  // Slots and sizes decide which weapon pickers and options the page shows.
  if (path) { setTimeout(/\/(slots|size|role)$/.test(path) ? render : markInputs); return; }
  if (!pick || pick === 'name' || pick === 'budget') return;
  const build = theBuild();
  if (pick === 'part') {
    build.parts[dataset.type as PartType] = value;
    const part = findPart(theGame(), value);
    if (part?.part === 'mountpoints') {
      // Keep the weapons that still fit the new slots.
      build.weapons = part.slots.map((s: Slot, i) => {
        const w = findWeapon(theGame(), build.weapons[i]);
        return w && weaponFits(w, s) ? w.id : null;
      });
    }
  } else if (pick === 'weapon') build.weapons[Number(dataset.slot)] = value || null;
  else if (pick === 'coreRole') build.coreRole = (value || null) as Role | null;
  else if (pick === 'license') build.license = value;
  render();
});

window.addEventListener('beforeunload', (e) => { if (state.game && edited()) e.preventDefault(); });

await sync();
setInterval(sync, 1500);
