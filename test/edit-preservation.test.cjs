'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');
const a='https://img.test.alicdn.com/a.jpg', b='https://img.test.alicdn.com/b.jpg';
const gone='https://img.test.alicdn.com/old.jpg';

function edit(t,fields) {
  const f=harness(); t.after(f.finish);
  const row={url:'https://detail.tmall.com/item.htm?id=48321',itemId:'48321',title:'演示商品',
    capturedAt:'2026-12-24T01:02:03Z',price:39,selectedOptions:['灰色'],...fields};
  f.api.writeChanges([row]);
  f.click('list');f.click('amend');f.get('#note').value='补充备注';
  return f;
}

test('editing a note preserves literal separators, spacing and captured identity without new manual flags',t=>{
  const selectedOptions=['雾蓝 | 轻薄版','两件｜一套','L  码'];
  const f=edit(t,{selectedOptions});f.click('save');
  const [p]=f.api.readAll();
  assert.equal(p.note,'补充备注');
  assert.deepEqual([...p.selectedOptions],selectedOptions);
  assert.deepEqual([...p.capturedOptions],selectedOptions);
  assert.equal(p.manual.length,0);
});

test('valid imported price is not re-parsed when a different field is edited',t=>{
  const f=edit(t,{price:0.125,currency:'USD',priceLabel:'每克'});
  f.click('save');
  const [p]=f.api.readAll();
  assert.equal(p.note,'补充备注');
  assert.equal(p.price,0.125);
  assert.equal(p.manual.length,0);
});

test('browser line-ending normalization cannot turn an unrelated edit into a field change',t=>{
  const fields={shop:'示例\n店铺',group:'示例\n组',priceLabel:'会员\n折扣',attributes:{说明:'第一行\r\n第二行'}};
  const f=edit(t,fields);
  f.click('save');
  const [p]=f.api.readAll();
  assert.equal(p.note,'补充备注');
  for(const key of ['shop','group','priceLabel']) assert.equal(p[key],fields[key]);
  assert.equal(p.attributes.说明,fields.attributes.说明);
  assert.equal(p.manual.length+p.manualAttrs.length,0);
});

test('an unrelated edit preserves evidence order and missing-image references until explicitly edited',t=>{
  const f=edit(t,{detailImageUrls:[a,b],evidence:[b,gone,a]});
  f.click('save');
  const [p]=f.api.readAll();
  assert.deepEqual([...p.evidence],[b,gone,a]);
  assert.ok(f.api.issues(p).includes('原图已变更'));
  f.click('amend');
  f.get('.evidence').checked=false;f.click('save');
  assert.deepEqual([...f.api.readAll()[0].evidence],[b,gone]);
});

test('actual price and option edits still validate and lock the corrected fields',t=>{
  const f=edit(t,{selectedOptions:['原版 | 两件']});
  f.get('#options').value='墨绿 | L｜两件';f.get('#price').value='0.125';f.click('save');
  assert.match(f.get('#message').textContent,/最多两位小数/);
  assert.equal(f.api.readAll()[0].price,39);
  f.get('#price').value='0';f.click('save');
  const [p]=f.api.readAll();
  assert.equal(p.price,0);
  assert.deepEqual([...p.selectedOptions],['墨绿','L','两件']);
  assert.deepEqual([...p.capturedOptions],['原版 | 两件']);
  assert.deepEqual([...p.manual].sort(),['price','selectedOptions']);
});
