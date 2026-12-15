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

interface StatDiff {
  label: string;
  current: string;
  next?: string;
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
    shortLabel: string;
    category: string;
    name: string;
    level: number;
    cost: number | null;
    summary: string;
    metrics: StatDiff[];
  }[] = [
    {
      key: 'normal',
      shortLabel: 'Blade',
      category: 'Normal Attack',
      name: 'Azure Blade Art',
      level: snapshot.talents.normalAttackLevel,
      cost: getTalentUpgradeCost('normal', snapshot.talents.normalAttackLevel),
      summary:
        '3 rapid katana strikes. Each rank sharpens combo damage by +3.5% for crisper duels.',
      metrics: [
        {
          label: '1st Hit Damage',
          current: `${snapshot.comboDamages[0]}`,
          next: nextNormalStats ? `${nextNormalStats.comboDamages[0]}` : undefined,
        },
        {
          label: '2nd Hit Damage',
          current: `${snapshot.comboDamages[1]}`,
          next: nextNormalStats ? `${nextNormalStats.comboDamages[1]}` : undefined,
        },
        {
          label: '3rd Hit Finisher',
          current: `${snapshot.comboDamages[2]}`,
          next: nextNormalStats ? `${nextNormalStats.comboDamages[2]}` : undefined,
        },
      ],
    },
    {
      key: 'skill',
      shortLabel: 'Skill',
      category: 'Skill Attack',
      name: 'Aether Crescent Wave',
      level: snapshot.talents.skillAttackLevel,
      cost: getTalentUpgradeCost('skill', snapshot.talents.skillAttackLevel),
      summary:
        'Unleashes a piercing Aether wave that shatters enemy guards. Each rank adds +4% damage and trims cooldown.',
      metrics: [
        {
          label: 'Wave Damage',
          current: `${snapshot.skillDamage}`,
          next: nextSkillStats ? `${nextSkillStats.skillDamage}` : undefined,
        },
        {
          label: 'Cooldown',
          current: `${snapshot.skillCooldown.toFixed(2)}s`,
          next: nextSkillStats ? `${nextSkillStats.skillCooldown.toFixed(2)}s` : undefined,
        },
        { label: 'Effect', current: 'Guard Break' },
      ],
    },
    {
      key: 'health',
      shortLabel: 'Vitality',
      category: 'Health',
      name: 'Sanctuary Vitality',
      level: snapshot.talents.healthLevel,
      cost: getTalentUpgradeCost('health', snapshot.talents.healthLevel),
      summary:
        'Fortifies life force and combat stamina up to 150 Max HP (+50 HP across Lv. 1–10).',
      metrics: [
        {
          label: 'Maximum Health',
          current: `${snapshot.maxHp} HP`,
          next: nextHealthStats ? `${nextHealthStats.maxHp} HP` : undefined,
        },
        {
          label: 'Current Health',
          current: `${snapshot.hp} / ${snapshot.maxHp}`,
        },
        {
          label: 'Maximum Stamina',
          current: `${snapshot.maxStamina}`,
          next: nextHealthStats ? `${nextHealthStats.maxStamina}` : undefined,
        },
      ],
    },
  ];

  const activeTalent = talents.find((t) => t.key === selectedTalent) ?? talents[0];
  const weaponUpgradeCost = getWeaponUpgradeCost(snapshot.weaponLevel);
  const canAffordTalent = activeTalent.cost !== null && snapshot.gold >= activeTalent.cost;
  const canAffordWeapon = weaponUpgradeCost !== null && snapshot.gold >= weaponUpgradeCost;

  const weaponMetrics: StatDiff[] = [
    {
      label: 'Forged ATK Bonus',
      current: `+${snapshot.weaponAtkBonus}`,
      next: nextWeaponStats ? `+${nextWeaponStats.weaponAtkBonus}` : undefined,
    },
    {
      label: '1st Strike Damage',
      current: `${snapshot.comboDamages[0]}`,
      next: nextWeaponStats ? `${nextWeaponStats.comboDamages[0]}` : undefined,
    },
    {
      label: 'Finisher Crit DMG',
      current: `${snapshot.comboDamages[2]}`,
      next: nextWeaponStats ? `${nextWeaponStats.comboDamages[2]}` : undefined,
    },
    {
      label: 'Skill Wave Power',
      current: `${snapshot.skillDamage}`,
      next: nextWeaponStats ? `${nextWeaponStats.skillDamage}` : undefined,
    },
  ];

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
        text: `Need ${(res.cost - snapshot.gold).toLocaleString()} more Gold — defeat Guardians`,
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
        text: `Need ${(res.cost - snapshot.gold).toLocaleString()} more Gold — defeat Guardians`,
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

  const shardCount =
    (snapshot.shards.ember ? 1 : 0) +
    (snapshot.shards.tide ? 1 : 0) +
    (snapshot.shards.eclipse ? 1 : 0);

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
        {/* Top RPG Header: Crest + Title + Gold Balance + Close */}
        <header className="char-menu-header">
          <div className="char-menu-brand">
            <span className="char-header-crest" aria-hidden="true">
              <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
                <polygon
                  points="14,2 26,14 14,26 2,14"
                  stroke="#f6d57a"
                  strokeWidth="1.5"
                  fill="rgba(16, 24, 42, 0.9)"
                />
                <polygon points="14,7 18.5,14 14,21 9.5,14" fill="#7dd3fc" />
                <circle cx="14" cy="14" r="2" fill="#fffbeb" />
              </svg>
            </span>
            <span className="char-menu-title">Kael</span>
            <span className="char-menu-sep" aria-hidden="true">
              ·
            </span>
            <span className="char-menu-rank tabular-nums">Rank {heroPowerLevel}</span>
            <span className="char-menu-sep char-hide-compact" aria-hidden="true">
              ·
            </span>
            <span className="char-menu-subtitle char-hide-compact">Aether Wanderer</span>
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
              <span className="char-close-label">Close</span>
              <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
        </header>

        {/* Main 3-Column RPG Stage: Sleek Left Nav | 3D Hero Showcase | Right Inspector */}
        <div className="char-menu-body">
          {/* Left RPG Navigation Rail (clean, zero duplicate clutter) */}
          <nav className="char-menu-nav" aria-label="Character Sections">
            <button
              type="button"
              className={`char-nav-tab ${activeTab === 'character' ? 'active' : ''}`}
              onClick={() => handleTabChange('character')}
            >
              <svg className="char-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="8" r="3.8" />
                <path d="M5.5 19.5c0-3.5 2.9-6 6.5-6s6.5 2.5 6.5 6" strokeLinecap="round" />
              </svg>
              <span>Overview</span>
            </button>

            <button
              type="button"
              className={`char-nav-tab ${activeTab === 'talents' ? 'active' : ''}`}
              onClick={() => handleTabChange('talents')}
            >
              <svg className="char-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3l2.5 6.3L21 12l-6.5 2.7L12 21l-2.5-6.3L3 12l6.5-2.7L12 3z" strokeLinejoin="round" />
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

            <div className="char-nav-footer-emblem" aria-hidden="true">
              <div className="char-nav-rule" />
              <div className="char-nav-shards-mini">
                <span className={`char-mini-gem ember ${snapshot.shards.ember ? 'lit' : ''}`} />
                <span className={`char-mini-gem tide ${snapshot.shards.tide ? 'lit' : ''}`} />
                <span className={`char-mini-gem eclipse ${snapshot.shards.eclipse ? 'lit' : ''}`} />
              </div>
              <div className="char-nav-shard-count tabular-nums">{shardCount} / 3 Shards</div>
            </div>
          </nav>

          {/* Center Focal Anchor: Live 3D Hero Stage */}
          <section className="char-menu-stage" aria-label="Character Visual Showcase">
            <div className="char-stage-glow" aria-hidden="true" />
            <div className="char-stage-pedestal-ring" aria-hidden="true" />
            <CharacterPreview3D activeTab={activeTab} />
            <div className="char-stage-caption">
              <div className="char-stage-name">
                {activeTab === 'weapon' ? snapshot.weaponName : 'Kael'}
              </div>
              <div className="char-stage-meta">
                <span>{activeTab === 'weapon' ? `Lv. ${snapshot.weaponLevel} Katana` : 'Aether Blade'}</span>
                <span aria-hidden="true">·</span>
                <span>Drag to rotate</span>
              </div>
            </div>
          </section>

          {/* Right RPG Inspector Panel: Scrollable Details + Pinned Action Footer */}
          <aside
            className="char-menu-inspector"
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            {activeTab === 'character' && (
              <div className="char-inspector-scroll">
                <div className="char-inspector-head">
                  <div className="char-inspector-kicker">Character Overview</div>
                  <h2 className="char-inspector-name">Kael</h2>
                  <div className="char-inspector-meta">
                    <span className="tabular-nums">Power Rank {heroPowerLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>Katana</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{snapshot.totalBossKills} Vanquished</span>
                  </div>
                </div>

                {/* Sculpted RPG Vitality Bar */}
                <div className="char-vital-block">
                  <div className="char-vital-row">
                    <span className="char-vital-label">Vitality</span>
                    <span className="char-vital-val tabular-nums">
                      {snapshot.hp} <span className="char-vital-max">/ {snapshot.maxHp}</span>
                    </span>
                  </div>
                  <div className="char-rpg-bar-track">
                    <div className="char-rpg-bar-fill hp" style={{ width: `${hpPct}%` }} />
                  </div>
                </div>

                {/* Compact 2x2 RPG Core Attributes Grid */}
                <div className="char-section-heading">
                  <span>Core Attributes</span>
                  <span className="char-heading-line" aria-hidden="true" />
                </div>
                <div className="char-attr-grid">
                  <div className="char-attr-cell">
                    <span className="char-attr-label">Max HP</span>
                    <strong className="char-attr-val tabular-nums">{snapshot.maxHp}</strong>
                  </div>
                  <div className="char-attr-cell">
                    <span className="char-attr-label">Base ATK</span>
                    <strong className="char-attr-val tabular-nums">{snapshot.comboDamages[0]}</strong>
                  </div>
                  <div className="char-attr-cell">
                    <span className="char-attr-label">Skill Wave</span>
                    <strong className="char-attr-val tabular-nums">{snapshot.skillDamage}</strong>
                  </div>
                  <div className="char-attr-cell">
                    <span className="char-attr-label">Stamina</span>
                    <strong className="char-attr-val tabular-nums">{snapshot.maxStamina}</strong>
                  </div>
                </div>

                <div className="char-stat-list compact">
                  <div className="char-stat-row">
                    <span className="char-stat-label">Combo Strikes</span>
                    <span className="char-stat-value tabular-nums">
                      {snapshot.comboDamages[0]} · {snapshot.comboDamages[1]} · {snapshot.comboDamages[2]}
                    </span>
                  </div>
                  <div className="char-stat-row">
                    <span className="char-stat-label">Equipped Blade</span>
                    <span className="char-stat-value">
                      {snapshot.weaponName} <em className="char-gold-inline tabular-nums">Lv.{snapshot.weaponLevel}</em>
                    </span>
                  </div>
                </div>

                {/* Reclaimed Elemental Shards */}
                <div className="char-section-heading">
                  <span>Reclaimed Shards</span>
                  <span className="char-heading-line" aria-hidden="true" />
                </div>
                <div className="char-shards-row">
                  <div className={`char-shard-item ember ${snapshot.shards.ember ? 'lit' : ''}`}>
                    <span className="char-shard-diamond" aria-hidden="true" />
                    <span>Ember</span>
                  </div>
                  <div className={`char-shard-item tide ${snapshot.shards.tide ? 'lit' : ''}`}>
                    <span className="char-shard-diamond" aria-hidden="true" />
                    <span>Tide</span>
                  </div>
                  <div className={`char-shard-item eclipse ${snapshot.shards.eclipse ? 'lit' : ''}`}>
                    <span className="char-shard-diamond" aria-hidden="true" />
                    <span>Eclipse</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'talents' && (
              <>
                <div className="char-inspector-scroll">
                  <div className="char-inspector-head">
                    <div className="char-inspector-kicker">Combat Arts</div>
                    <h2 className="char-inspector-name">Talents</h2>
                  </div>

                  {/* Compact 3-Column Horizontal Talent Switcher */}
                  <div className="char-talent-tabs" role="tablist" aria-label="Talents">
                    {talents.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={selectedTalent === t.key}
                        className={`char-talent-tab ${selectedTalent === t.key ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedTalent(t.key);
                          setFeedback(null);
                        }}
                      >
                        <span className="char-talent-tab-name">{t.shortLabel}</span>
                        <span className="char-talent-tab-lv tabular-nums">Lv.{t.level}</span>
                      </button>
                    ))}
                  </div>

                  <div className="char-detail-block">
                    <div className="char-detail-header">
                      <div>
                        <div className="char-detail-kicker">{activeTalent.category}</div>
                        <div className="char-detail-title">{activeTalent.name}</div>
                      </div>
                      <span className="char-detail-level tabular-nums">
                        Lv. {activeTalent.level} / {MAX_TALENT_LEVEL}
                      </span>
                    </div>
                    <p className="char-detail-desc">{activeTalent.summary}</p>

                    <div className="char-stat-list compact">
                      {activeTalent.metrics.map((m) => (
                        <div key={m.label} className="char-stat-row">
                          <span className="char-stat-label">{m.label}</span>
                          <span className="char-stat-value tabular-nums">
                            {m.current}
                            {m.next && (
                              <>
                                <span className="char-stat-arrow" aria-hidden="true">→</span>
                                <span className="char-stat-next">{m.next}</span>
                              </>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Pinned Bottom Upgrade Footer */}
                <div className="char-upgrade-footer">
                  <div className="char-upgrade-meta">
                    <span className="tabular-nums">
                      {activeTalent.cost !== null
                        ? `Lv. ${activeTalent.level} → Lv. ${activeTalent.level + 1}`
                        : 'Mastery Reached'}
                    </span>
                    {activeTalent.cost !== null && (
                      <span className={`tabular-nums ${canAffordTalent ? 'char-gold-text' : 'char-warn-text'}`}>
                        {activeTalent.cost.toLocaleString()} Gold
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`char-upgrade-btn ${activeTalent.cost === null || !canAffordTalent ? 'locked' : ''}`}
                    onClick={handleUpgradeTalentClick}
                  >
                    {activeTalent.cost === null
                      ? 'Max Talent Rank'
                      : canAffordTalent
                        ? `Upgrade Talent`
                        : `Need ${activeTalent.cost.toLocaleString()} Gold`}
                  </button>
                  {feedback && (
                    <div className={`char-upgrade-notice ${feedback.tone}`}>{feedback.text}</div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'weapon' && (
              <>
                <div className="char-inspector-scroll">
                  <div className="char-inspector-head">
                    <div className="char-inspector-kicker">Equipped Katana</div>
                    <h2 className="char-inspector-name">{snapshot.weaponName}</h2>
                    <div className="char-inspector-meta">
                      <span>Katana</span>
                      <span aria-hidden="true">·</span>
                      <span className="char-stars" aria-label="4 star rarity">
                        ★★★★☆
                      </span>
                    </div>
                  </div>

                  {/* Sculpted Antique-Gold Weapon Level Bar */}
                  <div className="char-vital-block">
                    <div className="char-vital-row">
                      <span className="char-vital-label">Forge Level</span>
                      <span className="char-vital-val gold tabular-nums">
                        Lv. {snapshot.weaponLevel} <span className="char-vital-max">/ {snapshot.weaponMaxLevel}</span>
                      </span>
                    </div>
                    <div className="char-rpg-bar-track">
                      <div className="char-rpg-bar-fill weapon" style={{ width: `${weaponPct}%` }} />
                    </div>
                  </div>

                  <div className="char-section-heading">
                    <span>Blade Attributes</span>
                    <span className="char-heading-line" aria-hidden="true" />
                  </div>
                  <div className="char-stat-list compact">
                    {weaponMetrics.map((m) => (
                      <div key={m.label} className="char-stat-row">
                        <span className="char-stat-label">{m.label}</span>
                        <span className="char-stat-value tabular-nums">
                          {m.current}
                          {m.next && (
                            <>
                              <span className="char-stat-arrow" aria-hidden="true">→</span>
                              <span className="char-stat-next">{m.next}</span>
                            </>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="char-section-heading">
                    <span>Passive · Celestial Edge</span>
                    <span className="char-heading-line" aria-hidden="true" />
                  </div>
                  <p className="char-lore-text">
                    Each forge rank sharpens the blade by +0.65 Base ATK (up to +12.4 ATK at Lv. 20), empowering strikes and Aether Waves.
                  </p>
                </div>

                {/* Pinned Bottom Forge Footer */}
                <div className="char-upgrade-footer">
                  <div className="char-upgrade-meta">
                    <span className="tabular-nums">
                      {weaponUpgradeCost !== null
                        ? `Forge Lv. ${snapshot.weaponLevel} → Lv. ${snapshot.weaponLevel + 1}`
                        : 'Fully Forged'}
                    </span>
                    {weaponUpgradeCost !== null && (
                      <span className={`tabular-nums ${canAffordWeapon ? 'char-gold-text' : 'char-warn-text'}`}>
                        {weaponUpgradeCost.toLocaleString()} Gold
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
                        ? `Forge Katana`
                        : `Need ${weaponUpgradeCost.toLocaleString()} Gold`}
                  </button>
                  {feedback && (
                    <div className={`char-upgrade-notice ${feedback.tone}`}>{feedback.text}</div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
