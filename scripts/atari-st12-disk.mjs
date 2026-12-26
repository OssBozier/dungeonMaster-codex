// Read-only Pasti v3 / FAT12 audit for the supplied English DM 1.2 floppy.
// No game files are extracted to disk, executed, or sent anywhere.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const block = 512;

// Only ordinary 512-byte file sectors are needed. Ignore track images and
// sectors whose CHRN does not match the physical track or has no data.
function sectorReader(image) {
    assert.equal(image.toString('ascii', 0, 4), 'RSY\0', 'Expected an unzipped STX image');
    assert.equal(image.readUInt16LE(4), 3, 'Expected Pasti version 3');
    const sectors = new Map();
    const word = i => image.readUInt16LE(i);
    const long = i => image.readUInt32LE(i);
    let offset = 16;
    for (let track = 0; track < image[10]; track++) {
        const end = offset + long(offset);
        const count = word(offset + 8);
        const described = word(offset + 10) & 1;
        const physical = image[offset + 14];
        const base = offset + 16 + (described ? 16 * count + long(offset + 4) : 0);
        assert(count <= 256 && base <= end && end <= image.length, 'Invalid STX track bounds');
        for (let j = 0; j < count; j++) {
            const at = offset + 16 + j * 16;
            const id = described ? image[at + 10] : j + 1;
            const flags = described ? image[at + 14] : 0;
            if (described && ((flags & 16) || (image[at + 11] & 3) !== 2 ||
                image[at + 8] !== (physical & 127) || image[at + 9] !== (physical >> 7))) continue;
            const pos = base + (described ? long(at) : j * block);
            if (pos + block > end) continue;
            const key = physical * 256 + id;
            const data = image.subarray(pos, pos + block);
            const score = (flags & 0x88) ? 1 : 0;
            const old = sectors.get(key);
            if (!old || old.score > score) sectors.set(key, { score, data });
            else if (old.score === score && !data.equals(old.data)) old.ambiguous = true;
        }
        offset = end;
    }
    const get = key => {
        const entry = sectors.get(key);
        assert(entry && !entry.ambiguous, 'Missing or ambiguous STX sector ' + key);
        return entry.data;
    };
    const boot = get(1);
    const perTrack = boot.readUInt16LE(24);
    const sides = boot.readUInt16LE(26);
    assert(perTrack && perTrack <= 32 && [1, 2].includes(sides), 'Unexpected floppy geometry');
    return index => {
        const track = Math.floor(index / perTrack);
        return get(256 * (Math.floor(track / sides) + 128 * (track % sides)) + index % perTrack + 1);
    };
}

function directory(read) {
    const boot = read(0);
    const clusters = boot[13];
    const fat = boot.readUInt16LE(14);
    const sectorsPerFat = boot.readUInt16LE(22);
    const root = fat + boot[16] * sectorsPerFat;
    const entries = boot.readUInt16LE(17);
    const first = root + Math.ceil(entries / 16);
    const total = boot.readUInt16LE(19);
    assert(boot.readUInt16LE(11) === block && clusters && fat && entries && first < total && total <= 8192,
        'Unsupported FAT12 volume');
    function fatByte(i) {
        assert(i < sectorsPerFat * block, 'Invalid FAT12 offset');
        return read(fat + (i >> 9))[i % block];
    }
    return name => {
        for (let i = 0; i < entries; i++) {
            const record = read(root + (i >> 4)).subarray(32 * (i % 16));
            if (!record[0]) break;
            if (record[0] === 229 || record[11] & 24) continue;
            const file = record.toString('ascii', 0, 8).trim() + '.' + record.toString('ascii', 8, 11).trim();
            if (name !== file.toUpperCase()) continue;
            const size = record.readUInt32LE(28);
            assert(size > 0 && size <= block * total, 'Invalid length for ' + name);
            const seen = new Set();
            let cluster = record.readUInt16LE(26);
            const out = Buffer.alloc(size);
            let cursor = 0;
            while (cursor < size) {
                assert(cluster >= 2 && cluster < 4080 && !seen.has(cluster), 'Bad FAT chain for ' + name);
                seen.add(cluster);
                for (let j = 0; j < clusters && cursor < size; j++) {
                    const sector = first + (cluster - 2) * clusters + j;
                    assert(sector < total, 'FAT chain exceeds disk');
                    cursor += read(sector).copy(out, cursor);
                }
                const p = cluster + (cluster >> 1);
                const pair = fatByte(p) + (fatByte(p + 1) << 8);
                cluster = cluster & 1 ? pair >> 4 : pair & 4095;
            }
            return out;
        }
        throw Error('Missing disk file ' + name);
    };
}

// START.PAK stores the first 28 bytes directly and the remaining words
// as bit-packed dictionary indices or literal words. Only decode known DM12EN.
function expandEngine(packed) {
    const output = Buffer.alloc(2 * packed.readUInt32BE(0));
    packed.copy(output, 0, 4, 32);
    let bit = 3872 * 8;
    function read(n) {
        assert(bit + n <= packed.length * 8, 'Truncated START.PAK');
        let value = 0;
        while (n--) {
            value = (value << 1) | ((packed[bit >> 3] >> (7 - (bit & 7))) & 1);
            bit++;
        }
        return value;
    }
    for (let p = 28; p < output.length; p += 2) {
        const tag = read(4);
        const value = tag === 15 ? read(16) : packed.readUInt16BE(32 + 2 *
            (tag < 8 ? tag * 16 + read(4) : (tag - 8) * 256 + 128 + read(8)));
        output.writeUInt16BE(value, p);
    }
    return output;
}

export function inspectSTX(filename) {
    const info = statSync(filename);
    assert(info.isFile() && info.size <= 16 * 1024 * 1024, 'Expected a floppy image under 16 MiB');
    const image = readFileSync(filename);
    const file = directory(sectorReader(image));
    const packed = file('START.PAK');
    const dungeon = file('DUNGEON.DAT');
    const graphics = file('GRAPHICS.DAT');
    // Release 2 archived ORIGINAL/DM12EN, distinct from the later FULL rebuild.
    const gitBlob = createHash('sha1').update('blob ' + packed.length + '\0').update(packed).digest('hex');
    assert.equal(gitBlob, '375b5bf5ded0db8ab53e9fb442bfab050e73f368', 'Not the archived DM12EN START.PAK');
    const engine = expandEngine(packed);
    assert.equal(sha256(engine), '72841d434fc3809928594144c3c62757ef17a164bc454afc6acf1e966016ac7e');
    assert.equal(sha256(dungeon), '0db918d30a2cca24da067f72f8a050366a739cbbaf4bca50300e2556314f667e', 'Different dungeon');
    assert.equal(sha256(graphics), 'b4ab5f43d06193d76976eaead3be4aa941a74367bc84a0f2a3b00ad44756aa30', 'Different graphics');
    assert.equal(engine.toString('ascii', 141534, 141538), 'V1.2');
    // Offsets are into the unpacked program including its 28-byte header.
    // F282: command 161, clear 120 bytes at champion+92, then jump directly
    // to the loop test. The two ADDQ.B instructions increment both stat values.
    const w = pos => engine.readUInt16BE(pos);
    assert.deepEqual([w(82690), w(82706), w(82710), w(82720), w(82722)], [161, 120, 92, 0x4246, 0x6030]);
    assert.deepEqual([w(82734), w(82754), w(82768), w(82776)], [0x80fc, 0x5210, 0x5210, 0x65ca]);
    const mirror = { attributes: w(82736), rolls: w(82774) };
    assert.deepEqual(mirror, { attributes: 7, rolls: 12 });
    // F348: compare current stat, shift delta, compare again, then clamp.
    assert.deepEqual([w(100424), w(100432), w(100436), w(100444), w(100450)], [0x0c40, 0xe240, 0x0c45, 0xe240, 0x303c]);
    const potion = { first: w(100426), second: w(100438), cap: w(100452) };
    assert.deepEqual(potion, { first: 120, second: 150, cap: 170 });
    return { diskSHA256: sha256(image), dungeon, graphics, mirror, potion };
}
