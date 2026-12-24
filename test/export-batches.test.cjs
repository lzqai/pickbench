'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {harness}=require('./harness.cjs');
const {samples}=require('./export-samples.cjs');

// Golden UTF-8 outputs from the unmodified 4fe8117d script, Node 22.13, TZ=UTC.
const golden={
  small:['ee18f036861f9c3fc623793fcfe4906a800a169653c178e13f4d67c70a483cf5','59ef88e77733f6f5929183bd47a49540b728c0e15f552139619dd1a8e3f9d4a6'],
  mixed:['28e866696fce0d396bf7fa843cd5f3ad78572bc865e5efddd7195a704adfcb2f','776b4ba53c240baad5e92e024ee6fb5221e5aa61b906c1e39d6247955ba897d7'],
  sparse:['f0db77f505efcbf2f350549a66d0ffbe3c01ef80ba0d9475a8742a18b79eb92c','2f21fb9d7af4358328a56dd0b37ef0d8b30671569f236c39acf9ebcdcc562ac4'],
  ocr:['6db2fbfe9a69e5f5f0285e1534445a6047c7bf17fa0e8d39d620fd57699d791e','f26cca7d9794699680d43fe09b61a82ea1ade6355c7c0ae9b4ec1eee5860a597'],
  long:['40768944679fb22b54d88913b2c24236d87337750c11e3cc67db238776c2d01f','c12bd9f8f2766e03399170f298735663235facd0ec140ca071df5d07febc964c'],
  edge:['a838bb7d95c02bf926c10d1420bcb0ca93d06041da51b132c60891ef386b6b10','6542722f4e29952fbcec2334dd4e3af5ddd3345746d4972099da6b8e5c51452d'],
  wide:['bc16d219eefcc25fec845b18541f03a881df7515972d4fea8b1d08f4ef35d613','d7bfeb611971093ef50710ba6ba55c456f7abd992b01ff5985ba05835946d72f']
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
  };
  return {...f,files,flush,load,queue,clicks:()=>clicks};
}

test('all 14 downloaded blobs match pre-change UTF-8 bytes, including 990,000 blanks',async t=>{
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
