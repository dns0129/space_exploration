import {asset,V,$,path,circle,geoText,TAU,PI,clamp,format,pad,random} from './common.js'
import {bodies,approach,AU} from './flight.js'
// The chart uses a compressed orbital schematic. Distances in the readout use simulation coordinates.
const layout=[
 [.206,.71,8],[.335,-1.30,12],[.467,2.35,16],[0,0,7],
 [.592,-2.43,11],[.699,.241,28],[0,0,8],[.81,1.38,20],[.94,3.37,16],[1.035,-.84,17]
]
const orbit=(r,a)=>[(Math.cos(a)*.976+Math.sin(a)*.154)*r,(-Math.cos(a)*.224+Math.sin(a)*.653)*r]
const anchor=layout.map(([r,a])=>orbit(r,a))
anchor[3]=[anchor[2][0]-.196,anchor[2][1]-.18]
anchor[6]=[anchor[5][0]+.095,anchor[5][1]+.243]
const cache=new Map()
// This is the frame order in the baked sheet, independent of the route list.
const atlasIds=['mercury','venus','earth','moon','mars','jupiter','io','saturn','uranus','neptune']
const atlasFile='planet-atlas.webp'
let atlasStarted=false,atlasPending=false
function loadAtlas(){
 if(atlasStarted)return
 atlasStarted=true
 if(window.__files&&!window.__files[atlasFile])return
 atlasPending=true
 const image=new Image()
 image.decoding='async'
 image.onload=()=>{
  if(image.naturalWidth===1100&&image.naturalHeight===440){
   atlasIds.forEach((id,i)=>{
    const g=portraitCanvas(220)
    g.drawImage(image,i%5*220,Math.floor(i/5)*220,220,220,0,0,220,220)
    cache.set(id,g.canvas)
   })
  }
  atlasPending=false
  paintAll()
 }
 image.onerror=()=>{atlasPending=false;paintAll()}
 image.src=asset(atlasFile)
}
// Both intermediate canvases exchange pixel buffers with JS. Keep the first
// chart opening from synchronously reading ten planetary textures off the GPU.
function portraitCanvas(w,h=w){
 const el=document.createElement('canvas')
 el.width=w;el.height=h
 return el.getContext('2d',{willReadFrequently:true})
}
function portrait(b){
 if(cache.has(b.id))return cache.get(b.id)
 const size=220,cv=portraitCanvas(size),half=size/2
 const body=new Image()
 const t=portraitCanvas(480,240)
 cache.set(b.id,cv.canvas)
 const sphere=(a=1)=>{
   const gradient=cv.createRadialGradient(half*.58,half*.64,0,half*.75,half*.69,half*1.27)
   gradient.addColorStop(0,b.color);gradient.addColorStop(.54,b.color);gradient.addColorStop(.97,'#000207');gradient.addColorStop(1,b.color)
   circle(cv,half,half,half-2,gradient,1,0,TAU,true)
 }
 sphere()
 body.onload=()=>{
   t.drawImage(body,0,0,480,240)
   const im=t.getImageData(0,0,480,240).data,out=cv.createImageData(size,size)
   for(let y=0;y<size;y++)for(let x=0;x<size;x++){
     const nx=(x-half)/half,ny=(y-half)/half,r=nx*nx+ny*ny
     if(r>=1)continue
     const z=Math.sqrt(1-r)
     const col=(Math.floor((.77+Math.atan2(nx,z)/TAU)*480))%480,row=Math.floor((.5+Math.asin(ny)/PI)*240)
     const idx=(x+y*size)*4,k=(row*480+col)*4
     const bright=.089+1.19*Math.pow(Math.max(-.66*nx-.39*ny+z*.6,0),.51),halo=.44*Math.pow(1-z,3.3)
     for(let j=0;j<3;j++)out.data[idx+j]=im[k+j]*bright+halo*[116,170,248][j]+(b.id==='earth'?bright*[8,28,75][j]:0)
     out.data[idx+3]=255
   }
   cv.putImageData(out,0,0)
   for(const el of document.querySelectorAll('[data-orb="'+b.id+'"]'))el.getContext('2d').drawImage(cv.canvas,0,0)
 }
 body.src=asset(b.file)
 return cv.canvas
}
function orb(b){
 return `<span class="orb ${b.rings?'ringed':''}" style="--body:${b.color};--tilt:${b.tilt}deg"><canvas data-orb="${b.id}" width="220" height="220"></canvas></span>`
}
function paintAll(){
 for(const el of document.querySelectorAll('[data-orb]')){
  const b=bodies.find(v=>v.id===el.dataset.orb)
  if(el.dataset.painted)continue
  const g=el.getContext('2d')
  if(atlasPending){
   circle(g,110,110,106,b.color,1,0,TAU,true)
   continue
  }
  g.clearRect(0,0,220,220)
  g.drawImage(portrait(b),0,0)
  el.dataset.painted='1'
 }
}
const fields=random(771)
const field=Array.from({length:920},()=>[fields(),fields(),.15+fields()**5,fields()])
export class Chart{
 constructor(state,act){this.s=state;this.act=act;loadAtlas()}
 attach(el){
  this.el=el;const s=this.s
  el.innerHTML=`<div id="plot"><canvas id="lines"></canvas><div id="solar">太阳</div>${bodies.map((b,i)=>`<button class="blip" data-act="select:${b.id}" aria-label="${b.name}" style="--r:${layout[i][2]}px">${orb(b)}<span>${b.name}</span></button>`).join('')}
    <div class="legend"><i></i> 所在天体 <i></i> 跃迁目标</div><small class="note">轨道距离已压缩</small></div><div id="target"></div><div class="destinations">${bodies.map((b,i)=>`<button data-act="select:${b.id}"><kbd>${(i+1)%10}</kbd>${b.name}</button>`).join('')}</div>`
  this.plot=$('#plot');this.c=$('#lines');this.size=[0,0]
  this.last=-1;this.select(s.selection)
 }
 detach(){this.el=null;this.plot=null;this.c=null}
 select(b){
  const s=this.s,f=s.flight
  s.selection=b
  if(!this.el)return
  const id=bodies.indexOf(b),dist=approach(b).pos.distanceTo(f.pos)
  const home=f.focus===b
  $('#target').innerHTML=`<div class="worldArt">${orb(b)}</div><div class="targetLine"><span>SOL / ${pad(id+1)}</span>${s.log.has(b.id)?'<span>●　已到访</span>':''}</div>
  <div class="targetTitle"><strong>${b.name}</strong><span>${b.en}</span></div>
  <p>${b.descr}</p>
  <div class="readout"><div><span>半径</span><b>${format(b.r)} KM</b></div>
  <div><span>航程</span><b>${dist>3000000?format(dist/AU,3)+' AU':format(dist)+' KM'}</b></div>
  <div><span>抵达高度</span><b>${format(approach(b).pos.distanceTo(b.p)-b.r)} KM</b></div></div>
  <button id="jump" data-act="jump"><span>${home?'重返观测点':'启动跃迁引擎'}</span><kbd>J</kbd></button>`
  for(const button of this.el.querySelectorAll('[data-act^="select"]')){
    const id=button.dataset.act.slice(7)
    button.classList.toggle('current',id===f.focus.id);button.classList.toggle('chosen',id===b.id)
    button.setAttribute('aria-pressed',String(b.id===id))
  }
  this.last=-1
  paintAll()
 }
 draw(t){
  if(!this.el||t-this.last<.048&&t>=this.last)return
  const s=this.s
  this.last=t
  const w=this.plot.clientWidth,h=this.plot.clientHeight
  if(!w||!h)return
  const cx=w*.49,cy=h*.502,scale=Math.min(w*.462,h*.655)
  const point=([x,y])=>[cx+x*scale,cy+y*scale]
  const dpr=Math.min(devicePixelRatio,2)
  if(this.size[0]!==w||this.size[1]!==h){
    this.c.width=w*dpr;this.c.height=h*dpr
    this.size=[w,h]
    this.el.querySelectorAll('.blip').forEach((el,i)=>{
     const [x,y]=point(anchor[i])
     el.style.left=x+'px';el.style.top=y+'px';el.style.setProperty('--s',clamp(scale/326,.53,1.5))
    })
    $('#solar').style.left=cx+'px';$('#solar').style.top=cy+'px'
  }
  const g=this.c.getContext('2d')
  g.setTransform(dpr,0,0,dpr,0,0)
  g.clearRect(0,0,w,h)
  for(let [a,b,r,c] of field){
    g.fillStyle='rgba(191,224,255,'+(.07+c*.42)+')';g.fillRect(a*w,b*h,r*1.3,r*1.3)
  }
  const [u,v]=point(anchor[bodies.indexOf(s.flight.focus)]),[x,y]=point(anchor[bodies.indexOf(s.selection)])
  for(const [i,[r]] of layout.entries()){
    if(!r){
      const [x0,y0]=point(anchor[i-1]),[x1,y1]=point(anchor[i])
      g.save();g.setLineDash([3,5]);path(g,[x0,y0,x1,y1],'#798a9d94',1);g.restore()
      continue
    }
    const pts=[];for(let k=0;k<=150;k++)pts.push(...point(orbit(r,k*TAU/150)))
    path(g,pts,s.selection===bodies[i]?'#ffbe705e':'#8ecfe633',.95)
  }
  g.save()
  g.beginPath();g.moveTo(u,v)
  g.quadraticCurveTo((u+x)*.5,(v+y)*.5-Math.abs(x-u)*.21,x,y)
  g.setLineDash([4,6]);g.lineDashOffset=-t*15;g.strokeStyle='#ffd18a';g.lineWidth=1.4;g.stroke()
  g.restore()
 }
}

