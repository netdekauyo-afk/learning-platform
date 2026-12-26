// File transfer only. No network, learner account or automatic synchronization.
import { readDailyPlan, readDailyReport } from "./daily-study.js";
import { calculationTransfer, calculationFingerprint } from "./numbas/calculation-store.js?v=transfer-1";
import { calculationId, extensionlessKey, normalizeQuestionPath } from "./numbas/question-progress.js?v=history-unification-1";

const FORMAT = "classroom-study-records", VERSION = 1;
const HISTORY = "classroom:practice-history:v1:", PASS = "classroom:lesson-pass:v1:";
const RESUME = "classroom:calculation-resume:v1:", RULE = "classroom:recognition-rule-start:v1";
const PLAN = "classroom:daily-plan:v1:", REPORT = "classroom:daily-report:v1:";
const HOME = "classroom-study-home-settings", GRADE = "classroom-study-home-grade";
const HELD = "classroom:transfer-held:v1";
const site = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const grade = /^(?:[1-3]|e[1-6])$/;
const daily = /^classroom:daily-(plan|report):v1:(e[1-6]|[1-3]):(\d{4}-\d\d-\d\d)$/;
const course = /^\/(?:elementary\/grade-[1-6]|junior-high\/grade-[1-3]|high-school\/grade-[1-3])\/(?:[\w%-]+\/)+questions(?:\.html)?(?::(?:basic|standard|advanced))?(?::support)?$/;
const objects = x => x !== null && typeof x === "object" && !Array.isArray(x);
const number = n => Number.isSafeInteger(n) && n >= 0;
const stamp = s => typeof s === "string" && Number.isFinite(Date.parse(s));
const kinds = new Set(["correct", "wrong", "reveal"]);
const json = JSON.stringify;
const identity = value => json(value, (_, v) => objects(v)
  ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
const equal = (a, b) => identity(a) === identity(b);
const changed = "確認中に記録が変わりました。ファイルをもう一度選んでください。";
function check(ok, message = "学習記録の形式が正しくありません。") {
  if (!ok) throw new Error(message);
}
function parse(raw) {
  try {
    return JSON.parse(raw, (k, v) => {
      check(!["__proto__", "prototype", "constructor"].includes(k));
      return v;
    });
  } catch { throw new Error("記録を読み取れません。Classroomで書き出したJSONを確認してください。"); }
}
function group(key) { return [HISTORY, PASS, RESUME].find(p => key.startsWith(p)); }
function localKey(key, root) {
  const prefix = group(key);
  return prefix ? prefix + root + key.slice(prefix.length) : key;
}
function isTraining(key) {
  const path = key.slice(HISTORY.length);
  return key.startsWith(HISTORY) && calculationId(path);
}
function verifyEvent(row) {
  check(objects(row) && kinds.has(row.kind) && (stamp(row.at) || (row.at == null && !row.attemptId)));
  if (row.attemptId !== undefined) check(typeof row.attemptId === "string" && /^[\w-]{1,128}$/.test(row.attemptId));
  for (const k of ["questionId", "answerMarkup", "lessonId", "parentId"]) {
    check(row[k] == null || typeof row[k] === "string");
  }
  if (row.role != null) check(["main", "supplement"].includes(row.role));
}
function verifyResume(resume) {
  check(objects(resume));
  for (const name of ["normal", "review"]) {
    const slot = resume[name];
    if (slot == null) continue;
    check(objects(slot) && (slot.nextId == null || typeof slot.nextId === "string") &&
      (slot.correctIds == null || (Array.isArray(slot.correctIds) && slot.correctIds.every(id => typeof id === "string"))));
  }
}
function verifyMeta(meta) {
  check(objects(meta) && Object.keys(meta).every(k => ["rounds", "resume", "ruleStart"].includes(k)) &&
    number(meta.rounds?.normal) && number(meta.rounds?.review));
  check(meta.ruleStart == null || number(meta.ruleStart));
  verifyResume(meta.resume);
}
function verifyRecord(key, value) {
  const match = daily.exec(key);
  if (match) {
    const [, type, g, d] = match;
    const view = { getItem: () => json(value) };
    if (type === "plan") check(readDailyPlan(view, g, d));
    else {
      check(readDailyReport(view, g, d) && value.version === 1 && value.dateKey === d &&
        stamp(value.confirmedAt) && Array.isArray(value.subjects) && value.subjects.length > 0 &&
        value.subjects.length === value.totalCount && value.totalCount === value.finishedCount &&
        value.subjects.every(s => objects(s) && s.finished === true && typeof s.subject === "string" &&
          typeof s.subjectName === "string" && (s.lesson == null || objects(s.lesson))) &&
        Array.isArray(value.extra) && value.extra.every(objects));
    }
  } else if (key.startsWith(PASS)) {
    check(course.test(key.slice(PASS.length) + "/questions") && key.includes("/lessons/") &&
      objects(value) && (value.firstPassedAt === null || stamp(value.firstPassedAt)) &&
      objects(value.historyHeads) && value.historyHeads.basic);
    for (const [level, h] of Object.entries(value.historyHeads)) {
      check(["basic", "standard", "advanced"].includes(level) &&
        Array.isArray(h) && h.length === 3 && kinds.has(h[1]));
    }
  } else if (key === GRADE) check(typeof value === "string" && grade.test(value));
  else if (key === RULE) check(typeof value === "string" && /^\d+$/.test(value) && number(Number(value)));
  else if (key === HOME) {
    check(objects(value));
    for (const field of ["lessons", "startModes", "studyProgressV1"]) {
      const entries = value[field];
      if (entries === undefined) continue;
      check(objects(entries));
      for (const [k, v] of Object.entries(entries)) {
        check(/^(?:e[1-6]|[1-3]):(?:math|science|english|social|japanese|information)$/.test(k));
        check(field === "studyProgressV1" ? objects(v) : typeof v === "string" && /^[\w-]+$/.test(v));
      }
    }
  } else if (key.startsWith(RESUME)) {
    check(course.test(key.slice(RESUME.length)) && calculationId(key.slice(RESUME.length)));
    verifyResume(value);
  } else check(false);
}
function verifyHeld(list) {
  check(Array.isArray(list));
  for (const item of list) {
    check(objects(item) && typeof item.key === "string");
    if (item.key.startsWith("training:")) {
      check(course.test(item.key.slice(9)) && calculationId(item.key.slice(9)));
      verifyMeta(item.value);
    } else verifyRecord(item.key, item.value);
  }
}
function validate(data) {
  check(data?.format === FORMAT && data.version === VERSION && stamp(data.exportedAt),
    "このファイルは対応するClassroomの学習記録ではありません。");
  check(objects(data.history) && objects(data.records) && objects(data.training));
  const attempts = new Set();
  for (const [key, rows] of Object.entries(data.history)) {
    check(key.startsWith(HISTORY) && course.test(key.slice(HISTORY.length)) && Array.isArray(rows));
    if (isTraining(key)) check(Object.hasOwn(data.training, key.slice(HISTORY.length)));
    for (const row of rows) {
      verifyEvent(row);
      if (row.attemptId) {
        check(!attempts.has(row.attemptId), "重複する解答IDがあります。");
        attempts.add(row.attemptId);
      }
    }
  }
  for (const [path, meta] of Object.entries(data.training)) {
    check(course.test(path) && path.endsWith(".html") && calculationId(path) &&
      Object.hasOwn(data.history, HISTORY + path));
    verifyMeta(meta);
  }
  for (const [key, value] of Object.entries(data.records)) verifyRecord(key, value);
  verifyHeld(data.held);
  return data;
}
export function parseTransfer(raw) { return validate(parse(raw)); }
export function heldRecords(storage) {
  const items = parse(storage.getItem(HELD) ?? "[]");
  verifyHeld(items);
  return items;
}

// Store only Classroom keys for this deployment. Keep the original localStorage
// byte strings for concurrent-edit detection and rollback, never for blind import.
function scan(storage, root) {
  const raw = new Map();
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k) continue;
    const prefix = group(k);
    if (prefix) {
      if (!k.startsWith(prefix + root + "/")) continue;
      const tail = k.slice(prefix.length + root.length);
      if (!/^\/(?:elementary|junior-high|high-school)\//.test(tail)) continue;
      raw.set(prefix + tail, storage.getItem(k));
    } else if (daily.test(k) || [HOME, RULE, GRADE, HELD].includes(k)) raw.set(k, storage.getItem(k));
  }
  return raw;
}
function unchanged(raw, storage, root) {
  const now = scan(storage, root);
  check(now.size === raw.size && [...raw].every(([k, v]) => now.get(k) === v), changed);
}
function bookMeta(book) {
  return { rounds: book.rounds, resume: book.resume,
    ...(book.ruleStart == null ? {} : { ruleStart: book.ruleStart }) };
}
function readBooks(books, rows, root) {
  const all = new Map(), ids = new Map();
  for (const book of books) {
    if (!book.path.startsWith(root + "/")) continue;
    const path = book.path.slice(root.length);
    if (!/^\/(?:elementary|junior-high)\//.test(path)) continue;
    check(!book.pending && !book.extensionless?.pending,
      "計トレの旧履歴の取り込みが途中です。対象の計トレを開いてから再試行してください。");
    const entry = { book, rows: [] };
    all.set(path, entry);
    ids.set(book.id, entry);
  }
  for (const row of rows) ids.get(row.book)?.rows.push(row);
  for (const { book, rows: saved } of all.values()) check(book.seq === saved.length, "計トレの履歴に欠落があります。");
  return all;
}
async function snapshot(storage, root) {
  const raw = scan(storage, root);
  const books = await calculationTransfer("readonly", (b, r) => readBooks(b, r, root));
  const data = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(),
    history: {}, records: {}, training: {}, held: heldRecords(storage) };
  const paths = new Set(books.keys());
  for (const [k, rawValue] of raw) {
    if (k === HELD) continue;
    if (isTraining(k)) paths.add(normalizeQuestionPath(k.slice(HISTORY.length)));
    else if (k.startsWith(HISTORY)) data.history[k] = parse(rawValue);
    else data.records[k] = [GRADE, RULE].includes(k) ? rawValue : parse(rawValue);
  }
  // The old arrays are retained on device after migration. Verify each
  // checkpoint and export only the missing tail, never both copies.
  const tails = new Map();
  for (const path of paths) {
    const { book, rows } = books.get(path) || { rows: [] };
    const extra = [], checkpoints = {};
    for (const short of [false, true]) {
      const key = short ? extensionlessKey(HISTORY + path) : HISTORY + path;
      const field = short ? "extensionlessSource" : "source";
      const cursor = short ? book?.extensionless : book;
      const original = parse(raw.get(key) ?? "[]");
      const copies = rows.filter(e => e[field] !== undefined);
      check(Array.isArray(original) && copies.length === (cursor?.offset || 0) &&
        copies.every((r, i) => r[field] === i && equal(r.value, original[i])),
        "計トレの旧履歴と保存済みの記録が一致しません。");
      if (cursor?.source) check(cursor.source.count === copies.length &&
        cursor.source.hash === await calculationFingerprint(original.slice(0, copies.length)),
        "計トレの旧履歴が変更されています。");
      for (let i = copies.length; i < original.length; i++) extra.push({ value: original[i], [field]: i });
      if (!short || raw.has(key) || cursor) {
        const source = { count: original.length, hash: await calculationFingerprint(original) };
        Object.assign(short ? (checkpoints.extensionless = {}) : checkpoints, { source, offset: original.length });
      }
    }
    tails.set(path, { extra, checkpoints });
    const entries = rows.concat(extra);
    // Same timestamp: imported legacy events precede native events.
    entries.sort((a, b) => Date.parse(a.value.at) - Date.parse(b.value.at) ||
      Number(b.source != null || b.extensionlessSource != null) - Number(a.source != null || a.extensionlessSource != null));
    data.history[HISTORY + path] = entries.map(e => e.value);
    data.training[path] = book ? bookMeta(book) : { rounds: { normal: 0, review: 0 },
      resume: { ...data.records[extensionlessKey(RESUME + path)], ...data.records[RESUME + path] } };
  }
  unchanged(raw, storage, root);
  return { data: validate(data), raw, books, tails };
}
export async function exportTransfer(storage = localStorage, root = site) {
  return (await snapshot(storage, root)).data;
}

// Pre-ID attempts are a multiset within their original storage key. Equivalent
// copies share the first N occurrences; never collapse repeated answers in one log.
function additions(local, incoming) {
  const ids = new Map(), result = new Map();
  let added = 0, repeated = 0;
  for (const [key, rows] of Object.entries(local)) {
    for (const row of rows) if (row.attemptId) ids.set(row.attemptId, { key, row });
  }
  for (const [key, rows] of Object.entries(incoming)) {
    const counts = new Map(), fresh = [];
    for (const row of local[key] || []) {
      if (!row.attemptId) {
        const sig = identity(row);
        counts.set(sig, (counts.get(sig) || 0) + 1);
      }
    }
    for (const row of rows) {
      if (row.attemptId) {
        const prev = ids.get(row.attemptId);
        if (prev) {
          check(prev.key === key && equal(prev.row, row), "同じ解答IDに異なる内容があります。");
          repeated++;
          continue;
        }
      } else {
        const sig = identity(row);
        if (counts.get(sig)) {
          counts.set(sig, counts.get(sig) - 1);
          repeated++;
          continue;
        }
      }
      added++;
      fresh.push(row);
    }
    if (fresh.length) result.set(key, fresh);
  }
  return { result, added, repeated };
}

function mergeHome(old, next) {
  // Lesson, advance reservation and mode are a single cursor per subject.
  const result = { ...next, ...old };
  const fields = ["lessons", "startModes", "studyProgressV1"];
  const existing = new Set(fields.flatMap(k => Object.keys(old[k] || {})));
  for (const field of fields) {
    if (!next[field]) continue;
    result[field] = { ...old[field] };
    for (const [k, v] of Object.entries(next[field])) if (!existing.has(k)) result[field][k] = v;
  }
  return result;
}
function remapHome(value, root) {
  const home = structuredClone(value);
  for (const meta of Object.values(home.studyProgressV1 || {})) {
    const source = meta.pending?.source;
    if (typeof source !== "string") continue;
    const path = source.match(/\/(?:elementary|junior-high)\/grade-\d+\/[\w-]+\/lessons\/[\w-]+\/[\w-]+\.exam$/);
    if (path) meta.pending.source = root + path[0];
  }
  return home;
}
function joinRecords(local, incoming, root) {
  const records = { ...local.records }, held = [...local.held];
  const known = new Set(held.map(identity));
  function hold(key, value) {
    const item = { key, value }, id = identity(item);
    if (!known.has(id)) { known.add(id); held.push(item); }
  }
  for (const [key, value] of Object.entries(incoming.records)) {
    const prev = local.records[key];
    if (equal(prev, value)) continue;
    if (key === HOME) {
      const next = remapHome(value, root);
      records[key] = prev ? mergeHome(prev, next) : next;
    } else if (key === RULE) {
      // A new installation may have initialized this marker before restoration.
      records[key] = prev && Object.keys(local.history).length ? String(Math.min(+prev, +value)) : value;
    } else if (key.startsWith(PLAN)) {
      const rk = REPORT + key.slice(PLAN.length);
      const oldReport = local.records[rk];
      if (oldReport && !equal(oldReport, incoming.records[rk])) hold(key, value);
      else if (!prev) records[key] = value;
      else if (!oldReport && prev.changes.length < value.changes.length &&
          equal(prev.changes, value.changes.slice(0, prev.changes.length))) records[key] = value;
      else if (!(prev.changes.length > value.changes.length &&
          equal(value.changes, prev.changes.slice(0, value.changes.length)))) hold(key, value);
    } else if (prev === undefined) records[key] = value;
    else if (key.startsWith(REPORT) || key.startsWith(RESUME)) hold(key, value);
  }
  for (const [path, meta] of Object.entries(incoming.training)) {
    const existing = local.training[path];
    if (existing && !equal(existing, meta)) hold("training:" + path, meta);
  }
  for (const { key, value } of incoming.held) {
    const current = key.startsWith("training:") ? (local.training[key.slice(9)] || incoming.training[key.slice(9)]) : records[key];
    if (!equal(current, value)) hold(key, value);
  }
  return { records, held };
}
function receiptHeads(key, receipt, history) {
  // When importing earlier answers, re-anchor a previously verified pass to
  // the new first row. Never create a pass from correct answers alone.
  const path = key.slice(PASS.length) + "/questions.html";
  const heads = {};
  for (const level of Object.keys(receipt.historyHeads)) {
    const name = HISTORY + path + (level === "basic" ? "" : ":" + level);
    const current = history[name] || [], earlier = history[extensionlessKey(name)] || [];
    const first = earlier.concat(current).sort(byTime)[0];
    if (!first) return null;
    const head = row => [row.at ?? null, row.kind, row.questionId ?? null];
    heads[level] = { next: head(first), original: current.length ? head(current[0]) : null };
  }
  return heads;
}
const byTime = (a, b) => Date.parse(a.at) - Date.parse(b.at) || 0;
function updatePasses(records, local, incoming, history) {
  for (const [key, value] of Object.entries(records)) {
    if (!key.startsWith(PASS)) continue;
    const before = receiptHeads(key, value, (local.records[key] ? local : incoming).history);
    const after = receiptHeads(key, value, history);
    if (!before || !after || !Object.entries(before).every(([level, h]) =>
      equal(value.historyHeads[level], h.next) || equal(value.historyHeads[level], h.original))) {
      if (!local.records[key]) delete records[key];
      continue;
    }
    const heads = Object.fromEntries(Object.entries(after).map(([k, h]) => [k, h.next]));
    if (!equal(heads, value.historyHeads)) records[key] = { ...value, historyHeads: heads };
  }
}

export async function prepareTransfer(rawFile, storage = localStorage, root = site) {
  const incoming = parseTransfer(rawFile);
  const before = await snapshot(storage, root), local = before.data;
  const { result, added, repeated } = additions(local.history, incoming.history);
  const { records, held } = joinRecords(local, incoming, root);
  const history = { ...local.history }, writes = new Map(), training = new Map();
  for (const [key, rows] of result) {
    history[key] = (history[key] || []).concat(rows).sort(byTime);
    if (!isTraining(key)) writes.set(key, json(history[key]));
  }
  updatePasses(records, local, incoming, history);
  let reports = 0, plans = 0;
  for (const [key, value] of Object.entries(records)) {
    if (equal(value, local.records[key])) continue;
    if (key.startsWith(REPORT)) reports++;
    if (key.startsWith(PLAN)) plans++;
    writes.set(key, [RULE, GRADE].includes(key) ? value : json(value));
  }
  if (held.length > local.held.length) writes.set(HELD, json(held));
  for (const [path, meta] of Object.entries(incoming.training)) {
    const key = HISTORY + path;
    if (!result.has(key) && local.training[path]) continue;
    const tail = before.tails.get(path) || { extra: [], checkpoints: {
      offset: 0, source: { count: 0, hash: await calculationFingerprint([]) }
    } };
    training.set(path, { ...tail, meta: local.training[path] || meta,
      fresh: result.get(key) || [], combined: history[key] || [] });
  }
  const conflicts = held.slice(local.held.length);
  const stats = { added, repeated, reports, plans, conflicts, exportedAt: incoming.exportedAt,
    changes: writes.size + training.size };
  let used = false;
  return { ...stats, async commit() {
    check(!used, changed);
    used = true;
    if (!stats.changes) return;
    await apply(before, writes, training, storage, root);
  } };
}

// Commit only against the exact previewed state. Native IDB keys and migration
// checkpoints belong to the receiving device. Do not copy IDs from another DB.
async function apply(before, writes, training, storage, root) {
  const applied = [];
  function saveLocal() {
    unchanged(before.raw, storage, root);
    // Write growth last so that rollback first frees any newly used quota.
    const delta = ([key, value]) => value.length - (before.raw.get(key)?.length || 0);
    for (const [key, value] of [...writes].sort((a, b) => delta(a) - delta(b))) {
      const name = localKey(key, root);
      check(storage.getItem(name) === (before.raw.get(key) ?? null), changed);
      storage.setItem(name, value);
      applied.push([name, before.raw.get(key), value]);
    }
  }
  try {
    if (!training.size && !before.books.size) return saveLocal();
    await calculationTransfer("readwrite", async (catalog, rows, tx) => {
      const current = readBooks(catalog, rows, root);
      check(current.size === before.books.size && [...current].every(([path, entry]) =>
        equal(entry.book, before.books.get(path)?.book)), changed);
      for (const [path, update] of training) {
        const old = current.get(path)?.book;
        const { extra, checkpoints, fresh, combined, meta } = update;
        const book = { ...(old || { ...bookMeta(meta), path: root + path, seq: 0 }), ...checkpoints };
        if (!old) book.id = await tx.request(tx.books.add(book));
        for (const row of extra) tx.events.add({ ...row, book: book.id }, [book.id, ++book.seq]);
        for (const value of fresh) tx.events.add({ value, book: book.id }, [book.id, ++book.seq]);
        check(book.seq === combined.length, changed);
        for (const [id, count] of tx.summarize(combined)) tx.summaries.put(count, [book.id, id]);
        await tx.request(tx.books.put(book));
      }
      // Synchronous quota errors here also abort the enclosing IDB write.
      saveLocal();
    });
  } catch (error) {
    let failed = false;
    for (const [name, old, value] of applied.reverse()) {
      try {
        if (storage.getItem(name) !== value) { failed = true; continue; }
        if (old === undefined) storage.removeItem(name);
        else storage.setItem(name, old);
      } catch { failed = true; }
    }
    check(!failed, "一部の記録を元に戻せませんでした。ファイルを保管して記録を確認してください。");
    throw error;
  }
  try {
    const channel = new BroadcastChannel("classroom-calculation");
    for (const path of training.keys()) channel.postMessage(root + path);
    channel.close();
  } catch { /* The database has committed. */ }
}
