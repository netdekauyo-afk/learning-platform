"""Reconcile the current run against the requested course, source bytes and all expected IDs."""
from collections import Counter
from datetime import datetime
from math import comb
import re
from bs4 import BeautifulSoup as BS
from data import digest, job_arg, read, require

DAY = 24 * 60 * 60


def text(s):
    return BS(s, 'html.parser').get_text().strip()


def same(s, t):
    return re.sub(r'[\s\u200b]', '', s) == re.sub(r'[\s\u200b]', '', t)


def load(job, manifest, path):
    record = read(job.out / (path+'.json'))
    require(record['run'] == manifest['run'], f'旧実行の混入: {path}')
    return record['data']


def check_old(old, stored, restored, baseline, n, counter):
    assert not stored['errors'] and stored['initial'] == [True]*n
    assert len(stored['old']) == len(stored['time']) == n
    assert stored['pass'] == stored['finalPass'] and bool(stored['pass']) == (n == 3)
    if stored['pass']:
        assert stored['pass']['firstPassedAt']
        counter['passes'] += 1
    for state in [stored['list']['initial'], restored]:
        assert state['drawn'] and state['marks'] == ['○']*n
    for i, source in enumerate(old['qs']):
        key = source['customName']
        q, timer = stored['old'][i], stored['time'][i]
        assert key == q['id'] == timer['id'] and not q['over']
        size = len(source['choices'])
        assert len(q['ui']) == len(q['rows']) == size + 1
        assert q['rows'] == [h for h in baseline if h['questionId'] == key][::-1]
        assert sorted(h['choiceIndex'] for h in q['rows'][1:]) == list(range(size))
        for s, h in zip(q['ui'], q['rows']):
            k = h['choiceIndex']
            choice = source['choices'][k]
            blocks = re.sub(r'(</(?:div|p)>)(?=<(?:div|p)\b)', r'\1\n', choice)
            assert h['answer'] in (text(choice), text(blocks))
            assert '（'+h['answer']+'）' in s
            assert h['kind'] == ('correct' if source['matrix'][k] else 'wrong')
            counter['oldRows'] += 1
        states = timer['st']
        phases = ['wrong', 'early', 'boundary', 'renewed']
        assert set(states) == set(phases)
        times = [datetime.fromisoformat(states[t].get('clock', states[t]['at'])) for t in phases]
        assert [(v-times[0]).total_seconds() for v in times] == [0, DAY-1, DAY, DAY+1]
        assert states['early']['at'] == states['boundary']['at']
        for phase, st in states.items():
            wanted = [j != i or phase == 'renewed' for j in range(n)]
            assert st['tabs'] == wanted and st['drawn'] and st['marks'] == ['○' if v else '' for v in wanted]
            counter['clock_'+phase] += 1


def checks(job, manifest):
    m = manifest
    require(m['configHash'] == digest(job.config.read_bytes()), '設定が検証中に変更されました')
    assert m['lessons'] == job.numbers and m['widths'] == job.widths
    assert (m['before'], m['after']) == (job.before, job.after)
    get = lambda f: load(job, m, f)
    audit, old, ready = get('audit'), get('main'), get('ready')
    selected = {str(n) for n in job.numbers}
    expected = m['ids']
    assert set(old) == set(ready) == selected and len(selected) == audit['tot']['lessons'] > 0
    assert expected and set(expected) == set(audit['D']) and len(expected) == audit['tot']['Q']
    assert audit['tot']['C'] == m['choices']
    pending = sum(bool(a['issues']) for a in audit['D'].values())
    assert audit['tot'].get('pending', 0) == pending
    assert audit['tot'].get('independent', 0) == sum(
        a['independent'] is not None and not any(s.startswith('要独立検算') for s in a['issues'])
        for a in audit['D'].values())
    if m['mode'] == 'browser':
        assert all(a['independent'] is None for a in audit['D'].values())
    if m['mode'] == 'full':
        assert set(get('refcheck')) == selected
        assert read(job.path('checks')) == {k: a['independent'] for k, a in audit['D'].items()}
    reports = {}
    for w in job.widths:
        r = Counter()
        seen = []
        for stage, prefix in [('ui', ''), ('main', ''), ('keep', 'main'), ('flow', '')]:
            names = {prefix + str(n) + '.json' for n in job.numbers}
            if stage == 'keep':
                names.add('reload-main.json')
            actual = {p.name for p in (job.out / f'{stage}{w}').glob('*.json')}
            require(actual == names, f'{stage}{w}: 対象ファイル不一致 {actual ^ names}')
        reload = get(f'keep{w}/reload-main')
        assert not reload['errors'] and set(reload['reload']) == selected
        for number in job.numbers:
            l = str(number)
            row = m['rows'][number]
            src = ready[l]
            path = job.fp(number)
            assert src['raw'].encode() == job.raw(path) and old[l]['raw'].encode() == job.raw(path, job.before)
            assert digest(src['raw'].encode()) == src['sha256'] and digest(old[l]['raw'].encode()) == old[l]['sha256']
            store, kept = get(f'main{w}/{l}'), get(f'keep{w}/main{l}')
            records = store['classroom:practice-history:v1:/'+row['page']]
            assert len(records) == sum(len(q['choices'])+1 for q in old[l]['qs'])
            assert kept['l'] == number and kept['received'] == len(m['sources'])
            assert {'/assets/style.css', '/assets/curriculum-page.js', '/assets/curriculum-actions.js',
                    '/assets/numbas/lesson-progress.js', '/assets/numbas/question-progress.js',
                    '/assets/numbas/exercise-settings.js'} <= set(kept['common'])
            ui, flow = get(f'ui{w}/{l}'), get(f'flow{w}/{l}')
            n = len(src['qs'])
            assert ui['reloaded'] and not ui['errors'] and not flow['errors']
            assert len(ui['L']) == flow['n'] == len(old[l]['qs']) == n
            check_old(old[l], kept, reload['reload'][l]['reload-main'], records, n, r)
            assert flow['partial'] == [True]*(n-1)+[False] and flow['same']['id'] == row['id']
            assert flow['same']['opened'] == '/'+row['page']
            assert flow['held'] == src['qs'][-1]['customName'] and flow['marks'] == [True]*n
            assert bool(flow['pass']) == (n == 3) and flow['status']['status'] == ('ok' if n == 3 else 'out-of-scope')
            if row['next']:
                assert flow['next']['id'] == row['next']['id'] and flow['next']['opened'] == '/'+row['next']['page']
                r['advanced'] += 1
            else:
                assert flow['next']['completed'] and flow['next']['id'] == row['id']
                r['completed'] += 1
            r['lessons'] += 1
            prior = 0
            for index, q in enumerate(ui['L']):
                key, t = q['id'], src['qs'][index]
                seen.append(key)
                assert t['customName'] == key
                size = len(t['choices'])
                assert sorted(z['k'] for z in q['res']) == list(range(size)) and len(q['items']) == size
                assert sorted(row['i'] for row in q['read']['rows']) == list(range(size))
                fields = q['read']['fields']
                target = dict(prompt=t['prompt'])
                if t['state'].strip():
                    target['statement'] = t['state']
                assert q['hintShown'] == bool(t['hint'])
                r['hint' if t['hint'] else 'noHint'] += 1
                if t['hint']:
                    target['hint'] = t['hint']
                target.update({f'c{j}': z for j, z in enumerate(t['choices'])})
                assert set(fields) == set(target)
                assert all(same(fields[k]['text'], text(v)) for k, v in target.items())
                count = Counter()
                for st in [q['read']] + [h['t'] for h in q['res']]:
                    assert not st['err'] and not st['leak'] and st['width'] == w
                    assert st['overflow'] == st['frame'] == 0
                    for field in st['fields'].values():
                        count.update(dom=1, math=field['math'], svg=field['svg'], tables=field['tables'])
                assert count['dom'] == len(target)+size
                for kind in ('math', 'tables', 'svg'):
                    assert count[kind] == audit['D'][key][kind], (key, kind)
                r.update(count)
                comparisons = audit['D'][key]['pairs']
                assert [(a['left'], a['right']) for a in comparisons] == [
                    (x+1, y+1) for x in range(size) for y in range(x+1, size)]
                r.update(questions=1, pairs=comb(size, 2))
                r['pendingPairs'] += sum(a['status'] != '異なる計算結果' for a in comparisons)
                for j, res in enumerate(q['res']):
                    k, z, state = res['k'], res['r'], res['t']
                    assert res['pre'] == prior+j and z['score'] == t['matrix'][k]
                    assert z['questionId'] == key and z['choiceIndex'] == k and z['maximum'] == 1
                    item = q['items'][-1-j]
                    assert z['answer'] == fields[f'c{k}']['text'] and '（'+z['answer']+'）' in item['text'] and not item['over']
                    assert set(state['fields']) == {'feed'} and same(state['fields']['feed']['text'], text(t['feedback'][k]))
                    good = bool(z['score'])
                    assert good == (j == size-1) and z['kind'] == ('correct' if good else 'wrong')
                    assert state['heading'] == ('◯正解' if good else '☓不正解')
                    if not good:
                        assert not any(a['expected'] for a in state['rows'])
                        assert sum(a['disabled'] and a['cross'] for a in state['rows']) == j+1
                        assert '答え：' not in state['fields']['feed']['text']
                    r[z['kind']] += 1
                prior += size
                for status in ['ok', 'pre', 'ng'] + ['ng'+str(i) for i in range(2, size)]:
                    assert (job.out / f'ui{w}/{key}-{status}.jpg').stat().st_size > 5000
        assert seen == expected and r['lessons'] == len(selected)
        assert r['correct'] == len(expected) and r['wrong'] == audit['tot']['F']
        assert r['correct']+r['wrong'] == m['choices'] and r['pairs'] == audit['tot']['pairs']
        assert r['pendingPairs'] == audit['tot'].get('pendingPairs', 0)
        assert r['hint'] + r['noHint'] == len(expected)
        assert r['oldRows'] == m['choices'] + len(expected)
        assert all(r['clock_'+stage] == len(expected) for stage in ('wrong', 'early', 'boundary', 'renewed'))
        # Clock's 'wrong' count is kept separate from choice grading.
        reports[w] = dict(r, frame=0, overflow=0)
        print('照合', w, reports[w], flush=True)
    return reports


if __name__ == '__main__':
    job = job_arg()
    m = read(job.out / 'run.json')
    m['rows'] = {int(k): v for k, v in m['rows'].items()}
    print('既存の実行記録を再集計', m['run'])
    checks(job, m)
    if load(job, m, 'audit')['tot'].get('pending'):
        print('保留あり。問題ごとの audit.json を確認してください。')
        raise SystemExit(2)
