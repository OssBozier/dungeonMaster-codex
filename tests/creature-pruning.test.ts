import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPruneDeadCreaturesPatch } from '../src/engine/systems/storeStateRuntime.js';

test('normal frames skip pruning, and deaths preserve surviving objects in order', () => {
    const a = {
        id: 'a', typeId: 1, mapIndex: 0, x: 7, y: 3, currentHP: 10, alive: true, cell: 'center' as const,
    };
    const b = { ...a, id: 'b' };
    const dead = { ...a, id: 'c', currentHP: 0, alive: false };
    assert.equal(buildPruneDeadCreaturesPatch({ creatures: [a, b], floorItems: [] }), null);
    const original = [a, dead, b];
    const result = buildPruneDeadCreaturesPatch({ creatures: original, floorItems: [] });
    assert.deepEqual(result?.creatures, [a, b]);
    assert.equal(result?.creatures[0], a);
    assert.equal(result?.creatures[1], b);
    assert.equal(original.length, 3);
});
