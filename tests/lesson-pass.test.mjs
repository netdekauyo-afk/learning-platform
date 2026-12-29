import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createLessonPassTracker, lessonHistoryKey, readLessonPass } from "../assets/numbas/lesson-pass.js";
import { calculationId, calculationResumeKey, isRecognizedCorrect, mainQuestionSet, mainSetHistory,
  normalizeQuestionPath, readQuestionHistory, RECOGNITION_WAIT_MS as wait } from "../assets/numbas/question-progress.js";

const start = Date.UTC(2026, 10, 26);
const ruleKey = "classroom:recognition-rule-start:v1";
const exam = await readFile(new URL("../junior-high/grade-1/math/lessons/m1-l009/m1-l009.exam", import.meta.url), "utf8");
const { lessonId, ids } = mainQuestionSet(JSON.parse(exam.replace(/^\s*\/\/[^\n]*\r?\n/, "")));
const lesson = {
  lessonId,
  pathname: "/learning-platform/junior-high/grade-1/math/lessons/m1-l009/questions.html",
  slots: ids.map((questionId) => ({ level: "basic", questionId })),
};
const legacy = {
  lessonId: "m1-l001",
  pathname: lesson.pathname.replace(lessonId, "m1-l001"),
  slots: ["basic", "standard", "advanced"].map((level) => ({ level, questionId: null })),
};
const key = (descriptor = lesson, level = "basic") => lessonHistoryKey(descriptor.pathname, level);
const passKey = (descriptor = lesson) => "classroom:lesson-pass:v1:" + descriptor.pathname.replace(/\/questions\.html$/, "");
const at = (offset) => new Date(start + offset).toISOString();
const event = (kind, offset, questionId) => ({ kind, at: at(offset), ...(questionId ? { questionId } : {}) });
const threeMains = () => ids.map((id, index) => event("correct", index + 1, id));

function fixture({ descriptor = lesson, initial = {}, locks = { request: async (_, save) => save() } } = {}) {
  const values = new Map(Object.entries({ [ruleKey]: String(start), ...initial }));
  const writes = [];
  const storage = {
    getItem: (k) => values.get(k) ?? null,
    setItem(k, value) {
      writes.push(k);
      values.set(k, String(value));
    },
  };
  const options = { storage, locks };
  const tracker = createLessonPassTracker(descriptor, options);
  return {
    values, writes, storage, options, tracker,
    put: (rows, level = "basic") => values.set(key(descriptor, level), JSON.stringify(rows)),
    read: (input = descriptor) => readLessonPass(input, options),
    record: () => JSON.parse(values.get(passKey(descriptor)) ?? "null"),
    async submit(row, level = "basic", betweenReads = () => {}) {
      const before = tracker.capture();
      const source = key(descriptor, level);
      const records = [...JSON.parse(storage.getItem(source) ?? "[]"), row];
      storage.setItem(source, JSON.stringify(records));
      betweenReads();
      return tracker.afterSave(before, { key: source, level, records });
    },
  };
}

test("末尾の /questions だけを正規化し、配信先の接頭辞・難易度・教材の区別を維持する", () => {
  for (const root of ["", "/learning-platform"]) {
    const path = root + "/elementary/grade-5/calculation-training/chapters/em5-ct002/questions";
    assert.equal(calculationId(path), "em5-ct002");
    assert.equal(calculationId(path.replace("grade-5", "grade-4")), null);
    assert.equal(calculationResumeKey(path), calculationResumeKey(path + ".html"));
    for (const level of ["basic", "standard", "advanced"]) {
      assert.equal(lessonHistoryKey(path, level), lessonHistoryKey(path + ".html", level));
    }
    assert.equal(normalizeQuestionPath(path), path + ".html");
    for (const other of [path + ".html", path + "/", path + ".exam", path + "/notes", root + "/myquestions"]) {
      assert.equal(normalizeQuestionPath(other), other);
    }
  }
});

test("両URLの履歴を時刻順に参照し、既存の初回合格と補助の区別を保つ", async () => {
  const short = { ...lesson, pathname: lesson.pathname.slice(0, -5) };
  const f = fixture();
  for (const row of threeMains()) await f.submit(row);
  const legacyKey = key().slice(0, -5);
  f.values.set(legacyKey, JSON.stringify([event("wrong", 0, ids[0])]));
  f.values.set(legacyKey + ":support", JSON.stringify([event("correct", wait, ids[0])]));
  assert.equal(f.read(short).recognizedCount, 2);
  assert.equal(f.read(short).firstPassedAt, at(3));
  assert.equal(readQuestionHistory(key() + ":support", f.storage).length, 1);
  f.put([...threeMains(), event("correct", wait, ids[0])]);
  assert.equal(f.read(short).currentlyPassed, true);
  assert.deepEqual(f.read(short), f.read());
  assert.equal(await createLessonPassTracker(short, f.options).restore(), false);
  assert.equal(f.writes.filter(k => k === passKey()).length, 1);
  assert.equal(JSON.parse(f.values.get(legacyKey)).length, 1);
});

test("拡張子なしの移動前の章から対象IDだけを引き継ぐ", () => {
  const f = fixture();
  const path = lesson.pathname.slice(0, -5);
  const oldKey = key().replace("/lessons/m1-l009/questions.html", "/chapters/chapter-1/questions");
  const historyFrom = "m1-c001-M3";
  f.values.set(oldKey, JSON.stringify([event("correct", 1, historyFrom), event("wrong", 2, "m1-c001-M4")]));
  const set = { lessonId, mains: [{ id: ids[1], historyFrom }] };
  assert.deepEqual(mainSetHistory([], set, path, f.storage).map(r => r.questionId), [ids[1]]);
});

test("第9時限の認定を0〜3枠まで計算し、3つ目を保存した時刻だけ記録する", async () => {
  const f = fixture();
  f.put([
    event("correct", -10),
    { ...event("correct", -9, ids[1]), lessonId: "m1-l032" },
    { ...event("correct", -8, ids[2]), role: "supplement" },
  ]);
  f.values.set(key() + ":support", JSON.stringify([event("correct", -1, ids[2] + "-S1")]));
  assert.equal(f.read().recognizedCount, 0);
  assert.equal(await f.tracker.restore(), false);

  // A fresh history gives a provable first pass.
  f.values.delete(key());
  for (const [index, row] of threeMains().entries()) {
    assert.equal(await f.submit(row), index === 2);
    const state = f.read();
    assert.equal(state.lessonId, "m1-l009");
    assert.equal(state.recognizedCount, index + 1);
    assert.equal(state.currentlyPassed, index === 2);
    assert.equal(state.hasPassed, index === 2);
    assert.equal(state.firstPassedAt, index === 2 ? row.at : null);
  }
  assert.deepEqual(f.record(), { firstPassedAt: at(3), historyHeads: { basic: [at(1), "correct", ids[0]] } });
  assert.deepEqual(JSON.parse(f.storage.getItem(key())), threeMains());
  assert.equal(f.writes.filter((k) => k === passKey()).length, 1);
});

test("重複正答や補助だけで別の枠を満たさず、中学の2問・章練習・不正な授業IDは対象外", async () => {
  const f = fixture();
  f.put(Array(3).fill(event("correct", 1, ids[0])));
  f.values.set(key() + ":support", JSON.stringify(threeMains()));
  assert.equal(f.read().recognizedCount, 1);
  assert.equal(await f.tracker.afterSave(f.tracker.capture(), {
    key: key() + ":support", level: "basic", records: threeMains(),
  }), false);
  for (const descriptor of [
    { ...lesson, slots: lesson.slots.slice(0, 2) },
    { ...lesson, slots: Array(3).fill(lesson.slots[0]) },
    { ...lesson, pathname: lesson.pathname.replace("/lessons/", "/chapters/") },
    { ...lesson, lessonId: "m1-l010" },
    { ...lesson, slots: [lesson.slots[0], lesson.slots[1], { level: "basic", questionId: "m1-l010-M3" }] },
  ]) {
    assert.equal(f.read(descriptor).status, "out-of-scope");
    assert.equal(createLessonPassTracker(descriptor, f.options), null);
  }
  assert.equal(f.record(), null);
});

test("legacy difficulty cannot grant current pass", () => {
  const f = fixture({ descriptor: legacy });
  for (const [index, { level }] of legacy.slots.entries()) f.put([event("correct", index + 1)], level);
  assert.equal(f.tracker, null);
  assert.equal(f.read().status, "out-of-scope");
  assert.equal(f.read().currentlyPassed, null);
  assert.equal(f.read().hasPassed, false);
  assert.equal(f.record(), null);
});

test("誤答で現在の合格が崩れても、再読込みと24時間後の再認定で初回実績を保持する", async () => {
  const f = fixture();
  for (const row of threeMains()) await f.submit(row);
  const original = f.record();
  await f.submit(event("wrong", 10, ids[2]));
  await f.submit(event("reveal", 11, ids[2]));
  await f.submit(event("correct", wait + 9, ids[2]));
  assert.equal(f.read().recognizedCount, 2);
  assert.equal(f.read().currentlyPassed, false);
  assert.equal(f.read().hasPassed, true);
  assert.equal(readLessonPass(lesson, { ...f.options, now: start + wait + 100 }).currentlyPassed, false);
  assert.equal(await createLessonPassTracker(lesson, f.options).restore(), false);
  await f.submit(event("correct", wait + 10, ids[2]));
  await f.submit(event("reveal", wait + 11, ids[2]));
  assert.equal(f.read().currentlyPassed, true);
  assert.deepEqual(f.record(), original);
  assert.equal(f.writes.filter((k) => k === passKey()).length, 1);
});

test("待機中の正解は数えず、認定が一度も成立していない枠の再送で初回日時を確定できる", async () => {
  const f = fixture();
  await f.submit(event("reveal", 10, ids[2]));
  await f.submit(event("wrong", 11, ids[2]));
  await f.submit(event("correct", 12, ids[2]));
  await f.submit(event("correct", 13, ids[0]));
  await f.submit(event("correct", 14, ids[1]));
  assert.equal(f.read().recognizedCount, 2);
  assert.equal(f.record(), null);
  assert.equal(await f.submit(event("correct", 10 + wait, ids[2])), true);
  assert.equal(f.record().firstPassedAt, at(10 + wait));
});

test("旧履歴の3つの○は読取時に導出し、復元しても日時は推測しない", async () => {
  const f = fixture();
  f.values.delete(ruleKey);
  const old = ids.map((id) => ({ questionId: id, kind: "correct" }));
  f.put(old);
  assert.deepEqual(f.read(), {
    lessonId, status: "ok", recognizedCount: 3, currentlyPassed: true,
    hasPassed: true, firstPassedAt: null, persisted: false,
  });
  assert.equal(f.values.has(ruleKey), false);
  assert.equal(f.writes.length, 0);
  assert.equal(await f.tracker.restore(), true);
  assert.equal(f.read().persisted, true);
  assert.equal(f.record().firstPassedAt, null);
  assert.deepEqual(JSON.parse(f.storage.getItem(key())), old);
  assert.equal(f.values.has(ruleKey), false);
  assert.equal(await createLessonPassTracker(lesson, f.options).restore(), false);
  assert.equal(f.writes.filter((k) => k === passKey()).length, 1);
});

test("復元前に誤答を保存したときは、保存直前にすでに揃っていた3枠を記録する", async () => {
  const f = fixture();
  f.put(threeMains());
  assert.equal(await f.submit(event("wrong", 10, ids[0])), true);
  assert.equal(f.read().currentlyPassed, false);
  assert.equal(f.read().hasPassed, true);
  assert.equal(f.record().firstPassedAt, null);
});

test("過去の認定、別方式の履歴、他の難易度の同時更新があれば日時を確定しない", async () => {
  const earlier = fixture();
  earlier.put([...threeMains(), event("wrong", 10, ids[2])]);
  assert.equal(await earlier.submit(event("correct", wait + 10, ids[2])), true);
  assert.equal(earlier.record().firstPassedAt, null);

  const previousMode = fixture();
  previousMode.put(threeMains().slice(0, 2));
  previousMode.put([event("correct", -5)], "standard");
  assert.equal(await previousMode.submit(threeMains()[2]), true);
  assert.equal(previousMode.record().firstPassedAt, null);


});

test("壊れた履歴は取得不可、不正な認定開始時刻は既存の読取と一致する", async () => {
  const f = fixture();
  assert.equal(f.read().recognizedCount, 0);
  assert.equal(f.read().hasPassed, false);
  f.values.set(key(), "{broken");
  assert.equal(f.read().status, "unavailable");
  assert.equal(f.read().recognizedCount, null);
  assert.equal(f.read().hasPassed, null);
  assert.equal(await f.tracker.restore(), false);
  const history = [...threeMains(), event("wrong", 10, ids[2]), event("correct", 11, ids[2])];
  f.put(history);
  f.values.set(ruleKey, "bad start");
  const expected = ids.filter((id) => isRecognizedCorrect(history, id, null)).length;
  assert.equal(f.read().recognizedCount, expected);
  assert.equal(await f.tracker.restore(), true);
  const receipt = f.storage.getItem(passKey());
  f.values.set(key(), "{}");
  assert.equal(f.read().hasPassed, null);
  assert.equal(await f.tracker.restore(), false);
  assert.equal(f.storage.getItem(passKey()), receipt);
  assert.equal(readLessonPass(lesson, { storage: { getItem() { throw Error("access denied"); } } }).status, "unavailable");
});

test("履歴の先頭が残る一部欠損と、対象キーの空・置換・全消去を区別する", async () => {
  const f = fixture();
  f.put(threeMains());
  await f.tracker.restore();
  f.put(threeMains().slice(0, 1));
  assert.equal(f.read().currentlyPassed, false);
  assert.equal(f.read().hasPassed, true);
  assert.equal(f.read({ ...lesson, slots: lesson.slots.slice(0, 2) }).hasPassed, true);
  f.values.delete(key());
  assert.equal(f.read().hasPassed, false);
  f.put([]);
  assert.equal(f.read().hasPassed, false);
  for (const [index, id] of ids.entries()) await f.submit(event("correct", 101 + index, id));
  assert.equal(f.record().firstPassedAt, at(103));
  f.values.clear();
  assert.equal(f.read().hasPassed, false);
  assert.equal(f.record(), null);
});

test("旧難易度の実績は固定IDへの切替で保持し、根拠キーを消去すると失効する", async () => {
  const f = fixture({ descriptor: legacy });
  for (const [index, { level }] of legacy.slots.entries()) f.put([event("correct", index + 1)], level);
  f.values.set(passKey(legacy), JSON.stringify({ firstPassedAt: at(3), historyHeads: { basic: [at(1), "correct", null], standard: [at(2), "correct", null], advanced: [at(3), "correct", null] } }));
  const converted = { ...legacy, slots: ids.map((_, index) => ({ level: "basic", questionId: `m1-l001-M${index + 1}` })) };
  assert.equal(f.read(converted).recognizedCount, 0);
  assert.equal(f.read(converted).hasPassed, true);
  f.values.delete(key(legacy, "advanced"));
  assert.equal(f.read(converted).hasPassed, false);
});

test("同時に復元しても1件だけ保存し、履歴の消去後に古い処理から復活しない", async () => {
  const f = fixture();
  f.put(threeMains());
  let grant;
  const delayed = createLessonPassTracker(lesson, { ...f.options, locks: {
    request: (_, save) => new Promise((resolve) => { grant = () => resolve(save()); }),
  } });
  let pending = delayed.restore();
  await Promise.resolve();
  assert.equal(typeof grant, "function");
  assert.equal(await f.tracker.restore(), true);
  grant();
  assert.equal(await pending, false);
  assert.equal(f.writes.filter((k) => k === passKey()).length, 1);

  f.values.delete(passKey());
  pending = delayed.restore();
  await Promise.resolve();
  f.values.clear();
  grant();
  assert.equal(await pending, false);
  assert.equal(f.record(), null);
});

test("ロック待ちに誤答が追記されても、保存済みの成立履歴が残れば初回を保存する", async () => {
  let grant;
  const f = fixture({ locks: {
    request: (_, save) => new Promise((resolve) => { grant = () => resolve(save()); }),
  } });
  f.put(threeMains().slice(0, 2));
  const pending = f.submit(threeMains()[2]);
  await Promise.resolve();
  f.put([...threeMains(), event("wrong", 4, ids[2])]);
  assert.equal(typeof grant, "function");
  grant();
  assert.equal(await pending, true);
  assert.equal(f.read().currentlyPassed, false);
  assert.equal(f.record().firstPassedAt, at(3));
});

test("ロックが使えない環境と実績の保存失敗では既存の○と履歴を保つ", async () => {
  const fallback = fixture({ locks: null });
  fallback.put(threeMains().slice(0, 2));
  assert.equal(await fallback.submit(threeMains()[2]), true);
  assert.equal(fallback.record().firstPassedAt, null);
  const failing = fixture();
  failing.put(threeMains());
  const setItem = failing.storage.setItem;
  failing.storage.setItem = () => { throw Error("quota exceeded"); };
  assert.equal(await failing.tracker.restore(), false);
  assert.equal(failing.read().currentlyPassed, true);
  assert.equal(failing.record(), null);
  failing.storage.setItem = setItem;
  assert.equal(await failing.tracker.restore(), true);
  assert.equal(failing.record().firstPassedAt, null);
});

test("授業パス・ブラウザーごとの実績は独立し、学習ホーム設定を参照しない", async () => {
  const f = fixture();
  f.values.set("classroom-study-home-settings", JSON.stringify({ selected: "m1-l001" }));
  f.put(threeMains());
  await f.tracker.restore();
  const separateInstallation = { ...lesson, pathname: lesson.pathname.replace("/learning-platform/", "/different-installation/") };
  assert.equal(f.read(separateInstallation).hasPassed, false);
  assert.equal(fixture().read().hasPassed, false);
  f.values.delete("classroom-study-home-settings");
  assert.equal(f.read().hasPassed, true);
  assert.equal(f.writes.includes("classroom-study-home-settings"), false);
});

const pair = {
  lessonId: "em1-l009",
  pathname: "/learning-platform/elementary/grade-1/math/lessons/em1-l009/questions.html",
  slots: ["em1-l009-M1", "em1-l009-M2"].map(questionId => ({ level: "basic", questionId })),
};

test("小学校算数の2問は両方の○で合格し、再誤答と24時間後の再認定でも初回日時を保持する", async () => {
  const f = fixture({ descriptor: pair });
  const [a, b] = pair.slots.map(s => s.questionId);
  assert.equal(f.read().currentlyPassed, false);
  await f.submit(event("correct", 1, b));
  await f.submit(event("correct", 2, b));
  assert.equal(f.read().recognizedCount, 1);
  assert.equal(f.record(), null);
  await f.submit(event("correct", 3, a));
  assert.equal(f.read().currentlyPassed, true);
  assert.equal(f.read().firstPassedAt, at(3));
  await f.submit(event("wrong", 4, b));
  assert.equal(f.read().currentlyPassed, false);
  assert.equal(f.read().hasPassed, true);
  await f.submit(event("correct", wait + 3, b));
  assert.equal(f.read().currentlyPassed, false);
  await f.submit(event("correct", wait + 4, b));
  assert.equal(f.read().currentlyPassed, true);
  assert.equal(f.read().firstPassedAt, at(3));
});

test("小学校算数の既存の2問履歴を拡張子なしでも認識し、初回日時を推測しない", async () => {
  const f = fixture({ descriptor: pair });
  const rows = pair.slots.map((s, i) => event("correct", i, s.questionId));
  f.put(rows);
  assert.equal(f.read({ ...pair, pathname: pair.pathname.slice(0, -5) }).currentlyPassed, true);
  assert.equal(await f.tracker.restore(), true);
  assert.equal(f.record().firstPassedAt, null);
  assert.deepEqual(JSON.parse(f.storage.getItem(key(pair))), rows);
});

test("小学校の他教科、1問、重複ID、補助問題を2問構成の算数として扱わない", () => {
  for (const descriptor of [
    { ...pair, pathname: pair.pathname.replace("/math/", "/science/") },
    { ...pair, slots: pair.slots.slice(0, 1) },
    { ...pair, slots: [pair.slots[0], pair.slots[0]] },
    { ...pair, slots: [pair.slots[0], { level: "basic", questionId: "em1-l009-M1-S1" }] },
  ]) {
    assert.equal(readLessonPass(descriptor).status, "out-of-scope");
    assert.equal(createLessonPassTracker(descriptor), null);
  }
});
