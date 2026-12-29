import {PI,TAU,geoText,path} from '../common.js'
import {ice,amber,graphite,carbon,edge,silver,porcelain,orange,turnX,stamp} from '../forge.js'
import {ivory,alloy,gunmetal,navy,canopy,titanium,copper,saffron,seam,cold,both,loft,plate,band} from './forms.js'

// A small row of shutter blades in local x/z coordinates.
function louvers(k,x,y,z,w,d,n,signal){
 k.box(x,y,z,w,.42,d,carbon,.115)
 for(let j=0;j<n;j++){
  const zz=z+((j+.5)/n-.5)*d
  k.box(x,y+.21,zz,w*.92,.215,d*.51/n,j%4===0?alloy:edge,.049,[.29,0,0])
  if(signal&&j%3===0)k.box(x,y+.24,zz+d*.37/n,w*.59,.08,.179,cold)
 }
}
function stencil(k,x,y,z,w,h,s,content){
 const map=stamp('cruiser-mark-'+content,768,192,g=>{
  g.fillStyle='#132435';g.fillRect(20,14,7,152)
  g.fillStyle='#ef7226';g.fillRect(36,14,18,152)
  geoText(g,content,83,87,93,'#142438','Orbit','left',700,5)
  geoText(g,'EXPLORATION   /   07',84,156,25,'#375069','Plex','left',500,5)
  path(g,[672,36,738,83,672,130,689,83],'#ef7927',2,true)
 })
 k.plane(x,y,z,w,h,map,[-PI/2,s*PI/2,0])
}

function sternDetail(k,s){
 // Insulated fuel lines and the small manifold cradles beside each engine.
 k.at([s*14.73,10.452,66.83],[.021,0,.014*s],()=>{
   k.box(0,.1,0,3.076,.36,25.2,navy,.104)
   for(let q=-1;q<=1;q++){
    const x=q*.703
    k.rod([x,.317,-11.841],[x,.317,10.28],.256,q===-s?copper:alloy,10)
    for(let r of [-10.45,-4.924,2.711,8.396])k.rod([x,.321,r-.306],[x,.324,r+.306],.336,graphite,8)
   }
   for(let q of [-11.728,10.43]){
    k.box(0,.31,q,3.31,.782,2.1,gunmetal,.127)
    k.box(0,.74,q,2.744,.156,.34,orange)
   }
 })
 for(let j=0;j<4;j++){
   k.box(s*19.219,9.764,94.293+j*1.96,8.34,.451,1.425,j===0?saffron:titanium,.097,[.018,0,0])
   k.box(s*19.207,10.037,94.293+j*1.96,5.328,.093,.644,j===0?ivory:navy)
 }
 plate(k,[[.49,84.3],[7.976,84.3],[9.2,94],[3.9,99.86],[.7,99.86]],9.04,1.038,graphite,.174,s)
 k.at([s*4.938,10.256,89.324],[.096,0,0],()=>{
   louvers(k,0,0,0,6.05,10.494,7,true)
 })
 k.box(s*6.174,9.271,97.824,2.415,.373,3.7,orange,.071)
 k.box(s*6.159,9.531,97.941,.84,.248,2.295,gunmetal)
 // Human-scale portholes beside the service lock.
 k.box(s*9.11,7.237,102.978,4.824,1.516,1.721,graphite,.265)
 for(let j=0;j<4;j++)k.box(s*(7.48+j*1.082),7.167,103.867,.694,.539,.146,j===2?amber:ice)
 k.box(s*8.921,-7.412,105.939,3.95,.728,2.16,graphite,.182)
 for(let j=0;j<3;j++)k.box(s*(7.674+j*1.114),-7.387,107.044,.742,.311,.175,amber)
}

function noseDetail(k,s){
 k.at([s*7.325,5.753,-92.62],[-.106,.084*s,0],()=>{
  louvers(k,0,.17,0,4.723,8.107,6,true)
 })
 // Prow lidar bands.
 k.rod([s*4.467,1.339,-119.33],[s*9.416,4.41,-104.99],.173,ivory,8)
 k.box(s*4.462,.688,-119.914,1.71,.682,.174,carbon,.06)
 k.box(s*4.438,.697,-120.048,1.125,.213,.124,ice)
 k.rod([s*11.413,3.797,-102.261],[s*12.711,4.45,-95.894],.226,gunmetal,8)
 k.rod([s*12.711,4.45,-95.894],[s*14.123,5.136,-87.989],.226,gunmetal,8)
 k.rod([s*13.285,4.222,-95.909],[s*13.285,4.52,-93.751],.19,orange,8)
 // Flight station side galleries.
 loft(k,[[-74,19.04*s,-1.571,.366,.45],[-44,23.594*s,-1.344,.927,.892],[-26,25.749*s,-1.328,.756,.932]],navy)
 for(let j=0;j<16;j++){
   const x=19.919+j*.41
   k.box(s*x,-1.414,-71.7+j*2.846,.532,.634,1.7,j%5===0?amber:ice,0,[0,s*.14,0])
 }
 for(const y of [-2.589,-.285])k.rod([s*19.101,y,-72.764],[s*26.247,y,-26.211],.18,alloy,8)
 // A second pressure band under the elevated bridge canopy.
 k.rod([s*1.06,8.141,-78.566],[s*8.944,8.141,-78.566],.222,cold,8)
 k.rod([s*1.061,9.576,-75.582],[s*9.07,9.576,-75.582],.167,navy,8)
 k.rod([s*10.9,8.934,-67.18],[s*10.82,9.54,-57.1],.251,cold,8)
 k.rod([s*10.744,10.216,-65.746],[s*10.466,10.757,-55.081],.295,graphite,8)
 for(let i=0;i<4;i++)k.box(s*10.669,9.474,-64.021+i*2.122,.361,1.701,.341,edge)
}
function sensor(k,s){
 // Clear apertures at the prow of the outboard engine pods.
 const x=36.814*s
 for(const [r,d,z,c] of [[2.96,1.471,-48.669,graphite],[2.801,.693,-49.598,titanium],[2.265,.192,-49.983,navy],[1.781,.144,-50.161,canopy],[.963,.117,-50.311,graphite],[.686,.097,-50.391,cold]]){
  band(k,x,.146,z,r,d,c,r,24)
 }
 k.hoop(x,.146,-50.141,2.308,.118,seam,null,TAU,28)
 k.hoop(x,.146,-50.264,1.405,.09,silver,null,TAU,28)
 for(let i=0;i<12;i++){
  const a=i*TAU/12
  k.box(x+2.57*Math.cos(a),.146+2.57*Math.sin(a),-49.968,.294,.593,.221,i%3?navy:amber,.052,[0,0,a])
 }
 // Raised maintenance hatches on the white shoulder panels.
 k.at([s*36.839,4.696,-36.153],[-.143,0,0],()=>{
  k.box(0,.102,0,6.155,.33,7.583,edge,.137)
  k.box(0,.251,0,5.361,.228,6.834,graphite,.044)
  for(let j=-2;j<=2;j++)k.box(0,.423,j*1.17,4.851,.274,.469,j===2?orange:alloy,.04,[.33,0,0])
 })
 k.box(s*36.806,8.072,65.498,7.73,.303,7.087,ivory,.086)
 stencil(k,s*36.764,8.271,65.477,6.515,2.641,s,'07  HLS')
 for(let j=0;j<3;j++)k.box(s*36.904,8.387,61.32-j*.541,6.863,.281,.294,navy)
}
function ventral(k,s){
 // Underside service keel, fuel cells and landing gear shutters.
 loft(k,[[-93,4.639*s,-3.54,2.165,1.008],[-51,7.371*s,-6.424,4.247,1.863],[-28,9.177*s,-8.69,4.46,1.767],[19,10.513*s,-10.431,5.63,2.183],[61,10.343*s,-9.122,5.531,1.955],[88,9.171*s,-8.113,3.219,1.342]],gunmetal,.41)
 loft(k,[[-71,6.14*s,-5.893,2.224,.613],[-52,7.327*s,-7.893,2.626,.733],[-36,8.31*s,-9.421,3.096,.851],[-22,9.126*s,-10.451,3.001,.643]],porcelain,.28)
 loft(k,[[17,10.22*s,-11.98,3.767,.73],[24,10.227*s,-12.23,3.861,1.166],[54,10.147*s,-11.095,3.946,.893],[67,10.126*s,-10.714,3.246,.693]],alloy,.26)
 for(let j=0;j<7;j++)k.box(s*9.752,-11.902-j*.128,-12.362+j*3.625,6.541,.634,1.493,j%4?alloy:orange,.116)
 k.rod([s*6.894,-10.68,-26.77],[s*6.894,-11.774,10.774],.27,copper,8)
 k.rod([s*7.746,-12.618,22.121],[s*7.746,-11.51,66.825],.221,seam,8)
 k.rod([s*27.243,-4.126,11.217],[s*30.482,-4.224,54.917],.411,ivory,8)
 for(let j=0;j<3;j++){
  k.box(s*36.811,-7.779,14+j*14,7.941,.632,10.11,navy,.134)
  k.box(s*36.875,-8.148,14+j*14,6.945,.251,8.413,alloy)
  k.box(s*36.875,-8.366,16+j*14,5.957,.243,.672,j===1?amber:ice)
 }
}
export function hullSystems(k){
 for(const s of both){
  sternDetail(k,s);noseDetail(k,s);sensor(k,s);ventral(k,s)
 }
 // Standard docking collar and deployable belly instrumentation.
 k.cyl(0,-11.376,-8.613,7.31,6.922,2.634,titanium,null,48)
 k.cyl(0,-12.829,-8.613,6.408,6.408,.557,navy,null,48)
 k.cyl(0,-13.077,-8.613,5.103,5.103,.327,alloy,null,48)
 for(const [r,c] of [[6.031,amber],[4.931,edge],[3.792,cold],[3.132,gunmetal]])k.hoop(0,-13.172,-8.613,r,.156,c,turnX)
 for(let j=0;j<16;j++){
  const a=j*TAU/16
  k.box(Math.sin(a)*5.441,-13.276,-8.613+Math.cos(a)*5.441,1.164,.574,.814,j%4?edge:orange,.093,[0,a,0])
 }
 k.box(0,-13.334,-8.614,.212,.139,6.083,carbon)
}
