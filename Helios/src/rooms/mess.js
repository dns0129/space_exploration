import * as T from 'three'
import {PI,TAU,path,panel,circle,random,damp,smooth} from '../common.js'
import {Kit,metal,graphite,carbon,silver,orange,ice,turnX,shadow,stamp} from '../forge.js'
import {brass,oak,linen,ivory,warm,pearl,yaw,signed} from './suite.js'
import {ocean,rust,potted,pendant,mug,monitor,txt} from './fixtures.js'

const specials=[
 ['温室沙拉','GREEN BOWL','HYDROPONICS','260 KCAL'],
 ['番茄牛肉面','HOT NOODLES','CHEF SPECIAL','510 KCAL'],
 ['莓果布丁','BERRY PUDDING','FRESH BERRIES','180 KCAL']
]
const ochre=metal(0xf0803d,.15),wine=metal(0x823327,.2),pine=metal(0x205651,.37),cream=metal(0xf7e9cb,.15)
function menu(type){
 return stamp('restaurant'+type,768,432,(g,w,h)=>{
  const palette=['#193935','#863527','#263f4f'],r=random(584+type)
  g.fillStyle=palette[type];g.fillRect(0,0,w,h)
  for(let i=0;i<1200;i++)circle(g,w*r(),h*r(),r()*2,'#f6dfba13',1,0,TAU,true)
  const sand='#ffdaa2',paper='#fff1d8'
  panel(g,12,12,w-24,h-24,11,sand,true,3)
  txt(g,'H E L I O S',36,55,23,sand,'left','Space',1)
  txt(g,'0'+(type+1),w-43,58,29,sand,'right','Plex')
  path(g,[38,87,w-37,87],sand,2)
  const t=specials[type]
  txt(g,t[0],35,170,57,paper)
  txt(g,t[1],37,244,30,sand,'left','Space',5)
  txt(g,t[2],41,365,22,sand,'left','Plex')
  txt(g,t[3],w-39,365,20,sand,'right','Plex')
  g.save(); g.translate(577,224)
  circle(g,0,0,121,'#f8efde',1,0,TAU,true)
  circle(g,0,0,107,palette[type],3)
  if(type===0){
   for(let i=0;i<23;i++){
    g.rotate(2.4)
    const col=['#468253','#78ae4c','#dfcf58','#517d3f'][i%4]
    panel(g,-22,11+r()*16,47,67,22,col)
    path(g,[1,23,0,81],'#d7e496',2)
   }
   for(let i=0;i<5;i++){g.rotate(1.256);circle(g,0,67,19,'#e35c38',1,0,TAU,true);circle(g,6,62,5,'#ffb797',1,0,TAU,true)}
  }else if(type===1){
   circle(g,0,0,99,'#b44425',1,0,TAU,true)
   for(let i=0;i<12;i++){g.rotate(1.42);circle(g,-5,-12,27+r()*53,'#ffd47c',5,-2,r()*3)}
   for(let i=0;i<2;i++){circle(g,-38+i*49,-42,29,paper,1,0,TAU,true);circle(g,-38+i*49,-42,16,'#ffa432',1,0,TAU,true)}
   for(let i=0;i<12;i++)panel(g,(r()-.4)*81,r()*65,12,19,3,'#489343')
  }else{
   circle(g,0,0,79,'#edc383',1,0,TAU,true);circle(g,0,0,67,'#b5452c',1,0,TAU,true)
   for(let i=0;i<17;i++){g.rotate(2.4);circle(g,0,r()*52,15,i%2?'#e94a42':'#6e3575',1,0,TAU,true)}
  }
  g.restore()
 })
}
function soup(k,x,y,z,seed=27,s=.95){
 const rnd=random(seed)
 k.at([x,y,z],null,()=>{
  k.cyl(0,.013,0,.21,.16,.028,cream,null,28)
  k.cyl(0,.118,0,.239,.128,.197,ochre,null,28)
  k.hoop(0,.212,0,.233,.013,cream,turnX,TAU,32)
  k.cyl(0,.213,0,.222,.218,.008,0xc45022,null,28)
  for(let i=0;i<8;i++)k.hoop(.09*rnd()-.045,.221+.006*rnd(),.056*rnd()-.028,.035+.125*rnd(),.007,0xffd475,[PI/2+.037*i,0,.219*i],TAU,23,4)
  for(let j of [-1,1]){
   k.oval(.122*j,.232,.059,.078,.037,.091,0xef491c,null,10)
   k.box(.149*j,.237,-.018,.062,.043,.069,0x853619,.012,yaw(.53*j))
   k.box(.107*j,.234,.111,.059,.047,.053,0x982e14,.014,yaw(.37*j))
  }
  for(let i of [-1,1]){
   k.oval(.055*i,.239,-.074,.131,.039,.116,cream,null,12)
   k.oval(.055*i,.254,-.074,.075,.032,.069,0xffb338,null,10)
  }
  for(let i=0;i<8;i++)k.box(.13*(rnd()-.4),.244,rnd()*.071+.03,.028,.027,.056,i%2?0x65a52d:0x45883d,0,yaw(i*.815))
  for(let j of [-1,1]){
   k.rod([.092,.223,.021*j],[.362,.322,.053*j],.007,oak,8,.011)
   k.rod([.312,.303,.047*j],[.332,.311,.049*j],.011,brass,8)
  }
 },[s,s,s])
}
function salad(k){
 const rnd=random(57)
 k.cyl(0,.014,0,.211,.162,.027,cream,null,30)
 k.cyl(0,.107,0,.25,.145,.164,cream,null,32)
 k.hoop(0,.189,0,.247,.011,brass,turnX,TAU,32)
 k.oval(0,.188,0,.481,.138,.48,0x597537,null,14)
 for(let i=0;i<21;i++){
  const a=i*TAU/21
  k.oval(.176*Math.sin(a),.219,.176*Math.cos(a),.083,.048,.14,[0x427d32,0x9fb941,0x658238][i%3],[-rnd()*.46,a,rnd()*.66],9)
 }
 for(let i=0;i<32;i++){
  const a=i*2.39996,e=rnd()*.18
  k.oval(e*Math.cos(a),.267-.28*e,e*Math.sin(a),.077,.042,.14,[0x488838,0x83ad33,0x427036,0x98ad21][i%4],[rnd()*.92,a,rnd()*.78],8)
 }
 for(let j=0;j<7;j++){
  const a=j*TAU/7
  k.oval(.173*Math.cos(a),.252,.173*Math.sin(a),.064,.061,.062,j%3?0xec3618:0xff8a27,null,10)
  k.box(.098*Math.sin(a),.278,.114*Math.cos(a),.041,.048,.038,cream,.007,yaw(a))
 }
}
function dessert(k){
 k.cyl(0,.009,0,.193,.15,.018,cream,null,32)
 k.cyl(0,.029,0,.257,.194,.026,cream,null,32)
 k.cyl(0,.045,0,.181,.174,.008,0x9a2e1a,null,32)
 k.hoop(0,.044,0,.251,.006,brass,turnX,TAU,32)
 k.cyl(0,.121,0,.104,.158,.147,0xffc86f,null,28)
 k.cyl(0,.199,0,.107,.109,.019,0x973017,null,28)
 for(let i=0;i<12;i++){
  const a=i*TAU/12
  k.cyl(.133*Math.cos(a),.134,.133*Math.sin(a),.018,.023,.107,0xffd07d,[.324*Math.sin(-a),0,.324*Math.cos(a)],8)
 }
 for(let i=0;i<19;i++){
  const r=i<8?.086:i<12?.036:.206,a=i*2.398
  k.oval(r*Math.sin(a),i<12?.224:.064,r*Math.cos(a),.047,.038,.046,[0xce2a29,0x49285b,0x8b1d31][i%3],null,9)
 }
 for(let j of [-1,1])k.oval(.032*j,.258,.005,.087,.021,.039,0x669336,[0,.677*j,.463*j],10)
}
function dispenser(k){
 const z=-.82
 // Counter, stainless pass, tray slot and warming hood.
 k.block(0,z-.123,5.533,1.841)
 k.block(0,z+.988,1.306,.883,0)
 k.box(0,.466,z-.17,5.322,.884,1.599,pine,.103)
 for(let j=-21;j<=21;j++)k.box(j*.121,.472,z+.647,.067,.648,.05,oak)
 k.box(0,.181,z+.683,5.14,.082,.045,brass)
 k.box(0,.943,z-.122,5.533,.167,1.841,cream,.061)
 k.box(0,.873,z+.781,5.32,.038,.064,warm)
 k.box(0,1.168,z-.268,5.247,.323,.708,pine,.052)
 k.box(0,1.352,z-.251,5.261,.064,.717,silver,.024)
 k.box(0,.538,z+.725,2.551,.548,.138,pine,.057)
 signed(k,0,.531,z+.803,2.358,.278,'HELIOS    /    食堂','#ffe1ad')
 k.box(0,1.348,z+.016,1.565,.681,.593,graphite,.083)
 k.box(0,1.462,z+.331,1.441,.537,.041,carbon,.016)
 k.box(0,1.736,z+.105,1.604,.186,.821,ochre,.038)
 k.box(0,1.706,z+.524,1.336,.025,.025,warm)
 k.box(0,1.131,z+.434,1.442,.126,.626,silver,.034)
 for(let s of [-1,1]){
  k.box(s*.735,1.467,z+.37,.177,.49,.215,pearl,.053)
  k.box(s*.712,1.482,z+.492,.043,.312,.041,warm)
  k.box(s*1.873,1.428,z-.143,1.273,.076,.384,carbon,.023)
  for(let i=0;i<6;i++){
   const x=s*(1.267+i*.222)
   k.cyl(x,1.598,z-.156,.097,.071,.31,[rust,brass,cream,ocean][i%4],null,12)
   k.cyl(x,1.758,z-.156,.101,.101,.036,cream,null,12)
   k.cyl(x,1.603,z-.156,.098,.087,.049,ivory,null,12)
  }
  mug(k,s*1.097,1.029,z+.386,cream)
  k.box(1.968*s,.591,z+.706,.958,.415,.077,graphite,.033)
  signed(k,1.968*s,.598,z+.748,.813,.183,s===1?'03  布丁':'01  沙拉','#ffe1ad')
  k.contact(s*1.793,1.027,z+.442,.563,.532,.5)
  k.contact(s*2.277,1.027,z+.399,.59,.552,.51)
  for(let j=0;j<3;j++)k.cyl(s*1.793,1.054+j*.039,z+.442,.208,.188,.035,cream,null,14)
  k.box(s*2.277,1.179,z+.399,.302,.304,.311,oak,.031)
  for(let j=0;j<4;j++)k.box(s*2.278,1.334+j*.032,z+.389,.272,.024,.267,linen)
 }
 // The tray emerges from inside an opaque housing, so repeated cycling is visible.
 const tray=new Kit()
 tray.box(0,0,0,1.166,.047,.67,pine,.02)
 tray.box(0,.017,.323,1.126,.025,.029,brass)
 const dishes=[]
 for(let i=0;i<3;i++){
  const food=new Kit()
  if(i===0)salad(food)
  if(i===1)soup(food,0,0,0,671,1.08)
  if(i===2)dessert(food)
  dishes.push(tray.attach(food.end(),[-.167,.034,0]))
 }
 shadow(tray,-.167,.024,0,.609,.588,.77)
 shadow(tray,.304,.024,0,.357,.329,.72)
 mug(tray,.304,.031,.001,cream)
 const meal=k.attach(tray.end(),[0,1.237,z+.735])
 const sash=new Kit()
 sash.box(0,0,0,1.282,.452,.081,pearl,.028)
 sash.box(0,0,.052,.857,.272,.063,graphite,.018)
 signed(sash,0,.014,.099,.721,.147,'快速出餐','#ffdc9b')
 const cover=k.attach(sash.end(),[0,1.418,z+.45])
 const steam=[]
 for(let i=0;i<8;i++){
  const t=stamp('steam',64,64,g=>{
   const grad=g.createRadialGradient(32,32,0,32,32,32)
   grad.addColorStop(0,'#def5ffbc');grad.addColorStop(1,'#def5ff00')
   g.fillStyle=grad;g.fillRect(0,0,64,64)
  })
  const sheet=new T.Sprite(new T.SpriteMaterial({map:t,transparent:true,depthWrite:false}))
  k.attach(sheet)
  steam.push(sheet)
 }
 let open=false,level=0,serving=1
 k.animate((t,dt)=>{
  level=damp(level,+open,2.59,dt)
  cover.scale.y=1.-.976*smooth(level,0,.49)
  cover.position.y=1.644-cover.scale.y*.226
  const slide=smooth(level,.27,.94)
  meal.position.z=z+.072+1.021*slide
  meal.visible=slide>.026
  for(let i=0;i<dishes.length;i++)dishes[i].visible=serving===i
  for(let j=0;j<steam.length;j++){
   const p=(t*.551+j*.127)%1,o=steam[j]
   o.position.set(-.162+.108*Math.sin(2.41*t+j*1.69)*p+.043*Math.sin(j*2.32),1.501+p*.783,meal.position.z+.101*Math.cos(j*1.5))
   o.material.opacity=slide*.423*(1.-p)*smooth(p,0,.21)
   o.scale.set(.143+p*.31,.396+p*.27,1)
   o.visible=slide>.62&&serving===1
  }
 })
 // The nearest section of the counter corresponds to the menu overhead.
 for(const i of [1,0,2]){
  const label=()=>open?'取走'+specials[serving][0]:'点一份'+specials[i][0]
  k.action(1.968*(i-1),z+.82,i===1?5.77:2.676,label,()=>{
   open=!open
   if(!open)return '已取餐，祝用餐愉快'
   if(serving!==i)level=0
   serving=i
   return specials[i][0]+'已送到吧台，'+(i===1?'请趁热享用':'请取餐')
  })
 }
}
function signboard(k){
 const z=-1.168
 k.box(0,3.578,z,6.641,1.552,.286,pine,.108)
 k.box(0,2.876,z+.115,6.455,.181,.371,brass,.039)
 k.box(0,2.795,z+.213,6.319,.066,.264,warm,.021)
 for(let s of [-1,1])for(let x of [1.095,3.127])k.rod([x*s,4.054,z],[x*s,4.616,z],.051,brass)
 for(let j=0;j<3;j++){
  monitor(k,(j-1)*2.102,3.613,z+.154,1.934,1.088,menu(j),[.173,0,0])
 }
}
function booth(k,x,z,d){
 k.block(x,z,3.228,2.592)
 k.at([x,0,z],yaw(d),()=>{
  for(let side of [-1,1]){
   k.box(0,.279,.884*side,3.191,.484,.696,pine,.067)
   k.box(0,.571,.847*side,3.142,.196,.782,ochre,.083)
   k.box(0,.851,1.17*side,3.218,1.073,.215,ochre,.094)
   k.box(0,.768,1.281*side,2.991,.107,.055,cream,.019)
   for(let j=-3;j<=3;j++)k.box(.422*j,1.009,1.058*side,.409,.656,.175,wine,.071,[.092*side,0,0])
  }
  for(let j of [-1,1]){
   k.cyl(j*.891,.457,0,.088,.131,.886,silver)
   k.cyl(j*.891,.071,0,.18,.242,.117,graphite)
  }
  k.box(0,.916,0,3.127,.116,1.047,brass,.046)
  k.box(0,.998,0,3.101,.065,1.021,cream,.028)
  potted(k,0,1.039,0,.593,123,oak,11)
  mug(k,-.567,1.034,.233,ocean)
  mug(k,.712,1.034,-.18,ochre)
  k.contact(-1.079,1.033,.037,.569,.556,.67)
  soup(k,-1.079,1.034,.037,231,.759)
  for(let j=0;j<3;j++)k.box(1.171,1.057+j*.036,.019,.414,.033,.342,linen,.014)
  pendant(k,0,2.98,0,.458,brass)
 })
}
function kitchen(k,z){
 k.block(0,z,5.976,1.42)
 k.at([0,0,z],null,()=>{
  k.box(0,.482,0,5.813,.954,1.34,pine,.093)
  k.box(0,1.038,0,5.989,.161,1.404,cream,.042)
  for(let s of [-1,1]){
   k.box(s*2.517,1.686,0,.733,1.11,.791,silver,.046)
   k.box(s*2.517,1.71,.412,.597,.865,.074,graphite,.024)
   k.box(s*2.517,2.006,.473,.388,.079,.043,ice)
   for(let j=0;j<4;j++){
    const x=(j+.5)*.527*s
    k.cyl(x,1.189,.09,.218,.194,.117,silver)
    k.cyl(x,1.247,.09,.178,.166,.042,[0x9bbe46,0xe35127,0xe6af37,0x79c951][(j+(s===1?2:0))%4])
    k.box(x,.554,.694,.476,.678,.061,cream,.029)
    k.box(x,.799,.737,.295,.045,.029,brass)
   }
  }
 })
}
export function mess(k){
 dispenser(k);signboard(k);kitchen(k,-5.657)
 for(let s of [-1,1]){
  for(let j of [-1,1]){
   booth(k,s*5.165,j*2.667,0)
   potted(k,s*6.494,0,j*5.769,1.862,387+j,ivory)
   k.round(s*6.494,j*5.769,.422)
  }
  k.block(s*6.51,0,1.463,1.947)
  k.at([s*6.644,0,0],yaw(-s*PI/2),()=>{
   k.box(0,1.651,0,1.899,3.264,1.136,pine,.103)
   k.box(0,1.689,.586,1.638,2.981,.091,cream,.044)
   k.box(0,1.729,.638,1.367,1.296,.064,graphite,.027)
   for(let j=-1;j<=1;j++){
    k.cyl(.41*j,1.536,.714,.118,.098,.702,[orange,pearl,brass][j+1],null,12)
    k.box(.41*j,2.156,.708,.134,.056,.073,warm)
   }
   signed(k,0,2.802,.654,1.53,.216,'DRINKS','#214036')
  })
 }
 k.floorArt=g=>{
  path(g,[-2.942,-2.331,2.943,-2.331,2.943,.226,2.544,.779,-2.542,.779,-2.942,.226,-2.942,-2.331],'#ffcf7a',.039)
  for(let i=0;i<4;i++)path(g,[-.37,2.17+i*.291,0,2.051+i*.291,.37,2.17+i*.291],'#f7d598bf',.049)
 }
}
