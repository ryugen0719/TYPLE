import test from 'node:test';
import assert from 'node:assert/strict';
import type { QaCard } from '../types/qa';
import {
  MEMORY_MISS_KEYSTROKE_THRESHOLD,
  applyAnkiRatingToProgress,
  formatNextReviewStatus,
  formatSrsInterval,
  getAnkiReviewBuckets,
  isCardMemoryMiss,
  previewAllAnkiRatings,
  previewAnkiRating,
} from './ankiSrs';
import {
  createDefaultTypingProgress,
  recordCardOutcomeToProgress,
} from './typingProgress';

function makeCard(id: string, lessonNumber = 20): QaCard {
  return {
    id,
    originalIndex: lessonNumber,
    question: `問題 ${id}`,
    answer: `答え ${id}`,
    reading: 'こたえ',
    questionType: 'term',
    lessonId: `lesson_${lessonNumber}`,
    lessonNumber,
    lessonTitle: `第${lessonNumber}回`,
    categories: [],
    regions: [],
    importance: '最重要',
    rawTags: [],
  };
}

test('isCardMemoryMiss forgives 1-2 minor typos without hint and flags skip, hint, or 3+ typos', () => {
  assert.equal(MEMORY_MISS_KEYSTROKE_THRESHOLD, 3);
  assert.equal(isCardMemoryMiss({ skipped: false, hintUsed: false, missCount: 0 }), false);
  assert.equal(isCardMemoryMiss({ skipped: false, hintUsed: false, missCount: 1 }), false);
  assert.equal(isCardMemoryMiss({ skipped: false, hintUsed: false, missCount: 2 }), false);
  assert.equal(isCardMemoryMiss({ skipped: false, hintUsed: false, missCount: 3 }), true);
  assert.equal(isCardMemoryMiss({ skipped: false, hintUsed: true, missCount: 0 }), true);
  assert.equal(isCardMemoryMiss({ skipped: true, hintUsed: false, missCount: 0 }), true);
});

test('previewAnkiRating computes SM-2 learning, graduation, lapse, and growing review intervals', () => {
  const now = new Date('2026-11-28T10:00:00Z');
  const store = createDefaultTypingProgress(now);

  // Fresh card previews
  const freshPreviews = previewAllAnkiRatings(undefined);
  assert.equal(freshPreviews.again.intervalLabel, '1分後');
  assert.equal(freshPreviews.hard.intervalLabel, '10分後');
  assert.equal(freshPreviews.good.intervalLabel, '1日後');
  assert.equal(freshPreviews.easy.intervalLabel, '4日後');
  assert.equal(freshPreviews.again.requeueInSession, true);
  assert.equal(freshPreviews.good.requeueInSession, false);

  // Enroll card via genuine memory miss (hint used) -> relearning
  const lapsed = recordCardOutcomeToProgress(
    store,
    { cardId: 'c1', skipped: false, hadMiss: false, hintUsed: true, missCount: 0 },
    now
  ).nextStore;
  assert.equal(lapsed.cardRecords['c1']?.srsState, 'relearning');
  assert.equal(lapsed.cardRecords['c1']?.lapses, 1);

  // Rate 'good' -> graduates to 1-day review
  const afterGood = applyAnkiRatingToProgress(lapsed, 'c1', 'good', now);
  assert.equal(afterGood.preview.nextState, 'review');
  assert.equal(afterGood.preview.nextIntervalDays, 1);
  assert.equal(afterGood.preview.intervalLabel, '1日後');

  // Next review: Again lapses back to relearning (requeueInSession=true), Good grows interval
  const revAgain = previewAnkiRating(afterGood.nextStore.cardRecords['c1'], 'again');
  assert.equal(revAgain.nextState, 'relearning');
  assert.equal(revAgain.requeueInSession, true);
  assert.equal(revAgain.intervalLabel, '1分後');

  const revGood = previewAnkiRating(afterGood.nextStore.cardRecords['c1'], 'good');
  assert.equal(revGood.nextState, 'review');
  assert.ok(revGood.nextIntervalDays >= 2);
});

test('getAnkiReviewBuckets excludes forgiven 1-2 typo answers and enrolls genuine misses', () => {
  const now = new Date('2026-11-28T10:00:00Z');
  const cards = [makeCard('forgiven', 20), makeCard('missed', 20), makeCard('hinted', 21)];
  let store = createDefaultTypingProgress(now);

  // 1 typo without hint -> forgiven! Advances cleanly and does NOT appear in dueNow or unmemorized
  store = recordCardOutcomeToProgress(
    store,
    { cardId: 'forgiven', skipped: false, hadMiss: true, hintUsed: false, missCount: 1 },
    now
  ).nextStore;

  // 3 typos -> genuine memory miss -> immediately dueNow & unmemorized (relearning)
  store = recordCardOutcomeToProgress(
    store,
    { cardId: 'missed', skipped: false, hadMiss: true, hintUsed: false, missCount: 3 },
    now
  ).nextStore;

  // Hint used -> genuine memory miss -> immediately dueNow & unmemorized (relearning)
  store = recordCardOutcomeToProgress(
    store,
    { cardId: 'hinted', skipped: false, hadMiss: false, hintUsed: true, missCount: 0 },
    now
  ).nextStore;

  const buckets = getAnkiReviewBuckets(cards, store, now.getTime());
  assert.deepEqual(
    buckets.dueNow.map((e) => e.card.id),
    ['missed', 'hinted']
  );
  assert.equal(
    buckets.unmemorized.some((e) => e.card.id === 'forgiven'),
    false
  );
  assert.deepEqual(
    buckets.unmemorized.map((e) => e.card.id),
    ['missed', 'hinted']
  );

  // After rating 'missed' as Easy (4 days), it leaves dueNow & unmemorized and enters scheduledUpcoming
  const afterEasy = applyAnkiRatingToProgress(store, 'missed', 'easy', now).nextStore;
  const bucketsAfter = getAnkiReviewBuckets(cards, afterEasy, now.getTime());
  assert.deepEqual(
    bucketsAfter.dueNow.map((e) => e.card.id),
    ['hinted']
  );
  assert.equal(bucketsAfter.scheduledUpcoming.length, 1);
  assert.equal(bucketsAfter.scheduledUpcoming[0]?.card.id, 'missed');

  // Rating 'hinted' as Again then Good resets skips to 0 and graduates it out of unmemorized
  const afterAgain = applyAnkiRatingToProgress(afterEasy, 'hinted', 'again', now).nextStore;
  assert.equal(afterAgain.cardRecords['hinted']?.skips, 1);
  const afterGraduated = applyAnkiRatingToProgress(afterAgain, 'hinted', 'good', now).nextStore;
  assert.equal(afterGraduated.cardRecords['hinted']?.srsState, 'review');
  assert.equal(afterGraduated.cardRecords['hinted']?.skips, 0);
  const finalBuckets = getAnkiReviewBuckets(cards, afterGraduated, now.getTime());
  assert.equal(finalBuckets.dueNow.length, 0);
  assert.equal(finalBuckets.unmemorized.length, 0);
});

test('formatSrsInterval and formatNextReviewStatus produce clear Japanese labels', () => {
  const nowMs = Date.UTC(2026, 10, 28, 10, 0, 0);
  assert.equal(formatSrsInterval(60_000), '1分後');
  assert.equal(formatSrsInterval(10 * 60_000), '10分後');
  assert.equal(formatSrsInterval(24 * 60 * 60_000), '1日後');
  assert.equal(formatSrsInterval(21 * 24 * 60 * 60_000), '3週間後');

  const dueRec = {
    clears: 0,
    perfectClears: 0,
    misses: 3,
    skips: 1,
    lastPracticedAt: nowMs - 1000,
    memoryLevel: 0 as const,
    nextReviewAt: nowMs - 1000,
    srsState: 'relearning' as const,
  };
  const futureRec = {
    clears: 2,
    perfectClears: 2,
    misses: 0,
    skips: 0,
    lastPracticedAt: nowMs,
    memoryLevel: 2 as const,
    nextReviewAt: nowMs + 3 * 24 * 60 * 60_000,
    srsState: 'review' as const,
  };

  assert.equal(formatNextReviewStatus(dueRec, nowMs), 'いま復習');
  assert.equal(formatNextReviewStatus(futureRec, nowMs), 'あと3日');
});
