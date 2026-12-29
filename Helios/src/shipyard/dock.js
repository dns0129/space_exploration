import * as T from 'three'
import {PI} from '../common.js'
import {light,metal,graphite,carbon,edge,orange,ice,white,teal,amber,glow,decal} from '../forge.js'
import {ivory,alloy,gunmetal,navy,canopy,titanium,copper,seam,cold,both,textMap} from './forms.js'

const yellow=metal(0xf4a332,.26),cream=metal(0xadbecd,.21),panelGrey=metal(0x697784,.27),pale=light(0xa2c7db)
export function caution(k,x,y,z,w,h,count=8){
 k.box(x,y,z,w,h,.028,carbon)
 const step=w/(count+.5)
 for(let i=0;i<count;i++){
  const a=x-w/2+step*i
  k.poly([[a,y-h/2],[a+step*.59,y-h/2],[a+step*1.03,y+h/2],[a+step*.44,y+h/2]],z+.021,.012,yellow)
 }
}
function field(){
 return new T.ShaderMaterial({
  transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
  uniforms:{t:{value:0},alert:{value:0}},
  vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
   varying vec2 v;uniform float t,alert;
   void main(){
    vec2 q=min(v,1.-v);
    float scan=1.-fract(t*.18);
    float s=.5+.5*cos(v.y*600.);
    float e=min(q.x*3.1,q.y);
    vec3 c=mix(vec3(.043,.55,.9),vec3(1.,.315,.063),alert);
    float a=exp(-e*26.)*.39+exp(-e*82.)*.47+.012+.021*s+exp(-abs(scan-v.y)*96.)*.063;
    gl_FragColor=vec4(c,a);
    #include <colorspace_fragment>
   }`
 })
}

function gate(k){
 // Recessed energy curtain. The rigid chamfered frame doubles as its emitter.
 const z=-20.59
 k.box(0,12.103,z,44,3.81,.79,gunmetal)
 k.box(0,11.737,z+.497,35,2.795,.512,navy,.15)
 k.box(0,12.9,z+.781,34.61,.496,.3,titanium,.06)
 k.box(0,13.42,z+.604,35,.264,.511,blackSteel,.035)
 k.box(0,10.38,z+.581,34,.45,.46,edge,.074)
 k.box(0,10.212,z+.855,34,.127,.102,cold)
 k.box(0,10.091,z+.829,34,.081,.093,ice)
 k.box(0,11.705,z+.828,14.152,1.559,.286,carbon,.073)
 decal(k,0,11.728,z+.99,12.854,1.461,'H A N G A R    /    0 9','#e1f6ff',null,'Orbit',700)
 for(let s of both){
  k.box(19.151*s,5.522,z,5.7,11.04,.8,panelGrey)
  k.poly([[s*11.533,10.31],[s*16.739,6.03],[s*16.739,10.55]],z+.53,.75,edge,.077)
  k.box(18.58*s,5.653,z+.634,4.038,10.667,.429,graphite,.147)
  k.box(18.74*s,6.083,z+.95,2.753,8.572,.569,cream,.132)
  k.box(18.77*s,6.442,z+1.27,2.534,1.881,.18,navy,.072)
  decal(k,18.77*s,6.458,z+1.369,2.081,1.583,'09','#f6ac32',null,'Orbit',700)
  k.box(s*16.389,3.017,z+.853,.837,6.76,.72,carbon,.091)
  k.beam([s*16.391,6.235,z+.913],[s*11.522,10.342,z+.913],.809,.821,carbon,.071)
  k.box(s*16.067,3.049,z+1.241,.203,6.201,.161,ice)
  k.beam([s*16.068,6.105,z+1.243],[s*11.238,10.181,z+1.243],.197,.171,ice)
  for(let i=0;i<4;i++){
   const x=s*(15.721-i*1.095),y=6.984+i*.926
   k.box(x,y,z+1.318,.788,.239,.102,i%2===0?amber:alloy,0,[0,0,-.699*s])
   k.box(16.51*s,1.1+i*1.421,z+1.265,.396,.921,.214,i%2?gunmetal:yellow,.043)
   k.box(18.767*s,2.64+i*.368,z+1.377,1.999,.198,.219,navy,.021)
   k.box(s*(8.029+i*.909),11.695,z+.843,.529,1.008,.152,orange,0,[0,0,-.486*s])
   k.box(s*(12.075+i*.987),11.7,z+.935,.718,.644,.295,edge,.035)
   k.box(s*(12.075+i*.987),11.686,z+1.092,.496,.229,.097,pale)
  }
  for(let i=0;i<7;i++)k.box(s*18.771,8.276+i*.249,z+1.366,1.646,.136,.171,gunmetal)
  glow(k,14.52*s,7.643,z+1.463,4.29,4.29,0x69cfff,.27)
  glow(k,16*s,2.73,z+1.316,4.05,6.1,0x38abff,.23)
 }
 k.box(0,.074,z+.517,33,.148,1.163,navy,.065)
 k.box(0,.113,z+.851,32,.138,.132,ice)
 for(let j=-7;j<=7;j++)k.box(j*2.049,.168,z+1.095,1.66,.142,.176,alloy)
 for(let j=-11;j<=11;j++){
  k.box(j*1.424,10.728,z+.823,1.202,.307,.261,gunmetal,.049)
  k.box(j*1.424,10.74,z+.963,.963,.077,.059,j%4===0?amber:white)
 }
 const fx=field()
 k.plane(0,5.192,-20.252,32.85,10.452,fx)
 return fx.uniforms
}
const blackSteel=metal(0x0d1623,.39)
function arch(k,z,idx){
 const c=idx%2?edge:cream
 // Chamfered longitudinal ribs interrupt the wall panelling.
 for(let s of both){
  k.poly([[s*20.106,0],[s*20.443,8.456],[s*15.307,13.309],[s*21.98,13.956],[s*21.98,.0]],z,.744,gunmetal,.07)
  k.beam([s*20.464,7.64,z],[s*15.028,13.454,z],1.14,1.211,graphite,.073)
  k.beam([s*20.167,7.564,z],[s*14.823,13.057,z],.553,1.567,c,.048)
  k.beam([s*19.878,7.457,z],[s*14.58,12.808,z],.188,1.618,yellow)
  k.box(s*20.834,4.744,z,1.671,9.481,1.46,edge,.094)
  k.box(s*20.059,4.278,z,.635,8.511,1.556,graphite,.077)
  k.box(s*19.689,4.398,z,.127,7.457,.792,alloy)
  for(let j=0;j<3;j++)k.box(s*19.545,1.668+j*2.33,z,.143,1.84,.262,j===2?teal:ivory)
 }
 k.box(0,13.441,z,32.913,.847,1.311,gunmetal,.095)
 k.box(0,12.996,z,32.681,.137,1.518,alloy)
 k.box(0,13.328,z+.739,28.185,.306,.214,edge)
}
function wall(k,s){
 const angle=-s*PI/2
 k.at([s*22,0,0],[0,angle,0],()=>{
  k.box(0,7,-.215,42,14,.43,navy)
  for(let j=0;j<5;j++){
   const x=(j-2)*8.4
   // The repeating service pods provide a visible scale reference.
   k.box(x,4.6,.027,7.094,9.093,.23,gunmetal)
   k.box(x,2.675,.22,6.881,5.317,.265,panelGrey,.063)
   k.box(x,.404,.496,6.661,.761,.444,graphite)
   if(j===2||j===4){
    k.box(x,2.56,.41,5.218,4.088,.257,carbon,.09)
    for(let side of both){
     k.box(x+side*1.183,2.46,.594,2.309,3.56,.14,cream,.088)
     k.box(x+side*1.163,2.664,.722,2.317,1.917,.11,navy,.048)
     k.box(x+side*1.203,3.387,.801,1.921,.17,.08,cold)
     k.box(x+side*2.379,2.33,.601,.124,3.603,.171,orange,.033)
     k.box(x+side*1.161,1.383,.717,2.232,.218,.11,yellow)
    }
    decal(k,x,2.49,.814,3.762,1.277,s>0?'CARGO':'SERVICE','#d0edff',null,'Orbit',700)
   }else{
    for(let side of both){
     k.box(x+side*1.713,2.753,.392,3.163,4.223,.249,graphite,.073)
     k.box(x+side*1.685,2.928,.553,2.767,3.504,.267,alloy,.093)
     k.box(x+side*1.725,3.193,.714,2.548,2.396,.17,navy,.035)
     for(let u=0;u<8;u++)k.box(x+side*1.741,2.243+u*.271,.821,2.238,.119,.163,u%4===0?seam:edge)
    }
   }
   k.box(x,5.923,.173,6.808,1.142,.52,navy)
   k.box(x,5.714,.463,5.804,.213,.107,ice)
   k.box(x,8.712,.128,6.884,4.387,.281,alloy,.072)
   k.box(x,8.876,.37,6.645,2.722,.277,navy,.087)
   for(let m=-1;m<=1;m++){
    k.box(x+m*2.114,8.889,.578,1.934,2.014,.17,canopy,.046)
    k.box(x+m*2.114,9.774,.701,1.629,.159,.078,teal)
    k.box(x+m*2.114,8.673,.679,1.81,.222,.091,titanium)
   }
   for(let i=0;i<3;i++)k.rod([x-3.46,11.031+i*.351,.538],[x+3.46,11.031+i*.351,.538],.143,i===1?copper:edge,8)
  }
  // Upper inspection gantry
  k.box(0,6.447,1.975,41.34,.538,3.947,graphite)
  k.box(0,6.463,3.938,41.17,.445,.207,alloy)
  k.box(0,6.342,4.05,41.17,.116,.043,yellow)
  for(let j=-11;j<=11;j++){
   const x=j*1.82
   k.box(x,7.182,3.834,.082,1.163,.094,edge)
   k.box(x,6.519,4.074,1.168,.048,.052,ice)
   k.beam([x,4.169,.338],[x,6.195,3.507],.171,.252,edge)
  }
  for(let y of [7.184,7.739])k.rod([-20.785,y,3.878],[20.785,y,3.878],.049,yellow,8)
 })
}
function roof(k){
 k.box(0,14.179,0,44,.358,42,blackSteel)
 for(let j=-2;j<=2;j++){
  const z=j*8.4
  k.box(0,13.708,z,7.547,.491,6.665,graphite)
  for(let i=-1;i<=1;i++){
   k.box(0,13.394,z+i*1.733,5.636,.276,1.421,edge,.057)
   k.box(0,13.235,z+i*1.733,5.341,.053,1.179,i===0?navy:ivory)
   k.box(0,13.179,z+i*1.733,4.688,.09,.178,i===0?amber:white)
  }
  for(let s of both){
   k.box(s*8.12,13.736,z,6.957,.522,6.361,gunmetal,.086)
   k.box(s*8.12,13.321,z,5.694,.481,5.707,edge,.094)
   for(let a=-1;a<=1;a++){
    k.box(s*8.12,13.036,z+a*1.541,4.858,.231,1.104,navy,.063)
    k.box(s*8.12,12.923,z+a*1.541,4.46,.118,.817,a===0?white:pale)
   }
   k.box(s*13.59,13.619,z,3.053,.66,6.545,titanium)
   for(let i=0;i<4;i++)k.rod([s*(12.519+i*.728),13.082,z-3.72],[s*(12.519+i*.728),13.082,z+3.72],.21,i===1?copper:alloy,10)
  }
 }
 for(let s of both){
  k.box(s*5.434,12.572,0,.847,.778,42,navy,.084)
  k.box(s*5.438,12.254,0,.993,.127,42,orange)
  k.box(s*5.431,12.156,0,.263,.1,42,carbon)
  k.box(s*12.01,12.547,0,.821,.724,42,graphite,.099)
  k.box(s*11.84,12.103,0,.183,.187,42,cold)
 }
}
function truss(k,z){
 for(let s of both){
  k.box(0,11.643,z+s*.668,24.134,1.05,.619,yellow,.066)
  k.box(0,11.641,z+s*.971,23.795,.636,.138,gunmetal)
  for(let j=-8;j<=8;j++)k.box(j*1.382,11.651,z+s*1.083,.23,.776,.142,orange,0,[0,0,j%2?.96:-.96])
  k.box(s*11.587,11.741,z,1.704,1.025,2.55,edge,.123)
  k.box(s*11.541,11.321,z+.992,1.514,.258,.847,amber,.042)
  k.box(s*7.942,10.945,z,.697,.266,1.182,cold,.077)
 }
 k.box(0,11.182,z,4.784,1.123,2.705,graphite,.134)
 k.box(0,11.084,z+1.396,4.354,.765,.232,yellow,.086)
 decal(k,0,11.109,z+1.53,3.704,.592,'HELIOS  //  07','#181004',null,'Plex',700)
 k.box(0,10.537,z,3.385,.276,2.319,navy,.044)
 k.box(0,10.392,z,2.237,.141,.681,white)
 for(let s of both){
  k.box(s*1.782,10.604,z,.483,.676,1.496,alloy,.066)
  k.box(s*1.805,10.387,z,.571,.374,.721,copper)
 }
}
export function dock(k){
 const u=gate(k)
 for(let s of both)wall(k,s)
 roof(k)
 for(let i=0;i<6;i++)arch(k,i*8.4-20.63,i)
 truss(k,-7.648)
 // Positive z is the personnel entrance, left completely clear on the centerline.
 k.at([0,0,21],[0,PI,0],()=>{
  k.box(0,8.57,.086,44,10.86,.172,gunmetal)
  k.box(0,7.192,.764,42.516,7.538,1.176,navy,.173)
  k.box(0,4.86,1.523,39.713,.847,.422,graphite,.12)
  k.box(0,4.844,1.774,39.51,.176,.107,ice)
  k.box(0,8.232,1.493,14.691,4.126,.571,panelGrey,.156)
  k.plane(0,8.297,1.882,12.157,2.752,textMap('HELIOS','09    /    FLIGHT    DECK','#ff8d2e'))
  for(let s of both){
   k.box(s*11.775,1.65,.113,20.45,3.3,.226,edge)
   k.box(s*10.159,1.732,.289,14.454,3.429,.214,panelGrey)
   k.box(s*10.157,1.493,.45,14.45,1.378,.238,navy)
   k.box(s*10.156,2.516,.45,14.463,.148,.236,orange)
   k.box(s*10.173,.449,.451,14.429,.133,.254,cold)
   for(let j=0;j<4;j++){
    const x=s*(5.377+j*3.019)
    k.box(x,1.83,.59,.294,3.657,.547,titanium,.056)
    k.box(x,1.947,.911,.125,1.822,.117,ice)
    k.box(s*(10.982+j*2.31),8.069,1.568,1.741,3.631,.536,cream,.062)
    k.box(s*(10.982+j*2.31),7.769,1.883,1.519,1.396,.212,canopy)
   }
   k.box(2.747*s,1.58,.419,.473,3.16,.492,gunmetal,.066)
   k.box(2.766*s,1.674,.669,.142,2.452,.137,ice)
   k.box(6.963*s,3.777,1.426,5.927,.889,.236,navy)
   decal(k,6.946*s,3.768,1.59,5.294,.704,s<0?'⟵  TRANSIT':'TRANSIT  ⟶','#afebff')
  }
 })
 return u
}
