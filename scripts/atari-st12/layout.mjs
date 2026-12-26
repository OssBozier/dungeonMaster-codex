// Extract test coordinates independently of the TypeScript map and link tables.
import { writeFileSync } from 'node:fs';
import { inspectSTX } from '../atari-st12-disk.mjs';

const { dungeon: data, diskSHA256 } = inspectSTX(process.argv[2]);
const word = pos => data.readUInt16BE(pos);
const start = data.length - word(2);
const maps = Array.from({ length: data[4] }, (_, map) => {
    const offset = 44 + map * 16;
    const size = word(offset + 8);
    const width = ((size >> 6) & 31) + 1;
    const height = (size >> 11) + 1;
    const tiles = word(offset);
    const grid = Array.from({ length: height }, (_, y) =>
        Array.from({ length: width }, (_, x) => data[start + tiles + x * height + y]));
    return { map, width, height, x: data[offset + 6], y: data[offset + 7], tiles, grid };
});
writeFileSync(process.argv[3], JSON.stringify({ diskSHA256, maps }));
