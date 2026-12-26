import React from 'react';
import { useStore } from '../../engine/store';
import { useI18n } from '../../i18n';

/**
 * Covers the dungeon view while the party sleeps, like the "Zzz" screen of
 * the original game. The party bar on the right stays visible so all four
 * champions' bars can be watched recovering. The transparent right third
 * catches wake clicks before they can activate a HUD button.
 */
const SLEEP_STYLE = `
@keyframes dm-sleep-zzz {
  0%, 100% { transform: translateY(0) scale(1); opacity: 0.85; }
  50%      { transform: translateY(-10px) scale(1.04); opacity: 1; }
}
`;

export const SleepOverlay: React.FC = () => {
    const sleeping = useStore((state) => state.sleeping);
    const wakeUp = useStore((state) => state.wakeUp);
    const text = useI18n().gameRoot;

    if (!sleeping) return null;

    return (
        <div
            data-tutorial-zone="sleep-overlay"
            onPointerDown={() => wakeUp()}
            style={{
                position: 'fixed',
                left: 0,
                top: 0,
                width: '100%',
                boxSizing: 'border-box',
                paddingRight: '33vw',
                height: '100%',
                background: 'radial-gradient(ellipse at center, rgb(8, 6, 14), black 75%) left center / 67% 100% no-repeat',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 28,
                zIndex: 150,
                cursor: 'pointer',
                userSelect: 'none',
                fontFamily: '"Courier New", monospace',
            }}
        >
            <style>{SLEEP_STYLE}</style>
            <div
                style={{
                    fontSize: 'min(22vw, 190px)',
                    fontWeight: 'bold',
                    letterSpacing: '0.06em',
                    color: '#e0a830',
                    textShadow: '0 0 28px rgba(224, 168, 48, 0.35), 0 6px 18px rgba(0, 0, 0, 0.8)',
                    animation: 'dm-sleep-zzz 3.2s ease-in-out infinite',
                    lineHeight: 1,
                }}
            >
                Zzz
            </div>
            <div style={{ fontSize: 12, letterSpacing: 3, color: 'rgba(212, 184, 112, 0.6)', textTransform: 'uppercase' }}>
                {text.sleepWakeHint}
            </div>
        </div>
    );
};
