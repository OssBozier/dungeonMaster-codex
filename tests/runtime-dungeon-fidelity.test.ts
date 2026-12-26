import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getGameMap, isCreatureAllowedOnMap } from '../src/data/mapLoader.js';
import { getDungeonBootstrapSync, preloadDungeonData } from '../src/data/dungeonData.js';
import { normalizeScrollText } from '../src/data/textNormalization.js';

type SourceDungeon = {
    startPosition: {
        map: number;
        x: number;
        y: number;
        direction: string;
    };
    champions: unknown[];
    maps: SourceMap[];
};

type SourceMap = Record<string, unknown> & {
    index: number;
    tiles: SourceTile[];
};

type SourceTile = Record<string, unknown> & {
    x: number;
    y: number;
    objects?: SourceObject[];
};

type SourceObject = Record<string, unknown> & {
    category: string;
    index: number;
};

const SOURCE_DUNGEON_PATH = `${process.cwd()}\\assets\\OriginalDataExtraction\\output\\dungeon.json`;

function readSourceDungeon(): SourceDungeon {
    return JSON.parse(readFileSync(SOURCE_DUNGEON_PATH, 'utf8')) as SourceDungeon;
}

// Verified against the linked ST text records, including the two scrolls
// inside chest 1. The full disk audit reads every message independently.
const scrollCorrections: Record<number, string> = {
    1: 'Casting Vi Bro into a flask creates a serum for curing poison.',
    2: 'Casting Vi into a flask creates a serum that heals wounds.',
    3: 'Des Ven will conjure a poison spell.',
    4: 'Some doors can be opened with a Zo spell.',
    5: 'Ya will create a stamina potion.',
    6: 'Ya Bro creates a magical shield potion',
    7: 'The spell Oh Ven cast a cloud of poison.',
    13: 'Lightning bolt Oh Kath Ra.',
    22: 'Zokathra might create a plasma that could burn through the amalgam encasing the gem.',
    24: 'I fear for the people of the world should the power gem and Firestaff get in the wrong hands',
    25: 'I have given the Firestaff much power. Power to do and undo. Power to break and mend.',
    26: 'The Firestaff can contain a being of pure alignment with its fluxcage.',
    27: 'Once fluxcaged a being can be transmuted by the power of the staff which should always be used for balance.',
};

function normalizeSourceObject(object: SourceObject): SourceObject {
    if (object.category === 'Container' && Array.isArray(object.contents)) {
        return { ...object, contents: object.contents.map(normalizeSourceObject) };
    }
    if (object.category === 'Scroll' && object.index in scrollCorrections) {
        return { ...object, text: scrollCorrections[object.index] };
    }
    if (object.category !== 'Text') return object;
    return {
        ...object,
        text: normalizeScrollText(typeof object.text === 'string' ? object.text : undefined),
    };
}

function normalizeSourceMap(map: SourceMap): SourceMap {
    return {
        ...map,
        metadata: (map.original as { metadata: unknown }).metadata,
        tiles: [...map.tiles]
            .sort((left, right) => left.y - right.y || left.x - right.x)
            .map((tile) => ({
                ...tile,
                objects: (tile.objects ?? []).map(obj => {
                    if (obj.category === 'Door' && (map.index === 12 || (map.index === 6 && obj.doorType === 0))) {
                        return { ...obj, doorType: 3 };
                    }
                    return normalizeSourceObject(obj);
                }),
            })),
    };
}

function normalizeLoadedMap(mapIndex: number): SourceMap {
    const map = getGameMap(mapIndex) as unknown as Record<string, unknown> & {
        tiles: Array<Array<Record<string, unknown> & { objects?: Array<Record<string, unknown>> }>>;
    };
    const normalizedTiles = map.tiles
        .flat()
        .sort((left, right) => Number(left.y) - Number(right.y) || Number(left.x) - Number(right.x))
        .map((tile) => ({
            ...(tile as unknown as SourceTile),
            objects: (tile.objects ?? [])
                .map((object) => (
                    object.category !== 'Text'
                        ? object as unknown as SourceObject
                        : {
                            ...(object as unknown as SourceObject),
                            text: normalizeScrollText(typeof object.text === 'string' ? object.text : undefined),
                        }
                )),
        }));

    return {
        ...(map as unknown as SourceMap),
        tiles: normalizedTiles,
    };
}

test('runtime bootstrap preserves the extracted dungeon start position and champion records', async () => {
    await preloadDungeonData();

    const sourceDungeon = readSourceDungeon();
    const bootstrap = getDungeonBootstrapSync<{
        startPosition: SourceDungeon['startPosition'];
        champions: unknown[];
    }>();

    assert.deepEqual(bootstrap.startPosition, sourceDungeon.startPosition);
    assert.deepEqual(bootstrap.champions, sourceDungeon.champions);
});

test('the packaged PC maps preserve every extracted field before applying Atari differences', () => {
    for (const map of readSourceDungeon().maps) {
        const number = String(map.index).padStart(2, '0');
        const file = `src/assets/runtime/dungeon/maps/level-${number}.json`;
        assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), map);
    }
});

test('Atari maps preserve extracted fields with the verified ST 1.2 corrections', async () => {
    await preloadDungeonData();

    const sourceDungeon = readSourceDungeon();
    const widths = new Map([[0, 19], [5, 32], [10, 31]]);
    const bootstrap = getDungeonBootstrapSync<{ maps: { width: number }[] }>();

    for (const sourceMap of sourceDungeon.maps) {
        const expected = normalizeSourceMap(sourceMap);
        const actual = normalizeLoadedMap(sourceMap.index);
        const width = widths.get(sourceMap.index);
        if (width) {
            const { x, y } = expected.mapOffset as { x: number; y: number };
            const height = Number(expected.height);
            expected.width = width;
            expected.localBounds = { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1 };
            expected.globalBounds = { minX: x, minY: y, maxX: x + width - 1, maxY: y + height - 1 };
            assert.equal(bootstrap.maps[sourceMap.index].width, width);
            const blank = expected.tiles.find(tile => tile.rawByte === 0 && tile.type === 'Wall')!;
            for (let row = 0; row < height; row++) {
                expected.tiles.push({ ...blank, x: width - 1, y: row, globalX: x + width - 1, globalY: y + row });
            }
            expected.tiles.sort((a, b) => a.y - b.y || a.x - b.x);
        }
        const at = (map: SourceMap, x: number, y: number) => map.tiles.find(t => t.x === x && t.y === y)!;
        if (sourceMap.index === 5) {
            for (const hidden of expectedHiddenTiles()) {
                const index = expected.tiles.findIndex(tile => tile.x === hidden.x && tile.y === hidden.y);
                expected.tiles[index] = hidden;
            }
            const lock = at(expected, 20, 9);
            lock.objects = lock.objects?.slice(2);
            lock.objectListWord = 0x0d9d;
            lock.objectListWordHex = '0x0d9d';
            const release = lock.objects![0];
            assert.equal(release.index, 413);
            delete release.raw;
            Object.assign(release, { action: 'Clear', delay: 1, targetX: 18, targetGlobalX: 23, targetDir: 'North' });
            const trigger = at(expected, 22, 8).objects![0];
            assert.equal(trigger.index, 400);
            delete trigger.raw;
            Object.assign(trigger, { action: 'Set', targetY: 6, targetGlobalY: 11 });
        }
        if (sourceMap.index === 7) {
            const button = at(expected, 0, 4).objects![0];
            assert.equal(button.index, 565);
            delete button.raw;
            button.action = 'Toggle';
        }
        assert.deepEqual(actual, expected, `map ${sourceMap.index} diverged from extracted dungeon data`);
    }
});

test('ST monster permissions and the hidden Hall return message reach the game loader', async () => {
    await preloadDungeonData();
    assert.equal(isCreatureAllowedOnMap(0, 10), false);
    assert.equal(isCreatureAllowedOnMap(1, 10), true);
    assert.equal(isCreatureAllowedOnMap(12, 24), false);
    assert.equal(isCreatureAllowedOnMap(13, 24), true);
    const welcome = getGameMap(0).tiles[4][1].objects.find(o => o.category === 'Text');
    assert.equal(welcome?.text, 'WELCOME BACK\nBRAVE\nADVENTURERS.');
});

function expectedHiddenTiles(): SourceTile[] {
    const tiles: SourceTile[] = [];
    for (const [x, y, index, destX, destY, rawByte, contents] of [
        [18, 5, 163, 19, 4, 0xb8, []],
        [19, 4, 151, 19, 5, 0xb0, [[310, 19, 4, 0], [403, 21, 4, 1], [402, 21, 6, 1]]],
        [19, 5, 150, 18, 5, 0xb0, [[127, 19, 5, 0]]],
        [19, 6, 152, 19, 5, 0xb0, []],
    ] as const) {
        const position = { globalX: x + 5, globalY: y + 5 };
        const open = rawByte === 0xb8;
        const others = y === 6
            ? [{ category: 'Misc', index: 142, type: 25, tilePos: 'West', name: 'Boulder', doNotDiscard: true, ...position }]
            : contents.map(([sensor, targetX, targetY, graphic]) => ({
                category: 'Sensor', index: sensor, tilePos: 'North', type: 1, data: 0, graphic,
                isLocal: false, delay: 3, sound: false, revert: false, action: 'Hold', onceOnly: false,
                targetX, targetY, targetDir: 'North', targetGlobalX: targetX + 5, targetGlobalY: targetY + 5,
                ...position,
            }));
        tiles.push({
            x, y, ...position, type: 'Teleporter', visible: false, open,
            rawByte, rawByteHex: '0x' + rawByte.toString(16), rawTypeBits: 5, rawHasObjectsBit: true,
            rawAttrs: rawByte & 15, rawAttributeBits: rawByte & 15, objectListIndex: null,
            objectListWord: 1024 + index, objectListWordHex: '0x0' + (1024 + index).toString(16),
            objects: [{
                category: 'Teleporter', index, tilePos: 'North', sound: false, scope: 'Everything',
                rotationType: 0, rotation: 'North', destMap: 5, destX, destY, ...position,
            }, ...others],
        });
    }
    return tiles;
}

test('Atari bootstrap opens only the return link in the boulder circuit', async () => {
    await preloadDungeonData();
    const bootstrap = getDungeonBootstrapSync<{ defaultOpenTeleporters: string[] }>();
    for (const { x, y, open } of expectedHiddenTiles()) {
        assert.equal(bootstrap.defaultOpenTeleporters.includes(`5,${y},${x}`), open);
    }
});
