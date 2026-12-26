import type { WallTextObject } from '../../types/game';
import type {
    ActivePoisonCloud,
    ProjectileEffect,
    SpellVisualEvent,
} from '../runtimeTypes';

export type EndgameFuseAction = {
    step: number;
    effects?: Array<{ effect: Exclude<ProjectileEffect, 'physical'>; scale: number }>;
    switchTypeId?: number;
    buzz?: boolean;
    hideFluxcages?: boolean;
    purgeOtherCreatures?: boolean;
};

// PAL frame offsets from the Hatari fusion trace. Chaos and Order alternate
// increasingly quickly. The first six bursts in each series are interpolated.
export const ENDGAME_FUSE_ACTIONS: EndgameFuseAction[] = [
    { step: 37, effects: [{ effect: 'fireball', scale: 1.02 }] },
    { step: 74, effects: [{ effect: 'fireball', scale: 1.08 }] },
    { step: 111, effects: [{ effect: 'fireball', scale: 1.14 }] },
    { step: 148, effects: [{ effect: 'fireball', scale: 1.2 }] },
    { step: 185, effects: [{ effect: 'fireball', scale: 1.26 }] },
    { step: 222, effects: [{ effect: 'fireball', scale: 1.34 }] },
    { step: 260, switchTypeId: 25, buzz: true },
    { step: 287, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.04 }] },
    { step: 314, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.1 }] },
    { step: 341, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.16 }] },
    { step: 368, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.22 }] },
    { step: 395, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.28 }] },
    { step: 422, effects: [{ effect: 'disrupt_nonmaterial', scale: 1.36 }] },
    { step: 450, switchTypeId: 23, buzz: true },
    { step: 500, switchTypeId: 25, buzz: true },
    { step: 540, switchTypeId: 23, buzz: true },
    { step: 590, switchTypeId: 25, buzz: true },
    { step: 640, switchTypeId: 23, buzz: true },
    { step: 670, switchTypeId: 25, buzz: true },
    { step: 700, switchTypeId: 23, buzz: true },
    { step: 730, switchTypeId: 25, buzz: true },
    { step: 760, switchTypeId: 23, buzz: true },
    { step: 780, switchTypeId: 25, buzz: true },
    { step: 800, switchTypeId: 23, buzz: true },
    { step: 820, switchTypeId: 25, buzz: true },
    {
        step: 840,
        effects: [
            { effect: 'fireball', scale: 1.44 },
            { effect: 'disrupt_nonmaterial', scale: 1.44 },
        ],
    },
    { step: 860, switchTypeId: 26 },
    { step: 890, hideFluxcages: true },
    { step: 920, purgeOtherCreatures: true },
];

type EndgameMapTileLike = {
    objects: Array<{ category: string; text?: string }>;
};

type EndgameMapLike = {
    tiles: EndgameMapTileLike[][];
};

type StoreEndgameRuntimeParams = {
    quantizeMsToOriginalVbls: (ms: number) => number;
    getMap: (level: number) => EndgameMapLike;
    nowMs?: () => number;
    buildRandomToken?: () => string;
};

export function createStoreEndgameRuntime(
    params: StoreEndgameRuntimeParams,
) {
    const nowMs = params.nowMs ?? Date.now;
    const buildRandomToken = params.buildRandomToken ?? (() => Math.random().toString(36).slice(2));

    const buildEndgameSpellEvent = (
        effect: Exclude<ProjectileEffect, 'physical'>,
        level: number,
        x: number,
        y: number,
        ts: number,
        visualScale = 1.2,
    ): SpellVisualEvent => ({
        id: `endgame_${effect}_${ts}_${buildRandomToken()}`,
        level,
        x,
        y,
        effect,
        visualScale,
        ts,
        kind: 'creature',
        height: 0.02,
    });

    const buildActivePoisonCloud = (
        level: number,
        x: number,
        y: number,
        remainingAttack: number,
        nextPulseGameTick: number,
        visualScale = 1,
        sourceName?: string,
    ): ActivePoisonCloud => ({
        id: `poisoncloud_${nowMs()}_${buildRandomToken()}`,
        level,
        x,
        y,
        remainingAttack,
        nextPulseGameTick,
        visualScale,
        ...(typeof sourceName === 'string' && sourceName.trim().length > 0 ? { sourceName: sourceName.trim() } : {}),
    });

    const getEndgameMessagesForMap = (level: number): string[] => {
        const startTile = params.getMap(level).tiles[0]?.[0];
        if (!startTile) return [];

        return startTile.objects
            .filter((obj): obj is WallTextObject =>
                obj.category === 'Text' &&
                typeof obj.text === 'string' &&
                obj.text.length > 0,
            )
            .map((obj) => ({
                order: obj.text![0] ?? '',
                message: obj.text!.slice(1).trimStart(),
            }))
            .filter((entry) => /^[A-Z]$/.test(entry.order) && entry.message.length > 0)
            .sort((a, b) => a.order.localeCompare(b.order))
            .map((entry) => entry.message);
    };

    return {
        buildActivePoisonCloud,
        buildEndgameSpellEvent,
        endgameFinalDelayMs: params.quantizeMsToOriginalVbls(33_600),
        endgameFuseActions: ENDGAME_FUSE_ACTIONS,
        endgameFuseUpdateMs: 20, // one 50 Hz frame
        endgameMessageIntervalMs: params.quantizeMsToOriginalVbls(16_000),
        getEndgameMessagesForMap,
    };
}
