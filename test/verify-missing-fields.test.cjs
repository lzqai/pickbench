'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function setup(t,changes={},name='面料克重') {
  const f=harness();
  t.after(f.finish);
  const common={itemId:'32001',url:'https://detail.tmall.com/item.htm?id=32001',
    capturedAt:'2026-01-01T00:00:00Z',title:'样例上衣',price:79.9,group:'冬装'};
  f.api.writeChanges([
    {...common,selectedOptions:['燕麦 | L'],note:'原样保留',manual:['price'],priceSource:'手工校正',
      attributes:{整件重量:'180 g',布料克重:'另一项',说明:'第一行\r\n第二行  保留空格'},
      manualAttrs:['整件重量','已删除'],...changes},
    {...common,selectedOptions:['蓝色'],attributes:{整件重量:'230 g',布料克重:'原值',说明:'样例',[name]:'220 g/m²'}},
    {...common,selectedOptions:['短袖'],group:'夏装',attributes:{袖长:'20 cm'}}
  ]);
  f.click('list');
  const groups=f.get('#groups');
  groups.value='冬装';groups.dispatchEvent(new f.w.Event('change',{bubbles:true}));
  f.get('[data-mode="todo"]').click();
  return f;
}

test('focused correction changes only the exact key and manual flag on this variant',t=>{
  const f=setup(t), before=f.api.readAll();
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 1 件');
  assert.match(f.get('.gaps').textContent,/1 格/);
  f.click('locate');
  assert.equal(f.shadow.activeElement.dataset.do,'fill');
  f.click('fill');
  assert.equal(f.get('label[for="fill-value"]').textContent,'面料克重');
  assert.equal(f.shadow.activeElement,f.get('#fill-value'));
  assert.equal(f.get('#attrs'),null);
  assert.equal(f.get('#unlock'),null);
  f.get('#fill-value').value=' 215 g/m² ';f.click('save');
  const rows=f.api.readAll();
  before[0].attributes.面料克重='215 g/m²';
  before[0].manualAttrs.push('面料克重');before[0].updatedAt=rows[0].updatedAt;
  assert.deepEqual(rows,before);
  assert.equal(f.get('#groups').value,'冬装');
  assert.equal(f.get('[data-mode="todo"]').getAttribute('aria-pressed'),'true');
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 0 件');
  assert.equal(f.shadow.activeElement.closest('tr').cells[0].textContent,'详情图');
  assert.match(f.get('#message').textContent,/原行已隐藏/);
  const recaptured=f.api.refreshed(rows[0],{...rows[0],attributes:{面料克重:'999',已删除:'不会恢复'}});
  assert.equal(recaptured.attributes.面料克重,'215 g/m²');
  assert.equal(recaptured.attributes.已删除,undefined);
});

test('unknown values and cancellation do not write, Esc respects unsaved input',t=>{
  const f=setup(t), before=f.api.readAll();
  f.click('fill');
  const field=f.get('#fill-value');
  for (const v of ['','  ','\u200b','—','未知','待核实','x'.repeat(501)]) {
    field.value=v;f.click('save');
    assert.ok(f.get('#fill-error').textContent);
    assert.deepEqual(f.api.readAll(),before);
  }
  field.value='123';field.dispatchEvent(new f.w.Event('input',{bubbles:true}));
  const escape=()=>f.get('dialog').dispatchEvent(new f.w.Event('cancel',{cancelable:true}));
  f.w.confirm=()=>false;escape();
  assert.equal(f.get('#fill-value').value,'123');
  f.w.confirm=()=>true;escape();
  assert.deepEqual(f.api.readAll(),before);
  assert.equal(f.shadow.activeElement,f.get('[data-do="fill"]'));
});

test('manual removal requires explicit restoration and built-in names keep their own rows',t=>{
  const f=setup(t,{manualAttrs:['备注']},'备注');
  f.get('[data-mode="all"]').click();
  f.click('fill');assert.match(f.get('#fill-help').textContent,/恢复/);
  f.click('back');assert.equal(f.api.readAll()[0].attributes.备注,undefined);
  f.click('fill');f.get('#fill-value').value='0';
  const enter=isComposing=>f.get('#fill-value').dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Enter',isComposing,bubbles:true}));
  enter(true);assert.equal(f.api.readAll()[0].attributes.备注,undefined);
  enter(false);
  const p=f.api.readAll()[0];
  assert.equal(p.attributes.备注,'0');assert.equal(p.note,'原样保留');
  assert.deepEqual([...p.manualAttrs],['备注']);
  assert.equal(f.shadow.activeElement.closest('tr').dataset.kind,'attr');
  assert.match(f.shadow.activeElement.textContent,/0 手填/);
});

test('literal names and values stay text, including quotes and colons',t=>{
  const key='说明："A" <b>层</b>', f=setup(t,{},key);
  f.click('fill');assert.equal(f.get('label[for="fill-value"]').textContent,key);
  f.get('#fill-value').value='<i>测试</i>：0';f.click('save');
  assert.equal(f.api.readAll()[0].attributes[key],'<i>测试</i>：0');
  assert.equal(f.get('tbody td i'),null);
});

test('another tab moving the item cannot be overwritten or redirect focus to its neighbor',t=>{
  const f=setup(t);
  f.click('fill');f.get('#fill-value').value='215';
  const p=f.api.readAll()[0];
  f.api.writeChanges([{...p,group:'夏装',attributes:{...p.attributes,面料克重:'333'}}]);
  f.click('save');
  assert.equal(f.api.readAll()[0].attributes.面料克重,'333');
  assert.equal(f.get('#fill-value').value,'215');
  assert.match(f.get('#message').textContent,/更新/);
  f.click('back');
  assert.equal(f.shadow.activeElement,f.get('#groups'));
  assert.match(f.get('#message').textContent,/移组/);
});

test('a change between snapshot and commit preserves both the remote update and the draft',t=>{
  const f=setup(t), before=f.api.readAll(), other=harness({storage:f.storage});
  t.after(other.finish);
  f.click('fill');f.get('#fill-value').value='215 g/m²';
  const list=f.w.GM_listValues;
  let reads=0;
  f.w.GM_listValues=()=>{
    if (++reads===2) other.api.writeChanges([{...before[1],note:'刚刚更新'}]);
    return list();
  };
  f.click('save');
  assert.equal(f.get('#fill-value').value,'215 g/m²');
  assert.match(f.get('#message').textContent,/变化/);
  assert.deepEqual(f.api.readAll()[0],before[0]);
  assert.equal(f.api.readAll()[1].note,'刚刚更新');
});

test('two gaps on one item count once and the next locator continues after returning',t=>{
  const f=setup(t), rows=f.api.readAll();
  f.api.writeChanges([{...rows[1],attributes:{...rows[1].attributes,单层厚度:'1 mm'}}]);
  f.click('list');
  assert.match(f.get('.gaps').textContent,/2 格/);
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 1 件');
  f.click('locate');f.shadow.activeElement.click();f.click('back');f.click('locate');
  assert.equal(f.shadow.activeElement.closest('tr').cells[0].textContent,'单层厚度');
  f.shadow.activeElement.click();f.get('#fill-value').value='0.8 mm';f.click('save');
  assert.match(f.get('.gaps').textContent,/1 格/);
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 1 件');
});
