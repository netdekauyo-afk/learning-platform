import { chapterQuestionExam, examQuestions, questionIds, readExamSource, mainQuestionSet,
  calculationId, initializeRecognitionRule, normalizeQuestionPath } from "./question-progress.js?v=history-unification-1";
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

function mountProgress(questions, ids, show, calculation) {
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
        if (!calculation && group.tabMode === "group" && group === questions[current]?.group) return;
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

// Keep the full, original exam indices even when only missed questions are visible.
// Only in-progress rounds need a bookmark. Lifetime and review counts always come
// from the unmodified history, including attempts made before this feature.
function prepareCalculation({ questions, ids, progress, show, cancelAdvance, schedule, updateControls, store }) {
  const positions = new Map(ids.map((id, i) => [id, i]));
  const groups = new Map();
  for (const [i, { group }] of questions.entries()) {
    const tabGroup = progress.tabs.has(ids[i]) ? ids[i] : group;
    if (!groups.has(tabGroup)) groups.set(tabGroup, []);
    groups.get(tabGroup).push(i);
  }
  const meterBox = progress.meter.parentElement;
  const tabs = document.querySelector(".question-type-tabs");
  const controls = document.createElement("div");
  controls.className = "training-modes";
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "練習方法");
  (tabs || meterBox).before(controls);
  const actions = document.createElement("div");
  actions.className = "training-actions";
  const message = document.createElement("p");
  message.className = "training-message";
  message.setAttribute("role", "status");
  meterBox.after(actions, message);

  function button(container, label, action) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.addEventListener("click", () => { if (!busy) action(); });
    container.append(el);
    return el;
  }
  const normal = button(controls, "通常練習", () => start(false));
  const review = button(controls, "復習", () => start(true));
  const retry = button(actions, "この問題をもう一度", () => show(current));
  const rewind = button(actions, "このタブの最初から", () => {
    const indices = groups.get(groupOf(current));
    atEnd = false;
    reset = indices.map(i => ids[i]);
    for (const id of reset) done.delete(id);
    void show(indices[0]);
  });
  const again = button(actions, "もう一度", () => start(reviewing, -1, true));
  const resume = button(actions, "残りの問題へ", () => show(remaining()[0]));
  const badges = new Map();
  for (const [key, tab] of progress.tabs) {
    const label = document.createElement("span");
    label.textContent = tab.textContent;
    const counts = document.createElement("span");
    counts.className = "training-counts";
    tab.replaceChildren(label, counts);
    badges.set(key, counts);
  }

  let reviewing = false;
  let data = store.data;
  let done = new Set();
  let writable = true;
  let pending = -1;
  let atEnd = false;
  let reset = false;
  let round = 0;
  let writing = false;
  const waiting = [];
  let checkLegacy = false;
  let editingVersion = 0;
  let failure;
  let initial = false;
  const mode = () => reviewing ? "review" : "normal";
  const blocked = () => busy || writing || !!failure;
  let stoppedEarly = false;
  let needsRefresh = false;
  const eligible = i => i >= 0 && i < ids.length && (!reviewing || data.review.has(ids[i]));
  const remaining = () => ids.flatMap((id, i) => eligible(i) && !done.has(id) ? [i] : []);
  const inGroup = (key, unfinished = false) => groups.get(key).filter(i =>
    eligible(i) && (!unfinished || !done.has(ids[i])));
  const groupOf = i => progress.tabs.has(ids[i]) ? ids[i] : questions[i].group;

  function setQuestionURL(index) {
    const url = new URL(location.href);
    if (!reviewing && url.searchParams.has("question") && url.searchParams.get("question") !== ids[index]) {
      url.searchParams.set("question", ids[index]);
      history.replaceState(history.state, "", url);
    }
  }

  function fail(error, retry) {
    if (failure) return;
    cancelAdvance();
    pending = -1;
    writable = false;
    host.inert = true;
    const again = document.createElement("button");
    again.type = "button";
    again.textContent = "保存を再試行";
    again.addEventListener("click", () => {
      failure = null;
      again.disabled = true;
      void retry();
    }, { once: true });
    const text = error.name === "QuotaExceededError" ? "保存容量が不足しています。" : "学習記録を保存できません。";
    failure = { text: text + "ページを閉じると未保存の内容が失われます。", again };
    updateControls();
  }

  async function save(action, onSuccess) {
    // A second submit (e.g. a fast correction) may arrive before a strict
    // transaction completes. Keep it behind the first, including on retry.
    if (writing || failure) {
      waiting.push(() => save(action, onSuccess));
      return;
    }
    writing = true;
    updateControls();
    let plan;
    try {
      plan = await store.commit(action);
    } catch (error) {
      writing = false;
      fail(error, () => save(action, onSuccess));
      return;
    }
    writing = false;
    writable = true;
    host.inert = false;
    data = store.data;
    if (action.mode === mode()) {
      round = store.round(mode());
      if (plan) {
        done = plan.done;
        atEnd = plan.finished;
        setQuestionURL(plan.index);
        onSuccess?.(plan);
      } else if (action.plan) {
        // Someone else finished/restarted the round while this tab was open.
        // Its answer is committed, but its stale position did not win.
        cancelAdvance();
        pending = -1;
        readRound();
      }
    }
    if (action.entry) {
      host.trainingHistory.refresh?.();
      host.dispatchEvent(new CustomEvent("classroom:history-changed", { bubbles: true }));
    }
    updateControls();
    if (waiting.length) return waiting.shift()();
    if (!busy && needsRefresh) restore();
    if (checkLegacy) void sync(true);
  }

  function bookmark(index) {
    if (!writable || index < 0) return;
    const restart = reset;
    reset = false;
    return save({ mode: mode(), round, reset: restart, plan: (_, solved) =>
      ({ done: solved, finished: atEnd, index, nextId: ids[index] }) });
  }

  function readRound() {
    const saved = store.resume[mode()];
    atEnd = !!saved?.finished;
    const completed = Array.isArray(saved?.correctIds) ? saved.correctIds : [];
    done = new Set(completed.filter(id => data.correct.has(id)));
  }

  function draw() {
    const left = atEnd ? [] : remaining();
    // A solved review item can leave the live pool immediately. Count it once
    // in this round, including after reload, and never feed it to auto-advance.
    const total = done.size + left.length;
    const empty = reviewing && !total;
    const group = current >= 0 ? groupOf(current) : null;
    normal.setAttribute("aria-pressed", String(!reviewing));
    review.setAttribute("aria-pressed", String(reviewing));
    normal.disabled = blocked() || !reviewing;
    review.disabled = blocked() || reviewing || !data.review.size;
    review.textContent = writable ? "復習 " + data.review.size + "問" : "復習 —";
    for (const [key, badge] of badges) {
      const indices = groups.get(key);
      const n = indices.filter(i => data.correct.has(ids[i])).length;
      const count = inGroup(key).length;
      badge.textContent = (writable ? "正解 " + n + " / " + indices.length : "記録を確認できません") +
        (reviewing ? "　復習 " + count : "");
      const tab = progress.tabs.get(key);
      tab.disabled = blocked() || !count;
      tab.setAttribute("aria-selected", String(group === key));
      if (group === key) host.setAttribute("aria-labelledby", tab.id);
    }
    meterBox.hidden = empty;
    actions.hidden = empty;
    retry.hidden = rewind.hidden = reviewing;
    again.hidden = !atEnd || (reviewing && !data.review.size);
    again.textContent = reviewing ? "もう一度復習" : "もう一度";
    resume.hidden = !stoppedEarly || !left.length;
    for (const control of actions.children) control.disabled = blocked();
    if (blocked()) previous.disabled = next.disabled = true;
    progress.meter.max = total || 1;
    progress.meter.value = done.size;
    progress.score.textContent = "今回 " + done.size + " / " + total + " 問 正解";
    counter.textContent = reviewing ? "元の" + progressLabel + " " + (current + 1) + "・残り " + left.length + "問" :
      progressLabel + " " + (current + 1) + " / " + ids.length;
    const wait = data.review.get(ids[current]);
    let notice = "";
    if (!writable) notice = "学習記録または再開位置を保存できません。";
    else if (reviewing && !data.review.size) notice = "復習する問題はありません。";
    else if (atEnd) notice = reviewing ? "今回の復習は終わりです。" : "全問正解です。";
    if ((reviewing || done.has(ids[current])) && wait > Date.now()) {
      const time = new Date(wait).toLocaleString("ja-JP", {
        month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
      });
      notice += time + " 以降にもう一度正解すると、復習から外れます。";
    }
    if (failure) message.replaceChildren(failure.text, failure.again);
    else if (message.textContent !== notice) message.textContent = notice;
  }

  function start(mode, direct = -1, fresh = false) {
    cancelAdvance();
    pending = -1;
    reviewing = mode;
    data = store.data;
    const key = mode ? "review" : "normal";
    const bookmark = fresh ? null : store.resume[key];
    round = store.round(key);
    reset = fresh || !!bookmark?.finished;
    initial = !reset && direct < 0;
    const saved = bookmark?.finished ? null : bookmark;
    const completed = Array.isArray(saved?.correctIds) ? saved.correctIds : [];
    done = new Set(completed.filter(id => data.correct.has(id)));
    atEnd = stoppedEarly = false;
    const url = new URL(location.href);
    if (mode) url.searchParams.set("practice", "review");
    else url.searchParams.delete("practice");
    if (direct < 0) url.searchParams.delete("question");
    if (url.href !== location.href) history.replaceState(history.state, "", url);

    if (mode && !data.review.size) {
      done.clear();
      current = -1;
      host.replaceChildren();
      host.removeAttribute("aria-labelledby");
      delete host.dataset.historyQuestionId;
      status.textContent = "";
      draw();
      return;
    }
    if (!remaining().length) { done.clear(); reset = true; }
    let index = positions.get(saved?.nextId) ?? -1;
    if (!mode && !bookmark && !fresh && data.last && data.correct.size < ids.length) {
      const lastIndex = positions.get(data.last.questionId);
      index = data.last.kind === "wrong" ? lastIndex : lastIndex + 1;
      if (index >= ids.length) index = ids.findIndex(id => !data.correct.has(id));
    }
    if (direct >= 0) index = direct;
    else if (!eligible(index) || (mode && done.has(ids[index]))) {
      const left = remaining();
      index = left.find(i => i > index) ?? left[0];
    }
    void show(index);
  }

  function step(offset) {
    if (current < 0) return -1;
    for (let i = current + offset; questions[i] && questions[i].group === questions[current].group; i += offset) {
      if (eligible(i)) return i;
    }
    return -1;
  }

  function choose(index) {
    const key = groupOf(index);
    if (current >= 0 && groupOf(current) === key && eligible(current)) return;
    const nextIndex = (reviewing ? inGroup(key, true)[0] : undefined) ?? inGroup(key)[0];
    if (nextIndex !== undefined) void show(nextIndex);
  }

  function shown(index, advanced) {
    pending = -1;
    stoppedEarly = false;
    if (atEnd) { done.clear(); reset = true; }
    atEnd = false;
    // Merely loading an existing bookmark must not override another tab.
    const opening = initial;
    initial = false;
    if (!advanced && (!opening || reset)) return bookmark(index);
  }

  function editing() {
    editingVersion++;
    if (pending < 0) return;
    pending = -1;
    void bookmark(current);
  }

  function record(entry) {
    const index = positions.get(entry.questionId);
    const version = editingVersion;
    const solved = entry.kind === "correct";
    const reviewMode = reviewing;
    const group = questions[index].group;
    const plan = (latest, completed) => {
      const left = ids.flatMap((id, i) =>
        (!reviewMode || latest.review.has(id)) && !completed.has(id) ? [i] : []);
      const finished = solved && !left.length;
      const following = left.find(i => i > index);
      const canLeave = group.autoAdvanceToNextGroup !== false &&
        !left.some(i => questions[i].group === group);
      const auto = solved && group.autoAdvance !== false && following !== undefined &&
        (questions[following].group === group || canLeave);
      const next = auto ? following : solved && left.length ? left[0] : index;
      return { done: completed, finished, index: next, nextId: ids[next], auto };
    };
    void save({ mode: mode(), round, entry, solved: solved && entry.questionId,
      plan: entry.kind === "reveal" ? null : plan }, result => {
      if (current !== index || version !== editingVersion || !solved) return;
      pending = result.auto ? result.index : -1;
      stoppedEarly = !atEnd && pending < 0;
      if (pending >= 0) schedule(() => {
        if (!blocked() && current === index && version === editingVersion && eligible(pending)) {
          void show(pending, true);
        }
      }, exerciseSettings.continuousAdvanceDelayMs);
    });
  }

  host.trainingHistory = {
    ruleStart: store.ruleStart,
    records: id => data.history.get(id) || [],
    counts: id => data.counts.get(id),
    older: () => data.older,
    record,
  };

  function restore() {
    if (blocked()) {
      needsRefresh = true;
      return;
    }
    needsRefresh = false;
    data = store.data;
    host.trainingHistory.refresh?.();
    readRound();
    if (round !== store.round(mode())) {
      // Keep the displayed question. A stale submission cannot reopen a
      // completed round or undo a reset that another tab committed.
      cancelAdvance();
      pending = -1;
    }
    if (reviewing && !atEnd && !eligible(current) && !done.has(ids[current])) {
      start(true);
    } else {
      if (pending >= 0 && (!eligible(pending) || done.has(ids[pending]))) {
        cancelAdvance();
        pending = -1;
        const left = remaining();
        if (left.length) return void show(left.find(i => i > current) ?? left[0], true);
        atEnd = true;
      }
      updateControls();
    }
  }
  async function sync(legacy) {
    if (failure || writing) {
      checkLegacy = true;
      return;
    }
    checkLegacy = false;
    try {
      await store.sync(legacy);
      if (failure) return;
      if (waiting.length && !writing) return waiting.shift()();
      writable = true;
      host.inert = false;
      restore();
    } catch (error) {
      if (writing) checkLegacy = true;
      else fail(error, () => sync(true));
    }
  }
  store.watch(sync);
  return { start, step, choose, draw, shown, editing, blocked, refreshIfNeeded() {
    if (needsRefresh) restore();
  } };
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
  const pathname = normalizeQuestionPath(location.pathname);
  const calculation = continuous && fixedSet && !view.split && calculationId(pathname) === chapterId;
  if (calculation) host.dataset.calculationTraining = "";
  // Keep this optional request off the exercise loading and marking path.
  const related = fixedSet && import("./related-questions.js").catch(() => null);
  const questionUrl = item => URL.createObjectURL(new Blob([
    JSON.stringify(chapterQuestionExam(data, item))
  ], { type: "application/json" }));
  // A training set can contain hundreds of items. Only make the cards that
  // are actually opened, including when the review pool is empty.
  const urls = calculation ? [] : questions.map(questionUrl);
  const { prepareRuntime, bootExam } = await import("./loader.js?v=history-unification-1");
  let store;
  if (calculation) {
    try {
      const { openCalculation } = await import("./calculation-store.js?v=history-unification-1");
      store = await openCalculation(pathname, ids, initializeRecognitionRule());
    } catch (error) {
      status.textContent = error.name === "QuotaExceededError" ?
        "保存容量が不足しています。学習記録を確認できません。" :
        "学習記録を確認できません。ページを読み込み直してください。";
      throw error;
    }
  }
  await prepareRuntime({ retryResources: continuous });
  const progress = continuous ? mountProgress(questions, ids, index => training ? training.choose(index) : show(index), calculation) : null;
  const correctIds = new Set();
  let advanceTimer;
  const cancelAdvance = () => clearTimeout(advanceTimer);
  const training = calculation && prepareCalculation({
    questions, ids, progress, show, cancelAdvance, updateControls, store,
    schedule(fn, ms) { advanceTimer = setTimeout(fn, ms); },
  });
  const destination = offset => training ? training.step(offset) : current + offset;

  function canMove(offset) {
    const target = questions[destination(offset)];
    return !busy && target && (!continuous || target.group === questions[current].group);
  }

  function updateControls() {
    counter.textContent = `${progressLabel} ${current + 1} / ${questions.length}`;
    previous.disabled = !canMove(-1);
    next.disabled = !canMove(1);
    if (training) return training.draw();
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
    const cancelPending = () => {
      cancelAdvance();
      if (training && isCurrent()) training.editing();
    };
    for (const field of section.querySelectorAll("input.numberentry")) {
      field.addEventListener("input", cancelPending);
      field.addEventListener("compositionstart", cancelPending);
    }
    if (training && part.type === "1_n_2") section.addEventListener("change", cancelPending);
    part.events.on("pre-submit", cancelPending);
    part.events.on("post-submit", () => {
      if (!isCurrent()) return;
      cancelAdvance();
      if (training) {
        if (part.answered && !part.isDirty && part.marks > 0 && part.score >= part.marks) allowEquationWrap(section);
        return; // The committed history drives progress and auto-advance.
      }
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

    if (!focusPrompt && !input) return;
    return () => {
      if (!isCurrent() || host.inert || section.contains(exam.shadowRoot.activeElement)) return;
      const prompt = section.querySelector(".classroom-question-card > .prompt");
      if (input) input.focus({ preventScroll: true });
      else {
        prompt.tabIndex = -1;
        prompt.focus({ preventScroll: true });
      }
      const top = prompt.getBoundingClientRect().top;
      if (top < 0 || top >= window.innerHeight) prompt.scrollIntoView({ block: "start", behavior: "instant" });
    };
  }

  async function show(index, advanced = false) {
    if (busy || (training && training.blocked()) || index < 0 || index >= questions.length) return;
    cancelAdvance();
    const focusPrompt = current !== -1;
    busy = true;
    current = index;
    updateControls();
    if (continuous && host.firstElementChild) host.firstElementChild.inert = true;
    status.textContent = isLowerElementary ? "もんだいを よみこんでいます。" : "問題を読み込んでいます。";
    urls[index] ??= questionUrl(questions[index]);
    host.dataset.examSource = urls[index];
    host.dataset.historyQuestionId = ids[index];
    host.dataset.historyQuestionNumber = String(index + 1);
    host.dataset.historyQuestionIds = JSON.stringify(ids);
    if (fixedSet) host.dataset.historyLessonId = fixedSet.lessonId;
    // Only legacy-history classification needs the IDs from both chapter modes.
    if (view.split) host.dataset.legacyKnownQuestionIds = JSON.stringify(fixedSet.ids);
    let focusQuestion;
    try {
      await bootExam(host, status, "basic", false);
      const exam = host.querySelector("numbas-exam");
      await waitForControls(exam);
      await exam.exam.signals.on("begin");
      if (continuous) focusQuestion = await connectQuestion(exam, index, focusPrompt);
      if (training) await training.shown(index, advanced);
      if (!training && requestedIndex >= 0 && focusPrompt) {
        const url = new URL(location.href);
        url.searchParams.set("question", ids[index]);
        history.replaceState(history.state, "", url);
      }
      status.textContent = "";
    } catch (error) {
      console.error(error);
      status.textContent = isLowerElementary ? "もんだいを ひょうじできませんでした。" : "問題を表示できませんでした。";
      return;
    } finally {
      busy = false;
      if (training) training.refreshIfNeeded();
      updateControls();
    }
    // A frame requested before the bookmark write finishes can run while busy.
    if (focusQuestion) requestAnimationFrame(focusQuestion);
  }
  previous.addEventListener("click", () => { if (canMove(-1)) void show(destination(-1)); });
  next.addEventListener("click", () => { if (canMove(1)) void show(destination(1)); });
  if (continuous) window.addEventListener("pagehide", cancelAdvance);
  const moved = fixedSet && requestedIndex < 0 && requestedId?.startsWith(chapterId + "-M")
    && await (await related)?.movedQuestionURL(requestedId, params.get("relatedGroup"));
  if (moved) location.replace(moved.href);
  else if (training) training.start(requestedIndex < 0 && params.get("practice") === "review", requestedIndex);
  else await show(Math.max(0, requestedIndex));
} catch (error) {
  console.error(error);
  if (!status.textContent.includes("学習記録")) status.textContent = isLowerElementary ? "もんだいを よみこめませんでした。" : "問題を読み込めませんでした。";
}
