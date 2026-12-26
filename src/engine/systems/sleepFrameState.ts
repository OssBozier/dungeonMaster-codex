import { tickMovementCooldown } from './timeStateTicks';

type SleepFrameStateBase = {
    sleeping: boolean;
    paused?: boolean;
    party?: unknown[];
    movementCooldown: number;
    pendingSensorEvents: unknown[];
    pendingGeneratorSpawns: unknown[];
    championVitals: Record<number, unknown>;
    championTemporaryXP: Record<number, unknown>;
};

type AdvancedSleepState<TState extends SleepFrameStateBase> = {
    championVitals: TState['championVitals'];
    championTemporaryXP: TState['championTemporaryXP'];
    elapsedGameTimeTicks: number;
    lastSurvivalEffectGameTick: number;
    freezeLifeRemainingTicks: number;
    advancedMs: number;
};

type SensorPatch<TState extends SleepFrameStateBase> = {
    sensorChanges: Partial<TState>;
    pendingSensorEvents: TState['pendingSensorEvents'];
};

type GeneratorPatch<TState extends SleepFrameStateBase> = {
    sensorChanges: Partial<TState>;
    pendingGeneratorSpawns: TState['pendingGeneratorSpawns'];
};

type SleepFrameDeps<TState extends SleepFrameStateBase> = {
    advanceSurvivalTime: (state: TState, stepCount: number) => AdvancedSleepState<TState>;
    ageTimedEffectsByMs: (state: TState, advanceMs: number, now: number) => Partial<TState>;
    processPendingSensorEvents: (deltaSeconds: number, state: TState) => SensorPatch<TState>;
    processPendingGeneratorSpawns: (deltaSeconds: number, state: TState) => GeneratorPatch<TState>;
    applyCombatTick: (state: TState, delta: number, now: number) => Partial<TState> | null;
};

export function buildSleepFramePatch<TState extends SleepFrameStateBase>(
    state: TState,
    now: number,
    deps: SleepFrameDeps<TState>,
): Partial<TState> | null {
    if (!state.sleeping || state.paused) return null;

    const advanced = deps.advanceSurvivalTime(state, 1);
    const { advancedMs, ...survivalPatch } = advanced as AdvancedSleepState<TState> & Partial<TState>;
    // Action delays and pending sensors run on the same accelerated game clock.
    const deltaSeconds = advancedMs / 1000;
    const advancedPatch = {
        ...survivalPatch,
        ...tickMovementCooldown({ movementCooldown: state.movementCooldown, delta: deltaSeconds }),
    };
    const advancedState = {
        ...state,
        ...advancedPatch,
    };
    const timedEffects = deps.ageTimedEffectsByMs(advancedState as TState, advancedMs, now);
    const afterTimedEffects = {
        ...advancedState,
        ...timedEffects,
    };
    const combatPatch = deps.applyCombatTick(afterTimedEffects as TState, deltaSeconds, now);
    const afterCombat = combatPatch
        ? {
            ...afterTimedEffects,
            ...combatPatch,
        }
        : afterTimedEffects;
    const pendingPatch = deps.processPendingSensorEvents(deltaSeconds, afterCombat as TState);
    const afterPending = {
        ...afterCombat,
        ...(Object.keys(pendingPatch.sensorChanges).length > 0
            ? pendingPatch.sensorChanges
            : {}),
        ...(pendingPatch.pendingSensorEvents !== afterCombat.pendingSensorEvents
            ? { pendingSensorEvents: pendingPatch.pendingSensorEvents }
            : {}),
    };
    const generatorPatch = deps.processPendingGeneratorSpawns(deltaSeconds, afterPending as TState);
    const hasPendingPatch =
        Object.keys(pendingPatch.sensorChanges).length > 0 ||
        pendingPatch.pendingSensorEvents !== afterCombat.pendingSensorEvents;
    const hasGeneratorPatch =
        Object.keys(generatorPatch.sensorChanges).length > 0 ||
        generatorPatch.pendingGeneratorSpawns !== afterPending.pendingGeneratorSpawns;
    const patch = {
        ...advancedPatch,
        regenTickRemainder: 0,
        ...timedEffects,
        ...(combatPatch ?? {}),
        ...(hasPendingPatch
            ? { ...pendingPatch.sensorChanges, pendingSensorEvents: pendingPatch.pendingSensorEvents }
            : {}),
        ...(hasGeneratorPatch
            ? { ...generatorPatch.sensorChanges, pendingGeneratorSpawns: generatorPatch.pendingGeneratorSpawns }
            : {}),
    } as Partial<TState>;
    // Full recovery does not wake the party. Preserve explicit wake events
    // from earlier stages and remove the overlay if the last champion dies.
    if (patch.party?.length === 0) patch.sleeping = false;
    return patch;
}
