import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_SUBJECTS,
  DEFAULT_SUBJECT_ID,
  buildAllSubjectsList,
  cardsToCustomCardInputs,
  createCustomDeckRecord,
  createDuplicatedCustomDeck,
  createForkedCustomDeck,
  filterDecksBySource,
  formatDeckFullLabel,
  groupDecksBySubject,
  mergeCustomDecks,
  parseCardsFromCustomDeck,
  resolveSubjectId,
  serializeCustomCardsToTsv,
} from './customDecks';
import { parseAnkiTsv, stableCardId } from './tsvParser';
import {
  createTypingTarget,
  getDisplayGuide,
  isAtWordSpaceBoundary,
  isTypableReading,
  processTypingKey,
} from './romajiEngine';
import { formatSelectedLessonsSummary, formatUnitLabel } from './studyEngine';
import {
  buildLessonMasteryBars,
  createDefaultTypingProgress,
  recordCardOutcomeToProgress,
} from './typingProgress';
import {
  createDefaultAppSession,
  createProgressBackupJson,
  parseProgressBackupJson,
  sanitizePersistedSession,
} from './appPersistence';

test('namespaced card IDs isolate identical Q&A pairs across different subjects', () => {
  const idA = stableCardId('細胞内のエネルギー通貨は？', 'ATP', 'bio_basic');
  const idB = stableCardId('細胞内のエネルギー通貨は？', 'ATP', 'chem_basic');
  assert.ok(idA.startsWith('bio_basic::qa_'));
  assert.ok(idB.startsWith('chem_basic::qa_'));
  assert.notEqual(idA, idB);
});

test('CSV auto-detection handles quoted commas, header rows, and flexible unit tags', () => {
  const csv = [
    '問題,答え,単元,よみ',
    '"光合成で水と二酸化炭素から作られる、生命活動の基本物質は？",グルコース,単元_1_細胞と代謝,ぐるこーす',
    '"DNAの塩基対でA（アデニン）と結合するのは？",チミン,単元_2_遺伝子の働き,ちみん',
    '"〜を楽しみに待つ（熟語）",look forward to,Unit 1 重要熟語,',
  ].join('\n');

  const parsed = parseAnkiTsv(csv, { subjectId: 'custom_sci' });
  assert.equal(parsed.cards.length, 3);
  assert.equal(parsed.skippedLines, 0);
  assert.equal(parsed.cards[0].lessonNumber, 1);
  assert.equal(parsed.cards[0].lessonTitle, '細胞と代謝');
  assert.equal(parsed.cards[1].lessonNumber, 2);
  assert.equal(parsed.cards[1].lessonTitle, '遺伝子の働き');
  assert.equal(parsed.cards[2].answer, 'look forward to');
  assert.equal(parsed.cards[2].reading, 'look forward to');
  assert.ok(parsed.cards[0].id.startsWith('custom_sci::qa_'));
});

test('plain named units without explicit numbers auto-assign sequential lessonNumbers for bar charts', () => {
  const tsv = [
    'ATPを産生する小器官は？\tミトコンドリア\t細胞と代謝\tみとこんどりあ',
    '光合成を行う小器官は？\t葉緑体\t細胞と代謝\tようりょくたい',
    '二重らせん構造の核酸は？\tDNA\t遺伝情報\t',
  ].join('\n');

  const parsed = parseAnkiTsv(tsv, { subjectId: 'custom_bio' });
  assert.equal(parsed.cards.length, 3);
  assert.equal(parsed.cards[0].lessonNumber, 1);
  assert.equal(parsed.cards[1].lessonNumber, 1);
  assert.equal(parsed.cards[2].lessonNumber, 2);

  let store = createDefaultTypingProgress(new Date('2026-06-01T10:00:00'));
  store = recordCardOutcomeToProgress(store, {
    cardId: parsed.cards[0].id,
    skipped: false,
    hadMiss: false,
    hintUsed: false,
    missCount: 0,
  }).nextStore;

  const bars = buildLessonMasteryBars(parsed.cards, store);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].lessonTitle, '細胞と代謝');
  assert.equal(bars[0].accuracyPercent, 100);
  assert.equal(bars[1].lessonTitle, '遺伝情報');
  assert.equal(bars[1].accuracyPercent, null);
});

test('English multi-word phrases require Space at word boundaries and reject misplaced or omitted Space', () => {
  // Path 1: Typing with Space at exact word boundaries completes cleanly
  let withSpace = createTypingTarget('look forward to');
  assert.equal(getDisplayGuide(withSpace).remainingRomaji, 'look forward to');

  // Space at the start of the phrase is a MISS
  assert.equal(processTypingKey(withSpace, ' ').matched, false);

  for (const ch of 'lo') {
    const res = processTypingKey(withSpace, ch);
    assert.equal(res.matched, true);
    withSpace = res.nextState;
  }
  // Space mid-word is a MISS
  assert.equal(processTypingKey(withSpace, ' ').matched, false);

  for (const ch of 'ok') {
    const res = processTypingKey(withSpace, ch);
    assert.equal(res.matched, true);
    withSpace = res.nextState;
  }
  assert.equal(isAtWordSpaceBoundary(withSpace), true);
  assert.equal(getDisplayGuide(withSpace).nextExpectedChar, ' ');

  // Skipping Space by typing next word's first letter is a MISS
  assert.equal(processTypingKey(withSpace, 'f').matched, false);

  const sp = processTypingKey(withSpace, ' ');
  assert.equal(sp.matched, true);
  withSpace = sp.nextState;
  assert.equal(isAtWordSpaceBoundary(withSpace), false);

  // Double Space is a MISS
  assert.equal(processTypingKey(withSpace, ' ').matched, false);

  for (const ch of 'forward to') {
    const res = processTypingKey(withSpace, ch);
    assert.equal(res.matched, true, `Failed on "${ch}"`);
    withSpace = res.nextState;
  }
  assert.equal(withSpace.completed, true);
  assert.equal(getDisplayGuide(withSpace).typedRomaji, 'look forward to');

  // Path 2: Omitting spaces ("lookforwardto") does NOT complete
  let noSpace = createTypingTarget('look forward to');
  let misses = 0;
  for (const ch of 'lookforwardto') {
    const res = processTypingKey(noSpace, ch);
    if (!res.matched) misses += 1;
    noSpace = res.nextState;
  }
  assert.equal(noSpace.completed, false);
  assert.ok(misses > 0, 'Expected misses when omitting Space between English words');

  // Path 3: Apostrophe contraction ("don't") completes smoothly
  let contraction = createTypingTarget("don't");
  for (const ch of 'dont') {
    const res = processTypingKey(contraction, ch);
    assert.equal(res.matched, true);
    contraction = res.nextState;
  }
  assert.equal(contraction.completed, true);
});

test('custom deck Studio serialization, roundtrip editing, and JSON backup merge', () => {
  const tsv = serializeCustomCardsToTsv(
    [
      {
        question: '〜を楽しみに待つ',
        answer: 'look forward to',
        reading: '',
        unitNumber: 1,
        unitTitle: '重要熟語',
        importance: '最重要',
      },
      {
        question: '〜にもかかわらず',
        answer: 'in spite of',
        reading: '',
        unitNumber: 1,
        unitTitle: '重要熟語',
      },
    ],
    'Unit'
  );

  const { deck, cards } = createCustomDeckRecord({
    id: 'english/custom_eng_1',
    subjectName: '英語',
    name: '英単語・熟語',
    unitPrefix: 'Unit',
    rawContent: tsv,
    nowMs: 1_700_000_000_000,
  });

  assert.equal(deck.subjectId, 'english');
  assert.equal(deck.subjectName, '英語');
  assert.equal(deck.inputKind, 'english');
  assert.equal(deck.cardCount, 2);
  assert.equal(deck.unitCount, 1);
  assert.equal(cards[0].lessonNumber, 1);
  assert.equal(cards[0].lessonTitle, '重要熟語');
  assert.equal(cards[0].importance, '最重要');

  const reparsed = parseCardsFromCustomDeck(deck);
  assert.equal(reparsed.length, 2);
  const editable = cardsToCustomCardInputs(reparsed);
  assert.equal(editable[0].unitTitle, '重要熟語');

  const allSubjects = buildAllSubjectsList([deck]);
  assert.equal(allSubjects.length, BUILTIN_SUBJECTS.length + 1);
  assert.equal(allSubjects[0].id, DEFAULT_SUBJECT_ID);
  assert.equal(allSubjects[allSubjects.length - 1].name, '英単語・熟語');

  // Dynamic unit formatting
  assert.equal(formatUnitLabel(1, 'Unit'), 'Unit 1');
  assert.equal(formatUnitLabel(1, '章'), '第1章');
  assert.equal(formatUnitLabel(20, '授業'), '授業20');
  assert.equal(formatUnitLabel(3, '単元'), '単元3');
  assert.equal(
    formatSelectedLessonsSummary(
      ['lesson_01'],
      [
        {
          lessonId: 'lesson_01',
          lessonNumber: 1,
          lessonTitle: '重要熟語',
          totalCount: 2,
          masteredCount: 0,
          reviewCount: 0,
          topImportantCount: 1,
        },
        {
          lessonId: 'lesson_02',
          lessonNumber: 2,
          lessonTitle: '前置詞',
          totalCount: 2,
          masteredCount: 0,
          reviewCount: 0,
          topImportantCount: 0,
        },
      ],
      'Unit'
    ),
    'Unit 1'
  );

  // Backup roundtrip preserves customDecks
  const now = new Date('2026-06-01T12:00:00');
  const json = createProgressBackupJson(
    createDefaultTypingProgress(now),
    createDefaultAppSession(),
    now,
    [deck]
  );
  const restored = parseProgressBackupJson(
    json,
    createDefaultTypingProgress(now),
    createDefaultAppSession(),
    now,
    []
  );
  assert.equal(restored.customDecks.length, 1);
  assert.equal(restored.customDecks[0].id, 'english/custom_eng_1');
  assert.equal(restored.customDecks[0].subjectName, '英語');
  assert.equal(restored.restoredDecksCount, 1);
});

test('mergeCustomDecks keeps newer updatedAt and avoids duplicates', () => {
  const { deck: older } = createCustomDeckRecord({
    id: 'custom_x',
    name: '旧タイトル',
    unitPrefix: '単元',
    rawContent: '日本の首都は？\t東京\t単元_1_基礎\tとうきょう',
    nowMs: 1000,
  });
  const { deck: newer } = createCustomDeckRecord({
    id: 'custom_x',
    name: '新タイトル',
    unitPrefix: '単元',
    rawContent: '日本の首都は？\t東京\t単元_1_基礎\tとうきょう',
    nowMs: 2000,
  });

  const merged = mergeCustomDecks([older], [newer]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, '新タイトル');
});

test('built-in English recitation TSV parses into all 24 consecutive chapters (554 sentences) with 100% typable readings and zero escaped entities', () => {
  const englishSubject = BUILTIN_SUBJECTS.find(
    (s) => s.id === 'english/recitation_sentences'
  );
  assert.ok(englishSubject, 'english/recitation_sentences built-in material must exist');
  assert.equal(englishSubject.subjectId, 'english');
  assert.equal(englishSubject.subjectName, '英語');
  assert.equal(englishSubject.name, '暗唱例文集');
  assert.equal(englishSubject.unitPrefix, '章');

  const tsvPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/english_grammar_sentences.tsv'
  );
  const raw = fs.readFileSync(tsvPath, 'utf8');
  const parsed = parseAnkiTsv(raw, { subjectId: 'english/recitation_sentences' });

  assert.equal(
    parsed.cards.length,
    554,
    `Expected 554 English cards across 24 chapters, got ${parsed.cards.length}`
  );

  for (const card of parsed.cards) {
    assert.ok(card.id.startsWith('english/recitation_sentences::qa_'));
    assert.ok(card.lessonNumber !== null, `Missing chapter number on "${card.question}"`);
    assert.equal(
      /&#x27;|&#39;|&quot;|&amp;/.test(card.question) ||
        /&#x27;|&#39;|&quot;|&amp;/.test(card.answer),
      false,
      `Found unescaped HTML entity in: ${card.answer}`
    );
    assert.equal(
      card.answerParts,
      undefined,
      `English sentence should not be split into answerParts: ${card.answer}`
    );
    assert.equal(
      isTypableReading(card.reading),
      true,
      `Card reading is not typable: "${card.reading}" (answer: "${card.answer}")`
    );
  }

  const store = createDefaultTypingProgress(new Date('2026-06-01T10:00:00'));
  const bars = buildLessonMasteryBars(parsed.cards, store);
  assert.equal(bars.length, 24, `Expected 24 English chapters, got ${bars.length}`);
  assert.deepEqual(
    bars.map((b) => b.lessonNumber),
    Array.from({ length: 24 }, (_, i) => i + 1)
  );
  assert.equal(bars[0].lessonTitle, '文の種類');
  assert.equal(bars[7].lessonTitle, '動名詞');
  assert.equal(bars[8].lessonTitle, '分詞');
  assert.equal(bars[9].lessonTitle, '比較');
  assert.equal(bars[10].lessonTitle, '関係詞');
  assert.equal(bars[23].lessonTitle, '副詞');

  // Verify typing sentences from Chapter 1 and newly added Chapter 8 with Space between words completes with 0 misses
  for (const chapterNum of [1, 8, 11]) {
    const sampleCard = parsed.cards.find((c) => c.lessonNumber === chapterNum);
    assert.ok(sampleCard, `Expected card in chapter ${chapterNum}`);
    let state = createTypingTarget(sampleCard.reading);
    const guide = getDisplayGuide(state);
    for (const ch of guide.remainingRomaji) {
      const res = processTypingKey(state, ch);
      assert.equal(res.matched, true, `Failed typing "${ch}" in "${sampleCard.reading}"`);
      state = res.nextState;
    }
    assert.equal(state.completed, true);
  }
});

test('3-level hierarchy (教科 -> 教材 -> コース) groups built-in and custom materials cleanly by subject', () => {
  assert.equal(resolveSubjectId('歴史総合'), 'history_sogo');
  assert.equal(resolveSubjectId('英語'), 'english');
  assert.equal(resolveSubjectId('生物基礎'), 'biology_basic');
  assert.equal(resolveSubjectId('情報I'), resolveSubjectId('情報I'));

  const historyBuiltin = BUILTIN_SUBJECTS[0];
  assert.equal(historyBuiltin.id, 'history_sogo/ichimon_ittou');
  assert.equal(formatDeckFullLabel(historyBuiltin), '歴史総合 · 一問一答');

  const { deck: engVocab } = createCustomDeckRecord({
    subjectName: '英語',
    name: '英単語ターゲット',
    unitPrefix: 'Unit',
    rawContent: '〜を楽しみに待つ\tlook forward to\tUnit_1_重要熟語\t',
    nowMs: 1_700_000_000_000,
  });
  const { deck: bioDeck } = createCustomDeckRecord({
    subjectName: '生物基礎',
    name: '一問一答',
    unitPrefix: '単元',
    rawContent: 'ATPを産生する小器官は？\tミトコンドリア\t単元_1_細胞\tみとこんどりあ',
    nowMs: 1_700_000_001_000,
  });

  assert.ok(engVocab.id.startsWith('english/custom_'));
  assert.ok(bioDeck.id.startsWith('biology_basic/custom_'));

  const allMaterials = buildAllSubjectsList([engVocab, bioDeck]);
  const groups = groupDecksBySubject(allMaterials);

  assert.deepEqual(
    groups.map((g) => g.subjectName),
    ['歴史総合', '英語', '生物基礎']
  );
  assert.deepEqual(
    groups[0].materials.map((m) => m.name),
    ['一問一答']
  );
  assert.deepEqual(
    groups[1].materials.map((m) => m.name),
    ['暗唱例文集', '英単語ターゲット']
  );
  assert.deepEqual(
    groups[2].materials.map((m) => m.name),
    ['一問一答']
  );
});

test('filterDecksBySource separates official (builtin) and user-created (custom) materials cleanly', () => {
  const { deck: customBio } = createCustomDeckRecord({
    subjectName: '生物基礎',
    name: 'テスト対策',
    unitPrefix: '単元',
    rawContent: 'ATPを産生する小器官は？\tミトコンドリア\t単元_1_細胞\tみとこんどりあ',
    nowMs: 1_700_000_000_000,
  });

  const all = buildAllSubjectsList([customBio]);
  const officials = filterDecksBySource(all, 'builtin');
  const customs = filterDecksBySource(all, 'custom');

  assert.equal(officials.length, BUILTIN_SUBJECTS.length);
  assert.ok(officials.every((d) => d.source === 'builtin'));
  assert.equal(customs.length, 1);
  assert.equal(customs[0].id, customBio.id);
  assert.equal(customs[0].source, 'custom');
});

test('createForkedCustomDeck copies an official material with provenance, isolated card IDs, and deduplicated names', () => {
  const englishOfficial = BUILTIN_SUBJECTS.find(
    (s) => s.id === 'english/recitation_sentences'
  )!;
  const sampleTsv = [
    '#separator:tab',
    '私は毎朝走る。\tI run every morning.\t第1章_文の種類\tI run every morning.',
    '彼女は本を読む。\tShe reads a book.\t第2章_時制\tShe reads a book.',
  ].join('\n');

  const fork1 = createForkedCustomDeck({
    sourceDeck: englishOfficial,
    rawContent: sampleTsv,
    existingCustomDecks: [],
    nowMs: 1_700_000_100_000,
  });

  assert.equal(fork1.subjectId, 'english');
  assert.equal(fork1.subjectName, '英語');
  assert.equal(fork1.name, '暗唱例文集（カスタム）');
  assert.equal(fork1.forkedFromDeckId, 'english/recitation_sentences');
  assert.equal(fork1.forkedFromLabel, '英語 · 暗唱例文集');
  assert.equal(fork1.cardCount, 2);
  assert.equal(fork1.unitCount, 2);
  assert.notEqual(fork1.id, englishOfficial.id);
  assert.ok(fork1.id.startsWith('english/custom_'));

  // Card IDs must be strictly isolated from official deck's card IDs
  const officialCards = parseAnkiTsv(sampleTsv, {
    subjectId: englishOfficial.id,
  }).cards;
  const forkedCards = parseCardsFromCustomDeck(fork1);
  assert.equal(forkedCards.length, 2);
  assert.notEqual(forkedCards[0].id, officialCards[0].id);
  assert.ok(forkedCards[0].id.startsWith(`${fork1.id}::qa_`));

  // Second fork of same official material deduplicates cleanly
  const fork2 = createForkedCustomDeck({
    sourceDeck: englishOfficial,
    rawContent: sampleTsv,
    existingCustomDecks: [fork1],
    nowMs: 1_700_000_200_000,
  });
  assert.equal(fork2.name, '暗唱例文集（カスタム 2）');
  assert.notEqual(fork2.id, fork1.id);

  // Duplicating a custom deck preserves provenance and creates a distinct ID/name
  const dup = createDuplicatedCustomDeck(fork1, [fork1, fork2], 1_700_000_300_000);
  assert.equal(dup.name, '暗唱例文集（カスタム）（コピー）');
  assert.equal(dup.forkedFromDeckId, fork1.forkedFromDeckId);
  assert.notEqual(dup.id, fork1.id);

  // Backup roundtrip preserves fork provenance + lastDeckBySource + 'materials' appMode
  const now = new Date('2026-06-01T12:00:00');
  const session = sanitizePersistedSession({
    ...createDefaultAppSession(),
    appMode: 'materials',
    activeSubjectId: fork1.id,
    lastDeckBySource: {
      builtin: 'english/recitation_sentences',
      custom: fork1.id,
    },
  });
  assert.equal(session.appMode, 'materials');
  assert.equal(session.lastDeckBySource.builtin, 'english/recitation_sentences');
  assert.equal(session.lastDeckBySource.custom, fork1.id);

  const json = createProgressBackupJson(
    createDefaultTypingProgress(now),
    session,
    now,
    [fork1]
  );
  const restored = parseProgressBackupJson(
    json,
    createDefaultTypingProgress(now),
    createDefaultAppSession(),
    now,
    []
  );
  assert.equal(restored.customDecks.length, 1);
  assert.equal(restored.customDecks[0].forkedFromDeckId, 'english/recitation_sentences');
  assert.equal(restored.customDecks[0].forkedFromLabel, '英語 · 暗唱例文集');
  assert.equal(restored.session.appMode, 'materials');
  assert.equal(restored.session.lastDeckBySource.custom, fork1.id);
});

