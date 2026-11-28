export type ImportanceLevel = '最重要' | '重要' | '標準';

export type MasteryStatus = 'unstudied' | 'mastered' | 'review';

export type ActiveTab = 'study' | 'list' | 'lessons';

export type AppMode = 'study' | 'typing';

export type QuestionType = 'term' | 'cloze';

export type TypingQuestionFilter = 'all' | 'term' | 'cloze';

export type TypingDifficulty = 'normal' | 'high';

export type SpeechEngine = 'gemini' | 'aivis' | 'browser';

export type GeminiVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export type PlaybackMode = 'qa-pause' | 'qa-direct' | 'question-only';

export type PlaybackPhase =
  | 'idle'
  | 'reading-question'
  | 'thinking-pause'
  | 'reading-answer'
  | 'next-pause';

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

export interface AivisSpeakerStyle {
  id: number;
  speakerName: string;
  styleName: string;
  label: string;
}

export interface AudioSettings {
  engine: SpeechEngine;
  geminiVoice: GeminiVoiceName;
  rate: number; // 0.7 - 2.0
  thinkingPauseSec: number; // 0.5 - 8.0
  nextCardPauseSec: number; // 0.5 - 5.0
  mode: PlaybackMode;
  voiceURI: string;
  aivisUrl: string;
  aivisSpeakerId: number | null;
  loop: boolean;
  shuffle: boolean;
  alwaysShowAnswer: boolean;
  naturalSpeechCleanup: boolean;
  typingSfx: boolean;
  typingSfxVolume: number; // 0.2 - 1.0
  typingAutoSpeak: boolean;
}
