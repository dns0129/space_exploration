// Bake each generated model to standard glTF materials. Face projection
// reproduces the panel shader in local coordinates without a texture atlas.
import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {buildShip} from '../src/shipyard.js'
import {buildRelay} from '../src/station.js'
import {shuttle} from '../src/shipyard/shuttle.js'
import {V,paint} from '../src/common.js'

const disk=paint(384,384,g=>{
 const glow=g.createRadialGradient(192,192,0,192,192,192)
 for(const [r,c] of [[0,'white'],[.21,'#edfcff'],[.45,'#59f2ff'],[.68,'#359aff'],[.75,'#4ad4ff'],[.79,'#c7ffff'],[.84,'#29baff'],[1,'#16478d']])glow.addColorStop(r,c)
 g.fillStyle=glow;g.fillRect(0,0,384,384)
})
const core=new T.MeshStandardMaterial({name:'Ion core',color:0x193652,emissive:0xffffff,emissiveMap:disk,emissiveIntensity:1.6,roughness:.31})
const metalNames={0x14273c:'Indigo',0xf7f4ed:'Ceramic',0x8797a3:'Alloy',0x313b4d:'Gunmetal',0x0a2b46:'Canopy',0x46596e:'Titanium',0xc97139:'Copper',0xff7127:'Saffron'}
function hull(source,map,scale,materials){
 const {position:p,normal:n,coating:c}=source.attributes,index=source.index.array
 const faces=new Map(),a=V(),b=V(),d=V(),N=V()
 for(let j=0;j<index.length;j+=3){
   const first=index[j],col=new T.Color().fromBufferAttribute(c,first).convertSRGBToLinear(),k=c.getW(first)
   const code=col.getHex(),key=code+'-'+k
   a.fromBufferAttribute(p,first);b.fromBufferAttribute(p,index[j+1]);d.fromBufferAttribute(p,index[j+2])
   N.crossVectors(b.sub(a),d.sub(a))
   if(N.lengthSq()<1e-16)continue
   N.normalize()
   let part=faces.get(key)
   if(!part){
     let material=materials.get(key)
     if(!material){
       const tag=(metalNames[code]||'#'+col.getHexString())
       material=new T.MeshStandardMaterial(k<0?
         {name:'Lamp '+tag,emissive:col,emissiveIntensity:Math.max(.33,Math.min(2.6,-k*1.2)),color:col.clone().multiplyScalar(.19),roughness:.31}:
         {name:'Panel '+tag,color:col,metalness:k>.86?.48:Math.min(k*.77,.58),roughness:Math.max(.115,.68-k*.57),map:k>.86?null:map})
       if(k>.86){material.emissive.setHex(0x0563a0);material.emissiveIntensity=.24}
       materials.set(key,material)
     }
     part={material,pos:[],normal:[],uv:[],idx:[],dict:new Map()}
     faces.set(key,part)
   }
   const axis=part.material.map?Math.abs(N.y)>=Math.max(Math.abs(N.x),Math.abs(N.z))?0:Math.abs(N.x)>=Math.abs(N.z)?1:2:0
   for(let i=0;i<3;i++){
     const v=index[j+i],ref=v*3+axis
     if(!part.dict.has(ref)){
       part.dict.set(ref,part.pos.length/3)
       a.fromBufferAttribute(p,v)
       part.pos.push(a.x,a.y,a.z)
       d.fromBufferAttribute(n,v)
       if(d.lengthSq()<.00001)d.copy(N)
       d.normalize()
       part.normal.push(d.x,d.y,d.z)
       if(part.material.map)part.uv.push((axis===1?a.y:a.x)/scale,(axis===2?a.y:a.z)/scale)
     }
     part.idx.push(part.dict.get(ref))
   }
 }
 const root=new T.Group()
 for(const part of faces.values()){
   const g=new T.BufferGeometry()
   g.setAttribute('position',new T.Float32BufferAttribute(part.pos,3))
   g.setAttribute('normal',new T.Float32BufferAttribute(part.normal,3))
   if(part.uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(part.uv,2))
   g.setIndex(part.idx)
   const m=new T.Mesh(g,part.material);m.name=part.material.name
   root.add(m)
 }
 return root
}
function exportable(model,ship){
 const materials=new Map(),textures=new Map()
 const scale=model==='Helios'?51.4:model==='Dawn'?82:10.3
 // Slightly brighten the panel grain for the linear PBR albedo channel.
 const source=ship.children.findLast(node=>node.geometry?.attributes.coating)
 const skin=source.material.uniforms.plates?.value||source.material.uniforms.panels?.value
 const map=skin?paint(skin.image.width,skin.image.height,(g,w,h)=>{
   g.filter='brightness(115%)';g.drawImage(skin.image,0,0,w,h)
 }):null
 if(map){map.name='Alloy plates';map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=8}
 let j=0
 function clone(node){
   if(node.isSprite)return
   let dest
   if(node.geometry?.attributes.coating){
     dest=hull(node.geometry,map,scale,materials)
     dest.name=j++?'Mechanism '+j:'Body'
   }else if(node.isMesh){
     if(node.geometry.type==='CircleGeometry')dest=new T.Mesh(node.geometry,core)
     else if(node.material.map&&!node.material.isShaderMaterial){
       const t=node.material.map
       let ink=textures.get(t)
       if(!ink){
         ink=new T.MeshStandardMaterial({name:'Hull markings '+(textures.size+1),map:t,alphaTest:.38,roughness:.57})
         textures.set(t,ink)
       }
       dest=new T.Mesh(node.geometry,ink)
     }else return
   }else{
     dest=new T.Group()
     for(const child of node.children){
       const part=clone(child)
       if(part)dest.add(part)
     }
     if(!dest.children.length)return
   }
   dest.name=node.name||dest.name||dest.material?.name||'Frame'
   dest.position.copy(node.position);dest.quaternion.copy(node.quaternion);dest.scale.copy(node.scale)
   return dest
 }
 const root=clone(ship)
 if(model==='Dawn')root.scale.multiplyScalar(1000)
 root.userData={units:'m',source:'HELIOS 07',axes:'Y up, -Z forward'}
 return root
}
function report(root){
 const size=new T.Box3().setFromObject(root,true).getSize(V())
 let tris=0,meshes=0
 root.traverse(m=>{if(m.isMesh){meshes++;tris+=(m.geometry.index?.count||m.geometry.attributes.position.count)/3}})
 return {meshes,tris,size:size.toArray().map(n=>+n.toFixed(2))}
}
window.encode=async name=>{
 await Promise.all([document.fonts.load('500 22px Plex'),document.fonts.load('700 36px Orbit'),document.fonts.load('600 22px Space')])
 const model=name==='Helios'?buildShip():name==='Dawn'?buildRelay():shuttle()
 const root=exportable(name,model.root)
 const scene=new T.Scene()
 scene.name=name
 scene.add(root)
 const bytes=await new GLTFExporter().parseAsync(scene,{binary:true,onlyVisible:false,maxTextureSize:2048})
 const loaded=(await new GLTFLoader().parseAsync(bytes,'')).scene
 const before=report(root),after=report(loaded)
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error(JSON.stringify({name,before,after}))
 const data=await new Promise((ok,fail)=>{
   const reader=new FileReader()
   reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=fail
   reader.readAsDataURL(new Blob([bytes]))
 })
 window.model=loaded
 return {data,after}
}

// Inspection renders are produced with standard glTF materials after reimport.
window.inspectModel=()=>{
 const scene=window.model,root=scene.children[0]
 const renderer=window.viewer ||= new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
 renderer.setSize(1260,787,false)
 renderer.setClearColor(0x081525)
 const box=new T.Box3().setFromObject(root,true)
 const center=box.getCenter(V()),radius=box.getSize(V()).length()*.49
 const cam=new T.PerspectiveCamera(31,1260/787,radius*.15,radius*12)
 const dir=scene.name==='Dawn'?V(-.15,.21,1):V(-.82,.59,.73)
 cam.position.copy(dir).normalize().multiplyScalar(radius*(scene.name==='Dawn'?2.9:2.78)).add(center)
 cam.lookAt(center)
 const key=new T.DirectionalLight(0xffeed4,3.6)
 key.position.set(-8,11,-9)
 const rim=new T.DirectionalLight(0x569aff,4.1)
 rim.position.set(1,1.3,1)
 scene.add(new T.HemisphereLight(0xd5f0ff,0x455981,2.2),key,rim)
 renderer.render(scene,cam)
 return renderer.domElement.toDataURL('image/jpeg',.943).split(',')[1]
}
