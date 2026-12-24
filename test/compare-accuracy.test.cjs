'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compare } = require('../tools/compare.cjs');
const { harness } = require('./harness.cjs');

const base = {
  title: '演示上衣', url: 'https://detail.tmall.com/item.htm?id=11001', itemId: '11001',
  selectedOptions: ['灰 蓝', 'L'], currency: 'CNY', price: 80, capturedAt: '2026-01-02T00:00:00Z',
};

test('offline comparison matches script identity for legacy options and captured options', t => {
  const f = harness();
  t.after(f.finish);
  const key = row => f.api.identity(f.api.normalize(row));
  for (const old of [
    { ...base, selectedOptions: [' L ', '', 'L', '灰 蓝'] },
    { ...base, capturedOptions: ['L', '灰\u200b蓝'], selectedOptions: ['手工改写'] },
  ]) {
    const next = { ...base, price: 75 };
    assert.equal(key(old), key(next));
    assert.deepEqual(compare([old], [next]), {
      added: [], removed: [], matched: [{ before: 1, after: 1, status: 'down' }],
    });
    assert.throws(() => compare([old, next], []), /重复/);
    assert.throws(() => compare([], [next, old]), /重复/);
  }
});

test('distinct option values remain distinct until script identity cleans internal whitespace', () => {
  const other = { ...base, selectedOptions: ['灰 蓝', '灰  蓝', 'L'] };
  assert.deepEqual(compare([base], [other]), { added: [1], removed: [1], matched: [] });
});
