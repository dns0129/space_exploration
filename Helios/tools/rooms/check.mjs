// Node tools/rooms/check.mjs uses the ship's own movement and collision code.
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
const run=async()=>{
 const {Deck,shipPoint,localize,rooms,T}=window.roomsTest
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(73,16/9,.03,90)
 const state={visited:new Set(),sound:{cue(){},air(){}},save(){},settings:{}}
 const deck=new Deck(scene,state,{root:{}})
 deck.hall={bounds:[],update(){}}
 const input={dx:0,dy:0,forward:0,side:0,up:0,boost:false}
 const check=(ok,msg)=>{if(!ok)throw Error(msg)}
 const results=[]
 for(const r of rooms.filter(r=>r.s)){
  const {id}=r,start=performance.now()
  deck.go(id)
  const elapsed=Math.round(performance.now()-start)
  const room=deck.cache.get(id)
  const localP=()=>localize(r,deck.pos)
  const can=(x,z)=>{
   const p=shipPoint(r,x,z)
   return deck.can(p.x,p.z)
  }
  check(can(0,5.29),id+' spawn blocked')
  for(let z=5.29;z<7.96;z+=.05)check(can(0,z),id+' threshold blocked')
  check(room.bounds.every(([x0,x1,z0,z1])=>x0<x1&&z0<z1&&[x0,x1,z0,z1].every(Number.isFinite)),id+' invalid collision rectangle')
  const edge=69,width=2*edge+1,h=126
  const grid=new Uint8Array(width*h)

  for(let v=0;v<h;v++)for(let u=0;u<width;u++)if(can((u-edge)/10,(v-62)/10))grid[v*width+u]=1
  const queue=[(62+53)*width+edge]
  grid[queue[0]]=2
  let n=0,reachGlass=false
  while(n<queue.length){
   const i=queue[n++],u=i%width,v=Math.floor(i/width)
   if(v<13)reachGlass=true
   for(const j of [v>0?i-width:-1,v<h-1?i+width:-1,u>0?i-1:-1,u<width-1?i+1:-1]){
    if(grid[j]===1){grid[j]=2;queue.push(j)}
   }
  }
  check(reachGlass,id+' no route towards window')
  let t=1
  const tick=(frames,direction=0)=>{
   for(let n=0;n<frames;n++){
    t+=1/60
    deck.update(1/60,t,{...input,forward:direction},camera)
   }
  }
  tick(1)
  const label=()=>typeof deck.action.label==='function'?deck.action.label():deck.action.label
  check(deck.action,id+' entry action unavailable')
  const first=label()
  const labels=[],feedback=[]
  let triangles=0,clipping=new Map(),outside={x:0,z:0,back:0}
  const isolated=[]
  for(let j=0;j<grid.length;j++)if(grid[j]===1)isolated.push([((j%width)-edge)/10,(Math.floor(j/width)-62)/10])
  const audit=()=>{
   scene.updateMatrixWorld()
   const inv=room.root.matrixWorld.clone().invert()
   let total=0
   const collided=(x,z,y)=>{
    if(!can(x,z)&&!can(x-.065,z)&&!can(x+.065,z)&&!can(x,z-.065)&&!can(x,z+.065))return
    const key=Math.round(x)+' '+Math.round(z)
    if(!clipping.has(key))clipping.set(key,[x,y,z].map(v=>v.toFixed(2)).join('/'))
   }
   room.root.traverseVisible(obj=>{
    check(obj.matrixWorld.elements.every(Number.isFinite),id+' invalid transform')
    if(!obj.isMesh||obj.isSprite)return
    const g=obj.geometry,{position}=g.attributes,index=g.index
    const count=index?.count??position.count
    total+=count/3*(obj.isInstancedMesh?obj.count:1)
    if(obj.material?.transparent||obj.isInstancedMesh)return
    const geomM=inv.clone().multiply(obj.matrixWorld),pts=[]
    for(let i=0;i<position.count;i++){
     const p=new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(geomM)
     check(Number.isFinite(p.x+p.y+p.z),id+' invalid vertex')
     outside.x=Math.max(outside.x,Math.abs(p.x))
     outside.z=Math.max(outside.z,p.z)
     outside.back=Math.max(outside.back,-p.z)
     pts.push(p)
    }
    const at=i=>pts[index?index.getX(i):i]
    for(let i=0;i<count;i+=3){
     const a=at(i),b=at(i+1),c=at(i+2)
     if(Math.max(a.y,b.y,c.y)<1.58||Math.min(a.y,b.y,c.y)>2.26)continue
     for(let y of [1.61,1.64,1.85,2.04,2.22]){
      if((a.y<y&&b.y<y&&c.y<y)||(a.y>y&&b.y>y&&c.y>y))continue
      for(let [p,q] of [[a,b],[b,c],[c,a]]){
       if((p.y>y)===(q.y>y))continue
       const alpha=(y-p.y)/(q.y-p.y)
       collided(p.x+alpha*(q.x-p.x),p.z+alpha*(q.z-p.z),y)
      }
     }
    }
   })
   triangles=Math.max(triangles,Math.round(total))
  }
  audit()
  for(let n=0;n<(id==='conference'?3:2);n++){
   labels.push(label())
   feedback.push(deck.action.run())
   check(feedback[n]?.length>0,id+' no action feedback')
   tick(161)
   check(labels[n]!==label(),id+' action did not change state')
   if(!n)audit()
  }
  check(label()===first,id+' action not reversible')
  if(id==='mess'){
   for(let side of [-1,1]){
    deck.pos.copy(shipPoint(r,side*1.998,1.211))
    tick(1)
    check(deck.action&&label().includes(side<0?'沙拉':'布丁'),id+' side menu unavailable')
    for(let j=0;j<2;j++){
     labels.push(label())
     check(deck.action.run().length>0,id+' side order no feedback')
     tick(153)
     if(!j)audit()
    }
   }
  }
  check(triangles<200000,id+' triangle budget exceeded')
  if(room.water){
   tick(116,1)
   check(deck.swim,id+' swim state not entered '+JSON.stringify(localP()))
   tick(138,1)
   check(!deck.swim,id+' swim state did not exit '+JSON.stringify(localP()))
  }
  check(outside.x<7.5&&outside.z<=7.001&&outside.back<7.18,id+' invalid wall envelope '+JSON.stringify(outside))
  check(!isolated.length,id+' isolated cells '+JSON.stringify(isolated))
  check(!clipping.size,id+' geometry too close to eye '+[...clipping.values()].join(', '))
  results.push({id,ms:elapsed,walkArea:n/100,triangles,actions:labels})
 }
 return results
}
const bundle=await build({stdin:{contents:`import * as T from 'three'
 import {Deck,shipPoint,localize} from './src/walk.js'
 import {rooms} from './src/location.js'
 window.roomsTest={Deck,shipPoint,localize,rooms,T}`,resolveDir:process.cwd()},bundle:true,format:'iife',platform:'browser',write:false,target:'es2022'})
const executablePath=process.env.CHROME||process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)
const browser=await chromium.launch({executablePath,args:['--disable-dev-shm-usage','--disable-gpu']})
try{
 const page=await browser.newPage()
 await page.route('http://rooms.test/**',route=>{
  const name=new URL(route.request().url()).pathname
  if(name==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-CN"></html>'})
  if(/^\/assets\/[\w.-]+$/.test(name))return route.fulfill({path:resolve('public'+name)})
  return route.abort()
 })
 await page.goto('http://rooms.test/')
 await page.addScriptTag({content:bundle.outputFiles[0].text})
 const data=await page.evaluate(run)
 for(const r of data)console.log(JSON.stringify(r))
}finally{await browser.close()}
