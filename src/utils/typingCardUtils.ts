import type { AnswerPart, QaCard } from '../types/qa';
import { isTypableReading } from './romajiEngine';

export interface BlankTarget {
  segmentIndex: number;
  text: string;
  reading: string;
}

export function getClozeBlanks(card: QaCard): BlankTarget[] {
  if (card.questionType !== 'cloze' || !card.clozeSegments) return [];
  const blanks: BlankTarget[] = [];
  card.clozeSegments.forEach((seg, idx) => {
    if (seg.kind === 'blank') {
      blanks.push({
        segmentIndex: idx,
        text: seg.text,
        reading: seg.reading,
      });
    }
  });
  return blanks;
}

export function isMultiAnswerTerm(card: QaCard): boolean {
  return (
    card.questionType === 'term' &&
    Array.isArray(card.answerParts) &&
    card.answerParts.length >= 2
  );
}

export function hasCardAliases(card: QaCard): boolean {
  return (
    card.questionType === 'term' &&
    !isMultiAnswerTerm(card) &&
    Array.isArray(card.aliases) &&
    card.aliases.length > 0
  );
}

export function buildAliasParts(card: QaCard): AnswerPart[] {
  return [
    { text: card.answer, reading: card.reading },
    ...(card.aliases ?? []),
  ];
}

export function isTypableCard(card: QaCard): boolean {
  if (card.questionType === 'cloze') {
    const blanks = getClozeBlanks(card);
    return blanks.length > 0 && blanks.every((b) => isTypableReading(b.reading));
  }
  if (isMultiAnswerTerm(card)) {
    return card.answerParts!.every((p) => isTypableReading(p.reading));
  }
  if (!isTypableReading(card.reading)) return false;
  if (card.aliases && card.aliases.length > 0) {
    return card.aliases.every((a) => isTypableReading(a.reading));
  }
  return true;
}

export interface AccuracyBarTone {
  barClass: string;
  textClass: string;
}

export function getAccuracyBarTone(pct: number | null): AccuracyBarTone {
  if (pct === null) {
    return {
      barClass: 'bg-[#E8EAE6] dark:bg-[#2A2E35]',
      textClass: 'text-[#9AA0A6] dark:text-[#6B7280]',
    };
  }
  if (pct >= 80) {
    return {
      barClass: 'bg-[#94D82D] dark:bg-[#C7F36B]',
      textClass: 'text-[#3D6E0A] dark:text-[#C7F36B]',
    };
  }
  if (pct >= 50) {
    return {
      barClass: 'bg-[#245BDB] dark:bg-[#5B87F5]',
      textClass: 'text-[#245BDB] dark:text-[#8AB0F8]',
    };
  }
  return {
    barClass: 'bg-[#FF885E] dark:bg-[#FF885E]',
    textClass: 'text-[#B8421B] dark:text-[#FF885E]',
  };
}
