"""Capture dynamic starting conditions and complete ticks on timed teleporters.

Run after levels.py. Reading the first and last pose in the middle of a tick
can give two different results, particularly on the moving teleporter ring.
These traces keep each completed tick from the input through eight more.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from levels import CORE, DISK, Hatari, check, pose, record


def word(raw, offset):
    return struct.unpack_from('>H', raw, offset)[0]


def occupants(raw, maps, level, x, y):
    # The object lists move when a monster enters a different square.
    m = maps[level]
    column = sum(t['width'] for t in maps[:level]) + x
    base = 927476 + m['tiles'] + x * m['height']
    if not raw[base + y] & 16:
        return []
    head = word(raw, 963766 + column * 2) + sum(bool(v & 16) for v in raw[base:base+y])
    link = word(raw, 959802 + head * 2)
    groups = []
    offsets = [955624, 954550, 954050, 948586, 944474, 943646, 942682, 942542, 942298, 942202, 940522]
    sizes = [4, 6, 4, 8, 16, 4, 4, 4, 4, 8, 4]
    for _ in range(100):
        if link == 0xfffe:
            return groups
        category, index = (link >> 10) & 15, link & 1023
        if category >= len(offsets):
            raise ValueError(f'Unexpected object chain {level}/{x}/{y}: {link}')
        offset = offsets[category] + sizes[category] * index
        if category == 4:
            groups.append(dict(index=index, type=raw[offset + 4]))
        link = word(raw, offset)
    raise ValueError('Object chain did not terminate')


def phases(core, raw, entry):
    level, x, y, d = entry['start']['pose']
    pose(core, raw, x, y, d)
    core.run(4)
    frames, first = {}, None
    for frame in range(500):
        if frame == 0:
            core.keys.add(273)
            core.event(True, 273, 0, 0)
        if frame == 4:
            core.keys.remove(273)
            core.event(False, 273, 0, 0)
        core.run(1)
        check(core.core.retro_serialize(core.buffer, core.size), 'Could not read ST state')
        tick, current, direction, py, px = struct.unpack_from('>I6xHHHH', core.buffer, 217698)
        party = word(core.buffer, 218478)
        if current != party:
            continue
        now = [party, px, py, direction]
        if first is None and now != [level, x, y, d]:
            first = tick
        if first is not None:
            if tick > first + 8:
                break
            frames[tick] = now
            if word(core.buffer, 212988) == 0:
                # A lone champion may die while the destination room is active.
                # Keep all observed poses and explicitly mark short windows.
                break
    if not frames:
        return []
    check(list(frames) == list(range(first, first + len(frames))), f'Missing tick {level}/{x}/{y}')
    return list(frames.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('core', 'stx', 'output', 'layout'):
        parser.add_argument('--' + option, type=Path, required=True)
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    folder = args.output.resolve()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unrecognized core')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unrecognized STX')
    layout = json.loads(args.layout.read_text())
    check(layout['diskSHA256'] == DISK, 'Unrecognized geometry')
    destination = folder / 'phases.json'
    result = json.loads(destination.read_text()) if args.resume and destination.exists() else []
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, folder, Path(scratch))
        try:
            for m in layout['maps']:
                n = m['map']
                trace = json.loads((folder / f'input-{n:02d}.json').read_text())
                raw = (folder / f'level-{n}.state').read_bytes()
                check(hashlib.sha256(raw).hexdigest() == trace['snapshot'], 'Different ST checkpoint')
                if n < len(result):
                    check(result[n]['snapshot'] == trace['snapshot'], 'Stale phases, rerun without --resume')
                    continue
                start = dict(map=n, snapshot=trace['snapshot'], occupied=[], timed=[])
                for entry in trace['results']:
                    x, y = entry['target']
                    if entry['kind'] == 'wall':
                        continue
                    groups = occupants(raw, layout['maps'], n, x, y)
                    if groups:
                        start['occupied'].append(dict(target=[x, y], groups=groups))
                    if entry['kind'] == 'teleporter':
                        samples = phases(core, raw, entry)
                        start['timed'].append(dict(target=[x, y], samples=samples))
                result.append(start)
                record(folder, f'Level {n+1} checked starting occupancy and {len(start["timed"])} teleporter traces.')
                tmp = destination.with_suffix('.part')
                tmp.write_text(json.dumps(result, indent=2), encoding='utf-8')
                tmp.replace(destination)
        finally:
            core.close()


if __name__ == '__main__':
    main()
