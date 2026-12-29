// Optional pilot-training course. Build the two meshes once and share them
// between the live ring, its two successors and the last acknowledgement.
import * as T from 'three'
import {forward,TAU,V,clamp} from '../common.js'
import {Kit,graphite,edge,silver,porcelain,chalk,orange,ice,amber,white} from '../forge.js'
import {both,loft,navy,copper,cold,titanium} from './forms.js'

const radius=650,count=8
function emitterGeometry(){
 const k=new Kit('hull')
 function emitter(){
   // A chamfered ceramic shell around a recessed projection yoke.
   loft(k,[[-69,0,0,27,17],[-54,0,0,43,29],[-17,0,0,46,32],[42,0,0,46,32],[62,0,0,37,26]],graphite,.41)
   loft(k,[[-55,0,12,43,17],[-35,0,14,49,23],[33,0,14,49,23],[47,0,9,46,20]],chalk,.38)
   loft(k,[[-15,0,9,48,27],[-6,0,9,50,30],[9,0,9,50,30],[15,0,9,48,27]],orange,.44)
   k.box(0,36,0,28,9,50,titanium)
   k.box(0,41,0,21,3,28,amber)
   for(const s of both){
     // Independent gimbals send a pair of tangent beams to adjacent stations.
     loft(k,[[-43,s*45,-12,9,13],[-31,s*45,-11,14,20],[24,s*45,-11,14,20],[42,s*45,-13,8,12]],silver,.35)
     k.box(s*58,-12,0,9,26,36,navy)
     k.box(s*63,-14,0,3,15,27,cold)
     k.box(s*64,-14,0,3,7,20,white)
     k.box(s*43,-29,0,20,9,47,graphite)
     k.box(s*44,-34,0,14,3,36,ice)
     k.box(s*27,-24,0,8,19,76,copper)
     for(const a of both){
      k.box(s*32,4,57*a,13,34,19,porcelain)
      k.box(s*32,5,67*a,7,21,4,amber)
      k.box(s*31,-15,62*a,9,9,13,edge)
     }
   }
   k.box(0,-29,0,42,11,92,navy)
   k.box(0,-34,0,33,6,77,cold)
   k.box(0,-37,0,24,3,56,white)
   for(let s of both){
    k.box(0,1,s*66,48,34,11,titanium)
    k.box(0,1,s*72,41,29,5,graphite)
    for(let j=-1;j<=1;j++)k.box(0,1+j*8,s*75,j===0?31:24,4.2,4,j===0?white:cold)
    for(let j of both){
     k.box(j*12,-21,s*46,21,8,14,edge)
     k.box(j*11,-26,s*47,21,5,8,amber,0,[0,j*s*.45,0])
    }
   }
 }
 for(let j=0;j<count;j++){
   k.at([0,0,0],[0,0,j*TAU/count],()=>{
    k.at([0,radius+39,0],null,emitter)
   })
 }
 return k.end().children[0].geometry
}

// Each projector draws into an annular sheet and a short, open cylinder.
// The aperture has no geometry, including when the pilot is inside the gate.
function beamGeometry(){
 const p=[],kind=[],ids=[],steps=112
 function pair(theta,r,z0,z1,outer,type){
  const u=Math.cos(theta),v=Math.sin(theta)
  p.push(u*r,v*r,z0,u*outer,v*outer,z1)
  kind.push(type,type)
 }
 for(let side=0;side<2;side++)for(let i=0;i<=steps;i++){
   const theta=TAU*i/steps,idx=p.length/3
   if(side)pair(theta,radius,-153,153,radius,1)
   else pair(theta,532,0,0,783,0)
   if(i)ids.push(idx-2,idx,idx+1,idx-2,idx+1,idx-1)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('sidewall',new T.Float32BufferAttribute(kind,1))
 g.setIndex(ids)
 return g
}

const metalVertex=`
 attribute vec4 coating;
 varying vec3 n,p,obj;
 varying vec4 paint;
 void main(){
   vec4 w=modelMatrix*vec4(position,1.);
   p=w.xyz;n=normalize(mat3(modelMatrix)*normal);
   obj=position;paint=coating;
   gl_Position=projectionMatrix*viewMatrix*w;
 }`
const metalFragment=`
 varying vec3 n,p,obj;
 varying vec4 paint;
 uniform float gain,passed,alpha;
 uniform vec3 sun;
 void main(){
   vec3 N=normalize(n),V=normalize(cameraPosition-p);
   float f=pow(clamp(1.-dot(N,V),0.,1.),3.);
   vec3 c;
   if(paint.w<0.)c=paint.rgb*min(1.37,-paint.w);
   else{
     float d=max(dot(N,sun),0.);
     vec3 day=vec3(1.03,.92,.79)*d;
     vec3 bounce=vec3(.24,.37,.56)*(.88+.36*N.y);
     vec3 reflection=vec3(.22,.64,1.)*(f+.21);
     reflection+=vec3(1.,.91,.74)*pow(max(dot(reflect(-V,N),sun),0.),34.);
     c=paint.rgb*(day+bounce)+reflection*(.16+.73*paint.w);
     c+=vec3(.19,.32,.42)*exp(-abs(length(obj.xy)-650.)*.072);
   }
   c=mix(c,vec3(.13,1.,.59)*max(.42,max(c.r,max(c.g,c.b))),passed*.86);
   c*=.41+.59*gain;
   gl_FragColor=sRGBTransferEOTF(vec4(c,alpha));
   #include <colorspace_fragment>
 }`
const beamVertex=`
 attribute float sidewall;
 varying float side;
 varying vec3 q,view;
 void main(){
   q=position;side=sidewall;
   vec4 world=modelMatrix*vec4(position,1.);
   view=(cameraPosition-world.xyz)*mat3(modelMatrix);
   gl_Position=projectionMatrix*viewMatrix*world;
 }`
const beamFragment=`
 varying float side;
 varying vec3 q,view;
 uniform float gain,passed,alpha,time,elapsed;
 float sat(float x){return clamp(x,0.,1.);}
 float lobe(float x,float scale){return 1./(1.+x*x/(scale*scale));}
 float line(float d,float w,float pixel){
   return 1.-smoothstep(w,w+pixel,abs(d));
 }
 void main(){
   const float pitch=510.508806;
   vec3 V=normalize(view);
   float radius=length(q.xy);
   float angle=atan(q.y,q.x)*1.27323954;
   float u=fract(angle);
   float x=(u-.5)*pitch;
   float ax=abs(x),edge=.5*pitch-ax;
   vec3 cyan=mix(vec3(.115,.795,1.),vec3(.18,1.,.49),passed);
   vec3 gold=mix(vec3(1.,.606,.184),vec3(.648,1.,.75),passed);
   vec3 core=mix(vec3(.58,.968,1.),vec3(.65,1.,.78),passed);
   float pulse=passed*exp(-3.8*elapsed);
   float sweep=fract(time*.44);
   float flow=lobe(edge-63.-sweep*174.,17.)*(1.-smoothstep(.81,1.,sweep));
   float y=mix(radius-650.,q.z,side);
   float pixel=clamp(fwidth(y)*.83,.71,58.);
   float distant=smoothstep(9.,42.,pixel);
   float ink=0.;
   vec3 color=vec3(0.);
   if(side<.5){
     // Two broken guide arcs. Heading chevrons point towards the empty centre.
     float gap=smoothstep(56.,70.,edge);
     float band=1.-smoothstep(134.,151.,ax);
     float ticks=1.-smoothstep(3.,6.,abs(mod(x+13.,26.)-13.));
     float rim=line(y,3.71+1.5*flow,pixel);
     color+=core*rim*(.77+.23*flow)*gap;
     color+=cyan*(.42*lobe(y,14.)+.14*lobe(y,35.))*gap;
     color+=gold*line(y-31.,2.4,pixel)*smoothstep(45.,57.,ax)*band;
     color+=cyan*line(y-20.,1.,pixel)*ticks*band*.63;
     color+=cyan*lobe(y-27.,13.)*band*.123;
     float pointer=abs(y+63.-ax*.64);
     float alphaArrow=1.-smoothstep(35.,43.,ax);
     color+=gold*(line(pointer,4.13,pixel)+.57*line(y+42.-ax*.64,3.,pixel))*alphaArrow;
     color+=gold*lobe(pointer,14.)*alphaArrow*.28;
     color+=cyan*lobe(length(vec2(edge,y-19.)),31.)*.52;
     color+=cyan*lobe(y-(109.*elapsed-44.),13.)*pulse;
     // Simplify narrow projected bands before they become sub-pixel.
     float track=line(y,3.7+pixel*.37,pixel*.84);
     vec3 guides=mix(cyan,core,.69)*track*(.89+.11*flow);
     guides+=gold*line(y-57.,4.,pixel*.73)*band*.47;
     color=mix(color,guides*gap,distant);
     color*=(.74+.26*abs(V.z))*(1.-smoothstep(65.,116.,abs(y)));
     // A thin absorbent edge preserves contrast over a sunlit atmosphere.
     ink=line(y,11.+pixel*.81,pixel)*gap*.81;
     ink+=line(pointer,10.,pixel)*alphaArrow*(1.-distant)*.69;
   }else{
     // Project through the depth of the ring. Arrows move along local -Z.
     float facing=abs(dot(V.xy,normalize(q.xy)));
     float stripe=line(y,2.73,pixel);
     color+=core*stripe*smoothstep(38.,66.,edge);
     color+=cyan*(.14*lobe(y,37.)+.31*lobe(y,9.));
     float ticks=smoothstep(75.,94.,edge)*(1.-smoothstep(131.,143.,edge));
     color+=gold*line(abs(y)-74.,2.54,pixel)*ticks;
     float cue=abs(mod(y-ax*.84+time*111.+45.,90.)-45.);
     float arrow=(1.-smoothstep(37.,45.,ax))*(1.-smoothstep(103.,144.,abs(y)));
     color+=gold*(line(cue,5.,pixel)+.14*lobe(cue,17.))*arrow;
     color+=cyan*lobe(edge,14.)*lobe(abs(y)-47.,28.)*.47;
     color*=smoothstep(.11,.84,facing)*(1.-smoothstep(109.,152.,abs(y)));
   }
   float energy=alpha*gain*(.96+.04*sin(time*5.41)+pulse*.86);
   gl_FragColor=sRGBTransferEOTF(vec4(color,sat(ink*alpha*gain)));
   #include <colorspace_fragment>
   gl_FragColor.rgb*=energy;
 }`
export function buildBeacons(){
 const root=new T.Group(),slots=[]
 const body=emitterGeometry(),beam=beamGeometry(),sun=V(.56,.32,-1).normalize()
 root.name='HELIOS / training'
 for(let j=-1;j<=2;j++){
  const holder=new T.Group()
  holder.name='Gate '+j
  holder.visible=false
  holder.scale.setScalar(.001)
  root.add(holder)
  const uniforms={
   gain:{value:j<1?1:j===1?.43:.21},passed:{value:j===-1?1:0},alpha:{value:1},
   time:{value:0},elapsed:{value:0},sun:{value:sun}
  }
  const shell=new T.Mesh(body,new T.ShaderMaterial({
   uniforms,vertexShader:metalVertex,fragmentShader:metalFragment,transparent:j<0
  }))
  const arc=new T.Mesh(beam,new T.ShaderMaterial({
   uniforms,vertexShader:beamVertex,fragmentShader:beamFragment,transparent:true,
   blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
   depthWrite:false,side:T.DoubleSide,forceSinglePass:true
  }))
  shell.renderOrder=2;arc.renderOrder=3
  holder.add(shell,arc)
  slots.push({holder,uniforms,j})
 }
 function update(time,shipPosition,gates,index,progress){
   sun.copy(shipPosition).negate().normalize()
   const elapsed=Math.max(0,progress??1.5)
   for(const {holder,uniforms,j} of slots){
    const gate=gates?.[index+j]
    holder.visible=!!gate&&(j!==-1||elapsed<1.5)
    if(!holder.visible)continue
    holder.position.copy(gate.p).sub(shipPosition)
    holder.quaternion.setFromUnitVectors(forward,gate.normal)
    uniforms.time.value=time
    uniforms.elapsed.value=j<0?elapsed:0
    if(j<0){
      const f=clamp((elapsed-.16)/1.34,0,1)
      uniforms.alpha.value=1.-f*f*(3.-2.*f)
    }
   }
 }
 return {root,update}
}
