import * as T from 'three'
import {V,Q,PI,TAU,clamp,mix,smooth,damp,random,paint,geoText,path,panel,circle,badge} from './common.js'
import {Kit,light,metal,graphite,carbon,edge,silver,porcelain,chalk,orange,ice,white,teal,amber,red,turnX,turnZ,bolt,shadow,decal,stamp,glow,glass,vent,oct} from './forge.js'
import {rooms,roomById} from './location.js'

const sides=[-1,1],floorRot=[-PI/2,0,0],warm=light(0xffdfac,1.19)
const satin=metal(0x8092a8,.55),rib=metal(0x263443,.33),bone=metal(0xa6b7c2,.3),rail=metal(0xcfdce6,.67)
function seat(k){
 const pad=metal(0x232935,.105),leather=metal(0x343c4c,.13)
 k.cyl(0,.09,.12,.49,.54,.18,graphite,null,36)
 k.cyl(0,.25,.12,.233,.31,.29,silver)
 k.hoop(0,.13,.12,.491,.014,teal,turnX)
 k.box(0,.49,.074,.96,.227,1.08,graphite,.095)
 k.box(0,.648,.107,.85,.137,.974,pad,.056)
 k.box(0,1.19,.437,.913,1.394,.233,rib,.088,[-.16,0,0])
 k.box(0,1.21,.324,.781,1.205,.233,leather,.09,[-.16,0,0])
 k.box(0,1.883,.493,.56,.327,.355,pad,.08,[-.16,0,0])
 k.box(0,1.853,.635,.548,.216,.12,edge,.034)
 k.box(0,1.812,.697,.383,.027,.011,ice,.003)
 k.at([0,1.27,.591],[-.163,0,0],()=>{
  k.poly(oct(.813,.944,.12,.13),0,.101,graphite,.021)
  k.poly(oct(.722,.875,.116),.064,.06,bone,.018)
  k.poly(oct(.588,.453,.092),.103,.04,edge,.009)
  k.poly(oct(.536,.393,.092),.124,.017,carbon,.003)
  k.plane(0,.036,.14,.238,.187,stamp('seat-logo',300,240,(g,w,h)=>{
     path(g,[150,14,23,225,150,159,277,225], '#b6d6ec',1,true)
    path(g,[150,195,96,226,204,226],'#ed803e',1,true)
  }))
  decal(k,0,-.122,.14,.379,.056,'H E L I O S','#fff')
  vent(k,0,-.315,.105,.485,.083,4)
  k.box(0,.309,.101,.352,.037,.015,graphite,.006)
  for(let j=0;j<12;j++)k.box(-.153+.028*j,.309,.108,.018,.01,.013,j<8?teal:silver)
 })
 for(const s of sides){
   k.box(.43*s,1.275,.412,.133,1.045,.367,graphite,.055,[-.16,0,0])
   k.box(.442*s,1.379,.469,.142,.448,.308,bone,.045,[-.16,0,0])
   k.box(.448*s,1.382,.562,.147,.1,.16,orange,.023,[-.16,0,0])
   k.box(.526*s,.66,.021,.133,.643,.677,rib,.049)
   k.box(.54*s,.946,-.08,.215,.172,.957,pad,.061)
   k.box(.54*s,.859,-.09,.217,.023,.837,edge,.008)
   k.rod([.538*s,.938,-.36],[.538*s,1.17,-.446],.041,carbon)
   k.box(.538*s,1.102,-.421,.093,.211,.12,pad,.033,[-.47,0,0])
   k.cyl(.536*s,1.216,-.44,.034,.038,.029,s===-1?red:amber)
   k.box(.525*s,1.128,-.366,.042,.05,.012,graphite,.005)
 }
 shadow(k,0,.038,.21,2.2,2.37)
}
function arch(k,z,r=2.891,h=4.5,c=bone,t=.17,d=.33,lit=true){
 for(const s of sides){
  const shape=[[r-.57,0],[r,.61],[r,h-.85],[r-.87,h],[0,h]]
  for(let j=0;j<shape.length-1;j++){
   const [x,y]=shape[j],[x1,y1]=shape[j+1],dx=x1-x,dy=y1-y,len=Math.hypot(dx,dy)
   k.at([s*(x+x1)/2,(y+y1)/2,z],[0,0,Math.atan2(-s*dx,dy)],()=>{
     k.box(0,0,0,t,len+.08,d,c,.016)
     if(!lit)return
     k.box(0,0,0,t+.031,len-.08,d*.65,rib,.013)
     k.box(0,0,0,t+.045,len-.277,d*.21,j===1?light(0x88e7ff,.85):white,.009)
     for(const u of sides){
      k.box(0,u*(len/2-.148),0,t+.052,.068,d*.72,edge,.012)
      if(j===1)k.box(0,u*(len/2-.252),0,t+.054,.053,d*.71,orange,.007)
     }
   })
  }
 }
}
function sign(k,pos,rot,cn,en,number,accent='#99e4ff',w=3.015,h=.6){
 const t=stamp('way'+cn+en+number,1216,240,(g)=>{
   g.fillStyle='#09121c';g.fillRect(0,0,1216,240)
   panel(g,12,16,218,208,11,accent)
   geoText(g,number,121,120,124,'#0b1726','Space','center',700,3)
   geoText(g,cn,301,86,88,'#eff8ff','Space','left',600,12)
   geoText(g,en,304,178,34,accent,'Plex','left',500,7)
   for(let j=0;j<3;j++)path(g,[998+j*56,64,1042+j*56,120,998+j*56,176],j===2?accent:'#395467',13)
 })
 k.at(pos,rot,()=>{
   k.box(0,0,0,w+.123,h+.104,.095,carbon,.039)
   k.box(0,0,.038,w+.06,h+.059,.047,silver,.013)
   k.plane(0,0,.065,w,h,t)
 })
}
function floor(k,x,z,w,d,shade,lines=true){
 k.box(x,-.112,z,w,.191,d,graphite)
 const tiles=Math.ceil(d/1.6),stride=d/tiles
 for(let i=0;i<tiles;i++){
   const a=z+(i-(tiles-1)/2)*stride
   k.box(x,-.021,a,w*.49,.054,stride-.017,shade,.009)
   for(let s of sides){
    k.box(x+w*.377*s,-.022,a,w*.243,.051,stride-.018,metal(0x4a586a,.31),.012)
    if(lines){
     k.box(x+w*.279*s,.008,a,.038,.006,stride-.064,light(0x93e1f2,.71))
     k.box(x+w*.299*s,.007,a,.013,.006,stride-.086,bone)
     for(let u of [-1,1])k.box(x+w*.218*s,.008,a+u*(stride*.5-.105),.115,.004,.018,graphite)
    }
    for(let j of [-1,0,1])k.box(x+w*.438*s,.005,a+j*.11,w*.06,.006,.043,carbon)
   }
 }
}
function access(k,x,y,z,rot,title,sub,code){
 k.at([x,y,z],rot,()=>{
   for(let s of sides){
    k.box(s*2.358,2.328,0,1.66,4.67,.33,rib,.035)
    k.box(s*1.632,1.57,.143,.295,3.31,.413,porcelain,.035)
    k.box(s*1.576,1.62,.314,.156,2.966,.12,graphite,.019)
    k.box(s*1.576,1.661,.377,.038,2.723,.013,ice)
    k.box(s*2.197,2.08,.147,.623,3.754,.123,edge,.019)
    k.box(s*2.226,1.41,.265,.37,.586,.12,carbon,.027)
    k.box(s*2.226,1.42,.333,.308,.5,.032,light(0x15384a),.012)
    k.box(s*2.226,1.346,.355,.264,.031,.018,teal)
    decal(k,s*2.226,1.516,.361,.26,.18,code)
   }
   k.box(0,3.927,0,3.56,1.57,.45,rib,.038)
   k.box(0,3.193,.228,3.423,.177,.26,porcelain,.032)
   sign(k,[0,3.739,.279],null,title,sub,code)
 })
}

function pilotBay(){
 const k=new Kit()
 floor(k,0,1.23,5.76,7.6,metal(0x374453,.52))
 seat(k)
 k.box(0,3.73,2.15,5.84,.23,5.67,rib)
 k.box(0,3.56,2.151,2.96,.19,5.53,graphite,.035)
 for(const s of sides){
   k.box(s*1.35,3.39,2.14,.327,.198,5.49,edge,.052)
   k.box(s*1.35,3.28,2.14,.129,.036,5.4,white,.011)
   k.box(s*2.394,3.078,2.13,1.25,.119,5.36,bone,.017,[0,0,-s*.72])
   k.box(s*2.81,1.94,1.7,.23,2.45,6.136,rib,.041)
   k.box(s*2.67,.49,2,.48,1.01,6.39,rib,.041)
   for(let j=0;j<4;j++)k.at([s*2.55,1.57,.308+j*1.29],[0,-s*PI/2,0],()=>{
    k.poly(oct(1.228,2.44,.12),.0,.224,bone,.016)
    k.poly(oct(1.088,2.277,.12),.122,.044,edge,.008)
    if(j>1){
     k.poly(oct(.993,2.18,.13),.155,.031,rib,.008)
     vent(k,0,-.742,.179,.817,.321)
     decal(k,0,.753,.18,.633,.234,j===2?'AUX':'EVA','#a7c7d9')
     for(let side of sides)k.box(side*.373,-.01,.204,.024,1.064,.044,bone,.005)
     k.box(.257,0,.209,.076,.346,.078,orange,.02)
    }else{
     k.box(0,.143,.154,1.082,1.2,.146,carbon,.036)
     vent(k,0,-.714,.181,.727,.357,10)
     for(let i=0;i<13;i++){
      const y=.612-i*.077
      k.box(0,y,.224,.795,.032,.024,rib)
      k.box(-.391,y,.242,.023,.019,.014,i%4?teal:amber)
      const w=.255+.22*Math.cos(2.78*i)
      k.box(.455-w/2,y,.242,w,.009,.014,light(0x96ebf8,.7))
     }
    }
   })
 }
 for(const z of [1.29,4.05])arch(k,z,2.42,3.42,satin,.129,.27)
 access(k,0,0,4.929,[0,PI,0],'太空走廊','SKYBRIDGE','A0')
 return k.end()
}
function skybridge(){
 const k=new Kit()
 access(k,0,0,5.089,null,'驾驶舱','FLIGHT DECK','BR')
 for(const z of [5.7,8.24,10.78,13.32,15.86]){
   arch(k,z,2.814,4.48,bone,.198,.292)
   arch(k,z+.26,2.93,4.624,rib,.116,.131,false)
 }
 for(const s of sides){
  k.box(s*1.57,-.08,10.8,1.753,.173,11.55,graphite,.033)
  k.box(s*2.132,.036,10.8,.156,.129,11.55,silver,.017)
  k.box(s*2.22,.063,10.8,.034,.12,11.55,ice,.01)
  k.box(s*.802,.018,10.8,.072,.022,11.55,ice,.008)
  k.box(s*.929,.021,10.8,.153,.032,11.55,satin,.006)
  for(let i=0;i<9;i++){
   const z=5.68+1.27*i
   k.box(s*1.57,.017,z,1.092,.032,1.235,satin,.009)
   k.box(s*1.57,.036,z,.966,.011,1.044,rib)
   for(let j=0;j<12;j++)k.box(s*1.57,.044,z-.452+j*.082,.941,.01,.026,graphite)
   k.box(s*2.296,.637,z,.067,1.26,.103,edge,.019)
   k.box(s*2.296,.226,z,.142,.44,.131,porcelain,.018)
  }
  k.rod([s*2.251,1.181,5.1],[s*2.251,1.181,16.33],.063,rail,20)
  k.rod([s*2.251,1.113,5.1],[s*2.251,1.113,16.33],.017,teal)
  k.box(s*2.303,.665,10.8,.026,.92,11.13,light(0x061a29,.72))
  k.box(s*2.346,.915,10.8,.042,.086,11.185,tungsten())
  k.box(s*1.61,4.352,10.8,.114,.121,11.13,graphite,.03)
  k.box(s*1.61,4.283,10.8,.052,.027,11.13,white,.008)
 }
 for(let z of [5.7,8.24,10.78,13.32,15.86]){
  k.box(0,-.088,z,1.521,.197,.28,edge,.047)
  k.box(0,.003,z,1.3,.015,.066,bone,.004)
 }
 k.plane(0,.032,10.8,1.61,11.55,glass(0x549acc,.18),floorRot)
 for(const z of [8.24,13.32]){
  for(let u of [-1,0,1])for(let s of sides)
    k.beam([0,.049,z+u*.234+.11],[.29*s,.049,z+u*.234-.038],.037,.047,white)
 }
 access(k,0,0,16.43,[0,PI,0],'居住甲板','HABITAT  /  H-01 — H-09','A1')
 return k.end()
}
function tungsten(){return metal(0x334559,.63)}

function bay(index){
 const k=new Kit(),z=24+index*15,doors=[]
 floor(k,0,z,6.4,15,metal(0x687583,.47))
 k.box(0,4.693,z,6.54,.2,15,rib)
 for(const s of sides){
   k.box(1.112*s,4.58,z,1.327,.112,14.999,satin,.017)
   k.box(1.912*s,4.524,z,.197,.086,14.97,white,.019)
   k.box(s*.32,4.57,z,.174,.183,15,graphite,.032)
   k.box(s*2.627,4.187,z,1.456,.168,15,bone,.028,[0,0,-s*PI/4])
   for(let l=-2;l<=2;l++){
    k.box(s*1.229,4.476,z+l*3,.878,.161,2.588,rib,.07)
    k.box(s*1.304,4.389,z+l*3,.462,.02,2.177,light(0xa2d7f5,1.13),.007)
   }
   const r=rooms.find(b=>b.s===s&&b.z===z),rot=[0,-s*PI/2,0],accent=light(r.color,1.08)
   k.at([s*3.2,0,z],rot,()=>{
    for(let a of sides){
     k.box(a*4.527,2.325,.021,5.936,4.65,.167,rib)
     for(let j=0;j<4;j++){
      const x=a*(2.291+j*1.489)
      k.at([x,2.015,.114],null,()=>{
       k.poly(oct(1.341,3.565,.166,.228),.021,.125,satin,.024)
       k.poly(oct(1.272,3.484,.161,.192),.103,.097,bone,.019)
       k.box(0,-.984,.153,1.196,.07,.012,rib,.004)
       k.box(0,-.984,.162,1.126,.02,.012,j%2?accent:edge)
       k.box(0,-1.471,.155,.864,.239,.019,graphite,.008)
       vent(k,0,-1.471,.177,.816,.217,4)
       if(j===0){
        k.box(0,.008,.17,.88,1.116,.073,graphite,.031)
        k.box(0,.044,.211,.802,.961,.024,light(0x0d2134),.011)
        decal(k,0,.157,.227,.652,.47,r.code,r.color,null,'Space',700)
        decal(k,0,-.161,.227,.711,.162,r.name)
        for(let i=0;i<5;i++)k.box(-.249+i*.126,-.305,.233,.105,.034,.012,i>2?edge:accent)
        k.box(0,-.7,.228,.265,.349,.147,carbon,.051)
        k.box(0,-.66,.305,.143,.109,.021,teal,.01)
       }else if(j===2){
        k.box(0,.35,.155,.5,1.818,.041,rib,.017)
        k.box(0,.35,.181,.081,1.728,.012,white)
       }else{
        k.box(0,-.165,.156,1.065,1.588,.064,tungsten(),.023)
        k.box(0,-.165,.189,.966,1.487,.061,porcelain,.021)
        k.box(0,-.586,.222,.221,.094,.031,rib,.007)
        k.box(0,-.586,.247,.15,.028,.014,silver)
        decal(k,0,.287,.224,.668,.143,'H '+r.code+' – '+(j*2+(a===1?2:1)),'#485866')
       }
      })
     }
     k.box(a*4.5,.226,.148,5.86,.124,.26,graphite,.018)
     k.box(a*4.5,.247,.281,5.795,.029,.037,accent,.009)
     k.box(a*1.583,1.57,.19,.177,3.203,.195,graphite,.023)
     k.box(a*1.58,1.59,.291,.043,2.9,.021,accent)
    }
    k.box(0,3.879,.0,3.28,1.49,.243,rib)
    k.box(0,3.104,.122,3.244,.143,.255,silver,.024)
    sign(k,[0,3.545,.213],null,r.name,r.en,r.code,r.color,2.642,.536)
   })
   const leaves=[]
   for(let a of sides){
    const d=new Kit()
    d.box(0,1.565,0,1.565,3.149,.091,rib,.027)
    d.poly(oct(1.424,2.894,.275,.255).map(([x,y])=>[x,y+1.566]),.055,.067,edge,.014)
    for(const sy of [-1,1])d.box(0,1.588,sy*.071,1.323,2.684,.034,satin,.013)
    d.box(-a*.529,1.689,.096,.098,2.411,.034,graphite,.011)
    d.box(-a*.529,1.679,.116,.024,2.076,.016,accent)
    d.box(0,.847,.105,1.427,.176,.027,graphite,.007)
    d.box(0,.847,.126,1.4,.032,.027,accent)
    d.box(0,1.842,.112,.748,.32,.042,rib,.013)
    decal(d,0,1.856,.136,.581,.214,'H — '+r.code,'#bccedc')
    const obj=d.end()
    obj.rotation.y=rot[1];obj.position.set(s*3.164,0,z+a*s*.788)
    k.root.add(obj);leaves.push({obj,a})
   }
   doors.push({r,leaves,t:0})
 }
 for(let i of [-1,1])arch(k,z+i*3.185,2.997,4.354,rib,.168,.271)
 arch(k,z-7.357,2.932,4.318,bone,.243,.297)
 return {root:k.end(),doors,z}
}
function bulkhead(z,i){
 const shell=new Kit(),movable=[]
 const end=i===0||i===4,wide=end?1.53:2.476,high=end?3.108:3.256
 if(!end){
  for(const s of sides){
    shell.box((3.23+wide)*s/2,2.197,0,3.24-wide,4.59,.288,rib,.031)
    shell.box((wide+.127)*s,1.657,0,.23,3.352,.458,bone,.043)
    shell.box((wide+.109)*s,1.675,0,.062,2.971,.471,ice,.01)
  }
  shell.box(0,4,0,5.114,1.53,.345,rib,.025)
  shell.box(0,3.309,0,5.147,.135,.487,silver,.039)
  for(const side of sides){
    const area=side===-1?i:i-1
    const pair=rooms.slice(2+area*2,4+area*2)
    const order=side<0?pair:pair.reverse()
    sign(shell,[0,3.733,side*.216],[0,side<0?PI:0,0],order.map(o=>o.name).join('  ·  '),
      'H '+order.map(o=>o.code).join('    /    H '),pad2(area+1),'#9de5ff',3.432,.635)
  }
 }
 for(const s of sides){
  const leaf=new Kit()
  leaf.box(wide*.5*s,high*.5,0,wide,high,.129,graphite,.021)
  for(const face of sides){
    leaf.at([wide*.5*s,high*.5,.057*face],[0,face===-1?PI:0,0],()=>{
     leaf.poly(oct(wide-.098,high-.131,.23),.024,.057,bone,.014)
     leaf.poly(oct(wide-.259,high-.419,.246),.065,.045,satin,.011)
     leaf.box(0,-.386,.108,wide-.09,.136,.044,edge,.014)
     leaf.box(0,-.374,.132,wide-.091,.03,.017,orange)
     leaf.box(-s*face*(wide*.5-.163),0,.125,.089,2.438,.046,graphite,.013)
     leaf.box(-s*face*(wide*.5-.163),0,.157,.031,1.771,.016,teal,.006)
     leaf.box(.104*s*face,.263,.131,wide*.56,.87,.031,graphite,.013)
     decal(leaf,.104*s*face,.367,.169,wide*.47,.48,i===4?'09':'A'+(i+1),'#e2eff8',null,'Space',700)
     decal(leaf,.104*s*face,.043,.168,wide*.435,.126,'AUTO   /   LOCK','#90e4ff')
     vent(leaf,0,-1.07,.117,wide*.624,.217,5)
    })
  }
  const obj=leaf.end();movable.push({obj,s});shell.root.add(obj)
 }
 const root=shell.end();root.position.z=z
 let t=0,lastActive=false
 function update(p,dt){
   const dist=Math.abs(z-p.z),active=dist<(end?5.84:5.12)&&Math.abs(p.x)<3.5
   root.visible=dist<28.1&&Math.abs(p.x)<5.6
   if(dist<1.82)t=1
   else t=damp(t,+active,active?9.838:5.2,dt)
   if(!root.visible)t=0
   const open=smooth(t,0,1)
   for(const {obj,s} of movable){
    obj.visible=open<.9996;obj.position.x=s*wide*open;obj.scale.x=1-open
   }
   const triggered=active&&!lastActive
   lastActive=active
   return triggered
 }
 return {root,update,get open(){return t}}
}
function pad2(i){return String(i).padStart(2,'0')}

export function passage(sound){
 const root=new T.Group()
 const pilot=pilotBay(),sky=skybridge()
 root.add(pilot,sky)
 const gates=new Kit()
 access(gates,0,0,16.639,null,'驾驶舱','BRIDGE   /   SKYBRIDGE','BR')
 access(gates,0,0,76.308,[0,PI,0],'机库','HANGAR   /   H-09','09')
 root.add(gates.end())
 const partitions=Array.from({length:5},(_,i)=>bulkhead(16.5+i*15,i))
 for(const part of partitions)root.add(part.root)
 const sections=new Map()
 const close=[]
 function update(time,dt,p,room){
  close.length=0
  for(const part of partitions)if(part.update(p,dt))sound?.cue?.('hatch')
  pilot.visible=p.z<16.8
  sky.visible=p.z<34.1&&Math.abs(p.x)<5.7
  for(let i=0;i<4;i++){
    const z=24+15*i
    const visible=Math.abs(z-p.z)<15.44&&Math.abs(p.x)<4.7||Math.abs(z-p.z)<8
    const known=sections.has(i)
    if(!known&&visible){const sec=bay(i);sections.set(i,sec);root.add(sec.root)}
    const section=sections.get(i)
    if(!section)continue
    section.root.visible=visible
    if(!visible)continue
    for(const d of section.doors){
      const {s,z}=d.r
      const inner=room===d.r
      const near=Math.abs(z-p.z)<3.62&&p.x*s>.53
      const active=near||inner
      if(near&&!d.inRange)sound?.cue?.('hatch',-.42*s)
      d.inRange=near
      if(active||d.t>.004)close.push(d.r)
      d.t=inner||near&&p.x*s>2.34?1:damp(d.t,+active,active?11:4.7,dt)
      for(const {a,obj} of d.leaves)obj.position.z=z+a*s*(.788+1.518*d.t)
    }
  }
  if(p.z>70.25||partitions[4].open>.001)close.push(roomById.hangar)
 }
 return {root,update,nearby:()=>close,bounds:[]}
}

