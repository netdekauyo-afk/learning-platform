import { examQuestions, questionIds, questionProgress, isRecognizedCorrect, initializeRecognitionRule, readExamSource,
  mainQuestionSet, subjectQuestionTypes, mainSetHistory, calculationId,
  readCalculationIds, normalizeQuestionPath, lessonHistoryKey, readQuestionHistory, matchesHistoryKey } from "./question-progress.js?v=history-unification-1";
import { normalizeHistory, lessonHistoryContext } from "./history-normalize.js?v=history-unification-1";

const marks = Object.freeze({ single: "○", oneOfTwo: "◯", both: "◎" });

// Shared main-question mark layout for lists that do not style it themselves
// (science, grade-3 math, advance lessons). Japanese rows keep their ◯/◎
// mark inside the links, so they are excluded from the extra grid column.
try {
  const style = document.createElement("style");
  style.textContent = `
    .lesson-item[data-main-question-set]:not([data-progress-exam]) {
      grid-template-columns: 2.6rem minmax(0, 1fr) auto auto;
    }
    .main-question-progress {
      display: inline-flex; align-items: baseline; justify-content: center;
      gap: 3px; white-space: nowrap; font-size: 1rem; font-weight: 700;
    }
    .main-question-progress-mark { display: inline-block; width: 1em; text-align: center; }
    .main-question-progress-mark[data-position="1"] { color: #FF5A62; }
    .main-question-progress-mark[data-position="2"] { color: #FFD447; }
    .main-question-progress-mark[data-position="3"] { color: #FF79B0; }
    @media (max-width: 640px) {
      .lesson-item[data-main-question-set]:not([data-progress-exam]) {
        grid-template-columns: 2.1rem minmax(0, 1fr) auto;
      }
      .lesson-item[data-main-question-set]:not([data-progress-exam]) > .lesson-links {
        grid-column: 2 / -1;
      }
    }`;
  document.head?.append(style);
} catch { /* Marks still render without the shared layout. */ }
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
        worker ??= new Worker(new URL("./question-progress.js?v=history-unification-1", import.meta.url),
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
        if (card.ids) {
          const { openCalculation } = await import("./calculation-store.js?v=history-unification-1");
          card.store = await openCalculation(card.path, card.ids, recognitionStartedAt);
          card.store.watch(async legacy => {
            try { await card.store.sync(legacy); card.update(); }
            catch { card.unavailable(); }
          });
          card.update();
        } else card.unavailable();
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
    const path = normalizeQuestionPath(url.pathname);
    const id = calculationId(path);
    if (!id || url.origin !== location.origin) continue;
    const row = normal.closest(".chapter-summary");
    const name = row.querySelector(".chapter-name").textContent.trim();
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
      path,
      unavailable() {
        count.textContent = "進捗を表示できません";
        bar.hidden = true;
        normal.textContent = "通常練習";
        setReview(null);
      },
      update() {
        const { correct, review, last } = this.store.data;
        const saved = this.store.resume.normal;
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
}

if (document.body?.hasAttribute("data-calculation-training")) prepareTrainingList();

function prepareProgress(row) {
  const link = row.querySelector('[data-kind="questions"][data-published="true"]');
  if (!link?.dataset.target) return;
  const key = lessonHistoryKey(new URL(link.dataset.target, location.href).pathname);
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
        // Japanese lessons can have a single check or the earlier two-question sequence.
        if (![1, 2].includes(questions.length) || questions.some(({ question }) => question.parts?.length !== 1)) return null;
        let set = null;
        try { set = mainQuestionSet(exam); } catch { /* cached pre-unification exam */ }
        if (!set) {
          const ids = await questionIds(questions);
          return new Set(ids).size === questions.length ? { ids, context: null } : null;
        }
        return { ids: set.ids, context: await lessonHistoryContext(exam, set) };
      })().catch((error) => {
        idsPromise = undefined;
        throw error;
      });
    }
    return idsPromise;
  }

  const update = () => {
    const sequence = ++updateSequence;
    const records = readQuestionHistory(key) ?? [];
    // Do not fetch 120 exams for lessons with no marked answer at all.
    if (!records.some((record) => record?.kind === "correct" || record?.kind === "wrong")) {
      mark.hidden = true;
      return;
    }
    void loadQuestionIds().then((loaded) => {
      if (sequence !== updateSequence) return;
      const ids = loaded?.ids;
      const judged = loaded?.context
        ? normalizeHistory(records, { ...loaded.context, level: "basic" })
            .filter((record) => record.identified && record.role === "main" && record.level === "basic")
        : records;
      const single = ids?.length === 1;
      const count = single ? Number(isRecognizedCorrect(judged, ids[0], recognitionStartedAt))
        : ids ? questionProgress(judged, ids, recognitionStartedAt) : 0;
      mark.hidden = count === 0;
      mark.textContent = count === 2 ? marks.both : count === 1 ? (single ? marks.single : marks.oneOfTwo) : "";
      const description = "基礎問題" + (ids?.length ?? 0) + "問中" + count + "問正解";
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
    if (matchesHistoryKey(event.key, key)) update();
  });
}

// The course row opts in with the source URL. Its exam supplies all names and IDs.
async function prepareMainMarks(row) {
  const link = row.querySelector('a[data-kind="questions"][data-published="true"]');
  const actions = row.querySelector(".lesson-links");
  if (!link?.dataset.target || !actions) return;
  const exam = await readExamSource(new URL(row.dataset.mainQuestionSet, location.href));
  const set = mainQuestionSet(exam);
  const rowId = row.dataset.lessonId || row.dataset.advanceId || row.id;
  if (set.lessonId !== rowId) throw new Error("授業と教材のIDが一致しません。");
  const historyContext = await lessonHistoryContext(exam, set);
  const pathname = new URL(link.dataset.target, location.href).pathname;
  const key = lessonHistoryKey(pathname);
  const progress = document.createElement("span");
  progress.className = "main-question-progress";
  progress.setAttribute("role", "img");
  const palette = ["1", "2", "3"];
  const nodes = set.mains.map((_, index) => {
    const node = document.createElement("span");
    node.className = "main-question-progress-mark";
    node.dataset.position = palette[index % palette.length];
    node.setAttribute("aria-hidden", "true");
    progress.append(node);
    return node;
  });
  row.insertBefore(progress, actions);
  function update() {
    const records = normalizeHistory(
      mainSetHistory(readQuestionHistory(key) ?? [], set, pathname),
      { ...historyContext, level: "basic" })
      .filter((record) => record.identified && record.role === "main" && record.level === "basic");
    const labels = set.mains.map(({ id, label }, index) => {
      const recognized = isRecognizedCorrect(records, id, recognitionStartedAt);
      nodes[index].textContent = recognized ? marks.single : "";
      return label + (recognized ? "正解" : "未正解");
    });
    progress.setAttribute("aria-label", labels.join("、"));
  }
  update();
  window.addEventListener("pageshow", update);
  window.addEventListener("storage", (event) => { if (matchesHistoryKey(event.key, key) || set.mains.some((main) => main.historyFrom)) update(); });
}

for (const row of document.querySelectorAll(".lesson-item[data-main-question-set]")) {
  // Japanese rows keep the ◯/◎ progress mark below instead of per-question ○.
  if (row.dataset.progressExam) continue;
  void prepareMainMarks(row).catch((error) => console.error("主問題の学習状況を表示できませんでした。", error));
}

for (const row of document.querySelectorAll("[data-progress-exam]")) {
  // Rows may also carry data-main-question-set (Japanese after history
  // unification); they are excluded from per-question ○ above, so the
  // ◯/◎ mark must still be prepared here.
  try {
    prepareProgress(row);
  } catch (error) {
    console.error("学習状況を表示できませんでした。", error);
  }
}
