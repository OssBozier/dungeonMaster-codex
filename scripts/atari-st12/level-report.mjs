// Bundle only the local comparison evidence. State files and the disk stay outside the report.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir = resolve(process.argv[2]);
const end = resolve(process.argv[3]);
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const sources = [];
const picture = (src, alt) => {
    sources.push(relative(dir, src).replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/'));
    return '<img alt="' + alt + '" src="data:image/png;base64,' + readFileSync(src).toString('base64') + '">';
};
const results = json(join(dir, 'comparison.json'));
const content = json(join(dir, 'content.json'));
const surface = existsSync(join(dir, 'surface.json')) ? json(join(dir, 'surface.json')) : null;
if (surface) {
    assert.equal(surface.disk, content.diskSHA256);
    assert.equal(surface.maps.length, 14);
    assert.deepEqual(surface.errors, []);
    assert.equal(surface.total, surface.maps.reduce((sum, m) => sum + m.rows.length, 0));
    assert.equal(surface.matched, surface.total - surface.differences.length);
}
const original = json(join(end, 'ending.json'));
const browser = json(join(end, 'browser/ending.json'));
const interactions = json(join(dir, 'interactions.json'));
const potions = json(join(dir, 'potions.json'));
const active = existsSync(join(dir, 'active-rest.json')) ? json(join(dir, 'active-rest.json')) : null;
if (active) assert.equal(active.length, 14);
const remote = json(join(dir, 'remote/remote.json'));
assert.equal(remote.disk, content.diskSHA256);
assert.deepEqual(remote.results.hall, [0, 9, 1, 0]);
assert.deepEqual(remote.results.chest.destination, [8, 9, 7]);
assert.equal(Object.keys(remote.results.wasps).length, 4);
assert.deepEqual(remote.results.complete.at(-1), [10416, 0, 0]);
assert.deepEqual(remote.results.incomplete.at(-1), [65534, 4, 4]);
const remoteNotes = {
    0: 'The incomplete staff sent the party to the sealed Lord Order chamber, facing north. The entrance stayed active.',
    8: 'The pressure plate sent the potion to the south corner and the Green Gem chest to the west corner of (9,7).',
    10: 'The Solid Key released four Giant Wasps from these enclosed squares.',
    13: 'The completed Firestaff sent a coin to map 12. Two passages closed one tick later. The incomplete staff left both open.'
};
const campaign = process.argv[4] ? json(resolve(process.argv[4])) : null;
const live = process.argv[5] ? json(resolve(process.argv[5])) : null;
const liveReloads = live && process.argv.includes('--verify-live-reloads') ?
    json(join(dir, 'browser-monsters-reloads.json')) : null;
if (live) {
    const replay = json(join(dir, 'browser-monsters.json'));
    assert.deepEqual(replay.trace, live.trace);
    assert.deepEqual(replay.party, live.party);
    assert.equal(replay.elapsedGameTimeTicks, live.elapsedGameTimeTicks);
    assert.deepEqual(replay.failure?.position, live.failure?.position);
    assert.equal(replay.gamePhase, live.gamePhase);
    assert.ok(live.failure || live.gamePhase === 'victory');
    if (!live.failure) {
        assert.deepEqual(live.levels, Array.from({ length: 14 }, (_, i) => i));
        assert.equal(live.trace.at(-1).event, 'victory');
        assert.equal(live.party.length, 4);
        assert.ok(live.party.every(c => c.hp > 0));
    }
    if (liveReloads) {
        assert.deepEqual(liveReloads.saves, live.trace.filter(row => row.event === 'stairs').map(row => row.tick));
        assert.deepEqual(liveReloads.trace, live.trace);
        assert.deepEqual(liveReloads.party, live.party);
        assert.equal(liveReloads.elapsedGameTimeTicks, live.elapsedGameTimeTicks);
        assert.equal(liveReloads.gamePhase, live.gamePhase);
    }
}
const chromeRun = campaign && existsSync(join(dir, 'browser-campaign.json')) ? json(join(dir, 'browser-campaign.json')) : null;
const reloads = campaign && existsSync(join(dir, 'browser-reloads.json')) ? json(join(dir, 'browser-reloads.json')) : null;
if (reloads) {
    assert.deepEqual(reloads.saves, campaign.trace.filter(row => row.event === 'stairs').map(row => row.tick));
    assert.deepEqual(reloads.trace, campaign.trace);
    assert.deepEqual(reloads.party, campaign.party);
    assert.equal(reloads.gamePhase, 'victory');
}
const gate = json(join(dir,'worm-gate/worm-gate.json'));
assert.equal(gate.disk, content.diskSHA256);
assert.ok(gate.reentry.every(r => r.wallOpen && r.door === 0 && r.wormPads.every(Boolean)));
assert.equal(gate.stairControl.stairs.entered, null);
assert.ok(gate.stairControl.floor.entered);
if (chromeRun) {
    assert.deepEqual(chromeRun.trace, campaign.trace);
    assert.deepEqual(chromeRun.party, campaign.party);
    assert.equal(chromeRun.gamePhase, 'victory');
}
const htmlText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const exactDrinks = potions.results.filter(r => r.actual === r.result).length;
assert.equal(potions.results.length, 84);
assert.deepEqual(potions.results.map(({kind, base, power, result}) => ({kind, base, power, result})), interactions.potions);
assert.ok(potions.results.every(r => r.passed && r.actual === r.expected && Math.min(r.actual, 170) === r.result));
assert.equal(potions.caps.length, 8);
assert.ok(potions.caps.every(r => r.result === 250));
if (campaign) {
    assert.equal(campaign.gamePhase, 'victory');
    assert.deepEqual(campaign.levels, Array.from({length: 14}, (_, i) => i));
    assert.equal(campaign.trace.at(-1).event, 'victory');
    assert.equal(campaign.party.length, 4);
    assert.ok(campaign.party.every(c => c.hp > 0));
}
assert.equal(original.disk, content.diskSHA256);
assert.equal(content.status, 'passed');
assert.ok(original.assisted && browser.assisted);
assert.equal(browser.pages.length, 4);
assert.equal(results.maps.length, 14);
assert.equal(content.levels.length, 14);
assert.ok(results.synchronized && !results.errors.length);
assert.equal(interactions.coins.at(-1)[1], 0);
assert.equal(interactions.waterskin[3][0], 0);
assert.equal(interactions.riddles[2][2], 0);
const pairs = [
    ['Lord Order', 'order', 'order', 'The incomplete staff activates the Hall trap. Backing away before it opens avoids the transfer. The completed staff does not trigger the trap.'],
    ['The Grey Lord', 'fusion-940', 'frame-18500', 'This prepared corner scenario used two Fluxcages and Fuse with the original Chaos timer. Neither a single cage nor an empty corner produced this outcome. Two control trials delayed his next move.'],
    ['Survivors', 'fusion-5250', 'frame-100100', 'The four messages lead to a final champion screen. This trial used Iaido alone.'],
];
const labels = ['Hall of Champions', 'The first gate', 'The two-coin door', 'Worm corridors',
    'Pit crossings', 'The Riddle Room', 'The Firestaff', 'Junctions', 'The Ra Key',
    'The teleporter ring', 'The Ruby Key', 'The Master Key', 'Lord Chaos', 'Dragon Lair'];
const direction = ['N','E','S','W'];
const place = ([n,x,y,d]) => 'M' + n + ' (' + x + ', ' + y + ') ' + direction[d];
const controls = {F:'Forward',B:'Back',L:'Turn left',R:'Turn right',W:'Step left',E:'Step right'};
const movement = key => [...key].map(k => controls[k]).join(' → ');
const kind = { trick:'False wall', stairs:'Stairs', pit:'Pit', door:'Door', wall:'Wall', floor:'Floor', teleporter:'Teleporter' };
const rows = results.maps.flatMap(m => m.rows);
const skipped = results.maps.flatMap(m => m.skipped).length;
const fmt = value => value.toLocaleString('en-US');
const testedSteps = results.total + (surface?.total || 0);
const matchingSteps = results.matched + (surface?.matched || 0);
const unsampled = surface?.maps.flatMap(m => m.skipped) || [];
const unsampledFloors = unsampled.filter(([kind]) => kind === 'floor').length;
const targets = rows.filter(r => r.key.length === 1).length + (surface?.total || 0);
if (surface) {
    assert.equal(targets + skipped + unsampled.length, content.dungeon.tiles);
    assert.equal(surface.firstPass.total, surface.maps[10].total);
    for (const [map, x, y] of [[8,18,29], [9,22,24], [10,24,24]]) {
        const exits = rows.filter(r => r.equal && r.key === 'FF' &&
            r.reference[0] === map && r.reference[1] === x && r.reference[2] === y);
        assert.equal(exits.length, 2);
    }
}
const samples = rows.reduce((n,r) => n + (r.samples?.length || 0), 0);
const saves = results.maps.filter(m => m.saveDifferences.length === 0).length;
const sleep = results.maps.reduce((n, m) => n + m.recovery.compared, 0);
const sleepDiff = results.maps.reduce((n, m) => n + m.recovery.differences.length, 0);
function wakeDetails(map, snapshot) {
    if (!active) return '';
    const row = active[map];
    assert.equal(row.map, map);
    assert.equal(row.snapshot, snapshot);
    const timing = n => n === null ? 'asleep through 128 ticks' : 'sleep ended after ' + n + (n === 1 ? ' tick' : ' ticks');
    const interrupted = row.trials.some(t => t.wakeAfter !== null) || row.atariWakeAfter !== null;
    return '<details class="wake"><summary>Sleep with monsters active &nbsp; / &nbsp; ' +
        (interrupted ? 'Interrupted sleep, timing varies' : 'All trials stayed asleep') + '</summary>' +
        '<p>Atari ST &nbsp; ' + timing(row.atariWakeAfter) +
        (row.atariAfterWake ? '. Health after another 24 frames was ' + row.atariAfterWake.hp + ' HP' : '') + '.</p>' +
        '<p>Chrome used the same starting position and vitals, with ' + row.groupCount +
        ' local monster groups at their recorded squares. Enemy actions, traps and projectiles were enabled. Prior cooldowns and random choices differ.</p><ul>' +
        row.trials.map(t => '<li>Seed ' + t.seed + ' &nbsp; ' + timing(t.wakeAfter) + ', ' + t.hp + ' HP</li>').join('') +
        '</ul><p>These runs are separate from the recovery counts, which isolate the party update.</p></details>';
}
const campaignSummary = () => campaign ? '<details class="win"><summary>Stationary enemies &nbsp; / &nbsp; Victory with four survivors</summary>' +
    '<p>The party travelled from the Hall of Champions to the dragon and back to Lord Chaos. This was a separate test using the game engine directly. It used a known map and fixed random seed. The party moved and used real items. Enemies stayed in place and took no turns.</p>' +
    '<p>' + campaign.counts.move.toLocaleString('en-US') + ' movement events, ' + campaign.counts.stairs +
    ' stair crossings and ' + campaign.elapsedGameTimeTicks.toLocaleString('en-US') + ' game ticks. Remaining health in the final party</p><ul>' +
    campaign.party.map(c => '<li>' + htmlText(c.name) + ' &nbsp; ' + c.hp + ' HP</li>').join('') + '</ul>' +
    (reloads ? '<p>In a second Chrome run, the game was saved and reloaded at each of the ' + reloads.saves.length +
        ' stair crossings. All subsequent events and final health values matched the uninterrupted route.</p>' : '') +
    (chromeRun ? '<p>Chrome and the standalone engine produced the same ' + chromeRun.trace.length.toLocaleString('en-US') +
        ' events, including the final roster. This is the browser victory screen.</p>' +
        picture(join(dir, 'browser-victory.png'), 'Stamm, Hissssa, Chani and Wuuf at victory') : '') +
    '<p>Choose a level above and open its route log to inspect inventory changes, switches and other actions. The separate ending screenshots show the one-champion emulator comparison.</p></details>' : '';
const liveSummary = () => live ? '<details class="combat"><summary>Moving enemies &nbsp; / &nbsp; ' +
    (live.failure ? 'Reached level ' + live.levels.length + ' of 14' : 'Victory on the active route') + '</summary>' +
    '<p>Enemies move and attack on this route. Chrome and the standalone engine agreed on ' +
    live.trace.length.toLocaleString('en-US') + ' events through tick ' + live.elapsedGameTimeTicks.toLocaleString('en-US') +
    '. Both use the same scripted decisions, map knowledge and fixed random seed. This comparison is between two runs of the port.</p>' +
    (liveReloads ? '<p>A separate run saved and reloaded at all ' + liveReloads.saves.length +
        ' stair crossings. Every recorded event, the last tick and the party’s remaining health still matched.</p>' : '') +
    (live.failure ? '<p>Stopped at ' + htmlText(live.failure.position.join(', ')) + '. ' +
        htmlText(live.failure.message.split('\n')[0]) + '</p>' :
        picture(join(dir, 'browser-victory-monsters.png'), 'Victory with autonomous monster turns')) +
    '<p>Party at the end of the trial</p><ul>' + live.party.map(c => '<li>' + htmlText(c.name) + ' &nbsp; ' +
        c.hp + ' HP</li>').join('') + '</ul></details>' : '';
function routeFor(map, run, label) {
    if (!run || !run.levels.includes(map)) return '';
    const events = run.trace.filter(e => e.position[0] === map);
    const keyEvents = events.filter(e => e.event !== 'move');
    return '<details class="route ' + (run === campaign ? 'controlled' : 'moving') + '"><summary>' + label + ' &nbsp; / &nbsp; ' + keyEvents.length +
        ' events</summary><p>Ordinary moves are omitted. Each row shows the game tick and local square after the action.</p>' +
        '<div class="scroll"><ul>' + keyEvents.map(({ tick, event, position: [,x,y], details }) =>
            '<li><code>' + tick + ' &nbsp; (' + x + ', ' + y + ')</code> &nbsp; <strong>' + htmlText(event) + '</strong> ' +
            htmlText(Array.isArray(details) ? details.join(', ') : details) + '</li>').join('') + '</ul></div></details>';
}
const figure = (st, web, title) => '<div class="pair"><figure><figcaption>Atari ST 1.2 <span>Hatari</span></figcaption>' +
    picture(st, 'Atari ST ' + title) + '</figure><figure><figcaption>Browser game <span>Chrome</span></figcaption>' +
    picture(web, 'Browser ' + title) + '</figure></div>';
function extraChecks(n, snapshot) {
    if (!surface) return '';
    const m = surface.maps[n];
    assert.equal(m.map, n);
    assert.equal(m.snapshot, snapshot);
    assert.equal(m.rows.length, m.total);
    assert.equal(m.rows.filter(r => r.equal).length, m.matched);
    const floors = m.skipped.filter(([kind]) => kind === 'floor');
    const timing = n === 10 ? '<p>At the first key time, the two games differed on ' +
        surface.firstPass.differences.length + ' of these ' + m.total + ' squares. With no key pressed, two groups changed squares over the next two PAL frames. The table below shows the complete repeat on this level, pressing the key four frames later.</p>' +
        '<ul>' + surface.firstPass.differences.map((r,i) => {
            const changes = surface.firstPass.controls[i];
            const group = sample => sample.groups.map(g => 'group ' + g.index).join(', ') || 'empty';
            assert.deepEqual(changes.target, r.target);
            return '<li>(' + r.target.join(', ') + ') &nbsp; ' + group(changes.samples[0]) + ' to ' +
                group(changes.samples.at(-1)) + '. Initial Atari outcome ' + place(r.reference) +
                ', initial Chrome outcome ' + place(r.actual) + '.</li>';
        }).join('') + '</ul>' : '';
    return '<details class="extra"><summary>Additional floors and walls &nbsp; / &nbsp; ' +
        m.matched + ' of ' + m.total + ' matched</summary><p>Each trial starts one square away and uses the forward key. ' +
        (m.skipped.length - floors.length) + ' walls and ' + floors.length + ' floors lacked a stable approach from a neighbouring square other than a wall or stairs.' +
        (floors.length ? ' The separate test for ' + floors.map(([,x,y]) => '(' + x + ', ' + y + ')').join(', ') +
            (n === 12 ? ' sent the Firestaff coin onto the two enclosed sensors.' :
                ' reached the landing from both neighbouring stairways.') : '') +
        '</p>' + timing + '<div class="scroll"><table><thead><tr><th>Square</th><th>Start</th><th>Atari</th><th>Chrome</th><th>Result</th></tr></thead><tbody>' +
        m.rows.slice().sort((a,b) => Number(a.equal) - Number(b.equal)).map(r =>
            '<tr><td>' + kind[r.kind] + ' (' + r.target.join(', ') + ')</td><td>' + place(r.start) + '</td><td>' +
            place(r.reference) + '</td><td>' + place(r.actual) + '</td><td>' + (r.equal ? 'Match' : 'Differs') + '</td></tr>').join('') +
        '</tbody></table></div></details>';
}
const section = results.maps.map((m,n) => {
    const c = content.levels[n];
    const entering = json(join(dir, 'input-' + String(n).padStart(2, '0') + '.json'));
    assert.equal(entering.disk, content.diskSHA256);
    if (n === 3) assert.equal(gate.snapshot, entering.snapshot);
    assert.equal(c.map, n);
    assert.equal(m.map, n);
    assert.equal(m.rows.length, m.total);
    const facts = [c.counts.tiles + ' tiles', c.counts.sensors + ' sensors', c.counts.monsters + ' starting monsters',
        'Content ' + c.status, m.saveDifferences.length ? 'Save differences in ' + m.saveDifferences.join(', ') : 'Save and reload passed'];
    facts.push((m.recovery.compared - m.recovery.differences.length) + '/' + m.recovery.compared + ' rest ticks');
    return '<article hidden><header><div><small>Level ' + (n+1) + ' of 14 &nbsp; / &nbsp; ' + place(entering.source.pose) + '</small><h2>' +
        labels[n] + '</h2></div><strong>' + fmt(m.matched + (surface?.maps[n].matched || 0)) + ' / ' +
        fmt(m.total + (surface?.maps[n].total || 0)) + ' movements</strong></header>' +
        figure(join(dir, 'level-' + n + '.png'), join(dir, 'browser-' + n + '.png'), labels[n]) +
        '<p class="facts">' + facts.join(' &nbsp; · &nbsp; ') + '</p>' +
        (m.skipped.length ? '<p>Outside the walking test, ' + m.skipped.map(([type,x,y]) => type + ' (' + x + ', ' + y + ')').join(', ') +
            '. No adjoining non-wall approach. Separate trigger check &nbsp; ' + remoteNotes[n] + '</p>' : '') +
        (n === 3 ? '<p>After the coin killed the mummy, a worm returned to the pressure plate. The passage, exit and four worm teleporters stayed open in Hatari. A separate test blocked the retreat from the doorway. The worm could enter the next square only when a copy of the staircase was changed to a floor.</p>' : '') +
        '<details><summary>Inspect ' + m.total + ' baseline movement checks</summary><div class="scroll"><table><thead><tr><th>Square</th><th>Start</th><th>Command</th><th>Atari</th><th>Chrome</th><th>Result</th></tr></thead><tbody>' +
        m.rows.map(r => '<tr><td>' + kind[r.kind] + ' (' + r.target.join(', ') + ')</td><td>' + place(r.start) + '</td><td>' + movement(r.key) +
            '</td><td>' + place(r.reference) + '</td><td>' + place(r.actual) + '</td><td>' + (r.equal ? 'Match' : 'Differs') +
            (r.samples ? ' · ' + r.samples.length + ' samples' : '') + '</td></tr>').join('') +
        '</tbody></table></div></details>' + extraChecks(n, entering.snapshot) + wakeDetails(n, entering.snapshot) +
        routeFor(n, live, 'Route with moving enemies') + routeFor(n, campaign, 'Route with stationary enemies') + '</article>';
}).join('');
const endings = pairs.map(([title,a,b,explanation]) => '<article hidden><small>Prepared ending test</small><h2>' + title + '</h2>' +
    figure(join(end, a + '.png'),join(end,'browser', b + '.png'), title) + '<p>' + explanation + '</p></article>').join('');
const options = [...labels.map((s,n) => String(n+1).padStart(2,'0') + ' · ' + s), ...pairs.map(p => 'Ending · ' + p[0])];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dungeon Master | Fourteen levels</title><link rel="icon" href="data:,">
<style>
*{box-sizing:border-box}body{color:#eff0dc;background:#0b1916;font:16px/1.55 system-ui;margin:0}
main{width:min(1216px,96%);padding:32px 13px 80px;margin:auto}
h1,h2{font:normal clamp(32px,4.4vw,56px)/1.06 Georgia;margin:8px 0 12px;letter-spacing:-.03em}
h2{font-size:clamp(30px,3.6vw,44px)}small,figcaption{color:#d7bf82;font-size:13px;letter-spacing:.09em;text-transform:uppercase}
p{color:#c6d5cb;max-width:99ch}strong{color:#97dfb7;font-variant-numeric:tabular-nums}
nav,header,figcaption,.metrics{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.metrics{border-block:1px solid #365247;margin:21px 0;padding:13px 0}.metrics div{display:grid;color:#c6d5cb;font-size:14px}
.metrics strong{font:normal 30px Georgia;color:#f3dfad}nav{margin-bottom:26px}
button,select{font:inherit;color:inherit;background:#143027;border:1px solid #446457;border-radius:7px;padding:10px 14px;cursor:pointer;min-height:46px}
select{flex:1;min-width:150px}button:hover,select:hover{background:#214539}button:disabled{opacity:.4;cursor:default}
:focus-visible{outline:3px solid #f6d697}figure{margin:0;min-width:0}figcaption{padding:10px 0}figcaption span{font-size:12px;color:#9ab7aa}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:18px}img{background:black;display:block;width:100%;aspect-ratio:8/5;object-fit:contain;border:1px solid #466456}figure:first-child img{image-rendering:pixelated}
details{border-top:1px solid #365247;margin-top:14px}summary{padding:14px 0;color:#ebd7a5;cursor:pointer;font-weight:600}
.scroll{overflow:auto;max-height:65vh}table{border-collapse:collapse;width:100%;white-space:nowrap;font-size:14px}th,td{text-align:left;border-bottom:1px solid #29483d;padding:8px}th{background:#16322a;position:sticky;top:0}td:last-child{color:#a8e6c1}
code{overflow-wrap:anywhere;color:#9ab7aa}.facts{font-size:14px}article{scroll-margin:12px}
.route ul{list-style:none;padding:0;margin:0}.route li{border-bottom:1px solid #29483d;padding:6px}.route code{display:inline-block;min-width:150px}
.win img,.combat img{max-width:900px}
@media(max-width:720px){main{padding:20px 10px 40px}.pair{grid-template-columns:1fr;gap:8px}.metrics{display:grid;grid-template-columns:1fr 1fr}nav{display:grid;grid-template-columns:1fr 1fr}select{grid-column:1/-1;grid-row:1;width:100%}figcaption{font-size:12px}h2{margin-bottom:2px}}
</style></head><body><main>
<small>Dungeon Master &nbsp; / &nbsp; English Atari ST 1.2</small>
<h1>Fourteen levels, side by side</h1>
<p>Compare the original disk running in Hatari with the local game in Chrome. Each scene starts from a prepared position. The numbers measure travel and game state. Graphics, combat rolls and whole-game timing can differ.</p>
<div class="metrics"><div><strong>${fmt(matchingSteps)} / ${fmt(testedSteps)}</strong>Movement cases</div><div><strong>${fmt(samples)}</strong>Teleporter samples</div><div><strong>${saves} / 14</strong>Browser save checks</div><div><strong>${fmt(content.records.active)}</strong>Active disk records</div></div>
${surface ? '<p>The ' + fmt(results.total) + ' baseline cases and ' + fmt(surface.total) + ' additional floor and wall checks cover ' + fmt(targets) + ' distinct target squares. Each test checks position and facing. Stair landings also have six follow-up commands each. Level 11 includes a full repeat after two enemy groups moved. Its original three differences appear under additional floors and walls.</p>' : ''}
<nav aria-label="Comparison scenes"><button id="prev">← Previous</button><select aria-label="Scene">${options.map(s=>'<option>'+s+'</option>').join('')}</select><button id="next">Next →</button></nav>
${section}${endings}
${active ? '<p>With enemies active, sleep interruptions varied on levels ' + active.filter(r => r.atariWakeAfter !== null || r.trials.some(t => t.wakeAfter !== null)).map(r => r.map + 1).join(' and ') + '. Open the sleep results for each level to see the actual timings.</p>' : ''}
${campaignSummary()}
${liveSummary()}
<details><summary>Stat potions &nbsp; / &nbsp; ${exactDrinks} identical results and ${potions.results.length-exactDrinks} expected differences</summary>
<p>Four attributes, seven starting values and three potion strengths produced ${potions.results.length} comparisons. The higher results all come from lifting the Atari ceiling of 170. The strength of the boost still tapers above 120 and 150. All ${potions.caps.length} browser checks starting at 249 or 250 finished at 250.</p>
<p>With Iaido at 43 Dexterity, a power 40 Ros potion raised him to 52. A save and reload now preserve that value, even though his normal Dexterity is 55.</p></details>
<details><summary>What the checks establish</summary>
<p>The original game booted from a read-only copy of the supplied disk. After recruiting Iaido and crossing the Hall, the harness placed the party near each exit. The original program handled all 13 downward crossings. The browser used the same stair approaches and the forward key. The pictures show the two views at the recorded coordinates.</p>
<p>Each movement check compares map, local coordinates and direction. The tests include both directions of every stairway, six follow-up commands per landing, doors, false walls, pits, teleporters and sample corridors. The Hall return mechanism also has its own ending test.</p>
<p>During rest, ${sleep-sleepDiff} of ${sleep} tick samples matched for health, stamina, mana, food and water after starting from the same values. The browser comparison isolates the party update. The Atari observation stops at wake or 128 ticks. Enemy actions and wake timing are outside that comparison.</p>
<p>The first pass compared a fresh browser room with a running Atari world. For the second pass, occupied target squares and the open Hall gate used their recorded starting conditions. For timed teleporters the comparison starts when the party moves, using the last observation of each tick for up to nine observations. Short traces end when the champion dies. Stationary results use the end position.</p>
<p>Save checks used a fresh browser profile. Each reload compares position, heading, champion IDs, Iaido’s health, doors, walls, open pits, teleporters, monster positions and health, and floor items. Monster movement is held still for the isolated browser movement trials.</p>
<p>Additional checks covered ${content.dungeon.tiles.toLocaleString('en-US')} tiles, ${content.dungeon.sensors} sensors, ${content.tables.creatureTypes} monster definitions, ${content.doorThrows.checked} throws, three drinks per waterskin, the two-coin door and the Riddle Room. The four boosted attributes retain the requested potion ceiling of 250. The original limit is 170.</p>
<p>These trials cannot establish uninterrupted completion in both engines, identical enemy decisions or every possible combination of objects and events. ${skipped} teleporters lacked a walking approach and had separate trigger tests. ${surface ? 'The additional checks excluded ' + fmt(unsampled.length - unsampledFloors) + ' walls and ' + fmt(unsampledFloors) + ' floors without a suitable approach. ' : ''}Select an ending in the menu to view the prepared late-game tests.</p>
<p>STX SHA-256<br><code>${content.diskSHA256}</code></p></details>
<script>
const scenes=[...document.querySelectorAll('article')],select=document.querySelector('select'),prev=document.querySelector('#prev'),next=document.querySelector('#next');
function draw(n){n=Math.max(0,Math.min(n,scenes.length-1));select.selectedIndex=n;scenes.forEach((s,i)=>s.hidden=i!==n);prev.disabled=n===0;next.disabled=n===scenes.length-1}
prev.onclick=()=>draw(select.selectedIndex-1);next.onclick=()=>draw(select.selectedIndex+1);select.onchange=()=>draw(select.selectedIndex);draw(0)
</script></main></body></html>`;
const output = join(dir, 'DM-14-levels.html');
writeFileSync(output, html);
let index = 0;
const preview = html.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, () => sources[index++]);
assert.equal(index, sources.length);
writeFileSync(join(dir, 'index.html'), preview);
console.log(output, Buffer.byteLength(html), 'bytes');
