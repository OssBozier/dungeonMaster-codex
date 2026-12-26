"""Map 3 Mummy, re-press and stair trials using the level-3.state from levels.py.

The main trial prepares one coin and a starting pose. Nothing is injected after
the throw. Separate control trials edit tile bytes only in disposable snapshots.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from door_throws import HAND, ITEM, MISC, SLOT, click
from levels import CORE, DISK, Hatari, check, pose, read, settled, walk
from phase import occupants, word


def trial(core, original, maps):
    level = maps[3]
    base = 927476 + level['tiles']
    coin = MISC + 4 * SLOT
    mummy = 944474 + 16 * 38

    def tile(x, y):
        return base + level['height'] * x + y

    def sensor(index):
        return 948586 + 8 * index

    def row(raw):
        return dict(tick=read(raw)['tick'], wallOpen=bool(raw[tile(6, 5)] & 4),
                    door=raw[tile(6, 7)] & 7, warning=bool(word(raw, 954050 + 4 * 59 + 2) & 1),
                    wormPads=[bool(raw[tile(x, 1)] & 8) for x in (2, 3, 5, 6)],
                    sensorTypes=[word(raw, sensor(i) + 2) & 127 for i in (184, 133, 113, 112, 111, 109, 108)],
                    plateLink=word(raw, sensor(108)), coinNext=word(raw, coin),
                    mummyDead=word(raw, mummy) == 0xffff)

    def worm(raw, x, y, group):
        return dict(index=group, type=15) in occupants(raw, maps, 3, x, y)

    check(len(original) == core.size and read(original)['pose'][0] == 3, 'Unexpected map')
    check(word(original, coin) == 0xffff, 'Expected a free Misc record')
    check(word(original, mummy + 6) == 1 and word(original, sensor(108)) == 0x1026, 'Mummy missing')
    raw = bytearray(original)
    struct.pack_into('>HH', raw, coin, 0xfffe, 0x80 | 8)  # Gold Coin
    struct.pack_into('>H', raw, HAND, ITEM)
    pose(core, raw, 7, 3, 3)
    core.run(4)
    walk(core, 'L')
    core.run(10)
    initial = settled(core)
    check(read(initial)['pose'] == [3, 7, 3, 2], 'Expected to face south')
    core.shot('mummy')
    click(core, 11, 16)
    click(core, 110, 77)
    settled(core)

    # Keep event phase deterministic by counting emulator frames from the click.
    # The game can be halfway through moving a group at the start of a tick.
    elapsed = 0

    def at(frame):
        nonlocal elapsed
        core.run(frame - elapsed)
        elapsed = frame
        return settled(core)

    opening = [row(initial)]
    for frame in range(2, 141, 2):
        s = row(at(frame))
        if s['door'] != opening[-1]['door'] or s['sensorTypes'] != opening[-1]['sensorTypes']:
            opening.append(s)
    check([s['door'] for s in opening] == [4, 4, 3, 2, 1, 0], f'Unexpected gate opening: {opening}')
    check(opening[-1]['mummyDead'] and opening[1]['sensorTypes'] == [0] + [2] * 6, 'Sensor 184 not spent')
    check(opening[-1]['plateLink'] & 0x3fff == ITEM, 'Coin did not land on the plate')
    core.shot('after-throw')
    approach = at(1330)
    check(worm(approach, 6, 7, 37), 'Expected group 37 at door')
    first_retreat = at(1600)
    check(worm(first_retreat, 6, 6, 37), 'Expected group 37 to turn around')
    second = at(7950)
    check(worm(second, 6, 7, 37) and worm(second, 6, 6, 33), 'Missing second approach')

    # Group 33 walks onto the plate, stays there and returns to the trick wall.
    # Check every four frames, well below the shortest 10-frame tick.
    pressed = None
    samples = []
    for frame in range(8302, 8623, 4):
        current = at(frame)
        state = row(current)
        check(state['wallOpen'] and state['door'] == 0 and all(state['wormPads']) and state['warning'],
              f'Passage or pads changed at {frame}: {state}')
        check(state['sensorTypes'] == [0] + [2] * 6, 'Unexpected sensor state')
        if frame == 8350:
            pressed = current
            check(worm(current, 7, 5, 33) and state['coinNext'] == 0x1021, 'Missing worm at coin')
            core.shot('worm-on-plate')
        if frame in (8302, 8350, 8450, 8622):
            samples.append(state)
    check(pressed is not None and worm(current, 6, 5, 33), 'Worm did not leave plate')
    check(samples[0]['coinNext'] == samples[-1]['coinNext'] == 0xfffe and samples[2]['coinNext'] == 0x1021,
          'Unexpected coin links before, during or after the second press')

    # Control 1. Close only the empty door while the worm is on the plate.
    # Its departure should open it again via the repeatable sensor 113.
    control = bytearray(pressed)
    check(word(control, 955624 + 4 * 51) == 0xfffe, 'Door occupied')
    control[tile(6, 7)] |= 4
    core.restore(bytes(control))
    reopened = []
    for _ in range(70):
        core.run(4)
        current = settled(core)
        r = row(current)
        if not reopened or r['door'] != reopened[-1]['door']:
            reopened.append(r)
    check([r['door'] for r in reopened] == [4, 3, 2, 1, 0], 'Did not reopen on release')
    check(all(r['coinNext'] == 0xfffe for r in reopened[1:]), 'Door opened before release')

    # Control 2. Block retreat behind group 37 in both copies. The only
    # difference between the copies is whether (6,8) is stairs or plain floor.
    check(approach[tile(6, 8)] == 0x68, 'Missing stairs')
    stairs = {}
    for key, value in [('stairs', 0x68), ('floor', 0x20)]:
        control = bytearray(approach)
        control[tile(6, 6)] &= 16  # Wall with original object list preserved
        control[tile(6, 8)] = value
        core.restore(bytes(control))
        entered = None
        for _ in range(108):
            core.run(10)
            current = settled(core)
            if current[tile(6, 8)] & 16 and worm(current, 6, 8, 37) and entered is None:
                entered = read(current)['tick']
        stairs[key] = dict(start=read(approach)['tick'], end=read(current)['tick'], entered=entered,
                          stayed=worm(current, 6, 7, 37))
    check(stairs['stairs']['entered'] is None and stairs['stairs']['stayed'], 'Worm walked on stairs')
    check(stairs['floor']['entered'] is not None, 'Worm failed to enter plain floor')
    return dict(opening=opening, reentry=samples, doorControl=reopened, stairControl=stairs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('core', 'stx', 'checkpoints', 'output'):
        parser.add_argument('--' + name, required=True, type=Path)
    args = parser.parse_args()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    layout = json.loads((args.checkpoints / 'layout.json').read_text(encoding='utf-8'))
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected emulator')
    check(hashlib.sha256(disk).hexdigest() == layout['diskSHA256'] == DISK, 'Unexpected disk')
    original = (args.checkpoints / 'level-3.state').read_bytes()
    folder = args.output.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, folder, Path(scratch))
        try:
            results = trial(core, original, layout['maps'])
        finally:
            core.close()
    report = dict(core=CORE, disk=DISK, snapshot=hashlib.sha256(original).hexdigest(), **results)
    (folder / 'worm-gate.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print('Mummy death, worm re-entry, door release and stairs verified.', results['stairControl'])


if __name__ == '__main__':
    main()
