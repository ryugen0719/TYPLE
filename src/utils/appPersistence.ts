import type {
  AppMode,
  CustomDeckRecord,
  FilterState,
  MaterialSource,
  SubjectScopeState,
  TypingDifficulty,
  TypingQuestionFilter,
} from '../types/qa';
import { DEFAULT_SUBJECT_ID, mergeCustomDecks } from './customDecks';
import {
  createDefaultTypingProgress,
  getCardAccuracyStats,
  getCardMemoryLevel,
  syncProgressDate,
  type CardTypingRecord,
  type DailyStudyEntry,
  type TypingGameRule,
  type TypingOrderMode,
  type TypingProgressStore,
} from './typingProgress';

export const APP_SESSION_STORAGE_KEY = 'typle_app_session_v2';

export interface PersistedAppSession {
  version: 1;
  appMode: AppMode;
  /** Currently active material/deck ID (`${subjectId}/${materialSlug}`) */
  activeSubjectId: string;
  /** Remembers the most recently used material ID for each source ('builtin' | 'custom') */
  lastDeckBySource: Partial<Record<MaterialSource, string>>;
  /** Remembers the most recently used material ID for each 教科 (`subjectId -> deckId`) */
  lastDeckBySubject: Record<string, string>;
  selectedLessonIds: string[];
  importance: FilterState['importance'];
  studyCardIndex: number;
  typingRule: TypingGameRule;
  typingQuestionFilter: TypingQuestionFilter;
  typingOrderMode: TypingOrderMode;
  typingDifficulty: TypingDifficulty;
  typingMemoryRequeue: boolean;
  /** Chronological lesson cursor stored per range+filter key so changing scope preserves position */
  typingCursors: Record<string, number>;
  /** Per-material saved range, importance filter, and lesson cursors */
  subjectScopes: Record<string, SubjectScopeState>;
  updatedAt: number;
}

export interface ProgressBackupBundle {
  app: 'kiku-ichimon-ittou';
  version: 1;
  exportedAt: string;
  typingProgress: TypingProgressStore;
  session: PersistedAppSession;
  customDecks?: CustomDeckRecord[];
}

export function createDefaultAppSession(): PersistedAppSession {
  return {
    version: 1,
    appMode: 'typing',
    activeSubjectId: DEFAULT_SUBJECT_ID,
    lastDeckBySource: {},
    lastDeckBySubject: {},
    selectedLessonIds: [],
    importance: 'all',
    studyCardIndex: 0,
    typingRule: 'count-10',
    typingQuestionFilter: 'all',
    typingOrderMode: 'lesson',
    typingDifficulty: 'normal',
    typingMemoryRequeue: false,
    typingCursors: {},
    subjectScopes: {},
    updatedAt: 0,
  };
}

export function buildTypingCursorKey(
  selectedLessonIds: string[],
  importance: FilterState['importance'],
  questionFilter: TypingQuestionFilter
): string {
  const scope =
    selectedLessonIds.length === 0
      ? 'all'
      : [...selectedLessonIds].sort().join(',');
  return `${scope}|${importance}|${questionFilter}`;
}

function sanitizeCursorsMap(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        result[k] = Math.floor(v);
      }
    }
  }
  return result;
}

export function sanitizePersistedSession(raw: unknown): PersistedAppSession {
  const fallback = createDefaultAppSession();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const appMode: AppMode =
    obj.appMode === 'typing' ||
    obj.appMode === 'review' ||
    obj.appMode === 'progress' ||
    obj.appMode === 'rankings' ||
    obj.appMode === 'materials'
      ? obj.appMode
      : fallback.appMode;

  const activeSubjectId =
    typeof obj.activeSubjectId === 'string' && obj.activeSubjectId.trim()
      ? obj.activeSubjectId.trim()
      : DEFAULT_SUBJECT_ID;

  const selectedLessonIds = Array.isArray(obj.selectedLessonIds)
    ? obj.selectedLessonIds.filter((id): id is string => typeof id === 'string')
    : fallback.selectedLessonIds;

  const importance: FilterState['importance'] =
    obj.importance === '最重要' || obj.importance === '重要' || obj.importance === 'all'
      ? obj.importance
      : fallback.importance;

  const studyCardIndex =
    typeof obj.studyCardIndex === 'number' &&
    Number.isFinite(obj.studyCardIndex) &&
    obj.studyCardIndex >= 0
      ? Math.floor(obj.studyCardIndex)
      : 0;

  const typingRule: TypingGameRule =
    obj.typingRule === 'count-10' ||
    obj.typingRule === 'count-20' ||
    obj.typingRule === 'count-all' ||
    obj.typingRule === 'time-60'
      ? obj.typingRule
      : fallback.typingRule;

  const typingQuestionFilter: TypingQuestionFilter =
    obj.typingQuestionFilter === 'all' ||
    obj.typingQuestionFilter === 'term' ||
    obj.typingQuestionFilter === 'cloze'
      ? obj.typingQuestionFilter
      : fallback.typingQuestionFilter;

  const typingOrderMode: TypingOrderMode =
    obj.typingOrderMode === 'lesson' ||
    obj.typingOrderMode === 'smart' ||
    obj.typingOrderMode === 'shuffle'
      ? obj.typingOrderMode
      : fallback.typingOrderMode;

  const typingDifficulty: TypingDifficulty =
    obj.typingDifficulty === 'normal' || obj.typingDifficulty === 'high'
      ? obj.typingDifficulty
      : fallback.typingDifficulty;

  const typingMemoryRequeue =
    typeof obj.typingMemoryRequeue === 'boolean'
      ? obj.typingMemoryRequeue
      : fallback.typingMemoryRequeue;

  const typingCursors = sanitizeCursorsMap(obj.typingCursors);

  const subjectScopes: Record<string, SubjectScopeState> = {};
  if (obj.subjectScopes && typeof obj.subjectScopes === 'object') {
    for (const [subjId, val] of Object.entries(
      obj.subjectScopes as Record<string, unknown>
    )) {
      if (!subjId.trim() || !val || typeof val !== 'object') continue;
      const scopeObj = val as Record<string, unknown>;
      subjectScopes[subjId] = {
        selectedLessonIds: Array.isArray(scopeObj.selectedLessonIds)
          ? scopeObj.selectedLessonIds.filter(
              (id): id is string => typeof id === 'string'
            )
          : [],
        importance:
          scopeObj.importance === '最重要' ||
          scopeObj.importance === '重要' ||
          scopeObj.importance === 'all'
            ? scopeObj.importance
            : 'all',
        typingCursors: sanitizeCursorsMap(scopeObj.typingCursors),
      };
    }
  }

  const lastDeckBySource: Partial<Record<MaterialSource, string>> = {};
  if (obj.lastDeckBySource && typeof obj.lastDeckBySource === 'object') {
    const srcObj = obj.lastDeckBySource as Record<string, unknown>;
    if (typeof srcObj.builtin === 'string' && srcObj.builtin.trim()) {
      lastDeckBySource.builtin = srcObj.builtin.trim();
    }
    if (typeof srcObj.custom === 'string' && srcObj.custom.trim()) {
      lastDeckBySource.custom = srcObj.custom.trim();
    }
  }

  const lastDeckBySubject: Record<string, string> = {};
  if (obj.lastDeckBySubject && typeof obj.lastDeckBySubject === 'object') {
    for (const [subjId, deckId] of Object.entries(
      obj.lastDeckBySubject as Record<string, unknown>
    )) {
      if (subjId.trim() && typeof deckId === 'string' && deckId.trim()) {
        lastDeckBySubject[subjId.trim()] = deckId.trim();
      }
    }
  }

  return {
    version: 1,
    appMode,
    activeSubjectId,
    lastDeckBySource,
    lastDeckBySubject,
    selectedLessonIds,
    importance,
    studyCardIndex,
    typingRule,
    typingQuestionFilter,
    typingOrderMode,
    typingDifficulty,
    typingMemoryRequeue,
    typingCursors,
    subjectScopes,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
  };
}

export function loadAppSession(): PersistedAppSession {
  if (typeof window === 'undefined') return createDefaultAppSession();
  try {
    const raw = window.localStorage.getItem(APP_SESSION_STORAGE_KEY);
    if (!raw) return createDefaultAppSession();
    return sanitizePersistedSession(JSON.parse(raw));
  } catch {
    return createDefaultAppSession();
  }
}

export function saveAppSession(session: PersistedAppSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      APP_SESSION_STORAGE_KEY,
      JSON.stringify({ ...session, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function createProgressBackupJson(
  typingProgress: TypingProgressStore,
  session: PersistedAppSession,
  now: Date = new Date(),
  customDecks: CustomDeckRecord[] = []
): string {
  const bundle: ProgressBackupBundle = {
    app: 'kiku-ichimon-ittou',
    version: 1,
    exportedAt: now.toISOString(),
    typingProgress,
    session,
    ...(customDecks.length > 0 ? { customDecks } : {}),
  };
  return JSON.stringify(bundle, null, 2);
}

function mergeCardRecord(
  existing: CardTypingRecord | undefined,
  incoming: CardTypingRecord
): CardTypingRecord {
  if (!existing) return incoming;
  const existingLevel = getCardMemoryLevel(existing);
  const incomingLevel = getCardMemoryLevel(incoming);
  const existingAcc = getCardAccuracyStats(existing);
  const incomingAcc = getCardAccuracyStats(incoming);
  const newer =
    incoming.lastPracticedAt >= existing.lastPracticedAt ? incoming : existing;
  return {
    clears: Math.max(existing.clears, incoming.clears),
    perfectClears: Math.max(existing.perfectClears, incoming.perfectClears),
    misses: Math.max(existing.misses, incoming.misses),
    skips: newer.skips,
    lastPracticedAt: Math.max(existing.lastPracticedAt, incoming.lastPracticedAt),
    memoryLevel: Math.max(existingLevel, incomingLevel) as CardTypingRecord['memoryLevel'],
    nextReviewAt: Math.max(
      existing.nextReviewAt ?? 0,
      incoming.nextReviewAt ?? 0
    ),
    srsState: newer.srsState ?? existing.srsState,
    easeFactor: newer.easeFactor ?? existing.easeFactor,
    intervalDays: Math.max(
      existing.intervalDays ?? 0,
      incoming.intervalDays ?? 0
    ),
    learningStep: newer.learningStep ?? existing.learningStep,
    lapses: Math.max(existing.lapses ?? 0, incoming.lapses ?? 0),
    attempts: Math.max(existingAcc.attempts, incomingAcc.attempts),
    cleanAnswers: Math.max(existingAcc.cleanAnswers, incomingAcc.cleanAnswers),
  };
}

export function mergeTypingProgressStores(
  current: TypingProgressStore,
  incoming: TypingProgressStore,
  now: Date = new Date()
): TypingProgressStore {
  const syncedCur = syncProgressDate(current, now);
  const syncedInc = syncProgressDate(incoming, now);

  const mergedCards: Record<string, CardTypingRecord> = {
    ...syncedCur.cardRecords,
  };
  for (const [cardId, rec] of Object.entries(syncedInc.cardRecords)) {
    if (rec && typeof rec === 'object' && typeof rec.clears === 'number') {
      mergedCards[cardId] = mergeCardRecord(mergedCards[cardId], rec);
    }
  }

  const runMap = new Map<
    string,
    NonNullable<TypingProgressStore['recentRuns']>[number]
  >();
  for (const run of syncedCur.recentRuns ?? []) {
    if (run && typeof run.id === 'string') {
      runMap.set(run.id, run);
    }
  }
  for (const run of syncedInc.recentRuns ?? []) {
    if (run && typeof run.id === 'string' && !runMap.has(run.id)) {
      runMap.set(run.id, run);
    }
  }
  const mergedRuns = Array.from(runMap.values())
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, 50);

  const mergedDailyHistory: Record<string, DailyStudyEntry> = {};
  const allHistoryKeys = new Set([
    ...Object.keys(syncedCur.dailyHistory ?? {}),
    ...Object.keys(syncedInc.dailyHistory ?? {}),
  ]);
  for (const dateKey of allHistoryKeys) {
    const curEntry = syncedCur.dailyHistory?.[dateKey];
    const incEntry = syncedInc.dailyHistory?.[dateKey];
    const cleared = Math.max(curEntry?.cleared ?? 0, incEntry?.cleared ?? 0);
    const rounds = Math.max(curEntry?.rounds ?? 0, incEntry?.rounds ?? 0);
    if (cleared > 0 || rounds > 0) {
      mergedDailyHistory[dateKey] = { cleared, rounds };
    }
  }

  return syncProgressDate(
    {
      version: 1,
      dailyGoal: syncedInc.dailyGoal || syncedCur.dailyGoal,
      todayDate: syncedCur.todayDate,
      todayCleared: Math.max(syncedCur.todayCleared, syncedInc.todayCleared),
      streakDays: Math.max(syncedCur.streakDays, syncedInc.streakDays),
      lastActiveDate:
        [syncedCur.lastActiveDate, syncedInc.lastActiveDate]
          .filter((d): d is string => Boolean(d))
          .sort()
          .pop() ?? null,
      totalRounds: Math.max(syncedCur.totalRounds, syncedInc.totalRounds),
      totalCleared: Math.max(syncedCur.totalCleared, syncedInc.totalCleared),
      bestScore: Math.max(syncedCur.bestScore, syncedInc.bestScore),
      bestTimeAttackScore: Math.max(
        syncedCur.bestTimeAttackScore,
        syncedInc.bestTimeAttackScore
      ),
      bestKeysPerSec: Math.max(
        syncedCur.bestKeysPerSec,
        syncedInc.bestKeysPerSec
      ),
      bestMaxCombo: Math.max(syncedCur.bestMaxCombo, syncedInc.bestMaxCombo),
      cardRecords: mergedCards,
      recentRuns: mergedRuns,
      dailyHistory: mergedDailyHistory,
    },
    now
  );
}

export function parseProgressBackupJson(
  rawJson: string,
  currentProgress: TypingProgressStore,
  currentSession: PersistedAppSession,
  now: Date = new Date(),
  currentCustomDecks: CustomDeckRecord[] = []
): {
  typingProgress: TypingProgressStore;
  session: PersistedAppSession;
  customDecks: CustomDeckRecord[];
  restoredCardsCount: number;
  restoredDecksCount: number;
} {
  const parsed = JSON.parse(rawJson);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('バックアップデータの形式が正しくありません');
  }

  const candidateProgress =
    parsed.typingProgress && typeof parsed.typingProgress === 'object'
      ? parsed.typingProgress
      : parsed.cardRecords && typeof parsed.cardRecords === 'object'
        ? parsed
        : null;

  if (!candidateProgress) {
    throw new Error('学習進捗データが見つかりませんでした');
  }

  const base = createDefaultTypingProgress(now);
  const incomingStore: TypingProgressStore = {
    ...base,
    ...candidateProgress,
    cardRecords:
      candidateProgress.cardRecords &&
      typeof candidateProgress.cardRecords === 'object'
        ? candidateProgress.cardRecords
        : {},
  };

  const mergedProgress = mergeTypingProgressStores(
    currentProgress,
    incomingStore,
    now
  );
  const sanitizedIncomingSession = parsed.session
    ? sanitizePersistedSession(parsed.session)
    : null;
  const nextSession: PersistedAppSession = sanitizedIncomingSession
    ? {
        ...currentSession,
        ...sanitizedIncomingSession,
        lastDeckBySource: {
          ...currentSession.lastDeckBySource,
          ...sanitizedIncomingSession.lastDeckBySource,
        },
        lastDeckBySubject: {
          ...currentSession.lastDeckBySubject,
          ...sanitizedIncomingSession.lastDeckBySubject,
        },
        typingCursors: {
          ...currentSession.typingCursors,
          ...sanitizedIncomingSession.typingCursors,
        },
        subjectScopes: {
          ...currentSession.subjectScopes,
          ...sanitizedIncomingSession.subjectScopes,
        },
      }
    : currentSession;

  const mergedDecks = mergeCustomDecks(currentCustomDecks, parsed.customDecks);
  const incomingDeckCount = Array.isArray(parsed.customDecks)
    ? parsed.customDecks.length
    : 0;

  return {
    typingProgress: mergedProgress,
    session: nextSession,
    customDecks: mergedDecks,
    restoredCardsCount: Object.keys(incomingStore.cardRecords).length,
    restoredDecksCount: incomingDeckCount,
  };
}
