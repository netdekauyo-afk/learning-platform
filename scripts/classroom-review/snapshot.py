from data import *
for name,rev in [('main','origin/main'),('ready',None)]:
 o={}
 for l in range(21,41):
  x=raw(l,rev).decode(); a=exam(l,rev)
  o[l]={'raw':x,'qs':[{**q['parts'][0],'state':q['statement'],'hint':q['parts'][0]['steps'][0]['prompt'],'tag':tag(q),'advice':q['advice']} for q in qs(a)]}
 Path(name+'.json').write_text(json.dumps(o,ensure_ascii=False))
