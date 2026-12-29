import {V,Q,vecY,vecX,smooth,damp,clamp,TAU} from './common.js'

// Kilometres about the berth, inside its precision manoeuvring volume.
// Two easy gates lead into a gentle starboard arc, with a dip under the arrays.
const route=[
 [0,0,-2.73],[-.51,.28,-5.95],[.11,.76,-8.81],[2.49,.88,-10.36],
 [5.11,.38,-9.11],[6.21,-.4,-6.44],[5.56,-.85,-3.38],[3.42,-.14,-1.41]
]
export const clockText=n=>{
 const c=Math.floor(n*100)
 return Math.floor(c/6000)+':'+String(Math.floor(c/100)%60).padStart(2,'0')+'.'+String(c%100).padStart(2,'0')
}
export class Trial{
 constructor(origin){
   this.gates=route.map((a,i)=>{
     const x=route[i+1]||a,y=route[i-1]||[0,0,0]
     const normal=V(...x).sub(V(...y)).normalize()
     return {p:origin.clone().add(V(...a)),normal}
   })
   this.index=0;this.elapsed=0;this.progress=2
   this.last=origin.clone();this.started=false
 }
 get target(){return this.gates[this.index]}
 get complete(){return this.index===this.gates.length}
 step(p,dt){
   this.progress+=dt
   if(!this.target)return
   const {normal:n,p:center}=this.target
   if(!this.started)this.started=this.last.distanceToSquared(p)>1e-13
   if(this.started)this.elapsed+=dt
   const a=this.last.clone().sub(center),b=p.clone().sub(center)
   this.last.copy(p)
   const z0=a.dot(n),z1=b.dot(n)
   const crossed=z0*z1<=0&&Math.abs(z0-z1)>1e-9
   // Count a swept crossing of the aperture in either direction. A centre
   // volume also allows recovery after a miss with an edge-on approach.
   if(crossed&&a.lerp(b,z0/(z0-z1)).lengthSq()<=.64**2||b.lengthSq()<.17**2){
    this.index++;this.progress=0
    return this.complete?'finish':'gate'
   }
 }
}

export class Orbit{
 constructor(f){
  this.body=f.focus
  this.radius=f.pos.distanceTo(f.focus.p)
  this.radial=f.pos.clone().sub(f.focus.p).normalize()
  this.axis=vecY.clone().applyQuaternion(f.rot).projectOnPlane(this.radial)
  if(this.axis.lengthSq()<.001)this.axis.copy(vecX).applyQuaternion(f.rot).projectOnPlane(this.radial)
  this.axis.normalize()
  // Initially sweep toward the day side. Keep the projected horizon level
  // relative to the pilot, including entries that begin with roll applied.
  if(V().crossVectors(this.axis,this.radial).dot(f.pos)>0)this.axis.negate()
  const frame=V(this.body.rings?-.065:-.206,.032,-1).normalize().applyQuaternion(f.rot)
  this.attitude=Q().setFromUnitVectors(frame,this.radial.clone().negate()).multiply(f.rot)
  this.original=f.rot.clone()
  this.phase=0;this.t=0;this.active=true
 }
 advance(f,dt,station,bodies,limit){
  this.t+=dt
  const speed=Math.min(this.radius*.046,996)*smooth(this.t,.35,4.7)
  const angle=speed*dt/this.radius
  this.phase=(this.phase+angle)%TAU
  const rot=Q().setFromAxisAngle(this.axis,this.phase)
  const pos=this.radial.clone().applyQuaternion(rot).multiplyScalar(this.radius).add(this.body.p)
  // Exit automatic control before entering another body's exclusion zone.
  const d=f.pos.distanceTo(pos)
  if(pos.distanceTo(station)<1.08+d||bodies.some(b=>b!==this.body&&pos.distanceTo(b.p)<b.r+limit(b)+d)){
    f.vel.set(0,0,0);return false
  }
  f.pos.copy(pos)
  f.rot.copy(this.original).slerp(this.attitude,smooth(this.t,0,3.3)).premultiply(rot).normalize()
  const radial=pos.sub(this.body.p).normalize()
  f.vel.crossVectors(this.axis,radial).multiplyScalar(speed)
  f.thrust=damp(f.thrust,.114,3,dt);f.surge=damp(f.surge,0,6,dt)
  f.braking=damp(f.braking,0,7,dt);f.omega.multiplyScalar(Math.exp(-dt*8))
  f.energy=clamp(f.energy+.084*dt,0,1)
  return true
 }
}

