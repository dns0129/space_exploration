// Dawn, the orbital relay above Earth. Distances are converted from station
// construction units to kilometres only at the root, as in the sky renderer.
import * as T from 'three'
import {stationPosition} from '../flight.js'
import {PI,TAU,random,paint,panel} from '../common.js'
import {Kit,metal,light,graphite,edge,silver,porcelain,chalk,orange,ice,white,glow} from '../forge.js'
import {band,both,navy,titanium,copper,saffron,cold} from './forms.js'

export const relayOrigin=stationPosition
const scale=.00218
const lamp=light(0xffae5b,1.15),blue=light(0x529ffe,1.13)
const cells=metal(0x2852ac,2),brass=metal(0xe3ab60,.43)
const solarTilt=-.622

// A strip of a torus with a hard-edged, chamfered section. The service bays,
// armour, glass and lit tracks can share a curvature without a stack of tubes.
function arc(k,r,z,w,d,mat,steps=80,start=0,angle=TAU,bevel=0){
 const a=r-w*.5,b=r+w*.5,c=z-d*.5,e=z+d*.5,l=bevel
 const profile=l?[[a+l,c],[b-l,c],[b,c+l],[b,e-l],[b-l,e],[a+l,e],[a,e-l],[a,c+l]]:
   [[a,c],[b,c],[b,e],[a,e]]
 const pos=[],norm=[],index=[]
 function vertex(p,h,nr,nz,nt=0){
   const u=Math.cos(h),v=Math.sin(h)
   pos.push(u*p[0],v*p[0],p[1])
   norm.push(u*nr-v*nt,v*nr+u*nt,nz)
 }
 const n=profile.length
 for(let j=0;j<n;j++){
   const p=profile[j],q=profile[(j+1)%n]
   const nr=q[1]-p[1],nz=p[0]-q[0],h=Math.hypot(nr,nz)
   for(let i=0;i<=steps;i++){
    const t=start+angle*i/steps,idx=pos.length/3
    vertex(p,t,nr/h,nz/h);vertex(q,t,nr/h,nz/h)
    if(i)index.push(idx-2,idx,idx+1,idx-2,idx+1,idx-1)
   }
 }
 if(angle<TAU)for(let s of both){
   const idx=pos.length/3
   for(let j=0;j<n;j++)vertex(profile[j],start+(s===1?angle:0),0,0,s)
   for(let j=1;j<n-1;j++){
    if(s===1)index.push(idx,idx+j+1,idx+j)
    else index.push(idx,idx+j,idx+j+1)
   }
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('normal',new T.Float32BufferAttribute(norm,3))
 g.setIndex(index)
 k.add(g,mat,[0,0,0])
}

function ring(r,z,primary){
 const k=new Kit('hull'),n=primary?24:18,step=TAU/n
 // Window belt around a dark pressure hull. Two rails of unequal brightness
 // keep the spin direction readable against both blue planet and black sky.
 arc(k,r,0,23,28,navy,84,0,TAU,3)
 arc(k,r+7.7,14.25,4.1,3.3,cold)
 arc(k,r-10.8,10.1,3.2,5.5,porcelain)
 arc(k,r-15.4,0,3.7,7.6,silver)
 arc(k,r-17.3,1,1.75,4.5,blue)
 arc(k,r+6,-14.34,6.4,2,brass)
 arc(k,r-2,-14.4,3.2,2.3,ice)
 for(let j=0;j<n;j++){
   const t=j*step,major=j%(primary?4:3)===0
   arc(k,r+10.4,0,10.8,34,major?saffron:chalk,4,t-.455*step,.91*step,2.1)
   arc(k,r-7.3,1.6,6.2,28.3,major?brass:porcelain,4,t-.435*step,.87*step)
   k.at([0,0,0],[0,0,t-PI*.5],()=>{
     const w=r*step
     // The thermal grilles are recessed into the service hatches.
     k.box(0,r+16.3,0,w*.65,2.5,18.7,major?edge:titanium)
     k.box(0,r+17.75,0,w*.61,1.4,16.4,major?lamp:porcelain)
     if(!major){
       k.box(0,r+18.42,0,w*.382,1.05,12,navy)
       for(let u=-1;u<=1;u++)k.box(0,r+19.2,u*3.41,w*.368,1.2,1.7,u===1?brass:silver,0,[.21,0,0])
     }
     for(let u=-2;u<=2;u++){
      const color=(j+u)%7===0?blue:(j+u)%3?lamp:ice
      k.box(u*w*.158,r+.69-u*u*.119,14.5,w*.113,3.9,1.32,color,0,[0,0,-u*.158*step])
     }
     for(let a of both){
       k.box(a*w*.368,r+10.4,16.93,w*.151,6.4,1.06,major?brass:edge,0,[0,0,-a*.368*step])
       k.box(a*w*.366,r+10.4,17.58,w*.084,2.36,1.23,major?white:silver,0,[0,0,-a*.366*step])
     }
     if(major){
      // Paired elevator tubes and a tension brace run from the bearing to the hub.
      const length=r-49
      k.box(0,31+length*.5,0,8.2,length,11.3,titanium)
      for(let s of both){
       k.rod([s*10,29,1],[s*4,r-15,1],2.47,chalk,8)
       k.rod([0,31,s*23],[0,r-15,s*5],1.54,silver,6)
      }
      k.box(0,31+length*.48,6.1,3.2,length*.91,2.2,primary?cold:blue)
      for(let u=1;u<5;u++){
       k.box(0,30+u*length/5,0,19-u*1.4,2.3,14.6,u===2?copper:edge)
       k.box(0,30+u*length/5,7.52,8.2,1.5,1.2,silver)
      }
      k.box(0,r-16,0,21,13,20,porcelain,1.8)
      k.box(0,r-20.6,11,12,5,3,orange)
      k.box(0,r-17,11,17,2,2.6,white)
      k.box(0,r+15.3,0,9.2,10.1,23.4,graphite)
      k.box(0,r+20.7,0,7.1,4.3,14.3,lamp)
     }
   })
 }
 band(k,0,0,0,35.3,40,graphite,35.3,28)
 for(let s of both){
  band(k,0,0,s*16,39,10,chalk,39,28)
  band(k,0,0,s*22,37.3,3,blue,37.3,24)
 }
 const root=k.end()
 root.name=primary?'Dawn / habitat':'Dawn / laboratory'
 root.position.z=z
 return root
}

function arrays(k,sign){
 // The hinged solar wings use a single optical material with filtered cell lines.
 const z=sign*223
 k.at([0,0,z],[0,solarTilt,0],()=>{
  k.rod([0,-124,0],[0,124,0],4,titanium,10)
  for(let s of both){
   k.box(0,s*29,0,136,5.5,6,porcelain)
   k.box(0,s*31,0,27,15,11,orange)
   k.box(0,s*35,0,16,10,12,silver)
   for(let j=-1;j<=1;j++){
     const x=j*45
     k.box(x,s*79,0,41,91,3.1,brass)
     k.box(x,s*79,0,37.8,87.8,3.61,cells)
     k.box(x,s*79,0,1.45,88,4.2,silver)
     k.box(x,s*125,0,42,2.3,4.6,porcelain)
     for(let u of both)k.box(x+u*19.6,s*79,0,1.08,89,5.1,silver)
     for(let b=0;b<3;b++)k.box(x,s*(57+b*22),0,40,1.39,4.3,titanium)
   }
   for(let u of both){
    k.rod([0,s*17,0],[u*58,s*29,0],1.89,silver,6)
    k.box(u*66.1,s*124.8,0,5,4.2,4.3,lamp)
   }
  }
 })
}

function bus(k){
 band(k,0,0,0,17.5,559,edge,17.5,24)
 for(let j=-5;j<=5;j++){
   const z=j*41
   band(k,0,0,z,23.5,38,j%3===0?saffron:chalk,23.5,16)
   band(k,0,0,z+13,25.1,7.9,graphite,25.1,16)
   band(k,0,0,z+12.7,25.6,3.1,j%3===0?lamp:cold,25.6,16)
   for(let u=0;u<4;u++){
    k.at([0,0,z],[0,0,PI*.5*u],()=>{
      k.box(0,24,-3,18,9,22,j%2?silver:porcelain)
      k.box(0,28.3,-3,11,3.1,15,navy)
      for(let i=-1;i<=1;i++)k.box(0,30,-3+i*4,9,1.5,2.1,i===0?lamp:edge)
      for(let i of both){
       k.box(i*10,22.7,-3,3.4,4.8,26,u%2?copper:titanium)
       k.box(i*10,22.7,1,4.6,6.23,3.16,silver)
      }
    })
   }
 }
 for(let s of both){
   arrays(k,s)
   band(k,0,0,s*230,24,33,chalk,24,16)
   band(k,0,0,s*242,26,9,orange,26,16)
   band(k,0,0,s*251,24.3,8.4,navy,24.3,16)
   band(k,0,0,s*256,23.8,4,ice,23.8,16)
   // Phased relay antenna. The central mast and feed horns sit clear of the dish.
   band(k,0,0,s*261,21,6,silver,21,16)
   band(k,0,0,s*268,s===1?36:19,12,chalk,s===1?19:36,36,true)
   // A dished reflector with a conductive inner face and radial supports.
   const shell=new T.CylinderGeometry(s===1?35.72:18.5,s===1?18.5:35.72,12,36,1,true)
   const ids=shell.index.array
   for(let j=0;j<ids.length;j+=3){const t=ids[j];ids[j]=ids[j+2];ids[j+2]=t}
   const normals=shell.attributes.normal.array
   for(let j=0;j<normals.length;j++)normals[j]*=-1
   k.add(shell,silver,[0,0,s*268.5],[PI*.5,0,0])
   for(let j=0;j<12;j++)k.at([0,0,0],[0,0,j*PI/6],()=>{
    k.rod([0,18,s*262.1],[0,35,s*275],.98,brass,6)
   })
   band(k,0,0,s*274,36,4,navy,36,36,true)
   k.hoop(0,0,s*276.3,34.8,1.82,cold,null,TAU,36,5)
   band(k,0,0,s*274.2,13.7,18,brass,13.7,16)
   band(k,0,0,s*293,4.1,39,porcelain,4.1,12)
   band(k,0,0,s*311,6.3,6,ice,6.3,12)
   for(let j=0;j<4;j++){
    k.at([0,0,0],[0,0,j*PI/2],()=>{
     k.rod([0,33,s*276],[0,5,s*299],1.12,silver,6)
     k.rod([0,17,s*256],[0,38,s*277],1.41,orange,6)
    })
   }
   glow(k,0,0,s*316,56,56,0x64c8ff,.61)
 }
}

// A small, mipmapped sheet of machined panels. Grime stays local to each
// rotating habitat. At cockpit distance, the sheet averages to a neutral grey.
let cladding
function metalSheet(){
 if(cladding)return cladding
 const rnd=random(3201)
 cladding=paint(512,512,g=>{
   for(let j=0;j<8;j++)for(let i=0;i<8;i++){
    const x=i*64,y=j*64,t=178+Math.floor(43*rnd())
    g.fillStyle='rgb('+t+','+t+','+t+')';g.fillRect(x,y,64,64)
    g.fillStyle='#666';g.fillRect(x,y,64,1.2);g.fillRect(x,y,1.2,64)
    g.fillStyle='#fff';g.fillRect(x+2,y+2,60,1);g.fillRect(x+2,y+2,1,58)
    g.fillStyle='#515151'
    for(let a of [5,57])for(let b of [5,57])g.fillRect(x+a,y+b,1.4,1.4)
    if(rnd()>.4)panel(g,x+8,y+9,48,43,4,'#828282',true,1.2)
    if(rnd()>.62){
     g.fillStyle='#727272'
     for(let n=0;n<4;n++)g.fillRect(x+20,y+19+n*4,24,2.43)
    }
   }
 },true)
 cladding.wrapS=cladding.wrapT=T.RepeatWrapping
 return cladding
}
const vertex=`
 attribute vec4 coating;
 uniform vec3 center;
 uniform mat3 fromWorld;
 varying vec3 n,p,obj,q;
 varying vec4 paint;
 void main(){
   vec4 world=modelMatrix*vec4(position,1.);
   n=normalize(mat3(modelMatrix)*normal);
   p=world.xyz;
   q=fromWorld*(world.xyz-center);
   obj=position;
   paint=coating;
   gl_Position=projectionMatrix*viewMatrix*world;
 }`
const fragment=`
 varying vec3 n,p,obj,q;
 varying vec4 paint;
 uniform vec3 sun,axisLight;
 uniform sampler2D panels;
 float ringShade(vec3 x,float z,float r){
   float t=(z-x.z)/axisLight.z;
   float distanceToBand=abs(length(x.xy+axisLight.xy*t)-r);
   return (1.-smoothstep(19.,37.,distanceToBand))*smoothstep(55.,105.,t);
 }
 float shade(vec3 x){
   float t=-dot(x.xy,axisLight.xy)/dot(axisLight.xy,axisLight.xy);
   vec3 a=x+axisLight*t;
   float tube=(1.-smoothstep(18.,39.,length(a.xy)))*smoothstep(33.,69.,t)
             *(1.-smoothstep(244.,274.,abs(a.z)));
   float shadow=max(ringShade(x,-83.,170.),ringShade(x,72.,131.));
   return 1.-.87*max(tube,shadow);
 }
 float sat(float v){return clamp(v,0.,1.);}
 float grid(float v){
   float d=abs(fract(v)-.5);
   float width=max(.01,fwidth(v));
   return (1.-smoothstep(.023,.023+width,d))*(1.-smoothstep(.19,.64,width));
 }
 void main(){
   vec3 N=normalize(n),V=normalize(cameraPosition-p);
   vec3 R=reflect(-V,N);
   float glancing=pow(1.-sat(dot(N,V)),3.);
   float y=smoothstep(-122.,131.,obj.y);
   float direct=pow(sat(dot(N,sun)),.79);
   float rim=sat(dot(N,normalize(vec3(-.64,.15,.77))));
   float fill=sat(dot(N,normalize(vec3(-.77,.32,-.89))));
   vec3 c;
   if(paint.w<0.){
     c=paint.rgb*min(-paint.w,1.42);
   }else if(paint.w>1.5){
     vec2 u=vec2(dot(vec2(obj.x,obj.z-223.*sign(obj.z)),vec2(.8127,.5827)),abs(obj.y));
     float cells=grid(u.x/4.5)+grid(u.y/5.5);
     float film=.5+.5*cos(.09*u.x+.014*u.y+3.*R.x);
     c=mix(vec3(.074,.125,.31),vec3(.21,.41,.72),film*.76+.24*y);
     c+=vec3(.114,.158,.23)*cells+.25*glancing;
     c*=.64+.36*shade(q);
     c+=vec3(1.,.85,.62)*pow(sat(dot(sun,R)),14.)*.85;
   }else{
     // A cool return from the dayside of Earth fills the dark side. The sun
     // grazes the upper rim, leaving the lower industrial truss readable.
     float shadeFactor=shade(q);
     vec3 base=vec3(.112,.163,.269)*(.81+.34*y);
     vec3 earth=vec3(.226,.39,.61)*(.46*rim+.32*fill+.15*y);
     vec3 day=vec3(.98,.89,.734)*direct*shadeFactor;
     vec3 edge=vec3(.99,.89,.78)*(.32*y+.28*sat(N.y))*(.69+.31*shadeFactor);
     float metal=paint.w;
     vec3 reflection=vec3(.36,.68,1.)*(.63*glancing+.23*rim+.23*sat(R.y));
     reflection+=vec3(1.,.89,.72)*pow(sat(dot(sun,R)),37.)*shadeFactor;
     vec2 uv=vec2(obj.x+.472*obj.y,obj.z+.783*obj.y-.112*obj.x);
     float panel=texture2D(panels,uv/82.).r-.779;
     float occ=.66+.34*smoothstep(20.,33.,length(q.xy));
     c=paint.rgb*(base+earth+day+edge)+reflection*(.16+.69*metal);
     c*=occ*(1.+.77*panel);
     c=min(c,.834+.215*(1.-exp(-4.*max(vec3(0.),c-.834))));
     float scratch=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
     c+=scratch*.019;
   }
   gl_FragColor=sRGBTransferEOTF(vec4(max(vec3(0.),c),1.));
   #include <colorspace_fragment>
 }`
export function buildRelay(){
 const k=new Kit('hull')
 bus(k)
 const root=k.end(),rotors=[ring(170,-83,true),ring(131,72,false)]
 root.add(...rotors)
 const sun=relayOrigin.clone().negate().normalize()
 root.name='DAWN'
 root.rotation.set(.106,.795,-.452,'ZXY')
 root.scale.setScalar(scale)
 root.updateMatrix()
 const axisLight=sun.clone().applyQuaternion(root.quaternion.clone().invert())
 const fromWorld=new T.Matrix3().setFromMatrix4(root.matrix).invert()
 const surface=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms:{
   sun:{value:sun},axisLight:{value:axisLight},center:{value:root.position},
   fromWorld:{value:fromWorld},panels:{value:metalSheet()}
 }})
 root.traverse(child=>{if(child.isMesh)child.material=surface})
 return {root,move(time,pos){
   root.position.copy(relayOrigin).sub(pos)
   const d=root.position.length()
   root.visible=d<260&&d>.64
   if(root.visible){
    // Match FrameCache's station lifetime. The fastest point travels below
    // 16 metres per second. No shader animation or per-frame mesh changes.
    rotors[0].rotation.z=time*.034+.17
    rotors[1].rotation.z=-time*.045-.32
   }
 }}
}
