'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness,url}=require('./harness.cjs');

function setup(t,overrides={}) {
  const f=harness();t.after(f.finish);
  f.api.writeChanges([{url,itemId:'10002',skuId:'90007',capturedAt:'2026-01-02T00:00:00Z',
    title:'轻暖打底衫',shop:'样例店',price:89,priceLabel:'单件券后价',priceSource:'手工校正',
    selectedOptions:['雾蓝','L 码'],capturedOptions:['蓝','L'],group:'内搭',note:'保留备注',
    manual:['price','selectedOptions','title','shop'],manualAttrs:['克重','袖型'],
    attributes:{克重:'240 g/m²',材质:'棉'},...overrides}]);
  const read=()=>f.api.readAll()[0], before=read();
  const page={...before,title:'页面商品',shop:'页面店铺',price:null,priceRange:[69,99],currency:'USD',
    priceLabel:'区间价',priceSource:'页面',selectedOptions:before.capturedOptions,attributes:{克重:'220 g/m²',袖型:'插肩袖'},
    manual:[],manualAttrs:[],note:'',group:''};
  f.click('list');f.click('amend');
  const box=(key,kind='manual')=>{
    const el=f.get('#unlock input[data-lock="'+kind+'"][data-index="'+before[kind].indexOf(key)+'"]');
    assert.ok(el,'missing '+kind+' '+key);
    return el;
  };
  const attr=k=>box(k,'manualAttrs');
  function enter(id,value) {
    const el=f.get('#'+id);el.value=value;
    el.dispatchEvent(new f.w.Event('input',{bubbles:true}));
  }
  return {...f,read,before,page,box,attr,enter};
}

test('price alone follows the page only on a later matching capture, including range, currency, label and source',t=>{
  const {box,read,get,click,before,page,api}=setup(t);
  assert.equal(get('details#unlock')?.open,false);
  assert.equal(get('#unlock :checked'),null);
  box('price').click();
  assert.deepEqual(read(),before);
  assert.match(get('footer').textContent,/解除 1 项/);
  click('save');
  const saved=read();
  assert.deepEqual({...saved},{...before,manual:before.manual.slice(1),updatedAt:saved.updatedAt});
  assert.match(get('#message').textContent,/下次采集/);
  const [restored]=api.parseBackup(JSON.parse(api.exportJSON([saved])));
  assert.deepEqual(restored,saved);
  const next=api.refreshed(restored,page);
  for(const k of ['price','priceRange','currency','priceLabel','priceSource'])assert.deepEqual(next[k],page[k]);
  for(const k of ['title','shop','selectedOptions','capturedOptions','attributes','group','note'])assert.deepEqual(next[k],before[k]);
  assert.equal(api.identity(next),api.identity(before));
  assert.equal(api.refreshed(saved,{...page,priceRange:null,priceSource:'缺失'}).price,null);
});

test('releasing a removal waits for a matching parameter, and field keys cannot collide with parameter names',t=>{
  const {attr,read,get,click,before,page,api}=setup(t,{manualAttrs:['克重','袖型','price','<b>'],
    attributes:{克重:'240 g/m²',price:'手填','<b>':'<img>'}});
  assert.match(attr('袖型').closest('label').textContent,/已移除/);
  assert.equal(get('#unlock img'),null);
  attr('袖型').click();attr('price').click();click('save');
  const saved=read();
  assert.deepEqual(saved.attributes,before.attributes);
  assert.deepEqual([...saved.manualAttrs],['克重','<b>']);
  const missing=api.refreshed(saved,{...page,attributes:{}});
  assert.ok(!Object.hasOwn(missing.attributes,'袖型'));
  const next=api.refreshed(missing,{...page,attributes:{...page.attributes,price:'页面'}});
  assert.equal(next.attributes.袖型,'插肩袖');assert.equal(next.attributes.price,'页面');
  assert.equal(next.attributes.克重,'240 g/m²');assert.equal(next.price,89);
});

test('clearing, cancelling and closing an edit do not change the saved record',t=>{
  const {get,box,attr,read,click,before,w,api}=setup(t);
  attr('克重').click();box('shop').click();click('clear-unlock');
  assert.equal(get('#unlock :checked'),null);
  box('title').click();w.confirm=()=>false;click('back');
  assert.ok(box('title').checked);
  w.confirm=()=>true;click('back');assert.deepEqual(read(),before);
  click('amend');assert.equal(get('#unlock :checked'),null);
  box('shop').click();click('close');assert.equal(api.uiState.edit,null);assert.deepEqual(read(),before);
});

test('a released hand-filled parameter follows a later matching value, while a still-removed key stays absent',t=>{
  const {attr,box,enter,click,read,api,page}=setup(t);
  attr('克重').click();box('shop').click();
  enter('attrs','克重：240 g/m²\n材质：棉\n厚度：2 mm');
  assert.ok(attr('克重').checked);
  click('save');
  const saved=read();
  assert.deepEqual([...saved.manualAttrs],['袖型','厚度']);
  const empty=api.refreshed(saved,{...page,shop:'',attributes:{}});
  assert.equal(empty.attributes.克重,'240 g/m²');assert.equal(empty.shop,'样例店');
  const next=api.refreshed(empty,{...page,attributes:{...page.attributes,厚度:'4 mm'}});
  assert.deepEqual({...next.attributes},{克重:'220 g/m²',材质:'棉',厚度:'2 mm'});
  assert.equal(next.shop,'页面店铺');assert.equal(next.price,89);
});

test('a changed parameter drops its release even if the edit is later reverted',t=>{
  const {attr,box,enter,click,read,get}=setup(t);
  const initial=get('#attrs').value;
  box('price').click();attr('克重').click();
  enter('attrs',initial.replace('240','250'));
  assert.ok(attr('克重').disabled);assert.ok(!attr('克重').checked);
  enter('attrs',initial);
  assert.ok(!attr('克重').disabled);assert.ok(!attr('克重').checked);
  assert.equal(get('#unlock-count').textContent,'将解除 1 项');
  click('save');
  assert.deepEqual([...read().manualAttrs],['克重','袖型']);
  assert.ok(!read().manual.includes('price'));
});

for(const [id,value] of [['label','新条件'],['currency','EUR'],['price','0']]) {
  test('editing '+id+' revokes only the price selection and keeps the group protected',t=>{
    const {box,enter,click,read,api,page}=setup(t);
    box('price').click();box('title').click();enter(id,value);
    assert.ok(box('price').disabled);assert.ok(!box('price').checked);assert.ok(box('title').checked);
    click('save');
    const p=read(),next=api.refreshed(p,page);
    assert.ok(p.manual.includes('price'));assert.equal(next.title,page.title);
    assert.equal(next[id==='label'?'priceLabel':id],id==='price'?0:value);
  });
}

test('save rechecks actual edits, including renames, restored removals and changes without input events',t=>{
  const {box,attr,get,click,page,api,read}=setup(t);
  box('shop').click();box('selectedOptions').click();attr('克重').click();attr('袖型').click();
  get('#shop').value='新店';get('#attrs').value='面料克重：245 g/m²\n袖型：常规袖\n材质：棉';
  click('save');
  const p=read(),next=api.refreshed(p,page);
  assert.deepEqual([...p.manualAttrs].sort(),['面料克重','克重','袖型'].sort());
  assert.equal(next.shop,'新店');assert.equal(next.attributes.袖型,'常规袖');
  assert.ok(!Object.hasOwn(next.attributes,'克重'));
  assert.deepEqual(next.selectedOptions,page.selectedOptions);assert.equal(api.identity(p),api.identity(page));
});

test('invalid edits and stale saves keep the draft and never apply partial unlocks',t=>{
  const {box,attr,enter,get,click,read,api,before}=setup(t);
  box('price').click();attr('克重').click();enter('attrs','克重：重复\n克重：重复');click('save');
  assert.deepEqual(read(),before);assert.match(get('#message').textContent,/重复/);
  enter('attrs','克重：240 g/m²\n材质：棉');enter('note','草稿');
  assert.ok(attr('克重').checked);
  api.writeChanges([{...before,note:'其他标签页'}]);click('save');
  assert.match(get('#message').textContent,/其他标签页/);
  assert.deepEqual({...read()},{...before,note:'其他标签页'});
  assert.equal(get('#note').value,'草稿');assert.ok(box('price').checked);
});

test('no old locks means a normal one-step save, new edits become protected',t=>{
  const {get,enter,read,click}=setup(t,{manual:[],manualAttrs:[]});
  assert.equal(get('#unlock'),null);
  enter('shop','另一个店铺');click('save');assert.deepEqual([...read().manual],['shop']);
});
