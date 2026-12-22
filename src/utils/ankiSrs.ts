import type { QaCard } from '../types/qa';
import {
  getCardAccuracyStats,
  getCardMemoryLevel,
  getTodayDateKey,
  getYesterdayDateKey,
  incrementDailyHistory,
  syncProgressDate,
  type CardMemoryLevel,
  type CardTypingRecord,
  type TypingProgressStore,
} from './typingProgress';

export type AnkiRating = 'again' | 'hard' | 'good' | 'easy';
export type AnkiCardState = 'new' | 'learning' | 'review' | 'relearning';

/**
 * 1–2 single-key typos without hints are forgiven as minor slips,
 * NOT counted as memory misses. 3+ mistypes, hint usage, or skipping
 * indicates the user hasn't memorized the term yet and enrolls it in Anki review.
 */
export const MEMORY_MISS_KEYSTROKE_THRESHOLD = 3;

export const DEFAULT_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;
export const MAX_EASE_FACTOR = 3.0;

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MemoryMissCheckInput {
  skipped: boolean;
  hintUsed: boolean;
  missCount: number;
  hadMiss?: boolean;
}

/**
 * Returns true only when the user genuinely failed recall (skipped, used a hint,
 * or mistyped >= 3 times). 1–2 typos without hints are forgiven!
 */
export function isCardMemoryMiss(input: MemoryMissCheckInput): boolean {
  if (input.skipped || input.hintUsed) return true;
  if (typeof input.missCount === 'number') {
    return input.missCount >= MEMORY_MISS_KEYSTROKE_THRESHOLD;
  }
  return false;
}

export function getCardSrsState(record?: CardTypingRecord): AnkiCardState {
  if (!record) return 'new';
  if (
    record.srsState === 'new' ||
    record.srsState === 'learning' ||
    record.srsState === 'review' ||
    record.srsState === 'relearning'
  ) {
    return record.srsState;
  }
  const lvl = getCardMemoryLevel(record);
  if ((record.lapses ?? 0) > 0 || record.skips > 0) return 'relearning';
  if (lvl >= 2) return 'review';
  if (lvl === 1) return 'learning';
  return 'new';
}

export function getCardEaseFactor(record?: CardTypingRecord): number {
  const ef = record?.easeFactor;
  if (typeof ef === 'number' && Number.isFinite(ef)) {
    return Math.max(MIN_EASE_FACTOR, Math.min(MAX_EASE_FACTOR, ef));
  }
  return DEFAULT_EASE_FACTOR;
}

export function getCardIntervalDays(record?: CardTypingRecord): number {
  if (
    typeof record?.intervalDays === 'number' &&
    Number.isFinite(record.intervalDays) &&
    record.intervalDays >= 0
  ) {
    return record.intervalDays;
  }
  const lvl = getCardMemoryLevel(record);
  if (lvl >= 4) return 7;
  if (lvl === 3) return 3;
  if (lvl === 2) return 1;
  return 0;
}

export interface AnkiSchedulePreview {
  rating: AnkiRating;
  nextState: AnkiCardState;
  nextEaseFactor: number;
  nextIntervalDays: number;
  nextLearningStep: number;
  nextReviewDelayMs: number;
  nextMemoryLevel: CardMemoryLevel;
  requeueInSession: boolean;
  intervalLabel: string;
}

export function formatSrsInterval(delayMs: number): string {
  if (delayMs <= 0) return 'いま復習';
  const minutes = Math.round(delayMs / MINUTE_MS);
  if (minutes < 60) {
    return `${Math.max(1, minutes)}分後`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}時間後`;
  }
  const days = Math.round(delayMs / DAY_MS);
  if (days < 14) {
    return `${Math.max(1, days)}日後`;
  }
  if (days < 60) {
    return `${Math.round(days / 7)}週間後`;
  }
  return `${Math.round(days / 30)}ヶ月後`;
}

export function previewAnkiRating(
  record: CardTypingRecord | undefined,
  rating: AnkiRating
): AnkiSchedulePreview {
  const curState = getCardSrsState(record);
  const curEase = getCardEaseFactor(record);
  const curInterval = getCardIntervalDays(record);
  const curStep = record?.learningStep ?? 0;
  const curMem = getCardMemoryLevel(record);

  if (rating === 'again') {
    const nextEase = Math.max(
      MIN_EASE_FACTOR,
      Number((curEase - 0.2).toFixed(2))
    );
    const delayMs = 1 * MINUTE_MS;
    return {
      rating,
      nextState: 'relearning',
      nextEaseFactor: nextEase,
      nextIntervalDays: 0,
      nextLearningStep: 0,
      nextReviewDelayMs: delayMs,
      nextMemoryLevel: Math.max(0, Math.min(1, curMem - 1)) as CardMemoryLevel,
      requeueInSession: true,
      intervalLabel: formatSrsInterval(delayMs),
    };
  }

  const isInLearningFlow =
    curState === 'new' || curState === 'learning' || curState === 'relearning';

  if (isInLearningFlow) {
    if (rating === 'hard') {
      const nextEase = Math.max(
        MIN_EASE_FACTOR,
        Number((curEase - 0.15).toFixed(2))
      );
      const delayMs = 10 * MINUTE_MS;
      return {
        rating,
        nextState: curState === 'relearning' ? 'relearning' : 'learning',
        nextEaseFactor: nextEase,
        nextIntervalDays: 0,
        nextLearningStep: 0,
        nextReviewDelayMs: delayMs,
        nextMemoryLevel: Math.max(1, curMem) as CardMemoryLevel,
        requeueInSession: false,
        intervalLabel: formatSrsInterval(delayMs),
      };
    }
    if (rating === 'good') {
      if (curStep === 0) {
        // First successful recall -> consolidate with 10-min step (or graduate to 1 day cleanly)
        const delayMs = 1 * DAY_MS;
        return {
          rating,
          nextState: 'review',
          nextEaseFactor: curEase,
          nextIntervalDays: 1,
          nextLearningStep: 1,
          nextReviewDelayMs: delayMs,
          nextMemoryLevel: Math.max(2, curMem) as CardMemoryLevel,
          requeueInSession: false,
          intervalLabel: formatSrsInterval(delayMs),
        };
      }
      const nextDays = Math.max(2, Math.round(Math.max(1, curInterval) * curEase));
      const delayMs = nextDays * DAY_MS;
      return {
        rating,
        nextState: 'review',
        nextEaseFactor: curEase,
        nextIntervalDays: nextDays,
        nextLearningStep: 1,
        nextReviewDelayMs: delayMs,
        nextMemoryLevel: Math.min(4, Math.max(2, curMem + 1)) as CardMemoryLevel,
        requeueInSession: false,
        intervalLabel: formatSrsInterval(delayMs),
      };
    }
    // 'easy'
    const nextEase = Math.min(
      MAX_EASE_FACTOR,
      Number((curEase + 0.15).toFixed(2))
    );
    const nextDays = 4;
    const delayMs = nextDays * DAY_MS;
    return {
      rating,
      nextState: 'review',
      nextEaseFactor: nextEase,
      nextIntervalDays: nextDays,
      nextLearningStep: 1,
      nextReviewDelayMs: delayMs,
      nextMemoryLevel: Math.min(4, Math.max(3, curMem + 1)) as CardMemoryLevel,
      requeueInSession: false,
      intervalLabel: formatSrsInterval(delayMs),
    };
  }

  // Review state (graduated card)
  const baseDays = Math.max(1, curInterval);
  if (rating === 'hard') {
    const nextEase = Math.max(
      MIN_EASE_FACTOR,
      Number((curEase - 0.15).toFixed(2))
    );
    const nextDays = Math.max(1, Math.round(baseDays * 1.2));
    const delayMs = nextDays * DAY_MS;
    return {
      rating,
      nextState: 'review',
      nextEaseFactor: nextEase,
      nextIntervalDays: nextDays,
      nextLearningStep: 1,
      nextReviewDelayMs: delayMs,
      nextMemoryLevel: Math.max(2, curMem) as CardMemoryLevel,
      requeueInSession: false,
      intervalLabel: formatSrsInterval(delayMs),
    };
  }

  if (rating === 'good') {
    const nextDays = Math.max(baseDays + 1, Math.round(baseDays * curEase));
    const delayMs = nextDays * DAY_MS;
    const nextMem: CardMemoryLevel =
      nextDays >= 14 ? 4 : nextDays >= 3 ? Math.max(3, curMem) as CardMemoryLevel : Math.max(2, curMem) as CardMemoryLevel;
    return {
      rating,
      nextState: 'review',
      nextEaseFactor: curEase,
      nextIntervalDays: nextDays,
      nextLearningStep: 1,
      nextReviewDelayMs: delayMs,
      nextMemoryLevel: nextMem,
      requeueInSession: false,
      intervalLabel: formatSrsInterval(delayMs),
    };
  }

  // 'easy' in review state
  const nextEase = Math.min(
    MAX_EASE_FACTOR,
    Number((curEase + 0.15).toFixed(2))
  );
  const nextDays = Math.max(baseDays + 3, Math.round(baseDays * curEase * 1.3));
  const delayMs = nextDays * DAY_MS;
  return {
    rating,
    nextState: 'review',
    nextEaseFactor: nextEase,
    nextIntervalDays: nextDays,
    nextLearningStep: 1,
    nextReviewDelayMs: delayMs,
    nextMemoryLevel: 4,
    requeueInSession: false,
    intervalLabel: formatSrsInterval(delayMs),
  };
}

export function previewAllAnkiRatings(
  record: CardTypingRecord | undefined
): Record<AnkiRating, AnkiSchedulePreview> {
  return {
    again: previewAnkiRating(record, 'again'),
    hard: previewAnkiRating(record, 'hard'),
    good: previewAnkiRating(record, 'good'),
    easy: previewAnkiRating(record, 'easy'),
  };
}

/**
 * Applies an Anki SRS rating to a card inside TypingProgressStore.
 */
export function applyAnkiRatingToProgress(
  store: TypingProgressStore,
  cardId: string,
  rating: AnkiRating,
  now: Date = new Date()
): { nextStore: TypingProgressStore; preview: AnkiSchedulePreview } {
  const nowMs = now.getTime();
  const synced = syncProgressDate(store, now);
  const today = getTodayDateKey(now);
  const yesterday = getYesterdayDateKey(now);
  const prev = synced.cardRecords[cardId];
  const prevAcc = getCardAccuracyStats(prev);
  const preview = previewAnkiRating(prev, rating);

  const isRecallSuccess = rating !== 'again';
  const isCleanAnswer = rating === 'good' || rating === 'easy';
  const nextRecord: CardTypingRecord = {
    clears: (prev?.clears ?? 0) + (isRecallSuccess ? 1 : 0),
    perfectClears:
      (prev?.perfectClears ?? 0) + (isCleanAnswer ? 1 : 0),
    misses: prev?.misses ?? 0,
    skips:
      preview.nextState === 'review'
        ? 0
        : isRecallSuccess
          ? Math.max(0, (prev?.skips ?? 0) - 1)
          : (prev?.skips ?? 0) + 1,
    lastPracticedAt: nowMs,
    memoryLevel: preview.nextMemoryLevel,
    nextReviewAt: nowMs + preview.nextReviewDelayMs,
    srsState: preview.nextState,
    easeFactor: preview.nextEaseFactor,
    intervalDays: preview.nextIntervalDays,
    learningStep: preview.nextLearningStep,
    lapses: (prev?.lapses ?? 0) + (rating === 'again' ? 1 : 0),
    attempts: prevAcc.attempts + 1,
    cleanAnswers: prevAcc.cleanAnswers + (isCleanAnswer ? 1 : 0),
  };

  const clearedDelta = isRecallSuccess ? 1 : 0;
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

  return {
    preview,
    nextStore: {
      ...synced,
      todayDate: today,
      todayCleared: synced.todayCleared + clearedDelta,
      streakDays: nextStreakDays,
      lastActiveDate: nextLastActiveDate,
      totalCleared: synced.totalCleared + clearedDelta,
      cardRecords: {
        ...synced.cardRecords,
        [cardId]: nextRecord,
      },
      dailyHistory: incrementDailyHistory(
        synced.dailyHistory,
        today,
        clearedDelta,
        0
      ),
    },
  };
}

/**
 * Manually enrolls a card into the Anki Review Deck so it appears immediately
 * in the Review queue without erasing historical clears or best scores.
 */
export function enrollCardInReviewDeck(
  store: TypingProgressStore,
  cardId: string,
  now: Date = new Date()
): TypingProgressStore {
  const nowMs = now.getTime();
  const synced = syncProgressDate(store, now);
  const prev = synced.cardRecords[cardId];
  const prevAcc = getCardAccuracyStats(prev);
  const prevEase = getCardEaseFactor(prev);
  const prevMem = getCardMemoryLevel(prev);

  const nextRecord: CardTypingRecord = {
    clears: prev?.clears ?? 0,
    perfectClears: prev?.perfectClears ?? 0,
    misses: prev?.misses ?? 0,
    skips: prev?.skips ?? 0,
    lastPracticedAt: prev?.lastPracticedAt ?? nowMs,
    memoryLevel: Math.min(1, prevMem) as CardMemoryLevel,
    nextReviewAt: nowMs,
    srsState: 'relearning',
    easeFactor: prevEase,
    intervalDays: 0,
    learningStep: 0,
    lapses: Math.max(1, prev?.lapses ?? 0),
    attempts: prevAcc.attempts,
    cleanAnswers: prevAcc.cleanAnswers,
  };

  return {
    ...synced,
    cardRecords: {
      ...synced.cardRecords,
      [cardId]: nextRecord,
    },
  };
}

export interface AnkiReviewEntry {
  card: QaCard;
  record: CardTypingRecord;
  state: AnkiCardState;
  isDue: boolean;
  isUnmemorized: boolean;
  lapses: number;
  intervalDays: number;
  nextReviewAt: number;
  statusLabel: string;
}

export interface AnkiReviewBuckets {
  /** Cards needing review right now (relearning/lapsed + due scheduled reviews), sorted by urgency */
  dueNow: AnkiReviewEntry[];
  /** All cards that are not yet firmly memorized (relearning, learning, or lapsed), for batch review */
  unmemorized: AnkiReviewEntry[];
  /** Cards scheduled in the future (already graduated and waiting for next Anki interval) */
  scheduledUpcoming: AnkiReviewEntry[];
  /** Cards that have been practiced at least once */
  practicedCount: number;
}

export function formatNextReviewStatus(
  record: CardTypingRecord,
  nowMs: number = Date.now()
): string {
  const state = getCardSrsState(record);
  const nextAt = record.nextReviewAt ?? 0;
  if (state === 'relearning' || nextAt <= nowMs) {
    return 'いま復習';
  }
  return `あと${formatSrsInterval(nextAt - nowMs).replace(/後$/, '')}`;
}

export function getAnkiReviewBuckets(
  cards: QaCard[],
  store: TypingProgressStore,
  nowMs: number = Date.now()
): AnkiReviewBuckets {
  const dueNow: AnkiReviewEntry[] = [];
  const unmemorized: AnkiReviewEntry[] = [];
  const scheduledUpcoming: AnkiReviewEntry[] = [];
  let practicedCount = 0;

  for (const card of cards) {
    const record = store.cardRecords[card.id];
    if (!record) continue;
    practicedCount += 1;

    const state = getCardSrsState(record);
    const lapses = record.lapses ?? (record.skips > 0 ? record.skips : 0);
    const nextReviewAt = record.nextReviewAt ?? 0;
    const intervalDays = getCardIntervalDays(record);
    const memLvl = getCardMemoryLevel(record);

    const isUnmemorized =
      state !== 'review' &&
      (state === 'relearning' || record.skips > 0 || lapses > 0);

    const isDue =
      state === 'relearning' ||
      (nextReviewAt > 0 && nextReviewAt <= nowMs) ||
      (isUnmemorized && nextReviewAt <= nowMs);

    const entry: AnkiReviewEntry = {
      card,
      record,
      state,
      isDue,
      isUnmemorized,
      lapses,
      intervalDays,
      nextReviewAt,
      statusLabel: formatNextReviewStatus(record, nowMs),
    };

    if (isDue) {
      dueNow.push(entry);
    } else if (state === 'review') {
      scheduledUpcoming.push(entry);
    }

    if (isUnmemorized) {
      unmemorized.push(entry);
    }
  }

  // Sort dueNow: relearning first (highest lapses first), then earliest due timestamp
  dueNow.sort((a, b) => {
    const aPriority = a.state === 'relearning' ? 0 : a.state === 'learning' ? 1 : 2;
    const bPriority = b.state === 'relearning' ? 0 : b.state === 'learning' ? 1 : 2;
    if (aPriority !== bPriority) return aPriority - bPriority;
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    return a.nextReviewAt - b.nextReviewAt;
  });

  // Sort unmemorized: relearning & most lapsed first, then chronological lesson order
  unmemorized.sort((a, b) => {
    const aRe = a.state === 'relearning' ? 0 : 1;
    const bRe = b.state === 'relearning' ? 0 : 1;
    if (aRe !== bRe) return aRe - bRe;
    if (b.lapses !== a.lapses) return b.lapses - a.lapses;
    return a.card.originalIndex - b.card.originalIndex;
  });

  scheduledUpcoming.sort((a, b) => a.nextReviewAt - b.nextReviewAt);

  return {
    dueNow,
    unmemorized,
    scheduledUpcoming,
    practicedCount,
  };
}
