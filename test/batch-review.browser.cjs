'use strict';
// Isolated Chromium, synthetic page and in-memory GM. All non-fixture requests are blocked.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../pickbench.user.js'),'utf8');
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const out=path.resolve('reports/batch-review');
const url='https://item.taobao.com/item.htm?id=850001';
async function check(browser,width,height){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<500,offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  const errors=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(route.request().url()===url) return route.fulfill({contentType:'text/html',body:'<!doctype html><body style="background:#eff4ee"></body>'});
    errors.push('unexpected request');return route.abort();
  });
  await page.goto(url);
  await page.evaluate(()=>{
    const attach=Element.prototype.attachShadow;
    Element.prototype.attachShadow=function(opts){return attach.call(this,{...opts,mode:'open'})};
    const store=new Map();
    for(let i=1;i<=3;i++){
      const itemId=String(850000+i);
      store.set('pb2:product:'+i,{itemId,title:'样衣 '+i,selectedOptions:['墨绿','L'],group:'冬装',
        url:'https://item.taobao.com/item.htm?id='+itemId,price:78+i,capturedAt:'2026-01-01T00:00:00Z'});
    }
    for(const [i,kind] of ['favorite','import'].entries())
      store.set('pb2:pending:v1:'+String(i).padStart(32,'0'),{v:1,kind,count:2+i,started:Date.UTC(2026,11,24,2,38+4*i)});
    window.writes=[];
    Object.assign(window,{
      GM_listValues:()=>[...store.keys()],GM_getValue:(k,d)=>store.has(k)?structuredClone(store.get(k)):d,
      GM_setValue:k=>writes.push('unexpected '+k),GM_deleteValue:k=>{writes.push(k);store.delete(k)},
      GM_addValueChangeListener:()=>{},GM_registerMenuCommand:()=>{}
    });
  });
  await page.addScriptTag({content:source});
  const ui=page.locator('#pickbench-2'), act=name=>ui.locator('[data-do="'+name+'"]').first();
  const shot=name=>page.screenshot({path:path.join(out,name+'-'+width+'.png')});
  const key=k=>page.keyboard.press(k);
  const focused=el=>el.evaluate(e=>e.getRootNode().activeElement===e);
  const visibleInPanel=el=>el.evaluate(e=>{
    const box=e.getBoundingClientRect(), panel=e.closest('#batches').getBoundingClientRect();
    return box.top>=panel.top && box.bottom<=panel.bottom && box.left>=panel.left && box.right<=panel.right;
  });
  const fits=()=>ui.locator('#batches').evaluate(el=>{
    const dlg=el.closest('dialog'), sc=dlg.querySelector('.scroll');
    return el.scrollWidth<=el.clientWidth+1 && dlg.scrollWidth<=dlg.clientWidth+1 &&
      dlg.getBoundingClientRect().bottom<=innerHeight && sc.clientHeight>60;
  });
  await act('list').click();
  assert.ok(await ui.locator('#batches').isHidden());
  await act('batch-toggle').waitFor();
  assert.ok(await fits());
  await shot('notice');
  assert.ok(await visibleInPanel(act('batch-toggle')) && await visibleInPanel(act('batch-later')));
  await act('batch-later').click();
  assert.ok(await focused(act('batch-toggle')));
  await key('Enter');
  await act('batch-review').waitFor();
  assert.ok(await fits());
  await shot('list');
  assert.ok(await visibleInPanel(act('batch-review')));
  await key('Tab');await key('Tab');
  assert.ok(await focused(act('batch-review')));
  await key('Enter');
  assert.ok(await focused(ui.locator('#batch-confirm')));
  assert.ok(await act('batch-clear').isDisabled());
  await key('Space');await key('Escape');
  assert.ok(await focused(act('batch-review')));
  await key('Enter');
  assert.ok(await act('batch-clear').isDisabled());
  await key('Space');await key('Tab');await key('Tab');
  assert.ok(await focused(act('batch-clear')));
  assert.ok(await fits());
  await shot('confirm');
  assert.ok(await visibleInPanel(act('batch-clear')));
  assert.deepEqual(await page.evaluate(()=>writes),[]);
  await key('Enter');
  assert.equal(await ui.locator('[data-do=batch-review]').count(),1);
  assert.ok(await focused(act('batch-toggle')));
  await key('Escape');
  assert.ok(await focused(act('batch-toggle')));
  await key('Escape');
  assert.ok(await ui.locator('dialog').isHidden());
  assert.deepEqual(await page.evaluate(()=>writes),['pb2:pending:v1:'+'1'.padStart(32,'0')]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',width,'keyboard, focus, layout and single-marker clearance');
}
async function run(){
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.PICKBENCH_CHROMIUM ||
    (fs.existsSync(chrome)?chrome:undefined)});
  try {for(const [w,h] of [[320,640],[1280,820]]) await check(browser,w,h);}
  finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
