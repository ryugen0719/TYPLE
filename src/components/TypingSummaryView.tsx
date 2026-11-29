import { useEffect, useRef } from 'react';
import { ArrowRight, Layers, Play, RotateCcw } from 'lucide-react';
import type { LessonSummary, QaCard, UnitPrefix } from '../types/qa';
import { formatUnitLabel } from '../utils/studyEngine';
import { isCardMemoryMiss } from '../utils/ankiSrs';
import {
  getCardMemoryLevel,
  getMemoryLevelLabel,
  getRankMessage,
  type RecordRoundSummary,
  type TypingGameRule,
  type TypingProgressStore,
  type TypingRank,
} from '../utils/typingProgress';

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

function getRankColorClass(rank: TypingRank): string {
  switch (rank) {
    case 'S+':
      return 'inline-block px-3 py-1 rounded-xl bg-[#C7F36B] text-[#1F3506]';
    case 'S':
      return 'text-[#245BDB] dark:text-[#5B87F5]';
    case 'A':
      return 'text-[#3D6E0A] dark:text-[#C7F36B]';
    case 'B':
      return 'text-[#202124] dark:text-[#F3F4F2]';
    case 'C':
      return 'text-[#5F6368] dark:text-[#9AA0A6]';
  }
}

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
  selectedReviewIndex,
  onSelectReviewIndex,
  nextChronologicalRangeLabel,
  onNextChronologicalBatch,
  onRetryMissed,
  onPlayAgain,
  onChangeSetup,
}: TypingSummaryViewProps) {
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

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

  return (
    <section
      aria-label="タイピングリザルト"
      data-testid="typing-summary"
      className="w-full max-w-4xl mx-auto flex flex-col gap-5 py-3 animate-card-enter"
    >
      {/* Hero Rank & Score Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex items-baseline gap-5">
          <div className="shrink-0">
            <span className="block text-[11px] font-bold tracking-widest text-[#5F6368] dark:text-[#9AA0A6]">
              RANK
            </span>
            <span
              data-testid="typing-rank"
              className={`font-mono text-5xl sm:text-6xl font-bold leading-none tracking-tight animate-kanji-bloom ${getRankColorClass(rank)}`}
            >
              {rank}
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              <span>{rule === 'time-60' ? '60秒タイムアタック' : 'ラウンド結果'}</span>
              <span aria-hidden="true">·</span>
              <span>{rangeSummary}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(elapsedMs)}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3">
              <span
                data-testid="typing-final-score"
                className="font-mono text-3xl sm:text-4xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums"
              >
                {score.toLocaleString()}
                <span className="text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-1">
                  pt
                </span>
              </span>
              {recordSummary?.isNewBestScore && (
                <span
                  data-testid="typing-new-best"
                  className="text-xs font-bold tracking-wider text-[#B8421B] dark:text-[#FF885E]"
                >
                  NEW BEST
                  {scoreDelta !== null && scoreDelta > 0
                    ? ` (+${scoreDelta.toLocaleString()} pt)`
                    : ''}
                </span>
              )}
            </div>
            <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
              {getRankMessage(rank)}
            </p>
          </div>
        </div>
      </div>

      {/* Unboxed 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-5 border-y border-[#E8EAE6] dark:border-[#2A2E35]">
        <div>
          <span className="block text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            クリア数
          </span>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {clearedCount}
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
        <div>
          <span className="block text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            正確率
          </span>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {accuracyPct}
            <span className="text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6]">
              %
            </span>
          </span>
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              最大コンボ
            </span>
            {recordSummary?.isNewBestCombo && (
              <span className="text-[10px] font-bold text-[#B8421B] dark:text-[#FF885E]">
                BEST
              </span>
            )}
          </div>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-[#245BDB] dark:text-[#5B87F5] tabular-nums">
            {maxCombo}
          </span>
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              平均速度
            </span>
            {recordSummary?.isNewBestKps && (
              <span className="text-[10px] font-bold text-[#B8421B] dark:text-[#FF885E]">
                BEST
              </span>
            )}
          </div>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {keysPerSec.toFixed(1)}
            <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
              打/秒
            </span>
          </span>
        </div>
      </div>

      {/* Daily Goal & Memory Level-Up Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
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
              className={`h-full origin-left transition-transform duration-200 ${
                progress.todayCleared >= progress.dailyGoal
                  ? 'bg-[#C7F36B]'
                  : 'bg-[#245BDB] dark:bg-[#5B87F5]'
              }`}
              style={{
                transform: `scaleX(${
                  progress.todayCleared > 0 ? Math.max(0.03, goalRatio) : 0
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
                {formatUnitLabel(activeCourse.lessonNumber, unitPrefix)} 定着 {activeCourseMastered}/
                {activeCourseTotal}問
                {activeCourseMastered >= activeCourseTotal && (
                  <span className="ml-1.5 font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
                    コース完了
                  </span>
                )}
              </span>
            )}
          {recordSummary && recordSummary.memoryLevelUps > 0 && (
            <span className="font-bold text-[#245BDB] dark:text-[#8AB0F8]">
              記憶Lvアップ +{recordSummary.memoryLevelUps}
            </span>
          )}
          {recordSummary && recordSummary.newlyMasteredCount > 0 && (
            <span className="font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
              新規定着 +{recordSummary.newlyMasteredCount}問
            </span>
          )}
        </div>
      </div>

      {/* Keyboard-Driven Action Row */}
      <div className="flex flex-wrap items-center gap-2.5">
        {nextChronologicalRangeLabel ? (
          <button
            type="button"
            data-start="true"
            data-testid="typing-next-batch"
            onClick={onNextChronologicalBatch}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap shrink-0"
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>
              {nextCourse
                ? `次のコースへ進む：${formatUnitLabel(nextCourse.lessonNumber, unitPrefix)}`
                : '最終まとめ（全範囲）へ進む'}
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap shrink-0"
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
                : '最終まとめ（全範囲）へ'}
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
          <span>コース一覧に戻る</span>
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
                ↑↓ 選択 · Enter 次へ · Esc コース一覧
              </span>
            </div>
            {/* Interactive segmented progress bar of the completed round */}
            <div
              data-testid="typing-summary-bar-strip"
              role="group"
              aria-label="ラウンド結果バー"
              className="flex items-center gap-1 h-2.5 w-full"
            >
              {outcomes.map((item, idx) => {
                const isSelected = idx === selectedReviewIndex;
                const memoryMiss = isCardMemoryMiss(item);
                const barTone = item.skipped
                  ? 'bg-[#D1D5CE] dark:bg-[#2A2E35]'
                  : memoryMiss
                    ? 'bg-[#FF885E]'
                    : 'bg-[#94D82D] dark:bg-[#C7F36B]';
                return (
                  <button
                    key={`bar-${item.card.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectReviewIndex(idx)}
                    title={`#${idx + 1} ${item.card.answer}`}
                    aria-label={`#${idx + 1} ${item.card.answer}を選択`}
                    className={`flex-1 h-full rounded-[3px] transition-opacity ${barTone} ${
                      isSelected
                        ? 'ring-2 ring-offset-1 ring-[#202124] dark:ring-[#F3F4F2] dark:ring-offset-[#121417] opacity-100'
                        : 'opacity-80 hover:opacity-100'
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
              const memLevel = getCardMemoryLevel(
                progress.cardRecords[item.card.id]
              );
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
                  <div className="min-w-0 space-y-1">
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
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
