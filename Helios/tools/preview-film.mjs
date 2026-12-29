// Compact MP4, made from the same full-resolution rendered frames.
import {execFileSync} from 'node:child_process'
import {frames,fps} from './edit.js'
execFileSync('ffmpeg',[
 '-hide_banner','-loglevel','warning','-y','-threads','2','-framerate',String(fps),'-i','local/movie/frames/%05d.jpg',
 '-i','local/movie/mix.wav','-map','0:v:0','-map','1:a:0','-c:v','libx264','-threads','2',
 '-filter_threads','1','-vf','scale=1152:512:flags=lanczos:in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
 '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',
 '-preset','fast','-crf','21','-maxrate','3100k','-bufsize','4700k','-g',String(2*fps),'-pix_fmt','yuv420p',
 '-c:a','aac','-b:a','160k','-ar','48000','-t',String(frames/fps),'-movflags','+faststart',
 '-metadata','title=远昼号 · HELIOS 07','-metadata','comment=Original in-engine footage. Astronomical texture credits in CREDITS.txt. NASA, Solar System Scope and CelestiaContent contributors, CC BY 3.0 and 4.0 as noted.',
 'builds/Helios-Tour.mp4'
],{stdio:'inherit'})
