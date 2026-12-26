// This module has no Node dependencies. Start with a fresh store in a private process or page.
// In the optional monster run, preload the store while the seeded RNG is installed,
// because the monster runtime captures the random function during initialization.
const initialSeed = 127;

export function campaignClock() {
    let seed = initialSeed;
    let now = 1700000000000;
    return {
        reset() { seed = initialSeed; now = 1700000000000; },
        now: () => now,
        advance() { now += 240; return now; },
        random() {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        },
    };
}

export function runCampaign(game, assert, { monsters = false, clock = campaignClock(), onStairs } = {}) {
    const s = game.useStore.getState;
    clock.reset();
    const oldNow = Date.now, oldRandom = Math.random;
    let now = clock.now();
    const directions = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
    const deltas = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const level = () => s().level;
    const x = () => s().position[1];
    const y = () => s().position[0];
    const face = () => directions.indexOf(s().direction);
    const tile = (a, b) => game.getGameMap(level()).tiles[b]?.[a];
    const pos = () => [level(), x(), y(), s().direction];
    const dirTo = (a, b) => deltas.findIndex(([dx, dy]) => x() + dx === a && y() + dy === b);
    const key = (a, b) => [level(), b, a].join(',');
    const sensors = () => game.getMapMechanisms(level());
    const here = (a, b) => x() === a && y() === b;
    const front = (a, b) => dirTo(a, b) === face();
    const ground = () => s().floorItems.filter(o => o.mapIndex === level());
    const enemies = (a, b) => s().creatures.filter(c => c.alive && c.mapIndex === level() && c.x === a && c.y === b);
    const pack = (id = 16) => s().championInventories[id];
    const trace = [];

    function record(event, details = '') {
        const row = { tick: s().elapsedGameTimeTicks, position: pos(), event, details };
        trace.push(row);
        if (event === 'stairs')
            onStairs?.(row);
    }

    // Only the optional replay calls the full frame including autonomous combat.
    // Both modes drive a fixed logical timer tick rather than a rendering clock.
    function ticks(n = 1) {
        for (let i = 0; i < n; i++) {
            if (monsters)
                fieldMedicine();
            now = clock.advance();
            if (monsters) {
                s().tickGameplayFrame(0.24, now);
            } else {
                if (s().projectiles.length || s().activePoisonClouds.length)
                    s().tickSpells(now);
                s().tickDoors(0.24);
                s().tickFrame(0.24, now);
            }
            assert.notEqual(s().gamePhase, 'game_over');
            if (level() > 0)
                assert.equal(s().party.length, 4, 'Champion died at ' + pos());
        }
    }

    function waitMove() {
        for (let i = 0; s().movementCooldown > 0; i++) {
            assert(i < 100, 'Movement lock');
            ticks();
        }
    }

    function turn(dir) {
        assert(dir >= 0 && dir < 4, 'No facing to target');
        for (let i = 0; face() !== dir; i++) {
            assert(i < 2 && tile(x(), y()).type !== 'Stairs', 'Cannot turn here');
            if ((dir - face() + 4) % 4 === 3)
                s().turnLeft();
            else
                s().turnRight();
        }
    }

    // Plan shortest walks from the current map. Steps still have to succeed via
    // the store. Leave stairs, active transporters and pits to explicit waypoints.
    function traversable(a, b, goal) {
        const t = tile(a, b);
        if (!t || t.type === 'Wall')
            return false;
        if (level() === 9 && a >= 22 && a <= 24 && b >= 14 && b <= 18 && t.type === 'Teleporter')
            return goal;
        if (level() === 11 && enemies(a, b).some(o => o.typeId === 19))
            return false;
        if (!monsters && level() === 7 && enemies(a, b).some(o => o.typeId === 8))
            return false;
        if (t.type === 'Stairs')
            return goal;
        if (t.type === 'Pit' && s().openPits.has(key(a, b)))
            return goal;
        if (t.type === 'Teleporter' && s().openTeleporters.has(key(a, b))) {
            const tp = t.objects.find(o => o.category === 'Teleporter');
            if (!['Creatures', 'Items'].includes(tp?.scope))
                return goal;
        }
        if (t.type === 'Door')
            return s().openDoors.has(key(a, b)) || t.objects.some(o => o.category === 'Door' && o.hasButton);
        if (t.type === 'TrickWall')
            return t.imaginary || t.open || s().openWalls.has(key(a, b));
        return true;
    }

    function paths(a, b, dodge = false) {
        const path = new Map([[x() + ',' + y(), []]]);
        for (const [at, p] of path) {
            const [u, v] = at.split(',').map(Number);
            for (const [dx, dy] of deltas) {
                const tx = u + dx, ty = v + dy;
                const id = tx + ',' + ty;
                const goal = tx === a && ty === b;
                if (path.has(id) || (dodge && !goal && enemies(tx, ty).length) || !traversable(tx, ty, goal))
                    continue;
                path.set(id, [...p, [tx, ty]]);
                if (goal)
                    return path;
            }
        }
        return path;
    }

    // Swing or chop with the front row. Ghosts need a spell.
    function fight(a, b) {
        turn(dirTo(a, b));
        for (let i = 0; enemies(a, b).length; i++) {
            if (monsters && s().freezeLifeRemainingTicks > 0 && s().freezeLifeRemainingTicks <= 10 && !s().championCombat[22]?.cooldown && pack(22).some(o => o.rawName === 'Magical Box (Green)'))
                freeze(22);
            if (!monsters && i > 0 && i % 530 === 0)
                rest(290);
            if (monsters && i % 36 === 0 && enemies(a, b).some(o => o.typeId !== 8 && o.typeId !== 18)) {
                if (s().championVitals[5].mana >= 11 && !s().championCombat[5]?.cooldown)
                    cast(5, 'lo des ven');
            }
            assert(i < 1600, 'Unable to defeat enemy ' + [a, b]);
            if (enemies(a, b).some(o => o.typeId === 8)) {
                if (!monsters) {
                    cast(5, 'lo des ew');
                    ticks(9);
                    continue;
                }
                if (s().championEquipment[3].rightHand?.rawName === 'Vorpal Blade') {
                    s().attackFront(3);
                    ticks();
                    continue;
                }
                const wizard = [5, 22].find(id => s().championVitals[id].mana >= game.getOriginalPreparedRuneManaCost(['lo', 'des', 'ew']) && !s().championCombat[id]?.cooldown);
                if (wizard) {
                    cast(wizard, 'lo des ew');
                    ticks(5);
                }
                else
                    ticks();
                continue;
            }
            for (const id of [16, 3])
                if (enemies(a, b).length)
                    s().attackFront(id, level() >= 3 && s().championEquipment[id].rightHand?.rawName === 'Axe' ? 2 : undefined);
            if (monsters && level() >= 2 && enemies(a, b).length && !s().freezeLifeRemainingTicks && (tile(x(), y()).type === 'Floor' || level() === 3 && (here(5, 24) || here(0, 4)))) {
                if (level() >= 3) {
                    const previous = trace.findLast(row => row.event === 'move' && row.position[0] === level() && dirTo(row.position[1], row.position[2]) >= 0 && !enemies(row.position[1], row.position[2]).length);
                    const prior = previous?.position;
                    if (prior && dirTo(prior[1], prior[2]) !== -1 && !enemies(prior[1], prior[2]).length && (tile(prior[1], prior[2]).type === 'Floor' || (level() === 3 && (prior[1] === 5 && prior[2] === 24 || prior[1] === 0 && prior[2] === 4) && s().openDoors.has(key(prior[1], prior[2]))))) {
                        turn(dirTo(prior[1], prior[2]));
                        s().moveForward();
                        waitMove();
                        record('retreat', prior.slice(1, 3));
                        ticks(3);
                        return false;
                    }
                }
                const rearX = x() * 2 - a, rearY = y() * 2 - b;
                if (['Floor', 'Door'].includes(tile(rearX, rearY)?.type) && !enemies(rearX, rearY).length
                    && (tile(rearX, rearY).type !== 'Door' || s().openDoors.has(key(rearX, rearY)))) {
                    s().moveBackward();
                    waitMove();
                    if (here(rearX, rearY)) {
                        record('retreat', [rearX, rearY]);
                        ticks(4);
                        return false;
                    }
                }
            }
            ticks();
        }
        record('combat', [a, b]);
    }

    function step(a, b) {
        waitMove();
        const origin = level();
        const t = tile(a, b);
        if (monsters && level() > 0 && level() !== 7 && level() !== 8 && !(level() === 3 && y() < 8) && [16, 3].some(id => s().championVitals[id].hp < 55 || s().championVitals[id].stamina < 150)
            && !s().creatures.some(c => c.alive && c.mapIndex === level() && Math.abs(c.x - x()) + Math.abs(c.y - y()) <= 4)
            && tile(x(), y()).type === 'Floor')
            rest(200);
        if (t.type === 'Door' && !s().openDoors.has(key(a, b))) {
            turn(dirTo(a, b));
            assert(t.objects.some(o => o.category === 'Door' && o.hasButton), 'Locked');
            s().toggleDoor(a, b);
            ticks();
            assert(s().openDoors.has(key(a, b)), 'Door failed to open');
            record('door', [a, b]);
        }
        if (monsters && level() >= 2 && level() !== 7 && !(level() === 3 && b === 30)) {
            const dx = a - x(), dy = b - y();
            for (let i = 1; i <= 5; i++) {
                const tx = x() + i * dx, ty = y() + i * dy;
                if (!traversable(tx, ty, false))
                    break;
                if (enemies(tx, ty).some(o => o.typeId !== 18)) {
                    const reserve = game.getOriginalPreparedRuneManaCost(['lo', 'ful', 'ir']);
                    if (i >= 2 && s().championVitals[5].mana >= reserve && !s().championCombat[5]?.cooldown) {
                        turn(dirTo(a, b));
                        cast(5, level() >= 3 ? 'lo des ven' : 'lo ful ir');
                        ticks(2);
                    }
                    break;
                }
            }
        }
        if (enemies(a, b).length && fight(a, b) === false)
            return false;
        const dir = dirTo(a, b);
        assert(dir >= 0, 'Unreachable step');
        if (tile(x(), y()).type === 'Stairs')
            assert.equal(dir, face(), 'Incorrect stair exit');
        else
            turn(dir);
        s().moveForward();
        waitMove();
        record('move', [origin, a, b]);
        if (t.type === 'Stairs') {
            const link = game.STAIR_CONNECTIONS.find(st => st.fromLevel === origin && st.fromX === a && st.fromY === b);
            assert.deepEqual(pos(), [link.toLevel, link.toX, link.toY, link.dir]);
            record('stairs', origin + ' -> ' + level());
        } else if (level() !== origin || !here(a, b)) {
            assert(['Teleporter', 'Pit'].includes(t.type), 'Blocked step ' + [a, b]);
            record('transport', [origin, a, b]);
        }
    }

    function go(a, b) {
        const start = level();
        for (let count = 0; !here(a, b); count++) {
            assert(count < 200, 'Replanning loop at ' + pos());
            const dodge = monsters && (level() === 7 || level() === 8 || level() === 9 && y() >= 19 || level() === 10 && y() >= 19 || level() === 11);
            const p = (dodge ? paths(a, b, true).get(a + ',' + b) : null) ?? paths(a, b).get(a + ',' + b);
            if (monsters && !p?.length && level() === 11 && count < 100) {
                ticks(2);
                continue;
            }
            assert(p?.length, 'No path from ' + pos() + ' to ' + [a, b]);
            for (const [u, v] of dodge ? p.slice(0, 1) : p) {
                if (!traversable(u, v, u === a && v === b))
                    break;
                if (step(u, v) === false)
                    break;
                if (start !== level() || !here(u, v)) {
                    assert(u === a && v === b, 'Unexpected transport');
                    return;
                }
            }
        }
    }

    function wall(a, b, orientation) {
        const d = directions.indexOf(orientation.toUpperCase());
        const [dx, dy] = deltas[d];
        go(a + dx, b + dy);
        turn((d + 2) % 4);
        assert(front(a, b));
    }

    function recruit(id) {
        const p = game.getChampionStartPositions().find(p => p.portraitId === id);
        wall(p.x, p.y, p.wallFace);
        s().openMirror(id);
        assert.equal(s().activeMirrorChampionId, id);
        s().addToParty(game.getChampionById(id), 'resurrect');
        assert(s().party.some(c => c.id === id));
        record('recruit', game.getChampionById(id).name);
    }

    function take(a, b, name, id = 16) {
        const item = ground().find(i => i.x === a && i.y === b && i.rawName === name);
        assert(item, 'Missing ' + name + ' at ' + [a, b]);
        if (!here(a, b) && !front(a, b)) {
            if (tile(a, b).type === 'Wall')
                wall(a, b, item.tilePos);
            else
                go(a, b);
        }
        assert(s().pickupItemToChampion(item.id, id), 'Pickup ' + name);
        assert(pack(id).some(o => o.id === item.id));
        record('pickup', name + ' ' + [a, b]);
    }

    function unlock(index, name, id = 16) {
        const m = sensors().find(m => m.sensorIndex === index);
        wall(m.x, m.y, m.face);
        const item = pack(id).find(i => i.rawName === name);
        assert(item, 'Missing key ' + name);
        assert(s().useItemOnFrontWall(id, item.id, 'inventory'), 'Use ' + name + ' on ' + index);
        ticks(2);
        record('use', name + ' on ' + index);
    }

    function button(index, wait = 2) {
        const m = sensors().find(m => m.sensorIndex === index);
        wall(m.x, m.y, m.face);
        s().activateWallSensor(level(), m.x, m.y, index);
        ticks(wait);
        record('sensor', index);
    }

    function drop(name, id = 16) {
        const o = pack(id).find(o => o.rawName === name);
        assert(o && s().dropCarriedItem(id, o.id, 'inventory'));
        assert(ground().some(i => i.id === o.id && here(i.x, i.y)));
        record('drop', name);
    }

    function rest(n) {
        s().sleep();
        assert(s().sleeping);
        if (!monsters) {
            ticks(n);
            s().wakeUp();
            assert(!s().sleeping);
            record('sleep', n);
            return;
        }
        let actual = 0;
        while (s().sleeping && actual < n) {
            ticks();
            actual++;
        }
        if (s().sleeping)
            s().wakeUp();
        if (actual < n)
            record('interrupted', [actual, n]);
        assert(!s().sleeping);
        record('sleep', actual);
    }

    function deposit(name, id = 16) {
        const o = pack(id).find(o => o.rawName === name);
        assert(o && s().dropCarriedItemInFront(id, o.id, 'inventory'));
        ticks(2);
        record('deposit', name);
    }

    function chest(a, b, ...names) {
        take(a, b, 'Chest');
        const bag = pack().find(o => o.rawName === 'Chest');
        for (const name of names) {
            const content = pack().find(o => o.id === bag.id).containerContents.find(i => i.rawName === name);
            assert(content);
            s().takeContainerItem(16, bag.id, content.id);
            assert(pack().some(o => o.id === content.id));
            record('unpack', name);
        }
        drop('Chest');
    }

    function toss(name, id = 16) {
        const o = pack(id).find(o => o.rawName === name);
        assert(o && s().throwCarriedItem(id, o.id, 'inventory'));
        ticks(12);
        record('throw', name);
    }

    function chop(a, b) {
        turn(dirTo(a, b));
        assert(tile(a, b).objects.some(o => o.category === 'Door' && o.destructChop));
        for (let i = 0; !s().openDoors.has(key(a, b)); i++) {
            assert(i < 200, 'Failed to break door');
            s().attackFront(16);
            ticks();
        }
        assert(s().brokenDoors.has(key(a, b)));
        record('chop', [a, b]);
    }

    function eat(a, b, name, id) {
        take(a, b, name, id);
        const item = pack(id).find(o => o.rawName === name);
        const prev = s().championVitals[id].food;
        s().useItem(id, item.id);
        assert(s().championVitals[id].food > prev);
        record('eat', [id, name]);
    }

    function cast(id, formula) {
        const ids = formula.split(' ');
        const cost = game.getOriginalPreparedRuneManaCost(ids);
        assert(cost > 0);
        assert(s().spendPreparedSpellMana(id, cost), 'Not enough mana');
        s().castSpell(id, ids);
        record('spell', [id, formula, cost, s().lastCastResult?.success]);
    }

    function drink(id) {
        const item = pack(id).find(i => i.rawName === 'Waterskin');
        const prev = s().championVitals[id].water;
        assert(item?.waterCharges > 0);
        s().useItem(id, item.id);
        assert(s().championVitals[id].water > prev);
        record('drink', id);
    }

    function harvest(a, b, name = 'Worm Round') {
        while (ground().some(o => o.rawName === name && o.x === a && o.y === b)) {
            const lowest = s().party.slice().sort((l, r) => s().championVitals[l.id].food - s().championVitals[r.id].food)[0].id;
            if (s().championVitals[lowest].food > 1300)
                break;
            eat(a, b, name, lowest);
        }
    }

    function refill(a, b, orientation) {
        wall(a, b, orientation);
        for (const id of [16, 3, 5, 22]) {
            const prev = s().championVitals[id].water;
            s().drinkFromFountain(id);
            if (monsters && level() === 4) {
                s().drinkFromFountain(id);
                s().drinkFromFountain(id);
            }
            assert(s().championVitals[id].water >= prev && s().championVitals[id].water > 1000);
            const item = pack(id).find(i => i.rawName === 'Waterskin');
            if (item) {
                s().fillWaterContainer(id, item.id);
                assert.equal(pack(id).find(i => i.id === item.id).waterCharges, item.waterMaxCharges);
            }
        }
        record('water', [a, b]);
    }

    // Cross a pulsing teleporter during its inactive window.
    function cycle(a, b, c) {
        for (let i = 0; i < 9 && !s().openTeleporters.has(key(a, b)); i++)
            ticks();
        assert(s().openTeleporters.has(key(a, b)));
        for (let i = 0; i < 9 && s().openTeleporters.has(key(a, b)); i++)
            ticks();
        assert(!s().openTeleporters.has(key(a, b)));
        step(a, b);
        step(a, c);
    }

    function reverseStair() {
        const link = game.STAIR_CONNECTIONS.find(st => st.fromLevel === level() && st.fromX === x() && st.fromY === y());
        s().moveBackward();
        waitMove();
        assert.deepEqual(pos(), [link.toLevel, link.toX, link.toY, link.dir]);
        record('stairs', link.fromLevel + ' -> ' + level());
    }

    function disrupt(a, b) {
        turn(dirTo(a, b));
        for (let i = 0; enemies(a, b).length; i++) {
            assert(i < 25, 'Spell failed repeatedly');
            if (s().championVitals[5].mana < 12 && s().championVitals[22].mana < 12) {
                rest(100);
                continue;
            }
            cast(s().championVitals[5].mana >= 12 ? 5 : 22, 'lo des ew');
            ticks(12);
        }
    }

    function feed(id, name) {
        const item = pack().find(i => i.rawName === name);
        const prev = s().championVitals[id].food;
        if (id !== 16)
            s().giveItem(16, id, item.id);
        s().useItem(id, item.id);
        assert(s().championVitals[id].food > prev);
        record('eat', [id, name]);
    }

    function dragon() {
        assert(here(23, 9) && level() === 13);
        assert.equal(enemies(24, 9)[0]?.currentHP, 2700);
        turn(1);
        for (let i = 0; enemies(24, 9).length; i++) {
            assert(i < 7000, 'Dragon survived');
            if ([16, 3].some(id => s().championVitals[id].stamina < 440)) {
                rest(180);
                continue;
            }
            for (const id of [16, 3])
                if (enemies(24, 9).length)
                    s().attackFront(id, 13);
            if (i % 45 === 0 && enemies(24, 9).length && s().championVitals[5].mana >= 11)
                cast(5, 'lo des ven');
            ticks();
        }
        record('combat', [24, 9]);
        record('dragon', 'defeated');
    }

    function staffAction(name) {
        const hand = s().championEquipment[16].rightHand;
        const action = game.getWeaponAttackOptions(hand).find(action => action.enumName === name);
        assert(action);
        s().attackFront(16, action.attackType);
        record(name.toLowerCase(), [x() + deltas[face()][0], y() + deltas[face()][1]]);
    }

    function checkpoint(map, label) {
        assert.equal(level(), map, label);
        record('checkpoint', label);
    }

    function obtainDrop(name) {
        for (let i = 0; i < 80; i++) {
            const item = ground().find(o => o.rawName === name && paths(o.x, o.y).has(o.x + ',' + o.y));
            if (item) {
                take(item.x, item.y, name);
                return;
            }
            const carrier = s().creatures.find(o => o.mapIndex === level() && o.alive && o.carriedItems?.some(v => v.rawName === name) && paths(o.x, o.y).has(o.x + ',' + o.y));
            assert(carrier, 'No accessible carrier for ' + name);
            go(carrier.x, carrier.y);
        }
        assert.fail('Unable to recover ' + name);
    }

    function freeze(id) {
        const box = pack(id).find(o => o.rawName === 'Magical Box (Green)');
        assert(box);
        const hand = s().championEquipment[id].rightHand;
        if (hand)
            s().unequipItem(id, 'rightHand');
        s().equipItem(id, 'rightHand', box.id);
        const action = game.getWeaponAttackOptions(box).find(o => o.enumName === 'Freeze Life');
        assert(action);
        const before = s().freezeLifeRemainingTicks;
        s().attackFront(id, action.attackType);
        assert(s().freezeLifeRemainingTicks > before, 'Freeze Life failed');
        if (hand)
            s().equipItem(id, 'rightHand', hand.id);
        record('freeze', s().freezeLifeRemainingTicks);
    }

    function changeWeapon(id, name) {
        s().unequipItem(id, 'rightHand');
        const weapon = pack(id).find(o => o.rawName === name);
        assert(weapon, 'Missing weapon ' + name);
        s().equipItem(id, 'rightHand', weapon.id);
        assert.equal(s().championEquipment[id].rightHand?.id, weapon.id);
        record('equip', name);
    }

    function fieldMedicine() {
        if (level() < 2 || s().sleeping || s().gamePhase !== 'exploration')
            return;
        const initialFront = s().party[0].id;
        if (s().championVitals[initialFront].hp + 24 < s().championVitals[s().party[1].id].hp) {
            s().reorderParty(0, 1);
            record('switch', [initialFront, s().party[0].id]);
        }
        const hand = () => s().championEquipment[22].rightHand;
        // Start full-party stamina support after coming off the entry stairs.
        const deep = level() >= 10 && !(level() === 10 && here(4, 0));
        if (hand()?.typeId === 20 && s().championVitals[22].mana >= 5 && !s().championCombat[22]?.cooldown) {
            const exhausted = level() === 3 && y() <= 12 && [16, 3].some(id => s().championVitals[id].stamina < 280) || deep && [16, 3, 5, 22].some(id => s().championVitals[id].stamina < 130);
            cast(22, exhausted ? 'lo ya' : 'lo vi');
        }
        const field = hand()?.typeId === 11 ? 'stamina' : 'hp';
        const id = (deep || level() >= 4 && field === 'hp' ? [16, 3, 5, 22] : [16, 3]).sort((a, b) => s().championVitals[a][field] - s().championVitals[b][field])[0];
        if (hand()?.typeId === 11 || (hand()?.typeId === 14 && (s().championVitals[id].hp < 53 || deep && [16, 3, 5, 22].some(id => s().championVitals[id].stamina < 130) || level() === 3 && y() <= 12 && [16, 3].some(id => s().championVitals[id].stamina < 280)))) {
            const potion = hand();
            s().unequipItem(22, 'rightHand');
            if (id !== 22)
                s().giveItem(22, id, potion.id);
            s().useItem(id, potion.id);
            if (id !== 22)
                s().giveItem(id, 22, potion.id);
            s().equipItem(22, 'rightHand', potion.id);
            record(field === 'hp' ? 'heal' : 'stamina', [id, s().championVitals[id][field]]);
        }
    }

    // Cross the dragon hall without spending spell mana on ordinary encounters.
    function dart(a, b) {
        for (let count = 0; !here(a, b); count++) {
            assert(count < 75, 'loop ' + pos());
            waitMove();
            let p = paths(a, b, true).get(a + ',' + b);
            if (!p?.length || enemies(...p[0]).length) {
                ticks(2);
                continue;
            }
            const [u, v] = p[0];
            turn(dirTo(u, v));
            s().moveForward();
            waitMove();
            record('move', [13, u, v]);
            if (level() !== 13) {
                const link = game.STAIR_CONNECTIONS.find(st => st.fromLevel === 13 && st.fromX === u && st.fromY === v);
                assert.deepEqual(pos(), [link.toLevel, link.toX, link.toY, link.dir]);
                record('stairs', '13 -> ' + level());
                return;
            }
            assert(here(u, v));
        }
    }

    // Plan a walk adjacent to every open exit. The bit mask tracks exits that
    // can be caged from each square. Replan if Chaos relocates.
    function trap() {
        for (let hop = 0; hop < 220; hop++) {
            const boss = s().creatures.find(c => c.mapIndex === 12 && c.typeId === 23 && c.alive);
            assert(boss);
            const open = (a, b) => traversable(a, b, false) && (tile(a, b).type !== 'Door' || s().openDoors.has(key(a, b)));
            const exits = deltas.map(([dx, dy]) => [boss.x + dx, boss.y + dy]).filter(([a, b]) => open(a, b) && !s().activeFluxcages.some(g => g.level === 12 && g.x === a && g.y === b && g.expiresAt > now));
            const castAt = exits.find(([a, b]) => dirTo(a, b) !== -1);
            if (castAt || !exits.length && dirTo(boss.x, boss.y) !== -1) {
                if (s().championCombat[16]?.cooldown > 0) {
                    ticks();
                    continue;
                }
                turn(dirTo(...(castAt ?? [boss.x, boss.y])));
                staffAction(castAt ? 'Fluxcage' : 'Fuse');
                if (s().gamePhase === 'endgame')
                    return [boss.x, boss.y];
                continue;
            }
            if (s().movementCooldown > 0) {
                ticks();
                continue;
            }
            const q = [[x(), y(), -1, 0]], seen = new Set();
            let move = -1;
            for (const [a, b, first, mask] of q) {
                let flags = mask;
                exits.forEach(([cx, cy], i) => { if (Math.abs(a - cx) + Math.abs(b - cy) === 1)
                    flags |= 1 << i; });
                if (flags === (1 << exits.length) - 1 && Math.abs(boss.x - a) + Math.abs(boss.y - b) === 1) {
                    move = first;
                    break;
                }
                const k = [a, b, flags].join(',');
                if (seen.has(k))
                    continue;
                seen.add(k);
                for (const [dir, [dx, dy]] of deltas.entries()) {
                    if (!open(a + dx, b + dy) || enemies(a + dx, b + dy).length)
                        continue;
                    q.push([a + dx, b + dy, first === -1 ? dir : first, flags]);
                }
            }
            if (move === -1 && Math.abs(boss.x - x()) + Math.abs(boss.y - y()) > 5) {
                const p = paths(boss.x, boss.y, true).get(boss.x + ',' + boss.y);
                if (p?.length)
                    move = dirTo(...p[0]);
            }
            if (move === -1) {
                ticks();
                continue;
            }
            turn(move);
            s().moveForward();
            record('move', [12, x(), y()]);
        }
        assert.fail('Failed trap');
    }

    function summarize(error) {
        const levels = [...new Set(trace.map(row => row.position[0]))];
        const counts = {};
        for (const row of trace)
            counts[row.event] = (counts[row.event] ?? 0) + 1;
        const summary = {
            seed: initialSeed,
            limitations: [
                monsters ? 'TypeScript store with autonomous monster turns and scripted tactics.' : 'Assisted TypeScript store test. No autonomous monster turns.',
                'Deterministic clock, RNG and map-aware navigation. No UI or emulator inputs.',
                monsters ? 'Stop on the first lost champion or unmet route check.' : 'One winning route. Optional puzzles and alternate endings are outside this run.'
            ],
            levels,
            elapsedGameTimeTicks: s().elapsedGameTimeTicks,
            gamePhase: s().gamePhase,
            party: s().party.map(c => ({ id: c.id, name: c.name, hp: s().championVitals[c.id].hp })),
            counts
        };
        if (error) {
            summary.failure = {
                message: error.message,
                position: pos(),
                nearby: s().creatures.filter(c => c.alive && c.mapIndex === level() && Math.abs(c.x - x()) + Math.abs(c.y - y()) <= 3)
                    .map(c => ({ type: c.typeId, x: c.x, y: c.y, hp: c.currentHP }))
            };
        }
        return { ...summary, trace };
    }

    function replay() {
        s().enterDungeon();

        checkpoint(0, 'Hall of Champions');
        for (const id of [16, 3, 5, 22])
            recruit(id);
        go(6, 9);
        go(3, 15);

        checkpoint(1, 'Keys, pressure plates and thrown objects');
        take(0, 2, 'Gold Key');
        unlock(552, 'Gold Key');
        take(1, 9, 'Topaz Key');
        unlock(3, 'Topaz Key');
        button(2);
        button(0);
        take(7, 9, 'Gold Key');
        take(7, 9, 'Leather Boots');
        unlock(1, 'Gold Key');
        take(8, 5, 'Emerald Key');
        take(8, 5, 'Arrow');
        go(2, 15);
        go(2, 16);
        take(4, 16, 'Rock');
        unlock(45, 'Emerald Key');
        take(14, 7, 'Solid Key');
        take(15, 10, 'Iron Key');
        unlock(5, 'Iron Key');
        unlock(6, 'Solid Key');
        take(8, 3, 'Gold Key');
        unlock(44, 'Gold Key');
        go(15, 1);
        go(14, 1);
        go(17, 1);
        go(20, 1);
        go(20, 4);
        take(13, 5, 'Gold Key');
        unlock(43, 'Gold Key');
        go(25, 1);
        drop('Rock');
        go(30, 3);
        take(30, 1, 'Gold Key');
        go(31, 1);
        unlock(4, 'Gold Key');
        go(25, 3);
        drop('Leather Boots');
        take(31, 6, 'Iron Key');
        unlock(49, 'Iron Key');
        take(31, 10, 'Key Of B');
        unlock(50, 'Key Of B');
        rest(160);
        button(51);
        go(20, 16);
        go(18, 16);
        button(53);
        button(54);
        go(18, 21);
        go(12, 16);
        turn(1);
        deposit('Arrow');
        take(13, 14, 'Gold Key');
        go(14, 14);
        unlock(57, 'Gold Key');
        take(30, 19, 'Copper Coin');
        unlock(10, 'Copper Coin');
        button(512);
        button(517);
        if (monsters)
            rest(210);
        go(6, 26);

        checkpoint(2, 'Four gold keys and first Ra Key');
        if (monsters) {
            s().unequipItem(22, 'pocket1');
            s().equipItem(22, 'rightHand', pack(22).find(o => o.typeId === 20).id);
        }
        rest(260);
        take(17, 28, 'Gold Key');
        if (monsters) {
            go(19, 23);
            turn(1);
            s().toggleDoor(20, 23);
            ticks(5);
            rest(500);
        }
        button(79);
        take(0, 10, 'Gold Key');
        chest(16, 13, 'Gold Coin', 'Gold Coin');
        rest(250);
        take(7, 6, 'Arrow');
        button(86);
        button(88);
        turn(0);
        toss('Arrow');
        button(93);
        go(14, 3);
        take(22, 5, 'Gold Key');
        button(103);
        go(15, 3);
        go(16, 6);
        go(20, 14);
        drop('Gold Coin');
        button(97);
        ticks(2);
        take(20, 12, 'Gold Coin');
        button(102);
        take(26, 1, 'Blue Gem');
        rest(320);
        go(20, 12);
        turn(2);
        toss('Gold Coin');
        unlock(100, 'Blue Gem');
        ticks(2);
        take(25, 17, 'Gold Key');
        take(20, 14, 'Gold Coin');
        unlock(80, 'Gold Coin');
        assert(!s().openDoors.has(key(9, 13)), 'First coin opened the door');
        unlock(80, 'Gold Coin');
        ticks(2);
        assert(s().openDoors.has(key(9, 13)), 'Second coin did not open the door');
        for (const i of [11, 12, 13])
            unlock(i, 'Gold Key');
        take(28, 30, 'Ra Key');
        unlock(46, 'Gold Key');
        go(25, 21);

        checkpoint(3, 'Worms and timed door');
        go(23, 30);
        chop(22, 30);
        eat(23, 31, 'Cheese', 3);
        take(23, 31, 'Waterskin', 3);
        take(23, 31, 'Axe', 3);
        s().equipItem(3, 'rightHand', pack(3).find(o => o.rawName === 'Axe').id);
        go(17, 30);
        button(106, 0);
        go(13, 30);
        take(10, 30, 'Gold Key');
        if (monsters) {
            rest(300);
            go(9, 24);
            go(14, 26);
            harvest(10, 24);
            rest(500);
            go(15, 27);
            turn(1);
            cast(5, 'lo des ven');
            ticks(12);
            go(16, 24);
            rest(410);
            go(16, 21);
            go(17, 21);
            go(18, 20);
            unlock(177, 'Gold Key');
            go(30, 7);
            eat(6, 18, 'Drumstick', 5);
            rest(410);
            go(7, 24);
            go(5, 25);
            go(5, 24);
            go(5, 23);
            go(5, 25);
            turn(0);
            s().toggleDoor(5, 24);
            ticks(12);
            rest(360);
            go(4, 23);
            harvest(4, 23);
            harvest(5, 23);
            harvest(5, 24);
            drink(3);
            rest(460);
            eat(0, 8, 'Drumstick', 22);
            take(10, 9, 'Bow');
            take(10, 8, 'Gold Coin');
            harvest(5, 26);
            harvest(4, 19);
            go(0, 3);
            chop(0, 4);
            go(7, 3);
            rest(350);
            turn(2);
            cast(22, 'lo ya ir');
            cast(5, 'lo oh ew sar');
            assert(s().throwCarriedItem(16, pack().find(o => o.rawName === 'Gold Coin').id, 'inventory'));
            record('throw', 'Gold Coin');
            function corridor() {
                if (pack(3).some(o => o.rawName === 'Waterskin' && o.waterCharges >= 2))
                    for (const id of [5, 22]) {
                        const skin = pack(3).find(o => o.rawName === 'Waterskin');
                        s().giveItem(3, id, skin.id);
                        drink(id);
                        s().giveItem(id, 3, skin.id);
                    }
                const lane = [...paths(5, 25).get('5,25').slice().reverse(), [7, 3], [6, 3], [5, 3], [4, 3], [3, 3], [2, 3], [1, 3], [0, 3], [0, 4], [0, 5], [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 6]];
                const at = () => lane.findIndex(([a, b]) => here(a, b));
                const move = (p) => {
                    const [a, b] = p;
                    turn(dirTo(a, b));
                    s().moveForward();
                    waitMove();
                    assert(here(a, b), 'blocked lane ' + p);
                    record('move', [3, a, b]);
                };
                for (let i = 0; i < 3700 && at() !== lane.length - 1; i++) {
                    const index = at();
                    const next = lane[index + 1];
                    const foe = lane.slice(index + 1).findIndex(([a, b]) => enemies(a, b).length);
                    const side = deltas.map(([dx, dy]) => [x() + dx, y() + dy]).find(([a, b]) => enemies(a, b).length);
                    const alive = s().creatures.filter(c => c.mapIndex === 3 && c.alive && c.typeId === 15);
                    const food = ground().find(o => here(o.x, o.y) && o.rawName === 'Worm Round');
                    if (food)
                        harvest(x(), y());
                    for (const [dx, dy] of deltas) {
                        const a = x() + dx, b = y() + dy;
                        if (!enemies(a, b).length && ground().some(o => o.x === a && o.y === b && o.rawName === 'Worm Round')) {
                            turn(dirTo(a, b));
                            harvest(a, b);
                        }
                    }
                    const attackRange = alive.some(c => Math.abs(c.x - x()) + Math.abs(c.y - y()) <= 2);
                    if (side) {
                        turn(dirTo(...side));
                        for (const id of [16, 3])
                            if (!s().championCombat[id]?.cooldown && enemies(...side).length)
                                s().attackFront(id, 2);
                        if (index > 0 && !enemies(...lane[index - 1]).length) {
                            move(lane[index - 1]);
                            continue;
                        }
                        ticks();
                        continue;
                    }
                    if (foe >= 1 && foe < 5 && s().championVitals[5].mana >= 11 && !s().championCombat[5]?.cooldown) {
                        const [a, b] = lane[index + foe + 1];
                        if ((x() === a || y() === b) && Math.abs(x() - a) + Math.abs(y() - b) === foe + 1) {
                            turn(dirTo(...next));
                            cast(5, 'lo des ven');
                        }
                    }
                    if (!attackRange && (s().championVitals[16].hp < 34 || s().championVitals[3].hp < 34 || ([16, 3].some(id => s().championVitals[id].stamina < 100) && s().championVitals[22].mana < 6))) {
                        if ([16, 3].every(id => s().championVitals[id].food > -250) && !alive.some(c => Math.abs(c.x - x()) + Math.abs(c.y - y()) <= 5)) {
                            rest(180);
                            continue;
                        }
                    }
                    if (foe === 1) {
                        ticks();
                        continue;
                    }
                    move(next);
                }
                assert(here(6, 6));
            }
            corridor();
            assert(s().openDoors.has(key(6, 7)));
            go(6, 8);
        } else {
            go(14, 26);
            take(14, 26, 'Gold Coin');
            eat(14, 26, 'Worm Round', 3);
            eat(14, 26, 'Worm Round', 16);
            eat(14, 26, 'Worm Round', 3);
            rest(300);
            go(17, 22);
            go(17, 21);
            go(18, 20);
            unlock(177, 'Gold Key');
            go(30, 7);
            go(7, 24);
            go(4, 23);
            harvest(4, 23);
            drink(3);
            rest(460);
            take(10, 9, 'Bow');
            go(7, 3);
            turn(2);
            toss('Gold Coin');
            go(0, 3);
            chop(0, 4);
            go(0, 6);
            turn(1);
            cast(5, 'lo ful ir');
            ticks(8);
            for (const column of [1, 2, 4, 5]) {
                go(column, 6);
                harvest(column, 6);
                if (s().championVitals[3].water < 240)
                    drink(3);
                rest(370);
            }
            go(6, 8);
        }

        checkpoint(4, 'Blue Gem and Gold Coin');
        take(15, 19, 'Gold Coin');
        button(163);
        take(12, 29, 'Blue Gem');
        refill(16, 10, 'North');
        go(17, 9);
        go(16, 9);
        go(6, 25);

        checkpoint(5, 'Riddle Room and pulsing teleporters');
        take(13, 19, 'Iron Key');
        unlock(139, 'Gold Coin');
        unlock(136, 'Blue Gem');
        assert(!s().openDoors.has(key(13, 20)));
        unlock(137, 'Bow');
        ticks(3);
        assert(s().openDoors.has(key(13, 20)));
        unlock(202, 'Iron Key');
        button(165);
        take(12, 17, 'Gold Coin');
        unlock(164, 'Gold Coin');
        take(21, 16, 'Iron Key');
        unlock(172, 'Iron Key');
        button(197);
        button(198);
        take(29, 14, 'Iron Key');
        unlock(264, 'Iron Key');
        if (monsters) {
            button(312);
            button(467);
            take(24, 0, 'Vorpal Blade', 3);
            go(21, 7);
            turn(0);
            for (let i = 0; !s().openDoors.has(key(21, 5)); i++) {
                assert(i < 15, 'Zo failed to open teleporter door');
                const available = [5, 22].find(id => s().championVitals[id].mana >= 8 && !s().championCombat[id]?.cooldown);
                if (available) {
                    cast(available, 'lo zo');
                    ticks(10);
                }
                else
                    rest(70);
            }
        } else {
            button(312);
            go(21, 7);
            turn(0);
            cast(5, 'lo zo');
            ticks(10);
        }
        cycle(21, 6, 5);
        cycle(21, 4, 3);
        take(20, 3, 'Solid Key');
        go(21, 3);
        cycle(21, 4, 5);
        cycle(21, 6, 7);
        unlock(404, 'Solid Key');
        rest(180);
        go(25, 25);

        checkpoint(6, 'Pass the Ra doors for now');
        if (monsters) {
            eat(28, 24, 'Corn', 3);
            eat(28, 24, 'Apple', 22);
        }
        go(27, 26);

        checkpoint(7, 'Solid and Skeleton locks');
        if (monsters)
            changeWeapon(3, 'Vorpal Blade');
        take(20, 2, 'Solid Key');
        button(395);
        go(9, 2);
        chest(3, 2, 'Skeleton Key');
        go(9, 2);
        if (monsters) {
            go(7, 6);
            go(5, 8);
        }
        unlock(225, 'Solid Key');
        if (monsters)
            changeWeapon(3, 'Axe');
        unlock(265, 'Skeleton Key');
        go(4, 20);

        checkpoint(8, 'Green Gem chest and fireball corridor');
        rest(monsters ? 1500 : 400);
        go(2, 30);
        refill(1, 28, 'West');
        button(351);
        if (monsters)
            eat(1, 11, 'Drumstick', 16);
        else {
            eat(2, 14, 'Drumstick', 3);
            eat(1, 11, 'Drumstick', 3);
            rest(400);
        }
        go(5, 7);
        harvest(5, 7, 'Bread');
        harvest(5, 7, 'Cheese');
        button(254);
        go(9, 11);
        go(10, 5);

        checkpoint(9, 'Recover the fallen chest');
        chest(11, 2, 'Green Gem');
        go(12, 0);
        button(254);
        go(11, 11);
        go(1, 2);
        turn(0);
        deposit('Green Gem');
        go(3, 5);
        rest(430);
        go(17, 3);
        for (const a of [18, 19, 20]) {
            step(a, 3);
            ticks(10);
            rest(350);
        }
        go(21, 3);
        take(3, 1, 'Corbamite');
        button(282);
        go(0, 1);
        take(0, 1, 'Skeleton Key');
        rest(410);
        go(21, 3);
        go(21, 6);
        unlock(283, 'Corbamite');
        take(11, 16, 'Ra Key');
        refill(12, 16, 'South');
        refill(12, 16, 'South');
        harvest(17, 17, 'Drumstick');
        if (monsters)
            rest(30);
        unlock(267, 'Skeleton Key');
        if (!monsters)
            rest(320);
        go(14, 17);
        if (monsters) {
            checkpoint(9, 'Keys of B and Magnifier');
            for (const id of [16, 3]) {
                const k = pack().find(o => o.rawName === 'Ra Key');
                if (id !== 16)
                    s().giveItem(16, id, k.id);
                s().equipItem(id, 'leftHand', k.id);
                assert.equal(s().championEquipment[id].leftHand?.id, k.id);
                record('equip', [id, k.rawName]);
            }
            take(3, 12, 'Key Of B');
            unlock(291, 'Key Of B');
            eat(0, 2, 'Bread', 5);
            eat(0, 2, 'Apple', 22);
            go(10, 7);
            obtainDrop('Key Of B');
            go(18, 10);
            unlock(295, 'Key Of B');
        } else {
            checkpoint(9, 'Keys of B and Magnifier');
            take(3, 12, 'Key Of B');
            unlock(291, 'Key Of B');
            eat(0, 2, 'Bread', 3);
            eat(0, 2, 'Apple', 16);
            rest(350);
            go(10, 7);
            take(10, 7, 'Key Of B');
            go(18, 10);
            unlock(295, 'Key Of B');
        }
        go(22, 14);
        ticks(5);
        go(25, 17);
        eat(25, 17, 'Cheese', 16);
        go(24, 17);
        ticks(7);
        go(22, 19);
        if (monsters) {
            eat(17, 16, 'Corn', 3);
            rest(100);
            button(171);
            eat(12, 27, 'Drumstick', 22);
            eat(14, 27, 'Corn', 5);
            eat(28, 11, 'Bread', 5);
            go(26, 6);
            take(18, 3, 'Magnifier');
            go(4, 0);
        } else {
            eat(17, 16, 'Corn', 3);
            rest(260);
            button(171);
            eat(12, 27, 'Drumstick', 3);
            eat(14, 27, 'Corn', 16);
            eat(28, 11, 'Bread', 3);
            go(21, 8);
            rest(460);
            button(48);
            go(23, 6);
            take(23, 6, 'Skeleton Key');
            rest(370);
            unlock(47, 'Skeleton Key');
            go(18, 24);
            reverseStair();
            eat(28, 30, 'Bread', 3);
            take(18, 3, 'Magnifier');
            go(4, 0);
        }

        checkpoint(10, 'Directional room and Ruby Key');
        if (monsters) {
            const magnifier = pack().find(o => o.rawName === 'Magnifier');
            s().giveItem(16, 5, magnifier.id);
            s().equipItem(5, 'leftHand', magnifier.id);
            assert.equal(s().championEquipment[5].leftHand?.id, magnifier.id);
            record('equip', 'Magnifier');
            rest(40);
        }
        go(1, 0);
        turn(1);
        s().moveBackward();
        waitMove();
        record('backward');
        take(6, 0, 'Iron Key');
        go(9, 1);
        unlock(221, 'Iron Key');
        ticks(16);
        chest(11, 6, 'Solid Key');
        go(9, 9);
        go(8, 9);
        go(0, 9);
        turn(1);
        s().strafeLeft();
        waitMove();
        record('strafeLeft');
        unlock(208, 'Solid Key');
        go(0, 9);
        go(0, 8);
        go(0, 1);
        turn(1);
        s().strafeLeft();
        waitMove();
        record('strafeLeft');
        go(9, 1);
        take(19, 11, 'Cross Key');
        unlock(325, 'Cross Key');
        go(24, 1);
        go(23, 1);
        ticks(2);
        if (monsters) {
            button(143);
            take(25, 4, 'Skeleton Key', 22);
            const key10 = pack(22).find(o => o.rawName === 'Skeleton Key');
            s().equipItem(22, 'leftHand', key10.id);
            assert.equal(s().championEquipment[22].leftHand?.id, key10.id);
            record('equip', 'Skeleton Key');
            eat(22, 14, 'Drumstick', 22);
            go(17, 20);
            go(7, 28);
            go(7, 27);
            go(6, 27);
            go(6, 28);
            wall(21, 24, 'West');
            s().unequipItem(5, 'leftHand');
            unlock(144, 'Magnifier', 5);
        } else {
            button(143);
            take(25, 4, 'Skeleton Key');
            eat(22, 14, 'Drumstick', 16);
            rest(350);
            go(17, 20);
            go(8, 28);
            turn(3);
            drink(3);
            disrupt(7, 28);
            unlock(144, 'Magnifier');
        }
        go(22, 23);
        ticks();
        take(22, 19, 'Ruby Key');
        button(647);
        ticks(10);
        go(22, 21);
        go(20, 21);
        if (monsters) {
            s().unequipItem(22, 'leftHand');
            unlock(268, 'Skeleton Key', 22);
        }
        else
            unlock(268, 'Skeleton Key');
        chest(28, 27, 'Drumstick', 'Bread', 'Drumstick', 'Drumstick', 'Drumstick', 'Cheese', 'Cheese', 'Bread');
        if (monsters) {
            for (const id of [22, 3, 16, 5])
                feed(id, 'Drumstick');
            feed(16, 'Bread');
            feed(3, 'Bread');
            feed(5, 'Cheese');
            feed(22, 'Cheese');
            take(28, 28, 'Magical Box (Green)', 5);
            take(25, 27, 'Magical Box (Green)', 22);
        } else {
            for (const id of [22, 3, 16, 22])
                feed(id, 'Drumstick');
            feed(16, 'Bread');
            feed(3, 'Bread');
            feed(5, 'Cheese');
            feed(22, 'Cheese');
        }
        go(24, 28);
        if (monsters) {
            checkpoint(11, 'Third Ra Key and Master Key');
            rest(8);
            go(12, 26);
            go(12, 25);
            go(12, 26);
            button(381);
            go(19, 23);
            turn(0);
            go(19, 22);
            turn(0);
            take(19, 21, 'Topaz Key');
            unlock(418, 'Topaz Key');
            ticks(6);
            freeze(5);
            obtainDrop('Emerald Key');
            unlock(419, 'Emerald Key');
            button(422);
            take(1, 23, 'Ra Key');
            rest(370);
            go(6, 7);
            ticks(445);
            cast(5, 'um oh ew sar');
        } else {
            checkpoint(11, 'Third Ra Key and Master Key');
            go(12, 26);
            go(12, 25);
            go(12, 26);
            button(381);
            go(19, 21);
            take(19, 21, 'Topaz Key');
            rest(230);
            unlock(418, 'Topaz Key');
            go(9, 23);
            take(9, 23, 'Emerald Key');
            unlock(419, 'Emerald Key');
            button(422);
            take(1, 23, 'Ra Key');
            s().giveItem(3, 16, pack(3).find(o => o.rawName === 'Waterskin').id);
            drink(16);
            rest(370);
        }
        button(490);
        button(342);
        go(18, 11);
        // Follow the rotating pit along each row, reversing rows on the way out.
        go(17, 12);
        for (let i = 0; !s().openPits.has(key(15, 12)); i++) {
            assert(i < 10);
            ticks();
        }
        step(16, 12);
        step(15, 12);
        step(14, 12);
        take(11, 12, 'Master Key');
        go(14, 11);
        for (let i = 0; !s().openPits.has(key(16, 11)); i++) {
            assert(i < 10);
            ticks();
        }
        step(15, 11);
        step(16, 11);
        step(17, 11);
        if (monsters) {
            go(18, 9);
            go(4, 22);
        } else {
            go(18, 9);
            go(0, 4);
            go(4, 22);
            eat(16, 30, 'Bread', 3);
            eat(16, 30, 'Corn', 16);
            eat(18, 28, 'Drumstick', 5);
        }
        go(14, 18);
        go(18, 24);
        go(18, 22);
        go(16, 25);
        go(8, 20);
        go(14, 20);
        go(12, 20);

        checkpoint(6, 'Ra doors, Winged Key and Firestaff');
        if (monsters) {
            for (const id of [3, 16]) {
                const k = s().championEquipment[id].leftHand;
                assert.equal(k?.rawName, 'Ra Key');
                s().unequipItem(id, 'leftHand');
                if (id !== 16)
                    s().giveItem(id, 16, k.id);
            }
        }
        unlock(649, 'Ra Key');
        unlock(201, 'Ra Key');
        unlock(276, 'Ra Key');
        unlock(314, 'Ruby Key');
        button(331);
        take(28, 8, 'Ra Key');
        button(316);
        unlock(149, 'Ra Key');
        button(396);
        take(0, 1, 'Winged Key');
        unlock(668, 'Master Key');
        take(14, 16, 'The Firestaff');
        ticks(5);
        if (!monsters) {
            eat(28, 24, 'Corn', 3);
            eat(28, 24, 'Apple', 16);
        }
        go(27, 26);
        rest(180);
        go(8, 19);
        go(16, 27);
        go(18, 24);
        go(18, 26);
        go(8, 18);

        checkpoint(12, 'Continue down the Skeleton stairs');
        go(3, 10);

        checkpoint(13, 'Dragon and Amalgam');
        if (monsters) {
            unlock(116, 'Winged Key');
            wall(18, 5, 'West');
            rest(650);
            cast(5, 'um oh ew sar');
            button(272);
            dart(18, 8);
            take(18, 8, 'Square Key');
            dart(23, 9);
            unlock(287, 'Square Key');
            dart(24, 4);
            turn(0);
            s().unequipItem(22, 'rightHand');
            cast(22, 'lo zo kath ra');
            const plasma = s().championEquipment[22].rightHand;
            assert.equal(plasma?.rawName, 'Zokathra');
            assert(s().useItemOnFrontWall(22, plasma.id, 'rightHand'));
        } else {
            unlock(116, 'Winged Key');
            button(272);
            take(18, 8, 'Square Key');
            unlock(287, 'Square Key');
            s().giveItem(16, 3, pack().find(i => i.rawName === 'Waterskin').id);
            drink(3);
            dragon();
            go(24, 9);
            go(24, 4);
            rest(460);
            cast(5, 'lo zo kath ra');
            const plasma = s().championEquipment[5].rightHand;
            assert.equal(plasma?.rawName, 'Zokathra');
            assert(s().useItemOnFrontWall(5, plasma.id, 'rightHand'));
        }
        record('use', 'Zokathra on 535');
        ticks(2);
        unlock(146, 'The Firestaff');
        const fullStaff = pack().find(i => i.typeId === 45 && i.rawName === 'The Firestaff (Complete)');
        assert(fullStaff);
        s().equipItem(16, 'rightHand', fullStaff.id);
        assert.equal(s().championEquipment[16].rightHand.id, fullStaff.id);
        record('equip', fullStaff.rawName);
        if (monsters)
            dart(6, 9);
        else
            go(6, 9);

        checkpoint(12, 'Trap and fuse Lord Chaos');
        let chaosX = 15, chaosY = 0;
        if (monsters) {
            [chaosX, chaosY] = trap();
        } else {
            go(16, 1);
            ticks(24);
            turn(0);
            staffAction('Fluxcage');
            ticks(5);
            turn(3);
            staffAction('Fluxcage');
            ticks(5);
            for (const [cx, cy] of [[16, 0], [15, 1]]) {
                assert(s().activeFluxcages.some(c => c.level === 12 && c.x === cx && c.y === cy && c.expiresAt > now));
            }
            step(15, 1);
            turn(0);
            assert.equal(enemies(15, 0)[0]?.typeId, 23);
            staffAction('Fuse');
        }
        assert.equal(s().gamePhase, 'endgame');
        assert.equal(s().endgameSequence.messages.length, 4);
        record('endgame');
        for (let i = 0; s().gamePhase === 'endgame'; i++) {
            assert(i < 600, 'Ending stalled');
            ticks();
        }
        assert.equal(s().gamePhase, 'victory');
        assert.equal(enemies(chaosX, chaosY)[0]?.typeId, 26);
        assert.equal(s().endgameSequence, null);
        assert.equal(s().activeFluxcages.length, 0);
        assert.deepEqual(s().party.map(c => c.id).sort((a, b) => a - b), [3, 5, 16, 22]);
        record('victory');
        assert.deepEqual([...new Set(trace.map(row => row.position[0]))], Array.from({ length: 14 }, (_, i) => i));
    }
    try {
        Date.now = clock.now;
        Math.random = clock.random;
        replay();
        return summarize();
    } catch (error) {
        if (monsters && error?.name === 'AssertionError')
            return summarize(error);
        throw error;
    } finally {
        Date.now = oldNow;
        Math.random = oldRandom;
    }
}
