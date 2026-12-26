"""Probe ST Hall door collision using a trusted levels.py level-0.state snapshot.

Only the new scenario setup writes to an in-memory copy of the Hatari state.
The ST program performs the throw and resolves the landing. No disk writes.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from levels import pose, read
from replay import CORE, DISK, Hatari, check, walk

# Offsets within the pinned Hatari v1.1 snapshot format. Identified by matching
# the next-object links and attributes of the disk's original dungeon records.
MISC = 940522
DOORS = 955624
SLOT = 8
ITEM = 0x2800 | SLOT
HAND = 213148
FIRST_PROJECTILE = 940042
GROUND = 148  # Original floor item on map 0 (4, 9), one tile beyond the grate.
TRIALS = (
    ('return', 107, 1, 3, 0, [8, 9]),
    ('wood', 166, 1, 13, 2, [8, 9]),
    ('grate', 153, 6, 9, 3, range(8, 26)),  # Gold coin, 16 key types, boulder.
)


def word(data, offset):
    return struct.unpack_from('>H', data, offset)[0]


def click(core, x, y):
    core.move(-350, -230)
    core.move(x, y)
    core.click()


def probe(core, original, gate, door, x, y, direction, item):
    raw = bytearray(original)
    check(word(raw, MISC + 4 * SLOT) == 0xffff, 'Expected a free template slot')
    check(word(raw, MISC + 4 * GROUND) == 0xfffe, 'Unexpected floor item chain')
    check(word(raw, DOORS + 4 * door) == 0xfffe, 'Unexpected door chain')
    # Replace the contents of the ready hand with a fixture using an unused
    # Misc record. Never save this state. Restore the clean source every time.
    struct.pack_into('>HH', raw, MISC + 4 * SLOT, 0xfffe, 0x80 | item)
    struct.pack_into('>H', raw, HAND, ITEM)
    pose(core, raw, x, y, (direction + 1) % 4)
    core.run(4)
    walk(core, 'L')
    core.run(10)
    start = read(core.snapshot())
    check(start['pose'] == [0, x, y, direction], 'Incorrect starting pose')
    click(core, 11, 16)
    core.shot(f'{gate}-{item:02}-hand')
    click(core, 110, 77)
    core.run(100)
    end = core.snapshot()
    core.shot(f'{gate}-{item:02}-result')
    check(word(end, HAND) == 0xffff and word(end, FIRST_PROJECTILE) == 0xffff
          and word(end, FIRST_PROJECTILE + 2) == ITEM, 'Expected a finished throw')
    on_door = word(end, DOORS + 4 * door)
    behind = word(end, MISC + 4 * GROUND)
    blocked = on_door & 0x3fff == ITEM
    passed = gate == 'grate' and behind & 0x3fff == ITEM
    check(blocked != passed, f'Unknown landing for {gate} item {item}')
    return dict(door=door, kind=gate, start=start['pose'], miscType=item,
                landing='door' if blocked else 'beyond', doorNext=on_door, groundNext=behind)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('core', 'stx', 'hall', 'output'):
        parser.add_argument('--' + name, type=Path, required=True)
    args = parser.parse_args()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected emulator build')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unexpected disk')
    original = args.hall.read_bytes()
    check(read(original)['pose'][0] == 0, 'Expected a fresh Hall state with Iaido')
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    rows = []
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, output, Path(scratch))
        try:
            check(len(original) == core.size, 'Unexpected state size')
            for kind, door, x, y, direction, items in TRIALS:
                for item in items:
                    row = probe(core, original, kind, door, x, y, direction, item)
                    rows.append(row)
                    print(kind, item, row['landing'], flush=True)
        finally:
            core.close()
    report = dict(core=CORE, disk=DISK, snapshot=hashlib.sha256(original).hexdigest(), throws=rows)
    (output / 'door-throws.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    check(hashlib.sha256(args.stx.read_bytes()).hexdigest() == DISK, 'Disk changed')
    for row in rows:
        expected = 'beyond' if row['kind'] == 'grate' and row['miscType'] != 25 else 'door'
        check(row['landing'] == expected, f'Unexpected collision: {row}')


if __name__ == '__main__':
    main()
