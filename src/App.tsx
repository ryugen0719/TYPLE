import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, RotateCcw } from 'lucide-react';
import type {
  AppMode,
  AudioSettings,
  CustomDeckRecord,
  FilterState,
  MaterialSource,
  QaCard,
  SubjectDeckDefinition,
  TypingDifficulty,
  TypingQuestionFilter,
} from './types/qa';
import { parseAnkiTsv } from './utils/tsvParser';
import {
  BUILTIN_SUBJECTS,
  buildAllSubjectsList,
  createDuplicatedCustomDeck,
  createForkedCustomDeck,
  CUSTOM_DECKS_STORAGE_KEY,
  DEFAULT_SUBJECT_ID,
  downloadTsvFile,
  formatDeckFullLabel,
  groupDecksBySubject,
  loadCustomDecks,
  parseCardsFromCustomDeck,
  saveCustomDecks,
} from './utils/customDecks';
import {
  buildLessonSummaries,
  filterCards,
  formatSelectedLessonsSummary,
  sortCardsChronologically,
} from './utils/studyEngine';
import {
  createDefaultTypingProgress,
  loadTypingProgress,
  saveTypingProgress,
  TYPING_PROGRESS_STORAGE_KEY,
  type TypingGameRule,
  type TypingOrderMode,
  type TypingProgressStore,
} from './utils/typingProgress';
import {
  APP_SESSION_STORAGE_KEY,
  buildTypingCursorKey,
  createDefaultAppSession,
  createProgressBackupJson,
  loadAppSession,
  parseProgressBackupJson,
  saveAppSession,
  type PersistedAppSession,
} from './utils/appPersistence';
import { getAnkiReviewBuckets } from './utils/ankiSrs';
import { setSfxMasterVolume } from './utils/typingSfx';
import { AnkiReviewStage } from './components/AnkiReviewStage';
import { AppHeader } from './components/AppHeader';
import { DeckStudioModal } from './components/DeckStudioModal';
import { EducationalGuideModal } from './components/EducationalGuideModal';
import { LearningProgressStage } from './components/LearningProgressStage';
import { MaterialsManagerStage } from './components/MaterialsManagerStage';
import { RangePickerModal } from './components/RangePickerModal';
import { RankingsStage } from './components/RankingsStage';
import {
  ReviewEnrollFlight,
  resolveReviewTabCoordinates,
  type ReviewFlightItem,
} from './components/ReviewEnrollFlight';
import { SettingsDrawer } from './components/SettingsDrawer';
import { TypingGameStage } from './components/TypingGameStage';

const SETTINGS_STORAGE_KEY = 'kiku_qa_settings_v3';
const THEME_STORAGE_KEY = 'kiku_theme_v1';

type ThemeMode = 'light' | 'dark';

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}

const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  typingSfx: true,
  typingSfxVolume: 0.85,
};

const DEFAULT_FILTER: FilterState = {
  selectedLessonIds: [],
  importance: 'all',
  mastery: 'all',
  searchQuery: '',
};

function loadStoredSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (parsed && typeof parsed === 'object') {
      const typingSfx =
        typeof parsed.typingSfx === 'boolean'
          ? parsed.typingSfx
          : DEFAULT_AUDIO_SETTINGS.typingSfx;
      const typingSfxVolume =
        typeof parsed.typingSfxVolume === 'number' &&
        Number.isFinite(parsed.typingSfxVolume)
          ? Math.min(1.0, Math.max(0.2, parsed.typingSfxVolume))
          : DEFAULT_AUDIO_SETTINGS.typingSfxVolume;
      return { typingSfx, typingSfxVolume };
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_AUDIO_SETTINGS;
}

export default function App() {
  const [customDecks, setCustomDecks] = useState<CustomDeckRecord[]>(() =>
    loadCustomDecks()
  );
  const [allCards, setAllCards] = useState<QaCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Cache fetched built-in TSV files so switching subjects is instant
  const builtinTextCacheRef = useRef<Map<string, string>>(new Map());

  const [autoStartTyping] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });

  // Persistent learning progress & full session state (auto-saved on every action)
  const [progress, setProgress] = useState<TypingProgressStore>(() =>
    loadTypingProgress()
  );
  const [session, setSession] = useState<PersistedAppSession>(() => {
    const loaded = loadAppSession();
    return autoStartTyping ? { ...loaded, appMode: 'typing' } : loaded;
  });

  const subjects = useMemo<SubjectDeckDefinition[]>(
    () => buildAllSubjectsList(customDecks),
    [customDecks]
  );

  const existingSubjectNames = useMemo<string[]>(
    () => groupDecksBySubject(subjects).map((g) => g.subjectName),
    [subjects]
  );

  const activeSubject = useMemo<SubjectDeckDefinition>(() => {
    const found = subjects.find((s) => s.id === session.activeSubjectId);
    return found ?? subjects[0];
  }, [session.activeSubjectId, subjects]);

  const activeSubjectFullLabel = useMemo(
    () => formatDeckFullLabel(activeSubject),
    [activeSubject]
  );

  const activeCustomDeck = useMemo<CustomDeckRecord | null>(
    () =>
      activeSubject.source === 'custom'
        ? (customDecks.find((d) => d.id === activeSubject.id) ?? null)
        : null,
    [activeSubject.id, activeSubject.source, customDecks]
  );

  const [filter, setFilter] = useState<FilterState>(() => {
    const savedScope = session.subjectScopes[session.activeSubjectId];
    return {
      ...DEFAULT_FILTER,
      selectedLessonIds:
        savedScope?.selectedLessonIds ?? session.selectedLessonIds,
      importance: savedScope?.importance ?? session.importance,
    };
  });
  const [settings, setSettings] = useState<AudioSettings>(() =>
    loadStoredSettings()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<'audio' | 'range'>('audio');
  const [rangePickerOpen, setRangePickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [deckStudioOpen, setDeckStudioOpen] = useState(false);
  const [deckStudioTab, setDeckStudioTab] = useState<'editor' | 'import'>('editor');
  const [deckStudioDefaultSubject, setDeckStudioDefaultSubject] = useState<
    string | null
  >(null);
  const [editingCustomDeck, setEditingCustomDeck] =
    useState<CustomDeckRecord | null>(null);
  const [materialsInitialTab, setMaterialsInitialTab] =
    useState<MaterialSource>('builtin');
  const [forkingDeckId, setForkingDeckId] = useState<string | null>(null);
  const [exportingDeckId, setExportingDeckId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());

  const appMode: AppMode = session.appMode;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const updateProgress = useCallback((next: TypingProgressStore) => {
    setProgress(next);
    saveTypingProgress(next);
  }, []);

  const updateSession = useCallback(
    (updater: (prev: PersistedAppSession) => PersistedAppSession) => {
      setSession((prev) => {
        const next = { ...updater(prev), updatedAt: Date.now() };
        saveAppSession(next);
        return next;
      });
    },
    []
  );

  const [reviewFlights, setReviewFlights] = useState<ReviewFlightItem[]>([]);
  const [reviewPulseKey, setReviewPulseKey] = useState(0);
  const reviewFlightSeqRef = useRef(0);

  const handleTriggerReviewFlight = useCallback(
    (label: string, fromRect?: { left: number; top: number; width: number; height: number } | null) => {
      const target = resolveReviewTabCoordinates();
      const fromX = fromRect
        ? fromRect.left + fromRect.width / 2
        : window.innerWidth * 0.5;
      const fromY = fromRect
        ? fromRect.top + fromRect.height / 2
        : window.innerHeight * 0.48;
      reviewFlightSeqRef.current += 1;
      const id = reviewFlightSeqRef.current;
      setReviewFlights((prev) => [
        ...prev.slice(-4),
        { id, label, fromX, fromY, toX: target.x, toY: target.y },
      ]);
    },
    []
  );

  const handleReviewFlightComplete = useCallback((id: number) => {
    setReviewFlights((prev) => prev.filter((item) => item.id !== id));
    setReviewPulseKey((prev) => prev + 1);
  }, []);

  // Sync progress, session, custom decks & theme across browser tabs in real time
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === TYPING_PROGRESS_STORAGE_KEY) {
        setProgress(loadTypingProgress());
      } else if (e.key === CUSTOM_DECKS_STORAGE_KEY) {
        setCustomDecks(loadCustomDecks());
      } else if (e.key === APP_SESSION_STORAGE_KEY) {
        const latest = loadAppSession();
        setSession(latest);
        const scope = latest.subjectScopes[latest.activeSubjectId];
        setFilter((prev) => ({
          ...prev,
          selectedLessonIds:
            scope?.selectedLessonIds ?? latest.selectedLessonIds,
          importance: scope?.importance ?? latest.importance,
        }));
      } else if (e.key === THEME_STORAGE_KEY) {
        if (e.newValue === 'dark' || e.newValue === 'light') {
          setTheme(e.newValue);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const fetchBuiltinDeckText = useCallback(
    async (deck: SubjectDeckDefinition): Promise<string> => {
      const cached = builtinTextCacheRef.current.get(deck.id);
      if (cached !== undefined) return cached;
      const url = deck.assetUrl;
      if (!url) {
        throw new Error('教材データのURLが設定されていません');
      }
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`問題データの読み込みに失敗しました (${response.status})`);
      }
      const text = await response.text();
      builtinTextCacheRef.current.set(deck.id, text);
      return text;
    },
    []
  );

  const loadActiveSubjectCards = useCallback(async () => {
    setLoadError(null);

    if (activeSubject.source === 'custom') {
      if (!activeCustomDeck) {
        setAllCards([]);
        setLoading(false);
        return;
      }
      const parsedCards = sortCardsChronologically(
        parseCardsFromCustomDeck(activeCustomDeck)
      );
      setAllCards(parsedCards);
      setLoading(false);
      return;
    }

    const cached = builtinTextCacheRef.current.get(activeSubject.id);
    if (cached !== undefined) {
      const parsed = parseAnkiTsv(cached, { subjectId: activeSubject.id });
      setAllCards(sortCardsChronologically(parsed.cards));
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const text = await fetchBuiltinDeckText(activeSubject);
      const parsed = parseAnkiTsv(text, { subjectId: activeSubject.id });
      setAllCards(sortCardsChronologically(parsed.cards));
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '問題データの読み込みに失敗しました'
      );
    } finally {
      setLoading(false);
    }
  }, [activeCustomDeck, activeSubject, fetchBuiltinDeckText]);

  useEffect(() => {
    void loadActiveSubjectCards();
  }, [loadActiveSubjectCards]);

  useEffect(() => {
    setSfxMasterVolume(settings.typingSfxVolume);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const lessons = useMemo(() => buildLessonSummaries(allCards, {}), [allCards]);

  // Drop stale lesson IDs if deck changed (e.g., custom deck edit)
  useEffect(() => {
    if (lessons.length === 0 || filter.selectedLessonIds.length === 0) return;
    const validIds = new Set(lessons.map((l) => l.lessonId));
    const pruned = filter.selectedLessonIds.filter((id) => validIds.has(id));
    if (pruned.length !== filter.selectedLessonIds.length) {
      setFilter((prev) => ({ ...prev, selectedLessonIds: pruned }));
      updateSession((prev) => ({
        ...prev,
        selectedLessonIds: pruned,
        subjectScopes: {
          ...prev.subjectScopes,
          [activeSubject.id]: {
            selectedLessonIds: pruned,
            importance: filter.importance,
            typingCursors: prev.subjectScopes[activeSubject.id]?.typingCursors ?? {},
          },
        },
      }));
    }
  }, [activeSubject.id, filter.importance, filter.selectedLessonIds, lessons, updateSession]);

  const filteredCards = useMemo(
    () => filterCards(allCards, filter, {}),
    [allCards, filter]
  );

  const reviewDueCount = useMemo(
    () => getAnkiReviewBuckets(allCards, progress).dueNow.length,
    [allCards, progress]
  );

  const handleUpdateSettings = useCallback((patch: Partial<AudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateFilter = useCallback(
    (patch: Partial<FilterState>) => {
      setFilter((prev) => {
        const next = { ...prev, ...patch };
        updateSession((s) => ({
          ...s,
          selectedLessonIds: next.selectedLessonIds,
          importance: next.importance,
          subjectScopes: {
            ...s.subjectScopes,
            [activeSubject.id]: {
              selectedLessonIds: next.selectedLessonIds,
              importance: next.importance,
              typingCursors: s.subjectScopes[activeSubject.id]?.typingCursors ?? {},
            },
          },
        }));
        return next;
      });
    },
    [activeSubject.id, updateSession]
  );

  const handleSelectLessonIds = useCallback(
    (ids: string[]) => {
      handleUpdateFilter({ selectedLessonIds: ids });
    },
    [handleUpdateFilter]
  );

  const handleResetFilters = useCallback(() => {
    setFilter(DEFAULT_FILTER);
    updateSession((s) => ({
      ...s,
      selectedLessonIds: [],
      importance: 'all',
      subjectScopes: {
        ...s.subjectScopes,
        [activeSubject.id]: {
          selectedLessonIds: [],
          importance: 'all',
          typingCursors: s.subjectScopes[activeSubject.id]?.typingCursors ?? {},
        },
      },
    }));
  }, [activeSubject.id, updateSession]);

  const handleSelectSubject = useCallback(
    (nextSubjectId: string) => {
      if (nextSubjectId === activeSubject.id) return;
      const targetDeck = subjects.find((s) => s.id === nextSubjectId);
      if (!targetDeck) return;

      const restoredScope = session.subjectScopes[nextSubjectId] ?? {
        selectedLessonIds: [],
        importance: 'all' as const,
        typingCursors: {},
      };
      setFilter({
        ...DEFAULT_FILTER,
        selectedLessonIds: restoredScope.selectedLessonIds,
        importance: restoredScope.importance,
      });
      updateSession((prev) => ({
        ...prev,
        activeSubjectId: nextSubjectId,
        lastDeckBySource: {
          ...prev.lastDeckBySource,
          [targetDeck.source]: targetDeck.id,
        },
        lastDeckBySubject: {
          ...prev.lastDeckBySubject,
          [targetDeck.subjectId]: targetDeck.id,
        },
        selectedLessonIds: restoredScope.selectedLessonIds,
        importance: restoredScope.importance,
        subjectScopes: {
          ...prev.subjectScopes,
          [activeSubject.id]: {
            selectedLessonIds: filter.selectedLessonIds,
            importance: filter.importance,
            typingCursors: prev.subjectScopes[activeSubject.id]?.typingCursors ?? {},
          },
        },
      }));
    },
    [
      activeSubject.id,
      filter.importance,
      filter.selectedLessonIds,
      session.subjectScopes,
      subjects,
      updateSession,
    ]
  );

  const handleOpenMaterials = useCallback(
    (initialTab?: MaterialSource) => {
      setSettingsOpen(false);
      setRangePickerOpen(false);
      setGuideOpen(false);
      setDeckStudioOpen(false);
      setMaterialsInitialTab(initialTab ?? activeSubject.source);
      updateSession((prev) => ({ ...prev, appMode: 'materials' }));
    },
    [activeSubject.source, updateSession]
  );

  const handleStudyDeckFromMaterials = useCallback(
    (deckId: string) => {
      handleSelectSubject(deckId);
      updateSession((prev) => ({ ...prev, appMode: 'typing' }));
    },
    [handleSelectSubject, updateSession]
  );

  const handleOpenDeckStudio = useCallback(
    (tab: 'editor' | 'import' = 'editor', defaultSubjectName?: string) => {
      setSettingsOpen(false);
      setRangePickerOpen(false);
      setEditingCustomDeck(null);
      setDeckStudioDefaultSubject(defaultSubjectName ?? null);
      setDeckStudioTab(tab);
      setDeckStudioOpen(true);
    },
    []
  );

  const handleEditCustomDeck = useCallback((deck: CustomDeckRecord) => {
    setSettingsOpen(false);
    setRangePickerOpen(false);
    setDeckStudioDefaultSubject(null);
    setEditingCustomDeck(deck);
    setDeckStudioTab('editor');
    setDeckStudioOpen(true);
  }, []);

  const handleEditActiveCustomDeck = useCallback(() => {
    if (!activeCustomDeck) return;
    handleEditCustomDeck(activeCustomDeck);
  }, [activeCustomDeck, handleEditCustomDeck]);

  const handleForkBuiltinDeck = useCallback(
    async (deckId: string) => {
      const sourceDeck = BUILTIN_SUBJECTS.find((d) => d.id === deckId);
      if (!sourceDeck) return;
      setForkingDeckId(deckId);
      try {
        const rawContent = await fetchBuiltinDeckText(sourceDeck);
        const forked = createForkedCustomDeck({
          sourceDeck,
          rawContent,
          existingCustomDecks: customDecks,
        });
        setCustomDecks((prev) => {
          const next = [...prev, forked];
          saveCustomDecks(next);
          return next;
        });
        setFilter(DEFAULT_FILTER);
        updateSession((prev) => ({
          ...prev,
          activeSubjectId: forked.id,
          lastDeckBySource: {
            ...prev.lastDeckBySource,
            custom: forked.id,
          },
          lastDeckBySubject: {
            ...prev.lastDeckBySubject,
            [forked.subjectId]: forked.id,
          },
          selectedLessonIds: [],
          importance: 'all',
          subjectScopes: {
            ...prev.subjectScopes,
            [forked.id]: {
              selectedLessonIds: [],
              importance: 'all',
              typingCursors: {},
            },
          },
        }));
        setMaterialsInitialTab('custom');
        setDeckStudioDefaultSubject(null);
        setEditingCustomDeck(forked);
        setDeckStudioTab('editor');
        setDeckStudioOpen(true);
        setNotice(
          `公式教材「${formatDeckFullLabel(sourceDeck)}」をマイ教材にコピーしました`
        );
      } catch (err) {
        setNotice(
          err instanceof Error
            ? err.message
            : '公式教材のコピーに失敗しました'
        );
      } finally {
        setForkingDeckId(null);
      }
    },
    [customDecks, fetchBuiltinDeckText, updateSession]
  );

  const handleDuplicateCustomDeck = useCallback(
    (deckId: string) => {
      const source = customDecks.find((d) => d.id === deckId);
      if (!source) return;
      const duplicated = createDuplicatedCustomDeck(source, customDecks);
      setCustomDecks((prev) => {
        const next = [...prev, duplicated];
        saveCustomDecks(next);
        return next;
      });
      updateSession((prev) => ({
        ...prev,
        lastDeckBySource: {
          ...prev.lastDeckBySource,
          custom: prev.lastDeckBySource.custom ?? duplicated.id,
        },
      }));
      setNotice(`マイ教材「${formatDeckFullLabel(duplicated)}」を複製しました`);
    },
    [customDecks, updateSession]
  );

  const handleExportBuiltinTsv = useCallback(
    async (deckId: string) => {
      const deck = BUILTIN_SUBJECTS.find((d) => d.id === deckId);
      if (!deck) return;
      setExportingDeckId(deckId);
      try {
        const text = await fetchBuiltinDeckText(deck);
        downloadTsvFile(`${deck.subjectName}_${deck.name}`, text);
        setNotice(`「${formatDeckFullLabel(deck)}」をTSVファイルに書き出しました`);
      } catch (err) {
        setNotice(
          err instanceof Error ? err.message : 'TSVの書き出しに失敗しました'
        );
      } finally {
        setExportingDeckId(null);
      }
    },
    [fetchBuiltinDeckText]
  );

  const handleExportCustomTsv = useCallback((deck: CustomDeckRecord) => {
    downloadTsvFile(`${deck.subjectName}_${deck.name}`, deck.rawContent);
    setNotice(`「${formatDeckFullLabel(deck)}」をTSVファイルに書き出しました`);
  }, []);

  const handleSaveCustomDeck = useCallback(
    (savedDeck: CustomDeckRecord, isNew: boolean) => {
      setCustomDecks((prev) => {
        const next = isNew
          ? [...prev.filter((d) => d.id !== savedDeck.id), savedDeck]
          : prev.map((d) => (d.id === savedDeck.id ? savedDeck : d));
        saveCustomDecks(next);
        return next;
      });
      setDeckStudioOpen(false);
      setEditingCustomDeck(null);
      setDeckStudioDefaultSubject(null);
      setMaterialsInitialTab('custom');
      setFilter(DEFAULT_FILTER);
      updateSession((prev) => ({
        ...prev,
        activeSubjectId: savedDeck.id,
        lastDeckBySource: {
          ...prev.lastDeckBySource,
          custom: savedDeck.id,
        },
        lastDeckBySubject: {
          ...prev.lastDeckBySubject,
          [savedDeck.subjectId]: savedDeck.id,
        },
        selectedLessonIds: [],
        importance: 'all',
        subjectScopes: {
          ...prev.subjectScopes,
          [savedDeck.id]: {
            selectedLessonIds: [],
            importance: 'all',
            typingCursors: {},
          },
        },
      }));
      const fullLabel = formatDeckFullLabel(savedDeck);
      setNotice(
        isNew
          ? `マイ教材「${fullLabel}」（${savedDeck.cardCount}問）を追加しました`
          : `マイ教材「${fullLabel}」（${savedDeck.cardCount}問）を更新しました`
      );
    },
    [updateSession]
  );

  const handleDeleteCustomDeck = useCallback(
    (deckId: string) => {
      const target = customDecks.find((d) => d.id === deckId);
      const remainingCustom = customDecks.filter((d) => d.id !== deckId);
      setCustomDecks(remainingCustom);
      saveCustomDecks(remainingCustom);
      setDeckStudioOpen(false);
      setEditingCustomDeck(null);

      const fallbackDeckId =
        activeSubject.id === deckId
          ? (remainingCustom[0]?.id ?? DEFAULT_SUBJECT_ID)
          : activeSubject.id;

      if (activeSubject.id === deckId) {
        const fallbackScope = session.subjectScopes[fallbackDeckId] ?? {
          selectedLessonIds: [],
          importance: 'all' as const,
        };
        setFilter({
          ...DEFAULT_FILTER,
          selectedLessonIds: fallbackScope.selectedLessonIds,
          importance: fallbackScope.importance,
        });
      }

      updateSession((prev) => {
        const nextScopes = { ...prev.subjectScopes };
        delete nextScopes[deckId];
        const nextLastDeck = { ...prev.lastDeckBySubject };
        for (const [subjId, matId] of Object.entries(nextLastDeck)) {
          if (matId === deckId) delete nextLastDeck[subjId];
        }
        const nextLastBySource = { ...prev.lastDeckBySource };
        if (nextLastBySource.custom === deckId) {
          if (remainingCustom[0]) {
            nextLastBySource.custom = remainingCustom[0].id;
          } else {
            delete nextLastBySource.custom;
          }
        }
        const fallbackScope = nextScopes[fallbackDeckId];
        return {
          ...prev,
          activeSubjectId: fallbackDeckId,
          lastDeckBySource: nextLastBySource,
          lastDeckBySubject: nextLastDeck,
          ...(activeSubject.id === deckId
            ? {
                selectedLessonIds: fallbackScope?.selectedLessonIds ?? [],
                importance: fallbackScope?.importance ?? 'all',
              }
            : {}),
          subjectScopes: nextScopes,
        };
      });

      if (target) {
        setNotice(`マイ教材「${formatDeckFullLabel(target)}」を削除しました`);
      }
    },
    [activeSubject.id, customDecks, session.subjectScopes, updateSession]
  );

  // JSON Backup Export / Restore / Reset (includes customDecks)
  const handleExportProgressBackup = useCallback(() => {
    try {
      const json = createProgressBackupJson(
        progress,
        session,
        new Date(),
        customDecks
      );
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `typle-progress-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice('学習進捗・自作教材をJSONファイルに保存しました');
    } catch {
      setNotice('進捗ファイルの書き出しに失敗しました');
    }
  }, [customDecks, progress, session]);

  const handleImportProgressBackup = useCallback(
    (rawJson: string) => {
      try {
        const result = parseProgressBackupJson(
          rawJson,
          progress,
          session,
          new Date(),
          customDecks
        );
        updateProgress(result.typingProgress);
        if (result.restoredDecksCount > 0) {
          setCustomDecks(result.customDecks);
          saveCustomDecks(result.customDecks);
        }
        setSession(result.session);
        saveAppSession(result.session);
        const scope =
          result.session.subjectScopes[result.session.activeSubjectId];
        setFilter((prev) => ({
          ...prev,
          selectedLessonIds:
            scope?.selectedLessonIds ?? result.session.selectedLessonIds,
          importance: scope?.importance ?? result.session.importance,
        }));
        const deckNote =
          result.restoredDecksCount > 0
            ? `・自作教材${result.restoredDecksCount}件`
            : '';
        setNotice(
          `進捗を復元しました（${result.restoredCardsCount}問の学習記録${deckNote}を統合）`
        );
      } catch (err) {
        setNotice(
          err instanceof Error
            ? err.message
            : 'バックアップファイルの読み込みに失敗しました'
        );
      }
    },
    [customDecks, progress, session, updateProgress]
  );

  const handleResetProgress = useCallback(() => {
    const freshProgress = createDefaultTypingProgress();
    updateProgress(freshProgress);
    const freshSession: PersistedAppSession = {
      ...createDefaultAppSession(),
      appMode: session.appMode,
      activeSubjectId: activeSubject.id,
    };
    setSession(freshSession);
    saveAppSession(freshSession);
    setFilter(DEFAULT_FILTER);
    setNotice('学習記録を初期化しました');
  }, [activeSubject.id, session.appMode, updateProgress]);

  const openRangePicker = useCallback(() => {
    setSettingsOpen(false);
    setRangePickerOpen(true);
  }, []);

  const openSettingsAt = useCallback((section: 'audio' | 'range') => {
    setRangePickerOpen(false);
    setSettingsFocus(section);
    setSettingsOpen(true);
  }, []);

  const handleSwitchMode = useCallback(
    (nextMode: AppMode) => {
      if (nextMode === appMode) return;
      updateSession((prev) => ({ ...prev, appMode: nextMode }));
    },
    [appMode, updateSession]
  );

  // Typing preferences persisted per session & subject/scope
  const activeCursorKey = useMemo(
    () =>
      `${activeSubject.id}::${buildTypingCursorKey(
        filter.selectedLessonIds,
        filter.importance,
        session.typingQuestionFilter
      )}`,
    [
      activeSubject.id,
      filter.importance,
      filter.selectedLessonIds,
      session.typingQuestionFilter,
    ]
  );
  const activeLessonCursor = session.typingCursors[activeCursorKey] ?? 0;

  const handleChangeTypingRule = useCallback(
    (rule: TypingGameRule) => {
      updateSession((prev) => ({ ...prev, typingRule: rule }));
    },
    [updateSession]
  );

  const handleChangeTypingQuestionFilter = useCallback(
    (questionFilter: TypingQuestionFilter) => {
      updateSession((prev) => ({ ...prev, typingQuestionFilter: questionFilter }));
    },
    [updateSession]
  );

  const handleChangeTypingOrderMode = useCallback(
    (orderMode: TypingOrderMode) => {
      updateSession((prev) => ({ ...prev, typingOrderMode: orderMode }));
    },
    [updateSession]
  );

  const handleChangeTypingDifficulty = useCallback(
    (difficulty: TypingDifficulty) => {
      updateSession((prev) => ({ ...prev, typingDifficulty: difficulty }));
    },
    [updateSession]
  );

  const handleToggleMemoryRequeue = useCallback(() => {
    updateSession((prev) => ({
      ...prev,
      typingMemoryRequeue: !prev.typingMemoryRequeue,
    }));
  }, [updateSession]);

  const handleChangeLessonCursor = useCallback(
    (cursor: number) => {
      updateSession((prev) => ({
        ...prev,
        typingCursors: {
          ...prev.typingCursors,
          [activeCursorKey]: Math.max(0, Math.floor(cursor)),
        },
      }));
    },
    [activeCursorKey, updateSession]
  );

  const isAnyModalOpen =
    settingsOpen || rangePickerOpen || guideOpen || deckStudioOpen;

  // Global mode, range & theme shortcuts (Alt+1 Typing, Alt+2 Review, Alt+3 Progress, Alt+4 Rankings, Alt+5 Materials, Alt+L Range, Alt+D Theme)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '1') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        setDeckStudioOpen(false);
        handleSwitchMode('typing');
      } else if (e.key === '2') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        setDeckStudioOpen(false);
        handleSwitchMode('review');
      } else if (e.key === '3') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        setDeckStudioOpen(false);
        handleSwitchMode('progress');
      } else if (e.key === '4') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        setDeckStudioOpen(false);
        handleSwitchMode('rankings');
      } else if (e.key === '5') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        setDeckStudioOpen(false);
        handleSwitchMode('materials');
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        openRangePicker();
      } else if (e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleToggleTheme();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [handleSwitchMode, handleToggleTheme, openRangePicker]);

  const rangeSummary = formatSelectedLessonsSummary(
    filter.selectedLessonIds,
    lessons,
    activeSubject.unitPrefix
  );

  return (
    <div className="min-h-dvh w-full flex flex-col bg-[#F7F8F5] text-[#202124] dark:bg-[#121417] dark:text-[#F3F4F2] transition-colors duration-150">
      <AppHeader
        appMode={appMode}
        reviewDueCount={reviewDueCount}
        reviewPulseKey={reviewPulseKey}
        settingsOpen={settingsOpen}
        onSwitchMode={handleSwitchMode}
        onOpenSettings={() => openSettingsAt('audio')}
      />

      {/* Transient Notice Line */}
      {notice && (
        <div
          role="status"
          className="w-full px-5 sm:px-10 py-2 text-xs flex items-center justify-between gap-3 border-b bg-[#245BDB]/8 border-[#245BDB]/20 text-[#245BDB] dark:text-[#8AB0F8]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-semibold hover:underline shrink-0"
          >
            閉じる
          </button>
        </div>
      )}

      {/* Full-Viewport Stage */}
      <main className="flex-1 w-full px-5 sm:px-10 lg:px-16 py-6 sm:py-10 flex flex-col justify-center">
        {appMode === 'materials' ? (
          <MaterialsManagerStage
            subjects={subjects}
            customDecks={customDecks}
            activeSubjectId={activeSubject.id}
            initialTab={materialsInitialTab}
            progress={progress}
            forkingDeckId={forkingDeckId}
            exportingDeckId={exportingDeckId}
            onStudyDeck={handleStudyDeckFromMaterials}
            onForkBuiltinDeck={(id) => void handleForkBuiltinDeck(id)}
            onExportBuiltinTsv={(id) => void handleExportBuiltinTsv(id)}
            onExportCustomTsv={handleExportCustomTsv}
            onOpenDeckStudio={handleOpenDeckStudio}
            onEditCustomDeck={handleEditCustomDeck}
            onDuplicateCustomDeck={handleDuplicateCustomDeck}
            onDeleteCustomDeck={handleDeleteCustomDeck}
          />
        ) : appMode === 'rankings' ? (
          <RankingsStage
            progress={progress}
            subjects={subjects}
            activeSubjectId={activeSubject.id}
            onStartTyping={() => handleSwitchMode('typing')}
          />
        ) : loading ? (
          <div className="w-full max-w-4xl mx-auto text-center py-12">
            <p className="text-base text-[#5F6368] dark:text-[#9AA0A6]">読み込み中...</p>
          </div>
        ) : loadError ? (
          <div className="w-full max-w-4xl mx-auto text-center space-y-4 py-12">
            <p className="text-base text-[#5F6368] dark:text-[#9AA0A6]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadActiveSubjectCards()}
              className="px-5 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] text-white text-sm font-bold hover:bg-[#1C4BB8]"
            >
              再読み込み
            </button>
          </div>
        ) : appMode === 'review' && allCards.length > 0 ? (
          <AnkiReviewStage
            allCards={allCards}
            scopedCards={filteredCards}
            hasCustomRange={
              filter.selectedLessonIds.length > 0 || filter.importance !== 'all'
            }
            rangeSummary={rangeSummary}
            unitPrefix={activeSubject.unitPrefix}
            subjects={subjects}
            activeSubjectId={activeSubject.id}
            lastDeckBySource={session.lastDeckBySource}
            lastDeckBySubject={session.lastDeckBySubject}
            onSelectSubject={handleSelectSubject}
            onOpenMaterials={handleOpenMaterials}
            onOpenDeckStudio={handleOpenDeckStudio}
            progress={progress}
            onUpdateProgress={updateProgress}
            difficulty={session.typingDifficulty}
            typingSfx={settings.typingSfx}
            isModalOpen={isAnyModalOpen}
            onSwitchToTyping={() => handleSwitchMode('typing')}
          />
        ) : appMode === 'progress' && allCards.length > 0 ? (
          <LearningProgressStage
            allCards={allCards}
            lessons={lessons}
            subjects={subjects}
            activeSubject={activeSubject}
            lastDeckBySource={session.lastDeckBySource}
            lastDeckBySubject={session.lastDeckBySubject}
            onSelectSubject={handleSelectSubject}
            onOpenMaterials={handleOpenMaterials}
            onOpenDeckStudio={handleOpenDeckStudio}
            progress={progress}
            onStartLesson={(lessonId) => {
              handleSelectLessonIds([lessonId]);
              if (session.typingRule !== 'time-60') {
                handleChangeTypingRule('count-all');
              }
              handleSwitchMode('typing');
            }}
            onStartAllRange={() => {
              handleSwitchMode('typing');
            }}
            onSwitchToReview={() => handleSwitchMode('review')}
          />
        ) : filteredCards.length === 0 ? (
          <div className="w-full max-w-4xl mx-auto text-center space-y-4 py-12">
            <p className="font-display text-xl font-bold text-[#202124] dark:text-[#F3F4F2]">
              該当する問題がありません
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] text-white text-sm font-bold hover:bg-[#1C4BB8]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>範囲指定を解除</span>
            </button>
          </div>
        ) : (
          <TypingGameStage
            allCards={allCards}
            cards={filteredCards}
            lessons={lessons}
            selectedLessonIds={filter.selectedLessonIds}
            rangeSummary={rangeSummary}
            progress={progress}
            onUpdateProgress={updateProgress}
            gameRule={session.typingRule}
            questionFilter={session.typingQuestionFilter}
            orderMode={session.typingOrderMode}
            difficulty={session.typingDifficulty}
            memoryRequeue={session.typingMemoryRequeue}
            lessonCursor={activeLessonCursor}
            onChangeGameRule={handleChangeTypingRule}
            onChangeQuestionFilter={handleChangeTypingQuestionFilter}
            onChangeOrderMode={handleChangeTypingOrderMode}
            onChangeDifficulty={handleChangeTypingDifficulty}
            onToggleMemoryRequeue={handleToggleMemoryRequeue}
            onChangeLessonCursor={handleChangeLessonCursor}
            onSelectLessonIds={handleSelectLessonIds}
            subjects={subjects}
            activeSubject={activeSubject}
            lastDeckBySource={session.lastDeckBySource}
            lastDeckBySubject={session.lastDeckBySubject}
            onSelectSubject={handleSelectSubject}
            onOpenMaterials={handleOpenMaterials}
            onOpenDeckStudio={handleOpenDeckStudio}
            onEditActiveSubject={
              activeCustomDeck ? handleEditActiveCustomDeck : undefined
            }
            typingSfx={settings.typingSfx}
            isModalOpen={isAnyModalOpen}
            autoStart={autoStartTyping}
            reviewDueCount={reviewDueCount}
            onSwitchToReview={() => handleSwitchMode('review')}
            onToggleTypingSfx={() =>
              handleUpdateSettings({ typingSfx: !settings.typingSfx })
            }
            onOpenRange={openRangePicker}
            onTriggerReviewFlight={handleTriggerReviewFlight}
          />
        )}
      </main>

      <ReviewEnrollFlight
        flights={reviewFlights}
        onFlightComplete={handleReviewFlightComplete}
      />

      {/* Quiet Institutional Educational Footer */}
      <footer
        aria-label="教材情報"
        data-testid="educational-footer"
        className="w-full border-t border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] shrink-0"
      >
        <div className="w-full max-w-5xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
          <div className="space-y-0.5">
            <p className="font-semibold text-[#202124] dark:text-[#E5E7EB]">
              TYPLE — 多科目対応一問一答・キーボード学習教材（{activeSubjectFullLabel}）
            </p>
            <p className="text-[11px] leading-relaxed">
              定期考査・基礎定着用の無料教育ツール（アカウント登録不要・広告なし・学習履歴や自作教材は端末ブラウザ内のみに保存）
            </p>
          </div>
          <button
            type="button"
            data-testid="educational-guide-trigger"
            onClick={() => setGuideOpen(true)}
            className="inline-flex items-center gap-1.5 self-start sm:self-center px-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#FFFFFF] dark:bg-[#1A1D22] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] hover:text-[#245BDB] dark:hover:border-[#5B87F5] dark:hover:text-[#8AB0F8] transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>この教材について・利用ガイド</span>
          </button>
        </div>
      </footer>

      {/* Educational Guide & Safety Policy Modal */}
      <EducationalGuideModal
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        subjectName={activeSubjectFullLabel}
        totalCards={allCards.length}
        lessonCount={lessons.length}
      />

      {/* In-App Deck Studio & CSV/TSV Import Modal */}
      <DeckStudioModal
        isOpen={deckStudioOpen}
        initialTab={deckStudioTab}
        editingDeck={editingCustomDeck}
        existingSubjectNames={existingSubjectNames}
        defaultSubjectName={deckStudioDefaultSubject ?? activeSubject.subjectName}
        onClose={() => {
          setDeckStudioOpen(false);
          setEditingCustomDeck(null);
          setDeckStudioDefaultSubject(null);
        }}
        onSaveDeck={handleSaveCustomDeck}
        onDeleteDeck={handleDeleteCustomDeck}
      />

      {/* Visual Course & Range Picker Modal */}
      <RangePickerModal
        isOpen={rangePickerOpen}
        onClose={() => setRangePickerOpen(false)}
        unitPrefix={activeSubject.unitPrefix}
        lessons={lessons}
        allCards={allCards}
        progress={progress}
        filter={filter}
        filteredCount={filteredCards.length}
        totalCount={allCards.length}
        onUpdateFilter={handleUpdateFilter}
        onResetFilters={handleResetFilters}
      />

      {/* Collapsible Settings Drawer */}
      <SettingsDrawer
        isOpen={settingsOpen}
        focusSection={settingsFocus}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        filter={filter}
        onUpdateFilter={handleUpdateFilter}
        onResetFilters={handleResetFilters}
        unitPrefix={activeSubject.unitPrefix}
        lessons={lessons}
        filteredCount={filteredCards.length}
        totalCount={allCards.length}
        deckLabel={activeSubjectFullLabel}
        isCustomDeck={activeSubject.source === 'custom'}
        onOpenMaterials={handleOpenMaterials}
        onOpenDeckStudio={handleOpenDeckStudio}
        onEditActiveCustomDeck={
          activeCustomDeck ? handleEditActiveCustomDeck : undefined
        }
        totalClearedCount={progress.totalCleared}
        recordedCardCount={Object.keys(progress.cardRecords).length}
        onExportProgressBackup={handleExportProgressBackup}
        onImportProgressBackup={handleImportProgressBackup}
        onResetProgress={handleResetProgress}
      />
    </div>
  );
}
