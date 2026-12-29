import {connectPanels} from './console.js'
import {clockText} from './pilot.js'
import {Optics} from './optics.js'
import {FrameCache} from './frame-cache.js'
import * as T from 'three'
import {cockpit,eye} from './bridge.js'
import {Flight,earth,bodies,byId,approach} from './flight.js'
import {Space} from './space.js'
import {Effects} from './warp.js'
import {Input} from './input.js'
import {Sound} from './sound.js'
import {HUD} from './hud.js'
import {UI} from './interface.js'
import {Deck} from './walk.js'
import {lighting} from './forge.js'
import {rooms,roomById} from './location.js'
import {buildShip} from './shipyard.js'
import {V,Q,mix,clamp,damp,smooth,fromEuler,vecY,PI,TAU,RAD,format,pad,$} from './common.js'

const defaults={quality:0,volume:.72,music:.31,mute:false,markers:true,invert:false,sense:1,panorama:true,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,perf:false}
const saveKey='helios.expedition.v1'
let stored={}
try{stored=JSON.parse(localStorage.getItem(saveKey)||'{}')||{}}catch{}
const settings={...defaults,...stored.settings}
const world=$('#world')
const sound=new Sound(settings)
const f=new Flight(flightEvent)
const state={
 flight:f,sound,settings,mode:'flight',menu:'',clean:false,room:'bridge',swim:false,
 selection:byId.saturn,log:new Set(['earth',...stored.log||[]]),visited:new Set(['bridge',...stored.rooms||[]]),
 best:stored.best||0,looking:false,stats:settings.perf,fps:0,res:'',hintTime:0,action,
 save(){try{localStorage.setItem(saveKey,JSON.stringify({settings,rooms:[...this.visited],log:[...this.log],best:this.best}))}catch{}}
}
const hud=new HUD($('#hud'))
const input=new Input(state,action)
const ui=new UI(state,action,input)
const cam=new T.PerspectiveCamera(65,1,.035,640)
const cabinScene=new T.Scene(),shipScene=new T.Scene()
const look=V(),external={phi:-.269,theta:.213,yaw:-.269,pitch:.213,distance:265,zoom:265,roll:0}
let renderer,gl,software=false,compact=false,space,bridge,deck,effects,ship,cache,quality,optics
let time=0,last=0,frame=0,requestShot=false,ready=false,loaded=false,redraw=true,busy=false
let variation=1,lastChange=0,frametimes=[],quietFor=0,smoothed=1/60,restoreSize=null
let haptic=0,panels
const progress=(p,msg)=>{$('#loadBar').style.width=100*p+'%';if(msg)$('#loadState').textContent=msg}
function failure(e){
 console.error(e)
 $('#loading').hidden=false;$('#loading').style.opacity=1;$('#loadState').textContent='三维环境未能启动。请开启浏览器硬件加速，并在支持 WebGL 2 的浏览器中重新打开。'
}
const textureLevel=q=>q===3?2:q===2||q===0&&!compact?1:0
function resize(){
 restoreSize=null
 if(!renderer)return
 const w=innerWidth,h=innerHeight
 const pixels=w*h
 quality=settings.quality
 const level=textureLevel(quality)
 if(space&&ready){
   space.setQuality(level,()=>{redraw=true;cache?.invalidate()})
   for(const s of bridge.screens)s.setQuality(level===0)
 }
 let scale
 if(quality===0)scale=(software?Math.min(1,Math.sqrt(1300000/pixels)):Math.min(1.7,devicePixelRatio)*Math.min(1,Math.sqrt(3300000/pixels)))*variation
 if(quality===1)scale=Math.min(.85,Math.sqrt(770000/pixels))
 if(quality===2)scale=Math.min(1.35,Math.max(1,devicePixelRatio))
 if(quality===3)scale=Math.min(2,Math.max(1.5,devicePixelRatio))
 scale=Math.min(scale,Math.sqrt(7350000/pixels))
 const rw=Math.max(1,Math.round(w*scale)),rh=Math.max(1,Math.round(h*scale))
 renderer.setSize(rw,rh,false);state.res=rw+' × '+rh
 hud.resize()
 cam.aspect=w/Math.max(1,h);cam.updateProjectionMatrix()
 cache?.invalidate();redraw=true
}
async function boot(){
 const opts={alpha:true,antialias:false,powerPreference:'high-performance',preserveDrawingBuffer:false,stencil:false}
 gl=world.getContext('webgl2',opts)
 if(!gl)throw Error('WebGL 2 unavailable')
 const ext=gl.getExtension('WEBGL_debug_renderer_info')
 const driver=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
 software=/swiftshader|llvmpipe|software|virtualbox/i.test(driver)
 compact=software||navigator.deviceMemory<=4||matchMedia('(pointer:coarse)').matches
 renderer=new T.WebGLRenderer({...opts,canvas:world,context:gl})
 renderer.setClearColor(0x00030b,1);renderer.autoClear=false
 progress(.08,'正在同步太阳系导航')
 resize();addEventListener('resize',resize)
 const texturesReady=new Promise(resolve=>{
  space=new Space(renderer,textureLevel(settings.quality),f,t=>{
    progress(.18+.67*t,t===1?'校准舰桥仪表':'正在载入地球和星空')
    if(t>=1)resolve()
  })
 })
 await Promise.all([document.fonts.load('400 18px HeliosSC','远昼号'),document.fonts.load('500 18px Plex'),document.fonts.load('600 32px Space'),document.fonts.load('700 38px Orbit')])
 bridge=cockpit(textureLevel(settings.quality)===0);cabinScene.add(bridge.root)
 deck=new Deck(cabinScene,state,bridge)
 panels=connectPanels(world,cam,bridge,state,input,action)
 if(software)cache=new FrameCache(renderer,space,cabinScene,bridge)
 effects=new Effects();optics=new Optics(renderer)
 await texturesReady
 progress(.93,'驾驶席就绪')
 for(const s of bridge.screens)s.refresh(f,0,true)
 cam.position.copy(eye)
 ui.sync()
 ready=true
 if(location.search.includes('inspect')||typeof __DEV__!=='undefined'&&__DEV__){
   window.sim={f,state,renderer,cam,space,bridge,deck,ui,input,T,action,render,resize,external,shipScene,cabinScene,get time(){return time}}
 }
 requestAnimationFrame(animate)
}
function dismiss(){
 if(!loaded)return
 $('#loading').style.opacity=0;$('#loading').style.pointerEvents='none'
 setTimeout(()=>{$('#loading').hidden=true},450)
}
// Frame the destination off the port bow and keep the limb clear of the hull.
// Work in ship coordinates so each arrival retains its chosen solar angle.
const arrivals=new Map(bodies.map(b=>{
 const a=approach(b),v=b.p.clone().sub(a.pos).normalize().applyQuaternion(a.rot.clone().invert())
 const yaw=b===earth?-.269:b.parent?-.031:b.rings?-.231-Math.atan2(v.x,-v.z):v.x>0?-.477:-.151
 const pitch=b===earth?.213:b.parent?.15:b.rings?.092-Math.asin(v.y):.162-Math.asin(v.y)*.41
 return [b,{yaw,pitch}]
}))
function flightEvent(name,b){
 sound.cue(name)
 if(name==='arrive'){
   state.log.add(b.id);state.save()
   state.selection=b===earth?byId.saturn:earth
   const dest=arrivals.get(b)
   Object.assign(external,dest,{zoom:b.rings?326:265})
   if(state.mode!=='external'){external.phi=dest.yaw;external.theta=dest.pitch;external.distance=external.zoom}
   ui.toast('抵达'+b.name+'轨道  ·  高度 '+format(f.altitude)+' km',3400)
   cache?.invalidate()
 }else if(name==='gate'){
   sound.cue('on');rumble(.31,130)
 }else if(name==='finish'){
   if(!state.best||state.best>b.elapsed){
    state.best=b.elapsed;state.save();ui.toast('航标试飞新纪录  ·  '+clockText(b.elapsed),3700)
   }else ui.toast('完成试飞  ·  '+clockText(b.elapsed),3700)
   sound.cue('arrive');rumble(.58,310)
 }else if(name==='manual')ui.toast('已切换至手动驾驶',1450)
 else if(name==='conflict')ui.toast('巡航路径接近障碍  ·  已悬停')
 else if(name==='shield')ui.toast('接近安全高度下限  ·  防撞系统已介入')
 else if(name==='station'){ui.toast('曙光中继站  ·  安全间隔 1 km，已制止靠近');rumble(.33,180)}
 else if(name==='cancel')ui.toast('跃迁已取消')
 else if(name==='engage')rumble(.8,330)
 else if(name==='exit')rumble(.55,235)
}
function rumble(g,duration){
 if(settings.reduced)return
 try{
  const actuator=Array.from(navigator.getGamepads?.()||[]).find(Boolean)?.vibrationActuator
  if(actuator)actuator.playEffect('dual-rumble',{duration,weakMagnitude:g*.63,strongMagnitude:g}).catch(()=>{})
 }catch{}
}
function closeMenu(){
 ui.show('');input.reset();redraw=true;last=performance.now()
}
function menu(id){
 if(state.menu===id){sound.cue('close');closeMenu();return}
 sound.cue('open')
 if(id==='map'&&state.selection===f.focus)state.selection=f.focus===earth?byId.saturn:earth
 state.clean=false;ui.show(id);redraw=false
}
function changeMode(mode,id='bridge',exit=false,keepInput=false){
 if(state.menu)closeMenu()
 cache?.invalidate()
 state.mode=mode;state.room=id;state.hintTime=time
 if(keepInput)input.switchCamera()
 else input.reset()
 state.clean=false;state.looking=false;look.set(0,0,0)
 cam.zoom=1;cam.rotation.set(0,0,0,'YXZ');cam.fov=mode==='flight'?65:mode==='walk'?73:f.focus.rings?56:51
 cam.near=mode==='external'?.37:.035;cam.far=mode==='walk'?176:670
 if(mode==='walk'){
   deck.go(id,exit);f.throttle=0;f.trial=null;f.omega.set(0,0,0);f.align=null
   if(!f.orbit){f.vel.set(0,0,0);f.surge=f.thrust=0}
   sound.cue(exit?'seat':'door')
   if(exit)ui.toast('已离座  ·  沿发光步道向前探索')
 }else{
   deck.hide()
   if(mode==='external'&&!ship){ship=buildShip();shipScene.add(ship.root)}
   if(mode==='flight'){cam.position.copy(eye);sound.cue('seat')}
 }
 $('#vignette').classList.remove('swim')
 redraw=true;ui.sync(true)
}
function travel(id,exit=false){
 if(!roomById[id]||busy)return
 busy=true
 if(state.menu)closeMenu()
 const fade=$('#fade')
 fade.style.transition='opacity .135s';fade.style.opacity='1'
 setTimeout(()=>{
  try{
   changeMode(id==='bridge'&&!exit?'flight':'walk',id,exit)
  }finally{
   busy=false
   requestAnimationFrame(()=>requestAnimationFrame(()=>{fade.style.transition='opacity .382s';fade.style.opacity='0'}))
  }
 },149)
}
function toggleMute(){
 settings.mute=!settings.mute;sound.adjust();state.save();ui.sync(true);ui.toast(settings.mute?'已静音':'已开启舰内声音')
}
function startJump(){
 if(f.charge<.999){ui.toast('跃迁引擎冷却中，请稍候');sound.cue('error');return}
 if(state.menu)closeMenu()
 if(state.mode==='walk')changeMode('flight')
 state.clean=false
 input.reset();look.set(0,0,0)
 space.prepare(state.selection);cache?.invalidate()
 f.jump(state.selection)
 // Publish the cancel control now. Don't charge for time spent opening a
 // new chart item, loading resources or waiting for the first warp frame.
 ui.sync(true);last=0
}
function action(cmd,value){
 if(!ready||busy)return
 const walk=state.mode==='walk',m=state.menu
 if(cmd==='mute'){toggleMute();return}
 if(cmd==='expand'){
    if(document.fullscreenElement)document.exitFullscreen()
    else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen().catch(()=>ui.toast('当前浏览器不支持全屏'))
    else ui.toast('当前浏览器不支持全屏')
    return
 }
 if(cmd==='capture'||cmd==='shoot'){if(!m)requestShot=true;return}
 if(cmd==='clean'||cmd==='esc'&&state.clean){
   if(m)closeMenu()
   state.clean=!state.clean;ui.sync()
   if(state.clean)ui.toast(input.touch?'双击画面恢复界面':'按 P 恢复界面',1500)
   return
 }
 if(cmd==='esc'){
  if(m){sound.cue('close');closeMenu()}
  else if(f.warp)f.cancel()
  else if(state.looking){input.reset();look.set(0,0,0)}
  else if(input.locked)document.exitPointerLock()
  else menu('settings')
  return
 }
 if(cmd==='reset'){
  sound.stop('transit');sound.pending=null
  f.place(earth);f.energy=1;f.charge=1;f.assist=true;f.exhausted=false
  Object.assign(external,{phi:-.269,theta:.213,yaw:-.269,pitch:.213,distance:265,zoom:265,roll:0})
  state.selection=byId.saturn;changeMode('flight');ui.toast('已回到地球初始观测点');return
 }
 if(f.warp){
   if(cmd==='brake'&&f.cancel())ui.sync(true)
   if(cmd==='view')changeMode(state.mode==='external'?'flight':'external','bridge',false,true)
   return
 }
 if(['map','deck','settings','help','plans'].includes(cmd)){menu(cmd);return}
 if(cmd==='trial'){
  const stop=f.trial&&!f.trial.complete
  if(m)closeMenu()
  if(stop){
    f.trial=null;f.align=null;f.throttle=0;f.vel.set(0,0,0)
    ui.toast('已结束试飞');cache?.invalidate();return
  }
  f.startTrial();state.selection=byId.saturn;changeMode('flight')
  sound.cue('on')
  ui.toast(input.touch?'推动摇杆穿过 8 道航标':'W 推进  ·  N 对准下一道航标  ·  Shift 加速',3200)
  return
 }
 if(cmd==='orbit'){
   if(m)closeMenu()
   if(f.orbit){
     f.manual()
     if(walk)f.vel.set(0,0,0)
   }else{
     f.cruise();sound.cue('on')
     ui.toast('环行巡航  ·  '+f.focus.name+'  /  '+(input.touch?'操作摇杆可接管':'I 结束巡航'),2600)
   }
   cache?.invalidate();return
 }
 if(cmd==='stats'){state.stats=!state.stats;return}
 if(cmd==='seat'){travel('bridge');return}
 if(cmd==='jump'&&(!m||m==='map')){startJump();return}
 if(cmd==='digit'){
   if(m==='deck'){travel(rooms[value?value+1:0].id)}
   else if(!m||m==='map'){if(!m)menu('map');action('select',bodies[(value+9)%10].id)}
   return
 }
 if(m){
  if(cmd==='arrow'){
    if(m==='map')action('select',bodies[(bodies.indexOf(state.selection)+(value==='ArrowLeft'||value==='ArrowUp'?9:1))%10].id)
    else{
      const buttons=Array.from($('#content').querySelectorAll('button'))
      if(buttons.length){
        const n=buttons.indexOf(document.activeElement)
        buttons[(n+buttons.length+(value==='ArrowLeft'||value==='ArrowUp'?-1:1))%buttons.length].focus()
      }
    }
  }
  if(cmd==='select'&&m==='map'&&byId[value]){ui.chart.select(byId[value]);sound.cue('click')}
  if(cmd==='go')travel(value)
  if(cmd==='confirm'){
    if(m==='map')startJump()
    else if(document.activeElement.matches('button'))document.activeElement.click()
  }
  if(cmd==='toggle'||cmd==='quality'){
    if(cmd==='quality'){settings.quality=Number(value);variation=1;resize()}
    else settings[value]=!settings[value]
    state.stats=settings.perf;state.save();ui.settings();sound.cue('click')
  }
  return
 }
 if(cmd==='interact'){
  if(!walk){travel('bridge',true);return}
  if(!deck.action){ui.toast('靠近舱室设备，再按 F 互动');return}
  const msg=deck.action.run()
  if(msg){sound.cue('on');ui.toast(msg)}
  return
 }
 if(cmd==='view')changeMode(state.mode==='external'?'flight':'external','bridge',false,!walk)
 if(cmd==='wheel'){
   if(state.mode==='external')external.zoom=clamp(external.zoom*Math.exp(value*.092),149,494)
   else if(!walk){f.throttle=clamp(f.throttle-.125*value,-1,1);ui.toast('巡航推力  '+Math.round(100*f.throttle)+'%',940)}
 }
 if(cmd==='panorama'&&walk){
   settings.panorama=!settings.panorama
   state.save();ui.sync(true);sound.cue('on')
   ui.toast(settings.panorama?'观景窗投影  ·  已跟踪'+f.focus.name:'观景窗投影关闭  ·  直视舷外')
 }
 if(cmd==='lock')input.lock()
 if(cmd==='locked')ui.toast('鼠标已捕获  ·  Esc 释放')
 if(cmd==='noLock')ui.toast('可按住鼠标拖动环视或转向')
 if(cmd==='touch')ui.sync(true)
 if(walk){if(cmd==='hop')deck.hop();return}
 if(cmd==='assist'){f.manual();f.assist=!f.assist;ui.toast(f.assist?'飞行辅助已开启  ·  松开推力自动减速':'飞行辅助已关闭  ·  惯性滑行');sound.cue('on')}
 if(cmd==='aim'||cmd==='align'){
   f.aimAt();ui.toast('自动对准  ·  '+(f.trial?.target?'航标 '+pad(f.trial.index+1):f.focus.name),1150);sound.cue('on')
 }
}


function updateCamera(dt,i){
 const mode=state.mode
 let actionPrompt=null
 if(mode==='walk'){
   actionPrompt=deck.update(dt,time,i,cam)
   $('#vignette').classList.toggle('swim',state.swim)
 }else if(mode==='flight'){
   if(state.looking){
     look.x=clamp(look.x-i.dy,-1.08,1.18)
     look.y=clamp(look.y-i.dx,-2.27,2.27)
   }else look.lerp(V(),1-Math.exp(-6.45*dt))
   const w=f.warp,fx=w?.fx||0
   const movement=settings.reduced?0:1
   const force=movement*(f.surge*.76+fx+f.braking*.18)
   const thrust=movement*f.thrust
   const kick=movement*(w?Math.exp(-Math.abs(w.t-2.73)*4)*.17-Math.exp(-Math.abs(w.t-6.91)*3)*.112:0)
   cam.position.copy(eye)
   const lean=smooth(Math.abs(look.y),.55,2.4)
   cam.position.x-=Math.sign(look.y)*lean*.368
   cam.position.z-=lean*.068
   cam.position.y+=lean*.067
   cam.position.x+=force*.004*Math.sin(time*64)+.03*movement*f.omega.y
   cam.position.y+=force*.004*Math.sin(time*42)+.019*movement*f.omega.x
   cam.position.z+=thrust*.025+force*.027+kick
   const sway=movement*(f.omega.y*.042+f.omega.z*.019)
   cam.rotation.set(look.x+.009*movement*f.omega.x+force*.001*Math.cos(time*65),look.y+.015*movement*f.omega.y,sway,'YXZ')
   const fov=65+movement*(f.surge*10+fx*9+Math.abs(f.thrust)*1.92+kick*18)
   cam.fov=damp(cam.fov,fov,4.86,dt)
   if(Math.abs(cam.fov-fov)<.01)cam.fov=fov
 }else{
   // Distinguish the user's orbit angles from the inertial chase camera.
   // Turning leaves a little lag and roll, but preserves the selected orbit.
   const w=f.warp,fx=w?.fx||0,k=settings.reduced?0:1
   const dynamic=1-smooth(Math.max(Math.abs(i.dx),Math.abs(i.dy)),.003,.24)
   if(w){
     const dest=arrivals.get(w.b),reveal=smooth(w.t,5.65,7.58)
     external.yaw=mix(mix(.085,-.29,smooth(w.t,1.5,8)),dest.yaw,reveal)
     external.pitch=mix(.218+.092*k*Math.sin(w.t*.46),dest.pitch,reveal)
   }else{
     external.yaw-=i.dx*1.54
     external.pitch=clamp(external.pitch+i.dy*1.31,-1.37,1.44)
   }
   const speed=w?3.95:dynamic*9.5+12.5
   const near=external.yaw+TAU*Math.round((external.phi-external.yaw)/TAU)
   external.phi=damp(external.phi,near-k*f.omega.y*.127,speed,dt)
   external.theta=damp(external.theta,external.pitch+k*f.omega.x*.073,speed,dt)
   external.roll=damp(external.roll,k*(f.omega.z*.121+f.omega.y*.054),7.18,dt)
   const goal=w?285+fx*102:external.zoom+k*(f.surge*36-f.braking*7)
   external.distance=damp(external.distance,goal,w?3.77:8,dt)
   const {phi,theta,distance}=external
   const z=distance*Math.cos(theta)
   const target=V(0,16+fx*11+(f.focus.rings?46*(1-fx)*smooth(external.distance,99,300):0),18)
   cam.position.set(z*Math.sin(phi),distance*Math.sin(theta),z*Math.cos(phi)).add(target)
   cam.lookAt(target);cam.rotateZ(external.roll)
   cam.fov=damp(cam.fov,(f.focus.rings?56:51)+k*(f.surge*7+fx*8),6,dt)
   ship.update(time,dt,f)
 }
 if(mode==='flight')deck.surround(Math.abs(look.y)>.22||Math.abs(look.x)>.16||cam.aspect<.73||cam.aspect>2.56,time)
 if(mode==='walk'&&innerWidth/innerHeight<.8)cam.fov=Math.max(cam.fov,81)
 cam.zoom=mode==='walk'?1:Math.min(1,cam.aspect/(mode==='external'?(f.focus.rings?1.63:.98):1.07))
 cam.updateProjectionMatrix();cam.updateMatrixWorld()
 return actionPrompt
}
function render(dt=0){
 if(restoreSize){
   renderer.setSize(...restoreSize,false);restoreSize=null
   cache?.invalidate();redraw=true
 }
 const {width:pw,height:ph}=world
 if(requestShot){
   const size=Math.min(3200,Math.max(1920,pw,ph)),ratio=size/Math.max(innerWidth,innerHeight)
   renderer.setSize(Math.round(innerWidth*ratio),Math.round(innerHeight*ratio),false)
 }
 const enhance=requestShot||quality>1||quality===0&&!compact
 if(enhance)optics.begin()
 else renderer.setRenderTarget(null)
 renderer.clear()
 const mode=state.mode,walk=mode==='walk',onboard=mode!=='external'
 lighting.sun.copy(f.pos).negate().normalize().applyQuaternion(f.rot.clone().invert())
 const wave=f.warp
 lighting.pulse.value=wave?wave.fx*(settings.reduced?.39:.71+.23*Math.sin(wave.t*4.35)+.63*Math.exp(-Math.abs(wave.t-6.88)*3.2)):0
 if(onboard&&bridge.root.visible){
  for(let i=0;i<3;i++){
    if(!compact||quality>1||frame%3===i||redraw||requestShot)bridge.screens[i].refresh(f,time,redraw||requestShot)
  }
 }
 const fx=()=>effects.render(renderer,space.cam,f,dt,settings.reduced)
 if(cache&&mode==='flight'&&!f.warp&&!enhance)cache.render(cam,time,dt,fx)
 else{
   space.render(renderer,walk?deck.windowDirection(cam,f):cam.quaternion,cam,time)
   fx()
   renderer.clearDepth()
   renderer.render(onboard?cabinScene:shipScene,cam)
 }
 if(enhance)optics.end(cam,state,time)
 redraw=false
 if(requestShot){
  requestShot=false
  const date=new Date().toISOString().replace(/[:.]/g,'-')
  const place=walk?roomById[state.room].name:f.focus.name
  world.toBlob(blob=>{
    if(!blob){ui.toast('拍摄未完成');return}
    const a=document.createElement('a')
    const href=URL.createObjectURL(blob);a.href=href;a.download='远昼号-'+place+'-'+date+'.png'
    a.click();setTimeout(()=>URL.revokeObjectURL(href),15000);ui.toast('已拍摄  ·  '+place)
  },'image/png')
  // Let the browser present the full-resolution photograph for this frame.
  // Restoring a drawing buffer immediately would clear it before compositing.
  restoreSize=[pw,ph]
 }
}
function performanceStep(raw,now,i){
 if(!raw||!loaded||document.hidden)return
 smoothed=damp(smoothed,raw,3,clamp(raw,.012,.18));state.fps=1/smoothed
 if(settings.quality!==0)return
 const moving=i.forward||i.side||i.up||i.pitch||i.yaw||i.roll||i.dx||i.dy||i.boost||i.brake||
   f.warp||f.orbit||f.speed>.1||f.omega.lengthSq()>.001||deck.swim||
   (state.mode==='external'&&Math.abs(external.distance-external.zoom)>1)
 quietFor=moving?0:quietFor+Math.min(.3,raw)
 // Use desktop resolution for a settled view. Ignore shader compilation and
 // still frames when estimating the budget for motion.
 if(!moving){
    if(quietFor>1.45&&variation<.995){
      variation=1;resize();lastChange=now;frametimes.length=0
    }
    return
 }
 if(now-lastChange<1150||frame<8||raw>2.4)return
 frametimes.push(raw)
 if(frametimes.length<(software?8:34))return
 frametimes.sort((a,b)=>a-b)
 const fps=1/frametimes[Math.floor(frametimes.length*.57)]
 frametimes.length=0
 const prev=variation
 if(fps< (software?10:31))variation=Math.max(software?.54:.61,variation*.84)
 if(fps>(software?33:56))variation=Math.min(1,variation+.085)
 if(Math.abs(prev-variation)>.035){resize();lastChange=now}
}
function animate(now){
 if(!ready)return
 const raw=last?Math.max(0,(now-last)/1000):.017
 last=now
 if(document.hidden){requestAnimationFrame(animate);return}
 const elapsed=Math.min(raw,1.32)
 const dt=Math.min(raw,.137)
 time+=elapsed
 const i=input.sample(dt)
 panels.update()
 if(state.menu||busy){
   if(redraw)render(0)
   ui.update(time,elapsed)
   hud.draw(state,state.mode,input,space.cam,null)
   sound.update(f,state.mode,state.swim,true)
   requestAnimationFrame(animate);return
 }
 performanceStep(raw,now,i)
 if(i.boost&&haptic===0&&state.mode!=='walk'&&!f.warp){sound.cue('boost');rumble(.23,180)}
 haptic=i.boost?1:0
 // Avoid jumping over the entire cancel period in two slow GPU frames.
 const simDt=f.warp?f.warp.t<2.5?Math.min(elapsed,.38):elapsed:Math.min(raw,.23)
 f.update(simDt,state.mode==='walk'?{}:i)
 const prompt=updateCamera(dt,i)
 render(dt)
 ui.update(time,dt,prompt)
 hud.draw(state,state.mode,input,space.cam,prompt)
 sound.update(f,state.mode,state.swim,false)
 frame++
 if(!loaded){
   loaded=true;progress(1,'舰桥已接入');dismiss()
 }
 requestAnimationFrame(animate)
}
world.addEventListener('webglcontextlost',ev=>{
 ev.preventDefault();ready=false
 $('#loading').hidden=false;$('#loading').style.opacity=1
 progress(1,'图形设备暂停，正在恢复舰桥')
})
world.addEventListener('webglcontextrestored',()=>{
 cache?.invalidate();ready=true;loaded=false;last=0
 requestAnimationFrame(animate)
})
world.addEventListener('dblclick',()=>{if(state.clean)action('clean')})
let tapped=0
world.addEventListener('pointerup',e=>{
 if(e.pointerType==='touch'&&state.clean){
  const n=performance.now();if(n-tapped<335)action('clean');tapped=n
 }
})
document.addEventListener('visibilitychange',()=>{
 last=0
 if(!sound.ac)return
 if(document.hidden)sound.ac.suspend().catch(()=>{})
 else sound.ac.resume().catch(()=>{})
})
boot().catch(failure)

