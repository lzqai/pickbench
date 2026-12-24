'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const READ_MODULE_PATH = path.resolve(__dirname, '..', 'tools', 'read.cjs');
const { read, brief } = require(READ_MODULE_PATH);

const SECRET = 'SYNTHETIC_SECRET_DO_NOT_LEAK_948271';

let tmpDir;
let seq = 0;

function writeTemp(content, ext = '.json') {
  const filePath = path.join(tmpDir, `case-${++seq}${ext}`);
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  fs.writeFileSync(filePath, text, 'utf8');
  return filePath;
}

function makeItem(overrides = {}) {
  return {
    platform: '淘宝',
    itemId: '100001',
    skuId: '200001',
    url: 'https://item.taobao.com/item.htm?id=100001&skuId=200001',
    title: '合成测试商品',
    shop: '合成测试店铺',
    selectedOptions: ['黑色', 'L'],
    price: 99.5,
    priceLabel: '页面价',
    priceRange: null,
    currency: 'CNY',
    priceSource: '页面',
    attributes: { 材质: '纯棉' },
    manualAttrs: ['材质'],
    capturedAt: '2026-01-01T00:00:00.000Z',
    detailImageUrls: [
      'https://img.alicdn.com/imgextra/i1/1.jpg',
      'https://img.alicdn.com/imgextra/i2/2.jpg'
    ],
    evidence: ['https://img.alicdn.com/imgextra/i2/2.jpg'],
    imageReview: {
      scope: '详情图第 2 张',
      notes: '标注克重 260g',
      sources: ['https://img.alicdn.com/imgextra/i2/2.jpg']
    },
    ocr: [{ url: 'https://img.alicdn.com/imgextra/i2/2.jpg', text: '260g' }],
    note: '合成备注',
    decision: '保留',
    check: [],
    ...overrides
  };
}

function makeManifest(items = [makeItem()], overrides = {}) {
  return {
    schema: 'pickbench/2',
    exportedAt: '2026-01-01T00:00:00.000Z',
    count: items.length,
    items,
    ...overrides
  };
}

function assertRejectsCleanly(payload, expectedPattern, ext = '.json') {
  const filePath = writeTemp(payload, ext);
  assert.throws(
    () => read(filePath),
    err => {
      assert.ok(err instanceof Error);
      assert.match(err.message, expectedPattern);
      assert.ok(!err.message.includes(SECRET), '错误信息不得暴露数据内容');
      return true;
    }
  );
}

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pickbench-reader-contract-'));
});

after(() => {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('tools/read.cjs 正常读取与 brief 输出契约', () => {
  it('读取标准 pickbench/2 清单并保持 brief 输出结构', () => {
    const manifest = makeManifest();
    const filePath = writeTemp(manifest);
    const data = read(filePath);
    const summary = brief(data);

    assert.equal(summary.schema, 'pickbench/2');
    assert.equal(summary.exportedAt, '2026-01-01T00:00:00.000Z');
    assert.equal(summary.count, 1);
    assert.equal(summary.items.length, 1);
    assert.deepEqual(summary.items[0], {
      platform: '淘宝',
      itemId: '100001',
      skuId: '200001',
      title: '合成测试商品',
      shop: '合成测试店铺',
      selectedOptions: ['黑色', 'L'],
      price: 99.5,
      priceLabel: '页面价',
      priceRange: null,
      currency: 'CNY',
      priceSource: '页面',
      attributes: { 材质: '纯棉' },
      manualAttrs: ['材质'],
      capturedAt: '2026-01-01T00:00:00.000Z',
      detailImageCount: 2,
      checkedImages: [2],
      imageReview: { scope: '详情图第 2 张', notes: '标注克重 260g' },
      ocrCount: 1,
      note: '合成备注',
      decision: '保留',
      check: []
    });
  });

  it('支持正常旧版 tao-compare/1 缺省可选字段并可安全 brief', () => {
    const legacy = {
      schema: 'tao-compare/1',
      count: 1,
      items: [
        {
          itemId: '900001',
          url: 'https://item.taobao.com/item.htm?id=900001',
          title: '旧版最小商品',
          selectedOptions: []
        }
      ]
    };
    const data = read(writeTemp(legacy));
    const summary = brief(data);

    assert.equal(summary.schema, 'tao-compare/1');
    assert.equal(summary.count, 1);
    assert.equal(summary.items[0].detailImageCount, 0);
    assert.equal(summary.items[0].checkedImages, undefined);
    assert.equal(summary.items[0].ocrCount, 0);
    assert.deepEqual(summary.items[0].selectedOptions, []);
  });

  it('支持可选字段为 null、合法 priceRange（递增或相等）以及 price=0', () => {
    const manifest = makeManifest([
      makeItem({
        itemId: '100001',
        price: null,
        priceRange: [19.9, 29.9],
        detailImageUrls: null,
        evidence: null,
        imageReview: null,
        ocr: null
      }),
      makeItem({
        itemId: '100002',
        price: null,
        priceRange: [0, 0],
        detailImageUrls: [],
        evidence: []
      }),
      makeItem({
        itemId: '100003',
        price: 0,
        priceRange: null
      }),
      makeItem({
        itemId: '100004',
        price: null,
        priceRange: null
      })
    ]);
    const data = read(writeTemp(manifest, '.txt'));
    const summary = brief(data);
    assert.equal(summary.count, 4);
    assert.deepEqual(summary.items[0].priceRange, [19.9, 29.9]);
    assert.deepEqual(summary.items[1].priceRange, [0, 0]);
    assert.equal(summary.items[2].price, 0);
    assert.equal(summary.items[3].price, null);
  });

  it('支持 count 边界值 100', () => {
    const items = Array.from({ length: 100 }, (_, i) =>
      makeItem({ itemId: String(100000 + i) })
    );
    const data = read(writeTemp(makeManifest(items)));
    assert.equal(data.count, 100);
    assert.equal(brief(data).items.length, 100);
  });

  it('CLI 显式传入合法合成路径时输出 brief JSON', () => {
    const filePath = writeTemp(makeManifest());
    const res = spawnSync(process.execPath, [READ_MODULE_PATH, filePath], { encoding: 'utf8' });
    assert.equal(res.status, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.count, 1);
    assert.deepEqual(parsed.items[0].checkedImages, [2]);
  });
});

describe('tools/read.cjs 异常数据契约校验', () => {
  it('拒绝 count 为 0、超限、非整数或与 items 数量不一致', () => {
    assertRejectsCleanly(makeManifest([]), /数量/);
    const tooMany = Array.from({ length: 101 }, (_, i) => makeItem({ itemId: String(i) }));
    assertRejectsCleanly(makeManifest(tooMany), /数量/);
    assertRejectsCleanly(makeManifest([makeItem()], { count: 2 }), /数量/);
    assertRejectsCleanly(makeManifest([makeItem()], { count: 1.5 }), /数量/);
    assertRejectsCleanly(makeManifest([makeItem()], { count: -1 }), /数量/);
  });

  it('拒绝无效 schema、非对象根节点和损坏 JSON 且不泄露内容', () => {
    assertRejectsCleanly(makeManifest([makeItem()], { schema: SECRET }), /版本/);
    assertRejectsCleanly([makeItem({ title: SECRET })], /版本/);
    assertRejectsCleanly(`{"broken": "${SECRET}"`, /JSON/);
  });

  it('拒绝 evidence 为字符串或含非字符串项，避免 brief 阶段崩溃', () => {
    assertRejectsCleanly(makeManifest([makeItem({ evidence: SECRET })]), /evidence/);
    assertRejectsCleanly(makeManifest([makeItem({ evidence: '' })]), /evidence/);
    assertRejectsCleanly(makeManifest([makeItem({ evidence: { url: SECRET } })]), /evidence/);
    assertRejectsCleanly(makeManifest([makeItem({ evidence: [SECRET, 123] })]), /evidence/);
    assertRejectsCleanly(makeManifest([makeItem({ evidence: [null] })]), /evidence/);
    const overLimit = Array.from({ length: 101 }, (_, i) => `https://img.alicdn.com/${i}.jpg`);
    assertRejectsCleanly(makeManifest([makeItem({ evidence: overLimit })]), /evidence/);
  });

  it('拒绝非法 selectedOptions（缺失、非数组、非字符串项）', () => {
    const missing = makeItem();
    delete missing.selectedOptions;
    assertRejectsCleanly(makeManifest([missing]), /selectedOptions/);
    assertRejectsCleanly(makeManifest([makeItem({ selectedOptions: null })]), /selectedOptions/);
    assertRejectsCleanly(makeManifest([makeItem({ selectedOptions: SECRET })]), /selectedOptions/);
    assertRejectsCleanly(makeManifest([makeItem({ selectedOptions: [SECRET, 42] })]), /selectedOptions/);
    assertRejectsCleanly(makeManifest([makeItem({ selectedOptions: [null] })]), /selectedOptions/);
    assertRejectsCleanly(makeManifest([makeItem({ selectedOptions: [{ label: SECRET }] })]), /selectedOptions/);
  });

  it('拒绝非法 detailImageUrls（非数组、非字符串项、超过 100 项）', () => {
    assertRejectsCleanly(makeManifest([makeItem({ detailImageUrls: SECRET })]), /detailImageUrls/);
    assertRejectsCleanly(makeManifest([makeItem({ detailImageUrls: [SECRET, 1] })]), /detailImageUrls/);
    assertRejectsCleanly(makeManifest([makeItem({ detailImageUrls: [null] })]), /detailImageUrls/);
    const overLimit = Array.from({ length: 101 }, (_, i) => `https://img.alicdn.com/${i}.jpg`);
    assertRejectsCleanly(makeManifest([makeItem({ detailImageUrls: overLimit })]), /detailImageUrls/);
  });

  it('拒绝非法 price 与非法 priceRange，以及 price 与 priceRange 同时存在', () => {
    assertRejectsCleanly(makeManifest([makeItem({ price: -1 })]), /price/);
    assertRejectsCleanly(makeManifest([makeItem({ price: SECRET })]), /price/);
    assertRejectsCleanly(makeManifest([makeItem({ price: false })]), /price/);

    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [20, 10] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [-1, 10] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [10] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [10, 20, 30] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [SECRET, 20] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: [10, null] })]), /priceRange/);
    assertRejectsCleanly(makeManifest([makeItem({ price: null, priceRange: SECRET })]), /priceRange/);

    assertRejectsCleanly(makeManifest([makeItem({ price: 10, priceRange: [10, 20] })]), /不能同时设置/);
    assertRejectsCleanly(makeManifest([makeItem({ price: 0, priceRange: [0, 0] })]), /不能同时设置/);
  });

  it('拒绝非法商品对象、imageReview 与 ocr', () => {
    assertRejectsCleanly(makeManifest([null]), /商品记录/);
    assertRejectsCleanly(makeManifest([makeItem({ title: 123 })]), /title/);
    assertRejectsCleanly(makeManifest([makeItem({ imageReview: SECRET })]), /imageReview/);
    assertRejectsCleanly(makeManifest([makeItem({ imageReview: [SECRET] })]), /imageReview/);
    assertRejectsCleanly(makeManifest([makeItem({ ocr: SECRET })]), /ocr/);
  });

  it('CLI 显式传入非法合成文件时返回非零退出码且不泄露内容', () => {
    const filePath = writeTemp(makeManifest([makeItem({ evidence: SECRET })]));
    const res = spawnSync(process.execPath, [READ_MODULE_PATH, filePath], { encoding: 'utf8' });
    assert.notEqual(res.status, 0);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /evidence/);
    assert.ok(!res.stderr.includes(SECRET), 'CLI 错误输出不得暴露数据内容');
  });
});
