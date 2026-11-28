import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AivisSpeakerStyle,
  AudioSettings,
  FilterState,
  GeminiVoiceName,
  LessonSummary,
  PlaybackMode,
  SpeechEngine,
} from '../types/qa';
import type {
  AivisConnectionStatus,
  VoiceOption,
} from '../hooks/useSpeechReader';
import {
  formatSelectedLessonsSummary,
  selectLessonRange,
  toggleLessonSelection,
} from '../utils/studyEngine';
import { GEMINI_VOICE_OPTIONS } from '../utils/geminiTts';
import { playSfxPreview } from '../utils/typingSfx';

interface SettingsDrawerProps {
  isOpen: boolean;
  focusSection?: 'audio' | 'range';
  onClose: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  settings: AudioSettings;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  filter: FilterState;
  onUpdateFilter: (patch: Partial<FilterState>) => void;
  onResetFilters: () => void;
  lessons: LessonSummary[];
  voices: VoiceOption[];
  speechSupported: boolean;
  ttsError: string | null;
  aivisSpeakers: AivisSpeakerStyle[];
  aivisStatus: AivisConnectionStatus;
  aivisError: string | null;
  onConnectAivis: (urlOverride?: string) => void;
  filteredCount: number;
  totalCount: number;
  deckLabel: string;
  isCustomDeck: boolean;
  onReshuffle: () => void;
  onImportTsv: (fileName: string, content: string) => void;
  onRestoreDefaultDeck: () => void;
  totalClearedCount: number;
  recordedCardCount: number;
  onExportProgressBackup: () => void;
  onImportProgressBackup: (rawJson: string) => void;
  onResetProgress: () => void;
}

const ENGINE_OPTIONS: { id: SpeechEngine; label: string }[] = [
  { id: 'gemini', label: '高精度AI' },
  { id: 'aivis', label: 'AivisSpeech' },
  { id: 'browser', label: 'ブラウザ' },
];

const MODE_OPTIONS: { id: PlaybackMode; label: string }[] = [
  { id: 'qa-pause', label: '問題→間→答え' },
  { id: 'qa-direct', label: '問題→答え' },
  { id: 'question-only', label: '問題のみ' },
];

const IMPORTANCE_OPTIONS: { id: FilterState['importance']; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: '最重要', label: '最重要' },
  { id: '重要', label: '重要' },
];

export function SettingsDrawer({
  isOpen,
  focusSection = 'audio',
  onClose,
  theme = 'light',
  onToggleTheme,
  settings,
  onUpdateSettings,
  filter,
  onUpdateFilter,
  onResetFilters,
  lessons,
  voices,
  speechSupported,
  ttsError,
  aivisSpeakers,
  aivisStatus,
  aivisError,
  onConnectAivis,
  filteredCount,
  totalCount,
  deckLabel,
  isCustomDeck,
  onReshuffle,
  onImportTsv,
  onRestoreDefaultDeck,
  totalClearedCount,
  recordedCardCount,
  onExportProgressBackup,
  onImportProgressBackup,
  onResetProgress,
}: SettingsDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const rangeSectionRef = useRef<HTMLDivElement | null>(null);
  const lessonTagRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const numberedLessons = useMemo(
    () =>
      lessons.filter(
        (l): l is LessonSummary & { lessonNumber: number } =>
          l.lessonNumber !== null
      ),
    [lessons]
  );

  const minLessonNum = numberedLessons[0]?.lessonNumber ?? 1;
  const maxLessonNum =
    numberedLessons[numberedLessons.length - 1]?.lessonNumber ?? minLessonNum;

  const [rangeStart, setRangeStart] = useState<number>(minLessonNum);
  const [rangeEnd, setRangeEnd] = useState<number>(maxLessonNum);

  useEffect(() => {
    setRangeStart(minLessonNum);
    setRangeEnd(maxLessonNum);
  }, [minLessonNum, maxLessonNum]);

  useEffect(() => {
    if (!isOpen) return;
    if (focusSection === 'range') {
      rangeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => {
        lessonTagRefs.current[0]?.focus();
      }, 30);
    }
  }, [focusSection, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
        e.preventDefault();
        onUpdateFilter({ selectedLessonIds: [] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, onUpdateFilter]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportTsv(file.name, reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleBackupFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportProgressBackup(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const hasActiveFilter =
    filter.selectedLessonIds.length > 0 ||
    filter.importance !== 'all' ||
    filter.searchQuery.trim() !== '';

  const selectedSummary = formatSelectedLessonsSummary(
    filter.selectedLessonIds,
    lessons
  );

  const handleApplyLessonRange = () => {
    const ids = selectLessonRange(lessons, rangeStart, rangeEnd);
    onUpdateFilter({ selectedLessonIds: ids });
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      {/* Subtle Backdrop */}
      <button
        type="button"
        aria-label="設定パネルを閉じる"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/25 dark:bg-black/65 backdrop-blur-[1px]"
      />

      {/* Compact Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="設定"
        className="relative z-10 w-full max-w-[380px] h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-xl"
      >
        <div className="flex items-center justify-between px-4 h-12 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {/* Theme Switcher */}
          {onToggleTheme && (
            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                  表示テーマ
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Alt+D でも切り替え可能
                </span>
              </div>
              <div
                role="group"
                aria-label="表示テーマ切替"
                className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={theme === 'light'}
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ライト</span>
                </button>
                <button
                  type="button"
                  aria-pressed={theme === 'dark'}
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-slate-700 text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ダーク</span>
                </button>
              </div>
            </div>
          )}

          {/* Typing Sound Effects & Volume (Main Feature) */}
          <div className="p-4 space-y-3" data-testid="settings-typing-sfx">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                タイピング効果音
              </span>
              <button
                type="button"
                data-testid="settings-sfx-preview-btn"
                disabled={!settings.typingSfx}
                onClick={() => playSfxPreview()}
                className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>試し聴き</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.typingSfx}
                  onChange={(e) =>
                    onUpdateSettings({ typingSfx: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>効果音を鳴らす</span>
              </label>

              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.typingAutoSpeak}
                  onChange={(e) =>
                    onUpdateSettings({ typingAutoSpeak: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>出題時に問題を読み上げ</span>
              </label>
            </div>

            <div className={!settings.typingSfx ? 'opacity-45' : undefined}>
              <div className="flex items-center justify-between text-[11px]">
                <label
                  htmlFor="slider-sfx-volume"
                  className="font-medium text-slate-700 dark:text-slate-300"
                >
                  効果音の音量
                </label>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                  {Math.round(settings.typingSfxVolume * 100)}%
                </span>
              </div>
              <input
                id="slider-sfx-volume"
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                disabled={!settings.typingSfx}
                value={settings.typingSfxVolume}
                onChange={(e) =>
                  onUpdateSettings({
                    typingSfxVolume: Number.parseFloat(e.target.value),
                  })
                }
                className="study-slider w-full"
              />
            </div>
          </div>

          {/* Lesson Number Tag Range Selection (Top Priority for Quick Access) */}
          <div ref={rangeSectionRef} className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                授業番号で範囲指定（{filteredCount} / {totalCount}問）
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  すべて解除
                </button>
              )}
            </div>

            {numberedLessons.length > 0 && (
              <div className="space-y-2">
                {/* Quick From -> To Range Bar */}
                <div className="flex items-center gap-1.5">
                  <select
                    id="range-lesson-start"
                    aria-label="開始授業番号"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(Number(e.target.value))}
                    className="flex-1 min-w-0 min-h-[34px] px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
                  >
                    {numberedLessons.map((l) => (
                      <option key={l.lessonId} value={l.lessonNumber}>
                        授業{l.lessonNumber}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0">
                    〜
                  </span>
                  <select
                    id="range-lesson-end"
                    aria-label="終了授業番号"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(Number(e.target.value))}
                    className="flex-1 min-w-0 min-h-[34px] px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
                  >
                    {numberedLessons.map((l) => (
                      <option key={l.lessonId} value={l.lessonNumber}>
                        授業{l.lessonNumber}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleApplyLessonRange}
                    className="px-3 py-1.5 min-h-[34px] rounded-md bg-blue-700 dark:bg-blue-600 text-white text-xs font-medium hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    範囲適用
                  </button>
                </div>

                {/* Clickable Lesson Number Tag Grid */}
                <div
                  role="group"
                  aria-label="授業番号タグ選択"
                  className="grid grid-cols-5 gap-1.5"
                >
                  {lessons.map((lesson, idx) => {
                    const isSelected = filter.selectedLessonIds.includes(
                      lesson.lessonId
                    );
                    const tagLabel =
                      lesson.lessonNumber !== null
                        ? `${lesson.lessonNumber}`
                        : lesson.lessonTitle;
                    const tooltip =
                      lesson.lessonNumber !== null
                        ? `授業${lesson.lessonNumber}：${lesson.lessonTitle}（${lesson.totalCount}問）`
                        : `${lesson.lessonTitle}（${lesson.totalCount}問）`;
                    return (
                      <button
                        key={lesson.lessonId}
                        ref={(el) => {
                          lessonTagRefs.current[idx] = el;
                        }}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`授業${tagLabel}`}
                        title={tooltip}
                        data-testid={`lesson-tag-${lesson.lessonId}`}
                        onKeyDown={(e) => {
                          let nextIdx: number | null = null;
                          if (e.key === 'ArrowRight') nextIdx = Math.min(lessons.length - 1, idx + 1);
                          else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, idx - 1);
                          else if (e.key === 'ArrowDown') nextIdx = Math.min(lessons.length - 1, idx + 5);
                          else if (e.key === 'ArrowUp') nextIdx = Math.max(0, idx - 5);
                          if (nextIdx !== null) {
                            e.preventDefault();
                            lessonTagRefs.current[nextIdx]?.focus();
                          }
                        }}
                        onClick={() =>
                          onUpdateFilter({
                            selectedLessonIds: toggleLessonSelection(
                              filter.selectedLessonIds,
                              lesson.lessonId
                            ),
                          })
                        }
                        className={`px-1.5 py-1.5 min-h-[32px] rounded-md border text-xs font-medium tabular-nums transition-colors duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500 ${
                          isSelected
                            ? 'bg-blue-700 dark:bg-blue-600 border-blue-700 dark:border-blue-600 text-white'
                            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/40'
                        }`}
                      >
                        {tagLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span data-testid="selected-range-summary">
                    選択中：
                    <strong className="font-semibold text-slate-800 dark:text-slate-100">
                      {selectedSummary}
                    </strong>
                    <span className="ml-1.5 text-slate-400 dark:text-slate-500 hidden sm:inline">
                      （↑↓←→移動 · Space切替 · Esc閉じる）
                    </span>
                  </span>
                  {filter.selectedLessonIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onUpdateFilter({ selectedLessonIds: [] })}
                      className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
                    >
                      全範囲に戻す
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Importance & Keyword */}
            <div className="grid grid-cols-1 gap-2.5 pt-1">
              <div>
                <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  重要度
                </span>
                <div
                  role="group"
                  aria-label="重要度フィルター"
                  className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
                >
                  {IMPORTANCE_OPTIONS.map((opt) => {
                    const active = filter.importance === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateFilter({ importance: opt.id })}
                        className={`px-2 py-1 min-h-[28px] text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="filter-search"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  キーワード絞り込み
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="filter-search"
                    type="search"
                    value={filter.searchQuery}
                    onChange={(e) => onUpdateFilter({ searchQuery: e.target.value })}
                    placeholder="用語・人物・年号..."
                    className="w-full min-h-[34px] pl-8 pr-8 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
                  />
                  {filter.searchQuery && (
                    <button
                      type="button"
                      aria-label="検索キーワードをクリア"
                      onClick={() => onUpdateFilter({ searchQuery: '' })}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Audio Engine & Voice (Sub-Feature: Voice Q&A) */}
          <div className="p-4 space-y-3">
            <div>
              <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                音声読み上げ（サブ機能）
              </span>
              <div
                role="group"
                aria-label="音声エンジン切替"
                className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                {ENGINE_OPTIONS.map((opt) => {
                  const active = settings.engine === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ engine: opt.id })}
                      className={`px-2 py-1.5 min-h-[30px] text-xs font-medium rounded transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {settings.engine === 'gemini' ? (
              <div className="space-y-2">
                <div>
                  <label
                    htmlFor="select-gemini-voice"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    声質（Gemini 高精度日本語音声）
                  </label>
                  <select
                    id="select-gemini-voice"
                    value={settings.geminiVoice}
                    onChange={(e) =>
                      onUpdateSettings({
                        geminiVoice: e.target.value as GeminiVoiceName,
                      })
                    }
                    className="w-full min-h-[34px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
                  >
                    {GEMINI_VOICE_OPTIONS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  歴史用語や固有名詞を自然に読み上げ、連続再生時は次の音声を自動で先読みします。
                </p>
                {ttsError && (
                  <div
                    data-testid="gemini-tts-error"
                    role="alert"
                    className="rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-1.5"
                  >
                    <AlertCircle
                      className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400"
                      aria-hidden="true"
                    />
                    <span>{ttsError}</span>
                  </div>
                )}
              </div>
            ) : settings.engine === 'aivis' ? (
              <div className="space-y-2">
                <div>
                  <label
                    htmlFor="input-aivis-url"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    AivisSpeech Engine URL
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="input-aivis-url"
                      type="url"
                      value={settings.aivisUrl}
                      onChange={(e) => onUpdateSettings({ aivisUrl: e.target.value })}
                      placeholder="http://127.0.0.1:10101"
                      className="flex-1 min-w-0 min-h-[34px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      disabled={aivisStatus === 'connecting'}
                      onClick={() => onConnectAivis(settings.aivisUrl)}
                      aria-label="AivisSpeech Engine に接続して話者を取得"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          aivisStatus === 'connecting' ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span>接続</span>
                    </button>
                  </div>
                </div>

                {aivisStatus === 'connected' && (
                  <div
                    data-testid="aivis-status"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>接続済み（{aivisSpeakers.length}スタイル取得）</span>
                  </div>
                )}

                {aivisStatus === 'error' && aivisError && (
                  <div
                    data-testid="aivis-error"
                    role="alert"
                    className="rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 px-2.5 py-2 text-[11px] text-amber-900 dark:text-amber-200 space-y-1"
                  >
                    <div className="flex items-start gap-1.5">
                      <AlertCircle
                        className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400"
                        aria-hidden="true"
                      />
                      <span>{aivisError}</span>
                    </div>
                    <details className="text-slate-700 dark:text-slate-300 pt-0.5">
                      <summary className="cursor-pointer font-medium text-amber-900 dark:text-amber-200 hover:underline">
                        接続手順を確認
                      </summary>
                      <p className="mt-1 leading-relaxed text-[11px]">
                        AivisSpeech Engine（ポート 10101）を起動し、CORS許可設定（
                        <code className="font-mono bg-white dark:bg-slate-900 px-1 rounded border border-amber-200 dark:border-amber-800">
                          --cors_policy_mode all
                        </code>
                        ）を有効にして「接続」を押してください。
                      </p>
                    </details>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="select-aivis-speaker"
                    className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                  >
                    話者・スタイル
                  </label>
                  <select
                    id="select-aivis-speaker"
                    value={settings.aivisSpeakerId ?? ''}
                    disabled={aivisSpeakers.length === 0}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) {
                        onUpdateSettings({ aivisSpeakerId: val });
                      }
                    }}
                    className="w-full min-h-[34px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500 disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                  >
                    {aivisSpeakers.length === 0 ? (
                      <option value="">接続すると話者一覧が表示されます</option>
                    ) : (
                      aivisSpeakers.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="select-voice"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  ブラウザ音声（日本語）
                </label>
                <select
                  id="select-voice"
                  value={settings.voiceURI}
                  disabled={!speechSupported || voices.length === 0}
                  onChange={(e) => onUpdateSettings({ voiceURI: e.target.value })}
                  className="w-full min-h-[34px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-700 dark:focus:ring-blue-500 disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-500"
                >
                  {voices.length === 0 ? (
                    <option value="">ブラウザ標準音声（日本語）</option>
                  ) : (
                    voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {/* Playback Pattern */}
            <div>
              <span className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                読み上げパターン
              </span>
              <div
                role="group"
                aria-label="読み上げパターン"
                className="grid grid-cols-3 gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                {MODE_OPTIONS.map((opt) => {
                  const active = settings.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ mode: opt.id })}
                      className={`px-1.5 py-1 min-h-[30px] text-[11px] font-medium rounded transition-colors whitespace-nowrap truncate ${
                        active
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="slider-rate"
                    className="font-medium text-slate-700 dark:text-slate-300"
                  >
                    読み上げ速度
                  </label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {settings.rate.toFixed(1)}x
                  </span>
                </div>
                <input
                  id="slider-rate"
                  type="range"
                  min={0.7}
                  max={2.0}
                  step={0.1}
                  value={settings.rate}
                  onChange={(e) =>
                    onUpdateSettings({ rate: Number.parseFloat(e.target.value) })
                  }
                  className="study-slider w-full"
                />
              </div>

              <div className={settings.mode !== 'qa-pause' ? 'opacity-45' : undefined}>
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="slider-think"
                    className="font-medium text-slate-700 dark:text-slate-300"
                  >
                    答えまでの間
                  </label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {settings.thinkingPauseSec.toFixed(1)}秒
                  </span>
                </div>
                <input
                  id="slider-think"
                  type="range"
                  min={0.5}
                  max={8.0}
                  step={0.5}
                  disabled={settings.mode !== 'qa-pause'}
                  value={settings.thinkingPauseSec}
                  onChange={(e) =>
                    onUpdateSettings({
                      thinkingPauseSec: Number.parseFloat(e.target.value),
                    })
                  }
                  className="study-slider w-full"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="slider-next"
                    className="font-medium text-slate-700 dark:text-slate-300"
                  >
                    次の問題までの間
                  </label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {settings.nextCardPauseSec.toFixed(1)}秒
                  </span>
                </div>
                <input
                  id="slider-next"
                  type="range"
                  min={0.5}
                  max={5.0}
                  step={0.5}
                  value={settings.nextCardPauseSec}
                  onChange={(e) =>
                    onUpdateSettings({
                      nextCardPauseSec: Number.parseFloat(e.target.value),
                    })
                  }
                  className="study-slider w-full"
                />
              </div>
            </div>

            {/* Checkboxes */}
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 text-[11px] text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.shuffle}
                  onChange={(e) => onUpdateSettings({ shuffle: e.target.checked })}
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>シャッフル</span>
              </label>

              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.loop}
                  onChange={(e) => onUpdateSettings({ loop: e.target.checked })}
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>ループ再生</span>
              </label>

              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={!settings.alwaysShowAnswer}
                  onChange={(e) =>
                    onUpdateSettings({ alwaysShowAnswer: !e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>答えを隠して出題</span>
              </label>

              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.naturalSpeechCleanup}
                  onChange={(e) =>
                    onUpdateSettings({ naturalSpeechCleanup: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-blue-700 accent-blue-600"
                />
                <span>読み上げ整形</span>
              </label>
            </div>

            {settings.shuffle && (
              <button
                type="button"
                onClick={onReshuffle}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[32px] rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Shuffle className="w-3 h-3" aria-hidden="true" />
                <span>出題順を再シャッフル</span>
              </button>
            )}
          </div>

          {/* Progress Backup & Persistence Management */}
          <div className="p-4 space-y-2.5" data-testid="settings-progress-backup">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                学習進捗の保存・バックアップ
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {recordedCardCount}問記録 · 累計{totalClearedCount}回
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              1問クリアごとに自動保存されます。別端末への引き継ぎや念のための退避にJSONファイルで保存・復元できます。
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="export-progress-btn"
                onClick={onExportProgressBackup}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>進捗を保存（JSON）</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleBackupFileChange}
                className="hidden"
                aria-label="バックアップJSONから復元"
              />
              <button
                type="button"
                data-testid="import-progress-btn"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>復元</span>
              </button>
            </div>
            {recordedCardCount > 0 && (
              <div className="pt-1">
                {!confirmingReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-slate-500 hover:text-rose-700 dark:hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>学習記録をリセット</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-rose-700 dark:text-rose-400 font-medium">
                      すべての進捗を消去しますか？
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onResetProgress();
                        setConfirmingReset(false);
                      }}
                      className="px-2 py-0.5 rounded bg-rose-600 text-white font-medium hover:bg-rose-700"
                    >
                      消去
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(false)}
                      className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      やめる
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Deck Data Import */}
          <div className="p-4">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
                title={deckLabel}
              >
                {deckLabel}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.tsv,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                  aria-label="TSVファイルを読み込む"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  <span>TSV読込</span>
                </button>
                {isCustomDeck && (
                  <button
                    type="button"
                    onClick={onRestoreDefaultDeck}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>戻す</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
