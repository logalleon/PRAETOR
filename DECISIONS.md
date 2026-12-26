# Decisions

What Logan has settled about the game and the combat simulator. Open questions and work to do are in [TODOS.md](TODOS.md).

When a decision changes, edit its entry and date it. **Assumptions** are choices the simulator had to make to run. They hold until Logan confirms or replaces them.

## Combat simulator

*2026-12-26*

- The simulator lives in this repo and builds on the base rules and the loadout sandbox.
- It is played on a **hex grid**.
- **Stage 1:** a person controls both sides.
- **Stage 2:** Logan writes a small set of rules, and game logic runs the enemy side so Logan can focus on the players.

## Turn order

*2026-12-26*

- Each player and each enemy block rolls a **d20**. Highest goes first.
- There are no bonuses to this roll for now.

## Enemy blocks

*2026-12-26*

- Enemies act as a **block**. For example, two Unmanned Combatant Assault Mechs (UCAMs) can be one block and three stationary cannons another.
- Within a block, enemies attack in whatever order the GM thinks is best against the players.
- Once a block is established, it **can't be broken up**.

## Attack rolls and Evasion

*2026-12-26*

| Attacker | Rolls | Hits when |
|---|---|---|
| Player | d20 + Accuracy bonuses | the total matches or exceeds the enemy's Evasion |
| Enemy | d100 | the roll matches or exceeds the player's Evasion |

- Enemy Evasion moves in 5% steps, because each step is one face of a d20.
- Player Evasion is a percentage, so it can be much finer.

## Enemy Threat

*2026-12-26*

- Enemies have a Threat rating, as players do.
- In general, a fair fight matches the enemies' total Threat to the players' total Threat.
- Against a party of new Threat 0 players, either of these is fair:
  - four Threat 0 UCAMs
  - one Threat 1 UCAM and two drones at Threat -1/2 each
- Some enemies have slightly negative Threat, because they have 0 Evasion and usually die in one hit.

## Enemy stat block

*2026-12-26*

A stat block has Movement, Durability, Armor, Heat Res., Explosive Res., Electric Res. and Evasion, then a list of attacks, each with a range and damage. "Nil" means none, stored as 0. In the data, `null` means "not decided yet".

> **Cortez United Light Kinetic Cannon** (stationary)
> Movement: Nil
> Durability: 3
> Armor: Nil
> Heat Res.: Nil
> Explosive Res.: Nil
> Electric Res.: Nil
> Evasion: 0
>
> **Attacks**
> *Kinetic Rounds:* Range 8, Damage 2 Kinetic

## Assumptions in the simulator

Each of these is easy to change. They are not Logan's decisions yet.

1. **Turn order is rolled once**, at the start of the fight. Ties roll again.
2. **A turn is movement plus every weapon.** A unit can move up to its Movement and fire each weapon once. A weapon with two attacks can split them between targets.
3. **Attacking ends a unit's normal movement.** Otherwise the Skirmish Legs bonus, "after you attack, you may move 1 hex", would do little. It is a switch under Rules.
4. **Overboost is a separate straight-line move**, allowed before or after attacking, so a glass cannon can shoot and then retreat. Used in round 1, it is ready again in round 4.
5. **Units block movement**, friend or foe. There is no terrain and no line of sight yet.
6. **Damage:** Armor reduces kinetic hits, Heat Res. heat hits and Explosive Res. explosive hits and Electric Res. electric hits. A hit always deals at least 1. This comes from the parts draft.
7. **Units in a block can interleave.** One can move, another attack, and the first attack after that.
8. **Destroyed at 0 Durability.** The fight ends when one side has nobody left.
9. **Electric is a fourth damage type**, taken from the Electric Res. line. Player Cores have 0 Electric Res. unless one is set.
10. **UCAM and drone stats are placeholders.** Only their Threat, and the drone's 0 Evasion, come from Logan.
