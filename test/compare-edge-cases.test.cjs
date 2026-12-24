'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compare, CompareError } = require('../tools/compare.cjs');
const { harness } = require('./harness.cjs');

const base = {
  url: 'https://item.taobao.com/item.htm?id=12345&skuId=789',
  itemId: '12345', skuId: '789', title: '演示上衣', selectedOptions: ['L'],
  capturedAt: '2026-01-01T00:00:00Z', price: 200, currency: 'CNY', priceLabel: '页面价',
};

test('explicit prices cannot mask a conflicting item ID or SKU in a same-host product link', t => {
  const f = harness();
  t.after(f.finish);
  const valid = f.api.normalize(base);
  for (const url of [base.url.replace('12345', '54321'), base.url.replace('789', '988')]) {
    const bad = { ...base, url, price: 90 };
    assert.throws(() => f.api.normalize(bad), /不匹配/);
    for (const [before, after] of [[valid, bad], [bad, valid]]) {
      assert.deepEqual(compare([before], [after]), {
        added: [], removed: [], matched: [{ before: 1, after: 1, status: 'incomparable' }],
      });
    }
  }
  const tracked = { ...base, url: base.url + '&ref=demo', price: 90 };
  assert.equal(compare([valid], [tracked]).matched[0].status, 'down');
  const wrongItem = { ...base, url: base.url.replace('12345','54321') };
  const wrongSku = { ...base, url: base.url.replace('789','988'), price: 90 };
  assert.equal(compare([wrongItem], [wrongSku]).matched[0].status, 'incomparable');
});

test('option count and length limits apply before deduplication and trimming', t => {
  const f = harness();
  t.after(f.finish);
  for (const name of ['capturedOptions', 'selectedOptions']) {
    for (const values of [Array(17).fill('L'), ['L'.padEnd(161)]]) {
      const bad = { ...base, [name]: values, price: 90 };
      assert.throws(() => f.api.normalize(bad));
      assert.throws(() => compare([base], [bad]), CompareError);
      assert.throws(() => compare([bad], [base]), CompareError);
    }
    const edge = { ...base, [name]: Array(16).fill('L'.padEnd(160)), price: 90 };
    assert.equal(compare([base], [edge]).matched[0].status, 'down');
    assert.equal(compare([edge], [f.api.normalize(edge)]).matched[0].status, 'same');
  }
});
