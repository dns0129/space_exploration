import {execFileSync} from 'node:child_process'
import {mkdir,readdir} from 'node:fs/promises'
import {frames,fps} from './edit.js'
import './mix.mjs'
const files=new Set(await readdir('local/movie/frames'))
for(let i=0;i<frames;i++){
 const name=String(i).padStart(5,'0')+'.jpg'
 if(!files.has(name))throw new Error('Missing frame '+name)
}
await mkdir('builds',{recursive:true})
execFileSync('ffmpeg',[
 '-hide_banner','-loglevel','warning','-y','-framerate',String(fps),'-i','local/movie/frames/%05d.jpg',
 '-i','local/movie/mix.wav','-map','0:v:0','-map','1:a:0','-c:v','libx264','-threads','4',
 '-filter_threads','2','-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
 '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
 '-preset','medium','-crf','16','-tune','film','-g',String(2*fps),'-pix_fmt','yuv420p',
 '-c:a','aac','-b:a','224k','-ar','48000','-t',String(frames/fps),'-movflags','+faststart',
 '-metadata','title=远昼号 · HELIOS 07','-metadata','comment=Original in-engine footage. Astronomical texture credits in CREDITS.txt. NASA, Solar System Scope and CelestiaContent contributors, CC BY 3.0 and 4.0 as noted.',
 'builds/Helios.mp4'
],{stdio:'inherit'})
