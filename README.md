# PRAETOR

A mech tabletop RPG with a Roman flavor. This repo holds the game's data and a sandbox for testing loadouts and balance.

## Run the sandbox

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing to install.

```
npm start        # then open http://localhost:4747
npm run report   # print every saved build in the terminal
npm test
```

- **Loadout:** pick parts and weapons, and change any stat in place. The panel shows cost, Draw, Threat, Overboost, active Role bonuses and why a build isn't legal.
- **Catalog:** edit every part and weapon in a table. To add one, duplicate the closest match.
- **Rules:** License caps and prices, the Overboost cap, the starting budget and the price formula.
- **Saved builds:** the table at the bottom updates with every edit and shows what each number was before.

Stat edits stay on the page until you choose **Save to file**. Saving or deleting a build writes to its file straight away. If you or Claude Code change the files directly, the open page picks it up within a couple of seconds.

## Files

| File | What it is |
|---|---|
| `data/game.json` | Every part, weapon and rule number. The one file to balance. |
| `data/builds.json` | Saved builds. |
| `sandbox/engine.js` | The rules, as pure functions. Used by the page, the report and the tests. |
| `sandbox/server.js` | Local server that reads and writes the data files. |
| `sandbox/app.js` | The page. |

## What the numbers assume

Most stats and prices are still proposals. These rules are open too, and the sandbox takes a side so it can calculate:

- A Role Core plus two matching parts reaches the Role 4 bonus.
- A Light weapon in a Heavy slot gives 2 Underweight. Empty and Unique slots give none.
- Movement and evasion come from the Mobility part. Each Core has its own Overboost maximum.
- The Threat cap applies to the whole mech. You can switch it to each item under Rules.
- "Choose one weapon" bonuses go to the weapon that gains most, and apply to each of its attacks.

Total damage is the sum of every weapon's attacks if they all hit, before armor. It leaves out conditional effects such as "if you haven't moved", which appear as text only.

### Effects

A bonus or weapon can carry an `effects` list, which is what changes the numbers. The `text` beside it is only for reading, so change both together.

```json
"effects": [{ "stat": "evasion", "add": 10 }]
```

`stat` is one of `durability`, `armor`, `heatRes`, `explosiveRes`, `movement`, `evasion`, `underweight` or `damage`. A `damage` effect also needs `sizes`, such as `["Light"]`. Adding `"when": "underweight"` applies it only while a slot is underweight.

## Toward a combat simulator

`assemble(game, build)` in `sandbox/engine.js` returns a complete unit: defenses, movement, evasion, Overboost, and each weapon with its type, range and damage per attack. A simulator can start from that, and enemy Praetors can be ordinary builds. It still needs the attack roll, turn order, a way to describe non-Praetor enemies, and structured versions of the conditional effects.
