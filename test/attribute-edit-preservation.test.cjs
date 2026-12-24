'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function open(t,attributes) {
  const f=harness();
  t.after(f.finish);
  f.api.writeChanges([{url:'https://detail.tmall.com/item.htm?id=48321',itemId:'48321',title:'样例',
    capturedAt:'2026-12-24T01:02:03Z',attributes,manualAttrs:['已移除']}]);
  f.click('list');f.click('amend');
  return f;
}

for (const [name,value] of [['型号','A  01'],['含量：外层','95%'],['说明','第一行\r\n材质：有机棉'],
  ['说明','第一行\r\n第二行'],['空项','']]) {
  test('editing a sibling preserves the original attribute '+JSON.stringify([name,value]),t=>{
    const f=open(t,{尺寸:'30 cm',[name]:value,颜色:'蓝'});
    const box=f.get('#attrs');
    box.value=box.value.replace('30 cm','35 cm');
    f.click('save');
    const [p]=f.api.readAll();
    assert.deepEqual({...p.attributes},{尺寸:'35 cm',[name]:value,颜色:'蓝'});
    assert.deepEqual([...p.manualAttrs],['已移除','尺寸']);
  });
}

test('preserving existing blocks still validates edits, removals and duplicate names',t=>{
  const f=open(t,{型号:'A  01',材质:'棉',颜色:'蓝'});
  const box=f.get('#attrs');
  for (const suffix of ['型号：重复','新项：','__proto__:bad']) {
    box.value='型号：A  01\n'+suffix;
    f.click('save');
    assert.equal(f.get('#attrs'),box);
    assert.deepEqual([...f.api.readAll()[0].manualAttrs],['已移除']);
  }
  box.value='颜色：灰\n型号：A  01\n长度: 20 cm';
  f.click('save');
  const [p]=f.api.readAll();
  assert.deepEqual({...p.attributes},{颜色:'灰',型号:'A  01',长度:'20 cm'});
  assert.deepEqual([...p.manualAttrs].sort(),['已移除','颜色','长度','材质'].sort());
});
