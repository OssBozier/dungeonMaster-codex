// Optional fresh-profile replay against the local development server.
// Pass the output directory from replay.py. Set PW_PATH for an external Playwright install.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const source = path.resolve(process.argv[2]);
const reference = JSON.parse(fs.readFileSync(path.join(source, 'trace.json'), 'utf8'));
const output = path.join(source, 'browser');
fs.mkdirSync(output, { recursive: true });
const url = 'http://127.0.0.1:5173/';
const directions = ['NORTH', 'EAST', 'SOUTH', 'WEST'];
const keys = { F: 'ArrowUp', L: 'Insert', R: 'Home', B: 'ArrowDown', W: 'ArrowLeft', E: 'ArrowRight' };

async function compare(page) {
    const log = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => request.request().url().startsWith(url) ? request.continue() : request.abort());
    await page.addInitScript(() => performance.setResourceTimingBufferSize(8192));
    await page.goto(url);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const enter = page.getByRole('button', { name: /Enter The Dungeon/i });
    await enter.waitFor();
    await enter.press('Enter');
    await page.locator('[data-tutorial-zone="movement-grid"]').waitFor({ timeout: 90000 });
    await page.evaluate(async () => {
        const versions = performance.getEntriesByType('resource')
            .filter(entry => new URL(entry.name).pathname === '/src/engine/store.ts').reverse();
        for (const version of versions) {
            const { useStore } = await import(version.name);
            if (useStore.getState().gamePhase === 'exploration') {
                window.game = useStore;
                return;
            }
        }
        throw new Error('No live gameplay store found in the Vite development page');
    });
    const state = () => page.evaluate(() => {
        const s = window.game.getState();
        const v = s.championVitals[14];
        return { level: s.level, x: s.position[1], y: s.position[0], dir: s.direction, tick: s.elapsedGameTimeTicks,
            asleep: s.sleeping, paused: s.paused, phase: s.gamePhase, hp: v?.hp, stamina: v?.stamina,
            mana: v?.mana, party: s.party.map(c => c.name), tutorial: s.tutorialOverlayActive };
    });
    const capture = async name => {
        // Let the 3D view settle after the heading already changed in the engine.
        if (['entrance', 'iaido', 'stairs', 'approach', 'open-result'].includes(name)) await page.waitForTimeout(800);
        const current = await state();
        log.push({ name, ...current });
        console.log(name, current.level, current.x, current.y, current.dir, current.tick, current.hp, current.asleep);
        await page.screenshot({ path: path.join(output, name + '.png') });
        return current;
    };
    const wait = () => page.waitForFunction(() => window.game.getState().movementCooldown <= 0);
    const walk = async steps => {
        for (const action of steps) {
            await wait();
            await page.keyboard.press(keys[action]);
            assert.equal((await state()).tutorial, false);
        }
        await wait();
    };
    const check = async (level, x, y, dir) => {
        const s = await state();
        assert.deepEqual([s.level, s.x, s.y, s.dir], [level, x, y, dir]);
    };
    const sleep = async () => {
        const portrait = page.locator('[data-dm-floor-drag-target="champion"][data-dm-champion-id="14"]');
        await portrait.click({ position: { x: 15, y: 16 } });
        if (await page.evaluate(() => window.game.getState().activePartyMemberId === null)) {
            await portrait.click({ position: { x: 15, y: 16 } });
        }
        const button = page.locator('[data-sleep-toggle="true"]');
        await button.waitFor();
        if (!log.some(row => row.name === 'inventory')) await capture('inventory');
        await button.click();
        assert.ok((await state()).asleep);
    };

    await page.waitForFunction(() => window.game.getState().gamePhase === 'exploration');
    await capture('entrance');
    const route = [];
    for (const [index, expected] of reference.hall.positions.entries()) {
        if (index) await walk(reference.hall.steps[index - 1]);
        await check(0, expected.x, expected.y, directions[expected.direction]);
        route.push(await state());
    }
    await capture('iaido');
    // Exercise both forms of physical keypad events. Playwright's NumLock
    // press alone does not guarantee the host's hardware lock state changes.
    for (const lock of [false, true]) {
        for (const [n, x, y, dir = 'NORTH'] of [[4,10,4,'WEST'], [6,10,4], [1,9,4], [3,10,4], [2,10,5], [5,10,4]]) {
            await wait();
            await page.evaluate(([digit, locked]) => {
                const key = locked ? String(digit) : ['', 'End', 'ArrowDown', 'PageDown', 'ArrowLeft', 'Clear', 'ArrowRight'][digit];
                for (const type of ['keydown', 'keyup']) {
                    document.body.dispatchEvent(new KeyboardEvent(type, {
                        bubbles: true, cancelable: true, code: 'Numpad' + digit, key,
                        modifierNumLock: locked, location: KeyboardEvent.DOM_KEY_LOCATION_NUMPAD,
                    }));
                }
            }, [n, lock]);
            await check(0, x, y, dir);
        }
    }
    for (const key of '123456') {
        await page.keyboard.press(key);
        await check(0, 10, 4, 'NORTH');
    }
    await walk('WEBF');
    await check(0, 10, 4, 'NORTH');
    await page.locator('canvas').first().click();
    const resurrect = page.getByRole('button', { name: 'RESURRECT', exact: true });
    await resurrect.waitFor();
    await capture('mirror');
    await resurrect.click();
    const champion = await capture('resurrected');
    assert.deepEqual(champion.party, ['IAIDO']);
    assert.equal(champion.phase, 'exploration');
    for (const field of ['hp','stamina','mana']) assert.equal(champion[field], reference.hall.recruited[field]);
    await sleep();
    for (const key of ['Space', 'ArrowUp', 'a', 'Numpad4']) await page.keyboard.press(key);
    await page.mouse.click(1100, 300);
    assert.equal((await capture('sleep')).asleep, true);
    await page.keyboard.press('Escape');
    const frozen = await capture('frozen');
    assert.ok(frozen.paused && frozen.asleep);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    assert.equal((await state()).tick, frozen.tick);
    await page.keyboard.press('Escape');
    assert.ok((await state()).asleep);
    await page.keyboard.press('Enter');
    assert.equal((await state()).asleep, false);
    await walk('LFLFFFFFRFFF');
    await check(0, 6, 9, 'WEST');
    await page.waitForFunction(() => window.game.getState().openDoors.has('0,9,5'));
    await walk('FFLFFFFFFRE');
    const torch = await page.evaluate(() => {
        const s = window.game.getState();
        const item = s.floorItems.find(i => i.mapIndex === 0 && i.x === 3 && i.y === 14 && i.rawName === 'Torch');
        return item && s.pickupItemToChampionSlot(item.id, 14, 'leftHand');
    });
    assert.ok(torch, 'Picked up the torch');
    await walk('WF');
    await check(1, reference.landing.x, reference.landing.y, directions[reference.landing.direction]);
    await capture('stairs');
    for (const command of ['L','B','R']) {
        await walk(command);
        await check(0, 3, 15, 'EAST');
        await walk('B');
        await check(1, 3, 1, 'NORTH');
    }
    await walk('FRFFFR');
    await check(1, 6, 0, 'SOUTH');
    await capture('approach');
    await sleep();
    const resting = await state();
    await page.waitForFunction(t => !window.game.getState().sleeping || window.game.getState().elapsedGameTimeTicks >= t + 99, resting.tick);
    const closed = await capture('closed-result');
    assert.ok(closed.asleep && closed.hp === 48);
    await page.mouse.click(320, 270, { button: 'right' });
    assert.equal((await state()).asleep, false);
    const view = await page.locator('canvas').first().boundingBox();
    assert.ok(view.width <= 860, 'The HUD should be outside the dungeon view');
    await page.mouse.click(view.x + view.width / 2 + 192, view.y + view.height / 2 + 30);
    await page.waitForFunction(() => window.game.getState().openDoors.has('1,1,6'), null, { timeout: 3000 });
    await sleep();
    const start = await state();
    await page.waitForFunction(t => !window.game.getState().sleeping || window.game.getState().elapsedGameTimeTicks >= t + 120, start.tick);
    const open = await capture('open-result');
    assert.equal(open.asleep, false);
    assert.equal(await page.evaluate(() => window.game.getState().lastMonsterAttackDebug?.attackMode), 'melee');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'trace.json'), JSON.stringify({ route, log, errors }, null, 2));
    console.log('Browser replay passed.');
}

(async () => {
    const browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL || 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    try {
        await compare(page);
    } catch (error) {
        await page.screenshot({ path: path.join(output, 'failure.png') });
        throw error;
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
