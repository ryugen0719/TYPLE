import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateReviewFlightPoint,
  interpolateCountUp,
  easeOutExpo,
  easeInOutCubic,
} from './reviewFlight';
import { enrollCardInReviewDeck, getAnkiReviewBuckets } from './ankiSrs';
import { createDefaultTypingProgress } from './typingProgress';
import type { QaCard } from '../types/qa';

test('evaluateReviewFlightPoint starts at origin, arcs upward at midpoint, and lands at target', () => {
  const endpoints = { fromX: 600, fromY: 460, toX: 480, toY: 28 };
  const start = evaluateReviewFlightPoint(endpoints, 0);
  const mid = evaluateReviewFlightPoint(endpoints, 0.5);
  const end = evaluateReviewFlightPoint(endpoints, 1);

  assert.equal(start.x, 600);
  assert.equal(start.y, 460);
  assert.equal(start.scale, 1);
  assert.equal(start.opacity, 1);

  // Midpoint lifts clearly above linear midpoint y (244)
  const linearMidY = (endpoints.fromY + endpoints.toY) / 2;
  assert.ok(mid.y < linearMidY, `expected arc midpoint y ${mid.y} < linear mid ${linearMidY}`);
  assert.ok(mid.opacity === 1);

  assert.equal(Math.round(end.x), 480);
  assert.equal(Math.round(end.y), 28);
  assert.equal(end.opacity, 0);
  assert.ok(end.scale < 0.4);
});

test('interpolateCountUp returns 0 at start, monotonic rise, and exact target at 1', () => {
  assert.equal(interpolateCountUp(1250, 0), 0);
  const quarter = interpolateCountUp(1250, 0.25);
  const half = interpolateCountUp(1250, 0.5);
  assert.ok(quarter > 0 && quarter < half && half < 1250);
  assert.equal(interpolateCountUp(1250, 1), 1250);
  assert.equal(interpolateCountUp(4.73, 1, 1), 4.7);
  assert.equal(interpolateCountUp(0, 0.5), 0);
});

test('easing functions stay bounded within [0, 1]', () => {
  assert.equal(easeOutExpo(-0.2), 0);
  assert.equal(easeOutExpo(1.5), 1);
  assert.equal(easeInOutCubic(-1), 0);
  assert.equal(easeInOutCubic(2), 1);
  assert.ok(easeOutExpo(0.3) > easeInOutCubic(0.3));
});

test('enrollCardInReviewDeck places a card into dueNow review queue while preserving clears', () => {
  const now = new Date('2026-12-22T09:00:00Z');
  const base = createDefaultTypingProgress(now);
  base.cardRecords['card-1'] = {
    clears: 3,
    perfectClears: 2,
    misses: 0,
    skips: 0,
    lastPracticedAt: now.getTime() - 10_000,
    memoryLevel: 3,
    nextReviewAt: now.getTime() + 86_400_000,
    srsState: 'review',
    easeFactor: 2.5,
    intervalDays: 3,
    learningStep: 1,
    lapses: 0,
    attempts: 3,
    cleanAnswers: 3,
  };

  const next = enrollCardInReviewDeck(base, 'card-1', now);
  const rec = next.cardRecords['card-1'];
  assert.equal(rec.srsState, 'relearning');
  assert.equal(rec.clears, 3);
  assert.equal(rec.attempts, 3);
  assert.ok((rec.lapses ?? 0) >= 1);

  const sampleCard: QaCard = {
    id: 'card-1',
    lessonId: 'l1',
    lessonNumber: 1,
    lessonTitle: 'テスト',
    question: '質問',
    answer: '開拓使',
    reading: 'かいたくし',
    questionType: 'term',
    importance: '標準',
    categories: [],
    regions: [],
    rawTags: [],
    originalIndex: 0,
  };
  const buckets = getAnkiReviewBuckets([sampleCard], next, now.getTime());
  assert.equal(buckets.dueNow.length, 1);
  assert.equal(buckets.dueNow[0].card.id, 'card-1');
});
