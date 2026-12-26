import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraBlend, createGameplayClock } from '../src/engine/time.js';

function makeClock() {
    const state = { sleeping: true, paused: false, optionsModalOpen: false, gamePhase: 'exploration' };
    const ticks: number[] = [];
    const frame = createGameplayClock(() => state, (delta) => ticks.push(delta));
    return { state, ticks, frame };
}

test('one second of sleep takes the same number of steps across display rates', () => {
    for (const hz of [30, 60, 75, 120, 144, 165]) {
        const { frame, ticks } = makeClock();
        for (let i = 0; i < hz; i++) frame(1 / hz, i * 1000 / hz);
        assert.equal(ticks.length, 60, String(hz));
        assert.ok(ticks.every(delta => delta === 1 / 60));
    }
});

test('sleep limits catch-up and drops the remaining steps on automatic wake', () => {
    const { frame, ticks, state } = makeClock();
    frame(10, 10000);
    assert.equal(ticks.length, 6);
    let calls = 0;
    const wake = createGameplayClock(() => state, () => {
        calls += 1;
        state.sleeping = false;
    });
    wake(0.1, 10100);
    assert.equal(calls, 1);
    frame(1 / 144, 10107);
    assert.equal(ticks.at(-1), 1 / 144);
});

test('a new sleep interval does not inherit a partial step across a pause or wake', () => {
    const { frame, ticks, state } = makeClock();
    frame(1 / 120, 8);
    state.paused = true;
    frame(0.05, 58);
    state.paused = false;
    frame(1 / 120, 66);
    state.sleeping = false;
    frame(0.01, 76);
    state.sleeping = true;
    frame(1 / 120, 84);
    assert.deepEqual(ticks, [0.05, 0.01]); // The store handles ordinary frames and the pause guard.
    frame(1 / 120, 92);
    assert.equal(ticks.length, 3);
});

test('translation and rotation keep their 60 Hz response after the same elapsed time', () => {
    for (const alpha of [0.12, 0.1]) {
        for (const hz of [30, 60, 120, 144]) {
            let distance = 1;
            for (let i = 0; i < hz / 6; i++) distance *= 1 - cameraBlend(alpha, 1 / hz);
            assert.ok(Math.abs(distance - (1 - alpha) ** 10) < 1e-12);
        }
        assert.equal(cameraBlend(alpha, -1), 0);
        assert.equal(cameraBlend(alpha, 1), cameraBlend(alpha, 0.1));
    }
});
