import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bufferMovementTap, validMovementTap } from '../src/components/UI/movementTap.js';

const state = {
    level: 2, position: [5, 4] as [number, number], direction: 'NORTH',
    movementCooldown: 0.08, gamePhase: 'exploration', activePartyMemberId: null,
    paused: false, sleeping: false, tutorialOverlayActive: false, optionsModalOpen: false,
};

test('only taps in the final 80 ms of cooldown qualify, with a bounded frame allowance', () => {
    for (const movementCooldown of [0, -1, 0.081, Number.NaN, Infinity]) {
        assert.equal(bufferMovementTap({ ...state, movementCooldown }, 'fwd', 100), null);
    }
    const tap = bufferMovementTap(state, 'fwd', 100);
    assert.ok(tap);
    assert.equal(validMovementTap(tap, { ...state, movementCooldown: 0 }, 220), true);
    assert.equal(validMovementTap(tap, state, 221), false);
    assert.equal(state.movementCooldown, 0.08);
});

test('a pending tap cannot carry across a turn, move, level change, pause, sleep or modal', () => {
    const tap = bufferMovementTap(state, 'sl', 100);
    assert.ok(tap);
    for (const change of [
        { direction: 'WEST' }, { position: [4, 4] as [number, number] }, { level: 3 },
        { paused: true }, { sleeping: true }, { optionsModalOpen: true },
        { activePartyMemberId: 0 }, { tutorialOverlayActive: true }, { gamePhase: 'mirror_open' },
    ]) {
        assert.equal(validMovementTap(tap, { ...state, ...change }, 160), false);
    }
});
