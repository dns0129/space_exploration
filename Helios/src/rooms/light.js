// Room-local lighting keeps the pale window bounce and ceiling panels attached
// to each module, even on the mirrored side of the vessel.
import * as T from 'three'
import {TAU,paint,random,path,circle} from '../common.js'

export const ink=c=>'#'+c.toString(16).padStart(6,'0')

// A single 64 KiB tiling texture provides hairline brushed metal, timber
// and woven upholstery. Its channels are shared across all eight rooms.
let swatch
function finishMap(){
 if(swatch)return swatch
 const n=128,rnd=random(6124),sin=new Float32Array(n)
 for(let i=0;i<n;i++)sin[i]=Math.sin(TAU*i/n)
 const data=new Uint8ClampedArray(n*n*4)
 for(let y=0;y<n;y++){
  const stripe=rnd()-.5
  for(let x=0;x<n;x++){
   const i=4*(x+n*y),grain=rnd()-.5
   const wave=9*sin[(x+3*y)&127]+3*sin[(x*3+2*y)&127]
   const oak=(15*y+wave+3*sin[(x-y)&127])|0
   const warp=sin[(32*x+8)&127],weft=sin[(32*y-8)&127]
   data[i]=128+94*stripe+85*grain+23*sin[(3*x+17*y)&127]
   data[i+1]=128+53*sin[oak&127]+33*sin[(2*oak+13)&127]+23*sin[(5*y+x)&127]+42*grain
   data[i+2]=128+94*warp*weft+22*stripe+98*grain
   data[i+3]=128+28*sin[(x+y)&127]+27*sin[(3*x-y)&127]+62*grain
  }
 }
 swatch=new T.DataTexture(new Uint8Array(data.buffer),n,n)
 swatch.wrapS=swatch.wrapT=T.RepeatWrapping
 swatch.generateMipmaps=true;swatch.anisotropy=2
 swatch.minFilter=T.LinearMipmapLinearFilter;swatch.magFilter=T.LinearFilter
 swatch.needsUpdate=true
 return swatch
}

function deckTexture(room){
 const {floor,accent,cozy,wood,dark}=room.spec
 const rnd=random(1876)
 const tex=paint(1024,1024,(g,w,h)=>{
  const sx=w/15,sy=h/14
  g.save()
  g.translate(w/2,h/2);g.scale(sx,sy)
  g.fillStyle=ink(floor);g.fillRect(-8,-8,16,16)
  // Staggered decking with fasteners and a narrow gasket around each panel.
  const panel=(x,z,a,b)=>{
   g.fillStyle=rnd()<.5?'rgba(255,255,255,.026)':'rgba(0,0,0,.042)'
   g.fillRect(x,z,a,b)
   path(g,[x+a,z,x,z,x,z+b],'#08112099',.021)
   path(g,[x+a,z+.017,x+.017,z+.017,x+.017,z+b],'#d9efff61',.01)
   if(!wood)for(const u of [.077,a-.077])for(const v of [.077,b-.077])circle(g,x+u,z+v,.014,'#0208149a',1,0,TAU,true)
  }
  if(wood){
   for(let i=0;i<50;i++)for(let j=0;j<8;j++)panel(-7.5+i*.3,-9+(i%3)*.74+j*2.36,.3,2.36)
  }else{
   for(let i=0;i<10;i++)for(let j=0;j<7;j++)panel(i*1.5-7.5,j*2-7,1.5,2)
  }
  const line=(x1,z1,x2,z2,color,l)=>path(g,[x1,z1,x2,z2],color,l)
  for(let s of [-1,1]){
   line(s*6.82,-7,s*6.82,7,'#0e121aaf',.15)
   line(s*6.62,-7,s*6.62,7,ink(accent)+'77',.035)
   if(!cozy){
    line(s*1.47,3.25,s*1.47,7,'#0c141ecf',.12)
    line(s*1.47,3.25,s*1.47,7,ink(accent),.03)
    for(let n=0;n<6;n++)line(s*1.55,6.65-.16*n,s*1.68,6.72-.16*n,'#e6edeca1',.041)
   }
  }
  // Gradients projected by the cove and the observation port.
  const falloff=(x,z,ww,hh,c,alpha=1)=>{
   g.save();g.translate(x,z);g.scale(ww,hh)
   const grad=g.createRadialGradient(0,0,0,0,0,1)
   grad.addColorStop(0,c);grad.addColorStop(1,c+'00')
   g.fillStyle=grad;g.globalAlpha=alpha;g.fillRect(-1,-1,2,2);g.restore()
  }
  if(!dark)falloff(0,-6.8,8,6,'#adc9f8',.31)
  for(let s of [-1,1]){
   falloff(s*7.5,0,.77,15,ink(accent),.4)
   falloff(s*7.5,0,.31,12,'#030712',.64)
   falloff(s*4,7,4,1.6,'#030712',.52)
  }
  if(room.spec.halo){
   const {halo}=room.spec
   const glow=g.createRadialGradient(0,halo.z,0,0,halo.z,halo.r*1.8)
   glow.addColorStop(.25,ink(accent)+'24');glow.addColorStop(.5,ink(accent)+'84');glow.addColorStop(.58,ink(accent)+'af');glow.addColorStop(1,ink(accent)+'00')
   g.fillStyle=glow;g.fillRect(-8,-8,16,16)
  }
  room.floorArt?.(g)
  for(const [x,z,ww,hh,round,strength] of room.shadows){
   if(round){falloff(x,z,ww*.65,hh*.65,'#000610',strength);continue}
   g.save();g.translate(x,z)
   for(let i=0;i<2;i++){
    g.shadowColor='#00040b';g.shadowBlur=i===0?34:10
    g.fillStyle='rgba(0,3,9,.9)';g.globalAlpha=strength*(i===0?.9:.73)
    g.beginPath();g.roundRect(-ww/2,-hh/2,ww,hh,Math.min(.23,ww*.25,hh*.25));g.fill()
   }
   g.restore()
  }
  g.restore()
 })
 tex.colorSpace=T.NoColorSpace;tex.anisotropy=4
 return tex
}

const vertex=`
 attribute vec4 coating;
 varying vec3 p,n,v;
 varying vec4 coat;
 uniform mat4 invRoom;
 void main(){
  vec4 wp=modelMatrix*vec4(position,1.);
  p=(invRoom*wp).xyz;
  n=normalize(mat3(invRoom)*mat3(modelMatrix)*normal);
  v=mat3(invRoom)*(cameraPosition-wp.xyz);
  coat=coating;
  gl_Position=projectionMatrix*viewMatrix*wp;
 }
`
const fragment=`
 varying vec3 p,n,v;
 varying vec4 coat;
 uniform vec3 accent;
 uniform float intensity,night,accentLevel,shine,cozy,daylight,wood,causticTime;
 uniform vec2 halo;
 uniform sampler2D deck,swatch;
 float sat(float a){return clamp(a,0.,1.);}
 float sq(float a){return a*a;}
 float strip(float a,float width){return 1./(1.+sq(a/width));}
 void main(){
  vec3 N=normalize(n),V=normalize(v),R=reflect(-V,N),base=coat.rgb;
  float rough=coat.w;
  float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
  vec3 col;
  if(rough<0.){
    col=base*(-rough)*mix(.66,1.,intensity);
  }else{
    float finish=floor(rough);
    rough-=finish;
    float fres=pow(sat(1.-dot(N,V)),3.);
    float floorMask=step(p.y,.014)*step(.9,N.y);
    if(floorMask>.5){
     base=texture2D(deck,vec2(.5+p.x/15.,.5-p.z/14.)).rgb;
     base+=vec3(.023*grain);
     if(wood>.5)base*=1.+.216*(texture2D(swatch,p.zx*vec2(.51,1.39)).g-.5);
    }else if(finish>.5||rough>.255){
     vec3 an=abs(N);
     vec2 uv=an.y>max(an.x,an.z)?p.zx:(an.x>an.z?p.zy:p.xy);
     vec2 scale=finish>1.5?vec2(3.62):vec2(.614,1.37);
     vec4 weave=texture2D(swatch,uv*scale)-.5;
     float textureValue=finish>1.5?.23*weave.b+.058*weave.a:finish>.5?.302*weave.g:.143*weave.r;
     base*=1.+textureValue;
     rough=clamp(rough+textureValue*.196,0.,1.);
    }
    float wx=7.5-abs(p.x), wz=7.-abs(p.z);
    float head=4.7-p.y;
    float height=smoothstep(0.,.76,p.y);
    float ao=(.56+.44*height)*(.71+.29*smoothstep(0.,.67,min(wx,wz)));
    ao*=.72+.28*smoothstep(0.,.55,head);
    ao=mix(ao,.817,floorMask);
    vec3 cove=accent*accentLevel;
    vec3 ceiling=mix(vec3(.94,1.,1.10),vec3(1.17,.962,.744),cozy);
    float l=dot(N,normalize(vec3(-.22*p.x-.41,1.,-.13*p.z-.21)));
    float pool=1.-.39*smoothstep(0.,7.,length(p.xz));
    float nl=max(0.,dot(N,normalize(vec3(-p.x*.25,.04, -1.))));
    float nearWindow=sat(.42-p.z*.09)*daylight;
    float stripe=strip(abs(p.x)-4.58,1.23);
    vec3 lit=vec3(.218,.238,.27)+ceiling*((.51*sat(l)+.18)*pool+.097*stripe);
    lit+=vec3(.66,.83,1.)*nl*nearWindow*.67;
    lit+=vec3(.29,.36,.51)*sat(.26-N.y)*.32;
    lit*=mix(1.,.59,night);
    lit+=cove*(.042+.2*strip(p.y-.22,.64)+.24*strip(head-.48,.39)+.146*stripe);
    float rim=1.-height;
    float border=strip(wx,.98)+strip(wz,1.04);
    lit+=cove*border*(.137+.31*rim);
    lit*=.955+.045*cos(p.z*3.14159);
    // Analytic, rough reflections of the windows, overhead strips and ring lights.
    float ray=(4.51-p.y)/max(R.y,.035);
    vec2 pos=p.xz+R.xz*ray;
    float blur=.085+.033*ray+.12*(1.-rough);
    float ceilingReflection=strip(abs(pos.x)-4.58,blur);
    ceilingReflection*=1.-smoothstep(0.,7.1,abs(pos.y));
    float ring=halo.y>.0?strip(length(pos-vec2(0.,halo.x))-halo.y,blur):0.;
    float shineTop=smoothstep(.0,.42,R.y);
    float fade=1.-smoothstep(5.,8.,max(abs(pos.x),abs(pos.y)));
    vec3 reflected=(ceilingReflection*ceiling+.79*cove*ring)*fade*shineTop;
    float pane=pow(sat(-R.z),6.)*sat(.95-abs(R.y))*daylight;
    reflected+=vec3(.40,.64,.91)*pane;
    reflected+=vec3(.044,.084,.124)*sat(.57+R.y);
    reflected+=cove*strip(abs(R.y)-.24,.106)*.29;
    reflected+=ceiling*.23*pow(sat(dot(R,normalize(vec3(.36,.86,-.49)))),9.);
    reflected*=mix(.56,shine,floorMask);
    float metalness=mix(rough,.58,floorMask);
    vec3 spec=reflected*(.08+metalness*.61+fres*.36);
    spec+=vec3(.14,.2,.28)*fres*(.19+rough);
    col=(base*lit*ao+spec)*intensity;
    if(causticTime>=0.&&p.y<.3&&N.y>.5){
     float t=causticTime*.298;
     vec2 q=p.xz*1.63+.246*sin(p.zx*3.41+t*1.9);
     vec2 a=fract(q+vec2(t*.23,-t*.51))-.5;
     vec2 b=fract(mat2(.87,-.51,.51,.87)*q*1.124-vec2(t*.57,t*.29))-.5;
     float caustic=smoothstep(.138,.321,min(dot(a,a),dot(b,b)));
     float distanceMask=1.-smoothstep(1.48,5.94,length(p.xz-vec2(.0,halo.x)));
     col+=vec3(.064,.238,.353)*caustic*distanceMask;
    }
    col+=vec3(grain*.012);
  }
  gl_FragColor=sRGBTransferEOTF(vec4(max(col,vec3(0.)),1.));
  #include <colorspace_fragment>
 }
`

export function applyLight(room,root){
 const {spec}=room, invRoom=new T.Matrix4()
 const uniforms={invRoom:{value:invRoom},accent:{value:new T.Color(spec.accent).convertLinearToSRGB()},intensity:{value:1},night:{value:spec.dark?1:0},accentLevel:{value:spec.led??1},shine:{value:spec.shine??.64},cozy:{value:spec.cozy?1:0},wood:{value:spec.wood?1:0},daylight:{value:spec.daylight??1},halo:{value:new T.Vector2(spec.halo?.z??0,spec.halo?.r??0)},deck:{value:deckTexture(room)},swatch:{value:finishMap()},causticTime:{value:-1}}
 const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms})
 mat.onBeforeRender=()=>invRoom.copy(root.matrixWorld).invert()
 root.traverse(obj=>{
  if(obj.material?.uniforms?.cabin)obj.material=mat
 })
 room.lights=uniforms
}
