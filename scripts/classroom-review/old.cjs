const {launch,page,qurl,base,slug,url,fs,assert}=require('./peek.cjs');
const w=+process.argv[2], ver=require.main===module?(process.argv[3]||'main'):'main', D=require('./'+ver+'.json'),out=ver+w;
const state=p=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('classroom')).map(([k,s])=>[k,k==='classroom-study-home-grade'?s:JSON.parse(s)])))
const history=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('classroom:practice-history:v1:'+location.pathname)||'[]'))
const wait=p=>p.locator('.classroom-question-card:visible .radiogroup label:visible').first().waitFor()
const tab=async(p,i)=>{await p.locator('[role=tab]').nth(i).click();await p.locator('#question-type-tab-'+(i+1)+'[aria-selected=true]').waitFor();await wait(p)}
const mark=p=>p.locator('[role=tab] .question-type-mark').evaluateAll(es=>es.map(e=>e.classList.contains('is-recognized')))
const pick=async(p,k)=>{await p.locator('label:visible:has(input.choice[value="'+k+'"])').click();await p.locator('.check-answers:visible').click()}
const next=async(p,n)=>p.waitForFunction(n=>JSON.parse(localStorage.getItem('classroom:practice-history:v1:'+location.pathname)||'[]').length===n,n,{polling:15,timeout:2500})
const historyKey=l=>'classroom:practice-history:v1:'+new URL(qurl(l)).pathname
const passKey=l=>'classroom:lesson-pass:v1:'+new URL(qurl(l)).pathname.replace('/questions.html','')
const clock='2026-12-10T00:01:00.000Z'
module.exports={state,history,wait,tab,mark,pick,next,historyKey,passKey,clock}
if(require.main===module)(async()=>{let b=await launch(),p=await page(b,w);
try{
await p.clock.setFixedTime(new Date('2026-12-10T00:00:00Z'));
let l
await p.route('**/*.exam',route=>{let n=+route.request().url().match(/em2-l(\d+).exam/)?.[1];return D[n]?route.fulfill({status:200,contentType:'text/plain',body:D[n].raw}):route.continue()})
for(l=21;l<=40;l++){
 if(fs.existsSync(out+'/'+l+'.json'))continue;
 if(p.url()!='about:blank')await p.evaluate(()=>sessionStorage.clear());await p.goto(qurl(l));await wait(p)
 let records=[],data=D[l].qs
 await p.clock.setFixedTime(new Date(clock))
 for(let i=0;i<data.length;i++){
   if(i)await tab(p,i)
   let q=data[i]
   for(let j of (ver!='onlycorrect'?[0,1,2,3].sort((a,b)=>q.matrix[a]-q.matrix[b]):[q.matrix.indexOf(1)])){
    if((await p.locator('input.choice[value="'+j+'"]:visible').count())&&await p.locator('input.choice[value="'+j+'"]:visible').isDisabled())console.log('disabled',l,i,j)
    await pick(p,j);await next(p,records.length+1)
    let r=(await history(p)).at(-1);assert.equal(r.choiceIndex,j);assert.equal(r.answer.trim(),q.choices[j]);assert.equal(r.questionId,q.customName);assert.equal(r.kind,q.matrix[j]?'correct':'wrong');records.push(r)
   }
 }
 if(ver!='onlycorrect'){
 await p.clock.setFixedTime(new Date('2026-12-11T00:02:00Z'))
 if(p.url()!='about:blank')await p.evaluate(()=>sessionStorage.clear());await p.goto(qurl(l));await wait(p)
 for(let i=0;i<data.length;i++){
   if(i)await tab(p,i)
   let q=data[i];await pick(p,q.matrix.indexOf(1));await next(p,data.length*4+i+1)
 }
 }
 await p.waitForTimeout(100)
 let s=await state(p),m=await mark(p);console.log(l,m,s[passKey(l)]?.firstPassedAt,s[historyKey(l)]?.length);assert(m.every(Boolean));assert.equal(!!s[passKey(l)]?.firstPassedAt,data.length===3)
 fs.writeFileSync(out+'/'+l+'.json',JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k])=>k===passKey(l)||k===historyKey(l)||k.includes('rule-start')))))
 await p.evaluate(()=>localStorage.clear())
 await p.clock.setFixedTime(new Date('2026-12-10T00:00:00Z'))
}
} catch(e){console.error(e,await history(p).catch(()=>[]));process.exitCode=1}finally{await b.close()}})()
