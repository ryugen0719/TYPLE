import { useMemo } from 'react';
import { PenLine, Plus } from 'lucide-react';
import type { SubjectDeckDefinition } from '../types/qa';
import { groupDecksBySubject } from '../utils/customDecks';

interface SubjectSwitcherBarProps {
  subjects: SubjectDeckDefinition[];
  /** Currently active material/deck ID (`${subjectId}/${materialSlug}`) */
  activeSubjectId: string;
  /** Optional map remembering the last-used material ID per 教科 (`subjectId -> deckId`) */
  lastDeckBySubject?: Record<string, string>;
  onSelectSubject: (deckId: string) => void;
  variant: 'home' | 'compact';
  testIdPrefix: string;
  ariaLabel: string;
  showEditButton?: boolean;
  onEditActiveSubject?: () => void;
  onAddSubject?: () => void;
  className?: string;
}

/**
 * Two-tier hierarchical selector:
 *   Level 1: 教科 (Subject, e.g. 歴史総合 / 英語 / 生物基礎)
 *   Level 2: 教材 (Material inside the active 教科, e.g. 一問一答 / 暗唱例文集)
 * Below this bar sit Level 3: コース (Units / Chapters).
 */
export function SubjectSwitcherBar({
  subjects,
  activeSubjectId,
  lastDeckBySubject,
  onSelectSubject,
  variant,
  testIdPrefix,
  ariaLabel,
  showEditButton = false,
  onEditActiveSubject,
  onAddSubject,
  className = '',
}: SubjectSwitcherBarProps) {
  const groups = useMemo(() => groupDecksBySubject(subjects), [subjects]);

  const activeDeck = useMemo(
    () => subjects.find((s) => s.id === activeSubjectId) ?? subjects[0],
    [subjects, activeSubjectId]
  );

  const activeGroup = useMemo(
    () =>
      groups.find((g) => g.subjectId === activeDeck?.subjectId) ?? groups[0],
    [groups, activeDeck?.subjectId]
  );

  if (!activeGroup) return null;

  const handleSelectGroup = (subjectId: string) => {
    const group = groups.find((g) => g.subjectId === subjectId);
    if (!group || group.materials.length === 0) return;
    if (group.subjectId === activeGroup.subjectId) return;
    const remembered = lastDeckBySubject?.[subjectId];
    const target =
      (remembered && group.materials.find((m) => m.id === remembered)) ||
      group.materials[0];
    onSelectSubject(target.id);
  };

  if (variant === 'compact') {
    return (
      <div
        data-testid={`${testIdPrefix}-subject-switcher`}
        className={`flex flex-col gap-2 ${className}`.trim()}
      >
        {/* Row 1: 教科 */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
          <span className="text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] whitespace-nowrap shrink-0">
            教科
          </span>
          <div
            role="tablist"
            aria-label={ariaLabel}
            className="flex items-center gap-1.5"
          >
            {groups.map((group) => {
              const isActive = group.subjectId === activeGroup.subjectId;
              return (
                <button
                  key={group.subjectId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`${testIdPrefix}-subject-tab-${group.subjectId}`}
                  onClick={() => handleSelectGroup(group.subjectId)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-[#202124] text-white border-[#202124] dark:bg-[#F3F4F2] dark:text-[#121417] dark:border-[#F3F4F2]'
                      : 'bg-[#FFFFFF] dark:bg-[#1A1D22] text-[#5F6368] dark:text-[#9AA0A6] border-[#E8EAE6] dark:border-[#2A2E35] hover:border-[#245BDB] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                  }`}
                >
                  {group.subjectName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: 教材 */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
          <span className="text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] whitespace-nowrap shrink-0">
            教材
          </span>
          <div
            role="tablist"
            aria-label={`${activeGroup.subjectName}の教材`}
            data-testid={`${testIdPrefix}-material-switcher`}
            className="flex items-center gap-1.5"
          >
            {activeGroup.materials.map((mat) => {
              const isActive = mat.id === activeDeck?.id;
              return (
                <button
                  key={mat.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`${testIdPrefix}-material-tab-${mat.id}`}
                  onClick={() => onSelectSubject(mat.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 min-h-[30px] rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/18 border-[#245BDB]/40 dark:border-[#5B87F5]/50 text-[#245BDB] dark:text-[#8AB0F8] font-bold'
                      : 'bg-transparent border-transparent text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB]/70 dark:hover:bg-[#1E2229] font-medium'
                  }`}
                >
                  <span>{mat.name}</span>
                  {mat.source === 'custom' && (
                    <span className="font-mono text-[10px] opacity-70">自作</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={`${testIdPrefix}-subject-switcher`}
      className={`flex flex-col gap-2.5 pb-3.5 border-b border-[#E8EAE6] dark:border-[#2A2E35] ${className}`.trim()}
    >
      {/* Level 1: 教科 (Subject) + Add / Edit Material Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] whitespace-nowrap shrink-0">
            教科
          </span>
          <div
            role="tablist"
            aria-label={ariaLabel}
            className="flex flex-wrap items-center gap-1.5 min-w-0"
          >
            {groups.map((group) => {
              const isActive = group.subjectId === activeGroup.subjectId;
              return (
                <button
                  key={group.subjectId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`${testIdPrefix}-subject-tab-${group.subjectId}`}
                  onClick={() => handleSelectGroup(group.subjectId)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg border text-xs transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#202124] dark:bg-[#F3F4F2] border-[#202124] dark:border-[#F3F4F2] text-white dark:text-[#121417] font-bold'
                      : 'bg-white/80 dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:border-[#D1D5CE] dark:hover:border-[#3A3F49] font-medium'
                  }`}
                >
                  <span>{group.subjectName}</span>
                  {group.materials.length > 1 && (
                    <span className="font-mono text-[10px] opacity-70 tabular-nums">
                      {group.materials.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showEditButton && onEditActiveSubject && (
            <button
              type="button"
              data-testid="edit-active-subject-btn"
              onClick={onEditActiveSubject}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
            >
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>編集</span>
            </button>
          )}
          {onAddSubject && (
            <button
              type="button"
              data-testid="add-subject-btn"
              onClick={onAddSubject}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-dashed border-[#D1D5CE] dark:border-[#3A3F49] text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:border-[#245BDB] dark:hover:border-[#5B87F5] hover:bg-[#245BDB]/6 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>教材を追加</span>
            </button>
          )}
        </div>
      </div>

      {/* Level 2: 教材 (Materials inside active 教科) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] whitespace-nowrap shrink-0">
          教材
        </span>
        <div
          role="tablist"
          aria-label={`${activeGroup.subjectName}の教材一覧`}
          data-testid={`${testIdPrefix}-material-switcher`}
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          {activeGroup.materials.map((mat) => {
            const isActive = mat.id === activeDeck?.id;
            return (
              <button
                key={mat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`${testIdPrefix}-material-tab-${mat.id}`}
                onClick={() => onSelectSubject(mat.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 min-h-[30px] rounded-lg border text-xs transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/18 border-[#245BDB]/40 dark:border-[#5B87F5]/50 text-[#245BDB] dark:text-[#8AB0F8] font-bold'
                    : 'bg-transparent border-transparent text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB]/70 dark:hover:bg-[#1E2229] font-medium'
                }`}
              >
                <span>{mat.name}</span>
                {mat.source === 'custom' && (
                  <span className="font-mono text-[10px] opacity-70">自作</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
