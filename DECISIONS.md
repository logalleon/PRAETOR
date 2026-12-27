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
| Player | d20 + Accuracy bonuses | the total **beats** the enemy's Evasion |
| Enemy | d100 | the roll **beats** the player's Evasion |

- Enemy Evasion is written as a percentage in 5% steps. Each step is one face of a d20, so Evasion 10% counts as 2 and is hit on a 3 or more.
- Beating Evasion replaced "match or exceed" the same day, for both sides. An Evasion of 10% now means a 10% chance to be missed.
- One point of Accuracy is worth 5%: 1 on a player's d20, or 5 on an enemy's d100.
- Player Evasion is a percentage, so it can be much finer.
- A player's base Evasion comes from the **Mobility part**, and other parts can add to it. In general, the more Durability a part has, the less Evasion it gives.
- **Accuracy** comes from Lock On, some Heads, some Role bonuses and sniper-style weapons.
- **There are no critical hits.** A natural 1 or 20 does nothing special.

## Damage, Armor and resistances

*2026-12-26*

- **Armor** absorbs that much Kinetic damage from each hit. Heat, Explosive and Electric Resistance do the same for their own types.
- They can stop a hit completely. This replaces the simulator's earlier rule that a hit always deals at least 1.
- **Minimum X** on an attack means a hit always deals at least X.
- Armor is a big advantage early on, so each point generally adds Threat. A Core with Armor 3 would likely be Threat 6.
- The exception is that **certain Testudo Cores start with 1 Armor**. The Palisade does, at Threat 0.
- Other early Armor is temporary and comes from the Shield Unit, which replaces the Scutum.

> **Cortez United Shield Unit**
> Limited: 2
> Tactical: You gain 1 Armor until the start of your next turn

## Zero Durability

*2026-12-26*

When a player's or **Unique** enemy's mech drops to 0 Durability, roll a **d10**:

- **On a 10 (the 0 face)**, it explodes. The pilot dies, and it deals **1d12 Explosive damage per License level** to everything within 1 hex (Burst 1).
- **On anything else**, its systems are failing. It loses **two weapon systems** and returns to **License level + 1** Durability.
- **Lost weapons are random.** Number the weapons on a d6, or a d8 for a mech with many, and roll until two are hit.
- **The next time** it drops to 0, it explodes without a roll.

Every other enemy is simply destroyed at 0.

## Licenses and Role bonuses

*2026-12-26*

- The Threat cap covers the **whole mech**: 6, 12, 20 and 30 for Licenses I to IV, and none for V. A License I pilot can field one signature weapon if nothing else on the mech has Threat.
- The Core counts double for its Role, so a Core and **two matching parts reach the 4-part bonus**.

## Action economy

*2026-12-26*

Each turn, players and enemies alike can take:

- one **Mobility** or **Weapon System** action, and
- one **Tactical** or **Weapon System** action.

So a turn is at most two actions, with at most one Mobility and one Tactical among them.

### Mobility

- **Move:** up to your Movement in hexes. You can interrupt it to fire, such as move 2, shoot, move 2.
- **Overboost:** up to Overboost + Movement hexes in a straight line. It can't be interrupted, and you don't have to go the full distance.
- After an Overboost, set a d6 to 3. Lower it by 1 each turn. When it is gone, you can Overboost again. Some Praetor frames can shorten this.

### Weapon System

- Use a weapon on one mount point. The same weapon can't be fired twice in a turn.
- **Limited N:** the weapon has N charges, tracked with a die from the start of combat. They come back only with a **Resupply**, usually after combat or from some special frames.

### Tactical

- Any Praetor frame bonus marked **Tactical**.
- **Lock On:** +2 Accuracy (10%) against one enemy. It lasts, so you do it once per enemy, and again to change targets. You can hold as many locks as your Head's **Targeting** value.
- **Disrupt:** clears Lock On. Both sides can have it, but typically only higher-Threat enemies do.
- **Disengage:** move 2 without triggering Opportunity weapons. Seen so far on the Light Mars-Model UCAM.

### Systems

- **Systems** is a **free action** that comes from Role bonuses. It doesn't use up either of the turn's two actions.
- It is written with the tag first: "Systems - Once per turn, give an ally within 3 hexes +10% evasion until your next turn."
- Every Role bonus has a **type**, which is how the simulator knows what to do with it: Passive, Conditional, Triggered, Systems, Tactical or Upgrade. README.md explains each one.

## Scanning, Homing, Cover and Flying

*2026-12-26*

- **Scanning X** is a Head stat. The unit picks up enemies within X hexes, even ones it can't see.
- **Homing** weapons can fire at any enemy that has been picked up and is in range, seen or not. A unit can pick up an enemy, move toward it, then fire.
- **Full cover** is something like a large wall. It blocks direct shots from every weapon.
- **Homing** and **Arcing** weapons can still hit behind full cover, unless something like a ceiling is in the way. This replaces the earlier rule that Homing can't.
- **Railguns** can pierce most full cover, with a damage falloff. They are very high Threat, late-game weapons.
- **Partial cover** gives +20% Evasion.
- Enemies have **Scanning 10** unless their stat block says otherwise.
- **Drones and turrets see less far:** 1 or 2 hexes beyond their weapon's range. The simulator uses 1, so the drone has Scanning 6 and the cannon 9.
- **Fliers** can pass over terrain, and melee can't hit them.
- Homing can be fired **from Cover**, as long as the path the shot flies isn't longer than its range.

## Opportunity

*2026-12-26*

- Weapons such as shotguns and melee weapons have **Opportunity 1** or **Opportunity 2**. The number is how close an enemy has to be to trigger it.
- When an enemy moves past a unit with such a weapon, that unit may attack it. Only **moving away** triggers it.
- Like attacks of opportunity in D&D, this can happen only once each round.

## Spread

*2026-12-26*

- A **Spread** weapon hits a triangle in front of it. Spread 2 covers three hexes, so up to three enemies.
- Roll once for damage, and roll separately against each enemy's Evasion.

> **HAS Medium Weight Tactical Shotgun**
> Size: Medium
> Range: 2
> Spread: 2
> Opportunity: 2
> Damage: 1d6 Kinetic
> Threat: 2

## Burst and explosives

*2026-12-26*

- **Burst N:** also hits everything within N hexes of the target for falloff damage. "Damage 4/2" means 4 on the target hex and 2 around it.
- **Explosions hurt your own side too.** That is their risk.
- A Burst weapon can be thrown at an **empty hex**, for example to avoid hitting an ally.
- **Explosives that are evaded still deal half damage**, rounded down. For 4/2, that is 2/1.

> **Cortez HE Grenade**
> Range: 4
> Arcing
> Limited: 3
> Damage: 4/2 Explosive
> Burst: 1
> Size: Light
> Threat: 1

## Conditions

*2026-12-26*

| Condition | Effect |
|---|---|
| Stunned | No actions. The unit skips a turn. |
| Immobilized | Can't move. |
| Jammed | Can't use weapon systems. Kinetic melee weapons, unarmed melee and some system-specific kinetic actions still work. |

- Weapons and Role bonuses can cause conditions.
- A condition lasts **one turn**.

## Enemy styles

*2026-12-26*

- Each enemy has a **style**, such as Ravager or Launcher, which tells the enemy logic and a real GM how it behaves.
- There are at most 6 to 8 styles, and one is always **Unique**: a specific pilot with their own paragraph.
- A **Ravager** goes for someone in the open instead of a target behind full cover.
- The simulator can run the enemy side by these styles, and enemies can still be played by hand.
- **Enemies always know where the players are**, because a GM controls them. The exception is simple machines such as turrets and drones, which patrol or scan until something alerts them.
- **Stealth missions** are an idea for later.
- The draft is in [ENEMY_STYLES.md](ENEMY_STYLES.md).

## Enemy Threat

*2026-12-26*

- Enemies have a Threat rating, as players do.
- A fair fight matches total Threat **and takes the number of units into account**.
- Against a party of new Threat 0 players, either of these is fair:
  - four Threat 0 UCAMs
  - one Threat 1 UCAM and two drones at Threat -1/2 each
- Some enemies have slightly negative Threat, because they have 0 Evasion and usually die in one hit.

## Enemy stat blocks

*2026-12-26*

"Nil" means none, stored as 0. In the data, `null` means "not decided yet". Enemies marked `"draft": true` in `data/game.json` are proposals, not decisions.

> **Cortez United Light Kinetic Cannon** (stationary)
> Threat: 0
> Movement: Nil
> Durability: 3
> Armor and all resistances: Nil
> Evasion: 0
>
> **Attacks**
> *Kinetic Rounds:* Range 8, Damage 2 Kinetic

> **Hylex Adaptive Systems Light Mars-Model Kinetic UCAM**
> Mobility: 4
> Durability: 12
> Armor and all resistances: Nil
> Evasion: 10%
> Scanning: 10
>
> **Weapons**
> *Light Rifle:* Range 6, Damage 3 Kinetic
> *Shoulder Light Seeking Missiles:* Range 8, Damage 2 Kinetic, Homing
>
> **Tactical**
> *Disengage:* Move 2 without triggering Opportunity weapons

> **Cortez United Aerial Assault Drone**
> Threat: -1/2
> Movement: 6 Flying
> Durability: 1
> Armor and all resistances: Nil
> Evasion: 0
>
> **Weapons**
> *Light Machine Gun:* Range 5, Damage 1 Kinetic

## Code

*2026-12-26*

- The code is **TypeScript**, built with **Vite**. Types should define properties such as the kinds of bonus.

## Prices

*2026-12-26*

- **Threat** adds $2,000 per point up to 10, and $3,000 for each point beyond 10. This applies to every part and weapon.
- **Heads, energy weapons and explosive weapons** each cost $500 more.
- These come on top of the base prices, so they are minimums: at least $6,500 for a Threat 3 Head, $20,000 for a Threat 10 Core and $29,000 for a Threat 13 Core.
- Every item follows the formula. This replaces the earlier prices of $3,500 for the shotgun (now $5,500) and $3,000 for the HE Grenade (now $3,500).
- The **starting budget stays at $20,000**.

The base prices are still proposals. They are in `data/game.json` and under Rules in the sandbox. "Energy" is read as Heat and Electric damage.

## Assumptions in the simulator

Each of these is easy to change. They are not Logan's decisions yet.

### Turns

1. **Turn order is rolled once**, at the start of the fight. Ties roll again.
2. **The Overboost die drops at the start of that unit's turn.** Used in round 1, Overboost is ready again in round 4.
3. **A weapon with two attacks is one Weapon System action**, and the attacks can have different targets.
4. **A Limited charge is spent per action**, not per attack.
5. **Going over your Targeting value drops the oldest lock.** Lock On needs an enemy you can see or have picked up.
6. **Disrupt clears every lock held against the unit that uses it.**
7. **A condition lasts until the end of the target's next turn.** Weapons with `inflicts` put it on when they hit, even if Armor stops the damage. The GM can put any condition on or take it off.
8. **Units in a block can interleave** their actions.

### Cover and sight

9. **Full cover** is a whole hex that blocks movement and line of sight. Units don't block sight, and sight has no range limit.
10. **Homing flies around full cover, and Arcing goes over it.** A Homing shot needs a path no longer than its range. Both need a target the unit can see or has picked up. There are no ceilings yet.
11. **Partial cover can be walked through.** It helps a unit standing in it or with it right in front, against every ranged attack, Homing and Arcing included. It doesn't help against melee.
12. **Units block movement**, friend or foe, for fliers too. Fliers can cross full cover but can't stop on it.

### Opportunity and Spread

13. **"Moving away" means a step that starts within the weapon's Opportunity number and ends further from its owner.** Circling at the same distance is safe. The attack comes before the step.
14. **Each unit gets one Opportunity attack per round**, whatever weapons it has. It is optional, doesn't use up the unit's own turn, and makes a single attack. A Spread weapon still hits its whole triangle.
15. **Overboost triggers it. Disengage and GM moves don't.**
16. **Moves take the shortest route**, and the safest of the shortest ones.
17. **A Spread triangle can point any way**, with its first hex next to the attacker. It never hits the attacker's own side. Cover is checked for each target.

### Explosives

18. **The half-damage rule covers every Explosive weapon**, so it also applies to the Harrier, the Sparrow Micro-Missiles and the Swarm Rack.
19. **Everyone in a Burst has their own attack roll.** That includes the attacker, if it is close enough. Full cover shields units from the blast.
20. **Resistance comes off after halving.** A weapon's Minimum counts only when it hits, and not for Burst falloff.
21. **A grenade thrown at an empty hex** deals its falloff damage to everyone within its Burst. The hex must be in range, and seen or within Scanning. Homing weapons need an enemy to aim at.

### Stats

22. **Enemies have a Targeting value too**, 1 unless their stat block says otherwise. Player Heads have proposed Targeting and Scanning values.
23. **Every Praetor has an unarmed attack** for 1 kinetic damage at range 1, without Opportunity. Enemies don't have one unless it is listed.
24. **All melee weapons have Opportunity 1.** The Harrier Homing Launcher is the only player weapon with Homing.
25. **Four proposed Role bonuses are Systems:** Shared telemetry, Soft jam, Lead the way and Anchor line. They used to be Tactical.
26. **A Unique enemy counts as License I**, unless its data has a `license` number. That sets its explosion damage and the Durability it returns with. The fight ends when one side has nobody left.
27. **A mech's explosion has no attack roll**, so it can't be evaded. Explosive Resistance still helps. It can set off other mechs that follow this rule.
28. **Unarmed attacks and shields aren't weapon systems** that a failing mech can lose. A mech with two or fewer loses them all.
29. **Fair on paper** means equal total Threat and a number of units within one of each other. This fits both of Logan's examples for a party of four.
30. **The Shield Unit is a Medium item in a weapon slot**, at Threat 0 and $1,500, like the Scutum it replaces. It works while Jammed.
31. **The Foundry 10 Core has no Armor**, because it isn't a Testudo Core and has no Threat.
32. **The Light Mars-Model UCAM is Threat 0**, like the UCAMs in the first example.

### Enemy logic

33. **Alerted enemies also know the players' Armor, Evasion and Durability.** They still need sight or Scanning to attack. A patrol is alerted when a player comes within its Scanning, cover or not, or attacks it, and it wakes its whole block. The cannon and the drone patrol.
34. **Each step is chosen fresh.** A unit compares whole turns from every hex it can reach, then takes the first step of the best one. It doesn't plan past the current turn.
35. **The unit closest to a player goes first** in its block, and the others can act in between.
36. **Enemies take any Opportunity attack that can do damage.**
37. **Units without a style play as Ravagers.** A Unique enemy uses the style in its stats.

### Systems

38. **Stunned stops Systems, and Jammed doesn't.** They work at any point in the unit's turn, even with no actions left.
39. **The same bonus doesn't stack on one unit.** Different ones do.
40. **"Until your next turn" ends when that turn would start**, even if the unit that gave it is destroyed. "On its next turn" lasts to the end of that turn.
41. **"The next attack" is the next attack roll against the target**, from anyone, hit or miss. A change with no attack to use it on stays.
42. **Evasion can't go below 0.**
43. **A pull needs no roll** and takes the straightest free hex toward the puller. It doesn't trigger Opportunity attacks. It can't move a unit into full cover or another unit.
44. **An enemy has to be seen or within Scanning** to be the target of a Systems action.
45. **Full choir** lets Shared telemetry be used twice a turn, on two different allies.
