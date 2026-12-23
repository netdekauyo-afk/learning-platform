// Check that the three places declaring a lesson's history format agree:
//   1. the lesson list item (data-main-question-set / data-progress-exam)
//   2. the questions page host (data-sequence-source / data-exam-source)
//   3. the .exam itself (authored fixed IDs in parts[0].customName)
//
// Since the history unification every published lesson authors fixed IDs
// and its list item declares data-main-question-set. Japanese rows also keep
// data-progress-exam for the ◯/◎ display; it must point at the same exam.
// A disagreement means some reader judges history in a format the records
// were never written in.
//
// Usage: node scripts/check-history-formats.mjs [--json] [--list]
// Exit code is 1 while any inconsistency remains, 0 when all agree.

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIXED_ID_PATTERN = /^(.+)-M([1-9]\d*)(?:-S([1-9]\d*))?$/;

function parseAttrs(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[match[1]] = match[2];
  return attrs;
}

function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map((m) => parseAttrs(m[0]));
}

async function subjectIndexes(root) {
  const indexes = [];
  for (const school of ["elementary", "junior-high"]) {
    const schoolDir = path.join(root, school);
    let grades = [];
    try {
      grades = await readdir(schoolDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const grade of grades) {
      if (!grade.isDirectory() || !/^grade-\d+$/.test(grade.name)) continue;
      const gradeDir = path.join(schoolDir, grade.name);
      for (const subject of await readdir(gradeDir, { withFileTypes: true })) {
        if (!subject.isDirectory()) continue;
        indexes.push(path.join(gradeDir, subject.name, "index.html"));
      }
    }
  }
  return indexes.sort();
}

function examQuestions(exam) {
  return (exam?.question_groups || []).flatMap((group) => group.questions || []);
}

// Classify an exam by how its records get identified today.
export function classifyExam(exam, lessonId) {
  const questions = examQuestions(exam);
  const ids = questions.map((question) => question?.parts?.[0]?.customName);
  const fixed = ids.map((id) => {
    if (typeof id !== "string") return false;
    const match = FIXED_ID_PATTERN.exec(id);
    return Boolean(match && match[1] === lessonId && !match[3]);
  });
  return {
    questionCount: questions.length,
    partsModes: [...new Set(questions.map((q) => q?.partsMode || ""))],
    fixedCount: fixed.filter(Boolean).length,
    allFixed: questions.length > 0 && fixed.every(Boolean),
    anyFixed: fixed.some(Boolean),
    ids,
  };
}

async function readExam(file) {
  const text = await readFile(file, "utf8");
  return JSON.parse(text.replace(/^\s*\/\/[^\n]*\r?\n/, ""));
}

export async function scanHistoryFormats(root) {
  const lessons = [];
  const inconsistencies = [];
  const add = (lesson, kind, detail) =>
    inconsistencies.push({ lessonId: lesson.lessonId, list: lesson.list, kind, detail });

  for (const indexFile of await subjectIndexes(root)) {
    let html;
    try {
      html = await readFile(indexFile, "utf8");
    } catch {
      continue;
    }
    const listDir = path.dirname(indexFile);
    const items = new Map();
    for (const attrs of tags(html, "li")) {
      // Advance lessons carry id/data-advance-id instead of data-lesson-id.
      const id = attrs["data-lesson-id"] || attrs["data-advance-id"] || attrs.id;
      if (id) items.set(id, attrs);
    }
    for (const attrs of tags(html, "a")) {
      if (attrs["data-kind"] !== "questions" || attrs["data-published"] !== "true") continue;
      const lessonId = attrs["data-lesson-id"] ||
        attrs["data-target"]?.match(/lessons\/([^/]+)\/questions\.html$/)?.[1];
      const item = items.get(lessonId) || {};
      const lesson = {
        lessonId,
        list: path.relative(root, indexFile),
        listMain: item["data-main-question-set"] || null,
        listProgress: item["data-progress-exam"] || null,
        questionsTarget: attrs["data-target"] || null,
      };
      lessons.push(lesson);

      if (!lesson.questionsTarget) {
        add(lesson, "missing-questions-target", "published questions link has no data-target");
        continue;
      }
      const questionsFile = path.join(listDir, lesson.questionsTarget);
      let questionsHtml;
      try {
        questionsHtml = await readFile(questionsFile, "utf8");
      } catch {
        add(lesson, "missing-questions-page", lesson.questionsTarget);
        continue;
      }
      const sequenceSource = questionsHtml.match(/data-sequence-source="([^"]+)"/)?.[1] || null;
      const examSource = questionsHtml.match(/data-exam-source="([^"]+)"/)?.[1] || null;
      lesson.pageSource = sequenceSource || examSource;
      lesson.pageKind = sequenceSource ? "sequence" : examSource ? "single" : null;
      if (!lesson.pageSource) {
        add(lesson, "missing-exam-source", "questions page has no data-sequence-source/data-exam-source");
        continue;
      }
      const examFile = path.resolve(path.dirname(questionsFile),
        lesson.pageSource.split("?")[0]);
      let exam;
      try {
        exam = await readExam(examFile);
      } catch (error) {
        add(lesson, "unreadable-exam", `${path.relative(root, examFile)}: ${error.message}`);
        continue;
      }
      const examLessonId = String(exam.name || "").trim().split(/\s+/)[0];
      const info = classifyExam(exam, lessonId);
      lesson.exam = path.relative(root, examFile);
      lesson.questionCount = info.questionCount;
      lesson.partsModes = info.partsModes;
      lesson.format = info.allFixed ? "fixed"
        : lesson.pageKind === "single" ? "url" : "hash";

      if (examLessonId !== lessonId) {
        add(lesson, "exam-lesson-id-mismatch",
          `exam name starts with "${examLessonId}", list lesson is "${lessonId}"`);
      }
      if (info.anyFixed && !info.allFixed) {
        add(lesson, "partial-fixed-ids",
          `${info.fixedCount}/${info.questionCount} questions carry a fixed ID`);
      }
      // The list attribute is what list ○ marks and daily judgement read;
      // it must declare the same format the exam actually records in.
      if (info.allFixed && !lesson.listMain) {
        add(lesson, "fixed-exam-without-list-attribute",
          "exam records fixed IDs but the list item has no data-main-question-set");
      }
      if (!info.allFixed && lesson.listMain) {
        add(lesson, "list-main-attribute-without-fixed-exam",
          "list item declares data-main-question-set but the exam has no fixed IDs");
      }
      if (!info.allFixed) {
        add(lesson, "non-fixed-exam",
          "published lesson does not author fixed IDs for every question");
      }
      if (lesson.listProgress && !lesson.listMain) {
        add(lesson, "progress-attribute-without-main-attribute",
          "list item declares data-progress-exam but no data-main-question-set");
      }
      for (const declared of [lesson.listMain, lesson.listProgress]) {
        if (!declared) continue;
        const declaredFile = path.resolve(listDir, declared.split("?")[0]);
        if (declaredFile !== examFile) {
          add(lesson, "list-exam-mismatch",
            `list points at ${path.relative(root, declaredFile)}, questions page at ${lesson.exam}`);
        }
      }
      if (lesson.pageKind === "single" && info.questionCount !== 1) {
        add(lesson, "single-page-multi-question",
          `URL-identified page serves ${info.questionCount} questions`);
      }
    }
  }

  const byFormat = { fixed: 0, hash: 0, url: 0, unknown: 0 };
  const questionsByFormat = { fixed: 0, hash: 0, url: 0, unknown: 0 };
  for (const lesson of lessons) {
    const format = lesson.format || "unknown";
    byFormat[format] += 1;
    questionsByFormat[format] += lesson.questionCount || 0;
  }
  const byKind = {};
  for (const item of inconsistencies) byKind[item.kind] = (byKind[item.kind] || 0) + 1;
  return {
    lessons,
    inconsistencies,
    summary: { total: lessons.length, byFormat, questionsByFormat, byKind },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { lessons, inconsistencies, summary } = await scanHistoryFormats(root);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ summary, inconsistencies }, null, 2));
  } else {
    console.log(`published lessons: ${summary.total}`);
    for (const format of ["fixed", "hash", "url", "unknown"]) {
      console.log(`  ${format}: ${summary.byFormat[format]} lessons, ` +
        `${summary.questionsByFormat[format]} questions`);
    }
    console.log(`inconsistencies: ${inconsistencies.length}`);
    for (const [kind, count] of Object.entries(summary.byKind)) {
      console.log(`  ${kind}: ${count}`);
    }
    if (process.argv.includes("--list")) {
      for (const item of inconsistencies) {
        console.log(`${item.kind}\t${item.lessonId}\t${item.list}\t${item.detail}`);
      }
    } else if (inconsistencies.length) {
      console.log("run with --list for every inconsistency, --json for machine output");
    }
    void lessons;
  }
  process.exitCode = inconsistencies.length ? 1 : 0;
}
