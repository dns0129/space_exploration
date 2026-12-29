import {finish} from './finish.js'
import {thruster} from './drive.js'
import {PI,TAU,smooth} from '../common.js'
import {Kit,graphite,carbon,edge,silver,porcelain,orange,ice,white,red,turnZ,glow,decal} from '../forge.js'
import {ivory,alloy,gunmetal,navy,canopy,titanium,copper,saffron,seam,cold,azure,top,both,sideRot,loft,plate,fin,band,textMap} from './forms.js'

function leg(k,x,z,s){
 k.at([x,0,z],null,()=>{
  k.rod([0,.21,.16],[0,1.46,-.13],.098,edge)
  k.rod([0,.63,.06],[0,1.48,-.13],.148,alloy)
  k.rod([0,.66,.05],[0,.83,.023],.171,orange)
  k.rod([s*.09,.28,.11],[-s*.31,1.62,.49],.059,silver)
  k.rod([s*.09,.283,.113],[s*.04,.49,.038],.086,silver)
  k.rod([s*.02,.37,.13],[s*.01,.391,-.42],.059,copper)
  k.cyl(0,.34,0,.31,.31,.324,graphite,turnZ,16)
  k.cyl(0,.342,0,.201,.201,.401,silver,turnZ,14)
  k.box(0,.081,0,.75,.162,1.06,carbon,.047)
  k.box(0,.178,0,.78,.07,1.1,gunmetal,.02)
  k.box(0,.231,.42,.721,.063,.161,orange,.015)
  k.box(0,.231,-.42,.721,.063,.161,orange,.015)
  k.box(0,1.42,.123,.563,.588,1.076,titanium,.087)
 })
}

export function shuttle(){
 const k=new Kit('cabin'),lights=[],jets=[],lift=[],aft=[]
 // Light utility launch EX-3. Shaped separately from the mother ship.
 loft(k,[[-7.37,0,2.126,.72,.247],[-6.6,0,2.06,1.371,.491],[-4.54,0,2.043,1.941,.804],[-1.769,0,2.193,2.249,1.054],[3.08,0,2.261,2.212,1.304],[5.642,0,2.156,1.76,.916]],navy,.34)
 loft(k,[[-7.381,0,2.087,.728,.214],[-6.379,0,1.863,1.28,.254],[-4.595,0,1.519,1.937,.381],[-1.812,0,1.38,2.004,.454],[3.231,0,1.44,1.981,.516],[5.519,0,1.63,1.648,.258]],gunmetal,.357)
 loft(k,[[-7.483,0,2.273,.687,.131],[-6.399,0,2.451,1.418,.258],[-4.379,0,2.704,1.951,.469],[-3.751,0,2.729,2.087,.473]],ivory,.288)
 loft(k,[[-4.623,0,2.975,1.734,.193],[-2.048,0,3.32,2.031,.834],[1.903,0,3.251,1.972,.82],[4.729,0,2.935,1.739,.591]],navy,.37)
 // Glazed flight deck with light-gathering visor.
 loft(k,[[-4.758,0,3.161,1.569,.052],[-2.183,0,3.419,2.015,.811],[.18,0,3.403,2.033,.834],[.856,0,3.307,1.981,.671]],canopy,.302)
 loft(k,[[-2.519,0,4.174,1.238,.097],[-1.615,0,4.252,1.665,.238],[.397,0,4.156,1.759,.269],[2.44,0,3.937,1.724,.387],[4.918,0,3.324,1.594,.378]],ivory,.29)
 k.rod([0,3.167,-4.764],[0,4.22,-2.382],.055,graphite,8)
 k.box(0,2.48,-6.994,.57,.13,.732,orange,.02,[-.219,0,0])
 k.box(0,2.076,-7.386,1.27,.21,.084,carbon,.026)
 for(let i=-2;i<=2;i++)k.box(i*.207,2.093,-7.437,.139,.057,.025,i?cold:white)
 k.box(0,2.372,5.651,3.201,1.769,.378,titanium,.128)
 k.box(0,2.321,5.875,2.242,1.63,.128,carbon,.062)
 k.box(0,2.318,5.975,2.061,1.432,.066,alloy)
 decal(k,0,2.34,6.022,1.501,.584,'03','#121821',null,'Orbit',700)
 for(let s of both){
  k.rod([s*1.361,3.129,-4.814],[s*1.427,4.193,-2.303],.069,silver,8)
  k.rod([s*1.682,3.082,-4.531],[s*2.071,3.912,-2.115],.075,titanium,8)
  k.rod([s*1.754,2.976,-4.642],[s*1.995,2.874,-2.27],.067,cold,8)
  k.rod([s*2.04,3.06,-2.114],[s*2.062,3.913,-2.132],.079,graphite,8)
  k.rod([s*1.708,4.126,-1.497],[s*1.694,4.023,.47],.07,orange,8)
  k.box(s*1.423,2.245,-6.241,.211,.133,.682,white,.024,[0,.302*s,.0])
  glow(k,s*1.443,2.305,-6.49,1.136,.715,0x7cefef,.53)
  loft(k,[[-6.411,s*1.164,1.924,.193,.194],[-4.116,s*1.656,1.912,.363,.34],[-2.081,s*1.843,1.952,.442,.478],[1.601,s*1.906,2.194,.376,.636],[5.377,s*1.561,2.209,.26,.639]],ivory,.357)
  loft(k,[[-5.315,s*1.747,2.309,.081,.131],[-3.572,s*1.971,2.369,.176,.231],[-1.17,s*2.147,2.427,.185,.229]],saffron,.196)
  k.box(s*2.058,2.93,-.19,.341,.691,2.164,ivory,.047)
  k.plane(s*2.237,2.941,-.197,1.942,.44,textMap('EX 03','SHUTTLE UNIT','#cc5214','#182a40'),sideRot(s))
  k.box(s*2.102,2.989,1.32,.302,.864,.787,titanium,.034)
  for(let i=0;i<5;i++)k.box(s*2.254,2.702+i*.122,1.326,.077,.052,.596,graphite)
  // Lifting surfaces and nav lights.
  plate(k,[[1.6,-3.6],[2.74,-2.5],[6.73,1.57],[6.57,3.76],[4.441,3.36],[1.27,4.914]],2.279,.347,gunmetal,.057,s)
  plate(k,[[1.95,-3.859],[2.36,-3.65],[6.763,1.424],[6.604,2.773],[5.742,2.321],[2.756,.789]],2.515,.244,ivory,.058,s)
  plate(k,[[2.65,-3.232],[2.865,-3.182],[6.731,1.172],[6.643,1.904],[6.272,1.721]],2.586,.113,saffron,.047,s)
  plate(k,[[3.291,.724],[5.442,2.247],[6.468,2.919],[6.32,3.6],[4.276,3.316],[3.42,3.681]],2.486,.172,alloy,.035,s)
  k.box(s*6.701,2.443,2.531,.239,.321,2.272,graphite,.071,[0,-s*.082,0])
  k.box(s*6.757,2.451,1.287,.247,.181,.294,s>0?red:ice,.041)
  lights.push(glow(k,s*6.757,2.451,1.063,1.013,1.013,s>0?0xff4327:0x5bd4ff,.66))
  // Compact turbine and two-point braking skirt.
  const x=s*2.991
  loft(k,[[-2.267,x,2.319,.63,.616],[-1.694,x,2.34,.927,.947],[1.263,x,2.511,1.023,1.048],[4.429,x,2.55,1.021,.947],[5.281,x,2.517,.898,.847]],porcelain,.52)
  band(k,x,2.369,-2.299,.712,.214,graphite,.766)
  band(k,x,2.378,-2.433,.624,.093,gunmetal)
  k.hoop(x,2.383,-2.493,.543,.034,cold)
  band(k,x,2.382,-2.517,.465,.136,carbon)
  for(let j=-2;j<3;j++)k.box(x,2.39+j*.14,-2.59,.641,.063,.117,alloy,.022,[.416,0,0])
  band(k,x,2.507,.832,1.129,.453,orange,1.115,12)
  band(k,x,2.496,1.073,1.123,.091,graphite,1.135,12)
  band(k,x,2.528,5.293,.912,.378,carbon,.983)
  band(k,x,2.527,5.641,.782,.431,edge,.892)
  band(k,x,2.527,5.931,.734,.195,graphite)
  band(k,x,2.527,6.032,.621,.074,azure)
  band(k,x,2.527,6.065,.497,.061,cold)
  k.hoop(x,2.527,6.083,.585,.061,ice)
  k.hoop(x,2.527,6.089,.334,.051,ice)
  k.hoop(x,2.527,6.096,.153,.028,white)
  jets.push(glow(k,x,2.525,6.139,3.69,3.48,0x4998ff,.58))
  aft.push(thruster(k,[x,2.526,6.073],.509,false))
  for(const z of [-1.129,4.052]){
    k.cyl(x,1.474,z,.455,.378,.434,graphite,null,16)
    k.cyl(x,1.34,z,.395,.386,.086,copper,null,16)
    k.cyl(x,1.252,z,.306,.278,.071,cold,null,16)
    k.hoop(x,1.226,z,.332,.042,alloy,top,TAU,20,5)
    lift.push(thruster(k,[x,1.215,z],.275,true))
  }
  for(let j=0;j<5;j++)k.box(x,3.634,1.95+j*.398,1.013,.162,.247,graphite,.041,[.323,0,0])
  k.at([s*2.427,3.426,3.746],[0,.121*s,-.434*s],()=>{
   fin(k,[[-2.69,0],[-.219,1.697],[1.962,2.267],[1.297,-.114]],0,.174,graphite,.036,s)
   fin(k,[[-2.361,.187],[-.003,1.651],[1.892,2.191],[1.217,.193]],0,.193,ivory,.037,s)
   fin(k,[[.361,1.681],[.921,1.803],[.458,.317],[-.091,.317]],0,.226,orange,.029,s)
   k.box(0,2.155,1.926,.191,.143,.181,s>0?red:ice)
  })
  k.box(s*1.618,1.401,.813,.758,.547,4.502,graphite,.107)
  k.box(s*1.67,1.172,.885,.446,.154,3.276,seam,.061)
 }
 const legs=new Kit('cabin')
 leg(legs,0,-4.413,1)
 for(let s of both)leg(legs,s*2.857,2.586,s)
 const gear=k.attach(legs.end())
 const root=k.end()
 root.name="EX-03";gear.name="EX-03 / landing gear"
 finish(root)
 const idle=PI-.748
 return {root,update(time,progress){
  const rise=smooth(progress,.045,.266),rotate=smooth(progress,.161,.509),depart=smooth(progress,.486,.817)
  root.rotation.set(-.062*Math.sin(depart*PI),idle*(1.-rotate),-.054*Math.sin(rotate*PI),'YXZ')
  root.position.set(2.56-rotate*2.02,.265+rise*3.667+Math.sin(time*1.76)*.057*rise,-.35-34*depart**1.43-122*smooth(progress,.772,1.)**2)
  root.visible=progress<.999
  root.scale.setScalar(1-.99*smooth(progress,.897,1))
  // The landing legs stay down until the pad is clear. The vertical jets
  // continue through the turn and wind down only after the aft jets ignite.
  const retract=smooth(progress,.208,.381)
  gear.scale.y=1.-.19*retract
  gear.position.y=1.676*retract
  gear.visible=retract<1
  const hover=smooth(progress,.011,.064)*(1.-smooth(progress,.564,.716))
  const burn=smooth(progress,.421,.583)
  for(const fire of lift)fire(time,hover,1.134+rise*(1.862+.152*Math.sin(time*12.4)))
  for(const fire of aft)fire(time,burn,.41+burn*(5.872+.351*Math.sin(time*16.4)))
  for(const g of lights)g.material.opacity=.22+.58*Math.pow(Math.max(Math.sin(time*4.4),0),4)
  for(const g of jets){
   g.material.opacity=.32+.08*rise+.51*burn
   g.scale.setScalar(3.37+1.21*rise+3.78*burn+.227*Math.sin(time*18))
  }
  return hover
 }}
}
