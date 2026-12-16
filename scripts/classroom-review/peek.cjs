const {chromium}=require('playwright')
const fs=require('node:fs'), assert=require('node:assert/strict')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const job=read('run.json')
assert(job.run && job.run===process.env.CLASSROOM_RUN,'snapshot.py から新規実行してください')
const w=Number(process.argv[2])
const base=job.base, url=new URL(job.course+'/',base).href
const slug=l=>job.rows[l].id, qurl=l=>new URL(job.rows[l].page,base).href
const load=file=>{
  const value=read(file)
  assert.equal(value.run,job.run,'別の実行の結果です: '+file)
  return value.data
}
const save=(file,data)=>fs.writeFileSync(file,JSON.stringify({run:job.run,data}),{flag:'wx'})
const output=kind=>{
  assert(job.widths.includes(w),'未指定の幅です')
  const dir=kind+w
  fs.mkdirSync(dir)
  return dir
}
const launch=()=>chromium.launch({executablePath:process.env.CHROMIUM||chromium.executablePath()})
const viewport=width=>({width,height:width>400?920:844})
const context=width=>({viewport:viewport(width),locale:'ja-JP',timezoneId:'Asia/Tokyo'})
const page=async(b,width)=>{
  const p=await b.newPage(context(width))
  p.setDefaultTimeout(12000)
  return p
}
// The lesson-pass module recognises a lesson only when it has three distinct main slots.
const inScope=count=>count===3
const day=24*60*60, epoch=Date.parse(job.started)
const feedbackPhase=(j,good)=>good?'ok':j===0?'ng':'ng'+(j+1)
const view=async(p)=>{console.log(await p.locator("body").innerText().then(s=>s.slice(0,550)));console.log(await p.evaluate(()=>{let r=document.querySelector('numbas-exam')?.shadowRoot;if(!r)return '';return [...r.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().height && (/statement|lesson|prompt|card|feedback|question|steps|result|retry|history|answer|choice|classroom/.test(e.className)||/^(LABEL|BUTTON|SUMMARY)$/.test(e.tagName))).map(e=>e.tagName+'.'+e.className+' '+e.innerText?.slice(0,32).replaceAll('\n',' ')).slice(-45).join('\n')}));console.log(await p.evaluate(()=>JSON.stringify(localStorage).slice(0,1250)))}
module.exports={job,load,save,w,output,fs,assert,launch,base,url,slug,qurl,page,view,viewport,context,inScope,day,epoch,feedbackPhase}
if(require.main===module)(async()=>{
  assert(job.widths.includes(w))
  const b=await launch()
  try {
    const p=await page(b,w)
    await p.goto(qurl(job.lessons[0]))
    const button=p.locator('.check-answers:visible').first()
    await p.locator('.radiogroup label:visible').first().waitFor()
    await view(p)
    await p.locator('.radiogroup label:visible').first().click()
    await button.click()
    await p.locator('.classroom-result-heading:visible').waitFor()
    await view(p)
  }finally{await b.close()}
})()
