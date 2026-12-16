from data import *
from html import escape
lessons={i:exam(i,'origin/main') for i in range(21,41)}
checks={}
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
def places(a,b,c):
 return '<table aria-label="まとまりの 数" style="max-width:100%;border-collapse:collapse;margin:10px 0"><tbody>'+''.join('<tr>'+''.join(f'<{tag} style="text-align:center;border:1px solid #81a8ca;padding:5px 12px">{n}</{tag}>' for n in vals)+'</tr>' for tag,vals in [('th',['100本','10本','1本']),('td',[a,b,c])])+'</tbody></table>'
def change(num,ans,t,calc,why,h,feedback,*,s=None,p=None,c=None,ok=None,fig=''):
 l,i=map(int,num.split('.'));q=qs(lessons[l])[i-1];a=q['parts'][0];key=a['customName']
 assert a['matrix']==[int(k==ans) for k in range(1,5)],key
 assert len(calc.split('|'))==4 and len(feedback.split('|'))==3,key
 checks[key]=dict(calc=calc.split('|'),answer=ans,reason=why,ability=t,figure=fig)
 if s:q['statement']='<p>'+s+'</p>'
 if p:a['prompt']='<p>'+p+'</p>'
 q['statement']+=fig
 a['steps'][0]['prompt']='<p>ヒント：'+h+'</p>'
 for j,v in (c or {}).items():a['choices'][j-1]=v
 ds=feedback.split('|');ds.insert(ans-1,'答え：'+(ok or q['advice'][6:-4]));a['distractors']=ds
 q['tags']=[s for s in q['tags'] if not s.startswith(('ability:','classroom:retry-by-choice'))]+['classroom:retry-by-choice','ability:'+t]
def carry(a,b):
 ones=a%10+b%10; tens=a//10+b//10+1
 return f'一の くらいを たして 10か、10より 大きい 数に なると、くり上がります。{a%10}＋{b%10}＝{ones} だから、一の くらいに {ones%10}を 書き、十の くらいに 1を くり上げます。十の くらいは {a//10}＋{b//10}＋1＝{tens} です。'
# Insert the reviewed change(...) calls in a private working copy only. See README.md.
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
 return ''.join(x if x.startswith('<') else expr.sub(mathml,x) for x in re.split(r'(<svg\b.*?</svg>|<[^>]+>)',src,flags=re.S))
def format_exam(l,e):
 for i,q in enumerate(qs(e)):
  a=q['parts'][0]
  for obj,k in [(q,'statement'),(a,'prompt'),(a['steps'][0],'prompt')]:obj[k]=typeset(obj[k])
  a['choices']=list(map(typeset,a['choices']))
  a['distractors']=['<p>'+typeset(x)+'</p>' for x in a['distractors']]
  q['advice']=a['distractors'][a['matrix'].index(1)]
 src=raw(l,'origin/main').decode()
 text=src.split('\n',1)[0]+'\n'+json.dumps(e,ensure_ascii=False,indent=2)+('\n' if src.endswith('\n') else '')
 (root/fp(l)).write_text(text)
if __name__=='__main__':
 assert len(checks)==60
 for l,e in lessons.items():format_exam(l,e)
 Path('checks.json').write_text(json.dumps(checks,ensure_ascii=False))
