import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSleepFramePatch } from '../src/engine/systems/sleepFrameState.js';
import { buildStoreCombatTickPatch } from '../src/engine/systems/storeDoorRuntime.js';
import type { Champion } from '../src/types/champion.js';

type SleepTestState = {
    sleeping: boolean;
    movementCooldown: number;
    pendingSensorEvents: string[];
    pendingGeneratorSpawns: string[];
    championVitals: Record<number, { hp: number }>;
    championTemporaryXP: Record<number, { wizard: number }>;
    party?: Array<{ id: number }>;
    floorItems?: Array<{ id: string }>;
    deadChampions?: Record<number, { id: number }>;
    spellLights?: unknown[];
    openDoors?: Set<string>;
    activeSensors?: Set<string>;
    damageEvents?: unknown[];
};

test('buildSleepFramePatch returns null when sleep is inactive', () => {
    const state: SleepTestState = {
        sleeping: false,
        movementCooldown: 0,
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        championVitals: {},
        championTemporaryXP: {},
    };
    const patch = buildSleepFramePatch(
        state,
        1000,
        {
            advanceSurvivalTime: () => {
                throw new Error('should not run');
            },
            ageTimedEffectsByMs: () => ({}),
            processPendingSensorEvents: () => ({ sensorChanges: {}, pendingSensorEvents: [] }),
            processPendingGeneratorSpawns: () => ({ sensorChanges: {}, pendingGeneratorSpawns: [] }),
            applyCombatTick: () => null,
        },
    );

    assert.equal(patch, null);
});

test('buildSleepFramePatch merges survival, pending, generator and combat patches', () => {
    const state: SleepTestState = {
        sleeping: true,
        movementCooldown: 0,
        pendingSensorEvents: ['old'],
        pendingGeneratorSpawns: ['old-gen'],
        championVitals: { 1: { hp: 10 } },
        championTemporaryXP: { 1: { wizard: 1 } },
    };
    const patch = buildSleepFramePatch(
        state,
        1000,
        {
            advanceSurvivalTime: () => ({
                championVitals: { 1: { hp: 12 } },
                championTemporaryXP: { 1: { wizard: 0 } },
                elapsedGameTimeTicks: 5,
                lastSurvivalEffectGameTick: 4,
                freezeLifeRemainingTicks: 2,
                advancedMs: 1000,
            }),
            ageTimedEffectsByMs: () => ({ spellLights: [] }),
            processPendingSensorEvents: () => ({
                sensorChanges: { openDoors: new Set(['a']) },
                pendingSensorEvents: [],
            }),
            processPendingGeneratorSpawns: () => ({
                sensorChanges: { activeSensors: new Set(['b']) },
                pendingGeneratorSpawns: [],
            }),
            applyCombatTick: () => ({ damageEvents: [] }),
        },
    );

    assert.ok(patch);
    assert.deepEqual(patch, {
        championVitals: { 1: { hp: 12 } },
        championTemporaryXP: { 1: { wizard: 0 } },
        elapsedGameTimeTicks: 5,
        lastSurvivalEffectGameTick: 4,
        freezeLifeRemainingTicks: 2,
        regenTickRemainder: 0,
        spellLights: [],
        damageEvents: [],
        openDoors: new Set(['a']),
        pendingSensorEvents: [],
        activeSensors: new Set(['b']),
        pendingGeneratorSpawns: [],
    });
});

test('sleep advances movement and attack delays before sensors without waking', () => {
    const state = {
        sleeping: true,
        movementCooldown: 0.48,
        party: [{ id: 1 } as Champion],
        championCombat: { 1: { cooldown: 0.4, cooldownMax: 0.4, defenseModifier: 4 } },
        damageEvents: [],
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        championVitals: {},
        championTemporaryXP: {},
    };
    const step = (before: typeof state, tick: number) => buildSleepFramePatch(before, 1000, {
        advanceSurvivalTime: () => ({
            championVitals: {},
            championTemporaryXP: {},
            elapsedGameTimeTicks: tick,
            lastSurvivalEffectGameTick: 0,
            freezeLifeRemainingTicks: 0,
            advancedMs: 240,
        }),
        ageTimedEffectsByMs: () => ({}),
        applyCombatTick: (current, delta, now) => buildStoreCombatTickPatch(current, delta, now, 500),
        processPendingSensorEvents: (delta, current) => {
            assert.equal(delta, 0.24);
            assert.equal(current.movementCooldown, tick === 1 ? 0.24 : 0);
            assert.equal(current.championCombat[1].defenseModifier, tick === 1 ? 4 : 0);
            return { sensorChanges: {}, pendingSensorEvents: [] };
        },
        processPendingGeneratorSpawns: () => ({ sensorChanges: {}, pendingGeneratorSpawns: [] }),
    });

    const first = { ...state, ...step(state, 1) };
    assert.ok(first.sleeping);
    assert.ok(Math.abs(first.championCombat[1].cooldown - 0.16) < 1e-9);
    const second = { ...first, ...step(first, 2) };
    assert.equal(second.sleeping, true);
    assert.equal(second.movementCooldown, 0);
    assert.equal(second.championCombat[1].cooldown, 0);
});

test('buildSleepFramePatch forwards the frame time to timed-effects aging', () => {
    const state: SleepTestState = {
        sleeping: true,
        movementCooldown: 0,
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        championVitals: { 1: { hp: 10 } },
        championTemporaryXP: { 1: { wizard: 1 } },
    };
    let capturedNow = -1;
    buildSleepFramePatch(
        state,
        4321,
        {
            advanceSurvivalTime: () => ({
                championVitals: { 1: { hp: 12 } },
                championTemporaryXP: { 1: { wizard: 0 } },
                elapsedGameTimeTicks: 5,
                lastSurvivalEffectGameTick: 4,
                freezeLifeRemainingTicks: 2,
                advancedMs: 1000,
            }),
            ageTimedEffectsByMs: (_sleepState, _advanceMs, now) => {
                capturedNow = now;
                return {};
            },
            processPendingSensorEvents: () => ({
                sensorChanges: {},
                pendingSensorEvents: [],
            }),
            processPendingGeneratorSpawns: () => ({
                sensorChanges: {},
                pendingGeneratorSpawns: [],
            }),
            applyCombatTick: () => null,
        },
    );

    assert.equal(capturedNow, 4321);
});

test('buildSleepFramePatch feeds the advanced state into later sleep-frame stages', () => {
    const state: SleepTestState = {
        sleeping: true,
        movementCooldown: 0,
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        championVitals: { 1: { hp: 10 }, 2: { hp: 20 } },
        championTemporaryXP: { 1: { wizard: 1 }, 2: { wizard: 0 } },
    };

    const patch = buildSleepFramePatch(
        state,
        1000,
        {
            advanceSurvivalTime: () => ({
                championVitals: { 1: { hp: 12 }, 2: { hp: 24 } },
                championTemporaryXP: { 1: { wizard: 0 }, 2: { wizard: 0 } },
                elapsedGameTimeTicks: 5,
                lastSurvivalEffectGameTick: 4,
                freezeLifeRemainingTicks: 2,
                advancedMs: 1000,
            }),
            ageTimedEffectsByMs: () => ({}),
            processPendingSensorEvents: (_deltaSeconds, sleepState) => {
                assert.deepEqual(sleepState.championVitals, { 1: { hp: 12 }, 2: { hp: 23 } });
                return { sensorChanges: {}, pendingSensorEvents: [] };
            },
            processPendingGeneratorSpawns: () => ({
                sensorChanges: {},
                pendingGeneratorSpawns: [],
            }),
            applyCombatTick: (sleepState) => ({
                sleeping: false,
                championVitals: {
                    ...sleepState.championVitals,
                    2: { hp: sleepState.championVitals[2]!.hp - 1 },
                },
            }),
        },
    );

    assert.ok(patch);
    assert.equal(patch.sleeping, false);
    assert.deepEqual(patch?.championVitals, { 1: { hp: 12 }, 2: { hp: 23 } });
});

test('buildSleepFramePatch preserves survival-time death state needed by Vi altar resurrection paths', () => {
    const state: SleepTestState = {
        sleeping: true,
        movementCooldown: 0,
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        championVitals: { 1: { hp: 1 } },
        championTemporaryXP: { 1: { wizard: 0 } },
        party: [{ id: 1 }],
        floorItems: [],
        deadChampions: {},
    };

    const patch = buildSleepFramePatch(
        state,
        1000,
        {
            advanceSurvivalTime: () => ({
                championVitals: { 1: { hp: 0 } },
                championTemporaryXP: { 1: { wizard: 0 } },
                elapsedGameTimeTicks: 5,
                lastSurvivalEffectGameTick: 4,
                freezeLifeRemainingTicks: 2,
                advancedMs: 1000,
                party: [],
                floorItems: [{ id: 'bones_1_1000' }],
                deadChampions: { 1: { id: 1 } },
            }),
            ageTimedEffectsByMs: () => ({}),
            processPendingSensorEvents: () => ({
                sensorChanges: {},
                pendingSensorEvents: [],
            }),
            processPendingGeneratorSpawns: () => ({
                sensorChanges: {},
                pendingGeneratorSpawns: [],
            }),
            applyCombatTick: () => null,
        },
    );

    assert.deepEqual(patch, {
        championVitals: { 1: { hp: 0 } },
        championTemporaryXP: { 1: { wizard: 0 } },
        elapsedGameTimeTicks: 5,
        lastSurvivalEffectGameTick: 4,
        freezeLifeRemainingTicks: 2,
        party: [],
        floorItems: [{ id: 'bones_1_1000' }],
        deadChampions: { 1: { id: 1 } },
        regenTickRemainder: 0,
        pendingSensorEvents: [],
        pendingGeneratorSpawns: [],
        sleeping: false,
    });
});
