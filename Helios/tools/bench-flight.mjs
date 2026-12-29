// Reproducible, single-browser rendering cost samples. Run from project root with
// npm run dev active, then node tools/bench-flight.mjs. No production entrypoint hooks.
import { build } from 'esbuild'
import { chromium } from 'playwright'

const url=process.env.URL || 'http://127.0.0.1:3000/'
const width=Number(process.env.W || 960),height=Number(process.env.H || 540)
const high=Number(process.env.QUALITY || 0)
const opts={
  compact:!!process.env.COMPACT,
  normalCadence:!!process.env.NATURAL_REFRESH,
  cpu:!!process.env.CPU_CANVAS,
  nomip:!!process.env.NO_MIP_SCREENS,
  small:Number(process.env.MFD || 0),
  simple:!!process.env.LITE_SHADER,
  geometry:!!process.env.LITE_GEOMETRY,
  cheapColor:!!process.env.DIRECT_SRGB
}
const frames=Number(process.env.FRAMES || 4)
const modes=(process.env.MODES || 'full,space,sky,earth,relay,bridge,refresh,static,aniso1,bilinear,half,full').split(',')
const entry=`
import * as T from 'three'
import {cockpit,eye} from './src/bridge.js'
import {lighting} from './src/forge.js'
import {Flight} from './src/flight.js'
import {Space} from './src/space.js'
import {earth} from './src/flight.js'
window.deps={T,cockpit,eye,lighting,Flight,Space,earth}
`
const code=(await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022'})).outputFiles[0].text
const browser=await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--disable-background-timer-throttling']})
try{
  const page=await browser.newPage({viewport:{width,height}})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',error=>errors.push(error.message))
  await page.route('**/bench-flight.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><link rel="stylesheet" href="style.css"><body><canvas id="world"></canvas>'}))
  await page.goto(new URL('bench-flight.html',url).href)
  await page.addScriptTag({content:code})
  const init=await page.evaluate(async ({width,height,high,opts})=>{
    if(opts.cpu){
      const original=HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext=function(type,args,...other) {
        if(type==='2d')args={...args,willReadFrequently:true}
        return original.call(this,type,args,...other)
      }
    }
    const {T,cockpit,eye,lighting,Flight,Space,earth}=window.deps
    const times={}
    let t=performance.now()
    const mark=k=>{const end=performance.now();times[k]=+(end-t).toFixed(2);t=end}
    const renderer=new T.WebGLRenderer({canvas:document.querySelector('#world'),antialias:false,powerPreference:'high-performance'})
    renderer.setSize(width,height,false);renderer.autoClear=false
    renderer.info.autoReset=false
    const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info')
    const gpu=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown'
    const pixel=new Uint8Array(4)
    const sync=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    mark('context')
    const f=new Flight()
    const cam=new T.PerspectiveCamera(65,width/height,.027,600);cam.position.copy(eye)
    const ship=new T.Scene()
    let finish
    const ready=new Promise(r=>{finish=r})
    const space=new Space(renderer,high,f,p=>{if(p>=1)finish()})
    mark('space')
    const bridge=cockpit(opts.compact);ship.add(bridge.root)
    if(opts.geometry){
      const low=new T.SphereGeometry(1,64,40)
      for(const {planet,atmo} of space.bodies.values()){
        planet.geometry=low;atmo.geometry=low
      }
    }
    if(opts.simple || opts.cheapColor){
      const changed=new Set()
      for(const scene of [ship,space.scene])scene.traverse(o=>{
        const m=o.material
        if(!m?.isShaderMaterial||changed.has(m))return
        changed.add(m)
        if(opts.simple && m.uniforms.grit){
          m.fragmentShader=`varying vec3 p,n;varying vec4 coat;uniform vec3 sun;
            void main(){
              vec3 N=normalize(n);
              vec3 V=normalize(cameraPosition-p);
              float f=pow(1.-clamp(dot(V,N),0.,1.),3.);
              vec3 c=coat.w<0.?coat.rgb*min(-coat.w,1.42)
                :coat.rgb*(vec3(.27,.36,.48)+vec3(1.,.86,.7)*max(dot(N,sun),0.)+.22*N.y)+vec3(.33,.63,1.)*(.14+f)*coat.w;
              gl_FragColor=vec4(c,1.);
            }`
        }else if(opts.cheapColor&&!m.transparent){
          m.fragmentShader=m.fragmentShader.replace('#include <colorspace_fragment>','')
            .replace('sRGBTransferEOTF(vec4(max(col,vec3(.0)),1.))','vec4(max(col,vec3(.0)),1.)')
            .replace('sRGBTransferEOTF(vec4(max(vec3(0.),v),1.)).rgb','max(vec3(0.),v)')
        }
      })
    }
    for(const {t} of bridge.screens){
      if(opts.small && opts.small!==t.image.width){
        t.image.width=opts.small;t.image.height=opts.small*.5
        t.image.getContext('2d').scale(opts.small/1024,opts.small/1024)
      }
      if(opts.nomip){
        t.generateMipmaps=false;t.minFilter=T.LinearFilter;t.anisotropy=1
      }
    }
    mark('bridge')
    await ready
    await document.fonts.ready
    mark('maps')
    lighting.sun.copy(f.pos).negate().normalize()
    let frame=0
    const refresh=(time,budget=3)=>{
      const start=budget===1?frame%3:0
      for(let i=start;i<start+budget;i++)bridge.screens[i].refresh(f,time,!opts.normalCadence)
    }
    refresh(0)
    mark('firstDraw2d')
    const paintSpace=time=>space.render(renderer,cam.quaternion,cam,time)
    const paintShip=()=>{renderer.clearDepth();renderer.render(ship,cam)}
    renderer.clear()
    paintSpace(0);sync();mark('firstSpace')
    paintShip();sync();mark('firstShip')
    const maps=new Set([...Object.values(space.cache),...bridge.screens.map(s=>s.t)])
    ship.traverse(o=>{if(o.material?.map)maps.add(o.material.map)})
    space.scene.traverse(o=>{if(o.material?.map)maps.add(o.material.map)})
    const data=[...maps].map(tex=>({tex,aniso:tex.anisotropy,min:tex.minFilter,mip:tex.generateMipmaps}))
    const reset=(mode)=>{
      const scale=mode.startsWith('half')?.5:1
      if(renderer.domElement.width!==width*scale)renderer.setSize(width*scale,height*scale,false)
      for(const {tex,aniso,min,mip} of data){
        const target=['aniso1','bilinear'].includes(mode)?1:aniso
        const filter=mode==='bilinear'?T.LinearFilter:min
        if(tex.anisotropy!==target||tex.minFilter!==filter){
          tex.anisotropy=target;tex.minFilter=filter
          tex.generateMipmaps=mode==='bilinear'?false:mip
          tex.needsUpdate=true
        }
      }
      for(const o of space.scene.children)o.visible=true
      for(const obj of space.bodies.values())obj.group.visible=true
    }
    const draw=(mode)=>{
      frame++
      const t=frame*.07
      renderer.info.reset()
      renderer.clear()
      if(['full','space','static','half','aniso1','bilinear','one','halfstatic','halfone'].includes(mode))paintSpace(t)
      else if(['sky','earth','relay'].includes(mode)){
        for(const obj of space.scene.children){
          obj.visible=(mode==='sky' && [space.sky,space.stars].includes(obj))
            || (mode==='earth' && obj===space.bodies.get(earth).group)
            || (mode==='relay' && obj===space.relay.root)
        }
        renderer.render(space.scene,space.cam)
      }
      if(['full','half','refresh','aniso1','bilinear'].includes(mode))refresh(t)
      if(['one','halfone'].includes(mode))refresh(t,1)
      if(['full','half','bridge','refresh','static','aniso1','bilinear','one','halfstatic','halfone'].includes(mode))paintShip()
    }
    window.runCase=(mode,count)=>{
      reset(mode)
      draw(mode);sync()
      let ts=[],cpu=0
      for(let i=0;i<count;i++){
        const start=performance.now()
        draw(mode)
        const submitted=performance.now()
        sync()
        ts.push(+(performance.now()-start).toFixed(2))
        cpu+=submitted-start
      }
      const sorted=[...ts].sort((a,b)=>a-b)
      const median=+(sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2]+sorted[sorted.length/2-1])/2).toFixed(2)
      const {calls,triangles,points}=renderer.info.render
      return {mode,median,cpu:+(cpu/count).toFixed(2),ts,calls,triangles,points,textures:renderer.info.memory.textures}
    }
    return {gpu,times,maps:data.map(({tex})=>[tex.image?.width,tex.image?.height])}
  },{width,height,high,opts})
  console.log(JSON.stringify({width,height,high,frames,opts,...init}))
  for(const mode of modes){
    const r=await page.evaluate(([m,n])=>window.runCase(m,n),[mode,frames])
    console.log(JSON.stringify(r))
  }
  if(errors.length)throw new Error(errors.join('\n'))
}finally{await browser.close()}
