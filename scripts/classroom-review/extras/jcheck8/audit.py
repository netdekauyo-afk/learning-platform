from pathlib import Path
import base64
import html
import json
import re

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from data import job_arg, read, require, write

job = job_arg()
cases = read(job.path('cases'))
source = read(job.path('sourceB64'))
raw_files = {row['name']: base64.b64decode(row['b64'], validate=True) for row in source}
require(len(raw_files) == len(source) and len(cases) == len(job.numbers) and
        sorted(int(case['id']) for case in cases) == job.numbers, '対象件数または時限が一致しません')
def plain(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', str(value)))).strip()

result = []
for case in cases:
    number = int(case['id'])
    name = job.fp(number).name
    raw = raw_files[name]
    cached = job.raw(job.fp(number))
    assert raw == cached, (name, 'staged source is no longer current')
    doc = json.loads(re.sub(r'^\s*//[^\n]*\r?\n', '', raw.decode('utf-8')))
    questions = [question for group in doc['question_groups'] for question in group['questions']]
    assert questions and len(questions) == len(case["pairs"]), (name, len(questions))
    row = {'id': case['id'], 'name': doc['name'], 'questions': []}
    for i, (question, pair) in enumerate(zip(questions, case['pairs']), 1):
        require(len(question["parts"]) == 1 and question["parts"][0]["type"] == "1_n_2", f"{name}: 未対応形式")
        part = question['parts'][0]
        choices = [plain(choice) for choice in part['choices']]
        score = [float(mark) for mark in part['matrix']]
        require(len(choices) == len(score) == len(set(choices)) and sum(s > 0 for s in score) == 1,
                f"{name}: 採点設定不一致")
        correct, wrong = [plain(x) for x in pair]
        assert correct in choices, (name, i, 'specified correct choice absent', correct)
        assert wrong in choices, (name, i, 'specified wrong choice absent', wrong)
        assert score[choices.index(correct)] > 0 and score[choices.index(wrong)] == 0, (name, i, 'marking mismatch')
        hints = [plain(step.get('prompt', '')) for step in part.get('steps', [])]
        assert hints and all(correct not in hint for hint in hints), (name, i, 'answer in hint')
        advice = plain(question.get('advice', ''))
        assert correct in advice and '（' in advice and advice.endswith('）'), (name, i, 'advice format', advice)
        row['questions'].append({'correct': correct, 'wrong': wrong, 'advice': advice, 'hint': hints[0]})
    result.append(row)
job.out.mkdir(parents=True)
write(job.out / 'browser-cases.json', result)
print('原本バイト列、各問の指定正誤1組、ヒント、解説形式を照合', len(result), '教材',
      sum(len(r['questions']) for r in result), '問。ブラウザは未検証です。')
