'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {latest,read}=require('../tools/read.cjs');

function sandbox(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pickbench-reader-fixture-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
function backup(root,name,mtime) {
  const file=path.join(root,name);
  fs.writeFileSync(file,JSON.stringify({schema:'pickbench/2',count:1,items:[
    {title:'演示商品',itemId:'001',url:'https://example.invalid/demo',selectedOptions:[]}
  ]}));
  fs.utimesSync(file,mtime,mtime);
  return file;
}

test('discovery tolerates missing folders and non-directories and ranks both naming formats by modification time',t=>{
  const root=sandbox(t);
  const second=fs.mkdirSync(path.join(root,'more'),{recursive:true});
  const old=backup(root,'pickbench-20261224090000000.json',500);
  const fresh=backup(second,'tao-compare-20241224110000000 (1).JSON',600);
  backup(root,'pickbench-ocr-20261224120000000.json',800);
  assert.equal(latest([path.join(root,'absent'),old,root,second,root]),fresh);
  assert.equal(read(fresh).count,1);
  assert.equal(latest([old]),undefined);
});

test('a candidate removed while listing does not hide the remaining standard backup',t=>{
  const root=sandbox(t);
  const kept=backup(root,'pickbench-20261224090000000.json',500);
  const removed=backup(root,'pickbench-20261224100000000.json',600);
  const list=fs.readdirSync;
  t.mock.method(fs,'readdirSync',(folder,options)=>{
    const entries=list(folder,options);
    if(folder===root) fs.unlinkSync(removed);
    return entries;
  });
  assert.equal(latest([root]),kept);
});

test('a linked search directory is not listed or used to open an explicit file',t=>{
  const root=sandbox(t);
  const dir=path.join(root,'exports');fs.mkdirSync(dir);
  const file=backup(dir,'pickbench-20261224100000000.json',600);
  const stat=fs.lstatSync;
  t.mock.method(fs,'lstatSync',(name,...args)=>path.resolve(name)===dir?
    {isSymbolicLink:()=>true,isDirectory:()=>false}:stat(name,...args));
  t.mock.method(fs,'readdirSync',()=>assert.fail('linked directory must not be listed'));
  assert.equal(latest([dir]),undefined);
  assert.throws(()=>read(file),/普通/);
});

test('a file replaced by a link after listing cannot become the selected backup',t=>{
  const root=sandbox(t);
  const linked=backup(root,'pickbench-20261224100000000.json',600);
  const kept=backup(root,'pickbench-20261224090000000.json',500);
  const stat=fs.lstatSync;
  t.mock.method(fs,'lstatSync',(name,...args)=>name===linked?
    {isSymbolicLink:()=>true,isFile:()=>false}:stat(name,...args));
  assert.equal(latest([root]),kept);
  assert.throws(()=>read(linked),/普通/);
});
