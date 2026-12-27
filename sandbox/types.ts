// The shapes of the game data and of a battle. Types only: nothing here runs.
//
// data/game.json holds a Game and data/builds.json a list of Builds. Both are
// checked when they load, by validateGame and validateBuilds in engine.ts.

import type { STYLES } from './enemy-styles.ts';

export type Role = 'Testudo' | 'Gladius' | 'Velox' | 'Corvus';
export type Size = 'Light' | 'Medium' | 'Heavy';
export type Slot = Size | 'Unique';
export type PartType = 'core' | 'head' | 'mountpoints' | 'mobility';
export type DamageType = 'Kinetic' | 'Heat' | 'Explosive' | 'Electric';
export type Condition = 'stunned' | 'immobilized' | 'jammed';
export type StyleId = keyof typeof STYLES;
export type Side = 'player' | 'enemy';
/** A number, or dice such as "1d6" or "2d6+1". */
export type Damage = number | string;

// ---------------------------------------------------------------- game data

export type ResistStat = 'armor' | 'heatRes' | 'explosiveRes' | 'electricRes';
/** Stats a temporary boost can raise. */
export type BoostStat = ResistStat | 'evasion';
export type BuildStat = BoostStat | 'durability' | 'accuracy' | 'targeting' | 'scanning' | 'overboostEvery' | 'movement' | 'underweight';

export interface StatEffect { stat: BuildStat; add: number; when?: 'underweight' }
/** Raises the damage of one weapon of these sizes. */
export interface DamageEffect { stat: 'damage'; add: number; sizes: Slot[]; when?: 'underweight' }
/** A change that always applies. Anything conditional stays as text. */
export type Effect = StatEffect | DamageEffect;

export interface Trait { name: string; text: string }

/** Stats a Systems action can change for a while. */
export type SystemsStat = BoostStat | 'movement';
/**
 * How long a Systems change lasts: until the start of the user's next turn,
 * through the target's next turn, or for the next attack against the target.
 */
export type Lasts = 'yourNextTurn' | 'theirNextTurn' | 'nextAttack';

/** What a Systems action does to each target. `range` is how far away a target can be. */
export type SystemsAction = {
  side: 'ally' | 'enemy' | 'any';
  range: number;
  /** How many units it can affect each turn. 1 if not set. */
  targets?: number;
} & (
  | { kind: 'boost'; stat: SystemsStat; add: number; lasts: Lasts }
  | { kind: 'pull'; distance: number }
);

/**
 * A Role bonus. Its type says when it applies, and which fields it has:
 * - passive: always. Its `effects` change the build's numbers.
 * - conditional: while something is true, such as "if you didn't move".
 * - triggered: at a certain moment, such as "when you hit".
 * - systems: a free action, once per turn.
 * - tactical: costs a Tactical action.
 * - upgrade: improves another bonus of the same part, named in `of`.
 *
 * Conditional and triggered bonuses, and any passive or upgrade without data,
 * are for the players to apply by hand.
 */
export type Bonus = {
  /** How many matching parts it takes, with the Core counting for two. */
  count: number;
  name: string;
  text: string;
} & (
  | { type: 'passive'; effects?: Effect[] }
  | { type: 'conditional' | 'triggered' }
  | { type: 'systems'; action: SystemsAction }
  | { type: 'tactical'; action?: TacticalEffect }
  | { type: 'upgrade'; of: string; set?: { range?: number; targets?: number } }
);
export type BonusType = Bonus['type'];

interface PartBase {
  id: string;
  name: string;
  manufacturer?: string;
  /** "Any" is only for Cores: the player picks a Role before each mission. */
  role: Role | 'Any' | null;
  durability: number;
  threat: number;
  price: number;
  /** Adds to the Mobility part's Evasion. */
  evasion?: number | null;
  traits: Trait[];
  bonuses: Bonus[];
}
export interface Core extends PartBase, Record<'armor' | 'heatRes' | 'explosiveRes', number> {
  part: 'core';
  capacity: number;
  overboostMax: number;
  electricRes?: number;
}
export interface Head extends PartBase {
  part: 'head';
  draw: number;
  targeting?: number;
  scanning?: number;
  accuracy?: number | null;
}
export interface Mountpoints extends PartBase {
  part: 'mountpoints';
  draw: number;
  slots: Slot[];
  /** The weapons built into its Unique slots, in order. */
  integrated?: string[];
}
export interface Mobility extends PartBase {
  part: 'mobility';
  draw: number;
  movement: number;
  evasion: number;
}
export type Part = Core | Head | Mountpoints | Mobility;
export type PartOf<T extends PartType> = Extract<Part, { part: T }>;

/** What a Tactical action does. One without a kind only spends the action. */
export type TacticalEffect =
  | { kind?: undefined }
  | { kind: 'disrupt' }
  | { kind: 'disengage'; distance: number }
  | { kind: 'boost'; stat: BoostStat; add: number };
export type Tactical = TacticalEffect & { name: string; text: string };

/** What weapons and enemy attacks have in common. */
export interface Attack {
  name: string;
  melee?: boolean;
  /** One entry per attack in the same action. Empty for equipment such as shields. */
  damage: Damage[];
  /** Damage to everyone else within `burst` hexes. */
  falloff?: number | null;
  burst?: number | null;
  /** What a hit always deals, whatever the Armor. */
  minimum?: number | null;
  /** For this weapon's attacks only. */
  accuracy?: number | null;
  limited?: number | null;
  spread?: number | null;
  opportunity?: number | null;
  inflicts?: Condition | null;
  tags?: string[];
  effect?: string;
  tactical?: TacticalEffect;
}
export interface Weapon extends Attack {
  id: string;
  manufacturer?: string;
  size: Slot;
  type: DamageType | null;
  range: number;
  threat: number;
  price: number;
  effect: string;
  effects?: Effect[];
}
export interface EnemyAttack extends Attack {
  type: DamageType;
  /** null while undecided. */
  range: number | null;
}

/** An enemy stat is null while it is undecided. */
export interface Enemy extends Record<'durability' | 'movement' | 'evasion' | ResistStat, number | null> {
  id: string;
  name: string;
  manufacturer?: string;
  threat: number | null;
  targeting?: number | null;
  scanning?: number | null;
  accuracy?: number;
  attacks: EnemyAttack[];
  tactical?: Tactical[];
  flying?: boolean;
  style?: StyleId | null;
  /** Doesn't know where the players are until something alerts it. */
  patrols?: boolean;
  /** A named pilot, whose mech can fail or explode at 0 Durability. */
  unique?: boolean;
  /** For a Unique enemy's explosion. 1 if not set. */
  license?: number;
  /** A proposal, not a decision. */
  draft?: boolean;
  note?: string;
}

export interface License { name: string; price: number; threatCap: number | null; missionPay?: number }

export interface Pricing extends Record<PartType | 'perCapacity' | 'roleTag' | 'headExtra' | 'energyExtra' | 'explosiveExtra', number> {
  weapon: Record<Size, number>;
  threat: { perPoint: number; highAbove: number; perHighPoint: number };
}

export interface CombatRules {
  lockOnBonus: number;
  unarmedDamage: number;
  partialCoverEvasion: number;
  enemyScanning: number;
  explosionBurst: number;
}

export interface Rules {
  startingBudget: number;
  overboostCap: number;
  coreCountsAs: number;
  threatCapScope: 'mech' | 'item';
  combat?: Partial<CombatRules> & { overboostEvery?: number };
  licenses: License[];
  pricing: Pricing;
}

export interface Game { rules: Rules; parts: Part[]; weapons: Weapon[]; enemies?: Enemy[] }

export interface Build {
  id: string;
  name: string;
  license: string;
  /** null uses the starting budget. */
  budget: number | null;
  parts: Partial<Record<PartType, string>>;
  /** For a Core with the Role "Any". */
  coreRole: Role | null;
  /** One weapon id per slot. */
  weapons: (string | null)[];
  note?: string;
}

// ---------------------------------------------------------------- an assembled build

export interface Mount { slot: Slot; fixed: boolean; id: string | null; weapon: Weapon | null }
export type BuildBonus = Bonus & { role: Role | null; source: string; active: boolean };

export interface Praetor extends Record<BuildStat, number> {
  name: string;
  legal: boolean;
  problems: string[];
  capacity: number;
  draw: number;
  spare: number;
  overboost: number;
  overboostMax: number;
  /** Movement and Overboost together. */
  burst: number;
  cost: number;
  budget: number;
  saved: number;
  threat: number;
  threatCap: number | null;
  licenseLevel: number;
  damage: number;
  roleCounts: Record<Role, number>;
  bonuses: BuildBonus[];
  traits: (Trait & { source: string })[];
  weapons: (Weapon & { slot: Slot })[];
}

// ---------------------------------------------------------------- a battle

export interface Hex { q: number; r: number }
export interface MapSize { cols: number; rows: number }
/** `cover` is full cover and `partial` is partial cover, as hex keys. */
export interface BattleMap extends MapSize { cover: string[]; partial: string[] }

export interface UnitWeapon {
  name: string;
  type: DamageType | null;
  range: number;
  melee: boolean;
  damage: Damage[];
  effect: string;
  tags: string[];
  opportunity: number | null;
  spread: number | null;
  burst: number | null;
  falloff: number | null;
  minimum: number;
  accuracy: number;
  inflicts: Condition | null;
  limited: number | null;
  /** What is left of `limited`, or null for no limit. */
  charges: number | null;
  unarmed: boolean;
  /** Lost when the mech was failing. */
  lost: boolean;
}

export type UnitSystems = SystemsAction & { name: string; text: string };
/** A temporary change to a unit's stat. It ends at the start or end of a unit's turn, or once the unit is attacked. */
export interface Boost { name: string; stat: SystemsStat; add: number; until: { turn: 'start' | 'end'; of: string } | 'attacked' }

/** `weapon` is the index of the equipment it comes from, whose charges it uses. */
export type UnitTactical = Tactical & { weapon?: number };

export interface Unit extends Record<ResistStat, number> {
  id: string;
  name: string;
  side: Side;
  /** The player or enemy block it acts with. */
  group: string;
  hex: Hex;
  threat: number | null;
  durability: number;
  maxDurability: number;
  movement: number;
  evasion: number;
  flying: boolean;
  accuracy: number;
  overboost: number;
  overboostEvery: number;
  /** The d6: Overboost is ready again at 0. */
  cooldown: number;
  targeting: number;
  scanning: number;
  license: number;
  unique: boolean;
  /** It survived 0 Durability once, and explodes the next time. */
  failed: boolean;
  style: StyleId | null;
  patrols: boolean;
  /** False while it is on patrol. */
  alerted: boolean;
  /** Set once anyone attacks it. */
  attacked?: boolean;
  /** Where it started the fight. */
  post: Hex | null;
  /** The last round it made an Opportunity attack. */
  reacted: number;
  /** Ids of the units it is Locked On to, oldest first. */
  locks: string[];
  conditions: Partial<Record<Condition, true>>;
  tactical: UnitTactical[];
  systems: UnitSystems[];
  /** Temporary changes, already included in its stats. */
  boosts: Boost[];
  weapons: UnitWeapon[];
  /** Bonuses the players apply by hand. */
  notes: Trait[];

  // This turn.
  moved: number;
  used: { mobility: 'move' | 'overboost' | null; tactical: string | null; weapons: number; systems: string[] };
  /** Attacks made with each weapon. */
  fired: number[];
}

export interface Group { id: string; name: string; side: Side; rolls: number[] }

export interface LogEntry { kind: 'turn' | 'roll' | 'move' | 'tactical' | 'hit' | 'miss' | 'gm' | 'end'; side?: Side; text: string }

export interface Walk { unit: string; path: Hex[]; verb: 'moved' | 'Overboosted'; passed: string[] }

export interface Battle {
  map: BattleMap;
  units: Unit[];
  groups: Group[];
  rules: CombatRules;
  phase: 'deploy' | 'fight' | 'over';
  round: number;
  /** Group ids in turn order. */
  order: string[];
  turn: number;
  /** The state of the dice, so a seed always gives the same fight. */
  dice: number;
  winner: Side | null;
  /** A move that stopped for an Opportunity attack. */
  pending: Walk | null;
  log: LogEntry[];
}

/** One-off changes to an attack, for effects the simulator doesn't apply by itself. */
export interface Adjust { roll?: number; damage?: number; range?: number }

/** Everything a person or the enemy logic can do in a battle. */
export type Action =
  // Before the fight.
  | { type: 'cover'; hex: Hex }
  | { type: 'scatterCover' }
  | { type: 'start' }
  // A unit's turn.
  | { type: 'move' | 'overboost'; unit: string; to: Hex }
  | { type: 'lockOn'; unit: string; target: string }
  | { type: 'tactical'; unit: string; index: number; to?: Hex }
  | { type: 'systems'; unit: string; index: number; target: string }
  | { type: 'attack'; unit: string; weapon: number; target?: string; hex?: Hex; group?: string[]; adjust?: Adjust }
  | { type: 'endTurn' }
  // Answers to an Opportunity.
  | { type: 'opportunity'; unit: string; weapon: number }
  | { type: 'pass' }
  // GM controls.
  | { type: 'place'; unit: string; to: Hex }
  | { type: 'setDurability'; unit: string; value: number }
  | { type: 'setCondition'; unit: string; condition: Condition; on: boolean }
  | { type: 'setStyle'; unit: string; style: StyleId }
  | { type: 'resupply'; unit: string };
export type ActionOf<T extends Action['type']> = Extract<Action, { type: T }>;

/** The odds and damage of one attack on one target. */
export interface Shot {
  sides: 20 | 100;
  accuracy: number;
  evasion: number;
  partial: boolean;
  /** The die has to beat this. */
  needed: number;
  spec: Damage;
  change: { extra: number; resist: number; explosive: boolean; minimum: number };
  chance: number;
  /** For reading: a number, or a range such as "1 to 6". */
  damage: number | string;
  evaded: number | string;
}
/** `problem` says why the attack isn't allowed, or is null. */
export type Preview = Shot & { problem: string | null };
export interface Hit { target: Unit; shot: Shot }
export interface Offer { unit: string; weapon: number }
/** A hex a unit can get to, and the way there. */
export interface Route { hex: Hex; cost: number; risk: number; path: Hex[] }
