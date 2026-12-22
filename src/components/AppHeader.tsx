import { SlidersHorizontal } from 'lucide-react';
import type { AppMode } from '../types/qa';

interface AppHeaderProps {
  appMode: AppMode;
  reviewDueCount: number;
  reviewPulseKey?: number;
  settingsOpen: boolean;
  onSwitchMode: (mode: AppMode) => void;
  onOpenSettings: () => void;
}

export function AppHeader({
  appMode,
  reviewDueCount,
  reviewPulseKey = 0,
  settingsOpen,
  onSwitchMode,
  onOpenSettings,
}: AppHeaderProps) {
  const navItems: {
    id: AppMode;
    label: string;
    badge?: number;
    desktopTestId: string;
    mobileTestId: string;
  }[] = [
    {
      id: 'typing',
      label: 'タイピング',
      desktopTestId: 'mode-typing',
      mobileTestId: 'mobile-mode-typing',
    },
    {
      id: 'review',
      label: '復習',
      badge: reviewDueCount > 0 ? reviewDueCount : undefined,
      desktopTestId: 'mode-review',
      mobileTestId: 'mobile-mode-review',
    },
    {
      id: 'progress',
      label: '進捗',
      desktopTestId: 'mode-progress',
      mobileTestId: 'mobile-mode-progress',
    },
    {
      id: 'rankings',
      label: 'ランキング',
      desktopTestId: 'mode-rankings',
      mobileTestId: 'mobile-mode-rankings',
    },
    {
      id: 'materials',
      label: '教材管理',
      desktopTestId: 'mode-materials',
      mobileTestId: 'mobile-mode-materials',
    },
  ];

  return (
    <header className="w-full border-b border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5]/95 dark:bg-[#121417]/95 backdrop-blur-xs sticky top-0 z-30 shrink-0">
      <div className="w-full max-w-5xl mx-auto px-5 sm:px-8 h-13 sm:h-14 flex items-center justify-between sm:grid sm:grid-cols-[1fr_auto_1fr] gap-4 sm:gap-8">
        {/* Zone 1: Brand Mark + Wordmark */}
        <div className="flex items-center justify-self-start">
          <button
            type="button"
            data-testid="brand-wordmark"
            onClick={() => onSwitchMode('typing')}
            className="inline-flex items-center gap-2 font-display text-lg sm:text-xl font-extrabold tracking-[-0.04em] text-[#202124] dark:text-[#F3F4F2] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] rounded-md"
          >
            <img
              src="/brand-mark.png"
              alt=""
              aria-hidden="true"
              className="h-4.5 sm:h-5 w-auto shrink-0 select-none"
            />
            <span>TYPLE</span>
          </button>
        </div>

        {/* Zone 2 (Tablet/Desktop >= 640px): Optically Centered 5-Tab Navigation */}
        <nav
          role="tablist"
          aria-label="メインナビゲーション"
          className="hidden sm:flex items-stretch justify-self-center h-full gap-5 md:gap-7"
        >
          {navItems.map((item) => {
            const active = appMode === item.id;
            const isReview = item.id === 'review';
            const hasPulse = isReview && reviewPulseKey > 0;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={item.desktopTestId}
                onClick={() => onSwitchMode(item.id)}
                className={`relative inline-flex items-center gap-1.5 h-full px-1 text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5] rounded-xs ${
                  active
                    ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                    : 'font-medium text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                }`}
              >
                {hasPulse && (
                  <span
                    key={`desktop-ripple-${reviewPulseKey}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-[-6px] inset-y-2 rounded-lg border-2 border-[#FF885E] animate-review-ripple"
                  />
                )}
                <span
                  key={hasPulse ? `desktop-label-${reviewPulseKey}` : undefined}
                  className={hasPulse ? 'inline-flex items-center gap-1.5 animate-review-receive' : 'inline-flex items-center gap-1.5'}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span
                      data-testid="nav-review-due-count"
                      className="font-mono text-[11px] font-bold text-[#B8421B] dark:text-[#FF885E] tabular-nums"
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Clean Utility Action */}
        <div className="flex items-center justify-self-end">
          <button
            type="button"
            data-testid="settings-trigger"
            aria-expanded={settingsOpen}
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold text-[#5F6368] hover:text-[#202124] hover:bg-[#EEF0EB] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2] dark:hover:bg-[#1A1D22] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#245BDB] dark:focus-visible:ring-[#5B87F5]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>設定</span>
          </button>
        </div>
      </div>

      {/* Mobile Secondary Nav Bar (< 640px): Even 5-column tabs with flush active indicator */}
      <nav
        aria-label="モバイルナビゲーション"
        className="sm:hidden w-full px-1.5 h-10 border-t border-[#E8EAE6]/80 dark:border-[#2A2E35]/80 grid grid-cols-5"
      >
        {navItems.map((item) => {
          const active = appMode === item.id;
          const isReview = item.id === 'review';
          const hasPulse = isReview && reviewPulseKey > 0;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={item.mobileTestId}
              onClick={() => onSwitchMode(item.id)}
              className={`relative inline-flex items-center justify-center gap-0.5 h-full text-[11px] transition-colors whitespace-nowrap ${
                active
                  ? 'font-bold text-[#245BDB] dark:text-[#5B87F5]'
                  : 'font-medium text-[#5F6368] dark:text-[#9AA0A6]'
              }`}
            >
              {hasPulse && (
                <span
                  key={`mobile-ripple-${reviewPulseKey}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1 inset-y-1 rounded-md border-2 border-[#FF885E] animate-review-ripple"
                />
              )}
              <span
                key={hasPulse ? `mobile-label-${reviewPulseKey}` : undefined}
                className={hasPulse ? 'inline-flex items-center gap-0.5 animate-review-receive' : 'inline-flex items-center gap-0.5'}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="font-mono text-[10px] font-bold text-[#B8421B] dark:text-[#FF885E] tabular-nums">
                    {item.badge}
                  </span>
                )}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] bg-[#245BDB] dark:bg-[#5B87F5]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
