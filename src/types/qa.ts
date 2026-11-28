export type ImportanceLevel = '最重要' | '重要' | '標準';

export type MasteryStatus = 'unstudied' | 'mastered' | 'review';

export type AppMode = 'typing' | 'review' | 'progress' | 'rankings';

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
