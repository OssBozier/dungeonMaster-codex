import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getChampionById } from '../src/data/champions.js';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { preloadGameDbData, preloadGameDbWeaponAttacksData } from '../src/data/gameDbData.js';
import { createEmptyChampionXP } from '../src/data/skillProgression.js';
import { getWeaponAttackOptions } from '../src/data/weaponAttacks.js';
import { creatureFrightenedUntil } from '../src/engine/systems/storeCreatureRuntime.js';
import type { CreatureInstance } from '../src/types/game.js';

test('ST 1.2 offers War Cry as empty-hand action 8 with Parry skill 7', async () => {
    await preloadGameDbWeaponAttacksData();
    const unarmed = getWeaponAttackOptions(undefined);
    assert.deepEqual(unarmed.map(option => option.enumName), ['Punch', 'Kick', 'War Cry']);
    assert.equal(unarmed[2].attackType, 8);
    assert.equal(unarmed[2].attack.skillNumber, 7);
    assert.equal(unarmed[2].attack.experienceForAttacking, 7);
});

test('War Cry awards Parry every time and Influence once per group, preserving both level-ups', async t => {
    await Promise.all([preloadDungeonData(), preloadGameDbData()]);
    const { useStore } = await import('../src/engine/store.js');
    const snapshot = useStore.getState();
    const originalAudio = Object.getOwnPropertyDescriptor(globalThis, 'Audio');
    Object.assign(globalThis, { Audio: class { play() { return Promise.resolve(); } } });
    t.after(() => {
        useStore.setState(snapshot, true);
        creatureFrightenedUntil.delete('cry-left');
        creatureFrightenedUntil.delete('cry-right');
        if (originalAudio) Object.defineProperty(globalThis, 'Audio', originalAudio);
        else Reflect.deleteProperty(globalThis, 'Audio');
    });
    const hero = getChampionById(16);
    assert.ok(hero);
    const id = hero.id;
    useStore.getState().addToParty(hero, 'reincarnate');
    const base = useStore.getState();
    const front: CreatureInstance = {
        id: 'cry-left', groupId: 'cry-group', typeId: 5, mapIndex: 0, x: 1, y: 4,
        currentHP: 20, alive: true, cell: 'frontLeft',
    };
    const group: CreatureInstance[] = [front, { ...front, id: 'cry-right', cell: 'frontRight' }];
    // At 50 ticks since the last attack, neither threat multiplier applies.
    const cry = (creatures: CreatureInstance[], roll: number, priest = 0, fighter = 0) => {
        const random = t.mock.method(Math, 'random', () => roll);
        useStore.setState({
            ...base,
            level: 0, position: [3, 1], direction: 'SOUTH', creatures,
            elapsedGameTimeTicks: 200, lastCreatureAttackGameTick: 150,
            championEquipment: { [id]: {} },
            championXP: { [id]: { ...createEmptyChampionXP(), priest, fighter } },
        }, true);
        useStore.getState().attackFront(id, 8);
        random.mock.restore();
        const state = useStore.getState();
        const xp = state.championXP[id];
        assert.equal(xp.parry, 7);
        assert.equal(xp.fighter, fighter + 7);
        assert.equal(xp.priest, priest + xp.influence);
        return { xp, champion: state.party[0] };
    };

    assert.equal(cry([], 0).xp.influence, 0);
    assert.equal(cry(group, 0).xp.influence, 6);
    assert.equal(cry([{ ...front, typeId: 4 }], 0.99).xp.influence, 6);
    assert.equal(creatureFrightenedUntil.has('cry-left'), false);
    // Type 5 resists at 3. War Cry's 3 plus one untrained Influence level
    // permits a roll of 3, and the entire group flees for one award.
    const success = cry(group, 0.99, 490);
    assert.equal(success.xp.influence, 12);
    assert.ok(creatureFrightenedUntil.has('cry-left'));
    assert.ok(creatureFrightenedUntil.has('cry-right'));
    assert.ok(success.champion.mana > base.party[0].mana);
    const both = cry(group, 0.99, 490, 495);
    assert.ok(both.champion.mana > base.party[0].mana);
    assert.ok(both.champion.strength > base.party[0].strength);
});
