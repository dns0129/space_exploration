import * as T from 'three'
import {PI,TAU,path,circle,random,pad,damp} from '../common.js'
import {Kit,graphite,silver,porcelain,teal,turnX,stamp,glow} from '../forge.js'
import {brass,oak,linen,ivory,warm,coal,yaw,signed} from './suite.js'
import {ocean,rust,hide,navy,potted,pendant,books,mug,seat,txt} from './fixtures.js'

function mural(k,x,y,z,w,h){
 const map=stamp('habitatEvening',1024,512,g=>{
  const grad=g.createLinearGradient(0,0,0,512)
  grad.addColorStop(0,'#243948');grad.addColorStop(.42,'#d77742');grad.addColorStop(.81,'#ffdc96');grad.addColorStop(1,'#bc593d')
  g.fillStyle=grad;g.fillRect(0,0,1024,512)
  const rnd=random(188)
  for(let j=0;j<430;j++)circle(g,1024*rnd(),238*rnd(),rnd()*1.35,'#fffceaae',1,0,TAU,true)
  for(let j=0;j<5;j++)circle(g,596,241,119+15*j,'#fdf2cf3b',1)
  circle(g,596,241,103,'#ffefbf',1,0,TAU,true)
  for(const [i,c] of ['#c97d55','#ad6754','#754356','#472d3b','#20293d','#0e1b2c'].entries()){
   const p=[0,512]
   for(let j=0;j<1030;j+=3){
    const slope=47*Math.sin(j*.006+i*1.41)+14*Math.sin(j*.019+i)+9*Math.sin(j*.042-i*.33)
    p.push(j,269+i*44+slope+rnd()*6)
   }
   p.push(1024,512);path(g,p,c,1,true)
  }
  for(let i=0;i<4;i++)path(g,[39+i*14,454,48+i*14,436],'#ffd190',6)
  txt(g,'T E R R A    /    0 3',116,446,22,'#ffe4b0','left','Space',2)
 })
 k.box(x,y,z,w+.18,h+.18,.106,brass,.032)
 k.box(x,y,z+.067,w+.076,h+.076,.064,graphite,.018)
 k.plane(x,y,z+.103,w,h,map,null,{transparent:false,depthWrite:true})
}
function sleeping(k){
 k.at([-7.112,0,-.051],yaw(PI/2),()=>{
  for(let s of [-1,1]){
   const dx=s*2.51
   k.box(dx,1.902,.51,4.969,3.782,1.297,ivory,.108)
   k.box(dx,3.749,.598,4.943,.286,1.502,oak,.06)
   k.box(dx,3.871,1.279,4.61,.034,.053,warm)
   k.box(dx,.238,.779,4.93,.367,1.219,oak,.055)
   for(let j=0;j<2;j++){
    const y=.381+j*1.58
    k.at([dx,y,0],null,()=>{
     k.box(0,.782,1.034,4.547,1.481,.452,hide,.129)
     k.box(0,.77,1.267,4.317,1.408,.144,navy,.065)
     k.box(0,.847,1.344,3.894,1.032,.075,oak,.036)
     k.box(0,.115,1.387,4.125,.24,.807,porcelain,.091)
     k.box(.484,.266,1.389,2.981,.239,.774,ocean,.093)
     k.box(-.988,.33,1.399,.332,.233,.776,linen,.082)
     k.box(-1.576,.371,1.385,.692,.231,.692,ivory,.106,[0,0,-.139])
     k.box(0,1.495,1.258,4.577,.175,1.17,ivory,.082)
     k.box(0,1.439,1.591,4.119,.035,.218,warm)
     k.box(-1.667,.868,1.429,.453,.537,.061,navy,.024)
     for(let a=0;a<3;a++)k.box(-1.649,.744+.109*a,1.483,.289,.052,.029,a===1?teal:warm)
     k.box(0,.058,1.775,4.279,.151,.064,brass,.023)
     for(let a=0;a<8;a++)k.box(1.148+.127*a,.743,1.694,.142,1.365,.149,a%2?linen:ivory,.069)
     for(let a of [-1,1])k.rod([a*1.868,.13,1.852],[a*1.868,.457,1.852],.029,brass,9)
     k.rod([-1.873,.45,1.852],[1.873,.45,1.852],.023,brass,9)
     k.box(.75,.062,1.812,.754,.147,.037,graphite)
     signed(k,.745,.064,1.839,.686,.113,'CREW  /  '+pad(1+j+(s>0?2:0)),'#ffc499')
    })
   }
  }
  for(let s of [-1,1])k.rod([s*.251,.164,1.947],[s*.251,3.596,1.749],.037,brass,10)
  for(let j=0;j<10;j++)k.rod([-.25,.34+j*.313,1.935-j*.018],[.25,.34+j*.313,1.935-j*.018],.029,silver,10)
 })
 k.block(-6.27,-.05,2.31,10.17)
}
function commons(k){
 // Library wall, climate-controlled cabinets and a deliberately warm art panel.
 k.at([7.15,0,0],yaw(-PI/2),()=>{
  k.box(0,1.906,.317,10.311,3.783,.696,oak,.081)
  k.box(0,1.947,.708,10.104,3.415,.126,hide)
  k.box(0,.683,.952,10.247,1.146,.467,ivory,.054)
  for(let i=-5;i<=5;i++){
   const x=i*.924
   k.box(x,.673,1.192,.898,1.029,.063,linen,.028)
   k.box(x,.973,1.239,.344,.054,.039,brass)
  }
  k.box(0,1.279,.92,10.38,.117,.833,brass,.028)
  k.box(0,3.649,.91,10.381,.223,.841,oak,.033)
  k.box(0,3.566,1.244,10.07,.042,.056,warm)
  mural(k,0,2.464,.806,3.57,1.837)
  for(let s of [-1,1]){
   for(let j=0;j<3;j++)k.box(s*(2.089+j*1.452),2.42,.92,.115,2.264,.836,brass)
   for(let j=0;j<3;j++){
    const y=1.34+j*.718
    k.box(s*3.542,y,.973,2.912,.084,.706,oak)
    k.box(s*3.542,y-.036,1.317,2.778,.031,.053,warm)
    for(let n=0;n<2;n++){
     const x=s*(2.83+n*1.436)
     if((j+n)%3===1)potted(k,x,y+.044,1.114,.646,n*152+j,ivory,11)
     else{
      books(k,x-.51,y+.044,1.163,12,413+47*j+14*n)
      k.contact(x+.341,y+.044,1.106,.479,.504,.66)
      k.box(x+.341,y+.207,1.118,.287,.332,.381,navy,.028)
      k.box(x+.341,y+.277,1.317,.139,.043,.025,brass)
     }
    }
   }
  }
 })
 k.block(6.52,0,1.424,10.41)
}
// A curved sewn shell with a compressed seam and a fine welt.
let cushion
function cushionShape(){
 if(cushion)return cushion
 const n=14,verts=[],idx=[],border=[]
 const pos=(u,v,side)=>{
  const bulge=Math.max(0,(1-u*u)*(1-v*v))**.48
  const crease=Math.sin(u*16+v*3.7)*v**4+Math.sin(v*12)*u**4
  const raised=.144-.027*Math.exp(-8*(u*u+v*v))+.011*crease
  return new T.Vector3(u*(.332-.046*v**4),v*(.316-.043*u**4)+.012*Math.sin(3*u),side*bulge*raised)
 }
 for(const s of [-1,1]){
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
   const i=verts.length/3
   const p=pos(x*2/n-1,y*2/n-1,s)
   verts.push(...p.toArray())
   if(x&&y){
    const a=i-n-2,b=a+1,c=i-1
    if(s>0)idx.push(a,b,i,a,i,c)
    else idx.push(a,i,b,a,c,i)
   }
  }
 }
 for(let j=0;j<4*n;j++){
  const q=(j%n)*2/n-1
  const [u,v]=[[q,-1],[1,q],[-q,1],[-1,-q]][Math.floor(j/n)]
  border.push(pos(u,v,1))
 }
 const cloth=new T.BufferGeometry()
 cloth.setAttribute('position',new T.Float32BufferAttribute(verts,3))
 cloth.setIndex(idx);cloth.computeVertexNormals()
 const seam=new T.TubeGeometry(new T.CatmullRomCurve3(border,true),n*4,.0066,5,true)
 cushion={cloth,seam}
 return cushion
}
function sofa(k,x,z,a){
 k.at([x,0,z],yaw(a),()=>{
  k.box(0,.147,0,3.527,.226,1.103,oak,.09)
  k.box(0,.272,0,3.913,.237,1.189,hide,.11)
  k.box(0,.692,-.512,3.937,1.092,.285,rust,.13,[-.115,0,0])
  for(let s of [-1,1]){
   k.box(1.852*s,.674,.026,.317,.824,1.274,rust,.14)
   k.box(1.862*s,.896,.068,.322,.109,1.02,brass,.049)
  }
  for(let j=-1;j<=1;j++){
   const x=j*1.116
   k.box(x,.511,.127,1.1,.305,.977,linen,.14)
   k.box(x,.945,-.351,1.102,.895,.347,linen,.15,[-.169,0,0])
   k.box(x,.873,-.144,.744,.213,.223,ivory,.1)
   if(j){
    const {cloth,seam}=cushionShape()
    k.at([x*1.138,.919,.082],[-.381,j*.194,j*.133],()=>{
     k.add(cloth,j===1?ocean:rust,[0,0,0])
     k.add(seam,brass,[0,0,0])
    })
    k.contact(x*1.138,.663,.183,.851,.54,.548)
   }
  }
  for(let j=0;j<4;j++){
   const x=-1.252+j*.846
   k.box(x,.198,.558,.652,.019,.037,warm)
  }
 })
 k.block(x,z,1.42,3.932)
}
function table(k){
 k.round(0,-.68,.985)
 k.at([0,0,-.68],null,()=>{
  k.cyl(0,.084,0,.512,.597,.135,graphite,null,32)
  k.cyl(0,.139,0,.514,.528,.071,brass,null,32)
  k.cyl(0,.291,0,.566,.419,.284,oak,null,32)
  k.cyl(0,.487,0,1.018,.939,.144,brass,null,52)
  k.cyl(0,.564,0,.989,.997,.037,oak,null,52)
  k.hoop(0,.592,0,.913,.012,brass,turnX)
  k.contact(.557,.583,-.244,.461,.441,.69)
  k.contact(-.27,.583,.462,.791,.553,.58)
  potted(k,-.178,.588,-.141,.657,552,ivory)
  mug(k,.564,.585,.296)
  k.cyl(.557,.697,-.244,.091,.126,.216,ivory,null,18)
  k.cyl(.557,.866,-.244,.061,.102,.132,brass,null,22)
  k.cyl(.557,.942,-.244,.07,.07,.023,ivory,null,18)
  k.oval(.557,.961,-.244,.058,.047,.058,brass,null,10)
  k.hoop(.684,.789,-.244,.08,.017,brass,null,TAU,15)
  k.rod([.467,.744,-.244],[.354,.848,-.244],.041,ivory,10,.023)
  k.rod([.358,.844,-.244],[.332,.856,-.244],.023,brass,10,.022)
  for(let i=0;i<3;i++){
   k.box(-.27,.611+i*.056,.462,.462,.052,.315,[navy,rust,ocean][i],.009,yaw(.252*i))
   k.box(-.27,.611+i*.056,.462,.447,.035,.323,ivory,0,yaw(.252*i))
  }
 })
}
function mobile(k){
 // A brass kinetic orrery at the centre of the ceiling.
 k.cyl(0,3.923,-.68,.017,.017,.959,brass,null,12)
 k.oval(0,3.375,-.68,.489,.489,.489,warm,null,22)
 glow(k,0,3.378,-.277,1.33,1.33,0xffb052,.31)
 const orbits=[]
 for(let i=0;i<3;i++){
  const r=.673+i*.46,m=new Kit()
  m.hoop(0,0,0,r,.016,brass,turnX,TAU,68,5)
  m.oval(r,0,0,.22,.22,.22,[ocean,brass,rust][i])
  m.oval(-r,0,0,.131,.131,.131,warm)
  if(i===2)m.hoop(r,0,0,.176,.008,ivory,[1.226,.12,.73])
  const o=k.attach(m.end(),[0,3.369,-.68],[0,0,(i-1)*.273])
  orbits.push(o)
 }
 k.animate(t=>orbits.forEach((o,i)=>o.rotation.y=t*[.29,-.211,.161][i]+1.8*i))
}
function blinds(k){
 const shutters=[]
 for(let j=0;j<3;j++){
  const b=new Kit()
  b.box(0,-1.84,0,4.294,3.685,.096,navy,.036)
  for(let i=0;i<19;i++){
   b.box(0,-.089-i*.191,.062,4.225,.187,.068,coal,.019)
   b.box(0,-.181-i*.191,.094,4.192,.015,.027,oak)
  }
  b.box(0,-3.675,.036,4.321,.119,.183,brass,.025)
  b.box(0,-3.651,.144,3.943,.019,.033,warm)
  shutters.push(k.attach(b.end(),[(j-1)*4.322,4.26,-6.477]))
 }
 let night=false,state=0
 k.animate((t,dt)=>{
  state=damp(state,+night,2.6,dt)
  for(const shutter of shutters)shutter.scale.y=.012+.988*state
  k.lights.intensity.value=1.-.57*state
  k.lights.daylight.value=1.-state
  k.lights.accentLevel.value=.67+.96*state
 })
 k.action(0,-.68,6.47,()=>night?'打开观景窗帘':'开启睡眠模式',()=>{
  night=!night
  return night?'舷窗遮光帘已合拢，生活区灯光调暗':'已开启观景舷窗，照明恢复'
 })
}
export function lounge(k){
 sleeping(k);commons(k);table(k);mobile(k);blinds(k)
 for(let s of [-1,1]){
  sofa(k,2.217*s,-.68,-s*PI/2)
  for(let j of [-1,1]){
   potted(k,4.16*s,0,j*4.93,2.594,622+s+5*j)
   k.round(4.16*s,j*4.93,.541)
   pendant(k,4.041*s,3.026,j*2.833,.412)
  }
  seat(k,s*1.616,-4.892,-s*.58,ocean,ivory)
  k.block(s*1.616,-4.892,.816,.808)
 }
 k.floorArt=g=>{
  const x=0,z=-.68
  for(let [r,c] of [[3.393,'#5b3123'],[3.323,'#ceae7d'],[3.302,'#233a43'],[3.186,'#bc9866'],[3.136,'#203947']])circle(g,x,z,r,c,1,0,TAU,true)
  for(let r=.47;r<3.09;r+=.181)circle(g,x,z,r,'#88b1a047',.018)
  for(let j=0;j<52;j++){
   const a=j/52*TAU
   g.save();g.translate(x,z);g.rotate(a)
   path(g,[-.064,2.927,0,3.131,.064,2.927,0,2.76,-.064,2.927],'#dbb679a9',.025)
   g.restore()
  }
 }
}
