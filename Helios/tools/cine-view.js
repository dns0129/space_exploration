import * as T from 'three'
import {V,Q,fromEuler,clamp,mix,PI,smooth,geoText,path} from '../src/common.js'
import {Flight,approach,earth,byId,stationPosition} from '../src/flight.js'
import {cockpit,eye} from '../src/bridge.js'
import {lighting} from '../src/forge.js'
import {Space} from '../src/space.js'
import {Effects} from '../src/warp.js'
import {Optics} from '../src/optics.js'
import {Deck,shipPoint} from '../src/walk.js'
import {roomById} from '../src/location.js'
import {buildShip} from '../src/shipyard.js'
import {fps,clipAt} from './edit.js'

const r=new T.WebGLRenderer({alpha:false,powerPreference:'high-performance',antialias:false,stencil:false})
r.setClearColor(0x00030b,1);r.autoClear=false
const w=innerWidth,h=innerHeight
r.setSize(w,h,false)
const cam=new T.PerspectiveCamera(65,w/h,.035,670)
const optics=new Optics(r)
const f=new Flight()
const sound={cue(){},air(){}}
const state={flight:f,sound,room:'bridge',settings:{panorama:true,reduced:false},save(){},visited:new Set(),mode:'flight',swim:false}
const bridgeScene=new T.Scene(),outer=new T.Scene(),effects=new Effects()
const text=document.createElement('canvas');text.width=w;text.height=h
const g=text.getContext('2d',{alpha:false,willReadFrequently:true})
let sky,bridge,deck,hull,active,prev=0
const origin=approach(earth).pos
const loadAssets=new Promise((resolve,reject)=>{
 sky=new Space(r,1,f,t=>{if(t>=1)resolve()})
 sky.prepare(byId.saturn)
})
window.init=async()=>{
 await Promise.all([document.fonts.load('400 22px HeliosSC','远昼号'),document.fonts.load('500 18px Plex'),document.fonts.load('600 32px Space'),document.fonts.load('700 38px Orbit'),loadAssets])
 bridge=cockpit(false);bridgeScene.add(bridge.root)
 deck=new Deck(bridgeScene,state,bridge)
 hull=buildShip();outer.add(hull.root)
 await Promise.all(Object.values(sky.cache).map(t=>t.image?.decode?.().catch(()=>{})))
 return {w,h,hdr:optics.supportsHDR,max:r.capabilities.maxTextureSize}
}

// In a room the local negative z axis points at the panoramic observation port.
const rooms={
 lounge:     [[1.45,1.375,5.6],[-.97,1.679,3.37],  [0,1.7,-1],[0,1.52,-1.72],59,62],
 mess:       [[-2.45,1.44,4.91],[-.34,1.8,4.5],   [.56,1.52,-1.2],[.1,1.31,-.91],62,61],
 gym:        [[-1.43,1.325,5.29],[1.15,1.48,3.97],[.22,1.98,-1],[0,2,-.84],58,62],
 cryo:       [[.22,1.5,5.82],[.08,1.38,1.8],      [0,1.94,-2.9],[0,1.7,-2.5],59,63],
 garden:     [[-1.65,1.57,5.43],[1.46,1.76,4.13], [0,1.92,-1],[0,1.98,-1.38],60,63],
 pool:       [[-2.09,1.47,5.62],[1.83,2.245,4.24],[0,2.05,-.45],[0,2.16,-.52],61,65],
 tactical:   [[1.87,2.54,4.52],[-.62,2.44,3.98],   [0,1.96,-1.26],[0,1.94,-.31],56,57],
 conference: [[-1.63,2.14,5.45],[.41,2.03,3.4],    [0,2.23,-.56],[0,2.45,-.72],56,55],
 hangar:     [[-5.9,2.45,15.71],[-1.96,3.58,13.6],[1.41,2.83,-.356],[.02,5.91,-12],54,54]
}
const exterior={
 departure:[[-178,83,164],[-45,77,265], [0,5,8],[0,10,21],49,50],
 escape:[[78,34,180],[9,44,318], [0,5,14],[0,9,21],56,49],
 saturn:[[-39,63,248],[-122,71,338], [0,42,9],[0,42,6],49,48]
}
const point=(a,b,t)=>V(...a).lerp(V(...b),t)
function pose(params,t,transform){
 const [a,b,c,d,n,m]=params
 const v=point(a,b,t),goal=point(c,d,t)
 const convert=p=>{
   if(!transform)return p
   const v=shipPoint(transform,p.x,p.z);v.y=p.y;return v
 }
 cam.position.copy(convert(v));cam.lookAt(convert(goal));cam.fov=mix(n,m,t)
}
const keysOn=new Set(['gym','cryo','garden','pool','tactical','hangar'])
function change(id){
 active=id;prev=0
 state.mode='flight';state.swim=false
 deck.hide();state.room='bridge'
 f.place(id==='saturn'?byId.saturn:earth);f.charge=1;f.energy=1
 cam.zoom=1;cam.fov=65;cam.position.copy(eye);cam.rotation.set(0,0,0,'YXZ')
 cam.near=.035;cam.far=670
 if(id==='jump')f.jump(byId.saturn)
 else if(id==='spine'||rooms[id]){
   state.mode='walk'
   deck.go(id)
   const obj=deck.cache.get(id)
   if(keysOn.has(id))obj.actions[0].run()
   if(id==='mess')obj.actions[1].run()
 }else if(exterior[id]||id==='dawn'){
   state.mode='external';cam.near=.35
   if(exterior[id]){
    pose(exterior[id],.54)
    // Set a single attitude for the whole take. The camera can then orbit the hull freely.
    const q=id==='saturn'?fromEuler(.092,-.273,-.039):id==='escape'?fromEuler(.072,.077,-.065):fromEuler(.065,.078,-.039)
    f.rot.multiply(q).multiply(cam.quaternion.clone().invert())
   }
 }
}
function roomShot(id,u,t,step,time){
 const ob=deck.cache.get(id),ref=roomById[id]
 if(id==='spine'){
   cam.position.set(-.27+.4*u,1.53+.19*u,5.83+14.4*u)
   cam.lookAt(.1,1.83,26);cam.fov=66
 }else{
   pose(rooms[id],u,ref)
   if(id==='hangar'){
     cam.lookAt(.6-1.87*(1-u),2.3+3.51*smooth(u,0,.57),98.52+12*smooth(u,.58,1))
   }
 }
 const face=cam.quaternion.clone(),here=cam.position.clone(),fov=cam.fov
 deck.pos.copy(here)
 // The same door proximity sensors, lights, simulation and equipment as the walking game.
 for(let d=step;;){
   const tick=Math.min(d,1/30)
   deck.pos.copy(here)
   deck.update(tick,time-d+tick,{forward:0,side:0,up:0,dx:0,dy:0,boost:false},cam)
   d-=tick
   if(d<.00001)break
 }
 cam.quaternion.copy(face);cam.position.copy(here);cam.fov=fov
}
function renderAt(time){
 const {id,time:start,length}=clipAt(time)
 const t=time-start
 const fresh=active!==id||t<prev
 if(fresh)change(id)
 const u=t/length,step=Math.max(0,t-prev);prev=t
 const sec=30+time
 if(id==='dawn'){
   // Track the station from a nearby shuttling camera.
   f.pos.copy(stationPosition).add(V(-1.68+.85*u,.08+.32*u,2.31-.24*u))
   cam.position.set(0,0,0);cam.rotation.set(.025-.066*u,-.225+.12*u,.031-.062*u,'YXZ')
   cam.fov=53-4*u
 }else if(state.mode==='external'){
   pose(exterior[id],u)
   f.surge=id==='escape'?smooth(u,.08,.76):0
   f.thrust=id==='escape'?1:.12
   if(id==='escape'){
    
    f.pos.copy(origin).addScaledVector(f.direction,1.4*t+155*t*t)
    f.vel.copy(f.direction).multiplyScalar(1.4+310*t)
   }
   hull.update(sec,step,f)
 }else if(state.mode==='walk'){
   const extra=fresh?(id==='hangar'?.255:keysOn.has(id)?1.1:.16):0
   roomShot(id,u,t,step*(id==='hangar'?1.39:1)+extra,sec)
 }else if(id==='flight'){
   cam.position.copy(eye).add(V(-.126+.18*u,-.06+.08*u,-.133+.13*u))
   cam.rotation.set(-.057+.037*u,.163-.261*u,.042-.051*u,'YXZ')
   cam.fov=60+4*u
 }else if(id==='jump'){
   if(f.warp)f.update(step)
   const a=f.warp,fx=a?.fx||0
   const kick=Math.exp(-Math.abs(t-2.73)*4)*.17-Math.exp(-Math.abs(t-6.91)*3)*.112
   // As the wake clears, let the pilot lean in to see the rings. Continue
   // the dolly into the exterior cut even after the warp drive has stopped.
   const lean=smooth(t,7,10.25)
   cam.position.copy(eye).add(V(fx*.003*Math.sin(sec*64)-.028*lean,fx*.002*Math.sin(sec*42)+.025*lean,fx*.027+kick-.074*lean))
   cam.rotation.set(.055*lean,.029*lean,-.026*lean,'YXZ')
   cam.fov=64+9*fx+17*kick-4.6*lean
 }
 cam.updateProjectionMatrix();cam.updateMatrixWorld()
 lighting.sun.copy(f.pos).negate().normalize().applyQuaternion(f.rot.clone().invert())
 if(bridge.root.visible)for(const panel of bridge.screens)panel.refresh(f,sec,fresh)
 optics.begin();r.clear()
 sky.render(r,state.mode==='walk'?deck.windowDirection(cam,f):cam.quaternion,cam,sec)
 effects.render(r,sky.cam,f,step,false)
 r.clearDepth()
 if(id!=='dawn')r.render(state.mode==='external'?outer:bridgeScene,cam)
 optics.end(cam,state,sec)
}

function title(time){
 const shade=1-smooth(time,0,.87)+smooth(time,64.85,65.96)
 g.fillStyle='rgba(0,3,9,'+shade+')'
 if(shade>0)g.fillRect(0,0,w,h)
 const opening=smooth(time,.91,1.68)*(1-smooth(time,3.62,4.32))
 if(opening>0){
   g.save()
   g.scale(h/720,h/720);g.translate(75,58)
   const gradient=g.createLinearGradient(0,-58,0,103)
   gradient.addColorStop(0,'#000614cc');gradient.addColorStop(1,'#020a1700')
   g.globalAlpha=opening*.76;g.fillStyle=gradient;g.fillRect(-76,-59,w/h*720+2,165)
   g.globalAlpha=opening;g.shadowColor='#001321';g.shadowBlur=14
   geoText(g,'地 球   /   曙 光 中 继 站',0,0,24,'#fff','Space','left',600,2)
   geoText(g,'E A R T H     •     5 4 4 7   K M',0,32,16,'#ffc880','Plex','left',500,1.7)
   g.restore()
 }
 const end=smooth(time,61.49,62.59)*(1-smooth(time,64.73,65.83))
 if(end>0){
   g.save();g.globalAlpha=end;g.translate(w*.765,h*.432);g.scale(h/720,h/720)
   g.shadowColor='#000d21';g.shadowBlur=12
   geoText(g,'远昼号',8,-19,70,'#fff7de','Space','center',700,17)
   geoText(g,'HELIOS   /   07',5,51,25,'#b1eaff','Orbit','center',700,6)
   g.restore()
 }
}
window.expose=(time,caption=true)=>{
 renderAt(time)
 if(!caption)return r.domElement.toDataURL('image/jpeg',.976)
 g.drawImage(r.domElement,0,0);title(time)
 return text.toDataURL('image/jpeg',.976)
}

