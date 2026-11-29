import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  Clock,
  Layers,
  Play,
  Search,
} from 'lucide-react';
import type {
  LessonSummary,
  MaterialSource,
  QaCard,
  SubjectDeckDefinition,
} from '../types/qa';
import { formatUnitLabel, formatUnitNoun } from '../utils/studyEngine';
import { DEFAULT_DECK_ID, formatDeckFullLabel } from '../utils/customDecks';
import { getAccuracyBarTone } from '../utils/typingCardUtils';
import {
  buildCoursePages,
  matchesCourseQuery,
} from '../utils/coursePagination';
import {
  buildDailyStudyHistory,
  buildLessonMasteryBars,
  getCardMemoryLevel,
  getMemoryLevelLabel,
  getRangeMasteryStats,
  getRecentlyStudiedCards,
  type CardMemoryLevel,
  type LessonMasteryBar,
  type TypingGameRule,
  type TypingProgressStore,
} from '../utils/typingProgress';
import { getAnkiReviewBuckets } from '../utils/ankiSrs';
import { CoursePageSwitcher } from './CoursePageSwitcher';
import { SubjectSwitcherBar } from './SubjectSwitcherBar';

interface LearningProgressStageProps {
  allCards: QaCard[];
  lessons: LessonSummary[];
  subjects?: SubjectDeckDefinition[];
  activeSubject?: SubjectDeckDefinition;
  lastDeckBySource?: Partial<Record<MaterialSource, string>>;
  lastDeckBySubject?: Record<string, string>;
  onSelectSubject?: (subjectId: string) => void;
  onOpenMaterials?: (initialTab?: MaterialSource) => void;
  onOpenDeckStudio?: (mode?: 'editor' | 'import') => void;
  progress: TypingProgressStore;
  onStartLesson: (lessonId: string) => void;
  onStartAllRange: () => void;
  onSwitchToReview: () => void;
}

type LessonChartMetric = 'accuracy' | 'mastery';
type ProgressSubTab = 'history' | 'courses';
type RunFilter = 'all' | 'course' | 'time-60';
type RunSubjectScope = 'all' | 'active';

const LEVEL_META: {
  level: CardMemoryLevel;
  label: string;
  barClass: string;
  swatchClass: string;
}[] = [
  {
    level: 4,
    label: 'Lv.4 完全定着',
    barClass: 'bg-[#94D82D] dark:bg-[#C7F36B]',
    swatchClass: 'bg-[#94D82D] dark:bg-[#C7F36B]',
  },
  {
    level: 3,
    label: 'Lv.3 定着',
    barClass: 'bg-[#C7F36B] dark:bg-[#9BE03B]',
    swatchClass: 'bg-[#C7F36B] dark:bg-[#9BE03B]',
  },
  {
    level: 2,
    label: 'Lv.2 記憶中',
    barClass: 'bg-[#245BDB] dark:bg-[#5B87F5]',
    swatchClass: 'bg-[#245BDB] dark:bg-[#5B87F5]',
  },
  {
    level: 1,
    label: 'Lv.1 学習中',
    barClass: 'bg-[#91B0F4] dark:bg-[#3B5CA8]',
    swatchClass: 'bg-[#91B0F4] dark:bg-[#3B5CA8]',
  },
  {
    level: 0,
    label: '未学習',
    barClass: 'bg-[#E8EAE6] dark:bg-[#2A2E35]',
    swatchClass: 'bg-[#E8EAE6] dark:bg-[#2A2E35]',
  },
];

function formatRuleLabel(rule: TypingGameRule): string {
  switch (rule) {
    case 'time-60':
      return '60秒演習';
    case 'count-10':
      return '10問';
    case 'count-20':
      return '20問';
    case 'count-all':
      return '全問';
  }
}

function formatTimestampShort(epochMs: number): string {
  const d = new Date(epochMs);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

export function LearningProgressStage({
  allCards,
  lessons,
  subjects = [],
  activeSubject,
  lastDeckBySource,
  lastDeckBySubject,
  onSelectSubject,
  onOpenMaterials,
  onOpenDeckStudio,
  progress,
  onStartLesson,
  onStartAllRange,
  onSwitchToReview,
}: LearningProgressStageProps) {
  const unitPrefix = activeSubject?.unitPrefix ?? '授業';
  const unitNoun = formatUnitNoun(unitPrefix);
  const [chartMetric, setChartMetric] = useState<LessonChartMetric>('accuracy');
  const [activeSubTab, setActiveSubTab] = useState<ProgressSubTab>('history');
  const [runFilter, setRunFilter] = useState<RunFilter>('all');
  const [runSubjectScope, setRunSubjectScope] = useState<RunSubjectScope>('all');
  const [focusedLessonNumber, setFocusedLessonNumber] = useState<number | null>(
    null
  );
  const [chartPageIndex, setChartPageIndex] = useState(0);
  const [showAllBars, setShowAllBars] = useState(false);
  const [courseSearch, setCourseSearch] = useState('');

  useEffect(() => {
    setFocusedLessonNumber(null);
    setChartPageIndex(0);
    setShowAllBars(false);
    setCourseSearch('');
  }, [activeSubject?.id]);

  const stats = useMemo(
    () => getRangeMasteryStats(allCards, progress),
    [allCards, progress]
  );

  const reviewBuckets = useMemo(
    () => getAnkiReviewBuckets(allCards, progress),
    [allCards, progress]
  );

  const lessonBars = useMemo(
    () => buildLessonMasteryBars(allCards, progress),
    [allCards, progress]
  );

  const dailyHistory = useMemo(
    () => buildDailyStudyHistory(progress, 14),
    [progress]
  );

  const recentlyStudied = useMemo(
    () => getRecentlyStudiedCards(allCards, progress, 12),
    [allCards, progress]
  );

  const overallAccuracy = useMemo(() => {
    let attempts = 0;
    let clean = 0;
    for (const bar of lessonBars) {
      attempts += bar.totalAttempts;
      clean += bar.cleanAnswers;
    }
    return {
      attempts,
      clean,
      percent: attempts > 0 ? Math.round((clean / attempts) * 100) : null,
    };
  }, [lessonBars]);

  const levelCounts = useMemo(() => {
    const counts: Record<CardMemoryLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const card of allCards) {
      const lvl = getCardMemoryLevel(progress.cardRecords[card.id]);
      counts[lvl] += 1;
    }
    return counts;
  }, [allCards, progress]);

  const dailyGoalRatio = Math.min(
    1,
    progress.todayCleared / Math.max(1, progress.dailyGoal)
  );
  const dailyGoalReached = progress.todayCleared >= progress.dailyGoal;

  const historySummary = useMemo(() => {
    let sumCleared = 0;
    let activeDays = 0;
    let maxCleared = 0;
    for (const day of dailyHistory) {
      sumCleared += day.cleared;
      if (day.cleared > 0) activeDays += 1;
      if (day.cleared > maxCleared) maxCleared = day.cleared;
    }
    return {
      sumCleared,
      activeDays,
      maxCleared: Math.max(maxCleared, progress.dailyGoal, 10),
    };
  }, [dailyHistory, progress.dailyGoal]);

  const filteredRuns = useMemo(() => {
    let runs = progress.recentRuns ?? [];
    if (runSubjectScope === 'active' && activeSubject) {
      runs = runs.filter(
        (r) =>
          r.subjectId === activeSubject.id ||
          (!r.subjectId && activeSubject.id === DEFAULT_DECK_ID)
      );
    }
    if (runFilter === 'all') return runs;
    if (runFilter === 'time-60') {
      return runs.filter((r) => r.rule === 'time-60');
    }
    return runs.filter((r) => r.rule !== 'time-60');
  }, [activeSubject, progress.recentRuns, runFilter, runSubjectScope]);

  const lessonByNumber = useMemo(() => {
    const map = new Map<number, LessonSummary>();
    for (const l of lessons) {
      if (l.lessonNumber !== null) {
        map.set(l.lessonNumber, l);
      }
    }
    return map;
  }, [lessons]);

  const focusedLessonBar: LessonMasteryBar | null = useMemo(() => {
    if (focusedLessonNumber === null) return null;
    return lessonBars.find((b) => b.lessonNumber === focusedLessonNumber) ?? null;
  }, [lessonBars, focusedLessonNumber]);

  const practicedLessonCount = useMemo(
    () => lessonBars.filter((b) => b.totalAttempts > 0).length,
    [lessonBars]
  );

  const unitRangeCaption = useMemo(() => {
    if (lessonBars.length === 0) return `全${unitNoun}`;
    const first = lessonBars[0].lessonNumber;
    const last = lessonBars[lessonBars.length - 1].lessonNumber;
    if (first === last) return formatUnitLabel(first, unitPrefix);
    return `${formatUnitLabel(first, unitPrefix)}〜${formatUnitLabel(last, unitPrefix)}`;
  }, [lessonBars, unitNoun, unitPrefix]);

  const useChartPagination = lessonBars.length > 16;
  const chartPages = useMemo(
    () =>
      useChartPagination
        ? buildCoursePages(lessonBars, 12, unitPrefix)
        : [],
    [lessonBars, unitPrefix, useChartPagination]
  );
  const safeChartPageIndex = Math.max(
    0,
    Math.min(Math.max(0, chartPages.length - 1), chartPageIndex)
  );
  const canShowPanoramicAll = useChartPagination && lessonBars.length <= 24;
  const isShowingAllBars =
    !useChartPagination || (canShowPanoramicAll && showAllBars);
  const visibleChartBars = isShowingAllBars
    ? lessonBars
    : chartPages[safeChartPageIndex]?.items ?? lessonBars;
  const useScrollableBars = visibleChartBars.length > 15;

  const filteredDetailBars = useMemo(
    () =>
      lessonBars.filter((bar) =>
        matchesCourseQuery(bar, courseSearch, unitPrefix)
      ),
    [lessonBars, courseSearch, unitPrefix]
  );

  return (
    <section
      aria-label="学習進捗と履歴"
      data-testid="typle-progress-stage"
      className="w-full max-w-4xl mx-auto flex flex-col gap-9 py-4 animate-card-enter"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="font-display text-xs font-bold tracking-[0.14em] text-[#5F6368] dark:text-[#9AA0A6]">
            PROGRESS &amp; LEARNING HISTORY
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tracking-tight [text-wrap:balance]">
            学習の進捗と履歴
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {reviewBuckets.dueNow.length > 0 && (
            <button
              type="button"
              onClick={onSwitchToReview}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#FF885E]/50 bg-[#FF885E]/10 text-sm font-bold text-[#B8421B] dark:text-[#FF885E] hover:bg-[#FF885E]/18 transition-colors whitespace-nowrap"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>復習待ち（{reviewBuckets.dueNow.length}問）</span>
            </button>
          )}
          <button
            type="button"
            onClick={onStartAllRange}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>タイピングを始める</span>
          </button>
        </div>
      </div>

      {/* Subject & Material Switcher Strip (Per-material unit progress, global daily history) */}
      {subjects.length > 0 && onSelectSubject && (
        <SubjectSwitcherBar
          subjects={subjects}
          activeSubjectId={activeSubject?.id ?? ''}
          lastDeckBySource={lastDeckBySource}
          lastDeckBySubject={lastDeckBySubject}
          onSelectSubject={onSelectSubject}
          onOpenMaterials={onOpenMaterials}
          onOpenDeckStudio={onOpenDeckStudio}
          variant="compact"
          testIdPrefix="progress"
          ariaLabel="進捗を表示する教科"
          className="-mt-4"
        />
      )}

      {/* Unboxed 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-6 border-y border-[#E8EAE6] dark:border-[#2A2E35]">
        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            通算正答率
          </span>
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="progress-overall-accuracy"
              className="font-mono text-3xl sm:text-4xl font-bold text-[#245BDB] dark:text-[#5B87F5] tabular-nums"
            >
              {overallAccuracy.percent !== null ? overallAccuracy.percent : '—'}
              {overallAccuracy.percent !== null && (
                <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                  %
                </span>
              )}
            </span>
          </div>
          <span className="block text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
            {overallAccuracy.attempts > 0
              ? `${overallAccuracy.clean}/${overallAccuracy.attempts}回 · ${practicedLessonCount}単元`
              : '未演習'}
          </span>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            全体定着率
          </span>
          <span
            data-testid="progress-mastery-pct"
            className="block font-mono text-3xl sm:text-4xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums"
          >
            {stats.percent}
            <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
              %
            </span>
          </span>
          <span className="block text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
            {stats.masteredCount} / {stats.totalCount}問
          </span>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            今日のクリア
          </span>
          <span className="block font-mono text-3xl sm:text-4xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {progress.todayCleared}
            <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
              /{progress.dailyGoal}
            </span>
          </span>
          <span className="block text-xs font-medium text-[#3D6E0A] dark:text-[#C7F36B]">
            {dailyGoalReached
              ? '今日の目標達成'
              : `あと ${progress.dailyGoal - progress.todayCleared}問`}
          </span>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            連続学習
          </span>
          <span className="block font-mono text-3xl sm:text-4xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {progress.streakDays}
            <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
              日
            </span>
          </span>
          <span className="block text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
            累計 {progress.totalCleared.toLocaleString()}問 · {progress.totalRounds}回
          </span>
        </div>
      </div>

      {/* Per-Lesson Accuracy & Mastery Vertical Bar Chart (Reflects 全範囲 Runs Automatically!) */}
      <div
        data-testid="lesson-accuracy-chart"
        className="space-y-4 rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#FFFFFF] dark:bg-[#1A1D22] p-5 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <BarChart3
                className="w-4 h-4 text-[#245BDB] dark:text-[#5B87F5]"
                aria-hidden="true"
              />
              <h2 className="font-display text-base font-bold text-[#202124] dark:text-[#F3F4F2]">
                {activeSubject ? `${formatDeckFullLabel(activeSubject)} · ` : ''}
                {chartMetric === 'accuracy'
                  ? `${unitNoun}別の正答率グラフ`
                  : `${unitNoun}別の定着率グラフ`}
              </h2>
            </div>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              「全範囲」で演習した問題も、該当する{unitNoun}（{unitRangeCaption}）ごとに自動集計されます。棒をクリックするとその{unitNoun}を開始できます。
            </p>
          </div>

          <div
            role="tablist"
            aria-label="棒グラフ指標切替"
            className="inline-flex items-center self-start p-1 rounded-xl bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMetric === 'accuracy'}
              data-testid="chart-metric-accuracy"
              onClick={() => setChartMetric('accuracy')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                chartMetric === 'accuracy'
                  ? 'bg-[#245BDB] text-white dark:bg-[#5B87F5] dark:text-[#121417]'
                  : 'text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
              }`}
            >
              正答率
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMetric === 'mastery'}
              data-testid="chart-metric-mastery"
              onClick={() => setChartMetric('mastery')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                chartMetric === 'mastery'
                  ? 'bg-[#245BDB] text-white dark:bg-[#5B87F5] dark:text-[#121417]'
                  : 'text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
              }`}
            >
              定着率
            </button>
          </div>
        </div>

        {/* Range Page Switcher for Multi-Course Decks (17+ courses) */}
        {useChartPagination && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <CoursePageSwitcher
              pages={chartPages}
              activePageIndex={safeChartPageIndex}
              onChangePage={(idx) => {
                setShowAllBars(false);
                setChartPageIndex(idx);
              }}
              showAllOption={canShowPanoramicAll}
              isAllActive={isShowingAllBars}
              onSelectAll={() => setShowAllBars(true)}
              allLabel={`全${lessonBars.length}${unitNoun}`}
              testIdPrefix="progress-chart"
              ariaLabel={`${unitNoun}別グラフの表示範囲`}
            />
            <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              表示中：{visibleChartBars.length} / 全{lessonBars.length}
              {unitNoun}
            </span>
          </div>
        )}

        {/* Interactive Chart Canvas with Dedicated Left Y-Axis Gutter */}
        <div className="pt-2 pb-1">
          <div className="grid grid-cols-[28px_1fr] sm:grid-cols-[34px_1fr] gap-1.5 sm:gap-2 items-end">
            {/* Dedicated Y-Axis Labels (Never overlap bars!) */}
            <div
              aria-hidden="true"
              className="flex flex-col justify-between h-36 mb-[22px] text-right font-mono text-[9px] sm:text-[10px] text-[#9AA0A6] tabular-nums select-none leading-none"
            >
              <span>100%</span>
              <span>50%</span>
              <span>0%</span>
            </div>

            {/* Plot Area */}
            <div className={useScrollableBars ? 'overflow-x-auto pb-1 min-w-0' : 'min-w-0'}>
              <div
                className="relative pt-5"
                style={
                  useScrollableBars
                    ? { minWidth: `${visibleChartBars.length * 30}px` }
                    : undefined
                }
              >
                {/* Subtle Horizontal Reference Lines (100% / 50% / 0%) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-5 h-36 flex flex-col justify-between"
                >
                  <div className="border-t border-dashed border-[#E8EAE6] dark:border-[#2A2E35]" />
                  <div className="border-t border-dashed border-[#E8EAE6]/80 dark:border-[#2A2E35]/80" />
                  <div className="border-t border-[#E8EAE6] dark:border-[#2A2E35]" />
                </div>

                {/* Vertical Unit Bars */}
                <div
                  className="relative z-10 grid gap-0.5 sm:gap-1.5"
                  style={{
                    gridTemplateColumns: useScrollableBars
                      ? `repeat(${Math.max(1, visibleChartBars.length)}, minmax(26px, 1fr))`
                      : `repeat(${Math.max(1, visibleChartBars.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {visibleChartBars.map((bar) => {
                    const lessonObj = lessonByNumber.get(bar.lessonNumber);
                    const valuePct =
                      chartMetric === 'accuracy'
                        ? bar.accuracyPercent
                        : bar.masteredPercent;
                    const isUntouched =
                      chartMetric === 'accuracy'
                        ? bar.accuracyPercent === null
                        : bar.attemptedCards === 0;
                    const heightPct =
                      valuePct === null ? 0 : Math.max(valuePct > 0 ? 8 : 4, valuePct);
                    const tone = getAccuracyBarTone(isUntouched ? null : valuePct);
                    const isFocused = focusedLessonNumber === bar.lessonNumber;
                    const unitLabel = formatUnitLabel(bar.lessonNumber, unitPrefix);

                    const ariaText =
                      bar.accuracyPercent !== null
                        ? `${unitLabel} ${bar.lessonTitle}：正答率 ${bar.accuracyPercent}%、定着率 ${bar.masteredPercent}%（${bar.cleanAnswers}/${bar.totalAttempts}回）`
                        : `${unitLabel} ${bar.lessonTitle}：未演習`;

                  return (
                    <button
                      key={bar.lessonNumber}
                      type="button"
                      data-testid={`lesson-bar-${bar.lessonNumber}`}
                      aria-label={ariaText}
                      onMouseEnter={() => setFocusedLessonNumber(bar.lessonNumber)}
                      onFocus={() => setFocusedLessonNumber(bar.lessonNumber)}
                      onMouseLeave={() => setFocusedLessonNumber(null)}
                      onClick={() => lessonObj && onStartLesson(lessonObj.lessonId)}
                      className={`group flex flex-col items-center focus-visible:outline-none rounded-md py-0.5 transition-colors ${
                        isFocused
                          ? 'bg-[#F7F8F5] dark:bg-[#232730]'
                          : 'hover:bg-[#F7F8F5]/80 dark:hover:bg-[#232730]/60'
                      }`}
                    >
                      {/* Top value readout */}
                      <span
                        className={`font-mono text-[8px] sm:text-[10px] font-bold tabular-nums mb-1 leading-none ${tone.textClass}`}
                      >
                        {isUntouched ? '—' : `${valuePct}`}
                        {!isUntouched && (
                          <span className="hidden sm:inline">%</span>
                        )}
                      </span>

                      {/* Bar track (h-36 = 144px) */}
                      <div className="w-full h-36 flex items-end justify-center px-0.5 sm:px-1.5">
                        <div
                          className={`w-full max-w-[26px] rounded-t-sm sm:rounded-t-md transition-all duration-300 ${
                            isUntouched
                              ? 'h-1.5 bg-[#E8EAE6] dark:bg-[#2A2E35]'
                              : `${tone.barClass} group-hover:opacity-90`
                          }`}
                          style={
                            isUntouched ? undefined : { height: `${heightPct}%` }
                          }
                        />
                      </div>

                      {/* Lesson number tick */}
                      <span
                        className={`mt-1.5 font-mono text-[10px] sm:text-[11px] font-semibold tabular-nums leading-none ${
                          isFocused
                            ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                            : 'text-[#5F6368] dark:text-[#9AA0A6]'
                        }`}
                      >
                        {bar.lessonNumber}
                      </span>
                    </button>
                  );
                })}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Legend & Focused Lesson Readout */}
        <div className="pt-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#5F6368] dark:text-[#9AA0A6]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#94D82D] dark:bg-[#C7F36B]" />
              <span>80%以上</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#245BDB] dark:bg-[#5B87F5]" />
              <span>50〜79%</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#FF885E]" />
              <span>50%未満</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#E8EAE6] dark:bg-[#2A2E35]" />
              <span>未演習</span>
            </span>
          </div>

          <div className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums min-h-[18px]">
            {focusedLessonBar ? (
              <span>
                <strong className="font-sans text-[#202124] dark:text-[#F3F4F2]">
                  {formatUnitLabel(focusedLessonBar.lessonNumber, unitPrefix)}{' '}
                  {focusedLessonBar.lessonTitle}
                </strong>
                {' · '}
                {focusedLessonBar.accuracyPercent !== null
                  ? `正答率 ${focusedLessonBar.accuracyPercent}% (${focusedLessonBar.cleanAnswers}/${focusedLessonBar.totalAttempts}) · 定着 ${focusedLessonBar.mastered}/${focusedLessonBar.total}問`
                  : `未演習（全${focusedLessonBar.total}問）`}
              </span>
            ) : (
              <span>横軸：{unitNoun}番号（{unitRangeCaption}）</span>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Navigation: Learning History vs Course Details */}
      <div className="space-y-6">
        <div
          role="tablist"
          aria-label="進捗詳細タブ"
          className="flex items-center gap-6 border-b border-[#E8EAE6] dark:border-[#2A2E35]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'history'}
            data-testid="progress-subtab-history"
            onClick={() => setActiveSubTab('history')}
            className={`relative pb-3 text-sm transition-colors whitespace-nowrap ${
              activeSubTab === 'history'
                ? 'font-bold text-[#202124] dark:text-[#F3F4F2]'
                : 'font-medium text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
            }`}
          >
            <span>学習履歴</span>
            {(progress.recentRuns?.length ?? 0) > 0 && (
              <span className="ml-1.5 font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                {progress.recentRuns?.length}
              </span>
            )}
            {activeSubTab === 'history' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'courses'}
            data-testid="progress-subtab-courses"
            onClick={() => setActiveSubTab('courses')}
            className={`relative pb-3 text-sm transition-colors whitespace-nowrap ${
              activeSubTab === 'courses'
                ? 'font-bold text-[#202124] dark:text-[#F3F4F2]'
                : 'font-medium text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
            }`}
          >
            <span>コース別詳細</span>
            <span className="ml-1.5 font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              {lessonBars.length}単元
            </span>
            {activeSubTab === 'courses' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
              />
            )}
          </button>
        </div>

        {activeSubTab === 'history' ? (
          <div data-testid="learning-history-panel" className="space-y-8">
            {/* 14-Day Daily Activity Bar Chart */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays
                    className="w-4 h-4 text-[#245BDB] dark:text-[#5B87F5]"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                    直近14日間の学習履歴
                  </h2>
                  <span className="text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                    （全科目合算）
                  </span>
                </div>
                <div className="flex items-center gap-4 font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                  <span>
                    14日間合計{' '}
                    <strong className="text-[#202124] dark:text-[#F3F4F2]">
                      {historySummary.sumCleared}問
                    </strong>
                  </span>
                  <span>
                    学習日数{' '}
                    <strong className="text-[#202124] dark:text-[#F3F4F2]">
                      {historySummary.activeDays}/14日
                    </strong>
                  </span>
                </div>
              </div>

              <div
                data-testid="daily-history-chart"
                className="rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#FFFFFF] dark:bg-[#1A1D22] p-4 sm:p-5"
              >
                <div
                  className="grid gap-1 sm:gap-1.5 items-end"
                  style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
                >
                  {dailyHistory.map((day, idx) => {
                    const heightPct =
                      day.cleared > 0
                        ? Math.max(
                            10,
                            Math.round(
                              (day.cleared / historySummary.maxCleared) * 100
                            )
                          )
                        : 0;
                    const barColor = day.goalReached
                      ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
                      : day.cleared > 0
                        ? 'bg-[#245BDB] dark:bg-[#5B87F5]'
                        : 'bg-[#E8EAE6] dark:bg-[#2A2E35]';
                    const dayNum = day.shortLabel.split('/')[1] ?? day.shortLabel;
                    const showMobileTick = day.isToday || idx % 3 === 0;

                    return (
                      <div
                        key={day.dateKey}
                        title={`${day.dateKey}（${day.weekdayLabel}）: ${day.cleared}問クリア / ${day.rounds}セッション`}
                        className="flex flex-col items-center gap-1.5 min-w-0"
                      >
                        <span
                          className={`font-mono text-[9px] sm:text-[10px] tabular-nums leading-none ${
                            day.cleared > 0
                              ? 'font-bold text-[#202124] dark:text-[#F3F4F2]'
                              : 'text-[#9AA0A6]/70 dark:text-[#6B7280]'
                          }`}
                        >
                          {day.cleared > 0 ? day.cleared : '·'}
                        </span>
                        <div className="w-full h-24 flex items-end justify-center px-0.5">
                          <div
                            className={`w-full max-w-[22px] rounded-t-sm sm:rounded-t-md transition-all duration-300 ${barColor}`}
                            style={{
                              height: day.cleared > 0 ? `${heightPct}%` : '4px',
                            }}
                          />
                        </div>
                        <span
                          className={`font-mono text-[9px] sm:text-[10px] tabular-nums leading-none whitespace-nowrap ${
                            day.isToday
                              ? 'font-bold text-[#245BDB] dark:text-[#8AB0F8]'
                              : 'text-[#5F6368] dark:text-[#9AA0A6]'
                          }`}
                        >
                          <span className="hidden sm:inline">
                            {day.isToday ? '今日' : day.shortLabel}
                          </span>
                          <span className="sm:hidden">
                            {day.isToday ? '今日' : showMobileTick ? dayNum : ''}
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 pt-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[3px] bg-[#94D82D] dark:bg-[#C7F36B]" />
                      <span>目標達成（{progress.dailyGoal}問以上）</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-[3px] bg-[#245BDB] dark:bg-[#5B87F5]" />
                      <span>学習実施日</span>
                    </span>
                  </div>
                  <span>タイピング演習・間隔反復復習の両方を記録</span>
                </div>
              </div>
            </div>

            {/* Session / Round History Log */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <Clock
                    className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6]"
                    aria-hidden="true"
                  />
                  <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                    セッション履歴
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {subjects.length > 1 && activeSubject && (
                    <div
                      role="group"
                      aria-label="セッション履歴の科目絞込"
                      className="inline-flex items-center gap-1 pr-2 border-r border-[#E8EAE6] dark:border-[#2A2E35]"
                    >
                      <button
                        type="button"
                        data-testid="session-scope-all"
                        onClick={() => setRunSubjectScope('all')}
                        className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                          runSubjectScope === 'all'
                            ? 'bg-[#245BDB]/12 text-[#245BDB] dark:bg-[#5B87F5]/20 dark:text-[#8AB0F8]'
                            : 'text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        全科目
                      </button>
                      <button
                        type="button"
                        data-testid="session-scope-active"
                        onClick={() => setRunSubjectScope('active')}
                        className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                          runSubjectScope === 'active'
                            ? 'bg-[#245BDB]/12 text-[#245BDB] dark:bg-[#5B87F5]/20 dark:text-[#8AB0F8]'
                            : 'text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        {formatDeckFullLabel(activeSubject)}のみ
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'すべて' },
                        { id: 'course', label: 'コース演習' },
                        { id: 'time-60', label: '60秒演習' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setRunFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                          runFilter === f.id
                            ? 'bg-[#202124] text-white dark:bg-[#F3F4F2] dark:text-[#121417]'
                            : 'text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filteredRuns.length === 0 ? (
                <div
                  data-testid="session-history-empty"
                  className="py-8 px-4 text-center rounded-2xl border border-dashed border-[#E8EAE6] dark:border-[#2A2E35] text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6]"
                >
                  まだ完了したセッション履歴がありません。タイピング演習を1ラウンド終えるとここに記録されます。
                </div>
              ) : (
                <div
                  data-testid="session-history-list"
                  className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] border-y border-[#E8EAE6] dark:border-[#2A2E35]"
                >
                  {filteredRuns.slice(0, 15).map((run) => (
                    <div
                      key={run.id}
                      className="py-3 px-1.5 sm:px-2 flex items-center justify-between gap-2.5 sm:gap-4 text-xs sm:text-sm"
                    >
                      <div className="min-w-0 flex items-center gap-2.5 sm:gap-3">
                        <span
                          className={`font-mono text-xs font-extrabold w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                            run.rank === 'S+' || run.rank === 'S'
                              ? 'bg-[#C7F36B] text-[#1F3506]'
                              : run.rank === 'A'
                                ? 'bg-[#245BDB]/12 text-[#245BDB] dark:bg-[#5B87F5]/20 dark:text-[#8AB0F8]'
                                : 'bg-[#EEF0EB] text-[#5F6368] dark:bg-[#232730] dark:text-[#9AA0A6]'
                          }`}
                        >
                          {run.rank}
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-[#202124] dark:text-[#F3F4F2] truncate">
                            {run.subjectName && (
                              <span className="mr-1.5 text-[11px] font-semibold text-[#245BDB] dark:text-[#8AB0F8]">
                                [{run.subjectName}]
                              </span>
                            )}
                            {run.rangeSummary}
                            <span className="ml-1.5 font-normal text-[11px] sm:text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                              {formatRuleLabel(run.rule)}
                            </span>
                          </p>
                          <p className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                            {formatTimestampShort(run.playedAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 sm:gap-5 font-mono text-xs tabular-nums shrink-0">
                        <div className="text-right">
                          <span className="block font-bold text-[#202124] dark:text-[#F3F4F2]">
                            {run.clearedCount}/{run.totalAttempted}問
                          </span>
                          <span className="block text-[10px] text-[#5F6368] dark:text-[#9AA0A6]">
                            クリア
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block font-bold text-[#245BDB] dark:text-[#8AB0F8]">
                            {run.accuracyPct}%
                          </span>
                          <span className="block text-[10px] text-[#5F6368] dark:text-[#9AA0A6]">
                            正確さ
                          </span>
                        </div>
                        <div className="text-right hidden sm:block">
                          <span className="block font-bold text-[#202124] dark:text-[#F3F4F2]">
                            {run.keysPerSec.toFixed(1)}
                          </span>
                          <span className="block text-[10px] text-[#5F6368] dark:text-[#9AA0A6]">
                            打/秒
                          </span>
                        </div>
                        <div className="text-right min-w-[46px] sm:min-w-[56px]">
                          <span className="block font-bold text-[#202124] dark:text-[#F3F4F2]">
                            {run.score.toLocaleString()}
                          </span>
                          <span className="block text-[10px] text-[#5F6368] dark:text-[#9AA0A6]">
                            スコア
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recently Studied Terms */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                  最近学習した用語
                </h2>
                <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  直近 {recentlyStudied.length}問
                </span>
              </div>

              {recentlyStudied.length === 0 ? (
                <div className="py-7 px-4 text-center rounded-2xl border border-dashed border-[#E8EAE6] dark:border-[#2A2E35] text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6]">
                  演習した用語の履歴がここに新しい順で表示されます。
                </div>
              ) : (
                <div
                  data-testid="recent-cards-list"
                  className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] border-y border-[#E8EAE6] dark:border-[#2A2E35]"
                >
                  {recentlyStudied.map((item) => {
                    const tone = getAccuracyBarTone(item.accuracyPercent);
                    return (
                      <button
                        key={item.card.id}
                        type="button"
                        onClick={() => onStartLesson(item.card.lessonId)}
                        className="w-full py-3 px-2 flex items-center justify-between gap-4 text-left hover:bg-white/80 dark:hover:bg-[#1A1D22] transition-colors group"
                      >
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono text-[11px] font-bold text-[#5F6368] dark:text-[#9AA0A6] min-w-[3.2rem] shrink-0 tabular-nums">
                            {item.card.lessonNumber !== null
                              ? formatUnitLabel(item.card.lessonNumber, unitPrefix)
                              : '教材'}
                          </span>
                          <div className="min-w-0">
                            <p className="font-reading text-sm font-bold text-[#202124] dark:text-[#F3F4F2] truncate group-hover:text-[#245BDB] dark:group-hover:text-[#5B87F5] transition-colors">
                              {item.card.answer}
                              {item.card.reading && (
                                <span className="ml-2 font-normal text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                                  {item.card.reading}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate">
                              Lv.{item.memoryLevel} {getMemoryLevelLabel(item.memoryLevel)} ·{' '}
                              <span className="font-mono tabular-nums">
                                {formatTimestampShort(item.lastPracticedAt)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                          <div className="text-right">
                            <span className={`block text-xs font-bold ${tone.textClass}`}>
                              {item.accuracyPercent !== null
                                ? `正答率 ${item.accuracyPercent}%`
                                : '—'}
                            </span>
                            <span className="block text-[10px] text-[#5F6368] dark:text-[#9AA0A6]">
                              {item.cleanAnswers}/{item.attempts}回
                            </span>
                          </div>
                          <ArrowRight
                            className="w-4 h-4 text-[#9AA0A6] group-hover:text-[#245BDB] dark:group-hover:text-[#5B87F5] transition-colors"
                            aria-hidden="true"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Courses Tab: Daily Goal + Memory Distribution + 14-Lesson Detail List */
          <div data-testid="course-details-panel" className="space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                    今日の目標ゲージ
                  </span>
                  <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                    {Math.round(dailyGoalRatio * 100)}%
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-[#E8EAE6] dark:bg-[#2A2E35] overflow-hidden">
                  <div
                    className="h-full origin-left transition-transform duration-300 bg-[#C7F36B]"
                    style={{
                      transform: `scaleX(${
                        progress.todayCleared > 0 ? Math.max(0.04, dailyGoalRatio) : 0
                      })`,
                    }}
                  />
                </div>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                  毎日 {progress.dailyGoal}問クリアで目標達成。1〜2文字の軽い誤字はセーフ扱いなので、リズムよく知識を定着させられます。
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                    記憶レベルの内訳（全{allCards.length}問）
                  </span>
                </div>
                <div
                  role="img"
                  aria-label="記憶レベル分布"
                  className="flex h-3 w-full rounded-full overflow-hidden bg-[#E8EAE6] dark:bg-[#2A2E35] gap-px"
                >
                  {LEVEL_META.map((item) => {
                    const count = levelCounts[item.level];
                    if (count === 0 || allCards.length === 0) return null;
                    const pct = (count / allCards.length) * 100;
                    return (
                      <div
                        key={item.level}
                        style={{ width: `${pct}%` }}
                        title={`${item.label}: ${count}問`}
                        className={`h-full ${item.barClass}`}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                  {LEVEL_META.map((item) => (
                    <span key={item.level} className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-[3px] shrink-0 ${item.swatchClass}`}
                      />
                      <span>{item.label}</span>
                      <strong className="font-mono font-semibold text-[#202124] dark:text-[#F3F4F2]">
                        {levelCounts[item.level]}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                  {unitNoun}コース別の正答率・定着度
                </h2>
                <div className="flex items-center gap-3">
                  {lessonBars.length > 14 && (
                    <div className="relative">
                      <Search
                        className="w-3.5 h-3.5 text-[#9AA0A6] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={courseSearch}
                        onChange={(e) => setCourseSearch(e.target.value)}
                        data-testid="progress-course-search"
                        aria-label={`${unitNoun}名・番号で絞り込み`}
                        placeholder={`${unitNoun}名・番号で検索`}
                        className="pl-8 pr-3 py-1.5 w-44 sm:w-52 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                      />
                    </div>
                  )}
                  <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline whitespace-nowrap">
                    クリックでコースを開始
                  </span>
                </div>
              </div>

              {filteredDetailBars.length === 0 ? (
                <div className="py-8 px-4 text-center rounded-2xl border border-dashed border-[#E8EAE6] dark:border-[#2A2E35] text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                  「{courseSearch}」に一致する{unitNoun}が見つかりませんでした。
                </div>
              ) : (
                <div className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] border-y border-[#E8EAE6] dark:border-[#2A2E35]">
                  {filteredDetailBars.map((bar) => {
                    const lessonObj = lessonByNumber.get(bar.lessonNumber);
                    const isCompleted = bar.total > 0 && bar.mastered >= bar.total;
                    const accTone = getAccuracyBarTone(bar.accuracyPercent);
                    return (
                      <button
                        key={bar.lessonNumber}
                        type="button"
                        data-testid={`progress-course-row-${bar.lessonNumber}`}
                        onClick={() => lessonObj && onStartLesson(lessonObj.lessonId)}
                        className="w-full py-3.5 px-2 flex items-center justify-between gap-4 text-left hover:bg-white/80 dark:hover:bg-[#1A1D22] transition-colors group"
                      >
                        <div className="min-w-0 flex items-center gap-3.5">
                          <span
                            className={`font-mono text-xs font-bold tabular-nums min-w-[3.4rem] shrink-0 ${
                              isCompleted
                                ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
                                : 'text-[#5F6368] dark:text-[#9AA0A6]'
                            }`}
                          >
                            {formatUnitLabel(bar.lessonNumber, unitPrefix)}
                          </span>
                          <div className="min-w-0">
                            <p className="font-reading text-sm font-bold text-[#202124] dark:text-[#F3F4F2] truncate group-hover:text-[#245BDB] dark:group-hover:text-[#5B87F5] transition-colors">
                              {bar.lessonTitle}
                            </p>
                            <div className="mt-1.5 w-36 sm:w-52 h-1.5 rounded-full bg-[#E8EAE6] dark:bg-[#2A2E35] overflow-hidden relative">
                              {bar.touchedPercent > 0 && (
                                <div
                                  className="absolute inset-y-0 left-0 bg-[#91B0F4] dark:bg-[#3B5CA8]"
                                  style={{ width: `${bar.touchedPercent}%` }}
                                />
                              )}
                              {bar.masteredPercent > 0 && (
                                <div
                                  className="absolute inset-y-0 left-0 bg-[#94D82D] dark:bg-[#C7F36B]"
                                  style={{ width: `${bar.masteredPercent}%` }}
                                />
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right font-mono tabular-nums">
                            <span className={`block text-xs font-bold ${accTone.textClass}`}>
                              {bar.accuracyPercent !== null
                                ? `正答率 ${bar.accuracyPercent}%`
                                : '未演習'}
                            </span>
                            <span className="block text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                              定着 {bar.mastered}/{bar.total}問
                            </span>
                          </div>
                          {isCompleted ? (
                            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#C7F36B] text-[#1F3506]">
                              <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                            </span>
                          ) : (
                            <ArrowRight
                              className="w-4 h-4 text-[#9AA0A6] group-hover:text-[#245BDB] dark:group-hover:text-[#5B87F5] group-hover:translate-x-0.5 transition-all"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
