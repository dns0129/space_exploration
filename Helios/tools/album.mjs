import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {rooms} from '../src/location.js'
import {bodies,approach} from '../src/flight.js'
import {clips,fps} from './edit.js'

// The left image comes directly from a game capture, the wide image is
// a frame of the engine's continuous camera pass, with no gameplay overlays.
const sections=[
 ['BR','驾驶舱','FLIGHT DECK','start','flight',.63,'黎明线划过东亚。三块仪表从左到右分别控制飞行辅助、星图与飞行计划。','W / S　推力　　 M　星图　　 B　飞行计划'],
 ['EX','舰外','EXTERIOR','orbit','departure',.26,'远昼号全长约 240 米。环绕舰体，观察四台主发动机和转向时短促点火的姿控喷口。','V　切换视角　　 左键　环绕　　 滚轮　缩放'],
 ...rooms.slice(1).map((r,i)=>[r.code,r.name,r.en,r.id,r.id,[.26,.53,.28,.73,.49,.44,.36,.63,.37,.458][i],
 ['穿过玻璃步道，右舷是地球的蓝色大气层。白色箭头通往居住甲板。','沙发旁摆着茶具。帘幕合拢，灯带会随睡眠模式暗下去。','控制台连接八座冬眠舱。扫描时，观察光带逐一掠过舱体。','面向吧台，左侧供应沙拉，中间是番茄牛肉面，右侧是莓果布丁。','启动多轴离心训练器，观察嵌套环和训练座椅的运动。','径直走进悬浮水球。离开水膜会重新落回甲板。','樱花树下，环形雨幕收集冷凝水。绕到后方看看水培架。','在桌面的全息地球、火星和土星之间切换，侧边显示器也会更新。','观察红蓝编队推演和旗舰投影，在战术台前暂停或重启。','在机库入口向前走。左前方的终端调度穿梭机，靠墙的另一台控制货运平台。'][i],
 ['F　离座　　 W　前行　　 Y　切换观景','F　睡眠模式　　 Y　切换观景','F　生命体征扫描','F　点餐或取餐','F　启动训练器','空格　上浮　　 C　下潜　　 F　释放水滴','F　启动灌溉','F　切换简报','F　编队推演','F　调度设备　　 G　返回驾驶席'][i]]),
 ['JP','跃迁','TRANSIT','transit','jump',.507,'选择目标，等待引擎锁定航向。跃迁过程中也可以从舰外观察。','J　跃迁　　 X　蓄能时取消　　 V　切换视角'],
 ['SA','土星','SATURN','rings','saturn',.059,'环缝上方，光照将土星的影子投到冰粒带上。按 I 进入环行巡航，再离座欣赏窗外景色。','I　环行巡航　　 K　拍照　　 Home　回到地球']
]
const jpg=async path=>'data:image/jpeg;base64,'+(await readFile(path)).toString('base64')
const data={ship:[],solar:[]}
for(const [code,name,en,still,scene,u,caption,keys] of sections){
 const cut=clips.find(k=>k.id===scene)
 const n=Math.floor((cut.time+cut.length*u)*fps)
 const live=await jpg(still==='rings'?'qa/arrivals/saturn-out.jpg':'qa/gallery/'+still+'.jpg')
 const film=await jpg('local/movie/frames/'+String(n).padStart(5,'0')+'.jpg')
 data.ship.push({code,name,en,live,film,caption,keys})
}
const fieldNotes=[
 '密集的陨石坑让水星看起来像月球。按 I 绕向白昼，观察明暗交界线附近的地貌。',
 '金星的岩石地表藏在厚厚的云层之下。靠近亮面，可以看清弧形的浅色云带。',
 '曙光中继站就在右舷。关闭飞行辅助，转动舰首时仍能沿原来的方向滑行。',
 '在月面的明暗交界线上方寻找一颗蓝白色的小星球。那是 38 万千米外的地球。',
 '在北半球找到一片浅色圆环。试着压低高度，让锈红色的地平线铺满舷窗。',
 '在云带之间寻找大红斑。改变舰身滚转角，看看赤道附近的风带如何横过舷窗。',
 '两颗天体同时入镜。左边是硫黄色的木卫一，右上方能看到木星的云带。',
 '主环之间那一道宽阔的暗带是卡西尼环缝。向背光侧巡航，观察行星的影子。',
 '这颗淡青色冰巨星几乎横躺着公转。按 V 切换到舰外，再用滚轮拉远镜头。',
 '越过天王星，来到八大行星中离太阳最远的一颗。拍一张照片，按 Home 回到母港。'
]
for(const [index,b] of bodies.entries()){
 const live=await jpg('qa/arrivals/'+b.id+'-in.jpg')
 const film=await jpg('qa/arrivals/'+b.id+'-out.jpg')
 const altitude=Math.round(approach(b).pos.distanceTo(b.p)-b.r).toLocaleString('en-US')
 data.solar.push({code:'SOL '+String(index+1).padStart(2,'0'),name:b.name,en:b.en,live,film,caption:fieldNotes[index],
  keys:((index+1)%10)+'　选择'+b.name+'　　 J　跃迁　　 抵达高度 '+altitude+' km'})
}
let layout=await readFile('tools/album.html','utf8')
for(const f of ['plex','orbit','grotesk','helios-sc']){
 const url='data:font/woff2;base64,'+(await readFile('public/assets/'+f+'.woff2')).toString('base64')
 layout=layout.replace('src:url('+f+')','src:url("'+url+'")')
}
const credits=await readFile('public/CREDITS.txt','utf8')
layout=layout.replace('/*GALLERY*/[]',()=>JSON.stringify(data)).replace('<!--CREDIT-->',()=>credits.replaceAll('&','&amp;').replaceAll('<','&lt;'))
await mkdir('builds',{recursive:true})
await writeFile('builds/Helios-Atlas.html',layout)
console.log((data.ship.length+data.solar.length)+' image pairs • '+(Buffer.byteLength(layout)/1048576).toFixed(1)+' MiB')

