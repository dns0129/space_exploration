import {clockText} from './pilot.js'
import * as T from 'three'
import {V,Q,clamp,mix,smooth,format,path,panel,geoText,circle,PI,TAU,RAD,pad,forward,vecY} from './common.js'
import {AU,earth,jumpTime} from './flight.js'
import {relayOrigin} from './station.js'
const C='#89eeff',W='#f2fbff',A='#ffbe70',F='#78defc87',L='#d8f3ff72'
const tick=(g,x,y,u,v,c,l=1)=>path(g,[x,y,u,v],c,l)
const txt=(g,t,x,y,s,col=W,align='center',font='Plex',space=1,bold=500)=>geoText(g,t,x,y,s,col,font,align,bold,space)
export const yawOf=q=>{const d=forward.clone().applyQuaternion(q);return (Math.atan2(d.x,-d.z)/RAD+360)%360}
function compass(g,x,y,deg,narrow){
 g.save();g.translate(x,y)
 const w=narrow?135:207
 for(let j=Math.ceil(deg-27);j<=deg+27;j++){
    const dx=(j-deg)*w/27
    g.globalAlpha=clamp(1.55-1.57*Math.abs(dx)/w,0,.93)
    if(Math.abs(dx)<25)continue
    const major=j%10===0
    tick(g,dx,-4,dx,major?7:j%5?0:3,major?W:L,major?1.35:1)
    if(major)txt(g,String((j+360)%360).padStart(3,'0'),dx,17,10,W)
 }
 g.globalAlpha=1
 txt(g,String(Math.round(deg)%360).padStart(3,'0')+'°',1,3,14,A,'center','Plex',1.5)
 path(g,[-4,15,4,15,0,20],A,1,true)
 g.restore()
}
function locator(g,x,y,name,sub,c,side=1,offset=23){
 g.save();g.translate(x,y)
 g.shadowColor='#031023';g.shadowBlur=4;g.shadowOffsetY=1
 const s=side
 path(g,[-8,0,0,-8,8,0,0,8,-8,0],c,1.4)
 circle(g,0,0,1.55,c,1,0,TAU,true)
 path(g,[10*s,-1,offset*s,-15,(offset+15)*s,-15],c,1)
 txt(g,name,(offset+22)*s,-19,14,W,s>0?'left':'right','Space',1,600)
 txt(g,sub,(offset+22)*s,-1,11,c,s>0?'left':'right','Plex',.75)
 g.restore()
}
function reticle(g,w,h,f,motion,small){
 g.save();g.translate(w*.5,h*.5)
 const r=small?15:20
 for(const s of [-1,1]){
  const a=s>0?0:PI
  circle(g,0,0,r,'#b0e5faac',1.15,a-.82,a+.82)
  tick(g,(r+3)*s,0,(r+17)*s,0,'#dcf6ffdc',1.4)
  path(g,[(r+20)*s,0,(r+29)*s,0,(r+33)*s,4],F,1)
 }
 tick(g,0,-r-6,0,-r+3,L);tick(g,0,r-3,0,r+6,L)
 circle(g,0,0,1.55,W,1,0,TAU,true)
 if(motion&&Math.hypot(motion.x,motion.y)>3){
   const x=motion.x,y=motion.y
   tick(g,0,0,x,y,'#94f7ff99')
   circle(g,x,y,5,C,1.3)
 }
 if(f.align)circle(g,0,0,r+9,A,1.5,0,TAU*(1-clamp(f.rot.angleTo(f.align)/PI,0,1)))
 if(f.speed>.03||f.braking>.075||f.throttle){
  txt(g,f.braking>.2?'制动':f.docking?'港区  '+Math.round(f.speed*1000)+' M/S':f.speed.toFixed(f.speed>150?0:1)+' KM/S',0,r+25,12,f.braking>.2?A:W)
  for(let s of [-1,1]){
   const x=s*(r+57)
   for(let j=-6;j<=6;j++){
    const y=j*8
    tick(g,x,y,x+s*(j%3===0?9:4),y,j===0?C:L)
   }
  }
 }
 g.restore()
}
function warpHud(g,w,h,f,outside){
 const a=f.warp,t=a.t,u=a.u
 const step=a.phase,c=step===0?A:C
 const x=outside&&w>745?w*.797:w/2,y=outside&&w<=745?h*.249:h*.485
 g.save();g.translate(x,y)
 g.shadowColor='#000916';g.shadowBlur=7
 const r=outside?clamp(h*.074,39,64):clamp(h*.108,53,100)
 for(const s of [0,1]){
   circle(g,0,0,r,'#c8f1ff6f',1.2,PI*(s-.328),PI*(s+.328))
   for(let j=-12;j<=12;j++){
     const a=PI*(j*.026+s),sn=Math.sin(a),cs=Math.cos(a)
     tick(g,cs*(r+4),sn*(r+4),cs*(r+8+j%3),sn*(r+8+j%3),L)
   }
 }
 const q=step===0?Math.min(1,t/2.5):step===1?u:(t-6.6)/2
 circle(g,0,0,r+14,c,2,-PI/2,-PI/2+TAU*clamp(q,0,1))
 txt(g,['引擎蓄能','跃迁航道','减速入轨'][step],0,-r-39,14,c,'center','Space',5,600)
 txt(g,a.b.name,0,-12,26,W,'center','Space',4,600)
 txt(g,(q*100).toFixed(0)+' %',0,19,15,W)
 txt(g,step===0?'X  取消跃迁':step===2?'ORBITAL  INSERTION':format(a.d*(1-u)/AU,3)+' AU',0,r+39,12,c)
 g.restore()
}
function flyTrial(g,w,h,f,cam,narrow){
 const run=f.trial,x=w/2,y=h/2,gate=run.target
 const distance=gate?gate.p.distanceTo(f.pos):0
 const time=clockText(run.elapsed),pct=run.index/run.gates.length
 const flash=1-smooth(run.progress,0,.9)
 const tag=narrow?y+97:y+103
 g.save()
 g.shadowColor='#000a1c';g.shadowBlur=6
 const top=narrow?105:Math.max(108,h*.143),left=narrow?23:41
 panel(g,left-11,top-22,181,85,5,'#041323c8')
 txt(g,gate?'试飞  '+pad(run.index+1)+' / 08':'试飞完成',left,top,14,gate?C:'#89ffd4','left','Space',1.1,600)
 txt(g,gate?distance.toFixed(2)+' KM':'08 / 08',left+158,top,11,W,'right')
 txt(g,time,left,top+24,18,W,'left')
 for(let j=0;j<8;j++)tick(g,left+20*j,top+46,left+20*j+16,top+46,j<run.index?'#83ffc6':run.index===j?A:'#537285',3)
 if(flash){
   g.globalAlpha=flash
   circle(g,x,y,42+107*(1-flash),'#85ffd9',1.5)
   txt(g,'✓   '+pad(run.index),x,tag,16,'#99ffdb','center','Plex',1.8)
 }
 g.globalAlpha=1
 if(gate){
   const local=gate.p.clone().sub(f.pos).applyQuaternion(cam.quaternion.clone().invert())
   const p=gate.p.clone().sub(f.pos).project(cam)
   if(local.z<0&&Math.abs(p.x)<.7&&Math.abs(p.y)<.52){
     const tx=x+x*p.x,ty=y-y*p.y
     const r=clamp((.65*y*cam.zoom)/(-local.z*Math.tan(RAD*cam.fov*.5)),14,h*.29)
     if(Math.hypot(tx-x,ty-y)>30&&distance>.23){
       tick(g,tx-8,ty,tx+8,ty,A,1.45)
       tick(g,tx,ty-8,tx,ty+8,A,1.45)
       circle(g,tx,ty,13,'#ffdca3a8',1.25)
     }
     if(ty-r>top+10||tx>left+240&&ty-r>h*.19)txt(g,pad(run.index+1),tx,ty-r-18,14,A)
   }else{
     const angle=local.x===0&&local.y===0?0:Math.atan2(-local.y,local.x)
     const r=Math.min(175,Math.min(w,h)*.32)
     g.save();g.translate(x+Math.cos(angle)*r,y+Math.sin(angle)*r)
     g.rotate(angle)
     path(g,[-10,-10,12,0,-10,10,-5,0],A,1,true)
     g.restore()
     txt(g,'N   对准航标',x,y-87,14,A,'center','Space',1.25)
   }
 }
 g.restore()
}

export class HUD{
 constructor(canvas){
   this.c=canvas;this.g=canvas.getContext('2d');this.resize()
 }
 resize(){
  const d=Math.min(2,devicePixelRatio)
  this.c.width=innerWidth*d;this.c.height=innerHeight*d
  this.unit=clamp(Math.min(innerWidth/1260,innerHeight/790),.79,1.6)
  this.g.setTransform(d*this.unit,0,0,d*this.unit,0,0)
 }
 draw(state,mode,input,cam,action){
  const g=this.g,w=innerWidth/this.unit,h=innerHeight/this.unit
  const f=state.flight,small=h<575||w<840,narrow=w<660
  g.clearRect(0,0,w,h)
  if(state.clean||state.menu)return
  if(mode==='walk'){
    circle(g,w/2,h/2,2.1,'#f4fcffee',1,0,TAU,true)
    circle(g,w/2,h/2,3.5,'#03101b6f',1)
    if(action)circle(g,w/2,h/2,7,C,1)
    return
  }
  if(f.warp){warpHud(g,w,h,f,mode==='external');return}
  const wideCam=mode==='external'
  const deg=yawOf(f.rot)
  if(w>887)compass(g,w*.5,wideCam?32:Math.max(45,h*.115),deg,small)
  if(!wideCam)reticle(g,w,h,f,input?.cursor,small)
  else if(input?.drag?.type==='steer')reticle(g,w,h,f,input.cursor,true)
  if(f.trial){flyTrial(g,w,h,f,cam,narrow);return}
  if(!state.settings.markers)return
  const proj=point=>point.clone().sub(f.pos).normalize().multiplyScalar(1000).project(cam)
  const onscreen=p=>Math.abs(p.x)<.82&&p.y<.71&&p.y>(wideCam?-.62:-.24)&&p.z<1&&p.z>-1
  const b=f.focus,d=proj(b.p)
  if(d.z>0&&d.z<1&&!wideCam&&w>630&&!state.looking){
   const px=(d.x+1)*w/2,py=(1-d.y)*h/2
   const view=cam.quaternion.clone().invert(),local=b.p.clone().sub(f.pos).applyQuaternion(view)
   const theta=Math.atan2(local.y,-local.z),ang=Math.asin(Math.min(1,b.r/local.length()))
   const limbY=h*.5-h*.5*Math.tan(theta+ang)/Math.tan(cam.fov*.5*RAD)*cam.zoom
   const base=Math.max(limbY+56,h*.32)
   const y=Math.min(py,h*.53),x=clamp(px,w*.2,w*.8)
   if(px>w*.12&&px<w*.88&&base<h*.57&&py>h*.18&&Math.hypot(px-w*.5,py-h*.5)>48&&w>770){
     const extended=b!==earth
     const tx=extended?clamp(x+(x>w*.5?1:-1)*h*.21,w*.235,w*.765):x
     locator(g,tx,extended?clamp(py,h*.26,h*.49):Math.min(y,base+19),b.name+'  '+b.en,format(f.altitude)+' KM',C,tx>w*.5?1:-1,25)
   }
  }
  const relay=proj(relayOrigin),dist=relayOrigin.distanceTo(f.pos)
  if(dist<145&&dist>.72&&onscreen(relay)&&w>810){
    const x=(relay.x+1)*w/2,y=(1-relay.y)*h/2
    const gap=Math.min(93,h*.7/dist)*.66
    if(Math.abs(x-w/2)>120&&x<w*.754&&x>w*.18)
       locator(g,x+gap*.8,y-gap*.68,'曙光中继站',dist.toFixed(2)+' KM',A,1,23)
  }
  if(f.speed>(f.docking?.14:5)&&!wideCam){
    const m=f.vel.clone().normalize().multiplyScalar(4).project(cam)
    if(onscreen(m)&&Math.hypot(m.x,m.y)>.029){
     const x=w*(1+m.x)*.5,y=h*(1-m.y)*.5
     circle(g,x,y,5.5,C,1.4);tick(g,x-11,y,x-5,y,C);tick(g,x+11,y,x+5,y,C);tick(g,x,y-11,x,y-5,C)
    }
  }
 }
}
