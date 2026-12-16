import json,re,subprocess,hashlib,sys
from pathlib import Path
from bs4 import BeautifulSoup as BS
root=Path('review')
def slug(l):return f'em2-l{l:03d}'
def base(l):return Path('elementary/grade-2/math/lessons')/slug(l)
def fp(l):return base(l)/(slug(l)+'.exam')
def raw(l,ver=None):return subprocess.check_output(['git','-C','review','show',f'{ver}:{fp(l)}']) if ver else (root/fp(l)).read_bytes()
def exam(l,ver=None):return json.loads(raw(l,ver).split(b'\n',1)[1])
def qs(e):return e['question_groups'][0]['questions']
def clean(s):
 s=BS(s,'html.parser')
 for a in s.select('rt'):a.decompose()
 return ' '.join(s.get_text(' ',strip=True).split())
def parts(q):
 p=q['parts'][0]
 return [q['statement'],p['prompt'],p['steps'][0]['prompt'],*p['choices'],*p['distractors']]
def tag(q):return [a[8:] for a in q['tags'] if a.startswith('ability:')]
if __name__=='__main__':
 for l in range(int(sys.argv[1]),int(sys.argv[2])+1):
  e=exam(l)
  s=BS((root/base(l)/'summary.html').read_text(),'html.parser')
  print(l,clean(''.join(map(str,s.select('.goal p,.points li')))))
  for i,(q,q0) in enumerate(zip(qs(e),qs(exam(l,'origin/main'))),1):
   p=q['parts'][0];pp=q0['parts'][0];a,b,h,*opts=map(clean,parts(q))
   print(f'{l}.{i}',','.join(tag(q)),a,b,' H',h)
   print(' | '.join(('*' if v else '')+c+' '+d for v,c,d in zip(p['matrix'],opts[:4],opts[4:])))
   if p['choices']!=pp['choices'] or p['matrix']!=pp['matrix']:print('旧',clean(q0['statement']),clean(pp['prompt']),pp['choices'],pp['matrix'])
