import { chapterQuestionExam, examQuestions, questionIds, readExamSource, mainQuestionSet } from "./question-progress.js?v=chapter-direct-1";
import { exerciseSettings } from "./exercise-settings.js?v=continuous-1";

const host = document.getElementById("numbas-host");
const status = document.getElementById("numbas-status");
const counter = document.getElementById("question-progress");
const isLowerElementary = window.classroomNumbasStartup?.isLowerElementary;
const progressLabel = isLowerElementary ? "もんだい" : "問題";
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

function mountProgress(questions, ids, show) {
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

  const groups = [...new Set(questions.map(({ group }) => group))];
  const individualGroups = new Set(groups.filter((group) => {
    if (group.tabMode === "group") return false;
    if (group.tabMode === "question") return true;
    return group.questions.every((_, i) => typeof group.questionNames?.[i] === "string" && group.questionNames[i].trim());
  }));
  const tabs = new Map();
  if (groups.length > 1 || individualGroups.size > 0 || groups[0].tabMode === "group") {
    const tabList = document.createElement("div");
    tabList.className = "question-type-tabs";
    tabList.setAttribute("role", "tablist");
    host.setAttribute("role", "tabpanel");
    for (const [index, { group, groupIndex, question }] of questions.entries()) {
      const individual = individualGroups.has(group);
      if (!individual && groupIndex !== 0) continue;
      const target = individual ? ids[index] : group;
      const tab = document.createElement("button");
      tab.type = "button";
      tab.id = `chapter-practice-tab-${tabs.size + 1}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", host.id);
      const name = group.questionNames?.[groupIndex];
      const questionLabel = typeof name === "string" && name.trim() ? name : question.name || `問題 ${groupIndex + 1}`;
      tab.textContent = individual ? questionLabel : group.name;
      tab.addEventListener("click", () => {
        if (group.tabMode === "group" && group === questions[current]?.group) return;
        if (target !== ids[current]) void show(index);
      });
      tabs.set(target, tab);
      tabList.append(tab);
    }
    progress.before(tabList);
  }
  return { score, meter, tabs };
}

async function chapterHistoryIds(questions, previousIds) {
  const ids = await questionIds(questions);
  if (!previousIds) return ids;

  const candidates = questions.flatMap(({ question }, index) => {
    const expected = previousIds[index + 1];
    if (typeof expected !== "string" || !/^sha256:[0-9a-f]{64}$/.test(expected)) return [];
    return [{ index, expected, question: { ...question, advice: "" } }];
  });
  const originalIds = await questionIds(candidates);
  candidates.forEach(({ index, expected }, offset) => {
    if (originalIds[offset] === expected) ids[index] = expected;
  });
  return ids;
}

function selectChapterView(data, anchorList, requestedId, requestedMode) {
  if (anchorList === undefined) return { data, split: false, entrance: false };
  const anchors = new Set(anchorList.trim().split(/\s+/).filter(Boolean));
  const groups = data.question_groups || [];
  const idOf = (question) => question.parts?.[0]?.customName;
  const entranceGroups = new Set(groups.filter(group => group.questions.some(q => anchors.has(idOf(q)))));
  const found = new Set(groups.flatMap(group => group.questions.map(idOf)));
  if (!anchors.size || [...anchors].some(id => !found.has(id)) || entranceGroups.size === groups.length) {
    throw new Error("入試問題演習のグループ指定を確認できませんでした。");
  }
  // A direct fixed-ID link takes precedence over the view parameter.
  const requestedGroup = groups.find(group => group.questions.some(q => idOf(q) === requestedId));
  const entrance = requestedGroup ? entranceGroups.has(requestedGroup) : requestedMode === "entrance";
  return { data: { ...data, question_groups: groups.filter(group => entranceGroups.has(group) === entrance) }, split: true, entrance };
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

// Only split the displayed copy of a standalone equation. Keep "=" with its right side.
function allowEquationWrap(section) {
  for (const math of section.querySelectorAll(":scope > [data-classroom-result] p > math:only-child:not([display=block])")) {
    if (math.parentElement.textContent.trim() !== math.textContent.trim()) continue;
    const row = math.firstElementChild;
    if (math.childElementCount !== 1 || row.localName !== "mrow" || row.childElementCount !== 3) continue;
    const [, sign, right] = row.children;
    if (sign.localName !== "mo" || sign.textContent !== "=") continue;
    const continuation = math.cloneNode(false);
    continuation.removeAttribute("id");
    continuation.append(sign, right);
    math.after(document.createElement("wbr"), continuation);
  }
}

try {
  const original = host.dataset.examSource;
  const originalData = await readExamSource(original, { retry: continuous });
  const chapterId = host.dataset.chapterFixedIds;
  const params = new URLSearchParams(location.search);
  const requestedId = params.get("question");
  const fixedSet = chapterId ? mainQuestionSet(originalData) : null;
  if (fixedSet && fixedSet.lessonId !== chapterId) {
    throw new Error("章IDが教材と一致しません。");
  }
  const view = selectChapterView(originalData, host.dataset.entranceGroups, requestedId, params.get("mode"));
  if (view.split && !fixedSet) throw new Error("入試問題演習には固定IDが必要です。");
  const data = view.data;
  const questions = examQuestions(data);
  if (view.split) {
    const url = new URL(location.href);
    if (view.entrance) url.searchParams.set("mode", "entrance");
    else url.searchParams.delete("mode");
    if (url.href !== location.href) history.replaceState(history.state, "", url);
    if (view.entrance) {
      const heading = document.querySelector(".site-shell > main h1");
      if (heading) heading.textContent += "・入試問題演習";
      document.title = document.title.replace("・問題", "・入試問題演習");
      const breadcrumb = document.querySelector('.breadcrumb [aria-current="page"]');
      if (breadcrumb) breadcrumb.textContent = "入試問題演習";
    }
  }
  if (!questions.length) throw new Error("問題がありません。");
  const supportsContinuous = (part) => ["numberentry", "1_n_2"].includes(part.type) ||
    (part.type === "gapfill" && part.gaps?.length && part.gaps.every(gap => gap.type === "numberentry"));
  if (continuous && questions.some(({ question }) => question.parts?.length !== 1 || !supportsContinuous(question.parts[0]))) {
    throw new Error("連続練習には数値入力、数値の穴埋め、単一選択の問題を指定してください。");
  }
  const ids = fixedSet ? (view.split ? questions.map(({ question }) => question.parts[0].customName) : fixedSet.ids) : await chapterHistoryIds(questions, data.classroomEmptyAdviceHistoryIds);
  if (new Set(ids).size !== ids.length) throw new Error("問題の識別が重複しています。");
  const requestedIndex = fixedSet ? ids.indexOf(requestedId) : -1;
  // Keep this optional request off the exercise loading and marking path.
  const related = fixedSet && import("./related-questions.js").catch(() => null);
  const urls = questions.map((item) => URL.createObjectURL(new Blob([
    JSON.stringify(chapterQuestionExam(data, item))
  ], { type: "application/json" })));
  const { prepareRuntime, bootExam } = await import("./loader.js?v=continuous-feedback-1");
  await prepareRuntime({ retryResources: continuous });
  const progress = continuous ? mountProgress(questions, ids, show) : null;
  const correctIds = new Set();
  let advanceTimer;
  const cancelAdvance = () => clearTimeout(advanceTimer);

  function canMove(offset) {
    const target = questions[current + offset];
    return !busy && target && (!continuous || target.group === questions[current].group);
  }

  function updateControls() {
    counter.textContent = `${progressLabel} ${current + 1} / ${questions.length}`;
    previous.disabled = !canMove(-1);
    next.disabled = !canMove(1);
    if (!progress) return;
    for (const [target, tab] of progress.tabs) {
      const selected = target === ids[current] || target === questions[current].group;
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
    if (related) void related.then(module => module?.showRelatedQuestions(section, questionId)).catch(() => {});
    const group = questions[index].group;
    const isCurrent = () => !busy && !exam.inert && exam.isConnected && host.dataset.historyQuestionId === questionId;
    const input = section.querySelector("input.numberentry");
    for (const field of section.querySelectorAll("input.numberentry")) {
      field.addEventListener("input", cancelAdvance);
      field.addEventListener("compositionstart", cancelAdvance);
    }
    part.events.on("pre-submit", cancelAdvance);
    part.events.on("post-submit", () => {
      if (!isCurrent()) return;
      cancelAdvance();
      if (!part.answered || part.isDirty || !(part.marks > 0 && part.score >= part.marks)) return;
      allowEquationWrap(section);
      if (!correctIds.has(questionId)) {
        correctIds.add(questionId);
        progress.meter.value = correctIds.size;
        progress.score.textContent = `${correctIds.size} / ${questions.length}問 正解`;
      }
      if (group.autoAdvance === false) return;
      const following = questions[index + 1];
      if (!following || correctIds.size === questions.length) return;
      if (following.group !== group) {
        if (group.autoAdvanceToNextGroup === false) return;
        if (questions.some((item, offset) => item.group === group && !correctIds.has(ids[offset]))) return;
      }
      advanceTimer = setTimeout(() => {
        if (isCurrent() && !part.isDirty) void show(index + 1);
      }, exerciseSettings.continuousAdvanceDelayMs);
    });

    if (focusPrompt || input) requestAnimationFrame(() => {
      if (!isCurrent()) return;
      const prompt = section.querySelector(".classroom-question-card > .prompt");
      if (input) input.focus({ preventScroll: true });
      else {
        prompt.tabIndex = -1;
        prompt.focus({ preventScroll: true });
      }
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
    status.textContent = isLowerElementary ? "もんだいを よみこんでいます。" : "問題を読み込んでいます。";
    host.dataset.examSource = urls[index];
    host.dataset.historyQuestionId = ids[index];
    host.dataset.historyQuestionNumber = String(index + 1);
    host.dataset.historyQuestionIds = JSON.stringify(ids);
    // Only legacy-history classification needs the IDs from both chapter modes.
    if (view.split) host.dataset.legacyKnownQuestionIds = JSON.stringify(fixedSet.ids);
    try {
      await bootExam(host, status, "basic", false);
      const exam = host.querySelector("numbas-exam");
      await waitForControls(exam);
      await exam.exam.signals.on("begin");
      if (continuous) await connectQuestion(exam, index, focusPrompt);
      if (requestedIndex >= 0 && focusPrompt) {
        const url = new URL(location.href);
        url.searchParams.set("question", ids[index]);
        history.replaceState(history.state, "", url);
      }
      status.textContent = "";
    } catch (error) {
      console.error(error);
      status.textContent = isLowerElementary ? "もんだいを ひょうじできませんでした。" : "問題を表示できませんでした。";
    } finally {
      busy = false;
      updateControls();
    }
  }
  previous.addEventListener("click", () => { if (canMove(-1)) void show(current - 1); });
  next.addEventListener("click", () => { if (canMove(1)) void show(current + 1); });
  if (continuous) window.addEventListener("pagehide", cancelAdvance);
  const moved = fixedSet && requestedIndex < 0 && requestedId?.startsWith(chapterId + "-M")
    && await (await related)?.movedQuestionURL(requestedId, params.get("relatedGroup"));
  if (moved) location.replace(moved.href);
  else await show(Math.max(0, requestedIndex));
} catch (error) {
  console.error(error);
  status.textContent = isLowerElementary ? "もんだいを よみこめませんでした。" : "問題を読み込めませんでした。";
}
