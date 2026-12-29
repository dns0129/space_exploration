import {finishDock} from './finish.js'
import {smooth,clamp} from '../common.js'
import {Kit} from '../forge.js'
import {apron} from './apron.js'
import {dock} from './dock.js'
import {shuttle} from './shuttle.js'
import {pad,terminal,freight} from './transport.js'

export function buildHangar(sound){
 const k=new Kit('cabin')
 const floor=apron(k),gate=dock(k)
 const bounds=[[-22,-19.35,-21,21],[19.35,22,-21,21],[-22,22,-21,-19.203],[-22,-1.55,20.203,21],[1.55,22,20.203,21]]
 const parking=pad(k,2.56,-.35)
 for(let j=-7;j<=7;j++){
   const dz=j*1.0277
   const size=Math.sqrt(7.85**2-(Math.max(0,Math.abs(dz)-.391))**2)
   bounds.push([2.56-size,2.56+size,-.35+dz-.518,-.35+dz+.518])
 }
 const craft=shuttle();k.root.add(craft.root)
 const cargo=freight(k,bounds,gate.alert)
 const jobs=[]
 const actions=[]
 function control(x,z,angle,launch){
  const screen=terminal(k,x,z,angle,launch?'shuttle':'lift')
  bounds.push([x-1.012,x+1.012,z-.566,z+.566])
  const job={t:0,aim:false,active:false,duration:launch?8.3:4.2}
  const messages=launch?['放飞穿梭机','召回穿梭机','穿梭机正在离舰','穿梭机正在归航']:['升起货运平台','降下货运平台','货运平台正在上升','货运平台正在下降']
  const label=()=>messages[job.active?job.aim?2:3:job.aim?1:0]
  actions.push({x,z,range:3.45,label,run(){
    if(!job.active){job.aim=!job.aim;job.active=true;sound?.cue?.(launch?(job.aim?'launch':'land'):'lift',launch?.15:-.38)}
    return label()
  }})
  jobs.push((time,dt)=>{
   if(job.active){
    job.t=clamp(job.t+(job.aim?1:-1)*dt/job.duration,0,1)
    if(job.t===Number(job.aim))job.active=false
   }
   screen(job.t,job.aim,job.active)
   if(launch){
    const signal=job.active?.54+.373*Math.sin(time*7.2):0
    gate.t.value=time;gate.alert.value=signal
    floor.interlock.value=signal
    const hover=craft.update(time,job.t)
    parking(job.t,signal,craft.root,hover)
   }else cargo(smooth(job.t,0,1))
  })
 }
 control(-2.6,11.8,.294,true)
 control(-11.23,3.99,.631,false)
 const root=k.end()
 finishDock(root,gate.alert)
 root.name='H-09'
 // Walking uses a small capped physics step. Accumulate the scene clock for
 // machinery so that low frame rates do not stretch a launch into a minute.
 // Limit a single jump after a pause to preserve the visible ignition sequence.
 let previous=0
 const update=(time,dt)=>{
   const elapsed=Math.max(dt,Math.min(.48,time-previous))
   previous=time
   for(const job of jobs)job(time,elapsed)
 }
 update(0,0)
 return {root,bounds,actions,update}
}
