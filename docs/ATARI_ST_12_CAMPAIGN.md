# Atari ST 1.2 campaign regression

## Connected runs

Two automated routes take a party from the Hall of Champions to the victory screen in the supplied TypeScript game. Both use seed 127, a virtual clock and 240 ms logical ticks. Each run starts from a fresh store, recruits the same four champions and checks a connected path through all 14 levels. They use the normal store actions for movement, inventory, combat and spells. Neither imports a save, grants equipment, changes stats directly or edits the world.

| Run | Monster AI | Events | Game ticks | Final HP, Stamm / Hissssa / Chani / Wuuf |
| --- | --- | ---: | ---: | --- |
| Tactical | Active, including during sleep | 5,710 | 32,206 | 148 / 38 / 78 / 98 |
| Puzzle regression | Stationary | 4,173 | 33,015 | 169 / 190 / 52 / 42 |

**Scope.** The scripts have map knowledge, can see monster positions and inventory, and use a fixed sequence of waits optimized for this seed. They can issue several commands within a single logical tick. Even the active run is assisted. It does not measure human reaction time or prove identical behavior on an Atari ST. Other seeds, optional rooms, alternate endings and all possible command sequences remain outside this check.

## Reproduction

From the repository root with dependencies installed, run

```powershell
node scripts/atari-st12/campaign.mjs --monsters
Get-FileHash .tmp/atari-campaign/monsters.json
node scripts/atari-st12/campaign.mjs
Get-FileHash .tmp/atari-campaign/trace.json
```

For each mode, two independent Node processes rebuilt the game and produced byte-for-byte identical traces. The runner builds a private esbuild bundle of the current sources and deletes it on load. Each mode clears its own previous output at startup. The tactical run exits nonzero on a lost champion or failed route check and includes a `failure` field with the position and nearby enemies. The puzzle run writes only after victory. Each JSON result includes `seed`, `limitations`, zero-based `levels`, `elapsedGameTimeTicks`, `gamePhase`, `party`, `counts` and `trace`. Events include a tick, position as `[map, x, y, facing]`, event and details. Combat events group attacks by target square. Elapsed game ticks pause during the ending.

| Result | SHA-256 |
| --- | --- |
| `monsters.json` | `C388818097BE321D2E7D49FD8D54C6793959959A52D7623212CD99063B0C3AE7` |
| `trace.json` | `FFE9D0FCBECAAE940ED1321C981CCA4F183F74A7D5F2035D8040FC3A1F92F6FA` |

## Tactical replay with monster turns

`--monsters` advances `tickGameplayFrame` during exploration and sleep. It records 4,436 movement events, 28 stair transitions, 101 pickups, 52 wall item uses, 74 sleeps and 11 interruptions. It uses the same underlying game and rules as the browser. It can turn, swap items, choose a spell and attack automatically, so human play can be slower and more dangerous.

The party climbs and descends through the same connected dungeon. In this run the party changes equipment, reorders the front row, retreats, uses Wuuf's flask to brew healing and stamina potions, and changes direction to avoid moving enemies. Coordinates below are local to each level, with the first square numbered (0,0).

| Game tick | Player level | Evidence from the active run |
| ---: | ---: | --- |
| 8,106 | 3 | The party picks up the first Ra Key after the two-coin puzzle. |
| 16,338 | 5 | All four champions reach the stairs beyond the worm corridor. |
| 18,511 | 6 | Hissssa collects the Vorpal Blade after the Riddle Room. He equips it in the level 8 ghost hall, then switches back to the Axe. |
| 21,422 | 10 | The party descends for the Green Gem chest, then returns to level 9. |
| 24,244 | 9 | The party obtains the second Ra Key. Stamm and Hissssa move the keys into their left hands before the Gigglers on level 10. |
| 24,801 | 10 | The party retrieves the second Key of B from (15,8) after tracking its mobile carrier. It takes the Magnifier route and skips the optional Skeleton lock on this level. |
| 28,273 | 11 | The party recovers the Ruby Key, opens the Skeleton stairway, gets food from the chest and takes two green Magical Boxes. |
| 28,685 and 28,800 | 12 | Chani and Wuuf spend the two boxes on Freeze Life. The party defeats the Animated Armour with the Emerald Key, then uses it to reach the third Ra Key. |
| 30,129 | 12 | After passing the armour patrol and crossing the moving pits, the party takes the Master Key. |
| 30,994 | 7 | The party retrieves the Firestaff after opening the Ra doors and recovering the Winged Key. |
| 32,064 | 14 | Chani casts Invisibility. The party passes the dragon, opens the Square Key door and reaches the Amalgam. |
| 32,104 | 14 | Wuuf has cast Zokathra and used it. Stamm equips the completed Firestaff. |
| 32,200 to 32,206 | 13 | The party cages (16,2), (15,1) and (16,0), then fuses Chaos at (16,1). The script checks the Grey Lord, four ending messages, removal of the cages, victory and all four survivors. |

## Puzzle regression with stationary monsters

The default run advances game time, projectiles and doors while omitting autonomous monster turns. This isolates puzzles and allows sleeping in front of enemies. It still checks damage from traps, food, water, stamina, spell costs, door timing, sensors, equipment and key consumption. It records 3,650 forward movements, 30 stair transitions, 103 pickups and 53 wall item uses. This route fights the dragon and uses a different solution to cage Chaos. Counts overlap.

The table uses player-facing level numbers. Internally map 0 is level 1. Repeated visits are grouped by level.

| Level | What the replay exercises |
| --- | --- |
| 1 | Enter the Hall, find four mirrors, resurrect the champions and descend. |
| 2 | Collect keys, weigh down plates with items, open doors and use the arrow and coin. |
| 3 | Retrieve four gold keys and the first Ra Key. Verify the two-coin door stays shut after coin one and opens after coin two. |
| 4 | Chop through doors, fight worms, collect food, operate timed switches and retrieve the Bow. |
| 5 | Collect the Gold Coin and Blue Gem and visit a fountain. |
| 6 | Verify the Riddle Room door stays shut after two correct items and opens after the Bow. Open the iron locks, cast Zo and traverse the pulsing teleporters. |
| 7 | Return later with three Ra Keys. Open the Ruby lock, recover the fourth Ra Key and Winged Key, and use the Master Key to take the Firestaff. |
| 8 | Use Solid and Skeleton keys, drop the Green Gem through the pit, and later return through the hidden corridor. |
| 9 | Recover the Green Gem chest via level 10, cross the fireball corridor and obtain Corbamite and the second Ra Key. |
| 10 | Navigate the rotating teleporter area, use two Keys of B and retrieve the Magnifier and a Skeleton Key. |
| 11 | Traverse the directional room, use the Magnifier, take the Ruby Key and restock from the food chest. |
| 12 | Use Topaz and Emerald keys, retrieve the third Ra Key and cross rotating pits in both directions for the Master Key. |
| 13 | Descend to the dragon first. On return, cage both available exits around Chaos at the map boundary, including the party square. Fuse and advance through the ending. |
| 14 | Use the Winged and Square keys, defeat the 2,700 HP dragon, cast Zokathra and exchange the staff for its completed form at the Amalgam. |
