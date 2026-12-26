"""Check the enclosed teleporters on private copies of levels.py snapshots.

The only fixture changes are the party pose and a prepared hand. Actual keys,
mouse events, delay queues, object links and tile changes are handled by the ST.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from interactions import click
from levels import CORE, DISK, Hatari, check, pose, read, settled, walk
from phase import occupants, word


def check_squares(core, source, layout):
    maps = layout['maps']
    check(layout['diskSHA256'] == DISK, 'Unexpected layout')
    results = {}

    def tile(raw, n, x, y):
        return raw[927476 + maps[n]['tiles'] + maps[n]['height'] * x + y]

    def setup(n, x, y, direction, staff=None):
        raw = bytearray((source / f'level-{n}.state').read_bytes())
        check(len(raw) == core.size and read(raw)['pose'][0] == n, 'Wrong snapshot')
        if staff:
            check(word(raw, 943646 + staff * 4 + 2) & 127 == (7 if staff == 103 else 45), 'Wrong staff')
            struct.pack_into('>H', raw, 213150, 0x1400 | staff)
        if n == 10:
            check(word(raw, 940522 + 8 * 4) == 0xffff, 'Need a free Misc slot')
            struct.pack_into('>H', raw, 213148, 0x2808)
            struct.pack_into('>HH', raw, 940522 + 8 * 4, 0xfffe, 0x80 | 11)  # Solid Key
        pose(core, raw, x, y, direction)
        core.run(4)
        return raw

    # Incomplete staff on the Hall return plate. TP65 sends the party to
    # TP66, a closed self-targeting pad with the Order warning inscription.
    setup(0, 1, 4, 0, 103)
    walk(core, 'F')
    core.run(224)
    raw = settled(core)
    arrival = read(raw)['pose']
    check(arrival == [0, 9, 1, 0] and tile(raw, 0, 9, 1) == 0xb0, 'Unexpected Hall arrival')
    results['hall'] = arrival

    # Read the ST object links. Their top two bits encode the landing corner.
    raw = setup(8, 9, 10, 2)
    check(word(raw, 954550 + 6 * 167) == 0xa00c, 'Missing Vi potion')
    walk(core, 'F')
    core.run(80)
    raw = settled(core)
    links = [word(raw, 954550 + 6 * 167), word(raw, 948586 + 8 * 253), word(raw, 942298 + 4 * 12)]
    check(links == [0xfffe, 0xa00c, 0xe405], 'Expected emptied TP167, potion South, chest West')
    check(tile(raw, 8, 9, 8) & 7 == 4, 'Gate opened prematurely')
    results['chest'] = dict(destination=[8, 9, 7], links=links)

    setup(10, 0, 6, 1)
    walk(core, 'L')
    core.run(4)
    click(core, 12, 16)
    click(core, 111, 84)
    # Some wasps leave their landing tile before the last one appears.
    landings = {}
    for _ in range(60):
        core.run(1)
        raw = core.snapshot()
        for x, y, group in [(0, 9, 55), (9, 3, 53), (3, 1, 39), (11, 6, 26)]:
            if group not in landings and dict(index=group, type=17) in occupants(raw, maps, 10, x, y):
                landings[group] = [10, x, y]
    check(len(landings) == 4 and tile(raw, 10, 12, 6) & 4, 'Solid Key trap incomplete')
    check(all(word(raw, 954550 + 6 * i) == 0xfffe for i in (78, 79, 81, 82)), 'Wasp still on pad')
    results['wasps'] = landings

    raw = setup(11, 21, 6, 1)
    walk(core, 'R')
    core.run(10)
    switch = [tile(raw, 11, 24, 9) & 4]
    for _ in range(2):
        click(core, 111, 84)
        core.run(85)
        switch.append(tile(settled(core), 11, 24, 9) & 4)
    check(switch == [4, 0, 4], 'Switch 115 did not close and reopen the passage')
    results['switch'] = switch

    # Staff control and positive trial. The copper coin lands behind both
    # map 12 sensors before their delayed Clear events shut the passages.
    for staff in (103, 80):
        raw = setup(13, 24, 6, 2, staff)
        check(word(raw, 954550 + 6 * 80) == 0x28b0, 'Missing copper coin')
        walk(core, 'F')
        changes = []
        for _ in range(110):
            core.run(1)
            raw = core.snapshot()
            row = [word(raw, 948586 + 8 * 432), tile(raw, 12, 3, 9) & 4, tile(raw, 12, 8, 8) & 4]
            if not changes or changes[-1] != row:
                changes.append(row)
        expected = [0x28b0, 0, 0] if staff == 80 else [0xfffe, 4, 4]
        check(changes[-1] == expected, 'Firestaff control or passage closure failed')
        if staff == 80:
            check([0x28b0, 4, 4] in changes, 'Missing delayed closure')
        results['complete' if staff == 80 else 'incomplete'] = changes
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('core', 'stx', 'checkpoints', 'output'):
        parser.add_argument('--' + name, type=Path, required=True)
    args = parser.parse_args()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected emulator')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unexpected disk')
    source = args.checkpoints.resolve()
    layout = json.loads((source / 'layout.json').read_text(encoding='utf-8'))
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, output, Path(scratch))
        try:
            results = check_squares(core, source, layout)
        finally:
            core.close()
    report = dict(disk=DISK, core=CORE, results=results)
    (output / 'remote.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print('Checked seven remote squares, staff control and switch 115.', results)


if __name__ == '__main__':
    main()
