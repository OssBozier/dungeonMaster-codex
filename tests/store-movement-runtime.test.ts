import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStoreMovementRuntime } from '../src/engine/systems/storeMovementRuntime.js';
import { applyOpenedPitEffects } from '../src/engine/systems/openedPitSquares.js';
import { ageTimedEffectsState } from '../src/engine/systems/timedEffectsState.js';
import type { Champion } from '../src/types/champion.js';
import type { ChampionEquipment, CreatureInstance, FloorItem } from '../src/types/game.js';
import type {
    ActivePotionBoost,
    ChampionCombat,
    ChampionVitals,
    DamageEvent,
    PartyShield,
    SpellVisualEvent,
} from '../src/engine/runtimeTypes.js';

type TestState = {
    gamePhase: 'exploration';
    movementCooldown: number;
    level: number;
    position: [number, number];
    direction: 'NORTH';
    party: Champion[];
    selectedChampionIndex: number;
    hydratedLevels: Set<number>;
    openDoors: Set<string>;
    openPits: Set<string>;
    openTeleporters: Set<string>;
    openWalls: Set<string>;
    creatures: CreatureInstance[];
    floorItems: FloorItem[];
    championInventories: Record<number, FloorItem[]>;
    championEquipment: Record<number, ChampionEquipment>;
    championVitals: Record<number, ChampionVitals>;
    damageEvents: DamageEvent[];
    spellVisualEvents: SpellVisualEvent[];
    deadChampions: Record<number, Champion>;
    activeShields: PartyShield[];
    activePotionBoosts: ActivePotionBoost[];
    championCombat: Record<number, ChampionCombat>;
    pendingSensorEvents: Array<{ level: number; sensorIndex: number; remaining: number }>;
};

function createChampion(id: number): Champion {
    return {
        id,
        name: `Champion ${id}`,
        title: 'Tester',
        gender: 'M',
        class: 'Fighter',
        health: 100,
        stamina: 80,
        mana: 20,
        luck: 10,
        strength: 10,
        dexterity: 10,
        wisdom: 10,
        vitality: 10,
        antiMagic: 0,
        antiFire: 0,
        skills: {
            fighter: [0, 0, 0, 0],
            ninja: [0, 0, 0, 0],
            priest: [0, 0, 0, 0],
            wizard: [0, 0, 0, 0],
        },
        color: '#fff',
        equipment: [],
        portrait: '',
    };
}

function createState(): TestState {
    return {
        gamePhase: 'exploration',
        movementCooldown: 0,
        level: 1,
        position: [4, 5],
        direction: 'NORTH',
        party: [createChampion(1)],
        selectedChampionIndex: 0,
        hydratedLevels: new Set<number>([1]),
        openDoors: new Set<string>(),
        openPits: new Set<string>(),
        openTeleporters: new Set<string>(),
        openWalls: new Set<string>(),
        creatures: [],
        floorItems: [],
        championInventories: { 1: [] },
        championEquipment: { 1: {} },
        championVitals: { 1: { hp: 30 } as ChampionVitals },
        damageEvents: [],
        spellVisualEvents: [],
        deadChampions: {},
        activeShields: [],
        activePotionBoosts: [],
        championCombat: {},
        pendingSensorEvents: [],
    };
}

function createRuntime(pitDeps?: Parameters<typeof applyOpenedPitEffects>[2]) {
    return createStoreMovementRuntime<TestState, { snapshot: true }, { kind: 'wall-push' }, { id: string }>({
        applyPartyMoveFatigue: () => null,
        isPartyStepBlockedByCreature: () => false,
        getTile: (_level, x, y) => ({ type: (x === 8 && y === 3) ? 'Floor' : 'Teleporter' }),
        isWalkable: () => true,
        buildSensorStateSnapshot: () => ({ snapshot: true }),
        buildWallPushSensorDeps: () => ({ kind: 'wall-push' as const }),
        triggerWallPushSensorsSystem: (_level, _x, _y, _direction, _sensorState, pendingSensorEvents) => ({
            sensorChanges: {},
            pendingSensorEvents,
        }),
        buildPartyDamageDeps: () => ({
            applyFrontRowWallBumpDamage: (_state, championVitals) => ({ championVitals }),
        }),
        applyOpenedPitEffects: (state, keys) => pitDeps ? applyOpenedPitEffects(state, keys, pitDeps) : ({
            ...state,
            changed: true,
            position: [9, 9] as [number, number],
        }),
        applyOpenedTeleporterEffects: (state, keys) => ({
            ...state,
            changed: keys.length > 0,
            direction: 'NORTH' as const,
            position: [7, 7] as [number, number],
        }),
        applyFloorItemTeleporterEffects: (_state, patch) => patch,
        resolveOpenPitEntryTransport: () => null,
        findStairLink: () => undefined,
        resolveStairStepTransport: () => null,
        resolveTeleporterStepTransport: () => null,
        resolveStandardStepTransport: (_state, x, y, nx, ny, movedVitals) => ({
            patch: {
                position: [ny, nx] as [number, number],
                from: [y, x],
                championVitals: movedVitals ?? undefined,
            },
        }),
    });
}

test('store movement runtime merges immediate opened pit and teleporter effects', () => {
    const runtime = createRuntime();
    const state = createState();

    const patch = runtime.applyImmediateTransportSquareEffects(state, {
        openPits: new Set(['1,9,9']),
        openTeleporters: new Set(['1,7,7']),
    });

    assert.deepEqual(patch.position, [7, 7]);
});

test('a delayed pit keeps the new level and its default doors when the party returns', () => {
    const state = createState();
    const resident: CreatureInstance = {
        id: 'resident', typeId: 1, mapIndex: 2, x: 3, y: 2, currentHP: 10, alive: true, cell: 'center',
    };
    const item: FloorItem = { id: 'coin', category: 'Misc', typeId: 8, mapIndex: 2, x: 3, y: 2, tilePos: 'North' };
    const runtime = createRuntime({
        resolvePitLanding: () => ({ level: 2, x: 7, y: 6 }),
        buildLevelHydrationPatch: (before, level) => before.hydratedLevels.has(level) ? null : {
            hydratedLevels: new Set([...before.hydratedLevels, level]),
            openDoors: new Set([...before.openDoors, '2,8,9']),
            creatures: [...before.creatures, resident],
            floorItems: [...before.floorItems, item],
        },
        applyPartyTelefragAtSquare: () => null,
        applyPartyFallImpactDamage: () => null,
        applyCreaturesStandingOnOpenPit: () => null,
        applyFloorItemsStandingOnOpenPit: () => null,
    });
    const first = runtime.applyImmediateTransportSquareEffects(state, {
        openPits: new Set(['1,4,5']),
        openDoors: new Set(['1,7,8']),
    });
    assert.equal(first.level, 2);
    assert.deepEqual(first.hydratedLevels, new Set([1, 2]));
    assert.deepEqual(first.openDoors, new Set(['1,7,8', '2,8,9']));
    const back = { ...state, ...first, level: 1, position: state.position, openPits: new Set<string>() };
    const second = runtime.applyImmediateTransportSquareEffects(back, { openPits: new Set(['1,4,5']) });
    assert.deepEqual(second.creatures, [resident]);
    assert.deepEqual(second.floorItems, [item]);
    assert.deepEqual(state.hydratedLevels, new Set([1]));
});

test('a sleeping fall uses the effects and defenses left after the current tick', () => {
    const state = createState();
    state.activeShields = [{ id: 'shield', kind: 'physical', defense: 10, expiresAt: 1100 }];
    state.activePotionBoosts = [{ id: 'potion', championId: 1, stat: 'vitality', amount: 5, expiresAt: 1100 }];
    state.championCombat = { 1: { cooldown: 0.1, cooldownMax: 1, defenseModifier: 4 } };
    const aged = ageTimedEffectsState({
        ...state, torchBurnStart: {}, spellLights: [], invisibleUntil: 0, magicVisionUntil: 0,
        seeThroughWallsUntil: 0, footprintsUntil: 0,
    }, 240, 1000);
    const runtime = createRuntime({
        resolvePitLanding: () => ({ level: 2, x: 7, y: 6 }),
        buildLevelHydrationPatch: () => null,
        applyPartyTelefragAtSquare: () => null,
        applyPartyFallImpactDamage: (impact, vitals) => {
            assert.deepEqual(impact.activeShields, []);
            assert.deepEqual(impact.activePotionBoosts, []);
            assert.equal(impact.championCombat[1].defenseModifier, 0);
            return { championVitals: { 1: { ...vitals[1], hp: vitals[1].hp - 8 } } };
        },
        applyCreaturesStandingOnOpenPit: () => null,
        applyFloorItemsStandingOnOpenPit: () => null,
    });
    const result = runtime.applyImmediateTransportSquareEffects(state, {
        ...aged,
        championCombat: { 1: { cooldown: 0, cooldownMax: 1, defenseModifier: 0 } },
        openPits: new Set(['1,4,5']),
    });
    assert.equal(result.championVitals?.[1].hp, 22);
});

test('store movement runtime resolves standard step transport through the extracted wrapper', () => {
    const runtime = createRuntime();
    const state = createState();

    const result = runtime.resolvePartyStepTransport(
        state,
        3,
        8,
        { 1: { hp: 25 } as ChampionVitals },
    );

    assert.deepEqual(result.patch, {
        position: [3, 8],
        from: [4, 5],
        championVitals: { 1: { hp: 25 } },
    });
});

test('store movement runtime toggles front-row bump damage in built move deps', () => {
    const runtime = createRuntime();
    const enabledDeps = runtime.buildPartyMoveDeps(true);
    const disabledDeps = runtime.buildPartyMoveDeps(false);
    const state = createState();

    assert.deepEqual(
        enabledDeps.applyFrontRowWallBumpDamage(state, state.championVitals, 1000),
        { championVitals: state.championVitals },
    );
    assert.equal(
        disabledDeps.applyFrontRowWallBumpDamage(state, state.championVitals, 1000),
        null,
    );
});
