import {chromium} from 'playwright'
const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--disable-background-timer-throttling']})
try{
const page=await browser.newPage({viewport:{width:Number(process.env.W||1440),height:Number(process.env.H||900)},deviceScaleFactor:1})
page.on('console',m=>{if(!m.text().includes('ReadPixels'))console.log(m.text().slice(0,2600))})
page.on('pageerror',e=>console.log('error',e))
await page.goto(process.env.URL||'http://127.0.0.1:3000/?inspect',{timeout:60000})
await page.waitForSelector('#loading',{state:'hidden',timeout:50000})
await page.evaluate(()=>document.fonts.ready)
for(let i=2;i<process.argv.length;i+=2){
 if(process.argv[i+1])await page.evaluate(process.argv[i+1])
 await page.waitForTimeout(Number(process.env.DELAY||80))
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 console.log(process.argv[i],await page.evaluate(()=>[window.sim?.renderer?.info?.render,Math.round(performance.now())]))
 await page.screenshot({path:'qa/'+process.argv[i]+'.jpg',quality:94,timeout:40000})
}
}finally{await browser.close()}
