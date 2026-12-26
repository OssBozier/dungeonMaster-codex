// The browser's monster timers use six units per second, independently
// of the conversion used for survival, sensors and doors.
const MONSTER_TICKS_PER_SECOND = 6;
export const MONSTER_TICK_SECONDS = 1 / MONSTER_TICKS_PER_SECOND;

export function getOriginalMonsterMoveDelaySeconds(
    moveTicks: number,
    randomInt: (maxExclusive: number) => number,
): number {
    return Math.max(1, moveTicks + randomInt(4) - 1) / MONSTER_TICKS_PER_SECOND;
}

export function getOriginalMonsterAttackDelaySeconds(
    attackTicks: number,
    randomInt: (maxExclusive: number) => number,
): number {
    let ticks = attackTicks + randomInt(4) - 1;
    if (attackTicks > 15) {
        ticks += randomInt(8) - 2;
    }
    return Math.max(1, ticks) / MONSTER_TICKS_PER_SECOND;
}

export function getOriginalMonsterBehaviorUpdateAfterAttackDelaySeconds(
    animationTicksAfterAttack: number,
    randomInt: (maxExclusive: number) => number,
): number {
    return Math.max(0, animationTicksAfterAttack + randomInt(2)) / MONSTER_TICKS_PER_SECOND;
}
