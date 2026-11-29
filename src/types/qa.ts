export type ImportanceLevel = '最重要' | '重要' | '標準';

export type MasteryStatus = 'unstudied' | 'mastered' | 'review';

export type AppMode = 'typing' | 'review' | 'progress' | 'rankings' | 'materials';

export type MaterialSource = 'builtin' | 'custom';

export type QuestionType = 'term' | 'cloze';

export type TypingQuestionFilter = 'all' | 'term' | 'cloze';

export type TypingDifficulty = 'normal' | 'high';

export type ClozeSegment =
  | { kind: 'text'; text: string }
  | { kind: 'blank'; text: string; reading: string };

export interface AnswerPart {
  text: string;
  reading: string;
}

export interface QaCard {
  id: string;
  originalIndex: number;
  question: string;
  answer: string;
  reading: string;
  /** Structured individual answers when a term question requires multiple answers */
  answerParts?: AnswerPart[];
  /** Standard alternative names (別名) accepted in normal mode and also required in high-level mode */
  aliases?: AnswerPart[];
  questionType: QuestionType;
  clozeSegments?: ClozeSegment[];
  lessonId: string;
  lessonNumber: number | null;
  lessonTitle: string;
  categories: string[];
  regions: string[];
  importance: ImportanceLevel;
  rawTags: string[];
}

export interface ParsedDeckResult {
  cards: QaCard[];
  duplicateCount: number;
  skippedLines: number;
}

export interface LessonSummary {
  lessonId: string;
  lessonNumber: number | null;
  lessonTitle: string;
  totalCount: number;
  masteredCount: number;
  reviewCount: number;
  topImportantCount: number;
}

export interface FilterState {
  /** Empty array means all lessons; non-empty selects specific lesson tag IDs */
  selectedLessonIds: string[];
  importance: 'all' | '最重要' | '重要';
  mastery: 'all' | 'unmastered' | 'review' | 'mastered';
  searchQuery: string;
}

export interface AudioSettings {
  typingSfx: boolean;
  typingSfxVolume: number; // 0.2 - 1.0
}

export type UnitPrefix = '授業' | '単元' | '章' | 'Unit' | 'Chapter';

export type SubjectInputKind = 'japanese' | 'english' | 'mixed';

export interface SubjectDeckDefinition {
  /** Hierarchical material/deck ID: `${subjectId}/${materialSlug}` */
  id: string;
  /** Level 1: Subject ID (e.g. 'history_sogo', 'english') */
  subjectId: string;
  /** Level 1: Subject display name (e.g. '歴史総合', '英語') */
  subjectName: string;
  /** Level 2: Material display name (e.g. '一問一答', '暗唱例文集') */
  name: string;
  shortName: string;
  description: string;
  unitPrefix: UnitPrefix;
  source: MaterialSource;
  inputKind: SubjectInputKind;
  /** Asset path for built-in materials loaded via fetch */
  assetUrl?: string;
  /** Known card/unit counts for quick display in Materials Library */
  cardCount?: number;
  unitCount?: number;
  /** Provenance metadata when a custom deck was copied from an official material */
  forkedFromDeckId?: string;
  forkedFromLabel?: string;
}

export interface SubjectGroup {
  subjectId: string;
  subjectName: string;
  materials: SubjectDeckDefinition[];
}

export interface CustomCardInput {
  id?: string;
  question: string;
  answer: string;
  reading: string;
  unitNumber: number | null;
  unitTitle: string;
  importance?: ImportanceLevel;
  aliases?: string;
}

export interface CustomDeckRecord {
  id: string;
  subjectId: string;
  subjectName: string;
  name: string;
  shortName: string;
  description: string;
  unitPrefix: UnitPrefix;
  inputKind: SubjectInputKind;
  /** Canonical TSV payload so both Studio-created and imported CSV/TSV decks share one clean parser */
  rawContent: string;
  cardCount: number;
  unitCount: number;
  /** Provenance metadata when copied from an official material */
  forkedFromDeckId?: string;
  forkedFromLabel?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SubjectScopeState {
  selectedLessonIds: string[];
  importance: FilterState['importance'];
  typingCursors: Record<string, number>;
}

