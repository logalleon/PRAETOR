// The Combat tab: set up a fight, then play both sides on the hex map.
// It draws a battle from combat.js and turns clicks into actions on it.

import { assemble } from './engine.js';
import {
  CONDITIONS, act, actingGroup, actionsLeft, alive, burstTargets, createBattle, disengageOptions, findUnit, lockedOn, missingStats,
  mobilityProblem, pendingOffers, moveOptions, overboostOptions, previewAttack, previewBlast, spreadOptions, tacticalProblem, unitsIn,
} from './combat.js';
import { isEnemyChoice, nextAction } from './enemy-logic.js';
import { DEFAULT_STYLE, STYLES } from './enemy-styles.js';
import { allHexes, fromCell, key, toCell } from './hex.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const percent = (x) => `${Math.round(x * 100)}%`;
const MAPS = { small: ['Small', 11, 9], medium: ['Medium', 15, 11], large: ['Large', 21, 15] };
const STEP_MS = 450; // the pause between automatic enemy actions
const NO_ADJUST = { roll: 0, damage: 0, range: 0 };
const STORE = 'praetor-combat-9';

/** `ctx` gives the page's current game and builds, and its render and toast. */
export function createCombatView(ctx) {
  const c = {
    setup: null, battle: null, history: [],
    auto: false, // whether the enemy side plays by itself
    selected: null,
    mode: 'move', // move, overboost, place, cover, lock, tactical-N, or a weapon's index
    adjust: { ...NO_ADJUST },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved) Object.assign(c, { setup: saved.setup, battle: saved.battle, auto: Boolean(saved.auto) });
    if (c.battle) pickUnit();
  } catch { /* nothing usable was saved */ }

  function remember() {
    try { localStorage.setItem(STORE, JSON.stringify({ setup: c.setup, battle: c.battle, auto: c.auto })); } catch { /* private browsing */ }
  }

  function setup() {
    c.setup ??= {
      map: 'medium',
      players: ctx.builds().filter((b) => assemble(ctx.game(), b).legal).slice(0, 4).map((b) => b.id),
      blocks: [{ name: 'Block 1', enemies: ctx.game().enemies?.some((e) => e.id === 'ucam') ? Array(4).fill('ucam') : [] }],
    };
    // Builds and enemies can be deleted while a setup still names them.
    c.setup.players = c.setup.players.filter((id) => ctx.builds().some((b) => b.id === id));
    for (const b of c.setup.blocks) b.enemies = b.enemies.filter((id) => ctx.game().enemies?.some((e) => e.id === id));
    return c.setup;
  }

  /** Select a unit that can act: the current one if it still can, or the first in the group. */
  function pickUnit() {
    const group = actingGroup(c.battle);
    const team = group ? unitsIn(c.battle, group).filter(alive) : c.battle.units.filter(alive);
    if (!team.some((u) => u.id === c.selected)) {
      c.selected = team[0]?.id ?? null;
      c.mode = c.battle.phase === 'deploy' ? 'place' : 'move';
    }
  }

  function play(action) {
    const next = act(c.battle, action);
    c.history.push(c.battle);
    c.battle = next;
    if (action.type === 'attack') c.adjust = { ...NO_ADJUST };
    if (action.type === 'start' || action.type === 'endTurn') { c.selected = null; c.mode = 'move'; }
    if (['lockOn', 'tactical', 'overboost'].includes(action.type)) c.mode = 'move';
    if (!['setDurability', 'setCondition', 'setStyle', 'resupply'].includes(action.type)) pickUnit();
    remember();
    ctx.render();
  }

  // -------------------------------------------------------------- the enemy side

  const enemyChoice = () => Boolean(c.battle) && isEnemyChoice(c.battle);

  /** Play one action for the enemy side, and show the unit that took it. */
  function enemyStep() {
    const action = nextAction(c.battle);
    if (!action) return;
    if (action.unit) c.selected = action.unit;
    play(action);
  }

  /** While the enemy side is automatic, take its next step after a short pause. */
  let timer = null;
  function schedule() {
    clearTimeout(timer);
    if (!c.auto || !enemyChoice()) return;
    timer = setTimeout(() => {
      if (!c.auto || !enemyChoice()) return;
      if (document.querySelector('svg.map')) enemyStep(); // it waits while another tab is open
      else schedule();
    }, STEP_MS);
  }

  // -------------------------------------------------------------- setup

  const stepper = (label, value, action, id, min = -Infinity, show = String) => `<span class="stepper">
    <button data-act="${action}" data-id="${esc(id)}:-1" data-key="${action}-${esc(id)}-less" aria-label="${esc(label)}: less" ${value <= min ? 'disabled' : ''}>−</button>
    <output aria-label="${esc(label)}">${show(value)}</output>
    <button data-act="${action}" data-id="${esc(id)}:1" data-key="${action}-${esc(id)}-more" aria-label="${esc(label)}: more">+</button></span>`;
  const count = (list, id) => list.filter((x) => x === id).length;

  function enemyLine(e) {
    const missing = missingStats(e);
    if (missing.length) return `<span class="over">Needs ${esc(missing.join(', '))}</span>`;
    const attacks = e.attacks.map((a) => `${esc(a.name)} ${a.damage.join(' + ')} ${esc(a.type)}, ${a.melee ? 'melee' : `range ${a.range}`}`).join('; ');
    return `${e.draft ? 'Draft. ' : ''}${e.unique ? 'Unique. ' : ''}${e.style ? `${STYLES[e.style].name}. ` : ''}${e.patrols ? 'Patrols. ' : ''}Threat ${e.threat ?? 'not set'}, Durability ${e.durability}, Evasion ${e.evasion}%, Move ${e.movement}${e.flying ? ' Flying' : ''}. ${attacks}`;
  }

  function setupView() {
    const s = setup();
    const game = ctx.game();
    const enemies = game.enemies ?? [];
    const units = s.players.map((id) => assemble(game, ctx.builds().find((b) => b.id === id)));
    const foes = s.blocks.flatMap((b) => b.enemies).map((id) => enemies.find((e) => e.id === id));
    const threat = (list) => list.reduce((n, x) => n + (x.threat ?? 0), 0);
    const unset = [...new Set(foes.filter((e) => e.threat === null).map((e) => e.name))];
    const more = (n, word) => (n === 0 ? `the same ${word}` : `${Math.abs(n)} ${n > 0 ? 'more' : 'less'} ${word}`);
    const gap = threat(foes) - threat(units);
    const extra = foes.length - units.length;
    const verdict = gap === 0 && Math.abs(extra) <= 1 ? 'Fair on paper.' : `The enemies have ${more(gap, 'Threat')} and ${extra === 0 ? 'the same number of units' : `${Math.abs(extra)} ${extra > 0 ? 'more' : 'fewer'} unit${Math.abs(extra) === 1 ? '' : 's'}`}.`;
    return `<div class="head"><h2>Set up a fight</h2><p>Uses the stats on this page, including edits you haven't saved.</p>
        <span class="right row"><label><span>Map</span><select data-combat="map" data-key="combat-map">${Object.entries(MAPS).map(([k, [n, w, h]]) => `<option value="${k}" ${k === s.map ? 'selected' : ''}>${n}, ${w} by ${h}</option>`).join('')}</select></label>
        <button class="primary" data-act="combat-create" data-key="combat-create">Place units</button></span></div>
      <p class="balance"><b>Players:</b> ${units.length}, total Threat ${threat(units)}. <b>Enemies:</b> ${foes.length}, total Threat ${threat(foes)}${unset.length ? `, not counting ${esc(unset.join(', '))}, which has no Threat yet` : ''}. ${units.length && foes.length ? verdict : ''}</p>
      <div class="rules">
        <div class="item"><h2>Players</h2><ul class="pickers">${ctx.builds().map((b) => {
          const u = assemble(game, b);
          return `<li><div><b>${esc(b.name)}</b><small>${u.legal ? `Threat ${u.threat}, Durability ${u.durability}, Evasion ${u.evasion}%, Move ${u.movement}, Overboost ${u.overboost}` : `<span class="over">Not legal: ${esc(u.problems[0])}</span>`}</small></div>
            ${stepper(b.name, count(s.players, b.id), 'combat-player', b.id, 0)}</li>`;
        }).join('') || '<li>Save a build in the Loadout tab first.</li>'}</ul></div>
        <div>${s.blocks.map((block, i) => `<div class="item block"><div class="row"><label><span>Enemy block</span><input data-combat="block" data-index="${i}" data-key="block-${i}" value="${esc(block.name)}"></label>
            ${s.blocks.length > 1 ? `<button data-act="combat-block-remove" data-id="${i}">Remove</button>` : ''}</div>
          <ul class="pickers">${enemies.map((e) => `<li><div><b>${esc(e.name)}</b><small>${enemyLine(e)}</small></div>${stepper(`${e.name} in ${block.name}`, count(block.enemies, e.id), 'combat-enemy', `${i}:${e.id}`, 0)}</li>`).join('')}</ul></div>`).join('')}
          <p class="row after"><button data-act="combat-block-add" data-key="combat-block-add">Add a block</button><button class="link" data-act="combat-edit-enemies">Edit enemy stats</button></p></div>
      </div>`;
  }

  // -------------------------------------------------------------- map

  const S = 32;
  const W = S * Math.sqrt(3);
  const center = (hex) => {
    const { col, row } = toCell(hex);
    return [W * (col + 0.5 + (row % 2) / 2), S * (1.5 * row + 1)];
  };
  const polygon = ([x, y], size) => Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${(x + size * Math.cos(a)).toFixed(1)},${(y + size * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  const initials = (name) => name.split(/\s+/).map((w) => (/^\d+$/.test(w) ? w : /^[A-Z]{2,}$/.test(w) ? w[0] : w[0].toUpperCase())).join('');

  function mapView(unit, canAct) {
    const { battle, mode } = c;
    const aiming = typeof mode === 'number' && canAct;
    let options = new Map();
    if (mode === 'place' && unit) {
      const taken = new Set([...battle.map.cover, ...battle.units.filter(alive).map((u) => key(u.hex))]);
      options = new Map(allHexes(battle.map).filter((h) => !taken.has(key(h))).map((h) => [key(h), h]));
    } else if (mode === 'cover') {
      const taken = new Set(battle.units.map((u) => key(u.hex)));
      options = new Map(allHexes(battle.map).filter((h) => !taken.has(key(h))).map((h) => [key(h), h]));
    } else if (canAct && mode === 'move') options = moveOptions(battle, unit);
    else if (canAct && mode === 'overboost') options = overboostOptions(battle, unit);
    else if (canAct && tacticalIndex(mode) !== null) options = disengageOptions(battle, unit, unit.tactical[tacticalIndex(mode)]);
    // Empty hexes where a Burst weapon would catch an enemy. Striped ones also catch the attacker's own side.
    else if (aiming && unit.weapons[mode].burst) {
      options = new Map(allHexes(battle.map).map((h) => [h, previewBlast(battle, unit, mode, h, c.adjust).hits]).filter(([, hits]) => hits.some((x) => x.target.side !== unit.side))
        .map(([h, hits]) => [key(h), { risk: hits.some((x) => x.target.side === unit.side), title: `Catches ${hits.map((x) => x.target.name).join(', ')}` }]));
    }
    const lockable = (u) => canAct && mode === 'lock' && alive(u) && u.side !== unit.side && !unit.locks.includes(u.id);

    const hexes = allHexes(battle.map).map((h) => {
      const open = options.has(key(h));
      return `<polygon points="${polygon(center(h), S - 1)}" class="hex ${battle.map.cover.includes(key(h)) ? 'wall' : battle.map.partial.includes(key(h)) ? 'partial' : ''} ${open ? `open ${aiming ? 'blast' : tacticalIndex(mode) !== null ? 'move' : mode}` : ''} ${options.get(key(h))?.risk && tacticalIndex(mode) === null ? 'risky' : ''}" ${open ? `data-act="combat-hex" data-id="${key(h)}"` : ''}>${options.get(key(h))?.title ? `<title>${esc(options.get(key(h)).title)}</title>` : ''}</polygon>`;
    });
    const group = actingGroup(battle);
    const tokens = [...battle.units].sort((a, b) => alive(a) - alive(b)).map((u) => {
      const [x, y] = center(u.hex);
      const shot = aiming && alive(u) && u.side !== unit.side ? previewAttack(battle, unit, mode, u, c.adjust) : null;
      const cls = ['token', u.side, alive(u) ? '' : 'dead', u.id === c.selected ? 'selected' : '', u.group === group?.id ? 'acting' : '', (shot && !shot.problem) || lockable(u) ? 'target' : ''].join(' ');
      const shape = u.side === 'player' ? `<circle cx="${x}" cy="${y - 3}" r="18"/>` : `<rect x="${x - 16}" y="${y - 19}" width="32" height="32" rx="2"/>`;
      return `<g class="${cls}" data-act="combat-unit" data-id="${u.id}"><title>${esc(u.name)}, ${u.durability} of ${u.maxDurability} Durability</title>${shape}
        <text class="${['', 'long', 'longer'][Math.max(0, Math.min(2, initials(u.name).length - 3))]}" x="${x}" y="${y + 1}">${esc(initials(u.name))}</text>
        ${alive(u) ? `<text class="hp" x="${x}" y="${y + 26}">${u.durability}/${u.maxDurability}</text>` : ''}
        ${alive(u) ? Object.keys(u.conditions).map((k, i) => `<text class="hp condition" x="${x + 24}" y="${y - 10 + i * 12}">${CONDITIONS[k][0][0]}</text>`).join('') : ''}
        ${shot && !shot.problem ? `<text class="odds" x="${x}" y="${y - 22}">${percent(shot.chance)}</text>` : ''}
        ${unit?.locks.includes(u.id) && alive(u) ? `<path class="lock" d="M${x - 23} ${y - 13}v-10h10M${x + 23} ${y - 13}v-10h-10M${x - 23} ${y + 7}v10h10M${x + 23} ${y + 7}v10h-10"/>` : ''}</g>`;
    });
    const { cols, rows } = battle.map;
    return `<svg class="map" viewBox="-2 -2 ${W * (cols + 0.5) + 4} ${S * (1.5 * rows + 0.5) + 4}" role="group" aria-label="Hex map"><defs><pattern id="risk" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8"/><path d="M0 0v8"/></pattern></defs>${hexes.join('')}${tokens.join('')}</svg>`;
  }

  const tacticalIndex = (mode) => (String(mode).startsWith('tactical-') ? Number(mode.slice(9)) : null);

  // -------------------------------------------------------------- the fight

  function unitPanel(unit, canAct) {
    if (!unit) return '';
    const { battle, mode } = c;
    const player = unit.side === 'player';
    const left = unit.movement - unit.moved;
    const spent = actionsLeft(unit);
    const action = (value, label, problem) => `<button data-act="combat-mode" data-id="${value}" data-key="mode-${value}" aria-pressed="${mode === value}" ${problem ? `disabled title="${esc(problem)}"` : ''}>${label}</button>`;
    const weaponProblem = (w, i) => {
      if (w.lost) return 'Lost when the mech was failing';
      if (unit.fired[i] >= w.damage.length) return 'Already used this turn';
      if (unit.conditions.stunned) return 'Stunned';
      if (unit.conditions.jammed && !(w.melee && w.type === 'Kinetic')) return 'Jammed';
      if (unit.fired[i]) return null;
      return w.charges === 0 ? 'Out of charges' : spent ? null : 'No actions left';
    };
    const weapons = unit.weapons.map((w, i) => (w.damage.length ? action(i, `${esc(w.name)}${unit.fired[i] && unit.fired[i] < w.damage.length ? `, ${w.damage.length - unit.fired[i]} left` : ''}${w.charges === null ? '' : `, ${w.charges} of ${w.limited} charges`}`, weaponProblem(w, i)) : '')).join('');
    const tactical = tacticalProblem(unit);
    const locks = lockedOn(battle, unit);
    const lockTargets = canAct && mode === 'lock' ? battle.units.filter((u) => alive(u) && u.side !== unit.side) : [];
    const weapon = canAct && typeof mode === 'number' ? unit.weapons[mode] : null;
    const aims = weapon?.spread ? spreadOptions(battle, unit, mode, c.adjust) : [];
    const targets = weapon ? battle.units.filter((u) => alive(u) && u.side !== unit.side)
      .map((u) => ({ u, shot: previewAttack(battle, unit, mode, u, c.adjust) })).sort((a, b) => Boolean(a.shot.problem) - Boolean(b.shot.problem)) : [];
    const stats = [
      ['Durability', `${unit.durability}/${unit.maxDurability}`], ['Evasion', `${unit.evasion}%`], ['Movement', `${unit.movement}${unit.flying ? ' Flying' : ''}`],
      ['Armor', `${unit.armor}${unit.boosts.some((b) => b.stat === 'armor') ? ' for now' : ''}`], ['Heat / Expl. / Elec.', `${unit.heatRes} / ${unit.explosiveRes} / ${unit.electricRes}`], ['Targeting', unit.targeting], ['Scanning', unit.scanning], ['Threat', unit.threat ?? 'Not set'], ['Overboost', unit.overboost],
    ];
    return `<div class="verdict"><h2>${esc(unit.name)}</h2><span>${player ? 'Player' : esc(battle.groups.find((g) => g.id === unit.group).name)}</span></div>
      <dl class="stats">${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      ${unit.alerted ? '' : `<p class="hint">On patrol. It is alerted when a player comes within ${unit.scanning} hexes or attacks it.</p>`}
      ${unit.failed && alive(unit) ? '<p class="over">Failing. It explodes the next time it drops to 0.</p>' : ''}
      ${canAct ? `<p class="actions-left"><b>${spent} of 2 actions left</b></p>
        <div class="modes"><span class="label">Mobility</span><div class="chips">${action('move', unit.movement ? `Move, ${left} left` : "Can't move", mobilityProblem(unit, 'move'))}
          ${unit.overboost ? action('overboost', unit.cooldown ? `Overboost, d6 at ${unit.cooldown}` : `Overboost, up to ${unit.overboost + unit.movement}`, mobilityProblem(unit, 'overboost')) : ''}</div>
        <span class="label">Weapon Systems</span><div class="chips">${weapons || 'None'}</div>
        <span class="label">Tactical</span><div class="chips">${action('lock', 'Lock On', tactical)}${unit.tactical.map((t, i) => [t, i, tacticalProblem(unit, t), unit.weapons[t.weapon]]).map(([t, i, problem, source]) => `<button data-act="combat-tactical" data-id="${i}" data-key="mode-tactical-${i}" aria-pressed="${tacticalIndex(mode) === i}" title="${esc(problem ?? t.text)}" ${problem || (t.kind === 'disengage' && unit.conditions.immobilized) ? 'disabled' : ''}>${esc(t.name)}${source?.limited ? `, ${source.charges} of ${source.limited} charges` : ''}</button>`).join('')}</div></div>` : ''}
      ${locks.length ? `<p class="hint">Locked On to ${esc(locks.map((u) => u.name).join(', '))}. Targeting ${unit.targeting}.</p>` : ''}
      ${lockTargets.length ? `<p class="hint">Targeting ${unit.targeting}. ${locks.length >= unit.targeting ? 'A new lock replaces the oldest one.' : ''}</p>
        <ul class="targets">${lockTargets.map((u) => `<li><button data-act="combat-unit" data-id="${u.id}" data-key="target-${u.id}" ${unit.locks.includes(u.id) ? 'disabled' : ''}>${esc(u.name)}</button><small>${unit.locks.includes(u.id) ? 'Locked On' : ''}</small></li>`).join('')}</ul>` : ''}
      ${weapon ? `<p class="hint">${weapon.damage.join(' + ')}${weapon.burst ? `/${weapon.falloff}` : ''} ${esc(weapon.type)}, ${weapon.melee ? 'melee' : `range ${weapon.range}`}${weapon.spread ? `, Spread ${weapon.spread}` : ''}${weapon.burst ? `, Burst ${weapon.burst}` : ''}${weapon.opportunity ? `, Opportunity ${weapon.opportunity}` : ''}${weapon.minimum ? `, Minimum ${weapon.minimum}` : ''}${weapon.accuracy ? `, Accuracy +${weapon.accuracy}` : ''}${weapon.inflicts ? `, inflicts ${CONDITIONS[weapon.inflicts][0]}` : ''}${weapon.tags.length ? `, ${esc(weapon.tags.join(', '))}` : ''}. ${esc(weapon.effect)}${weapon.burst && !weapon.tags.includes('Homing') ? ' Click a highlighted hex to catch the enemies around it. Striped ones catch your own side too.' : ''}</p>
        ${aims.some((g) => g.length > 1) ? `<ul class="targets">${aims.filter((g) => g.length > 1).map((g) => { const ids = g.map((x) => x.target.id).join(); return `<li><button data-act="combat-spread" data-id="${ids}" data-key="spread-${ids}">Hit ${g.length} at once</button><small>${g.map((x) => `${esc(x.target.name)} ${percent(x.shot.chance)}`).join(', ')}</small></li>`; }).join('')}</ul>` : ''}
        <ul class="targets">${targets.map(({ u, shot }) => `<li><button data-act="combat-unit" data-id="${u.id}" data-key="target-${u.id}" ${shot.problem ? 'disabled' : ''}>${esc(u.name)}</button>
          <small>${shot.problem ? esc(shot.problem) : `${percent(shot.chance)} to hit for ${shot.damage}${shot.evaded ? `, ${shot.evaded} if evaded` : ''}${shot.partial ? ', partial cover' : ''}${burstTargets(battle, unit, mode, u, c.adjust).map((x) => `<br>${x.target.side === unit.side ? '<b class="over">Blast hits your side:</b>' : 'Blast:'} ${x.target.id === unit.id ? 'itself' : esc(x.target.name)}, ${percent(x.shot.chance)} for ${x.shot.damage}${x.shot.evaded ? ` or ${x.shot.evaded}` : ''}`).join('')}`}</small></li>`).join('')}</ul>
        <div class="adjust"><span class="label">For the next attack only</span>
          ${[['roll', `d${player ? 20 : 100} roll`], ['damage', 'Damage'], ['range', 'Range']].map(([k, n]) => `<span>${n} ${stepper(`${n} adjustment`, c.adjust[k], 'combat-adjust', k, -Infinity, signed)}</span>`).join('')}</div>` : ''}
      ${unit.notes.length ? `<details data-key="notes-${unit.id}"><summary>Apply by hand: ${unit.notes.length} bonus${unit.notes.length === 1 ? '' : 'es'}</summary><ul>${unit.notes.map((n) => `<li><b>${esc(n.name)}</b><br><small>${esc(n.text)}</small></li>`).join('')}</ul></details>` : ''}
      ${player ? '' : `<div class="adjust"><label><span class="label">Style, for automatic play</span> <select data-combat="style" data-unit="${unit.id}" data-key="combat-style">${Object.entries(STYLES).map(([k, x]) => `<option value="${k}" ${k === (unit.style ?? DEFAULT_STYLE) ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label></div>`}
      ${battle.phase === 'deploy' ? '' : `<div class="adjust"><span class="label">GM controls</span><span>Durability ${stepper(`${unit.name} Durability`, unit.durability, 'combat-durability', unit.id, 0)}</span>
        ${action('place', 'Move anywhere', null)}${unit.weapons.some((w) => w.limited) ? `<button data-act="combat-resupply" data-key="combat-resupply">Resupply</button>` : ''}
        <span class="chips">${Object.entries(CONDITIONS).map(([k, [name, text]]) => `<button data-act="combat-condition" data-id="${k}" data-key="condition-${k}" aria-pressed="${Boolean(unit.conditions[k])}" title="${esc(text)}, through its next turn">${name}</button>`).join('')}</span></div>`}`;
  }

  function offerPanel(offers) {
    const { battle } = c;
    const mover = findUnit(battle, battle.pending.unit);
    return `<div class="offer"><h2>Opportunity attack</h2><p>${esc(mover.name)} is moving past. Attack it?</p><ul class="targets">${offers.map((o) => {
      const unit = findUnit(battle, o.unit);
      const shot = previewAttack(battle, unit, o.weapon, mover, {}, true);
      return `<li><button data-act="combat-opportunity" data-id="${o.unit}:${o.weapon}" data-key="offer-${o.unit}-${o.weapon}">${esc(unit.name)}: ${esc(unit.weapons[o.weapon].name)}</button><small>${percent(shot.chance)} to hit for ${shot.damage}</small></li>`;
    }).join('')}</ul><button data-act="combat-pass" data-key="combat-pass">Let it pass</button></div>`;
  }

  function fightView() {
    const { battle } = c;
    const group = actingGroup(battle);
    const unit = findUnit(battle, c.selected);
    const offers = pendingOffers(battle);
    const canAct = Boolean(!battle.pending && group && unit && unit.group === group.id && alive(unit));
    const order = battle.order.length ? battle.order.map((id) => battle.groups.find((g) => g.id === id)) : battle.groups;
    const title = { deploy: 'Place units', fight: `Round ${battle.round}: ${esc(group?.name)}`, over: esc({ player: 'The players win', enemy: 'The enemies win' }[battle.winner] ?? 'Nobody is left') }[battle.phase];
    const help = { deploy: c.mode === 'cover' ? 'Click a hex for full cover, again for partial, and again to clear it.' : 'Choose a unit, then a hex. Roll for turn order when everyone is in place.', fight: battle.pending ? 'Answer the Opportunity attack to carry on.' : c.mode === 'move' && canAct && [...moveOptions(battle, unit).values()].some((o) => o.risk) ? 'Striped hexes risk an Opportunity attack.' : c.auto && enemyChoice() ? 'The enemies are taking their turn.' : group?.side === 'enemy' ? 'Use this block\'s units in any order.' : '', over: 'Undo to go back a step.' }[battle.phase];
    return `<div class="head"><h2>${title}</h2><p>${help}</p><span class="right row">
        <button data-act="combat-auto" data-key="combat-auto" aria-pressed="${c.auto}" title="The enemy side plays by itself, following each unit's style">Automatic enemies: ${c.auto ? 'on' : 'off'}</button>
        ${!c.auto && enemyChoice() ? '<button data-act="combat-enemy-step" data-key="combat-enemy-step" title="Let the enemy logic take one action">Play one action</button>' : ''}
        <button data-act="combat-undo" data-key="combat-undo" ${c.history.length ? '' : 'disabled'}>Undo</button>
        <button data-act="combat-quit" data-key="combat-quit">New fight</button>
        ${battle.phase === 'deploy' ? `<button data-act="combat-mode" data-id="${c.mode === 'cover' ? 'place' : 'cover'}" data-key="combat-cover" aria-pressed="${c.mode === 'cover'}">Edit cover</button><button data-act="combat-scatter" data-key="combat-scatter">Scatter cover</button><button class="primary" data-act="combat-start" data-key="combat-main">Roll turn order</button>` : ''}
        ${battle.phase === 'fight' ? '<button class="primary" data-act="combat-end" data-key="combat-main" ' + (battle.pending ? 'disabled' : '') + '>End turn</button>' : ''}</span></div>
      <div class="builder fight"><div><div class="scroll">${mapView(unit, canAct)}</div>
        ${battle.log.length ? `<section class="item log" aria-label="Log"><h3>Log</h3><ul>${battle.log.toReversed().map((l) => `<li class="${l.kind}">${esc(l.text)}</li>`).join('')}</ul></section>` : ''}</div>
      <aside class="sheet" aria-label="Fight details">${battle.pending ? offerPanel(offers) : ''}${unitPanel(unit, canAct)}
        <h3>${battle.order.length ? 'Turn order' : 'Units'}</h3><ol class="order">${order.map((g) => `<li class="${g === group ? 'now' : ''}" ${g === group ? 'aria-current="true"' : ''}>
          <span><b>${esc(g.name)}</b> ${g.rolls.length ? `<small>rolled ${g.rolls.join(', then ')}</small>` : ''}</span>
          <span class="chips">${unitsIn(battle, g).map((u) => `<button data-act="combat-select" data-id="${u.id}" data-key="order-${u.id}" aria-pressed="${u.id === c.selected}" class="${alive(u) ? '' : 'gone'}" title="${esc(u.name)}">${esc(initials(u.name))} ${alive(u) ? `${u.durability}/${u.maxDurability}` : 'out'}</button>`).join('')}</span></li>`).join('')}</ol>
      </aside></div>`;
  }

  // -------------------------------------------------------------- clicks

  const change = (list, id, by) => {
    if (by > 0) return [...list, id];
    const i = list.lastIndexOf(id);
    return i < 0 ? list : list.toSpliced(i, 1);
  };
  const edit = (fn) => (id) => { fn(id); remember(); ctx.render(); };
  const select = (id) => {
    c.selected = id;
    c.mode = c.battle.phase === 'deploy' ? 'place' : 'move';
    ctx.render();
  };

  const actions = {
    'combat-player': edit((arg) => { const [id, by] = arg.split(':'); c.setup.players = change(c.setup.players, id, Number(by)); }),
    'combat-enemy': edit((arg) => { const [i, id, by] = arg.split(':'); const b = c.setup.blocks[i]; b.enemies = change(b.enemies, id, Number(by)); }),
    'combat-block-add': edit(() => {
      let n = c.setup.blocks.length + 1;
      while (c.setup.blocks.some((b) => b.name === `Block ${n}`)) n++;
      c.setup.blocks.push({ name: `Block ${n}`, enemies: [] });
    }),
    'combat-block-remove': edit((i) => { c.setup.blocks.splice(i, 1); }),
    'combat-edit-enemies': () => ctx.editEnemies(),
    'combat-create': () => {
      const [, cols, rows] = MAPS[c.setup.map];
      c.battle = createBattle(ctx.game(), {
        players: c.setup.players.map((id) => ctx.builds().find((b) => b.id === id)),
        blocks: c.setup.blocks, cols, rows, seed: crypto.getRandomValues(new Uint32Array(1))[0],
      });
      c.history = [];
      c.selected = null;
      pickUnit();
      remember();
      ctx.render();
    },
    'combat-quit': () => {
      const before = { battle: c.battle, history: c.history };
      Object.assign(c, { battle: null, history: [], selected: null });
      remember();
      ctx.render();
      ctx.toast('Fight closed', () => { Object.assign(c, before); pickUnit(); remember(); ctx.render(); });
    },
    'combat-auto': () => { c.auto = !c.auto; remember(); ctx.render(); },
    'combat-enemy-step': enemyStep,
    'combat-undo': () => {
      c.battle = c.history.pop();
      // With automatic enemies, go back to the last choice a person made.
      while (c.auto && c.history.length && enemyChoice()) c.battle = c.history.pop();
      pickUnit();
      remember();
      ctx.render();
    },
    'combat-scatter': () => play({ type: 'scatterCover' }),
    'combat-spread': (ids) => { const group = ids.split(','); play({ type: 'attack', unit: c.selected, weapon: c.mode, target: group[0], group, adjust: c.adjust }); },
    'combat-opportunity': (arg) => { const [unit, weapon] = arg.split(':'); play({ type: 'opportunity', unit, weapon: Number(weapon) }); },
    'combat-pass': () => play({ type: 'pass' }),
    'combat-start': () => play({ type: 'start' }),
    'combat-end': () => play({ type: 'endTurn' }),
    'combat-mode': (id) => { c.mode = /^\d+$/.test(id) ? Number(id) : id; ctx.render(); },
    'combat-select': select,
    'combat-hex': (id) => {
      const [q, r] = id.split(',').map(Number);
      const type = c.mode;
      if (typeof type === 'number') return play({ type: 'attack', unit: c.selected, weapon: type, hex: { q, r }, adjust: c.adjust });
      if (type === 'cover') return play({ type, hex: { q, r } });
      if (tacticalIndex(type) !== null) return play({ type: 'tactical', unit: c.selected, index: tacticalIndex(type), to: { q, r } });
      if (type === 'place' && c.battle.phase !== 'deploy') c.mode = 'move';
      return play({ type, unit: c.selected, to: { q, r } });
    },
    'combat-unit': (id) => {
      const unit = findUnit(c.battle, c.selected);
      const target = findUnit(c.battle, id);
      const aiming = typeof c.mode === 'number' && unit?.group === actingGroup(c.battle)?.id;
      if (c.battle.pending) select(id);
      else if (c.mode === 'lock' && target.side !== unit.side && alive(target)) play({ type: 'lockOn', unit: unit.id, target: id });
      else if (aiming && target.side !== unit.side && alive(target)) play({ type: 'attack', unit: unit.id, weapon: c.mode, target: id, adjust: c.adjust });
      else select(id);
    },
    'combat-tactical': (i) => {
      if (findUnit(c.battle, c.selected).tactical[i].kind === 'disengage') { c.mode = `tactical-${i}`; ctx.render(); } else play({ type: 'tactical', unit: c.selected, index: Number(i) });
    },
    'combat-condition': (condition) => play({ type: 'setCondition', unit: c.selected, condition, on: !findUnit(c.battle, c.selected).conditions[condition] }),
    'combat-resupply': () => play({ type: 'resupply', unit: c.selected }),
    'combat-adjust': (arg) => { const [k, by] = arg.split(':'); c.adjust[k] += Number(by); ctx.render(); },
    'combat-durability': (arg) => {
      const [unit, by] = arg.split(':');
      play({ type: 'setDurability', unit, value: findUnit(c.battle, unit).durability + Number(by) });
    },
  };

  document.addEventListener('input', ({ target: el }) => {
    if (el.dataset.combat === 'map') c.setup.map = el.value;
    else if (el.dataset.combat === 'block') c.setup.blocks[el.dataset.index].name = el.value.trim() || `Block ${Number(el.dataset.index) + 1}`;
    else if (el.dataset.combat === 'style') return play({ type: 'setStyle', unit: el.dataset.unit, style: el.value });
    else return;
    remember();
  });

  return { view: () => { schedule(); return c.battle ? fightView() : setupView(); }, actions };
}
