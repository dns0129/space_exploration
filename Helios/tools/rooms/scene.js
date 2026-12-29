import * as T from 'three'
import {Flight} from '../../src/flight.js'
import {Space} from '../../src/space.js'
import {buildRoom} from '../../src/habitat.js'
import {cockpit,eye} from '../../src/bridge.js'
const render = new T.WebGLRenderer({canvas:document.querySelector('#c'),antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true})
const flight=new Flight()
let done
window.spaceReady=Promise.all([new Promise(ok=>done=ok),...['500 17px Plex','500 17px Space','700 17px Orbit'].map(f=>document.fonts.load(f))])
const space=new Space(render,0,flight,p=>{if(p>=1)done()})
const cam = new T.PerspectiveCamera(68,innerWidth/innerHeight,.03,450)
render.setSize(innerWidth,innerHeight)
render.autoClear=false
window.renderRoom=async(id,actions,[cx,cy,cz,tx,ty,tz,angle]=[],t=0,actionIndex=0)=>{
 const scene=new T.Scene()
 const start=performance.now()
 const seated=id==='bridge'
 const room=seated?{...cockpit(),actions:[],bounds:[],update(){}}:buildRoom(id)
 if(seated)room.screens.forEach(s=>s.refresh(flight,t,true))
 const built=performance.now()
 scene.add(room.root)
 cam.position.set(cx??0,cy??(seated?eye.y:1.64),cz??(seated?eye.z:5.25))
 cam.lookAt(tx??0,ty??(seated?eye.y:1.54),tz??-6)
 cam.fov=angle??(seated?65:68)
 cam.updateProjectionMatrix()
 cam.updateMatrixWorld()
 const player={...cam.position,swim:false}
 for(let i=0;i<actions;i++)console.log(room.actions[actionIndex].run())
 await new Promise(ok=>setTimeout(ok,id==='conference'?1250:100))
 const secs=t||4.35
 for(let i=0;i<Math.ceil(30*secs);i++)room.update(i/30,1/30,player)
 render.clear()
 space.render(render,cam.quaternion,cam,secs)
 render.clearDepth();render.render(scene,cam)
 let bytes=0
 room.root.traverse(o=>{for(const a of Object.values(o.geometry?.attributes||{}))bytes+=a.array.byteLength})
 const {calls,triangles,points}=render.info.render
 return {calls,triangles,points,ms:(built-start).toFixed(1),mb:(bytes/1048576).toFixed(2),bounds:room.bounds.length,actions:room.actions.map(a=>[a.x,a.z,a.range,typeof a.label==='function'?a.label():a.label])}
}
