// Loaded only by calculation-training cards and their lists. Other practice
// histories, rule start and lesson receipts keep their existing storage.
import { calculationId, calculationProgress, calculationResume, recognitionState,
  normalizeQuestionPath, lessonHistoryKey, extensionlessKey, matchesHistoryKey }
  from "./question-progress.js?v=history-unification-1";

const database = "classroom-calculation";
const stores = ["books", "events", "summaries"];
const bookRange = (id, first = 1) => IDBKeyRange.bound([id, first], [id, []]);
const summaryRange = id => IDBKeyRange.bound([id, ""], [id, []]);
const batchSize = 200;

function request(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function connect() {
  const open = indexedDB.open(database, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore("books", { keyPath: "id", autoIncrement: true })
      .createIndex("path", "path", { unique: true });
    // The raw record lives unmodified inside its envelope. The primary key
    // [book, sequence] is the append cursor, not the order of learning.
    db.createObjectStore("events").createIndex("byQuestion", ["book", "value.questionId"]);
    db.createObjectStore("summaries");
  };
  const db = await request(open);
  db.onversionchange = () => db.close();
  return db;
}

// Await only IDB requests in the callback. Abort even on synchronous failures
// (e.g. cloning a value), and never publish state on a request's success alone.
async function transact(db, mode, perform) {
  const tx = db.transaction(stores, mode, { durability: "strict" });
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("履歴の更新が中断されました。"));
  });
  // A request can fail before the callback returns its promise.
  done.catch(() => {});
  try {
    const result = await perform(...stores.map(name => tx.objectStore(name)));
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* already closed */ }
    await done.catch(() => {});
    throw error;
  }
}

function check(ok) {
  if (!ok) throw new Error("学習履歴の照合に失敗しました。");
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const main = e => e && typeof e.questionId === "string" && (e.role == null || e.role === "main") &&
  ["wrong", "correct", "reveal"].includes(e.kind);

// A legacy tab can publish an earlier answer after a newer IDB commit.
// Keep source metadata outside the answer itself. At the same millisecond
// replay the legacy stream first, retaining the order within each stream.
const legacyRows = new WeakSet();
function readEvent({ value, source, extensionlessSource }) {
  if (source !== undefined || extensionlessSource !== undefined) legacyRows.add(value);
  return value;
}

function byAnswerTime(a, b) {
  // An undated legacy answer has no reliable time to move it past its
  // neighbours. As for ties, retain its order within the source.
  const delta = Date.parse(a.at) - Date.parse(b.at);
  return delta || Number(legacyRows.has(b)) - Number(legacyRows.has(a));
}

function countRecord(previous, entry) {
  const count = previous || { id: entry.questionId, correct: false, wrong: 0, reveals: 0 };
  if (entry.kind === "reveal") return { ...count, reveals: count.reveals + 1 };
  return { ...count, correct: count.correct || entry.kind === "correct",
    wrong: count.wrong + Number(entry.kind === "wrong") };
}

function summarize(rows) {
  const sums = new Map();
  rows.forEach(e => {
    if (main(e)) sums.set(e.questionId, countRecord(sums.get(e.questionId), e));
  });
  return sums;
}

function readLegacy(raw) {
  const rows = raw === null ? [] : JSON.parse(raw);
  check(Array.isArray(rows) && rows.every(e => e && typeof e === "object" && !Array.isArray(e)));
  return rows;
}

async function fingerprint(rows) {
  const bytes = new TextEncoder().encode(JSON.stringify(rows));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(".");
}

function verifyImport(rows, copies, sums, startedAt, field) {
  const imported = copies.filter(x => x[field] !== undefined);
  check(imported.length === rows.length);
  check(imported.every((x, i) => x[field] === i && same(x.value, rows[i])));
  // Compare original fields in source order above, then verify the two
  // independent views in the same time order used for recognition.
  const expected = copies.map(x => x[field] === undefined ? readEvent(x) : rows[x[field]]);
  for (const row of rows) legacyRows.add(row);
  expected.sort(byAnswerTime);
  const actual = copies.map(readEvent).sort(byAnswerTime);
  const counts = summarize(expected);
  check(counts.size === sums.length && sums.every(s => same(s, counts.get(s.id))));
  const ids = [...counts.keys()];
  const before = calculationProgress(ids, expected, startedAt);
  const after = calculationProgress(ids, actual, startedAt);
  check(same([...before.correct], [...after.correct]) && same([...before.review], [...after.review]) &&
    same(before.last, after.last));
  const group = events => {
    const byId = new Map(ids.map(id => [id, []]));
    for (const e of events) if (main(e)) byId.get(e.questionId).push(e);
    return byId;
  };
  const a = group(expected), b = group(actual);
  for (const id of ids) check(same(recognitionState(a.get(id), id, startedAt),
    recognitionState(b.get(id), id, startedAt)));
}

const lookup = (books, path) => request(books.index("path").get(path));

// Legacy pages may still append after cutover. The source array position,
// never the timestamp or answer, identifies one imported event. A changed or
// truncated prefix is ambiguous and must not replace the authoritative log.
// Keep the existing .html checkpoint unchanged. Each localStorage key is
// append-only independently, even if the other tab appends an older answer.
async function importLegacy(db, path, startedAt, lastRaw, extensionless = false) {
  const primary = lessonHistoryKey(path);
  const key = extensionless ? extensionlessKey(primary) : primary;
  const field = extensionless ? "extensionlessSource" : "source";
  for (;;) {
    const raw = localStorage.getItem(key);
    if (raw === lastRaw) return raw;
    const rows = readLegacy(raw);
    const bookBefore = await transact(db, "readonly", books => lookup(books, path));
    const previous = extensionless ? bookBefore?.extensionless : bookBefore;
    if (extensionless && raw === null && !previous) return raw;
    const hash = await fingerprint(rows);
    const prefix = previous?.pending || previous?.source;
    if (prefix) {
      check(rows.length >= prefix.count);
      check(prefix.hash === (prefix.count === rows.length ? hash : await fingerprint(rows.slice(0, prefix.count))));
    }
    if (!previous?.pending && previous?.source?.hash === hash) return raw;
    let expectedOffset = previous?.offset || 0;
    // A stale tab must reread the checkpoint inside each write transaction.
    // An aborted batch rolls back both its records and the offset.
    while (true) {
      const result = await transact(db, "readwrite", async (books, events, sums) => {
        let book = await lookup(books, path);
        if (!book) {
          book = { path, seq: 0, offset: 0, rounds: { normal: 0, review: 0 },
            resume: calculationResume(path) };
          // A full localStorage can prevent the shared transition marker from
          // being created. Pin the same cutoff here for new training attempts.
          if (startedAt == null && localStorage.getItem("classroom:recognition-rule-start:v1") === null) {
            book.ruleStart = Date.now();
          }
          book.id = await request(books.add(book));
        }
        const cursor = extensionless ? (book.extensionless ??= { offset: 0 }) : book;
        if (cursor.source?.hash === hash && !cursor.pending) return "done";
        if (cursor.offset !== expectedOffset || (cursor.pending && cursor.pending.hash !== hash &&
            !same(cursor.pending, previous?.pending))) return "changed";
        const end = Math.min(rows.length, cursor.offset + batchSize);
        const batch = rows.slice(cursor.offset, end);
        const ids = [...new Set(batch.filter(main).map(e => e.questionId))];
        const counts = new Map(await Promise.all(ids.map(async id =>
          [id, await request(sums.get([book.id, id]))])));
        for (const value of batch) {
          events.add({ book: book.id, [field]: cursor.offset++, value }, [book.id, ++book.seq]);
          if (main(value)) counts.set(value.questionId, countRecord(counts.get(value.questionId), value));
        }
        for (const [id, count] of counts) sums.put(count, [book.id, id]);
        cursor.pending = { count: rows.length, hash };
        if (end === rows.length) {
          const [all, saved] = await Promise.all([request(events.getAll(bookRange(book.id))),
            request(sums.getAll(summaryRange(book.id)))]);
          check(all.length === book.seq);
          verifyImport(rows, all, saved, book.ruleStart ?? startedAt, field);
          cursor.source = cursor.pending;
          delete cursor.pending;
        }
        books.put(book);
        return cursor.pending ? end : "done";
      });
      if (result === "changed") break;
      if (result === "done") {
        if (raw === localStorage.getItem(key)) return raw;
        break;
      }
      expectedOffset = result;
    }
  }
}

// Keep only this book's records in memory. Replay new sequence numbers on
// notifications; re-evaluate recognition only for IDs touched by that suffix.
export function applyCalculationEvents(state, records, active, startedAt, saved) {
  const correct = new Set(state?.correct), review = new Map(state?.review);
  const history = new Map(state?.history), counts = new Map(state?.counts);
  const older = state?.older.slice() || [];
  const added = new Map();
  let last = state?.last || null;
  for (const e of records) {
    if (!active.has(e.questionId)) { older.push(e); continue; }
    if (!main(e)) continue;
    const id = e.questionId;
    if (!added.has(id)) added.set(id, []);
    added.get(id).push(e);
    if (!saved) counts.set(id, countRecord(counts.get(id), e));
    if (e.kind !== "reveal" && (!last || byAnswerTime(last, e) <= 0)) last = e;
  }
  if (saved) for (const s of saved) if (active.has(s.id)) counts.set(s.id, s);
  for (const [id, tail] of added) {
    const rows = (history.get(id) || []).concat(tail).sort(byAnswerTime);
    history.set(id, rows);
    const s = counts.get(id);
    check(s);
    if (s.correct) correct.add(id);
    if (s.wrong) {
      const mark = recognitionState(rows, id, startedAt);
      if (mark.recognized) review.delete(id);
      else review.set(id, mark.waitUntil);
    }
  }
  return { correct, review, history, counts, older, last };
}

// A new round invalidates an old tab's bookmark, never its submitted answer.
// Two writers in the same round merge solved IDs in transaction order.
export function mergeBookmark(saved, action, correct) {
  const ids = Array.isArray(saved?.correctIds) ? saved.correctIds : [];
  const done = new Set(ids.filter(id => correct.has(id)));
  if (action.reset) {
    if (action.reset === true) done.clear();
    else for (const id of action.reset) done.delete(id);
  }
  if (action.solved) done.add(action.solved);
  return done;
}

export async function openCalculation(path, ids, startedAt) {
  path = normalizeQuestionPath(path);
  const lesson = calculationId(path);
  check(lesson && ids.length && ids.every(id => id.startsWith(lesson + "-") && /^M[1-9]\d*$/.test(id.slice(lesson.length + 1))));
  const active = new Set(ids);
  check(active.size === ids.length);
  const db = await connect();
  let book, state, lastRaw, lastExtensionless;
  let queue = Promise.resolve();
  let changes;
  try { changes = new BroadcastChannel(database); } catch { /* focus/pageshow also refresh */ }

  async function update(action) {
    const { entry, mode } = action || {};
    const result = await transact(db, action ? "readwrite" : "readonly", async (books, events, sums) => {
      const current = await lookup(books, path);
      check(current && !current.pending && !current.extensionless?.pending && current.source);
      const offset = book?.seq || 0;
      check(current.seq >= offset && (!book || current.id === book.id));
      const [tail, saved] = await Promise.all([
        current.seq > offset ? request(events.getAll(bookRange(current.id, offset + 1))) : [],
        !book ? request(sums.getAll(summaryRange(current.id))) : null,
      ]);
      check(tail.length === current.seq - offset);
      const values = tail.map(readEvent);
      if (entry) {
        check(main(entry) && active.has(entry.questionId));
        events.add({ book: current.id, value: entry }, [current.id, ++current.seq]);
        values.push(entry);
      }
      const next = !state || values.length ?
        applyCalculationEvents(state, values, active, current.ruleStart ?? startedAt, saved) : state;
      if (entry) sums.put(next.counts.get(entry.questionId), [current.id, entry.questionId]);
      let plan;
      if (action) {
        if (action.round === current.rounds[mode] && action.plan) {
          const done = mergeBookmark(current.resume[mode], action, next.correct);
          plan = action.plan(next, done);
          current.resume[mode] = plan.finished ? { finished: true, correctIds: [...done] } :
            { finished: false, nextId: plan.nextId, correctIds: [...done] };
          if (plan.finished || action.reset) current.rounds[mode]++;
        }
        books.put(current);
      }
      return { current, next, plan };
    });
    book = result.current;
    state = result.next;
    // Transactions are already committed. A closed notification channel must
    // never cause a retry that would duplicate a saved answer.
    if (action) {
      try { changes?.postMessage(path); } catch { /* re-read on focus */ }
    }
    return result.plan;
  }

  function enqueue(operation) {
    const next = queue.then(operation);
    queue = next.catch(() => {});
    return next;
  }
  async function sync() {
    const raw = await importLegacy(db, path, startedAt, lastRaw);
    const short = await importLegacy(db, path, startedAt, lastExtensionless, true);
    await update();
    lastRaw = raw;
    lastExtensionless = short;
  }
  function close() { changes?.close(); db.close(); }
  try { await sync(); } catch (error) { close(); throw error; }

  return {
    get data() { return state; },
    get ruleStart() { return book.ruleStart ?? startedAt; },
    get resume() { return book.resume; },
    round(mode) { return book.rounds[mode]; },
    commit(action) { return enqueue(() => update(action)); },
    sync(legacy = false) { return enqueue(() => legacy ? sync() : update()); },
    watch(refresh) {
      if (changes) changes.onmessage = event => { if (event.data === path) refresh(false); };
      window.addEventListener("storage", event => {
        if (matchesHistoryKey(event.key, lessonHistoryKey(path))) refresh(true);
      });
      window.addEventListener("pageshow", event => { if (event.persisted) refresh(true); });
      window.addEventListener("focus", () => refresh(true));
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") refresh(true);
      });
    },
    close,
  };
}

// The transfer module uses the same schema, transaction boundaries and counts.
// A read on a fresh device must not create the database just to show a preview.
export async function calculationTransfer(mode, callback) {
  if (mode === "readonly" && indexedDB.databases &&
      !(await indexedDB.databases()).some(db => db.name === database)) return callback([], []);
  const db = await connect();
  try {
    return await transact(db, mode, async (books, events, summaries) => {
      const [catalog, rows] = await Promise.all([request(books.getAll()), request(events.getAll())]);
      return callback(catalog, rows, { books, events, summaries, request, summarize });
    });
  } finally { db.close(); }
}
export { fingerprint as calculationFingerprint };
