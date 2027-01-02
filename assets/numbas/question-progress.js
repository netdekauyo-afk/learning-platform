import { legacyQuestionIds } from "./legacy-question-ids.js";
import { contentQuestionId } from "./history-normalize.js";
import { exerciseSettings } from "./exercise-settings.js?v=shared-design-1";

// Only normalize the final pathname component. Keep the deployment prefix
// and leave the browser URL, query parameters and fragment alone.
export function normalizeQuestionPath(pathname) {
  return pathname.replace(/\/questions$/, "/questions.html");
}

export function lessonHistoryKey(pathname, level = "basic") {
  return "classroom:practice-history:v1:" + normalizeQuestionPath(pathname) +
    (level === "basic" ? "" : ":" + level);
}

// Existing keys can have a difficulty, :support or a question ID after the path.
export function extensionlessKey(key) {
  return key.replace(/\/questions\.html(?=(:[^/]*)?$)/, "/questions");
}

export function matchesHistoryKey(changed, key) {
  return changed === null || changed === key || changed === extensionlessKey(key);
}

export function readHistoryArray(key, storage) {
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(key);
    const records = raw === null ? [] : JSON.parse(raw);
    if (Array.isArray(records)) return records;
  } catch { /* Distinguish a damaged history from a first visit. */ }
  return null;
}

// Older loaders import this name for single-key reads.
export { readHistoryArray as readCalculationHistory };

// Keep the two source arrays intact. Only the .html array receives new
// submissions. Never write this merged view back or deduplicate real attempts.
export function readQuestionHistory(key, storage, current = readHistoryArray(key, storage)) {
  const oldKey = extensionlessKey(key);
  if (!current || oldKey === key) return current;
  const earlier = readHistoryArray(oldKey, storage);
  if (!earlier) return null;
  if (!current.length) return earlier;
  if (!earlier.length) return current;
  return earlier.concat(current).sort((a, b) => Date.parse(a?.at) - Date.parse(b?.at));
}

// Identify a question by its contents, so an edited or reordered question never
// inherits another question's results merely because it occupies the same slot.
export function examQuestions(examData) {
  return (examData.question_groups || []).flatMap((group) =>
    (group.questions || []).map((question, groupIndex) => ({ group, groupIndex, question }))
  );
}

export function chapterQuestionExam(examData, { group, question }) {
  // Classroom has already selected the question. Start its card directly in Numbas.
  return {
    ...examData,
    navigation: { ...examData.navigation, navigatemode: "sequence", showfrontpage: false },
    question_groups: [{ ...group, questionNames: [""], variable_overrides: [], questions: [question] }],
  };
}

export async function readExerciseText(source, message, { retry = false } = {}) {
  async function read(cache) {
    const response = await fetch(source, { cache });
    if (response.ok) return response.text();
    throw Object.assign(new Error(message), { status: response.status });
  }

  try {
    return await read("default");
  } catch (error) {
    const temporary = error instanceof TypeError || error.status === 408 || error.status >= 500;
    if (!retry || !temporary) throw error;
    return read("reload");
  }
}

export async function readExamSource(source, options) {
  const text = await readExerciseText(source, "問題データを読み込めませんでした。", options);
  return JSON.parse(text.replace(/^\s*\/\/[^\n]*\r?\n/, ""));
}

export function subjectQuestionTypes(url = globalThis.location?.href || "") {
  const course = url.match(/\/(elementary|junior-high|high-school)\/grade-\d+\/([^/?#]+)/);
  return course ? exerciseSettings.questionTypesBySubject[course[1] + "/" + course[2]] || [] : [];
}

export function questionTypeLabel(question, index, useFullName = false, {
  defaults = subjectQuestionTypes(), examName = "", groupName = ""
} = {}) {
  const name = String(groupName || question.name || "").trim();
  // These are the existing authoring conventions: "M1 種類名" and "授業名（種類名）".
  const suffix = name.match(/[（(]([^（）()]+)[）)]\s*$/);
  const numbered = name.match(/^[A-Za-z]+\d+[\s　]+(.+)$/);
  const explicit = (suffix?.[1] || numbered?.[1] || "").trim();
  if (explicit) return explicit;
  const generic = /^(?:M\d+|(?:問題|設問|Question)\s*\d+)$/i.test(name);
  const shortName = name && Array.from(name).length <= 12;
  const lessonTitle = examName.trim().replace(/^\S+\s+/, "");
  if (!generic && name !== lessonTitle && name !== examName && (groupName || (shortName && examName))) return name;
  const fixedNumber = question.parts?.[0]?.customName?.match(/-M(\d+)$/);
  const slot = fixedNumber ? Number(fixedNumber[1]) - 1 : index;
  if (defaults[slot]) return defaults[slot];
  return name && !generic && (useFullName || shortName) ? name : "問題" + (index + 1);
}

// Every published lesson authors fixed IDs now; this reads them in both the
// explore (supplement-branch) and single-part forms.
export function mainQuestionSet(exam, defaults = subjectQuestionTypes()) {
  const lessonId = String(exam.name || "").trim().split(/\s+/)[0];
  const seen = new Set();
  const mains = examQuestions(exam).map(({ group, groupIndex, question }, index) => {
    const parts = question.parts || [];
    const id = parts[0]?.customName;
    const marks = parts[0]?.type === "gapfill" && !Number(parts[0].marks)
      ? parts[0].gaps?.reduce((sum, gap) => sum + Number(gap.marks), 0) : parts[0]?.marks;
    // Explore lessons carry supplement branches; Japanese/science lessons
    // are single-part "all" questions. Both now author the same fixed ID.
    const explore = question.partsMode === "explore";
    if (!lessonId || !(Number(marks) > 0) ||
        typeof id !== "string" || !id.startsWith(lessonId + "-") || !/^M[1-9]\d*$/.test(id.slice(lessonId.length + 1)) ||
        (!explore && parts.length !== 1)) {
      throw new Error("教材の主問題IDを確認できませんでした。");
    }
    for (const [i, part] of parts.entries()) {
      const partId = part.customName;
      const validChild = typeof partId === "string" && partId.startsWith(id + "-") &&
        /^S[1-9]\d*$/.test(partId.slice(id.length + 1));
      if (!part.useCustomName || seen.has(partId) || (i > 0 && !validChild)) {
        throw new Error("補助問題の親IDまたは教材内の固定IDを確認できませんでした。");
      }
      seen.add(partId);
    }
    const label = questionTypeLabel(question, index, true, { defaults, examName: exam.name, groupName: group.questionNames?.[groupIndex] });
    // A verified relocation can retain its previous attempts without rewriting storage.
    const historyTags = (question.tags || []).filter((tag) => typeof tag === "string" && tag.startsWith("classroom:history-from:"));
    if (historyTags.length > 1) throw new Error("移動前の問題IDが重複しています。");
    const historyFrom = historyTags[0]?.slice("classroom:history-from:".length);
    if (historyFrom && !(historyFrom === "legacy-basic" && index === 0) &&
        !/^m[1-3]-c\d{3}-M[1-9]\d*$/.test(historyFrom)) {
      throw new Error("移動前の問題IDを確認できませんでした。");
    }
    return historyFrom ? { id, label, parts, historyFrom } : { id, label, parts };
  });
  if (!mains.length) throw new Error("教材に主問題がありません。");
  const formerIds = mains.map((main) => main.historyFrom).filter(Boolean);
  if (new Set(formerIds).size !== formerIds.length) throw new Error("移動前の問題IDが重複しています。");
  return { lessonId, mains, ids: mains.map((main) => main.id) };
}

// Use the same recognition/history readers for moved main questions. This is a
// read-only compatibility view: original localStorage records and keys remain intact.
export function mainSetHistory(records, set, pathname = globalThis.location?.pathname, storage) {
  const aliases = set?.mains?.filter((main) => main.historyFrom) || [];
  if (!aliases.length || !Array.isArray(records)) return records;
  const course = normalizeQuestionPath(pathname || "").match(/^(.*\/junior-high\/grade-([1-3])\/math)\/lessons\/(m[1-3]-l\d{3})\/questions\.html$/);
  if (!course || course[3] !== set.lessonId) return records;
  const mainRecord = (record) => record && ["correct", "wrong", "reveal"].includes(record.kind) &&
    (record.role == null || record.role === "main");
  const remap = (record, id) => ({ ...record, questionId: id, lessonId: set.lessonId, role: "main" });
  const legacy = aliases.find((main) => main.historyFrom === "legacy-basic");
  const result = records.map((record) => legacy && mainRecord(record) && record.questionId == null &&
    (record.lessonId == null || record.lessonId === set.lessonId) ? remap(record, legacy.id) : record);
  for (const main of aliases) {
    const former = main.historyFrom.match(/^m([1-3])-c(\d{3})-M[1-9]\d*$/);
    if (!former || former[1] !== course[2]) continue;
    const formerPath = course[1] + "/chapters/chapter-" + Number(former[2]) + "/questions.html";
    try {
      const previous = readQuestionHistory(lessonHistoryKey(formerPath), storage);
      if (!Array.isArray(previous)) continue;
      result.push(...previous.filter((record) => mainRecord(record) && record.questionId === main.historyFrom)
        .map((record) => remap(record, main.id)));
    } catch { /* Unreadable earlier records must not invalidate current attempts. */ }
  }
  return result.sort((left, right) => (Date.parse(left?.at) || 0) - (Date.parse(right?.at) || 0));
}

export function definitionId(part) {
  // Explore may replace part.customName with the branch label. The original definition is stable.
  return part?.json?.customName || part?.xml?.getAttribute("customname");
}

export function allMainAnswersCorrect(records, ids) {
  return ids.length > 0 && ids.every((id) => latestGradedKind(records, id) === "correct");
}

// Content-hash identity, kept only to read hash-era records (and the
// non-fixed chapter sets outside the unification). contentQuestionId strips
// the authored fixed ID, so a question keeps the hash it had before the
// unification gave it a fixed ID.
export async function questionIds(questions) {
  return Promise.all(questions.map(async ({ question }) => {
    const id = await contentQuestionId(question);
    return legacyQuestionIds[id] ?? id;
  }));
}

// Revealing an answer is not a marked response. With no question ID, preserve
// the lesson-level history used by one-question pages and difficulty markers.
export function latestGradedKind(records, questionId = null) {
  if (!Array.isArray(records)) return null;
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    if (record && (questionId === null || record.questionId === questionId) &&
        (record.kind === "correct" || record.kind === "wrong")) return record.kind;
  }
  return null;
}

// A single setting controls the waiting period for every subject and level.
export const RECOGNITION_WAIT_MS = 24 * 60 * 60 * 1000;
const RECOGNITION_START_KEY = "classroom:recognition-rule-start:v1";

// Take the existing marks as the starting point for the new rule. The marker
// is separate from the history arrays, whose contents and keys are unchanged.
export function initializeRecognitionRule(storage, now = Date.now()) {
  try {
    const target = storage || globalThis.localStorage;
    const saved = target.getItem(RECOGNITION_START_KEY);
    if (saved !== null) {
      const startedAt = Number(saved);
      return saved.trim() && Number.isFinite(startedAt) && startedAt >= 0 ? startedAt : null;
    }
    target.setItem(RECOGNITION_START_KEY, String(now));
    return now;
  } catch {
    // Keep the old display if this browser cannot persist the transition.
    return null;
  }
}

// Numbas still marks every answer immediately. This state only decides whether
// a question has earned its progress mark and when another attempt may do so.
export function recognitionState(records, questionId = null, startedAt = initializeRecognitionRule()) {
  if (!Array.isArray(records)) return { recognized: false, waitUntil: 0 };
  if (!Number.isFinite(startedAt)) {
    return { recognized: latestGradedKind(records, questionId) === "correct", waitUntil: 0 };
  }

  const relevant = records.filter((record) =>
    record && (questionId === null || record.questionId === questionId)
  );
  let recognized = false;
  let waitUntil = 0;

  for (const record of relevant) {
    const at = Date.parse(record.at);
    const beforeRule = !Number.isFinite(at) || at < startedAt;
    if (beforeRule && record.kind === "correct") {
      // An existing mark remains valid even if older history contains mistakes.
      recognized = true;
      waitUntil = 0;
      continue;
    }
    if (record.kind === "wrong") {
      recognized = false;
      // A new mistake starts a wait only when there is no active wait.
      if (Number.isFinite(at) && at >= waitUntil) waitUntil = at + RECOGNITION_WAIT_MS;
    } else if (record.kind === "reveal" && !recognized) {
      // Looking at an answer during a wait does not extend that wait.
      if (Number.isFinite(at) && at >= waitUntil) waitUntil = at + RECOGNITION_WAIT_MS;
    } else if (record.kind === "correct" && Number.isFinite(at) && at >= waitUntil) {
      recognized = true;
      waitUntil = 0;
    }
  }
  return { recognized, waitUntil };
}

export function isRecognizedCorrect(records, questionId = null, startedAt = initializeRecognitionRule()) {
  return recognitionState(records, questionId, startedAt).recognized;
}

export function canRecordRepeatedCorrect(records, questionId, startedAt, now = Date.now()) {
  const state = recognitionState(records, questionId, startedAt);
  return !state.recognized && state.waitUntil > 0 && now >= state.waitUntil;
}

// Training and ordinary chapters use the same runtime. Never opt in by
// continuous mode alone, or by a title, query parameter or question number.
export function calculationId(pathname) {
  if (normalizeQuestionPath(pathname).endsWith("/elementary/english/vocabulary-training/ee-vt001/questions.html")) return "ee-vt001";
  const vocabulary = normalizeQuestionPath(pathname).match(/\/junior-high\/grade-(\d+)\/english\/vocabulary-training\/(e\d+-vt\d+)\/questions\.html$/);
  if (vocabulary && vocabulary[2].startsWith("e" + vocabulary[1] + "-vt")) return vocabulary[2];
  const kanji = normalizeQuestionPath(pathname).match(/\/junior-high\/grade-(\d+)\/japanese\/kanji-training\/(j\d+-kt\d+)\/questions\.html$/);
  if (kanji && kanji[2].startsWith("j" + kanji[1] + "-kt")) return kanji[2];
  const match = normalizeQuestionPath(pathname).match(/\/(elementary|junior-high)\/grade-(\d+)\/calculation-training\/chapters\/(e?m\d+-ct\d+)\/questions\.html$/);
  if (!match) return null;
  const prefix = match[1] === "elementary" ? "em" : "m";
  return match[3].startsWith(prefix + match[2] + "-ct") ? match[3] : null;
}

export async function readCalculationIds(path) {
  const id = calculationId(path);
  if (!id) throw new Error("計算トレーニングのパスが不正です。");
  const source = new URL(id + ".exam", new URL(path, location.origin));
  const set = mainQuestionSet(await readExamSource(source, { retry: true }));
  if (set.lessonId !== id) throw new Error("教材IDが一致しません。");
  return set.ids;
}

// On list pages parse large exam files in a single module worker. Only the
// fixed IDs cross the boundary; the exam, answers and history stay separate.
if (typeof DedicatedWorkerGlobalScope !== "undefined" && self.name === "calculation-list") {
  self.onmessage = async ({ data }) => {
    try { self.postMessage(await readCalculationIds(data)); }
    catch { self.postMessage(null); }
  };
}

// One pass over the original history. Older records can lack a role.
export function calculationProgress(ids, records, startedAt) {
  const byId = new Map(ids.map(id => [id, []]));
  const correct = new Set();
  const review = new Map();
  let last = null;
  for (const entry of records) {
    const attempts = byId.get(entry?.questionId);
    if (!attempts || (entry.role != null && entry.role !== "main")) continue;
    if (!["correct", "wrong", "reveal"].includes(entry.kind)) continue;
    attempts.push(entry);
    if (entry.kind === "correct") correct.add(entry.questionId);
    if (entry.kind !== "reveal") last = entry;
  }
  for (const [id, attempts] of byId) {
    if (!attempts.some(entry => entry.kind === "wrong")) continue;
    const state = recognitionState(attempts, id, startedAt);
    if (!state.recognized) review.set(id, state.waitUntil);
  }
  return { correct, review, last };
}

export const calculationResumeKey = pathname => "classroom:calculation-resume:v1:" + normalizeQuestionPath(pathname);

export function calculationResume(pathname) {
  const key = calculationResumeKey(pathname);
  function read(name) {
    try {
      const saved = JSON.parse(localStorage.getItem(name));
      if (saved && typeof saved === "object" && !Array.isArray(saved)) return saved;
    } catch { /* Missing or invalid bookmarks never invalidate the answer history. */ }
    return {};
  }
  return { ...read(extensionlessKey(key)), ...read(key) };
}

// A selected radio does not emit another change event when selected again.
// Allow an explicit repeat only when the waiting period has already ended.
export function bindSelectedChoiceRetry(section, canRetry, submit) {
  let selectedBeforeAction = null;
  const inputFrom = (target) => {
    if (!target || typeof target.matches !== "function") return null;
    if (target.matches('input[type="radio"]')) return target;
    return target.closest("label")?.querySelector('input[type="radio"]') || null;
  };
  const remember = (event) => {
    const input = inputFrom(event.target);
    selectedBeforeAction = input?.checked ? input : null;
  };
  section.addEventListener("pointerdown", remember, true);
  section.addEventListener("keydown", (event) => {
    if (event.key === " " || event.key === "Enter") remember(event);
  }, true);
  section.addEventListener("click", (event) => {
    const input = inputFrom(event.target);
    const repeat = input && input === selectedBeforeAction && input.checked;
    selectedBeforeAction = null;
    if (repeat && canRetry()) submit();
  }, true);
}

// A reveal or an older, unidentified question is not a new marked answer.
export function questionProgress(records, ids, startedAt = initializeRecognitionRule()) {
  if (!Array.isArray(records) || !Array.isArray(ids) || ids.length !== 2 ||
      ids.some((id) => !id) || new Set(ids).size !== 2) return 0;
  return ids.filter((id) => isRecognizedCorrect(records, id, startedAt)).length;
}
