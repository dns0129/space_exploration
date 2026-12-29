import {execFileSync} from 'node:child_process'
import {mkdir} from 'node:fs/promises'
import {clips,frames,fps} from './edit.js'

const start=id=>clips.find(c=>c.id===id).time
const duration=frames/fps
const fade=duration-2.6
const fx=[
 // Cue, level, pitch ratio, start in seconds.
 ['hatch',.56,1.34,start('spine')+1.15],
 ['immersion',.97,.875,start('pool')+.15],
 ['latch',.91,.87,start('hangar')],
 ['liftoff',1.82,1.18,start('hangar')+.03],
 ['liftoff',1.5,.9,start('hangar')+2.29],
 ['drive',.37,1.52,start('escape')-.39,3.57],
 ['transit',.475,1,start('jump')]
]
const inputs=['-i','public/assets/firstlight.mp3','-stream_loop','-1','-i','public/assets/drive.mp3']
const track=[
  "[0:a]volume='0.75-0.34*max(0,min(1,min((t-51.4)/1.9,(61.9-t)/2.1)))':eval=frame,afade=t=in:d=1.22,afade=t=out:st="+fade+":d=2.54[bed]",
  "[1:a]atrim=duration="+duration+",lowpass=f=1250,volume=0.127,afade=t=in:d=2.4,afade=t=out:st="+(duration-3)+":d=2.9[cabin]"
]
for(const [i,[name,level,ratio,t,len]] of fx.entries()){
 inputs.push('-i','public/assets/'+name+'.mp3')
 const trim=len?',atrim=duration='+len+',afade=t=in:d=0.56,afade=t=out:st='+(len-.56)+':d=0.56':''
 track.push('['+(i+2)+':a]asetrate='+Math.round(48000*ratio)+',aresample=48000'+trim+',volume='+level+',adelay='+Math.round(1000*t)+':all=1[fx'+i+']')
}
track.push('[bed][cabin]'+fx.map((_,i)=>'[fx'+i+']').join('')+'amix=inputs='+(2+fx.length)+':duration=first:normalize=0,highpass=f=26,volume=1.32,alimiter=limit=0.856:attack=3:release=110:level=0:latency=1,aresample=48000[final]')
await mkdir('local/movie',{recursive:true})
execFileSync('ffmpeg',['-v','error','-y',...inputs,'-filter_complex',track.join(';'),'-map','[final]','-ac','2','-c:a','pcm_s24le','local/movie/mix.wav'],{stdio:'inherit'})

