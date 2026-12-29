import * as T from 'three'
import {lighting} from './forge.js'

// Only used by the software flight renderer. Store the exact display-space colors
// of a stationary view. Flight particles and instruments remain live.
const screenMask=1<<27
const vertexShader=`
 varying vec2 v;
 void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}
`
const fragmentShader=`
 uniform sampler2D image;
 varying vec2 v;
 void main(){gl_FragColor=texture2D(image,v);}
`
class Layer{
 constructor(geometry,transparent){
  this.mat=new T.ShaderMaterial({
   vertexShader,fragmentShader,uniforms:{image:{value:null}},
   transparent,depthTest:false,depthWrite:false,
   // The clear color is transparent black. Partial coverage in the snapshot
   // already includes source alpha, including the lights on the canopy.
   blending:transparent?T.CustomBlending:T.NoBlending,
   blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor
  })
  this.mesh=new T.Mesh(geometry,this.mat)
  this.mesh.frustumCulled=false
  this.pose=new Pose()
  this.valid=false
 }
 save(renderer,pose){
  const {width,height}=renderer.domElement
  if(!this.texture||this.texture.image.width!==width||this.texture.image.height!==height){
   this.texture?.dispose()
   this.texture=new T.FramebufferTexture(width,height)
   this.mat.uniforms.image.value=this.texture
  }
  renderer.copyFramebufferToTexture(this.texture)
  this.pose.copy(pose)
  this.valid=true
 }
 release(){
  this.valid=false;this.texture?.dispose();this.texture=null
  this.mat.uniforms.image.value=null
 }
 dispose(){this.release();this.mat.dispose()}
}

class Pose{
 constructor(){
  this.head=new T.Quaternion();this.eye=new T.Vector3()
  this.look=new T.Quaternion();this.sun=new T.Vector3();this.pos=new T.Vector3()
 }
 set(cam,space,time,height){
  const f=space.flight
  this.head.copy(cam.quaternion)
  this.eye.copy(cam.position)
  this.look.copy(f.rot).multiply(cam.quaternion)
  this.sun.copy(lighting.sun)
  this.pos.copy(f.pos)
  this.focal=height*cam.zoom*.5/Math.tan(cam.fov*Math.PI/360)
  this.focus=f.focus
  this.time=time
  // TextureLoader updates the version once a pending map arrives.
  this.maps=0
  for(const file in space.cache)this.maps+=1+space.cache[file].version
 }
 copy(other){
  this.head.copy(other.head);this.eye.copy(other.eye);this.look.copy(other.look)
  this.sun.copy(other.sun);this.pos.copy(other.pos)
  this.focal=other.focal;this.focus=other.focus;this.time=other.time;this.maps=other.maps
 }
}

// Approximate displacement in drawing-buffer pixels. Compare against both the
// snapshot (to bound accumulated drift) and the last frame (to avoid copying in motion).
function skyMotion(a,b,edge,altitude){
 return Math.abs(1-a.focal/b.focal)*edge+
  a.look.angleTo(b.look)*Math.max(edge,a.focal)+
  a.pos.distanceTo(b.pos)*a.focal/Math.max(1,altitude)
}
function cabinMotion(a,b,edge){
 return Math.abs(1-a.focal/b.focal)*edge+
  a.head.angleTo(b.head)*Math.max(edge,a.focal)+a.eye.distanceTo(b.eye)*a.focal
}

export class FrameCache{
 constructor(renderer,space,cabinScene,bridge){
  this.renderer=renderer;this.space=space;this.cabin=cabinScene
  this.geometry=new T.PlaneGeometry(2,2)
  this.back=new Layer(this.geometry,false);this.front=new Layer(this.geometry,true)
  this.relayView=new Layer(this.geometry,false)
  this.flatCam=new T.Camera();this.screenCam=new T.PerspectiveCamera()
  this.clearColor=new T.Color()
  this.current=new Pose();this.previous=new Pose()
  this.screens=[];this.station=[]
  const maps=bridge.screens.map(m=>m.t)
  bridge.root.traverse(o=>{if(maps.includes(o.material?.map))this.screens.push(o)})
  space.relay.root.traverse(o=>{if(o.material)this.station.push(o)})
  this.alpha=!!renderer.getContext().getContextAttributes()?.alpha
  this.invalidate()
 }
 invalidate(){
  this.front.valid=false;this.back.valid=false;this.havePrevious=false
  this.relayView.release()
 }
 dispose(){
  this.front.dispose();this.back.dispose();this.relayView.dispose();this.geometry.dispose()
 }
 captureCabin(camera){
  const r=this.renderer,alpha=r.getClearAlpha()
  r.getClearColor(this.clearColor)
  r.setClearColor(0,0);r.clear()
  // Do not leave layer changes behind when returning to the regular renderer.
  const masks=this.screens.map(o=>o.layers.mask)
  try{
   for(const s of this.screens)s.layers.mask=0
   r.render(this.cabin,camera)
   this.front.save(r,this.current)
   this.screenCam.copy(camera,false)
   this.screenCam.layers.mask=screenMask
  }finally{
   this.screens.forEach((s,i)=>{s.layers.mask=masks[i]})
   r.setClearColor(this.clearColor,alpha);r.clear()
  }
 }
 drawCabin(){
  const r=this.renderer
  r.render(this.front.mesh,this.flatCam)
  const masks=this.screens.map(o=>o.layers.mask)
  try{
   for(const s of this.screens)s.layers.mask=screenMask
   r.render(this.cabin,this.screenCam)
  }finally{
   this.screens.forEach((s,i)=>{s.layers.mask=masks[i]})
  }
 }
 captureSky(camera,time){
  const r=this.renderer,s=this.space
  const masks=this.station.map(o=>o.layers.mask)
  try{
   for(const o of this.station)o.layers.mask=0
   s.render(r,camera.quaternion,camera,time)
   this.back.save(r,this.current)
  }finally{
   this.station.forEach((o,i)=>{o.layers.mask=masks[i]})
  }
 }
 syncSky(camera,time){
  const s=this.space,c=s.cam
  // HUD projection, dust and station motion use the actual current camera.
  c.quaternion.copy(this.current.look)
  c.aspect=camera.aspect;c.fov=camera.fov;c.zoom=camera.zoom
  c.updateProjectionMatrix();c.updateMatrixWorld()
  s.sun.copy(s.flight.pos).negate().normalize()
  s.relay.move(time,s.flight.pos)
 }
 drawStation(skyHit,edge,dt){
  const r=this.renderer,s=this.space,station=s.relay.root,a=this.current,view=this.relayView
  if(!skyHit)view.valid=false
  if(!station.visible){
   if(skyHit)r.render(this.back.mesh,this.flatCam)
   if(view.texture)view.release()
   return
  }
  // The fastest rotor travels under 20 m/s at the rim. Only reuse its image
  // while stationary, for no more than a third of a pixel of projected motion.
  const range=Math.max(.01,station.position.length()-.69)
  const lifetime=Math.min(.32,range/(.06*a.focal))
  const idle=s.flight.speed<.03&&lifetime>dt*1.25&&
   (!this.havePrevious||skyMotion(a,this.previous,edge,range)<.2)
  if(idle&&view.valid&&a.time>=view.pose.time&&a.time-view.pose.time<lifetime&&
      skyMotion(a,view.pose,edge,range)<.33){
   r.render(view.mesh,this.flatCam)
   return
  }
  if(skyHit)r.render(this.back.mesh,this.flatCam)
  r.render(station,s.cam)
  if(idle)view.save(r,a)
  else view.valid=false
 }
 render(camera,time,dt,fxCallback){
  const r=this.renderer,s=this.space,f=s.flight
  const {width,height}=r.domElement
  if(width!==this.width||height!==this.height){
   this.width=width;this.height=height;this.invalidate()
  }
  const a=this.current,prev=this.previous,edge=Math.hypot(width,height)*.5
  a.set(camera,s,time,height)
  const back=this.back,front=this.front
  const altitude=f.altitude
  const skyHit=back.valid&&a.maps===back.pose.maps&&a.focus===back.pose.focus&&
   time>=back.pose.time&&time-back.pose.time<1.75&&skyMotion(a,back.pose,edge,altitude)<1.25
  const cabinHit=front.valid&&a.sun.distanceTo(front.pose.sun)<.068&&cabinMotion(a,front.pose,edge)<1.35
  const steadySky=this.havePrevious?skyMotion(a,prev,edge,altitude)<.76:
   f.speed*dt*a.focal/Math.max(1,altitude)<.76&&f.omega.length()*dt*edge<.76
  const steadyCabin=!this.havePrevious||cabinMotion(a,prev,edge)<.77&&a.sun.distanceTo(prev.sun)<.036
  const useFront=this.alpha&&(cabinHit||steadyCabin)
  if(useFront&&!cabinHit)this.captureCabin(camera)

  if(!f.trial&&(skyHit||steadySky)){
   if(skyHit)this.syncSky(camera,time)
   else this.captureSky(camera,time)
   this.drawStation(skyHit,edge,dt)
  }else s.render(r,camera.quaternion,camera,time)
  fxCallback?.()
  r.clearDepth()
  if(useFront)this.drawCabin()
  else r.render(this.cabin,camera)
  prev.copy(a);this.havePrevious=true
 }
}
