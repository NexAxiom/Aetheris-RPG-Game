import { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterMenu } from './components/CharacterMenu';
import { LoadingScreen } from './components/LoadingScreen';
import { OfflineIndicator } from './components/PWAInstall';
import { QuestMenu } from './components/QuestMenu';
import { SettingsMenu } from './components/SettingsMenu';
import { CircularMinimap, FullScreenWorldMap } from './components/WorldMapSystem';
import {
  AetherisEngineHandle,
  CharacterStatusSnapshot,
  SettingsSnapshot,
  UpgradeResult,
  createAetherisEngine,
} from './game/engine';
import { GameSettings, TalentKey } from './game/progression';
import { QuestId, QuestSnapshot, getQuestById } from './game/quests';

const DEFAULT_SNAPSHOT: CharacterStatusSnapshot = {
  gold: 0,
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  shards: { ember: false, tide: false, eclipse: false },
  bossesDefeated: 0,
  totalBossKills: 0,
  damageTaken: 0,
  comboDamages: [16, 21, 35],
  skillDamage: 46,
  skillCooldown: 4.2,
  weaponName: 'Aetheris Katana',
  weaponLevel: 1,
  weaponMaxLevel: 20,
  weaponAtkBonus: 0,
  talents: {
    normalAttackLevel: 1,
    skillAttackLevel: 1,
    healthLevel: 1,
  },
  storyCompleted: false,
};

const DEFAULT_SETTINGS_SNAPSHOT: SettingsSnapshot = {
  settings: {
    soundEnabled: true,
    cameraSensitivity: 1.0,
    cameraDistance: 5.6,
    autoSave: true,
  },
  lastSavedAt: 0,
  gold: 0,
  totalBossKills: 0,
  storyCompleted: false,
  timeOfDayPhase: 'Daylight',
  bossRespawnAt: {
    kurogane: null,
    mizuchi: null,
    vaelor: null,
  },
};

const DEFAULT_QUEST_SNAPSHOT: QuestSnapshot = {
  trackedQuestId: 'quest_kurogane',
  playerX: 0,
  playerZ: 6.5,
  completedCount: 0,
  claimableCount: 0,
  gold: 0,
  entries: {
    quest_kurogane: {
      id: 'quest_kurogane',
      status: 'active',
      objectiveDone: false,
      rewardClaimed: false,
      isTracked: true,
      distanceMeters: 88,
    },
    quest_mizuchi: {
      id: 'quest_mizuchi',
      status: 'locked',
      objectiveDone: false,
      rewardClaimed: false,
      isTracked: false,
      distanceMeters: 102,
    },
    quest_vaelor: {
      id: 'quest_vaelor',
      status: 'locked',
      objectiveDone: false,
      rewardClaimed: false,
      isTracked: false,
      distanceMeters: 100,
    },
  },
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AetherisEngineHandle | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [questOpen, setQuestOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [teleportFlash, setTeleportFlash] = useState(false);
  const [loadingVisible, setLoadingVisible] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(6);
  const [loadingStep, setLoadingStep] = useState('Preparing Aetheris…');
  const [bootError, setBootError] = useState<Error | null>(null);
  const [snapshot, setSnapshot] = useState<CharacterStatusSnapshot>(DEFAULT_SNAPSHOT);
  const [questSnapshot, setQuestSnapshot] = useState<QuestSnapshot>(DEFAULT_QUEST_SNAPSHOT);
  const [settingsSnapshot, setSettingsSnapshot] = useState<SettingsSnapshot>(DEFAULT_SETTINGS_SNAPSHOT);

  // Safely attempt native landscape rotation when opened as a standalone app or on first touch.
  // Keeping manifest orientation: 'any' prevents Xiaomi/HyperOS cold-start black screens.
  useEffect(() => {
    const tryLockLandscape = () => {
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          void orientation.lock('landscape').catch(() => {});
        }
      } catch {
        // Ignore on browsers that disallow orientation lock outside fullscreen.
      }
    };

    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches;

    if (isStandalone) {
      tryLockLandscape();
    }

    if (!isCoarsePointer && !isStandalone) return;

    const onFirstGesture = () => {
      tryLockLandscape();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('touchend', onFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchend', onFirstGesture);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let active = true;
    let disposed = false;
    let engineHandle: AetherisEngineHandle | null = null;
    let hideTimer: number | null = null;

    const onQuestChange = () => {
      if (engineRef.current) setQuestSnapshot(engineRef.current.getQuestSnapshot());
    };
    window.addEventListener('aetheris-quest-change', onQuestChange);

    const startEngine = async () => {
      setLoadingVisible(true);
      setLoadingProgress(8);
      setLoadingStep('Preparing Aetheris…');

      // Preload key art briefly so the loading screen paints crisply before WebGL init.
      await new Promise<void>((resolve) => {
        const img = new Image();
        const timeout = window.setTimeout(resolve, 450);
        img.onload = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        img.onerror = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        img.src = '/loading-art.jpg';
      });
      if (!active) return;

      try {
        const handle = await createAetherisEngine(canvas, {
          isCancelled: () => !active,
          onProgress: (percent, stepLabel) => {
            if (!active) return;
            setLoadingProgress(percent);
            setLoadingStep(stepLabel);
          },
        });

        if (!active || !handle) {
          handle?.dispose();
          return;
        }

        engineHandle = handle;
        engineRef.current = handle;
        setQuestSnapshot(handle.getQuestSnapshot());
        setLoadingProgress(100);
        setLoadingStep('Entering Aetheris…');

        hideTimer = window.setTimeout(() => {
          if (active) setLoadingVisible(false);
        }, 280);
      } catch (err) {
        if (active) {
          setBootError(err instanceof Error ? err : new Error('Failed to start Aetheris.'));
        }
      }
    };

    void startEngine();

    return () => {
      active = false;
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      window.removeEventListener('aetheris-quest-change', onQuestChange);
      if (engineHandle && !disposed) {
        disposed = true;
        engineRef.current = null;
        engineHandle.dispose();
      }
    };
  }, []);

  const canOpenOverlay = () => {
    if (document.body.classList.contains('boss-cutscene-active')) return false;
    if (document.body.classList.contains('samurai-ult-active')) return false;
    if (document.body.classList.contains('player-defeat-blur')) return false;
    const dialogue = document.getElementById('rpg-dialogue-box');
    if (dialogue?.classList.contains('visible')) return false;
    return true;
  };

  const openCharacterMenu = useCallback(() => {
    if (!canOpenOverlay()) return;
    const engine = engineRef.current;
    if (engine) {
      setSnapshot(engine.getCharacterSnapshot());
      engine.setMenuPaused(true);
    }
    setQuestOpen(false);
    setSettingsOpen(false);
    setMapOpen(false);
    setMenuOpen(true);
  }, []);

  const closeCharacterMenu = useCallback(() => {
    setMenuOpen(false);
    engineRef.current?.setMenuPaused(false);
  }, []);

  const openQuestMenu = useCallback(() => {
    if (!canOpenOverlay()) return;
    const engine = engineRef.current;
    if (engine) {
      setQuestSnapshot(engine.getQuestSnapshot());
      engine.setMenuPaused(true);
      engine.playMapSound('open');
    }
    setMenuOpen(false);
    setSettingsOpen(false);
    setMapOpen(false);
    setQuestOpen(true);
  }, []);

  const closeQuestMenu = useCallback(() => {
    setQuestOpen(false);
    const engine = engineRef.current;
    if (engine) {
      engine.playMapSound('close');
      engine.setMenuPaused(false);
    }
  }, []);

  const handleNavigateQuest = useCallback((questId: QuestId) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.navigateQuest(questId);
    setQuestSnapshot(engine.getQuestSnapshot());
  }, []);

  const handleCancelQuestNavigation = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.cancelQuestNavigation();
    setQuestSnapshot(engine.getQuestSnapshot());
  }, []);

  const handleClaimQuestReward = useCallback((questId: QuestId) => {
    const engine = engineRef.current;
    if (!engine) return;
    const res = engine.claimQuestReward(questId);
    setQuestSnapshot(res.snapshot);
    setSnapshot(engine.getCharacterSnapshot());
  }, []);

  const openSettingsMenu = useCallback(() => {
    if (!canOpenOverlay()) return;
    const engine = engineRef.current;
    if (engine) {
      setSettingsSnapshot(engine.getSettingsSnapshot());
      engine.setMenuPaused(true);
    }
    setMenuOpen(false);
    setQuestOpen(false);
    setMapOpen(false);
    setSettingsOpen(true);
  }, []);

  const closeSettingsMenu = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setMenuPaused(false);
  }, []);

  const openWorldMap = useCallback(() => {
    if (!canOpenOverlay()) return;
    const engine = engineRef.current;
    if (engine) {
      engine.setMenuPaused(true);
      engine.playMapSound('open');
    }
    setMenuOpen(false);
    setQuestOpen(false);
    setSettingsOpen(false);
    setMapOpen(true);
  }, []);

  const closeWorldMap = useCallback(() => {
    setMapOpen(false);
    const engine = engineRef.current;
    if (engine) {
      engine.playMapSound('close');
      engine.setMenuPaused(false);
    }
  }, []);

  const handleTeleportWaypoint = useCallback((waypointId: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    setMapOpen(false);
    engine.setMenuPaused(false);
    const ok = engine.teleportToWaypoint(waypointId);
    if (ok) {
      setTeleportFlash(true);
      window.setTimeout(() => setTeleportFlash(false), 480);
    }
  }, []);

  const handleUpgradeTalent = useCallback((talent: TalentKey): UpgradeResult => {
    const engine = engineRef.current;
    if (!engine) {
      return { ok: false, snapshot };
    }
    const result = engine.upgradeTalent(talent);
    setSnapshot(result.snapshot);
    return result;
  }, [snapshot]);

  const handleUpgradeWeapon = useCallback((): UpgradeResult => {
    const engine = engineRef.current;
    if (!engine) {
      return { ok: false, snapshot };
    }
    const result = engine.upgradeWeapon();
    setSnapshot(result.snapshot);
    return result;
  }, [snapshot]);

  const handleSaveNow = useCallback((): number => {
    const engine = engineRef.current;
    if (!engine) return 0;
    const savedAt = engine.saveProgressNow();
    setSettingsSnapshot(engine.getSettingsSnapshot());
    return savedAt;
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<GameSettings>) => {
    const engine = engineRef.current;
    if (!engine) return;
    setSettingsSnapshot(engine.updateSettings(patch));
  }, []);

  const handleRefreshSettings = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setSettingsSnapshot(engine.getSettingsSnapshot());
  }, []);

  const handleReturnToPlaza = useCallback(() => {
    engineRef.current?.returnToPlaza();
  }, []);

  const handleResetProgress = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.resetAllProgress();
    setSnapshot(engine.getCharacterSnapshot());
    setSettingsSnapshot(engine.getSettingsSnapshot());
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyC') {
        e.preventDefault();
        if (menuOpen) closeCharacterMenu();
        else openCharacterMenu();
      } else if (e.code === 'KeyQ') {
        e.preventDefault();
        if (questOpen) closeQuestMenu();
        else openQuestMenu();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        if (mapOpen) closeWorldMap();
        else openWorldMap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    menuOpen,
    questOpen,
    mapOpen,
    openCharacterMenu,
    closeCharacterMenu,
    openQuestMenu,
    closeQuestMenu,
    openWorldMap,
    closeWorldMap,
  ]);

  if (bootError) throw bootError;

  const trackedQuest = getQuestById(questSnapshot.trackedQuestId);
  const trackedDist = trackedQuest ? questSnapshot.entries[trackedQuest.id]?.distanceMeters ?? 0 : 0;

  return (
    <>
      <canvas id="game-canvas" ref={canvasRef} />
      <LoadingScreen visible={loadingVisible} progress={loadingProgress} stepLabel={loadingStep} />
      <OfflineIndicator />

      {/* Minimal Anime RPG HUD */}
      <div id="hud">
        {/* Top-Left: Genshin-Style Circular Minimap */}
        <CircularMinimap engineRef={engineRef} onOpenFullMap={openWorldMap} />

        {/* Top-Left (paired beside Minimap): Professional RPG Player Health Bar & Gold */}
        <div id="player-hp-wrap">
          <div id="player-hp-header">
            <div id="player-hp-identity">
              <svg
                className="player-hp-crest"
                viewBox="0 0 20 20"
                width="14"
                height="14"
                fill="none"
                aria-hidden="true"
              >
                <polygon
                  points="10,1.5 18.5,10 10,18.5 1.5,10"
                  stroke="#f6d57a"
                  strokeWidth="1.4"
                  fill="rgba(14, 24, 40, 0.9)"
                />
                <polygon points="10,4.6 13.6,10 10,15.4 6.4,10" fill="#7dd3fc" />
              </svg>
              <span id="player-hp-name">KAEL</span>
              <span className="player-hp-sep" aria-hidden="true">
                ·
              </span>
              <span className="player-hp-tag">HP</span>
            </div>
            <span id="player-hp-text" className="tabular-nums">
              100 / 100
            </span>
          </div>
          <div id="player-hp-frame">
            <span className="player-hp-ornament left" aria-hidden="true" />
            <div id="player-hp-bar-bg">
              <div id="player-hp-delay" />
              <div id="player-hp-fill" />
              <div id="player-hp-sheen" aria-hidden="true" />
              <div id="player-hp-ticks" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
            <span className="player-hp-ornament right" aria-hidden="true" />
          </div>
        </div>

        <div id="gold-hud-row">
          <div id="gold-hud-wrap" aria-label="Gold Coins">
            <svg className="gold-coin-svg hud" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9.2" fill="#eab308" stroke="#fef08a" strokeWidth="1.6" />
              <circle cx="12" cy="12" r="5.6" stroke="#a16207" strokeWidth="1.4" />
              <path d="M12 8.4v7.2M9.8 12h4.4" stroke="#fef9c3" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            <span id="gold-hud-value" className="tabular-nums">
              0
            </span>
          </div>
          <div id="gold-gain-feed" aria-live="polite" />
        </div>

        {/* Active Quest Navigation Tracker (Top-Left, compact Genshin style) */}
        {trackedQuest && (
          <div id="quest-tracker-hud">
            <button
              type="button"
              className="quest-tracker-main"
              onClick={openQuestMenu}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label={`Open quest: ${trackedQuest.title}`}
            >
              <span className="quest-tracker-diamond" aria-hidden="true">
                <svg viewBox="0 0 18 18" width="13" height="13" fill="none">
                  <path d="M9 1.6L15.4 9L9 16.4L2.6 9Z" fill="#fde047" stroke="#78350f" strokeWidth="1.2" />
                </svg>
              </span>
              <span className="quest-tracker-copy">
                <span className="quest-tracker-title">{trackedQuest.shortTitle}</span>
                <span className="quest-tracker-sub">
                  <span>{trackedQuest.locationName}</span>
                  <span aria-hidden="true">·</span>
                  <span id="quest-tracker-dist" className="tabular-nums">
                    {trackedDist}m
                  </span>
                </span>
              </span>
            </button>
            <button
              type="button"
              className="quest-tracker-cancel"
              onClick={(e) => {
                e.stopPropagation();
                handleCancelQuestNavigation();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="Cancel quest navigation"
              title="Cancel Navigation"
            >
              ×
            </button>
          </div>
        )}

        {/* Screen-Space Projected Golden Waypoint Diamond for Active Quest */}
        <div id="quest-nav-marker" aria-hidden="true">
          <div id="quest-nav-arrow" />
          <div className="quest-nav-diamond">
            <span className="quest-nav-diamond-core" />
          </div>
          <span id="quest-nav-dist" className="tabular-nums">
            0m
          </span>
        </div>

        {/* Top-Center: Compact Professional RPG Boss Health Bar */}
        <div id="boss-hud" className="theme-crimson" aria-live="polite">
          <div id="boss-header">
            <div id="boss-identity">
              <span id="boss-title">KUROGANE</span>
              <span id="boss-epithet">Shrine Warden</span>
            </div>
            <div id="boss-meta">
              <span id="boss-phase-badge">Phase I</span>
              <span id="boss-meta-sep" aria-hidden="true">
                ·
              </span>
              <span id="boss-hp-value" className="tabular-nums">
                500 / 500
              </span>
            </div>
          </div>
          <div id="boss-hp-frame">
            <span className="boss-ornament left" aria-hidden="true" />
            <div id="boss-hp-bg">
              <div id="boss-hp-delay" />
              <div id="boss-hp-fill" />
              <div id="boss-hp-sheen" aria-hidden="true" />
              <div id="boss-hp-ticks" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            </div>
            <span className="boss-ornament right" aria-hidden="true" />
          </div>
        </div>

        {/* World-Projected Overhead Shield Health Bar (anchored right above Vaelor's shield dome) */}
        <div id="vaelor-shield-hud" aria-live="polite">
          <div className="shield-hud-header">
            <span id="vaelor-shield-label">ECLIPSE SHIELD</span>
            <span id="vaelor-shield-stage">I / III</span>
          </div>
          <div className="shield-hud-track">
            <div id="vaelor-shield-fill" />
            <div className="shield-hud-sheen" aria-hidden="true" />
          </div>
          <div className="shield-hud-footer">
            <span id="vaelor-shield-hint">BREAK SHIELD</span>
            <span id="vaelor-shield-value" className="tabular-nums">
              220 / 220
            </span>
          </div>
        </div>

        {/* Top-Right: Quests, Character Menu, Settings & Utility Buttons */}
        <div id="top-right">
          <button
            id="quest-menu-btn"
            type="button"
            className={`char-hud-btn quest-hud-btn ${questSnapshot.claimableCount > 0 ? 'has-claim' : ''}`}
            onClick={openQuestMenu}
            aria-label="Open Quests"
            title="Quests (Q)"
          >
            <svg
              className="char-hud-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3L19.5 12L12 21L4.5 12Z" />
              <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
            </svg>
            <span className="char-hud-label">Quests</span>
            {questSnapshot.claimableCount > 0 && (
              <span className="quest-hud-claim-badge" aria-label="Reward ready">
                !
              </span>
            )}
          </button>
          <button
            id="character-menu-btn"
            type="button"
            className="char-hud-btn"
            onClick={openCharacterMenu}
            aria-label="Open Character Menu"
            title="Character Menu (C)"
          >
            <svg
              className="char-hud-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              aria-hidden="true"
            >
              <circle cx="12" cy="8" r="3.8" />
              <path d="M5.2 19.6c0-3.5 3-6.1 6.8-6.1s6.8 2.6 6.8 6.1" strokeLinecap="round" />
            </svg>
            <span className="char-hud-label">Character</span>
          </button>
          <button
            id="settings-menu-btn"
            type="button"
            className="icon-circle-btn settings-hud-btn"
            onClick={openSettingsMenu}
            aria-label="Open Settings Menu"
            title="Settings & Save"
          >
            <svg
              className="settings-hud-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3.2" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 .92-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51.92H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          <button id="sound-toggle" className="icon-circle-btn" aria-label="Toggle Music">
            🔊
          </button>
        </div>

        {/* Bottom-Center: Stamina Bar */}
        <div id="stamina-container">
          <div id="stamina-fill" />
        </div>
      </div>

      {/* Floating Anime Damage Numbers */}
      <div id="damage-layer" />

      {/* Full-Screen Cinematic Blurred Defeat Overlay */}
      <div
        id="defeat-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="defeat-title"
        aria-describedby="defeat-sub"
      >
        <div id="defeat-ambient-glow" aria-hidden="true" />
        <div id="defeat-content">
          <div id="defeat-kicker">THE AETHER FADES</div>
          <div id="defeat-line-top" className="defeat-hairline" aria-hidden="true" />
          <h2 id="defeat-title">FALLEN</h2>
          <div id="defeat-line-bottom" className="defeat-hairline" aria-hidden="true" />
          <p id="defeat-sub">Claimed by the Shattered Valley</p>
          <div id="defeat-actions">
            <button id="respawn-btn" type="button">
              <span className="respawn-btn-sheen" aria-hidden="true" />
              <svg
                className="respawn-btn-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2.75 15.2 9.2 21.25 12 15.2 14.8 12 21.25 8.8 14.8 2.75 12 8.8 9.2Z" />
              </svg>
              <span className="respawn-btn-label">Respawn at Plaza</span>
            </button>
            <div id="defeat-hint">Press Space or Enter to rise again</div>
          </div>
        </div>
      </div>

      {/* Boss Defeated Banner */}
      <div id="victory-banner" className="theme-crimson" role="status" aria-live="polite">
        <div id="victory-kicker">GUARDIAN VANQUISHED</div>
        <div id="victory-title">KUROGANE DEFEATED</div>
        <div id="victory-rule" aria-hidden="true">
          <span className="victory-rule-gem" />
        </div>
        <div id="victory-sub">Shrine Warden · Blade of the Fallen Torii</div>
      </div>

      {/* Live 5-Minute Boss Respawn Countdown Indicator (near defeated arena) */}
      <div id="boss-respawn-banner" aria-live="polite" />

      {/* Village Shrine & NPC Interactive Action Prompt */}
      <button id="interact-prompt-btn" type="button" aria-label="Interact">
        <span id="interact-prompt-key">F</span>
        <span id="interact-prompt-label">Talk to Elder Mira</span>
      </button>

      {/* Seal Notice / Unlock Toast */}
      <div id="seal-toast" />

      {/* Cinematic Boss Intro & Opening Cutscene Letterbox Bars */}
      <div id="cutscene-bar-top" className="cutscene-bar" />
      <div id="cutscene-bar-bottom" className="cutscene-bar" />
      <div id="boss-intro-card" className="theme-crimson">
        <div id="intro-boss-tag">SHRINE WARDEN</div>
        <div id="intro-boss-name">KUROGANE</div>
        <div id="intro-boss-divider" />
        <div id="intro-boss-epithet">Blade of the Fallen Torii</div>
      </div>

      {/* Opening Awakening & Village NPC RPG Dialogue Overlay */}
      <div id="rpg-dialogue-box" role="dialog" aria-live="polite" aria-label="Story dialogue">
        <div id="rpg-speaker-row">
          <span id="rpg-speaker-name">Kael</span>
          <span id="rpg-speaker-sep" aria-hidden="true">
            ·
          </span>
          <span id="rpg-speaker-role">Aether Wanderer</span>
        </div>
        <div id="rpg-speaker-line" />
        <div id="rpg-dialogue-text" />
        <div id="rpg-dialogue-hint">Tap or press F to continue · Esc to close</div>
        <div id="rpg-dialogue-progress-track">
          <div id="rpg-dialogue-progress-fill" />
        </div>
      </div>

      <button id="cutscene-skip-btn" aria-label="Skip Cutscene">
        Skip ⏭
      </button>

      {/* Subtle Anime Edge Focus Vignette & Floating Tag for Perfect Dodge */}
      <div id="perfect-dodge-vignette" aria-hidden="true" />
      <div id="perfect-dodge-flash" aria-hidden="true">
        <span id="perfect-dodge-kicker">AETHER FOCUS</span>
        <span id="perfect-dodge-label">PERFECT DODGE</span>
      </div>

      {/* Luminous Aether Warp Flash on Waypoint Teleport */}
      <div id="teleport-flash" className={teleportFlash ? 'active' : ''} aria-hidden="true" />

      {/* Interactive Slow-Mo Counter Ring for 3-Samurai Cinematic Squad Combo */}
      <div
        id="samurai-ult-prompt"
        role="button"
        tabIndex={0}
        aria-label="Counter Incoming Samurai Strike"
      >
        <div id="samurai-ult-sub">STRIKE 1 / 3</div>
        <div className="samurai-ult-ring-wrap">
          <svg className="samurai-ult-svg" viewBox="0 0 80 80" aria-hidden="true">
            <circle className="samurai-ult-track" cx="40" cy="40" r="34" />
            <circle
              id="samurai-ult-ring"
              className="samurai-ult-progress"
              cx="40"
              cy="40"
              r="34"
            />
          </svg>
          <div className="samurai-ult-core">
            <svg
              className="samurai-ult-blade-icon"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 20l6-6m10-10l-9 9m-2-2l4 4" />
              <path d="M20 20l-6-6M4 4l9 9m2-2l-4 4" />
            </svg>
            <span id="samurai-ult-label">COUNTER</span>
          </div>
        </div>
        <div className="samurai-ult-hint">TAP / J / SPACE</div>
      </div>

      {/* Left: Virtual Joystick */}
      <div id="joystick-zone">
        <div id="joystick-base">
          <div id="joystick-knob" />
        </div>
      </div>

      {/* Right: Ergonomic Combat Cluster */}
      <div id="combat-cluster">
        <div id="btn-lock" className="action-btn" title="Lock-On Target (Tab / R)">
          <svg className="btn-svg-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="6.5" />
            <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
          </svg>
          <span className="btn-text">LOCK</span>
        </div>
        <div id="btn-jump" className="action-btn">
          <span className="btn-icon">▲</span>
          <span className="btn-text">JUMP</span>
        </div>
        <div id="btn-skill" className="action-btn">
          <div id="skill-cd-overlay" className="cooldown-overlay" />
          <span id="skill-cd-text" className="cd-text" />
          <span className="btn-icon">🌊</span>
          <span className="btn-text">SKILL</span>
        </div>
        <div id="btn-dash" className="action-btn">
          <div id="dash-cd-overlay" className="cooldown-overlay" />
          <span className="btn-icon">⚡</span>
          <span className="btn-text">DASH</span>
        </div>
        <div id="btn-attack" className="action-btn">
          <span className="btn-icon">⚔️</span>
          <span id="attack-btn-text" className="btn-text">ATTACK</span>
        </div>
      </div>

      {/* Interactive 3D Character, Talents & Weapon Menu */}
      <CharacterMenu
        open={menuOpen}
        snapshot={snapshot}
        onUpgradeTalent={handleUpgradeTalent}
        onUpgradeWeapon={handleUpgradeWeapon}
        onClose={closeCharacterMenu}
      />

      {/* Settings, Save Progress & Boss Respawn Menu */}
      <SettingsMenu
        open={settingsOpen}
        snapshot={settingsSnapshot}
        onSaveNow={handleSaveNow}
        onUpdateSettings={handleUpdateSettings}
        onReturnToPlaza={handleReturnToPlaza}
        onResetProgress={handleResetProgress}
        onRefreshSnapshot={handleRefreshSettings}
        onClose={closeSettingsMenu}
      />
      {/* Genshin-Style Main Story Quest Menu */}
      <QuestMenu
        open={questOpen}
        snapshot={questSnapshot}
        onNavigate={handleNavigateQuest}
        onCancelNavigation={handleCancelQuestNavigation}
        onClaimReward={handleClaimQuestReward}
        onClose={closeQuestMenu}
      />

      {/* Full-Screen Interactive Genshin-Style World Map & Crystal Teleportation */}
      <FullScreenWorldMap
        open={mapOpen}
        engineRef={engineRef}
        onClose={closeWorldMap}
        onTeleport={handleTeleportWaypoint}
      />
    </>
  );
}
