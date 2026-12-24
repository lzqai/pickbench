'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { compare, buildKey, CompareError } = require('../tools/compare.cjs');

const CLI_PATH = path.resolve(__dirname, '../tools/compare.cjs');

function makeItem(overrides = {}) {
  return {
    title: '合成测试商品',
    url: 'https://shop-a.example.test/item?id=1001',
    itemId: '1001',
    skuId: 'sku-01',
    selectedOptions: ['颜色:黑', '尺码:M'],
    price: 100,
    currency: 'CNY',
    priceLabel: '到手价',
    ...overrides,
  };
}

function makeList(items) {
  return {
    schema: 'pickbench/2',
    exportedAt: '2026-01-01T00:00:00.000Z',
    count: items.length,
    items,
  };
}

function runCli(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: 'utf8',
  });
}

test('reordering, added/removed 1-based rows, matched in after order, and no full item content', () => {
  const before = makeList([
    makeItem({ itemId: '1001', price: 100, title: 'SECRET_TITLE_A' }),
    makeItem({ itemId: '1002', price: 200, title: 'SECRET_TITLE_B' }),
    makeItem({ itemId: '1003', price: 300, title: 'SECRET_TITLE_C' }),
  ]);
  const after = makeList([
    makeItem({ itemId: '1003', price: 250, title: 'SECRET_TITLE_C_NEW' }),
    makeItem({ itemId: '1004', price: 50, title: 'SECRET_TITLE_D' }),
    makeItem({ itemId: '1001', price: 120, title: 'SECRET_TITLE_A_NEW' }),
  ]);

  const beforeSnapshot = JSON.stringify(before);
  const afterSnapshot = JSON.stringify(after);

  const result = compare(before, after);

  assert.deepEqual(result, {
    added: [2],
    removed: [2],
    matched: [
      { before: 3, after: 1, status: 'down' },
      { before: 1, after: 3, status: 'up' },
    ],
  });
  assert.deepEqual(Object.keys(result).sort(), ['added', 'matched', 'removed']);
  for (const m of result.matched) {
    assert.deepEqual(Object.keys(m).sort(), ['after', 'before', 'status']);
  }
  assert.equal(JSON.stringify(result).includes('SECRET_TITLE'), false);
  // Pure function: inputs are not mutated
  assert.equal(JSON.stringify(before), beforeSnapshot);
  assert.equal(JSON.stringify(after), afterSnapshot);
});

test('cross-site items with same itemId/skuId/options do not match; hostname case and query changes still match', () => {
  const before = makeList([
    makeItem({ url: 'https://site-a.example.test/p/1?ref=1', itemId: '500', skuId: '10', price: 88 }),
    makeItem({ url: 'https://SITE-C.EXAMPLE.TEST/item?id=600&a=1', itemId: '600', skuId: '20', price: 99 }),
  ]);
  const after = makeList([
    makeItem({ url: 'https://site-b.example.test/p/1?ref=2', itemId: '500', skuId: '10', price: 88 }),
    makeItem({ url: 'https://site-c.example.test/item?id=600&b=2', itemId: '600', skuId: '20', price: 99 }),
  ]);

  assert.deepEqual(compare(before, after), {
    added: [1],
    removed: [1],
    matched: [{ before: 2, after: 2, status: 'same' }],
  });
});

test('different colors do not match; option whitespace collapsing, sorting, and capturedOptions precedence', () => {
  const optsBefore = ['  尺码:\t L  ', '颜色: 灰\u3000白'];
  const optsAfter = ['颜色: 灰 白', '尺码: L'];

  const before = makeList([
    makeItem({ itemId: '700', skuId: '', selectedOptions: ['颜色:红'] }),
    makeItem({
      itemId: '701',
      skuId: '',
      capturedOptions: optsBefore,
      selectedOptions: ['不应使用'],
      price: 50,
    }),
    makeItem({
      itemId: '702',
      skuId: '',
      capturedOptions: [],
      selectedOptions: ['颜色:红'],
      price: 60,
    }),
  ]);
  const after = makeList([
    makeItem({ itemId: '700', skuId: '', selectedOptions: ['颜色:蓝'] }),
    makeItem({
      itemId: '701',
      skuId: '',
      selectedOptions: optsAfter,
      price: 55,
    }),
    makeItem({
      itemId: '702',
      skuId: '',
      capturedOptions: [],
      selectedOptions: ['颜色:绿'],
      price: 60,
    }),
  ]);

  assert.deepEqual(compare(before, after), {
    added: [1],
    removed: [1],
    matched: [
      { before: 2, after: 2, status: 'up' },
      { before: 3, after: 3, status: 'same' },
    ],
  });
  // Ensure option array was copied before sorting
  assert.deepEqual(optsBefore, ['  尺码:\t L  ', '颜色: 灰\u3000白']);
});

test('preserves leading zeros in itemId and skuId and normalizes nullish skuId to empty string', () => {
  const before = makeList([
    makeItem({ itemId: '00123', skuId: '0009', price: 10 }),
    makeItem({ itemId: '123', skuId: '9', price: 20 }),
    makeItem({ itemId: '00123', skuId: '0', price: 30 }),
    makeItem({ itemId: '00123', skuId: undefined, price: 40 }),
  ]);
  const after = makeList([
    makeItem({ itemId: '123', skuId: '0009', price: 15 }),
    makeItem({ itemId: '00123', skuId: '9', price: 25 }),
    makeItem({ itemId: '00123', skuId: '', price: 40 }),
    makeItem({ itemId: '00123', skuId: '0', price: 35 }),
  ]);

  assert.deepEqual(compare(before, after), {
    added: [1, 2],
    removed: [1, 2],
    matched: [
      { before: 4, after: 3, status: 'same' },
      { before: 3, after: 4, status: 'up' },
    ],
  });

  assert.equal(
    buildKey(makeItem({ url: 'https://shop.example.test/x', itemId: '007', skuId: '001', selectedOptions: ['b', 'a'] })),
    JSON.stringify(['shop.example.test', '007', '001', ['a', 'b']])
  );
});

test('priceLabel changes mark matched items incomparable; matching or both absent labels remain comparable', () => {
  const before = makeList([
    makeItem({ itemId: '1', price: 100, priceLabel: '到手价' }),
    makeItem({ itemId: '2', price: 100, priceLabel: '券后价' }),
    makeItem({ itemId: '3', price: 100, priceLabel: undefined }),
    makeItem({ itemId: '4', price: 100, priceLabel: '到手价' }),
    makeItem({ itemId: '5', price: 100, priceLabel: 123 }),
  ]);
  const after = makeList([
    makeItem({ itemId: '1', price: 90, priceLabel: '券后价' }),
    makeItem({ itemId: '2', price: 90, priceLabel: undefined }),
    makeItem({ itemId: '3', price: 90, priceLabel: null }),
    makeItem({ itemId: '4', price: 90, priceLabel: '  到手价 ' }),
    makeItem({ itemId: '5', price: 90, priceLabel: 123 }),
  ]);

  assert.deepEqual(compare(before, after), {
    added: [],
    removed: [],
    matched: [
      { before: 1, after: 1, status: 'incomparable' },
      { before: 2, after: 2, status: 'incomparable' },
      { before: 3, after: 3, status: 'down' },
      { before: 4, after: 4, status: 'down' },
      { before: 5, after: 5, status: 'incomparable' },
    ],
  });
});

test('zero prices are valid finite non-negative unit prices', () => {
  const before = makeList([
    makeItem({ itemId: 'z1', price: 0 }),
    makeItem({ itemId: 'z2', price: 0 }),
    makeItem({ itemId: 'z3', price: 12.5 }),
  ]);
  const after = makeList([
    makeItem({ itemId: 'z1', price: 0 }),
    makeItem({ itemId: 'z2', price: 12.5 }),
    makeItem({ itemId: 'z3', price: 0 }),
  ]);

  assert.deepEqual(compare(before, after), {
    added: [],
    removed: [],
    matched: [
      { before: 1, after: 1, status: 'same' },
      { before: 2, after: 2, status: 'up' },
      { before: 3, after: 3, status: 'down' },
    ],
  });
});

test('priceRange, invalid or mismatched currencies, and non-finite/negative prices yield incomparable', () => {
  const before = [
    makeItem({ itemId: 'r1', price: undefined, priceRange: [10, 20] }),
    makeItem({ itemId: 'r2', price: 15 }),
    makeItem({ itemId: 'r3', price: 15, priceRange: [15, 15] }),
    makeItem({ itemId: 'c1', price: 100, currency: 'CNY' }),
    makeItem({ itemId: 'c2', price: 100, currency: 'cny' }),
    makeItem({ itemId: 'c3', price: 100, currency: '¥' }),
    makeItem({ itemId: 'p1', price: -1 }),
    makeItem({ itemId: 'p2', price: Number.NaN }),
    makeItem({ itemId: 'p3', price: Number.POSITIVE_INFINITY }),
    makeItem({ itemId: 'p4', price: '100' }),
    makeItem({ itemId: 'p5', price: undefined }),
  ];
  const after = [
    makeItem({ itemId: 'r1', price: undefined, priceRange: [10, 20] }),
    makeItem({ itemId: 'r2', price: undefined, priceRange: [15, 15] }),
    makeItem({ itemId: 'r3', price: 15 }),
    makeItem({ itemId: 'c1', price: 100, currency: 'USD' }),
    makeItem({ itemId: 'c2', price: 100, currency: 'cny' }),
    makeItem({ itemId: 'c3', price: 100, currency: '¥' }),
    makeItem({ itemId: 'p1', price: 10 }),
    makeItem({ itemId: 'p2', price: 10 }),
    makeItem({ itemId: 'p3', price: 10 }),
    makeItem({ itemId: 'p4', price: 100 }),
    makeItem({ itemId: 'p5', price: 10 }),
  ];

  const result = compare(before, after);
  assert.equal(result.added.length, 0);
  assert.equal(result.removed.length, 0);
  assert.equal(result.matched.length, before.length);
  for (const entry of result.matched) {
    assert.equal(entry.status, 'incomparable');
  }
});

test('rejects duplicate keys within before or after and rejects invalid identities', () => {
  // Duplicate after option normalization
  assert.throws(
    () =>
      compare(
        [
          makeItem({ itemId: 'dup', selectedOptions: ['A', 'B'] }),
          makeItem({ itemId: 'dup', selectedOptions: [' B ', 'A'] }),
        ],
        [makeItem({ itemId: 'dup', selectedOptions: ['A', 'B'] })]
      ),
    CompareError
  );

  // Duplicate in after via skuId undefined vs ''
  assert.throws(
    () =>
      compare(
        [makeItem({ itemId: 'dup2', skuId: '' })],
        [
          makeItem({ itemId: 'dup2', skuId: undefined }),
          makeItem({ itemId: 'dup2', skuId: '' }),
        ]
      ),
    CompareError
  );

  const invalidItems = [
    null,
    makeItem({ url: '' }),
    makeItem({ url: 'not-a-valid-url' }),
    makeItem({ url: 'file:///C:/temp/a.json' }),
    makeItem({ url: 'javascript:alert(1)' }),
    makeItem({ itemId: '' }),
    makeItem({ itemId: '   ' }),
    makeItem({ itemId: ' 1001 ' }),
    makeItem({ itemId: 1001 }),
    makeItem({ skuId: 10 }),
    makeItem({ skuId: '   ' }),
    makeItem({ skuId: ' 01 ' }),
    makeItem({ capturedOptions: null }),
    makeItem({ capturedOptions: '红' }),
    makeItem({ selectedOptions: [123] }),
    makeItem({ selectedOptions: undefined }),
  ];

  for (const bad of invalidItems) {
    assert.throws(() => compare([bad], []), CompareError);
    assert.throws(() => compare([], [bad]), CompareError);
  }

  assert.throws(() => compare(null, []), CompareError);
  assert.throws(() => compare({}, []), CompareError);
});

test('CLI compares two explicit local JSON files and rejects invalid args, UNC/remote paths, and never leaks raw paths', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pickbench-compare-test-'));
  try {
    const beforeFile = path.join(tmpDir, 'old-synth.json');
    const afterFile = path.join(tmpDir, 'new-synth.json');
    const dupFile = path.join(tmpDir, 'dup-synth.json');

    fs.writeFileSync(
      beforeFile,
      JSON.stringify(
        makeList([
          makeItem({ itemId: '01', skuId: '001', price: 100, title: 'NO_LEAK_TITLE_1' }),
          makeItem({ itemId: '02', skuId: '002', price: 0, title: 'NO_LEAK_TITLE_2' }),
        ])
      ),
      'utf8'
    );
    fs.writeFileSync(
      afterFile,
      JSON.stringify(
        makeList([
          makeItem({ itemId: '02', skuId: '002', price: 10, title: 'NO_LEAK_TITLE_2B' }),
          makeItem({ itemId: '03', skuId: '003', price: 50, title: 'NO_LEAK_TITLE_3' }),
        ])
      ),
      'utf8'
    );
    fs.writeFileSync(
      dupFile,
      JSON.stringify(
        makeList([
          makeItem({ itemId: '01', skuId: '001', selectedOptions: ['A', 'B'] }),
          makeItem({ itemId: '01', skuId: '001', selectedOptions: ['B', 'A'] }),
        ])
      ),
      'utf8'
    );

    // Success case
    const ok = runCli([beforeFile, afterFile]);
    assert.equal(ok.status, 0);
    assert.equal(ok.stderr, '');
    assert.equal(ok.stdout.includes('NO_LEAK_TITLE'), false);
    assert.deepEqual(JSON.parse(ok.stdout), {
      added: [2],
      removed: [1],
      matched: [{ before: 2, after: 1, status: 'up' }],
    });

    // Missing and extra arguments
    for (const badArgs of [[], [beforeFile], [beforeFile, afterFile, beforeFile]]) {
      const res = runCli(badArgs);
      assert.notEqual(res.status, 0);
      assert.equal(res.stdout, '');
      assert.ok(res.stderr.trim().length > 0);
      assert.equal(res.stderr.includes(tmpDir), false);
    }

    // Empty, UNC, remote, user-home shorthand paths
    const forbiddenPaths = [
      '',
      '   ',
      '\\\\server\\share\\secret-unc.json',
      '//server/share/secret-unc.json',
      'https://example.test/secret-remote.json',
      'file:///C:/secret-file-uri.json',
      '~/Downloads/secret-home.json',
    ];
    for (const badPath of forbiddenPaths) {
      const res = runCli([badPath, afterFile]);
      assert.notEqual(res.status, 0);
      assert.equal(res.stdout, '');
      assert.ok(res.stderr.trim().length > 0);
      if (badPath.trim()) {
        assert.equal(res.stderr.includes(badPath), false);
      }
      assert.equal(res.stderr.includes(tmpDir), false);
    }

    // Non-existent local path: must not leak sentinel filename in stderr
    const missingSentinel = path.join(tmpDir, 'sentinel_missing_987654.json');
    const missingRes = runCli([missingSentinel, afterFile]);
    assert.notEqual(missingRes.status, 0);
    assert.equal(missingRes.stdout, '');
    assert.ok(missingRes.stderr.trim().length > 0);
    assert.equal(missingRes.stderr.includes('sentinel_missing_987654'), false);
    assert.equal(missingRes.stderr.includes(tmpDir), false);

    // Duplicate key inside file via CLI
    const dupRes = runCli([dupFile, afterFile]);
    assert.notEqual(dupRes.status, 0);
    assert.equal(dupRes.stdout, '');
    assert.ok(dupRes.stderr.trim().length > 0);
    assert.equal(dupRes.stderr.includes(tmpDir), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
