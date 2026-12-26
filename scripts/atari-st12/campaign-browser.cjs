// Exercise the same commands inside the Vite page, including its alternate-ending
// module resolution and the real victory screen. No player save or persistent hook.
const { chromium } = require(process.env.PW_PATH || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const folder = path.resolve(process.argv[2] || '.tmp/atari-campaign');
const reload = process.argv.includes('--reload');
const monsters = process.argv.includes('--monsters');
const variant = monsters ? (reload ? 'monsters-reloads' : 'monsters') : (reload ? 'reloads' : 'campaign');
const traceName = monsters ? 'monsters' : 'trace';
const reference = JSON.parse(fs.readFileSync('.tmp/atari-campaign/' + traceName + '.json', 'utf8'));
fs.mkdirSync(folder, { recursive: true });
const url = 'http://127.0.0.1:5173/';

async function prepare() {
    const resources = performance.getEntriesByType('resource').reverse();
    const names = ['engine/gameplayStore', 'engine/store', 'data/originalWallOverlayData',
        'data/runes', 'data/gameDbData', 'data/dungeonData', 'data/mapLoader',
        'data/champions', 'data/weaponAttacks', 'data/mechanisms'];
    const modules = await Promise.all(names.map(name => {
        const path = '/src/' + name + '.ts';
        const file = resources.find(r => new URL(r.name).pathname === path);
        return import(file?.name || path);
    }));
    const game = Object.assign({}, ...modules);
    await Promise.all([game.preloadGameDbData(), game.preloadDungeonData(), game.preloadOriginalWallOverlayData()]);
    if (game.useStore.getState().party.length) throw new Error('Expected a fresh profile');
    window.runGame = game;
}

(async () => {
    const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
    const errors = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1250, height: 800 }, locale: 'en-US' });
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'log' && m.text().includes('stairs ')) console.log(m.text()); });
        await page.route('**/*', r => r.request().url().startsWith(url) ? r.continue() : r.abort());
        await page.addInitScript(() => performance.setResourceTimingBufferSize(8192));
        if (monsters) await page.addInitScript(() => {
            // Monster callbacks may retain the clock and random functions
            // captured when their modules load. Use real time outside the run.
            const realNow = Date.now, realRandom = Math.random;
            Date.now = () => window.replayClock ? window.replayClock.now() : realNow();
            Math.random = () => window.replayClock ? window.replayClock.random() : realRandom();
        });
        await page.goto(url);
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await page.getByRole('button', { name: /Enter The Dungeon/i }).waitFor({ timeout: 90000 });
        await page.evaluate(prepare);
        // Execute a single synchronous command stream. The normal frame callback
        // cannot interleave extra enemy actions in this controlled run.
        const run = await page.evaluate(async ({reload, monsters}) => {
            const { runCampaign, campaignClock } = await import('/scripts/atari-st12/campaign-route.mjs');
            const assert = (condition, message = 'Campaign assertion failed') => {
                if (!condition) throw Object.assign(new Error(message), { name: 'AssertionError' });
            };
            assert.equal = (a,b,message) => assert(Object.is(a,b), message || 'Expected ' + b + ', got ' + a);
            assert.notEqual = (a,b,message) => assert(!Object.is(a,b),message);
            assert.fail = message => assert(false, message);
            assert.deepEqual = (a,b,message) => assert.equal(JSON.stringify(a),JSON.stringify(b),message);
            const saves = [];
            const onStairs = row => {
                const get = window.runGame.useStore.getState;
                assert(get().saveGame(), 'Failed to save at tick ' + row.tick);
                assert(get().loadGame(), 'Failed to reload at tick ' + row.tick);
                const state = get();
                assert.deepEqual([state.level, state.position[1], state.position[0], state.direction], row.position);
                assert.equal(state.elapsedGameTimeTicks, row.tick);
                saves.push(row.tick);
                console.log('Reloaded stairs ' + saves.length + ' at ' + row.tick);
            };
            const clock = campaignClock();
            if (monsters) window.replayClock = clock;
            try {
                return { ...runCampaign(window.runGame, assert, { clock, monsters,
                    onStairs: reload ? onStairs : undefined }), saves };
            } finally { delete window.replayClock; }
        }, {reload, monsters});
        const file = 'browser-' + variant + '.json';
        fs.writeFileSync(path.join(folder, file), JSON.stringify(run) + '\n');
        if (reload) assert.deepEqual(run.saves, reference.trace.filter(r => r.event === 'stairs').map(r => r.tick));
        assert.equal(run.gamePhase,reference.gamePhase);
        assert.equal(run.elapsedGameTimeTicks,reference.elapsedGameTimeTicks);
        assert.equal(run.trace.length, reference.trace.length);
        for (const [i,entry] of run.trace.entries()) assert.deepEqual(entry,reference.trace[i], 'Trace entry ' + i);
        assert.deepEqual(run.party, reference.party);
        console.log('All', run.trace.length, 'events matched the connected engine run.');
        if (monsters && run.failure) {
            assert.deepEqual(run.failure.position, reference.failure.position);
            assert.deepEqual(errors, []);
            throw new Error('Active campaign stopped at ' + run.failure.position + '. ' + run.failure.message);
        }
        assert.equal(run.gamePhase, 'victory');
        assert.deepEqual(run.levels, Array.from({ length: 14 }, (_, i) => i));
        assert.equal(run.party.length, 4);
        assert.ok(run.party.every(c => c.hp > 0));
        for (const c of run.party) await page.getByText(new RegExp(c.name,'i')).first().waitFor({timeout:30000});
        await page.evaluate(async () => {
            await Promise.all([...document.images].map(img => img.decode()));
            await Promise.all(document.getAnimations().filter(a =>
                Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished.catch(() => {})));
        });
        // The scene change can still be black in the compositor after the
        // roster becomes visible in the DOM. Wait for a non-blank capture.
        let shot;
        for (let attempt = 0; attempt < 10; attempt++) {
            await page.waitForTimeout(350);
            shot = await page.screenshot();
            if (shot.length > 50000) break;
        }
        assert.ok(shot.length > 50000, 'Victory transition did not finish');
        const screenshot = variant === 'campaign' ? 'browser-victory.png' : 'browser-victory-' + variant + '.png';
        fs.writeFileSync(path.join(folder, screenshot), shot);
        assert.deepEqual(errors, []);
        console.log('Four survivors on the game victory screen.');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
