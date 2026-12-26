import type { CreatureDef } from '../../data/creatures';
import {
    getOriginalInfluenceBonusExperience,
    isOriginalInfluenceBonusAction,
    type OriginalInfluenceBonusAction,
} from '../../data/originalActions';
import { getTranslations } from '../../i18n';
import type { CreatureInstance } from '../../types/game';
import { resolveCreatureControlAction, type CreatureTimers } from './creatureControlActions';
import {
    resolveFearUtilityAction,
    type FearUtilityAction,
    type FearUtilityActionResult,
} from './fearUtilityActions';

const runtimeText = getTranslations().runtime;

export type UtilityControlAction =
    | 'Confuse'
    | 'Fluxcage'
    | FearUtilityAction;

type UtilityControlActionState = {
    now: number;
    frontCreatures: CreatureInstance[];
    target: CreatureInstance | null;
    warCryInfluenceLevel?: number;
    rightHandTypeId: number | undefined;
    targetTimers: CreatureTimers | undefined;
};

type UtilityControlActionDeps<TMessage> = {
    buildAttackResultMessage: (message: string) => TMessage;
    getCreatureDef: (typeId: number) => CreatureDef | undefined;
    quantizeDurationMs: (durationMs: number) => number;
    randomInt: (max: number) => number;
    timerTickMs: number;
};

export type UtilityControlUpdate = {
    targetId: string;
    expiresAt: number;
    nextTimers: CreatureTimers | undefined;
    kind: 'confused' | 'fluxcaged';
};

export type UtilityRuntimeActionResult<TPatch> = {
    patch: TPatch;
    controlUpdate?: UtilityControlUpdate;
    fearResult?: FearUtilityActionResult;
    influenceExperience?: {
        action: OriginalInfluenceBonusAction;
        fullAwards: number;
        halfAwards: number;
        fullAmount: number;
        halfAmount: number;
    };
};

export function buildUtilityRuntimeActionPatch<TPatch extends object, TMessage>(
    action: UtilityControlAction,
    state: UtilityControlActionState,
    basePatch: TPatch,
    deps: UtilityControlActionDeps<TMessage>,
): UtilityRuntimeActionResult<TPatch> {
    switch (action) {
        case 'Confuse':
        case 'Fluxcage': {
            if (!state.target) {
                return {
                    patch: {
                        ...basePatch,
                        lastCastResult: deps.buildAttackResultMessage(runtimeText.utilityNoTarget(action)),
                    } as TPatch,
                };
            }
            const control = resolveCreatureControlAction(
                action,
                state.now,
                state.targetTimers,
                { quantizeDurationMs: deps.quantizeDurationMs },
            );
            return {
                patch: basePatch,
                controlUpdate: {
                    targetId: state.target.id,
                    expiresAt: control.expiresAt,
                    nextTimers: control.nextTimers,
                    kind: action === 'Confuse' ? 'confused' : 'fluxcaged',
                },
                ...(action === 'Confuse'
                    ? {
                        influenceExperience: {
                            action,
                            fullAwards: 1,
                            halfAwards: 0,
                            fullAmount: getOriginalInfluenceBonusExperience(action),
                            halfAmount: Math.floor(getOriginalInfluenceBonusExperience(action) / 2),
                        },
                    }
                    : {}),
            };
        }
        case 'Calm':
        case 'Brandish':
        case 'Blow Horn':
        case 'War Cry': {
            const target = state.target ?? state.frontCreatures[0];
            const targets = action === 'War Cry' && target
                ? state.frontCreatures.filter((entry) =>
                    entry.groupId === target.groupId && entry.typeId === target.typeId)
                : state.frontCreatures;
            const fearResult = resolveFearUtilityAction(
                action,
                targets,
                state.now,
                state.rightHandTypeId,
                {
                    getCreatureDef: deps.getCreatureDef,
                    warCryInfluenceLevel: state.warCryInfluenceLevel,
                    randomInt: deps.randomInt,
                    quantizeDurationMs: deps.quantizeDurationMs,
                    timerTickMs: deps.timerTickMs,
                },
            );
            const fullAwards = action === 'War Cry'
                ? Number(fearResult.frightenedCreatures.length > 0)
                : fearResult.frightenedCreatures.length;
            return {
                patch: basePatch,
                fearResult,
                ...(isOriginalInfluenceBonusAction(action) && fearResult.testedCreatureCount > 0
                    ? {
                        influenceExperience: {
                            action,
                            fullAwards,
                            halfAwards: fearResult.testedCreatureCount - fullAwards,
                            fullAmount: getOriginalInfluenceBonusExperience(action),
                            halfAmount: Math.floor(getOriginalInfluenceBonusExperience(action) / 2),
                        },
                    }
                    : {}),
            };
        }
    }
}
