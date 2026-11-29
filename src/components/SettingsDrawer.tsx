import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderKanban,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AudioSettings,
  FilterState,
  LessonSummary,
  MaterialSource,
  UnitPrefix,
} from '../types/qa';
import {
  formatSelectedLessonsSummary,
  formatUnitLabel,
  formatUnitNoun,
  selectLessonRange,
  toggleLessonSelection,
} from '../utils/studyEngine';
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
  unitPrefix?: UnitPrefix;
  lessons: LessonSummary[];
  filteredCount: number;
  totalCount: number;
  deckLabel: string;
  isCustomDeck: boolean;
  onOpenMaterials?: (initialTab?: MaterialSource) => void;
  onOpenDeckStudio: (tab?: 'editor' | 'import') => void;
  onEditActiveCustomDeck?: () => void;
  totalClearedCount: number;
  recordedCardCount: number;
  onExportProgressBackup: () => void;
  onImportProgressBackup: (rawJson: string) => void;
  onResetProgress: () => void;
}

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
  unitPrefix = '授業',
  lessons,
  filteredCount,
  totalCount,
  deckLabel,
  isCustomDeck,
  onOpenMaterials,
  onOpenDeckStudio,
  onEditActiveCustomDeck,
  totalClearedCount,
  recordedCardCount,
  onExportProgressBackup,
  onImportProgressBackup,
  onResetProgress,
}: SettingsDrawerProps) {
  const unitNoun = formatUnitNoun(unitPrefix);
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
    setConfirmingReset(false);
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
    lessons,
    unitPrefix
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
        className="fixed inset-0 bg-[#121417]/25 dark:bg-black/65 backdrop-blur-[1px]"
      />

      {/* Compact Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="設定"
        className="relative z-10 w-full max-w-[380px] h-full bg-white dark:bg-[#1A1D22] border-l border-[#E8EAE6] dark:border-[#2A2E35] flex flex-col overflow-hidden shadow-xl"
      >
        <div className="flex items-center justify-between px-4 h-12 border-b border-[#E8EAE6] dark:border-[#2A2E35] shrink-0">
          <h2 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
            設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#E8EAE6] dark:divide-[#2A2E35]">
          {/* Theme Switcher */}
          {onToggleTheme && (
            <div className="p-4 flex items-center justify-between gap-3">
              <div>
                <span className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                  表示テーマ
                </span>
                <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                  Alt+D でも切り替え可能
                </span>
              </div>
              <div
                role="group"
                aria-label="表示テーマ切替"
                className="inline-flex items-center p-0.5 bg-[#EEF0EB] dark:bg-[#121417] rounded-lg shrink-0"
              >
                <button
                  type="button"
                  data-testid="theme-light"
                  aria-pressed={theme === 'light'}
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'light'
                      ? 'bg-white text-[#202124] shadow-xs font-bold'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ライト</span>
                </button>
                <button
                  type="button"
                  data-testid="theme-dark"
                  aria-pressed={theme === 'dark'}
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    theme === 'dark'
                      ? 'bg-[#242830] text-[#F3F4F2] shadow-xs font-bold'
                      : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>ダーク</span>
                </button>
              </div>
            </div>
          )}

          {/* Typing Sound Effects & Volume */}
          <div className="p-4 space-y-3" data-testid="settings-typing-sfx">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                タイピング効果音
              </span>
              <button
                type="button"
                data-testid="settings-sfx-preview-btn"
                disabled={!settings.typingSfx}
                onClick={() => playSfxPreview()}
                className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[28px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-[11px] font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
                <span>試し聴き</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#202124] dark:text-[#F3F4F2]">
              <label className="inline-flex items-center gap-1.5 min-h-[26px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.typingSfx}
                  onChange={(e) =>
                    onUpdateSettings({ typingSfx: e.target.checked })
                  }
                  className="w-3.5 h-3.5 rounded border-[#E8EAE6] dark:border-[#2A2E35] accent-[#245BDB]"
                />
                <span>効果音を鳴らす</span>
              </label>
            </div>

            <div className={!settings.typingSfx ? 'opacity-45' : undefined}>
              <div className="flex items-center justify-between text-[11px]">
                <label
                  htmlFor="slider-sfx-volume"
                  className="font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                >
                  効果音の音量
                </label>
                <span className="font-mono tabular-nums font-semibold text-[#202124] dark:text-[#F3F4F2]">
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

          {/* Unit Number Tag Range Selection */}
          <div ref={rangeSectionRef} className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                {unitNoun}番号で範囲指定（{filteredCount} / {totalCount}問）
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="text-[11px] font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline"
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
                    aria-label={`開始${unitNoun}番号`}
                    value={rangeStart}
                    onChange={(e) => setRangeStart(Number(e.target.value))}
                    className="flex-1 min-w-0 min-h-[34px] px-2 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs text-[#202124] dark:text-[#F3F4F2] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                  >
                    {numberedLessons.map((l) => (
                      <option key={l.lessonId} value={l.lessonNumber}>
                        {formatUnitLabel(l.lessonNumber, unitPrefix)}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6] shrink-0">
                    〜
                  </span>
                  <select
                    id="range-lesson-end"
                    aria-label={`終了${unitNoun}番号`}
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(Number(e.target.value))}
                    className="flex-1 min-w-0 min-h-[34px] px-2 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs text-[#202124] dark:text-[#F3F4F2] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                  >
                    {numberedLessons.map((l) => (
                      <option key={l.lessonId} value={l.lessonNumber}>
                        {formatUnitLabel(l.lessonNumber, unitPrefix)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleApplyLessonRange}
                    className="px-3 py-1.5 min-h-[34px] rounded-lg bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                  >
                    範囲適用
                  </button>
                </div>

                {/* Clickable Lesson Number Tag Grid */}
                <div
                  role="group"
                  aria-label={`${unitNoun}番号タグ選択`}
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
                        ? `${formatUnitLabel(lesson.lessonNumber, unitPrefix)}：${lesson.lessonTitle}（${lesson.totalCount}問）`
                        : `${lesson.lessonTitle}（${lesson.totalCount}問）`;
                    return (
                      <button
                        key={lesson.lessonId}
                        ref={(el) => {
                          lessonTagRefs.current[idx] = el;
                        }}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={
                          lesson.lessonNumber !== null
                            ? formatUnitLabel(lesson.lessonNumber, unitPrefix)
                            : lesson.lessonTitle
                        }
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
                        className={`px-1.5 py-1.5 min-h-[32px] rounded-lg border text-xs font-medium tabular-nums transition-colors duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] ${
                          isSelected
                            ? 'bg-[#245BDB] dark:bg-[#5B87F5] border-[#245BDB] dark:border-[#5B87F5] text-white dark:text-[#121417] font-bold'
                            : 'bg-[#F7F8F5] dark:bg-[#121417] border-[#E8EAE6] dark:border-[#2A2E35] text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5]'
                        }`}
                      >
                        {tagLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                  <span data-testid="selected-range-summary">
                    選択中：
                    <strong className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                      {selectedSummary}
                    </strong>
                    <span className="ml-1.5 opacity-70 hidden sm:inline">
                      （↑↓←→移動 · Esc閉じる）
                    </span>
                  </span>
                  {filter.selectedLessonIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onUpdateFilter({ selectedLessonIds: [] })}
                      className="text-[#245BDB] dark:text-[#8AB0F8] hover:underline font-semibold"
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
                <span className="block text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1">
                  重要度
                </span>
                <div
                  role="group"
                  aria-label="重要度フィルター"
                  className="grid grid-cols-3 gap-1 p-0.5 bg-[#EEF0EB] dark:bg-[#121417] rounded-lg"
                >
                  {IMPORTANCE_OPTIONS.map((opt) => {
                    const active = filter.importance === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateFilter({ importance: opt.id })}
                        className={`px-2 py-1 min-h-[28px] text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-[#242830] text-[#202124] dark:text-[#F3F4F2] shadow-xs font-bold'
                            : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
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
                  className="block text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6] mb-1"
                >
                  キーワード絞り込み
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA0A6] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="filter-search"
                    type="search"
                    value={filter.searchQuery}
                    onChange={(e) => onUpdateFilter({ searchQuery: e.target.value })}
                    placeholder="用語・人物・年号..."
                    className="w-full min-h-[34px] pl-8 pr-8 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#5F6368]/70 dark:placeholder:text-[#9AA0A6]/70 focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                  />
                  {filter.searchQuery && (
                    <button
                      type="button"
                      aria-label="検索キーワードをクリア"
                      onClick={() => onUpdateFilter({ searchQuery: '' })}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Progress Backup & Persistence Management */}
          <div className="p-4 space-y-2.5" data-testid="settings-progress-backup">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                学習進捗の保存・バックアップ
              </span>
              <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                {recordedCardCount}問記録 · 累計{totalClearedCount}回
              </span>
            </div>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
              1問クリアごとに自動保存されます。別端末への引き継ぎや念のための退避にJSONファイルで保存・復元できます。
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="export-progress-btn"
                onClick={onExportProgressBackup}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#B8421B] dark:hover:text-[#FF885E] transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>学習記録をリセット</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-[#B8421B] dark:text-[#FF885E] font-semibold">
                      すべての進捗を消去しますか？
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onResetProgress();
                        setConfirmingReset(false);
                      }}
                      className="px-2 py-0.5 rounded bg-[#B8421B] dark:bg-[#FF885E] text-white dark:text-[#121417] font-bold hover:opacity-90"
                    >
                      消去
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(false)}
                      className="text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]"
                    >
                      やめる
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Deck & Subject Management */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                教材・科目データ
              </span>
              <span
                className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] truncate max-w-[190px]"
                title={deckLabel}
              >
                {deckLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {onOpenMaterials && (
                <button
                  type="button"
                  data-testid="settings-open-materials-btn"
                  onClick={() => {
                    onClose();
                    onOpenMaterials(isCustomDeck ? 'custom' : 'builtin');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
                >
                  <FolderKanban className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
                  <span>教材管理を開く</span>
                </button>
              )}
              <button
                type="button"
                data-testid="settings-open-deck-studio-btn"
                onClick={() => {
                  onClose();
                  onOpenDeckStudio('editor');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
                <span>新規作成</span>
              </button>
              <button
                type="button"
                data-testid="settings-open-deck-import-btn"
                onClick={() => {
                  onClose();
                  onOpenDeckStudio('import');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>CSV/TSV読込</span>
              </button>
              {isCustomDeck && onEditActiveCustomDeck && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditActiveCustomDeck();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
                >
                  <span>この教材を編集</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
