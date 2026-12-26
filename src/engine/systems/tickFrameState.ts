type TickFrameStateBase = {
    level?: number;
    position?: [number, number];
    openPits?: Set<string>;
    optionsModalOpen: boolean;
    gamePhase: 'title' | 'exploration' | 'mirror_open' | 'endgame' | 'alternate_ending' | 'victory' | 'game_over';
    party: unknown[];
    deadChampions: Record<number, unknown>;
    sleeping: boolean;
    paused: boolean;
    lastMonsterAttackDebug?: unknown | null;
    activeMirrorChampionId: number | null;
    activePartyMemberId: number | null;
    endgameSequence: unknown | null;
    alternateEndingSequence: unknown | null;
    lastCastResult: unknown | null;
    damageEvents: unknown[];
    spellVisualEvents: unknown[];
    activeFluxcages?: unknown[];
    activeFloorDrag: unknown | null;
    pendingSensorEvents: unknown[];
    pendingGeneratorSpawns: unknown[];
};

type PendingTickPatch<TState extends TickFrameStateBase> = {
    sensorChanges: Partial<TState>;
    pendingSensorEvents: TState['pendingSensorEvents'];
};

type GeneratorTickPatch<TState extends TickFrameStateBase> = {
    sensorChanges: Partial<TState>;
    pendingGeneratorSpawns: TState['pendingGeneratorSpawns'];
};

type TickFrameDeps<TState extends TickFrameStateBase, TSensorState> = {
    shouldEnterGameOver: (args: {
        phase: TState['gamePhase'];
        partySize: number;
        deadChampionCount: number;
    }) => boolean;
    applyEndgameFrame: (state: TState, now: number) => Partial<TState> | null;
    applySleepFrame: (state: TState, now: number) => Partial<TState> | null;
    applyRegenTick: (state: TState, delta: number) => Partial<TState> | null;
    applyMovementTick: (state: TState, delta: number) => Partial<TState> | null;
    applyCombatTick: (state: TState, delta: number, now: number) => Partial<TState> | null;
    buildSensorStateSnapshot: (state: TState) => TSensorState;
    processPendingSensorEvents: (
        delta: number,
        pendingSensorEvents: TState['pendingSensorEvents'],
        sensorState: TSensorState,
    ) => PendingTickPatch<TState>;
    processPendingGeneratorSpawns: (
        delta: number,
        pendingGeneratorSpawns: TState['pendingGeneratorSpawns'],
        sensorState: TSensorState,
    ) => GeneratorTickPatch<TState>;
    applyImmediateTransportSquareEffects: (
        state: TState,
        patch: Partial<TState>,
        now: number,
    ) => Partial<TState>;
};

function buildGameOverPatch<TState extends TickFrameStateBase>(): Partial<TState> {
    return {
        gamePhase: 'game_over',
        activeMirrorChampionId: null,
        activePartyMemberId: null,
        sleeping: false,
        paused: false,
        lastMonsterAttackDebug: null,
        optionsModalOpen: false,
        endgameSequence: null,
        alternateEndingSequence: null,
        lastCastResult: null,
        damageEvents: [],
        spellVisualEvents: [],
        activeFluxcages: [],
        activeFloorDrag: null,
    } as unknown as Partial<TState>;
}

export function processTickFrame<TState extends TickFrameStateBase, TSensorState>(
    state: TState,
    delta: number,
    now: number,
    deps: TickFrameDeps<TState, TSensorState>,
): TState | Partial<TState> {
    if (state.optionsModalOpen) return state;

    if (deps.shouldEnterGameOver({
        phase: state.gamePhase,
        partySize: state.party.length,
        deadChampionCount: Object.keys(state.deadChampions).length,
    })) {
        return buildGameOverPatch<TState>();
    }

    if (state.gamePhase === 'game_over') return state;
    if (state.gamePhase === 'endgame') {
        return deps.applyEndgameFrame(state, now) ?? state;
    }
    if (state.gamePhase === 'alternate_ending') {
        return state;
    }
    if (state.sleeping) {
        const sleepPatch = deps.applySleepFrame(state, now);
        if (!sleepPatch) return state;
        // A delayed sensor can open a pit while the overlay is up. Resolve
        // the landing in this update so the first visible frame is safe.
        if (!sleepPatch.openPits || sleepPatch.openPits === state.openPits) return sleepPatch;
        const landed = deps.applyImmediateTransportSquareEffects(state, sleepPatch, now);
        const here = state.position && [state.level, ...state.position].join(',');
        if (here && sleepPatch.openPits.has(here) && !state.openPits?.has(here) &&
            landed.level !== undefined && landed.level !== state.level) {
            return checkPartyAfterTick(state, { ...landed, sleeping: false }, deps.shouldEnterGameOver);
        }
        return landed;
    }

    const regenPatch = deps.applyRegenTick(state, delta);
    const afterRegen = regenPatch ? { ...state, ...regenPatch } : state;

    const movementPatch = deps.applyMovementTick(afterRegen, delta);
    const afterMovement = movementPatch ? { ...afterRegen, ...movementPatch } : afterRegen;

    const combatPatch = deps.applyCombatTick(afterMovement, delta, now);
    const afterCombat = combatPatch ? { ...afterMovement, ...combatPatch } : afterMovement;

    const pendingPatch = deps.processPendingSensorEvents(
        delta,
        afterCombat.pendingSensorEvents,
        deps.buildSensorStateSnapshot(afterCombat),
    );
    const generatorPatch = deps.processPendingGeneratorSpawns(
        delta,
        afterCombat.pendingGeneratorSpawns,
        deps.buildSensorStateSnapshot(afterCombat),
    );

    const hasPendingPatch =
        Object.keys(pendingPatch.sensorChanges).length > 0 ||
        pendingPatch.pendingSensorEvents !== afterCombat.pendingSensorEvents;
    const hasGeneratorPatch =
        Object.keys(generatorPatch.sensorChanges).length > 0 ||
        generatorPatch.pendingGeneratorSpawns !== afterCombat.pendingGeneratorSpawns;

    if (!regenPatch && !movementPatch && !combatPatch && !hasPendingPatch && !hasGeneratorPatch) {
        return state;
    }

    const nextPatchBase = {
        ...(regenPatch ?? {}),
        ...(movementPatch ?? {}),
        ...(combatPatch ?? {}),
        ...(hasPendingPatch
            ? {
                ...pendingPatch.sensorChanges,
                pendingSensorEvents: pendingPatch.pendingSensorEvents,
            }
            : {}),
        ...(hasGeneratorPatch
            ? {
                ...generatorPatch.sensorChanges,
                pendingGeneratorSpawns: generatorPatch.pendingGeneratorSpawns,
            }
            : {}),
    } as Partial<TState>;

    const nextPatch = deps.applyImmediateTransportSquareEffects(afterCombat, nextPatchBase, now);

    return checkPartyAfterTick(afterCombat, nextPatch, deps.shouldEnterGameOver);
}

function checkPartyAfterTick<TState extends TickFrameStateBase>(
    state: TState,
    nextPatch: Partial<TState>,
    shouldEnterGameOver: TickFrameDeps<TState, unknown>['shouldEnterGameOver'],
): Partial<TState> {
    const nextParty = (nextPatch.party ?? state.party) as TState['party'];
    const nextDeadChampions = (nextPatch.deadChampions ?? state.deadChampions) as TState['deadChampions'];

    if (shouldEnterGameOver({
        phase: state.gamePhase,
        partySize: nextParty.length,
        deadChampionCount: Object.keys(nextDeadChampions).length,
    })) {
        return {
            ...nextPatch,
            ...buildGameOverPatch<TState>(),
        };
    }

    return nextPatch;
}
