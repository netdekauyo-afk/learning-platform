import {
  examQuestions, questionIds, questionTypeLabel, subjectQuestionTypes, mainQuestionSet, readExamSource,
  definitionId, isRecognizedCorrect, initializeRecognitionRule, mainSetHistory,
  lessonHistoryKey, readQuestionHistory, matchesHistoryKey
} from "./question-progress.js?v=history-unification-1";
import { normalizeHistory, lessonHistoryContext } from "./history-normalize.js?v=history-unification-1";

// Load the lesson's own HTML once and let the page scroll as its content changes.
function createActivityFrame(src, title) {
  const frame = document.createElement("iframe");
  frame.title = title;
  frame.src = src;
  frame.addEventListener("load", () => {
    const body = frame.contentDocument?.body;
    if (!body) return;
    new ResizeObserver(() => {
      const height = Math.ceil(body.getBoundingClientRect().height);
      if (height) frame.style.height = height + "px";
    }).observe(body);
  });
  return frame;
}

try {
  const host = document.getElementById("numbas-host");
  const source = host?.dataset.sequenceSource;
  if (!source) throw new Error("問題データの参照先が設定されていません。");
  const examData = await readExamSource(source);
  // Explore lessons run as one authored exam; single-part lessons (Japanese)
  // keep the per-question card display but now author fixed IDs too, so
  // identity and history reading are unified either way.
  let fixedSet = null;
  try { fixedSet = mainQuestionSet(examData); } catch { /* cached pre-unification exam */ }
  const set = host.hasAttribute("data-main-question-set") ? fixedSet : null;
  if (host.hasAttribute("data-main-question-set") && !set) throw new Error("教材の主問題IDを確認できませんでした。");
  const questions = examQuestions(examData);
  if (!questions.length) throw new Error("問題が見つかりません。");
  const recognitionStartedAt = initializeRecognitionRule();
  const historyContext = fixedSet ? await lessonHistoryContext(examData, fixedSet) : null;
  let ids = [];
  try {
    ids = fixedSet ? fixedSet.ids : await questionIds(questions);
    if (new Set(ids).size !== ids.length) throw new Error("設問を識別できません。");
  } catch (error) {
    console.error(error);
    ids = [];
    const warning = document.createElement("p");
    warning.setAttribute("role", "status");
    warning.textContent = "設問ごとの学習記録を準備できませんでした。問題は解くことができます。";
    document.getElementById("question-progress").after(warning);
  }

  const sources = set ? [] : questions.map(({ group, groupIndex, question }) => URL.createObjectURL(new Blob([
    JSON.stringify({ ...examData, question_groups: [{ ...group, questions: [question],
      questionNames: (group.questionNames || []).slice(groupIndex, groupIndex + 1),
      variable_overrides: (group.variable_overrides || []).slice(groupIndex, groupIndex + 1)
    }] })
  ], { type: "application/json" })));
  const requested = new URLSearchParams(location.search).get("question");
  const fixedIndex = fixedSet ? ids.indexOf(requested) : -1;
  const ordinal = Number(requested || 1);
  let current = Number.isInteger(ordinal) && ordinal >= 1 && ordinal <= questions.length ? ordinal - 1 : 0;
  if (fixedIndex >= 0) current = fixedIndex;
  let switching = true;
  let bootExam;
  const questionHosts = new Map();
  let runningExam;
  const status = document.getElementById("numbas-status");
  const progress = document.getElementById("question-progress");
  const previous = document.getElementById("question-previous");
  const next = document.getElementById("question-next");
  const historyKey = lessonHistoryKey(location.pathname);

  const tabs = document.createElement("div");
  tabs.className = "question-type-tabs";
  tabs.toggleAttribute("data-main-question-set", Boolean(set));
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "基本問題の種類");
  const panel = document.createElement("div");
  panel.id = "question-type-panel";
  panel.setAttribute("role", "tabpanel");

  // The optional activity is a tab only. Keep the exam index, IDs and history intact.
  const interactiveSource = host.dataset.interactiveSrc;
  const activity = interactiveSource ? document.createElement("div") : null;
  if (activity) {
    activity.id = "interactive-panel";
    activity.setAttribute("role", "tabpanel");
    activity.hidden = true;
  }

  const defaults = subjectQuestionTypes();
  const labels = questions.map(({ group, groupIndex, question }, index) =>
    set ? set.mains[index].label : questionTypeLabel(question, index, false, {
      defaults, examName: examData.name, groupName: group.questionNames?.[groupIndex]
    }));
  const tabLabels = activity ? [...labels, "操作して答えを当てよう"] : labels;
  const buttons = tabLabels.map((label, index) => {
    const targetPanel = index < questions.length ? panel : activity;
    const button = document.createElement("button");
    button.type = "button";
    button.id = "question-type-tab-" + (index + 1);
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", targetPanel.id);
    const title = document.createElement("span");
    title.textContent = label;
    button.append(title);
    if (targetPanel === panel) {
      const mark = document.createElement("span");
      mark.className = "question-type-mark";
      mark.setAttribute("aria-hidden", "true");
      button.append(mark);
    } else {
      activity.setAttribute("aria-labelledby", button.id);
    }
    button.addEventListener("click", () => selectTab(index));
    button.addEventListener("keydown", (event) => {
      let target;
      if (event.key === "ArrowRight") target = (index + 1) % buttons.length;
      else if (event.key === "ArrowLeft") target = (index + buttons.length - 1) % buttons.length;
      else if (event.key === "Home") target = 0;
      else if (event.key === "End") target = buttons.length - 1;
      else return;
      event.preventDefault();
      if (!switching) {
        buttons[target].focus();
        selectTab(target);
      }
    });
    tabs.append(button);
    return button;
  });
  function selectTab(index) {
    if (switching) return;
    const showActivity = index === questions.length;
    if (activity && panel.hidden !== showActivity) {
      panel.hidden = showActivity;
      activity.hidden = !showActivity;
      if (showActivity && !activity.firstElementChild) {
        activity.append(createActivityFrame(interactiveSource, tabLabels[index]));
      }
      updateControls();
      host.dispatchEvent(new Event("classroom:panel-change", { bubbles: true }));
    }
    if (!showActivity) void showQuestion(index);
  }
  function setQuestionSource(target = host) {
    target.dataset.examSource = target === host ? source : sources[current];
    target.dataset.historyQuestionId = ids[current] || "";
    target.dataset.historyQuestionNumber = String(current + 1);
    target.dataset.historyQuestionIds = JSON.stringify(ids);
    if (historyContext) {
      target.dataset.historyLessonId = historyContext.lessonId;
      target.dataset.historyHashMap = JSON.stringify(Object.fromEntries(historyContext.hashToFixed));
      target.dataset.historyFromMap = JSON.stringify(historyContext.historyFrom);
    }
  }
  function refreshMarks() {
    let records = readQuestionHistory(historyKey) ?? [];
    if (set) records = mainSetHistory(records, set);
    if (historyContext) {
      records = normalizeHistory(records, { ...historyContext, level: "basic" })
        .filter((record) => record.identified && record.role === "main" && record.level === "basic");
    }
    labels.forEach((label, index) => {
      const button = buttons[index];
      const recognized = !!ids[index] && isRecognizedCorrect(records, ids[index], recognitionStartedAt);
      button.querySelector(".question-type-mark").classList.toggle("is-recognized", recognized);
      button.setAttribute("aria-label", label + (recognized ? "、正解認定済み" : "、未認定"));
    });
  }
  function updateControls() {
    progress.textContent = "問題 " + (current + 1) + " / " + questions.length;
    previous.disabled = switching || current === 0;
    next.disabled = switching || current === questions.length - 1;
    const selected = panel.hidden ? questions.length : current;
    buttons.forEach((button, index) => {
      button.setAttribute("aria-selected", String(index === selected));
      button.tabIndex = index === selected ? 0 : -1;
    });
    tabs.setAttribute("aria-busy", String(switching));
    panel.setAttribute("aria-labelledby", buttons[current].id);
    refreshMarks();
  }
  function waitForExam(container) {
    container.addEventListener("numbas:loaded", (event) => {
      if (set) {
        const exam = event.target;
        runningExam = exam.exam;
        runningExam.signals.on("begin", () => {
          switching = false;
          selectRunningQuestion(current);
          updateControls();
        });
        exam.addEventListener("click", (click) => {
          if (click.composedPath().some((node) => node.hasAttribute?.("data-classroom-menu"))) {
            click.stopPropagation();
            buttons[current].focus();
          }
        }, true);
      } else {
        switching = false;
        updateControls();
      }
    }, { capture: true, once: true });
  }

  async function displayLegacyQuestion() {
    const selected = current;
    for (const [index, item] of questionHosts) item.hidden = index !== selected;
    let item = questionHosts.get(selected);
    if (item) {
      switching = false;
      updateControls();
      host.dispatchEvent(new Event("classroom:panel-change", { bubbles: true }));
      return;
    }
    item = document.createElement("div");
    item.dataset.sequenceSource = source;
    setQuestionSource(item);
    questionHosts.set(selected, item);
    host.append(item);
    host.dispatchEvent(new Event("classroom:panel-change", { bubbles: true }));
    waitForExam(item);
    status.textContent = "問題を読み込んでいます。";
    try {
      await bootExam(item, status, "basic", true);
    } catch (error) {
      questionHosts.delete(selected);
      item.remove();
      throw error;
    }
  }

  function selectRunningQuestion(index) {
    const target = runningExam.questionList.findIndex((q) => definitionId(q.parts[0]) === ids[index]);
    if (target < 0) throw new Error("表示する主問題が見つかりません。");
    runningExam.tryChangeQuestion(target);
    return runningExam.currentQuestion === runningExam.questionList[target];
  }

  async function showQuestion(index) {
    if (switching || index < 0 || index >= questions.length || index === current) return;
    if (set && !selectRunningQuestion(index)) return;
    switching = !set;
    current = index;
    updateControls();
    setQuestionSource();
    const currentUrl = new URL(location.href);
    currentUrl.searchParams.set("question", fixedIndex >= 0 ? ids[current] : String(current + 1));
    history.replaceState(history.state, "", currentUrl);
    if (set) return;
    status.textContent = "問題を読み込んでいます。";
    try {
      await displayLegacyQuestion();
    } catch (error) {
      console.error(error);
      status.textContent = "問題を表示できませんでした。";
      switching = false;
      updateControls();
    }
  }
  previous.addEventListener("click", () => { void showQuestion(current - 1); });
  next.addEventListener("click", () => { void showQuestion(current + 1); });
  host.addEventListener("classroom:history-changed", refreshMarks);
  window.addEventListener("pageshow", refreshMarks);
  window.addEventListener("storage", (event) => {
    if (matchesHistoryKey(event.key, historyKey) || set?.mains.some((main) => main.historyFrom)) refreshMarks();
  });

  setQuestionSource();
  updateControls();
  const loader = await import("./loader.js?v=history-unification-1");
  bootExam = loader.bootExam;
  const basicPanel = host.parentElement;
  basicPanel.insertBefore(tabs, status);
  basicPanel.insertBefore(panel, status);
  if (activity) panel.after(activity);
  panel.append(progress, status, host, document.getElementById("question-switcher"));
  if (set) {
    waitForExam(host);
    await bootExam(host, status, "basic", true, { examData, set });
  } else {
    await loader.prepareRuntime();
    await displayLegacyQuestion();
  }
} catch (error) {
  console.error(error);
  document.getElementById("numbas-status").textContent = "問題を読み込めませんでした。";
}
