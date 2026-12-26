// Run with node scripts/audit-atari-st12.mjs <path-to-STX> from this checkout.
import assert from 'node:assert/strict';
import { readFileSync, unlinkSync, mkdtempSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { inspectSTX } from './atari-st12-disk.mjs';
import { createContentAudit, checkRuntimeTables, checkDoorThrows } from './atari-st12/static-content.mjs';
import graphicsTools from '../assets/OriginalDataExtraction/extract_graphics_entry.cjs';

const require = createRequire(import.meta.url);
const dirs = ['North', 'East', 'South', 'West'];
const categories = ['Door', 'Teleporter', 'Text', 'Sensor', 'Creature', 'Weapon', 'Armor', 'Scroll', 'Potion', 'Container', 'Misc'];
const sizes = [4, 6, 4, 8, 16, 4, 4, 4, 4, 8, 4];
const stats = ['luck', 'strength', 'dexterity', 'wisdom', 'vitality', 'antiMagic', 'antiFire'];

// Load the same TS adapters as the game, including its edition-specific data.
// Only local port code is bundled here. The disk stays in the parent process.
async function loadRuntime() {
    const folder = mkdtempSync(join(tmpdir(), 'dm12-'));
    const outfile = join(folder, 'runtime.mjs');
    try {
        await build({
            stdin: { resolveDir: process.cwd(), contents: [
                "export * from './src/data/dungeonData'",
                "export * from './src/data/mapLoader'",
                "export * from './src/data/champions'",
                "export * from './src/data/gameDbData'",
                "export * from './src/data/weaponAttacks'",
                "export { CREATURE_TYPES } from './src/data/creatures'",
                "export { resolveItemName, getSourceItemAllowedSlotsMask, getSourceItemAttackClass, ARMOR_TYPES, MISC_TYPES } from './src/data/items'",
                "export { getDoorDefinition } from './src/data/doors'",
                "export { createTickSpellsProjectileDeps } from './src/engine/systems/tickSpellsProjectileDeps'",
                "export { resolveProjectileTraversalStep } from './src/engine/systems/projectileTraversal'",
                "export { normalizeScrollText } from './src/data/textNormalization'",
                "export { buildChampionStarterLoadout } from './src/data/championStarterItems'",
                "export { normaliseWaterContainer } from './src/data/waterContainers'",
                "export { parseItemCharges } from './src/engine/systems/storeCombatRuntime'",
                "export { createStoreWorldRuntime } from './src/engine/systems/storeWorldRuntime'",
                "export { createStoreCreatureSpatialRuntime } from './src/engine/systems/storeCreatureSpatialRuntime'",
                "export { buildDefaultOpenDoorsForLevel } from './src/engine/systems/defaultOpenDoors'",
                "export { buildDefaultOpenWalls } from './src/engine/systems/trickWallState'",
                "export * from './src/engine/systems/resurrection'",
                "export * from './src/engine/systems/storeChampionRuntime'",
            ].join('\n') },
            bundle: true, outfile, platform: 'node', format: 'esm',
            plugins: [{ name: 'vite-raw-data', setup(builder) {
                builder.onLoad({ filter: /\.json$/ }, ({ path, suffix }) =>
                    suffix === '?raw' ? { contents: readFileSync(path, 'utf8'), loader: 'text' } : undefined);
            } }],
        });
        const game = await import(pathToFileURL(outfile));
        await Promise.all([game.preloadDungeonData(), game.preloadGameDbData()]);
        return game;
    } finally {
        try { unlinkSync(outfile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        rmdirSync(folder);
    }
}

function compareFields(actual, expected, label) {
    for (const [key, value] of Object.entries(expected)) {
        assert.deepEqual(actual[key], value, label + ' / ' + key);
    }
}

// Champions are encoded as 5-bit symbols, three per big-endian word.
// Read the hidden text on the square facing each portrait, not by roster index.
function decodeChampion(dungeon, start, end) {
    const fields = [[]];
    for (let i = start; i < end; i += 2) {
        const word = dungeon.readUInt16BE(i);
        let done = false;
        for (const shift of [10, 5, 0]) {
            const code = (word >> shift) & 31;
            if (code === 31) { done = true; break; }
            if (code === 28) fields.push([]);
            else fields.at(-1).push(code);
        }
        if (done) break;
    }
    const text = codes => {
        let out = '';
        for (let i = 0; i < codes.length; i++) {
            if (codes[i] === 30) out += ['?', '!', 'THE ', 'YOU ', ' ', ' ', ' ', "'", ' ', ' '][codes[++i]];
            else out += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ .'[codes[i]];
        }
        return out;
    };
    const [name, title, second, gender, pools, attributes, skill] = fields;
    assert.deepEqual([pools.length, attributes.length, skill.length], [12, 14, 16]);
    const number = codes => codes.reduce((a, n) => a * 16 + n, 0);
    return {
        name: text(name), title: (text(title) + text(second)).trim(), gender: text(gender),
        health: number(pools.slice(0, 4)), stamina: number(pools.slice(4, 8)), mana: number(pools.slice(8)),
        ...Object.fromEntries(stats.map((key, i) => [key, number(attributes.slice(2 * i, 2 * i + 2))])),
        skills: Object.fromEntries(['fighter', 'ninja', 'priest', 'wizard'].map((key, i) => [key, skill.slice(4 * i, 4 * i + 4)])),
    };
}

function inspectDungeon(data, game, mirror, report) {
    const w = pos => data.readUInt16BE(pos);
    const maps = game.getGameMaps();
    const count = data[4];
    const bootstrap = game.getDungeonBootstrapSync();
    assert.equal(maps.length, count);
    const start = w(8);
    compareFields(bootstrap.startPosition, { map: 0, x: start & 31, y: (start >> 5) & 31, direction: dirs[(start >> 10) & 3] }, 'start');
    const definitions = maps.map((_, index) => {
        const base = 44 + index * 16;
        const size = w(base + 8);
        return { index, width: 1 + ((size >> 6) & 31), height: 1 + (size >> 11), level: size & 63, difficulty: w(base + 12) >> 12,
            mapOffset: { x: data[base + 6], y: data[base + 7] } };
    });
    const columns = 44 + count * 16;
    const heads = columns + definitions.reduce((sum, map) => sum + 2 * map.width, 0);
    const text = heads + 2 * w(10);
    const records = text + 2 * w(6);
    let mapBase = records;
    const offsets = sizes.map((size, i) => {
        const offset = mapBase;
        mapBase += size * w(12 + 2 * i);
        return offset;
    });
    assert.equal(mapBase + w(2), data.length, 'Unexpected ST dungeon layout');
    const entry = (type, id) => {
        assert(type < sizes.length && id < w(12 + type * 2), 'Invalid object index');
        return offsets[type] + sizes[type] * id;
    };
    const totals = { maps: count, tiles: 0, objects: 0, sensors: 0, teleporters: 0, champions: 0 };
    const open = [];
    const pits = [], visibleTexts = [], openWalls = [];
    const champions = game.getChampions();
    const portraits = game.getChampionStartPositions();
    const seen = new Set();
    const content = createContentAudit({ data, w, definitions, text, records, entry, categories, dirs, game, report });
    let column = columns;
    for (const def of definitions) {
        const level = def.index;
        const map = maps[level];
        compareFields(map, def, 'Map ' + level);
        compareFields(bootstrap.maps[level], def, 'Map summary ' + level);
        const base = mapBase + w(44 + level * 16);
        const extra = base + def.width * def.height;
        const limit = level + 1 < count ? mapBase + w(44 + (level + 1) * 16) : data.length;
        assert.deepEqual(map.original.rawMetadataBytes, [...data.subarray(extra, limit)], 'Map metadata ' + level);
        const check = content.startMap(def, map, extra, limit);
        for (let x = 0; x < def.width; x++, column += 2) {
            let head = heads + w(column) * 2;
            for (let y = 0; y < def.height; y++) {
                totals.tiles++;
                const label = 'Map ' + level + ' (' + x + ', ' + y + ')';
                const raw = data[base + x * def.height + y];
                const tile = map.tiles[y][x];
                assert.equal(tile.rawByte, raw, label + ' tile');
                check.tile(tile, x, y, raw, label);
                if ((raw >> 5) === 2 && (raw & 8)) pits.push([level, y, x].join(','));
                if ((raw >> 5) === 6 && (raw & 4)) openWalls.push([level, y, x].join(','));
                let link = 0xfffe;
                if (raw & 16) { link = w(head); head += 2; }
                for (const obj of tile.objects) {
                    totals.objects++;
                    const category = (link >> 10) & 15;
                    const index = link & 1023;
                    const cell = link >> 14;
                    compareFields(obj, { category: categories[category], index, tilePos: dirs[cell] }, label);
                    const p = entry(category, index);
                    check.object(obj, tile, link, label);
                    link = w(p);
                    const flags = w(p + 2);
                    if (category === 2 && (flags & 1)) visibleTexts.push([level, x, y, index].join('_'));
                    if (category === 1) {
                        totals.teleporters++;
                        compareFields(tile, { open: !!(raw & 8), visible: !!(raw & 4) }, label);
                        if (raw & 8) open.push([level, y, x].join(','));
                        compareFields(obj, { destX: flags & 31, destY: (flags >> 5) & 31, destMap: data[p + 4],
                            scope: ['Items', 'Creatures', 'Items+Party', 'Everything'][(flags >> 13) & 3],
                            rotation: dirs[(flags >> 10) & 3], rotationType: (flags >> 12) & 1, sound: !!(flags & 0x8000) }, label);
                    } else if (category === 3) {
                        totals.sensors++;
                        const a = w(p + 4), target = w(p + 6);
                        compareFields(obj, { type: flags & 127, data: flags >> 7, delay: (a >> 7) & 15,
                            graphic: a >> 12, isLocal: !!(a & 2048), revert: !!(a & 32), sound: !!(a & 64),
                            onceOnly: !!(a & 4), action: ['Set', 'Clear', 'Toggle', 'Hold'][(a >> 3) & 3],
                            targetX: (target >> 6) & 31, targetY: target >> 11, targetDir: dirs[(target >> 4) & 3] }, label);
                        if ((flags & 127) === 127) {
                            const floor = map.tiles[y + [-1, 0, 1, 0][cell]][x + [0, 1, 0, -1][cell]];
                            const inscription = floor.objects.find(o => o.category === 'Text');
                            const offset = w(entry(2, inscription.index) + 2) >> 3;
                            const expected = decodeChampion(data, text + offset * 2, records);
                            const champion = champions.find(c => c.id === (flags >> 7));
                            compareFields(portraits.find(c => c.portraitId === champion.id),
                                { mapIndex: level, x, y, wallFace: dirs[cell] }, label + ' mirror');
                            compareFields(champion, expected, label + ' champion');
                            seen.add(champion.id);
                            const newLife = game.createReincarnatedChampion(champion, () => 0);
                            for (const key of ['health', 'stamina', 'mana', ...stats]) {
                                assert.equal(newLife[key], expected[key] + (key === 'luck' ? mirror.rolls : 0), label + ' ' + key);
                            }
                            assert(Object.values(newLife.skills).flat().every(value => value === 0));
                        }
                    } else if (obj.raw?.words) {
                        // Creature type and cell placement are separate bytes in a word swapped by the PC export.
                        const bytes = Buffer.from(data.subarray(p, p + sizes[category]));
                        if (category === 4) [bytes[4], bytes[5]] = [bytes[5], bytes[4]];
                        assert.equal(obj.raw.words.map(s => s.slice(2)).join(''), bytes.toString('hex'), label + ' ' + obj.category);
                    } else if (category === 10) {
                        compareFields(obj, { type: flags & 127, doNotDiscard: !!(flags & 128) }, label);
                    } else assert.fail(label + ' missing ' + obj.category + ' record');
                }
                assert.equal(link, 0xfffe, label + ' unfinished object list');
            }
        }
        check.finish();
    }
    content.finish();
    totals.champions = seen.size;
    assert.equal(seen.size, 24);
    assert.equal(champions.length, seen.size);
    assert.deepEqual([...bootstrap.defaultVisibleTexts].sort(), visibleTexts.sort(), 'Initial visible texts');
    assert.deepEqual([...bootstrap.defaultOpenPits].sort(), pits.sort(), 'Initial open pits');
    assert.deepEqual([...game.buildDefaultOpenWalls()].sort(), openWalls.sort(), 'Initial open trick walls');
    assert.deepEqual([...bootstrap.defaultOpenTeleporters].sort(), open.sort(), 'Initial active teleporters');
    return { ...totals, openTeleporters: open.length, openPits: pits.length, visibleTexts: visibleTexts.length };
}

function inspectGraphics(graphics, game) {
    const { detectHeader, lzwDecompress } = graphicsTools;
    const { headerSize, compressedSizes, expandedSizes } = detectHeader(graphics);
    const root = '../assets/OriginalDataExtraction/';
    const entries = {};
    for (const i of [559, 560, 561, 562]) {
        const start = headerSize + compressedSizes.slice(0, i).reduce((sum, n) => sum + n, 0);
        const bytes = lzwDecompress(graphics.subarray(start, start + compressedSizes[i]));
        assert.equal(bytes.length, expandedSizes[i], 'Graphics entry ' + i);
        const decode = require(root + 'decode_i' + i + '_blob.cjs')['decodeI' + i];
        const decoded = decode(bytes, { endian: 'be', shortAtariVariant: i === 561 });
        const archive = JSON.parse(readFileSync(new URL(root + 'output/atari_i' + i + '_decoded.json', import.meta.url)));
        if (i === 560) {
            // Compare against the effective skill for the ST release. The older
            // extracted archive tracks the earlier War Cry skill in two places.
            const warCry = game.getWeaponAttackOptions(undefined).find(o => o.attackType === 8);
            assert.equal(warCry?.attack.skillNumber, decoded.skillNumber[8], 'Effective War Cry skill');
            archive.skillNumber[8] = archive.attacks[8].skillNumber = warCry.attack.skillNumber;
        }
        // The current decoder also returns derived labels absent from older exports.
        compareFields(decoded, archive, 'Graphics entry ' + i);
        entries[i] = decoded;
    }
    return entries;
}

async function main(report, image, throws) {
    const disk = inspectSTX(image);
    report.diskSHA256 = disk.diskSHA256;
    console.log('English Atari ST DM 1.2, disk SHA-256', disk.diskSHA256);
    console.log('Engine, dungeon and graphics files match. Mirror and potion operands', disk.mirror, disk.potion);
    const game = await loadRuntime();
    const { first, second } = disk.potion;
    for (let value = 0; value <= 250; value++) {
        for (const delta of [1, 2, 7, 15, 24, 32]) {
            const change = value > first ? 1 + (delta >> (value > second ? 2 : 1)) : delta;
            assert.equal(game.adjustOriginalStatisticCurrentValue(value, delta), Math.min(250, value + change));
        }
    }
    console.log('Stat potion exception verified, cap 250 with ST 1.2 taper.');
    const entries = inspectGraphics(disk.graphics, game);
    console.log('Graphics tables I559 to I562 match after the War Cry skill correction.');
    report.dungeon = inspectDungeon(disk.dungeon, game, disk.mirror, report);
    console.log('Dungeon checks passed', report.dungeon);
    console.log('Additional content checks passed', report.totals);
    report.tables = checkRuntimeTables(game, entries[559], entries[560]);
    console.log('Runtime table checks passed', report.tables);
    if (throws) {
        report.scope = 'Static content, new-game initialization and recorded door collisions';
        report.doorThrows = checkDoorThrows(game, JSON.parse(readFileSync(throws, 'utf8')), disk.diskSHA256);
        console.log('Recorded door throws matched the engine', report.doorThrows);
    }
    console.log(report.scope + '. Live event timing is outside this audit.');
}

const report = { scope: 'Static content and new-game initialization only', levels: [] };
const { values, positionals } = parseArgs({
    options: { report: { type: 'string' }, throws: { type: 'string' } },
    allowPositionals: true,
});
const output = values.report;
assert(positionals.length === 1 && (!output || output.endsWith('.json')),
    'Usage: node scripts/audit-atari-st12.mjs <uncompressed-file.stx> [--report output.json] [--throws door-throws.json]');
// The report is written on failures too. Never write over a source file, even through a link.
const target = output && statSync(output, { throwIfNoEntry: false, bigint: true });
if (target) {
    for (const input of [positionals[0], values.throws].filter(Boolean)) {
        const source = statSync(input, { throwIfNoEntry: false, bigint: true });
        assert(!source || target.dev !== source.dev || target.ino !== source.ino,
            'Choose a report destination separate from the input files.');
    }
}
try {
    await main(report, positionals[0], values.throws);
    report.status = 'passed';
} catch (error) {
    report.status = 'failed';
    report.error = error.message;
    console.error(error.message);
    if (error.actual !== undefined) console.error('Observed', JSON.stringify(error.actual).slice(0,180),
        'expected', JSON.stringify(error.expected)?.slice(0,180));
    console.error(error.stack?.split('\n').find(line => line.includes(' at ')) ?? '');
    process.exitCode = 1;
} finally {
    if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
}
