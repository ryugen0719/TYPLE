import test from 'node:test';
import assert from 'node:assert/strict';
import type { QaCard } from '../types/qa';
import {
  buildLessonMasteryBars,
  calculateCardClearBonus,
  calculateHitPoints,
  computeNextMemoryLevel,
  createDefaultTypingProgress,
  evaluateTypingRank,
  getCardMemoryLevel,
  getComboMultiplier,
  getRangeMasteryStats,
  recordRoundToProgress,
  selectCardsForRound,
  syncProgressDate,
} from './typingProgress';

function makeCard(id: string, lessonNumber: number): QaCard {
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

test('combo multiplier and hit points scale cleanly at thresholds', () => {
  assert.equal(getComboMultiplier(0), 1.0);
  assert.equal(getComboMultiplier(9), 1.0);
  assert.equal(getComboMultiplier(10), 1.2);
  assert.equal(getComboMultiplier(20), 1.5);
  assert.equal(getComboMultiplier(30), 1.8);
  assert.equal(getComboMultiplier(50), 2.0);

  assert.equal(calculateHitPoints(5), 10);
  assert.equal(calculateHitPoints(25), 15);
  assert.equal(calculateCardClearBonus(false, false, 0), 300);
  assert.equal(calculateCardClearBonus(false, false, 20), 450);
  assert.equal(calculateCardClearBonus(false, false, 0, true), 400);
  assert.equal(calculateCardClearBonus(false, false, 20, true), 600);
  assert.equal(calculateCardClearBonus(true, false, 0), 200);
  assert.equal(calculateCardClearBonus(false, true, 0), 40);
  assert.ok(
    calculateCardClearBonus(true, false, 0) >=
      calculateCardClearBonus(false, true, 0) * 5
  );
});

test('evaluateTypingRank assigns S+, S, A, B, and C tiers accurately', () => {
  assert.equal(
    evaluateTypingRank({
      clearedCount: 10,
      totalAttempted: 10,
      accuracyPct: 98,
      keysPerSec: 4.1,
      perfectCount: 9,
      rule: 'count-10',
    }),
    'S+'
  );
  assert.equal(
    evaluateTypingRank({
      clearedCount: 9,
      totalAttempted: 10,
      accuracyPct: 93,
      keysPerSec: 2.7,
      perfectCount: 5,
      rule: 'count-10',
    }),
    'S'
  );
  assert.equal(
    evaluateTypingRank({
      clearedCount: 8,
      totalAttempted: 10,
      accuracyPct: 86,
      keysPerSec: 1.8,
      perfectCount: 4,
      rule: 'count-10',
    }),
    'A'
  );
  assert.equal(
    evaluateTypingRank({
      clearedCount: 15,
      totalAttempted: 15,
      accuracyPct: 96,
      keysPerSec: 4.0,
      perfectCount: 12,
      rule: 'time-60',
    }),
    'S+'
  );
  assert.equal(
    evaluateTypingRank({
      clearedCount: 0,
      totalAttempted: 5,
      accuracyPct: 50,
      keysPerSec: 0,
      perfectCount: 0,
      rule: 'count-10',
    }),
    'C'
  );
});

test('computeNextMemoryLevel advances on clean recall or 1-2 minor typos and regresses on 3+ typos/skip/hint', () => {
  assert.equal(
    computeNextMemoryLevel(0, { skipped: false, hadMiss: false, hintUsed: false, missCount: 0 }),
    1
  );
  assert.equal(
    computeNextMemoryLevel(1, { skipped: false, hadMiss: true, hintUsed: false, missCount: 1 }),
    2
  );
  assert.equal(
    computeNextMemoryLevel(1, { skipped: false, hadMiss: true, hintUsed: false, missCount: 2 }),
    2
  );
  assert.equal(
    computeNextMemoryLevel(2, { skipped: false, hadMiss: true, hintUsed: false, missCount: 3 }),
    1
  );
  assert.equal(
    computeNextMemoryLevel(4, { skipped: false, hadMiss: false, hintUsed: false, missCount: 0 }),
    4
  );
  assert.equal(
    computeNextMemoryLevel(3, { skipped: false, hadMiss: false, hintUsed: true, missCount: 0 }),
    2
  );
  assert.equal(
    computeNextMemoryLevel(2, { skipped: true, hadMiss: false, hintUsed: false, missCount: 0 }),
    1
  );
});

test('recordRoundToProgress tracks streaks, personal bests, memory level ups, and mastery', () => {
  const day1 = new Date(2026, 10, 26, 10, 0, 0);
  const initial = createDefaultTypingProgress(day1);

  const r1 = recordRoundToProgress(initial, {
    rule: 'count-10',
    score: 1200,
    keysPerSec: 3.4,
    maxCombo: 22,
    outcomes: [
      { cardId: 'c1', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
      { cardId: 'c2', skipped: true, hadMiss: true, hintUsed: false, missCount: 3 },
    ],
    now: day1,
  });

  assert.equal(r1.isNewBestScore, true);
  assert.equal(r1.isNewBestCombo, true);
  assert.equal(r1.memoryLevelUps, 1);
  assert.equal(getCardMemoryLevel(r1.nextStore.cardRecords.c1), 1);
  assert.equal(r1.newlyMasteredCount, 0); // Level 2 is mastered
  assert.equal(r1.nextStore.streakDays, 1);
  assert.equal(r1.nextStore.todayCleared, 1);

  // Second consecutive day: c1 reaches level 2 (mastered!), c2 climbs to level 1
  const day2 = new Date(2026, 10, 27, 9, 0, 0);
  const r2 = recordRoundToProgress(r1.nextStore, {
    rule: 'count-10',
    score: 1500,
    keysPerSec: 3.9,
    maxCombo: 28,
    outcomes: [
      { cardId: 'c1', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
      { cardId: 'c2', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    ],
    now: day2,
  });

  assert.equal(r2.nextStore.streakDays, 2);
  assert.equal(r2.nextStore.todayCleared, 2);
  assert.equal(r2.isNewBestScore, true);
  assert.equal(r2.memoryLevelUps, 2);
  assert.equal(r2.newlyMasteredCount, 1);
  assert.equal(getCardMemoryLevel(r2.nextStore.cardRecords.c1), 2);

  // Skipping a full day resets streak cleanly on syncProgressDate
  const day4 = new Date(2026, 10, 29, 9, 0, 0);
  const synced = syncProgressDate(r2.nextStore, day4);
  assert.equal(synced.streakDays, 0);
  assert.equal(synced.todayCleared, 0);
});

test('selectCardsForRound smart mode prioritizes weak -> due -> unpracticed -> mastered', () => {
  const cards = [
    makeCard('mastered', 20),
    makeCard('due', 21),
    makeCard('fresh', 22),
    makeCard('weak', 23),
  ];
  const day1 = new Date(2026, 10, 25, 10, 0, 0);
  const day2 = new Date(2026, 10, 27, 10, 0, 0);
  let store = createDefaultTypingProgress(day1);

  // Make 'due' reach level 1 on day1 (10m interval -> definitely due on day2)
  // Make 'mastered' reach level 3 on day2 (3d interval -> not due yet on day2)
  store = recordRoundToProgress(store, {
    rule: 'count-10',
    score: 500,
    keysPerSec: 2.5,
    maxCombo: 10,
    outcomes: [
      { cardId: 'due', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
      { cardId: 'mastered', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
      { cardId: 'weak', skipped: true, hadMiss: true, hintUsed: false, missCount: 2 },
    ],
    now: day1,
  }).nextStore;

  store = recordRoundToProgress(store, {
    rule: 'count-10',
    score: 700,
    keysPerSec: 3.0,
    maxCombo: 15,
    outcomes: [
      { cardId: 'mastered', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    ],
    now: day2,
  }).nextStore;

  const stats = getRangeMasteryStats(cards, store, day2.getTime());
  assert.equal(stats.masteredCount, 1);
  assert.equal(stats.weakCount, 1);
  // Both 'weak' (relearning) and 'due' (interval elapsed) are due for review on day2
  assert.equal(stats.dueCount, 2);

  const ordered = selectCardsForRound(cards, 'smart', store, 42, day2.getTime());
  assert.deepEqual(
    ordered.map((c) => c.id),
    ['weak', 'due', 'fresh', 'mastered']
  );
});

test('buildLessonMasteryBars aggregates chronological lesson bar data accurately', () => {
  const cards = [
    makeCard('l21-a', 21),
    makeCard('l20-a', 20),
    makeCard('l20-b', 20),
  ];
  const now = new Date(2026, 10, 27, 10, 0, 0);
  let store = createDefaultTypingProgress(now);
  // Master l20-a (2 clean clears), touch l20-b (1 clean clear)
  store = recordRoundToProgress(store, {
    rule: 'count-10',
    score: 300,
    keysPerSec: 3.0,
    maxCombo: 10,
    outcomes: [
      { cardId: 'l20-a', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
      { cardId: 'l20-b', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    ],
    now,
  }).nextStore;
  store = recordRoundToProgress(store, {
    rule: 'count-10',
    score: 400,
    keysPerSec: 3.2,
    maxCombo: 12,
    outcomes: [
      { cardId: 'l20-a', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    ],
    now,
  }).nextStore;

  const bars = buildLessonMasteryBars(cards, store);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].lessonNumber, 20);
  assert.equal(bars[0].total, 2);
  assert.equal(bars[0].mastered, 1);
  assert.equal(bars[0].learning, 1);
  assert.equal(bars[0].masteredPercent, 50);
  assert.equal(bars[0].touchedPercent, 100);
  assert.equal(bars[1].lessonNumber, 21);
  assert.equal(bars[1].touchedPercent, 0);
});
