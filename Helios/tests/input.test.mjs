import test from 'node:test'
import assert from 'node:assert/strict'
import {Input} from '../src/input.js'

// Use the real constructor and browser polling path, with a standard controller
// in slot two. No renderer, timing assumptions or physical device are needed.
function controller(t){
 const board=Object.assign(new EventTarget(),{style:{}})
 const touch=new EventTarget(),events=new EventTarget()
 const document=Object.assign(new EventTarget(),{
   querySelector:selector=>({'#world':board,'#touch':touch})[selector]||null,
   pointerLockElement:null
 })
 const pad={axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
 const pads=[null,pad,null,null]
 const globals={document,navigator:{getGamepads:()=>pads},matchMedia:()=>({matches:false}),
   addEventListener:events.addEventListener.bind(events)}
 for(const [k,value] of Object.entries(globals)){
   const old=Object.getOwnPropertyDescriptor(globalThis,k)
   Object.defineProperty(globalThis,k,{configurable:true,value})
   t.after(()=>old?Object.defineProperty(globalThis,k,old):delete globalThis[k])
 }
 const commands=[],sound={unlocks:0,unlock(){this.unlocks++}}
 const state={mode:'flight',clean:false,menu:'',flight:{warp:null},settings:{invert:false},sound}
 const input=new Input(state,command=>{
   commands.push(command)
   if(command==='esc'){
     state.menu='';state.clean=false;state.flight.warp=null
     document.pointerLockElement=null
     input.reset()
   }
 })
 const sample=()=>input.sample(1/60)
 const press=(index,value=1)=>{
   pad.buttons[index]={pressed:!!value,value}
   return sample()
 }
 const release=index=>press(index,0)
 return {state,document,board,pad,pads,sample,press,release,commands,input}
}

test('Camera changes preserve held flight controls, clearing only free-look and orbit gestures',t=>{
 const {input,sample}=controller(t)
 for(const code of ['KeyW','KeyQ','ShiftLeft'])input.keys.add(code)
 input.finger.set(.35,0,0)
 input.camDrag.set(28,-40,0)
 input.drag={type:'look',id:7}
 input.switchCamera()
 const move=sample()
 assert.ok(move.forward===1&&move.roll===1&&move.boost&&move.side===.35)
 assert.ok(!move.dx&&!move.dy&&!input.drag)
 input.drag={type:'steer',id:4}
 input.wish.set(.4,-.2,0)
 input.switchCamera()
 assert.equal(input.drag.id,4)
 assert.ok(sample().pitch>0)
 input.reset()
 const reset=sample()
 assert.ok(!reset.forward&&!reset.boost&&!reset.roll&&!reset.side&&!reset.pitch)
 assert.equal(input.drag,null)
})

test('A held B keeps its original role across menus, cancellation and input resets',t=>{
 const {state,document,board,commands,press,sample,release}=controller(t)
 for(const [name,setup] of Object.entries({
   menu:()=>{state.menu='deck'},
   warp:()=>{state.flight.warp={phase:0}},
   clean:()=>{state.clean=true},
   lock:()=>{document.pointerLockElement=board}
 })){
   commands.length=0
   setup()
   assert.equal(press(1).brake,false,name)
   for(let i=0;i<80;i++)assert.equal(sample().brake,false,name)
   assert.deepEqual(commands,['esc'],name)
   assert.equal(release(1).brake,false)
   assert.equal(press(1).brake,true,name)
   assert.equal(sample().brake,true)
   assert.equal(release(1).brake,false)
   assert.deepEqual(commands,['esc'],name)
 }
})

test('Each of the 17 standard controller buttons requests audio once per press',t=>{
 const {press,sample,release,state}=controller(t)
 for(let j=0;j<17;j++){
   press(j)
   for(let i=0;i<80;i++)sample()
   assert.equal(state.sound.unlocks,j+1,'button '+j)
   release(j)
 }
})

test('Both sticks, dead zones, analog triggers and disconnect are handled',t=>{
 const {pad,pads,press,sample,release}=controller(t)
 pad.axes=[1,-1,.62,-.64]
 const movement=sample()
 assert.equal(movement.side,1)
 assert.equal(movement.forward,1)
 assert.ok(movement.yaw<0&&movement.pitch>0)
 pad.axes=[.04,-.12,.07,-.09]
 const drift=sample()
 for(const key of ['side','forward','pitch','yaw'])assert.ok(Math.abs(drift[key])<1e-8,key)
 assert.equal(press(7,.4).up,.4)
 release(7)
 assert.equal(press(6,.91).up,-.91)
 assert.equal(press(1).brake,true)
 pads[1]=null
 const disconnected=sample()
 assert.equal(disconnected.up,0)
 assert.equal(disconnected.brake,false)
})
