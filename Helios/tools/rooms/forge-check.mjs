// Run node tools/rooms/forge-check.mjs at project root. Set ROUNDS=0 to skip timing.
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
import {build} from 'esbuild'
const js=(await build({entryPoints:['tools/rooms/forge-test.js'],write:false,bundle:true,format:'iife',target:'es2022'})).outputFiles[0].text
const executablePath=process.env.CHROME||process.env.CHROMIUM_PATH||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)
const browser=await chromium.launch({executablePath,args:['--disable-dev-shm-usage','--disable-gpu']})
try{
 const page=await browser.newPage()
 await page.addScriptTag({content:js})
 const results=await page.evaluate(args=>window.bench(...args),[Number(process.env.ROUNDS??5),process.argv.slice(2)])
 console.table(results)
 const sum=k=>results.reduce((v,r)=>v+(r[k]||0),0)
 console.log(sum('prevVertices')+' -> '+sum('vertices')+' vertices, '+sum('triangles')+' triangles. All expanded streams and bounding spheres identical.')
 console.log(sum('prevMiB').toFixed(2)+' -> '+sum('MiB').toFixed(2)+' MiB of combined geometry buffers.')
 if(sum('current'))console.log('Median totals for batches over 1,300 vertices (ms): '+sum('previous').toFixed(1)+' -> '+sum('current').toFixed(1)+' ('+(100-100*sum('current')/sum('previous')).toFixed(1)+'% less time)')
}finally{await browser.close()}
