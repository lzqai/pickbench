'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { audit } = require('../tools/check-images.cjs');
const { harness } = require('./harness.cjs');

const a = 'https://img.test.alicdn.com/a.jpg';
const b = 'https://img.test.alicdn.com/b.jpg';
const item = (id, detailImageUrls, evidence) => ({
  itemId: String(id), url: 'https://detail.tmall.com/item.htm?id=' + id,
  title: '演示商品', capturedAt: '2026-12-24T00:00:00Z', selectedOptions: [],
  detailImageUrls, imageReview: { evidence },
});

test('numbered evidence uses the same one-based, per-item image order as backup import', t => {
  const f = harness();
  t.after(f.finish);
  for (const schema of ['tao-compare/1', 'pickbench/2']) {
    const items = [
      item(101, [a, a, b], [2]),
      item(102, [b], [1, 1, 2]),
      item(103, [], [1]),
      item(104, [a, a, b], [3]),
      item(105, [a], [1, 1]),
    ];
    const data = { schema, count: items.length, items };
    const snapshot = structuredClone(data);
    const imported = f.api.parseBackup(data);
    assert.deepEqual(Array.from(imported, p => Array.from(p.evidence)), [[b], [b], [], [], [a]]);
    assert.deepEqual(audit(data), {
      items: 5,
      issues: [
        { item: 2, reason: 'missing_evidence' },
        { item: 2, reason: 'duplicate_evidence' },
        { item: 3, reason: 'missing_evidence' },
        { item: 4, reason: 'missing_evidence' },
        { item: 5, reason: 'duplicate_evidence' },
      ],
    });
    assert.deepEqual(data, snapshot);
  }
});

test('explicit URL evidence wins even when cleared, and invalid legacy numbers cannot alias valid images', () => {
  const row = item(201, [a], [1, 1, 2]);
  const items = [
    { ...row, evidence: [] },
    { ...row, evidence: [a] },
    { ...row, evidence: [b] },
    ...[0, -1, 1.5, '1'].map(ref => ({ ...item(202, [a], [ref]), evidence: null })),
  ];
  assert.deepEqual(audit({ items }), {
    items: 7,
    issues: [3, 4, 5, 6, 7].map(item => ({ item, reason: 'missing_evidence' })),
  });
});
