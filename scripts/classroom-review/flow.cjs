const {launch,page,qurl,base,slug,url,fs,assert}=require('./peek.cjs');
const {state,history,wait,tab,mark,pick,next,historyKey,passKey}=require('./old.cjs');
const w=+process.argv[2],D=require('./ready.json'),out='flow'+w
const shot=async(p,n)=>p.screenshot({path:out+'/'+n+'.jpg',type:'jpeg',quality:84,fullPage:true,animations:'disabled'})
async function home(p,n,when){
 await p.getByText('別の科目を見る',{exact:true}).filter({visible:true}).first().click()
 await p.locator('a[data-subject=math]:visible').click()
 await p.locator('#today-primary[data-kind=questions]:visible').waitFor()
 let txt=await p.locator('#today-lesson').innerText()
 let id=(await state(p))['classroom-study-home-settings'].lessons['e2:math']
 assert.equal(id,slug(n));assert(txt.startsWith('第'+n+'時限'))
 await shot(p,n+when)
 await p.locator('#today-primary').click()
 await wait(p);assert.equal(new URL(p.url()).pathname,new URL(qurl(n)).pathname)
 assert.equal(await p.locator('#numbas-host').getAttribute('data-history-question-id'),slug(n)+'-M1')
 return {txt,id,opened:new URL(p.url()).pathname}
}
;(async()=>{let b=await launch(),p=await page(b,w),l=0,errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
try{
 await p.clock.setFixedTime(new Date('2026-12-14T00:00:00Z'))
 await p.goto(base+'study-home/');await p.locator('[data-initial-grade=e2]').click()
 for(l=(process.argv[3]==="last"?40:21);l<=40;l++){
  const dest=out+'/'+l+'.json';if(fs.existsSync(dest)&&!process.argv[3])continue
  if(!p.url().includes('study-home'))await p.goto(base+'study-home/')
  await p.evaluate(id=>{sessionStorage.clear();localStorage.clear();localStorage['classroom-study-home-grade']='e2';if(!window.ClassroomStudyProgress.chooseLesson('e2','math',id,'questions'))throw Error('choice')},slug(l))
  await p.goto(qurl(l));await wait(p)
  let qs=D[l].qs,n=qs.length,res={n}
  for(let i=0;i<n-1;i++){
   if(i)await tab(p,i);await pick(p,qs[i].matrix.indexOf(1));await next(p,i+1)
  }
  let partial=qs.map((q,i)=>i!==n-1);res.partial=await mark(p);assert.deepEqual(res.partial,partial);assert(!(await state(p))[passKey(l)])
  res.same=await home(p,l,'resume');assert.deepEqual(await mark(p),partial)
  await tab(p,n-1);await pick(p,qs[n-1].matrix.indexOf(1));await next(p,n)
  await p.waitForTimeout(480)
  let st=await state(p);res.held=await p.locator('#numbas-host').getAttribute('data-history-question-id')
  assert.equal(res.held,qs[n-1].customName)
  assert.equal(await p.locator('.classroom-result-heading:visible').innerText().then(s=>s.replace(/\s/g,'')),'◯正解')
  assert.equal(new URL(p.url()).pathname,new URL(qurl(l)).pathname);res.marks=await mark(p);assert.deepEqual(res.marks,qs.map(()=>true))
  res.pass=st[passKey(l)]||null;assert.equal(!!res.pass?.firstPassedAt,n===3)
  res.status=await p.evaluate(async ({ids,id})=>{const {readLessonPass}=await import('/assets/numbas/lesson-pass.js');return readLessonPass({lessonId:id,pathname:location.pathname,slots:ids.map(questionId=>({level:'basic',questionId}))})},{ids:qs.map(q=>q.customName),id:slug(l)})
  assert.equal(res.status.status,n===3?'ok':'out-of-scope');assert.equal(res.status.currentlyPassed,n===3?true:null)
  await shot(p,l+'held')
  res.next=await home(p,l+1,'next')
  if(l===40)await shot(p,'41open')
  res.errors=errors;fs.writeFileSync(dest,JSON.stringify(res));console.log('flow',l,res.status.status,res.next.id,errors.length)
 }
}catch(e){console.error('STOP',l,p.url(),String(e.stack).slice(0,700),(await p.locator('body').innerText()).slice(-350));await shot(p,'stop');process.exitCode=1}finally{await b.close()}})()
