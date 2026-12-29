import {chromium} from 'playwright'
import {build} from 'esbuild'
import {mkdir,writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import validator from 'gltf-validator'
const js=(await build({entryPoints:['tools/models.js'],bundle:true,format:'iife',write:false,target:'es2022'})).outputFiles[0].text
const out='builds/models'
await mkdir(out,{recursive:true})
await mkdir('qa/models',{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
 const page=await browser.newPage()
 const errors=[]
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('http://fleet.test/**',route=>{
   const path=new URL(route.request().url()).pathname
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="style.css"><body></body>'})
   return route.fulfill({path:'public'+path})
 })
 await page.goto('http://fleet.test/')
 await page.addScriptTag({content:js})
 for(const name of ['Helios','Shuttle','Dawn']){
   const {data,after}=await page.evaluate(name=>window.encode(name),name)
   const bytes=Buffer.from(data,'base64')
   const r=await validator.validateBytes(new Uint8Array(bytes),{uri:name+'.glb',maxIssues:50})
   const {numErrors,numWarnings,messages}=r.issues
   console.log(name,bytes.length,after,{numErrors,numWarnings},messages.slice(0,3))
   if(numErrors||numWarnings||errors.length)throw Error('Invalid export '+name+' '+JSON.stringify(errors))
   const still=await page.evaluate(()=>window.inspectModel())
   await writeFile('qa/models/'+name+'.jpg',Buffer.from(still,'base64'))
   await writeFile(out+'/'+name+'.glb',bytes)
 }
}finally{await browser.close()}
