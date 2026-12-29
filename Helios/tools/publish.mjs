import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {copyFile,cp,mkdir,open,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
const output=resolve(process.argv[2]||'builds/site')
await mkdir(output,{recursive:true})
const archive=join(output,'Helios-Expedition.zip')
const f=await open(archive,'w')
try {
  for(const part of ['00','01','02','03'])await f.writeFile(await readFile('release/Expedition.part'+part))
}finally{await f.close()}
const digest=(await readFile('release/SHA256SUMS.txt','utf8')).split('\n').find(l=>l.endsWith('  Helios-Expedition.zip')).split(' ')[0]
const hash=createHash('sha256')
for await(const chunk of createReadStream(archive))hash.update(chunk)
if(hash.digest('hex')!==digest)throw Error('Expedition archive checksum mismatch')
execFileSync('unzip',['-tq',archive])
execFileSync('unzip',['-qo',archive,'Helios-Guide.png','Helios-Atlas.html','Helios.mp4','models/*','-d',output])
await cp('dist',output,{recursive:true})
for(const path of ['builds/Helios-offline.zip','release/Helios-Models.zip','release/Helios-Tour.mp4'])await copyFile(path,join(output,path.split('/')[1]))
