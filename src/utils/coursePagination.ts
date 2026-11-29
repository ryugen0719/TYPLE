import type { UnitPrefix } from '../types/qa';
import { formatUnitLabel } from './studyEngine';

export interface CoursePage<T extends { lessonNumber: number }> {
  index: number;
  items: T[];
  startNumber: number;
  endNumber: number;
  /** Short compact range label (e.g. "1〜12") */
  shortLabel: string;
  /** Full unit-prefixed range label (e.g. "第1〜12章" or "授業20〜33") */
  label: string;
}

/**
 * Format a compact unit range label like "第1〜12章", "授業20〜33", or "Unit 1〜12".
 */
export function formatCourseRangeLabel(
  startNumber: number,
  endNumber: number,
  unitPrefix: UnitPrefix
): string {
  if (startNumber === endNumber) {
    return formatUnitLabel(startNumber, unitPrefix);
  }
  switch (unitPrefix) {
    case '章':
      return `第${startNumber}〜${endNumber}章`;
    case '授業':
      return `授業${startNumber}〜${endNumber}`;
    case '単元':
      return `単元${startNumber}〜${endNumber}`;
    case 'Unit':
      return `Unit ${startNumber}〜${endNumber}`;
    case 'Chapter':
      return `Ch.${startNumber}〜${endNumber}`;
    default:
      return `${startNumber}〜${endNumber}`;
  }
}

/**
 * Split an arbitrarily long ordered list of courses into balanced pages so that
 * course charts stay crisp and readable whether a deck has 5, 14, 24, or 100+ courses.
 * Avoids awkward 1-item tail pages by balancing items evenly across Math.ceil(n / maxPerPage) pages.
 */
export function buildCoursePages<T extends { lessonNumber: number }>(
  items: T[],
  maxPerPage: number,
  unitPrefix: UnitPrefix
): CoursePage<T>[] {
  if (items.length === 0) return [];
  const safeMax = Math.max(1, Math.floor(maxPerPage));
  const pageCount = Math.ceil(items.length / safeMax);
  const chunkSize = Math.ceil(items.length / pageCount);
  const pages: CoursePage<T>[] = [];

  for (let i = 0; i < pageCount; i += 1) {
    const slice = items.slice(i * chunkSize, (i + 1) * chunkSize);
    if (slice.length === 0) continue;
    const startNumber = slice[0].lessonNumber;
    const endNumber = slice[slice.length - 1].lessonNumber;
    pages.push({
      index: pages.length,
      items: slice,
      startNumber,
      endNumber,
      shortLabel:
        startNumber === endNumber
          ? String(startNumber)
          : `${startNumber}〜${endNumber}`,
      label: formatCourseRangeLabel(startNumber, endNumber, unitPrefix),
    });
  }

  return pages;
}

/**
 * Find the page index containing a specific lesson number (defaults to 0).
 */
export function findPageIndexForLesson<T extends { lessonNumber: number }>(
  pages: CoursePage<T>[],
  lessonNumber: number | null
): number {
  if (lessonNumber === null || pages.length <= 1) return 0;
  const idx = pages.findIndex((page) =>
    page.items.some((item) => item.lessonNumber === lessonNumber)
  );
  return idx >= 0 ? idx : 0;
}

/**
 * Compute balanced responsive grid column counts for the Home course accuracy grid
 * so up to 24 bars render cleanly without horizontal scrolling or label overlap:
 * - 1..14 bars: 1 row on desktop (14 cols max), up to 7 cols on mobile (2 rows for 14)
 * - 15..24 bars: 2 balanced rows on desktop (e.g. 12 cols x 2 rows for 24), 6 cols on mobile (4 rows)
 */
export function getReadyGridLayout(count: number): {
  desktopCols: number;
  mobileCols: number;
} {
  if (count <= 0) return { desktopCols: 1, mobileCols: 1 };
  if (count <= 7) {
    return { desktopCols: count, mobileCols: count };
  }
  if (count <= 14) {
    return {
      desktopCols: count,
      mobileCols: Math.ceil(count / 2),
    };
  }
  return {
    desktopCols: Math.ceil(count / 2),
    mobileCols: 6,
  };
}

/**
 * Filter a course list by number, formatted unit label, or title substring.
 */
export function matchesCourseQuery(
  item: { lessonNumber: number | null; lessonTitle: string },
  query: string,
  unitPrefix: UnitPrefix
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (item.lessonTitle.toLowerCase().includes(q)) return true;
  if (item.lessonNumber !== null) {
    if (String(item.lessonNumber).includes(q)) return true;
    const formatted = formatUnitLabel(item.lessonNumber, unitPrefix).toLowerCase();
    if (formatted.includes(q)) return true;
  }
  return false;
}
