# English Atari ST 1.2 live comparison

The static [disk audit](ATARI_ST_12_AUDIT.md) reads selected 68000 instructions from the supplied program. The replay boots that same disk in hatariB and drives the original program with emulated mouse and keyboard input. Chrome runs the TypeScript game in a fresh profile. The two runs are independent. They compare observable behavior and selected memory values.

## Repeat the Windows run

Use x64 Python, the local Windows x64 hatariB core, Chrome and Playwright. The emulator uses its built-in UK EmuTOS, 1 MiB RAM, normal floppy timing and write protection. The replay checks both SHA-256 values before loading the DLL. The emulator state offsets are specific to hatariB v1.1 build 793b4e0. Other builds require independent verification of the layout. No emulator, game image, state or original artwork is committed by the replay scripts.

With the development server on `http://127.0.0.1:5173/`, run from the checkout in PowerShell. The comparison accepts an absolute Playwright package path in `PW_PATH` if Playwright is installed outside this project.

```powershell
$disk = Join-Path $HOME 'Downloads\DungeonMaster1v2E\DungeonMaster1v2E.stx'
$core = '.tmp\st12-emulation\hatarib_libretro.dll'
$out = '.tmp\st12-emulation\verified'
python -B scripts/atari-st12/replay.py --core $core --stx $disk --output $out
node scripts/atari-st12/compare-browser.cjs $out
node scripts/atari-st12/report.mjs $out
```

Run each step after the preceding check passes. Open `Atari-ST-comparison.html` in the output directory. The viewer contains paired screenshots and can be opened offline. The raw results are in `trace.json` and `browser/trace.json`. Use a new output directory for a new baseline to avoid mixing captures.

## Observations

| Trial | Atari ST | Browser |
| --- | --- | --- |
| Hall route | Start (1,3) south. After 28 commands, face north at (10,4). | Each coordinate and direction matched. |
| Iaido | 48 health, 650 internal stamina, 11 mana. Resurrection empties and closes the mirror. | Same values and behavior. Reopening an empty mirror and dismissing the recruit are disabled. |
| Sleep at full health | 160 ticks in 170 PAL frames. A movement key leaves the party asleep. | The clock uses that measured cadence. The sleep button remains available at full health. |
| Freeze and wake | Escape holds tick 850 for 100 frames. Escape resumes sleep. Enter wakes. | Same controls and frozen clock. Clicking the dungeon with either button wakes. |
| Thrown samurai sword | Stamina falls from 644 to 630. Energy is 104 at launch, 74 at tick 235 and 24 at 240. The flight record is free by 244. | The engine test uses controlled rolls to reproduce this launch and checks one drop. It does not establish a common random seed or the Atari landing square. |
| First stairs | Arrive on map 1 at (3,1) north. Either turn or a backward step returns to map 0 at (3,15) east. | Both transitions and a forward exit matched. |
| Mummy behind closed gate | The party stays asleep from tick 297 through 396 at 48 health. | At least 99 uninterrupted sleep ticks at 48 health. |
| Mummy with gate open | Wakes on a miss at tick 312 with 48 health. A second trial wakes at tick 321 and shows 33 health at 322. | The visible button opens the gate. Melee wakes the party, including on a miss. Random rolls and exact combat timing vary. |

The browser run uses the ordinary movement keys, mirror buttons and visible gate switch. It calls the browser's item pickup action directly for the wall torch. The thrown sword uses a separate engine test in `tests/atari-throw-sleep.test.ts`. The guide and potion checks run separately. The browser still has its 3D graphics and modern interface. Only the four temporary stat potion ceilings deliberately change gameplay rules. This replay covers the opening route and specific events. It does not certify every encounter, timing or later-level behavior.

## Controls

| Action | ST keys | Keypad | Letters |
| --- | --- | --- | --- |
| Turn left / right | Insert / Home (Clr Home) | 4 / 6 | A / D |
| Forward / back | Up / Down | 5 / 2 | W / S |
| Sidestep left / right | Left / Right | 1 / 3 | Q / E |

The number pad uses physical key codes with Num Lock on or off. The number row keeps its existing bindings. The browser upgrades unmodified legacy control layouts and preserves customized saves. Use `/?tutorial` to opt into the browser's guided introduction.
