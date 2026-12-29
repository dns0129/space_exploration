import {asset} from './common.js'
import {clockText} from './pilot.js'
import { $,V,PI,TAU,format,clamp,pad } from './common.js'
import { bodies, byId, AU, approach } from './flight.js'
import { rooms, roomById } from './location.js'
import { yawOf } from './hud.js'
import { Chart } from './navigation.js'

const symbol={
 mute:'<path d="M10 5 5 9H2v6h3l5 4zM16 9l6 6m0-6-6 6"/>',
 sound:'<path d="M10 5 5 9H2v6h3l5 4zM14 8c2.5 2 2.5 6 0 8m4-11c4 4 4 10 0 14"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.82c-.8.34-1 .72-1 1.68M12 16.8h.01"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="m10 2-.7 2.5-2 1.1-2.6-.42L2.6 9l1.88 1.85v2.3L2.6 15l2.1 3.82 2.6-.42 2 1.1L10 22h4l.7-2.5 2-1.1 2.6.42L21.4 15l-1.88-1.85v-2.3L21.4 9l-2.1-3.82-2.6.42-2-1.1L14 2Z"/>',
 expand:'<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',
 close:'<path d="m5 5 14 14M19 5 5 19"/>',
 shoot:'<rect x="2" y="6" width="20" height="14" rx="3"/><path d="M7 6 9 3h6l2 3"/><circle cx="12" cy="13" r="4"/>',
 check:'<path d="m4 12 5 5L20 6"/>',
 jump:'<path d="m3 6 7 6-7 6M11 6l7 6-7 6"/>',
 view:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 map:'<circle cx="12" cy="12" r="3"/><circle cx="11" cy="12.5" r="9"/><circle cx="18" cy="5" r="2.5" fill="#071424"/><path d="M5 19 19 5"/>',
 deck:'<path d="m2 8 10-5 10 5-10 5L2 8Zm0 4 10 5 10-5M2 16l10 5 10-5"/>',
 interact:'<circle cx="13" cy="4" r="2"/><path d="m9 21 3-8 4 3v5M4 14l4-6 4-1 4 4h4M9 18l-4 2M12 7v6"/>',
 arrow:'<path d="M3 12h17m-6-6 6 6-6 6"/>',
 seat:'<path d="M5 3h4l1 9 9 1v4H7L5 3zm5 14v4m6-4v4"/>',
}
const icon=(key,n=19)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" fill="none">${symbol[key]}</svg>`
export const logo=`<svg class="logo" viewBox="0 0 52 46" fill="none" aria-hidden="true"><path d="M26 2 2 44l24-12 24 12L26 2Z" fill="currentColor"/><path d="m26 16-12 19 12-9 12 9Z" fill="#101d2a"/><path d="m26 35-10 7h20z" fill="#ffb056"/></svg>`
const action=(cmd,label,txt='',cl='')=>`<button data-act="${cmd}" class="${cl}" title="${label}" aria-label="${label}">${txt||icon(cmd)}</button>`
const key=(cmd,b,label,hi=false)=>action(cmd,label,`<kbd>${b}</kbd><span>${label}</span>`,hi?'key hi':'key')
const title={map:['太阳系星图','SOLAR NAVIGATION'],deck:['舱室导览','DECK PLAN'],settings:['系统设置','PREFERENCES'],help:['操作手册','FLIGHT MANUAL'],plans:['飞行计划','FLIGHT PLANS']}
const guide=[
 ['驾驶飞船',[
 ['W / S','前进、反推'],['左键拖动 / 方向键','偏航与俯仰'],['A / D','左右侧移'],['Q / E','左右滚转'],['R / C','上升、下降'],['Shift','启动加力'],['空格 / X','制动'],['滚轮','保持巡航推力'],['T','切换飞行辅助'],['N','对准当前天体'],['右键拖动','环顾座舱'],['L','捕获鼠标，Esc 释放']]],
 ['探索与观测',[
 ['B','飞行计划与到访记录'],['I','启动 / 结束环行巡航'],['M','星图与跃迁'],['J','跃迁至选定目标'],['X','蓄能时取消跃迁'],['V','切换舰内外视角'],['左键拖动 / 滚轮','舰外环绕与缩放'],['F','离座、操作设备'],['Tab','舱室图与快速移动'],['G','返回驾驶席'],['P','隐藏界面 / 恢复'],['K','保存无界面照片'],['Home','返回地球初始位置'],['O / H','设置 / 操作手册']]],
 ['舱内步行',[
 ['W A S D','移动'],['鼠标拖动 / 方向键','转动视角'],['Shift','奔跑'],['空格','跳跃、水中上浮'],['C','水中下潜'],['F','近距离互动'],['Y','观景投影 / 直视舷外'],['U','静音或开启声音']]]
]
export class UI{
 constructor(state,act,input){
   this.s=state;this.act=act;this.input=input
   this.chart=new Chart(state,act);this.last=''
   this.dom=$('#ui');this.overlay=$('#overlay')
   this.stamp=0
   this.dom.addEventListener('pointerdown',e=>{
     if(e.target.closest('.cancel')){
       e.preventDefault();e.stopPropagation();act('brake')
     }
   })
   document.addEventListener('click',e=>{
     const el=e.target.closest('[data-act]')
     if(!el||el.disabled)return
     el.blur();const [cmd,value]=el.dataset.act.split(':');act(cmd,value)
   })
   this.overlay.addEventListener('input',e=>{
     const k=e.target.dataset.range;if(!k)return
     state.settings[k]=+e.target.value;state.save()
     e.target.nextElementSibling.textContent=Math.round(+e.target.value*100)+'%'
     state.sound.adjust()
   })
 }
 toast(t,d=2450){
  const el=$('#toast');el.textContent=t;el.classList.add('show');clearTimeout(this.timer)
  this.timer=setTimeout(()=>el.classList.remove('show'),d)
 }
 sync(force=false){
  const {s,input}=this,{mode,flight:f,clean,room,settings,menu}=s
  const walk=mode==='walk',outside=mode==='external',touch=input.touch,b=roomById[room]||rooms[0],jump=!!f.warp
  const trial=f.trial&&!f.trial.complete
  const hash=[!!f.orbit,!!trial,mode,room,clean,touch,settings.mute,jump,menu,f.focus.id,s.swim,s.stats,s.hint].join('|')
  if(hash===this.last&&!force)return
  this.last=hash
  this.dom.hidden=!!menu||clean
  $('#touch').hidden=!!menu||clean||!touch||jump
  if(menu||clean)return
  const loc=walk?b.name:outside?'舰外视角':'驾驶舱'
  const top=`<div class="insignia">${logo}<div><b>远昼号</b><small>HELIOS · 07</small></div><span></span><div class="where"><b>${loc}</b><small>${walk?b.en:outside?'EXTERIOR':'FLIGHT DECK'}</small></div></div>`
  const commands=walk?
    key('deck','Tab','舱室图')+key('seat','G','驾驶席')+(b.s||b.id==='spine'?key('panorama','Y',settings.panorama?'直视舷外':'行星投影'):key('help','H','操作')):
    key('map','M',touch?'星图':'星图跃迁',!trial)+key('plans','B',touch?'航行':'飞行计划')+key('view','V',outside?'驾驶舱':touch?'舰外':'舰外视角')+
    (trial?key('aim','N','对准航标',true):key('interact','F',touch?'离座':'离开驾驶席'))+key('deck','Tab','舱室图')
  const tools=[['mute',settings.mute?'开启声音 (U)':'静音 (U)',settings.mute?'mute':'sound'],['shoot','拍摄无界面照片 (K)'],['help','操作手册 (H)'],['settings','系统设置 (O)'],['expand','全屏']].map(([a,h,i])=>action(a,h,icon(i||a,20),'tool '+a)).join('')
  this.dom.innerHTML=top+`<div class="tools">${tools}</div>
    <div id="stats" ${s.stats?'':'hidden'}></div><div id="statusBar"></div>
    <div id="prompt" hidden></div>
    ${jump?'<div class="warpTools">'+action('view',outside?'驾驶舱':'舰外视角',icon('view',16)+(outside?' 驾驶舱':' 舰外视角')+(touch?'':'  V'),'warpView')+(touch?action('brake','取消跃迁','取消跃迁','cancel'):'')+'</div>':`<div class="bottomShade"></div><nav class="commands">${commands}</nav>`}
    ${!jump?'<button data-act="help" class="hint" id="hint"></button>':''}`
  if(touch&&!jump){
    const kind=walk?(s.swim?'swim':'walk'):'flight'
    // Keep the original touch targets alive while crossing a room boundary,
    // changing camera, or entering water with a thumb still on the stick.
    const holder=$('#touch')
    if(!holder.querySelector('#stick'))holder.innerHTML='<div id="stick"><i></i></div><div class="touchKeys"></div>'
    if(holder.dataset.kind!==kind){
    const hold=(code,label)=>`<button data-hold="${code}">${label}</button>`
    holder.dataset.kind=kind
    holder.querySelector('.touchKeys').innerHTML=walk?
      (s.swim?hold('KeyC','潜'):hold('ShiftLeft','跑'))+hold('Space',s.swim?'浮':'跳'):
      hold('ShiftLeft','加力')+hold('Space','制动')+hold('KeyQ','↶')+hold('KeyE','↷')+hold('KeyR','升')+hold('KeyC','降')
    }
  }
  this.oldPrompt=''
  if($('#hint')){
    $('#hint').innerHTML=touch?'拖动屏幕'+(walk?'环视':outside?'环绕':'转向'):walk?'WASD 移动　·　拖动环视':outside?'左键环绕　·　滚轮缩放':'W / S 推力　·　按住左键转向'
  }
 }
 update(time,dt,interact){
  this.sync()
  const s=this.s,f=s.flight
  if(s.menu){if(s.menu==='map')this.chart.draw(time);return}
  if(s.clean)return
  if(f.warp&&$('.cancel'))$('.cancel').hidden=f.warp.phase!==0
  const label=interact?(typeof interact.label==='function'?interact.label():interact.label):''
  if(label!==this.oldPrompt){
    const el=$('#prompt');el.hidden=!label;this.oldPrompt=label
    el.innerHTML=label?key('interact','F',label,true):''
  }
  if(time-this.stamp>.09||time<this.stamp){
    const bar=$('#statusBar')
    if(bar){
     bar.textContent=f.warp||f.trial?'':f.orbit?('环行巡航　/　'+f.focus.name+'　·　'+(f.orbit.active?format(f.altitude)+' KM':'正在制动')):s.mode==='external'?f.focus.name+'   /   '+format(f.altitude)+' KM      •      '+format(f.speed,1)+' KM/S':s.swim?'零重力   /   水中':'' 
    }
    if($('#hint'))$('#hint').classList.toggle('quiet',time-s.hintTime>12||!!label||s.mode==='flight'&&f.speed>1)
    if(s.stats)$('#stats').textContent=`${s.fps.toFixed(0)} fps  ·  ${s.res}`
    this.stamp=time
  }
 }
 show(menu){
   const s=this.s
   this.chart.detach();this.overlay.hidden=!menu
   s.menu=menu
   this.sync()
   if(!menu){this.overlay.innerHTML='';return}
   this.input.reset()
   if(document.pointerLockElement)document.exitPointerLock()
   const [cn,en]=title[menu]
   this.overlay.innerHTML=`<section class="sheet ${menu}" role="dialog" aria-modal="true" aria-label="${cn}">
    <header><div>${logo}<div><small>HELIOS &nbsp; / &nbsp; ${en}</small><h1>${cn}</h1></div></div>${action('esc','关闭 (Esc)',icon('close',21),'close')}</header>
    <div id="content"></div></section>`
   if(menu==='map')this.chart.attach($('#content'))
   if(menu==='deck')this.deck()
   if(menu==='plans')this.plans()
   if(menu==='settings')this.settings()
   if(menu==='help')this.help()
 }
 plans(){
  const s=this.s,f=s.flight,orbit=!!f.orbit,trial=f.trial&&!f.trial.complete
  const opt=(id,name,subtitle,detail,cmd)=>`<button data-act="${id}" class="option">
   <img alt="" src="${asset(id+'.jpg')}"><div><small>${subtitle}</small>
   <strong>${name}</strong><p>${detail}</p><div class="goNow">${cmd} ${icon('arrow',19)}</div></div></button>`
  const visits=bodies.map(b=>`<div class="stop ${s.log.has(b.id)?'seen':''}"><i style="--tone:${b.color}"></i>${b.name}</div>`).join('')
  $('#content').innerHTML=`<div class="modes">
  ${opt('orbit','环行巡航','ORBITAL CRUISE   /   '+f.focus.name,'自动环绕'+f.focus.name+'，保持当前高度。可离座看舷窗，手动操纵即可接管。',orbit?'结束巡航':'在'+f.focus.name+'启动巡航')}
  ${opt('trial','航标试飞',s.best?'个人最佳　'+clockText(s.best):'FLIGHT TRIAL   /   08','返回地球母港，依次穿过 8 道航标。'+(this.input.touch?'轻推摇杆，按下对准调整航向。':'按 N 对准下一圈，Shift 加速。'),trial?'结束本次试飞':'前往母港试飞')}
  </div>
  <div class="deckHead"><span>航行记录</span><span>已到访　${s.log.size} / ${bodies.length}</span></div>
  <div class="stops">${visits}</div>`
 }

 deck(){
  const s=this.s
  const tile=r=>action('go:'+r.id,r.name,`<i style="--zone:${r.color}">${r.code}</i><span>${r.name}<small>${r.en}</small></span>${s.room===r.id?'<em>当前位置</em>':icon('arrow',17)}`,'tile '+(s.room===r.id?'active':''))
  $('#content').innerHTML=`<div class="deckHead"><span>主甲板 &nbsp; / &nbsp; A</span><span>选择舱室快速前往</span></div>
  <div class="plan">
   ${tile(rooms[0])}${tile(rooms[1])}
   ${rooms.slice(2,10).sort((a,b)=>a.z-b.z||a.x-b.x).map(tile).join('')}
   ${tile(rooms[10])}
  </div><footer><span>舰首 ↑ &nbsp; · &nbsp; 舰尾 ↓</span><span>${s.visited.size} / ${rooms.length}　已探索</span></footer>`
 }
 help(){
  $('#content').innerHTML=`<div class="helpbody">${guide.map(([title,items])=>`<section><h3>${title}</h3>${items.map(([k,d])=>`<div><span>${d}</span><kbd>${k}</kbd></div>`).join('')}</section>`).join('')}</div><div class="tips">触屏可用左侧摇杆移动、右侧拖动环视或转向。手柄用双摇杆移动和转向，Y 开星图、X 切视角、A 确认或互动。<br>地球港区自动切入低速操纵，按 Shift 加力脱离。关闭飞行辅助可惯性滑行。按 Home 返回地球。</div>`
 }
 settings(){
  const s=this.s,o=s.settings
  const range=(id,title,min=0,max=1)=>`<label><span>${title}</span><input type="range" data-range="${id}" min="${min}" max="${max}" step=".05" value="${o[id]}"><i>${Math.round(o[id]*100)}%</i></label>`
  const toggle=(id,title)=>`<div><span>${title}</span>${action('toggle:'+id,title,`<i></i>${o[id]?'开':'关'}`,o[id]?'switch selected':'switch')}</div>`
  $('#content').innerHTML=`<div class="options">
   <div><span>画质</span><div class="choices">${['自动','流畅','精细','极致'].map((q,n)=>action('quality:'+n,q,q,o.quality===n?'selected':'')).join('')}</div></div>
   ${range('volume','总音量')}${range('music','环境音乐')}${range('sense','转向灵敏度',.25,2)}
   ${toggle('markers','天体与空间站标注')}${toggle('invert','反转飞行俯仰')}${toggle('reduced','降低镜头晃动和闪光')}${toggle('perf','显示帧率')}
   </div>
   <div class="footActions">${action('reset','回到地球轨道','回到地球轨道')}${action('clean','隐藏界面','隐藏界面 (P)')}${action('help','操作手册','操作手册')}</div>`
 }
}

