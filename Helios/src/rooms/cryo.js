import * as T from 'three'
import {PI,geoText,path,panel,pad,V,damp} from '../common.js'
import {Kit,light,metal,graphite,carbon,edge,silver,porcelain,ice,teal,amber,stamp,glow,oct} from '../forge.js'
import {pearl,coal,yaw,signed} from './suite.js'
import {ocean,navy,monitor,txt,mfdBackground} from './fixtures.js'
const frostV=`
 varying vec3 point,dir,n;
 void main(){
  point=position;
  vec4 mv=modelViewMatrix*vec4(position,1.);
  dir=-mv.xyz;
  n=normalize(normalMatrix*normal);
  gl_Position=projectionMatrix*mv;
 }
`
const frostF=`
 varying vec3 point,dir,n;
 uniform float t,scan;
 float band(float a,float b){return 1./(1.+a*a/(b*b));}
 void main(){
   vec3 N=normalize(n),V=normalize(dir);
   float fr=pow(clamp(1.-dot(N,V),.0,1.),1.8);
   float x=point.x, y=point.y;
   float streak=band(abs(x)-.307,.016)+.4*band(abs(x)-.255,.009);
   float mist=sin(7.*x+4.*y+t*.57)*sin(5.*x-3.*y+.4*t)+.68*cos(23.*x+7.*y+.5*t);
   float frost=smoothstep(.34,1.1,abs(y+.13+mist*.11));
   float line=band(y-.993*sin(t*2.2),.023)*scan;
   vec3 c=mix(vec3(.01,.246,.41),vec3(.08,.767,.83),.5*fr+frost*.5);
   c+=vec3(.227,.55,.66)*(fr+.62*streak)+vec3(.23,.98,.68)*line;
   c+=vec3(.27,.42,.47)*frost*.53+mist*.038;
   gl_FragColor=sRGBTransferEOTF(vec4(c,clamp(.41+.38*fr+.31*frost+.19*streak+.51*line,.0,.97)));
   #include <colorspace_fragment>
 }
`
function vitals(g,w,h,scan=false){
 const green=scan?'#6dffb8':'#5de8f5',dim='#80afb8'
 mfdBackground(g,w,h,scan?'BIO SCAN  /  ACTIVE':'CRYOSTASIS  /  VITALS',green)
 for(let j=0;j<8;j++){
  const x=(j%2)*.5*w+18,y=78+Math.floor(j/2)*94
  panel(g,x,y,w*.5-35,81,4,'#173244')
  panel(g,x,y,6,81,0,green)
  txt(g,'P – '+pad(j+1),x+25,y+23,22,green)
  txt(g,scan?'SCANNING':'STABLE',x+25,y+55,18,'#e4faff')
  const points=[]
  for(let i=0;i<157;i++){
   const u=(i+20*j)%52
   points.push(x+164+i*1.14,y+39+Math.sin(i*.132+j*2)*2.4+(u===15||u===19?10:u>15&&u<19?-26:0))
  }
  path(g,points,green,2)
  txt(g,(23+j%3)+' BPM',x+457,y+25,20,green,'right','Plex')
  txt(g,'+4.2 °C',x+457,y+54,20,'#cdeeff','right','Plex')
 }
 txt(g,'COOLANT  /  99.7%',24,478,21,'#fff')
 txt(g,'08   /   08',w-26,478,25,green,'right')
}
function backupSuit(k){
 const suite=metal(0x9ebfcb,.17),soft=metal(0x2c4859,.12)
 k.oval(0,.749,-.047,.398,.41,.426,pearl,null,16)
 k.oval(0,.759,.063,.346,.256,.241,graphite,null,16)
 k.oval(0,.797,.107,.314,.089,.165,metal(0x315565,.7),null,12)
 k.cyl(0,.533,-.015,.22,.193,.084,silver,null,16)
 k.cyl(0,.248,-.032,.281,.223,.512,suite,null,14)
 k.cyl(0,-.021,-.032,.244,.236,.131,soft,null,14)
 k.cyl(0,-.124,-.032,.249,.221,.111,suite,null,14)
 k.box(0,.297,.17,.291,.193,.056,silver,.018)
 k.box(0,.301,.203,.202,.106,.03,navy)
 k.box(0,.322,.22,.122,.02,.021,teal)
 for(let s of [-1,1]){
  k.oval(s*.261,.409,-.029,.184,.221,.168,suite,null,10)
  k.rod([s*.286,.393,-.024],[s*.302,.054,.037],.079,suite,10)
  k.rod([s*.305,.082,.049],[s*.294,-.232,.09],.068,soft,10)
  k.oval(s*.294,-.253,.091,.132,.201,.134,suite,null,9)
  k.rod([s*.131,-.12,-.03],[s*.108,-.557,-.025],.11,suite,12,.085)
  k.rod([s*.108,-.532,-.023],[s*.112,-.922,-.031],.092,soft,12,.071)
  k.oval(s*.112,-.943,.023,.162,.135,.291,suite,null,10)
  k.rod([s*.106,.086,.197],[s*.208,.483,.161],.024,graphite,8)
 }
}
function pod(k,index,canopy,frost,scans){
 const s=index<4?-1:1,x=s*3.65,z=-4.51+(index%4)*2.867
 const a=-s*1.043
 k.block(x,z,2.348,2.22)
 k.at([x,0,z],yaw(a),()=>{
  k.box(0,.246,0,1.783,.412,2.178,graphite,.103)
  k.box(0,.414,0,1.729,.232,2.11,porcelain,.096)
  k.box(0,.191,1.119,1.334,.041,.029,ice)
  k.box(0,.819,-.417,1.326,.797,1.171,coal,.107)
  for(let side of [-1,1]){
   k.rod([side*.717,.418,-.775],[side*.658,2.854,-.661],.086,edge,10)
   k.rod([side*.717,.614,-.775],[side*.702,1.634,-.723],.107,silver,10)
   k.box(side*.707,.473,.467,.135,.227,.972,edge,.046)
   k.box(side*.707,.556,.503,.102,.127,.634,teal,.032)
  }
  k.at([0,1.887,.051],[-.306,0,0],()=>{
   k.poly(oct(1.591,2.931,.266),-.214,.612,porcelain,.068)
   k.poly(oct(1.469,2.822,.288),.086,.178,edge,.041)
   k.poly(oct(1.281,2.691,.26),.173,.074,carbon,.027)
   k.poly(oct(1.176,2.563,.25),.211,.046,ocean,.017)
   k.at([0,0,.277],null,()=>backupSuit(k))
   k.attach(new T.Mesh(canopy,frost),[0,.007,.302],null,[1,1,.67])
   for(let d of [-1,1]){
    k.box(d*.694,0,.201,.131,1.973,.189,porcelain,.047)
    k.box(d*.546,0,.239,.031,1.976,.074,ice)
    k.box(d*.705,0,.316,.052,1.578,.048,teal)
    for(let j of [-1,1]){
     k.box(d*.714,j*.938,.166,.241,.208,.349,graphite,.032)
     k.box(d*.714,j*.938,.348,.14,.106,.027,silver)
     k.box(d*.714,j*.938,.368,.078,.039,.024,amber)
     k.beam([d*.527,j*.954,.284],[d*.289,j*1.248,.301],.046,.066,teal)
    }
   }
   k.box(0,1.284,.231,.713,.214,.158,graphite,.035)
   signed(k,0,1.292,.315,.656,.169,'P   '+pad(index+1))
   k.poly(oct(1.318,.227,.066),.446,.093,porcelain,.032)
   // A narrow retaining belt leaves the vitals strip clear of the visor.
   k.box(0,-1.128,.436,1.207,.354,.255,porcelain,.079)
   k.box(0,-1.125,.572,.901,.248,.067,graphite,.023)
   for(let j=0;j<11;j++){
    k.box((j-5)*.071,-1.125,.616,.047,.112,.023,j<8?teal:edge)
    k.box((j-5)*.071,.012,.512,.035,.046,.028,j===5?ice:edge)
   }
   const rail=new Kit()
   rail.box(0,0,0,1.347,.043,.074,light(0x69ffab,1.39))
   for(let side of [-1,1])rail.box(side*.692,0,-.124,.106,.119,.412,light(0x74ffb9,1.06))
   glow(rail,0,0,.057,1.82,.316,0x38ff97,.57)
   const o=k.attach(rail.end(),[0,0,.702])
   // Lift along the local pod axis, even after the bay has been rotated.
   scans.push({o,home:o.position.clone(),dy:V(0,1,0).applyQuaternion(o.quaternion)})
  })
 })
}
function consoleBay(k){
 const texA=stamp('vitals',1024,512,vitals),texB=stamp('vitalsScan',1024,512,(g,w,h)=>vitals(g,w,h,true))
 const z=-2.09
 k.block(0,z,2.581,1.008)
 k.box(0,.114,z,2.556,.18,.992,graphite,.062)
 k.box(0,.188,z,2.398,.053,.911,teal,.02)
 k.box(0,.551,z,2.168,.737,.715,porcelain,.11)
 k.box(0,.603,z+.39,1.638,.462,.073,graphite,.038)
 signed(k,0,.601,z+.442,1.492,.208,'STASIS  /  08','#7cf5ff')
 k.box(0,.977,z,2.867,.255,1.172,edge,.105)
 for(let i=0;i<2;i++)for(let j=0;j<5;j++){
  k.box((i?1:-1)*(1.174-j*.102),1.124,z+.438,.076,.059,.098,j===1?amber:teal,.012)
 }
 monitor(k,0,1.613,z-.124,2.291,1.146,texA,[-.272,0,0],true)
 const screen=k.root.children.find(c=>c.material?.map===texA)
 glow(k,0,1.602,z+.196,2.838,1.686,0x3fd8ff,.103)
 return flag=>{if(screen)screen.material.map=flag?texB:texA}
}
function coolant(k){
 for(const s of [-1,1]){
  for(let j=0;j<4;j++){
   const z=-4.5+j*2.824
   k.block(6.657*s,z,1.403,2.491)
   k.at([s*6.749,0,z],yaw(-s*PI/2),()=>{
    k.box(0,2.173,-.073,2.473,4.238,.694,edge,.087)
    k.box(0,1.954,.214,2.168,3.488,.154,graphite,.052)
    for(let n of [-1,0,1]){
     const x=n*.61
     k.cyl(x,1.982,.348,.247,.247,2.681,n?0x427593:0x2a8a9d,null,16)
     k.cyl(x,1.994,.374,.218,.218,2.179,n?teal:ice,null,16)
     for(let y of [.901,1.61,2.349,3.046])k.cyl(x,y,.343,.276,.276,.112,silver,null,16)
    }
    k.box(0,3.522,.286,2.316,.29,.437,porcelain,.048)
    k.box(0,3.482,.521,1.874,.049,.053,teal)
    k.box(0,.314,.297,2.233,.564,.762,porcelain,.067)
   })
  }
  k.box(s*2.387,.021,-.36,.126,.031,12.259,ice)
  k.box(s*4.352,3.829,-.369,.581,.613,12.553,edge,.071)
  k.box(s*4.273,3.496,-.368,.331,.074,12.221,teal)
  for(let j=0;j<4;j++){
   const z=-4.51+2.867*j
   k.rod([s*4.283,3.676,z],[s*3.906,3.027,z-.291],.087,silver)
   k.rod([s*4.283,3.676,z+.244],[s*3.906,3.027,z-.053],.061,ice)
  }
 }
}
export function cryo(k){
 const scans=[]
 const canopy=new T.CapsuleGeometry(.498,1.38,7,22)
 const frost=new T.ShaderMaterial({uniforms:{t:{value:0},scan:{value:0}},vertexShader:frostV,fragmentShader:frostF,transparent:true,depthWrite:false})
 for(let i=0;i<8;i++)pod(k,i,canopy,frost,scans)
 coolant(k)
 const display=consoleBay(k)
 let active=false
 k.animate((t,dt)=>{
  frost.uniforms.t.value=t
  frost.uniforms.scan.value=damp(frost.uniforms.scan.value,+active,6,dt)
  const blend=frost.uniforms.scan.value
  k.lights.accent.value.setRGB(.29+.04*blend,.988,1.-.41*blend)
  for(const {o,home,dy} of scans){
   o.visible=active
   if(active)o.position.copy(home).addScaledVector(dy,.978*Math.sin(2.2*t))
  }
 })
 k.action(0,-1.52,6.92,()=>active?'结束生命体征扫描':'扫描八台冬眠舱',()=>{
  active=!active;display(active)
  return active?'生命体征扫描启动，八台冬眠舱运行正常':'扫描结束，冬眠舱转入自动监护'
 })
 k.floorArt=g=>{
  for(let s of [-1,1]){
   path(g,[s*1.876,-5.843,s*1.876,4.451,s*1.079,5.463,s*1.079,6.846],'#c8feff',.048)
   for(let j=0;j<28;j++){
    const z=-5.58+j*.344
    path(g,[s*1.956,z,s*2.125,z-.097],'#9ee9ffae',.065)
   }
  }
  geoText(g,'P O D    A R R A Y',0,1.159,.186,'#d0f8fe','Space','center',700)
 }
}
