import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, RotateCcw, Search, X } from 'lucide-react';
import type { FilterState, LessonSummary, QaCard, UnitPrefix } from '../types/qa';
import {
  formatSelectedLessonsSummary,
  formatUnitLabel,
  formatUnitNoun,
  selectLessonRange,
  toggleLessonSelection,
} from '../utils/studyEngine';
import { matchesCourseQuery } from '../utils/coursePagination';
import {
  buildLessonMasteryBars,
  type TypingProgressStore,
} from '../utils/typingProgress';

interface RangePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  unitPrefix?: UnitPrefix;
  lessons: LessonSummary[];
  allCards: QaCard[];
  progress: TypingProgressStore;
  filter: FilterState;
  filteredCount: number;
  totalCount: number;
  onUpdateFilter: (patch: Partial<FilterState>) => void;
  onResetFilters: () => void;
}

const IMPORTANCE_OPTIONS: { id: FilterState['importance']; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: '最重要', label: '最重要' },
  { id: '重要', label: '重要' },
];

export function RangePickerModal({
  isOpen,
  onClose,
  unitPrefix = '授業',
  lessons,
  allCards,
  progress,
  filter,
  filteredCount,
  totalCount,
  onUpdateFilter,
  onResetFilters,
}: RangePickerModalProps) {
  const unitNoun = formatUnitNoun(unitPrefix);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null);
  const [unitQuery, setUnitQuery] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setUnitQuery('');
    }
  }, [isOpen]);

  const displayedLessons = useMemo(
    () =>
      lessons.filter((lesson) =>
        matchesCourseQuery(lesson, unitQuery, unitPrefix)
      ),
    [lessons, unitQuery, unitPrefix]
  );

  const numberedLessons = useMemo(
    () =>
      lessons.filter(
        (l): l is LessonSummary & { lessonNumber: number } =>
          l.lessonNumber !== null
      ),
    [lessons]
  );

  const masteryByLesson = useMemo(() => {
    const bars = buildLessonMasteryBars(allCards, progress);
    return new Map(bars.map((b) => [b.lessonNumber, b]));
  }, [allCards, progress]);

  const minLessonNum = numberedLessons[0]?.lessonNumber ?? 1;
  const maxLessonNum =
    numberedLessons[numberedLessons.length - 1]?.lessonNumber ?? minLessonNum;
  const midIndex = Math.ceil(numberedLessons.length / 2);
  const firstHalfEnd =
    numberedLessons[Math.max(0, midIndex - 1)]?.lessonNumber ?? minLessonNum;
  const secondHalfStart =
    numberedLessons[Math.min(numberedLessons.length - 1, midIndex)]
      ?.lessonNumber ?? maxLessonNum;

  // Derive live range start/end from current selection so dropdowns always reflect active scope
  const currentRangeBounds = useMemo(() => {
    if (filter.selectedLessonIds.length === 0) {
      return { start: minLessonNum, end: maxLessonNum };
    }
    const selectedNums = numberedLessons
      .filter((l) => filter.selectedLessonIds.includes(l.lessonId))
      .map((l) => l.lessonNumber)
      .sort((a, b) => a - b);
    if (selectedNums.length === 0) {
      return { start: minLessonNum, end: maxLessonNum };
    }
    return {
      start: selectedNums[0],
      end: selectedNums[selectedNums.length - 1],
    };
  }, [filter.selectedLessonIds, maxLessonNum, minLessonNum, numberedLessons]);

  const unfinishedLessonIds = useMemo(() => {
    return numberedLessons
      .filter((l) => {
        const bar = masteryByLesson.get(l.lessonNumber);
        return !bar || bar.mastered < bar.total;
      })
      .map((l) => l.lessonId);
  }, [masteryByLesson, numberedLessons]);

  const selectedSummary = formatSelectedLessonsSummary(
    filter.selectedLessonIds,
    lessons,
    unitPrefix
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isSelect = target?.tagName === 'SELECT';

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Enter' && !isSelect) {
        // Allow Space to toggle focused lesson button, Enter confirms & closes
        if (target?.dataset.lessonRow === 'true' || target?.tagName !== 'BUTTON') {
          e.preventDefault();
          onClose();
        }
        return;
      }
      if (!isSelect && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        onUpdateFilter({ selectedLessonIds: [] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, onUpdateFilter]);

  if (!isOpen) return null;

  const isAllSelected = filter.selectedLessonIds.length === 0;

  const handleRangeChange = (nextStart: number, nextEnd: number) => {
    const low = Math.min(nextStart, nextEnd);
    const high = Math.max(nextStart, nextEnd);
    if (low === minLessonNum && high === maxLessonNum) {
      onUpdateFilter({ selectedLessonIds: [] });
      return;
    }
    const ids = selectLessonRange(lessons, low, high);
    onUpdateFilter({ selectedLessonIds: ids });
  };

  const handleLessonClick = (
    lesson: LessonSummary,
    idx: number,
    shiftKey: boolean
  ) => {
    if (shiftKey && anchorIndex !== null) {
      const low = Math.min(anchorIndex, idx);
      const high = Math.max(anchorIndex, idx);
      const rangeIds = lessons.slice(low, high + 1).map((l) => l.lessonId);
      const next =
        rangeIds.length === lessons.length ? [] : rangeIds;
      onUpdateFilter({ selectedLessonIds: next });
      return;
    }

    setAnchorIndex(idx);
    const next = toggleLessonSelection(
      filter.selectedLessonIds,
      lesson.lessonId
    );
    onUpdateFilter({
      selectedLessonIds: next.length === lessons.length ? [] : next,
    });
  };

  const hasCustomFilter =
    filter.selectedLessonIds.length > 0 ||
    filter.importance !== 'all' ||
    filter.searchQuery.trim() !== '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      data-testid="range-picker-modal"
    >
      {/* Subtle Backdrop */}
      <button
        type="button"
        aria-label="範囲指定を閉じる"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/30 dark:bg-black/65 backdrop-blur-[1px]"
      />

      {/* Focused Editorial Modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="出題範囲を指定"
        className="relative z-10 w-full max-w-2xl max-h-[88dvh] bg-white dark:bg-[#1A1D22] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] shadow-xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E8EAE6] dark:border-[#2A2E35] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="font-display text-base font-bold text-[#202124] dark:text-[#F3F4F2] whitespace-nowrap">
              出題範囲を指定
            </h2>
            <span
              data-testid="range-modal-summary"
              className="text-xs font-mono text-[#245BDB] dark:text-[#8AB0F8] font-semibold truncate tabular-nums"
            >
              {selectedSummary}（{filteredCount} / {totalCount}問）
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Instant Presets & 2-Click Contiguous Range Strip */}
        {numberedLessons.length > 0 && (
          <div className="px-5 py-3 bg-[#F7F8F5] dark:bg-[#121417] border-b border-[#E8EAE6] dark:border-[#2A2E35] space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="range-preset-all"
                onClick={() => onUpdateFilter({ selectedLessonIds: [] })}
                className={`px-2.5 py-1 min-h-[30px] rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  isAllSelected
                    ? 'bg-[#245BDB] dark:bg-[#5B87F5] border-[#245BDB] dark:border-[#5B87F5] text-white dark:text-[#121417] font-bold'
                    : 'bg-white dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5]'
                }`}
              >
                全範囲（{totalCount}問）
              </button>
              {numberedLessons.length >= 4 && (
                <>
                  <button
                    type="button"
                    data-testid="range-preset-first-half"
                    onClick={() =>
                      handleRangeChange(minLessonNum, firstHalfEnd)
                    }
                    className="px-2.5 py-1 min-h-[30px] rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
                  >
                    前半（{formatUnitLabel(minLessonNum, unitPrefix)}〜{formatUnitLabel(firstHalfEnd, unitPrefix)}）
                  </button>
                  <button
                    type="button"
                    data-testid="range-preset-second-half"
                    onClick={() =>
                      handleRangeChange(secondHalfStart, maxLessonNum)
                    }
                    className="px-2.5 py-1 min-h-[30px] rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
                  >
                    後半（{formatUnitLabel(secondHalfStart, unitPrefix)}〜{formatUnitLabel(maxLessonNum, unitPrefix)}）
                  </button>
                </>
              )}
                {unfinishedLessonIds.length > 0 &&
                unfinishedLessonIds.length < numberedLessons.length && (
                  <button
                    type="button"
                    data-testid="range-preset-unfinished"
                    onClick={() =>
                      onUpdateFilter({ selectedLessonIds: unfinishedLessonIds })
                    }
                    className="px-2.5 py-1 min-h-[30px] rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors whitespace-nowrap"
                  >
                    未定着のある{unitNoun}（{unfinishedLessonIds.length}件）
                  </button>
                )}
              <span className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline ml-auto whitespace-nowrap">
                Shift+クリックで範囲選択
              </span>
            </div>

            {/* Direct Start -> End Contiguous Range Selector (Applies Instantly) */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap shrink-0">
                連続範囲：
              </span>
              <select
                aria-label={`開始${unitNoun}`}
                data-testid="range-select-start"
                value={currentRangeBounds.start}
                onChange={(e) =>
                  handleRangeChange(
                    Number(e.target.value),
                    currentRangeBounds.end
                  )
                }
                className="flex-1 min-w-0 min-h-[32px] px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
              >
                {numberedLessons.map((l) => (
                  <option key={l.lessonId} value={l.lessonNumber}>
                    {formatUnitLabel(l.lessonNumber, unitPrefix)}：{l.lessonTitle}
                  </option>
                ))}
              </select>
              <span className="text-slate-400 dark:text-slate-500 shrink-0">〜</span>
              <select
                aria-label={`終了${unitNoun}`}
                data-testid="range-select-end"
                value={currentRangeBounds.end}
                onChange={(e) =>
                  handleRangeChange(
                    currentRangeBounds.start,
                    Number(e.target.value)
                  )
                }
                className="flex-1 min-w-0 min-h-[32px] px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
              >
                {numberedLessons.map((l) => (
                  <option key={l.lessonId} value={l.lessonNumber}>
                    {formatUnitLabel(l.lessonNumber, unitPrefix)}：{l.lessonTitle}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Quick Course Search for Larger Decks (13+ courses) */}
        {lessons.length > 12 && (
          <div className="px-4 pt-3 pb-1 shrink-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#9AA0A6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={unitQuery}
                onChange={(e) => setUnitQuery(e.target.value)}
                data-testid="range-lesson-search"
                aria-label={`${unitNoun}名・番号で絞り込み`}
                placeholder={`${unitNoun}名・番号で絞り込み（全${lessons.length}${unitNoun}）`}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
              />
            </div>
          </div>
        )}

        {/* Scannable Lesson List with Titles, Card Counts & Live Mastery Bars */}
        <div
          role="group"
          aria-label={`${unitNoun}一覧から選択`}
          className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-2 content-start"
        >
          {displayedLessons.length === 0 && (
            <div className="col-span-full py-8 text-center text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              「{unitQuery}」に一致する{unitNoun}はありません。
            </div>
          )}
          {displayedLessons.map((lesson, idx) => {
            const originalIdx = lessons.findIndex(
              (item) => item.lessonId === lesson.lessonId
            );
            const isExplicitlySelected = filter.selectedLessonIds.includes(
              lesson.lessonId
            );
            const bar =
              lesson.lessonNumber !== null
                ? masteryByLesson.get(lesson.lessonNumber)
                : undefined;
            const masteredPct = bar?.masteredPercent ?? 0;
            const touchedPct = bar?.touchedPercent ?? 0;

            return (
              <button
                key={lesson.lessonId}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                type="button"
                data-lesson-row="true"
                data-testid={`range-lesson-row-${lesson.lessonId}`}
                aria-pressed={isExplicitlySelected}
                onClick={(e) =>
                  handleLessonClick(
                    lesson,
                    originalIdx >= 0 ? originalIdx : idx,
                    e.shiftKey
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    rowRefs.current[
                      Math.min(displayedLessons.length - 1, idx + 1)
                    ]?.focus();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    rowRefs.current[Math.max(0, idx - 1)]?.focus();
                  } else if (e.code === 'Space') {
                    e.preventDefault();
                    handleLessonClick(
                      lesson,
                      originalIdx >= 0 ? originalIdx : idx,
                      e.shiftKey
                    );
                  }
                }}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors flex flex-col gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${
                  isExplicitlySelected
                    ? 'border-[#245BDB] dark:border-[#5B87F5] bg-[#245BDB]/8 dark:bg-[#5B87F5]/14'
                    : 'border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] hover:border-[#245BDB]/40 dark:hover:border-[#5B87F5]/50 hover:bg-[#F7F8F5] dark:hover:bg-[#242830]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                        isExplicitlySelected
                          ? 'bg-[#245BDB] dark:bg-[#5B87F5] border-[#245BDB] dark:border-[#5B87F5] text-white dark:text-[#121417]'
                          : isAllSelected
                            ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/15 border-[#245BDB]/30 dark:border-[#5B87F5]/40 text-[#245BDB] dark:text-[#8AB0F8]'
                            : 'bg-white dark:bg-[#121417] border-[#D5D8D2] dark:border-[#3A3F49] text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-xs font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums shrink-0">
                          {formatUnitLabel(lesson.lessonNumber, unitPrefix)}
                        </span>
                        <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums shrink-0">
                          {lesson.totalCount}問
                        </span>
                      </div>
                      <p className="text-xs text-[#5F6368] dark:text-[#C5C8CE] leading-snug line-clamp-1">
                        {lesson.lessonTitle}
                      </p>
                    </div>
                  </div>
                  {bar && (
                    <span className="font-mono text-[10px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums shrink-0 pt-0.5">
                      {bar.mastered}/{bar.total}
                    </span>
                  )}
                </div>

                {/* Live Mini Progress Bar */}
                <div className="h-1.5 w-full bg-[#E8EAE6] dark:bg-[#2A2E35] rounded-full overflow-hidden relative">
                  {touchedPct > 0 && (
                    <div
                      className="absolute inset-y-0 left-0 w-full bg-[#245BDB]/45 dark:bg-[#5B87F5]/55 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.05, touchedPct / 100)})` }}
                    />
                  )}
                  {masteredPct > 0 && (
                    <div
                      className="relative h-full bg-[#94D82D] dark:bg-[#C7F36B] origin-left"
                      style={{ transform: `scaleX(${Math.max(0.05, masteredPct / 100)})` }}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer: Importance Filter & Confirm CTA */}
        <div className="px-5 py-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">重要度</span>
            <div
              role="group"
              aria-label="重要度"
              className="inline-flex items-center p-0.5 bg-[#EEF0EB] dark:bg-[#121417] rounded-lg"
            >
              {IMPORTANCE_OPTIONS.map((opt) => {
                const active = filter.importance === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateFilter({ importance: opt.id })}
                    className={`px-2 py-1 min-h-[26px] text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                        : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {hasCustomFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] ml-1"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>解除</span>
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="range-modal-confirm"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-5 py-2 min-h-[40px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <span>この範囲で学習する（{filteredCount}問）</span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              Enter
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
