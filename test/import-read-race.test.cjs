'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function setup(t) {
  const f=harness();
  t.after(f.finish);
  f.click('list');
  return f;
}
function select(f) {
  const read=Promise.withResolvers(), input=f.get('input[type=file]');
  f.click('import');
  Object.defineProperty(input,'files',{configurable:true,value:[{size:100,text:()=>read.promise}]});
  input.dispatchEvent(new f.w.Event('change'));
  return read;
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function backup(id) {
  return JSON.stringify({schema:'pickbench/2',count:1,items:[
    {url:'https://detail.tmall.com/item.htm?id='+id,itemId:id,title:'样例 '+id,capturedAt:'2026-01-01T00:00:00Z'}
  ]});
}

test('selecting a second file supersedes an earlier read even if the first finishes first',async t=>{
  const f=setup(t), first=select(f), second=select(f);
  first.resolve(backup('10001'));await flush();
  assert.equal(f.api.uiState.screen,'list');
  second.resolve(backup('10002'));await flush();
  assert.equal(f.api.uiState.pending.items[0].itemId,'10002');
  assert.equal(f.storage.size,0);
  f.click('commit');
  assert.equal(f.api.readAll()[0].itemId,'10002');
});

test('closing and reopening the list cannot reopen a stale import preview',async t=>{
  const f=setup(t), first=select(f);
  f.click('close');f.click('list');
  first.resolve(backup('10001'));await flush();
  assert.equal(f.api.uiState.screen,'list');
  assert.equal(f.api.uiState.pending,null);
  assert.equal(f.storage.size,0);
});

test('opening the picker again invalidates the old read before another file is chosen',async t=>{
  const f=setup(t), first=select(f);
  f.click('import');
  first.resolve(backup('10001'));await flush();
  assert.equal(f.api.uiState.screen,'list');
  assert.equal(f.api.uiState.pending,null);
});

test('leaving the list for the editor and returning expires the earlier selection',async t=>{
  const f=setup(t), first=select(f);
  f.click('manual');f.click('back');
  first.resolve(backup('10001'));await flush();
  assert.equal(f.api.uiState.screen,'list');
  assert.equal(f.api.uiState.pending,null);
});

test('read failures from a previous choice never overwrite the current preview',async t=>{
  const f=setup(t), first=select(f), second=select(f);
  second.resolve(backup('10002'));await flush();
  first.reject(Error('old file failed'));await flush();
  assert.equal(f.get('#message').textContent,'');
  assert.equal(f.api.uiState.pending.items[0].itemId,'10002');
  f.click('back');
  const third=select(f);
  third.resolve('{invalid');await flush();
  assert.match(f.get('#message').textContent,/无法读取 JSON/);
  assert.equal(f.storage.size,0);
});
