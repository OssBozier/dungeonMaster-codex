import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preloadDungeonData } from '../src/data/dungeonData.js';
import { getGameMap } from '../src/data/mapLoader.js';
import { getDoorObject } from '../src/engine/systems/doorMetadata.js';
import { doorBlocksVision, doorBlocksThrownItems } from '../src/data/doors.js';

function collectDoorTypes(level: number): Array<{ x: number; y: number; doorType: number | null }> {
    const map = getGameMap(level);
    const out: Array<{ x: number; y: number; doorType: number | null }> = [];
    for (const row of map.tiles) {
        for (const tile of row) {
            if (tile.type !== 'Door') continue;
            const door = getDoorObject(tile);
            out.push({
                x: tile.x,
                y: tile.y,
                doorType: typeof door?.doorType === 'number' ? door.doorType : null,
            });
        }
    }
    return out;
}

test('ST tomb and Chaos levels use Ra doors while the Dragon level uses iron doors', async () => {
    await preloadDungeonData();
    const tomb = collectDoorTypes(6);
    assert.equal(tomb.filter(door => door.doorType === 3).length, 11);
    assert.equal(tomb.filter(door => door.doorType === 1).length, 5);
    const ra = tomb.find(door => door.x === 2 && door.y === 7)?.doorType;
    assert.equal(ra, 3);
    assert.equal(doorBlocksVision(ra), false);
    assert.equal(doorBlocksThrownItems(ra), true);
    assert.deepEqual(collectDoorTypes(12), [
        { x: 17, y: 0, doorType: 3 },
        { x: 19, y: 2, doorType: 3 },
    ]);

    assert.deepEqual(collectDoorTypes(13), [
        { x: 22, y: 5, doorType: 2 },
        { x: 24, y: 8, doorType: 2 },
    ]);
});
