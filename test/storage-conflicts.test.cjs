'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function setup(t) {
  const storage=new Map();
  const f=harness({storage,html:'<h1>演示上衣</h1><div class="priceText">¥65</div>'});
  const other=harness({storage});
  t.after(()=>{f.finish();other.finish()});
  const item=f.api.normalize(f.api.capture());
  f.api.writeChanges([item]);
  // Make the second tab write precisely between the action's read and writeChanges' read.
  f.interleave=change=>{
    const list=f.w.GM_listValues;
    let count=0;
    f.w.GM_listValues=()=>{
      if (++count===2) {
        f.w.GM_listValues=list;
        change(other.api);
      }
      return list();
    };
  };
  return {f,other,item};
}

for (const action of ['save','add','remove','undo']) {
  test(action+': a second tab updating the same variant before commit cannot lose its corrections',t=>{
    const {f,item}=setup(t);
    if (action!=='add') f.click('list');
    if (action==='save') {
      f.click('amend');f.get('#note').value='未提交的编辑';
    }
    if (action==='undo') f.click('remove');
    f.interleave(api=>api.writeChanges([{...item,note:'另一页刚校正',manual:['price'],price:42}]));
    f.click(action);
    const rows=f.api.readAll();
    assert.equal(rows.length,1);
    assert.equal(rows[0].note,'另一页刚校正');
    assert.equal(rows[0].price,42);
    if (action==='save') assert.equal(f.get('#note').value,'未提交的编辑');
    assert.match(f.get('#message').textContent,/变化|更新|重新/);
  });
}

test('undo does not create a second favorite if the group has a new one',t=>{
  const {f,other,item}=setup(t);
  const old={...item,group:'冬装',decision:'首选',note:'原备注'};
  f.api.writeChanges([old]);f.click('list');f.click('remove');
  const fresh={...old,capturedOptions:['XL'],selectedOptions:['XL'],note:'新首选'};
  other.api.writeChanges([fresh]);
  f.click('undo');
  const rows=f.api.readAll();
  assert.equal(rows.length,2);
  assert.deepEqual(Array.from(rows.filter(p=>p.decision==='首选'),p=>p.note),['新首选']);
  assert.equal(rows.find(p=>p.note==='原备注').decision,'保留');
});

test('a failed batch restores its own writes but never overwrites a newer correction',t=>{
  const {f,other,item}=setup(t);
  const second={...item,capturedOptions:['XL'],selectedOptions:['XL']};
  const third={...item,capturedOptions:['M'],selectedOptions:['M']};
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(key,value)=>{
    if(key===f.api.identity(third)){
      other.api.writeChanges([{...item,note:'其他标签已更新'}]);
      throw Error('quota');
    }
    set(key,value);
  };
  assert.throws(()=>f.api.writeChanges([{...item,note:'批量修改'},second,third]),/恢复|写入失败/);
  const rows=f.api.readAll();
  assert.equal(rows.length,1);
  assert.equal(rows[0].note,'其他标签已更新');
});

test('a change to a later target stops a batch and rolls back the earlier edit',t=>{
  const {f,other,item}=setup(t);
  const second={...item,capturedOptions:['XL'],selectedOptions:['XL']};
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(key,value)=>{
    set(key,value);
    if (key===f.api.identity(item) && value.note==='本次改动')
      other.api.writeChanges([{...second,note:'新加入的 XL'}]);
  };
  assert.throws(()=>f.api.writeChanges([{...item,note:'本次改动'},second]),/变化/);
  const rows=f.api.readAll();
  assert.equal(rows[0].note,item.note);
  assert.equal(rows[1].note,'新加入的 XL');
});

test('a storage error thrown after a write also restores that key',t=>{
  const {f,item}=setup(t);
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(key,value)=>{
    set(key,value);
    if (value.note==='写入后报错') throw Error('late failure');
  };
  assert.throws(()=>f.api.writeChanges([{...item,note:'写入后报错'}]),/写入失败/);
  assert.equal(f.api.readAll()[0].note,item.note);
});
