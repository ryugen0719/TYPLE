import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FileSpreadsheet,
  PenLine,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomDeckRecord,
  MaterialSource,
  SubjectDeckDefinition,
  SubjectInputKind,
} from '../types/qa';
import {
  filterDecksBySource,
  groupDecksBySubject,
} from '../utils/customDecks';
import { formatUnitNoun } from '../utils/studyEngine';
import {
  getCardMemoryLevel,
  type TypingProgressStore,
} from '../utils/typingProgress';

interface MaterialsManagerStageProps {
  subjects: SubjectDeckDefinition[];
  customDecks: CustomDeckRecord[];
  activeSubjectId: string;
  initialTab?: MaterialSource;
  progress: TypingProgressStore;
  forkingDeckId: string | null;
  exportingDeckId: string | null;
  onStudyDeck: (deckId: string) => void;
  onForkBuiltinDeck: (deckId: string) => void;
  onExportBuiltinTsv: (deckId: string) => void;
  onExportCustomTsv: (deck: CustomDeckRecord) => void;
  onOpenDeckStudio: (mode?: 'editor' | 'import', defaultSubjectName?: string) => void;
  onEditCustomDeck: (deck: CustomDeckRecord) => void;
  onDuplicateCustomDeck: (deckId: string) => void;
  onDeleteCustomDeck: (deckId: string) => void;
}

function formatInputKindLabel(kind: SubjectInputKind): string {
  switch (kind) {
    case 'english':
      return '英語入力';
    case 'japanese':
      return '日本語入力';
    case 'mixed':
      return '日英混在';
  }
}

function formatDateShort(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${y}/${m}/${day}`;
}

interface DeckMasterySummary {
  practicedCount: number;
  masteredCount: number;
  masteredPct: number;
}

function computeDeckMasteryMap(
  subjects: SubjectDeckDefinition[],
  progress: TypingProgressStore
): Map<string, DeckMasterySummary> {
  const counts = new Map<string, { practiced: number; mastered: number }>();
  for (const subj of subjects) {
    counts.set(subj.id, { practiced: 0, mastered: 0 });
  }

  for (const [cardId, rec] of Object.entries(progress.cardRecords)) {
    const sepIdx = cardId.indexOf('::');
    if (sepIdx <= 0) continue;
    const deckId = cardId.slice(0, sepIdx);
    const entry = counts.get(deckId);
    if (!entry) continue;
    entry.practiced += 1;
    if (getCardMemoryLevel(rec) >= 3) {
      entry.mastered += 1;
    }
  }

  const result = new Map<string, DeckMasterySummary>();
  for (const subj of subjects) {
    const c = counts.get(subj.id) ?? { practiced: 0, mastered: 0 };
    const total = subj.cardCount ?? 0;
    const masteredPct =
      total > 0 ? Math.min(100, Math.round((c.mastered / total) * 100)) : 0;
    result.set(subj.id, {
      practicedCount: c.practiced,
      masteredCount: c.mastered,
      masteredPct,
    });
  }
  return result;
}

export function MaterialsManagerStage({
  subjects,
  customDecks,
  activeSubjectId,
  initialTab = 'builtin',
  progress,
  forkingDeckId,
  exportingDeckId,
  onStudyDeck,
  onForkBuiltinDeck,
  onExportBuiltinTsv,
  onExportCustomTsv,
  onOpenDeckStudio,
  onEditCustomDeck,
  onDuplicateCustomDeck,
  onDeleteCustomDeck,
}: MaterialsManagerStageProps) {
  const [activeTab, setActiveTab] = useState<MaterialSource>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setConfirmDeleteId(null);
  }, [initialTab]);

  const builtinDecks = useMemo(
    () => filterDecksBySource(subjects, 'builtin'),
    [subjects]
  );
  const customDeckDefs = useMemo(
    () => filterDecksBySource(subjects, 'custom'),
    [subjects]
  );

  const customDeckRecordMap = useMemo(() => {
    const map = new Map<string, CustomDeckRecord>();
    for (const d of customDecks) {
      map.set(d.id, d);
    }
    return map;
  }, [customDecks]);

  const masteryMap = useMemo(
    () => computeDeckMasteryMap(subjects, progress),
    [subjects, progress]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredDecks = useMemo(() => {
    const list = activeTab === 'builtin' ? builtinDecks : customDeckDefs;
    if (!normalizedQuery) return list;
    return list.filter((d) => {
      const hay = `${d.subjectName} ${d.name} ${d.description} ${d.forkedFromLabel ?? ''}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [activeTab, builtinDecks, customDeckDefs, normalizedQuery]);

  const groupedDecks = useMemo(
    () => groupDecksBySubject(filteredDecks),
    [filteredDecks]
  );

  const activeSourceCount =
    activeTab === 'builtin' ? builtinDecks.length : customDeckDefs.length;

  return (
    <section
      aria-label="教材管理"
      data-testid="materials-manager-stage"
      className="w-full max-w-4xl mx-auto flex flex-col gap-8 py-4 animate-card-enter"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#5F6368] dark:text-[#9AA0A6]">
            教材ライブラリ
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tracking-tight [text-wrap:balance]">
            教材管理
          </h1>
          <p className="text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
            運営が提供する公式教材と、自分で作成・カスタマイズしたマイ教材を「教科 → 教材 → コース」で整理できます。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="materials-import-btn"
            onClick={() => onOpenDeckStudio('import')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs sm:text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6]" aria-hidden="true" />
            <span>CSV / TSV 読込</span>
          </button>
          <button
            type="button"
            data-testid="materials-create-btn"
            onClick={() => onOpenDeckStudio('editor')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>新規教材を作成</span>
          </button>
        </div>
      </div>

      {/* Primary Source Tab Bar: 公式教材 vs マイ教材 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E8EAE6] dark:border-[#2A2E35]">
        <div
          role="tablist"
          aria-label="教材区分"
          className="flex items-center gap-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'builtin'}
            data-testid="materials-tab-builtin"
            onClick={() => {
              setActiveTab('builtin');
              setConfirmDeleteId(null);
            }}
            className={`relative inline-flex items-baseline gap-2 pb-3 text-sm transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'builtin'
                ? 'font-bold text-[#202124] dark:text-[#F3F4F2]'
                : 'font-medium text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
            }`}
          >
            <span>公式教材</span>
            <span className="font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              {builtinDecks.length}
            </span>
            {activeTab === 'builtin' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'custom'}
            data-testid="materials-tab-custom"
            onClick={() => {
              setActiveTab('custom');
              setConfirmDeleteId(null);
            }}
            className={`relative inline-flex items-baseline gap-2 pb-3 text-sm transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'custom'
                ? 'font-bold text-[#202124] dark:text-[#F3F4F2]'
                : 'font-medium text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]'
            }`}
          >
            <span>マイ教材</span>
            <span className="font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
              {customDeckDefs.length}
            </span>
            {activeTab === 'custom' && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
              />
            )}
          </button>
        </div>

        {/* Search box when active tab has 4+ materials */}
        {activeSourceCount >= 4 && (
          <div className="relative pb-2.5 sm:pb-2 w-full sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA0A6] absolute left-3 top-[13px] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="教科名・教材名で絞り込み"
              aria-label="教材を絞り込み"
              className="w-full min-h-[34px] pl-8 pr-8 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="検索をクリア"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-[9px] p-1 text-[#5F6368] hover:text-[#202124] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tab Context Note */}
      {activeTab === 'builtin' ? (
        <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] -mt-4">
          運営が用意した標準教材（読み取り専用）です。「マイ教材にコピー」を選ぶと、公式教材を保ったまま自分専用に問題を編集・追加できます。
        </p>
      ) : customDeckDefs.length > 0 ? (
        <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] -mt-4">
          自分で作成した教材や公式教材からコピーしたカスタム教材です。すべてブラウザ内に自動保存され、設定のJSONバックアップにも含まれます。
        </p>
      ) : null}

      {/* Content Area */}
      {activeTab === 'custom' && customDeckDefs.length === 0 ? (
        /* Clean Empty State for My Materials */
        <div
          data-testid="materials-custom-empty"
          className="py-12 px-6 rounded-2xl border border-dashed border-[#D1D5CE] dark:border-[#343A44] bg-white/70 dark:bg-[#1A1D22]/60 text-center space-y-5"
        >
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display text-lg font-bold text-[#202124] dark:text-[#F3F4F2]">
              まだマイ教材がありません
            </h2>
            <p className="text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
              他教科（生物基礎・化学基礎・古文など）の自作デッキを作るか、公式教材をコピーして定期考査向けにカスタマイズできます。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              data-testid="materials-empty-create-btn"
              onClick={() => onOpenDeckStudio('editor')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>アプリ内で新規作成</span>
            </button>
            <button
              type="button"
              data-testid="materials-empty-import-btn"
              onClick={() => onOpenDeckStudio('import')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs sm:text-sm font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#5F6368] dark:text-[#9AA0A6]" aria-hidden="true" />
              <span>CSV / TSV から読込</span>
            </button>
            <button
              type="button"
              data-testid="materials-empty-fork-btn"
              onClick={() => setActiveTab('builtin')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs sm:text-sm font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
              <span>公式教材をコピーして始める</span>
            </button>
          </div>
        </div>
      ) : groupedDecks.length === 0 ? (
        <div className="py-10 px-6 rounded-2xl border border-dashed border-[#E8EAE6] dark:border-[#2A2E35] text-center space-y-2">
          <p className="text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
            条件に一致する教材が見つかりません
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline"
          >
            絞り込みを解除
          </button>
        </div>
      ) : (
        /* Grouped by Subject (教科 -> 教材[]) */
        <div className="space-y-8">
          {groupedDecks.map((group) => (
            <div
              key={group.subjectId}
              data-testid={`materials-subject-group-${group.subjectId}`}
              className="space-y-3.5"
            >
              {/* Subject Section Header */}
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="font-display text-lg font-extrabold text-[#202124] dark:text-[#F3F4F2]">
                    {group.subjectName}
                  </h2>
                  <span className="font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                    {group.materials.length}教材
                  </span>
                </div>
                {activeTab === 'custom' && (
                  <button
                    type="button"
                    onClick={() => onOpenDeckStudio('editor', group.subjectName)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{group.subjectName}に教材を追加</span>
                  </button>
                )}
              </div>

              {/* Material Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {group.materials.map((deck) => {
                  const isActive = deck.id === activeSubjectId;
                  const unitNoun = formatUnitNoun(deck.unitPrefix);
                  const mastery = masteryMap.get(deck.id) ?? {
                    practicedCount: 0,
                    masteredCount: 0,
                    masteredPct: 0,
                  };
                  const totalCards = deck.cardCount ?? 0;
                  const unitCount = deck.unitCount ?? 0;
                  const customRec = customDeckRecordMap.get(deck.id) ?? null;
                  const isForking = forkingDeckId === deck.id;
                  const isExporting = exportingDeckId === deck.id;
                  const isConfirmingDelete = confirmDeleteId === deck.id;

                  return (
                    <article
                      key={deck.id}
                      data-testid={`material-card-${deck.id}`}
                      className={`rounded-2xl border bg-white dark:bg-[#1A1D22] p-5 flex flex-col justify-between gap-4 transition-colors ${
                        isActive
                          ? 'border-[#245BDB]/55 dark:border-[#5B87F5]/60'
                          : 'border-[#E8EAE6] dark:border-[#2A2E35]'
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Title + Active State Text (Zero Pills) */}
                        <div className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="font-display text-base sm:text-lg font-bold text-[#202124] dark:text-[#F3F4F2] leading-snug">
                              {deck.name}
                            </h3>
                            {isActive && (
                              <span
                                data-testid={`material-active-indicator-${deck.id}`}
                                className="font-mono text-[11px] font-bold text-[#245BDB] dark:text-[#8AB0F8] whitespace-nowrap shrink-0"
                              >
                                選択中
                              </span>
                            )}
                          </div>

                          {deck.forkedFromLabel && (
                            <p
                              data-testid={`material-fork-provenance-${deck.id}`}
                              className="text-[11px] font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                            >
                              公式「{deck.forkedFromLabel}」からコピー
                            </p>
                          )}

                          {deck.description && (
                            <p className="text-xs text-[#5F6368] dark:text-[#9AA0A6] leading-relaxed">
                              {deck.description}
                            </p>
                          )}
                        </div>

                        {/* Unboxed Single-Line Metadata */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5F6368] dark:text-[#9AA0A6] font-mono tabular-nums">
                          {unitCount > 0 && (
                            <>
                              <span>
                                全{unitCount}
                                {unitNoun}
                              </span>
                              <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                                ·
                              </span>
                            </>
                          )}
                          <span>{totalCards.toLocaleString()}問</span>
                          <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                            ·
                          </span>
                          <span className="font-sans">
                            {formatInputKindLabel(deck.inputKind)}
                          </span>
                          {customRec && (
                            <>
                              <span aria-hidden="true" className="text-[#D1D5CE] dark:text-[#3A3F49]">
                                ·
                              </span>
                              <span>更新 {formatDateShort(customRec.updatedAt)}</span>
                            </>
                          )}
                        </div>

                        {/* Mastery Progress Readout & Hairline Bar */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#5F6368] dark:text-[#9AA0A6]">
                            <span>
                              定着 {mastery.masteredCount} / {totalCards}問
                            </span>
                            <span
                              className={
                                mastery.masteredPct >= 80
                                  ? 'font-bold text-[#3D6E0A] dark:text-[#C7F36B]'
                                  : mastery.masteredPct > 0
                                    ? 'font-bold text-[#245BDB] dark:text-[#8AB0F8]'
                                    : ''
                              }
                            >
                              {mastery.masteredPct}%
                            </span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#EEF0EB] dark:bg-[#2A2E35] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                mastery.masteredPct >= 80
                                  ? 'bg-[#94D82D] dark:bg-[#C7F36B]'
                                  : 'bg-[#245BDB] dark:bg-[#5B87F5]'
                              }`}
                              style={{ width: `${mastery.masteredPct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Action Footer */}
                      <div className="pt-3 border-t border-[#E8EAE6] dark:border-[#2A2E35] flex flex-wrap items-center justify-between gap-2">
                        {deck.source === 'builtin' ? (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                data-testid={`materials-study-${deck.id}`}
                                onClick={() => onStudyDeck(deck.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-lg bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs font-bold transition-colors whitespace-nowrap"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                                <span>学習する</span>
                              </button>
                              <button
                                type="button"
                                data-testid={`materials-fork-${deck.id}`}
                                disabled={isForking}
                                onClick={() => onForkBuiltinDeck(deck.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                <Copy className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#8AB0F8]" aria-hidden="true" />
                                <span>
                                  {isForking ? 'コピー中...' : 'マイ教材にコピー'}
                                </span>
                              </button>
                            </div>

                            <button
                              type="button"
                              data-testid={`materials-export-${deck.id}`}
                              disabled={isExporting}
                              onClick={() => onExportBuiltinTsv(deck.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F] disabled:opacity-50 transition-colors whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isExporting ? '準備中...' : 'TSV'}</span>
                            </button>
                          </>
                        ) : isConfirmingDelete ? (
                          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#B8421B] dark:text-[#FF885E]">
                              「{deck.name}」を削除しますか？
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                data-testid={`materials-confirm-delete-${deck.id}`}
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  onDeleteCustomDeck(deck.id);
                                }}
                                className="px-3 py-1.5 min-h-[32px] rounded-lg bg-[#B8421B] dark:bg-[#FF885E] text-white dark:text-[#121417] font-bold hover:opacity-90 whitespace-nowrap"
                              >
                                削除する
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 min-h-[32px] rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] font-medium whitespace-nowrap"
                              >
                                やめる
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                data-testid={`materials-study-${deck.id}`}
                                onClick={() => onStudyDeck(deck.id)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-lg bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs font-bold transition-colors whitespace-nowrap"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                                <span>学習する</span>
                              </button>
                              {customRec && (
                                <button
                                  type="button"
                                  data-testid={`materials-edit-${deck.id}`}
                                  onClick={() => onEditCustomDeck(customRec)}
                                  className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[36px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors whitespace-nowrap"
                                >
                                  <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>編集</span>
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`materials-duplicate-${deck.id}`}
                                onClick={() => onDuplicateCustomDeck(deck.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[36px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F] transition-colors whitespace-nowrap"
                              >
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>複製</span>
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              {customRec && (
                                <button
                                  type="button"
                                  data-testid={`materials-export-${deck.id}`}
                                  onClick={() => onExportCustomTsv(customRec)}
                                  aria-label={`${deck.name}をTSV書き出し`}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 min-h-[34px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#23272F] transition-colors whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>TSV</span>
                                </button>
                              )}
                              <button
                                type="button"
                                data-testid={`materials-delete-${deck.id}`}
                                onClick={() => setConfirmDeleteId(deck.id)}
                                aria-label={`${deck.name}を削除`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#B8421B] dark:hover:text-[#FF885E] hover:bg-[#FF885E]/10 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
