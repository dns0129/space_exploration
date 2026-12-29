// Developer integration checks for cockpit projection and on-the-fly texture swaps.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
const out=process.env.OUT
if(out)await mkdir(out,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox']})
const errors=[]
try{
 const p=await browser.newPage({viewport:{width:960,height:570}})
 p.setDefaultTimeout(95000)
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,200))})
 p.on('console',m=>{if(m.type()==='error'||/unavailable|载入失败/.test(m.text()))errors.push(m.text().slice(0,270))})
 await p.goto((process.env.URL||'http://127.0.0.1:3000/')+'?inspect')
 await p.waitForSelector('#loading',{state:'hidden'})
 const snap=async name=>{if(out)await p.screenshot({path:out+'/'+name+'.jpg',quality:94})}
 const panels=await p.evaluate(()=>sim.bridge.screens.map(m=>{
   const v=new sim.T.Vector3().setFromMatrixPosition(m.panel.matrixWorld).project(sim.cam)
   return [Math.round((1+v.x)*innerWidth*.5),Math.round((1-v.y)*innerHeight*.5)]
 }))
 console.log('Instrument centres',panels)
 for(const [i,[x,y]] of panels.entries()){
   await p.mouse.move(x,y)
   await p.waitForSelector('#panelHint')
   if(i===1)await snap('panel')
   await p.mouse.click(x,y)
   if(i===0)assert.equal(await p.evaluate(()=>sim.f.assist),false)
   else{
     await p.waitForSelector(i===1?'.sheet.map':'.sheet.plans')
     await p.keyboard.press('Escape')
   }
 }
 await p.mouse.move(...panels[0]);await p.mouse.down()
 await p.mouse.move(panels[0][0]+43,panels[0][1]);await p.mouse.move(...panels[0])
 await p.mouse.up()
 assert.equal(await p.evaluate(()=>sim.f.assist),false,'Panel does not fire after drag')
 console.log('PASS panel clicks and drag thresholds')
 await p.keyboard.press('Home')
 await p.mouse.move(580,260);await p.mouse.down({button:'right'})
 await p.mouse.move(1310,257)
 await p.waitForFunction(()=>sim.cam.rotation.y< -2)
 await snap('rear')
 await p.mouse.up({button:'right'})
 await p.waitForFunction(()=>Math.abs(sim.cam.rotation.y)<.03)
 for(const level of [1,3,1,2,0]){
   await p.evaluate(q=>{
     sim.action('settings')
     sim.action('quality',q)
     sim.action('esc')
   },level)
   await p.waitForFunction(q=>{
     const g=[...sim.space.bodies.values()].find(ob=>ob.b.id==='earth')
     const a=sim.space.quality
     return sim.space.sky.material.uniforms.galaxy.value.image?.width===(a?8192:4096)&&g.planet.material.uniforms.clouds.value.image?.width===(a?8192:4096)&&g.planet.material.uniforms.surface.value.image?.width===(a===2?8192:4096)&&g.planet.material.uniforms.lights.value.image?.width===(a===2?8192:4096)
   },level)
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
   const data=await p.evaluate(()=>[sim.space.quality,sim.bridge.screens[0].t.image.width,sim.state.res,Object.keys(sim.space.cache).length])
   console.log('PASS swap',level,data)
   if([1,3].includes(level))assert.equal(data[1],level===3?1024:512)
   if(level===3)await snap('ultra')
 }
 await p.waitForFunction(()=>Object.keys(sim.state.sound.buffers).length===7)
 console.log('PASS decoded audio',await p.evaluate(()=>Object.keys(sim.state.sound.buffers)))
 assert.deepEqual(errors,[])
}finally{await browser.close()}
