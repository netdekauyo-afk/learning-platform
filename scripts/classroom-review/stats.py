from data import *
from collections import Counter
def load(f):return json.load(open(str(f)+'.json'))
audit=load('audit'); db=audit['D'];src=[load(s) for s in ('main','ready')]
def checks():
 for w in (1280,390):
  r=Counter();over=0;frame=0
  for v in ['main']:
   tmp=load(f'keep{w}/reload-{v}'); assert not tmp['errors'] and len(tmp['reload'])==20
   for l in range(21,41):
    a=load(f'keep{w}/{v}{l}');n=len(src[1][str(l)]['qs'])
    b=tmp['reload'][str(l)]['reload-'+v]; assert b['drawn'] and b['marks']==['○']*n
    assert a['received']==156 and len(a['common'])>=6 and not a['errors']
    assert a['pass']==a['finalPass'] and bool(a['pass'])==(n==3) and all(a['initial']) and a['list']['initial']['marks']==['○']*n
    if a['pass']:r[v+'pass']+=1
    for i,q in enumerate(a['old']):
     assert q['over']==0
     t=src[0][str(l)]['qs'][i]; assert len(q['ui'])==len(q['rows'])==5 and q['id']==t['customName']
     assert sorted(h['choiceIndex'] for h in q['rows'][1:])==list(range(4))
     for s,h in zip(q['ui'],q['rows']):
      assert h['answer']==t['choices'][h['choiceIndex']] and ('（'+h['answer']+'）') in s and h['questionId']==q['id']
      assert h['kind']==('correct' if t['matrix'][h['choiceIndex']] else 'wrong')
      r[v+'Rows']+=1
     if v=='main':
      t=a['time'][i];assert t['id']==q['id']
      from datetime import datetime
      times=[datetime.fromisoformat(t['st'][f].get('clock',t['st'][f]['at'])) for f in ['wrong','early','boundary','renewed']]
      assert [(v-times[0]).total_seconds() for v in times]==[0,86399,86400,86401]
      for phase,t1 in t['st'].items():
       wanted=[j!=i or phase=='renewed' for j in range(n)]
       assert t1['tabs']==wanted and t1['drawn'] and t1['marks']==['○' if f else '' for f in wanted]
       r['clock_'+phase]+=1
  for l in range(21,41):
   x=src[1][str(l)]
   assert raw(l)==x['raw'].encode()
   u=load(f'ui{w}/{l}');fl=load(f'flow{w}/{l}');n=len(x['qs'])
   assert u['reloaded'] and not u['errors'] and not fl['errors'] and len(u['L'])==fl['n']==n
   assert fl['partial']==[True]*(n-1)+[False] and fl['same']['id']==slug(l) and fl['next']['id']==slug(l+1)
   assert fl['held']==slug(l)+'-M'+str(n) and all(fl['marks']) and bool(fl['pass'])==(n==3)
   assert fl['next']['opened'].endswith(slug(l+1)+'/questions.html')
   r['lessons'+str(n)]+=1
   for i,q in enumerate(u['L']):
    id=q['id'];t=x['qs'][i]; assert t['customName']==id and [z['k'] for z in sorted(q['res'],key=lambda z:z['k'])]==list(range(4))
    m=0
    for st in [q['read']]+[h['t'] for h in q['res']]:
     assert not st['err'] and not st['leak'] and st['width']==w
     over=max(over,st['overflow']);frame=max(frame,st['frame'])
     for fld in st['fields'].values():
      m+=fld['math']; r['SVG']+=fld['svg'];r['tables']+=fld['tables']
    assert m==db[id]['math'],(id,m,db[id]['math']);r['math']+=m;r['ids']+=1
    for j,rs in enumerate(q['res']):
     k=rs['k']; z=rs['r']; assert rs['pre']==i*4+j and z['score']==t['matrix'][k] and z['questionId']==id and z['choiceIndex']==k
     item=q['items'][3-j];assert z['answer']==q['read']['fields']['c'+str(k)]['text'] and ('（'+z['answer']+'）') in item['text'] and item['over']==0
     if not z['score']:
      assert not any(row['expected'] for row in rs['t']['rows'])
      assert sum(row['disabled'] and row['cross'] for row in rs['t']['rows'])==j+1 and '答え：' not in rs['t']['fields']['feed']['text']
     r[z['kind']]+=1
    for status in ['ok','ng','ng2','ng3','pre']:assert Path(f'ui{w}/{id}-{status}.jpg').stat().st_size>5000
  assert over==frame==0
  print(w,over,frame,dict(r))
if __name__=='__main__':checks()
