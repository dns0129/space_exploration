import * as T from 'three'
import {PI,TAU,asset,paint,path,panel,circle,pad,format,V,damp} from '../common.js'
import {Kit,light,metal,graphite,carbon,edge,porcelain,ice,teal,amber,turnX,stamp,glow,oct} from '../forge.js'
import {brass,oak,ivory,warm,coal,flat,yaw,timber} from './suite.js'
import {navy,potted,mug,seat,monitor,txt,mfdBackground} from './fixtures.js'
import {byId,bodies} from '../flight.js'
import {hullPlan} from '../instruments.js'

const walnut=timber(0x6b4031,.207),frost=metal(0xdad9ce,.24),z0=-.811
const hologramVert=`
 varying vec2 tex;
 varying vec3 n,v;
 void main(){
   tex=uv;
   vec4 p=modelViewMatrix*vec4(position,1.);
   gl_Position=projectionMatrix*p;
   n=normalize(normalMatrix*normal); v=-p.xyz;
 }
`
const hologramFrag=`
 varying vec2 tex;
 varying vec3 n,v;
 uniform sampler2D surface;
 uniform float t,ground;
 uniform vec3 ink;
 float grid(float x,float r){
  return 1.-smoothstep(.003,.014+r,abs(fract(x)-.5));
 }
 void main(){
   vec3 N=normalize(n),V=normalize(v);
   float lambert=.35+.65*max(dot(N,normalize(vec3(.34,.8,.52))),.0);
   float fres=pow(clamp(1.-dot(V,N),0.,1.),2.72);
   vec3 src=texture2D(surface,tex).rgb;
   float h=dot(src,vec3(.437,.548,.015));
   float land=smoothstep(.046,.138,h);
   vec3 ocean=vec3(.02,.148,.314)+src*.91;
   vec3 body=ground>.5?mix(ocean,vec3(.11,.539,.714)+src*1.06,land):src*1.13+ink*.094;
   float lat=grid(tex.y*18.+.5,fwidth(tex.y*3.));
   float lon=grid(tex.x*36.+.5,fwidth(tex.x*6.));
   float pattern=max(lat,lon);
   float projection=.08*sin((gl_FragCoord.y+t*7.)*1.47);
   vec3 col=body*lambert+ink*(fres*1.37+pattern*.272+.086+projection);
   gl_FragColor=sRGBTransferEOTF(vec4(col,min(.98,.916+.068*fres)));
   #include <colorspace_fragment>
 }
`
const briefing=['earth','mars','saturn'].map(id=>byId[id])
function updateBoard(g,index,b){
 const w=1024,h=512,c='#82eaff',s='#ffd27c'
 if(index===0){
  mfdBackground(g,w,h,'EXPLORATION  /  BRIEFING',c)
  txt(g,b.name,51,148,61,'#f4fbff','left','Space',6)
  txt(g,b.en,53,226,37,c,'left','Space',8)
  path(g,[52,274,434,274],'#3a7181',2)
  for(let [i,[label,val]] of [['平均半径',format(b.r)+'  KM'],['平均日距',b.dist.toFixed(3)+'  AU'],['天体索引','SOL  /  '+pad(bodies.indexOf(b)+1)]].entries()){
   const y=322+i*61
   txt(g,label,53,y,24,'#96b2c5');txt(g,val,454,y,23,'#effaff','right','Plex')
  }
  g.save();g.translate(745,279)
  for(let i=0;i<5;i++)circle(g,0,0,89+i*27,'#3d738b',1.4)
  for(let j=0;j<12;j++){
   const a=j*PI/12
   g.beginPath();g.ellipse(0,0,Math.abs(Math.cos(a))*139,139,-.32,0,TAU);g.strokeStyle=c;g.lineWidth=1.5;g.stroke()
  }
  for(let j=-5;j<=5;j++){
   g.beginPath();g.ellipse(0,j*23,Math.sqrt(139*139-j*j*23*23),12,-.036,0,TAU);g.strokeStyle='#8cecf7';g.stroke()
  }
  g.beginPath();g.ellipse(0,0,232,72,-.383,0,TAU);g.strokeStyle=s;g.lineWidth=4;g.stroke()
  circle(g,212,-87,9,s,1,0,TAU,true)
  g.restore()
 }else{
  mfdBackground(g,w,h,'MISSION  /  HELIOS',c)
  for(let i=0;i<6;i++)circle(g,272,279,81+23*i,'#315369',2)
  hullPlan(g,272,278,1.134)
  txt(g,'任务简报',505,134,47,'#fff')
  txt(g,'HLS  –  07',507,204,34,c)
  for(let i=0;i<4;i++){
   const y=282+51*i
   txt(g,['观测目标','近轨成像','光谱测量','引力分析'][i],508,y,23,'#f1fbff')
   if(!i)txt(g,b.en,965,y,26,s,'right')
   else for(let n=0;n<20;n++)panel(g,692+n*14,y-7,10,17,1,n/(19)<(.81+.19*Math.sin(i+b.r))?c:'#20374e')
  }
 }
}
function chamber(k,panels){
 for(let s of [-1,1]){
  const map=paint(1024,512,(g,w,h)=>updateBoard(g,s>0?1:0,briefing[0]))
  panels.push(map)
  k.at([7.06*s,0,z0],yaw(-s*PI/2),()=>{
   k.box(0,2.352,.198,5.657,3.279,.382,walnut,.087)
   k.box(0,2.352,.395,5.335,2.992,.063,brass,.026)
   monitor(k,0,2.357,.485,5.026,2.513,map)
   k.box(0,.544,.318,5.983,.65,.842,ivory,.063)
   k.box(0,.848,.394,6.112,.126,.817,walnut,.052)
   k.box(0,.757,.782,5.87,.042,.024,warm)
   for(let j of [-1,1]){
    k.box(j*3.679,2.181,.122,1.499,4.337,.351,walnut,.051)
    for(let n=0;n<8;n++)k.box(j*(3.082+n*.166),2.182,.33,.082,4.201,.124,oak)
    k.box(j*2.942,2.182,.368,.034,3.921,.102,ice)
    k.box(j*4.477,2.182,.368,.034,3.921,.102,warm)
   }
  })
  k.block(6.756*s,z0,1.213,9.281)
  for(let z of [4.765,-5.573]){
   potted(k,s*4.87,0,z,2.413,104+s+z,porcelain,22)
   k.round(s*4.87,z,.637)
  }
 }
}
function conferenceTable(k){
 const tablet=stamp('tablet',384,224,(g,w,h)=>{
  mfdBackground(g,w,h,'NAV')
  for(let n=0;n<6;n++)circle(g,92,137,n*11+13,n===3?'#8ddff1':'#355365',1.8)
  for(let i=0;i<4;i++)panel(g,172,83+i*33,167-i*15,13,1,i===1?'#f8ca74':'#72c8e6')
 })
 k.block(0,z0,3.387,7.023,.497)
 k.at([0,0,z0],flat,()=>{
  const slab=(w,d,y,h,c,r=.024)=>k.poly(oct(w,d,.571),y,h,c,r)
  slab(3.204,6.89,.078,.146,graphite,.031)
  slab(3.109,6.808,.167,.062,ice,.018)
  slab(3.058,6.717,.229,.121,frost)
  slab(3.208,6.907,.913,.111,brass)
  slab(3.331,6.982,1.013,.108,walnut)
  slab(3.153,6.798,1.072,.031,ivory,.013)
  slab(2.052,5.933,1.092,.027,brass,.011)
  slab(1.946,5.808,1.118,.034,graphite,.012)
 })
 for(let z of [-2.188,0,2.188]){
  k.box(0,.563,z+z0,2.504,.692,.807,coal,.178)
  for(let s of [-1,1])k.box(1.241*s,.563,z+z0,.05,.386,.517,brass,.023)
 }
 for(let s of [-1,1]){
  for(let i=0;i<6;i++){
   const z=z0+(i-2.5)*1.054
   const dx=i===0||i===5?2.079:2.292
   const theta=-s*PI/2+(i===0?s*.261:i===5?-s*.261:0)
   seat(k,s*dx,z,theta,navy,ivory)
   k.block(s*dx,z,.747,.771)
   k.at([s*(dx-.927),1.102,z],yaw(theta+PI),()=>{
    k.box(0,.018,0,.397,.039,.253,graphite,.015)
    k.plane(0,.041,0,.362,.208,tablet,flat,{transparent:false,depthWrite:true})
    if(i%2)mug(k,.334,.015,-.141,ivory)
    else k.box(.289,.027,-.029,.041,.032,.213,brass,.013)
   })
  }
 }
 k.cyl(0,1.175,z0,.737,.779,.104,coal,null,56)
 k.cyl(0,1.226,z0,.648,.652,.018,ice,null,56)
 k.cyl(0,1.244,z0,.609,.611,.035,navy,null,56)
 for(let r of [.307,.527])k.hoop(0,1.276,z0,r,.014,teal,turnX,TAU,44)
 for(let d of [-1,1]){
  k.box(0,1.151,z0+2.258,1.384,.039,.521,carbon,.018)
  for(let n=-3;n<=3;n++){
   k.box(n*.181,1.178,z0+2.258,.15,.019,.294,n===0?amber:n%2===0?teal:edge)
  }
 }
 k.floorArt=g=>{
  panel(g,-3.16,z0-4.463,6.32,8.926,.76,'#263744')
  panel(g,-3.008,z0-4.307,6.016,8.614,.68,'#ae9162',true,.035)
  panel(g,-2.903,z0-4.202,5.806,8.404,.61,'#ae9162',true,.016)
 }
}
function atlas(k,panels){
 // Keep one reduced image per briefing, so rapid selection never displays
 // the previously selected body with the new body's palette or briefing.
 const charts=[]
 function chart(id){
  if(charts[id])return charts[id]
  const img=new Image()
  const tile=paint(1024,512,(g,w,h)=>{
   g.fillStyle=['#014172','#a54529','#c49c6e'][id]
   g.fillRect(0,0,w,h)
  },true)
  tile.wrapS=T.RepeatWrapping
  img.onload=()=>{
   tile.image.getContext('2d').drawImage(img,0,0,1024,512)
   tile.needsUpdate=true
  }
  img.src=asset(briefing[id].file)
  charts[id]=tile
  return tile
 }
 let seq=0
 const mat=new T.ShaderMaterial({vertexShader:hologramVert,fragmentShader:hologramFrag,uniforms:{t:{value:0},ground:{value:1},surface:{value:chart(0)},ink:{value:V(.22,.839,1.)}},transparent:true,depthWrite:false})
 const group=new T.Group()
 k.attach(group,[0,2.566,z0])
 const model=new T.Mesh(new T.SphereGeometry(1.102,80,48),mat)
 model.rotation.z=-.229;model.renderOrder=2
 group.add(model)
 const path=new Kit()
 path.hoop(0,0,0,1.466,.009,light(0x51cada),[1.276,.035,.366],TAU,86,4)
 path.hoop(0,0,0,1.373,.006,light(0x96f4fc),[1.857,.729,0],TAU,86,4)
 path.oval(1.464,0,0,.089,.089,.089,amber)
 const orbit=path.end()
 group.add(orbit)
 const rings=new Kit()
 for(let i=0;i<13;i++){
  if(i===8)continue
  rings.hoop(0,0,0,1.332+i*.082,.026,i%5?warm:brass,[1.323,.812,0],TAU,84,5)
 }
 const disk=rings.end();group.add(disk);disk.visible=false
 const beamMat=new T.MeshBasicMaterial({color:0x3dcafc,transparent:true,opacity:.131,blending:T.AdditiveBlending,side:T.DoubleSide,depthWrite:false})
 const beam=new T.Mesh(new T.CylinderGeometry(.964,.27,.884,42,1,true),beamMat)
 k.attach(beam,[0,1.686,z0])
 glow(k,0,1.327,z0+.233,2.23,.53,0x5cdbff,.39)
 glow(k,0,2.54,z0,3.862,3.85,0x40cfff,.12)
 let intro=1
 k.animate((t,dt)=>{
  intro=damp(intro,1,5.4,dt)
  mat.uniforms.t.value=t
  group.position.y=2.536+.051*Math.sin(1.262*t)
  const size=seq===2?.71:1
  group.scale.setScalar(size*(.12+.88*intro))
  model.rotation.y=1.729+.127*t
  orbit.rotation.y=-.333*t
  beamMat.opacity=.112+.031*Math.sin(4.29*t)+.159*(1.-intro)
 })
 k.action(0,.291,5.783,()=>'切换至'+briefing[(seq+1)%briefing.length].name+'简报',()=>{
  seq=(seq+1)%briefing.length
  mat.uniforms.surface.value=chart(seq);intro=0
  disk.visible=seq===2;orbit.visible=!disk.visible
  mat.uniforms.ground.value=seq===0?1:0
  mat.uniforms.ink.value.set(...[[.22,.839,1],[1.,.421,.197],[1.,.716,.526]][seq])
  for(const [i,panel] of panels.entries()){
   updateBoard(panel.image.getContext('2d'),i,briefing[seq]);panel.needsUpdate=true
  }
  return '正在投影'+briefing[seq].name+'，舱壁简报已同步'
 })
}
export function conference(k){
 const panels=[]
 chamber(k,panels)
 conferenceTable(k)
 atlas(k,panels)
}
