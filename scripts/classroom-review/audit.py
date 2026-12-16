"""Static invariants and independent expectations. A score matrix is never an answer source."""
import ast
from collections import Counter
from copy import deepcopy
from itertools import combinations
import re
from runpy import run_path
import unicodedata
from lxml import etree as ET
from sympy import Rational, Symbol
from data import (BS, HERE, displayed_feedback, displayed_statement, explanation, job_arg, parts,
                  qs, read, require, tag, write)

check_figures = run_path(str(HERE / 'audit-figures.py'))['check_figures']
ABILITIES = {'基本', '使い分け', '組み合わせ', '文章題', '補助線'}


def xml(src):
    return ET.fromstring(('<body>'+src+'</body>').encode('utf-8'),
                         ET.XMLParser(resolve_entities=False, no_network=True))


def simple(src):
    """Read Presentation MathML before removing HTML. Never concatenate the children of a fraction/power."""
    def rendered(node):
        name = ET.QName(node).localname
        if name in ('mfrac', 'msup'):
            require(len(node) == 2 and not (node.text or '').strip()
                    and all(not (c.tail or '').strip() for c in node), f'{name}: 子要素が不正')
            left, right = map(rendered, node)
            op = '/' if name == 'mfrac' else '^'
            return f'(({left}){op}({right}))'
        value = node.text or ''
        for child in node:
            part = rendered(child)
            if re.search(r'\d\s*$', value) and (re.match(r'\s*\d', part)
                                                  or ET.QName(child).localname == 'mfrac'):
                # Adjacent digits or a mixed number cannot be read as a single literal / implicit product.
                value += '⟦境界⟧'
            tail = child.tail or ''
            if re.search(r'\d\s*$', part) and re.match(r'\s*\d', tail):
                part += '⟦境界⟧'
            value += part + tail
        if name in ('body', 'p', 'div', 'span', 'strong', 'b', 'em', 'br', 'wbr', 'math',
                    'mrow', 'mn', 'mo', 'mi', 'mtext'):
            return value
        # Preserve a boundary for unhandled structures, including roots, subscripts, tables and pictures.
        return f'⟦{name}:{value}⟧'

    raw = rendered(xml(src)) if re.search(r'<[a-zA-Z]|&(?:#\d+|\w+);', src) else src
    raw = re.sub('[⁰¹²³⁴⁵⁶⁷⁸⁹]+', lambda m: '^('+unicodedata.normalize('NFKC', m[0])+')', raw)
    raw = raw.translate(str.maketrans('＋－＝-＊／＾×÷⋅·⁢０１２３４５６７８９．（）',
                                      '+−=−*/^*/***0123456789.()'))
    raw = re.sub('[Ａ-Ｚａ-ｚ]', lambda m: unicodedata.normalize('NFKC', m[0]), raw)
    return re.sub(r'\s+', lambda m: ' ' if m.start() and raw[m.start()-1].isdigit()
                  and raw[m.end():m.end()+1].isdigit() else '', raw)


class Undecided(ValueError):
    """Cannot establish a result from the supported expression grammar."""


def exact(src):
    """Use only decimal literals, explicit arithmetic and single-letter polynomial variables."""
    if not 0 < len(src) <= 200 or not re.fullmatch(r'[0-9a-zA-Z.()+−*/^]+', src):
        raise Undecided('数式以外または未対応の記号')
    # Avoid treating identifiers, scientific notation or implicit products after division as numbers.
    if re.search(r'\d[eE][+−]?\d|[a-zA-Z]{2}|//|\*\*|/\d+[a-zA-Z(]', src):
        raise Undecided('曖昧な積または商')
    s = src.replace('−', '-').replace('^', '**')
    s = re.sub(r'(?<![\d.])0+(?=\d)', '', s)
    s = re.sub(r'(?<=[0-9)])(?=[a-zA-Z(])|(?<=[a-zA-Z])(?=\()', '*', s)
    # ast.parse does not run the input. Only pass validated literal text to Rational.
    try:
        tree = ast.parse(s, mode='eval')
    except (SyntaxError, ValueError) as err:
        raise Undecided('数式の構文') from err
    if sum(1 for _ in ast.walk(tree)) > 100 or len(re.findall('[a-zA-Z]', src)) > 12:
        raise Undecided('式の大きさ')

    def evaluate(node):
        if isinstance(node, ast.Constant):
            token = ast.get_source_segment(s, node)
            if re.fullmatch(r'(?:\d+(?:\.\d*)?|\.\d+)', token):
                return Rational(token)
        if isinstance(node, ast.Name) and len(node.id) == 1:
            return Symbol(node.id)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            arg = evaluate(node.operand)
            return -arg if isinstance(node.op, ast.USub) else arg
        if isinstance(node, ast.BinOp):
            a, b = evaluate(node.left), evaluate(node.right)
            if isinstance(node.op, ast.Add):
                return a + b
            if isinstance(node.op, ast.Sub):
                return a - b
            if isinstance(node.op, ast.Mult):
                return a * b
            if isinstance(node.op, ast.Div) and b.is_Rational and b != 0:
                return a / b
            if isinstance(node.op, ast.Pow) and b.is_Integer and 0 <= b <= 32 and (a != 0 or b != 0):
                if not a.free_symbols and max(int(a.p).bit_length(), int(a.q).bit_length()) * b <= 2048:
                    return a**b
                if isinstance(a, Symbol) or (a.free_symbols and 1 <= b <= 5
                                            and a.is_Add and len(a.args) <= 4
                                            and all(t.is_Rational or t.is_Symbol for t in a.args)):
                    return a**b
        raise Undecided('未対応の演算または定義域')

    value = evaluate(tree.body)
    if len(value.free_symbols) > 4:
        raise Undecided('未対応の変数数')
    return str(value.expand())


# Base units for exact comparison. Mixed notation requires an explicit unit on each quantity.
SCALE = {'km': ('mm', 1000000), 'm': ('mm', 1000), 'cm': ('mm', 10), 'mm': ('mm', 1),
         '時間': ('分間', 60), '分': ('分間', 1), '分間': ('分間', 1), '℃': ('℃', 1), '°C': ('℃', 1)}
QUANTITY = re.compile(r'([+−]?)(\d+(?:\.\d+)?(?:/\d+)?|\(\(\d+(?:\.\d+)?\)/\(\d+(?:\.\d+)?\)\))'
                      r'('+'|'.join(map(re.escape, sorted(SCALE, key=len, reverse=True)))+r'|[一-龥])')


def component(s):
    if s in ('正午', '12時(昼)'):
        return '12時（昼）'
    numbers = list(QUANTITY.finditer(s))
    if numbers and ''.join(m[0] for m in numbers) == s:
        total, unit, previous, sign = 0, None, None, 1
        for match in numbers:
            op, amount, label = match.groups()
            if label in '一二三四五六七八九十百千万億兆':
                raise Undecided('漢数字')
            base, scale = SCALE.get(label, (label, 1))
            if unit and (unit != base or (not op and previous <= scale)):
                raise Undecided('単位の混在')
            if op:
                sign = -1 if op == '−' else 1
            total += sign * Rational(exact(amount)) * scale
            unit, previous = base, scale
        return str(total)+unit
    if numbers and any(m[3] in SCALE for m in numbers):
        raise Undecided('単位付きの式')
    return exact(s)


def norm(z):
    """Return an exact comparison key, or None for independent review. Keep both sides of equations.

    >>> norm('＋4m') == norm('4m') == norm('400cm')
    True
    >>> norm('0.5') == norm('1/2') == '1/2'
    True
    >>> norm('<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>')
    '1/2'
    >>> norm('<math><msup><mn>2</mn><mn>3</mn></msup></math>')
    '8'
    >>> norm('10まいから3まいへった') is None
    True
    >>> confirms({'equation': True}, '2×4＝6', True)
    Traceback (most recent call last):
    ...
    ValueError: 等式の真偽と指定が不一致: 2×4＝6
    """
    try:
        sides = [component(s) for s in simple(z).split('=')]
        if len(set(sides)) > 1 and any(re.search(r'[a-zA-Z]', s.removesuffix('mm')) for s in sides):
            # A non-identity can be true at particular values. No implicit assumptions about a variable.
            raise Undecided('変数の条件が必要な等式')
        return '='.join(sides)
    except Undecided:
        return None


def expression(c):
    def number(s):
        value = norm(s)
        if value and re.fullmatch(r'\d+(?:mm)?', value):
            return int(value.removesuffix('mm'))
        raise Undecided('加減・桁の検査対象外')
    match = re.fullmatch(r'([^+−]+)([+−])([^+−]+)', c)
    if match:
        left, op, right = match.groups()
        left_value, right_value = norm(left), norm(right)
        if not left_value or not right_value or left_value.endswith('mm') != right_value.endswith('mm'):
            raise Undecided('加減の単位')
        a, b = number(left), number(right)
        return a, b, a+b if op == '+' else a-b
    return 0, 0, number(c)


def confirms(rule, ch, correct):
    c = simple(ch)
    value = norm(ch)
    if value is None:
        raise Undecided('要独立検算：値または条件を自動判定できません')
    if '=' in c or rule.get('equation'):
        if '=' not in value:
            raise Undecided('等式の両辺を検算できません')
        sides = value.split('=')
        if correct or rule.get('equation'):
            require((len(set(sides)) == 1) == correct, f'等式の真偽と指定が不一致: {ch}')
    if not rule or rule.get('equation'):
        return
    a, b, result = expression(c)
    tests = {
        'operator': '+' if '+' in c else '−' if '−' in c else None, 'operands': [a, b], 'result': result,
        'carry': '+' in c and a % 10 + b % 10 >= 10, 'borrow': '−' in c and a % 10 < b % 10,
        'ones': result % 10, 'firstOnes': a % 10,
    }
    valid = all(tests[k] == v for k, v in rule.items() if k != 'range')
    if 'range' in rule:
        low, high = rule['range']
        valid = valid and low <= result <= high
    require(valid == correct, f'指定した算術条件に不一致: {ch}')


def verify_answer(key, p, q, values, expected, issues):
    # The reviewer supplies both the independently solved value and its one-based slot.
    size = len(values)
    allowed_keys = {'answer', 'expected', 'ability', 'calc', 'choices', 'meanings', 'maxDigits',
                    'requireAdvice', 'forbid', 'rule', 'tables', 'figures', 'aim', 'reason', 'focus'}
    require(not set(expected)-allowed_keys, f'{key}: 不明な検算項目 {sorted(set(expected)-allowed_keys)}')
    ans = expected['answer']
    require(type(ans) is int and 1 <= ans <= size, key + ': 正答位置が不正')
    require(len(expected['calc']) == size and isinstance(expected['calc'], list)
            and all(isinstance(x, str) and x.strip() for x in expected['calc']), key + ': 検算過程が不足')
    assert p['matrix'] == [int(i == ans) for i in range(1, size+1)], key
    require(type(expected['expected']) in (str, float, int) and str(expected['expected']).strip(),
            key + ': 独立検算値が空です')
    expected_value = norm(str(expected['expected']))
    if expected_value is None or None in values:
        issues.append('要独立検算：期待値と全候補の自動照合ができません')
    else:
        # An expected number can match a true equation. A false equation cannot match by its RHS.
        def matches(v):
            sides = v.split('=')
            return v == expected_value or (len(set(sides)) == 1 and sides[0] == expected_value)
        match = [int(matches(v)) for v in values]
        if sum(match) > 1:
            issues.append('要独立検算：同じ期待値に複数の候補が該当')
        require(match[ans-1], f'{key}: 期待値と指定した正答が不一致 {values}')
    abilities = expected['ability']
    assert tag(q) == ([abilities] if isinstance(abilities, str) else abilities)
    if 'meanings' in expected:
        meanings = expected['meanings']
        assert isinstance(meanings, list) and len(meanings) == size and all(map(simple, meanings))
        assert len(set(map(simple, meanings))) == size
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
        try:
            confirms(rule, ch, i == ans)
        except Undecided as error:
            issues.append(f'要独立検算：選択肢{i} {str(error).removeprefix("要独立検算：")}')
    for phrase in expected.get('requireAdvice', []):
        assert simple(phrase) in simple(displayed_feedback(q)[ans-1]), key
    for phrase in expected.get('forbid', []):
        assert simple(phrase) not in simple(''.join(parts(q))), key


def markup(q, key, totals, issues):
    p = q['parts'][0]
    strings = parts(q)
    strings[0] = displayed_statement(strings[0])
    labels = ['問題文', '設問', *['ヒント']*len(p['steps']),
              *(f'選択肢{j+1}' for j in range(len(p['choices']))),
              *(f'説明{j+1}' for j in range(len(p['choices']))), 'advice']
    count = 0
    for i, src in enumerate(strings + [q['advice']]):
        doc = xml(src)
        for el in doc.xpath('//*[local-name()="math"]'):
            assert el.tag == '{http://www.w3.org/1998/Math/MathML}math'
            for child in el.iter():
                name = ET.QName(child)
                assert name.namespace == ET.QName(el).namespace
                assert name.localname in ('math', 'mrow', 'mn', 'mo', 'mtext', 'mi', 'msup', 'msub',
                                          'mfrac', 'msqrt', 'mroot', 'mover', 'munder', 'mtable', 'mtr', 'mtd')
                if name.localname in ('mfrac', 'msup', 'msub', 'mroot', 'mover', 'munder'):
                    require(len(child) == 2, f'{key}: {name.localname} の子要素が不正')
                if name.localname == 'mn':
                    assert re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', child.text or '')
            if i < len(strings):
                count += 1
            totals['MathML'] += 1
        stripped = ' '.join(doc.xpath('//text()[not(ancestor::*[local-name()="math" or local-name()="svg"])]'))
        found = re.findall(r'\d+|[A-Za-zＡ-Ｚａ-ｚ]+|[+＋=＝−－□×÷℃°％%²³]|\\\(|\$', stripped)
        repeated = re.search(r'([ぁ-んァ-ヶ]{2,5})\1', re.sub(r'\s+', '', ''.join(doc.itertext())))
        if repeated:
            issues.append(f'語句・助数詞の重複を要確認：{labels[i]}（{repeated[0]}）')
        if found:
            issues.append(f'通常文字の数式を要確認：{labels[i]}（{"、".join(found)}）')
        for el in doc.xpath('//*[local-name()="svg"]'):
            assert el.tag == '{http://www.w3.org/2000/svg}svg' and el.get('viewBox')
    totals['displayMath'] += count
    return count


def check_structure(key, sid, q, prev, p, old):
    require(q['partsMode'] == 'explore' and not p['nextParts'], f'{key}: 未対応の分岐')
    require(len(p['steps']) == len(old['steps']) <= 1, f'{key}: 既存ヒントの増減または複数ヒント')
    for step in p['steps']:
        require(step['type'] == 'information' and not step.get('marks') and not step.get('nextParts')
                and not step.get('steps') and simple(step['prompt']), f'{key}: 不正な情報ヒント')
    js = q['preamble']['js']
    require(js == prev['preamble']['js'], f'{key}: 基準版からのJS変更')
    if js:
        # The legacy Explore adapter writes fixed IDs to classroomAttempts and mirrors the chosen explanation.
        ids = re.findall(r"""\blessonId\s*:\s*['"]([^'"]+)['"]""", js)
        require(ids == [sid] and len(re.findall(r'\blessonId\b', js)) == 1
                and all(s in js for s in ('question.classroomAttempts.push(', 'definitionId(part)',
                                          'questionId: id', 'part.settings.distractors[choice][0]'))
                and len(BS(p['prompt'], 'html.parser').select('[data-classroom-result]')) == 1,
                f'{key}: 未対応の既存JSまたはpreambleの授業ID不一致')
    else:
        require('data-classroom-result' not in p['prompt'], f'{key}: 解説表示用のJSなし')


def check_feedback(key, p, q):
    supplied = p['distractors']
    pos = p['matrix'].index(1)
    bodies = [simple(explanation(v)) for v in supplied]
    require(all(bodies) and len(set(bodies)) == len(supplied), f'{key}: 空または重複した説明')
    for ok, value in zip(p['matrix'], supplied):
        text = simple(value)
        if ok:
            require(not re.match(r'^(誤答|不正解)です。', text), f'{key}: 正答説明の見出しが不正')
        else:
            require(not re.search(r'答え[:：]|^正解です。', text), f'{key}: 誤答で正答を表示')
    require(not any(re.search(r'答え[:：]|正解です。', simple(v)) for v in parts(q)[:-2*len(supplied)]),
            f'{key}: 出題時に答えを表示')
    def content(value):
        return re.sub(r'^答え[:：]', '', simple(explanation(value)))
    correct = content(supplied[pos])
    require(correct and content(displayed_feedback(q)[pos]) == correct, f'{key}: 正答説明を表示できません')
    if q['advice'].strip():
        require(not re.match(r'^(誤答|不正解)です。', simple(q['advice']))
                and content(q['advice']) == correct, f'{key}: 正答説明の内容が一致しません')


def compare_choices(p, values, totals, issues):
    def key(value):
        sides = value.split('=')
        return sides[0] if len(set(sides)) == 1 else value

    pairs = []
    rendered = list(map(simple, p['choices']))
    for x, y in combinations(range(len(values)), 2):
        a, b = values[x], values[y]
        if not rendered[x] or not rendered[y]:
            status = '要独立検算'
        elif rendered[x] == rendered[y]:
            status = '重複'
        elif a is None or b is None:
            status = '要独立検算'
        elif key(a) == key(b):
            status = '同値'
        else:
            status = '異なる計算結果'
        if status != '異なる計算結果':
            totals['pendingPairs'] += 1
        totals['pairs'] += 1
        pairs.append(dict(left=x+1, right=y+1, status=status))
    if None in values:
        issues.append('要独立検算：文章・未対応の式の意味と正答の一意性')
    if any(z['status'] in ('同値', '重複') for z in pairs):
        issues.append('要独立検算：同値・重複あり。設問が表記や式の形を明示し、一意に区別できるか確認')
    return pairs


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
            check_structure(key, sid, q, prev, p, o)
            assert p['useCustomName'] and p['type'] == '1_n_2' and p['shuffleChoices'] and p['minAnswers'] == p['maxAnswers'] == 1
            assert p['exploreObjective'] == q['objectives'][0]['name'] == q['customName'].split()[-1]
            assert tag(q) and len(set(tag(q))) == len(tag(q)) and set(tag(q)) <= ABILITIES
            assert q['tags'].count('classroom:retry-by-choice') == 1
            def other_tags(row):
                return [t for t in row['tags'] if not t.startswith('ability:') and t != 'classroom:retry-by-choice']
            assert other_tags(q) == other_tags(prev)
            assert p['marks'] == o['marks'] == b['marks'] == 1 == p.get('maxMarks', p['marks']) == q['maxMarks']
            assert p['matrix'] == b['matrix'] == o['matrix']
            size = len(p['choices'])
            assert size == len(p['matrix']) == len(p['distractors']) == 4
            assert sum(p['matrix']) == 1 and set(p['matrix']) == {0, 1}
            check_feedback(key, p, q)
            issues = []
            vals = list(map(norm, p['choices']))
            pairs = compare_choices(p, vals, totals, issues)
            if independent:
                verify_answer(key, p, q, vals, expected, issues)
                totals['independent'] += not issues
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
            math = markup(q, key, totals, issues)
            if issues:
                totals['pending'] += 1
                print(key, '保留', ' / '.join(issues), flush=True)
            tables, svg = check_figures(key, q, expected)
            totals.update(tables=tables, SVG=svg)
            result[key] = dict(norm=vals, pairs=pairs, issues=issues, changes=changes, math=math, tables=tables, svg=svg,
                               abilities=tag(q), independent=expected)
            for name in ('tags', 'statement', 'advice'):
                restored[name] = prev[name]
            for name in ('choices', 'distractors', 'prompt'):
                copy[name] = o[name]
            for hint, original in zip(copy['steps'], o['steps']):
                hint['prompt'] = original['prompt']
        assert compared == old, (sid, '許可範囲外の差分')
    require(totals['lessons'] == len(job.numbers) and totals['Q'] == len(result) > 0, '検査件数不足')
    if independent:
        require(set(evidence) == set(result), '独立検算の対象IDと指定範囲が一致しません')
    if run:
        write(job.out / 'audit.json', dict(run=run, data=dict(tot=totals, D=result)))
    print('静的検査', dict(totals), '独立検算照合' if independent else '独立検算は未検証', flush=True)

    if run is None and totals['pending']:
        raise SystemExit(2)
    return totals['pending']


if __name__ == '__main__':
    audit(job_arg(), None)
