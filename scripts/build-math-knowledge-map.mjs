import { readFile, writeFile } from 'node:fs/promises';
import { mainQuestionSet } from '../assets/numbas/question-progress.js';

const mapUrl = new URL('../assets/math-knowledge-map.json', import.meta.url);
const base = new URL('../junior-high/math/', import.meta.url);
export async function readPublishedMainSet(lessonId, lesson) {
  if (!lesson.materials.questions) return null;
  const page = new URL(lesson.materials.questions, base);
  const html = await readFile(page, 'utf8');
  const source = html.match(/data-sequence-source="([^"]+)"/)?.[1];
  if (!source) return null;
  const exam = JSON.parse((await readFile(new URL(source, page), 'utf8')).replace(/^\s*\/\/[^\n]*\r?\n/, ''));
  const set = mainQuestionSet(exam);
  if (set.lessonId !== lessonId) throw new Error(`Invalid main questions: ${lessonId}`);
  return set.ids.length === 3 ? set : null;
}

export async function readPublishedMainIds(id, lesson) {
  return (await readPublishedMainSet(id, lesson))?.ids ?? null;
}

if (process.argv.includes('--write')) {
  const original = await readFile(mapUrl, 'utf8');
  const map = JSON.parse(original);
  let output = original;
  for (const [id, lesson] of Object.entries(map.lessons)) {
    const set = await readPublishedMainSet(id, lesson);
    const old = JSON.stringify(lesson);
    delete lesson.mainIds;
    delete lesson.mainHistoryAliases;
    if (set) {
      lesson.mainIds = set.ids;
      const aliases = set.mains.filter(main => main.historyFrom).map(({ id, historyFrom }) => ({ id, historyFrom }));
      if (aliases.length) lesson.mainHistoryAliases = aliases;
    }
    output = output.replace(`"${id}": ${old}`, `"${id}": ${JSON.stringify(lesson)}`);
  }
  await writeFile(mapUrl, output);
}
