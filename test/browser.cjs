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
    // Only the chosen locks expire, and only a subsequent capture supplies new values.
    await act('list');await act('amend');
    await get('#attrs').fill('克重：260 g/m²');
    await get('#title').fill('演示上衣 · 手动校正');
    await get('#shop').fill('演示店铺');
    await get('#options').fill('雾蓝 | L 码');
    await act('save');await act('amend');
    const unlock=get('#unlock'),priceLock=unlock.locator('label').filter({hasText:'价格组'}).locator('input');
    const materialLock=unlock.locator('label').filter({hasText:'参数 · 材质'}).locator('input');
    assert.equal(await priceLock.isVisible(),false);
    await unlock.locator('summary').click();
    await priceLock.check();await materialLock.check();
    await act('clear-unlock');
    assert.equal(await unlock.locator('input:checked').count(),0);
    await priceLock.check();
    await get('#label').fill('手动说明');
    assert.ok(await priceLock.isDisabled());assert.equal(await priceLock.isChecked(),false);
    await get('#label').fill(after[0].priceLabel);await priceLock.check();
    await get('#unlock-count').getByText('将解除 1 项').waitFor();
    for(const [width,height] of [[1280,862],[390,844],[320,640]]){
      await page.setViewportSize({width,height});
      await unlock.evaluate(el=>el.closest('.form').scrollTop=el.closest('.form').scrollHeight);
      assert.ok(await get('.form').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.ok(await get('footer').evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().bottom<=innerHeight));
      assert.ok(await materialLock.isVisible());
      if (width!==320) await snapshot('selective-unlock-'+width);
    }
    await act('save');
    const [unlocked]=await records();
    assert.equal(unlocked.price,92);assert.equal(unlocked.priceSource,'手工校正');
    assert.ok(!unlocked.manual.includes('price'));assert.ok(!Object.hasOwn(unlocked.attributes,'材质'));
    await act('close');await act('add');
    const [rescanned]=await records();
    assert.equal(rescanned.price,88);assert.equal(rescanned.priceSource,'页面');
    assert.deepEqual(rescanned.selectedOptions,['雾蓝','L 码']);
    assert.deepEqual(rescanned.attributes,{'克重':'260 g/m²'});
    await act('list');await act('amend');await unlock.locator('summary').click();
    await materialLock.check();await act('save');
    assert.ok(!Object.hasOwn((await records())[0].attributes,'材质'));
    await act('close');await act('add');
    assert.equal((await records())[0].attributes.材质,'棉');
    await page.setViewportSize({width:1280,height:862});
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
    const clip=()=>page.evaluate(()=>window.copied);
    await act('ai');
    assert.equal(await clip(),undefined);
    assert.equal(await get('dialog img,dialog a').count(),0);
    const safeText=await get('#ai-text').textContent();
    assert.match(safeText,/商品数据/);assert.match(safeText,/领型/);
    assert.doesNotMatch(safeText,/备注|商品链接|叠穿备选/);
    await snapshot('ai-desktop');
    await get('#ai-notes').check();await act('ai-next');
    assert.equal(await get('#ai-text mark.current').count(),1);
    await page.keyboard.press('Escape');
    assert.equal(await get('.chosen').getAttribute('data-mode'),'todo');
    assert.equal(await clip(),undefined);
    await act('ai');await act('copy-ai');
    assert.equal(await clip(),safeText);
    await act('mode',0);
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
    await act('ai');
    assert.equal(await get('#ai-notes').isChecked(),false);
    assert.equal(await get('#ai-links').isChecked(),false);
    await snapshot('ai-mobile');
    await get('#ai-notes').check();await get('#ai-links').check();
    await act('ai-next');
    for(const width of [390,320]){
      await page.setViewportSize({width,height:640});
      assert.deepEqual(await fit(),{dialog:true,bar:true,horizontal:false,visible:true});
      assert.ok(await get('[data-do=copy-ai]').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
      assert.ok(await get('#ai-text').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    assert.equal(await clip(),safeText);
    const included=await get('#ai-text').textContent();
    assert.match(included,/叠穿备选/);assert.match(included,/商品链接/);
    assert.doesNotMatch(included,/短绒|fixture-/);
    await act('copy-ai');assert.equal(await clip(),included);
    await page.setViewportSize({width:390,height:844});
    await act('amend');await snapshot('edit-mobile');
    assert.equal((await fit()).dialog,true);
    await act('back');await act('close');
    assert.equal(await get('dialog[open]').count(),0);

    // Use the actual file picker and shadow UI, with synthetic products and memory-only GM storage.
    await page.setViewportSize({width:1280,height:862});
    await act('list');
    await get('#pics').uncheck();
    await act('amend');
    await get('#price').fill('85');
    await get('#note').fill('领口偏紧，选大一码');
    await act('save');
    const unknown={url:'https://item.taobao.com/item.htm?id=77111',itemId:'77111',title:'演示手套',
      capturedAt:'2026-12-24T00:00:00Z',note:'先量掌围',price:39};
    await upload({schema:'pickbench/2',count:1,items:[unknown]});await act('commit');
    const baseline=await records(), imageCount=requests.length;
    const mixed=structuredClone(again);
    mixed.items[0].note='常规尺码';
    mixed.items[1].note='';
    mixed.items[2].price=99;
    mixed.items.push({...unknown,note:'',price:45},
      {...mixed.items[0],capturedOptions:['墨绿','XL'],selectedOptions:['墨绿','XL']});
    mixed.count=mixed.items.length;
    const summary=async()=> (await get('#import-counts').innerText()).replace(/\s+/g,'');
    const choose=i=>get('input[name="import-'+i+'"][value=replace]').check();
    await upload(mixed);
    assert.match(await summary(),/新增1件跳过4件替换0件/);
    assert.equal(await get('[data-import="3"] input').count(),0);
    assert.equal(await get('dialog img').count(),0);
    assert.equal((await fit()).horizontal,false);
    await snapshot('import-desktop');
    await choose(0);assert.match(await summary(),/跳过3件替换1件.*覆盖1件/);
    await act('back');assert.deepEqual(await records(),baseline);
    await page.setViewportSize({width:390,height:844});
    await upload(mixed);await choose(0);
    await snapshot('import-mobile');
    for(const width of [390,320]){
      await page.setViewportSize({width,height:700});
      assert.deepEqual(await fit(),{dialog:true,bar:true,horizontal:false,visible:true});
      assert.ok(await get('[data-do=commit]').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    }
    await page.evaluate(()=>{
      const key=Object.keys(memory).find(k=>k.startsWith('pb2:product:') && memory[k].itemId==='000001');
      memory[key].note='另一页刚核对过';
    });
    await act('commit');assert.equal(await get('[data-do=commit]').count(),0);
    await act('repreview');assert.match(await summary(),/跳过4件替换0件/);
    assert.match(await get('[data-import="0"]').innerText(),/另一页刚核对过/);
    await get('.other>summary').click();
    await get('[data-import="2"]>summary').click();await choose(2);
    await act('commit');
    const imported=await records();
    assert.equal(imported.length,5);
    assert.equal(imported[0].note,'另一页刚核对过');assert.equal(imported[0].price,85);
    assert.equal(imported[1].note,baseline[1].note);assert.equal(imported[2].price,99);
    assert.deepEqual(imported[3],baseline[3]);assert.deepEqual(imported[4].selectedOptions,['墨绿','XL']);

    // A note-only edit must preserve imported values the editor cannot parse losslessly.
    const special={...unknown,itemId:'77112',url:'https://item.taobao.com/item.htm?id=77112',
      title:'演示样布',selectedOptions:['雾蓝 | 轻薄版','L  码'],price:0.125,priceLabel:'每克',
      attributes:{说明:'第一行\r\n第二行'},evidence:['https://img.test.alicdn.com/old.jpg'],
      capturedAt:'2026-12-25T00:00:00Z'};
    await upload({schema:'pickbench/2',count:1,items:[special]});await act('commit');
    const original=(await records()).find(p=>p.itemId===special.itemId);
    await get('thead th').filter({hasText:special.title}).locator('[data-do=amend]').click();
    await get('#note').fill('只改备注');await act('save');
    const edited=(await records()).find(p=>p.itemId===special.itemId);
    assert.deepEqual(edited,{...original,note:'只改备注',updatedAt:edited.updatedAt});
    assert.equal(requests.length,imageCount);
    assert.deepEqual(errors,[]);
    console.log('PASS chromium · capture, edit, selective unlock, rescan, variants, undo, manual entry, import preview, selective replacement, stale preview, differences, images, copy, HTML, CSV, JSON, OCR, 390/320px.');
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
