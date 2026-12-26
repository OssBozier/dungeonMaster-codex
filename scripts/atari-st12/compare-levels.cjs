// Compare the original inputs with real movement actions in an isolated Vite game.
// The fixture supplies a starting pose. Results never come from the stair table.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const root = path.resolve(process.argv[2]);
const url = 'http://127.0.0.1:5173/';
const file = name => path.join(root, name);
const partial = process.argv.includes('--partial');
const raw = process.argv.includes('--raw');
const log = message => {
    fs.appendFileSync(file('progress.txt'), new Date().toISOString() + ' ' + message + '\n');
    console.log(message);
};

async function start(page) {
    await page.route('**/*', r => r.request().url().startsWith(url) ? r.continue() : r.abort());
    await page.addInitScript(() => performance.setResourceTimingBufferSize(8192));
    await page.goto(url);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const enter = page.getByRole('button', { name: /Enter The Dungeon/i });
    await enter.waitFor({ timeout: 60000 });
    await enter.press('Enter');
    await page.locator('[data-tutorial-zone="movement-grid"]').waitFor({ timeout: 90000 });
    await page.evaluate(async () => {
        const modules = performance.getEntriesByType('resource').reverse();
        const load = async path => {
            const entry = modules.find(item => new URL(item.name).pathname === '/src/' + path + '.ts');
            if (!entry) throw new Error('Missing Vite module ' + path);
            return import(entry.name);
        };
        const { useStore } = await load('engine/store');
        const { preloadDungeonData } = await load('data/dungeonData');
        const { getChampions } = await load('data/champions');
        const { preloadOriginalWallOverlayData } = await load('data/originalWallOverlayData');
        window.tickSeconds = (await load('engine/time')).ORIGINAL_TIMER_TICK_SECONDS;
        await Promise.all([preloadDungeonData(), preloadOriginalWallOverlayData()]);
        const s = useStore.getState();
        if (s.gamePhase !== 'exploration') throw new Error('Unexpected game state');
        s.addToParty(getChampions().find(c => c.name === 'IAIDO'), 'resurrect');
        useStore.getState().goToLevel(0, [14, 4], 'WEST');
        const torch = useStore.getState().floorItems.find(i => i.mapIndex === 0 && i.x === 3 && i.y === 14 && i.rawName === 'Torch');
        if (!torch || !useStore.getState().pickupItemToChampionSlot(torch.id, 14, 'leftHand')) {
            throw new Error('Cannot equip the Hall torch');
        }
        window.game = useStore;
        window.initial = useStore.getState();
        if (window.initial.party[0]?.name !== 'IAIDO') throw new Error('Recruitment failed');
    });
}

function checkPotions(trials) {
    const { getState, setState } = window.game;
    const base = window.initial;
    const names = { 6: 'dexterity', 7: 'strength', 8: 'wisdom', 9: 'vitality' };
    function drink(kind, power, value) {
        const stat = names[kind];
        const v = base.championVitals[14];
        const item = { category: 'Potion', typeId: kind, potionPower: power, id: 'st-probe', x: 4, y: 15, mapIndex: 0, tilePos: 'North' };
        setState({ ...base, championInventories: { 14: [item] },
            championVitals: { 14: { ...v, currentStats: { ...v.currentStats, [stat]: value } } } }, true);
        getState().useItem(14, item.id);
        const state = getState();
        if (state.championInventories[14][0]?.typeId !== 20) throw new Error('Missing empty flask');
        return state.championVitals[14].currentStats[stat];
    }
    const results = trials.map(t => {
        // Reuse the last uncapped increment in the same taper band. This
        // independently checks that bypassing 170 adds no extra benefit.
        const inc = trials.find(r => r.base === 151 && r.kind === t.kind && r.power === t.power).result - 151;
        const expected = t.base > 151 ? t.base + inc : t.result;
        const actual = drink(t.kind, t.power, t.base);
        return { ...t, expected, actual, passed: Math.min(expected, 170) === t.result && actual === expected };
    });
    const caps = Object.keys(names).map(Number).flatMap(kind => [249, 250].map(start =>
        ({ kind, start, result: drink(kind, 255, start) })));
    // In the ST trial, a power-40 Ros drink takes a depleted Iaido from
    // 43 to 52. His normal dexterity of 55 is not a floor during load.
    const depleted = drink(6, 40, 43);
    if (!getState().saveGame()) throw new Error('Could not save a depleted statistic');
    setState(base, true);
    if (!getState().loadGame() || getState().championVitals[14].currentStats.dexterity !== depleted) {
        throw new Error('Temporary stat loss did not survive a reload');
    }
    setState(base, true);
    return { results, caps };
}

// This function runs in the browser, not Node. Apply commands synchronously so
// the idle frame loop cannot change the base state between independent scenarios.
function compare(trace) {
    const { getState, setState } = window.game;
    const dirs = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
    const actions = { F: 'moveForward', B: 'moveBackward', L: 'turnLeft', R: 'turnRight', W: 'strafeLeft', E: 'strafeRight' };
    const capture = () => {
        const s = getState();
        return [s.level, s.position[1], s.position[0], dirs.indexOf(s.direction)];
    };
    const run = (key, ticks, samples) => {
        setState({ movementCooldown: 0 });
        getState()[actions[key]]();
        samples?.push(capture());
        for (let i = 1; i <= ticks; i++) {
            getState().tickDoors(window.tickSeconds);
            getState().tickFrame(window.tickSeconds, Date.now() + i * window.tickSeconds * 1000);
            samples?.push(capture());
        }
        return capture();
    };
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const results = [];
    setState(window.initial, true);
    const [level, x, y, dir] = trace.source.pose;
    getState().goToLevel(level, [y, x], dirs[dir]);
    const base = getState();
    if (!same(capture(), trace.source.pose)) throw new Error('Level setup failed');
    // New isolated Chrome profile only. Exercise the normal save slot away
    // from any player save, move away, then reload and compare gameplay state.
    const fingerprint = () => {
        const s = getState();
        return {
            pose: capture(), party: s.party.map(c => c.id), hp: s.championVitals[14]?.hp,
            doors: [...s.openDoors].sort(), walls: [...s.openWalls].sort(),
            pits: [...s.openPits].sort(), teleporters: [...s.openTeleporters].sort(),
            monsters: s.creatures.map(c => [c.id, c.x, c.y, c.cell, c.currentHP]).sort(),
            items: s.floorItems.map(i => [i.id, i.x, i.y, i.typeId, i.waterCharges]).sort(),
        };
    };
    const before = fingerprint();
    if (!base.saveGame()) throw new Error('Unable to save level ' + level);
    setState({ position: [0, 0], direction: dirs[(dir + 1) % 4] });
    if (!getState().loadGame()) throw new Error('Unable to load level ' + level);
    const after = fingerprint();
    const saveDifferences = Object.keys(before).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    let recovery;
    if (trace.rest) {
        // Run the party update separately from combat. The first sample gives
        // the ST starting vitals. All subsequent values are predictions.
        const [start, ...observations] = trace.rest.samples;
        const [elapsedGameTimeTicks, hp, stamina, mana, food, water] = start;
        const champion = { ...base.championVitals[14], hp, stamina, mana, food, water };
        setState({ ...base, elapsedGameTimeTicks, lastPartyMoveGameTick: trace.source.tick,
            championVitals: { ...base.championVitals, 14: champion } }, true);
        getState().sleep();
        if (!getState().sleeping) throw new Error('Cannot sleep at level ' + level);
        const differences = [];
        const now = Date.now();
        for (const observation of observations) {
            getState().tickFrame(window.tickSeconds, now + (observation[0] - elapsedGameTimeTicks) * window.tickSeconds * 1000);
            const s = getState();
            const v = s.championVitals[14];
            const actual = [s.elapsedGameTimeTicks, v.hp, v.stamina, v.mana, v.food, v.water];
            if (!same(observation, actual)) differences.push({ observation, actual });
        }
        recovery = { compared: observations.length, wake: trace.rest.wake, differences };
    }
    for (const item of trace.results) {
        const [, a, b, facing] = item.start.pose;
        const [tx, ty] = item.target;
        const atTarget = t => t.target[0] === tx && t.target[1] === ty;
        const occupied = item.groups ? { groups: item.groups } : trace.phase?.occupied.find(atTarget);
        const timed = trace.phase?.timed.find(atTarget)?.samples;
        const fixture = { ...base, position: [b, a], direction: dirs[facing] };
        // Recreate only conditions observed BEFORE pressing the key. Do not
        // change an outcome or suppress normal collision/transport handling.
        if (occupied) {
            // The extra corridor sweep records occupants just before the key.
            // Omit stale starting blockers on squares the ST group has vacated.
            if (item.groups && item.kind === 'floor') {
                fixture.creatures = fixture.creatures.filter(c =>
                    c.mapIndex !== level || c.x !== tx || c.y !== ty ||
                    item.groups.some(g => c.typeId === g.type && c.id.split('_')[3] === String(g.index)));
            }
            for (const group of occupied.groups) {
                const matches = c => c.mapIndex === level && c.typeId === group.type &&
                    c.id.split('_')[3] === String(group.index);
                if (!fixture.creatures.some(matches)) throw new Error('Missing group ' + group.index);
                fixture.creatures = fixture.creatures.map(c => matches(c) ? { ...c, x: tx, y: ty } : c);
            }
        }
        if (trace.phase && item.kind === 'door' && item.tile !== item.live && (item.live & 7) === 0) {
            fixture.openDoors = new Set([...base.openDoors, [level, ty, tx].join(',')]);
        }
        setState(fixture, true);
        const blocker = fixture.creatures.find(c => c.mapIndex === level && c.x === tx && c.y === ty && c.alive);
        const record = (key, reference, actual, samples) => {
            const equal = samples ? samples.every((s, i) => same(s, timed[i])) : same(reference, actual);
            results.push({ kind: item.kind, target: item.target, key, start: item.start.pose,
                reference, actual, equal, initial: item.tile, live: item.live, blocker: blocker?.typeId,
                samples, expectedSamples: samples ? timed : undefined });
        };
        if (timed?.length) {
            const samples = [];
            const end = run('F', timed.length - 1, samples);
            record('F', timed.at(-1), end, samples);
        } else {
            record('F', item.end.pose, run('F', item.end.tick - item.start.tick));
        }
        const landed = getState();
        for (const [key, result] of Object.entries(item.follow)) {
            setState(landed, true);
            record('F' + key, result.pose, run(key, result.tick - item.end.tick));
        }
    }
    setState(base, true);
    return { results, saveDifferences, recovery };
}

module.exports = { start, compare };
if (require.main === module) (async () => {
    const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => { console.error(error.message.slice(0, 180)); errors.push(error.message); });
    page.on('response', res => { if (res.status() >= 400) console.error(res.status(), res.url()); });
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text().slice(0, 280)); });
    try {
        await start(page);
        if (fs.existsSync(file('interactions.json'))) {
            const interactions = JSON.parse(fs.readFileSync(file('interactions.json'), 'utf8'));
            const potions = await page.evaluate(checkPotions, interactions.potions);
            fs.writeFileSync(file('potions.json'), JSON.stringify(potions, null, 2));
            assert.equal(potions.results.length, 84);
            assert.deepEqual(potions.results.filter(t => !t.passed), []);
            assert.ok(potions.caps.length === 8 && potions.caps.every(t => t.result === 250));
            log('84 drink comparisons passed with the requested cap exception. All eight 249/250 ceiling tests passed.');
        }
        const maps = [];
        const phases = raw ? null : JSON.parse(fs.readFileSync(file('phases.json'), 'utf8'));
        const rests = fs.existsSync(file('rest-traces.json')) ? JSON.parse(fs.readFileSync(file('rest-traces.json'), 'utf8')) : null;
        if (phases && !partial) assert.equal(phases.length, 14);
        for (let n = 0; n < 14; n++) {
            const name = file('input-' + String(n).padStart(2, '0') + '.json');
            if (partial && !fs.existsSync(name)) continue;
            const trace = JSON.parse(fs.readFileSync(name, 'utf8'));
            assert.equal(trace.map, n);
            if (rests) {
                assert.equal(rests[n].snapshot, trace.snapshot);
                trace.rest = rests[n];
            }
            if (phases) {
                if (partial && !phases[n]) continue;
                assert.equal(phases[n].snapshot, trace.snapshot);
                trace.phase = phases[n];
            }
            assert.equal(trace.disk, 'f1c6949ddc1e8fafbb94828427733b08fe05b890cebad20f60b2eac347cab7a9');
            const { results: rows, saveDifferences, recovery } = await page.evaluate(compare, trace);
            const matched = rows.filter(row => row.equal).length;
            maps.push({ map: n, matched, total: rows.length, skipped: trace.skipped, rows, saveDifferences, recovery });
            if (recovery?.differences.length) log('Level ' + (n+1) + ' recovery mismatches at ' + recovery.differences.length + ' ticks');
            if (saveDifferences.length) log('Level ' + (n+1) + ' save differences in ' + saveDifferences.join(', '));
            log('Level ' + (n+1) + ' matched ' + matched + '/' + rows.length + ' movement outcomes in Chrome.');
        }
        assert.ok(maps.length > 0);
        const rows = maps.flatMap(m => m.rows);
        const differences = rows.filter(r => !r.equal);
        const report = { time: new Date().toISOString(), synchronized: !raw, maps, errors, matched: rows.length - differences.length,
            total: rows.length, differences };
        fs.writeFileSync(file(partial ? 'partial.json' : raw ? 'raw.json' : 'comparison.json'), JSON.stringify(report, null, 2));
        log(maps.length + ' levels compared. ' + report.matched + '/' + rows.length +
            ' matched in map, x, y and direction. ' + differences.length + ' differences. ' + errors.length + ' page errors.');
        if (rests) {
            const ticks = maps.reduce((n, map) => n + map.recovery.compared, 0);
            const mismatches = maps.reduce((n, map) => n + map.recovery.differences.length, 0);
            log('Sleep recovery matched on ' + (ticks - mismatches) + ' of ' + ticks + ' sampled ticks.');
        }
        assert.deepEqual(errors, []);
        if (!partial && !raw) {
            const capture = async n => {
                const expected = JSON.parse(fs.readFileSync(file('input-' + String(n).padStart(2,'0') + '.json'))).source.pose;
                await page.waitForTimeout(1000);
                const current = await page.evaluate(() => {
                    const s = window.game.getState();
                    return [s.level, s.position[1], s.position[0], ['NORTH','EAST','SOUTH','WEST'].indexOf(s.direction)];
                });
                assert.deepEqual(current, expected);
                await page.screenshot({ path: file('browser-' + n + '.png') });
            };
            for (let n = 0; n < 13; n++) {
                const step = maps[n].rows.find(t => t.kind === 'stairs' && t.key === 'F' && t.reference[0] === n+1);
                assert.ok(step);
                await page.evaluate(([map, x, y, d]) => {
                    window.game.setState(window.initial, true);
                    window.game.getState().goToLevel(map, [y, x], ['NORTH','EAST','SOUTH','WEST'][d]);
                    window.game.setState({ movementCooldown: 0 });
                }, step.start);
                if (!n) await capture(0);
                await page.waitForFunction(() => window.game.getState().movementCooldown <= 0);
                await page.keyboard.press('ArrowUp');
                await capture(n+1);
            }
            assert.deepEqual(errors, []);
            log('Verified 13 keyboard stair crossings from prepared approaches and saved all 14 browser views.');
        }
        if (differences.length || maps.some(m => m.saveDifferences.length || m.recovery?.differences.length)) process.exitCode = 1;
    } catch (error) {
        console.error((await page.locator('body').innerText()).slice(0, 450));
        throw error;
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
