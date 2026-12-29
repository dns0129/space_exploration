import * as T from 'three'
import {PI,TAU,paint,path,panel,circle,pad,damp} from '../common.js'
import {Kit,metal,graphite,carbon,edge,silver,porcelain,ice,white,teal,red,turnX,stamp,glow,glass,vent} from '../forge.js'
import {coal,flat,yaw} from './suite.js'
import {navy,seat,monitor,txt,mfdBackground} from './fixtures.js'
import {hullPlan} from '../instruments.js'

const z0=-.67,warn='#ff7b5f',cold='#7feafd',gun=metal(0x394355,.48),steel=metal(0x57677c,.28)
function radarTexture(){
 return stamp('tac/radar',1024,1024,g=>{
  g.fillStyle='#04111c';g.fillRect(0,0,1024,1024)
  g.save();g.translate(512,512)
  for(let j=0;j<44;j++){
   const r=34+j*11
   circle(g,0,0,r,j%8?'#0e2d3e':'#418295',j%8?1:2)
  }
  for(let n=0;n<72;n++){
   const a=n*TAU/72
   g.save();g.rotate(a)
   path(g,[0,57,0,462],'#174356',1)
   path(g,[0,n%3?453:427,0,474],n%3?cold:warn,3)
   if(n%6===0)txt(g,String(n*5),0,-392,18,'#a2e5ef','center','Plex')
   g.restore()
  }
  for(const s of [-1,1])for(let j=0;j<7;j++){
   const a=.09+j*.172
   circle(g,0,0,484,s===1?cold:warn,7,a+(s>0?0:PI),a+.127+(s>0?0:PI))
  }
  g.restore()
 })
}
function systemsPanel(g,w,h,sim,side){
 const main=sim?warn:cold
 mfdBackground(g,w,h,sim?'FLEET   /   EXERCISE':'OPERATIONS   /   IDLE',main)
 if(side){
  g.drawImage(radarTexture().image,15,70,419,419)
  const pts=sim?[[144,118],[199,169],[312,207],[114,285]]:[[123,190],[316,282]]
  for(let [i,[x,y]] of pts.entries()){
   circle(g,x,y,12,main,3);circle(g,x,y,5,main,1,0,TAU,true)
   path(g,[x+8,y-7,x+26,y-28,x+68,y-28],main,2)
   txt(g,'R-'+pad(i+1),x+53,y-38,17,main,'center','Plex')
  }
 }else{
  for(let i=0;i<5;i++)circle(g,232,281,66+33*i,'#31596d',2)
  hullPlan(g,231,277,1.073,cold)
 }
 txt(g,sim?'编队推演':'作战系统',482,131,42,'#f2f7fd')
 txt(g,sim?'SIMULATED CONTACTS':'SENSOR NETWORK',486,192,28,main)
 for(let i=0;i<4;i++){
  const x=482,y=271+i*58
  txt(g,['RADAR','POWER','RELAY','DATALINK'][i],x,y,21,'#d4f0f8')
  for(let j=0;j<22;j++)panel(g,x+162+j*15,y-8,11,16,1,j<19+3*Math.sin(i+sim*4)?i%2===0?main:'#e5f2e8':'#183e53')
 }
}
function stationRow(k,boards){
 const texture=stamp('tac/sub',512,256,(g,w,h)=>{
  mfdBackground(g,w,h,'TAC  –  01',warn)
  for(let j=0;j<5;j++)circle(g,146,151,18+j*17,j===3?warn:'#6493ad',1.5)
  hullPlan(g,144,154,.448)
  for(let n=0;n<5;n++){
   const y=87+n*31
   panel(g,278,y,183-n*11,9,2,n===0?warn:cold)
  }
 })
 for(let s of [-1,1]){
  k.block(6.196*s,z0,2.07,9.682)
  k.at([s*6.858,0,z0],yaw(-s*PI/2),()=>{
   k.box(0,2.34,0,9.66,3.534,.378,gun,.071)
   const map=paint(1024,512,(g,w,h)=>systemsPanel(g,w,h,false,s===1))
   boards.push(map)
   monitor(k,0,2.811,.261,4.978,2.489,map,[.117,0,0])
   for(let d of [-1,1]){
    const x=d*3.61
    k.box(x,2.684,.197,1.816,2.781,.377,graphite,.061)
    monitor(k,x,3.34,.401,1.417,.709,texture)
    k.box(x,2.279,.428,1.462,.844,.154,edge,.047)
    vent(k,x,2.346,.543,1.248,.523,9,gun)
    k.box(x,1.947,.512,1.184,.056,.08,red)
    k.box(d*4.641,2.344,.241,.174,3.435,.173,carbon,.024)
    k.box(d*4.642,2.382,.358,.069,3.202,.082,red)
   }
   k.box(0,4.21,.169,9.431,.181,.541,graphite,.033)
   k.box(0,4.208,.458,8.971,.054,.044,red)
   k.box(0,.588,.645,9.613,1.031,1.569,coal,.128)
   k.box(0,.261,1.446,9.374,.058,.063,ice)
   k.box(0,1.099,.684,9.711,.184,1.837,gun,.054)
   for(let j=-1;j<=1;j++){
    const x=2.949*j
    monitor(k,x,1.428,1.148,1.212,.606,texture,[-.474,0,0])
    for(let n=0;n<9;n++){
     k.box(x+(n-4)*.123,1.222,1.487,.093,.071,.109,n===0?red:n%3?edge:teal,.017)
    }
    seat(k,x,2.058,PI,navy,steel)
    k.block(4.801*s,z0+x*s,.812,.859)
   }
  })
 }
}
const holoV=`
 attribute vec4 coating;
 varying vec3 p,n,v;
 varying float level;
 void main(){
  vec4 wp=modelViewMatrix*vec4(position,1.);
  p=position;
  n=normalize(normalMatrix*normal);
  v=-wp.xyz;
  level=coating.r;
  gl_Position=projectionMatrix*wp;
 }
`
const holoF=`
 varying vec3 p,n,v;
 varying float level;
 uniform float time,scan;
 void main(){
  vec3 N=normalize(n),V=normalize(v);
  float f=pow(clamp(1.-dot(N,V),0.,1.),1.79);
  float h=.52+.48*dot(normalize(vec3(-.27,.61,.75)),N);
  float r=abs(fract(time*.261)*4.35-2.21-p.z);
  float beam=.19/(.19+r);
  float lines=.1*sin(gl_FragCoord.y*1.9+time*2.);
  vec3 c=mix(vec3(.027,.247,.441),vec3(.114,.667,.89),h*level)+vec3(.19,.53,.67)*(f+beam+lines);
  c+=vec3(.99,.39,.14)*smoothstep(.872,1.,beam)*scan;
  gl_FragColor=sRGBTransferEOTF(vec4(c,.72+.238*f));
  #include <colorspace_fragment>
 }
`
function flagship(){
 // Lightweight, sectional representation of the twin-bow hull. Small relief is
 // exaggerated to make the deck levels legible on the mission table.
 const b=new Kit()
 function deck(pts,y,h,c){
  b.at([0,y,0],flat,()=>b.poly(pts,0,h,c))
 }
 deck([[-.097,1.784],[.097,1.784],[.388,.416],[.384,-1.043],[.276,-1.586],[-.276,-1.586],[-.384,-1.043],[-.388,.416]],.051,.342,steel)
 deck([[-.082,1.728],[.082,1.728],[.33,.36],[.321,-1.133],[.17,-1.407],[-.17,-1.407],[-.321,-1.133],[-.33,.36]],.22,.167,pearlColor)
 deck([[-.087,1.264],[.087,1.264],[.171,.946],[.118,.65],[-.118,.65],[-.171,.946]],.311,.122,silver)
 for(let s of [-1,1]){
  const side=pts=>pts.map(([x,y])=>[s*x,y])
  deck(side([[.236,.71],[.355,.624],[.973,-.892],[.947,-1.142],[.31,-1.08]]),-.035,.094,steel)
  deck(side([[.143,1.89],[.055,1.89],[.201,.58],[.336,-.09],[.429,.162]]),.124,.256,porcelain)
  deck(side([[.32,.55],[.417,.373],[.867,-.865],[.532,-.72]]),.061,.117,silver)
  b.cyl(.588*s,.057,.153,.118,.095,1.818,pearlColor,turnX,10)
  b.cyl(.588*s,.062,.91,.14,.146,.69,gun,turnX,10)
  b.cyl(.588*s,.071,1.286,.116,.154,.218,porcelain,turnX,12)
  for(let j=0;j<7;j++)b.box(.579*s,.173,.139+j*.082,.126,.053,.037,graphite)
  b.box(s*.909,.073,.984,.077,.271,.288,pearlColor,0,[.274,0,-.149*s])
  b.cyl(.278*s,.033,1.417,.147,.187,.564,porcelain,turnX,14)
  for(let j=0;j<8;j++)b.box(s*.267,.248,.136+j*.094,.128,.087,.048,graphite)
 }
 b.box(0,.223,.469,.315,.163,1.37,graphite)
 b.hoop(0,0,.612,.511,.053,porcelain,null,TAU,32)
 b.hoop(0,0,.786,.511,.035,silver,null,TAU,32)
 const body=b.end(),m=body.children[0]
 const mat=new T.ShaderMaterial({vertexShader:holoV,fragmentShader:holoF,uniforms:{time:{value:0},scan:{value:0}},transparent:true,depthWrite:true})
 m.material=mat
 const lines=new T.LineSegments(new T.EdgesGeometry(m.geometry,36),new T.LineBasicMaterial({color:0x8fe8ff,transparent:true,opacity:.856,depthWrite:false}))
 lines.renderOrder=3;body.add(lines)
 return {body,mat}
}
const pearlColor=metal(0xb5e4ea,.31)
function exercise(k,boards){
 const {body,mat}=flagship(),radius=2.33
 k.attach(body,[0,2.283,z0])
 const shipGlow=glow(k,0,2.272,z0,5.312,2.98,0x49cbff,.25)
 const fleet=[]
 function icon(hostile){
  const b=new Kit(),col=hostile?red:teal
  b.at([0,0,0],flat,()=>b.poly([[0,.159],[.114,-.117],[0,-.066],[-.114,-.117]],0,.067,col))
  b.hoop(0,0,0,.185,.009,col,turnX,TAU,24,4)
  b.hoop(0,.039,0,.229,.011,col,[.08,0,-.184],TAU,24,4)
  for(let s of [-1,1])b.beam([0,.078,-.049],[s*.09,.019,.086],.043,.048,col)
  b.rod([0,-.637,0],[0,-.083,0],.006,col,5)
  b.hoop(0,-.644,0,.073,.008,col,turnX,TAU,14,4)
  return b.end()
 }
 const enemies=icon(true),allies=icon(false)
 for(let i=0;i<8;i++){
  const bad=i%2===1,o=k.attach((bad?enemies:allies).clone())
  fleet.push(o)
 }
 const map=radarTexture()
 k.attach(new T.Mesh(new T.CircleGeometry(2.221,80),new T.MeshBasicMaterial({map})),[0,1.162,z0],flat)
 const sweep=new Kit()
 sweep.rod([0,0,0],[0,0,2.172],.009,teal)
 sweep.hoop(0,0,0,1.97,.017,teal,turnX,1.42,23,6)
 const scanner=k.attach(sweep.end(),[0,1.199,z0])
 const plume=new T.Mesh(new T.CylinderGeometry(1.56,.36,1.331,62,1,true),glass(0x0dcdff,.082))
 k.attach(plume,[0,1.847,z0])
 let sim=false,heat=0
 k.animate((t,dt)=>{
  heat=damp(heat,+sim,2.91,dt)
  mat.uniforms.time.value=t
  mat.uniforms.scan.value=heat
  body.rotation.set(.974+.061*Math.sin(.752*t),.271+.181*t,.069+.036*Math.sin(.46*t),'XYZ')
  body.position.y=2.617+.049*Math.sin(1.288*t)
  body.scale.setScalar(.913-heat*.259)
  shipGlow.material.opacity=.195+.054*Math.cos(1.666*t)
  scanner.rotation.y=.613*t
  k.lights.accentLevel.value=.845+heat*(.49+.196*Math.sin(t*3.452))
  for(let [j,o] of fleet.entries()){
   const s=j%2?1:-1,a=j*PI*.261+s*t*.49+heat*.63
   const r=radius-.348*Math.cos(t*.773+j*2.32)
   o.position.set(Math.sin(a)*r,2.067+.16*j+.264*Math.sin(.93*t+j),z0+Math.cos(a)*r)
   o.rotation.y=a-s*PI/2
   o.scale.setScalar(heat)
   o.visible=heat>.007
  }
 })
 k.action(0,z0,6.68,()=>sim?'结束编队推演':'启动编队推演',()=>{
  sim=!sim
  for(let [j,m] of boards.entries()){
   systemsPanel(m.image.getContext('2d'),1024,512,sim,j===1);m.needsUpdate=true
  }
  return sim?'模拟开始，四架护航机与四个红色目标已投入演习':'推演结束，作战台恢复舰体投影'
 })
}
function tacticalTable(k){
 // A low lip surrounds the translucent horizontal plot.
 k.round(0,z0,2.782,.844,9)
 for(let [y,r1,r2,h,c] of [[.089,2.475,2.633,.174,graphite],[.211,2.307,2.488,.119,red],[.417,2.049,2.292,.308,gun],[.662,2.316,2.043,.206,graphite],[.811,2.63,2.323,.109,silver],[.994,2.69,2.596,.26,gun],[1.112,2.577,2.664,.08,carbon]]){
  k.cyl(0,y,z0,r1,r2,h,c,null,64)
 }
 k.hoop(0,1.181,z0,2.349,.038,red,turnX,TAU,72)
 k.hoop(0,1.186,z0,2.254,.022,teal,turnX,TAU,72)
 const dial=stamp('tactical/controls',384,192,(g,w,h)=>{
  g.fillStyle='#0a1527';g.fillRect(0,0,w,h)
  for(let i=0;i<4;i++){
   const r=63-i*11
   circle(g,84,93,r,i%2?cold:warn,4,.11,TAU-.72)
  }
  for(let n=0;n<5;n++)for(let j=0;j<6;j++)panel(g,172+j*31,n*30+29,24,17,2,n===1?warn:n%2?cold:'#466887')
 })
 for(let i=0;i<12;i++){
  k.at([0,0,z0],yaw(i*TAU/12),()=>{
   k.box(0,1.097,2.545,.869,.127,.397,steel,.044)
   k.box(0,.887,2.625,.645,.087,.064,i%3?red:white)
   if(i%3===0){
    k.box(0,1.269,2.597,.902,.499,.132,graphite,.037,[-.753,0,0])
    k.plane(0,1.321,2.656,.787,.394,dial,[-.753,0,0],{transparent:false,depthWrite:true})
   }else for(let j=0;j<7;j++)k.box((j-3)*.113,1.178,2.553,.08,.054,.153,j%3?coal:red,.01)
  })
 }
 k.floorArt=g=>{
  for(let r of [2.962,3.022,3.231])circle(g,0,z0,r,r===3.022?'#e15442':'#814145',.032)
  for(let i=0;i<48;i++){
   g.save();g.translate(0,z0);g.rotate(i*TAU/48)
   path(g,[0,3.074,.093,3.192],'#dc675b',.065)
   g.restore()
  }
 }
}
export function tactical(k){
 const panels=[]
 tacticalTable(k)
 stationRow(k,panels)
 exercise(k,panels)
}
