import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanHistoryFormats, classifyExam } from "../scripts/check-history-formats.mjs";

const exam = (name, ids) => "// Numbas version: test\n" + JSON.stringify({
  name,
  question_groups: [{ questions: ids.map((customName) => ({
    partsMode: customName ? "explore" : "all",
    parts: [{ customName, useCustomName: Boolean(customName) }],
  })) }],
});

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "history-formats-"));
  const subject = path.join(root, "elementary/grade-3/math");
  const lessons = {
    // Fixed-ID exam, list attribute present: consistent.
    "em3-l001": { list: 'data-main-question-set="lessons/em3-l001/em3-l001.exam"',
      page: 'data-sequence-source="./em3-l001.exam"', exam: exam("em3-l001 題", ["em3-l001-M1"]) },
    // Fixed-ID exam without the list attribute (the grade-3 math defect).
    "em3-l002": { list: "",
      page: 'data-sequence-source="./em3-l002.exam"', exam: exam("em3-l002 題", ["em3-l002-M1", "em3-l002-M2"]) },
    // Hash format declared with data-progress-exam: consistent.
    "em3-l003": { list: 'data-progress-exam="lessons/em3-l003/em3-l003.exam"',
      page: 'data-sequence-source="./em3-l003.exam"', exam: exam("em3-l003 題", ["", ""]) },
    // URL-identified one-question page: consistent.
    "em3-l004": { list: "",
      page: 'data-exam-source="./em3-l004.exam"', exam: exam("em3-l004 題", [""]) },
  };
  const items = [];
  for (const [lessonId, spec] of Object.entries(lessons)) {
    const dir = path.join(subject, "lessons", lessonId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, lessonId + ".exam"), spec.exam);
    await writeFile(path.join(dir, "questions.html"),
      `<div ${spec.page}></div>`);
    items.push(`<li class="lesson-item" data-lesson-id="${lessonId}" ${spec.list}>` +
      `<a data-lesson-id="${lessonId}" data-kind="questions" ` +
      `data-target="lessons/${lessonId}/questions.html" data-published="true">問題</a></li>`);
  }
  await writeFile(path.join(subject, "index.html"), items.join("\n"));
  return root;
}

test("検査スクリプトは3形式を数え、一覧属性の欠落を検出する", async () => {
  const { summary, inconsistencies } = await scanHistoryFormats(await fixture());
  assert.equal(summary.total, 4);
  assert.deepEqual(summary.byFormat, { fixed: 2, hash: 1, url: 1, unknown: 0 });
  assert.deepEqual(summary.questionsByFormat, { fixed: 3, hash: 2, url: 1, unknown: 0 });
  assert.equal(inconsistencies.length, 1);
  assert.equal(inconsistencies[0].kind, "fixed-exam-without-list-attribute");
  assert.equal(inconsistencies[0].lessonId, "em3-l002");
});

test("classifyExamは部分的な固定IDを検出する", () => {
  const parsed = JSON.parse(exam("m1-l001 題", ["m1-l001-M1", ""]).split("\n")[1]);
  const info = classifyExam(parsed, "m1-l001");
  assert.equal(info.allFixed, false);
  assert.equal(info.anyFixed, true);
  assert.equal(info.fixedCount, 1);
});
