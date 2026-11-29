import type { QaCard } from '../types/qa';
import { shuffleCards } from './studyEngine';

export type TypingRank = 'S+' | 'S' | 'A' | 'B' | 'C';

export type TypingGameRule = 'count-10' | 'count-20' | 'count-all' | 'time-60';

export type TypingOrderMode = 'smart' | 'shuffle' | 'lesson';

/**
 * 0: 未学習, 1: 学習中, 2: 記憶中, 3: 定着, 4: 完全定着
 */
export type CardMemoryLevel = 0 | 1 | 2 | 3 | 4;

export interface CardTypingRecord {
  clears: number;
  perfectClears: number;
  misses: number;
  skips: number;
  lastPracticedAt: number;
  /** Leitner-style memory level 0..4 */
  memoryLevel?: CardMemoryLevel;
  /** Epoch ms when the card is next due for spaced review */
  nextReviewAt?: number;
  /** Anki-style SRS state */
  srsState?: 'new' | 'learning' | 'review' | 'relearning';
  /** SM-2 ease factor (default 2.5, min 1.3, max 3.0) */
  easeFactor?: number;
  /** Current scheduled review interval in days */
  intervalDays?: number;
  /** Learning step index (0 = needs recall, 1+ = graduated) */
  learningStep?: number;
  /** Count of genuine memory lapses (skipped, hint used, or >=3 typos) */
  lapses?: number;
  /** Total attempts on this card across all sessions (for per-lesson accuracy) */
  attempts?: number;
  /** Total clean answers without genuine memory miss (for per-lesson accuracy) */
  cleanAnswers?: number;
}

export interface DailyStudyEntry {
  cleared: number;
  rounds: number;
}

export interface TypingRunRecord {
  id: string;
  playedAt: number;
  rule: TypingGameRule;
  rangeSummary: string;
  subjectId?: string;
  subjectName?: string;
  score: number;
  rank: TypingRank;
  clearedCount: number;
  totalAttempted: number;
  accuracyPct: number;
  keysPerSec: number;
  maxCombo: number;
}

export interface TypingProgressStore {
  version: 1;
  dailyGoal: number;
  todayDate: string;
  todayCleared: number;
  streakDays: number;
  lastActiveDate: string | null;
  totalRounds: number;
  totalCleared: number;
  bestScore: number;
  bestTimeAttackScore: number;
  bestKeysPerSec: number;
  bestMaxCombo: number;
  cardRecords: Record<string, CardTypingRecord>;
  /** Local completed round history for Rankings & Learning History (capped at 50) */
  recentRuns?: TypingRunRecord[];
  /** Per-day learning log keyed by YYYY-MM-DD */
  dailyHistory?: Record<string, DailyStudyEntry>;
}

export interface CardRoundResult {
  cardId: string;
  skipped: boolean;
  hadMiss: boolean;
  hintUsed: boolean;
  missCount: number;
  /** True if the card was cleared after being re-queued in-round */
  wasRequeued?: boolean;
}

export interface RecordRoundParams {
  rule: TypingGameRule;
  score: number;
  keysPerSec: number;
  maxCombo: number;
  outcomes: CardRoundResult[];
  now?: Date;
}

export interface RecordRoundSummary {
  nextStore: TypingProgressStore;
  isNewBestScore: boolean;
  isNewBestKps: boolean;
  isNewBestCombo: boolean;
  newlyMasteredCount: number;
  memoryLevelUps: number;
  previousBestScore: number;
  goalJustReached: boolean;
}

export interface RecordCardOutcomeResult {
  nextStore: TypingProgressStore;
  prevLevel: CardMemoryLevel;
  nextLevel: CardMemoryLevel;
  newlyMastered: boolean;
  goalJustReached: boolean;
}

export const TYPING_PROGRESS_STORAGE_KEY = 'kiku_typing_progress_v1';
export const DEFAULT_DAILY_GOAL = 20;

// Spaced repetition intervals (ms) by memory level 1..4
const REVIEW_INTERVAL_MS: Record<CardMemoryLevel, number> = {
  0: 0,
  1: 10 * 60 * 1000,          // 10 minutes
  2: 24 * 60 * 60 * 1000,     // 1 day
  3: 3 * 24 * 60 * 60 * 1000, // 3 days
  4: 7 * 24 * 60 * 60 * 1000, // 7 days
};

export function getTodayDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getYesterdayDateKey(now: Date = new Date()): string {
  const prev = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return getTodayDateKey(prev);
}

export function createDefaultTypingProgress(
  now: Date = new Date()
): TypingProgressStore {
  return {
    version: 1,
    dailyGoal: DEFAULT_DAILY_GOAL,
    todayDate: getTodayDateKey(now),
    todayCleared: 0,
    streakDays: 0,
    lastActiveDate: null,
    totalRounds: 0,
    totalCleared: 0,
    bestScore: 0,
    bestTimeAttackScore: 0,
    bestKeysPerSec: 0,
    bestMaxCombo: 0,
    cardRecords: {},
    recentRuns: [],
    dailyHistory: {},
  };
}

export function incrementDailyHistory(
  prevHistory: Record<string, DailyStudyEntry> | undefined,
  dateKey: string,
  clearedDelta: number,
  roundsDelta: number
): Record<string, DailyStudyEntry> {
  const next: Record<string, DailyStudyEntry> = { ...(prevHistory ?? {}) };
  if (clearedDelta <= 0 && roundsDelta <= 0) {
    return next;
  }
  const existing = next[dateKey] ?? { cleared: 0, rounds: 0 };
  next[dateKey] = {
    cleared: existing.cleared + Math.max(0, clearedDelta),
    rounds: existing.rounds + Math.max(0, roundsDelta),
  };

  // Cap stored history at 365 days to keep localStorage lean
  const keys = Object.keys(next);
  if (keys.length > 365) {
    keys.sort();
    for (const oldKey of keys.slice(0, keys.length - 365)) {
      delete next[oldKey];
    }
  }
  return next;
}

export function getCardAccuracyStats(record?: CardTypingRecord): {
  attempts: number;
  cleanAnswers: number;
  accuracyPercent: number | null;
} {
  if (!record) {
    return { attempts: 0, cleanAnswers: 0, accuracyPercent: null };
  }
  const cleanAnswers =
    typeof record.cleanAnswers === 'number' && Number.isFinite(record.cleanAnswers)
      ? Math.max(0, record.cleanAnswers)
      : Math.max(0, record.perfectClears ?? 0);

  const derivedLegacyAttempts = Math.max(
    cleanAnswers,
    (record.clears ?? 0) + Math.max(record.skips ?? 0, record.lapses ?? 0)
  );
  const attempts =
    typeof record.attempts === 'number' && Number.isFinite(record.attempts)
      ? Math.max(cleanAnswers, record.attempts)
      : derivedLegacyAttempts;

  return {
    attempts,
    cleanAnswers,
    accuracyPercent:
      attempts > 0 ? Math.round((cleanAnswers / attempts) * 100) : null,
  };
}

export function syncProgressDate(
  store: TypingProgressStore,
  now: Date = new Date()
): TypingProgressStore {
  const today = getTodayDateKey(now);
  const yesterday = getYesterdayDateKey(now);

  let streakDays = store.streakDays;
  if (
    store.lastActiveDate !== null &&
    store.lastActiveDate !== today &&
    store.lastActiveDate !== yesterday
  ) {
    streakDays = 0;
  }

  if (store.todayDate === today && streakDays === store.streakDays) {
    return store;
  }

  return {
    ...store,
    todayDate: today,
    todayCleared: store.todayDate === today ? store.todayCleared : 0,
    streakDays,
  };
}

export function getComboMultiplier(combo: number): number {
  if (combo >= 50) return 2.0;
  if (combo >= 30) return 1.8;
  if (combo >= 20) return 1.5;
  if (combo >= 10) return 1.2;
  return 1.0;
}

export function getComboTier(combo: number): 0 | 1 | 2 | 3 {
  if (combo >= 30) return 3;
  if (combo >= 15) return 2;
  if (combo >= 5) return 1;
  return 0;
}

export function getComboTierName(tier: 0 | 1 | 2 | 3): string {
  switch (tier) {
    case 3:
      return 'ZONE';
    case 2:
      return 'FLOW';
    case 1:
      return 'RHYTHM';
    default:
      return '';
  }
}

export function calculateHitPoints(combo: number): number {
  return Math.round(10 * getComboMultiplier(combo));
}

export const NO_HINT_PERFECT_BONUS = 300;
export const NO_HINT_CLEAR_BONUS = 200;
export const HINT_CLEAR_BONUS = 40;
export const HIGH_LEVEL_ALIAS_EXTRA_BONUS = 100;

export function calculateCardClearBonus(
  hadMiss: boolean,
  hintUsed: boolean,
  combo: number,
  highLevelAliasBonus = false
): number {
  const base = !hadMiss && !hintUsed
    ? NO_HINT_PERFECT_BONUS
    : !hintUsed
      ? NO_HINT_CLEAR_BONUS
      : HINT_CLEAR_BONUS;
  const extra = highLevelAliasBonus ? HIGH_LEVEL_ALIAS_EXTRA_BONUS : 0;
  return Math.round((base + extra) * getComboMultiplier(combo));
}

export function evaluateTypingRank(params: {
  clearedCount: number;
  totalAttempted: number;
  accuracyPct: number;
  keysPerSec: number;
  perfectCount: number;
  rule: TypingGameRule;
}): TypingRank {
  const {
    clearedCount,
    totalAttempted,
    accuracyPct,
    keysPerSec,
    perfectCount,
    rule,
  } = params;

  if (clearedCount === 0) return 'C';

  if (rule === 'time-60') {
    if (clearedCount >= 14 && accuracyPct >= 95 && keysPerSec >= 3.8) return 'S+';
    if (clearedCount >= 10 && accuracyPct >= 90 && keysPerSec >= 2.8) return 'S';
    if (clearedCount >= 7 && accuracyPct >= 84) return 'A';
    if (clearedCount >= 4) return 'B';
    return 'C';
  }

  const clearRate = totalAttempted > 0 ? clearedCount / totalAttempted : 0;
  const perfectRate = clearedCount > 0 ? perfectCount / clearedCount : 0;

  if (
    clearRate >= 1 &&
    accuracyPct >= 96 &&
    keysPerSec >= 3.5 &&
    perfectRate >= 0.7
  ) {
    return 'S+';
  }
  if (clearRate >= 0.9 && accuracyPct >= 92 && keysPerSec >= 2.5) {
    return 'S';
  }
  if (clearRate >= 0.8 && accuracyPct >= 85) {
    return 'A';
  }
  if (clearRate >= 0.5) {
    return 'B';
  }
  return 'C';
}

export function getRankMessage(rank: TypingRank): string {
  switch (rank) {
    case 'S+':
      return '圧巻のスピードと正確さです。完全に指が覚えています';
    case 'S':
      return '素晴らしいリズムで定着しています';
    case 'A':
      return '安定したタイピングです。もう1周でSランクが見えます';
    case 'B':
      return '着実に身についています。復習で一気に定着します';
    case 'C':
      return 'お手本入力（Esc）で指に馴染ませてから再挑戦しましょう';
  }
}

export function getCardMemoryLevel(record?: CardTypingRecord): CardMemoryLevel {
  if (!record) return 0;
  if (typeof record.memoryLevel === 'number') {
    return Math.max(0, Math.min(4, record.memoryLevel)) as CardMemoryLevel;
  }
  // Backward-compatible derivation for legacy stored records
  if (record.perfectClears >= 3 && record.skips === 0) return 4;
  if (record.perfectClears >= 2 && record.clears > record.skips) return 3;
  if (record.perfectClears >= 1 && record.clears > record.skips) return 2;
  if (record.clears >= 1) return 1;
  return 0;
}

export function getMemoryLevelLabel(level: CardMemoryLevel): string {
  switch (level) {
    case 4:
      return '完全定着';
    case 3:
      return '定着';
    case 2:
      return '記憶中';
    case 1:
      return '学習中';
    default:
      return '未学習';
  }
}

/**
 * 1–2 single-key typos without hints are forgiven as minor slips, not memory failure.
 * 3+ typos, hint usage, or skipping counts as a genuine memory miss.
 */
const FORGIVEN_MAX_TYPOS = 2;

function isGenuineMemoryMiss(
  outcome: Pick<CardRoundResult, 'skipped' | 'hadMiss' | 'hintUsed'> & {
    missCount?: number;
  }
): boolean {
  if (outcome.skipped || outcome.hintUsed) return true;
  if (typeof outcome.missCount === 'number') {
    return outcome.missCount > FORGIVEN_MAX_TYPOS;
  }
  return false;
}

export function computeNextMemoryLevel(
  prevLevel: CardMemoryLevel,
  outcome: Pick<CardRoundResult, 'skipped' | 'hadMiss' | 'hintUsed'> & {
    missCount?: number;
  }
): CardMemoryLevel {
  if (outcome.skipped) {
    return Math.max(0, prevLevel - 1) as CardMemoryLevel;
  }
  if (!isGenuineMemoryMiss(outcome)) {
    // Recalled without hints (0–2 minor typos forgiven!) -> advance memory level cleanly
    return Math.min(4, prevLevel + 1) as CardMemoryLevel;
  }
  // Used hint or 3+ mistypes -> needs Anki review; keep at Lv.1 or step down higher levels gently
  if (prevLevel === 0) return 1;
  if (prevLevel >= 2) return (prevLevel - 1) as CardMemoryLevel;
  return prevLevel;
}

export function isCardMastered(record?: CardTypingRecord): boolean {
  if (!record) return false;
  if (record.srsState === 'relearning') return false;
  return getCardMemoryLevel(record) >= 2 && record.clears > record.skips;
}

export function isCardWeak(record?: CardTypingRecord): boolean {
  if (!record) return false;
  if (record.srsState === 'relearning') return true;
  if ((record.lapses ?? 0) > 0 && getCardMemoryLevel(record) < 2) return true;
  return record.skips > 0 || (record.misses >= 3 && record.perfectClears === 0);
}

export function isCardDueForReview(
  record: CardTypingRecord | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record) return false;
  if (record.srsState === 'relearning') return true;
  if (typeof record.nextReviewAt !== 'number') return false;
  const level = getCardMemoryLevel(record);
  return level >= 1 && record.nextReviewAt <= nowMs;
}

export function getRangeMasteryStats(
  cards: QaCard[],
  store: TypingProgressStore,
  nowMs: number = Date.now()
): {
  masteredCount: number;
  learningCount: number;
  weakCount: number;
  dueCount: number;
  totalCount: number;
  percent: number;
} {
  let masteredCount = 0;
  let learningCount = 0;
  let weakCount = 0;
  let dueCount = 0;

  for (const card of cards) {
    const rec = store.cardRecords[card.id];
    const lvl = getCardMemoryLevel(rec);
    if (isCardMastered(rec)) {
      masteredCount += 1;
    } else if (lvl >= 1) {
      learningCount += 1;
    }
    if (isCardWeak(rec)) weakCount += 1;
    if (isCardDueForReview(rec, nowMs)) dueCount += 1;
  }

  const totalCount = cards.length;
  const percent =
    totalCount === 0 ? 0 : Math.round((masteredCount / totalCount) * 100);

  return {
    masteredCount,
    learningCount,
    weakCount,
    dueCount,
    totalCount,
    percent,
  };
}

export function getWeakCardsInPool(
  cards: QaCard[],
  store: TypingProgressStore
): QaCard[] {
  return cards.filter((card) => isCardWeak(store.cardRecords[card.id]));
}

export interface LessonMasteryBar {
  lessonId: string;
  lessonNumber: number;
  lessonTitle: string;
  total: number;
  attemptedCards: number;
  mastered: number;
  learning: number;
  totalAttempts: number;
  cleanAnswers: number;
  /** Per-lesson accuracy rate (0..100) aggregated from individual card records, even from 全範囲 runs */
  accuracyPercent: number | null;
  masteredPercent: number;
  touchedPercent: number;
}

/**
 * Aggregates chronological lesson-by-lesson accuracy and mastery statistics for bar charts.
 * Because outcomes are recorded per cardId, practicing in 全範囲 automatically reflects
 * in each card's respective lesson bar.
 */
export function buildLessonMasteryBars(
  cards: QaCard[],
  store: TypingProgressStore
): LessonMasteryBar[] {
  const byLesson = new Map<
    number,
    {
      lessonId: string;
      title: string;
      total: number;
      attemptedCards: number;
      mastered: number;
      learning: number;
      totalAttempts: number;
      cleanAnswers: number;
    }
  >();

  for (const card of cards) {
    if (card.lessonNumber === null) continue;
    const entry = byLesson.get(card.lessonNumber) ?? {
      lessonId: card.lessonId,
      title: card.lessonTitle ?? `授業${card.lessonNumber}`,
      total: 0,
      attemptedCards: 0,
      mastered: 0,
      learning: 0,
      totalAttempts: 0,
      cleanAnswers: 0,
    };
    entry.total += 1;
    const rec = store.cardRecords[card.id];
    const lvl = getCardMemoryLevel(rec);
    const acc = getCardAccuracyStats(rec);
    if (rec && (acc.attempts > 0 || lvl >= 1 || rec.clears > 0 || rec.skips > 0)) {
      entry.attemptedCards += 1;
    }
    entry.totalAttempts += acc.attempts;
    entry.cleanAnswers += acc.cleanAnswers;

    if (isCardMastered(rec)) {
      entry.mastered += 1;
    } else if (lvl >= 1 || (rec?.clears ?? 0) > 0) {
      entry.learning += 1;
    }
    byLesson.set(card.lessonNumber, entry);
  }

  return Array.from(byLesson.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([lessonNumber, stats]) => {
      const touched = stats.mastered + stats.learning;
      return {
        lessonId: stats.lessonId,
        lessonNumber,
        lessonTitle: stats.title,
        total: stats.total,
        attemptedCards: stats.attemptedCards,
        mastered: stats.mastered,
        learning: stats.learning,
        totalAttempts: stats.totalAttempts,
        cleanAnswers: stats.cleanAnswers,
        accuracyPercent:
          stats.totalAttempts > 0
            ? Math.round((stats.cleanAnswers / stats.totalAttempts) * 100)
            : null,
        masteredPercent:
          stats.total === 0 ? 0 : Math.round((stats.mastered / stats.total) * 100),
        touchedPercent:
          stats.total === 0 ? 0 : Math.round((touched / stats.total) * 100),
      };
    });
}

export interface DailyStudyBar {
  dateKey: string;
  shortLabel: string;
  weekdayLabel: string;
  cleared: number;
  rounds: number;
  isToday: boolean;
  goalReached: boolean;
}

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

/**
 * Builds an ordered N-day daily study history timeline (oldest -> today) for charts.
 */
export function buildDailyStudyHistory(
  store: TypingProgressStore,
  days = 14,
  now: Date = new Date()
): DailyStudyBar[] {
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const todayKey = getTodayDateKey(now);
  const history = store.dailyHistory ?? {};
  const result: DailyStudyBar[] = [];

  for (let offset = safeDays - 1; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const dateKey = getTodayDateKey(d);
    const entry = history[dateKey];
    const isToday = dateKey === todayKey;
    const legacyTodayCleared =
      isToday && store.todayDate === todayKey ? store.todayCleared : 0;
    const cleared = Math.max(entry?.cleared ?? 0, legacyTodayCleared);
    const rounds = entry?.rounds ?? 0;

    result.push({
      dateKey,
      shortLabel: `${d.getMonth() + 1}/${d.getDate()}`,
      weekdayLabel: WEEKDAY_JA[d.getDay()],
      cleared,
      rounds,
      isToday,
      goalReached: cleared >= Math.max(1, store.dailyGoal),
    });
  }

  return result;
}

export interface RecentlyStudiedCard {
  card: QaCard;
  record: CardTypingRecord;
  memoryLevel: CardMemoryLevel;
  attempts: number;
  cleanAnswers: number;
  accuracyPercent: number | null;
  lastPracticedAt: number;
}

/**
 * Returns the most recently practiced cards sorted by lastPracticedAt descending.
 */
export function getRecentlyStudiedCards(
  cards: QaCard[],
  store: TypingProgressStore,
  limit = 15
): RecentlyStudiedCard[] {
  const list: RecentlyStudiedCard[] = [];
  for (const card of cards) {
    const rec = store.cardRecords[card.id];
    if (!rec || !rec.lastPracticedAt) continue;
    const acc = getCardAccuracyStats(rec);
    list.push({
      card,
      record: rec,
      memoryLevel: getCardMemoryLevel(rec),
      attempts: acc.attempts,
      cleanAnswers: acc.cleanAnswers,
      accuracyPercent: acc.accuracyPercent,
      lastPracticedAt: rec.lastPracticedAt,
    });
  }
  list.sort((a, b) => b.lastPracticedAt - a.lastPracticedAt);
  return list.slice(0, Math.max(1, limit));
}

/**
 * Order cards for a round:
 * - 'smart': weak -> spaced-review due -> unpracticed/learning -> mastered
 * - 'shuffle': uniform deterministic shuffle
 * - 'lesson': original chronological lesson order
 */
export function selectCardsForRound(
  cards: QaCard[],
  orderMode: TypingOrderMode,
  store: TypingProgressStore,
  seed: number,
  nowMs: number = Date.now()
): QaCard[] {
  if (orderMode === 'lesson') {
    return [...cards];
  }
  if (orderMode === 'shuffle') {
    return shuffleCards(cards, seed);
  }

  const weak: QaCard[] = [];
  const due: QaCard[] = [];
  const learning: QaCard[] = [];
  const mastered: QaCard[] = [];

  for (const card of cards) {
    const rec = store.cardRecords[card.id];
    if (isCardWeak(rec)) {
      weak.push(card);
    } else if (isCardDueForReview(rec, nowMs)) {
      due.push(card);
    } else if (isCardMastered(rec)) {
      mastered.push(card);
    } else {
      learning.push(card);
    }
  }

  return [
    ...shuffleCards(weak, seed + 1),
    ...shuffleCards(due, seed + 2),
    ...shuffleCards(learning, seed + 3),
    ...shuffleCards(mastered, seed + 4),
  ];
}

export function recordRoundToProgress(
  rawStore: TypingProgressStore,
  params: RecordRoundParams
): RecordRoundSummary {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const synced = syncProgressDate(rawStore, now);
  const today = getTodayDateKey(now);
  const yesterday = getYesterdayDateKey(now);

  const clearedInRound = params.outcomes.filter((o) => !o.skipped).length;
  const nextCardRecords: Record<string, CardTypingRecord> = {
    ...synced.cardRecords,
  };

  let newlyMasteredCount = 0;
  let memoryLevelUps = 0;

  for (const outcome of params.outcomes) {
    const prev = nextCardRecords[outcome.cardId];
    const wasMastered = isCardMastered(prev);
    const prevLevel = getCardMemoryLevel(prev);
    const nextLevel = computeNextMemoryLevel(prevLevel, outcome);

    const memoryMiss = isGenuineMemoryMiss(outcome);
    const prevEase = prev?.easeFactor ?? 2.5;
    const prevInterval = prev?.intervalDays ?? 0;
    const nextIntervalDays = memoryMiss
      ? 0
      : nextLevel >= 2
        ? Math.max(1, prevInterval === 0 ? 1 : Math.round(prevInterval * prevEase))
        : 0;
    const nextReviewAt = memoryMiss
      ? nowMs
      : nextIntervalDays > 0
        ? nowMs + nextIntervalDays * 24 * 60 * 60 * 1000
        : nowMs + REVIEW_INTERVAL_MS[nextLevel];

    const prevAcc = getCardAccuracyStats(prev);
    const isCleanAnswer = !outcome.skipped && !memoryMiss;

    const updated: CardTypingRecord = {
      clears: (prev?.clears ?? 0) + (outcome.skipped ? 0 : 1),
      perfectClears:
        (prev?.perfectClears ?? 0) + (isCleanAnswer ? 1 : 0),
      misses: (prev?.misses ?? 0) + outcome.missCount,
      skips: outcome.skipped
        ? (prev?.skips ?? 0) + 1
        : !memoryMiss
          ? Math.max(0, (prev?.skips ?? 0) - 1)
          : (prev?.skips ?? 0),
      lastPracticedAt: nowMs,
      memoryLevel: nextLevel,
      nextReviewAt,
      srsState: memoryMiss
        ? 'relearning'
        : nextLevel >= 2
          ? 'review'
          : 'learning',
      easeFactor: memoryMiss
        ? Math.max(1.3, Number((prevEase - 0.2).toFixed(2)))
        : prevEase,
      intervalDays: nextIntervalDays,
      learningStep: memoryMiss ? 0 : nextLevel >= 2 ? 1 : 0,
      lapses: (prev?.lapses ?? 0) + (memoryMiss ? 1 : 0),
      attempts: prevAcc.attempts + 1,
      cleanAnswers: prevAcc.cleanAnswers + (isCleanAnswer ? 1 : 0),
    };

    nextCardRecords[outcome.cardId] = updated;
    if (nextLevel > prevLevel) {
      memoryLevelUps += 1;
    }
    if (!wasMastered && isCardMastered(updated)) {
      newlyMasteredCount += 1;
    }
  }

  const prevBestScore =
    params.rule === 'time-60' ? synced.bestTimeAttackScore : synced.bestScore;
  const isNewBestScore = params.score > 0 && params.score > prevBestScore;
  const isNewBestKps =
    clearedInRound > 0 &&
    params.keysPerSec > 0 &&
    Number(params.keysPerSec.toFixed(1)) >
      Number(synced.bestKeysPerSec.toFixed(1));
  const isNewBestCombo =
    params.maxCombo > 0 && params.maxCombo > synced.bestMaxCombo;

  const prevTodayCleared = synced.todayCleared;
  const nextTodayCleared = prevTodayCleared + clearedInRound;
  const goalJustReached =
    prevTodayCleared < synced.dailyGoal && nextTodayCleared >= synced.dailyGoal;

  let nextStreakDays = synced.streakDays;
  let nextLastActiveDate = synced.lastActiveDate;
  if (clearedInRound > 0) {
    if (synced.lastActiveDate === today) {
      nextStreakDays = Math.max(1, synced.streakDays);
    } else if (synced.lastActiveDate === yesterday) {
      nextStreakDays = synced.streakDays + 1;
    } else {
      nextStreakDays = 1;
    }
    nextLastActiveDate = today;
  }

  const nextDailyHistory = incrementDailyHistory(
    synced.dailyHistory,
    today,
    clearedInRound,
    1
  );

  const nextStore: TypingProgressStore = {
    ...synced,
    todayDate: today,
    todayCleared: nextTodayCleared,
    streakDays: nextStreakDays,
    lastActiveDate: nextLastActiveDate,
    totalRounds: synced.totalRounds + 1,
    totalCleared: synced.totalCleared + clearedInRound,
    bestScore:
      params.rule === 'time-60'
        ? synced.bestScore
        : Math.max(synced.bestScore, params.score),
    bestTimeAttackScore:
      params.rule === 'time-60'
        ? Math.max(synced.bestTimeAttackScore, params.score)
        : synced.bestTimeAttackScore,
    bestKeysPerSec: Math.max(synced.bestKeysPerSec, params.keysPerSec),
    bestMaxCombo: Math.max(synced.bestMaxCombo, params.maxCombo),
    cardRecords: nextCardRecords,
    dailyHistory: nextDailyHistory,
  };

  return {
    nextStore,
    isNewBestScore,
    isNewBestKps,
    isNewBestCombo,
    newlyMasteredCount,
    memoryLevelUps,
    previousBestScore: prevBestScore,
    goalJustReached,
  };
}

/**
 * Immediately persist a single card outcome (clear or skip) as soon as the user finishes
 * the card, so quitting mid-round or refreshing the browser never loses progress.
 */
export function recordCardOutcomeToProgress(
  rawStore: TypingProgressStore,
  outcome: CardRoundResult,
  now: Date = new Date()
): RecordCardOutcomeResult {
  const nowMs = now.getTime();
  const synced = syncProgressDate(rawStore, now);
  const today = getTodayDateKey(now);
  const yesterday = getYesterdayDateKey(now);

  const prev = synced.cardRecords[outcome.cardId];
  const wasMastered = isCardMastered(prev);
  const prevLevel = getCardMemoryLevel(prev);
  const nextLevel = computeNextMemoryLevel(prevLevel, outcome);

  const memoryMiss = isGenuineMemoryMiss(outcome);
  const prevEase = prev?.easeFactor ?? 2.5;
  const prevInterval = prev?.intervalDays ?? 0;
  const nextIntervalDays = memoryMiss
    ? 0
    : nextLevel >= 2
      ? Math.max(1, prevInterval === 0 ? 1 : Math.round(prevInterval * prevEase))
      : 0;
  const nextReviewAt = memoryMiss
    ? nowMs
    : nextIntervalDays > 0
      ? nowMs + nextIntervalDays * 24 * 60 * 60 * 1000
      : nowMs + REVIEW_INTERVAL_MS[nextLevel];

  const prevAcc = getCardAccuracyStats(prev);
  const isCleanAnswer = !outcome.skipped && !memoryMiss;

  const updated: CardTypingRecord = {
    clears: (prev?.clears ?? 0) + (outcome.skipped ? 0 : 1),
    perfectClears:
      (prev?.perfectClears ?? 0) + (isCleanAnswer ? 1 : 0),
    misses: (prev?.misses ?? 0) + outcome.missCount,
    skips: outcome.skipped
      ? (prev?.skips ?? 0) + 1
      : !memoryMiss
        ? Math.max(0, (prev?.skips ?? 0) - 1)
        : (prev?.skips ?? 0),
    lastPracticedAt: nowMs,
    memoryLevel: nextLevel,
    nextReviewAt,
    srsState: memoryMiss
      ? 'relearning'
      : nextLevel >= 2
        ? 'review'
        : 'learning',
    easeFactor: memoryMiss
      ? Math.max(1.3, Number((prevEase - 0.2).toFixed(2)))
      : prevEase,
    intervalDays: nextIntervalDays,
    learningStep: memoryMiss ? 0 : nextLevel >= 2 ? 1 : 0,
    lapses: (prev?.lapses ?? 0) + (memoryMiss ? 1 : 0),
    attempts: prevAcc.attempts + 1,
    cleanAnswers: prevAcc.cleanAnswers + (isCleanAnswer ? 1 : 0),
  };

  const clearedDelta = outcome.skipped ? 0 : 1;
  const prevTodayCleared = synced.todayCleared;
  const nextTodayCleared = prevTodayCleared + clearedDelta;
  const goalJustReached =
    clearedDelta > 0 &&
    prevTodayCleared < synced.dailyGoal &&
    nextTodayCleared >= synced.dailyGoal;

  let nextStreakDays = synced.streakDays;
  let nextLastActiveDate = synced.lastActiveDate;
  if (clearedDelta > 0) {
    if (synced.lastActiveDate === today) {
      nextStreakDays = Math.max(1, synced.streakDays);
    } else if (synced.lastActiveDate === yesterday) {
      nextStreakDays = synced.streakDays + 1;
    } else {
      nextStreakDays = 1;
    }
    nextLastActiveDate = today;
  }

  const nextDailyHistory = incrementDailyHistory(
    synced.dailyHistory,
    today,
    clearedDelta,
    0
  );

  const nextStore: TypingProgressStore = {
    ...synced,
    todayDate: today,
    todayCleared: nextTodayCleared,
    streakDays: nextStreakDays,
    lastActiveDate: nextLastActiveDate,
    totalCleared: synced.totalCleared + clearedDelta,
    cardRecords: {
      ...synced.cardRecords,
      [outcome.cardId]: updated,
    },
    dailyHistory: nextDailyHistory,
  };

  return {
    nextStore,
    prevLevel,
    nextLevel,
    newlyMastered: !wasMastered && isCardMastered(updated),
    goalJustReached,
  };
}

/**
 * Record round-level telemetry (totalRounds, personal bests) at the end of a round
 * whose individual card outcomes were already auto-saved in real time.
 */
export function recordRoundStatsToProgress(
  rawStore: TypingProgressStore,
  params: {
    rule: TypingGameRule;
    score: number;
    keysPerSec: number;
    maxCombo: number;
    clearedInRound: number;
    newlyMasteredCount: number;
    memoryLevelUps: number;
    goalJustReached: boolean;
    rank?: TypingRank;
    accuracyPct?: number;
    totalAttempted?: number;
    rangeSummary?: string;
    subjectId?: string;
    subjectName?: string;
    now?: Date;
  }
): RecordRoundSummary {
  const now = params.now ?? new Date();
  const synced = syncProgressDate(rawStore, now);
  const prevBestScore =
    params.rule === 'time-60' ? synced.bestTimeAttackScore : synced.bestScore;
  const isNewBestScore = params.score > 0 && params.score > prevBestScore;
  const isNewBestKps =
    params.clearedInRound > 0 &&
    params.keysPerSec > 0 &&
    Number(params.keysPerSec.toFixed(1)) >
      Number(synced.bestKeysPerSec.toFixed(1));
  const isNewBestCombo =
    params.maxCombo > 0 && params.maxCombo > synced.bestMaxCombo;

  const existingRuns = Array.isArray(synced.recentRuns) ? synced.recentRuns : [];
  const nextRuns: TypingRunRecord[] =
    params.clearedInRound > 0 || params.score > 0
      ? [
          {
            id: `${now.getTime()}-${synced.totalRounds + 1}`,
            playedAt: now.getTime(),
            rule: params.rule,
            rangeSummary: params.rangeSummary ?? '全範囲',
            subjectId: params.subjectId,
            subjectName: params.subjectName,
            score: params.score,
            rank:
              params.rank ??
              evaluateTypingRank({
                clearedCount: params.clearedInRound,
                totalAttempted: Math.max(1, params.totalAttempted ?? params.clearedInRound),
                accuracyPct: params.accuracyPct ?? 100,
                keysPerSec: params.keysPerSec,
                perfectCount: 0,
                rule: params.rule,
              }),
            clearedCount: params.clearedInRound,
            totalAttempted: Math.max(
              params.clearedInRound,
              params.totalAttempted ?? params.clearedInRound
            ),
            accuracyPct: params.accuracyPct ?? 100,
            keysPerSec: Number(params.keysPerSec.toFixed(1)),
            maxCombo: params.maxCombo,
          },
          ...existingRuns,
        ].slice(0, 50)
      : existingRuns;

  const today = getTodayDateKey(now);
  const nextDailyHistory = incrementDailyHistory(synced.dailyHistory, today, 0, 1);

  const nextStore: TypingProgressStore = {
    ...synced,
    totalRounds: synced.totalRounds + 1,
    bestScore:
      params.rule === 'time-60'
        ? synced.bestScore
        : Math.max(synced.bestScore, params.score),
    bestTimeAttackScore:
      params.rule === 'time-60'
        ? Math.max(synced.bestTimeAttackScore, params.score)
        : synced.bestTimeAttackScore,
    bestKeysPerSec: Math.max(synced.bestKeysPerSec, params.keysPerSec),
    bestMaxCombo: Math.max(synced.bestMaxCombo, params.maxCombo),
    recentRuns: nextRuns,
    dailyHistory: nextDailyHistory,
  };

  return {
    nextStore,
    isNewBestScore,
    isNewBestKps,
    isNewBestCombo,
    newlyMasteredCount: params.newlyMasteredCount,
    memoryLevelUps: params.memoryLevelUps,
    previousBestScore: prevBestScore,
    goalJustReached: params.goalJustReached,
  };
}

export function loadTypingProgress(now: Date = new Date()): TypingProgressStore {
  const fallback = createDefaultTypingProgress(now);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(TYPING_PROGRESS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const merged: TypingProgressStore = {
      ...fallback,
      ...parsed,
      cardRecords:
        parsed.cardRecords && typeof parsed.cardRecords === 'object'
          ? parsed.cardRecords
          : {},
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns : [],
      dailyHistory:
        parsed.dailyHistory && typeof parsed.dailyHistory === 'object'
          ? parsed.dailyHistory
          : {},
    };
    return syncProgressDate(merged, now);
  } catch {
    return fallback;
  }
}

export function saveTypingProgress(store: TypingProgressStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      TYPING_PROGRESS_STORAGE_KEY,
      JSON.stringify(store)
    );
  } catch {
    // Ignore storage quota errors
  }
}
