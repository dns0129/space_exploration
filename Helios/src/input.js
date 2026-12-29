import {V,Q,vecY,vecX,PI,clamp,damp,$} from './common.js'
const codes={
 KeyM:'map',KeyF:'interact',KeyV:'view',Tab:'deck',KeyH:'help',KeyB:'plans',KeyI:'orbit',KeyN:'aim',
 KeyY:'panorama',KeyP:'clean',KeyT:'assist',KeyL:'lock',KeyO:'settings',KeyX:'brake',KeyJ:'jump',KeyG:'seat',
 Escape:'esc',KeyU:'mute',KeyK:'capture',Home:'reset',KeyZ:'align',Enter:'confirm',Backquote:'stats'
}
const moves=new Set(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','KeyR','KeyC','ShiftLeft','ShiftRight','Space','ControlLeft','ControlRight','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','KeyX'])
const dead=n=>Math.sign(n)*clamp((Math.abs(n)-.129)/.871,0,1)
export class Input{
 constructor(state,act){
  this.s=state;this.act=act
  this.keys=new Set();this.padKeys=[];this.padPressed=[];this.padBack=false
  this.drag=null;this.cursor=V();this.turn=V();this.wish=V()
  this.camDrag=V();this.finger=V();this.touchHeld=new Map();this.activeStick=null
  this.board=$('#world');this.wasLock=false
  this.touch=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0&&innerWidth<1024
  this.mount()
 }
 get locked(){return document.pointerLockElement===this.board}
 lock(){
  if(this.locked){document.exitPointerLock();return}
  try{this.board.requestPointerLock()?.catch(()=>this.act('noLock'))}catch{this.act('noLock')}
 }
 switchCamera(){
  // A change in camera never releases a held flight control. Only end a
  // gesture that controlled the previous camera's free-look or orbit.
  this.camDrag.set(0,0,0)
  if(this.drag?.type!=='steer')this.drag=null
  if(!this.drag)this.board.style.cursor=''
  this.s.looking=false
 }
 reset(){
  this.drag=null;this.switchCamera()
  this.keys.clear();this.finger.set(0,0,0);this.turn.set(0,0,0);this.cursor.set(0,0,0)
  this.wish.set(0,0,0);this.activeStick=null;this.touchHeld.clear()
  const dot=$('#stick i');if(dot)dot.style.transform=''
 }
 mount(){
  const world=this.board,s=this.s
  document.addEventListener('pointerlockchange',()=>{
    this.reset();if(this.locked)this.act('locked')
  })
  document.addEventListener('contextmenu',e=>{if(e.target===world)e.preventDefault()})
  addEventListener('keydown',ev=>{
    if(ev.metaKey||ev.ctrlKey&&ev.code!=='ControlLeft'&&!moves.has(ev.code)||ev.altKey)return
    if(ev.target.matches('input[type=range]')&&ev.code.startsWith('Arrow'))return
    const t=ev.code
    if(!moves.has(t)&&!codes[t]&&!/^Digit\d$/.test(t))return
    if((t==='Tab'||t==='Enter'||t==='Space')&&s.menu&&ev.target.matches('button,input')&&t!=='Tab')return
    ev.preventDefault()
    if(ev.repeat)return
    s.sound.unlock()
    this.keys.add(t)
    if(t==='Space'&&s.mode==='walk'&&!s.menu)this.act('hop')
    if(t==='Tab'&&s.menu&&s.menu!=='deck'){this.act('esc');return}
    if(codes[t])this.act(codes[t])
    if(/^Digit\d$/.test(t))this.act('digit',+t.at(-1))
    if(s.menu&&t.startsWith('Arrow'))this.act('arrow',t)
  })
  addEventListener('keyup',e=>this.keys.delete(e.code))
  addEventListener('blur',()=>this.reset())
  addEventListener('visibilitychange',()=>this.reset())
  addEventListener('pointerdown',()=>s.sound.unlock(),{capture:true})
  world.addEventListener('pointerdown',e=>{
    if(s.menu||s.flight.warp||this.drag||this.locked)return
    if(e.pointerType==='touch'&&!this.touch){this.touch=true;this.act('touch')}
    const type=s.mode==='walk'?'walk':s.mode==='external'?(e.button===2||e.shiftKey?'steer':'orbit'):e.button===2?'look':'steer'
    this.drag={type,id:e.pointerId,x:e.clientX,y:e.clientY}
    this.s.looking=type==='look'
    if(e.pointerType==='mouse')world.style.cursor='none'
    world.setPointerCapture(e.pointerId)
  })
  const rotate=(type,x,y)=>{
   const sense=this.s.settings.sense
   if(type==='steer'){
     const scale=clamp(Math.min(innerWidth,innerHeight)*.13,44,125)
     const dx=clamp(x/scale*sense,-1,1),dy=clamp(y/scale*sense,-1,1)
     this.wish.set(-dy,-dx,0)
     this.cursor.set(dx*80,dy*80,0)
   }else{
     this.camDrag.x+=x*sense;this.camDrag.y+=y*sense
   }
  }
  addEventListener('pointermove',e=>{
   if(s.menu||s.flight.warp)return
   if(this.locked){
    if(s.mode==='walk')rotate('walk',e.movementX,e.movementY)
    else{
     this.wish.x=clamp(this.wish.x-e.movementY*.018*s.settings.sense,-1,1)
     this.wish.y=clamp(this.wish.y-e.movementX*.018*s.settings.sense,-1,1)
    }
   }
   else if(this.drag?.id===e.pointerId){
    rotate(this.drag.type,e.clientX-this.drag.x,e.clientY-this.drag.y)
    if(this.drag.type!=='steer'){this.drag.x=e.clientX;this.drag.y=e.clientY}
   }
   if(this.activeStick?.id===e.pointerId){
    const {x,y,r}=this.activeStick
    this.finger.set((e.clientX-x)/r,-(e.clientY-y)/r,0).clampLength(0,1)
    const dot=$('#stick i');if(dot)dot.style.transform='translate('+this.finger.x*r+'px,'+-this.finger.y*r+'px)'
   }
  })
  const end=e=>{
   if(this.drag?.id===e.pointerId){
    this.drag=null;this.wish.set(0,0,0);this.cursor.set(0,0,0);s.looking=false;world.style.cursor=''
   }
   if(this.activeStick?.id===e.pointerId){
    this.activeStick=null;this.finger.set(0,0,0)
    const dot=$('#stick i');if(dot)dot.style.transform=''
   }
   const hold=this.touchHeld.get(e.pointerId)
   if(hold){this.keys.delete(hold);this.touchHeld.delete(e.pointerId)}
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])addEventListener(type,end)
  $('#touch').addEventListener('pointerdown',e=>{
    const el=e.target.closest('[data-hold],#stick')
    if(!el)return
    el.setPointerCapture(e.pointerId);e.preventDefault()
    if(el.id==='stick'){
     const r=el.getBoundingClientRect()
     this.activeStick={id:e.pointerId,x:r.x+r.width/2,y:r.y+r.height/2,r:r.width*.36}
    }else{
     this.touchHeld.set(e.pointerId,el.dataset.hold);this.keys.add(el.dataset.hold)
     if(el.dataset.hold==='Space'&&s.mode==='walk')this.act('hop')
    }
  })
  world.addEventListener('wheel',e=>{
    e.preventDefault()
    if(!s.menu&&!s.flight.warp)this.act('wheel',Math.sign(e.deltaY))
  },{passive:false})
 }
 sample(dt){
  const s=this.s,walk=s.mode==='walk',k=this.keys
  let axes=[0,0,0,0],buttons=[],pressed=[]
  try{
   const p=Array.from(navigator.getGamepads?.()||[]).find(Boolean)
   if(p){
    axes=axes.map((_,i)=>dead(p.axes[i]||0))
    buttons=p.buttons.map(b=>b.value)
    pressed=p.buttons.map(b=>b.pressed||b.value>.5)
    if(pressed.some((down,j)=>down&&!this.padPressed[j]))s.sound.unlock()
    // Choose B's role once per press. Closing a menu must not turn the same
    // held button into a brake when control returns to the ship.
    if(buttons[1]>.5&&!(this.padKeys[1]>.5))
      this.padBack=!!(s.menu||s.flight.warp||walk||s.clean||this.locked)
    const commands={0:s.menu?'confirm':'interact',1:'esc',2:'view',3:'map',8:'deck',9:'settings',11:'aim'}
    for(const j of [0,1,2,3,8,9,11,12,13,14,15])if(buttons[j]>.5&&!(this.padKeys[j]>.5)){
     if(j===1&&!this.padBack)continue
     if(j<12)this.act(commands[j]);else this.act('arrow',['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'][j-12])
    }
   }
  }catch{}
  if(!(buttons[1]>.5))this.padBack=false
  this.padKeys=buttons;this.padPressed=pressed
  const key=c=>+k.has(c),axis=(a,b)=>key(a)-key(b)
  const x=axis('ArrowRight','ArrowLeft')+axes[2],y=axis('ArrowDown','ArrowUp')+axes[3]
  const point=this.camDrag.clone();this.camDrag.set(0,0,0)
  if(walk){point.x+=x*dt*715;point.y+=y*dt*588}
  if(this.locked){
    this.wish.multiplyScalar(Math.exp(-5.3*dt))
    this.cursor.set(-this.wish.y*77,-this.wish.x*77,0)
  }
  const limit=v=>clamp(v,-1,1)
  this.turn.lerp(this.wish,1-Math.exp(-dt*24))
  const drive=axis('KeyW','KeyS')+this.finger.y-axes[1]
  return {forward:limit(drive),side:limit(axis('KeyD','KeyA')+this.finger.x+axes[0]),
   up:limit(axis('KeyR','KeyC')+(walk?key('Space'):0)-key('ControlLeft')+(buttons[7]||0)-(buttons[6]||0)),
   yaw:limit(this.turn.y-x),pitch:limit(this.turn.x-y)*(s.settings.invert?-1:1),roll:limit(axis('KeyQ','KeyE')+(buttons[4]||0)-(buttons[5]||0)),
   brake:k.has('Space')||k.has('KeyX')||(buttons[1]>.5&&!this.padBack),boost:k.has('ShiftLeft')||k.has('ShiftRight')||buttons[10]>.5,
   dx:point.x*.0031,dy:point.y*.0031}
 }
}
