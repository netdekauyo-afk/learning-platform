// Shared daily-study state for Classroom.
//
// Grade values use the study-home codes: elementary grades are "e1".."e6"
// and junior-high grades are "1".."3". Dates are device-local calendar dates,
// never UTC dates, so a plan/report changes over at local midnight.
// Plans and reports are managed per grade: "one report per day" means one
// per grade per day, so switching grade shows that grade's own plan/report.

const HISTORY_PREFIX = "classroom:practice-history:v1:";
const HISTORY_KEY_PATTERN =
  /^classroom:practice-history:v1:(.+?\/questions(?:\.html)?)(?::([^/:]+))?$/;
const LESSON_PATH_PATTERN =
  /\/(elementary|junior-high)\/grade-(\d+)\/([^/]+)\/lessons\/([^/]+)\/questions(?:\.html)?$/;
const RECORD_KINDS = new Set(["correct", "wrong", "reveal"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function toDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid date");
  return date;
}

function recordDate(value) {
  if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeGrade(grade) {
  if (grade === null || grade === undefined) throw new TypeError("grade is required");
  const normalized = String(grade).trim();
  if (!normalized || normalized.includes(":") || normalized.includes("/")) {
    throw new TypeError("Invalid grade");
  }
  return normalized;
}

function isDateKey(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function normalizeDateKey(dateKey) {
  if (!isDateKey(dateKey)) throw new RangeError("Invalid dateKey");
  return dateKey;
}

function normalizeSubjects(subjects, { allowEmpty = false } = {}) {
  if (!Array.isArray(subjects)) throw new TypeError("subjects must be an array");
  const normalized = [];
  const seen = new Set();
  for (const subject of subjects) {
    if (typeof subject !== "string" || !subject.trim()) {
      throw new TypeError("subjects must contain non-empty strings");
    }
    const value = subject.trim();
    if (!seen.has(value)) {
      seen.add(value);
      normalized.push(value);
    }
  }
  if (!allowEmpty && normalized.length === 0) {
    throw new TypeError("subjects must not be empty");
  }
  return normalized;
}

function validStoredSubjects(subjects, { allowEmpty = false } = {}) {
  if (!Array.isArray(subjects)) return null;
  try {
    const normalized = normalizeSubjects(subjects, { allowEmpty: true });
    if (!allowEmpty && normalized.length === 0) return null;
    // Stored data is produced by saveDailyPlan(), so duplicates or padded
    // values indicate damaged/foreign data rather than something to repair.
    if (normalized.length !== subjects.length ||
        normalized.some((subject, index) => subject !== subjects[index])) return null;
    return normalized;
  } catch {
    return null;
  }
}

function arraysEqual(left, right) {
  return left.length === right.length &&
    left.every((value, index) => value === right[index]);
}

function readStoredJson(storage, key) {
  let raw;
  try {
    raw = storage?.getItem(key);
  } catch {
    return null;
  }
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clonePlan(plan) {
  return {
    date: plan.date,
    grade: plan.grade,
    subjects: [...plan.subjects],
    changes: plan.changes.map((change) => ({
      at: change.at,
      before: [...change.before],
      after: [...change.after],
    })),
    updatedAt: plan.updatedAt,
  };
}

export function localDateKey(date = new Date()) {
  const local = toDate(date);
  const year = String(local.getFullYear()).padStart(4, "0");
  const month = String(local.getMonth() + 1).padStart(2, "0");
  const day = String(local.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// A screen left open across local midnight still holds yesterday's dateKey.
// Saving with it would file today's action under yesterday, so savers check
// the device's current date again at save time.
export function isCurrentDateKey(dateKey, now = new Date()) {
  return isDateKey(dateKey) && dateKey === localDateKey(now);
}

function assertCurrentDateKey(dateKey, now) {
  if (!isCurrentDateKey(dateKey, now)) {
    throw new RangeError("dateKey is not the current local date");
  }
}

// Lessons without data-main-question-set / data-progress-exam (science,
// grade-3 Japanese, ...) still keep their exam beside the questions page:
// lessons/<lessonId>/questions.html -> lessons/<lessonId>/<lessonId>.exam.
// Returns null when the questions URL does not have that shape.
export function lessonExamUrl(questionsHref, lessonId) {
  if (typeof questionsHref !== "string" || typeof lessonId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(lessonId)) return null;
  let url;
  try {
    url = new URL(questionsHref);
  } catch {
    return null;
  }
  const suffix = `/lessons/${lessonId}/questions`;
  const pathname = url.pathname.endsWith(".html")
    ? url.pathname.slice(0, -".html".length) : url.pathname;
  if (!pathname.endsWith(suffix)) return null;
  url.pathname = `${pathname.slice(0, -"/questions".length)}/${lessonId}.exam`;
  url.search = "";
  url.hash = "";
  return url.href;
}

export function dailyPlanKey(grade, dateKey) {
  return `classroom:daily-plan:v1:${normalizeGrade(grade)}:${normalizeDateKey(dateKey)}`;
}

export function dailyReportKey(grade, dateKey) {
  return `classroom:daily-report:v1:${normalizeGrade(grade)}:${normalizeDateKey(dateKey)}`;
}

export function readDailyPlan(storage, grade, dateKey) {
  const normalizedGrade = normalizeGrade(grade);
  const normalizedDateKey = normalizeDateKey(dateKey);
  const value = readStoredJson(storage, dailyPlanKey(normalizedGrade, normalizedDateKey));
  if (!isPlainObject(value) || value.date !== normalizedDateKey ||
      value.grade !== normalizedGrade || !Array.isArray(value.changes) ||
      typeof value.updatedAt !== "string" || !recordDate(value.updatedAt)) {
    return null;
  }

  const subjects = validStoredSubjects(value.subjects);
  if (!subjects) return null;

  const changes = [];
  for (const change of value.changes) {
    if (!isPlainObject(change) || typeof change.at !== "string" ||
        !recordDate(change.at)) return null;
    const before = validStoredSubjects(change.before, { allowEmpty: true });
    const after = validStoredSubjects(change.after, { allowEmpty: true });
    if (!before || !after) return null;
    changes.push({ at: change.at, before, after });
  }

  return clonePlan({
    date: normalizedDateKey,
    grade: normalizedGrade,
    subjects,
    changes,
    updatedAt: value.updatedAt,
  });
}

export function saveDailyPlan(storage, grade, dateKey, subjects, now = new Date()) {
  const normalizedGrade = normalizeGrade(grade);
  const normalizedDateKey = normalizeDateKey(dateKey);
  assertCurrentDateKey(normalizedDateKey, now);
  const key = dailyPlanKey(normalizedGrade, normalizedDateKey);
  const nextSubjects = normalizeSubjects(subjects, { allowEmpty: true });

  // Zero subjects means "no plan today"; it is not stored as an empty plan.
  if (nextSubjects.length === 0) {
    storage.removeItem(key);
    return null;
  }

  const existing = readDailyPlan(storage, normalizedGrade, normalizedDateKey);
  if (existing && arraysEqual(existing.subjects, nextSubjects)) return existing;

  const at = toDate(now).toISOString();
  const before = existing ? existing.subjects : [];
  const plan = {
    date: normalizedDateKey,
    grade: normalizedGrade,
    subjects: nextSubjects,
    changes: [
      ...(existing ? existing.changes : []),
      { at, before: [...before], after: [...nextSubjects] },
    ],
    updatedAt: at,
  };
  storage.setItem(key, JSON.stringify(plan));
  return clonePlan(plan);
}

export function readDailyReport(storage, grade, dateKey) {
  const normalizedGrade = normalizeGrade(grade);
  const normalizedDateKey = normalizeDateKey(dateKey);
  const value = readStoredJson(storage, dailyReportKey(normalizedGrade, normalizedDateKey));
  if (!isPlainObject(value) || value.date !== normalizedDateKey ||
      value.grade !== normalizedGrade) {
    return null;
  }
  return value;
}

// Pass `now` (the save-time device clock) to reject a stale dateKey from a
// screen left open across midnight instead of filing the report under the
// previous day. Callers that omit it keep the previous behaviour.
export function saveDailyReport(storage, grade, dateKey, report, now) {
  const normalizedGrade = normalizeGrade(grade);
  const normalizedDateKey = normalizeDateKey(dateKey);
  if (now !== undefined) assertCurrentDateKey(normalizedDateKey, now);

  // A confirmed report is immutable for that grade/day. Returning the stored
  // report lets callers display the original confirmation instead of silently
  // replacing its snapshot.
  const existing = readDailyReport(storage, normalizedGrade, normalizedDateKey);
  if (existing) return existing;
  if (!isPlainObject(report)) throw new TypeError("report must be an object");

  const saved = { ...report, date: normalizedDateKey, grade: normalizedGrade };
  const raw = JSON.stringify(saved);
  storage.setItem(dailyReportKey(normalizedGrade, normalizedDateKey), raw);
  return JSON.parse(raw);
}

function isMainRecord(record) {
  return isPlainObject(record) && (record.role === null || record.role === undefined ||
    record.role === "main");
}

// B方式: completion is decided by each fixed main question's latest graded
// result today. Reveals never replace a graded result, while a later wrong
// answer does replace an earlier correct answer.
//
// One-question lessons (junior-high science, the remaining grade-3 math
// lessons, ...) are served as a single question on the page, so their
// history records carry no questionId at all: the lesson URL itself is the
// identifier. Callers pass allowUnidentified only when the lesson has
// exactly one main question, so an unidentified record is never spread
// across several questions.
export function latestTodayGradedKind(records, questionId, now = new Date(),
  { allowUnidentified = false } = {}) {
  if (!Array.isArray(records)) return null;
  const today = localDateKey(now);
  let latestKind = null;
  let latestTime = -Infinity;

  for (const record of records) {
    const unidentified = record?.questionId === null ||
      record?.questionId === undefined || record?.questionId === "";
    if (!isMainRecord(record) ||
        (record.questionId !== questionId && !(allowUnidentified && unidentified)) ||
        (record.kind !== "correct" && record.kind !== "wrong")) continue;
    const at = recordDate(record.at);
    if (!at || localDateKey(at) !== today) continue;
    const time = at.getTime();
    // On an exact timestamp tie, the later record in history order wins.
    if (time >= latestTime) {
      latestTime = time;
      latestKind = record.kind;
    }
  }
  return latestKind;
}

export function lessonDailyStatus(records, ids, now = new Date()) {
  const uniqueIds = [];
  const seen = new Set();
  if (Array.isArray(ids)) {
    for (const id of ids) {
      if (id === null || id === undefined || id === "" || seen.has(id)) continue;
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  let attempted = 0;
  let correct = 0;
  // Unidentified (URL-only) records count only for a one-question lesson;
  // with several main questions they cannot be attributed to any of them.
  const allowUnidentified = uniqueIds.length === 1;
  for (const id of uniqueIds) {
    const kind = latestTodayGradedKind(records, id, now, { allowUnidentified });
    if (kind !== null) attempted += 1;
    if (kind === "correct") correct += 1;
  }

  const total = uniqueIds.length;
  return {
    attempted,
    correct,
    total,
    remaining: total - correct,
    complete: total > 0 && correct === total,
  };
}

export function parseHistoryKey(key) {
  if (typeof key !== "string" || !key.startsWith(HISTORY_PREFIX)) return null;
  const keyMatch = HISTORY_KEY_PATTERN.exec(key);
  if (!keyMatch) return null;

  const pathname = keyMatch[1];
  const pathMatch = LESSON_PATH_PATTERN.exec(pathname);
  if (!pathMatch) return null;

  const [, school, gradeNumber, subject, lessonId] = pathMatch;
  const number = Number(gradeNumber);
  if (!Number.isInteger(number) || number < 1) return null;

  return {
    grade: school === "elementary" ? `e${number}` : String(number),
    subject,
    lessonId,
    level: keyMatch[2] || "basic",
    pathname,
  };
}

function storageKeys(storage) {
  if (!storage) return [];
  if (Number.isInteger(storage.length) && typeof storage.key === "function") {
    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      try {
        const key = storage.key(index);
        if (typeof key === "string") keys.push(key);
      } catch {
        // Skip an unreadable slot and continue scanning the rest.
      }
    }
    return keys;
  }
  if (typeof storage.keys === "function") {
    try {
      return [...storage.keys()].filter((key) => typeof key === "string");
    } catch {
      return [];
    }
  }
  return Object.keys(storage);
}

function storageValue(storage, key) {
  if (typeof storage?.getItem === "function") return storage.getItem(key);
  if (typeof storage?.get === "function") return storage.get(key);
  return storage?.[key] ?? null;
}

export function collectTodayHistory(storage, now = new Date()) {
  const today = localDateKey(now);
  const lessons = new Map();
  let sequence = 0;

  for (const key of storageKeys(storage)) {
    const parsed = parseHistoryKey(key);
    if (!parsed || parsed.level !== "basic") continue;

    let raw;
    try {
      raw = storageValue(storage, key);
    } catch {
      continue;
    }

    let records;
    if (Array.isArray(raw)) {
      records = raw;
    } else if (typeof raw === "string") {
      try {
        records = JSON.parse(raw);
      } catch {
        continue;
      }
    } else {
      continue;
    }
    if (!Array.isArray(records)) continue;

    // Extensionless and .html keys for the same lesson are one history.
    // Grouping by grade/subject/lesson also merges deployment-prefix variants.
    const groupKey = JSON.stringify([parsed.grade, parsed.subject, parsed.lessonId]);
    let lesson = lessons.get(groupKey);
    if (!lesson) {
      lesson = {
        grade: parsed.grade,
        subject: parsed.subject,
        lessonId: parsed.lessonId,
        entries: [],
      };
      lessons.set(groupKey, lesson);
    }

    for (const record of records) {
      sequence += 1;
      if (!isPlainObject(record) || !RECORD_KINDS.has(record.kind)) continue;
      const at = recordDate(record.at);
      if (!at || localDateKey(at) !== today) continue;
      lesson.entries.push({ record, time: at.getTime(), sequence });
    }
  }

  return [...lessons.values()]
    .filter((lesson) => lesson.entries.length > 0)
    .map((lesson) => {
      lesson.entries.sort((left, right) =>
        left.time - right.time || left.sequence - right.sequence);
      return lesson;
    })
    .sort((left, right) =>
      left.entries[0].time - right.entries[0].time ||
      left.grade.localeCompare(right.grade) ||
      left.subject.localeCompare(right.subject) ||
      left.lessonId.localeCompare(right.lessonId))
    .map(({ grade, subject, lessonId, entries }) => ({
      grade,
      subject,
      lessonId,
      records: entries.map((entry) => entry.record),
    }));
}
