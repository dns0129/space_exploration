import {chromium} from 'playwright'
import {readFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage']})
try{
 const errors=[],html=await readFile('builds/Helios-Atlas.html','utf8')
 const ctx=await browser.newContext({offline:true,viewport:{width:1440,height:900}})
 const p=await ctx.newPage()
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,146))})
 await p.setContent(html)
 const snap=async name=>{
  if(!process.env.OUT)return
  await mkdir(process.env.OUT,{recursive:true})
  await p.screenshot({path:process.env.OUT+'/'+name+'.jpg',quality:93})
 }
 const check=async()=>{
   await p.evaluate(()=>document.querySelector('#hero').decode())
   const {width,height,doc,outer}=await p.locator('#hero').evaluate(i=>({width:i.naturalWidth,height:i.naturalHeight,doc:document.documentElement.scrollWidth,outer:innerWidth}))
   assert.ok(width>=1400&&height>=720);assert.ok(doc<=outer+1)
 }
 await snap('start')
 assert.equal(await p.locator('nav button').count(),14)
 for(const mode of ['film','live']){
   await p.locator('#'+mode).click()
   for(let i=0;i<14;i++){
     await p.locator('nav button').nth(i).click()
     await check()
   }
   await snap(mode)
 }
 await p.locator('#hero').click()
 await p.keyboard.press('ArrowLeft')
 await check()
 await p.keyboard.press('Escape')
 await p.locator('#solar').click()
 assert.equal(await p.locator('nav button').count(),10)
 for(const mode of ['film','live']){
   await p.locator('#'+mode).click()
   for(let i=0;i<10;i++){
      await p.locator('nav button').nth(i).click()
      await check()
      assert.ok((await p.locator('#keys').innerText()).startsWith(String((i+1)%10)))
      if(i===3||i===6)await snap('sol-'+i+'-'+mode)
   }
 }
 await p.keyboard.press('m')
 assert.equal(await p.locator('nav button').count(),14)
 await p.keyboard.press('m')
 assert.equal(await p.locator('h1').textContent(),'海王星')
 assert.equal(await p.locator('#live').getAttribute('aria-pressed'),'true')
 await p.locator('#credit').click()
 assert.ok(await p.locator('dialog').isVisible())
 await p.keyboard.press('Escape')
 for(const [width,height] of [[390,844],[844,390],[320,580],[1280,720]]){
   await p.setViewportSize({width,height})
   await p.keyboard.press('m')
   await p.keyboard.press('ArrowLeft')
   await p.keyboard.press('v');await check()
   const sizes=await p.evaluate(()=>['header','#hero','.info'].map(s=>{
     const {width,height,bottom}=document.querySelector(s).getBoundingClientRect()
     return [width,height,bottom,innerHeight]
   }))
   assert.ok(sizes.every(([w,h,b,v])=>w>0&&h>0&&b<=v+1)&&sizes[1][1]>=130,JSON.stringify(sizes))
   await snap('album'+width)
 }
 assert.deepEqual(errors,[])
 console.log('PASS two views × 24 pages, two chapters, four resized viewports, credits, enlargement, keyboard controls and offline images')
}finally{await browser.close()}
