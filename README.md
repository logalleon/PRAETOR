# PRAETOR

A mech tabletop RPG with a Roman flavor. This repo holds the game's data and a sandbox for testing loadouts and balance.

## Run the sandbox

You need [Node.js](https://nodejs.org) 22.18 or newer.

```
npm install      # once, and again when package.json changes
npm start        # then open http://localhost:4747
npm run report   # print every saved build in the terminal
npm test         # check the types and run the tests
```

`npm run build` makes a production copy in `dist`, and `npm run preview` serves it. To try things without touching the real data, copy the `data` folder and set `PRAETOR_DATA` to the copy's path before `npm start`.

- **Loadout:** pick parts and weapons, and change any stat in place. The panel shows cost, Draw, Threat, Overboost, active Role bonuses and why a build isn't legal.
- **Catalog:** edit every part and weapon in a table. To add one, duplicate the closest match.
- **Rules:** License caps and prices, the Overboost cap, the starting budget and the price formula.
- **Combat:** set up players and enemy blocks, then play on a hex map, with the enemies automatic or played by hand. You can place cover, attacks show their odds before you roll, and every step can be undone. Enemy stats are in the Catalog.
- **Saved builds:** the table at the bottom updates with every edit and shows what each number was before.

Stat edits stay on the page until you choose **Save to file**. Saving or deleting a build writes to its file straight away. If you or Claude Code change the files directly, the open page picks it up within a couple of seconds.

## Files

| File | What it is |
|---|---|
| `data/game.json` | Every part, weapon, enemy and rule number. The one file to balance. |
| `data/builds.json` | Saved builds. |
| `sandbox/engine.ts` | The rules, as pure functions. Used by the page, the report and the tests. |
| `sandbox/combat.ts` | The combat rules, as pure functions on a plain JSON battle. |
| `sandbox/enemy-styles.ts` | How each enemy style behaves, as a few numbers. |
| `sandbox/enemy-logic.ts` | Chooses actions for the enemy side. |
| `sandbox/hex.ts` | Hex grid math. |
| `sandbox/combat-view.ts` | The Combat tab. |
| `sandbox/data-api.ts` | The part of the Vite server that reads and writes the data files. |
| `sandbox/types.ts` | The types of the game data and of a battle. |
| `sandbox/app.ts` | The rest of the page. |
| `DECISIONS.md` | What is settled, and what the simulator assumes. |
| `ENEMY_STYLES.md` | How each kind of enemy behaves. |
| `TODOS.md` | Open questions and work to do. |

## What the numbers assume

Most stats and prices are still proposals. These rules are open too, and the sandbox takes a side so it can calculate:

- A Light weapon in a Heavy slot gives 2 Underweight. Empty and Unique slots give none.
- Movement comes from the Mobility part. Each Core has its own Overboost maximum.
- "Choose one weapon" bonuses go to the weapon that gains most, and apply to each of its attacks.

Damage is the most a build can deal in one turn, before armor: its two best weapons on a single target, with every attack hitting and average dice. Damage can be a number or dice, such as `"1d6"`. A turn has at most two Weapon System actions. It leaves out conditional effects such as "if you haven't moved", which appear as text only.

### Effects

A bonus or weapon can carry an `effects` list, which is what changes the numbers. The `text` beside it is only for reading, so change both together.

```json
"effects": [{ "stat": "evasion", "add": 10 }]
```

`stat` is one of `durability`, `armor`, `heatRes`, `explosiveRes`, `electricRes`, `accuracy`, `targeting`, `scanning`, `overboostEvery`, `movement`, `evasion`, `underweight` or `damage`. A `damage` effect also needs `sizes`, such as `["Light"]`. Adding `"when": "underweight"` applies it only while a slot is underweight.

A weapon or enemy attack can have `"limited": 2` for two charges, `"opportunity": 1` or `2`, `"spread": 2`, and `"tags": ["Homing"]` or `["Arcing"]`. `"burst": 1` with `"falloff": 2` deals 2 damage to every other unit within 1 hex of the target. `"minimum": 1` means a hit always deals at least 1, `"accuracy": 2` adds 10% to that weapon's attacks, and `"inflicts": "jammed"` (or `stunned`, `immobilized`) puts that condition on a target it hits.

A Head can have `"accuracy"`, and any part can have `"evasion"`, which adds to the Mobility part's.

Equipment such as a shield goes in the weapons list with no damage and a `tactical` entry. `{ "kind": "boost", "stat": "armor", "add": 1 }` gives 1 Armor until the unit's next turn.

### Role bonus types

Each Role bonus has a `type`, which says when it applies and what else it needs.

| `type` | When it applies | Extra fields |
|---|---|---|
| `passive` | Always | `effects`, if it changes numbers |
| `conditional` | While something is true, such as "if you didn't move" | |
| `triggered` | At a certain moment, such as "when you hit" | |
| `systems` | A free action, once per turn. Shown as "Systems - " before its text | `action` |
| `tactical` | Costs a Tactical action | `action`, the same as an enemy's `tactical` entry, if the simulator can play it |
| `upgrade` | Improves another bonus of the same part | `of`, that bonus's name, and `set` for a new `range` or `targets` |

The simulator plays `systems` and `tactical` bonuses, and `passive` and `upgrade` ones that have data. It lists the rest for you to apply by hand.

A Systems `action` is one of these:

```json
{ "kind": "boost", "side": "ally", "range": 3, "stat": "evasion", "add": 10, "lasts": "yourNextTurn" }
{ "kind": "pull", "side": "any", "range": 3, "distance": 1 }
```

`side` is `ally`, `enemy` or `any`. A boost can be negative, and its `stat` can be `evasion`, `movement`, `armor` or a resistance. It `lasts` until `yourNextTurn`, through `theirNextTurn`, or for the `nextAttack` against the target. Add `"targets": 2` to allow two targets a turn.

### Enemies

Enemies are in the `enemies` list. A `null` stat is undecided, and `"draft": true` marks a proposal. `"flying": true` lets it cross terrain and avoid melee. Evasion is a percentage in steps of 5. Entries in an enemy's `tactical` list can have a `kind` the simulator understands, `disengage`, `disrupt` or `boost`. Without one, using it only spends the action. `"unique": true` marks a named pilot, whose mech can fail or explode at 0 Durability.

## Combat simulator

You control the players. Enemies play by hand, or by themselves with **Automatic enemies** on. While playing by hand, **Play one action** lets the enemy logic take a single step. Undo goes back to your own last choice when enemies are automatic. The rules it follows, and the ones it had to assume, are in [DECISIONS.md](DECISIONS.md).

Conditional effects such as "if you haven't moved" are not applied automatically. The unit panel lists them, and you apply them with the one-off attack adjustments or the GM controls.

### Building on it

- `createBattle(game, setup)` makes a battle from builds and enemy blocks.
- `act(battle, action)` returns the battle after one action, or throws an error that says why it isn't allowed. It never changes the battle you pass in.
- `actionsLeft`, `moveOptions`, `overboostOptions`, `disengageOptions`, `systemsTargets`, `spreadOptions`, `previewAttack` and `previewBlast` tell you what a unit can do and its odds.

When a move provokes an Opportunity attack, the battle stops with `battle.pending` set. Answer it with an `opportunity` or `pass` action. `pendingOffers(battle)` lists the choices.

`nextAction(battle)` in `sandbox/enemy-logic.ts` gives the enemy side's next action, or `null` when a person has to decide. Each enemy has a `style`, such as `"hunter"`. `"patrols": true` keeps it on patrol until a player comes within its Scanning or attacks it. The dice are stored in the battle, so the same seed and actions always give the same fight.
