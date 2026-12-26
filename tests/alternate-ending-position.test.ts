import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ALTERNATE_ENDING_HALL_TRIGGER_POSITION,
    atAlternateEndingHall,
    shouldStartAlternateEndingHallSequence,
} from '../src/engine/systems/alternateEndingRuntime.js';

test('inventory checks are only needed on the hall trigger square', () => {
    const position = ALTERNATE_ENDING_HALL_TRIGGER_POSITION;
    const state = {
        level: 0, position, phase: 'exploration' as const, partySize: 1,
        hasIncompleteFirestaff: true, hasCompleteFirestaff: false, hallTeleporterOpen: false,
    };
    assert.equal(atAlternateEndingHall(state), true);
    assert.equal(shouldStartAlternateEndingHallSequence(state), true);
    assert.equal(shouldStartAlternateEndingHallSequence({ ...state, hasCompleteFirestaff: true }), false);
    assert.equal(atAlternateEndingHall({ level: 1, position }), false);
    assert.equal(atAlternateEndingHall({ level: 0, position: [position[0] + 1, position[1]] }), false);
    assert.equal(atAlternateEndingHall({ level: 0, position: [position[0], position[1] + 1] }), false);
});
