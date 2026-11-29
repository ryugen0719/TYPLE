import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  HelpCircle,
  Keyboard,
  Layers,
  RotateCcw,
  X,
} from 'lucide-react';
import type {
  ClozeSegment,
  MaterialSource,
  QaCard,
  SubjectDeckDefinition,
  TypingDifficulty,
  UnitPrefix,
} from '../types/qa';
import {
  applyAnkiRatingToProgress,
  getAnkiReviewBuckets,
  isCardMemoryMiss,
  previewAllAnkiRatings,
  type AnkiRating,
  type AnkiReviewEntry,
} from '../utils/ankiSrs';
import {
  createTypingTarget,
  getDisplayGuide,
  isEnglishTypingTarget,
  processTypingKey,
  type RomajiState,
} from '../utils/romajiEngine';
import {
  buildAliasParts,
  getClozeBlanks,
  hasCardAliases,
  isMultiAnswerTerm,
  isTypableCard,
} from '../utils/typingCardUtils';
import { formatUnitLabel, formatUnitNoun } from '../utils/studyEngine';
import { SubjectSwitcherBar } from './SubjectSwitcherBar';
import {
  createMultiAnswerState,
  getCircledNumber,
  getMultiAnswerGuide,
  processMultiAnswerKey,
  resetMultiAnswerPartialInput,
  type MultiAnswerState,
} from '../utils/multiAnswer';
import {
  getCardMemoryLevel,
  getMemoryLevelLabel,
  type TypingProgressStore,
} from '../utils/typingProgress';
import {
  playBlankClear,
  playCardClear,
  playHintReveal,
  playKeyHit,
  playKeyMiss,
  playMoraCommit,
  playRoundComplete,
} from '../utils/typingSfx';

type ReviewPhase = 'overview' | 'session' | 'done';
type ReviewMode = 'typing' | 'flashcard';
type ReviewScope = 'all' | 'selected';

interface ReviewQueueItem {
  card: QaCard;
  isRelearnInSession: boolean;
}

interface AnkiReviewStageProps {
  allCards: QaCard[];
  scopedCards: QaCard[];
  hasCustomRange: boolean;
  rangeSummary: string;
  unitPrefix?: UnitPrefix;
  subjects?: SubjectDeckDefinition[];
  activeSubjectId?: string;
  lastDeckBySource?: Partial<Record<MaterialSource, string>>;
  lastDeckBySubject?: Record<string, string>;
  onSelectSubject?: (subjectId: string) => void;
  onOpenMaterials?: (initialTab?: MaterialSource) => void;
  onOpenDeckStudio?: (mode?: 'editor' | 'import') => void;
  progress: TypingProgressStore;
  onUpdateProgress: (next: TypingProgressStore) => void;
  difficulty: TypingDifficulty;
  typingSfx: boolean;
  isModalOpen: boolean;
  onSwitchToTyping: () => void;
}

export function AnkiReviewStage({
  allCards,
  scopedCards,
  hasCustomRange,
  rangeSummary,
  unitPrefix = '授業',
  subjects = [],
  activeSubjectId,
  lastDeckBySource,
  lastDeckBySubject,
  onSelectSubject,
  onOpenMaterials,
  onOpenDeckStudio,
  progress,
  onUpdateProgress,
  difficulty,
  typingSfx,
  isModalOpen,
  onSwitchToTyping,
}: AnkiReviewStageProps) {
  const unitNoun = formatUnitNoun(unitPrefix);
  const [phase, setPhase] = useState<ReviewPhase>('overview');
  const [reviewScope, setReviewScope] = useState<ReviewScope>('all');
  const [reviewMode, setReviewMode] = useState<ReviewMode>('typing');
  const [maskAnswersInList, setMaskAnswersInList] = useState<boolean>(false);
  const [revealedListIds, setRevealedListIds] = useState<Set<string>>(
    () => new Set()
  );

  // Reset to overview whenever active subject switches
  useEffect(() => {
    setPhase('overview');
    setQueue([]);
    setStep('recall');
    setRevealedListIds(new Set());
  }, [activeSubjectId]);

  // Active Anki review session state
  const [queue, setQueue] = useState<ReviewQueueItem[]>([]);
  const [step, setStep] = useState<'recall' | 'rate'>('recall');
  const [recommendedRating, setRecommendedRating] =
    useState<AnkiRating>('good');
  const [sessionCompletedCount, setSessionCompletedCount] = useState<number>(0);
  const [sessionAgainCount, setSessionAgainCount] = useState<number>(0);
  const [sessionGraduatedCount, setSessionGraduatedCount] = useState<number>(0);
  const [lastRatedFeedback, setLastRatedFeedback] = useState<string | null>(
    null
  );

  // Typing recall state inside Anki session
  const [blankIndex, setBlankIndex] = useState<number>(0);
  const [romajiState, setRomajiState] = useState<RomajiState | null>(null);
  const [multiAnswerState, setMultiAnswerState] =
    useState<MultiAnswerState | null>(null);
  const isEnglishTarget = useMemo(
    () =>
      multiAnswerState
        ? multiAnswerState.candidates.some((c) =>
            isEnglishTypingTarget(c.romaji)
          )
        : isEnglishTypingTarget(romajiState),
    [multiAnswerState, romajiState]
  );
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [missFlashCount, setMissFlashCount] = useState<number>(0);
  const [lastWrongKey, setLastWrongKey] = useState<string | null>(null);
  const [imeWarning, setImeWarning] = useState<boolean>(false);

  const cardMissCountRef = useRef<number>(0);
  const cardHintUsedRef = useRef<boolean>(false);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  const activePool = useMemo(
    () =>
      reviewScope === 'selected' && hasCustomRange ? scopedCards : allCards,
    [allCards, hasCustomRange, reviewScope, scopedCards]
  );

  const nowMs = Date.now();
  const buckets = useMemo(
    () => getAnkiReviewBuckets(activePool, progress, nowMs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activePool, progress, phase]
  );

  // Combine dueNow + any remaining unmemorized entries for the batch review list (deduplicated)
  const batchConfirmList = useMemo<AnkiReviewEntry[]>(() => {
    const seen = new Set<string>();
    const list: AnkiReviewEntry[] = [];
    for (const entry of buckets.dueNow) {
      if (!seen.has(entry.card.id)) {
        seen.add(entry.card.id);
        list.push(entry);
      }
    }
    for (const entry of buckets.unmemorized) {
      if (!seen.has(entry.card.id)) {
        seen.add(entry.card.id);
        list.push(entry);
      }
    }
    return list;
  }, [buckets.dueNow, buckets.unmemorized]);

  const loadTypingTargetForCard = useCallback(
    (card: QaCard, nextBlankIdx: number) => {
      if (!isTypableCard(card)) {
        setRomajiState(null);
        setMultiAnswerState(null);
        return;
      }
      if (isMultiAnswerTerm(card)) {
        setBlankIndex(0);
        setRomajiState(null);
        setMultiAnswerState(createMultiAnswerState(card.answerParts!, 'all'));
      } else if (hasCardAliases(card)) {
        setBlankIndex(0);
        setRomajiState(null);
        setMultiAnswerState(
          createMultiAnswerState(
            buildAliasParts(card),
            difficulty === 'high' ? 'all' : 'any'
          )
        );
      } else {
        const blanks = getClozeBlanks(card);
        const reading =
          card.questionType === 'cloze'
            ? (blanks[nextBlankIdx]?.reading ?? '')
            : card.reading;
        setBlankIndex(nextBlankIdx);
        setMultiAnswerState(null);
        setRomajiState(createTypingTarget(reading));
      }
      setHintLevel(0);
      setLastWrongKey(null);
      setImeWarning(false);
      if (nextBlankIdx === 0) {
        cardMissCountRef.current = 0;
        cardHintUsedRef.current = false;
      }
    },
    [difficulty]
  );

  const startSession = useCallback(
    (entries: AnkiReviewEntry[], mode: ReviewMode) => {
      if (entries.length === 0) return;
      const items: ReviewQueueItem[] = entries.map((e) => ({
        card: e.card,
        isRelearnInSession: e.state === 'relearning',
      }));
      setReviewMode(mode);
      setQueue(items);
      setStep('recall');
      setRecommendedRating('good');
      setSessionCompletedCount(0);
      setSessionAgainCount(0);
      setSessionGraduatedCount(0);
      setLastRatedFeedback(null);
      setPhase('session');
      if (mode === 'typing') {
        loadTypingTargetForCard(items[0].card, 0);
      } else {
        setRomajiState(null);
        setMultiAnswerState(null);
        cardMissCountRef.current = 0;
        cardHintUsedRef.current = false;
      }
    },
    [loadTypingTargetForCard]
  );

  const currentItem = queue[0] ?? null;
  const currentCard = currentItem?.card ?? null;
  const currentRecord = currentCard
    ? progress.cardRecords[currentCard.id]
    : undefined;
  const ratingPreviews = useMemo(
    () => previewAllAnkiRatings(currentRecord),
    [currentRecord]
  );

  const currentBlanks = useMemo(
    () => (currentCard ? getClozeBlanks(currentCard) : []),
    [currentCard]
  );

  const enterRateStep = useCallback(
    (suggested: AnkiRating, playChime: boolean) => {
      setRecommendedRating(suggested);
      setStep('rate');
      if (playChime && typingSfx) {
        if (suggested === 'again') {
          playKeyMiss();
        } else if (suggested === 'hard') {
          playCardClear('no-hint');
        } else {
          playCardClear('perfect');
        }
      }
    },
    [typingSfx]
  );

  const handleRateCard = useCallback(
    (rating: AnkiRating) => {
      if (phase !== 'session' || step !== 'rate' || !currentCard) return;

      const { nextStore, preview } = applyAnkiRatingToProgress(
        progress,
        currentCard.id,
        rating
      );
      onUpdateProgress(nextStore);

      const remaining = queue.slice(1);
      if (preview.requeueInSession) {
        // True Anki behavior: "もう一度" brings the card back 2–3 slots later in this session!
        const insertAt = Math.min(remaining.length, 2);
        remaining.splice(insertAt, 0, {
          card: currentCard,
          isRelearnInSession: true,
        });
        setSessionAgainCount((c) => c + 1);
        setLastRatedFeedback(
          `「${currentCard.answer}」をこの復習セッション内でもう一度出題します`
        );
        if (typingSfx) playKeyMiss();
      } else {
        setSessionCompletedCount((c) => c + 1);
        if (preview.nextState === 'review') {
          setSessionGraduatedCount((c) => c + 1);
        }
        setLastRatedFeedback(
          `「${currentCard.answer}」→ 次回 ${preview.intervalLabel}`
        );
        if (typingSfx) {
          if (rating === 'hard') playBlankClear();
          else playCardClear('no-hint');
        }
      }

      if (remaining.length === 0) {
        setQueue([]);
        setPhase('done');
        if (typingSfx) playRoundComplete(true, 'S');
        return;
      }

      setQueue(remaining);
      setStep('recall');
      if (reviewMode === 'typing') {
        loadTypingTargetForCard(remaining[0].card, 0);
      } else {
        cardMissCountRef.current = 0;
        cardHintUsedRef.current = false;
      }
    },
    [
      currentCard,
      loadTypingTargetForCard,
      onUpdateProgress,
      phase,
      progress,
      queue,
      reviewMode,
      step,
      typingSfx,
    ]
  );

  const handleAdvanceHint = useCallback(() => {
    if (
      phase !== 'session' ||
      step !== 'recall' ||
      reviewMode !== 'typing' ||
      hintLevel >= 3
    ) {
      return;
    }
    const next = (hintLevel + 1) as 1 | 2 | 3;
    cardHintUsedRef.current = true;
    setHintLevel(next);
    if (typingSfx) playHintReveal(next);
  }, [hintLevel, phase, reviewMode, step, typingSfx]);

  const handleTypingCharacter = useCallback(
    (key: string) => {
      if (
        phase !== 'session' ||
        step !== 'recall' ||
        reviewMode !== 'typing' ||
        !currentCard
      ) {
        return;
      }
      const normalized = key === ' ' ? ' ' : key.toLowerCase();
      if (normalized.length !== 1 || !/^[a-z0-9'. -]$/.test(normalized)) return;
      setImeWarning(false);

      const finishCardTyping = () => {
        const missCount = cardMissCountRef.current;
        const hintUsed = cardHintUsedRef.current;
        const memoryMiss = isCardMemoryMiss({
          skipped: false,
          hintUsed,
          missCount,
        });
        const suggested: AnkiRating = memoryMiss
          ? 'again'
          : missCount === 0
            ? 'good'
            : 'good';
        enterRateStep(suggested, true);
      };

      const recordMiss = () => {
        cardMissCountRef.current += 1;
        setMissFlashCount((c) => c + 1);
        setLastWrongKey(normalized);
        if (typingSfx) playKeyMiss();
      };

      if (multiAnswerState) {
        const res = processMultiAnswerKey(multiAnswerState, normalized);
        if (!res.matched) {
          recordMiss();
          return;
        }
        setLastWrongKey(null);
        setMultiAnswerState(res.nextState);
        if (res.allCompleted) {
          finishCardTyping();
        } else if (res.completedPartIndex !== null) {
          if (typingSfx) playBlankClear();
          setHintLevel(0);
        } else if (typingSfx) {
          if (res.kanaCommitted) playMoraCommit(5, normalized);
          else playKeyHit(5, normalized);
        }
        return;
      }

      if (!romajiState) return;
      const res = processTypingKey(romajiState, normalized);
      if (!res.matched) {
        recordMiss();
        return;
      }
      setLastWrongKey(null);
      const kanaCommitted =
        res.nextState.committedKana.length > romajiState.committedKana.length;
      setRomajiState(res.nextState);
      if (res.completed) {
        if (
          currentCard.questionType === 'cloze' &&
          blankIndex + 1 < currentBlanks.length
        ) {
          if (typingSfx) playBlankClear();
          loadTypingTargetForCard(currentCard, blankIndex + 1);
        } else {
          finishCardTyping();
        }
      } else if (typingSfx) {
        if (kanaCommitted) playMoraCommit(5, normalized);
        else playKeyHit(5, normalized);
      }
    },
    [
      blankIndex,
      currentBlanks.length,
      currentCard,
      enterRateStep,
      loadTypingTargetForCard,
      multiAnswerState,
      phase,
      reviewMode,
      romajiState,
      step,
      typingSfx,
    ]
  );

  // Full keyboard navigation for Overview, Session (Recall + Rating), and Done
  useEffect(() => {
    if (isModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (phase === 'overview') {
        const k = e.key.toLowerCase();
        if (
          (e.key === 'Enter' || e.code === 'Space') &&
          target?.tagName !== 'BUTTON' &&
          batchConfirmList.length > 0
        ) {
          e.preventDefault();
          startSession(
            buckets.dueNow.length > 0 ? buckets.dueNow : batchConfirmList,
            'typing'
          );
        } else if (k === 'f' && batchConfirmList.length > 0) {
          e.preventDefault();
          startSession(
            buckets.dueNow.length > 0 ? buckets.dueNow : batchConfirmList,
            'flashcard'
          );
        } else if (k === 'm' && batchConfirmList.length > 0) {
          e.preventDefault();
          setMaskAnswersInList((v) => !v);
          setRevealedListIds(new Set());
        }
        return;
      }

      if (phase === 'done') {
        if (e.key === 'Enter' || e.code === 'Space') {
          if (target?.tagName === 'BUTTON') return;
          e.preventDefault();
          setPhase('overview');
        } else if (e.key.toLowerCase() === 't') {
          e.preventDefault();
          onSwitchToTyping();
        }
        return;
      }

      // Active Session
      if (step === 'rate') {
        const k = e.key.toLowerCase();
        if (k === '1') {
          e.preventDefault();
          handleRateCard('again');
        } else if (k === '2') {
          e.preventDefault();
          handleRateCard('hard');
        } else if (k === '3') {
          e.preventDefault();
          handleRateCard('good');
        } else if (k === '4') {
          e.preventDefault();
          handleRateCard('easy');
        } else if (e.key === 'Enter' || e.code === 'Space') {
          if (target?.tagName === 'BUTTON') return;
          e.preventDefault();
          handleRateCard(recommendedRating);
        }
        return;
      }

      // Step === 'recall'
      if (reviewMode === 'flashcard') {
        if (e.code === 'Space' || e.key === 'Enter') {
          if (target?.tagName === 'BUTTON') return;
          e.preventDefault();
          enterRateStep('good', false);
        }
        return;
      }

      // Typing recall inside Anki review
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        setImeWarning(true);
        return;
      }
      if (e.key === 'Backspace' && multiAnswerState) {
        const view = getMultiAnswerGuide(multiAnswerState);
        if (view.hasPartialInput) {
          e.preventDefault();
          setMultiAnswerState((prev) =>
            prev ? resetMultiAnswerPartialInput(prev) : prev
          );
          setLastWrongKey(null);
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (isEnglishTarget) {
          handleTypingCharacter(' ');
        } else {
          handleAdvanceHint();
        }
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        handleAdvanceHint();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        cardHintUsedRef.current = true;
        enterRateStep('again', true);
        return;
      }
      if (e.key.length === 1 && /^[a-zA-Z0-9'.-]$/.test(e.key)) {
        e.preventDefault();
        handleTypingCharacter(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    batchConfirmList,
    buckets.dueNow,
    enterRateStep,
    handleAdvanceHint,
    handleRateCard,
    handleTypingCharacter,
    isEnglishTarget,
    isModalOpen,
    multiAnswerState,
    onSwitchToTyping,
    phase,
    recommendedRating,
    reviewMode,
    romajiState,
    startSession,
    step,
  ]);

  const multiGuide = useMemo(
    () => (multiAnswerState ? getMultiAnswerGuide(multiAnswerState) : null),
    [multiAnswerState]
  );
  const singleGuide = useMemo(
    () => (romajiState ? getDisplayGuide(romajiState) : null),
    [romajiState]
  );
  const guide = multiGuide ? multiGuide.guide : singleGuide;

  // --- OVERVIEW SCREEN ---
  if (phase === 'overview') {
    const startTargetEntries =
      buckets.dueNow.length > 0 ? buckets.dueNow : batchConfirmList;
    const dueCount = buckets.dueNow.length;
    const unmemorizedCount = batchConfirmList.length;

    return (
      <section
        aria-label="Anki式 復習デッキ"
        data-testid="anki-review-overview"
        className="w-full max-w-3xl mx-auto flex flex-col gap-7 py-4"
      >
        {subjects.length > 0 && onSelectSubject && (
          <SubjectSwitcherBar
            subjects={subjects}
            activeSubjectId={activeSubjectId ?? ''}
            lastDeckBySource={lastDeckBySource}
            lastDeckBySubject={lastDeckBySubject}
            onSelectSubject={onSelectSubject}
            onOpenMaterials={onOpenMaterials}
            onOpenDeckStudio={onOpenDeckStudio}
            variant="compact"
            testIdPrefix="review"
            ariaLabel="復習教科の切替"
          />
        )}

        {/* Zone 1: Focal Deck Header + Unboxed Telemetry + Primary Actions */}
        <div className="space-y-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span data-testid="anki-due-stat">
                いま復習{' '}
                <strong
                  className={`font-mono font-semibold ${
                    dueCount > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {dueCount}問
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span data-testid="anki-unmemorized-stat">
                未定着{' '}
                <strong className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                  {unmemorizedCount}問
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span>
                定着済み{' '}
                <strong className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {buckets.scheduledUpcoming.length}問
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <h1 className="font-reading text-2xl sm:text-[28px] font-bold text-slate-900 dark:text-slate-100 leading-snug tracking-tight [text-wrap:balance]">
                復習デッキ（間隔反復）
              </h1>

              {hasCustomRange && (
                <div
                  role="group"
                  aria-label="復習対象の範囲"
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg"
                >
                  <button
                    type="button"
                    aria-pressed={reviewScope === 'all'}
                    onClick={() => setReviewScope('all')}
                    className={`px-2.5 py-1 min-h-[30px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      reviewScope === 'all'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    全範囲
                  </button>
                  <button
                    type="button"
                    aria-pressed={reviewScope === 'selected'}
                    onClick={() => setReviewScope('selected')}
                    className={`px-2.5 py-1 min-h-[30px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      reviewScope === 'selected'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {rangeSummary}
                  </button>
                </div>
              )}
            </div>

            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              ヒントを使った問題・パスした問題・3文字以上ミスした問題だけを自動で集めています（1〜2文字の軽い誤字はミスに入れません）。
            </p>
          </div>

          {startTargetEntries.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="anki-start-typing-btn"
                onClick={() => startSession(startTargetEntries, 'typing')}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3 min-h-[48px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm sm:text-base font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-offset-[#121417]"
              >
                <Keyboard className="w-4 h-4" aria-hidden="true" />
                <span>
                  タイピングで復習（{startTargetEntries.length}問）
                </span>
                <span className="font-mono text-xs opacity-75 hidden sm:inline">
                  Enter
                </span>
              </button>

              <button
                type="button"
                data-testid="anki-start-flashcard-btn"
                onClick={() => startSession(startTargetEntries, 'flashcard')}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[48px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F] transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-4 h-4 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
                <span>カード確認で復習</span>
                <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline">
                  F
                </span>
              </button>
            </div>
          ) : (
            <div
              data-testid="anki-empty-state"
              className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-4"
            >
              <div className="space-y-1">
                <p className="font-reading text-base font-bold text-slate-800 dark:text-slate-100">
                  {buckets.practicedCount === 0
                    ? 'まだ復習対象の問題がありません'
                    : 'いま復習待ちの問題はありません'}
                </p>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  {buckets.practicedCount === 0
                    ? 'タイピングコースを進めると、覚えられていない問題がここにまとまり、忘れる前に復習できます。'
                    : `すべての学習済みカードが次回スケジュールまで定着しています。新しい${unitNoun}コースに進むか、定着済みカードを先取り復習できます。`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onSwitchToTyping}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-bold hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
                >
                  <span>タイピングコースへ</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                {buckets.scheduledUpcoming.length > 0 && (
                  <button
                    type="button"
                    data-testid="anki-cram-upcoming-btn"
                    onClick={() =>
                      startSession(
                        buckets.scheduledUpcoming.slice(0, 15),
                        'flashcard'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    <span>
                      定着済みを先取り確認（
                      {Math.min(15, buckets.scheduledUpcoming.length)}問）
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Zone 2: Batch Review List (覚えられていない問題をまとめて確認) */}
        {batchConfirmList.length > 0 && (
          <div
            data-testid="anki-unmemorized-list"
            className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                覚えられていない・復習待ちの問題（{batchConfirmList.length}問）
              </h2>
              <button
                type="button"
                data-testid="anki-toggle-mask-btn"
                onClick={() => {
                  setMaskAnswersInList((v) => !v);
                  setRevealedListIds(new Set());
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {maskAnswersInList ? (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>答えをすべて表示</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>答えを隠して確認</span>
                  </>
                )}
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
                  [M]
                </span>
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-y border-slate-100 dark:border-slate-800/80">
              {batchConfirmList.map((entry) => {
                const isRevealed =
                  !maskAnswersInList || revealedListIds.has(entry.card.id);
                const memLvl = getCardMemoryLevel(entry.record);
                return (
                  <div
                    key={entry.card.id}
                    data-testid={`anki-list-row-${entry.card.id}`}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        <span
                          className={`font-semibold ${
                            entry.state === 'relearning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-blue-700 dark:text-blue-400'
                          }`}
                        >
                          {entry.statusLabel}
                        </span>
                        {entry.card.lessonNumber !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {formatUnitLabel(entry.card.lessonNumber, unitPrefix)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          記憶 Lv.{memLvl} {getMemoryLevelLabel(memLvl)}
                        </span>
                        {entry.lapses > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-rose-600 dark:text-rose-400">
                              要再確認 {entry.lapses}回
                            </span>
                          </>
                        )}
                      </div>

                      <p className="font-reading text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed">
                        {entry.card.question}
                      </p>

                      {isRevealed ? (
                        <div className="space-y-0.5">
                          <p className="font-reading text-base font-bold text-blue-800 dark:text-blue-300">
                            {entry.card.answer}
                            {entry.card.reading !== entry.card.answer && (
                              <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                                {entry.card.reading}
                              </span>
                            )}
                          </p>
                          {entry.card.aliases && entry.card.aliases.length > 0 && (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              別名：
                              {entry.card.aliases
                                .map((a) => `${a.text}（${a.reading}）`)
                                .join('・')}
                            </p>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedListIds((prev) => {
                              const next = new Set(prev);
                              next.add(entry.card.id);
                              return next;
                            })
                          }
                          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline py-1"
                        >
                          答えを表示する
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startSession([entry], 'typing')}
                        className="px-2.5 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#245BDB] dark:hover:text-[#8AB0F8] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap"
                      >
                        この1問を復習
                      </button>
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

  // --- SESSION COMPLETE SCREEN ---
  if (phase === 'done') {
    return (
      <section
        aria-label="復習完了"
        data-testid="anki-session-done"
        className="w-full max-w-2xl mx-auto flex flex-col justify-center gap-6 py-8 animate-card-enter"
      >
        <div className="space-y-2">
          <p className="inline-block px-2.5 py-0.5 rounded-md bg-[#C7F36B] text-[#1F3506] text-xs font-bold">
            復習セッション完了
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tracking-tight">
            今回の復習をやり切りました
          </h1>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6]">
            記憶の定着に合わせて次回の復習日を自動スケジュールしました。忘れる頃にまた自動で復習デッキに表示されます。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 py-5 border-y border-[#E8EAE6] dark:border-[#2A2E35] text-sm tabular-nums">
          <div>
            <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6] block">
              クリアした問題
            </span>
            <strong className="font-mono text-2xl font-bold text-[#202124] dark:text-[#F3F4F2]">
              {sessionCompletedCount}問
            </strong>
          </div>
          <div>
            <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6] block">
              定着スケジュールへ
            </span>
            <strong className="font-mono text-2xl font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
              {sessionGraduatedCount}問
            </strong>
          </div>
          {sessionAgainCount > 0 && (
            <div>
              <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6] block">
                セッション内再確認
              </span>
              <strong className="font-mono text-2xl font-bold text-[#B8421B] dark:text-[#FF885E]">
                {sessionAgainCount}回
              </strong>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="anki-back-to-overview-btn"
            onClick={() => setPhase('overview')}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>復習デッキへ戻る</span>
            <span className="font-mono text-xs opacity-75 hidden sm:inline">
              Enter
            </span>
          </button>
          <button
            type="button"
            onClick={onSwitchToTyping}
            className="inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F] transition-colors whitespace-nowrap"
          >
            <span>タイピングコースへ</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  // --- ACTIVE ANKI SESSION ---
  if (!currentCard) return null;

  const totalWork = sessionCompletedCount + queue.length;
  const sessionRatio =
    totalWork === 0 ? 1 : sessionCompletedCount / Math.max(1, totalWork);
  const isCloze = currentCard.questionType === 'cloze';
  const isAliasCard = hasCardAliases(currentCard);
  const isHighLevelAlias =
    isAliasCard &&
    difficulty === 'high' &&
    multiAnswerState !== null &&
    multiGuide !== null;
  const isMultiSlot =
    (isMultiAnswerTerm(currentCard) || isHighLevelAlias) &&
    multiAnswerState !== null &&
    multiGuide !== null;
  const getSlotLabel = (idx: number) =>
    isHighLevelAlias
      ? idx === 0
        ? '本名'
        : '別名'
      : getCircledNumber(idx);

  const ratingButtons: {
    id: AnkiRating;
    keyHint: string;
    label: string;
    sub: string;
    toneClass: string;
    recommendedRing: string;
  }[] = [
    {
      id: 'again',
      keyHint: '1',
      label: 'もう一度',
      sub: `${ratingPreviews.again.intervalLabel} · セッション内再出題`,
      toneClass:
        'border-[#FF885E]/50 text-[#B8421B] dark:text-[#FF885E] hover:bg-[#FF885E]/12',
      recommendedRing:
        'bg-[#FF885E]/12 ring-2 ring-[#FF885E]',
    },
    {
      id: 'hard',
      keyHint: '2',
      label: '難しい',
      sub: ratingPreviews.hard.intervalLabel,
      toneClass:
        'border-[#E8EAE6] dark:border-[#2A2E35] text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F]',
      recommendedRing:
        'bg-[#EEF0EB] dark:bg-[#23272F] ring-2 ring-[#5F6368] dark:ring-[#9AA0A6]',
    },
    {
      id: 'good',
      keyHint: '3',
      label: '正解',
      sub: ratingPreviews.good.intervalLabel,
      toneClass:
        'border-[#245BDB]/40 dark:border-[#5B87F5]/50 text-[#245BDB] dark:text-[#5B87F5] hover:bg-[#245BDB]/8',
      recommendedRing:
        'bg-[#245BDB]/10 dark:bg-[#5B87F5]/15 ring-2 ring-[#245BDB] dark:ring-[#5B87F5]',
    },
    {
      id: 'easy',
      keyHint: '4',
      label: '簡単',
      sub: ratingPreviews.easy.intervalLabel,
      toneClass:
        'border-[#94D82D]/60 dark:border-[#C7F36B]/50 text-[#3D6E0A] dark:text-[#C7F36B] hover:bg-[#C7F36B]/20',
      recommendedRing:
        'bg-[#C7F36B]/30 dark:bg-[#C7F36B]/18 ring-2 ring-[#94D82D] dark:ring-[#C7F36B]',
    },
  ];

  return (
    <article
      aria-label="Anki式 復習セッション"
      data-testid="anki-review-session"
      className="w-full max-w-4xl mx-auto flex flex-col justify-center gap-6 sm:gap-7 py-2"
    >
      {/* Clean Unboxed Session HUD */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm tabular-nums">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <span
              data-testid="anki-session-remaining"
              className="font-mono font-bold text-slate-900 dark:text-slate-100"
            >
              残り {queue.length}問
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              ·
            </span>
            <span>完了 {sessionCompletedCount}問</span>
            {currentItem?.isRelearnInSession && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-bold text-amber-700 dark:text-amber-400">
                  再確認
                </span>
              </>
            )}
            {currentCard.lessonNumber !== null && (
              <>
                <span
                  aria-hidden="true"
                  className="text-slate-300 dark:text-slate-700 hidden sm:inline"
                >
                  ·
                </span>
                <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                  {formatUnitLabel(currentCard.lessonNumber, unitPrefix)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {lastRatedFeedback && (
              <span className="hidden md:inline text-xs text-slate-400 dark:text-slate-500 truncate max-w-[260px]">
                {lastRatedFeedback}
              </span>
            )}
            <button
              type="button"
              onClick={() => setPhase('overview')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>一覧に戻る</span>
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full bg-[#E8EAE6] dark:bg-[#2A2E35] rounded-full overflow-hidden">
          <div
            className="h-full w-full bg-[#245BDB] dark:bg-[#5B87F5] origin-left transition-transform duration-200"
            style={{ transform: `scaleX(${Math.max(0.03, sessionRatio)})` }}
          />
        </div>
      </div>

      {/* Question Prompt */}
      <section className="px-1 sm:px-2 space-y-2.5 animate-card-enter" key={currentCard.id}>
        <div className="flex items-center justify-between gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
          <span>
            問題 · 記憶 Lv.{getCardMemoryLevel(currentRecord)}{' '}
            {getMemoryLevelLabel(getCardMemoryLevel(currentRecord))}
          </span>
        </div>

        <h1
          data-testid="anki-question-text"
          className="font-reading text-xl sm:text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] leading-[1.6]"
        >
          {currentCard.question}
        </h1>
      </section>

      {/* Recall Surface OR Answer + Anki 4-Grade Rating Surface */}
      {step === 'recall' ? (
        reviewMode === 'flashcard' || !guide ? (
          <section className="px-1 sm:px-2 pt-2 space-y-4">
            <div className="h-px w-full bg-slate-200 dark:bg-slate-800" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                data-testid="anki-reveal-btn"
                onClick={() => enterRateStep('good', false)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-bold hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap"
              >
                <Eye className="w-4 h-4" aria-hidden="true" />
                <span>答えを表示</span>
                <span className="font-mono text-xs opacity-75 hidden sm:inline">
                  Space
                </span>
              </button>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                頭の中で答えを思い浮かべてから表示してください
              </span>
            </div>
          </section>
        ) : (
          /* Typing Recall inside Anki Review */
          <section
            key={`anki-shake-${missFlashCount}`}
            onClick={() => mobileInputRef.current?.focus()}
            className={`px-1 sm:px-2 pt-2 space-y-3.5 cursor-text ${
              missFlashCount > 0 ? 'animate-typing-shake' : ''
            }`}
          >
            <input
              ref={mobileInputRef}
              type="text"
              inputMode="text"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-label="復習ローマ字入力"
              value=""
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                for (const ch of val) {
                  if (ch === ' ') {
                    if (isEnglishTarget) handleTypingCharacter(' ');
                    else handleAdvanceHint();
                  } else if (/^[a-zA-Z0-9'.-]$/.test(ch)) {
                    handleTypingCharacter(ch);
                  } else {
                    setImeWarning(true);
                  }
                }
              }}
              className="sr-only"
            />

            {isCloze && currentCard.clozeSegments ? (
              <p className="font-reading text-lg sm:text-2xl font-bold text-slate-800 dark:text-slate-200 leading-[2]">
                {currentCard.clozeSegments.map(
                  (seg: ClozeSegment, idx: number) => {
                    if (seg.kind === 'text') return <span key={idx}>{seg.text}</span>;
                    const blankPos = currentBlanks.findIndex(
                      (b) => b.segmentIndex === idx
                    );
                    if (blankPos < blankIndex) {
                      return (
                        <span
                          key={idx}
                          className="inline-block mx-1 px-1 border-b-2 border-emerald-500 text-emerald-700 dark:text-emerald-300"
                        >
                          {seg.text}
                        </span>
                      );
                    }
                    if (blankPos === blankIndex) {
                      return (
                        <span
                          key={idx}
                          className="inline-block mx-1 px-1.5 border-b-2 border-blue-600 dark:border-blue-400 text-blue-700 dark:text-blue-300"
                        >
                          {hintLevel === 3
                            ? seg.text
                            : guide.typedKana ||
                              (hintLevel >= 1
                                ? guide.remainingKana.slice(
                                    0,
                                    hintLevel === 1 ? 1 : guide.remainingKana.length
                                  )
                                : `${seg.reading.length}文字`)}
                        </span>
                      );
                    }
                    return (
                      <span
                        key={idx}
                        className="inline-block mx-1 px-2 border-b-2 border-dashed border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-400 dark:text-slate-500"
                      >
                        {seg.reading.length}文字
                      </span>
                    );
                  }
                )}
              </p>
            ) : isMultiSlot && multiAnswerState && multiGuide ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                  {isHighLevelAlias
                    ? `ハイレベル：本名＋別名の両方入力（${multiGuide.completedCount}/${multiGuide.totalCount}完了）`
                    : `複数回答：${multiGuide.totalCount}つすべて入力（${multiGuide.completedCount}/${multiGuide.totalCount}完了）`}
                </p>
                <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
                  {multiAnswerState.parts.map((part, pIdx) => {
                    const done = multiAnswerState.completedIndices.includes(pIdx);
                    const active = pIdx === multiGuide.focusedPartIndex && (multiGuide.hasPartialInput || hintLevel > 0);
                    if (done) {
                      return (
                        <span
                          key={pIdx}
                          className="inline-flex items-baseline gap-1.5 pb-1 border-b-2 border-emerald-500 font-reading text-2xl font-bold text-emerald-700 dark:text-emerald-300"
                        >
                          <span className="font-mono text-xs">{getSlotLabel(pIdx)}</span>
                          <span>{part.text}</span>
                        </span>
                      );
                    }
                    if (active) {
                      return (
                        <span
                          key={pIdx}
                          className="inline-flex items-baseline gap-1.5 pb-1 border-b-2 border-blue-600 dark:border-blue-400 font-reading text-2xl font-bold text-slate-900 dark:text-slate-100"
                        >
                          <span className="font-mono text-xs text-blue-700 dark:text-blue-400">
                            {getSlotLabel(pIdx)}
                          </span>
                          <span>{guide.typedKana}</span>
                          {hintLevel >= 1 && (
                            <span className="text-slate-400 dark:text-slate-500">
                              {guide.remainingKana.slice(
                                0,
                                hintLevel === 1 ? 1 : guide.remainingKana.length
                              )}
                            </span>
                          )}
                        </span>
                      );
                    }
                    return (
                      <span
                        key={pIdx}
                        className="inline-flex items-baseline gap-1.5 pb-1 border-b-2 border-dashed border-slate-300 dark:border-slate-700 font-mono text-xs text-slate-400 dark:text-slate-500"
                      >
                        <span>{getSlotLabel(pIdx)}</span>
                        <span>{part.reading.length}文字</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {isAliasCard && (
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                    別名でも回答OK
                  </p>
                )}
                {hintLevel === 3 && (
                  <p className="font-reading text-xl font-bold text-slate-900 dark:text-slate-100">
                    {currentCard.answer}
                  </p>
                )}
                <div className="font-reading text-3xl sm:text-[36px] font-bold tracking-wider min-h-[44px] flex items-center flex-wrap">
                  <span className="text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {guide.typedKana}
                  </span>
                  {hintLevel >= 1 && (
                    <span className="text-slate-400 dark:text-slate-500 whitespace-pre-wrap">
                      {(() => {
                        const raw = guide.remainingKana.slice(
                          0,
                          hintLevel === 1 ? 1 : guide.remainingKana.length
                        );
                        return raw.startsWith(' ') ? '␣' + raw.slice(1) : raw;
                      })()}
                    </span>
                  )}
                  {hintLevel === 0 && guide.remainingKana.length > 0 && (
                    <span className="inline-flex items-center flex-wrap gap-2 ml-1.5">
                      {Array.from(guide.remainingKana).map((ch, i) =>
                        ch === ' ' ? (
                          <span
                            key={i}
                            aria-hidden="true"
                            className="inline-block w-3"
                          />
                        ) : (
                          <span
                            key={i}
                            className="inline-block w-4 h-[2px] rounded-full bg-slate-300 dark:bg-slate-600"
                          />
                        )
                      )}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="h-[2px] w-full bg-slate-200 dark:bg-slate-800" />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-lg tracking-wide flex items-center flex-wrap">
                <span className="font-bold text-blue-700 dark:text-blue-400 whitespace-pre-wrap">
                  {guide.typedRomaji}
                </span>
                <span
                  aria-hidden="true"
                  className="inline-block w-[2px] h-5 mx-0.5 bg-blue-700 dark:bg-blue-400 animate-caret-breathe"
                />
                {lastWrongKey && (
                  <span className="text-sm font-bold text-rose-600 dark:text-rose-400 mr-1.5">
                    ✗{lastWrongKey === ' ' ? 'Space' : lastWrongKey}
                  </span>
                )}
                {hintLevel >= 1 ? (
                  <span className="text-slate-400 dark:text-slate-500 whitespace-pre-wrap">
                    {hintLevel === 1
                      ? guide.nextExpectedChar === ' '
                        ? '␣ (Space)'
                        : guide.nextExpectedChar
                      : guide.remainingRomaji.startsWith(' ')
                        ? '␣' + guide.remainingRomaji.slice(1)
                        : guide.remainingRomaji}
                  </span>
                ) : !guide.typedRomaji ? (
                  <span className="text-xs font-sans text-slate-400 dark:text-slate-500 ml-1">
                    {isEnglishTarget
                      ? '英語で入力（単語間は Space）'
                      : 'ローマ字で入力'}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleAdvanceHint();
                  }}
                  disabled={hintLevel >= 3}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>ヒント</span>
                  <span className="font-mono text-[10px] text-slate-400 hidden sm:inline">
                    Tab
                  </span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="anki-giveup-reveal-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    cardHintUsedRef.current = true;
                    enterRateStep('again', true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <span>思い出せない（答えを見る）</span>
                  <span className="font-mono text-[10px] text-slate-400 hidden sm:inline">
                    Esc
                  </span>
                </button>
              </div>
            </div>

            {imeWarning && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                日本語入力（IME）がオンになっています。半角英数に切り替えて入力してください。
              </p>
            )}
          </section>
        )
      ) : (
        /* Step 2: Revealed Answer + Anki 4-Button Rating */
        <section
          data-testid="anki-rate-section"
          className="px-1 sm:px-2 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-6 animate-kanji-bloom"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-slate-400 dark:text-slate-500">
                答え
              </span>
              <p
                data-testid="anki-revealed-answer"
                className="font-reading text-2xl sm:text-4xl font-bold text-emerald-800 dark:text-emerald-300 leading-snug"
              >
                {currentCard.answer}
              </p>
              {currentCard.reading !== currentCard.answer && (
                <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400">
                  {currentCard.reading}
                </p>
              )}
              {currentCard.aliases && currentCard.aliases.length > 0 && (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400 dark:text-slate-500 mr-1.5">
                    別名：
                  </span>
                  {currentCard.aliases
                    .map((a) => `${a.text}（${a.reading}）`)
                    .join('・')}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              記憶の定着度を選んでください（次の復習タイミングが自動で決まります）
            </p>
            <div
              data-testid="anki-rating-bar"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
            >
              {ratingButtons.map((btn) => {
                const isRec = btn.id === recommendedRating;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    data-testid={`anki-rate-${btn.id}`}
                    onClick={() => handleRateCard(btn.id)}
                    className={`flex flex-col items-start gap-1 px-3.5 py-3 min-h-[64px] rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${btn.toneClass} ${
                      isRec ? btn.recommendedRing : 'bg-white dark:bg-[#1A1D22]'
                    }`}
                  >
                    <div className="w-full flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{btn.label}</span>
                      <span className="font-mono text-[11px] opacity-65">
                        [{btn.keyHint}]
                      </span>
                    </div>
                    <span className="text-[11px] opacity-80 tabular-nums">
                      {btn.sub}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
              <span className="font-mono">1〜4</span> 評価選択 ·{' '}
              <span className="font-mono">Enter</span> おすすめで決定
            </p>
          </div>
        </section>
      )}
    </article>
  );
}
