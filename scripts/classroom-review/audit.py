"""Static invariants and independent expectations. A score matrix is never an answer source."""
from collections import Counter
from copy import deepcopy
from itertools import combinations
import re
from runpy import run_path
from lxml import etree as ET
from data import HERE, job_arg, parts, qs, read, require, tag, write

check_figures = run_path(str(HERE / 'audit-figures.py'))['check_figures']
ABILITIES = {'基本', '使い分け', '組み合わせ', '文章題', '補助線'}


def simple(x):
    return re.sub(r'\s|<[^>]+>', '', x).translate(str.maketrans('＋－＝-', '+−=−'))


def norm(z):
    c = simple(z)
    if '=' in c:
        c = c.split('=', 1)[1]
    if re.fullmatch(r'−?[0-9]+', c):
        return str(int(c.replace('−', '-')))
    if re.fullmatch(r'\d+[+−]\d+', c):
        a, b = map(int, re.split('[+−]', c))
        return str(a+b if '+' in c else a-b)
    if c and re.fullmatch(r'(?:\d+cm)?(?:\d+mm)?', c):
        return str(sum(int(n)*(10 if u == 'cm' else 1) for n, u in re.findall(r'(\d+)(cm|mm)', c))) + 'mm'
    if c and re.fullmatch(r'(?:\d+時間)?(?:\d+分間?)?', c):
        return str(sum(int(n)*(60 if u == '時間' else 1) for n, u in re.findall(r'(\d+)(時間|分)', c)))+'分間'
    if c == '正午':
        return '12時（昼）'
    if re.fullmatch(r'\d+と\d+', c):
        return 'と'.join(sorted(c.split('と')))
    if 'まい' in c and len(re.findall('[0-9]+', c)) == 2:
        n, m = map(int, re.findall('[0-9]+', c))
        return str(n-m if 'つか' in c else n+m)+'まい'
    return c


def expression(c):
    def number(s):
        return int(norm(s)[:-2]) if 'm' in s else int(s)
    if re.fullmatch(r'[0-9cm]+[+−][0-9cm]+', c):
        a, b = map(number, re.split('[+−]', c))
        return a, b, a+b if '+' in c else a-b
    return 0, 0, number(c)


def confirms(rule, ch, correct):
    c = simple(ch)
    if re.fullmatch('[0-9cm+−]+=[0-9cm]+', c):
        left, right = c.split('=')
        valid = expression(left)[2] == expression(right)[2]
        if correct or rule.get('equation'):
            assert valid == correct, ch
    if not rule or rule.get('equation'):
        return
    a, b, result = expression(c)
    tests = {
        'operator': '+' if '+' in c else '−', 'operands': [a, b], 'result': result,
        'carry': '+' in c and a % 10 + b % 10 >= 10, 'borrow': '−' in c and a % 10 < b % 10,
        'ones': result % 10, 'firstOnes': a % 10,
    }
    valid = all(tests[k] == v for k, v in rule.items() if k != 'range')
    if 'range' in rule:
        low, high = rule['range']
        valid = valid and low <= result <= high
    assert valid == correct, ch


def verify_answer(key, p, q, values, expected):
    # The reviewer supplies both the independently solved value and its one-based slot.
    size = len(values)
    allowed_keys = {'answer', 'expected', 'ability', 'calc', 'choices', 'meanings', 'maxDigits',
                    'requireAdvice', 'forbid', 'rule', 'tables', 'figures', 'aim', 'reason', 'focus'}
    require(not set(expected)-allowed_keys, f'{key}: 不明な検算項目 {sorted(set(expected)-allowed_keys)}')
    ans = expected['answer']
    require(type(ans) is int and 1 <= ans <= size, key + ': 正答位置が不正')
    require(len(expected['calc']) == size and isinstance(expected['calc'], list)
            and all(isinstance(x, str) and x.strip() for x in expected['calc']), key + ': 検算過程が不足')
    expected_value = norm(str(expected['expected']))
    match = [int(v == expected_value) for v in values]
    assert expected_value and sum(match) == 1 and match[ans-1] and match == p['matrix'], (key, values)
    abilities = expected['ability']
    assert tag(q) == ([abilities] if isinstance(abilities, str) else abilities)
    if 'meanings' in expected:
        meanings = expected['meanings']
        assert len(meanings) == size and len(set(map(simple, meanings))) == size
    if 'choices' in expected:
        assert list(map(simple, p['choices'])) == list(map(simple, expected['choices']))
    rule = expected.get('rule', {})
    allowed = {'operator', 'operands', 'result', 'carry', 'borrow', 'ones', 'firstOnes', 'range'}
    require(isinstance(rule, dict) and (rule == {'equation': True} or set(rule) <= allowed),
            key + ': 未対応の演算条件')
    digits = expected['maxDigits']
    assert type(digits) is int and digits > 0
    for i, ch in enumerate(p['choices'], 1):
        assert not any(len(z) > digits for z in re.findall('[0-9]+', simple(ch))), (key, ch)
        confirms(rule, ch, i == ans)
    for phrase in expected.get('requireAdvice', []):
        assert simple(phrase) in simple(q['advice']), key
    for phrase in expected.get('forbid', []):
        assert simple(phrase) not in simple(''.join(parts(q))), key


def markup(q, key, totals):
    strings = parts(q)
    count = 0
    for i, src in enumerate(strings + [q['advice']]):
        doc = ET.fromstring(('<body>'+src+'</body>').encode(), ET.XMLParser(resolve_entities=False, no_network=True))
        for el in doc.xpath('//*[local-name()="math"]'):
            assert el.tag == '{http://www.w3.org/1998/Math/MathML}math'
            for child in el.iter():
                name = ET.QName(child)
                assert name.namespace == ET.QName(el).namespace
                assert name.localname in ('math', 'mrow', 'mn', 'mo', 'mtext', 'mi', 'msup', 'msub',
                                          'mfrac', 'msqrt', 'mroot', 'mover', 'munder', 'mtable', 'mtr', 'mtd')
                if name.localname == 'mn':
                    assert re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', child.text or '')
            if i < len(strings):
                count += 1
            totals['MathML'] += 1
        stripped = re.sub(r'<svg\b.*?</svg>|<math\b.*?</math>|<[^>]+>', '', src, flags=re.S)
        assert not re.search(r'\d|cm|mm|[+＋=＝−－□]|\\\(|\$', stripped), (key, stripped)
        for el in doc.xpath('//*[local-name()="svg"]'):
            assert el.tag == '{http://www.w3.org/2000/svg}svg' and el.get('viewBox')
    totals['displayMath'] += count
    return count


def audit(job, run, independent=True):
    evidence = read(job.path('checks')) if independent else {}
    totals, result = Counter(), {}
    for n in job.numbers:
        job.source(n)
        sid = job.slug(n)
        require(job.before and job.before != 'WORKTREE', 'before のGit参照が必要です')
        e, old = job.exam(n), job.exam(n, job.before)
        mid = job.exam(n, job.middle) if job.middle else old
        compared = deepcopy(e)
        assert e['name'].split()[0] == sid
        assert len(qs(e)) == len(qs(old)) == len(qs(mid)), sid
        totals['lessons'] += 1
        for i, q in enumerate(qs(e)):
            key = f'{sid}-M{i+1}'
            require(not independent or key in evidence, key + ': 独立検算の入力がありません')
            expected = evidence[key] if independent else None
            if independent:
                require(isinstance(expected, dict), key + ': 独立検算が空です')
            prev, intermediate, restored = qs(old)[i], qs(mid)[i], qs(compared)[i]
            require(len(q['parts']) == len(prev['parts']) == len(intermediate['parts']) == 1,
                    key + ': 未対応の補助・複合パート')
            p, o, b, copy = (x['parts'][0] for x in (q, prev, intermediate, restored))
            assert key == p['customName'] == o['customName'] == b['customName'] and key in q['tags'] and key not in result
            require(q['partsMode'] == 'explore' and not q['preamble']['js'] and not p['nextParts']
                    and len(p['steps']) == 1, f'{key}: 独自JS・分岐・ヒント構成のいずれかが未対応です')
            assert p['useCustomName'] and p['type'] == '1_n_2' and p['shuffleChoices'] and p['minAnswers'] == p['maxAnswers'] == 1
            assert p['exploreObjective'] == q['objectives'][0]['name'] == q['customName'].split()[-1]
            assert tag(q) and len(set(tag(q))) == len(tag(q)) and set(tag(q)) <= ABILITIES
            assert q['tags'].count('classroom:retry-by-choice') == 1
            def other_tags(row):
                return [t for t in row['tags'] if not t.startswith('ability:') and t != 'classroom:retry-by-choice']
            assert other_tags(q) == other_tags(prev)
            assert p['marks'] == o['marks'] == b['marks'] == 1 == p['maxMarks'] == q['maxMarks']
            assert p['matrix'] == b['matrix'] == o['matrix']
            size = len(p['choices'])
            assert size == len(p['matrix']) == len(p['distractors']) == 4
            assert sum(p['matrix']) == 1 and set(p['matrix']) == {0, 1}
            assert q['advice'] == p['distractors'][p['matrix'].index(1)]
            assert len(set(map(simple, p['distractors']))) == size and all(map(simple, p['distractors']))
            assert q['advice'].startswith('<p>答え：') and not re.search(r'(ぶん|まい|こぶん)\1', ''.join(parts(q)))
            assert all(('答え：' in v) == bool(g) for g, v in zip(p['matrix'], p['distractors']))
            assert '答え：' not in ''.join(parts(q)[:3])
            vals = list(map(norm, p['choices']))
            for x, y in combinations(range(size), 2):
                require(vals[x] != vals[y], f'{key}: 同値候補 {x+1} と {y+1}')
                totals['pairs'] += 1
            if independent:
                verify_answer(key, p, q, vals, expected)
                totals['independent'] += 1
            changes = {}
            for name, first, last in [('net', o, p), ('intermediate', o, b), ('extra', b, p)]:
                assert len(first['choices']) == len(last['choices']) == size
                changes[name] = [j for j, (v, z) in enumerate(zip(first['choices'], last['choices']))
                                 if simple(v) != simple(z)]
                totals[name+'Q'] += bool(changes[name])
                totals[name+'C'] += len(changes[name])
            totals['tag change'] += tag(prev) != tag(q)
            totals['dup intermediate Q'] += len(set(b['distractors'])) < size
            totals.update(Q=1, C=size, F=size-1)
            totals.update(tag(q))
            math = markup(q, key, totals)
            tables, svg = check_figures(key, q, expected)
            totals.update(tables=tables, SVG=svg)
            result[key] = dict(norm=vals, changes=changes, math=math, tables=tables, svg=svg,
                               abilities=tag(q), independent=expected)
            for name in ('tags', 'statement', 'advice'):
                restored[name] = prev[name]
            for name in ('choices', 'distractors', 'prompt'):
                copy[name] = o[name]
            copy['steps'][0]['prompt'] = o['steps'][0]['prompt']
        assert compared == old, (sid, '許可範囲外の差分')
    require(totals['lessons'] == len(job.numbers) and totals['Q'] == len(result) > 0, '検査件数不足')
    if independent:
        require(set(evidence) == set(result), '独立検算の対象IDと指定範囲が一致しません')
    if run:
        write(job.out / 'audit.json', dict(run=run, data=dict(tot=totals, D=result)))
    print('静的検査', dict(totals), '独立検算照合' if independent else '独立検算は未検証', flush=True)


if __name__ == '__main__':
    audit(job_arg(), None)
