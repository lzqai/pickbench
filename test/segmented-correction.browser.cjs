'use strict';
// Cross-feature acceptance test. No network, user storage, or system clipboard.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../pickbench.user.js'),'utf8');
const out=path.resolve('reports/segment-integration');
const group='通勤上衣', column=43, total=50;
const names={79:'面料克重',80:'版型',89:'袖口',90:'衣长',91:'胸围',92:'肩宽',93:'袖长',94:'下摆',95:'里料',96:'领型'};
const field=n=>names[n]||'参数'+n;
function fixture(i) {
  const itemId=String(880000+i);
  const attributes={};
  for(let j=1;j<=98;j++){
    if(i===column && [79,91].includes(j)) continue;
    attributes[field(j)]=j===79?'220 g/m²':j===91?'108 cm':'样本'+i+'-'+j;
  }
  return {itemId,skuId:'32',url:'https://item.taobao.com/item.htm?id='+itemId+'&skuId=32',
    group:i>total?'组外':group,title:'棉质衬衫 '+i,price:80+i,attributes,manualAttrs:[field(1)],
    selectedOptions:['蓝色','L'],note:'个人备注'+i,capturedAt:new Date(Date.UTC(2026,0,1,0,i)).toISOString()};
}
async function exercise(browser,width,height) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<500,offline:true,locale:'zh-CN'});
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const url='https://item.taobao.com/item.htm?id=880001&skuId=32';
  await page.route('**/*',route=>{
    if(route.request().url()===url) return route.fulfill({contentType:'text/html; charset=utf-8',
      body:'<!doctype html><body style="background:#edf3ee">PickBench · 虚构商品联调</body>'});
    errors.push('unexpected network request');
    return route.abort();
  });
  await page.goto(url);
  await page.evaluate(()=>{
    const attach=Element.prototype.attachShadow;
    Element.prototype.attachShadow=function(options){return attach.call(this,{...options,mode:'open'});};
    const store=new Map();
    Object.assign(window,{
      snapshot:()=>[...store.values()],GM_listValues:()=>[...store.keys()],GM_getValue:k=>structuredClone(store.get(k)),
      GM_setValue:(k,v)=>store.set(k,structuredClone(v)),GM_deleteValue:k=>store.delete(k),
      GM_setClipboard:text=>window.clip=text,GM_registerMenuCommand:()=>{},
      GM_addValueChangeListener:(key,fn)=>window.refresh=()=>fn(key,null,null,true)
    });
  });
  await page.addScriptTag({content:source});
  const ui=page.locator('#pickbench-2');
  const get=s=>ui.locator(s), press=loc=>width<500?loc.tap():loc.click();
  const act=name=>press(get('[data-do="'+name+'"]'));
  const editGap=()=>press(get('tbody [data-do="fill"]:focus'));
  const shot=label=>page.screenshot({path:path.join(out,width+'-'+label+'.png')});
  const position=()=>ui.evaluate(host=>{
    const root=host.shadowRoot, box=root.querySelector('.scroll'), active=root.activeElement;
    const td=active?.closest('td');
    if(!td) return {focus:active?.outerHTML.slice(0,100)};
    const rect=td.getBoundingClientRect(), area=box.getBoundingClientRect();
    const top=root.querySelector('thead').getBoundingClientRect().bottom;
    const left=root.querySelector('thead th').getBoundingClientRect().right;
    return {name:td.parentNode.cells[0].textContent,column:td.cellIndex,x:box.scrollLeft,y:box.scrollTop,
      visible:rect.top>=top-1 && rect.bottom<=area.bottom+1 && rect.left>=left-1 && rect.left<area.right-80};
  });
  const check=async(name)=>{
    const pos=await position();
    assert.ok(pos.name===name && pos.column===column && pos.visible && pos.x>0,JSON.stringify(pos));
    assert.ok(await ui.evaluate(host=>{
      const root=host.shadowRoot, cell=root.activeElement.closest('td').getBoundingClientRect();
      const msg=root.querySelector('#message').getBoundingClientRect();
      return msg.right<=cell.left || msg.left>=cell.right || msg.bottom<=cell.top || msg.top>=cell.bottom;
    }),'The message obscures the focused cell at '+width+'px');
    assert.equal(await get('thead strong').count(),total);
    assert.ok((await get('tbody tr').count()-1)*total<=4000);
    assert.equal(await get('#groups').inputValue(),group);
    return pos;
  };
  const items=Array.from({length:total+1},(_,i)=>fixture(i+1));
  await act('list');
  const chooser=page.waitForEvent('filechooser');
  await act('import');
  await (await chooser).setFiles({name:'segment.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({schema:'pickbench/2',count:items.length,items}))});
  await act('commit');
  await get('#groups').selectOption(group);
  const initial=await page.evaluate(()=>snapshot());
  assert.match(await get('.gaps').innerText(),/2 格/);
  await act('locate');
  await check(field(79));
  await act('locate');
  const start=await check(field(91));
  assert.ok(start.y>0);
  await page.evaluate(()=>refresh());
  assert.deepEqual(await check(field(91)),start);
  await shot('locate');
  await editGap();
  assert.equal(await get('label[for="fill-value"]').innerText(),field(91));
  assert.ok(await get('#fill-value').evaluate(el=>el.getRootNode().activeElement===el));
  await shot('edit');
  await press(get('footer [data-do="back"]'));
  assert.deepEqual(await check(field(91)),start);
  assert.deepEqual(await page.evaluate(()=>snapshot()),initial);
  await editGap();
  await get('#fill-value').fill('110 cm');
  await act('save');
  assert.deepEqual(await check(field(91)),start);
  assert.match(await get('tbody td:focus').innerText(),/110 cm\s*手填/);
  await shot('saved');
  items[total].note='另一组刚更新的备注';
  await page.evaluate(({itemId,note})=>{
    const key=GM_listValues().find(k=>GM_getValue(k).itemId===itemId);
    GM_setValue(key,{...GM_getValue(key),note});
    refresh();
  },items[total]);
  assert.deepEqual(await check(field(91)),start);
  await act('prev-fields');
  assert.equal(await get('.scroll').evaluate(box=>box.scrollLeft),start.x);
  await get('#field-query').fill(field(91));
  await act('find-field');
  assert.equal(await get('tr.located th').innerText(),field(91));
  assert.match(await get('tr.located td').nth(column-1).innerText(),/110 cm\s*手填/);
  assert.equal(await get('.scroll').evaluate(box=>box.scrollLeft),start.x);
  // In differences mode, price + 79 differing attributes exactly fill the first segment.
  // Completing the last row hides it. The following field moves into its place.
  await press(get('[data-mode="diff"]'));
  await act('locate');
  await check(field(79));
  assert.equal(await get('tbody tr').nth(79).locator('th').innerText(),field(79));
  await editGap();
  await get('#fill-value').fill('220 g/m²');
  await get('#fill-value').press('Enter');
  await check(field(80));
  assert.equal(await get('[data-mode="diff"]').getAttribute('aria-pressed'),'true');
  assert.match(await get('.gaps').innerText(),/0 格/);
  await shot('filtered');
  const product=items[column-1];
  Object.assign(product.attributes,{胸围:'110 cm',面料克重:'220 g/m²'});
  product.manualAttrs.push('胸围','面料克重');
  const expected=items.slice(0,total);
  await act('ai');
  const preview=await get('#ai-text').textContent();
  assert.doesNotMatch(preview,/个人备注|item\.taobao\.com/);
  assert.deepEqual(JSON.parse(preview.slice(preview.indexOf('\n'))).map(p=>[p.商品,p.参数,p.手工校正]),
    expected.map(p=>[p.title,p.attributes,p.manualAttrs]));
  await act('copy-ai');
  assert.equal(await page.evaluate(()=>window.clip),preview);
  const download=async kind=>{
    await act('exports');
    const pending=page.waitForEvent('download');
    await act(kind);
    return fs.readFileSync(await (await pending).path(),'utf8');
  };
  const selected=JSON.parse(await download('json')).items;
  const all=JSON.parse(await download('all-json')).items;
  assert.equal(all.length,total+1);
  assert.deepEqual(all.slice(0,total),selected);
  for(const [i,p] of all.entries()) {
    for(const [k,v] of Object.entries(items[i])) assert.deepEqual(p[k],v,p.title+' '+k);
  }
  const csv=(await download('csv')).trim().split('\r\n').map(line=>line.slice(1,-1).split('","'));
  const html=await page.evaluate(text=>{
    const doc=new DOMParser().parseFromString(text,'text/html');
    const fields={};
    for(const table of doc.querySelectorAll('table.compare')){
      const first=Number(table.dataset.start)-1;
      const codes=[...table.querySelectorAll('thead b')].map(el=>Number(el.textContent));
      if(!codes.length || codes.length>4 || codes.some((code,j)=>code!==first+j+1)) throw Error('Column order');
      for(const row of table.querySelectorAll('tr[data-kind="attr"]')){
        const key=row.cells[0].textContent.replace(/^参数 · /,'');
        const values=fields[key]??=[];
        if(values.length!==first || row.cells.length!==codes.length+1) throw Error('Missing or repeated columns');
        values.push(...[...row.cells].slice(1).map(c=>c.textContent));
      }
    }
    return fields;
  },await download('html'));
  assert.equal(csv.length,total+1);
  assert.equal(Object.keys(html).length,98);
  for(let j=1;j<=98;j++) {
    const k=field(j), index=csv[0].indexOf('参数·'+k);
    assert.deepEqual(csv.slice(1).map(row=>row[index]),expected.map(p=>p.attributes[k]));
    assert.deepEqual(html[k],expected.map(p=>p.attributes[k]));
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width+'px OK',start);
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
  const browser=await chromium.launch({executablePath:process.env.PICKBENCH_CHROMIUM||(fs.existsSync(chrome)?chrome:undefined)});
  try {
    for(const [w,h] of [[1280,862],[390,844],[320,700]]) await exercise(browser,w,h);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
