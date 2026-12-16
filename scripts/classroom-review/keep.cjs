const {launch,page,qurl,base,slug,url,fs,assert}=require('./peek.cjs')
const {history,wait,tab,mark,pick,next,historyKey,passKey}=require('./old.cjs')
const w=+process.argv[2],D=require('./ready.json'),out='keep'+w
const shot=async(p,n)=>p.screenshot({path:out+'/'+n+'.jpg',type:'jpeg',quality:85,fullPage:true,animations:'disabled'})
const start=Date.parse('2026-12-12T00:10:00Z')
const set=(p,n)=>p.clock.setFixedTime(new Date(start+n*1000))
const marks=async(a,l,list,name,arr,i)=>{
 let row=a.locator('li[data-lesson-id="'+slug(l)+'"]'),txt=arr.map(b=>b?'○':'').join('.')
 await row.locator('.difficulty-progress-mark').first().waitFor({state:'attached'})
 await a.waitForFunction(([id,txt])=>[...document.querySelectorAll('li[data-lesson-id="'+id+'"] .difficulty-progress-mark')].map(e=>e.textContent).join('.')===txt,[slug(l),txt],{timeout:9000,polling:25})
 let x=await row.evaluate(r=>{let e=r.querySelector('.difficulty-progress');return {label:e.getAttribute('aria-label'),marks:[...e.children].map(c=>c.textContent),drawn:[...e.children].every(c=>!c.textContent||c.getBoundingClientRect().width>0&&c.checkVisibility({visibilityProperty:true}))}})
 assert(x.drawn);list[name]=x
 if((i<0||i===D[l].qs.length-1))await row.screenshot({path:out+'/'+l+'-'+name+'.png'})
}
const old=async(p,q,rs,ver,l,i)=>{
 if(i)await tab(p,i)
 let d=p.locator('.practice-history:visible').first()
 if(!await d.evaluate(e=>e.open))await d.locator('summary').click()
 let ui=await d.locator('li:visible').allTextContents()
 let rows=rs.filter(r=>r.questionId===q.customName).reverse()
 assert.equal(rows.length,5);assert.equal(ui.length,5)
 for(let j=0;j<5;j++){let r=rows[j];assert(ui[j].startsWith((r.kind==='correct'?'○ 正解':'✕ 誤答')+'（'+r.answer+'）'),ui[j]+' != '+r.answer)}
 assert.equal(new Set(rows.map(x=>x.choiceIndex)).size,4)
 await shot(p,ver+'-'+q.customName)
 let over=await d.evaluate(e=>Math.max(0,document.documentElement.scrollWidth-innerWidth,...[...e.querySelectorAll('li')].map(x=>x.scrollWidth-x.clientWidth)))
 if(over)console.log('legacy over',q.customName,over)
 return {id:q.customName,rows,ui,over}
}
;(async()=>{let b=await launch(),l=0,id='',p,a,errors=[]
try{for(let ver of ['main']){
 p=await (await b.newContext({viewport:{width:w,height:w===390?844:920},locale:'ja-JP',timezoneId:'Asia/Tokyo'})).newPage();p.setDefaultTimeout(12000)
 p.on('pageerror',e=>errors.push(e.message))
 await set(p,0)
 await p.goto(base+'assets/numbas/lesson-progress.js')
 const saved=Array.from({length:20},(_,i)=>require('./'+ver+w+'/'+(i+21)+'.json'))
 await p.evaluate(d=>{for(let [k,v] of Object.entries(d))localStorage.setItem(k,JSON.stringify(v))},Object.assign({},...saved))
 a=await p.context().newPage();a.setDefaultTimeout(12000);a.on('pageerror',e=>errors.push(e.message))
 let received=new Set(),common=new Set()
 a.on('response',r=>{let p=new URL(r.url()).pathname;if(!r.ok()&&r.status()!==304)errors.push([p,r.status()]);else if(p.endsWith('.exam'))received.add(p);else if(/\.(css|js)$/.test(p))common.add(p)})
 await a.goto(url)
 await a.waitForFunction(()=>document.querySelectorAll('li[data-main-question-set] .difficulty-progress').length===156,null,{timeout:40000})
 assert.equal(received.size,156)
 console.log('list ready',w,ver,received.size,common.size)
 for(l=(process.argv[3]==="last"?40:21);l<=40;l++){
  let dest=out+'/'+ver+l+'.json';if(fs.existsSync(dest)&&!process.argv[3])continue
  let qs=D[l].qs,n=qs.length,all=qs.map(()=>true),baseRows=saved[l-21][historyKey(l)],pass=saved[l-21][passKey(l)]||null
  await set(p,0);await p.goto(qurl(l));await wait(p)
  let rec={ver,l,pass,initial:await mark(p),old:[],time:[],list:{},received:received.size,common:[...common]}
  assert.deepEqual(rec.initial,all);await marks(a,l,rec.list,'initial',all,-1)
  for(let i=0;i<n;i++){
   let q=qs[i];id=q.customName
   rec.old.push(await old(p,q,baseRows,ver,l,i))
  }
  assert.deepEqual(await history(p),baseRows)
  const readPass=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'null'),passKey(l))
  assert.deepEqual(await readPass(),pass);assert.equal(!!pass?.firstPassedAt,n===3)
  if(ver==='main'){
    for(let i=0;i<n;i++){
      let q=qs[i];id=q.customName;const a1=q.matrix.indexOf(1),a0=q.matrix.indexOf(0),lost=qs.map((_,j)=>j!==i),st={},cnt=baseRows.length+3*i
      const seen=async(phase,arr,kind,time)=>{
       let h=await history(p),r=h.at(-1);assert.equal(r.questionId,id);assert.equal(r.kind,kind);assert.equal(Date.parse(r.at),start+time*1000)
       let tabs=await mark(p);assert.deepEqual(tabs,arr)
       await marks(a,l,st,phase,arr,i);st[phase].at=r.at;st[phase].answer=r.answer;st[phase].tabs=tabs
       assert.deepEqual(await readPass(),pass)
      }
      await tab(p,i);await set(p,0);await p.locator('.classroom-retry-button:visible').click()
      await pick(p,a0);await next(p,cnt+1);await seen('wrong',lost,'wrong',0)
      await set(p,86399);await pick(p,a1);await next(p,cnt+2);await seen('early',lost,'correct',86399)
      await set(p,86400);assert.equal(await p.evaluate(()=>Date.now()),start+86400000)
      await seen('boundary',lost,'correct',86399);st.boundary.clock=new Date(start+86400000).toISOString()
      await set(p,86401);await pick(p,a1);await next(p,cnt+3);await seen('renewed',all,'correct',86401)
      rec.time.push({id,st})
    }
    assert.deepEqual((await history(p)).slice(0,baseRows.length),baseRows)
    assert.deepEqual(await readPass(),pass)
    await p.reload();await wait(p);assert.deepEqual(await mark(p),all);assert.deepEqual(await readPass(),pass)
    assert.deepEqual((await history(p)).slice(0,baseRows.length),baseRows)
  }
  rec.finalPass=await readPass();rec.errors=errors;fs.writeFileSync(dest,JSON.stringify(rec));console.log('verified',w,ver,l,n,errors.length)
 }
 await a.reload();await a.waitForFunction(()=>document.querySelectorAll('li[data-main-question-set] .difficulty-progress').length===156,null,{timeout:40000})
 let reload={}
 for(l=21;l<=40;l++){reload[l]={};await marks(a,l,reload[l],'reload-'+ver,D[l].qs.map(()=>true),-1)}
 fs.writeFileSync(out+'/reload-'+ver+'.json',JSON.stringify({reload,errors}));await p.context().close()
}
}catch(e){console.error('STOP',l,id,String(e.stack).slice(0,700),JSON.stringify(errors).slice(0,250));await shot(p,'stop').catch(()=>{});if(a)console.log('list',await a.locator('.difficulty-progress').count());process.exitCode=1}finally{await b.close()}})()
