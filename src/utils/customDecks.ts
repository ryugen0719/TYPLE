import type {
  CustomCardInput,
  CustomDeckRecord,
  ImportanceLevel,
  MaterialSource,
  QaCard,
  SubjectDeckDefinition,
  SubjectGroup,
  SubjectInputKind,
  UnitPrefix,
} from '../types/qa';
import { deriveFallbackReading, parseAnkiTsv } from './tsvParser';
import { sortCardsChronologically } from './studyEngine';

export const DEFAULT_SUBJECT_ID = 'history_sogo/ichimon_ittou';
export const DEFAULT_DECK_ID = DEFAULT_SUBJECT_ID;
export const CUSTOM_DECKS_STORAGE_KEY = 'typle_custom_decks_v2';

export const SUGGESTED_SUBJECT_NAMES = [
  '歴史総合',
  '英語',
  '生物基礎',
  '化学基礎',
  '日本史探究',
  '世界史探究',
  '古文',
  '漢文',
] as const;

const KNOWN_SUBJECT_SLUGS: Record<string, string> = {
  歴史総合: 'history_sogo',
  英語: 'english',
  生物基礎: 'biology_basic',
  化学基礎: 'chemistry_basic',
  物理基礎: 'physics_basic',
  日本史探究: 'japanese_history',
  世界史探究: 'world_history',
  地理総合: 'geography',
  公共: 'civics',
  古文: 'classical_japanese',
  漢文: 'classical_chinese',
  国語: 'japanese',
  数学: 'math',
};

/**
 * Resolve a stable Subject ID from a subject display name so multiple materials
 * under the same 教科名 (e.g. "英語" or "生物基礎") automatically group together.
 */
export function resolveSubjectId(subjectName: string): string {
  const normalized = subjectName.trim();
  if (!normalized) return 'other';
  if (KNOWN_SUBJECT_SLUGS[normalized]) {
    return KNOWN_SUBJECT_SLUGS[normalized];
  }
  const asciiSlug = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  if (asciiSlug.length >= 2 && /^[a-z0-9_]+$/.test(normalized.toLowerCase().replace(/\s+/g, '_'))) {
    return asciiSlug;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `subj_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Built-in material registry organized in a 3-level hierarchy:
 * 教科 (subjectId / subjectName) -> 教材 (id / name) -> コース (unitPrefix + lessonNumber).
 */
export const BUILTIN_SUBJECTS: SubjectDeckDefinition[] = [
  {
    id: DEFAULT_DECK_ID,
    subjectId: 'history_sogo',
    subjectName: '歴史総合',
    name: '一問一答',
    shortName: '一問一答',
    description: '近現代史・第20〜37・39〜41回（全21回・521問）',
    unitPrefix: '授業',
    source: 'builtin',
    inputKind: 'japanese',
    assetUrl: '/assets/aistudio/______b43325ab.txt',
    cardCount: 521,
    unitCount: 21,
  },
  {
    id: 'english/recitation_sentences',
    subjectId: 'english',
    subjectName: '英語',
    name: '暗唱例文集',
    shortName: '暗唱例文集',
    description: '基本編・発展編 第1〜24章（全24章・554問）',
    unitPrefix: '章',
    source: 'builtin',
    inputKind: 'english',
    assetUrl: '/assets/aistudio/english_grammar_sentences.tsv',
    cardCount: 554,
    unitCount: 24,
  },
];

export function formatDeckFullLabel(
  deck: Pick<SubjectDeckDefinition, 'subjectName' | 'name'>
): string {
  if (!deck.subjectName || deck.subjectName === deck.name) {
    return deck.name;
  }
  return `${deck.subjectName} · ${deck.name}`;
}

/**
 * Group flat material definitions into ordered SubjectGroups (教科 -> 教材[]).
 */
export function groupDecksBySubject(
  decks: SubjectDeckDefinition[]
): SubjectGroup[] {
  const groupMap = new Map<string, SubjectGroup>();
  for (const deck of decks) {
    const existing = groupMap.get(deck.subjectId);
    if (existing) {
      existing.materials.push(deck);
    } else {
      groupMap.set(deck.subjectId, {
        subjectId: deck.subjectId,
        subjectName: deck.subjectName,
        materials: [deck],
      });
    }
  }
  return Array.from(groupMap.values());
}

/**
 * Filter material definitions strictly by source ('builtin' official vs 'custom' user-created).
 */
export function filterDecksBySource(
  decks: SubjectDeckDefinition[],
  source: MaterialSource
): SubjectDeckDefinition[] {
  return decks.filter((d) => d.source === source);
}

export function isValidUnitPrefix(val: unknown): val is UnitPrefix {
  return (
    val === '授業' ||
    val === '単元' ||
    val === '章' ||
    val === 'Unit' ||
    val === 'Chapter'
  );
}

export function isValidInputKind(val: unknown): val is SubjectInputKind {
  return val === 'japanese' || val === 'english' || val === 'mixed';
}

export function inferInputKindFromCards(cards: QaCard[]): SubjectInputKind {
  if (cards.length === 0) return 'mixed';
  let asciiCount = 0;
  let jaCount = 0;
  for (const card of cards) {
    if (/^[A-Za-z0-9\s.'\-?!,/]+$/.test(card.answer.trim())) {
      asciiCount += 1;
    } else {
      jaCount += 1;
    }
  }
  if (asciiCount > 0 && jaCount === 0) return 'english';
  if (jaCount > 0 && asciiCount === 0) return 'japanese';
  return 'mixed';
}

export function buildAllSubjectsList(
  customDecks: CustomDeckRecord[]
): SubjectDeckDefinition[] {
  const customDefs: SubjectDeckDefinition[] = customDecks.map((d) => ({
    id: d.id,
    subjectId: d.subjectId,
    subjectName: d.subjectName,
    name: d.name,
    shortName: d.shortName,
    description: d.description || `全${d.unitCount}単元・${d.cardCount}問`,
    unitPrefix: d.unitPrefix,
    source: 'custom',
    inputKind: d.inputKind,
    cardCount: d.cardCount,
    unitCount: d.unitCount,
    ...(d.forkedFromDeckId ? { forkedFromDeckId: d.forkedFromDeckId } : {}),
    ...(d.forkedFromLabel ? { forkedFromLabel: d.forkedFromLabel } : {}),
  }));
  return [...BUILTIN_SUBJECTS, ...customDefs];
}

export function findSubjectDefinition(
  deckId: string,
  customDecks: CustomDeckRecord[]
): SubjectDeckDefinition {
  const all = buildAllSubjectsList(customDecks);
  return all.find((s) => s.id === deckId) ?? BUILTIN_SUBJECTS[0];
}

function sanitizeTsvCell(val: string): string {
  return val.replace(/[\t\r\n]+/g, ' ').trim();
}

/**
 * Serialize editable in-app Studio card rows into canonical TYPLE TSV format.
 */
export function serializeCustomCardsToTsv(
  rows: CustomCardInput[],
  unitPrefix: UnitPrefix = '単元'
): string {
  const lines: string[] = ['#separator:tab'];
  const tagPrefix =
    unitPrefix === 'Unit'
      ? 'Unit'
      : unitPrefix === 'Chapter'
        ? 'Chapter'
        : unitPrefix === '授業'
          ? '授業'
          : '単元';

  for (const row of rows) {
    const question = sanitizeTsvCell(row.question);
    const answer = sanitizeTsvCell(row.answer);
    if (!question || !answer) continue;

    const unitNum =
      typeof row.unitNumber === 'number' &&
      Number.isFinite(row.unitNumber) &&
      row.unitNumber >= 1
        ? Math.floor(row.unitNumber)
        : 1;
    const rawUnitTitle = sanitizeTsvCell(row.unitTitle) || `${tagPrefix}${unitNum}`;
    const safeUnitTitle = rawUnitTitle.replace(/\s+/g, '_');

    const tagToken =
      unitPrefix === '章'
        ? `第${unitNum}章_${safeUnitTitle}`
        : `${tagPrefix}_${unitNum}_${safeUnitTitle}`;
    const tags: string[] = [tagToken];
    const importance: ImportanceLevel = row.importance ?? '標準';
    if (importance === '最重要' || importance === '重要') {
      tags.push(`重要度_${importance}`);
    }

    const reading =
      sanitizeTsvCell(row.reading) || deriveFallbackReading(answer);
    const aliases = sanitizeTsvCell(row.aliases ?? '');

    const cols = [question, answer, tags.join(' '), reading];
    if (aliases) {
      cols.push('', aliases);
    }
    lines.push(cols.join('\t'));
  }

  return lines.join('\n');
}

/**
 * Parse a CustomDeckRecord back into sorted, namespaced QaCards.
 */
export function parseCardsFromCustomDeck(deck: CustomDeckRecord): QaCard[] {
  const parsed = parseAnkiTsv(deck.rawContent, {
    subjectId: deck.id,
    includeHistoricalAliases: false,
  });
  return sortCardsChronologically(parsed.cards);
}

/**
 * Convert parsed QaCards back into editable CustomCardInput rows for Deck Studio editing.
 */
export function cardsToCustomCardInputs(cards: QaCard[]): CustomCardInput[] {
  return cards.map((c) => ({
    id: c.id,
    question: c.question,
    answer: c.answer,
    reading: c.reading,
    unitNumber: c.lessonNumber ?? 1,
    unitTitle: c.lessonTitle || '基本',
    importance: c.importance,
    aliases: c.aliases
      ? c.aliases.map((a) => `${a.text}|${a.reading}`).join('、')
      : '',
  }));
}

export function createCustomDeckRecord(params: {
  id?: string;
  subjectName?: string;
  name: string;
  description?: string;
  unitPrefix: UnitPrefix;
  rawContent: string;
  forkedFromDeckId?: string;
  forkedFromLabel?: string;
  nowMs?: number;
}): {
  deck: CustomDeckRecord;
  cards: QaCard[];
  duplicateCount: number;
  skippedLines: number;
} {
  const now = params.nowMs ?? Date.now();
  const cleanName = params.name.trim() || 'マイ教材';
  const cleanSubjectName = params.subjectName?.trim() || 'その他';
  const subjectId = resolveSubjectId(cleanSubjectName);
  const id =
    params.id?.trim() ||
    `${subjectId}/custom_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const parsed = parseAnkiTsv(params.rawContent, {
    subjectId: id,
    includeHistoricalAliases: false,
  });
  const sorted = sortCardsChronologically(parsed.cards);
  const unitSet = new Set(sorted.map((c) => c.lessonId));
  const inputKind = inferInputKindFromCards(sorted);
  const cleanForkId = params.forkedFromDeckId?.trim() || undefined;
  const cleanForkLabel = params.forkedFromLabel?.trim() || undefined;

  const deck: CustomDeckRecord = {
    id,
    subjectId,
    subjectName: cleanSubjectName,
    name: cleanName,
    shortName: cleanName.length > 10 ? `${cleanName.slice(0, 10)}…` : cleanName,
    description:
      params.description?.trim() ||
      `全${unitSet.size}単元・${sorted.length}問`,
    unitPrefix: params.unitPrefix,
    inputKind,
    rawContent: params.rawContent,
    cardCount: sorted.length,
    unitCount: unitSet.size,
    ...(cleanForkId ? { forkedFromDeckId: cleanForkId } : {}),
    ...(cleanForkLabel ? { forkedFromLabel: cleanForkLabel } : {}),
    createdAt: now,
    updatedAt: now,
  };

  return {
    deck,
    cards: sorted,
    duplicateCount: parsed.duplicateCount,
    skippedLines: parsed.skippedLines,
  };
}

function makeUniqueCustomDeckName(
  subjectId: string,
  baseName: string,
  suffixLabel: string,
  existingCustomDecks: CustomDeckRecord[]
): string {
  const usedNames = new Set(
    existingCustomDecks
      .filter((d) => d.subjectId === subjectId)
      .map((d) => d.name.trim())
  );
  const firstCandidate = `${baseName}（${suffixLabel}）`;
  if (!usedNames.has(firstCandidate)) return firstCandidate;
  let n = 2;
  while (usedNames.has(`${baseName}（${suffixLabel} ${n}）`)) {
    n += 1;
  }
  return `${baseName}（${suffixLabel} ${n}）`;
}

/**
 * Copy (fork) an official built-in material into an editable CustomDeckRecord
 * under the same 教科名, preserving provenance metadata and isolating card IDs.
 */
export function createForkedCustomDeck(params: {
  sourceDeck: SubjectDeckDefinition;
  rawContent: string;
  existingCustomDecks: CustomDeckRecord[];
  nowMs?: number;
}): CustomDeckRecord {
  const name = makeUniqueCustomDeckName(
    params.sourceDeck.subjectId,
    params.sourceDeck.name,
    'カスタム',
    params.existingCustomDecks
  );
  const { deck } = createCustomDeckRecord({
    subjectName: params.sourceDeck.subjectName,
    name,
    description: params.sourceDeck.description,
    unitPrefix: params.sourceDeck.unitPrefix,
    rawContent: params.rawContent,
    forkedFromDeckId: params.sourceDeck.id,
    forkedFromLabel: formatDeckFullLabel(params.sourceDeck),
    nowMs: params.nowMs,
  });
  return deck;
}

/**
 * Duplicate an existing custom deck into a new independent copy with a fresh ID.
 */
export function createDuplicatedCustomDeck(
  source: CustomDeckRecord,
  existingCustomDecks: CustomDeckRecord[],
  nowMs?: number
): CustomDeckRecord {
  const cleanBase = source.name.replace(/（コピー(?:\s+\d+)?）$/, '').trim() || source.name;
  const name = makeUniqueCustomDeckName(
    source.subjectId,
    cleanBase,
    'コピー',
    existingCustomDecks
  );
  const { deck } = createCustomDeckRecord({
    subjectName: source.subjectName,
    name,
    description: source.description,
    unitPrefix: source.unitPrefix,
    rawContent: source.rawContent,
    forkedFromDeckId: source.forkedFromDeckId,
    forkedFromLabel: source.forkedFromLabel,
    nowMs,
  });
  return deck;
}

export function sanitizeCustomDeckRecord(raw: unknown): CustomDeckRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    !obj.id.trim() ||
    typeof obj.name !== 'string' ||
    !obj.name.trim() ||
    typeof obj.rawContent !== 'string' ||
    !obj.rawContent.trim()
  ) {
    return null;
  }

  const unitPrefix: UnitPrefix = isValidUnitPrefix(obj.unitPrefix)
    ? obj.unitPrefix
    : '単元';
  const parsed = parseAnkiTsv(obj.rawContent, {
    subjectId: obj.id,
    includeHistoricalAliases: false,
  });
  if (parsed.cards.length === 0) return null;

  const unitCount = new Set(parsed.cards.map((c) => c.lessonId)).size;
  const inputKind: SubjectInputKind = isValidInputKind(obj.inputKind)
    ? obj.inputKind
    : inferInputKindFromCards(parsed.cards);
  const cleanSubjectName =
    typeof obj.subjectName === 'string' && obj.subjectName.trim()
      ? obj.subjectName.trim()
      : 'その他';
  const cleanSubjectId =
    typeof obj.subjectId === 'string' && obj.subjectId.trim()
      ? obj.subjectId.trim()
      : resolveSubjectId(cleanSubjectName);

  const forkedFromDeckId =
    typeof obj.forkedFromDeckId === 'string' && obj.forkedFromDeckId.trim()
      ? obj.forkedFromDeckId.trim()
      : undefined;
  const forkedFromLabel =
    typeof obj.forkedFromLabel === 'string' && obj.forkedFromLabel.trim()
      ? obj.forkedFromLabel.trim()
      : undefined;

  return {
    id: obj.id.trim(),
    subjectId: cleanSubjectId,
    subjectName: cleanSubjectName,
    name: obj.name.trim(),
    shortName:
      typeof obj.shortName === 'string' && obj.shortName.trim()
        ? obj.shortName.trim()
        : obj.name.trim().slice(0, 10),
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : `全${unitCount}単元・${parsed.cards.length}問`,
    unitPrefix,
    inputKind,
    rawContent: obj.rawContent,
    cardCount: parsed.cards.length,
    unitCount,
    ...(forkedFromDeckId ? { forkedFromDeckId } : {}),
    ...(forkedFromLabel ? { forkedFromLabel } : {}),
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : Date.now(),
  };
}

export function loadCustomDecks(): CustomDeckRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_DECKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: CustomDeckRecord[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const clean = sanitizeCustomDeckRecord(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        list.push(clean);
      }
    }
    return list;
  } catch {
    return [];
  }
}

export function saveCustomDecks(decks: CustomDeckRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_DECKS_STORAGE_KEY, JSON.stringify(decks));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeCustomDecks(
  existing: CustomDeckRecord[],
  incoming: unknown
): CustomDeckRecord[] {
  if (!Array.isArray(incoming)) return existing;
  const map = new Map<string, CustomDeckRecord>();
  for (const deck of existing) {
    map.set(deck.id, deck);
  }
  for (const raw of incoming) {
    const clean = sanitizeCustomDeckRecord(raw);
    if (!clean) continue;
    const prev = map.get(clean.id);
    if (!prev || clean.updatedAt >= prev.updatedAt) {
      map.set(clean.id, clean);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Generate a clean downloadable TSV template showing Japanese, English, and Science examples.
 */
export function generateDeckTemplateTsv(): string {
  return [
    '#separator:tab',
    '問題\t答え\t単元タグ\tよみ（英語・かなは省略可）',
    '細胞内の呼吸でATPを産生する小器官は？\tミトコンドリア\t単元_1_細胞と代謝\tみとこんどりあ',
    '光合成を行う植物細胞の小器官は？\t葉緑体\t単元_1_細胞と代謝\tようりょくたい',
    'DNAの二重らせん構造を提唱した2人は？\tワトソン、クリック\t単元_2_遺伝子の働き\tわとそん／くりっく',
    '〜を楽しみに待つ（熟語）\tlook forward to\tUnit_1_重要熟語\t',
  ].join('\n');
}

/**
 * Trigger a browser UTF-8 TSV file download for any official or custom material.
 */
export function downloadTsvFile(filenameBase: string, content: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const safeName = filenameBase.replace(/[/\\?%*:|"<>]/g, '_').trim() || 'typle-deck';
  const blob = new Blob([content], {
    type: 'text/tab-separated-values;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.tsv') ? safeName : `${safeName}.tsv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
