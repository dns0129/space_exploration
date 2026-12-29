import * as T from 'three'
import {PI,TAU,random,path,circle,clamp,damp,V,fromEuler} from '../common.js'
import {light,metal,graphite,turnX,glow} from '../forge.js'
import {brass,oak,ivory,warm,yaw,signed,timber} from './suite.js'
import {foliage,potted,pendant} from './fixtures.js'

const z0=-1.8
const moss=metal(0x39562e,.034),bark=timber(0x593123,.103),green=metal(0x336747,.21)
const palette=[0x7da338,0x82a943,0x9dbf42,0x77a028,0x49752c,0x6dae39]
function branch(k,pts,r0,r1,sides=8,detail=8){
 const curve=new T.CatmullRomCurve3(pts.map(p=>p.isVector3?p:V(...p)))
 const g=new T.TubeGeometry(curve,detail,1,sides,false)
 const p=g.attributes.position,n=g.attributes.normal
 for(let i=0;i<=detail;i++){
  const t=i/detail,c=curve.getPointAt(t),r=r0*(1.-t)+r1*t
  for(let j=0;j<=sides;j++){
   const index=i*(sides+1)+j
   const b=r*(1.+.118*Math.sin(t*4.+j*6*TAU/sides)+.034*Math.cos(t*7.+j*TAU/sides))
   p.setXYZ(index,c.x+b*n.getX(index),c.y+b*n.getY(index),c.z+b*n.getZ(index))
  }
 }
 g.computeVertexNormals()
 k.add(g,bark,[0,0,0])
}
function flowers(k,canopies,rnd){
 // Five-petalled shallow cup-shaped blooms. Thousands share one draw.
 const g=new T.BufferGeometry(),v=[0,.08,0],c=[1,.38,.166],idx=[],n=15
 for(let i=0;i<n;i++){
  const a=TAU*i/n,hi=i%3!==0,r=hi?1.:.417,y=hi?.38:.03
  v.push(Math.cos(a)*r,y,Math.sin(a)*r)
  c.push(1,hi?1:.705,hi?1:.655)
  idx.push(0,i+1,(i+1)%n+1)
 }
 g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3))
 g.setIndex(idx)
 const blooms=canopies.length*42
 const flowers=new T.InstancedMesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),blooms)
 const m=new T.Matrix4(),a=new T.Color(),color=[0xff9096,0xff9fa1,0xffb1b1,0xff827e,0xfd697c,0xffd2c2]
 let i=0
 for(let p of canopies){
   const radius=.224+rnd()*.312
   for(let j=0;j<42;j++){
    const u=rnd()*TAU,w=rnd()*2-1,d=Math.sqrt(1-w*w)*radius*Math.sqrt(rnd())
    const x=p.x+d*Math.cos(u),y=Math.min(4.04,p.y+w*radius*.633+.064),z=p.z+d*Math.sin(u)
    const r=(.061+.084*rnd())*(.61+radius)
    const q=fromEuler((rnd()-.5)*PI,rnd()*TAU,(rnd()-.5)*PI)
    m.compose(V(x,y,z),q,V(r,r,r*.974))
    a.set(color[Math.floor(rnd()*color.length)]).multiplyScalar(clamp(.374+(y-1.83)*.29+.16*rnd(),.4,1.16))
    flowers.setMatrixAt(i,m);flowers.setColorAt(i,a);i++
   }
 }
 k.attach(flowers)
}
function blossom(k){
 const rnd=random(5892),canopies=[]
 const A=V(.158,.61,z0),B=V(-.339,1.029,z0+.104),C=V(.08,1.654,z0-.089),D=V(-.32,2.26,z0-.19)
 branch(k,[A,B,C,D,V(-.129,2.816,z0+.15),V(-.51,3.412,z0-.061)],.301,.091,14,22)
 for(let j=0;j<12;j++){
  const a=j/12*TAU,x=Math.cos(a),z=Math.sin(a),r=.687+rnd()*.72
  branch(k,[V(-.27,.94,z0+.073),V(x*.328,.673,z0+.328*z),V(x*.65,.514,z0+.62*z),V(r*x,.418,z0+r*z)],.106,.019,7,6)
 }
 const leaders=[
  [C,[-.818,2.014,.127],[-1.55,2.133,-.164],[-2.381,2.862,.132]],
  [C,[.806,1.983,.106],[1.504,2.471,.042],[2.491,2.703,.185]],
  [D,[-.336,2.825,.412],[-.762,3.169,1.294],[-.442,3.315,1.973]],
  [D,[.398,2.724,-.612],[.865,2.772,-1.498],[.73,3.258,-2.164]],
  [D,[-.852,2.848,-.366],[-1.288,3.052,-1.091],[-2.046,3.481,-1.412]],
  [C,[.581,2.124,.109],[1.117,2.452,.847],[1.663,2.898,1.491]],
  [D,[.094,2.987,-.238],[.619,3.22,.062],[1.377,3.629,.192]],
  [D,[-.409,3.058,-.014],[-1.186,3.461,.386],[-1.825,3.642,.881]],
 ]
 for(let [i,leader] of leaders.entries()){
  const path=leader.map((p,j)=>j===0?p:V(p[0],p[1],z0+p[2]))
  branch(k,path,i<2?.174:.124,.032,9,11)
  for(let m=0;m<5;m++){
   const f=m<2?1:2
   const start=path[f].clone().lerp(path[f+1],.24+.34*(m%3))
   const a=rnd()*TAU,dx=Math.cos(a),dz=Math.sin(a)
   const end=start.clone().add(V(dx*(.291+rnd()*.52),.173+.67*rnd(),dz*(.34+.42*rnd())))
   end.y=Math.min(end.y,3.837)
   const mid=start.clone().lerp(end,.61).add(V(.071*dx,-.1,.104*dz))
   branch(k,[start,mid,end],.054,.016,5,5)
   canopies.push(end)
   for(let n of [-1,1]){
    const bud=end.clone().add(V(-dz*.36*n,rnd()*.327-.113,dx*.43*n))
    branch(k,[mid,end,bud],.025,.007,5,3)
    canopies.push(bud)
   }
  }
 }
 flowers(k,canopies,rnd)
}
function island(k){
 k.round(0,z0,2.338,.83)
 k.cyl(0,.076,z0,2.322,2.426,.137,graphite,null,80)
 k.cyl(0,.173,z0,2.286,2.29,.056,k.led,null,80)
 k.cyl(0,.267,z0,2.281,2.332,.143,oak,null,80)
 k.cyl(0,.337,z0,2.316,2.303,.055,brass,null,80)
 k.cyl(0,.371,z0,2.096,2.147,.09,moss,null,72)
 k.hoop(0,.413,z0,2.233,.048,brass,turnX,TAU,72)
 k.contact(0,.416,z0,3.733,3.606,.57)
 const rnd=random(991)
 for(let i=0;i<54;i++){
  const a=TAU*rnd(),r=.472+rnd()*1.544,x=r*Math.cos(a),z=z0+r*Math.sin(a),w=.169+rnd()*.451
  if(r<1.79)k.contact(x,.416,z,w*1.31,w*.977,.59)
  if(i%3===0)k.oval(x,.433,z,w,.15+.12*rnd(),w*.72,[0x818270,0x846349,0xa18b71][i%5%3],null,8)
  else foliage(k,x,.404,z,.218+.319*rnd(),8780+i,7,palette)
 }
 for(let j=0;j<9;j++){
  const a=TAU*j/9
  k.at([0,0,z0],yaw(a),()=>{
   k.cyl(0,.572,2.107,.041,.051,.423,brass,null,9)
   k.oval(0,.808,2.107,.182,.169,.182,warm,null,10)
   glow(k,0,.814,2.137,.644,.64,0xffcb73,.286)
  })
 }
 k.floorArt=g=>{
  const petals=random(794)
  for(let j=0;j<197;j++){
   const a=petals()*TAU,r=2.47+1.87*petals()**2
   g.beginPath()
   g.ellipse(Math.sin(a)*r,z0+Math.cos(a)*r,.026+petals()*.035,.017+petals()*.013,petals()*PI,0,TAU)
   g.fillStyle=j%2?'#ffa69fe6':'#ffc5c3e8';g.fill()
  }
  for(let m=0;m<3;m++)circle(g,0,z0,2.518+m*.112,m===1?'#cab579ad':'#352717',.029)
  for(let s of [-1,1])path(g,[s*3.416,-6.5,s*3.416,4.859,s*1.37,6.449],'#dda6749a',.069)
 }
}
function nursery(k,s){
 k.at([s*6.415,0,0],yaw(-s*PI/2),()=>{
  for(let j of [-1,1]){
   const x=j*2.984
   k.at([x,0,0],null,()=>{
    k.box(0,.321,0,5.36,.57,1.472,green,.089)
    k.box(0,.619,0,5.454,.123,1.511,ivory,.047)
    k.box(0,1.962,-.511,5.197,3.231,.247,green,.048)
    k.box(0,3.589,.037,5.276,.152,1.259,brass,.037)
    for(let a of [-1,1]){
     k.rod([a*2.529,.57,.568],[a*2.529,3.536,.568],.041,brass)
     k.rod([a*2.473,.59,-.163],[a*2.473,3.586,-.163],.106,green)
    }
    for(let row=0;row<2;row++){
     const y=.709+1.428*row
     k.box(0,y+.181,.168,5.081,.326,1.103,ivory,.066)
     k.box(0,y+.346,.184,4.897,.073,.944,0x302419)
     k.box(0,y+1.233,.142,5.213,.132,1.09,green,.033)
     k.box(0,y+1.149,.264,4.792,.061,.251,row?light(0xffb1ec,1.2):k.led)
     k.box(0,y+1.169,.683,4.93,.037,.056,warm)
     for(let n=0;n<7;n++){
      const x=(n-3)*.676
      foliage(k,x,y+.357,.11,.562+.12*Math.sin(n),1592+n*45+j+row*948,9,row?palette:undefined)
      if(row===0&&n%2===1){
       for(let t of [-1,0,1])k.oval(x+.127*t,y+.569+.052*t,.375,.159,.18,.16,t===0?0xe64624:0xd99328,null,8)
      }
     }
     k.box(0,y+.184,.731,1.689,.184,.059,green,.012)
     signed(k,0,y+.184,.777,1.541,.126,row?'BASIL    /    21 °C':'TOMATO    /    22 °C','#e3f9b2')
    }
   })
  }
 })
 k.block(s*6.407,0,1.587,11.736)
 for(let j of [-1,1]){
  potted(k,s*4.536,0,4.643*j,3.153,856+s+3*j,ivory,22)
  k.round(s*4.536,4.643*j,.639)
  pendant(k,s*4.717,3.076,2.636*j,.43,brass)
 }
}
const rainV=`
 attribute float seed;
 uniform float time,water,phase;
 varying float alpha;
 void main(){
  vec3 q=position;
  float t=fract(seed+time*(water>.5?.51+seed*.18:.063+seed*.066));
  q.y-=t*3.7;
  q.x+=sin(4.13*t+seed*34.+time*.62)*mix(.381,.17,water);
  q.z+=cos(7.31*t+seed*6.1)*mix(.43,.13,water);
  vec4 mv=modelViewMatrix*vec4(q,1.);
  gl_Position=projectionMatrix*mv;
  gl_PointSize=clamp((water>.5?8.:24.)*(.76+seed)/max(.11,-mv.z),1.,27.);
  alpha=sin(3.14159*t)*phase;
 }
`
const rainF=`
 uniform float time,water;
 varying float alpha;
 void main(){
  vec2 uv=gl_PointCoord-.5;
  uv.x*=mix(1.47,3.82,water);
  float amt=1.-smoothstep(.26,.484,length(uv));
  gl_FragColor=vec4(mix(vec3(1.,.45,.53),vec3(.62,1.,.946),water),amt*alpha*.91);
  #include <colorspace_fragment>
 }
`
function shower(k){
 const rnd=random(1138)
 const make=isWater=>{
  const geo=new T.BufferGeometry(),pts=[],seed=[]
  for(let j=0;j<(isWater?1623:162);j++){
   const angle=rnd()*TAU,r=isWater?2.28+rnd()*.55:1.087+rnd()*1.919
   pts.push(Math.cos(angle)*r,4.088,z0+Math.sin(angle)*r)
   seed.push(rnd())
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setAttribute('seed',new T.Float32BufferAttribute(seed,1))
  const mat=new T.ShaderMaterial({uniforms:{time:{value:0},water:{value:+isWater},phase:{value:1}},vertexShader:rainV,fragmentShader:rainF,transparent:true,depthWrite:false,blending:isWater?T.AdditiveBlending:T.NormalBlending})
  const particles=new T.Points(geo,mat)
  particles.frustumCulled=false
  return k.attach(particles)
 }
 const petals=make(false),rain=make(true),mist=[]
 for(let i=0;i<12;i++){
  const a=i*TAU/12,x=Math.sin(a)*2.44,z=z0+Math.cos(a)*2.44
  k.cyl(x,4.26,z,.11,.047,.294,brass,null,9)
  const sprite=glow(k,x,1.696,z,1.93,3.913,0x92ffe1,.21)
  mist.push(sprite)
 }
 let active=false,amount=0
 k.animate((t,dt)=>{
  amount=damp(amount,+active,2.044,dt)
  rain.visible=amount>.005
  rain.material.uniforms.time.value=t;rain.material.uniforms.phase.value=amount
  petals.material.uniforms.time.value=t
  mist.forEach((m,i)=>{
   m.visible=rain.visible;m.material.opacity=amount*(.22+.063*Math.sin(i+t))
  })
  k.lights.accentLevel.value=.589+amount*.433
 })
 k.action(0,z0+.782,6.83,()=>active?'暂停自动灌溉':'启动环形雨幕',()=>{
  active=!active
  return active?'灌溉系统启动，冷凝水回流温室':'雨幕已停止，转入水分回收'
 })
}
export function garden(k){
 island(k);blossom(k);shower(k)
 for(let s of [-1,1])nursery(k,s)
}
