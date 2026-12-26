"""Repeat two gameplay discrepancies from the level checkpoints."""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from levels import CORE, DISK, Hatari, check, pose, record, walk
from phase import word


def click(core, x, y):
    core.move(-350, -240)
    core.move(x, y)
    core.click()
    core.run(10)


def waterskin(core, raw):
    # Set thirst below zero so no drink is masked by the 2048 cap.
    before = bytearray(raw)
    struct.pack_into('>h', before, 213004, -1000)
    core.restore(bytes(before))
    core.run(4)
    click(core, 161, 155)
    core.click(True)
    core.run(40)
    results = []
    for n in range(5):
        if n:
            click(core, 56, 55)
        state = core.snapshot()
        results.append([word(state, 940522 + 11*4 + 2) >> 14, struct.unpack_from('>h', state, 213004)[0]])
        core.shot('drink-' + str(n))
    check(results == [[3, -1000], [2, -200], [1, 600], [0, 1400], [0, 1400]], f'Waterskin changed {results}')
    return results


def coin_slot(core, raw):
    # Put the two Gold Coins in the hands, separate them from the linked
    # list in the chest, then use mouse clicks for both payments.
    before = bytearray(raw)
    for hand, coin in enumerate([25, 24]):
        check(word(before, 940522 + 4*coin + 2) & 127 == 8, 'Unexpected coin index')
        struct.pack_into('>H', before, 213148 + 2*hand, 0x2800 + coin)
        struct.pack_into('>H', before, 940522 + 4*coin, 0xfffe)
    pose(core, before, 9, 14, 2)
    core.run(12)
    walk(core, 'R')
    core.run(9)
    result = []
    for hand in [None, 12, 31]:
        if hand is not None:
            click(core, hand, 16)
            core.run(10)
            click(core, 111, 87)
            core.run(70)
        state = core.snapshot()
        result.append([word(state, 948586 + 8*81 + 2) >> 7, state[928896 + 9*32 + 13] & 7])
        core.shot('coin-' + str(len(result)-1))
    walk(core, 'R')
    core.run(50)
    core.shot('coin-door')
    check(result == [[2, 4], [1, 4], [0, 0]], f'Coin countdown changed {result}')
    return result


def riddles(core, raw):
    # Start with one original object in the left hand for each alcove.
    # Keep the room state between deposits.
    core.restore(raw)
    core.run(5)
    result = []
    for index, (x, y, direction, item) in enumerate([
        (12, 18, 0, 0x2800 + 57), (9, 22, 2, 0x2800 + 104),
        (12, 22, 2, 0x1400 + 36), (9, 18, 0, 0x2800 + 149),
    ]):
        s = bytearray(core.snapshot())
        struct.pack_into('>H', s, 213148, item)
        base = 940522 if item >= 0x2800 else 943646
        struct.pack_into('>H', s, base + 4*(item & 1023), 0xfffe)
        pose(core, s, x, y, (direction-1) % 4)
        core.run(8)
        walk(core, 'R')
        core.run(12)
        click(core, 12, 16)
        core.run(8)
        click(core, 111, 85)
        core.run(118)
        after = core.snapshot()
        result.append([word(after, 948586 + 8*i + 2) >> 7 for i in (135, 616)] +
                      [after[931940 + 13*32 + 20] & 7])
        core.shot('riddle-' + str(index))
    check(result == [[2, 3, 4], [1, 2, 4], [0, 1, 0], [0, 0, 0]], f'Riddles changed {result}')
    return result


def potions(core, raw):
    # Use the existing empty flask in an isolated snapshot. Recreate the
    # starting value before each trial, then drink via the inventory mouth.
    trials = []
    flask = 942298 + 21*4 + 2
    check((word(raw, flask) >> 8) & 127 == 20, 'Expected empty flask 21')
    for kind, offset in ((6, 213013), (7, 213010), (8, 213016), (9, 213019)):
        for base in (43, 120, 121, 150, 151, 169, 170):
            for power in (40, 125, 255):
                s = bytearray(raw)
                struct.pack_into('>H', s, 213148, 0x2015)
                struct.pack_into('>H', s, flask, (kind << 8) + power)
                s[offset] = base
                core.restore(bytes(s))
                core.run(4)
                click(core, 12, 16)
                core.click(True)
                core.run(25)
                click(core, 56, 55)
                after = core.snapshot()
                check(word(after, flask) >> 8 == 20, 'Flask was not consumed')
                trials.append(dict(kind=kind, base=base, power=power, result=after[offset]))
    return trials


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('core', 'stx', 'output'):
        parser.add_argument('--' + option, type=Path, required=True)
    args = parser.parse_args()
    folder = args.output.resolve()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unrecognized core')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unrecognized STX')
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, folder, Path(scratch))
        try:
            result = dict(waterskin=waterskin(core, (folder / 'level-0.state').read_bytes()),
                          coins=coin_slot(core, (folder / 'level-2.state').read_bytes()),
                          riddles=riddles(core, (folder / 'level-5.state').read_bytes()),
                          potions=potions(core, (folder / 'level-0.state').read_bytes()))
            (folder / 'interactions.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
            record(folder, 'Verified the waterskin, the two-coin door and the Riddle Room opening. Recorded 84 stat potion trials.')
        finally:
            core.close()


if __name__ == '__main__':
    main()
