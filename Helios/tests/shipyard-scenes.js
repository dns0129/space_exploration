import * as T from 'three'
import {buildHangar,buildShip} from '../src/shipyard.js'
import {Deck,shipPoint} from '../src/walk.js'
import {roomById} from '../src/location.js'
import {Flight,stationPosition} from '../src/flight.js'
import {Trial} from '../src/pilot.js'
import {buildRelay,relayOrigin} from '../src/shipyard/relay.js'
import {buildBeacons} from '../src/shipyard/beacons.js'
const check=(ok,what)=>{if(!ok)throw Error(what)}
function tris(root){
 let n=0
 root.traverse(child=>{
  if(!child.isMesh)return
  check(child.geometry.attributes.position.array.every(Number.isFinite),'invalid positions')
  n+=(child.geometry.index?child.geometry.index.count/3:child.geometry.attributes.position.count/3)*(child.geometry.instanceCount??1)
 })
 return n
}
// Flood-fill from the corridor across the exact threshold used by Deck.can.
function routes(h){
 const room=roomById.hangar
 const deck=new Deck(new T.Scene(),{},null)
 deck.cache.set('hangar',h)
 const seen=new Set(),queue=[[0,21.5]],goals=h.actions.map(()=>Infinity)
 function can(x,z){
  if(z>22)return false
  const pt=shipPoint(room,x,z)
  return deck.can(pt.x,pt.z)
 }
 for(let i=0;i<queue.length;i++){
  const [x,z]=queue[i]
  if(seen.has(x+'/'+z)||!can(x,z))continue
  seen.add(x+'/'+z)
  h.actions.forEach((a,j)=>{goals[j]=Math.min(goals[j],Math.hypot(x-a.x,z-a.z))})
  for(const d of [-.5,.5])queue.push([x+d,z],[x,z+d])
 }
 check(can(0,18.12),'spawn point blocked')
 check(!can(2.56,-.35)&&!can(2.56,6.81),'cannot walk on safety pad')
 check(!can(0,-19.61)&&!can(2,20.84),'no escape through walls')
 check(can(0,20.84)&&can(0,21.34),'must fit through ship entrance')
 for(let j=0;j<h.actions.length;j++){
  const a=h.actions[j]
  check(!can(a.x,a.z),'solid control panel '+j)
  check(goals[j]<a.range-.25,'must be able to reach '+j)
 }
 return {gridPoints:seen.size,nearest:goals}
}
// At every step, test the solid body and landing gear in hangar coordinates.
function dynamics(h){
 const craft=h.root.getObjectByName('EX-03'),sled=h.root.getObjectByName('H-09 / cargo lift')
 const gear=h.root.getObjectByName('EX-03 / landing gear')
 const [shuttle,cargo]=h.actions
 const liftPlumes=craft.getObjectsByProperty('name','EX-03 / lift jet')
 const aftPlumes=craft.getObjectsByProperty('name','EX-03 / aft jet')
 const allFiring=group=>group.every(o=>o.visible)
 const noneFiring=group=>group.every(o=>!o.visible)
 check(liftPlumes.length===4&&aftPlumes.length===2,'shuttle has four lift jets and two axial jets')
 check(noneFiring(liftPlumes)&&noneFiring(aftPlumes),'shuttle jets idle')
 const liftLimits=new T.Box3().setFromObject(sled,true)
 check(liftLimits.min.z>-.439-2.395&&liftLimits.max.z<-.439+2.53,'lift clear of rear and front bars')
 check(liftLimits.min.x>-17.86,'lift clear of catwalk')

 const dt=1/30,start=craft.position.clone()
 let maxGate=0,minGate=100,maxY=0,steps=0
 const v=new T.Vector3()
 check(shuttle.label()==='放飞穿梭机'&&cargo.label()==='升起货运平台','initial actions')
 shuttle.run();cargo.run()
 for(let pass=0;pass<2;pass++){
  for(let i=0;i<=262;i++){
   h.update(steps++*dt,dt,{x:0,y:1.64,z:18})
   const phase=pass?1-(i+1)*dt/8.3:(i+1)*dt/8.3
   if(phase>.085&&phase<.205){
    check(allFiring(liftPlumes)&&noneFiring(aftPlumes),'vertical ignition precedes aft ignition')
    check(gear.visible&&gear.scale.y===1,'gear down at take-off and landing')
   }
   if(phase>.397&&phase<.42)check(!gear.visible&&allFiring(liftPlumes),'gear up at hover')
   if(phase>.5&&phase<.571)check(allFiring(aftPlumes)&&allFiring(liftPlumes),'continuous transfer of thrust')
   if(phase>.74&&phase<.97)check(allFiring(aftPlumes)&&noneFiring(liftPlumes),'aft jets clear of gate')
   if(i===31){shuttle.run();cargo.run()}
   if(i===147)check(pass?sled.position.y<.06:sled.position.y>6.06,'cargo endpoint')
   craft.updateMatrixWorld(true)
   if(!craft.visible||craft.position.z<-30)continue
   craft.traverse(o=>{
    const attr=o.geometry?.getAttribute('position')
    if(!attr||!o.isMesh||!o.geometry.attributes.coating||!o.visible||!o.parent.visible)return
    for(let j=0;j<attr.count;j++){
      v.fromBufferAttribute(attr,j).applyMatrix4(o.matrixWorld)
      if(v.z<-19.23&&v.z>-21.42){maxGate=Math.max(maxGate,v.y);minGate=Math.min(minGate,v.y)}
      maxY=Math.max(maxY,v.y)
      if((v.x-2.56)**2+(v.z+.35)**2>7.91**2)check(v.y>2.5,'low shuttle outside pad')
    }
   })
  }
  if(pass===0){
   check(!craft.visible&&shuttle.label()==='召回穿梭机','departure complete')
   check(gear.position.y>1.6&&!gear.visible,'gear retracted')
   check(cargo.label()==='降下货运平台','lift up')
   shuttle.run();cargo.run()
  }else{
   check(craft.visible&&craft.position.distanceTo(start)<.007,'recall complete')
   check(gear.scale.y===1&&gear.visible&&noneFiring(liftPlumes)&&noneFiring(aftPlumes),'gear extended, jets off')
   check(cargo.label()==='升起货运平台','lift reset')
  }
 }
 check(maxY<10.19,'clear crane and gantries')
 check(maxGate>7&&maxGate<10&&minGate>3.4,'clear gate')
 // Exercise the same reduced physics step as the software renderer. A
 // complete round trip should still take two 8.3-second scene intervals.
 let lowClock=(steps-1)*dt
 for(let j=0;j<2;j++){
  shuttle.run()
  for(let i=0;i<22;i++)h.update(lowClock+=.39,.137,{x:0,y:1.64,z:18})
  check(craft.visible===!!j,'low frame rate dispatch and recall')
 }
 return {steps,maxGate,minGate,maxY}
}
// Validate FrameCache's assumed maximum radius and rim velocity.
function relay(flight){
 const station=buildRelay()
 const total=tris(station.root)
 check(total<60000&&relayOrigin===stationPosition,'station triangle budget and collision origin')
 station.move(0,flight.pos)
 check(station.root.visible,'station visible near Earth')
 const p=station.root.position.clone(),v=new T.Vector3()
 let radius=0,speed=0
 const initial=[]
 function scan(step){
   station.root.updateMatrixWorld(true)
   let n=0
   station.root.traverse(o=>{
    if(!o.isMesh)return
    const attr=o.geometry.getAttribute('position')
    for(let j=0;j<attr.count;j++){
      v.fromBufferAttribute(attr,j).applyMatrix4(o.matrixWorld).sub(p)
      radius=Math.max(radius,v.length())
      if(!step)initial.push(v.clone())
      else speed=Math.max(speed,initial[n].distanceTo(v)*1000/step)
      n++
    }
   })
 }
 scan(0);station.move(.1,flight.pos);scan(.1)
 check(radius<.69&&speed<20,'station stays within sky cache assumptions')
 station.move(2,stationPosition.clone().addScalar(280))
 check(!station.root.visible,'station distance culling')
 return {total,radius,speed}
}
// Use the same gate orientations and offsets as the playable course.
function training(flight){
 const course=buildBeacons(),ship=flight.pos.clone()
 const {gates}=new Trial(ship)
 check(gates.length===8,'flight trial length')
 const count=()=>course.root.children.filter(g=>g.visible).length
 const [previous,current]=course.root.children
 const triangles=tris(current)
 const axis=new T.Vector3(0,0,-1)
 check(triangles<12000,'beacon budget')
 for(const mesh of current.children){
  const p=mesh.geometry.attributes.position
  for(let i=0;i<p.count;i++)check(Math.hypot(p.getX(i),p.getY(i))>528,'gate aperture unobstructed')
 }
 for(let i=0;i<=8;i++){
  const target=gates[i]
  if(i>0)ship.copy(gates[i-1].p).addScaledVector(gates[i-1].normal,.09)
  course.update(i,ship,gates,i,.04)
  check(count()===Math.min(3,8-i)+Number(i>0),'visible ring count '+i)
  if(target){
   check(current.position.distanceTo(target.p.clone().sub(ship))<.0000001,'camera relative gate')
   check(axis.clone().applyQuaternion(current.quaternion).distanceTo(target.normal)<.0000001,'gate orientation')
  }
  if(i>0){
    const u=previous.children[0].material.uniforms
    check(u.passed.value===1&&u.alpha.value===1,'green crossing')
    course.update(i+.75,ship,gates,i,.79)
    check(u.alpha.value<1&&u.alpha.value>0,'green fade')
    course.update(i+1.5,ship,gates,i,1.50)
    check(!previous.visible,'hide after crossing')
  }
 }
 check(!count(),'no residue after completion')
 return {triangles,checked:8}
}
// Each active control jet must produce torque in the commanded direction.
function reaction(ship,flight){
 const jets=ship.root.getObjectByName('HELIOS / reaction control')
 const channels=jets.geometry.getAttribute('fire')
 const normals=jets.geometry.getAttribute('axis')
 const origins=jets.geometry.getAttribute('origin')
 const n=new T.Vector3(),p=new T.Vector3()
 function inspect(axis,sign){
   let peak=0
   for(let j=0;j<channels.count;j++){
    n.fromBufferAttribute(normals,j)
    p.fromBufferAttribute(origins,j)
    const value=channels.getX(j)
    check(Number.isFinite(value)&&value>=0&&value<=1,'valid RCS power')
    if(value<.034)continue
    const torque=n.cross(p)
    check(torque[axis]*sign>0,'correct RCS torque')
    peak=Math.max(peak,value)
   }
   check(peak>.6,'RCS response')
 }
 let time=0
 const tick=()=>{for(let j=0;j<16;j++)ship.update(time+=1/30,1/30,flight)}
 for(const axis of ['x','y','z'])for(const sign of [-1,1]){
  flight.omega.setScalar(0);flight.omega[axis]=sign*1.44
  tick();inspect(axis,sign)
 }
 flight.omega.setScalar(0);flight.thrust=-1
 tick()
 let braking=0
 for(let j=0;j<channels.count;j++)if(channels.getX(j)>.5&&normals.getZ(j)===-1)braking++
 check(braking===2,'braking jets')
 flight.thrust=0;tick()
 check(!jets.visible,'idle RCS costs no draw')
 return channels.count
}
window.check=()=>{
 const ship=buildShip(),flight=new Flight(),h=buildHangar()
 ship.update(0,.04,flight)
 const main=ship.root.children.findLast(c=>c.geometry?.attributes?.coating)
 const span=new T.Box3().setFromObject(main).getSize(new T.Vector3())
 check(Math.abs(span.z-240)<.23&&Math.abs(span.x-120)<1.4,'hull dimensions')
 const total=tris(ship.root)
 check(total<250000,'ship triangle budget')
 const plumes=ship.root.children.filter(c=>c.name==='HELIOS / plasma')
 check(plumes.length===4,'thruster count')
 const controls=reaction(ship,flight)
 const idle=plumes[0].scale.y
 flight.thrust=flight.surge=1;ship.update(1,.1,flight)
 check(plumes.every(p=>p.scale.y>idle*3),'thrust response')
 const peak=plumes[0].scale.y
 flight.warp={fx:1};ship.update(2,.1,flight)
 check(plumes[0].scale.y>peak,'warp response')
 return {shipTriangles:total,controls,station:relay(flight),training:training(flight),hangarTriangles:tris(h.root),span:span.toArray(),animation:dynamics(h),route:routes(h)}
}
