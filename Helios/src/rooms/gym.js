import {PI,TAU,geoText,path,circle,damp} from '../common.js'
import {Kit,light,metal,graphite,carbon,edge,silver,porcelain,orange,white,amber,red,turnX,turnZ,stamp,glow} from '../forge.js'
import {pearl,coal,yaw,rotate,signed,plinth} from './suite.js'
import {seat,monitor,txt,mfdBackground} from './fixtures.js'

const lime=metal(0xb6ed50,.17),signal=light(0xc2ff61,1.13),rubber=metal(0x161c27,.025),concrete=metal(0x868b98,.24)
const z0=-.521
function gyroHoop(radius,c,d,n){
 const q=new Kit()
 q.hoop(0,0,0,radius,.087,c,null,TAU,72,10)
 q.hoop(0,0,.084,radius,.022,d,null,TAU,72,6)
 q.hoop(0,0,-.084,radius,.022,edge,null,TAU,72,6)
 for(let j=0;j<n;j++)q.at([0,0,0],rotate(TAU*j/n),()=>{
  q.box(0,radius,0,.192,.192,.216,graphite,.034)
  q.box(0,radius,.113,.133,.051,.046,j%2===0?silver:signal)
  q.box(0,radius,-.118,.121,.039,.032,silver)
 })
 return q
}
function gyroscope(k){
 const z=z0
 k.round(0,z,2.39,.82,9)
 plinth(k,0,z,2.38,coal)
 k.hoop(0,.163,z,2.194,.017,signal,turnX,TAU,72)
 k.hoop(0,.166,z,1.969,.036,graphite,turnX,TAU,72)
 for(let i=0;i<44;i++){
  k.at([0,0,z],yaw(i*TAU/44),()=>{
   k.box(0,.154,2.096,.033,.014,.105,pearl)
  })
 }
 for(let s of [-1,1]){
  const x=2.237*s
  k.block(x,z,.61,1.646)
  k.at([x,0,z],yaw(PI/2*s),()=>{
   k.poly([[-.812,.096],[.812,.096],[.344,2.349],[.193,2.538],[-.193,2.538],[-.344,2.349]],0,.338,edge,.034)
   k.poly([[-.633,.352],[.633,.352],[.208,2.21],[-.208,2.21]],.178,.117,graphite,.027)
   k.box(0,2.328,.013,.753,.704,.391,concrete,.086)
   k.cyl(0,2.333,.019,.299,.299,.748,graphite,turnX,20)
   k.cyl(0,2.333,.214,.216,.216,.397,lime,turnX,20)
   k.cyl(0,2.333,.426,.114,.114,.069,silver,turnX,20)
   for(let sign of [-1,1]){
    k.beam([.694*sign,.151,.229],[.267*sign,2.069,.229],.078,.083,lime)
    k.box(.652*sign,.195,0,.437,.231,.783,graphite,.081)
   }
  })
 }
 const outer=gyroHoop(1.913,silver,signal,16)
 for(let s of [-1,1])outer.cyl(0,s*1.732,0,.128,.174,.444,graphite,null,14)
 const inner=gyroHoop(1.571,lime,white,12)
 for(let s of [-1,1])inner.cyl(s*1.373,0,0,.14,.134,.497,edge,turnZ,14)
 const rider=gyroHoop(1.212,graphite,amber,12)
 rider.at([0,-.832,0],null,()=>seat(rider,0,0,0,rubber,silver),[1.17,1.17,1.17])
 rider.box(0,-.945,0,.417,.461,.358,graphite,.062)
 for(let s of [-1,1]){
  rider.rod([s*.184,.566,-.202],[s*.309,-.14,.239],.049,orange)
  rider.rod([s*.303,-.143,.232],[s*.145,-.166,.291],.057,graphite)
  rider.rod([s*.397,-.153,.262],[s*.388,.077,.313],.035,edge)
  rider.box(s*.384,.081,.331,.102,.089,.101,red,.022)
  rider.rod([s*.61,-.196,-.064],[s*1.144,0,.015],.079,graphite)
  rider.rod([s*.341,-.393,-.153],[s*1.06,0,.015],.046,silver)
  rider.rod([s*.181,-.33,.021],[s*.221,-.812,.552],.042,edge)
  rider.box(s*.222,-.857,.556,.259,.056,.269,concrete,.024,[.179,0,0])
 }
 rider.box(0,-.167,.298,.318,.147,.126,graphite,.041)
 rider.box(0,-.161,.367,.193,.078,.017,amber)
 const riderMesh=inner.attach(rider.end())
 const innerMesh=outer.attach(inner.end())
 const outerMesh=k.attach(outer.end(),[0,2.333,z])
 let engaged=false,spin=0,speed=0
 const lamps=[]
 for(let s of [-1,1])lamps.push(glow(k,2.055*s,2.34,z+.373,1.17,1.17,0xbaff4f,.17))
 k.animate((t,dt)=>{
  speed=damp(speed,+engaged,2.35,dt)
  spin+=dt*(1.58*speed)
  if(!engaged)spin=damp(spin,Math.round(spin/TAU)*TAU,2.25,dt)
  outerMesh.rotation.x=.242+.711*Math.sin(spin*.53)*speed
  innerMesh.rotation.y=.667+spin
  riderMesh.rotation.x=-.128-.339*speed+1.177*Math.sin(spin*.793)*speed
  lamps.forEach(l=>l.material.opacity=.095+speed*(.38+.12*Math.sin(t*5.442)))
  k.lights.accentLevel.value=.84+.516*speed
 })
 k.action(0,z,6.45,()=>engaged?'停止离心训练器':'启动离心训练器',()=>{
  engaged=!engaged
  return engaged?'三轴训练器开始自检，保持安全距离':'训练器已减速，正在回正'
 })
}
function fitnessDisplay(g,w,h){
 const color='#c8fa72'
 mfdBackground(g,w,h,'CARDIO  /  01',color)
 txt(g,'4.25',151,196,91,'#fff','center','Space',1)
 txt(g,'KM',153,278,27,color,'center','Plex')
 circle(g,151,219,133,'#263948',17,PI*.7,PI*2.3)
 circle(g,151,219,133,color,12,PI*.7,PI*1.856)
 const pulse=[]
 for(let i=0;i<237;i++){
  const n=i%67
  pulse.push(319+i,132+7*Math.sin(i*.17)+(n>24&&n<30?-54:n===30||n===31?14:0))
 }
 path(g,pulse,color,4)
 txt(g,'HR      112 BPM',322,211,23)
 txt(g,'PACE   05:58  / KM',322,262,21,color)
}
function treadmill(k,x,z,c){
 k.block(x,z,1.341,2.526)
 k.at([x,0,z],null,()=>{
  for(let d of [-1,1])k.box(0,.052,.909*d,1.074,.104,.234,rubber,.029)
  k.box(0,.173,0,1.172,.267,2.416,graphite,.077)
  k.box(0,.328,.024,.958,.085,2.156,rubber,.035)
  for(let j=-9;j<=9;j++)k.box(0,.376,j*.104,.882,.012,.016,coal)
  for(let s of [-1,1]){
   k.box(s*.565,.341,0,.134,.146,2.367,edge,.038)
   k.box(s*.581,.429,.045,.048,.043,1.934,c)
   k.rod([s*.531,.293,-.989],[s*.514,1.391,-.708],.061,silver)
   k.rod([s*.522,1.364,-.684],[s*.504,1.239,.178],.051,graphite)
   k.rod([s*.504,1.239,.176],[s*.504,1.239,.232],.056,c)
   k.box(s*.454,.333,1.076,.267,.229,.206,graphite,.043)
  }
  k.box(0,1.322,-.701,1.184,.176,.371,graphite,.038)
  k.box(0,1.411,-.569,.332,.067,.112,c,.023)
  monitor(k,0,1.765,-.768,.915,.51,stamp('fitness',576,324,fitnessDisplay),[-.216,0,0])
 })
}
function weights(k,x,z){
 k.block(x,z,2.746,2.934)
 k.at([x,0,z],null,()=>{
  k.box(0,.036,0,1.786,.072,1.417,rubber,.029)
  k.box(0,.104,0,1.865,.107,1.437,graphite,.049)
  for(let j of [-1,1]){
   k.box(.741*j,.187,-.432,.238,.184,1.489,edge,.027)
   k.box(.712*j,1.256,-.46,.117,2.26,.217,graphite,.039)
   k.box(.712*j,1.267,-.307,.071,2.029,.107,concrete)
   for(let n=0;n<8;n++)k.box(.717*j,.785+.189*n,-.241,.113,.074,.125,n===4?lime:edge)
   k.box(.715*j,1.547,-.184,.168,.097,.379,lime,.022)
  }
  k.box(0,2.384,-.443,1.654,.156,.236,lime,.038)
  k.rod([-1.27,1.682,-.137],[1.27,1.682,-.137],.044,silver)
  for(let s of [-1,1]){
   for(let n=0;n<3;n++){
    const r=.257-.029*n
    k.cyl((.887+.087*n)*s,1.682,-.137,r,r,.076,n===1?lime:rubber,turnZ,24)
   }
   k.cyl(1.163*s,1.682,-.137,.084,.084,.13,concrete,turnZ,12)
  }
  k.box(0,.302,.306,.162,.26,1.707,silver,.035)
  k.box(0,.519,.064,.512,.221,1.116,rubber,.076,[-.154,0,0])
  k.box(0,.51,.946,.512,.168,.574,rubber,.062)
  k.box(0,.368,.936,.53,.077,.563,lime,.034)
 })
}
function gearWall(k,s){
 k.block(6.789*s,0,1.106,5.323)
 k.at([6.797*s,0,0],yaw(-s*PI/2),()=>{
  k.box(0,1.76,-.196,5.482,3.513,.259,graphite,.051)
  k.box(0,2.58,.014,5.032,1.297,.054,carbon)
  signed(k,0,2.813,.068,4.738,.43,'G – TRAINING','#bef858')
  signed(k,0,2.206,.069,4.575,.231,'FORCE    /    BALANCE')
  for(let row=0;row<3;row++){
   const y=.351+.508*row
   k.box(0,y,0,5.147,.12,.916,edge,.032)
   k.box(0,y,.469,5.081,.037,.048,lime)
   for(let j=0;j<7;j++){
    const x=.697*(j-3),r=.167-row*.031
    k.cyl(x,y+r+.067,.217,.033,.033,.49,silver,turnZ,6)
    for(let d of [-1,1]){
     k.cyl(x+d*.191,y+r+.067,.217,r,r,.118,rubber,turnZ,8)
     k.cyl(x+d*.252,y+r+.067,.217,r*.703,r*.703,.019,[lime,orange,porcelain][row],turnZ,8)
    }
   }
  }
 })
}
export function gym(k){
 gyroscope(k)
 for(let s of [-1,1]){
  gearWall(k,s)
  for(let j=0;j<2;j++)treadmill(k,(3.342+j*1.931)*s,-4.551,j===1?lime:orange)
  weights(k,4.532*s,3.196)
 }
 k.floorArt=g=>{
  const z=z0
  for(let i=0;i<3;i++)circle(g,0,z,2.66+.077*i,'#c7f771',.022)
  for(let s of [-1,1]){
   path(g,[2.98*s,-6,2.98*s,5.71],'#a0b8a59e',.039)
   for(let j=0;j<16;j++)path(g,[2.982*s,-5.661+.724*j,3.257*s,-5.561+.724*j],'#a0b8a59e',.043)
  }
  geoText(g,'GYRO   /   3 AXIS',0,2.752,.224,'#dfff9c','Space','center',700)
 }
}
