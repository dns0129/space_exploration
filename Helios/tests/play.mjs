// Black-box browser checks for either the running server or the standalone game.
// npm run test:play                      (with npm run dev active)
// FILE=builds/Helios.html npm run test:play
// Optional SUITE=desktop,touch,pad, CHROME=/path/to/chromium, OUT=qa/browser.
// The optional pad suite feeds a simulated standard controller to GamepadAPI.
import assert from 'node:assert/strict'
import {access, mkdir, readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'

const target=process.env.FILE?pathToFileURL(resolve(process.env.FILE)):new URL(process.env.URL||'http://127.0.0.1:3000/')
const standalone=target.protocol==='file:'
const suites=(process.env.SUITE||'desktop,touch').split(',')
const output=process.env.OUT
if(standalone)await access(target)
if(output)await mkdir(output,{recursive:true})
const executablePath=process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  const failures=[]
  for(const suite of suites){
    assert.ok(['desktop','touch','pad'].includes(suite),'Unknown suite '+suite)
    try{await check(suite)}catch(error){failures.push(error);console.error(error)}
  }
  if(failures.length)throw new AggregateError(failures,'Browser checks failed')
}finally{await browser.close()}

async function check(suite){
 const touch=suite==='touch'
 const width=touch?692:720,height=touch?390:450
 const context=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,acceptDownloads:true,serviceWorkers:'block',offline:standalone})
 context.setDefaultTimeout(40000)
 const errors=[],external=new Set()
 const short=s=>String(s).slice(0,500)
 const included=url=>{
   if(url.startsWith('data:')||url.startsWith('blob:')||url==='about:blank')return true
   const u=new URL(url)
   if(standalone)return u.protocol==='file:'&&u.pathname===target.pathname
   return u.origin===target.origin
 }
 await context.route('**/*',route=>{
   const url=route.request().url()
   if(included(url))return route.continue()
   external.add(short(url))
   return route.abort('blockedbyclient')
 })
 context.on('request',req=>{if(!included(req.url()))external.add(short(req.url()))})
 context.on('page',tab=>tab.on('websocket',ws=>external.add(short(ws.url()))))
 context.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+short(r.url()))})
 context.on('requestfailed',req=>errors.push(short(req.url())+' '+req.failure()?.errorText))
 context.on('weberror',e=>errors.push(short(e.error()?.stack||e.error()?.message)))
 context.on('console',m=>{
   if(m.type()==='error'||/Texture unavailable|音效载入失败|GL_INVALID_/.test(m.text()))errors.push(short(m.text()))
 })
 let page=await context.newPage()
 const loc=selector=>page.locator(selector)
 const shown=selector=>loc(selector).waitFor({state:'visible'})
 const hidden=selector=>loc(selector).waitFor({state:'hidden'})
 const click=selector=>touch?loc(selector).tap():loc(selector).click()
 const key=code=>page.keyboard.press(code)
 const wait=(fn,arg,timeout=40000)=>page.waitForFunction(fn,arg,{polling:80,timeout})
 const contains=(selector,text)=>wait(([selector,text])=>document.querySelector(selector)?.textContent.includes(text),[selector,text])
 const room=async name=>{
   await contains('.where b',name)
   await wait(()=>Number(getComputedStyle(document.querySelector('#fade')).opacity)===0)
 }
 const command=cmd=>click('.commands [data-act="'+cmd+'"]')
 const hold=async(keys,until)=>{
   for(const k of keys)await page.keyboard.down(k)
   try{await until()}finally{for(const k of keys.slice().reverse())await page.keyboard.up(k)}
 }
 const speed=(min,max)=>wait(([min,max])=>{
   const text=document.querySelector('#statusBar')?.textContent
   const hit=text?.match(/([\d,.]+)\s+KM\/S/)
   if(!hit)return false
   const v=Number(hit[1].replaceAll(',',''))
   return v>=min&&v<=max
 },[min,max])
 const image=async (name,retry=true)=>{
   const data=await page.screenshot({type:'jpeg',quality:84,path:output?resolve(output,suite+'-'+name+'.jpg'):undefined})
   // Use rendered pixels, so a visible HUD over an empty WebGL surface will fail.
   const rgb=await page.evaluate(async encoded=>{
     const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))
     const bmp=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))
     const c=new OffscreenCanvas(48,24),g=c.getContext('2d')
     g.drawImage(bmp,bmp.width*.15,bmp.height*.25,bmp.width*.7,bmp.height*.4,0,0,48,24)
     bmp.close()
     return [...g.getImageData(0,0,48,24).data].filter((_,i)=>i%4!==3)
   },data.toString('base64'))
   const range=Math.max(...rgb)-Math.min(...rgb)
   // After a room change the compositor can briefly show the previous black
   // fade frame even after the CSS animation has ended. Check again once.
   if(range<=24&&retry){
     await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
     return image(name,false)
   }
   assert.ok(range>24,name+' viewport is blank')
   return rgb
 }
 const changed=(a,b)=>assert.ok(a.reduce((sum,n,i)=>sum+Math.abs(n-b[i]),0)/a.length>2,'The view did not respond to steering')
 const verify=async()=>{
   assert.deepEqual([...external],[],'Unexpected external requests')
   assert.deepEqual(errors,[],'Browser, asset or WebGL error')
   assert.ok(await page.evaluate(()=>{
     const world=document.querySelector('#world'),gl=world?.getContext('webgl2')
     return gl&&!gl.isContextLost()&&world.width>0&&world.height>0&&gl.getError()===gl.NO_ERROR
   }),'WebGL context is unavailable')
 }
 let stage='boot',delivery=standalone?'file:':'web'
 const passed=async next=>{
   await verify()
   console.log('PASS',suite,stage)
   stage=next
 }
 try{
   try{
     await page.goto(target.href,{timeout:90000})
   }catch(error){
     if(!standalone||!error.message.includes('ERR_BLOCKED_BY_ADMINISTRATOR'))throw error
     // Some managed browsers disable file: navigation. Keep networking off and
     // verify the same HTML without a base URL or access to sibling assets.
     delivery='offline HTML in about:blank'
     console.warn('Managed browser blocked file: navigation. Testing '+delivery+'.')
     await page.close()
     page=await context.newPage()
     await page.setContent(await readFile(target,'utf8'),{timeout:90000})
   }
   await hidden('#loading')
   await shown('.commands [data-act="map"]')
   await room('驾驶舱')
   const controls=await loc('.commands button,.tools button,.touchKeys button').evaluateAll(items=>items.filter(e=>e.offsetWidth).map(e=>{
     const r=e.getBoundingClientRect()
     return [e.dataset.act||e.dataset.hold,e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]
   }))
   assert.ok(controls.length>=7&&controls.every(([,ok])=>ok),JSON.stringify(controls))
   const initial=await image('earth')
   await passed('controls')
   if(suite==='pad'){
     // Feed the browser API. All assertions use the normal on-screen UI.
     await page.evaluate(()=>{
       const pad={id:'QA standard',index:0,mapping:'standard',connected:true,
         axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false,touched:false})),
         get timestamp(){return performance.now()}}
       let reads=0
       Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>{reads++;return [null,pad,null,null]}})
       window.setController=({buttons,axes})=>{
         for(let j=0;j<4;j++)pad.axes[j]=axes[j]||0
         for(let j=0;j<17;j++){
           const down=buttons.includes(j)
           Object.assign(pad.buttons[j],{pressed:down,touched:down,value:Number(down)})
         }
         // Hold each edge until the animation loop polls the new button state.
         const prior=reads
         return new Promise((resolve,reject)=>{
           const limit=performance.now()+20000
           const check=()=>{
             if(reads>prior)return resolve()
             if(performance.now()>limit)return reject(new Error('Controller input was never read'))
             requestAnimationFrame(check)
           }
           requestAnimationFrame(check)
         })
       }
     })
     const set=(buttons=[],axes=[])=>page.evaluate(s=>window.setController(s),{buttons,axes})
     const tap=async j=>{await set([j]);await set()}
     await tap(2);await room('舰外视角')
     await key('t');await contains('#toast','惯性滑行')
     await set([7]);await speed(.6,1400);await set()
     await tap(9);await shown('.sheet.settings')
     await set([1]);await hidden('#overlay')
     await page.waitForTimeout(750)
     await speed(.5,1400)
     await set();await set([1]);await speed(0,.1);await set()
     await hidden('#overlay')
     await set([6]);await speed(.6,1400);await set()
     await set([1]);await speed(0,.1);await set()
     await set([4,10],[0,-1,.55,-.42]);await speed(85,1400);await set()
     await key('Home');await room('驾驶舱')
     await passed('gamepad navigation')
     await tap(3);await shown('.sheet.map')
     await tap(15);await contains('.targetTitle','天王星')
     await tap(14);await contains('.targetTitle','土星')
     await tap(0);await hidden('.commands')
     await tap(1);await contains('#toast','跃迁已取消')
     await tap(8);await shown('.sheet.deck')
     await tap(13);await tap(13)
     await wait(()=>document.activeElement.dataset.act==='go:spine')
     await tap(0);await room('太空走廊')
     const hall=await image('corridor')
     await set([],[0,-1,.76,-.18]);await page.waitForTimeout(650);await set()
     changed(hall,await image('walk'))
     await key('g');await room('驾驶舱')
   }else if(!touch){
     await click('.tools [data-act="mute"]')
     await contains('#toast','已静音')
     await key('u')
     await contains('#toast','已开启')
     await key('h');await shown('.sheet.help');await key('Escape')
     await key('o');await shown('.sheet.settings')
     await click('[data-act="toggle:markers"]')
     await shown('[data-act="toggle:markers"]:not(.selected)')
     await click('[data-act="toggle:markers"]')
     await key('Escape');await hidden('#overlay')
     await key('p');await hidden('#ui');await key('p');await shown('#ui')
     await key('l')
     await wait(()=>document.pointerLockElement===document.querySelector('#world'))
     await key('Escape')
     await wait(()=>!document.pointerLockElement)
     await hidden('#overlay')
     await page.mouse.move(340,186)
     await page.mouse.down()
     try{
       await page.mouse.move(408,150,{steps:3})
       await wait(()=>document.querySelector('#world').style.cursor==='none')
       await page.waitForTimeout(500)
     }finally{await page.mouse.up()}
     await wait(()=>document.querySelector('#world').style.cursor!=='none')
     changed(initial,await image('steer'))
     await key('Home')
     await hold(['w'],async()=>{
       await key('v');await room('舰外视角')
       await speed(1.1,1400)
       await key('v');await room('驾驶舱')
       // Cockpit speed is drawn in GL. Use the external readout to verify
       // that the held thrust survives both switches.
       await key('v');await room('舰外视角')
       await speed(8,1400)
     })
     await key('v');await room('驾驶舱')
     await key('Home')
     await page.mouse.wheel(0,-120);await contains('#toast','巡航推力')
     await key('Home')
     await command('view')
     await room('舰外视角')
     await hold(['w','Shift'],()=>speed(155,1400))
     await key('t');await contains('#toast','惯性滑行')
     await hold(['Space'],()=>speed(0,1))
     await key('t');await contains('#toast','飞行辅助已开启')
     await image('external')
     await key('v');await room('驾驶舱')
     await key('n');await contains('#toast','自动对准')
     await key('Home')
     await passed('flight plans')
     await key('b');await shown('.sheet.plans')
     assert.equal(await loc('.stops .stop').count(),10)
     await click('[data-act="orbit"]')
     await contains('#statusBar','环行巡航')
     await key('i');await contains('#toast','已切换至手动驾驶')
     await command('plans');await click('[data-act="trial"]')
     await shown('.commands [data-act="aim"]')
     await command('aim');await contains('#toast','航标 01')
     await key('b');await click('[data-act="trial"]')
     await contains('#toast','已结束试飞')
     await key('Home')
     await passed('navigation')
     await key('m');await shown('.sheet.map')
     assert.equal(await loc('#plot button.blip').count(),10)
     await key('ArrowRight');await contains('.targetTitle','天王星')
     await key('5');await contains('.targetTitle','火星')
     await click('.blip[data-act="select:saturn"]')
     await contains('.targetTitle','土星')
     await key('j');await hidden('.commands');await key('x')
     await contains('#toast','跃迁已取消')
     await key('Home')
     await command('map')
     await click('.destinations [data-act="select:jupiter"]')
     await contains('.targetTitle','木星')
     await image('chart')
     await click('#jump');await hidden('.commands')
     await contains('#toast','抵达木星轨道')
     await shown('.commands')
     await image('arrival')
     await key('m');await shown('.blip.current[data-act="select:jupiter"]')
     await key('Escape')
     await passed('photo')
     const pending=page.waitForEvent('download',{timeout:60000})
     await key('k')
     const photo=await pending
     assert.match(photo.suggestedFilename(),/^远昼号-木星-.*\.png$/)
     const bytes=await readFile(await photo.path())
     assert.equal(bytes.toString('ascii',1,4),'PNG')
     assert.ok(bytes.readUInt32BE(16)>=1920&&bytes.readUInt32BE(20)>0)
     if(output)await photo.saveAs(resolve(output,'photo.png'))
     await key('Home')
     await passed('walking and swimming')
     await key('f');await room('驾驶舱');await shown('.commands [data-act="seat"]')
     await hold(['w','Shift'],()=>contains('.where b','太空走廊'))
     await key('Tab');await shown('.sheet.deck')
     assert.equal(await loc('.plan .tile').count(),11)
     await click('[data-act="go:pool"]');await room('无重力泳池')
     await contains('#prompt','释放悬浮水滴')
     await key('f');await contains('#prompt','回收悬浮水滴')
     await image('pool')
     await hold(['w'],()=>shown('#vignette.swim'))
     await contains('#statusBar','水中')
     await hold(['Space'],()=>page.waitForTimeout(430))
     await hold(['c'],()=>page.waitForTimeout(430))
     await key('g');await room('驾驶舱')
   }else{
     const client=await context.newCDPSession(page)
     const send=(type,...points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y,id=1])=>({x,y,id,force:1,radiusX:4,radiusY:4}))})
     const center=async selector=>{
       const r=await loc(selector).boundingBox()
       assert.ok(r,selector+' must be visible')
       return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]
     }
     const drag=async(a,b,fn)=>{
       await send('touchStart',a)
       try{await send('touchMove',b);await fn()}finally{await send('touchEnd')}
     }
     const screen=[340,156]
     await drag(screen,[410,123],()=>page.waitForTimeout(500))
     changed(initial,await image('steer'))
     await command('view');await room('舰外视角')
     const [x,y]=await center('#stick')
     await send('touchStart',[x,y])
     try{
       await send('touchStart',[x,y],[340,152,2])
       await send('touchMove',[x,y-50],[270,156,2])
       // Launch manoeuvres near the orbital station use harbour speed limits.
       await speed(.5,1400)
     }finally{await send('touchEnd')}
     await send('touchStart',await center('[data-hold="Space"]'))
     try{await speed(0,.1)}finally{await send('touchEnd')}
     await command('view');await room('驾驶舱')
     await click('.tools [data-act="settings"]')
     await click('.footActions [data-act="clean"]')
     await hidden('#ui')
     // Queue a real double tap without pausing between the two gestures to
     // wait for Chromium's software compositor to present an entire frame.
     const t=Date.now()/1000-.21
     await Promise.all(['touchStart','touchEnd','touchStart','touchEnd'].map((type,j)=>
       client.send('Input.dispatchTouchEvent',{type,timestamp:t+j*.07,
         touchPoints:j%2?[]:[{x:screen[0],y:screen[1],id:1,force:1,radiusX:4,radiusY:4}]})))
     await shown('#ui')
     await passed('navigation')
     await command('map')
     await click('.blip[data-act="select:mars"]')
     await contains('.targetTitle','火星')
     await click('#jump')
     // The button only exists during the 2.5-second charge. Tap its current
     // center immediately, without waiting two more potentially slow GL frames.
     await loc('.cancel:not([hidden])').tap({force:true,timeout:5000})
     await contains('#toast','跃迁已取消')
     await passed('walking')
     await command('interact');await shown('.commands [data-act="seat"]')
     await room('驾驶舱')
     const [a,b]=await center('#stick')
     await drag([a,b],[a,b-50],()=>contains('.where b','太空走廊'))
     const corridor=await image('corridor')
     await drag(screen,[230,195],()=>page.waitForTimeout(250))
     changed(corridor,await image('look'))
     await command('deck');await shown('.sheet.deck')
     await click('[data-act="go:lounge"]');await room('生活区')
     await image('lounge')
     await command('seat');await room('驾驶舱')
   }
   await shown('.commands [data-act="map"]')
   await passed('complete')
   console.log('PASS',suite,delivery,'0 external requests, 0 browser errors')
 }catch(error){
   if(output)await page.screenshot({path:resolve(output,suite+'-failure.png')}).catch(()=>{})
   const status=await page.locator('body').innerText().catch(()=>'')
   console.error('FAIL',suite,stage,{status:short(status),errors,external:[...external]})
   throw error
 }finally{await context.close()}
}
