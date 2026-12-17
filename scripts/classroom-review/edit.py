"""Apply reviewed editing instructions to private output files only."""
from html import escape
import json
import re
from data import job_arg, qs, read, require, write


def vertical(a,op,b):
 def line(n,sign='',last=False):
  digits=list(str(n).rjust(2))
  return '<tr>'+''.join('<td style="text-align:center;width:36px;padding:3px 4px;'+('border-bottom:2px solid currentColor;' if last else '')+'">'+z.strip()+'</td>' for z in [sign]+digits)+'</tr>'
 return '<table aria-label="ひっ算" style="font-size:1.2em;border-collapse:collapse;table-layout:fixed;width:108px;margin:8px 0 18px"><tbody>'+line(a)+line(b,op,True)+'</tbody></table>'
def tape(a,b,top,left,right):
 # The boxes are scaled to quantity. Labels and values are typeset separately.
 width=292;cut=round(width*a/(a+b),2)
 lc,rc=('#fa8b85','#83c8ff' if right.startswith('青') else '#ffffff') if left.startswith('赤') else ('#7fc8e8','#ffca79')
 label=escape(f'{top}。{left}と{right}。',quote=True)
 return f'<table style="width:100%;max-width:{width}px;table-layout:fixed;border-collapse:collapse;text-align:center;margin:10px 0" aria-label="テープの 図"><tbody><tr><td style="padding:0 0 3px;text-align:center" colspan="2">{top}</td></tr><tr><td style="padding:0" colspan="2"><svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="{label}" width="292" height="42" viewBox="0 0 292 42" style="display:block;width:100%;height:auto"><path d="M 1 7 V 2 H 291 V 7" stroke="#e4efff" stroke-width="2" fill="none"/><rect x="0" y="12" width="{cut:g}" height="28" fill="{lc}"/><rect x="{cut:g}" y="12" width="{width-cut:g}" height="28" fill="{rc}"/><path d="M {cut:g} 11 V 41" stroke="#0d1622" stroke-width="2"/></svg></td></tr><tr><td style="width:{100*a/(a+b):.4f}%;padding:2px 0;text-align:center;vertical-align:top">{left}</td><td style="width:{100*b/(a+b):.4f}%;padding:2px 0;text-align:center;vertical-align:top">{right}</td></tr></tbody></table>'.replace('><tbody>',f'><colgroup><col style="width:{100*a/(a+b):.4f}%"/><col style="width:{100*b/(a+b):.4f}%"/></colgroup><tbody>')
def places(a,b,c,labels=None):
 return '<table aria-label="まとまりの 数" style="max-width:100%;border-collapse:collapse;margin:10px 0"><tbody>'+''.join('<tr>'+''.join(f'<{tag} style="text-align:center;border:1px solid #81a8ca;padding:5px 12px">{n}</{tag}>' for n in vals)+'</tr>' for tag,vals in [('th',labels or ['100本','10本','1本']),('td',[a,b,c])])+'</tbody></table>'

def change(q, expected, update):
    a = q['parts'][0]
    key, ans = a['customName'], expected['answer']
    size = len(a['choices'])
    assert 1 <= ans <= size and a['matrix'] == [int(k == ans) for k in range(1, size+1)], key
    assert len(expected['calc']) == size and len(update['feedback']) == size-1, key
    if 'statement' in update:
        q['statement'] = '<p>'+update['statement']+'</p>'
    if 'prompt' in update:
        a['prompt'] = '<p>'+update['prompt']+'</p>'
    fig = update.get('figure', '')
    if isinstance(fig, dict):
        fig = {'tape': tape, 'vertical': vertical, 'places': places}[fig['kind']](*fig['args'])
    q['statement'] += fig
    a['steps'][0]['prompt'] = '<p>ヒント：'+update['hint']+'</p>'
    for j, value in update.get('choices', {}).items():
        assert 1 <= int(j) <= size
        a['choices'][int(j)-1] = value
    explanations = list(update['feedback'])
    ok = update['ok']
    if isinstance(ok, dict):
        ok = carry(*ok['carry'])
    explanations.insert(ans-1, '答え：'+ok)
    a['distractors'] = explanations
    ability = expected['ability']
    tags = [ability] if isinstance(ability, str) else ability
    q['tags'] = [s for s in q['tags'] if not s.startswith(('ability:', 'classroom:retry-by-choice', 'level:'))]
    q['tags'] += ['classroom:retry-by-choice'] + ['ability:'+t for t in tags]

def carry(a,b):
 assert a%10+b%10>=10
 ones=a%10+b%10; tens=a//10+b//10+1
 return f'一の くらいを たして 10か、10より 大きい 数に なると、くり上がります。{a%10}＋{b%10}＝{ones} だから、一の くらいに {ones%10}を 書き、十の くらいに 1を くり上げます。十の くらいは {a//10}＋{b//10}＋1＝{tens} です。'
units='cm|mm|たば|けた|ページ|日|か所|分間|時間|時|分|人|本|まい|こぶん|こ|つぶん|つ|くみ|しゅるい|しゅう|めもり|かい|ぽん'
atom=r'(?:[0-9]+cm[0-9]+mm|[0-9]+(?:'+units+r')?|cm|mm|□)'
expr=re.compile(r'[＝]?'+atom+r'(?:[＋－−]'+atom+r')*(?:[＝]'+atom+r')?|[＋－−＝]')
def mathml(m):
 val=m.group();tokens=re.findall('[0-9]+|[＋－−＝]|[^0-9＋－−＝]+',val)
 buf=''
 for z in tokens:
  if z.isdigit():buf+='<mn>'+z+'</mn>'
  elif z=='□':buf+='<mo>□</mo>'
  elif z in ['＋','－','−','＝']:buf+='<mo>'+{'＋':'+','－':'−','−':'−','＝':'='}[z]+'</mo>'
  else:buf+='<mtext>'+z+'</mtext>'
 if len(tokens)>1:buf='<mrow>'+buf+'</mrow>'
 return "<math xmlns='http://www.w3.org/1998/Math/MathML'>"+buf+"</math>"
def typeset(src):
 if 'mm' in src and '＝' in src:
  src=re.sub(r'(?<=[a-z])＝(?=[0-9])',('<br/>＝' if len(re.findall(r'[0-9]+cm[0-9]+mm',src))>=3 else '<wbr/>＝'),src)
 return ''.join(x if x.startswith('<') else expr.sub(mathml,x) for x in re.split(r'(<math\b.*?</math>|<svg\b.*?</svg>|<[^>]+>)',src,flags=re.S))

def format_exam(raw, exam, changes, evidence):
    for q in qs(exam):
        a = q['parts'][0]
        key = a['customName']
        require(len(q['parts']) == 1 and len(a['steps']) == 1 and a['type'] == '1_n_2'
                and len(a['choices']) == 4 and not a['nextParts'], key + ': 編集未対応の形式です')
        change(q, evidence[key], changes[key])
        for obj, k in [(q,'statement'), (a,'prompt'), (a['steps'][0],'prompt')]:
            obj[k] = typeset(obj[k])
        a['choices'] = list(map(typeset, a['choices']))
        a['distractors'] = ['<p>'+typeset(x)+'</p>' for x in a['distractors']]
        q['advice'] = a['distractors'][a['matrix'].index(1)]
    src = raw.decode('utf-8-sig')
    first = src.split('\n', 1)[0].rstrip('\r')+'\n' if src.startswith('//') else ''
    return first+json.dumps(exam, ensure_ascii=False, indent=2)+('\n' if src.endswith('\n') else '')


if __name__ == '__main__':
    job = job_arg()
    require(job.before and job.before != 'WORKTREE', 'before のGit参照が必要です')
    changes, evidence = read(job.path('changes')), read(job.path('checks'))
    lessons = {n: job.exam(n, job.before) for n in job.numbers}
    keys = [q['parts'][0]['customName'] for exam in lessons.values() for q in qs(exam)]
    require(len(keys) == len(set(keys)) and set(keys) == set(changes) == set(evidence), '対象のIDが不一致です')
    results = {n: format_exam(job.raw(job.fp(n), job.before), exam, changes, evidence)
               for n, exam in lessons.items()}
    job.out.mkdir(parents=True)
    for n, src in results.items():
        with (job.out / job.fp(n).name).open('x', encoding='utf-8', newline='\n') as f:
            f.write(src)
    write(job.out / 'checks.json', evidence)
    print('編集候補のみ', job.out, len(results), '時限', len(keys), '問。検証は未実施です。')
