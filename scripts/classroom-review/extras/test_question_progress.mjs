import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const config = process.argv[2] || process.env.CLASSROOM_CONFIG;
assert(config, '教材指定のJSONが必要です');
const reader = fileURLToPath(new URL('../data.py', import.meta.url));
const { root, files } = JSON.parse(execFileSync(process.env.PYTHON || 'python', [reader, config, '--paths'], { encoding:'utf8' }));
const { examQuestions, questionIds, questionProgress } =
  await import(pathToFileURL(join(root, 'assets', 'numbas', 'question-progress.js')).href);
assert(files.length);
for (const {path,sha} of files) {
  const content = await readFile(path);
  assert.equal(createHash('sha256').update(content).digest('hex'), sha);
  const raw = content.toString('utf8');
  // questionProgress is the legacy two-question contract. Other sets use mainQuestionSet.
  const questions = examQuestions(JSON.parse(raw.replace(/^\s*\/\/[^\n]*\r?\n/, '')));
  const ids = await questionIds(questions);
  const [first, second] = ids;
  const answer = (id, kind) => ({ questionId: id, kind });

  test('current file has two distinct, stable question identities', async () => {
    assert.equal(questions.length, 2);
    assert.ok(questions.every(({question}) => question.parts.length === 1));
    assert.notEqual(first, second);
    assert.deepEqual(await questionIds(questions), ids);
    const changed = structuredClone(questions);
    changed[0].question.advice += 'changed';
    assert.notEqual((await questionIds(changed))[0], first);
    assert.equal((await questionIds(changed))[1], second);
  });

  test('marks use the latest marked answer for each question', () => {
    assert.equal(questionProgress([], ids), 0);
    const events = [answer(first, 'correct')];
    assert.equal(questionProgress(events, ids), 1);
    events.push(answer(second, 'wrong'));
    assert.equal(questionProgress(events, ids), 1);
    events.push(answer(second, 'correct'));
    assert.equal(questionProgress(events, ids), 2);
    events.push(answer(first, 'wrong'));
    assert.equal(questionProgress(events, ids), 1);
    events.push(answer(second, 'wrong'));
    assert.equal(questionProgress(events, ids), 0);
    assert.equal(questionProgress([answer(second, 'correct')], ids), 1);
  });

  test('reveals, unidentified and older questions cannot supply a correct mark', () => {
    const events = [{kind: 'correct'}, answer('old-id', 'correct'), answer(first, 'wrong'), answer(first, 'reveal')];
    assert.equal(questionProgress(events, ids), 0);
    events.push(answer(first, 'correct'), answer(first, 'reveal'));
    assert.equal(questionProgress(events, ids), 1);
    assert.equal(questionProgress(events, [first, first]), 0);
    assert.equal(questionProgress(events, [first]), 0);
    assert.equal(questionProgress(null, ids), 0);
  });
}
