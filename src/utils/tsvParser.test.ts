import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  cleanAnswerForStudy,
  parseAnkiTsv,
  parseClozeTemplate,
  parseTagsColumn,
  stableCardId,
} from './tsvParser';
import {
  createTypingTarget,
  getDisplayGuide,
  processTypingKey,
} from './romajiEngine';

function assertCompletableReading(reading: string, context: string) {
  let state = createTypingTarget(reading);
  assert.ok(
    state.tokens.length > 0,
    `Expected non-empty romaji tokens for ${context} (reading="${reading}")`
  );
  const guide = getDisplayGuide(state);
  assert.ok(
    guide.remainingRomaji.length > 0,
    `Expected remainingRomaji for ${context} (reading="${reading}")`
  );
  for (const ch of guide.remainingRomaji) {
    const res = processTypingKey(state, ch);
    assert.equal(
      res.matched,
      true,
      `Failed key "${ch}" on ${context} (reading="${reading}", guide="${guide.remainingRomaji}")`
    );
    state = res.nextState;
  }
  assert.equal(
    state.completed,
    true,
    `Target did not complete for ${context} (reading="${reading}")`
  );
}

test('parseTagsColumn handles plain and quoted #-prefixed tags consistently', () => {
  const plain = parseTagsColumn(
    '分類_経済 地域_アメリカ 授業_32_大衆社会の成立 重要度_最重要'
  );
  assert.equal(plain.lessonId, 'lesson_32');
  assert.equal(plain.lessonNumber, 32);
  assert.equal(plain.lessonTitle, '大衆社会の成立');
  assert.equal(plain.importance, '最重要');
  assert.deepEqual(plain.categories, ['経済']);
  assert.deepEqual(plain.regions, ['アメリカ']);

  const quoted = parseTagsColumn(
    '"#分類_思想 #地域_日本 #授業_33_大正デモクラシーと政党内閣 #重要度_最重要"'
  );
  assert.equal(quoted.lessonId, 'lesson_33');
  assert.equal(quoted.lessonNumber, 33);
  assert.equal(quoted.lessonTitle, '大正デモクラシーと政党内閣');
  assert.equal(quoted.importance, '最重要');
  assert.deepEqual(quoted.categories, ['思想']);
  assert.deepEqual(quoted.regions, ['日本']);
});

test('cleanAnswerForStudy removes full-width and ASCII parenthetical supplements', () => {
  assert.equal(cleanAnswerForStudy('原敬（はらたかし）'), '原敬');
  assert.equal(cleanAnswerForStudy('KKK（クー=クラックス=クラン）'), 'KKK');
  assert.equal(cleanAnswerForStudy('WASP (ワスプ)'), 'WASP');
  assert.equal(cleanAnswerForStudy('「債務国」から「債権国」'), '「債務国」から「債権国」');
});

test('parseClozeTemplate extracts text and blank segments cleanly', () => {
  const segments = parseClozeTemplate(
    '戦前までの「[[債務国|さいむこく]]」から、世界最大の「[[債権国|さいけんこく]]」へと転換した。'
  );
  assert.deepEqual(segments, [
    { kind: 'text', text: '戦前までの「' },
    { kind: 'blank', text: '債務国', reading: 'さいむこく' },
    { kind: 'text', text: '」から、世界最大の「' },
    { kind: 'blank', text: '債権国', reading: 'さいけんこく' },
    { kind: 'text', text: '」へと転換した。' },
  ]);
});

test('parseAnkiTsv skips header directives, cleans parentheses, and parses optional columns', () => {
  const sample = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
    '質問1	解答1（補足）	分類_政治 授業_20_テスト 重要度_最重要	かいとう1',
    '質問1	解答1（補足）	分類_政治 授業_20_テスト 重要度_最重要	かいとう1',
    '質問2	[[解答2|かいとう2]]の説明	"#分類_外交 #授業_33_テスト2 #重要度_重要"	かいとう2	[[解答2|かいとう2]]の説明',
  ].join('\n');

  const result = parseAnkiTsv(sample);
  assert.equal(result.cards.length, 2);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.skippedLines, 0);
  assert.equal(result.cards[0].answer, '解答1');
  assert.equal(result.cards[0].reading, 'かいとう1');
  assert.equal(result.cards[0].questionType, 'term');
  assert.equal(result.cards[0].id, stableCardId('質問1', '解答1'));
  assert.equal(result.cards[1].lessonNumber, 33);
  assert.equal(result.cards[1].questionType, 'cloze');
  assert.equal(
    result.cards[1].clozeSegments?.filter((s) => s.kind === 'blank').length,
    1
  );
});

test('bundled history deck has 521 clean cards across 21 lessons with verified readings and completable typing targets', () => {
  const filePath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/______b43325ab.txt'
  );
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed = parseAnkiTsv(raw);

  assert.equal(parsed.cards.length, 521);
  assert.equal(parsed.duplicateCount, 0);
  assert.equal(parsed.skippedLines, 0);

  const lessonNumbers = new Set(parsed.cards.map((c) => c.lessonNumber));
  const expectedLessons = [
    20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 39,
    40, 41,
  ];
  assert.equal(lessonNumbers.size, expectedLessons.length);
  for (const n of expectedLessons) {
    assert.ok(lessonNumbers.has(n), `Expected lesson ${n} to be present`);
  }

  let termCount = 0;
  let clozeCount = 0;

  for (const card of parsed.cards) {
    assert.equal(
      /[（()）]/.test(card.answer),
      false,
      `Answer should not contain parentheses: "${card.answer}"`
    );
    assert.ok(card.reading.length > 0, `Missing reading for "${card.answer}"`);

    if (card.questionType === 'term') {
      termCount += 1;
      if (card.answerParts) {
        for (const part of card.answerParts) {
          assertCompletableReading(
            part.reading,
            `part "${part.text}" of "${card.answer}"`
          );
        }
      } else {
        assertCompletableReading(card.reading, `term "${card.answer}"`);
      }
    } else {
      clozeCount += 1;
      const blanks = (card.clozeSegments ?? []).filter((s) => s.kind === 'blank');
      assert.ok(
        blanks.length >= 1,
        `Cloze card must have at least 1 blank: "${card.answer}"`
      );
      for (const blank of blanks) {
        assert.equal(
          /[（()）]/.test(blank.text),
          false,
          `Cloze blank should not contain parentheses: "${blank.text}"`
        );
        assertCompletableReading(
          blank.reading,
          `cloze blank "${blank.text}" in "${card.answer}"`
        );
      }
    }
  }

  assert.equal(termCount, 422);
  assert.equal(clozeCount, 99);

  const aliasCards = parsed.cards.filter((c) => c.aliases && c.aliases.length > 0);
  assert.ok(
    aliasCards.length >= 40,
    `Expected at least 40 bundled historical alias cards, got ${aliasCards.length}`
  );
  for (const card of aliasCards) {
    for (const alias of card.aliases!) {
      assert.ok(alias.text.length > 0 && alias.reading.length > 0);
      assertCompletableReading(
        alias.reading,
        `alias "${alias.text}" of "${card.answer}"`
      );
    }
  }

  // Verify specific new aliases & digraph typing (e.g. フューラー -> fyu-ra-)
  const fuhrerCard = parsed.cards.find((c) => c.answer === '総統');
  assert.ok(fuhrerCard, 'Expected 総統 card in lesson 35');
  assert.ok(
    fuhrerCard.aliases?.some((a) => a.text === 'フューラー'),
    'Expected フューラー alias on 総統 card'
  );
  let state = createTypingTarget('ふゅーらー');
  for (const ch of 'fyu-ra-') {
    const res = processTypingKey(state, ch);
    assert.equal(res.matched, true);
    state = res.nextState;
  }
  assert.equal(state.completed, true);
});

test('parseAnkiTsv supports optional 6th column custom aliases', () => {
  const tsv =
    'ロシアで1921年に導入された政策は？\t新経済政策\t授業_28_ソ連\tしんけいざいせいさく\t\tNEP|ねっぷ';
  const parsed = parseAnkiTsv(tsv);
  assert.equal(parsed.cards.length, 1);
  const aliasTexts = (parsed.cards[0].aliases ?? []).map((a) => a.text);
  assert.ok(aliasTexts.includes('NEP'));
});

