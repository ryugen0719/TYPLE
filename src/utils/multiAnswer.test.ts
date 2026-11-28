import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMultiAnswerState,
  getMultiAnswerGuide,
  processMultiAnswerKey,
  resetMultiAnswerPartialInput,
} from './multiAnswer';
import { parseAnswerParts, parseAnkiTsv } from './tsvParser';

function typeWord(
  initial: ReturnType<typeof createMultiAnswerState>,
  word: string
) {
  let state = initial;
  let lastResult = null as ReturnType<typeof processMultiAnswerKey> | null;
  for (const ch of word) {
    lastResult = processMultiAnswerKey(state, ch);
    assert.equal(
      lastResult.matched,
      true,
      `Expected key "${ch}" in "${word}" to match`
    );
    state = lastResult.nextState;
  }
  return { state, lastResult: lastResult! };
}

test('multi-answer engine accepts items in any order and locks each slot immediately', () => {
  const parts = [
    { text: '学制', reading: 'がくせい' },
    { text: '徴兵令', reading: 'ちょうへいれい' },
    { text: '地租改正', reading: 'ちそかいせい' },
  ];
  let state = createMultiAnswerState(parts);

  // Type 3rd answer first (地租改正 -> chisokaisei)
  const step1 = typeWord(state, 'chisokaisei');
  assert.equal(step1.lastResult.completedPartIndex, 2);
  assert.equal(step1.lastResult.allCompleted, false);
  assert.deepEqual(step1.state.completedIndices, [2]);

  // Type 1st answer next (学制 -> gakusei)
  const step2 = typeWord(step1.state, 'gakusei');
  assert.equal(step2.lastResult.completedPartIndex, 0);
  assert.equal(step2.lastResult.allCompleted, false);
  assert.deepEqual(step2.state.completedIndices, [2, 0]);

  // Type 2nd answer last (徴兵令 -> chouheirei)
  const step3 = typeWord(step2.state, 'chouheirei');
  assert.equal(step3.lastResult.completedPartIndex, 1);
  assert.equal(step3.lastResult.allCompleted, true);
  assert.deepEqual(step3.state.completedIndices, [2, 0, 1]);
});

test('multi-answer engine handles shared starting letters and disambiguates seamlessly', () => {
  const parts = [
    { text: '徴兵令', reading: 'ちょうへいれい' },
    { text: '地租改正', reading: 'ちそかいせい' },
  ];
  let state = createMultiAnswerState(parts);

  // Both start with 'c' -> 'ch' -> 'chi' narrows to 地租改正 while 'cho' narrows to 徴兵令!
  let res = processMultiAnswerKey(state, 'c');
  assert.equal(res.matched, true);
  assert.equal(res.nextState.candidates.length, 2);

  res = processMultiAnswerKey(res.nextState, 'h');
  assert.equal(res.matched, true);
  assert.equal(res.nextState.candidates.length, 2);

  res = processMultiAnswerKey(res.nextState, 'i');
  assert.equal(res.matched, true);
  // Both ちょうへいれい (ち+ょ via chi+lyo) and ちそかいせい (ち+そ) validly start with "chi"
  assert.equal(res.nextState.candidates.length, 2);

  res = processMultiAnswerKey(res.nextState, 's');
  assert.equal(res.matched, true);
  assert.equal(res.nextState.candidates.length, 1);
  assert.equal(res.nextState.candidates[0].partIndex, 1);

  const guide = getMultiAnswerGuide(res.nextState);
  assert.equal(guide.focusedPartIndex, 1);
  assert.equal(guide.guide.typedKana, 'ち');

  // Backspace reset brings back both uncompleted candidates cleanly
  const reset = resetMultiAnswerPartialInput(res.nextState);
  assert.equal(reset.candidates.length, 2);
});

test('parseAnswerParts extracts structured items for multi-answer term cards', () => {
  const parts = parseAnswerParts(
    '学制、徴兵令、地租改正',
    'がくせい／ちょうへいれい／ちそかいせい'
  );
  assert.deepEqual(parts, [
    { text: '学制', reading: 'がくせい' },
    { text: '徴兵令', reading: 'ちょうへいれい' },
    { text: '地租改正', reading: 'ちそかいせい' },
  ]);

  const single = parseAnswerParts('留守政府', 'るすせいふ');
  assert.equal(single, undefined);

  const tsv =
    '三大改革は何か。\t学制、徴兵令、地租改正\t授業_20_近代\tがくせい／ちょうへいれい／ちそかいせい';
  const parsed = parseAnkiTsv(tsv);
  assert.equal(parsed.cards.length, 1);
  assert.equal(parsed.cards[0].questionType, 'term');
  assert.equal(parsed.cards[0].answerParts?.length, 3);
  assert.equal(parsed.cards[0].reading, 'がくせい、ちょうへいれい、ちそかいせい');
});

test('normal alias mode (completionMode="any") completes immediately on either main or alias answer', () => {
  const parts = [
    { text: '俸給生活者', reading: 'ほうきゅうせいかつしゃ' },
    { text: 'サラリーマン', reading: 'さらりーまん' },
  ];
  const state = createMultiAnswerState(parts, 'any');
  assert.equal(getMultiAnswerGuide(state).requiredCount, 1);

  // Typing the alias completes immediately (word-final ん uses nn)
  const aliasRes = typeWord(state, 'sarari-mann');
  assert.equal(aliasRes.lastResult.completedPartIndex, 1);
  assert.equal(aliasRes.lastResult.allCompleted, true);

  // Typing the main answer also completes immediately
  const mainRes = typeWord(state, 'houkyuuseikatsusha');
  assert.equal(mainRes.lastResult.completedPartIndex, 0);
  assert.equal(mainRes.lastResult.allCompleted, true);
});

test('high-level alias mode (completionMode="all") requires both main and alias in any order', () => {
  const parts = [
    { text: '日朝修好条規', reading: 'にっちょうしゅうこうじょうき' },
    { text: '江華島条約', reading: 'こうかとうじょうやく' },
  ];
  const state = createMultiAnswerState(parts, 'all');
  assert.equal(getMultiAnswerGuide(state).requiredCount, 2);

  // Type alias first -> locks slot 1, does NOT complete card yet
  const step1 = typeWord(state, 'koukatoujouyaku');
  assert.equal(step1.lastResult.completedPartIndex, 1);
  assert.equal(step1.lastResult.allCompleted, false);
  assert.deepEqual(step1.state.completedIndices, [1]);

  // Type main answer second -> completes card
  const step2 = typeWord(step1.state, 'nicchoushuukoujouki');
  assert.equal(step2.lastResult.completedPartIndex, 0);
  assert.equal(step2.lastResult.allCompleted, true);
  assert.deepEqual(step2.state.completedIndices, [1, 0]);
});

