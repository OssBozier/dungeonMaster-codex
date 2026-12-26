# Atari ST 1.2 dungeon and starting state

All 14 maps passed the static and new-game checks on 25 December 2026. The disk supplied for the [edition audit](ATARI_ST_12_AUDIT.md) was used throughout. The checks cover the generated world at the point each map loads. A separate emulator experiment tested 22 physical throws.

## Coverage by level

Level numbers run from 1 to 14. The code and coordinates use map numbers 0 to 13. Stairs count individual ends. Floor items include the chests themselves. The contents, monster possessions and the 88 pieces of champion gear are counted separately. The scroll column includes both loose and stored scrolls.

| Level | Map | Tiles | Doors | Stairs | Groups | Monsters | Floor items | In chests | Carried by monsters | Scrolls |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 361 | 3 | 1 | 0 | 0 | 10 | 0 | 0 | 2 |
| 2 | 1 | 1,024 | 25 | 2 | 15 | 32 | 55 | 11 | 3 | 5 |
| 3 | 2 | 1,024 | 25 | 2 | 22 | 47 | 66 | 12 | 3 | 3 |
| 4 | 3 | 1,024 | 16 | 3 | 13 | 27 | 28 | 0 | 4 | 2 |
| 5 | 4 | 930 | 10 | 4 | 12 | 14 | 35 | 3 | 1 | 0 |
| 6 | 5 | 1,024 | 20 | 3 | 18 | 34 | 41 | 3 | 0 | 0 |
| 7 | 6 | 930 | 16 | 3 | 5 | 5 | 44 | 0 | 0 | 12 |
| 8 | 7 | 1,024 | 3 | 6 | 17 | 28 | 19 | 3 | 2 | 2 |
| 9 | 8 | 992 | 8 | 8 | 10 | 11 | 22 | 2 | 8 | 3 |
| 10 | 9 | 992 | 11 | 7 | 22 | 32 | 28 | 0 | 3 | 2 |
| 11 | 10 | 992 | 14 | 6 | 23 | 40 | 33 | 9 | 0 | 1 |
| 12 | 11 | 992 | 15 | 6 | 16 | 22 | 34 | 0 | 1 | 1 |
| 13 | 12 | 440 | 2 | 5 | 8 | 10 | 2 | 0 | 0 | 0 |
| 14 | 13 | 338 | 2 | 2 | 1 | 1 | 33 | 0 | 0 | 1 |
| **Total** | | **12,087** | **170** | **58** | **182** | **303** | **450** | **43** | **25** | **34** |

The audit traverses each occupied record exactly once. The 1,843 records attached to squares lead to 43 items inside chests, 25 possessions carried by monsters and 34 additional text records referenced by scrolls. That accounts for 1,945 active records. The five unused slots have the free marker 0xffff.

The audit also checks 91 placed text records, 67 pits, 87 trick walls, ten initially open doors and both directions of all 29 stair pairs. It checks the payloads of 50 floor generators and 17 wall launchers among the 683 sensors. It decodes the ST graphics tables and compares selected fields with the game's live definitions for 27 monster types, four door families, 46 weapons, 58 pieces of armor, eight foods, 180 item slot masks and action sets, and 38 referenced actions.

## Corrections from the evidence

- The game now reads the allowed monster list from each map's metadata. The previous lookup fell back to allowing every creature. Initial formation assignments changed for 147 monsters. Each member keeps its own HP and its original corner.
- The map header selects the door families. Eleven doors on map 6 and two on map 12 are Ra doors. Hatari displayed yellow lightning on those doors and riveted iron on map 13. The five wooden doors on map 6 remain wooden.
- Three waterskins now begin full with three drinks each. The empty one stays empty. Zed's torch, Tiggy's wand and the torch carried by the group on map 1 at (8,24) each start with 15 charges.
- A scroll's low ten bits refer to a text record. Eleven messages were assigned to the wrong scroll, including a pair inside a chest and five Firestaff clues. Two further entries needed punctuation. The Hall return message keeps the word BACK. The audit compares punctuation and wording after normalizing scroll wrapping and capitalization. Placed text keeps its capitalization and line breaks.

## Closed door experiment

The emulator starts each trial from a fresh copy of the Hall snapshot made by `levels.py`. The probe places Iaido beside the door and fills his ready hand using an unused miscellaneous object record. It then clicks to pick up and throw the item. The original ST program resolves the collision. The probe reads the object links on the door and the far square. The browser engine comparison uses the same door, direction and item type.

| Map 0 door | Launch | Result |
| --- | --- | --- |
| Return gate 107 at (1,2) | North from (1,3) | Gold coin and Iron Key both stopped on the door square. |
| Wooden door 166 at (1,14) | South from (1,13) | Both stopped on the door square. |
| Grate 153 at (5,9) | West from (6,9) | A gold coin and all 16 key types passed through to (4,9). A boulder stopped on the door square. |

The previous browser rule blocked keys at grates and dropped blocked projectiles one square early. The recorded trials now match all 22 engine outcomes. The Hall return gate retains its special opaque face. The archived generic key exception does not apply to this ST edition.

## Seven enclosed teleporters

The walk-in probes skipped seven of the 179 teleporters. Each has only walls or a map edge on all four sides. No stairs or pits enter them from another map. Hatari trials used copies of the level checkpoints with starting positions and held items prepared in memory. The ST handled every movement, click and delayed effect.

| Map and source (x,y) | Activation | Observed result |
| --- | --- | --- |
| 0 (9,1) | Stand at (1,3) with the incomplete Firestaff | Pad 65 sends the party to the [Order warning](ATARI_ST_12_ENDING.md) facing north. The landing pad 66 targets itself and remains closed on arrival. |
| 8 (28,0) | Step on (9,11) | The Vi potion and Green Gem chest arrive at (9,7) in the South and West cells respectively. The gate stays closed. |
| 10 (0,11), (2,11), (1,12), (3,12) | Use one Solid Key at (0,5) | Wasp groups 55, 53, 39 and 26 arrive at (0,9), (9,3), (3,1) and (11,6) respectively. The wall at (12,6) opens. |
| 13 (23,1) | Carry the completed Firestaff across (24,7) | A copper coin lands at (5,9) on map 12. Sensors 433 and 432 close passages (3,9) and (8,8) after a delay. The incomplete staff leaves both open. |

Two corrections followed. Teleported items no longer pile up in the North cell. Initially open trick walls now respond to switches and remain closed after loading a save. The third initially open wall, map 11 (24,9), closed and reopened on successive clicks of switch 115 in both engines. Old saves use recorded switch toggles and pending or completed sensor actions to recover wall state.

The [store tests](../tests/atari-remote-teleporters.test.ts) check the non-Hall outcomes and reload behavior. The separate Vite ending probe covers the Hall. These are triggered scenarios and do not establish that a party could reach every trigger unaided.

## Reproduce

From the checkout with dependencies installed, run the disk and initialization audit in PowerShell. The output folder must exist.

```powershell
$disk = Join-Path $HOME 'Downloads\DungeonMaster1v2E\DungeonMaster1v2E.stx'
$output = '.tmp\st12-emulation\content.json'
node scripts/audit-atari-st12.mjs $disk --report $output
```

To repeat the throw comparison after the [emulator setup](ATARI_ST_12_REPLAY.md) and the level snapshots, run the following with your own `level-0.state` from the pinned emulator.

```powershell
$core = '.tmp\st12-emulation\hatarib_libretro.dll'
$probes = '.tmp\st12-validation'
python -B scripts/atari-st12/door_throws.py --core $core --stx $disk --hall "$probes\level-0.state" --output "$probes\door-throws"
node scripts/audit-atari-st12.mjs $disk --report $output --throws "$probes\door-throws\door-throws.json"
python -B scripts/atari-st12/remote_teleporters.py --core $core --stx $disk --checkpoints $probes --output .tmp/st12-isolated/remote
```

Check the exit codes and the content report's top-level `status`. The report contains a row for each map with counts and discrepancies. If disk verification or an object chain check aborts the run, only completed maps have full results. The last command reads `layout.json` and five level snapshots in the checkpoint folder. It writes the enclosed teleporter observations separately to `remote.json`.

## Limits

These checks do not prove continuous progression, puzzle solvability, enemy decisions, animation timing, the exact frame or corner of a projectile landing, or every random roll. A save containing an already generated level can retain old objects. Use a new game to compare initial conditions. The original archived PC offsets and derived labels remain historical data. The browser still uses its own 3D rendering.
