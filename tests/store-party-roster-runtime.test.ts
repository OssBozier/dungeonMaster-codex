import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Champion } from '../src/types/champion.js';
import type { ChampionEquipment, FloorItem } from '../src/types/game.js';
import { getChampionById } from '../src/data/champions.js';
import { preloadDungeonBootstrapData } from '../src/data/dungeonData.js';
import { createEmptyChampionTemporaryXP, createEmptyChampionXP } from '../src/data/skillProgression.js';
import { buildInitialChampionXP, createChampionCurrentStats } from '../src/engine/systems/championState.js';
import { createReincarnatedChampion } from '../src/engine/systems/resurrection.js';
import { createChampionVitals } from '../src/engine/systems/storeChampionRuntime.js';
import {
    buildAddToPartyPatch,
    buildRemoveFromPartyPatch,
} from '../src/engine/systems/storePartyRosterRuntime.js';

function createChampion(id: number, overrides: Partial<Champion> = {}): Champion {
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
        ...overrides,
    };
}

function createItem(id: string, overrides: Partial<FloorItem> = {}): FloorItem {
    return {
        id,
        category: 'Weapon',
        typeId: 1,
        mapIndex: 0,
        x: 0,
        y: 0,
        tilePos: 'North',
        ...overrides,
    };
}

test('buildAddToPartyPatch initializes missing roster state for a recruited champion', () => {
    const champion = createChampion(3);
    const starterEquipment = {
        rightHand: createItem('torch', { category: 'Weapon', typeId: 2 }),
    } as ChampionEquipment;
    const starterInventory = [createItem('apple')];
    const state = {
        party: [] as Champion[],
        championInventories: {},
        championEquipment: {},
        championVitals: {},
        championXP: {},
        championTemporaryXP: {},
        championCombat: {},
        torchBurnStart: {},
    };

    const patch = buildAddToPartyPatch(state, champion, 'resurrect', {
        maxPartySize: 4,
        createReincarnatedChampion: (entry) => entry,
        getChampionStarterLoadout: () => ({
            equipment: starterEquipment,
            inventory: starterInventory,
        }),
        seedTorchBurnStartFromEquipment: (_equipment, currentTorchBurnStart) => ({
            ...currentTorchBurnStart,
            torch: 123,
        }),
        createChampionVitals: (entry, hp, stamina, mana) => ({
            championId: entry.id,
            hp,
            stamina,
            mana,
        }),
        createEmptyChampionXP: () => ({ mode: 'empty' }),
        buildInitialChampionXP: (entry) => ({ mode: 'initial', championId: entry.id }),
        createEmptyChampionTemporaryXP: () => ({ temporary: true }),
        createChampionCombatState: (cooldownSec) => ({ cooldown: cooldownSec }),
    });

    assert.deepEqual(patch, {
        party: [champion],
        gateOpen: false,
        championInventories: { 3: starterInventory },
        championEquipment: { 3: starterEquipment },
        championVitals: {
            3: {
                championId: 3,
                hp: 100,
                stamina: 80,
                mana: 20,
            },
        },
        championXP: { 3: { mode: 'initial', championId: 3 } },
        championTemporaryXP: { 3: { temporary: true } },
        championCombat: { 3: { cooldown: 0 } },
        torchBurnStart: { torch: 123 },
    });
});

test('Stamm keeps his pools on reincarnation and cannot retain cached Fighter XP from legacy saves', async () => {
    await preloadDungeonBootstrapData();
    const stamm = getChampionById(16);
    assert.ok(stamm);
    assert.equal(stamm.name, 'STAMM');
    const state = {
        party: [] as Champion[],
        championInventories: {},
        championEquipment: {},
        championVitals: {},
        championXP: {},
        championTemporaryXP: {},
        championCombat: {},
        torchBurnStart: {},
    };
    const deps = {
        maxPartySize: 4,
        createReincarnatedChampion: (entry: Champion) => createReincarnatedChampion(entry, () => 0),
        getChampionStarterLoadout: () => ({ equipment: {}, inventory: [createItem('axe')] }),
        seedTorchBurnStartFromEquipment: (_equipment: ChampionEquipment, current: Record<string, number>) => current,
        createChampionVitals,
        createEmptyChampionXP,
        buildInitialChampionXP,
        createEmptyChampionTemporaryXP,
        createChampionCombatState: () => ({}),
    };
    const mirror = { ...state, activeMirrorChampionId: stamm.id };
    const original = buildAddToPartyPatch(mirror, stamm, 'resurrect', deps);
    const fresh = buildAddToPartyPatch(mirror, stamm, 'reincarnate', deps);
    assert.ok(original && fresh);
    for (const choice of [original, fresh]) {
        assert.equal(choice.activeMirrorChampionId, null);
        assert.equal(choice.gamePhase, 'exploration');
    }
    assert.equal(original.championXP[16].fighter, 4000);
    assert.deepEqual(fresh.championXP[16], createEmptyChampionXP());
    const { hp, stamina, mana, currentStats } = fresh.championVitals[16];
    assert.deepEqual([hp, stamina, mana], [75, 800, 0]);
    assert.equal(currentStats.luck, stamm.luck + 12);
    assert.deepEqual(currentStats, createChampionCurrentStats(fresh.party[0]));

    const dismissed = {
        ...original,
        party: [],
        championVitals: { 16: { ...original.championVitals[16], hp: 51 } },
        championTemporaryXP: { 16: { ...createEmptyChampionTemporaryXP(), swing: 50, fighter: 50 } },
    };
    const next = buildAddToPartyPatch(dismissed, stamm, 'reincarnate', deps);
    assert.ok(next);
    assert.deepEqual(next.championXP[16], createEmptyChampionXP());
    assert.deepEqual(next.championTemporaryXP[16], createEmptyChampionTemporaryXP());
    assert.deepEqual(next.championVitals[16], { ...dismissed.championVitals[16], currentStats });
    assert.equal(next.championInventories, dismissed.championInventories);
    assert.equal(next.championEquipment, dismissed.championEquipment);
    assert.equal(dismissed.championXP[16].fighter, 4000);
    assert.equal(dismissed.championTemporaryXP[16].swing, 50);
});

test('buildAddToPartyPatch returns null for duplicate or full-party recruits', () => {
    const champion = createChampion(1);
    const baseState = {
        party: [champion],
        championInventories: {},
        championEquipment: {},
        championVitals: {},
        championXP: {},
        championTemporaryXP: {},
        championCombat: {},
        torchBurnStart: {},
    };
    const deps = {
        maxPartySize: 4,
        createReincarnatedChampion: (entry: Champion) => entry,
        getChampionStarterLoadout: () => ({
            equipment: {} as ChampionEquipment,
            inventory: [] as FloorItem[],
        }),
        seedTorchBurnStartFromEquipment: (_equipment: ChampionEquipment, currentTorchBurnStart: Record<string, number>) =>
            currentTorchBurnStart,
        createChampionVitals: () => ({}),
        createEmptyChampionXP: () => ({}),
        buildInitialChampionXP: () => ({}),
        createEmptyChampionTemporaryXP: () => ({}),
        createChampionCombatState: () => ({}),
    };

    assert.equal(buildAddToPartyPatch(baseState, champion, 'resurrect', deps), null);
    const fallen = { ...baseState, deadChampions: { 2: createChampion(2) } };
    assert.equal(buildAddToPartyPatch(fallen, createChampion(2), 'reincarnate', deps), null);
    const fourRecruited = { ...fallen, party: [champion, createChampion(3), createChampion(4)] };
    assert.equal(buildAddToPartyPatch(fourRecruited, createChampion(5), 'resurrect', deps), null);
    const otherMirror = { ...baseState, activeMirrorChampionId: 3 };
    assert.equal(buildAddToPartyPatch(otherMirror, createChampion(2), 'resurrect', deps), null);
    assert.equal(
        buildAddToPartyPatch(
            { ...baseState, party: [createChampion(1), createChampion(2), createChampion(3), createChampion(4)] },
            createChampion(5),
            'resurrect',
            deps,
        ),
        null,
    );
});

for (const level of [0, 2]) {
    test(`dismissal on level ${level} cannot undo recruitment, move equipment or drop items`, () => {
        const state = {
            level,
            position: [6, 7] as [number, number],
            party: [createChampion(1), createChampion(2)],
            floorItems: [createItem('floor')],
            championInventories: { 2: [createItem('apple')] },
            championEquipment: { 2: { leftHand: createItem('dagger') } },
        };
        const before = structuredClone(state);
        assert.equal(buildRemoveFromPartyPatch(state, 2), state);
        assert.deepEqual(state, before);
    });
}
