import test from "node:test";
import assert from "node:assert/strict";
import { applyCalculationEvents, mergeBookmark, openCalculation } from "../assets/numbas/calculation-store.js";
import { calculationProgress, recognitionState, RECOGNITION_WAIT_MS } from "../assets/numbas/question-progress.js";

const start = Date.parse("2026-01-01T00:00:00Z");
const ids = ["em5-ct002-M4", "em5-ct002-M5", "em5-ct002-M6"];
const [a, b, c] = ids;
const event = (questionId, kind, ms) => ({ questionId, kind, at: new Date(start + ms).toISOString() });
const active = new Set(ids);

// Compare both the incremental path and reopening a persisted snapshot with
// the production history reader, including the exact 24-hour boundary.
function compare(events) {
  let state;
  for (let i = 0; i < events.length; i++) {
    const rows = events.slice(0, i + 1);
    const original = calculationProgress(ids, rows, start);
    state = applyCalculationEvents(state, [events[i]], active, start);
    const restored = applyCalculationEvents(null, rows, active, start, [...state.counts.values()]);
    assert.deepEqual(state, restored);
    assert.deepEqual(state.correct, original.correct);
    assert.deepEqual(state.review, original.review);
    assert.deepEqual(state.last, original.last);
  }
  return state;
}

test("即時訂正・再誤答・24時間境界で従来の認定と累計を維持する", () => {
  const day = RECOGNITION_WAIT_MS;
  const result = compare([event(a, "wrong", 0), event(a, "reveal", 1), event(a, "correct", 2),
    event(a, "wrong", 3), event(a, "correct", day - 1), event(a, "correct", day),
    event(a, "reveal", day + 5), event(a, "wrong", day + 10)]);
  assert.equal(result.correct.size, 1);
  assert.equal(result.counts.get(a).wrong, 3);
  assert.equal(result.counts.get(a).reveals, 2);
  assert.equal(result.review.get(a), start + 2 * day + 10);
});

test("旧認定・解答確認のみ・補助・廃止ID・同一内容の2行を区別する", () => {
  const old = event(a, "wrong", -300);
  const missing = event("em5-ct002-M9999", "correct", 3);
  const rows = [old, old, event(a, "correct", -10), event(b, "reveal", 0),
    { ...event(c, "wrong", 1), role: "supplement" }, missing, { kind: "wrong" }];
  const state = compare(rows);
  assert.deepEqual([...state.correct], [a]);
  assert.equal(state.review.size, 0);
  assert.equal(state.counts.get(a).wrong, 2);
  assert.equal(state.counts.has(c), false);
  assert.deepEqual(state.older, [missing, rows.at(-1)]);
});

test("別の固定IDの履歴配列を作り直さず、未確定の変更を元の状態に混ぜない", () => {
  const before = compare([event(a, "wrong", 0), event(b, "correct", 1)]);
  const after = applyCalculationEvents(before, [event(b, "wrong", 5)], active, start);
  assert.equal(after.history.get(a), before.history.get(a));
  assert.equal(after.counts.get(a), before.counts.get(a));
  assert.equal(before.history.get(b).length, 1);
  assert.equal(before.counts.get(b).wrong, 0);
  assert.equal(before.review.size, 1);
  assert.equal(after.review.size, 2);
});

test("同一周の正解を合算し、タブ別リセットと全問再挑戦を区別する", () => {
  const saved = { correctIds: [a, b, "old"] };
  assert.deepEqual(mergeBookmark(saved, { solved: c }, active), new Set(ids));
  assert.deepEqual(mergeBookmark(saved, { solved: a }, active), new Set([a, b]));
  assert.deepEqual(mergeBookmark(saved, { reset: [a] }, active), new Set([b]));
  assert.deepEqual(mergeBookmark(saved, { reset: true }, active), new Set());
  assert.deepEqual(saved.correctIds, [a, b, "old"]);
});

test("通常教材・別教材・重複IDはIndexedDBを開く前に除外する", async () => {
  const base = "/learning-platform/elementary/grade-5/";
  const path = base + "calculation-training/chapters/em5-ct002/questions.html";
  for (const [where, keys] of [[base + "math/lessons/em5-l001/questions.html", ids],
    [base + "math/chapters/em5-c001/questions.html", ids], [path, ["em5-ct003-M4"]],
    [path, [a, a]], [path, []]]) {
    await assert.rejects(openCalculation(where, keys, start), /照合/);
  }
});

// The old tab records first, but its storage notification can arrive after
// the new answer. Compare both the live view and a reopen with event order.
for (const [label, kind, delay] of [
  ["解答確認直後の正解は待機中", "reveal", 1000],
  ["誤答から24時間直前の正解は待機中", "wrong", RECOGNITION_WAIT_MS - 1],
  ["誤答から24時間ちょうどの正解は認定", "wrong", RECOGNITION_WAIT_MS],
  ["誤答から24時間を過ぎた正解は認定", "wrong", RECOGNITION_WAIT_MS + 1],
]) {
  test("旧タブの遅延取込後も" + label, () => {
    const older = event(a, kind, 0), answer = event(a, "correct", delay);
    const expected = [older, answer];
    const original = calculationProgress(ids, expected, start);
    const initial = applyCalculationEvents(null, [answer], active, start);
    const updated = applyCalculationEvents(initial, [older], active, start);
    const reopened = applyCalculationEvents(null, [answer, older], active, start, [...updated.counts.values()]);
    for (const state of [updated, reopened]) {
      assert.deepEqual(state.last, answer);
      assert.deepEqual(state.history.get(a), expected);
      assert.deepEqual(state.review, original.review);
      assert.deepEqual(state.correct, original.correct);
      assert.deepEqual(recognitionState(state.history.get(a), a, start),
        { recognized: delay >= RECOGNITION_WAIT_MS, waitUntil: delay >= RECOGNITION_WAIT_MS ? 0 : start + RECOGNITION_WAIT_MS });
    }
  });
}

test("別問の最新採点と待機の起点は遅れて届いた誤答や解答確認でずれない", () => {
  const first = event(a, "reveal", 0), mistake = event(a, "wrong", 1000);
  const latest = event(b, "correct", 3000);
  const initial = applyCalculationEvents(null, [latest], active, start);
  const state = applyCalculationEvents(initial, [mistake, first], active, start);
  assert.deepEqual(state.last, latest);
  assert.equal(state.review.get(a), start + RECOGNITION_WAIT_MS);
  assert.deepEqual(state.history.get(a), [first, mistake]);
  assert.deepEqual(initial.history.get(b), [latest]);
});

test("時刻のない旧正答を元の誤答より前に移さない", () => {
  const undated = { kind: "correct", questionId: a };
  const state = compare([event(a, "wrong", 0), undated]);
  assert.equal(state.review.size, 0);
  assert.deepEqual(state.last, undated);
});
