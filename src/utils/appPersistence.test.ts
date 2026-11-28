import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTypingCursorKey,
  createDefaultAppSession,
  createProgressBackupJson,
  parseProgressBackupJson,
  sanitizePersistedSession,
} from './appPersistence';
import {
  createDefaultTypingProgress,
  recordCardOutcomeToProgress,
  recordRoundStatsToProgress,
} from './typingProgress';

test('instant per-card auto-save persists progress immediately without double counting round stats', () => {
  const now = new Date('2026-05-01T10:00:00');
  let store = createDefaultTypingProgress(now);

  const r1 = recordCardOutcomeToProgress(
    store,
    { cardId: 'c1', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    now
  );
  store = r1.nextStore;
  assert.equal(store.todayCleared, 1);
  assert.equal(store.totalCleared, 1);
  assert.equal(store.streakDays, 1);
  assert.equal(store.cardRecords['c1'].memoryLevel, 1);

  const r2 = recordCardOutcomeToProgress(
    store,
    { cardId: 'c1', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    now
  );
  store = r2.nextStore;
  assert.equal(store.todayCleared, 2);
  assert.equal(store.cardRecords['c1'].memoryLevel, 2);
  assert.equal(r2.newlyMastered, true);

  const summary = recordRoundStatsToProgress(store, {
    rule: 'count-10',
    score: 1200,
    keysPerSec: 3.4,
    maxCombo: 18,
    clearedInRound: 2,
    newlyMasteredCount: 1,
    memoryLevelUps: 2,
    goalJustReached: false,
    now,
  });

  // Card totals stay 2 (not doubled to 4!) while round stats update
  assert.equal(summary.nextStore.todayCleared, 2);
  assert.equal(summary.nextStore.totalCleared, 2);
  assert.equal(summary.nextStore.totalRounds, 1);
  assert.equal(summary.nextStore.bestScore, 1200);
  assert.equal(summary.isNewBestScore, true);
});

test('backup export and non-destructive merge preserve higher progress levels', () => {
  const now = new Date('2026-05-02T12:00:00');
  let backupStore = createDefaultTypingProgress(now);
  backupStore = recordCardOutcomeToProgress(
    backupStore,
    { cardId: 'card_a', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    now
  ).nextStore;
  backupStore = recordCardOutcomeToProgress(
    backupStore,
    { cardId: 'card_a', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    now
  ).nextStore;

  const backupSession = {
    ...createDefaultAppSession(),
    appMode: 'typing' as const,
    selectedLessonIds: ['lesson_20', 'lesson_21'],
    typingCursors: {
      [buildTypingCursorKey(['lesson_20', 'lesson_21'], 'all', 'all')]: 10,
    },
  };

  const json = createProgressBackupJson(backupStore, backupSession, now);

  // Current device already mastered a different card 'card_b'
  let localStore = createDefaultTypingProgress(now);
  localStore = recordCardOutcomeToProgress(
    localStore,
    { cardId: 'card_b', skipped: false, hadMiss: false, hintUsed: false, missCount: 0 },
    now
  ).nextStore;

  const restored = parseProgressBackupJson(
    json,
    localStore,
    createDefaultAppSession(),
    now
  );

  assert.equal(restored.restoredCardsCount, 1);
  assert.equal(restored.typingProgress.cardRecords['card_a']?.memoryLevel, 2);
  assert.equal(restored.typingProgress.cardRecords['card_b']?.memoryLevel, 1);
  assert.deepEqual(restored.session.selectedLessonIds, ['lesson_20', 'lesson_21']);
  assert.equal(restored.session.appMode, 'typing');
});

test('sanitizePersistedSession safely ignores malformed fields and defaults to typing mode', () => {
  const s = sanitizePersistedSession({
    appMode: 'invalid',
    selectedLessonIds: ['lesson_20', 123],
    studyCardIndex: -5,
    typingRule: 'count-20',
    typingDifficulty: 'high',
    typingCursors: { all: 12, bad: -1 },
  });
  assert.equal(s.appMode, 'typing');
  assert.deepEqual(s.selectedLessonIds, ['lesson_20']);
  assert.equal(s.studyCardIndex, 0);
  assert.equal(s.typingRule, 'count-20');
  assert.equal(s.typingDifficulty, 'high');
  assert.deepEqual(s.typingCursors, { all: 12 });

  const fallback = sanitizePersistedSession({ typingDifficulty: 'extreme' });
  assert.equal(fallback.typingDifficulty, 'normal');
});

