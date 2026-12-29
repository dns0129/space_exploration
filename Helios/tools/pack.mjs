// Distribute only finished work. Development caches and original sound takes stay local.
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdir,mkdtemp,rename,rmdir,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=join(root,'builds')
const src=['src','public','tests','tools','README.md','package.json','package-lock.json','.gitignore']
const models=['Helios','Dawn','Shuttle']
const glb=models.map(name=>'models/'+name+'.glb')
const game='Helios.html',extras=['Helios-Guide.png','Helios-Atlas.html','Helios.mp4','Helios.jpg']
const list=[game,...extras,'Helios-Tour.mp4',...glb]
await mkdir(out,{recursive:true})
const temp=await mkdtemp(join(out,'.pack-'))
function add(archive,cwd,paths,flags=[]){
 execFileSync('zip',['-X','-q',...flags,archive,...paths],{cwd,stdio:'inherit'})
}
async function pack(suffix,put,doc=true){
 const name='Helios-'+suffix+'.zip',file=join(temp,name)
 put(file)
 if(doc)add(file,root,['README.md','public/CREDITS.txt'],['-j'])
 execFileSync('unzip',['-tq',file],{stdio:'inherit'})
 await rename(file,join(out,name))
 list.push(name)
}
await pack('source',file=>add(file,dirname(root),src.map(p=>join(basename(root),p)),['-r']),false)
if(process.argv[2]!=='source'){
 await pack('offline',file=>add(file,out,[game]))
 await pack('Models',file=>{
   add(file,out,glb)
   add(file,join(root,'qa'),models.map(name=>'models/'+name+'.jpg'))
 })
 await pack('Expedition',file=>add(file,out,[game,...extras,...glb]))
 const lines=[]
 for(const name of list.sort()){
   const hash=createHash('sha256')
   for await(const data of createReadStream(join(out,name)))hash.update(data)
   lines.push(hash.digest('hex')+'  '+name)
 }
 await writeFile(join(out,'SHA256SUMS.txt'),lines.join('\n')+'\n')
}
await rmdir(temp)

