import type {
  FilterState,
  LessonSummary,
  MasteryStatus,
  QaCard,
  UnitPrefix,
} from '../types/qa';

export type MasteryMap = Record<string, MasteryStatus>;

export function getCardStatus(masteryMap: MasteryMap, cardId: string): MasteryStatus {
  return masteryMap[cardId] ?? 'unstudied';
}

/**
 * Sort cards chronologically by lesson number ascending (e.g. 20 -> 33),
 * preserving original order within each lesson.
 */
export function sortCardsChronologically(cards: QaCard[]): QaCard[] {
  return [...cards].sort((a, b) => {
    const aNum = a.lessonNumber ?? Number.MAX_SAFE_INTEGER;
    const bNum = b.lessonNumber ?? Number.MAX_SAFE_INTEGER;
    if (aNum !== bNum) {
      return aNum - bNum;
    }
    return a.originalIndex - b.originalIndex;
  });
}

/**
 * Filter cards according to selected lesson tags, importance, mastery status, and search query.
 */
export function filterCards(
  cards: QaCard[],
  filter: FilterState,
  masteryMap: MasteryMap
): QaCard[] {
  const query = filter.searchQuery.trim().toLowerCase();
  const lessonSet =
    filter.selectedLessonIds.length > 0
      ? new Set(filter.selectedLessonIds)
      : null;

  return cards.filter((card) => {
    if (lessonSet && !lessonSet.has(card.lessonId)) {
      return false;
    }

    if (filter.importance !== 'all' && card.importance !== filter.importance) {
      return false;
    }

    const status = getCardStatus(masteryMap, card.id);
    if (filter.mastery === 'mastered' && status !== 'mastered') {
      return false;
    }
    if (filter.mastery === 'review' && status !== 'review') {
      return false;
    }
    if (filter.mastery === 'unmastered' && status === 'mastered') {
      return false;
    }

    if (query) {
      const searchable = [
        card.question,
        card.answer,
        card.lessonTitle,
        ...card.categories,
        ...card.regions,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Toggle a single lesson tag ID in the active selection.
 */
export function toggleLessonSelection(
  selectedLessonIds: string[],
  lessonId: string
): string[] {
  if (selectedLessonIds.includes(lessonId)) {
    return selectedLessonIds.filter((id) => id !== lessonId);
  }
  return [...selectedLessonIds, lessonId];
}

/**
 * Select all lesson tag IDs whose lessonNumber falls inclusively between
 * startNumber and endNumber (order-insensitive).
 */
export function selectLessonRange(
  lessons: LessonSummary[],
  startNumber: number,
  endNumber: number
): string[] {
  const low = Math.min(startNumber, endNumber);
  const high = Math.max(startNumber, endNumber);
  return lessons
    .filter(
      (l) => l.lessonNumber !== null && l.lessonNumber >= low && l.lessonNumber <= high
    )
    .map((l) => l.lessonId);
}

export function formatUnitNoun(unitPrefix: UnitPrefix = '授業'): string {
  return unitPrefix;
}

export function formatUnitLabel(
  lessonNumber: number | null,
  unitPrefix: UnitPrefix = '授業',
  fallback = 'その他'
): string {
  if (lessonNumber === null) return fallback;
  if (unitPrefix === '章') return `第${lessonNumber}章`;
  const spacer = unitPrefix === 'Unit' || unitPrefix === 'Chapter' ? ' ' : '';
  return `${unitPrefix}${spacer}${lessonNumber}`;
}

/**
 * Format active lesson tag selection compactly with contiguous run compression
 * (e.g. "全範囲", "授業20", "授業20〜24", "Unit 1〜3", "単元1・3").
 */
export function formatSelectedLessonsSummary(
  selectedLessonIds: string[],
  lessons: LessonSummary[],
  unitPrefix: UnitPrefix = '授業'
): string {
  if (
    selectedLessonIds.length === 0 ||
    (lessons.length > 0 && selectedLessonIds.length >= lessons.length)
  ) {
    return '全範囲';
  }

  const selectedSet = new Set(selectedLessonIds);
  const matched = lessons.filter((l) => selectedSet.has(l.lessonId));
  if (matched.length === 0) return '全範囲';

  const numbered = matched
    .filter((l): l is LessonSummary & { lessonNumber: number } => l.lessonNumber !== null)
    .sort((a, b) => a.lessonNumber - b.lessonNumber);
  const unnumbered = matched.filter((l) => l.lessonNumber === null);

  const parts: string[] = [];
  if (numbered.length > 0) {
    let runStart = numbered[0].lessonNumber;
    let runPrev = numbered[0].lessonNumber;

    const flush = () => {
      if (runStart === runPrev) {
        parts.push(`${runStart}`);
      } else {
        parts.push(`${runStart}〜${runPrev}`);
      }
    };

    for (let i = 1; i < numbered.length; i += 1) {
      const cur = numbered[i].lessonNumber;
      if (cur === runPrev + 1) {
        runPrev = cur;
      } else {
        flush();
        runStart = cur;
        runPrev = cur;
      }
    }
    flush();
  }

  for (const item of unnumbered) {
    parts.push(item.lessonTitle);
  }

  if (numbered.length > 0) {
    if (unitPrefix === '章') {
      return `第${parts.join('・')}章`;
    }
    const spacer = unitPrefix === 'Unit' || unitPrefix === 'Chapter' ? ' ' : '';
    return `${unitPrefix}${spacer}${parts.join('・')}`;
  }
  return parts.join('・');
}

/**
 * Deterministic Fisher-Yates shuffle using a seeded PRNG (Mulberry32)
 * so shuffle order is reproducible and unit-testable.
 */
export function shuffleCards<T>(items: T[], seed: number): T[] {
  const copy = [...items];
  let t = seed >>> 0;
  const nextRand = () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Aggregate per-lesson summaries in chronological lesson order.
 */
export function buildLessonSummaries(
  cards: QaCard[],
  masteryMap: MasteryMap
): LessonSummary[] {
  const map = new Map<string, LessonSummary>();

  for (const card of cards) {
    let entry = map.get(card.lessonId);
    if (!entry) {
      entry = {
        lessonId: card.lessonId,
        lessonNumber: card.lessonNumber,
        lessonTitle: card.lessonTitle,
        totalCount: 0,
        masteredCount: 0,
        reviewCount: 0,
        topImportantCount: 0,
      };
      map.set(card.lessonId, entry);
    }

    entry.totalCount += 1;
    if (card.importance === '最重要') {
      entry.topImportantCount += 1;
    }
    const status = getCardStatus(masteryMap, card.id);
    if (status === 'mastered') {
      entry.masteredCount += 1;
    } else if (status === 'review') {
      entry.reviewCount += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const aNum = a.lessonNumber ?? Number.MAX_SAFE_INTEGER;
    const bNum = b.lessonNumber ?? Number.MAX_SAFE_INTEGER;
    if (aNum !== bNum) {
      return aNum - bNum;
    }
    return a.lessonTitle.localeCompare(b.lessonTitle, 'ja');
  });
}

/**
 * Compute next card index safely with optional looping.
 * Returns null if at the end and loop is false.
 */
export function getNextCardIndex(
  currentIndex: number,
  total: number,
  loop: boolean
): number | null {
  if (total <= 0) return null;
  if (currentIndex + 1 < total) {
    return currentIndex + 1;
  }
  return loop ? 0 : null;
}

/**
 * Compute previous card index safely with optional wrapping.
 */
export function getPrevCardIndex(
  currentIndex: number,
  total: number,
  loop: boolean
): number | null {
  if (total <= 0) return null;
  if (currentIndex > 0) {
    return currentIndex - 1;
  }
  return loop ? total - 1 : null;
}

export function formatLessonLabel(lessonNumber: number | null, lessonTitle: string): string {
  if (lessonNumber !== null) {
    return `第${lessonNumber}回 ${lessonTitle}`;
  }
  return lessonTitle;
}

export function formatCardCounter(index: number, total: number): string {
  if (total === 0) return '000 / 000';
  const padWidth = Math.max(3, String(total).length);
  return `${String(index + 1).padStart(padWidth, '0')} / ${String(total).padStart(padWidth, '0')}`;
}
