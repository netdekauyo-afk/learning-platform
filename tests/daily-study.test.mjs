import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localDateKey,
  dailyPlanKey,
  dailyReportKey,
  readDailyPlan,
  saveDailyPlan,
  readDailyReport,
  saveDailyReport,
  latestTodayGradedKind,
  lessonDailyStatus,
  parseHistoryKey,
  collectTodayHistory,
  isCurrentDateKey,
  lessonExamUrl,
} from '../assets/daily-study.js';

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}

// Build instants from local calendar fields so the tests do not depend on the
// timezone of the machine running them.
const local = (day, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);
const NOW = local(22, 15);
const DATE = '2026-12-22';
const record = (kind, questionId = 'q1', day = 22, hour = 10, extra = {}) => ({
  kind,
  questionId,
  at: local(day, hour).toISOString(),
  ...extra,
});

test('localDateKeyは端末ローカルの暦日を返す', () => {
  assert.equal(localDateKey(new Date(2026, 0, 2, 0, 5)), '2026-01-02');
  assert.equal(localDateKey(new Date(2026, 11, 31, 23, 59)), '2026-12-31');
  assert.equal(dailyPlanKey('e2', DATE), 'classroom:daily-plan:v1:e2:2026-12-22');
  assert.equal(dailyReportKey('1', DATE), 'classroom:daily-report:v1:1:2026-12-22');
});

test('計画の初回保存・変更履歴・同一内容の再保存を扱う', () => {
  const store = storage();
  const firstAt = local(22, 8);
  const first = saveDailyPlan(store, '1', DATE, ['math', 'science'], firstAt);
  assert.deepEqual(first, {
    date: DATE,
    grade: '1',
    subjects: ['math', 'science'],
    changes: [{ at: firstAt.toISOString(), before: [], after: ['math', 'science'] }],
    updatedAt: firstAt.toISOString(),
  });
  assert.deepEqual(readDailyPlan(store, '1', DATE), first);

  const rawBeforeSameSave = store.getItem(dailyPlanKey('1', DATE));
  const same = saveDailyPlan(store, '1', DATE, ['math', 'science'], local(22, 9));
  assert.deepEqual(same, first);
  assert.equal(same.changes.length, 1);
  assert.equal(same.updatedAt, firstAt.toISOString());
  assert.equal(store.getItem(dailyPlanKey('1', DATE)), rawBeforeSameSave);

  const secondAt = local(22, 10);
  const changed = saveDailyPlan(store, '1', DATE, ['science', 'english'], secondAt);
  assert.deepEqual(changed.subjects, ['science', 'english']);
  assert.deepEqual(changed.changes, [
    { at: firstAt.toISOString(), before: [], after: ['math', 'science'] },
    { at: secondAt.toISOString(), before: ['math', 'science'], after: ['science', 'english'] },
  ]);
  assert.equal(changed.updatedAt, secondAt.toISOString());

  // Reordering is a different saved plan and is therefore recorded.
  const reordered = saveDailyPlan(store, '1', DATE, ['english', 'science'], local(22, 11));
  assert.equal(reordered.changes.length, 3);
  assert.deepEqual(reordered.changes[2].before, ['science', 'english']);
  assert.deepEqual(reordered.changes[2].after, ['english', 'science']);
});

test('科目ゼロでは計画を削除し、存在しない計画でもnullを返す', () => {
  const store = storage();
  assert.equal(readDailyPlan(store, 'e3', DATE), null);
  assert.equal(saveDailyPlan(store, 'e3', DATE, [], NOW), null);
  assert.equal(store.getItem(dailyPlanKey('e3', DATE)), null);

  saveDailyPlan(store, 'e3', DATE, ['math'], NOW);
  assert.notEqual(readDailyPlan(store, 'e3', DATE), null);
  assert.equal(saveDailyPlan(store, 'e3', DATE, [], local(22, 16)), null);
  assert.equal(readDailyPlan(store, 'e3', DATE), null);
  assert.equal(store.getItem(dailyPlanKey('e3', DATE)), null);
});

test('壊れた計画データはnullとして扱い、新しい保存で復旧できる', () => {
  const key = dailyPlanKey('2', DATE);
  for (const raw of [
    '{broken',
    '[]',
    JSON.stringify({ date: DATE, grade: '2', subjects: 'math', changes: [], updatedAt: NOW.toISOString() }),
    JSON.stringify({ date: '2026-12-21', grade: '2', subjects: ['math'], changes: [], updatedAt: NOW.toISOString() }),
    JSON.stringify({ date: DATE, grade: '3', subjects: ['math'], changes: [], updatedAt: NOW.toISOString() }),
    JSON.stringify({ date: DATE, grade: '2', subjects: ['math'], changes: [{ at: 'bad', before: [], after: ['math'] }], updatedAt: NOW.toISOString() }),
  ]) {
    assert.equal(readDailyPlan(storage({ [key]: raw }), '2', DATE), null, raw);
  }

  const store = storage({ [key]: '{broken' });
  const recovered = saveDailyPlan(store, '2', DATE, ['english'], NOW);
  assert.deepEqual(recovered.subjects, ['english']);
  assert.deepEqual(recovered.changes[0].before, []);
  assert.deepEqual(readDailyPlan(store, '2', DATE), recovered);
});

test('終了報告は学年・日ごとに1件だけで、既存報告を上書きしない', () => {
  const store = storage();
  const first = saveDailyReport(store, 'e6', DATE, {
    confirmedAt: local(22, 17).toISOString(),
    subjects: [{ subject: 'math', complete: true }],
    date: '1999-01-01',
    grade: 'wrong',
  });
  assert.deepEqual(first, {
    confirmedAt: local(22, 17).toISOString(),
    subjects: [{ subject: 'math', complete: true }],
    date: DATE,
    grade: 'e6',
  });
  assert.deepEqual(readDailyReport(store, 'e6', DATE), first);

  const raw = store.getItem(dailyReportKey('e6', DATE));
  const duplicate = saveDailyReport(store, 'e6', DATE, {
    confirmedAt: local(22, 18).toISOString(),
    subjects: [],
  });
  assert.deepEqual(duplicate, first);
  assert.equal(store.getItem(dailyReportKey('e6', DATE)), raw);

  const anotherGrade = saveDailyReport(store, '1', DATE, { subjects: [] });
  assert.equal(anotherGrade.grade, '1');
  const anotherDay = saveDailyReport(store, 'e6', '2026-12-23', { subjects: [] });
  assert.equal(anotherDay.date, '2026-12-23');
});

test('壊れた終了報告はnullとして扱い、新しい報告を保存できる', () => {
  const key = dailyReportKey('3', DATE);
  assert.equal(readDailyReport(storage({ [key]: '{broken' }), '3', DATE), null);
  assert.equal(readDailyReport(storage({
    [key]: JSON.stringify({ date: DATE, grade: '2', subjects: [] }),
  }), '3', DATE), null);

  const store = storage({ [key]: '{broken' });
  const saved = saveDailyReport(store, '3', DATE, { subjects: ['science'] });
  assert.deepEqual(saved, { subjects: ['science'], date: DATE, grade: '3' });
  assert.deepEqual(readDailyReport(store, '3', DATE), saved);
});

test('B方式: 当日の最新採点だけで判定し、revealは採点を置き換えない', () => {
  const cases = [
    ['記録なし', [], null],
    ['答え確認だけ', [record('reveal')], null],
    ['誤答後に正解', [record('wrong', 'q1', 22, 9), record('correct', 'q1', 22, 10)], 'correct'],
    ['正解後に答え確認', [record('correct', 'q1', 22, 9), record('reveal', 'q1', 22, 10)], 'correct'],
    ['答え確認後に正解', [record('reveal', 'q1', 22, 9), record('correct', 'q1', 22, 10)], 'correct'],
    ['正解後に誤答', [record('correct', 'q1', 22, 9), record('wrong', 'q1', 22, 10)], 'wrong'],
    ['誤答後に答え確認', [record('wrong', 'q1', 22, 9), record('reveal', 'q1', 22, 10)], 'wrong'],
    ['前日の正解だけ', [record('correct', 'q1', 21, 23)], null],
    ['前日の正解と当日の答え確認', [record('correct', 'q1', 21, 23), record('reveal', 'q1', 22, 9)], null],
    ['前日の誤答と当日の正解', [record('wrong', 'q1', 21, 23), record('correct', 'q1', 22, 9)], 'correct'],
    ['翌日の正解だけ', [record('correct', 'q1', 23, 0)], null],
    ['別問題の正解だけ', [record('correct', 'q2', 22, 9)], null],
  ];
  for (const [name, records, expected] of cases) {
    assert.equal(latestTodayGradedKind(records, 'q1', NOW), expected, name);
  }
});

test('B方式: 補助問題を除外し、roleなしとmainだけを数える', () => {
  assert.equal(latestTodayGradedKind([
    record('correct', 'q1', 22, 9, { role: 'supplement' }),
  ], 'q1', NOW), null);
  assert.equal(latestTodayGradedKind([
    record('wrong', 'q1', 22, 9, { role: 'main' }),
    record('correct', 'q1', 22, 10, { role: 'supplement' }),
  ], 'q1', NOW), 'wrong');
  assert.equal(latestTodayGradedKind([
    record('wrong', 'q1', 22, 9, { role: null }),
    record('correct', 'q1', 22, 10),
  ], 'q1', NOW), 'correct');
});

test('B方式: 配列順ではなく時刻順の最新採点を使い、壊れた記録を無視する', () => {
  assert.equal(latestTodayGradedKind([
    record('correct', 'q1', 22, 11),
    record('wrong', 'q1', 22, 9),
    { kind: 'wrong', questionId: 'q1', at: 'not-a-date' },
    { kind: 'unknown', questionId: 'q1', at: local(22, 12).toISOString() },
    null,
  ], 'q1', NOW), 'correct');
  assert.equal(latestTodayGradedKind(null, 'q1', NOW), null);
});

test('lessonDailyStatusは固定した主問題の当日状態を数える', () => {
  const records = [
    record('correct', 'q1', 22, 9),
    record('reveal', 'q1', 22, 10),
    record('correct', 'q2', 22, 9),
    record('wrong', 'q2', 22, 10),
    record('reveal', 'q3', 22, 10),
    record('correct', 'q4', 21, 10),
    record('correct', 'q5', 22, 10, { role: 'supplement' }),
  ];
  assert.deepEqual(lessonDailyStatus(records, ['q1', 'q2', 'q3', 'q4', 'q5'], NOW), {
    attempted: 2,
    correct: 1,
    total: 5,
    remaining: 4,
    complete: false,
  });
  assert.deepEqual(lessonDailyStatus(records, ['q1'], NOW), {
    attempted: 1,
    correct: 1,
    total: 1,
    remaining: 0,
    complete: true,
  });
  assert.deepEqual(lessonDailyStatus(records, [], NOW), {
    attempted: 0,
    correct: 0,
    total: 0,
    remaining: 0,
    complete: false,
  });
  assert.equal(lessonDailyStatus(records, ['q1', 'q1'], NOW).total, 1);
});

test('parseHistoryKeyは授業の基礎・レベル付き履歴キーを解析する', () => {
  assert.deepEqual(parseHistoryKey(
    'classroom:practice-history:v1:/learning-platform/junior-high/grade-1/math/lessons/m1-l001/questions.html',
  ), {
    grade: '1',
    subject: 'math',
    lessonId: 'm1-l001',
    level: 'basic',
    pathname: '/learning-platform/junior-high/grade-1/math/lessons/m1-l001/questions.html',
  });
  assert.deepEqual(parseHistoryKey(
    'classroom:practice-history:v1:/elementary/grade-2/math/lessons/em2-l121/questions:standard',
  ), {
    grade: 'e2',
    subject: 'math',
    lessonId: 'em2-l121',
    level: 'standard',
    pathname: '/elementary/grade-2/math/lessons/em2-l121/questions',
  });
  assert.equal(parseHistoryKey(
    'classroom:practice-history:v1:/elementary/grade-6/science/lessons/es6-l001/questions.html:basic',
  ).level, 'basic');
  assert.equal(parseHistoryKey(
    'classroom:practice-history:v1:/junior-high/grade-3/information/lessons/i3-l001/questions.html:support',
  ).level, 'support');
});

test('parseHistoryKeyは対象外の履歴キーを除外する', () => {
  const invalid = [
    'other:/junior-high/grade-1/math/lessons/m1-l001/questions.html',
    'classroom:practice-history:v1:/high-school/grade-1/math/lessons/h1-l001/questions.html',
    'classroom:practice-history:v1:/junior-high/grade-1/math/chapters/chapter-1/questions.html',
    'classroom:practice-history:v1:/junior-high/grade-1/calculation-training/chapters/m1-ct001/questions.html',
    'classroom:practice-history:v1:/junior-high/grade-1/math/lessons/m1-l001/questions.html/extra',
    'classroom:practice-history:v1:/junior-high/grade-1/math/lessons/m1-l001/questions.html?x=1',
    'classroom:practice-history:v1:/junior-high/grade-1/math/lessons//questions.html',
    'classroom:practice-history:v1:junior-high/grade-1/math/lessons/m1-l001/questions.html',
    null,
    42,
  ];
  for (const key of invalid) assert.equal(parseHistoryKey(key), null, String(key));
});

test('collectTodayHistoryは拡張子なしと.htmlを統合し、当日の基礎記録だけを時刻順に返す', () => {
  const mathBase = 'classroom:practice-history:v1:/learning-platform/junior-high/grade-1/math/lessons/m1-l001/questions';
  const scienceKey = 'classroom:practice-history:v1:/learning-platform/elementary/grade-3/science/lessons/es3-l010/questions.html';
  const yesterdayKey = 'classroom:practice-history:v1:/learning-platform/junior-high/grade-1/english/lessons/en1-l001/questions.html';
  const brokenBase = 'classroom:practice-history:v1:/learning-platform/junior-high/grade-2/social/lessons/so2-l001/questions';

  const store = storage({
    // Put the later .html record first in storage order; output must sort by time.
    [`${mathBase}.html`]: JSON.stringify([
      record('correct', 'q1', 22, 11, { role: 'main' }),
      record('correct', 'q1', 21, 11, { role: 'main' }),
    ]),
    [mathBase]: JSON.stringify([
      record('wrong', 'q1', 22, 9, { role: 'main' }),
      record('reveal', 'q2', 22, 10, { role: 'supplement' }),
    ]),
    [`${mathBase}.html:standard`]: JSON.stringify([record('correct', 'q9', 22, 12)]),
    [`${mathBase}.html:support`]: JSON.stringify([record('correct', 'q8', 22, 12)]),
    [scienceKey]: JSON.stringify([record('correct', 's1', 22, 8)]),
    [yesterdayKey]: JSON.stringify([record('correct', 'e1', 21, 8)]),
    [brokenBase]: '{broken',
    [`${brokenBase}.html`]: JSON.stringify([record('wrong', 'so1', 22, 13)]),
    'classroom:practice-history:v1:/learning-platform/junior-high/grade-1/math/chapters/chapter-1/questions.html':
      JSON.stringify([record('correct', 'c1', 22, 7)]),
    unrelated: JSON.stringify([record('correct', 'x1', 22, 7)]),
    'classroom:practice-history:v1:/learning-platform/junior-high/grade-3/japanese/lessons/j3-l001/questions.html':
      JSON.stringify({ not: 'an array' }),
  });

  const result = collectTodayHistory(store, NOW);
  assert.deepEqual(result.map(({ grade, subject, lessonId }) => ({ grade, subject, lessonId })), [
    { grade: 'e3', subject: 'science', lessonId: 'es3-l010' },
    { grade: '1', subject: 'math', lessonId: 'm1-l001' },
    { grade: '2', subject: 'social', lessonId: 'so2-l001' },
  ]);
  assert.deepEqual(result[1].records.map(({ kind, questionId }) => [kind, questionId]), [
    ['wrong', 'q1'],
    ['reveal', 'q2'],
    ['correct', 'q1'],
  ]);
  assert.equal(result.some((lesson) => lesson.subject === 'english'), false);
});

test('collectTodayHistoryは明示basicを含め、壊れた記録と対象外kindを飛ばす', () => {
  const key = 'classroom:practice-history:v1:/elementary/grade-1/math/lessons/em1-l001/questions.html:basic';
  const store = storage({
    [key]: JSON.stringify([
      record('correct', 'q2', 22, 10),
      { kind: 'unknown', questionId: 'q3', at: local(22, 11).toISOString() },
      { kind: 'wrong', questionId: 'q4', at: 'not-a-date' },
      null,
      record('wrong', 'q1', 22, 9),
    ]),
  });
  assert.deepEqual(collectTodayHistory(store, NOW), [{
    grade: 'e1',
    subject: 'math',
    lessonId: 'em1-l001',
    records: [record('wrong', 'q1', 22, 9), record('correct', 'q2', 22, 10)],
  }]);
  assert.deepEqual(collectTodayHistory(storage(), NOW), []);
});

test('日付をまたいだ保存は前日の計画・報告として保存しない', () => {
  const store = storage();
  const nextDay = local(23, 1);
  assert.equal(isCurrentDateKey(DATE, NOW), true);
  assert.equal(isCurrentDateKey(DATE, nextDay), false);
  // Screen opened on the 22nd, plan confirmed after midnight on the 23rd.
  assert.throws(() => saveDailyPlan(store, '1', DATE, ['math'], nextDay), RangeError);
  assert.equal(readDailyPlan(store, '1', DATE), null);
  assert.throws(
    () => saveDailyReport(store, '1', DATE, { confirmedAt: nextDay.toISOString() }, nextDay),
    RangeError);
  assert.equal(readDailyReport(store, '1', DATE), null);
  // The same actions on the current date still save normally.
  saveDailyPlan(store, '1', '2026-12-23', ['math'], nextDay);
  assert.deepEqual(readDailyPlan(store, '1', '2026-12-23').subjects, ['math']);
  const report = saveDailyReport(store, '1', '2026-12-23',
    { confirmedAt: nextDay.toISOString() }, nextDay);
  assert.equal(report.date, '2026-12-23');
});

test('lessonExamUrlは属性のない教材でも問題ページから教材URLを導く', () => {
  assert.equal(
    lessonExamUrl('https://example.test/junior-high/grade-1/science/lessons/s1-l001/questions.html', 's1-l001'),
    'https://example.test/junior-high/grade-1/science/lessons/s1-l001/s1-l001.exam');
  assert.equal(
    lessonExamUrl('https://example.test/junior-high/grade-3/japanese/lessons/j3-l001/questions', 'j3-l001'),
    'https://example.test/junior-high/grade-3/japanese/lessons/j3-l001/j3-l001.exam');
  assert.equal(
    lessonExamUrl('https://example.test/junior-high/grade-1/science/lessons/s1-l001/questions.html', 's1-l002'),
    null);
  assert.equal(lessonExamUrl('https://example.test/lessons/s1-l001/summary.html', 's1-l001'), null);
  assert.equal(lessonExamUrl('not a url', 's1-l001'), null);
  assert.equal(lessonExamUrl('https://example.test/lessons/x/questions.html', '../x'), null);
});

test('国語形式（内容ハッシュID）でも当日の全問正解で終了になる', () => {
  // Japanese lessons identify their two questions by content hash, and the
  // history records carry those IDs.
  const japaneseIds = ['sha256:aaa', 'sha256:bbb'];
  const japaneseRecords = [
    record('correct', 'sha256:aaa', 22, 10, { role: 'main' }),
    record('correct', 'sha256:bbb', 22, 10, { role: 'main' }),
  ];
  assert.deepEqual(lessonDailyStatus(japaneseRecords, japaneseIds, NOW),
    { attempted: 2, correct: 2, total: 2, remaining: 0, complete: true });
  // One correct plus a reveal is not finished.
  assert.equal(lessonDailyStatus([
    record('correct', 'sha256:aaa', 22, 10, { role: 'main' }),
    record('reveal', 'sha256:bbb', 22, 11, { role: 'main' }),
  ], japaneseIds, NOW).complete, false);
  // An unidentified record cannot stand in for one of several questions.
  const { questionId: _dropped, ...unidentified } =
    record('correct', 'sha256:bbb', 22, 10, { role: 'main' });
  assert.deepEqual(lessonDailyStatus(
    [record('correct', 'sha256:aaa', 22, 10, { role: 'main' }), unidentified],
    japaneseIds, NOW),
    { attempted: 1, correct: 1, total: 2, remaining: 1, complete: false });
});

test('理科形式（1ページ1問・questionIdなし履歴）でも当日の正解で終了になる', () => {
  // Real science history, as saved by the existing loader for
  // /junior-high/grade-1/science/lessons/s1-l001/questions.html: the lesson
  // URL is the identifier and the record itself has no questionId.
  const scienceRecord = (kind, day = 22, hour = 10) => ({
    kind,
    part: 'p0',
    answer: '観察した日時・場所・天気もあわせて記録する',
    score: kind === 'correct' ? 1 : 0,
    maximum: 1,
    choiceIndex: 0,
    at: local(day, hour).toISOString(),
  });
  // The exam holds exactly one question, whose content-hash ID is known to
  // the home page but never appears in the history.
  const scienceIds = ['sha256:ccc'];
  assert.deepEqual(lessonDailyStatus([scienceRecord('correct')], scienceIds, NOW),
    { attempted: 1, correct: 1, total: 1, remaining: 0, complete: true });
  assert.equal(lessonDailyStatus([scienceRecord('correct', 21)], scienceIds, NOW).complete, false);
  assert.equal(lessonDailyStatus([scienceRecord('wrong')], scienceIds, NOW).complete, false);
  // B方式 still applies to URL-only records.
  assert.equal(lessonDailyStatus(
    [scienceRecord('wrong', 22, 9), scienceRecord('correct', 22, 10)], scienceIds, NOW).complete, true);
  assert.equal(lessonDailyStatus(
    [scienceRecord('correct', 22, 9), scienceRecord('wrong', 22, 10)], scienceIds, NOW).complete, false);
  assert.equal(lessonDailyStatus(
    [scienceRecord('correct', 22, 9),
     { kind: 'reveal', part: 'p0', at: local(22, 10).toISOString() }],
    scienceIds, NOW).complete, true);
  // A supplement record without an ID does not finish the lesson.
  assert.equal(lessonDailyStatus(
    [{ ...scienceRecord('correct'), role: 'supplement' }], scienceIds, NOW).complete, false);
  // Records that do carry the sole question's ID keep working.
  assert.equal(lessonDailyStatus(
    [record('correct', 'sha256:ccc', 22, 10, { role: 'main' })], scienceIds, NOW).complete, true);
});
