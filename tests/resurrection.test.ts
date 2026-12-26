import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Champion } from '../src/types/champion.js';
import type { FloorItem } from '../src/types/game.js';
import { preloadDungeonMapData } from '../src/data/dungeonData.js';
import { getGameMap } from '../src/data/mapLoader.js';
import { preloadOriginalWallOverlayMapData } from '../src/data/originalWallOverlayData.js';
import {
    buildViAltarResurrectionPatch,
    createReincarnatedChampion,
    createViAltarRevivedChampion,
    isAltarWallFace,
    isAltarTile,
} from '../src/engine/systems/resurrection.js';

function createChampion(id: number, name: string): Champion {
    return {
        id,
        name,
        title: 'The Test',
        gender: 'F',
        class: 'Wizard',
        health: 96,
        stamina: 84,
        mana: 52,
        luck: 11,
        strength: 60,
        dexterity: 58,
        wisdom: 72,
        vitality: 63,
        antiMagic: 47,
        antiFire: 49,
        skills: {
            fighter: [2, 1, 0, 0],
            ninja: [3, 2, 1, 0],
            priest: [4, 3, 2, 1],
            wizard: [5, 4, 3, 2],
        },
        color: '#abc',
        equipment: [],
        portrait: 'portrait.png',
    };
}

function createBonesItem(id: string, championId: number): FloorItem {
    return {
        id,
        category: 'Misc',
        typeId: 5,
        rawName: 'Bones',
        mapIndex: 0,
        x: 0,
        y: 0,
        tilePos: 'North',
        championId,
    };
}

test('Atari ST 1.2 reincarnation preserves pools, clears skills and adds twelve points including luck', () => {
    const champion = createChampion(1, 'Tiggy');
    const original = structuredClone(champion);
    const sequence = [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4];
    let index = 0;

    const result = createReincarnatedChampion(champion, (max) => {
        assert.equal(max, 7);
        return sequence[index++];
    });

    assert.equal(index, 12);
    assert.deepEqual(champion, original);
    assert.deepEqual(result, {
        ...original,
        luck: 13,
        strength: 62,
        dexterity: 60,
        wisdom: 74,
        vitality: 65,
        antiMagic: 48,
        antiFire: 50,
        skills: {
            fighter: [0, 0, 0, 0],
            ninja: [0, 0, 0, 0],
            priest: [0, 0, 0, 0],
            wizard: [0, 0, 0, 0],
        },
    });
});

test('createViAltarRevivedChampion applies the altar health reduction floor', () => {
    const champion = createChampion(2, 'Halk');
    assert.equal(createViAltarRevivedChampion(champion).health, 94);
    assert.equal(createViAltarRevivedChampion({ ...champion, health: 20 }).health, 25);
});

test('level 2 vi altar is detected from the actual wall overlay, not the nearby inscription', async () => {
    await Promise.all([preloadDungeonMapData(2), preloadOriginalWallOverlayMapData(2)]);
    const map = getGameMap(2);
    const getTile = (level: number, x: number, y: number) =>
        getGameMap(level).tiles[y]?.[x];

    assert.equal(isAltarWallFace(2, 28, 30, 'West', getTile), true);
    assert.equal(isAltarWallFace(2, 28, 29, 'West', getTile), false);
    assert.equal(isAltarTile(2, 27, 30, getTile), true);
    assert.equal(isAltarTile(2, 27, 29, getTile), false);
    assert.equal(map.tiles[30]?.[27]?.globalX, 32);
    assert.equal(map.tiles[30]?.[27]?.globalY, 40);
});

test('buildViAltarResurrectionPatch revives the champion and consumes carried bones', () => {
    const deadChampion = createChampion(3, 'Syra');
    const bones = createBonesItem('bones-1', deadChampion.id);

    const result = buildViAltarResurrectionPatch(
        {
            party: [],
            championVitals: {},
            championInventories: { 9: [bones] },
            championEquipment: {},
            floorItems: [createBonesItem('bones-floor', 99)],
            deadChampions: { [deadChampion.id]: deadChampion },
        },
        deadChampion.id,
        bones.id,
        9,
        {
            createChampionVitals: (champion, hp, stamina, mana, food, water) => ({
                championId: champion.id,
                hp,
                stamina,
                mana,
                food,
                water,
            }),
            maxFood: 2048,
            maxWater: 2048,
        },
    );

    assert.ok(result);
    assert.equal(result?.party?.[0]?.id, deadChampion.id);
    assert.deepEqual(result?.championInventories, { 9: [], [deadChampion.id]: [] });
    assert.deepEqual(result?.championEquipment, { [deadChampion.id]: {} });
    assert.equal(result?.floorItems?.length, 1);
    assert.equal((result?.championVitals as Record<number, { hp: number }>)[deadChampion.id]?.hp, 47);
    assert.deepEqual(Object.keys(result?.deadChampions ?? {}), []);
});
