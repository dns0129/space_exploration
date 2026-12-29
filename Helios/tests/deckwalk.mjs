// Full deck walk, with ordinary keyboard and mouse input. No map or teleport.
import {chromium} from 'playwright'
import {existsSync} from 'node:fs'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {rooms} from '../src/location.js'
const uri=new URL(process.env.URL||'http://127.0.0.1:3000/')
const out=process.env.OUT
uri.searchParams.set('inspect','1')
if(out)await mkdir(out,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const p=await browser.newPage({viewport:{width:720,height:450}})
 p.setDefaultTimeout(60000)
 const failures=[]
 p.on('pageerror',e=>failures.push(e.message))
 p.on('console',m=>{if(m.type()==='error'||/unavailable|GL_INVALID_|载入失败/.test(m.text()))failures.push(m.text().slice(0,210))})
 const snapshot=async name=>{if(out)await p.screenshot({path:out+'/'+name+'.jpg',quality:90})}
 const wait=(fn,arg)=>p.waitForFunction(fn,arg,{polling:'raf'})
 const k=p.keyboard,m=p.mouse
 const state=()=>p.evaluate(()=>[sim.state.room,...sim.deck.pos.toArray().map(v=>+v.toFixed(2)),sim.deck.yaw,document.querySelector('#prompt')?.innerText?.replaceAll('\n',' ')])
 async function walk(axis,target){
   // Allow for residual movement after the key comes up. With no boost,
   // the largest single step on a very slow machine is about 42 cm.
   for(let attempt=0;attempt<5;attempt++){
     const delta=target-await p.evaluate(a=>sim.deck.pos[a],axis)
     if(Math.abs(delta)<.61)return
     const dir=Math.sign(delta)
     const key=axis==='z'?dir>0?'w':'s':dir>0?'a':'d'
     await k.down(key)
     try{
       await wait(([axis,t,d])=>d*(sim.deck.pos[axis]-t)>=-.49,[axis,target,dir])
     }finally{await k.up(key)}
     await wait(axis=>Math.abs(sim.deck.vel[axis])<.045,axis)
   }
   assert.fail('Missed door at '+axis+'='+target)
 }
 async function look(dir){
   const from=dir>0?624:117
   await m.move(from,206);await m.down()
   await m.move(from-dir*507,206,{steps:3});await m.up()
   await wait(y=>Math.abs(sim.deck.yaw-y)<.002,Math.PI+(dir===turn?dir*507*.0031:0))
 }
 let turn
 try{
   await p.goto(uri.href)
   await p.locator('#loading').waitFor({state:'hidden'})
   await k.press('f')
   await wait(()=>sim.state.mode==='walk'&&Number(getComputedStyle(document.querySelector('#fade')).opacity)===0)
   await walk('z',12)
   await snapshot('spine')
   assert.equal((await state())[0],'spine')
   for(const room of rooms.filter(r=>r.s)){
     await walk('z',room.z)
     await walk('x',5.66*room.s)
     turn=room.s
     await look(turn)
     await wait(id=>sim.state.room===id&&sim.deck.action&&document.querySelector('#prompt')?.innerText.includes(sim.deck.action.label()),room.id)
     const initial=await state()
     await k.press('f')
     await wait(old=>document.querySelector('#prompt').innerText.replaceAll('\n',' ')!==old,initial.at(-1))
     await snapshot(room.id)
     const label=(await state()).at(-1)
     assert.ok(label&&label!==initial.at(-1))
     console.log('PASS',room.name,...initial.slice(1,4),initial.at(-1),'→',label)
     await look(-turn)
     await walk('x',0)
     assert.equal((await state())[0],'spine')
   }
   await walk('z',79.25)
   await snapshot('hangar')
   assert.equal((await state())[0],'hangar')
   assert.deepEqual(await p.evaluate(()=>[...sim.state.visited].sort()),rooms.map(r=>r.id).sort())
   await k.press('g')
   await wait(()=>sim.state.mode==='flight'&&sim.renderer.getContext().getError()===0)
   await p.reload()
   await p.locator('#loading').waitFor({state:'hidden'})
   assert.equal(await p.evaluate(()=>sim.state.visited.size),11)
   assert.deepEqual(failures,[])
   console.log('PASS 11 stops on foot, return to seat, all visits persisted')
 }catch(e){console.error(await state(),failures);await snapshot('failure');throw e}
}finally{await browser.close()}

