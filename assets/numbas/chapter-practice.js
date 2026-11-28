import { examQuestions, questionIds, readExamSource, mainQuestionSet } from "./question-progress.js?v=continuous-3";
import { exerciseSettings } from "./exercise-settings.js?v=continuous-1";

const host = document.getElementById("numbas-host");
const status = document.getElementById("numbas-status");
const counter = document.getElementById("question-progress");
const continuous = host.dataset.exerciseMode === "continuous";
const previous = continuous ? makeArrow("back", "前の問題へ") : document.getElementById("question-previous");
const next = continuous ? makeArrow("forward", "次の問題へ") : document.getElementById("question-next");
let current = -1;
let busy = false;

function makeArrow(direction, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "classroom-arrow " + direction;
  button.setAttribute("aria-label", label);
  const triangle = document.createElement("span");
  triangle.setAttribute("aria-hidden", "true");
  button.append(triangle);
  return button;
}

function difficultyMarks(rank) {
  if (!Number.isSafeInteger(rank) || rank < 1) return null;
  const marks = document.createElement("span");
  marks.className = "chapter-difficulty-marks";
  marks.setAttribute("role", "img");
  marks.setAttribute("aria-label", "グループ内の難易度順 " + rank);
  marks.style.setProperty("--rank", String(rank));
  return marks;
}

function addRelatedQuestions(section, questionId, catalog, preferredGroup) {
  const groups = catalog?.[questionId]?.groups;
  if (!groups || !section.isConnected || host.dataset.historyQuestionId !== questionId) return;
  const groupId = Object.hasOwn(groups, preferredGroup) ? preferredGroup : Object.keys(groups)[0];
  const membership = groups[groupId];
  const currentMarks = difficultyMarks(membership?.rank);
  if (!currentMarks || !Array.isArray(membership.related)) return;

  const rating = document.createElement("div");
  rating.className = "chapter-current-difficulty";
  rating.append("この問題の難易度", currentMarks);
  section.querySelector(".classroom-question-card")?.append(rating);

  const list = document.createElement("ul");
  for (const id of new Set(membership.related)) {
    const target = catalog[id];
    const marks = difficultyMarks(target?.groups?.[groupId]?.rank);
    if (id === questionId || !marks || !target.grade || !target.title || typeof target.page !== "string") continue;
    const url = new URL("../../" + target.page, import.meta.url);
    url.searchParams.set("question", id);
    if (Object.keys(target.groups).length > 1) url.searchParams.set("relatedGroup", groupId);
    const link = document.createElement("a");
    link.href = url.href;
    const grade = document.createElement("span");
    grade.className = "chapter-related-grade";
    grade.textContent = target.grade;
    const title = document.createElement("span");
    title.className = "chapter-related-title";
    title.textContent = target.title;
    link.append(grade, title, marks);
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
    if (list.childElementCount === 2) break;
  }
  if (!list.childElementCount) return;
  const nav = document.createElement("nav");
  nav.className = "chapter-related";
  const heading = document.createElement("h2");
  heading.id = "chapter-related-heading";
  heading.textContent = "関連問題";
  const legend = document.createElement("span");
  legend.textContent = "易しい → 難しい";
  const header = document.createElement("div");
  header.className = "chapter-related-header";
  header.append(heading, legend);
  nav.setAttribute("aria-labelledby", heading.id);
  nav.append(header, list);
  section.after(nav);
}

function mountProgress(questions, show) {
  const progress = document.createElement("div");
  progress.className = "continuous-progress";
  const line = document.createElement("div");
  line.className = "continuous-progress-line";
  const score = document.createElement("span");
  score.className = "continuous-score";
  score.textContent = `0 / ${questions.length}問 正解`;
  const meter = document.createElement("progress");
  meter.max = questions.length;
  meter.value = 0;
  meter.setAttribute("aria-label", "セットで正解した問題の数");
  counter.before(progress);
  line.append(counter, score);
  progress.append(line, meter);

  const groupStarts = new Map();
  for (const [index, { group }] of questions.entries()) {
    if (!groupStarts.has(group)) groupStarts.set(group, index);
  }
  const tabs = new Map();
  if (groupStarts.size > 1) {
    const tabList = document.createElement("div");
    tabList.className = "question-type-tabs";
    tabList.setAttribute("role", "tablist");
    host.setAttribute("role", "tabpanel");
    for (const [group, index] of groupStarts) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.id = `chapter-practice-tab-${tabs.size + 1}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", host.id);
      tab.textContent = group.name;
      tab.addEventListener("click", () => { void show(index); });
      tabs.set(group, tab);
      tabList.append(tab);
    }
    progress.before(tabList);
  }
  return { score, meter, tabs };
}

async function waitForControls(exam) {
  if (exam.shadowRoot.querySelector(".check-answers")) return;
  await new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (exam.shadowRoot.querySelector(".check-answers")) {
        observer.disconnect();
        clearTimeout(timeout);
        resolve();
      }
    });
    const timeout = setTimeout(() => { observer.disconnect(); reject(new Error("入力欄を準備できませんでした。")); }, 15000);
    observer.observe(exam.shadowRoot, { childList: true, subtree: true });
  });
}

try {
  const original = host.dataset.examSource;
  const data = await readExamSource(original, { retry: continuous });
  const questions = examQuestions(data);
  if (!questions.length) throw new Error("問題がありません。");
  if (continuous && questions.some(({ question }) => question.parts?.length !== 1 ||
      !["numberentry", "1_n_2"].includes(question.parts[0].type))) {
    throw new Error("連続練習には数値入力か単一選択の問題を1問ずつ指定してください。");
  }
  const chapterId = host.dataset.chapterFixedIds;
  const fixedSet = chapterId ? mainQuestionSet(data) : null;
  if (fixedSet && fixedSet.lessonId !== chapterId) {
    throw new Error("章IDが教材と一致しません。");
  }
  const ids = fixedSet ? fixedSet.ids : await questionIds(questions);
  if (new Set(ids).size !== ids.length) throw new Error("問題の識別が重複しています。");
  const params = new URLSearchParams(location.search);
  const requestedIndex = fixedSet ? ids.indexOf(params.get("question")) : -1;
  // Keep this optional request off the exercise loading and marking path.
  const relatedCatalog = fixedSet && fetch(new URL("./chapter-related.json", import.meta.url))
    .then(response => response.ok ? response.json() : null)
    .catch(() => null);
  const urls = questions.map(({ group, question }) => URL.createObjectURL(new Blob([
    JSON.stringify({ ...data, question_groups: [{ ...group, questionNames: [""], variable_overrides: [], questions: [question] }] })
  ], { type: "application/json" })));
  const { prepareRuntime, bootExam } = await import("./loader.js?v=continuous-feedback-1");
  await prepareRuntime({ retryResources: continuous });
  const progress = continuous ? mountProgress(questions, show) : null;
  const correctIds = new Set();
  let advanceTimer;
  const cancelAdvance = () => clearTimeout(advanceTimer);

  function canMove(offset) {
    const target = questions[current + offset];
    return !busy && target && (!continuous || target.group === questions[current].group);
  }

  function updateControls() {
    counter.textContent = `もんだい ${current + 1} / ${questions.length}`;
    previous.disabled = !canMove(-1);
    next.disabled = !canMove(1);
    if (!progress) return;
    for (const [group, tab] of progress.tabs) {
      const selected = group === questions[current].group;
      tab.setAttribute("aria-selected", String(selected));
      tab.disabled = busy;
      if (selected) host.setAttribute("aria-labelledby", tab.id);
    }
  }

  async function connectQuestion(exam, index, focusPrompt) {
    const part = exam.exam.questionList[0].parts[0];
    const section = await part.display.html_promise;
    section.append(previous, next);
    const questionId = ids[index];
    if (relatedCatalog) void relatedCatalog.then(catalog => addRelatedQuestions(section, questionId, catalog, params.get("relatedGroup")));
    const group = questions[index].group;
    const isCurrent = () => !busy && !exam.inert && exam.isConnected && host.dataset.historyQuestionId === questionId;
    const input = section.querySelector("input.numberentry");
    input?.addEventListener("input", cancelAdvance);
    input?.addEventListener("compositionstart", cancelAdvance);
    part.events.on("pre-submit", cancelAdvance);
    part.events.on("post-submit", () => {
      if (!isCurrent()) return;
      cancelAdvance();
      if (!part.answered || part.isDirty || !(part.marks > 0 && part.score >= part.marks)) return;
      if (!correctIds.has(questionId)) {
        correctIds.add(questionId);
        progress.meter.value = correctIds.size;
        progress.score.textContent = `${correctIds.size} / ${questions.length}問 正解`;
      }
      const following = questions[index + 1];
      if (!following || correctIds.size === questions.length) return;
      if (following.group !== group && questions.some((item, offset) =>
        item.group === group && !correctIds.has(ids[offset]))) return;
      advanceTimer = setTimeout(() => {
        if (isCurrent() && !part.isDirty) void show(index + 1);
      }, exerciseSettings.continuousAdvanceDelayMs);
    });

    if (focusPrompt) requestAnimationFrame(() => {
      if (!isCurrent()) return;
      const prompt = section.querySelector(".classroom-question-card > .prompt");
      prompt.tabIndex = -1;
      prompt.focus({ preventScroll: true });
      const top = prompt.getBoundingClientRect().top;
      if (top < 0 || top >= window.innerHeight) prompt.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }

  async function show(index) {
    if (busy || index < 0 || index >= questions.length) return;
    cancelAdvance();
    const focusPrompt = current !== -1;
    busy = true;
    current = index;
    updateControls();
    if (continuous && host.firstElementChild) host.firstElementChild.inert = true;
    status.textContent = "もんだいを よみこんでいます。";
    host.dataset.examSource = urls[index];
    host.dataset.historyQuestionId = ids[index];
    host.dataset.historyQuestionNumber = String(index + 1);
    host.dataset.historyQuestionIds = JSON.stringify(ids);
    try {
      await bootExam(host, status, "basic", false);
      const exam = host.querySelector("numbas-exam");
      await waitForControls(exam);
      if (requestedIndex >= 0) {
        // show() has already loaded the requested item as a single-question exam.
        // A deep link opens its card even when the source normally starts at a menu.
        await exam.exam.signals.on("begin");
        if (!exam.exam.currentQuestion) exam.exam.tryChangeQuestion(0);
      }
      if (continuous) await connectQuestion(exam, index, focusPrompt);
      if (requestedIndex >= 0 && focusPrompt) {
        const url = new URL(location.href);
        url.searchParams.set("question", ids[index]);
        history.replaceState(history.state, "", url);
      }
      status.textContent = "";
    } catch (error) {
      console.error(error);
      status.textContent = "もんだいを ひょうじできませんでした。";
    } finally {
      busy = false;
      updateControls();
    }
  }
  previous.addEventListener("click", () => { if (canMove(-1)) void show(current - 1); });
  next.addEventListener("click", () => { if (canMove(1)) void show(current + 1); });
  if (continuous) window.addEventListener("pagehide", cancelAdvance);
  await show(Math.max(0, requestedIndex));
} catch (error) {
  console.error(error);
  status.textContent = "もんだいを よみこめませんでした。";
}
