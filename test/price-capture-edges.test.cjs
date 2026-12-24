'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

function capture(text,domain='com') {
  const location='https://www.amazon.'+domain+'/dp/B000001111';
  const html='<h1 id="productTitle">示例台灯</h1><div class="priceToPay"><span class="a-offscreen">'+text+'</span></div>';
  const f=harness({html,location});
  try {
    const p=f.api.normalize(f.api.capture());
    return [p.price,p.priceRange && [...p.priceRange],p.currency];
  } finally { f.finish(); }
}

test('incomplete ranges cannot become a payable price outside euro stores',()=>{
  for (const text of ['$19.90 –','$19.90 – $','– $29.90','￥19.90 至 待选规格','£29.99 – £19.99','￥19 ～ ￥29 ～ ￥39']) {
    assert.deepEqual(capture(text).slice(0,2),[null,null],text);
  }
});

test('incompatible currency markers never combine into one price or range',()=>{
  for (const text of ['￥19.90 – $29.90','￥19.90 – USD 29.90','£19.90 – €29.90','US$10 - CA$20','HK$10 - US$20']) {
    assert.deepEqual(capture(text).slice(0,2),[null,null],text);
  }
});

test('complete ranges retain both endpoints, including a shared currency marker',()=>{
  for (const [text,domain,range,currency] of [
    ['19.90 – ￥29.90','com',[19.9,29.9],'CNY'],
    ['19.90 至 ￥29.90','com',[19.9,29.9],'CNY'],
    ['US$12.00 - US$25.00','ca',[12,25],'USD'],
    ['CA$12.00 - CA$25.00','ca',[12,25],'CAD'],
    ['$12.00 - $25.00','com.au',[12,25],'AUD'],
    ['¥1,280 ～ ¥2,350','co.jp',[1280,2350],'JPY']
  ]) assert.deepEqual(capture(text,domain),[null,range,currency],text);
  assert.deepEqual(capture('-20% $25.00'),[25,null,'USD']);
});
