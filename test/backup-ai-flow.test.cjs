'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');
const {brief}=require('../tools/read.cjs');
const {compare}=require('../tools/compare.cjs');
const {audit}=require('../tools/check-images.cjs');

const first='https://img.test.alicdn.com/first.jpg';
const second='https://img.test.alicdn.com/second.jpg';
const mobile={
  itemId:'001620',skuId:'0030',title:'演示保温杯',group:'通勤',price:72,currency:'CNY',priceLabel:'页面价',
  url:'https://h5.m.taobao.com/awp/core/detail.htm?id=001620&skuId=0030&track=TEST_ONLY',
  selectedOptions:['白','480 ml'],capturedAt:'2026-12-24T03:00:00Z',notes:'旧版自用备注',
  detailImageUrls:[first+'?demo=1',first,second],imageReview:{evidence:[2],notes:'杯盖图已核对'},
  ocr:[{url:second,text:'未确认的识别内容'}]
};

test('legacy backup → selected group → reviewed AI text → full backup keeps the same products and evidence',async t=>{
  const f=harness();t.after(f.finish);
  const data={schema:'tao-compare/1',count:2,items:[
    mobile,{...mobile,title:'其他组的演示杯',group:'家用',selectedOptions:['灰','480 ml'],notes:'其他组备注'}
  ]};
  const raw=JSON.stringify(data);
  f.click('list');
  const input=f.get('input[type=file]');
  Object.defineProperty(input,'files',{value:[{size:Buffer.byteLength(raw),text:async()=>raw}]});
  input.dispatchEvent(new f.w.Event('change'));
  await new Promise(resolve=>setImmediate(resolve));
  f.click('commit');
  const before=JSON.stringify([...f.storage]);
  const group=f.get('#groups');
  group.value='通勤';group.dispatchEvent(new f.w.Event('change',{bubbles:true}));
  f.click('mode',2);
  const copy=()=>{
    const preview=f.get('#ai-text').textContent;
    assert.doesNotMatch(preview,/其他组|TEST_ONLY|未确认的识别内容|alicdn/);
    f.click('copy-ai');
    assert.equal(f.clip(),preview);
    const rows=JSON.parse(preview.slice(preview.indexOf('\n')+1));
    assert.equal(rows.length,1);
    return rows[0];
  };

  f.click('ai');
  assert.equal(f.clip(),undefined);
  const safe=copy();
  assert.equal(safe.商品,mobile.title);
  assert.equal(safe.图片结论,'杯盖图已核对');
  assert.deepEqual(safe.已核对图片序号,[2]);
  assert.equal(Object.hasOwn(safe,'备注'),false);
  assert.equal(Object.hasOwn(safe,'商品链接'),false);

  f.click('ai');f.get('#ai-links').click();f.get('#ai-notes').click();
  const shared=copy();
  assert.equal(shared.备注,mobile.notes);
  assert.equal(shared.商品链接,'https://item.taobao.com/item.htm?id=001620&skuId=0030');
  f.click('ai');assert.deepEqual(copy(),safe);
  const previous=f.clip();
  f.click('ai');
  f.get('#ai-text').append('意外改动');
  f.click('copy-ai');
  assert.equal(f.clip(),previous);
  assert.match(f.get('#message').textContent,/重新核对/);
  assert.equal(JSON.stringify([...f.storage]),before);

  const restored=JSON.parse(f.api.exportJSON(f.api.readAll()));
  assert.equal(restored.count,2);
  assert.deepEqual(restored.items[0].evidence,[second]);
  assert.equal(restored.items[0].ocr[0].text,mobile.ocr[0].text);
  assert.equal(restored.items[1].note,'其他组备注');
  for (const list of [data,restored]) {
    const [row]=brief(list).items;
    assert.deepEqual(row.checkedImages,safe.已核对图片序号);
    assert.equal(row.note,shared.备注);
    assert.deepEqual(audit(list),{items:2,issues:[]});
  }
  assert.deepEqual(compare(data,restored),{added:[],removed:[],matched:[
    {before:1,after:1,status:'same'},{before:2,after:2,status:'same'}
  ]});
  assert.equal(JSON.stringify(data),raw);
});

test('JD alphanumeric variants keep only verified SKU values through storage, sharing and re-import',t=>{
  const f=harness();t.after(f.finish);
  const records=['0005','0006'].map((skuId,i)=>({
    title:'演示面料',itemId:'demo_A',skuId,selectedOptions:['原色'],price:15,currency:'CNY',priceLabel:'页面价',
    capturedAt:'2026-12-24T04:00:0'+i+'Z',
    url:'https://item.m.jd.com/product/demo_A.html?track=discard&'+(i?'skuId':'sku')+'='+skuId
  }));
  const original={schema:'tao-compare/1',count:records.length,items:records};
  f.api.writeChanges(f.api.parseBackup(original));
  f.click('list');f.click('ai');
  assert.doesNotMatch(f.get('#ai-text').textContent,/商品链接|https:|discard/);
  f.get('#ai-links').click();f.click('copy-ai');
  const rows=JSON.parse(f.clip().slice(f.clip().indexOf('\n')+1));
  const expected=records.map(p=>'https://item.jd.com/product/demo_A.html?skuId='+p.skuId);
  assert.deepEqual(rows.map(p=>p.商品链接),expected);
  const backup=JSON.parse(f.api.exportJSON(f.api.readAll()));
  assert.deepEqual(Array.from(f.api.parseBackup(backup),p=>p.url),expected);
  assert.deepEqual(compare(original,backup).matched.map(m=>[m.before,m.after]),[[1,1],[2,2]]);
});
