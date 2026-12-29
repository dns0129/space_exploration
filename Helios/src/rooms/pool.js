import * as T from 'three'
import {PI,TAU,path,circle,random,damp,V} from '../common.js'
import {metal,graphite,carbon,edge,silver,porcelain,chalk,ice,white,teal,turnX,glow,vent} from '../forge.js'
import {signed,yaw,rotate,pearl,coal} from './suite.js'

const surfVert=`
 uniform float t,energy;
 varying vec3 p,v;
 varying float f;
 void main(){
  vec3 n=normalize(position);
  float tide=.024*sin(5.*n.z+2.*t)*cos(4.*n.x-t)*sin(n.y*7.+.87*t)
    +.012*cos(8.*n.y-1.3*t)*sin(n.z*6.-t)*sin(5.*n.x+t)
    +.006*sin(21.*n.y-2.*t)*cos(13.*n.x+1.3*t)*sin(18.*n.z);
  f=tide;
  p=position*(1.+tide*(1.+.75*energy));
  mat4 body=modelMatrix;
  #ifdef USE_INSTANCING
    body=modelMatrix*instanceMatrix;
  #endif
  vec4 world=body*vec4(p,1.);
  v=(cameraPosition-world.xyz)*mat3(body);
  gl_Position=projectionMatrix*viewMatrix*world;
 }
`
const surfFrag=`
 uniform float t,energy;
 varying vec3 p,v;
 varying float f;
 float edge(float d,float w){return 1./(1.+d*d/(w*w));}
 float caustic(vec3 p){
   mat3 m=mat3(-.28,.55,.78,.83,-.21,.5,.47,.81,-.399);
   float d=2.;
   for(int i=0;i<3;i++){
    p=m*p;
    vec3 q=fract(p)-.5;
    d=min(d,length(q));
    p*=1.53;
    p+=.5+sin(p.zxy*1.37+t*.19)*.32;
   }
   return pow(clamp((d-.24)/.42,0.,1.),3.2);
 }
 void main(){
  vec3 V=normalize(v);
  vec3 N=normalize(cross(dFdx(p),dFdy(p)));
  float phase=t*.31;
  vec3 q=normalize(p);
  vec3 ripple=.028*sin(q.yzx*23.+cos(q.xyz*18.+phase)+phase*2.)*cos(q.zxy*18.-phase);
  float side=gl_FrontFacing?1.:-1.;
  N=normalize(N*.27+q*.73*side+ripple);
  float r=1.-clamp(dot(N,V),0.,1.);
  float fr=r*r;
  vec3 R=reflect(-V,N);
  vec3 T=refract(-V,N,.754);
  vec3 h=normalize(q-T*(2.*dot(q,T)));
  vec3 ray=refract(T,-h,1.324);
  float rays=caustic(h*3.7+q*1.55+vec3(0.,phase,0.));
  float caust=caustic(q*2.9+ripple*1.24+vec3(phase*.4,0.,phase*.7));
  vec3 col=mix(vec3(.009,.158,.348),vec3(.034,.653,.918),clamp(.38+q.y*.43+fr*.84-f*4.,0.,1.));
  col+=vec3(.128,.59,.64)*(rays*.55+caust*(.61+energy*.6));
  // Distorted arcs from the luminaires around the real drop.
  float led=edge(abs(R.y)-.69,.029)*.72+edge(abs(R.y)-.78,.021)*.49;
  float lines=edge(abs(R.x)-.536,.043)*smoothstep(.18,.67,R.y)*.86;
  float sun=pow(clamp(dot(R,normalize(vec3(-.63,.56,.41))),0.,1.),130.);
  float reflection=edge(ray.y+.747,.058)*.58+edge(ray.y-.68,.084)*.38;
  col+=vec3(.62,.94,1.)*(led+sun*2.2+lines+reflection)*(.39+fr);
  col+=vec3(.047,.372,.69)*fr+vec3(.83,1.,1.)*fr*fr;
  col+=vec3(.53,.87,.96)*edge(r-.838,.061)*.55;
  float alpha=clamp(.64+fr*.51+led*.41+sun+lines,.06,.99);
  if(!gl_FrontFacing){alpha=.13+caust*.36+fr*.3;col*=.93;}
  gl_FragColor=sRGBTransferEOTF(vec4(col,alpha));
  #include <colorspace_fragment>
 }
`
const bubbleVert=`
 attribute float pr;
 uniform float phase,scale;
 varying float b;
 void main(){
   vec3 q=position;
   q.x+=sin(phase*.36+position.y*1.6+pr)*.07;
   q.z+=cos(phase*.21+position.x*1.6)*.08;
   q.y=mod(q.y+2.+phase*(.09+.063*pr),4.)-2.;
   b=1.-smoothstep(1.84,1.98,length(q));
   vec4 mv=modelViewMatrix*vec4(q,1.);
   gl_PointSize=clamp((1.1+5.1*pr)*scale/max(-mv.z,.1),1.,24.);
   gl_Position=projectionMatrix*mv;
 }
`
const bubbleFrag=`
 varying float b;
 void main(){
   vec2 q=gl_PointCoord-.5;
   float d=length(q);
   float glow=1.-smoothstep(.0,.19,length(q+vec2(.19,.23)));
   float rim=smoothstep(.27,.423,d)*(1.-smoothstep(.427,.5,d));
   gl_FragColor=vec4(.55,.92,1.,(.51*rim+glow)*b);
   #include <colorspace_fragment>
 }
`
function floatingWater(k){
 const s=k.water={x:0,y:2.32,z:-.45,r:2.04}
 let active=false,energy=0
 const mat=new T.ShaderMaterial({vertexShader:surfVert,fragmentShader:surfFrag,transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{t:{value:0},energy:{value:0}}})
 const main=new T.Mesh(new T.SphereGeometry(1,112,81),mat)
 main.renderOrder=3
 k.attach(main,[s.x,s.y,s.z],null,[s.r,s.r,s.r])
 const rnd=random(241)
 const xyz=[],sizes=[]
 for(let i=0;i<294;i++){
   xyz.push((rnd()-.5)*3.57,(rnd()-.5)*4,(rnd()-.5)*3.57);sizes.push(rnd()**2)
 }
 const geom=new T.BufferGeometry()
 geom.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 geom.setAttribute('pr',new T.Float32BufferAttribute(sizes,1))
 const bloom=new T.ShaderMaterial({vertexShader:bubbleVert,fragmentShader:bubbleFrag,uniforms:{phase:{value:0},scale:{value:4.9}},transparent:true,blending:T.AdditiveBlending,depthWrite:false})
 const bubbles=new T.Points(geom,bloom)
 bubbles.renderOrder=4
 k.attach(bubbles,[s.x,s.y,s.z])
 // Keep near droplets in front of the water film. The two transparent
 // batches use the same animated surface program as the main sphere.
 const drop=new T.SphereGeometry(1,22,14),orbits=[],matrix=new T.Matrix4()
 const groups=[2,5].map(layer=>{
   const batch=new T.InstancedMesh(drop,mat,26)
   batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
   batch.frustumCulled=false;batch.renderOrder=layer
   return k.attach(batch)
 })
 for(let j=0;j<26;j++){
   orbits.push({p:V(),phi:j*TAU/26,u:rnd()*TAU,l:.46+rnd()*.55,r:.037+.209*rnd()**1.8,present:j<11,d2:0})
 }
 const eye=V()
 k.animate((time,dt,player)=>{
   energy=damp(energy,+active,2.16,dt)
   mat.uniforms.t.value=time;mat.uniforms.energy.value=energy
   bloom.uniforms.phase.value+=dt*(1.+.7*energy)
   k.lights.causticTime.value=time
   k.lights.accentLevel.value=.72+.21*energy+.055*Math.sin(time*.66)
   main.position.y=s.y+.038*Math.sin(.82*time)
   if(player)eye.copy(player)
   else eye.set(0,1.64,5.29)
   const center=eye.distanceToSquared(main.position)
   for(const d of orbits){
    const {phi,l,u}=d
    const a=phi+time*.086*l+energy*2.04
    const y=Math.sin(u+time*.4*l)*(1.23+l*.6)
    const dist=Math.sqrt(Math.max(.05,4.22-y*y))+.32+l*.41+energy*l*1.68
    d.p.set(Math.cos(a)*dist,s.y+y,s.z+Math.sin(a)*dist*.84)
    d.d2=eye.distanceToSquared(d.p)
   }
   orbits.sort((a,b)=>b.d2-a.d2)
   groups[0].count=groups[1].count=0
   for(const d of orbits){
    if(!d.present&&energy<.05)continue
    const r=d.r*(d.present?1:energy),batch=groups[d.d2>center?0:1]
    matrix.makeScale(r,r,r).setPosition(d.p)
    batch.setMatrixAt(batch.count++,matrix)
   }
   for(const g of groups){
    g.visible=g.count>0;g.instanceMatrix.needsUpdate=true
   }
 })
 k.action(0,s.z,6.1,()=>active?'回收悬浮水滴':'释放悬浮水滴',()=>{
  active=!active
  return active?'水滴正在分离，穿过水膜即可失重游泳':'水滴已回收至主水球'
 })
}
function field(k){
 const z=k.water.z
 k.cyl(0,.022,z,2.38,2.43,.042,graphite,null,84)
 k.cyl(0,.054,z,2.25,2.29,.022,silver,null,84)
 k.cyl(0,.078,z,2.19,2.21,.029,carbon,null,84)
 for(const r of [1.19,1.79,2.12,2.34]){
  k.hoop(0,.092,z,r,.017,r===1.79?ice:teal,turnX,TAU,88)
 }
 for(let j=0;j<64;j++){
  k.at([0,0,z],yaw(j*TAU/64),()=>{
   k.box(0,.092,1.97,.041,.022,.16,j%4===0?ice:edge)
   if(j%8===0){
    k.box(0,.072,2.31,.244,.091,.25,graphite,.032)
    k.box(0,.124,2.312,.139,.026,.089,ice)
   }
  })
 }
 for(let sx of [-1,1])for(let sz of [-1,1]){
  const x=sx*3.14,w=z+sz*1.55
  k.block(x,w,.72,.72)
  k.at([x,0,w],yaw(Math.atan2(-x,z-w)),()=>{
   k.cyl(0,.135,0,.349,.48,.27,graphite,null,12)
   k.cyl(0,4.306,0,.45,.275,.471,graphite,null,12)
   k.cyl(0,2.195,0,.214,.214,3.951,coal,null,10)
   k.cyl(0,2.195,0,.17,.17,3.981,ice,null,10)
   k.box(0,2.277,.214,.153,3.907,.066,teal,.029)
   k.box(0,2.277,.249,.042,3.896,.037,white)
   for(let i of [-1,1]){
    k.box(i*.22,2.219,0,.104,3.944,.285,porcelain,.045)
    k.box(i*.296,2.219,-.054,.042,3.677,.056,teal)
   }
   for(let j of [.39,.658,3.712,3.986]){
    k.cyl(0,j,0,.308,.308,.143,silver,null,12)
    k.cyl(0,j+.013,0,.314,.314,.045,j<2?teal:white,null,12)
   }
   k.box(0,2.31,-.264,.315,2.719,.124,porcelain,.054)
   k.box(0,2.31,-.341,.183,1.993,.075,edge,.027)
   glow(k,0,2.3,.393,1.24,4.06,0x48d6ff,.43)
  })
 }
 k.floorArt=g=>{
  for(let r of [2.61,2.68,2.94])circle(g,0,z,r,'#89edffcc',r===2.68?.031:.014)
  for(let j=0;j<72;j++){
   const a=j*TAU/72,d=Math.cos(a),u=Math.sin(a),r=j%6?2.81:2.898
   path(g,[2.739*u,z+2.739*d,r*u,z+r*d],'#99f4ff',.023)
  }
 }
}
function changingRooms(k){
 const blue=metal(0x22718d,.28)
 for(let s of [-1,1]){
  k.at([s*7.194,0,0],yaw(-s*PI/2),()=>{
   for(const sign of [-1,1]){
    k.at([sign*3.83,0,0],null,()=>{
     k.box(0,1.755,.388,4.39,3.415,.876,graphite,.12)
     k.box(0,3.47,.44,4.46,.169,.955,pearl,.036)
     k.box(0,3.381,.988,4.15,.066,.068,ice)
     for(let j=0;j<5;j++){
      const x=(j-2)*.854
      k.box(x,1.782,.826,.831,3.066,.083,j%2===0?pearl:blue,.036)
      k.box(x,1.85,.876,.654,1.79,.047,graphite,.019)
      k.box(x,1.913,.913,.573,1.589,.045,blue)
      k.box(x,1.947,.947,.409,.061,.053,teal)
      k.box(x,1.693,.96,.182,.154,.053,edge,.025)
      k.box(x,1.719,.991,.092,.031,.018,white)
      vent(k,x,.612,.886,.498,.269,5)
      signed(k,x,2.219,.961,.432,.313,String(11+j+(sign===1?5:0)+(s===1?10:0)))
     }
    })
   }
   k.box(0,2.287,.157,2.856,2.61,.426,blue,.15)
   k.box(0,2.287,.382,2.711,2.408,.114,graphite,.048)
   signed(k,0,3.098,.459,2.47,.31,'0 G     /     AQUATICS','#77edff')
   k.hoop(0,2.079,.591,.665,.148,chalk)
   for(let a=0;a<4;a++)k.at([0,2.079,.591],rotate(a*PI/2+.324),()=>k.hoop(0,0,0,.665,.155,0xef5324,null,.381,12,9))
   k.box(0,.373,.625,2.89,.348,1.164,graphite,.081)
   k.box(0,.616,.675,2.938,.167,1.226,porcelain,.051)
   k.box(0,.362,1.231,2.659,.062,.049,teal)
  })
  k.block(6.67*s,0,1.586,12.1)
 }
}
export function pool(k){
 floatingWater(k);field(k);changingRooms(k)
}
