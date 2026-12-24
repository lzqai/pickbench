'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./harness.cjs');
const { brief } = require('../tools/read.cjs');
const { compare } = require('../tools/compare.cjs');
const { audit } = require('../tools/check-images.cjs');
const { jobs } = require('../tools/ocr.cjs');

const base = {
  title: '演示款', itemId: '000001', url: 'https://item.taobao.com/item.htm?id=000001',
  price: 31, currency: 'CNY', priceLabel: '页面价', capturedAt: '2026-12-24T00:00:00Z',
  selectedOptions: [' M ', '', 'M', 'A\u200bB'],
};
const a = 'https://img.test.alicdn.com/a.jpg', b = 'https://img.test.alicdn.com/b.jpg';
const mobile = {
  ...base, url: 'https://h5.m.taobao.com/awp/core/detail.htm?id=000001&sku_id=002',
  skuId: '002', selectedOptions: ['手填'], capturedOptions: ['M'],
};
const list = (items, schema = 'pickbench/2') => ({ schema, count: items.length, items });
function script(t) {
  const f = harness();
  t.after(f.finish);
  return f.api;
}

test('mobile variants match their re-exported desktop identities and collisions stop comparison', t => {
  const api = script(t);
  const rows = [
    mobile,
    { ...base, url: 'https://item.m.jd.com/000001.html', skuId: '000001' },
    { ...base, url: 'https://item.m.jd.com/product/ab_1.html?sku=01&track=demo', itemId: 'ab_1', skuId: '01' },
  ];
  for (const schema of ['tao-compare/1', 'pickbench/2']) {
    const original = list(rows, schema);
    const restored = JSON.parse(api.exportJSON(api.parseBackup(original)));
    assert.deepEqual(restored.items.map(p => p.url), [
      'https://item.taobao.com/item.htm?id=000001&skuId=002',
      'https://item.jd.com/000001.html',
      'https://item.jd.com/product/ab_1.html?skuId=01',
    ]);
    assert.equal(api.parseBackup(restored).length, 3);
    assert.deepEqual(compare(original, restored), {
      added: [], removed: [], matched: [1, 2, 3].map(i => ({ before: i, after: i, status: 'same' })),
    });
    for (const [i, row] of rows.entries()) {
      const both = list([row, restored.items[i]], schema);
      assert.throws(() => api.parseBackup(both), /重复/);
      assert.throws(() => compare(both, original), /重复/);
      assert.throws(() => compare(original, both), /重复/);
    }
  }
});

test('alias matching is limited to valid product routes, matching IDs, SKUs and options', t => {
  const api = script(t);
  const desktop = api.normalize(mobile);
  for (const url of [
    mobile.url.replace('https:', 'http:'), mobile.url.replace('/awp/core/', '/other/'),
    mobile.url.replace('000001', '000002'), mobile.url.replace('002', '003'),
    mobile.url.replace('.com/', '.com.invalid/'), mobile.url.replace('.com/', '.com:1234/'),
  ]) {
    const invalid = { ...mobile, url };
    assert.throws(() => api.normalize(invalid));
    assert.equal(compare([invalid], [desktop]).matched.length, 0);
  }
  const other = { ...mobile, capturedOptions: ['L'] };
  assert.notEqual(api.identity(api.normalize(other)), api.identity(desktop));
  assert.equal(compare([other], [desktop]).matched.length, 0);
});

test('legacy numbers use restored image order while OCR jobs retain original file positions', t => {
  const api = script(t);
  for (const schema of ['tao-compare/1', 'pickbench/2']) {
    const detailImageUrls = [a + '?demo=1', a, b];
    const data = list([
      { ...base, detailImageUrls, notes: '旧备注', imageReview: { evidence: [3] } },
      { ...mobile, detailImageUrls, imageReview: { evidence: [2] } },
      { ...base, selectedOptions: ['L'], detailImageUrls, imageReview: { evidence: [3] },
        evidence: [], note: '', notes: '旧备注' },
    ], schema);
    const snapshot = structuredClone(data);
    const restored = api.parseBackup(data);
    assert.deepEqual(Array.from(restored, p => Array.from(p.evidence)), [[], [b], []]);
    const summary = brief(data);
    assert.deepEqual(summary.items.map(p => [p.detailImageCount, p.checkedImages, p.note]),
      [[2, [], '旧备注'], [2, [2], undefined], [2, [], '']]);
    assert.deepEqual(summary.items.map(p => p.imageReview.evidence), [[], [2], []]);
    assert.deepEqual(audit(data).issues, [{ item: 1, reason: 'missing_evidence' }]);
    assert.deepEqual(audit(JSON.parse(api.exportJSON(restored))).issues, []);
    const tasks = jobs(data, { alternates: true });
    assert.deepEqual(tasks.map(j => [j.url, j.item, j.number]), [[a, 1, 2], [b, 1, 3]]);
    const overlay = { images: tasks.map(({ url }) => ({ url, text: '演示' })) };
    assert.equal(api.ocrImport(overlay, restored).hits, 6);
    assert.deepEqual(data, snapshot);
  }
});

test('explicit evidence and embedded OCR use the same image keys without hiding duplicates', t => {
  const api = script(t);
  const variant = '//img.test.alicdn.com/a.jpg?demo=1#crop';
  const row = { ...base, detailImageUrls: [variant, b], evidence: [a],
    ocr: [{ url: a.replace('https:', 'http:'), text: '演示' }] };
  const restored = api.normalize(row);
  assert.deepEqual(Array.from(restored.evidence), [a]);
  assert.equal(restored.ocr[0].url, a);
  assert.deepEqual(brief(list([row])).items[0].checkedImages, [1]);
  assert.deepEqual(audit(list([row])).issues, []);
  const duplicate = { ...row, evidence: [a, variant], ocr: [...row.ocr, { url: a, text: '重复' }] };
  assert.throws(() => api.normalize(duplicate), /识别/);
  assert.deepEqual(audit(list([duplicate])).issues, [
    { item: 1, reason: 'duplicate_evidence' }, { item: 1, reason: 'duplicate_ocr' },
  ]);
});

test('each store uses its own image domains for restored evidence', t => {
  const api = script(t);
  for (const [url, domain] of [
    ['https://detail.tmall.hk/item.htm?id=0011', 'alicdn.com'],
    ['https://detail.1688.com/offer/0011.html', 'alicdn.com'],
    ['https://item.m.jd.com/product/0011.html', '360buyimg.com'],
    ['https://mobile.yangkeduo.com/goods.html?goods_id=0011', 'pddpic.com'],
    ['https://product.suning.com/0000/0011.html', 'suning.cn'],
    ['https://detail.vip.com/detail-0000-0011.html', 'vipstatic.com'],
    ['https://haohuo.jinritemai.com/views/product/item2?id=0011', 'byteimg.com'],
    ['https://www.amazon.co.jp/dp/B000000011', 'media-amazon.com'],
  ]) {
    const { itemId, skuId } = api.productURL(url);
    const img = 'https://img.test.' + domain + '/demo.png';
    const data = list([{ ...base, url, itemId, skuId, currency: undefined, detailImageUrls: [img + '?demo=1'], evidence: [img] }]);
    const [row] = api.parseBackup(data);
    const [summary] = brief(data).items;
    const expectedCurrency = domain === 'media-amazon.com' ? 'JPY' : 'CNY';
    assert.equal(row.currency, expectedCurrency);
    assert.equal(summary.currency, expectedCurrency);
    assert.deepEqual(Array.from(row.evidence), [img]);
    assert.deepEqual(summary.checkedImages, [1]);
    assert.deepEqual(audit(data).issues, []);
  }
});

test('unrecognized or cross-store URLs stay distinct when checking raw references', () => {
  for (const url of ['https://img.test.360buyimg.com/a.jpg', 'https://alicdn.com.invalid/a.jpg',
    'https://img.test.alicdn.com:9000/a.jpg', 'https://example.invalid/image']) {
    const data = list([{ ...base, detailImageUrls: [url + '?id=1'], evidence: [url + '?id=2'] }]);
    assert.deepEqual(brief(data).items[0].checkedImages, []);
    assert.deepEqual(audit(data).issues, [{ item: 1, reason: 'missing_evidence' }]);
  }
});

test('canonical evidence appears once on first import, while audit still flags the original duplicate', t => {
  const api = script(t);
  const data = list([{ ...base, detailImageUrls: [a, b], evidence: [b + '?v=1', a, b] }]);
  const [row] = api.parseBackup(data);
  assert.deepEqual(Array.from(row.evidence), [b, a]);
  assert.deepEqual(brief(data).items[0].checkedImages, [2, 1]);
  assert.deepEqual(audit(data).issues, [{ item: 1, reason: 'duplicate_evidence' }]);
  assert.deepEqual(audit(JSON.parse(api.exportJSON([row]))).issues, []);
});

test('OCR tasks at the URL and text limits can be re-imported, overlong entries are diagnosed', t => {
  const api = script(t);
  const url = a.replace('a.jpg', 'x'.repeat(2001 - a.length) + '.jpg');
  const text = '图'.repeat(6000);
  assert.equal(url.length, 2000);
  const data = list([{ ...base, detailImageUrls: [url] }]);
  assert.deepEqual(jobs(data), [{ url, item: 1, number: 1 }]);
  const overlay = { schema: 'pickbench-ocr/1', images: [{ url, text }] };
  const result = api.ocrImport(overlay, api.parseBackup(data));
  assert.equal(result.hits, 1);
  const exported = JSON.parse(api.exportJSON(result.items));
  assert.deepEqual(audit(exported).issues, []);
  assert.equal(api.parseBackup(exported)[0].ocr[0].text, text);
  for (const hit of [{ url, text: text + 'x' }, { url: url.replace('.jpg', 'x.jpg'), text }]) {
    assert.throws(() => api.ocrImport({ images: [hit] }, result.items));
    const bad = list([{ ...data.items[0], ocr: [hit] }]);
    assert.throws(() => api.parseBackup(bad));
    assert.deepEqual(audit(bad).issues, [{ item: 1, reason: 'invalid_ocr' }]);
  }
});

test('image URLs that grow beyond the import limit during encoding cannot break the next restore', t => {
  const api = script(t);
  const raw = a.replace('a.jpg', '图'.repeat(250) + '.jpg');
  assert.ok(raw.length < 2000 && new URL(raw).href.length > 2000);
  assert.equal(api.imageURL(raw, 'tao'), '');
  assert.throws(() => api.normalize({ ...base, detailImageUrls: [raw] }), /图片/);
  assert.equal(api.normalize({ ...base, thumb: raw }).thumb, '');
});

test('reading and comparing old prices before and after restore uses the same defaults', t => {
  const api = script(t);
  const rows = [
    { ...mobile, currency: undefined, priceLabel: undefined },
    { ...base, url: 'https://www.amazon.co.jp/dp/B000000011', itemId: 'B000000011',
      skuId: 'B000000011', currency: null, priceLabel: null },
    { ...base, currency: 'EUR ', priceLabel: ' 券后价 ' },
    { ...base, selectedOptions: ['S'], currency: 'USD', priceLabel: '' },
  ];
  for (const schema of ['tao-compare/1', 'pickbench/2']) {
    const data = list(rows, schema);
    const restored = JSON.parse(api.exportJSON(api.parseBackup(data)));
    const prices = p => [p.currency, p.priceLabel];
    const expected = [['CNY', '页面价'], ['JPY', '页面价'], ['EUR', '券后价'], ['USD', '']];
    assert.deepEqual(restored.items.map(prices), expected);
    assert.deepEqual(brief(data).items.map(prices), expected);
    assert.deepEqual(compare(data, restored).matched.map(m => m.status), Array(4).fill('same'));
    restored.items[0].priceLabel = '会员价';
    restored.items[1].currency = 'USD';
    restored.items[2].price = 0;
    restored.items[3].priceLabel = '页面价';
    assert.deepEqual(compare(data, restored).matched.map(m => m.status),
      ['incomparable', 'incomparable', 'down', 'incomparable']);
  }
});

test('unknown sites and inconsistent IDs never supply a missing currency for comparison', () => {
  for (const url of ['https://example.invalid/item', base.url.replace('000001', '000002'),
    'https://item.taobao.com/other?id=000001', base.url + '&skuId=123', base.url.replace('https:', 'http:')]) {
    const row = { ...base, url, currency: undefined };
    assert.equal(brief(list([row])).items[0].currency, undefined);
    assert.equal(compare([row], [row]).matched[0].status, 'incomparable');
  }
});

test('invalid prices and unsupported currency codes cannot produce a price verdict', t => {
  const api = script(t);
  for (const fields of [{ currency: 'ZZZ' }, { currency: ' CNY ' }, { price: 1e10 + 1 },
    { priceLabel: 'x'.repeat(61) }]) {
    const row = { ...base, ...fields };
    assert.throws(() => api.normalize(row));
    assert.equal(compare([row], [row]).matched[0].status, 'incomparable');
  }
  const edge = { ...base, price: 1e10, priceLabel: 'x'.repeat(60) };
  assert.equal(compare([edge], [api.normalize(edge)]).matched[0].status, 'same');
});

test('summary trims displayed options and legacy notes and preserves manually corrected price provenance', t => {
  const api = script(t);
  const row = { ...base, notes: ' 演示备注 ', editedAt: base.capturedAt, priceLabel: '手动校正',
    priceSource: '页面', capturedOptions: ['原规格'] };
  const data = list([row], 'tao-compare/1');
  const snapshot = structuredClone(data);
  const restored = JSON.parse(api.exportJSON(api.parseBackup(data)));
  for (const p of [restored.items[0], brief(data).items[0]]) {
    assert.deepEqual(p.selectedOptions, ['M', 'A\u200bB']);
    assert.equal(p.note, '演示备注');
    assert.equal(p.priceSource, '手工校正');
  }
  assert.equal(brief(list([{ ...row, manual: [], note: ' ' }])).items[0].note, '');
  assert.equal(brief(list([{ ...row, manual: [] }])).items[0].priceSource, '页面');
  assert.deepEqual(data, snapshot);
});
