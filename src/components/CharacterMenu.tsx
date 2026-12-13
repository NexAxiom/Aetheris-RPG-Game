import { useEffect, useState } from 'react';
import { CharacterStatusSnapshot, UpgradeResult } from '../game/engine';
import {
  MAX_TALENT_LEVEL,
  TalentKey,
  computeCombatStats,
  getTalentUpgradeCost,
  getWeaponUpgradeCost,
} from '../game/progression';
import { CharacterMenuTab, CharacterPreview3D } from './CharacterPreview3D';

interface CharacterMenuProps {
  open: boolean;
  snapshot: CharacterStatusSnapshot;
  onUpgradeTalent: (talent: TalentKey) => UpgradeResult;
  onUpgradeWeapon: () => UpgradeResult;
  onClose: () => void;
}

export function CharacterMenu({
  open,
  snapshot,
  onUpgradeTalent,
  onUpgradeWeapon,
  onClose,
}: CharacterMenuProps) {
  const [activeTab, setActiveTab] = useState<CharacterMenuTab>('character');
  const [selectedTalent, setSelectedTalent] = useState<TalentKey>('normal');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'success' | 'warn' } | null>(null);

  useEffect(() => {
    if (!open) {
      setFeedback(null);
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
    if (!feedback) return;
    const id = window.setTimeout(() => setFeedback(null), 2400);
    return () => window.clearTimeout(id);
  }, [feedback]);

  if (!open) return null;

  const hpPct = Math.max(0, Math.min(100, (snapshot.hp / snapshot.maxHp) * 100));
  const weaponPct = Math.max(5, Math.min(100, (snapshot.weaponLevel / snapshot.weaponMaxLevel) * 100));

  // Compute exact next-level previews so players see the concrete value of every Gold upgrade
  const nextNormalStats =
    snapshot.talents.normalAttackLevel < MAX_TALENT_LEVEL
      ? computeCombatStats(snapshot.weaponLevel, {
          ...snapshot.talents,
          normalAttackLevel: snapshot.talents.normalAttackLevel + 1,
        })
      : null;
  const nextSkillStats =
    snapshot.talents.skillAttackLevel < MAX_TALENT_LEVEL
      ? computeCombatStats(snapshot.weaponLevel, {
          ...snapshot.talents,
          skillAttackLevel: snapshot.talents.skillAttackLevel + 1,
        })
      : null;
  const nextHealthStats =
    snapshot.talents.healthLevel < MAX_TALENT_LEVEL
      ? computeCombatStats(snapshot.weaponLevel, {
          ...snapshot.talents,
          healthLevel: snapshot.talents.healthLevel + 1,
        })
      : null;
  const nextWeaponStats =
    snapshot.weaponLevel < snapshot.weaponMaxLevel
      ? computeCombatStats(snapshot.weaponLevel + 1, snapshot.talents)
      : null;

  const talents: {
    key: TalentKey;
    category: string;
    name: string;
    level: number;
    cost: number | null;
    summary: string;
    metrics: { label: string; value: string }[];
  }[] = [
    {
      key: 'normal',
      category: 'Normal Attack',
      name: 'Azure Blade Art',
      level: snapshot.talents.normalAttackLevel,
      cost: getTalentUpgradeCost('normal', snapshot.talents.normalAttackLevel),
      summary:
        'Performs 3 rapid katana strikes. Each rank sharpens combo damage by +3.5% for crisper duels without breaking balance.',
      metrics: [
        {
          label: '1st Hit Damage',
          value: nextNormalStats
            ? `${snapshot.comboDamages[0]} → ${nextNormalStats.comboDamages[0]}`
            : `${snapshot.comboDamages[0]}`,
        },
        {
          label: '2nd Hit Damage',
          value: nextNormalStats
            ? `${snapshot.comboDamages[1]} → ${nextNormalStats.comboDamages[1]}`
            : `${snapshot.comboDamages[1]}`,
        },
        {
          label: '3rd Hit Finisher (Crit)',
          value: nextNormalStats
            ? `${snapshot.comboDamages[2]} → ${nextNormalStats.comboDamages[2]}`
            : `${snapshot.comboDamages[2]}`,
        },
      ],
    },
    {
      key: 'skill',
      category: 'Skill Attack',
      name: 'Aether Crescent Wave',
      level: snapshot.talents.skillAttackLevel,
      cost: getTalentUpgradeCost('skill', snapshot.talents.skillAttackLevel),
      summary:
        'Releases a piercing Aether wave that shatters enemy guards. Each rank raises wave damage by +4% and trims cooldown slightly.',
      metrics: [
        {
          label: 'Wave Damage',
          value: nextSkillStats
            ? `${snapshot.skillDamage} → ${nextSkillStats.skillDamage}`
            : `${snapshot.skillDamage}`,
        },
        {
          label: 'Cooldown',
          value: nextSkillStats
            ? `${snapshot.skillCooldown.toFixed(2)}s → ${nextSkillStats.skillCooldown.toFixed(2)}s`
            : `${snapshot.skillCooldown.toFixed(2)}s`,
        },
        { label: 'Special Effect', value: 'Guard Break' },
      ],
    },
    {
      key: 'health',
      category: 'Health',
      name: 'Sanctuary Vitality',
      level: snapshot.talents.healthLevel,
      cost: getTalentUpgradeCost('health', snapshot.talents.healthLevel),
      summary:
        'Fortifies life force and combat stamina up to 150 Max HP (+50 HP total across Lv. 1–10) while keeping boss fights tense and fair.',
      metrics: [
        {
          label: 'Maximum Health',
          value: nextHealthStats ? `${snapshot.maxHp} → ${nextHealthStats.maxHp} HP` : `${snapshot.maxHp} HP`,
        },
        {
          label: 'Current Health',
          value: `${snapshot.hp} / ${snapshot.maxHp}`,
        },
        {
          label: 'Maximum Stamina',
          value: nextHealthStats ? `${snapshot.maxStamina} → ${nextHealthStats.maxStamina}` : `${snapshot.maxStamina}`,
        },
      ],
    },
  ];

  const activeTalent = talents.find((t) => t.key === selectedTalent) ?? talents[0];
  const weaponUpgradeCost = getWeaponUpgradeCost(snapshot.weaponLevel);
  const canAffordTalent = activeTalent.cost !== null && snapshot.gold >= activeTalent.cost;
  const canAffordWeapon = weaponUpgradeCost !== null && snapshot.gold >= weaponUpgradeCost;

  const handleTabChange = (tab: CharacterMenuTab) => {
    setActiveTab(tab);
    setFeedback(null);
  };

  const handleUpgradeTalentClick = () => {
    const res = onUpgradeTalent(activeTalent.key);
    if (res.ok) {
      setFeedback({
        text: `${activeTalent.category} upgraded to Lv. ${activeTalent.level + 1}`,
        tone: 'success',
      });
    } else if (res.reason === 'insufficient_gold' && res.cost) {
      setFeedback({
        text: `Need ${(res.cost - snapshot.gold).toLocaleString()} more Gold — defeat Guardians to earn Gold`,
        tone: 'warn',
      });
    } else if (res.reason === 'max_level') {
      setFeedback({ text: `${activeTalent.category} is at maximum rank.`, tone: 'success' });
    }
  };

  const handleUpgradeWeaponClick = () => {
    const res = onUpgradeWeapon();
    if (res.ok) {
      setFeedback({
        text: `${snapshot.weaponName} forged to Lv. ${snapshot.weaponLevel + 1}`,
        tone: 'success',
      });
    } else if (res.reason === 'insufficient_gold' && res.cost) {
      setFeedback({
        text: `Need ${(res.cost - snapshot.gold).toLocaleString()} more Gold — defeat Guardians to earn Gold`,
        tone: 'warn',
      });
    } else if (res.reason === 'max_level') {
      setFeedback({ text: `${snapshot.weaponName} is at maximum level.`, tone: 'success' });
    }
  };

  const heroPowerLevel =
    1 +
    (snapshot.weaponLevel - 1) +
    (snapshot.talents.normalAttackLevel - 1) +
    (snapshot.talents.skillAttackLevel - 1) +
    (snapshot.talents.healthLevel - 1);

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
        {/* Top Bar: Clean 2-zone header with live Gold balance */}
        <header className="char-menu-header">
          <div className="char-menu-brand">
            <span className="char-menu-title">Character</span>
            <span className="char-menu-sep" aria-hidden="true">
              ·
            </span>
            <span className="char-menu-subtitle">Kael — Aether Wanderer</span>
          </div>

          <div className="char-menu-header-right">
            <div className="char-menu-gold" aria-label="Gold Coins">
              <svg className="gold-coin-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9.2" fill="#eab308" stroke="#fef08a" strokeWidth="1.6" />
                <circle cx="12" cy="12" r="5.6" stroke="#a16207" strokeWidth="1.4" />
                <path d="M12 8.4v7.2M9.8 12h4.4" stroke="#fef9c3" strokeWidth="1.4" strokeLinecap="round" />
              </svg>
              <span className="tabular-nums">{snapshot.gold.toLocaleString()}</span>
              <span className="char-menu-gold-unit">Gold</span>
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
          </div>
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
                <path
                  d="M19 4L9.5 13.5M19 4l-3.5 1.2L8.3 12.4M19 4l-1.2 3.5-7.2 7.2M7 12l5 5M5 19l3.2-3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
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
                <span>Gold</span>
                <strong className="tabular-nums char-gold-text">{snapshot.gold.toLocaleString()}</strong>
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
                <span>Rank {heroPowerLevel}</span>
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
                      <span>Power Rank {heroPowerLevel}</span>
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
                    <span className="char-stat-label">Guardians Vanquished</span>
                    <span className="char-stat-value tabular-nums">{snapshot.totalBossKills}</span>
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
                  Defeat the Guardians of Aetheris to earn Gold Coins and forge stronger blade arts, vitality, and katana steel.
                </p>
              </div>
            )}

            {activeTab === 'talents' && (
              <div className="char-panel-content">
                <div className="char-inspector-head">
                  <div>
                    <h2 className="char-inspector-name">Combat Talents</h2>
                    <div className="char-inspector-meta">
                      <span>Normal Lv. {snapshot.talents.normalAttackLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span>Skill Lv. {snapshot.talents.skillAttackLevel}</span>
                      <span aria-hidden="true">·</span>
                      <span>Health Lv. {snapshot.talents.healthLevel}</span>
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
                        setFeedback(null);
                      }}
                    >
                      <div className="char-talent-item-top">
                        <span className="char-talent-category">{t.category}</span>
                        <span className="char-talent-lv tabular-nums">
                          Lv. {t.level} / {MAX_TALENT_LEVEL}
                        </span>
                      </div>
                      <div className="char-talent-name">{t.name}</div>
                    </button>
                  ))}
                </div>

                <div className="char-detail-block">
                  <div className="char-detail-header">
                    <span className="char-detail-title">{activeTalent.name}</span>
                    <span className="char-detail-level tabular-nums">
                      Lv. {activeTalent.level} / {MAX_TALENT_LEVEL}
                    </span>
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
                    <span>
                      {activeTalent.cost !== null
                        ? `Rank Lv. ${activeTalent.level} → Lv. ${activeTalent.level + 1}`
                        : 'Mastery Reached'}
                    </span>
                    {activeTalent.cost !== null && (
                      <span className={`tabular-nums ${canAffordTalent ? 'char-gold-text' : 'char-warn-text'}`}>
                        Cost: {activeTalent.cost.toLocaleString()} Gold
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`char-upgrade-btn ${activeTalent.cost === null || !canAffordTalent ? 'locked' : ''}`}
                    onClick={handleUpgradeTalentClick}
                  >
                    {activeTalent.cost === null
                      ? 'Max Talent Level'
                      : canAffordTalent
                        ? `Upgrade Talent · ${activeTalent.cost.toLocaleString()} Gold`
                        : `Need ${activeTalent.cost.toLocaleString()} Gold`}
                  </button>
                  {feedback && (
                    <div className={`char-upgrade-notice ${feedback.tone}`}>{feedback.text}</div>
                  )}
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
                    <div className="char-progress-fill weapon" style={{ width: `${weaponPct}%` }} />
                  </div>
                </div>

                <div className="char-section-heading">Weapon Attributes</div>
                <div className="char-stat-list">
                  <div className="char-stat-row">
                    <span className="char-stat-label">Forged ATK Bonus</span>
                    <span className="char-stat-value tabular-nums">
                      {nextWeaponStats
                        ? `+${snapshot.weaponAtkBonus} → +${nextWeaponStats.weaponAtkBonus}`
                        : `+${snapshot.weaponAtkBonus}`}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">1st Strike Damage</span>
                    <span className="char-stat-value tabular-nums">
                      {nextWeaponStats
                        ? `${snapshot.comboDamages[0]} → ${nextWeaponStats.comboDamages[0]}`
                        : `${snapshot.comboDamages[0]}`}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Finisher Critical DMG</span>
                    <span className="char-stat-value tabular-nums">
                      {nextWeaponStats
                        ? `${snapshot.comboDamages[2]} → ${nextWeaponStats.comboDamages[2]}`
                        : `${snapshot.comboDamages[2]}`}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Skill Wave Power</span>
                    <span className="char-stat-value tabular-nums">
                      {nextWeaponStats
                        ? `${snapshot.skillDamage} → ${nextWeaponStats.skillDamage}`
                        : `${snapshot.skillDamage}`}
                    </span>
                  </div>
                </div>

                <div className="char-section-heading">Passive · Celestial Edge</div>
                <p className="char-lore-text">
                  Each forge level sharpens the katana by +0.65 Base ATK (up to +12.4 ATK at Lv. 20), steadily empowering normal strikes and Aether Waves.
                </p>

                <div className="char-upgrade-footer">
                  <div className="char-upgrade-meta">
                    <span>
                      {weaponUpgradeCost !== null
                        ? `Forge Lv. ${snapshot.weaponLevel} → Lv. ${snapshot.weaponLevel + 1}`
                        : 'Fully Forged'}
                    </span>
                    {weaponUpgradeCost !== null && (
                      <span className={`tabular-nums ${canAffordWeapon ? 'char-gold-text' : 'char-warn-text'}`}>
                        Cost: {weaponUpgradeCost.toLocaleString()} Gold
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`char-upgrade-btn ${weaponUpgradeCost === null || !canAffordWeapon ? 'locked' : ''}`}
                    onClick={handleUpgradeWeaponClick}
                  >
                    {weaponUpgradeCost === null
                      ? 'Max Weapon Level'
                      : canAffordWeapon
                        ? `Upgrade Katana · ${weaponUpgradeCost.toLocaleString()} Gold`
                        : `Need ${weaponUpgradeCost.toLocaleString()} Gold`}
                  </button>
                  {feedback && (
                    <div className={`char-upgrade-notice ${feedback.tone}`}>{feedback.text}</div>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
