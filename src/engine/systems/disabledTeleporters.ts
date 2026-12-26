// ST 1.2 map 1 (x=18, y=21) is an always-open creature barrier. No sensor
// targets it. Older saves omitted its key, so keep it implicit on disk.
const CREATURE_BARRIER = '1,21,18';

export function sanitizeOpenTeleporterKeys(keys: Iterable<string>): Set<string> {
    const active = new Set(keys);
    active.add(CREATURE_BARRIER);
    return active;
}

export function savedOpenTeleporterKeys(keys: Iterable<string>): Set<string> {
    const saved = new Set(keys);
    saved.delete(CREATURE_BARRIER);
    return saved;
}
