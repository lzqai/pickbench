'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const key=i=>'pb2:pending:v1:'+i.toString(16).padStart(32,'0');
const marker=(i,kind='import')=>({v:1,kind,started:1700000000000+i,count:i+2});
const row=i=>({itemId:String(i),url:'https://item.taobao.com/item.htm?id='+i,
  title:'虚构商品'+i,group:'组'+i,selectedOptions:['蓝'],capturedAt:'2026-01-01T00:00:00Z'});
function setup(t,storage=new Map([[key(1),marker(1)]])){
  const f=harness({storage}), {w,get,click}=f;
  t.after(f.finish);
  let seq=0;
  const timers=new Map(), writes=[];
  w.setTimeout=(fn,ms)=>{seq++;if(ms===2000) timers.set(seq,fn);return seq;};
  w.clearTimeout=id=>timers.delete(id);
  const tick=()=>{
    const tasks=[...timers.values()]; timers.clear();
    for(const fn of tasks) fn();
  };
  for(const name of ['GM_setValue','GM_deleteValue']){
    const real=w[name];
    w[name]=(k,...args)=>{writes.push([name,k]);return real(k,...args)};
  }
  const act=name=>get('[data-do="'+name+'"]');
  const open=()=>{click('list');tick();};
  const inspect=()=>{click('batch-toggle');click('batch-review');};
  const confirm=()=>get('#batch-confirm').click();
  const esc=()=>get('dialog').dispatchEvent(new w.Event('cancel',{cancelable:true}));
  return {...f,timers,writes,tick,act,open,inspect,confirm,esc};
}

test('a live writer completing during the grace period never flashes a warning or takes focus',t=>{
  const f=setup(t);
  f.click('list');
  const focus=f.shadow.activeElement;
  assert.equal(f.timers.size,1);
  assert.ok(f.get('#batches').hidden);
  f.storage.delete(key(1)); f.tick();
  assert.ok(f.get('#batches').hidden);
  assert.equal(f.shadow.activeElement,focus);
  assert.deepEqual(f.writes,[]);
  f.click('close');f.click('list');
  assert.equal(f.timers.size,0);
});

test('a changed marker needs its own grace period and a stale timer cannot paint the next list',t=>{
  const f=setup(t);
  f.click('list');
  const [late]=f.timers.values();
  f.click('close');f.click('list');late();
  assert.ok(f.get('#batches').hidden);
  f.storage.set(key(1),marker(1,'ocr'));f.tick();
  assert.ok(f.get('#batches').hidden);
  f.tick();f.click('batch-toggle');
  assert.match(f.get('#batches').textContent,/OCR/);
  assert.deepEqual(f.writes,[]);
});

test('late checks cannot touch a closed list, AI preview or draft',t=>{
  const f=setup(t);
  f.api.writeChanges([row(1)]);
  for(const action of ['close','ai','amend']){
    f.click('list');
    const [late]=f.timers.values();
    f.click(action);
    if(action==='amend') f.get('#note').value='保留输入';
    const focus=f.shadow.activeElement;
    late();
    assert.equal(f.get('#batches'),null);
    assert.equal(f.shadow.activeElement,focus);
    if(action==='amend') assert.equal(f.get('#note').value,'保留输入');
    if(action!=='close') f.click('close');
  }
});

test('a late timer cannot reset a backup replacement selection',async t=>{
  const f=setup(t);
  f.api.writeChanges([row(1)]);f.click('list');
  const [late]=f.timers.values();
  const input=f.get('input[type=file]');
  const items=[{...row(1),note:'备份'},row(2)];
  Object.defineProperty(input,'files',{value:[{size:1000,text:async()=>JSON.stringify({schema:'pickbench/2',count:2,items})}]});
  input.dispatchEvent(new f.w.Event('change'));
  await new Promise(resolve=>setImmediate(resolve));
  const choice=f.get('input[name="import-0"][value="replace"]');
  choice.click();late();
  assert.ok(choice.isConnected && choice.checked);
  assert.equal(f.get('#batches'),null);
  assert.equal(f.api.readAll().length,1);
});

test('snooze is per tab and per batch, including changed metadata under the same key',t=>{
  const f=setup(t), g=setup(t,f.storage);
  f.open();
  assert.match(f.get('#batches').textContent,/尚未确认完成/);
  f.click('batch-later');
  assert.equal(f.act('batch-toggle').textContent,'待核对 1 批');
  assert.equal(f.shadow.activeElement,f.act('batch-toggle'));
  f.click('close');f.open();
  assert.equal(f.act('batch-later'),null);
  g.open();assert.ok(g.act('batch-later'));
  f.click('close');f.storage.set(key(1),marker(1,'ocr'));f.open();
  assert.ok(f.act('batch-later'));
  f.click('batch-later');f.click('close');
  f.storage.set(key(2),marker(2,'favorite'));f.open();
  assert.ok(f.act('batch-later'));
  f.click('batch-toggle');
  assert.match(f.get('#batches').textContent,/更换首选/);
  assert.match(f.get('#batches').textContent,/OCR/);
  assert.equal(f.act('batch-backup'),null);
  assert.deepEqual(f.writes,[]);
});

test('each batch requires a fresh checkbox, Escape and Back never clear, and only one key is deleted',t=>{
  const f=setup(t);
  f.api.writeChanges([row(1)]);
  f.storage.set(key(2),marker(2,'favorite'));
  f.writes.length=0;
  const before=structuredClone(f.storage);
  f.open();f.inspect();
  assert.match(f.get('#batch-detail').textContent,/首选/);
  assert.equal(f.act('batch-clear').disabled,true);
  f.click('batch-clear');f.confirm();f.esc();
  assert.equal(f.get('#batch-confirm'),null);
  assert.equal(f.shadow.activeElement,f.act('batch-review'));
  f.click('batch-review',1);f.confirm();f.click('batch-back');
  f.click('batch-review');assert.equal(f.get('#batch-confirm').checked,false);
  f.confirm();f.click('batch-review',1);
  assert.equal(f.act('batch-clear').disabled,true);
  assert.deepEqual(f.writes,[]);
  f.confirm();f.click('batch-clear');
  assert.deepEqual(f.writes,[['GM_deleteValue',key(1)]]);
  before.delete(key(1));assert.deepEqual(f.storage,before);
  assert.equal(f.api.uiState.pendingWrites.batches.length,1);
  assert.equal(f.get('#batch-confirm'),null);
  f.esc();assert.equal(f.act('batch-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(f.shadow.activeElement,f.act('batch-toggle'));
  assert.equal(f.clip(),undefined);
});

test('two tabs clearing the same batch are idempotent',t=>{
  const f=setup(t), g=setup(t,f.storage);
  for(const h of [f,g]) { h.open();h.inspect();h.confirm(); }
  f.click('batch-clear');g.click('batch-clear');
  assert.equal(f.get('#batches').hidden,true);
  assert.equal(g.get('#batches').hidden,true);
  assert.match(g.get('#batch-status').textContent,/已不存在/);
  assert.deepEqual(g.writes,[]);
  assert.equal(f.storage.size,0);
});

test('replaced, malformed and unreadable records are never cleared using an old confirmation',t=>{
  for(const replacement of [marker(1,'ocr'),{...marker(1),extra:'私密'}, {...marker(1),v:2},'error']){
    const f=setup(t);f.open();f.inspect();f.confirm();
    if(replacement==='error') f.w.GM_getValue=()=>{throw Error('私密')};
    else f.storage.set(key(1),replacement);
    f.click('batch-clear');
    assert.deepEqual(f.writes,[]);
    assert.ok(f.storage.has(key(1)));
    assert.doesNotMatch(f.get('#card').textContent,/私密|pb2:pending/);
    assert.match(f.get('#batch-status').textContent,/变化|重新检查/);
    assert.ok(!f.act('batch-clear') || f.act('batch-clear').disabled);
  }
});

test('a local write in progress blocks even a previously confirmed clear',t=>{
  const f=setup(t);
  f.open();f.inspect();f.confirm();
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(k,v)=>{
    if(k.startsWith('pb2:product:')) f.click('batch-clear');
    set(k,v);
  };
  f.api.writeChanges([row(1),row(2)]);
  assert.ok(f.storage.has(key(1)));
  assert.match(f.get('#batch-status').textContent,/正在保存/);
});

test('a silent or throwing delete keeps a retry path with fresh consent',t=>{
  for(const silent of [true,false]){
    const f=setup(t);f.open();f.inspect();f.confirm();
    const del=f.w.GM_deleteValue;
    f.w.GM_deleteValue=()=>{if(!silent) throw Error('private')};
    f.click('batch-clear');
    assert.ok(f.storage.has(key(1)));
    assert.match(f.get('#batch-status').textContent,/未能确认/);
    assert.doesNotMatch(f.get('#card').textContent,/private/);
    f.w.GM_deleteValue=del;
    f.click('batch-review');f.confirm();f.click('batch-clear');
    assert.equal(f.storage.size,0);
  }
});

test('unknown records have no clear action and a manual recheck removes vanished warnings',t=>{
  const f=setup(t,new Map([['pb2:pending:v2:opaque',{note:'不展示'}],[key(2),null]]));
  f.open();f.click('batch-toggle');
  assert.equal(f.api.uiState.pendingWrites.unknown,2);
  assert.match(f.get('#batches').textContent,/无法识别/);
  assert.doesNotMatch(f.get('#card').textContent,/opaque|不展示/);
  assert.equal(f.act('batch-review'),null);
  f.storage.clear();f.click('batch-refresh');
  assert.ok(f.get('#batches').hidden);
  assert.deepEqual(f.writes,[]);
});

test('backup reads fresh rows across groups without changing selection, list scroll, undo or markers',async t=>{
  const f=setup(t);
  f.api.writeChanges([row(1),row(2),row(3)]);
  f.open();
  f.get('#groups').value='组1';
  f.get('#groups').dispatchEvent(new f.w.Event('change',{bubbles:true}));
  f.tick();
  const table=f.get('.scroll');table.scrollLeft=17;
  const p=f.api.readAll()[2];
  f.storage.set(f.api.identity(p),{...p,note:'另一页尚未发通知'});
  const before=structuredClone(f.storage);
  f.w.Blob=Blob;
  let saved;
  f.w.URL.createObjectURL=b=>{saved=b;return 'blob:test'};
  f.w.HTMLAnchorElement.prototype.click=()=>{};
  f.click('batch-toggle');f.click('batch-backup');
  const data=JSON.parse(await saved.text());
  assert.equal(data.count,3);
  assert.equal(data.items[2].note,'另一页尚未发通知');
  assert.doesNotMatch(JSON.stringify(data),/pb2:pending|1700000000001/);
  assert.equal(f.get('.scroll'),table);
  assert.equal(table.scrollLeft,17);
  assert.equal(f.get('#groups').value,'组1');
  assert.deepEqual(structuredClone(f.storage),before);
  f.click('remove');f.tick();f.click('batch-toggle');
  f.w.URL.createObjectURL=()=>{throw Error('failure')};
  f.click('batch-backup');
  assert.match(f.get('#batch-status').textContent,/失败/);
  assert.ok(f.storage.has(key(1)));
  f.click('batch-review');f.confirm();f.click('batch-clear');
  assert.ok(f.act('undo'));
  f.click('undo');
  assert.equal(f.api.readAll().length,3);
});

test('capacity warning can be resolved by reviewing just one batch',t=>{
  const f=setup(t,new Map(Array.from({length:64},(_,i)=>[key(i),marker(i)])));
  f.open();
  assert.match(f.get('#batches').textContent,/上限/);
  f.inspect();f.confirm();f.click('batch-clear');
  assert.equal(f.storage.size,63);
  assert.doesNotMatch(f.get('#batches').textContent,/上限/);
  assert.equal(f.api.writeChanges([row(1),row(2)]),true);
  assert.equal(f.api.readAll().length,2);
});
