import type { Champion } from '../../types/champion';
import type { ChampionEquipment, FloorItem } from '../../types/game';
import type {
    ActivePoisonCloud,
    ActivePotionBoost,
    ChampionVitals,
    DamageEvent,
    PartyShield,
    Projectile,
    SpellVisualEvent,
} from '../runtimeTypes';
import { buildProjectileDroppedItem } from './projectileDroppedItem';

type ProjectilePartyImpact = {
    damage: number;
    attackType: string;
    poisonAttack: number;
};

type DeathDropPatch = {
    party: Champion[];
    floorItems: FloorItem[];
    championInventories: Record<number, FloorItem[]>;
    championEquipment: Record<number, ChampionEquipment>;
    deadChampions: Record<number, Champion>;
};

type PartyWidePatch = {
    party?: Champion[];
    championVitals?: Record<number, ChampionVitals>;
    championInventories?: Record<number, FloorItem[]>;
    championEquipment?: Record<number, ChampionEquipment>;
    floorItems?: FloorItem[];
    deadChampions?: Record<number, Champion>;
    selectedChampionIndex?: number;
    damageEvents?: DamageEvent[];
};

type DirectIncomingResolution = {
    damage: number;
    nextVitals: ChampionVitals;
};

type ProjectilePartyHitState = {
    sleeping: boolean;
    level: number;
    position: [number, number];
    party: Champion[];
    championVitals: Record<number, ChampionVitals>;
    championInventories: Record<number, FloorItem[]>;
    championEquipment: Record<number, ChampionEquipment>;
    floorItems: FloorItem[];
    deadChampions: Record<number, Champion>;
    selectedChampionIndex: number;
    damageEvents: DamageEvent[];
    spellVisualEvents: SpellVisualEvent[];
    activePoisonClouds: ActivePoisonCloud[];
    activeShields: PartyShield[];
    activePotionBoosts: ActivePotionBoost[];
    lastCreatureAttackGameTick: number;
};

type ProjectilePartyHitDeps = {
    resolveProjectileImpact: (projectile: Projectile) => ProjectilePartyImpact;
    resolveChampionIncomingAttack: (
        state: {
            sleeping: boolean;
            championEquipment: Record<number, ChampionEquipment>;
            activePotionBoosts: ActivePotionBoost[];
            activeShields: PartyShield[];
        },
        champion: Champion,
        currentVitals: ChampionVitals,
        rawAttack: number,
        attackType: string,
        now: number,
    ) => DirectIncomingResolution;
    buildChampionDamageEvent: (
        level: number,
        championId: number,
        amount: number,
        kind?: 'normal' | 'poison',
        sourceName?: string,
    ) => DamageEvent;
    applyPoisonCharacter: (vitals: ChampionVitals, poisonAttack: number, sourceName?: string) => ChampionVitals;
    randomInt: (max: number) => number;
    buildDeathDrop: (
        state: {
            level: number;
            position: [number, number];
            party: Champion[];
            championInventories: Record<number, FloorItem[]>;
            championEquipment: Record<number, ChampionEquipment>;
            floorItems: FloorItem[];
            deadChampions: Record<number, Champion>;
        },
        championId: number,
        now: number,
    ) => DeathDropPatch;
    applyPartySpellBacklashDamage: (
        state: {
            level: number;
            position: [number, number];
            party: Champion[];
            championInventories: Record<number, FloorItem[]>;
            championEquipment: Record<number, ChampionEquipment>;
            floorItems: FloorItem[];
            deadChampions: Record<number, Champion>;
            selectedChampionIndex: number;
            damageEvents: DamageEvent[];
            activeShields: PartyShield[];
            activePotionBoosts: ActivePotionBoost[];
        },
        championVitals: Record<number, ChampionVitals>,
        effect: 'fireball' | 'lightning' | 'poison_cloud',
        rawDamage: number,
        now: number,
        sourceName?: string,
    ) => PartyWidePatch | null;
    rollExplosionBurstAttack: (effect: 'fireball' | 'lightning' | 'poison_cloud', attack: number) => number;
    buildActivePoisonCloud: (
        level: number,
        x: number,
        y: number,
        attack: number,
        nextPulseGameTick: number,
        visualScale: number,
        sourceName?: string,
    ) => ActivePoisonCloud;
    buildDroppedItem: (item: FloorItem, level: number, x: number, y: number) => FloorItem;
    getThrownExplosionVisualScale: (attack?: number) => number;
    gridSize: number;
};

export type ProjectilePartyHitResult = {
    sleeping: boolean;
    party: Champion[];
    championVitals: Record<number, ChampionVitals>;
    championInventories: Record<number, FloorItem[]>;
    championEquipment: Record<number, ChampionEquipment>;
    floorItems: FloorItem[];
    deadChampions: Record<number, Champion>;
    selectedChampionIndex: number;
    damageEvents: DamageEvent[];
    spellVisualEvents: SpellVisualEvent[];
    activePoisonClouds: ActivePoisonCloud[];
};

export function applyProjectilePartyHit(
    projectile: Projectile,
    projectileLevel: number,
    x: number,
    y: number,
    currentGameTick: number,
    now: number,
    state: ProjectilePartyHitState,
    deps: ProjectilePartyHitDeps,
): ProjectilePartyHitResult {
    let sleeping = state.sleeping;
    let party = state.party;
    let championVitals = state.championVitals;
    let championInventories = state.championInventories;
    let championEquipment = state.championEquipment;
    let floorItems = state.floorItems;
    let deadChampions = state.deadChampions;
    let selectedChampionIndex = state.selectedChampionIndex;
    let damageEvents = state.damageEvents;
    let spellVisualEvents = state.spellVisualEvents;
    let activePoisonClouds = state.activePoisonClouds;

    const impact = deps.resolveProjectileImpact(projectile);
    const targetChampion = party.find((champion) => champion.id === projectile.targetChampionId)
        ?? party.find((champion) => (championVitals[champion.id]?.hp ?? 0) > 0);

    if (targetChampion) {
        const currentVitals = championVitals[targetChampion.id];
        if (currentVitals && currentVitals.hp > 0 && impact.damage > 0) {
            let targetChampionDropped = false;
            let nextTargetVitals = currentVitals;
            const resolved = deps.resolveChampionIncomingAttack(
                {
                    sleeping,
                    championEquipment,
                    activePotionBoosts: state.activePotionBoosts,
                    activeShields: state.activeShields,
                },
                targetChampion,
                currentVitals,
                impact.damage,
                impact.attackType,
                now,
            );
            if (resolved.damage > 0 && impact.attackType !== 'Normal' && impact.attackType !== 'Unconditional') {
                sleeping = false;
            }
            if (resolved.nextVitals !== currentVitals) {
                championVitals = {
                    ...championVitals,
                    [targetChampion.id]: resolved.nextVitals,
                };
            }
            nextTargetVitals = championVitals[targetChampion.id] ?? resolved.nextVitals;
            if (resolved.damage > 0 && impact.poisonAttack > 0 && nextTargetVitals.hp > 0 && deps.randomInt(2) !== 0) {
                nextTargetVitals = deps.applyPoisonCharacter(
                    nextTargetVitals,
                    impact.poisonAttack,
                    projectile.sourceName,
                );
                championVitals[targetChampion.id] = nextTargetVitals;
                if ((nextTargetVitals.hp ?? 0) === 0) {
                    targetChampionDropped = true;
                    const partial = deps.buildDeathDrop(
                        {
                            level: state.level,
                            position: state.position,
                            party,
                            championInventories,
                            championEquipment,
                            floorItems,
                            deadChampions,
                        },
                        targetChampion.id,
                        now,
                    );
                    party = partial.party;
                    floorItems = partial.floorItems;
                    championInventories = partial.championInventories;
                    championEquipment = partial.championEquipment;
                    deadChampions = partial.deadChampions;
                    selectedChampionIndex = party.length > 0 ? Math.min(selectedChampionIndex, party.length - 1) : 0;
                }
            }
            const totalChampionDamage = Math.max(0, currentVitals.hp - (championVitals[targetChampion.id]?.hp ?? currentVitals.hp));
            if (totalChampionDamage > 0) {
                damageEvents = [
                    ...damageEvents,
                    deps.buildChampionDamageEvent(
                        projectileLevel,
                        targetChampion.id,
                        totalChampionDamage,
                        'normal',
                        projectile.sourceName,
                    ),
                ];
                if (!targetChampionDropped && (championVitals[targetChampion.id]?.hp ?? 0) === 0) {
                        targetChampionDropped = true;
                        const partial = deps.buildDeathDrop(
                            {
                                level: state.level,
                                position: state.position,
                                party,
                                championInventories,
                                championEquipment,
                                floorItems,
                                deadChampions,
                            },
                            targetChampion.id,
                            now,
                        );
                        party = partial.party;
                        floorItems = partial.floorItems;
                        championInventories = partial.championInventories;
                        championEquipment = partial.championEquipment;
                        deadChampions = partial.deadChampions;
                        selectedChampionIndex = party.length > 0 ? Math.min(selectedChampionIndex, party.length - 1) : 0;
                }
            }
        }
    }

    const partyImpactEffect = projectile.effect === 'physical' ? projectile.explosionOnImpact : projectile.effect;
    const explosionAttack = projectile.effect === 'physical' ? projectile.explosionAttack : projectile.remainingRange;
    if (partyImpactEffect === 'fireball' || partyImpactEffect === 'lightning') {
        const splash = deps.applyPartySpellBacklashDamage(
            {
                level: state.level,
                position: state.position,
                party,
                championInventories,
                championEquipment,
                floorItems,
                deadChampions,
                selectedChampionIndex,
                damageEvents,
                activeShields: state.activeShields,
                activePotionBoosts: state.activePotionBoosts,
            },
            championVitals,
            partyImpactEffect,
            deps.rollExplosionBurstAttack(partyImpactEffect, Math.max(1, Math.round(explosionAttack ?? 0))),
            now,
            projectile.sourceName,
        );
        if (splash) {
            const after = splash.championVitals ?? championVitals;
            if (sleeping && party.some(({ id }) => after[id]?.hp < championVitals[id]?.hp)) sleeping = false;
            party = splash.party ?? party;
            championVitals = after;
            championInventories = splash.championInventories ?? championInventories;
            championEquipment = splash.championEquipment ?? championEquipment;
            floorItems = splash.floorItems ?? floorItems;
            deadChampions = splash.deadChampions ?? deadChampions;
            selectedChampionIndex = splash.selectedChampionIndex ?? selectedChampionIndex;
            damageEvents = splash.damageEvents ?? damageEvents;
        }
    } else if (partyImpactEffect === 'poison_cloud') {
        // PROJEXPL.C schedules the first Normal attack one game tick after impact.
        if (activePoisonClouds === state.activePoisonClouds) activePoisonClouds = [...activePoisonClouds];
        activePoisonClouds.push(
            deps.buildActivePoisonCloud(
                projectileLevel,
                x,
                y,
                Math.max(1, explosionAttack ?? 0),
                currentGameTick + 1,
                projectile.effect === 'physical'
                    ? deps.getThrownExplosionVisualScale(projectile.explosionAttack)
                    : (projectile.visualScale ?? 1) * 1.08,
                projectile.sourceName,
            ),
        );
    }

    if (partyImpactEffect) {
        spellVisualEvents = [
            ...spellVisualEvents,
            {
                id: `spellimpact_party_${now}_${Math.random().toString(36).slice(2)}`,
                level: projectileLevel,
                x,
                y,
                height: deps.gridSize * 0.08,
                effect: partyImpactEffect,
                visualScale: projectile.effect === 'physical'
                    ? deps.getThrownExplosionVisualScale(projectile.explosionAttack)
                    : projectile.visualScale,
                ts: now,
                kind: 'creature',
            },
        ];
    }

    if (projectile.effect === 'physical' && projectile.physicalItem && !projectile.explosionOnImpact) {
        if (floorItems === state.floorItems) floorItems = [...floorItems];
        floorItems.push(
            buildProjectileDroppedItem(
                projectile.physicalItem,
                projectileLevel,
                x,
                y,
                projectile.direction,
                deps.buildDroppedItem,
            ),
        );
    }

    return {
        sleeping,
        party,
        championVitals,
        championInventories,
        championEquipment,
        floorItems,
        deadChampions,
        selectedChampionIndex,
        damageEvents,
        spellVisualEvents,
        activePoisonClouds,
    };
}
