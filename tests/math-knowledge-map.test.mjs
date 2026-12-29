import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { curriculum, createKnowledgeMastery } from "../assets/math-knowledge-map.js";

const map = JSON.parse(await readFile(new URL("../assets/math-knowledge-map.json", import.meta.url), "utf8"));
const assess = createKnowledgeMastery(map);
const leaf = { level: "小項目" };
const required = (source, target) => [source, target, "必須", "未確認"];

test("実データで後続の時限合格からだけ必須前提を何段も遡り、直接習得を優先する", () => {
  const lessons = new Set(map.requiredLessons.M128);
  const states = assess(lessons);
  assert.equal(states.get("M128"), "習得済み");
  assert.equal(states.get("M123"), "推定習得済み");
  assert.equal(states.get("M107"), "推定習得済み"); // M107 → M123 → M128
  for (const id of map.requiredLessons.M123) lessons.add(id);
  assert.equal(assess(lessons).get("M123"), "習得済み");
  lessons.delete("m1-l060");
  assert.equal(assess(lessons).get("M128"), "未習得");
  assert.equal(assess(lessons).get("M107"), "推定習得済み");
  assert.equal(assess(new Set()).get("M107"), "未習得");
});

test("共有する時限と別の推定経路を現在の合格集合ごとに再評価する", () => {
  const lessons = new Set(["m1-l010"]);
  assert.equal(assess(lessons).get("M088"), "推定習得済み"); // M089 is directly mastered.
  lessons.add("m1-l009");
  assert.equal(assess(lessons).get("M088"), "習得済み");
  const twoRoots = new Set([...map.requiredLessons.M125, ...map.requiredLessons.M130]);
  assert.equal(assess(twoRoots).get("M124"), "推定習得済み");
  twoRoots.delete("m1-l051");
  assert.equal(assess(twoRoots).get("M124"), "推定習得済み");
  twoRoots.delete("m2-l018");
  assert.equal(assess(twoRoots).get("M124"), "未習得");
});

test("必須だけを逆に遡り、推奨・関連・順方向を経由しない", () => {
  const evaluate = createKnowledgeMastery({
    nodes: Object.fromEntries(["A", "B", "C", "D", "E", "F", "G"].map(id => [id, leaf])),
    requiredLessons: { D: ["lesson"] },
    prerequisites: [
      required("A", "B"), ["B", "C", "推奨", "確認済"], required("C", "D"),
      required("D", "E"), required("F", "G"),
    ],
    related: [["D", "G"]],
  });
  const states = evaluate(new Set(["lesson"]));
  assert.equal(states.get("C"), "推定習得済み");
  for (const id of ["A", "B", "E", "F", "G"]) assert.equal(states.get(id), "未習得");
});

test("1万段以上の必須関係・重複・循環で打ち切りや無限処理が起きない", () => {
  const ids = Array.from({ length: 12001 }, (_, index) => String(index));
  const edges = ids.slice(1).map((id, i) => required(ids[i], id));
  edges.push(required("1", "0"), required("1", "2"), required("X", "Y"), required("Y", "X"));
  const evaluate = createKnowledgeMastery({
    nodes: Object.fromEntries([...ids, "X", "Y"].map(id => [id, leaf])),
    requiredLessons: { [ids.at(-1)]: ["lesson"] },
    prerequisites: edges,
  });
  const states = evaluate(new Set(["lesson"]));
  assert.equal(states.get(ids.at(-1)), "習得済み");
  assert.ok(ids.slice(0, -1).every(id => states.get(id) === "推定習得済み"));
  assert.equal(states.get("X"), "未習得");
  assert.equal(states.get("Y"), "未習得");
});

test("中・大項目の集計と、上位項目を端点に持つ必須辺を区別する", () => {
  const evaluate = createKnowledgeMastery({
    nodes: {
      big: { level: "大項目" },
      mid: { level: "中項目", parentId: "big" },
      a: { ...leaf, parentId: "mid" },
      b: { ...leaf, parentId: "mid" },
      other: { level: "中項目", parentId: "big" },
      c: { ...leaf, parentId: "other" },
      end: leaf, beforeParent: leaf, beforeBlue: leaf,
      empty: { level: "中項目" },
    },
    requiredLessons: { a: ["la"], b: ["lb"], c: ["lc"], end: ["le"] },
    prerequisites: [
      required("a", "end"), required("mid", "end"),
      required("beforeParent", "mid"), required("beforeBlue", "other"),
    ],
  });
  const onlyEnd = evaluate(new Set(["le"]));
  assert.equal(onlyEnd.get("a"), "推定習得済み");
  assert.equal(onlyEnd.get("beforeParent"), "推定習得済み");
  assert.equal(onlyEnd.get("b"), "未習得"); // An edge to mid does not grant its children.
  assert.equal(onlyEnd.get("mid"), "未習得");
  const mixed = evaluate(new Set(["le", "lb", "lc"]));
  assert.equal(mixed.get("mid"), "推定習得済み");
  assert.equal(mixed.get("big"), "推定習得済み");
  assert.equal(mixed.get("beforeBlue"), "推定習得済み"); // other is blue by aggregation.
  assert.equal(mixed.get("empty"), "未習得");
  const all = evaluate(new Set(["le", "la", "lb", "lc"]));
  assert.equal(all.get("mid"), "習得済み");
  assert.equal(all.get("big"), "習得済み");
});

test("M332・M333は対応する3時限の全合格で直接習得する", () => {
  for (const [id, lessons] of Object.entries({
    M332: ["m1-l002", "m1-l003", "m1-l004"],
    M333: ["m1-l119", "m1-l124", "m1-l125"]
  })) {
    assert.deepEqual(map.requiredLessons[id], lessons);
    assert.equal(assess(new Set(lessons)).get(id), "習得済み");
    for (const missing of lessons) {
      const passed = new Set(Object.keys(map.lessons));
      passed.delete(missing);
      const states = assess(passed);
      for (let at = id; at; at = map.nodes[at].parentId) {
        assert.equal(states.get(at), "未習得", missing + " / " + at);
      }
    }
  }
});

import { readPublishedMainIds } from '../scripts/build-math-knowledge-map.mjs';
import { lessonHistoryKey } from '../assets/numbas/lesson-pass.js';

test('全公開時限の主問題IDが教材に一致する', async () => {
  for (const [id, lesson] of Object.entries(map.lessons)) {
    assert.deepEqual(lesson.mainIds ?? null, await readPublishedMainIds(id, lesson), id);
  }
});

test('全マップを実際の認定履歴から再計算し、旧難易度履歴は直接習得にしない', () => {
  const base = 'https://example.test/learning-platform/junior-high/math/';
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null };
  const start = Date.UTC(2026, 10, 26);
  values.set('classroom:recognition-rule-start:v1', String(start));
  const key = (lesson, level = 'basic') => lessonHistoryKey(new URL(lesson.materials.questions, base).pathname, level);
  const row = (questionId, kind = 'correct') => ({ questionId, kind, at: new Date(start + 1000).toISOString() });
  const passed = new Set();
  for (const [id, lesson] of Object.entries(map.lessons)) {
    if (!lesson.materials.questions) continue;
    if (lesson.mainIds) {
      values.set(key(lesson), JSON.stringify(lesson.mainIds.map(id => row(id))));
      passed.add(id);
    } else {
      for (const level of ['basic', 'standard', 'advanced']) values.set(key(lesson, level), JSON.stringify([row(null)]));
    }
  }
  const model = curriculum(map, base, { storage });
  assert.deepEqual(model.readMastery(), { states: assess(passed), unreadable: false });
  const allCorrect = model.readMastery();
  for (const [id, node] of Object.entries(map.nodes)) {
    if (node.school === "中") assert.equal(allCorrect.states.get(id), "習得済み", id);
  }
  const solid = map.lessons['m1-l112'];
  values.set(key(solid), JSON.stringify([1, 2, 3].map(i => row('m1-l112-M' + i))));
  assert.equal(model.readMastery().states.get('M186'), '未習得');
  values.set(key(solid), JSON.stringify(solid.mainIds.map(id => row(id))));
  assert.equal(model.readMastery().states.get('M186'), '習得済み');
  const lesson = map.lessons['m1-l009'];
  values.set(key(lesson), JSON.stringify(lesson.mainIds.slice(0, 2).map(id => row(id))));
  passed.delete('m1-l009');
  assert.deepEqual(model.readMastery(), { states: assess(passed), unreadable: false });
  values.set(key(lesson), '{');
  assert.deepEqual(model.readMastery(), { states: assess(passed), unreadable: true });
});
 test('all required lessons: recognition counts, retry, and 24-hour recovery', async () => {
  const { readLessonPass } = await import('../assets/numbas/lesson-pass.js');
  const base = 'https://example.test/learning-platform/junior-high/math/';
  const start = Date.UTC(2026, 10, 26);
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null };
  const row = (questionId, kind, offset) => ({ questionId, kind, at: new Date(start + offset).toISOString() });
  for (const id of new Set(Object.values(map.requiredLessons).flat())) {
    const lesson = map.lessons[id];
    if (!lesson.materials.questions) continue;
    const pathname = new URL(lesson.materials.questions, base).pathname;
    const key = lessonHistoryKey(pathname, 'basic');
    const ids = lesson.mainIds ?? [];
    const descriptor = { lessonId: id, pathname, slots: ids.map(questionId => ({level:'basic', questionId})), mains:lesson.mainHistoryAliases };
    const read = () => readLessonPass(descriptor, {storage, recognitionStartedAt:start});
    values.clear();
    values.set(key + ':standard', JSON.stringify([row(ids[0], 'correct', 1)]));
    if (ids.length !== 3) { assert.equal(read().currentlyPassed, null, id); continue; }
    for (let n=0;n<=3;n++) {
      values.set(key, JSON.stringify(ids.slice(0,n).map(q => row(q,'correct',1))));
      assert.equal(read().recognizedCount,n,id);
      assert.equal(read().currentlyPassed,n===3,id);
    }
    const history = ids.map(q => row(q,'correct',1));
    history.push(row(ids[2],'wrong',2));
    values.set(key,JSON.stringify(history));
    assert.equal(read().currentlyPassed,false,id);
    history.push(row(ids[2],'correct',86400002));
    values.set(key,JSON.stringify(history));
    assert.equal(read().currentlyPassed,true,id);
  }
});

test("M237は中3第95・96時限の両方で直接習得", () => {
  assert.deepEqual(map.requiredLessons.M237, ["m3-l095", "m3-l096"]);
  for (const id of map.requiredLessons.M237) {
    assert.notEqual(assess(new Set([id])).get("M237"), "習得済み");
  }
  assert.equal(assess(new Set(map.requiredLessons.M237)).get("M237"), "習得済み");
});

test("M186は中1第112時限の合格で習得", () => {
  assert.deepEqual(map.requiredLessons.M186, ["m1-l112"]);
  assert.equal(assess(new Set(["m1-l112"])).get("M186"), "習得済み");
});
