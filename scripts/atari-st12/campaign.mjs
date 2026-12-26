// From repo root: node scripts/atari-st12/campaign.mjs
// Assisted, deterministic store test. See docs/ATARI_ST_12_CAMPAIGN.md for scope.
// No save injection, map jumps, world edits, spawned items or free healing.
import { campaignClock, runCampaign } from './campaign-route.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function loadGame() {
    const dir = mkdtempSync(join(tmpdir(), 'dm-campaign-'));
    const outfile = join(dir, 'runtime.cjs');
    try {
        await build({
            stdin: { resolveDir: process.cwd(), contents: [
                    "export { preloadOriginalWallOverlayData } from './src/data/originalWallOverlayData'",
                    "export { getOriginalPreparedRuneManaCost } from './src/data/runes'",
                    "export { preloadGameDbData } from './src/data/gameDbData'",
                    "export { preloadDungeonData } from './src/data/dungeonData'",
                    "export { getGameMap, getChampionStartPositions } from './src/data/mapLoader'",
                    "export { getChampionById } from './src/data/champions'",
                    "export { getWeaponAttackOptions } from './src/data/weaponAttacks'",
                    "export { getMapMechanisms } from './src/data/mechanisms'",
                    "export { useStore } from './src/engine/gameplayStore'",
                    "export { STAIR_CONNECTIONS } from './src/engine/store'",
                ].join('\n') },
            bundle: true, outfile, platform: 'node', format: 'cjs',
            plugins: [{ name: 'vite-raw-data', setup(builder) {
                        builder.onLoad({ filter: /\.json$/ }, ({ path, suffix }) => suffix === '?raw' ? { contents: readFileSync(path, 'utf8'), loader: 'text' } : undefined);
                    } }],
        });
        globalThis.Audio = class {
            async play() { }
            pause() { }
        };
        const game = (await import(pathToFileURL(outfile))).default;
        await Promise.all([game.preloadGameDbData(), game.preloadDungeonData(), game.preloadOriginalWallOverlayData()]);
        return game;
    } finally {
        try {
            unlinkSync(outfile);
        } catch (err) {
            if (err.code !== 'ENOENT')
                throw err;
        }
        rmdirSync(dir);
    }
}
const monsters = process.argv.includes('--monsters');
assert(process.argv.slice(2).every(arg => arg === '--monsters'), 'Unknown campaign option');
const outputDir = join(process.cwd(), '.tmp', 'atari-campaign');
const output = join(outputDir, monsters ? 'monsters.json' : 'trace.json');
mkdirSync(outputDir, { recursive: true });
try {
    unlinkSync(output);
} catch (err) {
    if (err.code !== 'ENOENT')
        throw err;
}
const clock = campaignClock();
if (monsters) {
    // Monster movement callbacks keep the random function installed at import.
    Date.now = clock.now;
    Math.random = clock.random;
}

const game = await loadGame();
const result = runCampaign(game, assert, {
    clock, monsters,
    onStairs: row => console.log(row.tick, row.position.join(','), row.event, row.details)
});
const { trace, ...summary } = result;
writeFileSync(output, JSON.stringify({ ...summary, trace }) + '\n', 'utf8');
console.log(JSON.stringify(summary, null, 2));
console.log('Campaign trace saved to', output);
if (summary.failure)
    process.exitCode = 1;
