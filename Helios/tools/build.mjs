import {build} from 'esbuild'
import {cp, mkdir, readFile, writeFile, readdir} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
await mkdir('builds',{recursive:true})
await cp('public','dist',{recursive:true})
const js=(await build({entryPoints:['src/main.js'],write:false,bundle:true,minify:true,charset:'utf8',format:'iife',target:'es2022',legalComments:'inline'})).outputFiles[0].text
await writeFile('dist/app.js',js)
const media={}
for(const file of await readdir('public/assets')){
  const type=file.endsWith('.webp')?'image/webp':file.endsWith('.mp3')?'audio/mpeg':file.endsWith('.jpg')?'image/jpeg':file.endsWith('.woff2')?'font/woff2':null
  if(type) media[file]='data:'+type+';base64,'+(await readFile('public/assets/'+file)).toString('base64')
}
const style=(await readFile('public/style.css','utf8')).replaceAll(/assets\/([\w\-.]+\.woff2)/g,(_,file)=>media[file])
for(const file of Object.keys(media))if(file.endsWith('woff2')) delete media[file]
const html=(await readFile('public/index.html','utf8')).replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+style+'</style>').replace('<script src="app.js"></script>',()=>'<script>window.__files='+JSON.stringify(media)+';'+js+'<\/script>')
const licenses=await readFile('public/CREDITS.txt','utf8')
await writeFile('builds/Helios.html',html+'\n<!--\n'+licenses.replaceAll('-->','→')+'\n-->')
console.log('Standalone HTML • '+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB')
execFileSync('zip',['-q','-j','-FS','builds/Helios-offline.zip','builds/Helios.html','public/CREDITS.txt','README.md'])
