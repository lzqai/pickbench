'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {harness}=require('./harness.cjs');
const {samples}=require('./export-samples.cjs');

// CSV from the original 4fe8117d script. HTML uses numbered tables. Node 22.13, TZ=UTC.
const golden={
  small:['ee18f036861f9c3fc623793fcfe4906a800a169653c178e13f4d67c70a483cf5','aad7b1f270a2fe098ecd75b7622dad1463e70c05e96361147f11cac83b317d6d'],
  mixed:['28e866696fce0d396bf7fa843cd5f3ad78572bc865e5efddd7195a704adfcb2f','bb874491e347ade7b15d397d0b924c28db72617d3e272e378d9b7cf3272082fe'],
  sparse:['f0db77f505efcbf2f350549a66d0ffbe3c01ef80ba0d9475a8742a18b79eb92c','b21ef31e612d095ac86f79bcd0e80a4f1edcd41a7df54146a32beecd9b92e952'],
  ocr:['6db2fbfe9a69e5f5f0285e1534445a6047c7bf17fa0e8d39d620fd57699d791e','9eb82605cb7fd26a8737b9822fcca70c6600380a53adf24830132a6cc0295137'],
  long:['40768944679fb22b54d88913b2c24236d87337750c11e3cc67db238776c2d01f','39ffb0e373d2cca645549716219cecd43ac714d0a7519e96953952f22f064254'],
  edge:['a838bb7d95c02bf926c10d1420bcb0ca93d06041da51b132c60891ef386b6b10','f72453fcbf36d5de0b06180363e9d6ff38d3bdcda1ffac3f562559263522259d'],
  wide:['bc16d219eefcc25fec845b18541f03a881df7515972d4fea8b1d08f4ef35d613','73dc9c0a440eb06ee5ea109d73617231a4cfe4fbf75571e3be2a3f619d5b83c2']
};
function setup(t,initial=samples('small')) {
  const f=harness(), {w,api}=f;
  t.after(f.finish);
  const D=w.Date;
  w.Date=class extends D { constructor(...args){super(...(args.length?args:['2026-01-02T03:04:05Z']));} };
  w.Blob=Blob;
  const files=[],queue=new Map();
  let seq=0, clicks=0;
  w.URL.createObjectURL=blob=>{files.push(blob);return 'blob:test';};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=()=>clicks++;
  // Advance export turns only. Do not expire the undo notification.
  w.setTimeout=(fn,ms,...args)=>{seq++;if(ms===0)queue.set(seq,()=>fn(...args));return seq;};
  w.clearTimeout=id=>queue.delete(id);
  const flush=()=>{
    let count=0;
    while(queue.size){
      assert.ok(++count<5000);
      const [id,fn]=queue.entries().next().value;
      queue.delete(id);fn();
    }
  };
  api.writeChanges(initial);
  f.click('list');
  // Feed the download controller directly, never render the million-cell table.
  const load=name=>{
    const items=samples(name);
    api.uiState.items=api.parseBackup({schema:'tao-compare/1',count:items.length,items});
    // The final save checks the original rows against GM even when the signal didn't change.
    for(const k of f.storage.keys()) if(k.startsWith('pb2:product:')) f.storage.delete(k);
    for(const p of api.uiState.items) f.storage.set(api.identity(p),structuredClone(p));
  };
  return {...f,files,flush,load,queue,clicks:()=>clicks};
}

test('all 14 downloads match CSV and numbered HTML fixtures, including 990,000 gaps',async t=>{
  const tz=process.env.TZ;process.env.TZ='UTC';
  t.after(()=>{if(tz==null) delete process.env.TZ;else process.env.TZ=tz;});
  const f=setup(t);
  for(const [name,hashes] of Object.entries(golden)){
    f.load(name);
    for(const [i,format] of ['csv','html'].entries()){
      const before=f.clicks();
      f.click(format);f.flush();
      const manual=!['small','edge'].includes(name) && !(name==='ocr' && format==='csv');
      assert.equal(!f.get('#export-job').hidden,manual,name+' '+format);
      if(manual){
        assert.equal(f.clicks(),before);
        f.click('save-export');
      }
      assert.equal(f.clicks(),before+1);
      const blob=f.files.pop();
      assert.equal(blob.type,'text/'+format+';charset=utf-8');
      assert.equal(createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex'),hashes[i],name+' '+format);
    }
  }
});

test('cancel stops queued work, late callbacks cannot resurrect it, and stale save is rejected',t=>{
  const f=setup(t);
  f.load('mixed'); f.click('csv');
  assert.ok(f.get('progress'));
  const late=[...f.queue.values()][0];
  f.click('html');assert.equal(f.queue.size,1);
  f.click('cancel-export');f.click('html');
  late(); f.flush();
  assert.equal(f.get('[data-do=save-export]').textContent,'保存 HTML');
  f.storage.set('pb2:changed','other-tab');
  f.click('save-export');
  assert.equal(f.files.length,0);
  assert.ok(f.get('#export-job').hidden);
  assert.match(f.get('#message').textContent,/已作废/);
});

test('errors discard partial output, retry works, close and edit cancel active jobs',t=>{
  const f=setup(t);
  f.load('mixed');
  f.w.Blob=class {constructor(){throw Error('模拟打包失败');}};
  f.click('html'); f.flush();
  assert.equal(f.files.length,0);
  assert.ok(f.get('#export-job').hidden);
  f.w.Blob=Blob;
  f.click('html');f.flush();f.click('save-export');
  assert.equal(f.files.length,1);
  f.click('csv');f.click('amend');f.flush();f.click('back');
  assert.ok(f.get('#export-job').hidden);
  f.load('mixed');f.click('csv');f.flush();f.click('close');f.click('list');
  assert.ok(f.get('#export-job').hidden);
  assert.equal(f.files.length,1);
});

test('a product change before the signal invalidates a ready file even after the list was refreshed',t=>{
  const f=setup(t,samples('ocr').slice(0,5));
  f.click('html');f.flush();
  assert.ok(f.get('[data-do=save-export]'));
  const p=f.api.readAll()[0];
  f.storage.set(f.api.identity(p),{...p,note:'另一页未发通知'});
  f.get('[data-mode=todo]').click();
  f.click('save-export');
  assert.equal(f.files.length,0);
  assert.ok(f.get('#export-job').hidden);
  assert.match(f.get('#message').textContent,/已作废/);
});

test('small exports and JSON backups verify the requested scope even without a signal',t=>{
  const rows=samples('small');
  rows[2].group='另一组';
  const f=setup(t,rows);
  f.get('#groups').value='样例';
  f.get('#groups').dispatchEvent(new f.w.Event('change',{bubbles:true}));
  const [first,,outside]=f.api.readAll();
  f.storage.delete(f.api.identity(outside));
  f.click('json');f.click('csv');
  assert.equal(f.files.length,2);
  f.click('all-json');
  assert.equal(f.files.length,2);
  f.storage.set(f.api.identity(first),{...first,note:'未通知'});
  for(const action of ['csv','html','json']){
    f.click(action);f.flush();
    assert.match(f.get('#message').textContent,/已作废/);
    assert.equal(f.files.length,2);
  }
});

test('a local removal, undo or opening import invalidates the generated file',t=>{
  const f=setup(t,samples('ocr').slice(0,5));
  for (const action of ['remove','undo','import']) {
    f.click('html');f.flush();
    assert.ok(!f.get('#export-job').hidden);
    f.click(action);
    assert.ok(f.get('#export-job').hidden,action);
    assert.equal(f.files.length,0);
  }
});
