import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData } from '../src/data/gameDbData.js';
import { getChampions } from '../src/data/champions.js';
import { getGameMap } from '../src/data/mapLoader.js';
import { ORIGINAL_TIMER_TICK_SECONDS } from '../src/engine/time.js';
import { buildPersistedSaveData, hydratePersistedGameState } from '../src/engine/systems/persistence.js';
import { isTrickWallPassable } from '../src/engine/systems/trickWallState.js';

type Store = typeof import('../src/engine/store.js').useStore;

async function trial(run: (store: Store, tick: () => void) => void) {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/store.js');
    const before = useStore.getState();
    const original = { Audio: globalThis.Audio, window: globalThis.window };
    class SilentAudio {
        play() { return Promise.resolve(); }
        pause() {}
        cloneNode() { return new SilentAudio(); }
    }
    try {
        Object.assign(globalThis, { Audio: SilentAudio, window: globalThis });
        before.enterDungeon();
        useStore.getState().addToParty(getChampions().find(c => c.name === 'IAIDO')!);
        let now = Date.now();
        run(useStore, () => {
            now += ORIGINAL_TIMER_TICK_SECONDS * 1000;
            useStore.getState().tickFrame(ORIGINAL_TIMER_TICK_SECONDS, now);
        });
    } finally {
        useStore.setState(before, true);
        Object.assign(globalThis, original);
    }
}

function save(state: ReturnType<Store['getState']>) {
    return buildPersistedSaveData(state, {
        creatureTimers: new Map(), creatureAttackWindows: new Map(), creatureConfusedUntil: new Map(),
        creatureFluxcageUntil: new Map(), creatureFrightenedUntil: new Map(), creatureLastSeenPartyPos: new Map(),
    });
}

test('ST plate 252 transfers the potion and the chest with their separate cells', () =>
    trial(({ getState: get }, tick) => {
        get().goToLevel(8, [10, 9], 'SOUTH');
        get().moveForward();
        tick();
        const moved = get().floorItems.filter(i => i.mapIndex === 8 && i.x === 9 && i.y === 7);
        assert.deepEqual(moved.map(i => [i.id, i.tilePos]), [
            ['8_28_0_Potion_12', 'South'], ['8_28_0_Container_5', 'West'],
        ]);
        assert.equal(moved[1].containerContents?.[0].rawName, 'Green Gem');
        tick();
        assert.equal(get().openDoors.has('8,8,9'), false);
    }));

test('ST Solid Key releases four Giant Wasps and opens the passage on map 10', () =>
    trial(({ getState: get, setState: set }, tick) => {
        get().goToLevel(10, [6, 0], 'NORTH');
        set({ championInventories: { 14: [{
            id: 'key', category: 'Misc', rawName: 'Solid Key', typeId: 11,
            mapIndex: 10, x: 0, y: 6, tilePos: 'North',
        }] } });
        assert.ok(get().useItemOnFrontWall(14, 'key', 'inventory'));
        assert.equal(get().championInventories[14].length, 0);
        assert.deepEqual(get().pendingSensorEvents.map(e => e.sensorIndex), [204, 205, 206, 207, 208]);
        tick();
        assert.ok(get().openWalls.has('10,6,12'));
        for (const [id, x, y] of [
            ['10_0_11_55', 0, 9], ['10_2_11_53', 9, 3],
            ['10_1_12_39', 3, 1], ['10_3_12_26', 11, 6],
        ] as const) {
            const wasp = get().creatures.find(c => c.id === id);
            assert.deepEqual([wasp?.typeId, wasp?.x, wasp?.y], [17, x, y]);
        }
    }));

test('ST switch 115 toggles a wall that starts open and survives current and legacy saves', () =>
    trial(({ getState: get }, tick) => {
        get().goToLevel(11, [6, 21], 'SOUTH');
        const key = '11,9,24';
        assert.ok(get().openWalls.has(key));
        for (const open of [false, true]) {
            get().activateWallSensor(11, 21, 7, 115);
            tick();
            const saved = save(get());
            assert.equal(get().openWalls.has(key), open);
            assert.equal(hydratePersistedGameState(saved).openWalls.has(key), open);
            const old = { ...saved, openWallsIncludeDefaults: undefined, openWalls: open ? [] : [key] };
            assert.equal(hydratePersistedGameState(old).openWalls.has(key), open);
        }
    }));

test('ST incomplete staff leaves the coin in place and both passages open', () =>
    trial(({ getState: get, setState: set }, tick) => {
        get().goToLevel(13, [6, 24], 'SOUTH');
        set({ championEquipment: { 14: { rightHand: {
            id: 'staff', category: 'Weapon', rawName: 'The Firestaff', typeId: 7,
            mapIndex: 13, x: 24, y: 6, tilePos: 'North',
        } } } });
        get().moveForward();
        tick();
        tick();
        const coin = get().floorItems.find(i => i.id === '13_23_1_Misc_176');
        assert.deepEqual([coin?.mapIndex, coin?.x, coin?.y], [13, 23, 1]);
        assert.ok(get().openWalls.has('12,9,3') && get().openWalls.has('12,8,8'));
    }));

test('ST completed staff moves a coin between levels and closes both passages one tick later', () =>
    trial(({ getState: get, setState: set }, tick) => {
        get().goToLevel(12, [16, 9], 'EAST');
        get().goToLevel(13, [6, 24], 'SOUTH');
        set({ championEquipment: { 14: { rightHand: {
            id: 'staff', category: 'Weapon', rawName: 'The Firestaff (Complete)', typeId: 45,
            mapIndex: 13, x: 24, y: 6, tilePos: 'North',
        } } } });
        get().moveForward();
        tick();
        const coin = get().floorItems.find(i => i.id === '13_23_1_Misc_176');
        assert.deepEqual([coin?.mapIndex, coin?.x, coin?.y], [12, 5, 9]);
        assert.deepEqual(get().pendingSensorEvents.map(e => e.sensorIndex), [433, 432]);
        for (const open of [true, false]) {
            const saved = save(get());
            const old = { ...saved, openWallsIncludeDefaults: undefined, openWalls: [] };
            for (const state of [get(), hydratePersistedGameState(saved), hydratePersistedGameState(old)]) {
                for (const [x, y] of [[3, 9], [8, 8]]) {
                    assert.equal(isTrickWallPassable(getGameMap(12).tiles[y][x], 12, y, x, state.openWalls), open);
                }
            }
            if (open) tick();
        }
    }));
