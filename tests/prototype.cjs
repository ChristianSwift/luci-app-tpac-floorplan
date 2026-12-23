const { chromium }=require('playwright'),assert=require('node:assert/strict'),dir=require('node:path').resolve(__dirname,'..')+'/';
(async()=>{
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH});
try{
const p=await b.newPage({viewport:{width:1440,height:960}}),errors=[];
p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3000);
await p.goto(require('node:url').pathToFileURL(dir+'prototype/index.html').href);
let click=s=>p.locator(s).click(),stats=()=>p.locator('#stats').innerText(),shot=async name=>{if(process.env.SCREENSHOTS) await p.screenshot({path:dir+'docs/'+name+'.png',fullPage:true});console.log(name,await stats())};
await shot('coverage');let orig=await stats();await click('#band button:first-child');assert.notEqual(await stats(),orig);
await click('#reset');let a=await p.locator('[data-ap="0"]').boundingBox();await p.mouse.move(a.x+43,a.y+23);await p.mouse.down();await p.mouse.move(a.x+145,a.y+110,{steps:5});await p.mouse.up();assert.notEqual(await stats(),orig);
await click('#reset');const heatImage=()=>p.locator('#plan image').getAttribute('href'), first=await heatImage();await click('#theme');await click('#tabs button:nth-child(2)');await shot('walls');
await p.selectOption('#material','2');await click('#back');assert.notEqual(await heatImage(),first);
await click('#reset');await click('#theme');await click('#compare');await shot('compare');await click('#scenario button:first-child');assert.equal(await stats(),orig);
await click('#reset');
await click('#tabs button:nth-child(4)');await p.selectOption('#target','1');await p.locator('#target').blur();await shot('model');
assert.match(await p.locator('#probe').innerText(),/绕射改善/);
const on=await heatImage();
await click('#diff');assert.notEqual(await heatImage(),on);
assert.match(await p.locator('#probe').innerText(),/直达/);
await click('#diff');assert.equal(await heatImage(),on);
assert.match(await p.locator('#side').innerText(),/通用估算/);
await p.selectOption('#mount','ceiling');
assert.match(await p.locator('#side').innerText(),/8 个型号/);
await p.selectOption('#mount','wall');
await p.locator('#yaw').fill('90');await p.locator('#yaw').dispatchEvent('change');
assert.equal(await p.locator('#angle').innerText(),'90°');
const importFile=async file=>{
 const chosen=p.waitForEvent('filechooser');
 await click('#import');await (await chosen).setFiles(file);
};
await importFile(dir+'prototype/example.json');
await p.getByText('已导入 · 5180 MHz',{exact:true}).waitFor();
const imported=await heatImage();
await importFile({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('[{}]')});
await p.locator('#note').filter({hasText:'未更改'}).waitFor();
assert.equal(await heatImage(),imported);
await click('#band button:first-child');
assert.match(await p.locator('#side').innerText(),/2412 MHz/);
await click('#band button:last-child');
await p.selectOption('#mode','off');assert.notEqual(await heatImage(),imported);
await p.selectOption('#mode','auto');assert.equal(await heatImage(),imported);
await click('#clear');
assert.deepEqual(await p.evaluate(()=>{
 const t=validateTable({mhz:5180,az:[-180,0,180],polar:[0,90,180],db:[[0,2,0],[0,6,0],[0,2,0]]});
 return [interpolate(t,90,45),interpolate(t,0,90),interpolate(t,180,90),interpolate(t,-180,90)];
}),[2,6,2,2]);
await click('#reset');await click('#tabs button:nth-child(4)');
assert.match(await p.locator('#side').innerText(),/方向图缺失/);
const before=await stats();
await p.locator('#cut').fill('-31');
assert.equal(await stats(),before);
await p.locator('#goal').fill('-45');
assert.notEqual(await stats(),before);
await p.selectOption('#env',{index:1});
assert.match(await p.locator('#side').innerText(),/2[.]5/);
await p.locator('#rx').fill('1.5');
await p.locator('#rx').dispatchEvent('change');
assert.equal(await p.locator('#rxval').textContent(),'1.5 m');
const results=await p.evaluate(()=>{
 const checks=[];
 for(band of [0,1]){
 const a={x:0,y:0,z:rx,ch:[1,36]};
 walls=[];
 checks.push(signal(a,500,0,20));
 walls=[[250,-10,250,10,1]];
 checks.push(signal(a,500,0,20));
 }
 reset();return checks;
});
assert.deepEqual(results.map(x=>x.toFixed(2)),['-40.58','-44.58','-43.47','-50.47']);
for(let width of [1440,1024,768,390,320]){
 await p.setViewportSize({width,height:870});
 for(let i=1;i<=4;i++){await click('#tabs button:nth-child('+i+')');let v=await p.evaluate(()=>document.documentElement.scrollWidth);assert.equal(v,width)}
}
await p.setViewportSize({width:1440,height:960});
await click('#reset');
await click('#tabs button:nth-child(2)');
assert.equal(await p.locator('#material option').count(),10);
for(let i=0;i<10;i++){
 await p.selectOption('#material',String(i));
 assert.equal(await p.locator('#material').inputValue(),String(i));
}
await click('#back');
await p.locator('#plan').hover({position:{x:300,y:200}});
assert.match(await p.locator('#probe').innerText(),/穿墙/);
if(process.env.ANT_DIR){
 const fs=require('node:fs'),path=require('node:path');
 for(const file of fs.readdirSync(process.env.ANT_DIR)){
  const data=fs.readFileSync(path.join(process.env.ANT_DIR,file)).toString('base64');
  const meta=await p.evaluate(s=>parsePatterns(Uint8Array.from(atob(s),c=>c.charCodeAt(0))).map(t=>t.mhz),data);
  const five=file.endsWith('_5G');
  assert.deepEqual(meta,Array.from({length:21},(_,i)=>five?5000+i*50:2400+i*5));
 }
 console.log('ant files OK');
}
assert.deepEqual(errors,[]);console.log('OK')
}finally{await b.close()}
})()
