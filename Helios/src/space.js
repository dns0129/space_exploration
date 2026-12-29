import {buildBeacons} from './shipyard/beacons.js'
import {buildRelay} from './station.js'
import * as T from 'three'
import {bodies,earth,AU} from './flight.js'
import {asset,canvas,paint,V,Q,vecX,vecY,vecZ,RAD,PI,TAU,random,clamp,mix,smooth,fromEuler} from './common.js'

const vShader=`
 varying vec2 tex;
 varying vec3 worldN,worldP;
 void main(){
   tex=uv;
   worldN=mat3(modelMatrix)*normal;
   worldP=(modelMatrix*vec4(position,1.)).xyz;
   gl_Position=projectionMatrix*viewMatrix*vec4(worldP,1.);
 }`
const header=`
 varying vec2 tex;
 varying vec3 worldN,worldP;
 uniform vec3 sun;
 uniform float time;
 float sat(float v){return clamp(v,0.,1.);}
 vec3 rgb(vec3 v){return sRGBTransferEOTF(vec4(max(vec3(0.),v),1.)).rgb;}
 float noise(vec2 p){return fract(52.982*fract(dot(p.xy,vec2(.06711,.005837))));}
`
const tail=`
 #include <colorspace_fragment>
 }`
const skyShader=header+`
 uniform sampler2D galaxy;
 uniform float solarScale;
 uniform float obscured;
 void main(){
   vec3 d=normalize(worldP);
   vec3 mw=texture2D(galaxy,tex).rgb;
   float stars=max(mw.b,mw.r);
   vec3 dust=pow(max(mw,0.0),vec3(1.18))*vec3(.7,.93,1.21);
   vec3 col=vec3(.009,.018,.038)+dust*1.28;
   col+=vec3(.014,.028,.066)*pow(max(0.,dot(d,normalize(vec3(-.43,.32,-1.)))),3.);
   col+=vec3(.095,.044,.12)*pow(max(0.,dot(d,normalize(vec3(-.6,.8,-.7)))),6.)*min(.8,stars*4.);
   float r=length(d-sun);
   float z=r/max(.008,solarScale);
   float a=atan(d.y-sun.y,d.x-sun.x);
   float spikes=pow(abs(sin(a*4.+.28)),55.)+.48*pow(abs(cos(a*10.)),155.);
   float c=.52*exp(-r*4.2)+.98*exp(-r*14.)+1.00*exp(-r*50.);
   float core=1.-smoothstep(.98,1.08,z);
   col+=vec3(1.,.81,.58)*c*clamp(solarScale*65.,.13,1.)*(1.-obscured);
   col+=vec3(1.,.92,.77)*(core*1.2+(.4+spikes*.75)*exp(-z*.33))*(1.-obscured);
   col+=vec3(.6,.81,1.)*exp(-abs(d.y-sun.y)*250.)*exp(-r*5.)*.48*(1.-obscured);
   col+=(noise(gl_FragCoord.xy)-.5)*.003;
   gl_FragColor=vec4(rgb(col),1.);
 `+tail

const earthShader=header+`
 uniform sampler2D surface,clouds,lights;
 uniform float size;
 void main(){
   vec3 n=normalize(worldN),v=-normalize(worldP),h=normalize(v+sun);
   float nl=dot(n,sun)+.207;
   float nv=max(dot(v,n),0.);
   float day=smoothstep(-.16,.16,nl);
   float diffuse=pow(sat(nl+.135),.44)*smoothstep(-.137,.028,nl);
   vec3 base=texture2D(surface,tex).rgb;
   float ocean=smoothstep(.006,.068,base.b-base.r*.88);
   vec2 cuv=tex+vec2(.0031+time*.000011,0.);
   float cloud=texture2D(clouds,cuv).r;
   vec2 offset=vec2(.001,-.00125);
   float occl=texture2D(clouds,cuv+offset).r;
   float relief=clamp((cloud-occl)*.48,-.25,.23);
   float haze=pow(1.-nv,2.15);
   vec3 sea=vec3(.027,.142,.345)+base*vec3(.28,.7,.74);
   vec3 land=pow(base,vec3(.86))*vec3(1.03,1.02,.99)+vec3(.023,.072,.111);
   vec3 ground=mix(land,sea,ocean);
   vec3 sunlight=mix(vec3(1.17,.72,.51),vec3(1.3,1.34,1.43),smoothstep(-.12,.36,nl));
   float spec=pow(sat(dot(n,h)),148.)*.69+pow(sat(dot(n,h)),27.)*.23;
   vec3 daylight=ground*(1.-occl*.49)+vec3(.99,.88,.77)*ocean*spec*1.7;
   vec3 cloudColor=vec3(.88,.939,1.)+relief;
   daylight=mix(daylight,cloudColor,smoothstep(.008,.91,cloud)*.94+cloud*.052);
   daylight*=sunlight*diffuse;
   vec3 light=texture2D(lights,tex).rgb;
   float lit=pow(max(light.r-.029,0.),.74);
   vec3 night=vec3(.008,.021,.052)+ground*vec3(.038,.063,.135)+cloud*vec3(.037,.051,.085);
   night+=vec3(1.39,.813,.305)*lit*(1.-cloud*.73)*(1.-smoothstep(-.17,.069,nl))*1.32;
   vec3 col=daylight+night*(1.-day*.8);
   float skyLight=.085+.915*smoothstep(-.42,.48,nl);
   col+=vec3(.042,.167,.36)*(1.-.6*nv)*skyLight;
   col=mix(col,vec3(.121,.489,1.)*skyLight,haze*.65);
   col+=vec3(.38,.748,1.18)*pow(1.-nv,5.)*skyLight;
   col+=vec3(.75,.93,1.)*pow(1.-nv,19.)*skyLight;
   col+=vec3(.25,.13,.08)*pow(1.-sat(abs(nl)*7.),2.)*pow(1.-nv,1.1);
   col+=(noise(gl_FragCoord.xy)-.5)*.009;
   gl_FragColor=vec4(rgb(col),1.);
 `+tail

const ringFunctions=`
 // Remove frequencies smaller than a pixel, so the ice bands do not shimmer
 // at grazing incidence. Use the same footprint on shadows cast on Saturn.
 float resolved(float rate,float span){
   return 1.-smoothstep(1.35,3.3,rate*span);
 }
 float bands(float r){
   float t=(r-1.19)/1.16;
   float span=length(vec2(dFdx(t),dFdy(t)));
   float w=max(.004,span*.62);
   float fine=.774+.048*sin(t*48.)+.033*sin(t*82.+.6)+.023*cos(t*137.)*resolved(137.,span);
   fine+=.068*sin(t*412.)*resolved(412.,span)+.065*sin(t*225.)*resolved(225.,span);
   fine+=.045*sin(t*633.)*resolved(633.,span)+.046*cos(t*1433.)*resolved(1433.,span);
   float disc=smoothstep(.02-w,.04+w,t)*(1.-smoothstep(.958-w,.958+w,t));
   float gaps=1.-.978*smoothstep(.614-w,.614+w,t)*(1.-smoothstep(.68-w,.68+w,t));
   gaps*=1.-.88*smoothstep(.88-w,.88+w,t)*(1.-smoothstep(.891-w,.891+w,t));
   gaps*=1.-.34*smoothstep(.764-w,.764+w,t)*(1.-smoothstep(.772-w,.772+w,t));
   float wt=.21+.68*smoothstep(.25,.285,t)+.12*smoothstep(.45,.49,t)-.22*smoothstep(.68,.74,t);
   return clamp(disc*fine*gaps*wt,0.,1.);
 }`
const planetShader=header+ringFunctions+`
 uniform sampler2D surface;
 uniform vec3 tint,axis;
 uniform float air,rings,gammaCurve;
 void main(){
   vec3 n=normalize(worldN),v=-normalize(worldP);
   float nl=dot(n,sun),nv=sat(dot(v,n));
   vec3 base=texture2D(surface,tex).rgb;
   float r=base.r*.52+base.g*.34+base.b*.14;
   base=mix(vec3(r),base,gammaCurve>1.3?1.4:1.19);
   base=pow(max(base,vec3(.0)),vec3(gammaCurve))*(gammaCurve>1.? .96:1.);
   float val=pow(sat(nl+.06),.49);
   vec3 color=base*(vec3(.044,.061,.096)+vec3(1.19,1.16,1.11)*val);
   if(rings>.5){
     float d=-dot(n,axis)/dot(sun,axis);
     float shade=bands(length(n+sun*d));
     if(d>0.)color*=1.-.75*shade;
   }
   float light=.12+.88*smoothstep(-.3,.5,nl);
   color+=tint*pow(1.-nv,3.8)*light*air;
   color+=pow(1.-nv,15.)*light*air*.55;
   gl_FragColor=vec4(rgb(color),1.);
 `+tail
const atmosphereShader=header+`
 uniform vec3 middle,tint;
 uniform float radius,density,earth;
 void main(){
   vec3 d=normalize(worldP);
   vec3 delta=dot(d,middle)*d-middle;
   float alt=max(0.,length(delta)/radius-1.);
   float nl=dot(normalize(delta),sun);
   float light=.073+.927*smoothstep(-.39,.47,nl);
   float a=exp(-alt*118.)+.12*exp(-alt*35.);
   vec3 col=(tint*(a*.97)+exp(-alt*290.)*vec3(.92,.91,1.))*light;
   col+=vec3(.075,.186,.58)*earth*exp(-alt*30.)*light;
   gl_FragColor=vec4(rgb(col)*density,1.);
 `+tail
const ringShader=header+ringFunctions+`
 uniform vec3 middle;
 uniform float radius;
 void main(){
   vec3 v=(worldP-middle)/radius;
   float r=length(v);
   float a=bands(r);
   float shadow=dot(v,sun)<0.?smoothstep(.94,1.01,length(cross(sun,v))):1.;
   vec3 color=mix(vec3(.56,.48,.42),vec3(1.,.897,.74),a*1.1);
   color*=.165+.835*shadow;
   gl_FragColor=vec4(rgb(color),min(1.,a*1.25));
 `+tail
function uniform(obj){return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,{value:v}]))}
function shader(fragmentShader,uniforms,opts={}){
 return new T.ShaderMaterial({fragmentShader,vertexShader:vShader,uniforms:uniform(uniforms),...opts})
}
function stars(){
 const n=11700,rnd=random(16012),geo=new T.BufferGeometry(),pos=[],col=[],size=[]
 for(let i=0;i<n;i++){
   const z=rnd()*2-1,a=rnd()*TAU,x=Math.sqrt(1-z*z),u=rnd()**8
   pos.push(12000*x*Math.cos(a),12000*x*Math.sin(a),12000*z)
   const t=rnd(),m=.18+rnd()*.4+.73*u
   col.push(m*(.69+.51*t),m*(.81+.2*t),m*(1.22-.33*t));size.push(.61+rnd()*.92+u*2.4)
 }
 for(const [name,array,stride] of [['position',pos,3],['color',col,3],['diam',size,1]])geo.setAttribute(name,new T.Float32BufferAttribute(array,stride))
 const m=new T.ShaderMaterial({vertexColors:true,depthWrite:false,transparent:true,blending:T.AdditiveBlending,
   uniforms:uniform({dpr:1}),vertexShader:`
    uniform float dpr;attribute float diam;varying vec3 c;
    void main(){c=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=diam*dpr;}`,
   fragmentShader:`varying vec3 c; void main(){float f=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(pow(c,vec3(2.)),1.-smoothstep(.05,1.,f));`+tail})
 const p=new T.Points(geo,m);p.renderOrder=-99;p.frustumCulled=false
 return p
}
export class Space {
 constructor(renderer,quality,flight,onLoad){
  this.scene=new T.Scene();this.cam=new T.PerspectiveCamera(65,1,.01,30000);this.cam.matrixAutoUpdate=true
  this.sun=V();this.flight=flight;this.skyAngle=0
  this.relay=buildRelay();this.scene.add(this.relay.root)
  this.maxQuality=renderer.capabilities.maxTextureSize>=8192?2:0
  this.quality=Math.min(this.maxQuality,quality)
  this.high=this.quality>0
  this.desired=new Map()
  const loader=new T.TextureLoader()
  this.cache={}
  this.load=(file,cb)=>{
   const hit=this.cache[file]
   if(hit){
    if(cb){
     if(hit.waiting)hit.waiting.push(cb)
     else queueMicrotask(()=>cb(hit))
    }
    return hit
   }
   const finish=()=>{
    const list=tex.waiting
    tex.waiting=null
    for(const fn of list)fn(tex)
   }
   const tex=this.cache[file]=loader.load(asset(file),finish,undefined,()=>{
    console.warn('Texture unavailable',file)
    if(file.includes('-8k')){
      const low=file.includes('clouds')||file.includes('milky')?file.replace('-8k','-4k'):file.replace('-8k','')
      loader.load(asset(low),res=>{tex.image=res.image;tex.needsUpdate=true;finish()},undefined,finish)
    }else finish()
   })
   tex.waiting=cb?[cb]:[];tex.filename=file
   tex.wrapS=T.RepeatWrapping;tex.anisotropy=2
   return tex
  }
  let loaded=0
  const ready=()=>onLoad?.(++loaded/4)
  const mw=this.load(this.high?'milky-way-8k.jpg':'milky-way-4k.jpg',ready)
  const sky=new T.Mesh(new T.SphereGeometry(14200,80,60),shader(skyShader,{galaxy:mw,sun:this.sun,solarScale:.01,obscured:0},{side:T.BackSide,depthWrite:false}))
  sky.rotation.set(.13,1.36,-.52,'ZXY')
  sky.renderOrder=-100;sky.frustumCulled=false
  this.stars=stars();this.sky=sky;this.scene.add(sky,this.stars)
  this.bodies=new Map()
  this.sphere=new T.SphereGeometry(1,this.high?176:100,this.high?112:64)
  this.small=new T.SphereGeometry(1,24,16)
  this.getPlanet(earth,ready)
  this.cam.layers.enableAll()
 }
 getPlanet(b,ready){
  if(this.bodies.has(b))return this.bodies.get(b)
  const group=new T.Group()
  const base={sun:this.sun,time:0,surface:this.load(b===earth&&this.quality===2?'earth-day-8k.jpg':b.file,ready)}
  const tint=new T.Color(b.color).convertLinearToSRGB()
  const density=b===earth?1:b.id==='mars'?.245:b.id==='mercury'||b.parent?0:.38
  const planet=new T.Mesh(this.sphere,b===earth?
    shader(earthShader,{...base,clouds:this.load(this.high?'earth-clouds-8k.jpg':'earth-clouds-4k.jpg',ready),lights:this.load(this.quality===2?'earth-night-8k.jpg':'earth-night.jpg',ready)}) :
    shader(planetShader,{...base,tint,gammaCurve:b.id==='jupiter'?1.84:b.rings?1.2:1,air:density,rings:b.rings?1:0,axis:V(0,1,0)}))
  group.add(planet)
  const aTint=b===earth?V(.12,.55,1.1):tint
  const atmo=new T.Mesh(this.sphere,shader(atmosphereShader,{sun:this.sun,radius:1,middle:group.position,tint:aTint,density,earth:+(b===earth)},{side:T.BackSide,depthWrite:false,transparent:true,blending:T.AdditiveBlending}))
  atmo.scale.setScalar(1.12);atmo.renderOrder=-30
  if(density) group.add(atmo)
  let rings
  if(b.rings){
   rings=new T.Mesh(new T.RingGeometry(1.19,2.35,256),shader(ringShader,{sun:this.sun,radius:1,middle:group.position},{side:T.DoubleSide,transparent:true,depthWrite:false}))
   rings.rotation.x=PI*.5;group.add(rings)
  }
  const part={group,planet,atmo,rings,b}
  this.scene.add(group);this.bodies.set(b,part)
  return part
 }
 setQuality(level,onUpgrade){
  const q=Math.min(level,this.maxQuality)
  if(this.quality===q)return
  this.quality=q
  if(this.high!==(q>0)){
    this.high=q>0
    this.sphere.dispose()
    this.sphere=new T.SphereGeometry(1,this.high?176:100,this.high?112:64)
  }
  const maps=this.bodies.get(earth).planet.material.uniforms
  const select=(uniform,filename)=>{
    this.desired.set(uniform,filename)
    if(uniform.value.filename===filename)return
    // Keep the currently displayed map until a new image has decoded. Even
    // rapid setting changes must not allow an older request to win the race.
    this.load(filename,tex=>{
      if(this.desired.get(uniform)!==filename){
       if(tex!==uniform.value){tex.dispose();delete this.cache[filename]}
       return
      }
      const old=uniform.value
      if(old===tex||!tex.image)return
      uniform.value=tex
      old.dispose();delete this.cache[old.filename]
      onUpgrade?.()
    })
  }
  select(this.sky.material.uniforms.galaxy,this.high?'milky-way-8k.jpg':'milky-way-4k.jpg')
  select(maps.clouds,this.high?'earth-clouds-8k.jpg':'earth-clouds-4k.jpg')
  select(maps.surface,q===2?'earth-day-8k.jpg':'earth-day.jpg')
  select(maps.lights,q===2?'earth-night-8k.jpg':'earth-night.jpg')
 }
 prepare(b){
  this.getPlanet(b);if(b.parent)this.getPlanet(b.parent)
  for(const child of bodies)if(child.parent===b)this.getPlanet(child)
 }
 render(renderer,head,projection,time){
  const cam=this.cam,f=this.flight
  cam.quaternion.copy(f.rot).multiply(head)
  cam.aspect=projection.aspect;cam.fov=projection.fov;cam.zoom=projection.zoom;cam.updateProjectionMatrix();cam.updateMatrixWorld()
  this.sun.copy(f.pos).negate().normalize()
  this.relay.move(time,f.pos)
  if(f.trial&&!this.beacons){this.beacons=buildBeacons();this.scene.add(this.beacons.root)}
  if(this.beacons){
   this.beacons.root.visible=!!f.trial
   if(f.trial)this.beacons.update(time,f.pos,f.trial.gates,f.trial.index,f.trial.progress)
  }
  const sky=this.sky.material.uniforms
  sky.solarScale.value=clamp(.0102*Math.pow(AU/Math.max(1,f.pos.length()),.61),.003,.14)
  sky.obscured.value=0
  this.stars.material.uniforms.dpr.value=clamp(renderer.domElement.height/880,.8,1.85)
  for(const b of bodies){
    const vec=b.p.clone().sub(f.pos)
    const dist=vec.length(),ang=b.r/Math.max(dist,1)
    if(ang<.00065){
     if(this.bodies.has(b))this.bodies.get(b).group.visible=false
     continue
    }
    if(vec.normalize().dot(this.sun)>0)sky.obscured.value=Math.max(sky.obscured.value,1-smooth(vec.clone().cross(this.sun).length(),ang*.99,ang+.07))
    const {group,planet,atmo,rings}=this.getPlanet(b)
    group.visible=true
    planet.geometry=atmo.geometry=ang<.02?this.small:this.sphere
    const z=1800+Math.min(7500,Math.log2(1+dist/24000)*690),size=z*Math.min(.997,ang)
    group.position.copy(vec).multiplyScalar(z);group.scale.setScalar(size)
    planet.rotation.y=(b.phase||0)+time*.00052*b.spin
    group.rotation.set(-.08,0,b.tilt*RAD,'ZXY')
    if(b!==earth){
     group.quaternion.premultiply(this.frame(b))
     planet.material.uniforms.axis.value.copy(vecY).applyQuaternion(group.quaternion)
    }
    planet.material.uniforms.time.value=time
    atmo.material.uniforms.radius.value=size
    if(rings) rings.material.uniforms.radius.value=size
  }
  renderer.render(this.scene,cam)
 }
 frame(b){
  if(!b.frame){
    b.frame=Q().setFromUnitVectors(V(.9,.54,.42).normalize(),b.p.clone().normalize().negate())
    if(b.rings)b.frame.multiply(fromEuler(.65,0,0))
  }
  return b.frame
 }
}
