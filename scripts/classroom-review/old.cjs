const {launch,page,qurl,slug,assert,job,w,load,save,output,inScope,epoch,day}=require('./peek.cjs')
const state=p=>p.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.startsWith('classroom')).map(([k,s])=>[k,k==='classroom-study-home-grade'?s:JSON.parse(s)])))
const history=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('classroom:practice-history:v1:'+location.pathname)||'[]'))
const wait=p=>p.locator('.classroom-question-card:visible .radiogroup label:visible').first().waitFor()
const tab=async(p,i)=>{await p.locator('[role=tab]').nth(i).click();await p.locator('#question-type-tab-'+(i+1)+'[aria-selected=true]').waitFor();await wait(p)}
const mark=p=>p.locator('[role=tab] .question-type-mark').evaluateAll(es=>es.map(e=>e.classList.contains('is-recognized')))
const pick=async(p,k)=>{await p.locator('label:visible:has(input.choice[value="'+k+'"])').click();await p.locator('.check-answers:visible').click()}
const next=async(p,n)=>p.waitForFunction(n=>JSON.parse(localStorage.getItem('classroom:practice-history:v1:'+location.pathname)||'[]').length===n,n,{polling:15,timeout:2500})
const historyKey=l=>'classroom:practice-history:v1:'+new URL(qurl(l)).pathname
const passKey=l=>'classroom:lesson-pass:v1:'+new URL(qurl(l)).pathname.replace('/questions.html','')
module.exports={state,history,wait,tab,mark,pick,next,historyKey,passKey}
if(require.main===module)(async()=>{
 const out=output('main'),D=load('main.json')
 const b=await launch(),p=await page(b,w),errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
 const paths=new Map(job.lessons.map(l=>['/'+job.rows[l].file,l]))
 const served=new Set(), clock=epoch-(day+120)*1000
 try {
  await p.route(u=>paths.has(u.pathname),route=>{
    const l=paths.get(new URL(route.request().url()).pathname)
    served.add(l)
    return route.fulfill({status:200,contentType:'text/plain; charset=utf-8',body:D[l].raw})
  })
  for(const l of job.lessons){
    await p.clock.setFixedTime(new Date(clock-1000))
    if(p.url()!='about:blank')await p.evaluate(()=>sessionStorage.clear())
    await p.goto(qurl(l));await wait(p)
    assert(served.has(l),'旧教材への差し替え失敗 '+slug(l))
    const data=D[l].qs
    let count=0
    await p.clock.setFixedTime(new Date(clock))
    for(let i=0;i<data.length;i++){
      if(i)await tab(p,i)
      const q=data[i]
      for(const j of q.choices.map((_,j)=>j).sort((a,b)=>q.matrix[a]-q.matrix[b])){
        const expected=await p.locator('label:visible:has(input.choice[value="'+j+'"])').evaluate((label,source)=>{
          const src=document.createElement('div'),el=label.cloneNode(true)
          src.innerHTML=source
          el.querySelectorAll('input,.sr-only').forEach(node=>node.remove())
          const math=root=>[...root.querySelectorAll('math,math *')].map(node=>[node.localName,node.textContent])
          // Only allow the line break Numbas adds between adjacent blocks.
          const plain=src.textContent.trim(),live=el.textContent.trim()
          for(const block of src.querySelectorAll('div,p')){
            if(block.previousSibling?.matches?.('div,p'))block.before('\n')
          }
          if((plain!==live&&src.textContent.trim()!==live)||JSON.stringify(math(src))!==JSON.stringify(math(el))){
            throw Error('旧教材の選択肢DOM不一致')
          }
          return live
        },q.choices[j])
        await pick(p,j);await next(p,++count)
        const r=(await history(p)).at(-1)
        assert.equal(r.choiceIndex,j);assert.equal(r.answer.trim(),expected)
        assert.equal(r.questionId,q.customName);assert.equal(r.kind,q.matrix[j]?'correct':'wrong')
      }
    }
    await p.clock.setFixedTime(new Date(epoch-1000))
    await p.evaluate(()=>sessionStorage.clear());await p.goto(qurl(l));await wait(p)
    for(let i=0;i<data.length;i++){
      if(i)await tab(p,i)
      await pick(p,data[i].matrix.indexOf(1));await next(p,++count)
    }
    await p.waitForTimeout(100)
    const s=await state(p),m=await mark(p)
    assert.deepEqual(errors,[]);assert.deepEqual(m,data.map(()=>true))
    assert.equal(!!s[passKey(l)]?.firstPassedAt,inScope(data.length))
    assert.equal(s[historyKey(l)].length,count)
    save(out+'/'+l+'.json',Object.fromEntries(Object.entries(s).filter(([k])=>k===passKey(l)||k===historyKey(l)||k.includes('rule-start'))))
    console.log('old',w,slug(l),count)
    await p.evaluate(()=>localStorage.clear())
  }
 }finally{await b.close()}
})()
