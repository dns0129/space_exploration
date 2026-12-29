import * as T from 'three'
import {V,PI,geoText,path} from '../common.js'
import {ice,metal,light,turnX,stamp} from '../forge.js'

export const ivory=metal(0xf7f4ed,.29),alloy=metal(0x8797a3,.41),gunmetal=metal(0x313b4d,.37),navy=metal(0x14273c,.34),rubber=metal(0x040912,.05)
export const canopy=metal(0x0a2b46,.91),titanium=metal(0x46596e,.66),copper=metal(0xc97139,.47),saffron=metal(0xff7127,.28)
export const seam=light(0x3eacfa),cold=light(0x5edbff),azure=light(0x077be0)
export const top=[-PI/2,0,0],bottom=[PI/2,0,0],both=[-1,1]
export const sideRot=s=>[0,s*PI/2,0]

// The profile at each bulkhead is an octagon. Linear sections give the hull a
// crisp chine, while closely spaced stations form the bevelled panel edges.
export function loft(k,stations,mat,cut=.36){
 const pts=[],norm=[]
 function tri(a,b,c){
  const n=V().subVectors(b,a).cross(V().subVectors(c,a)).normalize()
  for(const p of [a,b,c]){pts.push(p.x,p.y,p.z);norm.push(n.x,n.y,n.z)}
 }
 const rings=stations.map(([z,x,y,w,h,cw=cut,ch=cw])=>{
  const x0=1-cw,y0=1-ch
  return [[x0,1],[-x0,1],[-1,y0],[-1,-y0],[-x0,-1],[x0,-1],[1,-y0],[1,y0]].map(([a,b])=>V(x+a*w,y+b*h,z))
 })
 for(let j=1;j<rings.length;j++){
  const a=rings[j-1],b=rings[j]
  for(let i=0;i<8;i++){
   const l=(i+1)%8
   tri(a[i],a[l],b[l]);tri(a[i],b[l],b[i])
  }
 }
 const a=rings[0],b=rings.at(-1)
 for(let i=1;i<7;i++){tri(a[0],a[i+1],a[i]);tri(b[0],b[i],b[i+1])}
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
 g.setAttribute('normal',new T.Float32BufferAttribute(norm,3))
 return k.add(g,mat,[0,0,0])
}
// Top-view polygon in ship coordinates, with a chamfer on the upper surface.
export function plate(k,pts,y,h,c,b=0,s=1){
 k.at([0,0,0],bottom,()=>k.poly(pts.map(([x,z])=>[s*x,z]),-y,h,c,b))
}
// Port/starboard mirrored profile plate running along a vertical surface.
export function fin(k,pts,x,h,c,b=0,s=1){
 k.at([s*x,0,0],sideRot(s),()=>k.poly(pts.map(([z,y])=>[-s*z,y]),0,h,c,b))
}
export function band(k,x,y,z,r,d,c,rFront=r,seg=28,open=false){
 k.cyl(x,y,z,r,rFront,d,c,turnX,seg,open)
}
export function textMap(title,subtitle,logoColor,mainColor='#edf7ff',bg=null){
 return stamp('ast'+[title,subtitle,logoColor,mainColor,bg].join('-'),1024,232,(g,w,h)=>{
  if(bg){g.fillStyle=bg;g.fillRect(0,0,w,h)}
  path(g,[13,169,103,17,150,36,46,193],logoColor,1,true)
  path(g,[78,207,165,71,220,203,169,168],mainColor,1,true)
  geoText(g,title,246,92,111,mainColor,'Orbit','left',700,12)
  geoText(g,subtitle,251,186,38,mainColor,'Plex','left',500,8)
 })
}
export function beacon(k,x,y,z,c=ice,r=.14){
 k.box(x,y,z,r*2,r*.9,r*2,c)
}
