import * as T from 'three'

// The physical displays double as touch panels. A drag remains steering
// even if it starts and ends on a panel, so turning never changes modes.
export function connectPanels(board,camera,bridge,state,input,action){
 const ray=new T.Raycaster(),uv=new T.Vector2()
 const faces=bridge.screens.map(s=>s.panel)
 const controls=['assist','map','plans']
 const hint=document.createElement('div')
 hint.id='panelHint';hint.hidden=true
 board.parentElement.appendChild(hint)
 let start=null,focus=-1
 function hit(e){
   if(state.mode!=='flight'||state.flight.warp||state.menu||input.locked||state.clean||state.looking)return -1
   uv.set(2*e.clientX/innerWidth-1,1-2*e.clientY/innerHeight)
   ray.setFromCamera(uv,camera)
   const target=ray.intersectObjects(faces,false)[0]
   return target?faces.indexOf(target.object):-1
 }
 function clear(){
   if(focus>=0)faces[focus].material.color.setScalar(1)
   focus=-1;hint.hidden=true
   if(board.style.cursor==='pointer')board.style.cursor=''
 }
 function hover(e){
   if(e.buttons!==0||e.pointerType!=='mouse')return
   const idx=hit(e)
   if(focus!==idx)clear()
   if(idx<0)return
   focus=idx
   const f=state.flight
   const labels=[f.assist?'关闭飞行辅助  T':'启用飞行辅助  T','打开星图  M','飞行计划  B']
   hint.textContent=labels[idx];hint.hidden=false
   hint.style.left=Math.min(innerWidth-98,Math.max(98,e.clientX))+'px'
   hint.style.top=Math.max(16,e.clientY-46)+'px'
   faces[idx].material.color.setScalar(1.52)
   board.style.cursor='pointer'
 }
 board.addEventListener('pointerdown',e=>{
   clear()
   if(e.button!==0||e.shiftKey||!e.isPrimary)return
   const idx=hit(e)
   if(idx>=0)start={id:e.pointerId,x:e.clientX,y:e.clientY,idx}
 })
 board.addEventListener('pointermove',e=>{
   if(start?.id===e.pointerId&&Math.hypot(start.x-e.clientX,start.y-e.clientY)>7)start=null
   hover(e)
 })
 board.addEventListener('pointerup',e=>{
   if(start?.id!==e.pointerId)return
   const pressed=start;start=null
   if(Math.hypot(pressed.x-e.clientX,pressed.y-e.clientY)<=7&&hit(e)===pressed.idx)action(controls[pressed.idx])
 })
 board.addEventListener('pointerleave',clear)
 board.addEventListener('pointercancel',()=>{start=null;clear()})
 document.addEventListener('keydown',clear)
 document.addEventListener('pointerlockchange',clear)
 window.addEventListener('blur',()=>{start=null;clear()})
 return {update(){
   if(focus>=0&&(state.menu||state.clean||state.mode!=='flight'||state.flight.warp))clear()
 }}
}
