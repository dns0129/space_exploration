import * as T from 'three'
export const PI=Math.PI, TAU=2*PI, RAD=PI/180, clamp=T.MathUtils.clamp, mix=T.MathUtils.lerp, smooth=T.MathUtils.smoothstep
export const damp=(x,y,k,dt)=>mix(x,y,1-Math.exp(-k*dt))
export const V=(...args)=>new T.Vector3(...args), Q=()=>new T.Quaternion()
export const vecX=V(1,0,0),vecY=V(0,1,0),vecZ=V(0,0,1),forward=V(0,0,-1)
export const asset=f=>window.__files?.[f]||'assets/'+f
export const $=s=>document.querySelector(s)
export const format=(n,d=0)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
export const pad=n=>String(n).padStart(2,'0')
export function random(seed=51){return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}}
export function canvas(w,h=w){
 const c=document.createElement('canvas');c.width=w;c.height=h
 return c.getContext('2d')
}
export function paint(w,h,draw,linear=false){
 const g=canvas(w,h);draw(g,w,h)
 const t=new T.CanvasTexture(g.canvas);t.colorSpace=linear?T.NoColorSpace:T.SRGBColorSpace;t.anisotropy=4;return t
}
export const fromEuler=(x=0,y=0,z=0)=>Q().setFromEuler(new T.Euler(x,y,z,'YXZ'))
export function hashColor(c){return new T.Color(c)}
export function geoText(g,str,x,y,size=22,col='#edfaff',font='Plex',align='left',weight=500,space=0) {
 g.save();g.font=weight+' '+size+'px '+font+', "Noto Sans CJK SC", HeliosSC, sans-serif';g.fillStyle=col;g.textAlign=align;g.textBaseline='middle'
 if(space) g.letterSpacing=space+'px'
 g.fillText(str,x,y);g.restore()
}
export function path(g,p,color='#fff',lw=1,fill=false){
 g.beginPath();g.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2) g.lineTo(p[i],p[i+1])
 if(fill){g.closePath();g.fillStyle=color;g.fill()}else{g.lineWidth=lw;g.strokeStyle=color;g.stroke()}
}
export function circle(g,x,y,r,col='#fff',lw=1,start=0,end=TAU,fill=false) {
 g.beginPath();g.arc(x,y,r,start,end);if(fill){g.fillStyle=col;g.fill()}else{g.strokeStyle=col;g.lineWidth=lw;g.stroke()}
}
export function panel(g,x,y,w,h,r,c,stroke=false,lw=1){
 g.beginPath();g.roundRect(x,y,w,h,r)
 if(stroke){g.lineWidth=lw;g.strokeStyle=c;g.stroke()}else{g.fillStyle=c;g.fill()}
}
export function badge(g,x,y,s,c='#fff'){
 g.save();g.translate(x,y);g.scale(s/100,s/100)
 path(g,[0,42,42,-43,21,42,5,17,-33,42,-6,-23,-46,42],c,1,true)
 g.restore()
}
