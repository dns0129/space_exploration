import test from 'node:test'
import assert from 'node:assert/strict'
import {Flight,stationPosition,clearance} from '../src/flight.js'
import {V} from '../src/common.js'

test('An ordinary departure gives time to fly past the relay and then accelerates',()=>{
 const f=new Flight(),x=f.pos.clone()
 assert.ok(f.docking)
 f.update(2,{forward:1})
 assert.ok(f.speed<2.001&&f.speed>1.3)
 assert.ok(f.pos.distanceTo(x)<3.25)
 f.update(20,{forward:1})
 assert.ok(f.speed>135&&!f.docking)
})
test('Boost is available from rest inside the harbour',()=>{
 const f=new Flight()
 f.update(2,{forward:1,boost:true})
 assert.ok(f.stationDistance>400&&f.speed>800)
})
test('The relay safety envelope stops a centreline boost even between substeps',()=>{
 for(const hz of [12,24,60,90,165,240]){
   let hits=0
   const f=new Flight(key=>{if(key==='station')hits++})
   f.assist=false
   const delta=stationPosition.clone().sub(f.pos)
   f.rot.setFromUnitVectors(f.direction,delta.normalize())
   f.vel.copy(delta).multiplyScalar(1360)
   for(let i=0;i<hz;i++)f.update(1/hz,{boost:true})
   assert.ok(f.stationDistance>=clearance-1e-6&&f.stationDistance<clearance+.001)
   assert.ok(f.speed<.003)
   assert.equal(hits,1)
   f.update(3,{forward:-1})
   assert.ok(f.stationDistance>clearance+.3)
 }
})
test('A safe high speed parallel pass keeps its momentum',()=>{
 const f=new Flight()
 f.assist=false
 f.pos.copy(stationPosition).add(V(0,clearance+.002,7.12))
 f.vel.set(0,0,-1200)
 f.update(.1)
 assert.equal(f.speed,1200)
 assert.ok(f.stationDistance>112)
})
