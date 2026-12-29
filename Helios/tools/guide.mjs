// Render one reference card from the same deck plan and targets as the game.
import {chromium} from 'playwright'
import {readFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {bodies} from '../src/flight.js'
import {rooms} from '../src/location.js'
const brand=(await readFile('src/interface.js','utf8')).match(/export const logo=.([^\n]+).\n/)[1]
const hero='data:image/jpeg;base64,'+(await readFile('local/movie/frames/00116.jpg')).toString('base64')
const atlas='data:image/webp;base64,'+(await readFile('public/assets/planet-atlas.webp')).toString('base64')
const keys=[
 ['W / S','前进与反推'],['左键拖动','驾驶舱转向'],['A / D','平移'],['Q / E','滚转'],['R / C','升降'],
 ['Shift','加力'],['空格','制动'],['T','切换惯性滑行'],['滚轮','保持巡航推力'],['V','舰内外切换'],
 ['B','航标试飞'],['N','对准天体或航标'],['I','环行巡航'],['Home','回到地球'],['O / H','设置与手册']
]
const pair=([a,b])=>`<div class="combo"><kbd>${a}</kbd>${b}</div>`
const entries=[['F','离座或操作设备'],['WASD','步行，Shift 奔跑'],['Tab','舱室图与快速前往'],['G','返回驾驶席'],['Y','切换舷窗投影'],['K','拍照并保存'],['P','隐藏或恢复界面']]
const plan=[...rooms.slice(0,2),...rooms.slice(2,10).sort((a,b)=>a.z-b.z||a.x-b.x),rooms[10]]
const captions={bridge:'三块触控仪表',spine:'全景步道',lounge:'睡眠模式',mess:'吧台点餐',cryo:'生命体征扫描',gym:'离心训练器',garden:'樱花与雨幕',pool:'空格上浮 · C 下潜',conference:'行星简报',tactical:'编队推演',hangar:'穿梭机与货运平台'}
const heading=(n,a,b)=>`<h2><b>${n}</b>${a}<small>${b}</small></h2>`
const html=`<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Space;src:url('/assets/grotesk.woff2')}
@font-face{font-family:Orbit;src:url('/assets/orbit.woff2')}
@font-face{font-family:Plex;src:url('/assets/plex.woff2')}
*{box-sizing:border-box}html,body,h1,h2,p{margin:0}
body{background:#060e19;color:#f2f8ff;font:500 26px/1.2 Space,'Noto Sans CJK SC',sans-serif;--c:#8ee5ff;--a:#ffbb79}
header{height:365px;background:linear-gradient(0deg,#060e19,transparent 32%),linear-gradient(90deg,#060e19 19%,#060e19df 28%,transparent 65%),url("${hero}") right 40% / 1040px auto no-repeat;padding:58px 68px}
strong{font:700 23px Orbit;letter-spacing:6px;display:flex;align-items:center;gap:17px}
.logo{width:49px;height:46px}
h1{font-size:82px;letter-spacing:9px;margin:27px 0 15px -4px}
header p{font-size:27px;letter-spacing:3.5px;color:#d6e8ff}
main{margin:0 68px}
h2{font-weight:700;font-size:34px;display:flex;align-items:center;gap:18px;letter-spacing:1px}
h2 b{color:var(--a);font:500 24px Plex;letter-spacing:0}
small{font:500 18px Plex;letter-spacing:3px;color:#8ab0d1;margin-left:7px}
.combos{display:grid;grid-auto-flow:column;grid-template-rows:repeat(5,64px);grid-template-columns:1fr 1.18fr .95fr;margin:25px 0 19px}
.combo{display:flex;gap:19px;align-items:center;white-space:nowrap}
kbd{background:#14263a;color:var(--c);border:1px solid #365676;border-bottom-width:3px;padding:7px 14px;font:500 23px/1.25 Plex,'Noto Sans CJK SC';min-width:71px;border-radius:8px;text-align:center}
.tips{color:#b6cadd;line-height:1.6;font-size:24px}
section{border-bottom:1px solid #274059;margin-bottom:39px;padding-bottom:35px}
.targets{display:flex;justify-content:space-between;margin:23px -2px 24px}
.orb{width:98px;text-align:center;font-size:25px}
.orb i{display:block;width:98px;height:98px;background:url("${atlas}") var(--offset)/490px 196px no-repeat;margin-bottom:14px}
.orb:nth-child(8){position:relative;isolation:isolate}
.orb:nth-child(8) i{transform:scale(.8)}
.orb:nth-child(8):before,.orb:nth-child(8):after{content:'';position:absolute;left:-16px;top:26px;width:108px;height:32px;border:solid #e0c98d;border-width:6px 11px;border-radius:50%;transform:rotate(-32deg);z-index:-1}
.orb:nth-child(8):after{border-top-color:transparent;z-index:1}
.orb span{display:block;color:var(--c);font:500 24px Plex;margin-top:12px}
em{font-style:normal;color:var(--a)}
.lower{display:grid;grid-template-columns:412px 1fr;gap:36px}
.walk{margin-top:27px}
.walk>.combo{height:65px}
.door{display:flex;align-items:center;gap:18px;background:#0d1a2a;border:1px solid #21374e;border-radius:8px;padding:6px 13px 6px 17px}
.door b{color:var(--r);font:500 24px Plex}
.door div{font-size:25px}
.door p{font-size:19px;color:#a3c1d8;margin-top:5px}
.door.mid{grid-column:1 / -1;justify-content:center;gap:22px;border-color:#33506b}
.mid div,.mid p{display:inline;margin:0}
.mid p{margin-left:19px}
.map{display:grid;grid-template-columns:1fr 1fr;gap:10px 40px;margin-top:23px;grid-template-rows:57px 57px repeat(4,85px) 57px;position:relative}
.map:before{content:'';position:absolute;top:124px;bottom:57px;left:50%;transform:translateX(-50%);width:26px;background:linear-gradient(90deg,transparent 45%,#407b93 45%,#407b93 55%,transparent 55%),repeating-linear-gradient(180deg,transparent 0 49px,#407b93 49px 52px,transparent 52px 95px)}
.map:after{content:'舰首 ↑';position:absolute;right:14px;top:16px;font-size:19px;color:var(--c)}
footer{display:flex;justify-content:space-between;align-items:center;font-size:21px;color:#9db6d0;margin:31px 0 39px}
footer b{font:500 18px Plex;letter-spacing:3px}
</style><header><strong>${brand} HELIOS / 07</strong><h1>远昼号</h1><p>驾驶与甲板速查</p></header>
<main><section>${heading('01','驾驶','FLIGHT')}<div class="combos">${keys.map(pair).join('')}</div>
<p class="tips">舰外视角下，左键环绕，右键转向，滚轮调距。按 <em>B</em> 选择试飞，过圈后制动，按 <em>N</em> 对准下一圈。</p></section>
<section>${heading('02','跃迁','SOLAR NAVIGATION')}
<div class="targets">${bodies.map((b,i)=>`<div class="orb"><i style="--offset:${-98*(i%5)}px ${-98*Math.floor(i/5)}px"></i>${b.name}<span>${(i+1)%10}</span></div>`).join('')}</div>
<p class="tips">按 <em>M</em> 打开星图，或按数字选星。按 <em>J</em> 启动跃迁，前 2.5 秒内可按 <em>X</em> 取消。<br>推荐首航　<em>8 → J</em> 前往土星，抵达后按 <em>I</em> 环行巡航，按 <em>F</em> 离座去走廊看土星环。</p></section>
<section class="lower"><div>${heading('03','舱内','ON FOOT')}<div class="walk">${entries.map(pair).join('')}</div><p class="tips" style="margin-top:20px">离座后直行通往舰尾。<br>面向舰尾时，单号侧舱在左。</p></div>
<div>${heading('04','甲板图','DECK A')}<div class="map">${plan.map(r=>`<div class="door ${r.s?'':'mid'}" style="--r:${r.color}"><b>${r.code}</b><div>${r.name}<p>${captions[r.id]}</p></div></div>`).join('')}</div></div></section>
<footer><b>HELIOS　 /　 FIELD GUIDE</b><span>远昼号　·　天文影像署名见 CREDITS.txt</span></footer></main>`
await mkdir('builds',{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox','--disable-dev-shm-usage']})
try{
 const page=await browser.newPage({viewport:{width:1280,height:1080}})
 await page.route('http://guide.test/**',route=>{
   const path=new URL(route.request().url()).pathname
   if(path==='/')return route.fulfill({contentType:'text/html',body:html})
   return route.fulfill({path:'public'+path})
 })
 await page.goto('http://guide.test/')
 await page.evaluate(()=>document.fonts.ready)
 const {w,h,over}=await page.evaluate(()=>({w:document.body.scrollWidth,h:document.body.scrollHeight,
  over:[...document.querySelectorAll('.door,.combo')].filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>e.textContent)}))
 await page.screenshot({path:'builds/Helios-Guide.png',fullPage:true})
 console.log('Reference',w,h,over)
 if(w>1280||over.length)throw Error('Overflow in quick sheet')
}finally{await browser.close()}
