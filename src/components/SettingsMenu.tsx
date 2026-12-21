import { useEffect, useState } from 'react';
import { BossId } from '../game/bosses';
import { SettingsSnapshot } from '../game/engine';
import { GameSettings, formatCountdown } from '../game/progression';
import { PWAInstallButton } from './PWAInstall';

interface SettingsMenuProps {
  open: boolean;
  snapshot: SettingsSnapshot;
  onSaveNow: () => number;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onReturnToPlaza: () => void;
  onResetProgress: () => void;
  onRefreshSnapshot: () => void;
  onClose: () => void;
}

const BOSS_LABELS: { id: BossId; name: string; arena: string }[] = [
  { id: 'kurogane', name: 'Kurogane', arena: 'Crimson Shrine' },
  { id: 'mizuchi', name: 'Mizuchi', arena: 'Water Sanctum' },
  { id: 'vaelor', name: 'Vaelor', arena: 'Eclipse Peak' },
];

function formatSavedTime(ts: number): string {
  if (!ts) return 'Not saved yet';
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'Saved';
  }
}

export function SettingsMenu({
  open,
  snapshot,
  onSaveNow,
  onUpdateSettings,
  onReturnToPlaza,
  onResetProgress,
  onRefreshSnapshot,
  onClose,
}: SettingsMenuProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setSaveNotice(null);
      setConfirmReset(false);
      return;
    }
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
      onRefreshSnapshot();
    }, 1000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, onRefreshSnapshot]);

  useEffect(() => {
    if (!saveNotice) return;
    const id = window.setTimeout(() => setSaveNotice(null), 2600);
    return () => window.clearTimeout(id);
  }, [saveNotice]);

  if (!open) return null;

  const handleManualSave = () => {
    const savedAt = onSaveNow();
    setSaveNotice(`Progress saved at ${formatSavedTime(savedAt)}`);
  };

  return (
    <div
      id="settings-menu-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="settings-shell">
        <header className="char-menu-header">
          <div className="char-menu-brand">
            <span className="char-menu-title">Settings</span>
            <span className="char-menu-sep" aria-hidden="true">
              ·
            </span>
            <span className="char-menu-subtitle">Progress, Guardians & Controls</span>
          </div>

          <button
            type="button"
            className="char-menu-close-btn"
            onClick={onClose}
            aria-label="Close Settings Menu"
          >
            <span>Close</span>
            <span className="char-menu-close-x" aria-hidden="true">
              ✕
            </span>
          </button>
        </header>

        <div className="settings-body">
          {/* Left Column: Save Data & Boss Respawn Timers */}
          <section className="settings-col">
            <div className="char-section-heading">Progress & Save Data</div>
            <div className="char-stat-list compact">
              <div className="char-stat-row">
                <span className="char-stat-label">Last Saved</span>
                <span className="char-stat-value tabular-nums">{formatSavedTime(snapshot.lastSavedAt)}</span>
              </div>
              <div className="char-stat-row">
                <span className="char-stat-label">Gold Balance</span>
                <span className="char-stat-value tabular-nums char-gold-text">
                  {snapshot.gold.toLocaleString()} Gold
                </span>
              </div>
              <div className="char-stat-row">
                <span className="char-stat-label">Guardians Defeated</span>
                <span className="char-stat-value tabular-nums">{snapshot.totalBossKills}</span>
              </div>
              <div className="char-stat-row">
                <span className="char-stat-label">World State</span>
                <span className="char-stat-value">
                  {snapshot.storyCompleted ? 'Restored · Free Roam' : 'Shattered Valley'}
                </span>
              </div>
            </div>

            <div className="settings-save-actions">
              <button type="button" className="char-upgrade-btn" onClick={handleManualSave}>
                Save Progress Now
              </button>
              {saveNotice && <div className="char-upgrade-notice success">{saveNotice}</div>}
            </div>

            <div className="settings-divider" />

            <div className="char-section-heading">Guardian Respawn Timers</div>
            <div className="char-stat-list compact">
              {BOSS_LABELS.map((b) => {
                const respawnAt = snapshot.bossRespawnAt[b.id];
                const remaining = respawnAt !== null ? respawnAt - nowMs : 0;
                const isCooling = respawnAt !== null && remaining > 0;
                return (
                  <div key={b.id} className="char-stat-row">
                    <div>
                      <div className="settings-boss-name">{b.name}</div>
                      <div className="settings-boss-arena">{b.arena}</div>
                    </div>
                    <span
                      className={`char-stat-value tabular-nums ${
                        isCooling ? 'settings-respawn-wait' : 'settings-respawn-ready'
                      }`}
                    >
                      {isCooling ? `Respawns ${formatCountdown(remaining)}` : 'Ready in Arena'}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right Column: Audio, World & Utility Controls */}
          <section className="settings-col">
            <div className="char-section-heading">Preferences & Controls</div>

            <div className="settings-control-list">
              <div className="settings-row">
                <div>
                  <div className="settings-row-title">Auto-Save Progress</div>
                  <div className="settings-row-sub">Saves automatically after upgrades, fights & travel</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={snapshot.settings.autoSave}
                  className={`settings-toggle-btn ${snapshot.settings.autoSave ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ autoSave: !snapshot.settings.autoSave })}
                >
                  {snapshot.settings.autoSave ? 'On' : 'Off'}
                </button>
              </div>

              <div className="settings-row">
                <div>
                  <div className="settings-row-title">Background Music</div>
                  <div className="settings-row-sub">Explore &amp; battle music (SFX &amp; night stay on)</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={snapshot.settings.soundEnabled}
                  className={`settings-toggle-btn ${snapshot.settings.soundEnabled ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ soundEnabled: !snapshot.settings.soundEnabled })}
                >
                  {snapshot.settings.soundEnabled ? 'On' : 'Muted'}
                </button>
              </div>

              <div className="settings-row">
                <div>
                  <div className="settings-row-title">Valley Cycle</div>
                  <div className="settings-row-sub">Day, sunset & night flow naturally over time</div>
                </div>
                <span className="settings-phase-label">{snapshot.timeOfDayPhase}</span>
              </div>

              <div className="settings-slider-block">
                <div className="settings-slider-top">
                  <span className="settings-row-title">Camera Sensitivity</span>
                  <span className="settings-slider-val tabular-nums">
                    {snapshot.settings.cameraSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={snapshot.settings.cameraSensitivity}
                  onChange={(e) => onUpdateSettings({ cameraSensitivity: Number(e.target.value) })}
                  className="settings-range"
                  aria-label="Camera Sensitivity"
                />
              </div>

              <div className="settings-slider-block">
                <div className="settings-slider-top">
                  <span className="settings-row-title">Camera Distance</span>
                  <span className="settings-slider-val tabular-nums">
                    {snapshot.settings.cameraDistance.toFixed(1)}m
                  </span>
                </div>
                <input
                  type="range"
                  min={3.8}
                  max={9.5}
                  step={0.2}
                  value={snapshot.settings.cameraDistance}
                  onChange={(e) => onUpdateSettings({ cameraDistance: Number(e.target.value) })}
                  className="settings-range"
                  aria-label="Camera Distance"
                />
              </div>
            </div>

            <div className="settings-divider" />

            <div className="char-section-heading">World Actions</div>
            <div className="settings-utility-actions">
              <PWAInstallButton variant="settings" />
              <button
                type="button"
                className="settings-secondary-btn"
                onClick={() => {
                  onReturnToPlaza();
                  onClose();
                }}
              >
                Return to Central Plaza
              </button>

              {!confirmReset ? (
                <button
                  type="button"
                  className="settings-danger-btn"
                  onClick={() => setConfirmReset(true)}
                >
                  Reset Saved Progress
                </button>
              ) : (
                <div className="settings-confirm-box">
                  <div className="settings-confirm-text">
                    Erase Gold, weapon/talent upgrades, and story progress?
                  </div>
                  <div className="settings-confirm-row">
                    <button
                      type="button"
                      className="settings-secondary-btn"
                      onClick={() => setConfirmReset(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="settings-danger-btn solid"
                      onClick={() => {
                        setConfirmReset(false);
                        onResetProgress();
                        onClose();
                      }}
                    >
                      Confirm Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
