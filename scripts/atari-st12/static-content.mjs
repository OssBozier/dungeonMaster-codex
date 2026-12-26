import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const tileTypes = ['Wall', 'Floor', 'Pit', 'Stairs', 'Door', 'Teleporter', 'TrickWall'];
const cells = ['frontLeft', 'frontRight', 'backRight', 'backLeft'];
const escapes = { 0: '?', 1: '!', 2: 'THE ', 3: 'YOU ', 7: "'" };

// Compare the same object builders used when the game first visits a level.
// Timer seeds are immaterial to an inventory and starting position comparison.
function world(game) {
    const creatureTypes = game.CREATURE_TYPES;
    const { buildRuntimeCreatureGroupId, normalizeCreatureCells } = game.createStoreCreatureSpatialRuntime({ creatureTypes });
    return game.createStoreWorldRuntime({
        getGameMaps: game.getGameMaps, getGameMap: game.getGameMap, creatureTypes,
        buildRuntimeCreatureGroupId, normalizeCreatureCells, registerCreatureTimers() {}, randomFraction: () => 0,
        resolveItemName: game.resolveItemName, parseItemCharges: game.parseItemCharges,
        normalizeScrollText: game.normalizeScrollText, normaliseWaterContainer: game.normaliseWaterContainer,
        buildChampionStarterLoadout: game.buildChampionStarterLoadout,
    });
}

function readText(w, start, end) {
    let result = '', escaped = false;
    for (let p = start; p < end; p += 2) {
        const word = w(p);
        for (const shift of [10, 5, 0]) {
            const code = (word >> shift) & 31;
            if (escaped) {
                assert(Object.hasOwn(escapes, code), 'Unexpected escaped symbol ' + code);
                result += escapes[code];
                escaped = false;
            } else if (code === 31) return result.trim();
            else if (code === 30) escaped = true;
            else {
                assert(code < 29, 'Unexpected text symbol ' + code);
                result += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ .\n'[code];
            }
        }
    }
    assert.fail('Unterminated text at ' + start);
}

// The port wraps scrolls itself and uses mixed case. Punctuation and words
// must still agree. Inscription case and line breaks are checked verbatim.
function scrollLine(text) {
    return text?.trim().toUpperCase().replace(/\s+/g, ' ');
}

// Replay only the crossing itself. Launcher timing and release strength are
// independent questions. Both squares on these three paths are on map zero.
export function checkDoorThrows(game, trace, diskSHA256) {
    assert.equal(trace.disk, diskSHA256, 'Door trace from a different image');
    assert.equal(trace.throws.length, 22);
    const required = new Set(['107/8', '107/9', '166/8', '166/9',
        ...Array.from({ length: 18 }, (_, n) => '153/' + (8 + n))]);
    const { doorBlocksProjectile } = game.createTickSpellsProjectileDeps(0, 0, {});
    const getTile = (level, x, y) => game.getGameMap(level).tiles[y]?.[x];
    const deps = {
        getTile, doorBlocksProjectile,
        buildDroppedItem: (item, level, x, y) => ({ ...item, mapIndex: level, x, y }),
        resolveProjectileTeleporterTransport: (level, x, y, direction) => ({ level, x, y, direction }),
    };
    let passedThrough = 0;
    for (const { door, start, miscType, landing, doorNext, groundNext } of trace.throws) {
        const label = door + '/' + miscType;
        assert(required.delete(label), 'Unexpected door throw ' + label);
        const [level, x, y, dir] = start;
        assert.equal(level, 0);
        const dx = [0, 1, 0, -1][dir], dy = [-1, 0, 1, 0][dir];
        const tile = getTile(level, x + dx, y + dy);
        assert.equal(tile.state, 'Closed');
        assert.equal(tile.objects.find(o => o.category === 'Door')?.index, door);
        const projectile = { level, x, y, direction: ['NORTH', 'EAST', 'SOUTH', 'WEST'][dir],
            effect: 'physical', physicalItem: { category: 'Misc', typeId: miscType }, nextMoveAt: 0 };
        const state = { projectile, now: 0, openDoors: new Set(), openWalls: new Set(), floorItems: [] };
        const step = game.resolveProjectileTraversalStep(state, deps);
        if (landing === 'door') {
            assert.equal(doorNext & 0x3fff, 0x2808);
            assert.equal(step.kind, 'consumed', label);
            assert.equal(step.floorItems.length, 1, label);
            const [drop] = step.floorItems;
            assert.deepEqual([drop.x, drop.y, drop.typeId], [x + dx, y + dy, miscType], label);
        } else {
            assert.equal(landing, 'beyond');
            assert.equal(groundNext & 0x3fff, 0x2808);
            assert.equal(step.kind, 'advanced', label);
            state.projectile = { ...projectile, x: step.x, y: step.y };
            const beyond = game.resolveProjectileTraversalStep(state, deps);
            assert.deepEqual([beyond.kind, beyond.x, beyond.y], ['advanced', 4, 9], label);
            passedThrough++;
        }
    }
    assert.equal(required.size, 0);
    return { checked: trace.throws.length, passedThrough, stopped: trace.throws.length - passedThrough };
}

// The decoder and the checked-in archive can agree while the game still
// defaults a missing property or looks up the wrong entry. Query each consumer.
export function checkRuntimeTables(game, base, actions) {
    function check(actual, expected, label) {
        for (const [k, value] of Object.entries(expected)) {
            assert.deepEqual(actual?.[k], value, label + ' / ' + k);
        }
    }
    for (const [i, flags] of base.doorCharacteristics.entries()) {
        check(game.getDoorDefinition(i), {
            resistance: flags & 255, creaturesCanSeeThrough: !!(flags & 256),
            thrownItemsCanPassThrough: !!(flags & 512), animated: !!(flags & 1024),
        }, 'Door family ' + i);
    }
    const damage = ['Unconditional', 'Fire', 'Impact', 'Blunt', 'Sharp', 'Magic', 'Mental', 'Blast'];
    for (const [id, c] of base.creatures.entries()) {
        const flags = c.attributes;
        check(game.CREATURE_TYPES[id], {
            id, sizeOnTile: flags & 3, attackFromAllSides: !!(flags & 4), preferBackRow: !!(flags & 8),
            attackAnyChampion: !!(flags & 16), levitates: !!(flags & 32), nonMaterial: !!(flags & 64),
            absorbMissiles: !!(flags & 1024), seeInvisible: !!(flags & 2048), archenemy: !!(flags & 8192),
            baseHP: c.baseHealth, armor: c.defense, moveSpd: c.movementTicks, atkSpd: c.attackTicks,
            rawAttack: c.attack, poisonAttack: c.poisonAttack, dexterity: c.dexterity, originalAttackType: damage[c.byte22[2]],
            attackRange: c.ranges >> 12, smellRange: (c.ranges >> 8) & 15, sightRange: c.ranges & 15,
            fearResistance: (c.properties >> 4) & 15, experienceClass: (c.properties >> 8) & 15,
            wariness: c.properties >> 12, nextBehaviorUpdateAfterAttackTicks: c.word20 & 15,
            fireResistance: (c.resistances >> 4) & 15, poisonResistance: (c.resistances >> 8) & 15,
        }, 'Creature ' + id);
    }
    // These nine zero-terminated lists are stored in the game's drop order.
    const drops = [24, 15, 6, 4, 7, 18, 16, 9, 12].flatMap(id => [
        ...game.CREATURE_TYPES[id].fixedDrops.map(o => o.sourceObjectIndex | (o.random ? 0x8000 : 0)), 0,
    ]);
    assert.deepEqual(drops, base.creatureDroppings, 'Fixed and optional creature loot');
    for (const [i, w] of base.weapons.entries()) {
        check(game.getOriginalWeaponReference({ category: 'Weapon', typeId: i }), {
            weightKg: w.weight / 10, damage: w.strength, rawClass: w.weaponClass, kineticEnergy: w.kineticEnergy,
            shootDamage: w.attributes & 255, throwGraphic: (w.attributes >> 8) & 31,
        }, 'Weapon ' + i);
    }
    for (const [i, a] of base.cloths.entries()) {
        check(game.ARMOR_TYPES[i], { armor: a.defense, weight: a.weight / 10,
            sharpDefense: a.attributes & 7, isShield: !!(a.attributes & 128) }, 'Armor ' + i);
    }
    for (const [i, nutrition] of base.foodValues.entries()) {
        check(game.MISC_TYPES[i + 29], { nutrition }, 'Food ' + i);
    }
    const checked = new Set();
    function compareActions(item, index, label) {
        const options = game.getWeaponAttackOptions(item);
        const cls = actions.legalAttackClasses[index];
        const expected = index ? [cls.primaryAttack, ...cls.optionalAttacks] : [];
        assert.equal(options.length, expected.length, label + ' action count');
        expected.forEach(({ attackType, requiresCharges = false, masteryThreshold = 0 }, n) => {
            check(options[n], { attackType, requiresCharges, masteryThreshold }, label + ' action ' + n);
            check(options[n].attack, actions.attacks[attackType], label + ' action ' + attackType);
            checked.add(attackType);
        });
    }
    compareActions(undefined, 2, 'Empty hands');
    const starts = [['Misc', 127], ['Armor', 69], ['Weapon', 23], ['Potion', 2], ['Container', 1], ['Scroll', 0]];
    for (const [i, obj] of base.objects.entries()) {
        const [category, start] = starts.find(([, offset]) => i >= offset);
        const typeId = i - start, label = category + ' ' + typeId;
        assert.equal(game.getSourceItemAllowedSlotsMask(category, typeId), obj.allowedSlots, label + ' slots');
        assert.equal(game.getSourceItemAttackClass(category, typeId), obj.actionSetIndex, label + ' action set');
        compareActions({ category, typeId }, obj.actionSetIndex, label);
    }
    return { creatureTypes: base.creatures.length, doorFamilies: base.doorCharacteristics.length, weapons: base.weapons.length,
        armor: base.cloths.length, foods: base.foodValues.length, itemTypes: base.objects.length, actionTypes: checked.size };
}

export function createContentAudit({ data, w, definitions, text, records, entry, categories, dirs, game, report }) {
    const runtime = world(game);
    const seen = categories.map(() => new Set());
    const key = (x, y) => x + ',' + y;
    function take(link) {
        const category = (link >> 10) & 15;
        const index = link & 1023;
        const p = entry(category, index);
        assert(!seen[category].has(index), 'Repeated record ' + categories[category] + ' ' + index);
        seen[category].add(index);
        return { category, index, tilePos: dirs[link >> 14], p, attr: w(p + 2) };
    }
    function startMap(def, map, extra, limit) {
        const level = def.index;
        const counts = {
            tiles: 0, stairs: 0, pits: 0, trickWalls: 0, doors: 0, openDoors: 0, teleporters: 0, sensors: 0,
            wallLaunchers: 0, floorGenerators: 0, mirrors: 0,
            inscriptions: 0, scrolls: 0, groups: 0, monsters: 0, floorItems: 0, starterItems: 0,
            chestItems: 0, carriedItems: 0, waterskins: 0,
        };
        const row = { map: level, level: level + 1, status: 'checking', counts, mismatches: [] };
        report.levels.push(row);
        function equal(actual, expected, label) {
            if (!isDeepStrictEqual(actual, expected)) {
                row.mismatches.push({ label, expected, actual: actual ?? null });
            }
        }
        function fields(obj, expected, label) {
            for (const [field, value] of Object.entries(expected)) equal(obj?.[field], value, label + ' / ' + field);
        }
        const head = 44 + 16 * level;
        const ornament = w(head + 10), usage = w(head + 12);
        let cursor = extra;
        const slice = n => {
            const start = cursor;
            cursor += n;
            return [...data.subarray(start, cursor)];
        };
        const metadata = {
            allowedCreatureTypes: slice((usage >> 4) & 15),
            wallOrnamentIndices: slice(ornament & 15),
            floorOrnamentIndices: slice((ornament >> 8) & 15),
            doorOrnamentIndices: slice(usage & 15),
        };
        assert.equal(cursor, limit, 'Bad metadata span on map ' + level);
        fields(map.original.metadata, metadata, 'Ornaments and monsters');
        row.monsterTypes = metadata.allowedCreatureTypes;
        for (let type = 0; type < 27; type++) {
            equal(game.isCreatureAllowedOnMap(level, type), row.monsterTypes.includes(type), 'Allowed monster ' + type);
        }
        const doors = [];
        const monsters = runtime.buildCreatureInstancesForLevel(level);
        const items = runtime.buildFloorItemsForLevel(level);
        const starterGear = new Map();

        function tile(t, x, y, raw, label) {
            counts.tiles++;
            const type = tileTypes[raw >> 5];
            const globalX = x + def.mapOffset.x, globalY = y + def.mapOffset.y;
            const orientation = (raw & 8) ? 'NorthSouth' : 'WestEast';
            fields(t, { x, y, globalX, globalY, type }, label);
            if (type === 'Wall') {
                fields(t, { allowDecoN: !!(raw & 8), allowDecoE: !!(raw & 4),
                    allowDecoS: !!(raw & 2), allowDecoW: !!(raw & 1) }, label);
            } else if (type === 'Floor') {
                fields(t, { allowRandomDecoration: !!(raw & 8) }, label);
            } else if (type === 'Door') {
                counts.doors++;
                assert([0, 4].includes(raw & 7), 'Unexpected door state');
                const open = (raw & 7) === 0;
                if (open) doors.push([level, y, x].join(','));
                fields(t, { orientation, stateIndex: raw & 7, state: open ? 'Open' : 'Closed' }, label);
            } else if (type === 'Pit') {
                counts.pits++;
                fields(t, { open: !!(raw & 8), invisible: !!(raw & 4), imaginary: !!(raw & 1) }, label);
            } else if (type === 'TrickWall') {
                counts.trickWalls++;
                fields(t, { open: !!(raw & 4), imaginary: !!(raw & 1), allowRandomDecoration: !!(raw & 8) }, label);
            } else if (type === 'Stairs') {
                counts.stairs++;
                const up = !!(raw & 4), destMap = level + (up ? -1 : 1);
                const { mapOffset } = definitions[destMap];
                const destX = globalX - mapOffset.x, destY = globalY - mapOffset.y;
                fields(t, { orientation, up, direction: up ? 'Up' : 'Down', destMap, destX, destY,
                    destGlobalX: globalX, destGlobalY: globalY }, label);
                fields(game.getGameMap(destMap).tiles[destY]?.[destX],
                    { type: 'Stairs', up: !up, destMap: level, destX: x, destY: y }, label + ' reciprocal stairs');
            }
            const mirror = t.objects.find(o => o.category === 'Sensor' && o.type === 127);
            if (mirror) {
                const { equipment, inventory } = runtime.getChampionStarterLoadout(mirror.data);
                starterGear.set(key(x, y), [...Object.values(equipment), ...inventory]);
            }
        }

        function chain(link, objects, liveItems, label, kind) {
            let i = 0;
            while (link !== 0xfffe) {
                const record = take(link);
                assert(record.category >= 5, 'Invalid possession on ' + label);
                counts[kind]++;
                item(record, objects?.[i], liveItems?.[i], label + ' / ' + kind + ' ' + i, kind);
                link = w(record.p);
                i++;
            }
            if (objects) equal(objects.length, i, label + ' / archived count');
            equal(liveItems?.length ?? 0, i, label + ' / ' + kind + ' count');
        }
        function item({ category, index, tilePos, attr, p }, obj, live, label, kind) {
            const type = category === 8 ? (attr >> 8) & 127 : category === 7 ? 0 :
                category === 9 ? (w(p + 4) >> 1) & 3 : attr & 127;
            const source = { category: categories[category], index, tilePos };
            const effective = { category: source.category, typeId: type };
            if (kind === 'floorItems' || kind === 'chestItems') effective.tilePos = tilePos;
            if (category !== 7) source.type = type;
            if ([5, 6, 10].includes(category)) source.doNotDiscard = !!(attr & 128);
            if (category === 5 || category === 6) {
                source.cursed = !!(attr & 256);
                source.broken = !!(attr & (category === 5 ? 0x4000 : 0x2000));
            }
            if (category === 5) {
                source.poisoned = !!(attr & 512);
                source.charges = (attr >> 10) & 15;
                equal(live?.actionCharges ?? 0, source.charges, label + ' / weapon charges');
            } else if (category === 7) {
                counts.scrolls++;
                const textRef = attr & 1023;
                const offset = take(0x0800 | textRef).attr >> 3;
                const message = scrollLine(readText(w, text + offset * 2, records));
                equal(scrollLine(obj?.text), message, label + ' / scroll text');
                equal(scrollLine(live?.rawName), message, label + ' / playable scroll text');
            } else if (category === 8) {
                source.power = attr & 255;
                source.doNotDiscard = !!(attr & 32768);
                equal(live?.potionPower ?? 0, source.power, label + ' / potion power');
            } else if (category === 9) {
                chain(attr, obj?.contents, live?.containerContents, label, 'chestItems');
            } else if (category === 10 && type === 1) {
                counts.waterskins++;
                const charges = attr >> 14;
                source.waterskinStateIndex = charges;
                effective.waterCharges = charges;
                if (charges) {
                    // Filled waterskins use the browser's alternate ID.
                    effective.category = 'Potion';
                    effective.typeId = 24;
                }
            }
            if (kind !== 'carriedItems') fields(obj, source, label);
            fields(live, effective, label + ' / runtime');
        }

        function object(obj, t, link, origin) {
            const record = take(link);
            const { category, index, p, attr } = record;
            const label = origin + ' / ' + categories[category] + ' ' + index;
            const { x, y } = t;
            if (category === 0) {
                const doorType = (w(head + 14) >> ((attr & 1) ? 12 : 8)) & 15;
                fields(obj, { doorType, ornate: (attr >> 1) & 15,
                    openDirection: attr & 32 ? 'Vertical' : 'Horizontal',
                    hasButton: !!(attr & 64), destructFire: !!(attr & 128), destructChop: !!(attr & 256) }, label);
            } else if (category === 1) counts.teleporters++;
            else if (category === 2) {
                counts.inscriptions++;
                fields(obj, { visible: !!(attr & 1), text: readText(w, text + 2 * (attr >> 3), records) }, label);
            } else if (category === 3) {
                counts.sensors++;
                const wall = t.type === 'Wall' || t.type === 'TrickWall';
                const type = attr & 127, data = attr >> 7;
                const bits = w(p + 4), target = w(p + 6), multiple = target >> 4;
                fields(obj, { targetGlobalX: def.mapOffset.x + ((target >> 6) & 31),
                    targetGlobalY: def.mapOffset.y + (target >> 11) }, label);
                if (bits & 2048) fields(obj, { multipleValue: multiple }, label);
                if (wall && [7, 8, 9, 10, 14, 15].includes(type)) {
                    counts.wallLaunchers++;
                    fields(obj, { kineticEnergy: multiple & 255, stepEnergy: multiple >> 8 }, label);
                }
                if (!wall && type === 6) {
                    counts.floorGenerators++;
                    fields(obj, { generatedCreatureType: data, generatedCountRaw: (bits >> 7) & 7,
                        generatedCountRandomized: !!(bits & 1024), generatorHealthMultiplier: multiple & 15,
                        generatorTicks: multiple >> 4 }, label);
                }
                if (type === 127) {
                    counts.mirrors++;
                    fields(obj, { championGraphic: data }, label);
                }
                if ([4, 8, 11, 12, 13, 16, 17].includes(type) || (wall && type === 3)) {
                    fields(obj, { requiredObjectType: data }, label);
                }
            } else if (category === 4) {
                counts.groups++;
                const flags = w(p + 14), type = data[p + 4], positions = data[p + 5];
                const count = 1 + ((flags >> 5) & 3);
                const hp = Array.from({ length: count }, (_, i) => w(p + 6 + i * 2));
                fields(obj, { type, count, positions, hp, direction: dirs[(flags >> 8) & 3],
                    doNotDiscard: !!(flags & 1024) }, label);
                const group = monsters.filter(c => c.x === x && c.y === y && c.typeId === type);
                equal(group.length, count, label + ' / runtime group size');
                hp.forEach((currentHP, i) => {
                    counts.monsters++;
                    const cell = positions === 255 ? 'center' : cells[(positions >> (2 * i)) & 3];
                    fields(group[i], { currentHP, cell, alive: true, mapIndex: level }, label + ' / member ' + i);
                });
                chain(attr, undefined, group.flatMap(c => c.carriedItems ?? []), label, 'carriedItems');
            } else {
                const gear = starterGear.get(key(x, y));
                if (gear) {
                    counts.starterItems++;
                    // Slot selection is secondary to preserving the actual starting gear.
                    const i = gear.findIndex(o => o.category === obj.category && o.typeId === obj.type);
                    const [live] = i < 0 ? [] : gear.splice(i, 1);
                    item(record, obj, live, label, 'starterItems');
                } else {
                    counts.floorItems++;
                    const live = items.find(o => o.id === [level, x, y, categories[category], index].join('_'));
                    fields(live, { x, y, mapIndex: level }, label);
                    item(record, obj, live, label, 'floorItems');
                }
            }
        }
        function finish() {
            counts.openDoors = doors.length;
            equal([...game.buildDefaultOpenDoorsForLevel(level)].sort(), doors.sort(), 'Initially open doors');
            equal(items.length, counts.floorItems, 'Runtime floor item count');
            equal(monsters.length, counts.monsters, 'Runtime monster count');
            for (const [pos, gear] of starterGear) equal(gear.length, 0, 'Extra starter gear at ' + pos);
            row.status = row.mismatches.length ? 'failed' : 'passed';
        }
        return { tile, object, finish };
    }
    function finish() {
        report.totals = {};
        for (const { counts } of report.levels) {
            for (const [name, count] of Object.entries(counts)) report.totals[name] = (report.totals[name] ?? 0) + count;
        }
        let active = 0, unused = 0;
        for (const [category, name] of categories.entries()) {
            for (let i = 0; i < w(12 + category * 2); i++) {
                const used = w(entry(category, i)) !== 0xffff;
                assert.equal(seen[category].has(i), used, name + ' ' + i + ' active record coverage');
                if (used) active++;
                else unused++;
            }
        }
        report.records = { active, unused };
        const mismatches = report.levels.flatMap(row => row.mismatches);
        if (mismatches.length) assert.fail(mismatches.length + ' content discrepancies. First: ' + JSON.stringify(mismatches[0]));
    }
    return { startMap, finish };
}
