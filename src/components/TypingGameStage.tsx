import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  HelpCircle,
  Keyboard,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AnswerPart,
  ClozeSegment,
  LessonSummary,
  QaCard,
  TypingDifficulty,
  TypingQuestionFilter,
} from '../types/qa';
import {
  createTypingTarget,
  getDisplayGuide,
  isTypableReading,
  processTypingKey,
  type RomajiState,
} from '../utils/romajiEngine';
import {
  createMultiAnswerState,
  getCircledNumber,
  getMultiAnswerGuide,
  processMultiAnswerKey,
  resetMultiAnswerPartialInput,
  type MultiAnswerState,
} from '../utils/multiAnswer';
import {
  playBlankClear,
  playCardClear,
  playComboMilestone,
  playHintReveal,
  playKeyHit,
  playKeyMiss,
  playMoraCommit,
  playRoundComplete,
  type CardClearSfxTier,
} from '../utils/typingSfx';
import {
  HIGH_LEVEL_ALIAS_EXTRA_BONUS,
  NO_HINT_PERFECT_BONUS,
  buildLessonMasteryBars,
  calculateCardClearBonus,
  calculateHitPoints,
  computeNextMemoryLevel,
  evaluateTypingRank,
  getCardMemoryLevel,
  getComboMultiplier,
  getComboTier,
  getComboTierName,
  getMemoryLevelLabel,
  getRangeMasteryStats,
  getWeakCardsInPool,
  recordCardOutcomeToProgress,
  recordRoundStatsToProgress,
  selectCardsForRound,
  type RecordRoundSummary,
  type TypingGameRule,
  type TypingOrderMode,
  type TypingProgressStore,
} from '../utils/typingProgress';
import { isCardMemoryMiss } from '../utils/ankiSrs';
import {
  TypingFxCanvas,
  type TypingFxCanvasHandle,
} from './TypingFxCanvas';
import {
  TypingSummaryView,
  type TypingCardOutcome,
} from './TypingSummaryView';

type GamePhase = 'ready' | 'playing' | 'paused' | 'summary';

interface BlankTarget {
  segmentIndex: number;
  text: string;
  reading: string;
}

interface RoundQueueItem {
  card: QaCard;
  isRequeue: boolean;
}

interface FloatingFeedback {
  id: number;
  label: string;
  sublabel?: string;
  tone: 'blue' | 'emerald' | 'amber';
}

interface TypingGameStageProps {
  allCards: QaCard[];
  cards: QaCard[];
  lessons: LessonSummary[];
  selectedLessonIds: string[];
  rangeSummary: string;
  progress: TypingProgressStore;
  onUpdateProgress: (next: TypingProgressStore) => void;
  gameRule: TypingGameRule;
  difficulty: TypingDifficulty;
  questionFilter: TypingQuestionFilter;
  orderMode: TypingOrderMode;
  memoryRequeue: boolean;
  lessonCursor: number;
  onChangeGameRule: (rule: TypingGameRule) => void;
  onChangeDifficulty: (difficulty: TypingDifficulty) => void;
  onChangeQuestionFilter: (filter: TypingQuestionFilter) => void;
  onChangeOrderMode: (order: TypingOrderMode) => void;
  onToggleMemoryRequeue: () => void;
  onChangeLessonCursor: (cursor: number) => void;
  onSelectLessonIds: (ids: string[]) => void;
  typingSfx: boolean;
  isModalOpen: boolean;
  autoStart?: boolean;
  reviewDueCount?: number;
  onSwitchToReview?: () => void;
  onToggleTypingSfx: () => void;
  onOpenRange: () => void;
}

const FILTER_OPTIONS: { id: TypingQuestionFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'term', label: '語句のみ' },
  { id: 'cloze', label: '長文穴埋めのみ' },
];

const RULE_OPTIONS: { id: TypingGameRule; label: string; keyHint: string }[] = [
  { id: 'count-10', label: '10問', keyHint: '1' },
  { id: 'count-20', label: '20問', keyHint: '2' },
  { id: 'count-all', label: '全問', keyHint: '3' },
  { id: 'time-60', label: '60秒', keyHint: '4' },
];

// Default to 'lesson' (時代順 — chronological order from Lesson 20 onward)
const ORDER_OPTIONS: { id: TypingOrderMode; label: string }[] = [
  { id: 'lesson', label: '時代順' },
  { id: 'smart', label: '記憶優先' },
  { id: 'shuffle', label: 'シャッフル' },
];

const TIME_ATTACK_MS = 60_000;
const TIME_BONUS_MS = 2_000;

function getClozeBlanks(card: QaCard): BlankTarget[] {
  if (card.questionType !== 'cloze' || !card.clozeSegments) return [];
  const blanks: BlankTarget[] = [];
  card.clozeSegments.forEach((seg, idx) => {
    if (seg.kind === 'blank') {
      blanks.push({
        segmentIndex: idx,
        text: seg.text,
        reading: seg.reading,
      });
    }
  });
  return blanks;
}

function isMultiAnswerTerm(card: QaCard): boolean {
  return (
    card.questionType === 'term' &&
    Array.isArray(card.answerParts) &&
    card.answerParts.length >= 2
  );
}

function hasCardAliases(card: QaCard): boolean {
  return (
    card.questionType === 'term' &&
    !isMultiAnswerTerm(card) &&
    Array.isArray(card.aliases) &&
    card.aliases.length > 0
  );
}

function buildAliasParts(card: QaCard): AnswerPart[] {
  return [
    { text: card.answer, reading: card.reading },
    ...(card.aliases ?? []),
  ];
}

function isTypableCard(card: QaCard): boolean {
  if (card.questionType === 'cloze') {
    const blanks = getClozeBlanks(card);
    return blanks.length > 0 && blanks.every((b) => isTypableReading(b.reading));
  }
  if (isMultiAnswerTerm(card)) {
    return card.answerParts!.every((p) => isTypableReading(p.reading));
  }
  if (!isTypableReading(card.reading)) return false;
  if (card.aliases && card.aliases.length > 0) {
    return card.aliases.every((a) => isTypableReading(a.reading));
  }
  return true;
}

function getRevealPrefixCount(remainingLength: number): number {
  if (remainingLength <= 1) return remainingLength;
  if (remainingLength <= 3) return 1;
  return Math.min(2, Math.ceil(remainingLength * 0.35));
}

function getRuleBatchSize(rule: TypingGameRule, total: number): number {
  if (rule === 'count-10') return Math.min(10, total);
  if (rule === 'count-20') return Math.min(20, total);
  return total;
}

export function TypingGameStage({
  allCards,
  cards,
  lessons,
  selectedLessonIds,
  rangeSummary,
  progress,
  onUpdateProgress,
  gameRule,
  difficulty,
  questionFilter,
  orderMode,
  memoryRequeue,
  lessonCursor,
  onChangeGameRule,
  onChangeDifficulty,
  onChangeQuestionFilter,
  onChangeOrderMode,
  onToggleMemoryRequeue,
  onChangeLessonCursor,
  onSelectLessonIds,
  typingSfx,
  isModalOpen,
  autoStart = false,
  reviewDueCount = 0,
  onSwitchToReview,
  onToggleTypingSfx,
  onOpenRange,
}: TypingGameStageProps) {
  const [phase, setPhase] = useState<GamePhase>('ready');
  const [lastBatchStart, setLastBatchStart] = useState<number>(0);
  const [lastBatchSize, setLastBatchSize] = useState<number>(10);
  const [lastRoundWasChronological, setLastRoundWasChronological] =
    useState<boolean>(true);
  const [courseAnchorLessonNum, setCourseAnchorLessonNum] = useState<
    number | null
  >(null);
  const [showOptions, setShowOptions] = useState<boolean>(false);

  // Active round state
  const [roundQueue, setRoundQueue] = useState<RoundQueueItem[]>([]);
  const [cardIndex, setCardIndex] = useState<number>(0);
  const [cardInstanceSeq, setCardInstanceSeq] = useState<number>(0);
  const [blankIndex, setBlankIndex] = useState<number>(0);
  const [romajiState, setRomajiState] = useState<RomajiState | null>(null);
  const [multiAnswerState, setMultiAnswerState] =
    useState<MultiAnswerState | null>(null);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2 | 3>(0);
  const [echoMode, setEchoMode] = useState<boolean>(false);
  const [cardTransition, setCardTransition] = useState<
    'active' | 'cleared' | 'skipped'
  >('active');
  const [lastAnsweredAliasText, setLastAnsweredAliasText] = useState<
    string | null
  >(null);
  const [requeueScheduledHint, setRequeueScheduledHint] =
    useState<boolean>(false);
  const [enrolledReviewHint, setEnrolledReviewHint] =
    useState<boolean>(false);
  const [imeWarning, setImeWarning] = useState<boolean>(false);
  const [missFlashCount, setMissFlashCount] = useState<number>(0);
  const [lastWrongKey, setLastWrongKey] = useState<{
    id: number;
    key: string;
  } | null>(null);
  const [floatingPop, setFloatingPop] = useState<FloatingFeedback | null>(null);
  const [selectedReviewIndex, setSelectedReviewIndex] = useState<number>(0);

  // Scoring & timer telemetry
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [hitKeystrokes, setHitKeystrokes] = useState<number>(0);
  const [missKeystrokes, setMissKeystrokes] = useState<number>(0);
  const [outcomes, setOutcomes] = useState<TypingCardOutcome[]>([]);
  const [recordSummary, setRecordSummary] = useState<RecordRoundSummary | null>(
    null
  );
  const [activeElapsedMs, setActiveElapsedMs] = useState<number>(0);
  const [timeRemainingMs, setTimeRemainingMs] = useState<number>(TIME_ATTACK_MS);

  // DOM & simulation refs
  const fxRef = useRef<TypingFxCanvasHandle | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);
  const answerBoxRef = useRef<HTMLDivElement | null>(null);
  const comboRefEl = useRef<HTMLSpanElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  const progressRef = useRef<TypingProgressStore>(progress);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const roundQueueRef = useRef<RoundQueueItem[]>([]);
  const requeuedCardIdsRef = useRef<Set<string>>(new Set());
  const cardMissCountRef = useRef<number>(0);
  const cardHintUsedRef = useRef<boolean>(false);
  const cardStartTimeRef = useRef<number>(0);
  const advanceTimerRef = useRef<number | null>(null);
  const pendingNextActionRef = useRef<(() => void) | null>(null);
  const seedRef = useRef<number>(Date.now() % 100000);
  const lastTickRef = useRef<number>(0);
  const activeElapsedRef = useRef<number>(0);
  const timeRemainingRef = useRef<number>(TIME_ATTACK_MS);
  const scoreRef = useRef<number>(0);
  const comboRef = useRef<number>(0);
  const maxComboRef = useRef<number>(0);
  const hitKeystrokesRef = useRef<number>(0);
  const missKeystrokesRef = useRef<number>(0);
  const outcomesRef = useRef<TypingCardOutcome[]>([]);
  const roundNewlyMasteredRef = useRef<number>(0);
  const roundMemoryLevelUpsRef = useRef<number>(0);
  const roundGoalJustReachedRef = useRef<boolean>(false);
  const roundChronologicalStartRef = useRef<number>(0);
  const roundChronologicalActiveRef = useRef<boolean>(false);
  const popSeqRef = useRef<number>(0);
  const autoStartConsumedRef = useRef<boolean>(false);

  const typablePool = useMemo(() => cards.filter(isTypableCard), [cards]);

  const termCount = useMemo(
    () => typablePool.filter((c) => c.questionType === 'term').length,
    [typablePool]
  );
  const clozeCount = useMemo(
    () => typablePool.filter((c) => c.questionType === 'cloze').length,
    [typablePool]
  );

  const eligibleCards = useMemo(() => {
    if (questionFilter === 'term') {
      return typablePool.filter((c) => c.questionType === 'term');
    }
    if (questionFilter === 'cloze') {
      return typablePool.filter((c) => c.questionType === 'cloze');
    }
    return typablePool;
  }, [typablePool, questionFilter]);

  const aliasCardsInScope = useMemo(
    () => eligibleCards.filter(hasCardAliases).length,
    [eligibleCards]
  );

  const safeLessonCursor =
    eligibleCards.length === 0 ? 0 : lessonCursor % eligibleCards.length;

  const masteryStats = useMemo(
    () => getRangeMasteryStats(eligibleCards, progress),
    [eligibleCards, progress]
  );

  const weakCardsInScope = useMemo(
    () => getWeakCardsInPool(eligibleCards, progress),
    [eligibleCards, progress]
  );

  // Full chronological course map (all lessons 20..33) so user can step course-by-course
  const allCourseBars = useMemo(
    () => buildLessonMasteryBars(allCards.filter(isTypableCard), progress),
    [allCards, progress]
  );

  const numberedLessons = useMemo(
    () =>
      lessons.filter(
        (l): l is LessonSummary & { lessonNumber: number } =>
          l.lessonNumber !== null
      ),
    [lessons]
  );

  const activeSingleCourse = useMemo(() => {
    if (selectedLessonIds.length !== 1) return null;
    return (
      numberedLessons.find((l) => l.lessonId === selectedLessonIds[0]) ?? null
    );
  }, [numberedLessons, selectedLessonIds]);

  const activeCourseIndex = useMemo(() => {
    if (!activeSingleCourse) return -1;
    return numberedLessons.findIndex(
      (l) => l.lessonId === activeSingleCourse.lessonId
    );
  }, [activeSingleCourse, numberedLessons]);

  const prevCourse =
    activeCourseIndex > 0 ? numberedLessons[activeCourseIndex - 1] : null;
  const nextCourse =
    activeCourseIndex >= 0 && activeCourseIndex + 1 < numberedLessons.length
      ? numberedLessons[activeCourseIndex + 1]
      : null;

  const recommendedNextCourse = useMemo(() => {
    const firstIncomplete = allCourseBars.find((b) => b.mastered < b.total);
    const targetNum = firstIncomplete?.lessonNumber ?? allCourseBars[0]?.lessonNumber;
    if (targetNum === undefined) return null;
    return numberedLessons.find((l) => l.lessonNumber === targetNum) ?? null;
  }, [allCourseBars, numberedLessons]);

  const completedCoursesCount = useMemo(
    () =>
      allCourseBars.filter((b) => b.total > 0 && b.mastered >= b.total).length,
    [allCourseBars]
  );

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    pendingNextActionRef.current = null;
  }, []);

  const triggerFloatingPop = useCallback(
    (label: string, tone: FloatingFeedback['tone'], sublabel?: string) => {
      popSeqRef.current += 1;
      setFloatingPop({ id: popSeqRef.current, label, sublabel, tone });
    },
    []
  );

  const getCaretPoint = useCallback((): { x: number; y: number } => {
    const caretRect = caretRef.current?.getBoundingClientRect();
    if (caretRect && caretRect.width + caretRect.height > 0) {
      return {
        x: caretRect.left + caretRect.width / 2,
        y: caretRect.top + caretRect.height / 2,
      };
    }
    const boxRect = answerBoxRef.current?.getBoundingClientRect();
    if (boxRect) {
      return {
        x: boxRect.left + boxRect.width * 0.45,
        y: boxRect.top + boxRect.height * 0.55,
      };
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }, []);

  const getAnswerRailBounds = useCallback((): {
    left: number;
    right: number;
    bottomY: number;
  } => {
    const boxRect = answerBoxRef.current?.getBoundingClientRect();
    if (boxRect) {
      return {
        left: boxRect.left,
        right: boxRect.right,
        bottomY: boxRect.bottom,
      };
    }
    return {
      left: window.innerWidth * 0.2,
      right: window.innerWidth * 0.8,
      bottomY: window.innerHeight * 0.65,
    };
  }, []);

  // Sync game state to document.body.dataset.state
  useEffect(() => {
    const stateName =
      phase === 'ready'
        ? 'title'
        : phase === 'summary'
          ? 'gameover'
          : phase;
    document.body.dataset.state = stateName;
    return () => {
      document.body.dataset.state = 'study';
    };
  }, [phase]);

  // Return to ready safely when upstream lesson filter pool changes
  const cardsSignature = useMemo(
    () =>
      `${cards.length}:${cards[0]?.id ?? ''}:${cards[cards.length - 1]?.id ?? ''}`,
    [cards]
  );
  const prevSigRef = useRef<string>(cardsSignature);
  useEffect(() => {
    if (prevSigRef.current !== cardsSignature) {
      prevSigRef.current = cardsSignature;
      clearAdvanceTimer();
      setPhase('ready');
    }
  }, [cardsSignature, clearAdvanceTimer]);

  useEffect(() => {
    return () => {
      clearAdvanceTimer();
    };
  }, [clearAdvanceTimer]);

  const loadCardTarget = useCallback(
    (card: QaCard, nextBlankIdx: number) => {
      setLastAnsweredAliasText(null);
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
      setEchoMode(false);
      setCardTransition('active');
      setRequeueScheduledHint(false);
      setEnrolledReviewHint(false);
      if (nextBlankIdx === 0) {
        setCardInstanceSeq((seq) => seq + 1);
        cardMissCountRef.current = 0;
        cardHintUsedRef.current = false;
        cardStartTimeRef.current = Date.now();
      }
    },
    [difficulty]
  );

  const finalizeRound = useCallback(
    (finalOutcomes: TypingCardOutcome[], finalScore: number) => {
      clearAdvanceTimer();

      const finalElapsed = Math.max(500, activeElapsedRef.current);
      const finalKps =
        hitKeystrokesRef.current === 0
          ? 0
          : hitKeystrokesRef.current / (finalElapsed / 1000);

      const clearedInRound = finalOutcomes.filter((o) => !o.skipped).length;
      const perfectInRound = finalOutcomes.filter(
        (o) => !o.skipped && !o.hadMiss && !o.hintUsed
      ).length;
      const totalKeys = hitKeystrokesRef.current + missKeystrokesRef.current;
      const roundAccuracyPct =
        totalKeys === 0
          ? 100
          : Math.round((hitKeystrokesRef.current / totalKeys) * 100);
      const roundRank = evaluateTypingRank({
        clearedCount: clearedInRound,
        totalAttempted: finalOutcomes.length,
        accuracyPct: roundAccuracyPct,
        keysPerSec: finalKps,
        perfectCount: perfectInRound,
        rule: gameRule,
      });

      // Card outcomes were already auto-saved in real time; record round-level stats cleanly!
      const summary = recordRoundStatsToProgress(progressRef.current, {
        rule: gameRule,
        score: finalScore,
        keysPerSec: finalKps,
        maxCombo: maxComboRef.current,
        clearedInRound,
        totalAttempted: finalOutcomes.length,
        accuracyPct: roundAccuracyPct,
        rank: roundRank,
        rangeSummary,
        newlyMasteredCount: roundNewlyMasteredRef.current,
        memoryLevelUps: roundMemoryLevelUpsRef.current,
        goalJustReached: roundGoalJustReachedRef.current,
      });

      progressRef.current = summary.nextStore;
      onUpdateProgress(summary.nextStore);
      setRecordSummary(summary);
      setActiveElapsedMs(finalElapsed);
      setSelectedReviewIndex(0);
      setPhase('summary');
      if (typingSfx) {
        playRoundComplete(summary.isNewBestScore, roundRank);
      }
    },
    [clearAdvanceTimer, gameRule, onUpdateProgress, rangeSummary, typingSfx]
  );

  // Active gameplay timer (counts elapsed ms + time-attack countdown; freezes when paused or modal open)
  useEffect(() => {
    if (phase !== 'playing' || isModalOpen) return;
    lastTickRef.current = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.min(250, Math.max(0, now - lastTickRef.current));
      lastTickRef.current = now;

      activeElapsedRef.current += dt;
      setActiveElapsedMs(activeElapsedRef.current);

      if (gameRule === 'time-60') {
        const nextRem = Math.max(0, timeRemainingRef.current - dt);
        timeRemainingRef.current = nextRem;
        setTimeRemainingMs(nextRem);
        if (nextRem <= 0) {
          finalizeRound(outcomesRef.current, scoreRef.current);
        }
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [finalizeRound, gameRule, isModalOpen, phase]);

  const startRoundWithCards = useCallback(
    (
      sourceCards: QaCard[],
      options?: {
        ruleOverride?: TypingGameRule;
        bypassCap?: boolean;
        orderOverride?: TypingOrderMode;
        cursorStart?: number;
        trackChronological?: boolean;
      }
    ) => {
      if (sourceCards.length === 0) return;
      clearAdvanceTimer();

      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      const activeRule = options?.ruleOverride ?? gameRule;
      const activeOrder = options?.orderOverride ?? orderMode;
      const isChrono =
        options?.trackChronological ??
        (activeOrder === 'lesson' &&
          !options?.bypassCap &&
          activeRule !== 'time-60');

      let selected: QaCard[];
      if (activeOrder === 'lesson' && !options?.bypassCap && activeRule !== 'time-60') {
        const start = (options?.cursorStart ?? safeLessonCursor) % sourceCards.length;
        const size = getRuleBatchSize(activeRule, sourceCards.length);
        selected = sourceCards.slice(start, start + size);
        if (selected.length < size && start > 0) {
          selected = [...selected, ...sourceCards.slice(0, size - selected.length)];
        }
        setLastBatchStart(start);
        setLastBatchSize(selected.length);
        roundChronologicalStartRef.current = start;
        roundChronologicalActiveRef.current = true;
      } else {
        roundChronologicalActiveRef.current = false;
        seedRef.current += 17;
        const ordered = selectCardsForRound(
          sourceCards,
          activeOrder,
          progressRef.current,
          seedRef.current
        );
        if (!options?.bypassCap && activeRule !== 'time-60') {
          const cap = getRuleBatchSize(activeRule, ordered.length);
          selected = ordered.slice(0, cap);
        } else {
          selected = ordered;
        }
      }

      setLastRoundWasChronological(isChrono);

      const initialQueue: RoundQueueItem[] = selected.map((card) => ({
        card,
        isRequeue: false,
      }));
      roundQueueRef.current = initialQueue;
      requeuedCardIdsRef.current = new Set();
      roundNewlyMasteredRef.current = 0;
      roundMemoryLevelUpsRef.current = 0;
      roundGoalJustReachedRef.current = false;
      setRoundQueue(initialQueue);
      setCardIndex(0);
      setScore(0);
      scoreRef.current = 0;
      setCombo(0);
      comboRef.current = 0;
      setMaxCombo(0);
      maxComboRef.current = 0;
      setHitKeystrokes(0);
      hitKeystrokesRef.current = 0;
      setMissKeystrokes(0);
      missKeystrokesRef.current = 0;
      setLastAnsweredAliasText(null);
      setOutcomes([]);
      outcomesRef.current = [];
      setRecordSummary(null);
      setImeWarning(false);
      setMissFlashCount(0);
      setLastWrongKey(null);
      setFloatingPop(null);
      setRequeueScheduledHint(false);
      activeElapsedRef.current = 0;
      setActiveElapsedMs(0);
      timeRemainingRef.current = TIME_ATTACK_MS;
      setTimeRemainingMs(TIME_ATTACK_MS);
      lastTickRef.current = Date.now();
      setPhase('playing');
      loadCardTarget(initialQueue[0].card, 0);
    },
    [
      clearAdvanceTimer,
      gameRule,
      loadCardTarget,
      orderMode,
      safeLessonCursor,
    ]
  );

  const handleStartDefaultRound = useCallback(() => {
    startRoundWithCards(eligibleCards, { cursorStart: safeLessonCursor });
  }, [eligibleCards, safeLessonCursor, startRoundWithCards]);

  const handleReplaySameBatch = useCallback(() => {
    if (lastRoundWasChronological && orderMode === 'lesson') {
      startRoundWithCards(eligibleCards, { cursorStart: lastBatchStart });
    } else {
      startRoundWithCards(eligibleCards);
    }
  }, [
    eligibleCards,
    lastBatchStart,
    lastRoundWasChronological,
    orderMode,
    startRoundWithCards,
  ]);

  // Support ?autostart=1
  useEffect(() => {
    if (
      autoStart &&
      !autoStartConsumedRef.current &&
      phase === 'ready' &&
      eligibleCards.length > 0
    ) {
      autoStartConsumedRef.current = true;
      startRoundWithCards(eligibleCards, { cursorStart: 0 });
    }
  }, [autoStart, eligibleCards, phase, startRoundWithCards]);

  const currentItem = roundQueue[cardIndex] ?? null;
  const currentCard = currentItem?.card ?? null;
  const currentBlanks = useMemo(
    () => (currentCard ? getClozeBlanks(currentCard) : []),
    [currentCard]
  );

  const scheduleNextCard = useCallback(
    (
      outcome: TypingCardOutcome,
      nextScore: number,
      delayMs: number,
      shouldRequeueCard: boolean
    ) => {
      clearAdvanceTimer();
      const updatedOutcomes = [...outcomesRef.current, outcome];
      outcomesRef.current = updatedOutcomes;
      setOutcomes(updatedOutcomes);

      // REAL-TIME AUTO-SAVE: immediately persist this card's mastery & today's count!
      const saved = recordCardOutcomeToProgress(progressRef.current, {
        cardId: outcome.card.id,
        skipped: outcome.skipped,
        hadMiss: outcome.hadMiss,
        hintUsed: outcome.hintUsed,
        missCount: outcome.missCount,
        wasRequeued: outcome.wasRequeued,
      });
      progressRef.current = saved.nextStore;
      onUpdateProgress(saved.nextStore);
      if (saved.newlyMastered) roundNewlyMasteredRef.current += 1;
      if (saved.nextLevel > saved.prevLevel) roundMemoryLevelUpsRef.current += 1;
      if (saved.goalJustReached) roundGoalJustReachedRef.current = true;

      // Immediately persist chronological cursor progress for non-requeued cards
      if (
        roundChronologicalActiveRef.current &&
        !outcome.wasRequeued &&
        eligibleCards.length > 0
      ) {
        const originalDoneCount = updatedOutcomes.filter(
          (o) => !o.wasRequeued
        ).length;
        const nextCursor =
          (roundChronologicalStartRef.current + originalDoneCount) %
          eligibleCards.length;
        onChangeLessonCursor(nextCursor);
      }

      // Genuine misses automatically enroll into the dedicated Anki Review Deck (and optionally requeue at end of course if memoryRequeue is on)
      let workingQueue = roundQueueRef.current;
      if (shouldRequeueCard) {
        if (
          memoryRequeue &&
          gameRule !== 'time-60' &&
          !requeuedCardIdsRef.current.has(outcome.card.id)
        ) {
          requeuedCardIdsRef.current.add(outcome.card.id);
          const cloned = [
            ...workingQueue,
            { card: outcome.card, isRequeue: true },
          ];
          workingQueue = cloned;
          roundQueueRef.current = cloned;
          setRoundQueue(cloned);
          setRequeueScheduledHint(true);
        } else {
          setEnrolledReviewHint(true);
        }
      }

      const executeAdvance = () => {
        clearAdvanceTimer();
        const nextIdx = cardIndex + 1;
        const queueNow = roundQueueRef.current;

        if (gameRule === 'time-60') {
          if (timeRemainingRef.current <= 0) {
            finalizeRound(updatedOutcomes, nextScore);
            return;
          }
          if (nextIdx >= queueNow.length) {
            seedRef.current += 29;
            const nextLoop = selectCardsForRound(
              eligibleCards.length > 0
                ? eligibleCards
                : queueNow.map((q) => q.card),
              orderMode === 'lesson' ? 'lesson' : 'shuffle',
              progressRef.current,
              seedRef.current
            ).map((card) => ({ card, isRequeue: false }));
            roundQueueRef.current = nextLoop;
            setRoundQueue(nextLoop);
            setCardIndex(0);
            loadCardTarget(nextLoop[0].card, 0);
          } else {
            setCardIndex(nextIdx);
            loadCardTarget(queueNow[nextIdx].card, 0);
          }
          return;
        }

        if (nextIdx >= queueNow.length) {
          finalizeRound(updatedOutcomes, nextScore);
        } else {
          const prevWasRegular = !queueNow[cardIndex]?.isRequeue;
          const nextIsReviewBatch = Boolean(queueNow[nextIdx]?.isRequeue);
          setCardIndex(nextIdx);
          loadCardTarget(queueNow[nextIdx].card, 0);
          if (prevWasRegular && nextIsReviewBatch) {
            const reviewBatchCount = queueNow.length - nextIdx;
            triggerFloatingPop(
              '間違いまとめ復習',
              'blue',
              `${reviewBatchCount}問を総仕上げ`
            );
          }
        }
      };

      pendingNextActionRef.current = executeAdvance;
      advanceTimerRef.current = window.setTimeout(executeAdvance, delayMs);
    },
    [
      cardIndex,
      clearAdvanceTimer,
      eligibleCards,
      finalizeRound,
      gameRule,
      loadCardTarget,
      memoryRequeue,
      onChangeLessonCursor,
      onUpdateProgress,
      orderMode,
      triggerFloatingPop,
    ]
  );

  const handleAdvanceHint = useCallback(() => {
    if (phase !== 'playing' || cardTransition !== 'active' || hintLevel >= 3) {
      return;
    }
    const nextLevel = (hintLevel + 1) as 1 | 2 | 3;
    cardHintUsedRef.current = true;
    setHintLevel(nextLevel);
    if (typingSfx) {
      playHintReveal(nextLevel);
    }
  }, [cardTransition, hintLevel, phase, typingSfx]);

  /**
   * 1st Esc press -> Enter "見て打って覚える" (Echo-Copy Memorize Mode) revealing full Kanji/reading/romaji.
   * 2nd Esc press -> Skip card immediately.
   */
  const handleEscMemorizeOrSkip = useCallback(() => {
    if (phase !== 'playing' || cardTransition !== 'active' || !currentCard) return;

    if (!echoMode) {
      setEchoMode(true);
      setHintLevel(3);
      cardHintUsedRef.current = true;
      triggerFloatingPop('お手本を見て打って覚えよう', 'blue');
      return;
    }

    comboRef.current = 0;
    setCombo(0);
    setCardTransition('skipped');
    if (typingSfx) playKeyMiss();
    scheduleNextCard(
      {
        card: currentCard,
        skipped: true,
        hadMiss: cardMissCountRef.current > 0,
        hintUsed: true,
        missCount: cardMissCountRef.current,
        elapsedMs: Date.now() - cardStartTimeRef.current,
        wasRequeued: currentItem?.isRequeue,
      },
      scoreRef.current,
      620,
      true
    );
  }, [
    cardTransition,
    currentCard,
    currentItem?.isRequeue,
    echoMode,
    phase,
    scheduleNextCard,
    triggerFloatingPop,
    typingSfx,
  ]);

  const handlePauseToggle = useCallback(() => {
    if (phase === 'playing') {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }
      setPhase('paused');
    } else if (phase === 'paused') {
      lastTickRef.current = Date.now();
      setPhase('playing');
      if (pendingNextActionRef.current) {
        const action = pendingNextActionRef.current;
        advanceTimerRef.current = window.setTimeout(action, 160);
      }
    }
  }, [phase]);

  const handleCharacterKey = useCallback(
    (key: string) => {
      if (phase !== 'playing' || cardTransition !== 'active' || !currentCard) {
        return;
      }

      const normalizedKey = key.toLowerCase();
      if (normalizedKey.length !== 1 || !/^[a-z0-9'.-]$/.test(normalizedKey)) {
        return;
      }

      setImeWarning(false);

      // Helper shared between single-target and multi-answer/alias cards on card completion
      const completeCard = (
        nextScoreAfterHit: number,
        nextCombo: number,
        completedPartIndex?: number | null
      ) => {
        const isHighLevelAlias =
          hasCardAliases(currentCard) && difficulty === 'high';
        const isNormalAliasHit =
          hasCardAliases(currentCard) &&
          difficulty === 'normal' &&
          typeof completedPartIndex === 'number' &&
          completedPartIndex >= 1;
        const matchedAliasText = isNormalAliasHit
          ? (currentCard.aliases?.[completedPartIndex - 1]?.text ?? null)
          : null;
        setLastAnsweredAliasText(matchedAliasText);

        const isPerfect =
          cardMissCountRef.current === 0 && !cardHintUsedRef.current;
        const bonus = calculateCardClearBonus(
          cardMissCountRef.current > 0,
          cardHintUsedRef.current,
          nextCombo,
          isHighLevelAlias
        );
        const totalNextScore = nextScoreAfterHit + bonus;
        scoreRef.current = totalNextScore;
        setScore(totalNextScore);

        const memoryMiss = isCardMemoryMiss({
          skipped: false,
          hintUsed: cardHintUsedRef.current,
          missCount: cardMissCountRef.current,
        });
        const prevMemLvl = getCardMemoryLevel(
          progressRef.current.cardRecords[currentCard.id]
        );
        const nextMemLvl = computeNextMemoryLevel(prevMemLvl, {
          skipped: false,
          hadMiss: cardMissCountRef.current > 0,
          hintUsed: cardHintUsedRef.current,
          missCount: cardMissCountRef.current,
        });
        const forgivenTypoSub =
          cardMissCountRef.current > 0 && !memoryMiss
            ? `誤字${cardMissCountRef.current}回（セーフ）`
            : undefined;
        const baseMemSub =
          nextMemLvl > prevMemLvl
            ? `記憶 Lv.${prevMemLvl} → Lv.${nextMemLvl}`
            : currentItem?.isRequeue
              ? '再出題クリア！'
              : undefined;
        const subParts = [
          matchedAliasText ? `別名「${matchedAliasText}」` : null,
          forgivenTypoSub ?? null,
          baseMemSub ?? null,
        ].filter(Boolean) as string[];
        const popSublabel = subParts.length > 0 ? subParts.join(' · ') : undefined;

        const rail = getAnswerRailBounds();
        fxRef.current?.emitWordLock(
          rail.left,
          rail.right,
          rail.bottomY,
          isPerfect
        );

        const noHintUsed = !cardHintUsedRef.current;
        const sfxTier: CardClearSfxTier =
          isPerfect && isHighLevelAlias
            ? 'high-level-perfect'
            : isPerfect
              ? 'perfect'
              : noHintUsed
                ? 'no-hint'
                : 'hint';
        if (typingSfx) playCardClear(sfxTier);

        const popTitle =
          isHighLevelAlias && isPerfect
            ? `ハイレベル PERFECT! +${bonus}`
            : isHighLevelAlias && noHintUsed
              ? `ハイレベル正解! +${bonus}`
              : currentItem?.isRequeue && isPerfect
                ? `ノーヒント定着! +${bonus}`
                : isPerfect
                  ? `ノーヒント PERFECT! +${bonus}`
                  : noHintUsed
                    ? `ノーヒント正解! +${bonus}`
                    : `CLEAR +${bonus}`;

        triggerFloatingPop(
          popTitle,
          isPerfect ? 'emerald' : !memoryMiss ? 'emerald' : noHintUsed ? 'amber' : 'blue',
          popSublabel
        );

        const needsRequeue = !currentItem?.isRequeue && memoryMiss;

        setCardTransition('cleared');
        scheduleNextCard(
          {
            card: currentCard,
            skipped: false,
            hadMiss: cardMissCountRef.current > 0,
            hintUsed: cardHintUsedRef.current,
            missCount: cardMissCountRef.current,
            elapsedMs: Date.now() - cardStartTimeRef.current,
            wasRequeued: currentItem?.isRequeue,
          },
          totalNextScore,
          currentCard.questionType === 'cloze'
            ? 680
            : hasCardAliases(currentCard)
              ? 680
              : 580,
          needsRequeue
        );
      };

      const recordHitTelemetry = (
        kanaCommitted: boolean,
        suppressMilestone: boolean
      ) => {
        setLastWrongKey(null);
        const nextHits = hitKeystrokesRef.current + 1;
        hitKeystrokesRef.current = nextHits;
        setHitKeystrokes(nextHits);

        const nextCombo = comboRef.current + 1;
        comboRef.current = nextCombo;
        setCombo(nextCombo);
        if (nextCombo > maxComboRef.current) {
          maxComboRef.current = nextCombo;
          setMaxCombo(nextCombo);
        }

        const nextTier = getComboTier(nextCombo);
        const hitPts = calculateHitPoints(nextCombo);
        const nextScore = scoreRef.current + hitPts;
        scoreRef.current = nextScore;
        setScore(nextScore);

        const pt = getCaretPoint();
        if (kanaCommitted && !suppressMilestone) {
          fxRef.current?.emitMoraPop(pt.x, pt.y, nextTier);
        } else if (!suppressMilestone) {
          fxRef.current?.emitKeySpark(pt.x, pt.y, nextTier);
        }

        const isMilestone =
          nextCombo === 10 ||
          nextCombo === 20 ||
          nextCombo === 30 ||
          (nextCombo >= 50 && nextCombo % 25 === 0);

        if (gameRule === 'time-60' && nextCombo > 0 && nextCombo % 15 === 0) {
          timeRemainingRef.current = Math.min(
            TIME_ATTACK_MS + 15_000,
            timeRemainingRef.current + TIME_BONUS_MS
          );
          setTimeRemainingMs(timeRemainingRef.current);
          triggerFloatingPop(`${nextCombo} COMBO! +2秒`, 'amber');
          const cRect = comboRefEl.current?.getBoundingClientRect();
          if (cRect) {
            fxRef.current?.emitComboWave(
              cRect.left + cRect.width / 2,
              cRect.top + cRect.height / 2,
              nextTier
            );
          }
          if (typingSfx) playComboMilestone(nextCombo);
        } else if (isMilestone && !suppressMilestone) {
          const mult = getComboMultiplier(nextCombo);
          const tierWord = getComboTierName(nextTier);
          triggerFloatingPop(
            `${nextCombo} COMBO! ×${mult.toFixed(1)}`,
            nextCombo >= 30 ? 'amber' : 'blue',
            tierWord || undefined
          );
          const cRect = comboRefEl.current?.getBoundingClientRect();
          if (cRect) {
            fxRef.current?.emitComboWave(
              cRect.left + cRect.width / 2,
              cRect.top + cRect.height / 2,
              nextTier
            );
          }
          if (typingSfx) playComboMilestone(nextCombo);
        }

        return { nextScore, nextCombo };
      };

      const recordMiss = () => {
        missKeystrokesRef.current += 1;
        setMissKeystrokes((prev) => prev + 1);
        cardMissCountRef.current += 1;
        comboRef.current = 0;
        setCombo(0);
        setMissFlashCount((prev) => prev + 1);
        popSeqRef.current += 1;
        setLastWrongKey({ id: popSeqRef.current, key: normalizedKey });
        if (typingSfx) playKeyMiss();
      };

      // --- MULTI-ANSWER & ALIAS TERM BRANCH (Any-order matching + immediate slot lock-in) ---
      if (multiAnswerState) {
        const res = processMultiAnswerKey(multiAnswerState, normalizedKey);
        if (!res.matched) {
          recordMiss();
          return;
        }
        setMultiAnswerState(res.nextState);
        const { nextScore, nextCombo } = recordHitTelemetry(
          res.kanaCommitted,
          res.allCompleted || res.completedPartIndex !== null
        );

        if (res.allCompleted) {
          completeCard(nextScore, nextCombo, res.completedPartIndex);
        } else if (res.completedPartIndex !== null) {
          const donePart = res.nextState.parts[res.completedPartIndex];
          const remainingCount =
            res.nextState.parts.length - res.nextState.completedIndices.length;
          const isHighLevelAlias =
            hasCardAliases(currentCard) && difficulty === 'high';
          const nextSublabel = isHighLevelAlias
            ? res.completedPartIndex === 0
              ? 'あと別名を入力'
              : 'あと本名を入力'
            : `残り${remainingCount}つ`;
          if (typingSfx) playBlankClear();
          const rail = getAnswerRailBounds();
          fxRef.current?.emitWordLock(rail.left, rail.right, rail.bottomY, false);
          triggerFloatingPop(`${donePart.text} ✓`, 'blue', nextSublabel);
          setHintLevel(0);
          setEchoMode(false);
        } else if (typingSfx) {
          if (res.kanaCommitted) {
            playMoraCommit(nextCombo, normalizedKey);
          } else {
            playKeyHit(nextCombo, normalizedKey);
          }
        }
        return;
      }

      // --- STANDARD SINGLE-TERM / CLOZE BRANCH ---
      if (!romajiState) return;
      const result = processTypingKey(romajiState, normalizedKey);
      if (!result.matched) {
        recordMiss();
        return;
      }

      const kanaCommitted =
        result.nextState.committedKana.length > romajiState.committedKana.length;
      setRomajiState(result.nextState);
      const { nextScore, nextCombo } = recordHitTelemetry(
        kanaCommitted,
        result.completed
      );

      if (result.completed) {
        if (
          currentCard.questionType === 'cloze' &&
          blankIndex + 1 < currentBlanks.length
        ) {
          if (typingSfx) playBlankClear();
          const rail = getAnswerRailBounds();
          fxRef.current?.emitWordLock(rail.left, rail.right, rail.bottomY, false);
          const remBlanks = currentBlanks.length - (blankIndex + 1);
          triggerFloatingPop('空欄クリア!', 'blue', `残り${remBlanks}つ`);
          loadCardTarget(currentCard, blankIndex + 1);
        } else {
          completeCard(nextScore, nextCombo);
        }
      } else if (typingSfx) {
        if (kanaCommitted) {
          playMoraCommit(nextCombo, normalizedKey);
        } else {
          playKeyHit(nextCombo, normalizedKey);
        }
      }
    },
    [
      blankIndex,
      cardTransition,
      currentBlanks.length,
      currentCard,
      currentItem?.isRequeue,
      difficulty,
      gameRule,
      getAnswerRailBounds,
      getCaretPoint,
      loadCardTarget,
      multiAnswerState,
      phase,
      romajiState,
      scheduleNextCard,
      triggerFloatingPop,
      typingSfx,
    ]
  );

  const reviewCards = useMemo(() => {
    const seen = new Set<string>();
    const list: QaCard[] = [];
    for (const o of outcomes) {
      if (isCardMemoryMiss(o) && !seen.has(o.card.id)) {
        seen.add(o.card.id);
        list.push(o.card);
      }
    }
    return list;
  }, [outcomes]);

  const nextChronologicalRangeLabel = useMemo(() => {
    if (
      !lastRoundWasChronological ||
      orderMode !== 'lesson' ||
      gameRule === 'count-all' ||
      gameRule === 'time-60' ||
      eligibleCards.length <= lastBatchSize
    ) {
      return null;
    }
    const nextStart = safeLessonCursor;
    const nextSize = getRuleBatchSize(gameRule, eligibleCards.length);
    const displayStart = nextStart + 1;
    const displayEnd = Math.min(eligibleCards.length, nextStart + nextSize);
    return nextStart === 0
      ? `最初から ${displayStart}〜${displayEnd}問目`
      : `${displayStart}〜${displayEnd}問目`;
  }, [
    eligibleCards.length,
    gameRule,
    lastBatchSize,
    lastRoundWasChronological,
    orderMode,
    safeLessonCursor,
  ]);

  const handleSelectSingleCourse = useCallback(
    (lessonId: string) => {
      const wasMultiOrAll = selectedLessonIds.length !== 1;
      onSelectLessonIds([lessonId]);
      if (wasMultiOrAll && gameRule !== 'time-60') {
        onChangeGameRule('count-all');
      }
    },
    [gameRule, onChangeGameRule, onSelectLessonIds, selectedLessonIds.length]
  );

  const handleAdvanceToNextCourse = useCallback(() => {
    if (nextCourse) {
      onSelectLessonIds([nextCourse.lessonId]);
      if (gameRule !== 'time-60') {
        onChangeGameRule('count-all');
      }
      setPhase('ready');
    } else if (activeSingleCourse) {
      // Completed final lesson (e.g. Lesson 33) -> move to Final Capstone Summary (All Range)!
      onSelectLessonIds([]);
      setPhase('ready');
    }
  }, [activeSingleCourse, gameRule, nextCourse, onChangeGameRule, onSelectLessonIds]);

  const handleCourseBarClick = useCallback(
    (lessonNum: number, shiftKey: boolean) => {
      const targetLesson = numberedLessons.find(
        (l) => l.lessonNumber === lessonNum
      );
      if (!targetLesson) return;

      if (shiftKey && courseAnchorLessonNum !== null) {
        const low = Math.min(courseAnchorLessonNum, lessonNum);
        const high = Math.max(courseAnchorLessonNum, lessonNum);
        const rangeIds = numberedLessons
          .filter((l) => l.lessonNumber >= low && l.lessonNumber <= high)
          .map((l) => l.lessonId);
        onSelectLessonIds(
          rangeIds.length === numberedLessons.length ? [] : rangeIds
        );
        return;
      }

      setCourseAnchorLessonNum(lessonNum);
      handleSelectSingleCourse(targetLesson.lessonId);
    },
    [
      courseAnchorLessonNum,
      handleSelectSingleCourse,
      numberedLessons,
      onSelectLessonIds,
    ]
  );

  // 100% Keyboard-Complete Global Handler for Ready, Playing, Paused, and Summary
  useEffect(() => {
    if (isModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;

      // --- READY SCREEN: 100% Keyboard Control ---
      if (phase === 'ready') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT')
        ) {
          return;
        }
        const k = e.key.toLowerCase();

        if (e.key === 'Enter' || e.code === 'Space') {
          if (target?.tagName === 'BUTTON') return;
          if (eligibleCards.length > 0) {
            e.preventDefault();
            handleStartDefaultRound();
          }
          return;
        }
        if (k === '1') {
          e.preventDefault();
          onChangeGameRule('count-10');
        } else if (k === '2') {
          e.preventDefault();
          onChangeGameRule('count-20');
        } else if (k === '3') {
          e.preventDefault();
          onChangeGameRule('count-all');
        } else if (k === '4') {
          e.preventDefault();
          onChangeGameRule('time-60');
        } else if (k === 'q') {
          e.preventDefault();
          onChangeQuestionFilter(
            questionFilter === 'all'
              ? 'term'
              : questionFilter === 'term'
                ? 'cloze'
                : 'all'
          );
        } else if (k === 'o') {
          e.preventDefault();
          onChangeOrderMode(
            orderMode === 'lesson'
              ? 'smart'
              : orderMode === 'smart'
                ? 'shuffle'
                : 'lesson'
          );
        } else if (k === 'h') {
          e.preventDefault();
          onChangeDifficulty(difficulty === 'normal' ? 'high' : 'normal');
        } else if (k === 'm') {
          e.preventDefault();
          onToggleMemoryRequeue();
        } else if (k === 's') {
          e.preventDefault();
          onToggleTypingSfx();
        } else if (k === '0') {
          e.preventDefault();
          onChangeLessonCursor(0);
        } else if (e.key === '[' || (e.key === 'ArrowLeft' && target?.tagName !== 'BUTTON')) {
          if (prevCourse) {
            e.preventDefault();
            handleSelectSingleCourse(prevCourse.lessonId);
          }
        } else if (e.key === ']' || (e.key === 'ArrowRight' && target?.tagName !== 'BUTTON')) {
          if (nextCourse) {
            e.preventDefault();
            handleSelectSingleCourse(nextCourse.lessonId);
          } else if (!activeSingleCourse && recommendedNextCourse) {
            e.preventDefault();
            handleSelectSingleCourse(recommendedNextCourse.lessonId);
          }
        } else if (k === 'a') {
          e.preventDefault();
          onSelectLessonIds([]);
        } else if (k === 'w') {
          if (reviewDueCount > 0 && onSwitchToReview) {
            e.preventDefault();
            onSwitchToReview();
          } else if (weakCardsInScope.length > 0) {
            e.preventDefault();
            startRoundWithCards(weakCardsInScope, {
              ruleOverride: 'count-all',
              bypassCap: true,
              orderOverride: 'shuffle',
              trackChronological: false,
            });
          }
        } else if (k === 'l') {
          e.preventDefault();
          onOpenRange();
        } else if (k === 'e') {
          e.preventDefault();
          setShowOptions((prev) => !prev);
        }
        return;
      }

      // --- PAUSED MODAL: 100% Keyboard Control ---
      if (phase === 'paused') {
        const k = e.key.toLowerCase();
        if (e.key === 'Enter' || e.code === 'Space' || e.key === 'Escape') {
          e.preventDefault();
          handlePauseToggle();
        } else if (k === 'r') {
          e.preventDefault();
          handleReplaySameBatch();
        } else if (k === 'q' || e.key === 'Backspace') {
          e.preventDefault();
          clearAdvanceTimer();
          setPhase('ready');
        }
        return;
      }

      // --- SUMMARY SCREEN: 100% Keyboard Control ---
      if (phase === 'summary') {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'BUTTON' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
          return;
        }
        const k = e.key.toLowerCase();

        if (e.key === 'Enter' || e.code === 'Space') {
          if (eligibleCards.length > 0) {
            e.preventDefault();
            if (nextChronologicalRangeLabel) {
              handleStartDefaultRound();
            } else if (activeSingleCourse) {
              handleAdvanceToNextCourse();
            } else {
              handleReplaySameBatch();
            }
          }
        } else if (k === 'n' && activeSingleCourse) {
          e.preventDefault();
          handleAdvanceToNextCourse();
        } else if (k === 'r' && reviewCards.length > 0) {
          e.preventDefault();
          startRoundWithCards(reviewCards, {
            ruleOverride: 'count-all',
            bypassCap: true,
            orderOverride: 'shuffle',
            trackChronological: false,
          });
        } else if (k === 'p' && eligibleCards.length > 0) {
          e.preventDefault();
          handleReplaySameBatch();
        } else if (e.key === 'Escape' || k === 'c') {
          e.preventDefault();
          setPhase('ready');
        } else if (e.key === 'ArrowDown' && outcomes.length > 0) {
          e.preventDefault();
          setSelectedReviewIndex((idx) => Math.min(outcomes.length - 1, idx + 1));
        } else if (e.key === 'ArrowUp' && outcomes.length > 0) {
          e.preventDefault();
          setSelectedReviewIndex((idx) => Math.max(0, idx - 1));
        }
        return;
      }

      // --- PLAYING PHASE: Zero Conflict With a-z / 0-9 / - Romaji Typing ---
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        setImeWarning(true);
        return;
      }

      // Fast-forward during brief post-clear / post-skip flash
      if (
        cardTransition !== 'active' &&
        (e.key === 'Enter' || e.code === 'Space') &&
        pendingNextActionRef.current
      ) {
        e.preventDefault();
        pendingNextActionRef.current();
        return;
      }

      // On multi-answer questions, Backspace clears the current partial buffer so user can switch slots
      if (e.key === 'Backspace' && multiAnswerState && cardTransition === 'active') {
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

      if (e.key === 'Tab') {
        e.preventDefault();
        handleAdvanceHint();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        handleAdvanceHint();
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleEscMemorizeOrSkip();
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'F2') {
        e.preventDefault();
        handlePauseToggle();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        onToggleTypingSfx();
        return;
      }

      if (e.key.length === 1 && /^[a-zA-Z0-9'.-]$/.test(e.key)) {
        e.preventDefault();
        handleCharacterKey(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSingleCourse,
    cardTransition,
    clearAdvanceTimer,
    difficulty,
    eligibleCards.length,
    handleAdvanceHint,
    handleAdvanceToNextCourse,
    handleCharacterKey,
    handleEscMemorizeOrSkip,
    handlePauseToggle,
    handleReplaySameBatch,
    handleSelectSingleCourse,
    handleStartDefaultRound,
    isModalOpen,
    multiAnswerState,
    nextChronologicalRangeLabel,
    nextCourse,
    onChangeDifficulty,
    onChangeGameRule,
    onChangeLessonCursor,
    onChangeOrderMode,
    onChangeQuestionFilter,
    onOpenRange,
    onSelectLessonIds,
    onSwitchToReview,
    onToggleMemoryRequeue,
    onToggleTypingSfx,
    orderMode,
    outcomes,
    phase,
    prevCourse,
    questionFilter,
    recommendedNextCourse,
    reviewCards,
    reviewDueCount,
    selectedReviewIndex,
    startRoundWithCards,
    weakCardsInScope,
  ]);

  const totalKeystrokes = hitKeystrokes + missKeystrokes;
  const accuracyPct =
    totalKeystrokes === 0
      ? 100
      : Math.round((hitKeystrokes / totalKeystrokes) * 100);
  const kpsFloorSec = phase === 'summary' ? 0.5 : 1.0;
  const keysPerSec =
    hitKeystrokes === 0
      ? 0
      : hitKeystrokes / Math.max(kpsFloorSec, activeElapsedMs / 1000);

  const multiGuide = useMemo(
    () => (multiAnswerState ? getMultiAnswerGuide(multiAnswerState) : null),
    [multiAnswerState]
  );

  const singleGuide = useMemo(
    () => (romajiState ? getDisplayGuide(romajiState) : null),
    [romajiState]
  );

  const guide = multiGuide ? multiGuide.guide : singleGuide;

  const clearedCount = useMemo(
    () => outcomes.filter((o) => !o.skipped).length,
    [outcomes]
  );

  const perfectCount = useMemo(
    () =>
      outcomes.filter((o) => !o.skipped && !o.hadMiss && !o.hintUsed).length,
    [outcomes]
  );

  const finalRank = useMemo(
    () =>
      evaluateTypingRank({
        clearedCount,
        totalAttempted: outcomes.length,
        accuracyPct,
        keysPerSec,
        perfectCount,
        rule: gameRule,
      }),
    [
      accuracyPct,
      clearedCount,
      gameRule,
      keysPerSec,
      outcomes.length,
      perfectCount,
    ]
  );

  const handleAbortRound = () => {
    clearAdvanceTimer();
    setPhase('ready');
  };

  // --- READY SCREEN ---
  if (phase === 'ready') {
    const effectiveRoundCount =
      gameRule === 'time-60'
        ? eligibleCards.length
        : getRuleBatchSize(gameRule, eligibleCards.length);

    const startNum = safeLessonCursor + 1;
    const endNum = Math.min(
      eligibleCards.length,
      safeLessonCursor + effectiveRoundCount
    );
    const startLabel =
      gameRule === 'time-60'
        ? '60秒アタック開始'
        : activeSingleCourse
          ? gameRule === 'count-all' || eligibleCards.length <= effectiveRoundCount
            ? `授業${activeSingleCourse.lessonNumber}コースを開始（全${effectiveRoundCount}問）`
            : `授業${activeSingleCourse.lessonNumber}を開始（#${startNum}〜#${endNum}）`
          : selectedLessonIds.length === 0
            ? gameRule === 'count-all'
              ? `最終まとめ開始（全${effectiveRoundCount}問）`
              : orderMode === 'lesson'
                ? `最終まとめ開始（#${startNum}〜#${endNum}）`
                : `最終まとめ開始（${effectiveRoundCount}問）`
            : orderMode === 'lesson' &&
                gameRule !== 'count-all' &&
                eligibleCards.length > effectiveRoundCount
              ? `開始（#${startNum}〜#${endNum}）`
              : `タイピング開始（${effectiveRoundCount}問）`;

    const activeBestScore =
      gameRule === 'time-60'
        ? progress.bestTimeAttackScore
        : progress.bestScore;
    const isFinalSummaryMode = selectedLessonIds.length === 0;

    const activeFilterLabel =
      FILTER_OPTIONS.find((f) => f.id === questionFilter)?.label ?? 'すべて';
    const activeOrderLabel =
      ORDER_OPTIONS.find((o) => o.id === orderMode)?.label ?? '時代順';

    return (
      <section
        aria-label="タイピング演習準備"
        data-testid="typing-ready-screen"
        className="w-full max-w-3xl mx-auto flex flex-col justify-center gap-9 py-4"
      >
        {/* Zone 1: Brand Tagline + Focal Course Title + Quiet Progress Line + Primary Start CTA */}
        <div className="space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="typle-tagline"
                className="font-display text-[11px] font-bold tracking-[0.16em] uppercase text-[#245BDB] dark:text-[#8AB0F8]"
              >
                TYPE YOUR KNOWLEDGE.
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
                        {completedCoursesCount}/{allCourseBars.length}回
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
                ? `授業${activeSingleCourse.lessonNumber}：${activeSingleCourse.lessonTitle}`
                : isFinalSummaryMode
                  ? '最終まとめ（全範囲）'
                  : `選択範囲（${rangeSummary}）`}
            </h1>
          </div>

          {/* Primary Start Action & Direct Course Step */}
          <div className="flex flex-wrap items-center gap-3">
            {eligibleCards.length > 0 ? (
              <button
                type="button"
                data-start="true"
                data-testid="typing-start-btn"
                onClick={handleStartDefaultRound}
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
                onClick={() =>
                  startRoundWithCards(weakCardsInScope, {
                    ruleOverride: 'count-all',
                    bypassCap: true,
                    orderOverride: 'shuffle',
                    trackChronological: false,
                  })
                }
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
                  onClick={() =>
                    prevCourse && handleSelectSingleCourse(prevCourse.lessonId)
                  }
                  aria-label="前の授業コースへ"
                  className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[40px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  <span>前の授業</span>
                </button>
                <button
                  type="button"
                  disabled={!nextCourse}
                  onClick={() =>
                    nextCourse && handleSelectSingleCourse(nextCourse.lessonId)
                  }
                  aria-label="次の授業コースへ"
                  className="inline-flex items-center gap-0.5 px-2.5 py-2 min-h-[40px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-30 transition-colors whitespace-nowrap"
                >
                  <span>次の授業</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            ) : isFinalSummaryMode && recommendedNextCourse ? (
              <button
                type="button"
                data-testid="start-recommended-course-btn"
                onClick={() =>
                  handleSelectSingleCourse(recommendedNextCourse.lessonId)
                }
                className="inline-flex items-center gap-1.5 px-2 py-2 min-h-[40px] text-xs sm:text-sm font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline whitespace-nowrap shrink-0 ml-auto"
              >
                <span>授業{recommendedNextCourse.lessonNumber}から順に始める</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Zone 2: Clean 14-Lesson Course Accuracy Bar Chart + Final Summary + Range Modal Link */}
        {allCourseBars.length > 0 && (
          <div
            data-testid="typing-lesson-bar-chart"
            className="pt-6 border-t border-[#E8EAE6] dark:border-[#2A2E35] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                  授業コース別 正答率
                </span>
                <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline">
                  全範囲の演習も授業ごとに自動反映
                </span>
              </div>
              <div className="flex items-center gap-3">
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
              aria-label="授業コース別正答率グラフ"
              className="grid gap-1.5 items-end"
              style={{
                gridTemplateColumns: `repeat(${allCourseBars.length}, minmax(0, 1fr))`,
              }}
            >
              {allCourseBars.map((bar) => {
                const lessonObj = numberedLessons.find(
                  (l) => l.lessonNumber === bar.lessonNumber
                );
                const isSelected =
                  lessonObj !== undefined &&
                  selectedLessonIds.includes(lessonObj.lessonId);
                const isCompleted = bar.total > 0 && bar.mastered >= bar.total;
                const acc = bar.accuracyPercent;
                const barFillClass =
                  acc === null
                    ? ''
                    : acc >= 80
                      ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
                      : acc >= 50
                        ? 'bg-[#245BDB] dark:bg-[#5B87F5]'
                        : 'bg-[#FF885E]';
                const accTextClass =
                  acc === null
                    ? 'text-[#9AA0A6]/70 dark:text-[#6B7280]'
                    : acc >= 80
                      ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
                      : acc >= 50
                        ? 'text-[#245BDB] dark:text-[#8AB0F8]'
                        : 'text-[#B8421B] dark:text-[#FF885E]';

                return (
                  <button
                    key={bar.lessonNumber}
                    type="button"
                    data-testid={`course-bar-${bar.lessonNumber}`}
                    aria-pressed={isSelected}
                    aria-label={
                      acc !== null
                        ? `授業${bar.lessonNumber} ${bar.lessonTitle}コースを選択（正答率${acc}%・定着${bar.mastered}/${bar.total}問）`
                        : `授業${bar.lessonNumber} ${bar.lessonTitle}コースを選択（未演習）`
                    }
                    title={
                      acc !== null
                        ? `授業${bar.lessonNumber}：${bar.lessonTitle}（正答率 ${acc}% [${bar.cleanAnswers}/${bar.totalAttempts}]・定着 ${bar.mastered}/${bar.total}問）`
                        : `授業${bar.lessonNumber}：${bar.lessonTitle}（未演習・全${bar.total}問）`
                    }
                    onClick={(e) =>
                      handleCourseBarClick(bar.lessonNumber, e.shiftKey)
                    }
                    className={`group flex flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${
                      isSelected
                        ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/16 ring-1 ring-[#245BDB] dark:ring-[#5B87F5]'
                        : 'hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229]'
                    }`}
                  >
                    <span
                      className={`font-mono text-[9px] sm:text-[10px] font-bold tabular-nums leading-none ${accTextClass}`}
                    >
                      {acc !== null ? `${acc}%` : '—'}
                    </span>
                    <div className="relative w-full h-12 rounded-[4px] bg-[#E8EAE6] dark:bg-[#2A2E35] overflow-hidden">
                      {acc !== null && (
                        <div
                          className={`absolute inset-x-0 bottom-0 h-full ${barFillClass} origin-bottom transition-transform duration-200`}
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
              onClick={() => setShowOptions((prev) => !prev)}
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
                    {ORDER_OPTIONS.map((opt) => {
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
            <span className="font-mono text-slate-500 dark:text-slate-400">←/→</span> 授業切替 ·{' '}
            <span className="font-mono text-slate-500 dark:text-slate-400">H</span> 難易度 ·{' '}
            <span className="font-mono text-slate-500 dark:text-slate-400">L</span> 範囲指定 ·{' '}
            <span className="font-mono text-slate-500 dark:text-slate-400">E</span> オプション
          </p>
        </div>
      </section>
    );
  }

  // --- SUMMARY SCREEN ---
  if (phase === 'summary') {
    const activeCourseBar = activeSingleCourse
      ? allCourseBars.find(
          (b) => b.lessonNumber === activeSingleCourse.lessonNumber
        )
      : undefined;

    return (
      <TypingSummaryView
        rule={gameRule}
          rangeSummary={rangeSummary}
          activeCourse={activeSingleCourse}
          activeCourseMastered={activeCourseBar?.mastered}
          activeCourseTotal={activeCourseBar?.total}
          nextCourse={nextCourse}
          onAdvanceToNextCourse={
            activeSingleCourse ? handleAdvanceToNextCourse : undefined
          }
          score={score}
          rank={finalRank}
          outcomes={outcomes}
          clearedCount={clearedCount}
          perfectCount={perfectCount}
          accuracyPct={accuracyPct}
          maxCombo={maxCombo}
          keysPerSec={keysPerSec}
          elapsedMs={activeElapsedMs}
          progress={progress}
          recordSummary={recordSummary}
          reviewCards={reviewCards}
          reviewDueCount={reviewDueCount}
          onOpenReviewDeck={onSwitchToReview}
          selectedReviewIndex={selectedReviewIndex}
          onSelectReviewIndex={setSelectedReviewIndex}
          nextChronologicalRangeLabel={nextChronologicalRangeLabel}
          onNextChronologicalBatch={handleStartDefaultRound}
          onRetryMissed={() =>
            startRoundWithCards(reviewCards, {
              ruleOverride: 'count-all',
              bypassCap: true,
              orderOverride: 'shuffle',
              trackChronological: false,
            })
          }
          onPlayAgain={handleReplaySameBatch}
          onChangeSetup={() => setPhase('ready')}
      />
    );
  }

  // --- PLAYING / PAUSED STAGE ---
  if (!currentCard || !guide) return null;

  const isCloze = currentCard.questionType === 'cloze';
  const isAliasCard = hasCardAliases(currentCard);
  const isHighLevelAlias =
    isAliasCard &&
    difficulty === 'high' &&
    multiAnswerState !== null &&
    multiGuide !== null;
  const isNormalAlias =
    isAliasCard &&
    difficulty === 'normal' &&
    multiAnswerState !== null &&
    multiGuide !== null;
  const isMultiAnswer =
    (isMultiAnswerTerm(currentCard) || isHighLevelAlias) &&
    multiAnswerState !== null &&
    multiGuide !== null;
  const getSlotLabel = (idx: number) =>
    isHighLevelAlias
      ? idx === 0
        ? '本名'
        : multiAnswerState && multiAnswerState.parts.length > 2
          ? `別名${idx}`
          : '別名'
      : getCircledNumber(idx);
  const comboTier = getComboTier(combo);
  const comboTierName = getComboTierName(comboTier);
  const comboMult = getComboMultiplier(combo);
  const currentCardMemLvl = getCardMemoryLevel(
    progress.cardRecords[currentCard.id]
  );

  const totalWordRomajiLen =
    guide.typedRomaji.length + guide.remainingRomaji.length;
  const wordProgressRatio =
    cardTransition === 'cleared'
      ? 1
      : multiGuide
        ? multiGuide.overallProgressRatio
        : totalWordRomajiLen === 0
          ? 0
          : Math.min(1, guide.typedRomaji.length / totalWordRomajiLen);

  const progressRatio =
    gameRule === 'time-60'
      ? Math.min(1, timeRemainingMs / TIME_ATTACK_MS)
      : (cardIndex + (cardTransition === 'active' ? wordProgressRatio : 1)) /
        Math.max(1, roundQueue.length);

  const roundProgressPct =
    gameRule === 'time-60'
      ? Math.round((timeRemainingMs / TIME_ATTACK_MS) * 100)
      : Math.min(100, Math.round(progressRatio * 100));

  const showSegmentedBarGraph =
    gameRule !== 'time-60' && roundQueue.length <= 25;

  // Split typed kana & typed romaji so newest committed character pops crisply
  const typedKanaChars = Array.from(guide.typedKana);
  const typedKanaPrefix = typedKanaChars.slice(0, -1).join('');
  const typedKanaLatest = typedKanaChars[typedKanaChars.length - 1] ?? '';

  const typedRomajiPrefix = guide.typedRomaji.slice(0, -1);
  const typedRomajiLatest = guide.typedRomaji.slice(-1);

  const remainingKana = guide.remainingKana;
  const revealedPrefixLen =
    hintLevel === 0
      ? 0
      : hintLevel === 1
        ? getRevealPrefixCount(remainingKana.length)
        : remainingKana.length;
  const hintedKanaPrefix = remainingKana.slice(0, revealedPrefixLen);
  const maskedRemainingCount = Math.max(
    0,
    remainingKana.length - revealedPrefixLen
  );

  const remainingRomajiGuide =
    hintLevel === 0
      ? ''
      : hintLevel === 1
        ? guide.nextExpectedChar
        : guide.remainingRomaji;

  const hintButtonLabel =
    hintLevel === 0
      ? 'ヒント（頭文字）'
      : hintLevel === 1
        ? 'ヒント（読み全表示）'
        : hintLevel === 2
          ? 'ヒント（答え表示）'
          : 'ヒント全開';

  const progressBarColor =
    gameRule === 'time-60' && timeRemainingMs <= 10_000
      ? 'bg-[#FF885E]'
      : comboTier === 3
        ? 'bg-[#FF885E]'
        : comboTier === 2
          ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
          : 'bg-[#245BDB] dark:bg-[#5B87F5]';

  const comboTextColor =
    comboTier === 3
      ? 'text-[#B8421B] dark:text-[#FF885E]'
      : comboTier === 2
        ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
        : comboTier === 1
          ? 'text-[#245BDB] dark:text-[#8AB0F8]'
          : 'text-[#5F6368] dark:text-[#9AA0A6]';

  const isNoHintBonusActive =
    cardTransition === 'active' && hintLevel === 0 && !cardHintUsedRef.current;

  const learningContextTopics = [
    ...currentCard.categories,
    ...currentCard.regions,
  ].filter(Boolean);

  return (
    <>
      <TypingFxCanvas ref={fxRef} />
      <article
        aria-label="タイピング出題"
        data-testid="typing-playing-stage"
        className="relative w-full max-w-3xl mx-auto flex flex-col justify-center gap-7 sm:gap-9"
      >
        {/* Clean Unboxed Telemetry HUD */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              {gameRule === 'time-60' ? (
                <span
                  data-testid="typing-timer"
                  className={`font-mono font-bold ${
                    timeRemainingMs <= 10_000
                      ? 'text-[#B8421B] dark:text-[#FF885E]'
                      : 'text-[#202124] dark:text-[#F3F4F2]'
                  }`}
                >
                  残り {(timeRemainingMs / 1000).toFixed(1)}秒
                </span>
              ) : (
                <span
                  data-testid="typing-progress"
                  className="font-mono font-bold text-[#202124] dark:text-[#F3F4F2]"
                >
                  {cardIndex + 1} / {roundQueue.length}
                </span>
              )}
              <span className="text-[#D1D5CE] dark:text-[#3A3F49]">·</span>
              <span className="font-medium text-[#5F6368] dark:text-[#C5C8CE]">
                {gameRule === 'time-60'
                  ? `${clearedCount}問クリア`
                  : isCloze
                    ? `長文穴埋め（空欄 ${Math.min(blankIndex + 1, currentBlanks.length)}/${currentBlanks.length}）`
                    : isHighLevelAlias && multiGuide
                      ? `別名あり（両方 · ${multiGuide.completedCount}/${multiGuide.totalCount}）`
                      : isMultiAnswer && multiGuide
                        ? `複数回答 · ${multiGuide.totalCount}つ（${multiGuide.completedCount}/${multiGuide.totalCount}）`
                        : isNormalAlias
                          ? '語句問題 · 別名OK'
                          : '語句問題'}
              </span>
              {difficulty === 'high' && (
                <>
                  <span className="text-[#D1D5CE] dark:text-[#3A3F49]">·</span>
                  <span
                    data-testid="typing-difficulty-hud"
                    className="font-bold text-[#B8421B] dark:text-[#FF885E]"
                  >
                    ハイレベル
                  </span>
                </>
              )}
              {currentItem?.isRequeue && (
                <>
                  <span className="text-[#D1D5CE] dark:text-[#3A3F49]">·</span>
                  <span
                    data-testid="typing-requeue-indicator"
                    className="font-bold text-[#245BDB] dark:text-[#8AB0F8]"
                  >
                    コース最終復習（間違いまとめ）
                  </span>
                </>
              )}
              {currentCard.lessonNumber !== null && (
                <>
                  <span className="text-[#D1D5CE] dark:text-[#3A3F49] hidden md:inline">
                    ·
                  </span>
                  <span className="text-[#5F6368] dark:text-[#9AA0A6] text-xs hidden md:inline">
                    授業{currentCard.lessonNumber}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3 tabular-nums">
              <span
                data-testid="typing-score"
                className="font-mono font-bold text-[#202124] dark:text-[#F3F4F2]"
              >
                {score.toLocaleString()}
                <span className="text-[11px] font-normal text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                  pt
                </span>
              </span>
              <span className="text-[#D1D5CE] dark:text-[#3A3F49]">·</span>
              <span
                ref={comboRefEl}
                key={`combo-${combo}`}
                data-testid="typing-combo"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 font-mono font-bold ${comboTextColor} ${
                  combo > 0 ? 'animate-combo-bump' : ''
                }`}
              >
                {combo >= 10 && (
                  <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{combo}コンボ</span>
                {comboMult > 1 && (
                  <span className="text-[11px] opacity-85">
                    ×{comboMult.toFixed(1)}
                  </span>
                )}
                {comboTier >= 2 && (
                  <span className="text-[10px] tracking-wider uppercase opacity-80 hidden sm:inline">
                    {comboTierName}
                  </span>
                )}
              </span>
              <span className="text-[#D1D5CE] dark:text-[#3A3F49] hidden sm:inline">
                ·
              </span>
              <span
                data-testid="typing-accuracy"
                className="font-mono text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline"
              >
                {accuracyPct}%
              </span>
              <span className="text-[#D1D5CE] dark:text-[#3A3F49] hidden md:inline">
                ·
              </span>
              <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] hidden md:inline">
                {keysPerSec.toFixed(1)}打/秒
              </span>

              <div className="flex items-center gap-1 ml-1">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleTypingSfx();
                  }}
                  aria-label={typingSfx ? '効果音をオフにする' : '効果音をオンにする'}
                  title="効果音切替 [↓]"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] transition-colors shrink-0"
                >
                  {typingSfx ? (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-4 h-4 opacity-50" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="typing-pause-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handlePauseToggle();
                  }}
                  aria-label="一時停止"
                  title="一時停止 [↑]"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] transition-colors shrink-0"
                >
                  <Pause className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleAbortRound();
                  }}
                  aria-label="タイピングを終了して準備画面に戻る"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>終了</span>
                </button>
              </div>
            </div>
          </div>

          {/* Segmented Round Progress Bar-Graph (shows exact per-question & live typing progress) */}
          <div
            data-testid="typing-round-bar-graph"
            className="flex items-center gap-3"
          >
            {showSegmentedBarGraph ? (
              <div
                role="progressbar"
                aria-label="ラウンド進捗"
                aria-valuenow={roundProgressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="flex-1 flex items-center gap-1 h-2.5"
              >
                {roundQueue.map((item, idx) => {
                  const done = outcomes[idx];
                  if (done) {
                    const barColor = done.skipped
                      ? 'bg-[#D1D5CE] dark:bg-[#3A3F49]'
                      : done.hintUsed || done.missCount >= 3
                        ? 'bg-[#FF885E]'
                        : 'bg-[#94D82D] dark:bg-[#C7F36B]';
                    return (
                      <div
                        key={`seg-${item.card.id}-${idx}`}
                        className={`flex-1 h-full rounded-[3px] transition-colors duration-150 ${barColor}`}
                      />
                    );
                  }
                  if (idx === cardIndex) {
                    const activeFill =
                      cardTransition === 'cleared'
                        ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
                        : cardTransition === 'skipped'
                          ? 'bg-[#D1D5CE] dark:bg-[#3A3F49]'
                          : progressBarColor;
                    return (
                      <div
                        key={`seg-${item.card.id}-${idx}`}
                        className="flex-1 h-full rounded-[3px] bg-[#245BDB]/15 dark:bg-[#5B87F5]/20 overflow-hidden ring-1 ring-[#245BDB]/60 dark:ring-[#5B87F5]/60"
                      >
                        <div
                          className={`h-full w-full origin-left transition-transform duration-100 ${activeFill}`}
                          style={{
                            transform: `scaleX(${Math.max(
                              0.08,
                              cardTransition === 'active' ? wordProgressRatio : 1
                            )})`,
                          }}
                        />
                      </div>
                    );
                  }
                  return (
                    <div
                      key={`seg-${item.card.id}-${idx}`}
                      className={`flex-1 h-full rounded-[3px] ${
                        item.isRequeue
                          ? 'bg-[#245BDB]/12 dark:bg-[#5B87F5]/18 border border-dashed border-[#245BDB]/50 dark:border-[#5B87F5]/60'
                          : 'bg-[#E8EAE6] dark:bg-[#2A2E35]'
                      }`}
                    />
                  );
                })}
              </div>
            ) : (
              <div
                role="progressbar"
                aria-label={gameRule === 'time-60' ? '残り時間' : 'ラウンド進捗'}
                aria-valuenow={roundProgressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="relative flex-1 h-2.5 bg-[#E8EAE6] dark:bg-[#2A2E35] rounded-full overflow-hidden"
              >
                <div
                  aria-hidden="true"
                  className={`h-full w-full origin-left transition-transform duration-150 ${progressBarColor}`}
                  style={{
                    transform: `scaleX(${Math.max(0.015, progressRatio)})`,
                  }}
                />
                {/* Crisp quarter-milestone ruler ticks */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[#F7F8F5]/80 dark:bg-[#121417]/70"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[#F7F8F5]/80 dark:bg-[#121417]/70"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[#F7F8F5]/80 dark:bg-[#121417]/70"
                />
              </div>
            )}
            <span className="font-mono text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6] tabular-nums w-9 text-right shrink-0">
              {roundProgressPct}%
            </span>
          </div>
        </div>

        {/* Large Centered Question Prompt */}
        <section
          key={`card-${cardInstanceSeq}`}
          className="px-2 sm:px-4 animate-card-enter"
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
              <span className="font-display font-bold tracking-[0.12em] uppercase">
                QUESTION
                {isCloze && gameRule === 'time-60'
                  ? ` · 穴埋め ${Math.min(blankIndex + 1, currentBlanks.length)}/${currentBlanks.length}`
                  : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] tabular-nums">
                記憶 Lv.{currentCardMemLvl} {getMemoryLevelLabel(currentCardMemLvl)}
              </span>
            </div>
          </div>
          <h1
            data-testid="typing-question-text"
            className="font-reading text-2xl sm:text-3xl lg:text-[36px] font-bold text-[#202124] dark:text-[#F3F4F2] leading-[1.6] tracking-[0.01em]"
          >
            {currentCard.question}
          </h1>
        </section>

        {/* Open Borderless Editorial Typing Surface */}
        <section
          key={`shake-${missFlashCount}`}
          onClick={() => mobileInputRef.current?.focus()}
          className={`relative px-2 sm:px-4 pt-2 pb-1 cursor-text ${
            missFlashCount > 0 && cardTransition === 'active'
              ? 'animate-typing-shake'
              : ''
          }`}
        >
          {/* Floating Score / Combo / Memory Level Feedback — crisp single-line aligned above baseline */}
          {floatingPop && (
            <div
              key={floatingPop.id}
              data-testid="typing-floating-pop"
              aria-live="polite"
              className={`pointer-events-none absolute right-2 sm:right-4 -top-5 z-20 inline-flex items-baseline gap-2 whitespace-nowrap animate-float-pop ${
                floatingPop.tone === 'emerald'
                  ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
                  : floatingPop.tone === 'amber'
                    ? 'text-[#B8421B] dark:text-[#FF885E]'
                    : 'text-[#245BDB] dark:text-[#8AB0F8]'
              }`}
            >
              <span className="font-mono text-xs sm:text-sm font-bold tracking-wide leading-none">
                {floatingPop.label}
              </span>
              {floatingPop.sublabel && (
                <span className="text-[11px] font-medium opacity-90 leading-none">
                  {floatingPop.sublabel}
                </span>
              )}
            </div>
          )}

          {/* Hidden input for touch typing */}
          <input
            ref={mobileInputRef}
            type="text"
            inputMode="text"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            aria-label="ローマ字入力"
            value=""
            onChange={(e) => {
              const val = e.target.value;
              if (!val) return;
              for (const ch of val) {
                if (/^[a-zA-Z0-9'.-]$/.test(ch)) {
                  handleCharacterKey(ch);
                } else {
                  setImeWarning(true);
                }
              }
            }}
            className="sr-only"
          />

          {isCloze && currentCard.clozeSegments ? (
            /* --- CLOZE (OPEN BORDERLESS FILL-IN-THE-BLANK) --- */
            <div className="space-y-4">
              {echoMode && cardTransition === 'active' && (
                <p
                  data-testid="typing-answer-label"
                  className="text-xs font-medium text-blue-700 dark:text-blue-400"
                >
                  お手本を見て入力 · もう一度 Esc でパス
                </p>
              )}

              <p
                data-testid="typing-cloze-sentence"
                className="font-reading text-xl sm:text-[26px] font-bold text-slate-800 dark:text-slate-200 leading-[2.05]"
              >
                {currentCard.clozeSegments.map(
                  (seg: ClozeSegment, segIdx: number) => {
                    if (seg.kind === 'text') {
                      return <span key={segIdx}>{seg.text}</span>;
                    }

                    const thisBlankPos = currentBlanks.findIndex(
                      (b) => b.segmentIndex === segIdx
                    );
                    const isCompletedBlank =
                      cardTransition === 'cleared' ||
                      cardTransition === 'skipped' ||
                      thisBlankPos < blankIndex;
                    const isActiveBlank =
                      cardTransition === 'active' && thisBlankPos === blankIndex;

                    const showBlankNumber = currentBlanks.length >= 2;
                    const blankMarker = getCircledNumber(thisBlankPos);

                    if (isCompletedBlank) {
                      return (
                        <span
                          key={segIdx}
                          className={`inline-block mx-1 px-1 border-b-2 animate-kanji-bloom ${
                            cardTransition === 'skipped' &&
                            thisBlankPos >= blankIndex
                              ? 'text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                              : 'text-emerald-800 dark:text-emerald-300 border-emerald-500 dark:border-emerald-400'
                          }`}
                        >
                          {showBlankNumber && (
                            <span className="font-mono text-xs mr-1 opacity-70 align-middle">
                              {blankMarker}
                            </span>
                          )}
                          {seg.text}
                        </span>
                      );
                    }

                    if (isActiveBlank) {
                      return (
                        <span
                          key={segIdx}
                          data-testid="typing-active-blank"
                          className="inline-block mx-1 px-1.5 border-b-2 border-blue-600 dark:border-blue-400 align-baseline"
                        >
                          {showBlankNumber && (
                            <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400 mr-1 align-middle">
                              {blankMarker}
                            </span>
                          )}
                          {hintLevel === 3 ? (
                            <span className="text-blue-800 dark:text-blue-300">
                              {seg.text}
                            </span>
                          ) : (
                            <>
                              <span className="text-blue-700 dark:text-blue-300">
                                {typedKanaPrefix}
                              </span>
                              {typedKanaLatest && (
                                <span
                                  key={`ck-${guide.typedKana.length}`}
                                  className="text-blue-700 dark:text-blue-300 animate-kana-pop"
                                >
                                  {typedKanaLatest}
                                </span>
                              )}
                              {hintedKanaPrefix && (
                                <span className="text-slate-400 dark:text-slate-500">
                                  {hintedKanaPrefix}
                                </span>
                              )}
                              {maskedRemainingCount > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="inline-flex items-center gap-1 ml-1 align-middle"
                                >
                                  {Array.from({ length: maskedRemainingCount }).map(
                                    (_, slotIdx) => (
                                      <span
                                        key={slotIdx}
                                        className="inline-block w-3.5 sm:w-4 h-[2px] rounded-full bg-blue-300 dark:bg-blue-500/70"
                                      />
                                    )
                                  )}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                      );
                    }

                    return (
                      <span
                        key={segIdx}
                        aria-label={`未入力の空欄${showBlankNumber ? blankMarker : ''}（${seg.reading.length}文字）`}
                        className="inline-flex items-center justify-center gap-1 min-w-[4.25rem] mx-1 px-2 border-b-2 border-dashed border-slate-300 dark:border-slate-700 text-xs font-mono font-normal text-slate-400 dark:text-slate-500 align-baseline select-none"
                      >
                        {showBlankNumber && (
                          <span className="font-bold text-slate-500 dark:text-slate-400">
                            {blankMarker}
                          </span>
                        )}
                        <span>{seg.reading.length}文字</span>
                      </span>
                    );
                  }
                )}
              </p>

              {/* Precision Writing Baseline Rule */}
              <div
                ref={answerBoxRef}
                data-testid="typing-word-bar"
                className="relative h-[2px] w-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className={`h-full w-full origin-left transition-transform duration-100 ${
                    cardTransition === 'cleared'
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : cardTransition === 'skipped'
                        ? 'bg-slate-400 dark:bg-slate-600'
                        : progressBarColor
                  }`}
                  style={{ transform: `scaleX(${wordProgressRatio})` }}
                />
              </div>

              {/* Active Blank Romaji & Status Strip */}
              {cardTransition === 'active' ? (
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="space-y-1">
                    {hintLevel >= 2 && (
                      <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
                        <span className="text-blue-700 dark:text-blue-400">
                          {guide.typedKana}
                        </span>
                        <span>{guide.remainingKana}</span>
                      </div>
                    )}
                    <div
                      data-testid="typing-romaji-display"
                      className="font-mono text-lg sm:text-xl tracking-wide min-h-[28px] flex items-center flex-wrap"
                    >
                      <span className="font-bold text-blue-700 dark:text-blue-400">
                        {typedRomajiPrefix}
                      </span>
                      {typedRomajiLatest && (
                        <span
                          key={`cr-${guide.typedRomaji.length}`}
                          className="font-bold text-blue-700 dark:text-blue-400 animate-romaji-pop"
                        >
                          {typedRomajiLatest}
                        </span>
                      )}
                      <span
                        ref={caretRef}
                        aria-hidden="true"
                        className={`inline-block w-[2px] h-5 mx-0.5 animate-caret-breathe ${
                          comboTier === 3
                            ? 'bg-amber-600 dark:bg-amber-400'
                            : 'bg-blue-700 dark:bg-blue-400'
                        }`}
                      />
                      {lastWrongKey && (
                        <span
                          key={lastWrongKey.id}
                          data-testid="typing-wrong-key"
                          className="text-sm font-bold text-rose-600 dark:text-rose-400 mr-1.5 animate-wrong-key"
                        >
                          ✗{lastWrongKey.key}
                        </span>
                      )}
                      {remainingRomajiGuide ? (
                        <span className="text-slate-400 dark:text-slate-500">
                          {remainingRomajiGuide}
                        </span>
                      ) : !guide.typedRomaji ? (
                        <span className="text-xs sm:text-sm font-sans text-slate-400 dark:text-slate-500 ml-1.5">
                          空欄{currentBlanks.length >= 2 ? getCircledNumber(blankIndex) : ''}の読みをローマ字で入力
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                    {guide.completedKanaCount} / {guide.totalKanaCount}文字
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-xs">
                  {requeueScheduledHint ? (
                    <span className="text-blue-700 dark:text-blue-400 font-medium">
                      コースの最後にまとめて復習します
                    </span>
                  ) : enrolledReviewHint ? (
                    <span
                      data-testid="typing-enrolled-review-hint"
                      className="text-amber-700 dark:text-amber-400 font-medium"
                    >
                      復習デッキに追加しました
                    </span>
                  ) : (
                    <span />
                  )}
                  {cardTransition === 'cleared' ? (
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      クリア
                    </span>
                  ) : (
                    <span className="font-bold text-slate-500 dark:text-slate-400">
                      パス
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : isMultiAnswer && multiAnswerState && multiGuide ? (
            /* --- MULTI-ANSWER & HIGH-LEVEL ALIAS TERM (OPEN BORDERLESS SLOTS, ANY ORDER) --- */
            <div className="space-y-3.5" data-testid="typing-multi-answer-stage">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  data-testid="typing-multi-answer-caption"
                  className={`font-medium ${
                    isHighLevelAlias
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-blue-700 dark:text-blue-400'
                  }`}
                >
                  {echoMode && cardTransition === 'active'
                    ? `お手本を見て入力（${getSlotLabel(multiGuide.focusedPartIndex)}） · もう一度 Esc でパス`
                    : isHighLevelAlias
                      ? `ハイレベル：本名＋別名の両方入力（順不同OK · ${multiGuide.completedCount}/${multiGuide.totalCount}完了）`
                      : `複数回答：${multiGuide.totalCount}つすべて入力（順不同OK · ${multiGuide.completedCount}/${multiGuide.totalCount}完了）`}
                </span>
                {cardTransition === 'active' && multiGuide.hasPartialInput && (
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    Backspace で入力リセット
                  </span>
                )}
              </div>

              {cardTransition !== 'active' ? (
                <div className="space-y-1.5 animate-kanji-bloom min-h-[56px]">
                  <div
                    data-testid="typing-revealed-answer"
                    className="flex flex-wrap items-baseline gap-x-5 gap-y-2"
                  >
                    {multiAnswerState.parts.map((part, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-baseline gap-1.5 font-reading text-2xl sm:text-4xl font-bold leading-snug ${
                          cardTransition === 'cleared'
                            ? 'text-emerald-800 dark:text-emerald-300'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-mono text-sm sm:text-base opacity-70">
                          {getSlotLabel(idx)}
                        </span>
                        <span>{part.text}</span>
                      </span>
                    ))}
                  </div>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {multiAnswerState.parts
                      .map((p, i) => `${getSlotLabel(i)}：${p.reading}`)
                      .join('　')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 min-h-[56px]">
                  {hintLevel === 3 && (
                    <p
                      data-testid="typing-hint-answer"
                      className="font-reading text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 animate-kanji-bloom"
                    >
                      <span className="font-mono text-sm sm:text-base text-blue-700 dark:text-blue-400 mr-1.5">
                        {getSlotLabel(multiGuide.focusedPartIndex)}
                      </span>
                      {multiAnswerState.parts[multiGuide.focusedPartIndex]?.text}
                    </p>
                  )}

                  {/* Open Numbered / Main+Alias Answer Slots */}
                  <div
                    data-testid="typing-kana-slots"
                    className="flex flex-wrap items-baseline gap-x-6 gap-y-3 min-h-[48px]"
                  >
                    {multiAnswerState.parts.map((part, partIdx) => {
                      const isDone =
                        multiAnswerState.completedIndices.includes(partIdx);
                      const isFocused =
                        partIdx === multiGuide.focusedPartIndex &&
                        (multiGuide.hasPartialInput || hintLevel > 0);
                      const isCandidate =
                        multiGuide.matchedPartIndices.includes(partIdx);

                      if (isDone) {
                        return (
                          <span
                            key={partIdx}
                            data-testid={`multi-slot-done-${partIdx}`}
                            className="inline-flex items-baseline gap-1.5 pb-1 border-b-2 border-emerald-500 dark:border-emerald-400 font-reading text-2xl sm:text-[32px] font-bold text-emerald-800 dark:text-emerald-300 animate-kanji-bloom"
                          >
                            <span className="font-mono text-xs sm:text-sm text-emerald-600 dark:text-emerald-400">
                              {getSlotLabel(partIdx)}
                            </span>
                            <span>{part.text}</span>
                            <Check
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 self-center ml-0.5"
                              aria-hidden="true"
                            />
                          </span>
                        );
                      }

                      if (isFocused) {
                        return (
                          <span
                            key={partIdx}
                            data-testid={`multi-slot-active-${partIdx}`}
                            className="inline-flex items-baseline gap-1.5 pb-1 border-b-2 border-blue-600 dark:border-blue-400 font-reading text-2xl sm:text-[32px] font-bold leading-snug"
                          >
                            <span className="font-mono text-xs sm:text-sm text-blue-700 dark:text-blue-400">
                              {getSlotLabel(partIdx)}
                            </span>
                            <span className="text-slate-900 dark:text-slate-100">
                              {typedKanaPrefix}
                            </span>
                            {typedKanaLatest && (
                              <span
                                key={`mk-${partIdx}-${guide.typedKana.length}`}
                                className="text-blue-700 dark:text-blue-400 animate-kana-pop"
                              >
                                {typedKanaLatest}
                              </span>
                            )}
                            {hintedKanaPrefix && (
                              <span className="text-slate-400 dark:text-slate-500">
                                {hintedKanaPrefix}
                              </span>
                            )}
                            {maskedRemainingCount > 0 && (
                              <span
                                aria-label={`残り${maskedRemainingCount}文字`}
                                className="inline-flex items-center gap-1.5 ml-1 self-center select-none"
                              >
                                {Array.from({
                                  length: maskedRemainingCount,
                                }).map((_, slotIdx) => (
                                  <span
                                    key={slotIdx}
                                    className="inline-block w-3 sm:w-4 h-[2px] rounded-full bg-blue-300 dark:bg-blue-500/70"
                                  />
                                ))}
                              </span>
                            )}
                          </span>
                        );
                      }

                      return (
                        <span
                          key={partIdx}
                          data-testid={`multi-slot-open-${partIdx}`}
                          className={`inline-flex items-baseline gap-2 pb-1.5 border-b-2 border-dashed select-none transition-opacity ${
                            multiGuide.hasPartialInput && !isCandidate
                              ? 'border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-600 opacity-55'
                              : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-mono text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400">
                            {getSlotLabel(partIdx)}
                          </span>
                          <span className="font-mono text-xs sm:text-sm tabular-nums">
                            {part.reading.length}文字
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Precision Writing Baseline Rule */}
              <div
                ref={answerBoxRef}
                data-testid="typing-word-bar"
                className="relative h-[2px] w-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className={`h-full w-full origin-left transition-transform duration-100 ${
                    cardTransition === 'cleared'
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : cardTransition === 'skipped'
                        ? 'bg-slate-400 dark:bg-slate-600'
                        : progressBarColor
                  }`}
                  style={{ transform: `scaleX(${wordProgressRatio})` }}
                />
              </div>

              {/* Romaji Stream & Quiet Status Line */}
              {cardTransition === 'active' ? (
                <div className="flex items-center justify-between gap-4 min-h-[30px]">
                  <div
                    data-testid="typing-romaji-display"
                    className="font-mono text-lg sm:text-xl tracking-wide flex items-center flex-wrap"
                  >
                    <span className="font-bold text-blue-700 dark:text-blue-400">
                      {typedRomajiPrefix}
                    </span>
                    {typedRomajiLatest && (
                      <span
                        key={`mr-${guide.typedRomaji.length}`}
                        className="font-bold text-blue-700 dark:text-blue-400 animate-romaji-pop"
                      >
                        {typedRomajiLatest}
                      </span>
                    )}
                    <span
                      ref={caretRef}
                      aria-hidden="true"
                      className={`inline-block w-[2px] h-5 mx-0.5 animate-caret-breathe ${
                        comboTier === 3
                          ? 'bg-amber-600 dark:bg-amber-400'
                          : 'bg-blue-700 dark:bg-blue-400'
                      }`}
                    />
                    {lastWrongKey && (
                      <span
                        key={lastWrongKey.id}
                        data-testid="typing-wrong-key"
                        className="text-sm font-bold text-rose-600 dark:text-rose-400 mr-1.5 animate-wrong-key"
                      >
                        ✗{lastWrongKey.key}
                      </span>
                    )}
                    {remainingRomajiGuide ? (
                      <span className="text-slate-400 dark:text-slate-500">
                        {remainingRomajiGuide}
                      </span>
                    ) : !guide.typedRomaji ? (
                      <span className="text-xs sm:text-sm font-sans text-slate-400 dark:text-slate-500 ml-1.5">
                        {isHighLevelAlias
                          ? '本名・別名のどちらからでも入力できます'
                          : 'どれからでもローマ字で入力できます'}
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap shrink-0">
                    {isHighLevelAlias
                      ? `${multiGuide.completedCount}/${multiGuide.totalCount}完了`
                      : `${multiGuide.completedCount}/${multiGuide.totalCount}個完了`}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 min-h-[30px] text-xs">
                  {requeueScheduledHint ? (
                    <span className="text-blue-700 dark:text-blue-400 font-medium">
                      コースの最後にまとめて復習します
                    </span>
                  ) : enrolledReviewHint ? (
                    <span
                      data-testid="typing-enrolled-review-hint"
                      className="text-amber-700 dark:text-amber-400 font-medium"
                    >
                      復習デッキに追加しました
                    </span>
                  ) : (
                    <span className="font-mono text-slate-400 dark:text-slate-500 hidden sm:inline">
                      Enter で次へ
                    </span>
                  )}
                  {cardTransition === 'cleared' ? (
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      正解
                    </span>
                  ) : (
                    <span className="font-bold text-slate-500 dark:text-slate-400">
                      パス
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* --- SINGLE TERM & NORMAL-MODE ALIAS (OPEN BORDERLESS EDITORIAL TYPEWRITER SURFACE) --- */
            <div className="space-y-3.5">
              {echoMode && cardTransition === 'active' ? (
                <p
                  data-testid="typing-answer-label"
                  className="text-xs font-medium text-blue-700 dark:text-blue-400"
                >
                  お手本を見て入力 · もう一度 Esc でパス
                </p>
              ) : isNormalAlias && multiGuide && cardTransition === 'active' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    data-testid="typing-alias-cue"
                    className="font-medium text-blue-700 dark:text-blue-400"
                  >
                    {multiGuide.hasPartialInput &&
                    multiGuide.focusedPartIndex >= 1
                      ? '別名で入力中'
                      : '別名でも回答OK（どちらか入力で正解）'}
                  </span>
                  {multiGuide.hasPartialInput && (
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      Backspace で入力リセット
                    </span>
                  )}
                </div>
              ) : null}

              {cardTransition !== 'active' ? (
                <div className="space-y-1.5 animate-kanji-bloom min-h-[52px]">
                  <p
                    data-testid="typing-revealed-answer"
                    className={`font-reading text-3xl sm:text-[42px] font-bold leading-snug tracking-[0.01em] ${
                      cardTransition === 'cleared'
                        ? 'text-[#3D6E0A] dark:text-[#C7F36B]'
                        : 'text-[#5F6368] dark:text-[#9AA0A6]'
                    }`}
                  >
                    {currentCard.answer}
                  </p>
                  {currentCard.reading !== currentCard.answer && (
                    <p className="text-sm sm:text-base text-[#5F6368] dark:text-[#9AA0A6]">
                      {currentCard.reading}
                    </p>
                  )}
                  {isAliasCard &&
                    currentCard.aliases &&
                    currentCard.aliases.length > 0 && (
                      <p
                        data-testid="typing-revealed-aliases"
                        className="text-sm text-[#5F6368] dark:text-[#C5C8CE]"
                      >
                        <span className="font-medium text-[#5F6368] dark:text-[#9AA0A6] mr-1.5">
                          別名：
                        </span>
                        {currentCard.aliases
                          .map((a) => `${a.text}（${a.reading}）`)
                          .join('・')}
                        {lastAnsweredAliasText && (
                          <span className="ml-2 text-xs font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
                            「{lastAnsweredAliasText}」で正解
                          </span>
                        )}
                      </p>
                    )}
                </div>
              ) : (
                <div className="space-y-2 min-h-[52px]">
                  {hintLevel === 3 && (
                    <div
                      data-testid="typing-hint-answer"
                      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 animate-kanji-bloom"
                    >
                      <p className="font-reading text-xl sm:text-2xl font-bold text-[#202124] dark:text-[#F3F4F2]">
                        {currentCard.answer}
                      </p>
                      {isNormalAlias &&
                        currentCard.aliases &&
                        currentCard.aliases.length > 0 && (
                          <span className="text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6]">
                            別名：
                            {currentCard.aliases
                              .map((a) => `${a.text}（${a.reading}）`)
                              .join('・')}
                          </span>
                        )}
                    </div>
                  )}

                  {/* Open Kana Writing Line */}
                  <div
                    data-testid="typing-kana-slots"
                    className="font-reading text-3xl sm:text-[38px] font-bold tracking-wider leading-snug break-all min-h-[48px] flex items-center flex-wrap"
                  >
                    <span className="text-[#202124] dark:text-[#F3F4F2]">
                      {typedKanaPrefix}
                    </span>
                    {typedKanaLatest && (
                      <span
                        key={`tk-${guide.typedKana.length}`}
                        className="text-[#245BDB] dark:text-[#8AB0F8] animate-kana-pop"
                      >
                        {typedKanaLatest}
                      </span>
                    )}
                    {hintedKanaPrefix && (
                      <span className="text-[#9AA0A6] dark:text-[#5F6368]">
                        {hintedKanaPrefix}
                      </span>
                    )}
                    {maskedRemainingCount > 0 && (
                      <span
                        aria-label={`残り${maskedRemainingCount}文字`}
                        className="inline-flex items-center flex-wrap gap-2 ml-1.5 align-middle select-none"
                      >
                        {Array.from({ length: maskedRemainingCount }).map(
                          (_, slotIdx) => (
                            <span
                              key={slotIdx}
                              className="inline-block w-4 sm:w-5 h-[2px] rounded-full bg-[#D1D5CE] dark:bg-[#3A3F49]"
                            />
                          )
                        )}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Precision Writing Baseline Rule (anchor for live word fill & optical sweep) */}
              <div
                ref={answerBoxRef}
                data-testid="typing-word-bar"
                className="relative h-[3px] w-full bg-[#E8EAE6] dark:bg-[#2A2E35] rounded-full overflow-hidden"
              >
                <div
                  className={`h-full w-full origin-left transition-transform duration-100 ${
                    cardTransition === 'cleared'
                      ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
                      : cardTransition === 'skipped'
                        ? 'bg-[#9AA0A6] dark:bg-[#5F6368]'
                        : progressBarColor
                  }`}
                  style={{
                    transform: `scaleX(${wordProgressRatio})`,
                  }}
                />
              </div>

              {/* Romaji Stream & Quiet Status Line */}
              {cardTransition === 'active' ? (
                <div className="flex items-center justify-between gap-4 min-h-[30px]">
                  <div
                    data-testid="typing-romaji-display"
                    className="font-mono text-lg sm:text-xl tracking-wide flex items-center flex-wrap"
                  >
                    <span className="font-bold text-[#245BDB] dark:text-[#8AB0F8]">
                      {typedRomajiPrefix}
                    </span>
                    {typedRomajiLatest && (
                      <span
                        key={`tr-${guide.typedRomaji.length}`}
                        className="font-bold text-[#245BDB] dark:text-[#8AB0F8] animate-romaji-pop"
                      >
                        {typedRomajiLatest}
                      </span>
                    )}
                    <span
                      ref={caretRef}
                      aria-hidden="true"
                      className={`inline-block w-[2px] h-5 mx-0.5 animate-caret-breathe ${
                        comboTier === 3
                          ? 'bg-[#FF885E]'
                          : 'bg-[#245BDB] dark:bg-[#8AB0F8]'
                      }`}
                    />
                    {lastWrongKey && (
                      <span
                        key={lastWrongKey.id}
                        data-testid="typing-wrong-key"
                        className="text-sm font-bold text-[#B8421B] dark:text-[#FF885E] mr-1.5 animate-wrong-key"
                      >
                        ✗{lastWrongKey.key}
                      </span>
                    )}
                    {remainingRomajiGuide ? (
                      <span className="text-[#9AA0A6] dark:text-[#5F6368]">
                        {remainingRomajiGuide}
                      </span>
                    ) : !guide.typedRomaji ? (
                      <span className="text-xs sm:text-sm font-sans text-[#9AA0A6] dark:text-[#6B7280] ml-1.5">
                        ローマ字で入力
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums whitespace-nowrap shrink-0">
                    {guide.completedKanaCount} / {guide.totalKanaCount}文字
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4 min-h-[30px] text-xs">
                  {requeueScheduledHint ? (
                    <span className="text-[#245BDB] dark:text-[#8AB0F8] font-semibold">
                      コースの最後にまとめて復習します
                    </span>
                  ) : enrolledReviewHint ? (
                    <span
                      data-testid="typing-enrolled-review-hint"
                      className="text-[#B8421B] dark:text-[#FF885E] font-semibold"
                    >
                      復習デッキに追加しました
                    </span>
                  ) : (
                    <span className="font-mono text-[#5F6368] dark:text-[#9AA0A6] hidden sm:inline">
                      Enter で次へ
                    </span>
                  )}
                  {cardTransition === 'cleared' ? (
                    <span className="inline-flex items-center gap-1 font-bold text-[#3D6E0A] dark:text-[#C7F36B]">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      正解
                    </span>
                  ) : (
                    <span className="font-bold text-[#5F6368] dark:text-[#9AA0A6]">
                      パス
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Concise Post-Answer Learning Context Note */}
          {cardTransition !== 'active' && (
            <div
              data-testid="typing-learning-note"
              className="mt-4 pt-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-[#5F6368] dark:text-[#9AA0A6] animate-card-enter"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                  {currentCard.lessonNumber !== null
                    ? `授業${currentCard.lessonNumber}：${currentCard.lessonTitle}`
                    : currentCard.lessonTitle}
                </span>
                {learningContextTopics.length > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                      ·
                    </span>
                    <span className="truncate">
                      {learningContextTopics.slice(0, 3).join(' · ')}
                    </span>
                  </>
                )}
              </div>
              {currentCard.importance !== '標準' && (
                <span className="font-mono text-[11px] font-bold text-[#245BDB] dark:text-[#8AB0F8] shrink-0">
                  {currentCard.importance}
                </span>
              )}
            </div>
          )}
        </section>

        {/* IME Notice */}
        {imeWarning && (
          <div
            role="status"
            className="mx-2 sm:mx-4 flex items-center gap-2 text-xs text-[#B8421B] dark:text-[#FF885E] border-b border-[#FF885E]/40 pb-2"
          >
            <Keyboard
              className="w-4 h-4 shrink-0"
              aria-hidden="true"
            />
            <span>
              日本語入力（IME）がオンになっています。半角英数に切り替えて入力してください。
            </span>
          </div>
        )}

        {/* Quiet Unboxed Editorial Keyboard Controls */}
        <div className="px-2 sm:px-4 pt-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              tabIndex={-1}
              data-testid="typing-hint-btn"
              disabled={cardTransition !== 'active' || hintLevel >= 3}
              onClick={(e) => {
                e.currentTarget.blur();
                handleAdvanceHint();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 -ml-2.5 min-h-[40px] rounded-lg text-xs sm:text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] hover:text-[#202124] dark:hover:text-[#F3F4F2] disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
            >
              <HelpCircle
                className="w-4 h-4 text-[#245BDB] dark:text-[#8AB0F8]"
                aria-hidden="true"
              />
              <span>{hintButtonLabel}</span>
              <span className="font-mono text-[11px] opacity-70 ml-1 hidden sm:inline">
                Tab / Space
              </span>
            </button>
            {isNoHintBonusActive && (
              <span
                data-testid="typing-no-hint-bonus-cue"
                className="hidden sm:inline font-mono text-[11px] font-semibold text-[#3D6E0A] dark:text-[#C7F36B] whitespace-nowrap"
              >
                ノーヒント高得点 +
                {isHighLevelAlias
                  ? NO_HINT_PERFECT_BONUS + HIGH_LEVEL_ALIAS_EXTRA_BONUS
                  : NO_HINT_PERFECT_BONUS}
                pt
              </span>
            )}
          </div>

          <button
            type="button"
            tabIndex={-1}
            data-testid="typing-skip-btn"
            disabled={cardTransition !== 'active'}
            onClick={(e) => {
              e.currentTarget.blur();
              handleEscMemorizeOrSkip();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 -mr-2.5 min-h-[40px] rounded-lg text-xs sm:text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:bg-[#EEF0EB] dark:hover:bg-[#1E2229] hover:text-[#202124] dark:hover:text-[#F3F4F2] disabled:opacity-35 transition-colors whitespace-nowrap shrink-0"
          >
            <SkipForward className="w-4 h-4" aria-hidden="true" />
            <span>{echoMode ? 'パスして次へ' : '見て打って覚える'}</span>
            <span className="font-mono text-[11px] opacity-70 ml-1 hidden sm:inline">
              Esc
            </span>
          </button>
        </div>

        {/* Focused Pause Modal (100% Keyboard) */}
        {phase === 'paused' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="一時停止中"
            data-testid="typing-pause-modal"
            className="fixed inset-0 z-30 flex items-center justify-center bg-[#202124]/30 dark:bg-black/65 px-4"
          >
            <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] shadow-lg p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[#202124] dark:text-[#F3F4F2]">
                  一時停止中
                </h2>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                  スコア {score.toLocaleString()} pt · 正確率 {accuracyPct}% · 最大{' '}
                  {maxCombo}コンボ
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="typing-resume-btn"
                  onClick={handlePauseToggle}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>再開する</span>
                  <span className="font-mono text-[11px] opacity-80">Enter</span>
                </button>
                <button
                  type="button"
                  onClick={handleReplaySameBatch}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#121417] text-sm font-medium text-[#202124] dark:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>最初からやり直す</span>
                  <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                    R
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleAbortRound}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[38px] rounded-xl text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors"
                >
                  <span>準備画面に戻る</span>
                  <span className="font-mono text-[11px] opacity-70">
                    Q
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </article>
    </>
  );
}
