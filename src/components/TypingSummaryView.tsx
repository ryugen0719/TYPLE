import { useEffect, useRef } from 'react';
import { ArrowRight, Play, RotateCcw, Volume2 } from 'lucide-react';
import type { LessonSummary, QaCard } from '../types/qa';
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
  selectedReviewIndex: number;
  onSelectReviewIndex: (index: number) => void;
  nextChronologicalRangeLabel: string | null;
  onNextChronologicalBatch: () => void;
  onRetryMissed: () => void;
  onPlayAgain: () => void;
  onChangeSetup: () => void;
  onSpeakAnswer: (card: QaCard) => void;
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
      return 'text-amber-600 dark:text-amber-400';
    case 'S':
      return 'text-blue-700 dark:text-blue-400';
    case 'A':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'B':
      return 'text-slate-800 dark:text-slate-200';
    case 'C':
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function TypingSummaryView({
  rule,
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
  selectedReviewIndex,
  onSelectReviewIndex,
  nextChronologicalRangeLabel,
  onNextChronologicalBatch,
  onRetryMissed,
  onPlayAgain,
  onChangeSetup,
  onSpeakAnswer,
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
            <span className="block text-[11px] font-bold tracking-widest text-slate-400 dark:text-slate-500">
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
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{rule === 'time-60' ? '60秒タイムアタック' : 'ラウンド結果'}</span>
              <span aria-hidden="true">·</span>
              <span>{rangeSummary}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatDuration(elapsedMs)}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3">
              <span
                data-testid="typing-final-score"
                className="font-mono text-3xl sm:text-4xl font-bold text-slate-900 dark:text-slate-100 tabular-nums"
              >
                {score.toLocaleString()}
                <span className="text-sm font-medium text-slate-400 dark:text-slate-500 ml-1">
                  pt
                </span>
              </span>
              {recordSummary?.isNewBestScore && (
                <span
                  data-testid="typing-new-best"
                  className="text-xs font-bold tracking-wider text-amber-600 dark:text-amber-400"
                >
                  NEW BEST
                  {scoreDelta !== null && scoreDelta > 0
                    ? ` (+${scoreDelta.toLocaleString()} pt)`
                    : ''}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {getRankMessage(rank)}
            </p>
          </div>
        </div>
      </div>

      {/* Unboxed 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200 dark:border-slate-800">
        <div>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            クリア数
          </span>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {clearedCount}
            {rule !== 'time-60' && (
              <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
                /{outcomes.length}
              </span>
            )}
          </span>
          {(noHintClearCount > 0 || perfectCount > 0) && (
            <span
              data-testid="typing-summary-no-hint"
              className="block text-[11px] font-medium tabular-nums mt-0.5 text-emerald-700 dark:text-emerald-400"
            >
              ノーヒント {noHintClearCount}問
              {perfectCount > 0 && (
                <span className="text-slate-400 dark:text-slate-500 ml-1">
                  (ノーミス {perfectCount})
                </span>
              )}
            </span>
          )}
        </div>
        <div>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            正確率
          </span>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {accuracyPct}
            <span className="text-sm font-medium text-slate-400 dark:text-slate-500">
              %
            </span>
          </span>
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              最大コンボ
            </span>
            {recordSummary?.isNewBestCombo && (
              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                BEST
              </span>
            )}
          </div>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
            {maxCombo}
          </span>
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              平均速度
            </span>
            {recordSummary?.isNewBestKps && (
              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                BEST
              </span>
            )}
          </div>
          <span className="font-mono text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {keysPerSec.toFixed(1)}
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500 ml-0.5">
              打/秒
            </span>
          </span>
        </div>
      </div>

      {/* Daily Goal & Memory Level-Up Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
        <div className="flex-1 max-w-md space-y-1.5">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              今日の目標：{progress.todayCleared} / {progress.dailyGoal}問
              {progress.todayCleared >= progress.dailyGoal && (
                <span className="ml-2 font-bold text-emerald-700 dark:text-emerald-400">
                  達成
                </span>
              )}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              連続 {progress.streakDays}日
            </span>
          </div>
          <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full origin-left transition-transform duration-200 ${
                progress.todayCleared >= progress.dailyGoal
                  ? 'bg-emerald-600 dark:bg-emerald-500'
                  : 'bg-blue-600 dark:bg-blue-500'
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
              <span className="font-medium text-slate-700 dark:text-slate-200">
                授業{activeCourse.lessonNumber} 定着 {activeCourseMastered}/
                {activeCourseTotal}問
                {activeCourseMastered >= activeCourseTotal && (
                  <span className="ml-1.5 font-bold text-emerald-700 dark:text-emerald-400">
                    コース完了
                  </span>
                )}
              </span>
            )}
          {recordSummary && recordSummary.memoryLevelUps > 0 && (
            <span className="font-bold text-blue-700 dark:text-blue-400">
              記憶Lvアップ +{recordSummary.memoryLevelUps}
            </span>
          )}
          {recordSummary && recordSummary.newlyMasteredCount > 0 && (
            <span className="font-bold text-emerald-700 dark:text-emerald-400">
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-bold hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-bold hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
            <span>
              {nextCourse
                ? `次のコースへ進む：授業${nextCourse.lessonNumber}`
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-bold hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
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
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>
              {activeCourse ? 'もう一度このコースをやる' : 'この範囲をもう1回'}
            </span>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
              P
            </span>
          </button>
        )}

        {nextChronologicalRangeLabel && activeCourse && onAdvanceToNextCourse && (
          <button
            type="button"
            data-testid="typing-next-course"
            onClick={onAdvanceToNextCourse}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 text-sm font-bold hover:bg-blue-100/70 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>
              {nextCourse
                ? `次のコースへ：授業${nextCourse.lessonNumber}`
                : '最終まとめ（全範囲）へ'}
            </span>
            <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 hidden sm:inline">
              N
            </span>
          </button>
        )}

        {reviewCards.length > 0 && (
          <button
            type="button"
            data-testid="typing-retry-missed"
            onClick={onRetryMissed}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200 text-sm font-bold hover:bg-blue-100/70 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>ミス復習（{reviewCards.length}問）</span>
            <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 hidden sm:inline">
              R
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onChangeSetup}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <span>コース一覧に戻る</span>
          <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
            Esc
          </span>
        </button>
      </div>

      {/* Round Outcome Segmented Bar Graph & Keyboard-Navigable Review List */}
      {outcomes.length > 0 && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <h2 className="font-bold tracking-wider">
                出題一覧（{outcomes.length}問）
              </h2>
              <span className="hidden sm:inline font-mono text-[11px] text-slate-400 dark:text-slate-500">
                ↑↓ 選択 · V 音声再生 · G 音声読み上げへ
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
                const barTone = item.skipped
                  ? 'bg-slate-300 dark:bg-slate-700'
                  : item.hadMiss || item.hintUsed
                    ? 'bg-blue-500 dark:bg-blue-400'
                    : 'bg-emerald-500 dark:bg-emerald-400';
                return (
                  <button
                    key={`bar-${item.card.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectReviewIndex(idx)}
                    title={`#${idx + 1} ${item.card.answer}`}
                    aria-label={`#${idx + 1} ${item.card.answer}を選択`}
                    className={`flex-1 h-full rounded-[3px] transition-opacity ${barTone} ${
                      isSelected
                        ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-slate-100 dark:ring-offset-slate-950 opacity-100'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-200 dark:border-slate-800 max-h-[34vh] overflow-y-auto">
            {outcomes.map((item, idx) => {
              const isSelected = idx === selectedReviewIndex;
              const memLevel = getCardMemoryLevel(
                progress.cardRecords[item.card.id]
              );
              const statusLabel = item.skipped
                ? 'パス'
                : item.wasRequeued
                  ? '再出題クリア'
                  : item.hadMiss && item.hintUsed
                    ? `ミス${item.missCount} · ヒント`
                    : item.hadMiss
                      ? `ノーヒント（ミス${item.missCount}）`
                      : item.hintUsed
                        ? 'ヒント使用'
                        : 'ノーヒント PERFECT';
              const statusTone = item.skipped
                ? 'text-rose-700 dark:text-rose-400'
                : item.wasRequeued
                  ? 'text-blue-700 dark:text-blue-400'
                  : item.hintUsed
                    ? 'text-slate-500 dark:text-slate-400'
                    : item.hadMiss
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400';

              return (
                <div
                  key={`${item.card.id}-${idx}`}
                  ref={(el) => {
                    rowRefs.current[idx] = el;
                  }}
                  onClick={() => onSelectReviewIndex(idx)}
                  className={`py-3 px-2.5 rounded-md flex items-start justify-between gap-4 transition-colors ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/60'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.card.questionType === 'cloze' ? '長文穴埋め' : '語句'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className={`font-medium ${statusTone}`}>
                        {statusLabel}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Lv.{memLevel} {getMemoryLevelLabel(memLevel)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {item.card.question}
                    </p>
                    <p className="font-reading text-base font-bold text-slate-900 dark:text-slate-100">
                      {item.card.answer}
                      {item.card.questionType === 'term' &&
                        item.card.reading !== item.card.answer && (
                          <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                            （{item.card.reading}）
                          </span>
                        )}
                    </p>
                    {item.card.aliases && item.card.aliases.length > 0 && (
                      <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        別名：
                        {item.card.aliases
                          .map((a) => `${a.text}（${a.reading}）`)
                          .join(' / ')}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSpeakAnswer(item.card);
                    }}
                    aria-label={`${item.card.answer}を読み上げる`}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-400 hover:text-blue-700 hover:bg-white dark:hover:text-blue-400 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
