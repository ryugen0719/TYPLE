import { useMemo } from 'react';
import { ArrowRight, Check, Layers, Play } from 'lucide-react';
import type { LessonSummary, QaCard } from '../types/qa';
import {
  buildLessonMasteryBars,
  getCardMemoryLevel,
  getRangeMasteryStats,
  type CardMemoryLevel,
  type TypingProgressStore,
} from '../utils/typingProgress';
import { getAnkiReviewBuckets } from '../utils/ankiSrs';

interface LearningProgressStageProps {
  allCards: QaCard[];
  lessons: LessonSummary[];
  progress: TypingProgressStore;
  onStartLesson: (lessonId: string) => void;
  onStartAllRange: () => void;
  onSwitchToReview: () => void;
}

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

export function LearningProgressStage({
  allCards,
  lessons,
  progress,
  onStartLesson,
  onStartAllRange,
  onSwitchToReview,
}: LearningProgressStageProps) {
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

  const levelCounts = useMemo(() => {
    const counts: Record<CardMemoryLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const card of allCards) {
      const lvl = getCardMemoryLevel(progress.cardRecords[card.id]);
      counts[lvl] += 1;
    }
    return counts;
  }, [allCards, progress]);

  const completedCourses = useMemo(
    () => lessonBars.filter((b) => b.total > 0 && b.mastered >= b.total).length,
    [lessonBars]
  );

  const dailyGoalRatio = Math.min(
    1,
    progress.todayCleared / Math.max(1, progress.dailyGoal)
  );
  const dailyGoalReached = progress.todayCleared >= progress.dailyGoal;

  const lessonByNumber = useMemo(() => {
    const map = new Map<number, LessonSummary>();
    for (const l of lessons) {
      if (l.lessonNumber !== null) {
        map.set(l.lessonNumber, l);
      }
    }
    return map;
  }, [lessons]);

  return (
    <section
      aria-label="学習進捗"
      data-testid="typle-progress-stage"
      className="w-full max-w-4xl mx-auto flex flex-col gap-10 py-4 animate-card-enter"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="font-display text-xs font-bold tracking-[0.14em] text-[#5F6368] dark:text-[#9AA0A6]">
            LEARNING PROGRESS
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tracking-tight [text-wrap:balance]">
            学習の進捗と定着度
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

      {/* Unboxed 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-6 border-y border-[#E8EAE6] dark:border-[#2A2E35]">
        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            全体定着率
          </span>
          <div className="flex items-baseline gap-1.5">
            <span
              data-testid="progress-mastery-pct"
              className="font-mono text-3xl sm:text-4xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums"
            >
              {stats.percent}
              <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                %
              </span>
            </span>
          </div>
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
            {dailyGoalReached ? '今日の目標達成' : `あと ${progress.dailyGoal - progress.todayCleared}問`}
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
            累計 {progress.totalCleared.toLocaleString()}問
          </span>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            コース完了
          </span>
          <span className="block font-mono text-3xl sm:text-4xl font-bold text-[#245BDB] dark:text-[#5B87F5] tabular-nums">
            {completedCourses}
            <span className="text-base font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
              /{lessonBars.length}
            </span>
          </span>
          <span className="block text-xs font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
            全 {progress.totalRounds}ラウンド
          </span>
        </div>
      </div>

      {/* Daily Goal + Memory Distribution */}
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

      {/* 14-Lesson Chronological Course Mastery List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
            授業コース別の進捗
          </h2>
          <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            クリックでコースを開始
          </span>
        </div>

        <div className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] border-y border-[#E8EAE6] dark:border-[#2A2E35]">
          {lessonBars.map((bar) => {
            const lessonObj = lessonByNumber.get(bar.lessonNumber);
            const isCompleted = bar.total > 0 && bar.mastered >= bar.total;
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
                    className={`font-mono text-xs font-bold tabular-nums w-12 shrink-0 ${
                      isCompleted
                        ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
                    }`}
                  >
                    授業{bar.lessonNumber}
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
                    <span className="block text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                      {bar.masteredPercent}%
                    </span>
                    <span className="block text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                      {bar.mastered}/{bar.total}問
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
      </div>
    </section>
  );
}
