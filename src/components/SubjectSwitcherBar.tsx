import { useEffect, useMemo, useState } from 'react';
import { Copy, FolderKanban, PenLine, Plus } from 'lucide-react';
import type { MaterialSource, SubjectDeckDefinition } from '../types/qa';
import {
  filterDecksBySource,
  groupDecksBySubject,
} from '../utils/customDecks';

interface SubjectSwitcherBarProps {
  subjects: SubjectDeckDefinition[];
  /** Currently active material/deck ID (`${subjectId}/${materialSlug}`) */
  activeSubjectId: string;
  /** Optional map remembering the last-used material ID per source ('builtin' | 'custom') */
  lastDeckBySource?: Partial<Record<MaterialSource, string>>;
  /** Optional map remembering the last-used material ID per 教科 (`subjectId -> deckId`) */
  lastDeckBySubject?: Record<string, string>;
  onSelectSubject: (deckId: string) => void;
  variant: 'home' | 'compact';
  testIdPrefix: string;
  ariaLabel: string;
  showEditButton?: boolean;
  onEditActiveSubject?: () => void;
  onOpenMaterials?: (initialTab?: MaterialSource) => void;
  onOpenDeckStudio?: (mode?: 'editor' | 'import') => void;
  className?: string;
}

/**
 * Source-aware hierarchical material selector:
 *   Source: 公式教材 (builtin) | マイ教材 (custom)
 *   Level 1: 教科 (Subject, e.g. 歴史総合 / 英語 / 生物基礎)
 *   Level 2: 教材 (Material inside the active 教科, e.g. 一問一答 / 暗唱例文集)
 * Below this bar sit Level 3: コース (Units / Chapters).
 */
export function SubjectSwitcherBar({
  subjects,
  activeSubjectId,
  lastDeckBySource,
  lastDeckBySubject,
  onSelectSubject,
  variant,
  testIdPrefix,
  ariaLabel,
  showEditButton = false,
  onEditActiveSubject,
  onOpenMaterials,
  onOpenDeckStudio,
  className = '',
}: SubjectSwitcherBarProps) {
  const builtinDecks = useMemo(
    () => filterDecksBySource(subjects, 'builtin'),
    [subjects]
  );
  const customDecks = useMemo(
    () => filterDecksBySource(subjects, 'custom'),
    [subjects]
  );

  const activeDeck = useMemo(
    () => subjects.find((s) => s.id === activeSubjectId) ?? subjects[0],
    [subjects, activeSubjectId]
  );

  // Allow inspecting the empty マイ教材 tab even when 0 custom decks exist
  const [viewingEmptyCustom, setViewingEmptyCustom] = useState(false);

  useEffect(() => {
    if (customDecks.length > 0 || activeDeck?.source === 'custom') {
      setViewingEmptyCustom(false);
    }
  }, [activeDeck?.source, customDecks.length]);

  const displayedSource: MaterialSource =
    viewingEmptyCustom && customDecks.length === 0
      ? 'custom'
      : activeDeck?.source ?? 'builtin';

  const sourceDecks =
    displayedSource === 'builtin' ? builtinDecks : customDecks;
  const groups = useMemo(() => groupDecksBySubject(sourceDecks), [sourceDecks]);

  const activeGroup = useMemo(
    () =>
      groups.find((g) => g.subjectId === activeDeck?.subjectId) ?? groups[0],
    [groups, activeDeck?.subjectId]
  );

  const handleSelectSource = (nextSource: MaterialSource) => {
    if (nextSource === displayedSource) return;

    if (nextSource === 'custom' && customDecks.length === 0) {
      setViewingEmptyCustom(true);
      return;
    }

    setViewingEmptyCustom(false);
    const pool = nextSource === 'builtin' ? builtinDecks : customDecks;
    if (pool.length === 0) return;

    const remembered = lastDeckBySource?.[nextSource];
    const target =
      (remembered && pool.find((d) => d.id === remembered)) || pool[0];
    onSelectSubject(target.id);
  };

  const handleSelectGroup = (subjectId: string) => {
    const group = groups.find((g) => g.subjectId === subjectId);
    if (!group || group.materials.length === 0) return;
    if (group.subjectId === activeGroup?.subjectId) return;
    const remembered = lastDeckBySubject?.[subjectId];
    const target =
      (remembered && group.materials.find((m) => m.id === remembered)) ||
      group.materials[0];
    onSelectSubject(target.id);
  };

  const sourceToggle = (
    <div
      role="tablist"
      aria-label="教材区分の切替"
      data-testid={`${testIdPrefix}-source-switcher`}
      className="inline-flex items-center p-0.5 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-lg shrink-0"
    >
      <button
        type="button"
        role="tab"
        aria-selected={displayedSource === 'builtin'}
        data-testid={`${testIdPrefix}-source-builtin`}
        onClick={() => handleSelectSource('builtin')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md text-xs transition-colors whitespace-nowrap ${
          displayedSource === 'builtin'
            ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] font-bold shadow-xs'
            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] font-medium'
        }`}
      >
        <span>公式教材</span>
        <span className="font-mono text-[10px] opacity-70 tabular-nums">
          {builtinDecks.length}
        </span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={displayedSource === 'custom'}
        data-testid={`${testIdPrefix}-source-custom`}
        onClick={() => handleSelectSource('custom')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md text-xs transition-colors whitespace-nowrap ${
          displayedSource === 'custom'
            ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] font-bold shadow-xs'
            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] font-medium'
        }`}
      >
        <span>マイ教材</span>
        <span className="font-mono text-[10px] opacity-70 tabular-nums">
          {customDecks.length}
        </span>
      </button>
    </div>
  );

  const emptyCustomPrompt = (
    <div
      data-testid={`${testIdPrefix}-empty-custom-prompt`}
      className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-dashed border-[#D1D5CE] dark:border-[#343A44] bg-white/75 dark:bg-[#1A1D22]/70 text-xs"
    >
      <span className="text-[#5F6368] dark:text-[#9AA0A6]">
        まだマイ教材がありません。新規作成するか、公式教材をコピーして始められます。
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {onOpenDeckStudio && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-empty-create-btn`}
            onClick={() => onOpenDeckStudio('editor')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[30px] rounded-lg bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] font-bold transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>新規作成</span>
          </button>
        )}
        {onOpenMaterials && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-empty-fork-btn`}
            onClick={() => onOpenMaterials('builtin')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[30px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#121417] text-[#245BDB] dark:text-[#8AB0F8] font-semibold hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>公式からコピー</span>
          </button>
        )}
      </div>
    </div>
  );

  if (variant === 'compact') {
    return (
      <div
        data-testid={`${testIdPrefix}-subject-switcher`}
        className={`flex flex-col gap-2 ${className}`.trim()}
      >
        {/* Row 1: Source Toggle + 教科 */}
        <div className="flex flex-wrap items-center gap-2">
          {sourceToggle}

          {activeGroup && (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 min-w-0">
              <span
                aria-hidden="true"
                className="text-[#D1D5CE] dark:text-[#3A3F49] hidden sm:inline"
              >
                |
              </span>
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
                      className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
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
          )}
        </div>

        {/* Row 2: 教材 OR Empty Custom Prompt */}
        {displayedSource === 'custom' && customDecks.length === 0 ? (
          emptyCustomPrompt
        ) : activeGroup ? (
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
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-testid={`${testIdPrefix}-subject-switcher`}
      className={`flex flex-col gap-2.5 pb-3.5 border-b border-[#E8EAE6] dark:border-[#2A2E35] ${className}`.trim()}
    >
      {/* Row 1: Source Toggle (公式教材 | マイ教材) + Quiet Right Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {sourceToggle}

          {activeGroup && (
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="text-[#D1D5CE] dark:text-[#3A3F49] hidden sm:inline"
              >
                |
              </span>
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
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showEditButton && onEditActiveSubject && displayedSource === 'custom' && (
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
          {onOpenMaterials && (
            <button
              type="button"
              data-testid="open-materials-manager-btn"
              onClick={() => onOpenMaterials(displayedSource)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#245BDB] dark:hover:text-[#8AB0F8] hover:bg-[#EEF0EB]/70 dark:hover:bg-[#1E2229] transition-colors whitespace-nowrap"
            >
              <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>教材管理</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Level 2 教材 OR Empty Custom Prompt */}
      {displayedSource === 'custom' && customDecks.length === 0 ? (
        emptyCustomPrompt
      ) : activeGroup ? (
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
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
