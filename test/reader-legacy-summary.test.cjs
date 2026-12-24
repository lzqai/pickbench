'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {brief}=require('../tools/read.cjs');
const a='https://img.test.alicdn.com/a.jpg',b='https://img.test.alicdn.com/b.jpg';
const row={title:'演示商品',selectedOptions:[],notes:'保留这条旧备注',
  detailImageUrls:[a,a,b],imageReview:{evidence:[2,2,1,3,0,'1',1.2]}};

test('reader summary recovers valid legacy evidence numbers and notes without mutating raw records',()=>{
  const data={schema:'tao-compare/1',count:1,items:[row]};
  const original=structuredClone(data);
  const [p]=brief(data).items;
  assert.equal(p.note,row.notes);
  assert.deepEqual(p.checkedImages,[2,1]);
  assert.deepEqual(data,original);
});

test('explicit empty note and evidence win over legacy values, and URL references use distinct image order',()=>{
  const items=[{...row,note:'',evidence:[]},{...row,evidence:[b,b,a]}, {...row,notes:{unexpected:'ignore'},evidence:null}];
  const [cleared,urls,invalid]=brief({schema:'pickbench/2',count:items.length,items}).items;
  assert.equal(cleared.note,'');
  assert.deepEqual(cleared.checkedImages,[]);
  assert.deepEqual(urls.checkedImages,[2,1]);
  assert.equal(invalid.note,undefined);
});
