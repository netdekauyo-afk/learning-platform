// Run with GOOGLE_OAUTH_ACCESS_TOKEN for the source Sheet, or pass a saved
// Sheets values:batchGet response containing the two ranges below as argv[2].
//   node scripts/build-chapter-related.mjs [batch-get.json]
import { readFile, writeFile } from "node:fs/promises";
import { mainQuestionSet } from "../assets/numbas/question-progress.js";

const root = new URL("../", import.meta.url);
const spreadsheetId = "1bx2vi8kS03AnrsEi59g0ZyJiWDHrHllQO1eK3BLOG6Q";
const questionsTab = "問題データベース";
const relationsTab = "関連問題リスト";
const previewGroups = ["R001", "R002", "R003", "R004", "R005", "R006", "R007", "R008", "R009", "R010", "R011"];

async function readSource() {
  if (process.argv[2]) return JSON.parse(await readFile(process.argv[2], "utf8"));
  const token = process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
  if (!token) throw new Error("読み取り用のアクセストークンか、Sheetsのvalues:batchGet応答ファイルを指定してください。");
  const url = new URL("https://sheets.googleapis.com/v4/spreadsheets/" + spreadsheetId + "/values:batchGet");
  url.searchParams.append("ranges", "'" + questionsTab + "'!A:I");
  url.searchParams.append("ranges", "'" + relationsTab + "'!A:C");
  url.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
  const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
  if (!response.ok) throw new Error("スプレッドシートを取得できませんでした。HTTP " + response.status);
  return response.json();
}

function rows(source, tab, required) {
  const range = source.valueRanges.find(r => r.range.split("!")[0].replace(/^'|'$/g, "") === tab);
  const [headers = [], ...values] = range?.values ?? [];
  if (!required.every(name => headers.includes(name))) throw new Error(tab + "の列を確認してください。");
  return values.map(row => Object.fromEntries(headers.map((name, i) => [name, row[i]])));
}

async function questionDestination(id) {
  const match = /^(em|m)([1-9]\d*)-([cl])(\d{3})-M[1-9]\d*$/.exec(id);
  if (!match) throw new Error("問題の固定IDを確認してください: " + id);
  const [, prefix, grade, kind, number] = match;
  const material = prefix + grade + "-" + kind + number;
  const elementary = prefix === "em";
  const course = (elementary ? "elementary" : "junior-high") + "/grade-" + grade + "/math/";
  const directory = kind === "l" ? course + "lessons/" + material + "/" :
    course + "chapters/" + (elementary ? material : "chapter-" + Number(number)) + "/";
  const text = await readFile(new URL(directory + material + ".exam", root), "utf8");
  const exam = JSON.parse(text.replace(/^\s*\/\/[^\n]*\n/, ""));
  const main = mainQuestionSet(exam).mains.find(question => question.id === id);
  if (!main) throw new Error("教材に固定IDがありません: " + id);
  const page = directory + "questions.html";
  const html = await readFile(new URL(page, root), "utf8");
  const canOpen = kind === "c" ? html.includes('data-chapter-fixed-ids="' + material + '"') :
    html.includes("data-main-question-set") && html.includes('data-sequence-source="./' + material + '.exam"');
  if (!canOpen) throw new Error("固定IDで開ける教材か確認してください: " + page);
  const destination = { page };
  if (main.historyFrom && main.historyFrom !== "legacy-basic") destination.previousId = main.historyFrom;
  return destination;
}

const source = await readSource();
const questions = rows(source, questionsTab, ["問題ID", "問題名", "学年"]);
const relations = rows(source, relationsTab, ["グループID", "問題ID", "難易度順"]);
const catalog = Object.create(null);

for (const groupId of previewGroups) {
  const members = relations.filter(row => row["グループID"] === groupId)
    .map(row => ({ id: row["問題ID"], rank: Number(row["難易度順"]) }))
    .sort((a, b) => a.rank - b.rank);
  const ids = members.map(member => member.id);
  const ranks = members.map(member => member.rank);
  if (new Set(ids).size !== ids.length || new Set(ranks).size !== ranks.length ||
      ranks.some(rank => !Number.isSafeInteger(rank) || rank < 1)) {
    throw new Error(groupId + "の問題IDまたは難易度順が不正です。");
  }
  for (const [i, { id, rank }] of members.entries()) {
    if (!catalog[id]) {
      const matches = questions.filter(row => row["問題ID"] === id);
      const [row] = matches;
      if (matches.length !== 1 || !row["問題名"] || !row["学年"]) throw new Error("問題データベースを確認してください: " + id);
      catalog[id] = { grade: row["学年"], title: row["問題名"], ...await questionDestination(id), groups: {} };
    }
    // Rank belongs to this membership. The two closest neighbours can be on
    // the same side when the current question is at either end of the group.
    const start = Math.max(0, Math.min(i - 1, ids.length - 3));
    catalog[id].groups[groupId] = { rank, related: ids.slice(start, start + 3).filter(other => other !== id) };
  }
}
await writeFile(new URL("assets/numbas/chapter-related.json", root), JSON.stringify(catalog, null, 2) + "\n");
