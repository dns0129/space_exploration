import * as T from 'three'
import {PI,TAU,geoText,path,random} from '../common.js'
import {metal,graphite,carbon,edge,silver,chalk,ice,glow} from '../forge.js'
import {brass,linen,ivory,warm,yaw,fabric} from './suite.js'
export const ocean=fabric(0x14667a,.14),rust=fabric(0xb84e24,.09),hide=fabric(0x675044,.11),navy=fabric(0x1e2d3c,.05)
const leaves=new Map()
function leafShape(curve){
 if(leaves.has(curve))return leaves.get(curve)
 const verts=[],idx=[]
 for(let i=0;i<=7;i++){
  const t=i/7,s=Math.sin(t*PI)**.7,w=(s+.014)*(.65+t*.49),rise=t*(1.4-t*curve),z=t*t*.82
  verts.push(-w*.5,rise-s*.119,z, 0,rise,z-.044*s, w*.5,rise-s*.087,z-.032)
  if(!i)continue
  for(let j=0;j<2;j++){
   const a=(i-1)*3+j
   idx.push(a,a+1,a+3,a+1,a+4,a+3)
  }
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));geo.setIndex(idx);geo.computeVertexNormals()
 const rev=geo.clone(),ind=rev.index.array
 for(let i=0;i<ind.length;i+=3){const t=ind[i];ind[i]=ind[i+1];ind[i+1]=t}
 rev.computeVertexNormals()
 leaves.set(curve,[geo,rev]);return [geo,rev]
}
export function foliage(k,x,y,z,h,seed=107,count=16,palette=[0x337641,0x55964b,0x386e3e,0x789f42,0x79ac48,0x1b5d43]){
 const rnd=random(seed)
 for(let q=0;q<count;q++){
  const a=q*2.39996,pro=q/count
  const size=h*(.73+rnd()*.37)
  const mat=metal(palette[Math.floor(rnd()*palette.length)],.13)
  const bend=pro>.66?1.32:pro>.35?1.06:.76
  const length=size*(.84-.52*pro+rnd()*.21)
  const P=[x+Math.sin(a)*h*.043,y+h*(.21-.189*pro),z+Math.cos(a)*h*.043]
  const rot=[.21*pro-.41+rnd()*.24,a,.28*rnd()-.14]
  const scale=[size*(.115+rnd()*.174),size*(1.52-.64*pro),length]
  for(const g of leafShape(bend))k.add(g,mat,P,rot,scale)
 }
}
export function potted(k,x,y,z,h=1.6,seed=25,shade=chalk,n=18){
 const r=h*.19
 if(y>.12)k.contact?.(x,y,z,r*3.43,r*3.13,.67)
 k.cyl(x,y+.046*h,z,r*.74,r*.7,h*.092,graphite,null,18)
 k.cyl(x,y+.17*h,z,r,r*.76,h*.253,shade,null,18)
 k.cyl(x,y+.31*h,z,r*1.024,r*.956,h*.043,shade===chalk?brass:silver,null,18)
 k.cyl(x,y+.332*h,z,r*.93,r*.957,.009,0x312423,null,18)
 foliage(k,x,y+h*.32,z,h*.54,seed,n)
}
export function pendant(k,x,y,z,r=.35,shade=brass,lightMat=warm){
 const d=4.62-y
 k.cyl(x,4.485,z,r*.48,r*.35,.216,graphite,null,16)
 k.cyl(x,y+d/2,z,.017,.017,d,graphite,null,8)
 k.cyl(x,y+.374,z,r*.211,r*.214,.159,shade,null,16)
 k.cyl(x,y+.19,z,r*.247,r,.283,shade,null,36)
 k.cyl(x,y+.038,z,r*.895,r*.926,.051,graphite,null,36)
 k.cyl(x,y+.009,z,r*.763,r*.784,.03,lightMat,null,36)
 k.oval(x,y-.013,z,.224,.167,.224,lightMat,null,14)
 glow(k,x,y-.103,z,1.446,.573,shade===brass?0xffbb76:0x8aeeff,.19)
}
export function books(k,x,y,z,n=11,seed=77){
 const rnd=random(seed),palette=[0x213747,0x934922,0xb8ab97,0xe2dbc5,0x577a77,0xdb7526]
 let dx=x
 for(let i=0;i<n;i++){
  const w=.038+rnd()*.036,h=.217+rnd()*.093,d=.141+rnd()*.038
  k.box(dx+w/2,y+h/2,z,w,h,d,palette[Math.floor(rnd()*palette.length)])
  k.box(dx+w/2,y+h*.84,z+d/2,w*.83,.012,.004,brass)
  if(i%3!==0)k.box(dx+w/2,y+h*.34,z+d/2,w*.49,h*.292,.005,linen)
  dx+=w+.005
 }
 k.contact?.((x+dx)/2,y,z,(dx-x)*1.34,.387,.63)
}
export function mug(k,x,y,z,c=chalk){
 k.contact?.(x,y,z,.373,.342,.66)
 k.cyl(x,y+.009,z,.108,.096,.016,c,null,18)
 k.cyl(x,y+.082,z,.079,.059,.133,c,null,18)
 k.cyl(x,y+.149,z,.065,.065,.004,0x391f11,null,18)
 k.hoop(x+.081,y+.083,z,.043,.011,c,null,TAU,11,5)
}
export function seat(k,x,z,angle,c=navy,shell=ivory){
 k.at([x,0,z],yaw(angle),()=>{
  k.cyl(0,.043,0,.26,.312,.075,graphite,null,18)
  k.cyl(0,.235,0,.078,.106,.336,silver,null,12)
  k.box(0,.423,0,.637,.11,.647,shell,.045)
  k.box(0,.526,0,.588,.144,.603,c,.065)
  k.box(0,.829,-.318,.641,.849,.116,shell,.049,[-.128,0,0])
  k.box(0,.862,-.233,.553,.727,.129,c,.057,[-.128,0,0])
  k.box(0,1.275,-.367,.564,.187,.161,c,.065,[-.128,0,0])
  k.box(0,.988,-.417,.239,.049,.021,graphite)
  k.box(0,.99,-.437,.146,.013,.02,k.led??ice)
  for(let s of [-1,1]){
   k.rod([s*.314,.446,.056],[s*.335,.696,.187],.029,shell,8)
   k.box(s*.338,.707,.023,.086,.064,.381,c,.025)
  }
 })
}
export function monitor(k,x,y,z,w,h,map,rot,stand=false){
 k.at([x,y,z],rot,()=>{
  k.box(0,0,-.054,w+.143,h+.162,.128,graphite,.047)
  k.box(0,0,.027,w+.041,h+.054,.051,carbon,.019)
  k.box(0,-h*.5-.04,.064,w*.124,.008,.012,k.led??ice)
  k.plane(0,0,.056,w,h,map,null,{transparent:false,depthWrite:true})
  if(stand){
   k.box(0,-h*.49,-.108,w*.14,h*.54,.102,edge,.023)
   k.box(0,-h*.773,-.051,w*.51,.035,.207,graphite,.009)
  }
 })
}
export const txt=(g,t,x,y,s=24,c='#e2f7ff',align='left',font='Space',pad=2)=>geoText(g,t,x,y,s,c,font,align,600,pad)
export function mfdBackground(g,w,h,label,col='#66e2fb'){
 const grad=g.createLinearGradient(0,0,w,h)
 grad.addColorStop(0,'#102b3b');grad.addColorStop(.74,'#050d18');grad.addColorStop(1,'#0d2335')
 g.fillStyle=grad;g.fillRect(0,0,w,h)
 g.lineWidth=1;g.strokeStyle='#5b93ad22'
 for(let y=0;y<h;y+=34)for(let x=0;x<w;x+=34)g.strokeRect(x,y,34,34)
 g.fillStyle=col;g.fillRect(19,16,8,23)
 txt(g,label,42,29,23,'#fff','left','Space',3)
 txt(g,'HLS–07',w-21,29,18,col,'right','Plex')
 path(g,[15,55,w-16,55],col,2)
}
