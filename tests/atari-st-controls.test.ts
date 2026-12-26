import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEYBINDINGS, keypadBinding, normalizeGameOptions } from '../src/engine/options.js';
import { createAtariFrameDriver } from '../src/engine/atariStClock.js';
import { createGameplayClock } from '../src/engine/time.js';

test('ST pad positions are physical keypad aliases, independent of the number row', () => {
    const lookup = (code: string) => keypadBinding(code, DEFAULT_KEYBINDINGS);
    assert.deepEqual(['4','5','6','1','2','3'].map(n => lookup('Numpad' + n)), [
        'Insert', 'ArrowUp', 'Home', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
    ]);
    for (const code of ['Digit1', 'Digit5', 'Numpad0', 'Numpad7', 'NumpadEnter', 'Home', '']) {
        assert.equal(lookup(code), undefined);
    }
});

test('saved controls keep custom choices and give explicit keypad or number assignments priority', () => {
    const old = {
        moveForward: ['ArrowUp','w'], moveBackward: ['ArrowDown','s'],
        turnLeft: ['ArrowLeft','a'], turnRight: ['ArrowRight','d'],
        strafeLeft: ['q'], strafeRight: ['e'],
    };
    assert.deepEqual(normalizeGameOptions({ keybindings: old }).keybindings, DEFAULT_KEYBINDINGS);
    const custom = { ...old, strafeLeft: ['j'], turnLeft: ['Numpad2', '3'] };
    assert.deepEqual(normalizeGameOptions({ keybindings: custom }).keybindings, custom);
    assert.equal(keypadBinding('Numpad1', custom), 'j');
    assert.equal(keypadBinding('Numpad2', custom), 'Numpad2');
    assert.equal(keypadBinding('Numpad3', custom), '3');
});

test('one resting champion matches the Hatari trace of 160 ticks over 170 PAL frames', () => {
    for (const hz of [30, 50, 60, 75, 120, 144]) {
        const state = { sleeping: true, paused: false, optionsModalOpen: false, gamePhase: 'exploration' };
        let steps = 0;
        const frame = createGameplayClock(() => state, createAtariFrameDriver(() => state, () => { steps++; }));
        // Five trace windows give exactly 17 seconds, including on a 144 Hz display.
        for (let i = 0; i < 17 * hz; i++) frame(1 / hz, (i + 1) * 1000 / hz);
        assert.equal(steps, 800, String(hz));
    }
});

test('a melee wake stops accelerated steps in the current render', () => {
    const state = { sleeping: true, paused: false, optionsModalOpen: false, gamePhase: 'exploration' };
    let steps = 0;
    const frame = createGameplayClock(() => state, createAtariFrameDriver(() => state, () => {
        steps++;
        state.sleeping = false;
    }));
    frame(0.1, 100);
    assert.equal(steps, 1);
});
