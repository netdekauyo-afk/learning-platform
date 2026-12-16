const {chromium}=require('playwright');
const fs=require('fs'), assert=require('node:assert/strict');
const launch=()=>chromium.launch({executablePath:__dirname+'/runtime/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']})
const base='http://127.0.0.1:8237/',url=base+'elementary/grade-2/math/'
const slug=l=>'em2-l'+('00'+l).slice(-3), qurl=l=>url+'lessons/'+slug(l)+'/questions.html'
const page=async(b,w)=>{let p=await b.newPage({viewport:{width:w,height:w>400?920:844},locale:'ja-JP',timezoneId:'Asia/Tokyo'});p.setDefaultTimeout(12000);p.on('pageerror',e=>console.log('ERR',e.message));return p}
const view=async(p)=>{console.log(await p.locator("body").innerText().then(s=>s.slice(0,550)));console.log(await p.evaluate(()=>{let r=document.querySelector('numbas-exam')?.shadowRoot;if(!r)return '';return [...r.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().height && (/statement|lesson|prompt|card|feedback|question|steps|result|retry|history|answer|choice|classroom/.test(e.className)||/^(LABEL|BUTTON|SUMMARY)$/.test(e.tagName))).map(e=>e.tagName+'.'+e.className+' '+e.innerText?.slice(0,32).replaceAll('\n',' ')).slice(-45).join('\n')}));console.log(await p.evaluate(()=>JSON.stringify(localStorage).slice(0,1250)))}
module.exports={fs,assert,launch,base,url,slug,qurl,page,view};
if(require.main===module)(async()=>{let b=await launch();try{let p=await page(b,390);await p.goto(qurl(3));await p.waitForTimeout(750);await view(p);await p.locator('.radiogroup label:visible').filter({has:p.locator('[value="0"]')}).first().click();await p.getByText('答え合わせ',{exact:true}).filter({visible:true}).first().click();await p.waitForTimeout(200);await view(p)}finally{await b.close()}})()
