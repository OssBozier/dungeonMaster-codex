// Hatari, English ST 1.2, UK 50 Hz, one resting champion in the Hall.
// In ten successive 17-frame windows the game clock advanced by 16 each.
// The extra frame falls on the periodic champion update. This models that
// cadence, not variable CPU cost in a crowded dungeon.
const PAL_HZ = 50;
const SLEEP_TICKS_PER_SECOND = PAL_HZ * 16 / 17;

export function createAtariFrameDriver(
    getState: () => { sleeping: boolean; paused: boolean; optionsModalOpen: boolean; gamePhase: string },
    tick: (seconds: number, now: number) => void,
) {
    let progress = 0;
    return (seconds: number, now: number) => {
        const state = getState();
        if (!state.sleeping || state.paused || state.optionsModalOpen || state.gamePhase !== 'exploration') {
            progress = 0;
            tick(seconds, now);
            return;
        }
        // GameRoot provides fixed 1/60-second sleep steps independent of the display.
        progress += seconds * SLEEP_TICKS_PER_SECOND;
        if (progress + 1e-9 < 1) return;
        progress = Math.max(0, progress - 1);
        tick(1 / SLEEP_TICKS_PER_SECOND, now);
        if (!getState().sleeping) progress = 0;
    };
}
