import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  RotateCcw,
  SlidersHorizontal,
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
import { EducationalGuideModal } from './components/EducationalGuideModal';
import { LearningProgressStage } from './components/LearningProgressStage';
import { RangePickerModal } from './components/RangePickerModal';
import { RankingsStage } from './components/RankingsStage';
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

  // Persistent learning progress & full session state (auto-saved on every action)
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<'audio' | 'range'>('audio');
  const [rangePickerOpen, setRangePickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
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
        }));
        return next;
      });
    },
    [updateSession]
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
    }));
  }, [updateSession]);

  const handleImportTsv = useCallback(
    (fileName: string, content: string) => {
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
      }));
      setNotice(`${fileName} から ${sorted.length}問を読み込みました`);
    },
    [updateSession]
  );

  const handleRestoreDefaultDeck = useCallback(() => {
    setFilter(DEFAULT_FILTER);
    updateSession((s) => ({
      ...s,
      selectedLessonIds: [],
      importance: 'all',
    }));
    void loadDefaultDeck();
    setNotice('標準教材へ戻しました');
  }, [loadDefaultDeck, updateSession]);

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
      a.download = `typle-progress-${dateStr}.json`;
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
      updateSession((prev) => ({ ...prev, appMode: nextMode }));
    },
    [appMode, updateSession]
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

  const isAnyModalOpen = settingsOpen || rangePickerOpen || guideOpen;

  // Global mode, range & theme shortcuts (Alt+1 Typing, Alt+2 Review, Alt+3 Progress, Alt+4 Rankings, Alt+L Range, Alt+D Theme)
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === '1') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        handleSwitchMode('typing');
      } else if (e.key === '2') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        handleSwitchMode('review');
      } else if (e.key === '3') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        handleSwitchMode('progress');
      } else if (e.key === '4') {
        e.preventDefault();
        setSettingsOpen(false);
        setRangePickerOpen(false);
        setGuideOpen(false);
        handleSwitchMode('rankings');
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
    lessons
  );

  return (
    <div className="min-h-dvh w-full flex flex-col bg-[#F7F8F5] text-[#202124] dark:bg-[#121417] dark:text-[#F3F4F2] transition-colors duration-150">
      {/* TYPLE 3-Zone Minimal Top Navigation Bar */}
      <header className="w-full border-b border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5]/95 dark:bg-[#121417]/95 backdrop-blur-xs sticky top-0 z-30 shrink-0">
        <div className="w-full max-w-5xl mx-auto px-5 sm:px-8 h-13 sm:h-14 flex items-center justify-between sm:grid sm:grid-cols-[1fr_auto_1fr] gap-4 sm:gap-8">
          {/* Zone 1: Single-Element Brand Wordmark */}
          <div className="flex items-center justify-self-start">
            <button
              type="button"
              data-testid="brand-wordmark"
              onClick={() => handleSwitchMode('typing')}
              className="font-display text-lg sm:text-xl font-extrabold tracking-[-0.04em] text-[#202124] dark:text-[#F3F4F2] hover:opacity-75 transition-opacity whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] rounded"
            >
              TYPLE
            </button>
          </div>

          {/* Zone 2 (Tablet/Desktop >= 640px): Optically Centered 4-Tab Navigation */}
          <nav
            role="tablist"
            aria-label="メインナビゲーション"
            className="hidden sm:flex items-stretch justify-self-center h-full gap-6 md:gap-8"
          >
            {(
              [
                { id: 'typing', label: 'タイピング', testId: 'mode-typing' },
                {
                  id: 'review',
                  label: '復習',
                  badge: reviewDueCount > 0 ? reviewDueCount : undefined,
                  testId: 'mode-review',
                },
                { id: 'progress', label: '進捗', testId: 'mode-progress' },
                { id: 'rankings', label: 'ランキング', testId: 'mode-rankings' },
              ] as const
            ).map((item) => {
              const active = appMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={item.testId}
                  onClick={() => handleSwitchMode(item.id)}
                  className={`relative inline-flex items-center gap-1.5 h-full px-1 text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] rounded-xs ${
                    active
                      ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                      : 'font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                  }`}
                >
                  <span>{item.label}</span>
                  {'badge' in item && item.badge !== undefined && (
                    <span
                      data-testid="nav-review-due-count"
                      className="font-mono text-[11px] font-bold text-[#B8421B] dark:text-[#FF885E] tabular-nums"
                    >
                      {item.badge}
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Clean Utility Action */}
          <div className="flex items-center justify-self-end">
            <button
              type="button"
              data-testid="settings-trigger"
              aria-expanded={settingsOpen}
              onClick={() => openSettingsAt('audio')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold text-[#5F6368] hover:text-[#202124] hover:bg-[#EEF0EB] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2] dark:hover:bg-[#1A1D22] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5]"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>設定</span>
            </button>
          </div>
        </div>

        {/* Mobile Secondary Nav Bar (< 640px): Even 4-column tabs with flush active indicator */}
        <nav
          aria-label="モバイルナビゲーション"
          className="sm:hidden w-full px-3 h-10 border-t border-[#E8EAE6]/80 dark:border-[#2A2E35]/80 grid grid-cols-4"
        >
          {(
            [
              { id: 'typing', label: 'タイピング', testId: 'mobile-mode-typing' },
              {
                id: 'review',
                label: '復習',
                badge: reviewDueCount > 0 ? reviewDueCount : undefined,
                testId: 'mobile-mode-review',
              },
              { id: 'progress', label: '進捗', testId: 'mobile-mode-progress' },
              { id: 'rankings', label: 'ランキング', testId: 'mobile-mode-rankings' },
            ] as const
          ).map((item) => {
            const active = appMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => handleSwitchMode(item.id)}
                className={`relative inline-flex items-center justify-center gap-1 h-full text-xs transition-colors whitespace-nowrap ${
                  active
                    ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                    : 'font-medium text-[#5F6368] dark:text-[#9AA0A6]'
                }`}
              >
                <span>{item.label}</span>
                {'badge' in item && item.badge !== undefined && (
                  <span className="font-mono text-[10px] font-bold text-[#B8421B] dark:text-[#FF885E] tabular-nums">
                    {item.badge}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </header>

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
        {loading ? (
          <div className="w-full max-w-4xl mx-auto text-center py-12">
            <p className="text-base text-[#5F6368] dark:text-[#9AA0A6]">読み込み中...</p>
          </div>
        ) : loadError ? (
          <div className="w-full max-w-4xl mx-auto text-center space-y-4 py-12">
            <p className="text-base text-[#5F6368] dark:text-[#9AA0A6]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadDefaultDeck()}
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
        ) : appMode === 'rankings' ? (
          <RankingsStage
            progress={progress}
            onStartTyping={() => handleSwitchMode('typing')}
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
            typingSfx={settings.typingSfx}
            isModalOpen={isAnyModalOpen}
            autoStart={autoStartTyping}
            reviewDueCount={reviewDueCount}
            onSwitchToReview={() => handleSwitchMode('review')}
            onToggleTypingSfx={() =>
              handleUpdateSettings({ typingSfx: !settings.typingSfx })
            }
            onOpenRange={openRangePicker}
          />
        )}
      </main>

      {/* Quiet Institutional Educational Footer */}
      <footer
        aria-label="教材情報"
        data-testid="educational-footer"
        className="w-full border-t border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] shrink-0"
      >
        <div className="w-full max-w-5xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#5F6368] dark:text-[#9AA0A6]">
          <div className="space-y-0.5">
            <p className="font-semibold text-[#202124] dark:text-[#E5E7EB]">
              TYPLE — 高等学校「歴史総合」一問一答・キーボード学習教材
            </p>
            <p className="text-[11px] leading-relaxed">
              定期考査・基礎定着用の無料教育ツール（アカウント登録不要・広告なし・学習履歴は端末ブラウザ内のみに保存）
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
        totalCards={allCards.length}
        lessonCount={lessons.length}
      />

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
        filteredCount={filteredCards.length}
        totalCount={allCards.length}
        deckLabel={deckLabel}
        isCustomDeck={isCustomDeck}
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
