'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {jobs,localImage}=require('../tools/ocr.cjs');

const urlA='https://img.test.alicdn.com/dup-a.jpg';
const urlB='https://img.test.alicdn.com/dup-b.png';
const urlC='https://img.test.alicdn.com/dup-c.webp';
const badUrl='file:///ignored.png';
const MAX_FILE=12*1024*1024;

function tempRoot(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pickbench-ocr-local-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function put(root,item,name,content) {
  const dir=path.join(root,String(item));
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,name);
  fs.writeFileSync(file,content);
  return file;
}

test('jobs default call keeps existing shape; alternates option records duplicates with original numbers',()=>{
  const data={items:[
    {detailImageUrls:[badUrl,urlA,urlB,urlA]},
    {detailImageUrls:[urlC,urlA]}
  ]};
  const plain=jobs(data);
  assert.deepEqual(plain,[
    {url:urlA,item:1,number:2},
    {url:urlB,item:1,number:3},
    {url:urlC,item:2,number:1}
  ]);
  for(const entry of plain) assert.deepEqual(Object.keys(entry),['url','item','number']);

  const offline=jobs(data,{alternates:true});
  assert.deepEqual(offline,[
    {url:urlA,item:1,number:2,alternates:[{item:1,number:4},{item:2,number:2}]},
    {url:urlB,item:1,number:3},
    {url:urlC,item:2,number:1}
  ]);
});

test('missing first copy falls back to later duplicate in same item or another item with original numbers',t=>{
  const root=tempRoot(t);
  const data={items:[
    {detailImageUrls:[badUrl,urlA,urlB,urlA]},
    {detailImageUrls:[urlC,urlA]}
  ]};
  const [jobA]=jobs(data,{alternates:true});

  // Same item: 1/002 missing, 1/004 exists, 2/002 also exists -> reads 1/004 first (original order)
  put(root,1,'004.jpg',Buffer.from('same-item-alt'));
  put(root,2,'002.png',Buffer.from('second-item-alt'));
  assert.deepEqual(localImage(root,jobA),Buffer.from('same-item-alt'));

  // Remove 1/004 -> falls back to 2/002
  fs.unlinkSync(path.join(root,'1','004.jpg'));
  assert.deepEqual(localImage(root,jobA),Buffer.from('second-item-alt'));
});

test('first copy exists takes priority over alternates',t=>{
  const root=tempRoot(t);
  const [jobA]=jobs({items:[
    {detailImageUrls:[urlA,urlA]},
    {detailImageUrls:[urlA]}
  ]},{alternates:true});

  put(root,1,'001.png',Buffer.from('first-copy'));
  put(root,1,'002.png',Buffer.from('second-copy'));
  put(root,2,'001.png',Buffer.from('third-copy'));
  assert.deepEqual(localImage(root,jobA),Buffer.from('first-copy'));
});

test('different URLs never fall back across each other',t=>{
  const root=tempRoot(t);
  const [jobA,jobB]=jobs({items:[
    {detailImageUrls:[urlA]},
    {detailImageUrls:[urlB]}
  ]},{alternates:true});

  put(root,2,'001.png',Buffer.from('only-b'));
  assert.equal(localImage(root,jobA),null);
  assert.deepEqual(localImage(root,jobB),Buffer.from('only-b'));
});

test('multiple directories skip missing subdir and missing image in original order',t=>{
  const root=tempRoot(t);
  const [jobA]=jobs({items:[
    {detailImageUrls:[badUrl,urlA]},
    {detailImageUrls:[urlB,urlC,urlA]},
    {detailImageUrls:[badUrl,badUrl,badUrl,urlA]}
  ]},{alternates:true});

  // dir 1 missing completely; dir 2 exists without 003.*; dir 3 has 004.avif
  put(root,2,'001.png',Buffer.from('other-url-in-dir-2'));
  put(root,3,'004.avif',Buffer.from('found-in-dir-3'));
  assert.deepEqual(localImage(root,jobA),Buffer.from('found-in-dir-3'));
});

test('all candidate locations missing returns null',t=>{
  const root=tempRoot(t);
  const [jobA]=jobs({items:[
    {detailImageUrls:[urlA,urlA]},
    {detailImageUrls:[urlA]}
  ]},{alternates:true});

  // dir 1 exists but empty, dir 2 does not exist
  fs.mkdirSync(path.join(root,'1'));
  assert.equal(localImage(root,jobA),null);
});

test('invalid types, oversized files and bad locations reject without falling back',t=>{
  const [jobA]=jobs({items:[
    {detailImageUrls:[urlA]},
    {detailImageUrls:[urlA]}
  ]},{alternates:true});

  // 1. Subdirectory is a regular file (illegal dir type)
  {
    const root=tempRoot(t);
    fs.writeFileSync(path.join(root,'1'),Buffer.from('not-a-dir'));
    put(root,2,'001.png',Buffer.from('valid-alt'));
    assert.throws(()=>localImage(root,jobA),/不是本地目录/);
  }

  // 2. Image path is a directory (illegal file type)
  {
    const root=tempRoot(t);
    fs.mkdirSync(path.join(root,'1','001.png'),{recursive:true});
    put(root,1,'001.jpg',Buffer.from('same-loc-other-ext'));
    put(root,2,'001.png',Buffer.from('valid-alt'));
    assert.throws(()=>localImage(root,jobA),/图片不支持或超过 12 MB/);
  }

  // 3. Oversized image (> 12 MB) does not fall back to another ext or alternate location
  {
    const root=tempRoot(t);
    fs.mkdirSync(path.join(root,'1'));
    const big=path.join(root,'1','001.png');
    const fd=fs.openSync(big,'w');
    try { fs.writeSync(fd,Buffer.from([0x61]),0,1,MAX_FILE); }
    finally { fs.closeSync(fd); }
    put(root,1,'001.jpg',Buffer.from('same-loc-other-ext'));
    put(root,2,'001.png',Buffer.from('valid-alt'));
    assert.throws(()=>localImage(root,jobA),/图片不支持或超过 12 MB/);
  }

  // 4. Invalid root or invalid location coordinates
  {
    const root=tempRoot(t);
    const badRoot=path.join(root,'file-root');
    fs.writeFileSync(badRoot,Buffer.from('x'));
    assert.throws(()=>localImage(badRoot,jobA),/不是本地目录/);

    put(root,2,'001.png',Buffer.from('valid-alt'));
    assert.throws(()=>localImage(root,{item:'../2',number:1,alternates:[{item:2,number:1}]}),/无效的图片位置/);
    assert.throws(()=>localImage(root,{item:1,number:1,alternates:'bad'}),/无效的图片位置/);
  }
});

test('symlinks and non-ENOENT lstat errors reject without falling back (simulated lstat)',t=>{
  const root=tempRoot(t);
  fs.mkdirSync(path.join(root,'1'));
  put(root,1,'001.jpg',Buffer.from('same-loc-other-ext'));
  put(root,2,'001.png',Buffer.from('valid-alt'));
  const [jobA]=jobs({items:[
    {detailImageUrls:[urlA]},
    {detailImageUrls:[urlA]}
  ]},{alternates:true});

  const dir1=path.join(root,'1');
  const file1=path.join(dir1,'001.png');
  const realLstat=fs.lstatSync.bind(fs);
  const fakeSymlink={isSymbolicLink:()=>true,isDirectory:()=>false,isFile:()=>false,size:8};

  // Symlink root
  {
    const m=t.mock.method(fs,'lstatSync',(p,...rest)=>path.resolve(p)===root?fakeSymlink:realLstat(p,...rest));
    try { assert.throws(()=>localImage(root,jobA),/不是本地目录/); }
    finally { m.mock.restore(); }
  }

  // Symlink subdirectory
  {
    const m=t.mock.method(fs,'lstatSync',(p,...rest)=>path.resolve(p)===dir1?fakeSymlink:realLstat(p,...rest));
    try { assert.throws(()=>localImage(root,jobA),/不是本地目录/); }
    finally { m.mock.restore(); }
  }

  // Symlink image (including dangling symlink: lstat succeeds with isSymbolicLink=true)
  {
    const m=t.mock.method(fs,'lstatSync',(p,...rest)=>path.resolve(p)===file1?fakeSymlink:realLstat(p,...rest));
    try { assert.throws(()=>localImage(root,jobA),/图片不支持或超过 12 MB/); }
    finally { m.mock.restore(); }
  }

  // Non-ENOENT lstat error (EACCES) on dir or file must not fall back
  {
    const denied=Object.assign(Error('permission denied'),{code:'EACCES'});
    const m=t.mock.method(fs,'lstatSync',(p,...rest)=>{
      if(path.resolve(p)===file1) throw denied;
      return realLstat(p,...rest);
    });
    try { assert.throws(()=>localImage(root,jobA),{code:'EACCES'}); }
    finally { m.mock.restore(); }
  }
});

test('real filesystem symlink/junction rejects without falling back when OS permits creation',t=>{
  const root=tempRoot(t);
  const target=path.join(root,'2');
  put(root,2,'001.png',Buffer.from('valid-alt'));
  const [jobA]=jobs({items:[
    {detailImageUrls:[urlA]},
    {detailImageUrls:[urlA]}
  ]},{alternates:true});

  const linkDir=path.join(root,'1');
  const linkType=process.platform==='win32'?'junction':'dir';
  try {
    fs.symlinkSync(target,linkDir,linkType);
  } catch(e) {
    if(e.code==='EPERM' || e.code==='EACCES') {
      t.skip('sandbox/OS denied symlink creation ('+e.code+')');
      return;
    }
    throw e;
  }
  assert.throws(()=>localImage(root,jobA),/不是本地目录/);
});
