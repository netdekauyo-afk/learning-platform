import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  parseHistoryStorageKey,
  fixedIdsForQuestions,
  examQuestionsOf,
  contentQuestionId,
  buildHashToFixedMap,
  normalizeHistory,
  normalizeHistorySources,
  selectNormalizedHistory,
} from "../assets/numbas/history-normalize.js";
import { questionIds, recognitionState, latestGradedKind } from "../assets/numbas/question-progress.js";
import { lessonDailyStatus } from "../assets/daily-study.js";

async function readExam(relative) {
  const text = await readFile(new URL("../" + relative, import.meta.url), "utf8");
  return JSON.parse(text.replace(/^\s*\/\/[^\n]*\r?\n/, ""));
}

const local = (day, hour = 10) => new Date(2026, 11, day, hour).toISOString();
const NOW = new Date(2026, 11, 22, 15);

test("保存キーの難易度・補助・拡張子なしを読み取る", () => {
  assert.deepEqual(
    parseHistoryStorageKey("classroom:practice-history:v1:/junior-high/grade-1/science/lessons/s1-l001/questions.html"),
    { pathname: "/junior-high/grade-1/science/lessons/s1-l001/questions.html",
      lessonId: "s1-l001", level: "basic", support: false, extra: [] });
  const support = parseHistoryStorageKey(
    "classroom:practice-history:v1:/x/lessons/m1-l001/questions:standard:support");
  assert.equal(support.level, "standard");
  assert.equal(support.support, true);
  assert.equal(support.lessonId, "m1-l001");
  assert.equal(parseHistoryStorageKey("classroom:daily-plan:v1:1:2026-12-22"), null);
});

test("数学の固定ID記録はそのまま新形式になる", async () => {
  const exam = await readExam("junior-high/grade-1/math/lessons/m1-l001/m1-l001.exam");
  const mainIds = fixedIdsForQuestions(examQuestionsOf(exam), "m1-l001");
  assert.deepEqual(mainIds, ["m1-l001-M1", "m1-l001-M2", "m1-l001-M3"]);
  const records = mainIds.map((questionId, index) => ({
    kind: "correct", part: "p0", answer: "答え", score: 1, maximum: 1,
    lessonId: "m1-l001", questionId, parentId: null, role: "main", route: "main",
    at: local(22, 9 + index),
  }));
  const normalized = normalizeHistory(records, { lessonId: "m1-l001", mainIds });
  assert.ok(normalized.every((r) => r.v === 2 && r.identified && r.known &&
    r.role === "main" && r.level === "basic" && r.sourceFormat === "fixed"));
  // Judgement matches the current reader on the same records.
  assert.deepEqual(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW),
    lessonDailyStatus(records, mainIds, NOW));
  assert.equal(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW).complete, true);
});

test("国語のハッシュID記録は固定IDに読み替わり、旧ハッシュも経由する", async () => {
  const exam = await readExam("junior-high/grade-1/japanese/lessons/j1-l001/j1-l001.exam");
  const questions = examQuestionsOf(exam);
  const mainIds = fixedIdsForQuestions(questions, "j1-l001");
  assert.deepEqual(mainIds, ["j1-l001-M1", "j1-l001-M2"]);
  const hashToFixed = await buildHashToFixedMap(questions, mainIds);
  // Every ID the current recorder writes resolves through the map. (The
  // recorder writes the legacy-remapped hash, not always the raw content
  // hash, so the map carries both spellings.)
  const currentIds = await questionIds(questions.map((question) => ({ question })));
  assert.deepEqual(currentIds.map((id) => hashToFixed.get(id)), mainIds);
  assert.equal(hashToFixed.get(await contentQuestionId(questions[0])), "j1-l001-M1");

  const oldHash = "sha256:" + "0".repeat(64);
  const records = [
    { kind: "wrong", part: "p0", answer: "x", score: 0, maximum: 1,
      questionId: oldHash, at: local(22, 9) },
    { kind: "correct", part: "p0", answer: "y", score: 1, maximum: 1,
      questionId: currentIds[0], at: local(22, 10) },
    { kind: "correct", part: "p0", answer: "z", score: 1, maximum: 1,
      questionId: currentIds[1], at: local(22, 11) },
  ];
  const normalized = normalizeHistory(records, {
    lessonId: "j1-l001", mainIds, hashToFixed,
    legacyQuestionIds: { [oldHash]: currentIds[0] },
  });
  assert.deepEqual(normalized.map((r) => r.questionId),
    ["j1-l001-M1", "j1-l001-M1", "j1-l001-M2"]);
  assert.ok(normalized.every((r) => r.identified && r.sourceFormat === "hash"));
  // Same completion judgement as the current hash-ID reader.
  assert.equal(lessonDailyStatus(records, currentIds, NOW).complete, true);
  assert.equal(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW).complete, true);
});

test("対応表にない旧ハッシュ記録は判定に数えず、履歴には残る", async () => {
  const exam = await readExam("junior-high/grade-1/japanese/lessons/j1-l001/j1-l001.exam");
  const questions = examQuestionsOf(exam);
  const mainIds = fixedIdsForQuestions(questions, "j1-l001");
  const hashToFixed = await buildHashToFixedMap(questions, mainIds);
  const editedHash = "sha256:" + "f".repeat(64);
  const records = [
    { kind: "correct", part: "p0", answer: "旧問題の答え", score: 1, maximum: 1,
      questionId: editedHash, at: local(22, 9) },
  ];
  const normalized = normalizeHistory(records, { lessonId: "j1-l001", mainIds, hashToFixed });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].identified, false);
  assert.equal(normalized[0].questionId, null);
  assert.equal(normalized[0].sourceQuestionId, editedHash);
  assert.equal(selectNormalizedHistory(normalized).length, 0);
  assert.equal(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW).complete, false);
});

test("理科のIDなし記録は1問授業のM1として読める", async () => {
  const exam = await readExam("junior-high/grade-1/science/lessons/s1-l001/s1-l001.exam");
  const mainIds = fixedIdsForQuestions(examQuestionsOf(exam), "s1-l001");
  assert.deepEqual(mainIds, ["s1-l001-M1"]);
  // The exact record shape the current recorder saves for science.
  const records = [{
    kind: "correct", part: "p0",
    answer: "観察した日時・場所・天気もあわせて記録する",
    score: 1, maximum: 1, choiceIndex: 0, at: local(22, 10),
  }];
  const normalized = normalizeHistory(records, { lessonId: "s1-l001", mainIds });
  assert.equal(normalized[0].questionId, "s1-l001-M1");
  assert.equal(normalized[0].sourceFormat, "url");
  assert.equal(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW).complete, true);
  // With several main questions an unidentified record is never attributed.
  const spread = normalizeHistory(records, { lessonId: "m1-l001", mainIds: ["m1-l001-M1", "m1-l001-M2"] });
  assert.equal(spread[0].identified, false);
});

test("補助問題と別レベルは主問題の判定に混ざらない", () => {
  const mainIds = ["m1-l001-M1"];
  const key = "classroom:practice-history:v1:/junior-high/grade-1/math/lessons/m1-l001/questions.html";
  const normalized = normalizeHistorySources([
    { key, records: [
      { kind: "wrong", part: "p0", answer: "x", score: 0, maximum: 1,
        lessonId: "m1-l001", questionId: "m1-l001-M1", role: "main", at: local(22, 9) },
    ] },
    { key: key + ":support", records: [
      { kind: "correct", part: "p1", answer: "y", score: 1, maximum: 1,
        lessonId: "m1-l001", questionId: "m1-l001-M1-S1", parentId: "m1-l001-M1",
        role: "supplement", at: local(22, 10) },
    ] },
    { key: key + ":standard", records: [
      { kind: "correct", part: "p0", answer: "z", score: 1, maximum: 1,
        lessonId: "m1-l001", questionId: "m1-l001-M1", role: "main", at: local(22, 11) },
    ] },
  ], { lessonId: "m1-l001", mainIds });
  const basic = selectNormalizedHistory(normalized);
  assert.equal(basic.length, 1);
  assert.equal(latestGradedKind(basic, "m1-l001-M1"), "wrong");
  assert.equal(lessonDailyStatus(basic, mainIds, NOW).complete, false);
  const supplement = normalized.find((r) => r.role === "supplement");
  assert.equal(supplement.parentId, "m1-l001-M1");
  assert.equal(selectNormalizedHistory(normalized, { level: "standard" }).length, 1);
});

test("誤答・答え確認・正解の順序判定が維持される", () => {
  const mainIds = ["s1-l001-M1"];
  const sequence = (kinds) => normalizeHistory(
    kinds.map((kind, index) => ({ kind, part: "p0", answer: "a", score: kind === "correct" ? 1 : 0,
      maximum: 1, at: local(22, 9 + index) })),
    { lessonId: "s1-l001", mainIds });
  const complete = (records) =>
    lessonDailyStatus(selectNormalizedHistory(records), mainIds, NOW).complete;
  assert.equal(complete(sequence(["wrong", "reveal", "correct"])), true);
  assert.equal(complete(sequence(["correct", "wrong"])), false);
  assert.equal(complete(sequence(["correct", "reveal"])), true);
  assert.equal(complete(sequence(["reveal"])), false);
  // Recognition (24h rule) agrees between raw URL records and normalized ones.
  const startedAt = new Date(2026, 11, 20).getTime();
  const raw = [
    { kind: "wrong", at: local(21, 9) },
    { kind: "correct", at: local(22, 10) },
  ];
  const normalized = selectNormalizedHistory(normalizeHistory(raw, { lessonId: "s1-l001", mainIds }));
  assert.deepEqual(recognitionState(normalized, "s1-l001-M1", startedAt),
    recognitionState(raw, null, startedAt));
});

test("拡張子なしキーと.htmlキーを時刻順にマージし、重複も消さない", () => {
  const base = "classroom:practice-history:v1:/junior-high/grade-1/science/lessons/s1-l001/questions";
  const record = (kind, hour) => ({ kind, part: "p0", answer: "a", score: 1, maximum: 1, at: local(22, hour) });
  const normalized = normalizeHistorySources([
    { key: base + ".html", records: [record("correct", 10), record("correct", 10)] },
    { key: base, records: [record("wrong", 9)] },
  ], { lessonId: "s1-l001", mainIds: ["s1-l001-M1"] });
  assert.deepEqual(normalized.map((r) => r.kind), ["wrong", "correct", "correct"]);
  assert.ok(normalized.every((r) => r.questionId === "s1-l001-M1"));
});

test("移動前IDと新形式v2記録を読み替える", () => {
  const normalized = normalizeHistory([
    { kind: "correct", part: "p0", answer: "a", score: 1, maximum: 1,
      questionId: "m1-c004-M12", role: "main", at: local(22, 9) },
    { v: 2, kind: "correct", part: "p0", answer: "b", score: 1, maximum: 1,
      lessonId: "s1-l001", questionId: "s1-l001-M1", role: "main", parentId: null,
      level: "basic", at: local(22, 10) },
  ], { lessonId: "m1-l100", mainIds: ["m1-l100-M1"],
       historyFrom: { "m1-c004-M12": "m1-l100-M1" } });
  assert.equal(normalized[0].questionId, "m1-l100-M1");
  assert.equal(normalized[0].known, true);
  assert.equal(normalized[1].sourceFormat, "v2");
  assert.equal(normalized[1].questionId, "s1-l001-M1");
});

test("小3算数の固定ID記録は一覧属性が無くても正規化では読める", async () => {
  const exam = await readExam("elementary/grade-3/math/lessons/em3-l001/em3-l001.exam");
  const mainIds = fixedIdsForQuestions(examQuestionsOf(exam), "em3-l001");
  assert.deepEqual(mainIds, ["em3-l001-M1", "em3-l001-M2", "em3-l001-M3"]);
  const records = mainIds.map((questionId) => ({
    kind: "correct", part: "p0", answer: "a", score: 1, maximum: 1,
    lessonId: "em3-l001", questionId, role: "main", at: local(22, 10),
  }));
  const normalized = normalizeHistory(records, { lessonId: "em3-l001", mainIds });
  assert.equal(lessonDailyStatus(selectNormalizedHistory(normalized), mainIds, NOW).complete, true);
});
