import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { getChampionById } from '../src/data/champions.js';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData } from '../src/data/gameDbData.js';
import { ORIGINAL_TIMER_TICK_SECONDS } from '../src/engine/time.js';
import { resetExternalCreatureRuntimeState } from '../src/engine/systems/storeCreatureRuntime.js';
import * as sounds from '../src/engine/sounds.js';

async function iaidoThrow(t: TestContext) {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/gameplayStore.js');
    const state = useStore.getState;
    const snapshot = state();
    t.after(() => {
        useStore.setState(snapshot, true);
        resetExternalCreatureRuntimeState();
    });
    t.mock.method(sounds, 'playFallingItem', () => {});
    state().enterDungeon();
    const champion = getChampionById(14);
    assert.ok(champion);
    state().addToParty(champion);
    const sword = state().championEquipment[14].rightHand;
    assert.equal(sword?.rawName, 'Samurai Sword');
    assert.ok(sword);
    useStore.setState({
        level: 0, position: [9, 6], direction: 'EAST', creatures: [],
        // Iaido just walked down the corridor. No long-rest bonus yet.
        elapsedGameTimeTicks: 230, lastPartyMoveGameTick: 220, lastSurvivalEffectGameTick: 192,
        championVitals: { 14: { ...state().championVitals[14], stamina: 644 } },
    });
    // Hatari replay.py, throw_sword. These are one possible pair of rolls
    // for the observed launch, not a recording of the Atari random seed.
    const rolls = [6 / 16, 7 / 16];
    t.mock.method(Math, 'random', () => rolls.shift() ?? 0.5);
    assert.ok(state().throwCarriedItem(14, sword.id, 'rightHand'));
    assert.equal(state().championEquipment[14].rightHand, undefined);
    assert.equal(state().championVitals[14].stamina, 630);
    assert.equal(state().championCombat[14].cooldown, 4 * ORIGINAL_TIMER_TICK_SECONDS);
    const launch = state().projectiles[0];
    assert.deepEqual([launch.remainingRange, launch.remainingAttack, launch.stepDecay], [104, 40, 10]);
    return { state, drops: () => state().floorItems.filter(item => item.id === sword.id) };
}

test('ST 1.2 sword crosses into sleep in flight, spends energy and drops exactly once', async (t) => {
    const { state, drops } = await iaidoThrow(t);
    const now = Date.now();
    // One normal game tick before putting Iaido to sleep. Extra render
    // calls at the same tick must not move the projectile.
    state().tickGameplayFrame(ORIGINAL_TIMER_TICK_SECONDS, now);
    state().tickGameplayFrame(0, now + 1000);
    assert.equal(state().elapsedGameTimeTicks, 231);
    assert.equal(state().projectiles[0]?.x, 7);
    assert.equal(state().projectiles[0]?.remainingRange, 104);
    state().sleep();
    for (let tick = 232; tick <= 254; tick++) {
        state().tickGameplayFrame(1 / 60, now + 1000);
        assert.equal(state().elapsedGameTimeTicks, tick);
        assert.equal(state().sleeping, true);
        assert.equal(state().championVitals[14].hp, 48);
        assert.equal(state().championVitals[14].stamina, tick < 240 ? 630 : 646);
        if (tick <= 242) {
            const shot = state().projectiles[0];
            assert.equal(shot?.remainingRange, 104 - 10 * (tick - 232));
            assert.equal(shot?.remainingAttack, Math.max(0, 40 - 10 * (tick - 232)));
            assert.equal(drops().length, 0);
        } else {
            assert.equal(state().projectiles.length, 0);
            assert.equal(drops().length, 1);
            assert.deepEqual([drops()[0].mapIndex, drops()[0].x, drops()[0].y], [0, 12, 9]);
        }
    }
});

test('waking during a sword throw preserves its remaining flight after attack reaches zero', async (t) => {
    const { state, drops } = await iaidoThrow(t);
    const now = Date.now();
    state().sleep();
    for (let i = 0; i < 6; i++) state().tickGameplayFrame(1 / 60, now);
    assert.equal(state().projectiles[0]?.remainingAttack, 0);
    state().wakeUp();
    for (let i = 0; i < 4; i++) state().tickGameplayFrame(ORIGINAL_TIMER_TICK_SECONDS, now);
    assert.ok(state().projectiles[0]);
    assert.equal(drops().length, 0);
    for (let i = 0; i < 6; i++) state().tickGameplayFrame(ORIGINAL_TIMER_TICK_SECONDS, now);
    assert.equal(state().projectiles.length, 0);
    assert.equal(drops().length, 1);
    assert.equal(state().sleeping, false);
});
