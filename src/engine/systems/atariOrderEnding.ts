import { originalTimerTicksToMs } from '../time';
import {
    ALTERNATE_ENDING_ENTRANCE_DOOR_KEY,
    ALTERNATE_ENDING_REJECTION_MESSAGE,
    ALTERNATE_ENDING_WELCOME_TEXT_KEY,
    type buildAlternateEndingHallStartPatch as prepareEnding,
    type AlternateEndingSequence,
} from './alternateEndingRuntime';

export type { AlternateEndingSequence };

// The Hall plates act independently. Plate 64 displays the greeting, 530
// opens the door and 532 opens the teleporter. An early retreat is legal.
// Only arrival in Order's chamber commits the party to the alternate ending.
export const ALTERNATE_ENDING_HALL_FIREBALL_ORIGIN = { level: 0, tileX: 9, tileY: 0 };

export function atAlternateEndingHall(state: { level: number; position: [number, number] }): boolean {
    return state.level === 0 && state.position[0] === 1 && state.position[1] === 9;
}

export function shouldStartAlternateEndingHallSequence(
    state: Parameters<typeof import('./alternateEndingRuntime').shouldStartAlternateEndingHallSequence>[0],
) {
    // Once the teleporter opens, the trap is armed even if the party has
    // dropped the staff. Its activation was already checked by the floor plate.
    return (state.phase === 'exploration' || state.phase === 'mirror_open') &&
        state.partySize > 0 && atAlternateEndingHall(state);
}

export function buildAlternateEndingHallStartPatch<TMessage>(
    state: Parameters<typeof prepareEnding>[0],
    now: number,
    deps: { buildMessageResult: (message: string) => TMessage },
) {
    const openDoors = new Set(state.openDoors).add(ALTERNATE_ENDING_ENTRANCE_DOOR_KEY);
    const visibleTexts = new Set(state.visibleTexts).add(ALTERNATE_ENDING_WELCOME_TEXT_KEY);
    return {
        gamePhase: 'alternate_ending' as const,
        openDoors,
        visibleTexts,
        optionsModalOpen: false,
        activeMirrorChampionId: null,
        activePartyMemberId: null,
        paused: false,
        sleeping: false,
        lastCastResult: deps.buildMessageResult(ALTERNATE_ENDING_REJECTION_MESSAGE),
        alternateEndingSequence: {
            stage: 'order_warning' as const,
            startedAt: now,
            // The first fireballs hit after 32 ticks, including one flight tick.
            nextFireballAt: now + originalTimerTicksToMs(31),
            volleyCount: 0,
        },
    };
}

export function buildAlternateEndingFramePatch<TVisual, TProjectile>(
    state: {
        openTeleporters: Set<string>;
        alternateEndingSequence: AlternateEndingSequence | null;
        party: { id: number }[];
        position: [number, number];
        spellVisualEvents: TVisual[];
        projectiles: TProjectile[];
    },
    now: number,
    deps: {
        buildMessageResult: (message: string) => unknown;
        buildWallFireballVisual: (level: number, x: number, y: number, now: number) => TVisual;
        buildFireballProjectile: (params: {
            now: number; targetChampionId: number; targetTileX: number; targetTileY: number; volleyCount: number;
        }) => TProjectile;
    },
) {
    const sequence = state.alternateEndingSequence;
    if (!sequence || !state.party.length) return null;
    // The shared cutscene clears the entrance on activation. On ST, TP65
    // remains armed in the Hall while the party faces Order on closed TP66.
    const hall = state.openTeleporters.has('0,3,1') ? null :
        { openTeleporters: new Set(state.openTeleporters).add('0,3,1') };
    if (now < sequence.nextFireballAt) return hall;
    const { level, tileX, tileY } = ALTERNATE_ENDING_HALL_FIREBALL_ORIGIN;
    const pair = [0, 1].map(offset => {
        const index = sequence.volleyCount * 2 + offset;
        return deps.buildFireballProjectile({
            now,
            targetChampionId: state.party[index % state.party.length].id,
            targetTileX: state.position[1],
            targetTileY: state.position[0],
            volleyCount: index,
        });
    });
    return {
        ...hall,
        spellVisualEvents: [...state.spellVisualEvents, deps.buildWallFireballVisual(level, tileX, tileY, now)],
        projectiles: [...state.projectiles, ...pair],
        alternateEndingSequence: {
            stage: 'barrage' as const,
            startedAt: sequence.startedAt,
            nextFireballAt: now + originalTimerTicksToMs(1),
            volleyCount: sequence.volleyCount + 1,
        },
    };
}
