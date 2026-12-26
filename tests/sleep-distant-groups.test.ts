import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREATURE_TYPES } from '../src/data/creatures.js';
import type { CreatureInstance, GameMap, TeleporterObject } from '../src/types/game.js';
import { MONSTER_TICK_SECONDS as tick } from '../src/engine/systems/originalMonsterTiming.js';
import { advanceDistantGroups } from '../src/engine/systems/sleepDistantGroups.js';
import { canCreatureShareRuntimeTile } from '../src/engine/systems/runtimeGroupOccupancy.js';
import { getTeleporter, resolveCreatureTeleporterTransport } from '../src/engine/systems/terrainTransport.js';

function creature(id: string, overrides: Partial<CreatureInstance> = {}): CreatureInstance {
    return {
        id, groupId: 'group', typeId: 10, mapIndex: 1, x: 1, y: 1,
        alive: true, currentHP: 20, cell: 'center', ...overrides,
    };
}

function setup(creatures = [creature('a')]) {
    const maps: GameMap[] = [0, 1, 2].map((level) => ({
        index: level, level, name: 'test', difficulty: 1, width: 3, height: 3,
        tiles: Array.from({ length: 3 }, (_, y) => Array.from({ length: 3 }, (_, x) =>
            ({ type: 'Floor', x, y, objects: [] }))),
    }));
    const state = {
        level: 0, position: [0, 1] as [number, number], sleeping: true, freezeLifeRemainingTicks: 10,
        creatures, openDoors: new Set<string>(), openPits: new Set<string>(),
        openTeleporters: new Set<string>(), openWalls: new Set<string>(),
    };
    const timers = new Map(creatures.map(({ id }, i) => [id, { mt: tick, at: 5 + i }]));
    const def = { ...CREATURE_TYPES[10], moveSpd: 5 };
    const rolls: number[] = [];
    const deps: Parameters<typeof advanceDistantGroups>[1] = {
        isLevelLoaded: (level) => !!maps[level],
        getCreatureDef: () => def,
        getCreatureTimers: (id) => timers.get(id),
        setCreatureTimers: (id, value) => timers.set(id, value),
        randomInt: (bound) => { rolls.push(bound); return 1; }, // East.
        getMap: (level) => maps[level],
        canCreatureShareTile: (...args) => canCreatureShareRuntimeTile(...args, () => 2),
        getTeleporter,
        resolveCreatureTeleporterTransport: (...args) => resolveCreatureTeleporterTransport(...args, {
            getTile: (level, x, y) => maps[level].tiles[y][x],
            getOriginalTeleporterRuntime: () => null,
        }),
    };
    const advance = () => advanceDistantGroups(state, deps);
    return { maps, state, timers, def, rolls, advance };
}

test('a distant group takes one shared step during Freeze Life and leaves attack timers untouched', () => {
    const { advance, state, timers, rolls } = setup([
        creature('a', { cell: 'frontLeft' }), creature('b', { cell: 'frontRight' }),
    ]);
    const moved = advance();
    assert.deepEqual(rolls, [4]);
    assert.deepEqual(moved, state.creatures.map((member) => ({ ...member, x: 2 })));
    assert.equal(state.creatures[0].x, 1);
    assert.deepEqual(timers.get('a'), { mt: 16 * tick, at: 5 });
    assert.deepEqual(timers.get('b'), { mt: 16 * tick, at: 6 });
});

test('a blocked attempt waits for the full distance interval without retrying another direction', () => {
    const { advance, state, timers, maps, rolls } = setup([creature('a', { mapIndex: 2 })]);
    maps[2].tiles[1][2].type = 'Door';
    assert.equal(advance(), state.creatures);
    assert.equal(timers.get('a')?.mt, 32 * tick);
    state.openDoors.add('2,1,2');
    for (let i = 1; i < 32; i++) assert.equal(advance(), state.creatures);
    assert.deepEqual(rolls, [4]);
    assert.equal(advance()[0].x, 2);
    assert.deepEqual(rolls, [4, 4]);
});

test('new distant groups stagger their first turn and slow groups wait twice their movement period', () => {
    const { advance, state, timers, def, rolls } = setup();
    timers.clear();
    def.moveSpd = 19;
    assert.equal(advance(), state.creatures);
    assert.deepEqual(rolls, [38]);
    assert.equal(advance()[0].x, 2);
    assert.equal(timers.get('a')?.mt, 38 * tick);
});

test('current, unloaded, dead and immobile creatures take no distant turn', () => {
    const { advance, state, timers, def, rolls } = setup([
        creature('local', { mapIndex: 0 }), creature('unloaded', { mapIndex: 99 }), creature('dead', { alive: false }),
    ]);
    assert.equal(advance(), state.creatures);
    def.moveSpd = 255;
    state.creatures.push(creature('stationary'));
    assert.equal(advance(), state.creatures);
    assert.deepEqual(rolls, []);
    assert.equal(timers.has('stationary'), false);
});

test('distant movement respects walls, stairs, other groups and open pits except for levitation', () => {
    for (const type of ['Wall', 'TrickWall', 'Stairs', 'StairsUp', 'StairsDown', 'Pit'] as const) {
        const { advance, state, maps } = setup();
        maps[1].tiles[1][2].type = type;
        state.openPits.add('1,1,2');
        assert.equal(advance(), state.creatures, type);
    }
    const { advance, state, maps, def, timers } = setup([creature('a'), creature('b', { groupId: 'other', x: 2 })]);
    timers.set('b', { mt: 99, at: 1 });
    assert.equal(advance(), state.creatures);
    state.creatures.pop();
    timers.set('a', { mt: tick, at: 5 });
    def.levitates = true;
    maps[1].tiles[1][2].type = 'Pit';
    state.openPits.add('1,1,2');
    assert.equal(advance()[0].x, 2);
});

test('teleporters rotate cells and never deliver a distant group onto the party or an unloaded map', () => {
    for (const destination of [0, 2, 99]) {
        const { advance, state, maps } = setup([creature('a', { cell: 'frontLeft' })]);
        const exit: TeleporterObject = {
            category: 'Teleporter', index: 1, tilePos: 'North', scope: 'Creatures', rotation: 'East',
            rotationType: 0, sound: false, destMap: destination, destX: 1, destY: 0,
        };
        maps[1].tiles[1][2] = { type: 'Teleporter', x: 2, y: 1, objects: [exit] };
        state.openTeleporters.add('1,1,2');
        const result = advance();
        if (destination === 2) {
            assert.deepEqual(result[0], { ...state.creatures[0], mapIndex: 2, y: 0, cell: 'frontRight' });
        } else {
            assert.equal(result, state.creatures);
        }
    }
});

test('a chained teleporter stops before the transport resolver can read an unloaded exit', () => {
    const { maps, state, advance } = setup();
    for (const [level, destMap] of [[1, 2], [2, 99]]) {
        maps[level].tiles[1][2] = {
            type: 'Teleporter', x: 2, y: 1,
            objects: [{
                category: 'Teleporter', index: level, tilePos: 'North', scope: 'Creatures', rotation: 'North',
                rotationType: 0, sound: false, destMap, destX: 2, destY: 1,
            }],
        };
        state.openTeleporters.add(`${level},1,2`);
    }
    assert.equal(advance(), state.creatures);
});
