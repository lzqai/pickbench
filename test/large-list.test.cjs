'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function product(i,attributes) {
  const itemId=String(700000+i);
  return {itemId,title:'虚构样品'+i,url:'https://item.taobao.com/item.htm?id='+itemId,
    selectedOptions:['蓝'],group:'样例',price:10,attributes,capturedAt:'2026-01-01T00:00:00Z'};
}
function mount(t,items,schema='pickbench/2'){
  const f=harness();t.after(f.finish);
  f.api.writeChanges(f.api.parseBackup({items,count:items.length,schema}));
  f.click('list');
  return f;
}
function keys(f){
  return Array.from(f.shadow.querySelectorAll('tbody tr[data-kind]'),r=>r.dataset.kind+':'+r.cells[0].textContent);
}

test('sparse index preserves row order, same-name fields, blanks, zero and issue counts',t=>{
  const items=[
    {...product(0,{备注:'0',相同:'0',空:'',部分:'',不同:'甲'}),note:'自用'},
    product(1,{备注:'1',相同:'0',空:'',部分:'有',不同:'乙',孤项:'一'}),
    product(2,{相同:'0',不同:'甲'})
  ];
  const f=mount(t,items,'tao-compare/1');
  assert.equal(f.get('.segments'),null);
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 3 件');
  assert.match(f.get('.gaps').textContent,/^5 格/);
  const attrs=['attr:备注','attr:相同','attr:部分','attr:不同','attr:孤项'];
  assert.deepEqual(keys(f),['所选规格:所选规格','页面价格:页面价格',...attrs,'详情图:详情图',
    '我的选择:我的选择','备注:备注','分组:分组','采集时间:采集时间']);
  f.click('mode',1);
  assert.deepEqual(keys(f),['页面价格:页面价格','attr:备注','attr:部分','attr:不同','attr:孤项','备注:备注']);
  f.click('mode',2);
  assert.deepEqual(keys(f),['所选规格:所选规格','页面价格:页面价格','attr:备注','attr:部分','attr:孤项','详情图:详情图','备注:备注']);
  for (const i of [2,0,2,0,2,2]){
    f.click('locate');
    assert.equal(f.shadow.activeElement.dataset.n,String(i));
  }
});

test('single-product diff and all-empty keys retain the original filter semantics',t=>{
  const f=mount(t,[product(0,{空:'',已知:'0'})]);
  const all=keys(f);
  assert.ok(all.includes('attr:已知'));
  assert.ok(!all.includes('attr:空'));
  f.click('mode',1);
  assert.deepEqual(keys(f),all);
  assert.equal(f.get('.gaps').textContent,'0 格参数待补');
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 1 件');
  f.click('mode',2);
  assert.deepEqual(keys(f),['所选规格:所选规格','页面价格:页面价格','详情图:详情图']);
});

test('screen field selection matches the full export matrix for mixed sparse records',t=>{
  const items=Array.from({length:8},(_,i)=>{
    const attributes=Object.create(null);
    for(let j=0;j<18;j++) if((j+i)%5) attributes['参数'+j]=(j*i)%7?String((i+j)%3):'';
    return {...product(i,attributes),shop:i%2?'演示店':'',note:i===0?'自用':'',price:i===7?null:10,
      reviewTags:i%2?['耐用']:[],originalPrice:i%3?12:null};
  });
  const f=mount(t,items), before=JSON.stringify([...f.storage]);
  const matrix=Array.from(f.api.matrix(f.api.readAll()));
  for(const [i,accept] of [
    ()=>true,
    r=>r.kind==='页面价格'||new Set(r.values).size>1,
    r=>['待核实','页面价格','所选规格','详情图'].includes(r.kind)||r.values.some(v=>!v)
  ].entries()){
    f.click('mode',i);
    assert.deepEqual(keys(f),matrix.filter(accept).map(r=>r.kind+':'+r.name));
  }
  assert.equal(JSON.stringify([...f.storage]),before);
});
