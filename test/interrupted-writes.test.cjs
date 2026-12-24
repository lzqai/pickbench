'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const prefix='pb2:pending:', v1=prefix+'v1:', signal='pb2:changed';
const product='pb2:product:';
const row=i=>({itemId:String(i),url:'https://item.taobao.com/item.htm?id='+i,
  title:'虚构商品'+i,group:'例组',note:'旧备注',selectedOptions:['自填款式'],
  capturedAt:'2026-01-01T00:00:00Z'});
const entries=storage=>[...storage].filter(([k])=>k.startsWith(prefix));
const marker=(kind='batch')=>({v:1,kind,count:2,started:1700000000000});
const key=i=>v1+i.toString(16).padStart(32,'0');
function open(t,storage=new Map()){
  const f=harness({storage});
  t.after(f.finish);
  return f;
}
function record(f){
  const steps=[];
  for(const name of ['GM_setValue','GM_deleteValue']){
    const real=f.w[name];
    f.w[name]=(k,...args)=>{
      real(k,...args);
      steps.push({key:k,storage:structuredClone(f.storage)});
    };
  }
  return steps;
}

test('a marker survives every cut from preparation through notification, without replay on reopen',t=>{
  const f=open(t);
  f.api.writeChanges([row(1)]);
  const before=f.api.readAll(), oldSignal=f.storage.get(signal);
  const steps=record(f);
  f.api.writeChanges([{...row(1),note:'新备注'},row(2),row(3)],[],before);
  const id=steps[0].key;
  assert.match(id,/^pb2:pending:v1:[0-9a-f]{32}$/);
  const [a,b,c]=f.api.readAll().map(f.api.identity);
  assert.deepEqual(steps.map(s=>s.key),[id,a,b,c,signal,id]);
  const data=steps[0].storage.get(id);
  assert.deepEqual(data,{v:1,kind:'batch',count:3,started:data.started});
  assert.ok(Number.isSafeInteger(data.started) && data.started>0);
  // Only the prefix of completed GM calls reaches each new instance. No throw/catch.
  for(const [i,{storage}] of steps.entries()){
    const snapshot=structuredClone(storage);
    const g=open(t,storage);
    const writes=record(g);
    for(let repeat=0;repeat<2;repeat++){
      g.click('list');
      const pending=g.api.uiState.pendingWrites;
      assert.equal(pending.batches.length,i===5?0:1);
      assert.equal(pending.unknown,0);
      if(i!==5) assert.equal(pending.batches[0].key,id);
      const rows=g.api.readAll();
      assert.equal(rows.length,[1,1,2,3,3,3][i]);
      assert.equal(rows[0].note,i===0?'旧备注':'新备注');
      assert.equal(storage.get(signal)===oldSignal,i<4);
      g.click('close');
    }
    assert.deepEqual(writes,[]);
    assert.deepEqual(storage,snapshot);
  }
});

test('identity deduplication, stale previews, invalid data and limits precede the marker',t=>{
  const f=open(t);
  const steps=record(f);
  f.api.writeChanges([row(1),{...row(1),note:'一次'}]);
  assert.equal(steps.length,2);
  assert.equal(steps[1].key,signal);
  assert.equal(f.api.readAll()[0].note,'一次');
  steps.length=0;
  assert.equal(f.api.writeChanges([row(2),row(3)],[],[]),false);
  assert.throws(()=>f.api.writeChanges([row(2),{...row(3),price:-1}]));
  assert.throws(()=>f.api.writeChanges(Array.from({length:101},(_,i)=>row(i+1))),/100/);
  f.w.Blob=class {size=32*1024*1024+1};
  assert.throws(()=>f.api.writeChanges([row(2),row(3)]),/32 MB/);
  assert.deepEqual(steps,[]);
});

test('a dropped, rejected, unreadable or altered marker stops the batch before any product write',t=>{
  for(const fault of ['drop','throw','read','alter','late']){
    const f=open(t);
    const set=f.w.GM_setValue, get=f.w.GM_getValue;
    f.w.GM_setValue=(k,v)=>{
      assert.ok(k.startsWith(v1));
      if(fault==='throw') throw Error('quota');
      if(fault==='drop') return;
      set(k,fault==='alter'?{...v,count:7}:v);
      if(fault==='late') throw Error('after set');
    };
    f.w.GM_getValue=(k,d)=>{
      if(fault==='read' && f.storage.has(k)) throw Error('read');
      return get(k,d);
    };
    assert.throws(()=>f.api.writeChanges([row(1),row(2)]),/写入失败/);
    assert.equal(f.api.readAll().length,0);
    assert.equal(f.storage.has(signal),false);
    if(fault==='alter') assert.equal(entries(f.storage)[0][1].count,7);
    if(fault==='late') assert.equal(entries(f.storage).length,0);
  }
});

test('a peer changing an unrelated product while the marker is created invalidates the whole plan',t=>{
  const f=open(t),other=open(t,f.storage);
  f.api.writeChanges([row(1)]);
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(k,v)=>{
    set(k,v);
    if(k.startsWith(v1)) other.api.writeChanges([{...row(1),note:'另一页'}]);
  };
  assert.equal(f.api.writeChanges([row(2),row(3)],[],f.api.readAll()),false);
  assert.deepEqual(Array.from(f.api.readAll(),p=>p.note),['另一页']);
  assert.equal(entries(f.storage).length,0);
});

test('an existing marker with the same random identifier is never overwritten or cleared',t=>{
  const f=open(t);
  f.storage.set(key(0),marker('favorite'));
  f.w.crypto.getRandomValues=bytes=>bytes.fill(0);
  const writes=record(f);
  assert.throws(()=>f.api.writeChanges([row(1),row(2)]),/写入失败/);
  assert.deepEqual(writes,[]);
  assert.deepEqual(entries(f.storage),[[key(0),marker('favorite')]]);
});

test('two overlapping writers never clear one another, even on the same millisecond',t=>{
  const f=open(t),g=open(t,f.storage);
  f.w.Date.now=g.w.Date.now=()=>1700000000000;
  let joint;
  const set=f.w.GM_setValue, peer=g.w.GM_setValue;
  g.w.GM_setValue=(k,v)=>{
    peer(k,v);
    if(k.startsWith(v1)) joint=entries(f.storage);
  };
  f.w.GM_setValue=(k,v)=>{
    set(k,v);
    if(k.startsWith(v1)){
      g.api.writeChanges([row(3),row(4)]);
      assert.deepEqual(entries(f.storage).map(([id])=>id),[k]);
    }
  };
  assert.equal(f.api.writeChanges([row(1),row(2)],[],[]),false);
  assert.equal(joint.length,2);
  assert.equal(entries(f.storage).length,0);
  assert.deepEqual(Array.from(f.api.readAll(),p=>p.itemId),['3','4']);
});

test('rollback keeps the marker until its final verified write, including a mixed delete and save',t=>{
  const f=open(t);
  f.api.writeChanges([row(1)]);
  const [a]=f.api.readAll(), id=f.api.identity(a);
  const steps=record(f), set=f.w.GM_setValue;
  f.w.GM_setValue=(k,v)=>{
    if(k===signal) throw Error('quota');
    set(k,v);
  };
  assert.throws(()=>f.api.writeChanges([row(2)],[id]),/写入失败/);
  assert.equal(steps.length,6);
  for(const {storage} of steps.slice(0,-1)) assert.equal(entries(storage).length,1);
  assert.equal(steps[3].storage.has(id),false);
  assert.equal(steps[4].storage.get(id).note,'旧备注');
  assert.deepEqual(Array.from(f.api.readAll()),[a]);
  assert.equal(entries(f.storage).length,0);
});

test('failed rollback leaves a marker and a newer peer correction survives subsequent opens and writes',t=>{
  const f=open(t),other=open(t,f.storage);
  f.api.writeChanges([row(1)]);
  const set=f.w.GM_setValue;
  f.w.GM_setValue=(k,v)=>{
    if(k.startsWith(product) && v.itemId==='3'){
      other.api.writeChanges([{...row(1),note:'另一页的新备注'}]);
      throw Error('quota');
    }
    set(k,v);
  };
  assert.throws(()=>f.api.writeChanges([{...row(1),note:'覆盖'},row(2),row(3)]),/恢复未完成/);
  const left=entries(f.storage);
  assert.equal(left.length,1);
  other.api.writeChanges([row(4),row(5)]);
  other.click('list');
  assert.equal(other.api.uiState.pendingWrites.batches.length,1);
  assert.deepEqual(entries(f.storage),left);
  assert.deepEqual(Array.from(other.api.readAll(),p=>p.note),['另一页的新备注','旧备注','旧备注']);
});

test('a silent failure to undo a partial insert leaves evidence, even after a successful retry',t=>{
  const f=open(t), set=f.w.GM_setValue, del=f.w.GM_deleteValue;
  f.w.GM_setValue=(k,v)=>{
    if(k.startsWith(product) && v.itemId==='2') throw Error('quota');
    set(k,v);
  };
  f.w.GM_deleteValue=k=>{if(!k.startsWith(product)) del(k)};
  assert.throws(()=>f.api.writeChanges([row(1),row(2)]),/恢复未完成/);
  const left=entries(f.storage);
  assert.equal(left.length,1);
  assert.deepEqual(Array.from(f.api.readAll(),p=>p.itemId),['1']);
  f.w.GM_setValue=set;
  f.w.GM_deleteValue=del;
  f.api.writeChanges([row(2),row(3)]);
  assert.deepEqual(entries(f.storage),left);
  assert.equal(f.api.readAll().length,3);
});

test('switching favorites only records the batch kind and how many rows will change',t=>{
  const f=open(t);
  f.api.writeChanges([{...row(1),decision:'首选'},row(2)]);
  f.click('list');f.click('amend',1);
  f.get('#decision').value='首选';
  const steps=record(f);
  f.click('save');
  const [[id,data]]=entries(steps[0].storage);
  assert.equal(data.kind,'favorite');
  assert.equal(data.count,2);
  const cut=open(t,steps[1].storage);
  cut.click('list');
  assert.equal(cut.api.uiState.pendingWrites.batches[0].key,id);
  assert.equal(cut.api.readAll().some(p=>p.decision==='首选'),false);
  assert.equal(f.api.readAll()[1].decision,'首选');
  assert.equal(entries(f.storage).length,0);
});

test('a failed cleanup, mismatched marker or unverified signal cannot undo successful product writes',t=>{
  for(const fault of ['delete','changed','no signal','signal read']){
    const f=open(t), set=f.w.GM_setValue, get=f.w.GM_getValue;
    f.w.GM_setValue=(k,v)=>{
      if(k===signal && fault==='no signal') return;
      set(k,v);
      if(k===signal && fault==='changed') set(entries(f.storage)[0][0],marker('ocr'));
    };
    if(fault==='delete') f.w.GM_deleteValue=()=>{throw Error('cleanup')};
    if(fault==='signal read') f.w.GM_getValue=(k,d)=>{
      if(k===signal) throw Error('read');
      return get(k,d);
    };
    assert.equal(f.api.writeChanges([row(1),row(2)]),true);
    assert.equal(f.api.readAll().length,2);
    assert.equal(entries(f.storage).length,1);
    if(fault==='changed') assert.deepEqual(entries(f.storage)[0][1],marker('ocr'));
  }
});

test('unknown markers are opaque, unreadable ones do not block the list and backups exclude all markers',t=>{
  const f=open(t);
  f.api.writeChanges([row(1)]);
  f.storage.set(key(1),marker('import'));
  f.storage.set(key(2),{...marker(),note:'绝不能复制'});
  f.storage.set(key(3),marker());
  f.storage.set(prefix+'v2:future',{v:2,kind:'future'});
  const get=f.w.GM_getValue;
  f.w.GM_getValue=(k,d)=>{if(k===key(3)) throw Error('read');return get(k,d)};
  const steps=record(f);
  f.click('list');
  const status=f.api.uiState.pendingWrites;
  assert.equal(status.unknown,3);
  assert.equal(status.batches.length,1);
  assert.equal(status.batches[0].kind,'import');
  assert.doesNotMatch(JSON.stringify(status),/绝不能复制|future/);
  assert.equal(f.get('[data-do=list]').textContent.trim(),'清单 1');
  const rows=f.api.readAll();
  for(const data of [f.api.exportJSON(rows),f.api.exportCSV(rows),f.api.report(rows),f.api.toAI(rows)])
    assert.doesNotMatch(data,/pb2:pending|绝不能复制|1700000000000/);
  assert.equal(f.api.parseBackup(JSON.parse(f.api.exportJSON(rows))).length,1);
  assert.deepEqual(steps,[]);
});

test('pending capacity prevents another batch without evicting evidence or preventing single writes',t=>{
  const f=open(t);
  for(let i=0;i<64;i++) f.storage.set(key(i),marker());
  const before=entries(f.storage);
  assert.throws(()=>f.api.writeChanges([row(1),row(2)]),/写入失败/);
  f.api.writeChanges([row(3)]);
  assert.equal(f.api.readAll().length,1);
  f.click('list');
  assert.equal(f.api.uiState.pendingWrites.batches.length,64);
  assert.deepEqual(entries(f.storage),before);
});
