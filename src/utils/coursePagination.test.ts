import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoursePages,
  findPageIndexForLesson,
  formatCourseRangeLabel,
  getReadyGridLayout,
  matchesCourseQuery,
} from './coursePagination';

function makeItems(nums: number[]) {
  return nums.map((lessonNumber) => ({
    lessonNumber,
    lessonTitle: `トピック${lessonNumber}`,
  }));
}

test('buildCoursePages keeps small decks on 1 page and splits large decks into balanced pages', () => {
  const history14 = makeItems(Array.from({ length: 14 }, (_, i) => i + 20));
  const historyPages = buildCoursePages(history14, 24, '授業');
  assert.equal(historyPages.length, 1);
  assert.equal(historyPages[0].label, '授業20〜33');

  const english24 = makeItems(Array.from({ length: 24 }, (_, i) => i + 1));
  const readyPages24 = buildCoursePages(english24, 24, '章');
  assert.equal(readyPages24.length, 1);
  assert.equal(readyPages24[0].label, '第1〜24章');

  const progressPages24 = buildCoursePages(english24, 12, '章');
  assert.equal(progressPages24.length, 2);
  assert.equal(progressPages24[0].label, '第1〜12章');
  assert.equal(progressPages24[0].items.length, 12);
  assert.equal(progressPages24[1].label, '第13〜24章');
  assert.equal(progressPages24[1].items.length, 12);

  // 25 courses with maxPerPage=24 splits cleanly into 13 + 12 (never an orphan 1-course page)
  const deck25 = makeItems(Array.from({ length: 25 }, (_, i) => i + 1));
  const pages25 = buildCoursePages(deck25, 24, '単元');
  assert.equal(pages25.length, 2);
  assert.equal(pages25[0].items.length, 13);
  assert.equal(pages25[1].items.length, 12);

  // 60 courses splits cleanly into 3 balanced pages of 20 for Ready, 5 pages of 12 for Progress
  const deck60 = makeItems(Array.from({ length: 60 }, (_, i) => i + 1));
  assert.deepEqual(
    buildCoursePages(deck60, 24, 'Unit').map((p) => p.items.length),
    [20, 20, 20]
  );
  assert.deepEqual(
    buildCoursePages(deck60, 12, 'Unit').map((p) => p.items.length),
    [12, 12, 12, 12, 12]
  );
});

test('findPageIndexForLesson locates the page containing the active course', () => {
  const deck60 = makeItems(Array.from({ length: 60 }, (_, i) => i + 1));
  const pages = buildCoursePages(deck60, 24, '章');
  assert.equal(findPageIndexForLesson(pages, 1), 0);
  assert.equal(findPageIndexForLesson(pages, 21), 1);
  assert.equal(findPageIndexForLesson(pages, 55), 2);
  assert.equal(findPageIndexForLesson(pages, null), 0);
});

test('getReadyGridLayout computes symmetrical non-overflowing desktop and mobile column counts', () => {
  assert.deepEqual(getReadyGridLayout(6), { desktopCols: 6, mobileCols: 6 });
  assert.deepEqual(getReadyGridLayout(14), { desktopCols: 14, mobileCols: 7 });
  assert.deepEqual(getReadyGridLayout(20), { desktopCols: 10, mobileCols: 6 });
  assert.deepEqual(getReadyGridLayout(24), { desktopCols: 12, mobileCols: 6 });
});

test('formatCourseRangeLabel and matchesCourseQuery handle all unit prefixes and queries', () => {
  assert.equal(formatCourseRangeLabel(8, 11, '章'), '第8〜11章');
  assert.equal(formatCourseRangeLabel(5, 5, '章'), '第5章');
  assert.equal(formatCourseRangeLabel(1, 12, 'Unit'), 'Unit 1〜12');

  const ch11 = { lessonNumber: 11, lessonTitle: '関係詞' };
  assert.equal(matchesCourseQuery(ch11, '関係', '章'), true);
  assert.equal(matchesCourseQuery(ch11, '11', '章'), true);
  assert.equal(matchesCourseQuery(ch11, '第11章', '章'), true);
  assert.equal(matchesCourseQuery(ch11, '比較', '章'), false);
});
