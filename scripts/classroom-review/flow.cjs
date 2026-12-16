const {launch,page,qurl,base,slug,assert,load,save,job,w,output,inScope,epoch}=require('./peek.cjs')
const {state,wait,tab,mark,pick,next,passKey}=require('./old.cjs')
const D=load('ready.json'),out=output('flow')
const shot=async(p,n)=>p.screenshot({path:out+'/'+n+'.jpg',type:'jpeg',quality:84,fullPage:true,animations:'disabled'})
const {gradeKey,subject}=job, key=gradeKey+':'+subject
async function home(p,l,target,when){
 await p.getByText('別の科目を見る',{exact:true}).filter({visible:true}).first().click()
 await p.locator('a[data-subject="'+subject+'"]:visible').click()
 if(!target){
   await p.waitForFunction(key=>JSON.parse(localStorage['classroom-study-home-settings']).studyProgressV1?.[key]?.completed===true,key)
   const settings=(await state(p))['classroom-study-home-settings']
   assert.equal(settings.lessons[key],slug(l))
   assert.equal(settings.studyProgressV1[key].pending,null)
   await shot(p,l+when)
   return {completed:true,id:slug(l)}
 }
 await p.locator('#today-primary[data-kind=questions]:visible').waitFor()
 const txt=await p.locator('#today-lesson').innerText()
 const id=(await state(p))['classroom-study-home-settings'].lessons[key]
 assert.equal(id,target.id);assert(txt.startsWith('第'+target.number+'時限'),txt)
 await shot(p,l+when)
 await p.locator('#today-primary').click()
 await wait(p);assert.equal(new URL(p.url()).pathname,'/'+target.page)
 assert.equal(await p.locator('#numbas-host').getAttribute('data-history-question-id'),target.id+'-M1')
 return {txt,id,opened:new URL(p.url()).pathname}
}
;(async()=>{let b=await launch(),p=await page(b,w),l=0,errors=[]
p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
try {
 await p.clock.setFixedTime(new Date(epoch))
 await p.goto(base+'study-home/')
 await p.locator('[data-initial-grade="'+gradeKey+'"]').click()
 for(l of job.lessons){
  if(!p.url().includes('study-home'))await p.goto(base+'study-home/')
  await p.evaluate(({grade,subject,id})=>{
    sessionStorage.clear();localStorage.clear();localStorage['classroom-study-home-grade']=grade
    if(!window.ClassroomStudyProgress.chooseLesson(grade,subject,id,'questions'))throw Error('choice')
  },{grade:gradeKey,subject,id:slug(l)})
  await p.goto(qurl(l));await wait(p)
  let qs=D[l].qs,n=qs.length,res={n}
  for(let i=0;i<n-1;i++){
   if(i)await tab(p,i);await pick(p,qs[i].matrix.indexOf(1));await next(p,i+1)
  }
  let partial=qs.map((q,i)=>i!==n-1);res.partial=await mark(p);assert.deepEqual(res.partial,partial);assert(!(await state(p))[passKey(l)])
  res.same=await home(p,l,job.rows[l],'resume');assert.deepEqual(await mark(p),partial)
  await tab(p,n-1);await pick(p,qs[n-1].matrix.indexOf(1));await next(p,n)
  await p.waitForTimeout(480)
  let st=await state(p);res.held=await p.locator('#numbas-host').getAttribute('data-history-question-id')
  assert.equal(res.held,qs[n-1].customName)
  assert.equal(await p.locator('.classroom-result-heading:visible').innerText().then(s=>s.replace(/\s/g,'')),'◯正解')
  assert.equal(new URL(p.url()).pathname,new URL(qurl(l)).pathname);res.marks=await mark(p);assert.deepEqual(res.marks,qs.map(()=>true))
  res.pass=st[passKey(l)]||null;assert.equal(!!res.pass?.firstPassedAt,inScope(n))
  res.status=await p.evaluate(async ({ids,id})=>{const {readLessonPass}=await import('/assets/numbas/lesson-pass.js');return readLessonPass({lessonId:id,pathname:location.pathname,slots:ids.map(questionId=>({level:'basic',questionId}))})},{ids:qs.map(q=>q.customName),id:slug(l)})
  assert.equal(res.status.status,inScope(n)?'ok':'out-of-scope');assert.equal(res.status.currentlyPassed,inScope(n)?true:null)
  await shot(p,l+'held')
  res.next=await home(p,l,job.rows[l].next,'next')
  if(!res.next.completed)await shot(p,l+'open')
  assert.deepEqual(errors,[])
  res.errors=errors;save(out+'/'+l+'.json',res);console.log('flow',w,slug(l),res.status.status,res.next.id)
 }
}catch(e){console.error('STOP',l,p.url(),e);await shot(p,'stop').catch(()=>{});process.exitCode=1}finally{await b.close()}})()
