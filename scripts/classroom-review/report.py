from stats import *
from html import escape
from base64 import b64encode
from itertools import combinations
from datetime import datetime
checks()
meta=load('rmeta')
ref=load('refs');rc=load('refcheck')
gh="https://github.com/netdekauyo-afk/learning-platform"
meta['repo']=gh
meta['version']=load('ui390/40')['version']
meta['total']=audit["tot"]
focus=['024-M1','024-M2','024-M3','026-M2','027-M1','027-M2','027-M3','030-M1','033-M1','033-M2','033-M3','034-M2','035-M3','036-M3','039-M1','039-M2','039-M3','040-M1']
aims=[
['cmとmmをそろえて足す','使った長さを除いて残りを求める','単位を含む等式の正誤を見分ける'],
['cmとmmをmmにまとめる','切り取った後の長さを求める','mmをcmとmmに分ける'],
['繰り上がりのない筆算','増加を式に表す','一の位同士を選ぶ'],
['一の位から十の位への繰り上がり','買い足した本数を求める','繰り上がりの有無を見分ける'],
['何十を筆算で足す','1桁と2桁を位に合わせて足す','一の位が0になる条件を判断する'],
['たされる数を区別する','2数を交換して答えを確かめる','交換と繰り上がりの両条件を判断する'],
['繰り上がりのある足し算を正確に行う','2種類の果物の合計を求める','上段の1桁を下段の一の位にそろえる'],
['繰り下がりのない筆算','使った枚数から残りを求める','差の大きさを区間で判断する'],
['十の位から繰り下げる','帰った人を除いた人数を求める','繰り下がりの必要な組を選ぶ'],
['差が1桁の筆算','2桁の数から1桁の数を引く','差が1桁になる組を選ぶ'],
['差と引く数で引き算を確かめる','残りのページ数を求め、逆算で確認する','引く数を区別する'],
['繰り下げた後の十の位を処理する','使用後の残りを求める','一の位が0のときの繰り下げを区別する'],
['繰り上がる筆算','2組を合わせた人数を求める','人数の差と合計を区別する'],
['時間を分に換算する','2日分の読書量を合算する','時間と長さの単位を区別する'],
['加えた数を□で考える','もらった枚数を逆算する','後から加わった人数の式を選ぶ'],
['引いた数を□で考える','食べた個数を逆算する','残りを問う場面の式を選ぶ'],
['増える前の数を式から求める','来る前の人数を求める','図の部分に対応する式を選ぶ'],
['減る前の数を式から求める','渡す前の個数を求める','初めと残りを区別する'],
['文と図から一部分を求める式を選ぶ','文と図から全体の本数を求める','図と式の両方に合う文章を選ぶ'],
['百・十・一のまとまりを数にする','束の数とばらの本数を表から読み取る','百の位の音と十・一の位を正しく読む']]
photos={};lessons={};data={}
def save(name):
 p=Path(name);assert p.is_file() and p.stat().st_size>1000
 photos[name]='data:image/'+('png' if name.endswith('png') else 'jpeg')+';base64,'+b64encode(p.read_bytes()).decode()
def safe(z):
 assert not re.search(r'<(?:script|a\s|iframe|style|link|object|img|form)\b|\son\w+\s*=|url\(|javascript:',z,re.I)
 return z
def sm(x):return re.sub(r'\s|<[^>]+>','',x).translate(str.maketrans('＋－＝','+−='))
def fields(q):return list(map(safe,[q['state'],q['prompt'],q['hint'],*q['choices'],*q['distractors']]))
def ulink(z):return 'https://drive.google.com/file/d/'+ref[z]+'/view'
def digest(x):return hashlib.sha256(x).hexdigest()
for l in range(21,41):
 ll=str(l);sid=slug(l);ex=exam(l)
 flow={w:load(f'flow{w}/{l}') for w in [390,1280]}
 ui={w:load(f'ui{w}/{l}') for w in flow}
 keep={w:load(f'keep{w}/main{l}') for w in flow}
 assert raw(l)==raw(l,meta['final']) and src[0][ll]['raw']==raw(l,meta['main']).decode()
 assert set(rc[ll]['difference'])=={'name','metadata'}
 d=dict(num=l,id=sid,title=flow[390]['same']['txt'],links=[ulink(sid+'.exam'),ulink(sid+'-summary.html'),gh+'/blob/'+meta['final']+'/'+str(fp(l)),gh+'/blob/'+meta['main']+'/'+str(base(l))+'/summary.html'],goal=[rc[ll]['driveGoal'][0],rc[ll]['mainGoal'][0]],hashes=[digest((Path('refs')/(sid+'.exam')).read_bytes()),digest(raw(l,meta['main'])),digest(raw(l))],flow=flow,keep={},ids=[])
 for w in flow:
  e=keep[w];d['keep'][w]={'pass':e['pass']['firstPassedAt'],'after':e['finalPass']['firstPassedAt'],'first':e['list']['initial']['marks'],'reload':load(f'keep{w}/reload-main')['reload'][ll]['reload-main']['marks']}
  assert ui[w]['version']==meta['version']
  if l==40:
   for phase in ['40resume','40held','41next','41open']:save(f'flow{w}/{phase}.jpg')
   for tag in ('initial','wrong','early','boundary','renewed','reload-main'):save(f'keep{w}/40-{tag}.png')
 for i,q in enumerate(qs(ex)):
  t=[s[ll]['qs'][i] for s in src];k=t[-1]['customName'];a=db[k];d['ids'].append(k)
  f=[fields(z) for z in t]
  assert all(not z for z in f[0][7:])
  delta=[j for j in range(7) if sm(f[0][j])!=sm(f[1][j]) or (j==0 and '<table' in f[1][0])]
  r=dict(id=k,l=l,i=i+1,aim=aims[l-21][i],f=f,delta=delta,oldAdvice=safe(t[0]['advice']),keys=[v['matrix'].index(1)+1 for v in t],name=q['customName'],focus=k[5:] in focus,views={},ability=a['ability'],calc=a['calc'],answer=a['answer'],reason=a['reason'],norm=a['norm'],math=a['math'])
  assert r['keys']==[a['answer']]*2
  if k in ('em2-l021-M2','em2-l022-M2'):r['reason']+=' 長い式は等号の前で改行し、390px幅で履歴の枠に収めた。'
  if k=='em2-l040-M1':assert r['norm'][-1]=='203'
  if k=='em2-l029-M3':r['reason']+=''
  if k=='em2-l039-M2':r['reason']=r['reason'].replace('色分け','色分け')
  for w in flow:
   z=ui[w]['L'][i];rd=z['read'];order=[v['i'] for v in rd['rows']];keys=['statement','prompt','hint','c0','c1','c2','c3']
   actual=[rd['fields'][x] for x in keys]+[next(b for b in z['res'] if b['k']==j)['t']['fields']['feed'] for j in range(4)]
   assert [sm(g['text']) for g in actual]==list(map(sm,f[1]))
   assert len(actual)==11 and len(set(order))==4 and len(z['items'])==4
   old=keep[w]['old'][i];tm=keep[w]['time'][i]['st']
   assert old['id']==k and not old['over']
   info=[]
   for j,b in enumerate(z['res']):
    h=b['r'];g=b['t']
    assert h['answer']==rd['fields']['c'+str(b['k'])]['text'] and h['score']==int(h['kind']=='correct')
    assert h['kind']==('correct' if j==3 else 'wrong') and g['heading']==('◯正解' if j==3 else '☓不正解')
    assert not any(v['expected'] for v in g['rows']) or j==3
    info.append(dict(slot=b['k']+1,score=h['score'],cross=[v['i']+1 for v in g['rows'] if v['cross'] and v['disabled']],pre=b['pre'],history=z['items'][3-j]['text'],feedback=g['fields']['feed']['text']))
   r['views'][w]=dict(order=[v+1 for v in order],info=info,dom=[g['text'] for g in actual],nm=[g['math'] for g in actual],t=tm,old=old['ui'],table=actual[0]['tables'],svg=actual[0]['svg'])
   for phase in ['pre','ng','ok']:save(f'ui{w}/{k}-{phase}.jpg')
   if k[5:] in ['027-M3','030-M1','036-M3','039-M3','040-M1','040-M2']:save(f'keep{w}/main-{k}.jpg')
  data[k]=r
 lessons[l]=d
assert len(data)==60 and len(lessons)==20
def js(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c').replace('>','\\u003e')
template=Path('template.txt').read_text()
result=template.replace('@@DATA@@',js([meta,lessons,data])).replace('@@PHOTOS@@',js(photos))
out=Path(meta['file'])
out.write_text(result)
print('photos',len(photos),len(result),out)
