import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FloorItem } from '../src/types/game.js';
import { consumeWaterContainer, fillWaterContainer, normaliseWaterContainer } from '../src/data/waterContainers.js';

function createItem(overrides: Partial<FloorItem>): FloorItem {
    return {
        id: 'item-1',
        category: 'Misc',
        typeId: 0,
        mapIndex: 0,
        x: 0,
        y: 0,
        tilePos: 'North',
        ...overrides,
    };
}

test('consumeWaterContainer gives one flask ration for a water flask', () => {
    const result = consumeWaterContainer(createItem({
        category: 'Potion',
        typeId: 15,
        waterCharges: 1,
        waterMaxCharges: 1,
    }));

    assert.deepEqual(result, {
        nextItem: {
            ...createItem({
                category: 'Potion',
                typeId: 20,
                rawName: 'Empty Flask',
                waterCharges: 0,
                waterMaxCharges: 1,
            }),
        },
        waterGain: 800,
        staminaGain: 0,
    });
});

test('ST Hall waterskin gives three 800-point drinks and then stays empty', () => {
    let item = fillWaterContainer(createItem({ category: 'Misc', typeId: 1 }))!;
    assert.equal(item.waterCharges, 3);
    let water = -1000;
    for (const [remaining, expected] of [[2, -200], [1, 600], [0, 1400]]) {
        const result = consumeWaterContainer(item);
        assert.ok(result);
        water += result.waterGain;
        assert.equal(water, expected);
        assert.equal(result.staminaGain, 0);
        item = result.nextItem;
        assert.equal(item.category, remaining ? 'Potion' : 'Misc');
        assert.equal(item.typeId, remaining ? 24 : 1);
        assert.equal(item.waterCharges, remaining);
        assert.equal(item.waterMaxCharges, 3);
    }
    assert.equal(consumeWaterContainer(item), null);
});

test('legacy four-drink waterskins use the ST limit even before the first save', () => {
    const legacy = createItem({ category: 'Potion', typeId: 24, waterCharges: 4, waterMaxCharges: 4 });
    assert.equal(normaliseWaterContainer(legacy).waterCharges, 3);
    assert.equal(consumeWaterContainer(legacy)?.nextItem.waterCharges, 2);
});
