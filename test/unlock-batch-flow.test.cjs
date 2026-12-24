'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

// Switching favorites and releasing a correction share one save operation.
// Capture the intermediate storage, never terminate a real browser.
const markers=storage=>[...storage.keys()].filter(k=>k.startsWith('pb2:pending:'));
function edit(t) {
  const f=harness();
  t.after(f.finish);
  const common={
    itemId:'61127',url:'https://detail.tmall.com/item.htm?id=61127',
    capturedAt:'2026-01-01T00:00:00Z',group:'样例冬装',title:'虚构上衣',price:89,
    priceLabel:'单件券后价',priceSource:'手工校正',manual:['price','title'],
    attributes:{面料克重:'240 g/m²'},manualAttrs:['面料克重','袖型'],note:'虚构试穿记录'
  };
  f.api.writeChanges([
    {...common,selectedOptions:['蓝'],decision:'首选'},
    {...common,selectedOptions:['灰'],decision:'保留'}
  ]);
  f.click('list');
  f.click('amend',1);
  const price=f.get('#unlock input[data-lock="manual"][data-index="0"]');
  assert.ok(price,'price group is a separate choice');
  price.click();
  assert.ok(price.checked);
  f.get('#decision').value='首选';
  f.get('#decision').dispatchEvent(new f.w.Event('change',{bubbles:true}));
  return {f,price,original:f.api.readAll()};
}

test('a favorite switch and a selective release survive backup and recapture without leaking a batch marker',t=>{
  const {f,original}=edit(t);
  const set=f.w.GM_setValue, cuts=[];
  f.w.GM_setValue=(key,value)=>{
    set(key,value);
    if (key.startsWith('pb2:product:')) cuts.push(structuredClone(f.storage));
  };
  f.click('save');
  assert.equal(cuts.length,2);
  assert.equal(markers(f.storage).length,0);
  const [old,next]=f.api.readAll();
  assert.deepEqual([old.decision,next.decision],['保留','首选']);
  assert.deepEqual([...old.manual],['price','title']);
  assert.deepEqual([...next.manual],['title']);
  assert.deepEqual([...next.manualAttrs],['面料克重','袖型']);
  assert.equal(next.price,89);
  assert.equal(next.priceSource,'手工校正');
  assert.equal(f.api.identity(next),f.api.identity(original[1]));

  for (const [i,storage] of cuts.entries()) {
    const [key]=markers(storage);
    assert.equal(markers(storage).length,1);
    const initial=structuredClone(storage);
    const restarted=harness({storage});
    t.after(restarted.finish);
    restarted.click('list');
    const {api}=restarted, rows=api.readAll();
    const {batches,unknown}=api.uiState.pendingWrites;
    assert.equal(unknown,0);
    assert.deepEqual(Array.from(batches,b=>[b.key,b.kind,b.count]),[[key,'favorite',2]]);
    assert.deepEqual([...rows[1].manual],i===0?['price','title']:['title']);
    assert.equal(rows.filter(p=>p.decision==='首选').length,i);
    const json=api.exportJSON(rows);
    assert.equal(JSON.parse(json).count,2);
    for (const output of [json,api.toAI(rows),api.exportCSV(rows),api.report(rows)])
      assert.ok(!output.includes(key));
    assert.deepEqual(storage,initial,'reopening must not replay or reverse the interrupted write');
  }

  const [,restored]=f.api.parseBackup(JSON.parse(f.api.exportJSON([old,next])));
  const page=f.api.normalize({...restored,manual:[],manualAttrs:[],title:'新页面标题',
    price:79,priceLabel:'页面价',priceSource:'页面',attributes:{面料克重:'220 g/m²',袖型:'插肩袖'}});
  const updated=f.api.refreshed(restored,page);
  assert.deepEqual([updated.price,updated.priceLabel,updated.priceSource],[79,'页面价','页面']);
  assert.deepEqual({...updated.attributes},{面料克重:'240 g/m²'});
  assert.equal(updated.title,'虚构上衣');
  assert.equal(updated.decision,'首选');
});

test('a peer changing the same record after the marker blocks both changes without discarding the draft',t=>{
  const {f,price,original}=edit(t);
  const peer=harness({storage:f.storage});
  t.after(peer.finish);
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(key,value)=>{
    set(key,value);
    if (key.startsWith('pb2:pending:')) peer.api.writeChanges([{...original[1],note:'另一页的备注'}]);
  };
  f.click('save');
  const [old,next]=f.api.readAll();
  assert.deepEqual(old,original[0]);
  assert.deepEqual({...next},{...original[1],note:'另一页的备注'});
  assert.equal(markers(f.storage).length,0);
  assert.ok(price.isConnected && price.checked);
  assert.equal(f.get('#decision').value,'首选');
  assert.match(f.get('#message').textContent,/更新|变化/);
});

test('failed second write keeps the original locks and favorite, and retry honors the same draft',t=>{
  const {f,original,price}=edit(t);
  const set=f.w.GM_setValue, target=f.api.identity(original[1]);
  f.w.GM_setValue=(key,value)=>{
    if (key===target && value.decision==='首选') throw Error('simulated failure');
    set(key,value);
  };
  f.click('save');
  assert.deepEqual(f.api.readAll(),original);
  assert.equal(markers(f.storage).length,0);
  assert.ok(price.isConnected && price.checked);
  assert.equal(f.get('#decision').value,'首选');
  f.w.GM_setValue=set;
  f.click('save');
  const [old,next]=f.api.readAll();
  assert.deepEqual([old.decision,next.decision],['保留','首选']);
  assert.deepEqual([...next.manual],['title']);
  assert.deepEqual([...next.manualAttrs],['面料克重','袖型']);
  assert.equal(markers(f.storage).length,0);
});
