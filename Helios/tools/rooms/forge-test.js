// The original vertex-by-vertex path is the executable reference. The actual
// geometry is rebuilt from the same frozen item list before comparison.
import * as T from 'three'
import {Kit} from '../../src/forge.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {V} from '../../src/common.js'
import {cockpit} from '../../src/bridge.js'
import {buildRoom} from '../../src/habitat.js'
import {rooms} from '../../src/location.js'
import {passage} from '../../src/passage.js'
import {buildHangar,buildShip} from '../../src/shipyard.js'
import {buildRelay} from '../../src/station.js'
const material=new T.MeshBasicMaterial()
const surface=()=>material
const reference={
 end(){
  if(!this.vcount)return this.root
  const g=new T.BufferGeometry()
  const positions=new Float32Array(this.vcount*3),normals=new Float32Array(this.vcount*3),vcolors=new Float32Array(this.vcount*4)
  const indices=this.vcount>65535?new Uint32Array(this.icount):new Uint16Array(this.icount)
  const norm=new T.Matrix3(),v=V()
  let o=0,j=0
  for(const [geo,[c,gloss],m] of this.items){
    const {position:p,normal:n}=geo.attributes
    norm.getNormalMatrix(m)
    for(let i=0;i<p.count;i++){
     const k=o+i
     v.fromBufferAttribute(p,i).applyMatrix4(m).toArray(positions,k*3)
     v.fromBufferAttribute(n,i).applyMatrix3(norm).normalize().toArray(normals,k*3)
     c.toArray(vcolors,k*4);vcolors[k*4+3]=gloss
    }
    if(geo.index)for(const index of geo.index.array)indices[j++]=o+index
    else for(let i=0;i<p.count;i++)indices[j++]=o+i
    o+=p.count
  }
  for(const [attr,array,size] of [['position',positions,3],['normal',normals,3],['coating',vcolors,4]])g.setAttribute(attr,new T.BufferAttribute(array,size))
  g.setIndex(new T.BufferAttribute(indices,1));g.computeBoundingSphere()
  this.root.add(new T.Mesh(g,surface(this.kind)))
  this.items.length=0;this.vcount=this.icount=0
  return this.root
 }
}.end
const batch=Kit.prototype.end
const modelSet=[
 ['bridge',()=>cockpit()],
 ...rooms.filter(r=>r.s).map(({id})=>[id,()=>buildRoom(id)]),
 ['passage',()=>passage({cue(){}})],['ship',buildShip],['hangar',buildHangar],['station',buildRelay]
]
function exact(a,b,tag){
 if(a.constructor!==b.constructor||a.length!==b.length)throw Error(tag+' different format')
 const x=new Uint8Array(a.buffer,a.byteOffset,a.byteLength),y=new Uint8Array(b.buffer,b.byteOffset,b.byteLength)
 for(let i=0;i<x.length;i++)if(x[i]!==y[i])throw Error(tag+' unequal bytes at '+i)
}
function compare(a,b,tag){
 for(const key of ['position','normal','coating']){
  exact(a.attributes[key].array,b.attributes[key].array,tag+' '+key)
 }
 exact(a.index.array,b.index.array,tag+' indices')
 const s=a.boundingSphere,t=b.boundingSphere
 if(!s.center.equals(t.center)||s.radius!==t.radius)throw Error(tag+' different bounds')
}
function compareTriangles(a,b,keys,tag){
 const ia=a.index?.array,ib=b.index.array
 const count=ia?.length??a.attributes.position.count
 if(count!==ib.length)throw Error(tag+' index count changed')
 for(const key of keys){
  const pa=a.attributes[key],pb=b.attributes[key],n=pa.itemSize
  const va=new Uint32Array(pa.array.buffer,pa.array.byteOffset,pa.array.length)
  const vb=new Uint32Array(pb.array.buffer,pb.array.byteOffset,pb.array.length)
  for(let i=0;i<count;i++){
   const sa=(ia?ia[i]:i)*n,sb=ib[i]*n
   for(let j=0;j<n;j++){
    if(va[sa+j]!==vb[sb+j])throw Error(tag+' '+key+' changed at triangle '+Math.floor(i/3))
   }
  }
 }
}
const oldShapes=new WeakMap()
function previousGeometry(g){
 if(g.type!=='RoundedBoxGeometry'||!g.index||g.parameters.segments!==1)return g
 if(oldShapes.has(g))return oldShapes.get(g)
 const {width,height,depth,segments,radius}=g.parameters
 const original=new RoundedBoxGeometry(width,height,depth,segments,radius)
 compareTriangles(original,g,['position','normal','uv'],'rounded box')
 oldShapes.set(g,original)
 return original
}
function size(g){
 return g.attributes.position.array.byteLength+g.attributes.normal.array.byteLength+g.attributes.coating.array.byteLength+g.index.array.byteLength
}
function median(values){return values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]}
function fresh(items,vertices,count,kind){
 const k=new Kit(kind)
 k.items=items.slice();k.vcount=vertices;k.icount=count
 return k
}
function stress(){
 const k=new Kit()
 const g=new T.BufferGeometry()
 const attrs=new T.InterleavedBuffer(new Float32Array([0,0,0,0,0,1,1,0,0,0,0,1,0,1,0,0,0,1]),6)
 g.setAttribute('position',new T.InterleavedBufferAttribute(attrs,3,0))
 g.setAttribute('normal',new T.InterleavedBufferAttribute(attrs,3,3))
 k.add(g,0xffffff,[1,0,-3],[.7,-1,.8],[1,3,-2])
 const packed=new T.BufferGeometry()
 packed.setAttribute('position',new T.Int16BufferAttribute([0,0,0,0,32767,0,32767,0,0],3,true))
 packed.setAttribute('normal',new T.Int8BufferAttribute([0,0,127,0,0,127,0,0,127],3,true))
 k.add(packed,0x1ab090,[.8,.49,0],[.333,0,1.31],[.093,.5,.28])
 k.add(new T.BoxGeometry(),0x431164,[1.17,23.21,-.067],[1.363,1.049,2.84],[1.267,-.18,0])
 k.end()
}
window.bench=(rounds=5,filter=[])=>{
 const report=[]
 for(const [id,build] of [...modelSet,['custom',stress]]){
  if(filter.length&&!filter.includes(id))continue
  let count=0,vertices=0,triangles=0,old=0,next=0,bytes=0,prevVertices=0,prevBytes=0
  Kit.prototype.end=function(){
   if(!this.vcount)return batch.call(this)
   const items=this.items.slice(),vc=this.vcount,ic=this.icount
   const clone=()=>fresh(items,vc,ic,this.kind)
   const before=items.map(([g,c,m])=>[previousGeometry(g),c,m])
   const prev=before.reduce((n,[g])=>n+g.attributes.position.count,0)
   const baseline=()=>fresh(before,prev,ic,this.kind)
   const original=reference.call(baseline()).children[0].geometry
   const ref=reference.call(clone()).children[0].geometry
   const result=batch.call(this),actual=result.children.at(-1).geometry
   compare(ref,actual,id+' '+count)
   compareTriangles(original,actual,['position','normal','coating'],id+' '+count)
   const s=original.boundingSphere,t=actual.boundingSphere
   if(!s.center.equals(t.center)||s.radius!==t.radius)throw Error(id+' reindexing changed bounds')
   count++
   bytes+=size(actual);prevBytes+=size(original);prevVertices+=prev
   vertices+=vc;triangles+=ic/3
   if(prev>1300&&rounds){
    const ta=[],tb=[]
    const measure=(method,out)=>{
     const k=method===reference?baseline():clone(),start=performance.now()
     method.call(k)
     out.push(performance.now()-start)
    }
    for(let i=0;i<rounds;i++){
     if(i%2===0){measure(reference,ta);measure(batch,tb)}
     else{measure(batch,tb);measure(reference,ta)}
    }
    old+=median(ta);next+=median(tb)
   }
   return result
  }
  try{build()}finally{Kit.prototype.end=batch}
  const r={id,count,prevVertices,vertices,triangles,prevMiB:+(prevBytes/1048576).toFixed(2),MiB:+(bytes/1048576).toFixed(2)}
  if(rounds&&old>0)Object.assign(r,{previous:+old.toFixed(1),current:+next.toFixed(1)})
  report.push(r)
 }
 return report
}
