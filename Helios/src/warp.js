import * as T from 'three'
import {V,Q,PI,TAU,random,clamp,smooth} from './common.js'
const warpFrag=`
uniform float aspect,clock,fx,soft;
uniform sampler2D fog;
varying vec2 xy;
float sat(float v){return clamp(v,0.,1.);}
float h(float v){return fract(sin(v*12.3983)*4287.141);}
float cloud(vec2 v){
 vec4 n=texture2D(fog,v);
 return (n.r*1.35+n.g*.83+n.b*.31+n.a*.15)*.415;
}
float streaks(float angle,float radius,float density,float speed){
 float slice=floor(angle*density),u=fract(angle*density)-.5;
 float n=h(slice+365.),t=fract(clock*speed*(.31+.45*n)+h(slice+4.));
 float l=mix(.001,.147,n*n);
 float y=radius*(.31+n*.15)-t*t*t;
 return exp(-abs(u)*(13.+20.*n))*exp(-abs(y)*1.6/l)*(.25+n)*smoothstep(.035,.16,radius);
}
void main(){
 vec2 p=(xy-.5)*vec2(aspect,1.)*2.;
 float r=length(p)+.0001,a=atan(p.y,p.x)/6.283185+.5;
 float run=smoothstep(2.0,3.34,clock)*(1.-smoothstep(6.3,7.46,clock));
 float whorl=.018*sin(2.1*clock-1.84*r)+.006*cos(3.3*clock-3.*r);
 float z=.24/(.07+r)+clock*(.26+.39*run);
 float bend=a+whorl+r*.028;
 float distant=cloud(vec2(bend*3.,z*.38));
 float med=cloud(vec2(bend*6.+distant*.072,z*.69));
 float fine=cloud(vec2(bend*13.+med*.021,z*1.22));
 float plume=pow(sat((distant*.45+med*.38+fine*.17)*1.27),3.24);
 float spokes=streaks(a,r,611.,1.27)+streaks(a,r,273.,1.02)*1.36+streaks(a,r,114.,.74);
 float beacon=exp(-32.*r*r);
 float edge=smoothstep(.64,1.47,r);
 float waves=pow(.5+.5*cos(z*13.3+med*3.),9.)*.114*run;
 vec3 cold=mix(vec3(.038,.11,.36),vec3(.057,.88,1.35),sat(med*1.42+waves));
 vec3 col=vec3(.013,.015,.052)+vec3(.066,.078,.188)*(1.-edge);
 col+=cold*(plume*1.15+waves)*(.75+.4*run);
 col+=vec3(.211,.087,.44)*smoothstep(.32,.71,fine)*smoothstep(.2,.65,distant);
 col*=.3+.7*smoothstep(.029,.43,r);
 col+=vec3(.34,.79,1.3)*spokes*(.95+.59*run);
 col+=vec3(.11,.42,.94)*exp(-6.11*r)+vec3(.15,.72,1.2)*beacon+vec3(1.45)*exp(-34.*r);
 col+=vec3(.17,.47,.86)*exp(-abs(p.y)*160.)*exp(-r*2.)*run;
 float flash=exp(-pow(abs(clock-2.7)*3.92,2.))+exp(-pow(abs(clock-6.87)*4.05,2.));
 col+=vec3(.7,1.,1.31)*flash*.84*(1.-soft*.8);
 float alpha=sat(run+spokes*fx+fx*.73+flash);
 gl_FragColor=vec4(sRGBTransferEOTF(vec4(max(col,vec3(0.)),1.)).rgb,alpha);
 #include <colorspace_fragment>
}`
function noiseMap(){
 const N=256,rnd=random(8276),a=new Uint8Array(N*N*4)
 for(let layer=0;layer<4;layer++){
  const cells=8<<layer,v=Array.from({length:cells*cells},()=>rnd()*255)
  const sample=(x,y)=>v[(y%cells)*cells+(x%cells)]
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){
   const u=i/N*cells,x=Math.floor(u),w=j/N*cells,y=Math.floor(w),a0=smooth(u-x,0,1),a1=smooth(w-y,0,1)
   a[(j*N+i)*4+layer]=(sample(x,y)*(1-a0)+sample(x+1,y)*a0)*(1-a1)+(sample(x,y+1)*(1-a0)+sample(x+1,y+1)*a0)*a1
  }
 }
 const t=new T.DataTexture(a,N,N)
 t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true
 return t
}
const dustVert=`
 attribute float head;
 attribute float br;
 uniform vec3 drift,move;
 uniform float u;
 varying float brightness;
 void main(){
  vec3 p=mod(position-drift+20.,40.)-20.;
  float r=length(p);
  brightness=br*(.085+.91*u)*(1.-smoothstep(10.,20.,r))*smoothstep(.34,2.6,r);
  p+=move*head*(.029+.47*u)*br;
  brightness*=1.-.98*head;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }`
export class Effects{
 constructor(){
   this.space=new T.Scene()
   const rnd=random(956),pos=[],heads=[],brightness=[]
   for(let j=0;j<1487;j++){
    const p=[rnd()*40,rnd()*40,rnd()*40],b=.19+.81*rnd()
    pos.push(...p,...p);brightness.push(b,b);heads.push(0,1)
   }
   const g=new T.BufferGeometry()
   for(const [key,src,n] of [['position',pos,3],['head',heads,1],['br',brightness,1]])g.setAttribute(key,new T.Float32BufferAttribute(src,n))
   const m=new T.ShaderMaterial({vertexShader:dustVert,fragmentShader:`varying float brightness;void main(){gl_FragColor=vec4(.65,.884,1.,brightness);
    #include <colorspace_fragment>
    }`,uniforms:{drift:{value:V()},move:{value:V()},u:{value:0}},blending:T.AdditiveBlending,transparent:true,depthWrite:false})
   this.dust=new T.LineSegments(g,m);this.dust.frustumCulled=false;this.space.add(this.dust)
   this.pass=new T.Scene()
   const tunnel=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms:{fog:{value:noiseMap()},aspect:{value:1},clock:{value:0},fx:{value:0},soft:{value:0}},vertexShader:`
    varying vec2 xy;
    void main(){xy=uv;gl_Position=vec4(position.xy,0.,1.);}`,fragmentShader:warpFrag,transparent:true,depthTest:false,depthWrite:false}))
   tunnel.frustumCulled=false;this.pass.add(tunnel);this.tunnel=tunnel
 }
 render(r,cam,f,dt,reduced){
   const w=f.warp
   if(f.speed>.5&&!w){
     const u=this.dust.material.uniforms
     u.move.value.copy(f.vel).normalize().multiplyScalar(1+f.surge*4)
     u.u.value=clamp(Math.sqrt(f.speed/390),0,1)*(reduced?.42:1)
     u.drift.value.addScaledVector(f.vel.clone().normalize(),dt*Math.sqrt(f.speed)*1.19)
     r.render(this.space,cam)
   }
   if(!w||w.fx<=0)return
   const u=this.tunnel.material.uniforms
   u.aspect.value=cam.aspect;u.clock.value=w.t;u.fx.value=w.fx;u.soft.value=+reduced
   r.render(this.pass,cam)
 }
}
