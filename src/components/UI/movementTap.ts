export type HeldMovementKey = 'fwd' | 'bck' | 'sl' | 'sr';

type MovementState = {
    level: number;
    position: [number, number];
    direction: string;
    movementCooldown: number;
    sleeping: boolean;
    paused: boolean;
    tutorialOverlayActive: boolean;
    optionsModalOpen: boolean;
    activePartyMemberId: number | null;
    gamePhase: string;
};

export function movementBlocked(state: MovementState) {
    return state.paused || state.sleeping || state.tutorialOverlayActive || state.optionsModalOpen ||
        state.activePartyMemberId !== null || state.gamePhase !== 'exploration';
}

// Only keep the most recent near-miss. Allow 40 ms for the next frame to
// observe the end of the cooldown. Never change the actual cooldown.
export function bufferMovementTap(state: MovementState, key: HeldMovementKey, now: number) {
    if (movementBlocked(state) || !(state.movementCooldown > 0 && state.movementCooldown <= 0.08)) return null;
    return {
        key,
        expires: now + state.movementCooldown * 1000 + 40,
        level: state.level,
        row: state.position[0],
        column: state.position[1],
        direction: state.direction,
    };
}

export type MovementTap = NonNullable<ReturnType<typeof bufferMovementTap>>;

export function validMovementTap(tap: MovementTap, state: MovementState, now: number) {
    return now <= tap.expires && !movementBlocked(state) && state.level === tap.level &&
        state.position[0] === tap.row && state.position[1] === tap.column && state.direction === tap.direction;
}
