// Run from project root, e.g. node tools/rooms/render.mjs bridge lounge pool:1
// Each argument contains the room ID, action count, optional camera and target,
// output stem, animation time, and action index, separated by colons.
import {existsSync} from 'node:fs'
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium } from 'playwright'
const js=(await build({entryPoints:['tools/rooms/scene.js'],write:false,bundle:true,format:'iife',target:'es2022'})).outputFiles[0].text
const server=createServer(async(req,res)=>{
 try{
 const file=req.url.substring(1)
 if(file===''){res.setHeader('content-type','text/html');res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="style.css"></head><body><canvas id="c"></canvas><script src="scene.js"></script></body></html>');return}
 if(file==='scene.js'){res.setHeader('content-type','text/javascript');res.end(js);return}
 if(!file.match(/^((assets\/[a-z0-9_.-]+)|(style\.css))$/))throw Error()
 res.setHeader('content-type',file.endsWith('.jpg')?'image/jpeg':file.endsWith('.woff2')?'font/woff2':'text/css')
 res.end(await readFile('public/'+file))
 }catch{res.writeHead(404);res.end()}
})
const executablePath=process.env.CHROME||process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)
const browser=await chromium.launch({executablePath,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage']})
try{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const errors=[]
 const page=await browser.newPage({viewport:{width:Number(process.env.W||1152),height:Number(process.env.H||720)}})
 page.on('console',m=>{
  if(m.type()==='error')errors.push(m.text())
  else if(!m.text().includes('ReadPixels'))console.log(m.text().slice(0,1800))
 })
 page.on('pageerror',e=>errors.push(String(e)))
 await page.goto('http://127.0.0.1:'+server.address().port+'/')
 await page.evaluate(()=>document.fonts.ready)
 await page.evaluate(()=>window.spaceReady)
 await mkdir('qa/rooms',{recursive:true})
 const args=process.argv.slice(2)
 if(!args.length)args.push('bridge','lounge','pool:1')
 for(const arg of args){
  const [id,actions,camera,name,t,choice]=arg.split(':')
  const info=await page.evaluate(params=>window.renderRoom(...params),[id,Number(actions||0),camera?.split(',')?.map(Number),Number(t||0),Number(choice||process.env.ACTION||0)])
  console.log(id,info)
  await page.screenshot({path:'qa/rooms/'+(name||id+(actions||''))+'.jpg',quality:94,timeout:45000})
 }
 if(errors.length)throw Error(errors.join('\n'))
}finally{
 await browser.close();server.close()
}
