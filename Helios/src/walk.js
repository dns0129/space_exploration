import * as T from 'three'
import {V,Q,vecY,PI,clamp,mix,smooth,damp,fromEuler} from './common.js'
import {lighting} from './forge.js'
import {buildRoom} from './habitat.js'
import {buildHangar} from './shipyard.js'
import {rooms,roomById} from './location.js'
import {passage} from './passage.js'

export function localize(r,p){
 const x=p.x-r.x,z=p.z-r.z
 return r.s?{x:r.s*z,z:-r.s*x,y:p.y}:r.id==='hangar'?{x:-x,z:-z,y:p.y}:{x,z:p.z,y:p.y}
}
export function shipPoint(r,x,z){
 return r.s?V(r.x-r.s*z,1.64,r.z+r.s*x):r.id==='hangar'?V(-x,1.64,r.z-z):V(x,1.64,z)
}
export const roomFromPoint=p=>{
 if(p.z<4.99)return roomById.bridge
 if(p.z>=76.5)return roomById.hangar
 if(Math.abs(p.x)>3.19&&p.z>=16.5){
  const i=2+Math.floor((p.z-16.5)/15)*2+(p.x<0?1:0)
  return rooms[i]||roomById.spine
 }
 return roomById.spine
}
const contains=(box,x,z,r)=>x>box[0]-r&&x<box[1]+r&&z>box[2]-r&&z<box[3]+r
export class Deck{
 constructor(scene,state,bridge){
  this.scene=scene;this.s=state;this.bridge=bridge;this.cache=new Map()
  this.geom=new T.Group();this.geom.visible=false;scene.add(this.geom)
  this.pos=V(0,1.64,2.17);this.vel=V();this.yaw=PI;this.pitch=0
  this.steps=0;this.foot=0;this.action=null;this.swim=false;this.hopHeight=0;this.ground=true;this.drag=0
 }
 ensure(r){
  if(!r||!r.s&&r.id!=='hangar')return
  if(this.cache.has(r.id))return this.cache.get(r.id)
  const obj=r.id==='hangar'?buildHangar(this.s.sound):buildRoom(r.id)
  obj.root.rotation.y=r.s?-r.s*PI/2:PI
  obj.root.position.set(r.x,0,r.z)
  obj.root.visible=false;obj.r=r
  this.geom.add(obj.root);this.cache.set(r.id,obj)
  return obj
 }
 ready(){
   if(!this.hall){
     this.hall=passage(this.s.sound);this.geom.add(this.hall.root)
   }
 }
 go(id,exit=false){
  this.ready()
  const r=roomById[id]
  this.ensure(r)
  this.vel.set(0,0,0);this.pitch=0;this.ground=true;this.steps=0;this.foot=0
  if(id==='bridge'){
    this.pos.set(0,1.64,exit?2.35:3.86)
    this.yaw=exit?PI:0
  }else if(id==='spine'){
    this.pos.set(0,1.64,5.87);this.yaw=PI
  }else{
   this.pos.copy(shipPoint(r,0,r.s?5.29:18.12))
   this.yaw=r.s?-r.s*PI/2:PI
  }
  this.swim=false;this.s.swim=false;this.action=null
  this.s.room=id;this.s.visited.add(id)
  this.s.save()
 }
 can(x,z){
  const u=Math.abs(x),buffer=.254
  if(z<-.39||z>117.58)return false
  if(z<5){
   if(z<1.1&&u<1.56||u>2.156||z>4.34&&u>1.18)return false
   if(this.hall.bounds?.some(b=>contains(b,x,z,buffer)))return false
   return true
  }
  if(z<16.5)return u<(z<5.66||z>15.82?1.18:2.27)
  if(z<76.5&&u<2.62){
   if(Math.abs(z-16.5-Math.round((z-16.5)/15)*15)<.71&&u>2.19)return false
   if(z<17.15||z>75.83)return u<1.18
   return true
  }
  const r=roomFromPoint({x,z})
  if(r.id==='spine'){
    const nearest=Math.round((z-24)/15)*15+24
    return Math.abs(z-nearest)<1.2
  }
  const {x:lx,z:lz}=localize(r,{x,z})
  if(r.s){
    if(Math.abs(lx)>6.96||lz<-6.27||lz>6.36&&Math.abs(lx)>1.16)return false
  }else if(Math.abs(lx)>21.32||lz<-20.44||lz>20.18&&Math.abs(lx)>1.16)return false
  return !this.ensure(r).bounds.some(b=>contains(b,lx,lz,buffer))
 }
 hop(){
  if(this.ground&&!this.swim){this.vel.y=3.43;this.ground=false;this.s.sound.cue('step')}
 }
 move(d,i){
  const p=this.pos,v=this.vel
  const a=V(i.side,0,-i.forward).clampLength(0,1).applyAxisAngle(vecY,this.yaw)
  const speed=this.swim?2.14:i.boost?6.7:3.04
  if(this.swim)a.y=i.up+Math.sin(this.pitch)*i.forward
  a.clampLength(0,1).multiplyScalar(speed)
  const k=this.swim?3.35:this.ground?13:5
  v.x=damp(v.x,a.x,k,d);v.z=damp(v.z,a.z,k,d)
  if(Math.abs(v.x)<.0003)v.x=0
  if(Math.abs(v.z)<.0003)v.z=0
  const dx=v.x*d,dz=v.z*d
  if(dx&&this.can(p.x+dx,p.z))p.x+=dx;else v.x=0
  if(dz&&this.can(p.x,p.z+dz))p.z+=dz;else v.z=0
  const r=roomFromPoint(p),obj=this.cache.get(r.id)
  let floating=false
  if(obj?.water){
    const co=localize(r,p),water=obj.water
    floating=Math.hypot(co.x-water.x,co.y-water.y,co.z-water.z)<water.r+(this.swim?.08:-.034)
  }
  if(this.swim!==floating){
    this.swim=floating;this.s.swim=floating;v.y*=.12;this.ground=false
    this.s.sound.cue(floating?'dive':'surface')
    this.s.sound.air(1240,.56,.19)
  }
  if(floating){
   v.y=damp(v.y,a.y,3.65,d)
   p.y=clamp(p.y+v.y*d,.7,4.03)
  }else if(!this.ground){
    v.y-=9.81*d;p.y+=v.y*d
    if(p.y<=1.64){p.y=1.64;this.ground=true;v.y=0}
  }
  const vel=Math.hypot(v.x,v.z)
  if(this.ground&&vel>.05){
   this.steps+=vel*d*(i.boost?2.04:2.81)
   if(Math.floor(this.steps/PI)>this.foot){
    this.foot=Math.floor(this.steps/PI)
    this.s.sound.cue('step')
   }
  }
  this.drag=damp(this.drag,clamp(vel/3,0,1),10,d)
 }
 update(dt,time,i,cam){
   const s=this.s,p=this.pos
   this.yaw-=i.dx;this.pitch=clamp(this.pitch-i.dy,-1.42,1.42)
   for(let a=dt;a>1e-8;a-=1/90)this.move(Math.min(1/90,a),i)
   const r=roomFromPoint(p),obj=this.cache.get(r.id),interior=!!obj
   if(s.room!==r.id){
    s.room=r.id;s.visited.add(s.room);s.save()
    s.sound.cue('door')
   }
   const bob=(s.settings.reduced||!this.ground?0:this.drag)
   cam.position.copy(p)
   cam.position.y+=Math.sin(this.steps)*.029*bob+(this.swim?.023*Math.sin(time*1.4):0)
   cam.rotation.set(this.pitch,this.yaw,.006*Math.cos(this.steps*.5)*bob,'YXZ')
   cam.fov=damp(cam.fov,73+Number(i.boost)*this.drag*5,6,dt)
   this.geom.visible=true;this.bridge.root.visible=p.z<17
   this.hall.update(time,dt,p,r)
   this.action=null
   if(!interior){
    if(r.id==='bridge'&&p.z<3.38)this.action={label:'进入驾驶席',run:()=>s.action('seat')}
    else if(r.id==='spine'){
     const nearest=rooms.slice(2,10).find(k=>Math.abs(p.z-k.z)<1.85&&p.x*k.s>.6)
     if(nearest)this.action={label:'进入'+nearest.name,run:()=>s.action('go',nearest.id)}
     else if(p.z<13.6)this.action={label:'打开舱室图',run:()=>s.action('deck')}
     else if(p.z>=73.4)this.action={label:'进入机库',run:()=>s.action('go','hangar')}
    }
   }
   const pending=this.hall.nearby?.(p)||[]
   for(const k of pending)this.ensure(k)
   for(const ob of this.cache.values()){
     const active=ob===obj
     const visible=active||pending.includes(ob.r)
     ob.root.visible=visible
     if(!visible)continue
     const local=localize(ob.r,p);local.swim=this.swim
     ob.update(time,dt,local)
     if(active){
      let best=Infinity
      for(const a of ob.actions){
       const d=Math.hypot(a.x-local.x,a.z-local.z)
       if(d<a.range&&d<best){this.action=a;best=d}
      }
     }
   }
   // A wide field of view is appropriate for the short-distance walk camera.
   if(!s.looking&&p.z<6)lighting.tint.value.setRGB(.25,.76,1)
   return this.action
 }
 // The observation display reprojects the current celestial sphere in a side port.
 // Y toggles a direct view through the same aperture.
 windowDirection(cam,flight){
   const p=this.pos
   if(!this.s.settings.panorama)return cam.quaternion
   const target=flight.focus.p.clone().sub(flight.pos).normalize().applyQuaternion(flight.rot.clone().invert())
   if(p.z<16.55&&p.z>2.7){
     // The curved observation panels relay a live limb over the port rail.
     // Blend only inside the opaque airlocks on the approach.
     const focus=flight.focus.rings?V(-.652,-.079,.754):V(-.812,-.291,.519)
     const horizon=Q().setFromUnitVectors(focus.normalize(),target).multiply(cam.quaternion)
     const blend=smooth(p.z,2.7,5.7)*(1-smooth(p.z,15.74,16.55))
     return cam.quaternion.clone().slerp(horizon,blend)
   }
   const r=roomById[this.s.room].s?roomById[this.s.room]:
    rooms.find(v=>v.s*p.x>.7&&Math.abs(v.z-p.z)<3.9)
   if(!r?.s)return cam.quaternion
   const q=Q().setFromUnitVectors(V(0,0,-1),target)
   const oblique=fromEuler(.348,r.s*.306,0)
   const local=q.multiply(oblique).multiply(fromEuler(0,r.s*PI/2,0)).multiply(cam.quaternion)
   return cam.quaternion.clone().slerp(local,smooth(Math.abs(p.x),.78,2.61))
 }
 // When a seated pilot looks off the forward axis, expose the same
 // chair, lockers and aft corridor used in first-person walking mode.
 surround(visible,time){
  if(this.geom.visible===visible)return
  this.geom.visible=visible
  if(!visible)return
  this.ready()
  for(const ob of this.cache.values())ob.root.visible=false
  this.hall.update(time,0,V(0,1.57,0),roomById.bridge)
 }
 hide(){
  this.geom.visible=false;this.bridge.root.visible=true
  this.swim=false;this.s.swim=false;this.action=null
 }
}

