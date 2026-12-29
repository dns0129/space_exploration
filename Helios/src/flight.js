import {Trial,Orbit} from './pilot.js'
import {V,Q,vecX,vecY,vecZ,forward,RAD,PI,clamp,mix,smooth,damp,fromEuler} from './common.js'

export const AU=149597870.7
const systemAxis=V(-.555,-.316,1).normalize()
const ecliptic=V(0,1,.38).normalize()
const scale=(a,b,c)=>V(a,b,c).normalize()
function planet(id,name,en,r,dist,phase,incl,tilt,color,descr,options={}){
 const p=systemAxis.clone().applyAxisAngle(ecliptic,phase*RAD).applyAxisAngle(vecX,incl*RAD).multiplyScalar(dist*AU)
 return {id,name,en,r,p,dist,color,tilt,descr,file:id+'-real.jpg',spin:1,...options}
}
export const earth=planet('earth','地球','EARTH',6371,1,0,0,-17,'#52bfff','云层的间隙里，城市的灯火沿着海岸线延伸。这是远昼号的母港。',{file:'earth-day.jpg',phase:2.865})
const jupiter=planet('jupiter','木星','JUPITER',69911,5.203,157,1.3,8,'#edbd98','赤道上的风带反向流动。南半球的大红斑是一场延续了数百年的风暴。',{phase:4.8,spin:2.6})
const moon=planet('moon','月球','LUNA',1737.4,1,0,0,5,'#c9d6e6','没有空气遮挡视线。明亮的陨石坑和暗色月海，在漫长的月昼里缓慢交替。',{p:earth.p.clone().addScaledVector(scale(-.604,.355,-1),384400),parent:earth,phase:1.66})
const io=planet('io','木卫一','IO',1821.6,5.203,0,0,6,'#ffe273','来自木星的潮汐力反复拉扯这颗卫星。活火山让它的地表不断更新。',{p:jupiter.p.clone().addScaledVector(scale(-.77,-.12,-.63),421700),parent:jupiter})
export const bodies=[
 planet('mercury','水星','MERCURY',2439.7,.387,68,7,1,'#b9b2ae','离太阳最近的岩石星球。密集的撞击坑保留着太阳系早期的痕迹。'),
 planet('venus','金星','VENUS',6051.8,.723,32,3.4,2,'#ffca7a','硫酸云遮住了整颗行星。云层高速环行，下方的世界却在缓慢逆向自转。',{spin:-.6}),
 earth,moon,
 planet('mars','火星','MARS',3389.5,1.524,-52,1.85,-25,'#ff845e','铁锈色的尘埃覆盖着荒原。沿着赤道向西，可以找到水手峡谷的深色裂痕。',{phase:1.04}),
 jupiter,io,
 planet('saturn','土星','SATURN',58232,9.537,-110,2.5,-24,'#f8d9aa','穿过冰晶与尘埃的薄影，在卡西尼环缝上方观测成千上万道细环。',{rings:true,spin:2.3}),
 planet('uranus','天王星','URANUS',25362,19.191,94,.77,92,'#91f3f2','这颗冰巨星几乎侧躺在公转轨道上，一个极昼可以持续四十二个地球年。',{spin:-1.4}),
 planet('neptune','海王星','NEPTUNE',24622,30.07,-147,1.77,-28,'#648df8','在微弱的日光下，高空的白云以超音速横越深蓝色的大气。',{spin:1.5})
]
export const byId=Object.fromEntries(bodies.map(b=>[b.id,b]))
// Framing angles and stand-off radii are chosen separately for each destination.
const arrivals={
 mercury:[-.205,.146,3.53,1],venus:[.241,.148,3.88,1.05],mars:[-.245,.067,2.88,1.04],
 jupiter:[-.17,.078,2.96,-.25],saturn:[-.09,.183,5.4,1.4],uranus:[-.203,.14,4.21,2.2],neptune:[.25,.113,3.32,.484]
}
for(const b of bodies) if(arrivals[b.id]) b.phase=arrivals[b.id][3]
export const jumpTime=8.6
export function approach(b){
 // Use a local solar frame for the arrival, keeping the sun on the lit side.
 const relSun=b.p.clone().negate().normalize()
 let rot=Q().setFromUnitVectors(scale(.9,.54,.42),relSun)
 let v=scale(-.16,-.108,-1), dist=b.r*(b.rings?4.28:2.28)
 if(b===earth){rot.identity();v=scale(-.403,-.338,-1);dist=earth.r*1.855}
 if(b===moon||b===io){
   rot.setFromUnitVectors(scale(.52,.22,-1),b.parent.p.clone().sub(b.p).normalize())
   v=scale(-.25,-.15,-1)
 }
 if(arrivals[b.id]){
   const [x,y,r]=arrivals[b.id]
   v=scale(x,y,-1);dist=r*b.r
 }
 return {pos:b.p.clone().addScaledVector(v.applyQuaternion(rot),-dist),rot}
}
// One kilometre includes the relay boom, the ship's bow and a buffer.
export const stationPosition=approach(earth).pos.add(V(2.41,-.286,-5.58))
export const clearance=1
export const minimumAltitude=b=>Math.max(65,b.r*.035)
export class Flight{
 constructor(onEvent=()=>{}){
  this.event=onEvent
  this.pos=V();this.vel=V();this.rot=Q();this.omega=V()
  this.assist=true;this.thrust=0;this.surge=0;this.braking=0;this.drift=0;this.throttle=0
  this.warp=null;this.align=null;this.charge=1;this.energy=1;this.elapsed=0;this.look=V()
  this.place(earth)
 }
 place(b){
   const {pos,rot}=approach(b)
   this.focus=b;this.pos.copy(pos);this.rot.copy(rot)
   this.vel.set(0,0,0);this.omega.set(0,0,0);this.surge=0;this.thrust=0;this.braking=0
   this.warp=null;this.align=null;this.throttle=0;this.nearLimit=false;this.nearStation=false
   this.orbit=this.trial=null;this.exhausted=false
 }
 startTrial(){
   if(this.warp)return false
   this.place(earth)
   this.energy=this.charge=1;this.assist=true
   this.trial=new Trial(this.pos)
   return true
 }
 cruise(){
   if(this.warp)return false
   this.trial=this.align=null;this.throttle=0
   this.orbit=this.speed>.5?{active:false}:new Orbit(this)
   return true
 }
 manual(){
   if(!this.orbit)return
   this.orbit=null;this.event('manual')
 }
 get speed(){return this.vel.length()}
 get stationDistance(){return this.pos.distanceTo(stationPosition)}
 get docking(){return this.stationDistance<8&&this.surge<.03&&this.speed<3}
 get altitude(){return this.pos.distanceTo(this.focus.p)-this.focus.r}
 get direction(){return forward.clone().applyQuaternion(this.rot)}
 aimAt(b=this.trial?.target||this.focus){
   this.manual()
   const goal=b.p.clone().sub(this.pos).normalize()
   this.align=Q().setFromUnitVectors(this.direction,goal).multiply(this.rot)
   this.aimBody=b;this.lastBearing=goal
 }
 jump(b){
  if(!b||this.warp||this.charge<.999) return false
  this.orbit=this.trial=null
  const dest=approach(b)
  const delta=dest.pos.clone().sub(this.pos)
  const heading=delta.length()>1?delta.clone().normalize():this.direction
  this.warp={b,t:0,u:0,d:delta.length(),start:this.pos.clone(),delta,dest,initial:this.rot.clone(),axis:Q().setFromUnitVectors(this.direction,heading).multiply(this.rot),phase:0,fx:0}
  this.align=null;this.throttle=0;this.charge=0
  this.event('jump',b)
  return true
 }
 cancel(){
  if(!this.warp||this.warp.t>=2.5)return false
  this.charge=.78;this.warp=null;this.event('cancel');return true
 }
 jumpStep(dt){
  const w=this.warp
  w.t=Math.min(jumpTime,w.t+dt)
  for(const cue of [2.5,6.6,jumpTime]) if(Math.abs(w.t-cue)<1e-9)w.t=cue
  const t=w.t
  this.vel.multiplyScalar(Math.exp(-4*dt));this.omega.multiplyScalar(Math.exp(-6*dt))
  this.surge=damp(this.surge,0,6,dt);this.thrust=damp(this.thrust,0,5,dt)
  w.fx=smooth(t,1.3,3.2)*(1-smooth(t,6.55,8.2))
  const next=t<2.5?0:t<6.6?1:2
  if(w.phase!==next){w.phase=next;this.event(next===1?'engage':'exit',w.b)}
  const s=clamp((t-2.5)/4.2,0,1)
  w.u=s*s*s*(10+s*(6*s-15))
  this.rot.copy(w.initial).slerp(w.axis,smooth(t,0,2.75)).slerp(w.dest.rot,smooth(t,3.7,6.55))
  this.pos.copy(w.start).addScaledVector(w.delta,w.u)
  if(w.u>.5)this.focus=w.b
  if(t>=jumpTime){
   this.place(w.b);this.energy=1;this.charge=.5
   this.event('arrive',w.b)
  }
 }
 update(dt,input={}){
  // Sub-steps keep very close approaches safe even on slow displays.
  while(dt>1e-8){
   const d=Math.min(dt,1/90);dt-=d;this.elapsed+=d
   this.charge=this.warp?0:Math.min(1,this.charge+d*.23)
   if(this.warp){this.jumpStep(d);continue}
   if(this.orbit){
     if(input.forward||input.side||input.up||input.boost||input.brake||input.pitch||input.yaw||input.roll||this.throttle)this.manual()
     else if(!this.orbit.active){
       this.fly(d,{brake:true})
       if(this.speed<=.5)this.orbit=new Orbit(this)
       continue
     }else if(!this.orbit.advance(this,d,stationPosition,bodies,minimumAltitude)){
       this.orbit=null;this.event('conflict')
       continue
     }else continue
   }
   this.fly(d,input)
   if(this.trial){
     const signal=this.trial.step(this.pos,d)
     if(signal){
       this.align=null
       if(signal==='finish'){this.throttle=0;this.thrust=0}
       this.event(signal,this.trial)
     }
     if(this.trial.complete&&this.trial.progress>4.35)this.trial=null
   }
  }
 }
 fly(dt,i){
  const {pitch=0,yaw=0,roll=0,forward=0,side=0,up=0,boost=false,brake=false}=i
  if(pitch||yaw||roll)this.align=null
  if(this.align){
   this.rot.slerp(this.align,1-Math.exp(-3.6*dt));this.omega.multiplyScalar(Math.exp(-10*dt))
   
  }else{
   const gain=1-this.surge*.43
   const bend=(v,target,r)=>damp(v,target*r*gain,target?5.15:8.4,dt)
   this.omega.set(bend(this.omega.x,pitch,1.12),bend(this.omega.y,yaw,1.22),bend(this.omega.z,roll,1.61))
   this.rot.multiply(fromEuler(this.omega.x*dt,this.omega.y*dt,this.omega.z*dt)).normalize()
  }
  if(brake||forward)this.throttle=0
  const boosting=boost&&!brake&&this.energy>.001&&!this.exhausted
  this.energy=clamp(this.energy+dt*(boosting?-.138:.084),0,1)
  if(this.energy<.01)this.exhausted=true
  if(this.energy>.23)this.exhausted=false
  this.surge=damp(this.surge,Number(boosting),boosting?2.4:3.7,dt)
  this.braking=damp(this.braking,+brake,8,dt)
  const f=boosting?1:forward||this.throttle
  this.thrust=damp(this.thrust,brake?0:f,3.4,dt)
  const local=V(side*.68,up*.63,-f*(f<0?.72:1))
  if(local.length()>1)local.normalize()
  const axis=local.applyQuaternion(this.rot)
  // Low-range thrust is continuous through the harbour boundary. It never
  // clips a coasting velocity. Boost always provides full escape authority.
  const gap=this.stationDistance,harbour=1-smooth(gap,8,38)
  const localLimit=.22+1.72*smooth(gap,1,3.55)
  const training=this.trial&&!this.trial.complete
  const cruise=training?1.15:mix(148,localLimit,harbour)
  if(brake)this.vel.multiplyScalar(Math.exp(-dt*(3.9+harbour*1.7)))
  else if(this.assist){
   const target=axis.multiplyScalar(mix(cruise,training?2.55:1338,this.surge))
   this.vel.lerp(target,1-Math.exp(-dt*(training?3.4:boosting?1.2:f||side||up?.84+harbour*.78:.57+harbour*1.08)))
  }else{
   this.vel.addScaledVector(axis,dt*(training?1.17+this.surge*1.56:104*cruise/148+this.surge*540))
   this.vel.clampLength(0,training?2.55:1360)
  }
  if(this.vel.length()<.005)this.vel.set(0,0,0)
  // A boost can cover more than the whole station in one sub-step. Use the
  // swept line rather than testing only the new position for penetration.
  let hit=false
  const length=this.speed*dt
  if(gap<=clearance+length){
    const origin=this.pos.clone().sub(stationPosition)
    const dir=this.vel.clone().normalize()
    const b=origin.dot(dir),c=gap*gap-clearance*clearance,disc=b*b-c
    if(c<0||b<0&&disc>=0&&-b-Math.sqrt(disc)<=length){
      const entry=c<=0?0:Math.max(0,-b-Math.sqrt(disc))
      const n=origin.addScaledVector(dir,entry).normalize()
      if(!n.lengthSq())n.copy(vecY)
      this.pos.copy(stationPosition).addScaledVector(n,clearance+.0000001)
      dt*=1-entry/Math.max(length,1e-12)
      this.vel.addScaledVector(n,-Math.min(0,this.vel.dot(n)))
      this.throttle=0
      if(!this.nearStation)this.event('station')
      hit=true
    }
  }
  this.nearStation=hit||this.nearStation&&gap<clearance+.025
  this.pos.addScaledVector(this.vel,dt)
  let limit=false,min=Infinity
  for(const body of bodies){
    const dist=this.pos.distanceTo(body.p)
    if(dist<min){this.focus=body;min=dist}
    const safe=body.r+minimumAltitude(body)
    if(dist>=safe)continue
    const n=this.pos.clone().sub(body.p).normalize()
    if(n.lengthSq()<.5)n.copy(vecY)
    this.pos.copy(body.p).addScaledVector(n,safe)
    this.vel.addScaledVector(n,-Math.min(0,this.vel.dot(n)))
    this.throttle=0;limit=true
  }
  if(limit&&!this.nearLimit)this.event('shield',this.focus)
  this.nearLimit=limit
  if(this.align){
    const bearing=this.aimBody.p.clone().sub(this.pos).normalize()
    const correction=Q().setFromUnitVectors(this.lastBearing,bearing)
    this.rot.premultiply(correction).normalize()
    this.align.premultiply(correction).normalize()
    this.lastBearing=bearing
    if(this.rot.angleTo(this.align)<.001){this.rot.copy(this.align);this.align=null}
  }
 }
}
