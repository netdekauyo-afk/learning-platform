import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { curriculum, createKnowledgeMastery } from "../assets/math-knowledge-map.js";
import { mainQuestionSet, lessonHistoryKey } from "../assets/numbas/question-progress.js";

const data = JSON.parse(await readFile(new URL("../assets/elementary-math-knowledge-map.json", import.meta.url)));
const assess = createKnowledgeMastery(data);
const base = new URL("../elementary/math/", import.meta.url);
const leaves = Object.keys(data.requiredLessons);

test("算数の全階層・通常授業・前提は小学校内で完結する", () => {
  const visited = new Set();
  function visit(id) {
    assert(!visited.has(id));
    visited.add(id);
    assert.equal(data.nodes[id].school, "小");
    for (const child of data.orderByParent[id] ?? []) {
      assert.equal(data.nodes[child].parentId, id);
      visit(child);
    }
  }
  data.domains.forEach(visit);
  assert.equal(visited.size, Object.keys(data.nodes).length);
  assert.equal(leaves.length, 550);
  assert.equal(Object.keys(data.lessons).length, 901);
  assert.deepEqual(new Set(Object.values(data.materialLessons).flat()), new Set(Object.keys(data.lessons)));
  const prior = new Map(leaves.map(id => [id, new Set()]));
  for (const [a,b,type] of data.prerequisites) {
    assert(["必須","推奨"].includes(type) && prior.has(a) && !prior.get(b).has(a));
    prior.get(b).add(a);
  }
  const done = new Set(), stack = new Set();
  function check(id) {
    if (done.has(id)) return;
    assert(!stack.has(id), id);
    stack.add(id);
    prior.get(id).forEach(check);
    stack.delete(id);
    done.add(id);
  }
  for (const id of leaves) {
    check(id);
    assert(data.requiredLessons[id].length);
    for (const key of data.requiredLessons[id]) assert(data.materialLessons[id].includes(key));
  }
});

test("各小項目は指定時限が全部そろった時だけ直接習得。全件で必須の推移閉包を照合", () => {
  for (const id of leaves) {
    const lessons = new Set(data.requiredLessons[id]);
    const actual = assess(lessons);
    const direct = new Set(leaves.filter(k => data.requiredLessons[k].every(l => lessons.has(l))));
    const reachable = new Set(direct);
    let size;
    do {
      size = reachable.size;
      for (const [from,to,kind] of data.prerequisites) {
        if (kind === "必須" && reachable.has(to)) reachable.add(from);
      }
    } while (size !== reachable.size);
    for (const k of leaves) {
      assert.equal(actual.get(k), direct.has(k) ? "習得済み" : reachable.has(k) ? "推定習得済み" : "未習得", id + "/" + k);
    }
    for (const key of data.requiredLessons[id]) {
      lessons.delete(key);
      assert.notEqual(assess(lessons).get(id), "習得済み", id);
      lessons.add(key);
    }
  }
});

test("通常教材の固定IDと実際の認定履歴で判定し、公開待ちは直接習得に含めない", async () => {
  const values = new Map();
  const storage = {getItem: key => values.get(key) ?? null};
  const model = curriculum(data, base, {storage, recognitionStartedAt: 0});
  const published = new Set();
  for (const [id,l] of Object.entries(data.lessons)) {
    assert.match(id, /^em[1-6]-l\d{3}$/);
    if (!l.materials.questions) { assert(!l.mainIds); continue; }
    const url = new URL(l.materials.questions, base);
    const src = (await readFile(url, "utf8")).match(/data-sequence-source="([^"]+)"/)[1];
    const exam = JSON.parse((await readFile(new URL(src,url), "utf8")).replace(/^\/\/[^\n]*\n/, ""));
    const set = mainQuestionSet(exam);
    assert.equal(set.lessonId, id);
    assert.deepEqual(set.ids, l.mainIds);
    assert([2,3].includes(set.ids.length));
    values.set(lessonHistoryKey(url.pathname, "basic"), JSON.stringify(set.ids.map(questionId =>
      ({questionId, kind:"correct", at:"2026-01-01T00:00:00Z"}))));
    published.add(id);
  }
  const result = model.readMastery();
  assert.deepEqual(result, {states: assess(published), unreadable:false});
  for (const id of leaves) assert.equal(result.states.get(id)==="習得済み", data.requiredLessons[id].every(l=>published.has(l)));
  assert([...assess(new Set(Object.keys(data.lessons))).values()].every(s => s==="習得済み"));
});

test("小1第9時限の2問合格・必須のみ推定・誤答による解除・24時間再認定", () => {
  const l = data.lessons["em1-l009"];
  const key = lessonHistoryKey(new URL(l.materials.questions,base).pathname, "basic");
  const rows = [];
  const storage = {getItem:k => k===key ? JSON.stringify(rows) : null};
  const model = curriculum(data,base,{storage,recognitionStartedAt:0});
  function answer(i,kind,time,passed) {
    rows.push({questionId:l.mainIds[i],kind,at:new Date(time).toISOString()});
    const {states} = model.readMastery();
    assert.equal(states.get("A054-04"),passed?"習得済み":"未習得");
    assert.equal(states.get("A054-03"),passed?"推定習得済み":"未習得");
    assert.equal(states.get("A054-02"),"未習得");
  }
  answer(0,"correct",1000,false);
  answer(1,"correct",2000,true);
  answer(0,"wrong",3000,false);
  answer(0,"correct",3000+86399000,false);
  answer(0,"correct",3000+86400000,true);
});
