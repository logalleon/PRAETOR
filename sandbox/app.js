import {
  ROLES, SIZES, PART_TYPES, CONDITION_IDS, DAMAGE_TYPES,
  assemble, findEnemy, parseDamage, findPart, findWeapon, formulaPrice, mountedWeapons, weaponFits, validateGame,
} from './engine.js';
import { STYLES } from './enemy-styles.js';
import { createCombatView } from './combat-view.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const TYPE_NAMES = { core: 'Core', head: 'Head', mountpoints: 'Mountpoints', mobility: 'Mobility', weapon: 'Weapon' };
const TYPE_TABS = { core: 'Cores', head: 'Heads', mountpoints: 'Mountpoints', mobility: 'Mobility', weapon: 'Weapons', enemy: 'Enemies' };
const TABS = { loadout: 'Loadout', catalog: 'Catalog', rules: 'Rules', combat: 'Combat' };
const LABELS = {
  name: 'Name', manufacturer: 'Manufacturer', role: 'Role', capacity: 'Capacity', draw: 'Draw', durability: 'Durability',
  armor: 'Armor', heatRes: 'Heat Res', explosiveRes: 'Expl. Res', electricRes: 'Elec. Res', overboostMax: 'Overboost max', movement: 'Movement',
  evasion: 'Evasion %', slots: 'Slots', threat: 'Threat', price: 'Price $', size: 'Size', type: 'Type', range: 'Range', damage: 'Damage',
  targeting: 'Targeting', scanning: 'Scanning', opportunity: 'Opportunity', spread: 'Spread', burst: 'Burst', falloff: 'Falloff', minimum: 'Minimum', accuracy: 'Accuracy', inflicts: 'Inflicts', style: 'Style', limited: 'Limited', tags: 'Tags',
};
const FIELDS = {
  core: ['capacity', 'durability', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'evasion', 'overboostMax', 'threat', 'price', 'role'],
  head: ['draw', 'durability', 'evasion', 'targeting', 'scanning', 'accuracy', 'threat', 'price', 'role'],
  mountpoints: ['draw', 'durability', 'evasion', 'threat', 'price', 'role', 'slots'],
  mobility: ['draw', 'durability', 'movement', 'evasion', 'threat', 'price', 'role'],
  weapon: ['damage', 'falloff', 'burst', 'minimum', 'range', 'accuracy', 'limited', 'spread', 'opportunity', 'threat', 'price', 'size', 'type', 'inflicts', 'tags'],
  enemy: ['threat', 'durability', 'movement', 'evasion', 'armor', 'heatRes', 'explosiveRes', 'electricRes', 'targeting', 'scanning', 'style'],
  attack: ['name', 'damage', 'range', 'type', 'falloff', 'burst', 'minimum', 'accuracy', 'limited', 'spread', 'opportunity', 'inflicts', 'tags'],
};
const typeOf = (item) => item.part ?? 'weapon';

// ---------------------------------------------------------------- state

const state = {
  tab: 'loadout', catalog: 'core',
  game: null,       // working copy, with unsaved edits
  savedGame: null,  // what is in data/game.json
  builds: [],       // what is in data/builds.json
  build: null,      // the loadout on screen
  versions: {}, seen: {}, fileErrors: [], conflict: null,
};
const edited = () => !same(state.game, state.savedGame);

// ---------------------------------------------------------------- editable fields
// An input's data-path says what it edits: "item-id/field.path", or "rules/field.path".

const rootOf = (game, id) => (id === 'rules' ? game.rules : findPart(game, id) ?? findWeapon(game, id) ?? findEnemy(game, id));
const read = (game, path) => {
  const [id, keys] = path.split('/');
  return keys.split('.').reduce((o, k) => o?.[k], rootOf(game, id));
};
function write(game, path, value) {
  const [id, keys] = path.split('/');
  const list = keys.split('.');
  const last = list.pop();
  list.reduce((o, k) => o[k], rootOf(game, id))[last] = value;
}

const number = (s) => (s.trim() !== '' && Number(s) >= 0 ? Number(s) : undefined);
// Each kind turns a value into text and back. parse returns undefined if the text isn't valid.
const KINDS = {
  text: { show: (v) => v ?? '', parse: (s) => s },
  name: { show: (v) => v ?? '', parse: (s) => s.trim() || undefined },
  num: { show: (v) => String(v ?? ''), parse: number },
  signed: { show: (v) => String(v ?? ''), parse: (s) => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : undefined) },
  cap: { show: (v) => String(v ?? ''), parse: (s) => (s.trim() === '' ? null : number(s)) },
  signedCap: { show: (v) => String(v ?? ''), parse: (s) => (s.trim() === '' ? null : KINDS.signed.parse(s)) },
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
};
const KIND_OF = { slots: 'slots', damage: 'damage', role: 'choice', type: 'choice', size: 'choice', name: 'name', manufacturer: 'text', limited: 'cap', opportunity: 'cap', spread: 'cap', burst: 'cap', falloff: 'cap', minimum: 'cap', accuracy: 'cap', evasion: 'cap', inflicts: 'choice', tags: 'tags' };
// An enemy's numbers can be blank, which means not decided yet.
const ENEMY_KIND = { name: 'name', manufacturer: 'text', threat: 'signedCap', damage: 'damage', type: 'choice', inflicts: 'choice', style: 'choice', tags: 'tags' };

function input(path, kind, label, extra = '') {
  const attrs = `data-path="${esc(path)}" data-kind="${kind}" aria-label="${esc(label)}" ${extra}`;
  const text = KINDS[kind].show(read(state.game, path));
  if (kind === 'choice') {
    const field = path.split('/')[1].split('.').pop();
    const item = rootOf(state.game, path.split('/')[0]);
    const options = {
      role: [['', 'None'], ...ROLES.map((r) => [r, r]), ...(item.part === 'core' ? [['Any', 'Any']] : [])],
      type: [...(path.includes('attacks') ? [] : [['', 'None']]), ...DAMAGE_TYPES.map((t) => [t, t])],
      inflicts: [['', 'None'], ...CONDITION_IDS.map((c) => [c, c[0].toUpperCase() + c.slice(1)])],
      style: [['', 'Not set'], ...Object.entries(STYLES).map(([k, s]) => [k, s.name])],
      size: (item.size === 'Unique' ? ['Unique'] : SIZES).map((s) => [s, s]),
      threatCapScope: [['mech', 'The whole mech'], ['item', 'Each item']],
    }[field];
    return `<select ${attrs}>${options.map(([v, n]) => `<option value="${v}" ${v === text ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  }
  if (kind === 'text' && /text|effect/.test(path.split('/')[1])) return `<textarea ${attrs}>${esc(text)}</textarea>`;
  const step = path.endsWith('price') || (path.includes('/pricing') && !path.endsWith('highAbove')) ? 500 : 1;
  return kind === 'num' || kind === 'signed'
    ? `<input type="number" step="${step}" ${kind === 'num' ? 'min="0"' : ''} value="${esc(text)}" ${attrs}>`
    : `<input value="${esc(text)}" ${attrs}>`;
}

function markInputs() {
  for (const el of document.querySelectorAll('[data-path]')) {
    const { path, kind } = el.dataset;
    const now = read(state.game, path);
    if (el !== document.activeElement) {
      el.value = KINDS[kind].show(now);
      el.classList.remove('invalid');
    }
    const before = read(state.savedGame, path);
    const changed = !same(now, before);
    el.classList.toggle('changed', changed);
    el.title = changed ? `In the file: ${before === undefined ? 'not there yet' : KINDS[kind].show(before) || 'none'}` : '';
  }
}

// ---------------------------------------------------------------- views

function fieldGrid(item) {
  return `<div class="fields">${FIELDS[typeOf(item)].map((f) => `
    <label class="${f === 'slots' ? 'w2' : ''}"><span>${LABELS[f]}</span>${input(`${item.id}/${f}`, KIND_OF[f] ?? 'num', `${item.name}: ${LABELS[f]}`)}</label>`).join('')}</div>`;
}

function textEditor(item) {
  const block = (path, label, effects, effectPath) => `<div class="text-edit">
    <label><span>${esc(label)}</span>${input(path, 'text', label)}</label>
    ${(effects ?? []).map((e, i) => `<label><span>${e.add < 0 ? '' : '+'} ${esc(LABELS[e.stat] ?? e.stat)}</span>${input(`${effectPath}.${i}.add`, 'signed', `${label}: ${e.stat} amount`)}</label>`).join('')}
  </div>`;
  const blocks = item.part
    ? [
      ...item.traits.map((t, i) => block(`${item.id}/traits.${i}.text`, `Trait: ${t.name}`)),
      ...item.bonuses.map((b, i) => block(`${item.id}/bonuses.${i}.text`, `${item.role ?? 'Role'} ${b.count}: ${b.name}${b.systems ? ' (Systems)' : ''}`, b.effects, `${item.id}/bonuses.${i}.effects`)),
    ]
    : [block(`${item.id}/effect`, 'Effect', item.effects, `${item.id}/effects`)];
  if (!blocks.length) return '';
  return `<details data-key="text-${item.id}"><summary>${item.part ? 'Traits and Role bonuses' : 'Effect'}</summary>${blocks.join('')}</details>`;
}

const priceHint = (item) => `<p class="hint" data-hint="${esc(item.id)}"></p>`;

function loadoutView() {
  const { game, build } = state;
  const options = (items, chosen, empty) => {
    const missing = chosen && !items.some((i) => i.id === chosen);
    return `${empty || !chosen ? `<option value="">${empty ?? 'Choose one'}</option>` : ''}
      ${missing ? `<option value="${esc(chosen)}" selected>${esc((findWeapon(game, chosen) ?? findPart(game, chosen))?.name ?? chosen)} (not available here)</option>` : ''}
      ${items.map((i) => `<option value="${i.id}" ${i.id === chosen ? 'selected' : ''}>${esc(i.name)}  ·  ${usd(i.price)}${i.threat ? `  ·  Threat ${i.threat}` : ''}</option>`).join('')}`;
  };
  const card = (label, picker, item) => `<div class="item"><div class="pick">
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

function sheet() {
  const u = assemble(state.game, state.build);
  const old = assemble(state.savedGame, state.build);
  const was = (key, show = (x) => x) => (u[key] === old[key] ? '' : ` <span class="was">was ${show(old[key])}</span>`);
  const meter = (label, value, max, show, key) => `<div class="meter ${max !== null && value > max ? 'over' : ''}">
    <div><span>${label}</span><span>${show(value)}${max === null ? ', no cap' : ` of ${show(max)}`}${was(key, show)}</span></div>
    <div class="bar"><i style="width:${max ? Math.min(100, (value / max) * 100) : 0}%"></i></div></div>`;
  const stat = (label, key, unit = '') => `<div><dt>${label}</dt><dd>${u[key]}${unit}${was(key, (x) => x + unit)}</dd></div>`;
  const roles = ROLES.filter((r) => u.roleCounts[r]).map((r) => `${r} ${u.roleCounts[r]}`).join(', ');
  const line = (head, text, cls = '') => `<li class="${cls}"><b>${head}</b> ${text}</li>`;
  const plain = (n) => n;
  return `
    <div class="verdict"><h2>${esc(u.name || 'Unnamed build')}</h2><b class="${u.legal ? '' : 'bad'}">${u.legal ? 'Legal' : 'Not legal'}</b></div>
    <ul class="problems">${u.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <div class="meters">
      ${meter('Cost', u.cost, u.budget, usd, 'cost')}
      ${meter('Draw', u.draw, u.capacity, plain, 'draw')}
      ${state.game.rules.threatCapScope === 'item' ? `<div>Threat ${u.threat}, cap of ${u.threatCap ?? 'none'} per item</div>` : meter('Threat', u.threat, u.threatCap, plain, 'threat')}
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
    <ul>${[...u.bonuses].sort((a, b) => b.active - a.active).map((b) => line(`${esc(b.role ?? 'Role')} ${b.count}: ${esc(b.name)}`, `${b.active ? '' : '(inactive)'}<br><small>${b.systems ? 'Systems - ' : ''}${esc(b.text)}</small>`, b.active ? '' : 'off')).join('') || '<li class="off">None</li>'}</ul>
    ${u.traits.length ? `<h3>Traits</h3><ul>${u.traits.map((t) => line(esc(t.name), `<br><small>${esc(t.text)}</small>`)).join('')}</ul>` : ''}`;
}

function compareView() {
  const cols = [
    ['Cost', 'cost', usd], ['Saved', 'saved', usd], ['Threat', 'threat'], ['Draw', 'draw'], ['Durability', 'durability'],
    ['Armor', 'armor'], ['Heat', 'heatRes'], ['Expl.', 'explosiveRes'], ['Evasion', 'evasion', (x) => `${x}%`],
    ['Move', 'movement'], ['Overboost', 'overboost'], ['Damage', 'damage'],
  ];
  const rows = state.builds.map((b) => {
    const u = assemble(state.game, b);
    const old = assemble(state.savedGame, b);
    return `<tr><td><button class="link" data-act="load-build" data-id="${esc(b.id)}" title="${esc(b.note)}">${esc(b.name)}</button></td>
      ${cols.map(([, k, show = (x) => x]) => `<td>${show(u[k])}${u[k] === old[k] ? '' : `<br><span class="was">was ${show(old[k])}</span>`}</td>`).join('')}
      <td class="left ${u.legal ? '' : 'over'}">${u.legal ? 'Yes' : esc(u.problems.join('; '))}</td>
      <td><button class="link" data-act="delete-build" data-id="${esc(b.id)}" aria-label="Delete ${esc(b.name)}">Delete</button></td></tr>`;
  });
  return `<div class="head"><h2>Saved builds</h2><p>Every edit above updates these straight away. Choose a name to open it.</p></div>
    <div class="scroll"><table><thead><tr><th>Build</th>${cols.map(([n]) => `<th>${n}</th>`).join('')}<th class="left">Legal</th><th></th></tr></thead>
    <tbody>${rows.join('') || '<tr><td colspan="15">No saved builds yet.</td></tr>'}</tbody></table></div>`;
}

const catalogTabs = (type) => `<div class="chips">${Object.entries(TYPE_TABS).map(([k, n]) => `<button data-act="catalog" data-id="${k}" data-key="cat-${k}" aria-pressed="${k === type}">${n}</button>`).join('')}</div>`;

function enemyCatalogView() {
  const field = (e, path, f, cls = '') => `<label class="${cls}"><span>${f === 'evasion' ? 'Evasion %' : LABELS[f]}</span>${input(`${e.id}/${path}`, ENEMY_KIND[f] ?? 'cap', `${e.name}: ${LABELS[f]}`, ['tags', 'limited', 'spread', 'burst', 'falloff', 'minimum', 'accuracy', 'inflicts', 'style', 'opportunity', 'manufacturer'].includes(f) ? '' : `placeholder="${f === 'scanning' ? state.game.rules.combat?.enemyScanning ?? 10 : '?'}"`)}</label>`;
  return `<div class="head">${catalogTabs('enemy')}<p>Enemy Evasion goes in steps of 5%. Leave a number blank if it isn't decided.</p></div>
    <div class="rules">${(state.game.enemies ?? []).map((e) => `<div class="item">
      <div class="row">${field(e, 'name', 'name', 'wide')}${field(e, 'manufacturer', 'manufacturer')}
        <button data-act="unique" data-id="${e.id}" data-key="unique-${e.id}" aria-pressed="${Boolean(e.unique)}" title="A named pilot, whose mech can fail or explode at 0 Durability">Unique</button><button data-act="patrols" data-id="${e.id}" data-key="patrols-${e.id}" aria-pressed="${Boolean(e.patrols)}" title="A simple machine that patrols until a player comes within its Scanning or attacks it">Patrols</button><button data-act="copy" data-id="${e.id}">Duplicate</button><button data-act="delete-item" data-id="${e.id}">Delete</button></div>
      <p class="hint">${e.draft ? 'Draft stats. ' : ''}${e.flying ? 'Flying. ' : ''}${esc(e.note)}</p>
      <div class="fields">${FIELDS.enemy.map((f) => field(e, f, f)).join('')}</div>
      ${e.attacks.map((a, i) => `<div class="fields attack">${FIELDS.attack.map((f) => field(e, `attacks.${i}.${f}`, f, ['name', 'tags'].includes(f) ? 'w2' : '')).join('')}
        <button class="w2" data-act="remove-attack" data-id="${e.id}/${i}">Remove attack</button></div>`).join('')}
      <p style="margin-top:12px"><button data-act="add-attack" data-id="${e.id}" data-key="add-attack-${e.id}">Add attack</button></p>
      ${e.tactical?.length ? `<p class="hint">Tactical: ${e.tactical.map((t) => `${esc(t.name)}. ${esc(t.text)}`).join(' ')}</p>` : ''}</div>`).join('')}</div>`;
}

function catalogView() {
  const type = state.catalog;
  if (type === 'enemy') return enemyCatalogView();
  const items = type === 'weapon' ? state.game.weapons : state.game.parts.filter((p) => p.part === type);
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
  const { rules } = state.game;
  const field = (label, path, kind = 'num') => `<label><span>${label}</span>${input(`rules/${path}`, kind, label)}</label>`;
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

function renderOutputs() {
  if ($('#sheet')) $('#sheet').innerHTML = sheet();
  $('#compare').hidden = state.tab === 'combat';
  $('#compare').innerHTML = compareView();
  for (const el of document.querySelectorAll('[data-hint], [data-formula]')) {
    const item = rootOf(state.game, el.dataset.hint ?? el.dataset.formula);
    const price = formulaPrice(state.game, item);
    const use = `<button class="link" data-act="use-price" data-id="${item.id}">Use it</button>`;
    if (el.dataset.formula) el.innerHTML = price === null ? 'n/a' : price === item.price ? usd(price) : `${usd(price)} ${use}`;
    else if (item.size === 'Unique' || price === item.price) el.textContent = '';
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
  const focusKey = document.activeElement?.dataset.key;
  const open = [...document.querySelectorAll('details[open]')].map((d) => d.dataset.key);
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, n]) => `<button data-act="tab" data-id="${k}" data-key="tab-${k}" ${k === state.tab ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  $('#view').innerHTML = { loadout: loadoutView, catalog: catalogView, rules: rulesView, combat: combat.view }[state.tab]();
  for (const key of open) document.querySelector(`details[data-key="${CSS.escape(key)}"]`)?.setAttribute('open', '');
  if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
  renderOutputs();
}

let toastTimer;
function toast(text, undo) {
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

async function put(name, data) {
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
  const errors = validateGame(state.game);
  if (errors.length) return toast(errors[0]);
  const sent = structuredClone(state.game);
  state.savedGame = await put('game', sent);
  renderOutputs();
  return toast('Saved to data/game.json');
}

async function saveBuilds(builds, message, undo) {
  state.builds = await put('builds', builds);
  renderOutputs();
  toast(message, undo);
}

function openBuild(build) {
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
    const res = await (await fetch('/api/data')).json();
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
      if (state.game && edited() && !same(res.game.data, state.game)) state.conflict = res.game;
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

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
function freeId(base, taken) {
  let id = base;
  for (let n = 2; id === 'rules' || taken.some((x) => x.id === id); n++) id = `${base}-${n}`;
  return id;
}

function restore(before, buildBefore = state.build) {
  return () => { state.game = before; state.build = buildBefore; render(); };
}

function toggleEnemy(id, flag) {
  const enemy = findEnemy(state.game, id);
  if (enemy[flag]) delete enemy[flag];
  else enemy[flag] = true;
  render();
}

const combat = createCombatView({
  game: () => state.game,
  builds: () => state.builds,
  editEnemies: () => { state.tab = 'catalog'; state.catalog = 'enemy'; render(); },
  render, toast,
});

const actions = {
  ...combat.actions,
  tab: (id) => { state.tab = id; render(); },
  catalog: (id) => { state.catalog = id; render(); },
  save: saveGame,
  discard: () => {
    const before = state.game;
    state.game = structuredClone(state.savedGame);
    render();
    toast('Edits discarded', restore(before));
  },
  'take-file': () => {
    state.game = structuredClone(state.conflict.data);
    state.savedGame = state.conflict.data;
    state.versions.game = state.conflict.version;
    state.conflict = null;
    render();
  },
  'keep-mine': () => {
    state.savedGame = state.conflict.data;
    state.versions.game = state.conflict.version;
    state.conflict = null;
    render();
  },
  'use-price': (id) => {
    const item = rootOf(state.game, id);
    item.price = formulaPrice(state.game, item);
    renderOutputs();
  },
  reprice: () => {
    const before = structuredClone(state.game);
    let n = 0;
    for (const item of [...state.game.parts, ...state.game.weapons]) {
      const price = formulaPrice(state.game, item);
      if (price !== null && price !== item.price) { item.price = price; n++; }
    }
    render();
    toast(n ? `Repriced ${n} item${n === 1 ? '' : 's'}` : 'Every price already matches the formula', n ? restore(before) : null);
  },
  copy: (id) => {
    const item = rootOf(state.game, id);
    const list = [state.game.parts, state.game.weapons, state.game.enemies].find((l) => l?.includes(item));
    const all = [...state.game.parts, ...state.game.weapons, ...(state.game.enemies ?? [])];
    let name = `${item.name} variant`;
    for (let n = 2; all.some((x) => x.name === name); n++) name = `${item.name} variant ${n}`;
    const copy = { ...structuredClone(item), id: freeId(slug(name), all), name };
    list.splice(list.indexOf(item) + 1, 0, copy);
    if (state.tab === 'loadout') {
      if (item.part) state.build.parts[item.part] = copy.id;
      else state.build.weapons = state.build.weapons.map((w) => (w === id ? copy.id : w));
    }
    render();
    toast(`Added ${name}. Rename it in the Catalog.`);
  },
  unique: (id) => toggleEnemy(id, 'unique'),
  patrols: (id) => toggleEnemy(id, 'patrols'),
  'add-attack': (id) => {
    findEnemy(state.game, id).attacks.push({ name: 'New attack', type: 'Kinetic', range: null, melee: false, damage: [] });
    render();
  },
  'remove-attack': (arg) => {
    const before = structuredClone(state.game);
    const [id, i] = arg.split('/');
    findEnemy(state.game, id).attacks.splice(i, 1);
    render();
    toast('Removed the attack', restore(before));
  },
  'delete-item': (id) => {
    const before = structuredClone(state.game);
    const { name } = rootOf(state.game, id);
    state.game.parts = state.game.parts.filter((p) => p.id !== id);
    state.game.weapons = state.game.weapons.filter((w) => w.id !== id);
    if (state.game.enemies) state.game.enemies = state.game.enemies.filter((e) => e.id !== id);
    render();
    toast(`Deleted ${name}`, restore(before));
  },
  'load-build': (id) => {
    openBuild(state.builds.find((b) => b.id === id));
    render();
    window.scrollTo({ top: 0 });
  },
  'save-build': async () => {
    const name = state.build.name.trim();
    if (!name) return toast('Give the build a name first');
    const old = state.builds.find((b) => b.name.toLowerCase() === name.toLowerCase());
    const build = { ...structuredClone(state.build), name, id: old?.id ?? freeId(slug(name), state.builds), note: old?.note ?? '' };
    await saveBuilds(old ? state.builds.map((b) => (b === old ? build : b)) : [...state.builds, build], old ? `Updated ${name}` : `Saved ${name}`);
    state.build = structuredClone(build);
    return undefined;
  },
  'delete-build': async (id) => {
    const i = state.builds.findIndex((b) => b.id === id);
    const gone = state.builds[i];
    await saveBuilds(state.builds.filter((b) => b.id !== id), `Deleted ${gone.name}`, () => {
      saveBuilds(state.builds.toSpliced(i, 0, gone), `Restored ${gone.name}`).catch((e) => toast(e.message));
    });
  },
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  try {
    await actions[el.dataset.act](el.dataset.id);
  } catch (err) {
    toast(err.message);
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.path) {
    const value = KINDS[el.dataset.kind].parse(el.value);
    el.classList.toggle('invalid', value === undefined);
    if (value === undefined) return;
    write(state.game, el.dataset.path, value);
    renderOutputs();
  } else if (el.dataset.pick === 'name' || el.dataset.pick === 'budget') {
    state.build[el.dataset.pick] = el.dataset.pick === 'name' ? el.value : number(el.value) ?? null;
    renderOutputs();
  }
});

document.addEventListener('change', (e) => {
  const { pick, type, slot, path } = e.target.dataset;
  const { build } = state;
  // Slots and sizes decide which weapon pickers and options the page shows.
  if (/\/(slots|size|role)$/.test(path ?? '')) return setTimeout(render);
  if (path) return setTimeout(markInputs);
  if (!pick || pick === 'name' || pick === 'budget') return undefined;
  if (pick === 'part') {
    build.parts[type] = e.target.value;
    if (type === 'mountpoints') {
      // Keep the weapons that still fit the new slots.
      const { slots } = findPart(state.game, e.target.value);
      build.weapons = slots.map((s, i) => {
        const w = findWeapon(state.game, build.weapons[i]);
        return w && weaponFits(w, s) ? w.id : null;
      });
    }
  } else if (pick === 'weapon') build.weapons[slot] = e.target.value || null;
  else build[pick] = e.target.value || null;
  return render();
});

window.addEventListener('beforeunload', (e) => { if (state.game && edited()) e.preventDefault(); });

await sync();
setInterval(sync, 1500);
