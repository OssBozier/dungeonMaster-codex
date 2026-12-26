import { getItemWeight } from '../../data/equipment';
import type { Champion } from '../../types/champion';
import type { FloorItem } from '../../types/game';
import type { ChampionCombat, ChampionVitals } from '../runtimeTypes';
import { ORIGINAL_TIMER_TICK_SECONDS } from '../time';
import { applyChampionStaminaDeltaOriginal } from './storeChampionStateRuntime';

export type ThrowerState = {
    championVitals?: Record<number, ChampionVitals>;
    championCombat?: Record<number, ChampionCombat>;
};

export function throwWeight(item: FloorItem): number {
    return Math.round(getItemWeight(item) * 10);
}

// CHAMPION F305 and F330. A hand throw costs stamina, then disables the
// action hand for four game ticks, extending any existing action delay.
export function buildThrowCostPatch(state: ThrowerState, champion: Champion, item: FloorItem): ThrowerState {
    const { id } = champion;
    const vitals = state.championVitals?.[id];
    const combat = state.championCombat?.[id];
    const patch: ThrowerState = {};
    if (vitals) {
        let weight = throwWeight(item) >> 1;
        let cost = Math.max(1, Math.min(10, weight));
        while ((weight -= 10) > 0) cost += weight >> 1;
        patch.championVitals = {
            ...state.championVitals,
            [id]: applyChampionStaminaDeltaOriginal(vitals, champion.stamina, -cost),
        };
    }
    if (combat) {
        const remaining = Math.max(0, Math.ceil(combat.cooldown / ORIGINAL_TIMER_TICK_SECONDS));
        const ticks = Math.max(remaining, 4) + (Math.min(remaining, 4) >> 1);
        const cooldown = ticks * ORIGINAL_TIMER_TICK_SECONDS;
        patch.championCombat = {
            ...state.championCombat,
            [id]: { ...combat, cooldown, cooldownMax: cooldown },
        };
    }
    return patch;
}
