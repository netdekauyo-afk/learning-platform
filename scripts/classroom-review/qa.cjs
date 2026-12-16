const {launch,page,assert,job,viewport,save}=require('./peek.cjs')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
;(async()=>{
 const b=await launch()
 try{
  const p=await page(b,job.widths[0]),errs=[]
  p.on('pageerror',e=>errs.push(e.message))
  await p.goto(pathToFileURL(resolve('preview.html')).href)
  await p.locator('#overview > summary').click()
  await p.locator('#scope').waitFor({state:'visible'})
  const meta=await p.evaluate(()=>({ids,run:M.run,widths,images:M.photos,loaded:Object.keys(P).length,
    counts:M.counts,title:document.title,scope:$('scope').innerText}))
  assert.deepEqual(meta.ids,job.ids)
  assert.deepEqual(meta.widths,job.widths)
  assert.equal(meta.run,job.run)
  assert.equal(meta.counts.C,job.choices)
  const held=await p.evaluate(()=>ids.filter(k=>D[k].issues.length).length)
  assert.equal(meta.counts.pending||0,held)
  assert(meta.scope.includes('保留　'+held+'問'))
  if(held)assert((await p.locator('#mode').innerText()).includes('保留 '+held+'問'))
  assert(meta.images>0 && meta.images===meta.loaded)
  const broken=await p.evaluate(async()=>{
    const bad=[],items=Object.entries(P)
    for(let n=0;n<items.length;n+=6)await Promise.all(items.slice(n,n+6).map(async([key,val])=>{
      const img=new Image();img.src=val
      try{
        await img.decode()
        const width=Number(key.match(/^[a-z]+(\d+)\//)?.[1])
        if(!widths.includes(width)||!img.naturalHeight||!img.naturalWidth||
           (!key.endsWith('.png')&&img.naturalWidth!==width))bad.push([key,img.naturalWidth])
      }catch(e){bad.push(key)}
    }))
    return bad
  })
  assert.deepEqual(broken,[])
  for(const w of job.widths){
    await p.setViewportSize(viewport(w))
    const problems=await p.evaluate(()=>{
      const bad=[]
      sz=0;phase='pre'
      for(const k of ids){
        id=k;show()
        for(const dec of document.querySelectorAll('details'))dec.open=true
        const ex=document.documentElement.scrollWidth-innerWidth
        if(ex||$('lessons').querySelector('[aria-pressed=true]')?.innerText!==String(D[k].l)||!$('item').innerText.includes(id)||$('item').querySelectorAll('.review').length!==D[k].size||
           $('evidence').querySelectorAll('table').length!==2*widths.length||
           $('images').querySelectorAll('img').length!==widths.length||
           document.body.innerText.includes('undefined')||document.body.innerText.includes('Invalid Date')||
           $('item').querySelectorAll('.issues li').length!==D[k].issues.length||
           (D[k].issues.length&&!$('item').innerText.includes('保留'))||
           $('item').querySelectorAll('.chip').length!==D[k].pairs.length||
           (!D[k].independent&&!$('item').innerText.includes('独立検算は未検証')))bad.push([k,ex,$("lessons").innerText,document.body.innerText.split("\n").filter(t=>/undefined|Invalid Date/.test(t))])
      }
      return bad
    })
    assert.deepEqual(problems,[],'HTML表示異常 '+JSON.stringify(problems))
    await p.evaluate(()=>{document.querySelectorAll('details').forEach(e=>e.open=false);go(ids[0])})
    await p.screenshot({path:'report-'+w+'.jpg',type:'jpeg',quality:88})
    const boundary=job.ids.findIndex((k,i)=>i && k.split('-M')[0]!==job.ids[i-1].split('-M')[0])
    const start=boundary>0?boundary-1:0
    await p.evaluate(k=>go(k),job.ids[start])
    if(job.ids.length>1){
      await p.locator('#next').click()
      assert.equal(await p.locator('#item code').first().innerText(),job.ids[start+1])
    }else assert(await p.locator('#next').isDisabled())
    await p.locator('#phases button').last().click()
    await p.locator('#sizes').getByText(w+'px',{exact:true}).click()
    const thumb=p.locator('#images img').first()
    await thumb.click()
    assert(await p.locator('dialog').isVisible())
    assert.equal(await p.locator('#zimg').evaluate(async e=>{await e.decode();return e.naturalWidth}),w)
    await p.keyboard.press('Escape')
    console.log('HTML QA',w,job.ids.length,'問',meta.images,'画像')
  }
  assert.deepEqual(errs,[])
  save('qa.json',{ids:job.ids,widths:job.widths,images:meta.images,errors:errs})
 }finally{await b.close()}
})()
