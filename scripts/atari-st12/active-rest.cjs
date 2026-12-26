// Exploratory rest comparison with live monster, projectile and trap updates.
// Group positions come from the first ST sleep sample. RNG, prior actions,
// group cooldowns and in-flight effects cannot be synchronized here.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const { start } = require('./compare-levels.cjs');
const folder = path.resolve(process.argv[2]);
const read = name => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));

function observe({ rest, source, seeds }) {
    const { getState, setState } = window.game;
    const { resetExternalCreatureRuntimeState, onCreatureAction } = window.creatureRuntime;
    const [level, x, y, dir] = source.pose;
    const [elapsedGameTimeTicks, hp, stamina, mana, food, water] = rest.samples[0];
    setState(window.initial, true);
    getState().goToLevel(level, [y, x], ['NORTH', 'EAST', 'SOUTH', 'WEST'][dir]);
    const base = getState();
    const used = new Set();
    const absent = new Set();
    const creatures = base.creatures.filter(c => c.mapIndex === level).flatMap(c => {
        const index = Number(c.id.split('_')[3]);
        const group = rest.groups.find(g => g.index === index && g.type === c.typeId);
        if (!group) {
            absent.add(index);
            return [];
        }
        used.add(index);
        return [{ ...c, x: group.x, y: group.y }];
    });
    if (rest.groups.length !== used.size) throw new Error('Missing ST group on map ' + level);
    const trials = [];
    const realRandom = Math.random;
    const realNow = Date.now;
    try {
        for (const seed of seeds) {
            const actions = { move: 0, attack: 0 };
            const unlisten = onCreatureAction((_, action) => actions[action]++);
            try {
                let state = seed;
                let clock = realNow();
                Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
                Date.now = () => clock;
                resetExternalCreatureRuntimeState();
                const vitals = { ...base.championVitals[14], hp, stamina, mana, food, water };
                setState({ ...base, elapsedGameTimeTicks, lastPartyMoveGameTick: source.tick,
                    championVitals: { 14: vitals }, creatures: creatures.map(c => ({ ...c })) }, true);
                getState().sleep();
                if (!getState().sleeping) throw new Error('Sleep refused on map ' + level);
                let frames = 0;
                let shots = 0;
                while (getState().sleeping && frames < 128) {
                    clock += 1000 * window.tickSeconds;
                    getState().tickGameplayFrame(window.tickSeconds, clock);
                    shots = Math.max(shots, getState().projectiles.length);
                    frames++;
                }
                const s = getState();
                trials.push({ seed, wakeAfter: s.sleeping ? null : frames, ...actions,
                    peakProjectiles: shots, hp: s.championVitals[14].hp, phase: s.gamePhase });
            } finally { unlisten(); }
        }
    } finally {
        Math.random = realRandom;
        Date.now = realNow;
        resetExternalCreatureRuntimeState();
        setState(window.initial, true);
    }
    return { map: level, groupCount: used.size, absentFromST: [...absent],
        atariWakeAfter: rest.wake === null ? null : rest.wake - rest.first, atariAfterWake: rest.afterWake, trials };
}

(async () => {
    const rests = read('rest-traces.json');
    assert.equal(rests.length, 14);
    const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
    const rows = [];
    const errors = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
        page.on('pageerror', err => errors.push(err.message));
        await start(page);
        await page.evaluate(async () => {
            const module = performance.getEntriesByType('resource').reverse().find(r =>
                new URL(r.name).pathname.endsWith('/systems/storeCreatureRuntime.ts'));
            window.creatureRuntime = await import(module.name);
        });
        for (const rest of rests) {
            assert.ok(Array.isArray(rest.groups), 'Run recovery.py with --layout');
            const input = read('input-' + String(rest.map).padStart(2, '0') + '.json');
            assert.equal(input.snapshot, rest.snapshot);
            const row = await page.evaluate(observe, { rest, source: input.source, seeds: [1, 42, 127, 2026] });
            assert.equal(row.map, rest.map);
            console.log('Map', row.map, 'ST wake', row.atariWakeAfter,
                'Chrome', row.trials.map(t => t.wakeAfter), 'Absent', row.absentFromST);
            rows.push({ ...row, snapshot: rest.snapshot });
        }
        assert.deepEqual(errors, []);
        assert.ok(rows.some(row => row.trials.some(t => t.move > 0 && t.attack > 0)));
        fs.writeFileSync(path.join(folder, 'active-rest.json'), JSON.stringify(rows, null, 2) + '\n');
    } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
