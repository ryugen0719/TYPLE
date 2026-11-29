export interface MoraToken {
  kana: string;
  options: string[];
  /** True when token is syllabic ん and single 'n' may complete it before a non-vowel/non-y/non-n consonant */
  allowSingleN?: boolean;
  /** True when an English/ASCII word boundary space precedes this token */
  spaceBefore?: boolean;
}

export interface RomajiState {
  tokens: MoraToken[];
  tokenIndex: number;
  /** Characters typed for the current token so far */
  currentBuffer: string;
  /** Confirmed romaji characters across completed tokens */
  committedRomaji: string;
  /** Completed kana characters */
  committedKana: string;
  /** True if single 'n' was typed on an allowSingleN token and awaits either 'n' or next consonant */
  pendingSingleN: boolean;
  /** True if user already typed the optional Space before currentToken */
  spaceTypedForCurrent?: boolean;
  completed: boolean;
}

export interface RomajiGuide {
  typedRomaji: string;
  remainingRomaji: string;
  typedKana: string;
  remainingKana: string;
  totalKanaCount: number;
  completedKanaCount: number;
  nextExpectedChar: string;
}

const DIGRAPH_MAP: Record<string, string[]> = {
  きゃ: ['kya', 'kixya', 'kilya'],
  きゅ: ['kyu', 'kixyu', 'kilyu'],
  きょ: ['kyo', 'kixyo', 'kilyo'],
  しゃ: ['sha', 'sya', 'shixya', 'sixya', 'shilya', 'silya'],
  しゅ: ['shu', 'syu', 'shixyu', 'sixyu', 'shilyu', 'silyu'],
  しょ: ['sho', 'syo', 'shixyo', 'sixyo', 'shilyo', 'silyo'],
  しぇ: ['she', 'sye', 'shixe', 'sixe', 'shile', 'sile'],
  ちゃ: ['cha', 'tya', 'cya', 'chixya', 'tixya', 'chilya', 'tilya'],
  ちゅ: ['chu', 'tyu', 'cyu', 'chixyu', 'tixyu', 'chilyu', 'tilyu'],
  ちょ: ['cho', 'tyo', 'cyo', 'chixyo', 'tixyo', 'chilyo', 'tilyo'],
  ちぇ: ['che', 'tye', 'cye', 'chixe', 'tixe', 'chile', 'tile'],
  にゃ: ['nya', 'nixya', 'nilya'],
  にゅ: ['nyu', 'nixyu', 'nilyu'],
  にょ: ['nyo', 'nixyo', 'nilyo'],
  ひゃ: ['hya', 'hixya', 'hilya'],
  ひゅ: ['hyu', 'hixyu', 'hilyu'],
  ひょ: ['hyo', 'hixyo', 'hilyo'],
  みゃ: ['mya', 'mixya', 'milya'],
  みゅ: ['myu', 'mixyu', 'milyu'],
  みょ: ['myo', 'mixyo', 'milyo'],
  りゃ: ['rya', 'rixya', 'rilya'],
  りゅ: ['ryu', 'rixyu', 'rilyu'],
  りょ: ['ryo', 'rixyo', 'rilyo'],
  ぎゃ: ['gya', 'gixya', 'gilya'],
  ぎゅ: ['gyu', 'gixyu', 'gilyu'],
  ぎょ: ['gyo', 'gixyo', 'gilyo'],
  じゃ: ['ja', 'jya', 'zya', 'jixya', 'zixya', 'jilya', 'zilya'],
  じゅ: ['ju', 'jyu', 'zyu', 'jixyu', 'zixyu', 'jilyu', 'zilyu'],
  じょ: ['jo', 'jyo', 'zyo', 'jixyo', 'zixyo', 'jilyo', 'zilyo'],
  じぇ: ['je', 'jye', 'zye', 'jixe', 'zixe', 'jile', 'zile'],
  ぢゃ: ['dya', 'dixya', 'dilya'],
  ぢゅ: ['dyu', 'dixyu', 'dilyu'],
  ぢょ: ['dyo', 'dixyo', 'dilyo'],
  びゃ: ['bya', 'bixya', 'bilya'],
  びゅ: ['byu', 'bixyu', 'bilyu'],
  びょ: ['byo', 'bixyo', 'bilyo'],
  ぴゃ: ['pya', 'pixya', 'pilya'],
  ぴゅ: ['pyu', 'pixyu', 'pilyu'],
  ぴょ: ['pyo', 'pixyo', 'pilyo'],
  ふぁ: ['fa', 'fuxa', 'huxa', 'fula', 'hula'],
  ふぃ: ['fi', 'fuxi', 'huxi', 'fuli', 'huli', 'fyi'],
  ふぇ: ['fe', 'fuxe', 'huxe', 'fule', 'hule', 'fye'],
  ふぉ: ['fo', 'fuxo', 'huxo', 'fulo', 'hulo'],
  てぃ: ['thi', 'texi', 'teli'],
  でぃ: ['dhi', 'dexi', 'deli'],
  とぅ: ['twu', 'toxu', 'tolu'],
  どぅ: ['dwu', 'doxu', 'dolu'],
  うぃ: ['wi', 'whi', 'uxi', 'uli'],
  うぇ: ['we', 'whe', 'uxe', 'ule'],
  うぉ: ['wo', 'who', 'uxo', 'ulo'],
  つぁ: ['tsa', 'tsuxa', 'tuxa', 'tsula', 'tula'],
  つぃ: ['tsi', 'tsuxi', 'tuxi', 'tsuli', 'tuli'],
  つぇ: ['tse', 'tsuxe', 'tuxe', 'tsule', 'tule'],
  つぉ: ['tso', 'tsuxo', 'tuxo', 'tsulo', 'tulo'],
  ゔぁ: ['va', 'ba', 'vuxa', 'vula'],
  ゔぃ: ['vi', 'bi', 'vuxi', 'vuli', 'vyi'],
  ゔぇ: ['ve', 'be', 'vuxe', 'vule', 'vye'],
  ゔぉ: ['vo', 'bo', 'vuxo', 'vulo'],
  いぇ: ['ye', 'ixe', 'ile'],
  くぁ: ['qa', 'kwa', 'kuxa', 'kula'],
  くぃ: ['qi', 'kwi', 'kuxi', 'kuli'],
  くぇ: ['qe', 'kwe', 'kuxe', 'kule'],
  くぉ: ['qo', 'kwo', 'kuxo', 'kulo'],
  ぐぁ: ['gwa', 'guxa', 'gula'],
};

const MONOGRAPH_MAP: Record<string, string[]> = {
  あ: ['a'],
  い: ['i', 'yi'],
  う: ['u', 'wu', 'whu'],
  え: ['e'],
  お: ['o'],
  か: ['ka', 'ca'],
  き: ['ki'],
  く: ['ku', 'cu', 'qu'],
  け: ['ke'],
  こ: ['ko', 'co'],
  さ: ['sa'],
  し: ['shi', 'si', 'ci'],
  す: ['su'],
  せ: ['se', 'ce'],
  そ: ['so'],
  た: ['ta'],
  ち: ['chi', 'ti'],
  つ: ['tsu', 'tu'],
  て: ['te'],
  と: ['to'],
  な: ['na'],
  に: ['ni'],
  ぬ: ['nu'],
  ね: ['ne'],
  の: ['no'],
  は: ['ha'],
  ひ: ['hi'],
  ふ: ['fu', 'hu'],
  へ: ['he'],
  ほ: ['ho'],
  ま: ['ma'],
  み: ['mi'],
  む: ['mu'],
  め: ['me'],
  も: ['mo'],
  や: ['ya'],
  ゆ: ['yu'],
  よ: ['yo'],
  ら: ['ra'],
  り: ['ri'],
  る: ['ru'],
  れ: ['re'],
  ろ: ['ro'],
  わ: ['wa'],
  ゐ: ['wyi', 'wi'],
  ゑ: ['wye', 'we'],
  を: ['wo'],
  ん: ['nn', 'xn', "n'"],
  が: ['ga'],
  ぎ: ['gi'],
  ぐ: ['gu'],
  げ: ['ge'],
  ご: ['go'],
  ざ: ['za'],
  じ: ['ji', 'zi'],
  ず: ['zu'],
  ぜ: ['ze'],
  ぞ: ['zo'],
  だ: ['da'],
  ぢ: ['di'],
  づ: ['du'],
  で: ['de'],
  ど: ['do'],
  ば: ['ba'],
  び: ['bi'],
  ぶ: ['bu'],
  べ: ['be'],
  ぼ: ['bo'],
  ぱ: ['pa'],
  ぴ: ['pi'],
  ぷ: ['pu'],
  ぺ: ['pe'],
  ぽ: ['po'],
  ゔ: ['vu', 'bu'],
  ぁ: ['xa', 'la'],
  ぃ: ['xi', 'li'],
  ぅ: ['xu', 'lu'],
  ぇ: ['xe', 'le'],
  ぉ: ['xo', 'lo'],
  ゃ: ['xya', 'lya'],
  ゅ: ['xyu', 'lyu'],
  ょ: ['xyo', 'lyo'],
  っ: ['ltu', 'xtu', 'ltsu', 'xtsu'],
  ゎ: ['xwa', 'lwa'],
  ー: ['-'],
};

const SKIPPED_SEPARATORS = new Set([
  '・',
  '、',
  '。',
  ' ',
  '　',
  '「',
  '」',
  '『',
  '』',
  '=',
  '＝',
  '／',
  '/',
  '：',
  ':',
  '（',
  '）',
  '(',
  ')',
  ',',
  '，',
  "'",
  '’',
  '?',
  '？',
  '!',
  '！',
  '"',
  '“',
  '”',
  '[',
  ']',
  '［',
  '］',
  '→',
]);

/**
 * Convert katakana and full-width ASCII into normalized hiragana + lowercase ASCII
 * for typing comparison.
 */
export function normalizeReadingForTyping(raw: string): string {
  let out = '';
  for (const ch of raw.trim()) {
    const code = ch.charCodeAt(0);
    // Katakana ァ(0x30A1)..ヶ(0x30F6) -> Hiragana ぁ(0x3041)..ゖ(0x3096)
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else if (code >= 0xff01 && code <= 0xff5e) {
      // Full-width ASCII -> Half-width lowercase
      out += String.fromCharCode(code - 0xfee0).toLowerCase();
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

function getNextMoraOptions(normalized: string, index: number): string[] {
  if (index >= normalized.length) return [];
  const two = normalized.slice(index, index + 2);
  if (two.length === 2 && DIGRAPH_MAP[two]) {
    return DIGRAPH_MAP[two];
  }
  const one = normalized[index];
  if (MONOGRAPH_MAP[one]) {
    return MONOGRAPH_MAP[one];
  }
  if (/^[a-z0-9.-]$/.test(one)) {
    return [one];
  }
  return [];
}

function canUseSingleNBefore(nextOptions: string[]): boolean {
  if (nextOptions.length === 0) return false;
  // Single 'n' is valid before consonants except a/i/u/e/o/y/n
  const blocked = new Set(['a', 'i', 'u', 'e', 'o', 'y', 'n']);
  return nextOptions.every((opt) => {
    const first = opt[0];
    return Boolean(first) && !blocked.has(first) && /^[a-z]$/.test(first);
  });
}

function getSokuonConsonants(nextOptions: string[]): string[] {
  const vowelsOrN = new Set(['a', 'i', 'u', 'e', 'o', 'n']);
  const set = new Set<string>();
  for (const opt of nextOptions) {
    const first = opt[0];
    if (first && /^[a-z]$/.test(first) && !vowelsOrN.has(first)) {
      set.add(first);
    }
  }
  return Array.from(set);
}

/**
 * Tokenize a normalized reading string into sequential MoraTokens with
 * all valid romaji input candidates.
 */
export function tokenizeReading(rawReading: string): MoraToken[] {
  const normalized = normalizeReadingForTyping(rawReading);
  // Build compact string while recording positions where an ASCII word-boundary space occurred
  const compactChars: string[] = [];
  const spaceBeforeCompactIndex = new Set<number>();
  let pendingSpace = false;

  const normChars = Array.from(normalized);
  for (let idx = 0; idx < normChars.length; idx += 1) {
    const ch = normChars[idx];
    if (ch === ' ' || ch === '　') {
      if (compactChars.length > 0) {
        pendingSpace = true;
      }
      continue;
    }
    if (SKIPPED_SEPARATORS.has(ch)) {
      continue;
    }
    // Skip sentence-ending/abbreviation periods (e.g., "teacher.", "Mr.", "U.S.") while keeping numeric decimals (e.g., "1.67")
    if (ch === '.') {
      const prevRaw = normChars[idx - 1] ?? '';
      const nextRaw = normChars[idx + 1] ?? '';
      const isDecimal = /^[0-9]$/.test(prevRaw) && /^[0-9]$/.test(nextRaw);
      if (!isDecimal) {
        continue;
      }
    }
    // Skip standalone/dialogue dashes (e.g., "-Yes", " - ") while keeping compound hyphens (e.g., "sixteen-year-old")
    if (ch === '-') {
      const prevRaw = normChars[idx - 1] ?? '';
      const nextRaw = normChars[idx + 1] ?? '';
      const isCompoundHyphen =
        /^[a-z0-9]$/.test(prevRaw) && /^[a-z0-9]$/.test(nextRaw);
      if (!isCompoundHyphen) {
        if (compactChars.length > 0) {
          pendingSpace = true;
        }
        continue;
      }
    }
    if (pendingSpace) {
      const prevCh = compactChars[compactChars.length - 1] ?? '';
      // Preserve word-boundary space when separating English/alphanumeric words
      if (/^[a-z0-9.-]$/.test(prevCh) && /^[a-z0-9.-]$/.test(ch)) {
        spaceBeforeCompactIndex.add(compactChars.length);
      }
      pendingSpace = false;
    }
    compactChars.push(ch);
  }

  const compact = compactChars.join('');

  const tokens: MoraToken[] = [];
  let i = 0;

  while (i < compact.length) {
    const ch = compact[i];
    const hasSpaceBefore = spaceBeforeCompactIndex.has(i);

    // 1. Handle small っ (sokuon) + following mora as combined or explicit ltu/xtu
    if (ch === 'っ' && i + 1 < compact.length) {
      const nextTwo = compact.slice(i + 1, i + 3);
      const isNextDigraph = nextTwo.length === 2 && Boolean(DIGRAPH_MAP[nextTwo]);
      const nextKana = isNextDigraph ? nextTwo : compact[i + 1];
      const nextOpts = isNextDigraph
        ? DIGRAPH_MAP[nextTwo]
        : getNextMoraOptions(compact, i + 1);

      const consonants = getSokuonConsonants(nextOpts);
      if (consonants.length > 0) {
        const combined: string[] = [];
        for (const opt of nextOpts) {
          if (consonants.includes(opt[0])) {
            combined.push(opt[0] + opt);
          }
        }
        for (const sokuonOpt of MONOGRAPH_MAP['っ']) {
          for (const opt of nextOpts) {
            combined.push(sokuonOpt + opt);
          }
        }
        tokens.push({
          kana: 'っ' + nextKana,
          options: Array.from(new Set(combined)),
        });
        i += 1 + nextKana.length;
        continue;
      }
    }

    // 2. Check 2-char digraphs
    const two = compact.slice(i, i + 2);
    if (two.length === 2 && DIGRAPH_MAP[two]) {
      tokens.push({
        kana: two,
        options: DIGRAPH_MAP[two],
      });
      i += 2;
      continue;
    }

    // 3. Handle ん with single-n lookahead flag
    if (ch === 'ん') {
      const nextOpts = getNextMoraOptions(compact, i + 1);
      tokens.push({
        kana: 'ん',
        options: MONOGRAPH_MAP['ん'],
        allowSingleN: canUseSingleNBefore(nextOpts),
      });
      i += 1;
      continue;
    }

    // 4. Single kana character
    if (MONOGRAPH_MAP[ch]) {
      tokens.push({
        kana: ch,
        options: MONOGRAPH_MAP[ch],
      });
      i += 1;
      continue;
    }

    // 5. Direct ASCII alphanumeric / dot / hyphen (e.g., 1924, wasp, 1.67, look forward to)
    if (/^[a-z0-9.-]$/.test(ch)) {
      tokens.push({
        kana: ch,
        options: [ch],
        ...(hasSpaceBefore ? { spaceBefore: true } : {}),
      });
      i += 1;
      continue;
    }

    // Skip any unknown symbol safely
    i += 1;
  }

  return tokens;
}

export function isTypableReading(rawReading: string): boolean {
  return tokenizeReading(rawReading).length > 0;
}

export function createTypingTarget(rawReading: string): RomajiState {
  const tokens = tokenizeReading(rawReading);
  return {
    tokens,
    tokenIndex: 0,
    currentBuffer: '',
    committedRomaji: '',
    committedKana: '',
    pendingSingleN: false,
    spaceTypedForCurrent: false,
    completed: tokens.length === 0,
  };
}

/**
 * Returns true when the current romaji state is positioned right at an English
 * word-boundary space that the user can type (or skip) with the Space bar.
 */
export function isAtWordSpaceBoundary(state: RomajiState | null): boolean {
  if (!state || state.completed || state.tokenIndex >= state.tokens.length) {
    return false;
  }
  const current = state.tokens[state.tokenIndex];
  return (
    Boolean(current?.spaceBefore) &&
    state.currentBuffer === '' &&
    !state.spaceTypedForCurrent
  );
}

/**
 * Advance the romaji state machine by a single printable ASCII key.
 */
export function processTypingKey(
  state: RomajiState,
  rawKey: string
): { nextState: RomajiState; matched: boolean; completed: boolean } {
  if (state.completed || state.tokenIndex >= state.tokens.length) {
    return { nextState: state, matched: false, completed: true };
  }

  const currentToken = state.tokens[state.tokenIndex];

  // Optional Space acceptance at English word boundaries (neither required nor penalized!)
  if (rawKey === ' ') {
    if (isAtWordSpaceBoundary(state)) {
      return {
        nextState: {
          ...state,
          committedRomaji: state.committedRomaji + ' ',
          committedKana: state.committedKana + ' ',
          spaceTypedForCurrent: true,
        },
        matched: true,
        completed: false,
      };
    }
    return { nextState: state, matched: false, completed: false };
  }

  const key = rawKey.toLowerCase();
  if (key.length !== 1 || !/^[a-z0-9'.-]$/.test(key)) {
    return { nextState: state, matched: false, completed: false };
  }

  // Special case: we already accepted 'n' on an allowSingleN 'ん' token
  if (state.pendingSingleN && currentToken.allowSingleN) {
    // User typed a second 'n' (or apostrophe) -> completes 'ん' cleanly as "nn" / "n'"
    if (key === 'n' || key === "'") {
      const nextIdx = state.tokenIndex + 1;
      const done = nextIdx >= state.tokens.length;
      return {
        nextState: {
          ...state,
          tokenIndex: nextIdx,
          currentBuffer: '',
          committedRomaji: state.committedRomaji + state.currentBuffer + key,
          committedKana: state.committedKana + currentToken.kana,
          pendingSingleN: false,
          spaceTypedForCurrent: false,
          completed: done,
        },
        matched: true,
        completed: done,
      };
    }

    // Otherwise check if key starts the NEXT token (single-'n' completion + feed key to next token!)
    const nextToken = state.tokens[state.tokenIndex + 1];
    if (nextToken) {
      const exactNext = nextToken.options.includes(key);
      const prefixNext = nextToken.options.some((opt) => opt.startsWith(key));
      if (exactNext || prefixNext) {
        const afterNCommittedRomaji = state.committedRomaji + state.currentBuffer;
        const afterNCommittedKana = state.committedKana + currentToken.kana;

        if (exactNext) {
          const nextIdx = state.tokenIndex + 2;
          const done = nextIdx >= state.tokens.length;
          return {
            nextState: {
              ...state,
              tokenIndex: nextIdx,
              currentBuffer: '',
              committedRomaji: afterNCommittedRomaji + key,
              committedKana: afterNCommittedKana + nextToken.kana,
              pendingSingleN: false,
              spaceTypedForCurrent: false,
              completed: done,
            },
            matched: true,
            completed: done,
          };
        }

        return {
          nextState: {
            ...state,
            tokenIndex: state.tokenIndex + 1,
            currentBuffer: key,
            committedRomaji: afterNCommittedRomaji,
            committedKana: afterNCommittedKana,
            pendingSingleN: Boolean(nextToken.allowSingleN && key === 'n'),
            spaceTypedForCurrent: false,
            completed: false,
          },
          matched: true,
          completed: false,
        };
      }
    }

    // Neither 'n' nor valid start of next token -> miss
    return { nextState: state, matched: false, completed: false };
  }

  const candidate = state.currentBuffer + key;
  const exactMatch = currentToken.options.includes(candidate);
  const prefixMatch = currentToken.options.some((opt) => opt.startsWith(candidate));
  const autoSpacePrefix =
    currentToken.spaceBefore && !state.spaceTypedForCurrent && state.currentBuffer === ''
      ? ' '
      : '';

  if (exactMatch) {
    const nextIdx = state.tokenIndex + 1;
    const done = nextIdx >= state.tokens.length;
    return {
      nextState: {
        ...state,
        tokenIndex: nextIdx,
        currentBuffer: '',
        committedRomaji: state.committedRomaji + autoSpacePrefix + candidate,
        committedKana: state.committedKana + autoSpacePrefix + currentToken.kana,
        pendingSingleN: false,
        spaceTypedForCurrent: false,
        completed: done,
      },
      matched: true,
      completed: done,
    };
  }

  if (prefixMatch) {
    return {
      nextState: {
        ...state,
        committedRomaji: state.committedRomaji + autoSpacePrefix,
        committedKana: state.committedKana + autoSpacePrefix,
        currentBuffer: candidate,
        pendingSingleN: Boolean(currentToken.allowSingleN && candidate === 'n'),
        spaceTypedForCurrent: state.spaceTypedForCurrent || Boolean(autoSpacePrefix),
      },
      matched: true,
      completed: false,
    };
  }

  return { nextState: state, matched: false, completed: false };
}

/**
 * Compute canonical display strings (typed & remaining romaji/kana) for the HUD and hints.
 */
export function getDisplayGuide(state: RomajiState): RomajiGuide {
  const totalKanaCount = state.tokens.reduce((sum, t) => sum + t.kana.length, 0);
  const completedKanaCount = state.tokens
    .slice(0, state.tokenIndex)
    .reduce((sum, t) => sum + t.kana.length, 0);

  if (state.completed || state.tokenIndex >= state.tokens.length) {
    return {
      typedRomaji: state.committedRomaji,
      remainingRomaji: '',
      typedKana: state.committedKana,
      remainingKana: '',
      totalKanaCount,
      completedKanaCount: totalKanaCount,
      nextExpectedChar: '',
    };
  }

  const currentToken = state.tokens[state.tokenIndex];
  const preferredCurrent =
    currentToken.options.find((opt) => opt.startsWith(state.currentBuffer)) ??
    currentToken.options[0] ??
    '';

  let currentRemaining = preferredCurrent.slice(state.currentBuffer.length);
  // If single-n is allowed and already buffered 'n', show clean single-n remaining path
  if (state.pendingSingleN && currentToken.allowSingleN) {
    currentRemaining = '';
  }

  const leadingSpace =
    currentToken.spaceBefore && !state.spaceTypedForCurrent && state.currentBuffer === ''
      ? ' '
      : '';

  const futureRomaji = state.tokens
    .slice(state.tokenIndex + 1)
    .map(
      (t) =>
        (t.spaceBefore ? ' ' : '') + (t.allowSingleN ? 'n' : (t.options[0] ?? ''))
    )
    .join('');

  const remainingRomaji = leadingSpace + currentRemaining + futureRomaji;
  const remainingKana =
    leadingSpace +
    state.tokens
      .slice(state.tokenIndex)
      .map((t, idx) => (idx > 0 && t.spaceBefore ? ' ' : '') + t.kana)
      .join('');

  const firstNonSpace = remainingRomaji.trimStart()[0] ?? '';

  return {
    typedRomaji: state.committedRomaji + state.currentBuffer,
    remainingRomaji,
    typedKana: state.committedKana,
    remainingKana,
    totalKanaCount,
    completedKanaCount,
    nextExpectedChar: firstNonSpace,
  };
}
