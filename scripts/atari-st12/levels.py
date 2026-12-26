"""Offline input probes for the user's English 1.2 image and pinned hatariB build.

Only the position and facing of the party are set to start a scenario. Travel,
collision checks, rotations, damage and time are handled by the original game.
Never install this testing shortcut in the browser game or in a real save.
"""
import argparse
import hashlib
import json
import struct
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from replay import CORE, DISK, Hatari, check, recruit, walk

DELTAS = [(0, -1), (1, 0), (0, 1), (-1, 0)]
KINDS = ['wall', 'floor', 'pit', 'stairs', 'door', 'teleporter', 'trick', 'unused']


def record(folder, message):
    print(message, flush=True)
    with (folder / 'progress.txt').open('a', encoding='utf-8') as stream:
        print(datetime.now().astimezone().isoformat(timespec='seconds'), message, file=stream)


def read(raw):
    # Compare the party's level with the loaded map, independently of the expected landing.
    level, direction, y, x = struct.unpack_from('>4H', raw, 217708)
    loaded = struct.unpack_from('>H', raw, 218478)[0]
    check(level == loaded and level < 14 and direction < 4, f'Map loading {level}/{loaded}')
    check(raw[212936:212941] == b'IAIDO', 'Unexpected party')
    return dict(pose=[level, x, y, direction], hp=struct.unpack_from('>H', raw, 212988)[0],
                tick=struct.unpack_from('>I', raw, 217698)[0])


def settled(core):
    # While another level is processing an event, the current map can briefly
    # differ from the party's map. Never score this intermediate state.
    for _ in range(220):
        raw = core.snapshot()
        if raw[217708:217710] == raw[218478:218480]:
            return raw
        core.run(1)
    raise RuntimeError('Party and current map did not settle')


def pose(core, raw, x, y, direction):
    modified = bytearray(raw)
    struct.pack_into('>HHH', modified, 217710, direction, y, x)
    core.restore(bytes(modified))


def approaches(m, x, y):
    choices = []
    for d, (dx, dy) in enumerate(DELTAS):
        a, b = x - dx, y - dy
        if 0 <= a < m['width'] and 0 <= b < m['height']:
            tile = m['grid'][b][a]
            # Prefer unoccupied corridors to occupied tiles, then special squares.
            kind = tile >> 5
            if kind not in (0, 3, 7):
                choices.append(((kind != 1, bool(tile & 16), kind), a, b, d))
    return [row[1:] for row in sorted(choices)]


def cells(m):
    for y, row in enumerate(m['grid']):
        for x, value in enumerate(row):
            yield x, y, value


def first_stair(core):
    recruit(core)
    core.run(4)
    walk(core, 'LFLFFFFFRFFF')
    core.run(120)
    walk(core, 'FFLFFFFFFR')
    core.run(69)
    walk(core, 'E')
    core.run(24)
    core.move(-20, -20)
    core.click()
    core.move(-100, -69)
    core.click()
    walk(core, 'W')
    check(read(core.snapshot())['pose'] == [0, 4, 15, 3], 'Hall path failed')


def descend(core, maps, folder):
    first_stair(core)
    for m in maps:
        n = m['map']
        raw = core.snapshot()
        s = read(raw)
        check(s['pose'][0] == n and s['hp'] > 0, f'Descent failed on {n} {s}')
        (folder / f'level-{n}.state').write_bytes(raw)
        core.shot(f'level-{n}')
        record(folder, f'Hatari reached level {n+1} (map {n}), pose {s["pose"]}, tick {s["tick"]}.')
        if n + 1 == len(maps):
            break
        x, y = next((x, y) for x, y, v in cells(m) if v >> 5 == 3 and not v & 4)
        if n:
            pose(core, raw, *approaches(m, x, y)[0])
        core.run(4)
        walk(core, 'F')
        core.run(115)


def scenarios(m):
    sampled = set()
    for x, y, tile in cells(m):
        kind = KINDS[tile >> 5]
        choices = approaches(m, x, y)
        if kind in ('floor', 'wall'):
            if kind in sampled or not choices or tile & 16 or m['grid'][choices[0][1]][choices[0][0]] >> 5 != 1:
                continue
            sampled.add(kind)
        yield x, y, tile, kind, choices


def probe(core, m, folder, resume):
    n = m['map']
    raw = (folder / f'level-{n}.state').read_bytes()
    dest = folder / f'input-{n:02}.json'
    if resume and dest.exists():
        previous = json.loads(dest.read_text(encoding='utf-8'))
        if previous.get('snapshot') == hashlib.sha256(raw).hexdigest():
            return
    source = read(raw)
    check(source['pose'][0] == n, f'Wrong snapshot {n}')
    results, skipped = [], []
    for x, y, value, kind, choices in scenarios(m):
        if not choices:
            skipped.append([kind, x, y])
            continue
        # Most scenarios are one input. Each stair is tested again from its
        # actual landing, with the six possible follow-up commands in isolation.
        start = choices[0]
        pose(core, raw, *start)
        core.run(4)
        before = read(settled(core))
        check(before['pose'] == [n, *start], f'Unstable fixture {n}/{start} {before}')
        walk(core, 'F')
        if kind in ('stairs', 'teleporter', 'pit'):
            core.run(115)
        after = settled(core)
        entry = dict(target=[x, y], kind=kind, tile=value, live=raw[927476 + m['tiles'] + x*m['height'] + y],
                     start=before, end=read(after), follow={})
        check(value >> 5 == entry['live'] >> 5, f'Tile base changed on map {n} ({x},{y})')
        if kind == 'stairs':
            for key in 'FLRBWE':
                core.restore(after)
                core.run(4)
                walk(core, key)
                core.run(115)
                entry['follow'][key] = read(settled(core))
        results.append(entry)
    output = dict(map=n, source=source, disk=DISK, core=CORE, snapshot=hashlib.sha256(raw).hexdigest(),
                  results=results, skipped=skipped)
    tmp = dest.with_suffix('.part')
    tmp.write_text(json.dumps(output) + '\n', encoding='utf-8')
    tmp.replace(dest)
    count = sum(1 + len(o['follow']) for o in results)
    record(folder, f'Level {n+1} recorded {count} independent Hatari movement outcomes. '
                   f'{len(skipped)} target tiles have no adjacent non-wall approach.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('core', 'stx', 'output', 'layout'):
        parser.add_argument('--' + option, type=Path, required=True)
    parser.add_argument('--resume', action='store_true', help='Reuse trusted local snapshots and completed input files')
    args = parser.parse_args()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected emulator build')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unexpected disk')
    folder = args.output.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as scratch:
        layout = json.loads(args.layout.read_text(encoding='utf-8'))
        maps = layout['maps']
        check(layout['diskSHA256'] == DISK and len(maps) == 14, 'Invalid map source')
        core = Hatari(dll, disk, folder, Path(scratch))
        try:
            if not args.resume or not all((folder / f'level-{n}.state').exists() for n in range(14)):
                record(folder, 'Booting read-only STX. After the Hall, each stair approach uses a coordinate fixture.')
                descend(core, maps, folder)
            for m in maps:
                probe(core, m, folder, args.resume)
        finally:
            core.close()
    check(hashlib.sha256(args.stx.read_bytes()).hexdigest() == DISK, 'Disk has changed')
    record(folder, 'All 14 input traces saved. Rechecked disk hash. Awaiting comparison with the port.')


if __name__ == '__main__':
    main()
