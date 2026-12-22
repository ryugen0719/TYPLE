import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  Layers,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { LessonSummary, QaCard, UnitPrefix } from '../types/qa';
import { formatUnitLabel } from '../utils/studyEngine';
import { getCardSrsState, isCardMemoryMiss } from '../utils/ankiSrs';
import { interpolateCountUp } from '../utils/reviewFlight';
import {
  getCardMemoryLevel,
  getMemoryLevelLabel,
  getRankMessage,
  type RecordRoundSummary,
  type TypingGameRule,
  type TypingProgressStore,
  type TypingRank,
} from '../utils/typingProgress';
import { TypingFxCanvas, type TypingFxCanvasHandle } from './TypingFxCanvas';

export interface TypingCardOutcome {
  card: QaCard;
  skipped: boolean;
  hadMiss: boolean;
  hintUsed: boolean;
  missCount: number;
  elapsedMs: number;
  wasRequeued?: boolean;
}

interface TypingSummaryViewProps {
  rule: TypingGameRule;
  unitPrefix?: UnitPrefix;
  rangeSummary: string;
  activeCourse: LessonSummary | null;
  activeCourseMastered?: number;
  activeCourseTotal?: number;
  nextCourse: LessonSummary | null;
  onAdvanceToNextCourse?: () => void;
  score: number;
  rank: TypingRank;
  outcomes: TypingCardOutcome[];
  clearedCount: number;
  perfectCount: number;
  accuracyPct: number;
  maxCombo: number;
  keysPerSec: number;
  elapsedMs: number;
  progress: TypingProgressStore;
  recordSummary: RecordRoundSummary | null;
  reviewCards: QaCard[];
  reviewDueCount?: number;
  onOpenReviewDeck?: () => void;
  onEnrollCardToReview?: (
    card: QaCard,
    fromRect: { left: number; top: number; width: number; height: number } | null
  ) => void;
  selectedReviewIndex: number;
  onSelectReviewIndex: (index: number) => void;
  nextChronologicalRangeLabel: string | null;
  onNextChronologicalBatch: () => void;
  onRetryMissed: () => void;
  onPlayAgain: () => void;
  onChangeSetup: () => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min > 0 ? `${min}分${String(sec).padStart(2, '0')}秒` : `${sec}秒`;
}

interface RankSealTheme {
  boxClass: string;
  haloClass: string;
  textClass: string;
  accentBarClass: string;
  showSheen: boolean;
}

function getRankSealTheme(rank: TypingRank): RankSealTheme {
  switch (rank) {
    case 'S+':
      return {
        boxClass:
          'bg-[#C7F36B] border-[#96D62A] text-[#1C3205] shadow-[0_14px_32px_-10px_rgba(148,216,45,0.65)]',
        haloClass: 'border-[#96D62A] dark:border-[#C7F36B]',
        textClass: 'text-[#1C3205]',
        accentBarClass: 'from-[#C7F36B] via-[#96D62A] to-[#245BDB]',
        showSheen: true,
      };
    case 'S':
      return {
        boxClass:
          'bg-[#245BDB] dark:bg-[#5B87F5] border-[#1B47B3] dark:border-[#8AB0F8] text-white dark:text-[#0F141F] shadow-[0_14px_32px_-10px_rgba(36,91,219,0.5)]',
        haloClass: 'border-[#245BDB] dark:border-[#5B87F5]',
        textClass: 'text-white dark:text-[#0F141F]',
        accentBarClass: 'from-[#245BDB] via-[#5B87F5] to-[#C7F36B]',
        showSheen: true,
      };
    case 'A':
      return {
        boxClass:
          'bg-[#ECF9D1] dark:bg-[#233214] border-[#B6E65A] dark:border-[#4A6B1C] text-[#2F5906] dark:text-[#C7F36B] shadow-[0_10px_24px_-10px_rgba(110,179,22,0.35)]',
        haloClass: 'border-[#94D82D] dark:border-[#C7F36B]',
        textClass: 'text-[#2F5906] dark:text-[#C7F36B]',
        accentBarClass: 'from-[#94D82D] to-[#245BDB]',
        showSheen: false,
      };
    case 'B':
      return {
        boxClass:
          'bg-white dark:bg-[#1E2229] border-[#D5DAE0] dark:border-[#343B46] text-[#202124] dark:text-[#F3F4F2]',
        haloClass: 'border-[#245BDB]/60 dark:border-[#5B87F5]/60',
        textClass: 'text-[#202124] dark:text-[#F3F4F2]',
        accentBarClass: 'from-[#245BDB]/70 to-[#9AA0A6]/40',
        showSheen: false,
      };
    case 'C':
      return {
        boxClass:
          'bg-[#EEF0EB] dark:bg-[#1A1D22] border-[#D8DCD4] dark:border-[#2E333C] text-[#5F6368] dark:text-[#9AA0A6]',
        haloClass: 'border-[#9AA0A6]/50',
        textClass: 'text-[#5F6368] dark:text-[#9AA0A6]',
        accentBarClass: 'from-[#9AA0A6]/50 to-[#D1D5CE]/30',
        showSheen: false,
      };
  }
}

const COUNTUP_DURATION_MS = 620;

export function TypingSummaryView({
  rule,
  unitPrefix = '授業',
  rangeSummary,
  activeCourse,
  activeCourseMastered,
  activeCourseTotal,
  nextCourse,
  onAdvanceToNextCourse,
  score,
  rank,
  outcomes,
  clearedCount,
  perfectCount,
  accuracyPct,
  maxCombo,
  keysPerSec,
  elapsedMs,
  progress,
  recordSummary,
  reviewCards,
  reviewDueCount = 0,
  onOpenReviewDeck,
  onEnrollCardToReview,
  selectedReviewIndex,
  onSelectReviewIndex,
  nextChronologicalRangeLabel,
  onNextChronologicalBatch,
  onRetryMissed,
  onPlayAgain,
  onChangeSetup,
}: TypingSummaryViewProps) {
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const rankSealRef = useRef<HTMLDivElement | null>(null);
  const fxRef = useRef<TypingFxCanvasHandle | null>(null);
  const [revealProgress, setRevealProgress] = useState(0);
  const [goalBarReady, setGoalBarReady] = useState(false);

  // Fire rank-calibrated celebration burst & smooth KPI count-up on mount
  useEffect(() => {
    const prefersReduced = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );

    if (prefersReduced) {
      setRevealProgress(1);
      setGoalBarReady(true);
      return;
    }

    const burstTimer = window.setTimeout(() => {
      const rect = rankSealRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth * 0.3;
      const cy = rect ? rect.top + rect.height / 2 : 210;
      fxRef.current?.emitRoundCelebration(
        cx,
        cy,
        rank,
        Boolean(recordSummary?.isNewBestScore)
      );
      setGoalBarReady(true);
    }, 110);

    const start = performance.now();
    let rafId: number | null = null;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / COUNTUP_DURATION_MS);
      setRevealProgress(p);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(burstTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [rank, recordSummary?.isNewBestScore]);

  useEffect(() => {
    const el = rowRefs.current[selectedReviewIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedReviewIndex]);

  const noHintClearCount = outcomes.filter(
    (o) => !o.skipped && !o.hintUsed
  ).length;

  const goalRatio = Math.min(
    1,
    progress.todayCleared / Math.max(1, progress.dailyGoal)
  );
  const scoreDelta =
    recordSummary && recordSummary.previousBestScore > 0
      ? score - recordSummary.previousBestScore
      : null;

  const displayScore = interpolateCountUp(score, revealProgress);
  const displayCleared = interpolateCountUp(clearedCount, revealProgress);
  const displayAccuracy = interpolateCountUp(accuracyPct, revealProgress);
  const displayMaxCombo = interpolateCountUp(maxCombo, revealProgress);
  const displayKps = interpolateCountUp(keysPerSec, revealProgress, 1);

  const sealTheme = getRankSealTheme(rank);
  const courseCompleted =
    Boolean(activeCourse) &&
    typeof activeCourseMastered === 'number' &&
    typeof activeCourseTotal === 'number' &&
    activeCourseTotal > 0 &&
    activeCourseMastered >= activeCourseTotal;

  const milestoneHighlights: {
    id: string;
    label: string;
    tone: 'lime' | 'coral' | 'cobalt';
    icon: 'award' | 'sparkles' | 'trend';
  }[] = [];

  if (recordSummary?.goalJustReached) {
    milestoneHighlights.push({
      id: 'goal-reached',
      label: '今日の目標を達成',
      tone: 'lime',
      icon: 'sparkles',
    });
  }
  if (courseCompleted) {
    milestoneHighlights.push({
      id: 'course-complete',
      label: 'コース定着コンプリート',
      tone: 'lime',
      icon: 'award',
    });
  }
  if (recordSummary && recordSummary.newlyMasteredCount > 0) {
    milestoneHighlights.push({
      id: 'newly-mastered',
      label: `新規定着 +${recordSummary.newlyMasteredCount}問`,
      tone: 'lime',
      icon: 'sparkles',
    });
  }
  if (recordSummary && recordSummary.memoryLevelUps > 0) {
    milestoneHighlights.push({
      id: 'memory-up',
      label: `記憶Lvアップ +${recordSummary.memoryLevelUps}`,
      tone: 'cobalt',
      icon: 'trend',
    });
  }

  return (
    <section
      aria-label="タイピングリザルト"
      data-testid="typing-summary"
      className="relative w-full max-w-4xl mx-auto flex flex-col gap-5 py-3"
    >
      <TypingFxCanvas ref={fxRef} />

      {/* Celebratory Hero Stage Card */}
      <div className="relative overflow-hidden rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] px-5 sm:px-7 py-6 shadow-[0_12px_36px_-22px_rgba(32,33,36,0.22)] dark:shadow-[0_16px_40px_-22px_rgba(0,0,0,0.65)]">
        {/* Top editorial accent hairline */}
        <div
          aria-hidden="true"
          className={`absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r ${sealTheme.accentBarClass}`}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-5 sm:gap-6">
            {/* Sculptural Stamped Rank Emblem */}
            <div ref={rankSealRef} className="relative shrink-0">
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute -inset-2 rounded-2xl border-2 animate-rank-halo ${sealTheme.haloClass}`}
              />
              <div
                data-testid="typing-rank-emblem"
                className={`relative overflow-hidden w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-2 flex flex-col items-center justify-center animate-rank-stamp ${sealTheme.boxClass}`}
              >
                {sealTheme.showSheen && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent animate-clear-sheen"
                  />
                )}
                <span className="text-[9px] font-bold tracking-[0.2em] opacity-75 leading-none mb-0.5">
                  RANK
                </span>
                <span
                  data-testid="typing-rank"
                  className={`font-mono text-4xl sm:text-5xl font-extrabold leading-none tracking-tight ${sealTheme.textClass}`}
                >
                  {rank}
                </span>
              </div>
            </div>

            {/* Score & Context Column */}
            <div className="min-w-0 space-y-1.5">
              <div
                className="flex flex-wrap items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6] animate-result-rise"
                style={{ animationDelay: '20ms' }}
              >
                <span className="font-semibold text-[#202124] dark:text-[#E5E7EB]">
                  {rule === 'time-60' ? '60秒タイムアタック' : rangeSummary}
                </span>
                {rule === 'time-60' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{rangeSummary}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatDuration(elapsedMs)}</span>
              </div>

              <div
                className="flex flex-wrap items-baseline gap-3 animate-result-rise"
                style={{ animationDelay: '40ms' }}
              >
                <span
                  data-testid="typing-final-score"
                  aria-label={`${score}ポイント`}
                  className="font-mono text-4xl sm:text-5xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tabular-nums tracking-tight"
                >
                  {displayScore.toLocaleString()}
                  <span className="text-sm sm:text-base font-semibold text-[#5F6368] dark:text-[#9AA0A6] ml-1.5">
                    pt
                  </span>
                </span>
                {recordSummary?.isNewBestScore && (
                  <span
                    data-testid="typing-new-best"
                    className="inline-flex items-center gap-1 text-xs font-extrabold tracking-wider text-[#B8421B] dark:text-[#FF885E] animate-new-best"
                  >
                    <Award className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      NEW BEST
                      {scoreDelta !== null && scoreDelta > 0
                        ? ` (+${scoreDelta.toLocaleString()}pt)`
                        : ''}
                    </span>
                  </span>
                )}
              </div>

              <p
                className="text-sm text-[#5F6368] dark:text-[#9AA0A6] animate-result-rise"
                style={{ animationDelay: '80ms' }}
              >
                {getRankMessage(rank)}
              </p>
            </div>
          </div>

          {/* Staggered Learning Milestone Highlights (right column on desktop) */}
          {milestoneHighlights.length > 0 && (
            <div
              data-testid="typing-summary-milestones"
              className="flex flex-wrap sm:flex-col sm:items-end gap-2 shrink-0"
            >
              {milestoneHighlights.slice(0, 3).map((item, idx) => {
                const toneClass =
                  item.tone === 'coral'
                    ? 'text-[#B8421B] dark:text-[#FF885E] bg-[#FF885E]/12 border-[#FF885E]/30'
                    : item.tone === 'lime'
                      ? 'text-[#3D6E0A] dark:text-[#C7F36B] bg-[#C7F36B]/22 dark:bg-[#C7F36B]/14 border-[#94D82D]/40'
                      : 'text-[#245BDB] dark:text-[#8AB0F8] bg-[#245BDB]/10 dark:bg-[#5B87F5]/16 border-[#245BDB]/25';
                return (
                  <div
                    key={item.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold whitespace-nowrap animate-result-rise ${toneClass}`}
                    style={{ animationDelay: `${110 + idx * 55}ms` }}
                  >
                    {item.icon === 'award' ? (
                      <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : item.icon === 'sparkles' ? (
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4-Metric Animated KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-5 border-t border-[#E8EAE6] dark:border-[#2A2E35]">
          <div className="animate-result-rise" style={{ animationDelay: '60ms' }}>
            <span className="block text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              クリア数
            </span>
            <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
              {displayCleared}
              {rule !== 'time-60' && (
                <span className="text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                  /{outcomes.length}
                </span>
              )}
            </span>
            {(noHintClearCount > 0 || perfectCount > 0) && (
              <span
                data-testid="typing-summary-no-hint"
                className="block text-[11px] font-semibold tabular-nums mt-0.5 text-[#3D6E0A] dark:text-[#C7F36B]"
              >
                ノーヒント {noHintClearCount}問
                {perfectCount > 0 && (
                  <span className="text-[#5F6368] dark:text-[#9AA0A6] ml-1">
                    (ノーミス {perfectCount})
                  </span>
                )}
              </span>
            )}
          </div>

          <div className="animate-result-rise" style={{ animationDelay: '95ms' }}>
            <span className="block text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              正確率
            </span>
            <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
              {displayAccuracy}
              <span className="text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6]">
                %
              </span>
            </span>
          </div>

          <div className="animate-result-rise" style={{ animationDelay: '130ms' }}>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                最大コンボ
              </span>
              {recordSummary?.isNewBestCombo && (
                <span className="text-[10px] font-extrabold text-[#B8421B] dark:text-[#FF885E]">
                  BEST
                </span>
              )}
            </div>
            <span className="font-mono text-2xl sm:text-3xl font-bold text-[#245BDB] dark:text-[#5B87F5] tabular-nums">
              {displayMaxCombo}
            </span>
          </div>

          <div className="animate-result-rise" style={{ animationDelay: '165ms' }}>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
                平均速度
              </span>
              {recordSummary?.isNewBestKps && (
                <span className="text-[10px] font-extrabold text-[#B8421B] dark:text-[#FF885E]">
                  BEST
                </span>
              )}
            </div>
            <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
              {displayKps.toFixed(1)}
              <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                打/秒
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* Daily Goal & Course Mastery Progress Strip */}
      <div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1 animate-result-rise"
        style={{ animationDelay: '240ms' }}
      >
        <div className="flex-1 max-w-md space-y-1.5">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
              今日の目標：{progress.todayCleared} / {progress.dailyGoal}問
              {progress.todayCleared >= progress.dailyGoal && (
                <span className="ml-2 font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
                  達成
                </span>
              )}
            </span>
            <span className="text-[#5F6368] dark:text-[#9AA0A6]">
              連続 {progress.streakDays}日
            </span>
          </div>
          <div className="h-2.5 w-full bg-[#E8EAE6] dark:bg-[#2A2E35] rounded-full overflow-hidden">
            <div
              className={`h-full origin-left transition-transform duration-700 ease-out ${
                progress.todayCleared >= progress.dailyGoal
                  ? 'bg-[#C7F36B]'
                  : 'bg-[#245BDB] dark:bg-[#5B87F5]'
              }`}
              style={{
                transform: `scaleX(${
                  goalBarReady && progress.todayCleared > 0
                    ? Math.max(0.03, goalRatio)
                    : 0
                })`,
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums whitespace-nowrap shrink-0">
          {activeCourse &&
            typeof activeCourseMastered === 'number' &&
            typeof activeCourseTotal === 'number' &&
            activeCourseTotal > 0 && (
              <span className="font-medium text-[#202124] dark:text-[#F3F4F2]">
                {formatUnitLabel(activeCourse.lessonNumber, unitPrefix)} 定着{' '}
                {activeCourseMastered}/{activeCourseTotal}問
                {courseCompleted && (
                  <span className="ml-1.5 font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
                    コース完了
                  </span>
                )}
              </span>
            )}
        </div>
      </div>

      {/* Keyboard-Driven Action Row (Immediately Interactive at t=0) */}
      <div className="flex flex-wrap items-center gap-2.5">
        {nextChronologicalRangeLabel ? (
          <button
            type="button"
            data-start="true"
            data-testid="typing-next-batch"
            onClick={onNextChronologicalBatch}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold shadow-[0_3px_0_0_#173E99] dark:shadow-[0_3px_0_0_#3A63CC] active:translate-y-[2px] active:shadow-[0_1px_0_0_#173E99] transition-all whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>次へ進む（{nextChronologicalRangeLabel}）</span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              Enter
            </span>
          </button>
        ) : activeCourse && onAdvanceToNextCourse ? (
          <button
            type="button"
            data-start="true"
            data-testid="typing-next-course"
            onClick={onAdvanceToNextCourse}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold shadow-[0_3px_0_0_#173E99] dark:shadow-[0_3px_0_0_#3A63CC] active:translate-y-[2px] active:shadow-[0_1px_0_0_#173E99] transition-all whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>
              {nextCourse
                ? `次のコースへ進む：${formatUnitLabel(nextCourse.lessonNumber, unitPrefix)}`
                : '全範囲へ進む'}
            </span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              Enter
            </span>
          </button>
        ) : (
          <button
            type="button"
            data-start="true"
            data-testid="typing-play-again"
            onClick={onPlayAgain}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold shadow-[0_3px_0_0_#173E99] dark:shadow-[0_3px_0_0_#3A63CC] active:translate-y-[2px] active:shadow-[0_1px_0_0_#173E99] transition-all whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>もう一度プレイ</span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              Enter
            </span>
          </button>
        )}

        {(nextChronologicalRangeLabel || (activeCourse && onAdvanceToNextCourse)) && (
          <button
            type="button"
            data-testid="typing-play-again"
            onClick={onPlayAgain}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-sm font-bold text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current text-[#245BDB] dark:text-[#8AB0F8]" aria-hidden="true" />
            <span>
              {activeCourse ? 'もう一度このコースをやる' : 'この範囲をもう1回'}
            </span>
            <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline">
              P
            </span>
          </button>
        )}

        {nextChronologicalRangeLabel && activeCourse && onAdvanceToNextCourse && (
          <button
            type="button"
            data-testid="typing-next-course"
            onClick={onAdvanceToNextCourse}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#245BDB]/30 dark:border-[#5B87F5]/40 bg-[#245BDB]/8 dark:bg-[#5B87F5]/14 text-[#245BDB] dark:text-[#8AB0F8] text-sm font-bold hover:bg-[#245BDB]/14 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>
              {nextCourse
                ? `次のコースへ：${formatUnitLabel(nextCourse.lessonNumber, unitPrefix)}`
                : '全範囲へ'}
            </span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              N
            </span>
          </button>
        )}

        {reviewDueCount > 0 && onOpenReviewDeck && (
          <button
            type="button"
            data-testid="typing-summary-open-review"
            onClick={onOpenReviewDeck}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#FF885E]/50 bg-[#FF885E]/10 text-[#B8421B] dark:text-[#FF885E] text-sm font-bold hover:bg-[#FF885E]/18 transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span>復習デッキで確認（{reviewDueCount}問）</span>
          </button>
        )}

        {reviewCards.length > 0 && (
          <button
            type="button"
            data-testid="typing-retry-missed"
            onClick={onRetryMissed}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#245BDB]/30 dark:border-[#5B87F5]/40 bg-[#245BDB]/8 dark:bg-[#5B87F5]/14 text-[#245BDB] dark:text-[#8AB0F8] text-sm font-bold hover:bg-[#245BDB]/14 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>今回の要復習だけ再挑戦（{reviewCards.length}問）</span>
            <span className="font-mono text-[11px] opacity-80 hidden sm:inline">
              R
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onChangeSetup}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap shrink-0"
        >
          <span>ホームに戻る</span>
          <span className="font-mono text-[11px] opacity-70 hidden sm:inline">
            Esc
          </span>
        </button>
      </div>

      {/* Round Outcome Segmented Bar Graph & Keyboard-Navigable Review List */}
      {outcomes.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              <h2 className="font-bold tracking-wider">
                出題一覧（{outcomes.length}問）
              </h2>
              <span className="hidden sm:inline font-mono text-[11px] opacity-75">
                ↑↓ 選択 · Enter 次へ · Esc ホーム
              </span>
            </div>
            {/* Cascading animated segmented progress bar of the completed round */}
            <div
              data-testid="typing-summary-bar-strip"
              role="group"
              aria-label="ラウンド結果バー"
              className="flex items-center gap-1 h-3 w-full"
            >
              {outcomes.map((item, idx) => {
                const isSelected = idx === selectedReviewIndex;
                const memoryMiss = isCardMemoryMiss(item);
                const barTone = item.skipped
                  ? 'bg-[#D1D5CE] dark:bg-[#2A2E35]'
                  : memoryMiss
                    ? 'bg-[#FF885E]'
                    : 'bg-[#94D82D] dark:bg-[#C7F36B]';
                const delayMs = Math.min(340, 120 + idx * 24);
                return (
                  <button
                    key={`bar-${item.card.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectReviewIndex(idx)}
                    title={`#${idx + 1} ${item.card.answer}`}
                    aria-label={`#${idx + 1} ${item.card.answer}を選択`}
                    style={{ animationDelay: `${delayMs}ms` }}
                    className={`flex-1 h-full rounded-[3px] animate-bar-segment transition-opacity ${barTone} ${
                      isSelected
                        ? 'ring-2 ring-offset-1 ring-[#202124] dark:ring-[#F3F4F2] dark:ring-offset-[#121417] opacity-100'
                        : 'opacity-85 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] border-t border-[#E8EAE6] dark:border-[#2A2E35] max-h-[34vh] overflow-y-auto">
            {outcomes.map((item, idx) => {
              const isSelected = idx === selectedReviewIndex;
              const memoryMiss = isCardMemoryMiss(item);
              const rec = progress.cardRecords[item.card.id];
              const memLevel = getCardMemoryLevel(rec);
              const isAlreadyInReview = getCardSrsState(rec) === 'relearning';
              const statusLabel = item.skipped
                ? 'パス · 復習デッキへ'
                : item.wasRequeued
                  ? '再出題クリア'
                  : memoryMiss && item.hadMiss && item.hintUsed
                    ? `ミス${item.missCount} · ヒント · 要復習`
                    : memoryMiss && item.hintUsed
                      ? 'ヒント使用 · 要復習'
                      : memoryMiss
                        ? `ミス${item.missCount} · 要復習`
                        : item.hadMiss
                          ? `ノーヒント正解（誤字${item.missCount}・セーフ）`
                          : 'ノーヒント PERFECT';
              const statusTone = item.skipped
                ? 'text-[#B8421B] dark:text-[#FF885E]'
                : item.wasRequeued
                  ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                  : memoryMiss
                    ? 'text-[#B8421B] dark:text-[#FF885E]'
                    : 'text-[#3D6E0A] dark:text-[#C7F36B]';

              return (
                <div
                  key={`${item.card.id}-${idx}`}
                  ref={(el) => {
                    rowRefs.current[idx] = el;
                  }}
                  onClick={() => onSelectReviewIndex(idx)}
                  className={`py-3 px-2.5 rounded-lg flex items-start justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'bg-[#245BDB]/8 dark:bg-[#5B87F5]/14'
                      : 'hover:bg-[#EEF0EB]/70 dark:hover:bg-[#1A1D22]'
                  }`}
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="text-[#D1D5CE] dark:text-[#2A2E35]">·</span>
                      <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                        {item.card.questionType === 'cloze' ? '長文穴埋め' : '語句'}
                      </span>
                      <span className="text-[#D1D5CE] dark:text-[#2A2E35]">·</span>
                      <span className={`font-semibold ${statusTone}`}>
                        {statusLabel}
                      </span>
                      <span className="text-[#D1D5CE] dark:text-[#2A2E35]">·</span>
                      <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                        Lv.{memLevel} {getMemoryLevelLabel(memLevel)}
                      </span>
                    </div>
                    <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                      {item.card.question}
                    </p>
                    <p className="font-reading text-base font-bold text-[#202124] dark:text-[#F3F4F2]">
                      {item.card.answer}
                      {item.card.questionType === 'term' &&
                        item.card.reading !== item.card.answer && (
                          <span className="ml-2 text-xs font-normal text-[#5F6368] dark:text-[#9AA0A6]">
                            （{item.card.reading}）
                          </span>
                        )}
                    </p>
                    {item.card.aliases && item.card.aliases.length > 0 && (
                      <p className="text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8]">
                        別名：
                        {item.card.aliases
                          .map((a) => `${a.text}（${a.reading}）`)
                          .join(' / ')}
                      </p>
                    )}
                  </div>

                  {/* Per-Card Review Enrollment Action with Arc-Flight Animation */}
                  {onEnrollCardToReview && (
                    <div className="shrink-0 pt-0.5">
                      {isAlreadyInReview ? (
                        <span
                          data-testid={`summary-review-enrolled-${idx}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#B8421B] dark:text-[#FF885E] bg-[#FF885E]/10 whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>復習済</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          data-testid={`summary-enroll-review-${idx}`}
                          aria-label={`「${item.card.answer}」を復習デッキに入れる`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const r = e.currentTarget.getBoundingClientRect();
                            onEnrollCardToReview(item.card, {
                              left: r.left,
                              top: r.top,
                              width: r.width,
                              height: r.height,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-[11px] font-semibold text-[#5F6368] dark:text-[#9AA0A6] hover:border-[#FF885E] hover:text-[#B8421B] dark:hover:text-[#FF885E] hover:bg-[#FF885E]/8 active:scale-95 transition-all whitespace-nowrap"
                        >
                          <Layers className="w-3 h-3" aria-hidden="true" />
                          <span>復習へ</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
