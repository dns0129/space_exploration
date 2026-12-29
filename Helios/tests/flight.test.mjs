// CPU-only checks. Run with node --test tests/flight.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { Vector3 } from 'three'
import { Flight, approach, AU, bodies, byId, earth, jumpTime, minimumAltitude } from '../src/flight.js'

// A double at Neptune has an ulp close to 0.5 mm when distances use km.
const positionalTolerance = 2e-6
function close(x, y, epsilon, label) {
  assert.ok(Math.abs(x-y) <= epsilon, `${label}: ${x} != ${y} (±${epsilon})`)
}
function finiteFlight(f) {
  for (const object of [f.pos, f.vel, f.rot, f.omega, f.direction]) {
    assert.ok(object.toArray().every(Number.isFinite))
  }
  close(f.rot.length(), 1, 1e-9, 'unit attitude')
  close(f.direction.length(), 1, 1e-9, 'unit forward vector')
  for (const x of [f.charge, f.energy, f.surge]) assert.ok(x >= 0 && x <= 1)
  if (!f.warp) assert.ok(f.altitude >= minimumAltitude(f.focus) - positionalTolerance, f.focus.name)
}
function advance(f, seconds, hz, input) {
  const n=Math.floor(hz*seconds)
  for (let i=0;i<n;i++) f.update(1/hz, input)
  f.update(seconds-n/hz, input)
}
function hasArrived(f,b) {
  finiteFlight(f)
  assert.equal(f.warp, null)
  assert.equal(f.focus, b)
  const a=approach(b)
  close(f.pos.distanceTo(a.pos),0,positionalTolerance,b.id+' insertion point')
  close(f.rot.angleTo(a.rot),0,1e-6,b.id+' arrival attitude')
  assert.equal(f.speed, 0)
  assert.equal(f.omega.length(), 0)
  assert.equal(f.throttle, 0)
  const toward=b.p.clone().sub(f.pos).normalize()
  assert.ok(toward.angleTo(f.direction)<Math.PI/4,b.id+' within field of view')
}

test('All eight planets and both moons have independent coordinates and local textures', () => {
  assert.equal(new Set(bodies.map(b=>b.id)).size,bodies.length)
  for (const id of ['mercury','venus','earth','mars','jupiter','saturn','uranus','neptune','moon','io']) {
    const body=byId[id]
    assert.ok(body && body.r>0,id)
    assert.ok(existsSync(new URL('../public/assets/'+body.file,import.meta.url)),body.file)
    if(!body.parent) close(body.p.length()/AU,body.dist,1e-9,id+' orbital radius')
  }
  close(earth.p.distanceTo(byId.moon.p),384400,1e-5,'lunar orbit')
  close(byId.jupiter.p.distanceTo(byId.io.p),421700,1e-5,'Io orbit')
  assert.ok(byId.saturn.rings)
})

test('Cold start faces Earth and remains at rest with no inputs', () => {
  const f=new Flight()
  hasArrived(f,earth)
  assert.equal(f.assist,true)
  f.update(15)
  hasArrived(f,earth)
})

test('All directed routes settle at their requested body, including after long-frame updates',()=>{
  const original=bodies.map(b=>b.p.toArray())
  for(const start of bodies)for(const b of bodies){
    if(start===b)continue
    const events=[],f=new Flight((type,body)=>events.push([type,body?.id]))
    f.place(start)
    f.throttle=.2
    f.update(.3,{yaw:-.4,roll:.7,forward:.9})
    assert.equal(f.jump(b),true)
    assert.equal(f.jump(earth),false)
    assert.equal(f.charge,0)
    f.update(jumpTime)
    assert.deepEqual(events.map(e=>e[0]),['jump','engage','exit','arrive'])
    assert.equal(events.at(-1)[1],b.id)
    hasArrived(f,b)
    assert.equal(f.jump(start),false)
    f.update(3)
    assert.equal(f.jump(start),true)
  }
  assert.deepEqual(bodies.map(b=>b.p.toArray()),original,'Do not mutate navigation records')
})

test('Each warp phase fires once at the same instant across frame rates',()=>{
  for(const hz of [10,30,60,90,120,144,165,240]){
    const events=[],f=new Flight(type=>events.push(type))
    assert.equal(f.jump(byId.neptune),true)
    advance(f,2.5,hz)
    assert.equal(f.warp.phase,1,'engagement at '+hz+'Hz')
    assert.equal(f.cancel(),false)
    advance(f,4.1,hz)
    assert.equal(f.warp.phase,2,'braking at '+hz+'Hz')
    advance(f,jumpTime-6.6,hz)
    hasArrived(f,byId.neptune)
    assert.deepEqual(events,['jump','engage','exit','arrive'])
  }
})

test('Pre-engagement cancellation leaves the ship in place and recharges the drive',()=>{
  const events=[],f=new Flight(type=>events.push(type)),start=f.pos.clone()
  assert.equal(f.jump(null),false)
  assert.equal(f.cancel(),false)
  assert.equal(f.jump(byId.mars),true)
  f.update(2.49,{boost:true})
  assert.equal(f.cancel(),true)
  assert.equal(f.cancel(),false)
  assert.equal(f.focus,earth)
  assert.equal(f.warp,null)
  assert.ok(f.pos.equals(start))
  assert.deepEqual(events,['jump','cancel'])
  assert.equal(f.jump(byId.moon),false)
  f.update(2)
  assert.equal(f.jump(byId.moon),true)
})

test('Warp progress is monotonic and unaffected by opposing flight controls',()=>{
  const f=new Flight(),b=byId.neptune
  f.jump(b)
  let d=Infinity,u=0
  for(let j=0;j<600 && f.warp;j++){
    f.update(Math.min(.016,jumpTime-f.warp.t),{pitch:1,yaw:1,roll:1,forward:-1,boost:true,brake:true})
    finiteFlight(f)
    if(!f.warp)break
    const w=f.warp,remaining=f.pos.distanceTo(w.dest.pos)
    assert.ok(remaining<=d+positionalTolerance)
    assert.ok(w.u>=u-1e-12 && w.u<=1+1e-12)
    assert.ok(w.fx>=0&&w.fx<=1)
    d=remaining;u=w.u
  }
  hasArrived(f,b)
})

test('Aim assist aligns to the target, handles a 180 degree turn and yields to manual input',()=>{
  for(const b of bodies){
    const f=new Flight()
    f.place(b)
    f.aimAt()
    f.update(4)
    const target=b.p.clone().sub(f.pos).normalize()
    assert.equal(f.align,null)
    close(f.direction.angleTo(target),0,1e-6,b.id)
    f.rot.setFromUnitVectors(new Vector3(0,0,-1),target.clone().negate())
    f.aimAt()
    f.update(5)
    close(f.direction.angleTo(target),0,1e-6,b.id+' antipodal turn')
    f.aimAt(earth)
    f.update(.1,{roll:.4})
    assert.equal(f.align,null)
  }
})

test('Aim assist follows the live bearing during a high-speed tangential pass',()=>{
  for (const b of [earth,byId.moon,byId.io,byId.mars]) for(const hz of [10,30,60,90,144,240]){
    const f=new Flight()
    f.place(b)
    f.assist=false
    const range=f.pos.distanceTo(b.p)
    const start=b.p.clone().sub(f.pos).normalize()
    f.vel.crossVectors(start,new Vector3(0,1,0)).setLength(1300)
    const v=f.vel.clone()
    f.aimAt()
    for(let j=0;j<3*hz && f.align;j++) f.update(1/hz)
    assert.equal(f.align,null,b.id+' should finish tracking within three seconds')
    finiteFlight(f)
    const live=b.p.clone().sub(f.pos).normalize()
    assert.ok(live.angleTo(start)>.12,'The ship has moved well off the initial bearing')
    // Lock can end mid-frame. Allow the free drift between lock completion and sampling.
    assert.ok(f.direction.angleTo(live)<v.length()/range/hz+1e-6,b.id+' bearing at '+hz+'Hz')
    close(f.vel.distanceTo(v),0,1e-9,'Tracking must not steer the velocity vector')
  }
})

test('Assisted release slows the ship, free flight preserves momentum as the pilot turns',()=>{
  const assist=new Flight(),drift=new Flight()
  drift.assist=false
  for(const f of [assist,drift])f.update(2,{forward:1})
  const v=drift.vel.clone(),initialSpeed=assist.speed
  assert.ok(initialSpeed>0 && drift.speed>0)
  assist.update(3)
  drift.update(3,{yaw:.45,roll:-.1})
  assert.ok(assist.speed<initialSpeed*.25)
  close(drift.vel.distanceTo(v),0,1e-9,'inertial velocity')
  assert.ok(drift.direction.angleTo(v)>1)
  for(const f of [assist,drift]){
    f.throttle=.8
    f.update(4,{forward:1,boost:true,brake:true})
    assert.equal(f.throttle,0)
    assert.ok(f.speed<.01)
  }
})

test('Lateral, vertical and reverse inputs act in ship coordinates after rotation',()=>{
  for(const b of [earth,byId.neptune,byId.moon]){
    for(const [key,axis] of [['side',[1,0,0]],['up',[0,1,0]],['forward',[0,0,-1]]]){
      for(const sign of [-1,1]){
        const f=new Flight()
        f.place(b)
        f.update(.3,{[key]:sign})
        assert.ok(f.speed>0)
        const expected=new Vector3(...axis).applyQuaternion(f.rot).multiplyScalar(sign)
        close(f.vel.angleTo(expected),0,1e-6,b.id+' '+key)
      }
    }
  }
})

test('Boost drains the reserve, switches off safely and is available after recovery',()=>{
  const f=new Flight()
  f.place(byId.neptune)
  f.update(3,{boost:true})
  assert.ok(f.energy<.9&&f.speed>200)
  f.update(5,{boost:true})
  assert.ok(f.energy<.23&&f.surge<.5)
  f.update(14,{brake:true})
  assert.equal(f.energy,1)
  f.update(1,{boost:true})
  assert.ok(f.surge>.5)
})

test('Approach protection prevents a high-speed impact without cancelling tangential speed',()=>{
  for(const b of bodies){
    const events=[],f=new Flight(type=>events.push(type))
    f.place(b)
    f.assist=false
    const normal=f.direction.negate(),tangent=new Vector3(1,0,0).applyQuaternion(f.rot)
    f.pos.copy(b.p).addScaledVector(normal,b.r+minimumAltitude(b)+1)
    f.vel.copy(normal).multiplyScalar(-1320).addScaledVector(tangent,42)
    f.update(.45)
    finiteFlight(f)
    assert.equal(f.focus,b)
    assert.ok(f.vel.dot(normal)>-.1)
    assert.ok(f.vel.dot(tangent)>40)
    assert.equal(events.filter(t=>t==='shield').length,1)
    f.pos.copy(b.p)
    f.vel.set(0,0,0)
    f.update(.1)
    finiteFlight(f)
    close(f.altitude,minimumAltitude(b),positionalTolerance,b.name+' centre recovery')
  }
})

test('A continuous inward burn at the altitude limit gives one warning, then allows retreat',()=>{
  const events=[],f=new Flight(type=>events.push(type))
  f.place(byId.moon)
  f.aimAt()
  f.update(3)
  f.update(7,{boost:true})
  finiteFlight(f)
  close(f.altitude,minimumAltitude(f.focus),positionalTolerance,'moon clearance')
  assert.deepEqual(events,['shield'])
  f.update(4,{forward:-1})
  assert.ok(f.altitude>minimumAltitude(f.focus)+10)
  assert.equal(f.nearLimit,false)
})

test('Coupled pitch, yaw, roll and acceleration stay consistent at 10–240 Hz',()=>{
  const states=[60,10,30,90,120,144,165,240].map(hz=>{
    const f=new Flight()
    advance(f,4,hz,{forward:1,pitch:.25,roll:.4,yaw:.18})
    finiteFlight(f)
    return f
  })
  for(const f of states.slice(1)){
    const ref=states[0]
    const travelled=ref.pos.distanceTo(approach(earth).pos)
    assert.ok(f.pos.distanceTo(ref.pos)<.005*travelled)
    assert.ok(f.vel.distanceTo(ref.vel)<.005*ref.speed)
    assert.ok(f.rot.angleTo(ref.rot)<.005)
  }
})
