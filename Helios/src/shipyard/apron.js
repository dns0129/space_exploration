import * as T from 'three'
import {PI,TAU,random,geoText,path,circle,panel} from '../common.js'
import {stamp} from '../forge.js'
import {top,both} from './forms.js'

function deckMap(){
 return stamp('helios-apron',2112,2016,(g,w,h)=>{
  const rnd=random(873)
  const size=48
  // One texel grid per metre, with alternating recessed access panels.
  g.fillStyle='#0a1018';g.fillRect(0,0,w,h)
  function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h)}
  for(let i=0;i<22;i++)for(let j=0;j<21;j++){
    const x=96*i,y=96*j,v=Math.round(rnd()*5)+1
    const inset=(j%5===0||i%5===0)&&rnd()<.7
    const l=74+v+(i===10||i===11?8:0)
    rect(x+1,y+1,95,95,'rgb('+l+','+(l+12)+','+(l+26)+')')
    rect(x+2,y+1,94,1,'#a4b1c5')
    rect(x+1,y+2,1,93,'#79889a')
    for(const a of [6,90])for(const b of [6,90])rect(x+a-1,y+b-1,2,2,'#19273e')
    if(inset){
     panel(g,x+8,y+8,80,80,6,'#182430',true,1)
     rect(x+14,y+14,10,2,'#263447')
     rect(x+69,y+80,11,2,'#253245')
    }
    if(rnd()<.18){
     for(let n=0;n<9;n++)rect(x+33,y+16+3*n,29,2,'#263044')
     rect(x+30,y+49,36,1,'#a1a8b2')
    }
  }
  g.save();g.translate(w/2,h/2);g.scale(size,size)
  for(let s of both){
    g.save();g.scale(s,1)
    rect(17.5,-21,4.5,42,'#071623a9')
    rect(12.5,-21,.12,42,'#b6d1e7')
    rect(11.9,-21,.45,42,'#ef9435')
    rect(9.72,-21,.12,42,'#b6d1e7')
    rect(15.75,-21,.1,42,'#dbe2df')
    rect(16.72,-21,.11,42,'#dbe2df')
    rect(1.09,8.7,.09,12.3,'#dce6e8')
    rect(1.465,8.7,.26,12.3,'#ff8b27')
    for(let i=0;i<20;i++){
     const y=i*2.11-20.67
     rect(13.63,y,.28,1.05,'#cdd6d8')
     rect(18.13,y,1.96,.16,'#cdd6d8')
     rect(11.33,y,.4,.113,'#f3c987')
     rect(11.52,y+.33,.21,.079,'#dedede')
     rect(11.52,y+.68,.21,.079,'#dedede')
     if(i%2===0)path(g,[14.2,y+.19,14.67,y-.18,15.14,y+.19,15.14,y+.44,14.67,y+.105,14.2,y+.44],'#e7b071',1,true)
    }
    for(let i=0;i<5;i++){
     const y=10+i*2.18
     rect(.99,y,.44,.127,'#dcdfda')
     rect(.93,y+.27,.34,.09,'#dcdfda')
     rect(.93,y+.54,.34,.09,'#dcdfda')
    }
    g.restore()
  }
  rect(-20,-17.99,40,.126,'#bbccd9')
  rect(-20,-17.71,40,.128,'#bbccd9')
  rect(-20,-17.426,40,.373,'#ffad3f')
  for(let i=-20;i<19;i+=.81)path(g,[i,-17.316,i+.265,-17.316,i+.49,-17.129,i+.267,-17.129],'#3d4144',1,true)
  for(let j=0;j<11;j++)rect(-.14,-16.32+j*.792,.28,.533,'#dce6e8')
  const cx=2.56,z=-.35
  for(let j=0;j<6;j++){
   const a=j*TAU/6
   circle(g,cx,z,8.9,'#e59542',.125,a+.089,a+TAU/6-.067)
   circle(g,cx,z,9.223,'#e0e4d4',.058,a+.11,a+TAU/6-.083)
  }
  for(let j=0;j<72;j++){
    const a=j*TAU/72,c=Math.cos(a),s=Math.sin(a),d=j%6===0?.47:.163
    path(g,[cx+c*8.536,z+s*8.536,cx+c*(8.536+d),z+s*(8.536+d)],'#e4d499',.062)
  }
  for(let i=0;i<3;i++){
   const z=13.66+i*.535
   path(g,[-.54,z+.214,0,z-.064,.54,z+.214,.54,z+.442,0,z+.177,-.54,z+.442],'#e6bc6a',1,true)
  }
  geoText(g,'09',0,16.63,1.86,'#cad3d9','Orbit','center',700,.028)
  geoText(g,'FLIGHT DECK',0,17.716,.247,'#c9ccd4','Plex','center',600,.064)
  geoText(g,'KEEP CLEAR',2.54,9.693,.451,'#ffc35a','Plex','center',600,.195)
  g.restore()
  // Thin stochastic scuffs break the uniform machined surface.
  for(let i=0;i<19600;i++){
   const x=rnd()*w,y=rnd()*h,l=rnd()**4*25+1,ang=rnd()*PI
   const c=i%3?'#18293932':'#ffffff19'
   path(g,[x,y,x+Math.cos(ang)*l,y+Math.sin(ang)*l],c,.5+rnd()*.5)
  }
 })
}

const vertex=`
 varying vec2 t;
 varying vec3 p; varying vec2 planar;
 void main(){
   t=uv;
   vec4 q=modelMatrix*vec4(position,1.);
   p=q.xyz;
   vec3 v=cameraPosition-p;
   planar=vec2(dot(v,normalize(modelMatrix[0].xyz)),-dot(v,normalize(modelMatrix[1].xyz)));
   gl_Position=projectionMatrix*viewMatrix*q;
 }`
const fragment=`
 varying vec2 t; varying vec3 p; varying vec2 planar;
 uniform sampler2D plate;
 uniform float interlock;
 float sat(float x){return clamp(x,0.,1.);}
 float s(float x){return x*x;}
 float strip(float d,float width){
   return 1./(1.+s(d/width));
 }
 void main(){
  vec2 xy=(t-.5)*vec2(44.,-42.);
  vec2 ad=abs(xy);
  vec3 albedo=texture2D(plate,t).rgb;
  vec3 V=normalize(cameraPosition-p);
  float f=pow(1.-sat(V.y),3.);
  vec2 px=xy-planar*(5./max(cameraPosition.y-p.y,.01));
  float rim=clamp(min((22.-ad.x)*.28,(21.-ad.y)*.29)+.05,.18,1.);
  float topLights=.63+.17*cos(xy.y*.729)+.21*strip(ad.x-8.,4.);
  vec3 light=vec3(.87,.98,1.15)*topLights*rim;
  light+=vec3(.08,.29,.48)*strip(xy.y+18.,4.);
  vec3 col=albedo*light;
  col*=.70+.11*rim;
  float seam=strip(ad.x-10.3,.24)+strip(ad.x-10.3,1.15)*.35;
  float lead=strip(ad.x-1.9,.2)+strip(ad.x-1.9,.97)*.27;
  col+=vec3(.012,.069,.13)*seam+vec3(.17,.066,.009)*lead*smoothstep(8.,10.,xy.y);
  float ceiling=strip(abs(px.x)-8.1,1.8)*(.27+.67*strip(mod(px.y+4.2,8.4)-4.2,1.64));
  col+=vec3(.41,.68,.88)*ceiling*.45;
  float arc=length(xy-vec2(2.56,-.35));
  col+=vec3(.01,.18,.28)*strip(arc-7.72,.38);
  col+=vec3(.34,.054,.01)*strip(arc-7.72,.61)*interlock;
  float portal=strip(xy.y+18.,6.8)*strip(xy.x,16.);
  float glaze=pow(sat(.89+.11*cos(xy.y*1.3)),4.);
  col+=vec3(.02,.11,.22)*portal*glaze+vec3(.066,.1,.15)*f;
  float grit=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5;
  col*=.92+grit*.075;
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
 }`
export function apron(k){
 const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms:{plate:{value:deckMap()},interlock:{value:0}}})
 k.plane(0,0,0,44,42,mat,top)
 return mat.uniforms
}
