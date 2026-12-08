import test from "node:test";
import assert from "node:assert/strict";
import { chapterQuestionExam, examQuestions } from "../assets/numbas/question-progress.js";

test("章のタブ・固定IDがなくても、試験メニューや開始画面を経ずに問題を開く", () => {
  const question = { name: "計算", parts: [{ type: "numberentry", marks: 1 }] };
  const menu = { navigatemode: "menu", showfrontpage: true, allowsteps: true };
  for (const navigation of [menu, undefined]) {
    const source = { navigation, question_groups: [{ questions: [question] }] };
    const card = chapterQuestionExam(source, examQuestions(source)[0]);
    assert.equal(card.navigation.navigatemode, "sequence");
    assert.equal(card.navigation.showfrontpage, false);
    assert.equal(card.navigation.allowsteps, navigation?.allowsteps);
    assert.equal(examQuestions(card)[0].question, question);
  }
  assert.deepEqual(menu, { navigatemode: "menu", showfrontpage: true, allowsteps: true });
});

test("大問の途中を選んでも、その小問の固定IDと採点定義を引き継ぐ", () => {
  const group = {
    tabMode: "group", autoAdvance: false, questionNames: ["小問1", "小問2"],
    questions: ["M1", "M2"].map((id) => ({
      parts: [{ type: "numberentry", customName: id, marks: 1 }],
    })),
  };
  const source = { question_groups: [group], feedback: { showactualmark: true } };
  const card = chapterQuestionExam(source, examQuestions(source)[1]);
  assert.deepEqual(examQuestions(card).map(({ question }) => question), [group.questions[1]]);
  assert.equal(card.question_groups[0].autoAdvance, false);
  assert.equal(card.feedback, source.feedback);
  assert.equal(group.questions.length, 2);
});
