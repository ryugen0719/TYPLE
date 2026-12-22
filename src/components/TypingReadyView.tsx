import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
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

function getPreviewSlotCount(card: QaCard | null): number {
  if (!card) return 4;
  const reading = (card.reading || card.answer || '').replace(/\s+/g, '');
  return Math.max(3, Math.min(8, reading.length || 4));
}

function formatPreviewQuestion(card: QaCard): string {
  const cleaned = card.question.trim();
  if (cleaned.length <= 76) return cleaned;
  return `${cleaned.slice(0, 75)}…`;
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
  previewCard?: QaCard | null;
  firstCardByLessonNumber?: Record<number, QaCard>;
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
  previewCard = null,
  firstCardByLessonNumber = {},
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

  const startActionTitle =
    gameRule === 'time-60' ? '60秒チャレンジ' : 'はじめる';

  const startScopeMeta =
    gameRule === 'time-60'
      ? ''
      : orderMode === 'lesson' &&
          gameRule !== 'count-all' &&
          eligibleCardsCount > effectiveRoundCount
        ? `#${startNum}–${endNum}`
        : `${effectiveRoundCount}問`;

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

  // Dynamic live preview card: hovering a course tile peeks at its real first card!
  const displayedPreviewCard =
    hoveredBarNumber !== null
      ? firstCardByLessonNumber[hoveredBarNumber] ?? previewCard
      : previewCard;
  const slotCount = getPreviewSlotCount(displayedPreviewCard);

  // 10 visual daily rhythm pips (pure visual momentum, echoing TYPLE brand cadence)
  const DAILY_PIPS = 10;
  const filledDailyPips = Math.min(
    DAILY_PIPS,
    Math.floor(
      (progress.todayCleared / Math.max(1, progress.dailyGoal)) * DAILY_PIPS
    )
  );
  const dailyGoalReached = progress.todayCleared >= progress.dailyGoal;

  return (
    <section
      aria-label="タイピング演習準備"
      data-testid="typing-ready-screen"
      className="w-full max-w-3xl mx-auto flex flex-col justify-center gap-6 py-2"
    >
      {/* Subject & Material Switcher */}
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

      {/* Zone 1: Clean Title + Visual Rhythm Momentum + Instant-Flow Preview Launchpad */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="space-y-1 min-w-0">
            <span
              data-testid="typle-tagline"
              className="block font-display text-xs font-bold tracking-[0.04em] text-[#245BDB] dark:text-[#8AB0F8]"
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
            <h1
              data-testid="active-course-caption"
              className="font-display text-2xl sm:text-3xl font-extrabold text-[#202124] dark:text-[#F3F4F2] leading-[1.2] tracking-[-0.025em] [text-wrap:balance]"
            >
              {activeSingleCourse
                ? `${activeCourseLabel}：${activeSingleCourse.lessonTitle}`
                : isFinalSummaryMode
                  ? activeSubject.name
                  : rangeSummary}
            </h1>
          </div>

          {/* Visual Daily Rhythm Pips + Compact Telemetry */}
          <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
            <div
              aria-hidden="true"
              className="flex items-center gap-1"
            >
              {Array.from({ length: DAILY_PIPS }, (_, idx) => {
                const lit = idx < filledDailyPips;
                return (
                  <span
                    key={idx}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      lit
                        ? dailyGoalReached
                          ? 'w-3.5 bg-[#94D82D] dark:bg-[#C7F36B]'
                          : 'w-3 bg-[#245BDB] dark:bg-[#5B87F5]'
                        : 'w-2 bg-[#E2E5DF] dark:bg-[#2A2E35]'
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              <span data-testid="typing-daily-progress">
                今日{' '}
                <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  {progress.todayCleared}/{progress.dailyGoal}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                ·
              </span>
              <span data-testid="typing-range-mastery">
                定着{' '}
                <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  {masteryStats.masteredCount}/{masteryStats.totalCount}
                </strong>
              </span>
              {completedCoursesCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                    ·
                  </span>
                  <strong className="font-mono font-semibold text-[#3D6E0A] dark:text-[#C7F36B]">
                    {completedCoursesCount}/{allCourseBars.length}単元
                  </strong>
                </>
              )}
              {activeBestScore > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                    ·
                  </span>
                  <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                    {activeBestScore.toLocaleString()}pt
                  </strong>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Tactile Instant-Flow Preview Launchpad */}
        {eligibleCardsCount > 0 ? (
          <div
            data-testid="ready-preview-card"
            className="group relative rounded-2xl border border-[#E4E7E0] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] p-5 sm:p-6 shadow-[0_12px_32px_-22px_rgba(32,33,36,0.22)] dark:shadow-[0_16px_38px_-22px_rgba(0,0,0,0.6)] hover:border-[#245BDB]/40 dark:hover:border-[#5B87F5]/45 transition-all"
          >
            {/* Interactive Question Tease Surface (clicking anywhere starts immediately) */}
            <button
              type="button"
              onClick={onStartDefaultRound}
              aria-label={`${startActionTitle}（プレビュー問題からすぐ開始）`}
              className="w-full text-left block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] rounded-xl"
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-[#C7F36B] ring-2 ring-[#C7F36B]/30 shrink-0"
                  />
                  <span className="font-mono text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] truncate">
                    {hoveredBar
                      ? `${formatUnitLabel(hoveredBar.lessonNumber, unitPrefix)} · ${hoveredBar.lessonTitle}`
                      : displayedPreviewCard?.lessonNumber !== null &&
                          displayedPreviewCard?.lessonNumber !== undefined
                        ? `${formatUnitLabel(displayedPreviewCard.lessonNumber, unitPrefix)} · #${startNum}`
                        : `#${startNum}`}
                  </span>
                </div>
                {displayedPreviewCard && (
                  <span className="font-mono text-[11px] text-[#9AA0A6] dark:text-[#6B7280] shrink-0">
                    {displayedPreviewCard.questionType === 'cloze'
                      ? '穴埋め'
                      : '一問一答'}
                  </span>
                )}
              </div>

              {displayedPreviewCard && (
                <p className="font-reading text-base sm:text-[18px] font-medium text-[#202124] dark:text-[#F3F4F2] leading-[1.68] min-h-[3.2rem]">
                  {formatPreviewQuestion(displayedPreviewCard)}
                </p>
              )}

              {/* Tactile Keycap Answer Slots with Breathing Caret */}
              <div
                aria-hidden="true"
                className="mt-4 flex items-center gap-1.5"
              >
                {Array.from({ length: slotCount }, (_, idx) => (
                  <span
                    key={idx}
                    className={`inline-flex items-center justify-center w-7 h-8 sm:w-8 sm:h-9 rounded-lg border transition-all duration-150 ${
                      idx === 0
                        ? 'border-[#245BDB]/60 dark:border-[#5B87F5]/65 bg-[#245BDB]/6 dark:bg-[#5B87F5]/12 shadow-[0_2px_0_0_rgba(36,91,219,0.18)] group-hover:border-[#245BDB] dark:group-hover:border-[#5B87F5]'
                        : 'border-[#E6E9E2] dark:border-[#2D323B] bg-[#F7F8F5] dark:bg-[#14171C] shadow-[0_2px_0_0_rgba(32,33,36,0.05)] dark:shadow-[0_2px_0_0_rgba(0,0,0,0.3)] group-hover:-translate-y-[1px]'
                    }`}
                    style={
                      idx > 0
                        ? { transitionDelay: `${idx * 18}ms` }
                        : undefined
                    }
                  >
                    {idx === 0 ? (
                      <span className="w-[2px] h-4 rounded-full bg-[#245BDB] dark:bg-[#8AB0F8] animate-caret-breathe" />
                    ) : (
                      <span className="w-2 h-[2px] rounded-full bg-[#D2D6CE] dark:bg-[#3A404B]" />
                    )}
                  </span>
                ))}
              </div>
            </button>

            {/* Primary Tactile Keycap Action Row */}
            <div className="mt-5 pt-4 border-t border-[#F0F2ED] dark:border-[#242830] flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-start="true"
                data-testid="typing-start-btn"
                onClick={onStartDefaultRound}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-2.5 min-h-[46px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm sm:text-base font-bold shadow-[0_4px_0_0_#163B94] dark:shadow-[0_4px_0_0_#3A63CC] active:translate-y-[3px] active:shadow-[0_1px_0_0_#163B94] dark:active:shadow-[0_1px_0_0_#3A63CC] transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-offset-[#1A1D22]"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>{startActionTitle}</span>
                {startScopeMeta && (
                  <span className="font-mono text-xs font-semibold opacity-80">
                    {startScopeMeta}
                  </span>
                )}
                <span className="hidden sm:inline-flex items-center gap-0.5 ml-1 px-1.5 py-0.5 rounded-md bg-white/16 dark:bg-black/15 font-mono text-[10px] font-bold">
                  <CornerDownLeft className="w-2.5 h-2.5" aria-hidden="true" />
                  <span>Enter</span>
                </span>
              </button>

              {reviewDueCount > 0 && onSwitchToReview ? (
                <button
                  type="button"
                  data-testid="typing-open-review-btn"
                  onClick={onSwitchToReview}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[46px] rounded-xl border border-[#FF885E]/45 bg-[#FF885E]/10 text-sm font-bold text-[#B8421B] dark:text-[#FF885E] hover:bg-[#FF885E]/18 active:translate-y-[1px] transition-all whitespace-nowrap shrink-0"
                >
                  <Layers className="w-4 h-4" aria-hidden="true" />
                  <span>復習 {reviewDueCount}</span>
                </button>
              ) : weakCardsInScope.length > 0 ? (
                <button
                  type="button"
                  data-testid="typing-weak-drill-btn"
                  onClick={onStartWeakDrill}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[46px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#14171C] text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] active:translate-y-[1px] transition-all whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#B8421B] dark:text-[#FF885E]" aria-hidden="true" />
                  <span>苦手 {weakCardsInScope.length}</span>
                </button>
              ) : null}

              {activeSingleCourse ? (
                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    disabled={!prevCourse}
                    onClick={() => prevCourse && onSelectSingleCourse(prevCourse.lessonId)}
                    aria-label={`前の${unitNoun}コースへ`}
                    className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    <span>前</span>
                  </button>
                  <button
                    type="button"
                    disabled={!nextCourse}
                    onClick={() => nextCourse && onSelectSingleCourse(nextCourse.lessonId)}
                    aria-label={`次の${unitNoun}コースへ`}
                    className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
                  >
                    <span>次</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : isFinalSummaryMode && recommendedNextCourse ? (
                <button
                  type="button"
                  data-testid="start-recommended-course-btn"
                  onClick={() => onSelectSingleCourse(recommendedNextCourse.lessonId)}
                  className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:bg-[#245BDB]/8 dark:hover:bg-[#5B87F5]/14 transition-colors whitespace-nowrap shrink-0 ml-auto"
                >
                  <span>
                    {formatUnitLabel(recommendedNextCourse.lessonNumber, unitPrefix)}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] px-5 py-6 flex items-center justify-between gap-3">
            <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
              条件に合う問題がありません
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
      </div>

      {/* Zone 2: Tactile Stepping-Stone Course Board */}
      {allCourseBars.length > 0 && (
        <div
          data-testid="typing-lesson-bar-chart"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2] whitespace-nowrap">
                {unitNoun}
              </span>
              <span
                data-testid="course-bar-preview-caption"
                className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate"
              >
                {hoveredBar ? (
                  <>
                    <strong className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                      {formatUnitLabel(hoveredBar.lessonNumber, unitPrefix)} · {hoveredBar.lessonTitle}
                    </strong>
                    {hoveredBar.accuracyPercent !== null && (
                      <span className="font-mono ml-1.5">
                        {hoveredBar.accuracyPercent}%
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-mono opacity-75">
                    {allCourseBars.length}
                  </span>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                className={`px-2.5 py-1 min-h-[28px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  isFinalSummaryMode
                    ? 'bg-[#245BDB] dark:bg-[#5B87F5] text-white dark:text-[#121417]'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830]'
                }`}
              >
                全範囲
              </button>
              <button
                type="button"
                data-testid="ready-open-range-btn"
                onClick={onOpenRange}
                className="inline-flex items-center gap-1 px-2 py-1 min-h-[28px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#245BDB] dark:hover:text-[#8AB0F8] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>範囲</span>
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label={`${unitNoun}コース選択`}
            className="grid gap-1.5 sm:gap-2 items-end grid-cols-[repeat(var(--cols-mobile),minmax(0,1fr))] sm:grid-cols-[repeat(var(--cols-desktop),minmax(0,1fr))]"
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
              const isRecommended =
                isFinalSummaryMode &&
                recommendedNextCourse?.lessonNumber === bar.lessonNumber;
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
                      ? `${unitLabel}：${bar.lessonTitle}（正答率 ${acc}%・定着 ${bar.mastered}/${bar.total}問）`
                      : `${unitLabel}：${bar.lessonTitle}（全${bar.total}問）`
                  }
                  onMouseEnter={() => setHoveredBarNumber(bar.lessonNumber)}
                  onFocus={() => setHoveredBarNumber(bar.lessonNumber)}
                  onMouseLeave={() =>
                    setHoveredBarNumber((prev) =>
                      prev === bar.lessonNumber ? null : prev
                    )
                  }
                  onBlur={() =>
                    setHoveredBarNumber((prev) =>
                      prev === bar.lessonNumber ? null : prev
                    )
                  }
                  onClick={(e) => onCourseBarClick(bar.lessonNumber, e.shiftKey)}
                  className={`group relative flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${
                    isSelected
                      ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/18 ring-1.5 ring-[#245BDB] dark:ring-[#5B87F5] shadow-[0_3px_10px_-4px_rgba(36,91,219,0.28)]'
                      : 'bg-white/70 dark:bg-[#1A1D22]/75 border border-[#E8EAE6]/80 dark:border-[#2A2E35]/80 hover:bg-white dark:hover:bg-[#1F232B] hover:border-[#CFD4CB] dark:hover:border-[#3A404B]'
                  }`}
                >
                  <div className="relative w-full max-w-[40px] mx-auto h-9 sm:h-10 rounded-md bg-[#EEF0EB] dark:bg-[#242830] overflow-hidden">
                    {acc !== null && (
                      <div
                        className={`absolute inset-x-0 bottom-0 h-full ${tone.barClass} origin-bottom transition-transform duration-300`}
                        style={{
                          transform: `scaleY(${Math.max(0.12, acc / 100)})`,
                        }}
                      />
                    )}
                    {isCompleted ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-1 flex justify-center text-[#1F3506]"
                      >
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    ) : isRecommended && acc === null ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#C7F36B] ring-1 ring-[#3D6E0A]/25"
                      />
                    ) : null}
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

      {/* Zone 3: Calm Single-Row Rule & Difficulty Strip + Quiet Options Disclosure */}
      <div className="pt-4 border-t border-[#E8EAE6] dark:border-[#2A2E35] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Compact 1-Row Rule Segmented Control */}
            <div
              role="group"
              aria-label="出題数・ルール"
              className="inline-flex items-center gap-0.5 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-xl"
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
                    className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                        : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                    }`}
                  >
                    {opt.id === 'count-all' && activeSingleCourse
                      ? '全問'
                      : opt.label}
                  </button>
                );
              })}
            </div>

            {/* Difficulty Segmented Control */}
            <div
              role="group"
              aria-label="難易度"
              className="inline-flex items-center gap-0.5 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-xl"
            >
              <button
                type="button"
                aria-pressed={difficulty === 'normal'}
                data-testid="typing-difficulty-normal"
                onClick={() => onChangeDifficulty('normal')}
                className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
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
                className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  difficulty === 'high'
                    ? 'bg-[#FF885E] text-[#202124] font-bold shadow-xs'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                }`}
              >
                ハイレベル
              </button>
            </div>
          </div>

          {/* Quiet Options Disclosure */}
          <button
            type="button"
            data-testid="typing-options-toggle"
            aria-expanded={showOptions}
            onClick={onToggleShowOptions}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] transition-colors whitespace-nowrap"
          >
            <span>
              {activeOrderLabel} · {activeFilterLabel}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                showOptions ? 'rotate-180 text-[#202124] dark:text-[#F3F4F2]' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Expandable Detailed Options (collapsed by default for calm, airy start screen) */}
        {showOptions && (
          <div
            data-testid="typing-options-panel"
            className="pt-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] space-y-4 animate-card-enter"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#202124] dark:text-[#E5E7EB]">
                    出題形式{' '}
                    <span className="font-mono text-[11px] text-[#9AA0A6]">
                      [Q]
                    </span>
                  </span>
                  <span className="text-[#9AA0A6] tabular-nums">
                    語句 {termCount} · 長文 {clozeCount}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="出題形式フィルター"
                  className="grid grid-cols-3 gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] rounded-lg"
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
                            ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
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
                  <span className="font-medium text-[#202124] dark:text-[#E5E7EB]">
                    出題順{' '}
                    <span className="font-mono text-[11px] text-[#9AA0A6]">
                      [O]
                    </span>
                  </span>
                  {orderMode === 'lesson' && safeLessonCursor > 0 && (
                    <button
                      type="button"
                      onClick={() => onChangeLessonCursor(0)}
                      className="text-[11px] text-[#245BDB] dark:text-[#8AB0F8] hover:underline font-medium"
                    >
                      1問目に戻す [0]
                    </button>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="出題順"
                  className="grid grid-cols-3 gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] rounded-lg"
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
                            ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              <button
                type="button"
                aria-pressed={memoryRequeue}
                data-testid="typing-requeue-toggle"
                onClick={onToggleMemoryRequeue}
                className="inline-flex items-center gap-1.5 hover:text-[#202124] dark:hover:text-[#F3F4F2] transition-colors"
              >
                <span className="font-mono text-[11px] opacity-70">[M]</span>
                <span>コース最後再出題：</span>
                <strong
                  className={
                    memoryRequeue
                      ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                      : 'opacity-70'
                  }
                >
                  {memoryRequeue ? 'オン' : 'オフ'}
                </strong>
              </button>

              <button
                type="button"
                aria-pressed={typingSfx}
                onClick={onToggleTypingSfx}
                className="inline-flex items-center gap-1.5 hover:text-[#202124] dark:hover:text-[#F3F4F2] transition-colors"
              >
                <span className="font-mono text-[11px] opacity-70">[S]</span>
                <span>効果音：</span>
                <strong
                  className={
                    typingSfx
                      ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                      : 'opacity-70'
                  }
                >
                  {typingSfx ? 'オン' : 'オフ'}
                </strong>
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
                    ：別名のある{aliasCardsInScope}問は本名＋別名の両方入力（+{HIGH_LEVEL_ALIAS_EXTRA_BONUS}pt）
                  </span>
                ) : (
                  <span>
                    別名のある{aliasCardsInScope}問は本名・別名のどちらかで正解
                  </span>
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
