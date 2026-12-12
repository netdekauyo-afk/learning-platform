import { examQuestions, questionIds, questionProgress, isRecognizedCorrect, initializeRecognitionRule, readExamSource,
  mainQuestionSet, subjectQuestionTypes, mainSetHistory, calculationId, calculationProgress,
  calculationResume, calculationResumeKey, readCalculationHistory, readCalculationIds } from "./question-progress.js?v=training-1";

const prefix = "classroom:practice-history:v1:";
const marks = Object.freeze({ single: "○", oneOfTwo: "◯", both: "◎" });
const recognitionStartedAt = initializeRecognitionRule();

// Keep normal links usable while the visible cards are populated one at a time.
function prepareTrainingList() {
  const cards = new Map();
  const pending = [];
  let loading = false;
  let worker;
  let useWorker = typeof Worker === "function";
  async function readIds(path) {
    if (useWorker) {
      try {
        worker ??= new Worker(new URL("./question-progress.js?v=training-1", import.meta.url),
          { type: "module", name: "calculation-list" });
        // The queue has only one outstanding request. A bad exam returns null;
        // only a worker startup failure needs the idle main-thread fallback.
        return await new Promise((resolve, reject) => {
          worker.onmessage = event => resolve(event.data);
          worker.onerror = event => { event.preventDefault(); reject(event); };
          worker.postMessage(path);
        });
      } catch {
        useWorker = false;
        worker?.terminate();
        worker = null;
      }
    }
    return readCalculationIds(path);
  }
  async function loadVisible() {
    if (loading) return;
    loading = true;
    while (pending.length) {
      const card = pending.shift();
      await new Promise(resolve => {
        if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 400 });
        else setTimeout(resolve, 0);
      });
      try {
        card.ids = await readIds(card.path);
        if (card.ids) card.update();
        else card.unavailable();
      } catch { card.unavailable(); }
    }
    worker?.terminate();
    worker = null;
    loading = false;
  }
  const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      pending.push(cards.get(entry.target));
    }
    void loadVisible();
  });
  for (const normal of document.querySelectorAll(".chapter-summary a.chapter-question-link")) {
    const url = new URL(normal.href);
    const id = calculationId(url.pathname);
    if (!id || url.origin !== location.origin) continue;
    const row = normal.closest(".chapter-summary");
    const name = row.querySelector(".chapter-name").textContent.trim();
    const key = prefix + url.pathname;
    const summary = document.createElement("div");
    const count = document.createElement("span");
    const bar = document.createElement("progress");
    const review = document.createElement("a");
    const reviewUrl = new URL(url);
    reviewUrl.searchParams.set("practice", "review");
    normal.textContent = "通常練習";
    count.textContent = "累計正解を確認中…";
    summary.className = "training-summary";
    bar.setAttribute("aria-label", name + "の累計正解数");
    bar.hidden = true;
    summary.append(count, bar);
    normal.before(summary);
    review.className = "chapter-question-link training-review";
    normal.after(review);
    function setReview(n) {
      review.textContent = n == null ? "復習 —" : "復習 " + n + "問";
      review.setAttribute("aria-disabled", String(!n));
      if (n) review.href = reviewUrl.href;
      else review.removeAttribute("href");
    }
    setReview(null);
    const card = {
      key, path: url.pathname, resumeKey: calculationResumeKey(url.pathname),
      unavailable() {
        count.textContent = "進捗を表示できません";
        bar.hidden = true;
        normal.textContent = "通常練習";
        setReview(null);
      },
      update() {
        if (!this.ids) return;
        const records = readCalculationHistory(key);
        if (!records) return this.unavailable();
        const { correct, review, last } = calculationProgress(this.ids, records, recognitionStartedAt);
        const saved = calculationResume(url.pathname).normal;
        const finished = saved?.finished ?? (correct.size === this.ids.length);
        normal.textContent = finished ? "通常練習・もう一度" :
          saved?.nextId || last ? "通常練習・続きから" : "通常練習";
        count.textContent = "累計正解 " + correct.size + " / " + this.ids.length + " 問";
        bar.max = this.ids.length;
        bar.value = correct.size;
        bar.hidden = false;
        setReview(review.size);
      },
    };
    cards.set(row, card);
    if (observer) observer.observe(row);
    else pending.push(card);
  }
  if (!observer) void loadVisible();
  window.addEventListener("pageshow", () => cards.forEach(card => card.update()));
  window.addEventListener("storage", event => cards.forEach(card => {
    if (!event.key || event.key === card.key || event.key === card.resumeKey) card.update();
  }));
}

if (document.body?.hasAttribute("data-calculation-training")) prepareTrainingList();

function prepareProgress(row) {
  const link = row.querySelector('[data-kind="questions"][data-published="true"]');
  if (!link?.dataset.target) return;
  const key = prefix + new URL(link.dataset.target, location.href).pathname;
  const mark = document.createElement("span");
  mark.className = "lesson-progress-mark";
  mark.hidden = true;
  link.after(mark);
  let idsPromise;
  let updateSequence = 0;

  function loadQuestionIds() {
    if (!idsPromise) {
      idsPromise = (async () => {
        const response = await fetch(new URL(row.dataset.progressExam, location.href));
        if (!response.ok) throw new Error("問題データを読み込めませんでした。");
        const raw = await response.text();
        const exam = JSON.parse(raw.replace(/^\s*\/\/[^\n]*\r?\n/, ""));
        const questions = examQuestions(exam);
        // These markers represent two independently marked, single-part questions.
        if (questions.length !== 2 || questions.some(({ question }) => question.parts?.length !== 1)) return null;
        const ids = await questionIds(questions);
        return new Set(ids).size === 2 ? ids : null;
      })().catch((error) => {
        idsPromise = undefined;
        throw error;
      });
    }
    return idsPromise;
  }

  const update = () => {
    const sequence = ++updateSequence;
    let records;
    try {
      records = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(records)) records = [];
    } catch {
      mark.hidden = true;
      return;
    }
    // Do not fetch 120 exams for lessons with no identifiable marked answer.
    if (!records.some((record) => record?.questionId && (record.kind === "correct" || record.kind === "wrong"))) {
      mark.hidden = true;
      return;
    }
    void loadQuestionIds().then((ids) => {
      if (sequence !== updateSequence) return;
      const count = ids ? questionProgress(records, ids, recognitionStartedAt) : 0;
      mark.hidden = count === 0;
      mark.textContent = count === 2 ? marks.both : count === 1 ? marks.oneOfTwo : "";
      const description = "基礎問題2問中" + count + "問正解";
      mark.setAttribute("aria-label", description);
      mark.title = description;
    }).catch((error) => {
      if (sequence === updateSequence) mark.hidden = true;
      console.error("学習状況を表示できませんでした。", error);
    });
  };
  update();
  window.addEventListener("pageshow", update);
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) update();
  });
}

// Some one-question lesson lists show a separate mark for each difficulty.
// Keep the existing lesson-level history keys and mark appearance unchanged.
function prepareDifficultyProgress() {
  const singleQuestionLabel = /\/junior-high\/grade-1\/math(?:\/index\.html|\/)?$/.test(location.pathname) ? subjectQuestionTypes()[0] : "";
  const levels = singleQuestionLabel ? [{ id: "basic", label: singleQuestionLabel }] : [
    { id: "basic", label: "基礎" },
    { id: "standard", label: "標準" },
    { id: "advanced", label: "発展" },
  ];
  const rows = [];
  document.querySelectorAll(".lesson-item[data-lesson-id]").forEach((row) => {
    if (row.dataset.mainQuestionSet) return;
    const questionLink = row.querySelector('a[data-kind="questions"]');
    const actions = row.querySelector(".lesson-links");
    if (!actions || !questionLink || questionLink.dataset.published !== "true") return;
    const pathname = new URL(questionLink.dataset.target, location.href).pathname;
    const progress = document.createElement("span");
    progress.className = "difficulty-progress";
    progress.setAttribute("role", "img");
    const levelMarks = levels.map((level) => {
      const mark = document.createElement("span");
      mark.className = "difficulty-progress-mark";
      mark.dataset.level = level.id;
      mark.setAttribute("aria-hidden", "true");
      progress.append(mark);
      return { id: level.id, label: level.label, node: mark };
    });
    row.insertBefore(progress, actions);
    rows.push({ progress, marks: levelMarks, pathname });
  });

  function refreshDifficultyProgress() {
    rows.forEach((row) => {
      const labels = [];
      row.marks.forEach((mark) => {
        const key = prefix + row.pathname + (mark.id === "basic" ? "" : ":" + mark.id);
        let correct = false;
        try {
          const history = JSON.parse(localStorage.getItem(key) || "[]");
          correct = isRecognizedCorrect(history, null, recognitionStartedAt);
        } catch (error) { /* A missing or unreadable record leaves the slot blank. */ }
        mark.node.textContent = correct ? marks.single : "";
        labels.push(mark.label + (correct ? "正解" : "未正解"));
      });
      row.progress.setAttribute("aria-label", labels.join("、"));
    });
  }
  refreshDifficultyProgress();
  window.addEventListener("pageshow", refreshDifficultyProgress);
}

// The course row opts in with the source URL. Its exam supplies all names and IDs.
async function prepareMainMarks(row) {
  const link = row.querySelector('a[data-kind="questions"][data-published="true"]');
  const actions = row.querySelector(".lesson-links");
  if (!link?.dataset.target || !actions) return;
  const set = mainQuestionSet(await readExamSource(new URL(row.dataset.mainQuestionSet, location.href)));
  if (set.lessonId !== row.dataset.lessonId) throw new Error("授業と教材のIDが一致しません。");
  const pathname = new URL(link.dataset.target, location.href).pathname;
  const key = prefix + pathname;
  const progress = document.createElement("span");
  progress.className = "difficulty-progress";
  progress.setAttribute("role", "img");
  const palette = ["basic", "standard", "advanced"];
  const nodes = set.mains.map((_, index) => {
    const node = document.createElement("span");
    node.className = "difficulty-progress-mark";
    node.dataset.level = palette[index % palette.length];
    node.setAttribute("aria-hidden", "true");
    progress.append(node);
    return node;
  });
  row.insertBefore(progress, actions);
  function update() {
    let records = [];
    try { records = JSON.parse(localStorage.getItem(key) || "[]"); } catch { /* Unavailable history. */ }
    records = mainSetHistory(records, set, pathname);
    const labels = set.mains.map(({ id, label }, index) => {
      const recognized = isRecognizedCorrect(records, id, recognitionStartedAt);
      nodes[index].textContent = recognized ? marks.single : "";
      return label + (recognized ? "正解" : "未正解");
    });
    progress.setAttribute("aria-label", labels.join("、"));
  }
  update();
  window.addEventListener("pageshow", update);
  window.addEventListener("storage", (event) => { if (event.key === key || event.key === null || set.mains.some((main) => main.historyFrom)) update(); });
}

for (const row of document.querySelectorAll(".lesson-item[data-main-question-set]")) {
  void prepareMainMarks(row).catch((error) => console.error("主問題の学習状況を表示できませんでした。", error));
}

for (const row of document.querySelectorAll("[data-progress-exam]")) {
  if (row.dataset.mainQuestionSet) continue;
  try {
    prepareProgress(row);
  } catch (error) {
    console.error("学習状況を表示できませんでした。", error);
  }
}

if (document.body?.hasAttribute("data-difficulty-progress")) {
  try {
    prepareDifficultyProgress();
  } catch (error) {
    console.error("学習状況を表示できませんでした。", error);
  }
}
