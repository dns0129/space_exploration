// Re-render a sequence directly inside the game's WebGL engine.
// "node tools/cinema.mjs contact", or "node tools/cinema.mjs render [startID] [endID]".
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {clips,frames,fps} from './edit.js'
const mode=process.argv[2]||'contact',video=mode==='render'
const W=Number(process.env.W||(video?1440:720)),H=Number(process.env.H||(video?640:320))
const script=(await build({entryPoints:['tools/cine-view.js'],minify:true,write:false,bundle:true,format:'iife',target:'es2022'})).outputFiles[0].text
const out=process.env.OUT||(video?'local/movie/frames':'qa/frames')
await mkdir(out,{recursive:true})
const err=[]
const program=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']})
try{
 const p=await program.newPage({viewport:{width:W,height:H},deviceScaleFactor:1})
 p.on('console',m=>{
  if(m.text().includes('ReadPixels'))return
  if(m.type()==='error')err.push(m.text())
  if(!m.text().includes('software WebGL'))console.log(m.text().slice(0,700))
 })
 p.on('pageerror',e=>{err.push(e);console.error(e)})
 await p.route('http://cinema.test/**',async route=>{
   const file=new URL(route.request().url()).pathname
   if(file==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><link rel="stylesheet" href="style.css"><body><script src="cine.js"></script></body></html>'})
   if(file==='/cine.js')return route.fulfill({contentType:'text/javascript',body:script})
   return route.fulfill({path:'public'+file})
 })
 await p.goto('http://cinema.test/')
 console.log('Optics',await p.evaluate(()=>window.init()))
 const t0=Date.now()
 let n=0
 async function capture(time,id,caption=true){
   const bytes=await p.evaluate(([time,caption])=>window.expose(time,caption),[time,caption])
   if(err.length)throw err[0]
   await writeFile(out+'/'+id+'.jpg',Buffer.from(bytes.split(',')[1],'base64'))
   n++
   if(!video||n%24===0)console.log(new Date().toISOString().slice(11,19),id,'frame '+n,(1e-3*(Date.now()-t0)/n).toFixed(3)+'s each')
 }
 if(video){
   const from=Number(process.env.FIRST_FRAME ?? (clips.find(k=>k.id===process.argv[3])?.time*fps||0))
   const through=clips.find(k=>k.id===process.argv[4])
   const to=through?(through.time+through.length)*fps:frames
   for(let i=from;i<to;i++)await capture(i/fps,String(i).padStart(5,'0'))
 }else if(mode==='contact'){
   const only=process.argv.slice(3)
   for(const [idx,k] of clips.entries()){
     if(only.length&&!only.includes(k.id))continue
     const times=process.env.US?process.env.US.split(',').map(Number):[.075,.56,.945]
     for(const [j,t] of times.entries()){
       await capture(k.time+t*k.length,String(idx).padStart(2,'0')+'-'+k.id+j)
     }
   }
 }else for(const s of process.argv.slice(3))await capture(+s,s,false)
}finally{await program.close()}

