import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  LessonSummary,
  MaterialSource,
  QaCard,
  SubjectDeckDefinition,
  TypingDifficulty,
  TypingQuestionFilter,
} from '../types/qa';
import { formatUnitLabel, formatUnitNoun } from '../utils/studyEngine';
import {
  HIGH_LEVEL_ALIAS_EXTRA_BONUS,
  type LessonMasteryBar,
  type TypingGameRule,
  type TypingOrderMode,
  type TypingProgressStore,
} from '../utils/typingProgress';
import { getAccuracyBarTone } from '../utils/typingCardUtils';
import {
  buildCoursePages,
  findPageIndexForLesson,
  getReadyGridLayout,
} from '../utils/coursePagination';
import { CoursePageSwitcher } from './CoursePageSwitcher';
import { SubjectSwitcherBar } from './SubjectSwitcherBar';

const FILTER_OPTIONS: { id: TypingQuestionFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'term', label: '語句のみ' },
  { id: 'cloze', label: '長文穴埋めのみ' },
];

const RULE_OPTIONS: { id: TypingGameRule; label: string }[] = [
  { id: 'count-10', label: '10問' },
  { id: 'count-20', label: '20問' },
  { id: 'count-all', label: '全問' },
  { id: 'time-60', label: '60秒' },
];

const ORDER_OPTIONS: { id: TypingOrderMode; label: string }[] = [
  { id: 'lesson', label: '時代順' },
  { id: 'smart', label: '記憶優先' },
  { id: 'shuffle', label: 'シャッフル' },
];

function getRuleBatchSize(rule: TypingGameRule, total: number): number {
  if (rule === 'count-10') return Math.min(10, total);
  if (rule === 'count-20') return Math.min(20, total);
  return total;
}

type NumberedLesson = LessonSummary & { lessonNumber: number };

interface TypingReadyViewProps {
  subjects: SubjectDeckDefinition[];
  activeSubject: SubjectDeckDefinition;
  lastDeckBySource?: Partial<Record<MaterialSource, string>>;
  lastDeckBySubject?: Record<string, string>;
  onSelectSubject: (subjectId: string) => void;
  onOpenMaterials?: (initialTab?: MaterialSource) => void;
  onOpenDeckStudio: (mode?: 'editor' | 'import') => void;
  onEditActiveSubject?: () => void;
  progress: TypingProgressStore;
  masteryStats: {
    masteredCount: number;
    totalCount: number;
    percent: number;
  };
  eligibleCardsCount: number;
  termCount: number;
  clozeCount: number;
  aliasCardsInScope: number;
  weakCardsInScope: QaCard[];
  allCourseBars: LessonMasteryBar[];
  numberedLessons: NumberedLesson[];
  selectedLessonIds: string[];
  rangeSummary: string;
  activeSingleCourse: NumberedLesson | null;
  prevCourse: NumberedLesson | null;
  nextCourse: NumberedLesson | null;
  recommendedNextCourse: NumberedLesson | null;
  completedCoursesCount: number;
  safeLessonCursor: number;
  gameRule: TypingGameRule;
  difficulty: TypingDifficulty;
  questionFilter: TypingQuestionFilter;
  orderMode: TypingOrderMode;
  memoryRequeue: boolean;
  typingSfx: boolean;
  showOptions: boolean;
  reviewDueCount: number;
  onToggleShowOptions: () => void;
  onStartDefaultRound: () => void;
  onStartWeakDrill: () => void;
  onSelectSingleCourse: (lessonId: string) => void;
  onSelectLessonIds: (ids: string[]) => void;
  onCourseBarClick: (lessonNumber: number, shiftKey: boolean) => void;
  onChangeGameRule: (rule: TypingGameRule) => void;
  onChangeDifficulty: (difficulty: TypingDifficulty) => void;
  onChangeQuestionFilter: (filter: TypingQuestionFilter) => void;
  onChangeOrderMode: (orderMode: TypingOrderMode) => void;
  onChangeLessonCursor: (cursor: number) => void;
  onToggleMemoryRequeue: () => void;
  onToggleTypingSfx: () => void;
  onSwitchToReview?: () => void;
  onOpenRange: () => void;
}

export function TypingReadyView({
  subjects,
  activeSubject,
  lastDeckBySource,
  lastDeckBySubject,
  onSelectSubject,
  onOpenMaterials,
  onOpenDeckStudio,
  onEditActiveSubject,
  progress,
  masteryStats,
  eligibleCardsCount,
  termCount,
  clozeCount,
  aliasCardsInScope,
  weakCardsInScope,
  allCourseBars,
  numberedLessons,
  selectedLessonIds,
  rangeSummary,
  activeSingleCourse,
  prevCourse,
  nextCourse,
  recommendedNextCourse,
  completedCoursesCount,
  safeLessonCursor,
  gameRule,
  difficulty,
  questionFilter,
  orderMode,
  memoryRequeue,
  typingSfx,
  showOptions,
  reviewDueCount,
  onToggleShowOptions,
  onStartDefaultRound,
  onStartWeakDrill,
  onSelectSingleCourse,
  onSelectLessonIds,
  onCourseBarClick,
  onChangeGameRule,
  onChangeDifficulty,
  onChangeQuestionFilter,
  onChangeOrderMode,
  onChangeLessonCursor,
  onToggleMemoryRequeue,
  onToggleTypingSfx,
  onSwitchToReview,
  onOpenRange,
}: TypingReadyViewProps) {
  const unitPrefix = activeSubject.unitPrefix;
  const unitNoun = formatUnitNoun(unitPrefix);

  const readyPages = useMemo(
    () => buildCoursePages(allCourseBars, 24, unitPrefix),
    [allCourseBars, unitPrefix]
  );
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [hoveredBarNumber, setHoveredBarNumber] = useState<number | null>(null);

  useEffect(() => {
    setHoveredBarNumber(null);
    setActivePageIndex(
      findPageIndexForLesson(
        readyPages,
        activeSingleCourse?.lessonNumber ?? null
      )
    );
  }, [activeSubject.id, activeSingleCourse?.lessonNumber, readyPages]);

  const safePageIndex = Math.max(
    0,
    Math.min(Math.max(0, readyPages.length - 1), activePageIndex)
  );
  const visibleCourseBars = readyPages[safePageIndex]?.items ?? allCourseBars;
  const gridLayout = useMemo(
    () => getReadyGridLayout(visibleCourseBars.length),
    [visibleCourseBars.length]
  );
  const hoveredBar = useMemo(
    () =>
      hoveredBarNumber !== null
        ? allCourseBars.find((b) => b.lessonNumber === hoveredBarNumber) ?? null
        : null,
    [allCourseBars, hoveredBarNumber]
  );

  const effectiveRoundCount =
    gameRule === 'time-60'
      ? eligibleCardsCount
      : getRuleBatchSize(gameRule, eligibleCardsCount);

  const startNum = safeLessonCursor + 1;
  const endNum = Math.min(
    eligibleCardsCount,
    safeLessonCursor + effectiveRoundCount
  );
  const activeCourseLabel = activeSingleCourse
    ? formatUnitLabel(activeSingleCourse.lessonNumber, unitPrefix)
    : '';
  const startLabel =
    gameRule === 'time-60'
      ? '60秒アタック開始'
      : activeSingleCourse
        ? gameRule === 'count-all' || eligibleCardsCount <= effectiveRoundCount
          ? `${activeCourseLabel}コースを開始（全${effectiveRoundCount}問）`
          : `${activeCourseLabel}を開始（#${startNum}〜#${endNum}）`
        : selectedLessonIds.length === 0
          ? gameRule === 'count-all'
            ? `最終まとめ開始（全${effectiveRoundCount}問）`
            : orderMode === 'lesson'
              ? `最終まとめ開始（#${startNum}〜#${endNum}）`
              : `最終まとめ開始（${effectiveRoundCount}問）`
          : orderMode === 'lesson' &&
              gameRule !== 'count-all' &&
              eligibleCardsCount > effectiveRoundCount
            ? `開始（#${startNum}〜#${endNum}）`
            : `タイピング開始（${effectiveRoundCount}問）`;

  const activeBestScore =
    gameRule === 'time-60' ? progress.bestTimeAttackScore : progress.bestScore;
  const isFinalSummaryMode = selectedLessonIds.length === 0;

  const activeFilterLabel =
    FILTER_OPTIONS.find((f) => f.id === questionFilter)?.label ?? 'すべて';
  const orderOptionsForSubject = ORDER_OPTIONS.map((o) =>
    o.id === 'lesson' && unitPrefix !== '授業' ? { ...o, label: '単元順' } : o
  );
  const activeOrderLabel =
    orderOptionsForSubject.find((o) => o.id === orderMode)?.label ??
    (unitPrefix === '授業' ? '時代順' : '単元順');

  return (
    <section
      aria-label="タイピング演習準備"
      data-testid="typing-ready-screen"
      className="w-full max-w-3xl mx-auto flex flex-col justify-center gap-8 py-3"
    >
      {/* Home Subject & Material Switcher Bar */}
      <SubjectSwitcherBar
        subjects={subjects}
        activeSubjectId={activeSubject.id}
        lastDeckBySource={lastDeckBySource}
        lastDeckBySubject={lastDeckBySubject}
        onSelectSubject={onSelectSubject}
        variant="home"
        testIdPrefix="home"
        ariaLabel="教科の切替"
        showEditButton={activeSubject.source === 'custom'}
        onEditActiveSubject={onEditActiveSubject}
        onOpenMaterials={onOpenMaterials}
        onOpenDeckStudio={onOpenDeckStudio}
      />

      {/* Zone 1: Subject / Material Breadcrumb + Focal Course Title + Quiet Progress Line + Primary Start CTA */}
      <div className="space-y-6">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              data-testid="typle-tagline"
              className="font-display text-xs font-bold tracking-[0.04em] text-[#245BDB] dark:text-[#8AB0F8]"
            >
              {activeSubject.subjectName}
              <span
                aria-hidden="true"
                className="mx-1.5 text-[#9AA0A6] dark:text-[#6B7280] font-normal"
              >
                /
              </span>
              {activeSubject.name}
            </span>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              <span data-testid="typing-daily-progress">
                今日{' '}
                <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  {progress.todayCleared}/{progress.dailyGoal}問
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                ·
              </span>
              <span data-testid="typing-range-mastery">
                定着{' '}
                <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  {masteryStats.masteredCount}/{masteryStats.totalCount}問
                </strong>
                <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] ml-1">
                  ({masteryStats.percent}%)
                </span>
              </span>
              {completedCoursesCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                    ·
                  </span>
                  <span>
                    完了{' '}
                    <strong className="font-mono font-semibold text-[#3D6E0A] dark:text-[#C7F36B]">
                      {completedCoursesCount}/{allCourseBars.length}単元
                    </strong>
                  </span>
                </>
              )}
              {activeBestScore > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                    ·
                  </span>
                  <span>
                    ベスト{' '}
                    <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                      {activeBestScore.toLocaleString()}pt
                    </strong>
                  </span>
                </>
              )}
            </div>
          </div>

          <h1
            data-testid="active-course-caption"
            className="font-display text-3xl sm:text-4xl font-extrabold text-[#202124] dark:text-[#F3F4F2] leading-[1.2] tracking-[-0.02em] [text-wrap:balance]"
          >
            {activeSingleCourse
              ? `${activeCourseLabel}：${activeSingleCourse.lessonTitle}`
              : isFinalSummaryMode
                ? `${activeSubject.name}（全範囲）`
                : `選択範囲（${rangeSummary}）`}
          </h1>
        </div>

        {/* Primary Start Action & Direct Course Step */}
        <div className="flex flex-wrap items-center gap-3">
          {eligibleCardsCount > 0 ? (
            <button
              type="button"
              data-start="true"
              data-testid="typing-start-btn"
              onClick={onStartDefaultRound}
              className="inline-flex items-center justify-center gap-2.5 px-7 py-3 min-h-[50px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm sm:text-base font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-offset-[#121417]"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>{startLabel}</span>
              <span className="font-mono text-xs opacity-75 hidden sm:inline">
                Enter
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
                条件に合う問題がありません。
              </p>
              <button
                type="button"
                onClick={() => onChangeQuestionFilter('all')}
                className="text-sm font-bold text-[#245BDB] dark:text-[#8AB0F8] hover:underline whitespace-nowrap"
              >
                すべて表示
              </button>
            </div>
          )}

          {reviewDueCount > 0 && onSwitchToReview ? (
            <button
              type="button"
              data-testid="typing-open-review-btn"
              onClick={onSwitchToReview}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[50px] rounded-xl border border-[#FF885E]/50 bg-[#FF885E]/10 text-sm font-bold text-[#B8421B] dark:text-[#FF885E] hover:bg-[#FF885E]/18 transition-colors whitespace-nowrap shrink-0"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>復習デッキ（{reviewDueCount}問）</span>
              <span className="font-mono text-[11px] opacity-75 hidden sm:inline">
                W
              </span>
            </button>
          ) : weakCardsInScope.length > 0 ? (
            <button
              type="button"
              data-testid="typing-weak-drill-btn"
              onClick={onStartWeakDrill}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 min-h-[50px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4 text-[#B8421B] dark:text-[#FF885E]" aria-hidden="true" />
              <span>苦手だけ復習（{weakCardsInScope.length}問）</span>
              <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline">
                W
              </span>
            </button>
          ) : null}

          {activeSingleCourse ? (
            <div className="flex items-center gap-1 ml-auto">
              <button
                type="button"
                disabled={!prevCourse}
                onClick={() => prevCourse && onSelectSingleCourse(prevCourse.lessonId)}
                aria-label={`前の${unitNoun}コースへ`}
                className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[40px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>前の{unitNoun}</span>
              </button>
              <button
                type="button"
                disabled={!nextCourse}
                onClick={() => nextCourse && onSelectSingleCourse(nextCourse.lessonId)}
                aria-label={`次の${unitNoun}コースへ`}
                className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[40px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
              >
                <span>次の{unitNoun}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : isFinalSummaryMode && recommendedNextCourse ? (
            <button
              type="button"
              data-testid="start-recommended-course-btn"
              onClick={() => onSelectSingleCourse(recommendedNextCourse.lessonId)}
              className="inline-flex items-center gap-1.5 px-2 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline whitespace-nowrap shrink-0 ml-auto"
            >
              <span>
                {formatUnitLabel(recommendedNextCourse.lessonNumber, unitPrefix)}から順に始める
              </span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Zone 2: Clean Per-Unit Course Accuracy Bar Chart + Final Summary + Range Modal Link */}
      {allCourseBars.length > 0 && (
        <div
          data-testid="typing-lesson-bar-chart"
          className="pt-6 border-t border-[#E8EAE6] dark:border-[#2A2E35] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2] whitespace-nowrap">
                {unitNoun}コース別 正答率
              </span>
              <span
                data-testid="course-bar-preview-caption"
                className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate"
              >
                {hoveredBar ? (
                  <>
                    <strong className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                      {formatUnitLabel(hoveredBar.lessonNumber, unitPrefix)}：{hoveredBar.lessonTitle}
                    </strong>{' '}
                    ·{' '}
                    {hoveredBar.accuracyPercent !== null
                      ? `正答率 ${hoveredBar.accuracyPercent}%（定着 ${hoveredBar.mastered}/${hoveredBar.total}問）`
                      : `未演習（全${hoveredBar.total}問）`}
                  </>
                ) : (
                  <span className="hidden sm:inline">
                    全範囲の演習も{unitNoun}ごとに自動反映（全{allCourseBars.length}{unitNoun}）
                  </span>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <CoursePageSwitcher
                pages={readyPages}
                activePageIndex={safePageIndex}
                onChangePage={setActivePageIndex}
                testIdPrefix="ready"
                ariaLabel={`${unitNoun}コース一覧のページ切替`}
              />
              <button
                type="button"
                data-testid="course-final-summary-btn"
                aria-pressed={isFinalSummaryMode}
                onClick={() => onSelectLessonIds([])}
                className={`px-3 py-1 min-h-[30px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  isFinalSummaryMode
                    ? 'bg-[#245BDB] dark:bg-[#5B87F5] text-white dark:text-[#121417]'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830]'
                }`}
              >
                最終まとめ（全範囲）
              </button>
              <button
                type="button"
                data-testid="ready-open-range-btn"
                onClick={onOpenRange}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#245BDB] dark:hover:text-[#8AB0F8] transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>詳細範囲</span>
                <span className="font-mono text-[11px] opacity-70 hidden sm:inline">
                  [L]
                </span>
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label={`${unitNoun}コース別正答率グラフ`}
            className="grid gap-x-1 gap-y-2 sm:gap-x-1.5 sm:gap-y-2.5 items-end grid-cols-[repeat(var(--cols-mobile),minmax(0,1fr))] sm:grid-cols-[repeat(var(--cols-desktop),minmax(0,1fr))]"
            style={
              {
                '--cols-mobile': gridLayout.mobileCols,
                '--cols-desktop': gridLayout.desktopCols,
              } as CSSProperties
            }
          >
            {visibleCourseBars.map((bar) => {
              const lessonObj = numberedLessons.find(
                (l) => l.lessonNumber === bar.lessonNumber
              );
              const isSelected =
                lessonObj !== undefined &&
                selectedLessonIds.includes(lessonObj.lessonId);
              const isCompleted = bar.total > 0 && bar.mastered >= bar.total;
              const acc = bar.accuracyPercent;
              const unitLabel = formatUnitLabel(bar.lessonNumber, unitPrefix);
              const tone = getAccuracyBarTone(acc);

              return (
                <button
                  key={bar.lessonNumber}
                  type="button"
                  data-testid={`course-bar-${bar.lessonNumber}`}
                  aria-pressed={isSelected}
                  aria-label={
                    acc !== null
                      ? `${unitLabel} ${bar.lessonTitle}コースを選択（正答率${acc}%・定着${bar.mastered}/${bar.total}問）`
                      : `${unitLabel} ${bar.lessonTitle}コースを選択（未演習）`
                  }
                  title={
                    acc !== null
                      ? `${unitLabel}：${bar.lessonTitle}（正答率 ${acc}% [${bar.cleanAnswers}/${bar.totalAttempts}]・定着 ${bar.mastered}/${bar.total}問）`
                      : `${unitLabel}：${bar.lessonTitle}（未演習・全${bar.total}問）`
                  }
                  onMouseEnter={() => setHoveredBarNumber(bar.lessonNumber)}
                  onFocus={() => setHoveredBarNumber(bar.lessonNumber)}
                  onMouseLeave={() => setHoveredBarNumber((prev) => (prev === bar.lessonNumber ? null : prev))}
                  onBlur={() => setHoveredBarNumber((prev) => (prev === bar.lessonNumber ? null : prev))}
                  onClick={(e) => onCourseBarClick(bar.lessonNumber, e.shiftKey)}
                  className={`group flex flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${
                    isSelected
                      ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/16 ring-1 ring-[#245BDB] dark:ring-[#5B87F5]'
                      : 'hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229]'
                  }`}
                >
                  <span
                    className={`font-mono text-[9px] sm:text-[10px] font-bold tabular-nums leading-none ${tone.textClass}`}
                  >
                    {acc !== null ? `${acc}%` : '—'}
                  </span>
                  <div className="relative w-full max-w-[44px] mx-auto h-11 sm:h-12 rounded-[4px] bg-[#E8EAE6] dark:bg-[#2A2E35] overflow-hidden">
                    {acc !== null && (
                      <div
                        className={`absolute inset-x-0 bottom-0 h-full ${tone.barClass} origin-bottom transition-transform duration-200`}
                        style={{
                          transform: `scaleY(${Math.max(0.08, acc / 100)})`,
                        }}
                      />
                    )}
                    {isCompleted && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-1 flex justify-center text-[#1F3506]"
                      >
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[11px] tabular-nums leading-none ${
                      isSelected
                        ? 'font-bold text-[#245BDB] dark:text-[#8AB0F8]'
                        : isCompleted
                          ? 'font-bold text-[#3D6E0A] dark:text-[#C7F36B]'
                          : 'text-[#5F6368] dark:text-[#9AA0A6] group-hover:text-[#202124] dark:group-hover:text-[#F3F4F2]'
                    }`}
                  >
                    {bar.lessonNumber}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Zone 3: Compact Rule + Difficulty Strip + Collapsible Detailed Options */}
      <div className="pt-5 border-t border-[#E8EAE6] dark:border-[#2A2E35] space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Compact 1-Row Rule Segmented Control */}
            <div
              role="group"
              aria-label="出題数・ルール"
              className="inline-flex items-center gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-xl"
            >
              {RULE_OPTIONS.map((opt) => {
                const active = gameRule === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`typing-rule-${opt.id}`}
                    onClick={() => onChangeGameRule(opt.id)}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                        : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                    }`}
                  >
                    {opt.id === 'count-all' && activeSingleCourse
                      ? 'コース全問'
                      : opt.label}
                  </button>
                );
              })}
            </div>

            {/* Difficulty Segmented Control (Normal vs High-Level Aliases) */}
            <div
              role="group"
              aria-label="難易度（別名出題ルール）"
              className="inline-flex items-center gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-xl"
            >
              <button
                type="button"
                aria-pressed={difficulty === 'normal'}
                data-testid="typing-difficulty-normal"
                onClick={() => onChangeDifficulty('normal')}
                className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  difficulty === 'normal'
                    ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                }`}
              >
                普通
              </button>
              <button
                type="button"
                aria-pressed={difficulty === 'high'}
                data-testid="typing-difficulty-high"
                onClick={() => onChangeDifficulty('high')}
                className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  difficulty === 'high'
                    ? 'bg-[#FF885E] text-[#202124] font-bold shadow-xs'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                }`}
              >
                ハイレベル
              </button>
            </div>
          </div>

          {/* Quiet Options Disclosure Button with Live Summary */}
          <button
            type="button"
            data-testid="typing-options-toggle"
            aria-expanded={showOptions}
            onClick={onToggleShowOptions}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] transition-colors whitespace-nowrap"
          >
            <span>
              {activeOrderLabel} · {activeFilterLabel}
              {memoryRequeue ? ' · コース最後再出題' : ''}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                showOptions ? 'rotate-180 text-[#202124] dark:text-[#F3F4F2]' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        </div>

        {aliasCardsInScope > 0 && (
          <p
            data-testid="typing-alias-mode-hint"
            className="text-xs text-[#5F6368] dark:text-[#9AA0A6]"
          >
            {difficulty === 'high' ? (
              <span>
                <strong className="font-bold text-[#B8421B] dark:text-[#FF885E]">
                  ハイレベル
                </strong>
                ：別名のある{aliasCardsInScope}問は
                <strong className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  本名＋別名の両方
                </strong>
                を入力（順不同OK · +{HIGH_LEVEL_ALIAS_EXTRA_BONUS}pt）
              </span>
            ) : (
              <span>
                別名のある{aliasCardsInScope}問は本名・別名の
                <strong className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  どちらか
                </strong>
                で正解
              </span>
            )}
          </p>
        )}

        {/* Expandable Detailed Options (collapsed by default for calm start screen) */}
        {showOptions && (
          <div
            data-testid="typing-options-panel"
            className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    出題形式{' '}
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      [Q]
                    </span>
                  </span>
                  <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                    語句 {termCount} · 長文 {clozeCount}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="出題形式フィルター"
                  className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg"
                >
                  {FILTER_OPTIONS.map((opt) => {
                    const active = questionFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={`typing-filter-${opt.id}`}
                        onClick={() => onChangeQuestionFilter(opt.id)}
                        className={`px-2 py-1.5 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    出題順{' '}
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      [O]
                    </span>
                  </span>
                  {orderMode === 'lesson' && safeLessonCursor > 0 && (
                    <button
                      type="button"
                      onClick={() => onChangeLessonCursor(0)}
                      className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline font-medium"
                    >
                      1問目に戻す [0]
                    </button>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="出題順"
                  className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg"
                >
                  {orderOptionsForSubject.map((opt) => {
                    const active = orderMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={`typing-order-${opt.id}`}
                        onClick={() => onChangeOrderMode(opt.id)}
                        className={`px-2 py-1.5 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-300">
              <button
                type="button"
                aria-pressed={memoryRequeue}
                data-testid="typing-requeue-toggle"
                onClick={onToggleMemoryRequeue}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  [M]
                </span>
                <span>コース最後にも再出題：</span>
                <strong
                  className={
                    memoryRequeue
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }
                >
                  {memoryRequeue ? 'オン' : 'オフ'}
                </strong>
              </button>

              <button
                type="button"
                aria-pressed={typingSfx}
                onClick={onToggleTypingSfx}
                className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  [S]
                </span>
                <span>効果音：</span>
                <strong
                  className={
                    typingSfx
                      ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                      : 'text-[#5F6368] dark:text-[#9AA0A6]'
                  }
                >
                  {typingSfx ? 'オン' : 'オフ'}
                </strong>
              </button>
            </div>
          </div>
        )}

        {/* Minimal Keyboard Whisper */}
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          <span className="font-mono text-slate-500 dark:text-slate-400">Enter</span> 開始 ·{' '}
          <span className="font-mono text-slate-500 dark:text-slate-400">←/→</span> {unitNoun}切替 ·{' '}
          <span className="font-mono text-slate-500 dark:text-slate-400">H</span> 難易度 ·{' '}
          <span className="font-mono text-slate-500 dark:text-slate-400">L</span> 範囲指定 ·{' '}
          <span className="font-mono text-slate-500 dark:text-slate-400">E</span> オプション
        </p>
      </div>
    </section>
  );
}
