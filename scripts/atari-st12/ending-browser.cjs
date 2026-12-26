// Open a fresh Vite game and compare the endings against ending.py's output.
// The browser uses store commands and explicit frame timestamps. No real
// saves, user profile or external requests are required.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const folder = path.resolve(process.argv[2]);
const data = JSON.parse(fs.readFileSync(path.join(folder, 'ending.json'), 'utf8'));
const output = path.join(folder, 'browser');
fs.mkdirSync(output, { recursive: true });
const port = Number(process.argv[3] || 5173);
const url = 'http://127.0.0.1:' + port + '/';

async function run(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.addInitScript(() => performance.setResourceTimingBufferSize(8192));
    await page.goto(url);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: /Enter The Dungeon/i }).press('Enter');
    await page.locator('[data-tutorial-zone="movement-grid"]').waitFor();
    const shot = async name => {
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(output, name + '.png') });
    };
    await page.evaluate(async () => {
        const resources = performance.getEntriesByType('resource');
        const load = async resource => import(resources.filter(e => new URL(e.name).pathname === resource).at(-1)?.name || resource);
        const { useStore } = await load('/src/engine/store.ts');
        const { getChampionById } = await load('/src/data/champions.ts');
        const { getWeaponAttackOptions } = await load('/src/data/weaponAttacks.ts');
        const { getOriginalRuneSelectionManaCost } = await load('/src/data/runes.ts');
        await (await load('/src/data/dungeonData.ts')).preloadDungeonData();
        await (await load('/src/data/originalWallOverlayData.ts')).preloadOriginalWallOverlayData();
        const get = useStore.getState;
        get().addToParty(getChampionById(14), 'resurrect');
        const starter = get();
        const setup = (level, x, y, typeId) => {
            useStore.setState(starter, true);
            get().goToLevel(level, [y, x], 'NORTH');
            const weapon = {
                id: 'staff', category: 'Weapon', typeId, mapIndex: level, x, y, tilePos: 'North',
                rawName: typeId === 7 ? 'The Firestaff' : typeId === 45 ? 'The Firestaff (Complete)' : 'Sword',
            };
            useStore.setState({
                championEquipment: { 14: { rightHand: weapon } }, movementCooldown: 0,
                gamePhase: 'exploration', paused: false, sleeping: false, optionsModalOpen: false,
                damageEvents: [], pendingSensorEvents: [],
            });
            return which => get().attackFront(14, getWeaponAttackOptions(weapon).find(o => o.enumName === which).attackType);
        };
        const tick = n => {
            const now = Date.now();
            for (let i = 0; i < n; i++) get().tickGameplayFrame(0.1, now + i*100);
        };
        window.ending = { get, set: useStore.setState, tick, setup, getOriginalRuneSelectionManaCost };
    });

    const order = await page.evaluate(() => {
        const { get, tick, setup } = window.ending;
        return [[13, false], [45, false], [7, true], [7, false]].map(([staff, retreat]) => {
            setup(0, 1, 5, staff);
            get().moveForward();
            tick(7);
            const welcome = get().visibleTexts.has('0_1_4_31');
            get().moveForward();
            tick(6);
            const open = get().openDoors.has('0,2,1');
            if (retreat) get().moveBackward();
            tick(18);
            const s = get();
            return { staff, welcome, open, retreat, x: s.position[1], y: s.position[0], phase: s.gamePhase,
                entrance: s.openTeleporters.has('0,3,1'), arrival: s.openTeleporters.has('0,1,9'),
                facing: s.direction };
        });
    });
    for (const [i, trial] of order.entries()) {
        const ref = data.order[i];
        assert.equal(trial.welcome, ref.welcome);
        assert.equal(trial.open, ref.welcome);
        assert.equal(trial.entrance, ref.welcome);
        assert.equal(trial.arrival, false);
        if (trial.phase === 'alternate_ending') assert.equal(trial.facing, 'NORTH');
        assert.deepEqual([trial.x, trial.y], [ref.arrival.x, ref.arrival.y]);
        assert.equal(trial.phase, ref.final.hp === 0 ? 'alternate_ending' : 'exploration');
    }
    await shot('order');
    const death = await page.evaluate(() => {
        const { get } = window.ending;
        const start = get().alternateEndingSequence.startedAt;
        for (let i = 0; i < 200 && get().gamePhase !== 'game_over'; i++) get().tickGameplayFrame(0.1, start + i*100);
        return get().gamePhase;
    });
    assert.equal(death, 'game_over');
    console.log('Order controls passed.');
    const staff = await page.evaluate(() => {
        const { get, set, setup, getOriginalRuneSelectionManaCost } = window.ending;
        return [false, true].map(full => {
            setup(13, 24, 4, 7);
            set({ championVitals: { 14: { ...get().championVitals[14], mana: 100 } } });
            if (full) {
                const equip = get().championEquipment[14];
                set({ championEquipment: { 14: { ...equip, leftHand: {
                    ...equip.rightHand, id: 'torch', rawName: 'Torch', typeId: 2,
                } } } });
            }
            const runes = [], mana = [];
            for (const rune of ['lo','zo','kath','ra']) {
                get().spendPreparedSpellMana(14, getOriginalRuneSelectionManaCost(runes, rune));
                runes.push(rune);
                mana.push(get().championVitals[14].mana);
            }
            get().castSpell(14, runes);
            mana.push(get().championVitals[14].mana);
            const e = get().championEquipment[14];
            if (full) return { mana, dropped: get().floorItems.some(o => o.category === 'Misc' && o.typeId === 51
                && o.x === 24 && o.y === 4 && o.mapIndex === 13) };
            const used = get().useItemOnFrontWall(14, e.leftHand.id, 'leftHand');
            const transformed = get().useItemOnFrontWall(14, e.rightHand.id, 'rightHand');
            const newType = get().championEquipment[14].rightHand.typeId;
            get().turnRight();
            get().turnRight();
            for (let n = 0; n < 3; n++) {
                get().moveForward();
                get().tickFrame(1, Date.now() + n*1000);
            }
            return { mana, used, transformed, newType, enabled: get().openTeleporters.has('13,1,23') };
        });
    });
    assert.equal(staff[0].newType, data.amalgam[0].weaponAfter);
    assert.ok(staff[0].enabled && staff[0].used && staff[0].transformed);
    assert.equal(staff[1].dropped, data.amalgam[1].dropped);
    for (const [i, result] of staff.entries()) assert.deepEqual(result.mana, data.amalgam[i].mana);
    console.log('Zokathra and Firestaff checks passed.');

    const fusion = await page.evaluate(() => {
        const { get, setup } = window.ending;
        return [[false, false], [false, true], [true, false], [true, true]].map(([east, south]) => {
            const command = setup(12,16,1,45);
            const now = Date.now();
            if (east) command('Fluxcage');
            // Advance attack recovery in isolation, leaving Chaos in the same corner.
            get().tickFrame(3, now + 3000);
            get().strafeLeft();
            get().tickFrame(1, now + 4000);
            get().moveBackward();
            if (south) command('Fluxcage');
            get().tickFrame(3, now + 7000);
            get().moveForward();
            command('Fuse');
            const s = get();
            return {
                east, south, phase: s.gamePhase, x: s.position[1], y: s.position[0],
                cages: s.activeFluxcages.map(c => [c.x, c.y]),
            };
        });
    });
    for (const [i, trial] of fusion.entries()) {
        const ref = data.fusion[i];
        assert.deepEqual([trial.x, trial.y], [ref.start.x, ref.start.y]);
        assert.deepEqual(trial.cages, ref.cages.map(c => c.slice(0, 2)));
        assert.equal(trial.phase, ref.changes ? 'endgame' : 'exploration');
    }
    await shot('fusion');
    const pages = [];
    for (const elapsed of [5500, 18500, 34500, 50500, 66500, 100100]) {
        const stage = await page.evaluate(elapsed => {
            const { get } = window.ending;
            const seq = get().endgameSequence;
            get().tickFrame(0.01, seq.startedAt + elapsed);
            const s = get();
            return { phase: s.gamePhase, type: s.creatures.find(c => c.id === seq.lordChaosId).typeId,
                shown: s.endgameSequence?.shownMessageCount,
                text: s.lastCastResult?.message?.replace(/\s+/g, ' ') };
        }, elapsed);
        assert.equal(stage.type, elapsed === 5500 ? 25 : 26);
        if (stage.shown) {
            assert.equal(stage.shown, pages.length + 1);
            await page.getByRole('status').filter({ hasText: stage.text }).waitFor();
            pages.push(stage.text);
        }
        assert.equal(stage.phase, elapsed >= 100_000 ? 'victory' : 'endgame');
        if (stage.phase === 'victory') await page.getByText(/IAIDO.*RUYITO/i).first().waitFor();
        await shot('frame-' + elapsed);
    }
    assert.equal(new Set(pages).size, 4);
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'ending.json'),
        JSON.stringify({ assisted: true, order, death, staff, fusion, pages }, null, 2) + '\n');
    console.log('Fusion, four pages and champion screen passed.');
}

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1250, height: 800 } });
        page.setDefaultTimeout(60_000);
        await run(page);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
