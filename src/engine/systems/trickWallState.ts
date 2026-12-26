import type { GameTile } from '../../types/game';

type TrickWallLike = Pick<GameTile, 'type' | 'open'> & {
    imaginary?: boolean;
};

// The disk audit checks this list against the three initially open ST tile
// bytes. Entering the Hall should not require preloading all fourteen maps.
const TOGGLE_WALL = '11,9,24';
const FIRESTAFF_WALLS = ['12,8,8', '12,9,3'];

export function buildDefaultOpenWalls(): Set<string> {
    return new Set([TOGGLE_WALL, ...FIRESTAFF_WALLS]);
}

export function restoreOpenWalls(keys: readonly string[], includesDefaults: boolean): Set<string> {
    const walls = new Set(keys);
    if (includesDefaults) return walls;
    // Earlier builds started with an empty set. The map 11 switch therefore
    // saved its toggle parity in reverse. The two one-shot Clear actions on
    // map 12 are reconciled from fired and pending sensors by the save loader.
    if (walls.has(TOGGLE_WALL)) walls.delete(TOGGLE_WALL);
    else walls.add(TOGGLE_WALL);
    for (const key of FIRESTAFF_WALLS) walls.add(key);
    return walls;
}

export function isTrickWallPassable(
    tile: TrickWallLike,
    level: number,
    y: number,
    x: number,
    openWalls: Set<string>,
): boolean {
    if (tile.type !== 'TrickWall') return false;
    // tile.open is only the initial state. A later Clear must block the wall.
    return tile.imaginary === true || openWalls.has(`${level},${y},${x}`);
}

export function isTrickWallBlocking(
    tile: TrickWallLike,
    level: number,
    y: number,
    x: number,
    openWalls: Set<string>,
): boolean {
    return tile.type === 'TrickWall' && !isTrickWallPassable(tile, level, y, x, openWalls);
}
