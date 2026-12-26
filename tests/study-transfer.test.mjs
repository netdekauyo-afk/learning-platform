// Node 22+; run with fake-indexeddb@6 installed in the test environment for
// the full calculation-store integration tests. Never use a real profile.
import test from "node:test";
import assert from "node:assert/strict";
import { exportTransfer, parseTransfer, prepareTransfer, heldRecords } from "../assets/study-transfer.js";
import { openCalculation } from "../assets/numbas/calculation-store.js";
import { recognitionState } from "../assets/numbas/question-progress.js";
import { saveDailyPlan, saveDailyReport, readDailyReport, lessonDailyStatus, localDateKey } from "../assets/daily-study.js";

const fake = await import("fake-indexeddb").catch(e => {
  if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
});
const dbTest = fake ? test : test.skip;
function device() {
  const map = new Map();
  const storage = {
    get length() { return map.size; }, key: i => [...map.keys()][i],
    getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)), removeItem: k => map.delete(k),
    put: (k,v) => map.set(k,JSON.stringify(v)), read: k => JSON.parse(map.get(k) ?? "null"), map
  };
  globalThis.localStorage = storage;
  globalThis.indexedDB = fake ? new fake.IDBFactory() : { databases: async () => [] };
  if (fake) globalThis.IDBKeyRange = fake.IDBKeyRange;
  return storage;
}
const now = new Date(2026,11,22,15), day = localDateKey(now), start = +now - 800000;
const history = "classroom:practice-history:v1:", rule = "classroom:recognition-rule-start:v1";
const root = "/learning-platform", course = "/junior-high/grade-1/";
const math = course+"math/lessons/m1-l001/questions.html", id = "m1-l001-M1";
const train = course+"calculation-training/chapters/m1-ct001/questions.html";
const ids = ["m1-ct001-M1","m1-ct001-M2"];
const entry = (ms,kind="correct",questionId=id,attemptId) => ({
  at:new Date(+now+ms).toISOString(), kind, ...(questionId ? {questionId}:{}), ...(attemptId ? {attemptId}:{})
});
function report(s,subject,g="1",at=now) {
  const date = localDateKey(at);
  saveDailyPlan(s,g,date,[subject],at);
  return saveDailyReport(s,g,date,{version:1,dateKey:date,confirmedAt:at.toISOString(),totalCount:1,finishedCount:1,
    subjects:[{subject,subjectName:subject,finished:true,lesson:null}],extra:[]},at);
}
const dump = async (s,r="") => JSON.stringify(await exportTransfer(s,r));
const preview = (raw,s,r="") => prepareTransfer(raw,s,r);

test("空端末への移行・別配信パス・旧形式と固定ID・日次と○の区別",async()=>{
  const a=device(), source=history+root+math;
  const results=[entry(-300,"wrong"),{...entry(-100,"correct",id,"new-1"),v:2,role:"main",lessonId:"m1-l001",level:"basic",parentId:null},entry(0,"reveal")];
  a.put(source,results);
  a.put(source+":support",[{...entry(1,"wrong","m1-l001-M1-S1"),role:"supplement",parentId:id}]);
  a.put(source+":standard",[entry(0)]);
  a.put(history+root+course+"japanese/lessons/j1-l001/questions",[entry(-1,"correct","sha256:abc")]);
  a.put(history+root+course+"science/lessons/s1-l001/questions.html",[entry(-1,"wrong",null)]);
  a.setItem(rule,start);
  const snap=report(a,"math");
  a.setItem("unrelated","secret");
  const file=await dump(a,root);
  assert(!file.includes("secret"));
  const b=device(), task=await preview(file,b);
  assert.equal(task.added,7);assert.equal(b.length,0);
  await task.commit();
  assert.deepEqual(b.read(history+math),results);
  assert.equal(lessonDailyStatus(results,[id],now).complete,true);
  assert.equal(recognitionState(b.read(history+math),id,+b.getItem(rule)).recognized,false);
  assert.deepEqual(readDailyReport(b,"1",day),snap);
  const again=await preview(file,b);
  assert.equal(again.changes,0);assert.equal(again.repeated,7);
  assert.deepEqual((await exportTransfer(b,"")).history,JSON.parse(file).history);
});

test("同一ミリ秒の別ID、完全一致の旧行の出現回数、IDの衝突",async()=>{
  const a=device(),row=entry(0), key=history+math;
  a.put(key,[row,row,entry(0,"correct",id,"A")]);const file=await dump(a);
  const b=device();b.put(key,[row,entry(0,"correct",id,"B")]);
  const task=await preview(file,b);assert.equal(task.added,2);
  await task.commit();assert.equal(b.read(key).length,4);
  assert.equal((await preview(file,b)).added,0);
  b.put(key,[entry(0,"wrong",id,"A")]);await assert.rejects(preview(file,b),/解答ID/);
});

test("日次報告と計画の競合、別学年・翌日、再出力・逆方向の取り込み",async()=>{
  const a=device(),aReport=report(a,"math");report(a,"math","e2");report(a,"math","1",new Date(+now+86400000));
  const file=await dump(a),b=device(),bReport=report(b,"science"),fileB=await dump(b);
  const task=await preview(file,b);assert.equal(task.reports,2);assert.equal(task.conflicts.length,2);
  await task.commit();assert.deepEqual(readDailyReport(b,"1",day),bReport);
  assert.deepEqual(heldRecords(b).find(o=>o.key.includes("daily-report")).value,aReport);
  assert.equal((await preview(file,b)).changes,0);
  const merged=await dump(b),c=device();await (await preview(merged,c)).commit();
  assert.deepEqual(heldRecords(c),heldRecords(b));
  await (await preview(fileB,a)).commit();assert.deepEqual(readDailyReport(a,"1",day),aReport);
  assert.equal((await preview(merged,a)).changes,0);
});

test("計画の追記・分岐、同一報告と確定時刻だけ異なる報告",async()=>{
  const a=device();saveDailyPlan(a,"1",day,["math"],now);
  const b=device();saveDailyPlan(b,"1",day,["math"],now);
  saveDailyPlan(a,"1",day,["science"],new Date(+now+1));
  const file=await dump(a);const task=await preview(file,b);assert.equal(task.plans,1);
  await task.commit();assert.deepEqual((await exportTransfer(b,"")).records,(await exportTransfer(a,"")).records);
  const c=device();saveDailyPlan(c,"1",day,["english"],now);
  assert.equal((await preview(file,c)).conflicts.length,1);
  report(c,"english");const same=await dump(c);assert.equal((await preview(same,c)).changes,0);
  const obj=JSON.parse(same);Object.values(obj.records).find(v=>v.confirmedAt).confirmedAt=new Date(+now+8).toISOString();
  assert.equal((await preview(JSON.stringify(obj),c)).conflicts.length,1);
});

test("再開位置は科目ごとに保持。前の履歴を足しても初回合格日時を維持",async()=>{
  const home="classroom-study-home-settings",k=history+math,p="classroom:lesson-pass:v1:"+math.split("/questions")[0];
  const a=device();a.put(k,[entry(-100)]);
  a.put(home,{lessons:{"1:math":"m1-l003","1:science":"s1-l008"}});
  const b=device();b.put(home,{lessons:{"1:math":"m1-l010"}});
  b.put(k,[entry(0)]);b.put(p,{firstPassedAt:now.toISOString(),historyHeads:{basic:[entry(0).at,"correct",id]}});
  await (await preview(await dump(a),b)).commit();
  assert.deepEqual(b.read(home).lessons,{"1:math":"m1-l010","1:science":"s1-l008"});
  assert.equal(b.read(p).firstPassedAt,now.toISOString());assert.equal(b.read(p).historyHeads.basic[0],entry(-100).at);
});

test("未知の形式・キー・日付不一致・破損ファイルを拒否",async()=>{
  const s=device();report(s,"math");const file=await dump(s);const before=[...s.map];
  for(const change of [v=>v.version++,v=>v.records.token="bad",v=>v.history.x=[],v=>v.training[train]={id:1},
    v=>Object.values(v.records)[0].date="2000-01-01",v=>v.held=[{key:"foo",value:1}]]){
    const v=JSON.parse(file);change(v);assert.throws(()=>parseTransfer(JSON.stringify(v)));
  }
  await assert.rejects(preview("{",s));assert.deepEqual([...s.map],before);
});

test("確認後の変更を検出。途中で容量を超えたときは書込を戻す",async()=>{
  const a=device();report(a,"math");a.setItem(rule,start);const file=await dump(a);
  const b=device(),t=await preview(file,b);b.put(history+math,[entry(1)]);
  await assert.rejects(t.commit(),/確認中/);assert.equal(b.length,1);
  const c=device(),old=c.setItem;let count=0;
  c.setItem=(k,v)=>{if(++count===2)throw Error("full");old(k,v)};
  await assert.rejects((await preview(file,c)).commit(),/full/);assert.equal(c.length,0);
});

async function trainingFile() {
  const a=device();a.setItem(rule,start);report(a,"math");
  a.put(history+root+train,[entry(-100,"wrong",ids[0])]);
  a.put(history+root+train.slice(0,-5),[entry(-90,"reveal",ids[1])]);
  const db=await openCalculation(root+train,ids,start);
  try {
    await db.commit({entry:entry(-50,"correct",ids[0],"native-1"),mode:"normal",round:0,solved:ids[0],
      plan:()=>({finished:false,nextId:ids[1]})});
  } finally { db.close(); }
  const short=history+root+train.slice(0,-5);
  a.put(short,[...a.read(short),entry(-40,"wrong",ids[1])]);
  return dump(a,root);
}
dbTest("計トレの旧両形式・遅延追記・IDB原行を一度ずつ。集計・再開・待機を再読込",async()=>{
  const file=await trainingFile(),b=device(),t=await preview(file,b);
  assert.equal(t.added,4);assert.equal(b.length,0);
  await t.commit();
  const db=await openCalculation(train,ids,start);
  try {
    await db.sync(true);
    assert.equal(db.data.history.get(ids[0]).length,2);
    assert.equal(db.data.counts.get(ids[1]).reveals,1);assert.equal(db.data.counts.get(ids[1]).wrong,1);
    assert.equal(db.resume.normal.nextId,ids[1]);assert.deepEqual(db.resume.normal.correctIds,[ids[0]]);
    assert.equal(db.data.review.get(ids[0]),+now-100+86400000);
    assert.equal((await preview(file,b)).changes,0);
    assert.equal((await exportTransfer(b,"")).history[history+train].length,4);
  } finally { db.close(); }
});
dbTest("計トレの既存の旧配列を維持。端末内の追加解答・競合する再開位置を保護",async()=>{
  const file=await trainingFile(),b=device();b.setItem(rule,start);
  const key=history+train;
  b.put(key,[entry(-100,"wrong",ids[0]),entry(-99,"correct",ids[1],"local-1")]);
  const before=b.getItem(key),task=await preview(file,b);
  assert.equal(task.added,3);await task.commit();assert.equal(b.getItem(key),before);
  const db=await openCalculation(train,ids,start);
  try {
    assert.equal(db.data.history.get(ids[1]).length,3);
    assert.equal((await preview(file,b)).changes,0);
    assert.equal(heldRecords(b).length,1);
    b.put(key,[]);await assert.rejects(dump(b),/旧履歴/);
  }finally{db.close()}
});
dbTest("確認後の計トレ変更を検出。localStorage失敗時はIDBも中止",async()=>{
  const file=await trainingFile(),b=device();b.setItem(rule,start);
  const task=await preview(file,b),db=await openCalculation(train,ids,start);
  try {await db.commit({entry:entry(100,"correct",ids[1]),mode:"review",round:0});} finally {db.close()}
  await assert.rejects(task.commit(),/確認中/);
  const c=device();c.setItem=()=>{throw Error("full")};
  await assert.rejects((await preview(file,c)).commit(),/full/);
  assert.deepEqual((await exportTransfer(c,"")).training,{});
});
