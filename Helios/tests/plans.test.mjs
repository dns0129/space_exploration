import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight,bodies,byId,earth} from '../src/flight.js'
import {Trial,clockText} from '../src/pilot.js'
import {V} from '../src/common.js'

test('Orbit holds altitude and frames all destinations including both moons',()=>{
 for(const b of bodies){
   const f=new Flight()
   f.place(b)
   const alt=f.altitude
   assert.equal(f.cruise(),true)
   for(let j=0;j<9;j++){
     f.update(6)
     assert.equal(f.focus,b)
     assert.ok(f.orbit?.active)
     assert.ok(Math.abs(f.altitude-alt)<1e-5)
     assert.ok(f.direction.angleTo(b.p.clone().sub(f.pos))<.25)
   }
   f.update(.12,{side:.25});assert.equal(f.orbit,null)
 }
})
test('Orbit decelerates a fast entry and a jump supersedes guidance',()=>{
 const f=new Flight()
 f.update(2.5,{boost:true})
 f.cruise()
 assert.ok(!f.orbit.active)
 f.update(5)
 assert.ok(f.orbit?.active)
 assert.ok(f.jump(byId.io))
 assert.equal(f.orbit,null);assert.equal(f.cruise(),false)
 assert.equal(f.startTrial(),false)
})
test('A missed gate is not scored and its centre can be recovered',()=>{
 const t=new Trial(V())
 t.step(V(2,0,-4),1)
 assert.equal(t.index,0)
 t.step(V(1,1,-3),.3)
 assert.equal(t.index,0)
 t.step(t.target.p,.3)
 assert.equal(t.index,1)
 assert.ok(t.started)
})
test('All eight beacons can be reached using only brake, aim and thrust commands',()=>{
 for(const hz of [15,30,60,144]){
  const signals=[],f=new Flight(s=>signals.push(s))
  f.place(byId.mars)
  f.startTrial()
  assert.equal(f.focus,earth);assert.equal(f.trial.index,0)
  f.update(4)
  assert.equal(f.trial.elapsed,0)
  for(let i=0;i<8;i++){
    f.aimAt()
    f.update(1.6,{brake:true})
    for(let j=0;j<hz*6&&f.trial.index===i;j++)f.update(1/hz,{forward:1})
    assert.equal(f.trial.index,i+1)
  }
  assert.equal(f.trial.complete,true)
  assert.deepEqual(signals,[...Array(7).fill('gate'),'finish'])
  assert.match(clockText(f.trial.elapsed),/^0:3[0-9]\.[0-9]{2}$/)
  f.update(5)
  assert.equal(f.trial,null)
 }
})
test('Route and clock reset on a new departure',()=>{
 const f=new Flight()
 f.startTrial();f.update(5,{forward:1});f.startTrial()
 assert.equal(f.trial.index,0)
 assert.equal(f.trial.started,false)
 assert.equal(f.trial.elapsed,0);assert.equal(clockText(78.492),'1:18.49')
 assert.ok(f.jump(byId.neptune))
 assert.equal(f.trial,null)
})
