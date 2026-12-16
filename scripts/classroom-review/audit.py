from data import *
from collections import Counter
from itertools import combinations
from lxml import etree as ET
from math import atan2,degrees
def simple(x):return re.sub(r'\s|<[^>]+>','',x).translate(str.maketrans('＋－＝','+−='))
def norm(z):
 c=simple(z)
 if '=' in c:c=c.split('=')[1]
 if re.fullmatch(r'\d+[+−]\d+',c):
  a,b=map(int,re.split('[+−]',c));return str(a+b if '+' in c else a-b)
 if re.fullmatch(r'(?:\d+cm)?(?:\d+mm)?',c):return str(sum(int(n)*(10 if u=='cm' else 1) for n,u in re.findall(r'(\d+)(cm|mm)',c)))+'mm'
 if re.fullmatch(r'\d+分',c):return c
 if re.fullmatch(r'\d+と\d+',c):return 'と'.join(sorted(c.split('と')))
 if 'まい' in c:
  n,m=map(int,re.findall('[0-9]+',c));return str(n-m if 'つか' in c else n+m)+'まい'
 return c
answers=['69mm 53mm 54mm','73mm 53mm 54mm','68 76 3と5','83 75 83','83 53 60','35 81 83','85 84 4のま上','41 35 41','46 36 35','7 46 7','85 38 28','37 36 44','94 82 8','120分 93 1cmは10mm','8 9 9','9 14 21','17 18 14','25 31 19','25 22 15まい','253 328本 ろっぴゃくじゅうに']
def confirms(key,z):
 c=simple(z)
 if not re.fullmatch('[0-9cm+−=]+',c):return None
 def value(c):
  if 'm' in c:return int(norm(c)[:-2])
  return int(c)
 def calc(c):
  if '+' in c or '−' in c:
   a,b=map(value,re.split('[+−]',c));return (a,b,a+b if '+' in c else a-b)
  return (0,0,value(c))
 if '=' in c:
  left,right=c.split('=')
  return calc(left)[2]==value(right)
 if not ('+' in c or '−' in c):return None
 a,b,r=calc(c);k=key[6:]
 if k=='24-M3':return (a%10+b%10)>=10
 if k=='25-M3':return r%10==0
 if k=='26-M2':return (a,b)==(29,52) and '+' in c
 if k=='26-M3':return '+' in c and a%10+b%10>=10
 if k=='28-M3':return 40<r<50
 if k=='29-M3':return a%10<b%10
 if k=='30-M3':return 0<=r<10
 if k=='31-M1':return '+' in c and r==85
 if k=='32-M3':return a%10==0 and a%10<b%10
 return None
D=json.load(open('checks.json'));ids=[];tot=Counter();tab=Counter();svg=Counter()
index=BS((root/'elementary/grade-2/math/index.html').read_text(),'html.parser')
for l in range(21,41):
 e=exam(l);a=exam(l,'origin/main');m=a;sid=slug(l)
 drive=json.loads((Path('refs')/(sid+'.exam')).read_bytes().split(b'\n',1)[1])
 assert {k:v for k,v in drive.items() if k not in ['metadata','name']}=={k:v for k,v in a.items() if k not in ['metadata','name']}
 assert e['name'].split()[0]==sid
 assert len(qs(e))==len(qs(a))==len(qs(m))==len(answers[l-21].split());tot['lessons'+str(len(qs(e)))]+=1
 page=BS((root/base(l)/'questions.html').read_text(),'html.parser')
 ref=index.select_one('li[data-lesson-id="'+sid+'"]');assert ref['data-main-question-set']==f'lessons/{sid}/{sid}.exam' and ref['data-seq']==str(l)
 assert ref.select_one('[data-kind=questions]')['data-target']==f'lessons/{sid}/questions.html'
 assert page.select_one('#numbas-host[data-main-question-set]')['data-sequence-source']=='./'+sid+'.exam'
 for i,(q,old,bef) in enumerate(zip(qs(e),qs(a),qs(m)),1):
  p=q['parts'][0];key=p['customName'];o=old['parts'][0];b=bef['parts'][0];idx=key
  assert key==o['customName']==b['customName']==f'{sid}-M{i}' and key in q['tags'] and key not in ids
  assert q['partsMode']=='explore' and not q['preamble']['js'] and len(q['parts'])==1 and not p['nextParts'] and len(p['steps'])==1
  assert p['useCustomName'] and p['type']=='1_n_2' and p['shuffleChoices'] and p['minAnswers']==p['maxAnswers']==1
  assert p['exploreObjective']==q['objectives'][0]['name']==q['customName'].split()[-1]
  assert len(tag(q))==1 and tag(q)[0] in ['基本','使い分け','組み合わせ','文章題'] and 'classroom:retry-by-choice' in q['tags']
  assert p['marks']==o['marks']==b['marks']==1==p['maxMarks']==q['maxMarks'] and p['matrix']==b['matrix']
  assert len(p['choices'])==len(p['matrix'])==len(p['distractors'])==4
  assert sum(p['matrix'])==1 and p['matrix'].index(1)+1==D[key]['answer']
  assert q['advice']==p['distractors'][p['matrix'].index(1)] and len(set(map(simple,p['distractors'])))==4
  assert q['advice'].startswith('<p>答え：') and 'ぶんぶん' not in ''.join(parts(q))
  assert all(('答え：' in v)==bool(g) for g,v in zip(p['matrix'],p['distractors']))
  assert '答え：' not in ''.join(parts(q)[:3])
  vals=list(map(norm,p['choices']));expected=answers[l-21].split()[i-1]
  assert [int(v==expected) for v in vals]==p['matrix'],(key,vals,expected)
  for x,y in combinations(range(4),2):assert vals[x]!=vals[y],key;tot['pairs']+=1
  for j,ch in enumerate(p['choices']):
   val=confirms(key,ch)
   if val is not None:
    if key[6:] in ['21-M3']:assert val==bool(p['matrix'][j])
    if p['matrix'][j] or '=' not in simple(ch):assert val==bool(p['matrix'][j]),(key,ch,val)
  if key[6:]=='40-M1':assert vals==['235','253','352','203']
  assert not any(re.search(r'\d{4,}',simple(v)) for v in p['choices'])
  if l<=39 and l!=34:
   assert all(not re.search(r'\d{3}',simple(v)) for v in p['choices']),key
  changes={}
  for name,r,t in [('net',o,p)]:
   changes[name]=[j for j,(v,z) in enumerate(zip(r['choices'],t['choices'])) if simple(v)!=simple(z)]
   tot[name+'Q']+=bool(changes[name]);tot[name+'C']+=len(changes[name])
  if b['matrix']!=o['matrix']:tot['grade change']+=1
  if tag(bef)!=tag(q):tot['tag change']+=1
  if simple(o['choices'][o['matrix'].index(1)])!=simple(p['choices'][p['matrix'].index(1)]):print('correct format or value',key,simple(o['choices'][o['matrix'].index(1)]),vals[p['matrix'].index(1)])
  ids.append(key);tot['Q']+=1;tot['C']+=4;tot['F']+=3;tot[tag(q)[0]]+=1
  math=0
  for j,z in enumerate(parts(q)+[q['advice']]):
   x=ET.fromstring(('<body>'+z+'</body>').encode())
   for el in x.xpath('//*[local-name()="math"]'):
    assert el.tag=='{http://www.w3.org/1998/Math/MathML}math'
    for child in el.iter():
     assert child.tag.split('}')[1] in ('math','mrow','mn','mo','mtext')
     if child.tag.endswith('}mn'):assert child.text.isdigit()
    if j!=11:math+=1
    tot['MathML']+=1
   stripped=re.sub(r'<svg\b.*?</svg>|<math\b.*?</math>|<[^>]+>','',z,flags=re.S)
   assert not re.search(r'\d|cm|mm|[+＋=＝−－□]|\\\(|\$',stripped),(key,stripped)
   for el in x.xpath('//*[local-name()="svg"]'):assert el.tag=='{http://www.w3.org/2000/svg}svg' and el.get('viewBox')
  tot['displayMath']+=math
  ss=BS(q['statement'],'html.parser')
  for tb in ss.select('table'):
   tab[key]=[simple(r.get_text()) for r in tb.select('tr')];tot['tables']+=1
  for draw in ss.select('svg'):
   tot['SVG']+=1
   a1,b1={35:[(14,8),(18,9),(16,9)],36:[(9,19),(14,21),(15,21)],37:[(17,9),(18,6),(14,5)],38:[(7,18),(12,19),(9,19)],39:[(17,25),(13,9),(13,15)]}[l][i-1]
   r1,r2=draw.select('rect');assert abs(float(r1['width'])-292*a1/(a1+b1))<.01 and float(r2['x'])==float(r1['width']) and abs(float(r1['width'])+float(r2['width'])-292)<.01
   assert simple(ss.text).count('□')==1
  D[key].update(norm=vals,changes=changes,math=math)
  assert '0' not in [str(p['marks'])]
  if key[6:] in ['24-M1','24-M2','24-M3','27-M1','27-M2','33-M1','33-M2','34-M2']:assert '10か、10より大きい' in simple(q['advice'])
  assert q['tags']==old['tags']+['classroom:retry-by-choice','ability:'+D[key]['ability']]
  for nm in ['tags','statement','advice']:q[nm]=old[nm]
  for nm in ['choices','distractors','prompt']:p[nm]=o[nm]
  p['steps'][0]['prompt']=o['steps'][0]['prompt']
 assert e==a,(sid,'out of scope')
print(tot)
assert tot['Q']==60 and tot['pairs']==360 and tot['SVG']==15
print({k:v for k,v in tab.items() if '35' > k[6:8]})
Path('audit.json').write_text(json.dumps(dict(tot=tot,D=D),ensure_ascii=False))
