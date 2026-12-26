// Runs the enemy side. Pure functions: no DOM, no files.
//
// nextAction(battle) reads a battle and gives the next action for act(), or null
// when a person has to decide. It keeps no plan between calls: it looks at the
// battle fresh each time, so it copes with undo and with GM changes.

import {
  actingGroup, actionsLeft, alive, burstTargets, canSee, detects, disengageOptions, expectedDamage, findUnit, inPartialCover, mobilityProblem,
  moveOptions, overboostOptions, pendingOffers, previewAttack, previewBlast, spreadOptions, stepsFrom, tacticalProblem, unitsIn,
} from './combat.ts';
import { allHexes, distance, fromCell, key, reachable, sameHex, toCell } from './hex.ts';
import { DEFAULT_STYLE, STYLES } from './enemy-styles.ts';
import type { Style } from './enemy-styles.ts';
import type { Action, Battle, Hex, Hit, Offer, Preview, Route, Side, Unit, UnitWeapon } from './types.ts';

/** What every style shares, on the same scale as damage. */
const DESTROY = 6; // finishing a target off
const RISK = 3; // each Opportunity attack a move invites
const PATROL = 3; // how far a patrol goes to each side of its post
const STEP = 0.01; // stay put if moving gains nothing

const isFoe = (unit: Unit) => (u: Unit) => u.side !== unit.side && alive(u);
const styleOf = (unit: Unit): Style => STYLES[unit.style ?? DEFAULT_STYLE];
/** The item with the highest score, or null for an empty list. */
function best<T>(list: T[], score: (x: T) => number): T | null {
  let top: { x: T; s: number } | null = null;
  for (const x of list) {
    const s = score(x);
    if (!top || s > top.s) top = { x, s };
  }
  return top?.x ?? null;
}

/** Whether the enemy logic has something to do, or a person decides. An Opportunity belongs to the side not moving. */
export function isEnemyChoice(battle: Battle, sides: Side[] = ['enemy']) {
  const group = actingGroup(battle);
  if (!group) return false;
  if (battle.pending) return sides.includes(findUnit(battle, battle.pending.unit).side === 'player' ? 'enemy' : 'player');
  return sides.includes(group.side);
}

/** The next action, or null if it is a person's choice. `sides` can include 'player', to run a whole fight. */
export function nextAction(battle: Battle, sides: Side[] = ['enemy']): Action | null {
  const group = actingGroup(battle);
  if (!group || !isEnemyChoice(battle, sides)) return null;
  if (battle.pending) return answerOpportunity(battle);
  const near = (u: Unit) => Math.min(...battle.units.filter(isFoe(u)).map((t) => distance(u.hex, t.hex)));
  // The front goes first, which also clears the way for the rest.
  for (const unit of unitsIn(battle, group).filter(alive).sort((a, b) => near(a) - near(b))) {
    const action = unitAction(battle, unit);
    if (action) return action;
  }
  return { type: 'endTurn' };
}

function answerOpportunity(battle: Battle): Action {
  const mover = findUnit(battle, battle.pending!.unit);
  const worth = (o: Offer) => expectedDamage(previewAttack(battle, findUnit(battle, o.unit), o.weapon, mover, {}, true));
  const offer = best(pendingOffers(battle), worth);
  return offer && worth(offer) > 0 ? { type: 'opportunity', ...offer } : { type: 'pass' };
}

// ---------------------------------------------------------------- one unit's turn

/** The battle as it would be with this unit on another hex, its weapons still free to use. */
function imagine(battle: Battle, unit: Unit, hex: Hex): [Battle, Unit] {
  const there = { ...unit, hex, used: { ...unit.used, weapons: 0, tactical: null } };
  return [{ ...battle, units: battle.units.map((u) => (u.id === unit.id ? there : u)) }, there];
}

/** The player this unit wants most, out of those it can hurt. */
function chooseFocus(battle: Battle, unit: Unit, style: Style): Unit | null {
  const foes = battle.units.filter(isFoe(unit));
  const usable = unit.weapons.map((w, i) => [w, i] as const).filter(([w]) => w.damage.length && !w.lost && w.charges !== 0);
  const shots = (t: Unit): Preview[] => usable.filter(([w]) => !(w.melee && t.flying)).map(([, i]) => previewAttack(battle, unit, i, t)).filter((s) => expectedDamage(s, true) > 0);
  const able = foes.filter((t) => shots(t).length);
  return best(able.length ? able : foes, (t) => style.target({
    distance: distance(unit.hex, t.hex),
    fromPost: distance(unit.post ?? unit.hex, t.hex),
    seen: canSee(battle, unit.hex, t.hex),
    chance: Math.max(0, ...shots(t).map((s) => s.chance)),
    locked: unit.locks.includes(t.id),
    durability: t.durability,
    threat: t.threat ?? 0,
    failing: t.failed,
    alone: Math.min(99, ...foes.filter((u) => u.id !== t.id).map((u) => distance(u.hex, t.hex))),
  }) - distance(unit.hex, t.hex) / 1000);
}

/** `free` attacks are part of an action already paid for. */
interface PlannedAttack { action: Action; worth: number; free: boolean }
type Aim = { target: string; group?: string[] } | { hex: Hex };

/** The best use of each weapon from where a unit stands, best first: [{ action, worth }, ...]. */
function attacksFrom(battle: Battle, unit: Unit, style: Style, focus: Unit): PlannedAttack[] {
  const worthOf = (weapon: UnitWeapon, hits: Hit[]) => hits.reduce((sum, { target, shot }) => {
    const damage = expectedDamage(shot);
    const kills = expectedDamage(shot, true) >= target.durability ? shot.chance * DESTROY : 0;
    const condition = weapon.inflicts && !target.conditions[weapon.inflicts] ? shot.chance * style.condition : 0;
    // A hit that can't get through Armor is pointless, unless it does something else.
    return sum + (Math.min(damage, target.durability) + kills + condition) * (target.id === focus.id ? 2 : 1);
  }, 0);

  return unit.weapons.flatMap((weapon, i): PlannedAttack[] => {
    if (!weapon.damage.length || weapon.lost) return [];
    const { burst } = weapon;
    const options: { hits: Hit[]; aim: Aim }[] = [];
    const foes = battle.units.filter(isFoe(unit));
    if (weapon.spread) {
      for (const hits of spreadOptions(battle, unit, i)) options.push({ hits, aim: { target: hits[0].target.id, group: hits.map((x) => x.target.id) } });
    } else {
      for (const target of foes) {
        const shot = previewAttack(battle, unit, i, target);
        if (!shot.problem) options.push({ hits: [{ target, shot }, ...burstTargets(battle, unit, i, target)], aim: { target: target.id } });
      }
      const nearFoe = (h: Hex) => distance(h, unit.hex) <= weapon.range && foes.some((t) => distance(h, t.hex) <= (burst ?? 0));
      for (const hex of burst ? allHexes(battle.map).filter(nearFoe) : []) {
        const { problem, hits } = previewBlast(battle, unit, i, hex);
        if (!problem) options.push({ hits, aim: { hex } });
      }
    }
    const safe = options.filter(({ hits }) => hits.every((x) => x.target.side !== unit.side));
    const pick = best(safe.map((o) => ({ ...o, worth: worthOf(weapon, o.hits) })), (o) => o.worth);
    const shotsLeft = weapon.damage.length - unit.fired[i];
    // An attack already begun has been paid for, so it costs no action.
    return pick && pick.worth > 0 ? [{ action: { type: 'attack', unit: unit.id, weapon: i, ...pick.aim }, worth: pick.worth * shotsLeft, free: unit.fired[i] > 0 }] : [];
  }).sort((a, b) => Number(b.free) - Number(a.free) || b.worth - a.worth);
}

/** A function that scores ending the turn on a hex, by the unit's style. */
function placeScorer(battle: Battle, unit: Unit, style: Style, focus: Unit): (h: Hex) => number {
  const foes = battle.units.filter(isFoe(unit));
  const allies = battle.units.filter((u) => u.side === unit.side && u.id !== unit.id && alive(u));
  const working = unit.weapons.filter((w) => w.damage.length && !w.lost && w.charges !== 0);
  // Steps to the focus from everywhere, around full cover. Fliers go straight over.
  const steps = reachable(battle.map, focus.hex, 99, new Set(unit.flying ? [] : battle.map.cover));
  const sector = (h: Hex) => Math.floor(((Math.atan2((h.r - focus.hex.r) * 1.5, (h.q - focus.hex.q + (h.r - focus.hex.r) / 2) * Math.sqrt(3)) / Math.PI + 1) * 3)) % 6;
  const scores = new Map<string, number>();
  return (h) => {
    const k = key(h);
    let score = scores.get(k);
    if (score === undefined) {
      const toFocus = distance(h, focus.hex);
      score = style.place({
        walk: sameHex(h, focus.hex) ? 0 : steps.get(k)?.cost ?? toFocus + 50,
        range: Math.max(1, ...working.map((w) => w.range)),
        indirect: working.some((w) => w.tags.includes('Homing') || w.tags.includes('Arcing')),
        nearest: Math.min(...foes.map((t) => distance(h, t.hex))),
        watchers: foes.filter((t) => canSee(battle, t.hex, h)).length,
        cover: inPartialCover(battle, focus.hex, h),
        post: distance(h, unit.post ?? unit.hex),
        crowd: allies.filter((a) => distance(a.hex, h) === 1).length,
        sameSide: allies.filter((a) => sector(a.hex) === sector(h)).length,
        behindAlly: allies.some((a) => distance(a.hex, focus.hex) < toFocus),
      });
      scores.set(k, score);
    }
    return score;
  };
}

/**
 * Before anything alerts it, a machine walks between two points above and
 * below its post, one move a turn.
 */
function patrol(battle: Battle, unit: Unit): Action | null {
  if (unit.used.mobility) return null;
  const { col, row } = toCell(unit.post ?? unit.hex);
  const ends = [-PATROL, PATROL].map((n) => fromCell(col, Math.min(battle.map.rows - 1, Math.max(0, row + n))));
  const goal = ends[battle.round % 2];
  const option = best([...moveOptions(battle, unit).values()], (o) => -distance(o.hex, goal) - STEP * o.cost);
  return option && distance(option.hex, goal) < distance(unit.hex, goal) ? { type: 'move', unit: unit.id, to: option.hex } : null;
}

/** A way to end a turn: the actions it costs, how good the last hex is, and the action that gets there. */
interface Ending { cost: number; ending: number; go: Action | null }

/** What one unit should do next, or null when it is done. */
function unitAction(battle: Battle, unit: Unit): Action | null {
  if (!unit.alerted) return patrol(battle, unit);
  const style = styleOf(unit);
  const left = actionsLeft(unit);
  const moves = moveOptions(battle, unit);
  const started = unit.weapons.some((w, i) => unit.fired[i] > 0 && unit.fired[i] < w.damage.length);
  if (unit.conditions.stunned || (!left && !moves.size && !started)) return null;

  const own = (kind: 'disrupt' | 'disengage') => unit.tactical.findIndex((t) => t.kind === kind && !tacticalProblem(unit, t));
  if (style.disrupts && own('disrupt') >= 0 && battle.units.some((u) => isFoe(unit)(u) && u.locks.includes(unit.id))) {
    return { type: 'tactical', unit: unit.id, index: own('disrupt') };
  }

  const focus = chooseFocus(battle, unit, style);
  if (!focus) return null;
  const place = placeScorer(battle, unit, style, focus);
  const mustPay = unit.used.mobility ? 0 : 1; // starting a move costs an action
  const danger = (option: Route) => (style.careless ? 0 : RISK * option.risk) + STEP * option.cost;
  const canLock = style.lockOn && !tacticalProblem(unit) && unit.targeting && !unit.locks.includes(focus.id);

  /*
   * Compare whole turns: go to a hex, attack or Lock On from there, then maybe
   * use the rest of the movement. Then take the first step of the best one.
   */
  let top = null as { worth: number; action: Action | null } | null;
  const consider = (worth: number, action: Action | null) => { if (!top || worth > top.worth) top = { worth, action }; };

  const turnsFrom = (hex: Hex, actions: number, bonus: number, first: Action | null, ends: Ending[]) => {
    const [there, me] = imagine(battle, unit, hex);
    const attacks = attacksFrom(there, me, style, focus);
    const free = attacks.filter((a) => a.free);
    const paid = attacks.filter((a) => !a.free);
    const lock = canLock && detects(there, me, focus);
    for (const { cost, ending, go } of ends) {
      for (const locks of lock ? [0, 1] : [0]) {
        const shots = actions - cost - locks;
        // Moving off with a Tactical action leaves no Tactical action for Lock On.
        if (shots < 0 || (locks && go?.type === 'tactical')) continue;
        const used = [...free, ...paid.slice(0, shots)];
        const worth = bonus + ending + used.reduce((n, a) => n + a.worth, 0) + locks * style.lockOn;
        consider(worth, first ?? (locks ? { type: 'lockOn', unit: unit.id, target: focus.id } : used[0]?.action ?? go));
      }
    }
  };
  const stay = (hex: Hex): Ending => ({ cost: 0, ending: place(hex), go: null });

  // From where it stands: attack, then stay, move on or Disengage.
  const moveEnd = best([...moves.values()].map((o) => ({ o, score: place(o.hex) - danger(o) })), (x) => x.score);
  const ends = [stay(unit.hex)];
  if (moveEnd) ends.push({ cost: mustPay, ending: moveEnd.score, go: { type: 'move', unit: unit.id, to: moveEnd.o.hex } });
  const slip = own('disengage');
  if (slip >= 0) {
    const out = best([...disengageOptions(battle, unit, unit.tactical[slip]).values()].map((o) => ({ o, score: place(o.hex) - STEP * o.cost })), (x) => x.score);
    if (out) ends.push({ cost: 1, ending: out.score, go: { type: 'tactical', unit: unit.id, index: slip, to: out.o.hex } });
  }
  turnsFrom(unit.hex, left, 0, null, ends);

  // Move first, act there, then use any movement left.
  for (const o of moves.values()) {
    const rest = [...stepsFrom(battle, unit, o.hex, unit.movement - unit.moved - o.cost).values()];
    const after: Ending[] = [stay(o.hex), ...rest.map((e) => ({ cost: 0, ending: place(e.hex) - STEP * (e.cost + 1), go: null }))]; // one move beats two
    turnsFrom(o.hex, left - mustPay, -danger(o), { type: 'move', unit: unit.id, to: o.hex }, [best(after, (x) => x.ending) ?? stay(o.hex)]);
  }
  if (!mobilityProblem(unit, 'overboost')) {
    for (const o of overboostOptions(battle, unit).values()) {
      turnsFrom(o.hex, left - 1, -danger(o), { type: 'overboost', unit: unit.id, to: o.hex }, [stay(o.hex)]);
    }
  }
  return top?.action ?? null;
}
