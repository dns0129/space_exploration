// Exercise the full navigation cycle in the production game. Fly between successive
// stops with normal keyboard events, checking the simulated flight via ?inspect.
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {bodies} from '../src/flight.js'
import assert from 'node:assert/strict'
const out=process.env.OUT
if(out)await mkdir(out,{recursive:true})
const uri=new URL(process.env.URL||'http://127.0.0.1:3000/')
uri.searchParams.set('inspect',1)
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:Number(process.env.W||928),height:Number(process.env.H||580)}})
 page.setDefaultTimeout(85000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400)errors.push(r.url().slice(0,220))})
 page.on('console',m=>{if(m.type()==='error'||/unavailable|GL_INVALID_|载入失败/.test(m.text()))errors.push(m.text().slice(0,220))})
 const shot=async name=>{if(out)await page.screenshot({path:out+'/'+name+'.jpg',type:'jpeg',quality:95})}
 const key=x=>page.keyboard.press(x)
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:'raf'})
 await page.goto(uri.href)
 await page.locator('#loading').waitFor({state:'hidden'})
 if(process.env.QUALITY){
  await key('o')
  await page.locator('[data-act="quality:'+Number(process.env.QUALITY)+'"]').click()
  await key('Escape')
 }
 for(const id of ['mercury','venus','moon','mars','jupiter','io','uranus','neptune','saturn','earth']){
  const index=bodies.findIndex(b=>b.id===id)
  await wait(()=>sim.f.charge>=.999)
  await key(String((index+1)%10))
  await wait(id=>sim.state.menu==='map'&&sim.state.selection.id===id,id)
  await key('j')
  await wait(id=>sim.f.warp?.b.id===id,id)
  await wait(()=>sim.f.warp?.phase===1)
  await key('v')
  await wait(()=>sim.state.mode==='external')
  await wait(id=>!sim.f.warp&&sim.f.focus.id===id&&sim.state.log.has(id),id)
  await wait(()=>[...sim.space.bodies.values()].filter(g=>g.group.visible).every(g=>g.planet.material.uniforms.surface.value.image?.width>0))
  await wait(()=>Number(getComputedStyle(document.getElementById('toast')).opacity)===0 &&
   Math.abs(sim.external.distance-sim.external.zoom)<.5)
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  await shot(id+'-out')
  await key('v')
  await wait(()=>sim.state.mode==='flight')
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
  const data=await page.evaluate(()=>{
    const f=sim.f,b=f.focus
    const centre=b.p.clone().sub(f.pos).project(sim.space.cam)
    const gl=sim.renderer.getContext()
    return {id:b.id,altitude:Math.round(f.altitude),x:centre.x.toFixed(3),y:centre.y.toFixed(3),texture:sim.space.bodies.get(b).planet.material.uniforms.surface.value.image.width,gl:gl.getError(),stops:sim.state.log.size}
  })
  assert.equal(data.id,id)
  assert.ok(data.altitude>0&&data.gl===0&&Math.abs(data.x)<.7&&Math.abs(data.y)<.7,JSON.stringify(data))
  assert.deepEqual(errors,[])
  await shot(id+'-in')
  console.log('PASS',JSON.stringify(data))
 }
 await key('b')
 await page.locator('.sheet.plans').waitFor()
 assert.equal(await page.locator('.stops .stop.seen').count(),10)
 await wait(()=>document.querySelector('.sheet.plans').getAnimations().length===0)
 assert.equal(await page.evaluate(()=>document.querySelector('#content').scrollHeight-
     document.querySelector('#content').clientHeight),0,'All 10 port labels fit on the flight plan')
 await shot('complete')
 await page.reload()
 await page.locator('#loading').waitFor({state:'hidden'})
 await key('b')
 await page.locator('.sheet.plans').waitFor()
 assert.equal(await page.locator('.stops .stop.seen').count(),10)
 assert.deepEqual(errors,[])
 console.log('PASS visits persist after browser refresh')
}finally{await browser.close()}
