'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const clone=v=>JSON.parse(JSON.stringify(v));
const makeItem=(id,sku,extra={})=>({
  url:`https://detail.tmall.com/item.htm?id=${id}&skuId=${sku}`,
  itemId:String(id),
  skuId:String(sku),
  title:`synthetic-${id}`,
  capturedAt:'2026-12-24T01:00:00Z',
  ...extra
});

test('exact repro record imports cleanly in v1/v2 and renders matrix/CSV/report without null.toFixed error',t=>{
  const f=harness();t.after(f.finish);
  const p={
    url:'https://detail.tmall.com/item.htm?id=10002&skuId=90007',
    itemId:'10002',
    skuId:'90007',
    title:'synthetic',
    capturedAt:'2026-12-24T01:00:00Z',
    lastSeen:{price:null,currency:'CNY',at:'2026-12-20T01:00:00Z'}
  };
  for (const schema of ['tao-compare/1','pickbench/2']) {
    const rows=f.api.parseBackup({schema,count:1,items:[structuredClone(p)]});
    assert.equal(rows.length,1);
    assert.equal(Object.hasOwn(rows[0],'lastSeen'),false);
    assert.equal(f.api.matrix(rows).some(r=>r.name==='上次记录'),false);
    assert.ok(f.api.exportCSV(rows).includes('synthetic'));
    assert.ok(f.api.report(rows).includes('synthetic'));
  }
});

test('v1/v2 backup with null or missing lastSeen.price drops only lastSeen and preserves product and manual fields',t=>{
  const f=harness();t.after(f.finish);
  const base={
    url:'https://detail.tmall.com/item.htm?id=10002&skuId=90007',
    itemId:'10002',
    skuId:'90007',
    title:'synthetic',
    capturedAt:'2026-12-24T01:00:00Z',
    price:88.5,
    currency:'CNY',
    priceSource:'手工校正',
    priceLabel:'手填价',
    selectedOptions:['黑色','L'],
    attributes:{材质:'棉'},
    manual:['price','selectedOptions'],
    manualAttrs:['材质'],
    note:'手工备注',
    group:'测试组',
    decision:'首选'
  };

  for (const schema of ['tao-compare/1','pickbench/2']) {
    for (const lastSeen of [
      {price:null,currency:'CNY',at:'2026-12-20T01:00:00Z'},
      {currency:'CNY',at:'2026-12-20T01:00:00Z'}
    ]) {
      const p={...structuredClone(base),lastSeen};
      const rows=f.api.parseBackup({schema,count:1,items:[p]});
      assert.equal(rows.length,1);
      const [row]=rows;
      assert.equal(Object.hasOwn(row,'lastSeen'),false);
      assert.equal(row.title,'synthetic');
      assert.equal(row.price,88.5);
      assert.equal(row.priceSource,'手工校正');
      assert.deepEqual(clone(row.manual),['price','selectedOptions']);
      assert.deepEqual(clone(row.manualAttrs),['材质']);
      assert.equal(row.note,'手工备注');
      assert.equal(row.group,'测试组');
      assert.equal(row.decision,'首选');
      assert.equal(row.attributes.材质,'棉');

      const mat=f.api.matrix(rows);
      assert.equal(mat.some(r=>r.name==='上次记录'),false);
      const csv=f.api.exportCSV(rows);
      assert.ok(csv.includes('synthetic'));
      assert.ok(!csv.includes('上次记录'));
      const html=f.api.report(rows);
      assert.ok(html.includes('synthetic'));
      assert.ok(!html.includes('上次记录'));

      const exported=JSON.parse(f.api.exportJSON(rows));
      assert.equal(Object.hasOwn(exported.items[0],'lastSeen'),false);
      const reimported=f.api.parseBackup(exported);
      assert.deepEqual(clone(reimported),clone(rows));
    }
  }
});

test('mixed multi-product v1/v2 list preserves valid and zero lastSeen while dropping null/missing lastSeen through export and re-import',t=>{
  const f=harness();t.after(f.finish);
  const items=[
    makeItem(10002,90007,{
      title:'null-history',
      price:120,
      note:'保留手工备注',
      manual:['price'],
      manualAttrs:['克重'],
      attributes:{克重:'260g'},
      lastSeen:{price:null,currency:'CNY',at:'2026-12-20T01:00:00Z'}
    }),
    makeItem(10003,90008,{
      title:'missing-history',
      price:99,
      lastSeen:{currency:'CNY',at:'2026-12-19T01:00:00Z'}
    }),
    makeItem(10004,90009,{
      title:'zero-history',
      price:50,
      lastSeen:{price:0,currency:'CNY',at:'2026-12-18T01:00:00Z'}
    }),
    makeItem(10005,90010,{
      title:'positive-history',
      price:180,
      lastSeen:{price:199.5,currency:'CNY',at:'2026-12-17T01:00:00Z'}
    })
  ];

  for (const schema of ['tao-compare/1','pickbench/2']) {
    const rows=f.api.parseBackup({schema,count:items.length,items:structuredClone(items)});
    assert.equal(rows.length,4);
    assert.equal(rows[0].lastSeen,undefined);
    assert.equal(rows[0].note,'保留手工备注');
    assert.deepEqual(clone(rows[0].manual),['price']);
    assert.deepEqual(clone(rows[0].manualAttrs),['克重']);
    assert.equal(rows[0].attributes.克重,'260g');
    assert.equal(rows[1].lastSeen,undefined);
    assert.deepEqual(clone(rows[2].lastSeen),{price:0,currency:'CNY',at:'2026-12-18T01:00:00.000Z'});
    assert.deepEqual(clone(rows[3].lastSeen),{price:199.5,currency:'CNY',at:'2026-12-17T01:00:00.000Z'});

    const lastSeenRow=f.api.matrix(rows).find(r=>r.name==='上次记录');
    assert.deepEqual(clone(lastSeenRow.values),['','','¥0.00 · 2026-12-18','¥199.50 · 2026-12-17']);

    const csv=f.api.exportCSV(rows);
    assert.ok(csv.includes('¥0.00 · 2026-12-18'));
    assert.ok(csv.includes('¥199.50 · 2026-12-17'));
    const html=f.api.report(rows);
    assert.ok(html.includes('¥0.00 · 2026-12-18'));
    assert.ok(html.includes('¥199.50 · 2026-12-17'));

    f.api.writeChanges(rows);
    const saved=f.api.readAll();
    const exported=JSON.parse(f.api.exportJSON(saved));
    assert.equal(exported.schema,'pickbench/2');
    assert.equal(exported.count,4);
    const reimported=f.api.parseBackup(exported);
    assert.deepEqual(clone(reimported),clone(saved));
    assert.deepEqual(
      clone(f.api.matrix(reimported).find(r=>r.name==='上次记录').values),
      ['','','¥0.00 · 2026-12-18','¥199.50 · 2026-12-17']
    );
  }
});

test('real historical zero works normally in v1 and v2',t=>{
  const f=harness();t.after(f.finish);
  for (const schema of ['tao-compare/1','pickbench/2']) {
    const p=makeItem(10002,90007,{
      title:'zero-only',
      price:10,
      lastSeen:{price:0,currency:'CNY',at:'2026-12-20T01:00:00Z'}
    });
    const rows=f.api.parseBackup({schema,count:1,items:[p]});
    assert.deepEqual(clone(rows[0].lastSeen),{price:0,currency:'CNY',at:'2026-12-20T01:00:00.000Z'});
    assert.deepEqual(clone(f.api.matrix(rows).find(r=>r.name==='上次记录').values),['¥0.00 · 2026-12-20']);
    assert.ok(f.api.exportCSV(rows).includes('¥0.00 · 2026-12-20'));
    assert.ok(f.api.report(rows).includes('¥0.00 · 2026-12-20'));
    const reimported=f.api.parseBackup(JSON.parse(f.api.exportJSON(rows)));
    assert.equal(reimported[0].lastSeen.price,0);
  }
});

test('negative, non-null invalid lastSeen.price and existing lastSeen validations still throw',t=>{
  const f=harness();t.after(f.finish);
  const invalidLastSeen=[
    {price:-1,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:-0.01,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:Number.NaN,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:Number.POSITIVE_INFINITY,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:1e10+1,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:'0',currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:'',currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:false,currency:'CNY',at:'2026-12-20T01:00:00Z'},
    {price:null,currency:'INVALID',at:'2026-12-20T01:00:00Z'},
    {price:null,currency:'CNY',at:'not-a-date'},
    {currency:'CNY',at:'not-a-date'},
    'not-an-object',
    []
  ];

  for (const schema of ['tao-compare/1','pickbench/2']) {
    for (const lastSeen of invalidLastSeen) {
      const p=makeItem(10002,90007,{lastSeen});
      assert.throws(()=>f.api.parseBackup({schema,count:1,items:[p]}));
    }
  }
  assert.equal(f.api.readAll().length,0);
});
