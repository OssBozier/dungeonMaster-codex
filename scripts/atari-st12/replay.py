"""Optional live English 1.2 checks. Run from the repo root with 64-bit Python.

python scripts/atari-st12/replay.py --core <hatarib_libretro.dll> --stx <disk.stx> --output .tmp/atari-replay

The offsets here are file offsets in the serialized state of one particular
hatariB Windows x64 binary (v1.1 793b4e0, 25 Dec 2026) using UK 192K EmuTOS
and 1 MiB ST RAM. They are not general memory addresses. Pin both inputs
before loading the native code. No state files or game assets are needed.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from hatari import Hatari

CORE = '437d7eace464f90aa03703fe6a9f391b94bbfee391ebb97e9520b48c240f1f47'
DISK = 'f1c6949ddc1e8fafbb94828427733b08fe05b890cebad20f60b2eac347cab7a9'
KEYS = dict(F=273, B=274, E=275, W=276, L=277, R=278)  # arrows, Insert, Home
ROUTE = 'FFFFLFFFLFFFFFRFFRFLFFRFLFFL'


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def state(core, champion=True, projectile=False):
    raw = core.snapshot()

    def word(offset):
        return struct.unpack_from('>H', raw, offset)[0]

    s = dict(tick=struct.unpack_from('>I', raw, 217698)[0], x=word(217714),
             y=word(217712), direction=word(217710), asleep=bool(word(217726)),
             wait=word(217688))
    if champion:
        check(raw[212936:212941] == b'IAIDO', 'Expected Iaido at champion slot 0')
        s.update(hp=word(212988), stamina=word(212992), mana=word(212996))
    if projectile:
        check(word(940044) == 0x9406, 'Unexpected projectile item')
        s.update(in_flight=word(940042) != 0xffff, energy=raw[940046])
    return s


def walk(core, path):
    for letter in path:
        core.key(KEYS[letter])
        core.run(12)


def recruit(core):
    core.run(3000)
    core.shot('doors')
    core.click()
    core.run(8002)
    start = state(core, False)
    check((start['x'], start['y'], start['direction'], start['wait']) == (1, 3, 2, 10),
          'Unexpected starting position or incompatible emulator state')
    core.shot('entrance')
    route = [start]
    x, y, direction = 1, 3, 2
    for letter in ROUTE:
        walk(core, letter)
        if letter == 'F':
            x += (0, 1, 0, -1)[direction]
            y += (-1, 0, 1, 0)[direction]
        else:
            direction = (direction + (1 if letter == 'R' else -1)) % 4
        s = state(core, False)
        route.append(s)
        check((s['x'], s['y'], s['direction']) == (x, y, direction), f'Route diverged at {s}')
    core.shot('iaido')
    at_mirror = core.snapshot()
    for command, x, y in [('W', 9, 4), ('E', 10, 4), ('B', 10, 5), ('F', 10, 4)]:
        walk(core, command)
        pos = state(core, False)
        check((pos['x'], pos['y'], pos['direction']) == (x, y, 0), f'Arrow mismatch {pos}')
    core.restore(at_mirror)
    core.move(-140, 29)
    core.click()
    core.run(40)
    core.shot('mirror')
    core.move(20, 28)
    core.click()
    core.run(60)
    recruited = state(core)
    check((recruited['hp'], recruited['stamina'], recruited['mana']) == (48, 650, 11),
          f'Unexpected starting stats {recruited}')
    core.shot('resurrected')
    return dict(steps=ROUTE, positions=route, recruited=recruited)


def rest(core):
    core.click(True)
    core.run(30)
    core.shot('inventory')
    core.move(64, -69)
    core.click()
    core.run(30)
    log = {'start': state(core)}
    core.shot('sleep')
    core.run(170)
    log['after_170_frames'] = state(core)
    check(log['after_170_frames']['tick'] - log['start']['tick'] == 160,
          'One-champion resting cadence changed')
    core.run(480)
    core.key(KEYS['F'])
    log['after_arrow'] = state(core)
    check(log['start']['asleep'] and log['after_arrow']['asleep']
          and log['after_arrow']['tick'] > log['start']['tick'], 'Expected ongoing full-rest sleep')
    core.key(27)
    core.shot('frozen')
    log['freeze'] = state(core)
    core.run(100)
    check(log['freeze'] == state(core), 'Game time advanced while frozen')
    core.key(27)
    log['resume'] = state(core)
    core.key(13)
    log['enter'] = state(core)
    check(log['resume']['asleep'] and not log['enter']['asleep'], 'Unexpected wake control')
    return log


def throw_sword(core):
    core.run(4)
    walk(core, 'RR')
    core.move(-100, -90)
    core.click()
    core.move(105, 55)
    before = state(core)
    core.click()
    launch = state(core, projectile=True)
    check(before['stamina'] - launch['stamina'] == 14 and launch['energy'] == 104,
          f'Unexpected throw at {launch}')
    core.shot('throw')
    core.click(True)
    core.move(59, -33)
    core.run(4, (0, 0, 1, 0))
    log = []
    for _ in range(5):
        core.run(5)
        log.append(state(core, projectile=True))
    check(all(s['asleep'] for s in log) and log[0]['in_flight'] and not log[-1]['in_flight']
          and log[0]['energy'] > log[-1]['energy'], 'Expected sword to finish flight during sleep')
    return dict(before=before, launch=launch, samples=log)


def encounter(core, name, delay, open_gate):
    core.run(4 + delay)
    core.move(60, -16)
    if open_gate:
        core.click()
    else:
        core.run(16)
    core.click(True)
    core.move(24, -41)
    core.run(4, (0, 0, 1, 0))
    changes = []
    for frame in range(120):
        core.run(1)
        s = state(core)
        if not changes or changes[-1]['state'] != s:
            changes.append(dict(frame=frame, state=s))
        if frame == 14:
            core.shot(name + '-sleep')
    core.shot(name + '-result')
    asleep = [row for row in changes if row['state']['asleep']]
    check(asleep, f'{name} did not enter sleep')
    wake = next((row for row in changes if row['frame'] > asleep[0]['frame']
                 and not row['state']['asleep']), None)
    print(name, 'sleep', asleep[0]['state']['tick'], 'wake', wake and wake['state']['tick'],
          'final HP', s['hp'])
    check(bool(wake) == open_gate, f'Unexpected wake in {name}')
    check((s['hp'] < 48 if name == 'hit' else s['hp'] == 48), f'Unexpected damage in {name}')
    return changes


def replay(core):
    report = dict(core=CORE, disk=DISK, hall=recruit(core))
    recruited = core.snapshot()
    report['rest'] = rest(core)
    core.restore(recruited)
    core.run(4)
    walk(core, 'LFLFFFFFRFFF')
    core.run(120)
    hall_gate = core.snapshot()
    report['sword'] = throw_sword(core)
    core.restore(hall_gate)
    core.run(4)
    walk(core, 'FFLFFFFFFR')
    core.run(69)
    walk(core, 'E')
    core.run(24)
    core.move(-20, -20)  # take the wall torch
    core.click()
    core.move(-100, -69)
    core.click()
    walk(core, 'WF')
    core.run(110)
    landing = state(core)
    check((landing['x'], landing['y'], landing['direction']) == (3, 1, 0), 'Stair landing changed')
    core.shot('stairs')
    at_stairs = core.snapshot()
    for command in ['L', 'B', 'R']:
        walk(core, command)
        core.run(110)
        back = state(core)
        check((back['x'], back['y'], back['direction']) == (3, 15, 1), 'Stair return changed')
        core.restore(at_stairs)
    report['landing'] = landing
    walk(core, 'FRFFFR')
    core.move(100, 80)
    core.run(20)
    s = state(core)
    check((s['x'], s['y'], s['direction']) == (6, 0, 2), 'Failed to reach the first mummy')
    core.shot('approach')
    at_gate = core.snapshot()
    for name, delay, opened in [('miss', 0, True), ('hit', 45, True), ('closed', 0, False)]:
        core.restore(at_gate)
        report[name] = encounter(core, name, delay, opened)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ['core', 'stx', 'output']:
        parser.add_argument('--' + option, type=Path, required=True)
    args = parser.parse_args()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected hatariB build')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Expected the English 1.2 Pasti image')
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, output, Path(scratch))
        try:
            report = replay(core)
        finally:
            core.close()
    (output / 'trace.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print('Replay checks passed.', output / 'trace.json')


if __name__ == '__main__':
    main()
