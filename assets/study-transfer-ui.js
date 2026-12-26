import { localDateKey } from "./daily-study.js";

const el = id => document.getElementById("transfer-" + id);
const status = el("status"), file = el("file"), panel = el("preview");
const controls = ["export", "import", "drive", "confirm", "cancel"].map(el);
const load = () => import("./study-transfer.js");
let preview, busy = false;

function describe({ key, value }) {
  if (key.startsWith("classroom:daily-")) {
    const grade = value.grade.startsWith("e") ? "小" + value.grade.slice(1) : "中" + value.grade;
    const names = { math: grade.startsWith("小") ? "算数" : "数学", japanese: "国語",
      english: "英語", science: "理科", social: "社会", information: "情報" };
    const report = key.includes("-report:");
    const subjects = value.subjects.map(s => report ? s.subjectName : names[s] || s);
    return [value.date, grade, report ? "終了報告" : "計画", subjects.join("・"),
      report ? new Date(value.confirmedAt).toLocaleTimeString("ja-JP") : ""].join(" ");
  }
  return "計トレの再開位置　" + key.split("/").at(-2);
}
async function showHeld() {
  try {
    const held = (await load()).heldRecords(localStorage);
    el("held").hidden = !held.length;
    el("held").querySelector("ul").replaceChildren(...held.map(item => {
      const li = document.createElement("li");
      li.textContent = describe(item);
      return li;
    }));
  } catch { status.textContent = "保存した記録を確認できません。ページを開き直してください。"; }
}
function clear() {
  panel.hidden = true;
  preview = null;
  status.textContent = "";
}
async function run(task) {
  if (busy) return;
  busy = true;
  controls.forEach(button => { button.disabled = true; });
  try { await task(); }
  catch (error) {
    clear();
    status.textContent = error.name === "QuotaExceededError" ? "保存容量が足りません。ファイルを保管してください。" :
      error.name === "SecurityError" ? "ブラウザーの保存領域が使えません。" :
      "処理を完了できませんでした。" + (error.message || "");
  } finally {
    busy = false;
    controls.forEach(button => { button.disabled = false; });
  }
}
document.getElementById("open-settings").addEventListener("click", () => {
  if (!busy) { clear(); void showHeld(); }
});
function filename() {
  return "Classroom-" + localDateKey() + "-" + Date.now() + ".json";
}
async function makeExport(name) {
  status.textContent = "学習記録をまとめています…";
  const data = await (await load()).exportTransfer();
  const file = new File([JSON.stringify(data)], name, { type: "application/json" });
  const count = Object.values(data.history).reduce((sum, rows) => sum + rows.length, 0);
  return { file, count };
}
function download(file) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  document.body.append(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 60000); }
}
el("export").addEventListener("click", () => run(async () => {
  clear();
  const { file, count } = await makeExport(filename());
  download(file);
  status.textContent = "解答・答え確認 " + count + "件を含むファイルの保存を開始しました。\n" + file.name;
}));
el("drive").addEventListener("click", () => run(async () => {
  clear();
  const name = filename();
  let handle;
  if (typeof window.showSaveFilePicker === "function") {
    // Open before any asynchronous storage reads, while the click is still active.
    try {
      handle = await window.showSaveFilePicker({
        id: "classroom-drive", suggestedName: name,
        types: [{ description: "Classroom 学習記録", accept: { "application/json": [".json"] } }]
      });
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "保存をキャンセルしました。" :
        "保存画面を開けませんでした。「学習記録を書き出す」から保存してください。";
      return;
    }
  }
  const { file, count } = await makeExport(name);
  if (handle) {
    status.textContent = "選んだ場所に保存しています…";
    try {
      const writer = await handle.createWritable();
      try {
        await writer.write(file);
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
      status.textContent = "解答・答え確認 " + count + "件を含むファイルを選んだ場所に保存しました。\n" + handle.name;
    } catch {
      status.textContent = "保存できませんでした。空き容量と書き込み権限を確認するか、「学習記録を書き出す」を使ってください。";
    }
    return;
  }
  const payload = { files: [file] };
  if (navigator.share && navigator.canShare?.(payload)) {
    try {
      await navigator.share(payload);
      status.textContent = "共有先で保存結果を確認してください。\n" + file.name;
    } catch (error) {
      status.textContent = error.name === "AbortError" ? "共有をキャンセルしました。" :
        "共有できませんでした。「学習記録を書き出す」から保存してください。";
    }
    return;
  }
  download(file);
  status.textContent = "このブラウザーでは保存先を選べないため、ダウンロードを開始しました。次のファイルをGoogle Driveにアップロードしてください。\n" + file.name;
}));
el("import").addEventListener("click", () => {
  clear();
  file.value = "";
  file.click();
});
file.addEventListener("change", () => run(async () => {
  const selected = file.files[0];
  if (!selected) return;
  status.textContent = "記録を照合しています…";
  const { prepareTransfer } = await load();
  preview = await prepareTransfer(await selected.text());
  const { added, repeated, plans, reports, conflicts, exportedAt, changes } = preview;
  const lines = ["書き出し日時　" + new Date(exportedAt).toLocaleString("ja-JP"),
    "解答・答え確認　追加 " + added + "件　重複 " + repeated + "件",
    "計画の追加・更新 " + plans + "件　終了報告の追加 " + reports + "件"];
  if (conflicts.length) lines.push("この端末の記録を残し、次の" + conflicts.length +
    "件を保留します。保留分も次回の書き出しに含まれます。", ...conflicts.map(describe));
  if (!changes) lines.push("取り込む変更はありません。");
  status.textContent = lines.join("\n");
  panel.hidden = !changes;
}));
el("cancel").addEventListener("click", clear);
el("confirm").addEventListener("click", () => run(async () => {
  if (!preview) return;
  const pending = preview;
  panel.hidden = true;
  status.textContent = "取り込んでいます…";
  await pending.commit();
  const message = "学習記録を取り込みました。" + (pending.conflicts.length ?
    " 保留した" + pending.conflicts.length + "件は設定で確認できます。" : "");
  try { sessionStorage.setItem("classroom:transfer-result", message); }
  catch { window.alert(message); }
  location.reload();
}));
try {
  const result = sessionStorage.getItem("classroom:transfer-result");
  if (result) {
    sessionStorage.removeItem("classroom:transfer-result");
    document.getElementById("home-status").textContent = result;
  }
} catch { /* A restricted session store must not disable manual file transfer. */ }
