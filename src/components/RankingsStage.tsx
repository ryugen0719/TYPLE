import { useMemo, useState } from 'react';
import { Flame, Play, Trophy, Zap } from 'lucide-react';
import type { MaterialSource, SubjectDeckDefinition } from '../types/qa';
import {
  DEFAULT_DECK_ID,
  filterDecksBySource,
  formatDeckFullLabel,
} from '../utils/customDecks';
import type {
  TypingGameRule,
  TypingProgressStore,
  TypingRank,
  TypingRunRecord,
} from '../utils/typingProgress';

interface RankingsStageProps {
  progress: TypingProgressStore;
  subjects?: SubjectDeckDefinition[];
  activeSubjectId?: string;
  onStartTyping: () => void;
}

type SourceFilter = 'all' | MaterialSource;
type RuleFilter = 'all' | 'standard' | 'time-60';
type SortMetric = 'score' | 'kps' | 'combo';

function formatRuleLabel(rule: TypingGameRule): string {
  switch (rule) {
    case 'count-10':
      return '10問';
    case 'count-20':
      return '20問';
    case 'count-all':
      return 'コース全問';
    case 'time-60':
      return '60秒';
  }
}

function formatRunDate(epochMs: number): string {
  const d = new Date(epochMs);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${h}:${min}`;
}

function getRankAccentClass(rank: TypingRank): string {
  switch (rank) {
    case 'S+':
      return 'bg-[#C7F36B] text-[#1F3506]';
    case 'S':
      return 'bg-[#245BDB] text-white dark:bg-[#5B87F5] dark:text-[#121417]';
    case 'A':
      return 'bg-[#FF885E]/20 text-[#B8421B] dark:text-[#FF885E]';
    case 'B':
      return 'bg-[#EEF0EB] text-[#202124] dark:bg-[#2A2E35] dark:text-[#F3F4F2]';
    case 'C':
      return 'bg-[#EEF0EB] text-[#5F6368] dark:bg-[#1F2329] dark:text-[#9AA0A6]';
  }
}

export function RankingsStage({
  progress,
  subjects = [],
  onStartTyping,
}: RankingsStageProps) {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [ruleFilter, setRuleFilter] = useState<RuleFilter>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [sortMetric, setSortMetric] = useState<SortMetric>('score');

  const runs: TypingRunRecord[] = useMemo(
    () => (Array.isArray(progress.recentRuns) ? progress.recentRuns : []),
    [progress.recentRuns]
  );

  const subjectMap = useMemo(() => {
    const map = new Map<string, SubjectDeckDefinition>();
    for (const s of subjects) {
      map.set(s.id, s);
    }
    return map;
  }, [subjects]);

  const resolveRunSource = (run: TypingRunRecord): MaterialSource => {
    const id = run.subjectId ?? DEFAULT_DECK_ID;
    const def = subjectMap.get(id);
    if (def) return def.source;
    return id.includes('/custom_') || id.startsWith('custom_')
      ? 'custom'
      : 'builtin';
  };

  const visibleSubjects = useMemo(
    () =>
      sourceFilter === 'all'
        ? subjects
        : filterDecksBySource(subjects, sourceFilter),
    [sourceFilter, subjects]
  );

  const handleChangeSourceFilter = (next: SourceFilter) => {
    setSourceFilter(next);
    if (subjectFilter !== 'all' && next !== 'all') {
      const target = subjectMap.get(subjectFilter);
      if (!target || target.source !== next) {
        setSubjectFilter('all');
      }
    }
  };

  const rankedRuns = useMemo(() => {
    const filtered = runs.filter((r) => {
      if (sourceFilter !== 'all' && resolveRunSource(r) !== sourceFilter) {
        return false;
      }
      if (subjectFilter !== 'all') {
        const runSubj = r.subjectId ?? DEFAULT_DECK_ID;
        if (runSubj !== subjectFilter) return false;
      }
      if (ruleFilter === 'time-60') return r.rule === 'time-60';
      if (ruleFilter === 'standard') return r.rule !== 'time-60';
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortMetric === 'kps') return b.keysPerSec - a.keysPerSec || b.score - a.score;
      if (sortMetric === 'combo') return b.maxCombo - a.maxCombo || b.score - a.score;
      return b.score - a.score || b.keysPerSec - a.keysPerSec;
    });
  }, [runs, sourceFilter, ruleFilter, subjectFilter, sortMetric, subjectMap]);

  return (
    <section
      aria-label="自己ベスト・ランキング"
      data-testid="typle-rankings-stage"
      className="w-full max-w-4xl mx-auto flex flex-col gap-10 py-4 animate-card-enter"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="font-display text-xs font-bold tracking-[0.14em] text-[#5F6368] dark:text-[#9AA0A6]">
            RANKINGS &amp; RECORDS
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#202124] dark:text-[#F3F4F2] tracking-tight [text-wrap:balance]">
            自己ベスト・ランキング
          </h1>
        </div>

        <button
          type="button"
          onClick={onStartTyping}
          className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-4 h-4 fill-current" aria-hidden="true" />
          <span>記録を更新する</span>
        </button>
      </div>

      {/* Personal Hall of Fame KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-6 border-y border-[#E8EAE6] dark:border-[#2A2E35]">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            <Trophy className="w-3.5 h-3.5 text-[#245BDB] dark:text-[#5B87F5]" aria-hidden="true" />
            <span>最高スコア</span>
          </span>
          <span
            data-testid="rankings-best-score"
            className="block font-mono text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums"
          >
            {progress.bestScore.toLocaleString()}
            <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-1">
              pt
            </span>
          </span>
        </div>

        <div className="space-y-1">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            <Zap className="w-3.5 h-3.5 text-[#3D6E0A] dark:text-[#C7F36B]" aria-hidden="true" />
            <span>60秒ベスト</span>
          </span>
          <span className="block font-mono text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {progress.bestTimeAttackScore.toLocaleString()}
            <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-1">
              pt
            </span>
          </span>
        </div>

        <div className="space-y-1">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            <Flame className="w-3.5 h-3.5 text-[#FF885E]" aria-hidden="true" />
            <span>最大コンボ</span>
          </span>
          <span className="block font-mono text-3xl font-bold text-[#245BDB] dark:text-[#5B87F5] tabular-nums">
            {progress.bestMaxCombo}
          </span>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6]">
            最速タイピング
          </span>
          <span className="block font-mono text-3xl font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums">
            {progress.bestKeysPerSec.toFixed(1)}
            <span className="text-xs font-medium text-[#5F6368] dark:text-[#9AA0A6] ml-1">
              打/秒
            </span>
          </span>
        </div>
      </div>

      {/* Source & Material Filter Strip */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="教材区分で絞り込み"
            data-testid="rankings-source-filter"
            className="inline-flex items-center gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] border border-[#E8EAE6] dark:border-[#2A2E35] rounded-xl"
          >
            {(
              [
                { id: 'all', label: 'すべて' },
                { id: 'builtin', label: '公式教材' },
                { id: 'custom', label: 'マイ教材' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={sourceFilter === opt.id}
                data-testid={`rankings-source-${opt.id}`}
                onClick={() => handleChangeSourceFilter(opt.id)}
                className={`px-3 py-1 min-h-[30px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  sourceFilter === opt.id
                    ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                    : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {visibleSubjects.length > 1 && (
          <div
            role="group"
            aria-label="教材で絞り込み"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={subjectFilter === 'all'}
              onClick={() => setSubjectFilter('all')}
              className={`px-3 py-1.5 min-h-[32px] rounded-lg border text-xs transition-colors whitespace-nowrap ${
                subjectFilter === 'all'
                  ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/18 border-[#245BDB]/40 dark:border-[#5B87F5]/50 text-[#245BDB] dark:text-[#8AB0F8] font-bold'
                  : 'bg-white/80 dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              全教材
            </button>
            {visibleSubjects.map((subj) => {
              const active = subjectFilter === subj.id;
              return (
                <button
                  key={subj.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSubjectFilter(subj.id)}
                  className={`px-3 py-1.5 min-h-[32px] rounded-lg border text-xs transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#245BDB]/10 dark:bg-[#5B87F5]/18 border-[#245BDB]/40 dark:border-[#5B87F5]/50 text-[#245BDB] dark:text-[#8AB0F8] font-bold'
                      : 'bg-white/80 dark:bg-[#1A1D22] border-[#E8EAE6] dark:border-[#2A2E35] text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
                  }`}
                >
                  {formatDeckFullLabel(subj)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Filter + Sort Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="ルールで絞り込み"
          className="inline-flex items-center gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] rounded-xl"
        >
          {(
            [
              { id: 'all', label: 'すべて' },
              { id: 'standard', label: 'コース・問題数' },
              { id: 'time-60', label: '60秒アタック' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={ruleFilter === tab.id}
              onClick={() => setRuleFilter(tab.id)}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                ruleFilter === tab.id
                  ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                  : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="並び替え"
          className="inline-flex items-center gap-1 p-1 bg-[#EEF0EB] dark:bg-[#1A1D22] rounded-xl"
        >
          {(
            [
              { id: 'score', label: 'スコア順' },
              { id: 'kps', label: '速度順' },
              { id: 'combo', label: 'コンボ順' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={sortMetric === s.id}
              onClick={() => setSortMetric(s.id)}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                sortMetric === s.id
                  ? 'bg-white dark:bg-[#262B33] text-[#202124] dark:text-[#F3F4F2] shadow-xs'
                  : 'text-[#5F6368] dark:text-[#9AA0A6] hover:text-[#202124] dark:hover:text-[#F3F4F2]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Leaderboard Table or Clean Empty State */}
      {rankedRuns.length === 0 ? (
        <div
          data-testid="rankings-empty-state"
          className="py-14 px-6 border border-dashed border-[#E8EAE6] dark:border-[#2A2E35] rounded-2xl text-center space-y-4 bg-white/60 dark:bg-[#1A1D22]/50"
        >
          <p className="font-display text-lg font-bold text-[#202124] dark:text-[#F3F4F2]">
            まだ完走レコードがありません
          </p>
          <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] max-w-md mx-auto leading-relaxed">
            タイピングを1ラウンド完走すると、スコア・速度・最大コンボが自動でランキングに記録されます。
          </p>
          <button
            type="button"
            onClick={onStartTyping}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-sm font-bold transition-colors"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>最初のチャレンジへ</span>
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto border-y border-[#E8EAE6] dark:border-[#2A2E35]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E8EAE6] dark:border-[#2A2E35] text-[11px] font-bold tracking-wider text-[#5F6368] dark:text-[#9AA0A6]">
                <th className="py-3 pl-2 pr-3 w-12">#</th>
                <th className="py-3 px-2 w-14">RANK</th>
                <th className="py-3 px-2">スコア</th>
                <th className="py-3 px-2">速度</th>
                <th className="py-3 px-2 hidden sm:table-cell">コンボ</th>
                <th className="py-3 px-2 hidden sm:table-cell">正確率</th>
                <th className="py-3 px-2">コース・ルール</th>
                <th className="py-3 pl-2 pr-2 text-right">日時</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8EAE6] dark:divide-[#2A2E35] text-sm">
              {rankedRuns.slice(0, 20).map((run, idx) => {
                const isTop = idx === 0;
                return (
                  <tr
                    key={run.id}
                    data-testid={`rankings-row-${idx + 1}`}
                    className={
                      isTop
                        ? 'bg-[#C7F36B]/18 dark:bg-[#C7F36B]/10'
                        : 'hover:bg-white/70 dark:hover:bg-[#1A1D22]/80 transition-colors'
                    }
                  >
                    <td className="py-3.5 pl-2 pr-3 font-mono font-bold tabular-nums text-[#202124] dark:text-[#F3F4F2]">
                      {idx + 1}
                    </td>
                    <td className="py-3.5 px-2">
                      <span
                        className={`inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 rounded-md font-mono text-xs font-bold ${getRankAccentClass(run.rank)}`}
                      >
                        {run.rank}
                      </span>
                    </td>
                    <td className="py-3.5 px-2 font-mono font-bold text-[#202124] dark:text-[#F3F4F2] tabular-nums whitespace-nowrap">
                      {run.score.toLocaleString()}
                      <span className="text-[11px] font-normal text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                        pt
                      </span>
                    </td>
                    <td className="py-3.5 px-2 font-mono text-[#202124] dark:text-[#F3F4F2] tabular-nums whitespace-nowrap">
                      {run.keysPerSec.toFixed(1)}
                      <span className="text-[11px] text-[#5F6368] dark:text-[#9AA0A6] ml-0.5">
                        打/秒
                      </span>
                    </td>
                    <td className="py-3.5 px-2 font-mono font-semibold text-[#245BDB] dark:text-[#5B87F5] tabular-nums hidden sm:table-cell">
                      {run.maxCombo}
                    </td>
                    <td className="py-3.5 px-2 font-mono text-[#5F6368] dark:text-[#9AA0A6] tabular-nums hidden sm:table-cell">
                      {run.accuracyPct}%
                    </td>
                    <td className="py-3.5 px-2 text-xs text-[#5F6368] dark:text-[#9AA0A6] max-w-[260px] truncate">
                      {(() => {
                        const src = resolveRunSource(run);
                        return (
                          <span
                            className={`mr-1.5 font-mono text-[10px] font-semibold ${
                              src === 'custom'
                                ? 'text-[#B8421B] dark:text-[#FF885E]'
                                : 'text-[#5F6368] dark:text-[#9AA0A6]'
                            }`}
                          >
                            {src === 'custom' ? 'マイ教材' : '公式'}
                          </span>
                        );
                      })()}
                      {run.subjectName && (
                        <>
                          <span className="font-semibold text-[#245BDB] dark:text-[#8AB0F8]">
                            {run.subjectName}
                          </span>
                          <span className="mx-1 text-[#D1D5CE] dark:text-[#3A404A]">/</span>
                        </>
                      )}
                      <span className="font-semibold text-[#202124] dark:text-[#F3F4F2]">
                        {run.rangeSummary}
                      </span>
                      <span className="mx-1.5 text-[#D1D5CE] dark:text-[#3A404A]">·</span>
                      <span>{formatRuleLabel(run.rule)}</span>
                    </td>
                    <td className="py-3.5 pl-2 pr-2 text-right font-mono text-xs text-[#5F6368] dark:text-[#9AA0A6] tabular-nums whitespace-nowrap">
                      {formatRunDate(run.playedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
