# Enemy styles

*Draft, 2026-12-26. Ravager, Launcher and Unique are Logan's ideas. The rest, and all the details, are proposals.*

A style says how an enemy behaves. A GM can use it as a quick guide, and the simulator's enemy logic will follow it. An enemy has one style, separate from its stats, so the same UCAM can be a Ravager in one fight and a Hunter in the next.

The simulator's side of each style is a few numbers in [sandbox/enemy-styles.js](sandbox/enemy-styles.js). Editing this file alone doesn't change how the enemies play, so change both together.

## Every style

Unless its style says otherwise, an enemy:

1. Finishes off a target it can destroy this turn.
2. Skips targets it can't damage, such as one whose Armor stops the whole hit.
3. Avoids explosions that would catch its own side.
4. Breaks ties by picking the closest target.

## Patrols

UCAMs, manned mechs and other smart enemies always know where the players are. Mechs dropping into a warzone get noticed, and long-range sensors pick them up.

Turrets, drones and other simple machines don't. They patrol, or just scan if they can't move, until a player comes within their Scanning range or attacks them. That alerts their whole block, which then follows its style for the rest of the fight. A GM can choose any patrol path. The simulator walks them 3 hexes to each side of where they started.

## The styles

### Ravager

*Advances relentlessly.*

- **Targets:** the closest player it can get to. It goes for someone in the open rather than a target behind full cover, because it won't smash into a wall.
- **Moves:** straight at the target, by Overboost if it has one. It ignores Opportunity attacks.
- **Actions:** move and attack. It attacks twice once it is close.

### Launcher

*Keeps its distance and fires from far away.*

- **Targets:** the easiest player to hit within range, or a group it can catch in one blast.
- **Moves:** to stay near its longest range, behind full cover if it has Homing or Arcing weapons. It backs away from anyone within 3 hexes.
- **Actions:** Lock On first, then fire every turn.

### Sentinel

*Holds a position.*

- **Targets:** whoever is closest to what it guards.
- **Moves:** only to reach cover or return to its post. It never chases.
- **Actions:** attack twice, or Lock On if nobody is in range.

### Swarm

*Weak alone, dangerous together.*

- **Targets:** one player for the whole block, the one with the least Durability left.
- **Moves:** to surround the target from different sides, spread out so one blast can't catch them all.
- **Actions:** move and attack. It doesn't Lock On or retreat.

### Hunter

*Picks off whoever is alone.*

- **Targets:** the player furthest from their allies, or one that is already failing.
- **Moves:** from cover to cover, around the side. It ends its turn out of sight when it can.
- **Actions:** attack, then move or Disengage back to cover.

### Disruptor

*Makes the players' turns worse.*

- **Targets:** the player with the highest Threat.
- **Moves:** to stay behind its allies, at the edge of its range.
- **Actions:** Disrupt when it is Locked On. Otherwise it uses weapons that inflict conditions on someone who doesn't have one yet.

### Unique

*A named pilot with a story.*

A Unique enemy has its own paragraph instead of a list. The paragraph says what the pilot wants, how they fight, and what makes them change their mind. Only Unique mechs can explode when they reach 0 Durability. The GM plays it, and the simulator falls back on the closest style above.

> **Name, mech:** Who they are and what they want from this fight. Who they go for first, and why. The one thing they never do. What makes them retreat, surrender or lose their temper.
> **Closest style:** Hunter

## Suggested styles for current enemies

| Enemy | Style |
|---|---|
| Light Kinetic Cannon | Sentinel |
| Light Mars-Model Kinetic UCAM | Hunter |
| Aerial Assault Drone | Swarm |
| Heavy Vulcan-Model UCAM (draft) | Ravager |
| Mercury-Model Disruptor UCAM (draft) | Disruptor |
