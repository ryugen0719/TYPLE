import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  Keyboard,
  Loader2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  Volume2,
} from 'lucide-react';
import type {
  AppMode,
  AudioSettings,
  FilterState,
  QaCard,
  TypingDifficulty,
  TypingQuestionFilter,
} from './types/qa';
import { parseAnkiTsv } from './utils/tsvParser';
import {
  buildLessonSummaries,
  filterCards,
  formatCardCounter,
  formatSelectedLessonsSummary,
  getNextCardIndex,
  getPrevCardIndex,
  shuffleCards,
  sortCardsChronologically,
} from './utils/studyEngine';
import { DEFAULT_AIVIS_URL } from './utils/aivisSpeech';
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
import { getCircledNumber } from './utils/multiAnswer';
import { setSfxMasterVolume } from './utils/typingSfx';
import { useSpeechReader } from './hooks/useSpeechReader';
import { RangePickerModal } from './components/RangePickerModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { TypingGameStage } from './components/TypingGameStage';

const DEFAULT_DECK_URL = '/assets/aistudio/______b43325ab.txt';
const DEFAULT_DECK_LABEL = '歴史総合 一問一答（第20〜33回）';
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
  engine: 'gemini',
  geminiVoice: 'Kore',
  rate: 1.0,
  thinkingPauseSec: 2.5,
  nextCardPauseSec: 1.5,
  mode: 'qa-pause',
  voiceURI: '',
  aivisUrl: DEFAULT_AIVIS_URL,
  aivisSpeakerId: null,
  loop: false,
  shuffle: false,
  alwaysShowAnswer: true,
  naturalSpeechCleanup: true,
  typingSfx: true,
  typingSfxVolume: 0.85,
  typingAutoSpeak: false,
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
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...DEFAULT_AUDIO_SETTINGS, ...parsed };
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_AUDIO_SETTINGS;
}

export default function App() {
  const [allCards, setAllCards] = useState<QaCard[]>([]);
  const [deckLabel, setDeckLabel] = useState(DEFAULT_DECK_LABEL);
  const [isCustomDeck, setIsCustomDeck] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [autoStartTyping] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });

  // Lifted persistent learning progress & full session state (auto-saved on every action)
  const [progress, setProgress] = useState<TypingProgressStore>(() =>
    loadTypingProgress()
  );
  const [session, setSession] = useState<PersistedAppSession>(() => {
    const loaded = loadAppSession();
    return autoStartTyping ? { ...loaded, appMode: 'typing' } : loaded;
  });

  const [filter, setFilter] = useState<FilterState>(() => ({
    ...DEFAULT_FILTER,
    selectedLessonIds: session.selectedLessonIds,
    importance: session.importance,
  }));
  const [settings, setSettings] = useState<AudioSettings>(() =>
    loadStoredSettings()
  );
  const [shuffleSeed, setShuffleSeed] = useState<number>(2026);
  const [currentIndex, setCurrentIndex] = useState<number>(
    () => session.studyCardIndex
  );
  const [isAnswerRevealed, setIsAnswerRevealed] = useState<boolean>(
    () => loadStoredSettings().alwaysShowAnswer
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<'audio' | 'range'>('audio');
  const [rangePickerOpen, setRangePickerOpen] = useState(false);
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

  // Sync progress, session & theme across browser tabs in real time
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === TYPING_PROGRESS_STORAGE_KEY) {
        setProgress(loadTypingProgress());
      } else if (e.key === APP_SESSION_STORAGE_KEY) {
        const latest = loadAppSession();
        setSession(latest);
        setFilter((prev) => ({
          ...prev,
          selectedLessonIds: latest.selectedLessonIds,
          importance: latest.importance,
        }));
        setCurrentIndex(latest.studyCardIndex);
      } else if (e.key === THEME_STORAGE_KEY) {
        if (e.newValue === 'dark' || e.newValue === 'light') {
          setTheme(e.newValue);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const loadDefaultDeck = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(DEFAULT_DECK_URL);
      if (!response.ok) {
        throw new Error(`問題データの読み込みに失敗しました (${response.status})`);
      }
      const text = await response.text();
      const parsed = parseAnkiTsv(text);
      const sorted = sortCardsChronologically(parsed.cards);
      setAllCards(sorted);
      setDeckLabel(DEFAULT_DECK_LABEL);
      setIsCustomDeck(false);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '問題データの読み込みに失敗しました'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDefaultDeck();
  }, [loadDefaultDeck]);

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

  // Drop stale lesson IDs if deck changed (e.g., custom deck import)
  useEffect(() => {
    if (lessons.length === 0 || filter.selectedLessonIds.length === 0) return;
    const validIds = new Set(lessons.map((l) => l.lessonId));
    const pruned = filter.selectedLessonIds.filter((id) => validIds.has(id));
    if (pruned.length !== filter.selectedLessonIds.length) {
      setFilter((prev) => ({ ...prev, selectedLessonIds: pruned }));
      updateSession((prev) => ({ ...prev, selectedLessonIds: pruned }));
    }
  }, [filter.selectedLessonIds, lessons, updateSession]);

  const filteredCards = useMemo(() => {
    const matched = filterCards(allCards, filter, {});
    return settings.shuffle ? shuffleCards(matched, shuffleSeed) : matched;
  }, [allCards, filter, settings.shuffle, shuffleSeed]);

  const safeIndex =
    filteredCards.length === 0
      ? 0
      : Math.min(currentIndex, filteredCards.length - 1);

  const currentCard = filteredCards[safeIndex] ?? null;

  useEffect(() => {
    if (!loading && filteredCards.length > 0 && safeIndex !== currentIndex) {
      setCurrentIndex(safeIndex);
    }
  }, [safeIndex, currentIndex, loading, filteredCards.length]);

  // Persist Study Mode card position cleanly
  useEffect(() => {
    if (loading || filteredCards.length === 0) return;
    if (session.studyCardIndex !== safeIndex) {
      updateSession((prev) => ({ ...prev, studyCardIndex: safeIndex }));
    }
  }, [filteredCards.length, loading, safeIndex, session.studyCardIndex, updateSession]);

  const reader = useSpeechReader({
    cards: filteredCards,
    currentIndex: safeIndex,
    settings,
    onSelectIndex: (idx) => setCurrentIndex(idx),
    onRevealAnswer: (revealed) => setIsAnswerRevealed(revealed),
    onAutoSelectAivisSpeaker: (speakerId) => {
      setSettings((prev) =>
        prev.aivisSpeakerId === speakerId
          ? prev
          : { ...prev, aivisSpeakerId: speakerId }
      );
    },
  });

  const handleUpdateSettings = useCallback((patch: Partial<AudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (typeof patch.alwaysShowAnswer === 'boolean') {
        setIsAnswerRevealed(patch.alwaysShowAnswer);
      }
      return next;
    });
  }, []);

  const handleUpdateFilter = useCallback(
    (patch: Partial<FilterState>) => {
      reader.stop();
      setFilter((prev) => {
        const next = { ...prev, ...patch };
        updateSession((s) => ({
          ...s,
          selectedLessonIds: next.selectedLessonIds,
          importance: next.importance,
          studyCardIndex: 0,
        }));
        return next;
      });
      setCurrentIndex(0);
      setIsAnswerRevealed(settings.alwaysShowAnswer);
    },
    [reader, settings.alwaysShowAnswer, updateSession]
  );

  const handleSelectLessonIds = useCallback(
    (ids: string[]) => {
      handleUpdateFilter({ selectedLessonIds: ids });
    },
    [handleUpdateFilter]
  );

  const handleResetFilters = useCallback(() => {
    reader.stop();
    setFilter(DEFAULT_FILTER);
    updateSession((s) => ({
      ...s,
      selectedLessonIds: [],
      importance: 'all',
      studyCardIndex: 0,
    }));
    setCurrentIndex(0);
    setIsAnswerRevealed(settings.alwaysShowAnswer);
  }, [reader, settings.alwaysShowAnswer, updateSession]);

  const handleStepCard = useCallback(
    (direction: 'prev' | 'next') => {
      reader.stop();
      const nextIdx =
        direction === 'next'
          ? getNextCardIndex(safeIndex, filteredCards.length, settings.loop)
          : getPrevCardIndex(safeIndex, filteredCards.length, settings.loop);
      if (nextIdx !== null) {
        setCurrentIndex(nextIdx);
        setIsAnswerRevealed(settings.alwaysShowAnswer);
      }
    },
    [filteredCards.length, reader, safeIndex, settings.alwaysShowAnswer, settings.loop]
  );

  const handleImportTsv = useCallback(
    (fileName: string, content: string) => {
      reader.stop();
      const parsed = parseAnkiTsv(content);
      if (parsed.cards.length === 0) {
        setNotice('読み込める一問一答が見つかりませんでした。');
        return;
      }
      const sorted = sortCardsChronologically(parsed.cards);
      setAllCards(sorted);
      setDeckLabel(fileName);
      setIsCustomDeck(true);
      setFilter(DEFAULT_FILTER);
      updateSession((s) => ({
        ...s,
        selectedLessonIds: [],
        importance: 'all',
        studyCardIndex: 0,
      }));
      setCurrentIndex(0);
      setIsAnswerRevealed(settings.alwaysShowAnswer);
      setNotice(`${fileName} から ${sorted.length}問を読み込みました`);
    },
    [reader, settings.alwaysShowAnswer, updateSession]
  );

  const handleRestoreDefaultDeck = useCallback(() => {
    reader.stop();
    setFilter(DEFAULT_FILTER);
    updateSession((s) => ({
      ...s,
      selectedLessonIds: [],
      importance: 'all',
      studyCardIndex: 0,
    }));
    setCurrentIndex(0);
    void loadDefaultDeck();
    setNotice('標準教材へ戻しました');
  }, [loadDefaultDeck, reader, updateSession]);

  // JSON Backup Export / Restore / Reset
  const handleExportProgressBackup = useCallback(() => {
    try {
      const json = createProgressBackupJson(progress, session);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const a = document.createElement('a');
      a.href = url;
      a.download = `kiku-history-progress-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice('学習進捗をJSONファイルに保存しました');
    } catch {
      setNotice('進捗ファイルの書き出しに失敗しました');
    }
  }, [progress, session]);

  const handleImportProgressBackup = useCallback(
    (rawJson: string) => {
      try {
        const result = parseProgressBackupJson(rawJson, progress, session);
        updateProgress(result.typingProgress);
        setSession(result.session);
        saveAppSession(result.session);
        setFilter((prev) => ({
          ...prev,
          selectedLessonIds: result.session.selectedLessonIds,
          importance: result.session.importance,
        }));
        setCurrentIndex(result.session.studyCardIndex);
        setNotice(
          `進捗を復元しました（${result.restoredCardsCount}問の学習記録を統合）`
        );
      } catch (err) {
        setNotice(
          err instanceof Error
            ? err.message
            : 'バックアップファイルの読み込みに失敗しました'
        );
      }
    },
    [progress, session, updateProgress]
  );

  const handleResetProgress = useCallback(() => {
    const freshProgress = createDefaultTypingProgress();
    updateProgress(freshProgress);
    const freshSession: PersistedAppSession = {
      ...createDefaultAppSession(),
      appMode: session.appMode,
    };
    setSession(freshSession);
    saveAppSession(freshSession);
    setFilter(DEFAULT_FILTER);
    setCurrentIndex(0);
    setNotice('学習記録を初期化しました');
  }, [session.appMode, updateProgress]);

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
      reader.stop();
      updateSession((prev) => ({ ...prev, appMode: nextMode }));
    },
    [appMode, reader, updateSession]
  );

  // Typing preferences persisted per session & scope
  const activeCursorKey = useMemo(
    () =>
      buildTypingCursorKey(
        filter.selectedLessonIds,
        filter.importance,
        session.typingQuestionFilter
      ),
    [filter.importance, filter.selectedLessonIds, session.typingQuestionFilter]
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

  const isAnyModalOpen = settingsOpen || rangePickerOpen;

  // Global mode, range & theme shortcuts (Alt+1 Typing [Main], Alt+2 Voice Q&A [Sub], Alt+L Range, Alt+D Theme)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '1') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        handleSwitchMode('typing');
      } else if (e.key === '2') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        handleSwitchMode('study');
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

  // Keyboard navigation (Study Mode — 100% mouse-free)
  useEffect(() => {
    if (isAnyModalOpen || appMode !== 'study') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const k = e.key.toLowerCase();
      if (e.key === 'ArrowRight' || k === 'j') {
        e.preventDefault();
        handleStepCard('next');
      } else if (e.key === 'ArrowLeft' || k === 'k') {
        e.preventDefault();
        handleStepCard('prev');
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!isAnswerRevealed && !reader.isPlaying) {
          setIsAnswerRevealed(true);
        } else if (reader.isPlaying) {
          reader.togglePause();
        } else if (filteredCards.length > 0) {
          reader.startContinuous(safeIndex);
        }
      } else if (k === 'r' && currentCard) {
        e.preventDefault();
        reader.speakQuestion(currentCard);
      } else if (k === 'a' && currentCard) {
        e.preventDefault();
        setIsAnswerRevealed(true);
        reader.speakAnswer(currentCard);
      } else if (k === 's' && reader.isPlaying) {
        e.preventDefault();
        reader.stop();
      } else if (k === 'h') {
        e.preventDefault();
        handleUpdateSettings({ alwaysShowAnswer: !settings.alwaysShowAnswer });
      } else if (k === 'l') {
        e.preventDefault();
        openRangePicker();
      } else if (k === 't') {
        e.preventDefault();
        handleSwitchMode('typing');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    appMode,
    currentCard,
    filteredCards.length,
    handleStepCard,
    handleSwitchMode,
    handleUpdateSettings,
    isAnswerRevealed,
    isAnyModalOpen,
    openRangePicker,
    reader,
    safeIndex,
    settings.alwaysShowAnswer,
  ]);

  const numberedLessons = useMemo(
    () =>
      lessons.filter(
        (l): l is (typeof lessons)[number] & { lessonNumber: number } =>
          l.lessonNumber !== null
      ),
    [lessons]
  );

  const activeSingleCourse = useMemo(() => {
    if (filter.selectedLessonIds.length !== 1) return null;
    return (
      numberedLessons.find(
        (l) => l.lessonId === filter.selectedLessonIds[0]
      ) ?? null
    );
  }, [filter.selectedLessonIds, numberedLessons]);

  const nextStudyCourse = useMemo(() => {
    if (!activeSingleCourse) return null;
    const idx = numberedLessons.findIndex(
      (l) => l.lessonId === activeSingleCourse.lessonId
    );
    return idx >= 0 && idx + 1 < numberedLessons.length
      ? numberedLessons[idx + 1]
      : null;
  }, [activeSingleCourse, numberedLessons]);

  const canPrev =
    getPrevCardIndex(safeIndex, filteredCards.length, settings.loop) !== null;
  const canNext =
    getNextCardIndex(safeIndex, filteredCards.length, settings.loop) !== null;

  const isReadingQuestion = reader.phase === 'reading-question';
  const isThinkingPause = reader.phase === 'thinking-pause';
  const isReadingAnswer = reader.phase === 'reading-answer';
  const isNextPause = reader.phase === 'next-pause';

  const rangeSummary = formatSelectedLessonsSummary(
    filter.selectedLessonIds,
    lessons
  );

  const activeError =
    settings.engine === 'gemini'
      ? reader.ttsError
      : settings.engine === 'aivis'
        ? reader.aivisError
        : null;

  const isStudyMultiAnswer =
    currentCard !== null &&
    currentCard.questionType === 'term' &&
    Array.isArray(currentCard.answerParts) &&
    currentCard.answerParts.length >= 2;

  return (
    <div className="min-h-dvh w-full flex flex-col bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-150">
      {/* Quiet full-width top bar */}
      <header className="w-full px-4 sm:px-10 h-12 border-b border-slate-100 dark:border-slate-800/90 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {/* Mode Switch: Typing (Main) & Voice Q&A (Sub) */}
          <div
            role="tablist"
            aria-label="モード切替"
            className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 rounded-md shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'typing'}
              data-testid="mode-typing"
              onClick={() => handleSwitchMode('typing')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded text-xs transition-colors whitespace-nowrap shrink-0 ${
                appMode === 'typing'
                  ? 'bg-white text-slate-900 font-semibold shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 font-medium hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>タイピング</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'study'}
              data-testid="mode-study"
              onClick={() => handleSwitchMode('study')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                appMode === 'study'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>音声読み上げ</span>
            </button>
          </div>

          {appMode === 'study' && (
            <span
              data-testid="card-counter"
              className="font-mono text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0"
            >
              {formatCardCounter(safeIndex, filteredCards.length)}
            </span>
          )}
          {appMode === 'study' && reader.phase !== 'idle' && (
            <span
              data-testid="playback-phase"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 truncate"
            >
              {reader.isSynthesizing ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {reader.isPaused
                  ? '一時停止中'
                  : reader.isSynthesizing
                    ? '音声準備中...'
                    : isReadingQuestion
                      ? '問題を読上中'
                      : isThinkingPause
                        ? `答えまで ${reader.pauseRemainingSec.toFixed(1)}秒`
                        : isReadingAnswer
                          ? '答えを読上中'
                          : '次の問題へ'}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            data-testid="range-trigger"
            onClick={openRangePicker}
            className={`px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500 ${
              filter.selectedLessonIds.length > 0 || filter.importance !== 'all'
                ? 'text-blue-700 bg-blue-50 hover:bg-blue-100/80 dark:text-blue-300 dark:bg-blue-950/60 dark:hover:bg-blue-900/60'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-slate-800/80'
            }`}
          >
            範囲：{rangeSummary}
          </button>

          <button
            type="button"
            data-testid="theme-toggle"
            aria-label={theme === 'dark' ? 'ライトモードに切替' : 'ダークモードに切替'}
            title={theme === 'dark' ? 'ライトモードに切替 (Alt+D)' : 'ダークモードに切替 (Alt+D)'}
            onClick={handleToggleTheme}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-amber-300 dark:hover:bg-slate-800/80 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            aria-expanded={settingsOpen}
            onClick={() => openSettingsAt('audio')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>設定</span>
          </button>
        </div>
      </header>

      {/* Transient Notice / Error Line */}
      {(notice || activeError) && (
        <div
          role={activeError ? 'alert' : 'status'}
          className={`w-full px-5 sm:px-10 py-2 text-xs flex items-center justify-between gap-3 border-b ${
            activeError
              ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/60 dark:border-amber-900/70 dark:text-amber-200'
              : 'bg-blue-50 border-blue-200 text-blue-900 dark:bg-blue-950/60 dark:border-blue-900/70 dark:text-blue-200'
          }`}
        >
          <span>{activeError ?? notice}</span>
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              reader.clearTtsError();
            }}
            className="font-medium hover:underline shrink-0"
          >
            閉じる
          </button>
        </div>
      )}

      {/* Full-Viewport Question & Answer Stage */}
      <main className="flex-1 w-full px-6 sm:px-12 lg:px-20 py-6 sm:py-10 flex flex-col justify-center">
        {loading ? (
          <div className="w-full max-w-5xl mx-auto text-center py-12">
            <p className="text-base text-slate-500 dark:text-slate-400">読み込み中...</p>
          </div>
        ) : loadError ? (
          <div className="w-full max-w-5xl mx-auto text-center space-y-4 py-12">
            <p className="text-base text-slate-700 dark:text-slate-300">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadDefaultDeck()}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              再読み込み
            </button>
          </div>
        ) : !currentCard ? (
          <div className="w-full max-w-5xl mx-auto text-center space-y-4 py-12">
            <p className="font-reading text-xl font-bold text-slate-900 dark:text-slate-100">
              該当する問題がありません
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>範囲指定を解除</span>
            </button>
          </div>
        ) : appMode === 'typing' ? (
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
            typingSfx={settings.typingSfx}
            typingAutoSpeak={settings.typingAutoSpeak}
            isModalOpen={isAnyModalOpen}
            autoStart={autoStartTyping}
            onToggleTypingSfx={() =>
              handleUpdateSettings({ typingSfx: !settings.typingSfx })
            }
            onToggleTypingAutoSpeak={() =>
              handleUpdateSettings({ typingAutoSpeak: !settings.typingAutoSpeak })
            }
            onSwitchToStudy={() => handleSwitchMode('study')}
            onSpeakQuestion={(card) => reader.speakQuestion(card)}
            onSpeakAnswer={(card) => reader.speakAnswer(card)}
            onStopAudio={reader.stop}
            onOpenRange={openRangePicker}
          />
        ) : (
          <article
            aria-label="一問一答"
            className="w-full max-w-6xl mx-auto flex flex-col justify-center gap-6 sm:gap-10"
          >
            {/* Question */}
            <section
              className={`rounded-xl px-4 py-4 sm:px-7 sm:py-6 transition-colors duration-200 ${
                isReadingQuestion
                  ? 'bg-blue-50/80 dark:bg-blue-950/40'
                  : 'bg-transparent'
              }`}
            >
              <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-400 dark:text-slate-500">
                  <span className="font-bold tracking-widest">問題</span>
                  {currentCard.lessonNumber !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        授業{currentCard.lessonNumber} {currentCard.lessonTitle}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => reader.speakQuestion(currentCard)}
                  aria-label="問題を読み上げる"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-blue-400 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
                >
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <h1
                data-testid="question-text"
                className="font-reading text-2xl sm:text-4xl lg:text-[42px] font-bold text-slate-900 dark:text-slate-100 leading-[1.6] tracking-[0.015em]"
              >
                {currentCard.question}
              </h1>
            </section>

            {/* Full-Width Hairline Divider / Thinking Pause Progress */}
            <div className="h-[3px] w-full bg-slate-100 dark:bg-slate-800/90 rounded-full overflow-hidden">
              {(isThinkingPause || isNextPause) && (
                <div
                  aria-hidden="true"
                  className={`h-full origin-left transition-transform duration-75 ${
                    isThinkingPause
                      ? 'bg-blue-600 dark:bg-blue-500'
                      : 'bg-slate-400 dark:bg-slate-500'
                  }`}
                  style={{
                    transform: `scaleX(${Math.max(0.02, reader.pauseProgress)})`,
                  }}
                />
              )}
            </div>

            {/* Answer */}
            <section
              className={`rounded-xl px-4 py-4 sm:px-7 sm:py-6 transition-colors duration-200 ${
                isReadingAnswer
                  ? 'bg-blue-50/80 dark:bg-blue-950/45'
                  : 'bg-slate-50/80 dark:bg-slate-900/70'
              }`}
            >
              <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-400 dark:text-slate-500">
                  <span className="font-bold tracking-widest">答え</span>
                  {isStudyMultiAnswer && currentCard.answerParts && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-blue-700 dark:text-blue-400 font-medium">
                        複数回答（{currentCard.answerParts.length}つ）
                      </span>
                    </>
                  )}
                </div>
                {isAnswerRevealed && (
                  <button
                    type="button"
                    onClick={() => reader.speakAnswer(currentCard)}
                    aria-label="答えを読み上げる"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-blue-700 hover:bg-white dark:text-slate-400 dark:hover:text-blue-400 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
                  >
                    <Volume2 className="w-5 h-5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {isAnswerRevealed ? (
                isStudyMultiAnswer && currentCard.answerParts ? (
                  <div className="space-y-2">
                    <div
                      data-testid="answer-text"
                      className="flex flex-wrap items-baseline gap-x-6 gap-y-2"
                    >
                      {currentCard.answerParts.map((part, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-baseline gap-1.5 font-reading text-2xl sm:text-4xl lg:text-[38px] font-bold text-blue-950 dark:text-blue-100 leading-[1.5]"
                        >
                          <span className="font-mono text-lg sm:text-xl text-blue-700 dark:text-blue-400">
                            {getCircledNumber(idx)}
                          </span>
                          <span>{part.text}</span>
                        </span>
                      ))}
                    </div>
                    <p
                      data-testid="answer-reading"
                      className="text-sm sm:text-base font-medium text-slate-500 dark:text-slate-400"
                    >
                      {currentCard.answerParts
                        .map((part, idx) => `${getCircledNumber(idx)}${part.reading}`)
                        .join('　')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p
                      data-testid="answer-text"
                      className="font-reading text-2xl sm:text-4xl lg:text-[40px] font-bold text-blue-950 dark:text-blue-100 leading-[1.55] tracking-[0.015em]"
                    >
                      {currentCard.answer}
                    </p>
                    {currentCard.questionType === 'term' &&
                      currentCard.reading &&
                      currentCard.reading !== currentCard.answer && (
                        <p
                          data-testid="answer-reading"
                          className="text-sm sm:text-base font-medium text-slate-500 dark:text-slate-400"
                        >
                          {currentCard.reading}
                        </p>
                      )}
                    {currentCard.aliases && currentCard.aliases.length > 0 && (
                      <p
                        data-testid="study-answer-aliases"
                        className="text-sm sm:text-base font-medium text-blue-700 dark:text-blue-400 pt-1"
                      >
                        別名：
                        {currentCard.aliases
                          .map((a) => `${a.text}（${a.reading}）`)
                          .join(' / ')}
                      </p>
                    )}
                  </div>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAnswerRevealed(true)}
                  className="w-full min-h-[72px] rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/30 transition-colors flex items-center justify-center gap-2 px-4 py-4 text-sm sm:text-base font-medium text-slate-600 dark:text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
                >
                  <Eye className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <span>答えを表示</span>
                </button>
              )}
            </section>
          </article>
        )}
      </main>

      {/* Quiet Bottom Transport Bar (Study Mode only) */}
      {appMode === 'study' && (
        <footer className="w-full px-5 sm:px-10 py-3.5 border-t border-slate-100 dark:border-slate-800/90 bg-white dark:bg-slate-950 shrink-0">
          <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={!canPrev}
              onClick={() => handleStepCard('prev')}
              className="inline-flex items-center justify-center gap-1 px-4 py-2 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>前へ</span>
            </button>

            <div className="flex items-center gap-2">
              {!reader.isPlaying ? (
                <button
                  type="button"
                  disabled={filteredCards.length === 0}
                  onClick={() => reader.startContinuous(safeIndex)}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2 min-h-[42px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-medium hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-700 dark:focus-visible:ring-offset-slate-950"
                >
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>再生</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={reader.togglePause}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[42px] rounded-lg bg-blue-700 dark:bg-blue-600 text-white text-sm font-medium hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-700 dark:focus-visible:ring-offset-slate-950"
                  >
                    {reader.isPaused ? (
                      <>
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                        <span>再開</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-4 h-4" aria-hidden="true" />
                        <span>一時停止</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={reader.stop}
                    aria-label="再生を停止"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>停止</span>
                  </button>
                </>
              )}
            </div>

            {!canNext && activeSingleCourse ? (
              <button
                type="button"
                onClick={() =>
                  handleSelectLessonIds(
                    nextStudyCourse ? [nextStudyCourse.lessonId] : []
                  )
                }
                className="inline-flex items-center justify-center gap-1 px-4 py-2 min-h-[42px] rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-sm font-bold text-blue-800 dark:text-blue-200 hover:bg-blue-100/80 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
              >
                <span>
                  {nextStudyCourse
                    ? `授業${nextStudyCourse.lessonNumber}へ`
                    : '全範囲へ'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canNext}
                onClick={() => handleStepCard('next')}
                className="inline-flex items-center justify-center gap-1 px-4 py-2 min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
              >
                <span>次へ</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </footer>
      )}

      {/* Visual Course & Range Picker Modal */}
      <RangePickerModal
        isOpen={rangePickerOpen}
        onClose={() => setRangePickerOpen(false)}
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
        lessons={lessons}
        voices={reader.voices}
        speechSupported={reader.speechSupported}
        ttsError={reader.ttsError}
        aivisSpeakers={reader.aivisSpeakers}
        aivisStatus={reader.aivisStatus}
        aivisError={reader.aivisError}
        onConnectAivis={(urlOverride) => void reader.connectAivis(urlOverride)}
        filteredCount={filteredCards.length}
        totalCount={allCards.length}
        deckLabel={deckLabel}
        isCustomDeck={isCustomDeck}
        onReshuffle={() => {
          reader.stop();
          setShuffleSeed((s) => s + 1);
          setCurrentIndex(0);
        }}
        onImportTsv={handleImportTsv}
        onRestoreDefaultDeck={handleRestoreDefaultDeck}
        totalClearedCount={progress.totalCleared}
        recordedCardCount={Object.keys(progress.cardRecords).length}
        onExportProgressBackup={handleExportProgressBackup}
        onImportProgressBackup={handleImportProgressBackup}
        onResetProgress={handleResetProgress}
      />
    </div>
  );
}
