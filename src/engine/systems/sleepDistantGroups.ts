import type { CreatureInstance } from '../../types/game';
import { getDirectionStep } from './directionState';
import type { runMonsterTickRuntime } from './monsterTickRuntime';
import { MONSTER_TICK_SECONDS } from './originalMonsterTiming';
import { getRuntimeGroupMovementPlanKey } from './runtimeGroupMovement';
import { isTrickWallBlocking } from './trickWallState';

type State = Pick<Parameters<typeof runMonsterTickRuntime>[0],
    'sleeping' | 'level' | 'position' | 'creatures' | 'openDoors' | 'openPits' | 'openWalls' | 'openTeleporters'>;
type Deps = Pick<Parameters<typeof runMonsterTickRuntime>[2],
    'getMap' | 'getCreatureDef' | 'getCreatureTimers' | 'setCreatureTimers' | 'randomInt' |
    'canCreatureShareTile' | 'getTeleporter' | 'resolveCreatureTeleporterTransport'> & {
    isLevelLoaded: (level: number) => boolean;
};

const directions = ['NORTH', 'EAST', 'SOUTH', 'WEST'] as const;

function passable(state: State, deps: Deps, level: number, x: number, y: number, levitates: boolean) {
    if (!deps.isLevelLoaded(level)) return false;
    if (level === state.level && x === state.position[1] && y === state.position[0]) return false;
    const tile = deps.getMap(level).tiles[y]?.[x];
    if (!tile || tile.type === 'Wall' || tile.type.startsWith('Stairs')) return false;
    if (isTrickWallBlocking(tile, level, y, x, state.openWalls)) return false;
    const key = `${level},${y},${x}`;
    if (tile.type === 'Door') return state.openDoors.has(key);
    if (tile.type === 'Pit') return levitates || !state.openPits.has(key);
    return true;
}

// The normal transport resolver reads each map synchronously, including chained exits.
function loadedRoute(state: State, deps: Deps, level: number, x: number, y: number) {
    for (let hop = 0; hop < 8 && state.openTeleporters.has(`${level},${y},${x}`); hop++) {
        const tile = deps.getMap(level).tiles[y]?.[x];
        const exit = tile?.type === 'Teleporter' && deps.getTeleporter(tile);
        if (!exit) break;
        if (!deps.isLevelLoaded(exit.destMap)) return false;
        level = exit.destMap;
        x = exit.destX;
        y = exit.destY;
    }
    return true;
}

function tryStep(state: State, deps: Deps, creatures: CreatureInstance[], group: number[], levitates: boolean) {
    const leader = creatures[group[0]];
    const direction = directions[deps.randomInt(4)];
    const [dx, dy] = getDirectionStep(direction);
    const { mapIndex: level } = leader;
    const x = leader.x + dx;
    const y = leader.y + dy;
    if (!passable(state, deps, level, x, y, levitates)) return creatures;
    const tile = deps.getMap(level).tiles[y][x];
    const teleport = tile.type === 'Teleporter' && state.openTeleporters.has(`${level},${y},${x}`) && deps.getTeleporter(tile);
    if (teleport && !loadedRoute(state, deps, level, x, y)) return creatures;

    // Commit only when the entire group fits. Each teleported cell rotates separately.
    const moved = [...creatures];
    for (const index of group) {
        const member = creatures[index];
        if (!deps.canCreatureShareTile(member, level, x, y, moved)) return creatures;
        const to = teleport
            ? deps.resolveCreatureTeleporterTransport(state, level, x, y, direction, member.cell, member.typeId)
            : { level, x, y, cell: member.cell };
        if (teleport && (!passable(state, deps, to.level, to.x, to.y, levitates) ||
            !deps.canCreatureShareTile(member, to.level, to.x, to.y, moved))) return creatures;
        if (to.level === level && to.x === leader.x && to.y === leader.y) return creatures;
        moved[index] = { ...member, mapIndex: to.level, x: to.x, y: to.y, cell: to.cell };
    }
    return moved;
}

// Atari ST 1.2, GROUP1.C F209. Distant groups run before Freeze Life and never attack.
export function advanceDistantGroups(state: State, deps: Deps): CreatureInstance[] {
    let creatures = state.creatures;
    if (!state.sleeping) return creatures;
    const groups = new Map<string, number[]>();
    creatures.forEach((creature, index) => {
        if (!creature.alive || creature.mapIndex === state.level || !deps.isLevelLoaded(creature.mapIndex)) return;
        const key = getRuntimeGroupMovementPlanKey(creature) ?? creature.id;
        const group = groups.get(key);
        if (group) group.push(index);
        else groups.set(key, [index]);
    });

    for (const group of groups.values()) {
        const leader = creatures[group[0]];
        const def = deps.getCreatureDef(leader.typeId);
        if (!def || def.moveSpd === 255) continue;
        const delay = Math.max(16 * Math.abs(leader.mapIndex - state.level), 2 * def.moveSpd);
        const timers = group.map((index) => deps.getCreatureTimers(creatures[index].id));
        const earliest = Math.min(...timers.map((timer) => timer?.mt ?? Infinity));
        const initial = earliest === Infinity ? (1 + deps.randomInt(delay)) * MONSTER_TICK_SECONDS : earliest;
        const remaining = initial - MONSTER_TICK_SECONDS;
        const due = remaining <= 1e-9;
        const mt = due ? delay * MONSTER_TICK_SECONDS : remaining;
        group.forEach((index, i) => deps.setCreatureTimers(creatures[index].id, {
            mt, at: timers[i]?.at ?? def.atkSpd * MONSTER_TICK_SECONDS,
        }));
        if (due) creatures = tryStep(state, deps, creatures, group, def.levitates);
    }
    return creatures;
}
