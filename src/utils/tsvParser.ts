import type {
  AnswerPart,
  ClozeSegment,
  ImportanceLevel,
  ParsedDeckResult,
  QaCard,
  QuestionType,
} from '../types/qa';
import { normalizeReadingForTyping } from './romajiEngine';

export interface ParseDeckOptions {
  /** Subject namespace for collision-free card IDs across subjects */
  subjectId?: string;
  /** Whether to merge built-in modern history aliases (default: true for history_sogo or unspecified) */
  includeHistoricalAliases?: boolean;
}

/**
 * Compute a stable short FNV-1a hex hash so card identity persists across sessions.
 * When subjectId is provided, returns a namespaced `${subjectId}::qa_<hash>` ID.
 */
export function stableCardId(
  question: string,
  answer: string,
  subjectId?: string
): string {
  const input = `${question.trim()}||${answer.trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const base = `qa_${(hash >>> 0).toString(16).padStart(8, '0')}`;
  const ns = subjectId?.trim();
  return ns ? `${ns}::${base}` : base;
}

/**
 * Strip basic HTML markup and decode common HTML entities safely into plain text.
 */
export function sanitizeFieldText(raw: string): string {
  let text = raw.trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    text = text.slice(1, -1).replace(/""/g, '"');
  }
  text = text.replace(/<br\s*\/?>/gi, ' ');
  text = text.replace(/<[^>]+>/g, '');
  text = text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'");
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Remove parenthetical supplementary notes like （...） or (...) from an answer
 * and trim redundant wrapping quotation marks so answers are concise and easy to type.
 */
export function cleanAnswerForStudy(rawAnswer: string): string {
  let cleaned = rawAnswer.trim();

  // Repeatedly strip full-width and half-width parentheticals (handles nested or multiple)
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(/[（(][^（）()]*[）)]/g, '');
  }

  // Normalize leftover spacing around punctuation
  cleaned = cleaned
    .replace(/\s+/g, ' ')
    .replace(/\s*([、。・])/g, '$1')
    .replace(/([、・])\s+/g, '$1')
    .replace(/、+/g, '、')
    .replace(/^、|、$/g, '')
    .trim();

  // Remove wrapping 「...」 or 『...』 when the entire answer is wrapped in a single pair
  if (
    cleaned.length >= 3 &&
    ((cleaned.startsWith('「') && cleaned.endsWith('」') && !cleaned.slice(1, -1).includes('」')) ||
      (cleaned.startsWith('『') && cleaned.endsWith('』') && !cleaned.slice(1, -1).includes('』')))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Fallback: if everything was inside parentheses, unwrap them rather than returning empty
  if (!cleaned) {
    return rawAnswer.replace(/[（()）]/g, '').trim();
  }

  return cleaned;
}

/**
 * Parse a cloze template containing [[surface|reading]] markers into structured segments.
 * Returns null if no valid blank markers exist.
 */
export function parseClozeTemplate(template: string): ClozeSegment[] | null {
  const trimmed = template.trim();
  if (!trimmed) return null;

  const regex = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;
  const segments: ClozeSegment[] = [];
  let lastIndex = 0;
  let blankCount = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(trimmed)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: 'text',
        text: trimmed.slice(lastIndex, match.index),
      });
    }
    const surface = match[1].trim();
    const reading = match[2].trim();
    if (surface && reading) {
      segments.push({ kind: 'blank', text: surface, reading });
      blankCount += 1;
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < trimmed.length) {
    segments.push({
      kind: 'text',
      text: trimmed.slice(lastIndex),
    });
  }

  return blankCount > 0 ? segments : null;
}

/**
 * Infer a reading automatically when an imported answer has no explicit reading column
 * and consists solely of hiragana, katakana, ASCII alphanumeric, or simple separators.
 */
export function deriveFallbackReading(answer: string): string {
  // Strip textbook inline alternatives like "[isn't]", "[= I'll]", "[= an umbrella]" from typing target
  const candidate = answer
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/［[^］]*］/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!candidate) return '';
  const hasKanji = /[\u4E00-\u9FFF\u3400-\u4DBF々]/.test(candidate);
  if (hasKanji) return '';
  return normalizeReadingForTyping(candidate);
}

/**
 * Parse a multi-answer term entry when the answer contains comma-separated items
 * (e.g., "学制、徴兵令、地租改正") and the reading column separates each item with
 * `／`, `/`, `、`, or `|` (or when all items are kana-only and can be derived automatically).
 * Returns undefined for single-answer cards and English sentences containing grammatical commas.
 */
export function parseAnswerParts(
  answer: string,
  explicitReading: string
): AnswerPart[] | undefined {
  // Do not split English sentences on grammatical commas (e.g., "It's hot today, isn't it?")
  const hasJapaneseDelimiter = /[、，]/.test(answer);
  const looksLikeEnglishSentence =
    !hasJapaneseDelimiter &&
    (/[a-zA-Z]+\s+[a-zA-Z]+/.test(answer) || /[.?!]$/.test(answer.trim()));
  if (looksLikeEnglishSentence) return undefined;

  const surfaceItems = answer
    .split(/[、,，]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (surfaceItems.length < 2) return undefined;

  if (explicitReading) {
    const readingItems = explicitReading
      .split(/[／/|、,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (readingItems.length === surfaceItems.length) {
      return surfaceItems.map((text, idx) => ({
        text,
        reading: readingItems[idx],
      }));
    }
  }

  // Fallback for kana/ASCII-only multi-item answers without explicit delimiter
  const derived = surfaceItems.map((text) => deriveFallbackReading(text));
  if (derived.every((r) => r.length > 0)) {
    return surfaceItems.map((text, idx) => ({
      text,
      reading: derived[idx],
    }));
  }

  return undefined;
}

export interface ParsedTagMetadata {
  lessonId: string;
  lessonNumber: number | null;
  lessonTitle: string;
  categories: string[];
  regions: string[];
  importance: ImportanceLevel;
  rawTags: string[];
}

export function parseTagsColumn(rawTagField: string): ParsedTagMetadata {
  let cleaned = rawTagField.trim();
  if (cleaned.length >= 2 && cleaned.startsWith('"') && cleaned.endsWith('"')) {
    cleaned = cleaned.slice(1, -1).replace(/""/g, '"').trim();
  }

  const tokens = cleaned
    .split(/\s+/)
    .map((token) => token.replace(/^#+/, '').trim())
    .filter(Boolean);

  let lessonId = 'unassigned';
  let lessonNumber: number | null = null;
  let lessonTitle = 'その他';
  const categories: string[] = [];
  const regions: string[] = [];
  let importance: ImportanceLevel = '標準';
  const plainTokens: string[] = [];

  for (const token of tokens) {
    const structuredUnitMatch =
      /^(?:授業|単元|unit|chapter|section|lesson|第)(\d+)(?:回|章|課)?(?:[_:\-](.+))?$/i.exec(
        token
      ) ??
      /^(?:授業|単元|unit|chapter|section|lesson)_(\d+)(?:_(.+))?$/i.exec(token);

    if (structuredUnitMatch) {
      lessonNumber = Number.parseInt(structuredUnitMatch[1], 10);
      const rawTitle = structuredUnitMatch[2]?.replace(/_/g, ' ').trim();
      lessonTitle = rawTitle || `単元${lessonNumber}`;
      lessonId = `lesson_${String(lessonNumber).padStart(2, '0')}`;
    } else if (
      /^(?:授業|単元|unit|chapter)_(.+)$/i.test(token)
    ) {
      const rest = token.replace(/^(?:授業|単元|unit|chapter)_/i, '');
      lessonTitle = rest.replace(/_/g, ' ').trim() || 'その他';
      lessonId = `lesson_${rest}`;
    } else if (token.startsWith('重要度_')) {
      const val = token.slice('重要度_'.length);
      if (val === '最重要') {
        importance = '最重要';
      } else if (val === '重要') {
        importance = '重要';
      }
    } else if (token.startsWith('地域_')) {
      const region = token.slice('地域_'.length).trim();
      if (region && !regions.includes(region)) {
        regions.push(region);
      }
    } else if (token.startsWith('分類_') || token.startsWith('分野_')) {
      const category = token.replace(/^(分類_|分野_)/, '').trim();
      if (category && !categories.includes(category)) {
        categories.push(category);
      }
    } else if (token === '基本編' || token === '発展編') {
      if (!categories.includes(token)) {
        categories.push(token);
      }
    } else {
      plainTokens.push(token);
    }
  }

  // Fallback for simple CSV/TSV unit labels like "Unit 1 重要熟語" or "細胞と代謝"
  if (lessonId === 'unassigned' && plainTokens.length > 0) {
    const joined = plainTokens.join(' ').trim();
    const looseNumbered =
      /^(?:授業|単元|unit|chapter|section|lesson|第)\s*(\d+)(?:回|章|課)?(?:\s*[:：\-]?\s*(.+))?$/i.exec(
        joined
      );
    if (looseNumbered) {
      lessonNumber = Number.parseInt(looseNumbered[1], 10);
      lessonTitle = looseNumbered[2]?.trim() || `単元${lessonNumber}`;
      lessonId = `lesson_${String(lessonNumber).padStart(2, '0')}`;
    } else if (joined) {
      lessonTitle = joined;
      lessonId = `unit_${joined}`;
    }
  }

  return {
    lessonId,
    lessonNumber,
    lessonTitle,
    categories,
    regions,
    importance,
    rawTags: tokens,
  };
}

/**
 * Standard Japanese Modern History (歴史総合) alternative names (別名).
 * Each entry provides a canonical textbook alias accepted in Normal mode
 * and additionally required alongside the primary answer in High-Level mode.
 */
export const HISTORICAL_ALIAS_MAP: Record<string, AnswerPart[]> = {
  // Lesson 20
  日朝修好条規: [{ text: '江華島条約', reading: 'こうかとうじょうやく' }],
  領事裁判権: [{ text: '治外法権', reading: 'ちがいほうけん' }],
  // Lesson 21
  大日本帝国憲法: [{ text: '明治憲法', reading: 'めいじけんぽう' }],
  // Lesson 22
  南アフリカ戦争: [{ text: 'ブール戦争', reading: 'ぶーるせんそう' }],
  米西戦争: [{ text: 'アメリカ・スペイン戦争', reading: 'あめりかすぺいんせんそう' }],
  // Lesson 23
  甲午農民戦争: [{ text: '東学党の乱', reading: 'とうがくとうのらん' }],
  下関条約: [{ text: '日清講和条約', reading: 'にっしんこうわじょうやく' }],
  // Lesson 24
  戊戌の変法: [{ text: '百日維新', reading: 'ひゃくにちいしん' }],
  義和団事件: [{ text: '北清事変', reading: 'ほくしんじへん' }],
  北京議定書: [{ text: '辛丑和約', reading: 'しんちゅうわやく' }],
  南満州鉄道株式会社: [{ text: '満鉄', reading: 'まんてつ' }],
  韓国併合: [{ text: '日韓併合', reading: 'にっかんへいごう' }],
  // Lesson 25
  ドンズー運動: [{ text: '東遊運動', reading: 'とうゆううんどう' }],
  光緒新政: [{ text: '清末新政', reading: 'しんまつしんせい' }],
  // Lesson 26
  再保障条約: [{ text: '独露再保障条約', reading: 'どくろさいほしょうじょうやく' }],
  // Lesson 27
  ロンドン条約: [{ text: 'ロンドン秘密条約', reading: 'ろんどんひみつじょうやく' }],
  // Lesson 28
  二月革命: [{ text: '三月革命', reading: 'さんがつかくめい' }],
  十月革命: [{ text: '十一月革命', reading: 'じゅういちがつかくめい' }],
  コミンテルン: [{ text: '第3インターナショナル', reading: 'だいさんいんたーなしょなる' }],
  新経済政策: [{ text: 'ネップ', reading: 'ねっぷ' }],
  ソヴィエト社会主義共和国連邦: [{ text: 'ソ連', reading: 'それん' }],
  // Lesson 29
  十四か条: [{ text: '十四か条の平和原則', reading: 'じゅうよんかじょうのへいわげんそく' }],
  不戦条約: [{ text: 'ケロッグ・ブリアン協定', reading: 'けろっぐぶりあんきょうてい' }],
  // Lesson 30
  'ムスタファ・ケマル': [{ text: 'アタテュルク', reading: 'あたてゅるく' }],
  'プールナ・スワラージ': [{ text: '完全独立', reading: 'かんぜんどくりつ' }],
  // Lesson 31
  '三・一独立運動': [{ text: '万歳事件', reading: 'ばんざいじけん' }],
  張作霖爆殺事件: [{ text: '満洲某重大事件', reading: 'まんしゅうぼうじゅうだいじけん' }],
  // Lesson 32
  '1924年移民法': [{ text: '排日移民法', reading: 'はいにちいみんほう' }],
  俸給生活者: [{ text: 'サラリーマン', reading: 'さらりーまん' }],
  KKK: [{ text: 'クー・クラックス・クラン', reading: 'くーくらっくすくらん' }],
  // Lesson 33
  男子普通選挙法: [{ text: '普通選挙法', reading: 'ふつうせんきょほう' }],
  // Lesson 34
  株の売買: [{ text: '投機', reading: 'とうき' }],
  ニューディール: [{ text: '新規まき直し', reading: 'しんきまきなおし' }],
  全国産業復興法: [{ text: 'NIRA', reading: 'nira' }],
  農業調整法: [{ text: 'AAA', reading: 'aaa' }],
  テネシー川流域開発公社: [{ text: 'TVA', reading: 'tva' }],
  イギリス連邦経済会議: [{ text: 'オタワ会議', reading: 'おたわかいぎ' }],
  ブロック経済圏: [{ text: 'ブロック経済', reading: 'ぶろっくけいざい' }],
  大規模な粛清: [{ text: '大粛清', reading: 'だいしゅくせい' }],
  // Lesson 35
  ナチ党: [
    {
      text: '国民社会主義ドイツ労働者党',
      reading: 'こくみんしゃかいしゅぎどいつろうどうしゃとう',
    },
  ],
  総統: [{ text: 'フューラー', reading: 'ふゅーらー' }],
  // Lesson 39
  フランス領インドシナ北部: [{ text: '北部仏印', reading: 'ほくぶふついん' }],
  アジア太平洋戦争: [{ text: '太平洋戦争', reading: 'たいへいようせんそう' }],
  // Lesson 41
  国際通貨基金: [{ text: 'IMF', reading: 'imf' }],
  国際復興開発銀行: [
    { text: 'IBRD', reading: 'ibrd' },
    { text: '世界銀行', reading: 'せかいぎんこう' },
  ],
  GATT: [
    {
      text: '関税と貿易に関する一般協定',
      reading: 'かんぜいとぼうえきにかんするいっぱんきょうてい',
    },
  ],
  WTO: [{ text: '世界貿易機関', reading: 'せかいぼうえききかん' }],
};

/**
 * Parse optional explicit aliases column (`表面|よみ` separated by `、` or `;`)
 * and merge with built-in historical aliases without duplicating the primary answer.
 */
export function resolveCardAliases(
  answer: string,
  primaryReading: string,
  rawAliasField = '',
  includeHistoricalAliases = true
): AnswerPart[] | undefined {
  const candidates: AnswerPart[] = [];

  if (rawAliasField.trim()) {
    const entries = rawAliasField
      .split(/[、,;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const entry of entries) {
      const pipeIdx = entry.indexOf('|');
      if (pipeIdx > 0) {
        const text = entry.slice(0, pipeIdx).trim();
        const reading = entry.slice(pipeIdx + 1).trim();
        if (text && reading) {
          candidates.push({ text, reading });
        }
      } else {
        const derived = deriveFallbackReading(entry);
        if (derived) {
          candidates.push({ text: entry, reading: derived });
        }
      }
    }
  }

  if (includeHistoricalAliases) {
    const builtin = HISTORICAL_ALIAS_MAP[answer];
    if (builtin) {
      candidates.push(...builtin);
    }
  }

  if (candidates.length === 0) return undefined;

  const seenReadings = new Set<string>([
    normalizeReadingForTyping(primaryReading),
  ]);
  const seenTexts = new Set<string>([answer]);
  const deduped: AnswerPart[] = [];

  for (const item of candidates) {
    const normReading = normalizeReadingForTyping(item.reading);
    if (
      !item.text ||
      !normReading ||
      seenTexts.has(item.text) ||
      seenReadings.has(normReading)
    ) {
      continue;
    }
    seenTexts.add(item.text);
    seenReadings.add(normReading);
    deduped.push({ text: item.text, reading: item.reading });
  }

  return deduped.length > 0 ? deduped : undefined;
}

/**
 * RFC-4180-aware line splitter for TSV/CSV/semicolon files.
 * Properly keeps commas inside double-quoted fields intact.
 */
export function splitDelimitedLine(line: string, separator: string): string[] {
  if (separator === '\t') {
    return line.split('\t');
  }
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"' && current.trim() === '') {
      inQuotes = true;
    } else if (ch === separator) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function detectDelimiterFromLines(lines: string[]): string {
  let tabLines = 0;
  let commaLines = 0;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (rawLine.includes('\t')) tabLines += 1;
    else if (rawLine.includes(',')) commaLines += 1;
    if (tabLines + commaLines >= 10) break;
  }
  if (tabLines === 0 && commaLines > 0) return ',';
  return '\t';
}

function isLikelyHeaderRow(question: string, answer: string): boolean {
  const q = question.trim().toLowerCase();
  const a = answer.trim().toLowerCase();
  const qHeaders = new Set(['問題', '問題文', '質問', 'question', 'prompt', 'front', '日本語']);
  const aHeaders = new Set(['答え', '解答', '正解', 'answer', 'back', '英語', '用語']);
  return qHeaders.has(q) && aHeaders.has(a);
}

/**
 * Parse an Anki-style TSV or standard CSV Q&A deck into structured, deduplicated cards.
 * Column layout:
 *   0: question
 *   1: answer (parentheses automatically stripped)
 *   2: tags / unit (optional: 授業_N_Title, 単元_N_Title, Unit_N_Title, or plain unit name)
 *   3: reading (optional hiragana/alphanumeric reading; auto-derived for kana & English)
 *   4: clozeTemplate (optional [[surface|reading]] markup for long descriptive questions)
 *   5: aliases (optional `表面|よみ` separated by `、` or `;`)
 */
export function parseAnkiTsv(
  content: string,
  options?: ParseDeckOptions
): ParsedDeckResult {
  const normalized = content.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);

  let explicitSeparator: string | null = null;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      const sepMatch = /^#separator:(.+)$/i.exec(trimmed);
      if (sepMatch) {
        const spec = sepMatch[1].trim().toLowerCase();
        if (spec === 'tab') explicitSeparator = '\t';
        else if (spec === 'comma') explicitSeparator = ',';
        else if (spec === 'semicolon') explicitSeparator = ';';
      }
      continue;
    }
    break;
  }

  const separator = explicitSeparator ?? detectDelimiterFromLines(lines);
  const subjectId = options?.subjectId?.trim() || undefined;
  const includeHistoricalAliases =
    options?.includeHistoricalAliases ??
    (!subjectId ||
      subjectId === 'history_sogo/ichimon_ittou' ||
      subjectId === 'history_sogo');

  const cards: QaCard[] = [];
  const seenKeys = new Set<string>();
  let duplicateCount = 0;
  let skippedLines = 0;
  let firstDataRowChecked = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const parts = splitDelimitedLine(rawLine, separator);
    if (parts.length < 2) {
      skippedLines += 1;
      continue;
    }

    const question = sanitizeFieldText(parts[0] ?? '');
    const rawAnswer = sanitizeFieldText(parts[1] ?? '');
    const answer = cleanAnswerForStudy(rawAnswer);
    if (!question || !answer) {
      skippedLines += 1;
      continue;
    }

    if (!firstDataRowChecked) {
      firstDataRowChecked = true;
      if (isLikelyHeaderRow(question, answer)) {
        continue;
      }
    }

    const dedupeKey = `${question}||${answer}`;
    if (seenKeys.has(dedupeKey)) {
      duplicateCount += 1;
      continue;
    }
    seenKeys.add(dedupeKey);

    const tagColumn = parts[2] ?? '';
    const meta = parseTagsColumn(tagColumn);

    const explicitReading = sanitizeFieldText(parts[3] ?? '');
    const rawCloze = sanitizeFieldText(parts[4] ?? '');
    const rawAliases = sanitizeFieldText(parts[5] ?? '');
    const clozeSegments = parseClozeTemplate(rawCloze);
    const questionType: QuestionType = clozeSegments ? 'cloze' : 'term';

    const answerParts =
      questionType === 'term'
        ? parseAnswerParts(answer, explicitReading)
        : undefined;

    const reading = answerParts
      ? answerParts.map((p) => p.reading).join('、')
      : explicitReading ||
        (clozeSegments
          ? clozeSegments
              .filter(
                (s): s is Extract<ClozeSegment, { kind: 'blank' }> =>
                  s.kind === 'blank'
              )
              .map((s) => s.reading)
              .join('・')
          : deriveFallbackReading(answer));

    const aliases =
      questionType === 'term' && !answerParts
        ? resolveCardAliases(answer, reading, rawAliases, includeHistoricalAliases)
        : undefined;

    cards.push({
      id: stableCardId(question, answer, subjectId),
      originalIndex: cards.length,
      question,
      answer,
      reading,
      answerParts,
      aliases,
      questionType,
      clozeSegments: clozeSegments ?? undefined,
      lessonId: meta.lessonId,
      lessonNumber: meta.lessonNumber,
      lessonTitle: meta.lessonTitle,
      categories: meta.categories,
      regions: meta.regions,
      importance: meta.importance,
      rawTags: meta.rawTags,
    });
  }

  // Ensure every deck's units have clean sequential lessonNumbers so per-unit accuracy charts work for ALL subjects
  const usedNumbers = new Set<number>();
  for (const card of cards) {
    if (card.lessonNumber !== null) {
      usedNumbers.add(card.lessonNumber);
    }
  }
  const unassignedIdToNumber = new Map<string, number>();
  let nextAutoNum = usedNumbers.size > 0 ? Math.max(...usedNumbers) + 1 : 1;
  const distinctUnassignedIds = new Set(
    cards.filter((c) => c.lessonNumber === null).map((c) => c.lessonId)
  );

  for (const card of cards) {
    if (card.lessonNumber !== null) continue;
    let assigned = unassignedIdToNumber.get(card.lessonId);
    if (assigned === undefined) {
      while (usedNumbers.has(nextAutoNum)) nextAutoNum += 1;
      assigned = nextAutoNum;
      usedNumbers.add(assigned);
      unassignedIdToNumber.set(card.lessonId, assigned);
      nextAutoNum += 1;
    }
    card.lessonNumber = assigned;
    if (
      card.lessonId === 'unassigned' &&
      distinctUnassignedIds.size === 1 &&
      usedNumbers.size === 1
    ) {
      card.lessonTitle = '全問題';
      card.lessonId = 'lesson_01';
    }
  }

  return {
    cards,
    duplicateCount,
    skippedLines,
  };
}
