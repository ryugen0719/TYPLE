import test from 'node:test';
import assert from 'node:assert/strict';
import type { LessonSummary, QaCard } from '../types/qa';
import {
  buildLessonSummaries,
  filterCards,
  formatCardCounter,
  formatSelectedLessonsSummary,
  getNextCardIndex,
  getPrevCardIndex,
  selectLessonRange,
  shuffleCards,
  sortCardsChronologically,
  toggleLessonSelection,
  type MasteryMap,
} from './studyEngine';

const sampleCards: QaCard[] = [
  {
    id: 'c1',
    originalIndex: 0,
    question: '大戦景気とは何か。',
    answer: '第一次世界大戦中の好況',
    reading: 'だいいちじせかいたいせんちゅうのこうきょう',
    questionType: 'term',
    lessonId: 'lesson_27',
    lessonNumber: 27,
    lessonTitle: '第一次世界大戦',
    categories: ['経済'],
    regions: ['日本'],
    importance: '最重要',
    rawTags: [],
  },
  {
    id: 'c2',
    originalIndex: 1,
    question: '民本主義を唱えた人物は？',
    answer: '吉野作造',
    reading: 'よしのさくぞう',
    questionType: 'term',
    lessonId: 'lesson_33',
    lessonNumber: 33,
    lessonTitle: '大正デモクラシーと政党内閣',
    categories: ['思想'],
    regions: ['日本'],
    importance: '最重要',
    rawTags: [],
  },
  {
    id: 'c3',
    originalIndex: 2,
    question: '岩倉使節団の女子留学生は？',
    answer: '津田梅子',
    reading: 'つだうめこ',
    questionType: 'term',
    lessonId: 'lesson_20',
    lessonNumber: 20,
    lessonTitle: '近代的な国際関係と国境・領土の画定',
    categories: ['人物'],
    regions: ['日本'],
    importance: '重要',
    rawTags: [],
  },
];

test('sortCardsChronologically sorts by lessonNumber ascending', () => {
  const sorted = sortCardsChronologically(sampleCards);
  assert.deepEqual(
    sorted.map((c) => c.lessonNumber),
    [20, 27, 33]
  );
});

test('filterCards filters by lesson tags, importance, mastery, and searchQuery', () => {
  const mastery: MasteryMap = { c1: 'mastered', c2: 'review' };

  const onlyReview = filterCards(
    sampleCards,
    { selectedLessonIds: [], importance: 'all', mastery: 'review', searchQuery: '' },
    mastery
  );
  assert.deepEqual(onlyReview.map((c) => c.id), ['c2']);

  const unmastered = filterCards(
    sampleCards,
    { selectedLessonIds: [], importance: 'all', mastery: 'unmastered', searchQuery: '' },
    mastery
  );
  assert.deepEqual(unmastered.map((c) => c.id), ['c2', 'c3']);

  const search = filterCards(
    sampleCards,
    { selectedLessonIds: [], importance: 'all', mastery: 'all', searchQuery: '吉野' },
    mastery
  );
  assert.deepEqual(search.map((c) => c.id), ['c2']);

  const importantOnly = filterCards(
    sampleCards,
    { selectedLessonIds: [], importance: '重要', mastery: 'all', searchQuery: '' },
    mastery
  );
  assert.deepEqual(importantOnly.map((c) => c.id), ['c3']);

  const multiLesson = filterCards(
    sampleCards,
    {
      selectedLessonIds: ['lesson_20', 'lesson_33'],
      importance: 'all',
      mastery: 'all',
      searchQuery: '',
    },
    mastery
  );
  assert.deepEqual(multiLesson.map((c) => c.id), ['c2', 'c3']);
});

test('selectLessonRange, toggleLessonSelection, and formatSelectedLessonsSummary handle lesson tag ranges', () => {
  const lessons: LessonSummary[] = [20, 21, 22, 23, 25].map((n) => ({
    lessonId: `lesson_${n}`,
    lessonNumber: n,
    lessonTitle: `単元${n}`,
    totalCount: 10,
    masteredCount: 0,
    reviewCount: 0,
    topImportantCount: 5,
  }));

  assert.deepEqual(selectLessonRange(lessons, 21, 23), [
    'lesson_21',
    'lesson_22',
    'lesson_23',
  ]);
  // Swapped bounds still work cleanly
  assert.deepEqual(selectLessonRange(lessons, 23, 21), [
    'lesson_21',
    'lesson_22',
    'lesson_23',
  ]);

  assert.deepEqual(toggleLessonSelection([], 'lesson_20'), ['lesson_20']);
  assert.deepEqual(toggleLessonSelection(['lesson_20', 'lesson_21'], 'lesson_20'), [
    'lesson_21',
  ]);

  assert.equal(formatSelectedLessonsSummary([], lessons), '全範囲');
  assert.equal(formatSelectedLessonsSummary(['lesson_20'], lessons), '授業20');
  assert.equal(
    formatSelectedLessonsSummary(['lesson_20', 'lesson_21', 'lesson_22'], lessons),
    '授業20〜22'
  );
  assert.equal(
    formatSelectedLessonsSummary(
      ['lesson_20', 'lesson_21', 'lesson_22', 'lesson_25'],
      lessons
    ),
    '授業20〜22・25'
  );
});

test('buildLessonSummaries aggregates totals and mastery chronologically', () => {
  const mastery: MasteryMap = { c1: 'mastered', c2: 'review' };
  const summaries = buildLessonSummaries(sampleCards, mastery);
  assert.deepEqual(
    summaries.map((s) => s.lessonNumber),
    [20, 27, 33]
  );
  assert.equal(summaries[1].masteredCount, 1);
  assert.equal(summaries[2].reviewCount, 1);
});

test('shuffleCards is deterministic for a given seed and preserves elements', () => {
  const a = shuffleCards([1, 2, 3, 4, 5, 6], 42);
  const b = shuffleCards([1, 2, 3, 4, 5, 6], 42);
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), [1, 2, 3, 4, 5, 6]);
});

test('navigation helpers handle bounds and looping', () => {
  assert.equal(getNextCardIndex(0, 3, false), 1);
  assert.equal(getNextCardIndex(2, 3, false), null);
  assert.equal(getNextCardIndex(2, 3, true), 0);
  assert.equal(getPrevCardIndex(0, 3, false), null);
  assert.equal(getPrevCardIndex(0, 3, true), 2);
  assert.equal(formatCardCounter(4, 290), '005 / 290');
  assert.equal(formatCardCounter(0, 0), '000 / 000');
});
