from pathlib import Path
import base64
import html
import json
import re

root = Path(__file__).parent
cases = json.loads((root / 'cases.json').read_text())
raw_files = {row['name']: base64.b64decode(row['b64']) for row in json.loads((root / 'source-b64.json').read_text())}
def plain(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', str(value)))).strip()

result = []
for case in cases:
    name = f"j1-l{case['id']}.exam"
    raw = raw_files[name]
    cached = (root.parent / 'japanese_120_publish/source' / name).read_bytes()
    assert raw == cached, (name, 'staged source is no longer current')
    doc = json.loads(re.sub(r'^\s*//[^\n]*\r?\n', '', raw.decode('utf-8')))
    questions = [question for group in doc['question_groups'] for question in group['questions']]
    assert len(questions) == 2, (name, len(questions))
    row = {'id': case['id'], 'name': doc['name'], 'questions': []}
    for i, (question, pair) in enumerate(zip(questions, case['pairs']), 1):
        part = question['parts'][0]
        choices = [plain(choice) for choice in part['choices']]
        score = [float(mark) for mark in part['matrix']]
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
(root / 'browser-cases.json').write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
print(f'All {len(result)} Drive files match published source and the requested correct/wrong choices and grading; all {len(result)*2} hints omit the full answer and advice contains a reason.')
