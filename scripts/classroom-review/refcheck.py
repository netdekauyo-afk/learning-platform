from data import *
from collections import Counter
refs=json.loads(Path('refs.json').read_text(encoding='utf-8'))
refchecks={}
for l in range(21,41):
 id=slug(l)
 a=json.loads((Path('refs')/(id+'.exam')).read_bytes().split(b'\n',1)[1]);b=exam(l,'origin/main')
 d=[k for k in a.keys()|b.keys() if a.get(k)!=b.get(k)]
 dh=(Path('refs')/(id+'-summary.html')).read_bytes();gh=(root/base(l)/'summary.html').read_bytes()
 def goals(x):
  z=BS(x.decode(),'html.parser')
  return [clean(str(n)) for n in z.select('.goal p,.points li')]
 ga,gb=goals(dh),goals(gh)
 print(l,d,dh==gh,ga==gb,len(ga),len(gb),len(qs(a)),len(qs(b)))
 if d and l==21: print(a['name'],a['metadata'])
 if ga!=gb: print('Drive',ga[0] if ga else 'missing')
 refchecks[l]=dict(difference=d,sameExam=raw(l,'origin/main')==(Path('refs')/(id+'.exam')).read_bytes(),sameSummary=dh==gh,sameObjective=ga==gb,driveGoal=ga,mainGoal=gb)
Path('refcheck.json').write_text(json.dumps(refchecks,ensure_ascii=False))
