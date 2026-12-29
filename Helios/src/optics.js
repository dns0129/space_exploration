import * as T from 'three'
import {V,RAD,clamp} from './common.js'

// Runtime camera effects. HDR exposure is applied once, after both space and foreground.
const vertex=`
 varying vec2 v;
 void main(){
   v=position.xy*.5+.5;
   gl_Position=vec4(position.xy,0.,1.);
 }`
const downsample=`
 varying vec2 v;
 uniform vec2 pixel;
 uniform sampler2D image;
 uniform float first;
 vec3 tap(vec2 p){
   vec3 c=texture2D(image,p).rgb;
   float b=max(max(c.r,c.g),c.b);
   return min(c,vec3(3.))*mix(1.,smoothstep(.5,1.34,b),first);
 }
 void main(){
   vec3 c=tap(v)*4.;
   c+=tap(v+pixel*vec2(-1.,-1.))+tap(v+pixel*vec2(1.,-1.));
   c+=tap(v+pixel*vec2(-1.,1.))+tap(v+pixel*vec2(1.,1.));
   gl_FragColor=vec4(.125*c,1.);
 }`
const soften=`
 varying vec2 v;
 uniform vec2 d;
 uniform sampler2D image;
 void main(){
   vec3 c=texture2D(image,v).rgb*.227;
   c+=(texture2D(image,v+1.38461*d).rgb+texture2D(image,v-1.38461*d).rgb)*.3162;
   c+=(texture2D(image,v+3.23077*d).rgb+texture2D(image,v-3.23077*d).rgb)*.0703;
   gl_FragColor=vec4(c,1.);
 }`
const develop=`
 varying vec2 v;
 uniform sampler2D image,distances,softLight,wide;
 uniform vec2 pixel,aperture;
 uniform vec4 setup;
 uniform float atmosphere,bloomPower,exposure,wet,clock,sharp;
 float satur(float x){return clamp(x,0.,1.);}
 float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
 float zPos(vec2 p){return setup.x*setup.y/(setup.y-texture2D(distances,p).r*(setup.y-setup.x));}
 vec3 positionAt(vec2 p){return vec3((p*2.-1.)*aperture,-1.)*zPos(p);}
 float occlusion(vec2 uv){
   vec3 p=positionAt(uv);
   vec3 dx=dFdx(p),dy=dFdy(p);
   vec3 n=normalize(cross(dx,dy));
   if(-p.z>setup.y*.94||dot(dx,dx)+dot(dy,dy)>setup.z*setup.z*1.35)return 1.;
   float sum=0.;
   float span=min(38.,.5*setup.z/(-p.z*aperture.y*pixel.y));
   float radius=setup.z*1.35;
   vec2 turn=vec2(.7181,.6959);
   for(int i=0;i<14;i++){
     turn=mat2(-.73737,.67549,-.67549,-.73737)*turn;
     float t=(float(i)+.8)/14.;
     vec2 q=uv+turn*pixel*(1.8+span*t*t);
     vec3 offset=positionAt(q)-p;
     float len=length(offset);
     float angle=dot(n,offset)/max(len,.0001);
     sum+=max(0.,angle-.118)*(1.-smoothstep(0.,radius,len));
   }
   return 1.-min(.66,sum*.139*setup.w);
 }
 vec3 resolve(vec2 p){
    vec3 mid=texture2D(image,p).rgb;
    if(sharp<.5)return mid;
    vec3 a=texture2D(image,p+pixel*vec2(-.8,-.8)).rgb;
    vec3 b=texture2D(image,p+pixel*vec2(.8,-.8)).rgb;
    vec3 c=texture2D(image,p+pixel*vec2(-.8,.8)).rgb;
    vec3 d=texture2D(image,p+pixel*vec2(.8,.8)).rgb;
    vec2 edge=vec2(luma(c+d-a-b),luma(a+c-b-d));
    float diff=length(edge);
    if(diff<.083)return mid;
    edge*=pixel/(diff+.035);
    vec3 blend=(texture2D(image,p+edge*.59).rgb+texture2D(image,p-edge*.59).rgb)*.5;
    return mix(mid,blend,.54*smoothstep(.085,.36,diff));
 }
 void main(){
   vec2 uv=v+wet*.0026*vec2(sin(27.*v.y+clock*2.3)+sin(40.*v.x+clock*.64),cos(34.*v.x+clock*1.3));
   vec3 scene=resolve(uv);
   float ao=occlusion(uv);
   scene*=mix(ao,1.,smoothstep(.45,1.,luma(scene)));
   vec3 glow=texture2D(softLight,uv).rgb*.53+texture2D(wide,uv).rgb*.47;
   scene+=glow*bloomPower;
   scene*=exposure;
   vec3 roll=max(scene-.76,vec3(0.));
   scene=min(scene,vec3(.76))+roll/(1.+roll*3.53);
   scene=mix(vec3(luma(scene)),scene,1.046);
   scene=pow(max(scene,vec3(0.)),vec3(1.021,1.017,1.009));
   scene*=1.0-.15*smoothstep(.12,.61,dot(uv-.5,uv-.5));
   gl_FragColor=vec4(scene,1.);
   #include <colorspace_fragment>
   float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
   gl_FragColor.rgb+=grain*.005;
 }`
function fx(code,data){
 const uniforms=Object.fromEntries(Object.entries(data).map(([k,value])=>[k,{value}]))
 return new T.ShaderMaterial({vertexShader:vertex,fragmentShader:code,depthWrite:false,depthTest:false,blending:T.NoBlending,uniforms})
}
export class Optics{
 constructor(r){
   this.r=r
   const hdr=!!r.getContext().getExtension('EXT_color_buffer_float')
   const type=hdr?T.HalfFloatType:T.UnsignedByteType
   const opt={type,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,stencilBuffer:false,generateMipmaps:false}
   const z=new T.DepthTexture(1,1,T.UnsignedIntType)
   this.scene=new T.WebGLRenderTarget(1,1,{...opt,depthBuffer:true,depthTexture:z})
   this.small=new T.WebGLRenderTarget(1,1,opt)
   this.large=new T.WebGLRenderTarget(1,1,opt)
   this.blur=new T.WebGLRenderTarget(1,1,opt)
   this.camera=new T.Camera()
   this.down=fx(downsample,{image:this.scene.texture,pixel:new T.Vector2(),first:1})
   this.gauss=fx(soften,{image:this.large.texture,d:new T.Vector2()})
   this.finish=fx(develop,{image:this.scene.texture,distances:z,softLight:this.small.texture,wide:this.large.texture,
      pixel:new T.Vector2(),aperture:new T.Vector2(),setup:new T.Vector4(),bloomPower:.64,exposure:1,wet:0,clock:0,sharp:1})
   this.quad=new T.Mesh(new T.PlaneGeometry(2,2),this.finish);this.quad.frustumCulled=false
   this.supportsHDR=hdr
 }
 begin(){
   const {width:w,height:h}=this.r.domElement
   this.scene.setSize(w,h)
   this.small.setSize(Math.ceil(w/3),Math.ceil(h/3))
   this.large.setSize(Math.ceil(w/8),Math.ceil(h/8))
   this.blur.setSize(this.large.width,this.large.height)
   this.r.setRenderTarget(this.scene)
 }
 draw(mat,target){
   this.quad.material=mat;this.r.setRenderTarget(target);this.r.render(this.quad,this.camera)
 }
 end(cam,state,time){
   const {width:w,height:h}=this.scene
   const sky=state.mode==='external',room=state.mode==='walk'
   const v=this.down.uniforms
   v.image.value=this.scene.texture;v.first.value=1;v.pixel.value.set(1.05/w,1.05/h)
   this.draw(this.down,this.small)
   v.image.value=this.small.texture;v.first.value=0;v.pixel.value.set(1.41/this.small.width,1.41/this.small.height)
   this.draw(this.down,this.large)
   const g=this.gauss.uniforms
   g.d.value.set(1/this.large.width,0);g.image.value=this.large.texture
   this.draw(this.gauss,this.blur)
   g.d.value.set(0,1/this.large.height);g.image.value=this.blur.texture
   this.draw(this.gauss,this.large)
   const u=this.finish.uniforms
   const tangent=Math.tan(.5*cam.fov*RAD)/cam.zoom
   u.aperture.value.set(tangent*cam.aspect,tangent)
   u.pixel.value.set(1/w,1/h)
   u.setup.value.set(cam.near,cam.far,sky?19:room?state.room==='hangar'?1.38:.63:.159,sky?.92:room?1.24:1.19)
   u.bloomPower.value=(this.supportsHDR?1:.87)*(sky?.56:room?.43:.33)
   u.exposure.value=room?1.025:1.04
   u.clock.value=time;u.wet.value=state.swim&&!state.settings.reduced?1:0
   this.draw(this.finish,null)
 }
}

