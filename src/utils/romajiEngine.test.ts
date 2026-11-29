import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTypingTarget,
  getDisplayGuide,
  isAtWordSpaceBoundary,
  isEnglishTypingTarget,
  processTypingKey,
  tokenizeReading,
} from './romajiEngine';

function typeString(reading: string, input: string) {
  let state = createTypingTarget(reading);
  let misses = 0;
  for (const ch of input) {
    const res = processTypingKey(state, ch);
    if (!res.matched) misses += 1;
    state = res.nextState;
  }
  return { state, misses };
}

test('accepts standard and alternate Japanese romaji variants', () => {
  assert.equal(typeString('しゅけんこっかたいせい', 'shukenkokkataisei').state.completed, true);
  assert.equal(typeString('しゅけんこっかたいせい', 'syukennkokkataisei').state.completed, true);
  assert.equal(typeString('しゅけんこっかたいせい', 'syukenkoxtukataisei').state.completed, true);
  assert.equal(typeString('ちあんいじほう', 'chiannijihou').state.completed, true);
  assert.equal(typeString('ちあんいじほう', 'tiannizihou').state.completed, true);
  assert.equal(typeString('つだうめこ', 'tsudaumeko').state.completed, true);
  assert.equal(typeString('つだうめこ', 'tudaumeko').state.completed, true);
  assert.equal(typeString('ふらんす', 'furansu').state.completed, true);
  assert.equal(typeString('ふらんす', 'hurannsu').state.completed, true);
});

test('handles single-n lookahead vs double-n before vowels, y, and end of word', () => {
  // Single 'n' works before consonant 'k'
  assert.equal(typeString('さんか', 'sanka').state.completed, true);
  assert.equal(typeString('さんか', 'sannka').state.completed, true);

  // Before vowel 'i' (ちあんいじほう -> んい), single 'n' must NOT prematurely advance
  const badVowel = typeString('かんい', 'kani');
  assert.equal(badVowel.state.completed, false);
  assert.equal(typeString('かんい', 'kanni').state.completed, true);

  // At end of word, requires 'nn' (or 'xn')
  const shortEnd = typeString('にほん', 'nihon');
  assert.equal(shortEnd.state.completed, false);
  assert.equal(typeString('にほん', 'nihonn').state.completed, true);
});

test('handles sokuon (っ), long vowel (ー), digraphs, and alphanumeric inputs', () => {
  assert.equal(typeString('ゔぇるさいゆじょうやく', 'verusaiyujouyaku').state.completed, true);
  assert.equal(typeString('ぽーつますじょうやく', 'po-tsumasujouyaku').state.completed, true);
  assert.equal(typeString('ぽーつますじょうやく', 'po-tumasuzyouyaku').state.completed, true);
  assert.equal(typeString('wasp', 'wasp').state.completed, true);
  assert.equal(typeString('1924ねんいみんほう', '1924nenniminnhou').state.completed, true);
  assert.equal(typeString('5たい5たい3たい1.67たい1.67', '5tai5tai3tai1.67tai1.67').state.completed, true);
  assert.equal(typeString('にっちょうしゅうこうじょうき', 'nicchoushuukoujouki').state.completed, true);
  assert.equal(typeString('にっちょうしゅうこうじょうき', 'nittyousyuukouzyouki').state.completed, true);
});

test('recovers cleanly after mistyped keys and reports accurate display guide', () => {
  let state = createTypingTarget('りょうど');
  assert.equal(getDisplayGuide(state).remainingRomaji, 'ryoudo');

  const r1 = processTypingKey(state, 'r');
  assert.equal(r1.matched, true);
  state = r1.nextState;

  const miss = processTypingKey(state, 'z');
  assert.equal(miss.matched, false);
  state = miss.nextState;
  assert.equal(getDisplayGuide(state).typedRomaji, 'r');
  assert.equal(getDisplayGuide(state).remainingRomaji, 'youdo');

  for (const ch of 'youdo') {
    const r = processTypingKey(state, ch);
    assert.equal(r.matched, true);
    state = r.nextState;
  }
  assert.equal(state.completed, true);
  assert.equal(getDisplayGuide(state).typedKana, 'りょうど');
});

test('ignores separator punctuation during tokenization', () => {
  const tokens = tokenizeReading('さん・いちどくりつうんどう');
  assert.equal(tokens.map((t) => t.kana).join(''), 'さんいちどくりつうんどう');
});

test('detects English typing targets and enforces strict Space positions', () => {
  assert.equal(isEnglishTypingTarget(createTypingTarget('She is a teacher.')), true);
  assert.equal(isEnglishTypingTarget(createTypingTarget('apple')), true);
  assert.equal(isEnglishTypingTarget(createTypingTarget('wasp')), true);
  assert.equal(isEnglishTypingTarget(createTypingTarget('しゅけんこっかたいせい')), false);
  assert.equal(isEnglishTypingTarget(createTypingTarget('1924ねんいみんほう')), false);

  let state = createTypingTarget('She is a teacher.');
  // Leading space is rejected
  assert.equal(processTypingKey(state, ' ').matched, false);
  // Type "she"
  for (const ch of 'she') {
    const res = processTypingKey(state, ch);
    assert.equal(res.matched, true);
    state = res.nextState;
  }
  assert.equal(isAtWordSpaceBoundary(state), true);
  assert.equal(getDisplayGuide(state).nextExpectedChar, ' ');
  // Typing 'i' without Space first is a miss
  assert.equal(processTypingKey(state, 'i').matched, false);
  // Pressing Space advances past the boundary
  const sp = processTypingKey(state, ' ');
  assert.equal(sp.matched, true);
  state = sp.nextState;
  assert.equal(isAtWordSpaceBoundary(state), false);
  // Double space is a miss
  assert.equal(processTypingKey(state, ' ').matched, false);
  // Finish sentence
  for (const ch of 'is a teacher') {
    const res = processTypingKey(state, ch);
    assert.equal(res.matched, true, `Expected match for "${ch}"`);
    state = res.nextState;
  }
  assert.equal(state.completed, true);
});
