import { isDungeonMapDataPreloaded } from '../../data/dungeonData';
import { runMonsterTickRuntime } from './monsterTickRuntime';
import { advanceMonsterTimers } from './monsterTurnState';
import { MONSTER_TICK_SECONDS } from './originalMonsterTiming';
import { advanceDistantGroups } from './sleepDistantGroups';
import { buildStoreAttackFrontRuntimePatch } from './storeAttackFrontRuntime';
import {
    buildStoreCastSpellRuntimeResult,
    buildStoreTickSpellsRuntimePatch,
    playCastSpellDoorMotionResult,
} from './storeSpellRuntime';
import { createStoreMonsterTickRuntimeState } from './storeMonsterRuntime';

type AttackFrontState = Parameters<typeof buildStoreAttackFrontRuntimePatch>[0];
type AttackFrontDeps = Parameters<typeof buildStoreAttackFrontRuntimePatch>[3];

type CastSpellState = Parameters<typeof buildStoreCastSpellRuntimeResult>[0];
type CastSpellDeps = Parameters<typeof buildStoreCastSpellRuntimeResult>[4];

type TickSpellsState = Parameters<typeof buildStoreTickSpellsRuntimePatch>[0];
type TickSpellsDeps = Parameters<typeof buildStoreTickSpellsRuntimePatch>[2];

type MonsterTickState = Parameters<typeof createStoreMonsterTickRuntimeState>[0] & {
    optionsModalOpen: boolean;
    hydratedLevels?: ReadonlySet<number>;
    party: unknown[];
};
type MonsterTickDeps = Parameters<typeof runMonsterTickRuntime>[2];

// ST 1.2 GROUP1 F209 postpones each event that actually comes due while
// frozen by four ticks. Events further in the future keep their due time.
function rescheduleFrozenEvents(state: MonsterTickState, delta: number, deps: MonsterTickDeps) {
    for (const creature of state.creatures) {
        if (!creature.alive || creature.mapIndex !== state.level) continue;
        const def = deps.getCreatureDef(creature.typeId);
        if (!def || def.archenemy) continue;
        const timers = advanceMonsterTimers(deps.getCreatureTimers(creature.id), def, delta, deps);
        deps.setCreatureTimers(creature.id, {
            mt: timers.mt || 4 * MONSTER_TICK_SECONDS,
            at: timers.at || 4 * MONSTER_TICK_SECONDS,
        });
    }
}

export function createStoreAttackFrontAction<TState extends AttackFrontState>(
    deps: AttackFrontDeps,
) {
    return (
        state: TState,
        championId: number,
        attackType: number | undefined,
    ): Partial<TState> | null =>
        buildStoreAttackFrontRuntimePatch(state, championId, attackType, deps) as Partial<TState> | null;
}

export function createStoreCastSpellAction<TState extends CastSpellState>(
    params: {
        createRuntimeDeps: (state: TState) => CastSpellDeps;
        doorMotionDeps: Parameters<typeof playCastSpellDoorMotionResult>[1];
    },
) {
    return (
        state: TState,
        championId: number,
        runeIds: string[],
        now: number,
    ): Partial<TState> | null => {
        const result = buildStoreCastSpellRuntimeResult(
            state,
            championId,
            runeIds,
            now,
            params.createRuntimeDeps(state),
        );
        if (!result) return null;
        playCastSpellDoorMotionResult(result, params.doorMotionDeps);
        return result.patch as Partial<TState>;
    };
}

export function createStoreTickSpellsAction<TState extends TickSpellsState>(
    createRuntimeDeps: (state: TState) => TickSpellsDeps,
) {
    return (
        state: TState,
        now: number,
    ): Partial<TState> | null =>
        buildStoreTickSpellsRuntimePatch(state, now, createRuntimeDeps(state)) as Partial<TState> | null;
}

export function createStoreMonsterTickAction<TState extends MonsterTickState>(
    createRuntimeDeps: (state: TState) => MonsterTickDeps,
) {
    return (
        state: TState,
        delta: number,
    ): Partial<TState> | null => {
        if (state.optionsModalOpen) return null;
        if (state.party.length === 0) return null;
        const runtime = createStoreMonsterTickRuntimeState(state);
        const deps = createRuntimeDeps(state);
        if (!state.sleeping) return runMonsterTickRuntime(runtime, delta, deps) as Partial<TState> | null;
        if (state.freezeLifeRemainingTicks > 0) rescheduleFrozenEvents(state, delta, deps);

        // GROUP2 F230 wakes a living target before testing dexterity or
        // luck. Launching a missile and stealing both bypass this call.
        let wokeParty = false;
        let awakeResolve: MonsterTickDeps['resolveMonsterAttackAgainstChampion'] | undefined;
        const patch = runMonsterTickRuntime(runtime, delta, {
            ...deps,
            resolveMonsterAttackAgainstChampion: (attack) => {
                if (attack.attackMode === 'melee') wokeParty = true;
                if (!wokeParty) return deps.resolveMonsterAttackAgainstChampion(attack);
                awakeResolve ??= createRuntimeDeps({ ...state, sleeping: false }).resolveMonsterAttackAgainstChampion;
                return awakeResolve({ ...attack, partySleeping: false });
            },
        }) as Partial<TState> | null;
        const localCreatures = patch?.creatures ?? runtime.creatures;
        const creatures = advanceDistantGroups({ ...runtime, creatures: localCreatures }, {
            ...deps,
            isLevelLoaded: (level) => !!state.hydratedLevels?.has(level) && isDungeonMapDataPreloaded(level),
        });
        if (!wokeParty && creatures === localCreatures) return patch;
        return {
            ...patch,
            ...(wokeParty ? { sleeping: false } : {}),
            ...(creatures !== localCreatures ? { creatures } : {}),
        } as Partial<TState>;
    };
}
