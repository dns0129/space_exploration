import * as T from 'three'
import {PI,TAU,V,random,paint,circle,geoText,path,panel,pad,format,clamp} from './common.js'
import {AU} from './flight.js'

const C='#86efff',C2='#48cbe9',W='#ebfaff',G='#9cacbe',O='#ffb05c',mint='#79fbd6',L='#325568',P='#153949',BG='#02111c'
const line=(g,x,y,a,b,c=C,w=2)=>path(g,[x,y,a,b],c,w)
function text(g,t,x,y,s=22,c=W,align='left',font='Plex',space=0){geoText(g,t,x,y,s,c,font,align,600,space)}
function screen(g,name,serial,accent=C){
 const bg=g.createLinearGradient(0,0,0,510)
 bg.addColorStop(0,'#0d2d3e');bg.addColorStop(.28,'#071524');bg.addColorStop(1,'#030c15')
 g.fillStyle=bg;g.fillRect(0,0,1024,512)
 for(let j=0;j<1024;j+=40)line(g,j,54,j,496,'#31688721',1)
 for(let j=80;j<512;j+=40)line(g,0,j,1024,j,'#31688721',1)
 line(g,15,62,1009,62,L)
 line(g,18,62,136,62,accent,5)
 for(let a=0;a<4;a++)line(g,23+a*13,44,31+a*13,22,accent,7)
 text(g,name,92,34,29,W,'left','Space',4)
 text(g,serial,990,35,22,accent,'right','Plex',2)
 for(let s of [0,1])for(let t of [0,1]){
   const x=9+s*1006,y=9+t*494
   path(g,[x,y+(t?-15:15),x,y,x+(s?-15:15),y],C,3)
 }
}
function bars(g,x,y,w,h,progress,count=26,c=C,tilt=0){
 for(let i=0;i<count;i++){
  const x0=x+i*w/count
  path(g,[x0,y+h,x0+tilt,y,x0+tilt+w/count*.7,y,x0+w/count*.7,y+h],i<count*progress?c:P,1,true)
 }
}
function speed(g,f,t){
 const port=f.docking&&!f.warp
 screen(g,'FLIGHT  /  VECTOR','SYS. 01    •    '+(port?'HARBOR':f.assist?'ASSIST':'MANUAL'))
 const x=257,y=302,r=187,v=f.speed,ratio=clamp(v/(port?2.1:v>155?1350:155),0,1)
 const a0=PI*.816,span=PI*1.368
 circle(g,x,y,r+18,L,2,a0,a0+span)
 circle(g,x,y,r-5,P,20,a0,a0+span)
 circle(g,x,y,r-5,C,14,a0,a0+span*ratio+.005)
 circle(g,x,y,r-27,C2,2,a0,a0+span)
 for(let i=0;i<=60;i++){
   const a=a0+span*i/60,s=Math.sin(a),c=Math.cos(a),m=i%5===0
   line(g,x+c*(r-(m?19:7)),y+s*(r-(m?19:7)),x+c*(r+5),y+s*(r+5),i>48?O:m?W:L,m?5:2)
 }
 const a=a0+span*ratio
 path(g,[x+Math.cos(a)*158,y+Math.sin(a)*158,x+Math.cos(a-.046)*214,y+Math.sin(a-.046)*214,x+Math.cos(a+.046)*214,y+Math.sin(a+.046)*214],O,1,true)
 text(g,f.warp?.phase===1?'WARP':port?(v*1000).toFixed():v>999?v.toFixed():v.toFixed(1),x,y-8,port&&v>=1||v>99?77:92,W,'center','Space')
 text(g,f.warp?.phase===1?'TRANSIT':port?'M / S':'KM / S',x,y+62,26,C,'center','Plex',3)
 text(g,'VELOCITY',x,y-91,21,G,'center','Plex',3)
 text(g,(f.braking>.2?'•  BRAKE  •':f.surge>.2?'•  BOOST  •':f.assist?'•  F A   O N  •':'•  DRIFT  •'),x,476,24,f.surge>.2?O:mint,'center')
 line(g,502,94,502,482,L)
 const xx=544
 text(g,'ALTITUDE',xx,115,23,C,'left','Space',4)
 text(g,format(f.altitude),xx,174,f.altitude>999999?48:63,W,'left','Space')
 text(g,'KM',974,181,25,G,'right')
 line(g,xx,222,984,222,L)
 for(const [l,frac,c,n] of [['THRUST',Math.abs(f.thrust),C,0],['BOOST',f.energy,O,1],['DRIVE',f.charge,mint,2]]){
  const yy=256+n*83
  text(g,l,xx,yy,23,'#b4c8d9','left','Space',3);text(g,Math.round(frac*100)+'%',978,yy,25,c,'right')
  bars(g,xx,yy+22,433,18,frac,28,c,5)
 }
}
export function hullPlan(g,x,y,s,c=C,fill='#133647'){
 // Plan view of the split-bow exploration cruiser.
 g.save();g.translate(x,y);g.scale(s,s)
 for(let side of [-1,1]){
   g.save();g.scale(side,1)
   const shape=pts=>{path(g,pts,fill,1,true);path(g,pts,c,1.65)}
   shape([0,-173,17,-162,32,-100,36,-60,49,-38,51,87,27,157,0,142,0,-173])
   shape([6,-142,20,-109,21,-51,12,-60,6,-142])
   shape([33,-79,65,-14,118,75,122,103,44,87,33,57,33,-79])
   shape([41,-29,91,52,86,68,45,34,41,-29])
   shape([55,-57,67,-68,81,-36,83,118,65,133,51,118,55,-57])
   path(g,[60,-16,75,-16,74,88,60,88,60,-16],c,1.5)
   for(let i=0;i<5;i++)line(g,58,95+i*5,79,95+i*5,c,2)
   shape([15,-41,29,-26,31,94,21,100,13,68,15,-41])
   shape([31,30,46,48,44,143,20,161,18,121,31,30])
   line(g,95,58,113,89,c)
   line(g,9,1,9,124,c);g.restore()
 }
 circle(g,0,14,37,c,2);circle(g,0,14,31,c,1)
 path(g,[-14,-77,0,-105,14,-77,0,-58,-14,-77],c,1,true)
 g.restore()
}
function systems(g,f,t){
 screen(g,'HELIOS   /   STATUS','HLS – 07    •    NOMINAL',mint)
 for(let i=0;i<4;i++)circle(g,265,283,70+i*52,P,2)
 for(let i=0;i<8;i++) {
  const a=i*TAU/8;line(g,265+Math.sin(a)*148,283+Math.cos(a)*148,265+Math.sin(a)*198,283+Math.cos(a)*198,L)
  circle(g,265,283,198,i%2===0?C2:L,3,a+.035,a+.75)
 }
 hullPlan(g,265,282,1.074)
 for(const s of [-1,1]){
   path(g,[265+s*71,330,265+s*130,369,265+s*191,369],O,2)
   circle(g,265+s*71,330,5,O,1,0,TAU,true)
 }
 const x=517
 for(const [idx,entry] of [['HULL',1],['SHIELD',1],['REACTOR',.72+f.surge*.26]].entries()){
   const y=115+idx*81
   text(g,entry[0],x,y,24,W,'left','Space',4)
   text(g,Math.round(entry[1]*100)+' %',983,y,24,idx===2?O:mint,'right')
   bars(g,x,y+21,467,18,entry[1],30,idx===2?O:C)
 }
 line(g,x,342,977,342,L)
 text(g,'ENV',x,378,23,G);text(g,'O₂  20.9%    '+(21.4+.2*Math.sin(t*.05)).toFixed(1)+'°C',980,378,25,W,'right')
 text(g,'LIFE SUPPORT',x,451,27,W,'left','Space',3)
 for(let i=0;i<20;i++)line(g,x+250+i*11,472,x+250+i*11,440-16*Math.sin(t*2-i*.5),mint,6)
}
function navigation(g,f,t){
 screen(g,'ASTRO   /   NAV','SOL    •    LOCAL')
 const x=320,y=285
 const dir=(f.trial?.target||f.warp?.b||f.focus).p.clone().sub(f.pos).normalize().applyQuaternion(f.rot.clone().invert())
 const a=Math.atan2(dir.x,-dir.z),rot=Math.asin(clamp(dir.y,-1,1))
 g.save();g.translate(x,y)
 for(let i=0;i<6;i++)circle(g,0,0,31+i*31,i===5?C2:L,i===5?2:1)
 for(let i=0;i<72;i++){
  const a=i/72*TAU,s=Math.sin(a),c=Math.cos(a)
  line(g,s*(i%6?182:162),c*(i%6?182:162),s*191,c*191,i%6?L:C,3)
 }
 const grd=g.createRadialGradient(0,0,0,0,0,185);grd.addColorStop(0,'#32dafe44');grd.addColorStop(1,'#0196cf04')
 circle(g,0,0,185,grd,1,0,TAU,true)
 g.save();g.rotate(a)
 for(let i=0;i<28;i++){
   const col='rgba(84,208,255,'+(1-i/28)*.58+')'
   circle(g,0,0,173-i*6,col,6,-1.795,-1.347)
 }
 line(g,0,-32,0,-184,C,2)
 path(g,[0,-200,14,-176,-14,-176],O,1,true)
 const y1=-clamp(120-rot*57,45,164)
 circle(g,0,y1,15,O,3)
 circle(g,0,y1,6,O,1,0,TAU,true)
 g.restore()
 path(g,[-22,28,0,-29,22,28,0,15],W,1,true)
 line(g,-252,0,-75,0,L);line(g,75,0,249,0,L)
 for(let s of [-1,1])for(let i=0;i<17;i++){
  const yy=(i-8)*19
  line(g,s*245,yy,s*(i%4===0?207:231),yy,i%4?L:C,2)
 }
 g.restore()
 text(g,'TARGET',624,118,24,C,'left','Space',5)
 text(g,f.trial?.target?'GATE '+pad(f.trial.index+1):(f.warp?.b??f.focus).en,623,175,58,W,'left','Space',2)
 line(g,627,219,960,219,L)
 text(g,'BRG',625,262,24,G)
 text(g,((a*180/PI+360)%360).toFixed(1)+'°',956,262,33,W,'right')
 text(g,'PIT',625,315,24,G)
 text(g,(rot*180/PI).toFixed(1)+'°',956,315,33,W,'right')
 panel(g,624,371,341,86,5,'#0c3647');panel(g,624,371,341,86,5,C2,true,2)
 text(g,f.warp?'WARPING':f.orbit?'ORBIT':f.trial?'TRIAL':f.charge<.999?'CHARGING':'NAV  READY',795,415,34,f.warp?O:C,'center','Space',4)
}
export function screens(low=false){
 return [speed,navigation,systems].map((fn,idx)=>{
  let compact=low,size=compact?512:1024
  const el=document.createElement('canvas');el.width=size;el.height=size/2
  const g=el.getContext('2d',{willReadFrequently:compact})
  g.scale(size/1024,size/1024)
  const t=new T.CanvasTexture(el);t.colorSpace=T.SRGBColorSpace
  t.anisotropy=compact?1:4
  if(compact){t.generateMipmaps=false;t.minFilter=T.LinearFilter}
  let prev='',last=-10
  return {t,setQuality:(simple)=>{
    if(compact===simple)return
    compact=simple;size=simple?512:1024
    t.dispose()
    el.width=size;el.height=size/2
    g.scale(size/1024,size/1024)
    t.anisotropy=compact?1:4;t.generateMipmaps=!compact
    t.minFilter=compact?T.LinearFilter:T.LinearMipmapLinearFilter
    last=-10;prev=''
  },refresh:(f,time,force=false)=>{
    if(!force&&time-last<(compact?.16:.065))return
    const id=f.focus.id+(f.warp?.b.id||'')+(f.warp?.phase??'')+(f.orbit?'orbit':'')+(f.trial?.index??'')
    const code=idx===0?[id,f.assist,f.docking,f.speed.toFixed(f.docking?3:1),Math.round(f.altitude),Math.round(f.energy*100),Math.round(f.thrust*100),Math.round(f.charge*100),f.braking>.2,f.surge>.2].join('_'):
      idx===1?[id,...f.rot.toArray().map(n=>n.toFixed(4)),...f.pos.toArray().map(n=>n.toFixed(1)),f.charge<.999].join('_'):[id,f.surge.toFixed(2),compact?0:Math.floor(time*6)].join('_')
    if(!force&&code===prev)return
    prev=code;last=time
    fn(g,f,time)
    g.fillStyle='#00061120';for(let y=0;y<512;y+=4)g.fillRect(0,y,1024,1)
    t.needsUpdate=true
  }}
 })
}
