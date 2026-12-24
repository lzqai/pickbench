'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./harness.cjs');

const fr='https://www.amazon.fr/dp/B001234567';
const de='https://www.amazon.de/gp/product/B009999999';
const page=price=>`<span id="productTitle">Machine à café</span><div class="priceToPay"><span class="a-offscreen">${price}</span></div><dl id="detailBullets_feature_div"><li>Marque: Exemple</li></dl>`;

test('euro prefix/suffix with space, NBSP, narrow NBSP and thin space groupings', t=>{
  const valid=[
    ['€1 234,50',1234.5],
    ['€ 1 234,50',1234.5],
    ['1 234,50 €',1234.5],
    ['1 234 567,89 €',1234567.89],
    ['€1 234 567,89',1234567.89],
    ['1\u00a0234,50\u00a0€',1234.5],
    ['€\u00a01\u00a0234,50',1234.5],
    ['1\u202f234\u202f567,89\u00a0€',1234567.89],
    ['€1\u202f234,50',1234.5],
    ['1\u2009234,50\u2009€',1234.5],
    ['1 234 €',1234],
    ['€1 234',1234],
    ['1 234,50 EUR',1234.5],
    ['EUR 1 234,50',1234.5],
    ['19,99 €',19.99],
    ['€19,99',19.99]
  ];
  for (const [text,expected] of valid) {
    const f=harness({html:page(text),location:fr}); t.after(f.finish);
    const p=f.api.normalize(f.api.capture());
    assert.equal(p.platform,'亚马逊 FR',text);
    assert.equal(p.currency,'EUR',text);
    assert.equal(p.price,expected,text);
    assert.equal(p.priceRange,null,text);
  }
});

test('euro price ranges never collapse into a single price', t=>{
  const ranges=[
    ['19,99 € – 29,99 €',[19.99,29.99]],
    ['19,99 € - 29,99 €',[19.99,29.99]],
    ['€19,99 – €29,99',[19.99,29.99]],
    ['1 234,50 € – 2 345,60 €',[1234.5,2345.6]],
    ['1\u202f234,50\u00a0€ – 2\u202f345,60\u00a0€',[1234.5,2345.6]],
    ['€1 234,50 – €2 345,60',[1234.5,2345.6]],
    ['€1 234,50 – 2 345,60',[1234.5,2345.6]],
    ['1 234,50 – 2 345,60 €',[1234.5,2345.6]],
    ['1.239,95 € – 2.499,00 €',[1239.95,2499]],
    ['19,99 EUR – 29,99 EUR',[19.99,29.99]],
    ['19,99 € – 19,99 €',[19.99,19.99]]
  ];
  for (const [text,expected] of ranges) {
    const f=harness({html:page(text),location:fr}); t.after(f.finish);
    const p=f.api.normalize(f.api.capture());
    assert.equal(p.currency,'EUR',text);
    assert.equal(p.price,null,text);
    assert.deepEqual(p.priceRange ? [...p.priceRange] : null,expected,text);
  }
});

test('preserve dot grouping and other currencies', t=>{
  const cases=[
    [de,page('1.239,95 €'),1239.95,null,'EUR'],
    [de,page('€1.234.567,89'),1234567.89,null,'EUR'],
    ['https://www.amazon.com/dp/B001234567',page('$1,234.56'),1234.56,null,'USD'],
    ['https://www.amazon.com/dp/B001234567',page('$19.99 - $29.99'),null,[19.99,29.99],'USD'],
    ['https://www.amazon.co.uk/dp/B001234567',page('£1,234.50'),1234.5,null,'GBP'],
    ['https://www.amazon.co.jp/dp/B001234567',page('¥12,800'),12800,null,'JPY'],
    ['https://item.jd.com/10987654321.html','<div class="sku-name">机械键盘</div><div class="summary-price"><div class="p-price">￥ 1,299.00</div></div>',1299,null,'CNY']
  ];
  for (const [location,html,price,range,currency] of cases) {
    const f=harness({html,location}); t.after(f.finish);
    const p=f.api.normalize(f.api.capture());
    assert.equal(p.currency,currency,html);
    assert.equal(p.price,price,html);
    assert.deepEqual(p.priceRange ? [...p.priceRange] : null,range,html);
  }
});

test('preserve JD starting-price prefix 低至 and non-euro range/conditional labels', t=>{
  const jd='https://item.jd.com/10987654321.html';
  const jdHtml=txt=>`<div class="sku-name">机械键盘</div><div class="summary-price"><div class="p-price">${txt}</div></div>`;
  for (const txt of ['低至￥99','低至 ￥99']) {
    const f=harness({html:jdHtml(txt),location:jd}); t.after(f.finish);
    const p=f.api.normalize(f.api.capture());
    assert.equal(p.currency,'CNY',txt);
    assert.equal(p.price,null,txt);
    assert.deepEqual(p.priceRange ? [...p.priceRange] : null,[99,99],txt);
    assert.equal(p.priceLabel,'起价，需选规格',txt);
  }
  const rangeF=harness({html:jdHtml('￥19.9 至 ￥39.9'),location:jd}); t.after(rangeF.finish);
  const rp=rangeF.api.normalize(rangeF.api.capture());
  assert.equal(rp.price,null);
  assert.deepEqual(rp.priceRange ? [...rp.priceRange] : null,[19.9,39.9]);
  assert.equal(rp.priceLabel,'价格区间，需选规格');
  for (const txt of ['￥99 - 10%','￥99 - 10 %','￥99 - 10％']) {
    const f=harness({html:jdHtml(txt),location:jd}); t.after(f.finish);
    const p=f.api.capture();
    assert.equal(p.price,null,txt);
    assert.equal(p.priceRange,null,txt);
  }
});

test('incomplete or out-of-order ranges cannot become a valid single price', t=>{
  const badRanges=[
    '29,99 € – 19,99 €',
    '€29,99 – €19,99',
    '2 345,60 € – 1 234,50 €',
    '29,99 – 19,99 €',
    '19,99 € –',
    '19,99 € – €',
    '€19,99 –',
    '€19,99 – €',
    '19,99 € – ?',
    '– 29,99 €',
    '- 29,99 €',
    '€ – 29,99 €',
    '– €29,99',
    '19,99 € – 2 34,50 €',
    '1 23,50 € – 29,99 €',
    '1 23,50 – 29,99 €',
    '19,99 € – 29,99 € – 39,99 €',
    '19,99 € – 20%',
    '19,99 € – 20 %',
    '19,99 € – 20％'
  ];
  for (const text of badRanges) {
    const f=harness({html:page(text),location:fr}); t.after(f.finish);
    const p=f.api.capture();
    assert.equal(p.price,null,text);
    assert.equal(p.priceRange,null,text);
  }
});

test('malformed groupings cannot become a valid single price', t=>{
  const malformed=[
    '€1 23,50',
    '€12 34,50',
    '€1 2345,67',
    '€1234 567,89',
    '€1 234 56,78',
    '€1 23',
    '€0 234,50',
    '1 23,50 €',
    '12 34,50 €',
    '1 2345,67 €',
    '1234 567,89 €',
    '1 234 56,78 €',
    '1 23 €',
    '1.23,50 €',
    '1234.567,89 €',
    '1.234.56 €',
    '1 234.567,89 €',
    '1.234 567,89 €',
    '1 234,567 €',
    '1,234,56 €',
    '1 234 ,50 €',
    '1 234, 50 €',
    '1 234,5 0 €',
    '1 234, €'
  ];
  for (const text of malformed) {
    const f=harness({html:page(text),location:fr}); t.after(f.finish);
    const p=f.api.capture();
    assert.equal(p.price,null,text);
    assert.equal(p.priceRange,null,text);
  }
});

test('parseAmount validates European and non-European grouping directly', t=>{
  const f=harness(); t.after(f.finish);
  const {parseAmount}=f.api;
  assert.equal(parseAmount('1 234,50',true),1234.5);
  assert.equal(parseAmount('1\u00a0234,50',true),1234.5);
  assert.equal(parseAmount('1\u202f234\u202f567,89',true),1234567.89);
  assert.equal(parseAmount('1\u2009234,50',true),1234.5);
  assert.equal(parseAmount('1.239,95',true),1239.95);
  assert.equal(parseAmount('1,299.00',false),1299);
  for (const bad of ['1  234,50','1\t234,50','1 23,50','1234 567,89','1.234 567,89','1234.567,89','1.234.56','0 234,50','1 234,567']) {
    assert.equal(parseAmount(bad,true),null,bad);
  }
  for (const bad of ['1,23.45','1234,567.89','1 234.56','0,234.56']) {
    assert.equal(parseAmount(bad,false),null,bad);
  }
});
