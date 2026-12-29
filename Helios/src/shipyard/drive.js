import * as T from 'three'
import {PI,TAU,clamp,damp,V,Q} from '../common.js'
import {Kit,graphite,carbon,edge,silver,porcelain,orange,ice,teal,amber,turnX,glow} from '../forge.js'
import {ivory,alloy,gunmetal,navy,titanium,copper,saffron,seam,cold,azure,top,bottom,both,loft,band} from './forms.js'

const plumeVertex=`
 varying vec2 v;
 varying vec3 local,eye;
 varying float power;
 void main(){
   local=position;eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
   power=1.;v=uv; vec4 p=modelMatrix*vec4(position,1.);
   gl_Position=projectionMatrix*viewMatrix*p;
 }`
// Integrate the light along the line of sight through an engine-local cylinder.
// This keeps the edges soft, including when viewed almost axially from behind.
const plasma=`
 varying vec3 local,eye;
 varying float power;
 uniform float seconds,throttle,warp,gain;
 void main(){
   bool inside=eye.y>=0.&&eye.y<=1.&&dot(eye.xz,eye.xz)<2.25;
   if(inside==gl_FrontFacing)discard;
   vec3 D=normalize(inside?eye-local:local-eye);
   float a=max(.000001,dot(D.xz,D.xz)),b=dot(local.xz,D.xz);
   float tr=(-b+sqrt(max(0.,b*b-a*(dot(local.xz,local.xz)-2.25))))/a;
   float ty=abs(step(0.,D.y)-local.y)/max(abs(D.y),.000001);
   float segment=max(0.,min(tr,ty));
   if(inside)segment=min(segment,distance(local,eye));
   vec3 accum=vec3(0.);
   for(int i=0;i<10;i++){
    vec3 q=local+D*(float(i)+.5)*segment*.1;
    float d=q.y,phase=seconds*11.2;
    float wave=.5+.5*sin(d*36.-phase);
    float jet=1.-d,shock=pow(wave,6.)*jet;
    float r=dot(q.xz,q.xz);
    float width=.235*jet+.105+.03*wave;
    float turb=.955+.033*sin(q.z*53.+phase*.7)+.025*cos(q.x*42.-phase);
    float core=exp(-3.8*r/width);
    float rim=exp(-r/width);
    vec3 c=mix(vec3(.004,.241,.965),vec3(.163,.21,1.),warp);
    c*=rim*(.78+shock*.44);
    c+=vec3(.355,.84,1.)*core*(1.+shock);
    c+=vec3(.11,.21,.52)*exp(-r/.832)*jet;
    accum+=c*jet*jet*turb*(1.-smoothstep(.6,2.21,r));
   }
   vec3 energy=power*gain*accum*segment*.119*mix(.117,1.08,throttle);
   gl_FragColor=vec4(energy,1.);
   #include <colorspace_fragment>
 }`
const controlVertex=`
 attribute vec3 origin,axis;
 attribute float bore,fire;
 uniform float seconds;
 varying vec3 local,eye;
 varying float power;
 void main(){
   local=position;
   power=fire;
   vec3 X=normalize(cross(abs(axis.y)>.99?vec3(0.,0.,1.):vec3(0.,1.,0.),axis));
   mat3 basis=mat3(X,axis,cross(X,axis));
   float length=bore*(2.+fire*17.+.46*sin(seconds*26.+origin.z));
   vec3 size=vec3(bore,length,bore);
   vec3 view=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
   eye=(view-origin)*basis/size;
   vec3 p=origin+basis*(position*size);
   gl_Position=fire<.012?vec4(2.,0.,0.,1.):projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`
const emission=`
 varying vec2 v;
 uniform float seconds,throttle,warp;
 void main(){
   vec2 q=(v-.5)*2.;
   float r=length(q),a=atan(q.y,q.x);
   float spikes=pow(abs(sin(a*23.5)),7.);
   float flare=.88+.08*cos(58.*r-seconds*14.)+.08*spikes;
   vec3 c=vec3(.023,.22,.72)*(.9+.1*cos(120.*r));
   c+=vec3(.08,.7,1.)*(1.-smoothstep(.48,.976,r))*flare;
   c+=vec3(.87,1.,1.)*(1.-smoothstep(.12+throttle*.33,.63+throttle*.28,r));
   c+=vec3(.075,.37,.63)*spikes*smoothstep(.55,.6,r);
   c+=vec3(.45,.72,.9)*(1.-smoothstep(0.,.036,abs(r-.78)));
   c=mix(c,c.bgr*vec3(.7,.65,1.)+c*.68,warp*.62);
   gl_FragColor=vec4(c,1.);
   #include <colorspace_fragment>
 }`

function plume(k,position,rotation,radius,segments=24){
 const uniforms={seconds:{value:0},throttle:{value:.2},warp:{value:0},gain:{value:1}}
 const material=new T.ShaderMaterial({
   vertexShader:plumeVertex,fragmentShader:plasma,transparent:true,depthWrite:false,
   side:T.DoubleSide,blending:T.AdditiveBlending,uniforms,forceSinglePass:true
 })
 const jet=new T.Mesh(new T.CylinderGeometry(1.5,1.5,1,segments,1,false),material)
 jet.geometry.translate(0,.5,0)
 return k.attach(jet,position,rotation,[radius,3.7*radius,radius])
}

// The shuttle has separate downward-facing and aft-facing propulsion banks.
export function thruster(k,position,radius,vertical){
 const jet=plume(k,position,vertical?[PI,0,0]:turnX,radius,14)
 jet.name=vertical?'EX-03 / lift jet':'EX-03 / aft jet'
 const u=jet.material.uniforms
 return (time,power,length)=>{
   jet.visible=power>.006
   jet.scale.y=length
   u.seconds.value=time;u.throttle.value=power;u.gain.value=power
 }
}

function engineFx(k,x,y,z,r,s){
 const jet=plume(k,[x,y,z-.395*r],turnX,r,36)
 jet.name='HELIOS / plasma'
 const u=jet.material.uniforms
 const disk=new T.Mesh(new T.CircleGeometry(1,40),new T.ShaderMaterial({vertexShader:plumeVertex,fragmentShader:emission,uniforms:u}))
 k.attach(disk,[x,y,z-.38*r],null,[r*.88,r*.88,1])
 const flare=glow(k,x,y,z+.28*r,4.6*r,4.6*r,0x449aff,.72)
 const lens=glow(k,x,y,z+.22*r,5.3*r,.31*r,0x78d8ff,.42)
 return (t,flight)=>{
  const warp=flight.warp?.fx||0
  const steer=clamp(s*(flight.omega?.y||0),-.22,.22)
  const throttle=clamp(.123+Math.max(0,flight.thrust)*.45+flight.surge*.44+warp*.93+steer,0,1)
  u.seconds.value=t;u.throttle.value=throttle;u.warp.value=warp
  jet.scale.y=(1.23+throttle*7.9+warp*3.5+.072*Math.sin(t*21+s))*r
  flare.material.opacity=.54+.27*throttle+.032*Math.sin(t*19-s)
  lens.material.opacity=.23+.51*throttle
  flare.scale.setScalar((3.45+throttle*2.07)*r)
  lens.scale.x=(5.9+throttle*4.4)*r
  flare.material.color.setRGB(.037+warp*.2,.321-warp*.074,1.)
 }
}

export function nozzle(k,x,y,z,r,side){
 k.at([x,y,z],null,()=>{
  for(const [p,r0,r1,d,m] of [
    [-1.92,1.1,1.28,1.55,gunmetal],[-1.72,1.19,1.23,.19,alloy],[-1.49,1.16,1.23,.16,carbon],
    [-1.362,1.15,1.15,.071,cold],[-1.14,1.1,1.16,.22,titanium],[-.93,1.05,1.1,.19,copper],
    [-.78,.98,1.04,.32,graphite],[-.568,1.,1.,.098,seam],[-.493,.92,1.03,.18,carbon]
  ])band(k,0,0,p,r0,d,m,r1,36)
  band(k,0,0,-.18,.849,.397,titanium,.835,40,true)
  k.hoop(0,0,-.009,.85,.044,cold,null,TAU,40)
  k.hoop(0,0,-.311,.835,.028,ice,null,TAU,40)
  for(let i=0;i<16;i++){
   k.at([0,0,0],[0,0,i*TAU/16],()=>{
    loft(k,[[-1.262,0,1.047,.185,.14],[-1.19,0,1.065,.193,.164],[-.67,0,1.012,.178,.124],[-.09,0,.939,.159,.098],[.003,0,.914,.106,.052]],i%4===0?porcelain:i%2?edge:alloy,.22)
    k.box(0,1.063,-.455,.084,.036,.43,carbon,0,[.16,0,0])
    k.box(0,1.074,-.46,.034,.025,.286,i%4===0?amber:titanium,0,[.16,0,0])
    k.box(0,.973,-.046,.087,.036,.092,i%2?seam:ice)
    if(!(i%2))k.rod([0,1.17,-1.9],[0,1.204,-1.09],.041,silver,8)
   })
  }
 },[r,r,r])
 return engineFx(k,x,y,z,r,side)
}

// All attitude-control jets share one draw call. They are mounted in opposed
// pairs at the bow and on the outer wings, plus two forward-facing brakes.
export function attitudeControl(k){
 const origins=[],axes=[],bores=[],ports=[]
 function port(origin,axis,r,reverse=false){
   origins.push(...origin);axes.push(...axis);bores.push(r)
   const p=V(...origin),n=V(...axis)
   ports.push({n,torque:n.clone().cross(p),reverse})
   if(reverse)return
   const at=d=>p.clone().addScaledVector(n,d).toArray()
   k.rod(at(-1.04),at(-.29),r*1.29,titanium,12,r*1.11)
   k.rod(at(-.32),at(-.115),r*1.16,copper,12)
   k.rod(at(-.116),at(-.056),r*1.05,graphite,12)
   k.rod(at(-.07),at(.01),r*.62,cold,12)
 }
 for(const side of both){
  port([36.814*side,.146,-50.42],[0,0,-1],1.542,true)
  port([18.91*side,.31,-78.36],[side,0,0],.817)
  port([60.39*side,1.28,66.17],[side,0,0],.971)
  for(const face of both){
   port([14.17*side,face===1?7.164:-6.419,-78.36],[0,face,0],.817)
   port([51.38*side,face===1?3.981:-4.671,58.41],[0,face,0],.971)
  }
 }
 const shell=new T.CylinderGeometry(1.5,1.5,1,14,1,false)
 shell.translate(0,.5,0)
 const geo=new T.InstancedBufferGeometry()
 geo.setAttribute('position',shell.attributes.position)
 geo.setIndex(shell.index)
 geo.instanceCount=ports.length
 const powers=new T.InstancedBufferAttribute(new Float32Array(ports.length),1)
 powers.setUsage(T.DynamicDrawUsage)
 geo.setAttribute('fire',powers)
 for(const [name,data,n] of [['axis',axes,3],['origin',origins,3],['bore',bores,1]]){
   geo.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(data),n))
 }
 geo.boundingSphere=new T.Sphere(V(),154)
 const uniforms={seconds:{value:0},throttle:{value:1},gain:{value:.675},warp:{value:0}}
 const mesh=new T.Mesh(geo,new T.ShaderMaterial({
   vertexShader:controlVertex,fragmentShader:plasma,uniforms,
   side:T.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true,blending:T.AdditiveBlending
 }))
 mesh.name='HELIOS / reaction control'
 mesh.visible=false
 k.attach(mesh)
 const previous=V(),accel=V(),q=Q()
 let last=-Infinity
 return (time,flight,dt)=>{
   const spin=flight.omega,warp=flight.warp?.fx||0
   if(flight.vel&&flight.rot&&time-last<.28&&dt>0){
     const authority=flight.trial||flight.docking?2.68:102
     accel.copy(flight.vel).sub(previous).multiplyScalar(1/(dt*authority)).applyQuaternion(q.copy(flight.rot).invert())
   }else accel.set(0,0,0)
   if(flight.vel)previous.copy(flight.vel)
   last=time
   uniforms.seconds.value=time
   let peak=0
   for(let j=0;j<ports.length;j++){
     const {n,torque,reverse}=ports[j]
     let demand
     if(reverse)demand=Math.max(-flight.thrust,accel.z*.48,(flight.braking||0)*.92)
     else{
       const angular=spin?
        spin.x*torque.x*.012+spin.y*torque.y*.011+spin.z*torque.z*.012:0
       demand=angular-accel.dot(n)
     }
     const value=damp(powers.getX(j),clamp(demand,0,1)*(1.-warp),13.,dt)
     powers.setX(j,value)
     peak=Math.max(peak,value)
   }
   mesh.visible=peak>.012
   if(mesh.visible)powers.needsUpdate=true
 }
}

export function reactor(k,y,z,r){
 const spark=new Kit('hull')
 k.at([0,y,z],null,()=>{
  for(const [rad,height,pos,m] of [[1.055,.16,0,graphite],[1,.083,.084,titanium],[.965,.032,.132,alloy],[.891,.071,.142,carbon],[.789,.035,.172,seam],[.765,.047,.191,navy],[.685,.052,.211,gunmetal],[.61,.036,.226,cold],[.57,.035,.23,carbon],[.49,.052,.26,titanium],[.42,.092,.257,graphite]]){
   k.cyl(0,pos,0,rad,rad,height,m,null,64)
  }
  for(const [rad,h,w,c] of [[.993,.123,.015,ivory],[.916,.164,.012,copper],[.788,.192,.011,ice],[.721,.221,.018,alloy],[.649,.241,.007,teal],[.443,.274,.016,saffron],[.354,.296,.014,ice]]){
   k.hoop(0,h,0,rad,w,c,turnX,TAU,72)
  }
  for(let i=0;i<40;i++){
   k.at([0,0,0],[0,i*TAU/40,0],()=>{
    k.box(0,.173,.931,.128,.062,.118,i%5?ivory:orange,.009)
    k.box(0,.207,.932,.064,.012,.063,i%5?alloy:amber)
    k.box(0,.211,.644,.066,.055,.048,i%2?edge:silver)
    k.box(0,.273,.531,.06,.068,.108,i%5?graphite:ivory)
    k.box(0,.313,.522,.043,.009,.034,i%5?cold:amber)
    k.box(0,.318,.376,.029,.024,.063,i%2?titanium:copper)
   })
  }
  k.oval(0,.26,0,.673,.184,.673,navy,null,26)
  k.hoop(0,.331,0,.183,.019,ice,turnX)
  k.hoop(0,.34,0,.092,.01,azure,turnX)
  k.oval(0,.343,0,.141,.053,.141,ice)
 },[r,r,r])
 for(let i=0;i<6;i++){
  spark.at([0,0,0],[0,i*TAU/6,0],()=>{
   spark.hoop(0,0,0,r*.836,r*.036,graphite,top,TAU/7.26,15)
   spark.hoop(0,.684,0,r*.838,r*.017,i%2?ice:cold,top,TAU/7.75,15)
   spark.hoop(0,1.03,0,r*.697,r*.013,cold,bottom,TAU/8.2,13)
  })
 }
 const rotating=k.attach(spark.end(),[0,y+r*.193,z])
 const glowFX=glow(k,0,y+r*.369,z,r*1.2,r*1.2,0x54dbff,.52)
 return (t,f,dt)=>{
   const intensity=(f.warp?.fx||0)
   rotating.rotation.y+=dt*(.41+f.surge*.45+intensity*3.21)
   glowFX.material.opacity=.52+.07*Math.cos(t*3.)+.38*intensity
   glowFX.scale.setScalar(r*(1.16+.11*Math.sin(t*3)+2.1*intensity))
 }
}
