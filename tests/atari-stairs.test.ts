import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData } from '../src/data/gameDbData.js';

test('the far stair is a playable square and either turn or backtracking reverses the trip', async t => {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/gameplayStore.js');
    const state = useStore.getState;
    const original = state();
    t.after(() => useStore.setState(original, true));
    state().enterDungeon();
    state().goToLevel(0, [15, 4], 'WEST');
    const current = () => [state().level, ...state().position, state().direction];
    const ready = () => useStore.setState({ movementCooldown: 0 });
    ready();
    state().moveForward();
    assert.deepEqual(current(), [1, 1, 3, 'NORTH']);
    for (const command of ['turnLeft', 'turnRight', 'moveBackward'] as const) {
        ready();
        state()[command]();
        assert.deepEqual(current(), [0, 15, 3, 'EAST']);
        ready();
        state().moveBackward();
        assert.deepEqual(current(), [1, 1, 3, 'NORTH']);
    }
    ready();
    state().moveForward();
    assert.deepEqual(current(), [1, 0, 3, 'NORTH']);
    state().turnRight();
    assert.deepEqual(current(), [1, 0, 3, 'EAST']);
});
