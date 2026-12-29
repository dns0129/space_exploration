// Surface finish for the cruiser and its launch. The shared panel sheet is
// projected in model coordinates, so the livery stays put during manoeuvres.
import * as T from 'three'
import {TAU,random,paint,panel,circle,path} from '../common.js'
import {lighting} from '../forge.js'

let skin
function plating(){
 if(skin)return skin
 const rnd=random(87128)
 const grey=v=>'rgb('+v+','+v+','+v+')'
 skin=paint(1536,1536,(g,w,h)=>{
  function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
  function small(x,y,w,h){
   const v=Math.floor(203+rnd()*28),inset=rnd()>.54,big=w>62&&h>62
   rect(x,y,w,h,grey(v))
   rect(x,y,w,1.3,'#455060');rect(x,y,1.3,h,'#48505a')
   rect(x+1,y+1,w-1,1,'#fafbfd');rect(x+1,y+1,1,h-1,'#ebf0fa')
   if(big){
    for(let dx of [5,w-5])for(let dy of [5,h-5]){
     circle(g,x+dx,y+dy,1.3,'#677386',1,0,TAU,true)
    }
    if(inset){
     panel(g,x+9,y+8,w-18,h-16,5,'#7e8c9d',true,1.05)
     rect(x+14,y+14,11,2,'#707575')
     rect(x+w-23,y+h-17,10,2,'#50575c')
    }
    if(rnd()>.86){
     const n=4+Math.floor(rnd()*6)
     for(let j=0;j<n;j++){
      rect(x+17,y+20+j*4,24,2,'#394453')
      rect(x+18,y+22+j*4,24,1,'#fafcff')
     }
    }
    if(rnd()>.925){
     circle(g,x+w*.5,y+h*.5,16,'#7c8491',1.6)
     circle(g,x+w*.5,y+h*.5,9,'#626a76',1.02)
     rect(x+w*.5-20,y+h*.5-3,40,6,grey(v))
     rect(x+w*.5-7,y+h*.5-2,14,4,'#4a5158')
    }
    if(rnd()>.874){
     for(let i=0;i<4;i++){
      const xx=x+w-39+i*5
      path(g,[xx,y+15,xx+4,y+15,xx+8,y+21,xx+4,y+21],'#876546',1,true)
     }
    }
   }
  }
  function split(x,y,w,h,depth){
   if(w<75||h<66||depth>4||(depth&&rnd()<.34))return small(x,y,w,h)
   const part=.25+rnd()*.44
   if(w>1.29*h||w>.583*h&&rnd()>.47){
     const a=Math.round(w*part)
     split(x,y,a,h,depth+1);split(x+a,y,w-a,h,depth+1)
   }else{
     const a=Math.round(h*part)
     split(x,y,w,a,depth+1);split(x,y+a,w,h-a,depth+1)
   }
  }
  for(let j=0;j<8;j++)for(let i=0;i<8;i++){
   const x=i*192,y=j*192
   split(x,y,192,192,0)
   rect(x,y,192,2.1,'#414f60')
   rect(x,y,2.2,192,'#384556')
   if(rnd()>.58){
    path(g,[x,y+21,x+21,y,x+191,y],'#4c596b',2)
    path(g,[x+1,y+22,x+22,y+1,x+191,y+1],'#e9eefa',.8)
   }
   if(rnd()>.664){
    rect(x+8,y+21,4,42,'#646971')
    rect(x+8,y+68,4,11,'#646971')
    rect(x+14,y+21,1,32,'#f7f7f4')
   }
  }
  for(let i=0;i<20410;i++){
   const x=rnd()*w,y=rnd()*h,len=1+rnd()**3*32
   path(g,[x,y,x+rnd()*.398*len,y+len],rnd()>.45?'#21212321':'#ebeaea3a',rnd()*.5+.32)
  }
 },true)
 skin.wrapS=skin.wrapT=T.RepeatWrapping;skin.anisotropy=2
 return skin
}

// Conservative voxelization of stationary hull triangles for sunlight and
// contact shading. It is independent of the camera and needs no shadow pass.
function occupancy(g){
 const dims=[144,56,264],base=[72,20,132],step=[1,dims[0],dims[0]*dims[1]]
 const pixels=new Uint8Array(dims[0]*dims[1]*dims[2])
 const pos=g.attributes.position.array,ids=g.index.array
 for(let i=0;i<ids.length;i+=3){
  const a=ids[i]*3,b=ids[i+1]*3,c=ids[i+2]*3
  const bx=pos[b]-pos[a],by=pos[b+1]-pos[a+1],bz=pos[b+2]-pos[a+2]
  const cx=pos[c]-pos[a],cy=pos[c+1]-pos[a+1],cz=pos[c+2]-pos[a+2]
  const nx=Math.abs(by*cz-bz*cy),ny=Math.abs(bz*cx-bx*cz),nz=Math.abs(bx*cy-by*cx)
  const z=nx>ny&&nx>nz?0:ny>nz?1:2,x=(z+1)%3,y=(z+2)%3
  const u=pos[a+x]+base[x],v=pos[a+y]+base[y],w=pos[a+z]+base[z]
  const ux=pos[b+x]-pos[a+x],uy=pos[b+y]-pos[a+y],uz=pos[b+z]-pos[a+z]
  const vx=pos[c+x]-pos[a+x],vy=pos[c+y]-pos[a+y],vz=pos[c+z]-pos[a+z]
  const det=ux*vy-uy*vx
  if(Math.abs(det)<.018)continue
  const x0=Math.floor(u+Math.min(0,ux,vx)),x1=Math.floor(u+Math.max(0,ux,vx))
  const y0=Math.floor(v+Math.min(0,uy,vy)),y1=Math.floor(v+Math.max(0,uy,vy))
  for(let ii=x0;ii<=x1;ii++)for(let jj=y0;jj<=y1;jj++){
   const pu=(ii+.5-u),pv=(jj+.5-v)
   const e=(pu*vy-pv*vx)/det,f=(pv*ux-pu*uy)/det
   if(e<-.013||f<-.013||e+f>1.013)continue
   const zz=Math.floor(w+e*uz+f*vz)
   pixels[ii*step[x]+jj*step[y]+zz*step[z]]=255
  }
 }
 const volume=new T.Data3DTexture(pixels,...dims)
 volume.format=T.RedFormat
 volume.minFilter=volume.magFilter=T.LinearFilter
 volume.needsUpdate=true
 return volume
}

const vs=`
 attribute vec4 coating;
 varying vec3 p,n,obj,normalObj;
 varying vec4 coat;
 varying vec3 toSun;
 uniform vec3 sun;
 void main(){
   vec4 wp=modelMatrix*vec4(position,1.);
   p=wp.xyz; n=normalize(mat3(modelMatrix)*normal);
   obj=position; normalObj=normal;
   coat=coating;
   toSun=normalize(sun*mat3(modelMatrix));
   gl_Position=projectionMatrix*viewMatrix*wp;
 }`
const fs=`
 varying vec3 p,n,obj,normalObj,toSun;
 varying vec4 coat;
 uniform sampler2D plates;
 uniform vec3 sun;
 uniform float pulse;
 float sat(float v){return clamp(v,0.,1.);}
 float lobe(vec3 r,vec3 source,float roughness){
   return pow(sat(dot(r,normalize(source))),roughness);
 }
 #ifdef LARGE
 uniform highp sampler3D hull;
 float voxel(vec3 p){return texture(hull,(p+vec3(72.,20.,132.))/vec3(144.,56.,264.)).r;}
 vec2 cavity(vec3 pos,vec3 N){
   vec3 s=toSun;
   vec3 o=pos+1.21*N;
   float sum=0.;
   if(dot(N,s)>-.02){
    for(int i=1;i<=16;i++){
     float d=float(i);
     sum+=voxel(o+s*d*(.92+.046*d));
    }
   }
   vec3 a=normalize(abs(N.y)>.707?cross(N,vec3(0.,0.,1.)):cross(N,vec3(0.,1.,0.)));
   vec3 b=cross(a,N);
   float occ=voxel(o+a*1.35)+voxel(o+b*1.35)+voxel(o-a*1.35)+voxel(o-b*1.35);
   vec3 r=o+N*.61;
   float w=voxel(r+2.45*(a+b))+voxel(r+2.45*(a-b))+voxel(r+2.45*(b-a))+voxel(r-2.45*(a+b));
   return vec2(.17+.83*exp(-2.33*sum),max(.45,1.-.134*occ-.116*w));
 }
 #endif
 void main(){
   vec3 A=coat.rgb;
   if(coat.w<0.){
    gl_FragColor=sRGBTransferEOTF(vec4(A*min(1.42,-coat.w),1.));
   }else{
    vec3 V=normalize(cameraPosition-p),N=normalize(n),R=reflect(-V,N);
    float d=dot(N,V),edge=pow(1.-sat(d),3.);
    float power=coat.w;
    vec3 W=normalize(normalObj),m=abs(W);
    vec2 uv=m.y>=max(m.x,m.z)?obj.xz:m.x>=m.z?obj.yz:obj.xy;
    #ifdef LARGE
      uv/=51.4;
      vec2 factor=cavity(obj,W);
    #else
      uv/=10.3;
      vec2 factor=vec2(1.);
    #endif
    float ink=texture2D(plates,uv).r;
    float grit=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
    float variation=(ink-.843);
    float glass=step(.865,power);
    float polish=mix(power,min(1.,power+.18),edge);
    float shade=factor.x;
    vec3 lit,env;
    #ifdef LARGE
      vec3 bounce=vec3(.075,.121,.19)*(1.+.42*N.y);
      vec3 sunlit=vec3(1.27,1.18,1.042)*pow(sat(dot(sun,N)),.83)*shade;
      vec3 blue=vec3(.21,.359,.62)*(.62+.38*N.y)*sat(dot(N,normalize(vec3(-.82,.3,-.66))));
      lit=(bounce+sunlit+blue)*factor.y;
      float sky=smoothstep(.146,.89,R.y);
      float earth=lobe(R,vec3(-.535,-.32,-1.),4.);
      float trim=exp(-18.*abs(R.y+.081))*smoothstep(.18,.77,-R.z);
      float spec=lobe(R,sun,mix(18.,164.,sat(power+variation*.55)));
      float sheen=lobe(R,sun,7.);
      env=vec3(.45,.664,.968)*(.27*sky+.46*edge+.32*earth+.37*trim);
      env+=vec3(1.,.9,.73)*(1.18*spec+sheen*.36)*shade;
      env+=vec3(.1,.52,.98)*exp(-.27*abs(length(obj.xz-vec2(0.,8.56))-13.2))*smoothstep(6.,10.,obj.y)*(.17+pulse*.48);
      env+=vec3(.08,.24,.68)*smoothstep(82.,118.,obj.z)*sat(N.z)*.52;
    #else
      vec3 over=vec3(.62,.781,.948)*sat(dot(N,normalize(vec3(.25,.81,-.41))));
      vec3 key=vec3(.612,.453,.391)*sat(dot(N,normalize(vec3(-.48,.49,.48))));
      lit=vec3(.16,.232,.33)+over+key;
      float rim=smoothstep(.42,.87,R.y);
      float lamp=exp(-13.*abs(abs(R.x)-.39))*smoothstep(.23,.74,R.y);
      float cove=sat(.36-R.y)*sat(.46-R.z);
      env=vec3(.56,.76,1.)*(.46*edge+.22*rim+.87*lamp)+vec3(.058,.52,.79)*cove*.48;
      env+=vec3(.21,.34,.68)*sat(-N.y)*(.58+.42*cos(obj.x));
      lit+=vec3(.02,.18,.28)*sat(-N.y)*(1.-smoothstep(1.,2.,obj.y))*.71;
    #endif
    vec3 c=A*(1.+variation*.78)*lit+env*(.126+polish*.63)*factor.y;
    c*=1.+variation*.42;
    c+=grit*.012;
    vec3 glassColor=vec3(.006,.046,.078)+env*vec3(.26,.68,.86)+vec3(.057,.38,.71)*edge;
    glassColor+=vec3(.163,.281,.35)*pow(sat(1.-abs(R.y-.24)),7.);
    c=mix(c,glassColor,glass);
    gl_FragColor=sRGBTransferEOTF(vec4(max(vec3(0.),c),1.));
   }
   #include <colorspace_fragment>
 }`
export function finish(root,large=false){
 const mesh=root.children.findLast(o=>o.geometry?.getAttribute('coating'))
 if(!mesh)return
 const uniforms={plates:{value:plating()},sun:{value:lighting.sun},pulse:{value:0}}
 if(large)uniforms.hull={value:occupancy(mesh.geometry)}
 mesh.material=new T.ShaderMaterial({uniforms,vertexShader:vs,fragmentShader:fs,defines:large?{LARGE:1}:{}})
 return uniforms
}
const bayFragment=`
 varying vec4 coat;
 varying vec3 p,n,obj,normalObj,toSun;
 uniform vec3 sun;
 uniform sampler2D plates;
 uniform float alert;
 uniform vec3 offset;
 float sat(float x){return clamp(x,0.,1.);}
 float bell(float v){return 1./(1.+v*v);}
 void main(){
   vec3 paint=coat.rgb;
   vec3 N=normalize(normalObj);
   if(coat.w<0.){
    gl_FragColor=sRGBTransferEOTF(vec4(paint*min(1.42,-coat.w),1.));
   }else{
    vec3 R=reflect(normalize(p-cameraPosition),normalize(n));
    vec3 m=abs(N);
    vec2 uv=m.y>=max(m.x,m.z)?obj.xz:m.x>=m.z?obj.yz:obj.xy;
    float brush=texture2D(plates,uv/21.1).r-.845;
    float grit=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
    float f=pow(1.-sat(dot(-normalize(p-cameraPosition),normalize(n))),3.);
    vec3 q=obj+offset;
    float x=abs(q.x),z=abs(q.z),y=q.y;
    float ashift=mod(q.z+4.2,8.4)-4.2;
    vec3 l=vec3(sign(q.x)*8.12-q.x,12.9-y,-ashift);
    float local=sat(dot(N,normalize(l)));
    float distanceFalloff=49./(49.+dot(l,l));
    float pool=bell(ashift*.33);
    float lower=smoothstep(0.,1.19,y);
    float railShade=1.-smoothstep(5.46,6.13,y);
    float rail=1.-.63*smoothstep(16.88,19.99,x)*railShade;
    float contact=.36+.64*lower;
    float seal=(.45+.55*sat((22.07-x)*.78))*(.41+.59*sat((21.18-z)*.84));
    float indirect=.16+.34*(.39+.61*sat(N.y))+.064*pool;
    vec3 diffuse=vec3(.67,.793,1.06)*(indirect+.17*pool+1.13*local*distanceFalloff)*rail;
    vec3 cold=vec3(.29,.69,1.);
    vec3 warn=vec3(1.,.238,.044);
    vec3 gate=mix(cold,warn,alert);
    float curtain=bell((q.z+18.)*.235);
    diffuse+=gate*curtain*(.21+.64*sat(-N.z));
    diffuse+=vec3(.87,.956,1.)*bell((y-5.72)*2.)*smoothstep(15.5,20.,x)*.59;
    diffuse+=vec3(1.,.659,.35)*bell((y-10.96)*1.9)*pool*.31;
    float redLight=bell((q.z-11.)*.427)*bell((q.x+2.4)*.428);
    diffuse+=vec3(1.,.56,.18)*(.17+.43*alert)*redLight;
    float arch=bell((q.z+7.64)*1.12)*bell((q.y-11.56)*1.11);
    diffuse+=vec3(1.,.69,.43)*.54*arch;
    float deck=bell((length(q.xz-vec2(2.56,-.35))-7.52)*1.327);
    diffuse+=gate*deck*.52;
    float sh=bell((R.y-.334)*7.)*.056+bell((abs(R.x)-.72)*9.)*sat(R.y)*.69;
    float over=bell((abs(R.x)-.36)*9.)*sat(R.y);
    float bounce=bell((R.y+.37)*7.)*bell((abs(R.z)-.74)*8.);
    vec3 ref=vec3(.66,.86,1.)*(sh+over*.76+f*.33);
    ref+=gate*sat(R.z)*(.16+.42*curtain);
    ref+=vec3(.75,.53,.3)*bounce*.21;
    vec3 c=(paint*diffuse+ref*(.074+coat.w*.53))*(.44+.56*seal)*contact;
    c*=1.+.543*brush;
    c+=grit*.012;
    gl_FragColor=sRGBTransferEOTF(vec4(max(vec3(.0),c),1.));
   }
   #include <colorspace_fragment>
 }`
export function finishDock(root,alert,offset=new T.Vector3()){
 const mesh=root.children.findLast(o=>o.geometry?.getAttribute('coating'))
 const uniforms={plates:{value:plating()},sun:{value:lighting.sun},alert,offset:{value:offset}}
 mesh.material=new T.ShaderMaterial({vertexShader:vs,fragmentShader:bayFragment,uniforms})
}
