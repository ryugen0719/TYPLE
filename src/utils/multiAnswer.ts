import type { AnswerPart } from '../types/qa';
import {
  createTypingTarget,
  getDisplayGuide,
  processTypingKey,
  type RomajiGuide,
  type RomajiState,
} from './romajiEngine';

export type MultiAnswerCompletionMode = 'all' | 'any';

export interface MultiAnswerCandidate {
  partIndex: number;
  romaji: RomajiState;
}

export interface MultiAnswerState {
  parts: AnswerPart[];
  /** 'all' requires every part (multi-answer & high-level alias), 'any' accepts any single matching part (normal alias) */
  completionMode: MultiAnswerCompletionMode;
  /** Indices of parts already completed, in order of completion */
  completedIndices: number[];
  /** Active candidate Romaji states matching the current partial keystroke buffer */
  candidates: MultiAnswerCandidate[];
  /** Optional explicitly focused part index (e.g., when user requests a hint) */
  hintTargetIndex: number | null;
}

export interface MultiAnswerKeyResult {
  nextState: MultiAnswerState;
  matched: boolean;
  kanaCommitted: boolean;
  /** Index of part just completed by this keystroke, if any */
  completedPartIndex: number | null;
  /** True when the card's completion condition is satisfied */
  allCompleted: boolean;
}

export interface MultiAnswerGuideView {
  focusedPartIndex: number;
  matchedPartIndices: number[];
  guide: RomajiGuide;
  hasPartialInput: boolean;
  completedCount: number;
  totalCount: number;
  requiredCount: number;
  completionMode: MultiAnswerCompletionMode;
  overallProgressRatio: number;
}

function buildFreshCandidates(
  parts: AnswerPart[],
  completedSet: Set<number>
): MultiAnswerCandidate[] {
  const candidates: MultiAnswerCandidate[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (!completedSet.has(i)) {
      candidates.push({
        partIndex: i,
        romaji: createTypingTarget(parts[i].reading),
      });
    }
  }
  return candidates;
}

export function createMultiAnswerState(
  parts: AnswerPart[],
  completionMode: MultiAnswerCompletionMode = 'all'
): MultiAnswerState {
  return {
    parts,
    completionMode,
    completedIndices: [],
    candidates: buildFreshCandidates(parts, new Set()),
    hintTargetIndex: null,
  };
}

/**
 * Reset the current partial keystroke buffer so the user can switch to typing
 * a different remaining answer slot or alias cleanly (e.g., on Backspace).
 */
export function resetMultiAnswerPartialInput(
  state: MultiAnswerState
): MultiAnswerState {
  const completedSet = new Set(state.completedIndices);
  return {
    ...state,
    candidates: buildFreshCandidates(state.parts, completedSet),
  };
}

/**
 * Process a single romaji key against all currently surviving uncompleted answer parts.
 * Supports answering multiple items in ANY order ('all') or accepting any valid alias ('any').
 */
export function processMultiAnswerKey(
  state: MultiAnswerState,
  rawKey: string
): MultiAnswerKeyResult {
  if (state.candidates.length === 0) {
    return {
      nextState: state,
      matched: false,
      kanaCommitted: false,
      completedPartIndex: null,
      allCompleted: true,
    };
  }

  const surviving: {
    partIndex: number;
    romaji: RomajiState;
    kanaCommitted: boolean;
    completed: boolean;
  }[] = [];

  for (const cand of state.candidates) {
    const res = processTypingKey(cand.romaji, rawKey);
    if (res.matched) {
      const committed =
        res.nextState.committedKana.length > cand.romaji.committedKana.length;
      surviving.push({
        partIndex: cand.partIndex,
        romaji: res.nextState,
        kanaCommitted: committed,
        completed: res.completed,
      });
    }
  }

  if (surviving.length === 0) {
    return {
      nextState: state,
      matched: false,
      kanaCommitted: false,
      completedPartIndex: null,
      allCompleted: false,
    };
  }

  // Prefer completing any candidate that finished on this keystroke
  const finished = surviving.find((s) => s.completed);
  if (finished) {
    const nextCompleted = [...state.completedIndices, finished.partIndex];
    if (state.completionMode === 'any') {
      return {
        nextState: {
          ...state,
          completedIndices: nextCompleted,
          candidates: [],
          hintTargetIndex: null,
        },
        matched: true,
        kanaCommitted: true,
        completedPartIndex: finished.partIndex,
        allCompleted: true,
      };
    }

    const completedSet = new Set(nextCompleted);
    const nextCandidates = buildFreshCandidates(state.parts, completedSet);
    const allCompleted = nextCandidates.length === 0;
    const nextHintTarget =
      state.hintTargetIndex === finished.partIndex
        ? null
        : state.hintTargetIndex;

    return {
      nextState: {
        ...state,
        completedIndices: nextCompleted,
        candidates: nextCandidates,
        hintTargetIndex: nextHintTarget,
      },
      matched: true,
      kanaCommitted: true,
      completedPartIndex: finished.partIndex,
      allCompleted,
    };
  }

  const nextHintTarget =
    state.hintTargetIndex !== null &&
    surviving.some((s) => s.partIndex === state.hintTargetIndex)
      ? state.hintTargetIndex
      : null;

  return {
    nextState: {
      ...state,
      candidates: surviving.map((s) => ({
        partIndex: s.partIndex,
        romaji: s.romaji,
      })),
      hintTargetIndex: nextHintTarget,
    },
    matched: true,
    kanaCommitted: surviving.some((s) => s.kanaCommitted),
    completedPartIndex: null,
    allCompleted: false,
  };
}

/**
 * Determine which part is currently focused for live display / hints / baseline progress.
 */
export function getMultiAnswerGuide(
  state: MultiAnswerState
): MultiAnswerGuideView {
  const totalCount = state.parts.length;
  const requiredCount = state.completionMode === 'any' ? 1 : totalCount;
  const completedCount = state.completedIndices.length;

  if (state.candidates.length === 0) {
    const lastIdx =
      state.completedIndices[state.completedIndices.length - 1] ??
      Math.max(0, totalCount - 1);
    const fallbackPart = state.parts[lastIdx];
    const doneGuide = getDisplayGuide(
      createTypingTarget(fallbackPart?.reading ?? '')
    );
    return {
      focusedPartIndex: lastIdx,
      matchedPartIndices: [],
      guide: {
        ...doneGuide,
        typedRomaji: doneGuide.remainingRomaji,
        remainingRomaji: '',
        typedKana: doneGuide.remainingKana,
        remainingKana: '',
        completedKanaCount: doneGuide.totalKanaCount,
        nextExpectedChar: '',
      },
      hasPartialInput: false,
      completedCount,
      totalCount,
      requiredCount,
      completionMode: state.completionMode,
      overallProgressRatio: 1,
    };
  }

  const chosen =
    (state.hintTargetIndex !== null
      ? state.candidates.find((c) => c.partIndex === state.hintTargetIndex)
      : undefined) ?? state.candidates[0];

  const guide = getDisplayGuide(chosen.romaji);
  const hasPartialInput = guide.typedRomaji.length > 0;

  const activeWordTotal =
    guide.typedRomaji.length + guide.remainingRomaji.length;
  const activePartFraction =
    activeWordTotal === 0 ? 0 : guide.typedRomaji.length / activeWordTotal;
  const overallProgressRatio =
    state.completionMode === 'any'
      ? Math.min(1, activePartFraction)
      : Math.min(
          1,
          (completedCount + activePartFraction) / Math.max(1, totalCount)
        );

  return {
    focusedPartIndex: chosen.partIndex,
    matchedPartIndices: state.candidates.map((c) => c.partIndex),
    guide,
    hasPartialInput,
    completedCount,
    totalCount,
    requiredCount,
    completionMode: state.completionMode,
    overallProgressRatio,
  };
}

export const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

export function getCircledNumber(index: number): string {
  return CIRCLED_NUMBERS[index] ?? `${index + 1}.`;
}
