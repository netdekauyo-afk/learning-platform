// Static Classroom worksheet controls adapted from the existing Sites implementation.
const translations = {
  "question.submit part": "答え合わせ",
  "question.show steps": "ヒントを表示",
  "question.hide steps": "ヒントを隠す",
  "question.show steps no penalty": "",
  "question.hide steps no penalty": "",
  "question.answer saved": "確認済み",
  "part.input title": "{{name}}の答え",
  "part.feedback title": "{{name}}の採点の詳細",
  "part.feedback": "採点の詳細",
  "part.there is new feedback": "採点結果が更新されました。",
  "part.correct answer": "正しい答え",
  "part.correct answer title": "{{name}}の正しい答え",
  "part.feedback out of date": "答えを変更したら、もう一度答え合わせをしてください。",
  "question.score feedback.score total actual": "{{score,niceNumber}} / {{marks,niceNumber}} 点",
  "question.nav.label": "問題の操作",
  "question.progress": "問題の進み具合",
  "question.back to previous part": "基本問題に戻る",
  "part.choose next part.answered": "次に進む問題を選ぶ",
  "part.choose next part.unanswered": "または、次の操作を選ぶ",
  "part.reached dead end": "この問題はここまでです。",
  "control.style options": "表示設定",
  "modal.style.main font": "書体",
  "modal.style.font.sans serif": "ゴシック体",
  "modal.style.font.serif": "明朝体",
  "modal.style.font.monospace": "等幅",
  "modal.style.text size": "文字の大きさ",
  "modal.style.font weight": "文字の太さ",
  "modal.style.spacing": "余白",
  "modal.style.colour scheme": "配色",
  "modal.style.automatic colour scheme": "標準",
  "modal.style.light colour scheme": "ライト",
  "modal.style.dark colour scheme": "ダーク",
  "modal.style.custom colour scheme": "色を個別に指定",
  "modal.style.background colour": "背景",
  "modal.style.text colour": "文字",
  "modal.style.main colour": "メインカラー",
  "modal.style.primary colour": "主要なボタン",
  "modal.style.link colour": "リンク",
  "modal.style.success colour": "正解",
  "modal.style.info colour": "案内",
  "modal.style.warning colour": "注意",
  "modal.style.danger colour": "エラー",
  "modal.style.muted colour": "補足",
  "modal.style.highlight colour": "強調",
  "modal.style.reset to defaults": "標準に戻す",
  "modal.forced colours warning": "端末の設定で表示色が指定されています。",
  "accessibility statement": "Numbasのアクセシビリティガイド",
  "page.skip to content": "問題へ移動",
  "lightbox.zoom in on image": "図を拡大",
  "modal.confirm": "確認",
  "modal.ok": "確認",
};
const outcomes = {
  correct: ["○", "正解"],
  partial: ["△", "一部正解"],
  wrong: ["✕", "不正解"],
};

export async function setExerciseLanguage() {
  window.Numbas.locale.set_preferred_locale("ja-JP");
  window.i18next.addResourceBundle("ja-jp", "translation", translations, true, true);
  await window.i18next.changeLanguage("ja-jp");
}

// The persisted answer is text for number entry, or the stable zero-based radio value.
export function partAnswers(part) {
  const draft = String(part.display.studentAnswer() ?? "");
  if (!part.answered) return { draft, submitted: null };
  if (part.type === "1_n_2") {
    const index = part.ticks.findIndex((row) => row[0]);
    return { draft, submitted: index < 0 ? null : String(index) };
  }
  return { draft, submitted: String(part.studentAnswer ?? "") };
}

export function restorePartAnswers(part, saved) {
  function stage(value) {
    if (part.type === "1_n_2") {
      const index = /^\d+$/.test(value) && Number(value) < part.numAnswers ? Number(value) : null;
      part.storeTick({ answer: index, choice: 0 });
      part.display.studentAnswer(index === null ? "" : String(index));
    } else {
      part.display.restoreAnswer(value);
      part.storeAnswer(value, true);
    }
  }
  if (saved.submitted?.trim()) {
    stage(saved.submitted);
    part.submit();
  }
  if (saved.draft !== partAnswers(part).draft) stage(saved.draft);
}

export function hasCheckedAnswer(part) {
  if (part.type === "gapfill") return part.answered && !part.isDirty && part.gaps.every(hasCheckedAnswer);
  const { draft, submitted } = partAnswers(part);
  return submitted !== null && draft.trim() !== "" && !part.isDirty && draft.trim() === submitted.trim();
}

function prepareHint(prompt, inputId, inline) {
  const content = prompt.querySelector(".hint-content");
  if (!content) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hint-toggle";
  content.id = inputId + "-hint";
  button.setAttribute("aria-controls", content.id);
  function setOpen(open) {
    content.hidden = !open;
    if (inline) button.hidden = open;
    button.setAttribute("aria-expanded", String(open));
    button.textContent = open && !inline ? "ヒントを隠す" : "ヒントを表示";
  }
  setOpen(false);
  button.addEventListener("click", () => setOpen(content.hidden));
  const hintPanel = document.createElement("div");
  hintPanel.className = inline ? "worksheet-hint continuous-inline-hint" : "worksheet-hint";
  hintPanel.append(button, content);
  return { panel: hintPanel, open: () => setOpen(true) };
}

function numericControl(part, section, answer, index, continuous) {
  const numbers = part.type === "gapfill" ? part.gaps : [part];
  const fields = numbers.map(numeric => numeric.display.html.querySelector(".student.answer input.numberentry"));
  let active = 0;
  const composingFields = new Set();
  for (const [i, input] of fields.entries()) {
    const numeric = numbers[i];
    input.addEventListener("focus", () => { active = i; });
    const touchPad = continuous && matchMedia("(pointer: coarse)").matches;
    input.inputMode = touchPad ? "none" : "decimal";
    if (touchPad) {
      // Programmatic focus uses the keypad. A deliberate tap still permits native typing.
      input.addEventListener("pointerdown", () => { input.inputMode = "decimal"; });
      input.addEventListener("blur", () => { input.inputMode = "none"; });
    }
    input.maxLength = 128;
    input.placeholder = "入力";
    function normalizeInput() {
      const value = input.value.replace(/[０-９＋－．／−]/g, (character) =>
        character === "−" ? "-" : character.normalize("NFKC"),
      );
      if (value !== input.value) {
        const { selectionStart, selectionEnd } = input;
        input.value = value;
        input.setSelectionRange(selectionStart, selectionEnd);
      }
    }
    input.addEventListener("compositionstart", () => composingFields.add(input));
    input.addEventListener("input", (event) => {
      if (!composingFields.has(input) && !event.isComposing) normalizeInput();
    }, true);
    input.addEventListener("compositionend", () => {
      composingFields.delete(input);
      normalizeInput();
      numeric.display.studentAnswer(input.value);
    });
    // Numbas submits on keypress. Return must be available to confirm an IME candidate.
    input.addEventListener("keypress", (event) => {
      if (composingFields.has(input) || event.isComposing || event.keyCode === 229) event.stopImmediatePropagation();
    }, true);
  }
  const input = fields[0];
  const unit = section.querySelector(".prompt .answer-unit");
  if (unit) {
    unit.hidden = false;
    input.after(unit);
    answer.classList.add("with-unit");
  }
  const pad = document.createElement("fieldset");
  pad.className = "number-pad";
  pad.setAttribute("aria-label", part.name + "の数字ボタン");
  let panel;
  if (part.question.parts.length > 1) {
    // A learner can switch keypads without focusing a text field or opening the device keyboard.
    panel = document.createElement("details");
    panel.className = "number-pad-panel";
    panel.name = "worksheet-number-pads";
    panel.open = index === 0;
    const summary = document.createElement("summary");
    summary.textContent = "数字ボタン";
    summary.setAttribute("aria-label", part.name + "の数字ボタン");
    panel.append(summary, pad);
    section.append(panel);
    input.addEventListener("focus", () => {
      if (!input.readOnly) panel.open = true;
    });
  } else {
    section.append(pad);
  }
  for (const key of ["7", "8", "9", "消す", "4", "5", "6", "±", "1", "2", "3", "0", "."]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = key;
    if (key === "消す") {
      button.className = "pad-delete";
      button.setAttribute("aria-label", "1字消す");
    } else if (key === "±") {
      button.className = "pad-sign";
      button.setAttribute("aria-label", "符号を変える");
    } else if (key === "0") button.className = "pad-zero";
    else if (key === ".") button.setAttribute("aria-label", "小数点");
    if (continuous) button.addEventListener("mousedown", event => event.preventDefault());
    button.addEventListener("click", () => {
      if (pad.disabled) return;
      const numeric = numbers[active];
      const input = fields[active];
      const draft = partAnswers(numeric).draft;
      let value = draft;
      if (key === "消す") value = value.slice(0, -1);
      else if (key === "±") value = value.startsWith("-") ? value.slice(1) : "-" + value;
      else if (key === ".") {
        if (value.includes(".")) return;
        value = (value === "" || value === "-" ? value + "0" : value) + ".";
      } else {
        value = value.replace(/^(-?)0$/, "$1") + key;
      }
      if (value.length <= input.maxLength) {
        numeric.display.studentAnswer(value);
        if (continuous) input.focus({ preventScroll: true });
        if (continuous && value !== draft) input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    pad.append(button);
  }
  return {
    input,
    isComposing: () => composingFields.size > 0,
    guidance() {
      for (const [i, numeric] of numbers.entries()) {
        numeric.display.studentAnswer(fields[i].value);
        if (!fields[i].value.trim() || numeric.display.cleanStudentAnswer() === "") {
          active = i;
          return fields[i].value.trim() ? "答えを数字で入力してください。" : "答えを入力してください。";
        }
      }
      return "";
    },
    focus() {
      if (!continuous && matchMedia("(pointer: coarse)").matches && input.getRootNode().activeElement !== input) {
        if (panel) panel.open = true;
        pad.querySelector("button").focus();
      } else {
        fields[active].focus();
      }
    },
    lock(locked) {
      for (const field of fields) field.readOnly = locked;
      pad.disabled = locked;
      if (panel) panel.hidden = locked;
    },
    solution() {
      const value = numbers.map(numeric => numeric.display.correctAnswer()).join("、").replace(/^-/, "−");
      return unit ? value + " " + unit.textContent : value;
    },
  };
}

export function createCheckAnswersButton(type, count = 1) {
  const button = document.createElement("button");
  button.type = type;
  button.className = "check-answers";
  button.textContent = count > 1 ? "まとめて答え合わせ" : "答え合わせ";
  return button;
}

export function installLessonChoiceCheck(part, card, retry, authored) {
  const button = createCheckAnswersButton("button");
  const note = document.createElement("output");
  note.className = "answer-note";
  note.setAttribute("aria-live", "polite");
  card.append(note, button);

  // Keep the native draft and dirty state. Standalone Explore preambles
  // listen to storeAnswer and submit immediately, so notify them on confirmation.
  const notifySelection = authored ? part.storeAnswer.bind(part) : null;
  if (notifySelection) part.storeAnswer = (answer) => notifySelection(answer, true);
  part.display.controls.auto_submit = () => {};
  const mainRetry = retry && !part.previousPart;
  const choiceIndex = () => part.stagedAnswer?.findIndex((row) => row[0]) ?? -1;
  function refresh() {
    const correct = part.answered && part.score >= part.marks;
    button.disabled = part.locked || Boolean(retry && (retry.hasMistake(part, choiceIndex()) ||
      (mainRetry && (retry.guarded || (correct && retry.recognized())))));
  }
  function confirm() {
    if (button.disabled || part.submitting) return;
    const index = choiceIndex();
    if (index < 0) {
      note.textContent = "答えを1つ選んでください。";
      card.querySelector(".student.answer :is(input.choice, select):enabled")?.focus();
      return;
    }
    if (retry && part.answered && part.score >= part.marks) {
      if (index === retry.card(part).answer?.choice && !(mainRetry && retry.canCountAgain())) {
        // Editing back to the marked answer restores its feedback without another attempt.
        if (part.isDirty) part.setDirty(false);
        return;
      }
      if (mainRetry) {
        retry.start();
        part.display.studentAnswer(String(index));
      }
    }
    if (part.isDirty) notifySelection?.(part.stagedAnswer);
    part.submit();
  }
  part.display.controls.submit = () => button.click();
  button.addEventListener("click", confirm);
  part.events.on("setDirty", () => { note.textContent = ""; refresh(); });
  part.events.on("post-submit", refresh);
  retry?.observe(refresh);
  refresh();
}

function choiceControl(part, answer) {
  const group = answer.querySelector("fieldset");
  const buttons = Array.from(group.querySelectorAll('input[type="radio"]'));
  const input = buttons[0];
  return {
    input,
    guidance() { return buttons.some((radio) => radio.checked) ? "" : "答えを1つ選んでください。"; },
    focus() { input.focus(); },
    lock(locked) { group.disabled = locked; },
    solution() {
      const correct = String(part.display.correctAnswer());
      return buttons.find((button) => button.value === correct).closest("label").textContent.trim();
    },
  };
}

export async function prepareAnswerControl(part, index, stepHintHTML = '', continuous = false) {
  const display = part.display;
  const section = await display.html_promise;
  // An information step can have its own answer element before the main input.
  const answer = section.querySelector(":scope > .student.answer") || section.querySelector(".student.answer");
  const heading = section.querySelector(".partheader");
  const prompt = section.querySelector(".prompt");
  const choice = part.type === "1_n_2";
  if (choice || prompt.querySelector(".worksheet-text") || prompt.textContent.trim().length > 20) section.classList.add("written-question");
  const control = choice ? choiceControl(part, answer) : numericControl(part, section, answer, index, continuous);
  const { input } = control;
  if (!input.id) input.id = part.full_path + "-first-option";
  const base = input.id + "-worksheet";
  heading.id = base + "-question";
  prompt.id = base + "-prompt";
  // Numbas .exam uses information steps; Sites embeds hints in prompt markup.
  // Adapt only the hint source, retaining the existing Sites component behavior.
  if (stepHintHTML && !prompt.querySelector(".hint-content")) {
    const content = document.createElement("div");
    content.className = "hint-content";
    content.hidden = true;
    content.innerHTML = stepHintHTML;
    prompt.appendChild(content);
  }
  const hint = prepareHint(prompt, base, continuous);
  const label = document.createElement(choice ? "span" : "label");
  label.className = "answer-label";
  label.textContent = choice ? "答えを1つ選ぶ" : "答え";
  label.id = base + "-label";
  if (!choice && part.type !== "gapfill") {
    label.htmlFor = input.id;
    input.setAttribute("aria-labelledby", heading.id + " " + label.id);
  }
  const note = document.createElement("output");
  note.className = "answer-note";
  note.id = base + "-note";
  note.setAttribute("aria-live", "polite");
  const field = choice ? answer.querySelector("fieldset") : input;
  if (choice) field.setAttribute("aria-labelledby", label.id);
  field.setAttribute("aria-describedby", prompt.id + " " + note.id);
  answer.classList.add("answer-row");
  answer.before(label);
  answer.after(note);

  if (choice) {
    // Numbas places the native steps before the options in its source HTML.
    // Move them after the answer so keyboard and visual order both follow
    // question -> options -> hint, including when the Sites UI is unavailable.
    const stepsControl = section.querySelector(":scope > .stepsBtn");
    const stepsBody = section.querySelector(":scope > .steps.well");
    if (stepsControl) {
      note.after(stepsControl);
      if (stepsBody) stepsControl.after(stepsBody);
    } else if (stepsBody) {
      note.after(stepsBody);
    }
  }

  const partButton = section.querySelector(":scope > .submit-and-feedback button.submitPart");
  partButton.type = "button";
  partButton.hidden = true;
  let guidance = "";
  let showResult = false;
  function refresh() {
    const checked = showResult && hasCheckedAnswer(part);
    section.classList.toggle("checked-answer", checked);
    if (guidance) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
    if (!checked) {
      note.textContent = guidance;
      return;
    }
    const outcome = outcomes[display.scoreFeedback.state()];
    if (!outcome) {
      note.textContent = "確認済み";
      return;
    }
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = outcome[0];
    note.replaceChildren(mark, " " + outcome[1]);
  }
  display.controls.submit = () => input.form.requestSubmit();
  for (const numeric of part.type === "gapfill" ? part.gaps : [part]) numeric.display.studentAnswer.subscribe(() => {
    guidance = "";
    refresh();
  });
  function showFeedback() {
    showResult = true;
    display.feedbackShown(false);
    refresh();
    if (["wrong", "partial"].includes(display.scoreFeedback.state())) hint?.open();
  }
  return {
    form: input.form,
    lock: control.lock,
    solution: control.solution,
    hintPanel: hint?.panel ?? null,
    validate() {
      // Enter can also trigger native form submission during IME composition.
      if (continuous && control.isComposing?.()) return false;
      guidance = control.guidance();
      refresh();
      if (guidance) control.focus();
      return !guidance;
    },
    showResult: showFeedback,
  };
}

