import { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterMenu } from './components/CharacterMenu';
import {
  AetherisEngineHandle,
  CharacterStatusSnapshot,
  createAetherisEngine,
} from './game/engine';

const DEFAULT_SNAPSHOT: CharacterStatusSnapshot = {
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  shards: { ember: false, tide: false, eclipse: false },
  bossesDefeated: 0,
  damageTaken: 0,
  comboDamages: [20, 26, 42],
  skillDamage: 52,
  skillCooldown: 4.5,
  weaponName: 'Aetheris Katana',
  weaponLevel: 1,
  weaponMaxLevel: 20,
  talents: {
    normalAttackLevel: 1,
    skillAttackLevel: 1,
    healthLevel: 1,
  },
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AetherisEngineHandle | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<CharacterStatusSnapshot>(DEFAULT_SNAPSHOT);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handle = createAetherisEngine(canvas);
    engineRef.current = handle;
    return () => {
      engineRef.current = null;
      handle.dispose();
    };
  }, []);

  const openCharacterMenu = useCallback(() => {
    if (document.body.classList.contains('boss-cutscene-active')) return;
    const dialogue = document.getElementById('rpg-dialogue-box');
    if (dialogue?.classList.contains('visible')) return;
    const engine = engineRef.current;
    if (engine) {
      setSnapshot(engine.getCharacterSnapshot());
      engine.setMenuPaused(true);
    }
    setMenuOpen(true);
  }, []);

  const closeCharacterMenu = useCallback(() => {
    setMenuOpen(false);
    engineRef.current?.setMenuPaused(false);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.code !== 'KeyC') return;
      if (menuOpen) {
        e.preventDefault();
        closeCharacterMenu();
      } else {
        e.preventDefault();
        openCharacterMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen, openCharacterMenu, closeCharacterMenu]);

  return (
    <>
      <canvas id="game-canvas" ref={canvasRef} />

      {/* Minimal Anime RPG HUD */}
      <div id="hud">
        {/* Top-Left (Offset Right): Player Health Bar */}
        <div id="player-hp-wrap">
          <div id="player-hp-header">
            <span>HP</span>
            <span id="player-hp-text">100 / 100</span>
          </div>
          <div id="player-hp-bar-bg">
            <div id="player-hp-delay" />
            <div id="player-hp-fill" />
          </div>
        </div>

        {/* Top-Center: Minimalist 3-Shard Story Tracker */}
        <div id="shard-tracker" aria-label="Elemental Shards Reclaimed">
          <div id="shard-ember" className="shard-diamond ember" title="Ember Shard (Kurogane)" />
          <div id="shard-tide" className="shard-diamond tide" title="Tide Shard (Mizuchi)" />
          <div id="shard-eclipse" className="shard-diamond eclipse" title="Eclipse Shard (Vaelor)" />
        </div>

        {/* Top-Center: Dynamic Boss Health Bar */}
        <div id="boss-hud" className="theme-crimson">
          <div id="boss-header">
            <span id="boss-title">KUROGANE · SHRINE WARDEN</span>
            <span id="boss-phase-badge">PHASE I</span>
          </div>
          <div id="boss-hp-bg">
            <div id="boss-hp-delay" />
            <div id="boss-hp-fill" />
          </div>
        </div>

        {/* Top-Right: Character Menu + Clean Circular Utility Buttons */}
        <div id="top-right">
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
          <button id="sound-toggle" className="icon-circle-btn" aria-label="Toggle Sound">
            🔊
          </button>
          <button id="time-toggle" className="icon-circle-btn" aria-label="Toggle Daytime or Sunset">
            ☀️
          </button>
        </div>

        {/* Bottom-Center: Stamina Bar */}
        <div id="stamina-container">
          <div id="stamina-fill" />
        </div>
      </div>

      {/* Floating Anime Damage Numbers */}
      <div id="damage-layer" />

      {/* Defeated Overlay */}
      <div id="defeat-overlay">
        <div id="defeat-title">DEFEATED</div>
        <button id="respawn-btn" className="overlay-btn">
          Respawn at Plaza
        </button>
      </div>

      {/* Boss Defeated Banner */}
      <div id="victory-banner">
        <div id="victory-title">BOSS DEFEATED</div>
        <div id="victory-sub">KUROGANE · SHRINE WARDEN</div>
      </div>

      {/* Rematch Prompt Button */}
      <button id="rematch-btn">⚔️ Challenge Boss Again</button>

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
          <span id="rpg-speaker-sep" aria-hidden="true">·</span>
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

      {/* Grand Ending Card & Credits Overlay */}
      <div id="ending-overlay">
        <div id="ending-card">
          <div id="ending-heading">AETHERIS RESTORED</div>
          <div id="ending-quote">The three shards are whole once more. Light returns to the valley.</div>
          <div id="ending-stats">
            <div className="stat-box">
              <div className="stat-label">Clear Time</div>
              <div id="stat-time" className="stat-val">
                00:00
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Bosses Defeated</div>
              <div id="stat-bosses" className="stat-val">
                3 / 3
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Damage Taken</div>
              <div id="stat-damage" className="stat-val">
                0
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Rank</div>
              <div id="stat-rank" className="stat-val rank-s">
                S
              </div>
            </div>
          </div>
          <div id="ending-credit">✦ A World Created by Piyush ✦</div>
          <div id="ending-actions">
            <button id="btn-continue-explore" className="overlay-btn">
              Continue Exploring
            </button>
            <button id="btn-play-again" className="overlay-btn secondary">
              Play Again
            </button>
          </div>
        </div>
      </div>

      {/* Left: Virtual Joystick */}
      <div id="joystick-zone">
        <div id="joystick-base">
          <div id="joystick-knob" />
        </div>
      </div>

      {/* Right: Ergonomic Combat Cluster */}
      <div id="combat-cluster">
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
          <span className="btn-text">ATTACK</span>
        </div>
      </div>

      {/* Interactive 3D Character, Talents & Weapon Menu */}
      <CharacterMenu open={menuOpen} snapshot={snapshot} onClose={closeCharacterMenu} />
    </>
  );
}
