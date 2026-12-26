"""Add each previously unsampled floor and solid wall with a non-stair approach.

Use the read-only STX and trusted snapshots created by levels.py. A case starts
at a neighbouring square. The ST handles the forward key and any consequences.
"""
import argparse
import hashlib
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

from levels import CORE, DISK, KINDS, Hatari, approaches, cells, check, pose, read, record, settled, walk
from phase import occupants


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def cases(m, previous):
    tested = {tuple(result['target']) for result in previous['results']}
    for x, y, value in cells(m):
        if value >> 5 in (0, 1) and (x, y) not in tested:
            yield x, y, value


def probe(core, maps, folder, n, resume, delay=4):
    m = maps[n]
    suffix = '' if delay == 4 else f'-wait{delay}'
    dest = folder / 'surface' / f'input-{n:02d}{suffix}.json'
    previous = load(folder / f'input-{n:02d}.json')
    raw = (folder / f'level-{n}.state').read_bytes()
    snapshot = hashlib.sha256(raw).hexdigest()
    check(snapshot == previous['snapshot'] and previous['disk'] == DISK and previous['core'] == CORE,
          'Different source for map ' + str(n))
    todo = list(cases(m, previous))
    if resume and dest.exists():
        saved = load(dest)
        if saved['snapshot'] == snapshot and saved['version'] == 1 and len(saved['results']) + len(saved['skipped']) == len(todo):
            return n, len(saved['results']), len(saved['skipped'])
    results, skipped = [], []
    for x, y, value in todo:
        choices = approaches(m, x, y)
        kind = KINDS[value >> 5]
        for a, b, direction in choices:
            pose(core, raw, a, b, direction)
            core.run(delay)
            initial = settled(core)
            start = read(initial)
            if start['pose'] == [n, a, b, direction] and start['hp'] > 0:
                break
        else:
            skipped.append([kind, x, y, 'unstable' if choices else 'no approach'])
            continue
        tile = initial[927476 + m['tiles'] + x*m['height'] + y]
        check(tile >> 5 == value >> 5, 'Geometry changed during setup')
        groups = occupants(initial, maps, n, x, y) if kind == 'floor' else []
        walk(core, 'F')
        end = read(settled(core))
        results.append(dict(kind=kind, target=[x, y], start=start, end=end, groups=groups,
                            tile=value, live=tile, follow={}))
    data = dict(version=1, map=n, source=read(raw), snapshot=snapshot, disk=DISK, core=CORE, delay=delay,
                results=results, skipped=skipped)
    tmp = dest.with_suffix('.part')
    tmp.write_text(json.dumps(data) + '\n', encoding='utf-8')
    tmp.replace(dest)
    return n, len(results), len(skipped)


def observe_groups(core, maps, folder):
    """No input or group edits. Confirm movement between the two sampling times."""
    raw = (folder / 'level-10.state').read_bytes()
    early = load(folder / 'surface/input-10.json')
    late = load(folder / 'surface/input-10-wait8.json')
    controls = []
    for target in ([23, 11], [25, 14], [26, 14]):
        first, second = [next(r for r in run['results'] if r['target'] == target) for run in (early, late)]
        check(first['start']['pose'] == second['start']['pose'], 'Approach changed')
        pose(core, raw, *first['start']['pose'][1:])
        core.run(4)
        samples = []
        for frame in range(4, 9):
            saved = core.snapshot()
            samples.append(dict(frame=frame, groups=occupants(saved, maps, 10, *target)))
            core.run(1)
        check(first['groups'] == samples[0]['groups'] and second['groups'] == samples[-1]['groups'],
              'No-input control did not reproduce pre-key state')
        check(first['groups'] != second['groups'], 'Expected a moving group')
        controls.append(dict(target=target, samples=samples))
    (folder / 'surface/no-key.json').write_text(json.dumps(controls) + '\n', encoding='utf-8')


def worker(dll, disk, folder, part, resume):
    maps = load(folder / 'layout.json')['maps']
    image = disk.read_bytes()
    check(digest(dll) == CORE and hashlib.sha256(image).hexdigest() == DISK, 'Input changed')
    with TemporaryDirectory() as scratch:
        core = Hatari(dll, image, folder / 'surface', Path(scratch))
        try:
            for n in part:
                i, tested, skipped = probe(core, maps, folder, n, resume)
                record(folder, f'Extra Hatari movement on level {i+1} covered {tested} more floors and walls. '
                               f'{skipped} squares had no usable approach.')
                if n == 10:
                    # This checkpoint is in the middle of the tick 363 group update.
                    # Keep the initial run. Repeat the entire map, pressing the key
                    # four PAL frames later, after the pending moves have finished.
                    _, repeated, _ = probe(core, maps, folder, n, resume, delay=8)
                    check(repeated == tested, 'Different level 11 approach count')
                    observe_groups(core, maps, folder)
                    record(folder, f'Repeated all {repeated} additional level 11 approaches after eight frames.')
        finally:
            core.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('core', 'stx', 'output'):
        parser.add_argument('--' + option, type=Path, required=True)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--workers', type=int, default=2, choices=range(1, 5))
    args = parser.parse_args()
    dll, disk, folder = (path.resolve(strict=True) for path in (args.core, args.stx, args.output))
    layout = load(folder / 'layout.json')
    check(digest(dll) == CORE and digest(disk) == DISK and layout['diskSHA256'] == DISK, 'Unverified input')
    check([m['map'] for m in layout['maps']] == list(range(14)), 'Incomplete layout')
    (folder / 'surface').mkdir(exist_ok=True)
    partitions = [list(range(i, 14, args.workers)) for i in range(args.workers)]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        jobs = [pool.submit(worker, dll, disk, folder, part, args.resume) for part in partitions]
        for job in jobs:
            job.result()
    check(digest(disk) == DISK, 'Disk changed')
    record(folder, 'Completed the extra Hatari floor and wall checks. The disk hash is unchanged.')


if __name__ == '__main__':
    main()
