// Shared hard-surface modelling tools. Dimensions are metres in the cabin.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {PI,TAU,clamp,random,paint,geoText,fromEuler,V,Q,vecX,vecY,vecZ} from './common.js'

export const light=(c,k=1)=>({c,k:-k})
export const metal=(c,k=.48)=>({c,k})
export const graphite=metal(0x192330,.28), carbon=metal(0x090f19,.085), edge=metal(0x48576b,.45), silver=metal(0x96a8b9,.74)
export const porcelain=metal(0xd5e0e7,.26),chalk=metal(0xf6f5f0,.22),orange=metal(0xf27423,.31)
export const ice=light(0xadf5ff,1.37),white=light(0xdcefff,1.5),teal=light(0x37defd,1.12),amber=light(0xff982f,1.29),red=light(0xff4433,1.21)
export const turnX=[PI/2,0,0],turnZ=[0,0,PI/2]
const mats=new Map(),geos=new Map(),atlas=new Map()
const unit=new T.BoxGeometry(1,1,1)
// Three expands a one-segment rounded box from this exact face grid. Restore
// its original indices without welding across normal or UV seams. Each cached
// box then supplies 96 vertices for the same 108 triangles instead of 324.
const bevelGrid=new T.BoxGeometry(1,1,1,3,3,3)
const bevelSource=new Uint16Array(bevelGrid.attributes.position.count)
for(let i=0;i<bevelGrid.index.count;i++)bevelSource[bevelGrid.index.array[i]]=i
function bevelBox(w,h,d,r){
 const g=new RoundedBoxGeometry(w,h,d,1,r)
 if(g.index||g.attributes.position.count!==bevelGrid.index.count)return g
 for(const name of ['position','normal','uv']){
  const {array,itemSize}=g.attributes[name]
  const out=new Float32Array(bevelSource.length*itemSize)
  for(let i=0;i<bevelSource.length;i++){
   const start=bevelSource[i]*itemSize
   for(let j=0;j<itemSize;j++)out[i*itemSize+j]=array[start+j]
  }
  g.setAttribute(name,new T.BufferAttribute(out,itemSize))
 }
 return g.setIndex(bevelGrid.index)
}
const one=V(1,1,1)
const color=c=>new T.Color(c).convertLinearToSRGB()
export const lighting={sun:V(.5,.3,-1).normalize(),level:{value:1},tint:{value:new T.Color(0x62c8ff).convertLinearToSRGB()},pulse:{value:0}}
const matVertex=`
 attribute vec4 coating;
 varying vec3 p,n;
 varying vec4 coat;
 void main(){
 vec4 wp=modelMatrix*vec4(position,1.);
 p=wp.xyz;
 n=normalize(mat3(modelMatrix)*normal);
 coat=coating;
 gl_Position=projectionMatrix*viewMatrix*wp;
 }`
const matFragment=`
 varying vec3 p,n;
 varying vec4 coat;
 uniform vec3 sun,tint;
 uniform float cabin,exterior,level,pulse;
 uniform sampler2D grit;
 float sat(float x){return clamp(x,0.,1.);}
 vec3 strip(vec3 R,vec3 axis,float expn,vec3 clr){
   return clr*pow(sat(dot(R,axis)),expn);
 }
 void main(){
   vec3 albedo=coat.rgb;
   vec3 N=normalize(n);
   vec3 V=normalize(cameraPosition-p);
   vec3 R=reflect(-V,N);
   float fr=pow(1.-sat(dot(V,N)),3.);
   float gloss=coat.w;
   vec3 col;
   if(gloss<0.) col=albedo*min(-gloss,1.42);
   else{
     vec2 uv=vec2(p.x+.57*p.z,p.y+.39*p.z);
     float scratch=texture2D(grit,uv*.96).r-.5;
     float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
     vec3 sky=vec3(.27,.36,.50)*(.47+.53*N.y);
     vec3 key=vec3(1.0,.892,.735)*sat(dot(N,sun));
     vec3 rim=vec3(.36,.66,1.)*sat(dot(N,normalize(vec3(-.8,.24,-.6))));
     vec3 lighting;
     vec3 reflection;
     float high=pow(sat(dot(R,sun)),mix(22.,170.,gloss));
     if(exterior>.5){
       lighting=vec3(.102,.14,.21)+sky*.51+key*1.16+rim*.28;
       reflection=vec3(.6,.79,1.)*(fr*.47+smoothstep(.24,.72,R.y)*.28)+vec3(1.42,1.28,1.13)*high;
       reflection+=strip(R,normalize(vec3(-.82,.26,-.55)),26.,vec3(.19,.39,.67));
     }else if(cabin>.5){
       float height=smoothstep(-.02,.75,p.y);
       float bounce=.38+.62*height;
       float wall=.5+.5*sin(p.z*2.34);
       vec3 overhead=vec3(.96,1.,1.06)*sat(dot(N,normalize(vec3(.16,1.,-.37))))*.60;
       vec3 side=vec3(.59,.77,1.)*(.48+.52*abs(N.x))*(.12+.11*wall);
       lighting=(vec3(.272,.291,.32)+overhead+side+sky*.25+key*.119)*bounce;
       lighting+=tint*(.093+.19*(1.-height))*(.62+.38*wall);
       float sl=exp(-12.*abs(abs(R.x)-.38))*smoothstep(.0,.5,R.y);
       reflection=(vec3(.08,.124,.186)+vec3(.67,.79,.91)*(sl*.85+smoothstep(.23,.95,R.y)*.24+fr*.38));
       reflection+=tint*pow(sat(.93-R.y),6.)*.31;
       float area=sin((p.z+R.z*2.)*1.86);
       reflection+=vec3(.56,.64,.78)*smoothstep(.88,1.,area)*sat(R.y)*.47;
       reflection*=bounce;
       lighting*=level;lighting+=vec3(.67,.115,.062)*pulse;
     }else{
       lighting=vec3(.085,.126,.19)+sky*.51+key*1.28+rim*.55;
       lighting+=vec3(.09,.27,.395)*sat(.34+N.z)*.74;
       vec3 blue=vec3(.4,.69,.94);
       reflection=vec3(1.44,1.18,.88)*high+fr*blue*.295;
       reflection+=blue*(.24*smoothstep(.12,.88,R.y)+.22*pow(1.-abs(R.y),6.));
       reflection+=strip(R,normalize(vec3(-.53,.28,-1.)),16.,vec3(.14,.45,.78));
       reflection+=strip(R,normalize(vec3(.0,-.78,.61)),11.,vec3(.029,.23,.39));
       reflection+=vec3(.13,.31,.41)*pow(sat(R.z),5.)*(.5+.5*cos(p.x*6.));
       // Reflected jump light sweeps across the inside of the front frame.
       float rimLight=sat(.68-.8*N.z+.36*abs(N.x));
       vec3 stream=vec3(.075,.594,1.08)*rimLight;
       lighting+=stream*pulse*1.42;
       reflection+=stream*pulse*(.33+.84*fr+.34*pow(sat(-R.z),4.));
     
     }
     col=albedo*lighting+reflection*(.035+gloss*.80);
     col*=1.+scratch*.105;
     col+=vec3(grain*.011+scratch*.016);
   }
   gl_FragColor=sRGBTransferEOTF(vec4(max(col,vec3(.0)),1.));
   #include <colorspace_fragment>
 }`
let noise
function surface(kind){
 if(mats.has(kind))return mats.get(kind)
 if(!noise){
  const a=new Uint8Array(256*256),rnd=random()
  for(let k=0;k<a.length;k++)a[k]=Math.floor(255*rnd())
  noise=new T.DataTexture(a,256,256,T.RedFormat);noise.generateMipmaps=true;noise.minFilter=T.LinearMipmapLinearFilter;noise.magFilter=T.LinearFilter
  noise.wrapS=noise.wrapT=T.RepeatWrapping;noise.needsUpdate=true
 }
 const m=new T.ShaderMaterial({uniforms:{sun:{value:lighting.sun},tint:lighting.tint,level:lighting.level,pulse:lighting.pulse,grit:{value:noise},cabin:{value:+(kind==='cabin')},exterior:{value:+(kind==='hull')}},
 vertexShader:matVertex,fragmentShader:matFragment})
 mats.set(kind,m);return m
}
function transform(p,rot,scale){
 const q=rot?.isQuaternion?rot:rot?fromEuler(...rot):Q()
 return new T.Matrix4().compose(V(...p),q,scale?V(...scale):one)
}
function cached(key,fn){
 if(!geos.has(key))geos.set(key,fn())
 return geos.get(key)
}
const colors=new Map()
function coat(mat){
 const c=mat?.c??mat??0x788899
 if(!colors.has(c))colors.set(c,color(c))
 return [colors.get(c),mat?.k??.215]
}
export class Kit{
 constructor(kind='cabin'){
  this.kind=kind;this.root=new T.Group();this.frame=new T.Matrix4()
  this.items=[];this.vcount=0;this.icount=0
 }
 at(pos,rot,build,scale){
  const prev=this.frame
  this.frame=prev.clone().multiply(transform(pos,rot,scale))
  build(this)
  this.frame=prev
  return this
 }
 attach(o,pos=[0,0,0],rot,scale){
  const m=this.frame.clone().multiply(transform(pos,rot,scale))
  m.decompose(o.position,o.quaternion,o.scale)
  this.root.add(o)
  return o
 }
 add(geo,mat,pos,rot,scale){
  const m=this.frame.clone().multiply(transform(pos,rot,scale))
  this.items.push([geo,coat(mat),m])
  this.vcount+=geo.attributes.position.count;this.icount+=geo.index?.count||geo.attributes.position.count
  return this
 }
 box(x,y,z,w,h,d,c,r=0,rot){
  const whd=[w,h,d]
  if(!r)return this.add(unit,c,[x,y,z],rot,whd)
  r=Math.min(w*.49,h*.49,d*.49,r)
  const key='b'+[...whd,r].map(a=>a.toFixed(4)).join('/')
  const g=cached(key,()=>bevelBox(w,h,d,r))
  return this.add(g,c,[x,y,z],rot)
 }
 cyl(x,y,z,r1,r2,h,c,rot,seg=20,open=false){
  const r=Math.max(r1,r2),a=r1/r,b=r2/r
  const g=cached('c'+[a,b,seg,open].join('/'),()=>new T.CylinderGeometry(a,b,1,seg,1,open))
  return this.add(g,c,[x,y,z],rot,[r,h,r])
 }
 oval(x,y,z,w,h,d,c,rot,seg=20){
  const g=cached('o'+seg,()=>new T.SphereGeometry(1,seg,Math.ceil(seg*.67)))
  return this.add(g,c,[x,y,z],rot,[w/2,h/2,d/2])
 }
 hoop(x,y,z,r,t,c,rot,arc=TAU,seg=48,sides=6){
  const g=cached('h'+[r,t,arc,seg,sides].join('/'),()=>new T.TorusGeometry(r,t,sides,seg,arc))
  return this.add(g,c,[x,y,z],rot)
 }
 rod(a,b,r,c,seg=12,r2=r){
  const d=V(...b).sub(V(...a)),p=V(...a).addScaledVector(d,.5)
  const h=d.length()
  return this.cyl(...p.toArray(),r2,r,h,c,Q().setFromUnitVectors(vecY,d.normalize()),seg)
 }
 beam(a,b,w,d,c,r=0){
  const delta=V(...b).sub(V(...a)),mid=V(...a).addScaledVector(delta,.5)
  const length=delta.length()
  return this.box(...mid.toArray(),w,length,d,c,r,Q().setFromUnitVectors(vecY,delta.normalize()))
 }
 poly(points,z,depth,c,r=0){
  const sh=new T.Shape(points.map(a=>new T.Vector2(...a)))
  const g=new T.ExtrudeGeometry(sh,{steps:1,depth:depth-2*r,bevelEnabled:r>0,bevelSize:r,bevelThickness:r,bevelSegments:1})
  return this.add(g,c,[0,0,z-depth/2+r])
 }
 plane(x,y,z,w,h,map,rot,options={}){
  const mesh=new T.Mesh(cached('flat',()=>new T.PlaneGeometry(1,1)),map?.isMaterial?map:new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,...options}))
  return this.attach(mesh,[x,y,z],rot,[w,h,1])
 }
 end(){
  if(!this.vcount)return this.root
  const g=new T.BufferGeometry()
  const positions=new Float32Array(this.vcount*3),normals=new Float32Array(this.vcount*3),vcolors=new Float32Array(this.vcount*4)
  const indices=this.vcount>65535?new Uint32Array(this.icount):new Uint16Array(this.icount)
  const norm=new T.Matrix3(),v=V()
  let o=0,j=0
  for(const [geo,[c,gloss],m] of this.items){
    const {position:p,normal:n}=geo.attributes
    norm.getNormalMatrix(m)
    // Most parts have tightly packed Float32 attributes and an affine transform.
    // Compose directly into the final streams, with the same normalization and
    // rounding as Vector3.applyMatrix3/4. Preserve attribute decoding otherwise.
    const e=m.elements,f=norm.elements,src=p.array,ns=n.array
    if(src instanceof Float32Array&&ns instanceof Float32Array&&
       !p.isInterleavedBufferAttribute&&!n.isInterleavedBufferAttribute&&p.itemSize===3&&n.itemSize===3&&
       e[3]===0&&e[7]===0&&e[11]===0&&e[15]===1){
     for(let i=0,d=o*3,k=o*4;i<src.length;i+=3,d+=3,k+=4){
      const x=src[i],y=src[i+1],z=src[i+2]
      positions[d]=e[0]*x+e[4]*y+e[8]*z+e[12]
      positions[d+1]=e[1]*x+e[5]*y+e[9]*z+e[13]
      positions[d+2]=e[2]*x+e[6]*y+e[10]*z+e[14]
      const a=ns[i],b=ns[i+1],q=ns[i+2]
      const nx=f[0]*a+f[3]*b+f[6]*q
      const ny=f[1]*a+f[4]*b+f[7]*q
      const nz=f[2]*a+f[5]*b+f[8]*q
      const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1)
      normals[d]=nx*inv;normals[d+1]=ny*inv;normals[d+2]=nz*inv
      vcolors[k]=c.r;vcolors[k+1]=c.g;vcolors[k+2]=c.b;vcolors[k+3]=gloss
     }
    }else{
     for(let i=0;i<p.count;i++){
      const k=o+i
      v.fromBufferAttribute(p,i).applyMatrix4(m).toArray(positions,k*3)
      v.fromBufferAttribute(n,i).applyMatrix3(norm).normalize().toArray(normals,k*3)
      c.toArray(vcolors,k*4);vcolors[k*4+3]=gloss
     }
    }
    if(geo.index){
     const idx=geo.index.array
     for(let i=0;i<idx.length;i++)indices[j++]=o+idx[i]
    }else for(let i=0;i<p.count;i++)indices[j++]=o+i
    o+=p.count
  }
  for(const [attr,array,size] of [['position',positions,3],['normal',normals,3],['coating',vcolors,4]])g.setAttribute(attr,new T.BufferAttribute(array,size))
  g.setIndex(new T.BufferAttribute(indices,1));g.computeBoundingSphere()
  this.root.add(new T.Mesh(g,surface(this.kind)))
  this.items.length=0;this.vcount=this.icount=0
  return this.root
 }
}
export function stamp(key,w,h,fn){
 if(!atlas.has(key))atlas.set(key,paint(w,h,fn))
 return atlas.get(key)
}
export function decal(k,x,y,z,w,h,text,col='#e3f1fc',rot,font='Plex',weight=500,space=0){
 const ratio=w/h,px=Math.min(2048,Math.ceil(128*ratio)),ht=Math.round(px/ratio)
 const map=stamp(JSON.stringify([text,col,font,ratio,weight,space]),px,ht,(g)=>{
    const size=ht*.82
    g.font=weight+' '+size+'px '+font+', "Noto Sans CJK SC", HeliosSC, sans-serif'
    const l=g.measureText(text).width+space*text.length
    geoText(g,text,px/2,ht*.51,Math.min(size,size*px*.99/l),col,font,'center',weight,space)
 })
 return k.plane(x,y,z,w,h,map,rot)
}
export function shadow(k,x,y,z,w,d,opacity=.77){
 const map=stamp('shadow',128,128,(g)=>{
   const gr=g.createRadialGradient(64,64,0,64,64,64);gr.addColorStop(0,'#000f');gr.addColorStop(.46,'#000c');gr.addColorStop(.84,'#0003');gr.addColorStop(1,'#0000')
   g.fillStyle=gr;g.fillRect(0,0,128,128)
 })
 return k.plane(x,y+.006,z,w,d,map,[-PI/2,0,0],{opacity})
}
export function glow(k,x,y,z,w,h,col=0x55caff,alpha=.24){
 const t=stamp('glow',128,128,g=>{
  const gr=g.createRadialGradient(64,64,0,64,64,64)
  for(const [n,a] of [[0,1],[.12,.72],[.3,.34],[.56,.11],[1,0]])gr.addColorStop(n,'rgba(255,255,255,'+a+')')
  g.fillStyle=gr;g.fillRect(0,0,128,128)
 })
 const sprite=new T.Sprite(new T.SpriteMaterial({map:t,color:col,transparent:true,blending:T.AdditiveBlending,opacity:alpha,depthWrite:false}))
 return k.attach(sprite,[x,y,z],null,[w,h,1])
}
export function glass(col=0x72bade,opacity=.125){
 return new T.MeshBasicMaterial({color:col,transparent:true,depthWrite:false,opacity,side:T.DoubleSide,blending:T.AdditiveBlending})
}
export function bolt(k,x,y,z,r=.014,mat=edge){
 k.cyl(x,y,z,r,r,.004,mat,turnX,10)
 k.cyl(x,y,z+.002,r*.51,r*.51,.002,carbon,turnX,6)
}
export function vent(k,x,y,z,w,h,num=6,c=graphite){
 k.box(x,y,z,w,h,.018,carbon,.007)
 for(let i=0;i<num;i++)k.box(x,y+h*((i+.5)/num-.5),z+.011,w*.96,h*.46/num,.016,c,0,[.31,0,0])
}
export function oct(w,h,s=.05,b=s){
 return [[-w/2+s,h/2],[w/2-s,h/2],[w/2,h/2-s],[w/2,-h/2+b],[w/2-b,-h/2],[-w/2+b,-h/2],[-w/2,-h/2+b],[-w/2,h/2-s]]
}
