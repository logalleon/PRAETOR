# To do

Settled rules are in [DECISIONS.md](DECISIONS.md). Move an answer there once it is decided.

## Questions for Logan

### Enemies

- [ ] The rest of the Light Kinetic Cannon: the Electric line, Evasion, Threat, and its weapon's damage and range. The simulator won't deploy it until these are filled in.
- [ ] Is Electric a fourth damage type? If so, do player Cores get an Electric Resistance, and which weapons deal it?
- [ ] Real stats for the UCAMs and drones. The current ones are placeholders.
- [ ] How does the number of enemies count toward a fair fight? By total Threat alone, one Threat 0 UCAM is as fair as four. One fix is to match the number of units first, then Threat.
- [ ] Can blocks be formed or joined mid-fight, for example by reinforcements?
- [ ] Can an enemy be a full Praetor build? Its Evasion percentage would need turning into a d20 number.

### Combat rules

- [ ] Confirm or change the numbered assumptions in DECISIONS.md.
- [ ] What gives Accuracy? No part or weapon has it yet.
- [ ] Player effects that change Evasion by a percentage (Soft jam, Resonance lock, the Harrier) now hit enemies on a d20 scale. Is 10% simply 2 points?
- [ ] "Match or exceed" means Evasion 1 is the same as 0, since every roll is at least 1. Should real Evasion start at 2?
- [ ] Do natural 1s and 20s do anything?
- [ ] Terrain: cover, obstacles, rough ground, height and line of sight.

## Simulator

- [x] Hex grid, turn order, blocks, movement, Overboost, attacks and damage
- [x] Both sides controlled by hand
- [ ] Structured versions of conditional effects, such as "if you haven't moved". For now they show as reminders, and you apply them with the attack adjustments and the GM controls.
- [ ] Enemy logic, once Logan writes the rules for it
- [ ] Terrain, once its rules are decided
- [ ] Save and reload named encounters
- [ ] Run a fight many times without the page, to test whether matching Threat is really fair (needs enemy logic)
