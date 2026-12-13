import { useEffect, useState } from 'react';
import { CharacterStatusSnapshot } from '../game/engine';
import { CharacterMenuTab, CharacterPreview3D } from './CharacterPreview3D';

interface CharacterMenuProps {
  open: boolean;
  snapshot: CharacterStatusSnapshot;
  onClose: () => void;
}

type TalentKey = 'normal' | 'skill' | 'health';

export function CharacterMenu({ open, snapshot, onClose }: CharacterMenuProps) {
  const [activeTab, setActiveTab] = useState<CharacterMenuTab>('character');
  const [selectedTalent, setSelectedTalent] = useState<TalentKey>('normal');
  const [upgradeNotice, setUpgradeNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setUpgradeNotice(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!upgradeNotice) return;
    const id = window.setTimeout(() => setUpgradeNotice(null), 2600);
    return () => window.clearTimeout(id);
  }, [upgradeNotice]);

  if (!open) return null;

  const hpPct = Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100));

  const talents: {
    key: TalentKey;
    category: string;
    name: string;
    level: number;
    summary: string;
    metrics: { label: string; value: string }[];
  }[] = [
    {
      key: 'normal',
      category: 'Normal Attack',
      name: 'Azure Blade Art',
      level: snapshot.talents.normalAttackLevel,
      summary:
        'Performs up to 3 rapid katana strikes. The final rising cross-cut unleashes a golden critical arc capable of shattering enemy guard.',
      metrics: [
        { label: '1st Hit Damage', value: `${snapshot.comboDamages[0]}` },
        { label: '2nd Hit Damage', value: `${snapshot.comboDamages[1]}` },
        { label: '3rd Hit Finisher (Crit)', value: `${snapshot.comboDamages[2]}` },
      ],
    },
    {
      key: 'skill',
      category: 'Skill Attack',
      name: 'Aether Crescent Wave',
      level: snapshot.talents.skillAttackLevel,
      summary:
        'Channels celestial Aether along the blade and releases a long-range piercing wave that deals heavy critical damage and breaks samurai parries.',
      metrics: [
        { label: 'Wave Damage', value: `${snapshot.skillDamage}` },
        { label: 'Cooldown', value: `${snapshot.skillCooldown.toFixed(1)} s` },
        { label: 'Special Effect', value: 'Guard Break' },
      ],
    },
    {
      key: 'health',
      category: 'Health',
      name: 'Sanctuary Vitality',
      level: snapshot.talents.healthLevel,
      summary:
        'Reinforces the Wanderer’s life force and endurance across extended boss duels and sprint dodges.',
      metrics: [
        { label: 'Maximum Health', value: `${snapshot.maxHp} HP` },
        { label: 'Current Health', value: `${snapshot.hp} / ${snapshot.maxHp}` },
        { label: 'Maximum Stamina', value: `${snapshot.maxStamina}` },
      ],
    },
  ];

  const activeTalent = talents.find((t) => t.key === selectedTalent) ?? talents[0];

  const handleTabChange = (tab: CharacterMenuTab) => {
    setActiveTab(tab);
    setUpgradeNotice(null);
  };

  const triggerUpgradeNotice = (subject: string) => {
    setUpgradeNotice(`${subject} upgrades unlock in an upcoming update.`);
  };

  return (
    <div
      id="character-menu-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Character Menu"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="char-menu-shell">
        {/* Top Bar: Clean 2-zone header */}
        <header className="char-menu-header">
          <div className="char-menu-brand">
            <span className="char-menu-title">Character</span>
            <span className="char-menu-sep" aria-hidden="true">
              ·
            </span>
            <span className="char-menu-subtitle">Kael — Aether Wanderer</span>
          </div>

          <button
            type="button"
            className="char-menu-close-btn"
            onClick={onClose}
            aria-label="Close Character Menu"
          >
            <span>Close</span>
            <span className="char-menu-close-x" aria-hidden="true">
              ✕
            </span>
          </button>
        </header>

        {/* Main 3-Column Stage: Left Tabs | Center 3D Character | Right Details & Status */}
        <div className="char-menu-body">
          {/* Left Rail: Character / Talents / Weapon Navigation */}
          <nav className="char-menu-nav" aria-label="Character Sections">
            <button
              type="button"
              className={`char-nav-tab ${activeTab === 'character' ? 'active' : ''}`}
              onClick={() => handleTabChange('character')}
            >
              <svg className="char-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="8" r="4" />
                <path d="M5 20c0-3.8 3.1-6.5 7-6.5s7 2.7 7 6.5" strokeLinecap="round" />
              </svg>
              <span>Character</span>
            </button>

            <button
              type="button"
              className={`char-nav-tab ${activeTab === 'talents' ? 'active' : ''}`}
              onClick={() => handleTabChange('talents')}
            >
              <svg className="char-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3l2.6 6.2L21 12l-6.4 2.8L12 21l-2.6-6.2L3 12l6.4-2.8L12 3z" strokeLinejoin="round" />
              </svg>
              <span>Talents</span>
            </button>

            <button
              type="button"
              className={`char-nav-tab ${activeTab === 'weapon' ? 'active' : ''}`}
              onClick={() => handleTabChange('weapon')}
            >
              <svg className="char-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M19 4L9.5 13.5M19 4l-3.5 1.2L8.3 12.4M19 4l-1.2 3.5-7.2 7.2M7 12l5 5M5 19l3.2-3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Weapon</span>
            </button>

            <div className="char-nav-divider" />

            {/* Always-Visible Compact Live Character Status Summary */}
            <div className="char-nav-status-summary">
              <div className="char-nav-summary-label">Status</div>
              <div className="char-nav-summary-row">
                <span>HP</span>
                <strong className="tabular-nums">
                  {snapshot.hp}/{snapshot.maxHp}
                </strong>
              </div>
              <div className="char-nav-summary-row">
                <span>ATK</span>
                <strong className="tabular-nums">{snapshot.comboDamages[0]}</strong>
              </div>
              <div className="char-nav-summary-row">
                <span>Skill</span>
                <strong className="tabular-nums">{snapshot.skillDamage}</strong>
              </div>
              <div className="char-nav-summary-row">
                <span>Shards</span>
                <strong className="tabular-nums">{snapshot.bossesDefeated}/3</strong>
              </div>
            </div>
          </nav>

          {/* Center Focal Anchor: Interactive 3D Hero Stage */}
          <section className="char-menu-stage" aria-label="Character Visual Showcase">
            <div className="char-stage-glow" aria-hidden="true" />
            <CharacterPreview3D activeTab={activeTab} />
            <div className="char-stage-caption">
              <div className="char-stage-name">Kael</div>
              <div className="char-stage-meta">
                <span>Level 1</span>
                <span aria-hidden="true">·</span>
                <span>Aether Blade</span>
                <span aria-hidden="true">·</span>
                <span>Drag to rotate</span>
              </div>
            </div>
          </section>

          {/* Right Inspector Panel: Active Section + Full Status */}
          <aside className="char-menu-inspector">
            {activeTab === 'character' && (
              <div className="char-panel-content">
                <div className="char-inspector-head">
                  <div>
                    <h2 className="char-inspector-name">Kael</h2>
                    <div className="char-inspector-meta">
                      <span>Lv. 1</span>
                      <span aria-hidden="true">·</span>
                      <span>Aether Wanderer</span>
                      <span aria-hidden="true">·</span>
                      <span>Katana</span>
                    </div>
                  </div>
                </div>

                <div className="char-hp-block">
                  <div className="char-hp-row">
                    <span>Vitality</span>
                    <span className="char-hp-val tabular-nums">
                      {snapshot.hp} / {snapshot.maxHp}
                    </span>
                  </div>
                  <div className="char-progress-track">
                    <div className="char-progress-fill hp" style={{ width: `${hpPct}%` }} />
                  </div>
                </div>

                <div className="char-section-heading">Character Status</div>
                <div className="char-stat-list">
                  <div className="char-stat-row">
                    <span className="char-stat-label">Max Health</span>
                    <span className="char-stat-value tabular-nums">{snapshot.maxHp}</span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Normal Attack Combo</span>
                    <span className="char-stat-value tabular-nums">
                      {snapshot.comboDamages[0]} · {snapshot.comboDamages[1]} · {snapshot.comboDamages[2]}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Skill Attack Power</span>
                    <span className="char-stat-value tabular-nums">{snapshot.skillDamage}</span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Stamina</span>
                    <span className="char-stat-value tabular-nums">
                      {snapshot.stamina} / {snapshot.maxStamina}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Equipped Weapon</span>
                    <span className="char-stat-value">
                      {snapshot.weaponName} · Lv. {snapshot.weaponLevel}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Elemental Shards</span>
                    <span className="char-stat-value tabular-nums">{snapshot.bossesDefeated} / 3</span>
                  </div>
                </div>

                <div className="char-section-heading">Reclaimed Shards</div>
                <div className="char-shards-line">
                  <span className={snapshot.shards.ember ? 'shard-lit ember' : 'shard-dim'}>
                    Ember {snapshot.shards.ember ? '✓' : '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={snapshot.shards.tide ? 'shard-lit tide' : 'shard-dim'}>
                    Tide {snapshot.shards.tide ? '✓' : '—'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={snapshot.shards.eclipse ? 'shard-lit eclipse' : 'shard-dim'}>
                    Eclipse {snapshot.shards.eclipse ? '✓' : '—'}
                  </span>
                </div>

                <p className="char-lore-text">
                  Awakened beneath the fractured Central Monolith, Kael wields an Aether-forged katana to calm the three fallen guardians of the valley.
                </p>
              </div>
            )}

            {activeTab === 'talents' && (
              <div className="char-panel-content">
                <div className="char-inspector-head">
                  <div>
                    <h2 className="char-inspector-name">Combat Talents</h2>
                    <div className="char-inspector-meta">
                      <span>3 Core Disciplines</span>
                      <span aria-hidden="true">·</span>
                      <span>All Lv. 1</span>
                    </div>
                  </div>
                </div>

                <div className="char-talent-selector" role="tablist" aria-label="Talents">
                  {talents.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={selectedTalent === t.key}
                      className={`char-talent-item ${selectedTalent === t.key ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedTalent(t.key);
                        setUpgradeNotice(null);
                      }}
                    >
                      <div className="char-talent-item-top">
                        <span className="char-talent-category">{t.category}</span>
                        <span className="char-talent-lv tabular-nums">Lv. {t.level}</span>
                      </div>
                      <div className="char-talent-name">{t.name}</div>
                    </button>
                  ))}
                </div>

                <div className="char-detail-block">
                  <div className="char-detail-header">
                    <span className="char-detail-title">{activeTalent.name}</span>
                    <span className="char-detail-level tabular-nums">Lv. {activeTalent.level} / 10</span>
                  </div>
                  <p className="char-detail-desc">{activeTalent.summary}</p>
                  <div className="char-stat-list compact">
                    {activeTalent.metrics.map((m) => (
                      <div key={m.label} className="char-stat-row">
                        <span className="char-stat-label">{m.label}</span>
                        <span className="char-stat-value tabular-nums">{m.value}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="char-upgrade-footer">
                  <div className="char-upgrade-meta">
                    <span>Next Rank</span>
                    <span className="tabular-nums">
                      Lv. {activeTalent.level} → Lv. {activeTalent.level + 1}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="char-upgrade-btn"
                    onClick={() => triggerUpgradeNotice(`${activeTalent.category} talent`)}
                  >
                    Upgrade Talent · Soon
                  </button>
                  {upgradeNotice && <div className="char-upgrade-notice">{upgradeNotice}</div>}
                </div>
              </div>
            )}

            {activeTab === 'weapon' && (
              <div className="char-panel-content">
                <div className="char-inspector-head">
                  <div>
                    <h2 className="char-inspector-name">{snapshot.weaponName}</h2>
                    <div className="char-inspector-meta">
                      <span>Katana</span>
                      <span aria-hidden="true">·</span>
                      <span>Equipped</span>
                      <span aria-hidden="true">·</span>
                      <span className="char-stars" aria-label="4 star rarity">
                        ★★★★☆
                      </span>
                    </div>
                  </div>
                </div>

                <div className="char-hp-block">
                  <div className="char-hp-row">
                    <span>Weapon Level</span>
                    <span className="char-hp-val gold tabular-nums">
                      Lv. {snapshot.weaponLevel} / {snapshot.weaponMaxLevel}
                    </span>
                  </div>
                  <div className="char-progress-track">
                    <div className="char-progress-fill weapon" style={{ width: '8%' }} />
                  </div>
                </div>

                <div className="char-section-heading">Weapon Attributes</div>
                <div className="char-stat-list">
                  <div className="char-stat-row">
                    <span className="char-stat-label">Base Attack</span>
                    <span className="char-stat-value tabular-nums">{snapshot.comboDamages[0]}</span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Finisher Critical DMG</span>
                    <span className="char-stat-value tabular-nums">{snapshot.comboDamages[2]} (2.1×)</span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Blade Reach</span>
                    <span className="char-stat-value tabular-nums">3.6 m</span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Refinement</span>
                    <span className="char-stat-value tabular-nums">Rank 1</span>
                  </div>
                </div>

                <div className="char-section-heading">Passive · Celestial Edge</div>
                <p className="char-lore-text">
                  Channels pure Aether along the forged steel. Every third strike and Aether Crescent Wave shatters enemy guard stances.
                </p>

                <div className="char-upgrade-footer">
                  <div className="char-upgrade-meta">
                    <span>Enhancement</span>
                    <span className="tabular-nums">
                      Lv. {snapshot.weaponLevel} → Lv. {snapshot.weaponLevel + 1}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="char-upgrade-btn"
                    onClick={() => triggerUpgradeNotice('Katana')}
                  >
                    Upgrade Weapon · Soon
                  </button>
                  {upgradeNotice && <div className="char-upgrade-notice">{upgradeNotice}</div>}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
