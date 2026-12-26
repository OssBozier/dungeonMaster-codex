# English Atari ST 1.2 audit

Gameplay in this branch targets English Atari ST Dungeon Master 1.2. The intended rule change is a maximum **current** value of 250 for Strength, Dexterity, Wisdom and Vitality after drinking a stat potion. The original ceiling is 170. Keep the 1.2 reductions above 120 and 150, normal decay and the separate luck rule.

This target supersedes the DOS-first priority in earlier extraction notes for this branch. The archived PC exports remain available for comparison.

## Repeat the check

From the checkout in PowerShell, with dependencies installed, run

```powershell
node scripts/audit-atari-st12.mjs "$HOME\Downloads\DungeonMaster1v2E\DungeonMaster1v2E.stx"
node scripts/run-tests.mjs
```

The first command reads an unzipped Pasti v3 image. It uses the FAT12 directory to locate the files, unpacks the original program in memory and reads selected 68000 operands. It never launches the original program or writes the disk contents. It compiles the local TypeScript loaders in a temporary directory to inspect the effective game data. A missing or different input, a decode error or a failed comparison returns a nonzero status. The regular test suite can run without the disk.

## Disk identity

The supplied image is 925,966 bytes with SHA-256 `f1c6949ddc1e8fafbb94828427733b08fe05b890cebad20f60b2eac347cab7a9`. The audit checks the game files separately, so a different physical capture can pass if those files are identical.

| Part | Bytes | Verification |
| --- | ---: | --- |
| START.PAK | 95,148 | Archived DM12EN Git blob `375b5bf5ded0db8ab53e9fb442bfab050e73f368` |
| Expanded program | 141,930 | Original Git blob `ef65681e7c0340e8c5e5a9254c89ad7fc536bde1`. The reconstructed FULL build has a different hash. |
| DUNGEON.DAT | 33,442 | MD5 `050fb2cfded1b502ec2c53956b94c5bd` |
| GRAPHICS.DAT | 271,918 | MD5 `9ce2eaf7a9e78620e3f17594437caffa` |

These identifiers distinguish editions. See the [independent version inventory](https://github.com/sarnau/DungeonMaster-AtariST-recon/blob/d7d93fd79d5b602253c5cb562cfff4153999ad0a/Analysis/version_files.csv#L23-L29) and the [ReDMCSB archive](https://github.com/gondur/ReDMCSB_Release2/tree/8a0997717af79bd0e445ffaa6cbd20b5056e0449). The audit pins SHA-256 for the expanded program and both data files. Its offsets refer to the expanded program including the 28-byte header.

## Direct evidence and changes

| Evidence | Result in this branch |
| --- | --- |
| Command 161 at byte 82,690, 120-byte skill clear, divisor 7 at 82,736 and loop bound 12 at 82,774 | Reincarnation preserves health, stamina, mana and base attributes. It clears skills and grants 12 random attribute points including luck. The two increments update current and maximum values. |
| [Champion naming and recruitment](https://github.com/gondur/ReDMCSB_Release2/blob/8a0997717af79bd0e445ffaa6cbd20b5056e0449/SOURCE/ENGINE/CHAMPION.C#L320-L536) | A new name is required, unique among the party and at most seven characters. An optional title can have 19 characters. The penalty in the shared source belongs to Chaos Strikes Back. |
| [Potion routine](https://github.com/gondur/ReDMCSB_Release2/blob/8a0997717af79bd0e445ffaa6cbd20b5056e0449/SOURCE/ENGINE/INVNTORY.C#L781-L820), operands at 100,426, 100,438 and 100,452 | The two taper thresholds remain 120 and 150. Only the requested stat potion ceiling increases to 250. |
| Graphics tables 559 through 562 | The run length includes the preceding byte. With that fixed, the older decoded tables agree on the archived fields except for War Cry. Action 8 uses Parry skill 7. The [fear check](https://github.com/gondur/ReDMCSB_Release2/blob/8a0997717af79bd0e445ffaa6cbd20b5056e0449/SOURCE/ENGINE/MENUS.C#L708-L754) can also award Influence. |
| Hall of Champions | All 24 mirror positions, names, titles, genders, starting pools, seven attributes and sixteen skill values match. The extra four-champion sign has been removed. |
| Map 1, square (18,21) | The invisible teleporter affects monsters only. It remains active in play, including after loading an older save. |
| Map 5, squares (18,5) and (19,4) through (19,6) | Four hidden teleporters and a boulder drive two visible gates. The boulder continues cycling during sleep. The Solid Key stops it by closing the return link. |
| Map 7, square (0,4) | Button 565 toggles its target. |
| [Key and lock events](https://github.com/gondur/ReDMCSB_Release2/blob/8a0997717af79bd0e445ffaa6cbd20b5056e0449/SOURCE/ENGINE/SENSOR.C#L120-L136) | Remote wall locks consume the key on use and queue delayed effects. A save before the effect fires keeps the remaining delay. |
| Maps 0, 5 and 10 | The original eastern wall columns add 83 blank wall squares. |

Map numbers are zero-based and coordinates are local (x, y). The [Atari map adjustments](../src/data/atariSt12Dungeon.ts) apply at load time. Historical binary offsets in the archived PC extraction still describe the PC files.

## What a passing audit covers

The check follows the disk’s own column indices and object chains across 14 maps. It compares all 12,087 tile bytes, 1,843 directly placed records, 683 sensors, 179 teleporters, 115 initially open teleporters, 31 open pits and 59 initially visible texts. It compares map metadata, portrait records, selected rule calculations and the archived fields of the four decoded tables. It also checks the effective War Cry skill in the running port.

Use a fresh game for comparison. Existing saves retain their champions and previously generated floor items. An old save that already visited map 5 may lack the boulder. The [dungeon and starting state checks](ATARI_ST_12_CONTENT.md) include chest contents, carried items and scrolls. The [14-level checks](ATARI_ST_12_LEVELS.md) cover movement and resting. Separate replays cover the [Hall and first mummy gate](ATARI_ST_12_REPLAY.md) and [both endings](ATARI_ST_12_ENDING.md). The checks do not establish that every item bit, control, animation, random roll, event order or monster decision matches the Atari program. See [sleep behavior](ATARI_ST_12_SLEEP.md) for more on timing.
