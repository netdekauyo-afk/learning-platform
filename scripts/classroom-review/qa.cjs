const {launch,page,assert}=require('./peek.cjs'),{pathToFileURL}=require('url')
;(async()=>{let b=await launch();try{
let p=await page(b,1280),errs=[];p.on('pageerror',e=>{console.log('page',e.message);errs.push(e.message)})
await p.goto(pathToFileURL(__dirname+'/'+require('./rmeta.json').file).href)
console.log(await p.evaluate(()=>[document.title,document.querySelector('#item').innerText.slice(0,260),Object.keys(P).length]))
await p.screenshot({path:'report-view.jpg',type:'jpeg',quality:88})
let broken=await p.evaluate(async()=>{let res=[],items=Object.entries(P);for(let n=0;n<items.length;n+=6){await Promise.all(items.slice(n,n+6).map(async([key,val])=>{let img=new Image();img.src=val;try{await img.decode();let w=key.includes('1280')?1280:390;if(!key.endsWith('.png')&&img.naturalWidth!==w) res.push([key,img.naturalWidth])}catch(e){res.push(key)}}))}return res})
console.log('bad images',broken);assert.deepEqual(broken,[])
for(let w of [1280,390]){
 await p.setViewportSize({width:w,height:w==390?844:920})
 let u=await p.evaluate(()=>{let bad=[];for(let k of ids){
 id=k;show();for(let dec of document.querySelectorAll('details'))dec.open=true
 let ex=document.documentElement.scrollWidth-innerWidth
 if(ex||!$('item').innerText.includes(id)||$('item').querySelectorAll('.review').length!==4||$('evidence').querySelectorAll('table').length<4||$('images').querySelectorAll('img').length!=2||document.body.innerText.includes('undefined'))bad.push([k,ex,Array.from(document.querySelectorAll('body *')).filter(t=>t.getBoundingClientRect().right>innerWidth+1).slice(0,4).map(t=>[t.tagName,t.className])])
 } return bad})
 console.log('qa',w,u.length,JSON.stringify(u.slice(0,4)))
}
await p.evaluate(()=>{document.querySelectorAll('details').forEach(e=>e.open=false);go('em2-l039-M3')})
await p.screenshot({path:'report-mobile.jpg',type:'jpeg',quality:86})
await p.locator('#next').click()
assert.equal(await p.locator('#item code').first().innerText(),'em2-l040-M1')
await p.locator('#phases button').last().click();await p.locator('#sizes button').last().click()
await p.locator('#images img').first().click();assert(await p.locator('dialog').isVisible())
console.log('errors',errs.length,await p.locator('#zimg').evaluate(e=>[e.naturalWidth,e.naturalHeight]));assert.deepEqual(errs,[])
}finally{await b.close()}})()
