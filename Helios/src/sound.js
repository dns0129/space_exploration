import {asset,clamp} from './common.js'

// The pilot's gesture unlocks the audio graph. Mechanical loop pitch tracks actual acceleration.
export class Sound{
 constructor(settings){
  this.settings=settings;this.active=false
  this.buffers={};this.sources={}
 }
 unlock(){
  if(this.ac){if(this.ac.state==='suspended')this.ac.resume().catch(()=>{});return}
  if(!window.AudioContext)return
  try{
   const a=this.ac=new AudioContext({latencyHint:'interactive'})
   const limiter=a.createDynamicsCompressor()
   limiter.threshold.value=-9;limiter.ratio.value=4;limiter.connect(a.destination)
   this.bus=a.createGain();this.bus.gain.value=0;this.bus.connect(limiter)
   this.filter=a.createBiquadFilter();this.filter.type='lowpass';this.filter.frequency.value=18000;this.filter.connect(this.bus)
   this.active=true;this.adjust()
   for(const id of ['firstlight','drive','transit','hatch','latch','liftoff','immersion'])this.decode(id)
   const n=a.createBuffer(1,a.sampleRate*.4,a.sampleRate)
   const samples=n.getChannelData(0)
   for(let j=0;j<samples.length;j++)samples[j]=Math.random()*2-1
   this.n=n
  }catch(e){this.active=false}
 }
 async decode(id){
   try{
    const response=await fetch(asset(id+'.mp3'))
    const b=await this.ac.decodeAudioData(await response.arrayBuffer());this.buffers[id]=b
    if(id==='drive'||id==='firstlight')this.play(id,true,id==='drive'?.21:this.settings.music)
    else if(id==='transit'&&this.pending!=null)this.play('transit',false,.85,this.ac.currentTime-this.pending)
   }catch(e){console.warn('音效载入失败',id)}
 }
 play(id,loop=false,level=1,offset=0){
   if(!this.active||!this.buffers[id]||offset>this.buffers[id].duration)return
   this.stop(id)
   const a=this.ac,src=a.createBufferSource(),gain=a.createGain()
   src.buffer=this.buffers[id];src.loop=loop;src.connect(gain);gain.connect(this.filter)
   gain.gain.value=loop?0:level;gain.gain.setTargetAtTime(level,a.currentTime,.6);src.start(0,offset)
   this.sources[id]={src,gain}
 }
 stop(id){
  const obj=this.sources[id]
  if(!obj)return
  obj.gain.gain.setTargetAtTime(0,this.ac.currentTime,.045)
  obj.src.stop(this.ac.currentTime+.28);delete this.sources[id]
 }
 adjust(){
  if(!this.active)return
  this.bus.gain.setTargetAtTime(this.settings.mute?0:this.settings.volume,this.ac.currentTime,.05)
 }
 tick(pitch=816,length=.065,volume=.05,to=pitch*.85,delay=0){
   if(!this.active||this.settings.mute)return
   const a=this.ac,n=a.currentTime+delay,s=a.createOscillator(),gain=a.createGain()
   s.frequency.setValueAtTime(pitch,n);s.frequency.exponentialRampToValueAtTime(to,n+length)
   gain.gain.setValueAtTime(.0001,n);gain.gain.exponentialRampToValueAtTime(volume,n+.004);gain.gain.exponentialRampToValueAtTime(.0001,n+length)
   s.connect(gain);gain.connect(this.filter);s.start(n);s.stop(n+length+.01)
 }
 air(pitch=410,duration=.2,volume=.16){
   if(!this.active||this.settings.mute)return
   const a=this.ac,n=a.currentTime,src=a.createBufferSource(),g=a.createGain(),lp=a.createBiquadFilter()
   src.buffer=this.n;src.loop=true;lp.type='lowpass';lp.frequency.value=pitch;lp.frequency.exponentialRampToValueAtTime(120,n+duration)
   g.gain.value=.0001;g.gain.exponentialRampToValueAtTime(volume,n+.036);g.gain.exponentialRampToValueAtTime(.0001,n+duration)
   src.connect(lp);lp.connect(g);g.connect(this.filter);src.start();src.stop(n+duration+.04)
 }
 shot(id,volume=1,rate=1,pan=0,delay=0){
  const buffer=this.buffers[id]
  if(!buffer||!this.active||this.settings.mute)return
  const a=this.ac,src=a.createBufferSource(),level=a.createGain()
  src.buffer=buffer;src.playbackRate.value=rate
  level.gain.value=volume;src.connect(level)
  if(a.createStereoPanner){
    const p=a.createStereoPanner();p.pan.value=clamp(pan,-1,1)
    level.connect(p);p.connect(this.filter)
  }else level.connect(this.filter)
  src.start(a.currentTime+delay)
 }
 cue(name,pan=0){
  if(!this.active)return
  if(name==='hatch')this.shot('hatch',.62,1.21,pan)
  else if(name==='dive')this.shot('immersion',1.04,.88)
  else if(name==='surface')this.shot('immersion',.53,1.28)
  else if(name==='lift')this.shot('latch',1.3,.72,pan)
  else if(name==='launch'){
    this.shot('latch',1.05,.81,pan)
    this.shot('liftoff',1.68,.82,pan,.26)
    this.shot('liftoff',1.64,1.23,pan*.5,3.18)
  }else if(name==='land'){
    this.shot('liftoff',1.33,.66,pan)
    this.shot('latch',.88,.81,pan,7.43)
  }else if(name==='jump'){
   if(!this.buffers.transit)this.pending=this.ac.currentTime
   else this.play('transit',false,.83)
   this.tick(195,.55,.09,540)
  }else if(name==='cancel'){
    this.pending=null;this.stop('transit');this.tick(432,.33,.12,168);this.air(900,.45,.22)
  }else if(name==='exit'){this.tick(120,1.15,.14,28);this.air(3200,1.2,.32)}
  else if(name==='arrive'||name==='on'){this.tick(576,.32,.07,588);this.tick(960,.39,.053,960,.117)}
  else if(name==='seat'||name==='door'){this.air(1550,.64,.29);this.tick(148,.24,.15,57,.27)}
  else if(name==='step'){this.tick(102,.114,.079,35);this.air(834,.165,.12)}
  else if(name==='boost'){this.air(1150,.89,.4);this.tick(58,1.03,.11,160)}
  else if(name==='shield'||name==='station'||name==='error'){this.tick(269,.22,.07,162);this.tick(263,.22,.07,164,.144)}
  else if(name==='open'){this.tick(552,.13,.05,1167);this.air(1500,.22,.091)}
  else if(name==='close'){this.tick(660,.095,.05,325)}
  else if(name==='click')this.tick()
 }
 update(f,mode,swim,paused){
  if(!this.active)return
  const t=this.ac.currentTime,drive=this.sources.drive,music=this.sources.firstlight
  if(drive){
   drive.src.playbackRate.setTargetAtTime(.81+.48*Math.abs(f.thrust)+f.surge*.62+f.braking*.17,t,.18)
   drive.gain.gain.setTargetAtTime(mode==='walk'?.14:.234+.28*Math.abs(f.thrust)+.27*f.surge,t,.16)
  }
  if(music)music.gain.gain.setTargetAtTime(this.settings.music*(f.warp?.5:1),t,.48)
  this.filter.frequency.setTargetAtTime(swim?420:paused?1500:19000,t,.08)
 }
}
