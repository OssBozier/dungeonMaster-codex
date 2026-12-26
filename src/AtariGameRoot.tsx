import { useLayoutEffect } from 'react';
import GameRoot from './GameRoot';
import { useStore } from './engine/gameplayStore';
import { createAtariFrameDriver } from './engine/atariStClock';
import { KEYPAD_ACTIONS, keypadBinding } from './engine/options';
import { movementBlocked } from './components/UI/movementTap';
import { ALTERNATE_ENDING_WELCOME_MESSAGE, ALTERNATE_ENDING_WELCOME_TEXT_KEY } from './engine/systems/alternateEndingRuntime';

// Keep the clock adapter at the browser boundary. Engine replays and tests
// can still request one exact sleep tick, independent of a render frame.
const { tickGameplayFrame } = useStore.getState();
const tickAtariFrame = createAtariFrameDriver(useStore.getState, tickGameplayFrame);
useStore.setState({ tickGameplayFrame: tickAtariFrame });

function consume(event: Event) {
    event.preventDefault();
    event.stopImmediatePropagation();
}

function installControls() {
    const held = new Map<string, string>();
    const suppress = new Set<string>();
    const release = () => { held.clear(); suppress.clear(); };

    function keyboard(event: KeyboardEvent) {
        const { key, code, repeat } = event;
        const down = event.type === 'keydown';
        const state = useStore.getState();
        if (!down || !repeat) suppress.delete(code);
        if (down && (state.sleeping || suppress.has(code)) && !state.tutorialOverlayActive) {
            consume(event);
            if (!repeat) {
                suppress.add(code);
                if (key === 'Escape') state.togglePause();
                else if (key === 'Enter' && !state.paused) state.wakeUp();
            }
            return;
        }

        if (!Object.hasOwn(KEYPAD_ACTIONS, code)) return;
        let translated = held.get(code);
        if (down && !translated) {
            if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
            if (event.target instanceof HTMLElement &&
                (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return;
            if (!state.optionsModalOpen && movementBlocked(state)) return;
            // Rebinding must record the physical keypad code, never the top-row digit.
            translated = state.optionsModalOpen ? code : keypadBinding(code, state.gameOptions.keybindings);
            if (translated) held.set(code, translated);
        }
        if (!translated) return;
        if (!down) held.delete(code);
        consume(event);
        // The HUD handles key names, including repeat, buffered taps, and keyup.
        // Forward the same name on release even if Num Lock changes mid-press.
        window.dispatchEvent(new KeyboardEvent(event.type, { key: translated, repeat, cancelable: true }));
    }

    function pointer(event: PointerEvent) {
        const state = useStore.getState();
        if (state.optionsModalOpen || state.tutorialOverlayActive) return;
        if (state.paused) {
            consume(event);
            if (event.button === 0 || event.button === 2) state.togglePause();
        } else if (state.sleeping) {
            consume(event);
            // The sleep overlay uses the left 67% for the view and the rest for the HUD.
            if ((event.button === 0 || event.button === 2) && event.clientX < window.innerWidth * 0.67) {
                state.wakeUp();
            }
        }
    }

    window.addEventListener('keydown', keyboard, true);
    window.addEventListener('keyup', keyboard, true);
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('blur', release);
    return () => {
        window.removeEventListener('keydown', keyboard, true);
        window.removeEventListener('keyup', keyboard, true);
        window.removeEventListener('pointerdown', pointer, true);
        window.removeEventListener('blur', release);
    };
}

// The ordinary HUD is hidden during fusion. Keep the Grey Lord's four
// messages readable through the entire page, even after a spell result fades.
function ClosingMessage() {
    const message = useStore(state => {
        if (state.gamePhase === 'endgame' && state.endgameSequence) {
            const { messages, shownMessageCount } = state.endgameSequence;
            return messages[shownMessageCount - 1];
        }
        if (state.gamePhase === 'exploration' && state.level === 0 &&
            (state.position[0] === 4 || state.position[0] === 3) && state.position[1] === 1 &&
            state.visibleTexts.has(ALTERNATE_ENDING_WELCOME_TEXT_KEY)) {
            return ALTERNATE_ENDING_WELCOME_MESSAGE;
        }
    });
    if (!message) return null;
    return (
        <div role="status" style={{
            position: 'fixed', pointerEvents: 'none', zIndex: 210, left: '50%', bottom: '5%',
            transform: 'translateX(-50%)', width: 'min(88vw, 38em)', boxSizing: 'border-box',
            font: 'bold clamp(14px, 1.6vw, 22px)/1.5 monospace', textAlign: 'center',
            background: 'rgba(8, 6, 4, 0.94)', color: '#f2e2b1', border: '1px solid #99805b',
            padding: '0.85em 1.15em', borderRadius: 8,
        }}>
            {message}
        </div>
    );
}

export default function AtariGameRoot() {
    useLayoutEffect(installControls, []);
    return <><GameRoot /><ClosingMessage /></>;
}
