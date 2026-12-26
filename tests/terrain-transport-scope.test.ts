import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getChampionById } from '../src/data/champions.js';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData } from '../src/data/gameDbData.js';
import { getGameMap } from '../src/data/mapLoader.js';
import { getOriginalTeleporterRuntime } from '../src/data/originalTeleporters.js';
import { readPersistedSave } from '../src/engine/saveGame.js';
import { resetExternalCreatureRuntimeState } from '../src/engine/systems/storeCreatureRuntime.js';
import type { GameTile, TeleporterObject } from '../src/types/game.js';
import {
    resolveCreatureTeleporterTransport,
    resolveProjectileTeleporterTransport,
} from '../src/engine/systems/terrainTransport.js';

function createTeleporterTile(overrides: Partial<TeleporterObject> = {}): GameTile {
    return {
        x: 13,
        y: 16,
        type: 'Teleporter',
        open: true,
        visible: true,
        objects: [{
            category: 'Teleporter',
            index: 16,
            tilePos: 'North',
            sound: false,
            scope: 'Items',
            destMap: 1,
            destX: 14,
            destY: 14,
            rotationType: 0,
            rotation: 'North',
            ...overrides,
        } satisfies TeleporterObject],
    };
}

test('resolveProjectileTeleporterTransport does not move the party through an item-only teleporter', () => {
    const result = resolveProjectileTeleporterTransport(
        { openTeleporters: new Set(['1,16,13']) },
        1,
        13,
        16,
        'SOUTH',
        {
            getTile: () => createTeleporterTile(),
            getOriginalTeleporterRuntime: () => ({ scope: 'Items', rotationType: 0, rotation: 'North' }),
            isCreatureAllowedOnMap: () => true,
            getCreatureWariness: () => 0,
        },
        'party',
    );

    assert.deepEqual(result, {
        level: 1,
        x: 13,
        y: 16,
        direction: 'SOUTH',
    });
});

test('resolveProjectileTeleporterTransport still moves items through an item-only teleporter', () => {
    const result = resolveProjectileTeleporterTransport(
        { openTeleporters: new Set(['1,16,13']) },
        1,
        13,
        16,
        'NORTH',
        {
            getTile: () => createTeleporterTile(),
            getOriginalTeleporterRuntime: () => ({ scope: 'Items', rotationType: 0, rotation: 'North' }),
            isCreatureAllowedOnMap: () => true,
            getCreatureWariness: () => 0,
        },
    );

    assert.deepEqual(result, {
        level: 1,
        x: 14,
        y: 14,
        direction: 'NORTH',
    });
});

test('resolveCreatureTeleporterTransport ignores an item-only teleporter for creatures', () => {
    const result = resolveCreatureTeleporterTransport(
        { openTeleporters: new Set(['1,16,13']) },
        1,
        13,
        16,
        'EAST',
        'frontLeft',
        12,
        {
            getTile: () => createTeleporterTile(),
            getOriginalTeleporterRuntime: () => ({ scope: 'Items', rotationType: 0, rotation: 'North' }),
            isCreatureAllowedOnMap: () => true,
            getCreatureWariness: () => 0,
        },
    );

    assert.deepEqual(result, {
        level: 1,
        x: 13,
        y: 16,
        direction: 'EAST',
        cell: 'frontLeft',
    });
});

test('ST 1.2 map 1 (18,21) transports only creatures one square east', async () => {
    await preloadDungeonData();
    const deps = {
        getTile: (map: number, x: number, y: number) => getGameMap(map).tiles[y]?.[x],
        getOriginalTeleporterRuntime,
        getCreatureWariness: () => 0,
    };
    // DUNGEON.DAT 0x22b3. DEFS.H 982 and MOVE.C 327–330 give scope 1 to groups only.
    const tile = deps.getTile(1, 18, 21);
    assert.equal(tile.type, 'Teleporter');
    assert.equal(tile.open, true);
    assert.equal(tile.visible, false);
    const state = { openTeleporters: new Set(['1,21,18']) };
    const source = { level: 1, x: 18, y: 21, direction: 'WEST' };
    for (const kind of ['party', 'item'] as const) {
        assert.deepEqual(resolveProjectileTeleporterTransport(state, 1, 18, 21, 'WEST', deps, kind), source);
    }
    assert.deepEqual(resolveCreatureTeleporterTransport(state, 1, 18, 21, 'WEST', 'frontLeft', 1, deps), {
        ...source, x: 19, cell: 'frontLeft',
    });
});

test('the party can leave the level 1 gold-key room via the hidden creature barrier', async (t) => {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/gameplayStore.js');
    const snapshot = useStore.getState();
    t.after(() => {
        useStore.setState(snapshot, true);
        resetExternalCreatureRuntimeState();
    });
    useStore.getState().enterDungeon();
    const champion = getChampionById(1);
    assert.ok(champion);
    useStore.getState().addToParty(champion);
    useStore.setState({
        level: 1, position: [22, 18], direction: 'NORTH',
        openDoors: new Set(), creatures: [], footprintsUntil: Date.now() + 60_000,
    });
    assert.ok(useStore.getState().openTeleporters.has('1,21,18'));
    const steps = [
        ['moveForward', 21, 18], ['strafeRight', 21, 19],
        ['strafeLeft', 21, 18], ['moveBackward', 22, 18],
    ] as const;
    for (const [command, y, x] of steps) {
        useStore.setState({ movementCooldown: 0 });
        useStore.getState()[command]();
        const state = useStore.getState();
        assert.deepEqual(state.position, [y, x]);
        assert.equal(state.direction, 'NORTH');
        assert.equal(state.openDoors.has('1,20,18'), false);
        assert.equal(state.footprintHistory.at(-1)?.x, x);
        assert.equal(state.footprintHistory.at(-1)?.y, y);
    }
});

test('store reload restores the level 1 creature barrier and preserves level 5 switch states', async (t) => {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/gameplayStore.js');
    const snapshot = useStore.getState();
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const slots = new Map<string, string>();
    const localStorage = {
        getItem: (key: string) => slots.get(key) ?? null,
        setItem: (key: string, value: string) => slots.set(key, value),
    };
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
    t.after(() => {
        useStore.setState(snapshot, true);
        resetExternalCreatureRuntimeState();
        if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
        else Reflect.deleteProperty(globalThis, 'window');
    });
    useStore.getState().enterDungeon();
    const active = new Set(useStore.getState().openTeleporters);
    active.delete('5,5,18');
    active.add('5,6,19');
    useStore.setState({ openTeleporters: active });
    assert.ok(useStore.getState().saveGame());
    const saved = readPersistedSave();
    assert.ok(saved);
    assert.equal(JSON.parse(saved).openTeleporters.includes('1,21,18'), false);
    assert.ok(active.has('1,21,18'));
    useStore.setState({ openTeleporters: new Set() });
    assert.ok(useStore.getState().loadGame());
    assert.deepEqual(useStore.getState().openTeleporters, active);
    assert.equal(readPersistedSave(), saved);
});
