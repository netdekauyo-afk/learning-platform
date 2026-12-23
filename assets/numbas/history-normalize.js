// Normalization layer for Classroom practice history.
//
// Three record shapes exist in storage today:
//   A. fixed ID   - record.questionId is "<lessonId>-M<n>" (math, social, ...)
//   B. hash ID    - record.questionId is "sha256:<hex>" (junior-high Japanese)
//   C. URL only   - no questionId at all; the storage key's lesson URL is the
//                   identifier (one-question science lessons, ...)
//
// This module converts any of them, read-only, into the unified v2 shape:
//   { v: 2, kind, lessonId, questionId, role, parentId, level, ... }
// Stored records are never rewritten or deleted; callers judge progress from
// the normalized view. A hash record that matches no current question (the
// question was edited after it was answered) stays unidentified: it is kept
// for history display but must not count toward recognition or daily
// completion, exactly as today.

import { legacyQuestionIds as defaultLegacyQuestionIds } from "./legacy-question-ids.js";

const RECORD_KINDS = new Set(["correct", "wrong", "reveal"]);
const LEVELS = new Set(["basic", "standard", "advanced"]);
const FIXED_ID_PATTERN = /^(.+)-M([1-9]\d*)(?:-S([1-9]\d*))?$/;
const HISTORY_PREFIX = "classroom:practice-history:v1:";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function toMap(value) {
  if (!value) return new Map();
  if (value instanceof Map) return value;
  return new Map(Object.entries(value));
}

// Parse a practice-history storage key. Suffixes after the questions path
// carry the difficulty level and/or the supplement marker, e.g.
//   .../questions.html
//   .../questions.html:standard
//   .../questions.html:support
//   .../questions:advanced:support   (extensionless legacy key)
export function parseHistoryStorageKey(key) {
  if (typeof key !== "string" || !key.startsWith(HISTORY_PREFIX)) return null;
  const rest = key.slice(HISTORY_PREFIX.length);
  const match = /^(.+?\/questions(?:\.html)?)((?::[^/:]+)*)$/.exec(rest);
  if (!match) return null;
  const pathname = match[1];
  const suffixes = match[2] ? match[2].slice(1).split(":") : [];
  let level = "basic";
  let support = false;
  const extra = [];
  for (const suffix of suffixes) {
    if (LEVELS.has(suffix)) level = suffix;
    else if (suffix === "support") support = true;
    else extra.push(suffix);
  }
  const lessonMatch = /\/lessons\/([^/]+)\/questions(?:\.html)?$/.exec(pathname);
  return {
    pathname,
    lessonId: lessonMatch ? lessonMatch[1] : null,
    level,
    support,
    extra,
  };
}

// The fixed IDs a lesson's questions have now, or will have once IDs are
// authored: an existing authored customName wins, otherwise the slot number
// gives "<lessonId>-M<n>" (Japanese 問題1/漢字 -> M1/M2, science -> M1).
export function fixedIdsForQuestions(questions, lessonId) {
  return questions.map((question, index) => {
    const authored = question?.parts?.[0]?.customName;
    if (typeof authored === "string") {
      const match = FIXED_ID_PATTERN.exec(authored);
      if (match && match[1] === lessonId && !match[3]) return authored;
    }
    return `${lessonId}-M${index + 1}`;
  });
}

export function examQuestionsOf(exam) {
  return (exam?.question_groups || []).flatMap((group) => group.questions || []);
}

// Same content identity questionIds() in question-progress.js computes,
// without the legacy remap: the raw hash of the question object. The
// authored fixed ID added by the history unification is not content: hash-era
// records were written before parts[0].customName carried it, so strip it
// (back to the pre-unification "" / false) or old Japanese records would
// stop matching the questions they belong to.
export function questionContentForHash(question) {
  const part = question?.parts?.[0];
  if (!part || typeof part.customName !== "string" ||
      !FIXED_ID_PATTERN.test(part.customName)) return question;
  return { ...question, parts: [{ ...part, customName: "", useCustomName: false },
    ...question.parts.slice(1)] };
}

export async function contentQuestionId(question) {
  const bytes = new TextEncoder().encode(JSON.stringify(questionContentForHash(question)));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
}

// Map each current question's hash ID to its fixed ID, so hash-era records
// resolve to the same question as fixed-ID records. The recorder writes
// legacyQuestionIds[rawHash] ?? rawHash, so both spellings are keys.
export async function buildHashToFixedMap(questions, fixedIds,
  legacyQuestionIds = defaultLegacyQuestionIds) {
  const legacy = toMap(legacyQuestionIds);
  const map = new Map();
  await Promise.all(questions.map(async (question, index) => {
    if (!fixedIds[index]) return;
    const raw = await contentQuestionId(question);
    map.set(raw, fixedIds[index]);
    const recorded = legacy.get(raw);
    if (recorded) map.set(recorded, fixedIds[index]);
  }));
  return map;
}

// Everything a reader needs to normalize one lesson's records: its fixed
// main IDs, the hash-era spelling of each question, and moved-question IDs.
// `set` is a mainQuestionSet() result when the caller already has one.
export async function lessonHistoryContext(exam, set = null) {
  const questions = examQuestionsOf(exam);
  const lessonId = set?.lessonId ||
    String(exam?.name || "").trim().split(/\s+/)[0] || null;
  const mainIds = set?.ids || fixedIdsForQuestions(questions, lessonId);
  const historyFrom = {};
  for (const [index, question] of questions.entries()) {
    const tag = (question.tags || []).find((value) =>
      typeof value === "string" && value.startsWith("classroom:history-from:"));
    const former = tag?.slice("classroom:history-from:".length);
    if (former && former !== "legacy-basic" && mainIds[index]) {
      historyFrom[former] = mainIds[index];
    }
  }
  return {
    lessonId,
    mainIds,
    hashToFixed: await buildHashToFixedMap(questions, mainIds),
    historyFrom,
  };
}

function resolveHash(hash, hashToFixed, legacyQuestionIds) {
  // legacyQuestionIds maps an older hash to the current hash of the same
  // question; follow the chain (bounded, cycle-safe) before giving up.
  let current = hash;
  const seen = new Set();
  for (let hop = 0; hop < 8 && current && !seen.has(current); hop += 1) {
    if (hashToFixed.has(current)) return hashToFixed.get(current);
    seen.add(current);
    current = legacyQuestionIds.get(current);
  }
  return null;
}

// context: {
//   lessonId,                 // lesson the records belong to
//   mainIds,                  // fixed main-question IDs of the lesson
//   hashToFixed,              // Map/object: hash ID -> fixed ID
//   legacyQuestionIds,        // Map/object: old hash -> current hash
//   historyFrom,              // Map/object: former fixed ID -> current fixed ID
//   level, support,           // from the storage key the records came from
// }
export function normalizeHistoryRecord(record, context = {}) {
  if (!isPlainObject(record) || !RECORD_KINDS.has(record.kind)) return null;
  const mainIds = Array.isArray(context.mainIds) ? context.mainIds : [];
  const hashToFixed = toMap(context.hashToFixed);
  const legacyQuestionIds = toMap(context.legacyQuestionIds ?? defaultLegacyQuestionIds);
  const historyFrom = toMap(context.historyFrom);
  const sourceQuestionId =
    typeof record.questionId === "string" && record.questionId ? record.questionId : null;

  let questionId = null;
  let sourceFormat = "unknown";
  if (sourceQuestionId && FIXED_ID_PATTERN.test(sourceQuestionId)) {
    sourceFormat = record.v === 2 ? "v2" : "fixed";
    questionId = historyFrom.get(sourceQuestionId) || sourceQuestionId;
  } else if (sourceQuestionId && sourceQuestionId.startsWith("sha256:")) {
    sourceFormat = "hash";
    questionId = resolveHash(sourceQuestionId, hashToFixed, legacyQuestionIds);
  } else if (!sourceQuestionId) {
    sourceFormat = "url";
    // URL-only records are attributable only when the lesson has exactly one
    // main question; never spread one record across several questions.
    if (!context.support && mainIds.length === 1) questionId = mainIds[0];
  }

  const fixedMatch = questionId ? FIXED_ID_PATTERN.exec(questionId) : null;
  const supplement = Boolean(context.support) || record.role === "supplement" ||
    Boolean(fixedMatch?.[3]);
  const parentId = supplement
    ? (typeof record.parentId === "string" && record.parentId
        ? historyFrom.get(record.parentId) || record.parentId
        : fixedMatch ? `${fixedMatch[1]}-M${fixedMatch[2]}` : null)
    : null;
  const lessonId = (typeof record.lessonId === "string" && record.lessonId) ||
    context.lessonId || (fixedMatch ? fixedMatch[1] : null);
  const level = LEVELS.has(record.level) ? record.level
    : LEVELS.has(context.level) ? context.level : "basic";
  const identified = questionId !== null;
  const known = identified && (mainIds.length === 0 ||
    mainIds.includes(questionId) || (parentId !== null && mainIds.includes(parentId)));

  return {
    ...record,
    v: 2,
    lessonId,
    questionId,
    role: supplement ? "supplement" : "main",
    parentId,
    level,
    identified,
    known,
    sourceQuestionId,
    sourceFormat,
  };
}

export function normalizeHistory(records, context = {}) {
  if (!Array.isArray(records)) return [];
  const normalized = [];
  for (const record of records) {
    const result = normalizeHistoryRecord(record, context);
    if (result) normalized.push(result);
  }
  return normalized;
}

// Merge several stored arrays (extensionless + .html keys, main + :support,
// difficulty levels) into one normalized, time-ordered view. Sources are
// { records, key?, level?, support? }; key supplies level/support/lessonId
// when not given explicitly. Real attempts are never deduplicated.
export function normalizeHistorySources(sources, context = {}) {
  const merged = [];
  let sequence = 0;
  for (const source of sources || []) {
    const parsed = source?.key ? parseHistoryStorageKey(source.key) : null;
    const sourceContext = {
      ...context,
      lessonId: context.lessonId || parsed?.lessonId || undefined,
      level: source?.level || parsed?.level || context.level,
      support: source?.support ?? parsed?.support ?? context.support,
    };
    for (const record of normalizeHistory(source?.records, sourceContext)) {
      merged.push({ record, sequence: sequence += 1 });
    }
  }
  return merged
    .sort((left, right) =>
      (Date.parse(left.record.at) || 0) - (Date.parse(right.record.at) || 0) ||
      left.sequence - right.sequence)
    .map(({ record }) => record);
}

// The records a progress judgement may count: identified, of the requested
// role and level. Unidentified (edited-question hash) records and supplement
// or other-level records never leak into a main-question judgement.
export function selectNormalizedHistory(records, { level = "basic", role = "main" } = {}) {
  return (records || []).filter((record) =>
    record?.identified && record.role === role && record.level === level);
}
