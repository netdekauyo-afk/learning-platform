from data import *
from collections import Counter
from itertools import combinations
from lxml import etree as ET
from math import atan2,degrees
def simple(x):return re.sub(r'\s|<[^>]+>','',x).translate(str.maketrans('＋－＝','+−='))
def norm(z):
 c=simple(z)
 if '=' in c:return c.split('=')[1]
 if re.fullmatch(r'\d+[+−]\d+',c):
  a,b=map(int,re.split('[+−]',c));return str(a+b if '+' in c else a-b)
 if re.fullmatch(r'(?:\d+cm)?(?:\d+mm)?',c):return str(sum(int(n)*(10 if u=='cm' else 1) for n,u in re.findall(r'(\d+)(cm|mm)',c)))+'mm'
 if re.fullmatch(r'(?:\d+時間)?(?:\d+分間?)?',c):return str(sum(int(n)*(60 if u=='時間' else 1) for n,u in re.findall(r'(\d+)(時間|分)',c)))+'分間'
 if c=='正午':return '12時（昼）'
 return c
answers=['76 37','かぞえたものにしるしをつける 18人','3こ 18こ ●グラフだけ','サッカー 2くみが3人多い','15人 2人','50 40 7','53 44 71','73 41','35 46 58','55 64 50','15分間 30分間','80分間 40分間 100分間','午後8時 午後5時 午後2時','90分間 午前9時50分','110mm 40mm cm','120mm 80mm 0のめもり','30mm 74mm 60mm','53mm 47mm ア','100mm 20mm','5こぶん 30mm']
D=json.load(open('checks.json'));ids=[];tot=Counter();tab=Counter();svg=Counter()
index=BS((root/'elementary/grade-2/math/index.html').read_text(),'html.parser')
for l in range(1,21):
 e=exam(l);a=exam(l,'origin/main');m=exam(l,'origin/muse');sid=slug(l)
 drive=json.loads((Path('refs')/(sid+'.exam')).read_bytes().split(b'\n',1)[1])
 assert {k:v for k,v in drive.items() if k not in ['metadata','name']}=={k:v for k,v in a.items() if k not in ['metadata','name']}
 assert e['name'].split()[0]==sid
 assert len(qs(e))==len(qs(a))==len(qs(m))==len(answers[l-1].split());tot['lessons'+str(len(qs(e)))]+=1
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
  vals=list(map(norm,p['choices']));expected=answers[l-1].split()[i-1]
  assert [int(v==expected) for v in vals]==p['matrix'],(key,vals,expected)
  for x,y in combinations(range(4),2):assert vals[x]!=vals[y],key;tot['pairs']+=1
  changes={}
  for name,r,t in [('muse',o,b),('extra',b,p),('net',o,p)]:
   changes[name]=[j for j,(v,z) in enumerate(zip(r['choices'],t['choices'])) if simple(v)!=simple(z)]
   tot[name+'Q']+=bool(changes[name]);tot[name+'C']+=len(changes[name])
  if b['matrix']!=o['matrix']:tot['grade change']+=1
  if tag(bef)!=tag(q):tot['tag change']+=1
  if len(set(b['distractors']))<4:tot['dup muse Q']+=1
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
   assert not re.search(r'\d|cm|mm|[+＋=＝−－]|\\\(|\$',stripped),(key,stripped)
   for el in x.xpath('//*[local-name()="svg"]'):assert el.tag=='{http://www.w3.org/2000/svg}svg' and el.get('viewBox')
  tot['displayMath']+=math
  ss=BS(q['statement'],'html.parser')
  for tb in ss.select('table'):
   tab[key]=[simple(r.get_text()) for r in tb.select('tr')];tot['tables']+=1
  for draw in ss.select('svg'):
   tot['SVG']+=1
   if 'グラフ' in draw['aria-label']:
    xy={}
    for circ in draw.select('circle'):xy.setdefault(int(circ['cy']),[]).append(int(circ['cx']))
    assert all(xs==[110+24*j for j in range(len(xs))] for xs in xy.values())
    svg[key]=list(zip([t.text for t in draw.select('text')],map(len,xy.values())))
   if '時計' in draw['aria-label']:
    assert [int(t.text) for t in draw.select('text')]==list(range(1,13))
    angles=[round(degrees(atan2(float(u['x2'])-70,70-float(u['y2'])))%360) for u in draw.select('line')]
    assert angles==([100,120] if '20分' in draw['aria-label'] else [115,300]),angles
   if l==15:assert [int(u['x1']) for u in draw.select('line')]==list(range(10,341,30))
   if l==16:
    assert all(int(t['x1'])==int(n.text)*36+50 for t,n in zip(draw.select('line'),draw.select('text')))
    if i<3:
     rr=draw.select('rect')[-1];assert ((int(rr['x'])-50)//36,int(rr['width'])//36)==[(0,12),(3,8)][i-1]
   if l==18:assert len(draw.select('line'))==1 and len(draw.select('polyline'))==1 and len(draw.select('path'))==2
  D[key].update(norm=vals,changes=changes,math=math)
print(tab,svg,tot)
assert list(tab.values())==[['サッカー6人','やきゅう4人','てつぼう5人','ブランコ3人'],['もも5こ','なし6こ','かき7こ'],['りんご6こ','みかん4こ'],['1くみ6人','2くみ9人'],['みどり6人','しろ4人','くろ5人']]
assert [[x[1] for x in z] for z in svg.values()]==[[8,5],[6,4],[8,5,7,4],[6,4,5]]
Path('audit.json').write_text(json.dumps(dict(tot=tot,D=D),ensure_ascii=False))
