'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const {harness}=require('./harness.cjs');
const demo=require('../examples/demo.json');
const {read,brief}=require('../tools/read.cjs');
const {publicImage,jobs}=require('../tools/ocr.cjs');
const url='https://img.test.alicdn.com/manual-a.jpg';
const second='https://img.test.alicdn.com/manual-b.jpg';
const fixture=()=>structuredClone(demo);

test('v1 backup → preserve image references and all reviewed fields → v2 roundtrip',t=>{
  const f=harness();t.after(f.finish);
  const basic=fixture().items[0];basic.detailImageUrls=[url,second];
  basic.imageReview={scope:'演示材质',notes:'演示笔记',variants:[{main:{棉:95,氨纶:5}}],unknown:['里料'],evidence:[2],sources:[second]};
  delete basic.group;delete basic.decision;delete basic.note;delete basic.manual;
  const rows=f.api.parseBackup({schema:'tao-compare/1',count:1,items:[basic]});
  f.api.writeChanges(rows);
  const [v2]=JSON.parse(f.api.exportJSON(f.api.readAll())).items;
  assert.deepEqual(v2.imageReview,basic.imageReview);assert.deepEqual(v2.evidence,[second]);assert.deepEqual(v2.detailImageUrls,[url,second]);
  assert.equal(v2.price,basic.price);assert.equal(v2.skuId,basic.skuId);assert.ok(v2.check.includes('里料'));
  assert.deepEqual(JSON.parse(JSON.stringify(f.api.parseBackup(JSON.parse(f.api.exportJSON(rows))))),JSON.parse(JSON.stringify(rows)));
});
test('reject a bad/oversized URL, invalid amount, duplicate identity, spoofed host and unsupported schema before writing',t=>{
  const f=harness(); t.after(f.finish);
  const mutate=[
    b=>b.items[1].url='javascript:alert(1)', b=>b.items[0].itemId='42',b=>b.items[0].skuId='123',
    b=>b.items[0].detailImageUrls=['https://alicdn.com.invalid.local/asset.jpg'],
    b=>b.items[0].selectedOptions='X',b=>b.items[0].price=NaN,b=>b.items[0].price=-1,b=>b.items[0].priceRange=[1,2],
    b=>b.items[0].url='x'.repeat(3001),b=>b.items[0].attributes=JSON.parse('{"__proto__":"oops"}'),
    b=>b.items[0].imageReview=JSON.parse('{"nested":{"constructor":"bad"}}'),
    b=>b.items[0].ocr=[{url,text:'unrelated'}],b=>b.count=1,b=>b.schema='other/1',b=>b.items[1]=b.items[0]
  ];
  for(const change of mutate){ const b=fixture();change(b);assert.throws(()=>f.api.parseBackup(b)); }
  assert.equal(f.api.readAll().length,0);assert.equal({}.oops,undefined);
});
test('CSV neutralizes formulas and report is inert including malicious strings and quotes', t=>{
  const f=harness();t.after(f.finish);
  const b=fixture();const item=b.items[0];
  item.shop='示例';item.note='=HYPERLINK("about:blank","恶意")';item.title='<img src="bad" onerror="oops">';item.group='"><iframe srcdoc=x>';
  item.attributes={'</th><script>oops</script>':'  +SUM(99)'};
  const rows=f.api.parseBackup(b);
  const csv=f.api.exportCSV(rows);
  assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes("'+SUM"));assert.ok(csv.startsWith('\ufeff'));
  const doc=new JSDOM(f.api.report(rows)); t.after(()=>doc.window.close());
  const d=doc.window.document;
  assert.equal(d.querySelectorAll('script,iframe,img,object,base').length,0);
  assert.ok(d.querySelector('meta[http-equiv]').content.includes("default-src 'none'"));
  assert.ok(d.querySelector('table').textContent.includes(item.title));
  for(const el of d.links){
    const url=el.getAttribute('href');
    if(url.startsWith('#')) assert.ok(d.getElementById(url.slice(1)));
    else assert.ok(el.rel.includes('noreferrer') && el.hostname && el.protocol==='https:');
  }
  f.api.writeChanges(rows);f.click('list');assert.equal(f.shadow.querySelectorAll('script,iframe,img,object,base').length,0);
  assert.equal(f.get('thead strong').textContent,item.title);
});
test('storage failure rolls back a partially saved batch, with no unrelated keys touched', t=>{
  const f=harness();t.after(f.finish);
  f.storage.set('other','preserve');const rows=f.api.parseBackup(demo);f.api.writeChanges([rows[0]]);
  const orig=f.w.GM_setValue;let count=0;
  f.w.GM_setValue=(key,value)=>{if(key.startsWith('pb2:product:') && ++count===2)throw Error('quota');orig(key,value);};
  assert.throws(()=>f.api.writeChanges(rows.slice(1)),/写入失败/);
  assert.equal(count,2);
  assert.equal(f.storage.get('other'),'preserve');assert.equal(f.api.readAll().length,1);
});
test('manual correction survives recapture; original image order, annotations and price provenance remain',t=>{
  const f=harness();t.after(f.finish);
  const p=f.api.parseBackup(demo)[0];p.note='留着';p.price=83;p.priceSource='手工校正';p.manual=['price','selectedOptions'];p.selectedOptions=['更新后的备注规格'];
  p.manualAttrs=['材质','领型'];delete p.attributes.领型;p.detailImageUrls=[url];p.evidence=[url];
  const fresh=f.api.parseBackup(demo)[0];fresh.price=80;fresh.attributes.材质='错误';fresh.detailImageUrls=[second,url];
  const v=f.api.refreshed(p,fresh);assert.equal(v.price,83);assert.equal(v.priceSource,'手工校正');
  assert.equal(v.note,p.note);assert.equal(v.selectedOptions[0],p.selectedOptions[0]);assert.equal(v.attributes.材质,p.attributes.材质);
  assert.equal(v.attributes.领型,undefined);assert.equal(v.detailImageUrls.join(','),[url,second].join(','));
  assert.equal(f.api.identity(p),f.api.identity(fresh));
});
test('same URL with changed options is kept separate, even if the visible SKU is stale',t=>{
  const f=harness();t.after(f.finish);const a=f.api.parseBackup(demo)[0];
  const b=f.api.normalize({...a,selectedOptions:['黑','XL'],capturedOptions:['黑','XL']});
  assert.notEqual(f.api.identity(a),f.api.identity(b));f.api.writeChanges([a,b]);assert.equal(f.api.readAll().length,2);
});
test('strict image filtering, deduplication and no background reads',t=>{
  const f=harness({html:'<h1>演示商品</h1><div class="priceText">¥9</div><div id="description"><img data-src="'+url+'?tracking=1"><img src="'+url+'"><img src="https://bad.invalid/asset.jpg"><div class="comment"><img src="'+second+'"></div></div>'});
  t.after(f.finish);const p=f.api.normalize(f.api.capture());assert.equal(p.detailImageUrls.join(''),url);
  assert.equal(f.api.imageURL('data:image/png;base64,AA','tao'),'');
  assert.equal(f.api.imageURL('https://example.org@img.alicdn.com/p.jpg','tao'),'');
  assert.equal(f.api.imageURL('https://a.alicdn.com/a.svg','tao'),'');
  f.api.writeChanges([p]);f.click('list');assert.equal(f.shadow.querySelectorAll('img').length,0);
});
test('OCR updates only exact image matches. Unverified text stays out of AI clipboard and parameters',t=>{
  const f=harness();t.after(f.finish);const a=f.api.parseBackup(demo)[0];a.detailImageUrls=[url];
  const first=f.api.ocrImport({images:[{url,text:'未经核对 167%'},{url:second,text:'另一个商品'}]},[a]);
  assert.equal(first.hits,1);assert.equal(first.items[0].ocr.length,1);assert.equal(a.ocr.length,0);
  assert.equal(first.items[0].attributes.材质,a.attributes.材质);assert.equal(first.items[0].evidence.length,0);
  assert.doesNotMatch(f.api.toAI(first.items),/167%|另一个商品|alicdn/);
  assert.throws(()=>f.api.ocrImport({images:[{url:second,text:'无关'}]},[a]));
});
test('offline reader accepts the demo and OCR input cannot point to arbitrary hosts',()=>{
  const b=read(path.join(__dirname,'../examples/demo.json'));assert.equal(brief(b).count,3);
  assert.ok(publicImage(url));
  for (const s of [url+'?tag=abc',url+'#x',url.replace('https','http'),url.replace('img.test','user@img.test'),
    'https://127.0.0.1/img.jpg','https://alicdn.com.example.test/x.jpg','file:///private.jpg','https://img.test.alicdn.com:9999/a.jpg']) assert.equal(publicImage(s),false);
  assert.equal(jobs({items:[{detailImageUrls:[url,url,'file:///x.png']},{detailImageUrls:[url,second]}]}).length,2);
});
test('counts one product with missing information, even if its other fields are complete',t=>{
  const f=harness(); t.after(f.finish);f.api.writeChanges(f.api.parseBackup(demo)); f.click('list');
  assert.equal(f.get('[data-mode="todo"]').textContent,'待核实 1 件');
  f.click('mode',1);assert.doesNotMatch(f.get('tbody').textContent,/领型/);
  assert.match(f.get('tbody').textContent,/面料克重/);
});
test('metadata and package version agree',()=>{
  const ver=require('../package.json').version;
  assert.equal(fs.readFileSync(path.resolve(__dirname,'../pickbench.user.js'),'utf8').match(/@version\s+(\S+)/)[1],ver);
});
