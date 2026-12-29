// All rooms use a right-handed, local frame. The door lies at (0, 0, +7),
// the panoramic port is at z = -7. Return uninflated XZ collision rectangles.
import {Room, shell, ivory, coal} from './rooms/suite.js'
import {roomById} from './location.js'
import {metal} from './forge.js'
import {pool} from './rooms/pool.js'
import {tactical} from './rooms/tactical.js'
import {conference} from './rooms/conference.js'
import {garden} from './rooms/garden.js'
import {gym} from './rooms/gym.js'
import {mess} from './rooms/mess.js'
import {cryo} from './rooms/cryo.js'
import {lounge} from './rooms/lounge.js'

const layout={
 lounge:{accent:0xffbf72,floor:0x996847,cozy:true,wood:true,wall:ivory,halo:{z:-.59,r:2.24},shine:.35,panes:3,portLabel:'SOLARIUM  /  '+roomById.lounge.code},
 cryo:{accent:0x4cfcff,floor:0x667c8c,wall:metal(0xbfe1e7,.41),dark:true,halo:{z:-.6,r:1.93},daylight:.31,shine:.87,window:8.1,portLabel:'CRYO   /   LIFE SUPPORT'},
 mess:{accent:0xff9f54,floor:0x92989c,cozy:true,wall:ivory,panes:3,window:11.39,portLabel:'GALLEY   /   OBSERVATION'},
 gym:{accent:0xb5fc59,floor:0x323b48,wall:coal,halo:{z:-.7,r:2.08},shine:.23,panes:3,portLabel:'FLIGHT   /   ENDURANCE'},
 pool:{accent:0x30d7ff,floor:0x324d68,wall:metal(0xd2edf8,.26),halo:{z:-.45,r:2.23},shine:.88,panes:3,portLabel:'AQUATICS   /   0.00 G'},
 garden:{accent:0xa1ffb2,floor:0x6f6255,wall:ivory,cozy:true,wood:true,halo:{z:-1.8,r:2.59},shine:.53,panes:4,portLabel:'BIOSPHERE   /   HELIOS'},
 conference:{accent:0x73e2ff,floor:0x313443,cozy:true,wall:ivory,halo:{z:-.82,r:2.53},shine:.37,panes:4,portLabel:'COUNCIL   /   HELIOS'},
 tactical:{accent:0xff4641,floor:0x313e52,dark:true,halo:{z:-.67,r:2.84},shine:.72,daylight:.37,panes:3,window:9.86,portLabel:'OPERATIONS   /   '+roomById.tactical.code}
}
const furnishings={pool,lounge,cryo,mess,gym,garden,conference,tactical}
export function buildRoom(id){
 if(!Object.hasOwn(layout,id))throw Error('Unknown room '+id)
 const {name:cn,en,code:number}=roomById[id]
 const k=new Room({...layout[id],cn,en,number})
 shell(k)
 furnishings[id](k)
 return k.finish()
}
