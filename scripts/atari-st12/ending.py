"""English ST 1.2 ending probes. Run levels.py first to prepare local checkpoints.

The disk is always read-only. All fixtures below affect only a private emulator
snapshot. This is a set of local scenarios, not an unassisted playthrough.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from replay import CORE, DISK, KEYS, Hatari, check, state, walk


def word(snapshot, offset):
    return struct.unpack_from('>H', snapshot, offset)[0]


def write_word(snapshot, offset, value):
    struct.pack_into('>H', snapshot, offset, value)


def fixture(core, checkpoints, level, x, y, staff, *, spell=False, full=False, delay=False):
    raw = bytearray((checkpoints / f'level-{level}.state').read_bytes())
    check(len(raw) == core.size and word(raw, 217708) == level, 'Unexpected level snapshot')
    check(raw[212936:212941] == b'IAIDO' and word(raw, 213150) == 0x9406, 'Expected Iaido and sword')
    check(word(raw, 943646 + 6 * 4 + 2) & 127 == 13, 'Unexpected sword record')
    check(word(raw, 943646 + 103 * 4 + 2) & 127 == 7, 'Unexpected incomplete Firestaff record')
    check(word(raw, 943646 + 80 * 4 + 2) & 127 == 45, 'Unexpected completed Firestaff record')
    struct.pack_into('>3H', raw, 217710, 0, y, x)
    write_word(raw, 213150, staff)
    if spell:
        write_word(raw, 212996, 100)
        write_word(raw, 212998, 100)
        if not full:
            write_word(raw, 213148, 0xffff)
    if delay:
        # Match this particular stair snapshot, then give the player a
        # 25-tick head start. No cage, spell or ending states are supplied.
        check(raw[922872:922880] == bytes.fromhex('0c00018125f30f00'), 'Unexpected Chaos event')
        write_word(raw, 922874, 410)
    core.restore(bytes(raw))
    core.run(4)


def mouse(core, x, y):
    core.move(-500, -400)
    core.move(x, y)


def amalgam(core, checkpoints, full):
    fixture(core, checkpoints, 13, 24, 4, 0x1467, spell=True, full=full)
    core.run(1)
    mouse(core, 239, 55)
    costs = []
    for dx, dy in [(0, 0), (70, 0), (-42, 0), (28, 0), (-28, 13)]:
        # LO ZO KATH RA then cast
        core.move(dx, dy)
        core.click()
        costs.append(state(core)['mana'])
    core.run(18)
    raw = core.snapshot()
    check(costs == [99, 92, 86, 80, 80], f'Unexpected Zokathra costs {costs}')
    core.shot('hands-full' if full else 'zokathra')
    if full:
        check(word(raw, 213148) == 0x5463 and word(raw, 213150) == 0x1467, 'Hands changed')
        check(raw[939490 + 24*13 + 4] & 16, 'Expected a floor object')
        return dict(mana=costs, dropped=True)

    item = word(raw, 213148)
    check((item >> 10) & 15 == 10 and word(raw, 940522 + 4*(item & 1023) + 2) & 127 == 51,
          'Zokathra not in the free hand')
    x, y = 267, 68
    for name, nx, ny in [('plasma', 10, 18), ('exposed', 106, 90), ('staff', 30, 18),
                         ('gem', 106, 90), ('equipped', 30, 18)]:
        core.move(nx - x, ny - y)
        core.click()
        core.run(12)
        core.shot(name)
        x, y = nx, ny
    core.run(50)
    raw = core.snapshot()
    complete = word(raw, 213150)
    check(complete & 0x3fff == 0x1450 and word(raw, 213148) == 0xffff, 'Staff transformation failed')
    check(word(raw, 948586 + 535 * 8) == 0xffff, 'Zokathra receptacle is still active')
    core.shot('complete')
    walk(core, 'RRFFF')
    core.run(90)
    check(core.snapshot()[939490 + 23*13 + 1] & 8, 'Map 13 sensor 539 did not activate')
    return dict(mana=costs, weaponBefore=7, weaponAfter=45, teleporter=[13, 23, 1])


def command(core, flux=False):
    core.click()
    if flux:
        core.move(0, 12)
    core.click()
    if flux:
        core.move(0, -12)


def cage_times(raw):
    # Active timer records in the pinned 1 MiB save layout. Event 24
    # removes a cage, x and y are stored immediately after its priority.
    return [(raw[i+6], raw[i+7], word(raw, i+2)) for i in range(922842, 927462, 10)
            if raw[i:i+2] == b'\x0c\x00' and raw[i+4] == 24]


def fusion(core, checkpoints, east, south):
    fixture(core, checkpoints, 12, 16, 1, 0x1450, delay=not east)
    if east:
        # Cast east and sidestep immediately, before Chaos can move south.
        # Both the winning run and the east-only control keep native timers.
        core.move(-35, -35)
        core.move(243, 104)
        core.run(1)
        for i in range(2):
            if i:
                core.move(0, 12)
                core.run(2)
            core.run(1, (0, 0, 1, 0))
            core.run(3)
        core.key(KEYS['W'])
        core.move(0, -12)
        core.run(12)
        walk(core, 'B')
    else:
        mouse(core, 243, 104)
        walk(core, 'WB')
    if south:
        command(core, True)
    walk(core, 'F')
    core.run(66)
    raw = core.snapshot()
    check(raw[945998] == 23 and raw[939039 + 15*20] & 16, 'Expected Chaos in the corner')
    cages = cage_times(raw)
    expected = ({(16, 0)} if east else set()) | ({(15, 1)} if south else set())
    check({(x, y) for x, y, _ in cages} == expected, 'Cage placement failed')
    if east and south:
        core.shot('trapped')
    command(core)
    log = dict(east=east, south=south, chaosDelayTicks=0 if east else 25, cages=cages, start=state(core))
    if not (east and south):
        core.run(1050)
        check(core.snapshot()[945998] == 23, 'Unexpected fusion without both cages')
        log['final'] = state(core)
        return log

    changes = []
    pages = []
    # Ten-frame resolution captures each type transition and the stable
    # dialogue region. The lower 28 scanlines are free of the 3D action.
    for frame in range(0, 5251, 10):
        if frame:
            core.run(10)
        if frame <= 920:
            type_id = core.snapshot()[945998]
            if not changes or type_id != changes[-1][1]:
                changes.append([frame, type_id])
        if frame in {500, 860, 940, 1750, 2750, 3500, 5250}:
            core.shot('fusion-' + str(frame))
            if frame >= 940:
                _, _, pitch, pixels = core.frame
                pages.append(hashlib.sha256(pixels[pitch*172:]).hexdigest()[:8])
    check([t for _, t in changes] == [23, 25]*7 + [26], f'Unexpected fusion {changes}')
    check(pages == ['c25da903', 'b94706e8', '9a3cd044', '06672d78', '14aaaaeb'],
          f'Expected the four Grey Lord pages and final champion screen, got {pages}')
    log.update(changes=changes, pageDigests=pages, final=state(core))
    return log


def hall(core, checkpoints, staff, retreat=False):
    fixture(core, checkpoints, 0, 1, 5, staff)
    core.run(16)
    walk(core, 'F')
    core.run(29)
    p = core.snapshot()
    welcome = bool(word(p, 954050 + 4*31 + 2) & 1)
    check(welcome == (staff == 0x1467), 'Expected welcome only with the incomplete staff')
    if welcome:
        core.shot('welcome')
    walk(core, 'F')
    start = state(core)
    if retreat:
        walk(core, 'B')
    core.run(200)
    arrival = state(core)
    p = core.snapshot()
    check(bool(p[927498] & 8) == welcome, 'Entrance teleporter activation did not match staff')
    if retreat:
        check((arrival['x'], arrival['y']) == (1, 4), 'Could not retreat before teleporter activation')
    elif welcome:
        check((arrival['x'], arrival['y'], arrival['direction']) == (9, 1, 0), 'Order destination changed')
        core.shot('order')
    else:
        check((arrival['x'], arrival['y']) == (1, 3), 'Unexpected transport')
    core.run(600)
    final = state(core)
    check((final['hp'] == 0) == (welcome and not retreat), 'Unexpected death outcome')
    if final['hp'] == 0:
        core.shot('barrage')
    return dict(staff=staff, retreat=retreat, welcome=welcome, trigger=start, arrival=arrival, final=final)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('stx', 'core', 'checkpoints', 'output'):
        parser.add_argument('--' + arg, required=True, type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    output.mkdir(exist_ok=True, parents=True)
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected core')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unexpected disk')
    result = dict(core=CORE, disk=DISK, assisted=True)
    with TemporaryDirectory() as temp:
        core = Hatari(dll, disk, output, Path(temp))
        try:
            result['amalgam'] = [amalgam(core, args.checkpoints, full) for full in (False, True)]
            print('Zokathra and staff exchange passed.', flush=True)
            result['order'] = [hall(core, args.checkpoints, staff, retreat)
                               for staff, retreat in [(0x9406, False), (0x1450, False),
                                                      (0x1467, True), (0x1467, False)]]
            print('Hall controls, retreat and Order ending passed.', flush=True)
            result['fusion'] = [fusion(core, args.checkpoints, east, south)
                                for east in (False, True) for south in (False, True)]
            print('Cage controls, Grey Lord and final screen passed.', flush=True)
        finally:
            core.close()
    (output / 'ending.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
