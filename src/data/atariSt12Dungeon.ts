import type { GameMap, GameTile, SensorObject, TeleporterObject, TileObject } from '../types/game';
import type { RawDungeonBootstrap, RawDungeonMapSummary } from './dungeonData';

// English Atari ST 1.2 DUNGEON.DAT differences against the archived PC export.
// Coordinates here are local (x, y). Store keys use level, y, x.
type MapInfo = Omit<RawDungeonMapSummary, 'file'>;
export type DungeonMap = MapInfo & {
    tiles: GameTile[];
    original?: { metadata?: GameMap['metadata']; rawDefinitionBytes?: number[] };
    metadata?: GameMap['metadata'];
};
const widths: Partial<Record<number, number>> = { 0: 19, 5: 32, 10: 31 };

function withAtariBounds<T extends MapInfo>(map: T): T {
    const width = widths[map.index];
    if (!width) return map;
    const { x, y } = map.mapOffset ?? { x: 0, y: 0 };
    return {
        ...map, width,
        localBounds: { minX: 0, minY: 0, maxX: width - 1, maxY: map.height - 1 },
        globalBounds: { minX: x, minY: y, maxX: x + width - 1, maxY: y + map.height - 1 },
    };
}

export function atariSt12Bootstrap(data: RawDungeonBootstrap): RawDungeonBootstrap {
    return {
        ...data,
        maps: data.maps.map(withAtariBounds),
        defaultOpenTeleporters: [...new Set([...data.defaultOpenTeleporters, '5,5,18'])],
    };
}

function eastWall(map: MapInfo, y: number) {
    const x = map.width - 1;
    return {
        x, y, globalX: x + (map.mapOffset?.x ?? 0), globalY: y + (map.mapOffset?.y ?? 0),
        type: 'Wall' as const, rawByte: 0, rawByteHex: '0x00', rawTypeBits: 0,
        rawHasObjectsBit: false, rawAttrs: 0, rawAttributeBits: 0,
        allowDecoN: false, allowDecoE: false, allowDecoS: false, allowDecoW: false,
        objectListIndex: null, objectListWord: null, objectListWordHex: null, objects: [],
    };
}

// The hidden machinery is built from ordinary transporters and weight plates.
// The engine handles all delays, movement and releases via the normal event queue.
function plate(index: number, targetX: number, targetY: number, graphic = 0): SensorObject {
    return {
        category: 'Sensor', index, tilePos: 'North', type: 1, data: 0, graphic,
        isLocal: false, delay: 3, sound: false, revert: false, action: 'Hold', onceOnly: false,
        targetX, targetY, targetDir: 'North', targetGlobalX: targetX + 5, targetGlobalY: targetY + 5,
    };
}

function hiddenTeleporter(tile: GameTile, index: number, destX: number, destY: number, contents: TileObject[]) {
    const { x, y, globalX, globalY } = tile;
    const open = index === 163;
    const teleporter: TeleporterObject = {
        category: 'Teleporter', index, tilePos: 'North', sound: false,
        scope: 'Everything', rotationType: 0, rotation: 'North', destMap: 5, destX, destY,
    };
    const objectListWord = 0x400 | index;
    return {
        x, y, globalX, globalY, type: 'Teleporter' as const, open, visible: false,
        rawByte: open ? 0xb8 : 0xb0, rawByteHex: open ? '0xb8' : '0xb0', rawTypeBits: 5,
        rawHasObjectsBit: true, rawAttrs: open ? 8 : 0, rawAttributeBits: open ? 8 : 0,
        objectListIndex: null, objectListWord, objectListWordHex: '0x' + objectListWord.toString(16).padStart(4, '0'),
        objects: [teleporter, ...contents].map(object => ({ ...object, globalX, globalY })),
    };
}

function changeSensor(tile: GameTile, index: number, changes: Partial<SensorObject>): GameTile {
    const objects = tile.objects.map(object => {
        if (object.category !== 'Sensor' || object.index !== index) return object;
        // The PC sensor's byte offsets and words no longer describe this record.
        const next: SensorObject & { raw?: unknown } = { ...object, ...changes };
        delete next.raw;
        return next;
    });
    return { ...tile, objects };
}

function boulderPuzzle(tile: GameTile): GameTile {
    const { x, y } = tile;
    if (x === 18 && y === 5) return hiddenTeleporter(tile, 163, 19, 4, []);
    if (x === 19 && y === 4) return hiddenTeleporter(tile, 151, 19, 5, [
        plate(310, 19, 4), plate(403, 21, 4, 1), plate(402, 21, 6, 1),
    ]);
    if (x === 19 && y === 5) return hiddenTeleporter(tile, 150, 18, 5, [plate(127, 19, 5)]);
    if (x === 19 && y === 6) {
        const boulder = {
            category: 'Misc', index: 142, tilePos: 'West', type: 25, name: 'Boulder', doNotDiscard: true,
        } as const;
        return hiddenTeleporter(tile, 152, 19, 5, [boulder]);
    }
    if (x === 22 && y === 8) return changeSensor(tile, 400, { action: 'Set', targetY: 6, targetGlobalY: 11 });
    if (x === 20 && y === 9) {
        // The Solid Key closes the return link, trapping the boulder at (18,5).
        const objects = tile.objects.filter(o => o.category !== 'Sensor' || (o.index !== 683 && o.index !== 403));
        const lock = { ...tile, objectListWord: 0x0d9d, objectListWordHex: '0x0d9d', objects };
        return changeSensor(lock, 413, {
            action: 'Clear', delay: 1, targetX: 18, targetGlobalX: 23, targetDir: 'North',
        });
    }
    return tile;
}

// ST scroll words point to text records by their low ten bits. The archived
// decoder instead used a shifted offset and assigned replacement messages by
// scroll number. The affected messages all still exist in the same stack.
const scrollTextSource: Partial<Record<number, number>> = {
    1: 2, 2: 1, 4: 5, 5: 4, 6: 7, 7: 6,
    22: 27, 24: 22, 25: 24, 26: 25, 27: 26,
};

function correctScrollInStack<T extends TileObject>(obj: T, _index: number, stack: T[]): T {
    if (obj.category === 'Container' && obj.contents) {
        return { ...obj, contents: obj.contents.map(correctScrollInStack) };
    }
    if (obj.category !== 'Scroll') return obj;
    const sourceIndex = scrollTextSource[obj.index];
    if (sourceIndex === undefined && obj.index !== 3 && obj.index !== 13) return obj;
    const source = sourceIndex === undefined ? obj : stack.find(o => o.category === 'Scroll' && o.index === sourceIndex);
    let text = (source as { text?: string } | undefined)?.text;
    if (!text) throw new Error('Missing source text for ST scroll ' + obj.index);
    if (obj.index === 24) text = text.replace('and the Firestaff', 'and Firestaff');
    if ((obj.index >= 1 && obj.index <= 5) || obj.index === 13) text += '.';
    return { ...obj, text };
}

export function atariSt12Map(data: DungeonMap): DungeonMap {
    // Keep the archived export and its original binary provenance untouched.
    const map = withAtariBounds(data);
    let tiles = data.tiles;
    if (data.index === 5) tiles = tiles.map(boulderPuzzle);
    if (data.index === 7) tiles = tiles.map(tile => tile.x === 0 && tile.y === 4
        ? changeSensor(tile, 565, { action: 'Toggle' }) : tile);
    if (data.width < map.width) {
        tiles = [...tiles, ...Array.from({ length: map.height }, (_, y) => eastWall(map, y))];
    }
    // The door bit selects one of two graphics families in the map's set word.
    // The PC archive stores this word little endian and contains manual overrides
    // in doorType, so read the unmodified selector from the original record.
    const doorFamilies = map.original?.rawDefinitionBytes?.[15];
    tiles = tiles.map(tile => {
        if (!tile.objects.length) return tile;
        if (tile.type === 'Door' && doorFamilies !== undefined) {
            const objects = tile.objects.map(obj => {
                if (obj.category !== 'Door') return obj;
                const word = (obj as { raw?: { attributesWord?: number } }).raw?.attributesWord;
                if (word === undefined) return obj;
                return { ...obj, doorType: (doorFamilies >> ((word & 1) * 4)) & 15 };
            });
            return { ...tile, objects };
        }
        return tile.objects.some(o => o.category === 'Scroll' || o.category === 'Container')
            ? { ...tile, objects: tile.objects.map(correctScrollInStack) } : tile;
    });
    return { ...map, tiles, metadata: map.original?.metadata ?? map.metadata };
}
