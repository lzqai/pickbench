'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../pickbench.user.js'),'utf8');
const demo=require('../examples/demo.json');


const errors=[];
const image=i=>`<svg width="120" height="120" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
<rect width="120" height="120" fill="#edf0ee"/>
<g transform="translate(10,8)"><path fill="${['#324641','#756659','#40516c'][i]}" d="M35 9 Q50 20 65 9 L85 18 97 80 85 84 72 37 74 94 26 94 28 37 15 84 3 80 15 18Z"/><path stroke="#fff" fill="none" opacity=".3" stroke-width="1.8" d="M33 10 Q50 27 67 10 M26 88 H74M4 75 16 79M96 75 84 79M27 37 22 15M73 37 78 15" /></g></svg>`;
const preview=structuredClone(demo);
preview.items.forEach((p,i)=>{
  const host=i===1?'img.test.360buyimg.com':'img.test.alicdn.com';
  p.thumb='https://'+host+'/fixture-'+i+'.jpg';
  p.detailImageUrls=[p.thumb];
});
const output=path.resolve('reports');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pickbench-check-'));
fs.mkdirSync(output,{recursive:true});
const chrome=process.env.PICKBENCH_CHROMIUM ||
  (process.platform==='win32' && fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')?
    'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined);
async function run() {
  const browser=await chromium.launch({headless:true,executablePath:chrome});
  const page=await browser.newPage({viewport:{width:1280,height:862},acceptDownloads:true,locale:'zh-CN'});
  page.setDefaultTimeout(6500);
  const start='https://detail.tmall.com/item.htm?id=91500&skuId=715&spm=unused';
  const requests=[];

  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===start) return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="zh-CN">
      <style>body{background:#e9efeb;font:16px system-ui;margin:0}.sample{margin:20px;color:#4a5c52}button{background:red}table{display:none}.hidden{display:none}</style>
      <body><div class="sample">PickBench · 模拟商品页 / 示例数据</div>
      <div id="product"><h1 class="mainTitle">演示上衣</h1><div class="priceWrap">券后 ¥99.01</div>
      <div class="skuItem selected">蓝色</div><div class="skuItem hidden selected">过期</div>
      <ul id="J_AttrUL"><li>材质：棉</li></ul></div></body></html>`});
    const hit=url.match(/^https:\/\/img\.test\.(?:alicdn|360buyimg)\.com\/fixture-([012])\.jpg$/);
    if(hit){requests.push(url);return route.fulfill({body:image(+hit[1]),contentType:'image/svg+xml'});}
    return route.abort();
  });
  try {
    await page.goto(start);
    await page.evaluate(()=>{
      // Test-only visibility for locators. The production root is closed.
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(opts){
        window.requestedMode=opts.mode;
        return attach.call(this,{...opts,mode:'open'});
      };
      window.memory={};
      Object.assign(window,{
        GM_listValues:()=>Object.keys(memory),GM_getValue:(k,d)=>k in memory?structuredClone(memory[k]):d,
        GM_setValue:(k,v)=>{memory[k]=structuredClone(v);},GM_deleteValue:k=>delete memory[k],
        GM_setClipboard:t=>window.copied=t,GM_registerMenuCommand:()=>{},GM_addValueChangeListener:(_,fn)=>window.onPBChange=fn
      });
    });
    await page.addScriptTag({content:source});
    assert.equal(await page.evaluate(()=>window.requestedMode),'closed');
    const ui=page.locator('#pickbench-2');
    const act=(name,index=0)=>ui.locator('[data-do="'+name+'"]').nth(index).click();
    const get=s=>ui.locator(s);
    const count=()=>get('thead th[scope="col"]').count();
    const records=()=>page.evaluate(()=>Object.entries(memory).filter(([k])=>k.startsWith('pb2:product:')).map(([,v])=>v));
    const upload=async data=>{
      const chooser=page.waitForEvent('filechooser');
      await act('import');
      await (await chooser).setFiles({name:'example.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    };
    const snapshot=async name=>{
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:path.join(output,name+'.png')});
    };
    await act('add');await act('list');
    assert.equal(await count(),2);
    assert.deepEqual((await records())[0].selectedOptions,['蓝色']);
    await act('amend');
    await get('#note').fill('示例备注');
    await get('#attrs').fill('材质：棉\n克重：260 g/m²');
    await get('#decision').selectOption({label:'首选'});
    await get('#price').fill('92.00');
    await act('save');await act('close');
    await page.locator('.priceWrap').evaluate(e=>e.textContent='券后 ¥88');
    await act('add');
    const after=await records();
    assert.equal(after.length,1);assert.equal(after[0].price,92);assert.equal(after[0].attributes.克重,'260 g/m²');assert.equal(after[0].note,'示例备注');
    await page.locator('.skuItem').first().evaluate(e=>e.textContent='白色');
    await act('add');await act('list');
    assert.equal((await records()).length,2);
    await act('remove');await act('undo');assert.equal((await records()).length,2);
    await act('remove');await act('remove');
    assert.equal((await records()).length,0);
    await act('manual');await get('#title').fill('手工录入');await get('#options').fill('米白 | XL');
    await act('save');assert.equal((await records())[0].title,'手工录入');
    await act('remove');
    await page.locator('#product').evaluate(e=>e.hidden=true);
    await upload(preview);await act('commit');
    assert.equal(await count(),4);
    assert.equal(requests.length,0);
    await get('#pics').check();
    await page.waitForFunction(()=>Array.from(document.querySelector('#pickbench-2').shadowRoot.querySelectorAll('img')).filter(n=>n.complete && n.naturalWidth).length===3);
    assert.equal(requests.length,3);
    await get('#message').evaluate(el=>el.replaceChildren());
    await snapshot('compare');
    await act('mode',1);
    assert.equal(await get('tbody th').getByText('领型',{exact:true}).count(),0);
    await act('mode',2);
    assert.equal(await get('tbody th').getByText('面料克重',{exact:true}).count(),1);
    await act('mode',0);await act('ai');
    assert.ok((await page.evaluate(()=>window.copied)).includes('商品数据'));
    const saved=[];
    for(const type of ['html','csv','json']){
      const pending=page.waitForEvent('download');
      await act('exports');await act(type);
      const download=await pending;
      const file=path.join(tmp,download.suggestedFilename());
      await download.saveAs(file);
      assert.ok(file.endsWith('.'+type));
      saved.push(fs.readFileSync(file,'utf8'));
    }
    assert.match(saved[0],/离线阅读/);assert.doesNotMatch(saved[0],/<script|<img/i);
    assert.equal(saved[1].charCodeAt(0),0xfeff);
    const again=JSON.parse(saved[2]);assert.equal(again.count,3);
    await upload(again);await act('commit');
    assert.equal((await records()).length,3);
    await upload({schema:'pickbench-ocr/1',images:[{url:preview.items[0].thumb,text:'短绒 260 g/m²\n仅作演示'}]});
    await act('commit');await act('images');
    await get('#search-ocr').fill('短绒');
    assert.equal(await get('.ocr details[open]').count(),1);
    await get('.evidence').first().check();
    await act('save');
    assert.equal((await records())[0].evidence.length,1);
    await upload({...again,count:5});
    await get('#message').getByText(/请使用/).waitFor({state:'visible'});
    assert.equal((await records()).length,3);
    await act('close');
    await page.setViewportSize({width:390,height:844});
    await act('list');
    await snapshot('mobile');
    const fit=()=>page.evaluate(()=>{
      const root=document.querySelector('#pickbench-2').shadowRoot;
      const dlg=root.querySelector('dialog'),bar=root.querySelector('.bar'),scroll=root.querySelector('.scroll');
      return {dialog:dlg.scrollWidth<=dlg.clientWidth+1,bar:bar.scrollWidth<=bar.clientWidth+1,
        horizontal:scroll.scrollWidth>scroll.clientWidth+1,visible:dlg.getBoundingClientRect().bottom<=innerHeight+1};
    });
    assert.deepEqual(await fit(),{dialog:true,bar:true,horizontal:true,visible:true});
    await act('amend');await snapshot('edit-mobile');
    assert.equal((await fit()).dialog,true);
    await act('back');await act('close');
    assert.equal(await get('dialog[open]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS chromium · capture, edit, rescan, distinct variants, undo, manual entry, import, differences, images, copy, HTML, CSV, JSON, OCR, 390px.');
  } catch(e) {
    console.error(errors.slice(0,4));
    console.error(await page.evaluate(()=>document.querySelector('#pickbench-2')?.shadowRoot?.querySelector('#message')?.textContent));
    await page.screenshot({path:path.join(output,'failure.png')});
    throw e;
  } finally {
    await browser.close();
    for (const file of fs.readdirSync(tmp)) if (/^pickbench-\d+\.(html|csv|json)$/.test(file)) fs.unlinkSync(path.join(tmp,file));
    fs.rmdirSync(tmp);
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
