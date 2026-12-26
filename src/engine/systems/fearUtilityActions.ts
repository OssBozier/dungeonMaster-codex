import type { CreatureDef } from '../../data/creatures';
import type { CreatureInstance } from '../../types/game';

export type FearUtilityAction = 'Calm' | 'Brandish' | 'Blow Horn' | 'War Cry';

type FearUtilitySound = 'horn' | 'war-cry' | null;

type FearUtilityActionDeps = {
    getCreatureDef: (typeId: number) => CreatureDef | undefined;
    warCryInfluenceLevel?: number;
    randomInt: (max: number) => number;
    quantizeDurationMs: (durationMs: number) => number;
    timerTickMs: number;
};

type FrightenedCreatureUpdate = {
    id: string;
    expiresAt: number;
};

export type FearUtilityActionResult = {
    clearLastSeenIds: string[];
    frightenedCreatures: FrightenedCreatureUpdate[];
    sound: FearUtilitySound;
    testedCreatureCount: number;
};

function getFearActionProfile(
    action: FearUtilityAction,
    rightHandTypeId: number | undefined,
): { frightAmount: number; sound: FearUtilitySound } {
    switch (action) {
        case 'Calm':
            return { frightAmount: 7, sound: null };
        case 'Brandish':
            return { frightAmount: 6, sound: null };
        case 'Blow Horn':
            return { frightAmount: 6, sound: 'horn' };
        case 'War Cry':
            return { frightAmount: 3, sound: rightHandTypeId === 43 ? 'horn' : 'war-cry' };
    }
}

export function resolveFearUtilityAction(
    action: FearUtilityAction,
    frontCreatures: CreatureInstance[],
    now: number,
    rightHandTypeId: number | undefined,
    deps: FearUtilityActionDeps,
): FearUtilityActionResult {
    const { frightAmount, sound } = getFearActionProfile(action, rightHandTypeId);
    const frightenedCreatures: FrightenedCreatureUpdate[] = [];
    const clearLastSeenIds: string[] = [];
    let testedCreatureCount = 0;

    // F401 checks War Cry once per target group, even when a square holds
    // several members. The Influence level starts at one for an untrained hero.
    const warCry = action === 'War Cry';
    const power = frightAmount + (warCry ? deps.warCryInfluenceLevel ?? 1 : 0);
    for (const creature of warCry ? frontCreatures.slice(0, 1) : frontCreatures) {
        const creatureDef = deps.getCreatureDef(creature.typeId);
        if (!creatureDef) continue;
        testedCreatureCount += 1;

        const fearResistance = creatureDef.fearResistance;
        if (fearResistance >= 15) continue;
        if (fearResistance > deps.randomInt(Math.max(1, power))) continue;

        const frightTicks = Math.max(8, (16 - fearResistance) << 2);
        const expiresAt = now + deps.quantizeDurationMs(frightTicks * deps.timerTickMs);
        for (const member of warCry ? frontCreatures : [creature]) {
            frightenedCreatures.push({ id: member.id, expiresAt });
            clearLastSeenIds.push(member.id);
        }
    }

    return {
        clearLastSeenIds,
        frightenedCreatures,
        sound,
        testedCreatureCount,
    };
}
