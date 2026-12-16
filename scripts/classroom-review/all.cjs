const {launch,page,qurl,slug,assert,job,w,load,save,output,feedbackPhase}=require('./peek.cjs')
const {history,wait,tab,next}=require('./old.cjs')
const D=load('ready.json'),out=output('ui')
const shot=async(p,n)=>p.screenshot({path:out+'/'+n+'.jpg',type:'jpeg',quality:85,fullPage:true,animations:'disabled'})
async function inspect(p,q,k=-1){
 return await p.locator('article.question:visible').first().evaluate((r,{q,k,captionColor})=>{
 const clear=s=>s.replace(/[\s\u200b]/g,''), err=[], fields={}, dim=[]
 const select=(e,sel)=>Array.from(e.querySelectorAll(sel))
 const children=e=>[...e.children].map(a=>a.localName+':'+[...a.attributes].filter(z=>!['xmlns','style','class','id'].includes(z.name)).map(z=>[z.name,z.value].join('=')).sort().join(',')+'['+children(a)+']').join('/')
 const math=e=>select(e,'math').map(a=>[children(a),a.textContent,[...a.querySelectorAll('mn,mo,mi,mtext')].map(z=>z.textContent)])
 const sig=e=>select(e,'svg,table').map(a=>[a.localName,children(a),a.textContent.replace(/\s/g,'')])
 function check(name,el,str){
   if(!el){err.push([name,'missing']);return}
   let src=document.createElement('div');src.innerHTML=str
   let cp=el.cloneNode(true);cp.querySelectorAll('.classroom-result-heading, input, .sr-only').forEach(x=>x.remove())
   if(name==='statement'){
     for(const nav of select(el,'button[data-classroom-menu]'))if(nav.getClientRects().length)err.push([name,'menu visible'])
     select(cp,'button[data-classroom-menu]').forEach(x=>x.remove())
   }
   const pairs=[['text',clear(cp.textContent),clear(src.textContent)],['math',math(cp),math(src)],['fig',sig(cp),sig(src)]]
   for(const [what,a,b] of pairs)if(JSON.stringify(a)!==JSON.stringify(b))err.push([name,what,JSON.stringify(a).slice(0,420),JSON.stringify(b).slice(0,420)])
   if(!el.getClientRects().length)err.push([name,'hidden'])
   for(let x of select(el,'math,svg,table,mn,mi,mtext,mo')){let b=x.getBoundingClientRect();if(b.width<1||b.height<1||x.localName==='math'&&x.namespaceURI!=='http://www.w3.org/1998/Math/MathML')err.push([name,'bad node',x.outerHTML.slice(0,120)])}
   fields[name]={text:cp.textContent.trim(),markup:cp.innerHTML,math:math(cp).length,svg:select(cp,'svg').length,tables:select(cp,'table').length}
 }
 let labels=select(r,'.radiogroup label').filter(e=>e.checkVisibility({visibilityProperty:true})&&e.getBoundingClientRect().height),result=r.querySelector('[data-classroom-result]'),card=select(r,'.classroom-question-card').find(e=>e.getBoundingClientRect().height)
 if(k<0){
 const statement=r.querySelector('.statement')
 if(q.state.trim())check('statement',statement,q.state)
 else if(statement?.textContent.trim()||statement?.querySelector('math,svg,table,img'))err.push(['statement','unexpected'])
 check('prompt',card.querySelector(':scope > .prompt'),q.prompt)
 if(q.hint)check('hint',card.querySelector('.lesson-hint .prompt'),q.hint)
 else if(card.querySelector('.lesson-hint .prompt')?.textContent.trim())err.push(['hint','unexpected'])
 labels.forEach(x=>{let j=x.querySelector('input').value;check('c'+j,x,q.choices[j])})
 }else check('feed',result,q.feedback[k])
 for(const e of select(r,'.statement svg text[fill]')){
   const fill=e.getAttribute('fill')
   if(!CSS.supports('color',fill))continue
   const sample=document.createElement('span')
   sample.style.setProperty('color',fill,'important')
   document.body.append(sample)
   const expected=getComputedStyle(sample).color
   sample.remove()
   if(getComputedStyle(e).fill!==expected)err.push(['svg fill',getComputedStyle(e).fill,expected])
 }
 for(const e of select(r,'.statement caption')){
   if(getComputedStyle(e).color!==captionColor)err.push(['caption',getComputedStyle(e).color,captionColor])
 }
 let overflow=Math.max(0,document.documentElement.scrollWidth-innerWidth),frame=0
 for(let x of [...labels,card,...select(r,'.statement,.lesson-hint .prompt,[data-classroom-result],table,svg,math,.classroom-question-card > .prompt')]){
  if(!x.checkVisibility({visibilityProperty:true}))continue
  let b=x.getBoundingClientRect(),v=Math.max(0,b.right-innerWidth,-b.left,x.clientWidth?x.scrollWidth-x.clientWidth:0)
  if(v>1)dim.push([x.localName,x.className?.baseVal||String(x.className),v,x.textContent.slice(0,45)])
  overflow=Math.max(overflow,v)
  if(x.tagName==='LABEL'){
    let rect=x.closest('li').getBoundingClientRect(),rng=document.createRange();rng.selectNodeContents(x.querySelector('span')||x)
    for(let a of rng.getClientRects())frame=Math.max(frame,rect.left-a.left,a.right-rect.right,rect.top-a.top,a.bottom-rect.bottom)
  }
 }
 if(overflow>1||frame>1)err.push(['overflow',overflow,frame,dim])
 return {fields,err,overflow,frame,heading:result?.querySelector('strong')?.textContent,rows:labels.map(x=>({i:+x.querySelector('input').value,disabled:x.querySelector('input').disabled,expected:x.closest('li').classList.contains('classroom-expected'),cross:x.closest('li').classList.contains('classroom-choice-mistake')})),leak:select(r,'.correct.answer, .correct-answer,.reveal-answer, .classroom-arrow, .classroom-countdown').filter(x=>x.checkVisibility({visibilityProperty:true})&&x.getBoundingClientRect().height&&x.getBoundingClientRect().width&&x.innerText.trim()).map(x=>x.innerText.slice(0,90)),width:innerWidth}
 },{q,k,captionColor:job.captionColor})
}
;(async()=>{let b=await launch(),p=await page(b,w),errors=[],id='';p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
try{for(const l of job.lessons){
 const dest=out+'/'+l+'.json'
 let src=p.waitForResponse(r=>new URL(r.url()).pathname==='/'+job.rows[l].file);await p.goto(qurl(l));await wait(p);assert.equal(await (await src).text(),D[l].raw);
 const qs=D[l].qs,L=[]
 assert.equal(await p.locator('.question-type-tabs [role=tab]').count(),qs.length)
 let prior=0
 for(let i=0;i<qs.length;i++){
   const size=qs[i].choices.length
   const q=qs[i];id=q.customName;await tab(p,(i+1)%qs.length);await tab(p,i)
   const hint=p.locator('.lesson-hint button:visible'),body=p.locator('.lesson-hint .prompt:visible')
   if(q.hint){
     if(!await body.count()){
       assert.equal(await hint.count(),1,id+' hint control')
       await hint.click();await body.first().waitFor()
     }
     assert.equal(await body.count(),1,id+' hint')
   }else{
     assert.equal(await p.locator('.lesson-hint:visible').count(),0,id+' unexpected hint')
     assert.equal(await body.count(),0)
   }
   assert.equal(await hint.count(),0,id+' unexpected hint control')
   assert.equal((await history(p)).length,prior)
   let read=await inspect(p,q);let rec={id,read,hintShown:!!await body.count(),res:[]};assert.equal(read.width,w);assert.equal(read.rows.length,size)
   let order=read.rows.map(x=>x.i);assert.equal(new Set(order).size,size)
   assert.deepEqual(read.err,[],id+' DOM '+JSON.stringify(read.err))
   await shot(p,id+'-pre');let missed=[]
   for(let k of order.slice().sort((a,b)=>q.matrix[a]-q.matrix[b])){
    let cnt=prior+rec.res.length,good=q.matrix[k]===1,sel=p.locator('label:visible:has(input.choice[value="'+k+'"])')
    assert.equal(await sel.locator('input').isEnabled(),true)
    await sel.click();await p.waitForTimeout(55)
    let pre=(await history(p)).length;assert.equal(pre,cnt);assert.equal(await p.locator('li.classroom-expected:visible').count(),0)
    if(!missed.length)assert.equal(await p.locator('.classroom-result-heading:visible').count(),0)
    await p.locator('.check-answers:visible').click();await next(p,cnt+1)
    await p.locator('[data-classroom-result]:visible .classroom-result-heading').waitFor()
    let t=await inspect(p,q,k);assert.deepEqual(t.err,[],id+' feedback '+k+' '+JSON.stringify(t.err))
    const r=(await history(p)).at(-1);assert.equal(r.choiceIndex,k);assert.equal(r.questionId,id);assert.equal(r.kind,good?'correct':'wrong');assert.equal(r.maximum,1);assert.equal(r.score,q.matrix[k]);assert.equal(r.role,'main');assert.equal(r.lessonId,slug(l))
    assert.equal(r.answer,read.fields['c'+k].text)
    assert.deepEqual(t.rows.map(o=>o.i),order);assert.deepEqual(t.leak,[])
    if(!good)missed.push(k)
    assert.equal(t.heading,good?'◯正解':'☓不正解')
    assert.deepEqual(t.rows.filter(x=>x.expected).map(x=>x.i),good?[k]:[])
    assert.deepEqual(t.rows.filter(x=>x.cross).map(x=>x.i),missed)
    assert(t.rows.every(x=>!x.cross||x.disabled))
    if(!good){assert(t.rows.filter(x=>!x.cross).every(x=>!x.disabled));assert(!t.fields.feed.text.includes('答え：'))}
    await shot(p,id+'-'+feedbackPhase(rec.res.length,good))
    rec.res.push({k,pre,r,t})
   }
   let d=p.locator('.practice-history:visible').first();if(!await d.evaluate(e=>e.open))await d.locator('summary').click()
   let items=await d.locator('li').evaluateAll(es=>es.map(e=>({text:e.textContent,markup:e.innerHTML,math:e.querySelectorAll('math').length,over:e.scrollWidth-e.clientWidth})))
   assert.equal(items.length,size);prior+=size
   rec.res.slice().reverse().forEach(({k,r},z)=>{let item=items[z];assert(item.text.includes('（'+r.answer+'）'));assert.equal(item.math,read.fields['c'+k].math);assert.equal(item.over,0);assert(item.text.startsWith(r.kind==='correct'?'○ 正解':'✕ 誤答'))})
   rec.items=items;L.push(rec)
 }
 assert.equal((await history(p)).length,prior)
 let records=await history(p);await p.reload();await wait(p);assert.deepEqual(await history(p),records)
 for(let j=0;j<qs.length;j++){
  await tab(p,j);assert.equal(await p.locator("#numbas-host").getAttribute("data-history-question-id"),qs[j].customName)
  let el=p.locator('.practice-history:visible').first();if(!await el.evaluate(e=>e.open))await el.locator('summary').click()
  assert.deepEqual(await el.locator('li').allTextContents(),L[j].items.map(t=>t.text))
 }
 assert.deepEqual(errors,[]);assert.equal(L.length,qs.length);save(dest,{L,errors,reloaded:true,version:b.version()});console.log('done',w,l,errors)
}}catch(e){console.error('STOP',id,String(e.stack).slice(0,1100));await shot(p,'stop');process.exitCode=1}finally{await b.close()}})()
