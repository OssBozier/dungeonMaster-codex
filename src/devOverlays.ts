import { useSyncExternalStore } from 'react';

/**
 * Runtime toggle for the developer overlays (performance panel, creature
 * debug box). Off by default; press F9 in game to toggle. Persisted in
 * localStorage so the choice survives reloads.
 */
const STORAGE_KEY = 'dm_dev_overlays';
export const DEV_OVERLAYS_TOGGLE_KEY = 'F9';

let enabled = readInitial();
const listeners = new Set<() => void>();

function readInitial(): boolean {
    try {
        if (typeof window === 'undefined') return false;
        return window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

function persist(value: boolean): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
    } catch {
        // Storage may be unavailable (private mode); the in-memory value still works.
    }
}

export function areDevOverlaysEnabled(): boolean {
    return enabled;
}

export function setDevOverlaysEnabled(value: boolean): void {
    if (enabled === value) return;
    enabled = value;
    persist(value);
    listeners.forEach((listener) => listener());
}

export function toggleDevOverlays(): boolean {
    setDevOverlaysEnabled(!enabled);
    return enabled;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useDevOverlaysEnabled(): boolean {
    return useSyncExternalStore(subscribe, areDevOverlaysEnabled, areDevOverlaysEnabled);
}
