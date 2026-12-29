import * as T from 'three'
import {PI,TAU,V} from '../common.js'
import {Kit,light,metal,graphite,carbon,edge,silver,porcelain,white,turnX,bolt,stamp,decal,vent,oct} from '../forge.js'
import {applyLight,ink} from './light.js'

// The additive finish code occupies the integer part of the gloss channel.
// Warm timber and fabric can share the same static batch as the hard trim.
export const timber=(c,gloss=.1)=>metal(c,1+gloss)
export const fabric=(c,gloss=.04)=>metal(c,2+gloss)
export const brass=metal(0xc89962,.67),oak=timber(0x956042),coal=metal(0x303947,.18),linen=fabric(0xd1c5b0,.03)
export const pearl=metal(0xc3c6c8,.23),ivory=metal(0xdccfba,.2),warm=light(0xffdb9e,1.14)
export const flat=[-PI/2,0,0]
export const yaw=angle=>[0,angle,0]
export const rotate=a=>[0,0,a]

export class Room extends Kit{
 constructor(spec){
  super()
  this.spec=spec
  this.led=light(spec.accent,1.12)
  this.band=spec.cozy?brass:silver
  this.glow=spec.cozy?warm:white
  this.wall=spec.wall??(spec.dark?coal:porcelain)
  this.bounds=[];this.actions=[];this.anim=[];this.shadows=[];this.contacts=[]
 }
 animate(fn){this.anim.push(fn)}
 block(x,z,w,d,shadow=.67){
  this.bounds.push([x-w/2,x+w/2,z-d/2,z+d/2])
  if(shadow)this.shadows.push([x,z,w,d,false,shadow])
 }
 round(x,z,r,shadow=.75,segments=7){
  for(let i=0;i<segments;i++){
   const dz=2*r/segments, mid=-r+(i+.5)*dz,a=Math.sqrt(Math.max(0,r*r-mid*mid))
   this.block(x,z+mid,a*2,dz,0)
  }
  if(shadow)this.shadows.push([x,z,r*2.26,r*2.26,true,shadow])
 }
 // Contact patches on raised surfaces have different opacities but
 // share a single texture and draw call across the static furnishings.
 contact(x,y,z,w,d,alpha=.59){this.contacts.push([this.frame,x,y,z,w,d,alpha])}
 action(x,z,range,label,run){this.actions.push({x,z,range,label,run})}
 finish(){
  if(this.contacts.length)this.attach(contacts(this.contacts))
  const root=this.end()
  applyLight(this,root)
  const anim=this.anim
  return {root,bounds:this.bounds,actions:this.actions,water:this.water,update(time,dt,player){
   for(const fn of anim)fn(time,dt,player)
  }}
 }
}
function contacts(patches){
 const geometry=new T.BufferGeometry(),position=[],uv=[],color=[],index=[]
 for(const [m,x,y,z,w,d,alpha] of patches){
  const i=position.length/3
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
   const p=V(x+(u-.5)*w,y+.004,z+(.5-v)*d).applyMatrix4(m)
   position.push(p.x,p.y,p.z)
   color.push(1,1,1,alpha);uv.push(u,v)
  }
  index.push(i,i+1,i+2,i,i+2,i+3)
 }
 geometry.setIndex(index)
 geometry.setAttribute('position',new T.Float32BufferAttribute(position,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setAttribute('color',new T.Float32BufferAttribute(color,4))
 const map=stamp('rooms/occlusion',128,128,g=>{
  const gr=g.createRadialGradient(64,64,0,64,64,64)
  for(const [p,a] of [[0,.98],[.38,.78],[.77,.21],[1,0]])gr.addColorStop(p,'rgba(1,7,12,'+a+')')
  g.fillStyle=gr;g.fillRect(0,0,128,128)
 })
 return new T.Mesh(geometry,new T.MeshBasicMaterial({map,vertexColors:true,transparent:true,depthWrite:false}))
}
export function signed(k,x,y,z,w,h,txt,tint='#d8eefb',rot){
 return decal(k,x,y,z,w,h,txt,tint,rot,'Space',700,4)
}
export function ringLamp(k,x,y,z,r,color,trim,thin=false){
 const rad=thin?.024:.053
 k.hoop(x,y,z,r,rad*1.63,trim,turnX,TAU,84,8)
 k.hoop(x,y-rad*1.6,z,r,rad*.6,color,turnX,TAU,84,6)
}
export function plinth(k,x,z,r,c=darkSteel){
 k.cyl(x,.038,z,r,r+.08,.076,graphite,null,64)
 k.cyl(x,.085,z,r-.07,r,.029,k.led,null,64)
 k.cyl(x,.12,z,r-.14,r-.06,.06,c,null,64)
}
export const darkSteel=metal(0x344358,.44)

function ports(k){
 const {cozy,dark,panes=3,window=12.86,accent,portLabel='HLS  /  07'}=k.spec
 const rim=k.band,b=k.wall,clad=dark?graphite:cozy?oak:edge,lightStrip=k.led
 const width=(window-.06)/panes,H=3.45,low=.55,cy=low+H/2
 // An uninterrupted view through the outer pressure bulkhead.
 k.box(0,.245,-7.03,14.99,.51,.27,clad)
 k.box(0,4.413,-7.03,14.99,.746,.26,b)
 for(let s of [-1,1]){
  const remaining=7.46-window/2
  k.box(s*(7.46-remaining/2),2.25,-7.03,remaining+.07,3.62,.27,b)
  k.box(s*(7.46-remaining/2),2.23,-6.863,Math.max(.18,remaining-.29),2.93,.093,clad,.014)
  if(remaining>1){
   k.box(s*(7.46-remaining/2),2.21,-6.802,.063,2.78,.028,lightStrip)
   for(let j=0;j<4;j++)k.box(s*(7.46-remaining/2),.98+j*.8,-6.772,.16,.04,.075,graphite)
  }
 }
 for(let i=0;i<panes;i++){
  const x=(i-(panes-1)/2)*width
  k.at([x,cy,-6.93],null,()=>{
   const shape=oct(width-.18,H,.36,.36)
   for(let a=0;a<8;a++){
    const [x1,y1]=shape[a],[x2,y2]=shape[(a+1)%8]
    k.beam([x1,y1,.014],[x2,y2,.014],.21,.293,graphite)
    k.beam([x1,y1,.155],[x2,y2,.155],.108,.068,rim)
   }
   const w=width/2-.09
   for(let sx of [-1,1])for(let sy of [-1,1]){
    k.poly([[sx*w,sy*H/2],[sx*(w-.47),sy*H/2],[sx*w,sy*(H/2-.47)]],.01,.19,clad)
    k.beam([sx*(w-.39),sy*(H/2-.025),.183],[sx*(w-.025),sy*(H/2-.39),.183],.117,.052,clad)
    k.box(sx*(w-.42),sy*H/2,.188,.21,.079,.027,rim)
    bolt(k,sx*(w-.42),sy*H/2,.201,.023,graphite)
   }
   k.box(0,H*.5-.084,.18,width-.94,.029,.03,k.glow)
   k.box(0,-H*.5+.078,.18,width-.99,.019,.03,lightStrip)
   if(!cozy)for(let s of [-1,1])for(let n=0;n<4;n++){
    k.box(s*(w-.16),-.17+n*.115,.045,n===1?.14:.064,.012,.012,light(0x61a6b9,.82))
   }
  })
 }
 k.box(0,.416,-6.813,window+.1,.24,.494,b,.049)
 k.box(0,.54,-6.813,window+.05,.035,.486,rim,.011)
 k.box(0,.264,-6.655,window-.02,.034,.072,lightStrip)
 k.box(0,4.236,-6.835,window+.2,.368,.428,clad,.073)
 k.box(0,4.174,-6.604,window-.04,.031,.056,lightStrip)
 for(let s of [-1,1]){
  k.box(s*(window/2-.128),4.168,-6.608,.4,.29,.091,rim,.02)
  k.box(s*(window/2-.126),4.194,-6.55,.28,.139,.044,graphite)
  for(let j=0;j<4;j++)k.box(s*(window/2-.04-j*.056),4.201,-6.521,.025,.069,.026,lightStrip)
 }
 k.box(0,4.252,-6.58,2.86,.292,.144,graphite,.032)
 signed(k,0,4.266,-6.503,2.64,.168,portLabel,ink(accent))
}

function walls(k){
 const {cozy,dark,accent,wood}=k.spec
 const trim=k.band,clad=dark?graphite:cozy?oak:edge,p=k.wall,woodPanel=timber(0x77503c)
 for(const s of [-1,1]){
  k.at([7.376*s,0,0],yaw(-s*PI/2),()=>{
   k.box(0,2.343,-.06,14,4.87,.12,graphite)
   for(let j=-3;j<=3;j++){
    k.at([j*2,0,0],null,()=>{
     k.box(0,2.5,.035,1.965,4.42,.064,p,.018)
     k.box(0,2.294,.074,1.81,3.489,.036,clad)
     k.box(0,2.294,.11,1.734,3.365,.051,p,.018)
     if(wood){
      for(let a=-5;a<=5;a++)k.box(.15*a,2.288,.142,.119,3.31,.043,a%3===0?oak:woodPanel)
     }else{
      for(let i of [-1,1])for(let n of [-1,1])bolt(k,.797*i,2.294+1.55*n,.138,.022,clad)
      k.box(.505,3.746,.154,.437,.057,.022,clad)
      for(let a=0;a<6;a++)k.box(.333+a*.064,3.746,.172,.035,.027,.012,a<3?k.led:trim)
     }
     k.box(j===-3?-.966:-.993,2.19,.114,.055,4.15,.084,clad)
     k.box(j===-3?-.966:-.99,2.38,.173,.027,2.94,.035,k.led)
    })
   }
   k.box(0,.212,.15,14.0,.428,.317,clad)
   k.box(0,.137,.321,14.0,.046,.033,k.led)
   k.box(0,.427,.244,14.0,.042,.216,trim)
   k.box(0,4.398,.449,14.0,.297,1.15,clad,0,[.668,0,0])
   k.box(0,4.188,.492,14.0,.049,.11,k.glow,0,[.668,0,0])
   for(let j=-3;j<=3;j++){
    k.box(j*2,4.399,.451,1.924,.311,1.18,p,0,[.668,0,0])
    k.box(j*2,4.269,.527,1.644,.078,.22,clad,0,[.668,0,0])
    k.box(j*2,4.229,.575,1.513,.044,.109,k.led,0,[.668,0,0])
   }
  })
 }
}
function ceiling(k){
 const {cozy,dark,halo,wood,ceiling}=k.spec
 const p=ceiling??(cozy?ivory:k.wall)
 k.box(0,4.81,0,14.99,.22,14.0,carbon)
 for(let j=-3;j<=3;j++){
  const z=j*2
  for(let s of [-1,1]){
   k.box(s*3.742,4.704,z,7.428,.096,1.94,p,.023)
   k.box(s*5.87,4.632,z,1.331,.096,1.938,graphite)
   for(let n=0;n<8;n++)k.box(s*5.87,4.574,z+.2*(n-3.5),1.209,.028,.1,wood?oak:edge)
   k.box(s*4.607,4.595,z,.482,.154,1.955,graphite,.028)
   k.box(s*4.603,4.495,z,.357,.06,1.849,dark?k.led:k.glow,.014)
   k.box(s*4.067,4.615,z,.09,.082,1.96,k.band)
  }
  if(!halo){
   k.box(0,4.593,z,4.2,.14,.109,graphite)
   k.box(0,4.516,z,3.91,.032,.046,k.led)
  }else{
   k.box(0,4.63,z,5.69,.042,1.82,dark?graphite:wood?oak:pearl)
  }
 }
 if(halo&&!halo.custom){
  k.cyl(0,4.526,halo.z,halo.r+.3,halo.r+.23,.159,graphite,null,72)
  k.cyl(0,4.408,halo.z,halo.r-.28,halo.r-.477,.201,cozy?oak:dark?coal:porcelain,null,72)
  ringLamp(k,0,4.378,halo.z,halo.r,k.led,k.band)
  ringLamp(k,0,4.266,halo.z,halo.r*.8,k.glow,graphite,true)
 }
}

function entry(k){
 const {accent,cozy,cn,en}=k.spec
 k.at([0,0,6.902],yaw(PI),()=>{
  for(let s of [-1,1]){
   k.box(4.516*s,2.36,0,5.927,4.78,.19,graphite)
   for(let j=0;j<3;j++){
    const x=s*(2.55+j*1.978)
    k.box(x,2.366,.09,1.953,4.616,.093,k.wall,.029)
    k.box(x,2.157,.157,1.692,3.496,.055,cozy?oak:edge,.025)
    k.box(x,2.157,.199,1.604,3.408,.075,cozy?ivory:graphite,.033)
    k.box(x,.63,.261,1.275,.063,.056,k.led)
   }
   k.box(s*1.66,1.563,.178,.206,3.126,.206,k.band,.029)
   k.box(s*1.698,1.729,.293,.051,2.495,.05,k.led)
   k.box(s*2.62,1.94,.263,1.03,.672,.06,graphite,.021)
   signed(k,s*2.62,2.043,.297,.894,.233,'出口  '+(s>0?'◀':'▶'),ink(accent))
   signed(k,s*2.62,1.824,.297,.76,.126,'CORRIDOR')
   vent(k,s*4.553,1.111,.248,1.39,.35,7)
   k.box(s*4.553,2.57,.27,1.27,1.42,.11,cozy?brass:edge,.044)
   k.box(s*4.553,2.57,.324,1.143,1.29,.062,graphite)
   signed(k,s*4.553,2.72,.362,1.063,.622,k.spec.number,ink(accent))
   signed(k,s*4.553,2.234,.362,.84,.128,'HLS   •   07')
   k.box(s*4.506,.176,.23,5.98,.35,.265,graphite)
   k.box(s*4.506,.186,.371,5.98,.044,.038,k.led)
  }
  k.box(0,3.978,.038,3.116,1.67,.26,k.wall)
  k.box(0,3.602,.207,3.317,.904,.193,graphite,.046)
  signed(k,0,3.754,.309,2.79,.38,cn)
  signed(k,0,3.393,.309,2.67,.166,en,ink(accent))
  k.box(0,3.173,.273,3.104,.042,.136,k.led)
 })
}
export function shell(k){
 k.box(0,-.126,0,14.99,.25,14.0,k.spec.floor)
 walls(k);ceiling(k);ports(k);entry(k)
}
