import { useEffect, useMemo, useState } from 'react';
import { MAIN_QUESTS, QuestDefinition, QuestId, QuestSnapshot } from '../game/quests';

interface QuestMenuProps {
  open: boolean;
  snapshot: QuestSnapshot;
  onNavigate: (questId: QuestId) => void;
  onCancelNavigation: () => void;
  onClaimReward: (questId: QuestId) => void;
  onClose: () => void;
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V'];

export function QuestMenu({
  open,
  snapshot,
  onNavigate,
  onCancelNavigation,
  onClaimReward,
  onClose,
}: QuestMenuProps) {
  // Progressive chapters: only unlocked or completed chapters appear; future chapters stay hidden
  const visibleQuests = useMemo(
    () => MAIN_QUESTS.filter((q) => (snapshot.entries[q.id]?.status ?? 'locked') !== 'locked'),
    [snapshot.entries],
  );

  const pickPreferredId = (): QuestId => {
    const claimable = visibleQuests.find((q) => snapshot.entries[q.id]?.status === 'claimable');
    if (claimable) return claimable.id;
    if (
      snapshot.trackedQuestId &&
      visibleQuests.some((q) => q.id === snapshot.trackedQuestId)
    ) {
      return snapshot.trackedQuestId;
    }
    const active = visibleQuests.find((q) => snapshot.entries[q.id]?.status === 'active');
    if (active) return active.id;
    return visibleQuests[visibleQuests.length - 1]?.id ?? MAIN_QUESTS[0].id;
  };

  const [selectedId, setSelectedId] = useState<QuestId>(() => pickPreferredId());

  // Auto-focus the most relevant chapter when opened or when a new chapter unlocks
  useEffect(() => {
    if (!open) return;
    setSelectedId(pickPreferredId());
  }, [open, snapshot.trackedQuestId, snapshot.claimableCount, visibleQuests.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedQuest: QuestDefinition =
    visibleQuests.find((q) => q.id === selectedId) ?? visibleQuests[0] ?? MAIN_QUESTS[0];
  const selectedEntry = snapshot.entries[selectedQuest.id];

  const allCompleted = snapshot.completedCount >= MAIN_QUESTS.length;
  const activeChapter =
    visibleQuests.find((q) => snapshot.entries[q.id]?.status === 'active') ??
    visibleQuests.find((q) => snapshot.entries[q.id]?.status === 'claimable') ??
    visibleQuests[visibleQuests.length - 1];
  const headerProgress = allCompleted
    ? 'All Chapters Complete'
    : `${activeChapter?.chapterLabel ?? 'Chapter I'} of ${ROMAN_NUMERALS[MAIN_QUESTS.length - 1] ?? MAIN_QUESTS.length}`;
  const hasHiddenChapters = visibleQuests.length < MAIN_QUESTS.length;

  const getStatusLabel = (id: QuestId): string => {
    const entry = snapshot.entries[id];
    if (!entry) return '';
    if (entry.status === 'claimable') return 'Reward Ready';
    if (entry.status === 'completed') return 'Completed';
    return entry.isTracked ? 'Navigating' : 'In Progress';
  };

  return (
    <div
      id="quest-menu-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Quest Menu"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="quest-menu-shell">
        {/* Clean Top Header */}
        <header className="quest-menu-header">
          <div className="quest-menu-brand">
            <span className="quest-header-crest" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                <polygon
                  points="12,2 22,12 12,22 2,12"
                  stroke="#e7c97c"
                  strokeWidth="1.4"
                  fill="rgba(231, 201, 124, 0.12)"
                />
                <polygon points="12,7 16,12 12,17 8,12" fill="#f3d98b" />
              </svg>
            </span>
            <span className="quest-menu-title">Quests</span>
            <span className="quest-menu-sep" aria-hidden="true">
              ·
            </span>
            <span className="quest-menu-progress tabular-nums">{headerProgress}</span>
          </div>

          <div className="quest-menu-header-right">
            <div className="quest-menu-gold" aria-label="Gold Coins">
              <svg className="quest-gold-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="9.2" fill="#eab308" stroke="#fef08a" strokeWidth="1.5" />
                <circle cx="12" cy="12" r="5.6" stroke="#a16207" strokeWidth="1.3" />
                <path
                  d="M12 8.4v7.2M9.8 12h4.4"
                  stroke="#fef9c3"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              <span className="tabular-nums">{snapshot.gold.toLocaleString()}</span>
            </div>

            <button
              type="button"
              className="quest-close-btn"
              onClick={onClose}
              aria-label="Close Quest Menu"
            >
              <svg
                viewBox="0 0 20 20"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M5 5l10 10M15 5L5 15" />
              </svg>
            </button>
          </div>
        </header>

        {/* Two-Column Editorial Journal Layout */}
        <div className="quest-menu-body">
          {/* Left Rail: Only Unlocked & Completed Story Chapters */}
          <nav
            className="quest-list-col"
            aria-label="Story Chapters"
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            <div className="quest-list-section-label">Story Chapters</div>

            <div className="quest-list-items">
              {visibleQuests.map((q) => {
                const entry = snapshot.entries[q.id];
                const isSelected = q.id === selectedQuest.id;
                const status = entry?.status ?? 'active';
                const statusLabel = getStatusLabel(q.id);
                const roman = ROMAN_NUMERALS[q.actNumber - 1] ?? String(q.actNumber);

                return (
                  <button
                    key={q.id}
                    type="button"
                    className={`quest-list-item status-${status} ${isSelected ? 'selected' : ''} ${entry?.isTracked ? 'tracked' : ''}`}
                    onClick={() => setSelectedId(q.id)}
                  >
                    <span className="quest-chapter-badge" aria-hidden="true">
                      {status === 'completed' ? (
                        <svg
                          viewBox="0 0 16 16"
                          width="12"
                          height="12"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M3 8.5l3.2 3.2L13 4.8" />
                        </svg>
                      ) : (
                        <span className="quest-chapter-roman">{roman}</span>
                      )}
                    </span>

                    <span className="quest-item-text">
                      <span className="quest-item-title">{q.title}</span>
                      <span className="quest-item-meta">
                        <span>{q.chapterLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`quest-item-status-text status-${status}`}>
                          {statusLabel}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {hasHiddenChapters && (
              <p className="quest-list-hint">
                Complete the current chapter to reveal the next.
              </p>
            )}
          </nav>

          {/* Right Pane: Selected Chapter Details */}
          <section
            className="quest-detail-col"
            aria-label="Selected Chapter Details"
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            <div className="quest-detail-scroll">
              <div className="quest-detail-head">
                <div className="quest-detail-kicker">
                  <span>{selectedQuest.chapterLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedQuest.category}</span>
                </div>
                <h2 className="quest-detail-title">{selectedQuest.title}</h2>
                <div className="quest-detail-location">
                  <span>{selectedQuest.locationName}</span>
                  {selectedEntry && !selectedEntry.objectiveDone && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{selectedEntry.distanceMeters}m away</span>
                    </>
                  )}
                </div>
              </div>

              <div className="quest-detail-divider" aria-hidden="true" />

              <p className="quest-detail-desc">{selectedQuest.description}</p>

              <div className="quest-section-heading">Objective</div>
              <div className={`quest-objective-row ${selectedEntry?.objectiveDone ? 'done' : ''}`}>
                <span className="quest-objective-mark" aria-hidden="true">
                  {selectedEntry?.objectiveDone ? (
                    <svg
                      viewBox="0 0 16 16"
                      width="13"
                      height="13"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3 8.5l3.2 3.2L13 4.8" />
                    </svg>
                  ) : (
                    <span className="quest-obj-diamond" />
                  )}
                </span>
                <span className="quest-objective-body">
                  <span className="quest-objective-text">{selectedQuest.objectiveText}</span>
                  <span className="quest-objective-state tabular-nums">
                    {selectedEntry?.objectiveDone ? '1 / 1' : '0 / 1'}
                  </span>
                </span>
              </div>

              <div className="quest-section-heading">Reward</div>
              <div className={`quest-reward-row ${selectedEntry?.rewardClaimed ? 'claimed' : ''}`}>
                <svg className="quest-reward-coin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="9.2" fill="#eab308" stroke="#fef08a" strokeWidth="1.5" />
                  <circle cx="12" cy="12" r="5.6" stroke="#a16207" strokeWidth="1.3" />
                  <path
                    d="M12 8.4v7.2M9.8 12h4.4"
                    stroke="#fef9c3"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="quest-reward-info">
                  <span className="quest-reward-value tabular-nums">
                    {selectedQuest.rewardGold.toLocaleString()} Gold Coins
                  </span>
                  <span className="quest-reward-status">
                    {selectedEntry?.rewardClaimed
                      ? 'Claimed'
                      : selectedEntry?.status === 'claimable'
                        ? 'Ready to claim'
                        : 'Chapter completion reward'}
                  </span>
                </div>
              </div>
            </div>

            {/* Clean Bottom Action Bar */}
            <div className="quest-detail-footer">
              {selectedEntry?.status === 'claimable' ? (
                <button
                  type="button"
                  className="quest-action-btn primary claim"
                  onClick={() => onClaimReward(selectedQuest.id)}
                >
                  <span>Claim +{selectedQuest.rewardGold} Gold</span>
                </button>
              ) : selectedEntry?.status === 'completed' ? (
                <div className="quest-footer-done">Chapter completed · Reward claimed</div>
              ) : selectedEntry?.isTracked ? (
                <button
                  type="button"
                  className="quest-action-btn cancel"
                  onClick={onCancelNavigation}
                >
                  <span>Cancel Navigation</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="quest-action-btn primary"
                  onClick={() => {
                    onNavigate(selectedQuest.id);
                    onClose();
                  }}
                >
                  <svg viewBox="0 0 20 20" width="14" height="14" fill="none" aria-hidden="true">
                    <path d="M10 2.5L15 10L10 17.5L5 10Z" fill="currentColor" />
                  </svg>
                  <span>Navigate</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
