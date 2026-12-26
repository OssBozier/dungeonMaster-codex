import type { GameOptions, KeyBindings } from './runtimeTypes';

export const DEFAULT_KEYBINDINGS: KeyBindings = {
    moveForward: ['ArrowUp', 'w'],
    moveBackward: ['ArrowDown', 's'],
    turnLeft: ['Insert', 'a'],
    turnRight: ['Home', 'd'],
    strafeLeft: ['ArrowLeft', 'q'],
    strafeRight: ['ArrowRight', 'e'],
};

// Match the physical ST directions even with Num Lock off.
export const KEYPAD_ACTIONS: Readonly<Record<string, keyof KeyBindings>> = {
    Numpad4: 'turnLeft', Numpad5: 'moveForward', Numpad6: 'turnRight',
    Numpad1: 'strafeLeft', Numpad2: 'moveBackward', Numpad3: 'strafeRight',
};

export function keypadBinding(code: string, bindings: Partial<KeyBindings>): string | undefined {
    if (!Object.hasOwn(KEYPAD_ACTIONS, code)) return undefined;
    const assigned = Object.values(bindings).flat();
    if (assigned.includes(code)) return code;
    if (assigned.includes(code.slice(-1))) return code.slice(-1);
    return bindings[KEYPAD_ACTIONS[code]]?.[0];
}

// Only upgrade saves with the complete, unmodified older layout.
const oldDefaults: KeyBindings = {
    moveForward: ['ArrowUp', 'w'], moveBackward: ['ArrowDown', 's'],
    turnLeft: ['ArrowLeft', 'a'], turnRight: ['ArrowRight', 'd'],
    strafeLeft: ['q'], strafeRight: ['e'],
};

function hasLegacyDefaults(bindings: KeyBindings | undefined): boolean {
    return (Object.keys(oldDefaults) as (keyof KeyBindings)[]).every(action => {
        const keys = bindings?.[action];
        return keys?.length === oldDefaults[action].length && keys.every((key, i) => key === oldDefaults[action][i]);
    });
}

export const DEFAULT_GAME_OPTIONS: GameOptions = {
    keybindings: DEFAULT_KEYBINDINGS,
    showMinimap: false,
};

export function normalizeGameOptions(
    input: Partial<GameOptions> | undefined,
): GameOptions {
    return {
        ...DEFAULT_GAME_OPTIONS,
        ...input,
        keybindings: {
            ...DEFAULT_KEYBINDINGS,
            ...(hasLegacyDefaults(input?.keybindings) ? {} : input?.keybindings),
        },
        showMinimap: input?.showMinimap ?? DEFAULT_GAME_OPTIONS.showMinimap,
    };
}

export function normalizeBindingKey(key: string): string {
    return key.length === 1 ? key.toLowerCase() : key;
}

export function matchesKeybinding(binding: string[], key: string): boolean {
    const normalized = normalizeBindingKey(key);
    return binding.some((candidate) => normalizeBindingKey(candidate) === normalized);
}

export function formatKeybinding(binding: string[]): string {
    return binding
        .map((key) => {
            if (/^Numpad[0-9]$/.test(key)) return 'Num ' + key.slice(-1);
            switch (normalizeBindingKey(key)) {
                case 'ArrowUp': return '↑';
                case 'ArrowDown': return '↓';
                case 'ArrowLeft': return '←';
                case 'ArrowRight': return '→';
                default: return key.toUpperCase();
            }
        })
        .join(' / ');
}
