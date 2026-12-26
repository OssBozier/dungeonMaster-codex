import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    atAlternateEndingHall,
    buildAlternateEndingFramePatch,
    buildAlternateEndingHallStartPatch,
} from '../src/engine/systems/atariOrderEnding.js';
import { buildEndgameFramePatch } from '../src/engine/systems/endgameFrame.js';
import { createStoreEndgameRuntime } from '../src/engine/systems/storeEndgameRuntime.js';
import { originalTimerTicksToMs } from '../src/engine/time.js';

test('ST Order waits for the actual teleporter landing and launches paired fireballs', () => {
    assert.equal(atAlternateEndingHall({ level: 0, position: [3, 1] }), false);
    assert.equal(atAlternateEndingHall({ level: 0, position: [1, 9] }), true);
    assert.equal(atAlternateEndingHall({ level: 1, position: [1, 9] }), false);
    const buildMessageResult = (message: string) => message;
    const start = buildAlternateEndingHallStartPatch({
        gamePhase: 'exploration', openDoors: new Set(), visibleTexts: new Set(),
        optionsModalOpen: false, activeMirrorChampionId: null, activePartyMemberId: null,
        sleeping: false, paused: false, lastCastResult: null, alternateEndingSequence: null,
    }, 0, { buildMessageResult });
    assert.match(start.lastCastResult, /THE TRUE SECRET/);
    const frame = (tick: number, openTeleporters = new Set(['0,3,1'])) => buildAlternateEndingFramePatch({
        ...start, position: [1, 9], party: [{ id: 14 }], spellVisualEvents: [] as number[][],
        projectiles: [] as number[][], openTeleporters,
    }, originalTimerTicksToMs(tick), {
        buildMessageResult,
        buildWallFireballVisual: (level, x, y) => [level, x, y],
        buildFireballProjectile: p => [p.targetTileX, p.targetTileY, p.targetChampionId, p.volleyCount],
    });
    const before = new Set(['5,4,19']);
    assert.deepEqual(frame(0, before)?.openTeleporters, new Set(['5,4,19', '0,3,1']));
    assert.deepEqual(before, new Set(['5,4,19']));
    assert.equal(frame(30), null);
    const first = frame(31)!;
    assert.ok('alternateEndingSequence' in first);
    assert.deepEqual(first.spellVisualEvents, [[0, 9, 0]]);
    assert.deepEqual(first.projectiles, [[9, 1, 14, 0], [9, 1, 14, 1]]);
    assert.equal(first.alternateEndingSequence.nextFireballAt, originalTimerTicksToMs(32));
});

test('ST fusion alternates Chaos and Order before four Grey Lord pages and victory', () => {
    const runtime = createStoreEndgameRuntime({ quantizeMsToOriginalVbls: ms => ms, getMap: () => ({ tiles: [] }) });
    const deps = {
        fuseUpdateMs: runtime.endgameFuseUpdateMs, actions: runtime.endgameFuseActions,
        messageIntervalMs: runtime.endgameMessageIntervalMs, finalDelayMs: runtime.endgameFinalDelayMs,
        buildSpellEvent: runtime.buildEndgameSpellEvent, buildMessageResult: (message: string) => message,
        playBuzz: () => {},
    };
    const sequence = {
        level: 12, x: 15, y: 0, lordChaosId: 'chaos', startedAt: 0, processedStepCount: 0,
        hideFluxcages: false, shownMessageCount: 0, messages: ['one', 'two', 'three', 'four'],
    };
    const actor = { id: 'chaos', mapIndex: 12, typeId: 23, alive: true, currentHP: 10000, cell: 'center' };
    const frame = (ms: number) => buildEndgameFramePatch({
        endgameSequence: sequence, creatures: [actor], spellVisualEvents: [], lastCastResult: null,
    }, ms, deps);
    assert.deepEqual(runtime.endgameFuseActions.flatMap(a => a.switchTypeId ? [a.switchTypeId] : []),
        [25, 23, 25, 23, 25, 23, 25, 23, 25, 23, 25, 23, 25, 26]);
    assert.equal(frame(18_399).patch?.lastCastResult, undefined);
    const first = frame(18_400).patch;
    assert.equal((first?.creatures as typeof actor[])[0]?.typeId, 26);
    for (const [index, text] of sequence.messages.entries()) {
        assert.equal(frame(18_400 + index * 16_000).patch?.lastCastResult, text);
    }
    assert.equal(frame(99_999).reachedVictory, false);
    assert.equal(frame(100_000).reachedVictory, true);
});
