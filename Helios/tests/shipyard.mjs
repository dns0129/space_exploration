// node tests/shipyard.mjs                                  geometry and interaction checks
// URL=http://127.0.0.1:3000/ node tests/shipyard.mjs      also fly the course in the running app
// OUT=qa/shipyard saves optional screenshots during the browser check.
// SUITE=trial or SUITE=hangar isolates one browser section.
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const browser=await chromium.launch({
 executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
 args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']
})
try{
 const entry=fileURLToPath(new URL('./shipyard-scenes.js',import.meta.url))
 const {outputFiles}=await build({entryPoints:[entry],write:false,bundle:true,format:'iife',target:'es2022'})
 const page=await browser.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addScriptTag({content:outputFiles[0].text})
 console.log(await page.evaluate(()=>window.check()))
 assert.deepEqual(errors,[])
 await page.close()
 if(process.env.URL)await fly(new URL(process.env.URL))
}finally{await browser.close()}

async function fly(url){
 // Only read inspection state. All movement and interactions use regular keys
 // and buttons, including alignment, braking, and both stages of shuttle flight.
 const page=await browser.newPage({viewport:{width:828,height:496}})
 page.setDefaultTimeout(90000)
 const failures=[]
 page.on('pageerror',error=>failures.push(error.message))
 page.on('response',r=>{if(r.status()>=400)failures.push(r.status()+' '+r.url().slice(0,256))})
 page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|Texture unavailable/.test(m.text()))failures.push(m.text().slice(0,512))})
 const key=code=>page.keyboard.press(code)
 const down=code=>page.keyboard.down(code),up=code=>page.keyboard.up(code)
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{polling:'raf'})
 const shot=async name=>{
   if(!process.env.OUT)return
   await mkdir(process.env.OUT,{recursive:true})
   await page.screenshot({type:'jpeg',quality:92,path:resolve(process.env.OUT,'play-'+name+'.jpg')})
 }
 try{
  url.searchParams.set('inspect','1')
  await page.goto(url.href)
  await page.locator('#loading').waitFor({state:'hidden'})
  const suite=process.env.SUITE||'all'
  assert.ok(['all','trial','hangar'].includes(suite))
  if(suite!=='hangar'){
   await page.locator('.commands [data-act="plans"]').click()
   await page.locator('.sheet [data-act="trial"]').click()
   await wait(()=>window.sim?.f.trial&&sim.space.beacons?.root.visible)
   await shot('start')
   for(let j=0;j<8;j++){
    await down('Space')
    await key('n')
    await wait(()=>!sim.f.align&&sim.f.speed<.025)
    await up('Space')
    await down('w')
    await wait(i=>sim.f.trial?.index===i+1,j)
    await up('w')
    await down('Space')
    const result=await page.evaluate(()=>({
     index:sim.f.trial.index,elapsed:sim.f.trial.elapsed,
     visible:sim.space.beacons.root.children.filter(c=>c.visible).length
    }))
    assert.equal(result.index,j+1)
    assert.ok(result.visible<=4)
    console.log('PASS gate',result)
    if(j===3)await shot('turn')
    await up('Space')
   }
   await wait(()=>sim.state.best>0)
   await shot('record')
   await wait(()=>!sim.f.trial&&!sim.space.beacons.root.visible)
   await key('b')
   await page.locator('.sheet [data-act="trial"]').getByText('个人最佳',{exact:false}).waitFor()
   await key('Escape')
   console.log('PASS eight gates and personal record')
  }
  if(suite!=='trial'){
   await key('v')
   await wait(()=>sim.state.mode==='external'&&sim.shipScene.children.length>0)
   await down('q');await wait(()=>Math.abs(sim.f.omega.z)>.65);await up('q')
   await shot('exterior')
   await key('Tab')
   await page.locator('[data-act="go:hangar"]').click()
   await wait(()=>sim.state.room==='hangar'&&Number(getComputedStyle(document.querySelector('#fade')).opacity)===0)
   await shot('hangar')
   console.log('PASS entering hangar')
   await down('w');await wait(()=>sim.deck.action?.label?.()==='放飞穿梭机');await up('w')
   await key('f')
   await wait(()=>sim.deck.action?.label?.()==='穿梭机正在离舰')
   await wait(()=>sim.deck.action?.label?.()==='召回穿梭机')
   console.log('PASS dispatch')
   await shot('dispatched')
   await key('f')
   await wait(()=>sim.deck.action?.label?.()==='放飞穿梭机')
   await key('g');await wait(()=>sim.state.mode==='flight')
   console.log('PASS exterior, hangar, launch, recall and return to cockpit')
  }
  assert.ok(await page.evaluate(()=>!sim.renderer.getContext().isContextLost()))
  assert.deepEqual(failures,[])
  console.log('PASS WebGL and resource checks')
 }catch(error){
   console.error(failures)
   await shot('error')
   throw error
 }finally{await page.close()}
}
