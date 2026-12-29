// Compare idle rendering, cached layers and forced refresh cost at a fixed pose.
// Run with the dev server running. Example: W=960 H=540 FRAMES=8 node tools/bench-cache.mjs
import {build} from 'esbuild'
import {chromium} from 'playwright'
const url=process.env.URL || 'http://127.0.0.1:3000/'
const width=Number(process.env.W||960),height=Number(process.env.H||540)
const n=Number(process.env.FRAMES||6)
const modes=(process.env.MODES||'full,bg,fg,layers,mfd,still,relay,rebuild,rebuildMfd,actual,full').split(',')
const body=process.env.WORLD||'earth'
const entry=`
import * as T from 'three'
import {cockpit,eye} from './src/bridge.js'
import {lighting} from './src/forge.js'
import {Flight,byId} from './src/flight.js'
import {Space} from './src/space.js'
import {FrameCache} from './src/frame-cache.js'
window.deps={T,cockpit,eye,lighting,Flight,byId,Space,FrameCache}
`
const code=(await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'iife',target:'es2022'})).outputFiles[0].text
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']})
try{
  const page=await browser.newPage({viewport:{width,height}})
  const errors=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/bench-cache.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><link rel="stylesheet" href="style.css"><body><canvas id="world"></canvas>'}))
  await page.goto(new URL('bench-cache.html',url).href)
  await page.addScriptTag({content:code})
  const initial=await page.evaluate(async({width,height,body})=>{
    const {T,cockpit,eye,lighting,Flight,byId,Space,FrameCache}=window.deps
    const renderer=new T.WebGLRenderer({canvas:document.querySelector('#world'),alpha:true,antialias:false,stencil:false})
    renderer.setSize(width,height,false)
    renderer.autoClear=false
    renderer.info.autoReset=false
    const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info')
    const gpu=info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unknown'
    const pixel=new Uint8Array(4)
    const fence=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    const pixels=()=>{const a=new Uint8Array(4*width*height);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,a);return a}
    const f=new Flight()
    f.place(byId[body])
    const space=new Space(renderer,0,f)
    space.prepare(f.focus)
    const bridge=cockpit(true),ship=new T.Scene()
    ship.add(bridge.root)
    const cache=new FrameCache(renderer,space,ship,bridge)
    const cam=new T.PerspectiveCamera(65,width/height,.035,640)
    cam.position.copy(eye)
    const startWait=performance.now()
    while(Object.values(space.cache).some(t=>!t.image?.width)){
      if(performance.now()-startWait>15000)throw Error('Texture load timeout')
      await new Promise(r=>setTimeout(r,30))
    }
    await document.fonts.ready
    const mfdMaps=bridge.screens.map(s=>s.t)
    for(const screen of bridge.screens)screen.refresh(f,0,true)
    ship.traverse(o=>{if(mfdMaps.includes(o.material?.map))o.layers.set(8)})
    space.relay.root.traverse(o=>o.layers.set(7))
    const quad=new T.PlaneGeometry(2,2)
    const quadCam=new T.Camera()
    const layer=(alpha=false)=>{
      const tex=new T.FramebufferTexture(width,height)
      const mat=new T.ShaderMaterial({
        uniforms:{img:{value:tex}},
        vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:'uniform sampler2D img;varying vec2 v; void main(){gl_FragColor=texture2D(img,v);}',
        transparent:alpha,depthTest:false,depthWrite:false,
        blending:alpha?T.CustomBlending:T.NoBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor
      })
      const scene=new T.Scene(),mesh=new T.Mesh(quad,mat)
      mesh.frustumCulled=false
      scene.add(mesh)
      return {save:()=>renderer.copyFramebufferToTexture(tex),draw:()=>renderer.render(scene,quadCam)}
    }
    const bg=layer(),fg=layer(true),still=layer()
    const clear=alpha=>{renderer.setClearColor(0,alpha);renderer.clear()}
    const setSun=()=>lighting.sun.copy(f.pos).negate().normalize().applyQuaternion(f.rot.clone().invert())
    const bakeBG=t=>{
      clear(1)
      space.cam.layers.set(0)
      space.render(renderer,cam.quaternion,cam,t)
      bg.save()
    }
    const paintRelay=t=>{
      space.cam.layers.set(7)
      space.relay.move(t,f.pos)
      renderer.render(space.scene,space.cam)
    }
    const bakeFG=()=>{
      clear(0)
      setSun()
      cam.layers.set(0)
      renderer.render(ship,cam)
      fg.save()
    }
    const paintMFD=()=>{
      cam.layers.set(8)
      renderer.render(ship,cam)
    }
    const paintShip=()=>{
      renderer.clearDepth()
      setSun()
      cam.layers.enableAll()
      renderer.render(ship,cam)
    }
    const drawSpace=t=>{
      space.cam.layers.enableAll()
      space.render(renderer,cam.quaternion,cam,t)
    }
    const paintFull=t=>{
      clear(1)
      drawSpace(t)
      paintShip()
    }
    function paint(mode,t){
      renderer.info.reset()
      if(mode==='rebuild') {bakeBG(t);bakeFG()}
      if(mode==='rebuildMfd'||mode==='mfd')bridge.screens[0].refresh(f,t,true)
      if(mode==='actual'){
        clear(1)
        setSun()
        cam.layers.enableAll()
        space.cam.layers.enableAll()
        cache.render(cam,t,.1)
      }else if(mode==='still'||mode==='rebuildMfd'){
        if(mode==='rebuildMfd'){paintFull(t);still.save()}
        else {clear(1);still.draw()}
      }else if(mode==='relay'){
        clear(1);bg.draw();paintRelay(t)
      }else if(mode==='full')paintFull(t)
      else{
        clear(1)
        if(mode==='fg')drawSpace(t)
        else {bg.draw();paintRelay(t)}
        if(mode==='bg')paintShip()
        else {fg.draw();renderer.clearDepth();paintMFD()}
      }
    }
    const referenceTime=0
    paintFull(referenceTime)
    fence()
    const reference=pixels()
    still.save()
    bakeBG(referenceTime)
    bakeFG()
    const compare=mode=>{
      paint(mode,referenceTime)
      const a=pixels()
      let sum=0,max=0,large=0
      for(let i=0;i<a.length;i+=4){
        const error=Math.max(Math.abs(a[i]-reference[i]),Math.abs(a[i+1]-reference[i+1]),Math.abs(a[i+2]-reference[i+2]))
        sum+=error;max=Math.max(max,error)
        if(error>4)large++
      }
      return {meanMaxChannelError:+(sum/(width*height)).toFixed(4),max,changedPixels:large}
    }
    const accuracy=Object.fromEntries(['bg','fg','layers','still','actual'].map(m=>[m,compare(m)]))
    window.bench=(mode,n)=>{
      paint(mode,0)
      fence()
      const samples=[]
      for(let j=0;j<n;j++){
        const begin=performance.now()
        paint(mode,(j+1)/10)
        fence()
        samples.push(+(performance.now()-begin).toFixed(2))
      }
      const sorted=samples.slice().sort((a,b)=>a-b)
      const median=(sorted[Math.floor(n/2)]+sorted[Math.floor((n-1)/2)])*.5
      const {calls,triangles,points}=renderer.info.render
      return {mode,ms:+median.toFixed(2),samples,calls,triangles,points}
    }
    return {gpu,width,height,body,alpha:gl.getContextAttributes().alpha,accuracy}
  },{width,height,body})
  console.log(JSON.stringify(initial))
  for(const mode of modes)console.log(JSON.stringify(await page.evaluate(([mode,n])=>window.bench(mode,n),[mode,n])))
  if(errors.length)throw new Error(errors.join('\n'))
}finally{await browser.close()}
