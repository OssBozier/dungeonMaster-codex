import type { Direction } from '../runtimeTypes';

type StairLink = {
    toLevel: number;
    toY: number;
    toX: number;
    dir: Direction;
    requireGate: boolean;
};

type StairStepTransportState = {
    gateOpen: boolean;
    elapsedGameTimeTicks: number;
};

type StairStepTransportDeps<TState extends StairStepTransportState> = {
    computeMovementCooldown: (state: TState) => number;
    buildLevelHydrationPatch: (state: TState, level: number) => Partial<TState> | null;
};

export function resolveStairStepTransport<TState extends StairStepTransportState, TPatch extends object>(
    state: TState,
    link: StairLink | undefined,
    movedChampionVitalsPatch: Partial<TPatch> | null,
    deps: StairStepTransportDeps<TState>,
): { patch: TPatch } | null {
    if (!link) return null;
    if (link.requireGate && !state.gateOpen) return null;

    const hydrationPatch = deps.buildLevelHydrationPatch(state, link.toLevel);
    return {
        patch: {
            ...(hydrationPatch ?? {}),
            level: link.toLevel,
            // ST 1.2 leaves the party on the far stair until the next command.
            position: [link.toY, link.toX] as [number, number],
            direction: link.dir,
            activeFloorDrag: null,
            lastPartyMoveGameTick: state.elapsedGameTimeTicks,
            movementCooldown: deps.computeMovementCooldown(state),
            ...(movedChampionVitalsPatch ?? {}),
        } as TPatch,
    };
}
