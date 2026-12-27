# To do

Settled rules are in [DECISIONS.md](DECISIONS.md). Move an answer there once it is decided.

## Questions for Logan

### Combat rules

- [ ] Can a mech's explosion be evaded? Not for now.
- [ ] When are lost weapon systems repaired?
- [ ] Can fliers pass over other units, or only terrain? Only terrain for now.
- [ ] Does partial cover help against Homing and Arcing? It does for now.
- [ ] Is Disrupt only for locks on yourself, or can it protect an ally?
- [ ] What damage does an unarmed attack do?
- [ ] Terrain beyond cover: rough ground and height.
- [ ] Confirm or change the numbered assumptions in DECISIONS.md.

### Parts and enemies

- [ ] React to the draft in ENEMY_STYLES.md.
- [ ] Settle how much Threat a point of Armor adds. About 2 fits "Armor 3 is Threat 6".
- [ ] Confirm the Shield Unit's size, Threat and price, and the Foundry 10 losing its Armor.
- [ ] Which weapons get a Minimum? With its Shield Unit up, the Testudo wall can stop every attack of the current Threat 0 enemies when it stands still.
- [ ] Which Heads, Role bonuses and sniper-style weapons give Accuracy, and which parts besides Mobility give Evasion? The fields are ready, but nothing uses them yet.
- [ ] Confirm the Light Mars-Model UCAM's Threat (0 for now).
- [ ] React to the two draft enemies: Heavy Vulcan-Model UCAM and Mercury-Model Disruptor UCAM.
- [ ] React to the proposed Targeting and Scanning values on Heads.
- [ ] Revisit the Gladius missile boat, Corvus controller and Mixed gun platform once Logan's new parts and weapons are in. They dropped their Threat 2 weapons to fit $20,000.
- [ ] Add the parts and weapons from Logan's spreadsheet.
- [ ] Check License prices and mission pay against the new part prices.
- [ ] Railguns: stats, how much damage piercing full cover costs, and which cover stops them.
- [ ] Should the Swarm Rack use Burst instead of its own text?
- [ ] Should the Sparrow Micro-Missiles and Swarm Rack be Homing? Only the Harrier is.
- [ ] Which player weapons should be Limited, and which frames shorten the Overboost cooldown, Disrupt or Resupply? None do yet.
- [ ] Which player Cores have Electric Resistance, and which weapons deal electric damage? None do yet.
- [ ] Review the proposed Role bonuses against the new turn. A third weapon now adds choice, not damage, because a turn fires two at most.
- [ ] Review the type given to each Role bonus, and the Systems assumptions in DECISIONS.md.
- [ ] Can enemies have Systems too? The enemy logic would need to learn to use them.
- [ ] Can an enemy be a full Praetor build?
- [ ] Can blocks be formed or joined mid-fight, for example by reinforcements?

## Simulator

- [x] Hex grid, turn order, blocks, movement, attacks and damage
- [x] Both sides controlled by hand
- [x] Two-action turns, Overboost cooldown, Lock On, Disrupt, Disengage, Limited weapons and conditions
- [x] Cover, line of sight, Scanning, Homing and Opportunity
- [x] Partial cover, Flying, Spread, dice damage, Arcing and Burst
- [x] Minimum damage, zero Durability, weapons that inflict conditions, and grenades at empty hexes
- [ ] Piercing, for railguns
- [ ] Ceilings, which stop Homing and Arcing
- [x] Types for Role bonuses, and **Systems** actions in the simulator
- [x] Convert the code to TypeScript, with Vite
- [ ] Structured versions of conditional effects, such as "if you haven't moved" or "the target is Jammed". For now you apply them with the attack adjustments and the GM controls.
- [x] Enemy logic that follows ENEMY_STYLES.md
- [ ] Stealth missions, much later
- [ ] Adjust the styles once Logan has reviewed them
- [ ] More terrain, once its rules are decided
- [ ] Save and reload named encounters
- [ ] Run a fight many times without the page, to test what makes a fight fair (the enemy logic can play both sides, but its styles aren't meant for players)
