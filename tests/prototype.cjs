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
await click('#reset');await click('#theme');await click('#tabs button:nth-child(2)');await shot('walls');
await p.selectOption('#material','2');await click('#back');assert.notEqual(await stats(),orig);
await click('#reset');await click('#theme');await click('#compare');await shot('compare');await click('#scenario button:first-child');assert.equal(await stats(),orig);
await click('#reset');
await click('#tabs button:nth-child(4)');await shot('model');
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
assert.deepEqual(errors,[]);console.log('OK')
}finally{await b.close()}
})()
