import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']})
const errors=[]
const out=process.env.OUT||'qa/test'
await mkdir(out,{recursive:true})
try{
const page=await browser.newPage({viewport:{width:Number(process.env.W||1024),height:Number(process.env.H||640)},deviceScaleFactor:1})
page.on('console',m=>{if(!m.text().includes('ReadPixels')&&m.type()!=='info'){console.log(m.text().slice(0,1450));if(m.type()==='error')errors.push(m.text())}})
page.on('pageerror',e=>{errors.push(String(e));console.log('error',String(e),e.stack)})
await page.addInitScript(()=>{
 const native=requestAnimationFrame
 let single=null,clock=0
 window.requestAnimationFrame=(fn)=>{
   if(fn.name==='animate'&&window.hold){single=fn;return -1}
   return native(fn)
 }
 window.hold=false
 window.next=async(dt=35)=>{
   let n=0
   while(!single&&n++<800)await new Promise(resolve=>setTimeout(resolve,10))
   if(!single)throw Error('no queued frame')
   const frame=single;single=null
   if(!clock)clock=performance.now()
   frame(clock+=dt)
 }
})
await page.goto(process.env.URL||'http://127.0.0.1:3000/?inspect',{timeout:60000})
await page.waitForSelector('#loading',{state:'hidden',timeout:55000})
await page.addStyleTag({content:"#fade{display:none!important}"})
await page.evaluate(()=>{window.hold=true;sim.state.settings.quality=2;sim.resize();sim.state.hintTime=sim.time;sim.state.save()})
await page.evaluate(()=>next())
for(let str of process.argv.slice(2)){
 const [name,expr]=str.split(';::')
 if(expr)await page.evaluate(expr)
 else if(name==='helm')await page.keyboard.press('g')
 else if(name==='exit')await page.keyboard.press('f')
 else if(name==='view')await page.keyboard.press('v')
 else if(name!=='start')await page.evaluate(id=>sim.action('deck')||sim.action('go',id),name)
 await page.waitForTimeout(250)
 await page.evaluate(()=>next(36))
 await page.waitForTimeout(490)
 await page.evaluate(()=>next(40))
 console.log(name,await page.evaluate(()=>[sim.state.mode,sim.state.room,sim.deck.pos.toArray().map(n=>+n.toFixed(3)),sim.renderer.info.render,Math.round(performance.now())]))
 await page.screenshot({path:out+'/'+name+'.jpg',quality:94,timeout:50000})
}
}finally{await browser.close()}
if(errors.length)process.exitCode=1
