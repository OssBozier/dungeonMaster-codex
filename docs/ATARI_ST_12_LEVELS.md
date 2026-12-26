# Dungeon Master, English Atari ST 1.2 across all 14 levels

The supplied STX was read directly and booted in the pinned hatariB emulator. Chrome completed the game with four survivors from the Hall to victory with autonomous monsters enabled, then repeated the result with 28 saves and reloads. **This is partial evidence of equivalence.** The campaign used automated game commands with map knowledge and a fixed random seed. The ST comparisons used prepared positions after the Hall and separate ending trials. Graphics, enemy scheduling and random state can differ.

The [disk audit](ATARI_ST_12_AUDIT.md) identifies the program, data files and selected 68000 instructions. The [content checks](ATARI_ST_12_CONTENT.md) cover all 12,087 tiles, 1,945 active records, starting equipment and 22 throws. The only intended rule change is the potion cap of 250 for four attributes.

The 930 baseline checks and 10,536 additional movements agreed on final map, coordinates and direction after aligning the initial conditions and sampling times. **11,466 matching cases** cover 11,118 distinct target squares and 348 follow-up stair commands. The original discrepancies and the repeat conditions are described below.

## Baseline checks by level

The interface numbers levels 1 to 14 here. The game data uses maps 0 to 13. The first column of results is the number of matching movement cases. Teleporter samples count individual positions and headings within those cases. Rest samples count subsequent ticks after the initial vital signs were set. The save checks passed on all 14 maps.

| Level | Map | Movement | Teleporter samples | Rest samples | Teleporters without a walk-in approach |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 13 | 9 | 128 | 1 |
| 2 | 1 | 52 | 54 | 128 | 0 |
| 3 | 2 | 74 | 180 | 128 | 0 |
| 4 | 3 | 58 | 72 | 128 | 0 |
| 5 | 4 | 110 | 315 | 128 | 0 |
| 6 | 5 | 78 | 180 | 9 | 0 |
| 7 | 6 | 46 | 27 | 128 | 0 |
| 8 | 7 | 87 | 122 | 111 | 0 |
| 9 | 8 | 79 | 45 | 128 | 1 |
| 10 | 9 | 103 | 283 | 128 | 0 |
| 11 | 10 | 80 | 117 | 128 | 4 |
| 12 | 11 | 76 | 27 | 128 | 0 |
| 13 | 12 | 54 | 54 | 128 | 0 |
| 14 | 13 | 20 | 0 | 128 | 1 |
| **Total** | | **930** | **1,485** | **1,656** | **7** |

## Movement and saves

The emulator recruited Iaido and used the [Hall route](ATARI_ST_12_REPLAY.md). After the Hall, each stair approach used a prepared position and facing. The original program processed the forward key and loaded the next map. Chrome also crossed all 13 downward transitions with the forward key. Each level has a paired screenshot.

From independent checkpoints the replay tried the 58 stair ends and six follow-up actions per landing, for 406 stair cases. It also tried 170 doors, 172 teleporters, 87 false walls, 67 pits, 14 floors and 14 walls. Most checks compare map, X, Y and heading after a forward step. They do not score damage. The emulator continues to run its world. The browser holds monster actions during these isolated movement probes.

The first pass matched 921 of 930 outcomes. The nine differences were retained for diagnosis.

- The Atari Hall gate at (5,9) was already open. A running Wizard Eye on map 5 and a Materializer on map 11 occupied target squares that were empty at initial load in Chrome. The second pass reads the door state and group positions before input.
- Two timed teleporter cases on map 5 and four on map 9 were sampled at different phases. The second pass records the last pose in each tick from the first movement through eight further ticks. This applies to every moving teleporter trial. Four traces ended early at death. Five stationary cases use the final position alone.
- Seven of the 179 teleporters have no suitable approach. They are at map 0 (9,1), map 8 (28,0), map 10 (0,11), (2,11), (1,12), (3,12) and map 13 (23,1). These are special trigger or destination squares. See [content and trigger tests](ATARI_ST_12_CONTENT.md) and [ending tests](ATARI_ST_12_ENDING.md).

The normal browser save and load commands preserved the pose, party IDs, Iaido's health, doors, walls, open pits, teleporters, monster positions, subcells, health and floor item identities, types, locations and water charges. No player save was accessed. The tests use new games. Existing saves may retain previously generated items and visited-map state.

## Additional floor and wall checks

For each additional target, `surface.py` restored a fresh copy of the relevant emulator checkpoint, selected one neighbouring non-wall, non-stair approach and pressed the forward key. It captured which monster groups occupied the target before input. Chrome tested the same pose and target occupancy with enemy turns held still. These checks measure access and facing. They do not measure the health cost of hitting a wall or every possible downstream effect of a pressure plate.

The first run agreed in 10,533 of 10,536 additional cases. The three differences were on level 11 at (23,11), (25,14) and (26,14). Even with **no key pressed**, group 147 entered the first square and group 109 moved from the third to the second within the next two PAL frames. The repeated run captured conditions and pressed the key four frames later on all 850 level 11 approaches. The report retains the initial results and the no-input controls. This timing adjustment is confined to the test harness.

The direct checks target 11,118 distinct squares. The 348 follow-up stair actions bring the total to 11,466 movement cases. The remaining 969 tiles include 958 walls without an approach, seven enclosed teleporter squares with separate trigger tests and four floors. Three of the floors were reached from both sides by the stair tests on maps 8 to 10. The fourth is the sealed floor at (5,9) on map 12. The completed staff test sends a coin to sensors 433 and 432 there. All 12,087 tiles were also checked against the disk data.

## Rest and attacks

The isolated comparison copied the first sleeping tick's health, stamina, mana, food and water from the ST. The port advanced its own party update. All 1,656 subsequent samples matched until waking or the 128-tick cutoff.

A second experiment enabled the real browser gameplay loop, including local monster turns, spells, doors and traps. It copied the positions of the groups present on the current Atari map at the first sleep sample. Only local groups were simulated. It did not import AI timers, pending shots, attack history or the Atari random stream. The four browser seeds were 1, 42, 127 and 2026. Elapsed ticks below refer to the end of sleep, including death.

| Level | ST observation | Chrome observations |
| --- | --- | --- |
| 6 | At tick 327, after 9 ticks. Iaido began with 5 HP and died. | Death after 5, 4, 6 and 1 ticks. |
| 8 | At tick 451, after 111 ticks. Iaido still had 26 HP after the attack. | Woke after 62 ticks at 8 HP, stayed asleep, woke after 81 ticks at 26 HP, stayed asleep. |
| Other 12 levels | Asleep through 128 ticks. | Asleep through 128 ticks in all 48 trials. |

Matching the recovery equations is separate from matching when enemies find or attack the party. A fixed correction to all monster delays would be unjustified from these observations. [Sleep and projectile notes](ATARI_ST_12_SLEEP.md) describe the other timing controls.

## Interactions and completion

- On level 4 a coin thrown south over the pit killed the mummy at (7,5). Seven release sensors opened a passage, a stair gate and four worm teleporters, and displayed a warning. A worm later stood on the plate. The gate and passage stayed open. When a copy of the gate was closed during the occupation, sensor 113 reopened it only when the worm stepped off. Sensor 184 was spent on the first release. The port used to invert the action on entry and could seal the monster inside.
- On the same map a second pair of emulator snapshots blocked the retreat from the open gate at (6,7). A worm stayed at the gate from ticks 422 through 519 with the stairs at (6,8). Changing only the stairs to floor let it step onto the square at tick 441. The port now rejects a stair as a monster destination. These checks used disposable emulator snapshots. The disk is unchanged.
- A full waterskin now has three charges worth 800 water each. The fourth attempt leaves water unchanged. Iaido went from -1,000 to -200, 600, 1,400 and 1,400.
- The counter door on map 2 opens on the second coin. The Riddle Room opens after the third correct offering. The code handles the counter reaching zero on the triggering event.
- Across 84 controlled drinks, 60 results were identical and the other 24 exceeded the original cap of 170 by the intended amount. The original taper above 120 and 150 is preserved. Eight checks starting at 249 or 250 all ended at 250. Depleted stats survive normalization and reloading. In the Ros test, 43 Dexterity rose to 52 even though normal Dexterity was 55.
- The [connected engine run](ATARI_ST_12_CAMPAIGN.md) took four champions from the Hall to victory, using actual movement, item use, combat and spell actions. Two fresh runs produced identical traces. Chrome then repeated all 4,173 recorded events using the Vite game and displayed all four champions on the victory screen. The controlled run fixes the random seed and omits autonomous monster turns. The browser test drives game actions directly in one synchronous sequence.
- A second browser run saved and reloaded after each of the 30 stair crossings on that route. All 4,173 events still matched the run without reloads. This exercises campaign state accumulated over multiple visits, including the return to the Ra doors and the last visit to Lord Chaos.
- With enemies active, a separate route ran from the Hall to victory in 32,206 game ticks. The party evaded the dragon using Invisibility, completed the Firestaff and used three Fluxcages before fusing Chaos. Two independent Node runs produced identical traces. Chrome matched all 5,710 recorded events in one uninterrupted run and again with a save and reload at each of 28 stair crossings. Final health was 148 for Stamm, 38 for Hissssa, 78 for Chani and 98 for Wuuf. This tests one map-aware plan on seed 127. The driver can issue several commands within a tick. It does not measure human reaction time or reproduce the same sequence on the ST.
- The [ten prepared ending cases](ATARI_ST_12_ENDING.md) exercise the Amalgam, the incomplete Firestaff trap and Lord Chaos in both programs. Two negative controls delay a Chaos event. The positive fusion case retains its original timer. That document also records a difference between the Vite build and a direct import of the older store.

## Repeat or resume on Windows

Use PowerShell 7 at the repository root. Have the [pinned emulator and Python setup](ATARI_ST_12_REPLAY.md), the supplied disk, Chrome and Playwright available. Set `PW_PATH` to the Playwright package directory if installed separately. Use `-Node` to select a compatible Node executable. Start Vite on 127.0.0.1 port 5173 before running the script. The default disk path is under Downloads and the default core path is in the project's local emulator directory.

```powershell
./scripts/atari-st12/verify.ps1 -Output .tmp/st12-check -Surface -Monsters
node scripts/run-tests.mjs
```

For an interrupted run, add `-Resume` and specify the same output directory. Reuse only trusted checkpoints from the same disk, emulator build and test version. After changes to the probe itself, choose an empty directory and rerun from the start. The script stops on a failed command and appends its status to `progress.txt`. The two longest stages reuse per-level results. Shorter stages repeat.

Open `DM-14-levels.html` in the output folder offline, or serve the smaller `index.html` with its adjacent images. The underlying evidence includes `comparison.json`, `rest-traces.json`, `active-rest.json`, `interactions.json`, `potions.json`, `content.json` and the ending folders. The connected run writes `.tmp/atari-campaign/trace.json`. Keep raw disk images, game states, screenshots and local reports private.

### Campaign with moving enemies

The `-Monsters` switch includes the moving-enemy campaign and both Chrome replays. The `-Surface` switch adds the extended floor and wall sweep using four independent emulator workers. Omit those switches for the shorter baseline. To repeat only the active campaign after the baseline, run the commands below. Each runner records its trace and stops with a nonzero exit code at the first lost champion or failed assertion. A partial trace records the point reached. It does not count as a win.

```powershell
$out = '.tmp/st12-check'
node scripts/atari-st12/campaign.mjs --monsters
node scripts/atari-st12/campaign-browser.cjs $out --monsters
node scripts/atari-st12/campaign-browser.cjs $out --monsters --reload
node scripts/atari-st12/level-report.mjs $out "$out/endings" .tmp/atari-campaign/trace.json .tmp/atari-campaign/monsters.json --verify-live-reloads
```

The last command checks the agreement of the two traces before adding the moving-enemy route to the report. It can also display a reproduced failure. A mismatch between Chrome and Node requires investigation. Agreement shows the two forms of the port reproduced the same fight. The ST uses its own action timers and random state.
