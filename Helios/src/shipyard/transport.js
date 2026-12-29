import * as T from 'three'
import {PI,TAU,smooth,geoText,path,circle,panel,paint} from '../common.js'
import {Kit,metal,graphite,edge,silver,orange,ice,amber,turnX,decal,stamp,shadow} from '../forge.js'
import {ivory,alloy,gunmetal,navy,rubber,titanium,saffron,cold,top,both} from './forms.js'
import {caution} from './dock.js'
import {finishDock} from './finish.js'

export function pad(k,x,z){
 const r=7.81
 k.cyl(x,.068,z,r,r,.136,graphite,null,72)
 k.cyl(x,.141,z,7.497,7.681,.16,titanium,null,72)
 k.cyl(x,.235,z,7.282,7.476,.06,gunmetal,null,72)
 k.hoop(x,.217,z,7.464,.041,cold,top,TAU,72)
 k.hoop(x,.266,z,7.131,.019,alloy,top,TAU,72)
 k.hoop(x,.267,z,6.27,.017,orange,top,TAU,72)
 k.hoop(x,.269,z,3.14,.013,titanium,top,TAU,72)
 k.hoop(x,.27,z,3.455,.021,titanium,top,TAU,72)
 const marks=stamp('deck03',768,768,(g,w,h)=>{
  geoText(g,'03',384,394,451,'#99a9ae','Orbit','center',700,1)
  geoText(g,'F L I G H T',384,659,34,'#ebad62','Plex','center',500,6)
 })
 k.plane(x,.278,z,4.827,4.827,marks,top)
 for(let j=0;j<24;j++){
  k.at([x,0,z],[0,j*TAU/24,0],()=>{
   k.box(0,.273,6.691,1.546,.019,.412,navy)
   k.box(0,.292,6.692,1.238,.036,.115,j%3===0?amber:ice)
   k.box(0,.269,4.919,.078,.016,2.731,titanium)
   k.box(0,.269,5.723,.233,.017,.381,alloy)
   k.box(0,.273,7.324,.271,.128,.361,j%3===0?orange:edge,.024)
   for(let s of both)k.box(s*.513,.292,7.321,.413,.076,.176,titanium)
  })
 }
 const blanket=shadow(k,x,.28,z,15.726,15.23,.77)
 const spill=k.attach(new T.Group(),[x,.315,z])
 const heat=k.plane(0,0,0,14,14,stamp('pad-downwash',512,512,g=>{
   for(let s of both)for(let u of [-1.129,4.052]){
    const x=256+s*2.991*512/14,y=256+u*512/14
    const gradient=g.createRadialGradient(x,y,0,x,y,89)
    gradient.addColorStop(0,'#9aeaffc6')
    gradient.addColorStop(.26,'#268df095')
    gradient.addColorStop(.69,'#004fc533')
    gradient.addColorStop(1,'#00408300')
    g.fillStyle=gradient;g.fillRect(x-89,y-89,178,178)
   }
 }),top,{blending:T.AdditiveBlending,opacity:0})
 spill.add(heat)
 const pulsePlane=k.plane(x,.304,z,16.89,16.89,stamp('pad-alert',512,512,g=>{
  circle(g,256,256,231,'#ff7317',6)
  for(let i=0;i<8;i++)circle(g,256,256,188,'#ff9427',9,i*PI/4,i*PI/4+.42)
 }),top,{transparent:true,opacity:0,blending:T.AdditiveBlending})
 return (progress,signal,craft,hover)=>{
  const airborne=smooth(progress,.046,.272)
  blanket.material.opacity=.84*(1.-.61*airborne)*(1.-smooth(progress,.452,.628))
  blanket.position.x=craft.position.x
  pulsePlane.material.opacity=signal
  spill.position.x=craft.position.x
  spill.position.z=craft.position.z
  spill.rotation.y=craft.rotation.y
  heat.material.opacity=hover*(1.-.59*airborne)*(1.-smooth(progress,.495,.582))
  heat.visible=heat.material.opacity>.01
 }
}

export function terminal(k,x,z,yaw,type){
 const launch=type==='shuttle'
 let last='',tex
 k.at([x,0,z],[0,yaw,0],()=>{
  k.box(0,.083,0,1.752,.166,.844,graphite,.043)
  k.box(0,.111,.019,1.61,.176,.711,alloy,.041)
  k.box(0,.547,-.044,1.148,.77,.464,navy,.079,[.113,0,0])
  k.box(0,.56,.203,.697,.419,.163,graphite,.052)
  k.box(0,.564,.302,.521,.083,.021,launch?amber:ice)
  for(let s of both){
   k.box(s*.619,.617,-.011,.207,.945,.532,launch?ivory:orange,.063,[.153,0,0])
   k.box(s*.622,.257,.218,.192,.126,.102,launch?orange:graphite)
   k.box(s*.616,.789,.285,.083,.366,.091,navy,.019,[.103,0,0])
  }
  k.at([0,1.171,0],[-.586,0,0],()=>{
   k.poly([[-.986,-.216],[-.786,-.387],[.797,-.387],[.989,-.216],[.989,.248],[.881,.371],[-.881,.371],[-.986,.242]],0,.227,gunmetal,.036)
   k.box(0,0,.119,1.872,.732,.089,graphite,.038)
   k.box(0,.007,.176,1.571,.669,.044,rubber,.02)
   tex=paint(768,312,()=>{})
   k.plane(0,.004,.204,1.475,.599,tex,null,{transparent:false,depthWrite:true})
   for(let s of both){
    k.box(s*.852,.077,.182,.109,.419,.082,titanium,.021)
    k.box(s*.853,.073,.241,.052,.334,.056,launch?amber:cold,.018)
    k.box(s*.849,-.22,.195,.114,.098,.121,launch?orange:edge,.018)
   }
  })
 })
 shadow(k,x,.013,z,3.124,1.662,.86)
 return (fraction,mode,active)=>{
  const percent=Math.floor(fraction*100)
  const stamp=percent+' '+mode+' '+active
  if(stamp===last)return
  last=stamp
  const g=tex.image.getContext('2d')
  g.fillStyle='#061322';g.fillRect(0,0,768,312)
  const color=launch?'#ffaf4f':'#50ebff',msg=launch?['待命','在航','离舰','归航']:['主甲板','货舱层','上行','下行']
  const state=active?mode?2:3:fraction>.5?1:0
  panel(g,4,4,760,304,6,'#416579',true,3)
  panel(g,15,22,10,38,1,color)
  geoText(g,launch?'SHUTTLE  //  EX 03':'FREIGHT  //  LIFT',48,42,31,'#f3f8ff','Space','left',700,3)
  geoText(g,'H – 09',738,42,24,'#9fbad2','Plex','right',500,3)
  path(g,[24,78,744,78],'#46808f',2)
  if(launch){
   path(g,[140,98,156,111,176,165,232,226,231,243,180,224,162,242,139,235,112,242,98,222,48,243,47,226,104,166,124,113,140,98],color,3)
   path(g,[140,123,153,146,141,160,128,146,140,123],'#bfebff',3)
   circle(g,140,221,16,'#90e0ff',3)
  }else for(let i=0;i<3;i++)path(g,[64,179+i*26,142,135+i*26,218,179+i*26],color,13)
  geoText(g,launch?'穿梭机':'升降台',282,153,56,'#eaf6ff','Space','left',600,5)
  let stage=msg[state]
  if(launch&&active){
    if(mode)stage=fraction<.06?'点火':fraction<.2?'升空':fraction<.366?'收轮':fraction<.5?'转向':'离舰'
    else stage=fraction>.62?'归航':fraction>.5?'减速':fraction>.36?'转向':fraction>.2?'放轮':'着陆'
  }
  geoText(g,stage,722,157,49,color,'Space','right',600,3)
  geoText(g,active?'IN MOTION':'READY',282,228,26,'#749fb7','Plex','left',500,3)
  geoText(g,percent+' %',731,227,29,'#bfe7fa','Plex','right',500,1)
  for(let j=0;j<40;j++)panel(g,32+j*17.76,274,14,12,0,j<40*fraction?color:'#254058')
  tex.needsUpdate=true
 }
}

function container(k,x,y,z,mat,s=1){
 k.at([x,y,z],null,()=>{
  k.box(0,.744,0,2.861,1.379,1.837,mat,.085)
  k.box(0,.094,0,2.93,.199,1.891,gunmetal,.032)
  k.box(0,1.427,0,2.951,.151,1.941,alloy,.041)
  for(let a of both){
   k.box(0,.782,a*.926,2.584,.859,.104,graphite,.035)
   k.box(0,.775,a*.978,2.431,.723,.081,mat,.029)
   for(let j=0;j<6;j++)k.box(-.974+j*.392,.773,a*1.012,.151,.597,.087,edge)
   for(let b of both){
     k.box(b*1.425,.724,a*.862,.184,1.419,.214,graphite,.039)
     k.box(b*1.434,.923,a*.892,.182,.117,.231,amber)
   }
   k.box(a*1.447,.772,0,.084,.736,1.43,graphite)
   k.box(a*1.51,.762,0,.072,.543,1.131,alloy)
   k.box(a*1.569,.761,0,.071,.103,.761,navy)
  }
 },[s,s,s])
}

export function freight(k,bounds,alert){
 // Twin rail freight shuttle on the port gantry.
 const x=-14.22,z=-.439
 const sled=new Kit('cabin')
 k.at([x,0,z],null,()=>{
  k.box(0,.067,-.416,7.611,.134,6.095,graphite,.052)
  k.box(0,5.527,-3.13,7.388,.551,.665,alloy,.072)
  k.box(0,7.089,-3.147,7.398,.62,.713,gunmetal,.058)
  k.box(0,7.091,-2.721,6.453,.452,.322,navy,.041)
  k.box(0,7.104,-2.544,4.551,.162,.071,ice)
  for(let s of both){
   k.box(s*3.464,3.529,-3.105,.606,7.018,.638,alloy,.062)
   k.box(s*3.48,3.415,-2.769,.459,6.534,.392,navy)
   k.box(s*3.48,3.397,-2.56,.221,6.379,.114,cold)
   for(let j=0;j<8;j++)k.box(s*3.497,.416+j*.839,-2.502,.417,.142,.191,titanium)
   k.box(s*3.677,.481,.125,.171,.636,4.724,graphite)
   k.box(s*3.651,.851,.132,.168,.128,4.682,yellowGold)
  }
  k.box(0,.434,2.637,7.51,.84,.161,graphite)
  caution(k,0,.747,2.734,7.151,.183,28)
  decal(k,0,.326,2.742,4.53,.394,'CARGO  //  LIFT  02','#aee4ff')
 })
 sled.box(0,.214,0,6.784,.431,4.474,edge,.094)
 sled.box(0,.357,2.151,6.633,.19,.271,cold,.042)
 for(let s of both){
   container(sled,s*1.579,.435,.998,s===1?ivory:saffron)
   container(sled,s*1.579,.435,-1.091,s===1?alloy:ivory)
 }
 // The two X linkages are rigid. Their outer bearings slide on horizontal
 // tracks as the lift travels, keeping the platform supported at both ends.
 const length=6.332
 const links=both.map(side=>{
   const arm=new Kit('cabin')
   for(const q of both){
    const rail=q*1.641+side*.103
    arm.box(0,0,rail,length,.198,.156,side===1?yellowGold:alloy,.028)
    arm.box(0,0,rail+q*.076,5.417,.063,.024,graphite)
    k.box(x,.151,z+rail,6.697,.092,.175,titanium)
    sled.box(0,.028,rail,6.697,.096,.175,graphite)
    for(const u of both)arm.cyl(u*length*.5,0,rail,.124,.124,.193,titanium,turnX,12)
    arm.cyl(0,0,rail,.175,.175,.193,graphite,turnX,12)
    arm.cyl(0,0,rail+q*.102,.095,.095,.021,silver,turnX,12)
   }
   return k.attach(arm.end(),[x,.182,z])
 })
 const vehicle=k.attach(sled.end(),[x,.043,z])
 vehicle.name="H-09 / cargo lift"
 finishDock(vehicle,alert,vehicle.position)
 shadow(k,x,.009,z,10.241,7.163,.623)
 bounds.push([x-3.8,x+3.8,z-3.47,z+2.78])
 // Equipment stowed along the bulkheads, leaving the circulation route clear.
 for(let [x,z,n,scale] of [[-16,-13,2,.94],[-12.9,-13,1,1],[-16,-10.8,1,.97],[-16.47,14.3,2,1],[-13.31,14.3,2,1],[16.24,12.72,3,1],[13.1,12.72,2,1],[15.71,10.48,1,1],[16.22,-10.7,1,.9],[16.21,-13,2,.96]]){
  for(let i=0;i<n;i++)container(k,x,.012+i*1.499*scale,z,[alloy,ivory,orange][Math.abs(Math.floor(x+z+i))%3],scale)
  shadow(k,x,.011,z,5.98,3.88,.654)
  bounds.push([x-1.59*scale,x+1.59*scale,z-1.044*scale,z+1.044*scale])
 }
 return f=>{
   const travel=f*6.053
   vehicle.position.y=.04+travel
   const tilt=Math.asin(travel/length)
   for(let j=0;j<links.length;j++){
     links[j].position.y=.182+travel*.5
     links[j].rotation.z=both[j]*tilt
   }
 }
}
const yellowGold=metal(0xffb535,.22)
