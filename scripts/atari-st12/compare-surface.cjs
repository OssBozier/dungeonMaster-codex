// Probe all additional walkable approaches from surface.py in a fresh game.
// Compare poses only. Damage and the effects of switches need their own trials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const { start, compare } = require('./compare-levels.cjs');
const dir = path.resolve(process.argv[2]);
const file = name => path.join(dir, name);
const read = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const partial = process.argv.includes('--partial');

(async () => {
    const layout = read('layout.json');
    const maps = [];
    const errors = [];
    let firstPass;
    const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        page.on('pageerror', e => errors.push(e.message));
        await start(page);
        for (const map of layout.maps) {
            const n = map.map;
            const name = 'input-' + String(n).padStart(2, '0') + '.json';
            if (partial && !fs.existsSync(file('surface/' + name))) continue;
            const baseline = read(name);
            const early = read('surface/' + name);
            const repeat = n === 10 && (!partial || fs.existsSync(file('surface/no-key.json')));
            const trace = repeat ? read('surface/input-10-wait8.json') : early;
            if (repeat) {
                assert.equal(trace.delay, 8);
                assert.equal(early.snapshot, trace.snapshot);
                assert.deepEqual(early.results.map(r => [r.target, r.start.pose]), trace.results.map(r => [r.target, r.start.pose]));
                const { results } = await page.evaluate(compare, early);
                const controls = read('surface/no-key.json');
                const initialDifferences = results.filter(r => !r.equal);
                assert.deepEqual(initialDifferences.map(r => r.target), controls.map(c => c.target));
                firstPass = { map: n, total: results.length, differences: initialDifferences, controls, rows: results };
                console.log('Initial level 11 differences', initialDifferences.length, 'of', results.length);
            }
            assert.equal(trace.version, 1);
            assert.equal(trace.map, n);
            assert.equal(trace.snapshot, baseline.snapshot);
            assert.equal(trace.disk, layout.diskSHA256);
            assert.equal(trace.core, baseline.core);
            assert.deepEqual(trace.source, baseline.source);
            // No duplicate counting of the baseline, inaccessible targets or new trials.
            const targets = new Set();
            const add = (kind, [x, y]) => {
                const key = x + ',' + y;
                assert.ok(!targets.has(key), 'Duplicate target ' + key);
                targets.add(key);
                const type = map.grid[y][x] >> 5;
                assert.equal(kind, ['wall','floor','pit','stairs','door','teleporter','trick'][type]);
            };
            for (const trial of [...baseline.results, ...trace.results]) add(trial.kind, trial.target);
            for (const [kind,x,y] of [...baseline.skipped, ...trace.skipped]) add(kind, [x,y]);
            assert.equal(targets.size, map.width * map.height);
            const { results: rows, saveDifferences } = await page.evaluate(compare, trace);
            assert.deepEqual(saveDifferences, []);
            assert.equal(rows.length, trace.results.length);
            const matched = rows.filter(row => row.equal).length;
            console.log('Level', n+1, 'matched', matched, 'of', rows.length, 'extra approaches. Skipped', trace.skipped.length);
            maps.push({ map: n, snapshot: trace.snapshot, total: rows.length, matched, skipped: trace.skipped, rows });
        }
        if (!partial) assert.equal(maps.length, 14);
        const rows = maps.flatMap(m => m.rows);
        const differences = rows.filter(r => !r.equal);
        const result = { disk: layout.diskSHA256, total: rows.length, matched: rows.length - differences.length,
            differences, maps, errors, firstPass };
        fs.writeFileSync(file(partial ? 'surface-partial.json' : 'surface.json'), JSON.stringify(result) + '\n');
        const log = maps.length + ' levels, ' + result.matched + '/' + rows.length +
            ' additional floor and wall movements matched. ' + differences.length + ' differences.';
        console.log(log);
        if (!partial) fs.appendFileSync(file('progress.txt'), new Date().toISOString() + ' ' + log + '\n');
        assert.deepEqual(errors, []);
        if (differences.length) process.exitCode = 1;
    } finally {
        await browser.close();
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
