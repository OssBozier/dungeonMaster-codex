import type { Champion } from '../../types/champion';
import type { ChampionEquipment, FloorItem } from '../../types/game';
import { createChampionCurrentStats } from './championState';
import { buildCloseMirrorPatch, canRecruitFromMirror } from './storeUiRuntime';

type MirrorRecruitMode = 'resurrect' | 'reincarnate';

type AddToPartyStateLike<TVitals, TXp, TTemporaryXp, TCombat> = {
    party: Champion[];
    deadChampions?: Record<number, Champion>;
    activeMirrorChampionId?: number | null;
    championInventories: Record<number, FloorItem[]>;
    championEquipment: Record<number, ChampionEquipment>;
    championVitals: Record<number, TVitals>;
    championXP: Record<number, TXp>;
    championTemporaryXP: Record<number, TTemporaryXp>;
    championCombat: Record<number, TCombat>;
    torchBurnStart: Record<string, number>;
};

type AddToPartyDeps<TVitals, TXp, TTemporaryXp, TCombat> = {
    maxPartySize: number;
    createReincarnatedChampion: (champion: Champion) => Champion;
    getChampionStarterLoadout: (championId: number) => {
        equipment: ChampionEquipment;
        inventory: FloorItem[];
    };
    seedTorchBurnStartFromEquipment: (
        equipment: ChampionEquipment,
        currentTorchBurnStart: Record<string, number>,
    ) => Record<string, number>;
    createChampionVitals: (
        champion: Champion,
        hp: number,
        stamina: number,
        mana: number,
    ) => TVitals;
    createEmptyChampionXP: () => TXp;
    buildInitialChampionXP: (champion: Champion) => TXp;
    createEmptyChampionTemporaryXP: () => TTemporaryXp;
    createChampionCombatState: (cooldownSec: number) => TCombat;
};

export function buildAddToPartyPatch<
    TVitals,
    TXp,
    TTemporaryXp,
    TCombat,
    TState extends AddToPartyStateLike<TVitals, TXp, TTemporaryXp, TCombat>,
>(
    state: TState,
    champion: Champion,
    mode: MirrorRecruitMode,
    deps: AddToPartyDeps<TVitals, TXp, TTemporaryXp, TCombat>,
) {
    if (!canRecruitFromMirror(state, champion.id, deps.maxPartySize)) return null;
    if (state.activeMirrorChampionId != null && state.activeMirrorChampionId !== champion.id) return null;

    const reincarnating = mode === 'reincarnate';
    const recruitedChampion = reincarnating
        ? deps.createReincarnatedChampion(champion)
        : champion;
    const newParty = [...state.party, recruitedChampion];
    const starterLoadout = deps.getChampionStarterLoadout(champion.id);
    const hasExistingEquipment = champion.id in state.championEquipment;

    // Older saves may have cached wounds, supplies and experience from a dismissal.
    // Reincarnation resets the skill record and applies the new rolls to current stats too.
    let championVitals = state.championVitals;
    if (!(champion.id in championVitals)) {
        championVitals = {
            ...championVitals,
            [champion.id]: deps.createChampionVitals(
                recruitedChampion,
                recruitedChampion.health,
                recruitedChampion.stamina,
                recruitedChampion.mana,
            ),
        };
    } else if (reincarnating) {
        championVitals = {
            ...championVitals,
            [champion.id]: {
                ...championVitals[champion.id],
                currentStats: createChampionCurrentStats(recruitedChampion),
            },
        };
    }

    return {
        ...(state.activeMirrorChampionId === champion.id ? buildCloseMirrorPatch() : {}),
        party: newParty,
        gateOpen: newParty.length >= deps.maxPartySize,
        championInventories: champion.id in state.championInventories
            ? state.championInventories
            : { ...state.championInventories, [champion.id]: starterLoadout.inventory },
        championEquipment: hasExistingEquipment
            ? state.championEquipment
            : { ...state.championEquipment, [champion.id]: starterLoadout.equipment },
        championVitals,
        championXP: !reincarnating && champion.id in state.championXP
            ? state.championXP
            : {
                ...state.championXP,
                [champion.id]: reincarnating
                    ? deps.createEmptyChampionXP()
                    : deps.buildInitialChampionXP(recruitedChampion),
            },
        championTemporaryXP: !reincarnating && champion.id in state.championTemporaryXP
            ? state.championTemporaryXP
            : {
                ...state.championTemporaryXP,
                [champion.id]: deps.createEmptyChampionTemporaryXP(),
            },
        championCombat: champion.id in state.championCombat
            ? state.championCombat
            : {
                ...state.championCombat,
                [champion.id]: deps.createChampionCombatState(0),
            },
        torchBurnStart: hasExistingEquipment
            ? state.torchBurnStart
            : deps.seedTorchBurnStartFromEquipment(
                starterLoadout.equipment,
                state.torchBurnStart,
            ),
    };
}

// Retain the legacy store signature. In English ST 1.2 recruitment is final.
export function buildRemoveFromPartyPatch<TState>(state: TState, championId: number) {
    void championId;
    return state;
}
