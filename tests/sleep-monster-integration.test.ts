import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { getChampionById } from '../src/data/champions.js';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData } from '../src/data/gameDbData.js';
import { creatureTimers, resetExternalCreatureRuntimeState } from '../src/engine/systems/storeCreatureRuntime.js';
import { createGameplayClock } from '../src/engine/time.js';
import type { FloorItem } from '../src/types/game.js';
import * as sounds from '../src/engine/sounds.js';

const monsterId = 'sleep-probe';
const startingHp = 70;
// Longer than one render frame but shorter than one sleeping game tick.
const dueIn = 0.12;

async function sleepingParty(t: TestContext, { typeId = 10, y = 4, moveIn = 999, roll = 0.4 } = {}) {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/gameplayStore.js');
    const snapshot = useStore.getState();
    const originalAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
    class AudioStub {
        play() { return Promise.resolve(); }
        pause() { return undefined; }
        cloneNode() { return new AudioStub(); }
    }
    Object.assign(globalThis, { Audio: AudioStub });
    t.after(() => {
        useStore.setState(snapshot, true);
        resetExternalCreatureRuntimeState();
        if (originalAudio) Object.defineProperty(globalThis, 'Audio', originalAudio);
        else Reflect.deleteProperty(globalThis, 'Audio');
    });

    useStore.getState().enterDungeon();
    const champion = getChampionById(1);
    assert.ok(champion);
    useStore.getState().addToParty(champion);
    // The Hall of Champions starts the party at (1, 3), facing south.
    useStore.setState({
        championVitals: { 1: { ...useStore.getState().championVitals[1], hp: startingHp } },
        creatures: [{ id: monsterId, typeId, mapIndex: 0, x: 1, y, currentHP: 100, alive: true, cell: 'center' }],
    });
    creatureTimers.set(monsterId, { mt: moveIn, at: dueIn });
    t.mock.method(Math, 'random', () => roll);
    useStore.getState().sleep();
    assert.equal(useStore.getState().sleeping, true);
    return useStore;
}

test('the map 5 boulder keeps cycling on delayed teleporters while the party sleeps', async (t) => {
    // The pressure plate also moves a door. Keep this test's stub out of the
    // shared looping audio pool when Node runs the suite in a single process.
    t.mock.method(sounds, 'playDoorMotion', () => {});
    const store = await sleepingParty(t);
    const state = store.getState;
    state().goToLevel(5, [8, 21], 'EAST');
    store.setState({
        sleeping: false, creatures: [], movementCooldown: 0, pendingSensorEvents: [],
        position: [8, 21], direction: 'EAST', gamePhase: 'exploration',
    });
    const rock = state().floorItems.find(item => item.mapIndex === 5 && item.x === 19 && item.y === 6);
    assert.ok(rock);
    state().moveForward();
    assert.equal(state().pendingSensorEvents[0]?.sensorIndex, 400);
    state().sleep();
    for (let tick = 1; tick <= 10; tick++) {
        state().tickGameplayFrame(1 / 60, Date.now());
        const item: FloorItem | undefined = state().floorItems.find(entry => entry.id === rock.id);
        assert.equal(state().sleeping, true);
        assert.equal(item?.y, Math.floor((tick - 1) / 3) % 2 === 0 ? 5 : 4, 'boulder tick ' + tick);
        assert.equal(state().openTeleporters.has('5,4,21'), tick >= 7 && tick < 10);
        assert.equal(state().openTeleporters.has('5,6,21'), tick >= 7 && tick < 10);
    }
});

test('a monster closes to melee range during sleep without waking the party by moving', async (t) => {
    const store = await sleepingParty(t, { y: 5, moveIn: dueIn });
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    const state = store.getState();
    assert.equal(state.creatures[0].y, 4);
    assert.equal(state.lastMonsterAttackDebug, null);
    assert.equal(state.sleeping, true);
});

test('a distant group on a loaded map can move while the local monster is frozen', async (t) => {
    const store = await sleepingParty(t);
    const local = store.getState().creatures[0];
    const distant = { ...local, id: 'other-level', mapIndex: 1, x: 0, y: 5 };
    creatureTimers.set(distant.id, { mt: dueIn, at: 2 });
    store.setState({ creatures: [local, distant], hydratedLevels: new Set([0, 1]), freezeLifeRemainingTicks: 2 });
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    const after = store.getState();
    assert.equal(after.sleeping, true);
    assert.equal(after.lastMonsterAttackDebug, null);
    assert.deepEqual(after.creatures, [local, { ...distant, x: 1 }]);
    assert.equal(creatureTimers.get(distant.id)?.at, 2);
});

test('an action due on the last Freeze Life tick retries four ticks later', async (t) => {
    const store = await sleepingParty(t, { y: 5, moveIn: dueIn });
    store.setState({ freezeLifeRemainingTicks: 1 });
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    const state = store.getState();
    assert.equal(state.freezeLifeRemainingTicks, 0);
    assert.equal(state.creatures[0].y, 5);
    assert.deepEqual(creatureTimers.get(monsterId), { mt: 4 / 6, at: 4 / 6 });
    assert.equal(state.sleeping, true);
    for (let tick = 1; tick <= 3; tick++) {
        state.tickGameplayFrame(1 / 60, Date.now());
        assert.equal(store.getState().creatures[0].y, 5);
    }
    state.tickGameplayFrame(1 / 60, Date.now());
    assert.equal(store.getState().creatures[0].y, 4);
});

test('a later attack keeps its scheduled tick when Freeze Life expires before it is due', async (t) => {
    const store = await sleepingParty(t);
    creatureTimers.set(monsterId, { mt: 999, at: 6 / 6 });
    store.setState({ freezeLifeRemainingTicks: 3 });
    for (let tick = 1; tick < 6; tick++) {
        store.getState().tickGameplayFrame(1 / 60, Date.now());
        assert.equal(store.getState().sleeping, true);
    }
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    assert.equal(store.getState().sleeping, false);
});

test('a melee attempt wakes the party before the hit check even when it misses', async (t) => {
    const store = await sleepingParty(t, { roll: 0.9 });
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    const state = store.getState();
    assert.equal(state.sleeping, false);
    assert.equal(state.lastMonsterAttackDebug?.attackMode, 'melee');
    assert.equal(state.lastMonsterAttackDebug.quickness, 24); // Sleeping would halve Halk's quickness.
    assert.equal(state.lastMonsterAttackDebug.rolledAttack, 0);
    assert.equal(state.lastMonsterAttackDebug.finalDamage, 0);
    assert.equal(state.championVitals[1].hp, startingHp);
});

test('a melee hit damages the champion and cancels remaining sleep ticks in the same render', async (t) => {
    const store = await sleepingParty(t);
    const before = store.getState();
    const frame = createGameplayClock(store.getState, before.tickGameplayFrame);
    frame(0.1, Date.now());
    const state = store.getState();
    assert.equal(state.sleeping, false);
    assert.equal(state.elapsedGameTimeTicks, before.elapsedGameTimeTicks + 1);
    assert.equal(state.lastMonsterAttackDebug?.attackMode, 'melee');
    assert.ok(state.lastMonsterAttackDebug.finalDamage > 0);
    assert.equal(state.championVitals[1].hp, startingHp - state.lastMonsterAttackDebug.finalDamage);
});

test('a demon launches a fireball during sleep without advancing it or waking the party', async (t) => {
    const store = await sleepingParty(t, { typeId: 22, y: 5 });
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    const state = store.getState();
    assert.equal(state.projectiles.length, 1);
    assert.equal(state.projectiles[0].y, 5);
    assert.equal(state.projectiles[0].effect, 'fireball');
    assert.equal(state.projectiles[0].launchedBy, 'creature');
    assert.equal(state.projectiles[0].sourceCreatureId, monsterId);
    assert.equal(state.sleeping, true);
    assert.equal(state.championVitals[1].hp, startingHp);
});

test('a fully rested party can sleep through recovery ticks until explicitly woken', async (t) => {
    const store = await sleepingParty(t);
    const state = store.getState;
    state().wakeUp();
    const champion = state().party[0];
    const full = {
        ...state().championVitals[champion.id],
        hp: champion.health, stamina: champion.stamina, mana: champion.mana,
        food: 1000, water: 1000,
    };
    store.setState({
        championVitals: { [champion.id]: full },
        creatures: [], elapsedGameTimeTicks: 0, lastSurvivalEffectGameTick: 0,
    });
    state().sleep();
    assert.equal(state().sleeping, true);
    for (let i = 0; i < 32; i++) state().tickGameplayFrame(1 / 60, Date.now());
    assert.equal(state().elapsedGameTimeTicks, 32);
    assert.equal(state().sleeping, true);
    assert.equal(state().championVitals[champion.id].food, 996);
    assert.equal(state().championVitals[champion.id].water, 998);
    state().wakeUp();
    assert.equal(state().sleeping, false);
});

test('freeze during sleep holds a pending monster attack until unfreeze', async (t) => {
    const store = await sleepingParty(t);
    store.getState().togglePause();
    const before = store.getState();
    assert.equal(before.paused, true);
    assert.equal(before.sleeping, true);
    before.tickGameplayFrame(1 / 60, Date.now());
    before.wakeUp();
    before.sleep();
    assert.equal(store.getState(), before);
    assert.deepEqual(creatureTimers.get(monsterId), { mt: 999, at: dueIn });
    before.togglePause();
    assert.equal(store.getState().paused, false);
    assert.equal(store.getState().sleeping, true);
    store.getState().tickGameplayFrame(1 / 60, Date.now());
    assert.equal(store.getState().sleeping, false);
    assert.equal(store.getState().lastMonsterAttackDebug?.attackMode, 'melee');
});

test('an airborne fireball reaches the party during Freeze Life and cancels the remaining sleep steps', async (t) => {
    const store = await sleepingParty(t, { typeId: 22, y: 5 });
    const now = Date.now();
    const tick = () => store.getState().tickGameplayFrame(1 / 60, now);
    tick(); // launch at y=5
    store.setState({ freezeLifeRemainingTicks: 10 });
    for (const y of [4, 4, 3]) {
        tick();
        const state = store.getState();
        assert.equal(state.projectiles[0]?.y, y);
        assert.equal(state.sleeping, true);
        assert.equal(state.championVitals[1].hp, startingHp);
    }
    const before = store.getState();
    createGameplayClock(store.getState, before.tickGameplayFrame)(0.1, now);
    const after = store.getState();
    assert.equal(after.elapsedGameTimeTicks, before.elapsedGameTimeTicks + 1);
    assert.equal(after.projectiles.length, 0);
    assert.equal(after.sleeping, false);
    assert.ok(after.championVitals[1].hp < startingHp);
    assert.equal(after.freezeLifeRemainingTicks, 6);
});

test('a sleeping party can die from a wall launcher on its own tile before the next render', async (t) => {
    const store = await sleepingParty(t);
    const now = Date.now();
    store.setState({
        creatures: [],
        championVitals: { 1: { ...store.getState().championVitals[1], hp: 1 } },
        projectiles: [{
            id: 'launcher', level: 0, x: 1, y: 3, direction: 'NORTH',
            effect: 'physical', launchedBy: 'wall', damage: [100, 100],
            remainingRange: 100, remainingAttack: 100, nextMoveAt: now + 300,
        }],
    });
    store.getState().tickGameplayFrame(1 / 60, now);
    const after = store.getState();
    assert.equal(after.gamePhase, 'game_over');
    assert.equal(after.sleeping, false);
    assert.equal(after.party.length, 0);
    assert.equal(after.projectiles.length, 0);
});

test('a poison cloud pulses on the following game tick without waking a sleeping party', async (t) => {
    const store = await sleepingParty(t);
    const now = Date.now();
    store.setState({
        creatures: [],
        projectiles: [{
            id: 'cloud', level: 0, x: 1, y: 3, direction: 'NORTH',
            effect: 'poison_cloud', launchedBy: 'wall', damage: [1, 80],
            remainingRange: 80, remainingAttack: 100, nextMoveAt: now,
        }],
    });
    store.getState().tickGameplayFrame(1 / 60, now);
    const first = store.getState();
    assert.equal(first.sleeping, true);
    assert.equal(first.championVitals[1].hp, startingHp);
    assert.equal(first.activePoisonClouds[0]?.remainingAttack, 80);
    first.tickGameplayFrame(1 / 60, now);
    const second = store.getState();
    assert.equal(second.sleeping, true);
    assert.ok(second.championVitals[1].hp < startingHp);
    assert.equal(second.activePoisonClouds[0]?.remainingAttack, 77);
});
