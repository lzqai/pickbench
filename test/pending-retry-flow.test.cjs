'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const prefix='pb2:pending:v1:';
const markerKey=i=>prefix+i.toString(16).padStart(32,'0');
const image='https://img.test.alicdn.com/sample-611.jpg';
const markers=f=>[...f.storage].filter(([k])=>k.startsWith(prefix));
const row=id=>({
  itemId:String(id),url:'https://detail.tmall.com/item.htm?id='+id,selectedOptions:['蓝'],
  title:'虚构样衣 '+id,price:89,group:'试穿',capturedAt:'2026-01-01T00:00:00Z',
  manual:['price','title'],attributes:{克重:'240 g/m²'},manualAttrs:['克重'],detailImageUrls:[image]
});

function full(t) {
  const f=harness();
  t.after(f.finish);
  f.api.writeChanges([{...row(61101),decision:'首选'},row(61102)]);
  for(let i=0;i<64;i++) f.storage.set(markerKey(i),
    {v:1,kind:'import',count:2,started:1700000000000+i});
  f.click('list');
  return f;
}

// Free capacity via the actual UI in a second tab. Only a marker may be deleted.
function reviewOne(t,f) {
  const peer=harness({storage:f.storage});
  t.after(peer.finish);
  const timers=[],writes=[];
  peer.w.setTimeout=(fn,ms)=>{if(ms===2000) timers.push(fn);return timers.length;};
  const del=peer.w.GM_deleteValue;
  peer.w.GM_setValue=k=>writes.push(['set',k]);
  peer.w.GM_deleteValue=k=>{writes.push(['delete',k]);del(k);};
  const before=structuredClone(f.storage);
  peer.click('list');
  for(const tick of timers.slice()) tick();
  peer.click('batch-toggle');
  peer.click('batch-review');
  assert.ok(peer.get('[data-do=batch-clear]').disabled);
  peer.get('#batch-confirm').click();
  assert.deepEqual(writes,[]);
  peer.click('batch-clear');
  assert.equal(markers(f).length,63);
  const removed=[...before.keys()].find(k=>!f.storage.has(k));
  assert.equal(removed,markerKey(63),'the first row is the most recent batch');
  assert.deepEqual(writes,[['delete',removed]]);
  before.delete(removed);
  assert.deepEqual(f.storage,before);
  assert.equal(peer.clip(),undefined);
  return markers(f);
}

test('after another tab clears one marker, retry the same favorite change and price release',t=>{
  const f=full(t), before=structuredClone(f.storage);
  f.click('amend',1);
  const release=f.get('#unlock input[data-lock="manual"][data-index="0"]');
  release.click();
  const decision=f.get('#decision');
  decision.value='首选';
  decision.dispatchEvent(new f.w.Event('change',{bubbles:true}));
  f.click('save');
  assert.deepEqual(f.storage,before);
  assert.match(f.get('#message').textContent,/上限/);
  const remaining=reviewOne(t,f);
  assert.ok(release.isConnected && release.checked);
  assert.equal(decision.value,'首选');
  f.click('save');
  const [old,next]=f.api.readAll();
  assert.deepEqual([old.decision,next.decision],['保留','首选']);
  assert.deepEqual([...next.manual],['title']);
  assert.deepEqual([...next.manualAttrs],['克重']);
  assert.equal(next.price,89);
  assert.deepEqual(markers(f),remaining);
});

async function preview(f,data) {
  const input=f.get('input[type=file]');
  Object.defineProperty(input,'files',{value:[{size:4096,text:async()=>JSON.stringify(data)}]});
  input.dispatchEvent(new f.w.Event('change'));
  await new Promise(resolve=>setImmediate(resolve));
}

test('pending OCR preview can retry after cleanup without releasing manual edits',async t=>{
  const f=full(t), before=structuredClone(f.storage);
  await preview(f,{schema:'pickbench-ocr/1',images:[{url:image,text:'虚构样衣识别文字'}]});
  f.click('commit');
  assert.deepEqual(f.storage,before);
  assert.match(f.get('#message').textContent,/上限/);
  const remaining=reviewOne(t,f);
  f.click('commit');
  assert.equal(f.api.uiState.screen,'list');
  const rows=f.api.readAll();
  assert.equal(rows.length,2);
  for (const p of rows) {
    assert.equal(p.ocr[0].text,'虚构样衣识别文字');
    assert.deepEqual([...p.manual],['price','title']);
    assert.deepEqual([...p.manualAttrs],['克重']);
  }
  assert.deepEqual(markers(f),remaining);
});

for(const changed of [false,true]) test('import retry after marker cleanup '+(changed?
  'cannot overwrite a newer note':'retains replacement choices'),async t=>{
  const f=full(t), before=structuredClone(f.storage);
  const items=[{...row(61102),price:77},row(61103)];
  await preview(f,{schema:'pickbench/2',count:items.length,items});
  const choice=f.get('input[name="import-0"][value="replace"]');
  choice.click();
  f.click('commit');
  assert.deepEqual(f.storage,before);
  assert.match(f.get('#message').textContent,/上限/);
  const remaining=reviewOne(t,f);
  assert.ok(choice.isConnected && choice.checked);
  if(changed) {
    const second=f.api.readAll()[1];
    // Simulate a concurrent product write without a change notification.
    f.storage.get(f.api.identity(second)).note='其他页面刚保存';
  }
  f.click('commit');
  const rows=f.api.readAll();
  assert.equal(rows.length,changed?2:3);
  assert.equal(rows[1].price,changed?89:77);
  if(changed) {
    assert.equal(rows[1].note,'其他页面刚保存');
    assert.ok(f.get('[data-do=repreview]'));
  } else assert.equal(f.api.uiState.screen,'list');
  assert.deepEqual(markers(f),remaining);
});
