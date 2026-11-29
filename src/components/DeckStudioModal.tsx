import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileSpreadsheet,
  PenLine,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CustomCardInput,
  CustomDeckRecord,
  ImportanceLevel,
  UnitPrefix,
} from '../types/qa';
import {
  SUGGESTED_SUBJECT_NAMES,
  cardsToCustomCardInputs,
  createCustomDeckRecord,
  generateDeckTemplateTsv,
  parseCardsFromCustomDeck,
  serializeCustomCardsToTsv,
} from '../utils/customDecks';
import { deriveFallbackReading, parseAnkiTsv } from '../utils/tsvParser';
import { isTypableReading } from '../utils/romajiEngine';
import { formatUnitLabel } from '../utils/studyEngine';

interface DeckStudioModalProps {
  isOpen: boolean;
  initialTab?: 'editor' | 'import';
  editingDeck?: CustomDeckRecord | null;
  existingSubjectNames?: string[];
  defaultSubjectName?: string;
  onClose: () => void;
  onSaveDeck: (deck: CustomDeckRecord, isNew: boolean) => void;
  onDeleteDeck?: (deckId: string) => void;
}

const UNIT_PREFIX_OPTIONS: { id: UnitPrefix; label: string }[] = [
  { id: '単元', label: '単元' },
  { id: '章', label: '章' },
  { id: 'Unit', label: 'Unit' },
  { id: '授業', label: '授業' },
  { id: 'Chapter', label: 'Chapter' },
];

const IMPORTANCE_OPTIONS: ImportanceLevel[] = ['標準', '重要', '最重要'];

interface EditableRow extends CustomCardInput {
  rowKey: string;
}

function makeEmptyRow(unitNumber = 1, unitTitle = ''): EditableRow {
  return {
    rowKey: `row_${Math.random().toString(36).slice(2, 9)}`,
    question: '',
    answer: '',
    reading: '',
    unitNumber,
    unitTitle,
    importance: '標準',
    aliases: '',
  };
}

export function DeckStudioModal({
  isOpen,
  initialTab = 'editor',
  editingDeck = null,
  existingSubjectNames = [],
  defaultSubjectName = '歴史総合',
  onClose,
  onSaveDeck,
  onDeleteDeck,
}: DeckStudioModalProps) {
  const [activeTab, setActiveTab] = useState<'editor' | 'import'>(initialTab);
  const [subjectName, setSubjectName] = useState(defaultSubjectName);
  const [deckName, setDeckName] = useState('');
  const [deckDescription, setDeckDescription] = useState('');
  const [unitPrefix, setUnitPrefix] = useState<UnitPrefix>('単元');
  const [rows, setRows] = useState<EditableRow[]>([]);

  // CSV/TSV Import tab state
  const [importSubjectName, setImportSubjectName] = useState(defaultSubjectName);
  const [importName, setImportName] = useState('');
  const [importPrefix, setImportPrefix] = useState<UnitPrefix>('単元');
  const [importRawText, setImportRawText] = useState('');
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const subjectQuickOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const s of [...existingSubjectNames, ...SUGGESTED_SUBJECT_NAMES]) {
      const clean = s.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    }
    return list;
  }, [existingSubjectNames]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setConfirmingDelete(false);
    if (editingDeck) {
      setActiveTab('editor');
      setSubjectName(editingDeck.subjectName);
      setDeckName(editingDeck.name);
      setDeckDescription(editingDeck.description);
      setUnitPrefix(editingDeck.unitPrefix);
      const parsedCards = parseCardsFromCustomDeck(editingDeck);
      const inputs = cardsToCustomCardInputs(parsedCards);
      setRows(
        inputs.length > 0
          ? inputs.map((item, idx) => ({
              ...item,
              rowKey: `edit_${idx}_${Math.random().toString(36).slice(2, 7)}`,
            }))
          : [makeEmptyRow(1, ''), makeEmptyRow(1, ''), makeEmptyRow(1, '')]
      );
    } else {
      const initialSubj = defaultSubjectName.trim() || existingSubjectNames[0] || '歴史総合';
      setActiveTab(initialTab);
      setSubjectName(initialSubj);
      setDeckName('');
      setDeckDescription('');
      setUnitPrefix('単元');
      setRows([makeEmptyRow(1, ''), makeEmptyRow(1, ''), makeEmptyRow(1, '')]);
      setImportSubjectName(initialSubj);
      setImportName('');
      setImportPrefix('単元');
      setImportRawText('');
      setImportFileName(null);
    }
  }, [defaultSubjectName, editingDeck, existingSubjectNames, initialTab, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const editorValidation = useMemo(() => {
    let validCount = 0;
    let untypableCount = 0;
    const unitKeys = new Set<string>();
    for (const row of rows) {
      const q = row.question.trim();
      const a = row.answer.trim();
      if (!q && !a) continue;
      if (q && a) {
        validCount += 1;
        unitKeys.add(`${row.unitNumber ?? 1}:${row.unitTitle.trim()}`);
        const effectiveReading =
          row.reading.trim() || deriveFallbackReading(a);
        if (!isTypableReading(effectiveReading)) {
          untypableCount += 1;
        }
      }
    }
    return { validCount, untypableCount, unitCount: unitKeys.size };
  }, [rows]);

  const importPreview = useMemo(() => {
    if (!importRawText.trim()) return null;
    const parsed = parseAnkiTsv(importRawText, {
      subjectId: 'preview',
      includeHistoricalAliases: false,
    });
    const unitsMap = new Map<string, { num: number | null; title: string; count: number }>();
    let untypableCount = 0;
    for (const c of parsed.cards) {
      if (!isTypableReading(c.reading)) {
        untypableCount += 1;
      }
      const prev = unitsMap.get(c.lessonId);
      if (prev) {
        prev.count += 1;
      } else {
        unitsMap.set(c.lessonId, {
          num: c.lessonNumber,
          title: c.lessonTitle,
          count: 1,
        });
      }
    }
    return {
      cards: parsed.cards,
      duplicateCount: parsed.duplicateCount,
      skippedLines: parsed.skippedLines,
      units: Array.from(unitsMap.values()),
      untypableCount,
    };
  }, [importRawText]);

  if (!isOpen) return null;

  const handleRowChange = (
    rowKey: string,
    patch: Partial<CustomCardInput>
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r))
    );
    if (errorMessage) setErrorMessage(null);
  };

  const handleAddRow = () => {
    const last = rows[rows.length - 1];
    setRows((prev) => [
      ...prev,
      makeEmptyRow(last?.unitNumber ?? 1, last?.unitTitle ?? ''),
    ]);
  };

  const handleRemoveRow = (rowKey: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowKey !== rowKey);
      return next.length > 0 ? next : [makeEmptyRow(1, '')];
    });
  };

  const handleSaveEditor = () => {
    const cleanSubjectName = subjectName.trim();
    if (!cleanSubjectName) {
      setErrorMessage('教科名を入力または選択してください。');
      return;
    }
    const cleanName = deckName.trim();
    if (!cleanName) {
      setErrorMessage('教材名を入力してください。');
      return;
    }
    const filledRows = rows.filter(
      (r) => r.question.trim() !== '' && r.answer.trim() !== ''
    );
    if (filledRows.length === 0) {
      setErrorMessage('問題と答えを1問以上入力してください。');
      return;
    }

    const rawTsv = serializeCustomCardsToTsv(filledRows, unitPrefix);
    const { deck } = createCustomDeckRecord({
      id: editingDeck?.id,
      subjectName: cleanSubjectName,
      name: cleanName,
      description: deckDescription.trim() || undefined,
      unitPrefix,
      rawContent: rawTsv,
      forkedFromDeckId: editingDeck?.forkedFromDeckId,
      forkedFromLabel: editingDeck?.forkedFromLabel,
    });
    if (editingDeck) {
      deck.createdAt = editingDeck.createdAt;
    }
    onSaveDeck(deck, !editingDeck);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    if (!importName.trim()) {
      const base = file.name.replace(/\.(tsv|csv|txt)$/i, '').trim();
      if (base) setImportName(base);
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportRawText(reader.result);
        setErrorMessage(null);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleDownloadTemplate = () => {
    const content = generateDeckTemplateTsv();
    const blob = new Blob([content], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'typle-template.tsv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportEditingTsv = () => {
    if (!editingDeck) return;
    const rawTsv = serializeCustomCardsToTsv(rows, unitPrefix);
    const blob = new Blob([rawTsv], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(deckName.trim() || editingDeck.name).replace(/[/\\?%*:|"<>]/g, '_')}.tsv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveImport = () => {
    const cleanSubjectName = importSubjectName.trim();
    if (!cleanSubjectName) {
      setErrorMessage('教科名を入力または選択してください。');
      return;
    }
    const cleanName = importName.trim();
    if (!cleanName) {
      setErrorMessage('追加する教材名を入力してください。');
      return;
    }
    if (!importPreview || importPreview.cards.length === 0) {
      setErrorMessage(
        '読み込める問題が見つかりませんでした。1行に「問題,答え」または「問題[Tab]答え」形式で入力してください。'
      );
      return;
    }

    const { deck } = createCustomDeckRecord({
      subjectName: cleanSubjectName,
      name: cleanName,
      unitPrefix: importPrefix,
      rawContent: importRawText,
    });
    onSaveDeck(deck, true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      data-testid="deck-studio-modal"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="教材スタジオを閉じる"
        onClick={onClose}
        className="fixed inset-0 bg-[#121417]/40 dark:bg-black/70 backdrop-blur-[1px]"
      />

      {/* Dialog */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deck-studio-title"
        className="relative z-10 w-full max-w-3xl max-h-[90dvh] bg-white dark:bg-[#1A1D22] rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] shadow-xl flex flex-col overflow-hidden animate-card-enter"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-[#E8EAE6] dark:border-[#2A2E35] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#245BDB] dark:text-[#8AB0F8]">
              マイ教材エディタ
              {editingDeck?.forkedFromLabel
                ? ` · 公式「${editingDeck.forkedFromLabel}」からコピー`
                : ''}
            </p>
            <h2
              id="deck-studio-title"
              className="font-display text-lg font-extrabold text-[#202124] dark:text-[#F3F4F2] truncate"
            >
              {editingDeck
                ? `教材を編集：${editingDeck.subjectName} · ${editingDeck.name}`
                : 'マイ教材を追加'}
            </h2>
          </div>
          <button
            type="button"
            data-testid="deck-studio-close"
            aria-label="閉じる"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Tabs (only shown when creating a new deck) */}
        {!editingDeck && (
          <div
            role="tablist"
            aria-label="教材の作成方法"
            className="px-5 sm:px-6 pt-3 border-b border-[#E8EAE6] dark:border-[#2A2E35] flex items-center gap-6 bg-[#F7F8F5]/70 dark:bg-[#121417]/50 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              data-testid="studio-tab-editor"
              onClick={() => {
                setActiveTab('editor');
                setErrorMessage(null);
              }}
              className={`relative inline-flex items-center gap-1.5 pb-2.5 text-xs sm:text-sm transition-colors whitespace-nowrap ${
                activeTab === 'editor'
                  ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                  : 'font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
              <span>アプリ内で作成</span>
              {activeTab === 'editor' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'import'}
              data-testid="studio-tab-import"
              onClick={() => {
                setActiveTab('import');
                setErrorMessage(null);
              }}
              className={`relative inline-flex items-center gap-1.5 pb-2.5 text-xs sm:text-sm transition-colors whitespace-nowrap ${
                activeTab === 'import'
                  ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                  : 'font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV / TSV 読込</span>
              {activeTab === 'import' && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                />
              )}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              data-testid="studio-error-banner"
              className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl border border-[#FF885E]/50 bg-[#FF885E]/10 text-xs text-[#B8421B] dark:text-[#FF885E] font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {activeTab === 'editor' ? (
            <>
              {/* Level 1: 教科名 */}
              <div className="space-y-1.5">
                <label
                  htmlFor="studio-subject-name"
                  className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]"
                >
                  教科名 <span className="text-[#B8421B] dark:text-[#FF885E]">*</span>
                </label>
                <input
                  id="studio-subject-name"
                  data-testid="studio-subject-name"
                  type="text"
                  value={subjectName}
                  onChange={(e) => {
                    setSubjectName(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="例：英語 / 歴史総合 / 生物基礎 / 古文"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-sm text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {subjectQuickOptions.map((opt) => {
                    const selected = subjectName.trim() === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        data-testid={`studio-subject-pick-${opt}`}
                        onClick={() => {
                          setSubjectName(opt);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                          selected
                            ? 'bg-[#202124] dark:bg-[#F3F4F2] border-[#202124] dark:border-[#F3F4F2] text-white dark:text-[#121417] font-bold'
                            : 'bg-white dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Level 2: 教材名 + 単元ラベル */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="studio-deck-name"
                    className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]"
                  >
                    教材名 <span className="text-[#B8421B] dark:text-[#FF885E]">*</span>
                  </label>
                  <input
                    id="studio-deck-name"
                    data-testid="studio-deck-name"
                    type="text"
                    value={deckName}
                    onChange={(e) => {
                      setDeckName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="例：一問一答 / 暗唱例文集 / 英単語ターゲット"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-sm text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                    単元ラベル
                  </span>
                  <div
                    role="group"
                    aria-label="単元ラベル"
                    className="inline-flex items-center gap-0.5 p-0.5 min-h-[38px] bg-[#EEF0EB] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-lg"
                  >
                    {UNIT_PREFIX_OPTIONS.map((opt) => {
                      const active = unitPrefix === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          data-testid={`studio-prefix-${opt.id}`}
                          onClick={() => setUnitPrefix(opt.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                              : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="studio-deck-desc"
                  className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                >
                  説明メモ（任意）
                </label>
                <input
                  id="studio-deck-desc"
                  data-testid="studio-deck-desc"
                  type="text"
                  value={deckDescription}
                  onChange={(e) => setDeckDescription(e.target.value)}
                  placeholder="例：2学期中間テスト範囲・重要熟語と用語"
                  className="w-full min-h-[34px] px-3 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                />
              </div>

              {/* Card Rows List */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                      問題リスト
                    </span>
                    <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6] tabular-nums">
                      有効 {editorValidation.validCount}問 · {editorValidation.unitCount}単元
                    </span>
                  </div>
                  <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                    英語・ひらがな・カタカナの答えは「よみ」省略OK
                  </span>
                </div>

                {editorValidation.untypableCount > 0 && (
                  <p className="text-xs text-[#B8421B] dark:text-[#FF885E] bg-[#FF885E]/10 border border-[#FF885E]/30 rounded-lg px-3 py-2">
                    漢字を含む答えのうち {editorValidation.untypableCount}問に「よみ（ひらがな）」がありません。タイピング出題のため「よみ」を入力してください。
                  </p>
                )}

                <div className="space-y-2.5">
                  {rows.map((row, idx) => {
                    const effectiveReading =
                      row.reading.trim() || deriveFallbackReading(row.answer.trim());
                    const needsReading =
                      row.answer.trim().length > 0 &&
                      !isTypableReading(effectiveReading);

                    return (
                      <div
                        key={row.rowKey}
                        data-testid={`studio-card-row-${idx}`}
                        className="p-3 rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5]/75 dark:bg-[#121417]/75 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#5F6368] dark:text-[#9AA0A6] w-6 tabular-nums">
                            #{idx + 1}
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                              {unitPrefix}
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              aria-label={`問題${idx + 1}の${unitPrefix}番号`}
                              data-testid={`studio-row-unitnum-${idx}`}
                              value={row.unitNumber ?? 1}
                              onChange={(e) =>
                                handleRowChange(row.rowKey, {
                                  unitNumber: Math.max(
                                    1,
                                    Number.parseInt(e.target.value || '1', 10) || 1
                                  ),
                                })
                              }
                              className="w-14 min-h-[28px] px-2 py-0.5 rounded-md border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] font-mono text-xs text-[#202124] dark:text-[#F3F4F2] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#245BDB]"
                            />
                          </div>
                          <input
                            type="text"
                            aria-label={`問題${idx + 1}の単元名`}
                            data-testid={`studio-row-unittitle-${idx}`}
                            value={row.unitTitle}
                            onChange={(e) =>
                              handleRowChange(row.rowKey, {
                                unitTitle: e.target.value,
                              })
                            }
                            placeholder="単元名（例：重要熟語 / 細胞と代謝）"
                            className="flex-1 min-w-[140px] min-h-[28px] px-2.5 py-0.5 rounded-md border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB]"
                          />
                          <select
                            aria-label={`問題${idx + 1}の重要度`}
                            value={row.importance ?? '標準'}
                            onChange={(e) =>
                              handleRowChange(row.rowKey, {
                                importance: e.target.value as ImportanceLevel,
                              })
                            }
                            className="min-h-[28px] px-2 py-0.5 rounded-md border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs text-[#202124] dark:text-[#F3F4F2] focus:outline-none focus:ring-2 focus:ring-[#245BDB]"
                          >
                            {IMPORTANCE_OPTIONS.map((lvl) => (
                              <option key={lvl} value={lvl}>
                                {lvl}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label={`問題${idx + 1}を削除`}
                            onClick={() => handleRemoveRow(row.rowKey)}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#5F6368] hover:text-[#B8421B] dark:text-[#9AA0A6] dark:hover:text-[#FF885E] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="text"
                            aria-label={`問題${idx + 1}の問題文`}
                            data-testid={`studio-row-question-${idx}`}
                            value={row.question}
                            onChange={(e) =>
                              handleRowChange(row.rowKey, {
                                question: e.target.value,
                              })
                            }
                            placeholder="問題文（例：〜を楽しみに待つ / ATPを産生する小器官は？）"
                            className="sm:col-span-5 min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB]"
                          />
                          <input
                            type="text"
                            aria-label={`問題${idx + 1}の答え`}
                            data-testid={`studio-row-answer-${idx}`}
                            value={row.answer}
                            onChange={(e) =>
                              handleRowChange(row.rowKey, {
                                answer: e.target.value,
                              })
                            }
                            placeholder="答え（例：look forward to / 葉緑体）"
                            className="sm:col-span-4 min-h-[34px] px-2.5 py-1 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs font-medium text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB]"
                          />
                          <input
                            type="text"
                            aria-label={`問題${idx + 1}のよみ`}
                            data-testid={`studio-row-reading-${idx}`}
                            value={row.reading}
                            onChange={(e) =>
                              handleRowChange(row.rowKey, {
                                reading: e.target.value,
                              })
                            }
                            placeholder={
                              needsReading
                                ? 'よみ必須（ひらがな）'
                                : 'よみ（英語・かなは省略可）'
                            }
                            className={`sm:col-span-3 min-h-[34px] px-2.5 py-1 rounded-lg border text-xs bg-white dark:bg-[#1A1D22] text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] ${
                              needsReading
                                ? 'border-[#FF885E] ring-1 ring-[#FF885E]/40'
                                : 'border-[#E8EAE6] dark:border-[#2A2E35]'
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid="studio-add-row-btn"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-[#D1D5CE] dark:border-[#3A3F49] text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:border-[#245BDB] dark:hover:border-[#5B87F5] hover:bg-[#245BDB]/5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>問題を追加</span>
                </button>
              </div>
            </>
          ) : (
            /* Tab 2: CSV / TSV Import */
            <div className="space-y-4">
              {/* Level 1: 教科名 */}
              <div className="space-y-1.5">
                <label
                  htmlFor="import-subject-name"
                  className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]"
                >
                  教科名 <span className="text-[#B8421B] dark:text-[#FF885E]">*</span>
                </label>
                <input
                  id="import-subject-name"
                  data-testid="import-subject-name"
                  type="text"
                  value={importSubjectName}
                  onChange={(e) => {
                    setImportSubjectName(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="例：英語 / 歴史総合 / 生物基礎"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-sm text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {subjectQuickOptions.map((opt) => {
                    const selected = importSubjectName.trim() === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        data-testid={`import-subject-pick-${opt}`}
                        onClick={() => {
                          setImportSubjectName(opt);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        className={`px-2 py-0.5 rounded-md border text-[11px] transition-colors ${
                          selected
                            ? 'bg-[#202124] dark:bg-[#F3F4F2] border-[#202124] dark:border-[#F3F4F2] text-white dark:text-[#121417] font-bold'
                            : 'bg-white dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="import-deck-name"
                    className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]"
                  >
                    教材名 <span className="text-[#B8421B] dark:text-[#FF885E]">*</span>
                  </label>
                  <input
                    id="import-deck-name"
                    data-testid="import-deck-name"
                    type="text"
                    value={importName}
                    onChange={(e) => {
                      setImportName(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="例：英単語ターゲット / 重要用語一問一答"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-sm text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-bold text-[#202124] dark:text-[#F3F4F2]">
                    単元ラベル
                  </span>
                  <div
                    role="group"
                    aria-label="インポート教材の単元ラベル"
                    className="inline-flex items-center gap-0.5 p-0.5 min-h-[38px] bg-[#EEF0EB] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-lg"
                  >
                    {UNIT_PREFIX_OPTIONS.map((opt) => {
                      const active = importPrefix === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          data-testid={`import-prefix-${opt.id}`}
                          onClick={() => setImportPrefix(opt.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                              : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={handleImportFileChange}
                    className="hidden"
                    aria-label="CSVまたはTSVファイルを選択"
                  />
                  <button
                    type="button"
                    data-testid="import-choose-file-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
                    <span>CSV / TSV ファイルを選択</span>
                  </button>
                  {importFileName && (
                    <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                      {importFileName}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  data-testid="import-download-template-btn"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#245BDB] dark:text-[#8AB0F8] hover:underline"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>テンプレートTSVをダウンロード</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="import-raw-textarea"
                  className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]"
                >
                  データを直接貼り付け（列順：問題, 答え, 単元タグ（任意）, よみ（英語・かなは省略可））
                </label>
                <textarea
                  id="import-raw-textarea"
                  data-testid="import-raw-textarea"
                  rows={7}
                  value={importRawText}
                  onChange={(e) => {
                    setImportRawText(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={
                    '問題,答え,単元,よみ\n細胞呼吸でATPを産生する小器官は？,ミトコンドリア,細胞と代謝,みとこんどりあ\n光合成を行う小器官は？,葉緑体,細胞と代謝,ようりょくたい\n〜を楽しみに待つ,look forward to,Unit 1 重要熟語,'
                  }
                  className="w-full p-3 rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] font-mono text-xs text-[#202124] dark:text-[#F3F4F2] placeholder:text-[#9AA0A6] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#245BDB] dark:focus:ring-[#5B87F5]"
                />
              </div>

              {/* Live Parse Preview */}
              {importPreview && (
                <div
                  data-testid="import-parse-preview"
                  className="p-3.5 rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5] dark:bg-[#121417] space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#202124] dark:text-[#F3F4F2]">
                      <Check
                        className="w-3.5 h-3.5 text-[#3D6E0A] dark:text-[#C7F36B]"
                        aria-hidden="true"
                      />
                      解析プレビュー：
                      <span className="font-mono text-[#245BDB] dark:text-[#8AB0F8]">
                        {importPreview.cards.length}問
                      </span>
                      （{importPreview.units.length}単元）
                    </span>
                    {(importPreview.duplicateCount > 0 ||
                      importPreview.skippedLines > 0) && (
                      <span className="font-mono text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                        {importPreview.duplicateCount > 0
                          ? `重複除外 ${importPreview.duplicateCount}`
                          : ''}
                        {importPreview.duplicateCount > 0 &&
                        importPreview.skippedLines > 0
                          ? ' · '
                          : ''}
                        {importPreview.skippedLines > 0
                          ? `スキップ ${importPreview.skippedLines}行`
                          : ''}
                      </span>
                    )}
                  </div>

                  {importPreview.units.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5F6368] dark:text-[#9AA0A6]">
                      {importPreview.units.slice(0, 6).map((u, i) => (
                        <span
                          key={`${u.num}-${u.title}-${i}`}
                          className="px-2 py-0.5 rounded-md bg-white dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35]"
                        >
                          {formatUnitLabel(u.num, importPrefix)} {u.title}（{u.count}問）
                        </span>
                      ))}
                      {importPreview.units.length > 6 && (
                        <span>ほか {importPreview.units.length - 6}単元</span>
                      )}
                    </div>
                  )}

                  {importPreview.untypableCount > 0 && (
                    <p className="text-[11px] text-[#B8421B] dark:text-[#FF885E]">
                      注意：漢字の答えで「よみ」が未入力の問題が {importPreview.untypableCount}問あります（4列目にひらがなを入れるとタイピング出題されます）。
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5]/70 dark:bg-[#121417]/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {editingDeck && (
              <>
                <button
                  type="button"
                  data-testid="studio-export-tsv-btn"
                  onClick={handleExportEditingTsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs font-semibold text-[#202124] dark:text-[#F3F4F2] hover:border-[#245BDB] dark:hover:border-[#5B87F5] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>TSV書き出し</span>
                </button>
                {onDeleteDeck &&
                  (!confirmingDelete ? (
                    <button
                      type="button"
                      data-testid="studio-delete-deck-btn"
                      onClick={() => setConfirmingDelete(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#B8421B] dark:hover:text-[#FF885E] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>削除</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-[#B8421B] dark:text-[#FF885E] font-semibold">
                        削除しますか？
                      </span>
                      <button
                        type="button"
                        data-testid="studio-confirm-delete-btn"
                        onClick={() => onDeleteDeck(editingDeck.id)}
                        className="px-2.5 py-1 rounded-md bg-[#B8421B] dark:bg-[#FF885E] text-white dark:text-[#121417] font-bold"
                      >
                        削除する
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="text-[#5F6368] dark:text-[#9AA0A6] hover:underline"
                      >
                        やめる
                      </button>
                    </div>
                  ))}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[38px] rounded-xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-white dark:bg-[#1A1D22] text-xs sm:text-sm font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] transition-colors"
            >
              キャンセル
            </button>
            {activeTab === 'editor' ? (
              <button
                type="button"
                data-testid="studio-save-btn"
                onClick={handleSaveEditor}
                className="px-5 py-2 min-h-[38px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
              >
                {editingDeck ? '変更を保存' : '保存して学習する'}
              </button>
            ) : (
              <button
                type="button"
                data-testid="studio-import-save-btn"
                onClick={handleSaveImport}
                className="px-5 py-2 min-h-[38px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
              >
                この教材を保存して追加
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
