# English Atari ST 1.2 ending checks

Hatari and the Vite game passed ten assisted scenarios with resurrected Iaido. These checks cover the staff puzzle and both endings. They do not establish a continuous playthrough, combat equivalence or frame-perfect rendering. Coordinates below use zero-based map numbers and (x, y).

## Reproduce

Run the level replay first to create the local level-0, level-12 and level-13 snapshots. Set $core and $stx to the HatariB library and English 1.2 disk paths in PowerShell. Start Vite on port 5173 in another terminal. The browser script needs Chrome and Playwright. Set PW_PATH to the local Playwright package directory if Node cannot resolve it.

```powershell
python -B scripts/atari-st12/ending.py --core $core --stx $stx --checkpoints .tmp/st12-validation --output .tmp/st12-ending/verified
node scripts/atari-st12/ending-browser.cjs .tmp/st12-ending/verified 5173
```

The first command checks the same disk and core hashes as replay.py. It runs the disk in memory and writes ending.json and screenshots to the output directory. The second compares the running browser game to that JSON and writes separate results and screenshots under browser/. Keep emulator snapshots and captures local.

## Evidence

| Trials | English ST 1.2 observed behavior | Browser checks |
| --- | --- | --- |
| 2 on map 13 | Facing north at (24, 4), LO ZO KATH RA leaves 99, 92, 86, 80 mana from 100. Cast leaves 80. Zokathra occupies a free hand or falls to the floor. Using it on the Amalgam, then using the incomplete staff, exchanges weapon type 7 for 45. Moving south across (24, 7) enables the portal at (23, 1). | Mana, floor placement, both wall interactions, completed weapon type and portal activation |
| 4 on map 0 | Walking north through (1, 4) with the incomplete staff triggers the welcome. At (1, 3) the door opens before the teleporter. Retreat to (1, 4) is possible. Staying sends Iaido to (9, 1) facing north, where Order rejects him and the barrage kills him. A normal weapon and the completed staff bypass the sequence. | Welcome, door, arrival coordinates, retreat, alternate ending and game over |
| 4 on map 12 | Chaos at (15, 0) escapes fusion with neither cage, only the east cage or only the south cage. Both cages at (16, 0) and (15, 1) allow fusion even with the party standing on the south cage. The creature type alternates 23 and 25 seven times, then becomes 26. Four Grey Lord messages precede the champion roster. | Cage positions, party position, outcome, sampled Order and Grey Lord appearances, four visible messages, Iaido on the victory screen |

In the winning trace the ST scheduled cage removal at ticks 485 and 491 following casts at 385 and 391. In the Hall, an additional trace recorded entry at tick 270, transport at 278 and death at 310. The fusion replay samples creature type every ten frames and checks hashes of the lower 28 scanlines on four message pages and the champion screen. Browser checks use game state and rendered text. They do not compare pixel hashes across platforms.

## Test boundaries

- Hatari fixtures set the initial coordinates, facing and held weapon. Spell trials provide mana and configure the free hand. The emulator receives mouse and keyboard input for the puzzle, cage placement, movement and Fuse. No result flags or damage are injected.
- The winning run and east-only control preserve the original Chaos timer. From (16, 1) facing north, cast Fluxcage and immediately sidestep left, then back up. For the win, cast a second cage and step into it before using Fuse. Only the two controls without the east cage delay one pending Chaos event from tick 385 to 410 so the same corner can be tested.
- Chrome opens the actual Vite game in a fresh profile. After entry it calls game store actions and advances time explicitly. The corner trials advance attack recovery separately from enemy movement. These tests do not establish that all actions can be completed with the same mouse timing in real time.
- The playable Vite build resolves the store's alternate ending import to `src/engine/systems/atariOrderEnding.ts`. Direct TypeScript imports outside Vite retain the old `alternateEndingRuntime.ts` path and its earlier immediate trigger. Run the browser check to verify the playable path.
- Once the party arrives, the ST keeps the entrance at (1,3) armed and the arrival pad at (9,1) closed. The playable build restores the entrance during the Order update, after the shared cutscene clears it. The browser test checks both pads and the north-facing arrival, including a separate retreat control.
- The port approximates dialogue and burst timing, barrage damage and targeting, and movement after failed Fuse. Postgame statistics and the optional leaderboard remain outside the comparison. No potion behavior is changed by this work.
