// Capture the player's actual HUD at each stop of the atlas. Requires npm run dev.
import {execFileSync} from 'node:child_process'
import {mkdir,copyFile} from 'node:fs/promises'
import {rooms} from '../src/location.js'
const stops=[
 'start',
 'orbit;::sim.action("view")',
 'chart;::sim.action("view");sim.action("map")',
 'transit;::sim.action("jump");sim.f.update(4.18)',
 'rings;::sim.f.update(4.42);sim.action("view")',
 'return;::sim.action("reset")',
 ...rooms.slice(1).map(r=>r.id)
]
execFileSync(process.execPath,['tools/audit.mjs',...stops],{
 env:{...process.env,W:'1440',H:'900',OUT:'qa/gallery'},stdio:'inherit'
})
await mkdir('builds',{recursive:true})
await copyFile('qa/gallery/start.jpg','builds/Helios.jpg')
