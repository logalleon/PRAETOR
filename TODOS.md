# To do

Settled rules are in [DECISIONS.md](DECISIONS.md). Move an answer there once it is decided.

## Questions for Logan

### Combat rules

- [ ] **What does Flying do?** Can it pass over units and terrain, and can melee weapons reach it? The simulator shows it but moves the drone like any other unit.
- [ ] When exactly does Opportunity trigger? The simulator uses stepping off a hex that is close enough, so charging in and stopping is safe.
- [ ] What does Cover do against weapons without Homing? The simulator blocks them completely. The alternative is an Evasion bonus.
- [ ] Is Disrupt only for locks on yourself, or can it protect an ally?
- [ ] How long do Stunned, Immobilized and Jammed last, and what causes them?
- [ ] What damage does an unarmed attack do?
- [ ] Besides Lock On, what gives Accuracy?
- [ ] Do natural 1s and 20s do anything?
- [ ] Terrain beyond cover: rough ground and height.
- [ ] Confirm or change the numbered assumptions in DECISIONS.md.

### Parts and enemies

- [ ] Confirm the Light Mars-Model UCAM's Threat (0 for now).
- [ ] React to the two draft enemies: Heavy Vulcan-Model UCAM and Mercury-Model Disruptor UCAM.
- [ ] React to the proposed Targeting and Scanning values on Heads.
- [ ] What Scanning do the Light Kinetic Cannon and Aerial Assault Drone have?
- [ ] Add a shotgun. The catalog has none, so nothing has Opportunity 2 yet.
- [ ] Should the Sparrow Micro-Missiles and Swarm Rack be Homing? Only the Harrier is.
- [ ] Which player weapons should be Limited, and which frames shorten the Overboost cooldown, Disrupt or Resupply? None do yet.
- [ ] Which player Cores have Electric Resistance, and which weapons deal electric damage? None do yet.
- [ ] Review the proposed Role bonuses against the new turn. A third weapon now adds choice, not damage, because a turn fires two at most.
- [ ] Can an enemy be a full Praetor build?
- [ ] Can blocks be formed or joined mid-fight, for example by reinforcements?

## Simulator

- [x] Hex grid, turn order, blocks, movement, attacks and damage
- [x] Both sides controlled by hand
- [x] Two-action turns, Overboost cooldown, Lock On, Disrupt, Disengage, Limited weapons and conditions
- [x] Cover, line of sight, Scanning, Homing and Opportunity
- [ ] Flying, once its rules are decided
- [ ] Structured versions of conditional effects, such as "if you haven't moved" or "the target is Jammed". For now you apply them with the attack adjustments and the GM controls.
- [ ] Enemy logic, once Logan writes the rules for it
- [ ] More terrain, once its rules are decided
- [ ] Save and reload named encounters
- [ ] Run a fight many times without the page, to test what makes a fight fair (needs enemy logic)
