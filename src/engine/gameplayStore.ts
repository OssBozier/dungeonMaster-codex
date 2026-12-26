import { STAIR_CONNECTIONS, useStore } from './store';
import { ORIGINAL_TIMER_TICK_MS, ORIGINAL_TIMER_TICK_SECONDS } from './time';
import { MONSTER_TICK_SECONDS } from './systems/originalMonsterTiming';
import { ageCreatureEffects, pruneExternalCreatureRuntimeState } from './systems/storeCreatureRuntime';
import { applyGameStatsDelta } from './systems/gameStats';
import { buildPruneDeadCreaturesPatch, buildToggleSleepPatch } from './systems/storeStateRuntime';
import { shiftRealtimeLightEffectsState } from './systems/timedEffectsState';

// Install once, before GameRoot selects its frame callback. Normal gameplay
// keeps the batched store path. During sleep the clock calls us once per
// logical tick, even when several ticks share a single render timestamp.
const { tickGameplayFrame: tickRealtimeFrame, wakeUp: wakeParty, togglePause: toggleRealtimePause } = useStore.getState();

function turn(action: () => void) {
    return () => {
        const state = useStore.getState();
        if (state.gamePhase !== 'exploration' || state.paused || state.sleeping || state.optionsModalOpen) return;
        const [y, x] = state.position;
        const stairs = STAIR_CONNECTIONS.find(link =>
            link.fromLevel === state.level && link.fromY === y && link.fromX === x);
        if (!stairs) return action();
        // Either turn while standing on a stair reverses the transition.
        if (!stairs.requireGate || state.gateOpen) {
            state.goToLevel(stairs.toLevel, [stairs.toY, stairs.toX], stairs.dir);
        }
    };
}

function sleep(): void {
    const state = useStore.getState();
    if (state.paused) return;
    // ST 1.2 command 145 allows sleep at full health, stamina and mana.
    const patch = buildToggleSleepPatch(state, { isPartyRested: () => false });
    if (!patch) return;
    useStore.setState({
        ...patch,
        gameStats: applyGameStatsDelta(state.gameStats, { exploration: { sleeps: state.sleeping ? 0 : 1 } }),
    });
}

function wakeUp(): void {
    if (!useStore.getState().paused) wakeParty();
}

function togglePause(): void {
    const state = useStore.getState();
    if (!state.sleeping) return toggleRealtimePause();
    // Commands 147 and 148 suspend and resume sleep without waking the party.
    const now = Date.now();
    useStore.setState({
        paused: !state.paused,
        pausedAt: state.paused ? null : now,
        lastCastResult: null,
        ...(state.paused ? shiftRealtimeLightEffectsState(state, now - (state.pausedAt ?? now)) : {}),
    });
}

function tickGameplayFrame(delta: number, now: number): void {
    const state = useStore.getState();
    if (!state.sleeping || state.gamePhase !== 'exploration' || state.paused || state.optionsModalOpen) {
        tickRealtimeFrame(delta, now);
        return;
    }

    // Process existing missiles before new launches. Freeze Life is checked
    // by the monster runtime before this tick consumes its final charge.
    if (state.projectiles.length || state.activePoisonClouds.length) state.tickSpells(now);
    if (useStore.getState().party.length) {
        state.tickMonsters(MONSTER_TICK_SECONDS);
        state.tickDoors(ORIGINAL_TIMER_TICK_SECONDS);
    }
    ageCreatureEffects(ORIGINAL_TIMER_TICK_MS);

    // A hit can wake or kill the party. Read the latest state in tickFrame
    // so a lethal hit ends play and an interrupted rest earns no sleep bonus.
    state.tickFrame(ORIGINAL_TIMER_TICK_SECONDS, now);
    const pruned = buildPruneDeadCreaturesPatch(useStore.getState());
    if (pruned) {
        pruneExternalCreatureRuntimeState(new Set(pruned.creatures.map((creature) => creature.id)));
        useStore.setState(pruned);
    }
}

const { turnLeft, turnRight } = useStore.getState();
useStore.setState({ tickGameplayFrame, sleep, wakeUp, togglePause, turnLeft: turn(turnLeft), turnRight: turn(turnRight) });
export { useStore };
