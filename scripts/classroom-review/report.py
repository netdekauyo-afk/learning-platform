"""Build a private HTML preview only after reconciling every requested file."""
import base64
import json
import re
from datetime import datetime, timezone
from data import HERE, read, require, write
from stats import checks, load


def safe(z):
    require(isinstance(z, str) and not re.search(
        r'<(?:script|a\s|iframe|style|link|object|img|form|embed|meta|base|foreignObject)\b|'
        r'\son\w+\s*=|url\(|javascript:|\b(?:href|src)\s*=', z, re.I), '埋め込みできない教材HTML')
    return z


def fields(q):
    return list(map(safe, [q['state'], q['prompt'], q['hint'], *q['choices'], *q['distractors']]))


def js(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c').replace('>', '\\u003e')


def report(job, manifest):
    totals = checks(job, manifest)
    get = lambda f: load(job, manifest, f)
    audit, before, after = get('audit'), get('main'), get('ready')
    reference = get('refcheck') if manifest['mode'] == 'full' else {}
    photos, lessons, data, versions = {}, {}, {}, set()
    meta = {k: manifest[k] for k in ('run', 'mode', 'started', 'widths', 'before', 'after', 'ids', 'choices')}
    meta.update(title=job.title, finished=datetime.now(timezone.utc).isoformat(), numbers=job.numbers,
                repo=job.cfg.get('repository', 'https://github.com/netdekauyo-afk/learning-platform'),
                branch=job.cfg.get('branch'), stats=totals, counts=audit['tot'])
    require(re.fullmatch(r'https://github\.com/[\w.-]+/[\w.-]+', meta['repo']), 'リポジトリURLが不正です')

    def save(name):
        raw = (job.out / name).read_bytes()
        require(len(raw) > 1000 and name not in photos, f'画像の不足または重複: {name}')
        mime = 'png' if name.endswith('.png') else 'jpeg'
        photos[name] = 'data:image/'+mime+';base64,' + base64.b64encode(raw).decode('ascii')

    for n in job.numbers:
        l = str(n)
        row = manifest['rows'][n]
        flow = {w: get(f'flow{w}/{l}') for w in job.widths}
        ui = {w: get(f'ui{w}/{l}') for w in job.widths}
        keep = {w: get(f'keep{w}/main{l}') for w in job.widths}
        d = dict(row, title=flow[job.widths[0]]['same']['txt'], ids=[], flow=flow, keep={},
                 hashes=[before[l]['sha256'], after[l]['sha256']], ref=reference.get(l))
        for w in job.widths:
            versions.add(ui[w]['version'])
            e = keep[w]
            d['keep'][w] = dict(first=e['list']['initial']['marks'],
                                reload=get(f'keep{w}/reload-main')['reload'][l]['reload-main']['marks'],
                                **{'pass': (e['pass'] or {}).get('firstPassedAt'),
                                   'after': (e['finalPass'] or {}).get('firstPassedAt')})
            for phase in ['resume', 'held', 'next'] + (['open'] if row['next'] else []):
                save(f'flow{w}/{l}{phase}.jpg')
            for phase in ['initial', 'wrong', 'early', 'boundary', 'renewed', 'reload-main']:
                save(f'keep{w}/{l}-{phase}.png')
        for i, q in enumerate(after[l]['qs']):
            old, key = before[l]['qs'][i], q['customName']
            a = audit['D'][key]
            d['ids'].append(key)
            r = dict(l=n, id=key, i=i+1, name=q['name'], f=[fields(old), fields(q)],
                     advice=[safe(t['feedback'][t['matrix'].index(1)]) for t in (old, q)], size=len(q['choices']),
                     marked=[t['matrix'].index(1)+1 for t in (old, q)], views={}, **a)
            for w in job.widths:
                z = ui[w]['L'][i]
                rd = z['read']
                info = []
                actual = [rd['fields'][x] for x in ['statement', 'prompt', 'hint'] +
                          [f'c{j}' for j in range(r['size'])] if x in rd['fields']]
                ordered = {b['k']: b for b in z['res']}
                actual += [ordered[j]['t']['fields']['feed'] for j in range(r['size'])]
                for j, b in enumerate(z['res']):
                    g = b['t']
                    info.append(dict(slot=b['k']+1, score=b['r']['score'], pre=b['pre'],
                                     cross=[v['i']+1 for v in g['rows'] if v['cross'] and v['disabled']],
                                     history=z['items'][-1-j]['text'], feedback=g['fields']['feed']['text']))
                r['views'][w] = dict(order=[v['i']+1 for v in rd['rows']], info=info,
                                     dom=[g['text'] for g in actual], nm=[g['math'] for g in actual],
                                     t=keep[w]['time'][i]['st'], old=keep[w]['old'][i]['ui'])
                for phase in ['pre', 'ng', 'ok'] + ['ng'+str(j) for j in range(2, r['size'])]:
                    save(f'ui{w}/{key}-{phase}.jpg')
                save(f'keep{w}/main-{key}.jpg')
            data[key] = r
        lessons[n] = d
    require(list(data) == manifest['ids'] and len(versions) == 1, 'Chromiumの版または対象IDが不一致')
    meta.update(version=versions.pop(), photos=len(photos))
    template = (HERE / 'template.txt').read_text(encoding='utf-8')
    assert template.count('@@DATA@@') == template.count('@@PHOTOS@@') == 1
    html = template.replace('@@PHOTOS@@', js(photos)).replace('@@DATA@@', js([meta, lessons, data]))
    with (job.out / 'preview.html').open('x', encoding='utf-8', newline='\n') as f:
        f.write(html)
    print('HTML', len(data), '問 /', len(photos), '画像', flush=True)


if __name__ == '__main__':
    raise SystemExit('snapshot.py が今回の集計後に自動で生成します。既存結果の流用はできません。')
