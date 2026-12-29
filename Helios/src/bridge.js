import * as T from 'three'
import {PI,TAU,V,random,paint,geoText,path,panel,circle,fromEuler,clamp} from './common.js'
import {Kit,light,metal,graphite,carbon,edge,silver,porcelain,chalk,orange,ice,white,teal,amber,red,turnX,turnZ,bolt,shadow,decal,stamp,glow,glass,vent,oct} from './forge.js'
import {screens} from './instruments.js'

const dark=metal(0x101721,.16),tungsten=metal(0x354050,.46),soft=metal(0x465467,.21)
const cyanInk='#c8f4ff',ink='#a1b2be',warn='#ffb058'
export const eye=V(0,1.57,0)
function instrument(k,mfd,idx){
 const s=idx-1,wide=idx===1
 const w=wide?.753:.704,h=w/2
 const pos=[s*.881,wide?.864:.918,wide?-1.832:-1.66]
 const rot=[wide?-.45:-.465,-s*.394,0]
 k.at(pos,rot,()=>{
   k.poly(oct(w+.218,h+.222,.071,.056),-.077,.19,graphite,.016)
   k.poly(oct(w+.134,h+.119,.029,.027),.02,.064,tungsten,.009)
   k.poly(oct(w+.093,h+.074,.019,.019),.052,.025,carbon,.004)
   k.box(0,0,.067,w+.019,h+.016,.013,0x000207,.003)
   mfd.panel=k.plane(0,0,.075,w,h,mfd.t,null,{transparent:false,depthWrite:true})
   for(let side of [-1,1]){
     for(let y of [-1,1]){
       bolt(k,side*(w/2+.0365),y*(h/2+.031),.054,.009)
       bolt(k,side*(w/2+.058),y*(h/2+.061),.017,.011)
     }
     for(let j=-2;j<=2;j++){
       const xx=side*(w/2+.082),yy=j*.065
       k.box(xx,yy,.025,.046,.051,.019,carbon,.006)
       k.box(xx,yy,.039,.037,.043,.013,soft,.005)
       k.box(xx,yy,.046,.017,.004,.002,j===-2&&idx!==0?amber:light(0x89dfff,.84))
     }
     k.box(side*(w/2+.019),0,.067,.004,h*.66,.002,light(0x29566e))
   }
   const top=h*.5+.077
   for(let side of [-1,1]){
     k.box(side*(w*.5-.083),top,.025,.18,.027,.017,carbon,.005)
     for(let n=0;n<7;n++){
       const x=side*(w*.5-.016-.022*n)
       k.box(x,top,.035,.014,.009,.004,n<3?(side===1?teal:amber):edge)
     }
   }
   decal(k,0,top,.025,.25,.024,['FLIGHT   ·   MFD 1','NAVIGATION   ·   02','SYSTEMS   ·   MFD 3'][idx],ink)
   for(let j=-4;j<=4;j++){
     const x=j*.076,y=-top
     k.box(x,y,.027,.07,.038,.018,carbon,.004)
     k.box(x,y,.041,.064,.028,.017,j===0?orange:edge,.005)
     k.box(x,y+.007,.051,.023,.004,.002,j===0?white:light(0x85b9d1,.8))
   }
 })
}
function dial(k,x,y,z,r,c=tungsten){
 k.cyl(x,y,z,r*1.15,r*1.15,.017,carbon,turnX,32)
 k.cyl(x,y,z+.012,r,r,.011,silver,turnX,32)
 k.cyl(x,y,z+.024,r*.88,r*.88,.024,c,turnX,28)
 for(let j=0;j<26;j++){
   const a=j/26*TAU
   k.box(x+r*.85*Math.sin(a),y+r*.85*Math.cos(a),z+.028,r*.088,r*.18,.025,dark,0,[0,0,-a])
 }
 k.cyl(x,y,z+.039,r*.79,r*.79,.005,graphite,turnX,32)
 k.box(x,y+r*.42,z+.043,.004,r*.56,.003,white)
}
function switches(k,x,y,z,n,seed=1){
 const rnd=random(seed)
 for(let j=0;j<n;j++){
  const xx=x+(j-(n-1)*.5)*.064,c=rnd()
  k.box(xx,y,z,.055,.056,.015,carbon,.006)
  k.box(xx,y,z+.016,.045,.044,.021,c>.84?orange:soft,.005)
  k.box(xx,y+.009,z+.028,.027,.009,.002,c>.68?amber:c>.28?ice:edge)
 }
}
function canopy(k){
 // Segmented titanium canopy. All overlays and strips follow the structural arcs.
 for(const s of [-1,1]){
  const span=[
   [0,3.023,-2.25],[.78*s,2.992,-2.22],[1.249*s,2.86,-2.191],
   [1.54*s,2.66,-2.118],[1.706*s,2.253,-2.064],
   [1.782*s,1.751,-1.952],[1.71*s,1.313,-1.75],[1.47*s,.95,-1.429]
  ]
  for(let i=0;i<span.length-1;i++){
   const a=V(...span[i]),b=V(...span[i+1]),delta=b.clone().sub(a),len=delta.length()
   const mid=a.clone().addScaledVector(delta,.5)
   const axis=delta.clone().normalize().multiplyScalar(s)
   const side=V(-axis.y,axis.x,0).normalize()
   const up=axis.clone().cross(side)
   const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(axis,side,up))
   k.at(mid.toArray(),q,()=>{
    k.box(0,.039,0,len+.052,.207,.262,graphite,.032)
    k.box(0,-.059,.003,len+.033,.05,.23,0x070b10,.009)
    k.box(0,-.078,.096,len+.023,.025,.036,tungsten,.008)
    k.box(0,-.095,-.065,len+.019,.014,.025,silver,.006)
    k.box(0,-.095,-.013,len+.014,.011,.013,light(0x87cde8,.68))
    k.box(0,.031,.148,len+.032,.175,.062,dark,.012)
    k.box(0,.038,.18,len-.018,.139,.051,soft,.014)
    k.box(0,.029,.208,len-.047,.102,.012,graphite,.004)
    if(i===0||i===4){
      k.box(0,.028,.219,len-.113,.042,.014,carbon,.004)
      k.box(0,.028,.229,len-.147,.012,.007,i===4?ice:light(0x85c2d7,.81))
      glow(k,0,.028,.251,len-.17,.108,0x7cdbff,.21)
    }else if(i===1||i===5){
      for(let j=-5;j<=5;j++)k.box(j*.028,.033,.216,.011,.067,.012,carbon,.002,[0,0,-.37*s])
    }else{
      const u=Math.max(.02,len*.5-.165)
      k.box(-u*s,.026,.22,.17,.048,.012,carbon,.004)
      for(let j=-2;j<=2;j++) k.box(-u*s+j*.027,.026,.229,.016,.022,.005,j===-s||j===-s*2?amber:tungsten)
    }
    for(let u of [-1,1]){
      bolt(k,u*(len/2-.027),.077,.21,.01,silver)
      bolt(k,u*(len/2-.027),-.008,.21,.01,silver)
    }
   })
  }
  for(let j=1;j<span.length-1;j++){
    const [x,y,z]=span[j],theta=Math.atan2(y-1.57,x*.6)-PI/2
    k.box(x,y,z+.108,.15,.25,.293,graphite,.012,[0,0,theta])
    k.box(x,y,z+.224,.099,.21,.088,soft,.012,[0,0,theta])
    k.box(x,y,z+.26,.054,.174,.029,dark,.008,[0,0,theta])
    bolt(k,x,y,z+.278,.018)
  }
  // Girders running into the side windows
  for(const i of [2,4,6]){
   const a=span[i],b=[s*(i===2?1.62:2.45),a[1]+.12,.59]
   k.beam(a,b,.14,.145,dark,.024)
   k.rod([a[0]+s*.04,a[1]-.044,a[2]],[b[0]+s*.04,b[1]-.044,b[2]],.034,edge)
  }
  k.beam([1.43*s,1.16,-1.72],[2.48*s,1.36,.77],.24,.22,graphite,.045)
  k.box(1.93*s,.61,-.75,1.01,1.13,2.01,dark,.084)
  k.box(1.19*s,2.95,-1.68,1.68,.26,1.64,dark,.066,[0,0,-s*.25])
  k.box(s*2.32,1.83,-1.25,.18,1.05,.36,dark,.039,[.0,.11,-s*.28])
 }
 k.box(0,3.066,-1.573,2.21,.265,2.17,graphite,.056)
 k.at([0,2.857,-1.973],[.4,0,0],()=>{
  k.poly([[-.79,.21],[.79,.21],[.64,-.027],[.475,-.134],[-.475,-.134],[-.64,-.027]],.0,.185,graphite,.014)
  k.poly([[-.7,.19],[.7,.19],[.602,-.016],[.46,-.115],[-.46,-.115],[-.602,-.016]],.103,.047,edge,.009)
  k.box(0,.011,.133,.957,.19,.04,carbon,.017)
  k.box(0,-.055,.153,.498,.028,.009,graphite,.003)
  k.box(0,-.055,.16,.36,.006,.003,ice)
  for(const s of [-1,1]){
   k.box(s*.355,-.016,.167,.196,.102,.046,graphite,.011)
   switches(k,.354*s,-.022,.188,3,53+s)
   bolt(k,s*.522,-.027,.13,.014)
  }
 })
}
function consoleBase(k){
 k.box(0,.238,-1.628,3.99,.48,1.181,graphite,.07)
 k.box(0,.523,-2.224,3.06,1.03,.593,dark,.096)
 k.box(0,.93,-2.205,1.42,.135,.464,graphite,.049)
 k.box(0,1.02,-2.21,1.067,.041,.322,carbon,.015)
 vent(k,0,.969,-1.966,.603,.056,4)
 for(const s of [-1,1]){
  k.at([.895*s,.768,-2.086],[0,-s*.394,0],()=>{
   k.box(0,0,0,1.118,.711,.552,graphite,.061)
   k.box(0,.34,-.011,1.178,.106,.653,edge,.04)
   k.box(0,.374,.0,1.208,.083,.625,dark,.027)
   k.box(0,.383,.219,1.116,.078,.223,graphite,.022)
   k.box(0,.396,.326,.91,.019,.017,metal(0x8aa3b1,.48),.006)
   k.box(0,.354,.321,.79,.016,.024,carbon,.006)
   k.box(0,.351,.334,.65,.006,.003,teal)
   k.box(s*.49,.43,.074,.073,.022,.269,soft,.011)
   k.box(-s*.49,.43,.074,.073,.022,.269,soft,.011)
  })
  k.at([s*1.423,.997,-1.364],[-.54,-s*.66,0],()=>{
    k.poly(oct(.366,.597,.039),-.026,.125,graphite,.024)
    vent(k,0,.181,.05,.251,.111,6,tungsten)
    switches(k,0,.061,.05,4,5+s)
    switches(k,0,-.014,.05,4,7+s)
    dial(k,-.069,-.153,.065,.048)
    dial(k,.069,-.153,.065,.048)
    for(let j=0;j<6;j++)k.box(-.116+j*.045,-.247,.049,.031,.011,.005,j%2?teal:white)
  })
  k.at([s*.833,.59,-1.009],[-.87,-s*.451,0],()=>{
    k.poly(oct(1.022,.382,.054),-.059,.143,dark,.024)
    k.poly(oct(.936,.332,.025),.028,.024,graphite,.008)
    for(let j=0;j<3;j++)switches(k,-.187*s,.091-j*.072,.049,7,j*4+3+s)
    for(let j=0;j<2;j++)dial(k,s*(.199+j*.144),.034,.048,.054)
    decal(k,s*.269,-.063,.049,.31,.034,s===1?'PITCH  /  YAW':'FUSION DRIVE',ink)
    for(let j=0;j<9;j++)k.box(s*(.118+j*.038),-.103,.047,.025,.017,.017,j>6?amber:teal,.004)
  })
 }
 k.at([0,.564,-1.06],[-.954,0,0],()=>{
   k.poly(oct(.901,.494,.078),0,.2,dark,.026)
   k.poly(oct(.826,.37,.054),.095,.038,soft,.009)
   k.poly(oct(.781,.34,.044),.118,.025,carbon,.006)
   for(let s of [-1,1]){
    vent(k,s*.253,.04,.14,.2,.124,6)
    switches(k,s*.255,-.072,.141,3,18+s)
   }
   k.box(0,0,.148,.209,.255,.047,graphite,.018)
   k.cyl(0,.013,.188,.085,.085,.04,carbon,turnX,36)
   k.hoop(0,.013,.21,.07,.006,amber)
   k.cyl(0,.013,.214,.058,.063,.02,orange,turnX,36)
   decal(k,0,.013,.225,.091,.031,'JUMP','#241503')
 })
}
export function cockpit(compact=false){
 const k=new Kit('bridge'),screens3=screens(compact)
 canopy(k)
 consoleBase(k)
 screens3.forEach((screen,j)=>instrument(k,screen,j))
 return {root:k.end(),screens:screens3}
}
