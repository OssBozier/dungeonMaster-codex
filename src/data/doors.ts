import payload from '../assets/runtime/reference/original_doors_runtime.json';
import type { FloorItem } from '../types/game';
import { miscPath, texturesPath } from './assetPaths';
import { isOriginalPouchCarriableItem } from './originalItemRules';

export interface OriginalDoorDefinition {
    id: number;
    name: string;
    animated: boolean;
    thrownItemsCanPassThrough: boolean;
    creaturesCanSeeThrough: boolean;
    resistance: number;
}

interface OriginalDoorsPayload {
    doors: OriginalDoorDefinition[];
}

export const ORIGINAL_DOOR_DEFS = (payload as OriginalDoorsPayload).doors.reduce<Record<number, OriginalDoorDefinition>>((acc, door) => {
    acc[door.id] = door;
    return acc;
}, {});

export function getDoorDefinition(doorType: number | undefined): OriginalDoorDefinition | undefined {
    if (doorType === undefined) return undefined;
    return ORIGINAL_DOOR_DEFS[doorType];
}

export function doorBlocksVision(doorType: number | undefined): boolean {
    return !getDoorDefinition(doorType)?.creaturesCanSeeThrough;
}

export function doorBlocksThrownItems(doorType: number | undefined): boolean {
    return !getDoorDefinition(doorType)?.thrownItemsCanPassThrough;
}

export function doorBlocksThrownPhysicalItem(
    doorType: number | undefined,
    item: FloorItem | undefined,
): boolean {
    if (doorBlocksThrownItems(doorType)) return true;
    if (!item) return false;
    // In English ST 1.2 all sixteen pouch keys can pass through a grate.
    // See scripts/atari-st12/door_throws.py for the actual Hall throws.
    return !isOriginalPouchCarriableItem(item);
}

export function getDoorTexturePath(doorType: number | undefined): string {
    switch (doorType) {
        case 0:
            return miscPath('grille_metal.png');
        case 2:
            return texturesPath('doorIron.png');
        case 3:
            return texturesPath('doorRaOriginal.bmp');
        default:
            return texturesPath('doorWood.png');
    }
}
