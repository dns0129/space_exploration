import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve, extname, sep} from 'node:path'
const dev=process.argv.includes('--dev'), root=resolve(dev?'public':'dist'), port=Number(process.env.PORT || 3000)
const types={'.webp':'image/webp','.html':'text/html; charset=UTF-8','.js':'text/javascript; charset=UTF-8','.css':'text/css; charset=UTF-8','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.mp3':'audio/mpeg','.woff2':'font/woff2','.txt':'text/plain; charset=UTF-8'}
createServer(async(req,res)=>{
  try{
    const page=decodeURIComponent(new URL(req.url,'http://local/').pathname)
    const file=resolve(root,'.'+(page==='/'?'/index.html':page))
    if(!file.startsWith(root+sep)||!types[extname(file)]) throw Error()
    let data
    if(dev&&page==='/app.js'){
      const {build}=await import('esbuild')
      data=(await build({entryPoints:['src/main.js'],write:false,bundle:true,define:{__DEV__:'true'},format:'iife',target:'es2022'})).outputFiles[0].contents
    }else data=await readFile(file)
    res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':'no-cache','Content-Length':data.length,'X-Content-Type-Options':'nosniff'})
    res.end(data)
  }catch(e){ if(e.errors)console.error(e);res.writeHead(404); res.end('Not found') }
}).listen(port,'0.0.0.0',()=>console.log('HELIOS • '+(dev?'development':'release')+' • '+port))
