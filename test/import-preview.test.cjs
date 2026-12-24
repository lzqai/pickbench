'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const item=(id,options=['墨绿','L'],extra={})=>({
  url:'https://detail.tmall.com/item.htm?id='+id,itemId:String(id),title:'演示商品 '+id,
  selectedOptions:options,price:89,capturedAt:'2026-12-24T01:00:00Z',...extra
});
const backup=(items,schema='pickbench/2')=>({schema,count:items.length,items});
const snapshot=f=>JSON.stringify([...f.storage]);
function setup(t,local){
  const f=harness();t.after(f.finish);
  if(local.length)f.api.writeChanges(local);
  f.click('list');
  f.upload=async data=>{
    const input=f.get('input[type=file]');
    Object.defineProperty(input,'files',{configurable:true,value:[{size:4096,text:async()=>'\ufeff'+JSON.stringify(data)}]});
    input.dispatchEvent(new f.w.Event('change'));
    await new Promise(resolve=>setImmediate(resolve));
  };
  f.choose=(i,action='replace')=>f.get('input[name="import-'+i+'"][value="'+action+'"]').click();
  f.summary=()=>f.get('#import-counts').textContent.replace(/\s+/g,'');
  return f;
}

test('one replacement updates live counts and only the chosen row, independent of sort and expansion',async t=>{
  const shirt=item(1,['自填规格'],{capturedOptions:['墨绿','L'],manual:['price','selectedOptions'],note:'领口偏紧'});
  const cup=item(2,['雾蓝'],{note:'杯盖手洗'}),scarf=item(3,['白'],{price:59});
  const f=setup(t,[shirt,cup,scarf]),before=snapshot(f);
  await f.upload(backup([item(3,['白'],{price:49}),item(1,['L','墨绿'],{price:109}),item(2,['雾蓝']),item(1,['墨绿','XL']),item(4)]));
  assert.match(f.summary(),/新增2件.*跳过3件.*替换0件/);
  assert.match(f.get('[data-import="1"]').textContent,/手动价/);
  assert.match(f.get('[data-import="1"]').textContent,/89\.00.*109\.00/s);
  assert.match(f.get('[data-import="2"]').textContent,/清除备注/);
  assert.match(f.get('[data-import="3"]').textContent,/同款不同规格/);
  assert.equal(f.get('#replace'),null);
  f.choose(1);f.choose(2);assert.match(f.summary(),/跳过1件.*替换2件.*覆盖2件/);
  f.choose(1,'keep');f.choose(2,'keep');f.choose(0);
  assert.match(f.summary(),/跳过2件.*替换1件/);
  assert.equal(snapshot(f),before);
  f.click('commit');
  const rows=f.api.readAll();
  assert.equal(rows.length,5);
  assert.equal(rows[0].price,89);assert.equal(rows[0].note,'领口偏紧');assert.ok(rows[0].manual.includes('price'));
  assert.equal(rows[1].note,'杯盖手洗');assert.equal(rows[2].price,49);
  assert.equal(rows[3].selectedOptions[1],'XL');
  assert.equal(f.api.uiState.pending,null);
});

test('unknown identity match is skip-only even when displayed options are hand-edited, including commit guard',async t=>{
  const old=item(1,['自填'],{capturedOptions:[],manual:['selectedOptions'],note:'本机'});
  const f=setup(t,[old,item(2,[])]),before=snapshot(f);
  await f.upload(backup([item(1,[]),item(2,[])]));
  assert.match(f.summary(),/新增0件.*跳过2件.*替换0件/);
  assert.match(f.get('[data-import="0"]').textContent,/只能跳过/);
  assert.equal(f.get('input[type=radio]'),null);
  f.api.uiState.pending.replace.add(0);
  f.click('commit');assert.equal(snapshot(f),before);
  await f.upload(backup([item(1,[]),item(3,[])]));
  assert.match(f.summary(),/新增1件.*跳过1件/);
  assert.match(f.get('[data-import="1"]').textContent,/规格.*核实/);
  f.click('commit');assert.equal(f.api.readAll().length,3);
  assert.equal(f.api.readAll()[0].note,'本机');
});

test('legacy option fallback and SKU alone allow replacement, manual price flag loss is shown at equal amounts',async t=>{
  const sku={url:'https://detail.tmall.com/item.htm?id=2&skuId=44',skuId:'44'};
  const f=setup(t,[item(1,undefined,{manual:['price']}),item(2,[],sku)]);
  await f.upload(backup([item(1,['L','墨绿']),item(2,[],{...sku,price:44})],'tao-compare/1'));
  assert.match(f.get('[data-import="0"]').textContent,/手动价/);
  f.choose(0);f.choose(1);f.click('commit');
  const rows=f.api.readAll();
  assert.equal(rows[0].manual.length,0);assert.equal(rows[1].price,44);
});

test('cancel, close and Escape discard choices, stale preview must be rebuilt and reconfirmed',async t=>{
  const f=setup(t,[item(1)]),data=backup([item(1,undefined,{price:55}),item(2)]);
  const initial=snapshot(f);
  for(const action of ['back','close','cancel']){
    await f.upload(data);f.choose(0);
    if(action==='cancel')f.get('dialog').dispatchEvent(new f.w.Event('cancel',{cancelable:true}));
    else f.click(action);
    assert.equal(f.api.uiState.pending,null);assert.equal(snapshot(f),initial);
    if(action!=='back')f.click('list');
  }
  await f.upload(data);f.choose(0);
  f.api.writeChanges([item(1,undefined,{note:'另一页的新备注'}),item(2,undefined,{price:33})]);
  const changed=snapshot(f);
  f.click('commit');assert.equal(snapshot(f),changed);
  assert.equal(f.get('[data-do=commit]'),null);
  f.click('repreview');assert.match(f.summary(),/新增0件.*跳过2件.*替换0件/);
  assert.match(f.get('[data-import="0"]').textContent,/另一页的新备注/);
  f.click('commit');assert.equal(snapshot(f),changed);
});

test('other protected fields and untrusted text appear safely, no image loads or markup from the file',async t=>{
  const image='https://img.test.alicdn.com/p.jpg';
  const p=item(1,undefined,{manual:['shop','title'],manualAttrs:['克重'],attributes:{克重:'260'},shop:'原店',
    group:'冬装',decision:'首选',evidence:[image],detailImageUrls:[image],imageReview:{notes:'看过'}});
  const f=setup(t,[p]);f.api.uiState.pics=true;
  await f.upload(backup([item(1,undefined,{title:'<img src=x>',note:'</td><script>bad()</script>',thumb:image})]));
  const row=f.get('[data-import="0"]');
  for(const s of ['克重','原店','冬装','首选','图片核对','<img src=x>','<script>'])assert.ok(row.textContent.includes(s),s);
  assert.equal(row.querySelector('img,script,a'),null);
  f.choose(0);f.click('commit');
  assert.equal(f.api.readAll()[0].manualAttrs.length,0);
});

test('failed writes keep preview retryable, group choice adjustment never mutates the backup',async t=>{
  const pick={decision:'首选',group:'演示'};
  const f=setup(t,[item(1,[],pick)]);
  await f.upload(backup([item(2,[],pick)]));
  const real=f.w.GM_setValue;
  f.w.GM_setValue=()=>{throw Error('disk full')};f.click('commit');f.w.GM_setValue=real;
  assert.equal(f.api.uiState.pending.items[0].decision,'首选');
  assert.match(f.get('#message').textContent,/写入失败/);
  f.click('commit');assert.equal(f.api.readAll()[1].decision,'保留');
});

test('legacy backup and OCR batches mark only changed rows and marker failure keeps the preview retryable',async t=>{
  const f=setup(t,[item(1)]);
  const url='https://img.test.alicdn.com/synthetic.jpg';
  const rows=[item(1),item(2,[],{detailImageUrls:[url]}),item(3,[],{detailImageUrls:[url]})];
  const real=f.w.GM_setValue, markers=[];
  let reject=true;
  f.w.GM_setValue=(key,value)=>{
    if(key.startsWith('pb2:pending:')){
      if(reject) throw Error('quota');
      markers.push([value.kind,value.count]);
    }
    real(key,value);
  };
  await f.upload(backup(rows,'tao-compare/1'));
  const before=snapshot(f);
  f.click('commit');
  assert.equal(snapshot(f),before);
  assert.ok(f.get('[data-do=commit]'));
  assert.match(f.get('#message').textContent,/写入失败/);
  reject=false;
  f.click('commit');
  assert.equal(f.api.readAll().length,3);
  await f.upload(backup(rows));f.click('commit'); // all skipped
  await f.upload({schema:'pickbench-ocr/1',images:[{url,text:'虚构识别内容'}]});
  f.click('commit');
  assert.deepEqual(markers,[['import',2],['ocr',2]]);
  assert.equal(f.api.readAll().filter(p=>p.ocr[0]?.text==='虚构识别内容').length,2);
  assert.equal(f.api.uiState.pendingWrites.batches.length,0);
});

test('invalid identity or duplicate in the file blocks the entire import, including new rows',async t=>{
  const f=setup(t,[item(1)]),before=snapshot(f);
  for(const [invalid,message] of [[item(1,[],{itemId:''}),/编号/],[item(2,['L','墨绿']),/重复商品/]]){
    await f.upload(backup([item(2),invalid]));
    assert.match(f.get('#message').textContent,message);
    assert.equal(f.api.uiState.pending,null);
    assert.equal(f.get('[data-do=commit]'),null);
    assert.equal(snapshot(f),before);
  }
});

test('legacy hand edits, price range and currency changes are shown before full replacement',async t=>{
  const f=setup(t,[item(1,undefined,{editedAt:'2026-12-24T02:00:00Z',priceLabel:'手动校正',notes:'旧版备注'})]);
  await f.upload(backup([item(1,undefined,{price:null,priceRange:[85,90],currency:'USD'})],'tao-compare/1'));
  const diff=f.get('.import-diff').textContent;
  assert.match(diff,/手动价/);assert.match(diff,/旧版备注/);assert.match(diff,/US\$85\.00 – US\$90\.00/);
  f.choose(0);assert.match(f.get('.import-diff thead').textContent,/备份 · 采用/);
  f.click('commit');
  const [saved]=f.api.readAll();assert.equal(saved.currency,'USD');assert.equal(saved.price,null);
  assert.equal(saved.priceRange[1],90);assert.equal(saved.note,'');
});

test('OCR remains a text-only update on an unknown variant and rejects stale storage',async t=>{
  const url='https://img.test.alicdn.com/a.jpg';
  const p=item(1,[],{manual:['price'],note:'本机',detailImageUrls:[url]});
  const f=setup(t,[p]),data={schema:'pickbench-ocr/1',images:[{url,text:'识别文字'}]};
  await f.upload(data);assert.equal(f.get('#import-counts'),null);
  f.api.writeChanges([{...p,note:'最新'}]);const changed=snapshot(f);
  f.click('commit');assert.equal(snapshot(f),changed);
  assert.match(f.get('#message').textContent,/重新选择/);
  f.click('back');await f.upload(data);f.click('commit');
  const [row]=f.api.readAll();assert.equal(row.note,'最新');assert.equal(row.price,89);assert.equal(row.ocr[0].text,'识别文字');
});
