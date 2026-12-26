"""Record Iaido's five survival values during an actual rest on every map."""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

from levels import CORE, DISK, Hatari, check, record
from phase import occupants


def rest(core, source, maps, level):
    core.restore(source)
    core.run(4)
    core.click(True)
    core.run(20)
    core.move(-350, -230)
    core.move(196, 40)
    core.run(4, (0, 0, 1, 0))
    ticks = {}
    groups = []
    wake = None
    for _ in range(1600):
        check(core.core.retro_serialize(core.buffer, core.size), 'Cannot read emulator memory')
        raw = core.buffer
        tick = struct.unpack_from('>I', raw, 217698)[0]
        asleep = struct.unpack_from('>H', raw, 217726)[0]
        if asleep:
            if not ticks and maps:
                snap = bytes(raw)
                for x in range(maps[level]['width']):
                    for y in range(maps[level]['height']):
                        for group in occupants(snap, maps, level, x, y):
                            groups.append(dict(**group, x=x, y=y))
            values = [struct.unpack_from('>h', raw, off)[0] for off in (212988, 212992, 212996, 213002, 213004)]
            if ticks and tick > next(iter(ticks)) + 128:
                break
            ticks[tick] = values
        elif ticks:
            wake = tick
            break
        core.run(1)
    check(len(ticks) >= 2, 'No sustained rest')
    check(len(ticks) == 129 or wake is not None, 'Rest timed out')
    # The sleep flag can clear before pending wounds have been applied.
    # Sample independently after another 24 PAL frames, roughly two ticks.
    after = None
    if wake is not None:
        core.run(24)
        resolved = core.snapshot()
        after = dict(tick=struct.unpack_from('>I', resolved, 217698)[0],
                     hp=struct.unpack_from('>h', resolved, 212988)[0])
    return dict(first=next(iter(ticks)), wake=wake, afterWake=after,
                samples=[[k, *v] for k, v in ticks.items()],
                groups=groups if maps else None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('core', 'stx', 'output'):
        parser.add_argument('--' + option, type=Path, required=True)
    parser.add_argument('--layout', type=Path, help='Also record groups at the start of sleep')
    args = parser.parse_args()
    maps = None
    if args.layout:
        layout = json.loads(args.layout.read_text(encoding='utf-8'))
        check(layout['diskSHA256'] == DISK, 'Unrecognized geometry')
        maps = layout['maps']
    folder = args.output.resolve()
    dll = args.core.resolve(strict=True)
    disk = args.stx.read_bytes()
    check(hashlib.sha256(dll.read_bytes()).hexdigest() == CORE, 'Unexpected core')
    check(hashlib.sha256(disk).hexdigest() == DISK, 'Unexpected disk')
    results = []
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, disk, folder, Path(scratch))
        try:
            for n in range(14):
                source = (folder / f'level-{n}.state').read_bytes()
                trace = json.loads((folder / f'input-{n:02d}.json').read_text())
                check(hashlib.sha256(source).hexdigest() == trace['snapshot'], 'Stale level fixture')
                trial = rest(core, source, maps, n)
                trial.update(map=n, snapshot=trace['snapshot'])
                results.append(trial)
                print('Map', n, 'sleep observations', len(trial['samples']), 'wake', trial['wake'], flush=True)
        finally:
            core.close()
    (folder / 'rest-traces.json').write_text(json.dumps(results), encoding='utf-8')
    record(folder, 'Recorded 14 real rests in Hatari. Compare only the sleeping interval ending before wake or after 128 ticks.')


if __name__ == '__main__':
    main()
