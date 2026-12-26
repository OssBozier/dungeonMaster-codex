import type { Projectile } from '../runtimeTypes';
import { buildProjectileDroppedItem } from './projectileDroppedItem';

// ST 1.2, PROJEXPL F219. A projectile checks the occupied cell before
// moving. Creature and party launches get one free step out of their tile.
// Wall launchers start in the first corridor square and can hit right away.
export function advanceSleepProjectile(
    projectile: Projectile,
    partyLevel: number,
    now: number,
    stepMs: number,
    buildDroppedItem: Parameters<typeof buildProjectileDroppedItem>[5],
) {
    const { flightStep, remainingRange, remainingAttack, stepDecay = 1 } = projectile;
    const launch = !flightStep && projectile.launchedBy !== 'wall';
    const crossesSquare = flightStep?.crossesSquare ?? launch;
    const decay = launch ? 0 : stepDecay;
    if (remainingRange !== undefined && remainingRange <= decay) {
        const { physicalItem, level, x, y, direction } = projectile;
        return {
            kind: 'expired' as const,
            drop: physicalItem && buildProjectileDroppedItem(physicalItem, level, x, y, direction, buildDroppedItem),
        };
    }
    const delay = projectile.level === partyLevel ? 1 : 3;
    return {
        kind: crossesSquare ? 'cross' as const : 'stay' as const,
        projectile: {
            ...projectile,
            remainingRange: remainingRange === undefined ? undefined : remainingRange - decay,
            remainingAttack: remainingAttack === undefined ? undefined : Math.max(0, remainingAttack - decay),
            flightStep: { crossesSquare: !crossesSquare, waitTicks: delay - 1 },
            // Leave a normal deadline if the player wakes between cells.
            nextMoveAt: now + stepMs * delay / 2,
        },
    };
}
