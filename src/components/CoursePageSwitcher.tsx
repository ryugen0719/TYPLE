import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CoursePage } from '../utils/coursePagination';

interface CoursePageSwitcherProps<T extends { lessonNumber: number }> {
  pages: CoursePage<T>[];
  activePageIndex: number;
  onChangePage: (index: number) => void;
  /** Optional "show all" toggle (only shown when caller supports a panoramic view, e.g. <= 24 bars on desktop) */
  showAllOption?: boolean;
  isAllActive?: boolean;
  onSelectAll?: () => void;
  allLabel?: string;
  testIdPrefix: string;
  ariaLabel: string;
}

/**
 * Compact, single-line course range pager that scales gracefully from 2 pages
 * (e.g., 24 chapters -> 1〜12 | 13〜24) up to 10+ pages (100+ courses) without wrapping or overflowing.
 */
export function CoursePageSwitcher<T extends { lessonNumber: number }>({
  pages,
  activePageIndex,
  onChangePage,
  showAllOption = false,
  isAllActive = false,
  onSelectAll,
  allLabel = 'すべて',
  testIdPrefix,
  ariaLabel,
}: CoursePageSwitcherProps<T>) {
  if (pages.length <= 1) return null;

  const safeIndex = Math.max(0, Math.min(pages.length - 1, activePageIndex));
  const useCompactStepper = pages.length > 4;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={`${testIdPrefix}-course-pager`}
      className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] max-w-full overflow-x-auto"
    >
      {useCompactStepper ? (
        <>
          <button
            type="button"
            disabled={!isAllActive && safeIndex <= 0}
            onClick={() => onChangePage(Math.max(0, safeIndex - 1))}
            data-testid={`${testIdPrefix}-pager-prev`}
            aria-label="前の範囲"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-35 transition-colors shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <span
            data-testid={`${testIdPrefix}-pager-current`}
            className="px-2 font-mono text-[11px] font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums whitespace-nowrap"
          >
            {pages[safeIndex].label}{' '}
            <span className="font-normal text-[#5F6368] dark:text-[#9AA0A6]">
              ({safeIndex + 1}/{pages.length})
            </span>
          </span>
          <button
            type="button"
            disabled={!isAllActive && safeIndex >= pages.length - 1}
            onClick={() =>
              onChangePage(Math.min(pages.length - 1, safeIndex + 1))
            }
            data-testid={`${testIdPrefix}-pager-next`}
            aria-label="次の範囲"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2] hover:bg-[#EEF0EB] dark:hover:bg-[#242830] disabled:opacity-35 transition-colors shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </>
      ) : (
        pages.map((page) => {
          const active = !isAllActive && page.index === safeIndex;
          return (
            <button
              key={page.index}
              type="button"
              aria-pressed={active}
              data-testid={`${testIdPrefix}-page-${page.index}`}
              onClick={() => onChangePage(page.index)}
              className={`px-2.5 py-1 min-h-[28px] rounded-md font-mono text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white dark:bg-[#242830] text-[#245BDB] dark:text-[#8AB0F8] shadow-xs'
                  : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              {page.label}
            </button>
          );
        })
      )}

      {showAllOption && onSelectAll && (
        <button
          type="button"
          aria-pressed={isAllActive}
          data-testid={`${testIdPrefix}-page-all`}
          onClick={onSelectAll}
          className={`px-2.5 py-1 min-h-[28px] rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
            isAllActive
              ? 'bg-white dark:bg-[#242830] text-[#245BDB] dark:text-[#8AB0F8] shadow-xs'
              : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
          }`}
        >
          {allLabel}
        </button>
      )}
    </div>
  );
}
