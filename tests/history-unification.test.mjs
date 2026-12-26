import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mainQuestionSet, examQuestions, questionIds, isRecognizedCorrect }
  from "../assets/numbas/question-progress.js";
import { normalizeHistory, lessonHistoryContext, selectNormalizedHistory }
  from "../assets/numbas/history-normalize.js";
import { lessonDailyStatus } from "../assets/daily-study.js";
import { scanHistoryFormats } from "../scripts/check-history-formats.mjs";

async function readExam(relative) {
  const text = await readFile(new URL("../" + relative, import.meta.url), "utf8");
  return JSON.parse(text.replace(/^\s*\/\/[^\n]*\r?\n/, ""));
}

const local = (day, hour = 10) => new Date(2026, 11, day, hour).toISOString();
const NOW = new Date(2026, 11, 23, 15);

test("国語・理科・中3数学の教材から固定IDの主問題セットが取れる", async () => {
  const japanese = mainQuestionSet(await readExam(
    "junior-high/grade-1/japanese/lessons/j1-l001/j1-l001.exam"));
  assert.deepEqual(japanese.ids, ["j1-l001-M1", "j1-l001-M2"]);
  const science = mainQuestionSet(await readExam(
    "junior-high/grade-1/science/lessons/s1-l001/s1-l001.exam"));
  assert.deepEqual(science.ids, ["s1-l001-M1"]);
  const math3 = mainQuestionSet(await readExam(
    "junior-high/grade-3/math/lessons/m3-l060/m3-l060.exam"));
  assert.deepEqual(math3.ids, ["m3-l060-M1", "m3-l060-M2", "m3-l060-M3"]);
  const advance = mainQuestionSet(await readExam(
    "elementary/grade-4/math/lessons/em4-a007/em4-a007.exam"));
  assert.deepEqual(advance.ids, ["em4-a007-M1", "em4-a007-M2", "em4-a007-M3"]);
});

test("固定IDを付けても国語の旧ハッシュは変わらず、旧記録が新記録と混ざって判定できる", async () => {
  const exam = await readExam("junior-high/grade-1/japanese/lessons/j1-l001/j1-l001.exam");
  // The exact hashes the pre-unification recorder wrote.
  const hashIds = await questionIds(examQuestions(exam));
  assert.deepEqual(hashIds, [
    "sha256:7950e10c9546ccd4542b83b00e7ca569e0c634b21c1618b32a03a57e78927d44",
    "sha256:d80904792ca727e296ca835c40b9bcfc96b1bb09a3c4ab01271f6aec9bd12cb2",
  ]);
  const set = mainQuestionSet(exam);
  const context = await lessonHistoryContext(exam, set);
  const records = [
    // Hash-era correct for M1, then a v2 wrong, then a v2 correct.
    { kind: "correct", part: "p0", answer: "a", score: 1, maximum: 1,
      questionId: hashIds[0], at: local(23, 9) },
    { v: 2, kind: "wrong", part: "p0", answer: "b", score: 0, maximum: 1,
      lessonId: "j1-l001", questionId: "j1-l001-M1", parentId: null,
      role: "main", level: "basic", at: local(23, 10) },
    { v: 2, kind: "correct", part: "p0", answer: "c", score: 1, maximum: 1,
      lessonId: "j1-l001", questionId: "j1-l001-M2", parentId: null,
      role: "main", level: "basic", at: local(23, 11) },
  ];
  const judged = selectNormalizedHistory(
    normalizeHistory(records, { ...context, level: "basic" }));
  // M1 latest is wrong, so the lesson is not finished today.
  assert.equal(lessonDailyStatus(judged, set.ids, NOW).complete, false);
  assert.equal(lessonDailyStatus(judged, set.ids, NOW).correct, 1);
  // Without the v2 wrong, the hash-era correct finishes M1.
  const earlier = selectNormalizedHistory(normalizeHistory(
    [records[0], records[2]], { ...context, level: "basic" }));
  assert.equal(lessonDailyStatus(earlier, set.ids, NOW).complete, true);
});

test("理科のURL時代の記録とv2記録が同じM1として認定・日次判定される", async () => {
  const exam = await readExam("junior-high/grade-1/science/lessons/s1-l001/s1-l001.exam");
  const set = mainQuestionSet(exam);
  const context = await lessonHistoryContext(exam, set);
  const records = [
    { kind: "correct", part: "p0", answer: "観察した日時・場所・天気もあわせて記録する",
      score: 1, maximum: 1, choiceIndex: 0, at: local(22, 10) },
  ];
  const judged = selectNormalizedHistory(
    normalizeHistory(records, { ...context, level: "basic" }));
  assert.equal(judged[0].questionId, "s1-l001-M1");
  assert.equal(isRecognizedCorrect(judged, "s1-l001-M1",
    new Date(2026, 11, 20).getTime()), true);
  const today = selectNormalizedHistory(normalizeHistory([
    { v: 2, kind: "correct", part: "p0", answer: "x", score: 1, maximum: 1,
      lessonId: "s1-l001", questionId: "s1-l001-M1", parentId: null,
      role: "main", level: "basic", at: local(23, 10) },
  ], { ...context, level: "basic" }));
  assert.equal(lessonDailyStatus(today, set.ids, NOW).complete, true);
});

test("公開授業すべてが固定ID形式で一覧属性と一致する", async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  // Discover the actual lesson pages independently of the published links.
  // Comparing paths catches skipped pages even if another link is duplicated.
  const pages = [];
  for (const school of ["elementary", "junior-high"]) {
    const files = await readdir(path.join(root, school), { recursive: true });
    const found = files.filter(file =>
      /^grade-\d+\/[^/]+\/lessons\/[^/]+\/questions\.html$/.test(file.split(path.sep).join("/")));
    assert.ok(found.length > 0, `No lesson pages found for ${school}`);
    pages.push(...found.map(file => path.join(school, file)));
  }

  const { lessons, summary, inconsistencies } = await scanHistoryFormats(root);
  assert.deepEqual(inconsistencies, []);
  const published = lessons.map(({ list, questionsTarget }) =>
    path.join(path.dirname(list), questionsTarget));
  assert.equal(new Set(published).size, published.length, "Duplicate published lesson links");
  assert.deepEqual(published.sort(), pages.sort());
  assert.equal(summary.total, pages.length);
  assert.deepEqual(summary.byFormat, { fixed: pages.length, hash: 0, url: 0, unknown: 0 });
});
