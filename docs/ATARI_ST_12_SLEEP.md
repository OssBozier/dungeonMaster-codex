# Sleep in Dungeon Master 1.2, English Atari ST

The comparison uses the [English ST 1.2 switches](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/DEFS.H#L80-L95) in Christophe Fontanel's ReDMCSB reconstruction, direct STX checks and [live Hatari and Chrome runs](ATARI_ST_12_REPLAY.md).

## Rules checked

| Event | Expected result | Reference |
| --- | --- | --- |
| Sleep | The dungeon timeline continues while the view is hidden. The normal wait for input is removed. | [Main loop](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/MAIN.C#L94-L150), [sleep command](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/COMMAND.C#L1014-L1037), [event dispatch](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/TIMELINE.C#L1122-L1155) |
| Melee | Attacking a living champion wakes the party before the hit roll. A miss can therefore wake the party. Approaching and launching a missile do not. | [Group attack](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/GROUP2.C#L310-L323) |
| Freeze Life | A due event on the party's map retries four ticks later. The archenemy is exempt. Projectiles continue. | [Frozen groups](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/GROUP1.C#L1418-L1427) |
| Other maps | Each group tries one random direction. The next attempt waits the greater of twice its movement ticks or 16 ticks per level of separation. | [Distant groups](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/GROUP1.C#L1379-L1401) |
| In flight | A new shot is due on the next tick. A wall launcher can hit on its first event. Other shots get one free launch step. Subsequent cell events are one tick apart here and three ticks apart elsewhere. | [Launch](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/PROJEXPL.C#L54-L67), [flight](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/PROJEXPL.C#L525-L586) |
| Impact | A sleeping champion has reduced wound defense. Positive damage from a direct missile or fiery blast wakes the party. A fully blocked hit does not. | [Defense](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/CHAMPION.C#L2245-L2252), [damage](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/CHAMPION.C#L2571-L2633) |
| Poison cloud | The first pulse is due one tick after impact. Pulses use normal damage and do not wake the party. | [Explosion scheduling](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/PROJEXPL.C#L120-L135), [cloud pulse](https://github.com/gondur/ReDMCSB_Release2/blob/master/SOURCE/ENGINE/PROJEXPL.C#L667-L682) |

## Browser integration

The gameplay preload imports `src/engine/gameplayStore.ts` before mounting the game. Use this entry point for tests of the complete frame loop. Each sleep step processes existing projectiles, monster actions, doors and then the party update. Once awake, the clock discards any remaining accelerated steps for that render.

The browser accepts sleep at full health and stays asleep through recovery. Enter or either mouse button over the dungeon wakes the party. Escape freezes time and resumes sleep. A keyboard movement command or a click in the right-hand controls leaves sleep active.

The browser frame driver converts the existing 60 Hz input steps to 16 game ticks per 17 PAL frames. Hatari recorded 160 ticks in 170 frames with Iaido resting alone in the Hall. This is an estimate for other situations. The elapsed time depends on the work the original CPU performs. Temporary skill XP falls once per time-effects update, every 16 sleeping or 64 waking ticks.

Distant movement uses populated levels with map data in memory. Projectile timing tracks two cells per tile while sleeping. Individual rolls, targeting, event ordering and formation geometry can differ from an Atari run.

Run `node scripts/run-tests.mjs` from the project root. The main scenarios are in `tests/sleep-monster-integration.test.ts`, `tests/sleep-distant-groups.test.ts` and `tests/tick-spells-runtime.test.ts`.
