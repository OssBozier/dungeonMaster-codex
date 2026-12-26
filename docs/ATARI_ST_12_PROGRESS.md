# ST 1.2 validation log

This is the durable summary of the 14-level checks on the local branch `local/dm-responsiveness`, starting at `d9817d7`. Times below are Pacific, starting 25 December 2026 and continuing after midnight. See [level evidence and how to resume](ATARI_ST_12_LEVELS.md), [campaign](ATARI_ST_12_CAMPAIGN.md), [disk contents](ATARI_ST_12_CONTENT.md) and [endings](ATARI_ST_12_ENDING.md).

| Time | Milestone |
| --- | --- |
| 22:48 | Verified a recovery archive of the pre-existing changes. Checked power settings, emulator access and guide. No power settings changed. |
| 22:50 | Booted the supplied English 1.2 disk with write protection. Recruited Iaido, walked through the Hall and recorded stair arrivals in all 14 maps using prepared approaches. |
| 22:56 | Accounted for 1,945 active disk records. The first movement pass had 921 matches and nine differences. |
| 22:58 | Measured three 800-point drinks per waterskin. Reproduced the two-coin door. |
| 23:01 | Reproduced the open gate and two occupied squares before pressing a key. Compared moving teleporters at completed ticks. All 930 outcomes and 1,485 teleporter samples matched. |
| 23:02 | Verified the third correct Riddle Room deposit opens the exit. |
| 23:09 | Verified 22 throws and ten prepared ending cases. The positive Chaos fusion trial used the original timer. |
| 23:12 | Verified 1,656 isolated recovery ticks. Fixed the loss of depleted attributes. Of 84 stat drinks, 60 matched exactly and 24 differed only where the ST applied 170. Checked the new 250 limit at 249 and 250. |
| 23:16 | Completed the connected engine route with stationary monsters. Repeated with the same seed. Started a fresh emulator boot for a reproducibility check. |
| 23:20 | Sampled the complete sleep loop with enemies active, four seeds per map. Timings differed on levels 6 and 8. The other 12 stayed asleep through 128 ticks in every trial. |
| 23:24 | Reproduced all seven enclosed teleporter triggers separately. Fixed item landing corners, wall closures and the Hall entrance state. Completed the repeat from disk with the same movement results. |
| 23:27 | Chrome showed all four champions at victory. All 4,173 recorded events on the controlled route matched the standalone engine. Tested resuming the emulator workflow from checkpoints. |
| 23:34 | Confirmed the worm on the mummy plate must leave the gate open. An emulator control isolated the monster stair restriction. |
| 23:37 | Fixed the creature release plates, one-shot delay handling and the stair restriction. Replayed the original approach and the separate floor control. |
| 23:38 | Passed 1,049 tests with zero skipped on both Windows architectures. TypeScript and both builds passed. All 59 generated files matched between the two builds. The standalone guide, development page and local preview each showed 24 distinct portraits at three widths. |
| 23:39 | The corrected route with autonomous monsters reached level 8. In a separate controlled victory, saving and reloading at each of 30 stair crossings preserved all recorded events and the final health of all four champions. |
| 23:41 | Repeated the emulator comparison with the worm, stairs and enclosed teleporter controls. The movement matrix matched the first run. |
| 23:42 | A Vorpal Blade helped the party clear the ghosts and reach level 9 with active enemies. Hissssa died at tick 20,004 at (0,27) on map 8. The same 3,345 events replayed in Chrome. The report shows moving and stationary enemies separately. |
| 23:44 | Used level 10 to recover the Green Gem chest. Collected Corbamite and the second Ra Key. |
| 23:47 | Used both Keys of B, collected the Magnifier and reached level 11 with enemies active. Chrome and Node matched on 4,378 events including the loss of Stamm at tick 26,776 against three Giant Wasps. |
| 23:49 | Repeated that fight in Chrome, saving and loading at each of 14 stair crossings. All 4,378 events still matched. |
| 23:50 | The next attempt bypassed the Water Elemental on level 11 and reached level 12 with the Ruby Key and two Magical Boxes. |
| 23:52 | Started the expanded emulator run on each additional ordinary floor and wall with an approach. The first level matched on 282 more squares. |
| 23:53 | With active enemies, the party reached all 14 levels. Magical Boxes held the Animated Armour, Invisibility helped on the return journey, and the Firestaff was on hand at tick 31,362 in the lair. |
| 23:55 | An early stamina spell altered later combat and Hissssa died on level 11 in the first uninterrupted trial. Chrome and Node agreed for 4,484 events through tick 27,640. The revised script starts the tactic after the stair crossing. |
| 23:56 | Victory with active enemies. The uninterrupted route evaded the dragon, completed the staff and used three Fluxcages and Fuse on Chaos. All four champions survived. Both browser runs agreed on all 5,710 events and final health, including one with 28 saves and reloads. The first nine levels also matched on 7,263 additional floor and wall approaches. |
| 23:57 | Each of the two campaign routes produced byte-identical traces across two independent Node runs. The report includes both Chrome victory screens. |
| 23:58 | Expanded movement testing matched 10,533 of 10,536 additional cases. On level 11 the two engines disagreed at three squares. With no key pressed, Hatari showed groups 109 and 147 changing the occupancy of those squares over two PAL frames. |
| 00:00 | Repeated all 850 additional level 11 cases after waiting four extra frames before each key. All 850 agreed, bringing the combined result to 11,466 matching movement checks across 11,118 different target squares. Rechecked the disk hash. |
| 00:01 | Opened both versions of the report at desktop and phone widths. All 17 scenes, 36 images, 11,466 comparison rows and navigation controls passed. |

**Remaining evidence gaps.** The complete connected route is a scripted browser win. The Atari run after the Hall uses prepared positions, with both endings tested separately. Monster decisions, active sleep interruption timing on levels 6 and 8, graphic presentation and precise ending timing are still open. The intended rule exception remains the potion ceiling of 250. See the level report for the original discrepancies and controls.

The raw session log and offline report are in `.tmp/st12-validation`. The clean repeat and its resume log are in `.tmp/st12-check`. Each source archive in the first folder contains a hash manifest, working files and separate staged and unstaged patches. The archives include pre-existing work. They are local recovery copies. This session could not write Git metadata.
